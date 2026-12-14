import {test,expect} from '@playwright/test';
import {mountFleet,fresh} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {gzipSync} from 'node:zlib';

test('cold Fleet opens without eagerly downloading other workspaces',async({page})=>{
 const start=Date.now(), js=[];
 page.on('request',r=>{const u=new URL(r.url());if(u.hostname==='127.0.0.1' && /\/assets\/[^/]+\.js$/.test(u.pathname)) js.push(u.pathname.slice(u.pathname.lastIndexOf('/assets/')));});
 const units=[{unit:'HELIOS 001',placement:'FIELD',site:'Fixture yard',siteNamePending:false,state:'GREEN',cameras:1,online:1,offline:0,unknown:0,down:[],onlineInShop:false,observedAt:fresh,cameraList:[{name:'HELIOS 001 / Cam 1',status:'online',atSite:true}],source:'star4live'}];
 const cameraStatus={contract:'COS_STAR_UNIT_STATUS_V1',units,counts:countUnits(units),feed:{provider:'star4live',syncedAt:fresh,status:'ok',enabled:true,fresh:true,ageMs:1000},handEditsRead:true,otherSourcesRead:true,canEdit:true,refreshedAt:fresh,source:'Star4Live'};
 const {app,state}=await mountFleet(page,false,{cameraStatus});
 const host=app.locator('.cos-board-host');
 await expect(host).toBeVisible();
 await expect.poll(()=>host.evaluate(el=>el.cosBoardRoot?.querySelectorAll('.tile').length||0)).toBe(4);
 const unique=[...new Set(js)]; let raw=0, gz=0;
 for(const path of unique){ const bytes=readFileSync(resolve('dist','.'+path)); raw+=bytes.length;gz+=gzipSync(bytes).length; }
 console.log(JSON.stringify({case:'cold-fleet',raw,gz,assets:unique.length,entry:unique.find(x=>x.startsWith('/assets/index-')),ms:Date.now()-start}));
 expect(unique.length).toBeGreaterThan(0);
 // Production baseline was about 804 KB gzip. Leave headroom without losing the gain.
 expect(gz).toBeLessThan(780_000);
 expect(state.errors).toEqual([]);
});
