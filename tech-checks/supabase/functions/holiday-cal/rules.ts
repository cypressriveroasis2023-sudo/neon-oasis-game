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

export function checkHoliday(v: any, today = chicagoDay()): { ok: true; h: { name: string; holiday_date: string; start_local: string; end_local: string; send_on: string; reminder_on: string; answer_by: string } } | { ok: false; error: string } {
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
  return { ok: true, h: { name, holiday_date: day, start_local: start, end_local: end, send_on: send, reminder_on: reminder, answer_by: answerBy } };
}

export type Step = "prepare" | "notify_ready" | "send" | "remind" | "digest" | "it_list" | "snapshot" | "watchful" | "cameras" | "report_apply" | "report_restore" | "done";
/** What the 15-minute tick should do for one holiday now. `first` / `last` are the earliest start and latest end
 *  across its sites (their own times included), as instants. Pure, so the order of the whole year can be tested. */
export function stepsFor(h: Holiday, now: number, first: number, last: number, answered: number): Step[] {
  if (h.legacy || h.status === "cancelled" || h.status === "done") return [];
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

/** The answer page link for one site. */
export const ANSWER_PAGE = "https://cypressriveroasis2023-sudo.github.io/neon-oasis-game/tech-checks/holiday.html";
export const answerLink = (token: string) => `${ANSWER_PAGE}?t=${encodeURIComponent(token)}`;
export const EMAIL_RE = /^[^\s@<>,;]+@[^\s@<>,;]+\.[a-z]{2,}$/i;

/** Snipers and CAM Vs are Avigilon: COS sets Watchful for them, but IT changes the camera schedule by hand. */
export const isHandUnit = (unit: string) => /^\s*(SNIP+ER|CAM\s*-?\s*V)\b/i.test(String(unit ?? ""));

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
