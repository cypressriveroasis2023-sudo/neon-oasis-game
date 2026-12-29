import test from 'node:test';
import assert from 'node:assert/strict';
import {centralDay, jobKind, cityOf, techName, whatOf, scrub, plain, projectJob, createSchedule, cleanName} from '../../supabase/functions/cos-mhelp-schedule/index.ts';

test('the day is the Chicago calendar day, DST days keep their real length', () => {
  assert.deepEqual(centralDay(new Date('2026-12-03T16:30:00Z')), {day: '2026-12-03', startUtc: '2026-12-03T06:00:00.000Z', endUtc: '2026-12-04T06:00:00.000Z'});
  assert.equal(centralDay(new Date('2026-12-04T03:00:00Z')).day, '2026-12-03');
  assert.equal(centralDay(new Date('2026-03-08T12:00:00Z')).endUtc, '2026-03-09T05:00:00.000Z');
});
test('job type words become a short job and a stage', () => {
  assert.deepEqual(jobKind('*SERVICE CALL SCHEDULED*'), {job: 'Service call', stage: 'scheduled'});
  assert.deepEqual(jobKind('*PICK-UP SCHEDULED*'), {job: 'Pick-up', stage: 'scheduled'});
  assert.deepEqual(jobKind('*SERVICE CALL COMPLETE*'), {job: 'Service call', stage: 'done'});
  assert.deepEqual(jobKind('*SERVICE CALL RETURN TRIP REQUIRED*'), {job: 'Service call', stage: 'return'});
  assert.deepEqual(jobKind('*MOVE UNIT(S) COMPLETE*'), {job: 'Move units', stage: 'done'});
  assert.deepEqual(jobKind('*INSTALLATION SCHEDULED*'), {job: 'Installation', stage: 'scheduled'});
});
test('city, tech and what they are doing, with no phone, email or contact', () => {
  assert.equal(cityOf('Address: 15330 Vantage Parkway E., Houston, Tx 77032\nSniper'), 'Houston');
  assert.equal(cityOf('Address: 3221 Pecos St, Fort Worth, TX 76119-5756'), 'Fort Worth');
  assert.equal(techName('Marin, Nick'), 'Nick Marin');
  assert.equal(techName('Service Team'), 'Service Team');
  assert.equal(scrub('call Maria 713-306-8211 or maria@x.com'), '');
  assert.equal(whatOf('', plain('ADDRESS:1317 Hawthorne St, Houston, TX 77006<br>CONTACT: Maria Ngo 713-306-8211<br><br>No cameras on Gate 2')), 'No cameras on Gate 2');
  assert.equal(whatOf('Pick up Nov 30th, STOP DECEMBERS', ''), 'Pick up Nov 30th, STOP DECEMBERS');
  assert.equal(whatOf('Pick up Nov 30th', 'Pick up Nov 30th.'), 'Pick up Nov 30th');
  assert.equal(whatOf('', 'Sniper 2 347 is offline again. Emailed Bridget to have her check power. Will follow up with a call.'), 'Sniper 2 347 is offline again. Emailed Bridget to have her check power.');
  assert.equal(whatOf('', 'No connection on CAM 3. Please replace the batteries. 10:56am 11/23/26 Teddy'), 'No connection on CAM 3. Please replace the batteries.');
  assert.equal(whatOf('', 'Ramiro is the new contact 832-555-1212. Check gate camera.'), 'Check gate camera.');
  assert.equal(whatOf('', 'Gate code 1234. Replace router.'), 'Replace router.');
  assert.equal(cleanName('CityZen Properties LLC - GATE CODE 8675'), 'CityZen Properties LLC');
  assert.equal(whatOf('Pick up Nov 30th, STOP DECEMBERS BILLING', 'Teddy Good Morning,'), 'Pick up Nov 30th, STOP DECEMBERS BILLING');
  assert.equal(whatOf('', '16217 NORTH FREEWAY HOUSTON 77090 RII029 Replace battery Victor 11/16/2026'), 'RII029 Replace battery');
  assert.equal(whatOf('', 'Solar spotter 023 is offline/ swap batteries, and try to move it to where it is getting sun/JM 12-3-26'), 'Solar spotter 023 is offline/ swap batteries, and try to move it to where it is getting sun');
  assert.equal(cleanName('Acme (lockbox 4411)'), 'Acme');
});
test('one job from an appointment and its ticket; deleted and hidden never show', () => {
  const names = {team: {'674685': 'Marin, Nick'}, customer: {'37123019': 'Vantage Owners'}};
  const a = {id: 9, startUTC: '2026-12-03T15:00:00+00:00', endUTC: '2026-12-03T16:00:00+00:00', teamId: 674685, ticketId: 5, isDeleted: false, isHidden: false, isAllDay: false, subject: 'x', description: ''};
  const t = {ticketId: 5, ticketNumber: 23069, subject: 'Vantage Parkway E.', summary: 'Address: 15330 Vantage Parkway E., Houston, Tx 77032\n\nSniper 2 347 is offline again', typeName: '*SERVICE CALL SCHEDULED*', statusId: 2, customerId: 37123019};
  assert.deepEqual(projectJob(a, t, names), {id: '9', start: '2026-12-03T15:00:00.000Z', end: '2026-12-03T16:00:00.000Z', allDay: false, tech: 'Nick Marin', team: '674685',
    site: 'Vantage Parkway E.', customer: 'Vantage Owners', job: 'Service call', stage: 'scheduled', what: 'Sniper 2 347 is offline again', place: 'Houston', ticket: '23069', ticketStatus: 'unverified'});
  assert.equal(projectJob({...a, isDeleted: true}, t, names), null);
  assert.equal(projectJob({...a, isHidden: true}, t, names), null);
  assert.equal(projectJob(a, {...t, statusId: 3}, names).stage, 'done');
  assert.equal(projectJob({...a, teamId: null}, null, names).tech, null);
});
test('a refresh reads only with the cron secret, only GETs at mHelpDesk, and saves the day', async () => {
  const seen = [], saved = [];
  const handler = createSchedule({
    env: n => n === 'SUPABASE_URL' ? 'https://tughscoxralhofrckvxy.supabase.co' : undefined,
    fetch: async () => new Response('{"authenticated":true}', {status: 200}),
    mhelpFetch: async (url, init) => {
      seen.push([init.method, String(url).replace('https://connect.mhelpdesk.com/api/v1.0', '')]);
      const path = new URL(url).pathname;
      if (path.endsWith('/Appointments')) return Response.json({totalRows: 2, results: [
        {id: 1, startUTC: '2026-12-03T14:00:00+00:00', endUTC: '2026-12-03T15:00:00+00:00', teamId: 7, ticketId: 5, isDeleted: false, isHidden: false},
        {id: 2, startUTC: '2026-12-03T13:00:00+00:00', endUTC: '2026-12-03T14:00:00+00:00', teamId: 7, ticketId: 6, isDeleted: true, isHidden: false}]});
      if (path.endsWith('/Tickets/5')) return Response.json({ticketId: 5, portalId: 123, subject: 'CityZen', summary: 'Gate camera down', typeName: '*SERVICE CALL SCHEDULED*', statusId: 2, customerId: 44});
      if (path.endsWith('/teams/7')) return Response.json({teamId: 7, name: 'Marin, Nick'});
      if (path.endsWith('/ticketstatus')) return Response.json([{statusId:2,displayText:'Ready for OP Review',statusText:'Open'}]);
      if (path.endsWith('/customers/44')) return Response.json({customerId: 44, name: 'CityZen Properties LLC'});
      return new Response('', {status: 404});
    },
    config: async () => ({portalId: '123'}), reconnectRequired: () => false,
    rpc: async (name, body) => { if (name === 'cos_mhelp_schedule_names') return {team: {}, customer: {}}; saved.push([name, body]); return {saved: true}; },
    now: () => new Date('2026-12-03T16:30:00Z'),
  });
  const post = (body, h = {'x-camera-cron-secret': 's'}) => handler(new Request('https://x/f', {method: 'POST', headers: {'Content-Type': 'application/json', ...h}, body}));
  assert.equal((await post('{"action":"refresh"}', {})).status, 403);
  const r = await post('{"action":"refresh"}');
  assert.equal(r.status, 200);
  assert.ok(seen.every(([m]) => m === 'GET'));
  assert.deepEqual(seen.map(s => s[1].split('?')[0]), ['/portal/123/Appointments', '/portal/123/Tickets/5', '/portal/123/teams/7', '/portal/123/customers/44', '/portal/123/ticketstatus']);
  const [name, body] = saved.at(-1);
  assert.equal(name, 'cos_mhelp_schedule_save');
  assert.equal(body.p_day, '2026-12-03');
  assert.equal(body.p_jobs.length, 1);
  assert.equal(body.p_jobs[0].tech, 'Nick Marin');
  assert.equal(body.p_jobs[0].customer, 'CityZen Properties LLC');
  assert.equal(body.p_jobs[0].ticketStatus, 'ready_ops');
  assert.equal(body.p_names.length, 2);
  assert.equal((await post('{"action":"describe"}')).status, 400);
  assert.equal((await post('{"action":"read"}', {})).status, 401);
});

test('actual status dictionary and type are independent: billing is not closed, no fallback from numeric ID', () => {
  const a={id:9,startUTC:'2026-12-03T15:00:00Z',endUTC:'2026-12-03T16:00:00Z',ticketId:5};
  const t={ticketId:5,ticketNumber:23069,typeName:'*SERVICE CALL COMPLETE*',statusId:88};
  const names={team:{},customer:{}};
  assert.equal(projectJob(a,t,names,new Map([['88','Ready for Billing']])).ticketStatus,'ready_billing');
  assert.equal(projectJob(a,t,names,new Map([['88','Ready for OP Review']])).ticketStatus,'ready_ops');
  assert.equal(projectJob(a,t,names).ticketStatus,'unverified');
  assert.equal(projectJob(a,{...t,statusId:3},names).ticketStatus,'unverified');
});
