// cos-fix-holds (Operations): the mHelp "label changed" holds for the COS Board Fix list.
//
// Called only by Tech Check's cos-fix-list, after it has checked the person's own sign-in. The caller proves
// itself with the shared camera cron secret, checked by Tech Check (same boundary as cos-deactivation-log).
// POST {action:'list'}                                  -> public.cos_fix_holds_v1()
// POST {action:'release', productId, unitNumber, by}    -> public.cos_fix_hold_release_v1(): releases the hold for
//                                                          that exact current name only; nothing else in mHelp or
//                                                          COS is written. Never writes to mHelpDesk.
// POST {action:'trackers'}                              -> public.cos_fix_tracker_units_v1(): Unknown Field Snipers/CAMVs
// POST {action:'link_trackers', links:[{productId,unitId,deviceId}], by}
//                                                       -> public.cos_fix_tracker_link_v1(): the Owner's confirmation
//                                                          (James, 15 Dec 2026). Tech Check checks that it is the Owner.
const OPERATIONS = 'https://tughscoxralhofrckvxy.supabase.co';

export type TrackerLink = {productId: string; unitId: string; deviceId: string};
export type HoldAsk = {action: 'list'} | {action: 'release'; productId: string; unitNumber: string; by: string}
  | {action: 'trackers'} | {action: 'link_trackers'; links: TrackerLink[]; by: string};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** [{productId, unitId, deviceId}], 1 to 200, no Product ID twice, nothing else on each line. */
export function readTrackerLinks(v: unknown): TrackerLink[] | null {
  if (!Array.isArray(v) || v.length < 1 || v.length > 200) return null;
  const out: TrackerLink[] = [], seen = new Set<string>();
  for (const l of v) {
    if (!l || typeof l !== 'object' || Array.isArray(l) || Object.keys(l).length !== 3) return null;
    const {productId, unitId, deviceId} = l as Record<string, unknown>;
    if (typeof productId !== 'string' || !/^[1-9][0-9]{0,14}$/.test(productId) || seen.has(productId)) return null;
    if (typeof unitId !== 'string' || !UUID.test(unitId) || typeof deviceId !== 'string' || !/^[1-9][0-9]{0,18}$/.test(deviceId)) return null;
    seen.add(productId); out.push({productId, unitId: unitId.toLowerCase(), deviceId});
  }
  return out;
}

export function readHoldAsk(body: unknown): HoldAsk | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  if (b.action === 'list' && Object.keys(b).length === 1) return {action: 'list'};
  if (b.action === 'trackers' && Object.keys(b).length === 1) return {action: 'trackers'};
  if (b.action === 'link_trackers' && Object.keys(b).length === 3 && typeof b.by === 'string') {
    const links = readTrackerLinks(b.links), by = b.by.trim();
    if (!links || !by || by.length > 160 || /[\u0000-\u001f\u007f]/.test(by)) return null;
    return {action: 'link_trackers', links, by};
  }
  if (b.action === 'release' && Object.keys(b).length === 4 && typeof b.productId === 'string' && typeof b.unitNumber === 'string' && typeof b.by === 'string') {
    const productId = b.productId.trim(), unitNumber = b.unitNumber, by = b.by.trim();
    if (!/^[1-9][0-9]{0,14}$/.test(productId) || !unitNumber || unitNumber.length > 250 || /[\u0000-\u001f\u007f]/.test(unitNumber)) return null;
    if (!by || by.length > 160 || /[\u0000-\u001f\u007f]/.test(by)) return null;
    return {action: 'release', productId, unitNumber, by};
  }
  return null;
}

export function createFixHolds(o: {getEnv: (n: string) => string | undefined; fetch?: typeof fetch; verify: (secret: string) => Promise<boolean>}) {
  const request = o.fetch ?? fetch;
  return async (req: Request): Promise<Response> => {
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store'}});
    if (req.method !== 'POST') return reply({error: 'POST required.'}, 405);
    const key = o.getEnv('SUPABASE_SERVICE_ROLE_KEY') || '';
    if (o.getEnv('SUPABASE_URL') !== OPERATIONS || !key) return reply({error: 'Wrong project.'}, 503);
    const secret = req.headers.get('x-camera-cron-secret') || '';
    if (!secret || secret.length > 1024 || /\s/.test(secret) || !(await o.verify(secret).catch(() => false))) return reply({error: 'Forbidden'}, 403);
    let body: unknown; try { body = await req.json(); } catch { return reply({error: 'Invalid request.'}, 400); }
    const ask = readHoldAsk(body);
    if (!ask) return reply({error: 'Invalid request.'}, 400);
    const rpc = (name: string, args: unknown) => request(OPERATIONS + '/rest/v1/rpc/' + name, {method: 'POST', redirect: 'error',
      headers: {apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json'}, body: JSON.stringify(args), signal: AbortSignal.timeout(20000)});
    try {
      const r = ask.action === 'list' ? await rpc('cos_fix_holds_v1', {})
        : ask.action === 'trackers' ? await rpc('cos_fix_tracker_units_v1', {})
        : ask.action === 'link_trackers' ? await rpc('cos_fix_tracker_link_v1', {p_links: ask.links, p_approved_by: ask.by})
        : await rpc('cos_fix_hold_release_v1', {p_product_id: ask.productId, p_unit_number: ask.unitNumber, p_approved_by: ask.by});
      const v = await r.json().catch(() => null);
      // A refusal from the database is a plain sentence written for the person; pass it on as it is.
      if (!r.ok) return reply({error: typeof v?.message === 'string' && v.message.length < 300 ? v.message : 'mHelp holds are unavailable right now.'}, r.status >= 500 ? 503 : 409);
      return reply(v);
    } catch { return reply({error: 'mHelp holds are unavailable right now.'}, 503); }
  };
}
