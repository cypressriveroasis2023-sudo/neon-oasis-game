import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const sql=readFileSync(new URL('../../database-maintenance/techcheck-gone-tech-equipment-v1.sql',import.meta.url),'utf8');
const host=readFileSync(new URL('../../operations-host.js',import.meta.url),'utf8');
const board=readFileSync(new URL('../src/cosBoard/boardApp.ts',import.meta.url),'utf8');

test('the check covers all three ways a tech can still hold equipment', () => {
 for(const source of ['service_truck_units','service_truck_sims','techcheck_transfers'])
  assert.ok(sql.includes(source), source+' is not checked');
 for(const label of ["'truck unit'","'SIM'","'unsigned handoff'"])
  assert.ok(sql.includes(label), label+' is missing');
});

test('a tech counts as gone when inactive OR archived', () => {
 // Nick was archived but his row could equally have been left active=false.
 const clauses=sql.match(/p\.active is not true or p\.archived_at is not null/g)||[];
 assert.equal(clauses.length,3,'every branch must test both');
});

test('an accepted or finished handoff is not reported as outstanding', () => {
 assert.match(sql,/t\.state not in \('accepted','cancelled','returned_review','returned_repair'\)/);
});

test('test accounts are left out, as the other checks do', () => {
 assert.equal((sql.match(/not ilike 'test %'/g)||[]).length,2);
});

test('the edit is anchored and refuses to apply twice or blind', () => {
 assert.match(sql,/if position\('gone_tech_equipment' in gp_def\) > 0 then/);
 assert.match(sql,/Gaps anchor not found exactly once\. Not changed\./);
 assert.match(sql,/techcheck_gone_tech_backup_v1/);
});

test('the rollback is recorded before the change is made', () => {
 const backup=sql.indexOf('insert into app_private.techcheck_gone_tech_backup_v1');
 const change=sql.indexOf('execute replace(gp_def');
 assert.ok(backup>-1&&change>-1&&backup<change,'the old definition must be saved first');
});

test('the host passes it through and caps it like the other lists', () => {
 assert.match(host,/gone:rows\(data\.gone_tech_equipment, 100\)/);
 assert.match(host,/filter\(row => row\.item\)/);
});

test('it counts toward the Manager total, so it cannot read All clear', () => {
 assert.match(board,/const gone=g\.gone\|\|\[\];/);
 assert.match(board,/\+gone\.length;/);
});

test('it is shown first, and says nobody is coming back for it', () => {
 const goneAt=board.indexOf('Still logged to a tech who has left');
 const noHandoffAt=board.indexOf('On a truck with no handoff');
 assert.ok(goneAt>-1&&goneAt<noHandoffAt,'it must come before the other sections');
 assert.match(board,/nobody is coming back to sign for this/);
});
