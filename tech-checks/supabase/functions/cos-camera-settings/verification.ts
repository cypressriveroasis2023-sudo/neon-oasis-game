// Comparing camera JSON must not depend on the order of object keys. Array order
// still matters: it identifies camera days, slots, and linked actions.
const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical)
  : value && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value as object).sort().map(key => [key, canonical((value as Record<string, unknown>)[key])]))
    : value;

export const sameJson = (left: unknown, right: unknown): boolean =>
  JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));

export type Verification = 'verified' | 'mismatch' | 'unknown';

/** A PUT reply says whether a request was accepted. Only a fresh GET establishes
 * what the camera actually has, including after a lost PUT response. */
export function verifyObserved(sent: unknown, observed: unknown): Verification {
  if (observed === undefined || observed === null) return 'unknown';
  return sameJson(sent, observed) ? 'verified' : 'mismatch';
}

const enabled = (value: unknown): boolean | null => value === 1 || value === true ? true
  : value === 0 || value === false ? false : null;
const timeSeconds = (value: unknown): number | null => {
  if (typeof value !== 'string' || !/^\d{2}:\d{2}:\d{2}$/.test(value)) return null;
  const [hour, minute, second] = value.split(':').map(Number);
  if (hour > 24 || minute > 59 || second > 59 || (hour === 24 && (minute !== 0 || second !== 0))) return null;
  return hour * 3600 + minute * 60 + second;
};

/** Manual edits, including All values, must describe a complete unambiguous week.
 * This does not invent a plan for a camera whose response has a different shape. */
function validWeek(plan: any, label: string, requireSlotEnabled: boolean): string | null {
  if (!plan || !Array.isArray(plan.Days) || plan.Days.length !== 7 || plan.Num !== plan.Days.length) return `${label}: the plan must contain seven days with a matching Num`;
  const ids = plan.Days.map((day: any) => day?.ID);
  if (ids.some((id: unknown) => typeof id !== 'number' || !Number.isInteger(id)) || [...ids].sort((a, b) => a - b).join() !== '1,2,3,4,5,6,7') {
    return `${label}: days must be Monday to Sunday (IDs 1–7), each exactly once`;
  }
  if ('Enabled' in plan && enabled(plan.Enabled) === null) return `${label}: Enabled must be on or off`;
  for (const day of plan.Days) {
    const slots = day.TimeSectionInfos;
    if (!Array.isArray(slots) || day.Num !== slots.length) return `${label}, day ${day.ID}: Num must match the number of time slots`;
    const active: Array<[number, number]> = [];
    for (const slot of slots) {
      if (!slot || typeof slot !== 'object') return `${label}, day ${day.ID}: invalid time slot`;
      const hasEnabled = Object.prototype.hasOwnProperty.call(slot, 'Enabled');
      if ((hasEnabled || requireSlotEnabled) && enabled(slot.Enabled) === null) return `${label}, day ${day.ID}: each slot's Enabled must be on or off`;
      const begin = timeSeconds(slot.Begin), end = timeSeconds(slot.End);
      if (begin === null || end === null) return `${label}, day ${day.ID}: use valid HH:MM:SS times`;
      if (begin === 86400 && end === 86400) continue; // The camera's unused-slot marker.
      if (begin >= end) return `${label}, day ${day.ID}: the end must follow the start; split overnight times at midnight`;
      if (!hasEnabled || enabled(slot.Enabled) === true) active.push([begin, end]);
    }
    active.sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < active.length; i++) {
      if (active[i][0] < active[i - 1][1]) return `${label}, day ${day.ID}: active time slots must not overlap`;
    }
  }
  return null;
}

/** Only the known schedule pages are inspected; unrelated camera pages retain
 * their existing same-shape validation. */
export function validateSetting(key: string, data: any): string | null {
  if (key.endsWith('Plan')) return validWeek(data, 'Schedule', false);
  if (key !== 'intrusionLink') return null;
  if (!Array.isArray(data?.Actions)) return 'Intrusion actions must be a list';
  if (data.Num !== data.Actions.length) return 'Intrusion actions: Num must match the action count';
  const scheduled = data.Actions.filter((action: any) => action?.ActID === 28 || action?.ActID === 29);
  if (new Set(scheduled.map((action: any) => action.ActID)).size !== scheduled.length) return 'Scheduled light and sound actions must each appear at most once';
  for (const action of scheduled) {
    const label = action.ActID === 28 ? 'Sound schedule' : 'Light schedule';
    if (enabled(action.Enabled) === null) return `${label}: Enabled must be on or off`;
    if (action.ActParam?.TimeMode !== 0 && action.ActParam?.TimeMode !== 1) return `${label}: the schedule mode must be explicitly 0 (weekly) or 1 (day/night)`;
    const plan = action.ActID === 28 ? action.ActParam.AudioCustomInfo : action.ActParam.LightCustomInfo?.LightWeekPlanInfo;
    const error = validWeek(plan, label, true);
    if (error) return error;
  }
  return null;
}
