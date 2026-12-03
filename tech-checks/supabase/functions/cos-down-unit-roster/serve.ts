import {createRosterHandler} from './index.ts';
const OPERATIONS = 'https://tughscoxralhofrckvxy.supabase.co';
const READINESS = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/camera-mhelp-readiness';
async function rpc(name: string, body: Record<string, unknown>) {
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (Deno.env.get('SUPABASE_URL') !== OPERATIONS || !key) throw new Error('store_unavailable');
  const r = await fetch(OPERATIONS + '/rest/v1/rpc/' + name, {method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20000),
    headers: {apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  if (!r.ok) throw new Error('store_unavailable');
  return r.json();
}
Deno.serve(createRosterHandler({
  verify: async secret => {
    const r = await fetch(READINESS, {method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: {'Content-Type': 'application/json', 'x-camera-cron-secret': secret}, body: '{"action":"authenticate"}'});
    const v = await r.json().catch(() => ({}));
    return r.ok && v?.authenticated === true;
  },
  read: () => rpc('cos_down_email_roster_v1', {}),
  want: ids => rpc('cos_down_email_want_v1', {p_ids: ids}),
}));
