import {test, expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

// James, 23 Dec 2026: "It won't let me add him". The Create Technician form refused in silence and emptied itself.
const repo = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const source = readFileSync(resolve(repo, 'tech-checks/owner-accounts-host.js'), 'utf8');
// The Owner page's real click router, cut out of app.js, so the test page redraws on a tap exactly as the app does.
const app = readFileSync(resolve(repo, 'tech-checks/app.js'), 'utf8');
const router = app.slice(app.indexOf('function bindOwnerAppRouter(){'), app.indexOf('function ownerCommandOpen(id)'));
if (!router.includes("e.target.closest('[data-owner-route]')")) throw new Error('The Owner click router was not found in app.js.');
// The page as app.js leaves it: the form in the Owner page, and the message box nobody can see.
const form = '<section class="ownerAppAccountCreate"><h2>Create Technician</h2><div><label>Full Name</label><input id="ownerAppNewTechName">'
  + '<label>Username</label><input id="ownerAppNewTechUsername"><label>Role</label><select id="ownerAppNewTechRole"><option value="service">Service Tech</option><option value="it">IT Technician</option></select>'
  + '<label>Temporary Password</label><input id="ownerAppNewTechPassword" type="password"></div><button class="btn" onclick="ownerAppCreateTech()">Create Technician Login</button></section>';
const page_ = fix => `<!doctype html><html><body>
<section id="view-owner" data-owner-route="accounts"><div id="ownerApp"><div id="ownerAppPage"><div id="ownerRouteView">${form}</div></div></div></section>
<details id="ownerAccountsCard" style="display:none"><div id="userMessage"></div></details>
<script>
  window.fx = {calls: [], original: 0, refreshed: 0, drawn: 0, role: 'owner', answer: {data: {ok: true, user_id: 'new'}, error: null}};
  window.TechCheckContext = {getRole: () => fx.role, getSession: () => ({user: {id: 'owner-1'}}), refresh: async () => { fx.refreshed++; },
    db: {functions: {invoke: async (name, options) => { fx.calls.push({name, body: options.body}); return typeof fx.answer === 'function' ? fx.answer() : fx.answer; }}}};
  // app.js: a refusal goes to the hidden box and the page is redrawn, which empties the form.
  window.ownerAppCreateTech = async () => { fx.original++; document.getElementById('userMessage').textContent = 'hidden'; ownerAppNavigate('accounts'); };
  window.ownerAppNavigate = async () => { fx.drawn++; document.getElementById('ownerRouteView').innerHTML = ${JSON.stringify(form)}; };
  ${router}
  bindOwnerAppRouter();
</script>${fix ? '<script type="module">' + source + '</script>' : ''}</body></html>`;

async function mount(page, {fix = true} = {}) {
  await page.route('**/owner-accounts-test.html', route => route.fulfill({contentType: 'text/html', body: page_(fix)}));
  await page.goto('http://127.0.0.1:4173/owner-accounts-test.html');
}
// Filled the way a person does it: tap the box, then type.
const type = async (page, id, text) => { await page.locator(id).click(); await page.locator(id).fill(''); await page.keyboard.type(text); };
const fill = async (page, name, username, password) => {
  await type(page, '#ownerAppNewTechName', name);
  await type(page, '#ownerAppNewTechUsername', username);
  await type(page, '#ownerAppNewTechPassword', password);
};
const press = page => page.getByRole('button', {name: 'Create Technician Login'}).click();
const message = page => page.locator('#ownerAppCreateMessage');

test('the fault: without the fix a tap on a box redraws the page and what is typed goes nowhere', async ({page}) => {
  await mount(page, {fix: false});
  await page.locator('#ownerAppNewTechName').click();
  await page.keyboard.type('Alonzo Parker');
  await expect(page.locator('#ownerAppNewTechName')).toHaveValue('');
  expect(await page.evaluate(() => fx.drawn)).toBe(1);
});

test('with the fix a tap on a box, the role list or the form itself redraws nothing', async ({page}) => {
  await mount(page);
  await fill(page, 'Alonzo Parker', 'aparker', 'longenough1');
  await page.locator('#ownerAppNewTechRole').selectOption('it');
  await page.locator('.ownerAppAccountCreate h2').click();
  await expect(page.locator('#ownerAppNewTechName')).toHaveValue('Alonzo Parker');
  await expect(page.locator('#ownerAppNewTechUsername')).toHaveValue('aparker');
  await expect(page.locator('#ownerAppNewTechRole')).toHaveValue('it');
  expect(await page.evaluate(() => fx.drawn)).toBe(0);
});

test('a refused login says why under the form, sends nothing and keeps what was typed', async ({page}) => {
  await mount(page);
  await fill(page, 'Alonzo Parker', 'Aparker', 'short77');
  await press(page);
  await expect(message(page)).toHaveText('The temporary password needs at least 8 characters. This one has 7.');
  await expect(message(page).locator('.bad')).toBeVisible();
  await expect(page.locator('#ownerAppNewTechName')).toHaveValue('Alonzo Parker');
  await expect(page.locator('#ownerAppNewTechUsername')).toHaveValue('Aparker');
  expect(await page.evaluate(() => [fx.calls.length, fx.original, fx.drawn])).toEqual([0, 0, 0]);

  await page.locator('#ownerAppNewTechName').fill('');
  await press(page);
  await expect(message(page)).toHaveText('Type the full name.');
  await fill(page, 'Alonzo Parker', 'a p', 'longenough1');
  await press(page);
  await expect(message(page)).toContainText('The username needs 3 to 32 characters');
  expect(await page.evaluate(() => [fx.calls.length, fx.drawn])).toEqual([0, 0]);
});

test('a good form creates the login once, shows the new person and says so', async ({page}) => {
  await mount(page);
  await fill(page, ' Alonzo Parker ', 'Aparker', 'longenough1');
  await page.locator('#ownerAppNewTechRole').selectOption('service');
  await press(page);
  await expect(message(page)).toHaveText('Alonzo Parker can now sign in with the username aparker and the temporary password. Tech Check asks for a new private password at the first sign-in.');
  await expect(message(page).locator('.ok')).toBeVisible();
  const fx = await page.evaluate(() => window.fx);
  expect(fx.calls).toEqual([{name: 'admin-user-management', body: {action: 'create', full_name: 'Alonzo Parker', email: 'aparker@cameras-on-site.invalid', role: 'service', password: 'longenough1'}}]);
  expect([fx.original, fx.refreshed, fx.drawn]).toEqual([0, 1, 1]);
  await expect(page.locator('#ownerAppNewTechPassword')).toHaveValue('');       // the redrawn form is empty
});

test('the server\'s own reason is shown, and the form is kept for another try', async ({page}) => {
  await mount(page);
  await page.evaluate(() => { fx.answer = {data: null, error: {message: 'Edge Function returned a non-2xx status code',
    context: {json: async () => ({error: 'A user with this email address has already been registered'})}}}; });
  await fill(page, 'Alonzo Parker', 'aparker', 'longenough1');
  await press(page);
  await expect(message(page)).toHaveText('The username aparker is already in use. Pick another one.');
  await expect(page.locator('#ownerAppNewTechName')).toHaveValue('Alonzo Parker');
  await expect(page.locator('#ownerAppNewTechPassword')).toHaveValue('longenough1');
  expect(await page.evaluate(() => [fx.refreshed, fx.drawn])).toEqual([0, 0]);

  await page.evaluate(() => { fx.answer = () => { throw new TypeError('Failed to fetch'); }; });
  await press(page);
  await expect(message(page)).toHaveText('The login was not created. Check your signal and try again.');
  await page.evaluate(() => { fx.answer = {data: null, error: {message: 'Edge Function returned a non-2xx status code', context: {json: async () => ({error: 'Invalid session'})}}}; });
  await press(page);
  await expect(message(page)).toContainText('Your sign-in ran out.');
  await expect(page.getByRole('button', {name: 'Create Technician Login'})).toBeEnabled();
});

test('anyone but the Owner gets the page\'s own button, unchanged', async ({page}) => {
  await mount(page);
  await page.evaluate(() => { fx.role = 'it'; });
  await fill(page, 'Alonzo Parker', 'aparker', 'longenough1');
  await press(page);
  expect(await page.evaluate(() => [fx.calls.length, fx.original])).toEqual([0, 1]);
});
