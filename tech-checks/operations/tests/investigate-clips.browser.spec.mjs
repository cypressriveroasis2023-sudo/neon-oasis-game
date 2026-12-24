import {test,expect} from '@playwright/test';
import {mountFleet,fresh} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';

/* James, 19 Dec 2026 ("A"): clips first while Vision is still working, and save or share the
   case report and video from the phone. */

const cameraStatus={contract:'COS_STAR_UNIT_STATUS_V1',units:[],counts:countUnits([]),feed:{provider:'star4live',syncedAt:fresh,status:'ok',enabled:true,fresh:true,ageMs:1000},handEditsRead:true,otherSourcesRead:true,canEdit:true,refreshedAt:fresh,source:'Star4Live'};
const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST,OPTIONS'};
const id='aaaaaaaa-1111-4111-8111-111111111111';
const media='https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/cos-investigations/'+id+'/';
const pdf=Buffer.from('%PDF-1.4\n% test report\n%%EOF\n');
const run=(host,fn,arg)=>host.evaluate((el,[code,arg])=>(0,eval)('('+code+')')(el.cosBoardRoot,arg),[fn.toString(),arg]);
const text=(host,sel)=>run(host,(r,sel)=>r.querySelector(sel)?.textContent||'',sel);
const press=(host,scope,label)=>run(host,(r,[scope,label])=>{
  const b=Array.from(r.querySelectorAll(scope+' button')).find(x=>x.textContent.trim().startsWith(label));
  if(!b||b.disabled) throw Error('Unavailable button '+label);
  b.click();
},[scope,label]);
const shot=async(page,name)=>{ if(process.env.SHOT_DIR) await page.screenshot({path:process.env.SHOT_DIR+'/'+name+'.png'}); };

const clip=(n,cam,min)=>({id:'e'+n,camera:'SOLARSPOTTER 053 · SS053_'+cam,at:'2026-12-14T11:'+String(min).padStart(2,'0')+':00Z',
  seconds:30,caption:'Saved recording',url:media+'clip'+n+'.mp4?token=t',still:media+'still'+n+'.jpg?token=t'});
const running={id,title:'Inteplast Warehouse · Equipment leaves',site:'Inteplast Warehouse',revision:358,status:'running',
  stage:'Waiting for Vision to review the evidence',progress:80,created_at:fresh,updated_at:fresh,begin:Date.parse('2026-12-14T11:05:00Z')/1000,end:Date.parse('2026-12-14T15:40:00Z')/1000,
  evidence:[clip(1,1,5),clip(2,1,25),clip(3,2,10),...Array.from({length:8},(_,i)=>clip(10+i,1,30+i))]};
const ready={...running,revision:439,status:'ready',stage:'Vision review ready',progress:100,
  report:{summary:'Equipment left at 5:12 AM.',customer:'x',monitoring:'m',coverage:'c'},
  evidence:running.evidence.map((e,i)=>i===0?{...e,key:true,caption:'Key view · A truck backs up.'}:e),
  files:{pdf:media+'report.pdf?token=t',video:media+'case.mp4?token=t'}};

