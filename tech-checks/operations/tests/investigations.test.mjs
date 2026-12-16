import test from 'node:test';
import assert from 'node:assert/strict';
import {readCases,mediaLink,monitoringLink,CaseError} from '../src/investigations/client.ts';
import {customerCopy} from '../src/investigations/Report.tsx';

const iso='2026-12-14T01:00:00Z';
const item={id:'case1',status:'ready',revision:7,title:'Private title',stage:'Ready',progress:100,
  created_at:iso,updated_at:iso,site:'Test yard',begin:1797210000,end:1797213600,email:'Private inquiry',
  report:{summary:'Private summary',monitoring:'Private dispatch note',customer:'A vehicle entered.',coverage:'Selected footage only.'}};
const answer=(data,status=200)=>async()=>new Response(JSON.stringify(data),{status});
const signed='https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/cos-investigations/case1/recording.mp4?token=fixture';
test('investigations require the signed-in parent and never turn errors into empty reports',async()=>{
  let sent=false;
  await assert.rejects(readCases({action:'list'},async()=>{sent=true;},null),e=>e instanceof CaseError && e.status===401);
  assert.equal(sent,false);
  await assert.rejects(readCases({action:'list'},answer({error:'Owner only'},403),'session'),e=>e.status===403);
  for(const c of [{...item,status:'fake'}, {...item,progress:104},{...item,revision:-1},{...item,report:{}},{...item,gaps:[false]}]){
    await assert.rejects(readCases({action:'list'},answer({cases:[c]}),'session'),/incomplete/);
  }
});
test('approval is bound to the selected case and a newer, approved revision',async()=>{
  const action={action:'approve',id:item.id,revision:7};
  for(const c of [item,{...item,status:'approved'},{...item,status:'approved',revision:8,id:'other'}]){
    await assert.rejects(readCases(action,answer({item:c}),'session'),/incomplete/);
  }
  const result=await readCases(action,async(url,request)=>{
    assert.equal(new URL(url).pathname,'/functions/v1/cos-investigations');
    assert.equal(request.headers.Authorization,'Bearer session');
    assert.equal(request.cache,'no-store');
    assert.deepEqual(JSON.parse(request.body),action);
    return answer({item:{...item,status:'approved',revision:8}})();
  },'session');
  assert.equal(result.status,'approved');
});
test('only same-case, signed COS evidence and allowed monitoring links can open',()=>{
  assert.equal(mediaLink(signed,'case1'),signed);
  for(const x of ['javascript:alert(0)',signed.split('?')[0],signed.replace('case1','case2'),signed.replace('supabase.co','supabase.co.invalid')])
    assert.equal(mediaLink(x,'case1'),undefined);
  for(const x of ['javascript:alert(0)','https://v2.watchful.co.nz@other.test/customer/','https://v2.watchful.co.nz/customer/../admin'])
    assert.equal(monitoringLink(x),undefined);
  assert.equal(monitoringLink('https://v2.watchful.co.nz/customer/1'),'https://v2.watchful.co.nz/customer/1');
});
test('customer copy excludes email, monitoring details, vendor mentions and unreviewed frames',()=>{
  const frame={id:'2',camera:'Camera 1',at:iso,still:signed,caption:'Truck in view'};
  const publicView=customerCopy({...item,evidence:[frame,{...frame,caption:'Watchful alert'},{...frame,caption:''}]});
  assert.equal(publicView.approved,false);
  assert.equal(publicView.images.length,1);
  assert.equal(publicView.text,item.report.customer);
  assert.doesNotMatch(JSON.stringify(publicView),/Private|Watchful/);
  assert.equal(customerCopy({...item,report:{...item.report,customer:'Becklar note'}}),undefined);
});
