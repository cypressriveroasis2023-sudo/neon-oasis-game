// r5 "Watchful signal setup, every time": pure logic shared by the screens, the tests and the import wrapper.
// No DOM, no network. The server applies every rule again; this file only makes the screens say the same thing first.
import {parseCsv, parseWhen, formatCT} from './model.js?v=ws-v2';

// §3: why COS opens a Signal Job, and the steps it runs
export const TRIGGERS = [
  ['install', 'Install', 'New unit going to a site', 'Full checklist, steps 1–10'],
  ['move', 'Move', 'Unit going to a different site', 'Full checklist; the old site in Watchful must no longer list it'],
  ['swap', 'Swap', 'A camera, NVR or router was replaced', 'Full checklist for the swapped part\'s cameras; steps 3–5 for the rest'],
  ['change', 'Change', 'Any setting, firmware, reset or factory default', 'Steps 3–9 for the cameras it touched'],
  ['service', 'Service check', 'On site for any reason, or a Daily Check flag', 'Steps 7–9: recording, walk test, alert names the camera'],
  ['return_from_shop', 'Return from Shop', 'Back to the field after the Shop', 'Full checklist, steps 1–10'],
  ['backfill', 'Backfill', 'A Live unit with no Signal Job on file', 'Full checklist, steps 1–10 (days live are not reset)'],
  ['pickup', 'Pickup', 'The unit is leaving the site', 'Record that it is disarmed / removed in Watchful'],
];
export const triggerLabel = key => (TRIGGERS.find(t => t[0] === key) || [key, key || 'Setup'])[1];
export const STEP_TITLES = {1: 'Unit in Watchful under the right site', 2: 'Every camera channel monitored', 3: 'Event rule on',
  4: '"Email" ticked on that rule', 5: 'Alarm email goes to the right Watchful address', 6: 'Arming schedule matches Watchful',
  7: 'Continuous recording, 1 minute of playback', 8: 'Walk test in Watchful Test mode', 9: 'The alert names the right camera',
  10: 'Site overview shows every camera eventing'};
export const COVER_TICK = 'I covered any password, token or IP in this picture';

// ---------------------------------------------------------------- name scrubbing (same rules as the server, §14.4a)
const IPV4 = /(^|[^0-9.])(25[0-5]|2[0-4][0-9]|1?[0-9]?[0-9])(\.(25[0-5]|2[0-4][0-9]|1?[0-9]?[0-9])){3}($|[^0-9.])/;
export const hasIpv4 = t => t != null && IPV4.test(String(t));
export function serialShaped(t) {
  if (t == null) return false;
  const s = String(t);
  return /^[A-Za-z]{2,}[0-9]{10,}$/.test(s.replace(/[\s-]/g, '')) || /[0-9]{10,}/.test(s);
}
const tokenLike = s => /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(s)
  || (s.match(/[A-Za-z0-9]{20,}/g) || []).some(m => /[0-9]/.test(m) && /[A-Za-z]/.test(m)) || /(password|passwd|pwd)\s*[:=]/i.test(s);
export function cleanName(t) {
  if (t == null) return null;
  const s = String(t).trim();
  if (!s || serialShaped(s) || s.includes('://') || tokenLike(s) || hasIpv4(s) || s.length > 120) return null;
  return s;
}

// ---------------------------------------------------------------- imports: cut to the allowlist before anything is sent
export const ALLOW = {
  inhand: ['router_name', 'unit_name', 'connection_state', 'last_seen_at', 'read_at'],
  placement: ['unit_name', 'placement', 'read_at'],
  watchful: ['site', 'unit', 'camera', 'last_event_at', 'health_probe', 'read_at'],
};
const WATCHFUL_ALIASES = {site: ['site', 'site_name', 'site name'], unit: ['unit', 'unit_name', 'unit name', 'feed', 'feed_name', 'feed name'],
  camera: ['camera', 'camera_name', 'camera name'], last_event_at: ['last_event_at', 'last_event', 'last event'],
  health_probe: ['health_probe', 'health'], read_at: ['read_at', 'read time', 'read']};
