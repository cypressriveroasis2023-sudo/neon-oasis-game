// Up and down history on the unit card (James, 28 Dec 2026: "a better grasp on the cameras and locations and when they are
// up and down"; chose A: Sites first, then up/down history). Tech Check keeps a row each time a camera goes up or down
// (app_private.camera_updown, written by the minute check and the camera sweep by the board's own rules; one miss or a
// missing reading writes nothing). cos-down-alerts action "updown" reads one unit's rows. Owner and IT; read only.
import {readParentAccessToken} from './cosPowerAlarms';

const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-down-alerts';
export type UpdownChange = {state: 'up' | 'down'; at: number};
export type UpdownCamera = {id: number; name: string; first: number | null; before: 'up' | 'down' | null; changes: UpdownChange[]};
export type UnitUpdown = {since: number; cameras: UpdownCamera[]};
export type UpdownAnswer = {ok: true; data: UnitUpdown} | {ok: false; status: number; error: string};

const ms = (v: unknown) => { const t = typeof v === 'string' ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : null; };
const state = (v: unknown) => v === 'up' || v === 'down' ? v : null;

export function parseUpdown(v: any): UnitUpdown | null {
  if (!v || typeof v !== 'object' || !Array.isArray(v.cameras)) return null;
  const since = ms(v.since); if (since === null) return null;
  return {since, cameras: v.cameras.slice(0, 32).map((c: any) => ({
    id: Number(c?.id) || 0, name: typeof c?.name === 'string' ? c.name.slice(0, 120) : 'Camera', first: ms(c?.first), before: state(c?.before),
    changes: (Array.isArray(c?.changes) ? c.changes : []).map((x: any) => ({state: state(x?.state), at: ms(x?.at)}))
      .filter((x: any) => x.state && x.at !== null).sort((a: UpdownChange, b: UpdownChange) => a.at - b.at).slice(-2000),
  }))};
}

export type Spell = {from: number; to: number | null; /** true when COS did not keep a record yet at `from` (window start). */ open: boolean};
/** One camera's down spells inside the window, oldest first, its state now and the total time down in the window. */
export function spells(c: UpdownCamera, since: number, now: number): {down: Spell[]; now: 'up' | 'down' | null; nowSince: number | null; downMs: number; known: number | null} {
  const known = c.first === null ? null : Math.max(since, c.first);
  const down: Spell[] = [];
  let cur = c.before, start: number | null = c.before === 'down' ? since : null, last = c.before ? since : null;
  for (const x of c.changes) {
    if (x.state === cur) continue;
    if (x.state === 'down') start = x.at;
    else if (start !== null) { down.push({from: start, to: x.at, open: start === since && c.before === 'down'}); start = null; }
    cur = x.state; last = x.at;
  }
  if (cur === 'down' && start !== null) down.push({from: start, to: null, open: start === since && c.before === 'down'});
  const downMs = down.reduce((n, s) => n + Math.max(0, (s.to ?? now) - Math.max(s.from, since)), 0);
  return {down, now: cur, nowSince: last, downMs, known};
}

/** "2 h 10 min", "3 days 4 h", "45 min" */
export function span(msLen: number): string {
  const m = Math.max(0, Math.round(msLen / 60000));
  if (m < 60) return m + ' min';
  const h = Math.floor(m / 60), rest = m % 60;
  if (h < 24) return h + ' h' + (rest ? ' ' + rest + ' min' : '');
  const d = Math.floor(h / 24), hr = h % 24;
  return d + (d === 1 ? ' day' : ' days') + (hr ? ' ' + hr + ' h' : '');
}

export async function readUnitUpdown(unit: string, days = 30, fetcher: typeof fetch = fetch, token?: string | null): Promise<UpdownAnswer> {
  try {
    const access = token === undefined ? await readParentAccessToken() : token;
    if (!access) return {ok: false, status: 401, error: 'Sign in to COS to continue.'};
    const r = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'},
      body: JSON.stringify({action: 'updown', unit, days}), cache: 'no-store'});
    const j = await r.json().catch(() => null) as any;
    const data = r.status === 200 ? parseUpdown(j?.updown) : null;
    if (!data) return {ok: false, status: r.status, error: typeof j?.error === 'string' ? j.error.slice(0, 200) : 'The history could not be read.'};
    return {ok: true, data};
  } catch { return {ok: false, status: 0, error: 'No connection.'}; }
}
