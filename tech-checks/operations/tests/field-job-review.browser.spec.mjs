// The Owner's side of a field job (1 Jan 2027): the Home card, the review, Send back, Approve and close, Copy for mHelp.
// The whole Tech Check page with the compiled COS app in its frame, and the function's own rules (cos-field-jobs/jobs.ts)
// over an in-memory store answering the screen. Synthetic people, tickets and units; nothing real is read or sent.
import {test, expect} from '@playwright/test';
import {readFileSync, mkdirSync} from 'node:fs';
import {mountHome} from './manager-home-fixtures.mjs';
import {world, walk, OWNER, TECH} from '../../supabase/functions/cos-field-jobs/fake_world.mjs';

const SHOTS = process.env.SHOT_DIR || '';
const PIC = readFileSync(new URL('./fixtures/site-pic.jpg', import.meta.url));
const home = frame => frame.getByRole('region', {name: 'Home', exact: true});
const shot = async (page, name, info) => { if (!SHOTS) return; mkdirSync(SHOTS, {recursive: true}); await page.screenshot({path: `${SHOTS}/${name}-${info.project.name}.png`}); };

async function open(page, options = {}) {
  const w = world();
  w.out.read = async () => new Uint8Array(PIC); // a real picture, so the review shows photos
  const walked = await walk(w, options);
  if (options.ask) await w.call(TECH, {action: 'ask', id: walked.id, kind: 'help', text: options.ask}, walked.now);
  let now = walked.now;
  const {frame, state} = await mountHome(page, {fieldJobs: body => w.call(OWNER, body, now += 60000)});
  return {frame, state, w, id: walked.id, later: () => (now += 3600000)};
}

test('a finished pick-up waits on Home, and the review says exactly what came in and what to look at', async ({page}, info) => {
  const {frame, w, id} = await open(page);
  const card = home(frame).locator('[data-card="job:' + id + '"]');
  await expect(card).toBeVisible({timeout: 20000});
  // It is his to answer: in Waiting on you, named, with the skip called out.
  expect(await card.evaluate(x => x.closest('section')?.getAttribute('data-group'))).toBe('you');
  await expect(card.locator('h3')).toHaveText('Pick-up: Synthetic Water Plant');
  await expect(card.locator('.crg-pill')).toHaveText('Ready for your review');
  await expect(card.locator('.crg-tag')).toHaveText('1 skipped');
  await expect(card).toContainText('6 of 7 are in. 1 was skipped.');
  await card.scrollIntoViewIfNeeded();
  await shot(page, 'owner-1-home-card', info);
  await card.getByRole('button', {name: 'Review', exact: true}).click();

  const review = frame.getByRole('dialog', {name: 'Review this job', exact: true});
  await expect(review.locator('.fjr-big')).toHaveText('6 of 7 are in. 1 was skipped.');
  await expect(review.locator('.fjr-verdict li')).toHaveText(['SOLAR STAND 902 was left on site. "Customer keeps the stand for the new unit"', 'Skipped: Customer won\u2019t allow it. "Customer locked the gate before I could take it."']);
  // Every piece of equipment, by what happened to it.
  const gear = review.locator('.fjr-gear');
  await expect(gear).toContainText('Spotter 901, 2 solar panels, 2 batteries, 1 power cord');
  await expect(gear.locator('.fjr-red')).toHaveText(['Left on siteSOLAR STAND 902']);
  // Seven lines, each with its time or "skipped", and the photos themselves.
  await expect(review.locator('.fjr-rows li')).toHaveCount(7);
  await expect(review.locator('.fjr-rows li.fjr-bad time')).toHaveText(['', 'skipped'].map(t => t || /\d:\d\d [AP]M/));
  await expect(review.locator('.fjr-pic img')).toHaveCount(7, {timeout: 15000});
  await expect(review).toContainText('Synthetic\u2019s note'.replace('Synthetic', 'Alex'));
  await shot(page, 'owner-2-review', info);
  // The whole review fits the width.
  expect(await review.evaluate(x => x.scrollWidth <= x.clientWidth + 1)).toBe(true);

  // Send back needs his words, then the tech has it again.
  await review.getByRole('button', {name: 'Send back to Alex', exact: true}).click();
  await review.getByRole('button', {name: 'Send it back', exact: true}).click();
  await expect(review.getByRole('alert')).toHaveText('Say what the tech has to fix.');
  await review.getByLabel('What does Alex have to fix?').fill('Go back for the cleared site photo.');
  await review.getByRole('button', {name: 'Send it back', exact: true}).click();
  await expect(review.getByRole('status').last()).toContainText('Sent back to Alex');
  expect((await w.store.job(id)).status).toBe('sent_back');
  await expect(review.getByRole('button', {name: 'Approve and close'})).toHaveCount(0);
});

