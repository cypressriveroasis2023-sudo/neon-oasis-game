// Which down units already have an open mHelp ticket. Pure. The open-ticket rule is the down-unit emails' own.
import { isOpen, type Ticket } from '../cos-down-unit-email/rules.ts';
export type Due = { unit: string; pid: string | null; since: string | null };
export type Found = Record<string, { ticket: string | null; read: boolean }>;
export function lookUp(due: Due[], tickets: Ticket[], checked: Record<string, string>): Found {
  const out: Found = {};
  for (const d of due) {
    if (!d.pid || !/^[1-9]\d{0,14}$/.test(d.pid)) continue;
    const open = tickets.filter(t => t.equipmentId === d.pid && isOpen(t)).sort((a, b) => Date.parse(b.created) - Date.parse(a.created))[0];
    const at = Date.parse(checked[d.pid] ?? ''), since = Date.parse(d.since ?? '');
    out[d.pid] = { ticket: open ? ('#' + open.number + (open.type ? ' (' + open.type + ')' : '')).slice(0, 160) : null,
      read: Number.isFinite(at) && Number.isFinite(since) && at > since };
  }
  return out;
}
