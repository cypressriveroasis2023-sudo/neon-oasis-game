// Video wall (James, 11 Dec 2026: "I want to be able to view the cameras last image on each camera. Is there a way to get a
// video wall and see what is up or down?"). Tech Check's cos-camera-wall keeps one picture per
// Alibi camera (a one-frame MP4 from the live sub stream) and answers Owner and IT only. Read-only at the camera.
import {readParentAccessToken} from './cosPowerAlarms';

// us-east-1: the region whose connections the camera routers accept (cron sends the same; 11 Dec 2026, taps from a phone landed elsewhere and were refused)
const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-camera-wall?forceFunctionRegion=us-east-1';
export type WallCamera = {id: number; unit: string; camera: string; placement: string | null; customer: string | null; takenAt: string | null; triedAt: string | null; ok: boolean; error: string | null; url: string | null; thumb: string | null; lastThumb: string | null; lastThumbAt: string | null};
export type WallResult = {ok: true; data: WallCamera[]} | {ok: false; status: number; error?: string};

const s = (v: unknown, max = 160) => typeof v === 'string' ? v.slice(0, max) : null;
const pic = (v: unknown) => typeof v === 'string' && /^https:\/\/goqrnolcvqnirjmzaeyk\.supabase\.co\/storage\/v1\/object\/sign\/camera-wall\//.test(v) ? v : null;

export function parseWall(v: any): WallCamera[] | null {
  if (!v || !Array.isArray(v.cameras)) return null;
  return v.cameras.flatMap((c: any): WallCamera[] => typeof c?.id === 'number' && typeof c?.unit === 'string' && typeof c?.camera === 'string'
    ? [{id: c.id, unit: c.unit.slice(0, 80), camera: c.camera.slice(0, 80), placement: s(c.placement, 10), customer: s(c.customer, 120),
      takenAt: s(c.takenAt, 40), triedAt: s(c.triedAt, 40), ok: c.ok === true, error: s(c.error), url: pic(c.url), thumb: pic(c.thumb),
      lastThumb: pic(c.lastThumb), lastThumbAt: s(c.lastThumbAt, 40)}] : []);
}

async function call(body: Record<string, unknown>, fetcher: typeof fetch, token?: string | null, address = URL_) {
  const access = token === undefined ? await readParentAccessToken() : token;
  if (!access) return {status: 401, json: null as any};
  const response = await fetcher(address, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store'});
  return {status: response.status, json: await response.json().catch(() => null)};
}

export async function readWall(fetcher: typeof fetch = fetch, token?: string | null): Promise<WallResult> {
  try {
    const r = await call({action: 'read'}, fetcher, token);
    if (r.status !== 200) return {ok: false, status: r.status};
    const data = parseWall(r.json);
    return data ? {ok: true, data} : {ok: false, status: 502};
  } catch { return {ok: false, status: 0}; }
}

type PictureResult = {ok: true; url: string; takenAt: string} | {ok: false; error: string; skipped?: boolean; unverified?: boolean; denied?: boolean; uncertain?: boolean};

// Manual calls retain their existing body. A timed capture must target one camera on a verified A#.
async function pictureCall(body: Record<string, number | string>, fetcher: typeof fetch, token?: string | null, autoPid?: string, address = URL_) {
  if (autoPid === undefined) return call(body, fetcher, token, address);
  if (!/^[1-9][0-9]{0,14}$/.test(autoPid) || body.port === 0) return {status: 409, json: null};
  const signal = AbortSignal.timeout(38000);
  return call({...body, auto: true, pid: autoPid}, (url, init) => fetcher(url, {...init, signal}), token, address);
}

/** A fresh picture now (takes a few seconds; the camera gives one live session). */
export async function snapWall(cameraId: number, fetcher: typeof fetch = fetch, token?: string | null, autoPid?: string): Promise<PictureResult> {
  return snapAt({action: 'snap', camera_id: cameraId}, cameraId, '', URL_, fetcher, token, autoPid);
}
async function snapAt(body: Record<string, number | string>, id: number, folder: string, address: string, fetcher: typeof fetch, token?: string | null, autoPid?: string): Promise<PictureResult> {
  try {
    const r = await pictureCall(body, fetcher, token, autoPid, address);
    if (autoPid !== undefined && r.status === 409) return {ok:false, skipped:true, unverified:true, error:'Field camera not verified.'};
    if (autoPid !== undefined && r.status === 204) return {ok: false, skipped: true, error: ''};
    if (r.status === 401 || r.status === 403) return {ok: false, denied: true, error: 'Check your COS sign-in and camera access.'};
    const url = pic(r.json?.url);
    if (r.status === 200 && url) {
      const takenAt = s(r.json?.takenAt, 40);
      if (r.json.id !== id || new URL(url).pathname !== '/storage/v1/object/sign/camera-wall/' + folder + id + '.mp4')
        return {ok: false, error: 'The picture did not match this camera.'};
      if (!takenAt || !/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:?\d{2})$/.test(takenAt) || !Number.isFinite(Date.parse(takenAt)))
        return {ok: false, error: 'The picture time could not be verified.'};
      return {ok: true, url, takenAt};
    }
    return {ok: false, error: s(r.json?.error) || 'No picture came back (HTTP ' + r.status + ').'};
  } catch { return {ok: false, uncertain:true, error: 'The video wall could not be reached.'}; }
}

