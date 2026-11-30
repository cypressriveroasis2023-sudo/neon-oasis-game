import {test, expect} from '@playwright/test';
import {mkdirSync, writeFileSync} from 'node:fs';
import {start} from './watchful-setup-e2e/server.mjs';

// r5 Signal Jobs on a phone, against the real rules (v1 + r5 change files) in an in-memory database.
// S3 the tech's job screen, S5 the office review, S6 the job PDF, S7 the Daily Signal Check, S8 imports.
// Fixture data only. WS_SHOTS=dir saves the screenshots; the PDFs go next to them.
let server;
const shots = process.env.WS_SHOTS || '';
if (shots) mkdirSync(shots, {recursive: true});
const snap = async (page, name) => { if (shots) await page.screenshot({path: `${shots}/${name}.png`, fullPage: false}); };
const photo = {name: 'photo.png', mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAQElEQVR42u3OMQ0AAAgDIN8/9K3hHFkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMBnA5BAAAG5d4mMAAAAAElFTkSuQmCC', 'base64')};
const NEVER = /\b(offline|down)\b/i;

async function covered(dlg, label) {
  const box = dlg.locator('.ws-cover', {hasText: label}).first();
  await box.locator('.ws-cover-tick input').check();
  await box.locator('input[type=file]').setInputFiles(photo);
}
async function pdfText(buffer) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({data: new Uint8Array(buffer), useSystemFonts: true}).promise;
  let text = '';
  for (let i = 1; i <= doc.numPages; i++) text += (await (await doc.getPage(i)).getTextContent()).items.map(x => x.str).join(' ') + '\n';
  return text;
}

test.beforeAll(async () => { server = await start(); });
test.afterAll(async () => { await server?.close(); });

