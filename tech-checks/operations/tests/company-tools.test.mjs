// 2026-10-21 reviewed embedded Camera Health navigation guard; normalize its exact block and retain baseline hashes.
// 2026-10-18 provider count markup folds into a disclosure; script hashes are unchanged.
// 2026-10-17 reviewed shared Camera Health entry, explicit diagnostics/return links,
// provider-group wording and removal of historical 2026 synthetic tracker rows (#197).
// Navigation and saved-only diagnostics are covered by camera-health-overview and
// camera-diagnostics-access browser regressions; retain exact script/markup checks.
// 2026-10-15 reviewed four-minute saved-only scheduling and shared placement-read helper cache keys; normalize only these URLs.
// 2026-10-14 reviewed static eye image/icon cache keys; script hashes stay unchanged.
// 2026-10-12 canonical fleet dashboard entry; all provider diagnostics scripts remain byte-for-byte unchanged.
// 2026-10-12 reviewed source-separated direct diagnostic wording; current daily four-view markers preserved.
// 2026-10-08 reviewed read-only effective placement adapter; exact identity, stale read and actual-entry browser coverage.
// 2026-10-08 reviewed SHOP/new-installation and incomplete-field repair cache tag; isolated regressions cover the flows.
// 2026-10-08 reviewed address-editor cache version; authenticated prefill/no-op/race coverage is in camera-placement-prefill tests.
// 2026-10-08 scoped IP/revision-bound diagnostics and sanitized reports; source/port/export/browser regressions added.
// Reviewed placement dialogs, global inventory search and Field Map links; covered by scoped browser tests.
// Reviewed 2026-10-07: 15-minute visible-only routine reads and 20-minute evidence presentation allowance.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import test from 'node:test';

