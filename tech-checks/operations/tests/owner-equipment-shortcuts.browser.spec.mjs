import {test,expect} from '@playwright/test';
import {mountFleet} from './fleet-dashboard-fixtures.mjs';
import {openWorkspace} from './navigation-helper.mjs';

// Complete compiled App with the existing synthetic saved-read fixture.
// Foreign requests are intercepted/blocked by mountFleet; no real account is used.
const safe=state=>{expect(state.errors).toEqual([]);expect(state.calls.every(call=>call.method==='GET')).toBe(true);};
const route=app=>app.locator('body').evaluate(()=>location.hash);
const menu=app=>app.getByRole('dialog',{name:'Operations navigation',exact:true});

// Existing Owner shortcut cases, kept separate from the pinned phone spec.
test('Owner equipment shortcuts are direct on desktop, with phone navigation unchanged',async({page})=>{
 const {app,state}=await mountFleet(page);
 const shortcuts=app.getByRole('navigation',{name:'Equipment shortcuts',exact:true});
 if(page.viewportSize().width<=700){
  await expect(shortcuts).toBeHidden();
  await openWorkspace(app,'Operations');
  await expect(menu(app)).toBeVisible();
  await expect(shortcuts).toBeHidden();
 }else{
  await expect(shortcuts.getByRole('button')).toHaveText(['Camera Health','InHand Routers','Victron Power','2027 Unit Tracker']);
  for(const [label,hash] of [['Camera Health','#camera-health'],['InHand Routers','#inhand-routers'],['Victron Power','#victron-vrm'],['2027 Unit Tracker','#unit-tracker']]){
   const button=shortcuts.getByRole('button',{name:label,exact:true});
   await button.click();
   await expect.poll(()=>route(app)).toBe(hash);
   await expect(button).toHaveAttribute('aria-current','page');
  }
 }
 safe(state);
});

test('Owner equipment shortcuts respect disabled tracker and power access',async({page})=>{
 const {app,state}=await mountFleet(page,false,{features:{unitTracker:false,vrmRead:false}});
 await expect(app.locator('.cos-owner-equipment-shortcuts button')).toHaveText(['Camera Health','InHand Routers']);
 safe(state);
});
