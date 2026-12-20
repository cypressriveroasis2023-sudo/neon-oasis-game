// An investigation is independent of a browser session. One resumable step per lease.
import type { Sources } from './sources.ts';
import { pickedSite } from './picked.ts';

export interface Window {
  begin: number;
  end: number;
  motion: boolean;
  channel?: number;
}
export interface Task {
  archive?: string;
  recoveryFor?: string;
  authorized?: { clipId: number; ownerId: string; sha256: string };
  cameraId: number;
  camera: string;
  unit: string;
  begin: number;
  seconds: number;
  channel?: number;
}
export interface Capture {
  path: string | null;
  playbackPath?: string;
  playbackSeconds?: number;
  playbackSha256?: string;
  seconds: number;
  codec: string;
  sha256: string;
  frames: { at: number; offset?: number; path: string; jpeg: string }[];
  breaks?: number[];
  posterOnly?: boolean;
  canRecover?: boolean;
  gaps: string[];
}
export interface Entry {
  id: string;
  playbackPath?: string;
  playbackSeconds?: number;
  playbackSha256?: string;
  cameraId?: number;
  channel?: number;
  codec?: string;
  breaks?: number[];
  posterOnly?: boolean;
  partialOf?: string;
  camera: string;
  at: string;
  path?: string;
  seconds: number;
  sha256?: string;
  samples: { id: string; at: string; offset?: number; path: string }[];
  caption?: string;
  selected?: string;
}
export interface Work {
  site: string;
  unit?: string;
  focus: string;
  begin: number;
  end: number;
  gaps: string[];
  evidence: Entry[];
  timeline: { at: string; source: string; text: string; url?: string }[];
  cameras: Sources['cameras'];
  pending?: Sources['cameras'];
  searches?: { camera: string; segments: number; motion: number }[];
  tasks?: Task[];
  round?: number;
  total?: number;
  sampled?: number;
  recoveryWindows?: string[];
  report?: Record<string, string>;
}
export interface Jobs {
  selected?: (db: any, job: string, revision: number) => Promise<Task[]>;
  sources: (
    db: any,
    w: { site: string; begin: number; end: number; unit?: string },
    caseId: string,
  ) => Promise<Sources>;
  search: (
    db: any,
    t: { cameraId: number; begin: number; end: number; unit: string },
  ) => Promise<{ segments: Window[]; gaps: string[] }>;
  archive: (db: any, t: Task & { caseId: string; path: string }) => Promise<Capture>;
  capture: (db: any, t: Task & { caseId: string; revision?: number; retry?: boolean }) => Promise<Capture>;
}
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();
const unique = (a: string[]) => Array.from(new Set(a)).slice(0, 200);
const bucket = 'cos-investigations';
const station = 'Central Station';
const display = (s: string) => s.replace(/\b(?:watchful|becklar|stages)\b/gi, station).replace(/\bgpt\b/gi, 'Vision');

