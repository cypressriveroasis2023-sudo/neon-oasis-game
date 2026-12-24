// Holiday calendar helpers (20 Dec 2026, James: "an area with a calendar where we can set holidays through out the year").
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {usHolidays, nextHoliday, defaultsFor, monthGrid, moveMonth, windowDays, phaseOf, choiceWords, timeWords} from '../src/holidayCalModel.ts';
import {approvedToolGroups} from '../src/approvedCosNavigation.ts';
import {readWorkspaceRoute, workspaceHash, workspaceLabel} from '../src/workspaceNavigation.ts';

test('US holiday dates', () => {
  const y = Object.fromEntries(usHolidays(2027).map(h => [h.name, h.date]));
  assert.equal(y['Martin Luther King Jr. Day'], '2027-01-18');
  assert.equal(y["Presidents' Day"], '2027-02-15');
  assert.equal(y['Good Friday'], '2027-03-26');
  assert.equal(y['Memorial Day'], '2027-05-31');
  assert.equal(y['Labor Day'], '2027-09-06');
  assert.equal(y.Thanksgiving, '2027-11-25');
  assert.equal(nextHoliday('Christmas', '2026-12-26'), '2027-12-25');
  // James, 23 Dec 2026: "a huge list of all the national holidays". Every federal holiday and the common closing days, in date order.
  assert.equal(y.Juneteenth, '2027-06-19');
  assert.equal(y['Columbus Day'], '2027-10-11');
  assert.equal(y['Veterans Day'], '2027-11-11');
  assert.equal(y['Day after Thanksgiving'], '2027-11-26');
  assert.equal(y.Easter, '2027-03-28');
  const dates = usHolidays(2027).map(h => h.date);
  assert.equal(dates.length, 16);
  assert.deepEqual(dates, [...dates].sort());
});

test('a holiday that asks by text says texts, an email holiday says emails as before', () => {
  const h = {label: 'x', name: 'Memorial Day', holiday_date: '2027-05-31', start_local: '2027-05-30T18:00:00', end_local: '2027-06-01T07:00:00', send_on: '2027-05-10', reminder_on: '2027-05-24', answer_by: '2027-05-26',
    status: 'approved', legacy: false, cameras_on: true, prepared_at: 'x', notified_ready_at: null, approved_by: null, approved_at: 'x', sent_at: null, reminded_at: null, apply_report_at: null, restore_report_at: null, window_text: '', notes: null};
  assert.match(phaseOf({...h, channel: 'text'}, '2027-05-01').next, /^Form texts go out Mon May 10/);
  assert.match(phaseOf(h, '2027-05-01').next, /^Form emails go out Mon May 10/);
  assert.equal(phaseOf({...h, channel: 'text', sent_at: 'x'}, '2027-05-12').word, 'Texts sent');
  assert.equal(phaseOf({...h, sent_at: 'x'}, '2027-05-12').word, 'Emails sent');
  assert.match(phaseOf({...h, channel: 'text', status: 'planned', prepared_at: null}, '2027-05-01').next, /builds the site list/);
});

test('standard times and email dates match the server rules', () => {
  assert.deepEqual(defaultsFor('2027-05-31', '2027-01-01'), {start_local: '2027-05-30T18:00:00', end_local: '2027-06-01T07:00:00', send_on: '2027-05-10', reminder_on: '2027-05-24', answer_by: '2027-05-26'});
  const late = defaultsFor('2027-01-18', '2026-12-30');
  assert.equal(late.send_on, '2026-12-30');
  const server = readFileSync(new URL('../../supabase/functions/holiday-cal/rules.ts', import.meta.url), 'utf8');
  for (const bit of ['addDays(day, -21)', 'addDays(day, -7)', 'addDays(day, -5)', 'T18:00:00', 'T07:00:00']) assert.ok(server.includes(bit), bit);
});

