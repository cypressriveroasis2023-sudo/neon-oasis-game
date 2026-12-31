import {test,expect} from '@playwright/test';
import {mountFleet} from './fleet-dashboard-fixtures.mjs';

// Complete compiled App with the existing synthetic saved-read fixture.
// Foreign requests are intercepted/blocked by mountFleet; no real account is used.
const safe=state=>{expect(state.errors).toEqual([]);expect(state.calls.every(call=>call.method==='GET')).toBe(true);};
const route=app=>app.locator('body').evaluate(()=>location.hash);
const menu=app=>app.getByRole('dialog',{name:'Operations navigation',exact:true});

// 31 Dec 2026: the Owner's menu is a tray across the top at every width (James: "tabs to be in a tray at the top so i dont
// hsve to go to more"). The side menu's Equipment shortcuts are still in the page for an IT sign-in but are not drawn for the
// Owner: Routers and Power are tabs in the tray, and Camera Health and the Unit Tracker are in All tools, one tap further.
test('Owner equipment tools are in the tray: Routers and Power are tabs, the rest are in All tools',async({page})=>{
 const {app,state}=await mountFleet(page);
 await expect(app.getByRole('navigation',{name:'Equipment shortcuts',exact:true})).toBeHidden();
 const tray=app.getByRole('navigation',{name:'COS tray',exact:true});
 for(const [label,hash] of [['Routers','#inhand-routers'],['Power','#victron-vrm']]){
  const button=tray.getByRole('button',{name:label,exact:true});
  await button.click();
  await expect.poll(()=>route(app)).toBe(hash);
  await expect(button).toHaveAttribute('aria-current','page');
 }
 for(const [label,hash] of [['Camera Health','#camera-health'],[/Unit Tracker$/,'#unit-tracker']]){
  await app.getByRole('button',{name:'All tools',exact:true}).click();
  const tools=app.getByRole('dialog',{name:'All tools',exact:true});
  await expect(tools).toBeVisible();
  await tools.getByRole('button',{name:label,exact:typeof label==='string'}).first().click();
  await expect(tools).toHaveCount(0);
  await expect.poll(()=>route(app)).toBe(hash);
 }
 await expect(menu(app)).toHaveCount(0);
 safe(state);
});

test('Owner equipment shortcuts respect disabled tracker and power access',async({page})=>{
 const {app,state}=await mountFleet(page,false,{features:{unitTracker:false,vrmRead:false}});
 await expect(app.locator('.cos-owner-equipment-shortcuts button')).toHaveText(['Camera Health','InHand Routers']);
 // The tray follows the same access: no Power tab, and All tools does not offer the Unit Tracker.
 const tray=app.getByRole('navigation',{name:'COS tray',exact:true});
 await expect(tray.getByRole('button',{name:'Routers',exact:true})).toBeVisible();
 await expect(tray.getByRole('button',{name:'Power',exact:true})).toHaveCount(0);
 await app.getByRole('button',{name:'All tools',exact:true}).click();
 const tools=app.getByRole('dialog',{name:'All tools',exact:true});
 await expect(tools.getByRole('button',{name:'Camera Health',exact:true})).toBeVisible();
 await expect(tools.getByRole('button',{name:/Unit Tracker$/})).toHaveCount(0);
 safe(state);
});
