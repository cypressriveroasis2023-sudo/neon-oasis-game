// cos-alarm-report (Tech Check). James Martin, 23 Dec 2026, upgrade 5 of eight: "The daily Becklar and Watchful numbers
// on a page, with false alarms totaled by who caused them. One tap sends Mike his copy."
// The Owner's own COS sign-in on every call (verify_jwt off, like cos-work-desk). Four actions:
//   read      every Watchful alert in a 24-hour window (GET only, the Watchful automation sign-in) and the armed hours
//             COS already saves each morning (public.cos_alarm_schedules_v1). Nothing is kept.
//   contacts  who to call at up to ten Watchful sites (GET only). Nothing is kept.
//   send      Mike's copy: the email text the Owner reviewed and the PDF his device made, from the Owner's own Gmail
//             (the saved COS connection), To Mike, Bcc the Owner. The recipients are fixed here, never taken from the
//             request. One send per window unless he asks again; who sent what and when is the only thing kept
//             (app_private.alarm_report_sends, through public.cos_alarm_send_*_v1). The PDF and the text are not kept.
//   recent    the last sends, for the screen.
// The Becklar file is never sent here: it is read on the Owner's own device.
import { createClient } from "npm:@supabase/supabase-js@2";
import { signIn } from "../cos-sd-check/watchful.ts";
import { googleMailbox, mailbox, webClient } from "../cos-vendor-request/mailbox.ts";
import { SENDER, SIGNATURE } from "../cos-vendor-request/templates.ts";
import { checkMail, contactRows, MIKE, rawMail, UUID, windowAlerts, windowOf } from "./rules.ts";

const URL_ = Deno.env.get("SUPABASE_URL") ?? "", SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const ADMIN = "https://api.admin.watchful.cloud/", TENANT = "fa90f66b-5a94-4dbd-a26e-ff892de0633e", CUSTOMER = "2d635ff8-7d20-40be-a497-be09c7a635ab";
const ORIGINS = new Set(["https://cypressriveroasis2023-sudo.github.io"]);
const CLOSING = "Thank you,\n\n" + SIGNATURE;
const env = (k: string) => Deno.env.get(k);

