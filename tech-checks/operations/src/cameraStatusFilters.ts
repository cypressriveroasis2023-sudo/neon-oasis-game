// Which units a group or a count tile shows. Kept apart from the view so the
// rule the screen follows can be checked on its own.
import type {UnitCameraStatus,UnitSource} from '../shared/starUnitStatus';
import {canonicalCameraUnit} from './fieldCameraHealth';

/** Where a unit's up/down reading comes from. */
export const SOURCE_LABEL:Record<UnitSource,string>={star4live:'Star4Live',ip_check:'Avigilon',reconeyez:'Reconeyez'};
export const sourceOf=(unit:UnitCameraStatus):UnitSource=>unit.source||'star4live';

/** The three kinds of equipment COS carries, as the shop names them. Snipers,
 * Sniper 2s, Sniper 4s and CAM Vs are Avigilon; Recon IIs are Recon; the rest of
 * the camera units are Alibi. A name that does not parse falls back to whichever
 * system reported the unit. The list is searchable by this. */
export type UnitFamily='avigilon'|'recon'|'alibi';
export const FAMILY_LABEL:Record<UnitFamily,string>={avigilon:'Avigilon',recon:'Recon II',alibi:'Alibi'};
const AVIGILON=new Set(['SNIPER','SNIPER2','SNIPER4','CAMV']);
const BY_SOURCE:Record<UnitSource,UnitFamily>={ip_check:'avigilon',reconeyez:'recon',star4live:'alibi'};
export const unitName=(unit:UnitCameraStatus):string=>unit.displayName||unit.unit;
export function familyOf(unit:UnitCameraStatus):UnitFamily{
 const name=canonicalCameraUnit(unitName(unit))?.split('|')[0];
 if(name&&AVIGILON.has(name))return 'avigilon';
 if(name==='RECON2')return 'recon';
 if(name)return 'alibi';
 return BY_SOURCE[sourceOf(unit)];
}

export type Group='field'|'attention'|'shop-online'|'shop';
export type StateFilter='all'|UnitCameraStatus['state'];
/** Which make of equipment a count tile or the list is narrowed to. 'all' is
 * every family, so a brand tile narrows what is already shown rather than
 * replacing it. */
export type FamilyFilter='all'|UnitFamily;

/** How many field units of each make, for the brand tiles. Counted off the same
 * units the list shows, so a tile can never disagree with the rows under it. */
export function familyFieldCounts(units:UnitCameraStatus[]):Record<UnitFamily,number>{
 const totals:Record<UnitFamily,number>={avigilon:0,recon:0,alibi:0};
 for(const unit of units)if(unit.placement==='FIELD')totals[familyOf(unit)]+=1;
 return totals;
}

/** Every unit of each make on this board, shop included. The field tiles stay
 * on familyFieldCounts so a shop unit is never added to the field number. */
export function familyBoardCounts(units:UnitCameraStatus[]):Record<UnitFamily,number>{
 const totals:Record<UnitFamily,number>={avigilon:0,recon:0,alibi:0};
 for(const unit of units)totals[familyOf(unit)]+=1;
 return totals;
}

export const GROUPS:{id:Group;label:string;note:string}[]=[
 {id:'field',label:'In the field',note:'Units with a camera reporting from a customer site.'},
 {id:'attention',label:'Needs attention',note:'Field units that are down, plus Avigilon units that are not verified. Not verified is its own group. It is not Down or Offline.'},
 {id:'shop-online',label:'Online in the shop',note:'Online, still in root. It stays in the shop until somebody moves it to a site.'},
 {id:'shop',label:'In the shop',note:'Everything in root, online or not. Shop units never count as a field outage.'},
];

/** Field units that are not up. Unknown Avigilon units are included. They are not outages. */
export function fieldNeedsAttention(unit:UnitCameraStatus):boolean{
 return unit.placement==='FIELD'&&unit.state!=='GREEN';
}

export const NOT_VERIFIED_LABEL='Unknown / Not verified';
export const NO_ROUTER_LABEL='No router on record';

/** How long since the last answer, as "no answer for 3 h" or "no answer for 3 days". */
export function noAnswerFor(atMs:number, now:number):string{
 if(!Number.isFinite(atMs))return 'no answer on record';
 const hours=Math.max(0, now-atMs)/3_600_000;
 if(hours<48)return 'no answer for '+Math.max(1, Math.round(hours))+' h';
 const days=Math.max(1, Math.round(hours/24));
 return 'no answer for '+days+(days===1?' day':' days');
}

export type AvigilonSilence={unit:string;silenceMs:number;line:string};

function silenceOf(unit:UnitCameraStatus, now:number):{silenceMs:number;line:string}{
 const onlineAt=unit.directCheck?.status==='online'?Date.parse(unit.directCheck.at):NaN;
 const fallback=Date.parse(unit.directCheck?.at||unit.observedAt||'');
 const at=Number.isFinite(onlineAt)?onlineAt:fallback;
 if(!Number.isFinite(at))return {silenceMs:Number.POSITIVE_INFINITY, line:'no answer on record'};
 return {silenceMs:Math.max(0, now-at), line:noAnswerFor(at, now)};
}

/**
 * Unknown field Avigilon units for the Not verified group. Longest silent first.
 * A unit with no router row is listed apart from one whose router is merely offline or stale.
 * Star4Live and Recon units are not in this split.
 */
export function avigilonNotVerified(units:readonly UnitCameraStatus[], hasRouter:(unit:string)=>boolean, now:number):{withRouter:AvigilonSilence[];noRouter:AvigilonSilence[]}{
 const ranked=units.filter(unit=>unit.placement==='FIELD'&&sourceOf(unit)==='ip_check'&&unit.state==='UNKNOWN').map(unit=>{
  const silence=silenceOf(unit, now);
  return {unit:unit.unit, ...silence, noRouter:!hasRouter(unit.unit)};
 });
 ranked.sort((left, right)=>right.silenceMs-left.silenceMs||left.unit.localeCompare(right.unit, undefined, {numeric:true}));
 return {withRouter:ranked.filter(item=>!item.noRouter).map(({unit, silenceMs, line})=>({unit, silenceMs, line})), noRouter:ranked.filter(item=>item.noRouter).map(({unit, silenceMs, line})=>({unit, silenceMs, line}))};
}

export function groupedUnits(units:UnitCameraStatus[],group:Group,query:string,state:StateFilter='all',family:FamilyFilter='all'):UnitCameraStatus[]{
 const text=query.trim().toLowerCase();
 return units.filter(unit=>{
  if(state!=='all'&&unit.state!==state)return false;
  // The make is matched on the parsed family, never on the typed text: a site
  // or address that happens to contain 'alibi' is not an Alibi unit.
  if(family!=='all'&&familyOf(unit)!==family)return false;
  if(group==='field'&&unit.placement!=='FIELD')return false;
  if(group==='attention'&&!fieldNeedsAttention(unit))return false;
  if(group==='shop-online'&&!unit.onlineInShop)return false;
  if(group==='shop'&&unit.placement!=='SHOP')return false;
  if(!text)return true;
  return [unit.unit,unit.displayName||'',unit.site||'',unit.address||'',FAMILY_LABEL[familyOf(unit)]].some(field=>field.toLowerCase().includes(text));
 });
}
