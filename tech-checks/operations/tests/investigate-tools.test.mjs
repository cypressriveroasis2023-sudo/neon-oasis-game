import test from 'node:test';
import assert from 'node:assert/strict';
import {composeRequest, requestsFor, formProblem, daysBetween, dayLabel, clock12, groupGaps, filterCases, counts, elapsed, workingSince, glance, MAX_DAYS}
  from '../src/investigations/caseTools.ts';

const form = {site:'Inteplast Warehouse', first:'2026-12-14', last:'', from:'05:05', to:'09:40', focus:'equipment leaving', unit:''};
const mk = (id, status, title, extra={}) => ({id, status, title, revision:1, stage:'', progress:0, created_at:'2026-12-19T16:00:00Z', updated_at:'2026-12-19T17:00:00Z', ...extra});

test('a calendar day is never moved by the device time zone', () => {
  assert.equal(dayLabel('2026-12-14'), 'Mon, Dec 14, 2026');
  assert.equal(dayLabel('2027-01-01'), 'Fri, Jan 1, 2027');
  assert.equal(clock12('00:05'), '12:05 AM');
  assert.equal(clock12('12:00'), '12:00 PM');
  assert.equal(clock12('17:30'), '5:30 PM');
});

test('the form is written as plain request text', () => {
  assert.equal(composeRequest(form, '2026-12-14'),
    'Site: Inteplast Warehouse\nDate: Mon, Dec 14, 2026 (Central time)\nTime: 5:05 AM to 9:40 AM\nLook for: equipment leaving');
  const night = composeRequest({...form, from:'22:00', to:'06:00', unit:'Spotter 12'}, '2026-12-13');
  assert.match(night, /Time: 10:00 PM to 6:00 AM the next morning/);
  assert.match(night, /Unit or camera: Spotter 12/);
});

