/** Public, pure presentation semantics. A saved observation is not a live probe. */
export const CAMERA_FRESH_MS = 20 * 60 * 1000;
/**
 * Reconeyez is not polled: it speaks when it has something to say, through its
 * cloud, so a healthy Recon on a quiet night can go hours without an event.
 * Judging it by the polled window calls a working unit Unknown overnight, which
 * is what the field Recons showed. This is the window for a feed that reports by
 * event rather than on a clock. It is not a claim that the unit is online: a
 * missing or stale reading is still Unknown, never Offline. Only the age that
 * counts as stale differs, and only for this feed.
 */
export const RECON_FRESH_MS = 6 * 60 * 60 * 1000;
/**
 * Power is not a camera check and does not arrive like one. Victron is polled
 * every 15 minutes and its own observations are already several minutes old by
 * the time they land, so a healthy Helios normally reports 19 to 26 minutes
 * back. Judged by the camera window, seven of nine field Helios read
 * "Unverified" while their batteries, solar and load were all fine - which
 * teaches people that the word means nothing. This window is sized to how the
 * reading actually arrives and still catches a feed that has stopped: HELIOS
 * 008, silent since October, stays unverified. The camera window is unchanged.
 */
export const POWER_FRESH_MS = 45 * 60 * 1000;
export type EvidenceState = 'online'|'offline'|'degraded'|'verifying';
export type CameraState = EvidenceState|'mapping';
export type PlacementScope = 'field'|'shop'|'inactive'|'unknown';
export type ResourceKind = 'cameras'|'detectors'|'recorders'|'unitInventory'|'other';
export type CameraEvidence = {
  kind:'provider'|'service_port'|'unknown'; source:string;
  resource?:'camera'|'detector'|'recorder'|'service'|'unknown'; active?:boolean;
  status:'online'|'offline'|'degraded'|'unknown'; observedAt:string|null; lastOnlineAt:string|null;
  reachable?:boolean|null; confirmedOutage?:boolean; consecutiveFailures?:number|null;
};
export type ReconBatteryEvidence = {source:'Reconeyez';percent:number|null;percentObservedAt:string|null;status:'normal'|'low'|'critical'|null;statusObservedAt:string|null};
/** Percent and warning observations keep their own source times. Refresh never renews them. */
export function reconBatteryEvidence(percent:unknown,percentAt:unknown,status:unknown,statusAt:unknown):ReconBatteryEvidence {
  const numeric=typeof percent==='number'?percent:typeof percent==='string'&&/^\d+(?:\.\d+)?$/.test(percent.trim())?Number(percent):NaN;
  return {source:'Reconeyez',percent:Number.isFinite(numeric)&&numeric>=0&&numeric<=100?numeric:null,percentObservedAt:typeof percentAt==='string'?percentAt:null,status:typeof status==='string'&&['normal','low','critical'].includes(status)?status as 'normal'|'low'|'critical':null,statusObservedAt:typeof statusAt==='string'?statusAt:null};
}
export type CameraRow = {
  id:string|number; name:string; unit:string; type?:string; organization?:string; status:string;
  activationState?:string; scope?:PlacementScope; trackerOnly?:boolean;
  connection?:{publicIp:string;ports:number[]};
  checkedAt?:string|null; evidence?:CameraEvidence; serviceEvidence?:CameraEvidence; batteryEvidence?:ReconBatteryEvidence;
};
export type UnitEvidence = {
  scope:PlacementScope; state:EvidenceState|'service'|'mapping'|'shop'|'inactive';
  providerState:EvidenceState; cameraState:CameraState; serviceState:EvidenceState;
  systemKind:'recorder'|'detector'|'system'; recorderOffline:boolean; fieldRecorderVerified?:boolean;
};
const normalized=(value:unknown)=>typeof value==='string'?value.trim().replace(/\s+/g,' ').toUpperCase():'';
/** The same reading of a timestamp, judged against the power window. */
export function powerTimestamp(value:unknown,now=Date.now()):{at:string|null;fresh:boolean} {
  const stamp=cameraTimestamp(value,now);
  return stamp.at===null?stamp:{at:stamp.at,fresh:now-Date.parse(stamp.at)<=POWER_FRESH_MS};
}

/** The same reading of a timestamp, judged against the Reconeyez event window. */
export function reconTimestamp(value:unknown,now=Date.now()):{at:string|null;fresh:boolean} {
  const stamp=cameraTimestamp(value,now);
  return stamp.at===null?stamp:{at:stamp.at,fresh:now-Date.parse(stamp.at)<=RECON_FRESH_MS};
}