// Cover each channel, alarm times, motion and quiet intervals. Keep storage and camera
// load bounded. The report must state which samples were actually available.
export function plan(c: Work['cameras'][number], segments: Window[], work: Work): Task[] {
  const tasks: Task[] = [];
  const seen = new Set<string>();
  const rows = segments.filter((s) => s.end > work.begin && s.begin < work.end && s.end > s.begin);
  const channels = Array.from(new Set(rows.map((s) => s.channel)));
  const push = (x: Window, t: number, length = 22) => {
    const lo = Math.max(work.begin, x.begin), hi = Math.min(work.end, x.end);
    const begin = Math.floor(Math.max(lo, Math.min(hi - length, t - 6)));
    const seconds = Math.floor(Math.min(length, hi - begin));
    const key = String(x.channel) + '/' + begin;
    if (
      seconds < 1 || seen.has(key) || tasks.some((p) => p.channel === x.channel &&
        Math.abs(p.begin - begin) < 10 && p.begin <= t && p.begin + p.seconds > t)
    ) return;
    seen.add(key);
    tasks.push({
      cameraId: c.id,
      unit: c.unit,
      camera: c.unit + ' · ' + c.camera + (x.channel ? ' · Ch ' + x.channel : ''),
      begin,
      seconds,
      channel: x.channel,
    });
  };
  const motion = work.timeline.filter((x) =>
    x.source === 'COS motion' && x.text.startsWith('Camera ' + c.id + ' ·')
  ).map((x) => Date.parse(x.at) / 1000);
  // Monitoring can return the newest events first. Preserve response-linked incidents
  // and sample both ends of the requested window before the recorder quota fills up.
  const responses = new Set(work.timeline.filter((x) => x.source === 'Response log')
    .map((x) => x.text?.split(' · ')[0]).filter(Boolean));
  const events = work.timeline.filter((x) => (x.source === station || x.source === 'Watchful') && Number.isFinite(Date.parse(x.at)))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const ordered = events.filter((x) => responses.has(x.text?.split(' · ')[0]));
  for (let a = 0, b = events.length - 1; a <= b; a++, b--) {
    ordered.push(events[a]);
    if (b !== a) ordered.push(events[b]);
  }
  const alarms = [...new Set(ordered.map((x) => Date.parse(x.at) / 1000))];
  for (const ch of channels) {
    // Adjacent event segments can be shorter than the preview. Treat them as a
    // single seekable span only when the recording index shows no gap.
    const matches = rows.filter((x) => x.channel === ch).sort((a, b) => a.begin - b.begin);
    const intervals: Window[] = [];
    for (const next of matches) {
      const prev = intervals[intervals.length - 1];
      if (!prev || next.begin > prev.end) intervals.push({ ...next });
      else prev.end = Math.max(prev.end, next.end);
    }
    const at = (t: number) => {
      const r = intervals.find((x) => x.begin <= t && x.end > t);
      if (r) push(r, t);
    };
    for (const t of alarms.slice(0, 12)) at(t);
    for (const t of motion.slice(0, 12)) at(t);
    const motions = matches.filter((s) => s.motion);
    for (const x of motions.slice(0, 18)) at(x.begin);
    for (const fraction of [.5, .33, .67, .01, .99, .16, .84]) {
      at(Math.floor(work.begin + (work.end - work.begin) * fraction));
    }
    if (!tasks.some((t) => t.channel === ch)) {
      const first = intervals.find((s) => s.end - s.begin >= 5) || intervals[0];
      push(first, first.begin);
    }
  }
  const max = Math.max(channels.length, Math.min(24, Math.floor(48 / Math.max(1, work.cameras.length))));
  if (tasks.length > max) {
    work.gaps.push(
      c.unit + ' · ' + c.camera + ' — recording candidates exceed this pass. Additional intervals remain.',
    );
    // Round robin across recorder channels before taking further clips.
    const groups = channels.map((ch) => tasks.filter((t) => t.channel === ch));
    return Array.from({ length: max }, (_, i) => groups.flatMap((g) => g.slice(i, i + 1))).flat().slice(0, max);
  }
  return tasks;
}

// The MP4 writer normalizes jumps. A five-second span needs five seconds on
// the same side of every break, including the selected still when available.
function previewAvailable(out: Capture) {
  const seconds = out.playbackSeconds ?? out.seconds;
  if (!(seconds >= 5) || !out.path || out.posterOnly) return false;
  if (!out.breaks?.length) return true;
  let start = 0;
  for (const end of [...out.breaks.filter((t) => t < seconds), seconds]) {
    if (end - start >= 5 && (!out.frames.length || out.frames.some((f) =>
      f.offset !== undefined && f.offset >= start && f.offset < end
    ))) return true;
    start = end;
  }
  return false;
}

