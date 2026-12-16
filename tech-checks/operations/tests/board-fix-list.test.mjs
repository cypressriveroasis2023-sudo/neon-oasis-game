// Run: node --experimental-strip-types --test tech-checks/operations/tests/board-fix-list.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {punchTasks, punchAction, byProduct, fixItems, stillThere, splitSite, VCC_URL} from '../src/cosBoard/boardFix.ts';

const unit = (id, k, extra = {}) => ({id, k, name: k, place: 'field', feedPlace: 'field', site: 'Site A', feedSite: 'Site A', status: 'up', counted: true, u: {s: 'v'}, ...extra});

test('a VCC unit placed differently says exactly where to move it', () => {
  const v = unit('u1', 'SPOTTER 204', {feedPlace: 'shop', feedSite: '', mh: {rec: {place: 'field', cust: 'AT&T: Key St'}}});
  const items = fixItems({recItems: [{id: 'place~u1', sec: 'place', unit: 'u1', name: 'Spotter 204', text: []}], vmap: {u1: v}});
  assert.equal(items.length, 1);
  const it = items[0];
  assert.equal(it.where.label, 'VCC'); assert.equal(it.where.href, VCC_URL);
  assert.match(it.what, /mHelp has it at AT&T: Key St\. VCC has it in the shop\./);
  assert.ok(it.steps.some(s => /Move them out of root to the site mHelp names: AT&T: Key St/.test(s)));
  assert.deepEqual(it.cont, {type: 'recheck'});
});

test('a fixed-by-hand punch item is not a card', () => {
  const v = unit('u1', 'SPOTTER 204');
  assert.equal(fixItems({recItems: [{id: 'place~u1', sec: 'place', fixed: true, unit: 'u1', name: 'x', text: []}], vmap: {u1: v}}).length, 0);
});

test('field units down or unknown are cards; shop units and Up units are not', () => {
  const vmap = {a: unit('a', 'SNIPER 1', {status: 'down'}), b: unit('b', 'SNIPER 2', {status: 'unknown', u: {s: 'a'}, ip: ''}),
    c: unit('c', 'SNIPER 3', {status: 'down', place: 'shop'}), d: unit('d', 'SNIPER 4'), e: unit('e', 'X', {status: 'down', counted: false})};
  const items = fixItems({vmap});
  assert.deepEqual(items.map(i => i.name), ['SNIPER 1', 'SNIPER 2']);
  assert.equal(items[0].sev, 0);
  assert.ok(items[1].steps[0].includes('IP'));
});

test('VCC gone and router swap cards carry the key their Continue applies', () => {
  const vmap = {a: unit('a', 'SPOTTER 181')};
  const items = fixItems({vmap, vcc: {fresh: true, items: [{key: 'gone:abc', kind: 'gone', canApply: true, cosName: 'Spotter 181HD', fromUnit: 'SPOTTER 181'}]},
    swaps: [{key: 'swap:1', unit: 'SPOTTER 181'}]});
  const g = items.find(i => i.kind === 'vcc_gone'), s = items.find(i => i.kind === 'router_swap');
  assert.deepEqual(g.cont, {type: 'apply_vcc', key: 'gone:abc'});
  assert.equal(g.unit, 'a');
  assert.deepEqual(s.cont, {type: 'apply_swap', key: 'swap:1'});
});

test('a VCC change COS cannot apply sends the person to VCC', () => {
  const items = fixItems({vcc: {fresh: true, items: [{key: 'new:x', kind: 'new', canApply: false, vccName: 'Shop', why: 'Its VCC name gives no unit.'}]}});
  assert.equal(items[0].where.label, 'VCC');
  assert.ok(items[0].steps[0].includes('Its VCC name gives no unit.'));
});

