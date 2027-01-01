// The style sheets the real Tech Check page (index.html) loads, in its own order, for a test page that is a stand-in.
// They go in first, so the screen styles a stand-in loads by script come after them, as on the real page.
import {readFileSync} from 'node:fs';
const root = new URL('../../../', import.meta.url);
const html = readFileSync(new URL('index.html', root), 'utf8');
export function realStyles() {
  const out = [];
  for (const m of html.matchAll(/<link\b[^>]*rel=["']stylesheet["'][^>]*>|<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    if (m[0].startsWith('<style')) { out.push(m[1]); continue; }
    const href = /href=["']([^"']+)["']/.exec(m[0])?.[1];
    if (!href || /^https?:/.test(href)) continue;
    out.push(readFileSync(new URL(href.split('?')[0], root), 'utf8'));
  }
  return out;
}
export async function withRealStyles(page) {
  await page.addInitScript(sheets => {
    const add = () => {
      if (!document.head || document.head.dataset.realStyles) return Boolean(document.head);
      document.head.dataset.realStyles = '1';
      const all = document.createDocumentFragment();
      for (const css of sheets) { const s = document.createElement('style'); s.textContent = css; all.append(s); }
      document.head.prepend(all); return true;
    };
    if (!add()) { const watch = new MutationObserver(() => { if (add()) watch.disconnect(); }); watch.observe(document, {childList: true, subtree: true}); }
  }, realStyles());
}
