import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cases,verify} from './approved-phone-navigation-source.mjs';
for(const file of Object.keys(cases))test('phone navigation retains exact original behavior outside declared UI changes: '+file,()=>{
 verify(file,readFileSync(new URL(file,import.meta.url),'utf8'));
});
test('the approved Vision entry does not permit unrelated navigation test edits',()=>{
 const file='approved-workspace-navigation.browser.spec.mjs';
 const text=readFileSync(new URL(file,import.meta.url),'utf8');
 assert.throws(()=>verify(file,text.replace("['Vision','Fleet'","['Vision','Unknown'")),/Committed phone test differs/);
 assert.throws(()=>verify(file,text+'\n// unrelated edit'),/Committed phone test differs/);
});

test('the approved Holiday label and Owner Vision position do not permit unrelated phone test edits',()=>{
 for(const file of ['navigation-helper.mjs','fleet-first-navigation.browser.spec.mjs']){
  const text=readFileSync(new URL(file,import.meta.url),'utf8');
  assert.throws(()=>verify(file,text+'\n// unrelated edit'),/Committed phone test differs/);
 }
});