let cached: { token: string; at: number } | null = null;
async function wget(path: string) {
  if (!cached || Date.now() - cached.at > 10 * 60_000) {
    const email = (env("WATCHFUL_BOT_EMAIL") ?? "").trim(), pass = env("WATCHFUL_BOT_PASSWORD") ?? "";
    if (!email || !pass) throw new Error("The Watchful sign-in is not set up on COS.");
    cached = { token: await signIn(email, pass), at: Date.now() };
  }
  const url = new URL(path, ADMIN);
  if (url.hostname !== "api.admin.watchful.cloud") throw new Error("blocked host");
  const r = await fetch(url, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(25000),
    headers: { authorization: `Bearer ${cached.token}`, accept: "application/json", "X-Tenant-Id": TENANT } });
  if (r.status === 401 || r.status === 403) cached = null;
  if (!r.ok) throw new Error(`Watchful answered ${r.status}`);
  return await r.json();
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  const H: Record<string, string> = { "Content-Type": "application/json", "Vary": "Origin", "Cache-Control": "no-store" };
  if (origin && ORIGINS.has(origin)) Object.assign(H, { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" });
  const reply = (b: unknown, st = 200) => new Response(JSON.stringify(b), { status: st, headers: H });
  if (origin && !ORIGINS.has(origin)) return reply({ ok: false, error: "Origin not allowed." }, 403);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: H });
  if (req.method !== "POST") return reply({ ok: false, error: "Use POST." }, 405);
  if (!URL_ || !SERVICE) return reply({ ok: false, error: "The alarm report is unavailable." }, 503);
  const tok = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!tok || tok.length > 8192) return reply({ ok: false, error: "Sign in to COS to continue." }, 401);
  let b: Record<string, unknown> = {};
  try { const x = await req.json(); if (x && typeof x === "object" && !Array.isArray(x)) b = x; } catch { /* empty body */ }

  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  // deno-lint-ignore no-explicit-any
  const call = async (name: string, args: Record<string, unknown>): Promise<any> => { const { data, error } = await db.rpc(name, args); if (error) throw new Error(name); return data; };
  let userId = "";
  // deno-lint-ignore no-explicit-any
  let actor: any = null;
  try {
    const u = await fetch(URL_ + "/auth/v1/user", { headers: { apikey: ANON || SERVICE, Authorization: "Bearer " + tok }, signal: AbortSignal.timeout(10000) });
    if (!u.ok) return reply({ ok: false, error: "Sign in to COS to continue." }, 401);
    const user = await u.json();
    if (!user || !UUID.test(String(user.id))) return reply({ ok: false, error: "Sign in to COS to continue." }, 401);
    userId = user.id;
    actor = await call("cos_vendor_actor_v1", { p_user: userId });
  } catch { return reply({ ok: false, error: "Your sign-in could not be checked." }, 503); }
  if (!actor?.owner) return reply({ ok: false, error: "The alarm report is for the Owner." }, 403);
  const sender = mailbox(userId, actor);
  const canSend = !!sender?.james;

  const action = b.action;
  try {
    if (action === "recent") return reply({ ok: true, sends: await call("cos_alarm_sends_recent_v1", {}) });

    if (action === "read") {
      const range = windowOf(b);
      if (!range) return reply({ ok: false, error: "Choose a 24-hour window from the last four days." }, 400);
      const [alerts, sched, sends] = await Promise.all([
        windowAlerts(range, wget).then((r) => r, (e) => ({ error: String((e as Error)?.message || e).slice(0, 120) })),
        call("cos_alarm_schedules_v1", {}).then((r) => r, () => null),
        call("cos_alarm_sends_recent_v1", {}).then((r) => r, () => []),
      ]);
      return reply({ ok: true, window: range,
        watchful: "error" in alerts ? null : { alerts: alerts.alerts, complete: alerts.complete, note: alerts.note },
        watchfulError: "error" in alerts ? alerts.error : undefined,
        schedules: sched && Array.isArray(sched.sites) ? sched.sites : null, schedulesReadAt: sched?.read_at ?? null,
        mail: { to: MIKE, bcc: SENDER, from: SENDER, closing: CLOSING, canSend }, google: webClient(env) ? { client: webClient(env), email: SENDER } : null, sends });
    }

    if (action === "contacts") {
      const ids = (Array.isArray(b.sites) ? b.sites : []).filter((s): s is string => typeof s === "string" && UUID.test(s)).slice(0, 10);
      const out: Record<string, { name: string; phone: string }[]> = {};
      await Promise.all(ids.map(async (id) => { try { out[id] = contactRows(await wget(`Customer/${CUSTOMER}/project/${id}/contacts`)); } catch { /* left out: the screen says contacts were not read for it */ } }));
      return reply({ ok: true, contacts: out });
    }

    if (action === "send") {
      if (!canSend || !sender) return reply({ ok: false, error: "Mike's copy goes from the Owner's own Gmail. This sign-in cannot send it." }, 403);
      const range = windowOf(b), id = typeof b.request_id === "string" && UUID.test(b.request_id) ? b.request_id : "";
      if (!range || !id) return reply({ ok: false, error: "The report window or request is missing. Open the report again." }, 400);
      const checked = checkMail(b);
      if (!checked.ok) return reply({ ok: false, error: checked.error }, 400);
      const { mail } = checked;
      const claim = await call("cos_alarm_send_claim_v1", { p_id: id, p_begin: new Date(range.begin * 1000).toISOString(), p_end: new Date(range.end * 1000).toISOString(),
        p_to: MIKE, p_subject: mail.subject, p_actor: userId, p_name: String(actor.name || "Owner").slice(0, 80), p_again: b.again === true });
      if (claim?.state === "already") return reply({ ok: false, state: "already", sent_at: claim.sent_at, by: claim.by, prior: claim.prior, error: "This report already went to Mike." }, 409);
      if (claim?.state !== "new") return reply({ ok: claim?.state === "sent", state: claim?.state ?? "failed", sent_at: claim?.sent_at });
      const finish = (state: string, gmail: string | null, error: string | null) => call("cos_alarm_send_finish_v1", { p_id: id, p_state: state, p_gmail: gmail, p_error: error }).catch(() => null);
      let auth: Record<string, string>;
      try { auth = await googleMailbox(sender, null, origin, env, fetch); }
      catch (e) { await finish("failed", null, (e as Error).message); return reply({ ok: false, state: "failed", error: (e as Error).message }); }
      try {
        const raw = rawMail({ fromName: "James Martin", fromEmail: sender.email, to: MIKE, bcc: sender.email, subject: mail.subject, text: mail.body + "\n\n" + CLOSING, name: mail.name, pdf: mail.pdf, id });
        const r = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", { method: "POST", redirect: "error", headers: { ...auth, "Content-Type": "application/json" },
          body: JSON.stringify({ raw }), signal: AbortSignal.timeout(40000) });
        const sent = await r.json().catch(() => ({}));
        if (!r.ok || !sent.id) { await finish("failed", null, "Gmail " + r.status); return reply({ ok: false, state: "failed", error: "Gmail did not accept the email (" + r.status + "). Nothing was sent." }); }
        await finish("sent", String(sent.id), null);
        return reply({ ok: true, state: "sent", to: MIKE, bcc: sender.email, sent_at: new Date().toISOString() });
      } catch (e) {
        // A timeout after Gmail took it may still have delivered: held as unknown, never sent twice without his say.
        const timeout = /abort|timeout/i.test(String((e as Error).name) + String((e as Error).message));
        await finish(timeout ? "unknown" : "failed", null, String((e as Error).message).slice(0, 200));
        return reply({ ok: false, state: timeout ? "unknown" : "failed", error: timeout ? "Gmail did not answer in time. Check your Sent mail before sending again." : "The email could not be sent. Nothing was sent." });
      }
    }
    return reply({ ok: false, error: "Unknown action." }, 400);
  } catch { return reply({ ok: false, error: "The alarm report could not finish that. Try again." }, 500); }
});
