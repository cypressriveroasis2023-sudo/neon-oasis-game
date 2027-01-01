// Load timing (James, 18 Dec 2026: "this whole app is super slow now"; he chose a readout over more guessing).
// Server logs showed his phone pausing about a second between the sign-in check answering and the next read,
// a pause the desk does not have, and nothing on the server can say why. This measures an open on the device
// itself: when the Tech Check page created this screen, when the code was ready, each read, when the board
// showed, and every stretch where the device was too busy to run a timer on time.
//
// It only reads the browser's own timing records and a clock. It sends nothing, reads no COS record and no
// sign-in value, and keeps the last three opens on this device only (James, 13 Dec: keep it on the phone).
// More > Load timing shows it; the person can copy the text or take a picture of it.

/** kb: kilobytes that came over the network for a file of this site; 0 = the device's saved copy; left out when the browser does not say. */
export type TimedRead = [start: number, end: number, name: string, kb?: number];
export type Stall = [at: number, ms: number];
export type LoadRecord = {
  at: string;
  device: string;
  /** Milliseconds from the Tech Check page starting to this screen being created (0 when opened on its own). */
  frameAt: number;
  /** When this probe first ran: the app's code was fetched, parsed and running. */
  codeAt: number;
  host: {answered: number; ready: number; loaded: number} | null;
  /** First time each board state was on screen: shell, loading, cameras, official. */
  seen: Record<string, number>;
  stalls: Stall[];
  reads: TimedRead[];
  code: TimedRead[];
  hidden: boolean;
  /** The Tech Check page's busy spells (from its cos-load-probe.js) and its slowest files. */
  hostBusy?: Stall[];
  hostFiles?: TimedRead[];
};

const KEY = 'cos.loadTiming.v1', KEEP = 3, TICK = 50, LATE = 100, WINDOW_MS = 45000, SETTLE_MS = 5000;
const MAX_STALLS = 80, MAX_READS = 60;

const seconds = (ms: number) => (Math.max(0, ms) / 1000).toFixed(2) + ' s';
const within = (stalls: Stall[], from: number, to: number) =>
  stalls.reduce((total, [at, ms]) => total + Math.max(0, Math.min(at + ms, to) - Math.max(at, from)), 0);

