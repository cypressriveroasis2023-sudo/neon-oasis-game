// holiday-cal rules: pure helpers, no network, no database (tested by rules_test.mjs).
// James Martin, 20 Dec 2026: "I want to build an area with a calendar where we can set holidays through out the year".
// He chose the full Christmas process for every holiday: the form email 3 weeks before, a reminder 1 week before,
// answers due 5 days before, and customer emails only after his OK.

export type Holiday = {
  label: string; name: string; holiday_date: string; start_local: string; end_local: string;
  send_on: string; reminder_on: string; answer_by: string; status: string; legacy: boolean; cameras_on: boolean;
  prepared_at: string | null; notified_ready_at: string | null; approved_at: string | null; sent_at: string | null;
  reminded_at: string | null; snapshot_at: string | null; apply_report_at: string | null; restore_report_at: string | null;
  it_list_at?: string | null;
  channel?: string | null;       // 'email' (as before) or 'text': the form and the reminder go by text message
  approved_by?: string | null;
  practice?: boolean | null;     // a practice run: one test site, the Owner's phone, the lab unit (James, 24 Dec 2026)
};

const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, "0");
/** 'YYYY-MM-DD' plus n days. */
export function addDays(day: string, n: number): string {
  const t = Date.parse(day + "T12:00:00Z") + n * DAY;
  const d = new Date(t);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
export const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + "T00:00:00Z"));
export const isLocal = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00$/.test(v) && !Number.isNaN(Date.parse(v + "Z"));

/** Central (America/Chicago) wall time 'YYYY-MM-DDTHH:MM[:SS]' as a real instant (ms). Handles CST and CDT. */
export function chicagoToUtcMs(local: string): number {
  const base = Date.parse(local.length === 16 ? local + ":00Z" : local + "Z");
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const wall = (ms: number) => {
    const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  };
  let guess = base + 6 * 3600_000;
  for (let i = 0; i < 3; i++) guess += base - wall(guess);
  return guess;
}
/** Today's date in Central time. */
export function chicagoDay(now = Date.now()): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(now)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

/** The standard plan for a holiday on `day`: monitoring from 6 PM the night before to 7 AM the morning after;
 *  form 21 days before, reminder 7 days before, answers due 5 days before (James's choice, 20 Dec 2026). */
export function defaultsFor(day: string, today = chicagoDay()) {
  let send = addDays(day, -21), reminder = addDays(day, -7), answerBy = addDays(day, -5);
  // A holiday added late: send as soon as James approves, keep the reminder and deadline in order.
  if (send < today) send = today;
  if (reminder < send) reminder = send;
  if (answerBy < reminder) answerBy = reminder;
  return { start_local: `${addDays(day, -1)}T18:00:00`, end_local: `${addDays(day, 1)}T07:00:00`, send_on: send, reminder_on: reminder, answer_by: answerBy };
}

/** A label for the database: the name's letters and digits, then the year, e.g. memorial_day_2027. */
export function labelFor(name: string, day: string): string {
  const slug = name.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "holiday";
  return `${slug}_${day.slice(0, 4)}`;
}

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** 'YYYY-MM-DDTHH:MM:00' as words: 'Sun May 30, 6:00 PM'. */
export function whenText(local: string): string {
  const d = new Date(Date.parse(local.slice(0, 10) + "T12:00:00Z"));
  const h = +local.slice(11, 13), m = local.slice(14, 16);
  return `${DOW[d.getUTCDay()]} ${MON[d.getUTCMonth()]} ${d.getUTCDate()}, ${h % 12 || 12}:${m} ${h < 12 ? "AM" : "PM"}`;
}
export const dayText = (day: string) => { const d = new Date(Date.parse(day + "T12:00:00Z")); return `${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][d.getUTCDay()]}, ${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][d.getUTCMonth()]} ${d.getUTCDate()}`; };
export const windowText = (start: string, end: string) => `${whenText(start)} through ${whenText(end)}`;

