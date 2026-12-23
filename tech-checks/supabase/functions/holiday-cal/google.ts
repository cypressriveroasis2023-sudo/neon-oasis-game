// Google access for James's own account (jmartin@camerasonsite.com), using the same
// connection secrets as the down-unit emails. Refuses any other account.
export async function googleToken(): Promise<Record<string, string>> {
  const c = ["TECHCHECK_GOOGLE_CLIENT_ID", "TECHCHECK_GOOGLE_CLIENT_SECRET", "TECHCHECK_GOOGLE_REFRESH_TOKEN"].map((n) => String(Deno.env.get(n) || ""));
  if (c.some((v) => !v)) throw new Error("google_not_set_up");
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: c[0], client_secret: c[1], refresh_token: c[2], grant_type: "refresh_token" }), signal: AbortSignal.timeout(20000),
  });
  const t = await r.json().catch(() => ({}));
  if (!r.ok || !t.access_token) throw new Error("google_reconnect_needed");
  const a = { Authorization: "Bearer " + t.access_token };
  const who = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: a, signal: AbortSignal.timeout(20000) });
  const me = await who.json().catch(() => ({}));
  if (!who.ok || String(me.email || "").toLowerCase() !== "jmartin@camerasonsite.com" || me.email_verified !== true) throw new Error("google_not_james");
  return a;
}