export function cameraTimestamp(value:unknown,now=Date.now()):{at:string|null;fresh:boolean} {
  if(typeof value!=='string')return {at:null,fresh:false};
  const p=/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(?:Z|[+-]\d{2}(?::?\d{2})?)$/.exec(value);
  const d=p?new Date(Date.UTC(+p[1],+p[2]-1,+p[3])):null;
  const valid=p&&d?.getUTCFullYear()===+p[1]&&d.getUTCMonth()===+p[2]-1&&d.getUTCDate()===+p[3]&&+p[4]<24&&+p[5]<60&&+p[6]<60;
  const parsed=valid?Date.parse(value.replace(/([+-]\d{2})$/,'$1:00')):NaN;
  return Number.isFinite(parsed)&&parsed>0&&parsed<=now?{at:new Date(parsed).toISOString(),fresh:now-parsed<=CAMERA_FRESH_MS}:{at:null,fresh:false};
}

/** Grey used when a camera health value is not a current observation. */
export const CAMERA_HEALTH_UNKNOWN = '#94a3b8';

export type CameraHealthChip = {
  state: 'online' | 'offline' | 'unknown';
  label: 'ONLINE' | 'Down' | 'Unknown';
  color: string;
};

/**
 * The board's camera window, applied to one health value.
 * A reading older than 20 minutes, missing, or in the future is Unknown.
 * It is not online and it is not Down. Pass enabled false to leave the raw word.
 */
export function presentedCameraHealth(
  value: {status?: string | null; observedAt?: string | null},
  now = Date.now(),
  enabled = true,
): CameraHealthChip {
  const raw = String(value?.status || '').trim().toLowerCase();
  const known: CameraHealthChip['state'] = raw === 'online' || raw === 'green' || raw === 'up'
    ? 'online'
    : raw === 'offline' || raw === 'down' || raw === 'red'
      ? 'offline'
      : 'unknown';
  const chip = (state: CameraHealthChip['state']): CameraHealthChip =>
    state === 'online'
      ? {state, label: 'ONLINE', color: '#2bff35'}
      : state === 'offline'
        ? {state, label: 'Down', color: '#ff2734'}
        : {state: 'unknown', label: 'Unknown', color: CAMERA_HEALTH_UNKNOWN};
  if (!enabled) return chip(known);
  if (!cameraTimestamp(value?.observedAt, now).fresh) return chip('unknown');
  return chip(known);
}

/** In shop is the place. The health chip still uses the freshness rule. */
export function inShopHealthChip(observedAt: string | null | undefined, now = Date.now(), enabled = true) {
  return {placeLabel: 'In shop' as const, chip: presentedCameraHealth({status: 'online', observedAt}, now, enabled)};
}
export function resourceKind(row:Pick<CameraRow,'type'|'trackerOnly'>):ResourceKind {
  const type=normalized(row.type).toLowerCase();
  return row.trackerOnly?'unitInventory':['ipc','camera'].includes(type)?'cameras':['detector','reconeyez detector'].includes(type)?'detectors':type==='nvr'?'recorders':/^(?:sniper(?: [24])?|camv|tracker_unit)$/.test(type)?'unitInventory':'other';
}
export const cameraRecord=(row:CameraRow)=>!row.trackerOnly&&['cameras','detectors'].includes(resourceKind(row));
const providerSource=(value:unknown)=>['Star4Live','Reconeyez'].includes(String(value));
export function providerRecord(row:CameraRow) {
  const kind=resourceKind(row),resource=kind==='cameras'?'camera':kind==='detectors'?'detector':kind==='recorders'?'recorder':null;
  return !row.trackerOnly&&resource!==null&&row.evidence?.kind==='provider'&&row.evidence.resource===resource&&providerSource(row.evidence.source);
}
/** A Reconeyez detector speaks only when it has an event (see RECON_FRESH_MS), so its
 * reading stays current for six hours. Every other provider reading keeps the 20-minute window.
 * James, 15 Dec 2026: Recons read Unknown on COS because their detectors were judged by the
 * camera window, though Recon's own cloud showed them reporting within the hour. */
