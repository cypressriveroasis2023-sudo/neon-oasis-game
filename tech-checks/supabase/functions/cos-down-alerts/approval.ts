// cos-down-alerts: the customer approval a person records (pure, no imports, so a plain test can load it).
const HOW = new Set(['email', 'call', 'text', 'in_person']);
export const clean = (v: unknown, max: number) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
/** One approval from the request, checked before the database checks it again. null = refused, with why. */
export function readApproval(body: Record<string, unknown>): { ok: true; row: Record<string, string>; since: string | null } | { ok: false; why: string } {
  const wo = clean(body.workOrder, 12).replace(/^#/, ''), unit = clean(body.unit, 80), contact = clean(body.contact, 120);
  const on = clean(body.on, 10), how = clean(body.how, 12), note = typeof body.note === 'string' ? body.note.replace(/\u0000/g, '').trim().slice(0, 1000) : '';
  if (!/^[0-9]{3,10}$/.test(wo)) return { ok: false, why: 'Give the mHelp work order number.' };
  if (contact.length < 2) return { ok: false, why: 'Give the name of the customer who approved it.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(on)) return { ok: false, why: 'Give the date they approved it.' };
  if (!HOW.has(how)) return { ok: false, why: 'Say how they approved it: email, call, text or in person.' };
  if (note.length < 5) return { ok: false, why: 'Paste the email line or write the call note.' };
  // The outage this approval is for: when the unit last answered (ms). Required, so an approval is never left floating
  // between outages (James, 8:15 PM CT: tied to the exact work order and current outage). 0 = the unit never answered.
  const ms = Number(body.since);
  if (!Number.isFinite(ms) || ms < 0) return { ok: false, why: 'The card did not say which outage this is for. Reload and try again.' };
  return { ok: true, row: { wo, unit, contact, on, how, note }, since: ms > 0 ? new Date(ms).toISOString() : null };
}
