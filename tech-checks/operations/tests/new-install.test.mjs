// New install (More > New install), 23 Dec 2026, upgrade 8. The form reader, its checks, the tech's job and the block
// for the monitoring add are pure: a made-up form in the real form's layout.
import test from 'node:test';
import assert from 'node:assert/strict';
import {UNIT_KINDS, formProblems, hoursText, phoneOk, prepJob, readCustomerForm, readEmailWords, setupBlock, siteLine} from '../src/newInstall.ts';
import {approvedToolGroups} from '../src/approvedCosNavigation.ts';
import {hiddenWorkspaces, readWorkspaceRoute, workspaceHash} from '../src/workspaceNavigation.ts';
import {SECRETS, formPages} from './fixtures/new-install-fixtures.mjs';

const X = {job: '23999', kind: 'Solar Spotter', count: 2, date: 'Dec 28', asap: false};

test('the signed form is read into customer, site, responders and hours', () => {
  const f = readCustomerForm(formPages());
  assert.deepEqual([f.company, f.companyPhone], ['Synthetic builders', '55-555-0100']);
  assert.deepEqual(f.billing, {address: '100 Test blvd', city: 'houston', state: 'tx', zip: '77000', contact: 'Pat Sample', phone: '555-555-0100', email: 'pat@synthetic.test'});
  assert.deepEqual(f.site, {name: 'Sample landing', address: '12 Test str Houston', state: 'tx', zip: '77001', contact: '', contactPhone: '', email: ''}, 'the site keeps its own state and zip, not billing\u2019s');
  assert.deepEqual(f.responders, [
    {n: 1, name: 'Ana Synthetic', email: 'ana@synthetic.test', phone1: '555-555-0101', phone2: ''},
    {n: 2, name: 'Ray Example', email: 'ray@synthetic.test', phone1: '555-555-0102', phone2: '555-555-0103'},
    {n: 3, name: 'Pat Sample', email: 'pat@synthetic.test', phone1: '555-555-0100', phone2: ''}]);
  assert.deepEqual(f.schedule, [{days: 'Monday - Friday', hours: '6 PM - 6 AM'}, {days: 'Saturday - Sunday', hours: '24 Hours'}]);
  assert.equal(f.special, 'Gate code is at the office.');
  assert.equal(siteLine(f), '12 Test str Houston, TX 77001');
  assert.equal(hoursText(f), 'Monday - Friday: 6 PM - 6 AM; Saturday - Sunday: 24 Hours');
});

test('the verbal passwords are in nothing this tool returns', () => {
  const f = readCustomerForm(formPages());
  const everything = JSON.stringify([f, formProblems(f, X), prepJob(f, X), setupBlock(f, X)]);
  for (const secret of SECRETS) assert.ok(!everything.includes(secret), 'a password got through');
  assert.match(setupBlock(f, X), /Verbal passwords are not included\. Read them from the signed form in mHelp\.$/);
  // Even with the responder names missing, the password row is not mistaken for anything else.
  const bare = readCustomerForm(formPages({'Pat Sample': ''}));
  assert.ok(!JSON.stringify(bare).includes(SECRETS[2]));
});

test('what is wrong on the form is named, with who can fix it', () => {
  const clean = readCustomerForm(formPages({'55-555-0100': '555-555-0199'}));
  assert.deepEqual(formProblems(clean, X), []);
  const f = readCustomerForm(formPages({'24 Hours': '', '555-555-0102': '5555-0102', 'ray@synthetic.test': 'ray-at-synthetic', 'Sample landing': ''}));
  assert.deepEqual(formProblems(f, {...X, job: '', kind: ''}).map(p => [p.who, p.text]), [
    ['Sumer', 'The form has no site name.'],
    ['Sumer', 'No monitoring hours for Saturday - Sunday. Do not program the schedule until they are confirmed.'],
    ['Sumer', 'Ray Example\u2019s phone number (5555-0102) is not ten digits.'],
    ['Sumer', 'Ray Example\u2019s email (ray-at-synthetic) does not look right.'],
    ['Sumer', 'The company phone number (55-555-0100) is not ten digits.'],
    ['you', 'Type the mHelp job number from Sumer\u2019s email.'],
    ['you', 'Pick the kind of unit.']]);
  for (const [n, ok] of [['555-555-0100', true], ['(555) 555 0100', true], ['1-555-555-0100', true], ['55-555-0100', false], ['', false]]) assert.equal(phoneOk(n), ok, n);
});

