// Field jobs: the actions, over a store and two outside doors handed in (index.ts gives the real ones, the tests small
// fakes). Who may do what: a Service tech who is switched on works his own jobs; only the Owner approves or sends back.
import { centralDay, checkAsk, checkDone, checkSkip, dayView, isId, isPickup, itView, jobFromRoute, jobView, jpegBytes, mhelpNote, otherLine, NOTE_MAX, type AskRow, type DayRaw, type ItRaw, type JobRow, type Photo, type Role, type StepRow } from './rules.ts';
import { jobsFor, type Job as RouteJob, type Unit } from './route.ts';

export type Who = { id: string; role: Role; name: string };
export type Sync = { at: string; ok: boolean; other: string[] };
export type Store = {
  techOn(id: string): Promise<boolean>;
  sync(tech: string, day: string): Promise<Sync | null>;
  saveSync(tech: string, day: string, s: Sync): Promise<void>;
  /** Adds jobs that are not there yet (day + ticket + tech); a job not started takes the schedule's newest words. */
  putJobs(rows: ReturnType<typeof jobFromRoute>[]): Promise<void>;
  /** The tech's jobs from `since` on, and any older one still open or sent back. */
  techJobs(tech: string, since: string): Promise<JobRow[]>;
  ownerJobs(sinceDay: string): Promise<JobRow[]>;
  job(id: string): Promise<JobRow | null>;
  /** Changes a job only while its status is one of `from`. False = it had moved on. */
  setJob(id: string, patch: Partial<JobRow>, from: string[]): Promise<boolean>;
  steps(ids: string[]): Promise<StepRow[]>;
  putStep(row: StepRow): Promise<void>;
  units(): Promise<Unit[]>;
  /** What Tech Check knows about the tech's day (public.cos_my_day_v1). Throws when it cannot be read. */
  day(tech: string, day: string): Promise<DayRaw>;
  /** What Tech Check has waiting for IT right now (public.cos_it_day_v1). Throws when it cannot be read. */
  itDay(): Promise<ItRaw>;
  asks(ids: string[]): Promise<AskRow[]>;
  addAsk(row: { job_id: string; kind: string; text: string; by_id: string; at: string }): Promise<void>;
  /** Saves the Owner's answer on an ask nobody has answered. False = it was already answered. */
  answerAsk(id: string, answer: string, by: string, at: string): Promise<boolean>;
};
export type Out = {
  /** The day's mHelp schedule (Operations cos-route-read). Throws when it cannot be read. */
  route(day: string): Promise<RouteJob[]>;
  /** Saves one photo in the Operations Manager's Drive. `folder` is the job's folder id once it has one. */
  save(folder: string | null, folderName: string, fileName: string, jpeg: Uint8Array): Promise<{ folder: string; id: string }>;
  read(id: string): Promise<Uint8Array>;
};

const fail = (error: string, status = 400) => ({ status, body: { ok: false, error } as Record<string, unknown> });
const good = (body: Record<string, unknown> = {}) => ({ status: 200, body: { ok: true, ...body } as Record<string, unknown> });
const SYNC_MS = 30 * 60000, OPEN = ['assigned', 'on_site', 'sent_back'];
const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };

/** Reads today's schedule for one tech and adds his pick-ups. The other stops stay in mHelp and come back as plain lines. */
async function syncDay(store: Store, out: Out, who: Who, day: string, now: number): Promise<Sync> {
  try {
    const mine = jobsFor(await out.route(day), who.name), list = await store.units().catch(() => [] as Unit[]);
    const rows = mine.map((j, i) => isPickup(j) ? jobFromRoute(j, i + 1, mine.length, list, who, day) : null).filter(r => r !== null);
    if (rows.length) await store.putJobs(rows);
    const s = { at: new Date(now).toISOString(), ok: true, other: mine.map((j, i) => isPickup(j) ? '' : `Stop ${i + 1}: ${otherLine(j)}`).filter(Boolean) };
    await store.saveSync(who.id, day, s);
    return s;
  } catch {
    const before = await store.sync(who.id, day);
    return { at: before?.at ?? '', ok: false, other: before?.other ?? [] };
  }
}

