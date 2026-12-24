import {active, attention, type Investigation} from './client';

/* Pure helpers for the Investigate screen. No reads, no writes, no clock of their own. */

export type StartForm = {site:string; first:string; last:string; from:string; to:string; focus:string; unit:string; picked?:string};
export type Site = {site:string; units:string[]};
export const MAX_DAYS = 7;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;

// A date typed as YYYY-MM-DD is a calendar day, so read it at noon UTC and print it in UTC.
// That way no device time zone can move it to another day.
export function dayLabel(day:string):string {
  const t = Date.parse(day + 'T12:00:00Z');
  return Number.isFinite(t) ? new Date(t).toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}) : day;
}
export function clock12(hhmm:string):string {
  const [h,m] = hhmm.split(':').map(Number);
  return ((h + 11) % 12 + 1) + ':' + String(m).padStart(2,'0') + ' ' + (h < 12 ? 'AM' : 'PM');
}
export function daysBetween(first:string, last:string):string[] {
  if (!DAY.test(first) || !DAY.test(last)) return [];
  const a = Date.parse(first + 'T12:00:00Z'), b = Date.parse(last + 'T12:00:00Z');
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return [];
  const out:string[] = [];
  for (let t = a; t <= b && out.length <= MAX_DAYS; t += 86400000) out.push(new Date(t).toISOString().slice(0,10));
  return out;
}

// What is wrong with the form, in words, or '' when it can be sent. Every case covers one day's window
// of at most 24 hours; a date range becomes one case per day.
export function formProblem(f:StartForm):string {
  if (f.site.trim().length < 3) return 'Add the site, customer or street.';
  if (!DAY.test(f.first)) return 'Pick the day.';
  const last = f.last || f.first;
  if (!DAY.test(last)) return 'Pick the last day.';
  const days = daysBetween(f.first, last);
  if (!days.length) return 'The last day cannot be before the first.';
  if (days.length > MAX_DAYS) return 'Up to ' + MAX_DAYS + ' days at a time.';
  if (!TIME.test(f.from) || !TIME.test(f.to)) return 'Pick the start and end time.';
  if (f.from === f.to) return 'The start and end time are the same.';
  if (f.focus.trim().length > 400 || f.site.length > 200 || f.unit.length > 120) return 'Shorten the text.';
  return '';
}

export function composeRequest(f:StartForm, day:string):string {
  const overnight = f.to < f.from;
  const lines = [
    'Site: ' + f.site.trim(),
    'Date: ' + dayLabel(day) + ' (Central time)',
    'Time: ' + clock12(f.from) + ' to ' + clock12(f.to) + (overnight ? ' the next morning' : ''),
  ];
  if (f.focus.trim()) lines.push('Look for: ' + f.focus.trim());
  if (f.unit.trim()) lines.push('Unit or camera: ' + f.unit.trim());
  // Exact register names: COS finds the site from these lines itself, whatever else the request says.
  if (f.picked) {
    lines.push('COS site: ' + f.picked);
    if (f.unit.trim()) lines.push('COS unit: ' + f.unit.trim());
  }
  return lines.join('\n');
}
export function requestsFor(f:StartForm):string[] {
  if (formProblem(f)) return [];
  return daysBetween(f.first, f.last || f.first).map(day => composeRequest(f, day));
}

