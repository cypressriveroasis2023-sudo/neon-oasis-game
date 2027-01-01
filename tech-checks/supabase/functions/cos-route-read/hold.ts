/** True when anyone wrote HOLD (capitals) or "on hold" on the appointment, ticket subject or ticket notes. */
export const isHold = (...parts: string[]): boolean => parts.some(p => /\bHOLD\b/.test(p) || /\bon hold\b/i.test(p));
/** Not a hold, but somebody still has to be asked first (appointment or ticket subject only). */
export const isCheck = (...subjects: string[]): boolean => subjects.some(p => /\b(conditional|tentative|confirm|if approved|if confirmed)\b/i.test(p));
