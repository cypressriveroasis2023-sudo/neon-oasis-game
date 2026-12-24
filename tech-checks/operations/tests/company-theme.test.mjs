import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {workspaces,workspaceGroups,hiddenWorkspaces,retiredBusinessWorkspaces,readWorkspaceRoute,workspaceHash} from '../src/workspaceNavigation.ts';
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
test('every company route is shown or retired to Today',()=>{
  assert.deepEqual(workspaceGroups.map(g=>g.label),['Overview','Cameras & handoff','Equipment','Team']);
  const destinations=workspaceGroups.flatMap(g=>g.items);
  assert.equal(new Set(destinations).size,destinations.length);
  assert.deepEqual([...destinations,...hiddenWorkspaces,...retiredBusinessWorkspaces].sort(),[...workspaces].sort());
  for(const workspace of destinations) assert.equal(readWorkspaceRoute(workspaceHash({workspace,jobId:'',detail:false})).workspace,workspace);
  for(const workspace of retiredBusinessWorkspaces) assert.equal(readWorkspaceRoute(workspaceHash({workspace,jobId:'job',detail:true})).workspace,'Today');
});
test('native app uses exact approved dark palette and self-hosted Open Sans',()=>{
  const css=read('../src/companyTheme.css');
  for(const color of ['#172337','#0B111C','#C8102E','#E6EDF7','#A3B3CA','#2C3B51','#203456','#15352D','#83D6AD','#3B2D18','#EDC27B']) assert.ok(css.includes(color),color);
  assert.match(css,/grid-template-columns:184px minmax\(0,1fr\)/);
  assert.match(css,/height:76px/);
  for(const weight of ['regular','semibold','bold']) assert.ok(existsSync(new URL('../../resources/fonts/open-sans-'+weight+'.woff',import.meta.url)));
  const main=read('../src/main.tsx');
  assert.ok(!main.includes("import '../../vision-platform.css'"));
  assert.match(main,/dataset.theme = 'dark'/);
  const app=read('../src/App.tsx');
  assert.ok(!app.includes('setTheme'));
  assert.match(app,/localStorage.setItem\('cos-operations-pages-theme','dark'\)/);
});
test('dark host overlay is loaded last and does not import workflow code',()=>{
  const html=read('../../index.html');
  assert.ok(html.indexOf('company-host-theme.css')>html.indexOf('vision-platform.css'));
  const css=read('../../company-host-theme.css');
  assert.ok(css.includes('#view-it')&&css.includes('#view-svc'));
  assert.ok(!css.includes('@import'));
  assert.ok(!css.includes('display:none'));
});


test('Fleet uses the existing COS type and surface tokens without its own branded shell',()=>{
 const css=read('../src/fleetDashboard.css');
 for(const token of ['--cos-vision-bg','--cos-vision-panel','--cos-border','--cos-text','--cos-muted','--cos-selected','--cos-blue'])assert.ok(css.includes('var('+token+')'),token);
 assert.match(css,/\.cos-fleet-dashboard\{[^}]*font:inherit/);
 assert.doesNotMatch(css,/font:14px\/1.5 Arial|#ff354e|#d71935|\.cos-fleet-brand/);
 assert.match(css,/\.cos-fleet-unit-health-grid\{/);
 assert.match(css,/\.cos-fleet-power-metrics\{/);
});


test('unlinked source equipment uses COS surfaces and wraps its record identities at every size',()=>{
 const css=read('../src/fleetDashboard.css');
 assert.match(css,/\.cos-fleet-source-record\{[^}]*background:var\(--cos-vision-panel\)[^}]*overflow-wrap:anywhere/);
 assert.match(css,/\.cos-fleet-source-record li\{[^}]*overflow-wrap:anywhere/);
 assert.match(css,/\.cos-fleet-source-group-grid\{display:grid;grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
 assert.match(css,/@media\(max-width:750px\)\{\.cos-fleet-source-group-grid\{grid-template-columns:1fr/);
});

// The approved blue chrome keeps white action labels readable even at the
// brightest gradient stop or when an opaque fallback is painted.
test('blue action surfaces retain 4.5:1 contrast and consistent shadow-root tokens',()=>{
 const ts=read('../src/cosTheme.ts'),css=read('../src/cosThemeApp.css');
 const value=(source,name)=>source.match(new RegExp(`--${name}:([^;\n'"]+)`))?.[1];
 const luminance=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
 const fill=value(ts,'cos-action-fill'),gradient=value(ts,'cos-gold-button'),ink=value(ts,'cos-gold-button-ink');
 assert.equal(ink,'#ffffff');
 for(const name of ['cos-action-fill','cos-gold-button','cos-gold-button-ink'])assert.equal(value(css,name),value(ts,name));
 const stops=gradient.match(/#[0-9a-f]{6}/gi);assert.equal(stops.length,3);
 for(const color of [fill,...stops])assert.ok((luminance(ink)+.05)/(luminance(color)+.05)>=4.5,color);
 assert.doesNotMatch(css,/background:var\(--cos-gold-button\) var\(--cos-lux\)/);
 assert.doesNotMatch(read('../src/cosThemeFleet.css'),/background:var\(--cos-gold-button\) var\(--cos-lux\)/);
 const holiday=read('../src/holidayCalendar.css');
 const holidayActions=[...holiday.matchAll(/\.hcal-gold\{background:var\(--cos-gold-button,([^;]+?)\)!important;background-color:var\(--cos-action-fill,(#[0-9a-f]{6})\)!important/g)];
 assert.equal(holidayActions.length,2);
 for(const [,fallback,opaque] of holidayActions){assert.equal(fallback,gradient);assert.equal(opaque,fill);}

});

// Keep the boundary of a search/input visible against the dark field surface.
test('shared form fields have a 3:1 visible boundary on COS dark surfaces',()=>{
 const css=read('../src/cosThemeApp.css');
 const border=css.match(/:is\(input,select,textarea\):not\(\[type=checkbox\]\)[^{}]*\{border-color:(#[0-9a-f]{6})!important;border-radius:12px\}/i)?.[1];
 assert.ok(border);
 const lum=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
 for(const surface of ['#0b111c','#0a1b33','#12284a'])assert.ok((lum(border)+.05)/(lum(surface)+.05)>=3,surface);
});
