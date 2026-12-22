// SD cards (James, 11 Dec 2026): the daily SD card check, for the COS Board's SD cards tab. Tech Check's cos-sd-check
// reads every Alibi camera's card and recording list overnight (read-only) and answers Owner and IT only.
// Best-effort: when it cannot be read, the tab stays hidden and the board is unchanged.
import {readParentAccessToken} from './cosPowerAlarms';
import {isPlaybackPilotDay,parsePlaybackReport,type PlaybackReport} from './sdPlayback';

// us-east-1: the region whose connections the camera routers accept (cron sends the same; 11 Dec 2026, taps from a phone landed elsewhere and were refused)
const PLAYBACK_URL = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-sd-playback-report';
const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-sd-check?forceFunctionRegion=us-east-1';
export type SdVerdict = 'red' | 'offline' | 'login' | 'amber' | 'green' | 'grey';
export type SdCamera = {id: number; unit: string; camera: string; placement: string | null; customer: string | null; verdict: SdVerdict; reason: string; todo: string | null;
  recordedS: number | null; motion: number | null; weekOld: boolean | null; totalMb: number | null; freeMb: number | null; recorder: boolean; at: string | null;
  /* days of video the card / drive really holds (oldest recording; 12 Dec 2026) */
  daysHeld: number | null;
  /* why it recorded only part of the day, as COS worked it out (cos_sd_why_v1, 17 Dec 2026): power / battery / unitcams / somecams / camera / card / cos */
  cause: string | null; found: string | null};
/* Watchful vs camera schedule (James, 11 Dec 2026, option A): a gap is Watchful armed while the camera is not detecting. */
export type SchedCamera = {id: number | null; unit: string; camera: string; site: string | null; watchful: string | null; cameraAt: string | null; watchfulAt: string | null; verdict: 'gap' | 'extra' | 'match' | 'unlinked'; gapMin: number; extraMin: number; gaps: string[]; extras: string[]};
export type SchedReport = {checkedAt: string | null; watchfulAt: string | null; counts: {gap: number; extra: number; match: number; unlinked: number}; cameras: SchedCamera[]};
/* Card sizes (James, 12 Dec 2026): each camera's latest card size the SD check read, by size, by model, and the smallest ones by site. */
export type CardSize = {size: string; gb: number; n: number; field: number; shop: number};
export type CardModel = {model: string; n: number; sizes: Record<string, number>; noCard: number; unknown: number};
export type CardSmall = {unit: string; camera: string; customer: string | null; model: string | null; placement: string | null; gb: number | null};
export type CardsReport = {at: string | null; sizes: CardSize[]; noCard: number; unknown: number; drives: {size: string; gb: number; n: number}[]; drivesUnknown: number; models: CardModel[]; smallest: number | null; small: CardSmall[]};
export type SdReport = {day: string; checkedAt: string | null; counts: Record<SdVerdict | 'notChecked' | 'underWeek', number>; mailed: boolean; cameras: SdCamera[]; schedule: SchedReport | null; cards: CardsReport | null; playback?: PlaybackReport | null};
export type SdResult = {ok: true; data: SdReport} | {ok: false; status: number};

const VERDICTS = new Set(['red', 'offline', 'login', 'amber', 'green', 'grey']);
const n = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : null;
const s = (v: unknown, max = 160) => typeof v === 'string' ? v.slice(0, max) : null;

