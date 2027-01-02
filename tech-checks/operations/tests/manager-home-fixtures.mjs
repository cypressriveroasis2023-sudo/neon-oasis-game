// Home, the manager view (31 Dec 2026): what the other COS servers answer in its tests. Every name and number is made up.
import {manager, mount as mountHost, unit, reportOf} from './manager-view-fixtures.mjs';
import {fresh, now} from './fleet-dashboard-fixtures.mjs';

const ago = h => new Date(now - h * 3600e3).toISOString();
const down = (name, hours, site) => unit(name, {state: 'RED', online: 0, offline: 1, site, lastOnlineAt: ago(hours),
  cameraList: [{name: name + ' / Cam 1', status: 'offline', atSite: true, lastOnlineAt: ago(hours)}]});
export const feed = () => reportOf([
  unit('HELIOS 001'), unit('SPOTTER 010'), unit('SPOTTER 011'), unit('SPOTTER 012'),
  down('SPOTTER 002', 150, 'Fixture depot'), down('SNIPER 040', 70, 'Fixture yard north'), down('RANGER 005', 0.5, 'Fixture gate'),
  unit('SNIPER 101', {placement: 'SHOP', site: null, source: 'ip_check'}),
]);
let id = 500;
const cam = (u, n, verdict, extra = {}) => ({id: ++id, unit: u, camera: u + ' / Cam ' + n, placement: 'FIELD', customer: 'Fixture customer', verdict, reason: verdict === 'green' ? 'Recorded all day' : 'Nothing recorded',
  recordedS: verdict === 'green' ? 86400 : 0, motion: 0, weekOld: true, totalMb: 120000, freeMb: 2000, recorder: false, at: fresh, daysHeld: 9, cause: null, found: null, nights: null, storageUnread: false, fix: null, loweredAt: null, todo: null, ...extra});
export const sdReport = () => ({day: '2026-10-05', checkedAt: fresh, mailed: true, counts: {}, followups: true, scheduled: [], schedule: null, cards: null, cameras: [
  cam('SPOTTER 010', 1, 'green'),
  cam('SPOTTER 021', 1, 'red', {nights: 3, recorder: true, todo: 'Send a tech to the recorder.', fix: {state: 'physical', note: null, why: 'COS restarted the recorder at 7:01 AM. It is still not recording.', restartedAt: fresh, at: fresh}}),
  cam('RANGER 022', 1, 'login', {nights: 21, reason: 'COS could not get in', todo: 'Have IT fix the camera login, or send a tech.', fix: {state: 'physical', note: null, why: 'COS has not been able to get into this camera for 21 nights in a row.', restartedAt: null, at: fresh}}),
  cam('SPOTTER 023', 1, 'red', {nights: 2, fix: {state: 'fixed', note: 'COS restarted it and it records again.', why: null, restartedAt: fresh, at: fresh}}),
  cam('SPOTTER 023', 2, 'red', {nights: 2, fix: {state: 'fixed', note: 'COS restarted it and it records again.', why: null, restartedAt: fresh, at: fresh}}),
  cam('SOLAR SPOTTER 024', 1, 'red', {nights: 1, fix: {state: 'fixed', note: 'COS checked again and it is recording.', why: null, restartedAt: null, at: fresh}}),
]});
export const CASE = {id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', title: 'Fixture gate case', revision: 2, status: 'needs_input', stage: 'Waiting', progress: 5, created_at: ago(5), updated_at: ago(4), question: 'Which gate?'};

/** Answers for Home's reads. `state.writes` collects anything that was not a plain read: there must be none. */
export function answers({cases = [CASE], sd = sdReport(), sdStatus = 200, pos = [], fieldJobs, walkTests = null, state = {writes: []}} = {}) {
  const extra = async (route, url, headers) => {
    const fn = url.pathname.split('/functions/v1/')[1] || '';
    if (!['cos-sd-check', 'cos-investigations', 'holiday-cal', 'cos-fix-list', 'cos-work-desk', 'cos-text-blast', 'cos-down-alerts', 'cos-camera-wall', 'cos-nvr-pictures', 'cos-camera-pulse', 'cos-router-details', 'cos-field-jobs', 'cos-walk-test'].includes(fn)) return false;
    if (route.request().method() === 'OPTIONS') { await route.fulfill({status: 204, headers}); return true; }
    const body = route.request().postDataJSON() || {};
    const read = ['read', 'list', 'jobs', 'pos', 'day_all', 'replies', 'status', 'setup', 'recons', 'avigs', 'nvrs', 'trackers', 'updown', 'wep_health', 'unit_swaps'].includes(body.action);
    if (!read) state.writes.push(fn + ':' + body.action);
    if (fn === 'cos-sd-check' && body.action === 'read') await route.fulfill(sdStatus === 200 ? {headers, json: sd} : {status: sdStatus, headers, json: {error: 'down'}});
    else if (fn === 'cos-investigations' && body.action === 'list') await route.fulfill({headers, json: {cases}});
    else if (fn === 'holiday-cal' && body.action === 'list') await route.fulfill({headers, json: {ok: true, today: '2026-10-06', holidays: []}});
    else if (fn === 'cos-fix-list') await route.fulfill({headers, json: {contract: 'COS_FIX_LIST_V1', mhelpHolds: [], recent: []}});
    else if (fn === 'cos-work-desk') await route.fulfill({headers, json: body.action === 'jobs' ? {ok: true, today: '2026-10-06', role: 'owner', jobs: [], techs: []} : body.action === 'day_all' ? {ok: true, day: '2026-10-06', people: state.people ?? []} : {ok: true, role: 'owner', pos}});
    // Field jobs: not there (404) unless a test hands in its own answerer.
    else if (fn === 'cos-field-jobs' && fieldJobs) { const r = await fieldJobs(body); await route.fulfill({status: r.status, headers, json: r.body}); }
    else if (fn === 'cos-walk-test' && walkTests) { const r = await walkTests(body); await route.fulfill({status: r.status, headers, json: r.body}); }
    else await route.fulfill({status: 404, headers, json: {}});
    return true;
  };
  return {extra, state};
}
const job = (id, ticket, stage, ticketStatus) => ({id, start: new Date(now - 3600e3).toISOString(), end: new Date(now + 3600e3).toISOString(), allDay: false, tech: 'Avery Fixture', site: 'Fixture customer', customer: null, job: 'Service call', stage, what: null, place: null, ticket, ticketStatus});
export const schedule = () => ({contract: 'cos-mhelp-schedule-v1', day: '2026-10-06', readAt: new Date(now).toISOString(), lastAttemptAt: new Date(now).toISOString(), lastReason: null, jobs: [job('9001', '7101', 'scheduled', 'open'), job('9002', '7102', 'done', 'closed')]});
/** The manager fixture with a clear handoff check, so Home has every source it reads. */
export const homeManager = () => ({...manager(), gaps: {mode: 'enforce', on_truck_without_handoff: [], loaded_without_handoff: [], handoffs_not_finished: []}});
export async function mountHome(page, options = {}, managerFixture = homeManager()) {
  const a = answers(options);
  const got = await mountHost(page, {manager: managerFixture, home: !options.fleetFirst, extra: a.extra, schedule: options.schedule === undefined ? schedule() : options.schedule}, options.feed || feed());
  return {...got, state: a.state};
}
