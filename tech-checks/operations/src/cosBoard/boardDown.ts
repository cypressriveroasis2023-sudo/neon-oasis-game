// @ts-nocheck
/* Down alerts (James, Sun 6 Dec 2026: "I want something to be able to use this info on COS. This would be helpful.").

   The down-unit email watch (Tech Check cos-down-unit-email, every minute) checks each field unit from the COS cloud
   and emails the customer (110 V units) or IT (solar units) when a unit is really down: two failed checks five minutes
   apart, mHelp tickets read first. This turns its answer (cos-down-alerts) into what the Down alerts tab shows:
   who is down, what was emailed and to whom, what is held and why, and which units keep dropping.

   Pure: reads the answer, decides nothing, sends nothing. Every time is shown by the board's own clock words. */

const arr = v => Array.isArray(v) ? v : [];
const rows = v => arr(v).filter(x => x && typeof x === "object");
const str = v => typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
const ms = v => { const t = typeof v === "string" ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : 0; };
const emails = v => arr(v).map(str).filter(e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));

/** How long, in plain words: "45 min", "3 h 10 min", "2 days 4 h". */
export function span(fromMs, toMs){
  if(!fromMs || !toMs || toMs < fromMs) return "";
  const m = Math.round((toMs - fromMs) / 60000);
  if(m < 60) return m + " min";
  const h = Math.floor(m / 60), r = m % 60;
  if(h < 24) return h + " h" + (r ? " " + r + " min" : "");
  const d = Math.floor(h / 24), rh = h % 24;
  return d + " day" + (d === 1 ? "" : "s") + (rh ? " " + rh + " h" : "");
}

/** The watch's own mode, in words. Dry run copies go to valarm@ (James, 6 Dec). */
export function modeWords(mode){
  if(mode === "live") return {tone: "live", title: "Live", text: "Emails go to customers and IT as shown."};
  if(mode === "dry_run") return {tone: "dry", title: "Dry run", text: "Nothing goes to customers or IT yet. Every email goes to valarm@camerasonsite.com instead, with who it would have gone to in the subject."};
  return {tone: "off", title: "Off", text: "The watch is switched off. Nothing is checked or emailed."};
}

/** What happened to the customer email for one outage. */
export function customerWords(o, live){
  const s = str(o && o.customerState), group = str(o && o.group), route = str(o && o.route);
  const would = live ? "" : " (dry run)";
  if(s === "not_customer" || group === "internal") return {tone: "info", text: (route === "SOLAR DOWN" ? "Solar unit: " : "") + "IT is told, not the customer" + (o && o.internalSent ? " · IT email sent" + would : "")};
  if(s === "sent") return {tone: "ok", text: "Customer emailed" + would};
  if(s === "held_hours") return {tone: "warn", text: "Customer email waiting: outside 7 AM to 7 PM"};
  if(s === "waiting_ticket") return {tone: "warn", text: "Customer email waiting: reading this unit's mHelp tickets first"};
  if(s === "held_ticket") return {tone: "warn", text: "Customer email held: open mHelp ticket already"};
  if(s === "held_ticket_unknown") return {tone: "bad", text: "Customer email held: mHelp tickets could not be read"};
  if(s === "held_cap") return {tone: "bad", text: "Customer email held: too many down at once (checked by hand first)"};
  return {tone: "info", text: "No email decision yet"};
}

/** The last check, in words. The watch only opens a connection to the unit's IP on 443, then 80. */
export function checkWords(result){
  const r = str(result);
  if(!r) return "";
  if(/^answered/i.test(r)) return "Answered the last check";
  if(/no IP on file/i.test(r)) return "No IP saved, so it cannot be checked";
  if(/unreachable/i.test(r)) return "No route to the unit's IP (router or SIM)";
  if(/timeout/i.test(r)) return "No answer from the unit's IP";
  return r.replace(/^no_answer:\s*/i, "No answer: ");
}

const KIND = {down: "Down", back: "Back online", internal_down: "Down (to IT)", internal_back: "Back online (to IT)", internal_note: "Held note"};

/** The whole tab. `data` is cos-down-alerts' answer; `nowMs` is the board's clock. */
export function downView(data, nowMs = Date.now()){
  const d = data && typeof data === "object" ? data : {};
  const mode = str(d.mode) || "off", live = mode === "live";
  const down = rows(d.down).map(o => {
    const since = ms(o.since);
    return {
      unit: str(o.unit) || str(o.key), key: str(o.key), site: str(o.site), city: str(o.city), customer: str(o.customer),
      since, confirmed: ms(o.confirmed), forHow: span(since, nowMs), route: str(o.route), cls: str(o.cls),
      to: emails(o.to), cc: emails(o.cc), customer_: customerWords(o, live),
      lastAnswer: ms(o.lastAnswer), lastCheck: ms(o.lastCheck), check: checkWords(o.lastResult),
    };
  });
  const checking = rows(d.checking).map(o => ({unit: str(o.unit) || str(o.key), key: str(o.key), since: ms(o.since), lastAnswer: ms(o.lastAnswer), check: checkWords(o.lastResult)}));
  const standing = rows(d.standing).map(o => ({unit: str(o.unit) || str(o.key), key: str(o.key), lastAnswer: ms(o.lastAnswer), check: checkWords(o.lastResult)}));
  const repeat = rows(d.repeat).map(o => ({unit: str(o.unit) || str(o.key), key: str(o.key), times: Number(o.times) || 0, last: ms(o.last), site: str(o.site)}))
    .filter(o => o.times >= 3);
  const recent = rows(d.recent).map(o => {
    const started = ms(o.started), closed = ms(o.closed);
    return {unit: str(o.unit) || str(o.key), key: str(o.key), site: str(o.site), started, closed, open: !closed,
      lasted: span(started, closed || nowMs), route: str(o.route)};
  });
  const sent = rows(d.emails).map(e => ({
    at: ms(e.at), unit: str(e.unit) || str(e.key), key: str(e.key), kind: KIND[str(e.kind)] || str(e.kind), state: str(e.state),
    to: emails(e.to), cc: emails(e.cc), bcc: emails(e.bcc), deliveredTo: emails(e.deliveredTo), subject: str(e.subject),
    dry: str(e.mode) !== "live",
  }));
  const today = d.today && typeof d.today === "object" ? d.today : {};
  const flapKeys = new Set(repeat.map(r => r.key));
  for(const u of down) u.repeat = flapKeys.has(u.key);
  return {
    at: ms(d.at), mode: modeWords(mode), live,
    counts: {down: down.length, checking: checking.length, standing: standing.length, repeat: repeat.length,
      downToday: Number(today.down) || 0, backToday: Number(today.back) || 0, emailsToday: Number(today.emails) || 0},
    down, checking, standing, repeat, recent, emails: sent,
  };
}

/** The tab's label (short, so the tab row still fits a phone): the number is units down now plus units that keep dropping, so it is never 0 while one flaps. */
export function tabLabel(view){
  if(!view) return "Alerts";
  const n = view.counts.down + view.repeat.filter(r => !view.down.some(d => d.key === r.key)).length;
  return n ? "Alerts " + n : "Alerts";
}
