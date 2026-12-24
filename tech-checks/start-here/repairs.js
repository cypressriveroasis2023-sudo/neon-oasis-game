// Units waiting on a repair, and the one button that puts a fixed unit back on the shelf.
// James, 24 Dec 2026: "I need a perfect flow back and forth." A unit IT checked in with a Problem had no way back to the
// Check Out list. IT (or the Owner) says what was fixed and taps once; the database does the rest
// (database-maintenance/techcheck-repair-done-v1.sql). Reads and writes only through those two functions.
import {INTAKE_QUESTIONS} from '../transfers/model.js';

const node = (tag, text = '', cls = '') => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };
const when = t => t ? new Date(t).toLocaleString('en-US', {timeZone: 'America/Chicago', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}) : '';
const text = v => typeof v === 'string' ? v.trim() : '';

// What one card says, in plain words. Pure, so it can be checked without a screen.
export function repairWords(o) {
  const failed = (Array.isArray(o?.failed) ? o.failed : []).map(k => INTAKE_QUESTIONS[k] || String(k).replace(/_ok$/, '').replaceAll('_', ' '));
  return {
    unit: (text(o?.family) + ' ' + text(o?.unit_tag)).trim() || 'Unit',
    from: [text(o?.came_from) ? 'Came back from ' + text(o.came_from) : '', text(o?.checked_in_by) ? 'checked in by ' + text(o.checked_in_by) : '', when(o?.since)].filter(Boolean).join(' · '),
    problem: text(o?.problem) || (failed.length ? '' : 'No problem was written down for this unit.'),
    failed
  };
}
// For "Where is a unit?": a unit put back on the shelf says so, with who and when.
export function repairSteps(matches, done = []) {
  return (Array.isArray(done) ? done : []).filter(d => matches(d.family, d.unit_tag)).map(d => ({
    unit: d.family + ' ' + d.unit_tag, at: d.fixed_at || '',
    text: 'Fixed by ' + (text(d.fixed_by_name) || 'IT') + ' and back on the shelf' + (text(d.notes) ? ': ' + text(d.notes) : '')
  }));
}

export function repairsClient(context) {
  const rpc = async (name, args = {}) => {
    const {data, error} = await context.db.rpc(name, args);
    if (error) throw Object.assign(new Error(error.message || 'The repair shelf could not be read.'),
      {missing: error.code === 'PGRST202' || error.code === '42883' || /could not find the function/i.test(error.message || '')});
    return data;
  };
  return {
    async read() {
      const d = await rpc('techcheck_repairs_v1');
      if (!d || !Array.isArray(d.open) || !Array.isArray(d.done)) throw new Error('The repair shelf answer was not understood. Close this and try again.');
      return d;
    },
    async fixed(request, key, notes) {
      const r = await rpc('techcheck_repair_done_v1', {p_request_id: request, p_equipment_key: key, p_notes: notes});
      if (r?.equipment_key !== key || r?.state !== 'shelf') throw new Error('The save was not confirmed. Tap the button again; nothing is done twice.');
      return r;
    }
  };
}

// The sheet. One card per unit: what was wrong, a box for what was fixed, one button.
export async function repairShelf({context, sheet, changed = () => {}}) {
  const {body} = sheet('Units in repair');
  const client = repairsClient(context);
  const draw = async () => {
    body.replaceChildren(node('p', 'Reading the repair shelf…', 'sh-note'));
    let d;
    try { d = await client.read(); }
    catch (e) { body.replaceChildren(node('p', e.message || 'The repair shelf could not be read. Close this and try again.', 'sh-note')); return; }
    body.replaceChildren();
    if (!d.open.length) body.append(node('p', 'Nothing is waiting on a repair.', 'sh-note'));
    else body.append(node('p', 'Fixed one? Say what you fixed and tap the button. It goes back on the Check Out list.', 'sh-note'));
    for (const o of d.open) body.append(card(o));
    if (d.done.length) {
      body.append(node('h3', 'Put back on the shelf', 'sh-fixed-head'));
      const list = node('ol', '', 'sh-history');
      for (const x of d.done.slice(0, 8)) list.append(node('li', x.family + ' ' + x.unit_tag + ' · ' + (text(x.fixed_by_name) || 'IT') + ' · ' + when(x.fixed_at) + (text(x.notes) ? ' · ' + text(x.notes) : '')));
      body.append(list);
    }
  };
  const card = o => {
    const w = repairWords(o), box = node('section', '', 'sh-unit sh-repair'); box.dataset.shRepair = o.equipment_key;
    box.append(node('h3', w.unit));
    if (w.from) box.append(node('small', w.from));
    if (w.problem) box.append(node('p', 'What was wrong: ' + w.problem, 'sh-now'));
    for (const q of w.failed) box.append(node('p', 'Marked Problem: ' + q, 'sh-repair-failed'));
    const label = node('label', 'What did you fix?', 'sh-fix-label'), note = node('textarea', '', 'sh-input sh-fix-note');
    note.rows = 2; note.maxLength = 2000; note.placeholder = 'Like: replaced the power supply'; label.append(note);
    const go = node('button', 'Fixed. Back on the shelf', 'sh-fix'); go.type = 'button'; go.disabled = true;
    const said = node('p', '', 'sh-note'); said.setAttribute('role', 'status'); said.hidden = true;
    let request = crypto.randomUUID(), sent = ''; // the same words go out under the same request: a second tap after a lost answer does nothing twice
    note.addEventListener('input', () => { go.disabled = !note.value.trim(); });
    go.onclick = async () => {
      const notes = note.value.trim(); if (!notes || go.dataset.busy) return;
      go.dataset.busy = '1'; go.disabled = true; note.readOnly = true; go.textContent = 'Saving…'; said.hidden = true;
      if (sent && sent !== notes) request = crypto.randomUUID();
      sent = notes;
      const back = () => { box.replaceChildren(node('h3', w.unit), node('p', 'Back on the shelf. It can be checked out again.', 'sh-now sh-live')); changed(); };
      try { await client.fixed(request, o.equipment_key, notes); back(); }
      catch (e) {
        // the answer can be lost on a weak signal after the save went through: the shelf itself says whether it did
        const still = await client.read().then(d => d.open.some(x => x.equipment_key === o.equipment_key)).catch(() => true);
        if (!still) return back();
        delete go.dataset.busy; go.disabled = false; note.readOnly = false; go.textContent = 'Fixed. Back on the shelf';
        said.textContent = e.message || 'It could not be saved. Check the connection and tap again.'; said.setAttribute('role', 'alert'); said.hidden = false;
      }
    };
    box.append(label, go, said);
    return box;
  };
  await draw();
}
