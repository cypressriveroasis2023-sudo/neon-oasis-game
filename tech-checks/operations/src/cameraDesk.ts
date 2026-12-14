// Camera Desk (James, 11 Dec 2026: a COS tool to get into a camera, read its info and pull video clips; "a" = incident
// pulls first). Tech Check's cos-camera-desk does the work with the camera login stored on the server; the login never
// reaches the app. Owner and IT only (the function checks the sign-in). Alibi cameras only. Read-only at the camera.
import {readParentAccessToken} from './cosPowerAlarms';

// us-east-1: the region whose connections the camera routers accept (cron sends the same; 11 Dec 2026, taps from a phone landed elsewhere and were refused)
const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-camera-desk?forceFunctionRegion=us-east-1';

export type DeskCamera = {id: number; name: string; model: string | null; port: number | null; discoveryWarning?: string};
export type DeskSegment = {begin: number; end: number; motion: boolean};
export type DeskClip = {id?: number; at?: string; cameraId?: number; camera: string; begin: number; seconds: number; requestedSeconds?: number; bytes: number; by?: string | null; url: string | null; codec?: string; size?: string; case?: string | null; unit?: string;
  /** kept in Google Drive (url is its Drive page) */ drive?: boolean; /** on this phone only (url is a blob: address) */ file?: File};
export type DeskInfo = {camera: string; address: string; model: string | null; firmware: string | null; hardware: string | null; serial: string | null; serialMatches: boolean; manufacturer: string | null; mac: string | null};
export type DeskAnswer<T> = {ok: true; data: T; warnings?: string[]} | {ok: false; error: string};

const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : NaN;
// The requested camera window and the returned MP4 duration can differ. Keep
// the original request for a later Drive pull, including with older services.
const clipRequestSeconds = (v: number) => Number.isFinite(v) ? Math.min(55, Math.max(5, Math.floor(v))) : undefined;
const str = (v: unknown, max = 200) => typeof v === 'string' ? v.slice(0, max) : null;
const https = (v: unknown) => typeof v === 'string' && (/^https:\/\/goqrnolcvqnirjmzaeyk\.supabase\.co\//.test(v) || /^https:\/\/drive\.google\.com\//.test(v)) ? v : null;

async function call(body: Record<string, unknown>, fetcher: typeof fetch, token?: string | null): Promise<DeskAnswer<any>> {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 120_000);
  try {
    const access = token === undefined ? await readParentAccessToken() : token;
    if (!access) return {ok: false, error: 'Sign in to COS to use the Camera Desk.'};
    const response = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store', signal: controller.signal});
    const json = await response.json().catch(() => null);
    const reference = typeof json?.reference === 'string' && /^[0-9a-f-]{36}$/i.test(json.reference) ? ' Reference ' + json.reference.slice(0, 8) + '.' : '';
    if (response.status !== 200 || typeof json?.error === 'string') return {ok: false, error: (str(json?.error, 400) || 'The Camera Desk could not answer (HTTP ' + response.status + ').') + reference};
    if (!json || typeof json !== 'object' || Array.isArray(json)) return {ok: false, error: 'The Camera Desk returned an unreadable answer. The request has not been checked.'};
    return {ok: true, data: json};
  } catch { return {ok: false, error: controller.signal.aborted ? 'The Camera Desk request timed out. The result is unknown; try a shorter window.' : 'The Camera Desk could not be reached. Check the connection and try again.'}; }
  finally { clearTimeout(timer); }
}

