import {test,expect} from '@playwright/test';
import {auditDarkPresentation} from './dark-presentation-audit.mjs';

test('the Holiday gold gradient is checked at its lowest contrast, not ignored',async({page})=>{
 await page.route('**/*',route=>route.abort('blockedbyclient'));
 await page.setContent(`<style>body{background:#000}button.hcal-gold{background:linear-gradient(180deg,#f0dcae 0%,#d8bf8a 55%,#b99a5c 100%);color:#1b1408;font:14px sans-serif}</style><button class="hcal-gold">Gold action</button>`);
 const audit=()=>auditDarkPresentation(page.locator('body'));
 expect(await audit()).toEqual({checked:1,failures:[]});
 await page.locator('button').evaluate(e=>e.style.color='#d8bf8a');
 expect((await audit()).failures).toEqual([expect.objectContaining({contrast:1,text:'Gold action'})]);
 await page.locator('button').evaluate(e=>{e.style.color='#1b1408';e.style.background='linear-gradient(180deg, #000, #111)';});
 expect((await audit()).failures).toEqual([expect.objectContaining({text:'Gold action'})]);
});
