// The walk test's actions over a store and the outside world handed in, so the tests run the real rules.
import { MAX_TRIES, REASONS, isId, jpegBytes, markAlarms, noAlarm, sameUnit, show as draw, type Cam, type Ref, type Seen, type Site, type Test } from './rules.ts';
export type Who = { id: string; role: 'owner' | 'it' | 'service'; name: string };
export type Store = { get(id: string): Promise<Test | null>; mine(tech: string): Promise<Test[]>; list(): Promise<Test[]>; add(t: Omit<Test, 'id' | 'rev'>): Promise<Test>; save(t: Test, patch: Partial<Test>): Promise<Test | null> };
export type Out = {
  unit(name: string): Promise<{ unit: string; customer: string; cams: { name: string; ref: Ref }[] } | null>; site(unit: string): Promise<Site>;
  /** One new live picture now. url is a short-lived link the phone draws; video says it is a one-frame clip. */
  picture(ref: Ref): Promise<{ ok: true; at: string; url: string; video: boolean } | { ok: false; why: string; busy?: boolean }>;
  alarms(site: { id: string; name: string }, from: number, to: number): Promise<{ seen: Seen[]; complete: boolean }>;
  savePhoto(folder: string | null, folderName: string, file: string, jpeg: Uint8Array): Promise<{ folder: string; id: string }>; readPhoto(id: string): Promise<Uint8Array>;
};
const bad = (error: string, status = 400) => ({ status, body: { ok: false, error } as Record<string, unknown> });
const good = (body: Record<string, unknown>) => ({ status: 200, body: { ok: true, ...body } });
const b64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const words = (v: unknown, n: number) => typeof v === 'string' ? v.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, n) : '';

