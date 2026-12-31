import type { Entry, Work } from './process.ts';
import { siteList } from './picked.ts';

const origins = new Set([
  'https://cypressriveroasis2023-sudo.github.io',
  'https://cos-vision-integration-preview.pages.dev',
]);
const uuid = (s: unknown) => typeof s === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(s);
const str = (s: unknown) => typeof s === 'string' ? s.trim() : '';
const table = 'cos_investigations';
const columns = 'id,revision,title,status,stage,progress,created_at,started_at,updated_at';
const historyTable = 'cos_investigation_history';
// James, 31 Dec 2026: "cancel an investigation also or clear it out but it can archive for a certain time".
// Clearing out hides a case from the list; COS keeps it, restorable, for ARCHIVE_DAYS, then the daily
// purge deletes the case and its files for good.
export const ARCHIVE_DAYS = 90;
const archiveTable = 'cos_investigation_archive';
const bucketName = 'cos-investigations';
const activeStatus = ['queued', 'running'];
const cancellable = ['queued', 'running', 'needs_input', 'failed', 'ready'];
type Revision = { revision: number; at: string; status: string };
type View = Entry & {
  offset?: number;
  previewStart?: number;
  clock?: string;
  event?: string;
  headline?: string;
  key?: boolean;
  posterOnly?: boolean;
  posterPath?: string;
  playbackPath?: string;
  playbackSeconds?: number;
};
type Review = Work & {
  shortSite?: string;
  files?: { pdf?: string; video?: string };
};

// Translate legacy labels only at the display boundary. Never rewrite source
// records, the owner's pasted email, or the destinations of signed media links.
function display(value: string) {
  return value
    .replace(/(?:Chat[ -]?)?GPT(?:-?\d+(?:\.\d+)*)?/gi, 'Vision')
    .replace(/Watchful event video and separate Becklar operator records/gi, 'Central Station video and operator records')
    .replace(/Watchful|Becklar|Eyeforce|\bStages\b/gi, 'Central Station')
    .replace(/InHand|Star4Live|Reconeyez|Avigilon|Supabase/gi, 'Cameras Onsite');
}

function described<T extends { title: string; stage: string }>(row: T) {
  return { ...row, title: display(row.title || ''), stage: display(row.stage || '') };
}

function previous(db: any, id: string, who: string, current: number, fields: string) {
  return db.from(historyTable).select(fields).eq('case_id', id).eq('owner_id', who)
    .lt('revision', current).not('snapshot', 'is', null);
}

// Decoded offsets determine the playback window. A recording can span more
// than five seconds while the selected picture's continuous interval is shorter.
// Keep the original recording accessible without presenting a jump as evidence.
function preview(e: View, sampleOffset?: number) {
  const raw = e.offset ?? sampleOffset;
  const offset = typeof raw === 'number' && raw >= 0 && raw < e.seconds ? raw : undefined;
  const start = e.previewStart;
  const requested = typeof start === 'number' && start >= 0 && start + 5 <= e.seconds &&
      (offset === undefined || (start <= offset && offset < start + 5))
    ? start : undefined;
  if (e.posterOnly) return { offset, posterOnly: true };
  if (!e.breaks?.length) return { offset, previewStart: requested };
  if (offset === undefined) return { posterOnly: true };
  let lower = 0, upper = e.seconds;
  for (const cut of e.breaks) {
    if (cut <= offset) lower = Math.max(lower, cut);
    else upper = Math.min(upper, cut);
  }
  if (upper - lower < 5) return { offset, posterOnly: true };
  return { offset, previewStart: Math.max(lower, Math.min(upper - 5, requested ?? offset - 2)) };
}

