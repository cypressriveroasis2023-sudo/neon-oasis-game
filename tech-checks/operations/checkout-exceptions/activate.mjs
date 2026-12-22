// Run using two reviewed, dedicated direct PostgreSQL sessions. No connection discovery.
import {readFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
const sql=name=>readFile(new URL(name,import.meta.url),'utf8');

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const inputs=['cos_mhelp_placement_private.upload_control','cos_mhelp_placement_private.upload_batches',
 'cos_mhelp_placement_private.live_inventory_control','cos_mhelp_placement_private.scoped_control','cos_mhelp_placement_private.scoped_batches',
 'cos_mhelp_placement_private.links','public.equipment_units','public.equipment_unit_location_history','app_private.vision_tracker_locations',
 'app_private.cos_geocode_sources','app_private.cos_archived_representations','app_private.cos_owner_identity_claims'];
export function validate(m,b,now=Date.now()){
 const age=now-Date.parse(b?.apiSync?.lastSuccessAt);
 if(!b?.complete||b.reviewed!==true||b.origin!=='mhelpdesk_api'||b.contract!=='COS_MHELP_API_V1'||b.apiSync?.enabled!==true||
 !Number.isFinite(age)||age<0||age>2700000||!Array.isArray(b.records)||!b.recordCount||b.records.length!==b.recordCount||
 !/^[a-f0-9]{64}$/.test(m.sourceSha)||m.sourceSha!==b.sourceSha256||!/^[a-f0-9]{64}$/.test(m.projectionDigest)||m.projectionDigest!==b.projectionDigest)throw Error('Authoritative inventory changed or expired');
 const records=new Map(b.records.map(r=>[r.productId,r]));
 if(records.size!==b.records.length||!Array.isArray(m.keys)||!m.keys.length||m.keys.length>65||!m.reviewRef?.trim())throw Error('Invalid or oversized manifest');
 for(const field of ['equipmentKey','productId'])if(new Set(m.keys.map(k=>k[field])).size!==m.keys.length)throw Error('Duplicate manifest identity');
 for(const k of m.keys){
  const r=records.get(k.productId);
  if(!/^[1-9]\d*$/.test(k.productId)||typeof k.productId!=='string'||!k.equipmentKey||!k.family||!k.unitTag||!r)throw Error('Unresolved identity');
  const reason=r.lifecycle==='DO_NOT_USE'?'DO_NOT_USE':r.placementHeld===true||r.lifecycle!=='UNFLAGGED'?'SOURCE_HOLD':r.placement==='FIELD'?'FIELD':null;
  if(!reason||reason!==k.reason)throw Error('Source reason changed');
 }
}
export async function activate(source,tech,bytes,approvedHash){
 if(digest(bytes)!==approvedHash)throw Error('Manifest checksum differs from review');
 const m=JSON.parse(bytes),gid='tc_exception_'+randomUUID();
 let prepared=false,committing=false;
 try{
  await source.query('begin');await source.query("set local lock_timeout='3s'");
  await source.query('lock table '+inputs.join(',')+' in share mode');
  const projection=await sql('projection.sql');
  await source.query(projection);
  // Include tables read by the installed baseline, even when it has newer nested dependencies.
  const readSet=async()=>(await source.query(`select distinct format('%I.%I',n.nspname,c.relname) relation
   from pg_locks l join pg_class c on c.oid=l.relation join pg_namespace n on n.oid=c.relnamespace
   where l.pid=pg_backend_pid() and c.relkind in ('r','p','m','f') and n.nspname not in ('pg_catalog','information_schema')
   order by 1`)).rows.map(r=>r.relation);
  const relations=await readSet();
  if(!relations.length)throw Error('Source read set missing');
  await source.query('lock table '+relations.join(',')+' in share mode');
  const b=(await source.query(projection)).rows[0].baseline;
  if(JSON.stringify(relations)!==JSON.stringify(await readSet()))throw Error('Authoritative dependencies changed');
  validate(m,b);
  // A durable lock survives connection loss between verification and Tech Check commit.
  try{await source.query("prepare transaction '"+gid+"'");prepared=true;}
  catch(e){throw Error('Source preparation failed. If acknowledgement was lost inspect pg_prepared_xacts for '+gid,{cause:e});}
  await tech.query('begin');await tech.query("set local lock_timeout='3s'");
  await tech.query('lock table public.equipment_master in exclusive mode');
  const hashes=(await tech.query(await sql('hashes.sql'))).rows[0].hashes;
  if(Object.keys(hashes).length!==Object.keys(m.functionHashes).length||Object.entries(hashes).some(([s,h])=>m.functionHashes[s]!==h))throw Error('Tech Check function hashes changed');
  await tech.query("select set_config('review.manifest',$1,true)",[JSON.stringify({...m,fileHash:approvedHash})]);
  await (tech.exec ? tech.exec(await sql('install.sql')) : tech.query(await sql('install.sql')));
  for(const k of m.keys){
   const result=await tech.query('insert into app_private.checkout_exception_keys select equipment_key,$2,canonical_family,unit_tag,$5 from public.equipment_master where equipment_key=$1 and canonical_family=$3 and unit_tag=$4 returning equipment_key',[k.equipmentKey,k.productId,k.family,k.unitTag,k.reason]);
   if(result.rows.length!==1)throw Error('Tech Check identity changed');
  }
  validate(m,b);
  committing=true;await tech.query('commit');committing=false;
 }catch(e){
  if(committing)throw Error('Unknown Tech Check commit outcome. Inspect release checksum before releasing prepared source lock '+gid,{cause:e});
  await tech.query('rollback');if(!prepared)await source.query('rollback');
  throw e;
 }finally{if(prepared&&!committing)await source.query("rollback prepared '"+gid+"'");}
}
