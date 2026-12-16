// No timers or network here. Each invocation advances one leased SQL job.
// Never repeat an Upgrade PUT, including after an interrupted worker or lost ACK.
import { newer, type Step } from './firmware.ts';

export type Job = {
  id: string; batch: string; camera_id: number; unit: string; camera: string;
  model: string; serial: string; version: string; latest: string;
  state: string; observed: string | null; started_at: string | null;
  created_at: string; updated_at: string; note: string | null;
  requested_by: string | null; finished_at: string | null;
  percent: number | null; lease: string; review_key: number | null;
};
export type Camera = {
  id: number; device_name: string; unit_key: string; device_model: string | null;
  device_type: string; device_serial: string | null; activation_state: string;
  do_not_use: boolean; source_metadata: Record<string,unknown> | null;
};
export type Reading = {
  model: string | null; serial: string | null; version: string | null; progress: Step | null;
  offer?: { HasNewVersion?: unknown; NewFirmwareVersion?: unknown } | null;
};
export type Save = (state: string, note: string, observed?: string | null, percent?: number | null) => Promise<boolean>;
export type Evidence = {decision: 'clear'|'hold'|'review'; reviewKey?: number; note?: string};
type Operations = {
  enabled: boolean;
  registry: () => Promise<Camera | null>;
  evidence: () => Promise<Evidence | null>;
  read: (camera: Camera, before: boolean) => Promise<Reading>;
  save: Save;
  upgrade: () => Promise<'accepted'|'rejected'|'uncertain'>;
};

export function bound(c: Camera) {
  const m = c.source_metadata;
  return c.device_type === 'IPC' && c.activation_state === 'active' && !c.do_not_use &&
    !!c.device_model && /^ALI-(?!NR|HR)[A-Z0-9-]+$/.test(c.device_model) &&
    !!c.device_serial && /^[A-Za-z0-9-]{6,80}$/.test(c.device_serial) &&
    m?.identityStatus === 'verified' && m.matchedBy === 'device_serial' &&
    m.resourceSerial === c.device_serial && m.deviceModel === c.device_model;
}
export function matches(c: Camera, r: Reading) {
  return bound(c) && r.serial === c.device_serial && r.model === c.device_model;
}
const platform = (v: string) => v.match(/^([A-Z]IPC-B\d+)\.\d+\.\d+\.C\d+(?:\.[A-Z0-9]+)*\.\d{6}$/)?.[1];
export function compatible(version: string, target: string) {
  return !!platform(version) && platform(version) === platform(target) && newer(version,target) === true;
}
export function assess(r: Reading, gate: Evidence | null, second?: Reading | null) {
  const p = r.progress, f = r.offer, v = r.version;
  if (p?.phase === 'downloading' || p?.phase === 'installing')
    return {state:'updating', latest:null, note:'The camera reports an update in progress.'};
  if (!v) return {state:'blocked',latest:null,note:'Could not read the installed version.'};
  if (f?.HasNewVersion === 0 || f?.HasNewVersion === '0') return {state:'current', latest:v, note:null};
  const t = f?.NewFirmwareVersion;
  if ((f?.HasNewVersion !== 1 && f?.HasNewVersion !== '1') || typeof t !== 'string' || !t || t.length > 80)
    return {state:'no_cloud', latest:null, note:'The camera did not confirm a cloud offer. Check again.'};
  if (v === t) return {state:'current',latest:v,note:null};
  if (!compatible(v,t)) return {state:'blocked',latest:t,note:'COS cannot verify a newer build for this firmware family. Check the upgrade path with Alibi.'};
  if (gate?.decision === 'hold') return {state:'cloud_bad',latest:t,note:gate.note || 'Wait for a different build or confirm this file with Alibi.'};
  if (!p || p.phase === 'unknown' || (p.phase === 'failed' && p.busy))
    return {state:'blocked',latest:t,note:'The camera could not confirm it is ready. Check again before updating.'};
  // One separate, explicitly confirmed camera. Never bypass a local file error,
  // an in-progress restart, a branch change or missing evidence.
  if (gate?.decision === 'review' && Number.isSafeInteger(gate.reviewKey) && Number(gate.reviewKey)>0 && gate.note?.trim()) {
    if (v.split('.').slice(0,3).join('.') !== t.split('.').slice(0,3).join('.'))
      return {state:'cloud_bad', latest:t, note:'Ask Alibi to verify this upgrade path. This offer changes the firmware branch.'};
    // Some cameras retain 4 after reboot. It never proves the offered build is
    // installed. Require a separate authenticated session with the same fresh
    // offer, identity and installed version, both here and before a reviewed PUT.
    if (p.phase === 'installed') {
      const repeated = p.code===4 && !!r.model && !!r.serial && second?.model===r.model &&
        second.serial===r.serial && second.version===v && second.progress?.phase==='installed' &&
        second.progress.code===4 && (second.offer?.HasNewVersion===1 || second.offer?.HasNewVersion==='1') && second.offer?.NewFirmwareVersion===t;
      if (!repeated) return {state:'cloud_bad',latest:t,note:'Camera status '+p.code+'. Wait for the camera to finish restarting, then check again.'};
    } else if (p.phase !== 'idle')
      return {state:'cloud_bad', latest:t, note:p.text+' Camera status '+p.code+'. Confirm the file with Alibi before retrying.'};
    return {state:'review_one',latest:t,note:gate.note,reviewKey:gate.reviewKey};
  }
  if (gate?.decision !== 'clear') return {state:'blocked',latest:t,note:'COS could not confirm the file history. Check again.'};
  return {state:'update', latest:t, note:null};
}

