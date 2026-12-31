// Match Watchful for recorder units (Spotters with an ALI-NR / ALI-HR recorder and up to four cameras on it).
// James, 31 Dec 2026: "we need to fix the 'match watchful' so it works with all the cameras on an nvr or we make it to
// where we can click it and it will do one at a time on the recorder"; then "yes go".
//
// What it does, per recorder channel and one channel at a time:
//   - signs in to the recorder ONCE with the saved password COS knows it takes (camera_login_hints), never a list of
//     passwords: a recorder locks its account after a few refusals. A refusal is logged and the next press waits an hour;
//     after three refusals in 20 hours it stops trying;
//   - checks the recorder's serial against COS, and each channel's camera serial before and after;
//   - reads the channel's intrusion week plan (Channels/N/Smart/IntrusionDetection/WeekPlan, the same page the holiday
//     writer has switched on these recorders since 10 Dec) and sets Monday to Sunday to the site's regular Watchful armed
//     hours; the holiday day (ID 8) is left as it is;
//   - saves what the channel had first, writes, reads back, and logs it in the camera settings log; Undo puts back what
//     the channel had, only where the channel still holds what this wrote;
//   - reads the channel's light and sound settings (LinkageActions) to report them, and never writes them: COS has not yet
//     seen a recorder's warning settings, so it does not guess at them.
// A channel on a holiday 24-hour plan, or every channel while the unit's holiday window runs, is left alone without signing in.
import * as M from './match.ts';

export const REC_BASE = 1_000_000;
export const chId = (rec: number, ch: number) => REC_BASE + rec * 100 + ch;
export const splitId = (id: number) => Number.isInteger(id) && id >= REC_BASE ? { rec: Math.floor((id - REC_BASE) / 100), ch: (id - REC_BASE) % 100 } : null;
export const isRecorder = (model: unknown) => /^ALI-(NR|HR)/i.test(String(model ?? ''));
const L = '/LAPI/V1.0/';
export const LOGIN = L + 'System/Security/Login';
export const INFO = L + 'System/DeviceInfo';
export const CHANNELS = L + 'Channels/System/DeviceInfos';
export const wpPath = (n: number) => `${L}Channels/${n}/Smart/IntrusionDetection/WeekPlan`;
export const linkPath = (n: number) => `${L}Channels/${n}/Smart/IntrusionDetection/LinkageActions`;
export const chInfoPath = (n: number) => `${L}Channels/${n}/System/DeviceInfo`;
const MAX_SLOTS = 4;
const DAY_S = 86400;
const LABEL = 'Intrusion schedule';
const OUT_LABEL = 'Lights and sound schedule';

/* ---------- pure: the recorder week plan {Num, Days:[{ID 1..8, Num, TimeSectionInfos:[{Begin,End,ArmingType}]}]} */
const t = (v: unknown) => M.toSec(v);
const daysOf = (plan: any) => Array.isArray(plan?.Days) ? plan.Days : null;
/** Monday to Sunday as ranges, or null when the plan is not a complete, readable week. Day 8 (holiday) is not read. */
export function recWeek(plan: any): { day: number; now: M.Range[] }[] | null {
  const days = daysOf(plan); if (!days) return null;
  const out: { day: number; now: M.Range[] }[] = [];
  for (let id = 1; id <= 7; id++) {
    const found = days.filter((d: any) => Number(d?.ID) === id);
    if (found.length !== 1) return null;
    const d = found[0], slots = d.TimeSectionInfos;
    if (!Array.isArray(slots) || !slots.length || slots.length > 8) return null;
    if (d.Num !== undefined && Number(d.Num) !== slots.length) return null;
    const ranges: M.Range[] = [];
    for (const s of slots) {
      const b = t(s?.Begin), e = t(s?.End);
      if (b === null || e === null || e < b) return null;
      if (e > b) ranges.push([b, e]);
    }
    out.push({ day: id, now: M.merge(ranges) });
  }
  return out;
}
const endText = (sec: number) => sec >= DAY_S ? '24:00:00' : M.fmt(sec);
export type RecBuilt = { ok: true; data: any; changed: boolean; days: { day: number; now: M.Range[]; want: M.Range[] }[] } | { ok: false; why: string };
/** The plan with Monday to Sunday set to Watchful's armed hours. Only Begin, End and the day's Num change; each new slot
 *  copies the day's first slot (ArmingType and anything else the recorder keeps there). Day 8 and the top level are kept. */
