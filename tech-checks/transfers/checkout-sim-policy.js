// "Swap" is a checkout intent; it keeps the existing field-handoff custody path.
export const CHECKOUT_INTENT = Object.freeze({
 truck_replenishment:'Service truck stock',installation:'New install',swap:'Swap a unit'
});
export const SIM_CHECKS = Object.freeze(['delivery_sim_ok','helios_router_sim_ok']);
export const transferPurposeForIntent = intent=>intent==='swap'?'installation':intent;
export const simLines = text=>String(text??'').split(/\r?\n/).map(s=>s.trim()).filter(s=>{
 const clean=s.toUpperCase().replace(/[^A-Z0-9]/g,'');
 return clean&&!['NA','NONE','N','NOSIM','UNKNOWN','TBD'].includes(clean);
});
export function checkoutSimRule(intent, item){
 const sims=simLines(item.simText);
 if(intent==='swap'&&typeof item.simIncluded!=='boolean')return {sims,skipChecks:true,error:'Choose Yes or No for the swap SIM.',field:'simIncluded'};
 if(intent==='swap'&&item.simIncluded===false)return sims.length
  ? {sims,skipChecks:true,error:'Remove the SIM numbers or choose Yes.',field:'simText'}
  : {sims:[],skipChecks:true};
 if((intent==='installation'||intent==='swap')&&!sims.length)return {sims,skipChecks:false,error:'Enter the SIM number before continuing.',field:'simText'};
 return {sims,skipChecks:intent==='truck_replenishment'&&!sims.length};
}
