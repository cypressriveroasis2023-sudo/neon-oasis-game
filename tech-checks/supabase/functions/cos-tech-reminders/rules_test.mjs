import test from 'node:test';
import assert from 'node:assert/strict';
import { ownerLine, techText } from './rules.ts';
const d = { reminder_id: 1, slot: 8, first_name: 'Josh', full_name: 'Josh Mireles', phone: '+15555550100', inspection: true, stock: false };
test('says only what is missing, and "still" the second time', () => {
  assert.match(techText(d), /^COS: Josh, I need your truck inspection\. Tap to do it: https:/);
  assert.match(techText({ ...d, slot: 9, stock: true }), /I still need your truck inspection and your truck stock count\./);
  assert.equal(ownerLine([{ ...d, stock: true }]), 'Josh Mireles: inspection, stock count');
});