/** Checks a holiday someone typed in the COS calendar. Returns the cleaned holiday or an error in plain words. */
/** Customers need time to answer: monitoring can't start sooner than this many days from today. */
export const MIN_NOTICE_DAYS = 4;

/** Two monitoring windows overlap (local "YYYY-MM-DDTHH:MM:SS" text compares in time order). */
export function overlaps(a: { start_local: string; end_local: string }, b: { start_local: string; end_local: string }): boolean {
  return a.start_local < b.end_local && b.start_local < a.end_local;
}

export function checkHoliday(v: any, today = chicagoDay()): { ok: true; h: { name: string; holiday_date: string; start_local: string; end_local: string; send_on: string; reminder_on: string; answer_by: string; channel: "email" | "text" } } | { ok: false; error: string } {
  const name = String(v?.name ?? "").replace(/\s+/g, " ").trim();
  if (name.length < 2 || name.length > 60) return { ok: false, error: "Give the holiday a name (2 to 60 letters)." };
  const day = String(v?.holiday_date ?? "");
  if (!isDay(day)) return { ok: false, error: "Pick the holiday's date." };
  if (day < today) return { ok: false, error: "That date has already passed." };
  if (day > addDays(today, 730)) return { ok: false, error: "Pick a date within the next two years." };
  const d = defaultsFor(day, today);
  const pick = (k: keyof typeof d, test: (x: unknown) => boolean) => (v?.[k] == null || v?.[k] === "" ? d[k] : test(v[k]) ? String(v[k]) : null);
  const start = pick("start_local", isLocal), end = pick("end_local", isLocal);
  const send = pick("send_on", isDay), reminder = pick("reminder_on", isDay), answerBy = pick("answer_by", isDay);
  if (!start || !end) return { ok: false, error: "Monitoring times must be a date and a time." };
  if (!send || !reminder || !answerBy) return { ok: false, error: "The email dates must be dates." };
  if (end <= start) return { ok: false, error: "Monitoring must end after it starts." };
  if (start < `${addDays(day, -7)}T00:00:00` || end > `${addDays(day, 7)}T23:59:00`) return { ok: false, error: "Monitoring has to be within a week of the holiday." };
  if (!(send <= reminder && reminder <= answerBy)) return { ok: false, error: "The form email has to go before the reminder, and the reminder before the answer deadline." };
  if (answerBy > start.slice(0, 10)) return { ok: false, error: "Answers have to be due before monitoring starts." };
  if (send < today) return { ok: false, error: "The form email date has already passed. Pick today or later." };
  if (start.slice(0, 10) < addDays(today, MIN_NOTICE_DAYS)) return { ok: false, error: `Monitoring has to start at least ${MIN_NOTICE_DAYS} days from today, so customers have time to answer.` };
  // James, 23 Dec 2026: "I wanna do SMS blasts instead of emails for the holidays". A holiday asks by text only when told to.
  return { ok: true, h: { name, holiday_date: day, start_local: start, end_local: end, send_on: send, reminder_on: reminder, answer_by: answerBy, channel: v?.channel === "text" ? "text" : "email" } };
}

export type Step = "prepare" | "notify_ready" | "send" | "remind" | "digest" | "it_list" | "snapshot" | "watchful" | "cameras" | "report_apply" | "report_restore" | "done";
/** What the 15-minute tick should do for one holiday now. `first` / `last` are the earliest start and latest end
 *  across its sites (their own times included), as instants. Pure, so the order of the whole year can be tested. */
