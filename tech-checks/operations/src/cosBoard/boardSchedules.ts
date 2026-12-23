import type {SchedCamera, SchedReport} from '../sdCards';
import {boldIcon} from './boardBold';
import {groupScheduleTimes, scheduleDuration} from './scheduleTimes';

type Filter = SchedCamera['verdict'] | 'all';
type ElementBuilder = (tag: string, attrs?: Record<string, unknown> | null, ...children: unknown[]) => HTMLElement;
const filters: Record<Filter, string> = {
  gap: 'Gaps', unlinked: 'Not compared', extra: 'Extra hours', match: 'Matches', all: 'All',
};
const date = new Intl.DateTimeFormat('en-US', {timeZone: 'America/Chicago', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'});
const readTime = (value: string | null) => value && Number.isFinite(Date.parse(value)) ? date.format(new Date(value)) : 'Unavailable';
const cameras = (n: number) => n + (n === 1 ? ' camera' : ' cameras');

// Group only identical results on the same unit. Counts, search and reading times stay per camera.
function groupCameras(rows: SchedCamera[]) {
  const groups = new Map<string, SchedCamera[]>();
  for (const row of rows) {
    const {unit, site, watchful, verdict, gapMin, extraMin, gaps, extras} = row;
    const key = JSON.stringify([unit, site, watchful, verdict, gapMin, extraMin, gaps, extras]);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

export function makeScheduleView(box: HTMLElement, h: ElementBuilder, normalize: (q: string) => string, openUnit: (unit: string) => void) {
  let selected: Filter = 'all';
  let initialized = false;
  const groupKeys = new WeakMap<HTMLElement, string>();
  let report: SchedReport;
  const title = h('h2');
  const totals = h('div', {class: 'sc-totals'});
  const latest = h('div');
  const about = h('details', {class: 'sc-about'},
    h('summary', null, h('span', {class: 'sc-heading'}, boldIcon('cal'), 'Watchful vs. cameras'), h('span', {class: 'sc-more'}, 'About')),
    h('p', null, 'This read-only check compares saved camera detection hours with Watchful’s armed hours. It does not check recordings or change schedules.'),
    h('p', null, 'COS counts intervals of 10 minutes or longer and flags 15 minutes or more per week. A camera with both differences counts under Gaps first.'),
    latest);
  const overview = h('div', {class: 'sc-overview'}, about, title, totals);
  const count = h('div', {class: 'sc-count', role: 'status'});
  const results = h('div', {class: 'sc-results'});
  const search = h('input', {type: 'search', class: 'search', placeholder: 'Unit, camera or site',
    'aria-label': 'Find a unit, camera or site', oninput: () => { selected = 'all'; showResults(); }}) as HTMLInputElement;
  const buttons = (Object.keys(filters) as Filter[]).map(key => {
    const number = h('b');
    const button = h('button', {type: 'button', class: 'sc-' + key, 'data-filter': key,
      onclick: () => { selected = key; showResults(); }}, h('span', {text: filters[key]}), number);
    return {key, button, number};
  });
  const controls = h('div', {class: 'sc-controls', role: 'group', 'aria-label': 'Filter cameras by schedule'},
    buttons.slice(0, -1).map(({button}) => button), search, buttons.at(-1)!.button);

  function difference(kind: 'gap' | 'extra', minutes: number, spans: string[], multiple: boolean) {
    if (!minutes && !spans.length) return null;
    const label = kind === 'gap' ? 'Detection gap' : 'Extra detection';
    const duration = minutes ? scheduleDuration(minutes) + '/week' + (multiple ? ' each' : '') : '';
    return h('div', {class: 'sc-diff sc-' + kind},
      h('div', {class: 'sc-metric'}, h('b', {text: label}), h('span', {text: duration})),
      groupScheduleTimes(spans).map(text => h('div', {class: 'sc-time', text})),
      spans.length >= 56 ? h('small', {text: 'Showing up to 56 intervals.'}) : null);
  }

  function card(rows: SchedCamera[], key: string) {
    const first = rows[0];
    const {verdict, unit, site, watchful, gapMin, extraMin, gaps, extras} = first;
    const names = rows.map(({camera}) => {
      const prefix = unit + ' / ';
      return camera.toLowerCase().startsWith(prefix.toLowerCase()) ? camera.slice(prefix.length) : camera;
    });
    // Keep smaller differences available without marking a camera that passed the report threshold as a gap.
    const minorGap = verdict !== 'gap' && gapMin > 0;
    const minorExtra = verdict === 'match' && extraMin > 0;
    const details = h('details', {class: 'sc-details'},
      h('summary', null, 'Check details'),
      h('div', {class: 'sc-source', text: 'Watchful site · ' + (watchful || 'Unavailable')}),
      minorGap || minorExtra ? h('p', {text: 'Below the 15-minute weekly threshold'}) : null,
      minorGap ? difference('gap', gapMin, gaps, rows.length > 1) : null,
      minorExtra ? difference('extra', extraMin, extras, rows.length > 1) : null,
      h('div', {class: 'sc-source', text: 'Saved readings in Central time'}),
      rows.map(row => h('div', {class: 'sc-read'}, h('b', {text: row.camera}),
        h('div', {text: 'Camera · ' + readTime(row.cameraAt)}), h('div', {text: 'Watchful · ' + readTime(row.watchfulAt)}))));
    const explanation = {
      gap: 'Watchful is armed while detection is off. Review the intrusion schedule on the unit.',
      extra: 'Detection runs outside Watchful’s armed hours. No action needed.',
      match: 'No differences flagged in the saved schedules.',
      unlinked: 'Check the Watchful site link and make sure its schedule was read recently.',
    };
    const compared = verdict !== 'unlinked';
    const item = h('article', {class: 'sc-card sc-' + verdict},
      h('div', {class: 'sc-head'}, h('div', null, h('h3', {text: unit}), h('div', {class: 'sc-names', text: names.join(' · ')})),
        h('button', {class: 'sc-open', type: 'button', 'aria-label': 'Open unit ' + unit, onclick: () => openUnit(unit)}, 'Open unit')),
      site ? h('div', {class: 'sc-site', text: site}) : null,
      verdict === 'match' || !compared ? h('b', {class: 'sc-status', text: filters[verdict]}) : null,
      verdict === 'gap' ? difference('gap', gapMin, gaps, rows.length > 1) : null,
      (verdict === 'extra' || verdict === 'gap') ? difference('extra', extraMin, extras, rows.length > 1) : null,
      h('p', {text: explanation[verdict]}), details);
    // Keep an expanded check open across a background refresh of the same comparison.
    groupKeys.set(details, key);
    return item;
  }

  function showResults() {
    const query = normalize(search.value);
    const found = query ? report.cameras.filter(k => [k.unit, k.camera, k.site, k.watchful].some(t => t && normalize(t).includes(query))) : report.cameras;
    for (const {key, button, number} of buttons) {
      const n = key === 'all' ? found.length : found.filter(row => row.verdict === key).length;
      number.textContent = String(n);
      button.setAttribute('aria-pressed', String(selected === key));
    }
    const visible = selected === 'all' ? found : found.filter(row => row.verdict === selected);
    const groups = groupCameras(visible);
    const expanded = new Set([...results.querySelectorAll<HTMLElement>('details[open]')].map(el => groupKeys.get(el)));
    count.textContent = cameras(visible.length) + ' · ' + (selected === 'all' ? 'All schedules' : filters[selected]);
    const cards = [...groups].map(([key, rows]) => {
      const item = card(rows, key);
      if (expanded.has(key)) item.querySelector('details')!.open = true;
      return item;
    });
    const empty = query ? 'No results. Try another unit, camera or site.' : selected === 'gap' ? 'No gaps reported.' : 'No cameras in this group.';
    results.replaceChildren(...(cards.length ? cards : [h('div', {class: 'empty', text: empty})]));
  }

  return (next: SchedReport) => {
    report = next;
    const {gap, extra, match, unlinked} = report.counts;
    const compared = gap + extra + match;
    if (!initialized) { selected = gap ? 'gap' : 'all'; initialized = true; }
    title.textContent = !compared ? 'No schedules compared' : gap ? cameras(gap) + (gap === 1 ? ' has a gap' : ' have gaps') : 'No gaps flagged';
    title.className = !compared ? 'sc-unlinked' : gap ? 'sc-gap' : 'sc-match';
    totals.textContent = compared + ' of ' + cameras(compared + unlinked) + ' compared';
    if (compared + unlinked > report.cameras.length) totals.textContent += '. Only ' + cameras(report.cameras.length) + ' listed below.';
    latest.replaceChildren(h('b', null, 'Latest readings · Central time'),
      h('div', {text: 'Camera · ' + readTime(next.checkedAt)}), h('div', {text: 'Watchful · ' + readTime(next.watchfulAt)}));
    if (!box.contains(overview)) box.replaceChildren(overview, controls, count, results);
    showResults();
  };
}

export const SCHEDULE_CSS = `
#schedBody{--sc-muted:#bdc7d7;--sc-rule:rgba(194,210,238,.16);line-height:1.4;overflow-wrap:anywhere}
#schedBody .sc-gap{--sc-tone:#ff9296}
#schedBody .sc-unlinked{--sc-tone:#f3c67e}
#schedBody .sc-extra{--sc-tone:#96c9ff}
#schedBody .sc-match{--sc-tone:#62e5a1}
#schedBody .sc-all{--sc-tone:var(--cos-lux-strong)}
#schedBody :is(button,summary){font:inherit;cursor:pointer;min-height:44px;touch-action:manipulation}
#schedBody :is(button,summary,input):focus-visible{outline:2px solid var(--cos-lux-strong);outline-offset:2px}
#schedBody p{margin:7px 0 0;color:var(--sc-muted);font-size:14px}
#schedBody summary{display:flex;align-items:center;justify-content:space-between;gap:8px;list-style:none;color:var(--cos-lux-strong);font-size:14px;font-weight:700}
#schedBody summary::-webkit-details-marker{display:none}
#schedBody .sc-more{display:flex;align-items:center;gap:9px}
#schedBody .sc-more:after,#schedBody .sc-details summary:after{content:"";width:7px;height:7px;margin:-3px 3px 0 0;transform:rotate(45deg);border:solid currentColor;border-width:0 2px 2px 0}
#schedBody details[open]>summary .sc-more:after,#schedBody .sc-details[open] summary:after{transform:rotate(225deg);margin-top:4px}
.sc-overview{padding:8px 16px 14px;border-radius:18px;background:linear-gradient(115deg,#1b202b,#10141c 70%,#25232a);border:1px solid var(--cos-lux-soft)}
.sc-heading{display:flex;align-items:center;gap:10px;font-weight:800;color:var(--cos-lux-strong)}
.sc-heading .fi{--tone:#7fb0ff;width:30px;height:30px;border-radius:9px}
.sc-heading .fi svg{width:18px;height:18px}
.sc-about>div{margin:10px 0;padding:10px 0;border-block:1px solid var(--sc-rule);font-size:14px;color:var(--sc-muted)}
#schedBody h2{margin:5px 0 2px;color:var(--sc-tone);letter-spacing:-.025em;font-size:clamp(22px,3vw,28px);line-height:1.2}
.sc-totals{color:var(--sc-muted);font-size:14px}
.sc-controls{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:12px 0 0}
#schedBody .sc-controls button{display:flex;align-items:center;justify-content:space-between;gap:5px;padding:9px 12px;border-radius:13px;background:#151a24;border:1px solid var(--sc-rule);font-size:14px;line-height:1.25;font-weight:700;color:#e6ebf5;text-align:left}
#schedBody .sc-controls button b{color:var(--sc-tone);font-weight:800;font-variant-numeric:tabular-nums;font-size:20px}
#schedBody .sc-controls button[aria-pressed=true]{border-color:var(--sc-tone);background:color-mix(in srgb,var(--sc-tone) 15%,#10141f);box-shadow:inset 0 0 0 1px var(--sc-tone);color:white}
#schedBody .sc-controls .search{grid-area:2/1/3/4;width:100%;min-width:0;font-size:16px;padding:10px 12px;border-radius:13px;min-height:46px}
.sc-count{margin:13px 2px 8px;font-size:14px;font-weight:650;color:var(--sc-muted)}
.sc-results{display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(min(100%,350px),1fr));align-items:start;padding-bottom:16px}
.sc-results>.empty{grid-column:1/-1}
.sc-card{min-width:0;background:var(--cos-card);border-radius:16px;border:1px solid var(--sc-rule);box-shadow:var(--cos-card-edge);padding:14px 15px 0}
.sc-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
.sc-head>div{min-width:0}
#schedBody .sc-head h3{margin:0;font-size:19px;line-height:1.25;color:#f5f7ff;font-weight:800;letter-spacing:-.015em}
.sc-names{font-weight:650;font-size:15px;color:#e1e8f4}
#schedBody .sc-open{flex:none;font-size:14px;font-weight:750;padding:8px 13px;border:1px solid var(--cos-lux-soft);background:var(--cos-lux-faint);color:var(--cos-lux-strong);border-radius:12px}
.sc-site{font-size:14px;color:var(--sc-muted);margin-top:5px}
.sc-diff,.sc-status{display:block;color:var(--sc-tone);font-size:15px;margin-top:12px}
.sc-diff{border-left:3px solid var(--sc-tone);padding:9px 11px;border-radius:3px 10px 10px 3px;background:color-mix(in srgb,var(--sc-tone) 8%,transparent)}
.sc-metric{display:flex;flex-wrap:wrap;gap:2px 10px;justify-content:space-between;align-items:baseline;font-weight:700}
.sc-metric span{font-size:14px}
.sc-time{margin-top:4px;color:#f6f8ff;font-size:15px;font-weight:650;font-variant-numeric:tabular-nums;text-wrap:pretty}
.sc-details{margin-top:12px;border-top:1px solid var(--sc-rule);font-size:14px;color:var(--sc-muted)}
.sc-read{padding:9px 0}
.sc-read b{color:#eef1f7}
@media(max-width:720px){
  .sc-controls{grid-template-columns:repeat(6,minmax(0,1fr));gap:7px}
  .sc-controls button{grid-column:span 3}
  #schedBody .sc-controls button{padding:9px 10px}
  #schedBody .sc-controls .sc-all{grid-column:5/7;justify-content:center;gap:8px}
  #schedBody .sc-controls .search{grid-area:3/1/4/5}
  .sc-results{grid-template-columns:minmax(0,1fr)}
}
@media(max-width:370px){
  .sc-overview,.sc-card{padding-inline:11px}
  #schedBody .sc-controls button{padding-inline:7px;font-size:13px}
  #schedBody .sc-controls button b{font-size:17px}
  .sc-heading{gap:7px}
}
`;
