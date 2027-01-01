/* Unit swaps on the Fix list (James, 1 Jan 2027: "What if it did write to it the way I want it done all the time! My way
   every time.", then "A"). The mHelp API has no way to move a unit between sites, so COS keeps its own record of each swap
   (from a Service swap in Tech Check, or logged here), follows it on the holiday lists by itself, and lists what still has
   to be changed in mHelp by hand. Pure words only: the board draws them, the server decides everything. */

export type UnitSwap = {
  id: number; old: string; new: string; site: string | null; source: 'techcheck' | 'cos'; note: string | null; by: string; at: string;
  cancelledAt: string | null; cancelledBy: string | null; newAt: string | null; oldAt: string | null;
  mhelp: 'done' | 'to_fix' | 'unknown'; newIn: boolean; oldOut: boolean;
  /** Why COS will not follow it (the server decides), the router location check, and whether the Board moves the units. */
  conflict?: 'mhelp_new_elsewhere' | 'new_flagged' | 'new_twice' | 'old_twice' | null;
  proof?: 'match' | 'unsure' | 'far' | 'none'; km?: number | null; follow?: boolean;
};

export type SwapWords = {title: string; state: string; tone: 'up' | 'warn' | 'down' | 'quiet'; todo: string[]; meta: string};

/** What one swap card says. `todo` is what to change in mHelp, one line a change, never an address or an IP. */
export function swapWords(s: UnitSwap, when: (at: string) => string): SwapWords {
  const title = s.old + ' → ' + s.new;
  const meta = [s.site || 'Site not known', (s.source === 'techcheck' ? 'Tech Check swap by ' : 'Logged by ') + s.by, when(s.at)].join(' · ');
  if (s.cancelledAt) return {title, state: 'Taken back' + (s.cancelledBy ? ' by ' + s.cancelledBy : ''), tone: 'quiet', todo: [], meta};
  if (s.mhelp === 'done') return {title, state: 'mHelp is up to date', tone: 'up', todo: [], meta};
  const stop = stopWords(s);
  if (stop) return {title, state: 'COS is not following this swap', tone: 'warn', todo: [stop], meta};
  if (s.mhelp === 'unknown') return {title, state: 'Fix in mHelp: check both units', tone: 'warn', meta,
    todo: [s.old + ' was not in the field in mHelp when this was logged, so COS cannot tell which site. Put ' + s.new +
      ' on the site it went to and take ' + s.old + ' off it.']};
  const todo: string[] = [];
  if (s.newIn) todo.push('Put ' + s.new + ' on ' + s.site + (s.newAt ? ' (mHelp has it at ' + s.newAt + ')' : ' (mHelp has it in the shop)') + '.');
  if (s.oldOut) todo.push('Take ' + s.old + ' off ' + s.site + ' (back to the shop, or wherever it went).');
  const proof = s.proof === 'match' ? ' · Router location matches' : '';
  return {title, state: s.follow ? 'Fix in mHelp · the Board already shows it' : 'Fix in mHelp', tone: 'down', todo, meta: meta + proof};
}

/** Why COS will not follow a swap, in one line with what to do, or '' when nothing stops it. */
export function stopWords(s: UnitSwap): string {
  if (s.cancelledAt) return '';
  switch (s.conflict) {
    case 'mhelp_new_elsewhere': return 'mHelp has ' + s.new + ' at ' + (s.newAt || 'another site') + '. If it really went to ' + (s.site || 'this site') +
      ', log the swap that took it from there first, or fix mHelp. If it did not, take this one back.';
    case 'new_flagged': return 'mHelp marks ' + s.new + ' do not use or missing. Fix that in mHelp, or take this swap back.';
    case 'new_twice': return s.new + ' is also logged going in on another swap. Take back the wrong one.';
    case 'old_twice': return s.old + ' is also logged coming out on another swap. Take back the wrong one.';
  }
  if (s.proof === 'far') return s.new + "'s router last reported about " + (s.km != null ? Math.round(s.km) + ' km' : 'a long way') +
    ' from where ' + s.old + ' was. Check where ' + s.new + ' really is, and take this back if it is wrong.';
  return '';
}

/** What the Board does with the swaps: each unit a swap moves, by its squashed name, to Shop (out) or to the swap's site (in).
    Only swaps the server marks `follow`; a unit on two of them takes the newest. */
export type SwapMove = {role: 'in' | 'out'; swap: UnitSwap};
export function swapMoves(list: UnitSwap[] | null | undefined, key: (name: string) => string): Map<string, SwapMove> {
  const out = new Map<string, SwapMove>();
  const follow = (list || []).filter(s => s.follow === true && !s.cancelledAt && s.mhelp === 'to_fix' && s.site)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  for (const s of follow) {
    if (s.oldOut) out.set(key(s.old), {role: 'out', swap: s}); else out.delete(key(s.old));
    if (s.newIn) out.set(key(s.new), {role: 'in', swap: s}); else out.delete(key(s.new));
  }
  return out;
}

/** Open ones first (to fix, then not known), then done, then taken back; newest first inside each. */
export function swapOrder(list: UnitSwap[]): UnitSwap[] {
  const rank = (s: UnitSwap) => s.cancelledAt ? 3 : s.mhelp === 'to_fix' ? 0 : s.mhelp === 'unknown' ? 1 : 2;
  return list.slice().sort((a, b) => rank(a) - rank(b) || Date.parse(b.at) - Date.parse(a.at));
}

/** How many still need a change in mHelp. */
export const swapsToFix = (list: UnitSwap[]) => list.filter(s => !s.cancelledAt && s.mhelp !== 'done').length;

/** A unit name as a person types it, checked before the server checks it again. */
export const unitTyped = (v: string) => /^[A-Za-z0-9][A-Za-z0-9 .#()_-]{2,59}$/.test(v.trim()) && /[0-9]/.test(v);

export const UNIT_SWAP_CSS = `
.uswap{margin:0 0 12px;padding:12px 14px;border:1px solid rgba(242,214,128,.35);border-radius:14px;background:#0f0f10}
.uswap h4{margin:0 0 4px;font-size:15px;color:#f2d680}
.uswap .uswhy{margin:0 0 10px;font-size:13px;color:#c9c3b3}
.uswap form{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0 0 10px}
.uswap form label{display:grid;gap:4px;font-size:12px;color:#c9c3b3}
.uswap form input{min-height:40px;padding:8px 10px;border-radius:10px;border:1px solid #5b5340;background:#000;color:#fff;font-size:15px}
.uswap form .usnote{grid-column:1/-1}
.uswap form .usgo{grid-column:1/-1;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.uswap .uslist{display:grid;gap:8px}
.uswap .usc{padding:10px 12px;border-radius:12px;border:1px solid #2c2a25;background:#151515}
.uswap .usc.down{border-left:4px solid #e3262d}.uswap .usc.warn{border-left:4px solid #edc27b}
.uswap .usc.up{border-left:4px solid #3fb871}.uswap .usc.quiet{opacity:.7}
.uswap .ust{display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}
.uswap .ust strong{font-size:15px}.uswap .uss{font-size:12px;font-weight:700}
.uswap .usc.down .uss{color:#ff8a8a}.uswap .usc.warn .uss{color:#edc27b}.uswap .usc.up .uss{color:#7fe0a3}
.uswap .usm{font-size:12px;color:#a9a393;margin-top:2px}
.uswap .usc ol{margin:6px 0 0 18px;padding:0;font-size:13px}
.uswap .usc .frow{margin-top:8px}
@media (max-width:620px){.uswap form{grid-template-columns:1fr}}
`;