/** The readout, in plain words. Pure, so it is tested without a browser. */
export function summarize(load: LoadRecord): string[] {
  const out: string[] = [], reads = load.reads;
  // One fact a line, short enough for a phone; a note sits under its line.
  const line = (label: string, value: string, note = '') => { out.push(label + ': ' + value); if (note) out.push('   ' + note); };
  out.push('Load timing · ' + load.at + ' · ' + load.device);
  if (load.hidden) out.push('COS was in the background for part', 'of this open, so these times run long.');
  // Before this screen's own timer runs, the Tech Check page's timer says whether the device was working or the files were arriving.
  const before = load.hostBusy ? [...load.hostBusy, ...load.stalls] : null;
  const waited = (from: number, to: number) => before ? busy(before, from, to).replace('it was waiting', 'files were arriving') : '';
  if (load.frameAt > 0) { line('Tech Check page starting', seconds(load.frameAt), 'before this screen exists'); if (waited(0, load.frameAt)) out.push('   ' + waited(0, load.frameAt)); }
  line('COS code ready', '+' + seconds(load.codeAt - load.frameAt), waited(load.frameAt, load.codeAt));
  const signIn = reads.find(read => read[2] === 'cos-operations-pages');
  if (signIn) {
    line('Wait before sign-in check', '+' + seconds(signIn[0] - load.codeAt), busy(load.stalls, load.codeAt, signIn[0]));
    line('Sign-in check', seconds(signIn[1] - signIn[0]));
    const next = reads.find(read => read !== signIn && read[0] >= signIn[1] - 5);
    if (next) line('Pause before the next read', '+' + seconds(next[0] - signIn[1]), busy(load.stalls, signIn[1], next[0]));
    const cameras = reads.find(read => read[2] === 'cos-unit-camera-status');
    if (cameras) line('Camera status read', seconds(cameras[1] - cameras[0]));
    const board = reads.find(read => read !== signIn && read[2] === 'cos-operations-pages');
    if (board) line('Saved board read', seconds(board[1] - board[0]), 'done at ' + seconds(board[1]));
    if (board && load.seen.official) line('Building the board', '+' + seconds(load.seen.official - board[1]), busy(load.stalls, board[1], load.seen.official));
  } else out.push('No sign-in check was seen in this open.');
  for (const [state, label] of [['shell', 'COS frame on screen at'], ['cameras', 'Camera counts on screen at'], ['official', 'Official count on screen at']] as const)
    if (load.seen[state]) line(label, seconds(load.seen[state]));
  const total = load.stalls.reduce((sum, stall) => sum + stall[1], 0);
  line('Device too busy, total', seconds(total) + ' (' + load.stalls.length + ' times)');
  const worst = [...load.stalls].sort((a, b) => b[1] - a[1]).slice(0, 6);
  if (worst.length) { out.push('Longest busy spells:'); for (const [at, ms] of worst) out.push('   ' + seconds(ms) + ' at ' + seconds(at)); }
  if (load.hostBusy) line('Tech Check page busy', seconds(load.hostBusy.reduce((sum, stall) => sum + stall[1], 0)) + ' (' + load.hostBusy.length + ' times)');
  if (load.host) { out.push('Tech Check page itself:'); out.push('   answered ' + seconds(load.host.answered), '   ready ' + seconds(load.host.ready), '   loaded ' + seconds(load.host.loaded)); }
  const size = (kb?: number) => kb === undefined ? '' : kb === 0 ? '  saved copy' : '  ' + kb + ' KB';
  if (load.hostFiles?.length) {
    out.push('', 'Tech Check page, slowest files:');
    for (const [start, end, name, kb] of load.hostFiles) out.push('  ' + (start / 1000).toFixed(2) + ' to ' + seconds(end) + size(kb), '     ' + name.slice(0, 36));
  }
  out.push('', 'Code fetched (start to end):');
  for (const [start, end, name, kb] of load.code) out.push('  ' + (start / 1000).toFixed(2) + ' to ' + seconds(end) + size(kb), '     ' + name.slice(0, 36));
  out.push('', 'Reads (start to end):');
  for (const [start, end, name] of reads) out.push('  ' + (start / 1000).toFixed(2) + ' to ' + seconds(end) + '  ' + name);
  return out;
}
const busy = (stalls: Stall[], from: number, to: number) => {
  const ms = within(stalls, from, to);
  return to - from < 150 ? '' : ms >= 100 ? 'device busy for ' + seconds(ms) + ' of it' : 'device was free: it was waiting';
};

/** Only the last part of an address is kept: a file or function name, never a query, a record or a sign-in value. */
const shortName = (address: string) => {
  try { return (new URL(address).pathname.split('/').pop() || '').replace(/-[A-Za-z0-9_-]{8}(\.(?:js|css))$/, '$1').slice(0, 48); } catch { return ''; }
};
const device = () => {
  const agent = navigator.userAgent;
  return /iPhone/.test(agent) ? 'iPhone' : /iPad/.test(agent) ? 'iPad' : /Android/.test(agent) ? 'Android' : /Mac/.test(agent) ? 'Mac' : /Windows/.test(agent) ? 'Windows' : 'Other';
};

let live: LoadRecord | null = null, offset = 0, finished = false;

