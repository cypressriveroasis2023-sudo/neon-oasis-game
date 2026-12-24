// Camera Desk (James, 11 Dec 2026: a COS tool to get into a camera, read its info and pull video clips; "a" = incident
// pulls first). Tech Check's cos-camera-desk does the work with the camera login stored on the server; the login never
// reaches the app. Owner and IT only (the function checks the sign-in). Alibi cameras only. Read-only at the camera.
import {readParentAccessToken} from './cosPowerAlarms';

// us-east-1: the region whose connections the camera routers accept (cron sends the same; 11 Dec 2026, taps from a phone landed elsewhere and were refused)
const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-camera-desk?forceFunctionRegion=us-east-1';

export type DeskCamera = {id: number; name: string; model: string | null; port: number | null; discoveryWarning?: string};
export type DeskSegment = {begin: number; end: number; motion: boolean};
export type DeskClip = {id?: number; at?: string; cameraId?: number; camera: string; begin: number; seconds: number; requestedSeconds?: number; bytes: number; by?: string | null; url: string | null; codec?: string; size?: string; case?: string | null; unit?: string;
  /** kept in Google Drive (url is its Drive page) */ drive?: boolean; receipt?: string; /** on this phone only (url is a blob: address) */ file?: File};
export type DeskInfo = {camera: string; address: string; model: string | null; firmware: string | null; hardware: string | null; serial: string | null; serialMatches: boolean; manufacturer: string | null; mac: string | null};
export type DeskAnswer<T> = {ok: true; data: T; warnings?: string[]} | {ok: false; error: string};

const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : NaN;
// The requested camera window and the returned MP4 duration can differ. Keep
// the original request for a later Drive pull, including with older services.
const clipRequestSeconds = (v: number) => Number.isFinite(v) ? Math.min(55, Math.max(5, Math.floor(v))) : undefined;
const str = (v: unknown, max = 200) => typeof v === 'string' ? v.slice(0, max) : null;
const validId = (v: unknown) => Number.isSafeInteger(v) && num(v) > 0;
const unixSecond = (v: unknown) => validId(v) && num(v) <= 253402300799; // reject milliseconds and dates beyond year 9999
const cameraName = (v: unknown) => str(v, 80)?.trim() || '';
// The current service echoes the name and window, and history includes a numeric ID.
// Older responses omit some of these fields. Never overwrite a conflicting value with the request.
const wrongCamera = (v: any, id: number) => (v?.cameraId !== undefined && v.cameraId !== id) || (v?.camera_id !== undefined && v.camera_id !== id);
const wrongClip = (v: any, id: number, start: number) => wrongCamera(v, id) || (v?.begin !== undefined && v.begin !== start);
const mismatch = {ok: false, error: 'The camera or time did not match the request. Refresh the camera list and try again.'} as const;
const signedPrefix = 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/';
function clipLink(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const u = new URL(value);
    if (u.username || u.password) return null;
    if (u.href.startsWith(signedPrefix) && u.searchParams.get('token')) return u.href;
    if (u.origin === 'https://drive.google.com' && /^\/file\/d\/[\w-]+(?:\/(?:view|edit))?\/?$/.test(u.pathname)) return u.href;
  } catch { /* A malformed link cannot be played or shared. */ }
  return null;
}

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
    validId(c?.id) && cameraName(c.name) ? [{id: c.id, name: cameraName(c.name), model: str(c.model, 40), port: validId(c.port) && c.port <= 65535 ? c.port : null, ...(str(c.discoveryWarning, 300) ? {discoveryWarning: str(c.discoveryWarning, 300)!} : {})}] : []);
}
export function parseSegments(v: any): DeskSegment[] {
  return (Array.isArray(v?.segments) ? v.segments : []).flatMap((s: any): DeskSegment[] =>
    unixSecond(s?.begin) && unixSecond(s.end) && s.end > s.begin && typeof s.motion === 'boolean' ? [{begin: s.begin, end: s.end, motion: s.motion}] : []);
}
export function parseClip(c: any): DeskClip | null {
  if (!unixSecond(c?.begin) || !(num(c.seconds) >= 0) || (c.cameraId != null && !validId(c.cameraId))) return null;
  const url = clipLink(c.url);
  return {id: validId(c.id) ? c.id : undefined, at: str(c.at, 40) || undefined, cameraId: validId(c.cameraId) ? c.cameraId : undefined,
    camera: cameraName(c.camera) || 'Camera', begin: c.begin, seconds: c.seconds,
    requestedSeconds: num(c.requestedSeconds) >= 5 && num(c.requestedSeconds) <= 55 ? Math.floor(c.requestedSeconds) : undefined, bytes: num(c.bytes) > 0 ? c.bytes : 0,
    by: str(c.by, 200), url, codec: str(c.codec, 10) || undefined, size: str(c.size, 20) || undefined,
    case: str(c.case, 80) || null, unit: str(c.unit, 80) || undefined, drive: url?.startsWith('https://drive.google.com/') || undefined};
}

