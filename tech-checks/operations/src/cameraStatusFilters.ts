// Which units a group or a count tile shows. Kept apart from the view so the
// rule the screen follows can be checked on its own.
import type {UnitCameraStatus,UnitSource} from '../shared/starUnitStatus';
import {canonicalCameraUnit} from './fieldCameraHealth';
import {CAMERA_FRESH_MS} from './cameraEvidence';
import {avigilonCheckAge, avigilonCheckAt, avigilonRouterFor, avigilonRouterVerdict, presentAvigilonUnit} from './sharedFleetCounts';
import {exactUnitName, type RouterRow} from '../../supabase/functions/cos-operations-pages/routers';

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
export const ROUTER_NOT_ONLINE='router not online';

export type RouterPlace='online'|'offline'|'unconfirmed'|'none'|'unavailable';
export type AvigilonSilence={unit:string;silenceMs:number;line:string};
export type AvigilonNotVerified={failed:AvigilonSilence[];router:AvigilonSilence[];noRouter:AvigilonSilence[]};

/** Where this unit's router reading sits. `unavailable` means the router list did not load. `none` means it loaded and this unit has no row. */
export function avigilonRouterPlace(unit:string, routers:readonly RouterRow[]|null|undefined, now:number):RouterPlace{
 if(!routers)return 'unavailable';
 const row=avigilonRouterFor(unit, routers);
 if(!row)return 'none';
 return avigilonRouterVerdict(row, now);
}

/** Last successful address answer already on the client: the health row's service last-online time is camera_devices.last_probe_online_at. An online check is itself an answer. */
export function lastAnsweredIso(unit:UnitCameraStatus, health?:readonly {unit?:string;serviceEvidence?:{lastOnlineAt?:string|null}|null}[]|null):string|null{
 if(unit.lastAnsweredAt)return unit.lastAnsweredAt;
 const key=exactUnitName(unit.unit);
 let best=0, iso:string|null=null;
 for(const row of health||[]){
  if(!row||exactUnitName(row.unit)!==key)continue;
  const stamp=row.serviceEvidence?.lastOnlineAt;
  const at=stamp?Date.parse(stamp):NaN;
  if(Number.isFinite(at)&&at>best){best=at; iso=stamp!;}
 }
 if(iso)return iso;
 if(unit.directCheck?.status==='online'&&unit.directCheck.at)return unit.directCheck.at;
 return null;
}

function checkAge(atMs:number, now:number):string{
 return Number.isFinite(atMs)?avigilonCheckAge(atMs, now):'';
}

/**
 * What the Not verified row can actually say.
 * A fresh answer says it answered. A failed check says the check didn't answer.
 * Silence with no failed check is counted from the last successful answer.
 */
function routerNote(place:RouterPlace):string{
 if(place==='none')return ' · no router on record';
 if(place==='unavailable')return ' · router data unavailable';
 if(place==='online')return '';
 return ' · '+ROUTER_NOT_ONLINE;
}

function notVerifiedLine(unit:UnitCameraStatus, place:RouterPlace, now:number):{line:string;rankMs:number}{
 const checkAt=avigilonCheckAt(unit);
 const fresh=Number.isFinite(checkAt)&&now-checkAt<=CAMERA_FRESH_MS&&checkAt<=now+60_000;
 const missed=unit.directCheck?.status==='offline'&&Number.isFinite(checkAt);
 const answered=unit.directCheck?.status==='online'&&Number.isFinite(checkAt);
 const answerAt=Date.parse(lastAnsweredIso(unit)||'');
 const sinceAnswer=Number.isFinite(answerAt)?Math.max(0, now-answerAt):Number.POSITIVE_INFINITY;
 const pending=unit.lastAnswerPending===true;
 const unknownAnswer=pending?' · last answer unavailable':' · never answered on record';
 if(missed){
  const howLong=Number.isFinite(answerAt)?' · no answer for '+checkAge(answerAt, now):unknownAnswer;
  return {line:"didn't answer at the last check, "+checkAge(checkAt, now)+' ago'+howLong+routerNote(place), rankMs:sinceAnswer};
 }
 if(answered&&fresh)return {line:'answered '+checkAge(checkAt, now)+' ago'+routerNote(place), rankMs:Math.max(0, now-checkAt)};
 if(Number.isFinite(answerAt))return {line:'no answer for '+checkAge(answerAt, now)+routerNote(place), rankMs:sinceAnswer};
 return {line:(pending?'last answer unavailable':'never answered on record')+routerNote(place), rankMs:Number.POSITIVE_INFINITY};
}

