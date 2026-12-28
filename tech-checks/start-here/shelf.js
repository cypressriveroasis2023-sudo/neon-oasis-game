// Shelf stock (James, 28 Dec 2026): IT tests a unit once and puts it on the shelf. When a tech needs one: Transfer to tech, pick
// who, done. The tech takes it off the shelf and signs. The database decides (database-maintenance/techcheck-shelf-stock-v1.sql).
import '../tech-check-rules.js';
import {transferClient, transferJpeg, deviceDraft} from '../transfers/client.js';
import {matchesEquipment, equipmentEligible} from '../transfers/equipment-search.js';

export const KINDS = ['Sniper', 'Ranger', 'Spotter', 'Solar Spotter'];
const BUCKET = 'techcheck-transfer-evidence', SKIP = ['delivery_batteries_charged_ok', 'helios_battery_box_installed_ok', 'helios_battery_120v_charged_ok'];
const node = (tag, text = '', cls = '') => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };
const press = (text, run, cls) => { const b = node('button', text, cls); b.type = 'button'; b.onclick = run; return b; };
const day = t => new Date(t).toLocaleDateString('en-US', {timeZone: 'America/Chicago', month: 'short', day: 'numeric'});
// One ready unit of each kind per truck is the goal: a swap never waits on a test.
export function shelfShort(ready, techs) { return KINDS.map(type => ({type, have: ready.filter(r => r.type === type).length, want: Math.max(1, techs.length)})).filter(k => k.have < k.want); }
export function shelfTests(unit) {
  return window.TechCheckRules.itChecklist({equipment_type: unit.workflow_type, purpose: 'BACKUP', unit_tag: unit.unit_tag, required_battery_count: 0}, 1)
    .filter(s => s.kind === 'bool' && !SKIP.includes(s.field))
    .map(s => ({field: s.field, label: unit.workflow_type === 'Ranger' && s.field === 'functions_ok' ? 'Do the camera, MPPT, router and all required functions work correctly?' : s.label.replaceAll('{UNIT}', unit.unit_tag).replaceAll('2026 Unit Tracker', '2027 Unit Tracker')}));
}
export function shelfClient(context) {
  const actor = context.getSession()?.user?.id;
  const rpc = async (name, args = {}) => {
    const {data, error} = await context.db.rpc(name, args);
    if (error) throw Object.assign(new Error(error.message || 'That did not save. Check your signal and tap again.'), {missing: error.code === 'PGRST202'});
    if (!data || !Array.isArray(data.ready) || !Array.isArray(data.techs)) throw new Error('The shelf answer was not understood. Try again.');
    return data;
  };
  const upload = async (id, blob) => {
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map(n => n.toString(16).padStart(2, '0')).join('');
    const path = actor + '/' + id + '/' + hash + '.jpg', {error} = await context.db.storage.from(BUCKET).upload(path, blob, {contentType: 'image/jpeg', upsert: false});
    if (error && String(error.statusCode) !== '409') throw new Error('The photo did not upload. Check your signal and tap again. Nothing was lost.');
    return path;
  };
  return {
    actor, read: () => rpc('shelf_v1'), remove: id => rpc('shelf_remove_v1', {p_id: id}),
    put: async (id, key, checks, blob) => rpc('shelf_put_v1', {p_id: id, p_key: key, p_checks: checks, p_photo: await upload(id, blob)}),
    async send(unit, tech, request) {
      let id = unit.id, photo = unit.photo;
      if (!unit.direct) {
        const {data, error} = await context.db.storage.from(BUCKET).createSignedUrl(photo, 300);
        if (error || !data?.signedUrl) throw new Error('The shelf photo did not load. Tap again.');
        const got = await fetch(data.signedUrl); if (!got.ok) throw new Error('The shelf photo did not load. Tap again.');
        id = request; photo = await upload(id, new Blob([await got.arrayBuffer()], {type: 'image/jpeg'}));
      }
      return rpc('shelf_send_v1', {p_id: unit.id, p_service: tech, p_request: id, p_photo: photo});
    }
  };
}

