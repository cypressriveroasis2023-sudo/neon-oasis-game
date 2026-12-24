// Holiday calendar client: Tech Check's holiday-cal function on the person's own COS sign-in (Owner and IT read;
// only the Owner changes the calendar or approves the customer emails, James's choice on 20 Dec 2026).
import {readParentAccessToken} from './cosPowerAlarms';
import type {Holiday, HolidayDetail} from './holidayCalModel';

const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/holiday-cal';
export type Answer<T> = {ok: true; data: T} | {ok: false; error: string};

async function call<T>(body: Record<string, unknown>, fetcher: typeof fetch = fetch, token?: string | null): Promise<Answer<T>> {
  try {
    const access = token === undefined ? await readParentAccessToken() : token;
    if (!access) return {ok: false, error: 'Sign in to COS to continue.'};
    const r = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store'});
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || j.ok === false) return {ok: false, error: typeof j?.error === 'string' ? j.error.slice(0, 300) : `The holiday calendar did not answer (${r.status}).`};
    return {ok: true, data: j as T};
  } catch { return {ok: false, error: 'No connection. Try again.'}; }
}
export const listHolidays = (f?: typeof fetch, t?: string | null) => call<{today: string; holidays: Holiday[]}>({action: 'list'}, f, t);
export const holidayDetail = (label: string, f?: typeof fetch, t?: string | null) => call<HolidayDetail>({action: 'detail', label}, f, t);
/** Read-only: the camera writers and the Watchful sync check every site without changing anything (Owner and IT). */
export const checkHolidayNow = (label: string, f?: typeof fetch, t?: string | null) => call<{started?: number; already?: boolean; note?: string}>({action: 'check', label}, f, t);
/** Owner: turn the holiday's camera changes on or off (Christmas / New Year: its 14 jobs). */
export const setHolidayCameras = (label: string, on: boolean, f?: typeof fetch, t?: string | null) => call<{on: boolean}>({action: 'cameras', label, on}, f, t);
/** Owner and IT: a site whose customer is open after all goes back to normal now (cameras, recorders and Watchful). */
export const putBackSite = (label: string, site: string, f?: typeof fetch, t?: string | null) => call<{units?: number}>({action: 'putback', label, site}, f, t);
export const saveHoliday = (h: Record<string, unknown>, f?: typeof fetch, t?: string | null) => call<{label: string}>({action: 'save', ...h}, f, t);
export const cancelHoliday = (label: string, f?: typeof fetch, t?: string | null) => call<{}>({action: 'cancel', label}, f, t);
export const prepareHoliday = (label: string, f?: typeof fetch, t?: string | null) => call<{sites?: number; left?: {site: string; why: string}[]}>({action: 'prepare', label}, f, t);
export const testHoliday = (label: string, reminder = false, f?: typeof fetch, t?: string | null) => call<{sent: number}>({action: 'test', label, reminder}, f, t);
/** Owner: put a practice run on the calendar (one test site, the Owner's phone, the lab unit). Nothing is sent yet. */
export const startPractice = (f?: typeof fetch, t?: string | null) => call<{label: string; site?: string; unit?: string}>({action: 'practice_start'}, f, t);
/** Owner: run a practice's due steps now instead of waiting for the 15-minute run. */
export const practiceStep = (label: string, f?: typeof fetch, t?: string | null) => call<{note?: string; steps?: string[]; already?: boolean}>({action: 'practice_step', label}, f, t);
export const approveHoliday = (label: string, f?: typeof fetch, t?: string | null) => call<{approved: boolean; sent?: number; left?: number; sends_on?: string; note?: string | null}>({action: 'approve', label}, f, t);
