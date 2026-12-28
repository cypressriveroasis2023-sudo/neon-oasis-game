import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';

const read=name=>readFileSync(new URL('../../'+name,import.meta.url),'utf8');
const wizard=read('technician-wizard-owner-dashboard-v5.js');
// The badge's own rules, as the Tech Check page writes them.
const start=wizard.indexOf('.wl-tech-live-status{position:fixed');
const badge=wizard.slice(start,wizard.indexOf('`;',start));

// James, 28 Dec 2026: the Reconnecting badge sat over the Cameras tile on his phone.
test('the live badge stays off the COS screens and still says OFFLINE',async({page})=>{
  expect(start).toBeGreaterThan(0);
  expect(read('index.html')).toContain('operations-host.css?v=badge-off-tiles-20261228');
  await page.setContent(`<style>${badge}</style><style>${read('operations-host.css')}</style><div id="wlTechLiveStatus" class="wl-tech-live-status" style="position:fixed;top:62px;right:12px"><i></i><span>STATE</span></div>`);
  const el=page.locator('#wlTechLiveStatus');
  const show=(body,state)=>page.evaluate(([b,s])=>{document.body.className=b;document.getElementById('wlTechLiveStatus').className='wl-tech-live-status '+s;},[body,state]);
  for(const body of ['cos-operations-host','cos-it-board-full']){
    for(const state of ['live','reconnecting']){await show(body,state);await expect(el).toBeHidden();}
    await show(body,'offline');await expect(el).toBeVisible();
  }
  // On the Tech Check screens themselves nothing changes.
  for(const body of ['','cos-operations-legacy']) for(const state of ['live','reconnecting','offline']){await show(body,state);await expect(el).toBeVisible();}
});
