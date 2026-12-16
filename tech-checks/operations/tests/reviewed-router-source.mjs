import assert from 'node:assert/strict';

// Reverse only the exact router deltas reviewed in #837 and #839.
// The original preservation checksums remain the final authority.
function one(source, from, to, message){
 const pieces=source.split(from);
 assert.equal(pieces.length,2,message);
 return pieces.join(to);
}
const bookmarkCase="test('router bookmark opens the verified IT workspace on phones and desktops',async({page})=>{\n  const {frame,state}=await mount(page,options({deepLink:'?routerView=1'}));\n  await expect(frame.getByRole('region',{name:'InHand Routers workspace'})).toBeVisible();\n  expect(await frame.locator('body').evaluate(()=>location.hash)).toBe('#inhand-routers');\n  expect(await page.evaluate(()=>window.fixtureTokens)).toBeGreaterThan(0);\n  await expect.poll(()=>state.calls.some(call=>call.path==='/api/routers')).toBe(true);\n  await assertReadBoundary(page,state);\n  if(page.viewportSize().width<=900){\n    const nav=page.getByRole('navigation',{name:'IT daily views'});\n    await nav.getByRole('button',{name:'Check out / check in'}).click();\n    await expect(page.locator('#cosITDailyFrame')).toHaveCount(0);\n    await nav.getByRole('button',{name:'Fleet map & troubleshooting'}).click();\n    await expect(page.locator('#cosITDailyFrame')).toHaveAttribute('src',/mode=fleet.*#fleet-dashboard$/);\n  }\n});\n\n";
const currentHeader="      {active!=='Today'&&active!=='IT Dashboard'&&active!=='Fleet Dashboard'&&active!=='InHand Routers'&&(active!=='Camera Health'||route.diagnostics)&&!route.createType&&<header className='command-page-header'><div><label>{active==='Fleet Dashboard'?'FIELD ASSET LOCATION':active==='Daily Board'?'DAILY OPERATIONS':'COS OPERATIONS'}</label><h1>{label(active)}</h1><p>{descriptions[active]||'Open this existing Operations workspace in AppDeploy.'}</p></div></header>}\n";
const priorHeader="      {active!=='Today'&&active!=='IT Dashboard'&&active!=='Fleet Dashboard'&&(active!=='Camera Health'||route.diagnostics)&&!route.createType&&<header className='command-page-header'><div><label>{active==='Fleet Dashboard'?'FIELD ASSET LOCATION':active==='Daily Board'?'DAILY OPERATIONS':'COS OPERATIONS'}</label><h1>{label(active)}</h1><p>{descriptions[active]||'Open this existing Operations workspace in AppDeploy.'}</p></div></header>}\n";
const nextDescription="  'Victron VRM':'Battery, solar and power dashboards for the connected Victron fleet.',\n";
const routerDescription="  'InHand Routers':'Router inventory, IP addresses and timestamped management-port observations.',\n";
export function beforeReviewedRouterBookmark(source){
 return one(source,bookmarkCase,'','it-daily-mode.browser.spec.mjs: exact count-trust candidate (reviewed #837 bookmark case)');
}
export function beforeReviewedRouterHeader(source){
 const why='App.tsx: exact COS-look candidate (reviewed #839 router header)';
 return one(one(source,currentHeader,priorHeader,why),nextDescription,routerDescription+nextDescription,why);
}