/* Cameras 2 to 4 behind a recorder (James, 24 Dec 2026: "i want the nvr units to show all 4 cameras like the other do on
   cos in the camera card when opend up"). COS lists a recorder as one device, so the wall keeps its camera 1; Tech Check's
   cos-nvr-pictures keeps the others, for the unit card only. id = 1,000,000 + recorder x 100 + channel, as on the Camera Desk. */
const NVR_URL = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-nvr-pictures?forceFunctionRegion=us-east-1';
export type NvrCamera = WallCamera & {recorder: number; channel: number};
export const nvrPictureId = (recorder: number, channel: number) => 1_000_000 + recorder * 100 + channel;
const nvrChannel = (recorder: unknown, channel: unknown) => Number.isSafeInteger(recorder) && (recorder as number) > 0 && [2, 3, 4].includes(channel as number);
export async function readNvrs(fetcher: typeof fetch = fetch, token?: string | null): Promise<{ok: true; data: NvrCamera[]} | {ok: false; status: number}> {
  try {
    const r = await call({action: 'read'}, fetcher, token, NVR_URL);
    if (r.status !== 200) return {ok: false, status: r.status};
    const rows = parseWall(r.json);
    if (!rows) return {ok: false, status: 502};
    const raw = new Map((r.json.cameras as any[]).map(c => [c?.id, c]));
    return {ok: true, data: rows.flatMap(row => {
      const {recorder, channel} = raw.get(row.id) || {};
      return nvrChannel(recorder, channel) && row.id === nvrPictureId(recorder, channel) ? [{...row, recorder, channel}] : [];
    })};
  } catch { return {ok: false, status: 0}; }
}
/** A fresh picture now from one camera behind a recorder: the same answer and checks as snapWall. */
export async function snapNvr(recorder: number, channel: number, fetcher: typeof fetch = fetch, token?: string | null, autoPid?: string): Promise<PictureResult> {
  if (!nvrChannel(recorder, channel)) return {ok: false, error: 'Choose a camera on this recorder.'};
  return snapAt({action: 'snap', recorder, channel}, nvrPictureId(recorder, channel), 'nvr/', NVR_URL, fetcher, token, autoPid);
}