export function parseCameras(v: any): DeskCamera[] {
  return (Array.isArray(v?.cameras) ? v.cameras : []).flatMap((c: any): DeskCamera[] =>
    num(c?.id) > 0 && typeof c?.name === 'string' ? [{id: c.id, name: c.name.slice(0, 80), model: str(c.model, 40), port: num(c.port) > 0 ? c.port : null, ...(str(c.discoveryWarning, 300) ? {discoveryWarning: str(c.discoveryWarning, 300)!} : {})}] : []);
}
export function parseSegments(v: any): DeskSegment[] {
  return (Array.isArray(v?.segments) ? v.segments : []).flatMap((s: any): DeskSegment[] =>
    num(s?.begin) > 0 && num(s?.end) > num(s?.begin) ? [{begin: s.begin, end: s.end, motion: s.motion === true}] : []);
}
export function parseClip(c: any): DeskClip | null {
  if (!c || num(c.begin) <= 0) return null;
  return {id: num(c.id) > 0 ? c.id : undefined, at: str(c.at, 40) || undefined, cameraId: num(c.cameraId) > 0 ? c.cameraId : undefined,
    camera: str(c.camera, 80) || 'Camera', begin: c.begin, seconds: num(c.seconds) > 0 ? c.seconds : 0,
    requestedSeconds: num(c.requestedSeconds) >= 5 && num(c.requestedSeconds) <= 55 ? Math.floor(c.requestedSeconds) : undefined, bytes: num(c.bytes) > 0 ? c.bytes : 0,
    by: str(c.by, 200), url: https(c.url), codec: str(c.codec, 10) || undefined, size: str(c.size, 20) || undefined,
    case: str(c.case, 80) || null, unit: str(c.unit, 80) || undefined, drive: c.drive === true || undefined};
}

export const deskCameras = (unit: string, f: typeof fetch = fetch, t?: string | null): Promise<DeskAnswer<DeskCamera[]>> =>
  call({action: 'cameras', unit}, f, t).then(r => !r.ok ? r : !Array.isArray(r.data?.cameras)
    ? {ok: false, error: 'The camera list was not returned. No camera recordings have been searched.'} : {ok: true, data: parseCameras(r.data)});
export const deskClips = (unit: string, f: typeof fetch = fetch, t?: string | null): Promise<DeskAnswer<DeskClip[]>> =>
  call({action: 'clips', unit}, f, t).then(r => r.ok ? {ok: true, data: (Array.isArray(r.data?.clips) ? r.data.clips : []).map(parseClip).filter(Boolean)} : r);
export const deskSearch = (cameraId: number, begin: number, end: number, f: typeof fetch = fetch, t?: string | null): Promise<DeskAnswer<DeskSegment[]>> =>
  call({action: 'search', camera_id: cameraId, begin, end}, f, t).then(r => {
    if (!r.ok) return r;
    if (!Array.isArray(r.data?.segments)) return {ok: false, error: 'The recording list was not returned. Recording availability is unknown.'};
    const data = parseSegments(r.data);
    if (r.data.segments.length && !data.length) return {ok: false, error: 'The recording list was unreadable. Recording availability is unknown.'};
    const warnings = (Array.isArray(r.data.warnings) ? r.data.warnings : []).map((w: unknown) => str(w, 300)).filter(Boolean) as string[];
    if (data.length !== r.data.segments.length) warnings.push('Some recording entries were unreadable. Recording coverage is incomplete.');
    if (r.data.complete === false && !warnings.length) warnings.push('The camera returned an incomplete recording list. Narrow the time window and try again.');
    return {ok: true, data, ...(warnings.length ? {warnings} : {})};
  });
export const deskClip = (cameraId: number, begin: number, seconds: number, f: typeof fetch = fetch, t?: string | null, caseName?: string | null): Promise<DeskAnswer<DeskClip>> =>
  call(caseName ? {action: 'clip', camera_id: cameraId, begin, seconds, case: caseName} : {action: 'clip', camera_id: cameraId, begin, seconds}, f, t).then(r => {
    if (!r.ok) return r;
    const c = parseClip(r.data);
    return c && c.url ? {ok: true, data: {...c, requestedSeconds: clipRequestSeconds(seconds)}} : {ok: false, error: 'The clip was made but no link came back. Look under Clips pulled.'};
  });
/* James, 13 Dec 2026: "use the person's phone to offload things and not the program itself. I don't want to keep anything
   unless we have to and then we use Drive." A pulled clip now comes straight to the phone and nothing is kept in COS;
   Keep in Drive saves it to his Google Drive ("COS Footage" / request name) when it has to be kept. */
