// Existing environment flags retain their full effect. DB configuration is non-secret,
// owner-only, expiring and default OFF; explicit false is a kill switch, never overridden.
export type OwnerPilot = {active:boolean;db:boolean};
export async function ownerPilotConfig(env:(name:string)=>string|undefined,read:()=>Promise<unknown>):Promise<OwnerPilot>{
  const owner=env('COS_STAFF_OWNER_TEST_ENABLED');
  if(owner==='true')return {active:true,db:false};
  if(owner && owner!=='true')return {active:false,db:false};
  if(env('COS_STAFF_REPLIES_ENABLED')==='false'||env('COS_STAFF_INTAKE_ENABLED')==='false')return {active:false,db:false};
  const value=await read();
  if(typeof value!=='boolean')throw Error('Owner pilot configuration unavailable');
  return {active:value,db:value};
}
