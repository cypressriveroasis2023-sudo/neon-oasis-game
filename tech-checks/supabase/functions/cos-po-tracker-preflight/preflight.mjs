// DRAFT only: authenticated Owner read-only PO tracker preflight. No writer, allocator, SMS or deployment.
export const EXPECTED_YEAR=2027;
export const EXPECTED_ACCOUNT='cos-unit-tracker@causal-jigsaw-511211-k9.iam.gserviceaccount.com';
export const OLD_HEADERS=['DATE','INITIAL','PO#','VENDOR','INV#','QTY','PRODUCT DESCRIPTION','AMOUNT$','PYMT TYPE','MIKE APPROVED?','# RECEIVED','PACKING SLIP','INVOICE RCVD','PO CREATED'];
export const NEW_HEADERS=[...OLD_HEADERS,'ESTIMATED CEILING $','ISSUANCE STATUS'];
const norm=s=>typeof s==='string'?s.trim().replace(/ +/g,' ').toUpperCase():'';
const cellText=c=>c?.userEnteredValue?.stringValue??c?.formattedValue??'';
const occupied=c=>c?.userEnteredValue&&Object.keys(c.userEnteredValue).length>0;
function numberOf(c){
 if(!occupied(c))return null;
 const v=c.userEnteredValue;
 if('formulaValue'in v)return false;
 const n=v.numberValue??(/^\d+$/.test(v.stringValue??'')?Number(v.stringValue):NaN);
 return Number.isSafeInteger(n)&&n>0?n:false;
}
function validSheet(p){return p?.sheetType==='GRID'&&p.hidden!==true&&Number.isInteger(p.sheetId)&&
 Number.isInteger(p.gridProperties?.rowCount)&&p.gridProperties.rowCount>=2&&p.gridProperties.rowCount<=5000&&
 Number.isInteger(p.gridProperties?.columnCount)&&p.gridProperties.columnCount>=3}