test('a file that is not the form is refused', () => {
  assert.throws(() => readCustomerForm([[{x: 10, y: 700, s: 'Detailed Activity', w: 60}]]), /not a Cameras Onsite customer info form/);
  assert.throws(() => readCustomerForm([]), /not a Cameras Onsite customer info form/);
});

test('the words of Sumer\u2019s email give the job number, unit and rush, and nothing they do not say', () => {
  assert.deepEqual(readEmailWords('New Install Sample/12 Test Street. Please see Job#23136 for an ASAP install. PLEASE!! This is a 110-Spotter.'), {job: '23136', asap: true, kind: 'Spotter (110V)'});
  assert.deepEqual(readEmailWords('Please see Job#23601 2 Solar Spotters'), {job: '23601', kind: 'Solar Spotter', count: 2});
  assert.deepEqual(readEmailWords('Install for Dec. 28th See ticket # 22348'), {job: '22348'});
  assert.deepEqual(readEmailWords('Adding a helios to the back ASAP!!'), {asap: true, kind: 'Helios'});
  assert.deepEqual(readEmailWords(''), {});
  assert.ok(UNIT_KINDS.includes('Solar Spotter'));
});

test('the tech\u2019s job carries the site and hours, holds the schedule when hours are missing, and no contact', () => {
  const f = readCustomerForm(formPages());
  const job = prepJob(f, X);
  assert.equal(job.title, 'Install prep: Synthetic Builders #23999');
  assert.equal(job.problem, 'New install for Synthetic Builders, Sample Landing. Site: 12 Test str Houston, TX 77001. 2 x Solar Spotter. Install: Dec 28. Hours on the signed form: Monday - Friday: 6 PM - 6 AM; Saturday - Sunday: 24 Hours. The form has special instructions: read them on the signed form in mHelp.');
  assert.match(job.do_today, /^1\. Pull and bench-test 2 units:/);
  assert.match(job.do_today, /3\. Program the monitoring schedule to the hours above\./);
  assert.equal(job.unit, 'Solar Spotter');
  for (const private_ of ['Ana', 'Ray', '555-555', '@synthetic.test', 'Gate code']) assert.ok(!JSON.stringify(job).includes(private_), private_);
  assert.ok(job.title.length <= 120 && job.problem.length <= 1000 && job.do_today.length <= 1000);
  const held = prepJob(readCustomerForm(formPages({'24 Hours': ''})), {...X, asap: true, date: '', count: 1});
  assert.match(held.problem, /^New install \(ASAP\) for .* One Solar Spotter\. No install date yet\./);
  assert.match(held.do_today, /3\. Do NOT program the monitoring schedule yet/);
});

test('the block for the monitoring add lists the responders and hours', () => {
  const text = setupBlock(readCustomerForm(formPages()), X);
  assert.match(text, /^Synthetic Builders \(mHelp job 23999\)\nSite: Sample Landing\nAddress: 12 Test str Houston, TX 77001\nUnits: 2 x Solar Spotter\n/);
  assert.ok(text.includes('Responder 2: Ray Example | 555-555-0102 / 555-555-0103 | ray@synthetic.test'));
  assert.ok(text.includes('Special instructions: Gate code is at the office.'));
});

test('New install is a More tool with its own address, right after Idle SIMs', () => {
  const items = approvedToolGroups[0].items;
  assert.equal(items.indexOf('New install'), items.indexOf('Idle SIMs') + 1);
  assert.ok(hiddenWorkspaces.includes('New install'));
  const hash = workspaceHash({workspace: 'New install', jobId: '', detail: false});
  assert.equal(hash, '#new-install');
  assert.equal(readWorkspaceRoute(hash).workspace, 'New install');
});