const NAME_FIELDS = {inhand: ['router_name', 'unit_name'], placement: ['unit_name'], watchful: ['site', 'unit', 'camera']};
const columnLabel = h => (/^[A-Za-z][A-Za-z0-9 _./()#-]{0,39}$/.test(h) && !serialShaped(h) ? h.trim().toLowerCase() : '(unreadable column name)');

// rows: a CSV text or an array of objects. Returns only allowed columns; serial-shaped names blanked;
// rows that would carry an IP, or have no usable name left, are rejected and listed by row number and reason only.
export function cutRows(kind, input) {
  const allow = ALLOW[kind]; if (!allow) throw new Error('Unknown import.');
  let objects;
  if (typeof input === 'string') {
    const table = parseCsv(input);
    if (table.length < 2) throw new Error('The file needs a header row and at least one row.');
    const head = table[0].map(h => h.trim());
    objects = table.slice(1).filter(r => r.some(c => String(c).trim() !== '')).map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
  } else objects = input;
  const dropped = new Set(), rows = [], rejected = [];
  objects.forEach((o, i) => {
    const lower = {};
    for (const [k, v] of Object.entries(o || {})) lower[String(k).trim().toLowerCase()] = v;
    const out = {};
    if (kind === 'watchful') {
      for (const [field, names] of Object.entries(WATCHFUL_ALIASES)) { const k = names.find(n => n in lower); if (k) out[field] = lower[k]; }
      const used = new Set(Object.values(WATCHFUL_ALIASES).flat());
      for (const k of Object.keys(lower)) if (!used.has(k)) dropped.add(columnLabel(k));
    } else {
      for (const k of Object.keys(lower)) { if (allow.includes(k)) out[k] = lower[k]; else dropped.add(columnLabel(k)); }
    }
    const rowNo = i + 2;   // the header is row 1
    if (Object.values(out).some(hasIpv4)) { rejected.push({row: rowNo, reason: 'contains an IP address'}); return; }
    let blanked = false;
    for (const f of NAME_FIELDS[kind]) {
      if (out[f] == null || String(out[f]).trim() === '') { delete out[f]; continue; }
      const c = cleanName(out[f]);
      if (c == null) { blanked = blanked || serialShaped(out[f]); delete out[f]; } else out[f] = c;
    }
    if (kind === 'inhand' && !out.router_name && !out.unit_name) { rejected.push({row: rowNo, reason: blanked ? 'serial-shaped name' : 'no router or unit name'}); return; }
    if (kind === 'placement' && !out.unit_name) { rejected.push({row: rowNo, reason: blanked ? 'serial-shaped name' : 'no unit name'}); return; }
    if (kind === 'watchful' && !out.camera) { rejected.push({row: rowNo, reason: blanked ? 'serial-shaped name' : 'no camera name'}); return; }
    for (const t of ['last_seen_at', 'last_event_at', 'read_at']) if (out[t] != null && String(out[t]).trim() !== '') {
      try { out[t] = /[zZ]|[+-]\d\d:?\d\d$/.test(String(out[t]).trim()) ? new Date(String(out[t]).trim()).toISOString() : parseWhen(out[t]); }
      catch { out[t] = null; }
    }
    if (kind === 'inhand') {
      const s = String(out.connection_state ?? '').trim().toLowerCase();
      out.connection_state = s === 'connected' || s === 'not_connected' ? s : 'unknown';
    }
    rows.push(out);
  });
  return {rows, dropped: [...dropped].sort(), rejected};
}

export async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const buf = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(buf)].map(n => n.toString(16).padStart(2, '0')).join('');
}

// ---------------------------------------------------------------- §8: the bucket table, rule by rule, first match wins
// The server runs §14.5 (app_private.ws_signal_daily_check); the tests check both give the same bucket on every fixture.
// unit = {placement, placementFresh, routerLinked, routerFresh, routerState, cameras: [{state, health}]}
export const BUCKETS = {
  X: 'Excluded (Shop / Test / Burn-in)', D: 'Unknown', A: 'Router not reporting in InHand', B: 'Router reporting, not reaching Watchful',
  C: 'Events OK, Watchful can\'t check it', E: 'OK'};
