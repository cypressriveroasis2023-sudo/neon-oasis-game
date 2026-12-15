/* Owner-confirmed tracker links (James, 15 Dec 2026: "i have tons of unknown snipers and recons on cos. Fix it now.").

   Snipers and CAMVs are tracker units: their only device record is the 2027 tracker row (unit name, IP, ports).
   No provider, placement or owner identity can link those, so their completed service-port check was never
   allowed to set their health and they read Unknown. An Owner now looks at each one on the Fix list
   (mHelp A#, COS unit, tracker device, name and current check) and confirms it. Only that saved confirmation,
   for that exact A#, unit and device, lets the check count. A name or IP alone still never does.

   Read by the saved Fleet board (service only) and attached to each Product-ID connection result. */
export const OWNER_TRACKER_LINKS_CONTRACT='COS_OWNER_TRACKER_LINKS_V1';
export type OwnerTrackerLink={productId:string;unitId:string;deviceId:string;confirmedAt:string;confirmedBy:string};
const PRODUCT=/^[1-9][0-9]{0,14}$/,DEVICE=/^[1-9][0-9]{0,18}$/,UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Every link or none: a malformed answer gives no links, so nothing is weakened. A Product ID or device that
 * appears twice is dropped on both lines (the database keeps one active link per each, so that never happens). */
export function readOwnerTrackerLinks(value:unknown):OwnerTrackerLink[]{
 if(!value||typeof value!=='object'||Array.isArray(value))return [];
 const v=value as Record<string,unknown>;
 if(v.contract!==OWNER_TRACKER_LINKS_CONTRACT||!Array.isArray(v.links)||v.links.length>5000)return [];
 const out:OwnerTrackerLink[]=[];
 for(const raw of v.links){
  if(!raw||typeof raw!=='object')return [];
  const l=raw as Record<string,unknown>;
  if(typeof l.productId!=='string'||!PRODUCT.test(l.productId)||typeof l.unitId!=='string'||!UUID.test(l.unitId)
   ||typeof l.deviceId!=='string'||!DEVICE.test(l.deviceId)||typeof l.confirmedAt!=='string'||!Number.isFinite(Date.parse(l.confirmedAt)))return [];
  out.push({productId:l.productId,unitId:l.unitId.toLowerCase(),deviceId:l.deviceId,confirmedAt:new Date(Date.parse(l.confirmedAt)).toISOString(),
   confirmedBy:typeof l.confirmedBy==='string'?l.confirmedBy.slice(0,160):''});
 }
 const count=(key:'productId'|'deviceId')=>out.reduce((m,l)=>m.set(l[key],(m.get(l[key])||0)+1),new Map<string,number>());
 const products=count('productId'),devices=count('deviceId');
 return out.filter(l=>products.get(l.productId)===1&&devices.get(l.deviceId)===1);
}

/** A copy of the Product-ID connection receipt with ownerLink on each linked Product ID. The receipt's own
 * checks are unchanged; mhelpFieldHealth accepts the link only for the same unit and the same checked device. */
export function attachOwnerTrackerLinks(connections:unknown,links:OwnerTrackerLink[]):unknown{
 if(!links.length||!connections||typeof connections!=='object'||!Array.isArray((connections as {items?:unknown}).items))return connections;
 const byProduct=new Map(links.map(l=>[l.productId,l]));
 const c=connections as {items:Record<string,unknown>[]};
 return {...c,items:c.items.map(item=>{
  const link=item&&typeof item.productId==='string'?byProduct.get(item.productId):undefined;
  return link?{...item,ownerLink:{unitId:link.unitId,deviceId:link.deviceId,confirmedAt:link.confirmedAt}}:item;
 })};
}

/** True only when the saved Owner link names this unit and the very device the completed check used. */
export function ownerLinkMatches(exact:{resourceId?:unknown;ownerLink?:unknown}|undefined,unitId:string|null|undefined):boolean{
 const link=exact?.ownerLink as {unitId?:unknown;deviceId?:unknown}|undefined;
 return Boolean(link&&typeof link.unitId==='string'&&typeof unitId==='string'&&link.unitId===unitId.toLowerCase()
  &&typeof link.deviceId==='string'&&exact?.resourceId!=null&&link.deviceId===String(exact.resourceId));
}
