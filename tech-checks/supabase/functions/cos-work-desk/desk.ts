// The work desk's actions over a database client handed in (index.ts gives the real one, the tests a small fake).
// See index.ts for what this function is and who may do what.
import { centralDay, checkJob, checkPo, checkReport, isId, poLine, viewJob, type Job, type Report, type Role } from "./rules.ts";

export type Who = { id: string; role: Role; name: string };
const JOB = "id, tech_id, title, problem, do_today, unit, status, created_at, closed_at, auto, auto_note, back_at, sent_back_at, sent_back_note, sent_back_by_cos, auto_closed, review_note, needs_owner_at, needs_owner_why";
const REP = "id, job_id, day, by_id, result, found_text, did, left_text, need_manager, need_text, help_answered_at, help_answer, created_at";
const PO = "id, asked_by, vendor, what, amount_limit, unit, status, po_number, decided_at, decision_note, created_at";
const fail = (error: string, status = 400) => ({ status, body: { ok: false, error } });
const good = (body: Record<string, unknown> = {}) => ({ status: 200, body: { ok: true, ...body } });

// deno-lint-ignore no-explicit-any
type Db = any;
async function names(db: Db): Promise<Map<string, { name: string; role: string; active: boolean }>> {
  const { data } = await db.from("profiles").select("user_id, full_name, role, active, archived_at");
  return new Map((data ?? []).map((p: { user_id: string; full_name: string | null; role: string; active: boolean; archived_at: string | null }) =>
    [p.user_id, { name: (p.full_name ?? "").trim() || "COS user", role: p.role, active: p.active === true && !p.archived_at }]));
}

async function jobs(db: Db, who: Who, now: number) {
  const today = centralDay(now), since = new Date(now - 14 * 86400000).toISOString();
  // Open jobs, plus what closed in the last two weeks (history, and so a tech sees what was finished).
  let q = db.from("cos_it_jobs").select(JOB).or(`status.eq.open,closed_at.gte.${since}`).order("created_at", { ascending: true }).limit(500);
  if (who.role !== "owner") q = q.eq("tech_id", who.id);
  const { data: js, error } = await q;
  if (error) return fail("The jobs could not be read.", 503);
  const ids = (js ?? []).map((j: Job) => j.id);
  const { data: rs, error: e2 } = ids.length ? await db.from("cos_it_job_reports").select(REP).in("job_id", ids).order("created_at", { ascending: false }).limit(3000) : { data: [], error: null };
  if (e2) return fail("The job reports could not be read.", 503);
  const who_ = await names(db);
  const views = (js ?? []).map((j: Job) => ({ ...viewJob(j, (rs ?? []) as Report[], today), tech: who_.get(j.tech_id)?.name ?? "Tech" }));
  const techs = who.role === "owner" ? [...who_.entries()].filter(([, p]) => p.role === "it" && p.active).map(([id, p]) => ({ id, name: p.name })).sort((a, b) => a.name.localeCompare(b.name)) : [];
  // Down units COS left alone because mHelp already has an open ticket (cos-down-jobs). Best effort.
  // deno-lint-ignore no-explicit-any
  const inMhelp = who.role === "owner" ? await Promise.resolve(db.rpc("cos_down_jobs_mhelp_v1")).then((r: any) => Array.isArray(r?.data) ? r.data : [], () => []) : [];
  return good({ today, role: who.role, name: who.name, jobs: views, techs, inMhelp });
}

async function pos(db: Db, who: Who, now: number) {
  const since = new Date(now - 45 * 86400000).toISOString();
  let q = db.from("cos_po_requests").select(PO).or(`status.eq.asked,created_at.gte.${since}`).order("created_at", { ascending: false }).limit(300);
  if (who.role !== "owner") q = q.eq("asked_by", who.id);
  const { data, error } = await q;
  if (error) return fail("The PO requests could not be read.", 503);
  const who_ = await names(db);
  // deno-lint-ignore no-explicit-any
  const list = (data ?? []).map((p: any) => { const asker = who_.get(p.asked_by)?.name ?? "Tech"; return { ...p, amount_limit: Number(p.amount_limit), who: asker, line: poLine({ ...p, amount_limit: Number(p.amount_limit), who: asker }) }; });
  return good({ role: who.role, name: who.name, pos: list });
}

