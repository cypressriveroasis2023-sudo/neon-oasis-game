import {test,expect} from '@playwright/test';
import {mountFleet} from './fleet-dashboard-fixtures.mjs';
import {openWorkspace} from './navigation-helper.mjs';

// Complete compiled App with the existing synthetic saved-read fixture.
// Foreign requests are intercepted/blocked by mountFleet; no real account is used.
const safe=state=>{expect(state.errors).toEqual([]);expect(state.calls.every(call=>call.method==='GET')).toBe(true);};
const route=app=>app.locator('body').evaluate(()=>location.hash);
const menu=app=>app.getByRole('dialog',{name:'Operations navigation',exact:true});

test('all five approved Owner destinations remain reachable by visible navigation',async({page})=>{
 const {app,state}=await mountFleet(page);
 const mobile=page.viewportSize().width<=700;
 // 31 Dec 2026: the Owner's tabs are a tray across the top at every width (James: "tabs to be in a tray at the top so i dont
 // hsve to go to more"). Home is first; the old side menu and phone bar are not shown to the Owner. All tools holds the rest.
 const tray=app.getByRole('navigation',{name:'COS tray',exact:true});
 await expect(tray.getByRole('button')).toHaveText([/^Home/,'Fleet','Tech Check','Jobs','Holidays','Routers','Power','Text','Team']);
 for(const name of ['COS Operations','Mobile Operations navigation'])await expect(app.getByRole('navigation',{name,exact:true})).toBeHidden();
 {const power=tray.getByRole('button',{name:'Power',exact:true});await power.click();await expect.poll(()=>route(app)).toBe('#victron-vrm');await expect(power).toHaveAttribute('aria-current','page');await expect(tray.getByRole('button',{name:'Fleet',exact:true})).not.toHaveAttribute('aria-current','page');}
 const tools=app.getByRole('dialog',{name:'All tools',exact:true});
 for(const [workspace,hash] of [['Daily Board','#daily-board'],['Tech Check','#tech-check'],['Team','#team'],['Home','#home'],['Operations',''],['Field Map','#fleet-dashboard']]){
  const before=await route(app);await openWorkspace(app,workspace);
  if(workspace==='Operations'){await expect(tools).toBeVisible();await expect(tools.getByRole('searchbox',{name:'Find a tool',exact:true})).toBeVisible();await expect.poll(()=>route(app)).toBe(before);}
  else{await expect.poll(()=>route(app)).toBe(hash);await expect(tools).toHaveCount(0);}
 }
 await expect(app.getByRole('region',{name:'COS Fleet Dashboard',exact:true})).toBeVisible();safe(state);
});

// (The old side-menu walk for the Owner was replaced by the tray walk above, 31 Dec 2026.)
test('existing power and router tools open through More and keep their real saved-read routes',async({page})=>{
 const {app,state}=await mountFleet(page);
 await openWorkspace(app,'Victron VRM');await expect.poll(()=>route(app)).toBe('#victron-vrm');
 await expect(app.getByRole('heading',{name:'Helios power monitoring',exact:true})).toBeVisible();
 await openWorkspace(app,'InHand Routers');await expect.poll(()=>route(app)).toBe('#inhand-routers');
 await expect(app.getByRole('heading',{name:'InHand router status',exact:true})).toBeVisible();
 await openWorkspace(app,'Camera Health');await expect.poll(()=>route(app)).toBe('#camera-health');
 await expect(app.getByRole('region',{name:'COS Fleet Dashboard',exact:true})).toBeVisible();safe(state);
});

test('an already open phone menu and stale search do not hide the next destination',async({page})=>{
 const {app,state}=await mountFleet(page);const mobile=page.viewportSize().width<=700;
 await openWorkspace(app,'Operations');
 // 31 Dec 2026: All tools is the tray's own panel at every width.
 const container=app.getByRole('dialog',{name:'All tools',exact:true});await expect(container).toBeVisible();void mobile;
 await container.getByRole('searchbox',{name:'Find a tool',exact:true}).fill('no-such-tool');
 await expect(container.getByRole('status')).toContainText('No tool matches');
 await openWorkspace(app,'Victron VRM');await expect.poll(()=>route(app)).toBe('#victron-vrm');
 await expect(menu(app)).toHaveCount(0);await expect(app.getByRole('dialog',{name:'All tools',exact:true})).toHaveCount(0);await expect(app.locator('main')).not.toHaveAttribute('inert','');safe(state);
});

test('restricted IT keeps its approved equipment destinations and never exposes Owner More tools',async({page})=>{
 const {app,state}=await mountFleet(page,true);
 await openWorkspace(app,'Camera Health');await expect.poll(()=>route(app)).toBe('#camera-health');
 await openWorkspace(app,'Field Map');await expect.poll(()=>route(app)).toBe('#fleet-dashboard');
 await expect(app.locator('.cos-approved-shell')).toHaveCount(0);
 await expect(app.getByRole('region',{name:'Operations workspaces',exact:true})).toHaveCount(0);
 await expect(app.getByRole('searchbox',{name:'Find a tool',exact:true})).toHaveCount(0);
 const mobile=page.viewportSize().width<=700;
 if(mobile)await app.getByRole('navigation',{name:'Mobile Operations navigation',exact:true}).getByRole('button',{name:'More',exact:true}).click();
 // IT sees every stand and camera, so its destinations are the equipment ones, and since 23 Dec 2026
 // the COS Board as well (James: COS on Victor's phone "like mine minus the owner app controls").
 // The restriction is on management and on record authority, not on equipment or the board.
 // 1 Jan 2027: My day comes first, the tech's own list for the day (James: "they can see what they need to do").
 await expect(app.getByRole('navigation',{name:'COS Operations',exact:true}).getByRole('button')).toHaveText(['My day','Fleet Dashboard','COS Board','Camera Health','InHand Routers','Victron Power','2027 Unit Tracker','Tech Check']);
 if(mobile)await menu(app).getByRole('button',{name:/Close menu/}).click();safe(state);
});


test('requesting the already open power page preserves selection and adds no saved read',async({page})=>{
 const {app,state}=await mountFleet(page);
 await openWorkspace(app,'Victron VRM');
 await expect(app.getByRole('navigation',{name:'Helios installations',exact:true}).getByRole('button')).toHaveCount(2);
 await app.getByRole('button',{name:'Next Helios unit',exact:true}).click();
 const selected=app.getByRole('definition').filter({hasText:/^\d+$/});await expect(selected).toHaveText('1011');
 const reads=state.calls.length;await openWorkspace(app,'Victron VRM');
 await expect(selected).toHaveText('1011');expect(state.calls.length).toBe(reads);safe(state);
});
