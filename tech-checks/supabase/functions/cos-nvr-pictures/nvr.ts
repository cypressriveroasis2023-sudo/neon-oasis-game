// Cameras 2 to 4 behind a recorder: which stream to ask for, the plain words for a failure, and the work of one run.
// No network or database of its own (both are handed in), so it is tested in operations/tests/nvr-pictures.test.mjs.

/** The Camera Desk's number for one camera behind a recorder: 1,000,000 + recorder x 100 + channel. */
export const pictureId = (recorder: number, channel: number) => 1_000_000 + recorder * 100 + channel;
export const picturePath = (recorder: number, channel: number) => 'nvr/' + pictureId(recorder, channel) + '.mp4';
/** The channel's small live stream first, then its main one. Never /media/video*: that is a camera's own address, and a
    recorder answers it 401, which reads as a refused password although the login is right. */
export const streams = (channel: number) => ['/unicast/c' + channel + '/s1/live', '/unicast/c' + channel + '/s0/live'];
export const isAuth = (m: string) => /-> 401|auth failed/i.test(m);
/** The whole recorder is out of reach, so its other cameras are not asked. */
export const isGone = (m: string) => /connection refused|timed? ?out|unreachable|no route|network|dns|connect/i.test(m);
export const plain = (e: unknown) => {
  const m = String((e as Error)?.message || e);
  if (isAuth(m)) return "recorder refused COS's password";
  if (/-> [45]\d\d/.test(m)) return 'the recorder has no video from this camera';
  if (/stopped sending|closed the stream/i.test(m)) return 'this camera stopped sending video';
  if (/time budget/i.test(m)) return "this camera's video was too slow to arrive";
  if (/connection refused/i.test(m)) return 'video port closed on the router';
  if (isGone(m)) return 'recorder did not answer (offline, or router down)';
  return m.slice(0, 200);
};

export type Job = { recorder: number; host: string; port: number; password_index: number; channels: number[] };
export type Row = { recorder: number; channel: number; ok: boolean; error: string | null; bytes: number | null };
export type Capture = (job: Job, channel: number) => Promise<{ bytes: number }>;

/** One recorder's cameras, one after another (one sign-in at a time). A refused password or a recorder that does not
    answer ends it, and the rest get the same reason without being asked. */
export async function readRecorder(job: Job, capture: Capture, save: (row: Row) => Promise<void>, until = Infinity) {
  let stop = '', taken = 0;
  for (const channel of job.channels) {
    if (!stop && Date.now() > until) break;                 // not asked and not saved: it is first in line next time
    const row: Row = { recorder: job.recorder, channel, ok: false, error: stop || null, bytes: null };
    if (!stop) {
      try { row.bytes = (await capture(job, channel)).bytes; row.ok = true; taken++; }
      catch (e) { const m = String((e as Error)?.message || e); row.error = plain(m); if (isAuth(m) || isGone(m)) stop = row.error; }
    }
    await save(row);
  }
  return taken;
}

/** A small group of recorders side by side. Each picture is saved as soon as it is taken. */
export async function rotate(db: any, capture: Capture, budgetMs = 35_000) {
  const started = Date.now();
  const { data, error } = await db.rpc('cos_nvr_batch_v1', { p_limit: 6 });
  if (error || !Array.isArray(data) || data.length > 8 || new Set(data.map((j: Job) => j.host)).size !== data.length) throw Error('Invalid recorder batch');
  let asked = 0, unsaved = 0;
  const save = async (row: Row) => {
    asked++;
    const { data: n, error: bad } = await db.rpc('cos_nvr_save_v1', { p_rows: [row] });
    if (bad || n !== 1) unsaved++;
  };
  const taken = (await Promise.all((data as Job[]).map(j => readRecorder(j, capture, save, started + budgetMs)))).reduce((a, b) => a + b, 0);
  return { ok: unsaved === 0, nvr: true, recorders: data.length, asked, taken, unsaved, ms: Date.now() - started };
}
