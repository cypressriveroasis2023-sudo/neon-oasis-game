import {test, expect} from '@playwright/test';
import {mountFleet, fresh} from './fleet-dashboard-fixtures.mjs';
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
  const host = app.locator('.cos-board-host');
  await expect(host).toBeVisible();
  await page.clock.fastForward(125000);
  await expect.poll(() => inBoard(host, root => !root.getElementById('tabDown').hidden), {timeout: 15000}).toBe(true);
  expect(await inBoard(host, root => root.getElementById('tabDown').textContent)).toBe('Alerts 3');
  await inBoard(host, root => root.getElementById('tabDown').click());
  await expect.poll(() => inBoard(host, root => root.getElementById('dnBody').textContent)).toContain('Keeps dropping');
  const text = await inBoard(host, root => root.getElementById('dnBody').textContent);
  for (const s of ['Dry run · emails go to valarm@', 'things need you', 'Down 30 times in the last 24 hours.', 'Do: Send a tech to check power and signal at the unit.', 'Email would go to office@example.com', 'Down before the watch', 'Emails, last 48 hours']) expect(text).toContain(s);
  // Most urgent first: the unit down over a day leads; the folded lists stay closed.
  expect(await inBoard(host, root => root.querySelector('.dncard h3').textContent)).toBe('Spotter 260HD');
  expect(await inBoard(host, root => [...root.querySelectorAll('.dnfold')].every(d => !d.open))).toBe(true);
});
