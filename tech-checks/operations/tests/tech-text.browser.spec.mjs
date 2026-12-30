import {test, expect} from '@playwright/test';
import {mount, inBoard, seen, phoneManager, manager, AVERY, RILEY} from './manager-view-fixtures.mjs';

// Text a tech (James, 30 Dec 2026: "He needs to get texted when ever we need to do it and we need to be able to text the techs
// also"). The sheet reads who has a phone on file from cos-tech-text, sends by account id (never a number) and says who got it.
const VICTOR = '00000000-0000-4000-8000-00000000c001', JOSH = '00000000-0000-4000-8000-00000000c002';
const people = {ok: true, me: 'Fixture Owner', people: [
  {id: JOSH, name: 'Josh Fixture', role: 'service', last4: '7781'},
  {id: VICTOR, name: 'Victor Fixture', role: 'it', last4: '0237'}], recent: [{to: 'Josh Fixture', by: 'Fixture Owner', at: '2026-12-30T15:00:00Z', status: 'sent'}]};

async function textRoute(page) {
  const sent = [];
  await page.route('**/functions/v1/cos-tech-text', async route => {
    const headers = {'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'authorization, content-type'};
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    const body = route.request().postDataJSON();
    if (body.action === 'people') return route.fulfill({headers, json: people});
    sent.push(body);
    return route.fulfill({headers, json: {ok: true, results: body.to.map(id => ({name: id === VICTOR ? 'Victor Fixture' : 'Josh Fixture', sent: true}))}});
  });
  return sent;
}

test('the owner texts a tech from COS: pick who, pick or type the words, send', async ({page}) => {
  const {frame, host, errors} = await mount(page);
  const sent = await textRoute(page);
  await expect.poll(() => seen(host, 'tabManager')).toBe(true);
  if (await phoneManager(frame)) {
    await inBoard(host, root => root.getElementById('tabManager').click());
    await frame.getByRole('button', {name: /^Text a tech/}).click();
  } else {
    await inBoard(host, root => root.getElementById('tabManager').click());
    await expect.poll(() => seen(host, 'mgText')).toBe(true);
    await inBoard(host, root => root.getElementById('mgText').click());
  }
  const sheet = frame.getByRole('dialog', {name: 'Text a tech'});
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('.ttx-person b')).toHaveText(['Josh Fixture', 'Victor Fixture']);
  await expect(sheet.getByRole('button', {name: 'Send text'})).toBeDisabled();
  await sheet.locator('[data-person="' + VICTOR + '"]').click();
  await sheet.getByRole('button', {name: 'Shelf is low'}).click();
  await expect(sheet.getByLabel('Message', {exact: true})).toHaveValue(/The shelf is low/);
  if (process.env.SHOT_DIR) await page.screenshot({path: process.env.SHOT_DIR + '/tech-text-' + page.viewportSize().width + '.png'});
  await sheet.getByRole('button', {name: 'Send text'}).click();
  await expect(sheet.getByRole('status').filter({hasText: 'Texted Victor Fixture.'})).toBeVisible();
  expect(sent).toEqual([{action: 'send', to: [VICTOR], text: expect.stringContaining('The shelf is low')}]);
  expect(JSON.stringify(sent)).not.toMatch(/\d{10}/);
  // Two at once
  await sheet.locator('[data-person="' + JOSH + '"]').click();
  await sheet.locator('[data-person="' + VICTOR + '"]').click();
  await sheet.getByLabel('Message', {exact: true}).fill('Please call the office.');
  await expect(sheet.getByRole('button', {name: 'Send to 2 techs'})).toBeEnabled();
  await sheet.getByRole('button', {name: 'Close'}).click();
  await expect(sheet).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the Shelf tab offers a text to Victor with what the shelf is short of, already filled in', async ({page}) => {
  const fixture = {manager: manager()}, unit = (type, tag) => ({id: '44444444-4444-4444-8444-4444444444' + tag.slice(-2).padStart(2, '0'), key: type + tag, type, tag, tested_by: 'Victor Fixture', tested_at: '2026-10-06T15:00:00Z', photo: '', direct: false});
  fixture.manager.shelf = {techs: [{id: AVERY, name: 'Avery Fixture'}, {id: RILEY, name: 'Riley Fixture'}], ready: [unit('Ranger', '016'), unit('Sniper', '101'), unit('Sniper', '102')]};
  const {frame, host, errors} = await mount(page, fixture);
  await textRoute(page);
  await expect.poll(() => seen(host, 'tabShelf')).toBe(true);
  await inBoard(host, root => root.getElementById('tabShelf').click());
  await expect.poll(() => seen(host, 'shText')).toBe(true);
  if (process.env.SHOT_DIR) { await inBoard(host, root => root.getElementById('shText').scrollIntoView({block: 'center'})); await page.screenshot({path: process.env.SHOT_DIR + '/tech-text-shelf-' + page.viewportSize().width + '.png'}); }
  await inBoard(host, root => [...root.querySelectorAll('#shText button')].find(b => b.textContent === 'Text Victor about the shelf').click());
  const sheet = frame.getByRole('dialog', {name: 'Text Victor about the shelf'});
  await expect(sheet.locator('[data-person="' + VICTOR + '"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet.locator('[data-person="' + JOSH + '"]')).toHaveAttribute('aria-pressed', 'false');
  await expect(sheet.getByLabel('Message', {exact: true})).toHaveValue(/^The shelf needs Rangers \(1 of 2\), Spotters \(0 of 2\), Solar Spotters \(0 of 2\)\./);
  await expect(sheet.getByRole('button', {name: 'Send text'})).toBeEnabled();
  expect(errors).toEqual([]);
});
