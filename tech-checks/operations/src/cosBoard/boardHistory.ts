/* Up / down history (James, 28 Dec 2026 6:43 PM CT: "a better grasp on the cameras and locations and when they are up and
   down? All in one?"; 29 Dec 6:32 AM: "Yes"). Pure: built from the `history` part of the cos-down-alerts answer
   (cos_outage_history_v1). One camera outage starts at the last minute COS saw that camera up and ends at its first firm up;
   a unit's drops are its cameras' outages merged where they overlap, so four cameras going down together is one drop.
   Nothing here is guessed: an outage COS saw start only after it began says so, and one closed for lack of readings is never
   called back up. */

const str = (v: unknown): string => typeof v === "string" ? v.trim() : "";
const ms = (v: unknown): number => { const t = typeof v === "string" ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : 0; };
export const squashUnit = (s: unknown) => str(s).toUpperCase().replace(/[^A-Z0-9]/g, "");
const DAY = 864e5;

export type Outage = {unit: string; camera: number; name: string; source: string; down: number; seen: number; up: number;
  /** "back_up", "no_reading", or "" while still down */ how: string; before: boolean};
export type History = {since: number; at: number; days: number; byUnit: Map<string, Outage[]>};

// deno-lint-ignore no-explicit-any
type Raw = any;
export function parseHistory(raw: Raw): History | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || !Array.isArray(raw.outages)) return null;
  const byUnit = new Map<string, Outage[]>();
  for (const o of raw.outages) {
    const x: Outage = {unit: str(o?.unit), camera: Number(o?.camera) || 0, name: str(o?.name), source: str(o?.source),
      down: ms(o?.down), seen: ms(o?.seen), up: ms(o?.up), how: str(o?.how), before: o?.before === true};
    if (!x.unit || !x.down) continue;
    const k = squashUnit(x.unit);
    if (!byUnit.has(k)) byUnit.set(k, []);
    byUnit.get(k)!.push(x);
  }
  return {since: ms(raw.since), at: ms(raw.at), days: Number(raw.days) || 30, byUnit};
}

/** One drop of a whole unit: its cameras' outages merged where they overlap. */
export type Drop = {down: number; up: number; open: boolean; lost: boolean; before: boolean; cameras: number};
export function unitDrops(list: Outage[] | undefined, now = Date.now()): Drop[] {
  const xs = (list || []).slice().sort((a, b) => a.down - b.down);
  const out: Drop[] = [];
  for (const o of xs) {
    const end = o.up || now, open = !o.up && !o.how, lost = o.how === "no_reading";
    const last = out[out.length - 1];
    if (last && o.down <= (last.open ? now : last.up)) {
      last.up = Math.max(last.up, end); last.open = last.open || open; last.lost = last.lost || lost;
      last.before = last.before || o.before; last.cameras++;
    } else out.push({down: o.down, up: end, open, lost, before: o.before, cameras: 1});
  }
  for (const d of out) if (d.open) d.up = now;
  return out.reverse();
}

export type UnitHistory = {drops7: number; drops30: number; downMs30: number; open: Drop | null; drops: Drop[]; repeat: boolean};
/** Drops in the last 7 and 30 days, time down in the last 30 days (clipped to the window), and whether it keeps dropping
 *  (3 or more drops in 7 days). */
export function unitHistory(list: Outage[] | undefined, now = Date.now()): UnitHistory {
  const drops = unitDrops(list, now);
  const in7 = drops.filter(d => d.up > now - 7 * DAY), in30 = drops.filter(d => d.up > now - 30 * DAY);
  const downMs30 = in30.reduce((s, d) => s + Math.max(0, d.up - Math.max(d.down, now - 30 * DAY)), 0);
  return {drops7: in7.length, drops30: in30.length, downMs30, open: drops.find(d => d.open) || null, drops, repeat: in7.length >= 3};
}

/** "45 min", "3 h 20 min", "2 days 4 h". */
export function span(msLen: number): string {
  const m = Math.max(1, Math.round(msLen / 60000));
  if (m < 60) return m + " min";
  const h = Math.floor(m / 60), r = m % 60;
  if (h < 48) return h + " h" + (r ? " " + r + " min" : "");
  const d = Math.floor(h / 24), rh = h % 24;
  return d + " days" + (rh ? " " + rh + " h" : "");
}

/** The one-line summary on a card or a site row. "" when there is nothing to say. */
export function historyLine(hx: UnitHistory): string {
  if (!hx.drops30) return "No drops in 30 days";
  const word = (n: number) => n + " drop" + (n === 1 ? "" : "s");
  return [hx.drops7 ? word(hx.drops7) + " in 7 days" : "", hx.drops7 ? hx.drops30 + " in 30 days" : word(hx.drops30) + " in 30 days",
    "down " + span(hx.downMs30) + " in all"].filter(Boolean).join(" · ");
}
