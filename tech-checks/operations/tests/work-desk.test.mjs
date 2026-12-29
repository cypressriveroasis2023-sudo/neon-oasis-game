// Jobs and POs (More > Jobs and POs) and My work, 23 Dec 2026. Pure parts and wiring; synthetic rows only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {jobsByTech, jobProblem, money, readDesk} from '../src/workDesk.ts';
import {approvedToolGroups} from '../src/approvedCosNavigation.ts';
import {workspaceLabel, readWorkspaceRoute, workspaceHash, hiddenWorkspaces, workspaceGroups} from '../src/workspaceNavigation.ts';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const job = (o = {}) => ({id: 'j', tech_id: 't', tech: 'A Tech', title: 'Job', problem: '', do_today: 'x', unit: '', status: 'open', created_at: '2026-12-22T15:00:00Z', closed_at: null, last: null, today: null, missed: false, carried: false, helpOpen: null, ...o});

test('jobs are grouped by tech, the tech who needs the Owner first, help before missed before the rest', () => {
  const groups = jobsByTech([job({id: '1', tech: 'A Tech'}), job({id: '2', tech: 'B Tech', missed: true}), job({id: '3', tech: 'C Tech', today: {}}), job({id: '4', tech: 'C Tech', helpOpen: {id: 'r'}}),
    job({id: '5', tech: 'C Tech', missed: true}), job({id: '6', tech: 'C Tech', status: 'done', closed_at: '2026-12-23T10:00:00Z'}), job({id: '7', tech: 'C Tech', status: 'cancelled', closed_at: '2026-12-23T12:00:00Z'})]);
  assert.deepEqual(groups.map(g => [g.tech, g.help, g.missed, g.open.map(j => j.id), g.closed.map(j => j.id)]),
    [['C Tech', 1, 1, ['4', '5', '3'], ['7', '6']], ['B Tech', 0, 1, ['2'], []], ['A Tech', 0, 0, ['1'], []]]);
});

test('the Add a job form says the one thing missing', () => {
  const f = {tech_id: 't', title: 'Spotter 900', do_today: 'Check it', problem: ''};
  assert.equal(jobProblem(f), null);
  assert.equal(jobProblem({...f, tech_id: ''}), 'Pick the tech.');
  assert.equal(jobProblem({...f, title: ' a '}), 'Give the job a short title.');
  assert.equal(jobProblem({...f, do_today: ''}), 'Say what to do today.');
  assert.equal(jobProblem({...f, problem: 'x'.repeat(1001)}), 'Each box takes up to 1000 characters.');
  assert.equal(money(1234.5), '$1,234.50');
});

test('Needs you: a desk that is not deployed yet is "not there", a failed read is a failed read', async () => {
  const answer = (status, body) => async () => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});
  const calls = [];
  const good = async (url, init) => { const b = JSON.parse(init.body); calls.push([url, init.method, init.headers.Authorization, b.action]); return new Response(JSON.stringify(b.action === 'jobs' ? {ok: true, today: '2026-12-23', role: 'owner', jobs: [job()], techs: []} : {ok: true, role: 'owner', pos: []})); };
  assert.deepEqual(await readDesk(good, 'synthetic'), {jobs: [job()], pos: []});
  // Reads only, on the person's own token, at the one address.
  assert.deepEqual(calls.sort((a, b) => a[3].localeCompare(b[3])), [['https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-work-desk', 'POST', 'Bearer synthetic', 'jobs'], ['https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-work-desk', 'POST', 'Bearer synthetic', 'pos']]);
  assert.equal(await readDesk(answer(404, {code: 'NOT_FOUND'}), 'synthetic'), undefined);
  assert.equal(await readDesk(answer(503, {ok: false, error: 'down'}), 'synthetic'), null);
  assert.equal(await readDesk(async () => { throw new Error('offline'); }, 'synthetic'), null);
  assert.equal(await readDesk(good, null), null);
});

test('Jobs and POs is a More tool with its own address; techs reach My work from Tech Check\u2019s More tools', () => {
  assert.ok(approvedToolGroups[0].items.includes('Work Desk'));
  assert.equal(workspaceLabel('Work Desk'), 'Jobs and POs');
  assert.ok(hiddenWorkspaces.includes('Work Desk'));
  assert.equal(workspaceGroups.flatMap(g => g.items).includes('Work Desk'), false);
  assert.equal(workspaceHash({workspace: 'Work Desk', jobId: '', detail: false}), '#work-desk');
  assert.equal(readWorkspaceRoute('#work-desk').workspace, 'Work Desk');
  const host = read('../../start-here/host.js'), page = read('../../my-work.html'), script = read('../../my-work.js'), index = read('../../index.html');
  assert.equal(host.split("window.location.assign('./my-work.html')").length - 1, 2); // More tools, and IT's day steps (#1051)
  assert.match(index, /start-here\/host\.js\?v=inspection-no-20261229/);
  assert.match(page, /<script src="\.\/my-work\.js\?v=work-20261223" defer><\/script>/);
  // The tech page keeps nothing in the browser and talks to the one function only.
  assert.doesNotMatch(script, /localStorage|sessionStorage|indexedDB|document\.cookie/);
  assert.deepEqual([...script.matchAll(/functions\/v1\/([a-z-]+)/g)].map(m => m[1]), ['cos-work-desk']);
  // The Owner screen and its client send nothing anywhere else either.
  const client = read('../src/workDesk.ts'), screen = read('../src/WorkDesk.tsx');
  assert.deepEqual([...client.matchAll(/functions\/v1\/([a-z-]+)/g)].map(m => m[1]), ['cos-work-desk']);
  assert.doesNotMatch(client + screen, /localStorage|sessionStorage|api\.(?:get|post)\(/);
  // The function writes only its own tables and calls only its own PO function.
  const fn = read('../../supabase/functions/cos-work-desk/desk.ts') + read('../../supabase/functions/cos-work-desk/index.ts');
  assert.deepEqual([...new Set([...fn.matchAll(/\.from\("([a-z_]+)"\)/g)].map(m => m[1]))].sort(), ['cos_it_job_reports', 'cos_it_jobs', 'cos_po_requests', 'profiles']);
  assert.deepEqual([...new Set([...fn.matchAll(/\.from\("profiles"\)\.(\w+)/g)].map(m => m[1]))], ['select']);
  assert.deepEqual([...fn.matchAll(/\.rpc\("([a-z0-9_]+)"/g)].map(m => m[1]), ['cos_po_decide_v1']);
  assert.doesNotMatch(fn, /gmail|googleapis|smtp|ramp\.com|net\.http_post/i);
});
