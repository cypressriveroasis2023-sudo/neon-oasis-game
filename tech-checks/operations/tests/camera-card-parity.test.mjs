import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../src/cosBoard/boardApp.ts',import.meta.url),'utf8');
test('camera card uses common visible controls without granting missing actions',()=>{
 const tools=src.slice(src.indexOf('function toolsBar('),src.indexOf('const IPV4 = '));
 assert.match(tools,/Check this unit now/);
 assert.match(tools,/sections\.map[\s\S]*disabled:!box,"aria-controls":box\?\.id/);
 assert.match(src,/label:"Router",box:fold\(routerBox\(v\),"Router",rLine\),unavailable:!S\.rd/);
 assert.match(src,/label:"Fix record",box:can \? fold\(fx,/);
 assert.match(src,/\.filter\(s=>s\.box \|\| s\.unavailable\)/);
 assert.match(tools,/disabled:S\.busy \|\| Boolean\(unavailable\)/);
 assert.match(tools,/No verified mHelp A#/);
 assert.match(tools,/Live connection check is for Field equipment/);
 assert.doesNotMatch(tools,/Send to IT|onTroubleSend/);
 assert.match(src,/Recording playback is not available in this card\. A connection check does not verify recordings/);
});
test('provider channels display only when reported; no added Avigilon forwarded ports',()=>{
 const list=src.slice(src.indexOf('function camsBox'),src.indexOf('const secOf'));
 assert.match(list,/No individual camera readings available here from/);
 assert.match(list,/const camLinks = c => !nvrOnly\(v\) && v\.u\.s!=="a" && ip && c\.p/);
 // James, 11 Dec 2026: Rangers and Spotters (NVR units) open on the unit IP at 81, 80 or 1900, not a camera port.
 assert.match(src,/const NVR_WEB_PORTS = \[81, 80, 1900\];/);
 assert.match(src,/const nvrWeb = v => !!v && \(v\.type==="Ranger" \|\| v\.type==="Spotter"\);/);
 assert.match(src,/const nvrOnly = v => !!v && v\.type==="Ranger";/);
 assert.match(list,/c\.st===1 \? "Online" : c\.st===0 \? "Offline"[\s\S]*"No reading"/);
});