export async function handle(db: Db, who: Who, b: Record<string, unknown>, now = Date.now()): Promise<{ status: number; body: Record<string, unknown> }> {
  const action = String(b.action ?? "");
  if (action === "pos") return pos(db, who, now);
  if (action === "po_ask") {
    const c = checkPo(b);
    if (!c.ok) return fail(c.error);
    // One open ask at a time for the same store and list, so a double tap is one request.
    const { data: dup } = await db.from("cos_po_requests").select("id").eq("asked_by", who.id).eq("status", "asked").eq("vendor", c.po.vendor).eq("what", c.po.what).limit(1);
    if (dup?.length) return good({ id: dup[0].id, already: true });
    const { data, error } = await db.from("cos_po_requests").insert({ ...c.po, asked_by: who.id }).select("id").single();
    return error ? fail("The request was not saved. Try again.", 503) : good({ id: data.id });
  }
  if (action === "po_cancel") {
    if (!isId(b.id)) return fail("Pick a request.");
    let q = db.from("cos_po_requests").update({ status: "cancelled" }).eq("id", b.id).eq("status", "asked");
    if (who.role !== "owner") q = q.eq("asked_by", who.id);
    const { data, error } = await q.select("id");
    return error ? fail("That did not save. Try again.", 503) : data?.length ? good() : fail("Only a request that is still waiting can be cancelled.", 409);
  }
  if (action === "po_decide") {
    if (who.role !== "owner") return fail("Only the Owner approves a PO.", 403);
    if (!isId(b.id) || typeof b.approve !== "boolean") return fail("Pick a request and Approve or Decline.");
    const note = typeof b.note === "string" ? b.note.trim().slice(0, 300) : "";
    if (!b.approve && note.length < 3) return fail("Say why, so the tech knows what to change.");
    const { data, error } = await db.rpc("cos_po_decide_v1", { p_id: b.id, p_by: who.id, p_approve: b.approve, p_note: note });
    if (error) return fail("That did not save. Try again.", 503);
    return data?.ok ? good({ status: data.status, po_number: data.po_number ?? null }) : fail(data?.error === "not_waiting" ? "Someone already answered this request." : "That request was not found.", 409);
  }

  // Jobs are for the Owner and IT.
  if (who.role === "service") return fail("IT jobs are for the Owner and IT.", 403);
  if (action === "jobs") return jobs(db, who, now);
  if (action === "job_report") {
    if (!isId(b.job_id)) return fail("Pick a job.");
    const c = checkReport(b);
    if (!c.ok) return fail(c.error);
    const { data: job } = await db.from("cos_it_jobs").select("id, tech_id, status").eq("id", b.job_id).maybeSingle();
    if (!job) return fail("That job was not found.", 404);
    if (who.role !== "owner" && job.tech_id !== who.id) return fail("That job belongs to another tech.", 403);
    if (job.status !== "open") return fail("That job is already closed.", 409);
    const day = centralDay(now);
    // One report per job per day: a second one the same day replaces the first (the tech corrected it). An answer James
    // already gave stays, unless the tech now asks for something else.
    const { data: before } = await db.from("cos_it_job_reports").select("need_manager, need_text").eq("job_id", job.id).eq("day", day).maybeSingle();
    const newAsk = c.report.need_manager && (!before || before.need_manager !== true || before.need_text !== c.report.need_text);
    const row = { job_id: job.id, day, by_id: who.id, ...c.report, created_at: new Date(now).toISOString(), ...(newAsk || !before ? { help_answered_at: null, help_answered_by: null, help_answer: null } : {}) };
    const { error } = await db.from("cos_it_job_reports").upsert(row, { onConflict: "job_id,day" });
    if (error) return fail("The report was not saved. Try again.", 503);
    // Done does not close the job here: COS checks the notes and the cameras first (cos-job-review-v1.sql).
    return good({ day, closed: false, review: c.report.result === "done" });
  }
  if (who.role !== "owner") return fail("Only the Owner can change the job list.", 403);
  if (action === "job_save") {
    const c = checkJob(b);
    if (!c.ok) return fail(c.error);
    const { data: tech } = await db.from("profiles").select("user_id, role, active, archived_at").eq("user_id", c.job.tech_id).maybeSingle();
    if (!tech || tech.role !== "it" || tech.active !== true || tech.archived_at) return fail("Pick an active IT tech.");
    if (isId(b.id)) {
      const { data, error } = await db.from("cos_it_jobs").update(c.job).eq("id", b.id).eq("status", "open").select("id");
      return error ? fail("The job was not saved. Try again.", 503) : data?.length ? good({ id: b.id }) : fail("Only an open job can be changed.", 409);
    }
    const { data, error } = await db.from("cos_it_jobs").insert({ ...c.job, created_by: who.id }).select("id").single();
    return error ? fail("The job was not saved. Try again.", 503) : good({ id: data.id });
  }
  if (action === "job_cancel") {
    if (!isId(b.id)) return fail("Pick a job.");
    const { data, error } = await db.from("cos_it_jobs").update({ status: "cancelled", closed_at: new Date(now).toISOString(), closed_by: who.id }).eq("id", b.id).eq("status", "open").select("id");
    return error ? fail("That did not save. Try again.", 503) : data?.length ? good() : fail("Only an open job can be taken off the list.", 409);
  }
  if (action === "job_close" || action === "job_send_back" || action === "job_reopen") {
    if (!isId(b.id)) return fail("Pick a job.");
    const note = typeof b.note === "string" ? b.note.trim().slice(0, 1000) : "", at = new Date(now).toISOString();
    if (action !== "job_close" && note.length < 3) return fail("Say what still has to be done.");
    const answered = { needs_owner_at: null, needs_owner_why: null };
    const back = { ...answered, sent_back_at: at, sent_back_note: note, sent_back_by_cos: false, cos_send_backs: 0, reminders: 0 };
    // Opened again: it waits for a new report, so COS does not close it on the old one.
    const change = action === "job_close" ? { ...answered, status: "done", closed_at: at, closed_by: who.id, auto_closed: false }
      : action === "job_send_back" ? back : { ...back, status: "open", closed_at: null, closed_by: null, auto_closed: false, review_note: null };
    const { data, error } = await db.from("cos_it_jobs").update(change).eq("id", b.id).eq("status", action === "job_reopen" ? "done" : "open").select("id");
    return error ? fail("That did not save. Try again.", 503) : data?.length ? good() : fail(action === "job_reopen" ? "Only a finished job can be opened again." : "That job is already closed.", 409);
  }
  if (action === "help_answer") {
    if (!isId(b.report_id)) return fail("Pick a help request.");
    const answer = typeof b.answer === "string" ? b.answer.trim().slice(0, 1000) : "";
    if (answer.length < 2) return fail("Write your answer to the tech.");
    const { data, error } = await db.from("cos_it_job_reports").update({ help_answered_at: new Date(now).toISOString(), help_answered_by: who.id, help_answer: answer }).eq("id", b.report_id).eq("need_manager", true).is("help_answered_at", null).select("id");
    return error ? fail("That did not save. Try again.", 503) : data?.length ? good() : fail("That request was already answered.", 409);
  }
  return fail("Unknown action.");
}

