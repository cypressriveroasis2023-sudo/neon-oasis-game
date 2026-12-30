import test from 'node:test';
import assert from 'node:assert/strict';
import { canSet, fieldSites, judge, lastChange, matchSite, readRequest, siteKey, siteName, street } from './rules.ts';
const now = Date.parse('2026-12-30T16:00:00Z');
const S = (name, address, units = ['Spotter 900']) => ({ key: siteKey(name), name, address, units });
const W = (name, address, o = {}) => ({ id: name, name, address, profile: 'Auto', devices: 4, disarmedUntil: null, ...o });
const D = { companies: ['Synthetic Monitoring'], armedMinutes: 5000, account: 'EYE0' };
const as = (site, all, choice, change = null, detail = D) => judge(site, choice, matchSite(site, all, choice?.project), detail, change, now);

test('gate codes and ladder notes never reach a name or key, and one site is one row', () => {
  assert.equal(siteName('Synthetic Rise, LLC. - GATE CODE 1234: Rise Loop'), 'Synthetic Rise, LLC.: Rise Loop');
  assert.equal(siteName('AT&T: Presidio Square Blvd *Need extension Ladder for sniper 325*'), 'AT&T: Presidio Square Blvd');
  assert.equal(siteName('Synthetic: North Gate Water Plant #2'), 'Synthetic: North Gate Water Plant #2');
  assert.equal(siteName('AT&T: Charles Rd. NEED EXTENTION LADDER'), 'AT&T: Charles Rd.');
  const list = fieldSites([{ customer: 'A: B', address: '3609 Clinton Dr, Houston, Tx, 77020 - GATE 99#', unit: 'Spotter 285 - SOLAR COMPATIBLE' }, { customer: 'A:  B', address: '', unit: 'Spotter 180' }]);
  assert.equal(list.length, 1);
  assert.deepEqual(list[0].units, ['Spotter 180', 'Spotter 285']);
  assert.ok(!JSON.stringify(list).includes('99#'));
});
test('a new phase next door is not covered by the old phase', () => {
  const all = [W('Synthetic - Rock Creek Phase I', '10240 Brewer Boulevard, Crowley, Texas')];
  assert.equal(matchSite(S('Synthetic: Rock Creek Phase II', '10201 Brewer Blvd ., Crowley, Tx, 76036'), all).site, null);
  assert.equal(matchSite(S('Synthetic: Rock Creek Phase 1', '10241 Brewer Boulevard, Crowley, TX'), all).site.name, 'Synthetic - Rock Creek Phase I');
});
test('same street matches; a tie is asked, never guessed; test sites never count', () => {
  assert.deepEqual(street('600 Key St, Brenham, TX'), { no: '600', word: 'key' });
  const two = [W('Vantage East', '15330 Vantage Parkway East, Houston'), W('Vantage West', '15330 Vantage Parkway West, Houston')];
  assert.equal(matchSite(S('OCH: Vantage East', '15330 Vantage Parkway E., Houston'), two).site.name, 'Vantage East');
  assert.equal(as(S('OCH: Vantage', '15330 Vantage Parkway, Houston'), two).code, 'unsure');
  assert.equal(matchSite(S('Shop', '9949 West Sam Houston Pkwy'), [W('Spotter Test Site', '9949 West Sam Houston Parkway North')]).site, null);
});
test('a customer warehouse is a customer; the COS warehouse is not', () => {
  assert.equal(matchSite(S('Synthetic: Yard Warehouse', '7255 Neuhaus St'), [W('Yard Warehouse', '7255 Neuhaus Avenue')]).site.name, 'Yard Warehouse');
  assert.equal(matchSite(S('Synthetic: Onsite Warehouse', '9949 West Sam Houston Pkwy'), [W('Cameras Onsite Warehouse', '9949 West Sam Houston Parkway North')]).site, null);
});
test('each way a site goes unwatched is its own problem', () => {
  const s = S('Synthetic: High School', '100 Willy Ln, Huffman, TX'), a = '100 Willy Road';
  assert.equal(as(s, [W('X', a)]).state, 'ok');
  const change = lastChange([{ action: 'ArmProfileChanged', occurred: '2026-12-09T18:42:55Z', userName: 'Synthetic Tech', description: 'Arm Profile changed from Auto to TestMode' }], 'TestMode');
  const t = as(s, [W('X', a, { profile: 'TestMode' })], undefined, change);
  assert.deepEqual([t.state, t.code, t.problem, t.changedBy], ['bad', 'testmode', 'In Watchful but in Test', 'Synthetic Tech']);
  assert.equal(as(s, [W('X', a, { profile: 'Disarmed', devices: 0 })]).code, 'no_cameras');
  assert.equal(as(s, [W('X', a, { profile: 'Disarmed' })]).code, 'disarmed');
  assert.equal(as(s, [W('X', a, { disarmedUntil: '2027-01-02T00:00:00Z' })]).code, 'disarmed_until');
  assert.equal(as(s, [W('X', a, { disarmedUntil: '2026-12-30T17:00:00Z' })]).state, 'ok');
  assert.equal(as(s, [W('X', a)], undefined, null, { ...D, armedMinutes: 0 }).code, 'no_hours');
  assert.equal(as(s, [W('X', a)], undefined, null, { ...D, companies: [] }).code, 'no_company');
  assert.equal(as(s, [W('X', a)], undefined, null, { ...D, account: null }).code, 'no_account');
  assert.equal(as(s, [W('X', a)], undefined, null, null).state, 'ask', 'an unread site is never called good');
});
test('missing: monitored is a problem, unknown is a question, not monitored is quiet', () => {
  const s = S('Synthetic: Yard', '5 Elm St'), c = status => ({ key: s.key, status, reason: 'why', by: 'x', at: '' });
  assert.equal(as(s, [], c('monitored')).state, 'bad');
  assert.equal(as(s, []).state, 'ask');
  assert.equal(as(s, [], c('not_monitored')).state, 'off');
});
test('the log only names a change that led to how the site is now', () => {
  assert.equal(lastChange([{ action: 'ArmProfileChanged', occurred: 'x', description: 'Arm Profile changed from TestMode to Auto' }], 'TestMode'), null);
  assert.equal(lastChange([], 'TestMode'), null);
});
test('only the Owner sets a site, and not monitored needs a reason', () => {
  assert.equal(readRequest({ action: 'set', key: 'a b', status: 'not_monitored', reason: '' }), null);
  assert.equal(readRequest({ action: 'set', key: 'a b', status: 'off', reason: 'long enough' }), null);
  assert.equal(readRequest({ action: 'set', key: 'A: B', status: 'monitored' }).key, 'a b');
  assert.equal(canSet({ role: 'it', active: true }), false);
  assert.equal(canSet({ role: 'owner', active: true }), true);
});