test('a date range becomes one request per day, up to a week', () => {
  assert.deepEqual(daysBetween('2026-12-30', '2027-01-02'), ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  assert.deepEqual(daysBetween('2026-12-14', '2026-12-14'), ['2026-12-14']);
  assert.deepEqual(daysBetween('2026-12-14', '2026-12-13'), []);
  assert.equal(requestsFor({...form, first:'2026-12-11', last:'2026-12-14'}).length, 4);
  assert.equal(requestsFor({...form, first:'2026-12-01', last:'2026-12-20'}).length, 0);
  assert.match(formProblem({...form, first:'2026-12-01', last:'2026-12-20'}), new RegExp('Up to ' + MAX_DAYS));
  for (const day of requestsFor({...form, first:'2026-12-11', last:'2026-12-12'})) assert.match(day, /^Site: Inteplast Warehouse/);
});

test('the form says what is missing', () => {
  assert.equal(formProblem(form), '');
  assert.match(formProblem({...form, site:' '}), /site/i);
  assert.match(formProblem({...form, first:''}), /day/i);
  assert.match(formProblem({...form, last:'2026-12-10'}), /cannot be before/);
  assert.match(formProblem({...form, from:''}), /time/i);
  assert.match(formProblem({...form, to:'05:05'}), /same/);
  assert.equal(formProblem({...form, last:'2026-12-14'}), '');
});

test('hundreds of gap lines fold into one row per camera and one line per reason', () => {
  const gaps = [];
  for (let i = 0; i < 5; i++) gaps.push('SOLARSPOTTER 053 · SS053_1 at 2026-12-14T1' + i + ':05:12.123Z — Only part of the hour was recorded (' + (10 + i) + ' of 60 minutes).');
  for (let i = 0; i < 3; i++) gaps.push('SOLARSPOTTER 053 · SS053_1 at 2026-12-14T1' + i + ':35:00Z — The camera clock disagrees.');
  gaps.push('HELIOS 002 · Helios 002 Cam 001 at 2026-12-14T11:00:00Z — No usable video came back.');
  gaps.push('Central Station event video was not available.');
  const groups = groupGaps(gaps);
  assert.equal(groups[0].camera, 'SOLARSPOTTER 053 · SS053_1');
  assert.equal(groups[0].count, 8);
  assert.equal(groups[0].reasons.length, 2);
  assert.equal(groups[0].reasons[0].count, 5);
  assert.equal(groups.length, 3);
  assert.equal(groups.reduce((n, g) => n + g.count, 0), gaps.length);
  assert.deepEqual(groupGaps([]), []);
});

test('search and filters find a case by site, title, short id or summary', () => {
  const cases = [
    mk('aaaaaaaa-1', 'ready', 'Inteplast Warehouse · Equipment leaves'),
    mk('bbbbbbbb-2', 'running', 'Blazer Clay Road', {site:'Blazer Clay Road Houston'}),
    mk('cccccccc-3', 'approved', 'Heritage', {report:{summary:'A forklift left at dawn', customer:'', monitoring:'', coverage:''}}),
    mk('dddddddd-4', 'cancelled', 'Old one'),
    mk('eeeeeeee-5', 'failed', 'Broken'),
  ];
  assert.deepEqual(filterCases(cases, 'inteplast', 'all').map(c => c.id), ['aaaaaaaa-1']);
  assert.deepEqual(filterCases(cases, 'houston', 'all').map(c => c.id), ['bbbbbbbb-2']);
  assert.deepEqual(filterCases(cases, 'forklift', 'all').map(c => c.id), ['cccccccc-3']);
  assert.deepEqual(filterCases(cases, 'cccccccc', 'all').map(c => c.id), ['cccccccc-3']);
  assert.deepEqual(filterCases(cases, '', 'needs').map(c => c.id), ['aaaaaaaa-1', 'eeeeeeee-5']);
  assert.deepEqual(filterCases(cases, '', 'working').map(c => c.id), ['bbbbbbbb-2']);
  assert.deepEqual(filterCases(cases, '', 'done').map(c => c.id), ['cccccccc-3', 'dddddddd-4']);
  assert.deepEqual(counts(cases), {all:5, needs:2, working:1, done:2});
});

test('how long a case has been working reads plainly', () => {
  const t = Date.parse('2026-12-19T18:00:00Z');
  assert.equal(elapsed('2026-12-19T17:59:50Z', t), 'just now');
  assert.equal(elapsed('2026-12-19T17:41:00Z', t), '19 min');
  assert.equal(elapsed('2026-12-19T15:50:00Z', t), '2h 10m');
  assert.equal(elapsed('2026-12-17T12:00:00Z', t), '2d 6h');
  assert.equal(elapsed('nonsense', t), '');
  assert.equal(elapsed('2026-12-19T19:00:00Z', t), '');
});

test('the at-a-glance counts come from the evidence', () => {
  const ev = (id, camera, key, event, still) => ({id, camera, key, event, still, at:'2026-12-14T11:00:00Z', seconds:5, caption:''});
  const g = glance(mk('x', 'ready', 't', {
    evidence:[ev('1','Cam A',true,'e1','u'), ev('2','Cam B',true,'e1','u'), ev('3','Cam A',true,'e2'), ev('4','Cam C',false)],
    gaps:['A · B at 2026-12-14T11:00:00Z — x', 'A · B at 2026-12-14T11:05:00Z — x'],
  }));
  assert.deepEqual(g, {moments:2, cameras:3, gapCameras:1, pictures:2});
});

import {centralParts, quickPick} from '../src/investigations/caseTools.ts';
test('quick picks use the Central clock, not the device clock', () => {
  const t = Date.parse('2026-12-19T23:59:00Z'); // 5:59 PM Central
  assert.deepEqual(centralParts(t), {date:'2026-12-19', time:'17:59'});
  assert.deepEqual(quickPick('today', t), {first:'2026-12-19', last:'', from:'00:00', to:'17:59'});
  assert.deepEqual(quickPick('yesterday', t), {first:'2026-12-18', last:'', from:'00:00', to:'23:59'});
  assert.deepEqual(quickPick('last-night', t), {first:'2026-12-18', last:'', from:'18:00', to:'06:00'});
  const late = Date.parse('2026-12-20T05:30:00Z'); // 11:30 PM Dec 19 Central
  assert.equal(centralParts(late).date, '2026-12-19');
  assert.equal(quickPick('last-night', late).first, '2026-12-18');
});

test('working time counts from the last start or resume, not the first', () => {
  const c = {created_at:'2026-12-19T23:43:00Z', started_at:'2026-12-20T17:23:15Z'};
  assert.equal(elapsed(workingSince(c), Date.parse('2026-12-20T17:30:15Z')), '7 min');
  assert.equal(workingSince({created_at:'2026-12-19T23:43:00Z'}), '2026-12-19T23:43:00Z');
  assert.equal(workingSince({created_at:'2026-12-19T23:43:00Z', started_at:'nonsense'}), '2026-12-19T23:43:00Z');
  assert.equal(workingSince({created_at:'2026-12-19T23:43:00Z', started_at:'2026-12-01T00:00:00Z'}), '2026-12-19T23:43:00Z');
});

test('the site picker matches COS sites by any words or an exact unit, and the request carries exact names', async () => {
  const {matchSites, typedUnit, sitesWindow, composeRequest} = await import('../src/investigations/caseTools.ts');
  const list = [
    {site:'Rosenberger Construction: Inteplast Warehouse · 7255 Neuhaus St, Houston, Tx, 77061', units:['SOLARSPOTTER 007','SPOTTER 101']},
    {site:'Acme · 1 Main St', units:['SOLARSPOTTER 070']},
  ];
  assert.deepEqual(matchSites(list, 'inteplast').map(s=>s.units[0]), ['SOLARSPOTTER 007']);
  assert.deepEqual(matchSites(list, '7255 neuhaus').length, 1);
  assert.deepEqual(matchSites(list, 'Solar Spotter 007').map(s=>s.site.slice(0,5)), ['Rosen']);
  assert.deepEqual(matchSites(list, 'x'), []);
  assert.equal(typedUnit(list[0], 'solarspotter 007'), 'SOLARSPOTTER 007');
  assert.equal(typedUnit(list[0], 'inteplast'), '');
  const w = sitesWindow('2026-12-14', '', Date.parse('2026-12-20T17:00:00Z'));
  assert.equal(w.end - w.begin, 86400 + 7*3600);
  assert.ok(w.begin <= Date.parse('2026-12-14T06:00:00Z')/1000);
  const future = sitesWindow('2027-01-01', '', Date.parse('2026-12-20T17:00:00Z'));
  assert.equal(future.end - future.begin, 3*86400);
  const text = composeRequest({...form, picked:list[0].site, unit:'SOLARSPOTTER 007'}, '2026-12-14');
  assert.match(text, /^COS site: Rosenberger Construction: Inteplast Warehouse · 7255 Neuhaus St, Houston, Tx, 77061$/m);
  assert.match(text, /^COS unit: SOLARSPOTTER 007$/m);
  assert.doesNotMatch(composeRequest(form, '2026-12-14'), /COS site/);
});

test('a case shows where it is on the way to a decision, and its window in short',async()=>{
  const {caseSteps,shortPeriod}=await import('../src/investigations/caseTools.ts');
  const states=c=>caseSteps(c).map(s=>s.state).join(',');
  assert.equal(states({status:'queued',stage:'Checking request',progress:0}),'now,next,next,next');
  assert.equal(states({status:'running',stage:'Saving private evidence',progress:60}),'done,now,next,next');
  assert.equal(states({status:'running',stage:'Waiting for Vision to review the evidence',progress:85}),'done,done,now,next');
  assert.equal(states({status:'queued',stage:'Waiting for Vision to review your note',progress:0}),'done,done,now,next');
  assert.equal(states({status:'needs_input',stage:'Confirm the incident location',progress:10}),'stopped,next,next,next');
  assert.equal(states({status:'failed',stage:'Collection interrupted',progress:40}),'done,stopped,next,next');
  assert.equal(states({status:'ready',stage:'Review',progress:100}),'done,done,done,now');
  assert.equal(states({status:'approved',stage:'Approved',progress:100}),'done,done,done,done');
  assert.deepEqual(caseSteps({status:'cancelled',stage:'Cancelled',progress:0}),[]);
  const at=s=>Date.parse(s)/1000;
  assert.equal(shortPeriod({begin:at('2026-10-06T10:05:00Z'),end:at('2026-10-06T14:40:00Z')}),'Tue, Oct 6 · 5:05 AM – 9:40 AM CT');
  assert.equal(shortPeriod({begin:at('2026-10-06T03:00:00Z'),end:at('2026-10-06T11:00:00Z')}),'Mon, Oct 5 · 10:00 PM – Tue, Oct 6 · 6:00 AM CT');
  assert.equal(shortPeriod({}),'');
});

test('the compiled report shows the first key moment before it plays',async()=>{
  const {compiledPoster}=await import('../src/investigations/caseTools.ts');
  assert.equal(compiledPoster([{at:'2026-10-06T10:00:00Z',still:'a'},{at:'2026-10-06T11:00:00Z',key:true,still:'c'},{at:'2026-10-06T10:30:00Z',key:true,still:'b'}]),'b');
  assert.equal(compiledPoster([{at:'2026-10-06T10:30:00Z',still:'b'},{at:'2026-10-06T10:00:00Z',still:'a'},{at:'2026-10-06T09:00:00Z'}]),'a');
  assert.equal(compiledPoster([]),undefined); assert.equal(compiledPoster(undefined),undefined);
});
