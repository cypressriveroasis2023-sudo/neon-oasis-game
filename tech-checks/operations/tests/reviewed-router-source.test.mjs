import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {beforeCosLookSource} from './cos-look-source.mjs';
import {beforeFleetCountTrustSource} from './fleet-count-trust-source.mjs';
import {beforeReviewedRouterHeader, beforeReviewedRouterBookmark} from './reviewed-router-source.mjs';

const app=readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8');
const fixture=readFileSync(new URL('./it-daily-mode.browser.spec.mjs',import.meta.url),'utf8');

test('the precise router header change passes but older, partial, duplicate and extra changes fail closed',()=>{
 const prior=beforeReviewedRouterHeader(app);
 assert.doesNotThrow(()=>beforeCosLookSource('App.tsx',app));
 assert.throws(()=>beforeCosLookSource('App.tsx',prior),/exact COS-look candidate/);
 const partial=app.replace("active!=='InHand Routers'&&",'');
 assert.notEqual(partial,app);
 assert.throws(()=>beforeCosLookSource('App.tsx',partial),/exact COS-look candidate/);
 const line=app.split('\n').find(s=>s.includes("active!=='InHand Routers'&&")&&s.includes('command-page-header'));
 assert.ok(line);
 assert.throws(()=>beforeCosLookSource('App.tsx',app.replace(line,line+'\n'+line)),/exact COS-look candidate/);
 assert.throws(()=>beforeCosLookSource('App.tsx',app+'// unreviewed\n'),/exact COS-look candidate/);
});
test('the precise read-only IT router bookmark case is recognized; never accepts missing or modified behavior',()=>{
 const label='router bookmark opens the verified IT workspace on phones and desktops';
 const prior=beforeReviewedRouterBookmark(fixture);
 assert.ok(fixture.includes(label));
 assert.ok(!prior.includes(label));
 assert.doesNotThrow(()=>beforeFleetCountTrustSource('it-daily-mode.browser.spec.mjs',fixture));
 assert.throws(()=>beforeFleetCountTrustSource('it-daily-mode.browser.spec.mjs',prior),/exact count-trust candidate/);
 const change=fixture.replace("'/api/routers')).toBe(true)","'/api/routers')).toBe(false)");
 assert.notEqual(change,fixture);
 assert.throws(()=>beforeFleetCountTrustSource('it-daily-mode.browser.spec.mjs',change),/exact count-trust candidate/);
 assert.throws(()=>beforeFleetCountTrustSource('it-daily-mode.browser.spec.mjs',fixture+'// unreviewed\n'),/exact count-trust candidate/);
});
