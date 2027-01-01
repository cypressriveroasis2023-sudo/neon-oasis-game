// cos-route-read (Operations): one Central day's mHelp appointments for the morning route texts (James Martin, 1 Jan 2027).
// Read-only at mHelpDesk (GET only, through the shared token store and request allowance) and it saves nothing.
// Camera cron secret only. It reuses cos-mhelp-schedule's own projection, so gate codes, phone numbers and emails are
// already cut; it adds `hold`, because the saved wall schedule drops the word HOLD from an appointment's subject.
import {nativeMhelpTokens} from '../cos-operations-pages/mhelpTokenRuntime.ts';
import {centralDay, MAX_JOBS, plain, projectJob} from '../cos-mhelp-schedule/index.ts';
import {projectStatusLabels} from '../cos-mhelp-ticket-census/project.ts';
import {isCheck, isHold} from './hold.ts';
import {addressOf, notesOf} from './detail.ts';

const NATIVE = 'https://tughscoxralhofrckvxy.supabase.co';
const AUTH = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/camera-mhelp-readiness';
const API = 'https://connect.mhelpdesk.com/api/v1.0';
type Row = Record<string, unknown>;
const row = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v);
const env = (n: string) => Deno.env.get(n);
const reply = (b: Row, s = 200) => new Response(JSON.stringify(b), {status: s, headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store'}});
const tokens = nativeMhelpTokens(env);

async function get(path: string, query: Record<string, string> = {}): Promise<unknown> {
  const url = new URL(API + path); for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  const r = await tokens.fetch(url.href, {method: 'GET', headers: {Authorization: 'Bearer saved', Accept: 'application/json'}, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(25000)});
  if (!r.ok) { await r.body?.cancel().catch(() => {}); throw Error('mhelp ' + r.status); }
  return r.json();
}
async function names(): Promise<{team: Record<string, string>; customer: Record<string, string>}> {
  const key = env('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const r = await fetch(NATIVE + '/rest/v1/rpc/cos_mhelp_schedule_names', {method: 'POST', headers: {apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json'}, body: '{}', signal: AbortSignal.timeout(15000)});
  const n = r.ok ? await r.json() : null;
  if (!row(n) || !row(n.team) || !row(n.customer)) throw Error('names');
  return {team: n.team as Record<string, string>, customer: n.customer as Record<string, string>};
}

Deno.serve(async req => {
  if (req.method !== 'POST') return reply({error: 'Use POST.'}, 405);
  const secret = req.headers.get('x-camera-cron-secret');
  if (!secret || secret.length > 4096 || /\s/.test(secret)) return reply({error: 'Forbidden'}, 403);
  try {
    const a = await fetch(AUTH, {method: 'POST', headers: {'Content-Type': 'application/json', 'x-camera-cron-secret': secret}, body: '{"action":"authenticate"}', redirect: 'error', signal: AbortSignal.timeout(10000)});
    const proof = a.status === 200 ? await a.json() : null;
    if (proof?.authenticated !== true) throw Error('no');
  } catch { return reply({error: 'Forbidden'}, 403); }
  const body = await req.json().catch(() => null);
  const day = row(body) ? body.day : null;
  const noon = typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(day + 'T18:00:00Z') : NaN;
  if (!Number.isFinite(noon) || Math.abs(noon - Date.now()) > 9 * 86400000) return reply({error: 'Invalid day'}, 400);
  const bounds = centralDay(new Date(noon));
  try {
    const config = await tokens.getPartnerConfig(), portal = String(config.portalId ?? '');
    if (!/^[1-9][0-9]{0,14}$/.test(portal)) throw Error('portal');
    const prefix = '/portal/' + portal, saved = await names();
    const list = await get(prefix + '/Appointments', {startDateUtc: bounds.startUtc, endDateUtc: bounds.endUtc, pageSize: '500', sort: 'StartUtc'});
    const rows = Array.isArray(list) ? list : row(list) ? ['results', 'Results', 'data', 'Data'].map(k => list[k]).find(Array.isArray) : null;
    if (!Array.isArray(rows)) throw Error('shape');
    if (row(list) && Number(list.totalRows) > rows.length) throw Error('incomplete');
    const live = rows.filter(row).filter(a => a.isDeleted !== true && a.isHidden !== true);
    if (live.length > MAX_JOBS) throw Error('too many');
    const tickets = new Map<string, Row>(), jobs: Row[] = [];
    let statuses: ReadonlyMap<string, string> = new Map();
    for (const a of live) {
      const tid = a.ticketId ? String(a.ticketId) : '';
      if (tid && !tickets.has(tid)) { const t = await get(prefix + '/Tickets/' + tid); if (!row(t) || String(t.ticketId) !== tid || String(t.portalId) !== portal) throw Error('ticket'); tickets.set(tid, t); }
      const team = a.teamId ? String(a.teamId) : '';
      if (team && !saved.team[team]) { const t = await get(prefix + '/teams/' + team); if (row(t)) saved.team[team] = plain(t.name, 200); }
    }
    if (tickets.size) statuses = new Map(projectStatusLabels(await get(prefix + '/ticketstatus')).map((r: {statusId: string; label: string}) => [r.statusId, r.label]));
    for (const a of live) {
      const t = tickets.get(String(a.ticketId ?? '')) ?? null, job = projectJob(a, t, saved, statuses);
      if (job) jobs.push({...job, hold: isHold(plain(a.subject, 400), plain(t?.subject, 400), plain(t?.summary, 4000)), check: isCheck(plain(a.subject, 400), plain(t?.subject, 400)),
        address: addressOf(plain(t?.summary, 6000), plain(a.description, 6000), plain(t?.subject, 400), plain(a.subject, 400)), ...notesOf(plain(t?.subject, 400), plain(t?.summary, 6000), plain(a.subject, 400), plain(a.description, 6000)),
        ...(row(body) && body.keys === true ? {keys: Object.keys(t ?? {}).filter(k => t![k] !== null && t![k] !== '')} : {})});
    }
    jobs.sort((x, y) => String(x.start).localeCompare(String(y.start)));
    return reply({ok: true, day: bounds.day, jobs});
  } catch (e) { console.error('route read', e instanceof Error ? e.message.slice(0, 60) : 'failed'); return reply({ok: false, error: 'mhelp_unreadable'}, 502); }
});
