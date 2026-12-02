import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {api} from './api';
import {cameraTime} from './fieldCameraHealth';
import {STAR_UNIT_STATUS_CONTRACT,countUnits,unitVerdict,type HandEditField,type UnitCameraStatus,type UnitCameraStatusReport,type UnitSource} from '../shared/starUnitStatus';
import UnitStatusMap from './UnitStatusMap';
import {savedAddressByUnit,type SavedAddressPin} from './unitStatusPins';
import {canonicalCameraUnit} from './fieldCameraHealth';
import {type SafeVrmPower} from '../../supabase/functions/cos-operations-pages/vrmSafePower';
import {vrmPortalUrl} from '../../supabase/functions/cos-operations-pages/vrm';
import './fleetCameraStatus.css';
import './sourceAttention.css';
import './readingScope.css';
import {cameraReadingCoverage,cameraUpEvidence,priorCameraReading} from './cameraReadingCoverage';
import './cosMotion.css';
import './fleetNeedsYou.css';
import FleetNeedsYou from './FleetNeedsYou';
import UnitTroubleshoot from './UnitTroubleshoot';
import {routerEvidenceByUnit,routerEvidenceFor} from './routerEvidence';
import FleetFixIt,{type FixItAction} from './FleetFixIt';
import {mhelpEvidenceByUnit,mhelpEvidenceFor} from './mhelpEvidence';
import {editLockReason} from './editLockReason';
import './fleetFixIt.css';
import './unitTroubleshoot.css';
import {needsYouRows} from './fleetNeedsYou';
import SourceHealthStrip from './SourceHealthStrip';
import {fleetSourceFacts} from './fleetSourceFacts';
import {cameraSourceNotice} from './sourceAttention';
import {CosPowerChecks} from './CosPowerAlarmPanel';
import {readPowerAlarmSettings} from './cosPowerAlarms';
import {avigilonUnverifiedTodos, batteryAlarmPower, fleetProblems, victronInstallationsByUnit} from './technicianTodos';
import TechnicianTodoList from './TechnicianTodoList';
import CameraStatusBoardView from './CameraStatusBoardView';
import {avigilonAddressFinding, avigilonCheckAt, avigilonRouterFor, avigilonRouterVerdict, avigilonStaleLine, cameraStatusCounts, presentAvigilonUnit, routerOfflineFact, IN_SHOP_LABEL, type FleetCountSnapshot} from './sharedFleetCounts';
import type {RouterRow} from '../../supabase/functions/cos-operations-pages/routers';
import {SHOP_CAMERA_RULE, SHOP_CAMERA_ONLINE_LABEL, applyShopCameraView, cameraStatusBoard, decideShopCameras, inShopLabel, liveFeedShopRows, type ShopCameraRule} from '../shared/shopCameraStatus';
import {presentedCameraHealth, type CameraHealthChip} from './cameraEvidence';

type Report=UnitCameraStatusReport&{refreshedAt?:string;source?:string;handEditsRead?:boolean;otherSourcesRead?:boolean;canEdit?:boolean;
 recorded?:{unit:string;field:string;action:string;value:string|null;by:string;role:string;duplicate:boolean;pinned?:boolean;pinNote?:string|null}};
import {type Group,type StateFilter,type FamilyFilter,type UnitFamily,GROUPS,FAMILY_LABEL,NOT_VERIFIED_LABEL,NO_ROUTER_LABEL,avigilonNotVerified,avigilonRouterPlace,lastAnsweredIso,familyBoardCounts,familyFieldCounts,familyOf,fieldNeedsAttention,sourceOf,unitName,groupedUnits} from './cameraStatusFilters';
export {groupedUnits};
type Draft={unit:string;placement:'FIELD'|'SHOP';site:string;address:string;publicIp:string;name:string;reason:string};

const DOT:Record<UnitCameraStatus['state'],string>={GREEN:'online',YELLOW:'offline',RED:'offline',UNKNOWN:'unknown'};
/** The provider may still mark a mixed online/unverified unit yellow. Zero
 * confirmed-offline cameras are Unknown on this screen, never "down". */
function presentedUnit(unit:UnitCameraStatus):UnitCameraStatus{
 const state=unitVerdict(unit.online||0,unit.offline||0,unit.unknown||0);
 return state===unit.state?unit:{...unit,state};
}
const STATE_LABEL:Record<UnitCameraStatus['state'],string>={GREEN:'All cameras up',YELLOW:'Some cameras down',RED:'All cameras down',UNKNOWN:'Not verified'};
// Where each reading comes from. Avigilon units (Snipers, CAMVs) are a reachability
// check on the unit, so they are Up or Down as a whole, never camera by camera.
const SOURCE_NAME_LABEL='The provider';
const AVIGILON_STATE:Record<UnitCameraStatus['state'],string>={GREEN:'Up',YELLOW:'Unknown',RED:'Unknown',UNKNOWN:'Unknown'};
/** Online or Down only while the observation itself is inside the 20-minute window. */
function healthChip(status:'online'|'offline'|'unknown', observedAt:string|null|undefined, now:number):CameraHealthChip{
 return presentedCameraHealth({status, observedAt}, now);
}
function avigilonLine(unit:UnitCameraStatus, routers:readonly RouterRow[]|null|undefined, now:number):string{
 if(!unit.publicIp)return 'No IP on file for this unit.';
 const finding=avigilonAddressFinding(unit, now);
 const router=avigilonRouterVerdict(avigilonRouterFor(unit.unit, routers), now);
 if(finding==='up'&&router==='online')return 'The unit answers. Each camera is not checked.';
 if(finding==='miss')return "Last address check didn't answer (shown as Unknown).";
 if(finding==='stale')return avigilonStaleLine(avigilonCheckAt(unit), now);
 if(finding==='up')return router==='offline'
  ? 'The address answered, but the router is not online, so this stays Unknown.'
  : 'The address answered, but the router is not confirmed online, so this stays Unknown.';
 return 'No recent check on this unit.';
}
function unitHealthStatus(unit:UnitCameraStatus):'online'|'offline'|'unknown'{
 return unit.state==='GREEN'?'online':unit.state==='RED'||unit.state==='YELLOW'?'offline':'unknown';
}
const VICTRON:[string,string][]=[['solar_power','Solar'],['load_power','Load'],['battery_voltage','Battery'],['battery_soc','Charge']];

