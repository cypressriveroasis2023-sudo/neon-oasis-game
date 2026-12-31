// Pure rules for cos-mail-watch: which unit an email is about and what kind of email it is. Headers only, never a body.

/** "Camera offline | Sniper 227 | 209 E Crockett St" (and Re:, Fwd:, "follow up", "Automatic reply:") -> "Sniper 227". */
export function unitOf(subject: string): string {
  const s = String(subject || '').replace(/\s+/g, ' ').trim();
  const m = /camera(?:s)? (?:is |are )?offline[^|]*\|\s*([^|]{1,60}?)\s*(?:\||$)/i.exec(s);
  if (!m) return '';
  const unit = m[1].trim();
  return /[a-z]/i.test(unit) && /\d/.test(unit) ? unit : '';
}

const AUTO = /^(automatic reply|auto(?:matic)?[- ]?reply|auto(?:matic)? response|out of (?:the )?office|undeliverable|delivery status notification)\b/i;
const ourDomain = (email: string) => /@camerasonsite\.com$/i.test(email);

/** The address inside a From header: "Victor Garcia <vgarcia@x.com>" -> "vgarcia@x.com". */
export function addressOf(from: string): string {
  const m = /<([^<>\s]+@[^<>\s]+)>/.exec(from || '') || /([^\s<>"]+@[^\s<>"]+)/.exec(from || '');
  return m ? m[1].toLowerCase() : '';
}
/** How many people a To + Cc header lists. */
export function countPeople(...headers: string[]): number {
  return headers.join(',').split(',').filter(x => /@/.test(x)).length;
}

export type Head = {id: string; thread: string; subject: string; from: string; to: string; cc: string; date: number; auto?: string};
export type Row = {id: string; thread: string; unit: string; kind: 'first' | 'follow' | 'reply' | 'auto'; by: string; to: number | null; at: string};

/** One email as COS keeps it, or null when it is not about a unit. `earlier` = our emails about the same unit already
 *  seen in the same thread or before (so this one is a follow-up). */
export function classify(h: Head, earlier: boolean): Row | null {
  const unit = unitOf(h.subject);
  if (!unit || !/^[0-9a-f]{8,32}$/.test(h.id) || !/^[0-9a-f]{8,32}$/.test(h.thread) || !Number.isFinite(h.date)) return null;
  const from = addressOf(h.from), at = new Date(h.date).toISOString();
  const subj = String(h.subject || '').replace(/\s+/g, ' ').trim();
  if (ourDomain(from)) {
    if (AUTO.test(subj)) return null;
    const follow = earlier || /\bfollow[- ]?up\b/i.test(subj) || /^(re|fw|fwd):/i.test(subj);
    return {id: h.id, thread: h.thread, unit, kind: follow ? 'follow' : 'first', by: from.split('@')[0], to: countPeople(h.to, h.cc), at};
  }
  const auto = AUTO.test(subj) || (h.auto && !/^no$/i.test(h.auto.trim()));
  return {id: h.id, thread: h.thread, unit, kind: auto ? 'auto' : 'reply', by: from.split('@')[1] || '', to: null, at};
}

/** Classify a batch in time order, so the second of our emails about a unit counts as a follow-up. */
export function classifyAll(heads: Head[], alreadyOurs: Set<string> = new Set()): Row[] {
  const seen = new Set(alreadyOurs), out: Row[] = [];
  for (const h of [...heads].sort((a, b) => a.date - b.date)) {
    const key = unitOf(h.subject).toUpperCase().replace(/[^A-Z0-9]/g, '');
    const row = classify(h, !!key && seen.has(key));
    if (!row) continue;
    if (row.kind === 'first' || row.kind === 'follow') seen.add(key);
    out.push(row);
  }
  return out;
}
