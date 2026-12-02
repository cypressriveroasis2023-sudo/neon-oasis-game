import {test,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mountServiceBasics} from './helpers/service-basics-fixture.mjs';
test('Service home uses the live inspection and return workflow with verified completion statuses', async ({page}) => {
 await page.setViewportSize({width:390,height:844});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await mountServiceBasics(page);
 await page.evaluate(()=>{
   const src=TechCheckContext.db.rpc;
   window.workflow=[];
   addEventListener('techcheck:watchful-start',e=>workflow.push(e.detail));
   TechCheckContext.db.rpc=async(name,args)=>{
     if(name==='techcheck_ticketfree_context_v1')return {data:{version:1,actor_id:fixture.actor,role:'service',equipment:[],truck:[],pending_count:1,returns:[
       {family:'Spotter',unit_tag:'123',state:'checked_in',it_tech_name:'Fixture IT',received_at:'2026-12-02T12:30:00Z'},
       {family:'Helios',unit_tag:'014',state:'waiting_it',service_tech_name:'Fixture Service',submitted_at:'2026-12-02T12:40:00Z'}
     ]}};
     if(name==='ws_home_v1')return {data:{recent:[{unitLabel:'Fixture Camera Test',officeSignedBy:'Fixture IT',officeSignedAt:'2026-12-02T12:42:00Z'},{unitLabel:'Unverified camera job'}]}};
     return src(name,args);
   };
 });
 await page.addScriptTag({type:'module',url:'/tech-checks/start-here/host.js'});
 const panel=page.getByRole('region',{name:'Service Tech home'});
 await expect(panel).toBeVisible();
 await expect(panel.getByRole('heading',{name:'Before you leave'})).toBeVisible();
 await expect(panel.getByRole('button',{name:/Truck inspection.*Needs Completion/})).toBeVisible();
 await expect(panel.getByRole('button',{name:/Trailer inspection.*Needs Completion/})).toBeVisible();
 await expect(page.locator('#wlSvcHome .wl-service-action-list')).toBeHidden();
 await panel.getByRole('button',{name:/Truck inspection/}).click();
 await expect(page.locator('#wlInspection')).toBeVisible();
 await page.evaluate(async()=>{fixture.readiness.inspection_ready=true;fixture.morning={taking_trailer:false};await renderServiceHome()});
 await expect(panel.getByRole('button',{name:/Trailer inspection.*No Trailer Today/})).toBeVisible();
 await panel.getByRole('button',{name:/Swap a unit/}).click();
 await expect(page.getByRole('dialog').getByRole('heading',{name:'Record a swap'})).toBeVisible();
 await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click();
 await panel.getByRole('button',{name:/Field test/}).click();
 assert.deepEqual(await page.evaluate(()=>workflow.at(-1)),{find:''});
 await panel.getByRole('button',{name:/Test a returned unit/}).click();
 await expect(page.getByRole('dialog').getByRole('button',{name:/Spotter 123/})).toBeVisible();
 await expect(page.getByRole('dialog').getByText('Helios 014')).toHaveCount(0);
 await page.getByRole('dialog').getByRole('button',{name:/Spotter 123/}).click();
 assert.deepEqual(await page.evaluate(()=>workflow.at(-1)),{find:'Spotter 123'});
 await panel.getByRole('button',{name:/^Completed See saved/}).click();
 await expect(page.getByRole('dialog').getByText('Fixture Camera Test')).toBeVisible();
 await expect(page.getByRole('dialog').getByText('Unverified camera job')).toHaveCount(0);
 await expect(page.getByRole('dialog').getByText('Waiting for IT',{exact:true})).toBeVisible();
 await page.evaluate(()=>logout());
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await expect(panel).toHaveCount(0);
 assert.deepEqual(errors,[]);
});