// Camera Health: reviewed offline/shop source-classification hotfix; exact area mapping and all writes preserved.
// Camera pages: reviewed 2026-10-06 check-history and unit-overview changes, covered by source-aware and navigation tests.
// Camera access: reviewed 2026-10-07 family service filters, saved endpoints, and front-card controls.
// Recon battery: reviewed scalar-only readings, zero/null handling, source-time labels, and inventory-only sync copy.
// Battery tests cover freshness without queries or resetting edits; no polling frequency changes.
// Access regression tests cover links independent of observations; probes, settings and auth unchanged.
// Vision includes the reviewed visible-composer repair (behavior covered by vision-composer.browser.spec.mjs).
// Other tools retain origin/main 276c6d5e2c98c41a8ba71e78c560b04d6f9b998b hashes.
// Includes inline bodies and external script URLs. Theme work cannot change auth,
// data, diagnostics, rules or action handlers in the four connected tools.
const scriptHashes = {
  "camera-health": "df0faa354d971edf8cf31278e4279ef5f1ec9f74b6447b99ef2b92f04ae35fce",
  "camera-detail": "9d90b9fc576e1d22e1742a7445cf18a822e81e5fe28b02bff2ee31663719eb51",
  "onsite-vision": "a0c436bf9956cd07305c5583837c061c032ea12e3b8ffa44d5704a6a6ddc1dbd",
  "it-send-repair": "d63cb02a6d28f1ac6d6631e772da6d5f24efbe075d07e596e354a12f79d34cf9"
};
const markupHashes = {
  "camera-health": "6c17cc0bded1a86c9efb9550d219b3771a1ac6b42020c34d9d50fb01c363935d",
  "camera-detail": "c4f967b25a7b6a6621dde7badd75e4f26a5cb4e77780316a07e4686561e3a9dd",
  "onsite-vision": "461a1982b7627e78929534d637f5629f3a64125aee0f16a12459d7e430c5f711",
  "it-send-repair": "600644052c3187b8af00740732f0fb0b81266d3cf902068e3de6eeda7e123b45"
};
const theme = readFileSync(new URL('../../company-tools-theme.css',import.meta.url),'utf8');
for (const [name,hash] of Object.entries(scriptHashes)) {
  test(`company tools ${name} preserves reviewed script bytes and loads final theme`,()=>{
    let original=readFileSync(new URL(`../../${name}.html`,import.meta.url),'utf8');
    // User-requested 15-minute saved-camera cadence; preserve all other bytes.
    // Real scheduler/hidden-tab/freshness behavior is tested separately.
    let navigationPreserved=original;
    if(name==='camera-health'){
      // Reviewed reversal for the Watchful monitored field count. The script
      // and markup hashes below stay the reviewed baselines.
      const monitoredFunction="function sharedMonitoredField(){const snapshot=window.COS_WATCHFUL_SNAPSHOT;if(!snapshot||snapshot.contract!=='COS_WATCHFUL_MONITORED_V1'||snapshot.fresh!==true||!Number.isInteger(snapshot.units))return null;return snapshot;}\n";
      const monitoredCall='sharedMonitored=sharedMonitoredField(),';
      const monitoredScope="(sharedMonitored?sharedMonitored.units:groups.filter(g=>g.scope==='field').length)";
      assert.equal(original.split(monitoredFunction).length-1,1,'camera-health monitored function');
      assert.equal(original.split(monitoredCall).length-1,1,'camera-health monitored call');
      assert.equal(original.split(monitoredScope).length-1,1,'camera-health monitored scope');
      original=original.replace(monitoredFunction,'').replace(monitoredCall,'').replace(monitoredScope,"groups.filter(g=>g.scope==='field').length");
      assert.equal(original.split('const CAMERA_AUTO_REFRESH_MS=15*60*1000;').length-1,1);
      assert.equal(original.split('Saved status refreshes every 15 minutes;').length-1,1);
      navigationPreserved=original.replace('const CAMERA_AUTO_REFRESH_MS=15*60*1000;','const CAMERA_AUTO_REFRESH_MS=4*60*1000;').replace('Saved status refreshes every 15 minutes;','Saved status refreshes every 4 minutes;');
    }
    if(name==='onsite-vision'&&original.includes('onsite-vision-fleet-data.js')){
      // Reviewed main be5ebf13 additions: preserve the exact prior baseline after
      // asserting each new asset entry once. Vision behavior has its own tests.
      const fleet='<script src="./onsite-vision-fleet-data.js?v=vision-mhelp-candidates-20261023" defer></script>\n  ';
      const script='onsite-vision.js?v=vision-fleet-direct-20261023';
      const style='onsite-vision.css?v=vision-fleet-unit-groups-20261023';
      for(const entry of [fleet,script,style])assert.equal(original.split(entry).length-1,1);
      navigationPreserved=original.replace(fleet,'').replace(script,'onsite-vision.js?v=vision-composer-20261006a').replace(style,'onsite-vision.css?v=vision-integrated-20260927');
    }
    if(name==='camera-health'){
      // Rule change, reviewer finding on #458: healthAssessment keeps a status
      // word only when that value's observation time is inside 20 minutes.
      // Older, missing, or future times are not online and not Down.
      const reviewedAssessment="function healthAssessment(d){const h=health[d.id]||{},raw=String(h.overall_status||d.source_status||d.vigilant_status||'unknown').toLowerCase(),";
      const currentAssessment="function healthAssessment(d){const h=health[d.id]||{},freshWord=(status,at)=>{const word=String(status||'').toLowerCase();return word&&CameraHealthHistory.timestamp(at).state==='fresh'?word:'';},raw=freshWord(h.overall_status,h.checked_at)||freshWord(d.source_status,d.source_last_seen_at)||freshWord(d.vigilant_status,d.source_last_seen_at)||'unknown',";
      assert.equal(navigationPreserved.split(currentAssessment).length-1,1);
      assert.equal(navigationPreserved.split(reviewedAssessment).length-1,0);
      navigationPreserved=navigationPreserved.replace(currentAssessment,reviewedAssessment);
      const entry='function openSharedCameraHealth(){\n';
      const reviewedGuard='  // The parent chose diagnostics for this embedded board. Redirecting to the\n'
        +'  // main COS app would mount another board and repeat the workspace launch.\n'
        +'  if(window.self!==window.top)return false;\n';
      assert.equal(original.split(reviewedGuard).length-1,1);
      assert.equal(original.split(entry+reviewedGuard).length-1,1);
      navigationPreserved=navigationPreserved.replace(entry+reviewedGuard,entry);
    }
    if(name==='camera-health'||name==='camera-detail'){
      // Device login rule: the pages load the shared module and refuse a device URL when it is missing.
      // Behavior is covered by device-login-block.test.mjs. Reverse those bytes before the reviewed hash.
      const moduleTag='<script type="module" src="./device-login-block.js?v=20261203b"></script>\n';
      const historyNow='<script src="./camera-health-history.js?v=device-login-20261203b"></script>';
      const historyThen=name==='camera-health'
        ? '<script src="./camera-health-history.js?v=20261007-connection-contract"></script>'
        : '<script src="./camera-health-history.js?v=20261012-direct-diagnostic"></script>';
      const importLine=name==='camera-health'
        ? "try{await import('./device-login-block.js?v=20261203b')}catch(e){}"
        : "    try{await import('./device-login-block.js?v=20261203b')}catch(e){}\n";
      for (const piece of [moduleTag, historyNow, importLine]) assert.equal(navigationPreserved.split(piece).length-1,1,name+' login rule piece');
      navigationPreserved=navigationPreserved.replace(moduleTag,'').replace(historyNow,historyThen).replace(importLine,'');
    }
    if(name==='camera-health'){
      const currentQa="$('qaInterface').onclick=async()=>{const t=await diagnosticTarget();if(!t)return;const r=routers.find(x=>String(x.unit_key||'').toLowerCase()===String(t.unit).toLowerCase()),links=[];if(r&&(r.router_public_ip||r.unit_ip)){const ip=String(r.router_public_ip||r.unit_ip).replace('/32','');links.push({label:'InHand Router',url:'http://'+ip+':'+(r.web_port||8080)+'/'})}for(const d of t.ds.filter(x=>x.public_ip)){const ip=String(d.public_ip).replace('/32',''),blocked=typeof blocksDeviceLogin!=='function'||blocksDeviceLogin(d),ps=health[d.id]?.port_status||{},labels=d.port_labels||{},online=Object.entries(ps).filter(([,v])=>v?.online);const add=(label,port)=>{const n=Number(port),shown=ip+(port==null||n===80||n===443?'':':'+port);if(blocked)links.push({label:label+' · '+shown,url:''});else{const proto=(n===443||n===8443)?'https':'http';links.push({label,url:proto+'://'+shown+'/'})}};if(online.length){for(const [p] of online)add(d.device_name+' · '+(labels[p]||('Port '+p)),p)}else add(d.device_name+' · Public IP',null)}const seen=new Set(),unique=links.filter(item=>{const id=(item.url||'text:')+item.label;if(seen.has(id))return false;seen.add(id);return true});$('troubleResult').innerHTML=diagHeader(t.unit,'Device Interface')+(unique.length?'<div class=\"web-links\" style=\"margin-top:9px\">'+unique.map(item=>item.url?'<a class=\"web-link\" target=\"_blank\" rel=\"noopener noreferrer\" href=\"'+esc(item.url)+'\">'+esc(item.label)+' ↗</a>':'<span class=\"web-link\">'+esc(item.label)+'</span>').join('')+'</div><br><span class=\"small\">Choose the interface you want to open. Only interfaces mapped to this selected unit are shown. Avigilon, Sniper and Spotter 179 addresses stay as text.</span>':'<span class=\"yellow\">No public IP or responding web interface is mapped to this unit.</span>');};document.querySelector('.jump-events').onclick=openAllCameraIssues;";
      const reviewedQa="$('qaInterface').onclick=async()=>{const t=await diagnosticTarget();if(!t)return;const r=routers.find(x=>String(x.unit_key||'').toLowerCase()===String(t.unit).toLowerCase()),links=[];if(r&&(r.router_public_ip||r.unit_ip)){const ip=String(r.router_public_ip||r.unit_ip).replace('/32','');links.push(['InHand Router','http://'+ip+':'+(r.web_port||8080)+'/'])}for(const d of t.ds.filter(x=>x.public_ip)){const ip=String(d.public_ip).replace('/32',''),ps=health[d.id]?.port_status||{},labels=d.port_labels||{},online=Object.entries(ps).filter(([,v])=>v?.online);if(online.length){for(const [p] of online){const n=Number(p),proto=(n===443||n===8443)?'https':'http';links.push([d.device_name+' · '+(labels[p]||('Port '+p)),proto+'://'+ip+((n===80||n===443)?'':':'+p)+'/'])}}else links.push([d.device_name+' · Public IP','http://'+ip+'/'])}const unique=[...new Map(links.map(x=>[x[1],x])).values()];$('troubleResult').innerHTML=diagHeader(t.unit,'Device Interface')+(unique.length?'<div class=\"web-links\" style=\"margin-top:9px\">'+unique.map(([label,url])=>'<a class=\"web-link\" target=\"_blank\" rel=\"noopener noreferrer\" href=\"'+esc(url)+'\">'+esc(label)+' ↗</a>').join('')+'</div><br><span class=\"small\">Choose the interface you want to open. Only interfaces mapped to this selected unit are shown.</span>':'<span class=\"yellow\">No public IP or responding web interface is mapped to this unit.</span>');};document.querySelector('.jump-events').onclick=openAllCameraIssues;";
      assert.equal(navigationPreserved.split(currentQa).length-1,1,'camera-health fail-closed troubleshoot');
      navigationPreserved=navigationPreserved.replace(currentQa,reviewedQa);
    }
        const html=navigationPreserved.replace('<script type="module" src="./it-daily-camera-host.js?v=it-owner-controls-20261021"></script>\n','');
    if(['camera-health','camera-detail'].includes(name))assert.equal(original.split('it-daily-camera-host.js').length-1,1);
    assert.equal(html.split('cos-eye-branding.js?v=20261018-cos-centered').length-1,1);
    if(['camera-health','camera-detail'].includes(name))for(const helper of ['camera-placement-controls.js','camera-effective-placement.js'])assert.equal(html.split('src="./'+helper+'?v=20261015-placement-read-coalescing-v1"').length-1,1);
    const placementPreserved=html.replace('camera-placement-controls.js?v=20261015-placement-read-coalescing-v1"','camera-placement-controls.js?v=20261008-fleet-identity-placement"').replace('camera-effective-placement.js?v=20261015-placement-read-coalescing-v1"','camera-effective-placement.js?v=20261008"');
    const availabilityPreserved=name==='it-send-repair'?placementPreserved.replace(/async function dailyFeatureAvailable\(\)\{[\s\S]*?\n\}\n/,'').replace('async function load(){ if(!await dailyFeatureAvailable())return; ', 'async function load(){ ').replace('async function send(id,no){if(!await dailyFeatureAvailable())return;', 'async function send(id,no){'):placementPreserved;
    const preserved=availabilityPreserved.replace('<link rel="stylesheet" href="./cos-eye-branding.css?v=20261018-cos-centered">\n<script defer src="./cos-eye-branding.js?v=20261018-cos-centered"></script>\n','').replace('camera-health-overview.js?v=20261006b"','camera-health-overview.js?v=20261006"');
    const scripts=[...preserved.matchAll(/<script\b[^>]*>[\s\S]*?<\/script>/gi)].map(match=>match[0]).join('\n');
    assert.equal(createHash('sha256').update(scripts).digest('hex'),hash);
    const originalMarkup=preserved.replace(/(techcheck-eye-(?:favicon-32|apple-180)\.png\?v=)20261018-cos-centered/g,'$120261014').replace(/<meta name="(?:theme-color|color-scheme)"[^>]+>/g,'')
      .replace(/<link rel="stylesheet" href="\.\/company-tools-theme\.css\?v=company-dark-20261006c">\n?/g,'').trim();
    assert.equal(createHash('sha256').update(originalMarkup).digest('hex'),markupHashes[name]);
    assert.equal((html.match(/href="\.\/company-tools-theme\.css\?v=company-dark-20261006c"/g)||[]).length,1);
    assert.ok(html.lastIndexOf('company-tools-theme.css')>html.lastIndexOf('</style>'));
    assert.match(html,/<meta name="theme-color" content="#0B111C">/);
  });
}
test('company tools palette uses local Open Sans and leaves display state to legacy code',()=>{
  for (const color of ['#0B111C','#111B2A','#172337','#E6EDF7','#A3B3CA','#2C3B51','#C8102E','#FF8A93','#203456','#15352D','#83D6AD','#3B2D18','#EDC27B','#3E202B','#F4A2AC']) assert.ok(theme.includes(color));
  for(const weight of ['regular','semibold','bold']) {
    assert.ok(readFileSync(new URL(`../../resources/fonts/open-sans-${weight}.woff`,import.meta.url)).length>10000);
    assert.ok(theme.includes(`./resources/fonts/open-sans-${weight}.woff`));
  }
  assert.doesNotMatch(theme,/(?:^|[;{])\s*(?:display|visibility|pointer-events)\s*:/m);
  assert.doesNotMatch(theme,/@import|https?:/);
});
