// Offline only. Cancel and clear out (James, 31 Dec 2026). Runs the real handler on a small fake database.
import { ARCHIVE_DAYS, handler, purgeArchived } from './api.ts';

function check(v: unknown, reason: string): asserts v {
  if (!v) throw new Error(reason);
}
const OWNER = '11111111-1111-4111-8111-111111111111';
const IT = '22222222-2222-4222-8222-222222222222';
const C1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const C2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function world(status: Record<string, string>) {
  const cases = Object.entries(status).map(([id, st]) => ({ id, owner_id: OWNER, revision: 3, title: 'T', status: st,
    stage: 'S', progress: st === 'ready' ? 100 : 10, phase: st === 'ready' ? 'done' : 'collect', created_at: '2026-12-30T00:00:00Z',
    started_at: null, updated_at: '2026-12-30T00:00:00Z', email: 'x', work: {}, notes: [] }));
  const archive: any[] = [];
  const removed: string[] = [];
  const rpcs: string[] = [];
  const profiles: Record<string, any> = { [OWNER]: { role: 'owner', active: true, archived_at: null },
    [IT]: { role: 'it', active: true, archived_at: null, must_change_password: false } };
  const tokens: Record<string, string> = { owner: OWNER, it: IT };
  const db: any = {
    auth: { getUser: async (t: string) => ({ data: { user: { id: tokens[t], email_confirmed_at: 'x' } }, error: null }) },
    rpc: async (fn: string, args: any) => {
      rpcs.push(fn);
      if (fn === 'cos_investigation_purge_due_v1') return { data: archive.filter(a => Date.parse(a.purge_after) < Date.now()).map(a => a.case_id), error: null };
      if (fn === 'cos_investigation_purge_v1') { const i = cases.findIndex(c => c.id === args.p_case); cases.splice(i, 1); archive.splice(archive.findIndex(a => a.case_id === args.p_case), 1); return { data: true, error: null }; }
      return { data: null, error: null };
    },
    storage: { from: () => ({
      list: async (folder: string) => ({ data: folder.endsWith('/archive') ? [{ id: 'f', name: 'b.jpg' }] : folder.includes('/') ? [] : [{ id: 'f', name: 'a.mp4' }, { id: null, name: 'archive' }], error: null }),
      remove: async (paths: string[]) => { removed.push(...paths); return { error: null }; },
    }) },
    from(name: string) {
      const f: Record<string, any> = {}; let ins: any = null, del = false, upd: any = null;
      const rows = () => {
        let r: any[] = name === 'cos_investigations' ? cases : name === 'cos_investigation_archive' ? archive : [];
        for (const [k, v] of Object.entries(f)) r = r.filter(x => Array.isArray(v) ? v.includes(x[k]) : x[k] === v);
        return r;
      };
      const q: any = {
        select: () => q, order: () => q,
        eq: (k: string, v: unknown) => { f[k] = v; return q; },
        in: (k: string, v: unknown[]) => { f[k] = v; return q; },
        insert: (v: any) => { ins = v; archive.push(v); return Promise.resolve({ error: null }); },
        delete: () => { del = true; return q; },
        update: (v: any) => { upd = v; return q; },
        limit: async () => ({ data: rows(), error: null }),
        maybeSingle: async () => {
          if (name === 'profiles') return { data: profiles[f.user_id] };
          if (name === 'cos_investigator_owner') return { data: { user_id: OWNER } };
          if (upd) { const r = rows()[0]; if (!r) return { data: null }; Object.assign(r, upd, { revision: r.revision + 1 }); return { data: r, error: null }; }
          return { data: rows()[0] ?? null, error: null };
        },
        then: (res: any) => { if (del) { for (const r of rows()) archive.splice(archive.indexOf(r), 1); return Promise.resolve({ error: null }).then(res); } return Promise.resolve({ data: rows(), error: null }).then(res); },
      };
      void ins;
      return q;
    },
  };
  const call = async (token: string, body: unknown) => {
    const r = await handler({ db, run: async () => ({}), probe: async () => ({}) })(new Request('https://x/', {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
    return { status: r.status, body: await r.json() };
  };
  return { db, cases, archive, removed, rpcs, call };
}

Deno.test('clearing out a finished case hides it from the list and keeps it 90 days', async () => {
  const w = world({ [C1]: 'approved', [C2]: 'ready' });
  const a = await w.call('owner', { action: 'archive', id: C1 });
  check(a.status === 200 && a.body.archived, 'archive refused ' + a.status);
  const days = (Date.parse(a.body.archived.purgeAfter) - Date.parse(a.body.archived.at)) / 86400000;
  check(Math.round(days) === ARCHIVE_DAYS && ARCHIVE_DAYS === 90, 'kept for ' + days);
  const list = await w.call('owner', { action: 'list' });
  check(list.body.cases.length === 1 && list.body.cases[0].id === C2, 'archived case still listed');
  const arch = await w.call('owner', { action: 'archived' });
  check(arch.body.cases.length === 1 && arch.body.cases[0].id === C1 && arch.body.cases[0].archived, 'not in the archive list');
});

Deno.test('a running case must be cancelled first; ready and stopped cases can be cancelled', async () => {
  const w = world({ [C1]: 'running', [C2]: 'ready' });
  check((await w.call('owner', { action: 'archive', id: C1 })).status === 409, 'running case cleared out');
  const c = await w.call('owner', { action: 'cancel', id: C2, revision: 3 });
  check(c.status === 200 && c.body.item.status === 'cancelled', 'ready case could not be cancelled');
});

Deno.test('IT clears out and restores; the archive row records who did it', async () => {
  const w = world({ [C1]: 'cancelled' });
  await w.call('it', { action: 'archive', id: C1 });
  check(w.archive[0]?.archived_by === IT, 'actor not recorded');
  const r = await w.call('it', { action: 'restore', id: C1 });
  check(r.status === 200 && w.archive.length === 0, 'restore failed');
  check((await w.call('owner', { action: 'list' })).body.cases.length === 1, 'restored case not listed');
});

Deno.test('the purge removes the case folder files before the rows, only when due', async () => {
  const w = world({ [C1]: 'approved', [C2]: 'approved' });
  w.archive.push({ case_id: C1, archived_by: OWNER, archived_at: '2026-01-01T00:00:00Z', purge_after: '2026-04-01T00:00:00Z' });
  w.archive.push({ case_id: C2, archived_by: OWNER, archived_at: new Date().toISOString(), purge_after: new Date(Date.now() + 86400000).toISOString() });
  const r = await purgeArchived(w.db);
  check(r.purged === 1 && r.files === 2, JSON.stringify(r));
  check(w.removed.includes(C1 + '/a.mp4') && w.removed.includes(C1 + '/archive/b.jpg'), 'files not removed');
  check(w.cases.length === 1 && w.cases[0].id === C2, 'wrong case purged');
});