/** One Helios, one Victron installation: matched only when the name is unique on both sides. */
export function victronByUnit(units:UnitCameraStatus[],vrm:any,now:number):Map<string,SafeVrmPower>{
 return victronInstallationsByUnit(units,vrm,now);
}
function victronLine(power:SafeVrmPower):string{
 const newest=(metric:string)=>power.measurements.filter(item=>item.metric===metric).sort((a,b)=>Date.parse(b.observedAt)-Date.parse(a.observedAt))[0];
 return VICTRON.map(([metric,label])=>{const item=newest(metric);return item?label+' '+item.value+' '+item.unit:'';}).filter(Boolean).join(' · ');
}
const FIELD_LABEL:Record<HandEditField,string>={placement:'Field or shop',site:'Site',address:'Address',public_ip:'Public IP',camera:'Cameras on this unit',name:'Name'};

/** A read-only check, so a bad shape is reported rather than guessed at. */
function checkedReport(value:unknown):Report{
 const report=value as Report;
 if(!report||typeof report!=='object'||report.contract!==STAR_UNIT_STATUS_CONTRACT||!Array.isArray(report.units)||!report.counts)throw Error('The Star4Live unit status could not be read.');
 return report;
}


// The actions this screen can actually carry out. Swapping a camera and
// linking a router are real jobs, but they are not things this screen can do,
// so it does not offer a button for them: the written advice says to do them.
const EDITABLE_ACTIONS=['address','ip','placement','name'] as const;

// What each Fix it choice tells the person to do, in one line.
const FIX_SAYS:Record<FixItAction,string>={
 address:'Type the street address of the site. Save it, and the unit pins on the map.',
 ip:'Type the public IP the cameras answer on. Check it against the router before saving.',
 placement:'Set the placement to Shop. It stops counting as a customer outage straight away.',
 name:'Type the name on the unit\u2019s sticker. The provider keeps its own name.',
};
const draftOf=(unit:UnitCameraStatus):Draft=>({unit:unit.unit,placement:unit.placement,site:unit.site||'',address:unit.address||'',publicIp:unit.publicIp||'',name:unit.displayName||'',reason:''});

