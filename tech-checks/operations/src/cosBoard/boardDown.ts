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
const alertProductId = v => /^[1-9][0-9]{0,14}$/.test(String(v ?? "")) ? String(v) : "";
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
  if(s === "not_customer" || group === "internal") return {tone: "info", text: (route === "SOLAR DOWN" ? "Solar unit: " : "") + (live ? "IT is told, not the customer" + (o && o.internalSent ? " · IT email sent" : "") : "IT-only route · dry run, no IT or customer email")};
  if(s === "sent") return {tone: "ok", text: live ? "Customer emailed" : "Dry run only; customer not emailed"};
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

// A coverage exception is not automatically a confirmed camera outage.
const COVERAGE_WORDS = {
  roster_stale: ["Inventory feed stale", "Refresh the mHelp roster; no current health claim."],
  identity_or_link_hold: ["Identity / link needs verification", "Verify the exact A# and camera binding. Do not change a name-only match."],
  no_active_camera_feed: ["No active camera feed — urgent", "IT must verify field placement, correct identity and restore monitoring."],
  confirmed_all_repeated_miss: ["Repeated camera endpoint failures", "Provider offline and repeat direct misses. Verify site power and camera operation."],
  confirmed_partial_repeated_miss: ["Some camera endpoints failed repeatedly", "Verify the affected camera channels, not the whole unit."],
  provider_offline_no_recent_picture: ["Camera coverage at risk — urgent", "Provider reports offline; no fresh picture. IT must verify access and actual live video."],
  provider_disagreement_picture_available: ["Provider disagrees with camera picture", "A recent picture exists. Verify monitoring provider connection; do not call this a video outage."],
  evidence_stale: ["Monitoring evidence stale — urgent", "Verify direct camera access and provider status. No definite outage inferred."],
  recon_provider_offline: ["Recon provider reports offline", "IT must verify the individual detector or bridge; do not mark the entire unit offline."],
  recon_evidence_stale: ["Recon evidence stale", "Verify the detector or bridge in Recon. No outage inferred from missing data."]
};
export function fieldCoverage(data, nowMs=Date.now()){
  if(!data || data.contract!=="COS_FIELD_COVERAGE_V1" || !Array.isArray(data.exceptions) ||
    !Number.isSafeInteger(data.total) || data.total<1 || !ms(data.at) || ms(data.at)>nowMs+60000 || nowMs-ms(data.at)>5*60000) return null;
  const counts=data.counts;
  if(!counts || Object.values(counts).some(n=>!Number.isSafeInteger(n)||n<0) ||
    Object.values(counts).reduce((a,b)=>a+b,0)!==data.total) return null;
  const byPid=new Map();
  for(const r of data.exceptions){
    const pid=alertProductId(r.mhelp_product_id), words=COVERAGE_WORDS[r.state];
    if(!pid || !words || byPid.has(pid)) return null;
    byPid.set(pid,{pid,unit:str(r.unit_number),site:str(r.customer),state:r.state,title:words[0],todo:words[1],
      at:ms(r.latest_provider),picture:ms(r.latest_picture),pulse:ms(r.latest_pulse),router: str(r.router_status),routerAt:ms(r.latest_router),
      active:Number(r.active)||0, affected:Math.max(Number(r.pulse_confirmed)||0,Number(r.provider_without_recent_frame)||0,Number(r.recon_offline)||0),
      details:r.state==="identity_or_link_hold"?[]:rows(r.affected_details).filter(x=>Number.isSafeInteger(x.id)&&x.id>0).map(x=>({
        name:str(x.name)||"Camera record "+x.id,provider:str(x.provider),providerAt:ms(x.provider_at),pictureAt:ms(x.picture_at),pictureOk:x.picture_ok===true,direct:x.direct===true?"answered":x.direct===false?"missed":"inconclusive",
        pulseAt:ms(x.pulse_at),health:str(x.health),healthAt:ms(x.health_at)
      })),
      tone: ["provider_disagreement_picture_available","identity_or_link_hold"].includes(r.state)?"warn":"bad"});
  }
  if(byPid.size!==data.total-(counts.no_exception_from_this_guard||0))return null;
  const exceptions=[...byPid.values()].sort((a,b)=>Number(b.tone==="bad")-Number(a.tone==="bad")||a.unit.localeCompare(b.unit,undefined,{numeric:true}));
  const scanAt=ms(data.scan?.checked_at);
  const scanOk=data.scan?.state==="ok" && scanAt>0 && scanAt<=nowMs+60000 && nowMs-scanAt<=10*60000;
  const scanRows=rows(data.scan?.open);
  for(const r of exceptions){
    const found=scanRows.filter(x=>x.pid===r.pid&&x.state===r.state);
    if(found.length===1&&ms(found[0].first_seen)<=nowMs)r.firstSeen=ms(found[0].first_seen);
  }
  return {at:ms(data.at),total:data.total,exceptions,scanAt,scanOk};
}

