// Run: node --import tsx --test tech-checks/operations/tests/board-down-alerts.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {downView, tabLabel, customerWords, checkWords, modeWords, span} from '../src/cosBoard/boardDown.ts';
import {readDownAlerts} from '../src/downAlerts.ts';

const NOW = Date.parse('2026-12-06T16:15:00Z');
const answer = {
  contract: 'COS_DOWN_ALERTS_V1', at: '2026-12-06T16:15:00Z', mode: 'dry_run',
  down: [{unit: 'SOLAR SPOTTER 050', key: 'SOLAR SPOTTER:50', site: '800 N  Friendswood Dr', customer: 'Blazer Building Southwest: Bristol Friendswood',
    since: '2026-12-06T02:13:02Z', confirmed: '2026-12-06T02:18:05Z', route: 'SOLAR DOWN', group: 'internal', cls: 'solar',
    customerState: 'not_customer', internalSent: true, to: ['IT@camerasonsite.com'], cc: [], lastAnswer: '2026-12-06T02:12:04Z',
    lastCheck: '2026-12-06T16:11:02Z', lastResult: 'no_answer: 443 unreachable, 80 unreachable'},
  {unit: 'Spotter 260HD', key: 'SPOTTER:260', site: '110 Twistleaf', since: '2026-12-04T16:49:05Z', route: 'CUSTOMER', group: 'customer',
    customerState: 'sent', to: ['ausadmin@dwhomes.com', 'not an email'], cc: ['IT@camerasonsite.com'], lastResult: 'no_answer: 443 timeout, 80 timeout'}],
  checking: [{unit: 'Solar Spotter 002', key: 'SOLAR SPOTTER:2', since: '2026-12-06T16:06:02Z', lastResult: 'no_answer: 443 timeout, 80 timeout'}],
  standing: [{unit: 'Sniper 302', key: 'SNIPER:302'}],
  repeat: [{unit: 'Solar Spotter 002', key: 'SOLAR SPOTTER:2', times: 30, last: '2026-12-06T15:40:05Z', site: 'Lee Rd.'}, {unit: 'X', key: 'X', times: 2}],
  recent: [{unit: 'Spotter 307', key: 'SPOTTER:307', started: '2026-12-06T15:04:02Z', closed: '2026-12-06T15:45:54Z', route: 'CUSTOMER'}],
  emails: [{at: '2026-12-06T16:05:17Z', unit: 'Solar Spotter 002', kind: 'internal_back', state: 'sent', mode: 'dry_run', to: ['IT@camerasonsite.com'],
    cc: [], bcc: ['jmartin@camerasonsite.com'], deliveredTo: ['valarm@camerasonsite.com'], subject: '[BACK ONLINE] Solar Spotter 002 at Lee Rd. (SOLAR DOWN)'}],
  today: {down: 29, back: 30, emails: 53},
};

test('the tab is built from the watch answer, in plain words', () => {
  const v = downView(answer, NOW);
  assert.equal(v.mode.title, 'Dry run');
  assert.match(v.mode.text, /valarm@camerasonsite\.com/);
  assert.deepEqual(v.counts, {down: 2, checking: 1, standing: 1, repeat: 1, downToday: 29, backToday: 30, emailsToday: 53});
  assert.equal(v.down[0].customer_.text, 'Solar unit: IT-only route · dry run, no IT or customer email');
  assert.equal(v.down[0].check, "No route to the unit's IP (router or SIM)");
  assert.equal(v.down[0].forHow, '14 h 2 min');
  assert.deepEqual(v.down[1].to, ['ausadmin@dwhomes.com'], 'a value that is not an email address is dropped');
  assert.equal(v.down[1].customer_.text, 'Dry run only; customer not emailed');
  assert.equal(v.repeat.length, 1, 'fewer than 3 drops is not a repeat dropper');
  assert.equal(v.emails[0].kind, 'Back online (to IT)');
  assert.deepEqual(v.emails[0].deliveredTo, ['valarm@camerasonsite.com']);
  assert.equal(v.recent[0].lasted, '42 min');
});