type Backend = {
  db: any; run: () => Promise<unknown>; probe: () => Promise<unknown>;
  repairPlayback?: (caseId: string, entryId: string, revision?: number) => Promise<unknown>;
  nativeReviewShadow?: () => Promise<unknown>;
};
// The case owner is the one bound Owner (cos_investigator_owner). James, 31 Dec 2026: IT gets
// everything he can do on Investigate. An active IT account works in the bound Owner's cases, so every
// case stays filed under the Owner and the worker, alerts and Vision tasks are unchanged.
async function owner(db: any, token: string): Promise<{ who: string; actor: string } | null> {
  const { data, error } = await db.auth.getUser(token);
  const u = data?.user;
  if (error || !uuid(u?.id) || !u?.email_confirmed_at) return null;
  const { data: p } = await db.from('profiles').select('role,active,archived_at,must_change_password')
    .eq('user_id', u.id).maybeSingle();
  if (!p || p.active !== true || p.archived_at) return null;
  if (p.role === 'owner') {
    const { data: bound } = await db.from('cos_investigator_owner').select('user_id').eq('user_id', u.id)
      .maybeSingle();
    return bound?.user_id === u.id ? { who: u.id, actor: u.id } : null;
  }
  if (p.role !== 'it' || p.must_change_password === true) return null;
  const { data: bound } = await db.from('cos_investigator_owner').select('user_id').eq('singleton', true)
    .maybeSingle();
  if (!uuid(bound?.user_id)) return null;
  const { data: op } = await db.from('profiles').select('role,active,archived_at').eq('user_id', bound.user_id)
    .maybeSingle();
  return op?.role === 'owner' && op.active === true && !op.archived_at ? { who: bound.user_id, actor: u.id } : null;
}

export async function detail(db: any, j: any, archived = false) {
  const w: Review = j.work;
  const { id, revision, title, status, stage, progress, created_at, started_at, updated_at, question, email } = described(j);
  const { site, begin, end, report, timeline } = w;
  const gaps = (w.gaps || []).map(display);
  let history: Revision[] = [];
  if (!archived && revision > 1 && j.owner_id) {
    try {
      // Fetch metadata only. Historical media get fresh, short-lived links
      // only after their specific revision is opened by the bound owner.
      const { data, error } = await previous(db, id, j.owner_id, revision, 'revision,at,status')
        .order('revision', { ascending: false });
      if (error) throw error;
      history = data || [];
    } catch {
      gaps.push('Earlier reviews are temporarily unavailable. Refresh the case to try again.');
    }
  }
  const chosen = (e: View) => e.samples.find((f) => f.id === e.selected) || e.samples[0];
  const key = (e: View) => e.key ?? (!!e.selected && !!e.caption?.startsWith('Key view · '));
  const items: View[] = [...(w.evidence || [])].sort((a, b) => Number(key(b)) - Number(key(a)));
  // All storage keys must be server-assigned to this case. Never sign a URL,
  // encoded traversal, different case or arbitrary object referenced by the request.
  const paths = new Set<string>();
  function allow(path: string | undefined, ext: RegExp) {
    if (!path) return;
    if (typeof path === 'string' && path.startsWith(id + '/') && /^[\w.-]+(?:\/[\w.-]+)+$/.test(path) &&
      !path.split('/').some((p) => p === '..' || p === '.') && ext.test(path)) paths.add(path);
    else gaps.push('An invalid private media reference was withheld.');
  }
  allow(w.files?.pdf, /\.pdf$/i);
  allow(w.files?.video, /\.mp4$/i);
  for (const e of items) {
    allow(e.path, /\.mp4$/i);
    allow(e.playbackPath, /\.mp4$/i);
    allow(e.posterPath || chosen(e)?.path, /\.jpe?g$/i);
  }
  const links = new Map<string, string>();
  if (paths.size) {
    try {
      const { data } = await db.storage.from('cos-investigations').createSignedUrls([...paths], 900);
      for (const entry of data || []) {
        if (entry.signedUrl && paths.has(entry.path)) links.set(entry.path, entry.signedUrl);
      }
    } catch { /* Keep the draft accessible even if signing failed. */ }
    if (links.size < paths.size) {
      gaps.push('Some private links could not be renewed. Refresh to try again.');
    }
  }
  const evidence = items.map((e) => {
    const still = chosen(e);
    const derivative = e.playbackPath && links.get(e.playbackPath);
    const view = derivative && e.playbackSeconds ? {...e, seconds: e.playbackSeconds} : e;
    const clock = e.clock && /(?:Z|[+-]\d\d:\d\d)$/.test(e.clock) && Number.isFinite(Date.parse(e.clock))
      ? e.clock : undefined;
    return {
      id: e.id,
      camera: display(e.camera || ''),
      at: e.at,
      stillAt: still?.at,
      seconds: view.seconds,
      caption: display(e.caption || ''),
      url: derivative || (e.path ? links.get(e.path) : undefined),
      original: derivative && e.path ? links.get(e.path) : undefined,
      still: links.get(e.posterPath || still?.path || ''),
      ...preview(view, still?.offset),
      ...(e.playbackPath && !derivative ? { posterOnly:true } : {}),
      clock,
      event: e.event && display(e.event),
      headline: e.headline && display(e.headline),
      key: e.key ?? (key(e) ? true : undefined),
    };
  });
  const notes = (j.notes || []).map((n: string) => 'Owner follow-up\n' + n);
  return {
    id,
    revision,
    title,
    status,
    stage,
    progress,
    created_at,
    started_at: started_at || created_at,
    updated_at,
    question: question && display(question),
    email: [email, ...notes].join('\n\n'),
    site: site && display(site),
    shortSite: w.shortSite && display(w.shortSite),
    begin,
    end,
    gaps,
    timeline: timeline?.map((e) => ({
      at: e.at,
      source: display(e.source || ''),
      text: display(e.text || ''),
      url: e.url?.startsWith('https://v2.watchful.co.nz/customer/') ? e.url : undefined,
    })),
    evidence,
    report: report && Object.fromEntries(Object.entries(report)
      .filter(([, value]) => typeof value === 'string').map(([k, value]) => [k, display(value)])),
    files: w.files && {
      pdf: links.get(w.files.pdf || ''),
      video: links.get(w.files.video || ''),
    },
    history,
  };
}

