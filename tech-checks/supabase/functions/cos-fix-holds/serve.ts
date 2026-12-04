import {createFixHolds} from './index.ts';
// The caller's secret is checked by Tech Check, which holds it (same boundary as cos-deactivation-log).
Deno.serve(createFixHolds({
  getEnv: n => Deno.env.get(n),
  verify: async secret => {
    const r = await fetch('https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/camera-mhelp-readiness', {method: 'POST', redirect: 'error',
      headers: {'Content-Type': 'application/json', 'x-camera-cron-secret': secret}, body: '{"action":"authenticate"}', signal: AbortSignal.timeout(10000)});
    const v = await r.json().catch(() => ({}));
    return r.ok && v?.authenticated === true;
  },
}));
