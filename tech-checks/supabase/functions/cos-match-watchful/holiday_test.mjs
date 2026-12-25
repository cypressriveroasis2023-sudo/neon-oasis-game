// Pure rules of holiday.ts: the Watchful link from many holiday lists, the windows, and the unit's holiday state.
// Run from operations with: node --import tsx --test ../supabase/functions/cos-match-watchful/holiday_test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as Rules from './holiday.ts';

const H = Rules.unitHoliday ? Rules : Rules.default;
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
const XMAS = {label: 'christmas_newyear_2026', name: 'Christmas and New Year', status: 'approved', legacy: true, start_local: '2026-12-24T18:00:00', end_local: '2027-01-02T07:00:00', created_at: '2026-12-20T22:38:46Z'};
const MLK = {label: 'mlk', name: 'Martin Luther King Jr. Day', status: 'cancelled', legacy: false, start_local: '2027-01-17T18:00:00', end_local: '2027-01-19T07:00:00', created_at: '2026-12-24T05:33:11Z'};
const link = (label, site = 'Atlas') => ({holiday_label: label, site_label: site, send_status: 'Ready'});
const bind = (label, id = A, site = 'Atlas') => ({holiday_label: label, site_label: site, watchful_project_id: id, watchful_name: site + ' (Watchful)', confirmed: true});
const at = local => H.centralMs(local);

test('the link is read from every holiday list; a cancelled copy does not count', () => {
  assert.equal(H.pickLink([link(XMAS.label), link('mlk')], [XMAS, MLK], [bind(XMAS.label), bind('mlk', B)]).id, A);
  // The newest list that is not cancelled decides, and the others are named.
  const next = {...MLK, label: 'next', status: 'approved'};
  const p = H.pickLink([link(XMAS.label), link('next', 'New yard')], [XMAS, next], [bind(XMAS.label), bind('next', B, 'New yard')]);
  assert.equal(p.id, B); assert.deepEqual(p.others, ['Atlas (Watchful)']);
  // A list row marked Removed, an unconfirmed binding or two bindings for one site never link.
  assert.equal(H.pickLink([{...link(XMAS.label), send_status: 'Removed'}], [XMAS], [bind(XMAS.label)]).id, null);
  assert.equal(H.pickLink([link(XMAS.label)], [XMAS], [{...bind(XMAS.label), confirmed: false}]).id, null);
  assert.equal(H.pickLink([link(XMAS.label)], [XMAS], [bind(XMAS.label), bind(XMAS.label, B)]).id, null);
  // Two sites in the deciding list are never guessed between.
  const two = H.pickLink([link(XMAS.label), link(XMAS.label, 'Titan')], [XMAS], [bind(XMAS.label), bind(XMAS.label, B, 'Titan')]);
  assert.equal(two.id, null); assert.equal(two.error, 'two_sites'); assert.deepEqual(two.sites, ['Atlas', 'Titan']);
  // A list the calendar does not know (older campaigns) still counts, as before.
  assert.equal(H.pickLink([link('fixture')], [], [bind('fixture')]).id, A);
});

test('windows follow the answer and the site\'s own times, the way the camera writer times them', () => {
  assert.deepEqual(H.windowsFor(XMAS, 'closed_christmas', null), [{name: 'Christmas', start: '2026-12-24T18:00:00', end: '2026-12-26T07:00:00'}]);
  assert.deepEqual(H.windowsFor(XMAS, 'closed_both_holidays', {christmas_start_local: '2026-12-24T00:00:00', newyear_end_local: '2027-01-04T07:00:00'}).map(w => [w.start, w.end]),
    [['2026-12-24T00:00:00', '2026-12-26T07:00:00'], ['2026-12-31T18:00:00', '2027-01-04T07:00:00']]);
  assert.deepEqual(H.windowsFor(XMAS, 'closed_whole_break', {christmas_start_local: '2026-12-23T00:00:00', christmas_end_local: '2026-12-28T06:00:00'}).map(w => [w.start, w.end]),
    [['2026-12-23T00:00:00', '2027-01-02T07:00:00']]);
  assert.deepEqual(H.windowsFor(XMAS, 'normal', null), []);
  const cal = {...MLK, status: 'approved'};
  assert.deepEqual(H.windowsFor(cal, 'closed', null), [{name: cal.name, start: cal.start_local, end: cal.end_local}]);
  // Central time with summer time.
  assert.equal(new Date(at('2026-12-24T18:00:00')).toISOString(), '2026-12-25T00:00:00.000Z');
  assert.equal(new Date(at('2027-07-04T18:00:00')).toISOString(), '2027-07-04T23:00:00.000Z');
});