const fileName = (camera: string, begin: number) => {
  const c = unixToCentral(begin);
  return (camera + '_' + c.date + '_' + c.time.replace(/:/g, '-') + '.mp4').replace(/[^A-Za-z0-9_.-]+/g, '_');
};
export async function deskClipPhone(cameraId: number, begin: number, seconds: number, caseName?: string | null, f: typeof fetch = fetch, token?: string | null): Promise<DeskAnswer<DeskClip>> {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 120_000);
  try {
    const access = token === undefined ? await readParentAccessToken() : token;
    if (!access) return {ok: false, error: 'Sign in to COS to use the Camera Desk.'};
    const body: Record<string, unknown> = {action: 'clip', camera_id: cameraId, begin, seconds, to: 'phone'};
    if (caseName) body.case = caseName;
    const r = await f(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store', signal: controller.signal});
    if (r.status !== 200 || !/video\/mp4/i.test(r.headers.get('content-type') || '')) {
      const j = await r.json().catch(() => null);
      const reference = typeof j?.reference === 'string' && /^[0-9a-f-]{36}$/i.test(j.reference) ? ' Reference ' + j.reference.slice(0, 8) + '.' : '';
      return {ok: false, error: (str(j?.error, 400) || 'The Camera Desk could not answer (HTTP ' + r.status + ').') + reference};
    }
    let meta: any = {};
    try { meta = JSON.parse(decodeURIComponent(r.headers.get('x-clip') || '')); } catch { /* the video still plays */ }
    const blob = await r.blob();
    if (!blob.size) return {ok: false, error: 'The camera returned an empty video file. The clip has not been retrieved.'};
    const camera = str(meta.camera, 80) || 'Camera';
    const file = new File([blob], fileName(camera, begin), {type: 'video/mp4'});
    return {ok: true, data: {cameraId, camera, begin, seconds: num(meta.seconds) > 0 ? meta.seconds : seconds, requestedSeconds: clipRequestSeconds(seconds), bytes: file.size,
      codec: str(meta.codec, 10) || undefined, size: str(meta.size, 20) || undefined, case: caseName || null, url: URL.createObjectURL(file), file}};
  } catch { return {ok: false, error: controller.signal.aborted ? 'The video transfer timed out. The clip has not been retrieved.' : 'The Camera Desk could not be reached. Check the connection and try again.'}; }
  finally { clearTimeout(timer); }
}
export const deskClipDrive = (cameraId: number, begin: number, seconds: number, caseName?: string | null, f: typeof fetch = fetch, t?: string | null): Promise<DeskAnswer<DeskClip>> =>
  call({action: 'clip', camera_id: cameraId, begin, seconds, to: 'drive', ...(caseName ? {case: caseName} : {})}, f, t).then(r => {
    if (!r.ok) return r;
    const c = parseClip(r.data);
    return c && c.url ? {ok: true, data: {...c, cameraId, requestedSeconds: clipRequestSeconds(seconds), drive: true}} : {ok: false, error: 'Saved, but Drive gave no link back.'};
  });
/* Look for it (James, 13 Dec 2026: "guy stealing a box. Cos would look for that in the footage"). The phone makes a still
   of each moment and sends up to 8 at a time with what the person is looking for; the server scores each 0-100 against
   it. Nothing is kept. */
export type DeskLook = {key: string; score: number; note: string};
export const deskLook = (want: string, frames: {key: string; jpeg: string}[], f: typeof fetch = fetch, t?: string | null): Promise<DeskAnswer<DeskLook[]>> =>
  call({action: 'look', want, frames}, f, t).then(r => r.ok ? {ok: true, data: (Array.isArray(r.data?.results) ? r.data.results : [])
    .map((x: any) => ({key: str(x?.key, 80) || '', score: Math.max(0, Math.min(100, Math.round(num(x?.score) || 0))), note: str(x?.note, 160) || ''}))
    .filter((x: DeskLook) => !!x.key)} : r);
