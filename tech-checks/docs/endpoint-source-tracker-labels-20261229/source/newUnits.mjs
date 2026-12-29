// 28 Dec 2026: Helios 021 to 030 were added in mHelpDesk before they were on the 2027
// tracker. The tracker reader refuses the whole census when one Product ID is missing, so
// every Sniper and CAM V stopped being checked. A unit that is on neither tracker tab is
// now held by itself (no IP, one review reason); every other unit is read exactly as before.
import {evenTrackerText} from './trackerLabels.mjs';
export const NOT_ON_TRACKER='not_on_2027_tracker',MAX_NEW=100;
const VALUES=/^https:\/\/sheets\.googleapis\.com\/v4\/spreadsheets\/[^/?]+\/values:batchGet\?/;
/** Product IDs on neither UNIT OVERVIEW (column O) nor MHELP MATCH INDEX (column B). */
export function missingFromTracker(records,valueRanges){
 if(!Array.isArray(valueRanges)||valueRanges.length!==7)return null;
 const overview=valueRanges[1]?.values,index=valueRanges[3]?.values;
 if(!Array.isArray(overview)||!Array.isArray(index)||overview[0]?.[0]!=='MHELP EQUIPMENT ID'||index[0]?.[1]!=='MHELP EQUIPMENT ID')return null;
 const on=new Set([...overview.slice(1).map(r=>r?.[0]),...index.slice(1).map(r=>r?.[1])]);
 const missing=records.filter(r=>!on.has(r.productId));
 return missing.length&&missing.length<=MAX_NEW&&missing.length<records.length/2?missing:null;
}
/** readTracker(fetch) makes the unchanged reader on the given fetch. The second read is
 * answered from what the first one downloaded, so both judge the same copy of the sheet. */
export function trackerAllowingNewUnits({fetch:fetcher,readTracker}){
 return async(records,sourceSha256,signal,absentProductIds)=>{
  const saved=new Map();
  const keep=async(input,init)=>{
   const key=(init?.method||'GET')+' '+String(input);
   if(!saved.has(key)){
    const r=await fetcher(input,init);
    if(!r.ok)return r;
    const text=await r.text();
    saved.set(key,{text:VALUES.test(String(input))?evenTrackerText(text,'Endpoint source'):text,status:r.status});
   }
   const s=saved.get(key);
   return new Response(s.text,{status:s.status,headers:{'content-type':'application/json'}});
  };
  const read=readTracker(keep);
  try{return await read(records,sourceSha256,signal,absentProductIds);}
  catch(error){
   if(signal.aborted)throw error;
   let missing=null;
   for(const [key,s] of saved){
    if(!VALUES.test(key.slice(key.indexOf(' ')+1)))continue;
    try{missing=missingFromTracker(records,JSON.parse(s.text).valueRanges);}catch{/* not the census */}
    if(missing)break;
   }
   if(!missing)throw error;
   const ids=new Set(missing.map(r=>r.productId));
   const tracker=await read(records.filter(r=>!ids.has(r.productId)),sourceSha256,signal,absentProductIds);
   console.warn('Endpoint source: units not on the 2027 tracker are held, the rest are read',JSON.stringify({count:missing.length,units:missing.slice(0,20).map(r=>String(r.unitNumber).slice(0,60))}));
   return {...tracker,records:[...tracker.records,...missing.map(r=>({productId:r.productId,recordId:'mhelp_product:'+r.productId,placement:r.placement,publicIp:null,reviewReasons:[NOT_ON_TRACKER],sourceRow:null}))]};
  }
 };
}
