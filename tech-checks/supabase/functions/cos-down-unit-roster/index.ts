// cos-down-unit-roster (Operations, tughscoxralhofrckvxy). Read-only. For Tech Check's cos-down-unit-email only.
// Caller sends the camera cron secret; Tech Check checks it (same boundary as cos-deactivation-log and the ticket census).
// Returns the active mHelp upload's units and stands, the contact-card emails of those customers, and the ticket census
// rows for those units. Writes nothing, calls mHelp never.
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'}});

export function createRosterHandler(o: {verify: (secret: string) => Promise<boolean>; read: () => Promise<Record<string, unknown>>}) {
  return async (req: Request) => {
    if (req.method !== 'POST' || req.headers.has('origin')) return reply({error: 'Scheduled request required'}, 405);
    const secret = req.headers.get('x-camera-cron-secret') || '';
    if (!secret || secret.length > 1024 || /\s/.test(secret)) return reply({error: 'Forbidden'}, 403);
    try { if (!await o.verify(secret)) return reply({error: 'Forbidden'}, 403); } catch { return reply({error: 'Forbidden'}, 403); }
    let body: unknown;
    try { const raw = await req.text(); if (raw.length > 64) throw 0; body = JSON.parse(raw); } catch { return reply({error: 'Invalid request'}, 400); }
    if (!body || typeof body !== 'object' || (body as Record<string, unknown>).action !== 'roster' || Object.keys(body).length !== 1) return reply({error: 'Invalid request'}, 400);
    try {
      const r = await o.read();
      if (r.fresh !== true) return reply({fresh: false, reason: String(r.reason || 'inventory_not_current'), items: [], contacts: [], tickets: [], ticketsKnown: false});
      return reply({fresh: true, items: r.items || [], contacts: r.contacts || [], tickets: r.tickets || [], ticketsKnown: r.tickets_known === true,
        ticketCovered: Array.isArray(r.ticket_covered) ? r.ticket_covered : [], asOf: r.as_of});
    } catch { return reply({fresh: false, reason: 'roster_read_failed', items: [], contacts: [], tickets: [], ticketsKnown: false}); }
  };
}