async function mine(store: Store, out: Out, who: Who, now: number) {
  if (who.role !== 'service' || !await store.techOn(who.id)) return good({ on: false, jobs: [], other: [] });
  const day = centralDay(now);
  let s = await store.sync(who.id, day);
  if (!s || !s.ok || now - Date.parse(s.at) > SYNC_MS) s = await syncDay(store, out, who, day, now);
  const all = await store.techJobs(who.id, centralDay(now - 7 * 86400000)), ids = all.map(j => j.id);
  const [rows, asks, raw] = await Promise.all([store.steps(ids), store.asks(ids), store.day(who.id, day).catch(() => null)]);
  const views = all.map(j => jobView(j, rows, asks));
  // On the screen: today's jobs and any older one still his to finish. The week's jobs also say what is still on his truck.
  const shown = views.filter(v => v.day === day || v.status === 'on_site' || v.status === 'sent_back');
  return good({ on: true, day, name: who.name, jobs: shown, other: s.other, read: s.ok, readAt: s.at, today: dayView(raw, views), todayRead: raw !== null });
}

/** The tech's own job, still his to work on. */
async function own(store: Store, who: Who, id: unknown): Promise<{ job: JobRow } | { error: ReturnType<typeof fail> }> {
  if (!isId(id)) return { error: fail('Pick a job.') };
  const job = await store.job(id);
  if (!job) return { error: fail('That job was not found.', 404) };
  if (job.tech_id !== who.id) return { error: fail('That job belongs to another tech.', 403) };
  if (!OPEN.includes(job.status)) return { error: fail(job.status === 'review' ? 'This job is with James for review.' : 'This job is closed.', 409) };
  return { job };
}
const stepOf = async (store: Store, job: JobRow, key: unknown) => {
  const def = job.plan.find(d => d.key === key);
  if (!def) return null;
  const row = (await store.steps([job.id])).find(r => r.key === def.key) ?? { job_id: job.id, key: def.key, state: 'open' as const, at: null, reason: null, note: null, value: null, photos: [] as Photo[] };
  return { def, row };
};
const view = async (store: Store, id: string) => { const j = await store.job(id); return j ? jobView(j, await store.steps([id]), await store.asks([id])) : null; };