// Masking must read the bytes belonging to this capture. The server replaces <id>.mp4 in place,
// so bypass both the saved Wall thumbnails and HTTP caches, even if a signed link is reused.
export async function captureSettingsFrame(cameraId: number, signal: AbortSignal, fetcher: typeof fetch = fetch, token?: string | null) {
  if (!Number.isSafeInteger(cameraId) || cameraId <= 0 || cameraId >= 1_000_000)
    return {ok: false as const, error: 'Choose a camera for this picture.'};
  const started = Date.now();
  const shot = await snapWall(cameraId, (url, init) => fetcher(url, {...init, signal}), token);
  if (!shot.ok) return shot;
  const at = Date.parse(shot.takenAt);
  if (at < started - 5000 || at > Date.now() + 5000)
    return {ok: false as const, error: 'The camera returned an unexpected picture time.'};
  const url = new URL(shot.url);
  url.searchParams.set('cacheNonce', String(at));
  const response = await fetcher(url.href, {cache: 'no-store', signal, redirect: 'error'});
  if (!response.ok) return {ok: false as const, error: 'The picture could not be loaded.'};
  const clip = await response.blob();
  if (!clip.size || clip.size > 8_000_000) return {ok: false as const, error: 'The picture could not be read.'};
  return {ok: true as const, clip, at};
}

// Matches cos-camera-wall/avigilon.ts. Port 0 requests the unit's cameras, but a returned JPEG always has a real port.
const avPorts = [1400, 1500, 1600, 1700, 1800, 1900];

/** A fresh picture now from one Sniper or CAM V camera (James, 15 Dec 2026: "if i press "new pic" in the camera area will it
    grab a new pic from the camera and update it"). One read-only still-picture request at that camera's own port. */
export async function snapAvig(device: number, port: number, fetcher: typeof fetch = fetch, token?: string | null, autoPid?: string): Promise<PictureResult> {
  if (!Number.isSafeInteger(device) || device <= 0 || (port !== 0 && !avPorts.includes(port)))
    return {ok: false, error: 'Choose a Sniper or CAM V camera for this picture.'};
  try {
    const r = await pictureCall({action: 'avsnap', device, port}, fetcher, token, autoPid);
    if (autoPid !== undefined && r.status === 409) return {ok:false, skipped:true, unverified:true, error:'Field camera not verified.'};
    if (autoPid !== undefined && r.status === 204) return {ok: false, skipped: true, error: ''};
    if (r.status === 401 || r.status === 403) return {ok: false, denied: true, error: 'Check your COS sign-in and camera access.'};
    const url = pic(r.json?.url);
    if (r.status === 200 && r.json?.ok === true && url) {
      const image = new URL(url);
      const ports = port === 0 ? avPorts : [port];
      if (!ports.some(p => image.pathname === '/storage/v1/object/sign/camera-wall/avigilon/' + device + '-' + p + '.jpg'))
        return {ok: false, error: 'The picture did not match this camera.'};
      const takenAt = s(r.json.at, 40);
      if (!takenAt || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/.test(takenAt) || !Number.isFinite(Date.parse(takenAt)))
        return {ok: false, error: 'The picture time could not be verified.'};
      // The server overwrites the same file. Reusing its link can show the previous JPEG.
      image.searchParams.set('cacheNonce', String(Date.parse(takenAt)));
      return {ok: true, url: image.href, takenAt};
    }
    return {ok: false, error: s(r.json?.error) || 'No picture came back (HTTP ' + r.status + ').'};
  } catch { return {ok: false, uncertain:true, error: 'The video wall could not be reached.'}; }
}

/* James, 13 Dec 2026 ("blank blue screen when I scroll ... the last pic shows slowly ... I need this to be super fast"):
   a phone that turned a picture into a JPEG hands it back, so the next phone (and this one after a refresh) shows the
   JPEG at once instead of turning the clip into a picture again. Kept by Tech Check as thumbs/<id>-<picture time>.jpg. */
export async function saveWallThumb(cameraId: number, takenAt: string, jpeg: Blob, fetcher: typeof fetch = fetch, token?: string | null): Promise<string | null> {
  try {
    if (jpeg.size < 100 || jpeg.size > 500_000) return null;
    const bytes = new Uint8Array(await jpeg.arrayBuffer());
    let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const r = await call({action: 'thumb', camera_id: cameraId, taken_at: takenAt, jpeg: btoa(bin)}, fetcher, token);
    return r.status === 200 ? pic(r.json?.thumb) : null;
  } catch { return null; }
}

