/* What a down unit most likely needs, in one line, before anyone drives out (James, 12 Dec 2026: "Fix how the InHand
   routers help us as a company to do work"; "You pick. Be the manager").

   The router is the cheapest witness COS has. When a unit's cameras are down:
   - router off too  -> the whole unit is dark: power, SIM or signal. A camera will not fix it.
   - router still on -> the unit has power and signal: the fault is behind the router (camera power, switch, cabling).
   Two or more units down at one site with their routers off is almost always site power.

   Pure. It reads what the board already holds and decides nothing about Up or Down. A router reading is a hint, never
   proof the cameras work, so every line says "likely". */

export type PlanFacts = {
  /** Fresh router reading: "on", "off", or "" when there is none or it is too old to trust. */
  router: 'on' | 'off' | '';
  /** Battery percent when Victron has a live reading under 20, else null. */
  lowBattery: number | null;
  /** Nights of the last 7 the router dropped and came back after sunrise. */
  nightDrops: number;
  /** Other units down at the same site right now. */
  siteMatesDown: number;
};

/** `next` is a whole sentence: what to bring, or what to check first. */
export type Plan = {likely: string; next: string};

export function downPlan(f: PlanFacts): Plan {
  if (f.lowBattery !== null) return {
    likely: 'Likely out of power: battery at ' + f.lowBattery + '%.',
    next: 'Bring a charged battery. Check the panel and the charge controller.',
  };
  if (f.router === 'off') {
    if (f.siteMatesDown > 0) return {
      likely: 'Likely site power: router off too, and ' + f.siteMatesDown + ' more unit' + (f.siteMatesDown === 1 ? '' : 's') + ' down at this site.',
      next: 'Check the site power first, then bring a battery or power lead.',
    };
    if (f.nightDrops >= 2) return {
      likely: 'Likely power: router off too, and it dropped overnight on ' + f.nightDrops + ' of the last 7 days.',
      next: 'Bring a charged battery. Check the panel.',
    };
    return {
      likely: 'Likely power, SIM or signal: the router is off too.',
      next: 'Bring a battery or power lead, a spare SIM and a spare router. A camera will not fix this.',
    };
  }
  if (f.router === 'on') return {
    likely: 'Likely behind the router: it is on, the cameras are not.',
    next: 'Bring a spare camera, a switch and patch cables. Check camera power.',
  };
  if (f.siteMatesDown > 0) return {
    likely: 'Likely site power: ' + f.siteMatesDown + ' more unit' + (f.siteMatesDown === 1 ? '' : 's') + ' down at this site (no router reading).',
    next: 'Check the site power first.',
  };
  return {likely: 'No router reading to narrow it down.', next: 'Start with site power.'};
}

/** The one line a row or an alert card shows. */
export const planLine = (p: Plan) => p.likely + ' ' + p.next;
