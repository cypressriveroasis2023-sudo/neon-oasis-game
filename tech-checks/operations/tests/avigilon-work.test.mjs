import test from 'node:test';
import assert from 'node:assert/strict';
import work from '../../supabase/functions/cos-camera-wall/avigilonWork.ts';
const {AV_PORTS,planAvigilonSnapshotWork}=work;
const now=1000000, units=[{id:337},{id:302},{id:227}];
test('bounded snapshot rotation starts with unattempted units instead of starving the tail',()=>{
 const state=Object.fromEntries(AV_PORTS.map(p=>['227-'+p,{at:now-5000}]));
 assert.deepEqual(planAvigilonSnapshotWork(units,state,now).map(w=>w.unit.id),[302,337,227]);
 for(const p of AV_PORTS) state['302-'+p]={at:now};
 assert.deepEqual(planAvigilonSnapshotWork(units,state,now).map(w=>w.unit.id),[337,227,302]);
});
test('a failed or refused login is not retried before cooldown, and old ports go first',()=>{
 const state={'337-1400':{skip:'refused the login',until:now+10000,at:10},'337-1500':{at:now-50},'337-1600':{at:now-500}};
 const [next]=planAvigilonSnapshotWork([{id:337},{id:337}],state,now);
 assert.deepEqual(next.ports,[1700,1800,1900,1600,1500]);
 assert.equal(planAvigilonSnapshotWork([{id:337}],state,now+10001)[0].ports.includes(1400),true);
 const all=Object.fromEntries(AV_PORTS.map(p=>['337-'+p,{skip:'closed',until:now+1,at:0}]));
 assert.deepEqual(planAvigilonSnapshotWork([{id:337}],all,now),[]);
});
