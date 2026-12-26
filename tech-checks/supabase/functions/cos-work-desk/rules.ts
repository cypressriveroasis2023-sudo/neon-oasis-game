// Work desk rules (pure). James Martin, 23 Dec 2026, "Okay let's do all upgrades":
//   2. IT jobs on the phone: each tech sees today's jobs and taps Done / Not done / Need manager help; what is not
//      finished carries over by itself (no PDF to send out and chase back by 5 PM).
//   3. PO requests from the phone: a tech asks, James approves, the number is issued.
// Carried over from the paper IT sheets (his rules of 12 Nov and 4 Dec 2026): a finished job comes off the list and is
// kept as history; only the unfinished part carries; a tech who did not report on a job the workday before is shown;
// "Do you need a manager's help?" is on every job; the three writing boxes take up to 1000 characters.
// No reads, no clock of its own: the caller passes "now".

export const BOX_MAX = 1000;
export type Role = "owner" | "it" | "service";
export type Job = { id: string; tech_id: string; title: string; problem: string; do_today: string; unit: string; status: "open" | "done" | "cancelled"; created_at: string; closed_at: string | null; auto?: boolean; auto_note?: string | null;
  back_at?: string | null; sent_back_at?: string | null; sent_back_note?: string | null; sent_back_by_cos?: boolean; auto_closed?: boolean; review_note?: string | null; needs_owner_at?: string | null; needs_owner_why?: string | null };
export type Report = { id: string; job_id: string; day: string; by_id: string; result: "done" | "not_done"; found_text?: string; did: string; left_text: string; need_manager: boolean; need_text: string;
  help_answered_at: string | null; help_answer: string | null; created_at: string };

const clean = (v: unknown, max: number) => typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim().slice(0, max + 1) : "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