export function stepsFor(h: Holiday, now: number, first: number, last: number, answered: number, back = false): Step[] {
  if (h.legacy || h.status === "cancelled" || h.status === "done") return [];
  if (h.practice) return practiceSteps(h, now, first, last, answered, back);
  const today = chicagoDay(now), out: Step[] = [];
  const sendAt = chicagoToUtcMs(h.send_on + "T00:00:00");
  if (!h.prepared_at && now >= sendAt - 2 * DAY) out.push("prepare");
  if (h.status === "planned" && h.prepared_at && today >= h.send_on && !h.notified_ready_at && now < first) out.push("notify_ready");
  if (h.status !== "approved") { if (now >= last + DAY) out.push("done"); return out; }
  if (!h.sent_at && today >= h.send_on && now < first) out.push("send");
  if (h.sent_at && !h.reminded_at && today >= h.reminder_on && today <= h.answer_by && now < first) out.push("remind");
  if (h.sent_at) out.push("digest");
  if (h.sent_at && answered > 0 && now < last) out.push("watchful");
  // The day after answers are due, IT gets the Snipers / CAM Vs it has to set by hand (COS can't reach their schedules).
  if (h.sent_at && !h.it_list_at && today > h.answer_by && now < first) out.push("it_list");
  if (h.cameras_on && answered > 0 && now >= first - 3 * DAY && now < first - 3600_000 && (!h.snapshot_at || now - Date.parse(h.snapshot_at) > 20 * 3600_000)) out.push("snapshot");
  if (h.cameras_on && answered > 0 && now >= first - 45 * 60_000 && now < last + 12 * 3600_000) out.push("cameras");
  if (h.sent_at && !h.apply_report_at && now >= first + 2 * 3600_000) out.push("report_apply");
  if (h.sent_at && !h.restore_report_at && now >= last + 3 * 3600_000) out.push("report_restore");
  if ((h.restore_report_at || !h.sent_at) && now >= last + DAY) out.push("done");
  return out;
}

