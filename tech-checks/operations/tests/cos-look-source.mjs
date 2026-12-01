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