async function mount(page,item){
  const {app}=await mountFleet(page,false,{cameraStatus});
  const host=app.locator('.cos-board-host');
  await page.route(media+'**',route=>{
    const url=route.request().url();
    if(url.includes('.pdf')) return route.fulfill({headers:{...headers,'content-length':String(pdf.length)},contentType:'application/pdf',body:pdf});
    return route.fulfill({headers,status:404,body:''});
  });
  await page.route(/\/functions\/v1\/cos-investigations(\?|$)/,route=>{
    if(route.request().method()==='OPTIONS') return route.fulfill({status:204,headers});
    const body=route.request().postDataJSON();
    if(body.action==='list') return route.fulfill({headers,json:{cases:[item]}});
    return route.fulfill({headers,json:{item}});
  });
  await run(host,r=>r.ownerDocument.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(()=>run(host,r=>!r.getElementById('tabInvestigations').hidden)).toBe(true);
  await run(host,r=>r.getElementById('tabInvestigations').click());
  await expect.poll(()=>run(host,r=>r.querySelectorAll('#viewInvestigations .iv-case').length)).toBe(1);
  await run(host,r=>r.querySelector('#viewInvestigations .iv-case').click());
  return host;
}

test('a running case shows its saved footage by camera, first camera open',async({page},info)=>{
  const host=await mount(page,running);
  await expect.poll(()=>text(host,'#viewInvestigations .iv-sofar')).toContain('Footage so far');
  expect(await text(host,'#viewInvestigations .iv-sofar')).toContain('11 clips from 2 cameras');
  expect(await text(host,'#viewInvestigations .iv-heading')).toContain('All footage is saved');
  expect(await text(host,'#viewInvestigations .iv-heading')).toContain('Watch footage so far');
  const rolls=await run(host,r=>[...r.querySelectorAll('#viewInvestigations .iv-roll')].map(d=>({open:d.open,n:d.querySelectorAll('.iv-evidence').length,t:d.querySelector('summary').textContent})));
  expect(rolls.length).toBe(2);
  expect(rolls[0]).toMatchObject({open:true,n:6});
  expect(rolls[0].t).toContain('SOLARSPOTTER 053 / Cam 1');
  expect(rolls[1]).toMatchObject({open:false,n:0});
  await press(host,'#viewInvestigations .iv-roll','Show 4 more');
  await expect.poll(()=>run(host,r=>r.querySelector('#viewInvestigations .iv-roll').querySelectorAll('.iv-evidence').length)).toBe(10);
  // nothing is downloaded until a clip is played or saved
  expect(await run(host,r=>[...r.querySelectorAll('#viewInvestigations video')].every(v=>v.preload==='none'))).toBe(true);
  await run(host,r=>r.querySelector('#viewInvestigations .iv-sofar').scrollIntoView());
  await shot(page,'sofar-'+info.project.name);
  expect(await run(host,r=>{const el=r.getElementById('viewInvestigations');return el.scrollWidth-el.clientWidth;})).toBeLessThanOrEqual(1);
});

test('a finished case keeps key evidence and saves the report to the device',async({page},info)=>{
  const host=await mount(page,ready);
  await expect.poll(()=>text(host,'#viewInvestigations .iv-files')).toContain('report');
  expect(await run(host,r=>!!r.querySelector('#viewInvestigations .iv-sofar'))).toBe(false);
  await run(host,r=>r.querySelector('#viewInvestigations .iv-heading').scrollIntoView());
  await shot(page,'files-'+info.project.name);
  test.skip(info.project.name==='mobile-390','phone save is covered by the touch test below');
  const [download]=await Promise.all([page.waitForEvent('download'),press(host,'#viewInvestigations .iv-files','Download report')]);
  expect(download.suggestedFilename()).toBe('Inteplast Warehouse Dec 14 2026 report.pdf');
  await expect.poll(()=>text(host,'#viewInvestigations .iv-files')).toContain('Saved to Downloads');
});

test.describe('on a touch phone',()=>{
  test.use({hasTouch:true,isMobile:true});
  test('the report is fetched on one tap and shared on the next',async({page},info)=>{
    test.skip(info.project.name!=='mobile-390');
    const host=await mount(page,ready);
    await expect.poll(()=>text(host,'#viewInvestigations .iv-files')).toContain('Save report');
    await run(host,r=>{
      const nav=r.ownerDocument.defaultView.navigator;
      nav.__shared=[];
      nav.canShare=()=>true;
      nav.share=async d=>{nav.__shared.push(d.files.map(f=>[f.name,f.type,f.size]));};
    });
    await press(host,'#viewInvestigations .iv-files','Save report');
    await expect.poll(()=>text(host,'#viewInvestigations .iv-files')).toContain('Share or save report');
    expect(await run(host,r=>r.ownerDocument.defaultView.navigator.__shared.length)).toBe(0);
    await press(host,'#viewInvestigations .iv-files','Share or save report');
    await expect.poll(()=>run(host,r=>r.ownerDocument.defaultView.navigator.__shared.length)).toBe(1);
    const shared=await run(host,r=>r.ownerDocument.defaultView.navigator.__shared[0][0]);
    expect(shared).toEqual(['Inteplast Warehouse Dec 14 2026 report.pdf','application/pdf',29]);
    await expect.poll(()=>text(host,'#viewInvestigations .iv-files')).toContain('Shared');
    await shot(page,'share-ready-'+info.project.name);
  });
});

test('an expired link says what to do and offers to open it instead',async({page},info)=>{
  test.skip(info.project.name!=='desktop-1440');
  const host=await mount(page,{...ready,files:{video:media+'case.mp4?token=t'}});
  await press(host,'#viewInvestigations .iv-files','Download video');
  await expect.poll(()=>text(host,'#viewInvestigations .iv-files')).toContain('Could not get the file');
  expect(await text(host,'#viewInvestigations .iv-files')).toContain('Open instead');
});

test('a Blazer-sized finished case has a compact timeline and bounded private originals',async({page},info)=>{
  const chosen=Array.from({length:9},(_,i)=>({...clip(i+100,1,i+1),key:true,posterOnly:i!==0,
    caption:'Key view · Event '+(i+1),clock:'2026-12-14T11:0'+(i+1)+':00Z'}));
  const archive=Array.from({length:57},(_,i)=>({...clip(i+200,1+i%3,i),key:false}));
  const host=await mount(page,{...ready,evidence:[...archive,...chosen]});
  await expect.poll(()=>text(host,'.iv-compiled')).toContain('Watch compiled report');
  expect(await run(host,r=>r.querySelector('.iv-compiled').compareDocumentPosition(r.querySelector('.iv-timeline-layout'))&4)).toBe(4);
  expect(await run(host,r=>r.querySelectorAll('.iv-event-choice').length)).toBe(9);
  expect(await text(host,'.iv-event-list')).toContain('Still only · video unverified');
  expect(await text(host,'.iv-event-list')).toContain('Playable clip');
  expect(await run(host,r=>r.querySelectorAll('.iv-evidence').length)).toBe(1);
  await run(host,r=>r.querySelectorAll('.iv-event-choice')[1].click());
  await expect.poll(()=>run(host,r=>r.querySelectorAll('.iv-media video').length)).toBe(0);
  expect(await text(host,'.iv-timeline-layout')).toContain('Inspect source file (private)');
  // Phone: every event is in the page, and the chosen one opens right under its own row.
  const place=()=>run(host,r=>{const b=r.querySelectorAll('.iv-event-choice'),o=r.querySelector('.iv-event-open').getBoundingClientRect(),l=r.querySelector('.iv-event-list');
    const s=r.querySelector('.iv-event-choice.selected').getBoundingClientRect(),n=b[2].getBoundingClientRect();
    return {gap:o.top-s.bottom,beside:o.left>=s.right,before:o.bottom<=n.top,top:s.top,boxed:l.scrollHeight>l.clientHeight+1};});
  if(info.project.name==='mobile-390'){
    const at=await place();
    expect(at).toMatchObject({beside:false,before:true,boxed:false});
    expect(at.gap).toBeGreaterThanOrEqual(0); expect(at.gap).toBeLessThan(20);
    expect(at.top).toBeGreaterThanOrEqual(0); expect(at.top).toBeLessThan(400);
  } else expect((await place()).beside).toBe(true);
  await run(host,r=>r.querySelector('.iv-originals summary').click());
  await expect.poll(()=>run(host,r=>r.querySelectorAll('.iv-originals .iv-evidence').length)).toBe(6);
  expect(await text(host,'.iv-originals')).toContain('1–6 of 57 items');
  // A clip shows its still before it plays, never a black box; a phone does not repeat that picture below it.
  expect(await run(host,r=>[...r.querySelectorAll('.iv-originals video')].every(v=>/still\d+\.jpg/.test(v.poster)&&v.preload==='none'))).toBe(true);
  expect(await run(host,r=>[...r.querySelectorAll('.iv-originals .iv-has-both .iv-pic-open')].filter(b=>b.getClientRects().length).length)).toBe(info.project.name==='mobile-390'?0:6);
  await press(host,'.iv-originals','Next');
  await expect.poll(()=>text(host,'.iv-originals')).toContain('7–12 of 57 items');
  await run(host,r=>{const s=r.querySelector('.iv-archive-filter select');s.selectedIndex=1;s.dispatchEvent(new Event('change',{bubbles:true}));});
  await expect.poll(()=>text(host,'.iv-originals')).toContain('1–6 of 19 items');
  expect(await run(host,r=>{const el=r.getElementById('viewInvestigations');return el.scrollWidth-el.clientWidth;})).toBeLessThanOrEqual(1);
  await run(host,r=>r.querySelector('.iv-originals summary').click());
  await expect.poll(()=>run(host,r=>r.querySelectorAll('.iv-originals .iv-evidence').length)).toBe(0);
});

test('owner reviews the private Camera Desk attachment without changing the report',async({page})=>{
  const host=await mount(page,ready);
  const attachment=media+'desk-attachments/fixture.mp4?token=t';
  await page.route(/\/functions\/v1\/cos-camera-desk(\?|$)/,route=>{
    if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
    expect(route.request().postDataJSON()).toEqual({action:'case-attachments',id});
    return route.fulfill({headers,json:{attachments:[{cameraId:415,camera:'Fixture Cam 1',begin:running.begin,seconds:30,sha:'a'.repeat(64),url:attachment}]}});
  });
  await press(host,'#viewInvestigations','View attachments');
  await expect.poll(()=>run(host,r=>r.getElementById('viewInvestigations').textContent)).toContain('Fixture Cam 1');
  await press(host,'#viewInvestigations','Play attachment');
  expect(await run(host,r=>[...r.querySelectorAll('#viewInvestigations video')].some(v=>v.src.includes('desk-attachments/fixture.mp4')))).toBe(true);
  expect(await text(host,'#viewInvestigations .iv-files')).toContain('report');
});
