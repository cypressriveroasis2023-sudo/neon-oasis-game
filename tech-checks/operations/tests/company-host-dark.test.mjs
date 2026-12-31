import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const html=readFileSync(new URL('../../index.html',import.meta.url),'utf8');
const css=readFileSync(new URL('../../company-host-theme.css',import.meta.url),'utf8');
test('dark host preserves script bodies and URLs except reviewed extensions and integration cache versions',()=>{
  assert.equal(html.split('service-basics-host.js?v=sniper-2-4-20261228').length-1,1);
  assert.equal(html.split('service-basics-host.css?v=20261016e').length-1,1);
  assert.equal(html.split('app.js?v=hino-truck-20261211').length-1,1);
  const ownerHostTag='<script type="module" src="./owner-transfer-host.js?v=owner-alerts-gold-20261231"></script>';
  assert.equal(html.split(ownerHostTag).length-1,1);
  // Reviewed extension: the Watchful setup check (James's install checklist spec, PR #603).
  const watchfulTag='    <script type="module" src="./watchful-setup/host.js?v=ws-gold-20261231"></script>\n';
  assert.equal(html.split(watchfulTag).length-1,1);
  // Reviewed extension: the "What are you doing?" start screen for IT and Service.
  const startHereTag='    <script type="module" src="./start-here/host.js?v=snipers-20261231"></script>\n';
  assert.equal(html.split(startHereTag).length-1,1);
  // Reviewed extension: the COS robot opening intro (James, 17 Dec 2026).
  const introTag='      <script src="./cos-intro/intro.js?v=robot-intro-fast-20261231"></script>\n';
  assert.equal(html.split(introTag).length-1,1);
  // Reviewed extension: keeps the page black until the intro is up, so the older splash never flashes first (James, 29 Dec 2026).
  // Reviewed extension: the page is black from the very first paint, before any script or stylesheet (James, 30 Dec 2026: white flash on his phone).
  const blackTag='    <style id="cos-black-first">html{background:#000}</style>\n';
  assert.equal(html.split(blackTag).length-1,1);
  assert.ok(html.indexOf(blackTag)<html.indexOf('<script'));
  const earlyTag='    <script src="./cos-intro/early.js?v=fast-20261230"></script>\n';
  assert.equal(html.split(earlyTag).length-1,1);
  assert.ok(html.indexOf(earlyTag)<html.indexOf('rel="stylesheet"'));
  // Reviewed extension: COS load probe (James, 18 Dec 2026): notes this page's busy spells for More > Load timing. It asks for nothing.
  const fastTag='    <script async src="./cos-load-probe.js?v=20261218"></script>\n';
  assert.equal(html.split(fastTag).length-1,1);
  assert.ok(html.indexOf(fastTag)<html.indexOf('rel="stylesheet"'));
  // Reviewed extension: View as IT / Service (James, 23 Dec 2026). It acts only in a same-site frame opened with ?viewas=.
  const viewAsTag='      <script src="./view-as/session.js?v=view-as-20261223"></script>\n';
  assert.equal(html.split(viewAsTag).length-1,1);
  assert.ok(html.indexOf('supabase-js@2')<html.indexOf(viewAsTag)&&html.indexOf(viewAsTag)<html.indexOf('./app.js?v='));
  // Reviewed isolated Owner practice extension: exactly one stylesheet and module, after the normal Owner transfer host.
  // The unchanged historical baseline still rejects any alteration to existing scripts.
  const ownerPracticeTag='    <script type="module" src="./owner-practice-host.js?v=owner-practice-20261227"></script>\n';
  const ownerPracticeStyle='    <link rel="stylesheet" href="./owner-practice-host.css?v=owner-practice-20261227">\n';
  assert.equal(html.split(ownerPracticeTag).length-1,1);
  assert.equal(html.split(ownerPracticeStyle).length-1,1);
  assert.ok(html.indexOf(ownerHostTag)<html.indexOf(ownerPracticeStyle)&&html.indexOf(ownerPracticeStyle)<html.indexOf(ownerPracticeTag));
  const originalHost=html.replace(ownerPracticeTag,'').replace(ownerPracticeStyle,'').replace(fastTag,'').replace(viewAsTag,'').replace(introTag,'').replace(earlyTag,'').replace(blackTag,'').replace(watchfulTag,'').replace(startHereTag,'').replace(ownerHostTag,'').replace('<script type="module" src="./service-basics-host.js?v=sniper-2-4-20261228"></script>','').replace('  <link rel="stylesheet" href="./service-basics-host.css?v=20261016e">\n','');
  assert.equal(html.split('production-assignments-host.js?v=operations-assigned-prep-20261006').length-1,1);
  assert.equal(html.split('cos-eye-branding.js?v=20261018-cos-centered').length-1,1);
  assert.equal(html.split('verified-it-fleet-host.js?v=sd-report-links-20261221').length-1,1);
  assert.equal(html.split('it-ticket-instructions-host.js?v=service-ticket-instructions-20261010').length-1,1);
  // Exact reviewed cache version; the PR267 diagnostics and session repairs remain intact.
  // Router bookmarks load through the same signed-in host on desktop and phone.
  const dailyHostTags=['shelf-it-20261229']
    .map(version=>`<script type="module" src="./it-daily-host.js?v=${version}"></script>`)
    .filter(tag=>html.includes(tag));
  assert.equal(dailyHostTags.length,1);
  assert.equal(html.split(dailyHostTags[0]).length-1,1);
  assert.equal(html.split('operations-host.js?v=shelf-wait-20261229').length-1,1);
  // Reviewed, isolated Ask Vision launcher. Reverse exactly its single module tag; the historical script hash stays pinned.
  const askVisionTag='<script type="module" src="./ask-vision-launcher.js?v=live-token-20261224"></script>';
  assert.equal(html.split(askVisionTag).length-1,1);
  assert.equal(html.split('ask-vision-launcher.css?v=over-cos-20261218').length-1,1);
  const scripts=[...originalHost.replace(askVisionTag,'').replace(dailyHostTags[0],'').replace('<script type="module" src="./it-ticket-instructions-host.js?v=service-ticket-instructions-20261010"></script>','').replace('<script type="module" src="./verified-it-fleet-host.js?v=sd-report-links-20261221"></script>','').replace('production-assignments-host.js?v=operations-assigned-prep-20261006','production-assignments-host.js?v=operations-v100-phase2-20261004').replace('<script src="./cos-launch-hold.js?v=20261211"></script>\n','').replace('<link rel="stylesheet" href="./cos-eye-branding.css?v=20261018-cos-centered">\n<script defer src="./cos-eye-branding.js?v=20261018-cos-centered"></script>\n','').matchAll(/<script\b[^>]*>[\s\S]*?<\/script>/gi)].map(match=>match[0]);
  assert.equal(scripts.length,8);
  // Baseline main 9af5916e: includes full inline bodies and external module URLs.
  const baselineScripts=scripts.join('\n').replace('app.js?v=hino-truck-20261211','app.js?v=owner-single-paint-20260929d').replace('operations-host.js?v=shelf-wait-20261229','operations-host.js?v=operations-v100-phase2-20261004');
  assert.equal(createHash('sha256').update(baselineScripts).digest('hex'),'3794b35dcb29cf38aeacc107c543259c5b53ccde8e454e4b3aa294463319682d');
});
test('dark host selects dark browser chrome before blocking styles and preserves state ownership',()=>{
  assert.match(html,/<meta name="color-scheme" content="dark"/);
  assert.equal((html.match(/name="theme-color" content="#0B111C"/g)||[]).length,2);
  assert.ok(html.indexOf('name="color-scheme"')<html.indexOf('rel="stylesheet"'));
  assert.match(html,/company-host-theme\.css\?v=company-dark-20261006c/);
  assert.match(css,/color-scheme:dark/);
  assert.doesNotMatch(css,/(?:^|[;{])\s*(?:display|visibility|pointer-events)\s*:/m);
  assert.doesNotMatch(css,/filter\s*:\s*invert|@import|https?:/);
  for(const color of ['#0B111C','#111B2A','#172337','#E6EDF7','#A3B3CA','#2C3B51','#C8102E','#FF8A93','#15352D','#83D6AD','#3B2D18','#EDC27B','#3E202B','#F4A2AC','#617895'])assert.ok(css.includes(color),color);
});

