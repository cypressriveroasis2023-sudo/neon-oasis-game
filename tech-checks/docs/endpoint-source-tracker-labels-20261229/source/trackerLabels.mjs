// 29 Dec 2026 (James: "Fix it to where it's never going to have an issue"): MHELP MATCH
// INDEX column H (MHELP SOURCE EXPORT) is a description of where the rows came from. The
// tracker reader refuses the whole tracker unless every row carries one and the same
// label, so an edit that gave a few rows their own label (28 and 29 Dec, three times)
// stopped the saved Fleet board and every Sniper / CAM V check. The downloaded copy now
// has column H made the same on every row before the reader sees it: the label most rows
// carry (a valid one), on every row that has a unit, and nothing on a row with no unit.
// Product IDs, names, customers, placements and IPs are read and checked as before.
const LABEL=/^MHelpDesk pull accepted (20[0-9]{2})-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01]) ([01][0-9]|2[0-3]):([0-5][0-9]) CT$/;
export function isLabel(v){
 if(typeof v!=='string'||v!==v.trim())return false;
 if(/^ServiceItem_List_[0-9]{14}\.csv$/.test(v))return true;
 const m=LABEL.exec(v);if(!m)return false;
 const d=new Date(Date.UTC(+m[1],+m[2]-1,+m[3]));
 return d.getUTCFullYear()===+m[1]&&d.getUTCMonth()===+m[2]-1&&d.getUTCDate()===+m[3];
}
const filled=r=>Array.isArray(r)&&r.some(v=>typeof v==='string'&&v.trim());
/** valueRanges: [info, ids, placement, indexIds(A:B), indexDetails(D:E), exports(H), ips].
 * Returns {valueRanges, changed, labels} or null when this is not the census or no row has a valid label. */
export function evenTrackerLabels(valueRanges){
 if(!Array.isArray(valueRanges)||valueRanges.length!==7)return null;
 const a=valueRanges[3]?.values,d=valueRanges[4]?.values,h=valueRanges[5]?.values;
 if(!Array.isArray(a)||!Array.isArray(h)||a[0]?.[1]!=='MHELP EQUIPMENT ID'||h[0]?.[0]!=='MHELP SOURCE EXPORT')return null;
 const dd=Array.isArray(d)?d:[];
 const count=new Map();
 for(let i=1;i<h.length;i++){const v=h[i]?.[0];if(isLabel(v)&&(filled(a[i])||filled(dd[i])))count.set(v,(count.get(v)||0)+1);}
 if(!count.size)return null;
 let label=null,best=0;for(const [v,n] of count)if(n>best){label=v;best=n;}
 const out=[h[0]];let changed=0;const seen=new Set();
 const n=Math.max(h.length,a.length,dd.length);
 for(let i=1;i<n;i++){
  const unit=filled(a[i])||filled(dd[i]),was=h[i]?.[0];
  if(typeof was==='string'&&was!==label&&was.trim())seen.add(was.slice(0,80));
  const want=unit?[label]:[];
  if((was??'')!==(want[0]??''))changed++;
  out.push(want);
 }
 while(out.length>1&&!out[out.length-1].length)out.pop();
 if(!changed)return {valueRanges,changed:0,label,labels:[]};
 const copy=valueRanges.slice();copy[5]={...valueRanges[5],values:out};
 return {valueRanges:copy,changed,label,labels:[...seen].slice(0,10)};
}
/** Rewrites a values:batchGet answer's text; anything else comes back unchanged. */
export function evenTrackerText(text,where){
 let body;try{body=JSON.parse(text);}catch{return text;}
 const r=evenTrackerLabels(body?.valueRanges);
 if(!r||!r.changed)return text;
 console.warn(where+': MHELP MATCH INDEX column H made the same on every row',JSON.stringify({rows:r.changed,kept:r.label,other:r.labels}));
 return JSON.stringify({...body,valueRanges:r.valueRanges});
}