test('month grid, window days and words', () => {
  const g = monthGrid('2027-05');
  assert.equal(g[0], '2027-04-25'); assert.equal(g.length % 7, 0); assert.ok(g.includes('2027-05-31'));
  assert.equal(moveMonth('2027-01', -1), '2026-12');
  assert.deepEqual(windowDays({start_local: '2027-05-30T18:00:00', end_local: '2027-06-01T07:00:00'}), ['2027-05-30', '2027-05-31', '2027-06-01']);
  assert.equal(timeWords('2027-05-30T18:00:00'), 'Sun May 30, 6:00 PM');
});

const h = {label: 'memorial_day_2027', name: 'Memorial Day', holiday_date: '2027-05-31', start_local: '2027-05-30T18:00:00', end_local: '2027-06-01T07:00:00',
  send_on: '2027-05-10', reminder_on: '2027-05-24', answer_by: '2027-05-26', status: 'planned', legacy: false, cameras_on: true, prepared_at: null, notified_ready_at: null,
  approved_by: null, approved_at: null, sent_at: null, reminded_at: null, apply_report_at: null, restore_report_at: null, window_text: '', notes: null,
  counts: {sites: 80, sent: 0, left_out: 3, answered: 0, waiting: 80, closed: 0, normal: 0, own_times: 0}};

test('what James sees at each stage', () => {
  assert.equal(phaseOf(h, '2027-04-01').word, 'Planned');
  assert.equal(phaseOf({...h, prepared_at: 'x'}, '2027-05-09').word, 'Needs your OK');
  assert.match(phaseOf({...h, prepared_at: 'x'}, '2027-05-09').next, /nothing goes to customers/);
  assert.equal(phaseOf({...h, status: 'approved'}, '2027-05-01').word, 'Approved');
  assert.equal(phaseOf({...h, status: 'approved', sent_at: 'x'}, '2027-05-20').word, 'Emails sent');
  assert.equal(phaseOf({...h, status: 'approved', sent_at: 'x'}, '2027-05-31').word, 'Under way');
  assert.equal(phaseOf({...h, legacy: true}, '2026-12-20').word, 'Running');
  assert.equal(choiceWords({site: 's', status: 'sent', contacts: [], sent_at: 'x', note: null, units: [], answer: null, own: null, watchful: null, cameras: null}), 'Waiting');
  assert.equal(choiceWords({site: 's', status: 'sent', contacts: [], sent_at: 'x', note: null, units: [], answer: {choice: 'closed', text: '', by: null, email: null, at: ''}, own: {start: 'a', end: 'b'}, watchful: null, cameras: null}), 'Own times');
});

test('Holiday calendar is in More > In use, after the Watchful setup check, and routable', () => {
  assert.equal(approvedToolGroups[0].items[0], 'Watchful setup check');
  assert.equal(approvedToolGroups[0].items[1], 'Holidays');
  assert.equal(workspaceLabel('Holidays'), 'Holiday calendar');
  assert.equal(readWorkspaceRoute(workspaceHash({workspace: 'Holidays', jobId: '', detail: false})).workspace, 'Holidays');
});

test('a holiday on Christmas days, or too soon, cannot be saved; a late add is flagged', async () => {
  const {formProblem, lateAdd} = await import('../src/holidayCalModel.ts');
  const xmas = {label: 'christmas_newyear_2026', name: 'Christmas and New Year', status: 'approved', start_local: '2026-12-24T18:00:00', end_local: '2027-01-02T07:00:00'};
  const eve = {name: 'Christmas Eve', holiday_date: '2026-12-24', start_local: '2026-12-23T18:00', end_local: '2026-12-25T07:00', send_on: '2026-12-20'};
  assert.match(formProblem(eve, [xmas], '2026-12-20'), /Too soon/);
  assert.match(formProblem({...eve, holiday_date: '2026-12-31', start_local: '2026-12-30T18:00', end_local: '2027-01-01T07:00'}, [xmas], '2026-12-20'), /overlap Christmas and New Year/);
  const mlk = {name: 'MLK', holiday_date: '2027-01-18', start_local: '2027-01-17T18:00:00', end_local: '2027-01-19T07:00:00', send_on: '2026-12-28'};
  assert.equal(formProblem(mlk, [xmas], '2026-12-20'), null);
  assert.equal(formProblem({...mlk, label: 'mlk'}, [xmas, {...mlk, label: 'mlk', status: 'planned'}], '2026-12-20'), null);
  assert.equal(lateAdd({holiday_date: '2027-01-02', send_on: '2026-12-20'}, '2026-12-20'), true);
  assert.equal(lateAdd(mlk, '2026-12-20'), false);
});

