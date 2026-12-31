/* What COS has already done for a unit (James, 28 Dec 2026 5:03 PM CT: "I want to be able to put on these cards that we
   emailed the customer or there is an active service call for them etc… that way we know what we have done").
   Pure: built from the cos-down-alerts answer (`actions` and `restarts`). It never says something was done that COS has no
   record of, and it says "no open ticket" only when the ticket census has read that unit's own ticket list. */

const str = (v: unknown): string => typeof v === "string" ? v.trim() : "";
const ms = (v: unknown): number => { const t = typeof v === "string" ? Date.parse(v) : typeof v === "number" ? v : NaN; return Number.isFinite(t) ? t : 0; };
const pidOf = (v: unknown): string => { const s = str(v); return /^[1-9][0-9]{0,14}$/.test(s) ? s : ""; };
export const squashUnit = (s: unknown) => str(s).toUpperCase().replace(/[^A-Z0-9]/g, "");
const DAY = 864e5;

/** The `actions` part of the cos-down-alerts answer, cleaned. null when the server sent none (older function). */
export type ActEmail = {kind: string; product: string; unit: string; at: number; to: number | null; by: string};
export type ActTicket = {product: string; number: string; status: string; type: string; created: number; scheduled: number};
/** A customer's approval to service a 110 V unit, recorded against one mHelp work order (cos_customer_approvals_v1). */
export type ActApproval = {id: number; wo: string; unit: string; contact: string; on: string; how: string; note: string; by: string; at: number; /** When the unit last answered before the outage it was given for (ms), 0 = not known. */ since: number};
export type Actions = {emails: ActEmail[]; tickets: ActTicket[]; checked: Record<string, number>; ticketsRead: boolean; ticketsKnown: boolean;
  approvals: ActApproval[]; approvalsRead: boolean};
export const HOW_WORD: Record<string, string> = {email: "by email", call: "by phone call", text: "by text", in_person: "in person"};
// deno-lint-ignore no-explicit-any
type Raw = any;
export function parseActions(raw: Raw): Actions | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const list = Array.isArray(raw.emails) ? raw.emails : [];
  const emails = list.map((e: Raw): ActEmail => ({kind: str(e?.kind), product: pidOf(e?.product), unit: str(e?.unit), at: ms(e?.at),
    to: typeof e?.to === "number" ? e.to : null, by: str(e?.by)})).filter((e: ActEmail) => e.at && (e.product || e.unit));
  const tickets = (Array.isArray(raw.tickets) ? raw.tickets : []).map((t: Raw): ActTicket => ({product: pidOf(t?.product), number: str(t?.number),
    status: str(t?.status), type: str(t?.type), created: ms(t?.created), scheduled: ms(t?.scheduled)}))
    .filter((t: ActTicket) => t.product && !/^(closed|withdrawn)$/i.test(t.status) && !/COMPLETE/i.test(t.type));
  const checked: Record<string, number> = {};
  if (raw.ticketChecked && typeof raw.ticketChecked === "object") for (const [k, v] of Object.entries(raw.ticketChecked)) { const p = pidOf(k), t = ms(v); if (p && t) checked[p] = t; }
  const ticketsRead = Array.isArray(raw.tickets);
  const approvals = (Array.isArray(raw.approvals) ? raw.approvals : []).map((a: Raw): ActApproval => ({id: Number(a?.id) || 0,
    wo: str(a?.workOrder).replace(/^#/, ""), unit: str(a?.unit), contact: str(a?.contact), on: /^\d{4}-\d{2}-\d{2}$/.test(str(a?.on)) ? str(a?.on) : "",
    how: str(a?.how), note: str(a?.note), by: str(a?.by), at: ms(a?.at), since: ms(a?.since)})).filter((a: ActApproval) => a.id > 0 && /^\d{3,10}$/.test(a.wo) && a.contact && a.on);
  return {emails, tickets, checked, ticketsRead, ticketsKnown: raw.ticketsKnown === true, approvals, approvalsRead: Array.isArray(raw.approvals)};
}

/** "*SERVICE CALL*" → "Service call". */
export function ticketKind(type: unknown) {
  const t = str(type).replace(/\*/g, "").replace(/\s+/g, " ").trim();
  if (!t) return "Ticket";
  return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
}

/** Lines for one unit, most important first: open service call, customer emailed, restarted from COS.
 *  tone: "open" (work in progress), "done" (already done), "none" (nothing logged), "info" (checked, nothing open).
 *  `since` is when the unit was last connected (ms); an email or restart before it is marked as belonging to an earlier outage. */