// An additional attempt is a separate job step, never a recursive capture or
// parallel connection. Keep it on the same verified camera, recorder channel
// and incident window. A selected historical export grants no live access.
function recover(w: Work, task: Task, entry: Entry, out: Capture) {
  if (task.recoveryFor || task.authorized || out.canRecover === false) return false;
  if (!out.path && !out.canRecover) return false;
  const cam = w.cameras?.find((c) => c.id === task.cameraId && c.unit === task.unit);
  if (!cam || !(w.end - w.begin >= 5) || task.begin < w.begin || task.begin >= w.end) return false;
  const seconds = Math.min(14, w.end - w.begin);
  // The primary seek normally starts six seconds before the event. Include
  // earlier context and at least three seconds after that event when possible.
  const begin = Math.max(w.begin, Math.min(w.end - seconds, task.begin - 3));
  const key = [cam.id, task.channel ?? 0, begin, seconds].join('/');
  const recent = w.recoveryWindows ??= [];
  if (recent.includes(key)) return false;
  recent.push(key);
  w.tasks!.unshift({
    cameraId: cam.id, unit: cam.unit, channel: task.channel,
    camera: cam.unit + ' · ' + cam.camera + (task.channel ? ' · Ch ' + task.channel : ''),
    begin, seconds, recoveryFor: entry.id,
  });
  w.total = (w.total ?? w.tasks!.length) + 1;
  return true;
}

async function saveFrame(db: any, id: string, at: string, path: string, jpeg?: string) {
  if (!path.startsWith(id + '/') || path.includes('..')) throw Error('outside case');
  if (!jpeg) {
    const f = await db.storage.from(bucket).download(path);
    if (f.error || !f.data || f.data.size > 2_200_000) throw Error('no image');
    const bytes = new Uint8Array(await f.data.arrayBuffer());
    let b = '';
    for (let n = 0; n < bytes.length; n += 16384) b += String.fromCharCode(...bytes.subarray(n, n + 16384));
    jpeg = btoa(b);
  }
  if (!jpeg.startsWith('/9j/') || jpeg.length > 3_000_000) throw Error('invalid image');
  const frame = crypto.randomUUID();
  const { error } = await db.from('cos_investigation_frames').insert({ case_id: id, frame_id: frame, jpeg });
  if (error) throw Error('no frame');
  return { id: frame, at, path };
}

