// Shelf stock (James, 28 Dec 2026): IT tests a unit once and puts it on the shelf. When a tech needs one: Transfer to tech, pick
// who, done. The tech takes it off the shelf and signs. The database decides (database-maintenance/techcheck-shelf-stock-v1.sql).
import '../tech-check-rules.js';
import {transferClient, transferJpeg, deviceDraft} from '../transfers/client.js';
import {checkWords, withSolarCheck, runsOnSolar} from '../transfers/model.js';
import {matchesEquipment, equipmentEligible} from '../transfers/equipment-search.js';
import {ticketfreeClient} from '../ticketfree-returns/client.js';

export const KINDS = ['Sniper', 'Ranger', 'Spotter', 'Solar Spotter'];
const BUCKET = 'techcheck-transfer-evidence', SKIP = ['delivery_batteries_charged_ok', 'helios_battery_box_installed_ok', 'helios_battery_120v_charged_ok'];
const node = (tag, text = '', cls = '') => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };
const press = (text, run, cls) => { const b = node('button', text, cls); b.type = 'button'; b.onclick = run; return b; };
// What a unit on the rack can still be missing (James, 29 Dec 2026, from the tape on his own: SD cards, a 2-port modem).
export const NEEDS = ['SD card', 'Modem or router', 'SIM card', 'Battery', 'Charger or solar panel', 'Camera', 'Cable or plug', 'Something else'];
export const needsText = w => { const n = (Array.isArray(w.needs) ? w.needs : []).filter(x => x !== 'Something else'), note = String(w.note || ''); return n.length ? n.join(', ') + (note ? ': ' + note : '') : note || 'Something else'; };
const day = t => new Date(t).toLocaleDateString('en-US', {timeZone: 'America/Chicago', month: 'short', day: 'numeric'});
// At least two ready units of each kind (more with more trucks), and room for twenty (James, 28 Dec 2026). Past twenty it keeps five open.
export const LEAST = 2, SPOTS = 20;
export const shelfWant = techs => Math.max(LEAST, techs.length);
export const shelfRoom = have => Math.max(SPOTS, have + 5 - have % 5);
export function shelfShort(ready, techs) { return KINDS.map(type => ({type, have: ready.filter(r => r.type === type).length, want: shelfWant(techs)})).filter(k => k.have < k.want); }
export function shelfTests(unit) {
  return withSolarCheck(window.TechCheckRules.itChecklist({equipment_type: unit.workflow_type, purpose: 'BACKUP', unit_tag: unit.unit_tag, required_battery_count: 0}, 1)
    .filter(s => s.kind === 'bool' && !SKIP.includes(s.field)), unit)
    .map(s => ({field: s.field, label: unit.workflow_type === 'Ranger' && s.field === 'functions_ok' ? 'Do the camera, MPPT, router and all required functions work correctly?' : checkWords(unit.unit_tag, s.label).replaceAll('{UNIT}', unit.unit_tag).replaceAll('2026 Unit Tracker', '2027 Unit Tracker')}));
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
    photo: async path => (await context.db.storage.from(BUCKET).createSignedUrl(path, 3600)).data?.signedUrl || '',
    wait: (key, needs, note) => rpc('shelf_wait_v1', {p_key: key, p_needs: needs, p_note: note}), waitDone: id => rpc('shelf_wait_done_v1', {p_id: id}),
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

// `start`: open straight at one thing: {add: 'Sniper'}, or {unit: its key, act: 'transfer' | 'off'}.
// A unit a tech sent back that IT has not checked in yet is still logged to that tech, so it is not free in the shop and the
// shelf cannot take it. Listed under its kind as "Check it in first" instead of just not being there (James, 29 Dec 2026, Solar
// Spotter 059: "I can't add this unit to solar spotter shelf. I don't want this to be a problem").
export function shelfAwaiting(returns, type) {
  return (Array.isArray(returns) ? returns : []).filter(r => r && ['waiting_it', 'identity_review'].includes(r.state) && r.family === type && r.unit_tag != null)
    .map(r => ({type, tag: String(r.unit_tag), from: String(r.service_tech_name || '').trim(), review: r.state === 'identity_review', key: r.returned_key || ''}))
    .sort((a, b) => a.tag.localeCompare(b.tag, 'en', {numeric: true}));
}
// A unit a tech sent back with a problem note (James, 29 Dec 2026, Solar Spotter 59: Alonzo wrote "Cameras did not upgrade in a
// field, even after swapping SIM card"; it was checked in and tested onto the shelf a minute later and the note was never shown).
// The newest checked-in return of that unit in the last 30 days, when its note says more than "good".
const PLAIN = /^(good|ok|okay|fine|works|working|none|n\/?a|no issues?|all good|good to go)[.! ]*$/i;
export function shelfReturnNote(returns, key, now = Date.now()) {
  const r = (Array.isArray(returns) ? returns : []).filter(x => x && x.returned_key === key && x.state === 'checked_in' && x.received_at && now - Date.parse(x.received_at) < 30 * 864e5)
    .sort((a, b) => Date.parse(b.received_at) - Date.parse(a.received_at))[0];
  const note = String(r?.notes || '').trim();
  return note.length > 2 && !PLAIN.test(note) ? {note, from: String(r.service_tech_name || '').trim(), at: r.received_at} : null;
}
const sameTag = (tag, q) => String(tag).replace(/^0+(?=\d)/, '') === String(q).replace(/^0+(?=\d)/, '');
export async function shelfStock({context, sheet, changed = () => {}, job = () => {}, start = null, closed = () => {}, checkIn = null}) {
  const {body, d, done} = sheet('Shelf stock'), client = shelfClient(context), draftKey = 'shelf:test:' + client.actor;
  d.classList.add('sh-shelf'); d.addEventListener('close', () => closed());
  let data = null, came = [];
  const cameWords = r => (r.from ? 'Sent back by ' + r.from + ' ' : 'Sent back ') + day(r.at) + ': \u201c' + r.note + '\u201d';
  const say = text => { const p = node('p', text, 'sh-shelf-said'); p.setAttribute('role', 'status'); body.prepend(p); d.scrollTop = 0; body.scrollTop = 0; };
  async function load(note) {
    body.replaceChildren(node('p', 'Reading the shelf\u2026', 'sh-note'));
    try { [data, came] = await Promise.all([client.read(), ticketfreeClient(context).read().then(c => c.returns || [], () => [])]); } catch (e) { body.replaceChildren(node('p', e.message, 'sh-note'), press('Try again', () => void load(), 'sh-shelf-go')); return; }
    list(note);
  }
  // The shelf itself (James, 28 Dec 2026: "a shelf page that actually shows Victor his shelf", add to it and take from it):
  // one shelf per kind, a box for every unit on it, then its open spots by number. A tap on an open spot adds a unit.
  function list(note, more) {
    const want = shelfWant(data.techs), total = data.ready.length;
    const top = node('p', total === 1 ? '1 unit on the shelf' : total + ' units on the shelf', 'sh-shelf-total');
    const rows = KINDS.map(type => {
      const on = data.ready.filter(r => r.type === type), row = node('section', '', 'sh-shelf-row'), head = node('div', '', 'sh-shelf-head'), units = node('div', '', 'sh-shelf-units');
      row.dataset.shKind = type; row.setAttribute('aria-label', type + ' shelf');
      const room = shelfRoom(on.length), count = node('span', on.length + ' of ' + room, 'sh-shelf-count'), open = node('div', '', 'sh-shelf-open'); count.dataset.full = String(on.length >= want);
      head.append(node('h3', type), count, press('+ Add', () => void pick(type), 'sh-shelf-add')); head.lastChild.setAttribute('aria-label', 'Add a ' + type);
      units.append(...on.map(unitBox)); const waits = waiting().filter(w => w.type === type);
      open.append(...Array.from({length: room - on.length}, (_, i) => { const n = on.length + i + 1, b = press(String(n), () => void pick(type), 'sh-shelf-spot'); b.setAttribute('aria-label', 'Open ' + type + ' spot ' + n + ', add a unit'); return b; }));
      row.append(head, ...(on.length < want ? [node('p', 'Add ' + (want - on.length) + ' more to have at least ' + want + '.', 'sh-shelf-low')] : []), ...(on.length ? [units] : []), ...(waits.length ? [node('h4', 'Not ready yet', 'sh-shelf-waith'), ...waits.map(waitBox)] : []), node('p', 'Open spots. Tap one to add a ' + type + '.', 'sh-shelf-hint'), open); return row;
    });
    body.replaceChildren(...(more ? [press('Add another ' + more, () => void pick(more), 'sh-shelf-go')] : []), top, ...rows);
    if (note) say(note);
  }
  function unitBox(u) {
    const card = node('div', '', 'sh-shelf-unit'), img = node('img'); card.dataset.shShelf = u.key;
    img.alt = ''; img.loading = 'lazy'; img.hidden = true; img.onerror = () => { img.hidden = true; }; client.photo(u.photo).then(url => { if (url) { img.src = url; img.hidden = false; } }, () => {});
    const words = node('div', '', 'sh-shelf-words'); words.append(node('strong', u.type + ' ' + u.tag), node('span', 'Ready', 'sh-shelf-ready'), node('small', 'Tested by ' + u.tested_by + ' \u00b7 ' + day(u.tested_at)));
    // Whoever hands it out sees why it came back, if it was tested after that.
    const back = shelfReturnNote(came, u.key); if (back && Date.parse(u.tested_at) >= Date.parse(back.at)) words.append(node('small', cameWords(back), 'sh-shelf-came'));
    const face = node('div', '', 'sh-shelf-face'), acts = node('div', '', 'sh-shelf-acts'); face.append(img, words);
    acts.append(press('Transfer', () => who(card, u), 'sh-shelf-go'), press('Take off', () => off(card, u), 'sh-shelf-alt')); card.append(face, acts);
    return card;
  }
  // Before the database keeps this list there is none, and no button for it.
  const waiting = () => Array.isArray(data?.waiting) ? data.waiting : [];
  function waitBox(w) {
    const card = node('div', '', 'sh-shelf-unit sh-shelf-wait'), words = node('div', '', 'sh-shelf-words'), acts = node('div', '', 'sh-shelf-acts'), name = w.type + ' ' + w.tag; card.dataset.shWait = w.key;
    words.append(node('strong', name), node('span', 'Needs ' + needsText(w), 'sh-shelf-low'), node('small', w.by + ' \u00b7 ' + day(w.at)));
    acts.append(press('Fixed. Test it', () => void testKey(w), 'sh-shelf-go'), press('Change', () => need({equipment_key: w.key, family: w.type, unit_tag: w.tag}, () => list(), w), 'sh-shelf-alt'));
    acts.firstChild.setAttribute('aria-label', 'Fixed. Test ' + name); acts.lastChild.setAttribute('aria-label', 'Change what ' + name + ' needs'); card.append(words, acts); return card;
  }
  async function testKey(w) {
    body.replaceChildren(node('p', 'Reading the unit\u2026', 'sh-note'));
    try {
      const u = (await transferClient(context).read()).equipment.find(e => e.equipment_key === w.key && equipmentEligible(e));
      if (!u) { list(w.type + ' ' + w.tag + ' is not free in the shop right now.'); return; }
      const saved = await deviceDraft(draftKey).catch(() => null); run(u, saved?.key === w.key ? saved : undefined);
    } catch (e) { list(e.message); }
  }
  // Not ready: say what it needs. It is listed under its shelf, and does not count as ready.
  function need(u, back, w = null) {
    const name = u.family + ' ' + u.unit_tag, picked = new Set(w?.needs || []), said = node('p', '', 'sh-note'), note = node('input', '', 'sh-input'); said.setAttribute('role', 'status');
    note.maxLength = 200; note.value = w?.note || ''; note.placeholder = 'Which one? Like: cameras 1 and 3'; note.setAttribute('aria-label', 'Say more about what ' + name + ' needs');
    const taps = NEEDS.map(n => press(n, () => { picked.has(n) ? picked.delete(n) : picked.add(n); paint(); }, 'sh-shelf-test')), all = [];
    const act = (text, run, cls) => { const b = press(text, async () => { for (const x of all) x.disabled = true; said.textContent = 'Saving\u2026'; try { data = await run(); changed(); list(b.dataset.said); } catch (e) { said.textContent = e.message; for (const x of all) x.disabled = false; paint(); } }, cls); all.push(b); return b; };
    const save = act('Save', () => client.wait(u.equipment_key, [...picked], note.value), 'sh-shelf-go'); save.dataset.said = name + ' is on the Not ready yet list.';
    const gone = w && act('Take it off this list', () => client.waitDone(w.id), 'sh-shelf-alt'); if (gone) gone.dataset.said = name + ' is off the Not ready yet list.';
    // "Something else" by itself tells nobody anything, so it needs a word or two.
    function paint() { taps.forEach((b, i) => b.setAttribute('aria-pressed', String(picked.has(NEEDS[i])))); save.disabled = !(note.value.trim() || [...picked].some(n => n !== 'Something else')); }
    note.oninput = paint;
    body.replaceChildren(node('h3', 'What does ' + name + ' need?'), node('p', 'Tap all that it needs. It stays on the Not ready yet list until it is fixed and tested.', 'sh-note'), ...taps, note, save, said, ...(gone ? [gone] : []), press('Back', back, 'sh-shelf-alt')); paint(); d.scrollTop = 0; body.scrollTop = 0;
  }
  function off(card, u) {
    const name = u.type + ' ' + u.tag, said = node('p', '', 'sh-note'); said.setAttribute('role', 'status');
    const yes = press('Yes, take it off', async () => { yes.disabled = true; said.textContent = 'Saving\u2026'; try { data = await client.remove(u.id); changed(); list(name + ' is off the shelf.'); } catch (e) { said.textContent = e.message; yes.disabled = false; } }, 'sh-shelf-go');
    card.replaceChildren(node('strong', 'Take ' + name + ' off the shelf?'), node('p', 'To put it back later, test it again.', 'sh-note'), yes, said, ...(Array.isArray(data.waiting) ? [press('It needs something fixed', () => need({equipment_key: u.key, family: u.type, unit_tag: u.tag}, () => list()), 'sh-shelf-alt')] : []), press('No, keep it', () => list(), 'sh-shelf-alt'));
  }
  function who(card, u) {
    const name = u.type + ' ' + u.tag, request = crypto.randomUUID(), said = node('p', '', 'sh-note'); said.setAttribute('role', 'status');
    const all = data.techs.map(t => press(t.name, async () => {
      for (const b of all) b.disabled = true; said.textContent = 'Sending\u2026';
      try { data = await client.send(u, t.id, request); changed(); list(name + ' is on its way to ' + t.name + '. They get it from the shelf and tap Receive.'); }
      catch (e) { said.textContent = e.message; for (const b of all) b.disabled = false; }
    }, 'sh-shelf-go'));
    card.replaceChildren(node('strong', name), node('p', 'For their truck. Who gets it?', 'sh-now'), ...all, said, node('p', 'Going to a job instead?', 'sh-now'),
      press('New install', () => { done(); job(u.key, 'installation'); }, 'sh-shelf-alt'), press('Swap at a site', () => { done(); job(u.key, 'swap'); }, 'sh-shelf-alt'), press('Back', () => list(), 'sh-shelf-alt'));
  }
  async function pick(type) {
    const saved = await deviceDraft(draftKey).catch(() => null);
    body.replaceChildren(node('p', 'Reading the shop units\u2026', 'sh-note'));
    // A hybrid (label HD253, "Spotter 253 - SOLAR COMPATIBLE") runs on solar or 110. Its record is a Spotter, so it is offered under
    // Solar Spotter too, and a number typed on the wrong list still finds its unit (James, 28 Dec 2026).
    let units, others, hybrids, back = [];
    try {
      const free = (await transferClient(context).read()).equipment.filter(e => KINDS.includes(e.family) && equipmentEligible(e) && !data.ready.some(r => r.key === e.equipment_key));
      units = free.filter(e => e.family === type); others = free.filter(e => e.family !== type);
      hybrids = type === 'Solar Spotter' ? others.filter(e => runsOnSolar(e)) : [];
      came = (await ticketfreeClient(context).read().catch(() => ({returns: came}))).returns || came; back = shelfAwaiting(came, type);
    }
    catch (e) { list(e.message); return; }
    const find = node('input', '', 'sh-input'); find.type = 'search'; find.placeholder = type === 'Sniper' ? 'Unit number, like 322 or 2-344' : 'Unit number, like 322'; find.setAttribute('aria-label', 'Find a unit to test');
    const hits = node('div', '', 'sh-shelf-hits');
    const paint = () => {
      const q = find.value.trim().replace(/^hd[\s-]*(?=\d)/i, ''), found = q ? units.filter(u => matchesEquipment(u, q)) : units;
      const also = q ? (/\d/.test(q) ? others.filter(u => matchesEquipment(u, q)) : []) : hybrids;
      hits.replaceChildren(...found.map(u => press(u.family + ' ' + u.unit_tag, () => run(u), 'sh-shelf-alt')), ...(found.length || also.length ? [] : [node('p', q ? 'No free ' + type + ' in the shop with that number.' : 'No free ' + type + ' in the shop.', 'sh-note')]),
        ...(also.length ? [node('p', q ? 'Same number, another kind:' : 'Hybrids, solar or 110. They go on the Spotter shelf:', 'sh-shelf-hint sh-shelf-also'), ...also.map(u => press(u.family + ' ' + u.unit_tag, () => run(u), 'sh-shelf-alt'))] : []),
        ...waitingIn(q));
    };
    // Sent back by a tech, not checked in yet: one row each, and a way to the check-in (IT's own screen), or who does it.
    const waitingIn = q => {
      const rows = (q ? back.filter(w => /\d/.test(q) && sameTag(w.tag, q.replace(/\D/g, ''))) : back);
      if (!rows.length) return [];
      return [node('p', 'Sent back, not checked in yet. Check it in first, then it can go on the shelf:', 'sh-shelf-hint sh-shelf-back'),
        ...rows.map(w => { const b = press(w.type + ' ' + w.tag + (w.from ? ' \u00b7 from ' + w.from : '') + ' \u00b7 Check it in first', () => {
          if (checkIn) { done(); checkIn(w); } else say(w.type + ' ' + w.tag + ' is waiting for IT to check it in: Tech Check, Check in a return.'); }, 'sh-shelf-alt sh-shelf-checkin');
          b.dataset.shCheckin = w.type + w.tag; return b; })];
    };
    find.oninput = paint;
    body.replaceChildren(node('h3', 'Which ' + type + ' are you adding?'), node('p', 'Free in the shop now. You test it next, then it goes on the shelf.', 'sh-note'));
    const again = saved && [...units, ...hybrids].find(u => u.equipment_key === saved.key);
    for (const l of [units, others, hybrids]) l.sort((a, b) => String(a.unit_tag).localeCompare(String(b.unit_tag), 'en', {numeric: true}));
    if (again) body.append(press('Go on with ' + again.family + ' ' + again.unit_tag, () => run(again, saved), 'sh-shelf-go'));
    body.append(find, hits, press('Back', () => list(), 'sh-shelf-alt')); paint(); d.scrollTop = 0; body.scrollTop = 0;
  }
  // Every tap is kept on this phone, so closing the app loses nothing.
  function run(u, saved) {
    const s = saved || {id: crypto.randomUUID(), key: u.equipment_key, checks: {}, photo: null}, tests = shelfTests(u), name = u.family + ' ' + u.unit_tag;
    const keep = () => void deviceDraft(draftKey, s).catch(() => {}), said = node('p', '', 'sh-note'); said.setAttribute('role', 'status');
    const go = press('Put it on the shelf', async () => {
      go.disabled = true; said.textContent = 'Saving\u2026';
      try { data = await client.put(s.id, s.key, s.checks, s.photo); await deviceDraft(draftKey, null, true).catch(() => {}); changed(); list(name + ' is on the shelf, ready to hand out.', u.family); }
      catch (e) { said.textContent = e.message; paint(); }
    }, 'sh-shelf-go');
    const rows = tests.map(t => { const b = press(t.label, () => { s.checks[t.field] = !s.checks[t.field]; keep(); paint(); }, 'sh-shelf-test'); b.dataset.field = t.field; return b; });
    // Came back with a problem: say so first, and it goes on the shelf only once IT says it is fixed (or it waits on Not ready yet).
    const back = shelfReturnNote(came, u.equipment_key), fix = back && press('I fixed this and tested it again', () => { s.fixed = !s.fixed; keep(); paint(); }, 'sh-shelf-test sh-shelf-fixed');
    const input = node('input'); input.type = 'file'; input.accept = 'image/*'; input.setAttribute('capture', 'environment'); input.setAttribute('aria-label', 'Photo of ' + name);
    const photo = node('label', '', 'sh-shelf-photo'), words = node('span'); photo.append(words, input);
    input.onchange = async () => { if (!input.files[0]) return; words.textContent = 'Saving the photo\u2026'; try { s.photo = await transferJpeg(input.files[0]); keep(); } catch (e) { said.textContent = e.message; } paint(); };
    function paint() {
      for (const b of rows) b.setAttribute('aria-pressed', String(s.checks[b.dataset.field] === true)); if (fix) fix.setAttribute('aria-pressed', String(s.fixed === true));
      words.textContent = s.photo ? 'Photo taken. Tap to take it again' : 'Take a photo of the unit'; photo.classList.toggle('sh-on', Boolean(s.photo));
      go.disabled = !s.photo || tests.some(t => s.checks[t.field] !== true) || Boolean(fix && s.fixed !== true);
    }
    const w = waiting().find(x => x.key === u.equipment_key), not = Array.isArray(data.waiting) ? [press('Not ready yet? Say what it needs', () => need(u, () => run(u, s), w), 'sh-shelf-alt')] : [];
    const came_ = back ? [node('p', cameWords(back), 'sh-shelf-came sh-shelf-came-top'), node('p', 'Fix that first. Not fixed yet? Put it on Not ready yet below.', 'sh-note')] : [];
    body.replaceChildren(node('h3', 'Test ' + name), ...came_, ...(w ? [node('p', 'It needed ' + needsText(w), 'sh-shelf-low')] : []), node('p', 'Tap each one that passes. If one does not, fix it first.', 'sh-note'), ...rows, photo, ...(fix ? [fix] : []), go, said, ...not, press('Back', () => list(), 'sh-shelf-alt')); paint(); d.scrollTop = 0; body.scrollTop = 0;
  }
  await load();
  if (!data || !start) return;
  if (KINDS.includes(start.add)) return void pick(start.add);
  const w = start.act === 'test' || start.act === 'needs' ? waiting().find(x => x.key === start.unit) : null;
  if (w) return void (start.act === 'test' ? testKey(w) : need({equipment_key: w.key, family: w.type, unit_tag: w.tag}, () => list(), w));
  if (start.act === 'test' || start.act === 'needs') return say('That unit is not on this list any more.');
  const u = data.ready.find(r => r.key === start.unit), card = u && [...body.querySelectorAll('[data-sh-shelf]')].find(n => n.dataset.shShelf === u.key);
  if (card) { (start.act === 'off' ? off : who)(card, u); card.scrollIntoView({block: 'center'}); }
  else if (start.unit) say('That unit is not on the shelf any more.');
}
