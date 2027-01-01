// @ts-nocheck
/* Recorder video on the unit card, through the Avigilon Web Endpoint (James, 30 Dec 2026: "A" = build it into COS for
   Sniper 166 only). Each camera: its state, how far back it has recorded, a picture now, 6 seconds of live video and a
   recorded clip from a chosen time; and the recorder's events of the last 24 hours. It draws only. The reads go through
   hooks.wep (Tech Check cos-camera-wall, action "wep": sign in, read, sign out, over the recorder's own factory certificate).
   Nothing is read until the section is opened, one request at a time (the recorder is on a cellular line), and the
   pictures and clips live only on this phone. Nothing here changes a recorder, a camera or monitoring.
   A recorder that is not set up yet shows one Turn on button (James, 31 Dec 2026): COS reads the recorder's own factory
   certificate, reaches its video service over a connection that accepts only that certificate, and keeps its fingerprint.
   The older five certificate steps are gone: a COS certificate on a recorder broke the customers' Avigilon app. */
import {wepCardUnit} from '../avigilonWep';

/* Recorder video is offered on every Avigilon unit (Sniper, CAM V); the server decides whether it is set up. */
export const wepCardOn = v => !!v && (v.u?.s === 'a' || wepCardUnit(v.k));

export const WEP_CSS = `
.wep .wep-note{margin-top:2px;margin-bottom:8px;font-size:13px;opacity:.82;line-height:1.4}
.wep .wep-cam{padding:10px 12px;border-radius:10px;background:rgba(255,255,255,.04);margin-bottom:10px}
.wep .wep-top{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:baseline}
.wep .wep-name{font-weight:800;color:#ffffff}
.wep .wep-state{font-size:12px;font-weight:800;padding:2px 9px;border-radius:999px;background:rgba(255,255,255,.08);color:#dad7cf}
.wep .wep-state.ok{background:rgba(46,204,113,.18);color:#5fdc93}.wep .wep-state.bad{background:rgba(231,76,60,.2);color:#ff8a7d}
.wep .wep-rec{font-size:13px;opacity:.85;margin:3px 0 8px}
.wep .wep-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-block:6px}
.wep>.wep-row:last-child,.wep>.wep-msg:last-child,.wep>.wep-ok:last-child{margin-bottom:14px}
.wep .wep-row button{min-height:40px;padding:8px 14px;border-radius:10px;border:1px solid rgba(212,175,55,.45);background:rgba(212,175,55,.14);color:#ffffff;font:inherit;font-weight:700;cursor:pointer}
.wep .wep-row button:disabled{opacity:.5;cursor:default}
.wep .wep-row input,.wep .wep-row select{min-height:40px;padding:6px 10px;border-radius:10px;border:1px solid #8a6d1b;background:#131211;color:#ffffff;font:inherit}
.wep .wep-out{margin-top:8px}
.wep .wep-out img,.wep .wep-out video{display:block;width:100%;max-height:60vh;border-radius:10px;background:#000;object-fit:contain}
.wep .wep-cap{font-size:12.5px;opacity:.78;margin-top:4px}
.wep .wep-msg{font-size:13.5px;color:#f2c14e;margin-top:6px}
.wep .wep-ev{list-style:none;margin-top:6px;margin-bottom:12px;padding:0;display:grid;gap:3px}
.wep .wep-ev li{font-size:13.5px;font-variant-numeric:tabular-nums}
.wep .wep-ok{font-size:13.5px;color:#5fdc93;margin-top:6px}
.wep .wep-row button.wep-go{min-height:48px;padding:10px 20px;border:0;background:var(--cos-gold-button,linear-gradient(180deg,#f6dc84,#e2b544 55%,#c9962a)) #d4af37;color:var(--cos-gold-button-ink,#0a0a0a);font-weight:800;font-size:15px}
@media (max-width:560px){ .wep .wep-row button{flex:1 1 40%} .wep .wep-row input{flex:1 1 100%} }
`;

const TZ = 'America/Chicago';
const when = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('en-US', {timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}); };
const day = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('en-US', {timeZone: TZ, month: 'short', day: 'numeric'}); };
/* The value for a datetime-local box, one hour back, in the phone's own clock (the box reads and writes local time). */
const localHourAgo = () => { const d = new Date(Date.now() - 3600e3); d.setSeconds(0, 0); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };

/* The words for one camera. Pure (tested in avigilon-wep-card.test.mjs). */
export function wepCamWords(c, now = Date.now()){
  const ok = c.state === 'CONNECTED' && c.active;
  const state = ok ? 'Connected' : c.state ? c.state.charAt(0) + c.state.slice(1).toLowerCase().replace(/_/g, ' ') : 'Not known';
  const to = Date.parse(c.recordedTo || ''), recent = Number.isFinite(to) && now - to < 30 * 60000;
  const rec = !c.recordedFrom ? 'No recording found in the last 30 days.'
    : 'Recorded from ' + day(c.recordedFrom) + (recent ? ' to now' : ' to ' + when(c.recordedTo)) + (c.motion?.length ? ' · motion ' + c.motion.length + ' times in 24 h' : '');
  return {ok, state, rec, recent};
}

