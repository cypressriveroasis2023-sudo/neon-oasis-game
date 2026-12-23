// cos-alarm-report: the pure rules (no network), so they run under node's test runner as well as in Deno.
export const MIKE = "mike@camerasonsite.com";
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAIL_MAX = 3000, PDF_MAX = 3_000_000;
const line = (v: unknown, max: number) => typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim().slice(0, max) : "";

export type Range = { begin: number; end: number };
/** The window asked for, in epoch seconds: at most 26 hours long, ending within the last 4 days and not in the future. */
export function windowOf(body: Record<string, unknown>, now = Date.now() / 1000): Range | null {
  const begin = Number(body.begin), end = Number(body.end);
  if (!Number.isFinite(begin) || !Number.isFinite(end)) return null;
  if (!(end > begin) || end - begin > 26 * 3600 || end - begin < 3600) return null;
  if (end > now + 120 || end < now - 4 * 86400) return null;
  return { begin: Math.floor(begin), end: Math.floor(end) };
}

const KIND: Record<string, string> = { "police-called": "police", "guard-requested": "guard", "talkdown-issued": "talkdown", "contact-reached": "keyholder" };
export type Alert = { ref: string; site: string; siteId: string; at: string; status: string; closed: boolean; closedBy: string; person: boolean; outcome: string; note: string; done: string[] };
/** One Watchful incident as the report needs it, or null when it has no usable time or site. No picture, no ids of people. */
// deno-lint-ignore no-explicit-any
export function mapAlert(x: any): Alert | null {
  const a = x?.alert ?? {}, p = x?.progression ?? {};
  const at = typeof a.occurred === "string" && Number.isFinite(Date.parse(a.occurred)) ? a.occurred : "";
  const siteId = typeof a.siteId === "string" && UUID.test(a.siteId) ? a.siteId : "";
  if (!at || !siteId) return null;
  const done = [...new Set((Array.isArray(p.response) ? p.response : []).map((r: { kind?: unknown }) => KIND[String(r?.kind)] ?? "").filter(Boolean))] as string[];
  return {
    ref: line(a.reference, 30), site: line(a.siteName, 120), siteId, at, status: line(a.status, 40), closed: !!a.closedAt, closedBy: line(a.closedBy, 60),
    person: p?.classifiedBy?.kind === "INCIDENT_AUTHOR_KIND_PERSON", outcome: line(p?.outcome?.resolvedAs, 80), note: line(p?.outcome?.account, 240), done: done.slice(0, 6),
  };
}

export type AlertRead = { alerts: Alert[]; complete: boolean; note: string; scanned: number };
/** Every alert that occurred in the window, newest first, read page by page from Watchful's own alert log search
 *  (the request its Alert Log page makes). Stops at the first page that is wholly older than the window. */
// deno-lint-ignore no-explicit-any
export async function windowAlerts(range: Range, read: (path: string) => Promise<any>, budgetMs = 75_000, clock: () => number = Date.now): Promise<AlertRead> {
  const out: Alert[] = [], seen = new Set<string>(), cursors = new Set<string>();
  let cursor = "", scanned = 0, note = "", complete = false, bad = 0;
  const started = clock();
  for (let page = 0; page < 90; page++) {
    const q = new URLSearchParams({ order: "occurred_desc", pageSize: "100", allStatuses: "true", includeTestMode: "true" });
    if (cursor) q.set("cursor", cursor);
    // deno-lint-ignore no-explicit-any
    let j: any;
    try { j = await read("monitoring/incidents/search?" + q.toString()); }
    catch (e) { if (!scanned) throw e; note = "Watchful stopped answering before the whole window was read."; break; }
    if (!Array.isArray(j?.incidents)) throw new Error("Watchful returned an unreadable alert list.");
    let older = 0, fresh = 0;
    for (const x of j.incidents) {
      scanned++;
      const a = mapAlert(x);
      if (!a) { bad++; continue; }
      const when = Date.parse(a.at) / 1000, key = a.ref + "|" + a.at;
      if (seen.has(key)) continue;
      seen.add(key); fresh++;
      if (when < range.begin) { older++; continue; }
      if (when <= range.end) out.push(a);
    }
    const next = typeof j.nextCursor === "string" ? j.nextCursor : "";
    if (j.incidents.length && older === j.incidents.length) { complete = true; break; }
    if (!next || !j.incidents.length) { complete = true; break; }
    if (!fresh || cursors.has(next)) { note = "Watchful repeated a page, so the list may be short."; break; }
    cursors.add(next); cursor = next;
    if (clock() - started > budgetMs) { note = "Reading Watchful took too long, so the list may be short."; break; }
  }
  if (!complete && !note) note = "The Watchful alert list was too long to read in one go.";
  if (complete && bad) note = bad + " Watchful alerts had no usable time or site and were left out.";
  return { alerts: out.sort((a, b) => b.at.localeCompare(a.at)), complete, note, scanned };
}

