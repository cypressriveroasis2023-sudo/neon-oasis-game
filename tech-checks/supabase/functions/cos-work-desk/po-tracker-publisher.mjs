// DRAFT / HOLD. Not imported by a deployed Edge Function; no secrets or live transport.
// Fixed reviewed workbook and current-year sheet layout must be provided by private server config.
// Existing trusted Google account/token helper is a separate integration dependency.
const FIELDS=['po_number','budget_day','staff_initials','vendor','quantity','description','payment_type','estimated_cents','issuance_state'];
const FIELD_TYPES={po_number:'integer',budget_day:'string',staff_initials:'string',vendor:'string',quantity:'integer',
 description:'string',payment_type:'string',estimated_cents:'currency',issuance_state:'string'};
const eq=(a,b)=>JSON.stringify(Object.keys(a??{}).sort().map(k=>[k,a[k]]))===JSON.stringify(Object.keys(b??{}).sort().map(k=>[k,b[k]]));
const validText=v=>typeof v==='string'&&v.length>0&&v.length<=1000&&!/[\x00-\x1f\x7f]/.test(v);
const fail=code=>({state:'hold',code});
const COLS='ABCDEFGHIJKLMNOPQRSTUVWXYZ';
function parseCell(cell,kind){
 if(cell?.dataValidation)throw Error('unsupported_cell');
 if(!cell||!cell.userEnteredValue||Object.keys(cell.userEnteredValue).length===0)return null;
 const v=cell.userEnteredValue;
 if ('formulaValue'in v||cell.dataValidation||Object.keys(v).length!==1)throw Error('unsupported_cell');
 if(kind==='string'&&typeof v.stringValue==='string')return v.stringValue;
 if(kind==='integer'&&Number.isSafeInteger(v.numberValue))return v.numberValue;
 if(kind==='currency'&&typeof v.numberValue==='number'&&Number.isSafeInteger(Math.round(v.numberValue*100))
  && Math.abs(v.numberValue*100-Math.round(v.numberValue*100))<1e-6)return Math.round(v.numberValue*100);
 throw Error('unsupported_cell');
}
function encodeCell(v,kind){
 if(kind==='string'&&validText(v))return {stringValue:v}; // Never formulaValue, even if text begins "=".
 if(kind==='integer'&&Number.isSafeInteger(v)&&v>0)return {numberValue:v};
 if(kind==='currency'&&Number.isSafeInteger(v)&&v>0)return {numberValue:v/100};
 throw Error('unsupported_value');
}
function sameFields(v){return !!v&&typeof v==='object'&&Object.keys(v).sort().join('|')===FIELDS.slice().sort().join('|')}
function validate(config){
 if(!config||config.enabled!==true||config.writerExclusive!==true||config.issuanceColumnsProtected!==true||
  typeof config.workbookId!=='string'||!/^[A-Za-z0-9_-]{20,120}$/.test(config.workbookId)||
  !Number.isInteger(config.year)||!Number.isInteger(config.sheetId)||config.sheetId<0||!validText(config.sheetTitle)||
  !sameFields(config.columns)||!Array.isArray(config.accountingOnlyColumns))return false;
 const columns=Object.values(config.columns);
 if(new Set(columns).size!==FIELDS.length||columns.some(c=>!Number.isInteger(c)||c<0||c>=26||config.accountingOnlyColumns.includes(c)))return false;
 // Accounting retains invoice, actual amount, receipt detail outside protected issuance fields.
 if(config.accountingOnlyColumns.length<2||config.accountingOnlyColumns.some(c=>!Number.isInteger(c)||c<0||c>=26))return false;
 return true;
}
// The transport has no caller-provided workbook or arbitrary URL; only this fixed configuration.
// googleRequest(path,method,body) must be server-only and account-pinned, with bounded responses/static errors.
export function createPoTrackerPublisher(config,googleRequest){
 const on=validate(config);
 const workbook=on?'/v4/spreadsheets/'+config.workbookId:'';
 async function readRow(claim){
  if(!on||!claim||claim.year!==config.year||claim.sheet_id!==config.sheetId||
     !Number.isInteger(claim.row_index)||claim.row_index<2||claim.row_index>10000)throw Error('row_unverified');
  const row=claim.row_index, first=Math.min(...Object.values(config.columns)),last=Math.max(...Object.values(config.columns));
  const escaped="'"+config.sheetTitle.replaceAll("'","''")+"'";
  const range=escaped+'!'+COLS[first]+row+':'+COLS[last]+row;
  const fields='spreadsheetId,sheets(properties(sheetId,title),data(startRow,startColumn,rowData(values(userEnteredValue,dataValidation))))';
  const query='?ranges='+encodeURIComponent(range)+'&includeGridData=true&fields='+encodeURIComponent(fields);
  const result=await googleRequest(workbook+query,'GET');
  if(result?.spreadsheetId!==config.workbookId||result.sheets?.length!==1||result.sheets[0].properties?.sheetId!==config.sheetId||
    result.sheets[0].properties?.title!==config.sheetTitle||result.sheets[0].data?.length!==1)throw Error('tracker_identity_unverified');
  const grid=result.sheets[0].data[0];
  if((grid.startRow??0)!==row-1||(grid.startColumn??0)!==first||
    (grid.rowData?.length??0)>1)throw Error('tracker_range_unverified');
  const cells=grid.rowData?.[0]?.values??[];
  return Object.fromEntries(FIELDS.map(key=>[key,parseCell(cells[config.columns[key]-first],FIELD_TYPES[key])]));
 }
 async function publish(claim){
  if(!on)return fail('disabled_or_unreviewed_layout');
  if(!claim||claim.state!=='publishing'||!validText(claim.claim)||!sameFields(claim.prior_row)||!sameFields(claim.expected_row)||
    claim.number!==claim.expected_row.po_number||claim.expected_row.issuance_state!=='estimated')return fail('intent_unverified');
  // Every protected issuance field must be complete. The only permissible preexisting protected value is the
  // *same* pre-numbered blank row (existing tracker structure); no prior issuance values may be overwritten.
  if(FIELDS.some(key=>key==='po_number'?claim.prior_row[key]!==null&&claim.prior_row[key]!==claim.number:claim.prior_row[key]!==null))
    return fail('nonvacant_issuance_row');
  let current;
  try{current=await readRow(claim)}catch{return fail('pread_unverified')}
  if(eq(current,claim.expected_row))return {state:'confirmed_readback',readback:current}; // recover original receipt
  if(!eq(current,claim.prior_row))return fail('changed_row');
  let requests;
  try{requests=FIELDS.filter(key=>current[key]!==claim.expected_row[key]).map(key=>({updateCells:{
    range:{sheetId:config.sheetId,startRowIndex:claim.row_index-1,endRowIndex:claim.row_index,
      startColumnIndex:config.columns[key],endColumnIndex:config.columns[key]+1},
    rows:[{values:[{userEnteredValue:encodeCell(claim.expected_row[key],FIELD_TYPES[key])}]}],fields:'userEnteredValue'}}))}
  catch{return fail('invalid_issuance_values')}
  if(!requests.length)return fail('empty_change');
  // A second read prevents a stale read/write gap from silently replacing an already changed row.
  // Real safety also requires exclusive protected writer; Sheets cannot compare-and-swap.
  try{if(!eq(await readRow(claim),current))return fail('changed_row')}catch{return fail('pread_unverified')}
  try{
    const response=await googleRequest(workbook+':batchUpdate','POST',{requests});
    if(response?.spreadsheetId!==config.workbookId||response.replies?.length!==requests.length)return {state:'unknown',code:'unverified_write_response'};
  }catch{return {state:'unknown',code:'write_outcome_unknown'}}
  try{
    const readback=await readRow(claim);
    return eq(readback,claim.expected_row)?{state:'confirmed_readback',readback}:{state:'unknown',code:'readback_mismatch'};
  }catch{return {state:'unknown',code:'readback_unavailable'}}
 }
 // Read-only recovery after unknown result. Never issues a second POST.
 async function recover(claim){
  if(!on||!claim||!sameFields(claim.expected_row))return fail('intent_unverified');
  try{const row=await readRow(claim);return eq(row,claim.expected_row)?{state:'confirmed_readback',readback:row}:fail('original_receipt_unverified')}
  catch{return fail('readback_unavailable')}
 }
 return {publish,recover,readRow};
}
