import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const manifest=JSON.parse(readFileSync(new URL('./cos-look-preservation.json',import.meta.url),'utf8'));
assert.equal(manifest.contract,'COS_LOOK_PRESERVATION_V1');
assert.deepEqual(manifest.files.map(file=>file.path),['App.tsx','FleetDashboard.tsx']);
const blob=source=>{const bytes=Buffer.from(source);return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');};
// Reverse the reviewed Dec 29 Victron exact-ID camera route before the existing pinned layout/baseline checks.
const victron=JSON.parse(readFileSync(new URL('./victron-camera-route-preservation.json',import.meta.url),'utf8'));
assert.equal(victron.contract,'COS_VICTRON_CAMERA_ROUTE_PRESERVATION_V1');
assert.deepEqual(victron.files.map(f=>f.path),['App.tsx','FleetDashboard.tsx','workspaceNavigation.ts']);
function beforeVictronCameraRoute(name,source){
 const file=victron.files.find(f=>f.path===name);
 if(!file)return source;
 assert.equal(blob(source),file.candidateBlob,name+': exact reviewed Victron camera route candidate');
 for(const edit of [...file.replacements].reverse()){
  assert.ok(edit.from&&edit.to&&edit.from!==edit.to,name+': explicit Victron reversal');
  assert.equal(edit.count,1,name+': one reviewed Victron block');
  assert.equal(source.split(edit.to).length-1,edit.count,name+': exact Victron route block');
  source=source.replace(edit.to,edit.from);
 }
 assert.equal(blob(source),file.baselineBlob,name+': unchanged pre-Victron source');
 return source;
}
/** Restore the reviewed COS-look edits (28 Nov 2026) to the bytes before them. Unlisted files pass through. */
export function beforeCosLookSource(name,source){
 source=beforeVictronCameraRoute(name,source);
 const file=manifest.files.find(item=>item.path===name);
 if(!file)return source;
 if(name==='FleetDashboard.tsx'){
  // Reverse only the fallback Fleet refresh permission change before checking the reviewed layout.
  for(const [from,to] of [
   ["import {can} from './cosCapabilities';\n",""],
   [` const manualHealthRefreshEnabled=can(session,'equipment.refresh')&&(
  session.role==='Owner'&&session.legacyOwner!==false ||
  session.role==='IT'&&session.legacyOwner===false&&session.features?.fleetAccess===true&&session.productionOwnerUserId==null&&Boolean(readingKey)
 );`," const manualHealthRefreshEnabled=session.role!=='IT';"],
  ]){
   assert.equal(source.split(from).length-1,1,'exact fallback Fleet refresh permission change');
   source=source.replace(from,to);
  }
 }
 if(name==='App.tsx'){
  // Dec 22: explicit Vision denial feedback, no app routing or data changes.
  const denialFeedback="  useEffect(()=>{const denied=()=>show('Vision could not verify your COS access. Sign in again or retry.');window.addEventListener('cos-vision-access-denied',denied);return()=>window.removeEventListener('cos-vision-access-denied',denied);},[show]);\n";
  assert.equal(source.split(denialFeedback).length-1,1,'exact Vision denial feedback');
  source=source.replace(denialFeedback,'');
  const itVisionLine="  const nativeItVision=authorized&&!reloadRequired&&session?.role==='IT'&&session.legacyOwner===false&&session.features?.fleetAccess===true&&session.productionOwnerUserId==null&&typeof session.productionTechnicianUserId==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(session.productionTechnicianUserId);\n";
  const itVisionButton="{nativeItVision&&<button type='button' onClick={openVision}><ApprovedCosIcon name='vision'/> Vision</button>}";
  for(const exact of [itVisionLine,itVisionButton]){assert.equal(source.split(exact).length-1,1,'exact native IT Vision door');source=source.replace(exact,'');}

  // Reverse only the proposed Owner equipment shortcut presentation before checking the unchanged approved pins.
  for(const [from,to] of [
   // My day for IT (1 Jan 2027, James: "I would like Victor to have the same look and feel when he opens his phone"): its
   // import, Home as an IT screen named My day, and its own button on the IT phone bar. Reverted first, so the pairs below
   // still match their exact strings. My day itself is drawn on the Fleet line, which the Dec 29 Victron pin restores whole.
   ["import ItDay, {ItDayIcon} from './ItDay';\n",""],
   ["(dailyOnly?['Home',...IT_DAILY_WORKSPACES]:baseFleetWorkspaces)","(dailyOnly?[...IT_DAILY_WORKSPACES]:baseFleetWorkspaces)"],
   ["const label=(name:string)=>dailyOnly?(name==='Home'?'My day':itDailyLabel(name)):","const label=(name:string)=>dailyOnly?itDailyLabel(name):"],
   [":<>{dailyOnly&&<button type='button' className={'cos-it-day'+(active==='Home'?' cos-approved-selected':'')} aria-current={active==='Home'?'page':undefined} onClick={()=>navigate('Home')}><ItDayIcon/><span>My day</span></button>}<ApprovedCosNavigation active={active} navigate={navigate} mobile",":<ApprovedCosNavigation active={active} navigate={navigate} mobile"],
   ["/></>}<button type='button' aria-label='More'","/>}<button type='button' aria-label='More'"],
   ["icon:({'Home':'home','IT Dashboard':'dashboard','Fleet Dashboard':'map',","icon:({'IT Dashboard':'dashboard','Fleet Dashboard':'map',"],
   // COS on a tech's phone (23 Dec 2026, James: "i want cos to show up on victors account like mine minus the
   // owner app controls"): the capability filter on the phone navigation, and the hard-coded IT phone bar it
   // takes the place of. Reverted first, so the Ask Vision pair below still matches its exact string.
   // An IT sign-in wears the Owner's shell (23 Dec 2026, James on Victor's phone: "Why doesn't it look like mine"):
   // its own marker class for the phone bar's layout, and the same More button on the phone bar.
   ["+(dailyOnly?' cos-it-shell':'')+(active==='Fleet Dashboard'","+(active==='Fleet Dashboard'"],
   ["className={(!fleetOnly||dailyOnly)&&(menu||selectedArea==='Operations')?'cos-approved-selected':''} onClick={openMenu}>{(!fleetOnly||dailyOnly)&&<ApprovedCosIcon name='more'/>}<span>{fleetOnly&&!dailyOnly?'Menu':'More'}</span>","className={!fleetOnly&&!dailyOnly&&(menu||selectedArea==='Operations')?'cos-approved-selected':''} onClick={openMenu}>{!fleetOnly&&!dailyOnly&&<ApprovedCosIcon name='more'/>}<span>{fleetOnly||dailyOnly?'Menu':'More'}</span>"],
   [" canOpen={workspace=>canOpenWorkspace(session,workspace)&&(!fleetOnly||fleetWorkspaces.includes(workspace))}",""],
   ["import {can,canOpenWorkspace} from './cosCapabilities';\n","import {can} from './cosCapabilities';\n"],
   ["{fleetOnly&&!dailyOnly?[{label:'Fleet Dashboard',workspace:'Fleet Dashboard'},{label:'IT overview',workspace:'IT Dashboard'},{label:'Tech Checks',workspace:'Tech Check'}].filter(area=>fleetWorkspaces.includes(area.workspace))","{fleetOnly||dailyOnly?(dailyOnly?[{label:'Fleet Dashboard',workspace:'Fleet Dashboard'},{label:'Camera Health',workspace:'Camera Health'}]:[{label:'Fleet Dashboard',workspace:'Fleet Dashboard'},{label:'IT overview',workspace:'IT Dashboard'},{label:'Tech Checks',workspace:'Tech Check'}]).filter(area=>!fleetOnly||fleetWorkspaces.includes(area.workspace))"],
   // Ask Vision button (18 Dec 2026, James: "center of COS"): the openVision callback and the one prop it adds to each navigation. Reverted before the pinned baseline check.
   ["  // Ask Vision button (18 Dec 2026, James: \"center of COS\"): the full Ask Vision page, over COS (visionDoor.ts).\n  const openVision=useCallback(()=>{openAskVision();},[]);\n",""],
   ["import {openAskVision} from './visionDoor';\n",""],
   ["<ApprovedCosNavigation active={active} navigate={navigate} mobile powerAvailable={!!session&&fleetVrmReadAllowed(session)} onVision={openVision}/>","<ApprovedCosNavigation active={active} navigate={navigate} mobile powerAvailable={!!session&&fleetVrmReadAllowed(session)}/>"],
   ["<ApprovedCosNavigation active={active} navigate={navigate} onVision={openVision}/>","<ApprovedCosNavigation active={active} navigate={navigate}/>"],
   ["import {OwnerEquipmentShortcuts} from './OwnerEquipmentShortcuts';\n",""],
   ["      {!fleetOnly&&!dailyOnly&&authorized&&session?.role==='Owner'&&!reloadRequired&&<OwnerEquipmentShortcuts active={active} navigate={navigate} trackerAvailable={trackerAccess(session)} powerAvailable={fleetVrmReadAllowed(session)}/>}\n",""],
   // Phone bar Power button (6 Dec 2026): the one prop it adds to the phone navigation.
   ["<ApprovedCosNavigation active={active} navigate={navigate} mobile powerAvailable={!!session&&fleetVrmReadAllowed(session)}/>","<ApprovedCosNavigation active={active} navigate={navigate} mobile/>"],
   // InHand Routers page draws its own header (15 Dec 2026, ed71f5a2): the description line it dropped and the header test it added.
   ["  'Camera Health':'Live camera status and existing diagnostics.',\n  'Victron VRM':","  'Camera Health':'Live camera status and existing diagnostics.',\n  'InHand Routers':'Router inventory, IP addresses and timestamped management-port observations.',\n  'Victron VRM':"],
   ["active!=='Fleet Dashboard'&&active!=='InHand Routers'&&(active!=='Camera Health'||route.diagnostics)","active!=='Fleet Dashboard'&&(active!=='Camera Health'||route.diagnostics)"],
   // Back to More from a tool opened there (17 Dec 2026): its import and the one line that draws it.
   ["import {MoreBack} from './MoreBack';\n",""],
   ["      <MoreBack active={active} navigate={navigate} show={!fleetOnly&&!dailyOnly}/>\n",""],
   // Holiday calendar (20 Dec 2026, James: "an area with a calendar where we can set holidays through out the year"): its import, its description and the one line that draws it.
   ["import HolidayCalendar from './HolidayCalendar';\n",""],
   ["  Holidays:'Holidays through the year: customer texts or emails after your OK, then Watchful and the cameras by themselves.',\n",""],
   ["        :active==='Holidays'?<HolidayCalendar owner={session?.role==='Owner'}/>\n",""],
   // Needs you (23 Dec 2026, James: "let's do all upgrades", one list of everything waiting on him): its import, its description and the one line that draws it.
   ["import NeedsYouDesk from './NeedsYouDesk';\n",""],
   ["  'Needs You':'Everything waiting on you, most urgent first: down units, tech help, PO requests, investigations, holiday emails, handoffs and the Fix list.',\n",""],
   ["        :active==='Needs You'?<NeedsYouDesk owner={session?.role==='Owner'} navigate={navigate}/>\n",""],
   // Jobs and POs (23 Dec 2026, upgrades 2 and 3: IT jobs on the phone and PO requests): its import, its description and the one line that draws it.
   ["import WorkDesk from './WorkDesk';\n",""],
   ["  'Work Desk':'Put jobs on a tech\\u2019s phone, answer help requests and approve PO requests.',\n",""],
   ["        :active==='Work Desk'?<WorkDesk owner={session?.role==='Owner'}/>\n",""],
   // Home and the COS tray (31 Dec 2026, James: tabs in a tray at the top, the manager view first): two imports and the tray's
   // one line. Home is drawn on the Fleet line, which the Dec 29 Victron pin above already restores whole.
   ["import CosTray from './CosTray';\nimport ManagerHome, {FleetBanner} from './ManagerHome';\n",""],
   ["    {!fleetOnly&&!dailyOnly&&<CosTray active={active} navigate={navigate} tracker={trackerAccess(session)} power={!!session&&fleetVrmReadAllowed(session)} onVision={openVision} onSignOut={()=>openLegacy('logout')} link={authorized?'ok':checking?'wait':'no'} name={session?.name}/>}\n",""],
   // The tray carries the moving logo for the Owner too, so the side menu's and the top bar's copies are drawn for IT sign-ins only.
   ["      {(fleetOnly||dailyOnly)&&<div className='company-brand'><AnimatedEye full/></div>}\n","      <div className='company-brand'><AnimatedEye full/></div>\n"],
   ["        {(fleetOnly||dailyOnly)&&<div className='company-mobile-brand'><AnimatedEye full/></div>}<span className='company-breadcrumb'>","        <div className='company-mobile-brand'><AnimatedEye full/></div><span className='company-breadcrumb'>"],
   // The tray carries the connection line for the Owner, so the old top bar's copy is drawn for IT sign-ins only.
   ["        {(fleetOnly||dailyOnly)&&<span className={'company-connection'+(!authorized?' company-connection-pending':'')} role='status'><i aria-hidden='true'/>{authorized?'OPERATIONS CONNECTED':checking?'VERIFYING ACCESS':'ACCESS UNAVAILABLE'}</span>}\n","        <span className={'company-connection'+(!authorized?' company-connection-pending':'')} role='status'><i aria-hidden='true'/>{authorized?'OPERATIONS CONNECTED':checking?'VERIFYING ACCESS':'ACCESS UNAVAILABLE'}</span>\n"],
   // COS Health (31 Dec 2026): one import, one description, one render line.
   ["import CosHealthDesk from './CosHealthDesk';\n",""],
   ["  'COS Health':'Every automatic job on the COS server: what ran on time, what is late, and the errors that came back.',\n",""],
   ["        :active==='COS Health'?<CosHealthDesk/>\n",""],
   // Text customers (23 Dec 2026, upgrade 6): one import, one description, one render line.
   ["import TextBlastDesk from './TextBlastDesk';\n",""],
   ["  'Text customers':'Pick a standard message and the sites, and text each person through Dialpad. People off the list are skipped.',\n",""],
   ["        :active==='Text customers'?<TextBlastDesk owner={session?.role==='Owner'}/>\n",""],
   // New install (23 Dec 2026, upgrade 8): one import, one description, one render line.
   ["import NewInstallDesk from './NewInstallDesk';\n",""],
   ["  'New install':'Read the signed customer form, see what is missing, and put the prep job on a tech\\u2019s phone.',\n",""],
   ["        :active==='New install'?<NewInstallDesk owner={session?.role==='Owner'}/>\n",""],
   // Idle SIMs (23 Dec 2026, upgrade 7): one import, one description, one render line.
   ["import SimIdleDesk from './SimIdleDesk';\n",""],
   ["  'Idle SIMs':'Routers dark 14 days or more, sorted by where the unit is: the SIMs to cancel or keep.',\n",""],
   ["        :active==='Idle SIMs'?<SimIdleDesk owner={session?.role==='Owner'} by={session?.name||''}/>\n",""],
   // Alarm report (23 Dec 2026, upgrade 5): one import, one description, one render line.
   ["import AlarmReportDesk from './AlarmReportDesk';\n",""],
   ["  'Alarm Report':'Last 24 hours of Watchful and Becklar: alerts, false alarms by who caused them, police dispatch. Review it, then send Mike his copy.',\n",""],
   ["        :active==='Alarm Report'?<AlarmReportDesk owner={session?.role==='Owner'} by={session?.name||''}/>\n",""],
   // Owner report (23 Dec 2026): one import, one description, one render line.
   ["import OwnerReportDesk from './OwnerReportDesk';\n",""],
   ["  'Owner Report':'This week for the owner: fleet, repeat problem units, recording, IT work, POs and handoffs. Review it, add your notes, get the PDF.',\n",""],
   ["        :active==='Owner Report'?<OwnerReportDesk owner={session?.role==='Owner'} by={session?.name||''}/>\n",""],
  ]){
   assert.equal(source.split(from).length-1,1,'exact Owner shortcut change');
   source=source.replace(from,to);
  }
 }
 assert.equal(blob(source),file.candidateBlob,name+': exact COS-look candidate');
 for(const edit of [...file.replacements].reverse()){
  assert.ok(edit.from&&edit.to&&edit.from!==edit.to,name+': explicit reviewed reversal');
  assert.equal(source.split(edit.to).length-1,edit.count,name+': reviewed block count');
  source=source.replace(edit.to,edit.from);
 }
 assert.equal(blob(source),file.baselineBlob,name+': unchanged before the COS look');
 return source;
}
