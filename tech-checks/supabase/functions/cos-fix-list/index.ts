// cos-fix-list: the COS Board Fix list's Continue (James, 3 Dec 2026: "i should be able to fix it and press
// continue somewhere and it should update and fix").
//
// Small and standalone, on Tech Check. It checks the caller's own Tech Check sign-in and profile (active Owner or
// IT; the database functions also require an approved IT account), then:
//   read     -> the mHelp "label changed" holds (Operations cos-fix-holds) and the last 7 days of Continues
//   refresh  -> public.cos_fix_refresh_v1: asks mHelp, Star4Live/VCC, Recon and the camera sweep for a reading now
//   release  -> Operations cos-fix-holds release: clears one hold for that exact current mHelp name, then logs it
//   log      -> public.cos_fix_log_v1: what a Continue found
//   trackers -> Operations cos-fix-holds trackers: the Unknown Field Snipers/CAMVs, each ready to link or with what is missing
//   link_trackers (Owner only) -> Operations cos-fix-holds link_trackers: saves the links the server still offers, then logs
//              (James, 15 Dec 2026: "there should be a button where i can push it and it fixes what the issues are")
//   unit_swaps / unit_swap_log / unit_swap_cancel -> public.cos_unit_swaps_v1 / cos_unit_swap_log_v1 / cos_unit_swap_cancel_v1:
//              swaps COS follows by itself (holiday lists) and what is still to change in mHelp (James, 1 Jan 2027: "My way
//              every time"; the mHelp API has no equipment update, so COS never writes the move to mHelp itself)
// Nothing is ever written to mHelpDesk, VCC, InHand or Reconeyez.
import {inventoryProof} from './inventoryProof.ts';
import {allowed, mayLink, readFixAsk, actorName, type Profile} from './rules.ts';

const OPS_HOLDS = 'https://tughscoxralhofrckvxy.supabase.co/functions/v1/cos-fix-holds';
const ORIGINS = new Set(['https://cypressriveroasis2023-sudo.github.io', 'https://cos-vision-integration-preview.pages.dev']);