/** A kept JPEG (a Tech Check signed link to camera-wall only), as a Blob the board can keep on the phone. */
export async function loadWallPicture(url: string, fetcher: typeof fetch = fetch): Promise<Blob | null> {
  try {
    if (!pic(url)) return null;
    const r = await fetcher(url, {cache: 'force-cache'});
    if (!r.ok) return null;
    const b = await r.blob();
    return b.size > 0 && b.size < 2_000_000 ? b : null;
  } catch { return null; }
}

/* The 30 s before a camera went offline (James, 11 Dec 2026, "a"): pulled from its SD card once it is back online. */
/* Recon pictures (James, 13 Dec 2026: "For the recons ... can't you just use that pic ... for my wall?"). Each Recon
   detector's newest photo from the Reconeyez events COS already keeps; read only. */
export type ReconPic = {id: number; device: string; name: string; unit: string; at: string; kind: string; battery: number | null; signal: number | null};
export async function readRecons(fetcher: typeof fetch = fetch, token?: string | null): Promise<{ok: true; data: ReconPic[]} | {ok: false; status: number}> {
  try {
    const r = await call({action: 'recons', hours: 168}, fetcher, token);
    if (r.status !== 200 || !Array.isArray(r.json?.recons)) return {ok: false, status: r.status};
    const data = (r.json.recons as any[]).flatMap(x => Number.isInteger(x?.id) && x.id > 0 && typeof x?.at === 'string'
      ? [{id: x.id, device: s(x.device, 40) || '', name: s(x.name, 80) || '', unit: s(x.unit, 120) || '', at: x.at.slice(0, 40), kind: s(x.kind, 10) || '',
        battery: typeof x.battery === 'number' ? x.battery : null, signal: typeof x.signal === 'number' ? x.signal : null}] : []);
    return {ok: true, data};
  } catch { return {ok: false, status: 0}; }
}
/** One Recon photo as a JPEG Blob (the server reads it from the private event archive). */
export async function loadReconPicture(eventId: number, fetcher: typeof fetch = fetch, token?: string | null): Promise<Blob | null> {
  try {
    const access = token === undefined ? await readParentAccessToken() : token;
    if (!access || !(eventId > 0)) return null;
    const r = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify({action: 'recon_pic', event_id: eventId}), cache: 'no-store'});
    if (r.status !== 200 || !/image\/jpeg/.test(r.headers.get('content-type') || '')) return null;
    const b = await r.blob();
    return b.size > 100 && b.size < 2_000_000 ? b : null;
  } catch { return null; }
}

/* Avigilon pictures (James, 15 Dec 2026: "i need to figure out a way to get my avigilon cameras and camv units to send a
   snapshot of the camera like all the others on the video wall"). Each camera of each Sniper and CAM V, a still picture the
   server takes with the stored Avigilon login; read only at the camera. */
