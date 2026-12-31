// cos-tech-text: the Owner or IT texts one or more techs from COS (James Martin, 30 Dec 2026: "He needs to get texted when
// ever we need to do it and we need to be able to text the techs also so they are getting what we need").
// Recipients are IT/Service and, for an eligible Owner sender, other eligible enrolled Owners. Send requests name
// account IDs only; explicit Owner enrollment is a separate caller-authorized registry action. Sent from the office line (secret DIALPAD_API_KEY, line COS_TEXT_FROM or the main number).
// COS keeps who, to whom, when, last four and length; never the words. verify_jwt off: the caller's own sign-in is checked.
import {TECH_TEXT_MAX as MAX, inspectTechText, senderFirstName, textOut} from './smsPolicy.ts';
export {textOut, MAX};
const URL_ = Deno.env.get('SUPABASE_URL') ?? '', SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const OFFICE = '+12815177600';
const ORIGIN = 'https://cypressriveroasis2023-sudo.github.io';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PHONE = /^\+1[2-9]\d{2}[2-9]\d{6}$/;
/** What the screen sent, checked. */
export function readAsk(v: unknown): {action: 'people'} | {action:'enroll_owner'; to:string; phone:string} | {action: 'send'; to: string[]; text: string} | null {
  const a = v as {action?: unknown; to?: unknown; text?: unknown; phone?: unknown};
  if (a?.action === 'people') return {action: 'people'};
  if (a?.action === 'enroll_owner') {
    if (Object.keys(a).length !== 3 || typeof a.to !== 'string' || !UUID.test(a.to) ||
        typeof a.phone !== 'string' || !PHONE.test(a.phone)) return null;
    return {action:'enroll_owner',to:a.to,phone:a.phone};
  }
  if (a?.action !== 'send' || !Array.isArray(a.to) || typeof a.text !== 'string') return null;
  const to = [...new Set(a.to.filter((x): x is string => typeof x === 'string' && UUID.test(x)).map(x=>x.toLowerCase()))];
  const text = a.text.trim();
  if (!to.length || to.length !== a.to.length || to.length > 10 || !text || text.length > MAX) return null;
  return {action: 'send', to, text};
}

