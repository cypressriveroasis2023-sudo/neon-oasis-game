import test from 'node:test';
import assert from 'node:assert/strict';
import {checkoutSimRule,transferPurposeForIntent} from '../../transfers/checkout-sim-policy.js';

test('truck stock may leave without a SIM; optional supplied SIM keeps checks',()=>{
 assert.deepEqual(checkoutSimRule('truck_replenishment',{}),{sims:[],skipChecks:true});
 assert.deepEqual(checkoutSimRule('truck_replenishment',{simText:'00123'}),{sims:['00123'],skipChecks:false});
});
test('new installs require a real non-placeholder SIM, preserving leading zeroes',()=>{
 assert.match(checkoutSimRule('installation',{simText:'N/A\nunknown\nNONE'}).error,/Enter the SIM/);
 assert.deepEqual(checkoutSimRule('installation',{simText:'00123'}),{sims:['00123'],skipChecks:false});
});
test('swap requires explicit Yes or No and only Yes requires a SIM',()=>{
 assert.equal(checkoutSimRule('swap',{simText:'00123'}).field,'simIncluded');
 assert.equal(checkoutSimRule('swap',{simIncluded:true}).field,'simText');
 assert.deepEqual(checkoutSimRule('swap',{simIncluded:false}),{sims:[],skipChecks:true});
 assert.ok(checkoutSimRule('swap',{simIncluded:false,simText:'00123'}).error);
 assert.deepEqual(checkoutSimRule('swap',{simIncluded:true,simText:'00123'}),{sims:['00123'],skipChecks:false});
 assert.equal(transferPurposeForIntent('swap'),'installation');
});
