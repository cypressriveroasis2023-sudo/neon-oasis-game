import {test, expect} from '@playwright/test';
import {mountFleet, fresh, field} from './fleet-dashboard-fixtures.mjs';
import {now} from './fixtures/camera-evidence-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';
const unit = (name, extra = {}) => ({unit: name, placement: 'FIELD', site: 'Fixture yard', siteNamePending: false, state: 'GREEN', cameras: 1, online: 1, offline: 0, unknown: 0, down: [], onlineInShop: false, publicIp: null, observedAt: fresh, cameraList: [{name: name + ' / Cam 1', status: 'online', atSite: true}], source: 'star4live', ...extra});
const rows = [unit('SOLAR SPOTTER 050', {state: 'RED', online: 0, offline: 1}), unit('SOLAR SPOTTER 002'), unit('SPOTTER 307')];
const report = {contract: 'COS_STAR_UNIT_STATUS_V1', units: rows, counts: countUnits(rows), feed: {provider: 'star4live', syncedAt: fresh, status: 'ok', enabled: true, fresh: true, ageMs: 1000}, handEditsRead: true, otherSourcesRead: true, canEdit: true, refreshedAt: fresh, source: 'Star4Live'};
const t = m => new Date((typeof now === 'number' ? now : Date.parse(now)) - m * 60000).toISOString();
const answer = {contract: 'COS_DOWN_ALERTS_V1', at: new Date(typeof now === 'number' ? now : Date.parse(now)).toISOString(), mode: 'dry_run', today: {down: 29, back: 30, emails: 53},
  down: [{unit: 'SOLAR SPOTTER 050', key: 'SOLAR SPOTTER:50', site: '800 N Friendswood Dr', customer: 'Blazer Building Southwest: Bristol Friendswood', since: t(840), confirmed: t(835), route: 'SOLAR DOWN', group: 'internal', cls: 'solar', customerState: 'not_customer', internalSent: true, to: ['IT@camerasonsite.com'], cc: [], lastAnswer: t(841), lastCheck: t(2), lastResult: 'no_answer: 443 unreachable, 80 unreachable'},
    {unit: 'Spotter 260HD', key: 'SPOTTER:260', site: '110 Twistleaf', customer: 'David Weekley Homes', since: t(2800), confirmed: t(2795), route: 'CUSTOMER', group: 'customer', cls: '110_presumed', customerState: 'held_hours', to: ['office@example.com'], cc: ['IT@camerasonsite.com'], lastAnswer: t(2801), lastCheck: t(1), lastResult: 'no_answer: 443 timeout, 80 timeout'}],
  checking: [{unit: 'SOLAR SPOTTER 002', key: 'SOLAR SPOTTER:2', since: t(4), lastResult: 'no_answer: 443 timeout, 80 timeout'}],
  standing: [{unit: 'Sniper 302', key: 'SNIPER:302'}, {unit: 'Sniper 166', key: 'SNIPER:166'}],
  repeat: [{unit: 'SOLAR SPOTTER 002', key: 'SOLAR SPOTTER:2', times: 30, last: t(35), site: 'Lee Rd.'}],
  recent: [{unit: 'SPOTTER 307', key: 'SPOTTER:307', site: '16101 Waverly Dr', started: t(70), closed: t(29), route: 'CUSTOMER'}],
  emails: [{at: t(10), unit: 'SOLAR SPOTTER 002', kind: 'internal_back', state: 'sent', mode: 'dry_run', to: ['IT@camerasonsite.com'], cc: [], bcc: ['jmartin@camerasonsite.com'], deliveredTo: ['valarm@camerasonsite.com'], subject: '[BACK ONLINE] Solar Spotter 002 at Lee Rd. (SOLAR DOWN)'},
    {at: t(29), unit: 'SPOTTER 307', kind: 'back', state: 'sent', mode: 'dry_run', to: ['customer@example.com'], cc: ['IT@camerasonsite.com'], bcc: [], deliveredTo: ['valarm@camerasonsite.com'], subject: 'Back online: Spotter 307 at 16101 Waverly Dr'}]};
