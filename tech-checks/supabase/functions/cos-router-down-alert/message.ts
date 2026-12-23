/** What one alert looks like as a phone push. Pure, so it can be tested without a server. */
export type Alert = { kind: 'down' | 'back'; unit: string | null; title: string; body: string;
  /** Only these users' devices get the push (an investigation is the Owner's alone). Absent = Owner and IT. */
  recipients?: string[];
  /** An investigation case: the push opens it. */
  caseId?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The Tech Check app opens ./?fieldUnit=<unit>, which lands on the board's own unit card. */
export function pushPayload(alert: Alert, badge: number): string {
  const unit = typeof alert.unit === 'string' && alert.unit.length <= 120 && !/[\u0000-\u001f]/.test(alert.unit) ? alert.unit : '';
  return JSON.stringify({
    title: String(alert.title || 'Router alert').slice(0, 120),
    body: String(alert.body || '').slice(0, 400),
    url: alert.caseId && UUID.test(alert.caseId) ? './?visionCase=' + alert.caseId
      : unit ? './?fieldUnit=' + encodeURIComponent(unit) : './?fleetDashboard=1',
    kind: alert.kind === 'back' ? 'router_back' : 'router_down',
    badge_count: String(Math.max(1, badge)),
  });
}

export function readAlerts(value: unknown): Alert[] {
  const list = (value as { alerts?: unknown })?.alerts;
  if (!Array.isArray(list)) return [];
  return list.filter(a => a && typeof a === 'object' && typeof (a as Alert).title === 'string')
    .map(a => {
      const x = a as Alert;
      const out: Alert = { kind: x.kind === 'back' ? 'back' : 'down', unit: typeof x.unit === 'string' ? x.unit : null,
        title: x.title, body: typeof x.body === 'string' ? x.body : '' };
      // A recipients list that is present but unreadable sends to nobody, never to everyone.
      if ('recipients' in (x as object)) out.recipients = Array.isArray(x.recipients) ? x.recipients.filter(r => typeof r === 'string' && UUID.test(r)) : [];
      if (typeof x.caseId === 'string' && UUID.test(x.caseId)) out.caseId = x.caseId;
      return out;
    });
}

/** Which push targets one alert goes to. */
export function targetsFor<T extends { user_id: string }>(alert: Alert, targets: T[]): T[] {
  return alert.recipients ? targets.filter(t => alert.recipients!.includes(t.user_id)) : targets;
}
