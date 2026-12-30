// Record index reads only. No images, settings writes or playback downloads.
// A complete, empty index is different from a failed or truncated request.
import { channels, recordPage, storage } from './evidence.ts';
import { dayWindow, gapsOf, holesOf, judge, judgeRecorder, unionSeconds } from './rules.ts';

type Reply = { http: number; json: unknown };
type Read = (path: string, query?: string) => Promise<Reply>;
type Seg = { b: number; e: number; motion: boolean };
type Paths = { DETAIL: string; SEARCH: string; REC_CHANNELS: string; recSearch: (n: number) => string };
const emptyHistory = { days_held: null, oldest_at: null };

export function safeFailure(e: unknown): string {
  const m = (e as Error)?.message ?? '';
  if (/^(?:Device serial|No saved device serial|Record search|Recording index|Recorder channel|Storage|login refused|no digest challenge|Time limit|No assigned|No verified|Invalid connection)[a-zA-Z 0-9();.-]{0,75}$/.test(m)) return m;
  return /timeout|timed out|abort/i.test(m) ? 'Request timed out' : 'Connection interrupted';
}

export async function segments(read: Read, path: string, rec: boolean, b: number, e: number, depth=0): Promise<Seg[]> {
  const page = recordPage(await read(path, 'Begin=' + b + '&End=' + e), b, e, rec);
  if (!page.partial) return page.segments;
  if (depth >= 5 || e-b <= 600) throw new Error('Recording index truncated');
  const mid = Math.floor((b+e)/2);
  return [...await segments(read,path,rec,b,mid,depth+1), ...await segments(read,path,rec,mid,e,depth+1)];
}

async function dayIndex(read: Read, path: string, rec: boolean, b: number, e: number) {
  const all: Seg[] = [];
  for (let x=b; x<e; x+=21600) all.push(...await segments(read,path,rec,x,Math.min(e,x+21600)));
  return all;
}

// This is a sample of retention, never a guarantee of continuous coverage.
async function held(read: Read, path: string, rec: boolean) {
  try {
    const now = Math.floor(Date.now()/1000);
    let lo=0, hi=61;
    while (hi-lo>1) {
      const mid=(lo+hi)>>1, at=now-mid*86400;
      if ((await segments(read,path,rec,at,at+3600)).length) lo=mid;
      else hi=mid;
    }
    const starts=(await segments(read,path,rec,now-(lo+1)*86400,Math.min(now,now-lo*86400+3600))).map(x=>x.b);
    if (!starts.length) return emptyHistory;
    const oldest=Math.min(...starts);
    return {days_held: Math.round((now-oldest)/8640)/10, oldest_at:new Date(oldest*1000).toISOString()};
  } catch { return emptyHistory; }
}

export async function recordingDay(read: Read, paths: Paths, day: string, rec: boolean, gapsOnly=false) {
  const [b,e]=dayWindow(day);
  const cams = rec ? channels(await read(paths.REC_CHANNELS)) : [0];
  if (!cams.length) throw new Error('No assigned recorder channels');
  const gaps: unknown[] = [];
  const chans: Array<{n:number;rec:number}> = [];
  const unknown: Array<{n:number;error:string}> = [];
  let normal=0, motion=0;
  for (const n of cams) {
    try {
      const got=await dayIndex(read,rec?paths.recSearch(n):paths.SEARCH,rec,b,e);
      // Count overlapping events once. A motion-only stretch is still listed video.
      chans.push({n,rec:unionSeconds(got,b,e)});
      for (const [x,y] of gapsOf(got,b,e)) if (gaps.length<120) gaps.push(rec?[x,y,n,cams.length]:[x,y]);
      const ho=holesOf(got,b,e);
      if (ho.n) gaps.push(rec?{...ho,ch:n,chs:cams.length}:ho);
      for (const x of got) if (x.motion) motion++; else normal++;
    } catch (err) {
      if (gapsOnly) throw err;
      unknown.push({n,error:safeFailure(err)});
    }
  }
  return {chans, unknown, gaps, normal, motion};
}

// Must be called only after the live device serial matches the target.
export async function inspect(read: Read, paths: Paths, day: string, rec: boolean, placement: string|null, retention=true) {
  const [b,e]=dayWindow(day);
  // v30 (29 Dec 2026): a camera (never a recorder) whose storage page will not answer still gets its recording search, so
  // the night says whether it recorded instead of "could not check" every night. The storage error is kept with the row.
  let storageError: string | null = null;
  let disk: ReturnType<typeof storage>;
  try { disk=storage(await read(paths.DETAIL),rec); }
  catch (e) {
    const m=safeFailure(e);
    if (rec || !/^Storage/.test(m)) throw e;
    storageError=m; disk={sd_num:null as unknown as number,sd_status:null,total_mb:null,free_mb:null};
  }
  const idx=await recordingDay(read,paths,day,rec);
  const {chans,unknown,gaps,normal,motion}=idx;
  const error=unknown.length ? (rec ? 'Cam '+unknown.map(x=>x.n).join(', ')+' · ' : '')+unknown[0].error : null;
  const recorded_s=error ? null : Math.min(...chans.map(c=>c.rec));
  const path=rec && chans.length?paths.recSearch(chans[0].n):paths.SEARCH;
  // Extra searches cannot turn a complete day into a failed check.
  const prior=dayWindow(new Date(Date.parse(day+'T12:00:00Z')-7*86400000).toISOString().slice(0,10))[0];
  const week_old=retention && !error && recorded_s ? await segments(read,path,rec,prior+43200,prior+46800).then(x=>x.length>0).catch(()=>null) : null;
  const history=retention && !error && recorded_s ? await held(read,path,rec) : emptyHistory;
  const row={...disk,...history,reached:!error,error:error??storageError,recorded_s,segments:error?null:normal,motion_events:error?null:motion,
    week_old, gaps:error?null:gaps, day_s:e-b, placement, storage_unread:!!storageError};
  const verdict=error ? {verdict:placement==='SHOP'?'grey':'amber',reason:'Recording check incomplete · '+error}
    : rec ? judgeRecorder({placement,hdd_num:disk.sd_num,hdd_status:disk.sd_status,total_mb:disk.total_mb,
      chans,week_old,days_held:history.days_held,day_s:e-b}) : judge(row);
  return {...row,...verdict,channels:rec?chans:undefined,unknown};
}