function protectedLayout(sheet,ownerEditor){
 // Exact 01.2027 cutover layout: header plus A:D / F:G / I / O:P.
 // Google owner can always edit; approved human exception is explicitly reviewed, not a second issuer.
 const p=sheet.properties,ranges=sheet.protectedRanges;
 if(p.sheetId!==20270104||p.gridProperties.rowCount!==1000||p.gridProperties.columnCount!==16||
    !Array.isArray(ranges)||!ownerEditor)return false;
 const wanted=new Set(['0:1:0:16','1:1000:0:4','1:1000:5:7','1:1000:8:9','1:1000:14:16']);
 const observed=new Set();
 for(const r of ranges){
   const q=r.range??{};
   if(q.sheetId!==p.sheetId||r.warningOnly===true||r.requestingUserCanEdit!==true||
     r.editors?.domainUsersCanEdit===true||r.editors?.groups?.length||r.unprotectedRanges?.length||
     !Array.isArray(r.editors?.users)||!r.editors.users.includes(EXPECTED_ACCOUNT)||
     r.editors.users.some(email=>email!==EXPECTED_ACCOUNT&&email!==ownerEditor))return false;
   const key=[q.startRowIndex??0,q.endRowIndex??p.gridProperties.rowCount,
     q.startColumnIndex??0,q.endColumnIndex??p.gridProperties.columnCount].join(':');
   if(!wanted.has(key)||observed.has(key))return false;
   observed.add(key);
 }
 return observed.size===wanted.size;
}
function summary(meta,grid,counter,workbook,ownerEditor){
 if(meta?.spreadsheetId!==workbook||grid?.spreadsheetId!==workbook||meta.properties?.title!=='PO Tracker'||
    !Array.isArray(meta.sheets)||!Array.isArray(grid.sheets))throw Error('workbook_unverified');
 const known=new Map([['2024',1],['2025',1],['01.2026',14],['01.2027',16]]);
 if(meta.sheets.some(s=>!known.has(s.properties?.title)))throw Error('unreviewed_tab');
 const old=meta.sheets.find(s=>s.properties?.title==='01.2026'), next=meta.sheets.find(s=>s.properties?.title==='01.2027');
 if(!old||meta.sheets.filter(s=>s.properties?.title==='01.2026').length!==1)throw Error('historical_tab_missing');
 const numbers=new Map();let maxIssued=null,invalid=0,blankNumbered=0,usedWithoutNumber=0;
 const facts=[];
 for(const sheet of meta.sheets){
   const p=sheet.properties,width=known.get(p.title);
   if(!validSheet(p)||p.gridProperties.columnCount<width)throw Error('unreviewed_layout');
   const matches=grid.sheets.filter(s=>s.properties?.sheetId===p.sheetId);
   const data=matches[0]?.data;
   if(matches.length!==1||matches[0].properties?.title!==p.title||data?.length!==1||
    (data[0].startRow??0)!==(width===1?1:0)||(data[0].startColumn??0)!==(width===1?2:0)||
    (data[0].rowData?.length??0)>p.gridProperties.rowCount)throw Error('range_unverified');
   const rows=data[0].rowData??[];
   const headers=width===1?null:(width===14?OLD_HEADERS:NEW_HEADERS);
   const headerOK=headers?headers.every((h,i)=>norm(cellText(rows[0]?.values?.[i]))===h):null;
   let issued=0,vacant=0,localDuplicates=0;
   for(let i=width===1?0:1;i<rows.length;i++){
     const c=rows[i]?.values??[];
     if(c.length>width)throw Error('range_unverified');
     const n=numberOf(c[width===1?0:2]);
     // Old tabs only inspect PO numbers for collisions. In year transition tabs, A/B/D:H/J:N/O:P
     // occupied signals used; default blank-row payment type I is not treated as issue.
     const used=width===1?n!==null:c.some((v,idx)=>idx!==2&&idx!==8&&occupied(v));
     if(n===false){invalid++;continue;}
     if(n===null){if(used)usedWithoutNumber++;continue;}
     const entry=numbers.get(n)??[];entry.push({tab:p.title,row:i+(width===1?2:1),used});numbers.set(n,entry);
     if(used){issued++;maxIssued=Math.max(maxIssued??n,n)}else {vacant++;blankNumbered++;}
   }
   facts.push({title:p.title,headerOK,issuedOrHistoricalNumbered:issued,blankNumbered:vacant,rowCount:p.gridProperties.rowCount});
 }
 const duplicates=[...numbers.entries()].filter(([,a])=>a.length>1);
 // Return only counts, duplicate coordinates/numbers and candidate, never row content, people, vendors or credentials.
 const counterValid=Number.isSafeInteger(counter)&&counter>0;
 const nextFact=facts.find(f=>f.title==='01.2027');
 const oldHeader=facts.find(f=>f.title==='01.2026')?.headerOK===true;
 const targetHeader=nextFact?.headerOK===true;
 const currentProtected=!!next&&protectedLayout(next,ownerEditor);
 const candidate=Number.isSafeInteger(maxIssued)?maxIssued+1:null;
 const legacyDuplicateCount=duplicates.filter(([n,rows])=>Number.isSafeInteger(maxIssued)&&n<=maxIssued&&rows.every(r=>r.tab!=='01.2027')).length;
 const forwardDuplicateCount=duplicates.length-legacyDuplicateCount;
 const readyLayout=!!next&&oldHeader&&targetHeader&&currentProtected&&duplicates.length===0&&invalid===0&&usedWithoutNumber===0;
 return {state:'read_verified',accountMatch:true,workbookMatch:true,targetYear:EXPECTED_YEAR,targetTabExists:!!next,
   currentProtected,oldHeader,targetHeader,readOnly:true,counter:counterValid?counter:null,
   highestObservedIssued:maxIssued,candidateIfReconciled:candidate,
   counterMatchesCandidate:counterValid&&counter===candidate,duplicateCount:duplicates.length,legacyDuplicateCount,forwardDuplicateCount,
   duplicateNumbers:duplicates.slice(0,10).map(([number,rows])=>({number,rows:rows.map(r=>({tab:r.tab,row:r.row,used:r.used}))})),
   invalidNumberCount:invalid,usedWithoutNumberCount:usedWithoutNumber,blankNumberedCount:blankNumbered,
   tabs:facts,layoutEligibleForFurtherReview:readyLayout,canIssue:false};
}
const fields='spreadsheetId,properties(title),sheets(properties(sheetId,title,sheetType,hidden,gridProperties(rowCount,columnCount)),protectedRanges(range,warningOnly,unprotectedRanges,requestingUserCanEdit,editors(users,groups,domainUsersCanEdit)))';
const gridFields='spreadsheetId,sheets(properties(sheetId,title),data(startRow,startColumn,rowData(values(userEnteredValue,formattedValue))))';
export async function inspectPoTracker({workbook,ownerEditor,googleGet,readCounter}){
 if(typeof workbook!=='string'||!/^[A-Za-z0-9_-]{20,120}$/.test(workbook))throw Error('setup_required');
 const base='/v4/spreadsheets/'+workbook;
 const meta=await googleGet(base+'?fields='+encodeURIComponent(fields));
 if(meta?.spreadsheetId!==workbook||meta.properties?.title!=='PO Tracker'||!Array.isArray(meta.sheets)||meta.sheets.length>4)throw Error('workbook_unverified');
 const ranges=[];
 for(const s of meta.sheets){
   const p=s.properties;
   if(!validSheet(p)||!['2024','2025','01.2026','01.2027'].includes(p.title))throw Error('unreviewed_layout');
   const r=p.title==='01.2026'?'A1:N':p.title==='01.2027'?'A1:P':'C2:C';
   ranges.push("ranges="+encodeURIComponent("'"+p.title+"'!"+r+p.gridProperties.rowCount));
 }
 const grid=await googleGet(base+'?'+ranges.join('&')+'&includeGridData=true&fields='+encodeURIComponent(gridFields));
 return summary(meta,grid,await readCounter(),workbook,ownerEditor);
}
// Authentication is supplied by the trusted existing Supabase Auth adapter, not caller JSON.
export function createPoPreflightHandler({authenticate,inspect}){
 let busy=false;
 return async request=>{
   const json=(body,status)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
   if(request.method!=='POST')return json({ok:false,code:'method_not_allowed'},405);
   const auth=request.headers.get('authorization')??'';
   const token=/^Bearer ([A-Za-z0-9._~-]{1,8192})$/i.exec(auth)?.[1];
   if(!token)return json({ok:false,code:'sign_in_required'},401);
   let actor;try{actor=await authenticate(token)}catch{return json({ok:false,code:'auth_unavailable'},503)}
   if(!actor||actor.role!=='owner'||actor.active!==true||actor.archived!==false)return json({ok:false,code:'owner_only'},403);
   // No arbitrary IDs/URLs/ranges, even for Owner.
   if(request.headers.get('content-length')&&Number(request.headers.get('content-length'))>64)return json({ok:false,code:'empty_body_required'},400);
   let b;try{
     const reader=request.body?.getReader(),chunks=[];let bytes=0;
     if(reader)try{while(true){const part=await reader.read();if(part.done)break;bytes+=part.value.byteLength;
       if(bytes>64){await reader.cancel();return json({ok:false,code:'empty_body_required'},400)}chunks.push(part.value);}}
     finally{reader.releaseLock();}
     const raw=chunks.map(x=>new TextDecoder().decode(x)).join('');b=raw?JSON.parse(raw):{};
   }catch{return json({ok:false,code:'empty_body_required'},400)}
   if(!b||Array.isArray(b)||typeof b!=='object'||Object.keys(b).length)return json({ok:false,code:'empty_body_required'},400);
   if(busy)return json({ok:false,code:'check_in_progress'},409);
   busy=true;
   try{return json({ok:true,...await inspect()},200)}catch{return json({ok:false,code:'preflight_unverified'},503)}
   finally{busy=false;}
 };
}