export function recBuild(plan: any, armed: M.Armed): RecBuilt {
  const week = recWeek(plan);
  if (!week) return { ok: false, why: 'the recorder did not show a complete, readable Monday to Sunday week for this camera' };
  const data = JSON.parse(JSON.stringify(plan));
  const days: { day: number; now: M.Range[]; want: M.Range[] }[] = [];
  let changed = false;
  for (const w of week) {
    const want = M.watchfulDay(armed, M.wdayOf(w.day));
    if (!want) return { ok: false, why: 'Watchful has no readable times for ' + M.DAY_NAME[w.day] };
    if (!want.length) return { ok: false, why: 'Watchful is not armed at all on ' + M.DAY_NAME[w.day] + '; COS has not seen a recorder take a day with no times, so it was left' };
    if (want.length > MAX_SLOTS) return { ok: false, why: 'Watchful has ' + want.length + ' armed blocks on ' + M.DAY_NAME[w.day] + ' and COS sets at most ' + MAX_SLOTS + ' on a recorder' };
    days.push({ day: w.day, now: w.now, want });
    if (M.sameRanges(w.now, want)) continue;
    changed = true;
    const d = data.Days.find((x: any) => Number(x?.ID) === w.day);
    const tpl = JSON.parse(JSON.stringify(d.TimeSectionInfos[0] ?? {}));
    d.TimeSectionInfos = want.map(([a, b]) => ({ ...tpl, Begin: M.fmt(a), End: endText(b) }));
    if (d.Num !== undefined) d.Num = typeof d.Num === 'string' ? String(want.length) : want.length;
  }
  return { ok: true, data: changed ? data : plan, changed, days };
}
/** Does Monday to Sunday read back with Watchful's armed hours? */
export function recMatches(plan: any, armed: M.Armed): boolean {
  const week = recWeek(plan); if (!week) return false;
  return week.every(w => { const a = M.watchfulDay(armed, M.wdayOf(w.day)); return !!a && M.sameRanges(w.now, a); });
}
/** The same plan, day by day (all eight days, slot order ignored). */
export function recSame(a: any, b: any): boolean {
  const canon = (p: any) => {
    const days = daysOf(p); if (!days) return null;
    return JSON.stringify(days.map((d: any) => ({ id: Number(d?.ID),
      s: (Array.isArray(d?.TimeSectionInfos) ? d.TimeSectionInfos : []).map((x: any) => [String(x?.Begin), String(x?.End), Number(x?.ArmingType ?? 0)].join('/')).sort() }))
      .sort((x: any, y: any) => x.id - y.id));
  };
  const x = canon(a), y = canon(b);
  return x !== null && x === y;
}
export const recLines = (plan: any) => (recWeek(plan) ?? []).map(d => M.DAY_NAME[d.day] + ' ' + M.rangeText(d.now));
/** What the channel says about its light and sound warnings, for the card. Read only. */
export function warningNote(link: any): string {
  const acts = Array.isArray(link?.Actions) ? link.Actions : null;
  if (!acts) return 'The recorder did not show this camera’s light and sound settings. They were left as they are.';
  const ids = new Set(acts.map((a: any) => Number(a?.ActID)));
  const has = [ids.has(29) || ids.has(25) ? 'light' : null, ids.has(28) || ids.has(24) ? 'sound' : null].filter(Boolean);
  return has.length
    ? 'The recorder shows ' + has.join(' and ') + ' warning settings for this camera. Match Watchful reads them but does not change them on a recorder yet.'
    : 'The recorder shows no light or sound warning for this camera. Nothing to set there.';
}
/** Why the recorder must not be signed in to right now, from the last refusals logged; null when it may be. */
export function loginWait(rows: { at?: string; setting?: string; ok?: boolean }[], events: { observed_at?: string }[], now: number): string | null {
  const refusals = [
    ...rows.filter(r => r?.setting === 'login' && r.ok === false).map(r => Date.parse(String(r.at ?? ''))),
    ...events.map(e => Date.parse(String(e?.observed_at ?? ''))),
  ].filter(x => Number.isFinite(x) && now - x < 20 * 3600_000);
  if (refusals.length >= 3) return 'The recorder refused COS’s saved password ' + refusals.length + ' times in the last 20 hours. COS will not try again, so its account is never locked. Check the recorder’s login.';
  const last = Math.max(0, ...refusals);
  if (last && now - last < 3600_000) return 'The recorder refused COS’s saved password ' + Math.max(1, Math.round((now - last) / 60000)) + ' minutes ago. COS waits an hour before trying again, so its account is never locked.';
  return null;
}
/** Only the login, the recorder's own pages read below, and the channel week plan PUT, only to this recorder's address. */
export function recFence(host: string, port: number, real: typeof fetch): typeof fetch {
  const get = /^\/LAPI\/V1\.0\/(System\/DeviceInfo|Channels\/System\/DeviceInfos|Channels\/\d{1,2}\/System\/DeviceInfo|Channels\/\d{1,2}\/Smart\/IntrusionDetection\/(WeekPlan|LinkageActions))$/;
  const put = /^\/LAPI\/V1\.0\/Channels\/\d{1,2}\/Smart\/IntrusionDetection\/WeekPlan$/;
  return ((input: any, init?: RequestInit) => {
    const u = new URL(typeof input === 'string' ? input : input.url), m = String(init?.method ?? 'GET').toUpperCase();
    if (u.protocol !== 'http:' || u.hostname !== host || Number(u.port || 80) !== port) return Promise.reject(new Error('blocked host'));
    const ok = (m === 'GET' && get.test(u.pathname)) || (m === 'PUT' && (u.pathname === LOGIN || put.test(u.pathname)));
    if (!ok) return Promise.reject(new Error('blocked ' + m + ' ' + u.pathname));
    return real(input, init);
  }) as typeof fetch;
}
/** One channel's verdict, in the same words the card already reads for cameras. */
export function recVerdict(action: string, out: any) {
  const r = out.pages?.intrusion?.result;
  out.result = ['matches', 'matched'].includes(r) ? (action === 'preview' ? 'matches' : 'matched')
    : r === 'undone' || r === 'nothing_to_undo' ? 'undone'
    : r === 'not_confirmed' || r === 'undo_not_confirmed' ? 'needs_a_person'
    : r === 'would_change' ? 'would_change' : 'partly';
  if (out.warnings?.length && ['matches', 'matched'].includes(out.result)) out.result = 'partly';
  if (out.warnings?.length) out.note = out.warnings.join(' ');
  return out;
}

