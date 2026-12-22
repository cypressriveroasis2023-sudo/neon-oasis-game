// Candidate: all cooperating COS settings writers acquire the same unit lease.
// Install database migration before deploying any consumer; never fail open.
export async function withHolidayWriterLock<T>(db:any,unit:string,write:()=>Promise<T>):Promise<T>{
  const token=crypto.randomUUID();
  const args={p_unit:unit,p_token:token};
  const acquired=await db.rpc("cos_holiday_native_writer_acquire_v1",args);
  if(acquired.error||acquired.data!==true)throw Error("Unit has an approved holiday reservation or another settings write; nothing was sent.");
  try {return await write();}
  finally {try{await db.rpc("cos_holiday_native_writer_release_v1",args);}catch{/* lease expires */}}
}
