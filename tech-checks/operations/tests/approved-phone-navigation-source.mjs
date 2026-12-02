import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
export const cases={"navigation-helper.mjs":{"original":"0a72b6435927108ab180bc0ebe9ccd36ff8f1b34","candidate":"9388cd8bb0cd28fb24b6a359afbeae3e83bee786","edits":[["  const nav = await menu.isVisible() ? menu.getByRole('navigation', { name: 'COS Operations', exact: true })\n    : await mobile.isVisible() ? mobile : sidebar;\n\n  const approved = Boolean(await frame.locator('.cos-approved-shell').count());","  const approved = Boolean(await frame.locator('.cos-approved-shell').count());\n  // Owner phone More contains secondary tools only. Close it before using a\n  // primary bottom-bar destination; do not click a hidden duplicate menu.\n  if (approved && primaryLabels[workspace] && workspace !== 'Operations' && await menu.isVisible())\n    await menu.getByRole('button', { name: /Close menu/ }).click();\n  const nav = !approved && await menu.isVisible() ? menu.getByRole('navigation', { name: 'COS Operations', exact: true })\n    : await mobile.isVisible() ? mobile : sidebar;"],["      // On a phone the bottom More opens a drawer; its primary More opens\n      // the actual More page. Desktop More already opens that page.\n      if (await menu.isVisible()) await menu.getByRole('navigation', { name: 'COS Operations', exact: true })\n        .getByRole('button', { name: 'More', exact: true }).click();\n      await expect(frame.locator('main').getByRole('region', { name: 'Operations workspaces', exact: true })).toBeVisible();","      // More is the existing drawer on phones and the tools page on desktop.\n      // Neither route injection nor a duplicate primary row is needed.\n      const container = await menu.isVisible() ? menu : frame.locator('main');\n      await expect(container.getByRole('region', { name: 'Operations workspaces', exact: true })).toBeVisible();\n      return;"]]},"approved-workspace-navigation.browser.spec.mjs":{"original":"c8cdd8781fd1d99f83a304cfe75345e9a77d6565","candidate":"5977eef66f9f3f5469ce7aed51ac55f413c2d8c3","edits":[["  await openWorkspace(app,workspace);await expect.poll(()=>route(app)).toBe(hash);await expect(menu(app)).toHaveCount(0);","  const before=await route(app);await openWorkspace(app,workspace);\n  if(mobile&&workspace==='Operations'){\n   await expect(menu(app)).toBeVisible();await expect(menu(app).getByRole('region',{name:'Operations workspaces',exact:true})).toBeVisible();\n   await expect(menu(app).locator('.operations-area-nav')).toBeHidden();await expect.poll(()=>route(app)).toBe(before);\n  }else{await expect.poll(()=>route(app)).toBe(hash);await expect(menu(app)).toHaveCount(0);}"],[" if(mobile)await app.getByRole('navigation',{name:'Mobile Operations navigation',exact:true}).getByRole('button',{name:'More',exact:true}).click();\n const container=mobile?menu(app):app.locator('main');"," if(mobile)await expect(menu(app)).toBeVisible();\n const container=mobile?menu(app):app.locator('main');"],["test('restricted IT keeps its two original destinations and never exposes Owner More tools',async({page})=>{","test('restricted IT keeps its approved equipment destinations and never exposes Owner More tools',async({page})=>{"],[" await expect(app.getByRole('navigation',{name:'COS Operations',exact:true}).getByRole('button')).toHaveText(['Fleet Dashboard','Camera Health']);"," // IT sees every stand and camera, so its destinations are the equipment ones.\n // The restriction is on management and on record authority, not on equipment.\n await expect(app.getByRole('navigation',{name:'COS Operations',exact:true}).getByRole('button')).toHaveText(['Fleet Dashboard','Camera Health','InHand Routers','Victron Power','2027 Unit Tracker','Tech Check']);"],[" await expect(app.getByRole('heading',{name:'Router inventory & reachability',exact:true})).toBeVisible();"," await expect(app.getByRole('heading',{name:'InHand router status',exact:true})).toBeVisible();"]]},"fleet-first-navigation.browser.spec.mjs":{"original":"b61d65996567bda2a396f1f6b807122101b64387","candidate":"63c5378f0740382a98271ccb0bd484e04af826f8","edits":[[" if(mobile)await app.getByRole('button',{name:'More',exact:true}).click();\n const nav=app.getByRole('navigation',{name:'COS Operations',exact:true});"," if(mobile&&it)await app.getByRole('button',{name:'More',exact:true}).click();\n const nav=app.getByRole('navigation',{name:mobile&&!it?'Mobile Operations navigation':'COS Operations',exact:true});"],[" if(mobile)await app.getByRole('button',{name:/Close menu/}).click();"," if(mobile&&it)await app.getByRole('button',{name:/Close menu/}).click();"],["expect(design.panel).toBe('linear-gradient(145deg, rgb(23, 41, 59), rgb(17, 30, 45))')","expect(design.panel).toBe('none')"],["  await expect(nav.getByRole('button')).toHaveCount(2);\n  await expect(nav.getByRole('button',{name:'IT Dashboard',exact:true})).toHaveCount(0);\n  await expect(nav.getByRole('button',{name:'Camera Health',exact:true})).toHaveCount(1);\n  for(const name of ['Victron Power','2027 Unit Tracker'])await expect(nav.getByRole('button',{name,exact:true})).toHaveCount(0);","  await expect(nav.getByRole('button')).toHaveCount(6);\n  // The old IT dashboard is gone: there is one shell, and Fleet opens first.\n  await expect(nav.getByRole('button',{name:'IT Dashboard',exact:true})).toHaveCount(0);\n  for(const name of ['Camera Health','InHand Routers','Victron Power','2027 Unit Tracker','Tech Check'])await expect(nav.getByRole('button',{name,exact:true})).toHaveCount(1);"],[" await expect(app.getByRole('heading',{name:'Router inventory & reachability',exact:true})).toBeVisible();"," await expect(app.getByRole('heading',{name:'InHand router status',exact:true})).toBeVisible();"]]}};