export async function shelfStock({context, sheet, changed = () => {}}) {
  const {body, d} = sheet('Shelf stock'), client = shelfClient(context), draftKey = 'shelf:test:' + client.actor;
  d.classList.add('sh-shelf');
  let data = null;
  const say = text => { const p = node('p', text, 'sh-shelf-said'); p.setAttribute('role', 'status'); body.prepend(p); d.scrollTop = 0; body.scrollTop = 0; };
  async function load(note) {
    body.replaceChildren(node('p', 'Reading the shelf\u2026', 'sh-note'));
    try { data = await client.read(); } catch (e) { body.replaceChildren(node('p', e.message, 'sh-note'), press('Try again', () => void load(), 'sh-shelf-go')); return; }
    list(note);
  }
  function list(note) {
    body.replaceChildren();
    const short = shelfShort(data.ready, data.techs);
    if (short.length) { const box = node('div', '', 'sh-shelf-short'); box.append(node('strong', 'Get these ready'), ...short.map(k => node('p', k.type + ': ' + k.have + ' on the shelf, keep ' + k.want))); body.append(box); }
    body.append(press('Test a unit and shelve it', () => void pick(), data.ready.length ? 'sh-shelf-alt' : 'sh-shelf-go'));
    if (!data.ready.length) body.append(node('p', 'Nothing is on the shelf yet.', 'sh-note'));
    for (const u of data.ready) {
      const card = node('section', '', 'sh-shelf-unit'); card.dataset.shShelf = u.key;
      const send = press('Transfer to tech', () => who(card, u), 'sh-shelf-go');
      card.append(node('h3', u.type + ' ' + u.tag), node('small', 'Tested by ' + u.tested_by + ' \u00b7 ' + day(u.tested_at)), send);
      body.append(card);
    }
    if (note) say(note);
  }
  function who(card, u) {
    const name = u.type + ' ' + u.tag, request = crypto.randomUUID(), said = node('p', '', 'sh-note'); said.setAttribute('role', 'status');
    const all = data.techs.map(t => press(t.name, async () => {
      for (const b of all) b.disabled = true; said.textContent = 'Sending\u2026';
      try { data = await client.send(u, t.id, request); changed(); list(name + ' is on its way to ' + t.name + '. They get it from the shelf and tap Receive.'); }
      catch (e) { said.textContent = e.message; for (const b of all) b.disabled = false; }
    }, 'sh-shelf-go'));
    const off = press('Take it off the shelf', async () => { off.disabled = true; try { data = await client.remove(u.id); changed(); list(name + ' is off the shelf.'); } catch (e) { said.textContent = e.message; off.disabled = false; } }, 'sh-shelf-alt');
    card.replaceChildren(node('h3', name), node('p', 'Who gets it?', 'sh-now'), ...all, said, off, press('Back', () => list(), 'sh-shelf-alt'));
  }
  async function pick() {
    const saved = await deviceDraft(draftKey).catch(() => null);
    body.replaceChildren(node('p', 'Reading the shop units\u2026', 'sh-note'));
    let units;
    try { units = (await transferClient(context).read()).equipment.filter(e => KINDS.includes(e.family) && equipmentEligible(e) && !data.ready.some(r => r.key === e.equipment_key)); }
    catch (e) { list(e.message); return; }
    const find = node('input', '', 'sh-input'); find.type = 'search'; find.placeholder = 'Unit number, like 322'; find.setAttribute('aria-label', 'Find a unit to test');
    const hits = node('div', '', 'sh-shelf-hits');
    const paint = () => {
      const q = find.value.trim(), found = q ? units.filter(u => matchesEquipment(u, q)).slice(0, 8) : [];
      hits.replaceChildren(...found.map(u => press(u.family + ' ' + u.unit_tag, () => run(u), 'sh-shelf-alt')), ...(q && !found.length ? [node('p', 'No free shop unit with that number.', 'sh-note')] : []));
    };
    find.oninput = paint;
    body.replaceChildren(node('h3', 'Which unit are you testing?'), find, hits);
    const again = saved && units.find(u => u.equipment_key === saved.key);
    if (again) body.append(press('Go on with ' + again.family + ' ' + again.unit_tag, () => run(again, saved), 'sh-shelf-go'));
    body.append(press('Back', () => list(), 'sh-shelf-alt'));
  }
  // Every tap is kept on this phone, so closing the app loses nothing.
  function run(u, saved) {
    const s = saved || {id: crypto.randomUUID(), key: u.equipment_key, checks: {}, photo: null}, tests = shelfTests(u), name = u.family + ' ' + u.unit_tag;
    const keep = () => void deviceDraft(draftKey, s).catch(() => {}), said = node('p', '', 'sh-note'); said.setAttribute('role', 'status');
    const go = press('Put it on the shelf', async () => {
      go.disabled = true; said.textContent = 'Saving\u2026';
      try { data = await client.put(s.id, s.key, s.checks, s.photo); await deviceDraft(draftKey, null, true).catch(() => {}); changed(); list(name + ' is on the shelf, ready to hand out.'); }
      catch (e) { said.textContent = e.message; paint(); }
    }, 'sh-shelf-go');
    const rows = tests.map(t => { const b = press(t.label, () => { s.checks[t.field] = !s.checks[t.field]; keep(); paint(); }, 'sh-shelf-test'); b.dataset.field = t.field; return b; });
    const input = node('input'); input.type = 'file'; input.accept = 'image/*'; input.setAttribute('capture', 'environment'); input.setAttribute('aria-label', 'Photo of ' + name);
    const photo = node('label', '', 'sh-shelf-photo'), words = node('span'); photo.append(words, input);
    input.onchange = async () => { if (!input.files[0]) return; words.textContent = 'Saving the photo\u2026'; try { s.photo = await transferJpeg(input.files[0]); keep(); } catch (e) { said.textContent = e.message; } paint(); };
    function paint() {
      for (const b of rows) b.setAttribute('aria-pressed', String(s.checks[b.dataset.field] === true));
      words.textContent = s.photo ? 'Photo taken. Tap to take it again' : 'Take a photo of the unit'; photo.classList.toggle('sh-on', Boolean(s.photo));
      go.disabled = !s.photo || tests.some(t => s.checks[t.field] !== true);
    }
    body.replaceChildren(node('h3', 'Test ' + name), node('p', 'Tap each one that passes. If one does not, fix it first.', 'sh-note'), ...rows, photo, go, said, press('Back', () => list(), 'sh-shelf-alt')); paint(); d.scrollTop = 0; body.scrollTop = 0;
  }
  await load();
}
