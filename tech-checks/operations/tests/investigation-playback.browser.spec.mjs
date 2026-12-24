import {test,expect} from '@playwright/test';
import {mountFleet,fresh} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';

// A seven-second synthetic 16x16 black test pattern with a white box at 2 s.
// VP8 lets the browser exercise real media clocks without private camera footage.
const clip=Buffer.from('GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAWnEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHGTbuMU6uEElTDZ1OsggETTbuMU6uEHFO7a1OsggVa7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmoCrXsYMPQkBNgIRMYXZmV0GETGF2ZkSJiEC7WAAAAAAAFlSua8iuAQAAAAAAAD/XgQFzxYgAAAAAAAAAAZyBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhA7msoDgkLCBELqBEJqBAlWwhFW5gQESVMNn0HNzzWPAi2PFiAAAAAAAAAABZ8iYRaOHRU5DT0RFUkSHi0xhdmMgbGlidnB4Z8ihRaOIRFVSQVRJT05Eh5MwMDowMDowNy4wMDAwMDAwMDAAH0O2dULS54EAo6OBAACAEAIAnQEqEAAQAABHCIWFiIWEiAICAAwNYAD+/6tQgKOVgQD6ALEBAAYQxAAYABhYL/QACAAAo5WBAfQAsQEABhDEABgAGFgv9AAIAACjlYEC7gCxAQAGEMQAGAAYWC/0AAgAAKOVgQPoALEBAAYQxAAYABhYL/QACAAAo5WBBOIAsQEABhDEABgAGFgv9AAIAACjlYEF3ACxAQAGEMQAGAAYWC/0AAgAAKOVgQbWALEBAAYQEBRgAGFgv9AAIAAAo0CDgQfQgBAEAJ0BKhAAEAAARwiFhYiFhIgCAgAOsS/l/5R/yXiAfbDKOvzoj0mAAP7//sYP+R/gP9Syn/Kv/+lHO+5zCTflAP/Qb/zT//GrbHv/f/+6ZccP7zvBkaH/8guX+WP/xOH+af+WvZ3IvQxvnGebAbEbJw4SF7+d0atz/+RnAACjlYEIygCxAQAGEMQAGAAYWC/0AAgAAKOVgQnEALEBAAYQxAAYABhYL/QACAAAo5WBCr4AsQEABhDEABgAGFgv9AAIAACjlYELuACxAQAGEMQAGAAYWC/0AAgAAKOVgQyyALEBAAYQxAAYABhYL/QACAAAo5WBDawAsQEABhDEABgAGFgv9AAIAACjlYEOpgCxAQAGEBAUYABhYL/QAJAAAKNAg4EPoIAQBACdASoQABAAAEcIhYWIhYSIAgIADrEv5f+Uf8l4gH2wyjr86I9JgAD+//7GD/kf4D/Usp/yr//pRzvucwk35QD/0G/80//xq2x7/3//umXHD+87wZGh//ILl/lj/8Th/mn/lr2dyL0Mb5xnmwGxGycOEhe/ndGrc//kZwAAo5WBEJoAsQEABhDEABgAGFgv9AAIAACjlYERlACxAQAGEMQAGAAYWC/0AAgAAKOVgRKOALEBAAYQxAAYABhYL/QACAAAo5WBE4gAsQEABhDEABgAGFgv9AAIAAAfQ7Z1QRTnghSCo5WBAAAAsQEABhDEABgAGFgv9AAIAACjlYEA+gCxAQAGEMQAGAAYWC/0AAgAAKOVgQH0ALEBAAYQEBRgAGFgv9AAkAAAo0CDgQLugBAEAJ0BKhAAEAAARwiFhYiFhIgCAgAOsS/l/5R/yXiAfbDKOvzoj0mAAP7//sYP+R/gP9Syn/Kv/+lHO+5zCTflAP/Qb/zT//GrbHv/f/+6ZccP7zvBkaH/8guX+WP/xOH+af+WvZ3IvQxvnGebAbEbJw4SF7+d0atz/+RnAACjlYED6ACxAQAGEMQAGAAYWC/0AAgAAKOVgQTiALEBAAYQxAAYABhYL/QACAAAo5WBBdwAsQEABhDEABgAGFgv9AAIAAAcU7tryLuPs4EAt4r3gQHxggFo8IEDu5CzggfQt4r3gQHxggFo8IHJu5Gzgg+gt4v3gQHxggFo8IIB8LuQs4IXcLeK94EB8YIEQPCBSQ==','base64');
const still=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');
const media='https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/cos-investigations/test-vision/';
const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST,OPTIONS'};
const cameraStatus={contract:'COS_STAR_UNIT_STATUS_V1',units:[],counts:countUnits([]),feed:{provider:'star4live',syncedAt:fresh,status:'ok',enabled:true,fresh:true,ageMs:1000},handEditsRead:true,otherSourcesRead:true,canEdit:true,refreshedAt:fresh,source:'Star4Live'};

