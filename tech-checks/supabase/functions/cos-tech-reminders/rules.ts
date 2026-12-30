// What the "I still need this" messages say. Pure, so it can be tested without a server.
export const APP_LINK = 'https://cypressriveroasis2023-sudo.github.io/neon-oasis-game/tech-checks/';
export type Due = { reminder_id: number | null; slot: number | null; first_name: string; full_name: string; phone: string; inspection: boolean; stock: boolean };

const missing = (d: Pick<Due, 'inspection' | 'stock'>) =>
  [d.inspection ? 'your truck inspection' : '', d.stock ? 'your truck stock count' : ''].filter(Boolean).join(' and ');

export function techText(d: Due): string {
  const again = d.slot === 9 ? 'still ' : '';
  return `COS: ${d.first_name}, I ${again}need ${missing(d)}. Tap to do it: ${APP_LINK}`;
}

export function ownerLine(list: Due[]): string {
  return list.map(d => `${d.full_name}: ${[d.inspection ? 'inspection' : '', d.stock ? 'stock count' : ''].filter(Boolean).join(', ')}`).join('. ');
}