test('S3 → S5 → S6: a tech runs an Install Signal Job, the office checks every proof and signs off, the job PDF', async ({page, context}) => {
  test.setTimeout(300000);
  await page.goto(server.url + '/?as=josh');
  await page.getByRole('button', {name: /Watchful setup check/}).click();
  const dlg = page.locator('dialog.ws-dialog');
  await dlg.getByRole('button', {name: /Start a Signal Job/}).click();
  await dlg.getByLabel('Unit number').fill('236');
  await dlg.getByRole('button', {name: /Spotter 236HD/}).click();
  await dlg.getByRole('button', {name: /Spotter \(NVR trailer\).*COS says/}).click();
  await dlg.getByLabel('Site name').fill('District West Phase 3');
  await dlg.getByRole('button', {name: 'Next'}).click();
  await expect(dlg.getByRole('heading', {name: /Why are you touching/})).toBeVisible();
  await snap(page, 'S2-trigger');
  await dlg.getByRole('button', {name: /^Install/}).click();
  await dlg.getByLabel('mHelp ticket number').fill('48213');
  await dlg.getByRole('button', {name: 'Start the job'}).click();
  await dlg.getByRole('button', {name: /Yes, the label says ALI-NR040F-1/}).click();
  for (let i = 0; i < 4; i++) { await dlg.getByRole('button', {name: 'Pick the model'}).first().click(); await dlg.getByRole('button', {name: 'ALI-FB21-A'}).click(); }
  await dlg.getByRole('button', {name: /Next: check the list/}).click();
  await dlg.getByRole('button', {name: /Yes, build the checklist/}).click();
  await expect(dlg.getByText('Install · mHelp ticket 48213')).toBeVisible();
  await snap(page, 'S3-job-overview');

  const walkTitle = dlg.getByRole('heading', {name: 'Walk test', exact: true});
  let shotStep = false, shotRec = false;
  for (let guard = 0; guard < 260 && !(await walkTitle.isVisible()); guard++) {
    const next = dlg.getByRole('button', {name: /Do the next step|Step 7: check recording/});
    const done = dlg.getByRole('button', {name: /✓ Done — it is set like this/});
    const take = dlg.locator('.ws-cover', {hasText: 'Take the photo'});
    const rec = dlg.locator('.ws-cover', {hasText: 'Pass: screenshot the playback'});
    const option = dlg.locator('button.ws-pick').first();
    if (await rec.isVisible()) { if (!shotRec) { await snap(page, 'S3-step7-recording'); shotRec = true; } await covered(dlg, 'Pass: screenshot the playback'); }
    else if (await take.isVisible()) { if (!shotStep) { await snap(page, 'S3-step-with-proof'); shotStep = true; } await covered(dlg, 'Take the photo'); }
    else if (await done.isVisible()) await done.click();
    else if (await option.isVisible()) await option.click();
    else if (await next.isVisible()) await next.click();
    else if (await dlg.getByRole('button', {name: /Walk test the cameras/}).isVisible()) await dlg.getByRole('button', {name: /Walk test the cameras/}).click();
    await expect(dlg.locator('.ws-status')).not.toHaveText(/Saving|Uploading|Loading/, {timeout: 15000});
  }
  await expect(walkTitle).toBeVisible();
  await covered(dlg, 'Screenshot: Test mode is ON');
  await expect(dlg.getByText(/Test mode on —/)).toBeVisible();
  for (let ch = 1; ch <= 4; ch++) {
    await dlg.getByRole('button', {name: `Test Spotter 236HD ch${ch}`}).click();
    if (ch === 1) {
      await dlg.getByRole('button', {name: /Start the 5-minute timer/}).click();
      await expect(dlg.locator('.ws-timer')).toContainText('left');
      await snap(page, 'S4-walk-timer');
    }
    await dlg.getByRole('button', {name: /Watchful got the event/}).click();
    await dlg.getByLabel('Alert ID').fill('A-54899' + (10 + ch));
    if (ch === 1) {
      // no step-9 tick: refused before anything is sent
      await covered(dlg, 'Screenshot the alert and save');
      await expect(dlg.locator('.ws-status')).toHaveText(/Tick step 9 first/);
    }
    await dlg.locator('.ws-step9 input').check();
    if (ch === 1) await snap(page, 'S3-walk-alert');
    await covered(dlg, 'Screenshot the alert and save');
    await expect(dlg.getByText(`✓ Spotter 236HD ch${ch} passed.`)).toBeVisible();
  }
  await covered(dlg, 'Screenshot: Test mode is OFF');
  await expect(dlg.getByText(/Every step is done/)).toBeVisible();
  await dlg.getByRole('button', {name: 'Send to the office'}).click();
  await expect(dlg.getByText(/Sent to the office/)).toBeVisible();
  await expect(dlg).not.toContainText(NEVER);

  // S5: IT checks every proof for a visible token / password / IP, then the count, then signs off
  await page.goto(server.url + '/?as=teddy');
  await expect(page.getByRole('button', {name: /Watchful setup check — 1 to sign off/})).toBeVisible({timeout: 15000});
  await page.getByRole('button', {name: /Watchful setup check/}).click();
  await dlg.getByRole('button', {name: 'Check it'}).click();
  await expect(dlg.getByText(/Check every photo: 0 of \d+ checked/)).toBeVisible();
  await expect(dlg.getByText(/alert A-5489911 at/)).toBeVisible();
  await snap(page, 'S5-office-review');
  await dlg.getByLabel('Cameras sending events').fill('4');
  await dlg.getByLabel('Cameras in Watchful').fill('4');
  await covered(dlg, 'Screenshot of that card');
  await dlg.getByRole('button', {name: /Sign off/}).click();
  await expect(dlg.locator('.ws-status')).toHaveText(/Check every photo first/);
  await dlg.getByRole('button', {name: /I opened all \d+: none shows a token/}).click();
  await expect(dlg.getByText(/Check every photo: (\d+) of \1 checked/)).toBeVisible();
  await dlg.locator('.ws-proof').first().scrollIntoViewIfNeeded();
  await snap(page, 'S5-office-all-checked');
  await dlg.getByLabel('Cameras sending events').fill('4');
  await dlg.getByLabel('Cameras in Watchful').fill('4');
  await covered(dlg, 'Screenshot of that card');
  await dlg.getByRole('button', {name: /Sign off/}).click();
  await expect(dlg.getByText(/is signed off and live/)).toBeVisible();

  // S6: the job PDF
  await page.goto(server.url + '/?as=teddy');
  await page.getByRole('button', {name: /Watchful setup check/}).click();
  await dlg.getByRole('button', {name: /All Signal Jobs/}).click();
  await dlg.getByRole('button', {name: /Live \/ closed/}).click();
  await dlg.getByRole('button', {name: 'Open Spotter 236HD'}).click();
  await dlg.getByRole('button', {name: /Job PDF/}).click();
  await expect(dlg.locator('.ws-report')).toContainText('A-5489914');
  const [popup] = await Promise.all([context.waitForEvent('page'), dlg.getByRole('button', {name: /Open the printable page/}).click()]);
  await popup.waitForLoadState();
  await expect(popup.locator('.rp')).toContainText('Signal Job — Spotter 236HD');
  const pdf = await popup.pdf({format: 'Letter', printBackground: true});
  if (shots) { writeFileSync(`${shots}/S6-job.pdf`, pdf); await popup.screenshot({path: `${shots}/S6-job-pdf.png`, fullPage: false}); }
  const text = await pdfText(pdf);
  // the PDF's embedded font maps "-" to a private-use code point; read it back as a dash
  // PDF text comes back with ligatures and odd spacing ("O ffi ce"): compare it without spaces, ligatures unfolded
  const flat = text.normalize('NFKC').replace(/[\uE000-\uF8FF]/g, '-').replace(/\s+/g, '');
  for (let ch = 1; ch <= 4; ch++) expect(flat).toContain('A-54899' + (10 + ch));
  expect(flat).toContain('Tech:JoshRivera'); expect(flat).toContain('Office:Teddy');
  expect(text).not.toMatch(NEVER);
  await popup.close();
});

