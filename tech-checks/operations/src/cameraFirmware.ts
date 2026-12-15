// Only a signed-in Owner or IT user can request a batch. COS owns every subsequent step.
import {readParentAccessToken} from './cosPowerAlarms';

const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-camera-firmware?forceFunctionRegion=us-east-1';
type FwProgress = {phase: string; percent: number | null; text: string} | null;
type FwLast = {at: string; ok: boolean; by: string; before: string | null; after: string | null; result: string} | null;
export type FwCamera = {
  id: number; camera: string; model: string | null; serial: string | null; verified: boolean;
  actualModel: string | null; actualSerial: string | null; version: string | null; latest: string | null;
  state: string; note: string | null; progress: FwProgress; last: FwLast; reviewKey?: number;
};
export type FwCheck = {unit: string; live: boolean; cameras: FwCamera[]};
export type FwJob = {
  id: string; batch: string; unit: string; camera_id: number; camera: string; model: string; serial: string;
  version: string; latest: string; observed: string | null; state: string; percent: number | null;
  note: string | null; created_at: string; updated_at: string;
};
type FwAnswer<T> = {ok: true; data: T} | {ok: false; error: string};

const str = (v: unknown, max = 200) => typeof v === 'string' ? v.slice(0, max) : null;
// Never shorten a model, serial, version or job key before comparison or confirmation.
const exact = (v: unknown) => typeof v === 'string' && v.trim() && v.length <= 200 ? v : null;
const percent = (v: unknown) => typeof v === 'number' && v >= 0 && v <= 100 ? v : null;
function progress(v: any): FwProgress {
  if (!v || typeof v !== 'object') return null;
  return {phase: str(v.phase, 20) || '', percent: percent(v.percent), text: str(v.text, 120) || ''};
}
function last(v: any): FwLast {
  if (!v || typeof v !== 'object') return null;
  return {at: str(v.at, 40) || '', ok: v.ok === true, by: str(v.by) || '', before: exact(v.before), after: exact(v.after), result: str(v.result, 20) || ''};
}

// A warning is a different kind of offer. Never downgrade it to a normal batch item.
export function firmwareOfferMode(c: FwCamera): 'update' | 'review_one' | null {
  if (c?.verified !== true || !Number.isSafeInteger(c.id) || c.id <= 0 ||
      ![c.model, c.serial, c.version, c.latest].every(exact) || c.version === c.latest ||
      (c.actualModel != null && c.actualModel !== c.model) || (c.actualSerial != null && c.actualSerial !== c.serial)) return null;
  if (c.state === 'update' && c.reviewKey == null) return 'update';
  if (c.state === 'review_one' && typeof c.reviewKey === 'number' && Number.isSafeInteger(c.reviewKey) && c.reviewKey > 0) return 'review_one';
  return null;
}

export function parseCheck(v: any): FwCheck | null {
  if (v?.ok !== true || !exact(v.unit) || !Array.isArray(v.cameras)) return null;
  const ids = new Set<number>();
  const cameras: FwCamera[] = [];
  for (const c of v.cameras) {
    const id = Number(c?.id);
    if (!Number.isSafeInteger(id) || id <= 0 || ids.has(id)) return null;
    ids.add(id);
    const model = exact(c.model), serial = exact(c.serial);
    const verified = !!(c.verified === true && model && serial && (c.actualModel == null || c.actualModel === model)
      && (c.actualSerial == null || c.actualSerial === serial));
    const version = exact(c.version), latest = exact(c.latest);
    const offer = c.state === 'update' || c.state === 'review_one';
    const invalid = (c.state === 'current' && (!verified || !version)) || (offer && !firmwareOfferMode(c));
    cameras.push({
      id, camera: str(c.camera, 120) || '', model, serial, verified, actualModel: exact(c.actualModel), actualSerial: exact(c.actualSerial),
      version, latest, state: invalid ? 'blocked' : exact(c.state) || 'unknown',
      ...(c.state === 'review_one' && !invalid ? {reviewKey: c.reviewKey} : {}),
      note: invalid ? 'Check the camera identity and firmware again.' : str(c.note, 500),
      progress: progress(c.progress), last: last(c.last),
    });
  }
  return {unit: v.unit, live: v.live === true, cameras};
}

