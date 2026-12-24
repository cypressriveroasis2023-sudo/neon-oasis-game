import {readFileSync} from 'node:fs';
import {test, expect} from '@playwright/test';
import {frame,cameras,drive,cors,inBoard,openDesk,count,content,ready,press,previewAvcCapability} from './camera-desk-browser-fixtures.mjs';

// Positive real-media cases must use an AVC-capable browser, unlike the
// default Playwright open-source Chromium build. A missing codec is a test
// failure here, never a skip or a simulated success.
test.use(process.env.COS_MEDIA_BROWSER_EXECUTABLE
  ? {launchOptions:{executablePath:process.env.COS_MEDIA_BROWSER_EXECUTABLE}}
  : {channel:'chrome'});

// Real independent FFmpeg HEVC with B frames, not a fake media event or a
// renamed AVC fixture. Test the bundled same-origin worker and native player.
test('HEVC compatible preview plays every second and keeps the exact original recording',async({page})=>{
  test.setTimeout(90000);
  const hevc=readFileSync(new URL('./fixtures/desk-hevc-5s.mp4',import.meta.url));
  const decoderRequests=[];
  page.on('request',r=>{if(/(?:preview\.worker|libav-0\.21\.8\.0\.3-cos-preview)/.test(r.url()))decoderRequests.push(r.url());});
  const {host,asked,state}=await openDesk(page,body=>{
    if(body.action==='keep-file')return {json:{cameraId:415,camera:cameras[0].name,begin:asked.find(b=>b.action==='clip').begin,seconds:5,bytes:hevc.length,drive:true,url:drive}};
    if(body.action==='clip')return {body:hevc,headers:{...cors,'content-type':'video/mp4','access-control-expose-headers':'x-clip',
      'x-clip':encodeURIComponent(JSON.stringify({cameraId:415,camera:cameras[0].name,begin:body.begin,seconds:5,bytes:hevc.length,codec:'H.265',size:'720x576',receipt:'fixture.signed'}))}};
  },false,true);
  expect(await previewAvcCapability(page)).toEqual({encoder:true,decoder:true});
  await ready(host);
  await press(host,'Pull clip');
  await expect.poll(()=>count(host,'.dk-player video')).toBe(1);
  const original=await inBoard(host,root=>root.querySelector('#cardDesk .dk-player video').src);
  expect(decoderRequests).toEqual([]); // no initial decoder download
  await press(host,'Play compatible preview');
  await expect.poll(()=>content(host,'.dk-player'),{timeout:55000}).toContain('75 decoded pictures');
  const preview=await inBoard(host,root=>{
    const v=root.querySelector('#cardDesk .dk-player video');
    v.muted=true;void v.play().catch(()=>{});return v.src;
  });
  expect(preview).not.toBe(original);
  expect(preview).toMatch(/^blob:/);
  await expect.poll(()=>inBoard(host,root=>{
    const v=root.querySelector('#cardDesk .dk-player video');
    return {ended:v.ended,error:v.error?.code||null,duration:v.duration,current:v.currentTime,
      frames:v.getVideoPlaybackQuality().totalVideoFrames,
      played:Array.from({length:v.played.length},(_,i)=>[v.played.start(i),v.played.end(i)])};
  }),{timeout:20000}).toEqual({ended:true,error:null,duration:5,current:5,frames:75,played:[[0,5]]});
  expect(decoderRequests.length).toBeGreaterThanOrEqual(3);
  expect(decoderRequests.some(u=>/preview\.worker-.*\.js$/.test(u))).toBe(true);
  expect(decoderRequests.some(u=>/cos-preview\.wasm-.*\.mjs$/.test(u))).toBe(true);
  expect(decoderRequests.some(u=>/cos-preview\.wasm-.*\.wasm$/.test(u))).toBe(true);
  expect(decoderRequests.every(u=>u.startsWith('http://127.0.0.1:4173/'))).toBe(true);
  expect(asked.filter(b=>b.action==='clip')).toHaveLength(1);
  await press(host,'Keep in Drive');
  await expect.poll(()=>content(host,'.dk-player')).toContain('Drive copy');
  expect(asked.filter(b=>b.action==='keep-file')).toEqual([{action:'keep-file',receipt:'fixture.signed',file:hevc,caseId:undefined}]);
  await press(host,'Health');
  await expect.poll(()=>content(host,'.dk-health')).toContain('Playback confirmed on this device (compatible preview)');
  await press(host,'Video');
  expect(await inBoard(host,root=>root.querySelector('#cardDesk .dk-player video').src)).toBe(original);
  expect(state.errors).toEqual([]);
});

