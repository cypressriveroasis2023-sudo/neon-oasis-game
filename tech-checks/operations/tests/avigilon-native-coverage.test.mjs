
import ts from 'typescript';
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
test('Avigilon capture state guard, per-unit workload, exact saved JPEG coverage and alert words',async()=>{
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const src=read('../../supabase/functions/cos-camera-wall/avigilonWork.ts'),av=read('../../supabase/functions/cos-camera-wall/avigilon.ts'),index=read('../../supabase/functions/cos-camera-wall/index.ts'),cli=read('../src/cameraWall.ts'),bd=read('../src/cosBoard/boardDown.ts');
for(const [name,source] of Object.entries({src,av,index,cli,bd})){
 const res=ts.transpileModule(source,{fileName:name+'.ts',reportDiagnostics:true,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}});
 assert.equal((res.diagnostics||[]).filter(d=>d.category===ts.DiagnosticCategory.Error).length,0,name+' syntax');
}
const load=(source,req)=>{const o={exports:{}};const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;new Function('exports','require','module',js)(o.exports,req,o);return o.exports;};
const work=load(src,()=>{throw Error('Unexpected dependency')});
const backend=load(av,name=>name.includes('avigilonWork')?work:{crypto:globalThis.crypto});
globalThis.Deno={env:{get:k=>k.endsWith('username')?'testuser':k.endsWith('password')?'testpw':undefined}};
let fCalls=0,inflight=0,max=0,lastWritten=null,now=Date.now();
globalThis.fetch=async url=>{fCalls++;inflight++;max=Math.max(max,inflight); await new Promise(r=>setTimeout(r,1)); inflight--;
 if(url.includes(':1400')){const x=new Uint8Array(700);x[0]=255;x[1]=216;return new Response(x,{status:200});}
 if(url.includes(':1500'))throw Error('Connection refused');
 if(url.includes(':1600'))return new Response('busy',{status:503});
 return new Response('not a camera',{status:404});
};
const candidate={id:10,unit_key:'SNIPER 010',public_ip:'192.0.2.10'};
const mk=(badRead=false,badWrite=false)=>({
 rpc:async()=>({data:[candidate]}),from:()=>({select:()=>({in:()=>({data:[{id:10,unit_key:candidate.unit_key,mhelp_product_id:'1110',public_ip_mapped_at:new Date(now-60000).toISOString()}]}),eq:()=>({maybeSingle:()=>({data:{...candidate,device_model:'Sniper'}})})})}),
 storage:{from:()=>({
 download:async()=>badRead?{error:'bad read'}:{data:new Blob([JSON.stringify(lastWritten||{})])},
 upload:async(path,blob)=>{if(path.endsWith('.json')){if(badWrite)return {error:'bad write'};lastWritten=JSON.parse(await blob.text());}return {};},
 list:async()=>({data:[{name:'10-1400.jpg',updated_at:new Date(now).toISOString()}]}),
 createSignedUrl:async()=>({data:{signedUrl:'fake'}})
 })}
});
const fail=await backend.avigilonRun(mk(true));assert.equal(fail.ok,false);assert.equal(fCalls,0);
let r=await backend.avigilonRun(mk());assert.equal(r.ok,true);assert.equal(r.attempted,6);assert.equal(r.taken,1);assert.equal(r.candidateOutcomes['closed'],1);assert.equal(r.candidateOutcomes['temporary response'],1);assert.equal(r.candidateOutcomes['unsupported response'],3);assert.equal(max,1);
assert.ok(lastWritten['10-1600'].until>Date.now());
r=await backend.avigilonRun(mk(false,true));assert.equal(r.ok,false);assert.equal(r.stateSaved,false);
const cov=await backend.avigilonCoverage(mk());assert.equal(cov.units.length,1);assert.equal(cov.units[0].productId,'1110');assert.equal(cov.candidatePortsOnly,true);assert.equal(cov.units[0].candidates.length,6);assert.equal(cov.units[0].candidates.find(x=>x.port===1500).status,'closed');assert.equal(cov.units[0].candidates.find(x=>x.port===1600).status,'temporary response');
const c=work.savedStillCoverage([{id:10,unit_key:'A'},{id:11,unit_key:'B'}],{'11-1400':{skip:'not a camera',at:now}},[{device:10,port:1400,at:new Date(now-3600001).toISOString()}],now);
assert.equal(c.unitsWithoutAnySavedStill,1);assert.equal(c.unitsWithRecentSavedStill,0);assert.equal(c.units[1].candidates[0].status,'unsupported response');
const board=load(bd,()=>{throw Error('Unexpected dependency')});
const base={checkedAt:new Date(now).toISOString(),units:[{productId:'1110',device:10,unit:'A',candidates:c.units[1].candidates}]};
assert.match(board.avigilonEvidence('1110',base,now).detail,/No direct JPEG saved for current binding.*unsupported response.*live views and playback unverified/);
assert.equal(board.avigilonEvidence('wrong-product',base,now),null);
assert.equal(board.avigilonEvidence('1110',base,now+36*60*1000),null);
console.log('PASS: syntax, no network requests if state read unavailable, failed state write, sequential per-unit work, candidate outcomes, exact product coverage, stale and absent JPEG distinct');

});
