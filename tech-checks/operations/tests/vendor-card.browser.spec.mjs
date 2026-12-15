import {test, expect} from '@playwright/test';
import {fresh} from './fleet-dashboard-fixtures.mjs';
import {mount, manager} from './manager-view-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';
import {TEMPLATES as REAL, DEFAULTS, check, render} from '../../supabase/functions/cos-vendor-request/templates.ts';
import {cifFileName} from '../../supabase/functions/cos-vendor-request/cif.ts';

/* Email a vendor from the unit card. The Tech Check cos-vendor-request function holds the templates and sends;
   this stand-in answers the way it does (its own tests are vendor-request.test.mjs). */
const VENDOR = '**/functions/v1/cos-vendor-request';
const unit = (name, extra = {}) => ({unit: name, placement: 'FIELD', site: 'Clayton at Tour 18', siteNamePending: false, state: 'GREEN',
  cameras: 1, online: 1, offline: 0, unknown: 0, down: [], onlineInShop: false, publicIp: null, observedAt: fresh,
  cameraList: [{name: name + ' / Cam 1', status: 'online', atSite: true}], source: 'star4live', ...extra});
const rows = [unit('HELIOS 001'), unit('SPOTTER 002', {state: 'RED', online: 0, offline: 1, cameraList: [{name: 'SPOTTER 002 / Cam 1', status: 'offline', atSite: true}]})];
const report = {contract: 'COS_STAR_UNIT_STATUS_V1', units: rows, counts: countUnits(rows),
  feed: {provider: 'star4live', syncedAt: fresh, status: 'ok', enabled: true, fresh: true, ageMs: 1000},
  handEditsRead: true, otherSourcesRead: true, canEdit: true, refreshedAt: fresh, source: 'Star4Live'};
