// SD cards client (James, 11 Dec 2026): only well-formed rows reach the board.
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSdReport, readSdCards} from '../src/sdCards.ts';
test('a report keeps known verdicts only', () => {
  const r = parseSdReport({day: '2026-12-10', counts: {red: 2}, cameras: [{unit: 'A', camera: 'A1', verdict: 'red', reason: 'x'}, {unit: 'B', camera: 'B1', verdict: 'purple'}]});
  assert.equal(r.cameras.length, 1);
  assert.deepEqual(r.counts, {red: 2, offline: 0, login: 0, amber: 0, green: 0, grey: 0, notChecked: 0, underWeek: 0});
  assert.equal(r.schedule, null);
  assert.equal(parseSdReport({day: 'yesterday'}), null);
  assert.equal(parseSdReport({day: '2026-02-29'}), null);
  assert.equal(parseSdReport({day: '2026-13-01'}), null);
});
test('a refused read hides the tab', async () => {
  assert.deepEqual(await readSdCards(async () => ({status: 403, json: async () => ({})}), 't'), {ok: false, status: 403});
  assert.deepEqual(await readSdCards(async () => ({status: 200}), null), {ok: false, status: 401});
});
test('offline cameras and the Watchful schedule come through', () => {
  const r = parseSdReport({day: '2026-12-10', counts: {offline: 3}, cameras: [{unit: 'A', camera: 'A1', verdict: 'offline', reason: 'Offline in the field'}],
    schedule: {counts: {gap: 1, extra: 0, match: 2, unlinked: 0}, cameras: [{unit: 'H', camera: 'H2', verdict: 'gap', gapMin: 60, gaps: ['Mon 5:00 AM to 6:00 AM', 7]}, {unit: 'X', camera: 'X1', verdict: 'match'}]}});
  assert.equal(r.cameras[0].verdict, 'offline');
  assert.equal(r.counts.offline, 3);
  assert.equal(r.schedule.cameras.length, 2);   // match rows come too, for the unit card
  assert.equal(r.schedule.cameras[1].verdict, 'match');
  assert.deepEqual(r.schedule.cameras[0].gaps, ['Mon 5:00 AM to 6:00 AM']);
});
// Card sizes (James, 12 Dec 2026): sizes by count, by model, and the smallest cards by site.
test('card sizes come through, odd sizes and rows dropped', () => {
  const r = parseSdReport({day: '2026-12-11', counts: {}, cameras: [], cards: {at: '2026-12-12T13:00:00Z', noCard: 13, unknown: 86, smallest: 128, drivesUnknown: 55,
    sizes: [{size: '128 GB', gb: 128, n: 18, field: 18, shop: 0}, {size: 'huge', n: 1}], drives: [{size: '1 TB', gb: 1024, n: 58}],
    models: [{model: 'ALI-PB81-AI-D', n: 4, sizes: {'128 GB': 4, bad: 2}, noCard: 0, unknown: 0}],
    small: [{unit: 'SS053', camera: 'SS053_1', customer: 'Preload LLC', model: 'ALI-PB81-AI-D', gb: 128}, {unit: 7}]}});
  assert.equal(r.cards.sizes.length, 1);
  assert.equal(r.cards.noCard, 13);
  assert.deepEqual(r.cards.models[0].sizes, {'128 GB': 4});
  assert.equal(r.cards.small.length, 1);
  assert.equal(parseSdReport({day: '2026-12-11', counts: {}, cameras: []}).cards, null);
});
test('days of video kept comes through, nonsense dropped', () => {
  const r = parseSdReport({day: '2026-12-12', counts: {}, cameras: [
    {unit: 'R3', camera: 'Ranger 003', verdict: 'green', reason: 'x', daysHeld: 2.74},
    {unit: 'R2', camera: 'Ranger 002', verdict: 'green', reason: 'x', daysHeld: '17.2'},
    {unit: 'R9', camera: 'Ranger 009', verdict: 'green', reason: 'x', daysHeld: -1},
    {unit: 'R1', camera: 'Ranger 001', verdict: 'green', reason: 'x'}]});
  assert.deepEqual(r.cameras.map(c => c.daysHeld), [2.7, null, null, null]);
});
test('what COS found about a short recording comes through, and nothing else is made up', () => {
  const r = parseSdReport({day: '2026-12-16', cameras: [
    {unit: 'S', camera: 'S1', verdict: 'amber', reason: 'Only 8 h', cause: 'power', found: 'The unit\'s router was off too (2:00 AM to 2:00 PM).'},
    {unit: 'T', camera: 'T1', verdict: 'amber', reason: 'Only 9 h', cause: 7, found: {x: 1}}]});
  assert.equal(r.cameras[0].cause, 'power');
  assert.equal(r.cameras[0].found, 'The unit\'s router was off too (2:00 AM to 2:00 PM).');
  assert.equal(r.cameras[1].cause, null); assert.equal(r.cameras[1].found, null);
});