const bySilence=(left:AvigilonSilence&{rank:number}, right:AvigilonSilence&{rank:number})=>
 right.silenceMs-left.silenceMs||left.unit.localeCompare(right.unit, undefined, {numeric:true});

/**
 * The server unit has no lastAnsweredAt. The last successful probe is already on
 * the camera-health summary as serviceEvidence.lastOnlineAt. A row the server
 * marked online or offline, with only observedAt, is that check.
 * Then the same Unknown presentation the Camera status row uses.
 */
/**
 * Rows already on screen. A refresh sets loading while the previous summary stays,
 * and that summary is still the last answer. No data yet, or a read that errored
 * (even with old rows still attached), is unavailable.
 */
export function avigilonHealthRows<T>(read:{data?:{rows?:readonly T[]|null}|null;loading?:boolean;error?:string|null}|null|undefined):readonly T[]|null{
 if(!read||read.error||!read.data)return null;
 return read.data.rows??null;
}

export function prepareAvigilonFeed(units:readonly UnitCameraStatus[], health:readonly {unit?:string;serviceEvidence?:{lastOnlineAt?:string|null}|null}[]|null|undefined, routers:readonly RouterRow[]|null|undefined, now:number):UnitCameraStatus[]{
 const healthLoaded=health!=null;
 return units.map(unit=>{
  if(sourceOf(unit)!=='ip_check')return unit;
  const answered=lastAnsweredIso(unit, healthLoaded?health:[]);
  let next:UnitCameraStatus=answered&&unit.lastAnsweredAt!==answered?{...unit, lastAnsweredAt:answered}:unit;
  if(!next.directCheck&&next.observedAt){
   if((next.offline||0)>0)next={...next, directCheck:{status:'offline', at:next.observedAt, confirmed:next.state==='RED'}};
   else if((next.online||0)>0&&(next.unknown||0)===0)next={...next, directCheck:{status:'online', at:next.observedAt, confirmed:false}};
  }
  const known=Boolean(next.lastAnsweredAt)||(next.directCheck?.status==='online'&&Boolean(next.directCheck.at));
  if(!healthLoaded&&!known)next={...next, lastAnswerPending:true};
  return presentAvigilonUnit(next, routers, now);
 });
}

/**
 * Unknown field Avigilon units. Failed checks come first, longest since the last
 * successful probe first. Then units whose router is not online, then units with
 * no router row. Star4Live and Recon units are not in this split.
 */
export function avigilonNotVerified(units:readonly UnitCameraStatus[], routerPlace:(unit:string)=>RouterPlace, now:number):AvigilonNotVerified{
 const failed:Array<AvigilonSilence&{rank:number}>=[], router:Array<AvigilonSilence&{rank:number}>=[], noRouter:Array<AvigilonSilence&{rank:number}>=[];
 for(const unit of units){
  if(unit.placement!=='FIELD'||sourceOf(unit)!=='ip_check'||unit.state!=='UNKNOWN')continue;
  const place=routerPlace(unit.unit);
  const said=notVerifiedLine(unit, place, now);
  const failedCheck=unit.directCheck?.status==='offline'&&Number.isFinite(avigilonCheckAt(unit));
  const row={unit:unit.unit, silenceMs:said.rankMs, line:said.line, rank:failedCheck?0:place==='none'?2:1};
  (row.rank===0?failed:place==='none'?noRouter:router).push(row);
 }
 failed.sort(bySilence); router.sort(bySilence); noRouter.sort(bySilence);
 const bare=({unit, silenceMs, line}:AvigilonSilence)=>({unit, silenceMs, line});
 return {failed:failed.map(bare), router:router.map(bare), noRouter:noRouter.map(bare)};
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
