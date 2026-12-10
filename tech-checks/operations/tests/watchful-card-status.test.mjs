import test from 'node:test';
import assert from 'node:assert/strict';
import {watchfulCardStatus} from '../src/watchfulCardStatus.ts';

const checkedAt='2026-12-09T00:45:00.000Z', now=Date.parse(checkedAt)+60_000;
const reading=(results,expectedFeeds=4)=>({checkedAt,expectedFeeds,feeds:results.map((result,i)=>({id:'exact-feed-'+i,result}))});

test('no reading, stale reading, duplicate feed and future timestamps stay unverified',()=>{
 assert.equal(watchfulCardStatus(undefined,now).state,'unknown');
 assert.equal(watchfulCardStatus(reading(['unreachable'],1),now+20*60_000).state,'unknown');
 assert.equal(watchfulCardStatus(reading(['video_verified'],1),now-120_000).state,'unknown');
 const duplicate=reading(['video_verified','video_verified'],2);
 duplicate.feeds[1].id=duplicate.feeds[0].id;
 assert.equal(watchfulCardStatus(duplicate,now).state,'unknown');
});
test('all fresh verified feeds is live; all individually unreachable is unreachable',()=>{
 assert.equal(watchfulCardStatus(reading(Array(4).fill('video_verified')),now).label,'Live video verified');
 assert.equal(watchfulCardStatus(reading(Array(4).fill('unreachable')),now).label,'Unreachable');
});
test('partial coverage preserves separate counts and never makes missing feeds offline',()=>{
 const result=watchfulCardStatus(reading(['video_verified','video_verified','unreachable']),now);
 assert.deepEqual([result.state,result.label,result.detail],['partial','2 of 4 live','2 live · 1 unreachable · 1 not verified']);
 assert.equal(watchfulCardStatus(reading(['unreachable']),now).state,'partial');
});