export function createFixList(o: {getEnv: (n: string) => string | undefined; fetch?: typeof fetch}) {
  const request = o.fetch ?? fetch;
  const URL_ = o.getEnv('SUPABASE_URL') ?? '', SERVICE = o.getEnv('SUPABASE_SERVICE_ROLE_KEY') ?? '', ANON = o.getEnv('SUPABASE_ANON_KEY') ?? '';
  function headers(req: Request): Headers {
    const h = new Headers({'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
    const origin = req.headers.get('Origin');
    if (origin && ORIGINS.has(origin)) {
      h.set('Access-Control-Allow-Origin', origin); h.set('Access-Control-Allow-Headers', 'authorization, content-type');
      h.set('Access-Control-Allow-Methods', 'POST, OPTIONS'); h.set('Vary', 'Origin');
    }
    return h;
  }
  async function profileOf(token: string): Promise<Profile | null> {
    const user = await request(URL_ + '/auth/v1/user', {headers: {apikey: ANON || SERVICE, Authorization: 'Bearer ' + token}, signal: AbortSignal.timeout(10000)});
    if (!user.ok) return null;
    const u = await user.json();
    if (!u || typeof u.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(u.id)) return null;
    const rows = await request(URL_ + '/rest/v1/profiles?select=user_id,full_name,role,active,archived_at&user_id=eq.' + u.id + '&limit=1',
      {headers: {apikey: SERVICE, Authorization: 'Bearer ' + SERVICE}, signal: AbortSignal.timeout(10000)});
    if (!rows.ok) return null;
    const list = await rows.json(), p = Array.isArray(list) ? list[0] : null;
    if (!p || p.user_id !== u.id || p.archived_at) return null;
    return {id: u.id, name: typeof p.full_name === 'string' ? p.full_name : '', role: String(p.role || ''), active: p.active === true};
  }
  /** A database refusal (an approved-account check, a stale name) is a sentence for the person; anything else is not. */
  async function rpc(name: string, args: unknown) {
    const r = await request(URL_ + '/rest/v1/rpc/' + name, {method: 'POST', headers: {apikey: SERVICE, Authorization: 'Bearer ' + SERVICE, 'Content-Type': 'application/json'},
      body: JSON.stringify(args), signal: AbortSignal.timeout(15000)});
    const v = await r.json().catch(() => null);
    if (!r.ok) throw Object.assign(new Error(typeof v?.message === 'string' && v.message.length < 300 ? v.message : 'rpc'), {status: v?.code === '42501' ? 403 : v?.code === '22023' ? 400 : v?.code === '23505' ? 409 : 503});
    return v;
  }
  async function holds(body: unknown) {
    const secret = await rpc('cos_vendor_log_secret_v1', {});
    if (typeof secret !== 'string' || !secret) throw Object.assign(new Error('rpc'), {status: 503});
    const r = await request(OPS_HOLDS, {method: 'POST', redirect: 'error', headers: {'Content-Type': 'application/json', 'x-camera-cron-secret': secret},
      body: JSON.stringify(body), signal: AbortSignal.timeout(25000)});
    const v = await r.json().catch(() => null);
    if (!r.ok) throw Object.assign(new Error(typeof v?.error === 'string' ? v.error : 'mHelp holds are unavailable right now.'), {status: r.status === 409 ? 409 : 503});
    return v;
  }
  return async (req: Request): Promise<Response> => {
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status, headers: headers(req)});
    if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers: headers(req)});
    if (req.method !== 'POST') return reply({error: 'Use POST.'}, 405);
    if (!URL_ || !SERVICE) return reply({error: 'The Fix list is unavailable.'}, 503);
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (!token || token.length > 8192) return reply({error: 'Sign in to COS to continue.'}, 401);
    let body: unknown; try { body = await req.json(); } catch { return reply({error: 'The request could not be read.'}, 400); }
    const ask = readFixAsk(body);
    if (!ask) return reply({error: 'The request could not be read.'}, 400);
    let profile: Profile | null = null;
    try { profile = await profileOf(token); } catch { return reply({error: 'Your sign-in could not be checked.'}, 503); }
    if (!allowed(profile)) return reply({error: 'The Fix list is for COS Owner and IT accounts.'}, 403);
    const p = profile!, name = actorName(p);
    try {
      if (ask.action === 'read') {
        const recent = await rpc('cos_fix_recent_v1', {p_actor: p.id});
        // The holds come from another project; the list still opens without them, and says so.
        let mhelpHolds: unknown = null, holdsError = '';
        try { mhelpHolds = (await holds({action: 'list'}))?.items ?? null; } catch (e) { holdsError = (e as Error).message; }
        return reply({contract: 'COS_FIX_LIST_V1', recent, mhelpHolds, holdsError: holdsError || undefined});
      }
      if (ask.action === 'inventory') {
        // Same approved-actor check as the other Fix list operations. Never trust client IDs, URLs or counts.
        await rpc('cos_fix_recent_v1', {p_actor: p.id});
        const secret = await rpc('cos_vendor_log_secret_v1', {});
        if (typeof secret !== 'string' || !secret) return reply({error: 'Inventory access is unavailable.'}, 503);
        const read = async (action: 'run' | 'list' | 'status') => {
          const path = action === 'list' ? 'cos-mhelp-field-list' : 'cos-mhelp-inventory-sync';
          const r = await request('https://tughscoxralhofrckvxy.supabase.co/functions/v1/' + path, {
            method: 'POST', redirect: 'error', headers: {'Content-Type':'application/json', 'x-camera-cron-secret':secret},
            body: JSON.stringify({action}), signal: AbortSignal.timeout(action === 'run' ? 125000 : 12000),
          });
          if (!r.ok) throw Error('mHelp could not confirm the inventory. Try again later.');
          return await r.json();
        };
        try {
          const started = Date.now();
          const run = await read('run');
          if (run?.state === 'deferred' || run?.state === 'paused') {
            const error = run.reason === 'inventory_read_in_progress' ? 'Another inventory check is running. Try again in a minute.'
              : run.reason === 'source_rate_limited' ? 'mHelp is limiting requests. Try again later.' : 'The mHelp inventory check is paused.';
            return reply({error}, 409);
          }
          if (run?.state !== 'current' || run.sourceActivated !== true || !/^[a-f0-9]{64}$/.test(run.sourceSha256))
            return reply({error: 'mHelp did not accept a complete inventory.'}, 409);
          const [list, status] = await Promise.all([read('list'), read('status')]);
          const at = Date.parse(status?.lastSuccessAt);
          if (status?.enabled !== true || status.errorCode || !Number.isFinite(at) || at < started || at > Date.now()+5000 ||
              status.sourceSha256 !== run.sourceSha256 || list?.sourceSha256 !== run.sourceSha256 ||
              list.contract !== 'cos-mhelp-field-list-v1' || list.portalId !== '224643' || list.complete !== true)
            return reply({error: 'The inventory changed during verification. Check again.'}, 409);
          const proof = await inventoryProof(list.records, 'source');
          if (proof.total !== list.recordCount || proof.total !== run.summary?.total ||
              proof.field !== run.summary.field || proof.shop !== run.summary.shop)
            return reply({error: 'The mHelp totals disagree. Check again.'}, 409);
          return reply({contract:'COS_INVENTORY_CHECK_V1', sourceSha256:run.sourceSha256, checkedAt:status.lastSuccessAt, ...proof});
        } catch {
          return reply({error:'The complete mHelp list could not be verified. Try again later.'}, 503);
        }
      }
      if (ask.action === 'refresh') return reply(await rpc('cos_fix_refresh_v1', {p_actor: p.id}));
      if (ask.action === 'release') {
        await rpc('cos_fix_recent_v1', {p_actor: p.id}); // approved account first, before anything is written
        const done = await holds({action: 'release', productId: ask.productId, unitNumber: ask.unitNumber, by: name});
        await rpc('cos_fix_log_v1', {p_actor: p.id, p_actor_name: name, p_kind: 'mhelp_hold', p_key: 'hold:' + ask.productId, p_unit: ask.unitNumber,
          p_result: 'released', p_detail: {productId: ask.productId, already: done?.already === true}}).catch(() => null);
        return reply(done);
      }
      if (ask.action === 'trackers') {
        await rpc('cos_fix_recent_v1', {p_actor: p.id});
        return reply(await holds({action: 'trackers'}));
      }
      if (ask.action === 'link_trackers') {
        if (!mayLink(p)) return reply({error: 'Only the COS Owner can confirm tracker links.'}, 403);
        await rpc('cos_fix_recent_v1', {p_actor: p.id}); // approved account first, before anything is written
        const done = await holds({action: 'link_trackers', links: ask.links, by: name});
        const saved = Array.isArray(done?.savedProductIds) ? done.savedProductIds.filter((x: unknown) => typeof x === 'string').slice(0, 200) : [];
        await rpc('cos_fix_log_v1', {p_actor: p.id, p_actor_name: name, p_kind: 'tracker_link', p_key: 'trackers:' + new Date().toISOString().slice(0, 16),
          p_unit: saved.length + ' linked', p_result: saved.length ? 'applied' : 'not_fixed',
          p_detail: {saved: saved.length, asked: ask.links.length, productIds: saved.slice(0, 60)}}).catch(() => null);
        return reply(done);
      }
      if (ask.action === 'unit_swaps') {
        await rpc('cos_fix_recent_v1', {p_actor: p.id});
        return reply({contract: 'COS_UNIT_SWAPS_V1', swaps: await rpc('cos_unit_swaps_v1', {p_days: 30})});
      }
      if (ask.action === 'unit_swap_log') {
        await rpc('cos_fix_recent_v1', {p_actor: p.id}); // approved account first, before anything is written
        const row = await rpc('cos_unit_swap_log_v1', {p_old: ask.old, p_new: ask.new, p_by: name, p_note: ask.note || null});
        await rpc('cos_fix_log_v1', {p_actor: p.id, p_actor_name: name, p_kind: 'unit_swap', p_key: 'swap:' + String(row?.id ?? ''),
          p_unit: String(row?.new_unit ?? ask.new).slice(0, 120), p_result: 'applied',
          p_detail: {old: row?.old_unit ?? ask.old, new: row?.new_unit ?? ask.new}}).catch(() => null);
        return reply({contract: 'COS_UNIT_SWAP_LOGGED_V1', swap: row});
      }
      if (ask.action === 'unit_swap_cancel') {
        await rpc('cos_fix_recent_v1', {p_actor: p.id});
        return reply({contract: 'COS_UNIT_SWAP_CANCELLED_V1', swap: await rpc('cos_unit_swap_cancel_v1', {p_id: ask.id, p_by: name})});
      }
      return reply(await rpc('cos_fix_log_v1', {p_actor: p.id, p_actor_name: name, p_kind: ask.kind, p_key: ask.key, p_unit: ask.unit,
        p_result: ask.result, p_detail: ask.detail}));
    } catch (e) {
      const status = (e as {status?: number}).status ?? 503, msg = (e as Error).message;
      return reply({error: msg && msg !== 'rpc' ? msg : 'The Fix list is unavailable right now.'}, status);
    }
  };
}