test('a practice run reads as a checklist: what is done, what is happening now, what comes next', async () => {
  const {practiceRows, shiftLocal, phaseOf} = await import('../src/holidayCalModel.ts');
  const h = {label: 'practice_x', name: 'Practice Dec 24, 12:05 AM', practice: true, channel: 'text', holiday_date: '2026-12-24', start_local: '2026-12-24T00:35:00', end_local: '2026-12-24T01:20:00',
    send_on: '2026-12-24', reminder_on: '2026-12-24', answer_by: '2026-12-24', status: 'planned', legacy: false, cameras_on: true, prepared_at: 'x', notified_ready_at: null, approved_by: null, approved_at: null,
    sent_at: null, reminded_at: null, apply_report_at: null, restore_report_at: null, window_text: '', notes: null};
  const site = {site: 'Helios 012 - COS Shop Test', status: 'ready', contacts: [], sent_at: null, note: null, units: ['HELIOS 012'], answer: null, own: null, watchful: null, cameras: null};
  assert.equal(shiftLocal('2026-12-24T00:20:00', -30), '2026-12-23T23:50:00');
  assert.deepEqual(phaseOf(h, '2026-12-24').word, 'Practice');
  assert.match(phaseOf(h, '2026-12-24').next, /No customer is contacted/);
  // Not started: nothing is done and nothing is "now".
  const before = practiceRows(h, site);
  assert.deepEqual(before.map(r => r.what), ['Text to your phone', 'Your answer', 'Watchful', 'Cameras on 24-hour', 'Cameras back to normal', 'Reports in your email', 'Practice closed']);
  assert.ok(before.every(r => r.state === 'wait'));
  // Started and texted: the answer is the step in hand.
  const run = {...h, status: 'approved', sent_at: 'x'}, texted = {...site, status: 'sent', sent_at: 'x'};
  assert.deepEqual(practiceRows(run, texted).map(r => r.state), ['done', 'now', 'wait', 'wait', 'wait', 'wait', 'wait']);
  assert.equal(phaseOf(run, '2026-12-24').word, 'Practice running');
  assert.match(phaseOf(run, '2026-12-24').next, /Thu Dec 24, 12:05 AM .* Thu Dec 24, 12:50 AM/, 'the cameras switch half an hour before each end of the window');
  // Answered Closed, Watchful set, cameras on: putting them back is next.
  const closed = {...texted, answer: {choice: 'closed', text: 'Closed for the holiday window', by: null, email: null, at: 'x'}, watchful: {action: 'added', at: 'x'}, cameras: {total: 3, on: 3, back: 0}};
  const mid = practiceRows({...run, apply_report_at: 'x'}, closed);
  assert.deepEqual(mid.map(r => r.state), ['done', 'done', 'done', 'done', 'now', 'wait', 'wait']);
  assert.match(mid[3].note, /3 of 3 cameras switched/);
  // Two of three cameras on is not "done".
  assert.equal(practiceRows(run, {...closed, cameras: {total: 3, on: 2, back: 0}})[3].state, 'now');
  // Finished.
  const end = practiceRows({...run, status: 'done', apply_report_at: 'x', restore_report_at: 'x'}, {...closed, cameras: {total: 3, on: 3, back: 3}});
  assert.ok(end.every(r => r.state === 'done'));
  assert.equal(phaseOf({...run, status: 'done'}, '2026-12-24').word, 'Practice done');
  // Answered No change: there is nothing to switch, and it says so.
  const normal = practiceRows(run, {...texted, answer: {choice: 'normal', text: 'No change', by: null, email: null, at: 'x'}});
  assert.deepEqual(normal.map(r => r.what), ['Text to your phone', 'Your answer', 'Nothing to switch', 'Practice closed']);
  // An ordinary holiday's words are unchanged.
  assert.equal(phaseOf({...h, practice: false}, '2026-12-24').word, 'Needs your OK');
});

