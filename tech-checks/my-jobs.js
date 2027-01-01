// My jobs: a Service tech's pick-up in COS, one step on the screen at a time (see my-jobs.html). Reads and saves only
// through Tech Check's cos-field-jobs function on the person's own sign-in. Every step is saved when it is done, so the
// page can be closed and opened again. Photos are made smaller here first; the pictures shown are this phone's own copies.
(() => {
'use strict';
const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co';
// ?viewas=service: the manager trying it as the Service test login he signed in under View as. That sign-in is kept
// apart from his own (view-as/session.js, key cos-view-as-service); without the word the page uses the person's own.
const VIEW_AS = new URLSearchParams(location.search).get('viewas') === 'service';
const client = window.supabase?.createClient(URL_, 'sb_publishable__URX6fCOr6KVvGsUsGS7wA_a1AmU7Rw', VIEW_AS ? {auth: {storageKey: 'cos-view-as-service'}} : undefined);
const $ = id => document.getElementById(id);
const el = (name, props = {}, ...kids) => { const n = document.createElement(name); for (const [k, v] of Object.entries(props)) { if (k === 'text') n.textContent = String(v); else if (k === 'class') n.className = v; else if (k === 'html') n.innerHTML = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v); } n.append(...kids.flat().filter(k => k != null && k !== false)); return n; };
const ICON = { photo: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>', item: '<rect x="4" y="6" width="16" height="12" rx="2"/><path d="M8 10h8M8 14h5"/>',
  parts: '<path d="M3 8l9-5 9 5-9 5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>', tick: '<path d="M6 3h4l2 5-3 2a12 12 0 0 0 5 5l2-3 5 2v4a2 2 0 0 1-2 2A17 17 0 0 1 4 5a2 2 0 0 1 2-2z"/>' };
const PARTS = [['panels', 'Solar panels'], ['batteries', 'Batteries'], ['poles', 'Poles'], ['cords', 'Power cords']];
const REASONS = [['signal', 'No signal here'], ['victor', 'Can\u2019t reach Victor'], ['customer', 'Customer won\u2019t allow it'], ['other', 'Something else']];

// S.at: 'list' | 'job' (what this job is) | 'step' | 'steps' (all the steps, and Send) | 'done'
const S = { on: false, name: '', jobs: [], other: [], read: true, at: 'list', id: null, key: null, draft: {}, skip: null, busy: false, pics: new Map() };
const job = () => S.jobs.find(j => j.id === S.id) || null;
const step = () => job()?.steps.find(s => s.key === S.key) || null;

async function api(body) {
  const { data } = await client.auth.getSession();
  const session = data?.session;
  if (!session) throw Object.assign(Error('Sign in to Tech Check to continue.'), { status: 401 });
  const res = await fetch(URL_ + '/functions/v1/cos-field-jobs', { method: 'POST', headers: { Authorization: 'Bearer ' + session.access_token, 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store', signal: AbortSignal.timeout(90000) });
  const d = await res.json().catch(() => null);
  if (!res.ok || !d || d.ok === false) throw Object.assign(Error(typeof d?.error === 'string' ? d.error.slice(0, 300) : 'That did not work. Check your signal and try again.'), { status: res.status });
  return d;
}
function say(text, kind = '') { const m = $('msg'); m.hidden = !text; m.textContent = text || ''; m.className = 'note' + (kind ? ' ' + kind : ''); if (text) m.scrollIntoView({ block: 'nearest' }); }
function lock(text) { $('view').hidden = true; $('gate').hidden = false; $('gate').textContent = text; }
const keep = j => { S.jobs = S.jobs.map(x => x.id === j.id ? j : x); };
/** One call that changes a job: the button waits, the answer replaces the job, a refusal is said in plain words. */
async function act(body, after) {
  if (S.busy) return;
  S.busy = true; say(''); draw();
  try { const r = await api({ ...body, id: S.id }); if (r.job) keep(r.job); S.busy = false; after?.(r); }
  catch (e) { S.busy = false; say(e.message, 'bad'); }
  draw();
}
async function load(first = false) {
  try {
    const r = await api({ action: 'mine' });
    Object.assign(S, { on: r.on === true, name: r.name || '', jobs: r.jobs || [], other: r.other || [], read: r.read !== false });
    $('gate').hidden = true; $('view').hidden = false;
    draw();
  } catch (e) {
    if (first || e.status === 401 || e.status === 403) lock(e.status === 401 || e.status === 403 ? (VIEW_AS ? 'The Service test login is not signed in on this device. Open COS, Tech Check, View as, Service, sign the test login in, then open this page again.' : 'Sign in to Tech Check first, then open My jobs again.') : 'My jobs could not be read. Check your signal and reload.');
    else say(e.message, 'bad');
  }
}
const go = (at, key = null) => { S.at = at; S.key = key; S.draft = {}; S.skip = null; say(''); draw(); window.scrollTo(0, 0); };
const open = id => { S.id = id; const j = job(); go(j.status === 'assigned' ? 'job' : j.status === 'review' || j.status === 'approved' ? 'done' : j.tally.next ? 'step' : 'steps', j.tally.next); };
const next = () => { const j = job(); go(j.tally.next ? 'step' : 'steps', j.tally.next); };

// ------------------------------------------------------------------ photos
/** Makes the photo at most 1600 px on its long side, as a JPEG, so it goes up fast on a weak signal. */
async function small(file) {
  const bmp = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.8));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { b64: btoa(s), url: URL.createObjectURL(blob) };
}
$('cam').addEventListener('change', async e => {
  const file = e.target.files?.[0]; e.target.value = '';
  if (!file || !step()) return;
  let pic;
  try { pic = await small(file); } catch { say('That photo could not be read. Take it again.', 'bad'); return; }
  await act({ action: 'photo_add', step: S.key, jpeg: pic.b64 }, r => { if (r.photo) S.pics.set(r.photo, pic.url); });
});
const shots = s => s.photos.length ? el('div', { class: 'shots', 'aria-label': 'Photos saved' }, s.photos.map((p, i) => {
  const url = S.pics.get(p.id);
  return el('div', { class: 'shot', style: url ? `background-image:url(${url})` : null, role: 'img', 'aria-label': 'Photo ' + (i + 1) + ' saved' }, url ? null : 'Saved \u2713',
    el('button', { type: 'button', 'aria-label': 'Remove photo ' + (i + 1), text: '\u00d7', onclick: () => void act({ action: 'photo_remove', step: s.key, photo: p.id }) }));
})) : null;
const shoot = (s, gold) => s.photos.length < s.max ? el('button', { type: 'button', class: gold ? 'gold' : 'plain', disabled: S.busy, text: S.busy ? 'Saving\u2026' : s.photos.length ? 'Take another photo' : s.button, onclick: () => $('cam').click() }) : null;

// ------------------------------------------------------------------ screens
const nums = lines => el('ol', { class: 'nums' }, lines.map((t, i) => el('li', {}, el('i', { 'aria-hidden': 'true', text: i + 1 }), el('span', { text: t }))));
const pick = (text, on, set) => el('button', { type: 'button', class: 'pick', 'aria-pressed': String(on), text, onclick: () => { set(); say(''); draw(); } });
const area = (label, key, placeholder) => { const a = el('textarea', { maxlength: 1000, placeholder, 'aria-label': label, oninput: e => { S.draft[key] = e.target.value; } }); a.value = S.draft[key] || ''; return [el('label', { text: label }), a]; };

function list() {
  const kids = [el('h1', { text: 'My jobs today' })];
  if (!S.on) return [...kids, el('div', { class: 'box' }, el('b', { text: 'Your jobs are still in mHelp.' }), el('small', { text: 'Nothing has changed for you. James will tell you when your jobs move here.' }))];
  if (!S.read) kids.push(el('div', { class: 'note bad', text: 'COS could not read today\u2019s schedule from mHelp just now. What you see here is what COS already had.' }));
  if (!S.jobs.length) kids.push(el('div', { class: 'box' }, el('b', { text: 'No pick-ups for you in COS today.' }), el('small', { text: 'Your other stops are still in mHelp.' })));
  for (const j of S.jobs) {
    const back = j.status === 'sent_back', sent = j.status === 'review' || j.status === 'approved';
    kids.push(el('button', { type: 'button', class: 'job' + (back ? ' back' : sent ? ' sent' : ''), 'data-job': j.ticket, onclick: () => open(j.id) },
      el('div', { class: 'row' }, el('span', { class: 'pill', text: j.kindWord }), el('span', { class: 'tick', text: `Stop ${j.position} of ${j.of} \u00b7 #${j.ticket}` })),
      el('h3', { text: j.site }), el('div', { class: 'mute', text: [j.start, j.address].filter(Boolean).join(' \u00b7 ') }),
      el('div', { class: 'row', style: 'margin-top:10px' }, el('span', { class: 'pill ' + (back ? 'bad' : sent ? 'ok' : 'quiet'), text: j.status === 'review' ? 'With James' : j.statusWord }),
        el('span', { class: 'mute', text: j.status === 'assigned' ? 'Tap to start' : `${j.tally.done + j.tally.skipped} of ${j.tally.total} steps` })),
      back ? el('p', { class: 'note bad', style: 'margin:12px 0 0', text: 'James sent this back: ' + j.backNote }) : null));
  }
  if (S.other.length) kids.push(el('h2', { text: 'Still in mHelp today' }), ...S.other.map(t => el('div', { class: 'other', text: t })));
  kids.push(el('button', { type: 'button', class: 'plain', text: 'Read again', onclick: () => void load() }));
  return kids;
}
function intro(j) {
  return [el('div', { class: 'row' }, el('span', { class: 'pill', text: j.kindWord }), el('span', { class: 'tick', text: 'Ticket #' + j.ticket })), el('h1', { text: j.site }),
    el('h2', { text: 'What this job is' }),
    el('div', { class: 'box' }, el('span', { text: 'The customer is finished with our equipment. ' }), el('b', { text: 'You are picking it up and bringing it back to the shop.' }), j.said ? el('small', { text: 'From the ticket: "' + j.said + '"' }) : null),
    el('h2', { text: 'What you are taking' }),
    el('div', { class: 'box' }, j.gear.length ? j.gear.map(g => el('div', {}, el('b', { text: g }))) : el('b', { text: 'The ticket does not name the unit.' }),
      el('small', { text: (j.gear.length ? 'COS expects these here. ' : '') + 'You will also count panels, batteries, poles and cords. Everything of ours gets written down.' })),
    el('h2', { text: 'Where' }),
    el('div', { class: 'box' }, el('div', { text: j.address || 'The ticket has no street address. Ask James before you drive.' }),
      j.map ? el('a', { class: 'plain', style: 'display:grid;place-items:center;text-decoration:none', href: j.map, target: '_blank', rel: 'noopener', text: 'Open map' }) : null,
      el('small', { text: 'The site contact and any gate info are on the mHelp ticket.' })),
    el('h2', { text: 'How it goes' }), nums(['Drive there and tap I\u2019m here.', `COS gives you ${j.tally.total} steps, one at a time.`, 'Bring everything back to Victor.']),
    el('button', { type: 'button', class: 'gold', disabled: S.busy, text: S.busy ? 'Saving\u2026' : 'I\u2019m here', onclick: () => void act({ action: 'arrive' }, next) })];
}
function dots(j) {
  return el('div', { class: 'dots', role: 'group', 'aria-label': 'Steps' }, j.steps.map(s => el('i', { class: s.key === S.key ? 'now' : s.state === 'done' || s.state === 'skipped' ? s.state : '', 'aria-label': `Step ${s.n}: ${s.state === 'done' ? 'done' : s.state === 'skipped' ? 'skipped' : s.key === S.key ? 'now' : 'to do'}`,
    text: s.key === S.key ? s.n : s.state === 'done' ? '\u2713' : s.state === 'skipped' ? '!' : s.n })));
}
function stepBody(s) {
  const d = S.draft, save = (body, label) => el('button', { type: 'button', class: 'gold', disabled: S.busy, text: S.busy ? 'Saving\u2026' : label, onclick: () => void act({ action: 'step_done', step: s.key, ...body() }, next) });
  if (s.kind === 'photo') { const enough = s.photos.length >= s.min; return [shots(s), enough ? save(() => ({}), 'Next step') : null, shoot(s, !enough), enough ? null : el('p', { class: 'foot', text: `${s.photos.length} of ${s.min} ${s.min === 1 ? 'photo' : 'photos'}` })]; }
  if (s.kind === 'tick') return [save(() => ({}), s.button)];
  if (s.kind === 'item') {
    if (d.answer === undefined && s.state === 'done') Object.assign(d, { answer: s.value?.answer, number: s.value?.number || '', condition: s.value?.condition || '', note: s.note });
    const took = d.answer === 'took', kids = [shots(s), shoot(s, !s.photos.length)];
    const num = el('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', 'aria-label': 'Number on the plate', placeholder: 'Number on the plate', oninput: e => { d.number = e.target.value; } }); num.value = d.number || '';
    kids.push(el('label', { text: 'What did you do with it?' }), el('div', { class: 'three', role: 'group', 'aria-label': 'What did you do with it?' }, pick('Took it', took, () => d.answer = 'took'), pick('Left it here', d.answer === 'left', () => d.answer = 'left'), pick('Not here', d.answer === 'missing', () => d.answer = 'missing')));
    if (took) kids.push(el('label', { text: 'Number on the plate' }), num, el('label', { text: 'What shape is it in?' }), el('div', { class: 'two', role: 'group', 'aria-label': 'What shape is it in?' }, pick('Good', d.condition === 'good', () => d.condition = 'good'), pick('Damaged', d.condition === 'damaged', () => d.condition = 'damaged')));
    if (d.answer && (!took || d.condition === 'damaged')) kids.push(...area(took ? 'What is damaged?' : 'Why? James reads this.', 'note', took ? 'Cracked housing, bent pole, cut cord' : 'Customer is keeping it, could not find it'));
    if (d.answer) kids.push(save(() => ({ answer: d.answer, number: d.number || '', condition: d.condition || '', note: d.note || '' }), 'Save and go on'));
    return kids;
  }
  if (s.state === 'done' && !d.counts) Object.assign(d, { counts: { ...(s.value?.counts || {}) }, other: s.value?.other || '', note: s.note });
  d.counts ||= {};
  const row = ([k, label]) => { const n = d.counts[k], set = v => { d.counts[k] = Math.max(0, Math.min(40, v)); draw(); };
    return el('div', { class: 'count' }, el('b', { text: label }), el('div', { role: 'group', 'aria-label': label },
      el('button', { type: 'button', 'aria-label': 'Fewer ' + label.toLowerCase(), text: '\u2212', onclick: () => set(n === undefined ? 0 : n - 1) }),
      el('output', { class: n === undefined ? 'unset' : '', 'aria-label': label + ' count', text: n === undefined ? '?' : n }),
      el('button', { type: 'button', 'aria-label': 'More ' + label.toLowerCase(), text: '+', onclick: () => set(n === undefined ? 1 : n + 1) }))); };
  const other = el('input', { type: 'text', 'aria-label': 'Anything else of ours', placeholder: 'A second stand, a junction box, a sign', maxlength: 300, oninput: e => { d.other = e.target.value; } }); other.value = d.other || '';
  return [el('div', { class: 'box', style: 'margin-top:14px' }, PARTS.map(row), el('small', { text: 'Tap \u2212 for zero. Every line needs a number.' })), shots(s), shoot(s, false),
    el('label', { text: 'Anything else of ours here? (not on COS\u2019s list)' }), other, ...area('Anything damaged or missing?', 'note', 'Leave empty if everything is fine'),
    save(() => ({ counts: d.counts, other: d.other || '', note: d.note || '' }), 'Save and go on')];
}
function stepScreen(j, s) {
  return [dots(j), el('p', { class: 'stepno', text: `STEP ${s.n} OF ${j.tally.total}` }), el('div', { class: 'icon', 'aria-hidden': 'true', html: `<svg viewBox="0 0 24 24">${ICON[s.kind]}</svg>` }),
    el('h1', { class: 'title', text: s.kind === 'item' && s.item ? s.title : s.title }), nums(s.lines), ...stepBody(s),
    el('button', { type: 'button', class: 'plain', text: 'I can\u2019t do this step', onclick: () => { S.skip = { reason: '', note: '' }; draw(); } }),
    el('p', { class: 'foot', text: 'Each step saves as you go. You can close COS and come back.' })];
}
function skipSheet(s) {
  const k = S.skip, note = el('textarea', { 'aria-label': 'Tell James what happened', placeholder: 'A few words', maxlength: 300, oninput: e => { k.note = e.target.value; } }); note.value = k.note;
  return el('div', { class: 'veil', onclick: e => { if (e.target === e.currentTarget) { S.skip = null; draw(); } } }, el('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Why can\u2019t you do this step?' },
    el('h3', { text: 'Why can\u2019t you do this step?' }), el('div', { class: 'two', role: 'group', 'aria-label': 'Reason' }, REASONS.map(([key, text]) => pick(text, k.reason === key, () => k.reason = key))),
    el('h2', { text: 'Tell James what happened' }), note,
    el('button', { type: 'button', class: 'gold', disabled: S.busy, text: 'Skip with this reason', onclick: () => void act({ action: 'step_skip', step: s.key, reason: k.reason, note: k.note }, next) }),
    el('button', { type: 'button', class: 'plain', text: 'Go back and do it', onclick: () => { S.skip = null; draw(); } }),
    el('p', { class: 'foot', text: 'James sees this in red. You can keep going.' })));
}
function allSteps(j) {
  const left = j.tally.left, sendNote = area('Anything James should know? (optional)', 'tech', 'What happened on site');
  return [el('h1', { text: j.site }), j.status === 'sent_back' ? el('p', { class: 'note bad', text: 'James sent this back: ' + j.backNote }) : null,
    el('ul', { class: 'steps' }, j.steps.map(s => el('li', { class: s.state }, el('button', { type: 'button', 'aria-label': `Open step ${s.n}: ${s.short}`, onclick: () => go('step', s.key) },
      el('i', { 'aria-hidden': 'true', text: s.state === 'done' ? '\u2713' : s.state === 'skipped' ? '!' : s.n }), el('span', { text: s.short }), el('em', { text: s.state === 'skipped' ? 'skipped' : s.time || 'to do' }))))),
    left ? el('p', { class: 'foot', text: `${left} ${left === 1 ? 'step is' : 'steps are'} left. Tap one to do it.` }) : null,
    ...(left ? [] : sendNote),
    el('button', { type: 'button', class: 'gold', disabled: S.busy || left > 0, text: S.busy ? 'Sending\u2026' : 'Send to James', onclick: () => void act({ action: 'finish', note: S.draft.tech || '' }, () => go('done')) })];
}
function done(j) {
  const t = j.tally, e = j.equipment;
  return [dots(j), el('div', { class: 'bigok', 'aria-hidden': 'true', text: '\u2713' }), el('h1', { class: 'title', text: j.status === 'approved' ? 'James approved it' : `Stop ${j.position} is done` }),
    el('p', { class: 'mute', style: 'text-align:center', text: j.status === 'approved' ? 'Closed ' + j.decided : 'Sent to James to review \u00b7 ' + j.finished }),
    el('div', { class: 'box sums' }, el('div', {}, el('span', { text: 'Steps done' }), el('b', { class: 'ok', text: `${t.done} of ${t.total}` })), el('div', {}, el('span', { text: 'Skipped with a reason' }), el('b', { class: t.skipped ? 'bad' : 'ok', text: t.skipped })),
      el('div', {}, el('span', { text: 'Photos saved' }), el('b', { class: 'ok', text: t.photos }))),
    el('h2', { text: 'What you took' }), el('div', { class: 'box' }, el('b', { text: e.took.join(', ') || 'Nothing' }), e.left.length ? el('small', { text: 'Left on site: ' + e.left.join(', ') }) : null, e.missing.length ? el('small', { text: 'Not found: ' + e.missing.join(', ') }) : null),
    el('h2', { text: 'What to do now' }), el('div', { class: 'box' }, el('b', { text: 'Take it all back to the shop. ' }), el('span', { text: 'Give it to Victor. He checks it in.' })),
    el('button', { type: 'button', class: 'gold', text: 'Back to my jobs', onclick: () => { go('list'); void load(); } }),
    el('p', { class: 'foot', text: 'If James sends it back, it shows on My jobs with what he needs.' })];
}
function draw() {
  const j = job(), s = step();
  $('who').textContent = S.name.split(/\s+/).map(w => w[0] || '').join('').slice(0, 2).toUpperCase();
  const back = S.at === 'list' ? el('a', { href: './', text: '\u2039 Tech Check' }) : el('button', { type: 'button', text: S.at === 'step' && j.status !== 'assigned' ? '\u2039 All steps' : '\u2039 My jobs', onclick: () => S.at === 'step' ? go('steps') : (go('list'), void load()) });
  $('crumbs').replaceChildren(back, el('span', { class: 'here', text: S.at === 'list' ? 'My jobs' : S.at === 'job' ? `Stop ${j.position} of ${j.of}` : j.site }));
  const kids = S.at === 'list' || !j ? list() : S.at === 'job' ? intro(j) : S.at === 'step' && s ? stepScreen(j, s) : S.at === 'done' ? done(j) : allSteps(j);
  $('view').replaceChildren(...kids.filter(Boolean), S.at === 'step' && s && S.skip ? skipSheet(s) : '');
}

if (!client) lock('My jobs could not start. Reload the page.');
else void load(true);
})();
