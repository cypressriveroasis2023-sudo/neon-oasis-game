// My work: a tech's IT jobs and PO requests (see my-work.html). Reads and saves only through Tech Check's
// cos-work-desk function on the person's own sign-in. Drafts live in memory until sent; nothing is kept in the browser.
(() => {
'use strict';
const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co', MAX = 1000;
const client = window.supabase?.createClient(URL_, 'sb_publishable__URX6fCOr6KVvGsUsGS7wA_a1AmU7Rw');
const $ = id => document.getElementById(id);
const el = (name, props = {}, ...kids) => { const n = document.createElement(name); for (const [k, v] of Object.entries(props)) { if (k === 'text') n.textContent = String(v); else if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v); } n.append(...kids.filter(k => k != null)); return n; };
const dayWords = day => new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', {timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric'});
const money = n => '$' + Number(n).toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});

const S = {role: '', name: '', tab: 'jobs', jobs: [], pos: [], open: null, drafts: {}, po: {vendor: '', what: '', amount_limit: '', unit: ''}, busy: false, done: false};

async function api(body) {
  const {data} = await client.auth.getSession();
  const session = data?.session;
  if (!session) throw Object.assign(Error('Sign in to Tech Check to continue.'), {status: 401});
  const res = await fetch(URL_ + '/functions/v1/cos-work-desk', {method: 'POST', headers: {Authorization: 'Bearer ' + session.access_token, 'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store', signal: AbortSignal.timeout(25000)});
  const d = await res.json().catch(() => null);
  if (!res.ok || !d || d.ok === false) throw Object.assign(Error(typeof d?.error === 'string' ? d.error.slice(0, 300) : 'That did not work. Try again.'), {status: res.status});
  return d;
}
function say(text, kind = '') { const m = $('msg'); m.hidden = !text; m.textContent = text || ''; m.className = 'note' + (kind ? ' ' + kind : ''); }
function lock(text) { $('work').hidden = true; $('gate').hidden = false; $('gate').textContent = text; }

async function load(first = false) {
  try {
    const p = await api({action: 'pos'});
    S.role = p.role; S.name = p.name; S.pos = p.pos;
    S.jobs = S.role === 'service' ? [] : (await api({action: 'jobs'})).jobs;
    if (first && S.role === 'service') S.tab = 'pos';
    $('gate').hidden = true; $('work').hidden = false;
    draw();
  } catch (e) {
    if (first || e.status === 401 || e.status === 403) lock(e.status === 401 || e.status === 403 ? 'Sign in to Tech Check first, then open My work again.' : 'My work could not be read. Check your connection and reload.');
    else say(e.message, 'bad');
  }
}

// ------------------------------------------------------------------ jobs
const draftOf = id => S.drafts[id] ??= {result: '', found_text: '', did: '', left_text: '', need_manager: null, need_text: ''};
function box(label, value, onInput, placeholder) {
  const count = el('span', {class: 'count', text: value.length + ' / ' + MAX});
  const area = el('textarea', {maxlength: MAX, placeholder, 'aria-label': label, oninput: e => { onInput(e.target.value); count.textContent = e.target.value.length + ' / ' + MAX; }});
  area.value = value;
  return el('div', {}, el('label', {text: label}), area, count);
}
function reportForm(job) {
  const d = draftOf(job.id), form = el('div', {class: 'report'});
  const paint = () => {
    const pick = (cls, text, on, set) => el('button', {type: 'button', class: 'big ' + cls, 'aria-pressed': String(on), text, onclick: () => { set(); say(''); paint(); }});
    const kids = [el('div', {class: 'two', role: 'group', 'aria-label': 'Is this job done?'}, pick('yes', 'Done', d.result === 'done', () => d.result = 'done'), pick('no', 'Not done', d.result === 'not_done', () => d.result = 'not_done'))];
    if (d.result) {
      const done = d.result === 'done';
      if (done) kids.push(box('What was wrong', d.found_text, v => d.found_text = v, 'Example: battery was dead'));
      kids.push(box(done ? 'What I did to fix it' : 'What I did today and what happened', d.did, v => d.did = v, done ? 'Example: replaced the battery and checked every camera' : 'What you checked, changed or found'));
      if (d.result === 'not_done') kids.push(box('What is left', d.left_text, v => d.left_text = v, 'What still has to happen'));
      kids.push(el('label', {text: 'Do you need a manager\u2019s help?'}),
        el('div', {class: 'two', role: 'group', 'aria-label': 'Do you need a manager\u2019s help?'}, pick('no', 'Yes, I need help', d.need_manager === true, () => d.need_manager = true), pick('yes', 'No, I have it', d.need_manager === false, () => d.need_manager = false)));
      if (d.need_manager) kids.push(box('What do you need from James?', d.need_text, v => d.need_text = v, 'A part, a decision, a second person, a site visit'));
      kids.push(el('button', {type: 'button', class: 'gold', text: S.busy ? 'Sending\u2026' : 'Send my report', disabled: S.busy, onclick: () => void send(job)}));
    }
    form.replaceChildren(...kids);
  };
  paint();
  return form;
}
async function send(job) {
  const d = draftOf(job.id);
  if (d.need_manager === null) { say('Tap Yes or No on manager help.', 'bad'); return; }
  S.busy = true; say('');
  try {
    const r = await api({action: 'job_report', job_id: job.id, result: d.result, found_text: d.result === 'done' ? d.found_text : '', did: d.did, left_text: d.left_text, need_manager: d.need_manager, need_text: d.need_text});
    delete S.drafts[job.id]; S.open = null;
    say(r.review ? 'Sent. COS checks the cameras, then closes the job.' : 'Sent. This job stays on your list for the next workday.', 'good');
    await load();
  } catch (e) { say(e.message, 'bad'); }
  S.busy = false; draw();
}
function jobCard(job) {
  const sent = !!job.ready || (!!job.today && !(job.status === 'open' && job.today.result === 'done')), cls = sent ? 'sent' : job.missed ? 'missed' : job.carried ? 'carried' : '';
  const tags = el('div', {class: 'tags'});
  if (sent) tags.append(el('span', {class: 'tag sent', text: job.ready ? 'COS is checking' : job.today?.result === 'done' ? 'Done today' : 'Reported today'}));
  if (!sent && job.missed) tags.append(el('span', {class: 'tag missed', text: 'No report last workday'}));
  if (!sent && job.carried) tags.append(el('span', {class: 'tag carried', text: 'Carried over'}));
  if (job.auto) tags.append(el('span', {class: 'tag', text: 'Opened by COS'}));
  if (job.status === 'open' && !sent && job.back_at) tags.append(el('span', {class: 'tag carried', text: 'Unit is back up: write your notes'}));
  if (job.unit) tags.append(el('span', {class: 'tag', text: job.unit}));
  const facts = el('dl');
  const fact = (k, v) => { if (v) facts.append(el('dt', {text: k}), el('dd', {text: v})); };
  fact('The problem', job.problem);
  fact('mHelp', job.status === 'open' ? job.auto_note : '');
  if (job.status !== 'open') fact('COS', job.review_note || job.auto_note);
  if (job.last && !sent) fact('Last report \u00b7 ' + dayWords(job.last.day), [job.last.did, job.last.left_text && 'Left: ' + job.last.left_text].filter(Boolean).join('\n'));
  fact('Do this today', job.do_today);
  if (job.status === 'open' && job.sent_back_note && !job.ready) fact(job.sent_back_by_cos ? 'COS sent it back' : 'James sent it back', job.sent_back_note);
  const answered = [job.today, job.last].find(r => r && r.help_answer);
  if (answered) fact('James answered', answered.help_answer);
  if (sent && job.today) fact('What you sent', [job.today.found_text && 'Wrong: ' + job.today.found_text, job.today.did, job.today.left_text && 'Left: ' + job.today.left_text, job.today.need_manager && 'Asked James: ' + job.today.need_text].filter(Boolean).join('\n'));
  const card = el('article', {class: 'card ' + cls, 'data-job': job.id}, tags, el('h3', {text: job.title}), facts);
  if (job.status === 'open') {
    if (S.open === job.id) card.append(reportForm(job));
    else card.append(el('button', {type: 'button', class: sent ? 'quiet' : 'gold', style: sent ? 'margin-top:14px' : null, text: sent ? 'Change my report' : 'Report on this job', onclick: () => { S.open = job.id; draw(); card.scrollIntoView?.({block: 'start'}); }}));
  }
  return card;
}
function drawJobs() {
  const open = S.jobs.filter(j => j.status === 'open'), todo = open.filter(j => (!j.today || (j.today.result === 'done' && !j.ready)) && !j.ready), sent = S.jobs.filter(j => !todo.includes(j) && (j.today || (j.status === 'open' && j.ready)));
  const rank = j => (j.missed ? 0 : j.carried ? 1 : 2);
  todo.sort((a, b) => rank(a) - rank(b) || a.created_at.localeCompare(b.created_at));
  const head = todo.length ? todo.length + (todo.length === 1 ? ' job to report on today' : ' jobs to report on today') : open.length ? 'Every job is reported for today' : 'No jobs on your list';
  $('jobs').replaceChildren(el('h1', {text: head}), el('p', {class: 'lead', text: 'Report on each job before you leave. What is not finished stays on your list.'}),
    ...(todo.length ? [el('div', {class: 'list'}, ...todo.map(jobCard))] : []),
    ...(sent.length ? [el('h2', {text: 'Sent today'}), el('div', {class: 'list'}, ...sent.map(jobCard))] : []));
}

// ------------------------------------------------------------------ purchase orders
async function askPo() {
  S.busy = true; say(''); draw();
  try {
    await api({action: 'po_ask', ...S.po});
    S.po = {vendor: '', what: '', amount_limit: '', unit: ''};
    say('Sent to James. The PO number shows here when he approves it. Do not buy until you have the number.', 'good');
    await load();
  } catch (e) { say(e.message, 'bad'); }
  S.busy = false; draw();
}
function poCard(p) {
  const card = el('article', {class: 'card ' + (p.status === 'approved' ? 'sent' : p.status === 'declined' ? 'missed' : p.status === 'asked' ? 'carried' : ''), 'data-po': p.id});
  const word = {asked: 'Waiting for James', approved: 'Approved', declined: 'Declined', cancelled: 'Cancelled'}[p.status] || p.status;
  card.append(el('div', {class: 'tags'}, el('span', {class: 'tag ' + (p.status === 'approved' ? 'sent' : p.status === 'declined' ? 'missed' : 'carried'), text: word}), p.unit ? el('span', {class: 'tag', text: p.unit}) : null));
  if (p.po_number) card.append(el('p', {class: 'po-num', text: 'PO #' + p.po_number}));
  card.append(el('h3', {text: p.vendor + ' \u00b7 up to ' + money(p.amount_limit)}), el('dl', {}, el('dt', {text: 'What it is'}), el('dd', {text: p.what}),
    ...(p.decision_note ? [el('dt', {text: 'James said'}), el('dd', {text: p.decision_note})] : [])));
  if (p.status === 'approved') card.append(el('p', {class: 'lead', style: 'margin:10px 0 0', text: 'Write "PO #' + p.po_number + '" in the Ramp memo and attach the receipt.'}));
  if (p.status === 'asked') card.append(el('button', {type: 'button', class: 'quiet', style: 'margin-top:12px', text: 'Cancel this request', onclick: async () => { try { await api({action: 'po_cancel', id: p.id}); await load(); } catch (e) { say(e.message, 'bad'); } }}));
  return card;
}
function drawPos() {
  const f = S.po, field = (label, key, type, placeholder, extra = {}) => { const i = el('input', {type, placeholder, 'aria-label': label, ...extra, oninput: e => f[key] = e.target.value}); i.value = f[key]; return el('div', {}, el('label', {text: label}), i); };
  const what = el('textarea', {maxlength: MAX, 'aria-label': 'What you are buying and what it is for', placeholder: 'Each item with how many, and the job or unit it is for', oninput: e => f.what = e.target.value});
  what.value = f.what;
  const form = el('form', {class: 'card', 'aria-label': 'Ask for a PO', onsubmit: e => { e.preventDefault(); void askPo(); }},
    el('h3', {text: 'Ask for a PO'}), el('p', {class: 'lead', style: 'margin:0', text: 'Parts and supplies need a PO before you buy. Fuel, hotels and meals do not.'}),
    field('Store', 'vendor', 'text', 'Home Depot, Amazon, AutoZone\u2026', {maxlength: 80}),
    el('div', {}, el('label', {text: 'What you are buying and what it is for'}), what),
    field('Most it will cost ($)', 'amount_limit', 'text', '150', {inputmode: 'decimal', maxlength: 9}),
    field('Unit or job (if any)', 'unit', 'text', 'SPOTTER 123', {maxlength: 80}),
    el('button', {type: 'submit', class: 'gold', text: S.busy ? 'Sending\u2026' : 'Ask James for a PO', disabled: S.busy}));
  const live = S.pos.filter(p => p.status === 'asked' || p.status === 'approved'), old = S.pos.filter(p => p.status === 'declined' || p.status === 'cancelled');
  $('pos').replaceChildren(form, el('h2', {text: 'My PO requests'}),
    live.length ? el('div', {class: 'list'}, ...live.map(poCard)) : el('p', {class: 'empty', text: 'No PO requests waiting or approved in the last 45 days.'}),
    ...(old.length ? [el('h2', {text: 'Declined or cancelled'}), el('div', {class: 'list'}, ...old.map(poCard))] : []));
}

function draw() {
  const jobsTab = $('tabJobs'), posTab = $('tabPos'), service = S.role === 'service';
  jobsTab.hidden = service;
  const todo = S.jobs.filter(j => j.status === 'open' && !j.ready && (!j.today || j.today.result === 'done')).length, got = S.pos.filter(p => p.status === 'approved' && Date.now() - Date.parse(p.decided_at || 0) < 86400000).length;
  jobsTab.replaceChildren('My jobs', ...(todo ? [el('b', {text: todo})] : []));
  posTab.replaceChildren('POs', ...(got ? [el('b', {text: got})] : []));
  jobsTab.setAttribute('aria-pressed', String(S.tab === 'jobs')); posTab.setAttribute('aria-pressed', String(S.tab === 'pos'));
  $('jobs').hidden = S.tab !== 'jobs' || service; $('pos').hidden = S.tab !== 'pos';
  if (!service) drawJobs();
  drawPos();
}

if (!client) { lock('My work could not start. Reload the page.'); return; }
$('tabJobs').addEventListener('click', () => { S.tab = 'jobs'; say(''); draw(); });
$('tabPos').addEventListener('click', () => { S.tab = 'pos'; say(''); draw(); });
// A quiet re-read every two minutes, never while someone is writing.
setInterval(() => { const a = document.activeElement; if (document.visibilityState === 'visible' && !S.busy && !S.open && !(a && /^(TEXTAREA|INPUT)$/.test(a.tagName)) && !$('work').hidden) void load(); }, 120000);
void load(true);
})();
