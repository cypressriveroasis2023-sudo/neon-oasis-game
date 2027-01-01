/* Bold card look (James, 11 Dec 2026: "I really want them to be better and easier to look at and see ... more elegant and
   bolder and brighter between the colors we have there"; then "include the sd card tab also").
   Each unit-card section gets its own colour and line icon, so a menu is found by colour before it is read.
   These colours are chrome only: Up / Down / Unknown keep their own status colours, and a section colour never means a status.
   Icons are drawn here (24 grid, 2 stroke, the COS line style), never emoji, and carry no text, so no label changes. */

import {PICTURE_VIEWER_CSS} from './pictureViewer';
const SVG = (d: string) => '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + d + '</svg>';
export const BOLD_ICONS: Record<string, string> = {
  cam: SVG('<path d="M3 7.5h11a2 2 0 0 1 2 2v.8l5-3v9.4l-5-3v.8a2 2 0 0 1-2 2H3z"/>'),
  router: SVG('<rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 13V9.5M17 13V9.5M9 7a4.5 4.5 0 0 1 6 0M6.5 4.5a8 8 0 0 1 11 0"/><path d="M7 16.5h.01M10 16.5h.01"/>'),
  power: SVG('<path d="M13 2 4.5 13.5H11L10 22l8.5-11.5H12z"/>'),
  pin: SVG('<path d="M12 21s-7-6.1-7-11.4a7 7 0 0 1 14 0C19 14.9 12 21 12 21z"/><circle cx="12" cy="9.6" r="2.5"/>'),
  apps: SVG('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
  fix: SVG('<path d="M14.7 6.3a4 4 0 0 0-5.3 5.2L3 17.9V21h3.1l6.4-6.4a4 4 0 0 0 5.2-5.3l-2.6 2.6-2.5-.5-.5-2.5z"/>'),
  mail: SVG('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 7 8.5 6 8.5-6"/>'),
  details: SVG('<path d="M9 6h12M9 12h12M9 18h12"/><path d="M4 6h.01M4 12h.01M4 18h.01"/>'),
  hist: SVG('<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5"/><path d="M3.5 3.5v5h5M12 7.5V12l3 2"/>'),
  desk: SVG('<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m10 9 5 3-5 3z"/>'),
  alert: SVG('<path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5M12 17.2h.01"/>'),
  eye: SVG('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  cal: SVG('<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14h3M13 14h3M8 17.5h3"/>'),
  lock: SVG('<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3M12 14.5v2.5"/>'),
  shop: SVG('<path d="M3.5 10.5 12 4l8.5 6.5V20h-17z"/><path d="M9 20v-5.5h6V20"/>'),
  plug: SVG('<path d="M9 2.5v4.5M15 2.5v4.5M6.5 7h11v3.5a5.5 5.5 0 0 1-11 0zM12 16v5.5"/><path d="M3 3l18 18"/>'),
  ok: SVG('<circle cx="12" cy="12" r="9"/><path d="m8 12.2 2.8 2.8L16 9.5"/>'),
  sd: SVG('<path d="M8 3h7.5L19 6.5V20a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M10.5 3v3.5M13.5 3v3.5"/>'),
  search: SVG('<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>'),
  clip: SVG('<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 6v12M17 6v12M3 10h4M3 14h4M17 10h4M17 14h4"/>'),
  board: SVG('<rect x="3" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5"/>'),
  map: SVG('<path d="M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5z"/><path d="M9 4v13.5M15 6.5V20"/>'),
  bell: SVG('<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>'),
  wall: SVG('<rect x="3" y="4" width="8" height="6.5" rx="1.5"/><rect x="13" y="4" width="8" height="6.5" rx="1.5"/><rect x="3" y="13.5" width="8" height="6.5" rx="1.5"/><rect x="13" y="13.5" width="8" height="6.5" rx="1.5"/>'),
  check: SVG('<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2.8h6V4M8.5 12.5l2.3 2.3 4.7-5"/>'),
  person: SVG('<circle cx="12" cy="8" r="3.6"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>'),
  punch: SVG('<path d="M9 6h11M9 12h11M9 18h11"/><path d="m3.5 6 1.3 1.3L7 5M3.5 12l1.3 1.3L7 11M3.5 18l1.3 1.3L7 17"/>'),
  speaker: SVG('<path d="M3 9h4l6-5v16l-6-5H3zM16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14"/>'),
  network: SVG('<rect x="8" y="3" width="8" height="6" rx="1.5"/><rect x="2" y="16" width="7" height="5" rx="1"/><rect x="15" y="16" width="7" height="5" rx="1"/><path d="M12 9v3M5.5 16v-4h13v4"/>'),
  copy: SVG('<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h1"/>'),
  sliders: SVG('<path d="M3 6h10m4 0h4M3 12h4m4 0h10M3 18h10m4 0h4"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="15" cy="18" r="2"/>'),
  holiday: SVG('<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="m12 11.6 1.15 2.3 2.55.37-1.85 1.8.44 2.53L12 17.4l-2.29 1.2.44-2.53-1.85-1.8 2.55-.37z"/>'),
  chip: SVG('<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2.5V6M15 2.5V6M9 18v3.5M15 18v3.5M2.5 9H6M2.5 15H6M18 9h3.5M18 15h3.5"/>'),
};

/* One icon per section, by the title the card already uses. */
/* One gold for every section, tab and heading tile (James, 1 Jan 2027, phone photo of a unit card with a teal Email a
   vendor tile, an orange Fix record tile and grey ones: "Color"; the COS look is red, black, gold and white). The icon
   says which section it is; the colour no longer does. Up / Down / Unknown keep their own status colours. */
const GOLD = '#e2b544';
const TONES: Array<[RegExp, string, string]> = [
  [/^Cameras/, GOLD, 'cam'],
  [/^Router/, GOLD, 'router'],
  [/^Power/, GOLD, 'power'],
  [/^Where it is/, GOLD, 'pin'],
  [/^(Open in other apps|Other apps|VCC|Star4Live)/, GOLD, 'apps'],
  [/^Fix (the )?record/, GOLD, 'fix'],
  [/^Email a vendor/, GOLD, 'mail'],
  [/^Details/, GOLD, 'details'],
  [/^Set by hand/, GOLD, 'hist'],
  [/^Web ports/, GOLD, 'network'],
  [/^Camera settings/, GOLD, 'sliders'],
  [/^Match Watchful/, GOLD, 'check'],
  [/^Firmware/, GOLD, 'chip'],
  [/^Offline clips/, GOLD, 'clip'],
  [/^Camera Desk/, GOLD, 'desk'],
  [/^Holiday schedule/, GOLD, 'holiday'],
  [/^(Schedule|Watchful)/, GOLD, 'cal'],
  [/^Before it went offline/, GOLD, 'hist'],
  /* box headers across the board's tabs (James, 11 Dec 2026: "make it all look the same") */
  [/^(Truck inspections|Tech check)/, GOLD, 'check'],
  [/^(What is on each truck|Truck standard|Truck inventory|Shelf stock|Units)/, GOLD, 'shop'],
  [/^SIM/, GOLD, 'chip'],
  [/^What's going on/, GOLD, 'alert'],
  [/^(Sent to IT|Waiting on vendor)/, GOLD, 'mail'],
  [/^(Punch list|Fixed in the last|New since|Still down|Morning list)/, GOLD, 'punch'],
  [/^(Other COS screens|Open)$/, GOLD, 'apps'],
  [/^(What it says|What to do|Fix it)/, GOLD, 'fix'],
  [/^(Handoff|Returns|Check)/, GOLD, 'check'],
];
export function boldTone(title: string): {c: string, icon: string} {
  for (const [re, c, icon] of TONES) if (re.test(title)) return {c, icon};
  return {c: GOLD, icon: 'details'};
}
/* The coloured icon tile. Built with innerHTML from the fixed strings above only. */
export function boldIcon(name: string, cls = 'fi'): HTMLSpanElement {
  const s = document.createElement('span');
  s.className = cls; s.setAttribute('aria-hidden', 'true');
  s.innerHTML = BOLD_ICONS[name] || BOLD_ICONS.details;
  return s;
}
/* Paint an element (a fold or a shortcut) with its section colour and put the icon first. */
export function boldPaint(el: HTMLElement | null, title: string, iconInto?: HTMLElement | null): HTMLElement | null {
  if (!el) return el;
  const t = boldTone(title);
  el.style.setProperty('--tone', t.c);
  el.classList.add('bold');
  const at = iconInto || el;
  at.insertBefore(boldIcon(t.icon), at.firstChild);
  return el;
}

/* Every box heading gets its section's icon tile, whenever a tab or the card draws one (James, 11 Dec 2026: one look
   everywhere). The tile is an empty aria-hidden span, so the heading's text, which code and tests read, is unchanged. */
export function boldHeads(root: ParentNode & Node): () => void {
  let queued = false;
  const paint = () => {
    queued = false;
    root.querySelectorAll<HTMLElement>('.box>h3, .screens>h3').forEach(h3 => {
      if (h3.querySelector(':scope>.fi')) return;
      const t = boldTone((h3.textContent || '').trim());
      h3.classList.add('bh');
      h3.style.setProperty('--tone', t.c);
      if (h3.parentElement) h3.parentElement.style.setProperty('--tone', t.c);
      h3.insertBefore(boldIcon(t.icon), h3.firstChild);
    });
  };
  const ask = () => { if (!queued) { queued = true; requestAnimationFrame(paint); } };
  const mo = new MutationObserver(ask);
  mo.observe(root, { childList: true, subtree: true });
  ask();
  return () => mo.disconnect();
}

/* color-mix keeps every tint from the one --tone value; browsers without it fall back to the plain card. */
/* A line icon as a CSS mask, so a tab gets its icon from CSS alone (its text, which the tests and code read, is untouched). */
const MASK = (name: string) => 'url("data:image/svg+xml,' + encodeURIComponent(
  (BOLD_ICONS[name] || '').replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" fill="none" stroke="black" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" ')) + '")';
/* Each board tab: its icon and colour. Chrome only; the red Alerts / SD cards warning keeps its own red. */
/* The same icon tile as .fi, drawn in CSS: a dark line icon on the tone's gradient, with its glow. */
const ICON_URL = (name: string) => 'url("data:image/svg+xml,' + encodeURIComponent(
  (BOLD_ICONS[name] || '').replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" fill="none" stroke="%230b0e14" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" ').replace('%230b0e14', '#050404')) + '")';
const TILE = (size: number, radius: number) => `content:"";flex:none;display:inline-block;width:${size}px;height:${size}px;border-radius:${radius}px;
  background:var(--icu) center/60% no-repeat,linear-gradient(150deg,color-mix(in srgb,var(--tone) 82%,#fff),var(--tone) 45%,color-mix(in srgb,var(--tone) 72%,#000));
  box-shadow:0 5px 14px -4px color-mix(in srgb,var(--tone) 70%,transparent),inset 0 1px 0 rgba(255,255,255,.45);-webkit-mask:none;mask:none;opacity:1`;
const TABS: Array<[string, string, string]> = [
  ['tabBoard', 'board', GOLD], ['tabSites', 'pin', GOLD], ['tabMap', 'map', GOLD], ['tabCams', 'cam', GOLD], ['tabDown', 'bell', GOLD],
  ['tabWall', 'wall', GOLD], ['tabSd', 'sd', GOLD], ['tabSched', 'cal', GOLD], ['tabTech', 'check', GOLD], ['tabManager', 'person', GOLD],
  ['tabPunch', 'punch', GOLD], ['tabActivity', 'hist', GOLD],
  // 13 Dec 2026 (James's screenshot: the Footage tab had an empty icon tile)
  ['tabShelf', 'shop', GOLD], ['tabInvestigations', 'search', GOLD], ['tabFoot', 'desk', GOLD], ['tabMotion', 'eye', GOLD],
];
const TAB_CSS = TABS.map(([id, icon, c]) => `#${id}{--tone:${c};--ic:${MASK(icon)};--icu:${ICON_URL(icon)}}`).join('\n');
/* Counts and page headings: each gets its icon tile. Status counts keep their status colour (--c). */
const ICONS_FOR: Array<[string, string, string]> = [
  ['#kpi .tile.t-up', 'ok', 'var(--c)'], ['#kpi .tile.t-down', 'alert', 'var(--c)'], ['#kpi .tile.t-unknown', 'search', 'var(--c)'], ['#kpi .tile.t-issues', 'cam', 'var(--c)'],
  ['#kpi .field-total', 'pin', GOLD], ['#shoprow .mini:nth-child(1)', 'shop', GOLD], ['#shoprow .mini:nth-child(2)', 'ok', GOLD], ['#shoprow .mini:nth-child(3)', 'details', GOLD],
  ['#tvTiles .tile.t-up', 'ok', 'var(--c)'], ['#tvTiles .tile.t-down', 'alert', 'var(--c)'], ['#tvTiles .tile.t-unknown', 'search', 'var(--c)'], ['#tvTiles .tile.t-issues', 'cam', 'var(--c)'],
  ['#count', 'board', GOLD], ['#camCount', 'cam', GOLD], ['#punchCount', 'punch', GOLD], ['#actNote', 'hist', GOLD], ['#actCount', 'hist', GOLD],
  ['.dnhead .dnh', 'bell', GOLD], ['details.dnfold>summary', 'hist', GOLD], ['.wtop h2', 'wall', GOLD], ['#mapNote .mapkey>summary', 'map', GOLD],
];
const ICON_CSS = ICONS_FOR.map(([sel, icon, c]) => `#cosb ${sel}{--tone:${c};--icu:${ICON_URL(icon)}}`).join('\n');

export const BOLD_CSS = TAB_CSS + '\n' + ICON_CSS + PICTURE_VIEWER_CSS + `
/* ---------- tabs: one coloured icon each; phone = one clean scrolling row ---------- */
#cosb:not(.tv) .tabs .tab{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:7px;font-weight:750;white-space:nowrap}
#cosb:not(.tv) .tabs .tab::before{${TILE(24, 8)}}
#cosb .tabs #tabInvestigations[hidden]{display:none!important}
#cosb .tabs #tabFoot,#cosb .tabs #tabMotion{display:none!important}
#cosb .inv-sub{display:inline-flex;gap:4px;margin:2px 0 14px;padding:4px;border-radius:999px;border:1px solid #4b4430;background:#121110;max-width:100%}
#cosb .inv-sub[hidden]{display:none}
#cosb .inv-sub-btn{flex:0 0 auto;white-space:nowrap;min-height:38px;min-width:112px;padding:7px 18px;border:0;border-radius:999px;background:transparent;color:#d1ccc1;font:650 14px var(--body);cursor:pointer}
#cosb .inv-sub-btn:hover{color:#fff}
#cosb .inv-sub-btn[aria-pressed="true"]{background:var(--cos-gold-button,#e5c489);color:var(--cos-gold-button-ink,#ffffff);box-shadow:0 6px 18px -8px #d4af37}
@media(max-width:620px){#cosb .inv-sub{display:flex}#cosb .inv-sub-btn{flex:1 1 0;min-width:0}}
#cosb .inv-sub-btn:focus-visible{outline:2px solid var(--cos-lux-strong,#ecd4a3);outline-offset:2px}
#cosb #tabInvestigations[data-count]::after{content:attr(data-count);background:#e2b544;color:#1a1408;border-radius:20px;min-width:21px;padding:2px 6px;font-size:12px}
#cosb #tabInvestigations[data-count][data-urgent]::after{background:#e5243b;color:#fff}
#cosb:not(.tv) .tabs .tab:hover{color:#f4f3f0;border-color:color-mix(in srgb,var(--tone) 45%,transparent)}
#cosb:not(.tv) .tabs .tab[aria-selected="true"]{color:#fff;border-color:color-mix(in srgb,var(--tone) 75%,transparent);
  background:linear-gradient(160deg,color-mix(in srgb,var(--tone) 30%,transparent),color-mix(in srgb,var(--tone) 8%,transparent)),#121110;
  box-shadow:0 8px 20px -12px var(--tone),inset 0 1px 0 rgba(255,255,255,.08)}
#cosb:not(.tv) .tabs .tab[aria-selected="true"]::before{box-shadow:0 0 14px -1px var(--tone),inset 0 1px 0 rgba(255,255,255,.5)}
#cosb:not(.tv) .tabs .tab.alert::after{margin-left:2px}
#cosb:not(.tv) #tabSd.alert,#cosb:not(.tv) #tabDown.alert{color:#fff}
#cosb:not(.wide):not(.tv) .tabs{display:flex!important;grid-auto-flow:unset;gap:7px;overflow-x:auto;scroll-snap-type:x proximity;padding:2px 28px 4px 0;margin-right:-16px;
  -webkit-mask:linear-gradient(90deg,#000 82%,transparent);mask:linear-gradient(90deg,#000 82%,transparent)}
#cosb:not(.wide):not(.tv) .tabs .tab{flex:none!important;min-height:42px!important;padding:8px 14px!important;font-size:14.5px!important;border-radius:999px!important;scroll-snap-align:start}
.cosb.wide:not(.tv) .top .tabs{flex:1 1 auto!important;min-width:0;overflow-x:auto;gap:4px}
.cosb.wide:not(.tv) .top .tabs .tab{flex:none;padding:7px 10px;font-size:14px;gap:6px}
.cosb.wide:not(.tv) .top .tabs .tab::before{width:22px;height:22px;border-radius:7px}

/* ---------- desk: every tab uses the whole width (it shrank to its content, so it was thin and jumped) ---------- */
#cosb.wide:not(.tv)>main{margin-left:0;margin-right:0;width:100%;max-width:none;box-sizing:border-box;align-self:stretch}
#cosb.wide:not(.tv) #dnBody{max-width:none}
#cosb.wide:not(.tv) .dncards{display:grid;grid-template-columns:repeat(auto-fill,minmax(360px,1fr));gap:14px}
#cosb.wide:not(.tv) #viewPunch>*,#cosb.wide:not(.tv) #viewActivity>*{max-width:none}
/* SD cards on a desk: cards are packed in columns, so a short card no longer leaves a hole beside a tall one
   (James, 17 Dec 2026: "This looks bad in the desktop"). Order still runs worst first, down each column. */
@media (min-width:900px){#sdBody .sdlist{display:block!important;columns:420px 3;column-gap:14px}
  #sdBody .sdlist>.sdunit{display:block;width:100%;box-sizing:border-box;margin:0 0 14px;break-inside:avoid;-webkit-column-break-inside:avoid;page-break-inside:avoid}}
#cosb.wide:not(.tv) .wgrid{grid-template-columns:repeat(auto-fill,minmax(250px,1fr))}

/* ---------- Wall: the SD cards look ---------- */
.wtop{position:relative;overflow:hidden;margin:4px 0 14px;padding:18px 18px 14px;border-radius:20px;border:1px solid rgba(226,181,68,.34);
  background:radial-gradient(90% 120% at 100% 0%,rgba(226,181,68,.16),transparent 60%),linear-gradient(160deg,#131211,#0d0c0c)}
.wtop h2{margin:2px 0 4px!important;font-size:clamp(22px,3.2vw,28px)!important;font-weight:900;color:#fff!important;letter-spacing:-.015em}
.wtop h2{display:flex;align-items:center;gap:12px}
.wtop h2::before{${TILE(38, 12)}}
.wtop .note{color:#cec9bd}
.wstat{position:relative;overflow:hidden;min-height:96px;border-radius:18px!important;box-shadow:0 14px 28px -16px rgba(0,0,0,.7),inset 0 1px 0 rgba(255,255,255,.28)!important;border:0;cursor:pointer}
.wstat::after{content:"";position:absolute;right:-30px;top:-30px;width:110px;height:110px;border-radius:50%;background:rgba(255,255,255,.12)}
.wstat b{font-size:40px!important;font-weight:900;letter-spacing:-.02em}
.wstat span{font-size:15px!important;font-weight:850!important}
.wstat.w-down{background:linear-gradient(155deg,#ff6a6f,#d32a31 55%,#8f1117)!important}
.wstat.w-unknown{background:linear-gradient(155deg,#7d8799,#4e5668 55%,#30353f)!important}
.wstat.w-up{background:linear-gradient(155deg,#5ce898,#1fb25f 55%,#0d6c36)!important}
.wstat.w-pics{background:linear-gradient(155deg,#f3e2b8,#f2d680 55%,#9a7b3f)!important}
.wtile{border-radius:16px!important;box-shadow:0 12px 26px -18px #000!important}
.wtile video,.wtile .wpic{background:#050504}

/* ---------- Cameras, Punch list, Changes: cards with a colour edge ---------- */
#viewCams .row,#camList>*{border-radius:16px}
#viewCams .count,#viewPunch .count,#viewActivity .count{font-weight:850;letter-spacing:.12em}
#activity>li,#punchList>.row,#punchList>.fcard{border-radius:16px}
#viewActivity #actNote,#viewCams #camNote{color:#c5bfb1}
#cosb:not(.tv) .empty{border-radius:16px;border:1px dashed rgba(212,175,55,.28);background:rgba(212,175,55,.04);color:#dddad3;font-weight:650;padding:22px}
`.replace(/^/, '') + `
/* ---------- unit card: shortcut tiles ---------- */
#cosb #panel .card-shortcuts{grid-template-columns:repeat(3,minmax(0,1fr));grid-auto-rows:1fr;gap:9px;margin:12px 0 0}
#cosb #panel .card-shortcuts .card-jump.bold{scroll-margin-top:6px;position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;min-width:0;min-height:84px;padding:9px 6px;line-height:1.2;overflow-wrap:anywhere;text-align:center;text-wrap:balance;
  border-radius:16px;border:1px solid color-mix(in srgb,var(--tone) 42%,transparent);color:#f8f7f6;font-size:14px;font-weight:800;letter-spacing:.005em;text-decoration:none;
  background:#11100f;background:radial-gradient(120% 90% at 50% 0%,color-mix(in srgb,var(--tone) 30%,transparent),transparent 70%),linear-gradient(180deg,#131211,#0d0d0c);
  box-shadow:0 10px 22px -14px color-mix(in srgb,var(--tone) 80%,transparent),inset 0 1px 0 rgba(255,255,255,.07);transition:transform .12s,box-shadow .12s}
#cosb #panel .card-shortcuts .card-jump.bold:hover:not(:disabled){transform:translateY(-1px);box-shadow:0 14px 26px -12px color-mix(in srgb,var(--tone) 90%,transparent),inset 0 1px 0 rgba(255,255,255,.1)}
#cosb #panel .card-shortcuts .card-jump.bold .fi{width:38px;height:38px;border-radius:12px}
#cosb #panel .card-shortcuts .card-jump.bold small{font-size:11px;font-weight:700;color:color-mix(in srgb,var(--tone) 55%,#e7e5e0)}
#cosb #panel .card-shortcuts .card-jump.bold:disabled{opacity:.62;cursor:not-allowed;filter:saturate(.55)}
#cosb #panel .card-shortcuts a.card-app.bold{color:#f8f7f6}
#cosb #panel .card-shortcuts a.card-app.bold::after{content:"";position:absolute;top:8px;right:9px;margin:0;width:13px;height:13px;
  background:center/contain no-repeat url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M4 12L12 4M5 4H12V11' fill='none' stroke='%23f2d680' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")}
@media (min-width:621px){#cosb #panel .card-shortcuts{grid-template-columns:repeat(auto-fit,minmax(118px,1fr))}}

#cosb #panel .card-shortcuts .card-jump.bold[aria-expanded="true"]{border-color:var(--tone);box-shadow:inset 0 0 0 2px var(--tone)}
#cosb #panel .card-shortcuts .card-jump.bold:focus-visible,#cosb #cardBack button:focus-visible{outline:3px solid #fff;outline-offset:2px}
#cosb #panel .card-shortcuts .card-jump.bold small.attention{color:#ffd8a8}
@media(max-width:620px){
  #cosb #panel .card-shortcuts .card-jump.bold{font-size:13px;min-height:80px;padding:8px 4px}
  #cosb #panel .card-shortcuts .card-jump.bold .fi{width:32px;height:32px;border-radius:10px}
}
#cosb #cardSections[hidden],#cosb #cardSections>[hidden],#cosb #cardBack[hidden]{display:none!important}
#cosb #cardSections{min-width:0}
#cosb #cardBack{position:sticky;top:0;z-index:4;display:flex;gap:12px;align-items:center;justify-content:space-between;
  padding:6px 0;background:var(--bg);border-bottom:1px solid var(--line2)}
#cosb #cardBack strong{font-size:15px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
#cosb #cardBack button{flex:none;border-radius:12px;min-height:44px;background:#1f1e1c;color:#fbf9f3;border:1px solid #948971;
  font:inherit;font-size:15px;font-weight:800;padding:8px 14px;cursor:pointer}
#cosb #cardSections :focus{scroll-margin-top:64px}
#cosb #panel .tools #chkBox{margin:10px 0 0!important}

/* ---------- unit card: section menus (folds) ---------- */
#cosb #panel details.fold.bold{position:relative;overflow:hidden;border-radius:18px;border:1px solid color-mix(in srgb,var(--tone) 34%,transparent);
  background:#0e0e0d;background:linear-gradient(120deg,color-mix(in srgb,var(--tone) 13%,transparent),transparent 58%),#0e0e0d;
  box-shadow:0 12px 26px -20px color-mix(in srgb,var(--tone) 90%,transparent)}
#cosb #panel details.fold.bold::before{content:"";position:absolute;left:0;top:0;bottom:0;width:5px;background:var(--tone);box-shadow:0 0 14px var(--tone)}
#cosb #panel details.fold.bold>summary{display:grid;grid-template-columns:auto minmax(0,1fr) auto;grid-template-areas:"i t c" "i l c";column-gap:14px;row-gap:2px;align-items:center;padding:13px 14px 13px 18px;min-height:70px}
#cosb #panel details.fold.bold>summary .fi{grid-area:i}
#cosb #panel details.fold.bold>summary .ft{grid-area:t;font-size:17.5px;font-weight:850;letter-spacing:-.01em;color:#f9f8f7;line-height:1.15}
#cosb #panel details.fold.bold>summary .fl{grid-area:l;text-align:left;font-size:13.5px;font-weight:600;color:#d7d4cb;color:color-mix(in srgb,var(--tone) 45%,#e1ded7);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#cosb #panel details.fold.bold>summary::after{grid-area:c;margin:0;width:30px;height:30px;border:0;border-radius:50%;transform:none;
  background:color-mix(in srgb,var(--tone) 18%,transparent) no-repeat center/14px url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");transition:transform .15s}
#cosb #panel details.fold.bold[open]>summary::after{transform:rotate(180deg);margin:0}
#cosb #panel details.fold.bold[open]>summary{background:color-mix(in srgb,var(--tone) 11%,transparent);border-bottom:1px solid color-mix(in srgb,var(--tone) 30%,transparent)}
#cosb #panel details.fold.bold>summary:focus-visible{outline:3px solid var(--tone);outline-offset:-3px;border-radius:18px}

/* the icon tile, shared */
.fi{flex:none;display:grid;place-items:center;width:42px;height:42px;border-radius:13px;color:#050404;
  background:var(--tone,#b7b0a0);background:linear-gradient(150deg,color-mix(in srgb,var(--tone) 82%,#fff),var(--tone) 45%,color-mix(in srgb,var(--tone) 72%,#000));
  box-shadow:0 6px 16px -4px color-mix(in srgb,var(--tone) 60%,transparent),inset 0 1px 0 rgba(255,255,255,.45)}
.fi svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2.1;stroke-linecap:round;stroke-linejoin:round}

/* The Fleet row stays a single button. Give the image a compact place above the count. */
#cosb #list .row .side:has(.unit-thumb){display:block;max-width:clamp(88px,26vw,118px);text-align:center;line-height:1.1;font-size:16px}
#cosb #list .row .side:has(.unit-thumb) small{display:inline;font-size:12px;margin-left:4px}
#list .unit-thumb{display:block;position:relative;overflow:hidden;width:clamp(88px,26vw,118px);aspect-ratio:16/9;margin-bottom:6px;
  border:1px solid #4a432f;border-radius:10px;background:#121110}
.unit-thumb img,#unitPicture .pic-frame img{display:block;width:100%;height:100%;object-fit:cover}
.unit-thumb .thumb-age{position:absolute;right:0;bottom:0;padding:3px 6px;border-radius:7px 0 0;
  font:700 11px/1.15 var(--body);letter-spacing:0;background:rgba(7,6,6,.86);color:#fff}
#cosb #unitPicture[hidden]{display:none!important}
#cosb #unitPicture{min-width:0;overflow:hidden;flex:none;padding:10px;border-radius:18px;border:1px solid #47412e;
  background:linear-gradient(145deg,#1b1a18,#0f0f0e 70%);box-shadow:0 6px 15px #05091055}
#unitPicture .pic-head,#unitPicture .pic-tools{display:flex;gap:8px;align-items:center;justify-content:space-between;min-width:0}
#unitPicture .pic-head{margin-bottom:9px}
#unitPicture .pic-head strong{min-width:0;text-align:right;font-size:14px;overflow-wrap:anywhere;color:#fbf9f4}
#unitPicture .pic-source{display:flex;align-items:center;gap:6px;flex:none;color:#eee7d3;font-size:13px;font-weight:750}
#unitPicture .pic-source::before{content:"";width:18px;height:18px;background:currentColor;mask:${MASK('cam')} center/contain no-repeat}
#cosb #unitPicture select{min-width:0;width:auto;max-width:62%;min-height:44px;border:1px solid #62593f;border-radius:12px;
  background:#1c1b19;color:white;font:700 16px var(--body);padding:7px 9px;text-overflow:ellipsis}
#unitPicture .pic-frame{background:#080707;border-radius:12px;overflow:hidden;width:100%;aspect-ratio:16/9;max-height:42vh;
  display:grid;place-items:center;grid-template: minmax(0,1fr) / minmax(0,1fr);font-size:14px;color:#d5d1c7}
#unitPicture .pic-frame img{object-fit:contain}
#unitPicture .pic-frame+.pic-tools{margin-top:10px}
#unitPicture .pic-time{min-width:0;font-size:13px;font-weight:600;line-height:1.4;color:#e4e1db;font-variant-numeric:tabular-nums}
#cosb .thumb-age.old,#unitPicture .pic-time.old{color:#ffd182}
#cosb #unitPicture :is(.pic-refresh,.pic-refresh-all,.pic-check){flex:1;min-height:44px;border:1px solid rgba(238,231,211,.5);border-radius:12px;
  background:var(--cos-gold-button,#e5c489);color:#ffffff;cursor:pointer;font:800 14px/1.18 var(--body);padding:9px 12px}
#cosb #unitPicture .pic-refresh:before{content:"↻";display:inline-block;line-height:1;font-size:19px;vertical-align:-1px;margin-right:6px}
#cosb #unitPicture button:disabled{opacity:.76;cursor:progress}
#cosb #unitPicture :is(button,select):focus-visible{outline:3px solid #eee7d3;outline-offset:2px}
#unitPicture .pic-message{font-size:13px;line-height:1.4;color:#f3eedf;overflow-wrap:anywhere}
#unitPicture>.pic-message:not(:empty){margin-top:8px}
#unitPicture .pic-message:empty{display:none}
#cosb #unitPicture .pic-frame{position:relative;border:0;padding:0;cursor:zoom-in;font-family:inherit}
#cosb #unitPicture .pic-frame:has(img)::after{content:"";position:absolute;bottom:9px;right:9px;width:30px;height:30px;
  border:1px solid #ffffff45;border-radius:9px;background:#000a url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='18' height='18' viewBox='0 0 18 18' fill='none' stroke='white' stroke-width='1.7' stroke-linecap='round'%3E%3Cpath d='M2 6V2h4m6 0h4v4m0 6v4h-4m-6 0H2v-4'/%3E%3C/svg%3E") center no-repeat}
#unitPicture .pic-choices:not(:empty){display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,73px),1fr));
  gap:7px;margin-top:10px}
#cosb #unitPicture .pic-choice{display:flex;flex-direction:column;align-items:center;gap:3px;
  min-width:0;min-height:44px;overflow:hidden;cursor:pointer;position:relative;line-height:1.2;
  padding:3px 3px 6px;background:#0d0d0c;color:#f8f5eb;border:1px solid #47402d;border-radius:11px}
#cosb #unitPicture .pic-choice[aria-pressed=true]{background:#5f4a12;border-color:#eee7d3;box-shadow:0 0 0 1px #eee7d3}
#unitPicture .pic-mini{display:grid;place-items:center;aspect-ratio:16/9;width:100%;max-height:78px;overflow:hidden;
  background:#0a0a09;border-radius:7px;color:#bdb6a7}
#unitPicture .pic-mini img{width:100%;height:100%;min-height:0;object-fit:cover}
#unitPicture .pic-label{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
  font:700 12px/1.3 var(--body);margin-top:1px}
#unitPicture .pic-full-name{position:absolute;width:1px;height:1px;clip-path:inset(100%);overflow:hidden}
#unitPicture .pic-health{color:#eee7d3;font:750 11px/1.15 var(--body);white-space:nowrap}
#unitPicture .pic-health[data-health=Current]{color:#6ff0b9}
#unitPicture .pic-health[data-health=Overdue],#unitPicture .pic-health[data-health=Missing]{color:#ffcf73}
#unitPicture .pic-health[data-health=Failed]{color:#ffa6aa}
#unitPicture .pic-tools .pic-health{font-size:12px;display:inline-flex;align-items:center;gap:6px}
#unitPicture .pic-tools .pic-health::before{content:"";width:7px;height:7px;background:currentColor;border-radius:50%}
#unitPicture .pic-age{font:600 11px/1.12 var(--body);color:#d3cfc5}
#unitPicture .pic-time{text-align:right}
#unitPicture .pic-actions{display:flex;gap:9px;margin-top:11px}
#cosb #unitPicture .pic-refresh-all{flex:.8;background:#1e1d1b;color:#f5f0e3;border-color:#73684a}
#cosb #unitPicture .pic-check{flex:none}
#list .unit-thumb[data-health=Failed]{border-color:#d96772}
#list .unit-thumb[data-health=Failed] .thumb-age{color:#ffb1b8}

/* Camera list in the selected unit. Keep the separate fleet-wide list unchanged. */
#cosb #panel #cameraRows{--tone:#eee7d3;padding:clamp(10px,2vw,16px);border-radius:18px;
  border:1px solid #514a34;background:linear-gradient(165deg,#1a1a18 0,#0f0e0d 180px,#0b0b0a 390px)}
#cosb #panel #cameraRows>h3{display:flex;align-items:center;gap:12px;font-size:18px;font-weight:820;letter-spacing:-.015em;
  color:#fbf9f4;text-transform:none;margin:0 0 12px}
#cosb #cameraRows>h3 .fi{height:38px;width:38px}
#cosb #cameraRows .addr,#cosb #cameraRows .cam>.camaddr{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:3px 8px;
  border-radius:12px;margin:0;padding:10px 12px;background:#0d0d0c;border:1px solid #48412e}
#cosb #cameraRows .addr .k{font-size:11px;letter-spacing:.12em;color:#eee7d3}
#cosb #cameraRows .addr .ipline{line-height:1.2;font-size:19px;overflow-wrap:anywhere}
#cosb #cameraRows .addr>*:not(button),#cosb #cameraRows .camaddr>b,#cosb #cameraRows .camaddr>small{grid-column:1}
#cosb #cameraRows button.lk{grid-area:1/2/3/3;gap:6px;padding:8px 12px;color:#f4f0e3;border:1px solid #5c533b;background:#21201d}
#cosb #cameraRows button.lk:before{content:"";display:block;width:16px;height:16px;background:currentColor;mask:${MASK('copy')} center/contain no-repeat}
#cosb #panel #cameraRows .cam{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;min-width:0;margin-top:12px;padding:12px;border-radius:15px;
  background:linear-gradient(120deg,#1c1b19,#121211 70%);border:1px solid #49422f;box-shadow:0 6px 15px -9px #030303}
#cosb #cameraRows .device-head{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:9px;align-items:center}
#cosb #cameraRows .device-head b{font-size:16px;font-weight:780;line-height:1.24;color:#fcfaf6;overflow-wrap:anywhere}
#cosb #cameraRows .device-head .fi{display:grid;width:32px;height:32px;border-radius:10px;color:#0e0d0c}
#cosb #cameraRows .device-head .fi svg{width:19px;height:19px}
#cosb #cameraRows .device-head .cst{display:inline-flex;align-items:center;gap:6px;max-width:none;padding:5px 9px;border-radius:99px;
  color:var(--state);font-size:12px;line-height:1.2;font-weight:800;background:color-mix(in srgb,var(--state) 10%,#0b0b0a);
  border:1px solid color-mix(in srgb,var(--state) 30%,transparent);white-space:nowrap}
#cosb #cameraRows .cst:before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor}
#cosb #cameraRows .cst.ok{--state:#61e7a6}
#cosb #cameraRows .cst.bad{--state:#ff9098}
#cosb #cameraRows .cst.unk{--state:#d6d2c8}
#cosb #cameraRows .device-note{margin:-3px 0 0;font-size:13px;line-height:1.35;color:#d8d4cb;overflow-wrap:anywhere}
#cosb #cameraRows .cam>.camaddr{border:0;padding:8px 10px}
#cosb #cameraRows .camaddr b{font-size:15px;line-height:1.3;font-variant-numeric:tabular-nums;overflow-wrap:anywhere;color:#fbf9f3}
#cosb #cameraRows .camaddr small{font-size:13px;color:#c8c3b7}
#cosb #cameraRows .allports{margin:9px 0 0;border-radius:12px;border:1px solid #48412e;background:#151413}
#cosb #cameraRows .allports>summary{padding:12px;min-height:44px;font-size:13px;line-height:1.35;font-weight:700;color:#ffffff}
#cosb #cameraRows .allports .ports{padding:0 9px 9px;margin:0}
#cosb #panel #cameraRows .camlinks,#cosb #panel :is(#cameraRows,#cardPorts) .ports{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(90px,100%),1fr));gap:8px}
#cosb #panel :is(#cameraRows,#cardPorts) .ports{grid-template-columns:repeat(auto-fit,minmax(min(104px,100%),1fr))}
#cosb #panel #cameraRows .camlinks{grid-auto-columns:1fr;grid-auto-flow:column;grid-template-columns:none}
#cosb #panel :is(#cameraRows,#cardPorts) .lk{display:flex;align-items:center;justify-content:center;min-height:44px;
  border-radius:11px;font-size:14px!important;font-weight:750;text-decoration:none;text-align:center;line-height:1.2}
#cosb #panel :is(#cameraRows,#cardPorts) a.lk{background:#3a3425;border:1px solid #6a5f44;color:#f4f0e2;gap:7px;padding:9px 7px!important}
#cosb #panel #cameraRows .camlinks a[href^="https:"]{color:#17140e;background:var(--cos-gold-button) #d4af37;border-color:#d4b472}
#cosb #cameraRows .camlinks a.lk::after{content:"";width:16px;height:16px;background:currentColor;mask:${MASK('apps')} center/contain no-repeat;margin:0}
#cosb #panel :is(#cameraRows,#cardPorts) :is(.lk,summary):focus-visible{outline:3px solid #fff;outline-offset:2px}
#cosb #panel :is(#cameraRows,#cardPorts) .lk:hover{filter:brightness(1.16)}
#cosb #cameraRows>.note{margin:12px 0 0;font-size:13px;color:#d2cdc3}
@media(max-width:365px){
  #cosb #cameraRows .device-head{grid-template-columns:minmax(0,1fr) auto}
  #cosb #cameraRows .device-head .fi{display:none}
  #cosb #cameraRows button.lk:before{display:none}
  #cosb #cameraRows button.lk{padding:8px}
  #cosb #panel #cameraRows .cam{padding:9px}
}

/* ---------- Camera Desk ---------- */
.desk .dk-hero{display:flex;align-items:center;gap:12px;margin:4px 0 14px;padding:12px 14px;border-radius:14px;
  background:linear-gradient(110deg,rgba(242,193,78,.22),rgba(242,193,78,.04) 70%);border:1px solid rgba(242,193,78,.35)}
.desk .dk-hero>div>b{display:block;font-size:15px;font-weight:850;color:#ffe3a3}
.desk .dk-hero>div>span{display:block;font-size:12.5px;color:#d9cfb8}
.desk .dk-cams{display:grid;grid-template-columns:repeat(auto-fill,minmax(128px,1fr));gap:8px;margin:0 0 14px}
.desk .dk-cam{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:14px;border:1px solid rgba(255,255,255,.12);background:#111110;color:#efeeea;font-weight:700;text-align:left}
.desk .dk-cam .fi{--tone:#eee7d3;width:32px;height:32px;border-radius:10px}
.desk .dk-cam .fi svg{width:18px;height:18px}
.desk .dk-cam>span:last-child{font-size:15px;font-weight:850;line-height:1.15}
.desk .dk-cam small{display:block;font-size:11.5px;font-weight:600;opacity:.7}
.desk .dk-cam[aria-pressed="true"]{background:linear-gradient(150deg,rgba(242,193,78,.28),rgba(242,193,78,.08));border-color:#f2c14e;color:#fff3d1;box-shadow:0 0 0 1px rgba(242,193,78,.5),0 10px 22px -14px #f2c14e}
.desk .dk-cam[aria-pressed="true"] .fi{--tone:#f2c14e}
.desk .dk-step{position:relative;margin:0 0 12px;padding:14px 14px 12px;border-radius:16px;background:#100f0e;border:1px solid rgba(255,255,255,.08)}
.desk .dk-step>h4{display:flex;align-items:center;gap:10px;margin:0 0 10px;font-size:16px;font-weight:850;color:#f9f8f7}
.desk .dk-step>h4 .n{display:grid;place-items:center;width:28px;height:28px;border-radius:50%;font-size:14px;font-weight:900;color:#080707;background:linear-gradient(150deg,#ffe29a,#f2c14e 55%,#b9861d);box-shadow:0 4px 12px -4px #f2c14e}
.desk .dk-row{margin:0 0 4px}
.desk .dk-row label{font-weight:700;opacity:1;color:#c5bfb1}
.desk .dk-row input,.desk .dk-row select{border-color:rgba(255,255,255,.16);background:#0a0909;border-radius:10px;padding:9px 10px}
.desk .dk-go{border-radius:12px;padding:11px 18px;background:linear-gradient(150deg,#ffe29a,#f2c14e 55%,#c9952a);box-shadow:0 8px 20px -10px #f2c14e,inset 0 1px 0 rgba(255,255,255,.55)}
.desk .dk-go.alt{background:#171614;border:1px solid rgba(255,255,255,.18);box-shadow:none;color:#f1efec}
.desk .dk-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:12px 0 10px}
.desk .dk-stat{padding:10px 12px;border-radius:12px;background:#0c0b0a;border:1px solid rgba(255,255,255,.07)}
.desk .dk-stat b{display:block;font-size:22px;font-weight:900;line-height:1.05;color:#fff}
.desk .dk-stat span{font-size:12px;font-weight:700;color:#bdb7a8}
.desk .dk-stat.rec b{color:#eee7d3}.desk .dk-stat.mot b{color:#ffcf4d}.desk .dk-stat.gap b{color:#ff8a8f}
.desk .dk-bar{height:44px;border-radius:12px;margin:4px 0 4px;background:#2a1216;
  background:repeating-linear-gradient(135deg,rgba(255,107,114,.22) 0 6px,rgba(255,107,114,.08) 6px 12px),#170d10;box-shadow:inset 0 0 0 1px rgba(255,255,255,.08)}
.desk .dk-bar i{background:linear-gradient(180deg,#eee7d3,#eee7d3);box-shadow:inset 0 1px 0 rgba(255,255,255,.35)}
.desk .dk-bar i.m{top:0;bottom:0;min-width:4px;background:linear-gradient(180deg,#ffe07a,#ffb21f);box-shadow:0 0 10px #ffc23d}
.desk .dk-ticks{position:relative;height:14px;margin:0 0 2px}
.desk .dk-ticks span{position:absolute;top:0;transform:translateX(-50%);font-size:10.5px;font-weight:700;color:#a69d88;white-space:nowrap}
.desk .dk-ticks span:first-child{transform:none}.desk .dk-ticks span:last-child{transform:translateX(-100%)}
.desk .dk-key{display:flex;flex-wrap:wrap;gap:12px;font-size:12px;font-weight:700;color:#c2bcaf;margin:2px 0 10px}
.desk .dk-key i{display:inline-block;width:12px;height:12px;border-radius:4px;margin-right:6px;vertical-align:-2px}
.desk .dk-key .r{background:#eee7d3}.desk .dk-key .m{background:#ffc23d}.desk .dk-key .g{background:repeating-linear-gradient(135deg,rgba(255,107,114,.6) 0 3px,rgba(255,107,114,.2) 3px 6px)}
.desk .dk-ev{max-height:260px}
.desk .dk-ev li{padding:9px 4px;gap:10px}
.desk .dk-ev li>span{display:flex;align-items:center;gap:10px;font-weight:700}
.desk .dk-ev li>span::before{content:"";flex:none;width:10px;height:10px;border-radius:50%;background:#ffc23d;box-shadow:0 0 8px #ffc23d}
.desk .dk-ev.clips li>span::before{background:#eee7d3;box-shadow:0 0 8px #eee7d3}
.desk .dk-ev button{border-radius:10px;border-color:rgba(242,193,78,.55);color:#ffe3a3;font-weight:800;background:rgba(242,193,78,.08)}
.desk video{border-radius:14px;box-shadow:0 14px 30px -16px #000}
.desk .dk-info{grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}
.desk .dk-info>div{padding:9px 11px;border-radius:12px;background:#0c0b0a;border:1px solid rgba(255,255,255,.07)}
.desk .dk-info dt{font-size:11.5px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;opacity:1;color:#afa896}
.desk .dk-info dd{font-weight:700;color:#f6f5f3;word-break:break-word}
.desk .dk-info dd.bad{color:#ff8a8f}.desk .dk-info dd.good{color:#7ee2a8}
.desk .dk-msg{border-radius:12px;padding:10px 12px;font-weight:650}
.desk .dk-step>h4 .fi{--tone:#eee7d3;width:28px;height:28px;border-radius:9px}
.desk .dk-step>h4 .fi svg{width:16px;height:16px}
.desk .dk-hero .fi{width:40px;height:40px}

/* Keep these controls scoped to the narrow card. Footage and Motion share .desk. */
#cardDesk{scroll-margin-top:105px}
#cardDesk [hidden]{display:none!important}
#cardDesk .desk-body{container-type:inline-size;overflow-wrap:anywhere}
#cardDesk button,#cardDesk .dk-go,#cardDesk input,#cardDesk select{min-block-size:44px;max-width:100%;touch-action:manipulation}
#cardDesk :is(button,a,input,select):focus-visible,#cardDesk .dk-bar:focus-within{outline:3px solid #f8d78c;outline-offset:2px}
#cardDesk .dk-top{display:flex;align-items:center;justify-content:space-between;margin:-5px 0 4px;gap:8px;font-size:15px}
#cardDesk .dk-refresh{padding:0 2px;background:none;border:none;color:#ffda80;font:inherit;font-size:14px;cursor:pointer}
#cardDesk .dk-cams{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:0 0 12px}
#cardDesk .dk-cam{min-width:0;padding:10px;gap:8px}
#cardDesk .dk-cam:only-child{grid-column:1/-1}
#cardDesk .dk-cam small{font-size:12px}
#cardDesk .dk-nav{display:grid;grid-template-columns:.78fr 1.25fr 1.15fr;gap:3px;background:#090909;border:1px solid #393425;border-radius:14px;padding:4px;margin:0 0 12px}
#cardDesk .dk-nav button{padding:5px 3px;font-size:14px;font-weight:750;line-height:1.25;border:1px solid transparent;border-radius:10px;color:#dbd7cf;background:transparent}
#cardDesk .dk-nav button[aria-pressed=true]{background:#363022;color:#ffe39a;border-color:#ad8a41}
#cardDesk .dk-step{padding:12px}
#cardDesk h4{gap:8px;justify-content:space-between}
#cardDesk h4 small{font-size:13px;font-weight:650;color:#dddad2;text-align:right}
#cardDesk .dk-note,#cardDesk .dk-picked{margin:7px 0 0;font-size:13px;line-height:1.4;color:#d4d0c7}
#cardDesk .dk-picked{margin:10px 0;text-align:center;font-weight:700;color:#fff1cd;font-variant-numeric:tabular-nums}
#cardDesk .dk-row,#cardDesk .dk-nudge{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:0 0 10px}
#cardDesk .dk-row.dk-date{grid-template-columns:minmax(0,1fr) auto auto;gap:5px}
#cardDesk .dk-row.dk-time{grid-template-columns:minmax(0,1.25fr) minmax(0,1fr)}
#cardDesk .dk-nudge{grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-bottom:0}
#cardDesk .dk-quick{padding:6px 9px;cursor:pointer;background:#1c1b1a;color:#faf8f1;border-radius:10px;border:1px solid #48412e;font-weight:700;font-size:14px;font-family:inherit}
#cardDesk .dk-row label{min-width:0;font-size:13px;color:#dbd7cf;gap:5px}
#cardDesk .dk-row input,#cardDesk select{box-sizing:border-box;min-width:0;width:100%;font-weight:600;font-size:16px;line-height:normal;padding:7px;color:#fff}
#cardDesk ::-webkit-calendar-picker-indicator{padding:0;margin:0 0 0 2px}
#cardDesk .dk-wide{width:100%;font-size:16px}
#cardDesk .dk-msg{font-size:14px;line-height:1.4;scroll-margin-top:115px}
#cardDesk .dk-msg.warn{background:#3a2d18;color:#ffe298;border-left:3px solid #efba45}
#cardDesk .dk-msg.err{color:#ffc6c6;background:#361f29}
#cardDesk .dk-results,#cardDesk .dk-player,#cardDesk .dk-adjust,#cardDesk .dk-info,#cardDesk .dk-history{scroll-margin:110px 0 14px}
#cardDesk .dk-stat{min-width:0;padding:9px 5px;text-align:center}
#cardDesk .dk-stat b{font-size:16px;line-height:1.25}
#cardDesk .dk-stat span{font-size:12px}
#cardDesk .dk-stats{gap:5px}
#cardDesk .dk-bar{height:46px}
#cardDesk .dk-bar i{pointer-events:none;min-width:1px}
#cardDesk .dk-bar i.m{min-width:3px}
/* The thumb center travels the full bar, including the first and last recorded seconds. */
#cardDesk .dk-slider{appearance:none;display:block;position:absolute;top:0;left:-8px;width:calc(100% + 16px);max-width:none;height:100%;margin:0;padding:0;border:0;opacity:0;cursor:pointer;touch-action:pan-y}
#cardDesk .dk-slider::-webkit-slider-thumb{appearance:none;width:16px;height:44px;border:0}
#cardDesk .dk-slider::-moz-range-thumb{width:16px;height:44px;border:0}
#cardDesk .dk-marker{position:absolute;top:0;bottom:0;width:3px;background:white;box-shadow:0 0 0 1px #1a1a18;pointer-events:none}
#cardDesk .dk-marker:before{content:"";position:absolute;left:-5px;border:7px solid transparent;border-top:9px solid white}
#cardDesk .dk-axis{font-weight:700;font-size:12px;opacity:1;color:#d0cbc0}
#cardDesk .dk-ev{margin-top:6px;max-height:310px}
#cardDesk .dk-ev li{font-size:14px;line-height:1.3}
#cardDesk .dk-ev li .dk-note{margin-top:4px}
#cardDesk .dk-ev li :is(a,button){flex:none;padding:8px 10px;max-width:45%;font-size:14px}
#cardDesk .dk-links .dk-go{flex:1 1 116px;text-align:center;font-size:15px;padding:11px 6px}
#cardDesk .dk-history .dk-go,#cardDesk .dk-info+.dk-go{margin:8px 0 0}
#cardDesk .dk-info{grid-template-columns:repeat(2,minmax(0,1fr))}
#cardDesk .dk-info>div:last-child,#cardDesk .dk-info .dk-address{grid-column:1/-1}
#cardDesk .dk-key{margin:6px 0;gap:8px}
#cardDesk .dk-ev button{min-height:44px}
#cardDesk button:disabled{opacity:.6;cursor:wait}
@container (max-width:320px){
  #cardDesk .dk-row.dk-date{grid-template-columns:repeat(2,minmax(0,1fr))}
  #cardDesk .dk-date label{grid-column:1/-1}
  #cardDesk .dk-row.dk-time{grid-template-columns:minmax(0,1fr)}
  #cardDesk .dk-step{padding:10px}
  #cardDesk .dk-cam .fi{display:none}
  #cardDesk .dk-quick{padding:5px}
  #cardDesk .dk-row input{padding:6px 3px}
}

/* ---------- SD cards tab ---------- */
.sdhero{position:relative;overflow:hidden;margin:4px 0 14px;padding:18px 18px 16px;border-radius:20px;border:1px solid rgba(212,175,55,.28);
  background:radial-gradient(90% 120% at 100% 0%,rgba(212,175,55,.20),transparent 60%),linear-gradient(160deg,#131211,#0d0c0c)}
.sdhero .sdeyebrow{display:flex;align-items:center;gap:10px;font-size:12px;font-weight:850;letter-spacing:.14em;text-transform:uppercase;color:#f2d680}
.sdhero .sdeyebrow .fi{--tone:#f2d680;width:34px;height:34px;border-radius:11px}
.sdhero h2{margin:10px 0 2px;font-size:clamp(22px,3.4vw,30px);font-weight:900;letter-spacing:-.015em;color:#fff;line-height:1.12}
.sdhero h2 em{font-style:normal;color:#ff7a80}
.sdhero h2 em.ok{color:#5fe39a}
.sdhero .sdsub{margin:0 0 14px;font-size:13.5px;color:#cec9bd}
.sdribbon{display:flex;height:14px;border-radius:99px;overflow:hidden;background:#1b1a19;box-shadow:inset 0 0 0 1px rgba(255,255,255,.06)}
.sdribbon i{display:block;height:100%}
.sdribbon .sd-red{background:linear-gradient(90deg,#ff5d63,#d42a31)}.sdribbon .sd-amber{background:linear-gradient(90deg,#ffcf5c,#f19a1c)}
.sdribbon .sd-login{background:linear-gradient(90deg,#eee7d3,#eee7d3)}.sdribbon .sd-offline{background:linear-gradient(90deg,#ff9a5c,#d9541a)}.sdribbon .sd-grey{background:linear-gradient(90deg,#7a8496,#4d5565)}.sdribbon .sd-green{background:linear-gradient(90deg,#4fe08f,#17a356)}
.sdlegend{display:flex;flex-wrap:wrap;gap:6px 14px;margin:8px 0 0;font-size:12px;font-weight:700;color:#c5bfb1}
.sdlegend span::before{content:"";display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;background:var(--c)}
.sdhero .sdmeta{margin:12px 0 0;font-size:12px;color:#8e9aad}
.sdstats{gap:12px;margin:0 0 14px}
.sdstat{position:relative;overflow:hidden;min-height:112px;padding:14px 16px 14px;border-radius:18px;box-shadow:0 14px 28px -16px rgba(0,0,0,.7),inset 0 1px 0 rgba(255,255,255,.28)}
.sdstat::after{content:"";position:absolute;right:-30px;top:-30px;width:110px;height:110px;border-radius:50%;background:rgba(255,255,255,.12)}
.sdstat .fi{position:absolute;right:12px;top:12px;width:36px;height:36px;border-radius:12px;background:rgba(255,255,255,.22);box-shadow:none;color:inherit}
.sdstat b{font-size:44px;font-weight:900;letter-spacing:-.02em}
.sdstat span{font-size:16px;font-weight:850}
.sdstat.sd-red{background:linear-gradient(155deg,#ff6a6f,#d32a31 55%,#8f1117)}
.sdstat.sd-amber{background:linear-gradient(155deg,#ffd36a,#f5a524 55%,#b86c06)}
.sdstat.sd-login{background:linear-gradient(155deg,#eee7d3,#eee7d3 55%,#836719)}.sdstat.sd-offline{background:linear-gradient(155deg,#ff8a4a,#c2481a 55%,#6e2509)}.sdstat.sd-grey{background:linear-gradient(155deg,#7d8799,#4e5668 55%,#30353f)}
.sdstat.sd-green{background:linear-gradient(155deg,#5ce898,#1fb25f 55%,#0d6c36)}
.sdstat[aria-pressed="true"]{outline:3px solid #fff;outline-offset:3px;border-color:transparent}
.sdbar-ctl{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;margin:0 0 12px}
@media (min-width:900px){.sdbar-ctl{grid-template-columns:minmax(0,1fr) auto;align-items:center}}
.sdunit{border-radius:18px;padding:0;border-left:0;overflow:hidden;border:1px solid rgba(255,255,255,.08);background:#100f0e}
.sdunit .sdhead{margin:0;padding:14px 16px 12px;align-items:center;background:linear-gradient(100deg,color-mix(in srgb,var(--v) 22%,transparent),transparent 65%)}
.sdunit .sdhead b{font-size:18px;font-weight:900;letter-spacing:-.01em}
.sdunit.sd-red{--v:#ff5d63;border-color:rgba(255,93,99,.45)}.sdunit.sd-amber{--v:#ffb52e;border-color:rgba(255,181,46,.35)}
.sdunit.sd-green{--v:#3fd27f}.sdunit.sd-grey{--v:#7a8496}.sdunit.sd-offline{--v:#ff7a3d}.sdunit.sd-login{--v:#eee7d3}
.sdunit .sdopen{border:0;background:var(--cos-gold-button,linear-gradient(180deg,#f2d680,#d4af37 55%,#a88420)) #d4af37;color:var(--cos-gold-button-ink,#fff);font-weight:850;padding:8px 14px}
.sdcam{grid-template-columns:auto minmax(0,1fr);gap:12px;padding:12px 16px;border-top:1px solid rgba(255,255,255,.06);align-items:center}
.sdring{--p:0;--v:#7a8496;position:relative;width:58px;height:58px;border-radius:50%;display:grid;place-items:center;
  background:conic-gradient(var(--v) calc(var(--p)*1%),rgba(255,255,255,.08) 0)}
.sdring::before{content:"";position:absolute;inset:6px;border-radius:50%;background:#100f0e}
.sdring b{position:relative;font-size:14px;font-weight:900;line-height:1;color:#fff;text-align:center}
.sdring b small{display:block;font-size:9px;font-weight:800;letter-spacing:.05em;color:#b3ab9a;margin-top:2px}
.sdring.sd-red{--v:#ff5d63}.sdring.sd-amber{--v:#ffb52e}.sdring.sd-green{--v:#3fd27f}.sdring.sd-grey{--v:#7a8496}.sdring.sd-offline{--v:#ff7a3d}.sdring.sd-login{--v:#eee7d3}
.sdtxt{min-width:0}
.sdtxt .sdline{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;margin:0 0 3px}
.sdtxt .sdline b{font-size:14.5px;font-weight:800;color:#f6f6f4}
.sdtxt>span{display:block;font-size:13px;font-weight:600;color:#d7d4cb}
.sdfacts{display:flex;flex-wrap:wrap;gap:6px;margin-top:7px}
.sdfacts>span{display:inline-flex;align-items:center;gap:5px;padding:3px 8px;border-radius:8px;background:rgba(255,255,255,.06);font-size:11.5px;font-weight:750;color:#d4d0c7}
.sdfacts>span>.fi{width:16px;height:16px;border-radius:5px;box-shadow:none}
.sdfacts>span>.fi svg{width:11px;height:11px;stroke-width:2.6}
.sdpill{font-size:10.5px;padding:3px 8px}
/* SD cards, 29 Dec 2026: only card problems are loud; the rest are quiet tiles; nights and Tech scheduled per unit */
.sdstat.sdsoft{background:#171614;border:1px solid rgba(255,255,255,.10)}
.sdstat.sdsoft.sd-login b{color:#eee7d3}.sdstat.sdsoft.sd-offline b{color:#d7d4cb}.sdstat.sdsoft.sd-amber b{color:#ffd36a}
.sdstat.sdjob.sdzero{background:#14261c;border:1px solid rgba(63,210,127,.35)}.sdstat.sdjob.sdzero b{color:#3fd27f}
.sdhright{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end}
.sdnights{display:inline-block;padding:4px 9px;border-radius:999px;background:rgba(255,255,255,.08);color:#d7d4cb;font-size:11.5px;font-weight:850;white-space:nowrap}
.sdnights.new{background:#e3262d;color:#fff}
.sdsched{padding:10px 16px;border-top:1px solid rgba(255,255,255,.06);display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;font-size:13px;color:#d7d4cb}
.sdsched.open{display:block}.sdsched.on{background:rgba(242,214,128,.08)}.sdsched.on b{color:#f2d680}
.sdschedrow{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:8px}
.sdschedrow label{display:flex;align-items:center;gap:6px;font-weight:750}
.sdschedrow input{min-height:40px;border-radius:10px;border:1px solid #b8962e;background:#0e0d0c;color:#fff;padding:0 10px;font:inherit}
.sdschedrow input[type=text]{flex:1 1 200px}
.sdkind{padding:10px 16px;margin:0;border-top:1px solid rgba(255,255,255,.06);font-size:13px;color:#d7d4cb}
.sdheadsub{margin-top:-4px}
#sdBody .sdunit .sdmeta.sdmore{margin:0;padding:10px 16px 14px;font-size:12.5px;color:#beb8a9}
/* 30 Dec 2026: COS fixes it by itself; the card says what COS did, and a visit is the loud one */
#sdBody .sdunit .sdplain{margin:0;padding:12px 16px 4px;font-size:15.5px;line-height:1.4;color:#fff;font-weight:650}
#sdBody .sdcos{margin:10px 16px 12px;padding:12px 14px;border-radius:12px;display:flex;flex-direction:column;gap:4px;font-size:13.5px;line-height:1.4;color:#e4e2dc}
#sdBody .sdcos b{font-size:15px;color:#fff}
#sdBody .sdcos.physical{background:linear-gradient(180deg,rgba(227,38,45,.28),rgba(227,38,45,.14));border:1px solid rgba(255,103,103,.7)}
#sdBody .sdcos.physical b{color:#ffb4b4;font-size:16.5px}
#sdBody .sdcos.working{background:rgba(242,214,128,.12);border:1px solid rgba(242,214,128,.45)}
#sdBody .sdcos.working b::before{content:"";display:inline-block;width:9px;height:9px;border-radius:50%;background:#f2d680;margin-right:8px;vertical-align:1px;animation:sdpulse 1.6s ease-in-out infinite}
#sdBody .sdcos.wait{background:rgba(255,255,255,.05);border:1px dashed rgba(255,255,255,.18)}
#sdBody .sdcos.fixed{background:rgba(63,210,127,.12);border:1px solid rgba(63,210,127,.5)}
#sdBody .sdcos.fixed b{color:#8ff0b6}
@keyframes sdpulse{50%{opacity:.35}}
@media (prefers-reduced-motion:reduce){#sdBody .sdcos.working b::before{animation:none}}
#sdBody .sdunit.sdvisit{box-shadow:0 0 0 1px rgba(255,103,103,.55),0 8px 30px rgba(227,38,45,.18)}
#sdBody .sdmorecams{border-top:1px solid rgba(255,255,255,.06)}
#sdBody .sdmorecams>summary{cursor:pointer;list-style:none;padding:11px 16px;font-size:13px;font-weight:800;color:#beb8a9}
#sdBody .sdmorecams>summary::-webkit-details-marker{display:none}
#sdBody .sdmorecams>summary::after{content:" ▾";color:#f2d680}
#sdBody .sdmorecams[open]>summary::after{content:" ▴"}
#sdBody details.sdkey{margin:2px 0 10px}
#sdBody details.sdkey>summary{cursor:pointer;list-style:none;font-size:12.5px;color:#beb8a9;font-weight:700}
#sdBody details.sdkey>summary::-webkit-details-marker{display:none}
#sdBody details.sdkey p{margin:6px 0 0;font-size:12.5px;color:#beb8a9}
.sdstat.sdsoft.sd-green b{color:#3fd27f}

.sdokdot{display:inline-block;width:12px;height:12px;border-radius:50%;background:#3fd27f;margin-left:10px;vertical-align:middle;box-shadow:0 0 12px #3fd27f}


/* ---------- one look everywhere (James, 11 Dec 2026: "the icons with the light behind them ... on the tabs and on all the other things") ---------- */
/* count tiles: icon tile at the bottom right, in the count's own status colour */
#cosb #kpi :is(.tile,.field-total,.mini),#cosb #tvTiles .tile{position:relative}
#cosb #kpi :is(.tile,.field-total,.mini)::before,#cosb #tvTiles .tile::before{${TILE(32, 10)};position:absolute;right:10px;bottom:10px}
#cosb #kpi .tile.zero::before,#cosb #tvTiles .tile.zero::before{filter:saturate(.35);opacity:.6}
/* phone: the small counts have no room for a tile; the four big ones take it top right, where the arrow was */
#cosb:not(.wide):not(.mid):not(.tv) #kpi :is(.field-total,.mini)::before{display:none}
#cosb:not(.wide):not(.mid):not(.tv) #kpi .tile::before{width:28px;height:28px;border-radius:9px;right:9px;top:9px;bottom:auto}
#cosb:not(.wide):not(.mid):not(.tv) #kpi .tile::after{display:none}
#cosb #tvTiles .tile::before{width:clamp(28px,4.2vh,64px);height:clamp(28px,4.2vh,64px);border-radius:10px;right:10px;top:9px;bottom:auto}
#cosb #kpi .tile .lab::before{display:none}
/* list counts and page headings: icon tile in front */
#cosb :is(#count,#camCount,#punchCount,#actCount,#actNote):not(:empty){display:flex;align-items:center;gap:10px}
#cosb :is(#count,#camCount,#punchCount,#actCount,#actNote):not(:empty)::before{${TILE(28, 9)}}
#cosb .dnhead .dnh{display:flex;align-items:center;gap:12px}
#cosb .dnhead .dnh::before{${TILE(38, 12)}}
#cosb details.dnfold>summary{display:flex;align-items:center;gap:10px;justify-content:flex-start}
#cosb details.dnfold>summary>:last-child{margin-left:auto}
#cosb details.dnfold>summary::before{${TILE(26, 8)}}
#cosb #mapNote .mapkey>summary{display:flex;align-items:center;gap:10px}
#cosb #mapNote .mapkey>summary::before{${TILE(26, 8)}}
/* every box heading on every tab and on the unit card: the section's icon tile, then the title */
#cosb .box>h3.bh,#cosb .screens>h3.bh{display:flex;align-items:center;gap:10px;font-size:13px;letter-spacing:.1em;color:#e4e2dc}
#cosb .box>h3.bh>.fi,#cosb .screens>h3.bh>.fi{width:30px;height:30px;border-radius:10px}
#cosb .box>h3.bh>.fi svg,#cosb .screens>h3.bh>.fi svg{width:17px;height:17px}
/* boxes: the card graphite with a soft edge of their section colour */
#cosb:not(.tv) main .box:has(>h3.bh){border-radius:18px;border-color:color-mix(in srgb,var(--tone) 26%,rgba(255,255,255,.08));
  background:linear-gradient(120deg,color-mix(in srgb,var(--tone) 9%,transparent),transparent 55%),#0e0e0d}

/* Punch list. Keep the COS tile colors separate from equipment status. */
#viewPunch{container-type:inline-size;overflow-wrap:anywhere;padding-bottom:16px}
#viewPunch [hidden]{display:none!important}
#viewPunch :is(button,a,summary,input,select):focus-visible{outline:3px solid #fff;outline-offset:2px}
#punchChips{display:block;margin:10px 0 12px}
#punchChips .pl-nav{display:flex;align-items:stretch;flex-wrap:wrap;gap:9px}
#punchChips .pl-tile,#punchChips .pl-more{
  flex:1 1 150px;min-width:0;min-height:64px;display:flex;align-items:center;justify-content:flex-start;gap:10px;
  border-radius:15px;padding:10px 13px;font-size:14px;line-height:1.3;text-align:left;white-space:normal;font-weight:730;
  background:var(--cos-card);border:1px solid var(--cos-lux-faint);color:#e8e6e0;box-shadow:var(--cos-card-edge)}
#punchChips .pl-tile .fi{width:32px;height:32px;border-radius:10px}
#punchChips .pl-tile .fi svg{width:18px;height:18px}
#punchChips .pl-tile strong{font-size:17px;color:var(--tone);font-variant-numeric:tabular-nums}
#punchChips .pl-more{--tone:var(--cos-lux);flex:0 1 142px;justify-content:center;padding:8px 10px}
#punchChips .pl-more::after{content:"";width:7px;height:7px;flex:none;transform:rotate(45deg);border:solid currentColor;border-width:0 2px 2px 0;margin-bottom:4px}
#punchChips .pl-more[aria-expanded=true]::after{transform:rotate(225deg);margin:4px 0 0}
#punchChips .pl-nav button:is(:hover,[aria-pressed=true],[aria-expanded=true]){
  background:linear-gradient(125deg,color-mix(in srgb,var(--tone) 20%,transparent),transparent),#11110f;
  border-color:color-mix(in srgb,var(--tone) 75%,transparent);box-shadow:inset 0 1px 0 #ffffff16,0 6px 18px -14px var(--tone);color:white}
#punchChips .pl-extra{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;padding:12px;background:var(--cos-card-flat);border-radius:14px}
#punchChips .pl-extra .chip{min-height:44px;white-space:normal;font-size:14px;color:#e0ddd5}
#punchChips .pl-extra .chip[aria-pressed=true]{color:var(--cos-lux-strong);border-color:var(--cos-lux)}
#punchTools{display:flex;gap:10px;align-items:center}
#punchTools .pl-search,#punchTools select{
  border:1px solid var(--line2);border-radius:12px;background:#0c0b0a;color:#f4f3f1;min-height:46px;display:flex;align-items:center;
  gap:10px;padding:0 12px;font-size:15px;min-width:0}
#punchTools .pl-search{flex:1}
#punchTools .pl-search .fi{background:none;box-shadow:none;width:20px;height:20px;color:var(--cos-lux)}
#punchTools input{width:100%;min-width:0;height:44px;background:transparent;font:inherit;font-size:16px;color:#fff;border:0;padding:0}
#punchTools input::placeholder{color:#c0baac}
#punchTools select{flex:0 1 220px;cursor:pointer}
#cosb #viewPunch #punchCount{font-size:14px;letter-spacing:normal;text-transform:none;line-height:1.45;font-weight:550;margin:12px 0;color:#d4d0c7}
#cosb #viewPunch #punchList{display:grid;grid-template-columns:minmax(0,1fr);gap:11px;padding-bottom:12px}
#viewPunch .pl-task,#viewPunch .prow,#viewPunch .pl-history,#viewPunch .pl-notice{
  background:var(--cos-card);box-shadow:var(--cos-card-edge);border:1px solid var(--cos-lux-faint);border-radius:var(--cos-radius);
  padding:16px;min-width:0}
#viewPunch .pl-task,#viewPunch .prow{border-left:4px solid var(--c,var(--line2));grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:16px}
#viewPunch .pl-body{display:grid;gap:7px;min-width:0}
#viewPunch .fhead{display:flex;flex-wrap:wrap;justify-content:flex-start;align-items:center;gap:7px 10px}
#viewPunch .pl-unit{font-size:19px;font-weight:820;letter-spacing:-.02em}
#viewPunch .pl-status{font-size:13px;font-weight:780;padding:4px 9px;border-radius:8px;
  background:color-mix(in srgb,var(--c,#c2bcad) 15%,transparent);color:color-mix(in srgb,var(--c,#c2bcad) 65%,white)}
#viewPunch .pl-site{font-weight:530;font-size:14px;color:#c5bfb1}
#viewPunch .fwhat{font-size:15px;color:#e1ded7}
#viewPunch .pl-next{display:flex;gap:9px;align-items:baseline;font-size:15px;line-height:1.4;font-weight:570;color:#f9f8f7}
#viewPunch .pl-next b{color:var(--cos-lux);font-size:13px}
#viewPunch .frow{max-width:240px;display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}
#viewPunch :is(.fgo,.fopen,.pdone){display:inline-flex;align-items:center;justify-content:center;min-height:44px;min-width:0;
  font-size:14px;border-radius:12px;padding:10px 14px;font-weight:750;white-space:normal;text-align:center;text-decoration:none;cursor:pointer}
#viewPunch .fgo{background:var(--cos-gold-button) #d4af37;color:var(--cos-gold-button-ink);border:0;box-shadow:0 6px 15px -11px var(--cos-lux)}
#viewPunch .frow .fgo{flex-basis:100%}
#viewPunch :is(.fopen,.pdone){background:#11110f;border:1px solid var(--cos-lux-soft);color:var(--cos-ink)}
#viewPunch .frow .fopen{flex:1 1 auto}
#viewPunch :is(.fgo,.fopen,.pdone):hover:not(:disabled){filter:brightness(1.15)}
#viewPunch :is(.fgo,.fopen,.pdone):disabled{opacity:.55;cursor:default}
#viewPunch .pl-notice{font-size:14.5px;line-height:1.45;font-weight:620;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px}
#viewPunch .fsaid.up{color:#74e8ac}
#viewPunch .pl-notice.down,#viewPunch .fsaid.down{color:#ff969b}
#viewPunch .pl-notice.work{color:#f3dca8}
#viewPunch #punchProgress{border-color:var(--cos-lux-soft);font-variant-numeric:tabular-nums}
#viewPunch summary{cursor:pointer;color:var(--cos-lux-strong);font-weight:720;line-height:1.4;font-size:14px;padding:8px 0}
#viewPunch .pl-history summary{display:flex;align-items:center;gap:10px;--tone:#eee7d3}
#viewPunch .pl-history summary .fi{width:28px;height:28px;border-radius:9px}
#viewPunch .pl-history summary::after{content:"+";margin-left:auto;font-size:20px}
#viewPunch .pl-history[open] summary::after{content:"−"}
#viewPunch .pl-history,#viewPunch #punchTop{padding:8px 16px}
#viewPunch .pl-steps summary{padding:4px 0}
#viewPunch .pl-steps ol{color:#e4e2dc}
#viewPunch .prow .sub.ans{color:#f4dfb1}
#viewPunch .prow .pmain{min-height:44px;color:var(--tx)}
#viewPunch .prow:has(.pmain:enabled):hover{border-color:var(--cos-lux-soft)}
#viewPunch .prow>:only-child{grid-column:1/-1}
@container (max-width:875px){
  #punchChips .pl-nav{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
  #punchChips .pl-more{grid-column:1/-1;min-height:44px}
  #punchChips .pl-tile{min-height:54px;padding:9px;gap:8px}
  #viewPunch .pl-task,#viewPunch .prow{grid-template-columns:minmax(0,1fr);gap:12px;padding:14px}
  #viewPunch .frow{max-width:none}
  #viewPunch .frow .fgo{flex:1 1 auto}
}
@container (max-width:510px){
  #punchTools{display:grid;gap:7px;grid-template-columns:minmax(0,1fr)}
  #punchTools select{width:100%;font-size:16px}
  #punchChips .pl-tile{font-size:13px;gap:6px}
  #punchChips .pl-tile .fi{width:25px;height:25px;border-radius:8px}
  #punchChips .pl-tile strong{font-size:14px}
  #viewPunch .pl-site{flex-basis:100%}
  #viewPunch .pl-site:empty{display:none}
  #viewPunch .pl-next{display:block}
  #viewPunch .pl-next b{margin-right:8px}
  #viewPunch .frow>*{padding:9px 10px}
  #viewPunch .frow .fgo{flex-basis:100%}
  #viewPunch .cmp{grid-template-columns:1fr 1fr 1fr}
}
`;
