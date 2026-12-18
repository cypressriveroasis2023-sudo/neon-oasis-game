import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {approvedPrimaryAreas,approvedArea,approvedSelectedArea} from '../src/approvedCosNavigation.ts';
const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');

test('approved selection opts out of legacy generic active rules without touching global theme',()=>{
 const component=read('ApprovedCosNavigation.tsx');
 assert.match(component,/const lit=power&&active==='Victron VRM'\?'Victron VRM':approvedSelectedArea\(active,!mobile\);/);
 assert.match(component,/className=\{lit===area.workspace\?'cos-approved-selected':''\}/);
 assert.doesNotMatch(component,/\?'active':''/);
 assert.match(component,/aria-current=\{lit===area.workspace\?'page':undefined\}/);
 assert.match(component,/onClick=\{\(\)=>navigate\(area.workspace\)\}/);
});
test('both approved primary navigation layouts use the same selected style',()=>{
 const css=read('approvedCosNavigation.css');
 assert.match(css,/operations-area-nav button\.cos-approved-selected/);
 assert.match(css,/operations-bottom-nav > button\.cos-approved-selected/);
 assert.doesNotMatch(css,/#root#root|button\.active/);
 // 17 Dec 2026 (James): the selected tab is the lit icon tile, not a red block.
 assert.equal((css.match(/background:var\(--approved-red\) !important|background: var\(--approved-red\) !important/g)||[]).length,0);
 assert.match(css,/operations-area-nav button\.cos-approved-selected \{\s*color: #fff !important;[\s\S]*?background: #161b25 !important;/);
 assert.match(css,/operations-bottom-nav > button\.cos-approved-selected \{color:#fff !important;background:#161b25 !important;\}/);
});
test('selection remains presentation only and retains all original primary destinations',()=>{
 assert.deepEqual(approvedPrimaryAreas.map(x=>x.workspace),['Fleet Dashboard','Daily Board','Tech Check','Team','Operations']);
 assert.equal(approvedArea('Camera Health'),'Fleet Dashboard');
 assert.equal(approvedArea('Daily Board'),'Daily Board');
 assert.equal(approvedArea('Owner Tasks'),'Operations');
});

test('work dialog layout is selected by its existing record view, not by altering Board behavior',()=>{
 const source=read('DailyBoard.tsx');
 assert.match(source,/className='daily-board-detail' aria-label='Work details'/);
 assert.match(source,/className='daily-board-detail daily-board-assignment'/);
 assert.doesNotMatch(source,/cos-board-record-dialog/);
 const css=read('boardRecordDetails.css');
 assert.match(css,/\.daily-board-detail:has\(\.cos-board-record\)\s*\{[^}]*inset:0; margin:auto;/);
 assert.match(css,/max-height:calc\(100dvh - 32px\)/);
 assert.doesNotMatch(css,/daily-board-assignment|techcheck-tv|cos-fleet/);
});
test('work dialog hides when closed and keeps a 48px sticky close target',()=>{
 const css=read('boardRecordDetails.css');
 assert.match(css,/:has\(\.cos-board-record\):not\(\[open\]\)\s*\{display:none;/);
 assert.match(css,/button:first-child\s*\{[^}]*position:sticky; top:0;[^}]*min-height:48px!important;/);
});

test('in the desktop sidebar a shortcut screen lights only its shortcut; the phone bar still lights Fleet',()=>{
 for(const workspace of ['Camera Health','InHand Routers','Victron VRM','Unit Tracker']){
  assert.equal(approvedSelectedArea(workspace,true),'');
  assert.equal(approvedSelectedArea(workspace,false),'Fleet Dashboard');
 }
 assert.equal(approvedSelectedArea('Fleet Dashboard',true),'Fleet Dashboard');
 assert.equal(approvedSelectedArea('Team',true),'Team');
 assert.equal(approvedSelectedArea('Owner Tasks',true),'Operations');
});
