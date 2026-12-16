import {createServer} from 'vite';
import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
const out=resolve(process.env.COS_PREVIEW_OUTPUT||'test-results/service-followup');await mkdir(out,{recursive:true});
const server=await createServer({server:{host:'127.0.0.1',port:4177,strictPort:true},configFile:false,root:process.cwd(),logLevel:'error'});await server.listen();console.log('server ready');
const browser=await chromium.launch({executablePath:process.env.COS_CHROMIUM||undefined,args:['--no-sandbox','--disable-dev-shm-usage']});console.log('browser ready');
try{
for(const [name,width,height] of [['mobile',390,844],['desktop',1280,900]]){
 const page=await browser.newPage({viewport:{width,height}});page.on('pageerror',e=>console.log('ERROR',e.message));
 await page.goto('http://127.0.0.1:4177/tests/fixtures/service-followup-preview.html');await page.waitForFunction(()=>window.board?.root.querySelector('#list .row .sf-update:not([disabled])'),{timeout:20000});
 const run=(fn,arg)=>page.evaluate(([code,arg])=>(0,eval)('('+code+')')(window.board.root,arg),[fn.toString(),arg]);
 await run(root=>root.querySelector('#list .row .sf-update').click());
 await page.waitForFunction(()=>window.board.root.querySelector('.sf-dialog form'));
 await run(root=>{const d=root.querySelector('.sf-dialog'),s=d.querySelector('[aria-label="Follow-up status"]');s.value='Scheduled';s.dispatchEvent(new Event('change'));d.querySelector('input[placeholder="Who handles the next step?"]').value='Victor (preview)';d.querySelector('textarea').value='Contact customer to confirm site access.';d.querySelector('input[placeholder="Existing mHelp ticket number"]').value='55201-DEMO';d.querySelector('input[type="datetime-local"]').value='2026-12-17T10:00';});
 await page.screenshot({path:resolve(out,'followup-editor-'+name+'.png')});
 await run(root=>root.querySelector('.sf-dialog form button[type=submit]').click());
 await page.waitForFunction(()=>window.board.root.querySelector('#list .row .sf-status')?.textContent==='Scheduled');
 assert.equal(await run(root=>root.querySelector('#list .row .pill').textContent.toLowerCase()),'down');
 await page.reload();await page.waitForFunction(()=>window.board?.root.querySelector('#list .row .sf-status')?.textContent==='Scheduled');
 assert.match(await run(root=>root.querySelector('#list .row').textContent),/Victor \(preview\)/);
 await run(root=>root.querySelector('#list .row').scrollIntoView({block:'center'}));
 await page.waitForFunction(()=>window.board.root.querySelector('#list .row .unit-thumb img')?.naturalWidth>0);
 await page.screenshot({path:resolve(out,'followup-card-'+name+'.png')});
 await run(root=>root.querySelector('#list .row .sf-pic-button').click());
 await page.waitForFunction(()=>window.board.root.querySelector('dialog[aria-label="Last saved snapshot"]')?.open);
 await run(root=>root.querySelector('dialog[aria-label="Last saved snapshot"]').close());
 await page.evaluate(()=>{
   const data=structuredClone(window.previewData), rows=JSON.parse(localStorage.getItem('demo-followup'));
   rows[0].closed_at=new Date().toISOString();rows[0].close_reason='Moved out of field · Shop (mHelp verified)';localStorage.setItem('demo-followup',JSON.stringify(rows));
   data.mhelp={meta:{at:Math.floor(Date.now()/1000),total:2,field:1,shop:1,stands:0,standsField:0},recs:[{id:'8001',label:'SPOTTER 023',cat:'Spotter',flag:'',place:'shop',cust:'',addr:'',lat:0,lng:0,pk:''},{id:'8002',label:'SPOTTER 196',cat:'Spotter',flag:'',place:'field',cust:'Preview Construction',addr:'',lat:0,lng:0,pk:''}],fieldSupport:[]};
   window.board.update(data);
 });
 assert.equal(await run(root=>[...root.querySelectorAll('#list .row')].some(r=>r.textContent.includes('Spotter 023'))),false);
 assert.equal(await run(root=>root.querySelector('#list .row .pill').textContent.toLowerCase()),'down');
 console.log(name+' card, editor, saved refresh, down state, snapshot enlargement, exact mHelp Shop removal passed');await page.close();
}
}finally{await browser.close();await server.close();}