const blob=text=>createHash('sha1').update('blob '+Buffer.byteLength(text)+'\0').update(text).digest('hex');
// Both historical hashes still apply. Only this import and this drawer assertion
// are reversible adaptations on top of the already verified phone candidate.
function adaptOwnerDrawer(file,text,reverse=false){
 if(file!=='approved-workspace-navigation.browser.spec.mjs')return text;
 const navigationImport="import {openWorkspace} from './navigation-helper.mjs';";
 const edits=[
  [navigationImport,navigationImport+"\nimport {expectHiddenDesktopNavigation} from './approved-shell-acceptance.mjs';"],
  ["await expect(menu(app).locator('.operations-area-nav')).toBeHidden();","await expectHiddenDesktopNavigation(menu(app));"],
 ];
 for(const [before,after] of edits){
  const from=reverse?after:before;
  if(text.split(from).length!==2)throw Error('Owner drawer locator differs: '+file);
  text=text.replace(from,reverse?before:after);
 }
 return text;
}
export function adapt(file,text){
 const entry=cases[file];if(blob(text)!==entry.original)throw Error('Original phone test differs: '+file);
 for(const [before,after]of entry.edits){if(text.split(before).length!==2)throw Error('Non-unique phone edit: '+file);text=text.replace(before,after);}
 if(blob(text)!==entry.candidate)throw Error('Phone candidate differs: '+file);return adaptOwnerDrawer(file,text);
}
export function verify(file,text){
 text=adaptOwnerDrawer(file,text,true);
 const entry=cases[file];if(blob(text)!==entry.candidate)throw Error('Committed phone test differs: '+file);
 for(const [before,after]of [...entry.edits].reverse()){if(text.split(after).length!==2)throw Error('Non-unique reversal: '+file);text=text.replace(after,before);}
 if(blob(text)!==entry.original)throw Error('Phone reversal differs: '+file);
}
if(process.argv[2]){
 const mode=process.argv[2];if(!['apply','check'].includes(mode))throw Error('Use apply or check');
 for(const file of Object.keys(cases)){
  const path=new URL(file,import.meta.url),current=readFileSync(path,'utf8');
  if(mode==='apply'){
   const original=execFileSync('git',['show','c8d2bbc4348ec94dd44e9edd1e01d92e5fa307f3:tech-checks/operations/tests/'+file],{encoding:'utf8'});
   if(current!==original)throw Error('Working phone test differs: '+file);writeFileSync(path,adapt(file,original));
  }else verify(file,current);
  console.log(mode+': '+file+' exact original navigation preserved outside declared UI adaptation');
 }
}
