// @ts-nocheck
/* Up and down on the unit card (James, 28 Dec 2026: "a better grasp on the cameras and locations and when they are up and
   down"; chose A: Sites first, then up/down history). For each camera: up or down now and since when, every time it went
   down in the last 30 days with how long it stayed down, and its total time down. A strip shows the 30 days at a glance.
   It draws only: the read goes through hooks.updown (Tech Check cos-down-alerts, action "updown", read only). A time COS
   was not keeping a record is drawn as "No record", never as up or down. */
import {spells, span} from '../unitUpdown';

export const UPDOWN_CSS = `
.ud .ud-note{margin-top:2px;margin-bottom:8px;font-size:13px;opacity:.82;line-height:1.4}
.ud .ud-cam{padding:10px 12px;border-radius:10px;background:rgba(255,255,255,.04);margin-bottom:8px}
.ud .ud-top{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:baseline}
.ud .ud-name{font-weight:800;color:#ffffff}
.ud .ud-now{font-size:13px;font-weight:800;padding:2px 9px;border-radius:999px}
.ud .ud-now.up{background:rgba(46,204,113,.18);color:#5fdc93}.ud .ud-now.down{background:rgba(231,76,60,.2);color:#ff8a7d}.ud .ud-now.unk{background:rgba(255,255,255,.08);color:#c9d3e0}
.ud .ud-total{font-size:13px;opacity:.85}
.ud .ud-strip{position:relative;height:12px;border-radius:6px;background:rgba(46,204,113,.35);margin:8px 0 4px;overflow:hidden}
.ud .ud-strip i{position:absolute;top:0;bottom:0;background:#e74c3c}
.ud .ud-strip b{position:absolute;top:0;bottom:0;left:0;background:repeating-linear-gradient(135deg,rgba(255,255,255,.12) 0 4px,rgba(255,255,255,.03) 4px 8px)}
.ud .ud-ends{display:flex;justify-content:space-between;font-size:11.5px;opacity:.7;font-variant-numeric:tabular-nums}
.ud .ud-list{list-style:none;margin:6px 0 0;padding:0;display:grid;gap:3px}
.ud .ud-list li{font-size:13.5px;font-variant-numeric:tabular-nums;line-height:1.4}
.ud .ud-list li b{color:#ff8a7d}
.ud .ud-more{background:transparent;border:0;color:#7fb0ff;font:inherit;font-size:13px;font-weight:700;padding:6px 0;cursor:pointer;min-height:32px}
`;