/* ---------- the press */
export type RecIo = { login: (f: typeof fetch, host: string, port: number, u: string, p: string) => Promise<any>;
  get: (s: any, path: string) => Promise<{ http: number; json: any }>; put: (s: any, path: string, body: unknown) => Promise<{ http: number; code: any; text: string }>;
  fetch: typeof fetch; ports: number[]; pause: (ms: number) => Promise<unknown> };
export type RecCtx = { db: any; action: 'preview' | 'apply' | 'undo'; unit: string; armed: M.Armed; site: { id: string; name: string } | null;
  who: { id: string | null; email: string }; recorders: any[]; channel: number | null; undoRun: any; hol: any;
  timeLeft: (ms: number) => boolean; siteStill: () => Promise<boolean>; now: () => number; mayWrite: boolean; linkNote: string | null; watchfulCheckedAt: string | null };

/** An answer already in plain words for the card. */
class Said extends Error {}
const plain = (e: unknown) => {
  const m = String((e as Error)?.message || e);
  if (/login refused|digest/i.test(m)) return 'The recorder refused COS’s saved password. COS did not try another one, so its account is never locked.';
  if (/refused|timed? ?out|abort|unreachable|connect|blocked host|no digest/i.test(m)) return 'The recorder did not answer. It may be offline or its router may be down.';
  return m.slice(0, 200);
};
const chName = (rec: any, ch: number) => String(rec.device_name || rec.unit_key || 'Recorder') + ' · camera ' + ch;