// Every file under one case's folder (and its subfolders), for the purge.
async function caseFiles(db: any, folder: string, depth = 0): Promise<string[]> {
  const out: string[] = [];
  for (let offset = 0; offset < 20000; offset += 1000) {
    const { data, error } = await db.storage.from(bucketName).list(folder, { limit: 1000, offset });
    if (error) throw error;
    if (!data?.length) break;
    for (const f of data) {
      const path = folder + '/' + f.name;
      if (f.id == null) { if (depth < 3) out.push(...await caseFiles(db, path, depth + 1)); }
      else out.push(path);
    }
    if (data.length < 1000) break;
  }
  return out;
}

// Deletes archived cases whose time is up: files first, then the rows. A case whose files could not
// all be removed keeps its rows and is tried again on the next run.
export async function purgeArchived(db: any, limit = 5) {
  const { data: due, error } = await db.rpc('cos_investigation_purge_due_v1', { p_limit: limit });
  if (error) throw error;
  const result = { due: (due || []).length, purged: 0, files: 0, failed: 0 };
  for (const row of due || []) {
    const id = typeof row === 'string' ? row : row?.case_id ?? row?.cos_investigation_purge_due_v1;
    if (!uuid(id)) { result.failed++; continue; }
    try {
      const files = await caseFiles(db, id);
      for (let i = 0; i < files.length; i += 100) {
        const { error: e } = await db.storage.from(bucketName).remove(files.slice(i, i + 100));
        if (e) throw e;
      }
      const { data: ok, error: e } = await db.rpc('cos_investigation_purge_v1', { p_case: id });
      if (e || ok !== true) throw e || Error('not purged');
      result.purged++; result.files += files.length;
    } catch { result.failed++; }
  }
  return result;
}