const inBoard = (host, fn, value) => host.evaluate((element, [source, input]) => (0, eval)('(' + source + ')')(element.cosBoardRoot, input), [fn.toString(), value]);
test('Alerts tab: hidden until an Owner or IT read answers, then shows the watch in plain words', async ({page}, info) => {
  const {app} = await mountFleet(page, false, {cameraStatus: report, advancingClock: true});
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  await page.route('**/functions/v1/cos-down-alerts', r => r.request().method() === 'OPTIONS' ? r.fulfill({status: 204, headers: cors}) : r.fulfill({status: 200, headers: cors, json: answer}));
  await page.route('**/functions/v1/cos-alert-mail',r=>r.abort());
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await page.clock.fastForward(125000);
  await expect.poll(() => inBoard(host, root => !root.getElementById('tabDown').hidden), {timeout: 15000}).toBe(true);
  expect(await inBoard(host, root => root.getElementById('tabDown').textContent)).toBe('Alerts 3');
  await inBoard(host, root => root.getElementById('tabDown').click());
  await expect.poll(() => inBoard(host, root => root.getElementById('dnBody').textContent)).toContain('Keeps dropping');
  const text = await inBoard(host, root => root.getElementById('dnBody').textContent);
  for (const s of ['Dry run · emails go to valarm@', 'Current Fleet not verified · watch only', 'Down 30 times in the last 24 hours.', 'Do: Send a tech to check power and signal at the unit.', 'Email would go to office@example.com', 'Down before the watch', 'Emails, last 48 hours']) expect(text).toContain(s);
  // Most urgent first: the unit down over a day leads; the folded lists stay closed.
  expect(await inBoard(host, root => root.querySelector('.dncard h3').textContent)).toBe('Spotter 260HD');
  expect(await inBoard(host, root => [...root.querySelectorAll('.dnfold')].every(d => !d.open))).toBe(true);
});

test('Owner and IT review a contract copy, follow up and force a same-day reply in Alerts', async ({page},info)=>{
  const sent=[];
  const row={unit:'Spotter 260HD',site:'110 Sample Street, Houston, TX 77001',customer:'Demo Construction',product:'260',incident:'demo',
    primary:['customer@example.org'],keyholder:'',asOf:t(2800),started:true,checked:t(1),review:'r1',sameDay:false,
    envelope:{from:'IT@camerasonsite.com',subject:'Camera offline | Spotter 260HD',to:['customer@example.org'],cc:[],body:'The unit is offline. Reply to approve a service call.'}};
  const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST,OPTIONS'};
  const {app}=await mountFleet(page,info.project.name.toLowerCase().includes('phone'),{cameraStatus:report,advancingClock:true});
  await page.route('**/functions/v1/cos-down-alerts',r=>r.fulfill({status:r.request().method()==='OPTIONS'?204:200,headers,...(r.request().method()==='OPTIONS'?{}:{json:answer})}));
  await page.route('**/functions/v1/cos-alert-mail',r=>{
    if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});
    const b=r.request().postDataJSON(),done=json=>r.fulfill({status:200,headers,json});
    if(b.action==='mailbox')return done({connected:true});
    if(b.action==='save'){
      row.keyholder=b.keyholder;row.envelope.cc=[b.keyholder];row.review='saved';
      return done({alert:row});
    }
    if(b.action==='send'){
      sent.push(b);row.last=t(1);row.sameDay=true;row.review='after-'+sent.length;return done({sent:true});
    }
    return done({alerts:[row],history:[],held:[]});
  });
  const host=app.locator('.cos-board-host');
  await expect(host).toBeVisible();await page.clock.fastForward(125000);
  const run=(fn,v)=>inBoard(host,fn,v);
  const click=async sel=>run((root,s)=>root.querySelector(s).click(),sel);
  const ready=async sel=>expect.poll(()=>run((root,s)=>Boolean(root.querySelector(s)),sel),{timeout:15000}).toBe(true);
  await ready('#tabDown:not([hidden])');await click('#tabDown');
  await ready('.am-go');await click('.am-go');await ready('.am-address');
  expect(await run(root=>root.querySelector('.am-preview .am-primary').disabled)).toBe(true);
  await run(root=>{const input=root.querySelector('.am-address');input.value='keyholder@example.org';input.dispatchEvent(new Event('input'));});
  expect(await run(root=>root.querySelector('.am-fields').textContent)).toContain('keyholder@example.org');
  await click('.am-edit button');
  await expect.poll(()=>run(root=>root.querySelector('.am-msg').textContent)).toContain('Recipients updated');
  expect(sent).toHaveLength(0);
  await page.clock.fastForward(125000);
  expect(await run(root=>root.querySelector('.am-address').value)).toBe('keyholder@example.org');
  expect(await run(root=>root.querySelector('.am').scrollWidth<=root.querySelector('.am').clientWidth+1)).toBe(true);
  await click('.am-check input');await ready('.am-preview .am-primary:enabled');await click('.am-preview .am-primary');
  await ready('.am-go');expect(sent[0]).toMatchObject({review:'saved',confirm:true,force:false});
  expect(await run(root=>root.querySelector('.am-go').textContent)).toBe('Force follow-up');
  await click('.am-go');await click('.am-check input');await ready('.am-preview .am-primary:enabled');
  await click('.am-preview .am-primary');await ready('.am-go');expect(sent[1].force).toBe(true);
  row.sameDay=false;await click('.am-top button');
  await expect.poll(()=>run(root=>root.querySelector('.am-go').textContent)).toBe('Review follow-up');
  expect(await run(root=>root.querySelector('.am').scrollWidth<=root.querySelector('.am').clientWidth+1)).toBe(true);
});

