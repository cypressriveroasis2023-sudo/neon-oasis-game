import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {addition,verify} from './approved-more-drawer-source.mjs';
test('phone More fix retains every original navigation style byte',()=>{
 verify(readFileSync(new URL('../src/approvedCosNavigation.css',import.meta.url),'utf8'));
});
test('duplicate primary row is hidden only in the approved Owner phone drawer',()=>{
 assert.match(addition,/@media \(max-width:700px\)/);
 assert.match(addition,/#root \.operations-shell\.cos-approved-shell > \.operations-sidebar\.operations-sidebar-open > \.operations-area-nav/);
 assert.equal((addition.match(/display:none/g)||[]).length,1);
 assert.doesNotMatch(addition,/operations-bottom-nav|cos-fleet|cos-tv|login|content:|visibility:|pointer-events:/);
});
test('shared phone acceptance retains route, keyboard focus and duplicate-menu checks',()=>{
 const text=readFileSync(new URL('./approved-shell-acceptance.mjs',import.meta.url),'utf8');
 assert.match(text,/expect\(dialog\.locator\('\.operations-area-nav:visible'\)\)\.toHaveCount\(0\)/); // 3 Dec 2026: the Owner's Equipment shortcuts are a second, hidden nav in the phone menu
 assert.match(text,/toBe\(priorHash\)/);
 assert.match(text,/toBeFocused\(\)/);
 assert.doesNotMatch(text,/force:true|location\.hash\s*=|location\.href\s*=/);
});
test('the approved charcoal delta does not permit any other CSS change',()=>{
 const text=readFileSync(new URL('../src/approvedCosNavigation.css',import.meta.url),'utf8');
 assert.throws(()=>verify(text.replace('background: #161b25 !important;','background: #000000 !important;')),/Missing or duplicate reviewed navigation color edit/);
 assert.throws(()=>verify(text.replace('gap: 12px !important;','gap: 13px !important;')),/Unreviewed navigation CSS change/);
});
