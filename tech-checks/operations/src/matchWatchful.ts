// "Match Watchful" on the unit card (James, 14 Dec 2026: "Make a thing where all I have to do is press a button on cos in
// the camera to fix the schedule to match with watchful including the lights and sounds").
// Tech Check's cos-match-watchful reads the unit's Watchful site schedule live, sets each Alibi camera's intrusion
// schedule, turns on supported light and voice warnings for those same times, reads them back and keeps what the
// camera had, so Undo can put it back. Owner and IT only; the camera login and the Watchful login never leave the server.
// A press that could not finish (a lost answer, a press that ran out of time or died, a save that was not confirmed)
// comes back with `startOver`, and the card then offers Start over: the same press again from the top
// (James, 17 Dec 2026: "if it does [fail] there has to be a way to just start over").
import {readParentAccessToken} from './cosPowerAlarms';

// us-east-1, as the other camera functions (the camera routers refuse some regions)
const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-match-watchful?forceFunctionRegion=us-east-1';

export type MwAct = {act: 'light' | 'sound'; on: boolean; now: string[]; want: string[]; followsWeek: boolean};
export type MwPage = {label: string; result: string; note: string | null; now: string[]; want: string[]; acts: MwAct[]};
export type MwCamera = {id: number; camera: string; result: string; note: string | null; disarmNote: string | null;
  light: boolean | null; sound: boolean | null; checkedAt: string | null; compareRefreshed: boolean; again: boolean; tries: number; pages: {intrusion: MwPage | null; outputs: MwPage | null};
  /** A camera behind a recorder (31 Dec 2026): which recorder and channel. */
  recorder: {id: number; channel: number | null} | null};
export type MwRun = {action: string; unit: string; live: boolean; runId: number | null; site: {name: string; week: string[]} | null; cameras: MwCamera[];
  checkedAt: string | null; watchfulReadAt: string | null; compareRefreshed: boolean; compareNote: string | null; startOver: boolean; linkNote?: string | null; recorder: boolean};
export type MwLast = {id: number; at: string; status: string; watchful: string; by: string; undone: boolean; undoId?: number | null; undoAt?: string | null} | null;
export type MwAnswer<T> = {ok: true; data: T} | {ok: false; error: string; unlinked?: boolean; retry?: boolean; busy?: boolean};

const str = (v: unknown, max = 200) => typeof v === 'string' ? v.slice(0, max) : null;
const lines = (v: unknown) => (Array.isArray(v) ? v : []).filter(x => typeof x === 'string').slice(0, 7).map(x => (x as string).slice(0, 80));
const bool = (v: unknown) => v === true ? true : v === false ? false : null;

function page(v: any): MwPage | null {
  if (!v || typeof v !== 'object') return null;
  return {label: str(v.label, 60) || '', result: str(v.result, 30) || '', note: str(v.note, 300), now: lines(v.now), want: lines(v.want),
    acts: (Array.isArray(v.acts) ? v.acts : []).slice(0, 4).filter((a: any) => a && (a.act === 'light' || a.act === 'sound'))
      .map((a: any) => ({act: a.act, on: a.on === true, now: lines(a.now), want: lines(a.want), followsWeek: a.follows_week === true}))};
}
export function parseRun(v: any): MwRun | null {
  if (!v || v.ok !== true || !Array.isArray(v.cameras)) return null;
  return {
    action: str(v.action, 20) || '', unit: str(v.unit, 80) || '', live: v.live === true,
    checkedAt: str(v.checked_at, 40), watchfulReadAt: str(v.watchful_checked_at, 40), compareRefreshed: v.compare_refreshed === true, compareNote: str(v.compare_note, 400),
    startOver: v.start_over === true, linkNote: str(v.link_note, 300), recorder: v.recorder === true,
    runId: Number.isFinite(Number(v.run_id)) && v.run_id !== null ? Number(v.run_id) : null,
    site: v.site && typeof v.site === 'object' ? {name: str(v.site.name, 120) || '', week: lines(v.site.week)} : null,
    cameras: v.cameras.slice(0, 8).map((c: any) => ({
      id: Number(c?.id) || 0, camera: str(c?.camera, 120) || '', result: str(c?.result, 30) || '', note: str(c?.note, 300),
      checkedAt: str(c?.checked_at, 40), compareRefreshed: c?.compare_refreshed === true, again: c?.again === true, tries: Number(c?.tries) === 2 ? 2 : 1,
      disarmNote: str(c?.disarm_note, 300), light: bool(c?.outputs?.light), sound: bool(c?.outputs?.sound),
      pages: {intrusion: page(c?.pages?.intrusion), outputs: page(c?.pages?.outputs)},
      recorder: c?.recorder && Number.isInteger(Number(c.recorder.id)) && Number(c.recorder.id) > 0
        ? {id: Number(c.recorder.id), channel: Number.isInteger(c.recorder.channel) && c.recorder.channel > 0 ? c.recorder.channel : null} : null,
    })),
  };
}
export function parseLast(v: any): MwLast {
  const l = v?.last;
  if (!l || typeof l !== 'object' || !Number.isFinite(Number(l.id))) return null;
  return {id: Number(l.id), at: str(l.at, 40) || '', status: str(l.status, 30) || '', watchful: str(l.site, 120) || '',
    by: str(l.by, 200) || '', undone: !!l.undone_at,
    ...('undo_id' in l ? {undoId: Number.isInteger(l.undo_id) && l.undo_id > 0 ? l.undo_id : null, undoAt: str(l.undo_at, 40)} : {})};
}