test('SD report dates are completed Central dates and reads are pinned to the link', async () => {
  const {sdLinkTarget, sdLatestDay} = await import('../src/sdCards.ts');
  const now=Date.parse('2026-12-21T05:00:00Z');
  assert.equal(sdLatestDay(now),'2026-12-19');
  assert.equal(sdLinkTarget('?sdReport=2026-12-19',now),'2026-12-19');
  assert.equal(sdLinkTarget('?sdReport=latest',now),'latest');
  assert.equal(sdLinkTarget('?sdReport=2026-12-20',now),null);
  assert.equal(sdLinkTarget('?sdReport=2026-02-29',now),null);
  assert.equal(sdLinkTarget('?sdReport=javascript:alert(1)',now),null);
  let request;
  const read=async (url,init)=>{request=JSON.parse(init.body);return {status:200,json:async()=>({day:'2026-12-19',cameras:[]})}};
  assert.equal((await readSdCards(read,'fixture','2026-12-19')).ok,true);
  assert.deepEqual(request,{action:'read',day:'2026-12-19'});
  assert.deepEqual(await readSdCards(read,'fixture','2026-12-18'),{ok:false,status:502});
});

test('pilot read is pinned to recording day, validated separately and cannot conceal a failed report',async()=>{
  const day='2026-12-20',row={id:123,unit:'SPOTTER 221',camera:'Spotter 221',channel:3,recorder:true,state:'verified',reason:'all_sample_frames_decoded',attempts:2,frames:150,decoded:150,seconds:4.967,width:1920,height:1080};
  const asks=[];
  const get=async(url,init)=>{
    asks.push({playback:url.includes('cos-sd-playback-report'),body:JSON.parse(init.body),auth:init.headers.Authorization});
    return {status:200,json:async()=>url.includes('cos-sd-playback-report')?{day,scope:'pilot',rows:[row]}:{day,counts:{green:1},cameras:[]}};
  };
  const r=await readSdCards(get,'fixture',day);
  assert.equal(r.ok,true);assert.equal(r.data.playback.rows[0].decoded,150);
  assert.equal(r.data.counts.green,1);assert.deepEqual(asks.map(x=>x.body),[{action:'read',day},{day}]);
  assert.ok(asks.every(x=>x.auth==='Bearer fixture'));
  const unavailable=await readSdCards(async(url,init)=>url.includes('cos-sd-playback-report')?{status:403}:get(url,init),'fixture',day);
  assert.equal(unavailable.ok,true);assert.equal(unavailable.data.playback,null);assert.equal(unavailable.data.counts.green,1);
  const {parsePlaybackReport}=await import('../src/sdPlayback.ts');
  assert.equal(parsePlaybackReport({day,scope:'pilot',rows:[{...row,decoded:149}]},day),null);
  assert.equal(parsePlaybackReport({day,scope:'pilot',rows:[row,row]},day),null);
  assert.equal(parsePlaybackReport({day:'2026-12-19',scope:'pilot',rows:[row]},day),null);
  assert.equal(parsePlaybackReport({day,scope:'pilot',rows:[{...row,state:'no_index',reason:'worker_did_not_finish'}]},day),null);
});
