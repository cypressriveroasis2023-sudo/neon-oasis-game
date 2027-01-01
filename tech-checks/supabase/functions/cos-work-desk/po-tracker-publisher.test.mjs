import test from 'node:test';
import assert from 'node:assert/strict';
import {createPoTrackerPublisher} from './po-tracker-publisher.mjs';
const config={enabled:true,writerExclusive:true,issuanceColumnsProtected:true,workbookId:'fake_workbook_identifier_only',year:2027,
 sheetId:7,sheetTitle:'PO 2027 fixture',accountingOnlyColumns:[4,7,11],
 columns:{budget_day:0,staff_initials:1,po_number:2,vendor:3,quantity:5,description:6,payment_type:8,estimated_cents:9,issuance_state:10}};
const expected={budget_day:'2027-01-04',staff_initials:'XX',po_number:6000,vendor:'Fake vendor',quantity:2,description:'2 sample parts',
 payment_type:'Ramp CC fixture',estimated_cents:20000,issuance_state:'estimated'};
const blank=Object.fromEntries(Object.keys(expected).map(k=>[k,null]));
const claim={state:'publishing',claim:'fake-claim',year:2027,sheet_id:7,row_index:3,number:6000,prior_row:blank,expected_row:expected};
function fixture(){
 const cells=Array.from({length:12},()=>({}));
 cells[4]={userEnteredValue:{stringValue:'accounting invoice'}};
 cells[7]={userEnteredValue:{numberValue:123}};
 let writes=0, reads=0, mode='ok';
 const req=async(path,method,body)=>{
   if(method==='GET'){
     reads++;
     assert.ok(path.startsWith('/v4/spreadsheets/'+config.workbookId+'?'));
     if(mode==='wrong_workbook')return {spreadsheetId:'wrong'};
     if(mode==='change_between_reads'&&reads===2)cells[3]={userEnteredValue:{stringValue:'changed'}}
     return {spreadsheetId:config.workbookId,sheets:[{properties:{sheetId:7,title:config.sheetTitle},
       data:[{startRow:2,startColumn:0,rowData:[{values:cells.slice(0,11)}]}]}]};
   }
   assert.equal(path,'/v4/spreadsheets/'+config.workbookId+':batchUpdate');
   assert.equal(method,'POST');writes++;
   for(const item of body.requests){
     const u=item.updateCells;
     assert.equal(u.fields,'userEnteredValue');assert.equal(u.range.sheetId,7);assert.equal(u.range.startRowIndex,2);
     assert.ok(!config.accountingOnlyColumns.includes(u.range.startColumnIndex));assert.equal(u.range.endColumnIndex-u.range.startColumnIndex,1);
     cells[u.range.startColumnIndex]=u.rows[0].values[0];
   }
   if(mode==='timeout')throw Error('simulated timeout after write');
   if(mode==='wrong_readback')cells[3]={userEnteredValue:{stringValue:'changed after write'}};
   return {spreadsheetId:config.workbookId,replies:body.requests.map(()=>({}))};
 };
 return {cells,req,writes:()=>writes,setMode:v=>mode=v};
}
test('fixed reviewed row protected fields only; actual/invoice remain intact',async()=>{
 const f=fixture(), publisher=createPoTrackerPublisher(config,f.req);
 const p=await publisher.publish(claim);
 assert.equal(p.state,'confirmed_readback');assert.deepEqual(p.readback,expected);
 assert.equal(f.writes(),1);assert.equal(f.cells[4].userEnteredValue.stringValue,'accounting invoice');
 assert.equal(f.cells[7].userEnteredValue.numberValue,123);
 assert.equal(f.cells[9].userEnteredValue.numberValue,200);
 assert.equal((await publisher.publish(claim)).state,'confirmed_readback');assert.equal(f.writes(),1);
});
test('same approved pre-numbered blank allowed, conflicting PO or existing field held',async()=>{
 const f=fixture(), publisher=createPoTrackerPublisher(config,f.req);
 f.cells[2]={userEnteredValue:{numberValue:6000}};
 const a={...claim,prior_row:{...blank,po_number:6000}};
 assert.equal((await publisher.publish(a)).state,'confirmed_readback');
 const g=fixture();g.cells[2]={userEnteredValue:{numberValue:6001}};
 assert.equal((await createPoTrackerPublisher(config,g.req).publish(a)).code,'changed_row');assert.equal(g.writes(),0);
 assert.equal((await createPoTrackerPublisher(config,g.req).publish({...a,prior_row:{...a.prior_row,vendor:'prior'}})).code,'nonvacant_issuance_row');
});
test('disabled layout, protected/accounting collision, wrong year/row/identity all deny',async()=>{
 const f=fixture();
 for(const c of [{...config,enabled:false},{...config,writerExclusive:false},{...config,columns:{...config.columns,estimated_cents:7}}])
  assert.equal((await createPoTrackerPublisher(c,f.req).publish(claim)).code,'disabled_or_unreviewed_layout');
 assert.equal((await createPoTrackerPublisher(config,f.req).publish({...claim,year:2026})).code,'pread_unverified');
 f.setMode('wrong_workbook');assert.equal((await createPoTrackerPublisher(config,f.req).publish(claim)).code,'pread_unverified');assert.equal(f.writes(),0);
});
test('formula, validation, changed row between reads fail before POST',async()=>{
 for(const cell of [{userEnteredValue:{formulaValue:'=1'}},{dataValidation:{condition:{type:'NUMBER_GREATER',values:[]}}}]){
   const f=fixture();f.cells[3]=cell;
   assert.equal((await createPoTrackerPublisher(config,f.req).publish(claim)).code,'pread_unverified');assert.equal(f.writes(),0);
 }
 const f=fixture();f.setMode('change_between_reads');
 assert.equal((await createPoTrackerPublisher(config,f.req).publish(claim)).code,'changed_row');assert.equal(f.writes(),0);
});
test('ambiguous POST never retries; recovery is exact readback only',async()=>{
 const f=fixture();f.setMode('timeout');const p=createPoTrackerPublisher(config,f.req);
 assert.equal((await p.publish(claim)).state,'unknown');assert.equal(f.writes(),1);
 assert.equal((await p.recover(claim)).state,'confirmed_readback');assert.equal(f.writes(),1);
 const g=fixture();g.setMode('wrong_readback');const p2=createPoTrackerPublisher(config,g.req);
 assert.equal((await p2.publish(claim)).state,'unknown');assert.equal((await p2.recover(claim)).state,'hold');assert.equal(g.writes(),1);
});