test('the tab label counts units down plus repeat droppers that are not down now', () => {
  assert.equal(tabLabel(downView(answer, NOW)), 'Alerts 3');
  assert.equal(tabLabel(downView({mode: 'dry_run'}, NOW)), 'Alerts');
  assert.equal(tabLabel(null), 'Alerts');
});

test('every customer email state has its own words; live drops "(dry run)"', () => {
  assert.equal(customerWords({customerState: 'held_hours', group: 'customer'}).text, 'Customer email waiting: outside 7 AM to 7 PM');
  assert.match(customerWords({customerState: 'waiting_ticket', group: 'customer'}).text, /mHelp tickets/);
  assert.match(customerWords({customerState: 'held_ticket', group: 'customer'}).text, /open mHelp ticket/);
  assert.equal(customerWords({customerState: 'held_ticket_unknown', group: 'customer'}).tone, 'bad');
  assert.match(customerWords({customerState: 'held_cap', group: 'customer'}).text, /too many/);
  assert.equal(customerWords({customerState: 'sent', group: 'customer'}, true).text, 'Customer emailed');
});

test('check results and modes read plainly', () => {
  assert.equal(checkWords('answered: 443 refused (host answered)'), 'Answered the last check');
  assert.equal(checkWords('no IP on file'), 'No IP saved, so it cannot be checked');
  assert.equal(checkWords('no_answer: 443 timeout, 80 timeout'), "No answer from the unit's IP");
  assert.equal(checkWords(''), '');
  assert.equal(modeWords('live').title, 'Live');
  assert.equal(modeWords('nonsense').title, 'Off');
  assert.equal(span(0, NOW), '');
  assert.equal(span(NOW - 2 * 864e5 - 3 * 36e5, NOW), '2 days 3 h');
});

test('a bad or empty answer never throws', () => {
  for (const bad of [null, undefined, 'x', {down: 'x', emails: [null], repeat: [{}]}]) {
    const v = downView(bad, NOW);
    assert.equal(typeof v.counts.down, 'number');
  }
});

test('the reader keeps the answer only from the right contract, and stays quiet when refused', async () => {
  const reply = (status, body) => async () => new Response(JSON.stringify(body), {status});
  assert.deepEqual(await readDownAlerts(reply(403, {error: 'no'}), 't'), {ok: false, status: 403});
  assert.deepEqual(await readDownAlerts(reply(200, {contract: 'OTHER'}), 't'), {ok: false, status: 502});
  assert.equal((await readDownAlerts(reply(200, answer), 't')).ok, true);
  assert.deepEqual(await readDownAlerts(reply(200, answer), null), {ok: false, status: 401});
  let sent;
  await readDownAlerts(async (url, init) => { sent = {url, init}; return new Response('{}', {status: 200}); }, 'tok');
  assert.match(String(sent.url), /goqrnolcvqnirjmzaeyk\.supabase\.co\/functions\/v1\/cos-down-alerts$/);
  assert.equal(sent.init.headers.Authorization, 'Bearer tok');
  assert.equal(sent.init.body, JSON.stringify({action: 'read'}));
});

test('the board wires the tab in and reads it every 2 minutes, hidden until an Owner or IT read answers', () => {
  const src = readFileSync(new URL('../src/cosBoard/boardApp.ts', import.meta.url), 'utf8');
  assert.match(src, /id=\\"tabDown\\"[^>]*hidden>Alerts</);
  assert.match(src, /down:\["viewDown","tabDown"\]/);
  assert.match(src, /setInterval\(\(\)=>\{ void loadDown\(\); \}, 2\*60000\)/);
  assert.match(src, /r\.status===401 \|\| r\.status===403\)\) \$\("tabDown"\)\.hidden = true/);
  const landing = readFileSync(new URL('../src/CosBoardLanding.tsx', import.meta.url), 'utf8');
  assert.match(landing, /loadDown: \(\) => readDownAlerts\(\)/);
});

import {decisions, headline} from '../src/cosBoard/boardDown.ts';