export const confirmPreviousInstall = (r:Reading,gate:Evidence|null) =>
  gate?.decision==='review' && r.progress?.phase==='installed' && r.progress.code===4 &&
  (r.offer?.HasNewVersion===1 || r.offer?.HasNewVersion==='1');

// Owner/IT can see the account label, never the auth ID, lease or contact fields.
const displayName = (v: unknown) => typeof v==='string' && !v.includes('@') && v.trim() ? v.trim().slice(0,120) : null;
export function view(j: Job) {
  const {id,batch,unit,camera_id,camera,model,serial,version,latest,observed,state,percent,note,created_at,updated_at,started_at,finished_at}=j;
  return {id,batch,unit,camera_id,camera,model,serial,version,latest,observed,state,percent,note,created_at,updated_at,
    started_at,finished_at,requested_by:displayName(j.requested_by)};
}

type Outcome = Pick<Job,'unit'|'camera_id'|'camera'|'state'|'requested_by'|'observed'|'note'> & {
  key:string; at:string; model:string|null; serial:string|null; version:string|null; latest:string|null;
  created_at:string|null; started_at:string|null;
};
export function historyView(j: Outcome) {
  const {key,at,unit,camera_id,camera,model,serial,version,latest,observed,state,note,created_at,started_at}=j;
  return {key,at,unit,camera_id,camera,model,serial,version,latest,observed,state,note,created_at,started_at,
    requested_by:displayName(j.requested_by)};
}

export function lastResult(c: Camera, rows: Pick<Outcome,'camera_id'|'serial'|'model'|'at'|'requested_by'|'version'|'observed'|'state'>[]) {
  const j = rows.find(x=>x.camera_id===c.id && x.model===c.device_model && x.serial===c.device_serial);
  return j ? {at:j.at,ok:j.state==='done',by:displayName(j.requested_by),before:j.version,after:j.observed,result:j.state} : null;
}