/* Watchful alarms for a site (James, 13 Dec 2026: "Mario trying to figure out if we dispatched on them ... I need to be able
   to get it"). Read only in Watchful; what was done about each alarm: police, guard, talkdown, keyholder. */
export type DeskAlarm = {ref: string; at: string; status: string; title: string; seen: string; by: string; outcome: string; done: string[]; doneAt: string | null; actions: {kind: string; at: string | null}[]; reviewUrl: string | null; open: boolean; handled: string};
export type DeskAlarmWindow = {begin: number; end: number};
export type DeskAlarms = {site: {id: string; name: string} | null; maybe: {id: string; name: string}[]; hours: number; alarms: DeskAlarm[]; readAt: string | null; range: DeskAlarmWindow | null; complete: boolean; truncated: boolean; note: string; eventsIncluded: false; clipsIncluded: false};
function watchfulReviewUrl(value: unknown, siteId: string | undefined, ref: string): string | null {
  if (typeof value !== 'string' || !siteId || !/^A-\d+$/.test(ref)) return null;
  try {
    const u = new URL(value);
    return u.origin === 'https://v2.watchful.co.nz' && !u.username && !u.password &&
      /^\/customer\/[0-9a-f-]{36}\/project\/[0-9a-f-]{36}$/i.test(u.pathname) && u.pathname.endsWith('/' + siteId) &&
      u.searchParams.get('tab') === 'alerts' && u.searchParams.get('alertId') === ref ? u.toString() : null;
  } catch { return null; }
}
export const deskAlarms = (site: string, also: string[], hours: number, siteId?: string, range?: DeskAlarmWindow, f: typeof fetch = fetch, t?: string | null): Promise<DeskAnswer<DeskAlarms>> =>
  call({action: 'alarms', site, also, hours, ...(siteId ? {site_id: siteId} : {}), ...(range ? {begin: range.begin, end: range.end} : {})}, f, t).then(r => {
    if (!r.ok) return r;
    const d = r.data || {};
    if (!Array.isArray(d.alarms)) return {ok: false, error: 'Watchful returned no usable incident list. Dispatch status has not been verified.'};
    const returnedRange = num(d.range?.begin) > 0 && num(d.range?.end) > num(d.range?.begin) ? {begin: d.range.begin, end: d.range.end} : null;
    if (range && (!returnedRange || returnedRange.begin !== range.begin || returnedRange.end !== range.end)) return {ok: false, error: 'Watchful did not confirm the selected date and time. Update the Camera Desk service before using this result for a report.'};
    const site_ = d.site && typeof d.site.id === 'string' ? {id: d.site.id, name: str(d.site.name, 160) || ''} : null;
    const maybe = (Array.isArray(d.maybe) ? d.maybe : []).filter((x: any) => x && typeof x.id === 'string').map((x: any) => ({id: x.id, name: str(x.name, 160) || ''}));
    const alarms = (Array.isArray(d.alarms) ? d.alarms : []).map((x: any) => ({
      ref: str(x?.ref, 30) || '', at: str(x?.at, 40) || '', status: str(x?.status, 40) || '', title: str(x?.title, 80) || '',
      seen: str(x?.seen, 300) || '', by: str(x?.by, 60) || '', outcome: str(x?.outcome, 80) || '',
      done: (Array.isArray(x?.done) ? x.done : []).map((k: any) => str(k, 20) || '').filter(Boolean),
      doneAt: str(x?.doneAt, 40) || null,
      actions: (Array.isArray(x?.actions) ? x.actions : []).map((a: any) => ({kind: str(a?.kind, 40) || '',
        at: typeof a?.at === 'string' && Number.isFinite(Date.parse(a.at)) ? str(a.at, 40) : null})).filter((a: any) => a.kind),
      reviewUrl: watchfulReviewUrl(x?.reviewUrl, site_?.id, str(x?.ref, 30) || ''), open: !!x?.open, handled: str(x?.handled, 60) || ''}))
      .filter((x: DeskAlarm) => !!x.at);
    return {ok: true, data: {site: site_, maybe, hours: num(d.hours) || hours, alarms, readAt: str(d.readAt, 40) || null, range: returnedRange,
      complete: d.complete === true, truncated: d.truncated === true || d.complete !== true, note: str(d.note, 500) || (d.complete !== true ? 'Completeness of this Watchful read has not been confirmed.' : ''), eventsIncluded: false, clipsIncluded: false}};
  });