test('camera schedule counts: problems, waiting, on now, back and by hand, with every camera behind each', async()=>{
  const {scheduleBoard,scheduleFirst}=await import('../src/holidayCalModel.ts');
  const cam=(o)=>({unit:'SPOTTER 001',name:null,port:1400,channel:0,on_at:null,on_ok:false,back_at:null,back_ok:false,error:null,...o});
  const site=(o)=>({site:'Site',status:'sent',contacts:[],sent_at:null,note:null,units:['SPOTTER 001'],answer:{choice:'closed',text:'',by:null,email:null,at:''},own:null,watchful:null,cameras:null,...o});
  // A server without the list shows nothing, never zeros.
  assert.equal(scheduleBoard([site({})]),null);
  const g=scheduleBoard([
    site({site:'A',cams:[cam({name:'A Cam 1'}),cam({name:'A Cam 2',on_at:'2026-12-24T18:31:00Z',on_ok:true}),cam({name:'A Cam 3',on_at:'2026-12-24T18:31:00Z',on_ok:true,back_at:'2026-12-24T19:16:00Z',back_ok:true})]}),
    site({site:'B',cams:[cam({name:'B Cam 1',on_at:'2026-12-24T18:31:00Z'}),cam({name:'B Cam 2',on_at:'2026-12-24T18:31:00Z',on_ok:true,back_at:'2026-12-24T19:16:00Z',error:'timed out'}),cam({name:'B Cam 3',error:'login failed'}),cam({channel:2})]}),
    site({site:'C',units:['SNIPER 300'],cams:[]}),
    site({site:'D',answer:{choice:'normal',text:'',by:null,email:null,at:''},cams:[cam({name:'D Cam 1'}),cam({name:'D Cam 2',error:'old error'})]}),
    site({site:'E',answer:null,cams:[cam({name:'E Cam 1'})]})]);
  const n=Object.fromEntries(g.map(x=>[x.key,x.rows.length]));
  assert.deepEqual(n,{problem:3,wait:2,on:1,back:1,hand:1});
  assert.deepEqual(g.map(x=>x.key),['problem','wait','on','back','hand']);
  assert.equal(scheduleFirst(g),'problem');
  const by=k=>g.find(x=>x.key===k).rows;
  assert.match(by('on')[0].line,/On 24-hour since Dec 24, 12:31 PM/);
  assert.match(by('back')[0].line,/Back on its normal schedule Dec 24, 1:16 PM/);
  assert.match(by('problem').find(r=>r.cam==='B Cam 2').line,/did not read back normal\. timed out/);
  assert.match(by('problem').find(r=>r.cam==='B Cam 3').line,/Could not be switched: login failed/);
  assert.equal(by('wait').find(r=>r.site==='B').cam,'SPOTTER 001 port 1400 ch 2');
  assert.equal(by('hand')[0].unit,'SNIPER 300');
  // A site on its normal schedule, or with no answer, puts no camera in any group.
  assert.ok(g.every(x=>x.rows.every(r=>r.site!=='D'&&r.site!=='E')));
  assert.equal(scheduleFirst(scheduleBoard([site({cams:[cam({})]})])),'wait');
});
