// cos-field-jobs (Tech Check). James Martin, 1 Jan 2027: a tech's job in COS instead of mHelp, step by step, every
// piece of equipment documented, and only he approves. First version: pick-ups, and only for a tech he switches on
// (public.cos_field_job_techs). The person's own COS sign-in on every call (verify_jwt off, like cos-work-desk).
// What it touches: the three public.cos_field_job* tables (RLS on, no policy), a GET-only read of the day's mHelp
// schedule through Operations cos-route-read, and photo files in the Operations Manager's Google Drive, folder
// "COS Job Photos". It writes nothing to mHelp, sends no text or email, and never touches a camera.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { isId, type AskRow, type DayRaw, type ItRaw, type JobRow, type StepRow } from './rules.ts';
import { handle, type Out, type Store, type Who } from './jobs.ts';
import type { Unit } from './route.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '', SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const READ = 'https://tughscoxralhofrckvxy.supabase.co/functions/v1/cos-route-read';
const cors = (req: Request) => ({ 'Access-Control-Allow-Origin': req.headers.get('origin') ?? '*', 'Vary': 'Origin',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json', 'Cache-Control': 'no-store' });

async function signedIn(token: string): Promise<Who | null> {
  const user = await fetch(URL_ + '/auth/v1/user', { headers: { apikey: ANON || SERVICE, Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(10000) });
  if (!user.ok) return null;
  const u = await user.json();
  if (!u || !isId(u.id)) return null;
  const rows = await fetch(URL_ + '/rest/v1/profiles?select=user_id,role,active,archived_at,full_name&user_id=eq.' + u.id + '&limit=1',
    { headers: { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE }, signal: AbortSignal.timeout(10000) });
  if (!rows.ok) return null;
  const list = await rows.json(), p = Array.isArray(list) ? list[0] : null;
  const ok = !!p && p.user_id === u.id && !p.archived_at && p.active === true && ['owner', 'it', 'service'].includes(p.role);
  return ok ? { id: u.id, role: p.role, name: typeof p.full_name === 'string' && p.full_name.trim() ? p.full_name.trim().slice(0, 80) : 'COS user' } : null;
}

// deno-lint-ignore no-explicit-any
type Db = any;
const must = <T>(r: { data: T; error: unknown }): T => { if (r.error) throw new Error('db'); return r.data; };
const JOB = 'id, day, ticket, tech_id, tech_name, kind, site, customer, address, start_at, position, of_stops, said, units, plan, status, arrived_at, finished_at, tech_note, back_note, decided_at, decided_by, drive_folder, created_at';
function storeOf(db: Db): Store {
  return {
    techOn: async id => !!must(await db.from('cos_field_job_techs').select('tech_id').eq('tech_id', id).eq('enabled', true).maybeSingle()),
    sync: async (tech, day) => { const r = must(await db.from('cos_field_job_sync').select('at, ok, other').eq('tech_id', tech).eq('day', day).maybeSingle()); return r ? { at: r.at, ok: r.ok === true, other: Array.isArray(r.other) ? r.other : [] } : null; },
    saveSync: async (tech, day, s) => { must(await db.from('cos_field_job_sync').upsert({ tech_id: tech, day, at: s.at, ok: s.ok, other: s.other }, { onConflict: 'tech_id,day' })); },
    putJobs: async rows => {
      for (const r of rows) {
        const had = must(await db.from('cos_field_jobs').select('id, status').eq('day', r.day).eq('ticket', r.ticket).eq('tech_id', r.tech_id).maybeSingle());
        if (!had) must(await db.from('cos_field_jobs').insert(r));
        else if (had.status === 'assigned') must(await db.from('cos_field_jobs').update(r).eq('id', had.id).eq('status', 'assigned'));
      }
    },
    techJobs: async (tech, since) => must(await db.from('cos_field_jobs').select(JOB).eq('tech_id', tech).or(`day.gte.${since},status.in.(on_site,sent_back)`).order('day').order('position').limit(80)) as JobRow[],
    ownerJobs: async since => must(await db.from('cos_field_jobs').select(JOB).or(`day.gte.${since},status.in.(on_site,review,sent_back)`).order('day', { ascending: false }).order('position').limit(200)) as JobRow[],
    job: async id => must(await db.from('cos_field_jobs').select(JOB).eq('id', id).maybeSingle()) as JobRow | null,
    setJob: async (id, patch, from) => (must(await db.from('cos_field_jobs').update(patch).eq('id', id).in('status', from).select('id')) as unknown[]).length > 0,
    steps: async ids => ids.length ? must(await db.from('cos_field_job_steps').select('job_id, key, state, at, reason, note, value, photos').in('job_id', ids).limit(4000)) as StepRow[] : [],
    putStep: async row => { must(await db.from('cos_field_job_steps').upsert(row, { onConflict: 'job_id,key' })); },
    units: async () => { const d = must(await db.rpc('cos_route_units_v1')); return Array.isArray(d) ? d as Unit[] : []; },
    itDay: async () => { const d = must(await db.rpc('cos_it_day_v1')) as ItRaw | null; if (!d || !Array.isArray(d.take_in)) throw new Error('it day'); return d; },
    day: async (tech, day) => { const d = must(await db.rpc('cos_my_day_v1', { p_tech: tech, p_day: day })) as DayRaw | null; if (!d || !Array.isArray(d.take_in) || !Array.isArray(d.returned)) throw new Error('day'); return d; },
    // Before the asks table is there the jobs still read: no asks, rather than no jobs.
    asks: async ids => { if (!ids.length) return []; const r = await db.from('cos_field_job_asks').select('id, job_id, kind, text, by_id, at, answer, answered_at').in('job_id', ids).limit(2000); return r.error ? [] : r.data as AskRow[]; },
    addAsk: async row => { must(await db.from('cos_field_job_asks').insert(row)); },
    answerAsk: async (id, answer, by, at) => (must(await db.from('cos_field_job_asks').update({ answer, answered_at: at, answered_by: by }).eq('id', id).is('answered_at', null).select('id')) as unknown[]).length > 0,
  };
}

/* Google Drive, on the Operations Manager's own Google account (the sign-in the Camera Desk keeps clips with). */
async function driveToken(): Promise<string> {
  const c = ['TECHCHECK_GOOGLE_CLIENT_ID', 'TECHCHECK_GOOGLE_CLIENT_SECRET', 'TECHCHECK_GOOGLE_REFRESH_TOKEN'].map(n => String(Deno.env.get(n) || ''));
  if (c.some(v => !v)) throw new Error('drive');
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: c[0], client_secret: c[1], refresh_token: c[2], grant_type: 'refresh_token' }), signal: AbortSignal.timeout(15000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error('drive');
  return j.access_token;
}
async function driveApi(tok: string, url: string, init: RequestInit = {}) {
  const r = await fetch(url, { ...init, headers: { Authorization: 'Bearer ' + tok, ...(init.headers || {}) }, signal: AbortSignal.timeout(40000) });
  if (!r.ok) throw new Error('drive ' + r.status);
  return r;
}
async function driveFolder(tok: string, name: string, parent: string | null, prop: Record<string, string>) {
  const q = ["mimeType='application/vnd.google-apps.folder'", 'trashed=false', ...Object.entries(prop).map(([k, v]) => `appProperties has { key='${k}' and value='${v.replace(/['\\]/g, '')}' }`), ...(parent ? [`'${parent}' in parents`] : [])];
  const found = await (await driveApi(tok, 'https://www.googleapis.com/drive/v3/files?fields=files(id)&pageSize=1&q=' + encodeURIComponent(q.join(' and ')))).json();
  if (found.files?.[0]?.id) return found.files[0].id as string;
  const made = await (await driveApi(tok, 'https://www.googleapis.com/drive/v3/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', appProperties: prop, ...(parent ? { parents: [parent] } : {}) }) })).json();
  return made.id as string;
}
function outOf(db: Db): Out {
  return {
    route: async day => {
      const { data: secret } = await db.rpc('cos_vendor_log_secret_v1');
      if (typeof secret !== 'string' || !secret) throw new Error('secret');
      const r = await fetch(READ, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-camera-cron-secret': secret }, body: JSON.stringify({ day }), signal: AbortSignal.timeout(45000) });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.ok || !Array.isArray(j.jobs)) throw new Error('route');
      return j.jobs;
    },
    save: async (folder, folderName, fileName, jpeg) => {
      const tok = await driveToken();
      const dir = folder ?? await driveFolder(tok, folderName, await driveFolder(tok, 'COS Job Photos', null, { cos: 'job-photos-root' }), { cos: 'job-photos', job: folderName.slice(0, 100) });
      const b = 'cos' + crypto.randomUUID().replace(/-/g, '');
      const body = new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: fileName, parents: [dir] })}\r\n--${b}\r\nContent-Type: image/jpeg\r\n\r\n`, jpeg, `\r\n--${b}--`]);
      const f = await (await driveApi(tok, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body })).json();
      if (typeof f.id !== 'string') throw new Error('drive');
      return { folder: dir, id: f.id };
    },
    read: async id => new Uint8Array(await (await driveApi(await driveToken(), 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?alt=media')).arrayBuffer()),
  };
}

Deno.serve(async (req: Request) => {
  const H = cors(req);
  const reply = (b: unknown, st = 200) => new Response(JSON.stringify(b), { status: st, headers: H });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: H });
  if (req.method !== 'POST') return reply({ ok: false, error: 'Use POST.' }, 405);
  if (!URL_ || !SERVICE) return reply({ ok: false, error: 'Jobs are unavailable.' }, 503);
  let b: Record<string, unknown> = {};
  try { const x = await req.json(); if (x && typeof x === 'object' && !Array.isArray(x)) b = x; } catch { /* empty body */ }
  const tok = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!tok || tok.length > 8192) return reply({ ok: false, error: 'Sign in to COS to continue.' }, 401);
  let who: Who | null = null;
  try { who = await signedIn(tok); } catch { return reply({ ok: false, error: 'Your sign-in could not be checked.' }, 503); }
  if (!who) return reply({ ok: false, error: 'This is for COS Owner, IT and Service accounts.' }, 403);
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  try { const r = await handle(storeOf(db), outOf(db), who, b); return reply(r.body, r.status); }
  catch { return reply({ ok: false, error: 'That did not save. Try again.' }, 500); }
});
