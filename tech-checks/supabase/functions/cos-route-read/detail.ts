// What a tech needs from a ticket, in the ticket's own words. Gate codes, phone numbers, emails and contact lines never
// leave mHelp: a line that holds one is left out and `more` says there is something to open the ticket for.
const PHONE = /(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/, EMAIL = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;
const PRIVATE = /\b(contact|poc|phone|cell|e-?mail|gate\s*code|gate\s*#|code\s*[:#]|code\s+(is\s+)?\d|lock\s*box|lock\s*code|combo|password|passcode|pin\s*[:#]|key\s*box)\b/i;
const ADDRESS = /\b\d{2,6}\s+[A-Za-z0-9][A-Za-z0-9 .#'&\/-]{2,70}?,?\s*[A-Za-z .]{2,30}?,?\s*(?:TX|Texas)\.?,?\s*\d{5}(?:-\d{4})?\b/i;
export const addressOf = (...parts: string[]): string | null => { for (const p of parts) { const m = ADDRESS.exec(p.replace(/\n+/g, ', ')); if (m) return m[0].replace(/\s+/g, ' ').replace(/ ,/g, ',').replace(/(,\s*)+/g, ', ').trim(); } for (const p of parts) { const m = /\baddress\s*:\s*([^\n]{4,90}?(?:TX|Texas)\.?,?\s*\d{5})/i.exec(p); if (m) return m[1].replace(/\s+/g, ' ').trim(); } return null; };
export function notesOf(...parts: string[]): {notes: string[]; more: boolean} {
  const notes: string[] = [], seen = new Set<string>(); let more = false;
  for (const raw of parts.flatMap(p => p.split(/\n+/))) {
    for (const s of raw.replace(/\*+/g, ' ').split(/(?<=[A-Za-z0-9)]{3}[.!?])\s+(?=[A-Z0-9])/)) {
      const t = s.replace(/\s+/g, ' ').trim(), key = t.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (key.length < 3 || seen.has(key)) continue;
      seen.add(key);
      if (PRIVATE.test(t) || PHONE.test(t) || EMAIL.test(t)) { more = true; continue; }
      notes.push(t);
    }
  }
  return {notes: notes.slice(0, 40), more};
}
