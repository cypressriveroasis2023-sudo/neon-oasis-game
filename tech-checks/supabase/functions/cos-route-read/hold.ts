/** True when anyone wrote HOLD (capitals) or "on hold" on the appointment, ticket subject or ticket notes. */
export const isHold = (...parts: string[]): boolean => parts.some(p => /\bHOLD\b/.test(p) || /\bon hold\b/i.test(p));
