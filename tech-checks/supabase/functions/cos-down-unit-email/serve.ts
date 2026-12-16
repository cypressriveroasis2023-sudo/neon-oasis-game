// Entry for cos-down-unit-email on Tech Check (goqrnolcvqnirjmzaeyk). verify_jwt off; the cron secret is checked here.
// The mHelp roster, contact cards and tickets live on Operations: read through cos-down-unit-roster with the same secret.
import {createDownEmailHandler, gmailSender, summaryMail} from './index.ts';
import {runOnce, type Roster, type TcUnit} from './run.ts';
import {unitKeyOf} from './rules.ts';

const TECH_CHECK = 'https://goqrnolcvqnirjmzaeyk.supabase.co';
const ROSTER = 'https://tughscoxralhofrckvxy.supabase.co/functions/v1/cos-down-unit-roster';
const env = (n: string) => Deno.env.get(n);
const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

async function rpc(name: string, body: Record<string, unknown> = {}): Promise<any> {
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  if (env('SUPABASE_URL') !== TECH_CHECK || !key) throw new Error('store_unavailable');
  const r = await fetch(TECH_CHECK + '/rest/v1/rpc/' + name, {method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20000),
    headers: {apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  if (!r.ok) { await r.body?.cancel().catch(() => {}); throw new Error('store_unavailable_' + name); }
  // A function that returns nothing answers 204 with an empty body: that is success, not an error.
  const text = await r.text();
  return text ? JSON.parse(text) : null;
}

/** TCP connect only. Nothing is sent to the device; the connection is closed at once. */
async function probe(host: string, port: number): Promise<{ok: boolean; error?: string}> {
  if (!IPV4.test(host)) return {ok: false, error: 'error'};
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const conn = await Promise.race([Deno.connect({hostname: host, port, signal: controller.signal} as Deno.ConnectOptions),
      new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('timeout')); }, 6000); })]);
    try { conn.close(); } catch { /* closed */ }
    return {ok: true};
  } catch (e) {
    const m = String((e as Error)?.message || e).toLowerCase();
    return {ok: false, error: m.includes('refused') ? 'refused' : m.includes('timeout') || m.includes('abort') || m.includes('timed out') ? 'timeout'
      : m.includes('unreachable') || m.includes('no route') ? 'unreachable' : 'error'};
  } finally { if (timer) clearTimeout(timer); }
}

Deno.serve(createDownEmailHandler({
  verify: async secret => (await rpc('verify_camera_health_cron_secret', {candidate: secret})) === true,
  run: cronSecret => runOnce({
    now: () => new Date(),
    load: () => rpc('cos_down_email_load_v1'),
    techcheck: async () => ((await rpc('cos_down_email_techcheck_v1')) as Array<Omit<TcUnit, 'key'>> || []).flatMap(t => { const key = unitKeyOf(t.name); return key ? [{...t, key}] : []; }),
    roster: async want => {
      const r = await fetch(ROSTER, {method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20000),
        headers: {'Content-Type': 'application/json', 'x-camera-cron-secret': cronSecret}, body: JSON.stringify({action: 'roster', want})});
      if (!r.ok) { await r.body?.cancel().catch(() => {}); throw new Error('roster_unavailable_' + r.status); }
      return (await r.json()) as Roster;
    },
    probe,
    claim: async (outageId, kind, mode, mail, intended) => (await rpc('cos_down_email_claim_v1', {p_outage: outageId, p_kind: kind, p_mode: mode,
      p_mail: {to: intended.to, cc: intended.cc, bcc: intended.bcc, delivered_to: mail.to, subject: mail.subject}})) === true,
    finish: async (outageId, kind, state, gmailId, error) => { await rpc('cos_down_email_finish_v1', {p_outage: outageId, p_kind: kind, p_state: state, p_gmail: gmailId, p_error: error}); },
    send: gmailSender(env),
    save: async p => { await rpc('cos_down_email_save_v1', {p}); },
  }),
  summary: async () => {
    const s = await rpc('cos_down_email_summary_v1', {p_days: 7});
    if (s.mode === 'off' || s.mode === 'it_first') return {sent: 0};
    const id = await gmailSender(env)(summaryMail(s, s.mode === 'live' ? 'live' : 'dry_run'), 'summary-' + new Date().toISOString().slice(0, 10));
    return {sent: id};
  },
}));
