// Camera settings on the unit card (James, 13 Dec 2026: the camera's options in its card, "toggle things on and off",
// "draw motion", "lights on, motion on, sound on and the plan schedules"; "ALL" the settings).
// Tech Check's cos-camera-settings reads every settings page of an Alibi camera live, and changes one page at a time:
// it checks the new value has the camera's own shape, reads it back, and logs before / after with who did it.
// Owner and IT only; the camera login never leaves the server.
import {readParentAccessToken} from './cosPowerAlarms';

// us-east-1, as the other camera functions (the camera routers refuse some regions)
const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-camera-settings?forceFunctionRegion=us-east-1';
export type CamSetRef = {key: string; group: string; label: string};
export type CamSetPage = CamSetRef & {write: boolean; watchful: boolean; data: unknown; readAt?: string | null};
type CameraDay = {day: number; periods: {begin: string; end: string}[]};
export type CamSetMissing = CamSetRef & {
  reason?: 'incomplete' | 'timeout' | 'session' | 'unavailable' | 'unsupported';
  retryable?: boolean;
  alternateHours?: {week: CameraDay[]; readAt: string};
};
export type CamSettingsReadOptions = {
  keys?: string[];
  progress?: (p: {done: number; total: number; loaded: number; retrying: boolean; retryDone?:number; retryTotal?:number}) => void;
  signal?: AbortSignal;
};
export type CamSetChange = {at: string; setting: string; before: unknown; after: unknown; ok: boolean; by: string | null; answer: string | null};
export type CamSettings = {camera: string; unit: string; model: string | null; firmware: string | null; pages: CamSetPage[];
  supports: {grid: number[]; areas: number; light: boolean; sound: boolean; talk: boolean}; recent: CamSetChange[];
  readAt: string | null; partial: boolean; unavailable: CamSetMissing[]; catalog?: CamSetRef[];
  identity: {verified: boolean; storedSerial: string | null; observedSerial: string | null}};
export type CamSetSaved = {ok: true; unchanged?: boolean; data: unknown; before?: unknown; matches: boolean; verification: string; warning: string | null; recent: CamSetChange[]};
export type CamSetAnswer<T> = {ok: true; data: T} | {ok: false; error: string; status?: string; verification?: string; observed?: unknown; attempted?: boolean; recent?: CamSetChange[]};

const str = (v: unknown, max = 200) => typeof v === 'string' ? v.slice(0, max) : null;
const recentOf = (v: any): CamSetChange[] => (Array.isArray(v) ? v : []).slice(0, 20).map((x: any) => ({
  at: str(x?.at, 40) || '', setting: str(x?.setting, 60) || '', before: x?.before ?? null, after: x?.after ?? null, ok: x?.ok === true, by: str(x?.by), answer: str(x?.answer, 300)}));

const validKey = (k: unknown): k is string => typeof k === 'string' && /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(k) && !(k in Object.prototype);
const validKeys = (keys: string[]) => Array.isArray(keys) && keys.length > 0 && keys.length <= 80 && keys.every(validKey) && new Set(keys).size === keys.length;
const pageRef = (p: any): CamSetRef => ({key: p.key, label: str(p.label, 80) || p.key, group: str(p.group, 60) || 'Other'});
// A second read-only camera page can describe the hours even when the editable
// intrusion plan was interrupted. Never manufacture a writable plan from it.
function alternateHours(p: any, batch: any): CamSetMissing['alternateHours'] {
  const id = batch.identity;
  if (p.key !== 'intrusionPlan' || p.reason === 'unsupported' || id?.verified !== true ||
      typeof id.observed_serial !== 'string' || !id.observed_serial.trim() || id.observed_serial !== id.stored_serial) return;
  const iso = (t: unknown) => typeof t === 'string' && /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?Z$/.test(t)
    && Number.isFinite(Date.parse(t)) && new Date(t).toISOString().slice(0, 19) === t.slice(0, 19);
  // Use server time, independent of the operator's device clock. Both readings
  // must be from the same bounded camera session (22 seconds).
  if (!iso(p.hours_read_at) || !iso(batch.read_at) ||
      Math.abs(Date.parse(p.hours_read_at) - Date.parse(batch.read_at)) > 22_000) return;
  if (!Array.isArray(p.hours) || p.hours.length !== 7) return;
  const clock = (v: unknown): v is string => typeof v === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(v);
  const week: CameraDay[] = [];
  for (const [i, d] of p.hours.entries()) {
    if (d?.day !== i || !Array.isArray(d.periods) || d.periods.length > 24) return;
    const periods: CameraDay['periods'] = [];
    let last = '00:00:00';
    for (const slot of d.periods) {
      if (!clock(slot?.begin) || (!clock(slot.end) && slot.end !== '24:00:00') ||
          slot.begin < last || slot.begin >= slot.end) return;
      periods.push({begin: slot.begin, end: slot.end});
      last = slot.end;
    }
    week.push({day: i, periods});
  }
  return {week, readAt: p.hours_read_at};
}