test('a clean pick-up: nothing to look at, Approve and close, then the note for mHelp', async ({page, context}, info) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  const {frame, w, id} = await open(page, {clean: true});
  const card = home(frame).locator('[data-card="job:' + id + '"]');
  await expect(card).toBeVisible({timeout: 20000});
  await expect(card.locator('.crg-tag')).toHaveCount(0);
  await card.getByRole('button', {name: 'Review', exact: true}).click();
  const review = frame.getByRole('dialog', {name: 'Review this job', exact: true});
  await expect(review.locator('.fjr-big')).toHaveText('All 7 are in.');
  await expect(review.locator('.fjr-verdict')).toContainText('Nothing was skipped, and every number matches what COS expected.');
  await expect(review.locator('.fjr-gear .fjr-red')).toHaveCount(0);
  await review.getByRole('button', {name: 'Approve and close', exact: true}).click();
  await expect(review.getByRole('status').last()).toHaveText('Approved and closed in COS.');
  expect((await w.store.job(id)).status).toBe('approved');
  // What he pastes into mHelp: the equipment, each step with its time, the photos, who approved.
  const note = review.locator('pre');
  await expect(note).toContainText('EQUIPMENT TAKEN: Spotter 901, SOLAR STAND 902, 2 solar panels, 2 batteries, 1 power cord.');
  await expect(note).toContainText('Photos: https://drive.google.com/drive/folders/');
  await expect(note).toContainText('approved in COS by Synthetic Owner');
  await shot(page, 'owner-3-approved', info);
  await review.getByRole('button', {name: 'Copy for mHelp', exact: true}).click();
  await expect(review.getByRole('status').last()).toContainText(/Copied|Could not copy/);
  await review.getByRole('button', {name: 'Close', exact: true}).click();
  await expect(review).toHaveCount(0);
  // It has left the list of things waiting on him.
  await expect(home(frame).locator('[data-card="job:' + id + '"]')).toHaveCount(0);
});

test('a tech asked for help on a job: it waits on Home, and the answer goes back from the review', async ({page}) => {
  const {frame, w, id} = await open(page, {ask: 'The customer wants to keep the stand. Is that OK?'});
  const card = home(frame).locator('[data-card^="ask:"]');
  await expect(card).toBeVisible({timeout: 20000});
  await expect(card.locator('h3')).toHaveText('Alex Tech asks for help');
  await expect(card).toContainText('"The customer wants to keep the stand. Is that OK?"');
  expect(await card.evaluate(x => x.closest('section')?.getAttribute('data-group'))).toBe('you');
  await card.getByRole('button', {name: 'Answer', exact: true}).click();
  const review = frame.getByRole('dialog', {name: 'Review this job', exact: true});
  await review.getByRole('button', {name: 'Send answer', exact: true}).click();
  await expect(review.getByRole('alert')).toHaveText('Write your answer to the tech.');
  await review.getByLabel('Answer Alex').fill('Yes. Leave the stand and note it.');
  await review.getByRole('button', {name: 'Send answer', exact: true}).click();
  await expect(review.getByRole('status').last()).toHaveText('Answer sent. Alex sees it on the job.');
  expect(w.t.asks[0].answer).toBe('Yes. Leave the stand and note it.');
  await review.getByRole('button', {name: 'Close', exact: true}).click();
  await expect(home(frame).locator('[data-card^="ask:"]')).toHaveCount(0);
});
