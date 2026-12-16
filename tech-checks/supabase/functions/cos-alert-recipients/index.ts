// Operations only. Like cos-down-unit-roster, this uses server-to-server
// authentication via Tech Check's camera-mhelp-readiness, never a browser JWT.
const OPERATIONS = 'https://tughscoxralhofrckvxy.supabase.co';
const READINESS = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/camera-mhelp-readiness';
const NO_DATA = {fresh: false, items: []};
const reply = (value: unknown, status = 200) => new Response(JSON.stringify(value), {
  status, headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'},
});

async function authenticate(secret: string): Promise<boolean> {
  const result = await fetch(READINESS, {
    method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10000),
    headers: {'Content-Type': 'application/json', 'x-camera-cron-secret': secret},
    body: '{"action":"authenticate"}',
  });
  return result.ok && (await result.json())?.authenticated === true;
}

export async function recipients(request: Request): Promise<Response> {
  if (request.method !== 'POST' || request.headers.has('origin')) return reply(NO_DATA, 405);
  const secret = request.headers.get('x-camera-cron-secret');
  if (!secret || secret.length > 1024 || /\s/.test(secret)) return reply(NO_DATA, 403);
  if (!await authenticate(secret).catch(() => false)) return reply(NO_DATA, 403);

  let ids: string[];
  try {
    const raw = await request.text();
    if (raw.length > 4096) return reply(NO_DATA, 400);
    const body = JSON.parse(raw);
    if (!Array.isArray(body?.ids) || Object.keys(body).length !== 1 || body.ids.length > 100 ||
        !body.ids.every((id: unknown) => typeof id === 'string' && /^[1-9][0-9]{0,14}$/.test(id))) {
      return reply(NO_DATA, 400);
    }
    ids = [...new Set<string>(body.ids)];
  } catch {
    return reply(NO_DATA, 400);
  }

  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (Deno.env.get('SUPABASE_URL') !== OPERATIONS || !key) return reply(NO_DATA, 503);
  try {
    const result = await fetch(OPERATIONS + '/rest/v1/rpc/cos_alert_recipients_v1', {
      method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15000),
      headers: {apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json'},
      body: JSON.stringify({p_ids: ids}),
    });
    if (!result.ok) return reply(NO_DATA, 503);
    const data = await result.json();
    if (data?.fresh !== true) return reply(NO_DATA);
    if (!Array.isArray(data.items) ||
        !data.items.every((item: {productId: string}) => ids.includes(item.productId))) return reply(NO_DATA, 503);
    return reply({fresh: true, items: data.items});
  } catch {
    return reply(NO_DATA, 503);
  }
}

Deno.serve(recipients);
