// cos-work-desk (Tech Check). James Martin, 23 Dec 2026, "Okay let's do all upgrades": IT jobs on the phone (2) and
// PO requests from the phone (3). One function, the person's own COS sign-in on every call (verify_jwt off, like
// holiday-cal): the Owner assigns jobs, answers help requests and approves POs; IT reports on its own jobs; IT and
// Service ask for POs. Nothing is sent anywhere: no email, no camera, no vendor, no Ramp. The only writes are the
// four public.cos_* tables in tech-checks/docs/db-changes/20261223_work_desk.sql (RLS on, no policy: this function's
// service key is the only way in) and the PO number, issued by public.cos_po_decide_v1 under one lock.
import { createClient } from "npm:@supabase/supabase-js@2";
import { isId } from "./rules.ts";
import { handle, type Who } from "./desk.ts";

const URL_ = Deno.env.get("SUPABASE_URL") ?? "", SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const cors = (req: Request) => ({ "Access-Control-Allow-Origin": req.headers.get("origin") ?? "*", "Vary": "Origin",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json", "Cache-Control": "no-store" });

async function signedIn(token: string): Promise<Who | null> {
  const user = await fetch(URL_ + "/auth/v1/user", { headers: { apikey: ANON || SERVICE, Authorization: "Bearer " + token }, signal: AbortSignal.timeout(10000) });
  if (!user.ok) return null;
  const u = await user.json();
  if (!u || !isId(u.id)) return null;
  const rows = await fetch(URL_ + "/rest/v1/profiles?select=user_id,role,active,archived_at,full_name&user_id=eq." + u.id + "&limit=1",
    { headers: { apikey: SERVICE, Authorization: "Bearer " + SERVICE }, signal: AbortSignal.timeout(10000) });
  if (!rows.ok) return null;
  const list = await rows.json(), p = Array.isArray(list) ? list[0] : null;
  const ok = !!p && p.user_id === u.id && !p.archived_at && p.active === true && ["owner", "it", "service"].includes(p.role);
  return ok ? { id: u.id, role: p.role, name: typeof p.full_name === "string" && p.full_name.trim() ? p.full_name.trim().slice(0, 80) : "COS user" } : null;
}

Deno.serve(async (req: Request) => {
  const H = cors(req);
  const reply = (b: unknown, st = 200) => new Response(JSON.stringify(b), { status: st, headers: H });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: H });
  if (req.method !== "POST") return reply({ ok: false, error: "Use POST." }, 405);
  if (!URL_ || !SERVICE) return reply({ ok: false, error: "The work desk is unavailable." }, 503);
  let b: Record<string, unknown> = {};
  try { const x = await req.json(); if (x && typeof x === "object" && !Array.isArray(x)) b = x; } catch { /* empty body */ }
  const tok = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!tok || tok.length > 8192) return reply({ ok: false, error: "Sign in to COS to continue." }, 401);
  let who: Who | null = null;
  try { who = await signedIn(tok); } catch { return reply({ ok: false, error: "Your sign-in could not be checked." }, 503); }
  if (!who) return reply({ ok: false, error: "This is for COS Owner, IT and Service accounts." }, 403);
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  try { const r = await handle(db, who, b); return reply(r.body, r.status); }
  catch { return reply({ ok: false, error: "The work desk could not finish that. Try again." }, 500); }
});