/* James, 17 Dec 2026: "A then b". A restart sent from COS shows on the down unit's card, and once it has had its time
   and the unit is still down, the card's Do line says to send a tech. */
test('Alerts: a restart from COS shows on the card, and the Do line follows it', async ({page}) => {
  const {app} = await mountFleet(page, false, {cameraStatus: report, advancingClock: true});
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const withRestart = {...answer, restarts: [{kind: 'router', unit: 'SOLARSPOTTER 050', what: 'Router', at: t(40), sent: true, answer: 'sent', by: 'it@camerasonsite.com'},
    {kind: 'camera', unit: 'SPOTTER 307', what: 'Spotter 307 / Cam 001', at: t(60), sent: true, answer: 'sent: Succeed', by: 'jmartin@camerasonsite.com'}]};
  await page.route('**/functions/v1/cos-down-alerts', r => r.request().method() === 'OPTIONS' ? r.fulfill({status: 204, headers: cors}) : r.fulfill({status: 200, headers: cors, json: withRestart}));
  await page.route('**/functions/v1/cos-alert-mail', r => r.abort());
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await page.clock.fastForward(125000);
  await expect.poll(() => inBoard(host, root => !root.getElementById('tabDown').hidden), {timeout: 15000}).toBe(true);
  await inBoard(host, root => root.getElementById('tabDown').click());
  await expect.poll(() => inBoard(host, root => root.querySelector('.dnrestart')?.textContent || '')).toMatch(/^Router restarted from COS at \d{1,2}:\d\d [AP]M by it\.$/);
  const card = await inBoard(host, root => { const c = root.querySelector('.dnrestart').closest('.dncard'); const r = c.getBoundingClientRect(), b = root.getElementById('dnBody').getBoundingClientRect();
    return {unit: c.querySelector('h3').textContent, todo: c.querySelector('.dntodo').textContent, inside: r.left >= b.left - 1 && r.right <= b.right + 1}; });
  expect(card.unit).toBe('SOLAR SPOTTER 050');
  expect(card.todo).toMatch(/^Do: Restarted at \d{1,2}:\d\d [AP]M and still down\. A restart did not fix it: send a tech\.$/);
  expect(card.inside).toBe(true);
  // Spotter 307 came back after its restart: Down and back says so.
  expect(await inBoard(host, root => { const f = [...root.querySelectorAll('.dnfold')].find(d => /Down and back/.test(d.querySelector('summary').textContent)); f.open = true;
    return [...f.querySelectorAll('.dnrow2')].map(r => r.textContent).find(t => /SPOTTER 307/.test(t)) || ''; })).toContain('back after a restart from COS');
});

