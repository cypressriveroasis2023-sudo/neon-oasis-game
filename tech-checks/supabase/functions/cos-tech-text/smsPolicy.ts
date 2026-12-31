// Shared composer/Edge policy. Dialpad external SMS supports 1,500 characters and recommends
// at most 10 segments, including the COS prefix and sender's existing signature.
// https://help.dialpad.com/hc/en-us/articles/54900097972763-Send-a-Message
// https://help.dialpad.com/hc/en-us/articles/54907803504283-SMS-Messaging-Compliance-Principles-Best-Practices
export const TECH_TEXT_MAX = 1500;
export const TECH_TEXT_MAX_SEGMENTS = 10;

// GSM 03.38 basic characters consume one septet; extension characters consume two.
// Unsupported characters switch the *whole* SMS to Unicode (UTF-16 code units).
const basic = new Set('@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà');
const extended = new Set('^{}\\[~]|€');
export const senderFirstName = (name: string) => String(name ?? '').trim().split(' ')[0] ?? '';

/** Exactly the words used by the existing sender. The signature is never user supplied. */
export function textOut(words: string, from: string): string {
  const clean = String(words ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').replace(/[ \t]+/g, ' ').trim();
  const name = String(from ?? '').replace(/[^\p{L}\p{N} .'-]/gu, '').trim().slice(0, 30);
  return 'COS: ' + clean + (name ? ' - ' + name : '');
}

export function smsSegments(body: string): {encoding: 'GSM-7' | 'Unicode'; segments: number} {
  const chars = Array.from(body);
  const gsm = chars.every(ch => basic.has(ch) || extended.has(ch));
  const sizes = chars.map(ch => gsm ? (extended.has(ch) ? 2 : 1) : ch.length);
  const size = sizes.reduce((a, b) => a + b, 0);
  const encoding = gsm ? 'GSM-7' : 'Unicode';
  if (!size) return {encoding, segments: 0};
  if (size <= (gsm ? 160 : 70)) return {encoding, segments: 1};
  // Do not split an escape sequence or surrogate pair at a concatenated SMS boundary.
  const capacity = gsm ? 153 : 63;
  let segments = 1, used = 0;
  for (const n of sizes) {
    if (used + n > capacity) { segments++; used = 0; }
    used += n;
  }
  return {encoding, segments};
}

export function inspectTechText(words: string, from: string) {
  const trimmed = String(words ?? '').trim();
  const message = textOut(trimmed, from);
  const clean = textOut(trimmed, '').slice('COS: '.length);
  const {encoding, segments} = smsSegments(message);
  const chars = message.length;
  const reason = !clean ? 'Type a message.' :
    trimmed.length > TECH_TEXT_MAX || chars > TECH_TEXT_MAX ?
      'Keep the complete text to ' + TECH_TEXT_MAX + ' characters, including the COS prefix and sender name.' :
    segments > TECH_TEXT_MAX_SEGMENTS ?
      'This text would use more than ' + TECH_TEXT_MAX_SEGMENTS + ' SMS segments. Shorten it or use plain keyboard characters.' : '';
  return {ok: !reason, reason, message, chars: clean ? chars : 0, encoding, segments: clean ? segments : 0};
}