export const deskCameras = (unit: string, f: typeof fetch = fetch, t?: string | null): Promise<DeskAnswer<DeskCamera[]>> =>
  call({action: 'cameras', unit}, f, t).then(r => {
    if (!r.ok) return r;
    const data = parseCameras(r.data);
    if (!Array.isArray(r.data.cameras) || (r.data.cameras.length && !data.length))
      return {ok: false, error: 'The camera list could not be read. No camera recordings have been searched.'};
    if (new Set(data.map(c => c.id)).size !== data.length)
      return {ok: false, error: 'More than one camera has the same ID. Check this unit’s camera list in COS.'};
    return data.length === r.data.cameras.length ? {ok: true, data}
      : {ok: true, data, warnings: ['Some camera records could not be read. This list is incomplete.']};
  });
export const deskClips = (unit: string, f: typeof fetch = fetch, t?: string | null): Promise<DeskAnswer<DeskClip[]>> =>
  call({action: 'clips', unit}, f, t).then(r => {
    if (!r.ok) return r;
    if (!Array.isArray(r.data.clips)) return {ok: false, error: 'The saved clip list could not be read.'};
    const data = r.data.clips.flatMap((row: any) => {
      const c = parseClip(row);
      return c?.url && cameraName(row.camera) ? [c] : [];
    });
    if (r.data.clips.length && !data.length) return {ok: false, error: 'No usable links came back for the saved clips. Refresh the list and try again.'};
    return data.length === r.data.clips.length ? {ok: true, data}
      : {ok: true, data, warnings: ['Some saved clips could not be opened. This list is incomplete.']};
  });
export const deskSearch = (cameraId: number, begin: number, end: number, f: typeof fetch = fetch, t?: string | null): Promise<DeskAnswer<DeskSegment[]> & {camera?: string}> =>
  call({action: 'search', camera_id: cameraId, begin, end}, f, t).then(r => {
    if (!r.ok) return r;
    if (wrongCamera(r.data, cameraId) || (r.data.begin !== undefined && r.data.begin !== begin) || (r.data.end !== undefined && r.data.end !== end)) return mismatch;
    if (!Array.isArray(r.data?.segments)) return {ok: false, error: 'The recording list was not returned. Recording availability is unknown.'};
    const data = parseSegments(r.data);
    if (r.data.segments.length && !data.length) return {ok: false, error: 'The recording list was unreadable. Recording availability is unknown.'};
    const warnings = (Array.isArray(r.data.warnings) ? r.data.warnings : []).map((w: unknown) => str(w, 300)).filter(Boolean) as string[];
    if (data.length !== r.data.segments.length) warnings.push('Some recording entries were unreadable. Recording coverage is incomplete.');
    if (!warnings.length && (r.data.complete === false || r.data.truncated === true || num(r.data.total) > data.length || num(r.data.listed) > data.length))
      warnings.push('The camera returned an incomplete recording list. Narrow the time window and try again.');
    const camera = cameraName(r.data.camera);
    return {ok: true, data, ...(camera ? {camera} : {}), ...(warnings.length ? {warnings} : {})};
  });
