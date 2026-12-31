// A little more of COS for the Service techs (James Martin, 31 Dec 2026: "i like the shelf, that way they can see the units
// onsite so they dont guess"; "i would like them to be able to populate the latest pics also").
// James chose pictures only, no shelf, and that Service opens on Tech Check with a Tech Check / COS switch on top.
// COS for Service is Unit pictures, through the edge function cos-field-view on the tech's own sign-in: find a unit,
// see each camera's last picture and how old it is, and Get new pictures (one camera at a time). Snipers and CAM Vs too
// (James, 31 Dec 2026: "yes"); theirs can be the last Watchful alarm picture, and the card says so.
// Nothing here changes a camera or a unit. No address, port or password is shown.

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
  return {units: () => call({action: 'units'}), unit: unit => call({action: 'unit', unit}), pictures: unit => call({action: 'pictures', unit})};
}

/** Unit pictures, drawn into `into` (the COS side of the Service home), or in a sheet when no `into` is given. */
export async function openUnitPictures({context, sheet, into}) {
  const {body, d} = into ? {body: into, d: into} : sheet('Unit pictures'), client = fieldClient(context);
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
    paint(); if (!into) box.focus();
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
    if (c.note) cap.append(node('small', c.note, 'sh-fv-note'));
    if (c.why) cap.append(node('small', c.why, 'sh-shelf-low'));
    card.append(frame, cap); return card;
  }
  function draw(v, note) {
    const head = node('div', '', 'sh-fv-head');
    head.append(node('h3', v.unit), node('p', [v.customer, v.placement === 'SHOP' ? 'In the shop' : v.placement === 'FIELD' ? 'In the field' : ''].filter(Boolean).join(' \u00b7 '), 'sh-note'));
    const grid = node('div', '', 'sh-fv-grid'); grid.append(...(v.cameras || []).map(camCard));
    if (!(v.cameras || []).length) grid.append(node('p', 'No picture yet. Tap Get new pictures.', 'sh-note'));
    const go = press('Get new pictures', () => void fresh(v.unit, go));
    go.setAttribute('aria-label', 'Get new pictures of ' + v.unit);
    body.replaceChildren(press('\u2039 Find another unit', () => void search(), 'sh-fv-alt'), head, go, say, grid);
    say.textContent = note || '';
    d.scrollTop = 0; body.scrollTop = 0; if (into) (into.closest('.sh-panel') || into).scrollIntoView?.({block: 'start'});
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