function collect(record: LoadRecord) {
  const reads: TimedRead[] = [], code: TimedRead[] = [];
  for (const entry of performance.getEntriesByType('resource') as PerformanceResourceTiming[]) {
    const name = shortName(entry.name);
    if (!name) continue;
    const row: TimedRead = [Math.round(entry.startTime + offset), Math.round(entry.responseEnd + offset), name];
    if (entry.initiatorType === 'fetch' || entry.initiatorType === 'xmlhttprequest') { if (reads.length < MAX_READS) reads.push(row); }
    else if (/\.js$/.test(name) && code.length < 12) code.push(sized(row, entry));
  }
  record.reads = reads.sort((a, b) => a[0] - b[0]);
  record.code = code.sort((a, b) => a[0] - b[0]);
  try {
    const page = window.parent !== window ? window.parent.performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined : undefined;
    record.host = page ? {answered: Math.round(page.responseEnd), ready: Math.round(page.domContentLoadedEventEnd), loaded: Math.round(page.loadEventEnd)} : null;
    if (window.parent !== window) {
      const host = window.parent as unknown as {__cosHostBusy?: unknown; performance: Performance};
      if (Array.isArray(host.__cosHostBusy)) record.hostBusy = host.__cosHostBusy.filter((row): row is Stall => Array.isArray(row) && row.length === 2 && row.every(Number.isFinite)).slice(0, MAX_STALLS);
      // The Tech Check page's own files, slowest first: its address is this site's, so the browser gives their sizes.
      record.hostFiles = (host.performance.getEntriesByType('resource') as PerformanceResourceTiming[])
        .filter(entry => entry.initiatorType !== 'fetch' && entry.initiatorType !== 'xmlhttprequest' && entry.initiatorType !== 'iframe' && shortName(entry.name))
        .sort((a, b) => b.duration - a.duration).slice(0, 8)
        .map(entry => sized([Math.round(entry.startTime), Math.round(entry.responseEnd), shortName(entry.name)], entry));
    }
  } catch { record.host = null; }
}
/** A file of this site carries its size; one from another site reports nothing, and is left without one.
 * So is one the app's service worker handed over: the browser reports 0 for those whether the worker had a saved
 * copy or asked the server, so a size there would read as "saved copy" when it may not be (seen live, 18 Dec). */
function sized(row: TimedRead, entry: PerformanceResourceTiming): TimedRead {
  if (entry.workerStart > 0) return row;
  let own = false;
  try { own = new URL(entry.name).origin === location.origin; } catch { /* no size */ }
  if (own && typeof entry.transferSize === 'number' && (entry.transferSize > 0 || entry.decodedBodySize > 0)) row[3] = entry.transferSize === 0 ? 0 : Math.max(1, Math.round(entry.transferSize / 1024));
  return row;
}
export function savedLoads(): LoadRecord[] {
  try {
    const value = JSON.parse(window.localStorage.getItem(KEY) || '[]');
    return Array.isArray(value) ? value.filter(row => row && typeof row.at === 'string' && Array.isArray(row.reads) && Array.isArray(row.stalls)).slice(0, KEEP) : [];
  } catch { return []; }
}
function finish() {
  if (!live || finished) return;
  finished = true;
  collect(live);
  try { window.localStorage.setItem(KEY, JSON.stringify([live, ...savedLoads()].slice(0, KEEP))); } catch { /* the readout still shows this open */ }
}

/** Called once as the app starts (main.tsx). */
export function startLoadProbe(): void {
  if (live || typeof window === 'undefined' || typeof performance === 'undefined') return;
  try { offset = window.parent !== window ? Math.round(performance.timeOrigin - window.parent.performance.timeOrigin) : 0; } catch { offset = 0; }
  if (!Number.isFinite(offset) || offset < 0) offset = 0;
  const started = performance.now();
  const record: LoadRecord = live = {
    at: new Date().toLocaleString([], {weekday: 'short', hour: 'numeric', minute: '2-digit'}), device: device(),
    frameAt: offset, codeAt: Math.round(started + offset), host: null, seen: {}, stalls: [], reads: [], code: [], hidden: document.hidden,
  };
  let last = started, officialAt = 0;
  const timer = window.setInterval(() => {
    const now = performance.now(), late = now - last - TICK;
    if (document.hidden) record.hidden = true;
    else if (late > LATE && record.stalls.length < MAX_STALLS) record.stalls.push([Math.round(last + TICK + offset), Math.round(late)]);
    last = now;
    if (!record.seen.shell && document.querySelector('.operations-shell')) record.seen.shell = Math.round(now + offset);
    const state = document.querySelector('[data-cos-board]')?.getAttribute('data-cos-board');
    if (state && /^[a-z]{1,16}$/.test(state) && !record.seen[state]) { record.seen[state] = Math.round(now + offset); if (state === 'official') officialAt = now; }
    if ((officialAt && now - officialAt > SETTLE_MS) || now - started > WINDOW_MS) { window.clearInterval(timer); finish(); }
  }, TICK);
}

