// cos-down-unit-email: one scheduled run. Everything it touches comes in through `deps`, so the tests run it whole.
//
// A unit counts as DOWN (James, 3 Dec): the first time Tech Check shows every camera on it offline, check its IP from
// the cloud right away (TCP connect, 443 then 80; no sign-in, no device API). Check again >= 5 minutes later. Only when
// BOTH get no answer is it down. Any answer means no email. A check that errors or cannot run is Unknown, never down.
// A unit the cloud has never reached (firewall ignores us) is Unknown too, and the dry-run digest lists it.
import {classify, isOpen, isPickupOrSwap, customerBackMail, customerDownMail, ctDay, forMode, inCustomerWindow, internalBackMail, internalDownMail, readConfig,
  routeFor, siteKeyOf, ticketState, unitKeyOf, UNIT_CATEGORIES, JAMES, IT,
  type Cls, type Config, type Item, type Mail, type ProbeOutcome, type Route, type Ticket, type TicketState} from './rules.ts';

export type Check = {at: string; outcome: ProbeOutcome; detail: string};
export type UnitState = {unit_key: string; product_id: string; label: string; state: 'up' | 'pending' | 'down' | 'unknown' | 'baseline_down' | 'out_of_scope';
  pending_since: string | null; last_answer_at: string | null; last_probe_at: string | null; last_probe_result: string | null;
  site_key: string | null; site_since: string | null; placement: string | null; outage_id: string | null; checks: Check[]; reason: string | null};
export type Outage = {id: string; unit_key: string; product_id: string; label: string; started_at: string; confirmed_at: string; cls: Cls; why: string;
  route: Route; customer_state: 'not_customer' | 'sent' | 'held_hours' | 'held_ticket' | 'held_ticket_unknown' | 'waiting_ticket' | 'held_cap';
  internal_sent: boolean; closed_at: string | null; back_state: 'none' | 'pending_window' | 'sent' | 'not_needed';
  facts: {unit: string; category: string; customer: string; site: string; city: string; contactName: string | null; recorder: boolean}};
export type TcUnit = {key: string; name: string; ips: string[]; cams: number; offlineFresh: number; routerOnline: boolean | null};
export type Roster = {fresh: boolean; reason?: string; items: Item[]; contacts: Array<{customerId: string; name: string | null; email: string | null}>;
  tickets: Ticket[]; ticketsKnown: boolean; ticketCovered?: string[]; ticketChecked?: Record<string, string>};
export type LogRow = {unit_key: string | null; product_id: string | null; kind: 'check' | 'decision' | 'email' | 'run'; decision: string;
  detail: Record<string, unknown>; mode: string; at: string};
export type Deps = {
  now: () => Date;
  load: () => Promise<{config: Record<string, unknown>; units: UnitState[]; outages: Outage[]}>;
  roster: (want: string[]) => Promise<Roster>;
  techcheck: () => Promise<TcUnit[]>;
  probe: (ip: string, port: number) => Promise<{ok: boolean; error?: string}>;
  claim: (outageId: string, kind: string, mode: string, mail: Mail, recipients: Mail) => Promise<boolean>;
  finish: (outageId: string, kind: string, state: 'sent' | 'failed' | 'review', gmailId: string | null, error: string | null) => Promise<void>;
  send: (mail: Mail, id: string) => Promise<string>;
  save: (p: {units: UnitState[]; outages: Outage[]; log: LogRow[]}) => Promise<void>;
};

const iso = (d: Date) => d.toISOString();
const ms = (s: string | null) => s ? Date.parse(s) : NaN;

export async function probeUnit(ips: string[], cfg: Config, probe: Deps['probe'], now: Date): Promise<Check> {
  const at = iso(now);
  if (!ips.length) return {at, outcome: 'error', detail: 'no IP on file'};
  if (ips.length > 1) return {at, outcome: 'error', detail: 'cameras disagree on the IP'};
  const parts: string[] = [];
  try {
    for (const port of cfg.ports) {
      const r = await probe(ips[0], port);
      if (r.ok) return {at, outcome: 'answered', detail: [...parts, port + ' connected'].join(', ')};
      if (r.error === 'refused' && cfg.refused_counts_as_answer) return {at, outcome: 'answered', detail: [...parts, port + ' refused (host answered)'].join(', ')};
      if (r.error === 'error') return {at, outcome: 'error', detail: [...parts, port + ' check could not run'].join(', ')};
      parts.push(port + ' ' + (r.error || 'no answer'));
    }
  } catch { return {at, outcome: 'error', detail: [...parts, 'check could not run'].join(', ')}; }
  return {at, outcome: 'no_answer', detail: parts.join(', ')};
}

