// COS unit card: vendor emails (SIM cancellations, Eyeforce account changes).
// POST {action:'preview'|'send', kind, values, request_id}. The Owner sends anything; approved IT may send the
// Eyeforce account add and unit swap (James, 25 Nov), which go with Eyeforce's own form filled in and attached.
// account / account_set: the unit's saved Eyeforce account number. open / close: the Manager tab's "Waiting on vendor".
// preview: checks the blanks and returns the exact email. send: sends it once from the signed-in user's verified Gmail
// with IT@ in CC, records it, and adds a row to the deactivation sheet when the kind is logged there.
import {TEMPLATES, DEFAULTS, check, render, sheetRow, rawEmail, type Kind} from './templates.ts';
import {buildCif, cifFileName, hidePasswords} from './cif.ts';
import {CIF_TEMPLATE_B64} from './cif_template.ts';

import {googleMailbox, mailbox, webClient, NO_MAILBOX} from './mailbox.ts';
// The cancellation sheet is written by the Operations function as the COS service account (James's own sign-in cannot).
const OPS_LOG = 'https://tughscoxralhofrckvxy.supabase.co/functions/v1/cos-deactivation-log';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const fromB64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

const ORIGINS = new Set(['https://cypressriveroasis2023-sudo.github.io']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createVendorHandler({admin, userClient, env, fetch: request = fetch, today = () => new Date()}: any) {
  const call = async (name: string, args: any) => { const {data, error} = await admin.rpc(name, args); if (error) throw new Error('COS could not record the request.'); return data; };
  async function sheetLog(body: unknown): Promise<any> {
    const secret = await call('cos_vendor_log_secret_v1', {});
    if (typeof secret !== 'string' || !secret) throw new Error('no secret');
    const r = await request(OPS_LOG, {method: 'POST', headers: {'Content-Type': 'application/json', 'x-camera-cron-secret': secret}, body: JSON.stringify(body), signal: AbortSignal.timeout(30000)});
    const v = await r.json().catch(() => ({}));
    return {...v, http: r.status};
  }
  return async (req: Request) => {
    const origin = req.headers.get('origin');
    const cors: Record<string, string> = {'Content-Type': 'application/json', 'Vary': 'Origin', 'Cache-Control': 'no-store'};
    if (origin && ORIGINS.has(origin)) Object.assign(cors, {'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS'});
    const reply = (body: any, status = 200) => new Response(JSON.stringify(body), {status, headers: cors});
    if (origin && !ORIGINS.has(origin)) return reply({error: 'Origin not allowed.'}, 403);
    if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers: cors});
    if (req.method !== 'POST') return reply({error: 'POST required.'}, 405);
    // The Owner, or approved IT for the kinds marked 'fleet'.
    const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
    if (!token) return reply({error: 'Sign in required.'}, 401);
    const {data: user, error: userError} = await userClient.auth.getUser(token);
    if (userError || !user?.user?.id) return reply({error: 'Sign in required.'}, 401);
    const actor = await call('cos_vendor_actor_v1', {p_user: user.user.id});
    if (!actor?.owner && !actor?.fleet) return reply({error: 'Only the owner or approved IT can send vendor emails.'}, 403);
    const may = (k: Kind) => !!TEMPLATES[k] && (actor.owner || TEMPLATES[k].who === 'fleet');
    const sender = mailbox(user.user.id, actor);
    let body: any; try { body = await req.json(); } catch { return reply({error: 'Invalid request.'}, 400); }
    const action = body?.action;
    if (action === 'templates') return reply({owner: !!actor.owner, email: sender?.email || null,
      templates: Object.fromEntries(Object.entries(TEMPLATES).filter(([k]) => may(k as Kind)).map(([k, t]) => [k, {...t, defaults: DEFAULTS[k as Kind] || {}}]))});
    // The unit's cameras from COS, to start the form's camera tab. Read-only.
    if (action === 'cameras') return reply({cameras: await call('cos_vendor_unit_cameras_v1', {p_unit: String(body.unit || '').slice(0, 120)})});
    // Never open somebody else's Gmail to check a connection.
    if (action === 'check') {
      if (!sender) return reply({account_ok: false, error: NO_MAILBOX});
      const info = {email: sender.email, google_required: !sender.james, google_client: sender.james ? null : webClient(env)};
      try {
        if (sender.james || body.google_code) await googleMailbox(sender, body.google_code, origin, env, request);
        else if (!webClient(env)) throw new Error('COS needs a Google mail connection.');
        const sheet = actor.owner ? await sheetLog({action: 'check'}).catch(() => ({})) : {sheet_opens: true, tab_found: true};
        return reply({...info, account_ok: true, verified: sender.james || !!body.google_code, can_send: true,
          can_edit_sheets: sheet.sheet_opens === true && sheet.tab_found === true, sheet_opens: sheet.sheet_opens === true});
      } catch (e) { return reply({...info, account_ok: false, error: (e as Error).message}); }
    }
    if (action === 'recent') return reply({recent: await call('cos_vendor_recent_v1', {p_unit: String(body.unit || '').slice(0, 120)})});
    // The unit's Eyeforce account number (EYE...), saved once so Remove account and Swap unit fill it in.
    const eyeOf = (v: unknown) => String(v ?? '').toUpperCase().replace(/\s/g, '').slice(0, 20);
    const details = (unit: string) => call('cos_vendor_details_v1', {p_unit: unit.slice(0, 120), p_product: String(body.product || '').trim().slice(0, 80) || null});
    if (action === 'account') return reply({account: await details(String(body.unit || ''))});
    if (action === 'account_set') {
      const unit = String(body.unit || '').trim().slice(0, 120), eye = eyeOf(body.eye);
      if (unit.replace(/[^A-Za-z0-9]/g, '').length < 2) return reply({error: 'Name the unit.'}, 400);
      if (eye && !/^EYE\d{3,8}$/.test(eye)) return reply({ok: false, error: 'Enter EYE followed by 3 to 8 digits.'});
      const before = await details(unit);
      if (body.product && String(before.product || '') !== body.product) return reply({error: 'Reopen the current unit card to verify the product.'}, 409);
      await call('cos_vendor_account_set_v1', {p_unit: unit, p_eye: eye, p_actor: user.user.id, p_how: 'hand'});
      const account = await details(unit);
      if ((account.eye || '') !== eye) return reply({ok: false, error: account.issue || 'Confirm the current field assignment before saving this number.'});
      return reply({ok: true, account});
    }
    // Waiting on vendor (Manager tab): every email still open, and marking one done. Owner only.
    if (action === 'open' || action === 'close') {
      if (!actor.owner) return reply({error: 'Only the owner can see this list.'}, 403);
      if (action === 'open') return reply(await call('cos_vendor_open_v1', {}));
      const eye = eyeOf(body.eye);
      if (typeof body.id !== 'string' || !UUID.test(body.id)) return reply({error: 'Request ID required.'}, 400);
      if (eye && !/^EYE\d{3,8}$/.test(eye)) return reply({ok: false, error: 'Enter EYE followed by 3 to 8 digits.'});
      const done = await call('cos_vendor_close_v1', {p_id: body.id, p_actor: user.user.id, p_note: String(body.note || '').slice(0, 300) || null, p_eye: eye || null});
      if (done?.ok === false) return reply(done);
      return reply({ok: true, done, ...(await call('cos_vendor_open_v1', {}))});
    }
    const kind = body?.kind as Kind;
    if (!Object.hasOwn(TEMPLATES, kind)) return reply({error: 'Unknown request.'}, 400);
    if (!may(kind)) return reply({error: 'Only the owner can send this one.'}, 403);
    const {values, missing} = check(kind, body.values || {});
    if (missing.length) return reply({ok: false, missing});
    if (!sender) return reply({error: NO_MAILBOX}, 409);
    if (!sender.james && !webClient(env)) return reply({error: 'COS needs a Google mail connection.'}, 409);
    const mail = render(kind, values, sender);
    // Bind the review to the live COS identity, site, account, and exact form.
    // A changed tab, placement or sign-in must go back through preview.
    const current = await details(values.unit);
    if (body.product && String(current.product || '') !== body.product) return reply({error: 'The product changed. Reopen this unit.'}, 409);
    if (values.eye && current.issue && current.manual_only !== true) return reply({error: current.issue}, 409);
    if (values.eye && current.eye && current.eye !== values.eye) return reply({error: 'The Eyeforce number differs from the current account. Check the unit before continuing.'}, 409);
    let target;
    if (kind === 'monitor_swap') {
      target = await call('cos_vendor_details_v1', {p_unit: values.new_unit, p_product: null});
      if (target.issue && target.manual_only !== true) return reply({error: target.issue}, 409);
      if (target.product && current.product === target.product) return reply({error: 'Choose a different replacement unit.'}, 409);
      if ((target.eye && target.eye !== values.eye) || (target.address && current.address &&
          (target.address !== current.address || target.customer !== current.customer)))
        return reply({error: 'The replacement unit is assigned to a different account or site.'}, 409);
    }
    const snapshot = (d: any) => d && [d.product, d.customer, d.address, d.eye, d.shared, d.issue];
    const review = JSON.stringify([user.user.id, sender.email, kind, values, mail, snapshot(current), snapshot(target)]);
    const fingerprint = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(review))), b => b.toString(16).padStart(2, '0')).join('');
    if (action === 'preview') return reply({ok: true, mail, fingerprint, google_client: sender.james ? null : webClient(env),
      form: TEMPLATES[kind].form ? cifFileName(kind as 'monitor_add' | 'monitor_swap', values) : null});
    // The filled form exactly as it will be attached, to open before sending. Sends nothing.
    if (action === 'form' && TEMPLATES[kind].form) {
      const bytes = await buildCif(fromB64(CIF_TEMPLATE_B64), kind as 'monitor_add' | 'monitor_swap', values);
      let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return reply({ok: true, name: cifFileName(kind as 'monitor_add' | 'monitor_swap', values), b64: btoa(bin)});
    }
    if (action !== 'send') return reply({error: 'Unknown action.'}, 400);
    if (typeof body.request_id !== 'string' || !UUID.test(body.request_id)) return reply({error: 'Request ID required.'}, 400);
    if (body.fingerprint !== fingerprint) return reply({error: 'The sign-in, site or form changed. Preview again before sending.'}, 409);
    if (!sender.james && (!origin || !body.google_code)) return reply({error: 'Authorize your company Gmail to send this email.'}, 409);
    // One send per request id. A retry after a lost answer returns what happened.
    // Camera passwords go to Eyeforce in the attached form only; COS keeps '(given)' in their place.
    const claim = await call('cos_vendor_claim_v1', {p_id: body.request_id, p_kind: kind, p_unit: values.unit, p_values: hidePasswords(values), p_mail: mail, p_actor: user.user.id});
    if (claim.state !== 'new') return reply({ok: claim.state === 'sent', state: claim.state, sent_at: claim.sent_at, sheet: claim.sheet, error: claim.error || undefined});
    let auth: Record<string, string>;
    try { auth = await googleMailbox(sender, body.google_code, origin, env, request); }
    catch (e) { await call('cos_vendor_finish_v1', {p_id: body.request_id, p_state: 'failed', p_gmail: null, p_sheet: 'skipped', p_error: (e as Error).message}); return reply({ok: false, state: 'failed', error: (e as Error).message}); }
    let attachment: {name: string; type: string; bytes: Uint8Array} | undefined;
    if (TEMPLATES[kind].form) {
      try { attachment = {name: cifFileName(kind as 'monitor_add' | 'monitor_swap', values), type: XLSX, bytes: await buildCif(fromB64(CIF_TEMPLATE_B64), kind as 'monitor_add' | 'monitor_swap', values)}; }
      catch (e) { await call('cos_vendor_finish_v1', {p_id: body.request_id, p_state: 'failed', p_gmail: null, p_sheet: 'skipped', p_error: 'Form: ' + (e as Error).message}); return reply({ok: false, state: 'failed', error: 'COS could not fill in the Eyeforce form. Nothing was sent.'}); }
    }
    let gmail = '';
    try {
      const r = await request('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {method: 'POST', redirect: 'error', headers: {...auth, 'Content-Type': 'application/json'},
        body: JSON.stringify({raw: rawEmail(mail, body.request_id, attachment)}), signal: AbortSignal.timeout(30000)});
      const sent = await r.json().catch(() => ({}));
      if (!r.ok || !sent.id) throw new Error('Gmail did not accept the email (' + r.status + ').');
      gmail = sent.id;
    } catch (e) {
      // A timeout after Gmail accepted it may still have delivered: held for review, never sent twice.
      const timeout = /abort|timeout/i.test(String((e as Error).name) + String((e as Error).message));
      await call('cos_vendor_finish_v1', {p_id: body.request_id, p_state: timeout ? 'review' : 'failed', p_gmail: null, p_sheet: 'skipped', p_error: (e as Error).message});
      return reply({ok: false, state: timeout ? 'review' : 'failed', error: timeout ? 'No answer from Gmail. Check your Sent folder before sending again.' : (e as Error).message});
    }
    // The sheet comes after the email; a sheet failure never undoes or repeats the email.
    const day = new Intl.DateTimeFormat('en-US', {timeZone: 'America/Chicago', month: '2-digit', day: '2-digit', year: 'numeric'}).format(today());
    const row = sheetRow(kind, values, day);
    let sheet = 'not_logged_here';
    if (row) {
      try {
        const out = await sheetLog({action: 'append', row: row.map(c => c.replace(/^\s*([=+\-@])/, "'$1"))});
        sheet = out.ok === true ? 'added ' + String(out.range || '') : 'failed (' + (out.status || out.http) + ')';
      } catch { sheet = 'failed (no answer)'; }
    }
    await call('cos_vendor_finish_v1', {p_id: body.request_id, p_state: 'sent', p_gmail: gmail, p_sheet: sheet, p_error: null});
    // A declined transfer is a follow-up, never grounds for resending the mail.
    let warning;
    if (kind === 'monitor_swap') {
      try {
        const move = await call('cos_vendor_swap_v1', {p_id: body.request_id, p_actor: user.user.id});
        if (!move.ok) warning = move.issue || 'Check the account assignment on both units.';
      } catch { warning = 'Check the account assignment on both units.'; }
    }
    return reply({ok: true, state: 'sent', sheet, by: actor.name, to: mail.to, warning});
  };
}