// ---- A practice run (James Martin, 24 Dec 2026, asked which trial he wanted: "1" = "Trial on you only ... one test
// site, your phone, the lab unit. You run the whole loop, including the cameras switching and coming back, and no
// customer hears anything."). It is an ordinary calendar holiday marked `practice`: the same answer page, the same
// Watchful and camera writers, on a clock of minutes instead of weeks.
export const PRACTICE_START_MIN = 30, PRACTICE_END_MIN = 75, PRACTICE_REMIND_MIN = 10, PRACTICE_WRAP_MIN = 15;
/** An instant as Central wall time, 'YYYY-MM-DDTHH:MM:00'. */
export function chicagoLocal(ms: number): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${pad(+p.hour % 24)}:${p.minute}:00`;
}
/** A practice's dates, counted from the moment it is made and again from the moment it is approved: 24-hour
 *  monitoring from 30 minutes after to 75 minutes after, everything else today. */
export function practiceTimes(now = Date.now()) {
  const today = chicagoDay(now);
  return { holiday_date: today, send_on: today, reminder_on: today, answer_by: today,
    start_local: chicagoLocal(now + PRACTICE_START_MIN * 60_000), end_local: chicagoLocal(now + PRACTICE_END_MIN * 60_000) };
}
/** "Practice Dec 24, 12:15 AM". The time makes each run's name (and so its Watchful event's name) its own. */
export function practiceName(now = Date.now()): string {
  const l = chicagoLocal(now), h = +l.slice(11, 13);
  return `Practice ${MON[+l.slice(5, 7) - 1]} ${+l.slice(8, 10)}, ${h % 12 || 12}:${l.slice(14, 16)} ${h < 12 ? "AM" : "PM"}`;
}
/** What the tick (or Run the next step now) does for a practice. No ready notice and no IT list; the Watchful
 *  schedule is saved as soon as the text has gone; the reports come minutes after each switch, not hours.
 *  `back`: every camera this practice switched is confirmed back to normal (or none was switched). The practice is
 *  not closed before that, so a camera that was offline at the end is still put back for the next 12 hours. */
export function practiceSteps(h: Holiday, now: number, first: number, last: number, answered: number, back = false): Step[] {
  const out: Step[] = [], MIN = 60_000;
  if (!h.prepared_at) out.push("prepare");
  if (h.status !== "approved") { if (now >= last + DAY) out.push("done"); return out; }
  if (!h.sent_at) { if (now < first) out.push("send"); else out.push("done"); return out; }
  if (!h.reminded_at && answered === 0 && now >= Date.parse(h.sent_at) + PRACTICE_REMIND_MIN * MIN && now < first) out.push("remind");
  out.push("digest");
  if (answered > 0 && now < last) out.push("watchful");
  if (!h.snapshot_at && now < last + 12 * 3600_000) out.push("snapshot");
  if (h.cameras_on && answered > 0 && now >= first - 45 * MIN && now < last + 12 * 3600_000) out.push("cameras");
  if (answered > 0 && !h.apply_report_at && now >= first) out.push("report_apply");
  const late = now >= last + 12 * 3600_000;
  if (answered > 0 && !h.restore_report_at && ((back && now >= last + PRACTICE_WRAP_MIN * MIN) || now >= last + 45 * MIN)) out.push("report_restore");
  if (now >= last + PRACTICE_WRAP_MIN * MIN && (answered === 0 ? back || late : !!h.restore_report_at && (back || late))) out.push("done");
  return out;
}
/** Plain words for what a step did, for the practice screen. */
export const STEP_WORDS: Record<Step, string> = {
  prepare: "built the site list", notify_ready: "told you it is ready", send: "sent the form text", remind: "sent the reminder text", digest: "emailed you any new answer",
  it_list: "emailed IT its list", snapshot: "saved the site's normal Watchful schedule", watchful: "set the answer in Watchful", cameras: "asked the cameras to switch if it is time",
  report_apply: "emailed you the cameras-on report", report_restore: "emailed you the back-to-normal report", done: "closed the practice" };

/** During a site's last 30 minutes the camera writers put it back to normal. An apply call in that half hour would
 *  switch it to 24/7 again (the writer takes the site's normal schedule as a camera not yet switched), so the tick
 *  leaves the apply phase out while any closed site is in its last half hour. `ends` are those sites' end instants. */
export const applyHeld = (ends: number[], now: number) => ends.some((e) => now >= e - 30 * 60_000 && now < e);

// ---- A holiday that asks by text (channel "text"). cos-text-blast does the texting; these two decide which due
// sites it is asked about and what each one's result means.
export type TextTarget = { site: string; id: string | null; token: string };
/** The due sites as texting sees them. A site not matched to a Watchful site has no phone list, and a second site on
 *  the same Watchful site could not get its own link by text: both keep id null, so their email goes instead. */
export function textTargets(due: TextTarget[]): TextTarget[] {
  const seen = new Set<string>();
  return due.map((d) => {
    const id = typeof d.id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(d.id) ? d.id.toLowerCase() : null;
    if (!id || seen.has(id)) return { ...d, id: null };
    seen.add(id); return { ...d, id };
  });
}
export type TextSiteResult = { id: string; unread?: boolean; people?: number; texted?: number; waiting?: number };
/** After a text run: the sites that are done (at least one person got the text), the sites whose email goes instead
 *  (nobody there can be texted), and the sites that wait for the next run (not read, not reached yet, or no run). */
export function textOutcome(targets: TextTarget[], results: TextSiteResult[] | null): { done: { site: string; texted: number }[]; email: string[]; wait: string[] } {
  const done: { site: string; texted: number }[] = [], email: string[] = [], wait: string[] = [];
  for (const t of targets) {
    if (!t.id) { email.push(t.site); continue; }
    const r = results?.find((x) => String(x?.id ?? "").toLowerCase() === t.id);
    if (!r || r.unread === true || (r.waiting ?? 0) > 0) { wait.push(t.site); continue; }
    if ((r.texted ?? 0) > 0) done.push({ site: t.site, texted: Math.floor(r.texted ?? 0) }); else email.push(t.site);
  }
  return { done, email, wait };
}

/** The answer page link for one site. */
export const ANSWER_PAGE = "https://cypressriveroasis2023-sudo.github.io/neon-oasis-game/tech-checks/holiday.html";
export const answerLink = (token: string) => `${ANSWER_PAGE}?t=${encodeURIComponent(token)}`;
export const EMAIL_RE = /^[^\s@<>,;]+@[^\s@<>,;]+\.[a-z]{2,}$/i;

/** Snipers and CAM Vs are Avigilon: COS sets Watchful for them, but IT changes the camera schedule by hand. */
/** Snipers, CAM Vs (Avigilon) and Recons (Reconeyez): Watchful switches them, IT sets the camera by hand (James, 20 Dec). */
export const isHandUnit = (unit: string) => /^\s*(SNIP+ER|CAM\s*-?\s*V\b|RII)/i.test(String(unit ?? ""));

export type HandSite = { site: string; units: string[]; start: string; end: string; own: boolean };
/** The sites that chose closed (or their own times) with a Sniper / CAM V, each with the window IT has to set. */
export function handSites(choices: { site_label: string; unit_key: string; choice: string }[],
  windows: { site_label: string; christmas_start_local: string | null; christmas_end_local: string | null }[],
  h: Pick<Holiday, "start_local" | "end_local">): HandSite[] {
  const bySite = new Map<string, string[]>();
  for (const c of choices) if (c.choice !== "normal" && isHandUnit(c.unit_key)) bySite.set(c.site_label, [...(bySite.get(c.site_label) ?? []), c.unit_key]);
  return [...bySite.entries()].map(([site, units]) => {
    const w = windows.find((x) => x.site_label === site && x.christmas_start_local && x.christmas_end_local);
    return { site, units: [...new Set(units)].sort(), start: w?.christmas_start_local ?? h.start_local, end: w?.christmas_end_local ?? h.end_local, own: !!w };
  }).sort((a, b) => a.site.localeCompare(b.site));
}

/** The lines IT reads: one block per site, what to set and when to put it back. */
export function handLines(list: HandSite[], kind: "set" | "back"): string[] {
  return list.flatMap((x) => [`- ${x.site}: ${x.units.join(", ")}`,
    kind === "set" ? `  Monitor 24 hours: ${windowText(x.start, x.end)}${x.own ? " (the customer's own times)" : ""}` : `  Put back to the normal schedule now (window ended ${whenText(x.end)})`]);
}

// ------------------------------------------------------------------ Check now and the camera switch (James, 20 Dec 2026:
// "go to schedule and do it all from there ... easy to do and use and verify").

/** Christmas / New Year 2026 runs on its own cron jobs; the screen turns exactly these on or off. */
export const LEGACY_JOBS = [
  "holiday-apply-christmas", "holiday-retry-apply-christmas", "holiday-report-apply-christmas",
  "holiday-restore-christmas", "holiday-retry-restore-christmas", "holiday-report-restore-christmas",
  "holiday-apply-newyear", "holiday-retry-apply-newyear", "holiday-report-apply-newyear",
  "holiday-restore-newyear", "holiday-retry-restore-newyear", "holiday-report-restore-newyear",
  "holiday-restore-christmas-extended", "holiday-restore-newyear-extended",
];
/** When the Christmas / New Year jobs act, in words (their cron times, Central). */
export const LEGACY_SWITCHES = [
  { what: "Christmas: 24-hour monitoring on", when: "Thu Dec 24, 5:31 PM", retry: "tries again every hour until 11:05 PM" },
  { what: "Christmas: back to normal", when: "Sat Dec 26, 7:05 AM", retry: "tries again every hour until 2:05 PM" },
  { what: "New Year: 24-hour monitoring on", when: "Thu Dec 31, 5:31 PM", retry: "tries again every hour until 11:05 PM" },
  { what: "New Year: back to normal", when: "Sat Jan 2, 7:05 AM", retry: "tries again every hour until 2:05 PM" },
  { what: "Sites with their own days or times", when: "every 30 minutes, Dec 22 to Jan 6", retry: "each site switches at its own start and end" },
];

export type CheckCall = { fn: "holiday-schedule-window" | "holiday-nvr-window"; body: Record<string, unknown>; phase: string; kind: "apply" | "restore" };
/** Which read-only camera checks "Check now" runs: the next switch, and the last one that should already have happened. */
export function checkCalls(h: Pick<Holiday, "label" | "legacy" | "start_local" | "end_local">, now = Date.now()): CheckCall[] {
  const out: CheckCall[] = [];
  const add = (phase: string, kind: "apply" | "restore") => {
    if (h.legacy) {
      out.push({ fn: "holiday-schedule-window", body: { phase }, phase, kind });
      out.push({ fn: "holiday-nvr-window", body: { mode: phase }, phase, kind });
    } else {
      out.push({ fn: "holiday-schedule-window", body: { holiday_label: h.label, phase: kind }, phase: kind, kind });
      out.push({ fn: "holiday-nvr-window", body: { label: h.label, mode: kind }, phase: kind, kind });
    }
  };
  if (h.legacy) {
    const t = (s: string) => chicagoToUtcMs(s);
    if (now < t("2026-12-26T07:00:00")) add("apply_christmas", "apply");
    else if (now < t("2026-12-31T18:00:00")) { add("restore_christmas", "restore"); add("apply_newyear", "apply"); }
    else if (now < t("2027-01-02T07:00:00")) add("apply_newyear", "apply");
    else add("restore_newyear", "restore");
  } else add(now < chicagoToUtcMs(h.end_local) ? "apply" : "restore", now < chicagoToUtcMs(h.end_local) ? "apply" : "restore");
  return out;
}

/** info = nothing to do; later = checked at its own time or set by IT by hand; then good, to watch, problem. */
export type Mark = "ok" | "warn" | "bad" | "info" | "later";
export type CamEvent = { unit_key: string; action: string; outcome: string; detail: string | null; kind: "apply" | "restore"; due: boolean };
/** One camera reading from a read-only check, in plain words. `due` = the switch should already have happened. */
export function camLine(e: CamEvent): { mark: Mark; text: string } {
  const o = String(e.outcome), d = String(e.detail ?? "");
  const on = e.kind === "apply" ? "on 24/7" : "back to normal";
  if (o === "already_in_place") return { mark: "ok", text: `${e.unit_key}: ${on}` };
  if (o === "would_write") return e.due ? { mark: "bad", text: `${e.unit_key}: not ${on} yet` } : { mark: "ok", text: `${e.unit_key}: ready, switches on time` };
  if (o === "later" || o === "not_yet") return { mark: "later", text: `${e.unit_key}: own times, checked and switched at its own start and end` };
  if (o === "saved" || o === "ok" || o === "info") return { mark: "info", text: "" };
  if (o === "skipped" && /offline/i.test(d)) return { mark: "warn", text: `${e.unit_key}: offline, can't be checked` };
  if (o === "login_skipped") return { mark: "warn", text: `${e.unit_key}: camera refused the sign-in a little while ago, waiting before trying again` };
  if (o === "held") return { mark: "warn", text: `${e.unit_key}: held, ${d.replace(/^channel \d+: /, "").slice(0, 140)}` };
  if (o === "skipped") return { mark: "info", text: "" };
  return { mark: "bad", text: `${e.unit_key}: ${o.replace(/_/g, " ")}${d ? `, ${d.slice(0, 120)}` : ""}` };
}