export async function runOnce(d: Deps) {
  const now = d.now(), at = iso(now);
  const raw = await d.load();
  const loaded = {...raw, units: raw.units.map(u => ({...u, checks: [...u.checks]}))};
  const cfg = readConfig(loaded.config);
  const log: LogRow[] = [];
  const L = (unit_key: string | null, product_id: string | null, kind: LogRow['kind'], decision: string, detail: Record<string, unknown> = {}) =>
    log.push({unit_key, product_id, kind, decision, detail, mode: cfg.mode, at: iso(d.now())});
  const itFirst = cfg.mode === 'it_first';
  const cutover = ms(cfg.it_first_since);
  if (cfg.mode === 'off' || (itFirst && (!Number.isFinite(cutover) || cutover > now.getTime()))) return {mode: 'off', sent: 0};
  if (itFirst) for (const u of loaded.units) {
    if (u.state === 'pending' && !(ms(u.pending_since) >= cutover))
      Object.assign(u, {state: 'up', pending_since: null, checks: []});
  }

  // Inputs must be current, or nothing is decided this run.
  let roster: Roster, tc: TcUnit[];
  // Units about to be emailed go to the front of the mHelp ticket read (James: always check mHelp tickets first).
  // Only until the unit's tickets have been read since it went down (a long outage does not take a read slot every run).
  const waiting = new Set(loaded.outages.filter(o => !o.closed_at && (o.customer_state === 'waiting_ticket' || o.customer_state === 'held_ticket_unknown')).map(o => o.unit_key));
  const want = loaded.units.filter(u => (u.state === 'pending' || (u.state === 'down' && waiting.has(u.unit_key))) && /^[1-9][0-9]{0,14}$/.test(u.product_id || ''))
    .map(u => u.product_id).slice(0, 20);
  try { [roster, tc] = await Promise.all([d.roster(want), d.techcheck()]); }
  catch (e) { L(null, null, 'run', 'inputs_unavailable', {error: String((e as Error).message).slice(0, 200)}); await d.save({units: [], outages: [], log}); return {mode: cfg.mode, stopped: 'inputs_unavailable'}; }
  if (!roster.fresh) { L(null, null, 'run', 'inputs_not_current', {reason: roster.reason || 'mHelp read not current'}); await d.save({units: [], outages: [], log}); return {mode: cfg.mode, stopped: 'inputs_not_current'}; }

  const states = new Map(loaded.units.map(u => [u.unit_key, u]));
  const outages = new Map(loaded.outages.map(o => [o.id, o]));
  const tcByKey = new Map<string, TcUnit>();
  for (const t of tc) tcByKey.set(t.key, t);
  const classes = classify(roster.items, roster.tickets, cfg.class_overrides);
  const contacts = new Map<string, {name: string | null; emails: string[]}>();
  for (const c of roster.contacts) { const x = contacts.get(c.customerId) || {name: c.name, emails: []}; if (c.email) x.emails.push(c.email); contacts.set(c.customerId, x); }
  const touched = new Set<string>();
  // Tickets are known for a unit only once the census has read that unit's own ticket list.
  const covered = new Set(roster.ticketCovered || []);
  const rosterKeys = new Set(roster.items.filter(i => UNIT_CATEGORIES.has(i.category)).map(i => unitKeyOf(i.label)).filter(Boolean) as string[]);
  const jobs: Array<{outage: Outage; kind: 'down' | 'back' | 'internal_down' | 'internal_back' | 'internal_note'; mail: Mail; customer: boolean}> = [];

  const factsOf = (i: Item, t: TcUnit | undefined) => ({unit: i.label, category: i.category, customer: i.customer, site: i.street || i.customer,
    city: i.city, contactName: contacts.get(i.customerId)?.name || null, recorder: t?.routerOnline === true});
  const downFacts = (o: Outage, st: UnitState, tk: TicketState, note?: string) => ({...o.facts, productId: o.product_id, cls: o.cls, why: o.why,
    since: new Date(o.started_at), confirmedAt: new Date(o.confirmed_at), checks: st.checks.map(c => ({at: new Date(c.at), outcome: c.outcome, detail: c.detail})), tickets: tk, note});

  /** The customer email for a confirmed 110 outage, or the reason it is held. Internal notes go any time. */
  const heldCopy = (o: Outage, st: UnitState, tk: TicketState) => {
    const m = customerDownMail(downFacts(o, st, tk), o.route, cfg);
    return '\n--- The customer email that is held (would go to ' + m.to.join(', ') + (m.cc.length ? '; Cc ' + m.cc.join(', ') : '') + ') ---\nSubject: ' + m.subject + '\n\n' + m.body;
  };
  function itNotice(o: Outage, st: UnitState, tk: TicketState): Mail {
    const ticket = !tk.known ? 'mHelp ticket status is unverified. Check mHelp before creating a service ticket.'
      : tk.open.length ? 'Use the existing mHelp ticket(s) ' + tk.open.map(t => '#' + t.number).join(', ') + '; do not open a duplicate.'
      : 'No open mHelp ticket was found. Please create a service ticket and reply with the ticket number.';
    const contact = o.cls === '110' ? 'Reply with the verified customer contact name and email for this exact site, plus any findings.'
      : 'Internal investigation only. No customer contact requested; confirm the power type if unclear.';
    const draft = internalDownMail({...downFacts(o, st, tk), contactName: null}, 'COS OFFLINE',
      [ticket, contact, 'No customer email was sent.'].join('\n'));
    return {...draft, to: [IT], bcc: [JAMES], subject: '[COS OFFLINE] ' + (o.label + ' | ' + o.facts.site).replace(/[\r\n]+/g, ' ')};
  }
  function queueItNotice(o: Outage, st: UnitState, tk: TicketState) {
    if (!tk.known && now.getTime() - ms(o.confirmed_at) < 60 * 60000) {
      o.customer_state = 'waiting_ticket';
      return;
    }
    o.customer_state = 'not_customer';
    jobs.push({outage: o, kind: 'internal_down', customer: false, mail: itNotice(o, st, tk)});
  }
  function customerStep(o: Outage, st: UnitState, tk: TicketState) {
    if (itFirst) return;
    if (tk.known && tk.hold) {
      if (o.customer_state !== 'held_ticket') {
        o.customer_state = 'held_ticket';
        jobs.push({outage: o, kind: 'internal_note', customer: false, mail: {...internalDownMail(downFacts(o, st, tk), 'HELD: open ticket #' + tk.hold.number,
          'Customer email HELD: open ticket #' + tk.hold.number + ' opened ' + tk.hold.created.slice(0, 10) + ' (under ' + cfg.ticket_hold_days + ' days).' + heldCopy(o, st, tk)), to: [IT], bcc: [JAMES]}});
      }
      return;
    }
    if (!tk.known && cfg.ticket_unknown_policy === 'hold') {
      // The unit is first in line for the next ticket read (every 30 min): wait quietly up to an hour for it.
      if (now.getTime() - ms(o.confirmed_at) < 60 * 60000) { if (o.customer_state !== 'held_ticket_unknown') o.customer_state = 'waiting_ticket'; return; }
      if (o.customer_state !== 'held_ticket_unknown') {
        o.customer_state = 'held_ticket_unknown';
        jobs.push({outage: o, kind: 'internal_note', customer: false, mail: {...internalDownMail(downFacts(o, st, tk), 'HELD: ticket check unavailable',
          'Customer email HELD: mHelp tickets for this unit have not been read since it went down, so COS cannot tell whether the customer was already called. It goes once they are read and show no open ticket.' + heldCopy(o, st, tk)), to: [IT], bcc: [JAMES]}});
      }
      return;
    }
    if (!inCustomerWindow(now, cfg)) { o.customer_state = 'held_hours'; return; }
    jobs.push({outage: o, kind: 'down', customer: true, mail: customerDownMail(downFacts(o, st, tk), o.route, cfg)});
  }

  // Background reachability: a unit the cloud has never reached would always look down from here.
  const baseline: Array<{st: UnitState; t: TcUnit}> = [];
  // Tech Check names some solar-compatible Spotters "SOLARSPOTTER 285"; mHelp calls them "Spotter 285 - SOLAR COMPATIBLE".
  // Only when mHelp has no Solar Spotter of that number (Spotter 023 is not Solar Spotter 023).
  const tcFor = (i: Item, key: string) => tcByKey.get(key) ?? (key.startsWith('SPOTTER:') && /solar\s*compatible|HDC\dS\b/i.test(i.label) && !rosterKeys.has('SOLAR ' + key) ? tcByKey.get('SOLAR ' + key) : undefined);

  // Every check this run needs is made first, 8 at a time, so a run with many units down stays short.
  const need = new Map<string, string[]>();
  for (const i of roster.items) {
    if (!UNIT_CATEGORIES.has(i.category) || i.placement !== 'FIELD' || i.lifecycle !== 'UNFLAGGED') continue;
    const key = unitKeyOf(i.label), t = key ? tcFor(i, key) : undefined, prev = key ? states.get(key) : undefined;
    if (!key || !t || !prev || need.has(key)) continue;
    if (roster.tickets.some(x => x.equipmentId === i.productId && isOpen(x) && isPickupOrSwap(x))) continue; // out of scope below
    const off = t.cams > 0 && t.offlineFresh === t.cams;
    if ((prev.state === 'up' && off) || (prev.state === 'unknown' && off && !(ms(prev.last_probe_at) > now.getTime() - 15 * 60000))
      || (prev.state === 'pending' && off && now.getTime() - ms(prev.pending_since) >= cfg.recheck_minutes * 60000) || prev.state === 'down') need.set(key, t.ips);
  }
  const probed = new Map<string, Check>();
  await pool([...need.entries()], 8, async ([key, ips]) => { probed.set(key, await probeUnit(ips, cfg, d.probe, d.now())); });
  const checkOf = (key: string): Check => probed.get(key) || {at: iso(d.now()), outcome: 'error', detail: 'check was not run this time'};

  for (const i of roster.items) {
    if (!UNIT_CATEGORIES.has(i.category)) continue;
    const key = unitKeyOf(i.label);
    if (!key || touched.has(key)) continue;
    touched.add(key);
    const t = tcFor(i, key);
    const prev = states.get(key);
    const site = siteKeyOf(i.customerId, i.street, i.zip);
    const st: UnitState = prev ? {...prev, label: i.label, product_id: i.productId} : {unit_key: key, product_id: i.productId, label: i.label, state: 'up',
      pending_since: null, last_answer_at: null, last_probe_at: null, last_probe_result: null, site_key: site, site_since: null, placement: i.placement, outage_id: null, checks: [], reason: null};
    // A move to another site, or out of the shop, restarts the 24 h settling time.
    if (prev && (prev.site_key !== site || (prev.placement !== 'FIELD' && i.placement === 'FIELD'))) st.site_since = at;
    st.site_key = site; st.placement = i.placement;
    states.set(key, st);

    // Tickets are known for a unit only from a read of that unit's own mHelp tickets made after it went down.
    const since = st.pending_since ? ms(st.pending_since) : now.getTime() - 86400000;
    const readAt = roster.ticketChecked ? ms(roster.ticketChecked[i.productId] || null) : NaN;
    const tk = ticketState(i.productId, roster.tickets, roster.ticketsKnown && (roster.ticketChecked ? readAt >= since
      : roster.ticketCovered === undefined || covered.has(i.productId)), now, cfg);
    let out: string | null = null;
    if (i.placement !== 'FIELD') out = 'not in the field';
    else if (i.lifecycle !== 'UNFLAGGED') out = 'mHelp ' + i.lifecycle;
    else if (!t) out = 'no active monitored Tech Check record';
    else if (tk.open.some(isPickupOrSwap)) out = 'open pickup or swap ticket';
    else if (ms(st.site_since) > now.getTime() - 86400000) out = 'moved in the last 24 h';
    if (out) {
      if (st.state !== 'out_of_scope') L(key, i.productId, 'decision', 'out_of_scope', {reason: out});
      if (st.outage_id && outages.get(st.outage_id) && !outages.get(st.outage_id)!.closed_at) { const o = outages.get(st.outage_id)!; o.closed_at = at; o.back_state = 'not_needed'; }
      Object.assign(st, {state: 'out_of_scope', reason: out, outage_id: null, pending_since: null, checks: []});
      continue;
    }
    const tcu = t!;
    const showsOffline = tcu.cams > 0 && tcu.offlineFresh === tcu.cams;
    const cloudSeen = ms(st.last_answer_at) > now.getTime() - cfg.cloud_seen_days * 86400000;
    const record = (c: Check) => {
      st.last_probe_at = c.at; st.last_probe_result = c.outcome + ': ' + c.detail;
      if (c.outcome === 'answered') st.last_answer_at = c.at;
      L(key, i.productId, 'check', c.outcome, {detail: c.detail, state: st.state});
    };
    if (st.state === 'out_of_scope') { st.state = showsOffline ? 'baseline_down' : 'up'; st.reason = null; }

    // First sight of a unit that is already showing offline: no email for an outage that started before we watched.
    if (!prev && showsOffline) { st.state = 'baseline_down'; L(key, i.productId, 'decision', 'baseline_down', {note: 'already offline when first seen'}); continue; }

    switch (st.state) {
      case 'baseline_down':
        if (!showsOffline) { st.state = 'up'; L(key, i.productId, 'decision', 'baseline_cleared'); }
        break;
      case 'up': case 'unknown': {
        if (!showsOffline) { if (st.state === 'unknown') L(key, i.productId, 'decision', 'unknown_cleared'); st.state = 'up'; st.reason = null;
          if (cfg.baseline_per_run && !(ms(st.last_probe_at) > now.getTime() - cfg.baseline_every_hours * 3600000)) baseline.push({st, t: tcu});
          break; }
        // Unknown is checked again every 15 minutes, never every minute.
        if (st.state === 'unknown' && ms(st.last_probe_at) > now.getTime() - 15 * 60000) break;
        const c = checkOf(key); record(c);
        if (c.outcome === 'answered') { st.state = 'up'; st.reason = null; L(key, i.productId, 'decision', 'check1_answered_no_email'); break; }
        if (c.outcome === 'error') { if (st.state === 'unknown' && st.reason === c.detail) break; st.state = 'unknown'; st.reason = c.detail; L(key, i.productId, 'decision', 'unknown', {reason: c.detail}); break; }
        if (!cloudSeen) { const was = st.reason; st.state = 'unknown'; st.reason = 'the COS cloud has not reached this unit in ' + cfg.cloud_seen_days + ' days'; if (was !== st.reason) L(key, i.productId, 'decision', 'unknown', {reason: st.reason}); break; }
        st.state = 'pending'; st.pending_since = c.at; st.checks = [c];
        L(key, i.productId, 'decision', 'check1_failed_wait', {recheck_after_minutes: cfg.recheck_minutes});
        break;
      }
      case 'pending': {
        if (!showsOffline) { st.state = 'up'; st.checks = []; st.pending_since = null; L(key, i.productId, 'decision', 'shows_online_before_check2'); break; }
        if (now.getTime() - ms(st.pending_since) < cfg.recheck_minutes * 60000) break;
        const c = checkOf(key); record(c);
        if (c.outcome === 'answered') { st.state = 'up'; st.checks = []; st.pending_since = null; L(key, i.productId, 'decision', 'check2_answered_no_email'); break; }
        if (c.outcome === 'error') { st.state = 'unknown'; st.reason = c.detail; st.checks = []; L(key, i.productId, 'decision', 'unknown', {reason: c.detail}); break; }
        st.checks.push(c);
        // Both checks failed: one outage, one email per recipient group.
        const k = classes.get(i.productId) || {cls: 'ambiguous' as Cls, why: 'not classified'};
        const route: Route = itFirst ? {group: 'internal', to: [IT], cc: [], bcc: [JAMES], label: 'COS OFFLINE'} : routeFor(k.cls, i.customer, contacts.get(i.customerId)?.emails || [], cfg);
        // Same unit + same first failed check = same outage id, so a run that dies before saving can never make a second outage.
        const o: Outage = {id: key + '@' + st.pending_since, unit_key: key, product_id: i.productId, label: i.label, started_at: st.pending_since!, confirmed_at: c.at,
          cls: k.cls, why: k.why, route, customer_state: route.group === 'customer' ? 'held_hours' : 'not_customer', internal_sent: false, closed_at: null,
          back_state: 'none', facts: factsOf(i, tcu)};
        outages.set(o.id, o); st.state = 'down'; st.outage_id = o.id;
        L(key, i.productId, 'decision', 'confirmed_down', {class: k.cls, why: k.why, route: route.label, checks: st.checks});
        if (itFirst) queueItNotice(o, st, tk);
        else if (route.group === 'internal') {
          jobs.push({outage: o, kind: 'internal_down', customer: false, mail: {...internalDownMail(downFacts(o, st, tk), route.label,
            route.label.startsWith('NO CUSTOMER EMAIL') ? 'No customer email on file. Customer was not emailed.' : 'Customer was not emailed (' + (k.cls === 'solar' ? 'solar' : 'ambiguous') + ').'),
            to: route.to, cc: route.cc, bcc: route.bcc}});
        } else customerStep(o, st, tk);
        break;
      }
      case 'down': {
        const o = st.outage_id ? outages.get(st.outage_id) : undefined;
        if (!o || o.closed_at) { st.state = 'up'; st.outage_id = null; st.checks = []; break; }
        const c = checkOf(key); record(c);
        if (c.outcome === 'answered') {
          o.closed_at = c.at; st.state = 'up'; st.outage_id = null; st.checks = []; st.pending_since = null;
          L(key, i.productId, 'decision', 'back_online', {outage: o.id});
          const backAt = new Date(c.at), site = o.facts.site;
          if (!itFirst && o.internal_sent) jobs.push({outage: o, kind: 'internal_back', customer: false, mail: {...internalBackMail({unit: o.label, site, at: backAt, since: new Date(o.started_at)}, o.route.label), to: [IT], bcc: [JAMES]}});
          if (!itFirst && o.customer_state === 'sent') {
            if (inCustomerWindow(now, cfg)) jobs.push({outage: o, kind: 'back', customer: true, mail: customerBackMail({unit: o.label, site, at: backAt}, o.route)});
            else o.back_state = 'pending_window';
          } else o.back_state = 'not_needed';
          break;
        }
        // Still down and the customer not yet emailed (held for the hours, the cap or a ticket): this run's check is the
        // re-check, so it goes now if nothing holds it any more.
        if (c.outcome === 'no_answer' && o.route.group === 'customer' && o.customer_state !== 'sent') customerStep(o, st, tk);
        // An internal email that failed to send is tried again (the claim never lets one go twice).
        if (itFirst && c.outcome === 'no_answer' && !o.internal_sent && ms(o.started_at) >= cutover && o.route.label === 'COS OFFLINE')
          queueItNotice(o, st, tk);
        else if (!itFirst && c.outcome === 'no_answer' && o.route.group === 'internal' && !o.internal_sent)
          jobs.push({outage: o, kind: 'internal_down', customer: false, mail: {...internalDownMail(downFacts(o, st, tk), o.route.label, 'Customer was not emailed.'), to: o.route.to, cc: o.route.cc, bcc: o.route.bcc}});
        break;
      }
    }
  }

  // Back-online customer emails that waited for the window.
  for (const o of outages.values()) if (!itFirst && o.back_state === 'pending_window' && o.closed_at && inCustomerWindow(now, cfg))
    jobs.push({outage: o, kind: 'back', customer: true, mail: customerBackMail({unit: o.label, site: o.facts.site, at: new Date(o.closed_at)}, o.route)});

  // Background reachability checks, oldest first.
  baseline.sort((a, b) => (ms(a.st.last_probe_at) || 0) - (ms(b.st.last_probe_at) || 0));
  await pool(baseline.slice(0, cfg.baseline_per_run), 8, async ({st, t}) => {
    const c = await probeUnit(t.ips, cfg, d.probe, d.now());
    st.last_probe_at = c.at; st.last_probe_result = c.outcome + ': ' + c.detail;
    if (c.outcome === 'answered') st.last_answer_at = c.at;
    L(st.unit_key, st.product_id, 'check', c.outcome, {detail: c.detail, state: st.state, background: true});
  });

  // Too many customer emails at once means something systemic: hold them all and tell James.
  // Internal down emails count too: a mass outage must not flood IT either.
  const customerDowns = jobs.filter(j => (j.customer && j.kind === 'down') || j.kind === 'internal_down');
  let send = jobs;
  if (customerDowns.length > cfg.max_customer_per_run) {
    for (const j of customerDowns) if (j.kind === 'down') j.outage.customer_state = 'held_cap';
    send = jobs.filter(j => !customerDowns.includes(j));
    L(null, null, 'run', 'customer_cap_hit', {would_send: customerDowns.length, cap: cfg.max_customer_per_run, units: customerDowns.map(j => j.outage.label)});
    const alert: Outage = {...customerDowns[0].outage, id: 'cap-' + ctDay(now)};
    send.push({outage: alert, kind: 'internal_note', customer: false, mail: {to: [JAMES], cc: [], bcc: [], subject: '[DOWN EMAILS HELD] ' + customerDowns.length + ' down emails in one run',
      body: customerDowns.length + ' units confirmed down in one run (cap ' + cfg.max_customer_per_run + '). No down email was sent, to customers or IT. Something systemic may be wrong (an internet or cloud problem). Units: ' + customerDowns.map(j => j.outage.label).join(', ') + '.'}});
  }

  let sent = 0;
  for (const j of send) {
    // Positive allowlist at the send boundary. Legacy customer, recovery and cap messages cannot leave in this mode.
    if (itFirst && (j.kind !== 'internal_down' || j.customer || !(ms(j.outage.started_at) >= cutover) ||
      j.mail.to.length !== 1 || j.mail.to[0] !== IT || j.mail.cc.length !== 0 ||
      j.mail.bcc.length !== 1 || j.mail.bcc[0] !== JAMES)) continue;
    const mail = itFirst ? j.mail : forMode(j.mail, cfg.mode);
    const kind = j.kind === 'internal_note' ? 'internal_note:' + j.outage.customer_state : j.kind;
    let claimed = false;
    try { claimed = await d.claim(j.outage.id, kind, cfg.mode, mail, j.mail); } catch { claimed = false; }
    if (!claimed) { L(j.outage.unit_key, j.outage.product_id, 'email', 'already_sent_or_unclaimed', {kind}); continue; }
    let id: string;
    try { id = await d.send(mail, j.outage.id + '-' + kind.replace(/[^a-z_]/g, '-')); }
    catch (e) {
      const m = String((e as Error).message || e).slice(0, 200), review = /abort|timeout/i.test(m);
      await d.finish(j.outage.id, kind, review ? 'review' : 'failed', null, m).catch(() => undefined);
      L(j.outage.unit_key, j.outage.product_id, 'email', review ? 'review' : 'failed', {kind, error: m});
      continue;
    }
    // Sent. From here nothing may throw: a failed bookkeeping write must never cause a second email.
    {
      await d.finish(j.outage.id, kind, 'sent', id, null).catch(e => L(j.outage.unit_key, j.outage.product_id, 'email', 'finish_failed', {kind, error: String((e as Error)?.message || e).slice(0, 200)})); sent++;
      if (j.kind === 'down') j.outage.customer_state = 'sent';
      if (j.kind === 'internal_down' || (j.kind === 'internal_note' && !j.outage.id.startsWith('cap-'))) j.outage.internal_sent = true;
      if (j.kind === 'back') j.outage.back_state = 'sent';
      L(j.outage.unit_key, j.outage.product_id, 'email', 'sent', {kind, to: j.mail.to, cc: j.mail.cc, bcc: j.mail.bcc, delivered_to: mail.to, subject: mail.subject, gmail_id: id});
    }
  }
  await d.save({units: [...states.values()].filter(u => touched.has(u.unit_key)), outages: [...outages.values()].filter(o => !o.id.startsWith('cap-')), log});
  return {mode: cfg.mode, sent, jobs: send.length, unknown: [...states.values()].filter(u => u.state === 'unknown').map(u => u.label)};
}

async function pool<T>(items: T[], size: number, fn: (x: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({length: Math.min(size, items.length)}, async () => { while (next < items.length) await fn(items[next++]); }));
}
