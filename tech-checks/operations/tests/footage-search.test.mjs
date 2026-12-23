import test from 'node:test';
import assert from 'node:assert/strict';
import {footageAddress, footageCustomer, footageSource, footageSuggestions, footageUnitKey, footageUnitMatches} from '../src/footageSearch.ts';
import {alarmWindow, pickSite, siteAlarms, incidentReviewUrl} from '../../supabase/functions/cos-camera-desk/alarms.ts';
import {cameraFailure} from '../../supabase/functions/cos-camera-desk/errors.ts';

const unit = (overrides = {}) => ({id:'one',name:'Spotter 023',k:'SPOTTER 023',site:'Example Builder - Elm Road',fam:'Alibi',u:{s:'v'},mh:{rec:{place:'field',cust:'Example Builder Southwest',addr:'1234 Elm Road, Houston, TX'}},...overrides});
test('customer, site, address and separate search words discover the existing unit', () => {
  const v=unit();
  assert.equal(footageCustomer(v),'Example Builder Southwest');
  assert.equal(footageAddress(v),'1234 Elm Road, Houston, TX');
  for(const query of ['Example Southwest','Elm Road','1234 Elm','Elm Example','Spotter 23']) assert.equal(footageUnitMatches(v,query),true,query);
  assert.equal(footageUnitMatches(v,'unrelated customer'),false);
  assert.equal(footageUnitMatches(unit({site:'Project Alpha'}),'Example Elm'),true,'words can match customer and street in different fields');
  assert.equal(footageUnitKey('SS 023'),footageUnitKey('Solar Spotter 23'));
  assert.notEqual(footageUnitKey('Solar Spotter 023'),footageUnitKey('Spotter 023'));
  assert.notEqual(footageUnitKey('Spotter 023.1'),footageUnitKey('Spotter 231'));
});
test('suggestions expose source availability and retain all units for a customer', () => {
  const rows=[unit(),unit({id:'two',name:'Sniper 014',k:'SNIPER014',fam:'Avigilon',u:{s:'a'}}),unit({id:'three',name:'Recon 003',k:'RECON003',fam:'Recon II',u:{s:'r'}})];
  const suggestions=footageSuggestions(rows,'Example');
  assert.equal(suggestions.find(x=>'cust' in x).units.length,3);
  assert.deepEqual(rows.map(footageSource),['Camera recordings','Avigilon','Reconeyez']);
  assert.equal(footageSource(unit({mhOnly:true})),'Camera record not linked');
});
test('a unit-shaped query never borrows another family, number or decimal suffix', () => {
  const solar=unit({id:'solar',name:'Solar Spotter 023',k:'SOLARSPOTTER023'});
  assert.equal(footageUnitMatches(solar,'Spotter 023'),false);
  assert.deepEqual(footageSuggestions([solar],'Spotter 023'),[]);
  assert.equal(footageUnitMatches(solar,'SS 23'),true);
  assert.equal(footageUnitMatches(unit(),'Spotter 2'),false);
  assert.equal(footageUnitMatches(unit({name:'Spotter 023.1',k:'SPOTTER023.1'}),'Spotter 023'),false);
  assert.equal(footageUnitMatches(unit(),'Example Elm'),true,'customer and street discovery is unchanged');
});