test('an mHelp name hold on a field Sniper comes first and is released for its exact name', () => {
  const items = fixItems({vmap: {a: unit('a', 'SPOTTER 9', {status: 'down'})},
    holds: [{productId: '1974018', unitNumber: 'Sniper 244', category: 'Sniper 2 SA', placement: 'SHOP', customer: 'Cameras Onsite LLC'},
            {productId: '1832148', unitNumber: 'Sniper 318', category: 'Sniper ES', placement: 'FIELD', customer: 'AT&T: Key St'}]});
  assert.equal(items[0].name === 'Sniper 318' || items[0].name === 'SPOTTER 9', true);
  const h = items.find(i => i.name === 'Sniper 318');
  assert.equal(h.sev, 0);
  assert.match(h.what, /does not check its cameras/);
  assert.deepEqual(h.cont, {type: 'release', productId: '1832148', unitNumber: 'Sniper 318'});
  assert.equal(items.at(-1).name, 'Sniper 244');
});

test('Continue finds a card again only by its own id', () => {
  const items = [{id: 'fix:a'}, {id: 'fix:b'}];
  assert.equal(stillThere(items, 'fix:a').id, 'fix:a');
  assert.equal(stillThere(items, 'fix:c'), null);
});

test('an mHelp note between stars is kept out of the site name and shown as its own note (James, 4 Dec)', () => {
  assert.deepEqual(splitSite('AT&T: Presidio Square Blvd *Need extension Ladder for sniper 325*'),
    {site: 'AT&T: Presidio Square Blvd', note: 'Need extension Ladder for sniper 325'});
  assert.deepEqual(splitSite('Fidelis Realty: Burlington'), {site: 'Fidelis Realty: Burlington', note: ''});
  assert.deepEqual(splitSite(''), {site: '', note: ''});
  const v = unit('u9', 'SNIPER 168', {status: 'down', site: 'AT&T: Presidio Square Blvd *Need extension Ladder for sniper 325*', u: {s: 'a'}});
  const [it] = fixItems({vmap: {u9: v}});
  assert.equal(it.what, 'SNIPER 168 is down at AT&T: Presidio Square Blvd.');
  assert.equal(it.note, 'Need extension Ladder for sniper 325');
});

test('Punch list uses exact product IDs to fold detector advice into checks without hiding other work',()=>{
  const vmap={a:unit('a','SAME',{status:'unknown',u:{s:'r',pid:'51'}}),b:unit('b','SAME',{status:'down',u:{s:'a',pid:'52'}})};
  const rec={unitNumber:'DIFFERENT',productId:'51',status:'unverified'};
  const tracker={unitNumber:'SAME',productId:'52',need:'name_differs'};
  const tasks=punchTasks(fixItems({vmap}),vmap,[tracker,{productId:'55',need:'already_linked'}],[rec]);
  assert.equal(tasks.length,3);
  assert.equal(tasks[0].kind,'camera_down');
  assert.equal(tasks.find(t=>t.recon)?.unit,'a');
  assert.equal(tasks.find(t=>t.tracker)?.unit,'b');
  const conflict=punchTasks(fixItems({vmap:{a:vmap.a}}),vmap,[],[{...rec,status:'offline'}]);
  assert.deepEqual(conflict.map(t=>[t.kind,t.down]),[['recon',true],['camera_unknown',false]]);
  assert.equal(byProduct(vmap,'53'),null);
  assert.equal(byProduct({...vmap,c:vmap.a},'51'),null);
  assert.equal(punchTasks([],vmap,[{...tracker,productId:'53'}])[0].unit,undefined);
});
test('one missing IP task and explicit buttons for each kind of COS change',()=>{
  const vmap={a:unit('a','TEST',{status:'unknown',u:{s:'a',pid:'9'}})};
  const rows=fixItems({vmap,recItems:[{id:'noip~a',unit:'a',sec:'noip',name:'TEST'}]});
  assert.deepEqual(punchTasks(rows,vmap).map(t=>t.kind),['noip']);
  assert.equal(punchAction(rows[0]),'Recheck');
  assert.equal(punchAction({cont:{type:'release'}}),'Release name hold');
  assert.equal(punchAction({cont:{type:'apply_swap'}}),'Link new router');
  const vcc=canApply=>({cont:{type:'apply_vcc'},change:{kind:'gone',canApply}});
  assert.equal(punchAction(vcc(false)),'Recheck VCC');
  assert.equal(punchAction(vcc(true)),'Turn off in COS');
  assert.doesNotMatch(rows.map(t=>t.steps.join(' ')).join(' '),/Continue|Troubleshoot|send IT/);
});
