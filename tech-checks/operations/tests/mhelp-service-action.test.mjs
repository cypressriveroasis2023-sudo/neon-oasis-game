import test from 'node:test';
import assert from 'node:assert/strict';
import {serviceActionEligible,serviceReceipt} from '../src/service-action.mjs';
const row={name:'Spotter Demo',productId:'101',place:'field',status:'down',identityVerified:true,countable:true};
test('only confirmed exact down field row and owner',()=>{assert.equal(serviceActionEligible(row,true),true);for(const change of [{status:'up'},{status:'unknown'},{place:'shop'},{productId:'name'},{identityVerified:false},{countable:false}])assert.equal(serviceActionEligible({...row,...change},true),false);assert.equal(serviceActionEligible(row,false),false)});
test('completion cannot be displayed without verified ticket number',()=>{const id='00000000-0000-4000-8000-000000000003';assert.equal(serviceReceipt({id,state:'created'}),null);assert.equal(serviceReceipt({id,state:'existing',number:'x'}),null);assert.equal(serviceReceipt({id,state:'created',number:'401'}).number,'401');assert.equal(serviceReceipt({id,state:'queued'}).number,null)});