export type Gap = {camera:string; count:number; reasons:{text:string; count:number}[]};
const GAP = /^(.*?)\s+at\s+\d{4}-\d{2}-\d{2}T[\d:.]+Z\s+[—–-]\s+(.*)$/s;
const GAP_PLAIN = /^(.*?)\s+[—–]\s+(.*)$/s;
// The collector writes one line per missing stretch, so a long case repeats the same few reasons
// hundreds of times. Show one row per camera and one line per distinct reason.
export function groupGaps(gaps:string[]):Gap[] {
  const cameras = new Map<string, {count:number; reasons:Map<string,{text:string;count:number}>}>();
  for (const raw of gaps) {
    const m = GAP.exec(raw) || GAP_PLAIN.exec(raw);
    const camera = (m ? m[1] : 'Other').trim() || 'Other';
    const reason = (m ? m[2] : raw).trim();
    const key = reason.replace(/\d+(?:\.\d+)?/g, '#').toLowerCase();
    let c = cameras.get(camera);
    if (!c) cameras.set(camera, c = {count:0, reasons:new Map()});
    c.count++;
    const r = c.reasons.get(key);
    if (r) r.count++; else c.reasons.set(key, {text:reason, count:1});
  }
  return [...cameras].map(([camera, c]) => ({camera, count:c.count, reasons:[...c.reasons.values()].sort((a,b)=>b.count-a.count)}))
    .sort((a,b) => b.count - a.count || a.camera.localeCompare(b.camera));
}

export type Filter = 'all'|'needs'|'working'|'done';
export const filters:{id:Filter;label:string}[] = [
  {id:'all',label:'All'},{id:'needs',label:'Needs you'},{id:'working',label:'Working'},{id:'done',label:'Done'},
];
export function inFilter(c:Investigation, f:Filter):boolean {
  if (f === 'all') return true;
  if (f === 'needs') return attention(c.status);
  if (f === 'working') return active(c.status);
  return c.status === 'approved' || c.status === 'cancelled';
}
export function matches(c:Investigation, query:string):boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [c.title, c.site, c.shortSite, c.id.slice(0,8), c.report?.summary].some(v => (v || '').toLowerCase().includes(q));
}
export function filterCases(cases:Investigation[], query:string, f:Filter):Investigation[] {
  return cases.filter(c => inFilter(c,f) && matches(c,query));
}
export function counts(cases:Investigation[]):Record<Filter,number> {
  return {all:cases.length, needs:cases.filter(c=>inFilter(c,'needs')).length,
    working:cases.filter(c=>inFilter(c,'working')).length, done:cases.filter(c=>inFilter(c,'done')).length};
}

// The last start or resume, not the first: a case that sat stopped for hours
// waiting for the owner's answer is not "working" through that time.
export function workingSince(item:{created_at:string; started_at?:string}):string {
  const t=Date.parse(item.started_at||'');
  return Number.isFinite(t) && t>=Date.parse(item.created_at) ? item.started_at! : item.created_at;
}