type Restart = {kind?: string; unit?: string; at: number; sent?: boolean; by?: string};
type Opts = {actions: Actions | null; restarts?: Restart[]; pid?: string; unit?: string; since?: number; now?: number; fmt?: (t: number) => string};
export function unitDone({actions, restarts = [], pid, unit, since = 0, now = Date.now(), fmt = (t: number) => new Date(t).toISOString()}: Opts) {
  if (!actions) return [];
  const p = pidOf(pid), k = squashUnit(unit), out: {k: string; tone: string; text: string; wo?: string; id?: number}[] = [];
  const mine = (e: ActEmail) => (p && e.product === p) || (!e.product && k && squashUnit(e.unit) === k);
  const tickets = p ? actions.tickets.filter(t => t.product === p).sort((a, b) => b.created - a.created) : [];
  for (const t of tickets.slice(0, 2)) {
    const bits = [ticketKind(t.type) + (t.number ? " #" + t.number : "") + " " + (t.status ? t.status.toLowerCase() : "open") + " in mHelp"];
    if (t.scheduled) bits.push("scheduled " + fmt(t.scheduled));
    else if (t.created) bits.push("opened " + fmt(t.created));
    out.push({k: "ticket", tone: "open", text: bits.join(" · "), wo: t.number});
    const ok = approvalFor(actions, t.number, since), old = ok ? null : priorApproval(actions, t.number, since);
    if (old) out.push({k: "approval-old", tone: "warn", wo: t.number, id: old.id,
      text: "Approval on WO #" + t.number + " from " + shortDay(old.on) + " was for an earlier outage. It does not cover this one."});
    if (ok) out.push({k: "approved", tone: "done", wo: t.number, id: ok.id,
      text: "Customer approved WO #" + t.number + " · " + ok.contact + " · " + shortDay(ok.on) + " " + (HOW_WORD[ok.how] || "") + (ok.by ? " · recorded by " + ok.by : "")});
  }
  const mails = actions.emails.filter(mine).sort((a, b) => a.at - b.at);
  const recent = mails.filter(e => now - e.at <= 14 * DAY);
  // Our emails (from the card, the Alerts tab, or seen in the connected mailbox: James, 31 Dec 2026), oldest first,
  // then the customer's answers. An email before this outage is marked so.
  const old = (e: ActEmail) => !!since && e.at < since - 60000;
  const sent = recent.filter(e => !/^gmail_(reply|auto)$/.test(e.kind));
  let first = true;
  const shown = sent.length > 4 ? [sent[0], ...sent.slice(-3)] : sent;
  for (const e of shown) {
    const what = e.kind === "alert_email" ? "Offline notice sent" : first ? "Customer emailed" : "Follow-up sent";
    const extra = [e.by ? "by " + e.by : "", e.kind.startsWith("gmail_") ? "from Gmail" : "", old(e) ? "before this outage" : ""].filter(Boolean);
    out.push({k: first ? "email" : "email-more", tone: old(e) ? "info" : "done", text: what + " " + fmt(e.at) + (extra.length ? " · " + extra.join(" · ") : "")});
    first = false;
  }
  if (sent.length > 4) out.push({k: "email-count", tone: "info", text: sent.length + " emails to the customer in 14 days"});
  const answers = recent.filter(e => /^gmail_(reply|auto)$/.test(e.kind) && !old(e));
  const reply = answers.filter(e => e.kind === "gmail_reply").pop(), auto = answers.filter(e => e.kind === "gmail_auto").pop();
  if (reply) out.push({k: "reply", tone: "warn", text: "Customer replied " + fmt(reply.at) + (reply.by ? " (" + reply.by + ")" : "") + " · read it in Gmail"});
  else if (auto) out.push({k: "auto-reply", tone: "info", text: "Only an automatic reply so far " + fmt(auto.at) + (auto.by ? " (" + auto.by + ")" : "") + " · nobody has answered"});
  const r = (restarts || []).filter(x => x && x.sent && k && squashUnit(x.unit) === k).sort((a, b) => b.at - a.at)[0];
  if (r) {
    const what = r.kind === "router" ? "Router" : r.kind === "recorder" ? "Recorder" : "Camera";
    out.push({k: "restart", tone: since && r.at < since - 60000 ? "info" : "done",
      text: what + " restarted from COS " + fmt(r.at) + (r.by && !/^COS test/i.test(r.by) ? " · by " + r.by.replace(/@.*$/, "") : "")});
  }
  if (!tickets.length && p && actions.checked[p]) out.push({k: "noticket", tone: "info", text: "No open mHelp ticket · checked " + fmt(actions.checked[p])});
  if (!out.some(x => x.tone === "open" || x.tone === "done")) {
    const parts = ["customer email", (p && actions.checked[p]) || !actions.ticketsRead ? "" : "service call", "restart"].filter(Boolean);
    out.unshift({k: "none", tone: "none", text: "Nothing logged yet: no " + parts.join(", no ") + " from COS"});
  }
  return out;
}

/** The newest standing approval recorded for this exact work order, or null. */
export function approvalFor(actions: Actions | null, wo: unknown, since = 0): ActApproval | null {
  return approvalsOn(actions, wo).find(a => forOutage(a, since)) || null;
}
/** An approval recorded for this work order before the current outage began: shown, never counted. */
export function priorApproval(actions: Actions | null, wo: unknown, since = 0): ActApproval | null {
  return approvalsOn(actions, wo).find(a => !forOutage(a, since)) || null;
}
function approvalsOn(actions: Actions | null, wo: unknown) {
  const n = str(wo).replace(/^#/, "");
  if (!actions || !/^\d{3,10}$/.test(n)) return [];
  return actions.approvals.filter(a => a.wo === n).sort((a, b) => b.at - a.at);
}
// James, 28 Dec 8:15 PM CT: "The approval record must be tied to the exact work order and current outage, not a prior
// customer approval." It counts only when it was recorded, and dated, after this outage began (when the unit last answered),
// and when it was given for this outage. With no outage start known (the unit never answered), the work order decides.
const OUTAGE_SLACK = 10 * 60e3;
function forOutage(a: ActApproval, since: number) {
  if (!since) return true;
  if (a.at && a.at < since) return false;
  if (a.since && Math.abs(a.since - since) > OUTAGE_SLACK) return false;
  return !a.on || a.on >= new Date(since).toLocaleDateString("en-CA", {timeZone: "America/Chicago"});
}
/** "2026-12-28" -> "Dec 28". */
export function shortDay(day: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  return m ? ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m[2]) - 1] + " " + Number(m[3]) : day;
}