const states = new Set(['queued', 'checking', 'starting', 'downloading', 'installing', 'restarting', 'verifying', 'done', 'failed', 'held', 'timeout']);
export function parseJobs(v: any): FwJob[] | null {
  if (v?.ok !== true || !Array.isArray(v.jobs)) return null;
  const jobs: FwJob[] = [], ids = new Set<string>();
  for (const j of v.jobs) {
    if (!j || !states.has(j.state) || !Number.isSafeInteger(j.camera_id) || j.camera_id <= 0 || ids.has(j.id) ||
      ![j.id,j.batch,j.unit,j.camera,j.model,j.serial,j.version,j.latest,j.created_at,j.updated_at].every(exact) ||
      !Number.isFinite(Date.parse(j.created_at)) || !Number.isFinite(Date.parse(j.updated_at))) return null;
    ids.add(j.id);
    const unverified = j.state === 'done' && (j.observed !== j.latest || j.latest === j.version);
    jobs.push({
      id: j.id, batch: j.batch, unit: j.unit, camera_id: j.camera_id, camera: j.camera,
      model: j.model, serial: j.serial, version: j.version, latest: j.latest, observed: exact(j.observed),
      state: unverified ? 'held' : j.state, percent: percent(j.percent),
      note: unverified ? 'The installed version could not be verified.' : str(j.note, 500),
      created_at: j.created_at, updated_at: j.updated_at,
    });
  }
  return jobs;
}

async function call<T>(body: {action: string; unit?: string}, parse: (json: unknown) => T | null, fetcher: typeof fetch, token?: string | null): Promise<FwAnswer<T>> {
  const uncertain = 'Request unconfirmed. Check Firmware activity before trying again.';
  try {
    const access = token === undefined ? await readParentAccessToken() : token;
    if (!access) return {ok: false, error: 'Sign in to COS to continue.'};
    const r = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'},
      body: JSON.stringify(body), cache: 'no-store', signal: AbortSignal.timeout(body.action === 'check' ? 120000 : 25000)});
    const json = await r.json().catch(() => null);
    const data = r.ok ? parse(json) : null;
    if (data !== null) return {ok: true, data};
    return {ok: false, error: str(json?.error, 400) || (body.action === 'enqueue' ? uncertain : 'Firmware status unavailable. Try again.')};
  } catch {
    return {ok: false, error: body.action === 'enqueue' ? uncertain : 'No connection. Try again.'};
  }
}

export const checkFirmware = (unit: string, fetcher: typeof fetch = fetch, token?: string | null) =>
  call({action: 'check', unit}, v => {
    const check = parseCheck(v);
    return check?.unit === unit.trim().toUpperCase() ? check : null;
  }, fetcher, token);
export const firmwareJobs = (fetcher: typeof fetch = fetch, token?: string | null) =>
  call({action: 'jobs'}, parseJobs, fetcher, token);
export async function enqueueFirmware(unit: string, cameras: FwCamera[], fetcher: typeof fetch = fetch, token?: string | null): Promise<FwAnswer<FwJob[]>> {
  if (!cameras.length || new Set(cameras.map(c => c.id)).size !== cameras.length ||
    cameras.some(c => !firmwareOfferMode(c) || (c.state === 'review_one' && cameras.length !== 1))) {
    return {ok: false, error: 'Check each camera again before updating.'};
  }
  const selected = cameras.map(({id, model, serial, version, latest, state, reviewKey}) =>
    ({id, model, serial, version, latest, ...(state === 'review_one' ? {reviewKey} : {})}));
  const body = {action: 'enqueue', unit, cameras: selected};
  return call(body, v => {
    const jobs = parseJobs(v);
    if (!jobs || jobs.length !== selected.length || new Set(jobs.map(j => j.batch)).size !== 1) return null;
    return selected.every(c => jobs.some(j => j.unit === unit.trim().toUpperCase() && j.camera_id === c.id &&
      j.model === c.model && j.serial === c.serial && j.version === c.version && j.latest === c.latest)) ? jobs : null;
  }, fetcher, token);
}