export function elapsed(fromIso:string, now:number):string {
  const ms = now - Date.parse(fromIso);
  if (!Number.isFinite(ms) || ms < 0) return '';
  const min = Math.floor(ms / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return min + ' min';
  const h = Math.floor(min / 60), m = min % 60;
  return h < 24 ? h + 'h ' + String(m).padStart(2,'0') + 'm' : Math.floor(h / 24) + 'd ' + (h % 24) + 'h';
}

export type Glance = {moments:number; cameras:number; gapCameras:number; pictures:number};
export function glance(item:Investigation):Glance {
  const ev = item.evidence || [];
  return {
    moments: new Set(ev.filter(e => e.key).map(e => e.event || e.id)).size,
    cameras: new Set(ev.map(e => e.camera)).size,
    gapCameras: groupGaps(item.gaps || []).length,
    pictures: ev.filter(e => e.still).length,
  };
}

// Central time is the one clock for everything the owner types or reads.
export function centralParts(ms:number):{date:string; time:string} {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',hourCycle:'h23',
    year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return {date:p.year + '-' + p.month + '-' + p.day, time:p.hour + ':' + p.minute};
}
export type Quick = 'last-night'|'yesterday'|'today';
export const quicks:{id:Quick;label:string}[] = [
  {id:'last-night',label:'Last night'},{id:'yesterday',label:'Yesterday'},{id:'today',label:'Today so far'},
];
export function quickPick(kind:Quick, ms:number):Pick<StartForm,'first'|'last'|'from'|'to'> {
  const now = centralParts(ms), yesterday = centralParts(ms - 86400000).date;
  if (kind === 'last-night') return {first:yesterday, last:'', from:'18:00', to:'06:00'};
  if (kind === 'yesterday') return {first:yesterday, last:'', from:'00:00', to:'23:59'};
  return {first:now.date, last:'', from:'00:00', to:now.time === '00:00' ? '00:01' : now.time};
}

// The register days the site list should cover: the chosen days (or the last three), wide enough
// to hold the whole Central day on either side.
export function sitesWindow(first:string, last:string, ms:number):{begin:number;end:number} {
  const now = Math.floor(ms / 1000);
  if (!DAY.test(first)) return {begin: now - 3 * 86400, end: now};
  const a = Date.parse(first + 'T00:00:00Z') / 1000, b = Date.parse((DAY.test(last) ? last : first) + 'T00:00:00Z') / 1000;
  const end = Math.min(now, b + 86400 + 7 * 3600);
  return end > a ? {begin: a, end} : {begin: now - 3 * 86400, end: now};
}
const flat = (s:string) => s.toLowerCase().replace(/[^a-z0-9]+/g,'');
const parts = (s:string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
// Sites whose name or units hold every word typed. A unit typed exactly comes first.
export function matchSites(list:Site[], text:string, max = 6):Site[] {
  const words = parts(text), whole = flat(text);
  if (whole.length < 2) return [];
  const hits = list.filter(s => {
    const hay = parts(s.site + ' ' + s.units.join(' '));
    return words.every(w => hay.some(h => h.startsWith(w))) || s.units.some(u => flat(u) === whole);
  });
  const exact = (s:Site) => s.units.some(u => flat(u) === whole) ? 0 : 1;
  return hits.sort((a,b) => exact(a) - exact(b)).slice(0, max);
}
// The unit to fill in when a site is picked: the one typed, if it is that site's.
export function typedUnit(site:Site, text:string):string {
  const whole = flat(text);
  return site.units.find(u => flat(u) === whole) || '';
}

/** Where a case is on its way to a decision: request, footage, Vision's review, the Owner's decision. */
export type CaseStep = {label:string; state:'done'|'now'|'stopped'|'next'};
export function caseSteps(item:Pick<Investigation,'status'|'stage'|'progress'>):CaseStep[] {
  const labels = ['Request','Footage','Vision review','Your decision'];
  if (item.status === 'cancelled') return [];
  const vision = /vision/i.test(item.stage || '');
  const stopped = item.status === 'needs_input' || item.status === 'failed';
  const at = item.status === 'approved' ? 4 : item.status === 'ready' ? 3
    : vision ? 2 : item.status === 'running' ? 1 : stopped ? ((item.progress || 0) >= 15 ? 1 : 0) : 0;
  return labels.map((label,i) => ({label, state: i < at ? 'done' : i > at ? 'next' : stopped ? 'stopped' : 'now'}));
}

const shortDay = new Intl.DateTimeFormat('en-US',{weekday:'short',month:'short',day:'numeric',timeZone:'America/Chicago'});
const shortClock = new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit',timeZone:'America/Chicago'});
/** "Tue, Oct 6 · 5:05 AM – 9:40 AM CT": the case window without seconds, the day said once. */
export function shortPeriod(item:Pick<Investigation,'begin'|'end'>):string {
  if (!item.begin || !item.end) return '';
  const a = new Date(item.begin*1000), b = new Date(item.end*1000);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return '';
  const same = shortDay.format(a) === shortDay.format(b);
  return shortDay.format(a)+' · '+shortClock.format(a)+' – '+(same ? '' : shortDay.format(b)+' · ')+shortClock.format(b)+' CT';
}

/** The picture shown on the compiled report before it plays: the first key moment's camera still, else the earliest still. */
export function compiledPoster(evidence?:{at:string; key?:boolean; still?:string}[]):string|undefined {
  const withStill = (evidence || []).filter(e => e.still).sort((a,b) => Date.parse(a.at) - Date.parse(b.at));
  return (withStill.find(e => e.key) || withStill[0])?.still;
}
