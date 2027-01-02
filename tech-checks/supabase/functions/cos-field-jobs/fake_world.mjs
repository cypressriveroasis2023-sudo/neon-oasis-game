// A small in-memory store and the two outside doors, for the tests and the screen tests. Synthetic people, tickets and units only.
import { handle } from './jobs.ts';

export const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const OWNER = { id: U(1), role: 'owner', name: 'Synthetic Owner' };
export const IT = { id: U(2), role: 'it', name: 'Synthetic IT' };
export const TECH = { id: U(3), role: 'service', name: 'Alex Tech' };
export const OTHER = { id: U(4), role: 'service', name: 'Other Tech' };
export const MON = Date.parse('2027-01-04T18:30:00Z');
export const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(600, 7)]).toString('base64');
export const ROUTE = [
  { start: '2027-01-04T14:30:00Z', tech: 'Alex Tech', site: 'Synthetic Water Plant', customer: 'Synthetic Utility', job: 'Pick-Up', stage: 'open', place: null, ticket: '90001', ticketStatus: 'open', hold: false, address: '100 Example Rd, Houston, TX 77000', title: 'Pick up Spotter 901', notes: ['Pick up equipment. They are done.'] },
  { start: '2027-01-04T18:30:00Z', tech: 'Alex Tech', site: 'Synthetic Yard', customer: 'Synthetic Builder', job: 'Service Call', stage: 'open', place: null, ticket: '90002', ticketStatus: 'open', hold: false, address: '5 Other St, Houston, TX', title: 'Camera 2 down', notes: [] },
  { start: '2027-01-04T20:00:00Z', tech: 'Alex Tech', site: 'Held Site', customer: 'Held Co', job: 'Pick-Up', stage: 'open', place: null, ticket: '90003', ticketStatus: 'open', hold: true, address: '9 Hold Ln, Houston, TX', title: 'ON HOLD pick up', notes: [] },
  { start: '2027-01-04T15:00:00Z', tech: 'Other Tech', site: 'Elsewhere', customer: 'Elsewhere Co', job: 'Pick-Up', stage: 'open', place: null, ticket: '90004', ticketStatus: 'open', hold: false, address: '1 Far Rd, Houston, TX', title: 'Pick up Ranger 902', notes: [] },
];
export const UNITS = [
  { unit: 'SPOTTER 901', customer: 'Synthetic Utility', address: '100 Example Rd, Houston, TX 77000', a: '9000001' },
  { unit: 'SOLAR STAND 902', customer: 'Synthetic Utility', address: '100 Example Rd, Houston, TX 77000', a: '9000002' },
  { unit: 'SPOTTER 903', customer: 'Someone Else', address: '77 Nowhere Blvd, Houston, TX', a: '9000003' },
];

export function world({ on = [TECH.id], routeFails = false, day = { inspection: null, stock: null, take_in: [], returned: [] }, it = null } = {}) {
  const t = { jobs: [], steps: [], asks: [], sync: new Map(), saved: [], routeCalls: 0, day, it };
  let seq = 100;
  const store = {
    techOn: async id => on.includes(id),
    sync: async (tech, day) => t.sync.get(tech + day) ?? null,
    saveSync: async (tech, day, s) => { t.sync.set(tech + day, s); },
    putJobs: async rows => { for (const r of rows) { const had = t.jobs.find(j => j.day === r.day && j.ticket === r.ticket && j.tech_id === r.tech_id); if (!had) t.jobs.push({ id: U(++seq), status: 'assigned', arrived_at: null, finished_at: null, tech_note: '', back_note: '', decided_at: null, decided_by: null, drive_folder: null, ...r }); else if (had.status === 'assigned') Object.assign(had, r); } },
    techJobs: async (tech, since) => t.jobs.filter(j => j.tech_id === tech && (j.day >= since || ['on_site', 'sent_back'].includes(j.status))),
    ownerJobs: async () => [...t.jobs],
    job: async id => t.jobs.find(j => j.id === id) ?? null,
    setJob: async (id, patch, from) => { const j = t.jobs.find(x => x.id === id); if (!j || !from.includes(j.status)) return false; Object.assign(j, patch); return true; },
    steps: async ids => t.steps.filter(s => ids.includes(s.job_id)).map(s => ({ ...s, photos: [...s.photos] })),
    putStep: async row => { const i = t.steps.findIndex(s => s.job_id === row.job_id && s.key === row.key); if (i >= 0) t.steps[i] = row; else t.steps.push(row); },
    units: async () => UNITS,
    day: async () => { if (!t.day) throw new Error('day'); return t.day; },
    itDay: async () => { if (!t.it) throw new Error('it day'); return t.it; },
    asks: async ids => t.asks.filter(a => ids.includes(a.job_id)).map(a => ({ ...a })),
    addAsk: async row => { t.asks.push({ id: U(900 + t.asks.length), answer: null, answered_at: null, ...row }); },
    answerAsk: async (id, answer, by, at) => { const a = t.asks.find(x => x.id === id && !x.answered_at); if (!a) return false; Object.assign(a, { answer, answered_at: at, answered_by: by }); return true; },
  };
  const out = {
    route: async () => { t.routeCalls++; if (routeFails) throw new Error('mhelp'); return ROUTE; },
    save: async (folder, folderName, fileName, jpeg) => { const id = 'drivefile' + String(t.saved.length + 1).padStart(6, '0'); t.saved.push({ id, folderName, fileName, bytes: jpeg.length }); return { folder: folder ?? 'drivefolder000001', id }; },
    read: async id => { if (!t.saved.some(s => s.id === id)) throw new Error('none'); return Uint8Array.from([0xff, 0xd8, 0xff, 1, 2, 3]); },
  };
  const call = (who, body, now = MON) => handle(store, out, who, body, now);
  return { t, call, store, out };
}

/** Walks the tech through the whole pick-up, each save a few minutes after the last, and leaves it with the Owner.
 * The stand is left on site and the cleared-site photo is skipped, so the review has something to look at. */
export async function walk(w, { start = MON, clean = false } = {}) {
  let now = start; const tick = () => (now += 7 * 60000);
  const id = (await w.call(TECH, { action: 'mine' }, now)).body.jobs[0].id, call = body => w.call(TECH, { ...body, id }, tick());
  await call({ action: 'arrive' });
  const photo = async (step, n = 1) => { for (let i = 0; i < n; i++) await call({ action: 'photo_add', step, jpeg: JPEG }); };
  await photo('before', 3); await call({ action: 'step_done', step: 'before' });
  await photo('item1'); await call({ action: 'step_done', step: 'item1', answer: 'took', number: '901', condition: 'good' });
  if (clean) { await photo('item2'); await call({ action: 'step_done', step: 'item2', answer: 'took', number: '902', condition: 'good' }); }
  else await call({ action: 'step_done', step: 'item2', answer: 'left', note: 'Customer keeps the stand for the new unit' });
  await photo('parts'); await call({ action: 'step_done', step: 'parts', counts: { panels: 2, batteries: 2, poles: 0, cords: 1 }, other: '' });
  await photo('loaded', 2); await call({ action: 'step_done', step: 'loaded' });
  if (clean) { await photo('cleared'); await call({ action: 'step_done', step: 'cleared' }); }
  else await call({ action: 'step_skip', step: 'cleared', reason: 'customer', note: 'Customer locked the gate before I could take it.' });
  await call({ action: 'step_done', step: 'victor' });
  await call({ action: 'finish', note: 'Unit was unplugged by the fence. Small crack on the lower housing, photo added.' });
  return { id, now };
}