/** The Central calendar day of an instant, YYYY-MM-DD. */
export function centralDay(ms: number): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(ms));
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
const dow = (day: string) => new Date(day + "T12:00:00Z").getUTCDay();
const shift = (day: string, n: number) => new Date(Date.parse(day + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
/** The workday before (Monday looks back to Friday): IT sheets are Monday to Friday only (James, 13 Nov 2026). */
export function workdayBefore(day: string): string {
  let d = shift(day, -1);
  while (dow(d) === 0 || dow(d) === 6) d = shift(d, -1);
  return d;
}
export const isWorkday = (day: string) => dow(day) !== 0 && dow(day) !== 6;

// ---------------------------------------------------------------- jobs
export type JobInput = { tech_id: string; title: string; problem: string; do_today: string; unit: string };
export function checkJob(b: Record<string, unknown>): { ok: true; job: JobInput } | { ok: false; error: string } {
  const title = clean(b.title, 120), problem = clean(b.problem, BOX_MAX), do_today = clean(b.do_today, BOX_MAX), unit = clean(b.unit, 80);
  if (!isId(b.tech_id)) return { ok: false, error: "Pick the tech this job is for." };
  if (title.length < 3) return { ok: false, error: "Give the job a short title." };
  if (title.length > 120) return { ok: false, error: "Keep the title under 120 characters." };
  if (do_today.length < 3) return { ok: false, error: "Say what to do today." };
  if (problem.length > BOX_MAX || do_today.length > BOX_MAX) return { ok: false, error: `Each box takes up to ${BOX_MAX} characters.` };
  if (unit.length > 80) return { ok: false, error: "Keep the unit under 80 characters." };
  return { ok: true, job: { tech_id: b.tech_id, title, problem, do_today, unit } };
}

/** A box says something when at least two of its words are more than "fixed it, all good" (app_private.job_says_v1 is the same rule). */
const FILLER = new Set("fixed fix done good ok okay all it its is are was now works working work the unit camera cameras cam cams up back online on job complete completed finished everything and to of in my we an at for fine great again yes no na none nothing issue problem resolved".split(" "));
export const says = (t: string) => new Set(t.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 2 && !FILLER.has(w))).size >= 2;

export type ReportInput = { result: "done" | "not_done"; found_text: string; did: string; left_text: string; need_manager: boolean; need_text: string };
export function checkReport(b: Record<string, unknown>): { ok: true; report: ReportInput } | { ok: false; error: string } {
  const result = b.result === "done" ? "done" : b.result === "not_done" ? "not_done" : null;
  const found_text = clean(b.found_text, BOX_MAX), did = clean(b.did, BOX_MAX), left_text = clean(b.left_text, BOX_MAX), need_text = clean(b.need_text, BOX_MAX), need_manager = b.need_manager === true;
  if (!result) return { ok: false, error: "Tap Done or Not done." };
  if ([found_text, did, left_text, need_text].some((t) => t.length > BOX_MAX)) return { ok: false, error: `Each box takes up to ${BOX_MAX} characters.` };
  // COS closes the job on these notes, so Done needs both, in words.
  if (result === "done" && !says(found_text)) return { ok: false, error: "Say what was wrong, in a few words. Example: battery was dead." };
  if (result === "done" && !says(did)) return { ok: false, error: "Say what you did to fix it, in a few words. Example: replaced the battery and checked every camera." };
  if (did.length < 3) return { ok: false, error: "Say what you did today and what happened." };
  if (result === "not_done" && left_text.length < 3) return { ok: false, error: "Say what is left." };
  if (need_manager && need_text.length < 3) return { ok: false, error: "Say what you need from James." };
  // A finished job has nothing left; a "no" on manager help carries no request.
  return { ok: true, report: { result, found_text, did, left_text: result === "done" ? "" : left_text, need_manager, need_text: need_manager ? need_text : "" } };
}

export type JobView = Job & { last: Report | null; today: Report | null; missed: boolean; helpOpen: Report | null; carried: boolean; ready: boolean };
/**
 * One job as a screen draws it. `last` is the newest report (the sheet's "Last report"), `today` the report made today,
 * `missed` says the job was open the workday before and its tech sent no report for it, `helpOpen` is a request for
 * manager help James has not answered, and `carried` says the job began before today.
 */
export function viewJob(job: Job, reports: Report[], today: string): JobView {
  const mine = reports.filter((r) => r.job_id === job.id).sort((a, b) => b.day.localeCompare(a.day) || b.created_at.localeCompare(a.created_at));
  const last = mine[0] ?? null, todays = mine.find((r) => r.day === today) ?? null;
  const began = centralDayOf(job.created_at);
  const before = workdayBefore(today);
  // Ready: the tech says it is done, on a report newer than any send-back. COS checks it and closes it (cos-job-review-v1.sql).
  const ready = job.status === "open" && last?.result === "done" && Date.parse(last.created_at) > (Date.parse(job.sent_back_at ?? "") || 0);
  const missed = !ready && job.status === "open" && began <= before && !mine.some((r) => r.day >= before);
  const helpOpen = mine.find((r) => r.need_manager && !r.help_answered_at) ?? null;
  return { ...job, last, today: todays, missed, ready, helpOpen: job.status === "cancelled" ? null : helpOpen, carried: began < today };
}
const centralDayOf = (iso: string) => centralDay(Date.parse(iso));

/** A tech's list: jobs still to report on today first (carried over on top), then the ones reported today. */
export function techList(views: JobView[]): { todo: JobView[]; reported: JobView[] } {
  const open = views.filter((v) => v.status === "open");
  const order = (a: JobView, b: JobView) => Number(b.missed) - Number(a.missed) || Number(b.carried) - Number(a.carried) || a.created_at.localeCompare(b.created_at);
  return { todo: open.filter((v) => !v.today && !v.ready).sort(order), reported: views.filter((v) => v.today).sort(order) };
}

// ---------------------------------------------------------------- purchase orders
export type PoInput = { vendor: string; what: string; amount_limit: number; unit: string };
export function checkPo(b: Record<string, unknown>): { ok: true; po: PoInput } | { ok: false; error: string } {
  const vendor = clean(b.vendor, 80), what = clean(b.what, BOX_MAX), unit = clean(b.unit, 80);
  const amount = typeof b.amount_limit === "number" ? b.amount_limit : typeof b.amount_limit === "string" && /^\d{1,6}(\.\d{1,2})?$/.test(b.amount_limit.trim()) ? Number(b.amount_limit) : NaN;
  if (vendor.length < 2) return { ok: false, error: "Say where you are buying from." };
  if (vendor.length > 80 || unit.length > 80) return { ok: false, error: "Keep the store and unit under 80 characters each." };
  if (what.length < 3) return { ok: false, error: "List what you are buying and what it is for." };
  if (what.length > BOX_MAX) return { ok: false, error: `The list takes up to ${BOX_MAX} characters.` };
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: "Give the most it will cost, in dollars." };
  if (amount > 25000) return { ok: false, error: "Over $25,000 needs a call to James, not a PO request." };
  return { ok: true, po: { vendor, what, amount_limit: Math.round(amount * 100) / 100, unit } };
}
export const money = (n: number) => "$" + (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** The subject James already uses when he emails a PO (12 Dec 2026), so a PO issued here reads the same everywhere. */
export const poLine = (p: { po_number: number | null; who: string; vendor: string; amount_limit: number; what: string }) =>
  `PO #${p.po_number ?? "pending"} \u2013 ${p.who} \u2013 ${p.vendor} \u2013 up to ${money(p.amount_limit)} \u2013 ${p.what.split("\n")[0].slice(0, 80)}`;
