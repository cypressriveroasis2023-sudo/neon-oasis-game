// What a Tech Check handoff notice says on a phone. Pure, so it can be tested without a server.
// James Martin, 26 Dec 2026: "C" = a notification in the app as soon as a unit is sent, and a text from the office line
// if nobody opens it in 15 minutes.

export type Push = { id: string; kind: string; recipient: string; title: string; body: string; allowed: boolean;
  targets: Array<{ sub_id: string; endpoint: string; p256dh: string; auth: string }> };
export type Text = { id: string; kind: string; recipient: string; body: string; first: string; phone: string };

export const APP_LINK = 'https://cypressriveroasis2023-sudo.github.io/neon-oasis-game/tech-checks/';
export const OFFICE_LINE = '+12815177600';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PHONE = /^\+1[2-9]\d{2}[2-9]\d{6}$/;
const clean = (s: unknown, max: number) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** What the database handed over, kept only when every part is the right shape. */
export function readTake(value: unknown): { pushes: Push[]; texts: Text[] } {
  const v = (value ?? {}) as { pushes?: unknown; texts?: unknown };
  const pushes = (Array.isArray(v.pushes) ? v.pushes : []).filter((p): p is Push => {
    const x = p as Push;
    return !!x && UUID.test(String(x.id)) && UUID.test(String(x.recipient)) && typeof x.title === 'string';
  }).map(p => ({ ...p, allowed: p.allowed === true, targets: (Array.isArray(p.targets) ? p.targets : []).filter(t =>
    t && typeof t.endpoint === 'string' && /^https:\/\//.test(t.endpoint) && typeof t.p256dh === 'string' && typeof t.auth === 'string') }));
  const texts = (Array.isArray(v.texts) ? v.texts : []).filter((t): t is Text => {
    const x = t as Text;
    return !!x && UUID.test(String(x.id)) && UUID.test(String(x.recipient)) && PHONE.test(String(x.phone)) && typeof x.body === 'string';
  });
  return { pushes, texts };
}

/** Several units sent to one person in the same minute are one push, not a buzz for each. */
export function groupPushes(pushes: Push[]): Array<{ recipient: string; ids: string[]; title: string; body: string; kind: string; allowed: boolean; targets: Push['targets'] }> {
  const by = new Map<string, Push[]>();
  for (const p of pushes) by.set(p.recipient, [...(by.get(p.recipient) ?? []), p]);
  return [...by.values()].map(list => {
    const first = list[0];
    const many = list.length > 1;
    return {
      recipient: first.recipient,
      ids: list.map(p => p.id),
      kind: first.kind,
      allowed: list.some(p => p.allowed),
      targets: first.targets,
      title: many ? list.length + (list.every(p => ['handoff', 'return', 'move'].includes(p.kind)) ? ' units are waiting for you' : ' things are waiting for you') : clean(first.title, 120),
      body: many ? clean(list.map(p => p.title).join('. ') + (list.every(p => ['handoff', 'return', 'move'].includes(p.kind)) ? '. Open Tech Check to check them and sign.' : '. Open Tech Check.'), 400) : clean(first.body, 400),
    };
  });
}

/** The push the service worker shows. A return opens IT's handoff desk; everything else opens the Tech Check home. */
export function pushPayload(g: { ids: string[]; title: string; body: string; kind: string }, waiting: number): string {
  return JSON.stringify({
    title: clean(g.title, 120) || 'Tech Check',
    body: clean(g.body, 400),
    url: g.kind === 'return' ? './?techCheck=1' : g.kind === 'job' || g.kind === 'notes' ? './my-work.html' : './',
    kind: 'techcheck_handoff',
    assignment_id: 'handoff-' + g.ids[0],
    badge_count: String(Math.max(1, waiting)),
  });
}

/** One text per phone, even if several notices for that person are due at once. */
export function groupTexts(texts: Text[]): Array<{ phone: string; ids: string[]; text: string }> {
  const by = new Map<string, Text[]>();
  for (const t of texts) by.set(t.phone, [...(by.get(t.phone) ?? []), t]);
  return [...by.entries()].map(([phone, list]) => ({ phone, ids: list.map(t => t.id), text: textBody(list) }));
}

export function textBody(list: Text[]): string {
  const who = clean(list[0]?.first, 30);
  const lines = list.slice(0, 4).map(t => clean(t.body, 220));
  const more = list.length > 4 ? ' And ' + (list.length - 4) + ' more.' : '';
  return clean('COS Tech Check: ' + (who ? who + ', ' : '') + lines.join(' ') + more + ' ' + APP_LINK + (list.every(t => t.kind === 'notes') ? 'my-work.html' : ''), 1200);
}