/** One Watchful reading from a read-only sync, in plain words. */
export function watchLine(action: string, detail: string | null, choice: string | null): { mark: Mark; text: string } {
  if (action === "kept") return { mark: "ok", text: "Watchful: holiday event is on the calendar" };
  if (action === "would_add") return { mark: "warn", text: "Watchful: holiday event missing, the next sync (every 15 min) adds it" };
  if (action === "would_remove") return { mark: "warn", text: "Watchful: an old holiday event is still there, the next sync removes it" };
  if (action === "held") return { mark: "warn", text: `Watchful: ${String(detail ?? "held").slice(0, 120)}` };
  if (action === "no_watchful_site") return choice === "normal" ? { mark: "info", text: "" } : { mark: "bad", text: "Watchful: no matching Watchful site" };
  if (action === "skipped") return { mark: "info", text: "" };
  return { mark: "bad", text: `Watchful: ${String(detail ?? action).slice(0, 120)}` };
}

const RANK: Record<Mark, number> = { info: 0, ok: 1, later: 2, warn: 3, bad: 4 };
/** The worst mark of a site's lines decides its badge. */
export const worst = (marks: Mark[]): Mark => marks.reduce<Mark>((a, m) => (RANK[m] > RANK[a] ? m : a), "info");

/** A closed site's unit that no camera check reported on: never shown as good. */
export function missingLine(unit: string): { mark: Mark; text: string } {
  // James, 20 Dec 10:51-10:52 PM: Snipers, CAM Vs and Recons switch on their Watchful schedule, "with IT" setting the camera
  // by hand; COS does not change their camera schedule.
  if (isHandUnit(unit)) return { mark: "later", text: `${unit}: switches on its Watchful schedule; IT sets the camera by hand (on the IT list)` };
  return { mark: "warn", text: `${unit}: no camera reading in this check` };
}

