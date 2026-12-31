// Offline only. Who may use Investigate (James, 31 Dec 2026: IT gets everything he can do).
// Runs the real handler against a fake database; no service key, no network.
import { handler } from './api.ts';

function check(v: unknown, reason: string): asserts v {
  if (!v) throw new Error(reason);
}

const OWNER = '11111111-1111-4111-8111-111111111111';
const IT = '22222222-2222-4222-8222-222222222222';
const SERVICE = '33333333-3333-4333-8333-333333333333';
const OTHER_OWNER = '44444444-4444-4444-8444-444444444444';

type Profile = { role: string; active: boolean; archived_at: string | null; must_change_password?: boolean };
function fakeDb(profiles: Record<string, Profile>, bound: string | null) {
  const seen: { owner_id?: string; inserted?: any } = {};
  const tokens: Record<string, string> = { owner: OWNER, it: IT, service: SERVICE, other: OTHER_OWNER };
  const row = { id: 'c1', revision: 1, title: 'Test', status: 'ready', stage: 'Ready', progress: 100,
    created_at: '', started_at: '', updated_at: '' };
  const db = {
    auth: { getUser: async (t: string) => tokens[t]
      ? { data: { user: { id: tokens[t], email_confirmed_at: '2026-01-01' } }, error: null }
      : { data: null, error: { message: 'no' } } },
    from(name: string) {
      const filters: Record<string, unknown> = {};
      const q: any = {
        select: () => q,
        eq: (k: string, v: unknown) => { filters[k] = v; return q; },
        order: () => q,
        limit: async () => { if (name !== 'cos_investigations') return { data: [], error: null }; seen.owner_id = filters.owner_id as string; return { data: [row], error: null }; },
        maybeSingle: async () => {
          if (name === 'profiles') return { data: profiles[filters.user_id as string] || null };
          if (name === 'cos_investigator_owner') {
            const ok = bound && (filters.singleton === true || filters.user_id === bound);
            return { data: ok ? { user_id: bound } : null };
          }
          return { data: null };
        },
        insert: (v: any) => { seen.inserted = v; return { select: () => ({ single: async () => ({ data: null, error: { code: 'x' } }) }) }; },
      };
      return q;
    },
  };
  return { db, seen };
}
const profiles: Record<string, Profile> = {
  [OWNER]: { role: 'owner', active: true, archived_at: null },
  [IT]: { role: 'it', active: true, archived_at: null, must_change_password: false },
  [SERVICE]: { role: 'service', active: true, archived_at: null },
  [OTHER_OWNER]: { role: 'owner', active: true, archived_at: null },
};
const call = (db: any, token: string, body: unknown = { action: 'list' }) =>
  handler({ db, run: async () => ({}), probe: async () => ({}) })(new Request('https://x/', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }));

Deno.test('the bound Owner reads his own cases', async () => {
  const { db, seen } = fakeDb(profiles, OWNER);
  const r = await call(db, 'owner');
  check(r.status === 200 && seen.owner_id === OWNER, 'owner refused');
});

Deno.test('an active IT account reads the bound Owner\'s cases', async () => {
  const { db, seen } = fakeDb(profiles, OWNER);
  const r = await call(db, 'it');
  check(r.status === 200, 'IT refused: ' + r.status);
  check(seen.owner_id === OWNER, 'IT read cases outside the bound owner');
});

Deno.test('a case IT starts is filed under the bound Owner', async () => {
  const { db, seen } = fakeDb(profiles, OWNER);
  await call(db, 'it', { action: 'start', email: 'Please pull footage', requestId: '55555555-5555-4555-8555-555555555555' });
  check(seen.inserted?.owner_id === OWNER, 'case not filed under the owner');
});

Deno.test('Service, an unbound Owner, an IT account needing a new password, and an archived IT account are refused', async () => {
  for (const [token, p] of [
    ['service', profiles],
    ['other', profiles],
    ['it', { ...profiles, [IT]: { ...profiles[IT], must_change_password: true } }],
    ['it', { ...profiles, [IT]: { ...profiles[IT], archived_at: '2026-12-01' } }],
    ['it', { ...profiles, [IT]: { ...profiles[IT], active: false } }],
    ['nobody', profiles],
  ] as const) {
    const { db } = fakeDb(p as Record<string, Profile>, OWNER);
    const r = await call(db, token);
    check(r.status === 403 || r.status === 401, token + ' was let in: ' + r.status);
  }
});

Deno.test('IT is refused when the bound Owner is no longer active', async () => {
  const { db } = fakeDb({ ...profiles, [OWNER]: { ...profiles[OWNER], active: false } }, OWNER);
  check((await call(db, 'it')).status === 403, 'IT let in with an inactive owner');
});
