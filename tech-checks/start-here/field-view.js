// A little more of COS for the Service techs (James Martin, 31 Dec 2026: "i like the shelf, that way they can see the units
// onsite so they dont guess"; "i would like them to be able to populate the latest pics also").
// Two screens, both through the edge function cos-field-view on the tech's own sign-in:
//   The shelf in the shop: what IT has tested and ready, by kind, and what is not ready yet. Look only.
//   Unit pictures: find a unit, see each camera's last picture and how old it is, and Get new pictures (one camera at a time).
// Nothing here changes a camera, a unit or the shelf. No address, port or password is shown.
import {KINDS, needsText} from './shelf.js?v=shelf-came-20261229';

const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-field-view';
const node = (tag, text = '', cls = '') => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };
const press = (text, run, cls = 'sh-fv-go') => { const b = node('button', text, cls); b.type = 'button'; b.onclick = run; return b; };
const day = t => t ? new Date(t).toLocaleString('en-US', {timeZone: 'America/Chicago', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}) : '';

/** How old a picture is, in words a tech reads at a glance. Pure. */
export function age(at, now = Date.now()) {
  const t = Date.parse(at || ''); if (!Number.isFinite(t)) return 'No picture yet';
  const m = Math.max(0, Math.round((now - t) / 60000));
  if (m < 2) return 'Just now'; if (m < 60) return m + ' min ago';
  const h = Math.round(m / 60); if (h < 36) return h + (h === 1 ? ' hour ago' : ' hours ago');
  return Math.round(h / 24) + ' days ago';
}
/** Find units by what a tech types: number, kind or customer, letters and digits only. Pure. */
export function findUnits(units, typed, max = 30) {
  const q = String(typed || '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').trim();
  if (!q) return [];
  const words = q.split(/\s+/);
  const flat = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return units.filter(u => words.every(w => flat(u.unit).includes(w) || flat(u.customer).includes(w) || (/^\d+$/.test(w) && flat(u.unit).includes(w.padStart(3, '0'))))).slice(0, max);
}