test('paused watch cannot resurrect old outages: exact Product IDs bridge HDC2 names and Fleet cards', async({page})=>{
 const ids=['19601','26901','7001','16801'];
 const fleetRows=[
   unit('SPOTTER 196',{productId:ids[0]}),
   unit('SPOTTER 269',{productId:ids[1]}),
   unit('RANGER 007',{productId:ids[2],state:'RED',online:0,offline:1,cameraList:[{name:'Ranger 007 / Cam 1',status:'offline',atSite:true}]}),
   unit('SNIPER 168',{productId:ids[3],placement:'SHOP',state:'SHOP',online:0,offline:0,cameraList:[]})
 ];
 const records=fleetRows.map((r,i)=>({productId:ids[i],recordId:'mhelp_product:'+ids[i],unitNumber:i===0?'Spotter 196HDC2':i===1?'Spotter 269HDC2':i===2?'Ranger 007':'Sniper 168',category:i<2?'Spotter HDC2':i===2?'Ranger':'Sniper 2',placement:r.placement,customer:'Fixture',uploadLifecycle:'UNFLAGGED',binding:{state:'linked',reason:null}}));
 const uploadInventory={contract:'COS_MHELP_UPLOAD_INVENTORY_V1',source:'mhelpdesk_api',countBasis:'mhelp_product_records_not_unique_physical_units',receivedAt:fresh,lastApiReadAt:fresh,sourceSha256:'a'.repeat(64),records,summary:{totalRecords:4,fieldRecords:3,shopRecords:1,unflaggedFieldRecords:3,doNotUseRecords:0,missingRecords:0}};
 const {app,state}=await mountFleet(page,false,{cameraStatus:{...report,units:fleetRows,counts:countUnits(fleetRows)},field:{...field,uploadInventory},skipInitialFieldCount:true,advancingClock:true});
 const headers={'access-control-allow-origin':'*','access-control-allow-headers':'content-type,authorization','access-control-allow-methods':'POST,OPTIONS'};
 const paused={...answer,mode:'off',standing:[],repeat:[],checking:[],down:[{unit:'Spotter 196HDC2',productId:ids[0],key:'SPOTTER:196',since:t(8400),lastCheck:t(8400),customerState:'sent'},{unit:'Spotter 269HDC2',productId:ids[1],key:'SPOTTER:269',since:t(8400),lastCheck:t(8400),customerState:'sent'},{unit:'Sniper 168',productId:ids[3],key:'SNIPER:168',since:t(8400),lastCheck:t(8400),customerState:'sent'}]};
 await page.route('**/functions/v1/cos-down-alerts',r=>r.fulfill({status:r.request().method()==='OPTIONS'?204:200,headers,...(r.request().method()==='OPTIONS'?{}:{json:paused})}));
 const host=app.locator('.cos-board-host');
 await expect.poll(()=>inBoard(host,root=>root.getElementById('inventoryNote')?.textContent)).toContain('4 total');
 await page.clock.fastForward(125000);
 await expect.poll(()=>inBoard(host,root=>root.getElementById('tabDown').textContent)).toBe('Alerts 1');
 await inBoard(host,root=>root.getElementById('tabDown').click());
 await expect.poll(()=>inBoard(host,root=>root.getElementById('dnBody').textContent)).toContain('1 field unit is down');
 const actual=await inBoard(host,root=>[...root.querySelectorAll('.dncard')].map(c=>c.querySelector('h3').textContent));
 expect(actual).toEqual(['Ranger 007']);
 const text=await inBoard(host,root=>root.getElementById('dnBody').textContent);
 expect(text).toContain('Spotter 196 · Online now');
 expect(text).toContain('Spotter 269 · Online now');
 expect(text).toContain('Sniper 168 · In the shop');
 expect(text).not.toContain('Customer emailed (dry run)');
 expect(state.errors).toEqual([]);
});

