import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const manifest=JSON.parse(readFileSync(new URL('./cos-look-preservation.json',import.meta.url),'utf8'));
assert.equal(manifest.contract,'COS_LOOK_PRESERVATION_V1');
assert.deepEqual(manifest.files.map(file=>file.path),['App.tsx','FleetDashboard.tsx']);
const blob=source=>{const bytes=Buffer.from(source);return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');};
/** Restore the reviewed COS-look edits (28 Nov 2026) to the bytes before them. Unlisted files pass through. */
export function beforeCosLookSource(name,source){
 const file=manifest.files.find(item=>item.path===name);
 if(!file)return source;
 if(name==='App.tsx'){
  // Reverse only the proposed Owner equipment shortcut presentation before checking the unchanged approved pins.
  for(const [from,to] of [
   ["import {OwnerEquipmentShortcuts} from './OwnerEquipmentShortcuts';\n",""],
   ["      {!fleetOnly&&!dailyOnly&&authorized&&session?.role==='Owner'&&!reloadRequired&&<OwnerEquipmentShortcuts active={active} navigate={navigate} trackerAvailable={trackerAccess(session)} powerAvailable={fleetVrmReadAllowed(session)}/>}\n",""],
  ]){
   assert.equal(source.split(from).length-1,1,'exact Owner shortcut change');
   source=source.replace(from,to);
  }
 }
 if(name==='FleetDashboard.tsx'){
  // Camera status uses the board clock and the dashboard's router list.
  const statusFrom='<FleetCameraStatus now={snapshotNow} routers={routers} fleetCounts={cameraCounts}';
  const statusTo='<FleetCameraStatus fleetCounts={cameraCounts}';
  assert.equal(source.split(statusFrom).length-1,1,'exact Camera status clock');
  source=source.replace(statusFrom,statusTo);
  // Camera status reads the health summary the dashboard already loaded, for last_probe_online_at.
  const healthFrom=' fleetCounts={cameraCounts} health={healthRows}';
  const healthTo=' fleetCounts={cameraCounts}';
  assert.equal(source.split(healthFrom).length-1,1,'exact last-answer health');
  source=source.replace(healthFrom,healthTo);
  // The problem list is built from units after the last answer is attached and Unknown is presented.
  const prepFrom="import {avigilonHealthRows, prepareAvigilonFeed} from './cameraStatusFilters';\n";
  assert.equal(source.split(prepFrom).length-1,1,'exact prepare import');
  source=source.replace(prepFrom,'');
  const todoFrom=' const healthRows=avigilonHealthRows(cameras);\n const presentedCameras=cameraUnits?.length?prepareAvigilonFeed(cameraUnits, healthRows, routers&&Array.isArray(routers.items)?routers.items:null, snapshotNow):null;\n const phoneTodos=presentedCameras?fleetProblems({cameras:presentedCameras.map(unit=>({unit:unit.unit,placement:unit.placement,state:unit.state,offline:unit.offline||0,online:unit.online||0,unknown:unit.unknown||0})),routers:rowTodos.filter(todo=>todo.kind===\'router_offline\').map(todo=>({unit:todo.unit,placement:\'FIELD\' as const,routerOffline:true as const,routerObservedAt:null,cameraOnlineAt:null})),addresses:addressTodos,power:batteryAlarmPower(presentedCameras,vrm,snapshotNow,readPowerAlarmSettings(typeof localStorage===\'undefined\'?null:localStorage),victronFeedFresh),victronFeedFresh,units:presentedCameras,unitNow:snapshotNow,unitRouters:routers&&Array.isArray(routers.items)?routers.items:null}):rowTodos;';
  const todoTo=' const phoneTodos=cameraUnits?.length?fleetProblems({cameras:cameraUnits.map(unit=>({unit:unit.unit,placement:unit.placement,state:unit.state,offline:unit.offline||0,online:unit.online||0,unknown:unit.unknown||0})),routers:rowTodos.filter(todo=>todo.kind===\'router_offline\').map(todo=>({unit:todo.unit,placement:\'FIELD\' as const,routerOffline:true as const,routerObservedAt:null,cameraOnlineAt:null})),addresses:addressTodos,power:batteryAlarmPower(cameraUnits,vrm,snapshotNow,readPowerAlarmSettings(typeof localStorage===\'undefined\'?null:localStorage),victronFeedFresh),victronFeedFresh}):rowTodos;';
  assert.equal(source.split(todoFrom).length-1,1,'exact Not verified problem list');
  source=source.replace(todoFrom,todoTo);
  // The shared camera headline now receives the same router list as the board.
  const from='fleetCountsFromCameraFeed(cameraUnits,recorderLinksFromHealth(cameras.data?.rows),snapshotNow,map||undefined,phoneTodos,routers?.items)';
  const to='fleetCountsFromCameraFeed(cameraUnits,recorderLinksFromHealth(cameras.data?.rows),snapshotNow,map||undefined,phoneTodos)';
  assert.equal(source.split(from).length-1,1,'exact Avigilon router count');
  source=source.replace(from,to);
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