export type AvPic = {device: number; unit: string; port: number; camera: string; at: string; url: string | null; skip: string | null; src: 'direct' | 'watchful'};
export type AvCandidateEvidence={port:number;status:string;lastAttemptAt:string|null;lastSavedAt:string|null;savedStillWithin30Minutes:boolean};
export type AvUnitCoverage={productId:string;device:number;unit:string;candidates:AvCandidateEvidence[];savedStillWithin30Minutes:boolean;everSavedStill:boolean};
export type AvCoverage={checkedAt:string;units:AvUnitCoverage[]};
export function parseAvCoverage(value:any):AvCoverage|null {
  if(!value?.ok||value.candidatePortsOnly!==true||value.liveVideoVerified!==false||value.recordingVerified!==false||
    !Number.isFinite(Date.parse(value.checkedAt))||!Array.isArray(value.units))return null;
  const units:AvUnitCoverage[]=value.units.flatMap((u:any)=>{
    if(!Number.isSafeInteger(u?.device)||u.device<=0||!/^\d+$/.test(String(u?.productId??''))||typeof u.unit!=='string'||!Array.isArray(u.candidates))return [];
    const candidates=u.candidates.flatMap((c:any)=>{
      if(![1400,1500,1600,1700,1800,1900].includes(c?.port)||typeof c.status!=='string')return [];
      const stamp=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v))?v:null;
      return [{port:c.port,status:c.status.slice(0,40),lastAttemptAt:stamp(c.lastAttemptAt),lastSavedAt:stamp(c.lastSavedAt),savedStillWithin30Minutes:c.savedStillWithin30Minutes===true}];
    });
    if(candidates.length!==6||new Set(candidates.map((c:AvCandidateEvidence)=>c.port)).size!==6)return [];
    return [{productId:String(u.productId),device:u.device,unit:u.unit.slice(0,80),candidates,savedStillWithin30Minutes:u.savedStillWithin30Minutes===true,everSavedStill:u.everSavedStill===true}];
  });
  return {checkedAt:value.checkedAt,units:units.slice(0,500)};
}
export async function readAvigs(fetcher: typeof fetch = fetch, token?: string | null): Promise<{ok: true; data: AvPic[];coverage:AvCoverage|null} | {ok: false; status: number}> {
  try {
    const r = await call({action: 'avigs'}, fetcher, token);
    if (r.status !== 200 || !Array.isArray(r.json?.avigs)) return {ok: false, status: r.status};
    const data = (r.json.avigs as any[]).flatMap((x): AvPic[] => Number.isInteger(x?.device) && Number.isInteger(x?.port) && typeof x?.unit === 'string'
      ? [{device: x.device, unit: x.unit.slice(0, 80), port: x.port, camera: s(x.camera, 40) || 'Camera', at: s(x.at, 40) || '', url: pic(x.url), skip: s(x.skip, 40), src: x.src === 'watchful' ? 'watchful' : 'direct'}] : []).slice(0, 600);
    return {ok: true, data,coverage:parseAvCoverage(r.json.coverage)};
  } catch { return {ok: false, status: 0}; }
}

export type DropClip = {id: number; cameraId: number; unit: string; camera: string; droppedAt: string; backAt: string | null;
  state: 'waiting' | 'pulled' | 'no_video' | 'failed' | 'gave_up'; error: string | null; seconds: number | null; url: string | null;
  /** 18 Dec 2026: the 30 s comes as up to three 10-second pieces, in order (only pieces with a link) */
  parts: {url: string; seconds: number | null}[]};
const clip = (v: unknown) => typeof v === 'string' && /^https:\/\/goqrnolcvqnirjmzaeyk\.supabase\.co\/storage\/v1\/object\/sign\/incident-review\//.test(v) ? v : null;
const STATES = new Set(['waiting', 'pulled', 'no_video', 'failed', 'gave_up']);
export function parseDrops(v: any): DropClip[] | null {
  if (!v || !Array.isArray(v.drops)) return null;
  return v.drops.flatMap((d: any): DropClip[] => typeof d?.id === 'number' && typeof d?.unit === 'string' && typeof d?.camera === 'string' && typeof d?.droppedAt === 'string' && STATES.has(d.state)
    ? [{id: d.id, cameraId: Number(d.cameraId) || 0, unit: d.unit.slice(0, 80), camera: d.camera.slice(0, 80), droppedAt: d.droppedAt.slice(0, 40), backAt: s(d.backAt, 40),
      state: d.state, error: s(d.error), seconds: typeof d.seconds === 'number' ? d.seconds : Number(d.seconds) || null, url: clip(d.url),
      parts: (Array.isArray(d.pieces) ? d.pieces : []).slice(0, 3).flatMap((p: any) => { const url = clip(p?.url); return url ? [{url, seconds: Number(p.seconds) || null}] : []; })}] : []).slice(0, 300);
}
export async function readDrops(fetcher: typeof fetch = fetch, token?: string | null): Promise<{ok: true; data: DropClip[]} | {ok: false; status: number}> {
  try {
    const r = await call({action: 'drops'}, fetcher, token);
    if (r.status !== 200) return {ok: false, status: r.status};
    const data = parseDrops(r.json);
    return data ? {ok: true, data} : {ok: false, status: 502};
  } catch { return {ok: false, status: 0}; }
}
