import test from 'node:test';
import assert from 'node:assert/strict';
import {readApproval} from './approval.ts';
const ok = {workOrder: '#23172', unit: 'SPOTTER 900', contact: ' Sample  Contact ', on: '2026-12-28', how: 'email', note: 'Replied: yes, send the tech.', since: Date.parse('2026-12-28T14:00:00Z')};
test('an approval needs the work order, contact, date, how and a note', () => {
  const a = readApproval(ok);
  assert.equal(a.ok, true); assert.equal(a.row.wo, '23172'); assert.equal(a.row.contact, 'Sample Contact');
  assert.match(readApproval({...ok, workOrder: 'abc'}).why, /work order/);
  assert.match(readApproval({...ok, contact: ''}).why, /name/);
  assert.match(readApproval({...ok, on: 'today'}).why, /date/);
  assert.match(readApproval({...ok, how: 'fax'}).why, /email, call, text/);
  assert.match(readApproval({...ok, note: 'ok'}).why, /note/);
  assert.equal(a.since, '2026-12-28T14:00:00.000Z');
  assert.match(readApproval({...ok, since: undefined}).why, /which outage/);
  assert.equal(readApproval({...ok, since: 0}).since, null);
});