const norm = k => String(k || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export function makeWep(dep){
  const {h, boldPaint, hooks} = dep;
  const S = {unit: '', cams: null, events: null, busy: '', tried: false, media: new Map(), pics: new Map(), msg: new Map(), at: new Map(), len: new Map()};
  const C = {msg: '', ok: ''};
  let redraw = null;
  const draw = () => redraw?.();
  const reset = unit => { const urls = new Set([...S.media.values(), ...S.pics.values()].map(m => m?.url).filter(Boolean)); for (const u of urls) URL.revokeObjectURL(u); Object.assign(S, {unit, cams: null, events: null, busy: '', tried: false, media: new Map(), pics: new Map(), msg: new Map()}); Object.assign(C, {msg: '', ok: ''}); };
  async function loadCams(force){
    if (S.busy || (S.cams && !force)) return;
    S.busy = 'cams'; draw();
    const unit = S.unit;
    S.cams = await hooks.wep.cameras(unit).catch(() => ({ok: false, message: 'No connection.'}));
    S.busy = ''; draw();
    if (S.cams?.ok && S.unit === unit) await pictures(unit);
  }
  /* One fresh picture of each connected camera, one at a time (James, 30 Dec 2026: the card's current picture). */
  async function pictures(unit){
    for (const c of S.cams?.ok ? S.cams.cameras : []) {
      if (S.unit !== unit || !wepCamWords(c).ok) continue;
      if (S.busy) return;
      await media(c, 'snapshot');
    }
  }
  async function media(cam, op){
    if (S.busy) return;
    S.busy = op + ':' + cam.id; S.msg.delete(cam.id); draw();
    const extra = op === 'clip' ? {at: new Date(S.at.get(cam.id) || localHourAgo()).toISOString(), seconds: Number(S.len.get(cam.id) || 10)} : {};
    const r = await hooks.wep.media(S.unit, op, cam.id, extra).catch(() => ({ok: false, message: 'No connection.'}));
    const old = S.media.get(cam.id);
    if (r.ok) { if (old?.url && old.op !== 'snapshot') URL.revokeObjectURL(old.url); S.media.set(cam.id, {...r, op}); if (op === 'snapshot') { const p = S.pics.get(cam.id); if (p?.url && p.url !== r.url) URL.revokeObjectURL(p.url); S.pics.set(cam.id, {name: cam.name, url: r.url, at: r.meta.at || new Date().toISOString()}); } }
    else S.msg.set(cam.id, r.message);
    S.busy = ''; draw();
  }
  async function events(){
    if (S.busy) return;
    S.busy = 'events'; draw();
    S.events = await hooks.wep.events(S.unit).catch(() => ({ok: false, message: 'No connection.'}));
    S.busy = ''; draw();
  }
  async function turnOn(){
    if (!hooks.wep.turnOn || S.busy) return;
    S.busy = 'turn-on'; C.msg = ''; C.ok = ''; draw();
    const r = await hooks.wep.turnOn(S.unit).catch(() => ({ok: false, message: 'No connection.'}));
    S.busy = '';
    if (r.ok) { C.ok = 'On. COS reached the recorder over its own certificate. Reading its cameras…'; S.cams = null; draw(); void loadCams(true); }
    else { C.msg = r.message; draw(); }
  }
  function setupBody(){
    if (!hooks.wep.turnOn) return [h('p', {class: 'wep-msg', text: S.cams.message})];
    const going = S.busy === 'turn-on';
    return [
      h('p', {class: 'wep-note', text: 'Recorder video is not on for this recorder yet. Turn on takes about 10 seconds. COS only reads the recorder; nothing on it changes, so the customer\'s Avigilon app keeps working.'}),
      h('div', {class: 'wep-row'}, h('button', {type: 'button', class: 'wep-go', disabled: !!S.busy, 'aria-busy': String(going), onclick: () => void turnOn()}, going ? 'Turning on…' : 'Turn on Recorder video')),
      C.msg ? h('div', {class: 'wep-msg', text: C.msg}) : null,
      C.ok ? h('div', {class: 'wep-ok', text: C.ok}) : null];
  }
  function camBlock(c){
    const w = wepCamWords(c), m = S.media.get(c.id), busy = S.busy.endsWith(':' + c.id), any = !!S.busy;
    const btn = (op, label, doing) => h('button', {type: 'button', disabled: any, 'aria-busy': String(S.busy === op + ':' + c.id), onclick: () => void media(c, op)}, S.busy === op + ':' + c.id ? doing : label);
    let out = null;
    if (m) {
      const cap = m.op === 'snapshot' ? 'Picture at ' + when(m.meta.at) : m.op === 'live' ? 'Live, about 6 seconds, at ' + when(m.meta.at)
        : 'Recorded ' + when(m.meta.at) + (m.meta.seconds ? ', ' + m.meta.seconds + ' s' : '');
      out = h('div', {class: 'wep-out'},
        m.type.startsWith('image/') ? h('img', {src: m.url, alt: c.name + ' picture'}) : h('video', {src: m.url, controls: true, muted: true, playsinline: true, autoplay: true}),
        h('div', {class: 'wep-cap', text: cap}),
        m.meta.singlePicture ? h('div', {class: 'wep-msg', text: 'Only one picture came back for that time, not a moving clip. Try another time or a longer length.'}) : null);
    }
    return h('div', {class: 'wep-cam'},
      h('div', {class: 'wep-top'}, h('span', {class: 'wep-name', text: c.name}), h('span', {class: 'wep-state ' + (w.ok ? 'ok' : 'bad'), text: w.state})),
      h('div', {class: 'wep-rec', text: w.rec}),
      h('div', {class: 'wep-row'}, btn('snapshot', 'Picture now', 'Getting picture…'), btn('live', 'Live video', 'Getting live video…')),
      h('div', {class: 'wep-row'},
        h('input', {type: 'datetime-local', 'aria-label': 'Recorded time for ' + c.name, value: S.at.get(c.id) || localHourAgo(), onchange: e => S.at.set(c.id, e.target.value)}),
        h('select', {'aria-label': 'Clip length', onchange: e => S.len.set(c.id, e.target.value)},
          ...[5, 10, 30].map(n => h('option', {value: String(n), selected: String(S.len.get(c.id) || 10) === String(n)}, n + ' s'))),
        btn('clip', 'Play recorded', 'Getting clip…')),
      S.msg.get(c.id) ? h('div', {class: 'wep-msg', text: S.msg.get(c.id)}) : null,
      busy ? h('div', {class: 'wep-cap', text: 'Asking the recorder over its cellular line. This can take up to 30 seconds.'}) : null,
      out);
  }
  const same = k => !!S.unit && norm(S.unit) === norm(k);
  return {
    /* What the recorder itself proved for this unit, from the read on this card; null when it has not answered. */
    proof(k){
      if (!same(k) || !S.cams?.ok) return null;
      const cams = S.cams.cameras, ok = cams.filter(c => wepCamWords(c).ok);
      return {up: ok.length, total: cams.length, rec: cams.length > 0 && cams.every(c => wepCamWords(c).recent), at: S.cams.at};
    },
    /* Fresh pictures straight from the recorder, for the card's picture. */
    recorder(k){
      if (!same(k) || !S.cams?.ok) return null;
      return {pics: [...S.pics.values()], busy: !!S.busy, refresh: () => void pictures(S.unit).then(draw)};
    },
    box(v, onRedraw){
      if (!hooks?.wep || !wepCardOn(v)) return null;
      redraw = onRedraw;
      if (S.unit !== v.k) reset(v.k);
      if (!S.cams && !S.busy && !S.tried) { S.tried = true; queueMicrotask(() => void loadCams(false)); }
      const a = S.cams;
      let line = 'Open to read the recorder', body = [];
      if (S.busy === 'cams') { line = 'Reading…'; body = [h('p', {class: 'wep-note', text: 'Signing in to the recorder and listing its cameras…'})]; }
      else if (!a) body = [h('p', {class: 'wep-note', text: 'COS reads the recorder when the card opens.'})];
      else if (!a.ok && a.notSetUp) { line = C.ok ? 'On' : 'Not on yet'; body = setupBody(); }
      else if (!a.ok) { line = 'Could not be read'; body = [h('p', {class: 'wep-msg', text: a.message}), h('div', {class: 'wep-row'}, h('button', {type: 'button', onclick: () => void loadCams(true)}, 'Try again'))]; }
      else {
        const up = a.cameras.filter(c => wepCamWords(c).ok).length;
        line = up + ' of ' + a.cameras.length + ' cameras connected' + (a.recorder && a.recorder !== 'GOOD' ? ' · recorder ' + a.recorder.toLowerCase() : '');
        const ev = S.events;
        body = [h('p', {class: 'wep-note', text: 'Straight from the recorder over its secured connection, read at ' + when(a.at) + '. Pictures and clips stay on this phone.'}),
          ...a.cameras.map(camBlock),
          h('div', {class: 'wep-row'},
            h('button', {type: 'button', disabled: !!S.busy, onclick: () => void events()}, S.busy === 'events' ? 'Reading events…' : 'Events, last 24 hours'),
            h('button', {type: 'button', disabled: !!S.busy, onclick: () => void loadCams(true)}, 'Read again')),
          ev ? (ev.ok ? (ev.events.length ? h('ul', {class: 'wep-ev'}, ...ev.events.slice(0, 30).map(e => h('li', {text: when(e.at) + ' · ' + e.camera + ' · ' + e.kind}))) : h('p', {class: 'wep-note', text: 'No events in the last 24 hours.'})) : h('p', {class: 'wep-msg', text: ev.message})) : null];
      }
      const sum = h('summary', null, h('span', {class: 'ft', text: 'Recorder video'}), h('span', {class: 'fl', text: line}));
      const el = h('details', {class: 'box fold wep', id: 'cardWep', ontoggle: e => { if (e.target.open && !S.cams) void loadCams(false); }}, sum, ...body);
      boldPaint(el, 'Recorder video', sum);
      return el;
    }
  };
}
