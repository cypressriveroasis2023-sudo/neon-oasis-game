import test from 'node:test';
import assert from 'node:assert/strict';
import {customerCopy} from '../src/investigations/Report.tsx';

const base={
  id:'sample',site:'Warehouse',title:'Private title',email:'Private email',status:'ready',
  timeline:[{text:'Private action'}],gaps:['Private error'],
  report:{customer:'Two sightings.',coverage:'Yard only.',response:'Dispatcher pickup unconfirmed.',findings:'The vehicle identity is unresolved.',
    summary:'Private summary',confirmed:'Private notes',possible:'Private guess',monitoring:'Private response',questions:'Private request'},
};
const evidence=(id,clock,parts={})=>({
  id,camera:'SS007_1',caption:'Key view · A pickup faces left.',clock,seconds:5,
  at:'2026-12-13T06:55:45Z',
  still:'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/cos-investigations/sample/'+id+'.jpg?token=fixture',
  ...parts,
});
const before='2026-12-13T05:10:34Z',after='2026-12-13T06:56:07Z';

test('customer copy uses verified camera times, grouping and key views only',()=>{
  const early=evidence('early',before,{event:'one'});
  const out=customerCopy({...base,evidence:[
    evidence('late',after,{event:'two'}),
    evidence('still',before,{camera:'SS007_2',event:'one',caption:'Side angle',key:true}),
    early,
    {...early,still:early.still+'-renewed'},
    evidence('distractor',before,{caption:'Reflection only',key:false}),
  ]});
  assert.equal(out.images.length,3);
  assert.match(out.images[0].label,/Event 1 · View 1/);
  assert.match(out.images[1].label,/Event 1 · View 2/);
  assert.match(out.images[0].at,/11:10:34 PM CST/);
  assert.match(out.images[2].at,/12:56:07 AM CST/);
  assert.equal(out.images[0].estimated,false);
  assert.equal(out.response,base.report.response);
  assert.equal(out.findings,base.report.findings);
  assert.doesNotMatch(JSON.stringify(out),/Private|Key view|Reflection/);
});
test('customer copy fails closed on internal copy, unsafe links and unauthorized photos',()=>{
  for (const value of ['GPT summary','Watchful','becklar','https://example.org','name@example.org','123-555-0181','token=private','10.1.2.3']) {
    for (const field of ['response','findings','customer','coverage']) {
      assert.equal(customerCopy({...base,report:{...base.report,[field]:value}}),undefined);
    }
    assert.equal(customerCopy({...base,evidence:[evidence('x',before,{headline:value})]}).images.length,0);
  }
  const wrongCase=evidence('other',after);
  wrongCase.still=wrongCase.still.replace('/sample/','/other/');
  const result=customerCopy({...base,evidence:[wrongCase]});
  assert.equal(result.images.length,0);
  assert.equal(result.missing,true);
});
test('older single observations have explicit estimated timing and no invented milestones',()=>{
  const out=customerCopy({...base,report:{...base.report,response:undefined},
    evidence:[evidence('early',undefined,{caption:'A pickup faces left.',stillAt:before})]});
  assert.equal(out.images.length,1);
  assert.equal(out.images[0].estimated,true);
  assert.match(out.images[0].at,/11:10:34 PM CST/);
  assert.equal(out.response,'');
});
