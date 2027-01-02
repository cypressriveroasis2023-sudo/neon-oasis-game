// The camera walk test (see walk-test.html). One camera on the screen at a time: stand there, tap I'm here, COS takes a live
// picture, say whether you are in it. Each answer saves as it is made, so the page can be closed and opened again. The
// picture shown is turned into a JPEG on this phone and goes to Google Drive with the answer; nothing is kept here.
(() => {
'use strict';
const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co';
// ?viewas=service: the manager trying it as the Service test login (see my-jobs.js).
const VIEW_AS = new URLSearchParams(location.search).get('viewas') === 'service';
const client = window.supabase?.createClient(URL_, 'sb_publishable__URX6fCOr6KVvGsUsGS7wA_a1AmU7Rw', VIEW_AS ? { auth: { storageKey: 'cos-view-as-service' } } : undefined);
const $ = id => document.getElementById(id);
const el = (name, props = {}, ...kids) => { const n = document.createElement(name); for (const [k, v] of Object.entries(props)) { if (k === 'text') n.textContent = String(v); else if (k === 'class') n.className = v; else if (k.startsWith('on')) n[k] = v; else if (typeof v === 'boolean') n.toggleAttribute(k, v); else if (v != null) n.setAttribute(k, v); } n.append(...kids.flat().filter(x => x != null)); return n; };
const btn = (cls, text, onclick, more = {}) => el('button', { type: 'button', class: cls, text, onclick, ...more });
const REASONS = [['reach', 'Could not get to it'], ['customer', 'Customer stopped me'], ['broken', 'Camera is broken'], ['other', 'Something else']];
// at: 'list' | 'cam' (one camera) | 'all' (every camera, and Send) | 'done'
const S = { name: '', tests: [], units: null, typed: '', at: 'list', t: null, key: null, pic: null, jpeg: '', busy: '', skip: null, note: '' };

async function api(body, fn = 'cos-walk-test') {
  const session = (await client.auth.getSession()).data?.session;
  if (!session) throw Object.assign(Error('Sign in to Tech Check to continue.'), { status: 401 });
  let res;
  try { res = await fetch(URL_ + '/functions/v1/' + fn + '?forceFunctionRegion=us-east-1', { method: 'POST', headers: { Authorization: 'Bearer ' + session.access_token, 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store', signal: AbortSignal.timeout(90000) }); }
  catch { throw Error('No answer. Check your signal and try again.'); }
  const d = await res.json().catch(() => null);
  if (!res.ok || !d || d.ok === false) throw Object.assign(Error(typeof d?.error === 'string' ? d.error.slice(0, 300) : 'That did not work. Check your signal and try again.'), { status: res.status });
  return d;
}
function say(text, kind = '') { const m = $('msg'); m.hidden = !text; m.textContent = text || ''; m.className = 'note' + (kind ? ' ' + kind : ''); }
const cam = () => S.t?.cams.find(c => c.key === S.key) || null;
const open = c => c.state === 'open' || c.state === 'seen';
function go(at, key = null) { S.at = at; S.key = key; S.pic = null; S.jpeg = ''; S.skip = null; draw(); window.scrollTo(0, 0); }
const next = () => { say(''); const c = S.t.cams.find(open); c ? go('cam', c.key) : go('all'); };
async function run(what, body, after) {
  if (S.busy) return;
  S.busy = what; say(''); draw();
  try { const r = await api(body); if (r.test) S.t = r.test; S.busy = ''; await after?.(r); }
  catch (e) { S.busy = ''; say(e.message, 'bad'); }
  draw();
}

// ------------------------------------------------------------------ the picture, as a JPEG this phone can show and send
const jpegOf = (src, w, h) => { const k = Math.min(1, 1280 / w), c = Object.assign(document.createElement('canvas'), { width: Math.round(w * k), height: Math.round(h * k) }); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.82); };
function box(b, i, end, path) {   // one MP4 box by its path (the board's own reader, boardApp.ts mp4Box)
  const u32 = k => (b[k] << 24 | b[k + 1] << 16 | b[k + 2] << 8 | b[k + 3]) >>> 0;
  while (i + 8 <= end) {
    const size = u32(i), type = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
    if (size < 8 || i + size > end) return null;
    if (type === path[0]) { if (path.length === 1) return [i + 8, i + size]; const skip = type === 'stsd' ? 8 : type === 'avc1' || type === 'hvc1' ? 78 : 0; return box(b, i + 8 + skip, i + size, path.slice(1)); }
    i += size;
  }
  return null;
}
function frameOf(b) {
  const u32 = i => (b[i] << 24 | b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3]) >>> 0, moov = box(b, 0, b.length, ['moov']), stbl = moov && box(b, ...moov, ['trak', 'mdia', 'minf', 'stbl']);
  if (!stbl) return null;
  const hevc = !!box(b, ...stbl, ['stsd', 'hvc1']), cfg = box(b, ...stbl, hevc ? ['stsd', 'hvc1', 'hvcC'] : ['stsd', 'avc1', 'avcC']), sz = box(b, ...stbl, ['stsz']), co = box(b, ...stbl, ['stco']);
  if (!cfg || !sz || !co) return null;
  const size = u32(sz[0] + 4) || u32(sz[0] + 12), off = u32(co[0] + 8); if (!size || off + size > b.length) return null;
  const d = b.slice(...cfg), hx = n => n.toString(16).padStart(2, '0');
  return { codec: hevc ? 'hvc1.' + (d[1] & 31) + '.6.L' + d[12] + '.90' : 'avc1.' + hx(d[1]) + hx(d[2]) + hx(d[3]), d, data: b.slice(off, off + size) };
}
async function decode(buf) {
  if (typeof VideoDecoder === 'undefined') return null;
  const f = frameOf(new Uint8Array(buf)); if (!f) return null;
  const config = { codec: f.codec, description: f.d, optimizeForLatency: true };
  if (!(await VideoDecoder.isConfigSupported(config).catch(() => null))?.supported) return null;
  return await new Promise(ok => {
    const t = setTimeout(() => ok(null), 5000), end = v => { clearTimeout(t); ok(v); };
    const dec = new VideoDecoder({ output: fr => { try { end(jpegOf(fr, fr.displayWidth, fr.displayHeight)); } catch { end(null); } fr.close(); }, error: () => end(null) });
    try { dec.configure(config); dec.decode(new EncodedVideoChunk({ type: 'key', timestamp: 0, data: f.data })); dec.flush().catch(() => end(null)); } catch { end(null); }
  });
}
const play = url => new Promise((ok, no) => {   // a phone without the decoder: a hidden player draws the one frame
  const v = Object.assign(document.createElement('video'), { muted: true, playsInline: true, crossOrigin: 'anonymous', preload: 'auto' }), t = setTimeout(() => no(Error('slow')), 15000);
  v.style.cssText = 'position:fixed;left:-10px;width:2px;height:2px;opacity:0'; document.body.append(v);
  const fin = f => x => { clearTimeout(t); v.remove(); f(x); };
  v.onloadeddata = () => { try { fin(ok)(jpegOf(v, v.videoWidth, v.videoHeight)); } catch (e) { fin(no)(e); } }; v.onerror = fin(no); v.src = url; v.load();
});
async function picture(p) {
  const r = await fetch(p.url, { cache: 'no-store', signal: AbortSignal.timeout(40000) }); if (!r.ok) throw Error('picture');
  const blob = await r.blob();
  if (!p.video) { const b = await createImageBitmap(blob); return jpegOf(b, b.width, b.height); }
  return await decode(await blob.arrayBuffer()).catch(() => null) ?? await play(p.url);
}

// ------------------------------------------------------------------ actions
const start = unit => run('start', { action: 'start', unit }, () => { S.note = ''; next(); });
const here = () => run('here', { action: 'here', id: S.t.id, cam: S.key }, async r => {
  S.pic = null; S.jpeg = '';
  if (!r.pic) return;
  S.busy = 'here'; draw();
  try { const d = await picture(r.pic); S.pic = d; S.jpeg = d.split(',')[1]; } catch { say('The picture came in but did not open on this phone. Tap Take it again.', 'bad'); }
  S.busy = '';
});
const answer = yes => run('seen', { action: 'seen', id: S.t.id, cam: S.key, yes, jpeg: S.jpeg }, () => { const c = cam(); if (yes) { next(); say(c.name + ' is good.', 'good'); } else { S.pic = null; say('Saved as not good. Move to where it should see you and test it again, or go on.', 'bad'); } });
async function load() {
  try { const r = await api({ action: 'mine' }); S.name = r.name || ''; S.tests = r.tests || []; $('gate').hidden = true; $('view').hidden = false; draw(); }
  catch (e) { $('view').hidden = true; $('gate').hidden = false; $('gate').textContent = e.status === 401 && VIEW_AS ? 'The Service test login is not signed in on this device. Open COS, Tech Check, View as, Service, sign it in, then open this page again.' : e.message; }
}
async function units() { if (S.units) return; S.units = []; try { S.units = (await api({ action: 'units' }, 'cos-field-view')).units || []; } catch (e) { S.units = null; say(e.message, 'bad'); } paintHits(); }
const flat = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function paintHits() {
  const at = $('hits'), q = S.typed.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').trim(); if (!at) return;
  const hits = q ? (S.units || []).filter(u => q.split(/\s+/).every(w => flat(u.unit).includes(w) || flat(u.customer).includes(w))).slice(0, 12) : [];
  at.replaceChildren(...hits.map(u => el('button', { type: 'button', class: 'job', 'data-unit': u.unit, disabled: !!S.busy, onclick: () => void start(u.unit) }, el('h3', { text: u.unit }), el('span', { class: 'mute', text: [u.customer, u.placement === 'SHOP' ? 'In the shop' : ''].filter(Boolean).join(' \u00b7 ') }))),
    ...(q && S.units?.length && !hits.length ? [el('p', { class: 'mute', text: 'No unit COS can take a picture of matches that.' })] : []), ...(q && S.units && !S.units.length ? [el('p', { class: 'mute', text: 'Reading units\u2026' })] : []));
}

// ------------------------------------------------------------------ screens
const nums = list => el('ol', { class: 'nums' }, list.map((t, i) => el('li', {}, el('i', { 'aria-hidden': 'true', text: i + 1 }), el('span', { text: t }))));
const dots = () => el('div', { class: 'dots', 'aria-hidden': 'true' }, S.t.cams.map(c => el('i', { class: c.key === S.key ? 'now' : c.tone === 'good' || c.tone === 'warn' ? 'done' : c.tone === 'bad' ? 'bad' : '', text: c.tone === 'good' || c.tone === 'warn' ? '\u2713' : c.tone === 'bad' ? '!' : c.n })));
const alarmNote = () => !S.t.site ? 'COS has no Watchful site for this unit, so the alarm is not tested.' : S.t.armed ? 'This site is armed now. COS watches for the alarm by itself.' : 'This site is not armed now, so the alarm is not tested. The cameras still are.';
const row = (c, tap) => el('button', { type: 'button', class: 'cam ' + c.tone, 'data-cam': c.key, disabled: !tap, 'aria-label': c.name + ': ' + c.said, onclick: tap || null }, el('i', { 'aria-hidden': 'true', text: c.tone === 'good' ? '\u2713' : c.tone === 'open' ? c.n : '!' }), el('div', {}, el('b', { text: c.name }), el('span', { text: c.said.replace('The tech was', 'You were').replace('the tech was', 'you were').replace('Is the tech', 'Are you') }), c.alarm ? el('span', { text: c.alarm }) : null, c.note ? el('span', { text: '\u201c' + c.note + '\u201d' }) : null));
const stay = () => { const n = S.t.tally.left; return n ? el('p', { class: 'note bad', text: `Do not leave the site. ${n} ${n === 1 ? 'camera is' : 'cameras are'} not tested.` }) : null; };
function list() {
  const box = el('input', { type: 'text', id: 'find', placeholder: 'Unit number or customer', autocomplete: 'off', 'aria-label': 'Find a unit', onfocus: () => void units(), oninput: e => { S.typed = e.target.value; void units(); paintHits(); } }); box.value = S.typed;
  const going = S.tests.filter(t => t.status === 'open'), past = S.tests.filter(t => t.status !== 'open').slice(0, 5);
  const line = t => el('button', { type: 'button', class: 'job' + (t.status === 'open' ? ' back' : ' sent'), 'data-test': t.id, onclick: () => { S.t = t; S.note = ''; t.status === 'open' ? next() : go('done'); } }, el('h3', { text: t.unit }), el('span', { class: 'mute', text: t.status === 'open' ? `Not finished \u00b7 ${t.tally.left} of ${t.tally.total} cameras left` : `${t.day} \u00b7 ${t.tally.good} of ${t.tally.total} cameras good` }));
  return [el('h1', { text: 'Camera test' }), nums(['Stand at each camera.', 'Tap I\u2019m here. COS takes a live picture.', 'Say if you see yourself.']), ...(going.length ? [el('h2', { text: 'Not finished' }), ...going.map(line)] : []),
    el('h2', { text: 'Which unit are you at?' }), box, el('div', { id: 'hits', style: 'margin-top:12px' }), ...(past.length ? [el('h2', { text: 'Sent' }), ...past.map(line)] : [])];
}
function one() {
  const c = cam(), busy = S.busy === 'here';
  const top = [dots(), el('p', { class: 'stepno', text: `CAMERA ${c.n} OF ${S.t.tally.total}` }), el('h1', { class: 'title', text: c.name })];
  const skip = btn('plain', 'I can\u2019t test this one', () => { S.skip = { reason: '', note: '' }; draw(); });
  const foot = [stay(), el('p', { class: 'foot', text: alarmNote() })];
  if (busy) return [...top, el('div', { class: 'live wait', role: 'status' }, el('p', { text: 'Stay where you are. COS is taking a live picture. This can take a minute on a weak signal.' })), ...foot];
  if (S.pic) return [...top, el('div', { class: 'live' }, el('img', { src: S.pic, alt: 'Live picture from ' + c.name })), el('h1', { class: 'title', style: 'margin-top:16px', text: 'Do you see yourself?' }),
    el('div', { class: 'two' }, btn('yes', S.busy ? 'Saving\u2026' : 'Yes', () => void answer(true), { disabled: !!S.busy }), btn('no', 'No', () => void answer(false), { disabled: !!S.busy })), btn('plain', 'Take it again', () => void here(), { disabled: !!S.busy }), ...foot];
  const again = c.tries > 0;
  return [...top, c.why ? el('p', { class: 'note bad', text: c.why }) : null, c.state === 'bad' ? el('p', { class: 'note bad', text: 'You were not in the picture. Move, or turn the camera, then test it again.' }) : null,
    nums(['Stand where this camera should see you.', 'Tap I\u2019m here and stay there.', 'Look for yourself in the picture.']), btn('gold', again ? 'I\u2019m here. Take it again' : 'I\u2019m here', () => void here(), { disabled: !!S.busy }),
    c.state === 'bad' ? btn('plain', S.t.tally.left ? 'Go to the next camera' : 'See all cameras', next) : skip, ...foot];
}
function all() {
  const t = S.t, note = el('textarea', { 'aria-label': 'Anything James should know?', maxlength: 500, placeholder: 'Optional', oninput: e => { S.note = e.target.value; } }); note.value = S.note;
  return [el('h1', { text: t.unit }), stay() ?? el('p', { class: t.tally.bad || t.tally.skipped ? 'note bad' : 'note good', text: t.tally.bad || t.tally.skipped ? 'Not every camera is good. Fix what you can and test it again before you leave.' : 'Every camera is good. Send it before you leave.' }),
    el('div', {}, t.cams.map(c => row(c, () => go('cam', c.key)))), el('p', { class: 'mute', text: 'Tap a camera to test it again.' }), el('label', { text: 'Anything James should know?' }), note,
    btn('gold', S.busy ? 'Sending\u2026' : 'Send to James', () => void run('finish', { action: 'finish', id: t.id, note: S.note }, () => go('done')), { disabled: !!S.busy || t.tally.left > 0 })];
}
function done() {
  const t = S.t;
  return [el('div', { class: 'bigok', 'aria-hidden': 'true', text: '\u2713' }), el('h1', { class: 'title', text: 'Sent to James' }), el('p', { class: 'mute', style: 'text-align:center', text: [t.unit, t.day, t.finished].filter(Boolean).join(' \u00b7 ') }),
    el('div', { class: 'box sums' }, el('div', {}, el('span', { text: 'Cameras good' }), el('b', { class: t.tally.good === t.tally.total ? 'ok' : 'bad', text: `${t.tally.good} of ${t.tally.total}` })), el('div', {}, el('span', { text: 'Alarms that came in' }), el('b', { text: t.tally.alarms }))),
    el('div', {}, t.cams.map(c => row(c))), btn('gold', 'Test another unit', () => { S.typed = ''; go('list'); void load(); })];
}
function skipSheet() {
  const k = S.skip, note = el('textarea', { 'aria-label': 'What do you see?', placeholder: 'A few words', maxlength: 300, oninput: e => { k.note = e.target.value; } }); note.value = k.note;
  return el('div', { class: 'veil', onclick: e => { if (e.target === e.currentTarget) { S.skip = null; draw(); } } }, el('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Why can\u2019t you test it?' }, el('h3', { text: 'Why can\u2019t you test it?' }),
    el('div', { class: 'two' }, REASONS.map(([v, t]) => btn('pick', t, () => { k.reason = v; draw(); }, { 'aria-pressed': String(k.reason === v) }))), el('h2', { text: 'What do you see?' }), note,
    btn('gold', 'Save and go on', () => void run('skip', { action: 'skip', id: S.t.id, cam: S.key, reason: k.reason, note: k.note }, next), { disabled: !!S.busy }), btn('plain', 'Go back and test it', () => { S.skip = null; draw(); }), el('p', { class: 'foot', text: 'James sees this in red.' })));
}
function draw() {
  $('who').textContent = S.name.split(/\s+/).map(w => w[0] || '').join('').slice(0, 2).toUpperCase();
  const back = S.at === 'list' ? el('a', { href: './', text: '\u2039 Tech Check' }) : btn('', S.at === 'cam' ? '\u2039 All cameras' : '\u2039 Camera test', () => { say(''); if (S.at === 'cam') go('all'); else { go('list'); void load(); } });
  $('crumbs').replaceChildren(back, el('span', { class: 'here', text: S.at === 'list' ? 'Camera test' : S.t.unit }));
  const kids = S.at === 'list' ? list() : S.at === 'cam' && cam() ? one() : S.at === 'done' ? done() : all();
  $('view').replaceChildren(...kids.filter(Boolean), ...(S.skip ? [skipSheet()] : []));
  if (S.at === 'list') paintHits();
}
// The alarm comes in by itself: looked for every 20 seconds while a test is on the screen and one is still awaited.
setInterval(async () => {
  const t = S.t; if (!t || S.at === 'list' || S.busy || S.skip || document.hidden || !t.cams.some(c => c.here && c.alarmState === 'wait')) return;
  try { const r = await api({ action: 'alarms', id: t.id }); if (S.t?.id !== t.id || S.busy || S.skip || document.activeElement?.tagName === 'TEXTAREA') return; const y = window.scrollY; S.t = r.test; draw(); window.scrollTo(0, y); } catch { /* asked again in 20 s */ }
}, 20000);
if (!client) $('gate').textContent = 'The camera test could not start. Reload the page.'; else void load();
})();