// ------------------------------------------------------------------ Put back to normal now (James, 21 Dec 2026: "yes")
/** One camera / recorder answer to a live put-back, in plain words. */
export function putbackLine(unit: string, result: string, detail: string | null): { mark: Mark; text: string } {
  const d = String(detail ?? "").replace(/^channel \d+: /, "");
  if (result === "written_verified") return { mark: "ok", text: `${unit}: put back to its normal schedule` };
  if (result === "already_in_place") return { mark: "ok", text: `${unit}: already on its normal schedule` };
  if (result === "written_NOT_verified") return { mark: "bad", text: `${unit}: written, but the camera did not read back its normal schedule` };
  if (result === "held") return { mark: "warn", text: `${unit}: held, ${d.slice(0, 140)}` };
  if (["unreachable", "not_reached", "login_failed", "login_wait", "login_gave_up", "login_skipped"].includes(result))
    return { mark: "warn", text: `${unit}: could not be reached (${result.replace(/_/g, " ")}); press Put back again in a few minutes` };
  return { mark: "bad", text: `${unit}: ${result.replace(/_/g, " ")}${d ? `, ${d.slice(0, 120)}` : ""}` };
}
/** A unit the put-back answers did not mention: it was never switched to 24/7 (or it is set by hand). */
export function putbackQuietLine(unit: string): { mark: Mark; text: string } {
  if (isHandUnit(unit)) return { mark: "later", text: `${unit}: IT puts the camera back by hand` };
  return { mark: "ok", text: `${unit}: was not on 24/7, nothing to put back` };
}
/** The Watchful answer to a live put-back for this site. */
export function putbackWatchLine(r: { result?: string; removed?: unknown[]; held?: unknown[]; detail?: string } | null): { mark: Mark; text: string } {
  if (!r) return { mark: "warn", text: "Watchful: no answer for this site; the 15-minute sync removes the holiday event" };
  const removed = Array.isArray(r.removed) ? r.removed.length : 0;
  if (r.result === "changed_verified" && removed) return { mark: "ok", text: "Watchful: holiday event removed, normal schedule" };
  if (r.result === "already_correct") return { mark: "ok", text: "Watchful: no holiday event, normal schedule" };
  if (r.result === "held") return { mark: "bad", text: "Watchful: the holiday event could not be removed; remove it in Watchful" };
  return { mark: "bad", text: `Watchful: ${String(r.detail ?? r.result ?? "no answer").slice(0, 120)}` };
}

/** One camera of a holiday, for the screen's list of changed cameras: what was sent and what the camera read back.
 *  No address and no login; the error is cut short. */
export function camRow(b: any, name: string | null) {
  const t = (v: unknown) => typeof v === "string" && Number.isFinite(Date.parse(v)) ? v : null;
  return { unit: String(b?.unit_key ?? ""), name: name && name.trim() ? name.trim().slice(0, 80) : null,
    port: Number.isFinite(b?.port) ? Number(b.port) : null, channel: Number.isFinite(b?.channel) ? Number(b.channel) : 0,
    on_at: t(b?.applied_at), on_ok: b?.applied_verified === true, back_at: t(b?.restored_at), back_ok: b?.restored_verified === true,
    error: typeof b?.last_error === "string" && b.last_error.trim() ? b.last_error.trim().replace(/\s+/g, " ").slice(0, 160) : null };
}
