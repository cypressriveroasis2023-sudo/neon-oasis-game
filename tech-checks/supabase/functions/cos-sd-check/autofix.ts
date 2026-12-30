// COS fixes what it can by itself (James, 30 Dec 2026 6:42 AM CT: "instead of a fixed button ... you trigger it to fix
// all that stuff ... and then if it can't fix ... Somebody needs to physically look at this unit").
// Pure rules only; index.ts reads the cameras and calls cos-camera-restart. Nothing here formats a card, changes a setting
// or touches footage: the only thing COS may do to a device is one restart, through the Reset button's own guards.
import { sdKind } from './rules.ts';

export type FixKind = 'camera' | 'recorder';
export type Problem = 'none' | 'partial' | 'access';
export type FixRow = {
  id: number; day: string; unit_key: string; camera_device_id: number; kind: FixKind; problem: Problem;
  nights: number | null; state: string; restarted_at: string | null; tries: number; checked_at?: string | null;
};
/** What COS saw at the device just now. `recording` is true only when every camera on it (every recorder channel)
 *  listed video in the window; `total` / `live` say how many. `refused` = the camera turned COS's login away. */
export type Look = { reached: boolean; refused?: boolean; recording?: boolean; live?: number; total?: number; error?: string };
export type Step = { state: 'new' | 'restart_due' | 'restarting' | 'fixed' | 'physical'; note?: string; why?: string; restart?: boolean };

/** Restarts only in the daytime, when most sites are off monitoring (from 7:00 AM Central). A first look, which restarts
 *  nothing, starts at 5:00 (James, 30 Dec 7:57 AM: "B"), so the likely visits are known before the techs leave. */
export const RESTART_FROM_HOUR = 7;
export const FIRST_HOUR = 5, LAST_HOUR = 10;

/** Before 7:00 each camera gets one look only; from 7:00 every open one is worked every run. */
export function dueNow(f: Pick<FixRow, 'checked_at'>, hour: number) {
  return hour >= RESTART_FROM_HOUR || !f.checked_at;
}
/** How long a device is off after a restart before COS looks again. */
export const WAIT_MS: Record<FixKind, number> = { camera: 6 * 60_000, recorder: 10 * 60_000 };
/** A device that has not answered by then after a restart is treated as not coming back by itself. */
export const BOOT_GIVE_UP_MS = 25 * 60_000;
/** Losing part of the day this many nights in a row is not something a restart fixes. */
export const REPEAT_NIGHTS = 3;
export const PHYSICAL = 'Somebody needs to physically look at this unit.';

type Cam = { id?: number; unit: string; placement: string | null; verdict: string; cause?: string | null; recordedS?: number | null;
  nights?: number | null; recorder?: boolean };

/** Which cameras of last night's report COS works on: field card problems and cameras COS could not read, never power
 *  or offline (the Board's), never a unit marked Tech scheduled, never one COS itself restarted overnight. */
export function seedRows(cameras: Cam[], scheduled: Array<{ unit: string }> | undefined) {
  const set = new Set((scheduled ?? []).map(s => s.unit));
  const out: Array<{ id: number; unit: string; kind: FixKind; problem: Problem; nights: number | null }> = [];
  for (const x of cameras) {
    if (x.placement !== 'FIELD' || !Number.isInteger(x.id) || set.has(x.unit)) continue;
    const k = sdKind(x);
    if (k !== 'card' && k !== 'access') continue;
    if (x.verdict === 'novideo') continue;   // a screen-only mark; the server never sees it
    const problem: Problem = k === 'access' ? 'access' : (x.recordedS === 0 || x.verdict === 'red') ? 'none' : 'partial';
    out.push({ id: x.id as number, unit: x.unit, kind: x.recorder ? 'recorder' : 'camera', problem, nights: Number.isInteger(x.nights) ? x.nights as number : null });
  }
  return out;
}

const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' });
const word = (k: FixKind) => k === 'recorder' ? 'recorder' : 'camera';
const some = (l: Look) => l.total && l.total > 1 && l.live != null ? ' (' + l.live + ' of ' + l.total + ' cameras recording)' : '';

/** The next step for one camera, from what COS saw just now. `hour` is the Central hour. */
export function decide(f: FixRow, l: Look, now: number, hour: number): Step {
  const nights = f.nights ?? 1;
  if (f.state === 'restarting' && f.restarted_at) {
    const at = Date.parse(f.restarted_at), since = now - at;
    if (since < WAIT_MS[f.kind]) return { state: 'restarting' };
    if (l.reached && l.recording) return { state: 'fixed', note: 'COS restarted the ' + word(f.kind) + ' at ' + clock(at) + ' and it is recording again.' };
    if (!l.reached && since < BOOT_GIVE_UP_MS) return { state: 'restarting' };
    return { state: 'physical', why: l.reached
      ? 'COS restarted the ' + word(f.kind) + ' at ' + clock(at) + ', but it is still not recording' + some(l) + '.'
      : 'COS restarted the ' + word(f.kind) + ' at ' + clock(at) + ' and it has not come back.' };
  }
  if (!l.reached) {
    if (l.refused) return { state: 'physical', why: 'The ' + word(f.kind) + ' turns COS\'s login away, so COS cannot check or restart it.' };
    if (f.problem === 'access' && nights >= REPEAT_NIGHTS)
      return { state: 'physical', why: 'COS has not been able to get into this ' + word(f.kind) + ' for ' + nights + ' nights in a row' + (l.error ? ' (' + l.error + ')' : '') + '.' };
    if (f.tries >= 3) return { state: 'physical', why: 'The ' + word(f.kind) + ' did not answer COS this morning' + (l.error ? ' (' + l.error + ')' : '') + '.' };
    return { state: 'new', note: 'COS could not reach it yet; trying again in a few minutes.' };
  }
  if (l.recording) {
    if (f.problem === 'partial' && nights >= REPEAT_NIGHTS)
      return { state: 'physical', why: 'It keeps losing recording, ' + nights + ' nights in a row. A restart does not fix that: it is likely a cable, power to the camera or the card.' };
    if (f.problem === 'partial') return { state: 'fixed', note: 'Recording now (checked ' + clock(now) + '). It lost part of yesterday; COS checks again tonight.' };
    return { state: 'fixed', note: (f.problem === 'access' ? 'COS got in this morning and it is recording' : 'It is recording again') + ' (checked ' + clock(now) + '). COS checks the whole day again tonight.' };
  }
  if (hour < RESTART_FROM_HOUR) return { state: 'new', note: 'Not recording at ' + clock(now) + some(l) + '. COS restarts it at 7:00 AM; if that does not fix it, it needs a visit.' };
  return { state: 'restart_due', restart: true };
}

/** What the restart function answered, as a step. */
export function afterRestart(f: FixRow, status: number, body: any): Step {
  if (body?.ok === true && (body.state === 'sent' || body.state === 'unconfirmed')) return { state: 'restarting' };
  if (body?.code === 'too_soon' || body?.code === 'firmware') return { state: 'restart_due', note: 'Waiting to restart it: ' + String(body.message || '').slice(0, 160) };
  const msg = typeof body?.message === 'string' ? body.message.replace(/\s*Nothing was sent\.?/i, '').slice(0, 200) : 'the restart was refused (' + status + ')';
  return { state: 'physical', why: 'COS could not restart the ' + word(f.kind) + ': ' + msg };
}

/** Did a segment list cover the window? Overlap with [b, e] is enough. */
export function listed(segs: Array<{ b: number; e: number }>, b: number, e: number) {
  return segs.some(s => s.e >= b && s.b <= e);
}