test('invalid HEVC cannot become a playable preview or trigger another camera request',async({page})=>{
  test.setTimeout(90000);
  const {host,asked,state}=await openDesk(page,body=>{
    if(body.action==='clip')return {body:frame,headers:{...cors,'content-type':'video/mp4','access-control-expose-headers':'x-clip',
      'x-clip':encodeURIComponent(JSON.stringify({cameraId:415,camera:cameras[0].name,begin:body.begin,seconds:5,bytes:frame.length,codec:'H.265',receipt:'fixture.signed'}))}};
  },false,true);
  expect(await previewAvcCapability(page)).toEqual({encoder:true,decoder:true});
  await ready(host);await press(host,'Pull clip');
  await expect.poll(()=>count(host,'.dk-player video')).toBe(1);
  const original=await inBoard(host,root=>root.querySelector('#cardDesk .dk-player video').src);
  await press(host,'Play compatible preview');
  await expect.poll(()=>content(host,'.dk-player'),{timeout:55000}).toContain('Could not verify a complete compatible preview');
  expect(await inBoard(host,root=>root.querySelector('#cardDesk .dk-player video').src)).toBe(original);
  expect(await content(host,'.dk-player')).toContain('Save / Send');
  expect(asked.filter(b=>b.action==='clip')).toHaveLength(1);
  expect(asked.filter(b=>b.action==='keep-file'||b.action==='attach-file')).toHaveLength(0);
  await press(host,'Health');expect(await content(host,'.dk-health')).not.toContain('Playback confirmed');
  expect(state.errors).toEqual([]);
});

test('leaving the camera cancels local preview preparation; retry uses the same file',async({page})=>{
  test.setTimeout(90000);
  const hevc=readFileSync(new URL('./fixtures/desk-hevc-5s.mp4',import.meta.url));
  const {host,asked,state}=await openDesk(page,body=>{
    if(body.action==='clip')return {body:hevc,headers:{...cors,'content-type':'video/mp4','access-control-expose-headers':'x-clip',
      'x-clip':encodeURIComponent(JSON.stringify({cameraId:415,camera:cameras[0].name,begin:body.begin,seconds:5,bytes:hevc.length,codec:'H.265',receipt:'fixture.signed'}))}};
  },false,true);
  expect(await previewAvcCapability(page)).toEqual({encoder:true,decoder:true});
  await ready(host);await press(host,'Pull clip');
  await expect.poll(()=>count(host,'.dk-player video')).toBe(1);
  const original=await inBoard(host,root=>root.querySelector('#cardDesk .dk-player video').src);
  // Delay only the static worker request, not any decoder result.
  let release;const waiting=new Promise(r=>release=r);
  const workerRoute=async route=>{await waiting;await route.continue().catch(()=>{});};
  await page.route(/\/preview\.worker-[^/]+\.js$/,workerRoute);
  await press(host,'Play compatible preview');
  await expect.poll(()=>content(host,'.dk-player')).toContain('Preparing a compatible preview');
  await press(host,'Health');release();await page.unroute(/\/preview\.worker-[^/]+\.js$/,workerRoute);
  await press(host,'Video');
  expect(await inBoard(host,root=>root.querySelector('#cardDesk .dk-player video').src)).toBe(original);
  expect(await content(host,'.dk-player')).not.toContain('Preparing a compatible preview');
  await press(host,'Play compatible preview');
  await expect.poll(()=>content(host,'.dk-player'),{timeout:55000}).toContain('75 decoded pictures');
  expect(asked.filter(b=>b.action==='clip')).toHaveLength(1);
  expect(state.errors).toEqual([]);
});