export function providerFresh(evidence:Pick<CameraEvidence,'source'|'resource'|'observedAt'>|undefined,now=Date.now()):boolean {
  if(!evidence)return false;
  return evidence.source==='Reconeyez'&&evidence.resource==='detector'?reconTimestamp(evidence.observedAt,now).fresh:cameraTimestamp(evidence.observedAt,now).fresh;
}
export function currentCameraStatus(evidence?:CameraEvidence,now=Date.now()):'online'|'offline'|'review' {
  return evidence?.kind==='provider'&&['camera','detector'].includes(evidence.resource||'')&&evidence.active===true&&providerSource(evidence.source)&&providerFresh(evidence,now)&&['online','offline'].includes(evidence.status)?evidence.status as 'online'|'offline':'review';
}
export function providerState(row:CameraRow,now=Date.now()):EvidenceState {
  if(normalized(row.activationState)!=='ACTIVE'||!providerRecord(row)||row.evidence?.active!==true)return 'verifying';
  return providerFresh(row.evidence,now)&&['online','offline'].includes(row.evidence.status)?row.evidence.status as 'online'|'offline':'verifying';
}
export function cameraState(row:CameraRow,now=Date.now()):CameraState {
  if(row.trackerOnly)return 'mapping';
  if(!cameraRecord(row)||!providerRecord(row)||normalized(row.activationState)!=='ACTIVE')return 'verifying';
  const value=currentCameraStatus(row.evidence,now);return value==='review'?'verifying':value;
}
export function serviceState(row:CameraRow,now=Date.now()):EvidenceState {
  const evidence=row.serviceEvidence|| (row.evidence?.kind==='service_port'?row.evidence:undefined);
  if(normalized(row.activationState)!=='ACTIVE'||evidence?.kind!=='service_port'||evidence.active!==true||!cameraTimestamp(evidence.observedAt,now).fresh)return 'verifying';
  if(evidence.status==='online'&&evidence.reachable===true)return 'online';
  if(evidence.status==='offline'&&(evidence.confirmedOutage===true||Number.isInteger(evidence.consecutiveFailures)&&Number(evidence.consecutiveFailures)>=3))return 'offline';
  return evidence.status==='degraded'&&evidence.reachable===true?'degraded':'verifying';
}
export function combinedState(states:CameraState[],empty:CameraState='verifying'):CameraState {
  if(!states.length)return empty;
  return states.every(state=>state==='online')?'online':states.every(state=>state==='offline')?'offline':states.some(state=>['online','offline','degraded'].includes(state))?'degraded':'verifying';
}
export function classifyCameraUnit(rows:CameraRow[],now=Date.now()):UnitEvidence {
  const active=rows.filter(row=>row.scope!=='inactive');
  const scopes=new Set(active.map(row=>row.scope||'unknown'));
  const scope:PlacementScope=!active.length?'inactive':scopes.size===1?[...scopes][0]:'unknown';
  const cameras=active.filter(cameraRecord),providers=active.filter(providerRecord);
  const provider=combinedState(providers.map(row=>providerState(row,now))) as EvidenceState;
  const camera=combinedState(cameras.map(row=>cameraState(row,now)),'mapping');
  const service=combinedState(active.map(row=>serviceState(row,now))) as EvidenceState;
  const state=scope==='inactive'?'inactive':scope==='shop'?'shop':provider!=='verifying'?provider:service==='online'?'service':providers.length?'verifying':'mapping';
  return {scope,state,providerState:scope==='inactive'||scope==='shop'?'verifying':provider,cameraState:scope==='inactive'||scope==='shop'?'mapping':camera,serviceState:scope==='inactive'||scope==='shop'?'verifying':service,systemKind:providers.length&&providers.every(row=>resourceKind(row)==='recorders')?'recorder':providers.length&&providers.every(row=>resourceKind(row)==='detectors')?'detector':'system',recorderOffline:active.some(row=>resourceKind(row)==='recorders'&&providerState(row,now)==='offline')};
}
export function evidenceCoverage(groups:UnitEvidence[]) {
  const active=groups.filter(group=>['field','unknown'].includes(group.scope));
  const count=(key:'providerState'|'cameraState',state:string)=>active.filter(group=>group[key]===state).length;
  const online=count('providerState','online'),offline=count('providerState','offline');
  return {total:active.length,online,offline,review:active.length-online-offline,degraded:count('providerState','degraded'),serviceReachable:active.filter(group=>group.providerState==='verifying'&&group.serviceState==='online').length,cameraOnline:count('cameraState','online'),cameraOffline:count('cameraState','offline'),cameraMixed:active.filter(group=>['degraded','verifying'].includes(group.cameraState)).length,cameraUnavailable:count('cameraState','mapping')};
}
export function unitEvidenceLabel(group:UnitEvidence) {
  if(group.state==='shop')return 'SHOP / ROOT';if(group.state==='inactive')return 'INACTIVE';
  if(group.state==='service')return 'SERVICE REACHABLE';
  const kind=group.systemKind==='recorder'?'RECORDER':group.systemKind==='detector'?'DETECTOR':'SYSTEM';
  return kind+' '+({online:'ONLINE',offline:'OFFLINE',degraded:'MIXED / UNVERIFIED',verifying:'NOT VERIFIED',mapping:'STATUS UNVERIFIED'} as Record<string,string>)[group.state];
}
export function cameraEvidenceLabel(state:CameraState) {
  return {online:'Reported camera/detector records online',offline:'Reported camera/detector records offline',degraded:'Camera/detector records mixed or partly unverified',verifying:'Camera/detector status unverified',mapping:'Camera channel status unavailable'}[state];
}
export function serviceEvidenceLabel(state:EvidenceState) {
  return {online:'Service endpoint reachable',offline:'Service check failed',degraded:'Service checks mixed',verifying:'Service status unverified'}[state];
}
export function observationAge(value:unknown,now=Date.now()) {
  const stamp=cameraTimestamp(value,now);if(!stamp.at)return 'Time not recorded / invalid';
  const minutes=Math.floor((now-Date.parse(stamp.at))/60000);
  return (minutes<1?'less than a minute':minutes<60?minutes+' min':minutes<1440?Math.floor(minutes/60)+' hr':Math.floor(minutes/1440)+' days')+' ago'+(stamp.fresh?' · within 20-minute presentation window':' · older observation; current status unverified');
}