function finish(w: Work) {
  w.gaps = unique(w.gaps.map(display));
  w.timeline.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  w.evidence.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  w.sampled = w.evidence.reduce((n, e) => n + e.samples.length, 0);
  if (!w.sampled) {
    w.gaps.unshift('No images were available for visual review. Do not infer what happened from missing video.');
  }
  return {
    phase: 'review',
    status: 'running',
    progress: 85 + 5 * (w.round || 0),
    stage: 'Waiting for Vision to review the evidence',
    work: w,
  };
}
export async function step(db: any, j: { id: string; phase: string; work: Work; attempts?: number; revision?: number; owner_id?: string; email?: string; notes?: string[] }, jobs: Jobs): Promise<any> {
  const w = j.work;
  if (j.phase === 'sources') {
    // A verified historical export can support an owner refinement even when
    // today's camera placement cannot authorize historical live-device playback.
    // Never promote the archive reference to a live camera assignment.
    if (jobs.selected) {
      const saved = await jobs.selected(db, j.id, j.revision!);
      if (saved.length) {
        if (saved.length > 12 || saved.some(t => !t.authorized || t.authorized.ownerId !== j.owner_id ||
          !t.archive?.startsWith('drive:') || !Number.isSafeInteger(t.begin) || t.begin < w.begin ||
          !(t.seconds > 0 && t.seconds <= 120) || t.begin + t.seconds > w.end)) {
          throw Error('Unverified saved evidence');
        }
        w.tasks = saved;
        w.cameras = [];
        w.pending = [];
        w.total = saved.length;
        w.timeline = saved.map(t => ({at:iso(t.begin),source:'COS archive',text:t.camera + ' · selected recording'}));
        w.gaps = ['Only the selected historical camera exports are included. Coverage between them is incomplete.'];
        return { phase:'collect',progress:40,stage:'Checking selected camera exports',work:w };
      }
    }
    // A site picked from the register in the owner's form beats Vision's reading of the request.
    const picked = pickedSite([j.email, ...(j.notes || [])]);
    const where = picked ? { site: picked.site, unit: picked.unit || undefined } : { site: w.site, unit: w.unit };
    const s = await jobs.sources(db, { ...where, begin: w.begin, end: w.end }, j.id);
    w.gaps = s.gaps.map(display);
    if (s.hold) {
      return {
        status: 'needs_input',
        phase: 'done',
        question: display(s.hold),
        stage: 'Confirm the incident location',
        work: w,
      };
    }
    w.site = s.site;
    w.cameras = s.cameras;
    w.pending = [...s.cameras];
    w.tasks = [];
    w.searches = [];
    w.timeline = [];
    w.evidence = [];
    for (const a of s.alarms) {
      const source = station;
      w.timeline.push({
        source,
        at: a.at,
        text: display([a.ref, a.title, a.seen, a.by ? 'Recorded by ' + a.by : '', a.outcome].filter(Boolean).join(' · ')),
        url: a.reviewUrl || undefined,
      });
      for (const action of a.actions) {
        const label = action.kind === 'police'
          ? 'Police call recorded (dispatch and arrival need separate evidence)'
          : action.kind;
        w.timeline.push({
          source: 'Response log',
          at: action.at || a.at,
          text: a.ref + ' · ' + label + (action.at ? '' : ' · exact action time unknown, shown at alarm time'),
        });
      }
    }
    if (s.alarmScope) w.timeline.push({ source: 'Monitoring scope', at: iso(w.begin), text: display(s.alarmScope) });
    for (const r of s.routers || []) {
      w.timeline.push({
        source: 'COS router history',
        at: r.at,
        text: r.unit + ' · ' + (r.online ? 'router online' : 'router offline'),
      });
    }
    for (const h of s.health) {
      w.timeline.push({ source: 'COS health', at: h.at, text: 'Camera ' + h.id + ' · ' + h.status });
    }
    for (const m of s.motion) {
      w.timeline.push({
        source: 'COS motion',
        at: iso(m.begin),
        text: 'Camera ' + m.id + ' · motion signal until ' + iso(m.end),
      });
    }
    for (const a of s.clips) {
      w.timeline.push({
        source: 'COS archive',
        at: iso(a.begin),
        text: 'Camera ' + a.id + ' · ' + a.seconds + ' s clip indexed, contents unverified',
      });
    }
    for (const clip of s.clips.slice(0, 12)) {
      const cam = s.cameras.find((c) => c.id === clip.id);
      if (cam) {
        w.tasks.push({
          cameraId: cam.id,
          unit: cam.unit,
          camera: cam.unit + ' · ' + cam.camera + ' · archive',
          begin: clip.begin,
          seconds: clip.seconds,
          archive: clip.path,
        });
      }
    }
    if (s.clips.length > 12) {
      w.gaps.push('More than 12 saved clips matched. Additional archive recordings remain.');
    }
    for (const snap of s.snapshots) {
      try {
        const sample = await saveFrame(db, j.id, snap.at, snap.path);
        w.evidence.push({
          id: crypto.randomUUID(),
          camera: snap.camera,
          at: snap.at,
          seconds: 0,
          samples: [sample],
        });
        w.timeline.push({ source: snap.provider === 'watchful' ? station : 'COS archive', at: snap.at,
          text: display(snap.ref + ' · ' + snap.camera + ' · still') });
      } catch {
        w.gaps.push('Could not read an archived image for ' + snap.camera);
      }
    }
    if (!w.pending.length) return finish(w);
    return {
      phase: 'search',
      progress: 22,
      stage: 'Checking recordings on ' + w.cameras.length + ' cameras',
      work: w,
    };
  }
  if (j.phase === 'search') {
    const c = w.pending!.shift()!;
    const label = c.unit + ' · ' + c.camera;
    try {
      const r = await jobs.search(db, { cameraId: c.id, unit: c.unit, begin: w.begin, end: w.end });
      w.gaps.push(...r.gaps.map((g) => label + ' — ' + g));
      w.searches!.push({
        camera: label,
        segments: r.segments.length,
        motion: r.segments.filter((x) => x.motion).length,
      });
      const planned = plan(c, r.segments, w);
      if (!planned.length) w.gaps.push(label + ' — no playable interval located.');
      w.tasks!.push(...planned);
    } catch {
      w.gaps.push(label + ' — recording search failed.');
    }
    if (w.pending!.length) {
      return {
        stage: 'Checking recordings · ' + (w.cameras.length - w.pending!.length) + ' of ' + w.cameras.length,
        progress: 22 + Math.floor(18 * (1 - w.pending!.length / w.cameras.length)),
        work: w,
      };
    }
    w.total = w.tasks!.length;
    if (!w.total) return finish(w);
    return { phase: 'collect', stage: 'Saving private evidence', progress: 40, work: w };
  }
  if (j.phase !== 'collect') throw Error('invalid phase');
  const t = w.tasks!.shift()!;
  const tag = t.camera + ' at ' + iso(t.begin);
  let recovering = false;
  try {
    // A lost lease can mean the video was too large for an edge worker. Retry
    // with a smaller excerpt. Never turn a second failed transfer into a loss
    // of the evidence already collected from the other cameras.
    if ((j.attempts || 0) >= 3) throw Error('Repeated collection interruption');
    const seconds = (j.attempts || 0) === 2 ? Math.min(8, t.seconds) : t.seconds;
    const out = t.archive
      ? await jobs.archive(db, { caseId: j.id, ...t, path: t.archive })
      : await jobs.capture(db, { caseId: j.id, ...t, revision: j.revision, seconds, retry: j.attempts === 2 });
    w.gaps.push(...out.gaps.map((g) => tag + ' — ' + g));
    const e: Entry = {
      id: crypto.randomUUID(),
      cameraId: t.cameraId,
      channel: t.channel,
      codec: out.codec,
      breaks: out.breaks,
      posterOnly: out.posterOnly,
      partialOf: t.recoveryFor,
      camera: t.camera,
      at: iso(t.begin),
      seconds: out.seconds,
      path: out.path || undefined,
      playbackPath: out.playbackPath,
      playbackSha256: out.playbackSha256,
      playbackSeconds: out.playbackSeconds,
      sha256: out.sha256,
      samples: [],
    };
    for (const f of out.frames) {
      try {
        const frame = await saveFrame(db, j.id, iso(f.at), f.path, f.jpeg);
        e.samples.push(f.offset !== undefined && Number.isFinite(f.offset) &&
            f.offset >= 0 && f.offset < out.seconds
          ? { ...frame, offset: f.offset }
          : frame);
      } catch {
        w.gaps.push(tag + ' — a frame could not be staged for review.');
      }
    }
    if (e.path || e.samples.length) w.evidence.push(e);
    if (!e.samples.length && (e.path || !out.gaps.length)) w.gaps.push(tag + ' — visual review unavailable.');
    const hasPreview = previewAvailable(out);
    recovering = !hasPreview && recover(w, t, e, out);
    if (out.seconds > 0 && out.seconds < t.seconds && (out.seconds < t.seconds - 1 || out.seconds < 5)) {
      w.gaps.push(tag + ' — only ' + Math.floor(out.seconds * 1000) / 1000 + ' of ' + t.seconds + ' seconds returned.');
    }
    if (!recovering && !hasPreview && (out.path || t.recoveryFor)) {
      w.gaps.push(tag + ' — a complete five-second preview could not be verified for this interval.');
    }
  } catch {
    w.gaps.push(tag + ((j.attempts || 0) >= 3
      ? ' — two collection attempts were interrupted. This interval needs another review.'
      : ' — clip collection failed.'));
  }
  if (!w.tasks!.length) return finish(w);
  return {
    progress: w.round
      ? 80 + w.round * 5 + Math.floor(4 * (1 - w.tasks!.length / w.total!))
      : 40 + Math.floor(44 * (1 - w.tasks!.length / w.total!)),
    stage: recovering ? 'Retrieving more footage for a short recording'
      : 'Saving evidence · ' + (w.total! - w.tasks!.length) + ' of ' + w.total,
    work: w,
  };
}