export async function runRecorder(ctx: RecCtx, io: RecIo) {
  const { db, action, unit, armed, who } = ctx;
  const results: any[] = [];
  const holdNote = (recId: number, ch: number | null): string | null => {
    const h = ctx.hol; if (!h) return null;
    if (h.paused) return h.hold_note || 'On its holiday schedule now. Match leaves it alone until it goes back to normal.';
    if (ch !== null && (h.cameras ?? []).some((c: any) => Number(c.id) === recId && Number(c.channel) === ch && c.on))
      return h.hold_note || 'On its holiday 24-hour plan. Match leaves this camera alone until it goes back to normal.';
    return null;
  };
  const held = (rec: any, ch: number | null, note: string) => ({ id: ch === null ? Number(rec.id) : chId(Number(rec.id), ch), camera: ch === null ? String(rec.device_name || 'Recorder') : chName(rec, ch),
    recorder: { id: Number(rec.id), channel: ch }, result: 'holiday', holiday: true, note, warnings: [], tries: 1, again: false, compare_refreshed: false, checked_at: new Date(ctx.now()).toISOString(),
    pages: { intrusion: { label: LABEL, result: 'held', note }, outputs: { label: OUT_LABEL, result: 'recorder_left', note } } });
  const failRow = (rec: any, ch: number | null, note: string, again = false) => ({ id: ch === null ? Number(rec.id) : chId(Number(rec.id), ch), camera: ch === null ? String(rec.device_name || 'Recorder') : chName(rec, ch),
    recorder: { id: Number(rec.id), channel: ch }, result: 'failed', note, warnings: [note], tries: 1, again, compare_refreshed: false, pages: {} });

  // the saved run (apply), or what is being put back (undo)
  const run: any = { id: ctx.undoRun?.id ?? null, unit_key: unit, watchful_project_id: ctx.site?.id ?? null, watchful_name: ctx.site?.name ?? null, armed, by_user: who.id, by_email: who.email, cameras: [] as any[] };
  const save = async () => { const { data, error } = await db.rpc('cos_match_watchful_save_v1', { p: run }); if (error) throw new Error('could not save the run: ' + error.message); run.id = data; };
  const log = async (p: any) => { try { await db.rpc('cos_cam_setting_log_v1', { p }); } catch { /* the press result still says what happened */ } };
  const saved = action === 'undo' ? (ctx.undoRun?.cameras ?? []) as any[] : [];

  // every recorder of the unit, or (undo) the recorders the saved run wrote to
  let recs = ctx.recorders;
  if (action === 'undo') { const ids = new Set(saved.map(c => splitId(Number(c.id))?.rec).filter(x => x !== undefined)); recs = recs.filter(r => ids.has(Number(r.id))); }
  if (!recs.length) return { error: action === 'undo' ? 'The recorder that change was made on is no longer on this unit. Nothing was changed.' : 'COS has no recorder on ' + unit + '.', status: 409 };
  // a recorder held for the holiday is answered without signing in to it
  for (const r of recs) { const n = holdNote(Number(r.id), null); if (n) results.push(held(r, null, n)); }
  recs = recs.filter(r => !holdNote(Number(r.id), null));
  if (!recs.length) return { reply: { results, run: null } };
  if (action === 'apply') { try { await save(); } catch { return { error: 'COS could not save what the recorder has now, so nothing was changed. Press Start over to try again.', status: 503, retry: true }; } }

  const { data: cred } = await db.rpc('get_camera_playback_secrets');
  const c0 = Array.isArray(cred) ? cred[0] : cred;
  if (!c0?.username) return { error: 'COS has no stored camera login.', status: 503 };

  for (const rec of recs) {
    const recId = Number(rec.id);
    if (!ctx.timeLeft(25000)) { results.push(failRow(rec, null, 'COS ran out of time on this press before reaching this recorder. Nothing was left half saved. Press Start over to finish it.', true)); continue; }
    let s: any = null, host = '', port = 0;
    try {
      const { data: tg0 } = await db.rpc('cos_wall_targets_v1', { p_limit: 1, p_camera: recId });
      const tg = (tg0 ?? [])[0];
      if (!tg?.host || !io.ports.includes(Number(tg.port))) throw new Error('COS has no address for this recorder right now (offline or in the shop).');
      if (Number(tg.camera_device_id) !== recId || tg.unit_key !== unit) throw new Error('The recorder address no longer belongs to this unit. Verify its assignment before matching.');
      host = String(tg.host); port = Number(tg.port);
      // never a list of passwords on a recorder: one try, with the one it is known to take
      const { data: recent } = await db.rpc('cos_cam_setting_recent_v1', { p_camera: recId, p_limit: 20 });
      const since = new Date(ctx.now() - 20 * 3600_000).toISOString();
      const { data: evs } = await db.from('holiday_schedule_events').select('observed_at').eq('camera_device_id', recId).eq('outcome', 'login_failed').gte('observed_at', since);
      const wait = loginWait(Array.isArray(recent) ? recent : [], Array.isArray(evs) ? evs : [], ctx.now());
      if (wait) throw new Said(wait);
      const { data: hint } = await db.from('camera_login_hints').select('camera_device_id, password_index').eq('camera_device_id', recId);
      const i = Number((hint ?? [])[0]?.password_index ?? 0);
      const pw = i === 0 ? c0.password : ((c0.alt_passwords ?? [])[i - 1] ?? c0.password);
      try { s = await io.login(recFence(host, port, io.fetch), host, port, c0.username, pw); }
      catch (e) {
        if (/login refused/i.test(String((e as Error)?.message || e)))
          await log({ camera_device_id: recId, unit_key: unit, camera: rec.device_name, setting: 'login', before: null, sent: null, after: null, ok: false, answer: 'Match Watchful: the recorder refused the saved password (not retried)', by_user: who.id, by_email: who.email });
        throw e;
      }
      const info = await io.get(s, INFO);
      const want = String(rec.device_serial ?? '').trim(), seen = String(info?.json?.Data?.SerialNumber ?? '').trim();
      if (want && seen && want !== seen) throw new Error('This is not the recorder COS expects at that address (serial ' + seen + '), so it was left alone.');
      if ((!want || !seen) && action !== 'preview') throw new Error('The stored and live recorder serial numbers could not both be verified. Confirm the recorder before changing it.');
    } catch (e) { results.push(failRow(rec, null, e instanceof Said ? e.message : plain(e))); continue; }

    // which channels: undo = the saved ones; else every channel with a camera, or the one asked for
    let chans: { ch: number; serial: string }[] = [];
    try {
      const list = await io.get(s, CHANNELS);
      const infos = (list?.json?.Data?.DeviceInfos ?? []) as any[];
      chans = infos.map(c => ({ ch: Number(c?.ID), serial: String(c?.SerialNumber ?? '').trim() })).filter(c => Number.isInteger(c.ch) && c.ch >= 1 && c.ch <= 32).sort((a, b) => a.ch - b.ch);
    } catch { chans = []; }
    if (action === 'undo') chans = saved.map(c => splitId(Number(c.id))).filter(x => x && x.rec === recId).map(x => ({ ch: x!.ch, serial: '' }));
    else { if (ctx.channel !== null) chans = chans.filter(c => c.ch === ctx.channel); chans = chans.filter(c => c.serial); }
    if (!chans.length) { results.push(failRow(rec, null, ctx.channel !== null ? 'The recorder does not show a camera on channel ' + ctx.channel + '.' : 'The recorder did not list any connected camera.')); continue; }

    for (const { ch } of chans) {
      const id = chId(recId, ch), name = chName(rec, ch);
      const hn = holdNote(recId, ch);
      if (hn) { results.push(held(rec, ch, hn)); continue; }
      const out: any = { id, camera: name, recorder: { id: recId, channel: ch }, result: 'read', pages: {}, warnings: [], tries: 1, again: false, compare_refreshed: false };
      const pg: any = { label: LABEL }; out.pages.intrusion = pg;
      if (!ctx.timeLeft(20000)) { pg.result = 'held'; pg.note = 'COS ran out of time on this press before this camera. Nothing was left half saved. Press Start over to finish it.'; out.again = true; results.push(recVerdict(action, out)); continue; }
      try {
        const ci = await io.get(s, chInfoPath(ch));
        const camSerial = String(ci?.json?.Data?.SerialNumber ?? '').trim();
        const r0 = await io.get(s, wpPath(ch));
        const before = r0?.json?.ResponseCode === 0 ? r0.json.Data : undefined;
        if (!before) { pg.result = 'not_read'; pg.note = 'The recorder would not show this camera’s intrusion schedule.'; results.push(recVerdict(action, out)); continue; }
        pg.checked_at = new Date(ctx.now()).toISOString();
        pg.now = recLines(before);
        // light and sound: read for the card, never written
        try { const lk = await io.get(s, linkPath(ch)); out.pages.outputs = { label: OUT_LABEL, result: 'recorder_left', note: warningNote(lk?.json?.ResponseCode === 0 ? lk.json.Data : null) }; }
        catch { out.pages.outputs = { label: OUT_LABEL, result: 'recorder_left', note: warningNote(null) }; }

        if (action === 'undo') {
          const sv = saved.find(c => Number(c.id) === id)?.pages?.intrusion;
          pg.want = recLines(sv?.before);
          if (!(sv?.attempted === true || sv?.written === true)) { pg.result = 'nothing_to_undo'; results.push(recVerdict(action, out)); continue; }
          if (sv.camera_serial && camSerial !== sv.camera_serial) { pg.result = 'left'; pg.note = 'A different camera is on this channel now (serial ' + (camSerial || 'not shown') + '), so it was left as it is.'; results.push(recVerdict(action, out)); continue; }
          if (recSame(before, sv.before)) { pg.result = 'nothing_to_undo'; pg.restore_verified = true; pg.note = 'The saved original is already in place.'; results.push(recVerdict(action, out)); continue; }
          const holds = sv.after ? recSame(before, sv.after) : (sv.sent && recSame(before, sv.sent));
          if (!holds) { pg.result = 'left'; pg.note = sv.after ? 'Changed on the recorder since, so it was left as it is.' : 'The original save had no confirmed readback, and the recorder does not show what was sent. Review this camera before restoring it.'; results.push(recVerdict(action, out)); continue; }
          let w: any; try { w = await io.put(s, wpPath(ch), sv.before); } catch (e) { w = { http: 0, code: null, text: plain(e) }; }
          const r1 = await io.get(s, wpPath(ch)).catch(() => null);
          const after = r1?.json?.ResponseCode === 0 ? r1.json.Data : undefined;
          pg.now = recLines(after); pg.checked_at = new Date(ctx.now()).toISOString();
          pg.result = after && recSame(after, sv.before) ? 'undone' : 'undo_not_confirmed';
          pg.restore_verified = pg.result === 'undone';
          if (!pg.restore_verified) pg.note = after ? 'The recorder read back different times from the saved original. Review it before trying again.' : 'The restore outcome is unknown because the recorder did not read back. Verify before trying again.';
          await log({ camera_device_id: recId, unit_key: unit, camera: name, setting: 'intrusionPlan ch' + ch, before, sent: sv.before, after: after ?? null, ok: pg.restore_verified, answer: 'Match Watchful undo: ' + String(w.text ?? ''), by_user: who.id, by_email: who.email });
          results.push(recVerdict(action, out)); continue;
        }

        if (!camSerial) out.warnings.push('The recorder did not show the serial of the camera on this channel.');
        const b = recBuild(before, armed);
        if (b.ok === false) { pg.result = 'held'; pg.note = 'Not changed: ' + b.why + '.'; results.push(recVerdict(action, out)); continue; }
        pg.now = b.days.map(d => M.DAY_NAME[d.day] + ' ' + M.rangeText(d.now));
        pg.want = b.days.map(d => M.DAY_NAME[d.day] + ' ' + M.rangeText(d.want));
        if (!b.changed) { pg.result = 'matches'; results.push(recVerdict(action, out)); continue; }
        if (action === 'preview') { pg.result = 'would_change'; results.push(recVerdict(action, out)); continue; }
        if (!camSerial) { pg.result = 'held'; pg.note = 'Not changed: the camera on this channel could not be identified.'; results.push(recVerdict(action, out)); continue; }
        // apply: keep what the channel has first, then write it, then read it back
        const rc: any = { id, camera: name, recorder: { id: recId, channel: ch }, pages: { intrusion: { before, sent: b.data, written: false, attempted: false, camera_serial: camSerial } } };
        run.cameras.push(rc); await save();
        const again = await io.get(s, wpPath(ch)).catch(() => null);
        if (!(again?.json?.ResponseCode === 0 && recSame(again.json.Data, before))) { pg.result = 'held'; pg.note = 'The recorder changed or could not be reread while preparing the change. Verify again before applying.'; results.push(recVerdict(action, out)); continue; }
        if (!(await ctx.siteStill())) { pg.result = 'held'; pg.note = 'The Watchful site link changed or could not be verified again. Check this unit before retrying.'; results.push(recVerdict(action, out)); continue; }
        rc.pages.intrusion.attempted = true; await save();
        let w: any; try { w = await io.put(s, wpPath(ch), b.data); } catch (e) { w = { http: 0, code: null, text: plain(e) }; }
        const r1 = await io.get(s, wpPath(ch)).catch(() => null);
        const after = r1?.json?.ResponseCode === 0 ? r1.json.Data : undefined;
        const ci2 = await io.get(s, chInfoPath(ch)).catch(() => null);
        const sameCam = String(ci2?.json?.Data?.SerialNumber ?? '').trim() === camSerial;
        const ok = !!after && recMatches(after, armed) && sameCam;
        pg.now = recLines(after); pg.checked_at = new Date(ctx.now()).toISOString();
        rc.pages.intrusion = { ...rc.pages.intrusion, after: after ?? null, written: (w.http === 200 && w.code === 0) || (!!after && !recSame(after, before)), ok,
          verification: ok ? 'verified' : after ? 'readback_mismatch' : 'outcome_unknown', answer: String(w.text ?? '') };
        try { await save(); } catch { out.warnings.push('The recorder was read back, but the saved change record could not be updated.'); }
        pg.result = ok ? 'matched' : 'not_confirmed';
        if (!ok) pg.note = !after ? 'The save outcome is unknown because the recorder did not read back. Verify before trying again.' : !sameCam ? 'The camera on this channel could not be confirmed after the save. Review it.' : 'The recorder read back different times from the requested change. Review this camera.';
        await log({ camera_device_id: recId, unit_key: unit, camera: name, setting: 'intrusionPlan ch' + ch, before, sent: b.data, after: after ?? null, ok, answer: 'Match Watchful: ' + String(w.text ?? ''), by_user: who.id, by_email: who.email });
        results.push(recVerdict(action, out));
      } catch (e) {
        const note = plain(e);
        out.result = 'failed'; out.note = note; out.again = /did not answer/.test(note);
        const rc = run.cameras.find((x: any) => x.id === id); if (rc) { rc.error = note; try { await save(); } catch { /* */ } }
        results.push(out);
      }
    }
  }
  if (action === 'apply') {
    run.status = results.every(r => r.result === 'matched' || r.result === 'matches') ? 'matched' : results.some(r => r.result === 'needs_a_person') ? 'needs_a_person' : 'partly';
    run.summary = results.map(r => ({ id: r.id, camera: r.camera, result: r.result, note: r.note ?? null, again: r.again === true, tries: 1, checked_at: r.pages?.intrusion?.checked_at ?? null,
      warnings: r.warnings ?? [], compare_refreshed: false, pages: Object.fromEntries(Object.entries(r.pages ?? {}).map(([k, v]: any) => [k, { result: v.result, note: v.note ?? null, checked_at: v.checked_at ?? null }])) }));
    try { await save(); } catch { /* every write is in the camera settings log too */ }
  }
  if (action === 'undo') for (const r of results) if (r.pages?.intrusion) r.restore_complete = r.pages.intrusion.restore_verified === true;
  return { reply: { results, run } };
}
