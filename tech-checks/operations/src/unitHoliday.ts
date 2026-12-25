// The unit card's Holiday schedule (James, 24 Dec 2026: "if the camera im looking at is in the middle of a holiday
// scheudle then there should be an area on the camera card when opened to see it").
// Tech Check's cos-match-watchful action "holiday" reads what the holiday writers saved for this unit (read only):
// the customer's answer, the site's window, each camera's 24-hour plan and the normal hours it goes back to.
// Owner and IT only; the server checks the person.
import {readParentAccessToken} from './cosPowerAlarms';
import type {HolidayCoverage} from './holidayCalModel';

const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-match-watchful?forceFunctionRegion=us-east-1';

export type HolidayState = 'on' | 'starting' | 'due' | 'ending' | 'late' | 'soon' | 'between' | 'back' | 'hand';
export type HolidayWindow = {name: string; start: string; end: string; startAt: string; endAt: string; now: boolean; done: boolean};
export type HolidayCamera = {id: number; name: string; recorder: boolean; on: boolean; verified: boolean | null; checkedAt: string | null;
  backAt: string | null; error: string | null; last: {action: string; outcome: string; detail: string | null; at: string | null} | null};
export type UnitHoliday = {coverage?: HolidayCoverage | null; label: string; name: string; practice: boolean; state: HolidayState; hand: boolean; site: string | null; watchful: string | null;
  choice: string | null; choiceText: string | null; answeredAt: string | null; answeredBy: string | null;
  windows: HolidayWindow[]; current: number | null; next: number | null; cameras: HolidayCamera[]; others: number;
  normal: string[] | null; entries: {name: string; start: string; end: string}[]; paused: boolean; holdNote: string | null};
export type HolidayAnswer = {ok: true; data: UnitHoliday | null} | {ok: false; status: number; error: string};

const STATES = new Set(['on', 'starting', 'due', 'ending', 'late', 'soon', 'between', 'back', 'hand']);
const str = (v: unknown, max = 200) => typeof v === 'string' ? v.slice(0, max) : null;
const idx = (v: unknown, n: number) => Number.isInteger(v) && (v as number) >= 0 && (v as number) < n ? v as number : null;

export function parseHoliday(v: any): UnitHoliday | null {
  if (!v || typeof v !== 'object' || !STATES.has(v.state) || !Array.isArray(v.windows)) return null;
  const windows = v.windows.slice(0, 4).filter((w: any) => w && typeof w.start_at === 'string' && typeof w.end_at === 'string')
    .map((w: any) => ({name: str(w.name, 80) || 'Holiday', start: str(w.start, 19) || '', end: str(w.end, 19) || '', startAt: w.start_at, endAt: w.end_at, now: w.now === true, done: w.done === true}));
  return {
    coverage: v.coverage && Array.isArray(v.coverage.targets) && Array.isArray(v.coverage.unknown) && Array.isArray(v.coverage.manual) && v.coverage.watchful ? v.coverage as HolidayCoverage : null,
    label: str(v.label, 80) || '', name: str(v.name, 80) || 'Holiday', practice: v.practice === true, state: v.state, hand: v.hand === true,
    site: str(v.site, 160), watchful: str(v.watchful, 160), choice: str(v.choice, 40), choiceText: str(v.choice_text, 80),
    answeredAt: str(v.answered_at, 40), answeredBy: str(v.answered_by, 40),
    windows, current: idx(v.current, windows.length), next: idx(v.next, windows.length),
    cameras: (Array.isArray(v.cameras) ? v.cameras : []).slice(0, 16).map((c: any) => ({
      id: Number(c?.id) || 0, name: str(c?.name, 120) || 'Camera', recorder: c?.recorder === true, on: c?.on === true,
      verified: c?.verified === true ? true : c?.verified === false ? false : null, checkedAt: str(c?.checked_at, 40), backAt: str(c?.back_at, 40),
      error: str(c?.error, 200),
      last: c?.last && typeof c.last === 'object' ? {action: str(c.last.action, 40) || '', outcome: str(c.last.outcome, 40) || '', detail: str(c.last.detail, 240), at: str(c.last.at, 40)} : null,
    })),
    others: Number.isInteger(v.others) && v.others > 0 ? v.others : 0,
    normal: Array.isArray(v.normal) ? v.normal.filter((x: unknown) => typeof x === 'string').slice(0, 7).map((x: string) => x.slice(0, 80)) : null,
    entries: (Array.isArray(v.watchful_entries) ? v.watchful_entries : []).slice(0, 4).map((e: any) => ({name: str(e?.name, 80) || '', start: str(e?.start, 19) || '', end: str(e?.end, 19) || ''})),
    paused: v.paused === true, holdNote: str(v.hold_note, 400),
  };
}

export async function readUnitHoliday(unit: string, fetcher: typeof fetch = fetch, token?: string | null): Promise<HolidayAnswer> {
  try {
    const access = token === undefined ? await readParentAccessToken() : token;
    if (!access) return {ok: false, status: 401, error: 'Sign in to COS to continue.'};
    const r = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'},
      body: JSON.stringify({action: 'holiday', unit}), cache: 'no-store'});
    const j = await r.json().catch(() => null);
    if (r.status !== 200 || j?.ok !== true) return {ok: false, status: r.status, error: str(j?.error, 200) || 'The holiday schedule could not be read.'};
    return {ok: true, data: j.holiday ? parseHoliday(j.holiday) : null};
  } catch { return {ok: false, status: 0, error: 'No connection.'}; }
}