const missingRef = (p: any, batch: any): CamSetMissing => {
  const ref: CamSetMissing = pageRef(p);
  if (['unsupported', 'incomplete', 'timeout', 'session', 'unavailable'].includes(p.reason)) ref.reason = p.reason;
  if (ref.reason === 'unsupported' || typeof p.retryable === 'boolean') ref.retryable = ref.reason !== 'unsupported' && p.retryable;
  const hours = alternateHours(p, batch);
  if (hours) ref.alternateHours = hours;
  return ref;
};

export function parseSettings(v: any): CamSettings | null {
  if (!v || typeof v !== 'object' || !Array.isArray(v.pages)) return null;
  if ('catalog' in v && (!Array.isArray(v.catalog) || !validKeys(v.catalog.map((p: any) => p?.key)))) return null;
  if (v.identity?.stored_serial?.length > 80 || v.identity?.observed_serial?.length > 80) return null;
  const s = v.supports || {};
  return {
    camera: str(v.camera, 120) || '', unit: str(v.unit, 80) || '', model: str(v.model, 60), firmware: str(v.firmware, 80),
    readAt: str(v.read_at, 40), partial: v.partial === true,
    catalog: v.catalog?.map(pageRef),
    unavailable: (Array.isArray(v.unavailable) ? v.unavailable : []).filter((p: any) => validKey(p?.key)).slice(0, 80).map((p: any) => missingRef(p, v)),
    identity: {verified: v.identity?.verified === true, storedSerial: str(v.identity?.stored_serial, 80), observedSerial: str(v.identity?.observed_serial, 80)},
    pages: v.pages.filter((p: any) => validKey(p?.key)).slice(0, 80).map((p: any) => ({
      ...pageRef(p), readAt: str(v.read_at, 40), write: p.write === true, watchful: p.watchful === true, data: p.data ?? null})),
    supports: {grid: Array.isArray(s.grid) ? s.grid.map(Number).slice(0, 2) : [0, 0], areas: Number(s.areas) || 0, light: s.light === true, sound: s.sound === true, talk: s.talk === true},
    recent: recentOf(v.recent),
  };
}

async function call(body: unknown, fetcher: typeof fetch, token?: string | null, signal?: AbortSignal): Promise<{status: number; json: any}> {
  const access = token === undefined ? await readParentAccessToken() : token;
  if (!access) return {status: 401, json: {error: 'Sign in to COS to continue.'}};
  const r = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store', signal});
  return {status: r.status, json: await r.json().catch(() => null)};
}
const failed = (r: {status: number; json: any}) => str(r.json?.error) || (r.status === 0 ? 'No connection.' : 'Camera settings did not answer (' + r.status + ').');

