import { expect } from '@playwright/test';

// Test navigation only: normal clicks and browser Back; never route injection.
// 31 Dec 2026: the Owner's menu is a tray across the top at every width (James: "tabs to be in a tray at the top so i dont
// hsve to go to more"). Where the tray is on the page these helpers walk it: its tabs are the primary destinations and
// its All tools panel is what More was. A shell without the tray (an IT sign-in) is walked as before.
const trayOf=frame=>frame.getByRole('navigation',{name:'COS tray',exact:true});
export const hasTray=async frame=>Boolean(await trayOf(frame).count());
export async function primaryNav(frame) {
  if(await hasTray(frame))return trayOf(frame);
  const mobile=await frame.locator('body').evaluate(()=>innerWidth<=700);
  return frame.getByRole('navigation',{name:mobile?'Mobile Operations navigation':'COS Operations',exact:true});
}
export async function expectApprovedAreas(frame) {
  const nav=await primaryNav(frame);
  await expect(nav).toBeVisible();
  if(await hasTray(frame)){
    // Home is first and cannot be taken out; the rest are the pins a new device starts with, less any this sign-in may not open.
    const tabs=nav.getByRole('button');
    await expect(tabs.first()).toHaveText(/^Home/);
    for(const name of ['Fleet','Tech Check','Team'])await expect(nav.getByRole('button',{name,exact:true})).toBeVisible();
    await expect(frame.getByRole('button',{name:'All tools',exact:true})).toBeVisible();
    for(const name of ['COS Operations','Mobile Operations navigation'])await expect(frame.getByRole('navigation',{name,exact:true})).toBeHidden();
    await expect(frame.locator('.company-utility-bar .operations-open-menu')).toHaveCount(0);
    return nav;
  }
  // 6 Dec 2026: the phone bar adds Power (Victron) after Tech Check for someone who may read Victron.
  // 18 Dec 2026: the approved Vision shortcut sits before Fleet.
  const names=['Vision','Fleet','Boards','Tech Check','Team','More'];
  // 23 Dec 2026: the menu is drawn in capitals by CSS (robot lettering), so the words as written are read, not as drawn.
  await expect.poll(async()=>(await nav.getByRole('button').allTextContents()).map(t=>t.trim()).filter(t=>t!=='Power')).toEqual(names);
  for(const name of names)await expect(nav.getByRole('button',{name,exact:true})).toBeVisible();
  await expect(frame.locator('.company-utility-bar .operations-open-menu')).toHaveCount(0);
  return nav;
}
export async function openApprovedMore(frame) {
  const mobile=await frame.locator('body').evaluate(()=>innerWidth<=700);
  const priorHash=await frame.locator('body').evaluate(()=>location.hash);
  if(await hasTray(frame)){
    // All tools opens over the page at every width; the page underneath, and its address, stay where they were.
    const more=frame.getByRole('button',{name:'All tools',exact:true});
    await more.click();
    const dialog=frame.getByRole('dialog',{name:'All tools',exact:true});
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('searchbox',{name:'Find a tool',exact:true})).toBeFocused();
    expect(await frame.locator('body').evaluate(()=>location.hash)).toBe(priorHash);
    return {mobile,priorHash,more,dialog,tools:dialog,tray:true};
  }
  const more=(await primaryNav(frame)).getByRole('button',{name:'More',exact:true});
  await more.click();
  const dialog=frame.getByRole('dialog',{name:'Operations navigation'});
  const tools=mobile?dialog.locator('.cos-approved-tools'):frame.locator('main .cos-approved-tools');
  await expect(tools).toBeVisible();
  if(mobile){
    await expect(dialog).toHaveCount(1);
    await expect(dialog.getByRole('button',{name:'Close menu'})).toBeFocused();
    await expect(dialog.locator('.operations-area-nav:visible')).toHaveCount(0);
    expect(await frame.locator('body').evaluate(()=>location.hash)).toBe(priorHash);
  }else{
    await expect(dialog).toHaveCount(0);
    expect(await frame.locator('body').evaluate(()=>location.hash)).toBe('#operations');
  }
  return {mobile,priorHash,more,dialog,tools};
}
export async function dismissApprovedMore(frame,opened) {
  if(opened.tray){
    await opened.dialog.getByRole('searchbox',{name:'Find a tool',exact:true}).press('Escape');
    await expect(opened.dialog).toHaveCount(0);
    await expect(opened.more).toBeFocused();
    await expect.poll(()=>frame.locator('body').evaluate(()=>location.hash)).toBe(opened.priorHash);
    return;
  }
  if(opened.mobile){
    await opened.dialog.getByRole('button',{name:'Close menu'}).press('Escape');
    await expect(opened.dialog).toHaveCount(0);
    await expect(opened.more).toBeFocused();
  }else{
    await frame.locator('body').evaluate(()=>history.back());
  }
  await expect.poll(()=>frame.locator('body').evaluate(()=>location.hash)).toBe(opened.priorHash);
}
export async function openCheckManagement(frame) {
  const group=frame.getByRole('region',{name:'Tech Check workspaces'}).locator('details').filter({has:frame.locator('summary').filter({hasText:/^Manage Tech Checks$/})});
  if(await group.getAttribute('open')===null)await group.locator('summary').click();
  await expect(group).toHaveAttribute('open','');
}
