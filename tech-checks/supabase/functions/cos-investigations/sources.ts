// Server only. Pasted mail supplies search terms, never provider URLs, IDs or credentials.
import { type Alarm, siteAlarms } from '../cos-camera-desk/alarms.ts';
import { signIn } from '../cos-sd-check/watchful.ts';
import { reconPicture } from '../cos-camera-wall/recon.ts';

type Input = { site: string; begin: number; end: number; unit?: string };
type Camera = { id: number; unit: string; camera: string; source: string };
type Roster = Camera & {
  customer: string;
  address: string;
  label: string | null;
  alias: string | null;
  project: string | null;
  assigned: string | null;
  issue: string | null;
};
type Snapshot = { provider: 'watchful' | 'reconeyez'; ref: string; camera: string; at: string; path: string };
type Pending = Omit<Snapshot, 'path'> & { read: () => Promise<Uint8Array | null> };
export type Sources = {
  site: string;
  cameras: Camera[];
  alarms: Alarm[];
  snapshots: Snapshot[];
  motion: { id: number; begin: number; end: number }[];
  health: { id: number; at: string; status: string }[];
  routers: { unit: string; at: string; online: boolean }[];
  clips: { id: number; begin: number; seconds: number; path: string }[];
  gaps: string[];
  hold: string | null;
  alarmScope: string;
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const addressTerms: Record<string, string> = {
  road: 'rd',
  street: 'st',
  drive: 'dr',
  lane: 'ln',
  boulevard: 'blvd',
  parkway: 'pkwy',
  avenue: 'ave',
  highway: 'hwy',
  court: 'ct',
  texas: 'tx',
};
const words = (s: string | null) =>
  String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
    .map((v) => Object.hasOwn(addressTerms, v) ? addressTerms[v] : v);
const flat = (s: string | null) => words(s).join('');
const siteKey = (r: Roster) => words(r.customer).join(' ') + '|' + words(r.address).join(' ');

// A unit hint may name more than one thing ("SOLARSPOTTER 007 / Solar Spotter 007 Cam 1"). Keep it only when
// exactly one of its parts is, letter for letter, a unit in the register; otherwise keep it whole (and strict).
function unitHint(rows: Roster[], raw: string) {
  const whole = flat(raw);
  if (!whole) return '';
  const known = new Set(rows.map((r) => flat(r.unit)).filter(Boolean));
  if (known.has(whole)) return whole;
  const hits = new Set(raw.split(/\s*(?:[\/,;|]|\band\b)\s*/i).map(flat).filter((u) => known.has(u)));
  return hits.size === 1 ? [...hits][0] : whole;
}
// The street number and the street name together, both written in the request, name one address.
function streetOf(address: string) {
  const w = words(address), i = w.findIndex((t) => /^\d{2,6}$/.test(t));
  return i >= 0 && w[i + 1] && w[i + 1].length >= 3 && /[a-z]/.test(w[i + 1]) ? [w[i], w[i + 1]] : null;
}

export function resolveSite(rows: Roster[], input: Input) {
  const site = flat(input.site), unit = unitHint(rows, input.unit || '');
  const terms = words(input.site);
  const groups = new Map<string, Roster[]>();
  for (const r of rows) {
    if (!r.unit || !r.customer || !r.address) continue;
    const key = siteKey(r);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(r);
  }
  // Never rank fuzzy candidates. All query words must occur at a single location.
  // The unit narrows the location, then the full roster supplies all camera angles.
  const matches = [...groups.values()].filter((g) => {
    if (unit && !g.some((r) => flat(r.unit) === unit)) return false;
    if (!site) return !!unit;
    const names = [g[0].customer, g[0].address, g[0].customer + ' ' + g[0].address,
      ...g.flatMap((r) => [r.label, r.alias, r.unit])];
    if (names.some((n) => flat(n) === site)) return true;
    if (site.length < 5 || !terms.some((t) => t.length >= 3)) return false;
    const local = new Set(names.flatMap(words));
    if (terms.every((t) => local.has(t))) return true;
    // Extra words (a renamed customer, a city) may not block an exact unit at the exact street address.
    const street = streetOf(g[0].address);
    return !!unit && !!street && street.every((t) => terms.includes(t));
  });
  const fail = (hold: string) => ({
    hold,
    site: '',
    cameras: [] as Camera[],
    project: null as string | null,
    gaps: [] as string[],
  });
  if (matches.length !== 1) {
    return fail(
      matches.length
        ? 'Several COS sites match. Enter the full address or exact COS unit with the site name.'
        : 'No single COS site matches these details. Confirm the property and exact unit or address.',
    );
  }
  const group = matches[0];
  const issues = new Set<string>(), cameras = new Map<number, Camera>(), projects = new Set<string>();
  for (const r of group) {
    if (r.issue || !Number.isSafeInteger(r.id) || r.id <= 0) {
      issues.add(r.unit + ' — ' + (r.issue || 'Unknown camera identity') + '. Excluded from automatic playback.');
      continue;
    }
    if (r.project && uuid.test(r.project)) projects.add(r.project);
    cameras.set(r.id, { id: r.id, unit: r.unit, camera: r.camera || 'Camera ' + r.id, source: r.source });
  }
  if (!cameras.size || (unit && ![...cameras.values()].some((c) => flat(c.unit) === unit))) {
    const reason = [...issues][0] || 'No verified cameras.';
    return fail(reason + ' Confirm the historical assignment and incident date in COS.');
  }
  if (cameras.size > 128) return fail('This location exceeds 128 cameras. Confirm the specific property address.');
  const siteName = group[0].customer + ' · ' + group[0].address;
  const project = projects.size === 1 ? [...projects][0] : null;
  const shared = project && rows.some((r) => r.project === project && siteKey(r) !== siteKey(group[0]));
  if (!project || shared) {
    issues.add(
      'Watchful project link missing or conflicting. No monitoring records were attributed to this site.',
    );
  }
  return {
    site: siteName,
    hold: null,
    cameras: [...cameras.values()],
    project: shared ? null : project,
    gaps: [...issues],
  };
}

const within = (at: unknown, q: Input) => {
  const t = Date.parse(String(at)) / 1000;
  return t >= q.begin && t < q.end;
};
const maxImage = 2_000_000;
async function jpeg(url: URL): Promise<Uint8Array | null> {
  if (url.origin !== 'https://storage.googleapis.com' || url.username || url.password) return null;
  const r = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(7000) });
  if (!r.ok || !r.body || Number(r.headers.get('content-length')) > maxImage) return null;
  const reader = r.body.getReader(), buffer = new Uint8Array(maxImage);
  let len = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value.length + len > maxImage) return null;
      buffer.set(value, len);
      len += value.length;
    }
    return buffer.slice(0, len);
  } finally {
    await reader.cancel().catch(() => {});
  }
}