export const BUCKET_ORDER = ['X', 'D', 'A', 'B', 'C', 'E'];
export const SECTION8 = [
  ['X', u => ['shop', 'test', 'burn_in', 'archived'].includes(u.placement)],
  ['D', u => !u.placement || u.placement === 'unknown' || !u.placementFresh || !u.routerLinked || !u.routerFresh || u.routerState === 'unknown'],
  ['A', u => u.routerState === 'not_connected'],
  ['B', u => u.cameras.some(c => c.state === 'not_reaching' || c.state === 'never_sent')],
  ['D', u => u.cameras.length === 0 || u.cameras.some(c => c.state === 'unknown')],
  ['C', u => u.cameras.every(c => c.state === 'ok' || c.state === 'pending') && u.cameras.some(c => c.health === 'failing')],
  ['E', u => u.cameras.every(c => c.state === 'ok' || c.state === 'pending')],
];
export const bucketOf = unit => (SECTION8.find(([, rule]) => rule(unit)) || ['D'])[0];

export const STATE_TEXT = {ok: 'OK', pending: 'Pending first event', not_reaching: 'Not reaching Watchful', never_sent: 'Never sent',
  unknown: 'Unknown', excluded: 'Excluded'};
export const sourceText = s => (s === 'walk_test' ? 'Walk test' : s === 'watchful' ? 'Watchful' : '—');

// "3 units / 7 cameras not reaching Watchful": units first, then cameras
export function unitsFirst(units, bucket) {
  const list = units.filter(u => u.bucket === bucket);
  const cams = list.reduce((n, u) => n + (bucket === 'B' ? u.silent : bucket === 'D' ? u.unknown : u.cameras), 0);
  return list.length + ' unit' + (list.length === 1 ? '' : 's') + ' / ' + cams + ' camera' + (cams === 1 ? '' : 's');
}

