import {test, expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';

test('each NO on the inspection is kept once, and the fix is noted', async ({page}) => {
  const code = await readFile(new URL('../../start-here/inspection-no.js', import.meta.url), 'utf8');
  await page.route('http://cos.test/**', r => r.fulfill({contentType: 'text/html', body: '<!doctype html><div id="wlInspection"><div class="qtext">No visible fluid leaks</div><button data-wl-answer="fail">NO</button><button data-wl-answer="pass">YES</button></div>'}));
  await page.goto('http://cos.test/');
  await page.evaluate(() => { window.calls = []; window.TechCheckContext = {getSession: () => ({user: {id: 't1'}}), getRole: () => 'service', db: {rpc: async (n, a) => { window.calls.push([n, a.p_item, a.p_said_no]); return {error: null}; }}}; });
  await page.addScriptTag({content: code, type: 'module'});
  for (const name of ['YES', 'NO', 'NO', 'YES']) await page.getByRole('button', {name}).click();
  await expect.poll(() => page.evaluate(() => window.calls)).toEqual([['inspection_no_v1', 'No visible fluid leaks', true], ['inspection_no_v1', 'No visible fluid leaks', false]]);
});
