import {test, expect} from '@playwright/test';
import {mountFleet} from './fleet-dashboard-fixtures.mjs';

test('restricted IT cannot open Dispatch through the Team bookmark', async ({page}) => {
 const {app,state}=await mountFleet(page,true,{hash:'#dispatch-board'});
 await expect.poll(()=>app.locator('body').evaluate(()=>location.hash)).toBe('#fleet-dashboard');
 await expect(app.locator('.dispatch-schedule')).toHaveCount(0);
 await expect(app.getByRole('button',{name:'Open daily board'})).toHaveCount(0);
 expect(state.errors).toEqual([]);
 expect(state.calls.every(call=>call.method==='GET')).toBe(true);
});