// The first session prioritizes common controls. The camera service owns the complete
// catalog, so adding a page there automatically includes it in the next full read.
const firstKeys = ['motion', 'motionGrid', 'intrusion', 'intrusionPlan', 'intrusionLink', 'privacy'];
const sameCamera = (a: CamSettings, b: CamSettings) =>
  a.camera === b.camera && a.unit === b.unit && a.model === b.model && a.firmware === b.firmware &&
  a.identity.observedSerial === b.identity.observedSerial && a.identity.storedSerial === b.identity.storedSerial &&
  a.identity.verified === b.identity.verified;
const transientRead = (r: {status: number; json: any}) =>
  ([0, 408, 500, 502, 503, 504, 546].includes(r.status) || (r.status === 200 && r.json == null)) &&
  !/identity|read_unavailable/.test(String(r.json?.status)) &&
  !/sign.in|login|password|serial|refused|permission|access denied/i.test(failed(r));

export async function readCamSettings(cameraId: number, fetcher: typeof fetch = fetch, token?: string | null,
  options: CamSettingsReadOptions = {}): Promise<CamSetAnswer<CamSettings>> {
  const manual = options.keys;
  if (manual && !validKeys(manual)) return {ok: false, error: 'Choose settings to retry.'};
  const canceled = {ok: false as const, error: 'Camera read canceled.'};
  const deadline = Date.now() + 90_000;
  if (options.signal?.aborted) return canceled;
  const access = token === undefined ? await readParentAccessToken().catch(() => null) : token;
  if (!access) return {ok: false, error: 'Sign in to COS to continue.'};

  const loaded = new Map<string, CamSetPage>();
  const missed = new Map<string, CamSetMissing>();
  let base: CamSettings | undefined;
  let wanted: CamSetRef[] = [];
  let queue = (manual || firstKeys).slice();
  let retrying = false, retryTotal = 0;
  let reconnect = true;
  while (queue.length && Date.now() < deadline) {
    if (options.signal?.aborted) return canceled;
    // A healthy camera can answer eight quick requests. Give slow pages
    // room for their full five seconds plus login in the 22-second session.
    const keys = queue.splice(0, retrying || manual ? 3 : 8);
    const timeout = AbortSignal.timeout(Math.max(1, Math.min(40_000, deadline - Date.now())));
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    const body = {action: 'read', camera_id: cameraId, keys, include_meta: !base};
    const r = await call(body, fetcher, access, signal).catch(() => ({status: 0, json: null}));
    if (options.signal?.aborted) return canceled;
    // A response body can be cut off even after the server sent a 200 header.
    if (r.status !== 200 || r.json == null) {
      if (!transientRead(r)) return {ok: false, error: failed(r), status: str(r.json?.status, 40) || undefined};
      if (!base) {
        // No catalog yet. Reconnect once on a transport failure, never on a refused login.
        if (manual || !reconnect) return {ok: false, error: failed(r)};
        reconnect = false;
        queue = keys;
        continue;
      }
    } else {
      const data = parseSettings(r.json);
      if (!data) return {ok: false, error: 'The answer could not be read.'};
      if (base && !sameCamera(base, data)) return {ok: false, status: 'identity_mismatch',
        error: 'The camera changed during the read. Reopen its card and verify its identity.'};
      // A previous server returns its entire result in one call and ignores keys.
      if (!base && !data.catalog) return data.pages.length
        ? {ok: true, data} : {ok: false, error: 'No camera settings were returned. Read again.'};
      if (!data.catalog || (base && (base.catalog?.length !== data.catalog.length ||
        data.catalog.some((p, i) => p.key !== base?.catalog?.[i].key))))
        return {ok: false, error: 'The settings list changed. Read the whole camera again.'};
      const id = data.identity;
      if (!id.observedSerial?.trim() || ((id.storedSerial || id.verified) && id.storedSerial !== id.observedSerial))
        return {ok: false, status: 'identity_unverified', error: 'COS could not verify the camera serial during the read.'};
      if (!base) {
        base = data;
        wanted = data.catalog.filter(p => !manual || manual.includes(p.key));
        if (manual && wanted.length !== manual.length) return {ok: false, error: 'The settings list changed. Read the whole camera again.'};
        queue = wanted.map(p => p.key).filter(k => !keys.includes(k));
      }
      // Only the first batch carries capabilities and history. Keep its metadata and
      // retain each page's own timestamp when a later batch recovers a missing value.
      base.readAt = data.readAt || base.readAt;
      for (const p of data.pages) {
        if (!keys.includes(p.key) || p.data == null) continue;
        loaded.set(p.key, {...p, write: p.write && id.verified});
        missed.delete(p.key);
      }
      for (const p of data.unavailable) {
        if (!keys.includes(p.key) || loaded.has(p.key)) continue;
        // Preserve the observed timestamp if a retry in this same scan has no
        // alternate reading. A successful native read removes the miss above.
        const earlier = missed.get(p.key)?.alternateHours;
        if (earlier && !p.alternateHours && p.reason !== 'unsupported') p.alternateHours = earlier;
        missed.set(p.key, p);
      }
    }
    for (const p of wanted) if (keys.includes(p.key) && !loaded.has(p.key) && !missed.has(p.key))
      missed.set(p.key, {...p, reason: timeout.aborted ? 'timeout' : 'unavailable', retryable: true});
    if (!queue.length && !retrying && !manual) {
      // Recover pages skipped by an expired session before spending the
      // remaining time on transfers that already stalled mid-response.
      const rank = (p: CamSetMissing) => p.reason === 'session' ? 0 : p.reason === 'incomplete' ? 2 : 1;
      queue = [...missed.values()].filter(p => p.retryable !== false).sort((a,b) => rank(a) - rank(b)).map(p => p.key);
      retryTotal = queue.length;
      retrying = retryTotal > 0;
    }
    options.progress?.({done: loaded.size + missed.size, total: wanted.length, loaded: loaded.size, retrying: retrying || !!manual,
      ...(retrying ? {retryTotal, retryDone: retryTotal - queue.length} : {})});
  }
  if (options.signal?.aborted) return canceled;
  if (!base) return {ok: false, error: 'Reading the camera timed out. Try again.'};
  const pages: CamSetPage[] = [], unavailable: CamSetMissing[] = [];
  for (const p of wanted) {
    const page = loaded.get(p.key);
    if (page) pages.push(page);
    else unavailable.push(missed.get(p.key) || {...p, reason: 'timeout', retryable: true});
  }
  return {ok: true, data: {...base, pages, unavailable, partial: unavailable.length > 0}};
}
export async function saveCamSetting(cameraId: number, key: string, data: unknown, fetcher: typeof fetch = fetch, token?: string | null, expected?: unknown): Promise<CamSetAnswer<CamSetSaved>> {
  try {
    const r = await call({action: 'set', camera_id: cameraId, key, data, expected}, fetcher, token);
    const j = r.json || {};
    if (r.status !== 200 || j.ok !== true) return {ok: false, error: failed(r), status: str(j.status, 40) || undefined,
      verification: str(j.verification, 40) || undefined, observed: j.observed ?? j.data ?? null,
      attempted: typeof j.attempted === 'boolean' ? j.attempted : undefined, recent: recentOf(j.recent)};
    // A successful PUT alone is not a verified save. Never substitute the requested value for a missing camera read.
    if (j.matches !== true || j.data == null) return {ok: false, status: 'unknown', verification: 'unknown', attempted: true,
      error: 'Not verified. COS could not confirm the saved value from the camera. Read again before changing it.', observed: j.data ?? null, recent: recentOf(j.recent)};
    return {ok: true, data: {ok: true, unchanged: j.unchanged === true, data: j.data, before: j.before, matches: true, verification: 'verified', warning: str(j.warning, 300), recent: recentOf(j.recent)}};
  } catch { return {ok: false, status: 'unknown', verification: 'unknown', attempted: true,
    error: 'Connection lost. The save outcome is unknown. Read again to see what the camera has before trying another change.'}; }
}