const fromLine = () => {
  const d = (Deno.env.get('COS_TEXT_FROM') ?? '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(d) ? '+1' + d : OFFICE;
};
async function rpc(name: string, args: Record<string, unknown>) {
  const r = await fetch(URL_ + '/rest/v1/rpc/' + name, {method: 'POST', signal: AbortSignal.timeout(15000),
    headers: {apikey: SERVICE, Authorization: 'Bearer ' + SERVICE, 'Content-Type': 'application/json'}, body: JSON.stringify(args)});
  if (!r.ok) throw Error('db ' + r.status);
  return r.json();
}
async function who(token: string): Promise<string | null> {
  const r = await fetch(URL_ + '/auth/v1/user', {headers: {apikey: ANON || SERVICE, Authorization: 'Bearer ' + token}, signal: AbortSignal.timeout(10000)});
  if (!r.ok) return null;
  const j = await r.json().catch(() => null);
  return typeof j?.id === 'string' && UUID.test(j.id) ? j.id : null;
}

export async function handleTechTextRequest(req: Request): Promise<Response> {
  const headers = new Headers({'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
  if (req.headers.get('Origin') === ORIGIN) {
    headers.set('Access-Control-Allow-Origin', ORIGIN); headers.set('Access-Control-Allow-Headers', 'authorization, content-type');
    headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS'); headers.set('Vary', 'Origin');
  }
  const reply = (b: unknown, s = 200) => new Response(JSON.stringify(b), {status: s, headers});
  if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers});
  if (req.method !== 'POST') return reply({error: 'Use POST.'}, 405);
  if (!URL_ || !SERVICE) return reply({error: 'Texting is not set up.'}, 503);
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!token || token.length > 8192) return reply({error: 'Sign in to COS.'}, 401);
  try {
    const actor = await who(token);
    if (!actor) return reply({error: 'Sign in to COS.'}, 401);
    const ask = readAsk(await req.json().catch(() => null));
    if (!ask) return reply({error: 'Pick at least one tech and type a message (up to ' + MAX + ' characters).'}, 400);
    const people = await rpc('cos_tech_text_people_v1', {p_actor: actor});
    if (!people) return reply({error: 'Texting techs is for the Owner and IT.'}, 403);
    if (ask.action === 'people') return reply({ok: true, ...people});
    if (ask.action === 'enroll_owner') {
      if (people.ownerText !== true || !Array.isArray(people.ownersNeedingPhone) ||
          !people.ownersNeedingPhone.some((p: {id: string}) => p.id === ask.to))
        return reply({error:'Select another active Owner with no number on file.'}, 403);
      if (!ANON) return reply({error:'Owner phone enrollment is not set up.'}, 503);
      // Caller JWT, never service-role authorization for enrollment. The RPC rechecks actor,
      // target, existing registration and number before its one-time audited insert.
      const r = await fetch(URL_ + '/rest/v1/rpc/cos_tech_text_enroll_owner_v1', {method:'POST', signal:AbortSignal.timeout(15000),
        headers:{apikey:ANON,Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:JSON.stringify({p_user:ask.to,p_phone:ask.phone})});
      const j = await r.json().catch(()=>null);
      if (!r.ok || j?.saved !== true || j.last4 !== ask.phone.slice(-4))
        return reply({error:'Phone not confirmed saved. Check the current Owner contact list before retrying.'}, 409);
      return reply({ok:true,saved:true,last4:j.last4});
    }

    const budget = inspectTechText(ask.text, senderFirstName(String(people.me ?? '')));
    if (!budget.ok) return reply({error: budget.reason}, 400);
    const key = (Deno.env.get('DIALPAD_API_KEY') ?? '').trim();
    if (!key) return reply({error: 'The office line is not set up for texts.'}, 503);
    const results: Array<{name: string; sent: boolean; why?: string}> = [];
    for (const to of ask.to) {
      const c = await rpc('cos_tech_text_claim_v1', {p_actor: actor, p_to: to, p_chars: ask.text.length});
      if (c?.ok !== true || !PHONE.test(String(c.phone))) {
        const why = c?.why === 'too_many' ? 'Too many texts this hour. Try again later.' : c?.why === 'no_phone' ? 'No phone on file.' : c?.why === 'length' ? 'The office texting limit has not been updated yet. Shorten the message.' : 'Not sent.';
        const name = (people.people || []).find((p: {id: string}) => p.id === to)?.name || 'Tech';
        results.push({name, sent: false, why});
        if (c?.why === 'too_many') break;
        continue;
      }
      // The claim returns the authoritative sender name. Check again in case the profile
      // changed after reading the people list. Never send an oversized message.
      const actual = inspectTechText(ask.text, String(c.from ?? ''));
      if (!actual.ok) {
        await rpc('cos_tech_text_finish_v1', {p_id: c.id, p_status: 'refused_length'}).catch(() => null);
        results.push({name: String(c.name), sent: false, why: actual.reason});
        continue;
      }
      let status = 'unknown';
      try {
        const r = await fetch('https://dialpad.com/api/v2/sms', {method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
          headers: {Authorization: 'Bearer ' + key, Accept: 'application/json', 'Content-Type': 'application/json'},
          body: JSON.stringify({from_number: fromLine(), to_numbers: [c.phone], text: actual.message})});
        await r.body?.cancel();
        status = r.ok ? 'sent' : 'refused_' + r.status;
      } catch { status = 'unknown'; } // a timeout may still have gone out; never sent again by itself
      await rpc('cos_tech_text_finish_v1', {p_id: c.id, p_status: status}).catch(() => null);
      results.push({name: String(c.name), sent: status === 'sent', why: status === 'sent' ? undefined : status === 'unknown' ? 'No answer from the phone company. It may have gone; check before sending again.' : 'The phone company refused it.'});
    }
    return reply({ok: results.some(r => r.sent), results});
  } catch {
    return reply({error: 'Texting is not working right now. Try again.'}, 502);
  }
}

if (import.meta.main) Deno.serve(handleTechTextRequest);
