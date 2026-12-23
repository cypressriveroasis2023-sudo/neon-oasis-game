import {test, expect} from '@playwright/test';
import {mountServiceBasics} from './helpers/service-basics-fixture.mjs';

const INCOMING = {id: 'move-1', from: 'Abel Cervantes', type: 'Ranger', tag: '007', state: 'waiting', photos: []};
const DRAFT_SAVED = 'Draft saved on this device.';
const launch = page => page.getByRole('button', {name: /My truck/});
const dialog = page => page.locator('.tm-dialog');
const close = page => dialog(page).getByRole('button', {name: 'Close', exact: true}).click();
const button = (page, name) => dialog(page).getByRole('button', {name, exact: true});
async function open(page) {
  await launch(page).click();
  await expect(dialog(page).getByRole('heading', {name: 'My truck', exact: true})).toBeVisible();
}
async function installTruckFixture(page) {
  await page.evaluate(incoming => {
    const db = TechCheckContext.db, original = db.rpc;
    const state = window.truckDraftTest = {sent: [], incoming: [incoming], writes: [], uploads: []};
    db.rpc = async (name, args) => {
      if (!name.startsWith('truck_')) return original(name, args);
      if (name === 'truck_count_state_v1') return {data: {needed: false}};
      if (name !== 'truck_my_v1') state.writes.push({name, args});
      if (name === 'truck_give_v1') state.sent.push({id: args.p_move, type: args.p_type, tag: args.p_tag, to: 'Abel Cervantes'});
      if (name === 'truck_take_v1') state.incoming = [];
      return {data: {me: {id: fixture.actor, name: 'Josh Mireles'}, kinds: [{type: 'Ranger', have: 1, required: 1, slot: {tag: '008'}}],
        coming: state.incoming, sent: state.sent, techs: [{id: 'abel-id', name: 'Abel Cervantes'}]}};
    };
    db.storage.from = () => ({upload: async path => { state.uploads.push(path); return {}; }});
    dispatchEvent(new CustomEvent('techcheck:data-refreshed'));
  }, INCOMING);
}
async function photo(page, label) {
  const url = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 32; canvas.height = 32;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = 'orange'; ctx.fillRect(0, 0, 32, 32);
    return canvas.toDataURL('image/png');
  });
  await page.getByLabel(label).setInputFiles({name:'truck.png', mimeType:'image/png', buffer:Buffer.from(url.split(',')[1], 'base64')});
  await expect(page.getByText('1 photo taken')).toBeVisible();
  await expect(page.getByText(DRAFT_SAVED)).toBeVisible();
}
async function startOutgoing(page) {
  await open(page);
  await button(page, 'Give a unit to another tech').click();
  await button(page, 'Ranger 008').click();
  await button(page, 'Abel Cervantes').click();
}

test('a handoff draft restores the photo and note after close, refresh and reopen; only send writes', async ({page}) => {
  await mountServiceBasics(page); await installTruckFixture(page);
  await startOutgoing(page);
  await photo(page, 'Photo of the unit you are giving');
  await button(page, 'Next').click();
  await page.getByLabel('Note for Abel Cervantes').fill('In the back bin');
  await expect(page.getByText(DRAFT_SAVED)).toBeVisible();
  expect(await page.evaluate(() => [truckDraftTest.writes.length, truckDraftTest.uploads.length])).toEqual([0, 0]);
  await close(page);
  await open(page);
  await button(page, 'Resume handoff for Ranger 008').click();
  await expect(page.getByLabel('Note for Abel Cervantes')).toHaveValue('In the back bin');
  await button(page, 'Refresh').click();
  await expect(page.getByLabel('Note for Abel Cervantes')).toHaveValue('In the back bin');
  await page.reload(); await installTruckFixture(page);
  await open(page);
  await button(page, 'Resume handoff for Ranger 008').click();
  await expect(page.getByLabel('Note for Abel Cervantes')).toHaveValue('In the back bin');
  await button(page, '‹ Back').click();
  await expect(page.getByText('1 photo taken')).toBeVisible();
  await button(page, 'Next').click();
  await button(page, 'Send to Abel').click();
  await expect(page.getByText('Sent. Abel has to check Ranger 008 and sign.')).toBeVisible();
  expect(await page.evaluate(() => truckDraftTest.writes)).toMatchObject([{name:'truck_give_v1', args:{p_note:'In the back bin', p_to:'abel-id'}}]);
  expect(await page.evaluate(() => truckDraftTest.uploads)).toHaveLength(1);
  await close(page); await open(page);
  await expect(button(page, 'Resume handoff for Ranger 008')).toHaveCount(0);
});

test('another Service account cannot open a private handoff draft, and discard clears the original draft', async ({page}) => {
  await mountServiceBasics(page); await installTruckFixture(page);
  await startOutgoing(page);
  await expect(page.getByText(DRAFT_SAVED)).toBeVisible();
  await page.evaluate(() => {
    fixture.actor = 'synthetic-other-service';
    dispatchEvent(new CustomEvent('techcheck:data-refreshed'));
  });
  await expect(dialog(page)).toHaveCount(0);
  await open(page);
  await expect(button(page, 'Resume handoff for Ranger 008')).toHaveCount(0);
  await expect(button(page, 'Give a unit to another tech')).toBeVisible();
  await page.evaluate(() => setIdentity('service'));
  await expect(dialog(page)).toHaveCount(0);
  await open(page);
  await button(page, 'Discard handoff draft').click();
  await expect(button(page, 'Give a unit to another tech')).toBeVisible();
  await close(page); await open(page);
  await expect(button(page, 'Resume handoff for Ranger 008')).toHaveCount(0);
});

test('incoming handoff keeps check, photo and note but never restores an unfinished signature', async ({page}) => {
  await mountServiceBasics(page); await installTruckFixture(page);
  await open(page);
  await button(page, 'Check it and sign').click();
  await button(page, 'I have it in front of me').click();
  const phone = page.viewportSize().width <= 900;
  if (phone) await expect(button(page, 'No damage')).toHaveCount(0);
  await button(page, 'Yes, it matches').click();
  if (phone) await button(page, 'Next').click();
  await button(page, 'No damage').click();
  if (phone) await button(page, 'Next').click();
  await button(page, 'Something missing').click();
  await button(page, 'Next').click();
  await photo(page, 'Photo of the unit you are taking');
  await button(page, 'Next').click();
  await page.getByLabel('Note', {exact:true}).fill('A bracket is missing');
  await button(page, 'Next').click();
  await page.getByLabel('Type signature', {exact:true}).check();
  await page.getByLabel('Type your full name').fill('Josh Mireles');
  await page.getByLabel('I confirm this report is accurate').check();
  await expect(button(page, 'Sign and put it on my truck')).toBeEnabled();
  await expect(page.getByText(DRAFT_SAVED)).toBeVisible();
  await close(page); await open(page);
  await button(page, 'Resume check for Ranger 007').click();
  await expect(button(page, 'Sign and put it on my truck')).toBeDisabled();
  await button(page, '‹ Back').click();
  await expect(page.getByLabel('Note', {exact:true})).toHaveValue('A bracket is missing');
  await button(page, '‹ Back').click();
  await expect(page.getByText('1 photo taken')).toBeVisible();
  await button(page, '‹ Back').click();
  await expect(button(page, 'Something missing')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => [truckDraftTest.writes.length, truckDraftTest.uploads.length])).toEqual([0, 0]);
});