test('S8 → S7: imports drop identifiers on the phone; the Daily Signal Check, units first; nothing reads Offline or Down', async ({page}) => {
  test.setTimeout(180000);
  // legacy field units already watched in COS (fixtures), plus the unit signed off in the first test
  await server.db.exec(`
    insert into app_private.ws_unit_cameras(unit_key, unit_label, site_name, position, camera_name, monitored) values
      ('SOLARSPOTTER 029','SolarSpotter 029','Fixture Plaza',1,'SolarSpotter 029 Cam 1',true), ('SOLARSPOTTER 029','SolarSpotter 029','Fixture Plaza',2,'SolarSpotter 029 Cam 2',true),
      ('HELIOS 005','Helios 005','Fixture Yard',1,'Helios 005 - Cam 001',true), ('HELIOS 005','Helios 005','Fixture Yard',2,'Helios 005 - Cam 002',true),
      ('RANGER 008','Ranger 008','Fixture Lot',1,'Ranger 008 Cam 1',true), ('SPOTTER 183','Spotter 183','Fixture Depot',1,'Spotter 183 Cam 1',true),
      ('SPOTTER 198','Spotter 198','Fixture Shop',1,'Spotter 198 Cam 1',true), ('SPOTTER 264','Spotter 264','Fixture Row',1,'Spotter 264 Cam 1',true);`);
  await page.goto(server.url + '/?as=teddy');
  await page.getByRole('button', {name: /Watchful setup check/}).click();
  const dlg = page.locator('dialog.ws-dialog');
  await dlg.getByRole('button', {name: /Imports: InHand, mHelp, Watchful/}).click();
  const now = Date.now(), iso = d => new Date(now - d * 864e5).toISOString();
  const send = async (tab, name, csv) => {
    await dlg.getByRole('button', {name: tab, exact: true}).click();
    await dlg.getByLabel('CSV file').setInputFiles({name, mimeType: 'text/csv', buffer: Buffer.from(csv)});
    await dlg.getByRole('button', {name: 'Import', exact: true}).click();
    await expect(dlg.locator('.ws-status')).toContainText(/Imported: /);
  };
  await send('mHelp placement', 'mhelp.csv', ['unit_name,placement,customer', 'Spotter 236HD,field,Fixture Co', 'SolarSpotter 029,field,Fixture Co', 'Helios 005,field,Fixture Co',
    'Ranger 008,field,Fixture Co', 'Spotter 183,field,Fixture Co', 'Spotter 198,shop,', 'Spotter 264,field,Fixture Co'].join('\n'));
  const serial = 'RF' + '1234567890123';
  await dlg.getByRole('button', {name: 'InHand router status', exact: true}).click();
  await dlg.getByLabel('CSV file').setInputFiles({name: 'inhand.csv', mimeType: 'text/csv', buffer: Buffer.from(['router_name,unit_name,connection_state,serial,iccid,wan ip,mac',
    `Router 236,Spotter 236HD,connected,${serial},8901260123456789012,203.0.113.7,AA:BB:CC:DD:EE:FF`, 'Router 029,SolarSpotter 029,connected,,,,',
    'Router 005,Helios 005,connected,,,,', 'Router 008,Ranger 008,not_connected,,,,', `${serial},Spotter 183,connected,,,,`, 'Router 198,Spotter 198,not_connected,,,,', 'Router 264,Spotter 264,connected,,,,'].join('\n'))});
  await dlg.getByRole('button', {name: 'Import', exact: true}).click();
  await expect(dlg.locator('.ws-status')).toContainText('Imported: 7 rows');
  await expect(dlg.locator('.ws-status')).toContainText('Dropped before sending: iccid, mac, serial, wan ip');
  await snap(page, 'S8-imports');
  await send('Watchful last events', 'watchful.csv', ['site,unit,camera,last event,health,ip',
    `District West Phase 3,Spotter 236HD,Spotter 236HD ch1,${iso(9)},ok,10.20.30.40`, `District West Phase 3,Spotter 236HD,Spotter 236HD ch2,${iso(1)},ok,`,
    `District West Phase 3,Spotter 236HD,Spotter 236HD ch3,${iso(1)},ok,`, `District West Phase 3,Spotter 236HD,Spotter 236HD ch4,${iso(6.6)},ok,`,
    `Fixture Plaza,SolarSpotter 029,SolarSpotter 029 Cam 1,${iso(2)},failing,`, `Fixture Plaza,SolarSpotter 029,SolarSpotter 029 Cam 2,${iso(6.6)},ok,`,
    `Fixture Yard,Helios 005,Helios 005 - Cam 001,${iso(0.5)},ok,`, `Fixture Lot,Ranger 008,Ranger 008 Cam 1,${iso(12)},ok,`,
    `Fixture Depot,Spotter 183,Spotter 183 Cam 1,${iso(1)},ok,`, `Fixture Row,Spotter 264,Spotter 264 Cam 1,${iso(9)},ok,`].join('\n'));
  // nothing identifying reached the database
  const leaked = (await server.db.query(`select count(*)::int n from (select row_to_json(t)::text j from app_private.ws_inhand_rows t union all
    select row_to_json(t)::text from app_private.ws_signal_imports t union all select row_to_json(t)::text from app_private.ws_camera_last_events t) x
    where j ~ '(RF1234567890123|8901260123456789012|203\\.0\\.113\\.7|AA:BB:CC|10\\.20\\.30\\.40)'`)).rows[0].n;
  expect(leaked).toBe(0);

  await page.goto(server.url + '/?as=teddy');
  await page.getByRole('button', {name: /Watchful setup check/}).click();
  await dlg.getByRole('button', {name: /Daily Signal Check/}).click();
  await dlg.getByRole('button', {name: /Run the check now/}).click();
  await expect(dlg.locator('.ws-summary')).toContainText(/^Field units: \d+ OK \/ \d+ router not reporting \/ \d+ not reaching Watchful \/ \d+ FYI \/ \d+ unknown\. Excluded: \d+\./);
  await expect(dlg.getByRole('heading', {name: /^B\. Router reporting, not reaching Watchful — 1 unit \/ 1 camera/})).toBeVisible();
  await expect(dlg.getByRole('heading', {name: /^X\. Excluded .* — 1 unit/})).toBeVisible();
  await expect(dlg.getByRole('heading', {name: /^A\. Router not reporting in InHand — 1 unit/})).toBeVisible();
  await expect(dlg.getByRole('heading', {name: /^C\. Events OK, Watchful can't check it — 1 unit/})).toBeVisible();
  await expect(dlg.getByText(/Going quiet soon/)).toBeVisible();
  await dlg.locator('.ws-summary').scrollIntoViewIfNeeded();
  await snap(page, 'S7-daily-check-summary');
  await dlg.locator('.ws-b-b details summary').first().scrollIntoViewIfNeeded();
  await snap(page, 'S7-daily-check');
  const unit = dlg.locator('.ws-b-b details').first();
  await expect(unit.locator('.ws-camrow').first()).toContainText(/from Watchful/);
  // Spotter 236HD's step-8 walk-test alerts are newer than Watchful's ch1 event: they count, and say so
  await expect(dlg.locator('.ws-b-e')).toContainText('from Walk test');
  await unit.scrollIntoViewIfNeeded();
  await snap(page, 'S7-daily-check-unit');
  await dlg.locator('.ws-b-d').scrollIntoViewIfNeeded();
  await snap(page, 'S7-daily-check-unknown');
  await expect(dlg).not.toContainText(NEVER);
  await unit.getByRole('button', {name: /I'm on Spotter 264/}).click();
  await dlg.getByLabel(/For example/).fill('Teddy heading out Monday');
  await dlg.getByRole('button', {name: 'Save'}).click();
  await expect(dlg.getByText(/Teddy heading out Monday/).first()).toBeVisible();
});

test('S10 settings show every ASSUMPTION / CONFIRM badge; S9 packet has no send button', async ({page}) => {
  await page.goto(server.url + '/?as=james');
  await page.getByRole('button', {name: /Watchful setup check/}).click();
  const dlg = page.locator('dialog.ws-dialog');
  await dlg.getByRole('button', {name: /Settings and things to confirm/}).click();
  await expect(dlg.locator('.ws-badge-amber')).toHaveCount(11);
  await snap(page, 'S10-settings');
  await page.goto(server.url + '/?as=teddy');
  await page.getByRole('button', {name: /Watchful setup check/}).click();
  await dlg.getByRole('button', {name: /Missed-alarm packets/}).click();
  await dlg.getByRole('button', {name: /New packet/}).click();
  await dlg.getByLabel('Unit', {exact: true}).fill('SPOTTER 236');
  await dlg.getByLabel('Camera', {exact: true}).fill('Spotter 236HD ch1');
  await dlg.getByRole('button', {name: 'Create'}).click();
  await expect(dlg.getByText(/SMTP username: Held by James/)).toBeVisible();
  await expect(dlg.getByText(/alert IDs A-5489911/)).toBeVisible();
  await expect(dlg.getByRole('button', {name: /send|email/i})).toHaveCount(0);
  await snap(page, 'S9-packet');
});

test('Owner: no button floats over the Board; More > Watchful setup check opens it by message', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto(server.url + '/?as=james');
  await expect(page.locator('#ownerRouteView button.ws-launch')).toBeVisible();
  expect(await page.evaluate(() => [...document.querySelectorAll('.ws-launch')].some(b => getComputedStyle(b).position === 'fixed'))).toBe(false);
  // What the COS app's More menu sends from its frame (same origin as this page).
  await page.evaluate(() => window.postMessage({type: 'COS_WATCHFUL_OPEN'}, location.origin));
  const dlg = page.locator('dialog.ws-dialog');
  await expect(dlg.getByRole('button', {name: 'Settings and things to confirm'})).toBeVisible();
});
test('a message of another type, or one only meant for another page, does not open it', async ({page}) => {
  await page.goto(server.url + '/?as=james');
  await expect(page.locator('#ownerRouteView button.ws-launch')).toBeVisible();
  await page.evaluate(() => window.postMessage({type: 'COS_OPERATIONS_NAVIGATE', route: 'watchful'}, location.origin));
  await page.waitForTimeout(400);
  await expect(page.locator('dialog.ws-dialog')).toHaveCount(0);
});

test('Owner: More in the COS app frame opens it, the page answers, and nothing reloads', async ({page}) => {
  // A stand-in for the COS app frame (same origin) running the same request as src/watchfulSetupDoor.ts.
  await page.route('**/fake-cos-app.html', r => r.fulfill({contentType: 'text/html', body: `<button id=b>Watchful setup check</button><script>
    window.answered = false; addEventListener('message', e => { if (e.data?.type === 'COS_WATCHFUL_OPENED') window.answered = true; });
    b.onclick = () => parent.postMessage({type: 'COS_WATCHFUL_OPEN'}, location.origin);</script>`}));
  await page.goto(server.url + '/?as=james');
  await page.evaluate(() => { const f = document.createElement('iframe'); f.id = 'cosApp'; f.src = '/fake-cos-app.html';
    f.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:5'; document.body.append(f); });
  await page.frameLocator('#cosApp').locator('#b').click();
  await expect(page.locator('dialog.ws-dialog').getByRole('button', {name: 'Settings and things to confirm'})).toBeVisible();
  await expect.poll(() => page.frame({url: /fake-cos-app/}).evaluate(() => window.answered)).toBe(true);
});
test('Owner: the Tech Check page opened with ?watchful=1 opens it and clears the address', async ({page}) => {
  await page.goto(server.url + '/?as=james&watchful=1');
  await expect(page.locator('dialog.ws-dialog').getByRole('button', {name: 'Settings and things to confirm'})).toBeVisible();
  expect(new URL(page.url()).searchParams.get('watchful')).toBeNull();
});
test('IT phone: the button sits under the two IT view buttons, in the COS look', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto(server.url + '/?as=teddy');
  await page.evaluate(() => { const v = document.createElement('section'); v.id = 'view-it'; const host = document.createElement('section'); host.id = 'cosITDailyHost';
    host.innerHTML = '<section><h1>Equipment Check Out / Check In</h1></section><nav class="cos-it-handoff-actions" aria-label="IT daily views"><button>Check out / check in</button><button>Fleet map &amp; troubleshooting</button></nav>';
    v.append(host); document.getElementById('appView').append(v); document.getElementById('wlItHome').hidden = true; });
  const b = page.locator('#cosITDailyHost nav[aria-label="IT daily views"] + button.ws-launch');
  await expect(b).toBeVisible();
  await expect(page.locator('button.ws-launch')).toHaveCount(1);
  expect(await b.evaluate(n => getComputedStyle(n).position)).not.toBe('fixed');
  await b.click();
  await expect(page.locator('dialog.ws-dialog')).toBeVisible();
});