export function fieldClient(context) {
  async function call(body) {
    let token = '';
    try { token = (await context.db.auth.getSession())?.data?.session?.access_token || ''; } catch {}
    if (!token) throw new Error('Sign in to Tech Check again.');
    let r;
    try { r = await fetch(URL_, {method: 'POST', cache: 'no-store', headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'}, body: JSON.stringify(body)}); }
    catch { throw new Error('No connection. Check your signal and try again.'); }
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.ok) throw new Error(typeof j?.error === 'string' ? j.error : 'COS could not answer just now. Try again.');
    return j;
  }
  return {shelf: () => call({action: 'shelf'}), units: () => call({action: 'units'}), unit: unit => call({action: 'unit', unit}), pictures: unit => call({action: 'pictures', unit})};
}

export async function openFieldShelf({context, sheet}) {
  const {body} = sheet('Shelf in the shop'), client = fieldClient(context);
  async function load() {
    body.replaceChildren(node('p', 'Reading the shelf\u2026', 'sh-note'));
    let d;
    try { d = await client.shelf(); } catch (e) { body.replaceChildren(node('p', e.message, 'sh-note'), press('Try again', () => void load())); return; }
    const ready = Array.isArray(d.ready) ? d.ready : [], waiting = Array.isArray(d.waiting) ? d.waiting : [];
    const top = node('p', ready.length === 1 ? '1 unit tested and ready' : ready.length + ' units tested and ready', 'sh-shelf-total');
    const rows = KINDS.map(type => {
      const on = ready.filter(r => r.type === type), wait = waiting.filter(w => w.type === type);
      const row = node('section', '', 'sh-shelf-row'), head = node('div', '', 'sh-shelf-head'); row.dataset.shKind = type; row.setAttribute('aria-label', type + ' shelf');
      head.append(node('h3', type), node('span', on.length ? on.length + ' ready' : 'None ready', 'sh-shelf-count'));
      head.lastChild.dataset.full = String(on.length > 0); row.append(head);
      if (on.length) { const units = node('div', '', 'sh-shelf-units'); units.append(...on.map(u => { const c = node('div', '', 'sh-shelf-unit'), w = node('div', '', 'sh-shelf-words'); w.append(node('strong', u.type + ' ' + u.tag), node('span', 'Ready', 'sh-shelf-ready'), node('small', 'Tested by ' + u.tested_by + ' \u00b7 ' + day(u.tested_at))); c.append(w); return c; })); row.append(units); }
      else row.append(node('p', 'Nothing on this shelf right now. Ask IT before you count on one.', 'sh-shelf-low'));
      if (wait.length) row.append(node('h4', 'Not ready yet', 'sh-shelf-waith'), ...wait.map(w => { const c = node('div', '', 'sh-shelf-unit sh-shelf-wait'), x = node('div', '', 'sh-shelf-words'); x.append(node('strong', w.type + ' ' + w.tag), node('span', 'Needs ' + needsText(w), 'sh-shelf-low')); c.append(x); return c; }));
      return row;
    });
    body.replaceChildren(top, node('p', 'Need one for a job or your truck? Ask IT to send it to you in Tech Check, then tap Receive a unit.', 'sh-note'), ...rows, press('Read again', () => void load(), 'sh-fv-alt'));
  }
  await load();
}

export async function openUnitPictures({context, sheet}) {
  const {body, d} = sheet('Unit pictures'), client = fieldClient(context);
  let units = null;
  const box = node('input', '', 'sh-input'); box.type = 'search'; box.placeholder = 'Unit number or customer'; box.setAttribute('aria-label', 'Find a unit');
  box.autocomplete = 'off'; box.inputMode = 'search';
  const list = node('div', '', 'sh-fv-list'), say = node('p', '', 'sh-note'); say.setAttribute('role', 'status');
  async function search() {
    body.replaceChildren(node('p', 'Type a unit number, like 247, or a customer name.', 'sh-note'), box, say, list);
    if (!units) {
      say.textContent = 'Reading units\u2026';
      try { units = (await client.units()).units || []; say.textContent = ''; } catch (e) { say.textContent = e.message; return; }
    }
    paint(); box.focus();
  }
  function paint() {
    const hits = findUnits(units || [], box.value);
    list.replaceChildren(...hits.map(u => { const b = press('', () => void show(u.unit), 'sh-fv-unit'); b.append(node('strong', u.unit), node('small', [u.customer, u.placement === 'SHOP' ? 'In the shop' : '', u.cameras + (u.cameras === 1 ? ' camera' : ' cameras')].filter(Boolean).join(' \u00b7 '))); return b; }));
    if (box.value.trim() && !hits.length) list.append(node('p', 'No unit COS can take a picture of matches that.', 'sh-note'));
  }
  box.oninput = paint;
  function camCard(c) {
    const card = node('figure', '', 'sh-fv-cam'); card.dataset.cam = String(c.id);
    const frame = node('div', '', 'sh-fv-pic');
    if (c.thumb || c.video) {
      const img = node('img'); img.alt = c.camera + ' last picture'; img.loading = 'lazy';
      img.onerror = () => { if (!c.video) { img.remove(); frame.append(node('span', 'Picture not loaded', 'sh-fv-none')); return; } const v = node('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = c.video + '#t=0.01'; v.setAttribute('aria-label', c.camera + ' last picture'); img.replaceWith(v); };
      img.src = c.thumb || c.video; if (!c.thumb) img.onerror();
      frame.append(img);
    } else frame.append(node('span', 'No picture yet', 'sh-fv-none'));
    const cap = node('figcaption'); const old = !c.takenAt || Date.now() - Date.parse(c.takenAt) > 3 * 3600e3;
    cap.append(node('strong', c.camera), node('span', age(c.takenAt), old ? 'sh-fv-old' : 'sh-fv-new'));
    if (c.why) cap.append(node('small', c.why, 'sh-shelf-low'));
    card.append(frame, cap); return card;
  }
  function draw(v, note) {
    const head = node('div', '', 'sh-fv-head');
    head.append(node('h3', v.unit), node('p', [v.customer, v.placement === 'SHOP' ? 'In the shop' : v.placement === 'FIELD' ? 'In the field' : ''].filter(Boolean).join(' \u00b7 '), 'sh-note'));
    const grid = node('div', '', 'sh-fv-grid'); grid.append(...(v.cameras || []).map(camCard));
    const go = press('Get new pictures', () => void fresh(v.unit, go));
    go.setAttribute('aria-label', 'Get new pictures of ' + v.unit);
    body.replaceChildren(press('\u2039 Find another unit', () => void search(), 'sh-fv-alt'), head, go, say, grid);
    say.textContent = note || '';
    d.scrollTop = 0; body.scrollTop = 0;
  }
  async function show(unit) {
    body.replaceChildren(node('p', 'Reading ' + unit + '\u2026', 'sh-note'));
    try { draw(await client.unit(unit)); } catch (e) { body.replaceChildren(node('p', e.message, 'sh-note'), press('Back', () => void search(), 'sh-fv-alt')); }
  }
  async function fresh(unit, go) {
    go.disabled = true; go.setAttribute('aria-busy', 'true');
    say.textContent = 'Asking each camera for a new picture, one at a time. This can take a minute on a weak signal\u2026';
    try {
      const v = await client.pictures(unit), got = (v.results || []).filter(r => r.ok).length, all = (v.results || []).length;
      draw(v, got === all ? 'New pictures from all ' + all + (all === 1 ? ' camera.' : ' cameras.') : got + ' of ' + all + ' cameras sent a new picture. ' + (v.results || []).filter(r => !r.ok).map(r => r.camera + ': ' + r.why).join(' '));
    } catch (e) { say.textContent = e.message; go.disabled = false; go.removeAttribute('aria-busy'); }
  }
  await search();
}