export async function handle(store: Store, out: Out, who: Who, b: Record<string, unknown>, now = Date.now()) {
  const show = (t: Test) => draw(t, now);
  const at = new Date(now).toISOString(), action = String(b.action ?? '');
  if (action === 'mine') return good({ name: who.name, role: who.role, tests: (await store.mine(who.id)).map(show) });
  if (action === 'start') {
    const name = words(b.unit, 60); if (!name) return bad('Pick a unit.');
    const had = (await store.mine(who.id)).find(t => t.status === 'open' && sameUnit(t.unit_key, name) && now - Date.parse(t.started_at) < 24 * 3600_000);
    if (had) return good({ test: show(had) });
    const u = await out.unit(name);
    if (!u?.cams.length) return bad('COS has no camera on this unit it can take a live picture of.', 404);
    const site = await out.site(u.unit).catch(() => null);
    const cams: Cam[] = u.cams.slice(0, 16).map((c, i) => ({ key: 'c' + (i + 1), name: c.name, ref: c.ref, state: 'open', tries: 0, here_at: null, left_at: null, pic_at: null, why: '', reason: '', note: '', photo: '', alarm: noAlarm(site) }));
    return good({ test: show(await store.add({ unit_key: u.unit, customer: u.customer, tech_id: who.id, tech_name: who.name, started_at: at, finished_at: null, status: 'open', cams, site, note: '', drive_folder: null })) });
  }
  if (action === 'list') return who.role === 'owner' ? good({ tests: (await store.list()).map(show) }) : bad('Only the Owner sees every test.', 403);

  const t = isId(b.id) ? await store.get(b.id) : null;
  if (!t || (who.role !== 'owner' && t.tech_id !== who.id)) return bad('That test was not found.', 404);
  const saved = async (patch: Partial<Test>, more: Record<string, unknown> = {}) => { const r = await store.save(t, patch); return r ? good({ test: show(r), ...more }) : bad('This test changed on another screen. Open it again.', 409); };
  const sync = async (cams: Cam[]): Promise<Cam[]> => {
    const first = cams.reduce<string | null>((a, c) => c.here_at && (!a || c.here_at < a) ? c.here_at : a, null);
    if (!t.site || !first || !cams.some(c => c.here_at && ['wait', 'off', 'none'].includes(c.alarm.state))) return cams;
    const last = cams.reduce((a, c) => c.here_at && c.here_at > a ? c.here_at : a, first);
    const r = await out.alarms(t.site, Date.parse(first) - 60_000, Math.min(now, Date.parse(last) + 6 * 60_000)).catch(() => ({ seen: [], complete: false }));
    return markAlarms({ ...t, cams }, r.seen, r.complete, now);
  };
  if (action === 'get' || action === 'alarms') {
    // A sent test still learns of a late alarm for an hour; after that it stays as it was sent.
    if (t.status !== 'open' && now - Date.parse(t.finished_at ?? t.started_at) > 3600_000) return good({ test: show(t) });
    if (action === 'get' && t.status === 'open') return good({ test: show(t) });
    const cams = await sync(t.cams);
    return JSON.stringify(cams) === JSON.stringify(t.cams) ? good({ test: show(t) }) : await saved({ cams });
  }
  if (action === 'photo') {
    if (typeof b.photo !== 'string' || !b.photo || !t.cams.some(c => c.photo === b.photo)) return bad('That picture was not found.', 404);
    try { return good({ jpeg: b64(await out.readPhoto(b.photo)) }); } catch { return bad('The picture could not be read from Drive. Try again.', 502); }
  }
  if (action === 'looked') {
    if (who.role !== 'owner') return bad('Only the Owner closes a test.', 403);
    return t.status === 'sent' ? await saved({ status: 'looked' }) : t.status === 'looked' ? good({ test: show(t) }) : bad('This test is not finished.', 409);
  }
  // ------------------------------------------------------------------ the tech at the camera
  if (t.tech_id !== who.id) return bad('This is another tech\u2019s test.', 403);
  if (t.status !== 'open') return bad('This test was already sent.', 409);
  if (action === 'finish') {
    const left = t.cams.filter(c => c.state === 'open' || c.state === 'seen').length;
    if (left) return bad(`${left} ${left === 1 ? 'camera is' : 'cameras are'} not tested. Test ${left === 1 ? 'it' : 'them'}, or tap I can\u2019t test this one.`, 409);
    return await saved({ cams: await sync(t.cams), status: 'sent', finished_at: at, note: words(b.note, 500) });
  }
  const cam = t.cams.find(c => c.key === b.cam);
  if (!cam) return bad('Pick a camera.');
  const put = (patch: Partial<Cam>) => t.cams.map(c => c.key === cam.key ? { ...c, ...patch } : c);
  if (action === 'here') {
    if (cam.tries >= MAX_TRIES) return bad('COS asked this camera ' + MAX_TRIES + ' times. Tap I can\u2019t test this one and say what you see.', 429);
    const p = await out.picture(cam.ref).catch(() => ({ ok: false as const, why: 'No picture came back. Try again.', busy: false }));
    if (!p.ok && p.busy) return bad(p.why, 409);
    // The camera he was at before is the one he just left: its alarm window ends here.
    const cams = put({ tries: cam.tries + 1, here_at: cam.here_at && !cam.left_at && cam.state !== 'skipped' ? cam.here_at : at, left_at: null, state: p.ok ? 'seen' : 'open', pic_at: p.ok ? p.at : cam.pic_at, why: p.ok ? '' : p.why, reason: '', note: '', photo: '', alarm: cam.alarm.state === 'yes' ? cam.alarm : noAlarm(t.site) })
      .map(c => c.key !== cam.key && c.here_at && !c.left_at ? { ...c, left_at: at } : c);
    return await saved({ cams }, p.ok ? { pic: { url: p.url, video: p.video } } : {});
  }
  if (action === 'seen') {
    if (cam.state !== 'seen') return bad('Tap I\u2019m here first.', 409);
    if (typeof b.yes !== 'boolean') return bad('Say whether you are in the picture.');
    const jpeg = jpegBytes(b.jpeg);
    if (!jpeg) return bad('The picture did not open on this phone. Tap Take it again.');
    let s: { folder: string; id: string };
    try { s = await out.savePhoto(t.drive_folder, `${t.started_at.slice(0, 10)} ${t.unit_key} ${t.customer}`.trim().slice(0, 120), `${cam.name}-${b.yes ? 'good' : 'not-in-picture'}-${now}.jpg`.replace(/[^\w. -]/g, ''), jpeg); }
    catch { return bad('The picture was not saved. Check your signal and try again.', 502); }
    return await saved({ cams: put({ state: b.yes ? 'good' : 'bad', photo: s.id, note: words(b.note, 300) }), drive_folder: s.folder });
  }
  if (action === 'skip') {
    const reason = String(b.reason ?? ''), note = words(b.note, 300);
    if (!REASONS[reason]) return bad('Pick a reason.');
    if (note.length < 3) return bad('Say what you see, in a few words.');
    return await saved({ cams: put({ state: 'skipped', reason, note, photo: '' }) });
  }
  return bad('Unknown action.');
}