const TZ = 'America/Chicago';
const when = t => new Date(t).toLocaleString('en-US', {timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'});
const day = t => new Date(t).toLocaleDateString('en-US', {timeZone: TZ, month: 'short', day: 'numeric'});

/* The words for one camera. Pure (tested in unit-updown.test.mjs). */
export function updownWords(c, since, now){
  const s = spells(c, since, now);
  const nowWord = s.now === 'up' ? 'Up' : s.now === 'down' ? 'Down' : 'No record yet';
  const sinceWord = s.nowSince && s.now ? (s.nowSince <= since ? ' all 30 days' : ' since ' + when(s.nowSince)) : '';
  const total = s.known === null ? 'COS has no record for this camera yet.'
    : s.down.length ? 'Down ' + s.down.length + (s.down.length === 1 ? ' time' : ' times') + ', ' + span(s.downMs) + ' in all'
    : 'Not down once' + (s.known > since ? ' since ' + day(s.known) : ' in 30 days');
  const rows = s.down.slice().reverse().map(x => ({
    text: (x.open ? 'Before ' + when(x.from) : when(x.from)) + ' → ' + (x.to === null ? 'still down' : when(x.to)),
    len: span((x.to ?? now) - x.from) + (x.open ? '+' : '')}));
  return {now: s.now, nowWord: nowWord + sinceWord, total, rows, bars: s.down.map(x => ({from: x.from, to: x.to ?? now})), known: s.known};
}

export function makeUpdown(dep){
  const {h, boldPaint, hooks} = dep;
  const cache = new Map(); // unit -> {at, answer, busy}
  const more = new Set();
  let redraw = null;
  async function load(unit, force){
    const hit = cache.get(unit);
    if (hit && (hit.busy || (!force && Date.now() - hit.at < 120000))) return;
    cache.set(unit, {...(hit || {}), busy: true, at: hit?.at || 0});
    const answer = await hooks.updown(unit).catch(() => ({ok: false, error: 'No connection.'}));
    cache.set(unit, {at: Date.now(), answer, busy: false});
    redraw?.();
  }
  function camBlock(c, since, now){
    const w = updownWords(c, since, now), key = c.id + ':' + since;
    const width = now - since || 1, pct = t => Math.max(0, Math.min(100, (t - since) / width * 100));
    const strip = h('div', {class: 'ud-strip', role: 'img', 'aria-label': w.total},
      w.known !== null && w.known > since ? h('b', {style: 'width:' + pct(w.known) + '%'}) : w.known === null ? h('b', {style: 'width:100%'}) : null,
      ...w.bars.map(b => h('i', {style: 'left:' + pct(b.from) + '%;width:' + Math.max(0.6, pct(b.to) - pct(b.from)) + '%'})));
    const shown = more.has(key) ? w.rows : w.rows.slice(0, 5);
    return h('div', {class: 'ud-cam'},
      h('div', {class: 'ud-top'}, h('span', {class: 'ud-name', text: c.name}),
        h('span', {class: 'ud-now ' + (w.now === 'up' ? 'up' : w.now === 'down' ? 'down' : 'unk'), text: w.nowWord})),
      h('div', {class: 'ud-total', text: w.total}), strip,
      h('div', {class: 'ud-ends'}, h('span', {text: day(since)}), h('span', {text: 'Now'})),
      shown.length ? h('ul', {class: 'ud-list'}, ...shown.map(r => h('li', null, r.text + ' · ', h('b', {text: r.len})))) : null,
      w.rows.length > shown.length ? h('button', {class: 'ud-more', type: 'button', onclick: () => { more.add(key); redraw?.(); }}, 'Show all ' + w.rows.length) : null);
  }
  return {
    box(v, onRedraw){
      if (!hooks?.updown) return null;
      redraw = onRedraw;
      const hit = cache.get(v.k), a = hit?.answer, now = Date.now();
      let line = 'Loading…', body;
      if (!a) { body = [h('p', {class: 'ud-note', text: 'Reading the history…'})]; void load(v.k, false); }
      else if (!a.ok && (a.status === 401 || a.status === 403)) return null; // not an Owner / IT sign-in: no section
      else if (!a.ok) { line = 'Could not be read'; body = [h('p', {class: 'ud-note', text: a.error || 'The history could not be read.'}), h('button', {class: 'ud-more', type: 'button', onclick: () => void load(v.k, true)}, 'Try again')]; }
      else {
        const cams = a.data.cameras, since = a.data.since;
        if (!cams.length) { line = 'No cameras on record'; body = [h('p', {class: 'ud-note', text: 'COS has no camera on record for this unit.'})]; }
        else {
          const ws = cams.map(c => updownWords(c, since, now)), downNow = ws.filter(w => w.now === 'down').length;
          const times = ws.reduce((n, w) => n + w.rows.length, 0);
          line = downNow ? downNow + ' of ' + cams.length + ' down now' : times ? times + (times === 1 ? ' time' : ' times') + ' down in 30 days' : 'Not down in 30 days';
          body = [h('p', {class: 'ud-note', text: 'Last 30 days, Central time. A short miss is not counted; down means two checks in a row. Grey stripes: COS was not keeping a record yet.'}),
            ...cams.map(c => camBlock(c, since, now))];
          if (!hit.busy && now - hit.at > 120000) void load(v.k, false);
        }
      }
      const sum = h('summary', null, h('span', {class: 'ft', text: 'Up and down'}), h('span', {class: 'fl', text: line}));
      const el = h('details', {class: 'box fold ud', id: 'cardUpdown'}, sum, ...body);
      boldPaint(el, 'Up and down', sum);
      return el;
    }
  };
}