export const deskClip = (cameraId: number, begin: number, seconds: number, f: typeof fetch = fetch, t?: string | null, caseName?: string | null): Promise<DeskAnswer<DeskClip>> =>
  call(caseName ? {action: 'clip', camera_id: cameraId, begin, seconds, case: caseName} : {action: 'clip', camera_id: cameraId, begin, seconds}, f, t).then(r => {
    if (!r.ok) return r;
    if (wrongClip(r.data, cameraId, begin)) return mismatch;
    const c = parseClip(r.data);
    return c?.url && !c.drive ? {ok: true, data: {...c, requestedSeconds: clipRequestSeconds(seconds)}} : {ok: false, error: 'No usable clip link came back. Check saved clips before trying again.'};
  });
/* James, 13 Dec 2026: "use the person's phone to offload things and not the program itself. I don't want to keep anything
   unless we have to and then we use Drive." A pulled clip now comes straight to the phone and nothing is kept in COS;
   Keep in Drive saves it to his Google Drive ("COS Footage" / request name) when it has to be kept. */
const fileName = (camera: string, begin: number) => {
  const c = unixToCentral(begin);
  return (camera + '_' + c.date + '_' + c.time.replace(/:/g, '-') + '.mp4').replace(/[^A-Za-z0-9_.-]+/g, '_');
};
export async function deskClipPhone(cameraId: number, begin: number, seconds: number, caseName?: string | null, f: typeof fetch = fetch, token?: string | null, proof=false): Promise<DeskAnswer<DeskClip>> {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 120_000);
  try {
    const access = token === undefined ? await readParentAccessToken() : token;
    if (!access) return {ok: false, error: 'Sign in to COS to use the Camera Desk.'};
    const body: Record<string, unknown> = {action: 'clip', camera_id: cameraId, begin, seconds, to: 'phone'};
    if (caseName) body.case = caseName;
    if(proof)body.proof=true;
    const r = await f(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store', signal: controller.signal});
    if (r.status !== 200 || !/^video\/mp4(?:;|$)/i.test(r.headers.get('content-type') || '')) {
      const j = await r.json().catch(() => null);
      const reference = typeof j?.reference === 'string' && /^[0-9a-f-]{36}$/i.test(j.reference) ? ' Reference ' + j.reference.slice(0, 8) + '.' : '';
      return {ok: false, error: (str(j?.error, 400) || 'The Camera Desk could not answer (HTTP ' + r.status + ').') + reference};
    }
    // Older transfers can lack the metadata header. Allow Footage to decode
    // the bytes without claiming that the requested duration was returned.
    const header = r.headers.get('x-clip');
    let meta: any = header === null ? {camera: 'Camera', seconds: 0} : null;
    if (header) try { meta = JSON.parse(decodeURIComponent(header)); } catch { /* checked below */ }
    if (wrongClip(meta, cameraId, begin)) return mismatch;
    const camera = cameraName(meta?.camera);
    if (!camera || !(num(meta.seconds) >= 0)) return {ok: false, error: 'COS could not verify the camera and video length. Try pulling the clip again.'};
    const blob = await r.blob();
    if (!blob.size) return {ok: false, error: 'The camera returned an empty video file. The clip has not been retrieved.'};
    if (meta.bytes !== undefined && meta.bytes !== blob.size) return {ok: false, error: 'The video file size did not match the camera response. Try pulling the clip again.'};
    const file = new File([blob], fileName(camera, begin), {type: 'video/mp4'});
    return {ok: true, ...(header === null ? {warnings: ['The camera name and video length were not returned.']} : {}),
      data: {cameraId, camera, begin, seconds: meta.seconds, requestedSeconds: clipRequestSeconds(seconds), bytes: file.size,
      codec: str(meta.codec, 10) || undefined, size: str(meta.size, 20) || undefined, receipt: str(meta.receipt,3000) || undefined, unit:str(meta.unit,80)||undefined, case: caseName || null, url: URL.createObjectURL(file), file}};
  } catch { return {ok: false, error: controller.signal.aborted ? 'The video transfer timed out. The clip has not been retrieved.' : 'The Camera Desk could not be reached. Check the connection and try again.'}; }
  finally { clearTimeout(timer); }
}
// Send the exact already-reviewed file over the user's Internet connection.
// The server verifies the signed receipt and hash; it never contacts the camera.
async function uploadDeskFile(clip: DeskClip, action: 'keep'|'attach', label: string, fetcher: typeof fetch, token?:string|null):Promise<DeskAnswer<any>> {
  if (!clip.file || !clip.receipt) return {ok:false,error:'This file has no verified COS receipt. Save it to your device.'};
  try {
    const access=token===undefined?await readParentAccessToken():token;
    if(!access) return {ok:false,error:'Sign in to COS to save the video.'};
    const r=await fetcher(URL_+'&deskFile='+action,{method:'POST',headers:{Authorization:'Bearer '+access,'Content-Type':'video/mp4',
      'x-cos-receipt':clip.receipt,...(action==='keep'?{'x-cos-label':encodeURIComponent(label)}:{'x-cos-case':label})},
      body:clip.file,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(120000)});
    const j=await r.json().catch(()=>null);
    if(!r.ok||!j||j.error) return {ok:false,error:str(j?.error,400)||'Could not confirm the file save. Retry the same file.'};
    return {ok:true,data:j};
  }catch{return {ok:false,error:'Could not confirm the file save. Retry the same file.'};}
}
export async function deskKeepFile(c:DeskClip,label:string,f:typeof fetch=fetch,t?:string|null):Promise<DeskAnswer<DeskClip>>{
  const r=await uploadDeskFile(c,'keep',label,f,t);
  if(!r.ok)return r;
  const saved=parseClip(r.data);
  return saved?.drive&&saved.cameraId===c.cameraId&&saved.begin===c.begin&&saved.camera===c.camera&&saved.seconds===c.seconds&&saved.bytes===c.bytes?
    {ok:true,data:saved}:mismatch;
}
export type DeskCase={id:string;title:string};
const validCase=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(s);
export async function deskFileCases(clip:DeskClip,f:typeof fetch=fetch,t?:string|null):Promise<DeskAnswer<DeskCase[]>>{
  if(!clip.receipt)return {ok:false,error:'This file has no verified receipt.'};
  const r=await call({action:'file-cases',receipt:clip.receipt},f,t);
  if(!r.ok)return r;
  if(!Array.isArray(r.data.cases))return {ok:false,error:'Cases unavailable.'};
  return {ok:true,data:r.data.cases.filter((x:any)=>validCase(x?.id)&&typeof x.title==='string').map((x:any)=>({id:x.id,title:x.title.slice(0,160)}))};
}
export async function deskAttachFile(clip:DeskClip,id:string,f:typeof fetch=fetch,t?:string|null):Promise<DeskAnswer<boolean>>{
  if(!validCase(id))return {ok:false,error:'Choose a case.'};
  const r=await uploadDeskFile(clip,'attach',id,f,t);
  return !r.ok?r:r.data.attached===true&&r.data.caseId===id?{ok:true,data:true}:{ok:false,error:'Could not confirm the attachment.'};
}
export type DeskAttachment={cameraId:number;camera:string;begin:number;seconds:number;sha:string;url:string};
export async function deskCaseAttachments(id:string,f:typeof fetch=fetch,t?:string|null):Promise<DeskAnswer<DeskAttachment[]>>{
  if(!validCase(id))return {ok:false,error:'Choose a case.'};
  const r=await call({action:'case-attachments',id},f,t);
  if(!r.ok)return r;
  if(!Array.isArray(r.data.attachments))return {ok:false,error:'Attachments unavailable.'};
  const out:DeskAttachment[]=[];
  for(const x of r.data.attachments){
    let url:URL;try{url=new URL(x.url);}catch{return {ok:false,error:'Attachment link unavailable.'};}
    if(url.origin!=='https://goqrnolcvqnirjmzaeyk.supabase.co'||!url.pathname.startsWith('/storage/v1/object/sign/cos-investigations/'+id+'/desk-attachments/')||!url.searchParams.get('token')||
      !validId(x.cameraId)||!unixSecond(x.begin)||!(num(x.seconds)>=0)||typeof x.camera!=='string'||!/^([a-f0-9]{64})$/.test(x.sha))
      return {ok:false,error:'Attachment could not be verified.'};
    out.push({cameraId:x.cameraId,camera:x.camera,begin:x.begin,seconds:x.seconds,sha:x.sha,url:url.href});
  }
  return {ok:true,data:out};
}
export const deskClipDrive = (cameraId: number, begin: number, seconds: number, caseName?: string | null, f: typeof fetch = fetch, t?: string | null): Promise<DeskAnswer<DeskClip>> =>
  call({action: 'clip', camera_id: cameraId, begin, seconds, to: 'drive', ...(caseName ? {case: caseName} : {})}, f, t).then(r => {
    if (!r.ok) return r;
    if (wrongClip(r.data, cameraId, begin)) return mismatch;
    const c = parseClip(r.data);
    return c?.url && c.drive && cameraName(r.data.camera) ? {ok: true, data: {...c, cameraId, requestedSeconds: clipRequestSeconds(seconds)}} : {ok: false, error: 'The Drive save could not be confirmed. Check the COS Footage folder before trying again.'};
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
  call({action: 'requests'}, f, t).then(r => {
    if (!r.ok) return r;
    if (!Array.isArray(r.data.clips)) return {ok: false, error: 'The footage request list could not be read.'};
    const data = r.data.clips.map(parseClip).filter((c: DeskClip | null): c is DeskClip => !!c && !!c.url && !!c.case);
    return data.length === r.data.clips.length ? {ok: true, data}
      : {ok: true, data, warnings: ['Some footage requests could not be read. The list may be incomplete.']};
  });
export const deskInfo = (cameraId: number, f: typeof fetch = fetch, t?: string | null): Promise<DeskAnswer<DeskInfo>> =>
  call({action: 'info', camera_id: cameraId}, f, t).then(r => {
    if (!r.ok) return r;
    if (wrongCamera(r.data, cameraId)) return mismatch;
    const v = r.data;
    const data = {camera: cameraName(v.camera), address: str(v.address, 40) || '', model: str(v.model, 60), firmware: str(v.firmware, 80),
      hardware: str(v.hardware, 60), serial: str(v.serial, 60), serialMatches: v.serialMatches === true,
      manufacturer: str(v.manufacturer, 60), mac: str(v.mac, 40)};
    // Address and camera label come from COS even when the device returned no details.
    if (!data.camera || ![data.model, data.firmware, data.hardware, data.serial, data.manufacturer, data.mac].some(s => s?.trim()))
      return {ok: false, error: 'The camera did not return readable device information. Try again.'};
    return {ok: true, data};
  });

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
  const link = clipLink(url);
  if (!link?.startsWith(signedPrefix + 'incident-review/')) throw new Error('not a clip link');
  const r = await f(link, {signal: AbortSignal.timeout(120_000), redirect: 'error'});
  if (r.status !== 200) throw new Error('HTTP ' + r.status);
  if (!/^(video\/mp4|application\/octet-stream)(?:;|$)/i.test(r.headers.get('content-type') || '')) throw new Error('Expected a video file.');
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
  const file = new File(parts as BlobPart[], name, {type: 'video/mp4'});
  if (!file.size || (total && file.size !== total && !r.headers.get('content-encoding'))) throw new Error('Incomplete video download.');
  return file;
}