// ---------------------------------------------------------------- S6: the job report as one printable page (PDF)
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const RESULT = {done: 'Pass', na: 'Doesn\'t apply', waived: 'Waived', cannot_complete: 'Can\'t check', pending: 'Not done', pass: 'Pass', fail: 'Fail', cant_check: 'Can\'t check'};
export function reportHtml(r, photoUrl = p => p) {
  const j = r.job, when = t => (t ? esc(formatCT(t)) : '—');
  const photo = p => (p ? `<span class="rp-photo"><img src="${esc(photoUrl(p.path))}" alt="proof"><small>SHA-256 ${esc(p.sha256 || '')}</small></span>` : '');
  const items = r.items.map(i => `<tr><td>${esc(i.step ?? '')}</td><td>${esc(i.section)}</td><td>${esc(i.title)}${i.value ? ': ' + esc(i.value) : ''}</td>
    <td>${esc(RESULT[i.result] || i.result)}${i.reason ? ' — ' + esc(i.reason) : ''}</td><td>${esc(i.by || '')}</td><td>${when(i.at)}</td>
    <td>${(i.photos || []).map(photo).join('')}</td></tr>`).join('');
  const steps = r.steps.map(s => `<tr><td>${s.key === 'rec_playback' ? 7 : ''}</td><td>${esc(s.camera || '')}</td><td>${esc({rec_playback: 'Continuous recording + 1 minute playback',
    old_site_cleared: 'Old site no longer lists the unit', removed_in_watchful: 'Disarmed / removed in Watchful'}[s.key])}</td>
    <td>${esc(RESULT[s.result])}${s.note ? ' — ' + esc(s.note) : ''}</td><td>${esc(s.by)}</td><td>${when(s.at)}</td><td>${photo(s.photo)}</td></tr>`).join('');
  const walks = r.walkTests.map(w => `<tr><td>${esc(w.camera)}</td><td>#${esc(w.attempt)}</td><td>${w.received ? 'Alert in Watchful' : 'No alert'}</td>
    <td class="rp-id">${esc(w.alertId || '')}</td><td>${w.received ? when(w.eventTime) : ''}</td><td>${w.namesOk ? 'Names this camera' : ''}</td><td>${esc(w.by)}</td><td>${photo(w.photo)}</td></tr>`).join('');
  return `<article class="rp">
  <header class="rp-head"><div class="rp-mark">COS</div><div><h1>Signal Job — ${esc(j.unit)}</h1>
  <p>${esc(triggerLabel(j.trigger))} · mHelp ticket ${esc(j.ticket || '—')} · ${esc(j.site || 'no site')} · ${esc(j.statusText)}</p></div></header>
  <section><h2>Sign-offs</h2><p>Tech: ${esc(j.techSignedBy || '—')}, ${when(j.techSignedAt)}. Office: ${esc(j.officeSignedBy || '—')}, ${when(j.officeSignedAt)}.
  ${j.sendingY != null ? `Watchful "Eventing cameras" ${esc(j.sendingX)}/${esc(j.sendingY)}, COS count ${esc(j.cosCount)}.` : ''}${j.override ? ' Owner override: ' + esc(j.override) + '.' : ''}</p></section>
  <section><h2>Walk tests (steps 8–9)</h2><table><thead><tr><th>Camera</th><th>Try</th><th>Result</th><th>Alert ID</th><th>Alert time (CT)</th><th>Step 9</th><th>By</th><th>Proof</th></tr></thead><tbody>${walks || '<tr><td colspan="8">None</td></tr>'}</tbody></table>
  ${r.waivers.length ? '<p>Waived: ' + r.waivers.map(w => esc(w.camera) + ' (' + esc(w.reason) + ', ' + esc(w.by) + ')').join('; ') + '</p>' : ''}</section>
  <section><h2>Recording and site records</h2><table><thead><tr><th>Step</th><th>Camera</th><th>What</th><th>Result</th><th>By</th><th>When (CT)</th><th>Proof</th></tr></thead><tbody>${steps || '<tr><td colspan="7">None</td></tr>'}</tbody></table></section>
  <section><h2>Checklist (steps 1–6, 10)</h2><table><thead><tr><th>Step</th><th>Where</th><th>Item</th><th>Result</th><th>By</th><th>When (CT)</th><th>Proof</th></tr></thead><tbody>${items}</tbody></table></section>
  <footer><p>${esc(r.audit?.entries ?? 0)} audit entries, ${when(r.audit?.first)} to ${when(r.audit?.last)}. Photos the office has not checked for tokens, passwords or IPs are left out (${esc(r.photosLeftOut)}).
  Generated ${when(r.generatedAt)}. COS stores no passwords, tokens or full IP addresses.</p></footer></article>`;
}

// ---------------------------------------------------------------- the next thing to do, with the r5 records
export const latestStep = (chk, key, cameraId = null) => (chk?.signal?.steps || []).filter(s => s.key === key && (s.cameraId || null) === (cameraId || null)).pop() || null;
export const stepPassed = (chk, key, cameraId = null) => latestStep(chk, key, cameraId)?.result === 'pass';
export const camerasNeeding = (chk, step) => (chk?.selection?.cameras || []).filter(c => !c.isSpeaker && (chk.signal?.cameraSteps?.[c.id] || []).includes(step));
export function signalNext(chk, base) {
  const sg = chk?.signal; if (!sg) return base;
  const working = ['in_progress', 'returned'].includes(chk.status) && chk.canEdit;
  if (sg.trigger === 'pickup') {
    if (chk.status === 'closed') return {kind: 'done'};
    if (chk.status === 'awaiting_office') return {kind: chk.canOffice ? 'office' : 'waiting'};
    if (working && !stepPassed(chk, 'removed_in_watchful')) return {kind: 'site', key: 'removed_in_watchful'};
    return {kind: chk.blockers?.length ? 'blocked' : 'submit'};
  }
  if (working && ['walk', 'submit', 'blocked'].includes(base.kind)) {
    if (sg.trigger === 'move' && !stepPassed(chk, 'old_site_cleared')) return {kind: 'site', key: 'old_site_cleared'};
    const cam = camerasNeeding(chk, 7).find(c => !stepPassed(chk, 'rec_playback', c.id));
    if (cam) return {kind: 'rec', camera: cam};
  }
  return base;
}