export async function handle(store: Store, out: Out, who: Who, b: Record<string, unknown>, now = Date.now()): Promise<{ status: number; body: Record<string, unknown> }> {
  const action = String(b.action ?? ''), at = new Date(now).toISOString();
  if (action === 'mine') return mine(store, out, who, now);
  // My day for IT: what the shop has waiting for it. Read only. The Owner may read it too (his Home says what is for Victor).
  if (action === 'it_day') {
    if (who.role !== 'it' && who.role !== 'owner') return fail('This list is for IT.', 403);
    try { return good({ day: centralDay(now), name: who.name, role: who.role, it: itView(await store.itDay(), now) }); }
    catch { return fail('The shop list could not be read. Try again.', 503); }
  }

  // ---------------------------------------------------------------- the Owner
  if (['list', 'detail', 'approve', 'send_back', 'ask_answer'].includes(action)) {
    if (who.role !== 'owner') return fail('Only the Owner reviews a job.', 403);
    if (action === 'list') {
      const jobs = await store.ownerJobs(centralDay(now - 7 * 86400000)), ids = jobs.map(j => j.id), [rows, asks] = await Promise.all([store.steps(ids), store.asks(ids)]);
      return good({ day: centralDay(now), jobs: jobs.map(j => jobView(j, rows, asks)) });
    }
    if (action === 'ask_answer') {
      const answer = typeof b.answer === 'string' ? b.answer.trim().slice(0, NOTE_MAX) : '';
      if (!isId(b.id) || !isId(b.ask)) return fail('Pick a request.');
      if (answer.length < 2) return fail('Write your answer to the tech.');
      if (!(await store.asks([b.id])).some(a => a.id === b.ask)) return fail('That request was not found.', 404);
      if (!await store.answerAsk(b.ask, answer, who.id, at)) return fail('That request was already answered.', 409);
      return good({ job: await view(store, b.id) });
    }
    if (!isId(b.id)) return fail('Pick a job.');
    const v = await view(store, b.id);
    if (!v) return fail('That job was not found.', 404);
    if (action === 'detail') return good({ job: v, copy: v.status === 'approved' ? mhelpNote(v, who.name, now) : '' });
    if (v.status !== 'review') return fail(v.status === 'approved' ? 'This job is already approved.' : 'The tech has not finished this job yet.', 409);
    if (action === 'approve') {
      if (!await store.setJob(v.id, { status: 'approved', decided_at: at, decided_by: who.id }, ['review'])) return fail('Someone already answered this job.', 409);
      const after = (await view(store, v.id))!;
      return good({ job: after, copy: mhelpNote(after, who.name, now) });
    }
    const note = typeof b.note === 'string' ? b.note.trim().slice(0, 300) : '';
    if (note.length < 5) return fail('Say what the tech has to fix.');
    if (!await store.setJob(v.id, { status: 'sent_back', back_note: note, decided_at: at, decided_by: who.id }, ['review'])) return fail('Someone already answered this job.', 409);
    return good({ job: await view(store, v.id) });
  }
  if (action === 'photo') {
    if (!isId(b.id) || typeof b.photo !== 'string' || !/^[\w-]{10,80}$/.test(b.photo)) return fail('Pick a photo.');
    const job = await store.job(b.id);
    if (!job || (who.role !== 'owner' && job.tech_id !== who.id)) return fail('That photo was not found.', 404);
    // Only a photo this job saved can be asked for: the id has to be on one of its steps.
    if (!(await store.steps([job.id])).some(r => r.photos.some(p => p.id === b.photo))) return fail('That photo was not found.', 404);
    try { return good({ jpeg: b64(await out.read(b.photo)) }); } catch { return fail('The photo could not be read from Drive. Try again.', 502); }
  }

  // ---------------------------------------------------------------- the tech
  if (who.role !== 'service' || !await store.techOn(who.id)) return fail('Your jobs are still in mHelp.', 403);
  if (action === 'ask') {
    const c = checkAsk(b), job = isId(b.id) ? await store.job(b.id) : null;
    if (!job || job.tech_id !== who.id) return fail('That job was not found.', 404);
    if (job.status === 'approved') return fail('This job is closed.', 409);
    if (!c.ok) return fail(c.error);
    // The same words twice on one job is one request (a double tap).
    if (!(await store.asks([job.id])).some(a => a.kind === c.kind && a.text === c.text && !a.answer)) await store.addAsk({ job_id: job.id, kind: c.kind, text: c.text, by_id: who.id, at });
    return good({ job: await view(store, job.id) });
  }
  const o = await own(store, who, b.id);
  if ('error' in o) return o.error;
  const job = o.job;
  if (action === 'arrive') {
    if (job.status === 'assigned') await store.setJob(job.id, { status: 'on_site', arrived_at: at }, ['assigned']);
    return good({ job: await view(store, job.id) });
  }
  if (job.status === 'assigned') return fail('Tap I\u2019m here first.', 409);
  if (action === 'finish') {
    const v = (await view(store, job.id))!;
    if (v.tally.left) return fail(`${v.tally.left} ${v.tally.left === 1 ? 'step is' : 'steps are'} not finished. Do it, or tap I can\u2019t do this step.`, 409);
    const note = typeof b.note === 'string' ? b.note.trim().slice(0, NOTE_MAX) : '';
    if (!await store.setJob(job.id, { status: 'review', finished_at: job.finished_at ?? at, tech_note: note || job.tech_note, back_note: '' }, ['on_site', 'sent_back'])) return fail('This job was already sent.', 409);
    return good({ job: await view(store, job.id) });
  }
  const s = await stepOf(store, job, b.step);
  if (!s) return fail('Pick a step.');
  const { def, row } = s;
  if (action === 'photo_add') {
    if (def.kind === 'tick') return fail('This step has no photo.');
    if (row.photos.length >= def.max) return fail(`This step takes ${def.max} photos at most.`);
    const jpeg = jpegBytes(b.jpeg);
    if (!jpeg) return fail('That photo could not be read. Take it again.');
    let saved: { folder: string; id: string };
    try { saved = await out.save(job.drive_folder, `${job.day} #${job.ticket} ${job.site}`.slice(0, 120), `${def.key}-${row.photos.length + 1}-${now}.jpg`, jpeg); }
    catch { return fail('The photo was not saved. Check your signal and try again.', 502); }
    if (!job.drive_folder) await store.setJob(job.id, { drive_folder: saved.folder }, OPEN);
    // A new photo on a finished step keeps it finished; on a skipped one it opens the step again.
    await store.putStep({ ...row, state: row.state === 'done' ? 'done' : 'open', reason: row.state === 'done' ? row.reason : null, photos: [...row.photos, { id: saved.id, at }] });
    return good({ job: await view(store, job.id), photo: saved.id });
  }
  if (action === 'photo_remove') {
    const photos = row.photos.filter(p => p.id !== b.photo);
    await store.putStep({ ...row, state: 'open', at: null, photos });
    return good({ job: await view(store, job.id) });
  }
  if (action === 'step_done' || action === 'step_skip') {
    const c = action === 'step_done' ? checkDone(def, b, row.photos.length) : checkSkip(b);
    if (!c.ok) return fail(c.error);
    await store.putStep({ ...row, ...c.row, at });
    return good({ job: await view(store, job.id) });
  }
  return fail('Unknown action.');
}