const inBoard = (host, fn, value) => host.evaluate((element, [source, input]) => (0, eval)('(' + source + ')')(element.cosBoardRoot, input), [fn.toString(), value]);
const openUnit = (host, name) => expect.poll(() => inBoard(host, (root, wanted) => { const row = [...root.querySelectorAll('#list .row')].find(r => r.querySelector('.name').textContent === wanted); row?.click(); return root.getElementById('pname')?.textContent || ''; }, name)).toBe(name);
const venText = host => inBoard(host, root => root.getElementById('venBox')?.textContent || '');
// The stripe is painted inside the left edge. scrollWidth alone misses text under it.
async function expectVendorLayout(host) {
  expect(await inBoard(host, root => {
    const box = root.getElementById('venBox'), bounds = box.getBoundingClientRect();
    const failures = [];
    if (!box.checkVisibility() || box.scrollWidth > box.clientWidth + 1) failures.push('vendor card');
    for (const node of box.querySelectorAll(':scope > :not(summary), .vlabel, .vbtn, .ft, .fl, .vsec > summary, .vmail')) {
      if (!node.checkVisibility()) continue;
      const r = node.getBoundingClientRect();
      if (r.left < bounds.left + 14 || r.right > bounds.right - 14 || node.scrollWidth > node.clientWidth + 1)
        failures.push([node.className, node.textContent.slice(0, 25), r.left - bounds.left, bounds.right - r.right]);
    }
    for (const label of box.querySelectorAll(':scope > .vlabel')) {
      if (Math.abs(label.getBoundingClientRect().left - label.nextElementSibling.getBoundingClientRect().left) > 1)
        failures.push('misaligned ' + label.textContent);
    }
    return failures;
  })).toEqual([]);
}
const tap = (host, label) => expect.poll(() => inBoard(host, (root, wanted) => { const b = [...root.querySelectorAll('#venBox button')].find(x => x.textContent.trim() === wanted && !x.disabled); b?.click(); return Boolean(b); }, label)).toBe(true);
const type = (host, label, value) => inBoard(host, (root, [wanted, text]) => { const f = root.querySelector('#venBox [aria-label="' + wanted + '"]'); f.value = text; f.dispatchEvent(new Event('input', {bubbles: true})); return true; }, [label, value]);
const TEMPLATES = {
  sim_cancel_vendera: {title: 'Cancel SIM with Vendera', button: 'Cancel SIM: Vendera', to: 'support@vendera.freshdesk.com', sheet: 'sim', defaults: {reason: 'Removed.'},
    fields: [{key: 'unit', label: 'Unit', required: true}, {key: 'site', label: 'Site', required: true}, {key: 'sim', label: 'SIM number (ICCID)', required: true}, {key: 'reason', label: 'Reason', required: true, long: true}]},
  sim_cancel_simetry: {title: 'Cancel SIM with Simetry', button: 'Cancel SIM: Simetry', to: 'support@simetry.com', sheet: 'sim', defaults: {reason: 'Removed.'},
    fields: [{key: 'unit', label: 'Unit', required: true}, {key: 'site', label: 'Site', required: true}, {key: 'sim', label: 'SIM number (ICCID)', required: true}, {key: 'reason', label: 'Reason', required: true, long: true}]},
  monitor_remove: {title: 'Remove a monitoring account (Stages and Watchful)', button: 'Remove account', to: 'techops@eyeforce.com', sheet: 'monitoring', defaults: {}, fields: [{key: 'unit', label: 'Unit', required: true}]},
};
async function vendorServer(page, {deny = false, sheet = 'added A290:I290'} = {}) {
  const seen = [];
  await page.route(VENDOR, async route => {
    const headers = {'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'POST, OPTIONS'};
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    const req = route.request().postDataJSON(); seen.push(req);
    if (deny) return route.fulfill({status: 403, headers, json: {error: 'Only the owner can send vendor emails.'}});
    if (req.action === 'templates') return route.fulfill({headers, json: {templates: TEMPLATES}});
    if (req.action === 'check') return route.fulfill({headers, json: {account_ok: true, can_send: true, can_edit_sheets: !sheet.startsWith('failed'), sheet_opens: !sheet.startsWith('failed')}});
    if (req.action === 'recent') return route.fulfill({headers, json: {recent: seen.some(r => r.action === 'send') ? [{kind: 'sim_cancel_simetry', state: 'sent', by: 'James Martin', at: fresh, to: 'support@simetry.com', subject: 'SIM cancellation request - SPOTTER 002 - SIM 89852350825066019344', sheet, error: null}] : []}});
    if (!/^\d{19,20}$/.test(req.values?.sim || '')) return route.fulfill({headers, json: {ok: false, missing: ['SIM number (ICCID)']}});
    const mail = {to: 'support@simetry.com', cc: 'IT@camerasonsite.com', subject: 'SIM cancellation request - ' + req.values.unit + ' - SIM ' + req.values.sim, body: 'Hello Simetry Support,\n\nPlease cancel service on the SIM card below.\n\nThank you,\n\nJames Martin'};
    if (req.action === 'preview') return route.fulfill({headers, json: {ok: true, fingerprint:'owner-preview', mail:{...mail, fromEmail:'jmartin@camerasonsite.com'}}});
    return route.fulfill({headers, json: {ok: true, state: 'sent', sheet, by: 'James Martin', to: mail.to}});
  });
  return seen;
}
async function board(page) {
  const {host} = await mount(page, {manager: manager()}, report);
  await expect.poll(() => inBoard(host, root => root.querySelectorAll('#list .row').length)).toBeGreaterThan(0);
  return host;
}

test('a SIM cancellation from the unit card: pick, fill the SIM, see the exact email, send once, logged to the sheet', async ({page}) => {
  const host = await board(page);
  const seen = await vendorServer(page);
  await openUnit(host, 'Spotter 002');
  await inBoard(host, root => root.querySelector('[aria-controls="venBox"]').click());
  await expect.poll(() => venText(host)).toContain('Cancel SIM: Simetry');
  expect(await inBoard(host,root=>root.getElementById('venBox').checkVisibility())).toBe(true);
  expect(seen.some(r=>r.action==='send')).toBe(false);
  expect(await venText(host)).toContain('Monitoring account (Stages and Watchful)');
  await expectVendorLayout(host);
  expect(await venText(host)).not.toContain('cannot');
  await tap(host, 'Cancel SIM: Simetry');
  // what the card knows is already filled in
  expect(await inBoard(host, root => root.querySelector('#venBox [aria-label="Unit"]').value)).toBe('Spotter 002');
  expect(await inBoard(host, root => root.querySelector('#venBox [aria-label="Site"]').value)).toBe('Clayton at Tour 18');
  await tap(host, 'Preview email');
  await expect.poll(() => venText(host)).toContain('Fill in: SIM number (ICCID)');
  await type(host, 'SIM number (ICCID)', '89852350825066019344');
  await tap(host, 'Preview email');
  await expect.poll(() => venText(host)).toContain('Subject');
  const text = await venText(host);
  await expectVendorLayout(host);
  for (const part of ['support@simetry.com', 'IT@camerasonsite.com', 'SIM cancellation request - Spotter 002 - SIM 89852350825066019344', 'Hello Simetry Support']) expect(text).toContain(part);
  await tap(host, 'Send email');
  await expect.poll(() => venText(host)).toContain('Sent to support@simetry.com.');
  expect(await venText(host)).toContain('Added to the deactivation sheet (A290:I290).');
  await expect.poll(() => venText(host)).toContain('Sent for Spotter 002');
  await expectVendorLayout(host);
  const sends = seen.filter(r => r.action === 'send');
  expect(sends).toHaveLength(1);
  expect(sends[0]).toMatchObject({kind: 'sim_cancel_simetry', values: {unit: 'Spotter 002', site: 'Clayton at Tour 18', sim: '89852350825066019344', reason: 'Removed.'}});
  expect(sends[0].request_id).toMatch(/^[0-9a-f-]{36}$/);
});

test('when the sheet cannot be written, the card says to add the row by hand', async ({page}) => {
  const host = await board(page);
  await vendorServer(page, {sheet: 'failed (403)'});
  await openUnit(host, 'Spotter 002');
  await inBoard(host, root => root.querySelector('[aria-controls="venBox"]').click());
  await expect.poll(() => venText(host)).toContain('cannot write to the deactivation sheet yet');
  await tap(host, 'Cancel SIM: Vendera');
  await type(host, 'SIM number (ICCID)', '89852350825066019344');
  await tap(host, 'Preview email');
  await tap(host, 'Send email');
  await expect.poll(() => venText(host)).toContain('The deactivation sheet was NOT updated (failed (403)). Add the row by hand.');
});

test('a sign-in the server refuses (Service) never sees the vendor box', async ({page}) => {
  const host = await board(page);
  await vendorServer(page, {deny: true});
  await openUnit(host,'Spotter 002');
  await expect.poll(() => inBoard(host, root => Boolean(root.getElementById('pname')))).toBe(true);
  await page.waitForTimeout(500);
  expect(await inBoard(host, root => Boolean(root.getElementById('venBox')))).toBe(false);
});

// Approved IT: the Eyeforce account form, filled on the card and sent with the form attached. The stand-in uses the
// function's own templates and checks, so the lists and the problems shown are the real ones.
async function formServer(page) {
  const seen = [];
  await page.route(VENDOR, async route => {
    const headers = {'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'POST, OPTIONS'};
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    const req = route.request().postDataJSON(); seen.push(req);
    if (req.action === 'templates') return route.fulfill({headers, json: {owner: false, templates: Object.fromEntries(['monitor_add', 'monitor_swap'].map(k => [k, {...REAL[k], defaults: DEFAULTS[k]}]))}});
    if (req.action === 'check') return route.fulfill({headers, json: {account_ok: true, email: 'thopper@camerasonsite.com', verified: !!req.google_code, can_send: true, can_edit_sheets: false, sheet_opens: false}});
    if (req.action === 'recent') return route.fulfill({headers, json: {recent: []}});
    if (req.action === 'cameras') return route.fulfill({headers, json: {cameras: [
      {name: 'SPOTTER 002 / Cam 1', type: 'IP Camera', ip: '38.1.2.3', port: '1400 web, 1454 RTSP', serial: 'S1'},
      {name: 'SPOTTER 002 / Cam 2', type: 'IP Camera', ip: '38.1.2.3', port: '1500 web, 1554 RTSP', serial: 'S2'}]}});
    if (req.action === 'account') return route.fulfill({headers, json: {account: {eye: null}}});
    const {values, missing} = check(req.kind, req.values);
    if (missing.length) return route.fulfill({headers, json: {ok: false, missing}});
    if (req.action === 'preview') return route.fulfill({headers, json: {ok: true, fingerprint:'it-preview', google_client: 'test-client', mail: render(req.kind, values, {name: 'Teddy Hopper', email:'thopper@camerasonsite.com', james: false, it: true}), form: cifFileName(req.kind, values)}});
    return route.fulfill({headers, json: {ok: true, state: 'sent', sheet: 'not_logged_here', by: 'Teddy Hopper', to: 'techops@eyeforce.com'}});
  });
  return seen;
}
test('approved IT sees the same vendor actions, without permission to send cancellations', async ({page}) => {
  const host = await board(page);
  const seen = await formServer(page);
  await openUnit(host, 'Spotter 002');
  await inBoard(host, root => root.querySelector('[aria-controls="venBox"]').click());
  await expect.poll(() => venText(host)).toContain('Only the owner can send SIM cancellation');
  const actions = await inBoard(host, root => [...root.querySelectorAll('#venBox .vbtn')].map(b => [b.textContent.trim(), b.disabled, b.getAttribute('aria-describedby')]));
  expect(actions).toEqual([
    ['Cancel SIM: Vendera', true, 'venOwnerOnly'],
    ['Cancel SIM: Simetry', true, 'venOwnerOnly'],
    ['Add account', false, null],
    ['Remove account', true, 'venOwnerOnly'],
    ['Swap unit at account', false, null],
  ]);
  await inBoard(host, root => [...root.querySelectorAll('#venBox .vbtn:disabled')].forEach(b => b.click()));
  expect(await venText(host)).not.toContain('Preview email');
  expect(seen.filter(r => ['preview', 'send'].includes(r.action))).toEqual([]);
});

const pick = (host, label, value) => inBoard(host, (root, [wanted, text]) => { const f = root.querySelector('#venBox [aria-label="' + wanted + '"]'); f.value = text; f.dispatchEvent(new Event('change', {bubbles: true})); return f.value; }, [label, value]);

test('IT fills the Eyeforce account form on the card: cameras from COS, plain problems, the email and the attached form', async ({page}) => {
  const host = await board(page);
  const seen = await formServer(page);
  await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({contentType:'text/javascript',
    body:`window.google={accounts:{oauth2:{initCodeClient(opts){return {requestCode(){
      if(opts.login_hint!=='thopper@camerasonsite.com'||opts.client_id!=='test-client') throw Error('wrong mailbox');
      if (!window.attempted) { window.attempted=true; opts.error_callback(); }
      else opts.callback({code:'test-code'});
    }}}}}};`}));
  await openUnit(host, 'Spotter 002');
  await inBoard(host, root => root.querySelector('[aria-controls="venBox"]').click());
  await expect.poll(() => venText(host)).toContain("Fill in Eyeforce's form here");
  const start = await venText(host);
  expect(start).toContain('Only the owner can send SIM cancellation or monitoring account removal requests.');
  expect(start).not.toContain('deactivation sheet');
  await tap(host, 'Add account');
  await expect.poll(() => venText(host)).toContain('2 cameras filled in from COS');
  await inBoard(host, root => root.querySelectorAll('#venBox .vsec').forEach(section => { section.open = true; }));
  await expectVendorLayout(host);
  for (const s of ['Site and account', 'Services', 'Type of site', 'Monitoring schedule', 'Dispatch action plan', 'Cameras on the unit (form tab 3)']) expect(await venText(host)).toContain(s);
  // Eyeforce's defaults are filled in; the drop-downs carry Eyeforce's own lists.
  expect(await inBoard(host, root => root.querySelector('#venBox [aria-label="Eyeforce account manager"]').value)).toBe('Felipe Presas');
  expect(await inBoard(host, root => [...root.querySelector('#venBox [aria-label="Facility type"]').options].map(o => o.value))).toContain('Secure Enclosed Fenced Area');
  await tap(host, 'Preview email and form');
  await expect.poll(() => venText(host)).toContain('Fill in: ');
  const problems = await venText(host);
  for (const m of ['Address', 'Call list (name, role and phone, in order)', 'Customer type', 'Sunday start']) expect(problems).toContain(m);
  await type(host, 'Address', '17935 Hunters Terrace Dr, Humble, TX 77338');
  await type(host, 'Call list (name, role and phone, in order)', 'Juan Perez, super, 832-555-0101');
  await pick(host, 'Customer type', 'Multi-Family / Apartments');
  await pick(host, 'Facility type', 'Secure Enclosed Fenced Area');
  await type(host, 'Break-ins, problems and what the operators should look for', 'Copper theft at night.');
  await pick(host, 'Sunday start', '6pm');
  await pick(host, 'Sunday end', '6am');
  await tap(host, 'Same hours every day');
  expect(await inBoard(host, root => root.querySelector('#venBox [aria-label="Friday start"]').value)).toBe('Same as above');
  await type(host, 'Camera 1 Login name', 'admin');
  await type(host, 'Camera 1 Password', 'secret-1');
  expect(await inBoard(host, root => root.querySelector('#venBox [aria-label="Camera 1 Password"]').type)).toBe('password');
  await tap(host, "Use camera 1's login for all");
  expect(await inBoard(host, root => root.querySelector('#venBox [aria-label="Camera 2 Password"]').value)).toBe('secret-1');
  await tap(host, 'Preview email and form');
  await expect.poll(() => venText(host)).toContain('Attached');
  await expectVendorLayout(host);
  const mail = await venText(host);
  for (const part of ['techops@eyeforce.com', 'CIF Clayton at Tour 18', 'Juan Perez, super, 832-555-0101', 'Camera logins and passwords are in the attached form, tab 3.', 'Teddy Hopper']) expect(mail).toContain(part);
  expect(mail).not.toContain('secret-1');
  expect(mail).toContain('Fromthopper@camerasonsite.com');
  expect(mail).not.toMatch(/jmartin|James Martin/i);
  await tap(host, 'Send email');
  await expect.poll(() => venText(host)).toContain('Nothing was sent');
  expect(seen.filter(r => r.action === 'send')).toHaveLength(0);
  await tap(host, 'Check Gmail without sending');
  await expect.poll(() => venText(host)).toContain('Gmail verified.');
  expect(seen.filter(r => r.action === 'send')).toHaveLength(0);
  await tap(host, 'Send email');
  await expect.poll(() => venText(host)).toContain('Sent to techops@eyeforce.com.');
  const send = seen.filter(r => r.action === 'send');
  expect(send).toHaveLength(1);
  expect(send[0]).toMatchObject({google_code:'test-code', fingerprint:'it-preview'});
  expect(send[0].values).toMatchObject({unit: 'Spotter 002', cam1_name: 'SPOTTER 002 / Cam 1', cam2_password: 'secret-1', s_mon_start: 'Same as above'});
});

// The Eyeforce account number is saved on the unit once, and Remove account starts with it filled in.
test('the Eyeforce account number is added on the card, checked, and fills Remove account', async ({page}) => {
  const host = await board(page);
  const seen = [], saved = {};
  await page.route(VENDOR, async route => {
    const headers = {'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'POST, OPTIONS'};
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    const req = route.request().postDataJSON(); seen.push(req);
    if (req.action === 'templates') return route.fulfill({headers, json: {owner: true, templates: {sim_cancel_vendera: TEMPLATES.sim_cancel_vendera,
      monitor_remove: {...TEMPLATES.monitor_remove, fields: [{key: 'unit', label: 'Unit', required: true}, {key: 'eye', label: 'Account to remove', required: true}]}}}});
    if (req.action === 'check') return route.fulfill({headers, json: {account_ok: true, can_send: true, can_edit_sheets: true, sheet_opens: true}});
    if (req.action === 'recent') return route.fulfill({headers, json: {recent: []}});
    if (req.action === 'account') return route.fulfill({headers, json: {account: saved[req.unit] || {eye: null, review: 'Previous account EYE90002 was cancelled.'}}});
    if (req.action === 'account_set') { saved[req.unit] = req.eye ? {eye: req.eye, by: 'James Martin', at: fresh, how: 'hand'} : {eye: null}; return route.fulfill({headers, json: {ok: true, account: saved[req.unit]}}); }
    return route.fulfill({headers, json: {ok: false, missing: ['x']}});
  });
  await openUnit(host, 'Spotter 002');
  await inBoard(host, root => root.querySelector('[aria-controls="venBox"]').click());
  await expect.poll(() => venText(host)).toContain('Previous account EYE90002 was cancelled.');
  await expectVendorLayout(host);
  await tap(host, 'Remove account');
  expect(await inBoard(host,root=>root.querySelector('#venBox [aria-label="Account to remove"]').value)).toBe('');
  await tap(host, 'Back');
  await tap(host, 'Add it');
  await expectVendorLayout(host);
  expect(await venText(host)).not.toContain('null');
  expect(await inBoard(host, root => root.querySelector('#venAcct input').placeholder)).not.toMatch(/EYE[0-9]+/);
  await type(host, 'Eyeforce account number', '17351');
  await tap(host, 'Save number');
  await expect.poll(() => venText(host)).toContain('Enter EYE followed by 3 to 8 digits.');
  expect(seen.some(r => r.action === 'account_set')).toBe(false);
  await type(host, 'Eyeforce account number', ' eye 17351');
  await tap(host, 'Save number');
  await expect.poll(() => venText(host)).toContain('EYE17351 · saved by James Martin');
  expect(await venText(host)).not.toContain('EYE90002');
  expect(seen.filter(r => r.action === 'account_set')).toEqual([{action: 'account_set', unit: 'Spotter 002', eye: 'EYE17351'}]);
  await tap(host, 'Remove account');
  expect(await inBoard(host, root => root.querySelector('#venBox [aria-label="Account to remove"]').value)).toBe('EYE17351');
});

test('verified site and EYE fill the unit card and removal form, with a warning for a shared site', async ({page}) => {
  const host=await board(page);
  await page.route(VENDOR, async route=>{
    const headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization, content-type','access-control-allow-methods':'POST, OPTIONS'};
    if(route.request().method()==='OPTIONS') return route.fulfill({status:204,headers});
    const req=route.request().postDataJSON();
    const result={
      templates:{templates:REAL},
      check:{account_ok:true,email:'staff@camerasonsite.com',can_send:true},
      recent:{recent:[]},
      account:{account:{eye:'EYE78901',product:'1234',site:'Lake Park',customer:'Example Co: Lake Park',address:'100 Main St',shared:5,how:'verified_site'}},
    };
    return route.fulfill({headers,json:result[req.action] || {}});
  });
  await openUnit(host, 'Spotter 002');
  await inBoard(host, root => root.querySelector('[aria-controls="venBox"]').click());
  await expect.poll(()=>venText(host)).toContain('EYE78901 · verified for this site');
  await expectVendorLayout(host);
  for(const part of ['staff@camerasonsite.com','Lake Park','Example Co','100 Main St','A# 1234']) expect(await venText(host)).toContain(part);
  await tap(host,'Remove account');
  await expectVendorLayout(host);
  expect(await venText(host)).toContain('5 units are at this site');
  for (const [label,value] of [['Eyeforce account number','EYE78901'],['Site','Lake Park'],['Address','100 Main St'],['Customer','Example Co']])
    expect(await inBoard(host,(root,k)=>root.querySelector('#venBox [aria-label="'+k+'"]').value,label)).toBe(value);
  await tap(host,'Back');
  await tap(host,'Swap unit at account');
  await expectVendorLayout(host);
  expect(await inBoard(host,root=>root.querySelector('#venBox [aria-label="Eyeforce account number"]').value)).toBe('EYE78901');
});