type Reader = (path: string) => Promise<any>;
async function watchfulReader(): Promise<Reader> {
  const email = Deno.env.get('WATCHFUL_BOT_EMAIL')?.trim(), pw = Deno.env.get('WATCHFUL_BOT_PASSWORD');
  if (!email || !pw) throw Error('Monitoring sign-in unavailable');
  const token = await signIn(email, pw);
  return async (path) => {
    const url = new URL(path, 'https://api.admin.watchful.cloud/');
    if (url.origin !== 'https://api.admin.watchful.cloud' || url.pathname !== '/monitoring/incidents/search') {
      throw Error('Invalid endpoint');
    }
    url.searchParams.set('includeSnapshots', 'true');
    const response = await fetch(url, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: 'application/json',
        'X-Tenant-Id': 'fa90f66b-5a94-4dbd-a26e-ff892de0633e',
      },
    });
    if (!response.ok) throw Error('Monitoring unavailable');
    return await response.json();
  };
}

async function monitoring(project: string, q: Input, out: Sources, read: Reader): Promise<Pending[]> {
  const found = new Map<string, Pending>();
  let rejected = false;
  const result = await siteAlarms({ id: project, name: out.site }, q, async (path) => {
    const page = await read(path);
    for (const x of Array.isArray(page?.incidents) ? page.incidents : []) {
      const s = x?.snapshot, a = x?.alert;
      if (!s || !within(a?.occurred, q) || !within(s.at, q)) continue;
      if (a.siteId !== project || !s.cameraId || typeof s.url !== 'string') {
        rejected = true;
        continue;
      }
      let url: URL;
      try {
        url = new URL(s.url);
      } catch {
        rejected = true;
        continue;
      }
      const ref = String(a.reference || '').slice(0, 30), at = new Date(s.at).toISOString();
      found.set(s.cameraId + '|' + at, {
        provider: 'watchful',
        ref,
        at,
        camera: String(s.camera || 'Alarm camera').slice(0, 120),
        read: () => jpeg(url),
      });
    }
    // Some feeds may omit a site ID. Leave a placeholder in the page so
    // pagination never silently upgrades an incomplete result to complete.
    if (!Array.isArray(page?.incidents)) return page;
    return { ...page, incidents: page.incidents.map((x: any) => x?.alert?.siteId === project ? x : null) };
  });
  out.alarms = result.alarms.filter((a) => within(a.at, q)).slice(0, 200);
  out.alarmScope = 'Watchful incident records opened after the search start, filtered by occurrence. ' +
    out.alarms.length + ' matching records included.';
  if (!result.complete) out.gaps.push(result.note || 'The Watchful incident search was incomplete.');
  if (result.alarms.length > 200) out.gaps.push('Only 200 matching Watchful alarms were included.');
  if (rejected) out.gaps.push('Some Watchful stills lacked a verified project or camera reference.');
  return [...found.values()];
}

