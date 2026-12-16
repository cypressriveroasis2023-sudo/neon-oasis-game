import type { Entry, Work } from './process.ts';

const origins = new Set([
  'https://cypressriveroasis2023-sudo.github.io',
  'https://cos-vision-integration-preview.pages.dev',
]);
const uuid = (s: unknown) => typeof s === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(s);
const str = (s: unknown) => typeof s === 'string' ? s.trim() : '';
const table = 'cos_investigations';
const columns = 'id,revision,title,status,stage,progress,created_at,updated_at';
type Backend = { db: any; run: () => Promise<unknown>; probe: () => Promise<unknown> };
async function owner(db: any, token: string) {
  const { data, error } = await db.auth.getUser(token);
  const u = data?.user;
  if (error || !uuid(u?.id) || !u?.email_confirmed_at) return null;
  const { data: bound } = await db.from('cos_investigator_owner').select('user_id').eq('user_id', u.id)
    .maybeSingle();
  if (bound?.user_id !== u.id) return null;
  const { data: p } = await db.from('profiles').select('role,active,archived_at').eq('user_id', u.id)
    .maybeSingle();
  return p?.role === 'owner' && p.active === true && !p.archived_at ? u.id : null;
}

export async function detail(db: any, j: any) {
  const w: Work = j.work;
  const { id, revision, title, status, stage, progress, created_at, updated_at, question, email } = j;
  const { site, begin, end, report, timeline } = w;
  const gaps = [...(w.gaps || [])];
  const chosen = (e: Entry) => e.samples.find((f) => f.id === e.selected) || e.samples[0];
  // The print view takes the first eight captioned images. Keep the selected
  // event views together ahead of the other samples, preserving each group's order.
  const priority = (e: Entry) => Number(!!e.selected && e.caption?.startsWith('Key view · '));
  const items = [...(w.evidence || [])].sort((a, b) => priority(b) - priority(a));
  const paths = items.flatMap((e) => [e.path, chosen(e)?.path]).filter((p): p is string =>
    !!p && p.startsWith(id + '/') && !p.includes('..')
  );
  const links = new Map<string, string>();
  if (paths.length) {
    try {
      const { data } = await db.storage.from('cos-investigations').createSignedUrls([...new Set(paths)], 900);
      for (const entry of data || []) {
        if (entry.signedUrl && paths.includes(entry.path)) links.set(entry.path, entry.signedUrl);
      }
    } catch { /* Keep the draft accessible even if signing failed. */ }
    if (links.size < new Set(paths).size) {
      gaps.push('Some private links could not be renewed. Refresh to try again.');
    }
  }
  const evidence = items.map((e) => ({
    id: e.id,
    camera: e.camera,
    at: e.at,
    stillAt: chosen(e)?.at,
    seconds: e.seconds,
    caption: e.caption || '',
    url: e.path ? links.get(e.path) : undefined,
    still: links.get(chosen(e)?.path || ''),
  }));
  const notes = (j.notes || []).map((n: string) => 'Owner follow-up\n' + n);
  return {
    id,
    revision,
    title,
    status,
    stage,
    progress,
    created_at,
    updated_at,
    question,
    email: [email, ...notes].join('\n\n'),
    site,
    begin,
    end,
    gaps,
    timeline,
    evidence,
    report,
  };
}

export function handler({ db, run, probe }: Backend) {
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
      if (['run', 'probe'].includes(b.action)) {
        const candidate = req.headers.get('x-camera-cron-secret');
        if (origin || !candidate || candidate.length > 1024) return bad('Scheduled request required.', 403);
        const { data: ok, error } = await db.rpc('verify_camera_health_cron_secret', { candidate });
        if (error || ok !== true) return bad('Forbidden.', 403);
        return reply(b.action === 'run' ? await run() : await probe());
      }
      const token = /^Bearer (\S+)$/i.exec(req.headers.get('Authorization') || '')?.[1];
      if (!token || token.length > 8192) return bad('Sign in to COS.', 401);
      const who = await owner(db, token);
      if (!who) return bad('Private owner access required.', 403);
      const mine = () => db.from(table).select('*').eq('owner_id', who);
      const conflict = () => bad('This case changed. Refresh it before continuing.', 409);
      if (b.action === 'list') {
        const { data, error } = await db.from(table).select(columns).eq('owner_id', who).order('updated_at', {
          ascending: false,
        }).limit(500);
        if (error) throw error;
        return reply({ cases: data });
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
      if (b.action === 'detail') return reply({ item: await detail(db, j) });
      if (j.revision !== b.revision) return conflict();
      let patch;
      if (b.action === 'approve' && j.status === 'ready' && j.work.report) {
        patch = { status: 'approved', stage: 'Approved privately', approved_at: new Date().toISOString() };
      } else if (b.action === 'cancel' && ['running', 'queued'].includes(j.status)) {
        patch = { status: 'cancelled', phase: 'done', stage: 'Cancelled', lease_until: null };
      } else if (b.action === 'revise' && ['ready', 'failed', 'needs_input'].includes(j.status)) {
        const note = str(b.note);
        if (!note || note.length > 2000 || note.includes('\0')) {
          return bad('Add a note of up to 2,000 characters.');
        }
        patch = {
          status: 'queued',
          phase: 'intake',
          stage: 'Waiting for GPT to review your note',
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
