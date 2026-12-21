import test from 'node:test';
import assert from 'node:assert/strict';
import {holidayWindowDue as due, outstandingWithdrawals} from './holiday-window-timing.ts';
const minute = 60000;
const start = Date.parse('2026-12-21T15:00:00Z'), end = start + 30*minute;
test('30-minute shop holiday: before, apply, and restore never overlap', () => {
  for (let t = start-45*minute; t <= end+30*minute; t+=minute) {
    assert.equal(due('apply',t,start,end),t>=start&&t<end);
    assert.equal(due('restore',t,start,end),t>=end);
    assert.ok(!(due('apply',t,start,end)&&due('restore',t,start,end)));
  }
  assert.equal(due('apply',end-1,start,end),true);
  assert.equal(due('restore',end-1,start,end),false);
  assert.equal(due('apply',end,start,end),false);
  assert.equal(due('restore',end,start,end),true);
});
test('a withdrawn holiday restores an outstanding apply but cannot reapply',()=>{
  assert.equal(due('apply',start+minute,start,end,true),false);
  assert.equal(due('restore',start+minute,start,end,true),true);
});
test('Christmas custom restore cannot overwrite New Year settings',()=>{
  const next=Date.parse('2026-12-31T23:30:00Z');
  assert.equal(due('restore',end,start,end,false,next),true);
  assert.equal(due('restore',next-1,start,end,false,next),true);
  assert.equal(due('restore',next,start,end,false,next),false);
  assert.equal(due('restore',next+minute,start,end,false,next),false);
  assert.equal(due('apply',start,start,next,false,next),true);
  assert.equal(due('restore',next,start,next,false,next),false);
});
test('invalid dates and zero/reversed windows cannot write',()=>{
  for (const [a,b] of [[NaN,end],[start,NaN],[end,start],[start,start]]) {
    assert.equal(due('apply',start,a,b),false);
    assert.equal(due('restore',end,a,b,true),false);
  }
});

test('a scoped shop restore cannot add unrelated customer units',()=>{
  const outstanding=[{unit_key:'SOLARSPOTTER 058'}, {unit_key:'OTHER UNIT'}, {unit_key:'OTHER UNIT'}];
  assert.deepEqual(outstandingWithdrawals([],outstanding,['SOLARSPOTTER 058']),['SOLARSPOTTER 058']);
  assert.deepEqual(outstandingWithdrawals(['SOLARSPOTTER 058'],outstanding,['SOLARSPOTTER 058']),[]);
  assert.deepEqual(outstandingWithdrawals([],outstanding,[]),[]);
  assert.deepEqual(outstandingWithdrawals(['SOLARSPOTTER 058'],outstanding,null),['OTHER UNIT']);
});
