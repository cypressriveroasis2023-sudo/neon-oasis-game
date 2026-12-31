import test from 'node:test';
import assert from 'node:assert/strict';
import {createPoPreflightHandler,inspectPoTracker,EXPECTED_ACCOUNT,OLD_HEADERS,NEW_HEADERS} from './preflight.mjs';
const workbook='synthetic_po_workbook_id_only',owner='owner@example.invalid';
const prop=(id,title,rows,columns)=>({sheetId:id,title,sheetType:'GRID',gridProperties:{rowCount:rows,columnCount:columns}});
const old=prop(1,'01.2026',911,26),next=prop(20270104,'01.2027',1000,16);
const str=s=>({userEnteredValue:{stringValue:s}}),num=n=>({userEnteredValue:{numberValue:n}});
const prot=(a,b,c,d)=>({range:{sheetId:next.sheetId,startRowIndex:a,endRowIndex:b,startColumnIndex:c,endColumnIndex:d},warningOnly:false,requestingUserCanEdit:true,editors:{users:[owner,EXPECTED_ACCOUNT]}});
function fixture(){
 const oldRows=[{values:OLD_HEADERS.map(str)},{values:[str('2026-12-30'),str('AA'),num(6000),str('Private vendor')]},
   {values:[{},{},num(6001)]},{values:[{},{},num(6001)]}];
 const meta={spreadsheetId:workbook,properties:{title:'PO Tracker'},sheets:[{properties:old},{properties:next,protectedRanges:[
   prot(0,1,0,16),prot(1,1000,0,4),prot(1,1000,5,7),prot(1,1000,8,9),prot(1,1000,14,16)]}]};
 const grid={spreadsheetId:workbook,sheets:[{properties:old,data:[{rowData:oldRows}]},{properties:next,data:[{rowData:[{values:NEW_HEADERS.map(str)}]}]}]};
 const calls=[];
 const googleGet=async path=>{calls.push(path);assert.ok(path.startsWith('/v4/spreadsheets/'+workbook+'?'));return calls.length===1?meta:grid};
 return {meta,grid,oldRows,calls,run:()=>inspectPoTracker({workbook,ownerEditor:owner,googleGet,readCounter:async()=>5997})};
}
test('fixed workbook read-only detects duplicate blanks and stale counter without returning personal rows',async()=>{
 const f=fixture(),r=await f.run();
 assert.equal(r.state,'read_verified');assert.equal(r.counter,5997);assert.equal(r.highestObservedIssued,6000);
 assert.equal(r.duplicateCount,1);assert.equal(r.duplicateNumbers[0].number,6001);
 assert.equal(r.blankNumberedCount,2);assert.equal(r.currentProtected,true);
 assert.equal(r.counterMatchesCandidate,false);assert.equal(r.canIssue,false);
 assert.equal(r.layoutEligibleForFurtherReview,false);assert.equal(f.calls.length,2);
 assert.ok(!JSON.stringify(r).includes('Private vendor'));assert.ok(!JSON.stringify(r).includes('AA'));
 assert.ok(f.calls[1].includes('%27')||f.calls[1].includes('01.2026'));
});
test('new exact year protection and duplicate resolution only indicate layout review, not issuance',async()=>{
 const f=fixture();f.oldRows.splice(3,1);f.oldRows.splice(2,1);
 const r=await f.run();assert.equal(r.duplicateCount,0);assert.equal(r.layoutEligibleForFurtherReview,true);assert.equal(r.canIssue,false);
});
test('unprotected or unauthorized editor, header changes, missing tab hold',async()=>{
 let f=fixture();f.meta.sheets[1].protectedRanges[1].editors.users.push('other@example.invalid');
 assert.equal((await f.run()).currentProtected,false);
 f=fixture();f.grid.sheets[1].data[0].rowData[0].values[14]=str('wrong header');
 assert.equal((await f.run()).targetHeader,false);
 f=fixture();f.meta.sheets.pop();f.grid.sheets.pop();
 const r=await f.run();assert.equal(r.targetTabExists,false);assert.equal(r.canIssue,false);
});
test('unknown workbook ID, tab/range identity or malformed numbering cannot grant success',async()=>{
 let f=fixture();f.meta.spreadsheetId='other';await assert.rejects(f.run());
 f=fixture();f.meta.sheets.push({properties:prop(3,'arbitrary tab',1000,16)});await assert.rejects(f.run());
 f=fixture();f.grid.sheets[0].data[0].startColumn=1;await assert.rejects(f.run());
 f=fixture();f.oldRows[1].values[2]={userEnteredValue:{formulaValue:'=6000'}};
 assert.equal((await f.run()).invalidNumberCount,1);
});
test('Owner auth only; rejects all client IDs, headers and oversized body before Google',async()=>{
 let calls=0;const handler=createPoPreflightHandler({authenticate:async token=>({role:token==='owner'?'owner':'service',active:true,archived:false}),
 inspect:async()=>{calls++;return {state:'read_verified',canIssue:false}}});
 const req=(token,body='{}',method='POST')=>new Request('https://fixture.invalid',{method,headers:token?{Authorization:'Bearer '+token}:{},...(method==='POST'?{body}: {})});
 assert.equal((await handler(req())).status,401);
 assert.equal((await handler(req('service'))).status,403);
 assert.equal((await handler(req('owner','{"workbook":"other"}'))).status,400);
 assert.equal((await handler(req('owner','{'+ 'a'.repeat(100)+'}'))).status,400);
 assert.equal((await handler(req('owner','{}','GET'))).status,405);
 assert.equal(calls,0);
 const ok=await handler(req('owner'));
 assert.equal(ok.status,200);assert.equal((await ok.json()).canIssue,false);assert.equal(calls,1);
});