async function call(body: unknown, fetcher: typeof fetch, token?: string | null): Promise<{status: number; json: any}> {
  const access = token === undefined ? await readParentAccessToken() : token;
  if (!access) return {status: 401, json: {error: 'Sign in to COS to continue.'}};
  const r = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store'});
  return {status: r.status, json: await r.json().catch(() => null)};
}
const failed = (r: {status: number; json: any}) => str(r.json?.error, 300) || (r.status === 0 ? 'No connection.' : 'Match Watchful did not answer (' + r.status + ').');

async function run(body: Record<string, unknown>, fetcher: typeof fetch, token: string | null | undefined, offline: string): Promise<MwAnswer<MwRun>> {
  try {
    const r = await call(body, fetcher, token);
    if (r.status !== 200) return {ok: false, error: failed(r), unlinked: r.json?.unlinked === true,
      ...(r.json?.retry === true || r.status >= 500 ? {retry: true} : {}), ...(r.json?.busy === true ? {busy: true} : {})};
    const data = parseRun(r.json);
    return data ? {ok: true, data} : {ok: false, error: 'The answer could not be read.'};
  } catch { return {ok: false, error: offline, retry: true}; }
}
/** One press: read Watchful, set the cameras, read them back. */
export const matchWatchful = (unit: string, fetcher: typeof fetch = fetch, token?: string | null) =>
  run({action: 'apply', unit, enable_supported_warnings: true}, fetcher, token, 'No connection. COS could not tell whether the cameras were changed. Use Verify now to read their current schedules before trying another change.');
/** One camera behind a recorder (James, 31 Dec 2026: "one at a time on the recorder"). */
export const matchWatchfulChannel = (unit: string, channel: number, fetcher: typeof fetch = fetch, token?: string | null) =>
  run({action: 'apply', unit, channel, enable_supported_warnings: true}, fetcher, token, 'No connection. COS could not tell whether this camera was changed. Use Verify now to read the current schedules before trying another change.');
/** What it would change, without changing anything. */
export const previewWatchful = (unit: string, fetcher: typeof fetch = fetch, token?: string | null) =>
  run({action: 'preview', unit, enable_supported_warnings: true}, fetcher, token, 'No connection. Try again.');
export const undoWatchful = (runId: number, fetcher: typeof fetch = fetch, token?: string | null) =>
  run({action: 'undo', run_id: runId}, fetcher, token, 'No connection. COS could not tell whether the undo went through.');
export async function lastWatchful(unit: string, fetcher: typeof fetch = fetch, token?: string | null): Promise<MwAnswer<{live: boolean; last: MwLast; startOver: boolean; running: boolean}>> {
  try {
    const r = await call({action: 'last', unit}, fetcher, token);
    if (r.status !== 200 || r.json?.ok !== true) return {ok: false, error: failed(r)};
    return {ok: true, data: {live: r.json.live === true, last: parseLast(r.json), startOver: r.json.start_over === true, running: r.json.running === true}};
  } catch { return {ok: false, error: 'No connection.'}; }
}

/* The unit's Watchful site when no holiday list names it (31 Dec 2026, James: "A yes"): the current link, and every
   Watchful site with the likely ones first, for the card's picker. linkSet saves the site a person picked (null clears it). */
export type MwSite = {id: string; name: string; likely: boolean};
export type MwLink = {id: string; name: string; source: 'hand' | 'mhelp'; by?: string | null} | null;
export type MwLinkOptions = {link: MwLink; mhelpSite: string | null; sites: MwSite[]};
export function parseLinkOptions(v: any): MwLinkOptions | null {
  if (!v || v.ok !== true) return null;
  const l = v.link && typeof v.link === 'object' && typeof v.link.id === 'string' ? v.link : null;
  return {
    link: l ? {id: l.id, name: str(l.name, 160) || '', source: l.source === 'hand' ? 'hand' : 'mhelp', by: str(l.by, 200)} : null,
    mhelpSite: str(v.mhelp_site, 200),
    sites: (Array.isArray(v.sites) ? v.sites : []).filter((s: any) => s && typeof s.id === 'string' && typeof s.name === 'string')
      .slice(0, 400).map((s: any) => ({id: s.id.slice(0, 60), name: s.name.slice(0, 160), likely: s.likely === true})),
  };
}
async function linkCall(body: Record<string, unknown>, fetcher: typeof fetch, token?: string | null): Promise<MwAnswer<MwLinkOptions>> {
  try {
    const r = await call(body, fetcher, token);
    if (r.status !== 200) return {ok: false, error: failed(r)};
    const data = parseLinkOptions(r.json);
    return data ? {ok: true, data} : {ok: false, error: 'The answer could not be read.'};
  } catch { return {ok: false, error: 'No connection. Try again.'}; }
}
export const linkOptions = (unit: string, fetcher: typeof fetch = fetch, token?: string | null) => linkCall({action: 'link_options', unit}, fetcher, token);
export const linkSet = (unit: string, projectId: string | null, fetcher: typeof fetch = fetch, token?: string | null) =>
  linkCall({action: 'link_set', unit, watchful_project_id: projectId}, fetcher, token);
