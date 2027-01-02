// A made-up world for the walk test: two cameras, a Watchful site armed at night, and pictures kept in memory.
import { handle } from './walk.ts';
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const TECH = { id: U(1), role: 'service', name: 'Sam Service' }, OTHER = { id: U(2), role: 'service', name: 'Olive Other' }, OWNER = { id: U(3), role: 'owner', name: 'Fixture Owner' };
export const NIGHT = Date.parse('2027-01-05T02:00:00Z'), NOON = Date.parse('2027-01-04T18:00:00Z');   // Mon 8:00 PM / 12:00 PM Central
export const week = { 0: ['00:00:00-23:59:59'], 1: ['00:00:00-05:00:00', '18:00:00-23:59:59'], 2: ['00:00:00-05:00:00', '18:00:00-23:59:59'] };
export const JPEG = Buffer.from([0xff, 0xd8, 0xff, ...Array(300).fill(1)]).toString('base64');
export function world({ cams, site = { id: 'site-1', name: 'Fixture Yard', zone: 'America/Chicago', armed: week } } = {}) {
  const rows = new Map(), w = { rows, asked: [], photos: new Map(), alarms: [], complete: true, pic: () => ({ ok: true, url: 'https://pics.test/one.jpg', video: false }), drive: true, now: NIGHT };
  let n = 10;
  const copy = x => structuredClone(x), all = () => [...rows.values()].map(copy).sort((a, b) => b.started_at.localeCompare(a.started_at));
  const store = { get: async id => copy(rows.get(id) ?? null), mine: async t => all().filter(r => r.tech_id === t), list: async () => all().filter(r => r.status !== 'open'),
    add: async t => { const r = { id: U(++n), rev: 0, ...copy(t) }; rows.set(r.id, r); return copy(r); },
    save: async (t, p) => { const r = rows.get(t.id); if (!r || r.rev !== t.rev) return null; Object.assign(r, copy(p), { rev: r.rev + 1 }); return copy(r); } };
  const out = { unit: async u => /900/.test(u) ? { unit: 'SPOTTER 900', customer: 'Fixture Builders', cams: cams ?? [{ name: 'Spotter 900_1', ref: { kind: 'alibi', id: 1 } }, { name: 'Spotter 900_2', ref: { kind: 'alibi', id: 2 } }] } : null,
    site: async () => site, picture: async ref => { w.asked.push(ref); const p = w.pic(ref); return p.ok ? { at: new Date(w.now).toISOString(), ...p } : p; },
    alarms: async (_s, from, to) => ({ seen: w.alarms.filter(a => Date.parse(a.at) >= from && Date.parse(a.at) <= to), complete: w.complete }),
    savePhoto: async (folder, name, file, jpeg) => { if (!w.drive) throw Error('drive'); const id = 'photo-' + (w.photos.size + 1); w.photos.set(id, { file, jpeg }); return { folder: folder ?? 'folder-' + name, id }; },
    readPhoto: async id => w.photos.get(id).jpeg };
  w.call = (who, b, now = w.now) => { w.now = now; return handle(store, out, who, b, now); };
  return w;
}
