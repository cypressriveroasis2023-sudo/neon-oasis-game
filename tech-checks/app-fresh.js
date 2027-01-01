// The newest version by itself (James, 28 Dec 2026: the shelf was live since 1 PM and Victor's phone, left open since the morning,
// never showed it). When someone comes back to the app after a minute or more away, this asks which version is published and, when
// this page is older, loads it again. Never while something is open or half typed, and never twice for the
// same version.
// James, 30 Dec 2026: "it refreshes the entire site sometimes and kicks me out of where i was". Coming back after a short break no
// longer loads the page again by itself: a small bar offers the new version and the person picks when. Only a page left alone for
// LONG (overnight, a long break) loads the new version by itself.
const KEY = 'cos.fresh.at', OFFER = 'cos.fresh.offer', AWAY = 60000, LONG = 3 * 3600000;
// Module scripts only: they stay in the page as they were loaded; icons and small helpers may be changed or taken out by it.
const tags = html => [...html.matchAll(/<script\b[^>]*type="module"[^>]*\bsrc="(\.\/[^"]+\?v=[^"]+)"/g)].map(m => m[1]);
/** Is a published file missing from what this page loaded? */
export const older = (published, loaded) => { const have = new Set(loaded), want = tags(published); return want.length > 0 && want.some(file => !have.has(file)); };
const appFile = html => /src="[^"]*?(assets\/index-[\w-]+\.js)"/.exec(html)?.[1] || '';
// Typed and not saved: a changed box in the page, or in a board drawn in its own root inside it.
function typed(root) {
  if (!root) return false;
  for (const el of root.querySelectorAll('input:not([type=search]):not([type=hidden]),textarea')) if (el.getClientRects().length && (el.type === 'checkbox' || el.type === 'radio' ? el.checked !== el.defaultChecked : el.value !== el.defaultValue)) return true;
  return [...root.querySelectorAll('*')].some(el => el.shadowRoot && typed(el.shadowRoot));
}
export function busy(doc) {
  if (doc.querySelector('dialog[open],.tc-transfer form,.cos-return-file,html.cos-view-as-open') || typed(doc)) return true;
  return [...doc.querySelectorAll('iframe')].some(f => { try { return Boolean(f.contentDocument && (f.contentDocument.querySelector('dialog[open]') || typed(f.contentDocument))); } catch { return false; } });
}
const read = async path => { const r = await fetch(path, {cache: 'no-cache'}); if (!r.ok) throw new Error('not read'); return r.text(); };
function offer(version, reload) {
  if (sessionStorage.getItem(OFFER) === version || document.getElementById('cosFreshBar')) return;
  sessionStorage.setItem(OFFER, version);
  const bar = document.createElement('div');
  bar.id = 'cosFreshBar'; bar.setAttribute('role', 'status');
  bar.style.cssText = 'position:fixed;left:50%;bottom:calc(84px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:9500;display:flex;align-items:center;gap:10px;max-width:calc(100vw - 24px);padding:10px 12px 10px 16px;border-radius:14px;background:#111110;color:#fff;border:1px solid rgba(226,181,68,.45);box-shadow:0 10px 30px rgba(0,0,0,.45);font:600 14px/1.3 system-ui,sans-serif';
  const words = document.createElement('span'); words.textContent = 'A new version of COS is ready.';
  const go = document.createElement('button'); go.type = 'button'; go.textContent = 'Update now';
  go.style.cssText = 'border:0;border-radius:10px;padding:8px 12px;background:linear-gradient(180deg,#f6dc84,#e2b544 55%,#c9962a) #d4af37;color:#1a1408;font:700 14px system-ui,sans-serif;cursor:pointer';
  const later = document.createElement('button'); later.type = 'button'; later.textContent = 'Later'; later.setAttribute('aria-label', 'Update later');
  later.style.cssText = 'border:0;background:none;color:#e6dfca;font:600 14px system-ui,sans-serif;cursor:pointer;padding:8px 4px';
  go.onclick = () => { sessionStorage.setItem(KEY, version); reload(); };
  later.onclick = () => bar.remove();
  bar.append(words, go, later); document.body.append(bar);
}
export async function check(reload = () => location.reload(), away = Infinity) {
  if (!navigator.onLine || window.self !== window.top || busy(document)) return;
  try {
    const loaded = [...document.querySelectorAll('script[src]')].map(n => n.getAttribute('src')), page = await read(new URL('./index.html', import.meta.url));
    let old = older(page, loaded), version = tags(page).join(' ');
    const frame = document.querySelector('#cosOperationsFrame,#cosITDailyFrame');
    if (!old && frame) {
      const now = appFile(await read(new URL('./operations/dist/index.html', import.meta.url))), have = [...(frame.contentDocument?.scripts || [])].map(s => s.src).find(s => /assets\/index-/.test(s)) || '';
      old = Boolean(now && have && !have.endsWith(now)); version += ' ' + now;
    }
    if (!old || document.visibilityState !== 'visible' || busy(document)) return;
    if (sessionStorage.getItem(KEY) === version) return;
    if (away < LONG) { offer(version, reload); return; }
    sessionStorage.setItem(KEY, version); reload();
  } catch { /* no signal: the page stays as it is and is asked again next time */ }
}
if (typeof document !== 'undefined') {
  let left = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { left = Date.now(); return; }
    if (left && Date.now() - left >= AWAY) void check(undefined, Date.now() - left);
    left = 0;
  });
}
