import test from 'node:test';
import assert from 'node:assert/strict';
import { lookUp } from './tickets.ts';
test('open tickets are found by A#, finished ones are not, and a read counts only after the unit went down', () => {
  const t = o => ({ equipmentId: '901', number: '1', status: 'Open', type: 'Service', created: '2026-12-26T10:00:00Z', scheduled: null, ...o });
  const due = [{ unit: 'RANGER 901', pid: '901', since: '2026-12-26T09:00:00Z' }, { unit: 'X', pid: null, since: null }];
  assert.deepEqual(lookUp(due, [t({})], { 901: '2026-12-26T11:00:00Z' }), { 901: { ticket: '#1 (Service)', read: true } });
  assert.deepEqual(lookUp(due, [t({ status: 'Closed' }), t({ type: '*UNIT SWAP COMPLETE*' }), t({ equipmentId: '902' })], { 901: '2026-12-26T08:00:00Z' }), { 901: { ticket: null, read: false } });
});