export function parseSdReport(v: any): SdReport | null {
  if (!v || typeof v !== 'object' || typeof v.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v.day)) return null;
  const day = Date.parse(v.day + 'T00:00:00Z');
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== v.day) return null;
  const c = v.counts || {};
  return {
    day: v.day, checkedAt: s(v.checkedAt, 40), mailed: !!v.mailed,
    counts: {red: n(c.red) ?? 0, offline: n(c.offline) ?? 0, login: n(c.login) ?? 0, amber: n(c.amber) ?? 0, green: n(c.green) ?? 0, grey: n(c.grey) ?? 0, notChecked: n(c.notChecked) ?? 0, underWeek: n(c.underWeek) ?? 0},
    cameras: (Array.isArray(v.cameras) ? v.cameras : []).flatMap((x: any): SdCamera[] => typeof x?.unit === 'string' && typeof x?.camera === 'string' && VERDICTS.has(x.verdict)
      ? [{id: n(x.id) ?? 0, unit: x.unit.slice(0, 80), camera: x.camera.slice(0, 80), placement: s(x.placement, 10), customer: s(x.customer, 120), verdict: x.verdict,
        reason: s(x.reason, 240) || '', todo: s(x.todo, 240), recordedS: n(x.recordedS), motion: n(x.motion), weekOld: typeof x.weekOld === 'boolean' ? x.weekOld : null,
        totalMb: n(x.totalMb), freeMb: n(x.freeMb), recorder: x.recorder === true, at: s(x.at, 40),
        daysHeld: (() => { const d = n(x.daysHeld); return d != null && d > 0 && d < 400 ? Math.round(d * 10) / 10 : null; })(),
        cause: s(x.cause, 20), found: s(x.found, 400)}] : []),
    schedule: parseSched(v.schedule),
    cards: parseCards(v.cards),
  };
}
export function parseCards(v: any): CardsReport | null {
  if (!v || typeof v !== 'object' || !Array.isArray(v.sizes)) return null;
  const sizeOk = (x: any) => typeof x?.size === 'string' && /^\d+ (GB|TB)$/.test(x.size);
  const counts = (o: any) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([k, n]) => /^\d+ (GB|TB)$/.test(k) && typeof n === 'number').slice(0, 12)) as Record<string, number>;
  return {at: s(v.at, 40),
    sizes: v.sizes.filter(sizeOk).slice(0, 12).map((x: any) => ({size: x.size, gb: n(x.gb) ?? 0, n: n(x.n) ?? 0, field: n(x.field) ?? 0, shop: n(x.shop) ?? 0})),
    noCard: n(v.noCard) ?? 0, unknown: n(v.unknown) ?? 0,
    drives: (Array.isArray(v.drives) ? v.drives : []).filter(sizeOk).slice(0, 12).map((x: any) => ({size: x.size, gb: n(x.gb) ?? 0, n: n(x.n) ?? 0})), drivesUnknown: n(v.drivesUnknown) ?? 0,
    models: (Array.isArray(v.models) ? v.models : []).filter((x: any) => typeof x?.model === 'string').slice(0, 60)
      .map((x: any) => ({model: x.model.slice(0, 40), n: n(x.n) ?? 0, sizes: counts(x.sizes), noCard: n(x.noCard) ?? 0, unknown: n(x.unknown) ?? 0})),
    smallest: n(v.smallest),
    small: (Array.isArray(v.small) ? v.small : []).filter((x: any) => typeof x?.unit === 'string' && typeof x?.camera === 'string').slice(0, 200)
      .map((x: any) => ({unit: x.unit.slice(0, 80), camera: x.camera.slice(0, 80), customer: s(x.customer, 120), model: s(x.model, 40), placement: s(x.placement, 10), gb: n(x.gb)}))};
}
export function parseSched(v: any): SchedReport | null {
  if (!v || typeof v !== 'object' || !v.counts) return null;
  const c = v.counts, list = (x: any) => Array.isArray(x) ? x.filter((g: any) => typeof g === 'string').slice(0, 56).map((g: string) => g.slice(0, 100)) : [];
  return {checkedAt: s(v.checkedAt, 40), watchfulAt: s(v.watchfulAt, 40),
    counts: {gap: n(c.gap) ?? 0, extra: n(c.extra) ?? 0, match: n(c.match) ?? 0, unlinked: n(c.unlinked) ?? 0},
    cameras: (Array.isArray(v.cameras) ? v.cameras : []).flatMap((x: any): SchedCamera[] => typeof x?.unit === 'string' && typeof x?.camera === 'string' && ['gap', 'extra', 'match', 'unlinked'].includes(x.verdict)
      ? [{id: n(x.id), unit: x.unit.slice(0, 80), camera: x.camera.slice(0, 80), site: s(x.site, 120), watchful: s(x.watchful, 120), cameraAt: s(x.cameraAt, 40), watchfulAt: s(x.watchfulAt, 40), verdict: x.verdict,
        gapMin: n(x.gapMin) ?? 0, extraMin: n(x.extraMin) ?? 0, gaps: list(x.gaps), extras: list(x.extras)}] : []).slice(0, 800)};
}

// A dated report link carries no credentials. Accept only a real completed Central day.
export function sdLatestDay(now = Date.now()): string {
  const today = new Intl.DateTimeFormat('sv-SE', {timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit'}).format(now);
  return new Date(Date.parse(today + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
}
export function sdLinkTarget(search: string, now = Date.now()): string | null {
  const value = new URLSearchParams(search).get('sdReport');
  if (value === 'latest') return value;
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(d) && new Date(d).toISOString().slice(0, 10) === value && value <= sdLatestDay(now) ? value : null;
}
export async function readSdCards(fetcher: typeof fetch = fetch, token?: string | null, day?: string): Promise<SdResult> {
  try {
    const access = token === undefined ? await readParentAccessToken() : token;
    if (!access) return {ok: false, status: 401};
    const response = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify({action: 'read', ...(day ? {day} : {})}), cache: 'no-store'});
    if (response.status !== 200) return {ok: false, status: response.status};
    const data = parseSdReport(await response.json());
    if(!data||(day&&data.day!==day))return {ok:false,status:502};
    // A separate role-gated read cannot block the original SD report. The
    // current pilot is explicitly limited to the two recording dates.
    if(isPlaybackPilotDay(data.day)){
      data.playback=null;
      try {
        const p=await fetcher(PLAYBACK_URL,{method:'POST',headers:{Authorization:'Bearer '+access,'Content-Type':'application/json'},body:JSON.stringify({day:data.day}),cache:'no-store',signal:AbortSignal.timeout(7000)});
        if(p.status===200)data.playback=parsePlaybackReport(await p.json(),data.day);
      }catch{/* show unavailable; preserve the recording index report */}
    }
    return {ok:true,data};
  } catch { return {ok: false, status: 0}; }
}