test('Fleet down card says what COS has already done: customer emailed, restart, or nothing yet', async ({page}) => {
  // Solar Spotter 050 reads Down on the board: its one camera is offline.
  const downRows = [unit('SOLAR SPOTTER 050', {state: 'RED', online: 0, offline: 1, cameraList: [{name: 'SOLAR SPOTTER 050 / Cam 1', status: 'offline', atSite: true}]}), unit('SOLAR SPOTTER 002'), unit('SPOTTER 307')];
  const {app} = await mountFleet(page, false, {cameraStatus: {...report, units: downRows, counts: countUnits(downRows)}, advancingClock: true});
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const withActions = {...answer,
    restarts: [{kind: 'router', unit: 'SOLARSPOTTER 050', what: 'Router', at: t(40), sent: true, answer: 'sent', by: 'it@camerasonsite.com'}],
    actions: {emails: [{kind: 'customer_email', product: '', unit: 'Solar Spotter 050', at: t(20), to: 1, by: 'jmartin'}], tickets: [], ticketsKnown: true, ticketChecked: {}}};
  await page.route('**/functions/v1/cos-down-alerts', r => r.request().method() === 'OPTIONS' ? r.fulfill({status: 204, headers: cors}) : r.fulfill({status: 200, headers: cors, json: withActions}));
  await page.route('**/functions/v1/cos-alert-mail', r => r.abort());
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await page.clock.fastForward(125000);
  await expect.poll(() => inBoard(host, root => !root.getElementById('tabDown').hidden), {timeout: 15000}).toBe(true);
  const chips = () => inBoard(host, root => [...root.querySelectorAll('#list .row')].filter(r => /SOLAR SPOTTER 050|Solar Spotter 050/i.test(r.querySelector('.name')?.textContent || ''))
    .flatMap(r => [...r.querySelectorAll('.done .dchip')].map(c => c.className.replace('dchip ', '') + '|' + c.textContent)));
  await expect.poll(chips, {timeout: 15000}).toHaveLength(2);
  const got = await chips();
  expect(got[0]).toMatch(/^d-done\|Customer emailed .+ · by jmartin$/);
  expect(got[1]).toMatch(/^d-done\|Router restarted from COS .+ · by it$/);
  if (process.env.SHOT_DIR) await inBoard(host, root => root.querySelector('#list .row.s-down')?.scrollIntoView({block: 'center'}));
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/done-row-' + test.info().project.name + '.png'});
  // The opened card lists the same things under What's going on.
  await inBoard(host, root => [...root.querySelectorAll('#list .row')].find(r => /050/.test(r.querySelector('.name')?.textContent || '')).click());
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('.diag .donebox li')].map(l => l.textContent))).toHaveLength(2);
  if (process.env.SHOT_DIR) { await inBoard(host, root => root.querySelector('.diag .donebox')?.scrollIntoView({block: 'center'}));
    await page.screenshot({path: process.env.SHOT_DIR + '/done-card-' + test.info().project.name + '.png'}); }
  // A down unit with nothing logged says so in plain words.
  const none = await inBoard(host, root => [...root.querySelectorAll('#list .row')].flatMap(r => [...r.querySelectorAll('.done .d-none')].map(c => c.textContent)));
  for (const line of none) expect(line).toMatch(/^Nothing logged yet: no customer email/);
});

