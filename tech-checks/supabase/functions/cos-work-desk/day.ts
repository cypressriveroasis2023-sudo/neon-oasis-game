// The daily schedule (James Martin, 1 Jan 2027): each IT tech's lines for the day, crossed off by the tech, set by the
// Owner. Pure rules first, then the four actions over the database client handed in.
import { centralDay, isId } from "./rules.ts";
import type { Who } from "./desk.ts";

export type Task = { id: string; tech_id: string; title: string; detail: string; at_time: string; days: number[] | null; on_day: string | null; created_at: string };
export type Check = { task_id: string; day: string; done_at: string };
export type Line = { id: string; title: string; detail: string; at: string; once: boolean; late: boolean; done: boolean; doneAt: string };
const fail = (error: string, status = 400) => ({ status, body: { ok: false, error } as Record<string, unknown> });
const good = (body: Record<string, unknown> = {}) => ({ status: 200, body: { ok: true, ...body } as Record<string, unknown> });
const clean = (v: unknown) => typeof v === "string" ? v.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").trim() : "";
/** 1 Monday .. 7 Sunday. */
export const weekday = (day: string) => new Date(day + "T12:00:00Z").getUTCDay() || 7;
const clock = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
export const timeWords = (t: string) => { if (!t) return ""; const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };

/** One person's lines for one day, in the order of the clock. A one-time line shows from its day until it is crossed off. */
export function linesFor(tasks: Task[], checks: Check[], day: string): Line[] {
  const out: (Line & { sort: string })[] = [];
  for (const t of tasks) {
    const mine = checks.filter((c) => c.task_id === t.id), todays = mine.find((c) => c.day === day);
    if (t.on_day) { if (t.on_day > day || mine.some((c) => c.day < day)) continue; }
    else if (!(t.days ?? []).includes(weekday(day)) || centralDay(Date.parse(t.created_at)) > day) continue;
    const late = !!t.on_day && t.on_day < day && !todays;
    out.push({ id: t.id, title: t.title, detail: t.detail, at: timeWords(t.at_time), once: !!t.on_day, late, done: !!todays, doneAt: todays ? clock(todays.done_at) : "",
      sort: (late ? "0" : "1") + (t.at_time || "99:99") + t.created_at });
  }
  return out.sort((a, b) => a.sort.localeCompare(b.sort)).map(({ sort: _s, ...l }) => l);
}

export function checkTask(b: Record<string, unknown>, today: string): { ok: true; task: { tech_id: string; title: string; detail: string; at_time: string; days: number[] | null; on_day: string | null } } | { ok: false; error: string } {
  const title = clean(b.title), detail = clean(b.detail), at_time = clean(b.at_time);
  if (!isId(b.tech_id)) return { ok: false, error: "Pick who this is for." };
  if (title.length < 3) return { ok: false, error: "Say what to do." };
  if (title.length > 120) return { ok: false, error: "Keep it under 120 characters. Put the rest in the note." };
  if (detail.length > 500) return { ok: false, error: "The note takes up to 500 characters." };
  if (at_time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(at_time)) return { ok: false, error: "That time could not be read." };
  if (b.on_day) {
    const d = clean(b.on_day);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !Number.isFinite(Date.parse(d + "T12:00:00Z")) || d < today) return { ok: false, error: "Pick today or a later day." };
    return { ok: true, task: { tech_id: b.tech_id, title, detail, at_time, days: null, on_day: d } };
  }
  const days = [...new Set(Array.isArray(b.days) ? b.days : [])].filter((d): d is number => Number.isInteger(d) && (d as number) >= 1 && (d as number) <= 7).sort();
  if (!days.length) return { ok: false, error: "Pick the days it repeats on." };
  return { ok: true, task: { tech_id: b.tech_id, title, detail, at_time, days, on_day: null } };
}

// deno-lint-ignore no-explicit-any
type Db = any;
const TASK = "id, tech_id, title, detail, at_time, days, on_day, created_at, removed_at";
async function read(db: Db, techs: string[]): Promise<{ tasks: Task[]; checks: Check[]; kinds: Map<string, string> } | null> {
  const [t, k] = await Promise.all([db.from("cos_day_tasks").select(TASK).in("tech_id", techs).is("removed_at", null).limit(500), db.from("cos_day_people").select("tech_id, kind").in("tech_id", techs)]);
  if (t.error || k.error) return null;
  const ids = (t.data ?? []).map((x: Task) => x.id);
  const c = ids.length ? await db.from("cos_day_checks").select("task_id, day, done_at").in("task_id", ids).order("day", { ascending: false }).limit(5000) : { data: [], error: null };
  if (c.error) return null;
  return { tasks: t.data ?? [], checks: c.data ?? [], kinds: new Map((k.data ?? []).map((x: { tech_id: string; kind: string }) => [x.tech_id, x.kind])) };
}