async function recon(db: any, q: Input, out: Sources): Promise<Pending[]> {
  const cams = out.cameras.filter((c) => c.source === 'reconeyez');
  if (!cams.length) return [];
  const { data, error } = await db.from('camera_integration_events')
    .select('id,camera_device_id,event_type,observed_at')
    .eq('provider', 'reconeyez').in('camera_device_id', cams.map((c) => c.id)).in('event_type', ['BA', 'RP'])
    .gte('observed_at', new Date(q.begin * 1000).toISOString()).lt(
      'observed_at',
      new Date(q.end * 1000).toISOString(),
    )
    .not('payload->cos_private_archive', 'is', null).order('event_type').order('observed_at').limit(25);
  if (error || !Array.isArray(data)) throw Error('Missing archive');
  const photos: Pending[] = [];
  for (const e of data) {
    const c = cams.find((c) => c.id === Number(e.camera_device_id));
    if (!c || !within(e.observed_at, q) || !Number.isSafeInteger(e.id)) continue;
    photos.push({
      provider: 'reconeyez',
      ref: e.event_type + ' #' + e.id,
      at: e.observed_at,
      camera: c.unit + ' · ' + c.camera,
      read: () => reconPicture(db, e.id),
    });
  }
  return photos;
}

async function preserve(db: any, caseId: string, items: Pending[], out: Sources, deadline: number) {
  if (!items.length) return;
  const bucket = 'cos-investigations';
  if (!uuid.test(caseId) || (await db.storage.getBucket(bucket)).data?.public !== false) {
    throw Error('No case bucket');
  }
  const store = db.storage.from(bucket);
  let cursor = 0;
  async function worker() {
    while (cursor < Math.min(items.length, 24) && Date.now() < deadline) {
      const item = items[cursor++];
      try {
        const image = await item.read();
        if (
          !image || image.length > maxImage || image.length < 500 || image[0] !== 255 || image[1] !== 216 ||
          image[2] !== 255
        ) continue;
        const digest = await crypto.subtle.digest('SHA-256', image.slice().buffer);
        const hex = Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, '0')).join('');
        const path = caseId + '/events/' + hex + '.jpg';
        const saved = await store.upload(path, image, {
          contentType: 'image/jpeg',
          upsert: false,
          cacheControl: '0',
        });
        if (saved.error) {
          // A retried lease may reuse only byte-identical evidence.
          const stored = await store.download(path);
          if (stored.error || stored.data?.size !== image.length) continue;
          const b = new Uint8Array(await stored.data.arrayBuffer());
          if (!b.every((n, i) => n === image[i])) continue;
        }
        const { provider, ref, at, camera } = item;
        out.snapshots.push({ provider, ref, at, camera, path });
      } catch { /* Keep the remaining evidence, disclose incomplete collection below. */ }
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  out.snapshots.sort((a, b) => a.at.localeCompare(b.at));
  if (items.length > 24) {
    out.gaps.push('More than 24 event photos matched. Only the first 24 were queued for this pass.');
  }
  if (out.snapshots.length < Math.min(items.length, 24)) {
    out.gaps.push('Some event photos could not be retrieved or verified.');
  }
}