const now=Date.UTC(2026,11,14,18)/1000;
test('Watchful receives an exact bounded historical window or an explicit relative window', () => {
  assert.deepEqual(alarmWindow({begin:now-48*3600,end:now-24*3600},now),{begin:now-48*3600,end:now-24*3600});
  assert.deepEqual(alarmWindow({hours:72},now),{begin:now-72*3600,end:now});
  for(const body of [{begin:now-1},{begin:now,end:now-1},{begin:now,end:now+3600},{begin:now-73*3600,end:now},{begin:'nonsense',end:now}]) assert.equal(alarmWindow(body,now),null);
});
const sites=[{id:'elm',name:'Example Builder Southwest - Elm Road'},{id:'oaks',name:'Example Builder Southwest - Oaks Park'}];
test('a later site narrows a broad customer; conflicting sites remain a choice', () => {
  assert.equal(pickSite(sites,['Example Builder Southwest','Elm Road']).site.id,'elm');
  assert.equal(pickSite(sites,['Elm Road','Example Builder Southwest']).site.id,'elm');
  assert.equal(pickSite(sites,['Example Builder Southwest']).site,null);
  const conflict=pickSite(sites,sites.map(s=>s.name));
  assert.equal(conflict.site,null); assert.equal(conflict.maybe.length,2);
});
const range={begin:now-48*3600,end:now-24*3600};
const incident=(n,seconds=range.begin+30,siteId='elm')=>({alert:{id:'id-'+n,reference:'A-'+n,siteId,occurred:new Date(seconds*1000).toISOString(),status:'activity'},progression:{response:[]}});
test('Watchful filters occurrence times and follows a cursor even on a short page', async () => {
  const asked=[];
  const data=await siteAlarms(sites[0],range,async path=>{
    const q=new URL(path,'https://example.invalid').searchParams; asked.push(q);
    return asked.length===1?{incidents:[incident(1,range.begin-1),incident(2,range.begin+2)],nextCursor:'page-two',totalCount:4}
      :{incidents:[incident(3,range.end+1),incident(4,range.end)],totalCount:4};
  });
  assert.equal(asked.length,2); assert.equal(asked[1].get('cursor'),'page-two');
  assert.equal(asked[0].get('openedAfter'),new Date(range.begin*1000).toISOString());
  assert.equal(asked[0].has('openedBefore'),false);
  assert.equal(data.complete,true); assert.deepEqual(data.alarms.map(a=>a.ref),['A-4','A-2']);
  assert.deepEqual(data.range,range);
});
test('incident observations retain their own occurrence context and each response keeps its action time', async () => {
  const site = {id: '11111111-1111-4111-8111-111111111111', name: 'Fixture site'};
  const row = incident(12, range.begin + 30, site.id);
  row.progression = {observation: {text: 'Later activity on another camera'}, response: [
    {kind: 'contact-reached', at: new Date((range.begin + 120) * 1000).toISOString()},
    {kind: 'police-called', at: new Date((range.begin + 180) * 1000).toISOString()},
    {kind: 'talkdown-issued', at: 'unavailable'},
  ]};
  const data = await siteAlarms(site, range, async () => ({incidents: [row]}));
  const alarm = data.alarms[0];
  assert.equal(alarm.at, row.alert.occurred);
  assert.equal(alarm.seen, 'Later activity on another camera');
  assert.deepEqual(alarm.actions, [{kind: 'keyholder', at: row.progression.response[0].at},
    {kind: 'police', at: row.progression.response[1].at}, {kind: 'talkdown', at: null}]);
  assert.notEqual(alarm.actions[1].at, alarm.doneAt, 'the earliest response is not the police-call time');
  const url = new URL(alarm.reviewUrl);
  assert.equal(url.origin, 'https://v2.watchful.co.nz');
  assert.ok(url.pathname.endsWith('/project/' + site.id));
  assert.equal(url.searchParams.get('tab'), 'alerts'); assert.equal(url.searchParams.get('alertId'), 'A-12');
  const other = '22222222-2222-4222-8222-222222222222';
  assert.ok(new URL(incidentReviewUrl(other, 'A-13')).pathname.endsWith('/project/' + other));
  for (const [id, ref] of [['bad/id', 'A-12'], [site.id, '33333333-3333-4333-8333-333333333333'], [site.id, 'A-12&tab=other']]) assert.equal(incidentReviewUrl(id, ref), null);
});
test('a bounded historical read with only newer results is incomplete, not an empty confirmed window', async () => {
  let pages=0;
  const data=await siteAlarms(sites[0],range,async()=>({incidents:Array.from({length:100},(_,i)=>incident(++pages*100+i,range.end+100)),nextCursor:'c'+pages,totalCount:5000}));
  assert.equal(data.scanned,800); assert.equal(data.complete,false); assert.equal(data.truncated,true);
  assert.equal(data.alarms.length,0); assert.match(data.note,/800/);
});
test('repeated pages, missing occurrence timestamps and interrupted pagination never establish completeness', async () => {
  const repeat=await siteAlarms(sites[0],range,async()=>({incidents:[incident(1)],nextCursor:'repeat',totalCount:2}));
  assert.equal(repeat.complete,false); assert.equal(repeat.alarms.length,1);
  const invalid=await siteAlarms(sites[0],range,async()=>({incidents:[{alert:{reference:'bad',occurred:'not a date'}}]}));
  assert.equal(invalid.complete,false); assert.equal(invalid.alarms.length,0);
  let pages=0;
  const interrupted=await siteAlarms(sites[0],range,async()=>{if(++pages===2)throw Error('connection');return{incidents:[incident(1)],nextCursor:'next',totalCount:2};});
  assert.equal(interrupted.complete,false); assert.equal(interrupted.alarms.length,1); assert.match(interrupted.note,/stopped answering/);
  await assert.rejects(siteAlarms(sites[0],range,async()=>({wrong:[]})),/unreadable/);
});
test('authentication failures are never mislabeled as camera offline; unknown failures expose no raw credentials', () => {
  assert.equal(cameraFailure(Error('login refused; not retried')).code,'CAMERA_AUTH_REFUSED');
  assert.equal(cameraFailure(Error('DESCRIBE -> 401')).code,'CAMERA_AUTH_REFUSED');
  assert.equal(cameraFailure(Error('Connection refused')).code,'CAMERA_UNREACHABLE');
  assert.equal(cameraFailure(Error('request timed out')).code,'CAMERA_TIMEOUT');
  assert.equal(cameraFailure(Error('SECRET password=do-not-echo')).message.includes('do-not-echo'),false);
});
