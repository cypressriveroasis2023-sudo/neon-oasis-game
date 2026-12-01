import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';

const src=name=>readFileSync(new URL('../../'+name,import.meta.url),'utf8');
const pageSource=src('index.html');
const header=pageSource.slice(pageSource.indexOf('<div class="mobileTop">'),pageSource.indexOf('<button id="cosOperationsTechReturn"'))
 .replace(/<div class="cos-vision-brand">.*?<\/div><\/div>/,'<div class="cos-vision-brand"><span class="cos-company-logo cos-static-eye"></span></div>');
const desk=src('cos-look/desk.css');
const previous=desk.slice(0,desk.indexOf('/* Desktop IT only:'));
const initial=pageSource.slice(0,pageSource.indexOf('</head>')).match(/<style>[\s\S]*?<\/style>/g).join('');
const styles=['styles.css','operations-host.css','vision-platform.css','company-host-theme.css','cos-eye-branding.css','service-basics-host.css','ticketfree-returns/style.css'].map(file=>src(file)).join('\n');
const shell=view=>`<meta name="viewport" content="width=device-width,initial-scale=1">${initial}<style>${styles}</style>
 <div id="appView" class="wrap">${header}<section id="view-${view}"><section id="cosITDailyHost"><button class="cos-ticketfree-launch">Returned by Service (0) — Check In</button><iframe id="cosITDailyFrame" title="Fleet Dashboard"></iframe></section></section></div>`;
for(const view of ['it','svc'])test('compact desktop IT chrome is scoped away from Service and the phone ('+view+')',async({page})=>{
 await page.route('**/*',route=>route.abort());
 await page.setContent(shell(view)+'<style id="layout">'+previous+'</style>');
 const top=page.locator('.mobileTop'), returns=page.getByRole('button',{name:/Returned by Service/});
 const measure=()=>page.evaluate(()=>[
  document.querySelector('.mobileTop').getBoundingClientRect().height,
  document.querySelector('.cos-ticketfree-launch').getBoundingClientRect().height,
  document.querySelector('#cosITDailyFrame').getBoundingClientRect().top,
 ]);
 const before=await measure();
 await page.locator('#layout').evaluate((node,css)=>{node.textContent=css;},desk);
 const after=await measure();
 if(view==='it'&&page.viewportSize().width>=901){
  expect(after[0]).toBeLessThanOrEqual(62);
  expect(after[0]).toBeLessThan(before[0]-15);
  expect(after[1]).toBeGreaterThanOrEqual(44);
  expect(after[2]).toBeLessThan(before[2]-28);
  await expect(top.getByRole('button',{name:'Refresh',exact:true})).toBeVisible();
  await expect(top.getByRole('button',{name:'Sign Out',exact:true})).toBeVisible();
  await expect(returns).toBeVisible();
  const noOverflow=await top.evaluate(el=>el.scrollWidth<=el.clientWidth);
  expect(noOverflow).toBe(true);
 }else expect(after).toEqual(before);
});