export async function gatherSources(db: any, q: Input, caseId?: string, reader?: Reader): Promise<Sources> {
  const deadline = Date.now() + 90000;
  const out: Sources = {
    site: q.site,
    cameras: [],
    alarms: [],
    snapshots: [],
    health: [],
    motion: [],
    routers: [],
    clips: [],
    gaps: [],
    hold: null,
    alarmScope: 'Watchful incident records unavailable.',
  };
  if (
    !Number.isSafeInteger(q.begin) || !Number.isSafeInteger(q.end) || q.begin <= 1700000000 || q.end <= q.begin ||
    q.end - q.begin > 259200 || q.end > Date.now() / 1000 + 60
  ) return { ...out, hold: 'Choose a past window of up to 72 hours.' };
  const args = { p_begin: q.begin, p_end: q.end };
  const roster = await db.rpc('cos_investigation_roster_v1', args);
  if (roster.error || !Array.isArray(roster.data)) throw Error('The COS assignment register is unavailable.');
  const match = resolveSite(roster.data, q);
  if (match.hold) return { ...out, hold: match.hold };
  out.site = match.site;
  out.cameras = match.cameras;
  out.gaps = match.gaps;
  out.gaps.push(
    'Watchful event video and separate Becklar operator records were not available through these connections. Response actions alone do not establish dispatch, arrival or pickup.',
  );
  const records = async () => {
    try {
      const { data, error } = await db.rpc('cos_investigation_records_v1', {
        ...args,
        p_ids: out.cameras.map((c) => c.id),
      });
      if (error || !data || !['motion', 'health', 'clips', 'routers'].every((k) => Array.isArray(data[k]))) {
        throw Error('not available');
      }
      if (
        data.motion.length > 500 || data.health.length > 500 || data.clips.length > 200 ||
        data.routers.length > 200
      ) {
        out.gaps.push('The COS activity list is truncated. Review a narrower interval for additional records.');
      }
      out.motion = data.motion.slice(0, 500);
      out.health = data.health.slice(0, 500);
      out.routers = data.routers.slice(0, 200);
      out.clips = data.clips.slice(0, 200).filter((c: Sources['clips'][number]) =>
        typeof c.path === 'string' && /^[a-z0-9_.\/-]+\.mp4$/i.test(c.path) && !c.path.includes('..') &&
        !c.path.startsWith('/')
      );
    } catch {
      out.gaps.push('Camera health, motion, router history and the saved clip index were unavailable.');
    }
  };
  const watch = async () => {
    if (!match.project) return [];
    try {
      return await monitoring(match.project, q, out, reader ?? await watchfulReader());
    } catch {
      out.gaps.push('Watchful did not return a verified incident timeline.');
      return [];
    }
  };
  const [wf, rp] = await Promise.all([
    watch(),
    recon(db, q, out).catch(() => {
      out.gaps.push('Reconeyez event archive unavailable.');
      return [];
    }),
    records(),
  ]);
  const items: Pending[] = [];
  for (let i = 0; i < Math.max(wf.length, rp.length); i++) {
    if (wf[i]) items.push(wf[i]);
    if (rp[i]) items.push(rp[i]);
  }
  try {
    await preserve(db, caseId || '', items, out, deadline);
  } catch {
    out.gaps.push('Event photos could not be saved to private case storage.');
  }
  return out;
}