test('110 V card: record the customer approval against the work order; solar cards have no approval box', async ({page}) => {
  const downRows = [unit('SOLAR SPOTTER 050', {state: 'RED', online: 0, offline: 1, cameraList: [{name: 'SOLAR SPOTTER 050 / Cam 1', status: 'offline', atSite: true}]}),
    unit('SPOTTER 307', {productId: '1001', state: 'RED', online: 0, offline: 1, cameraList: [{name: 'SPOTTER 307 / Cam 1', status: 'offline', atSite: true}]})];
  const {app} = await mountFleet(page, false, {cameraStatus: {...report, units: downRows, counts: countUnits(downRows)}, advancingClock: true});
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const ticket = {product: '1001', number: '4001', status: 'Open', type: '*SERVICE CALL*', created: t(60), scheduled: null};
  let approvals = [], sent = null;
  await page.route('**/functions/v1/cos-down-alerts', async r => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({status: 204, headers: cors});
    const body = r.request().postDataJSON();
    if (body.action === 'approve') { sent = body; approvals = [{id: 7, workOrder: body.workOrder, unit: body.unit, contact: body.contact, on: body.on, how: body.how, note: body.note, by: 'Synthetic Manager', at: t(0)}];
      return r.fulfill({status: 200, headers: cors, json: {saved: approvals[0]}}); }
    return r.fulfill({status: 200, headers: cors, json: {...answer, actions: {emails: [], tickets: [ticket], ticketsKnown: true, ticketChecked: {'1001': t(5)}, approvals}}});
  });
  await page.route('**/functions/v1/cos-alert-mail', r => r.abort());
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await page.clock.fastForward(125000);
  await expect.poll(() => inBoard(host, root => !root.getElementById('tabDown').hidden), {timeout: 15000}).toBe(true);
  const open = name => inBoard(host, (root, n) => [...root.querySelectorAll('#list .row')].find(r => new RegExp(n, 'i').test(r.querySelector('.name')?.textContent || ''))?.click(), name);
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#list .row .name')].map(n => n.textContent).join('|')), {timeout: 15000}).toMatch(/307/);
  await open('050');
  await expect.poll(() => inBoard(host, root => !!root.querySelector('.diag'))).toBe(true);
  expect(await inBoard(host, root => !!root.querySelector('.diag .apbox'))).toBe(false);
  await open('307');
  await expect.poll(() => inBoard(host, root => root.querySelector('.diag .apbox')?.textContent || ''), {timeout: 10000}).toMatch(/no tech goes until the customer approves/);
  await inBoard(host, root => [...root.querySelectorAll('.diag .apbox button')].find(b => /Record customer approval/.test(b.textContent)).click());
  // Saving without the details names what is missing, and sends nothing.
  await inBoard(host, root => [...root.querySelectorAll('.diag .apbox button')].find(b => /Save approval/.test(b.textContent)).click());
  await expect.poll(() => inBoard(host, root => root.querySelector('.diag .apbox .apmsg')?.textContent || '')).toMatch(/name of who approved/);
  expect(sent).toBe(null);
  await inBoard(host, root => { const set = (sel, v) => { const e = root.querySelector(sel); e.value = v; e.dispatchEvent(new Event('input', {bubbles: true})); };
    set('.diag .apbox input[aria-label="Who approved it"]', 'Sample Contact');
    [...root.querySelectorAll('.diag .apbox .aphow button')].find(b => b.textContent === 'Call').click(); });
  await inBoard(host, root => { const e = root.querySelector('.diag .apbox textarea'); e.value = 'Spoke with Sample Contact at 9:10 AM, approved the service call.'; e.dispatchEvent(new Event('input', {bubbles: true})); });
  if (process.env.SHOT_DIR) { await inBoard(host, root => root.querySelector('.diag .apbox')?.scrollIntoView({block: 'center'}));
    await page.screenshot({path: process.env.SHOT_DIR + '/approval-form-' + test.info().project.name + '.png'}); }
  await inBoard(host, root => [...root.querySelectorAll('.diag .apbox button')].find(b => /Save approval/.test(b.textContent)).click());
  await expect.poll(() => sent && sent.workOrder).toBe('4001');
  expect(sent).toMatchObject({action: 'approve', unit: 'Spotter 307', contact: 'Sample Contact', how: 'call', since: 0});
  expect(sent.on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  await expect.poll(() => inBoard(host, root => root.querySelector('.diag .apbox .apok')?.textContent || ''), {timeout: 10000}).toMatch(/Approved WO #4001 · Sample Contact · \w{3} \d+ by phone call/);
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('.diag .donebox li')].map(l => l.textContent).join('|'))).toMatch(/Customer approved WO #4001/);
  if (process.env.SHOT_DIR) { await inBoard(host, root => root.querySelector('.diag .apbox')?.scrollIntoView({block: 'center'}));
    await page.screenshot({path: process.env.SHOT_DIR + '/approval-saved-' + test.info().project.name + '.png'}); }
});