const CAM = {id: 296, device_name: 'SS019_1', device_model: 'ALI-PB50-LUAIS-D', activation_state: 'active'};
const REC = {id: 900, device_name: 'Spotter 219 Recorder', device_model: 'ALI-NR080F-1', activation_state: 'active'};
const plan = (over = {}) => ({holiday_label: XMAS.label, camera_device_id: 296, rule_path: H.CAMERA_PLAN, applied_at: '2026-12-24T18:07:06Z', applied_verified: true, restored_at: null, ...over});
function input(now, over = {}) {
  return {now: at(now), unit: 'SOLARSPOTTER 019', links: [link(XMAS.label), link('mlk')], holidays: [XMAS, MLK],
    choices: [{holiday_label: XMAS.label, site_label: 'Atlas', choice: 'closed_both_holidays', responded_at: '2026-12-18T15:40:00Z', response_source: 'google_form'}],
    windows: [{holiday_label: XMAS.label, site_label: 'Atlas', christmas_start_local: '2026-12-24T00:00:00'}], bindings: [bind(XMAS.label)],
    plans: [plan(), {...plan(), rule_path: '/LAPI/V1.0/Channel/0/Smart/SmartRule/IntrosionZone', applied_at: '2026-12-10T16:47:00Z'}],
    events: [], devices: [CAM, {...CAM, id: 297, device_name: 'SS019_2'}],
    normal: [{holiday_label: XMAS.label, site_label: 'Atlas', armed_by_day: {0: ['00:00:00-23:59:59'], 1: ['00:00:00-07:00:00', '18:00:00-23:59:59'], 2: [], 3: [], 4: [], 5: [], 6: ['00:00:00-23:59:59']}}],
    watchfulEvents: [{holiday_label: XMAS.label, site_label: 'Atlas', event_name: 'COS Holiday - Christmas', start_local: '2026-12-24T00:00:00.000Z', end_local: '2026-12-26T07:00:00.000Z', action: 'kept', observed_at: '2026-12-24T18:20:07Z'}],
    ...over};
}

test('a camera on the 24-hour plan during its window is "on"; Match holds every camera of the unit', () => {
  const h = H.unitHoliday(input('2026-12-24T12:14:00'));
  assert.equal(h.state, 'on'); assert.equal(h.paused, true); assert.equal(h.current, 0); assert.equal(h.next, 1);
  assert.equal(h.choice_text, 'Closed for Christmas and New Year');
  assert.deepEqual(h.cameras.map(c => [c.name, c.on, c.verified]), [['SS019_1', true, true]]);   // the 10 Dec intrusion-rule row is not a plan
  assert.equal(h.others, 1);
  assert.match(h.hold_note, /until Sat, Dec 26, 7:00 AM/);
  assert.equal(h.normal[0], 'Mon 00:00–07:00, 18:00–24:00');
  assert.deepEqual(h.watchful_entries.map(e => e.name), ['COS Holiday - Christmas']);
  assert.ok(H.holdFor(h, 296)); assert.ok(H.holdFor(h, 297));
});

test('before, between, after and late', () => {
  const none = {plans: []};
  const soon = H.unitHoliday(input('2026-12-22T12:00:00', none));
  assert.equal(soon.state, 'soon'); assert.equal(soon.paused, false); assert.equal(H.holdFor(soon, 296), null);
  assert.equal(H.unitHoliday(input('2026-12-23T23:45:00', none)).state, 'starting');
  assert.equal(H.unitHoliday(input('2026-12-24T03:00:00', none)).state, 'due');
  const back = plan({restored_at: '2026-12-26T13:05:00Z'});
  assert.equal(H.unitHoliday(input('2026-12-27T12:00:00', {plans: [back]})).state, 'between');
  assert.equal(H.unitHoliday(input('2026-12-30T12:00:00', {plans: [back]})).state, 'soon');
  // closed for Christmas only: back to normal shows for 12 hours, then nothing.
  const xmasOnly = {plans: [back], choices: [{holiday_label: XMAS.label, site_label: 'Atlas', choice: 'closed_christmas'}]};
  assert.equal(H.unitHoliday(input('2026-12-26T09:00:00', xmasOnly)).state, 'back');
  assert.equal(H.unitHoliday(input('2026-12-27T09:00:00', xmasOnly)), null);
  // Still on 24 hours after its end: going back now, then late (Match holds only that camera).
  const stuck = {choices: xmasOnly.choices};
  assert.equal(H.unitHoliday(input('2026-12-26T07:20:00', stuck)).state, 'ending');
  const late = H.unitHoliday(input('2026-12-26T10:00:00', stuck));
  assert.equal(late.state, 'late'); assert.equal(late.paused, false);
  assert.ok(H.holdFor(late, 296)); assert.equal(H.holdFor(late, 297), null);
  // No change: nothing to show, nothing held.
  assert.equal(H.unitHoliday(input('2026-12-24T12:00:00', {plans: [], choices: [{holiday_label: XMAS.label, site_label: 'Atlas', choice: 'normal'}]})), null);
});

test('recorder channels and hand units', () => {
  const rec = H.unitHoliday(input('2026-12-24T12:14:00', {unit: 'SPOTTER 219', devices: [REC],
    plans: [plan({camera_device_id: 900, rule_path: '/LAPI/V1.0/Channels/3/Smart/IntrusionDetection/WeekPlan'}),
      plan({camera_device_id: 900, rule_path: '/LAPI/V1.0/Channels/3/Smart/IntrusionDetection'})]}));
  assert.deepEqual(rec.cameras.map(c => [c.name, c.recorder]), [['Spotter 219 Recorder · camera 3', true]]);
  const hand = H.unitHoliday(input('2026-12-24T12:14:00', {unit: 'SNIPER 245', plans: [], devices: []}));
  assert.equal(hand.state, 'hand'); assert.equal(hand.hand, true);
});
