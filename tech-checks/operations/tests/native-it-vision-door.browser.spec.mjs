import {test,expect} from '@playwright/test';
import {mountFleet} from './fleet-dashboard-fixtures.mjs';

// A verified native IT actor has a Vision door after the floating orb was retired.
// A synthetic parent checks the existing same-origin handoff, with no external connection.
for(const verified of [true,false])test('native IT Vision door · '+(verified?'verified':'unverified'),async({page})=>{
  const {app}=await mountFleet(page,true,{hash:'',...(verified?{productionTechnicianUserId:'00000000-0000-4000-8000-000000000010'}:{})});
  if(page.viewportSize().width<=700)await app.getByRole('button',{name:'More',exact:true}).click();
  const door=app.locator('.company-sidebar-actions').getByRole('button',{name:'Vision',exact:true});
  if(verified){
   await expect(door).toBeVisible();
   await page.evaluate(()=>{window.visionHandoffs=0;window.addEventListener('message',e=>{if(e.origin===location.origin&&e.data?.type==='COS_ASK_VISION_OPEN'){window.visionHandoffs++;e.source.postMessage({type:'COS_ASK_VISION_OPENED',ok:true},location.origin);}});});
   await door.click();await expect.poll(()=>page.evaluate(()=>window.visionHandoffs)).toBe(1);
  }else await expect(door).toHaveCount(0);
});