test('Up / down history: the card lists each drop, Sites flags a unit that keeps dropping', async ({page}) => {
  const downRows = [unit('SOLAR SPOTTER 050', {state: 'RED', online: 0, offline: 1, cameraList: [{name: 'SOLAR SPOTTER 050 / Cam 1', status: 'offline', atSite: true}]}), unit('SOLAR SPOTTER 002'), unit('SPOTTER 307')];
  const {app} = await mountFleet(page, false, {cameraStatus: {...report, units: downRows, counts: countUnits(downRows)}, advancingClock: true});
  const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS'};
  const o = (unit, down, up, how = up ? 'back_up' : null) => ({unit, camera: 1, name: unit, source: 'camera', down: t(down), seen: t(down - 2), up: up === null ? null : t(up), how, before: false});
  const history = {since: t(60 * 24 * 40), at: t(0), days: 30, outages: [o('SOLARSPOTTER 050', 841, null), o('SOLARSPOTTER 050', 60 * 24 * 2, 60 * 24 * 2 - 90),
    o('SOLARSPOTTER 050', 60 * 24 * 4, 60 * 24 * 4 - 30), o('SOLARSPOTTER 002', 60 * 24 * 10, 60 * 24 * 10 - 20)]};
  await page.route('**/functions/v1/cos-down-alerts', r => r.request().method() === 'OPTIONS' ? r.fulfill({status: 204, headers: cors})
    : r.fulfill({status: 200, headers: cors, json: {...answer, actions: {emails: [], tickets: [], ticketsKnown: true, ticketChecked: {}}, history}}));
  await page.route('**/functions/v1/cos-alert-mail', r => r.abort());
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await page.clock.fastForward(125000);
  await expect.poll(() => inBoard(host, root => !root.getElementById('tabDown').hidden), {timeout: 15000}).toBe(true);
  await inBoard(host, root => [...root.querySelectorAll('#list .row')].find(r => /050/.test(r.querySelector('.name')?.textContent || '')).click());
  const tile = () => inBoard(host, root => [...root.querySelectorAll('button')].find(b => /^Up \/ down history/.test(b.textContent || ''))?.textContent || '');
  await expect.poll(tile, {timeout: 15000}).toMatch(/Keeps dropping/);
  await inBoard(host, root => [...root.querySelectorAll('button')].find(b => /^Up \/ down history/.test(b.textContent || '')).click());
  const rows = () => inBoard(host, root => [...root.querySelectorAll('#cardUpDown .ud-row')].map(r => r.textContent));
  await expect.poll(rows).toHaveLength(3);
  const got = await rows();
  expect(got[0]).toMatch(/still down/);
  expect(got[1]).toMatch(/back up .+ · 1 h 30 min/);
  expect(await inBoard(host, root => root.querySelector('#cardUpDown .ud-flag')?.textContent || '')).toMatch(/^Keeps dropping: 3 drops in 7 days/);
  expect(await inBoard(host, root => root.querySelector('#cardUpDown summary .fl')?.textContent || '')).toMatch(/^3 drops in 7 days · 3 in 30 days · down 16 h( \d+ min)? in all$/);
  if (process.env.SHOT_DIR) { await inBoard(host, root => root.querySelector('#cardUpDown')?.scrollIntoView({block: 'center'}));
    await page.screenshot({path: process.env.SHOT_DIR + '/updown-card-' + test.info().project.name + '.png'}); }
  // Sites: the site is flagged, the unit row carries its history line, and Keeps dropping lists it.
  await inBoard(host, root => root.querySelector('.panel .close')?.click());
  await inBoard(host, root => root.getElementById('tabSites').click());
  await inBoard(host, root => [...root.querySelectorAll('#siteChips .chip')].find(c => /^Keeps dropping/.test(c.textContent)).click());
  await expect.poll(() => inBoard(host, root => [...root.querySelectorAll('#siteList .sitecard')].map(c => c.querySelector('.siterep')?.textContent + '|' + [...c.querySelectorAll('.shist')].map(s => s.textContent).join(',')))).toEqual([expect.stringMatching(/^Keeps dropping\|3 drops in 7 days · 3 in 30 days · down 16 h( \d+ min)? in all,1 drop in 30 days · down 20 min in all$/)]);
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/updown-sites-' + test.info().project.name + '.png'});
});