test('the cards say what needs a decision, most urgent first, each with one thing to do', () => {
  const v = downView(answer, NOW);
  const cards = decisions(v, NOW);
  assert.deepEqual(cards.map(c => [c.unit, c.tone]), [
    ['Spotter 260HD', 'bad'],          // customer emailed, down over a day
    ['Solar Spotter 002', 'warn'],     // keeps dropping
    ['SOLAR SPOTTER 050', 'warn'],     // solar, IT told
    ['1 unit already down', 'info'],   // before the watch
  ]);
  assert.equal(cards[0].todo, 'Down over a day. Send a tech.');
  assert.equal(cards[1].todo, 'Send a tech to check power and signal at the unit.');
  assert.match(cards[2].todo, /Dry run only/);
  assert.deepEqual(cards[3].group, ['Sniper 302']);
  assert.equal(headline(v, cards), '3 things need you');
});

test('a unit with no IP, held tickets or a mass outage is red and says exactly what to do', () => {
  const one = (o) => decisions(downView({mode: 'dry_run', down: [{unit: 'U 1', key: 'U:1', since: new Date(NOW - 600000).toISOString(), group: 'customer', ...o}]}, NOW), NOW)[0];
  assert.equal(one({lastResult: 'no IP on file', customerState: 'sent'}).todo, "Save the unit's IP on its card so COS can check it.");
  assert.match(one({customerState: 'held_ticket_unknown'}).todo, /Check this unit's tickets in mHelp/);
  assert.match(one({customerState: 'held_cap'}).todo, /Check them by hand/);
  assert.equal(one({customerState: 'held_hours'}).tone, 'info');
  assert.equal(one({customerState: 'held_ticket'}).tone, 'info');
});

test('nothing down reads all clear', () => {
  const v = downView({mode: 'dry_run'}, NOW);
  assert.deepEqual(decisions(v, NOW), []);
  assert.equal(headline(v, []), 'All field units are answering.');
  assert.deepEqual(decisions(null), []);
});

/* James, 12 Dec 2026: the tab told him to send a tech to Solar Spotter 008, which he had moved to the shop the day
   before, and said "5 down now" beside a Board showing 11 down. */
test('the cards agree with the Board: a shop unit is a quiet note, and Board-down units the watch misses are listed', async () => {
  const {alignWithBoard} = await import('../src/cosBoard/boardDown.ts');
  const keyOf = (n) => String(n || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const v = downView(answer, NOW), cards = decisions(v, NOW);
  const board = {keyOf,
    placeOf: (n) => keyOf(n) === 'SOLARSPOTTER050' ? 'shop' : keyOf(n) === 'SPOTTER260HD' ? 'field' : '',
    down: [{name: 'Spotter 260HD'}, {name: 'Ranger 007'}, {name: 'Sniper 302'}, {name: 'Sniper 227'}]};
  const lined = alignWithBoard(cards, board);
  const shop = lined.find((c) => c.unit === 'SOLAR SPOTTER 050');
  assert.equal(shop.tone, 'info');
  assert.equal(shop.title, 'In the shop on the Board');
  assert.match(shop.todo, /^Nothing\. The Board has this unit in the shop/);
  assert.deepEqual(shop.to, []);
  const more = lined.find((c) => c.key === 'board-down');
  // Spotter 260HD has its own card and Sniper 302 is named in "already down", so neither is listed twice.
  assert.deepEqual(more.group, ['Ranger 007', 'Sniper 227']);
  assert.equal(more.unit, '2 more down on the Board');
  assert.equal(more.tone, 'warn');
  // The shop unit no longer asks for anything; the Board-down card does.
  assert.equal(headline(v, lined), '3 things need you');
  assert.equal(lined[lined.length - 1].unit, 'SOLAR SPOTTER 050');
  // With no Board reading the cards are left exactly as they were.
  assert.deepEqual(alignWithBoard(cards, null), cards);
  assert.deepEqual(alignWithBoard(cards, {keyOf, placeOf: () => '', down: []}).map((c) => c.unit), cards.map((c) => c.unit));
});

// Restarts on the cards (James, 17 Dec 2026: "A then b").
import {restartFor, restartWords, RESTART_GRACE_MS} from '../src/cosBoard/boardDown.ts';
test('a restart from COS shows on the down unit\'s card; once it has had its time, the card says to send a tech', () => {
  const since = '2026-12-06T15:00:00Z';
  const data = {...answer, repeat: [], standing: [],
    down: [{unit: 'Spotter 307', key: 'SPOTTER:307', since, route: 'CUSTOMER', group: 'customer', customerState: 'sent', to: [], cc: [], lastResult: 'no_answer: 443 timeout, 80 timeout'}],
    restarts: [
      {kind: 'camera', unit: 'SPOTTER 307', what: 'Spotter 307 / Cam 001', at: '2026-12-06T16:10:00Z', sent: true, answer: 'sent: Succeed', by: 'jmartin@camerasonsite.com'},
      {kind: 'router', unit: 'SPOTTER 307', what: 'Router', at: '2026-12-06T14:00:00Z', sent: true, answer: 'sent', by: 'x'},
      {kind: 'camera', unit: 'SPOTTER 307', what: 'Spotter 307 / Cam 002', at: '2026-12-06T16:12:00Z', sent: false, answer: 'not sent: camera did not answer', by: 'x'}]};
  // 5 minutes after: wait.
  let v = downView(data, NOW), card = decisions(v, NOW).find(c => c.unit === 'Spotter 307');
  assert.equal(card.restart, 'Camera restarted from COS at 10:10 AM by jmartin (Cam 001).');
  assert.equal(card.todo, 'Restarted at 10:10 AM. Give it until 10:20 AM, then check again.');
  // 20 minutes after, still down: send a tech.
  const later = NOW + 15 * 60000;
  card = decisions(downView(data, later), later).find(c => c.unit === 'Spotter 307');
  assert.equal(card.todo, 'Restarted at 10:10 AM and still down. A restart did not fix it: send a tech.');
  // A restart from before it went down, or one that was not sent, does not count.
  assert.equal(restartFor(v, 'Spotter 307', Date.parse('2026-12-06T16:12:00Z')), null);
  assert.equal(restartFor(v, 'Spotter 3070', 0), null);
  // Router and recorder get 15 minutes; a Sniper camera's words name its port.
  assert.equal(RESTART_GRACE_MS.router, 15 * 60000);
  assert.equal(restartWords({kind: 'avigilon', what: 'SNIPER 331 / Avigilon camera on 1600', at: NOW, by: 'COS test (lab)'}, false, NOW).line, 'Camera restarted from COS at 10:15 AM (the camera on 1600).');
  assert.equal(restartWords({kind: 'router', what: 'Router', at: NOW, by: ''}, true, NOW + 16 * 60000).todo, 'Restarted at 10:15 AM and still down. A restart did not fix it: send a tech.');
  // No restarts in the answer (an older server): nothing changes on the card.
  const plain = decisions(downView({...data, restarts: undefined}, NOW), NOW).find(c => c.unit === 'Spotter 307');
  assert.equal(plain.restart, '');
  assert.match(plain.todo, /^Dry run only/);
});

// A paused watch is a snapshot (James, 18 Dec 2026: "Why is this showing offline in alerts but online when I click it??").
test('a watch that is not checking defers to the Board: units the Board shows up leave the down cards', async () => {
  const {alignWithBoard, staleWords, WATCH_STALE_MS} = await import('../src/cosBoard/boardDown.ts');
  const keyOf = (n) => String(n || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const now = Date.parse('2026-12-18T12:20:00Z'), last = '2026-12-16T19:12:16Z';
  const paused = {contract: 'COS_DOWN_ALERTS_V1', mode: 'off', down: [
    {unit: 'Sniper 148', key: 'SNIPER:148', since: '2026-12-16T14:20:00Z', customerState: 'sent', lastCheck: last, lastResult: 'no_answer: 443 unreachable, 80 unreachable'},
    {unit: 'Spotter 196HDC2', key: 'SPOTTER:196', since: '2026-12-16T16:04:00Z', customerState: 'sent', lastCheck: last, lastResult: 'no_answer: 443 timeout, 80 timeout'},
    {unit: 'Spotter 269HDC2', key: 'SPOTTER:269', since: '2026-12-15T17:50:00Z', customerState: 'sent', lastCheck: last, lastResult: 'no_answer: 443 timeout, 80 timeout'}]};
  const v = downView(paused, now);
  assert.deepEqual(v.stale, {since: Date.parse(last), off: true});
  assert.match(staleWords(v), /^The down-unit watch is switched off and has not checked since Wed,? 1:12 PM\. Down now comes from the Board\.$/);
  // The tab's number is the Board's, never the frozen watch's.
  assert.equal(tabLabel(v, 5), 'Alerts 5');
  assert.equal(tabLabel(v, 0), 'Alerts');
  assert.equal(tabLabel(v), 'Alerts');
  const board = {keyOf, placeOf: () => 'field',
    statusOf: (n) => ({SNIPER148: 'up', SPOTTER196HDC2: 'issues', SPOTTER269HDC2: 'down'})[keyOf(n)] || '',
    down: [{name: 'Spotter 269HDC2'}, {name: 'Ranger 015'}]};
  const lined = alignWithBoard(decisions(v, now), board, v.stale);
  assert.ok(!lined.some((c) => c.unit === 'Sniper 148' || c.unit === 'Spotter 196HDC2'));
  const up = lined.find((c) => c.key === 'board-up');
  assert.deepEqual(up.group, ['Sniper 148', 'Spotter 196HDC2']);
  assert.equal(up.tone, 'info');
  assert.equal(up.unit, '2 back up on the Board');
  assert.match(up.todo, /^Nothing\. The watch had these units down when it last checked \(Wed,? 1:12 PM\)\. The Board's live reading shows them up\.$/);
  // A unit the Board also has down keeps its card, and Board-down units the watch never had are still listed.
  assert.ok(lined.some((c) => c.unit === 'Spotter 269HDC2' && c.tone === 'bad'));
  assert.deepEqual(lined.find((c) => c.key === 'board-down').group, ['Ranger 015']);
  assert.equal(headline(v, lined), '2 things need you');
  // Without the Board's status the cards are left alone; a watch that is checking keeps its own answer.
  assert.ok(alignWithBoard(decisions(v, now), {keyOf, placeOf: () => 'field', down: []}, v.stale).some((c) => c.unit === 'Sniper 148'));
  const fresh = downView({...paused, mode: 'dry_run', down: paused.down.map((d) => ({...d, lastCheck: new Date(now - 60000).toISOString()}))}, now);
  assert.equal(fresh.stale, null);
  assert.equal(staleWords(fresh), '');
  assert.ok(alignWithBoard(decisions(fresh, now), board, fresh.stale).some((c) => c.unit === 'Sniper 148'));
  // A watch left on that has stopped checking is stale too.
  const stuck = downView({...paused, mode: 'dry_run'}, now);
  assert.deepEqual(stuck.stale, {since: Date.parse(last), off: false});
  assert.ok(now - Date.parse(last) > WATCH_STALE_MS);
  assert.match(staleWords(stuck), /^The down-unit watch has not checked since/);
});

import {currentBoardAlerts} from '../src/cosBoard/boardDown.ts';
test('live Fleet is authoritative; HDC2 watch aliases join by Product ID, not name',()=>{
 const now=Date.parse('2026-12-22T16:36:00Z');
 const v=downView({mode:'off',down:[
   {unit:'Spotter 196HDC2',key:'SPOTTER:196',productId:'19601',since:'2026-12-16T16:04:00Z',lastCheck:'2026-12-16T19:12:16Z',customerState:'sent'},
   {unit:'Spotter 269HDC2',key:'SPOTTER:269',productId:26901,since:'2026-12-15T17:50:00Z',lastCheck:'2026-12-16T19:12:16Z',customerState:'sent'},
   {unit:'Sniper 168',productId:'16801',customerState:'sent'},
   {unit:'Spotter 333',productId:'33399',customerState:'sent'},
   {unit:'Spotter 269',productId:'26999',customerState:'sent'},
   {unit:'Spotter 696',customerState:'sent'},
 ]},now);
 const row=(name,productId,status,place='field',identityVerified=true)=>({id:'row-'+name,name,productId,status,place,identityVerified,checkedAt:now-60000});
 const result=currentBoardAlerts(v,[
 row('Spotter 196','19601','up'),row('Spotter 269','26901','up'),row('Sniper 168','16801','shop','shop'),
 row('Spotter 333','33301','down'),row('Ranger 007','7001','down'),row('Spotter 696','69601','up'),
 row('Spotter 500','50001','unknown'),row('Helios 020','2001','issues')
 ],now);
 assert.equal(result.down,2);assert.equal(result.issues,1);assert.equal(result.unknown,1);
 assert.deepEqual(result.recovered,['Spotter 196','Spotter 269']);
 assert.deepEqual(result.shops,['Sniper 168']);
 assert.deepEqual(result.unverified,['Spotter 333','Spotter 269','Spotter 696']);
 assert.deepEqual(result.cards.map(x=>[x.unit,x.title]),[['Ranger 007','Down now'],['Spotter 333','Down now'],['Helios 020','Camera issues'],['Spotter 500','Unknown — check needed']]);
 assert.ok(!result.cards.some(x=>x.unit==='Spotter 196'||x.unit==='Spotter 269'));
 assert.ok(result.history.find(x=>x.unit==='Spotter 196'&&x.status==='Online now'));
 assert.ok(result.history.find(x=>x.unit==='Spotter 269'&&x.status==='Online now'));
 assert.ok(result.history.every(x=>!x.customer.includes('Customer emailed')));
 assert.ok(result.cards.every(x=>x.to.length===0));
 assert.equal(currentBoardAlerts(v,null,now),null);
});
test('ambiguous Product IDs are not treated as recovered, and active Fleet status updates independently of the saved watch',()=>{
 const now=Date.parse('2026-12-22T16:36:00Z'), v=downView({mode:'off',down:[{unit:'Spotter 196HDC2',productId:'12345'}]},now);
 const a={id:'1',name:'Spotter 196',productId:'12345',status:'up',place:'field',identityVerified:true};
 assert.deepEqual(currentBoardAlerts(v,[a,{...a,id:'2'}],now).recovered,[]);
 assert.deepEqual(currentBoardAlerts(v,[{...a,identityVerified:false}],now).recovered,[]);
 assert.equal(currentBoardAlerts(v,[{...a,status:'down'}],now).down,1);
 assert.equal(currentBoardAlerts(v,[a],now).down,0);
 assert.equal(currentBoardAlerts(v,[a],now).history[0].status,'Online now');
});


test('Avigilon endpoint and video review are independent, including a recovered port',()=>{
 const now=Date.parse('2026-12-25T08:30:00Z');
 const view=downView({mode:'off',down:[{unit:'SNIPER 337',productId:'1898821',since:'2026-12-19T20:00:00Z'}]},now);
 const row={id:'av-337',name:'Sniper 337',productId:'1898821',status:'down',avigilon:true,place:'field',identityVerified:true,checkedAt:now-60000,lastSeen:Date.parse('2026-12-25T01:45:51Z')};
 const down=currentBoardAlerts(view,[row],now);
 assert.equal(down.down,1); assert.equal(down.videoChecks.length,0);
 assert.equal(down.cards[0].title,'Down now');
 assert.match(down.cards[0].what,/Recorder endpoint offline; individual video unverified/);
 assert.match(down.cards[0].what,/Last successful endpoint contact/);
 assert.match(down.cards[0].what,/Automatic outage email delivery not confirmed/);
 assert.doesNotMatch(down.cards[0].what,/5 days/);
 const back=currentBoardAlerts(view,[{...row,status:'up',routerConflict:true}],now);
 assert.equal(back.down,0); assert.equal(back.videoChecks.length,1);
 assert.equal(back.videoChecks[0].routerConflict,true); assert.deepEqual(back.recovered,[]);
 assert.equal(back.history[0].status,'Endpoint reachable — verify video');
 assert.equal(currentBoardAlerts(view,[{...row,status:'up',place:'shop'}],now).videoChecks.length,0);
 assert.equal(currentBoardAlerts(view,[{...row,status:'up',identityVerified:false}],now).videoChecks.length,0);
 assert.equal(currentBoardAlerts(view,[{...row,status:'up'},{...row,id:'duplicate',status:'up'}],now).videoChecks.length,0);
});