/** null = not one of these actions. */
export async function dayAction(db: Db, who: Who, b: Record<string, unknown>, now: number) {
  const action = String(b.action ?? ""), today = centralDay(now);
  if (!["day", "day_all", "day_tick", "day_save", "day_remove"].includes(action)) return null;
  if (who.role === "service") return fail("The daily schedule is for IT and the Owner.", 403);
  if (action === "day") {
    const r = await read(db, [who.id]);
    return r ? good({ day: today, kind: r.kinds.get(who.id) ?? "it", lines: linesFor(r.tasks, r.checks, today) }) : fail("The schedule could not be read.", 503);
  }
  if (action === "day_tick") {
    if (!isId(b.id) || typeof b.done !== "boolean") return fail("Pick a line.");
    const r = await read(db, [who.id]);
    if (!r) return fail("The schedule could not be read.", 503);
    // Only a line that is on this person's own list today can be crossed off or put back.
    if (!linesFor(r.tasks, r.checks, today).some((l) => l.id === b.id)) return fail("That line is not on your list today.", 409);
    const { error } = b.done ? await db.from("cos_day_checks").upsert({ task_id: b.id, day: today, by_id: who.id, done_at: new Date(now).toISOString() }, { onConflict: "task_id,day", ignoreDuplicates: true })
      : await db.from("cos_day_checks").delete().eq("task_id", b.id).eq("day", today);
    return error ? fail("That did not save. Try again.", 503) : good();
  }
  if (who.role !== "owner") return fail("Only the Owner sets the schedule.", 403);
  if (action === "day_all") {
    const { data: ps, error } = await db.from("profiles").select("user_id, full_name, role, active, archived_at").eq("role", "it").eq("active", true);
    if (error) return fail("The schedule could not be read.", 503);
    const people = (ps ?? []).filter((p: { archived_at: string | null }) => !p.archived_at).map((p: { user_id: string; full_name: string | null }) => ({ id: p.user_id, name: (p.full_name ?? "").trim() || "IT tech" }));
    const r = await read(db, people.map((p: { id: string }) => p.id));
    if (!r) return fail("The schedule could not be read.", 503);
    return good({ day: today, people: people.sort((a: { name: string }, c: { name: string }) => a.name.localeCompare(c.name)).map((p: { id: string; name: string }) => {
      const tasks = r.tasks.filter((t) => t.tech_id === p.id);
      return { ...p, test: /^test/i.test(p.name), kind: r.kinds.get(p.id) ?? "it", lines: linesFor(tasks, r.checks, today),
        tasks: tasks.filter((t) => !t.on_day || !r.checks.some((c) => c.task_id === t.id && c.day < today)).sort((a, c) => (a.at_time || "99").localeCompare(c.at_time || "99") || a.created_at.localeCompare(c.created_at))
          .map((t) => ({ id: t.id, title: t.title, detail: t.detail, at: timeWords(t.at_time), at_time: t.at_time, days: t.days, on_day: t.on_day })) };
    }) });
  }
  if (action === "day_save") {
    const c = checkTask(b, today);
    if (!c.ok) return fail(c.error);
    const { data: tech } = await db.from("profiles").select("user_id, role, active, archived_at").eq("user_id", c.task.tech_id).maybeSingle();
    if (!tech || tech.role !== "it" || tech.active !== true || tech.archived_at) return fail("Pick an active IT or shop tech.");
    const { data, error } = await db.from("cos_day_tasks").insert({ ...c.task, created_by: who.id }).select("id").single();
    return error ? fail("That did not save. Try again.", 503) : good({ id: data.id });
  }
  if (!isId(b.id)) return fail("Pick a line.");
  const { data, error } = await db.from("cos_day_tasks").update({ removed_at: new Date(now).toISOString() }).eq("id", b.id).is("removed_at", null).select("id");
  return error ? fail("That did not save. Try again.", 503) : data?.length ? good() : fail("That line was already taken off.", 409);
}