/** Footage requests (James, 12 Dec 2026): every clip pulled under a request name in the last 60 days, links good for 7 days. */
export const deskRequests = (f: typeof fetch = fetch, t?: string | null): Promise<DeskAnswer<DeskClip[]>> =>
  call({action: 'requests'}, f, t).then(r => r.ok ? {ok: true, data: (Array.isArray(r.data?.clips) ? r.data.clips : []).map(parseClip).filter((c: DeskClip | null): c is DeskClip => !!c && !!c.url && !!c.case)} : r);
export const deskInfo = (cameraId: number, f: typeof fetch = fetch, t?: string | null): Promise<DeskAnswer<DeskInfo>> =>
  call({action: 'info', camera_id: cameraId}, f, t).then(r => r.ok ? {ok: true, data: {
    camera: str(r.data?.camera, 80) || '', address: str(r.data?.address, 40) || '', model: str(r.data?.model, 60), firmware: str(r.data?.firmware, 80),
    hardware: str(r.data?.hardware, 60), serial: str(r.data?.serial, 60), serialMatches: r.data?.serialMatches === true,
    manufacturer: str(r.data?.manufacturer, 60), mac: str(r.data?.mac, 40)}} : r);

/** A wall-clock time in Central (America/Chicago) to unix seconds. date "2026-12-10", time "13:15" or "13:15:20". */
export function centralToUnix(date: string, time: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date), t = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(time);
  if (!m || !t) return NaN;
  if (+t[1] > 23 || +t[2] > 59 || +(t[3] || 0) > 59 || +m[2] < 1 || +m[2] > 12 || +m[3] < 1 || +m[3] > 31) return NaN;
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +t[1], +t[2], +(t[3] || 0));
  if (new Date(wall).toISOString().slice(0, 10) !== date) return NaN;
  const offset = (at: number) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone: 'America/Chicago', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'})
      .formatToParts(new Date(at)).map(x => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - at;
  };
  let guess = wall - offset(wall);
  guess = wall - offset(guess);
  // Reject the spring DST gap rather than silently searching a different hour.
  if (guess + offset(guess) !== wall) return NaN;
  return Math.floor(guess / 1000);
}
/** Unix seconds to Central "YYYY-MM-DD" and "HH:MM:SS". */
export function unixToCentral(sec: number): {date: string; time: string} {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone: 'America/Chicago', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'})
    .formatToParts(new Date(sec * 1000)).map(x => [x.type, x.value]));
  return {date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}:${p.second}`};
}

/* Save video (James, 12 Dec 2026): read a pulled clip into the app as a file, with progress, so the phone never leaves
   COS to open it. Only our own signed storage links are read. */
export async function deskFetchClip(url: string, name: string, progress?: (pct: number) => void, f: typeof fetch = fetch): Promise<File> {
  if (!https(url) || !/\.supabase\.co\/storage\/v1\/object\/sign\/incident-review\//.test(url)) throw new Error('not a clip link');
  const r = await f(url);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const total = Number(r.headers.get('content-length')) || 0;
  const parts: Uint8Array[] = [];
  let got = 0;
  const rd = r.body && (r.body as any).getReader ? r.body.getReader() : null;
  if (rd) {
    for (;;) {
      const {done, value} = await rd.read();
      if (done) break;
      parts.push(value); got += value.length;
      if (total && progress) progress(Math.min(99, Math.round(got * 100 / total)));
    }
  } else parts.push(new Uint8Array(await r.arrayBuffer()));
  return new File(parts as BlobPart[], name, {type: 'video/mp4'});
}
