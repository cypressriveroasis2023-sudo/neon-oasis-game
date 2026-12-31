/* Put a recorder's own factory web certificate back on (James, 31 Dec 2026 4:05 PM CT: "Yes" / "A").
   COS's certificate on the recorder's web server broke customers' Avigilon phone app (CAMV 008, 3:41 PM CT), so each
   recorder goes back to the certificate it came with. COS signs in to the recorder's own admin page API over the same
   strict TLS it uses for Recorder video (only while the COS certificate is still the one served), reads the web
   certificate list, and turns on the factory one. Nothing else on the recorder is read or changed. */

export const FACTORY_CERT = 'avigilon_edge_appliance.crt';

/** The factory certificate's name in a recorder's web list, or null. */
export function factoryName(web: Record<string, unknown>): string | null {
  if (FACTORY_CERT in web) return FACTORY_CERT;
  const k = Object.keys(web).find(n => /avigilon/i.test(n) && !/cos/i.test(n));
  return k ?? null;
}

/** What to send to turn the factory certificate on and every other web certificate off. */
export function switchBody(web: Record<string, unknown>, factory: string) {
  return [{ type: 'web', name: factory, state: true },
    ...Object.keys(web).filter(n => n !== factory && web[n] === true).map(name => ({ type: 'web', name, state: false }))];
}

/** True when the factory certificate is the only one on. */
export const onFactory = (web: Record<string, unknown>, factory: string) =>
  web[factory] === true && Object.keys(web).every(n => n === factory || web[n] !== true);

/** The admin page's sign-in token from its answer. */
export function adminToken(j: any, header: string | null): string | null {
  const t = [j?.token, j?.jwt, j?.accessToken, j?.access_token, j?.result?.token, header].find(x => typeof x === 'string' && x.length > 10);
  return (t as string) ?? null;
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** Signs in to the recorder's admin API: one try per saved password, the next only after a refusal. */
export async function adminLogin(f: Fetch, host: string, user: string, passwords: string[]): Promise<{ token: string | null; reason: string }> {
  for (const password of passwords.slice(0, 3)) {
    const r = await f('https://' + host + '/api/system/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: user, password }) });
    const j: any = await r.json().catch(() => null);
    const token = r.ok ? adminToken(j, r.headers.get('x-jwt-token')) : null;
    if (token) return { token, reason: 'ok' };
    if (r.status !== 401 && r.status !== 403) return { token: null, reason: 'The recorder did not accept the admin sign-in (' + r.status + ').' };
  }
  return { token: null, reason: 'The recorder refused the saved Avigilon sign-in for its admin page.' };
}