/** Up to two people to call for a site, from Watchful's contact list for it. Field names are read defensively. */
// deno-lint-ignore no-explicit-any
export function contactRows(j: any): { name: string; phone: string }[] {
  const rows = Array.isArray(j?.rows) ? j.rows : Array.isArray(j?.contacts) ? j.contacts : [];
  const out: { name: string; phone: string }[] = [];
  for (const r of rows) {
    const name = line([r?.firstName, r?.lastName].filter((v) => typeof v === "string" && v.trim()).join(" ") || r?.name || r?.fullName || r?.contactName, 60);
    const phone = line(r?.phoneNumber ?? r?.phone ?? r?.mobile ?? r?.mobileNumber, 30).replace(/[^0-9+() .x-]/g, "").trim();
    if (name || phone) out.push({ name, phone });
    if (out.length === 2) break;
  }
  return out;
}

export type Mail = { subject: string; body: string; name: string; pdf: Uint8Array };
/** What the Owner asked to send, checked. The recipients are never taken from the request. */
export function checkMail(b: Record<string, unknown>): { ok: true; mail: Mail } | { ok: false; error: string } {
  const subject = line(b.subject, 160);
  const body = typeof b.body === "string" ? b.body.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim() : "";
  const name = typeof b.pdf_name === "string" ? b.pdf_name : "";
  if (!subject) return { ok: false, error: "The email needs a subject." };
  if (body.length < 10 || body.length > MAIL_MAX) return { ok: false, error: "The email text must be between 10 and " + MAIL_MAX + " characters." };
  if (!/^COS_Manager_Report_24hr_\d{4}-\d{2}-\d{2}\.pdf$/.test(name)) return { ok: false, error: "The report file name is not the alarm report's." };
  if (typeof b.pdf_b64 !== "string" || !b.pdf_b64 || b.pdf_b64.length > PDF_MAX * 1.4 || !/^[A-Za-z0-9+/]+=*$/.test(b.pdf_b64)) return { ok: false, error: "The report file is missing or too large." };
  let pdf: Uint8Array;
  try { pdf = Uint8Array.from(atob(b.pdf_b64), (c) => c.charCodeAt(0)); } catch { return { ok: false, error: "The report file could not be read." }; }
  if (pdf.length > PDF_MAX || pdf.length < 200 || String.fromCharCode(...pdf.subarray(0, 5)) !== "%PDF-") return { ok: false, error: "The report file is not a PDF." };
  return { ok: true, mail: { subject, body, name, pdf } };
}

/** The raw message for Gmail's send call: plain text, the PDF attached, Mike in To and the sender in Bcc. */
export function rawMail(m: { fromName: string; fromEmail: string; to: string; bcc: string; subject: string; text: string; name: string; pdf: Uint8Array; id: string }): string {
  const b64 = (s: string) => btoa(unescape(encodeURIComponent(s)));
  const fold = (s: string) => s.replace(/.{1,76}/g, "$&\r\n");
  const bin = (u: Uint8Array) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
  const ok = /^[a-z0-9][a-z0-9._+-]*@camerasonsite\.com$/;
  if (!ok.test(m.fromEmail) || !ok.test(m.to) || !ok.test(m.bcc) || !UUID.test(m.id)) throw new Error("The email addresses are not company addresses.");
  const boundary = "cos-alarm-" + m.id, name = m.name.replace(/["\r\n\\]/g, "");
  const content = 'From: "' + m.fromName.replace(/["\r\n]/g, "") + '" <' + m.fromEmail + ">\r\nTo: " + m.to + "\r\nBcc: " + m.bcc + "\r\nSubject: =?UTF-8?B?" + b64(m.subject) + "?=\r\n"
    + "Message-ID: <cos-alarm-" + m.id + "@camerasonsite.com>\r\nMIME-Version: 1.0\r\n"
    + 'Content-Type: multipart/mixed; boundary="' + boundary + '"\r\n\r\n--' + boundary + "\r\n"
    + "Content-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" + fold(b64(m.text.replace(/\r?\n/g, "\r\n")))
    + "--" + boundary + '\r\nContent-Type: application/pdf; name="' + name + '"\r\nContent-Disposition: attachment; filename="' + name + '"\r\n'
    + "Content-Transfer-Encoding: base64\r\n\r\n" + fold(bin(m.pdf)) + "--" + boundary + "--\r\n";
  return b64(content).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