const STYLE = '#cosLoadTiming{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;background:rgba(0,0,0,.72);padding:12px;box-sizing:border-box}'
  + '#cosLoadTiming .sheet{width:min(600px,100%);max-height:86vh;display:flex;flex-direction:column;gap:10px;box-sizing:border-box;padding:16px;border-radius:16px;background:var(--cos-card,#0c0c0e);color:#f3f1ea;border:1px solid var(--cos-lux-soft,#3a3320);font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}'
  + '#cosLoadTiming h2{margin:0;font-size:18px;color:var(--cos-lux,#f9f8f6)}#cosLoadTiming p{margin:0;color:#b9b6ac}'
  + '#cosLoadTiming pre{margin:0;flex:1;min-height:120px;overflow:auto;padding:12px;border-radius:10px;background:#000;border:1px solid #1c1c20;font:12.5px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre-wrap;word-break:break-word;-webkit-user-select:text;user-select:text}'
  + '#cosLoadTiming .row{display:flex;flex-wrap:wrap;gap:8px}#cosLoadTiming button{min-height:44px;padding:8px 14px;border-radius:10px;border:1px solid var(--cos-lux-soft,#3a3320);background:#0c0c0e;color:var(--cos-lux,#f9f8f6);font:600 14px system-ui,-apple-system,sans-serif;cursor:pointer}'
  + '#cosLoadTiming button[aria-pressed="true"],#cosLoadTiming button.main{background:linear-gradient(180deg,#f2d680,#d4af37) #d4af37;color:#0a0a0a;border-color:rgba(238,231,211,.5)}';

/** More > Load timing. Plain DOM, so no screen of the app changes to show it. */
export function openLoadTiming(): void {
  if (typeof document === 'undefined' || document.getElementById('cosLoadTiming')) return;
  const current = live ? {...live} : null;
  if (current && !finished) collect(current);
  const loads = [...(current && !finished ? [current] : []), ...savedLoads()].slice(0, KEEP);
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '') => { const node = document.createElement(tag); if (text) node.textContent = text; return node; };
  const root = make('div'), sheet = make('div'), style = make('style', STYLE), text = make('pre'), picks = make('div'), actions = make('div');
  root.id = 'cosLoadTiming'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Load timing');
  sheet.className = 'sheet'; picks.className = actions.className = 'row'; text.tabIndex = 0;
  const show = (index: number) => {
    text.textContent = loads[index] ? summarize(loads[index]).join('\n') : 'No open has been timed on this device yet. Close COS, open it again, wait for the board, then come back here.';
    [...picks.children].forEach((button, at) => button.setAttribute('aria-pressed', String(at === index)));
  };
  loads.forEach((load, index) => { const pick = make('button', index === 0 ? 'Latest open' : index === 1 ? 'The one before' : 'Two before'); pick.type = 'button'; pick.title = load.at; pick.onclick = () => show(index); picks.append(pick); });
  const close = () => { document.removeEventListener('keydown', key); root.remove(); };
  const key = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
  const copy = make('button', 'Copy'), done = make('button', 'Close');
  copy.type = done.type = 'button'; done.className = 'main';
  copy.onclick = () => { void navigator.clipboard?.writeText(text.textContent || '').then(() => { copy.textContent = 'Copied'; }, () => { copy.textContent = 'Select the text to copy'; }); };
  done.onclick = close;
  root.addEventListener('click', event => { if (event.target === root) close(); });
  document.addEventListener('keydown', key);
  actions.append(copy, done);
  sheet.append(make('h2', 'Load timing'), make('p', 'How long COS took to open on this device. It stays on this device.'), picks, text, actions);
  root.append(style, sheet);
  document.body.append(root);
  show(0);
  done.focus();
}