export async function advance(j: Job, io: Operations, now = Date.now()) {
  let dispatched = !!j.started_at;
  const {save} = io;
  if (j.started_at && now-Date.parse(j.started_at) >= 30*60_000)
    return save('timeout','No verified result after 30 minutes. Check this camera before starting another update.');
  if (!dispatched && (!io.enabled || now-Date.parse(j.created_at) >= 120*60_000))
    return save('held','The request expired or updates were switched off. Check again.');
  try {
    const c = await io.registry();
    if (!c || !bound(c) || c.unit_key !== j.unit || c.id !== j.camera_id || c.device_model !== j.model || c.device_serial !== j.serial)
      return save('held','The camera record or its assignment changed. Verify the unit, model and serial number.');
    const r = await io.read(c,!dispatched);
    if (!r.serial || !r.model || !r.version) {
      if (!dispatched) return save('held','Could not read the camera identity and installed version. No update sent.');
      return save('verifying','Waiting for the camera to report its identity and firmware.');
    }
    if (!matches(c,r)) return save('held','The device at this address has a different model or serial number. Check its assignment.');
    if (!dispatched) {
      const gate = await io.evidence();
      const second = confirmPreviousInstall(r,gate) ? await io.read(c,true) : null;
      const a = assess(r,gate,second);
      const reviewed = a.state === 'review_one' && a.reviewKey === j.review_key;
      if (!(reviewed || (a.state === 'update' && j.review_key == null)) || r.version !== j.version || a.latest !== j.latest)
        return save('held','No update sent. ' + (a.state === 'cloud_bad' ? a.note : 'The offer, file history or camera readiness changed. Check again.'),r.version);
      // Persist "starting" before the one write. Authorization/lease must still be current.
      if (!await save('starting','Requesting the approved build from the camera cloud.',r.version))
        return save('held','The request is no longer authorized. Check again.',r.version);
      dispatched = true;
      const result = await io.upgrade();
      if (result === 'rejected') return save('failed','The camera declined the upgrade request. Check again before retrying.',r.version);
      if (result === 'accepted') return save('downloading','Request accepted. Waiting for camera progress.',r.version);
      return save('verifying','No clear acknowledgement. Checking the camera without sending the request again.');
    }
    const p = r.progress;
    if (r.version !== j.version && r.version !== j.latest)
      return save('held','The camera reports a different build from the one approved. Review before continuing.',r.version);
    if (p?.phase === 'downloading' || p?.phase === 'installing')
      return save(p.phase,p.text,r.version,p.percent);
    if (p?.phase === 'failed') return save('failed',p.text,r.version);
    if (r.version === j.latest) {
      // Require another authenticated session after the camera first reports the build.
      if (j.state==='verifying' && j.observed===j.latest)
        return save('done','Model, serial number and installed build verified.',r.version);
      return save('verifying','New build detected. Confirming it again in a fresh camera session.',r.version);
    }
    if (p?.phase === 'installed') return save('restarting','Waiting for the new version after restart.',r.version);
    return save('verifying','The camera still reports the earlier build. COS will check again.',r.version);
  } catch {
    if (!dispatched) return save('held','The pre-update check could not finish. No update sent. Check again.');
    return save('verifying','Waiting to reconnect and verify the camera. COS will check again.');
  }
}

// Only physical channel identities reported by the verified parent recorder.
// Use the Camera Desk channel convention. No channel can be enqueued as an IPC.
export function recorderInventory(parent: Camera, channels: unknown) {
  const rows = new Map<number,{id:number;camera:string;model:string|null;serial:string;version:string|null;verified:boolean;state:string;note:string}>();
  const value = (v: unknown) => typeof v==='string' && v.trim() && v.length<=80 ? v.trim() : null;
  if (parent.device_type==='NVR' && Array.isArray(channels)) for (const ch of channels) {
    const n=Number(ch?.ID), serial=value(ch?.SerialNumber);
    if (!Number.isInteger(n) || n<1 || n>32 || !serial || rows.has(n)) continue;
    rows.set(n,{id:1_000_000+parent.id*100+n,camera:parent.device_name+' / Cam '+n,
      model:value(ch.DeviceModel) ?? value(ch.Model),serial,version:value(ch.FirmwareVersion),
      verified:false,state:'unsupported',note:'Reported by the recorder. Direct camera verification is required to update.'});
  }
  return [...rows.values()];
}
