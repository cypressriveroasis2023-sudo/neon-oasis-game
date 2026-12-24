export const INTAKE_CHECKS = Object.freeze([
 ['physical_condition_ok','Physical condition'], ['accessories_ok','Accessories and mounting'],
 ['batteries_ok','Batteries'], ['sd_cards_ok','SD cards'],
 ['electronics_ok','Camera / electronics'], ['power_functions_ok','Power functions'],
]);
// The question each condition check asks, and the two answers (Pass / Problem), are the same words IT sees when a handed-over unit
// comes back through the handoff desk (transfers/model.js). A test holds the two together.
export const INTAKE_QUESTIONS = Object.freeze({
 physical_condition_ok:'Does the unit look OK? No damage?',
 accessories_ok:'Are the mounts and accessories all there?',
 batteries_ok:'Are the batteries OK?',
 sd_cards_ok:'Are the SD cards OK?',
 electronics_ok:'Do the camera and electronics work?',
 power_functions_ok:'Does it power on and run?',
});
export const INTAKE_HINTS = Object.freeze({
 batteries_ok:'No batteries with this unit? Tap Pass.',
 sd_cards_ok:'No SD cards in this unit? Tap Pass.',
});
export const stateLabel = state => ({waiting_it:'Waiting for IT',checked_in:'Checked in — Ready inventory',repair:'Checked in — Needs repair',identity_review:'Received — Unit ID review'}[state] || 'Status unavailable');
export function validateContext(value, actor, role) {
 if (value?.version!==1 || value.actor_id!==actor || value.role!==role || !Array.isArray(value.truck) || !Array.isArray(value.equipment) || !Array.isArray(value.returns) || !Number.isInteger(value.pending_count)) throw new Error('Return information could not be verified. Refresh before continuing.');
 return value;
}
export function assertIntake({received,disposition,checks,notes,needsReview=false}) {
 if(received!==true)throw new Error('Confirm that IT has physically received this unit.');
 if(needsReview&&disposition!=='review')throw new Error('This unit needs identity verification and cannot be marked Ready.');
 if(!(needsReview?['review']:['ready','repair']).includes(disposition))throw new Error('Choose Ready inventory or Needs repair.');
 if(INTAKE_CHECKS.some(([key])=>typeof checks?.[key]!=='boolean'))throw new Error('Answer all six condition checks.');
 if(disposition==='ready'&&INTAKE_CHECKS.some(([key])=>checks[key]!==true))throw new Error('A failed check must go to repair, not Ready inventory.');
 if(disposition==='repair'&&!String(notes||'').trim())throw new Error('Describe the problem before sending the unit to repair.');
}
export function freshDraft(kind,returnId=null) {
 return {id:crypto.randomUUID(),kind,returnId,returnedKey:'',usedKey:'',notes:'',photos:[],received:false,disposition:'',checks:{},request:null};
}