test('Vision plays five actual seconds at 1×, renews links, and expands the matching still',async({page})=>{
  const {app,state}=await mountFleet(page,false,{cameraStatus});
  const host=app.locator('.cos-board-host');
  const item={
    id:'test-vision',title:'Test yard',site:'Test yard',revision:7,status:'ready',stage:'Review',progress:100,
    created_at:fresh,updated_at:fresh,files:{video:media+'compiled.webm?token=first'},
    evidence:[{id:'a',at:fresh,offset:3,key:true,seconds:7,camera:'Cam 1',caption:'A white test square.',clock:fresh,
      still:media+'image.png?token=fixture',url:media+'clip.webm?token=first'}],
  };
  let reads=0;
  await page.route(media+'**',route=>{
    if (route.request().url().includes('image.png')) return route.fulfill({headers,contentType:'image/png',body:still});
    const range=route.request().headers().range;
    if(!range) return route.fulfill({headers,contentType:'video/webm',body:clip});
    const start=Number(range.match(/^bytes=(\d+)-/)?.[1] || 0);
    return route.fulfill({headers:{...headers,'content-range':'bytes '+start+'-'+(clip.length-1)+'/'+clip.length},
      contentType:'video/webm',status:206,body:clip.subarray(start)});
  });
  await page.route(/\/functions\/v1\/cos-investigations(\?|$)/,route=>{
    if (route.request().method()==='OPTIONS') return route.fulfill({status:204,headers});
    const body=route.request().postDataJSON();
    if (body.action==='list') return route.fulfill({headers,json:{cases:[item]}});
    if(body.action==='sites'){
      expect(body).toEqual({action:'sites',begin:1791050400,end:1791309600});
      return route.fulfill({headers,json:{sites:[]}});
    }
    expect(body).toEqual({action:'detail',id:item.id});
    reads++;
    return route.fulfill({headers,json:{item}});
  });

  // The Fleet board is a shadow tree inside the authenticated app frame.
  const click=selector=>host.evaluate((el,s)=>el.cosBoardRoot.querySelector(s).click(),selector);
  const visible=selector=>host.evaluate((el,s)=>!!el.cosBoardRoot.querySelector(s)?.offsetWidth,selector);
  const video=()=>host.evaluate(el=>{
    const node=el.cosBoardRoot.querySelector('.iv-media video');
    return {paused:node.paused,rate:node.playbackRate,time:node.currentTime,loop:node.loop,src:node.src};
  });
  await host.evaluate(el=>el.ownerDocument.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(()=>visible('#tabInvestigations')).toBeTruthy();
  await click('#tabInvestigations');
  await expect.poll(()=>visible('.iv-case')).toBeTruthy();
  await click('.iv-case');
  await expect.poll(()=>visible('.iv-media-tools .primary')).toBeTruthy();
  await click('.iv-compiled .iv-btn');
  await expect.poll(()=>host.evaluate(el=>el.cosBoardRoot.querySelector('.iv-compiled video').currentTime)).toBeGreaterThan(0);
  await click('.iv-media-tools .primary');
  await expect.poll(()=>host.evaluate(el=>el.cosBoardRoot.querySelector('.iv-compiled video').paused)).toBe(true);
  await expect.poll(async()=> (await video()).time).toBeGreaterThan(1);
  expect(await video()).toMatchObject({paused:false,rate:1,loop:false,src:media+'clip.webm?token=first'});
  const initialReads=reads;
  item.evidence[0].url=media+'clip.webm?token=renewed';
  item.evidence[0].still=media+'image.png?token=renewed';
  await host.evaluate(el=>[...el.cosBoardRoot.querySelectorAll('#viewInvestigations button')].find(b=>b.textContent==='Refresh cases').click());
  await expect.poll(()=>reads).toBeGreaterThan(initialReads);
  expect((await video()).src).toContain('token=first');
  await expect.poll(async()=> (await video()).paused,{timeout:9000}).toBe(true);
  const end=(await video()).time;
  expect(end).toBeGreaterThanOrEqual(6);
  expect(end).toBeLessThan(6.6);
  // Detail updates are intentionally deferred until the media has paused.
  await expect.poll(()=>host.evaluate(el=>el.cosBoardRoot.querySelector('.iv-pic-open img').src)).toContain('token=renewed');
  await click('.iv-media-tools .iv-btn:last-child');
  await expect.poll(()=>visible('.iv-enlarged[open] img')).toBeTruthy();
  await click('.iv-enlarged button:last-child');
  await expect.poll(()=>visible('.iv-enlarged[open]')).toBeFalsy();
  await click('.iv-media-tools .iv-btn:nth-child(2)');
  await expect.poll(async()=> (await video()).src).toContain('token=renewed');
  await expect.poll(async()=> (await video()).paused).toBe(false);
  expect((await video()).time).toBeLessThan(2);
  expect(state.errors).toEqual([]);
});