export default function FleetCameraStatus({now=Date.now(),routers=null,health=null,savedAddresses,addressReviews,fleetCounts,onCameraUnits,shopRule=SHOP_CAMERA_RULE}:{now?:number;routers?:{items?:readonly RouterRow[]}|null;health?:readonly {unit?:string;serviceEvidence?:{lastOnlineAt?:string|null}|null}[]|null;savedAddresses?:readonly SavedAddressPin[]|null;addressReviews?:readonly {unitNumber:string;productId:string;address?:string}[]|null;fleetCounts:FleetCountSnapshot|null;onCameraUnits?:(units:UnitCameraStatus[])=>void;shopRule?:ShopCameraRule}){
 const [report,setReport]=useState<Report|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 const [group,setGroup]=useState<Group>('field'),[query,setQuery]=useState(''),[stateFilter,setStateFilter]=useState<StateFilter>('all');
 const [family,setFamily]=useState<FamilyFilter>('all');
 // Which field a Fix it choice sent the person to, and what it told them.
 const [fixStep,setFixStep]=useState<{action:FixItAction;says:string}|null>(null);
 const [draft,setDraft]=useState<Draft|null>(null),[saving,setSaving]=useState(false),[saveError,setSaveError]=useState(''),[saved,setSaved]=useState('');
 const [vrm,setVrm]=useState<any>(null),[vrmReady,setVrmReady]=useState(false),[fieldMap,setFieldMap]=useState<any>(null);
 // Victron readings for Helios lines. A failed or refused read leaves the lines without power; it is never an outage.
 useEffect(()=>{let cancelled=false;api.get('/api/vrm-fleet').then(result=>{if(!cancelled)setVrm(result.data);}).catch(()=>{}).finally(()=>{if(!cancelled)setVrmReady(true);});return ()=>{cancelled=true;};},[]);
 // Router evidence for the troubleshooting checks. A failure here leaves the
 // router check reading Not checked, which is the truthful answer.
 // What mHelp holds about placement, for the mHelp location check. A failure
 // here leaves that check reading No current evidence, which is truthful.
 useEffect(()=>{let cancelled=false;api.fleetSource('fieldMap').then(map=>{if(!cancelled)setFieldMap(map);}).catch(()=>{});return ()=>{cancelled=true;};},[]);
 const readGeneration=useRef(0);
 const read=useCallback(async(signal?:{cancelled:boolean})=>{
  const generation=++readGeneration.current;
  setLoading(true);
  try{
   const result=await api.get<Report>('/api/unit-camera-status');
   if(signal?.cancelled||generation!==readGeneration.current)return;
   const next=checkedReport(result.data);setReport(next);setError('');onCameraUnits?.(next.units);return true;
  }catch(failure:any){
   if(signal?.cancelled||generation!==readGeneration.current)return;
   // The previous reading stays on screen under its own time; it is never relabelled as current.
   setError(failure?.response?.data?.error||failure?.message||'The Star4Live unit status is unavailable.');return false;
  }finally{if(!signal?.cancelled&&generation===readGeneration.current)setLoading(false);}
 },[]);
 useEffect(()=>{const signal={cancelled:false};read(signal);return ()=>{signal.cancelled=true;};},[read]);

 const writePending=useRef(false);
 const [uncertain,setUncertain]=useState(false);
 const submit=useCallback(async(unit:UnitCameraStatus,field:HandEditField,value:string|null,reason:string,clearValue?:string,pinOnly=false)=>{
  if(writePending.current)return;
  writePending.current=true;
  setSaving(true);setSaveError('');
  try{
   const body:Record<string,unknown>={unitKey:unit.unit,field,requestId:crypto.randomUUID()};
   if(field==='address')body.expectedAddressRevision=unit.addressRevision??null;
   if(value===null){body.action=pinOnly?'clear_pin':'clear';if(clearValue)body.value=clearValue;}else body.value=value;
   if(reason.trim())body.reason=reason.trim();
   // A slow status read that started before this save must not replace it.
   readGeneration.current++;
   const result=await api.post<Report>('/api/unit-camera-status/edit',body);
   readGeneration.current++;
   const next=checkedReport(result.data);
   setReport(next);setDraft(null);
   setSaved(next.recorded?(field==='camera'?(value===null?(clearValue?clearValue+' is back on '+unit.unit:'Every camera is back on '+unit.unit):value+' is no longer on '+unit.unit)
    :pinOnly?'Removed the pin on '+unit.unit+'; saved address kept':value===null?'Cleared the '+FIELD_LABEL[field].toLowerCase()+' edit on '+unit.unit:unit.unit+' '+FIELD_LABEL[field].toLowerCase()+' set to '+value+(next.recorded.pinned===false?' · saved without a pin: '+(next.recorded.pinNote||'no location found'):next.recorded.pinned?' · pin dropped':'')):'Saved.');
  }catch(failure:any){
   setUncertain(true);
   setSaveError(failure?.response?.data?.error||failure?.message||'The edit could not be confirmed. Refresh before trying again.');
  }finally{writePending.current=false;setSaving(false);}
 },[]);

 const coverage=useMemo(()=>report?cameraReadingCoverage(report.units):[],[report]);
 const counts=report?.counts,feed=report?.feed,canEdit=report?.canEdit===true&&report?.handEditsRead===true&&!uncertain;
 const powerSettings=readPowerAlarmSettings(typeof localStorage==='undefined'?null:localStorage);
 const sourceFacts=useMemo(()=>fleetSourceFacts({now,map:fieldMap||undefined,connectionState:typeof fieldMap?.productConnectionsState==='string'?fieldMap.productConnectionsState:undefined,boardCheckedAt:Number.isFinite(Date.parse(fieldMap?.savedBoardReadAt||''))?Date.parse(fieldMap.savedBoardReadAt):null,star:feed?{fresh:feed.fresh,syncedAt:feed.syncedAt??null,status:feed.status??null}:null,includeStar:Boolean(report),victronError:typeof vrm?.sync?.error==='string'?vrm.sync.error:null,victronAttempt:typeof vrm?.sync?.lastAttemptAt==='string'?vrm.sync.lastAttemptAt:null,includeVictron:vrmReady,trackerVerifiedAt:typeof fieldMap?.productConnections?.trackerVerifiedAt==='string'?fieldMap.productConnections.trackerVerifiedAt:null,includeTracker:Boolean(fieldMap)}),[now,fieldMap,feed,report,vrm,vrmReady]);
 const savedByUnit=useMemo(()=>savedAddressByUnit(savedAddresses),[savedAddresses]);
 const savedAddressOf=useCallback((unit:UnitCameraStatus)=>{const key=canonicalCameraUnit(unit.unit);return key?savedByUnit.get(key):undefined;},[savedByUnit]);
 const routerIndex=useMemo(()=>routerEvidenceByUnit(routers,now),[routers,now]);
 const mhelpIndex=useMemo(()=>mhelpEvidenceByUnit(fieldMap),[fieldMap]);
 const victron=useMemo(()=>report?victronByUnit(report.units,vrm,now):new Map<string,SafeVrmPower>(),[report,vrm,now]);
 const routerRows=routers&&Array.isArray(routers.items)?routers.items:null;
 // Presentation clears a failed check's offline count. The sentence still has to describe the check that was saved.
 const rawByUnit=useMemo(()=>{const map=new Map<string,UnitCameraStatus>();for(const unit of report?.units||[])map.set(unit.unit,unit);return map;},[report]);
 const mirrorUnits=useMemo(()=>report?report.units.map(unit=>{
  const answered=lastAnsweredIso(unit, health);
  const withAnswer=answered?{...unit, lastAnsweredAt:answered}:unit;
  return presentedUnit(presentAvigilonUnit(withAnswer, routerRows, now));
 }):[],[report, routerRows, now, health]);
 const liveFeed=useMemo(()=>liveFeedShopRows(mirrorUnits,fieldMap),[mirrorUnits,fieldMap]);
 const shopInputs=liveFeed.inputs;
 const shopReport=useMemo(()=>decideShopCameras(shopInputs,shopRule),[shopInputs,shopRule]);
 const board=useMemo(()=>cameraStatusBoard(mirrorUnits,shopRule,fleetCounts,shopInputs,liveFeed.mhelpCoverage),[mirrorUnits,shopRule,fleetCounts,shopInputs,liveFeed.mhelpCoverage]);
 const units=useMemo(()=>shopRule.enabled?applyShopCameraView(mirrorUnits,shopReport):mirrorUnits,[shopRule,mirrorUnits,shopReport]);
 const shopDecision=(unit:UnitCameraStatus)=>shopReport.byUnit.get(unit.unit.trim().toUpperCase());
 const routerTodos=useMemo(()=>{
  const items=Array.isArray(routers?.items)?routers.items:[];
  return items.flatMap((row: {unitKey?: string; probeStatus: string; checkedAt: string | null; reportedStatus: string; reportedAt: string | null})=>{
   const fact=routerOfflineFact(row,now);
   if(!fact.offline)return [];
   const key=canonicalCameraUnit(String(row.unitKey||''));
   const matches=key?units.filter(unit=>canonicalCameraUnit(unit.unit)===key):[];
   if(matches.length!==1)return [];
   const unit=matches[0];
   const cameraAt=unit.state==='GREEN'&&unit.observedAt?Date.parse(unit.observedAt):NaN;
   return [{unit:unit.unit,placement:unit.placement,routerOffline:true,routerObservedAt:fact.at,cameraOnlineAt:Number.isFinite(cameraAt)?cameraAt:null}];
  });
 },[routers,units,now]);
 const victronFeedFresh=vrmReady&&Boolean(vrm)&&typeof vrm?.sync?.error!=='string';
 const localProblems=useMemo(()=>fleetProblems({
  cameras:units.map(unit=>({unit:unit.unit,placement:unit.placement,state:unit.state,offline:unit.offline||0,online:unit.online||0,unknown:unit.unknown||0})),
  routers:routerTodos,
  addresses:(addressReviews||[]).map(review=>({unit:review.unitNumber,productId:review.productId,placement:'FIELD' as const,address:review.address})),
  power:batteryAlarmPower(units,vrm,now,powerSettings,victronFeedFresh),
  victronFeedFresh,
 }),[units,routerTodos,addressReviews,vrm,now,powerSettings,victronFeedFresh]);
 const routerPlace=(name:string)=>avigilonRouterPlace(name, routerRows, now);
 const unverifiedTodos=useMemo(()=>avigilonUnverifiedTodos(units, routerPlace, now),[units, routerRows, now]);
 const todos=useMemo(()=>{
  const jobs=fleetCounts?fleetCounts.problems:cameraStatusCounts(null,now,localProblems).problems;
  // The Fleet count already carries these. Adding them again would double the list.
  return fleetCounts?jobs:[...jobs, ...unverifiedTodos];
 },[fleetCounts,now,localProblems,unverifiedTodos]);
 const shown=useMemo(()=>report?groupedUnits(units,group,query,stateFilter,family):[],[report,units,group,query,stateFilter,family]);
 const attentionRows=useMemo(()=>{
  if(group!=='attention')return shown.map(unit=>({unit, silence:'', heading:''}));
  const split=avigilonNotVerified(shown, routerPlace, now);
  const marked=new Set([...split.failed, ...split.router, ...split.noRouter].map(item=>item.unit));
  const byUnit=new Map(shown.map(unit=>[unit.unit, unit]));
  const rows:{unit?:UnitCameraStatus;heading?:string;silence?:string}[]=[];
  for(const unit of shown)if(!marked.has(unit.unit))rows.push({unit});
  const listed=[...split.failed, ...split.router];
  if(listed.length||split.noRouter.length){
   rows.push({heading:NOT_VERIFIED_LABEL});
   for(const item of listed)rows.push({unit:byUnit.get(item.unit), silence:item.line});
  }
  if(split.noRouter.length){
   rows.push({heading:NO_ROUTER_LABEL});
   for(const item of split.noRouter)rows.push({unit:byUnit.get(item.unit), silence:item.line});
  }
  return rows;
 },[shown, group, routerRows, now]);
 // Counted off the same units the list shows, so a brand tile and the rows
 // under it can never disagree.
 // Worst first, off the same units the list shows.
 const needsYou=useMemo(()=>report?needsYouRows(units):{rows:[],total:0,unchecked:0},[report,units]);
 const familyCounts=useMemo(()=>report?familyFieldCounts(units):{avigilon:0,recon:0,alibi:0},[report,units]);
 const boardCounts=useMemo(()=>report?familyBoardCounts(units):{avigilon:0,recon:0,alibi:0},[report,units]);
 // Keep status counts in the same make scope as the rows selected by a tile.
 const statusCounts=useMemo(()=>report?countUnits(units.filter(unit=>family==='all'||familyOf(unit)===family)):null,[report,units,family]);
 const upEvidence=useMemo(()=>report?cameraUpEvidence(units.filter(unit=>family==='all'||familyOf(unit)===family)):null,[report,units,family]);
 // Every tile is a filter: clicking one shows exactly the units it counts.
 const tiles:{label:string;count:number;kind:string;group:Group;state:StateFilter}[]=statusCounts?[
  // 'Field units' collided with the Fleet board's 'Field equipment', which
  // counts stands and poles too. Say which one this is.
  {label:'FIELD CAMERA UNITS',count:statusCounts.field.units,kind:'field',group:'field',state:'all'},
  {label:'UP',count:statusCounts.field.green,kind:'online',group:'field',state:'GREEN'},
  {label:'SOME CAMERAS DOWN',count:statusCounts.field.yellow,kind:'offline',group:'field',state:'YELLOW'},
  {label:'DOWN',count:statusCounts.field.red,kind:'offline',group:'field',state:'RED'},
  {label:'NOT VERIFIED',count:statusCounts.field.unknown,kind:'unknown',group:'field',state:'UNKNOWN'},
  {label:'IN SHOP',count:statusCounts.shop.units,kind:'shop',group:'shop',state:'all'},
 ]:[];
 // The three makes COS carries, counted in the field. Each narrows the list the
 // same way a count tile does.
 const brands:{id:UnitFamily;count:number}[]=counts?
  [{id:'avigilon',count:familyCounts.avigilon},
   {id:'recon',count:familyCounts.recon},
   {id:'alibi',count:familyCounts.alibi}]:[];
 // One place that opens a unit for editing and remembers which step we are on.
 const openFix=(unit:UnitCameraStatus,action:FixItAction)=>{
  setSaveError('');setSaved('');
  setDraft(draftOf(unit));
  setFixStep({action,says:FIX_SAYS[action]});
  // The form sits below the checks. Opening it without moving the person to
  // it looks exactly like a button that does nothing.
  const inputId=(action==='placement'?'placement':action)+'-'+unit.unit;
  setTimeout(()=>{const field=document.getElementById(inputId);
   if(field){field.scrollIntoView({block:'center',behavior:'smooth'});(field as HTMLElement).focus();}},0);
 };
 const pick=(nextGroup:Group,nextState:StateFilter,nextFamily:FamilyFilter='all')=>{setGroup(nextGroup);setStateFilter(nextState);setFamily(nextFamily);setQuery('');};
 const openTodo=(todo:{unit:string})=>{
  const unit=units.find(item=>item.unit===todo.unit||unitName(item)===todo.unit);
  pick('field','all','all');
  setQuery(todo.unit);
  setSaveError('');setSaved('');setFixStep(null);
  setDraft(unit?draftOf(unit):null);
 };
 const updatedAt=report?.refreshedAt||feed?.syncedAt||null;
 const sourceNotice=cameraSourceNotice(sourceFacts)||(report?.otherSourcesRead===false?'Avigilon and Reconeyez readings delayed — status may be out of date':null);
 return <section className='cos-camera-status' aria-label='Unit camera status' data-problem-count={todos.length}>
  <header className='cos-camera-status-simple'>
   <h2 className='sr-only'>Camera status</h2>
   <CameraStatusBoardView board={board}/>
   {shopRule.enabled&&shopReport.warnings.length > 0 && <p className='cos-camera-category-line' role='status'>{shopReport.warnings.join(' ')}</p>}
   <p className='cos-camera-board-total'>All Avigilon on board: {report?boardCounts.avigilon:'—'}</p>
   <div className='cos-camera-status-read'>
    <button type='button' disabled={loading||saving} onClick={async()=>{if(await read()){setDraft(null);setUncertain(false);}}}>{loading?'↻ Reading…':'↻ Refresh'}</button>
    <small>{updatedAt?'Updated '+cameraTime(updatedAt,now):loading?'Reading…':'No reading yet'}</small>
   </div>
  </header>
  {sourceNotice&&<p className='cos-camera-source-note' role='status'>{sourceNotice}</p>}
  <TechnicianTodoList todos={todos} onOpen={openTodo}/>
  <details className='cos-camera-about'>
   <summary>About this data</summary>
  <section className='cos-reading-scope' aria-label='Camera status sources and scope'>
   <p className='cos-board-identity'><strong>This board is live camera evidence, not inventory.</strong> What the cameras are doing right now. For what is owned and where it is placed, use the Fleet board.</p>
   <p>Every camera unit, one line each. Stands and poles without a camera are not counted here. Only you and IT can change where a unit is; nothing moves on its own.</p>
   <h3>Separate provider readings, not the Fleet inventory snapshot</h3>
   <p>Camera units only; camera-less stands and poles excluded. Totals and map coverage may differ from the mHelp-based Fleet view.</p>
   <p><strong>Star4Live sync:</strong> {feed?.syncedAt?cameraTime(feed.syncedAt,now):'Not provided'} · {feed?feed.fresh?'Recent sync; individual reading times are below':'Not current':'Freshness unknown'}. This sync time does not date the other sources.</p>
   {error&&<p className='cos-reading-warning'>Latest read failed. Any retained readings keep their original times; they are not a successful refresh.</p>}
   <details><summary>Sources, coverage and reading times</summary>
   {!report?<p>Coverage unknown until a report is read.</p>:<dl>{coverage.map(item=><div key={item.source}>
    <dt>{item.source==='star4live'?'Star4Live cameras':item.source==='ip_check'?'Avigilon unit connections':'Reconeyez detectors'}</dt>
    <dd>{report.otherSourcesRead===false&&item.source!=='star4live'?'Source unavailable; coverage unknown':<>{item.field} Field units in this report · {item.unknown} not verified</>}</dd>
    <dd>Recorded Field observations: {item.oldest?cameraTime(item.oldest,now)+(item.oldest!==item.newest?' to '+cameraTime(item.newest,now):''):'Not provided'}{item.missingTime>0?' · '+item.missingTime+' without a valid reading time':''}</dd>
    <dd>{item.source==='ip_check'?'Reachability only, not individual camera or video verification.':'Provider status, not independent video or recording verification.'}</dd>
   </div>)}</dl>}
   <p>Source coverage above is for all makes before list filters, with saved COS edits where available. A recent observation does not make every unit current; use each row’s status and time. Map pins are separate address evidence, not measured equipment GPS.</p></details>
  </section>
  {feed&&!feed.fresh&&<p className='cos-camera-status-stale'>Star4Live has not reported recently. Every Star4Live unit reads Not verified until the next good sync. No unit is called offline on an old reading.{feed.status&&feed.status!=='ok'?' Last sync status: '+feed.status+'.':''}</p>}
  {report&&report.handEditsRead===false&&<p className='cos-camera-status-stale'>Saved hand edits could not be read. The readings below are the provider's own. Editing is off until they can be read again.</p>}
  {report&&report.otherSourcesRead===false&&<p className='cos-camera-status-stale'>Avigilon and Reconeyez readings could not be read. Only Star4Live units are listed until they can be.</p>}
  <SourceHealthStrip facts={sourceFacts}/>
  {counts&&<FleetNeedsYou rows={needsYou.rows} total={needsYou.total} unchecked={needsYou.unchecked}
   onPick={unit=>{pick('attention','all','all');setQuery(unit);}}/>}
  {counts&&<div className='cos-camera-brand-tiles' role='group' aria-label='Equipment makes in the field'>
   <button type='button' className={'cos-camera-brand-tile'+(family==='all'?' cos-camera-brand-on':'')}
    aria-pressed={family==='all'} onClick={()=>pick('field','all','all')}>
    <span>ALL MAKES</span><strong>{counts.field.units}</strong>
   </button>
   {brands.map(brand=><button key={brand.id} type='button'
    className={'cos-camera-brand-tile cos-camera-brand-'+brand.id+(family===brand.id?' cos-camera-brand-on':'')}
    aria-pressed={family===brand.id} onClick={()=>pick('field','all',brand.id)}>
    <span>{FAMILY_LABEL[brand.id].toUpperCase()}</span><strong>{brand.count}</strong>
   </button>)}
  </div>}
  {counts&&<div className='cos-camera-status-tiles'>{tiles.map(tile=><button key={tile.label} type='button'
   className={'cos-camera-status-tile cos-camera-tile-'+tile.kind} aria-pressed={group===tile.group&&stateFilter===tile.state}
   onClick={()=>pick(tile.group,tile.state,family)}>
   {['online','offline','unknown'].includes(tile.kind)&&<i className={'cos-board-status-dot cos-board-dot-'+tile.kind} aria-hidden='true'/>}
   <span>{tile.label}</span><strong>{tile.count}</strong>
  </button>)}</div>}
  {upEvidence&&<p className='cos-camera-evidence-note' aria-label='What the up count proves'>
   <strong>UP means different checks:</strong> {upEvidence.connections} unit connections reachable · {upEvidence.cameraGroups} camera groups reported up · {upEvidence.detectorGroups} detector groups reported up.
   {' '}Field units for {family==='all'?'all makes':FAMILY_LABEL[family]}; Shop units excluded. These checks do not verify live video or recording.
  </p>}
  <nav className='cos-camera-status-groups' aria-label='Camera status groups'>{GROUPS.map(item=><button key={item.id} type='button' aria-current={group===item.id?'page':undefined} onClick={()=>pick(item.id,'all')}>
   {item.label}{report&&<b>{groupedUnits(units,item.id,'').length}</b>}
  </button>)}</nav>
  <p className='cos-camera-status-note'>{GROUPS.find(item=>item.id===group)!.note}
   {family!=='all'&&<> Showing {FAMILY_LABEL[family]} only.</>}
   {stateFilter!=='all'&&<> Showing only {STATE_LABEL[stateFilter].toLowerCase()}. <button type='button' className='cos-camera-status-clear-filter' onClick={()=>setStateFilter('all')}>Show all</button></>}</p>
  </details>
  {error&&<p className='cos-camera-status-error' role='alert'>{error}{report?' The readings below are from the time above.':''}</p>}
  {uncertain&&<p role='alert'>The save could not be confirmed. Refresh and review the saved address before making another edit.</p>}
  {saved&&<p className='cos-camera-status-saved' role='status'>{saved}</p>}
  {report&&(group==='field'||group==='attention')&&<UnitStatusMap savedAddresses={savedAddresses} units={group==='attention'?units.filter(fieldNeedsAttention):units}
   onSelect={unit=>{setStateFilter('all');setFamily('all');setQuery(unit);}}/>}
  <div className='cos-camera-status-search'>
   <label className='sr-only' htmlFor='cos-camera-status-search'>Find a unit or site</label>
   <input id='cos-camera-status-search' type='search' placeholder='Find a unit or site…' value={query} onChange={event=>setQuery(event.target.value)}/>
   {query&&<button type='button' aria-label='Clear search' onClick={()=>setQuery('')}>×</button>}
  </div>
  <ul className='cos-camera-status-list'>
   {attentionRows.map(entry=>{if(entry.heading)return <li key={'heading-'+entry.heading} className='cos-camera-not-verified-heading'><h3>{entry.heading}</h3></li>;const unit=entry.unit!;const decision=shopDecision(unit);const inShop=decision?.inShop===true;const chip=healthChip(inShop?'online':unitHealthStatus(unit), unit.observedAt, now);const staleHealth=chip.state==='unknown'&&(inShop||unitHealthStatus(unit)!=='unknown');const dot=staleHealth?'unknown':inShop?'online':DOT[unit.state];const notVerified=Boolean(entry.silence);return (<li key={unit.unit} className={'cos-camera-status-row'+(notVerified?' cos-camera-not-verified':'')+' cos-camera-state-'+(notVerified||staleHealth?'unknown':unit.state.toLowerCase())}>
    <div className='cos-camera-status-main'>
     <div className='cos-camera-status-unit'>
      <strong><i className={'cos-board-status-dot cos-board-dot-'+dot} style={staleHealth?{background:chip.color}:undefined} aria-hidden='true'/>{unitName(unit)}</strong>
      <small className={inShop||unit.placement==='SHOP'?'cos-in-shop':undefined}>{inShop?inShopLabel(decision?.tags??[]):unit.placement==='FIELD'?(unit.siteNamePending?unit.site+' · name not entered yet':unit.site):IN_SHOP_LABEL+(sourceOf(unit)==='star4live'?' · root':'')}</small>
      {decision?.flag&&<small className='cos-camera-status-flag'>{decision.flag}</small>}
      {unit.placement==='FIELD'&&<small className='cos-camera-status-address'>{unit.location?'📍 '+(unit.address||unit.location.matchedAddress):unit.address?unit.address+' · no pin yet (the address service could not place it)':savedAddressOf(unit)?'◌ '+savedAddressOf(unit)!.address+' · address on file, nobody has confirmed it':'No address on the map yet'}</small>}
      {unit.handEdits&&Object.entries(unit.handEdits).filter(([field])=>field!=='address').map(([field,edit])=><small key={field} className='cos-camera-status-edit-note'>
       {FIELD_LABEL[field as HandEditField]} set by hand to “{edit.value}” by {edit.by}{edit.at?' '+cameraTime(edit.at,now):''}
       {edit.providerAgrees?' · '+FAMILY_LABEL[familyOf(unit)]+' now agrees':edit.providerValue?' · '+FAMILY_LABEL[familyOf(unit)]+' still says “'+edit.providerValue+'”':' · '+FAMILY_LABEL[familyOf(unit)]+' has no value'}
       {edit.reason?' · '+edit.reason:''}
      </small>)}
     </div>
     <div className='cos-camera-status-detail'>
      <span><b className={'cos-camera-status-source cos-camera-family-'+familyOf(unit)}>{FAMILY_LABEL[familyOf(unit)]}</b>{staleHealth?<b className='cos-camera-health-chip' style={{color:chip.color}}>Unknown</b>:inShop?SHOP_CAMERA_ONLINE_LABEL:sourceOf(unit)==='ip_check'?AVIGILON_STATE[unit.state]:STATE_LABEL[unit.state]+' · '+unit.online+' of '+unit.cameras+' up'}</span>
      {notVerified&&<small className='cos-camera-not-verified-age'>{entry.silence}</small>}
      {!inShop&&!staleHealth&&(sourceOf(unit)==='ip_check'?<small>{avigilonLine(rawByUnit.get(unit.unit)||unit, routerRows, now)}</small>
       :unit.down.length>0&&<small>{unit.down.some(camera=>camera.status==='offline')?'Down: ':'Not verified: '}{unit.down.map(camera=>{const prior=priorCameraReading(camera);return camera.name+(camera.status==='unknown'?' (not verified'+(prior?'; last reported '+prior.status+' '+cameraTime(prior.at,now):'')+')':'');}).join(', ')}</small>)}
      {victron.has(unit.unit)&&<><small className='cos-camera-status-victron'>Victron · {victronLine(victron.get(unit.unit)!)||'no saved power readings'} · <a href={vrmPortalUrl(victron.get(unit.unit)!.installationId)} target='_blank' rel='noopener noreferrer'>Open Victron ↗</a></small><CosPowerChecks measurements={victron.get(unit.unit)!.measurements} now={now} settings={powerSettings}/></>}
      <small>{unit.observedAt?'read '+cameraTime(unit.observedAt,now):'no reading time'}</small>
      <button type='button' className='cos-camera-status-edit-open' aria-expanded={draft?.unit===unit.unit}
       onClick={()=>{setSaveError('');setSaved('');setFixStep(null);setDraft(draft?.unit===unit.unit?null:draftOf(unit));}}>
       {draft?.unit===unit.unit?'Close':canEdit?'Open \u2192':'Details \u2192'}
      </button>
     </div>
    </div>
    {draft?.unit===unit.unit&&<form className='cos-camera-status-edit' onSubmit={event=>event.preventDefault()} aria-label={'Unit panel for '+unit.unit}>
     <h3 className='cos-camera-status-panel-heading'>{unitName(unit)}</h3>
     {/* Camera status holds the provider reading, the camera list, the public
         IP and the saved address. Router, port and mHelp evidence live on the
         Fleet board and are not read here, so those checks say Not checked
         rather than being guessed at. */}
     <UnitTroubleshoot unit={unit} evidence={(()=>{
      const router=routerEvidenceFor(unit,routerIndex);
      // Only what was actually read is handed over. Port and mHelp evidence
      // live on the Fleet board and are not read here, so those checks say
      // Not checked rather than being guessed at.
      return {routerLinked:routers?router.linked:undefined,
              portsAnswered:router.reachable===undefined?undefined:[router.reachable],
              mhelp:mhelpEvidenceFor(unit,mhelpIndex)};
     })()}
      supported={canEdit?EDITABLE_ACTIONS:[]}
      onAction={actionId=>openFix(unit,actionId as FixItAction)}/>
     <FleetFixIt unitKey={unit.unit} canEdit={canEdit} onPick={action=>openFix(unit,action)}/>
     {fixStep&&<p className='cos-fixit-step'>{fixStep.says}</p>}
     {unit.displayName&&<p className='cos-camera-status-renamed'>{SOURCE_NAME_LABEL} calls this unit {unit.unit}.</p>}
     <ul className='cos-camera-status-cameras' aria-label={'Cameras on '+unit.unit}>
      {(unit.cameraList||[]).map(camera=>{const cameraChip=healthChip(camera.status==='online'?'online':camera.status==='offline'?'offline':'unknown', unit.observedAt, now);const cameraStale=!camera.removed&&cameraChip.state==='unknown'&&camera.status!=='unknown';return <li key={camera.name} className={'cos-camera-status-camera'+(camera.removed?' cos-camera-status-camera-off':'')}>
       <i className={'cos-board-status-dot cos-board-dot-'+(camera.removed||cameraStale?'unknown':camera.status==='online'?'online':camera.status==='offline'?'offline':'unknown')} style={cameraStale?{background:cameraChip.color}:undefined} aria-hidden='true'/>
       <span>{camera.name}</span>
       <small style={cameraStale?{color:cameraChip.color}:undefined}>{camera.removed?'Taken off this unit by hand \u00b7 not counted'
        :cameraStale?'Unknown':camera.status==='online'?'Online':camera.status==='offline'?'Offline':'Not verified'}
        {!camera.removed&&priorCameraReading(camera)&&' · last reported '+priorCameraReading(camera)!.status+' '+cameraTime(priorCameraReading(camera)!.at,now)}
        {!camera.removed&&!camera.atSite&&unit.placement==='FIELD'?' \u00b7 in the shop, not at this site':''}</small>
       {canEdit&&(camera.removed
        ?<button type='button' disabled={saving} onClick={()=>submit(unit,'camera',null,draft.reason,camera.name)}>Put back</button>
        :<button type='button' disabled={saving} onClick={()=>submit(unit,'camera',camera.name,draft.reason)}>Swapped out</button>)}
      </li>;})}
      {!(unit.cameraList||[]).length&&<li className='cos-camera-status-camera'><small>{FAMILY_LABEL[familyOf(unit)]} reports no camera list for this unit.</small></li>}
     </ul>
     {!canEdit&&editLockReason(report,uncertain)&&<p className='cos-camera-status-locked'>{editLockReason(report,uncertain)}</p>}
     {canEdit&&<p>Where a unit is, its site, its address and which cameras are on it are yours to set. Up or down always stays whatever {FAMILY_LABEL[familyOf(unit)]} reports.</p>}
     {canEdit&&<>
     <div className='cos-camera-status-edit-row'>
      <span id={'placement-'+unit.unit}>Field or shop</span>
      <div role='group' aria-labelledby={'placement-'+unit.unit} className='cos-camera-status-toggle'>
       {(['FIELD','SHOP'] as const).map(value=><button key={value} type='button' aria-pressed={draft.placement===value} disabled={saving}
        onClick={()=>setDraft({...draft,placement:value})}>{value==='FIELD'?'In the field':'In the shop'}</button>)}
      </div>
      <button type='button' disabled={saving||draft.placement===unit.placement} onClick={()=>submit(unit,'placement',draft.placement,draft.reason)}>Save</button>
      {unit.handEdits?.placement&&<button type='button' disabled={saving} onClick={()=>submit(unit,'placement',null,draft.reason)}>Use {FAMILY_LABEL[familyOf(unit)]}</button>}
     </div>
     <div className='cos-camera-status-edit-row'>
      <label htmlFor={'name-'+unit.unit}>Name</label>
      <input id={'name-'+unit.unit} type='text' maxLength={120} value={draft.name} disabled={saving} placeholder={unit.unit}
       onChange={event=>setDraft({...draft,name:event.target.value})}/>
      <button type='button' disabled={saving||!draft.name.trim()||draft.name.trim()===unitName(unit)}
       onClick={()=>submit(unit,'name',draft.name.trim(),draft.reason)}>Save name</button>
      {unit.displayName&&<button type='button' disabled={saving}
       onClick={()=>submit(unit,'name',null,draft.reason)}>Use {FAMILY_LABEL[familyOf(unit)]}</button>}
     </div>
     {draft.placement==='FIELD'&&<div className='cos-camera-status-edit-row'>
      <label htmlFor={'site-'+unit.unit}>Customer and site</label>
      <input id={'site-'+unit.unit} type='text' maxLength={120} value={draft.site} disabled={saving}
       placeholder='Customer - site' onChange={event=>setDraft({...draft,site:event.target.value})}/>
      <button type='button' disabled={saving||!draft.site.trim()||draft.site.trim()===(unit.site||'')} onClick={()=>submit(unit,'site',draft.site.trim(),draft.reason)}>Save</button>
      {unit.handEdits?.site&&<button type='button' disabled={saving} onClick={()=>submit(unit,'site',null,draft.reason)}>Use Star4Live</button>}
     </div>}
     {draft.placement==='FIELD'&&<div className='cos-camera-status-edit-row'>
      <label htmlFor={'address-'+unit.unit}>Address (drops the pin)</label>
      <input id={'address-'+unit.unit} type='text' maxLength={200} value={draft.address} disabled={saving||unit.placement!=='FIELD'} autoComplete='street-address'
       placeholder='123 Main St, Houston, TX 77002' onChange={event=>setDraft({...draft,address:event.target.value})}/>
      <button type='button' disabled={saving||unit.placement!=='FIELD'||!draft.address.trim()||draft.address.trim()===(unit.address||'')} onClick={()=>submit(unit,'address',draft.address.trim(),draft.reason)}>Save</button>
      {unit.location&&<button type='button' disabled={saving} onClick={()=>submit(unit,'address',null,draft.reason,undefined,true)}>Remove pin only</button>}
      {unit.address&&!unit.location&&<button type='button' disabled={saving||unit.placement!=='FIELD'||draft.address!==unit.address} onClick={()=>submit(unit,'address',unit.address!,draft.reason)}>Retry pin lookup</button>}
      {unit.handEdits?.address&&<button type='button' disabled={saving} onClick={()=>submit(unit,'address',null,draft.reason)}>Remove address and pin</button>}
      {unit.placement!=='FIELD'&&<small>Save “In the field” first, then add the address.</small>}
     </div>}
     {sourceOf(unit)==='star4live'&&<div className='cos-camera-status-edit-row'>
      <label htmlFor={'ip-'+unit.unit}>Public IP</label>
      <input id={'ip-'+unit.unit} type='text' inputMode='decimal' maxLength={15} value={draft.publicIp} disabled={saving}
       placeholder='38.246.0.0' onChange={event=>setDraft({...draft,publicIp:event.target.value})}/>
      <button type='button' disabled={saving||!draft.publicIp.trim()||draft.publicIp.trim()===(unit.publicIp||'')} onClick={()=>submit(unit,'public_ip',draft.publicIp.trim(),draft.reason)}>Save</button>
      {unit.handEdits?.public_ip&&<button type='button' disabled={saving} onClick={()=>submit(unit,'public_ip',null,draft.reason)}>Use Star4Live</button>}
     </div>}
     <div className='cos-camera-status-edit-row'>
      <label htmlFor={'reason-'+unit.unit}>Why (optional)</label>
      <input id={'reason-'+unit.unit} type='text' maxLength={400} value={draft.reason} disabled={saving}
       placeholder='Tech moved it today' onChange={event=>setDraft({...draft,reason:event.target.value})}/>
     </div>
     {saveError&&<p className='cos-camera-status-error' role='alert'>{saveError}</p>}
     <small>Every edit is kept with your name and the time. No provider is ever written to; a tech still changes VCC.</small>
     </>}
    </form>}
   </li>);})}
   {!shown.length&&<li className='cos-camera-status-empty'>{loading?'Reading Star4Live…':error?'No readings to show.':query?'No unit matches that search.':'No units in this group.'}</li>}
  </ul>
 </section>;
}