/** The whole tab. `data` is cos-down-alerts' answer; `nowMs` is the board's clock. */
export function downView(data, nowMs = Date.now()){
  const d = data && typeof data === "object" ? data : {};
  const mode = str(d.mode) || "off", live = mode === "live";
  const down = rows(d.down).map(o => {
    const since = ms(o.since);
    return {
      unit: str(o.unit) || str(o.key), key: str(o.key), productId: alertProductId(o.productId), site: str(o.site), city: str(o.city), customer: str(o.customer),
      since, confirmed: ms(o.confirmed), forHow: span(since, nowMs), route: str(o.route), cls: str(o.cls),
      to: emails(o.to), cc: emails(o.cc), customer_: customerWords(o, live), customerState: str(o.customerState),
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
  const restarts = rows(d.restarts).map(r => ({kind: str(r.kind), unit: str(r.unit), what: str(r.what), at: ms(r.at), sent: r.sent === true,
    answer: str(r.answer), by: str(r.by)})).filter(r => r.unit && r.at).sort((a, b) => b.at - a.at);
  const today = d.today && typeof d.today === "object" ? d.today : {};
  const flapKeys = new Set(repeat.map(r => r.key));
  for(const u of down) u.repeat = flapKeys.has(u.key);
  // The watch is not checking (switched off, or its newest check is old): its list is a snapshot, not "now".
  const newest = Math.max(0, ...down.map(u => u.lastCheck || 0));
  const stale = mode === "off" || (newest > 0 && nowMs - newest > WATCH_STALE_MS) ? {since: newest, off: mode === "off"} : null;
  return {
    at: ms(d.at), mode: modeWords(mode), live, stale, coverage: fieldCoverage(d.coverage,nowMs),
    counts: {down: down.length, checking: checking.length, standing: standing.length, repeat: repeat.length,
      downToday: Number(today.down) || 0, backToday: Number(today.back) || 0, emailsToday: Number(today.emails) || 0},
    down, checking, standing, repeat, recent, emails: sent, restarts,
  };
}

/* ---------- A paused watch is a snapshot (James, 18 Dec 2026: "Why is this showing offline in alerts but online when I click it??") ----------
   The watch was switched off on 16 Dec and its six open outages stayed on the tab as "down now" with a growing timer,
   while two of them (Sniper 148, Spotter 196) had come back. When the watch is off, or has not checked for
   WATCH_STALE_MS, the tab takes "down now" from the Board's live reading instead: see alignWithBoard. */
export const WATCH_STALE_MS = 30 * 60000;
const dayClock = t => new Date(t).toLocaleString("en-US", {timeZone: "America/Chicago", weekday: "short", hour: "numeric", minute: "2-digit"});
/** One line saying the watch is not checking, or "" when it is. */
export function staleWords(view){
  if(!view || !view.stale) return "";
  const since = view.stale.since ? " since " + dayClock(view.stale.since) : "";
  return (view.stale.off ? "The down-unit watch is switched off and has not checked" : "The down-unit watch has not checked") + since + ". Down now comes from the Board.";
}

/** The tab's label (short, so the tab row still fits a phone): the number is units down now plus units that keep dropping, so it is never 0 while one flaps.
 *  While the watch is not checking, the number is the Board's own down count (`boardDown`), or none until the Board has read. */
export function tabLabel(view, boardDown = null){
  if(!view) return "Alerts";
  if(view.stale) return boardDown ? "Alerts " + boardDown : "Alerts";
  const n = view.counts.down + view.repeat.filter(r => !view.down.some(d => d.key === r.key)).length;
  return n ? "Alerts " + n : "Alerts";
}

/* ---------- What needs a decision (James, 6 Dec: "Elegant. Simple to see and understand what I need to make a decision") ----------
   One card per thing a person has to decide, most urgent first. Each card says what is happening in one line and
   what to do in one line. Everything else (emails, history) stays folded away under the cards. */

const DAY_MS = 24 * 3600e3;

/* ---------- Restarts on the cards (James, 17 Dec 2026: "A then b") ----------
   A restart sent from COS (Reset on a camera, recorder or Sniper camera, or the router's Restart) is shown on that
   unit's card, and once it has had time to come back and the unit is still down, the card says to send a tech. */
const squashUnit = s => str(s).toUpperCase().replace(/[^A-Z0-9]/g, "");
/** How long a restart is given before "still down" means it did not help: the router and a recorder take longer. */
export const RESTART_GRACE_MS = {camera: 10 * 60000, avigilon: 10 * 60000, recorder: 15 * 60000, router: 15 * 60000};
const KIND_WORD = {camera: "Camera", avigilon: "Camera", recorder: "Recorder", router: "Router"};
const clockWords = t => new Date(t).toLocaleTimeString("en-US", {timeZone: "America/Chicago", hour: "numeric", minute: "2-digit"});
const thing = r => r.kind === "router" ? "the router" : r.kind === "recorder" ? "the recorder" : str(r.what).split(" / ").pop().replace(/^Avigilon camera on /, "the camera on ") || "a camera";

/** The newest restart sent to this unit since `sinceMs` (when it went down; 0 = any in the list). Pure. */
export function restartFor(view, unit, sinceMs = 0){
  const k = squashUnit(unit);
  if(!view || !k) return null;
  return (view.restarts || []).find(r => r.sent && squashUnit(r.unit) === k && (!sinceMs || r.at >= sinceMs - 60000)) || null;
}
/** One line for the card and, once the restart has had its time and the unit is still down, the Do line. */
export function restartWords(r, stillDown, nowMs = Date.now()){
  if(!r) return null;
  const at = clockWords(r.at), who = r.by && !/^COS test/i.test(r.by) ? " by " + r.by.replace(/@.*$/, "") : "";
  const line = (KIND_WORD[r.kind] || "Camera") + " restarted from COS at " + at + who + (r.kind === "router" ? "" : " (" + thing(r) + ")") + ".";
  const grace = RESTART_GRACE_MS[r.kind] || RESTART_GRACE_MS.camera;
  if(!stillDown) return {line, todo: null};
  if(nowMs - r.at < grace) return {line, todo: "Restarted at " + at + ". Give it until " + clockWords(r.at + grace) + ", then check again."};
  return {line, todo: "Restarted at " + at + " and still down. A restart did not fix it: send a tech."};
}

/** tone: "bad" acts now, "warn" acts today, "info" is handled and only worth knowing. */
export function decisions(view, nowMs = Date.now()){
  if(!view) return [];
  const out = [];
  const repeatKeys = new Set(view.repeat.map(r => r.key));
  for(const r of view.repeat){
    const rs = restartWords(restartFor(view, r.unit, nowMs - DAY_MS) || restartFor(view, r.key, nowMs - DAY_MS), false, nowMs);
    out.push({key: r.key, unit: r.unit, site: r.site, tone: "warn", rank: 1,
      title: "Keeps dropping",
      what: "Down " + r.times + " times in the last 24 hours.",
      todo: "Send a tech to check power and signal at the unit.", restart: rs ? rs.line : ""});
  }
  for(const u of view.down){
    if(repeatKeys.has(u.key)) continue;
    const s = u.customer_ && u.customer_.text || "";
    const long = u.since && nowMs - u.since > DAY_MS;
    const noIp = /No IP saved/.test(u.check);
    let tone = "warn", rank = 2, title = "Down " + (u.forHow || ""), todo = "";
    if(noIp){ tone = "bad"; rank = 0; title = "Can't be checked"; todo = "Save the unit's IP on its card so COS can check it."; }
    else if(/could not be read/.test(s)){ tone = "bad"; rank = 0; todo = "Check this unit's tickets in mHelp. The customer email is held until they are read."; }
    else if(/too many/.test(s)){ tone = "bad"; rank = 0; todo = "Many units went down at once. Check them by hand before any customer is emailed."; }
    else if(/open mHelp ticket/.test(s)){ tone = "info"; rank = 4; todo = "A ticket is already open. Follow the ticket."; }
    else if(/dry run/i.test(s)) todo = "Dry run only. Verify the unit and existing ticket before any outreach.";
    else if(/IT is told/.test(s)){ todo = long ? "Down over a day. Schedule a tech for the solar." : "IT has it. Check the solar and battery if it is not back by tonight."; }
    else if(/outside 7 AM/.test(s)){ tone = "info"; rank = 3; todo = "The customer is emailed at 7 AM. Nothing to do unless you want to call first."; }
    else if(/reading this unit's mHelp tickets/.test(s)){ tone = "info"; rank = 3; todo = "COS is checking mHelp tickets first. The customer email follows within the hour."; }
    else if(/Customer emailed/.test(s)){ todo = long ? "Down over a day. Send a tech." : "Customer is told. Send a tech if it is not back today."; }
    else todo = "Open the unit to see what is wrong.";
    // Down over a day is a decision whatever the email did, unless a ticket already covers it.
    if(long && !noIp && !/open mHelp ticket|could not be read|too many/.test(s)){
      tone = "bad"; rank = 0;
      todo = /outside 7 AM/.test(s) ? "Down over a day. Send a tech. The customer is emailed at 7 AM." : /IT is told/.test(s) ? "Down over a day. Schedule a tech for the solar." : "Down over a day. Send a tech.";
    }
    const rs = restartWords(restartFor(view, u.unit, u.since) || restartFor(view, u.key, u.since), true, nowMs);
    if(rs && rs.todo && !noIp && !/open mHelp ticket/.test(s)) todo = rs.todo;
    out.push({key: u.key, unit: u.unit, site: [u.customer, u.site].filter(Boolean).join(" · "), tone, rank, title,
      what: [u.check, s].filter(Boolean).join(" · "), todo, to: u.to, cc: u.cc, restart: rs ? rs.line : ""});
  }
  if(view.standing.length){
    out.push({key: "standing", unit: view.standing.length + " unit" + (view.standing.length === 1 ? "" : "s") + " already down", site: "", tone: "info", rank: 5,
      title: "Down before the watch", what: view.standing.map(s => s.unit).join(", "),
      todo: "No email goes for these. Fix them or move them to the shop in mHelp.", group: view.standing.map(s => s.unit)});
  }
  return out.sort((a, b) => a.rank - b.rank || String(a.unit).localeCompare(String(b.unit), undefined, {numeric: true}));
}

/* ---------- The Alerts tab and the Board must not contradict each other (James, 12 Dec 2026) ----------
   The watch asks one question: does the unit's IP answer. The Board asks another: are its cameras reporting, and is
   it in the field at all. On 12 Dec the tab told James to send a tech to Solar Spotter 008, which he had moved to the
   shop the day before, and said "5 down now" beside a Board showing 11. This lines the cards up with the Board:

   - a card for a unit the Board has in the shop becomes a quiet note (a shop unit never counts as down);
   - units the Board has down that the watch does not list get one card of their own, so nothing down is missing here.

   Pure. `board.placeOf(unit)` answers "shop", "field" or "" (not found); `board.down` is the Board's down list. */
export function alignWithBoard(cards, board, stale = null){
  const list = Array.isArray(cards) ? cards : [];
  if(!board || typeof board.placeOf !== "function") return list;
  const named = new Set(), backUp = [];
  const out = list.map(c => {
    if(c.group){ for(const n of c.group) named.add(board.keyOf(n)); return c; }
    named.add(board.keyOf(c.unit));
    if(board.placeOf(c.unit) === "shop") return {...c, tone: "info", rank: 6, title: "In the shop on the Board", shop: true,
      todo: "Nothing. The Board has this unit in the shop, so it is not counted as down. It leaves this list when mHelp shows it in the shop too.", to: [], cc: []};
    // A watch that is not checking cannot say a unit is down now. The Board's live reading decides.
    if(stale && typeof board.statusOf === "function" && ["up", "issues"].includes(board.statusOf(c.unit))){ backUp.push(c.unit); return null; }
    return c;
  }).filter(Boolean);
  if(backUp.length){
    out.push({key: "board-up", unit: backUp.length + " back up on the Board", site: "", tone: "info", rank: 5.5,
      title: "Up now", what: backUp.join(", "),
      todo: "Nothing. The watch had " + (backUp.length === 1 ? "this unit" : "these units") + " down when it last checked" + (stale.since ? " (" + dayClock(stale.since) + ")" : "") + ". The Board's live reading shows " + (backUp.length === 1 ? "it" : "them") + " up.",
      group: backUp});
  }
  const missing = (Array.isArray(board.down) ? board.down : []).filter(u => u && u.name && !named.has(board.keyOf(u.name)));
  if(missing.length){
    out.push({key: "board-down", unit: missing.length + " more down on the Board", site: "", tone: "warn", rank: 2.5,
      title: "Down on the Board, not in this watch",
      what: missing.map(u => u.name).join(", "),
      todo: "Open each one. This watch only checks that a unit's IP answers; these answer, or have no IP it can check, but their cameras are down.",
      group: missing.map(u => u.name)});
  }
  return out.sort((a, b) => a.rank - b.rank || String(a.unit).localeCompare(String(b.unit), undefined, {numeric: true}));
}

/** The one sentence at the top of the tab. */
export function headline(view, cards){
  if(!view) return "";
  const act = cards.filter(c => c.tone !== "info").length;
  if(!view.down.length && !view.repeat.length) return "All field units are answering.";
  return act ? act + (act === 1 ? " thing needs" : " things need") + " you" : "Nothing needs you right now";
}

/** Alerts' active list is a projection of the same exact, current Fleet rows that power Board.
 *  The watch is independently paused or stale and aliases are not identities. Its persisted Product ID
 *  is the only permitted join to a uniquely linked Fleet row; historical data never supplies current health.
 *  This does not change watch state, monitoring, recovery history or email delivery.
 */
/** Exact product join to the authorized backend's candidate-port evidence. Never count candidates as cameras. */
export function avigilonEvidence(product,coverage,nowMs=Date.now()){
  const stamp=Date.parse(coverage?.checkedAt||"");
  if(!product||!Number.isFinite(stamp)||stamp>nowMs||nowMs-stamp>35*60000)return null;
  const rows=coverage.units?.filter(r=>String(r.productId)===String(product))||[];
  if(rows.length!==1)return null;
  const row=rows[0], candidates=row.candidates||[];
  if(candidates.length!==6||new Set(candidates.map(c=>c.port)).size!==6)return null;
  const saved=candidates.map(c=>Date.parse(c.lastSavedAt||"")).filter(t=>Number.isFinite(t)&&t<=nowMs);
  const newest=saved.length?Math.max(...saved):0;
  const recent=newest>0&&nowMs-newest<=30*60000;
  const counts={};
  const labels={"no answer":"timed out/no answer","closed":"closed","refused the login":"login refused","unsupported response":"unsupported response","temporary response":"temporary response","save failed":"save failed","never attempted":"not yet attempted","attempted without saved still":"no saved still","unknown response":"unknown"};
  for(const c of candidates)if(labels[c.status])counts[labels[c.status]]=(counts[labels[c.status]]||0)+1;
  const outcomes=Object.entries(counts).map(([k,n])=>n+" "+k).join(", ");
  return {needsCheck:!recent,detail:(recent?"Recent direct JPEG saved":newest?"Last direct JPEG "+span(newest,nowMs)+" ago":"No direct JPEG saved for current binding")+
    (outcomes?" · Probe candidates: "+outcomes:"")+" · live views and playback unverified."};
}
export function currentBoardAlerts(view, boardRows, nowMs = Date.now()){
  if(!Array.isArray(boardRows)) return null;
  const byId=new Map();
  for(const row of boardRows){
    const pid=alertProductId(row.productId);
    if(!pid) continue;
    const matches=byId.get(pid)||[]; matches.push(row); byId.set(pid,matches);
  }
  const resolve=pid=>{const matches=byId.get(alertProductId(pid));return matches?.length===1 && matches[0].identityVerified ? matches[0] : null;};
  const recovered=[], shops=[], unverified=[], matchingDown=new Map();
  for(const item of view?.down||[]){
    const row=resolve(item.productId);
    if(!row){unverified.push(item.unit); continue;}
    if(row.place==="shop"){shops.push(row.name);continue;}
    if(row.status==="up" || row.status==="issues"){if(row.avigilon) unverified.push(row.name); else recovered.push(row.name);continue;}
    if(row.status!=="down"){unverified.push(row.name);continue;}
    matchingDown.set(row.id,matchingDown.has(row.id)?null:item);
  }
  const down=boardRows.filter(row=>row.place==="field" && row.status==="down");
  const issues=boardRows.filter(row=>row.place==="field" && row.status==="issues");
  const unknown=boardRows.filter(row=>row.place==="field" && row.status==="unknown" && row.countable!==false);
  const current=down.map(row=>{
    const old=matchingDown.get(row.id);
    const recentRestart=old && !view.stale && old.lastCheck>0 && nowMs-old.lastCheck<=WATCH_STALE_MS
      ? restartWords(restartFor(view,row.name,old.since)||restartFor(view,old.unit,old.since),true,nowMs) : null;
    // Keep old watch information in the history below, not in the current outage age or actions.
    const verifiedAge=Number(row.offlineSince)>0 && Number(row.offlineSince)<=nowMs ? span(Number(row.offlineSince),nowMs) : "";
    const detail=row.checkedAt ? "Fleet checked "+dayClock(row.checkedAt)+". " : "";
    const lastSeen=row.lastSeen ? (row.avigilon ? " Last successful endpoint contact " : " Last confirmed contact ")+dayClock(row.lastSeen)+" ("+span(row.lastSeen,nowMs)+" ago)." : "";
    return {key:"fleet-"+row.id, unitId:row.id, unit:row.name, site:row.site, tone:"bad",rank:0,
      title:verifiedAge ? "Down "+verifiedAge : "Down now",
      what:detail+(row.avigilon ? "Recorder endpoint offline; individual video unverified." : "Current Fleet reading: offline.")+lastSeen+(row.avigilon && (!old || view?.stale || !view?.live) ? " Automatic outage email delivery not confirmed." : ""),
      todo:recentRestart?.todo || "Review the unit and existing mHelp tickets. IT confirms power/connectivity and next action; James schedules any visit.",restart:recentRestart?.line||"",
      to:[],cc:[]};
  });
  for(const row of issues) current.push({key:"fleet-"+row.id,unitId:row.id,unit:row.name,site:row.site,tone:"warn",rank:1,
    title:"Camera issues",what:"Unit is responding; one or more camera readings need attention.",todo:"Open the unit to check the affected cameras. Do not treat the entire unit as offline.",to:[],cc:[]});
  for(const row of unknown) current.push({key:"fleet-"+row.id,unitId:row.id,unit:row.name,site:row.site,tone:"info",rank:5,
    title:"Unknown — check needed",what:"No verified current health verdict.",todo:"Verify the reading or identity. Do not send an offline notice based on this.",to:[],cc:[]});
  const oldCards=(view?.down||[]).map(item=>{
    const row=resolve(item.productId);
    const status=!row?"Identity not verified":row.place==="shop"?"In the shop":row.status==="up"?(row.avigilon?"Endpoint reachable — verify video":"Online now"):row.status==="issues"?"Online with camera issues":row.status==="down"?"Down on Fleet":"Current health unknown";
    return {unit:row?.name||item.unit,unitId:row?.id,status,checked:item.lastCheck,old:item.check,customer:item.customerState ? "Saved email state: "+item.customerState.replaceAll("_"," ")+" (delivery not inferred)" : ""};
  });
  const videoChecks=boardRows.filter(row=>row.place==="field" && row.status==="up" && row.avigilon===true && !!resolve(row.productId) && resolve(row.productId).id===row.id).sort((a,b)=>Number(!!b.routerConflict)-Number(!!a.routerConflict)||Number(!!b.videoEvidence?.needsCheck)-Number(!!a.videoEvidence?.needsCheck)||a.name.localeCompare(b.name,undefined,{numeric:true}));
  return {videoChecks,cards:current.sort((a,b)=>a.rank-b.rank||a.unit.localeCompare(b.unit,undefined,{numeric:true})),down:down.length,issues:issues.length,unknown:unknown.length,
    recovered:[...new Set(recovered)],shops:[...new Set(shops)],unverified:[...new Set(unverified)],history:oldCards};
}
