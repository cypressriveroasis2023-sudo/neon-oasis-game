import type { Evidence } from './client';

const valid = (value: number | undefined): value is number => value !== undefined && Number.isFinite(value) && value >= 0;
const keyPrefix = /^\s*Key view\s*·\s*/i;
const zone = 'America/Chicago';
const date = new Intl.DateTimeFormat('en-US', {timeZone: zone, month: 'short', day: 'numeric', year: 'numeric'});
const time = new Intl.DateTimeFormat('en-US', {timeZone: zone, hour: 'numeric', minute: '2-digit', second: '2-digit'});
const at = (e: Evidence) => Date.parse(e.clock || e.stillAt || e.at);

export function eventTime(e: Evidence) {
  const point = at(e);
  return {date: date.format(point), time: time.format(point) + ' CT', estimate: !e.clock};
}

export const eventCaption = (caption: string) => caption.replace(keyPrefix, '').trim();

export function cameraLabel(name: string) {
  return name.replace(/\s*·\s*(?:saved clip|archive)$/i, '')
    .replace(/^(SOLARSPOTTER\s+([0-9.]+))\s*·\s*SS\2_(\d+)(?=\s|$)/i, '$1 / Cam $3')
    .replace(/^SS([0-9.]+)_(\d+)$/i, 'Solarspotter $1 / Cam $2')
    .replace(/\s*·\s*/g, ' / ');
}

// The camera clock determines chronology. A recording's starting seek time can
// differ from its first picture, so use the decoded sample offset for playback.
export function previewWindow(e: Evidence, decodedSeconds?: number) {
  const length = valid(decodedSeconds) && decodedSeconds > 0 ? decodedSeconds : e.seconds;
  const seconds = Math.min(5, length);
  const verified = valid(e.offset) && e.offset < length;
  const inferred = (Date.parse(e.stillAt || e.at) - Date.parse(e.at)) / 1000;
  const focus = verified ? e.offset! : Math.max(0, Math.min(inferred, length));
  const chosen = valid(e.previewStart) && focus >= e.previewStart && focus < e.previewStart + seconds;
  const start = Math.max(0, Math.min(length - seconds, chosen ? e.previewStart! : focus - 2));
  return {start, end: start + seconds, seconds, verified, partial: seconds < 5};
}

// Only the reviewer's explicit event key can join angles. Two cameras sharing a
// minute, or two exports of a repeated seek, do not establish a common event.
export function eventGroups(entries: Evidence[]) {
  const sorted = [...entries].sort((a, b) => at(a) - at(b));
  const selected = sorted.filter(e => e.key ?? keyPrefix.test(e.caption));
  if (!selected.length) {
    const fallback = sorted.find(e => e.key !== false && eventCaption(e.caption));
    if (fallback) selected.push(fallback);
  }
  const groups = new Map<string, Evidence[]>();
  const seen = new Set<string>();
  const promoted = new Set<string>();
  // Repeated exports can have different IDs or signed tokens. Exact repeats
  // stay in the private archive. Prefer a complete clip to a duplicate still.
  const score = (e:Evidence) => e.url && !e.posterOnly ? (e.seconds >= 5 ? 2 : 1) : 0;
  for (const e of [...selected].sort((a,b) => score(b) - score(a))) {
    const path = e.still?.split('?')[0];
    const identity = e.clock && eventCaption(e.caption) ?
      JSON.stringify([cameraLabel(e.camera), at(e), eventCaption(e.caption)]) : undefined;
    if ((path && seen.has(path)) || (identity && seen.has(identity))) continue;
    if (path) seen.add(path);
    if (identity) seen.add(identity);
    promoted.add(e.id);
  }
  for (const e of selected) {
    if (!promoted.has(e.id)) continue;
    const key = e.event?.trim() ? 'event:' + e.event : 'view:' + e.id;
    const group = groups.get(key);
    if (group) group.push(e);
    else groups.set(key, [e]);
  }
  return {groups: [...groups], other: sorted.filter(e => !promoted.has(e.id))};
}

// Footage so far: while Vision has not picked key moments yet, show what the collector
// already saved, one roll per camera, oldest first, clips with video before stills.
export type Roll = {camera: string; entries: Evidence[]; videos: number; first: number; last: number};
export function cameraRolls(entries: Evidence[]): Roll[] {
  const rolls = new Map<string, Evidence[]>();
  for (const e of entries) {
    const name = cameraLabel(e.camera || 'Camera');
    const list = rolls.get(name);
    if (list) list.push(e); else rolls.set(name, [e]);
  }
  return [...rolls].map(([camera, list]) => {
    const sorted = [...list].sort((a, b) => at(a) - at(b));
    const times = sorted.map(at).filter(Number.isFinite);
    return {camera, entries: sorted, videos: sorted.filter(e => !!e.url && e.seconds > 0 && !e.posterOnly).length,
      first: times[0] ?? NaN, last: times[times.length - 1] ?? NaN};
  }).sort((a, b) => b.videos - a.videos || a.camera.localeCompare(b.camera));
}
export function rollSpan(r: Roll): string {
  if (!Number.isFinite(r.first)) return '';
  const t = (n: number) => time.format(n).replace(/:\d\d(?= )/, '');
  return r.first === r.last ? t(r.first) + ' CT' : t(r.first) + ' – ' + t(r.last) + ' CT';
}