export function handler({ db, run, probe, repairPlayback, nativeReviewShadow }: Backend) {
  return async function handle(req: Request) {
    const origin = req.headers.get('Origin');
    const headers = new Headers({
      'Content-Type': 'application/json',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Vary': 'Origin',
    });
    const reply = (value: any, status = 200) => new Response(JSON.stringify(value), { status, headers });
    const bad = (error: string, status = 400) => reply({ error }, status);
    if (origin) {
      if (!origins.has(origin)) return bad('Origin not allowed.', 403);
      headers.set('Access-Control-Allow-Origin', origin);
      headers.set('Access-Control-Allow-Headers', 'authorization, content-type');
      headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    }
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (req.method !== 'POST') return bad('Use POST.', 405);
    let b: any;
    try {
      if (Number(req.headers.get('content-length')) > 125000) throw 0;
      const body = await req.text();
      if (body.length > 125000) throw 0;
      b = JSON.parse(body);
      if (!b || typeof b.action !== 'string') throw 0;
    } catch {
      return bad('Invalid request.');
    }
    try {
      if (['run', 'probe', 'repairPlayback', 'nativeReviewShadow', 'purge'].includes(b.action)) {
        const candidate = req.headers.get('x-camera-cron-secret');
        if (origin || !candidate || candidate.length > 1024) return bad('Scheduled request required.', 403);
        const { data: ok, error } = await db.rpc('verify_camera_health_cron_secret', { candidate });
        if (error || ok !== true) return bad('Forbidden.', 403);
        if (b.action === 'purge') return reply(await purgeArchived(db));
        if (b.action === 'nativeReviewShadow') {
          if (!nativeReviewShadow || Object.keys(b).some(k => k !== 'action')) return bad('Invalid native review request.');
          return reply(await nativeReviewShadow());
        }
        if (b.action === 'repairPlayback') {
          if (!repairPlayback || !uuid(b.caseId) || !uuid(b.entryId) ||
            (b.revision !== undefined && (!Number.isSafeInteger(b.revision) || b.revision < 1)) ||
            Object.keys(b).some(k => !['action','caseId','entryId','revision'].includes(k))) {
            return bad('Invalid recording request.');
          }
          const result = await repairPlayback(b.caseId, b.entryId, b.revision);
          return result ? reply(result) : bad('No verified playback copy available.', 422);
        }
        return reply(b.action === 'run' ? await run() : await probe());
      }
      const token = /^Bearer (\S+)$/i.exec(req.headers.get('Authorization') || '')?.[1];
      if (!token || token.length > 8192) return bad('Sign in to COS.', 401);
      const me = await owner(db, token);
      if (!me) return bad('Owner or IT access required.', 403);
      const { who, actor } = me;
      const archivedRows = async (ids?: string[]) => {
        let q = db.from(archiveTable).select('case_id,archived_at,archived_by,purge_after');
        if (ids) q = q.in('case_id', ids);
        const { data, error } = await q.limit(2000);
        if (error) throw error;
        return (data || []) as { case_id: string; archived_at: string; archived_by: string; purge_after: string }[];
      };
      const archiveInfo = (a: { archived_at: string; purge_after: string }) => ({ at: a.archived_at, purgeAfter: a.purge_after });
      const mine = () => db.from(table).select('*').eq('owner_id', who);
      const conflict = () => bad('This case changed. Refresh it before continuing.', 409);
      if (b.action === 'sites') {
        // The register for the chosen days (up to 3), so a site picked here is one COS can find.
        const now = Math.floor(Date.now() / 1000);
        const end = Number.isSafeInteger(b.end) ? Math.min(b.end, now) : now;
        const begin = Number.isSafeInteger(b.begin) ? Math.max(b.begin, end - 259200) : end - 86400;
        if (!(end > begin && begin > 1700000000)) return bad('Choose a past day.');
        const { data, error } = await db.rpc('cos_investigation_roster_v1', { p_begin: begin, p_end: end });
        if (error || !Array.isArray(data)) throw error || Error('register');
        return reply({ sites: siteList(data) });
      }
      if (b.action === 'list') {
        const { data, error } = await db.from(table).select(columns).eq('owner_id', who).order('updated_at', {
          ascending: false,
        }).limit(500);
        if (error) throw error;
        const hidden = new Set((await archivedRows()).map(a => a.case_id));
        return reply({ cases: data.filter((c: { id: string }) => !hidden.has(c.id)).map(described) });
      }
      if (b.action === 'archived') {
        const rows = await archivedRows();
        if (!rows.length) return reply({ cases: [] });
        const { data, error } = await db.from(table).select(columns).eq('owner_id', who)
          .in('id', rows.map(a => a.case_id));
        if (error) throw error;
        const by = new Map(rows.map(a => [a.case_id, a]));
        return reply({ cases: (data || []).map((c: any) => ({ ...described(c), archived: archiveInfo(by.get(c.id)!) }))
          .sort((x: any, y: any) => Date.parse(y.archived.at) - Date.parse(x.archived.at)) });
      }
      if (b.action === 'start') {
        const email = str(b.email);
        if (email.length < 5 || email.length > 20000 || email.includes('\0') || !uuid(b.requestId)) {
          return bad('Paste 5 to 20,000 characters and try again.');
        }
        const { data, error } = await db.from(table).insert({ email, owner_id: who, request_id: b.requestId })
          .select().single();
        if (error?.code === '23505') {
          const prev = await mine().eq('request_id', b.requestId).maybeSingle();
          if (prev.data?.email !== email) return conflict();
          return reply({ item: await detail(db, prev.data) });
        }
        if (error) throw error;
        return reply({ item: await detail(db, data) }, 201);
      }
      if (!uuid(b.id)) return bad('A case ID is required.');
      const { data: j, error } = await mine().eq('id', b.id).maybeSingle();
      if (error) throw error;
      if (!j) return bad('Case unavailable.', 404);
      if (b.action === 'detail') {
        const [a] = await archivedRows([j.id]);
        return reply({ item: { ...await detail(db, j), ...(a ? { archived: archiveInfo(a) } : {}) } });
      }
      if (b.action === 'archive') {
        if (activeStatus.includes(j.status)) return bad('Cancel this investigation before clearing it out.', 409);
        const [had] = await archivedRows([j.id]);
        if (had) return reply({ id: j.id, archived: archiveInfo(had) });
        const now = Date.now();
        const row = { case_id: j.id, archived_by: actor, archived_at: new Date(now).toISOString(),
          purge_after: new Date(now + ARCHIVE_DAYS * 86400000).toISOString() };
        const { error: e } = await db.from(archiveTable).insert(row);
        if (e && e.code !== '23505') throw e;
        const [a] = await archivedRows([j.id]);
        if (!a) throw Error('archive');
        return reply({ id: j.id, archived: archiveInfo(a) });
      }
      if (b.action === 'restore') {
        const { error: e } = await db.from(archiveTable).delete().eq('case_id', j.id);
        if (e) throw e;
        return reply({ id: j.id, archived: null });
      }
      if (b.action === 'history') {
        if (!Number.isSafeInteger(b.revision) || b.revision < 1 || b.revision >= j.revision) {
          return bad('Select an earlier review.');
        }
        const { data: h, error } = await previous(db, j.id, who, j.revision, 'revision,at,status,stage,snapshot')
          .eq('revision', b.revision).maybeSingle();
        if (error) throw error;
        if (!h?.snapshot) return bad('Earlier review unavailable.', 404);
        // Snapshots contain the prior work only. Do not attach today's owner
        // notes, question or findings to a version that predates them.
        return reply({ item: await detail(db, {
          id: j.id,
          revision: h.revision,
          title: h.snapshot.shortSite || h.snapshot.site || 'Earlier investigation',
          status: h.status,
          stage: h.stage,
          progress: ['ready', 'approved'].includes(h.status) ? 100 : 0,
          created_at: j.created_at,
          updated_at: h.at,
          email: j.email,
          work: h.snapshot,
        }, true) });
      }
      if (j.revision !== b.revision) return conflict();
      let patch;
      if (b.action === 'approve' && j.status === 'ready' && j.work.report) {
        patch = { status: 'approved', stage: 'Approved privately', approved_at: new Date().toISOString() };
      } else if (b.action === 'cancel' && cancellable.includes(j.status)) {
        patch = { status: 'cancelled', phase: 'done', stage: 'Cancelled', lease_until: null };
      } else if (b.action === 'revise' && ['ready', 'failed', 'needs_input'].includes(j.status)) {
        const note = str(b.note);
        if (!note || note.length > 2000 || note.includes('\0')) {
          return bad('Add a note of up to 2,000 characters.');
        }
        patch = {
          status: 'queued',
          phase: 'intake',
          stage: 'Waiting for Vision to review your note',
          notes: [...j.notes, note],
          question: null,
          progress: 0,
          work: {},
          lease_until: null,
          attempts: 0,
        };
      } else return conflict();
      const r = await db.from(table).update(patch).eq('id', j.id).eq('owner_id', who).eq('revision', j.revision)
        .select().maybeSingle();
      if (r.error) throw r.error;
      if (!r.data) return conflict();
      return reply({ item: await detail(db, r.data) });
    } catch {
      return bad('COS could not complete the request. Refresh to check its status.', 503);
    }
  };
}
