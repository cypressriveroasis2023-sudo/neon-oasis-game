import { resolveStarResources, starResourceStatus } from "./star-resource-identity.js";
import {starKnownSiteNames,starLiveOrganization} from "./star-live-location.js";
import { unmappedResourceDiagnostics } from "./unmapped-resource-diagnostics.js";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { crypto } from "jsr:@std/crypto@1";
import {projectReconProviderInventory} from '../_shared/reconProviderInventory.ts';
import {scheduleCameraMhelpIntake} from '../../../operations/intake/mhelpIntakeBackground.ts';
import {beginReconAttempt,recoverReconMutation,failReconAttempt,requireReconSuccess,canonicalReconJson,reconOwnedFingerprint,ReconOwnedConflict,ReconOwnedUnknown,ReconSourceFailure,RECON_V2_LIMITS} from '../_shared/reconOwnedMetadataV2.ts';

const cors={"content-type":"application/json","Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, x-camera-cron-secret","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(x:any,s=200)=>new Response(JSON.stringify(x),{status:s,headers:cors});
const hex=(b:ArrayBuffer)=>Array.from(new Uint8Array(b)).map(x=>x.toString(16).padStart(2,"0")).join("");
async function md5(s:string){return hex(await crypto.subtle.digest("MD5",new TextEncoder().encode(s)))}
async function loginPassword(p:string){const h=await md5(p);return md5(h+h.slice(0,8))}
async function post(url:string,data:any,token?:string){
  const h:any={"content-type":"application/json;charset=UTF-8","accept":"application/json"};
  if(token)h.authorization=token;
  const r=await fetch(url,{method:"POST",headers:h,body:JSON.stringify(data),signal:AbortSignal.timeout(15000)});
  const j=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(`Star4Live HTTP ${r.status}: ${j?.message||j?.msg||"request failed"}`);
  const code=j?.code;
  if(code!==undefined&&code!==null&&!([0,200,"0","200"].includes(code)))throw new Error(`Star4Live code ${code}: ${j?.message||j?.msg||"request failed"}`);
  return j;
}
async function tcp(host:string,port:number,timeout=1400){
  const t=Date.now();let c:any;
  try{
    c=await Promise.race([
      Deno.connect({hostname:host,port}),
      new Promise((_,rej)=>setTimeout(()=>rej(new Error("timeout")),timeout))
    ]) as any;
    c.close();
    return {online:true,latency_ms:Date.now()-t};
  }catch(e){
    try{c?.close()}catch{}
    return {online:false,latency_ms:null,error:String((e as any)?.message||e)};
  }
}
async function mapLimit<T,R>(items:T[],limit:number,fn:(x:T)=>Promise<R>){
  const out:R[]=[];let i=0;
  const workers=Array.from({length:Math.min(limit,items.length)},async()=>{
    while(true){const idx=i++;if(idx>=items.length)return;out[idx]=await fn(items[idx])}
  });
  await Promise.all(workers);return out;
}
function norm(s:any){return String(s||"").trim().toLowerCase().replace(/[^a-z0-9]+/g,"")}
function trackerKey(family:string,tag:string){
  const f=family.toLowerCase();
  if(f==="camv")return norm("camv"+tag);
  if(f==="sniper")return norm("sniper"+tag);
  if(f==="sniper 2")return norm("sniper2"+tag);
  if(f==="sniper 4")return norm("sniper4"+tag);
  return "";
}
function normalizedTag(tag:any){
  const raw=String(tag||"").trim(),parts=raw.split(".");
  const base=(parts[0]||"").padStart(3,"0");
  return base+(parts.length>1?"."+parts.slice(1).join("."):"");
}
function vigilantTrackerKey(family:any,tag:any){return String(family||"").trim().toLowerCase()+"|"+normalizedTag(tag)}
function trackerLabelNorm(v:any){return String(v||"").trim().toLowerCase().replace(/[^a-z0-9.]+/g,"")}
function vigilantLocalTrackerKey(d:any,keySet:Set<string>,labelMap:Map<string,string>){
  const raw=String(d?.unit_key||d?.device_name||"").trim(),u=raw.toUpperCase(),prof=String(d?.monitoring_profile||"").toLowerCase();
  const exact=labelMap.get(trackerLabelNorm(raw));if(exact)return exact;
  const tag="(\\d{1,3}(?:\\.\\d+)?)";let m:any,k:string;
  if((m=u.match(new RegExp("(?:HELIOS|ALPHA)\\s*"+tag)))||(prof==="helios"&&(m=u.match(new RegExp(tag))))){k=vigilantTrackerKey("Helios",m[1]);if(keySet.has(k))return k}
  if((m=u.match(new RegExp("RANGER\\s*"+tag)))||(prof==="ranger"&&(m=u.match(new RegExp(tag))))){k=vigilantTrackerKey("Ranger",m[1]);if(keySet.has(k))return k}
  if((m=u.match(new RegExp("SS\\s*HYBRID\\s*"+tag)))){k=vigilantTrackerKey("SS Hybrid",m[1]);if(keySet.has(k))return k}
  if((m=u.match(new RegExp("SOLAR\\s*SPOTTER\\s*"+tag)))||(prof==="solar_spotter"&&(m=u.match(new RegExp(tag))))){
    const solar=vigilantTrackerKey("Solar Spotter",m[1]),hybrid=vigilantTrackerKey("SS Hybrid",m[1]);
    if(keySet.has(solar))return solar;if(keySet.has(hybrid))return hybrid;
  }
  if((m=u.match(new RegExp("SPOTTER\\s*"+tag)))||((prof==="nvr"||prof==="spotter")&&(m=u.match(new RegExp(tag))))){k=vigilantTrackerKey("Spotter",m[1]);if(keySet.has(k))return k}
  return "";
}
function vigilantProviderTrackerKey(name:any,keySet:Set<string>){
  const u=String(name||"").trim().toUpperCase(),tag="(\\d{1,3}(?:\\.\\d+)?)";let m:any,k:string;
  if((m=u.match(new RegExp("(?:HELIOS|ALPHA)\\s*"+tag)))){k=vigilantTrackerKey("Helios",m[1]);if(keySet.has(k))return k}
  if((m=u.match(new RegExp("RANGER\\s*"+tag)))){k=vigilantTrackerKey("Ranger",m[1]);if(keySet.has(k))return k}
  if((m=u.match(new RegExp("SS\\s*HYBRID\\s*"+tag)))){k=vigilantTrackerKey("SS Hybrid",m[1]);if(keySet.has(k))return k}
  if((m=u.match(new RegExp("SOLAR\\s*SPOTTER\\s*"+tag)))){k=vigilantTrackerKey("Solar Spotter",m[1]);if(keySet.has(k))return k}
  if((m=u.match(new RegExp("SPOTTER(?:_NVR)?\\s*"+tag)))){k=vigilantTrackerKey("Spotter",m[1]);if(keySet.has(k))return k}
  return "";
}
async function starInventory(db:any){
  const username=Deno.env.get("vigilant_username")||Deno.env.get("VIGILANT_USERNAME");
  const password=Deno.env.get("vigilant_password")||Deno.env.get("VIGILANT_PASSWORD");
  if(!username||!password)throw new Error("Vigilant secrets are not configured");
  const discovery=await post("https://www.star4live.com/openapi/user/account/server/getbyloginname",{loginName:username});
  const host=discovery?.data?.serverHost||discovery?.data?.server||discovery?.data?.host||"os.star4live.com";
  const base=String(host).startsWith("http")?String(host):`https://${host}`;
  const pwd=await loginPassword(password);
  const hardId=(await md5(navigator.userAgent))+navigator.userAgent;
  // James, 18 Dec 2026: at 8:18 AM Star4Live answered the sign-in with no token once, the run failed, and the board
  // showed 152 units Unknown until the next run 15 minutes later. Ask again, at most twice, before giving up.
  let token="";
  for(let attempt=0;attempt<3&&!token;attempt++){
    if(attempt)await new Promise(r=>setTimeout(r,attempt*3000));
    try{
      const tok=await post(`${base}/openapi/user/account/token/get`,{clientId:"",clientName:"ucs-bs",hardId,password:pwd,passwordVersion:1,platform:navigator.platform||"Supabase Edge",username});
      token=tok?.data?.token||tok?.data?.accessToken||tok?.data?.authorization||"";
    }catch(e){if(attempt===2)throw e}
  }
  if(!token)throw new Error("Star4Live login succeeded but no token was returned");

  const {data:tracker,error:te}=await db.from("equipment_master")
    .select("canonical_family,unit_tag,source_label,tracker_state,health_provider,tracker_public_ip")
    .in("canonical_family",["Helios","Ranger","Solar Spotter","Spotter","SS Hybrid"]);
  if(te)throw te;
  const trackerRows=tracker||[];
  const trackerRowByKey=new Map<string,any>(),trackerLabelMap=new Map<string,string>();
  for(const t of trackerRows){
    const k=vigilantTrackerKey(t.canonical_family,t.unit_tag);
    trackerRowByKey.set(k,t);
    const label=trackerLabelNorm(t.source_label);if(label)trackerLabelMap.set(label,k);
  }
  const trackerKeySet=new Set(trackerRowByKey.keys());
  const queries=[...new Set(trackerRows.map((x:any)=>String(x.unit_tag||"").trim()).filter(Boolean))];
  const endpoint=`${base}/openapi/user/organization/sub/resource/list`;
  const inventoryDiagnostics:any[]=[];let providerAccountSummary:any=null;
  async function inventoryPages(q:string){
    const resources:any[]=[];const serials=new Set<string>();let pageStart=0;
    for(let page=0;page<100;page++){
      const res=await post(endpoint,{organizationId:"283838",...(q?{deviceName:q}:{}),pageSize:100,pageStart,agentStr:0,userMode:0},token);
      if(!Array.isArray(res?.data?.resourceList))throw new Error("Star4Live returned no resource list");
      const batch=res.data.resourceList;
      if(!q)providerAccountSummary={total_resources:res.data.total,online_resources:res.data.onlineCount,total_channels:res.data.totalChannel,online_channels:res.data.onlineChannelCount};
      // Field NAMES only (no values) of one resource, so the organization fields the provider really sends can be seen.
      if(!q)inventoryDiagnostics.push({pageStart,returned:batch.length,data_keys:Object.keys(res.data),resource_keys:batch[0]&&typeof batch[0]==="object"?Object.keys(batch[0]).sort().slice(0,120):[],total:res.data.total??res.data.totalCount??res.data.resourceCount??null});
      let added=0;for(const v of batch){const key=String(v.deviceSerial||v.deviceName||"");if(key&&!serials.has(key)){serials.add(key);resources.push(v);added++}}
      if(batch.length<100){const total=Number(res.data.total);if(Number.isFinite(total)&&resources.length!==total)throw new Error("Star4Live inventory count mismatch: received "+resources.length+" of "+total+" resources");return resources;}
      if(!added)throw new Error("Star4Live pagination repeated a page");
      pageStart+=1;
    }
    throw new Error("Star4Live pagination exceeded 100 pages");
  }
  let accountInventory:any[]=[],accountInventoryError:string|null=null;
  try{accountInventory=await inventoryPages("");if(!accountInventory.length)throw new Error("Empty account inventory")}catch(e){accountInventoryError=String((e as any)?.message||e)}
  let accountInventoryComplete=accountInventoryError===null;
  const queryResults=await mapLimit(queries,6,async(q:string)=>{
    try{return {q,resources:await inventoryPages(q),error:null as string|null}}
    catch(e){return {q,resources:[],error:String((e as any)?.message||e)}}
  });
  const accountSerials=new Set(accountInventory.map(v=>String(v.deviceSerial||v.deviceName||"")));
  const outsideAccount=[...new Set(queryResults.flatMap(p=>p.resources.map((v:any)=>String(v.deviceSerial||v.deviceName||""))).filter(k=>!accountSerials.has(k)))];
  if(accountInventoryComplete&&outsideAccount.length){
    accountInventoryComplete=false;
    accountInventoryError="Account listing omitted "+outsideAccount.length+" resources found by tracker searches; publishing the combined inventory.";
  }
  const failures=queryResults.filter(x=>x.error);
  if(accountInventory.length)queryResults.push({q:"ACCOUNT",resources:accountInventory,error:null});
  const all:any[]=[];const seen=new Set<string>(),resourceQueryTags=new Map<string,Set<string>>();
  for(const page of queryResults)for(const v of page.resources as any[]){
    const k=String(v.deviceSerial||v.deviceName||"");
    if(!k)continue;
    const tags=resourceQueryTags.get(k)||new Set<string>();tags.add(page.q);resourceQueryTags.set(k,tags);
    if(!seen.has(k)){seen.add(k);all.push(v)}
  }
  if(queryResults.length>0&&failures.length===queryResults.length)throw new Error("Every Star4Live tracker lookup failed; refusing to publish a successful reconciliation.");

  const {data:locals,error}=await db.from("camera_devices")
    .select("id,device_name,device_serial,external_device_id,monitoring_profile,unit_key,activation_state,organization,source_metadata")
    .eq("source","vigilant_control_center");
  if(error)throw error;
  // Resolve the whole batch before writing: independent aliases must not let
  // different resources overwrite the same camera during a single sync.
  const resolution=resolveStarResources(queryResults.flatMap(p=>p.resources),locals||[]);
  const observedStatuses=new Map(resolution.resourceStatuses.map((row:any)=>[row.serial,row.status]));
  const resolvedResourceStatus=(resource:any)=>observedStatuses.get(String(resource.deviceSerial||"").trim().toLowerCase())||starResourceStatus(resource.status);
  const now=new Date().toISOString();let matched=0,online=0,offline=0,unknown=0;
  // Field/Shop and site follow where Star4Live has each camera now (read-only).
  const localBySerial=new Map((locals||[]).map((row:any)=>[String(row.device_serial||"").trim().toLowerCase(),row]));
  // Site names people verified against VCC, by Star4Live organization number. Optional: if the
  // list cannot be read the sync still runs and falls back to carried-over names.
  const {data:verifiedSiteNames,error:siteNameError}=await db.from("star4live_site_names").select("organization_id,name");
  const knownSiteNames=starKnownSiteNames(all,localBySerial,undefined,siteNameError?[]:verifiedSiteNames||[]);let locationChanges=0;
  const unmatchedResources=resolution.unmatched.map((v:any)=>({
    device_name:String(v.deviceName||""),device_serial:String(v.deviceSerial||""),
    status:resolvedResourceStatus(v),
    organization:String(v.organizationName||v.orgName||v.organization||v.parentOrganizationName||""),
    ...unmappedResourceDiagnostics(v,now),
    query_tags:[...(resourceQueryTags.get(String(v.deviceSerial||v.deviceName||""))||new Set<string>())].sort()
  }));
  const unmatched=unmatchedResources.length;
  const identityConflicts=resolution.conflicts.map((row:any)=>({camera_device_id:row.device.id,reasons:row.reasons,resources:row.resources}));
  const byProfile:any={},coveredTrackerUnits=new Map<string,any>();
  function countObservation(d:any,status:string,resourceName:any,identityConflict=false){
    matched++;if(status==="online")online++;else if(status==="offline")offline++;else unknown++;
    const p=String(d.monitoring_profile||"unknown");
    byProfile[p]??={matched:0,online:0,offline:0,unknown:0,identity_conflicts:0,field_units:new Set(),shop_units:new Set()};
    byProfile[p].matched++;byProfile[p][status]++;if(identityConflict)byProfile[p].identity_conflicts++;
    const shop=String(d.organization||"").trim().toLowerCase()==="root"||String(d.activation_state||"").toLowerCase()==="deactivated";
    (shop?byProfile[p].shop_units:byProfile[p].field_units).add(String(d.unit_key||d.device_name));
    const tk=vigilantLocalTrackerKey(d,trackerKeySet,trackerLabelMap)||vigilantProviderTrackerKey(resourceName,trackerKeySet);
    if(tk){const cov=coveredTrackerUnits.get(tk)||{online:0,offline:0,unknown:0,rows:0};cov.rows++;cov[status]++;coveredTrackerUnits.set(tk,cov);}
  }
  for(const conflict of resolution.conflicts){
    countObservation(conflict.device,"unknown",null,true);
    const {error:writeError}=await db.from("camera_devices").update({
      vigilant_status:"Unknown",source_status:"unknown",source_last_seen_at:now,
      source_metadata:{provider:"vigilant_star4live",syncedAt:now,identityStatus:"conflict",identityReasons:conflict.reasons,conflictingResources:conflict.resources}
    }).eq("id",conflict.device.id);
    if(writeError)throw new Error("Star4Live identity conflict write failed: "+writeError.message);
  }
  for(const match of resolution.matches){
    const d=match.device,v=match.resource,status=match.status;
    const liveOrganization=starLiveOrganization(v,knownSiteNames);
    if(liveOrganization!==undefined&&liveOrganization!==String(d.organization||"")){locationChanges++;d.organization=liveOrganization;}
    countObservation(d,status,v.deviceName);
    const isOnline=status==="online";
    const {error:deviceWriteError}=await db.from("camera_devices").update({
      vigilant_status:isOnline?"Online":status==="offline"?"Offline":"Unknown",
      source_status:status,
      ...(liveOrganization===undefined?{}:{organization:liveOrganization}),
      source_last_seen_at:now,
      last_online_at:isOnline?now:undefined,
      source_metadata:{
        provider:"vigilant_star4live",status:v.status??null,latestOnline:v.latestOnline,
        identityStatus:"verified",matchedBy:match.matchedBy,resourceSerial:String(v.deviceSerial||""),resourceName:String(v.deviceName||""),
        ...(status==="unknown"?{statusReason:"unrecognized_provider_status"}:{}),
        publicIp:v.publicIp,localIp:v.localIp,deviceModel:v.deviceModel,
        organizationName:v.organizationName||v.orgName||v.organization||v.parentOrganizationName||null,
        organizationId:v.organizationId||v.orgId||null,syncedAt:now
      }
    }).eq("id",d.id);
    if(deviceWriteError)throw new Error("Star4Live device status write failed: "+deviceWriteError.message);
    // Provider observations live in camera_devices.source_*.
    // Preserve the separate direct-port check and its observation timestamp.

  }
  // A live Star4Live resource with an exact tracker unit name is valid tracker-level
  // evidence even when the local camera row has not been imported yet. This closes
  // inventory gaps without creating/activating/deactivating camera_devices records.
  for(const r of unmatchedResources){
    const tk=vigilantProviderTrackerKey(r.device_name,trackerKeySet);
    if(!tk)continue;
    const t=trackerRowByKey.get(tk),hint=String(t?.health_provider||"").trim().toLowerCase();
    if(hint&&hint!=="vigilant")continue;
    const cov=coveredTrackerUnits.get(tk)||{online:0,offline:0,unknown:0,rows:0,provider_only_rows:0};
    cov.rows++;cov.provider_only_rows=Number(cov.provider_only_rows||0)+1;
    cov[r.status]++;
    coveredTrackerUnits.set(tk,cov);
  }

  const profOut:any={};
  for(const [k,v] of Object.entries(byProfile) as any){
    profOut[k]={matched:v.matched,online:v.online,offline:v.offline,unknown:v.unknown,identity_conflicts:v.identity_conflicts,field_units:v.field_units.size,shop_units:v.shop_units.size};
  }
  const trackerByFamily:any={},trackerLiveCoverage:any={};
  for(const t of trackerRows){
    const f=String(t.canonical_family),state=String(t.tracker_state||"field_or_unknown"),k=vigilantTrackerKey(f,t.unit_tag),cov=coveredTrackerUnits.get(k);
    trackerByFamily[f]??={field_or_unknown:0,shop:0,retired:0,total:0};
    trackerByFamily[f].total++;trackerByFamily[f][state]=(trackerByFamily[f][state]||0)+1;
    trackerLiveCoverage[f]??={tracker_total:0,field_or_unknown:0,shop:0,retired:0,live_matched_units:0,provider_only_live_units:0,field_live_matched_units:0,field_online_units:0,field_offline_units:0,field_degraded_units:0,field_unverified_units:0,unverified_field_units:[] as string[],field_other_provider_units:0,field_unresolved_provider_units:0,missing_field_units:[] as string[],other_provider_field_units:[] as string[],unresolved_provider_field_units:[] as string[]};
    const a=trackerLiveCoverage[f];a.tracker_total++;a[state]=(a[state]||0)+1;
    if(cov){
      a.live_matched_units++;
      if(Number(cov.provider_only_rows||0)>0)a.provider_only_live_units++;
      if(state==="field_or_unknown"){
        a.field_live_matched_units++;
        if((cov.online>0&&cov.offline>0)||(cov.unknown>0&&(cov.online>0||cov.offline>0)))a.field_degraded_units++;
        else if(cov.unknown>0){a.field_unverified_units++;a.unverified_field_units.push(String(t.source_label||t.unit_tag));}
        else if(cov.online>0)a.field_online_units++;
        else if(cov.offline>0)a.field_offline_units++;
      }
    }else if(state==="field_or_unknown"){
      const hint=String(t.health_provider||"").trim().toLowerCase();
      if(hint&&hint!=="vigilant"){
        a.field_other_provider_units++;
        a.other_provider_field_units.push(String(t.source_label||t.unit_tag));
      }else if(f==="Spotter"&&!hint){
        a.field_unresolved_provider_units++;
        a.unresolved_provider_field_units.push(String(t.source_label||t.unit_tag));
      }else{
        a.missing_field_units.push(String(t.source_label||t.unit_tag));
      }
    }
  }
  const {data:intRow}=await db.from("camera_integrations").select("metadata").eq("provider","vigilant").maybeSingle();
  const {error:integrationWriteError}=await db.from("camera_integrations").upsert({
    provider:"vigilant",server_host:base.replace(/^https?:\/\//,""),server_port:443,enabled:true,
    last_sync_at:now,last_sync_status:failures.length||!accountInventoryComplete?"partial":"ok",
    last_error:failures.length?(failures.length+" lookup failures; affected observations were left unchanged."):(accountInventoryComplete?null:"Full inventory unavailable: "+accountInventoryError),
    metadata:{...(intRow?.metadata||{}),source:"star4live",account_inventory_complete:accountInventoryComplete,account_inventory_error:accountInventoryError,provider_account_summary:providerAccountSummary,account_listing_diagnostics:inventoryDiagnostics,account_online:all.filter(v=>resolvedResourceStatus(v)==="online").length,account_offline:all.filter(v=>resolvedResourceStatus(v)==="offline").length,account_unknown:all.filter(v=>resolvedResourceStatus(v)==="unknown").length,inventory_scope:accountInventoryComplete?"account":"combined_search",tracker_queries:queries.length,successful_queries:queries.length-failures.length,failed_queries:failures.length,failed_query_tags:failures.slice(0,25).map(x=>x.q),provider_resources_found:all.length,matched,unmatched,unmatched_resources:unmatchedResources,identity_conflicts:identityConflicts,online,offline,unknown,by_profile:profOut,tracker_by_family:trackerByFamily,tracker_live_coverage:trackerLiveCoverage,reconciled_at:now}
  },{onConflict:"provider"});
  if(integrationWriteError)throw new Error("Star4Live sync summary write failed: "+integrationWriteError.message);
  return {account_inventory_complete:accountInventoryComplete,account_inventory_error:accountInventoryError,account_online:all.filter(v=>resolvedResourceStatus(v)==="online").length,account_offline:all.filter(v=>resolvedResourceStatus(v)==="offline").length,account_unknown:all.filter(v=>resolvedResourceStatus(v)==="unknown").length,inventory_scope:accountInventoryComplete?"account":"tracker_search",server:base.replace(/^https?:\/\//,""),tracker_queries:queries.length,successful_queries:queries.length-failures.length,failed_queries:failures.length,provider_resources_found:all.length,matched,unmatched,unmatched_resources:unmatchedResources,identity_conflicts:identityConflicts,online,offline,unknown,by_profile:profOut,tracker_by_family:trackerByFamily,tracker_live_coverage:trackerLiveCoverage};
}
async function reconInventory(db:any){
  // Begin shares the connector's inventory ordinal before any source or credential read.
  const attempt=await beginReconAttempt(db,"inventory_reconcile");
  const object=(value:any)=>Boolean(value&&typeof value==="object"&&!Array.isArray(value));
  const count=(value:any)=>Number.isSafeInteger(value)&&value>=0&&value<=RECON_V2_LIMITS.diagnostic_counter_max;
  const exact=(value:any,keys:string[])=>object(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
  const reserve=()=>{
    const remaining=Date.parse(attempt.expires_at)-Date.now()-5000;
    if(remaining<=0)throw new ReconOwnedConflict("inventory_reconcile");
    return remaining;
  };
  let providerDeadline:number|null=null;
  const sourceRead=async(query:any):Promise<any>=>{
    const budget=Math.min(reserve(),providerDeadline===null?Infinity:providerDeadline-Date.now()),controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
    if(budget<=0)throw new ReconSourceFailure("provider_unavailable");
    try{
      const request=typeof query?.abortSignal==="function"?query.abortSignal(controller.signal):query;
      const result=await Promise.race([Promise.resolve(request),new Promise((_resolve,reject)=>{
        timer=setTimeout(()=>{controller.abort();reject(new ReconSourceFailure(providerDeadline===null?"source_read_failed":"provider_unavailable"))},budget);
      })]);
      if(providerDeadline!==null&&Date.now()>=providerDeadline)throw new ReconSourceFailure("provider_unavailable");
      return result;
    }catch(error){if(error instanceof ReconSourceFailure)throw error;throw new ReconSourceFailure("source_read_failed")}
    finally{if(timer!==undefined)clearTimeout(timer)}
  };
  const providerWork=async(work:()=>Promise<any>)=>{
    const budget=Math.min(reserve(),(providerDeadline??0)-Date.now());
    if(budget<=0)throw new ReconSourceFailure("provider_unavailable");
    let timer:ReturnType<typeof setTimeout>|undefined;
    try{
      const result=await Promise.race([new Promise((_resolve,reject)=>{timer=setTimeout(()=>reject(new ReconSourceFailure("provider_unavailable")),budget)}),work()]);
      if(Date.now()>=(providerDeadline??0))throw new ReconSourceFailure("provider_unavailable");
      return result;
    }finally{if(timer!==undefined)clearTimeout(timer)}
  };
  const validateDiagnostics=(value:any,detectorCount:number,localCount:number)=>{
    const keys=["matched_local_detectors","unmatched_provider_detectors","local_active","local_shop","tracker_coverage","reconciled_at"];
    const familyKeys=["tracker_total","field_or_unknown","shop","retired","matched_local_units","missing_local_units","missing_field_units","local_unit_namespace","namespace_inventory_present"];
    if(!exact(value,keys)||!keys.slice(0,4).every(key=>count(value[key]))
      ||value.matched_local_detectors+value.unmatched_provider_detectors!==detectorCount
      ||value.local_active+value.local_shop!==localCount||localCount<value.matched_local_detectors||value.reconciled_at!==attempt.observed_at
      ||!object(value.tracker_coverage)||Object.keys(value.tracker_coverage).some(family=>family!=="Recon"&&family!=="Recon 2"))throw new ReconSourceFailure("source_read_failed");
    for(const [family,row]of Object.entries(value.tracker_coverage) as [string,any][]){
      if(!exact(row,familyKeys)||!familyKeys.slice(0,6).every(key=>count(row[key]))
        ||row.tracker_total!==row.field_or_unknown+row.shop+row.retired
        ||row.tracker_total!==row.matched_local_units+row.missing_local_units
        ||!Array.isArray(row.missing_field_units)||row.missing_field_units.length>RECON_V2_LIMITS.missing_labels_per_family
        ||row.missing_field_units.length>row.field_or_unknown||row.missing_field_units.length>row.missing_local_units
        ||row.missing_field_units.length<Math.max(0,row.missing_local_units-row.shop-row.retired)
        ||row.local_unit_namespace!==(family==="Recon 2"?"RII":"RI")||typeof row.namespace_inventory_present!=="boolean"
        ||row.missing_field_units.some((label:any)=>typeof label!=="string"||!label.length||/[\u0000-\u001f\u007f-\u009f]/u.test(label)||new TextEncoder().encode(label).length>RECON_V2_LIMITS.missing_label_utf8_bytes))throw new ReconSourceFailure("source_read_failed");
    }
    if(new TextEncoder().encode(canonicalReconJson(value)).length>RECON_V2_LIMITS.diagnostics_utf8_bytes)throw new ReconSourceFailure("source_read_failed");
  };
  let publishing=false;
  try{
    reserve();
    const {data:secretRows,error:secretError}=await sourceRead(db.rpc("get_reconeyez_integration_secrets"));
    const secret=Array.isArray(secretRows)?secretRows.length===1?secretRows[0]:null:secretRows;
    if(secretError||!object(secret)||typeof secret.username!=="string"||!secret.username||typeof secret.password!=="string"||!secret.password
      ||typeof secret.server_host!=="string"||!secret.server_host||secret.server_port!==null&&(!Number.isSafeInteger(secret.server_port)||secret.server_port<1||secret.server_port>65535))throw new ReconSourceFailure("source_read_failed");
    const {username,password,server_host:host}=secret,port=secret.server_port??9028;
    const providerBudget=Math.min(RECON_V2_LIMITS.provider_total_seconds*1000,reserve());
    const providerStarted=Date.now();let res:Response,txt:string;
    providerDeadline=providerStarted+providerBudget;
    try{
      res=await providerWork(()=>fetch(`https://${host}:${port}/control/v1/get_device_list`,{headers:{Authorization:"Basic "+btoa(`${username}:${password}`),Accept:"application/json","User-Agent":"CamerasOnsite-CameraHealth/1.0"},signal:AbortSignal.timeout(providerBudget)}));
      txt=await providerWork(()=>res.text());
    }catch{throw new ReconSourceFailure("provider_unavailable")}
    if(Date.now()-providerStarted>=providerBudget)throw new ReconSourceFailure("provider_unavailable");
    if(res.status===206)throw new ReconSourceFailure("partial_inventory");
    if(res.status!==200)throw new ReconSourceFailure(res.status===401||res.status===403?"provider_rejected":"provider_unavailable");
    reserve();let list:any,identityInventory:any;
    try{list=JSON.parse(txt);identityInventory=await providerWork(()=>projectReconProviderInventory(list,attempt.observed_at))}catch(error){if(error instanceof ReconSourceFailure)throw error;throw new ReconSourceFailure("invalid_inventory")}
    const detectors=list.filter((d:any)=>String(d.type).startsWith("detector"));
    const {data:locals,error:localError}=await sourceRead(db.from("camera_devices").select("id,external_device_id,device_serial,activation_state,organization,unit_key").eq("source","reconeyez"));
    if(localError||!Array.isArray(locals)||locals.length>RECON_V2_LIMITS.diagnostic_counter_max||locals.some((row:any)=>!object(row)))throw new ReconSourceFailure("source_read_failed");
    const ids=new Set(locals.flatMap((d:any)=>[String(d.external_device_id||""),String(d.device_serial||"").replace(/^reconeyez:/,"")]).filter(Boolean));
    const active=locals.filter((d:any)=>String(d.activation_state||"").toLowerCase()!=="deactivated").length,shop=locals.length-active;
    const matched=detectors.filter((d:any)=>ids.has(d.guid)).length;
    const {data:reconTracker,error:reconTrackerError}=await sourceRead(db.from("equipment_master")
      .select("canonical_family,unit_tag,source_label,tracker_state").in("canonical_family",["Recon","Recon 2"]));
    if(reconTrackerError||!Array.isArray(reconTracker)||reconTracker.length>RECON_V2_LIMITS.diagnostic_counter_max
      ||reconTracker.some((row:any)=>!object(row)||!["Recon","Recon 2"].includes(row.canonical_family)||!["field_or_unknown","shop","retired"].includes(row.tracker_state||"field_or_unknown")))throw new ReconSourceFailure("source_read_failed");
    const reconTrackerKey=(family:string,tag:any)=>String(family).toLowerCase()+"|"+String(tag||"").padStart(3,"0");
    const localTrackerUnits=new Set<string>();
    for(const d of locals){
      const u=String(d.unit_key||"").toUpperCase();let m=u.match(/^RII[-\s]*(\d{3})/);
      if(m){localTrackerUnits.add(reconTrackerKey("Recon 2",m[1]));continue}
      m=u.match(/^RI[-\s]*(\d{3})/);if(m)localTrackerUnits.add(reconTrackerKey("Recon",m[1]));
    }
    const trackerCoverage:any={};
    for(const t of reconTracker){
      const family=t.canonical_family,state=t.tracker_state||"field_or_unknown";
      trackerCoverage[family]??={tracker_total:0,field_or_unknown:0,shop:0,retired:0,matched_local_units:0,missing_local_units:0,missing_field_units:[] as string[],local_unit_namespace:family==="Recon 2"?"RII":"RI",namespace_inventory_present:[...localTrackerUnits].some(key=>key.startsWith(family.toLowerCase()+"|"))};
      const row=trackerCoverage[family];row.tracker_total++;row[state]++;
      if(localTrackerUnits.has(reconTrackerKey(family,t.unit_tag)))row.matched_local_units++;
      else{row.missing_local_units++;if(state==="field_or_unknown")row.missing_field_units.push(String(t.source_label||t.unit_tag||""))}
    }
    const {data:bridgeEvents,error:bridgeEventError}=await sourceRead(db.from("camera_integration_events").select("external_device_id,observed_at").eq("provider","reconeyez").eq("payload->device_info->>type","bridge_4g").order("observed_at",{ascending:false}).limit(1000));
    if(bridgeEventError||!Array.isArray(bridgeEvents)||bridgeEvents.some((row:any)=>!object(row)))throw new ReconSourceFailure("source_read_failed");
    try{identityInventory=await providerWork(()=>projectReconProviderInventory(list,attempt.observed_at,bridgeEvents))}catch(error){if(error instanceof ReconSourceFailure)throw error;throw new ReconSourceFailure("invalid_inventory")}
    const diagnostics={matched_local_detectors:matched,unmatched_provider_detectors:detectors.length-matched,local_active:active,local_shop:shop,tracker_coverage:trackerCoverage,reconciled_at:attempt.observed_at};
    validateDiagnostics(diagnostics,detectors.length,locals.length);
    const diagnosticsHash=await providerWork(()=>reconOwnedFingerprint(diagnostics));
    const input={identity_inventory:identityInventory,inventory_count:list.length,detector_count:detectors.length,diagnostics,server_host:host,server_port:port};
    const fingerprint=await providerWork(()=>reconOwnedFingerprint(input));reserve();
    if(Date.now()>=providerDeadline)throw new ReconSourceFailure("provider_unavailable");
    publishing=true;
    const finish=await recoverReconMutation(db,attempt,"recon_finish_reconcile_v2",{
      p_attempt_id:attempt.attempt_id,p_identity_inventory:identityInventory,p_inventory_count:list.length,p_detector_count:detectors.length,
      p_diagnostics:diagnostics,p_server_host:host,p_server_port:port
    },{fingerprint,validateResult:(result:any)=>{
      if(result.inventory_total!==list.length||result.detectors!==detectors.length||result.matched_local_detectors!==matched
        ||result.unmatched_provider_detectors!==detectors.length-matched||result.local_active!==active||result.local_shop!==shop
        ||result.diagnostics_sha256!==diagnosticsHash)throw new ReconOwnedUnknown();
    }});
    if(finish.terminal_outcome==="failure")throw new ReconOwnedConflict("inventory_reconcile");
    const result=requireReconSuccess(finish);
    return {...result,server:host+":"+port,tracker_coverage:trackerCoverage};
  }catch(error){
    // Only a definite source failure may finish failure. Unknown publication is recovered with its original token by the shared adapter.
    const failure=!publishing?(error instanceof ReconSourceFailure?error:!(error instanceof ReconOwnedConflict)&&!(error instanceof ReconOwnedUnknown)?new ReconSourceFailure("source_read_failed"):null):null;
    if(failure){
      const finish=await failReconAttempt(db,attempt,failure.reason);
      if(finish.terminal_outcome==="success")return requireReconSuccess(finish);
      throw failure;
    }
    if(error instanceof ReconSourceFailure||error instanceof ReconOwnedConflict||error instanceof ReconOwnedUnknown)throw error;
    throw new ReconOwnedUnknown();
  }
}
async function avigilonInventory(db:any){
  const {data:master,error:me}=await db.from("equipment_master").select("canonical_family,unit_tag,source_label,tracker_state").in("canonical_family",["CAMV","Sniper","Sniper 2","Sniper 4"]);
  if(me)throw me;
  const {data:devices,error:de}=await db.from("camera_devices").select("id,unit_key,device_name,public_ip,expected_ports,monitoring_profile,activation_state,organization,last_health_checked_at").in("monitoring_profile",["sniper","camv"]);
  if(de)throw de;
  const byKey=new Map<string,any>();for(const d of devices||[])byKey.set(norm(d.unit_key),d);
  const rows=(master||[]).map((m:any)=>({m,key:trackerKey(m.canonical_family,m.unit_tag),d:byKey.get(trackerKey(m.canonical_family,m.unit_tag))||null}));
  const scan=rows.filter((x:any)=>String(x.m?.tracker_state||"")==="field_or_unknown"&&x.d?.public_ip);
  const results=await mapLimit(scan,10,async(x:any)=>{
    const d=x.d,profile=String(d.monitoring_profile||"").toLowerCase();
    const configured=(d.expected_ports||[]).map(Number).filter((n:number)=>n>0);
    const ports=[80,443,8443,38880,38881];
    const host=String(d.public_ip).replace("/32","");
    const ps=Object.fromEntries(await Promise.all([...new Set(ports)].map(async p=>[p,await tcp(host,p)])));
    const reachable=Object.values(ps).some((v:any)=>v.online===true);
    const checked=new Date().toISOString();
    const prev=(await db.from("camera_health_current").select("overall_status,consecutive_failures,first_failed_at").eq("camera_device_id",d.id).maybeSingle()).data;
    const status=reachable?"online":"offline";
    const failures=reachable?0:Math.min(3,Number((prev as any)?.consecutive_failures||0)+1);
    const wasFailed=!!prev&&String((prev as any).overall_status||"")!=="online";
    const patch:any={camera_device_id:d.id,overall_status:status,ip_reachable:reachable,port_status:ps,checked_at:checked,consecutive_failures:failures,first_failed_at:reachable?null:((prev as any)?.first_failed_at||checked),confirmed_outage:!reachable&&failures>=3,confirmation_reason:(!reachable&&failures>=3)?"3+ consecutive failed health checks":null,detail:profile==="sniper"?(reachable?"Avigilon / Sniper responded on approved service port":"No approved Avigilon / Sniper service port responded"):(reachable?"CAM V responded on approved Avigilon service port":"No approved CAM V / Avigilon service port responded")};
    if(reachable&&wasFailed)patch.last_recovered_at=checked;
    if(reachable){patch.acknowledged_at=null;patch.acknowledged_by=null}
    await db.from("camera_health_current").upsert(patch,{onConflict:"camera_device_id"});
    await db.from("camera_devices").update({last_health_checked_at:checked,...(reachable?{last_probe_online_at:checked}:{})}).eq("id",d.id);
    return {family:x.m.canonical_family,tracker_state:x.m.tracker_state,unit:x.m.source_label,status,host,profile};
  });
  const agg:any={};for(const x of rows){const f=x.m.canonical_family;agg[f]??={tracker_total:0,field_or_unknown:0,shop:0,retired:0,matched:0,with_ip:0,scanned:0,online:0,offline:0,unresolved_field_units:[] as string[],local_placement_conflicts:[] as string[]};const a=agg[f];a.tracker_total++;a[x.m.tracker_state]=(a[x.m.tracker_state]||0)+1;if(x.d)a.matched++;if(x.d?.public_ip)a.with_ip++;if(String(x.m.tracker_state||"")==="field_or_unknown"){if(!x.d||!x.d.public_ip)a.unresolved_field_units.push(String(x.m.source_label||x.m.unit_tag));if(x.d&&(String(x.d.activation_state||"").toLowerCase()==="deactivated"||String(x.d.organization||"").trim().toLowerCase()==="root"))a.local_placement_conflicts.push(String(x.m.source_label||x.m.unit_tag))}}
  for(const r of results){const a=agg[r.family];a.scanned++;r.status==="online"?a.online++:a.offline++}
  const now=new Date().toISOString();
  const {data:intRow}=await db.from("camera_integrations").select("metadata").eq("provider","avigilon").maybeSingle();
  await db.from("camera_integrations").upsert({provider:"avigilon",server_host:"tracker-direct-health",server_port:null,enabled:true,last_sync_at:now,last_sync_status:"ok",last_error:null,metadata:{...(intRow?.metadata||{}),source:"tracker_direct_ports",by_family:agg,scanned:results.length,reconciled_at:now}},{onConflict:"provider"});
  return {by_family:agg,scanned:results.length,results};
}

const WITNESS_PORTS=[80,81,443,1400,1443,1454,1500,1543,1554,1600,1643,1654,1700,1743,1754,1900,1943,1954];
async function witnessInventory(db:any){
  const {data:master,error}=await db.from("equipment_master")
    .select("canonical_family,unit_tag,source_label,tracker_state,health_provider,tracker_public_ip")
    .eq("canonical_family","Spotter")
    .eq("tracker_state","field_or_unknown")
    .ilike("health_provider","witness");
  if(error)throw error;
  const rows=master||[];
  const now=new Date().toISOString();
  const {data:intRow}=await db.from("camera_integrations").select("metadata").eq("provider","witness").maybeSingle();
  const previousUnits=intRow?.metadata?.units||{};
  const scan=rows.filter((x:any)=>!!x.tracker_public_ip);
  const probed=await mapLimit(scan,6,async(x:any)=>{
    const host=String(x.tracker_public_ip||"").replace("/32","");
    const ps=Object.fromEntries(await Promise.all(WITNESS_PORTS.map(async p=>[p,await tcp(host,p,1800)])));
    const reachable=Object.values(ps).some((v:any)=>v.online===true);
    const key=vigilantTrackerKey("Spotter",x.unit_tag);
    const prev=previousUnits[key]||{};
    const failures=reachable?0:Math.min(3,Number(prev.consecutive_failures||0)+1);
    // ONLINE requires this run's direct approved-port response. OFFLINE is only
    // authoritative after 3 consecutive failed reconciliation probes.
    const status=reachable?"online":(failures>=3?"offline":"verifying");
    return {key,unit:String(x.source_label||x.unit_tag),unit_tag:String(x.unit_tag||""),status,reachable,consecutive_failures:failures,confirmed_outage:!reachable&&failures>=3,checked_at:now,tracker_public_ip:host,ports:ps};
  });
  const units:any={};
  for(const r of probed)units[r.key]=r;
  for(const x of rows.filter((x:any)=>!x.tracker_public_ip)){
    const key=vigilantTrackerKey("Spotter",x.unit_tag);
    units[key]={key,unit:String(x.source_label||x.unit_tag),unit_tag:String(x.unit_tag||""),status:"unresolved",reachable:null,consecutive_failures:0,confirmed_outage:false,checked_at:now,tracker_public_ip:null,ports:{},reason:"No tracker public IP; no live status inferred"};
  }
  const summary={tracker_field_total:rows.length,with_tracker_ip:scan.length,scanned:probed.length,online:probed.filter((x:any)=>x.status==="online").length,offline:probed.filter((x:any)=>x.status==="offline").length,verifying:probed.filter((x:any)=>x.status==="verifying").length,unresolved:rows.length-probed.length,unresolved_units:rows.filter((x:any)=>!x.tracker_public_ip).map((x:any)=>String(x.source_label||x.unit_tag))};
  await db.from("camera_integrations").upsert({
    provider:"witness",server_host:"tracker-direct-health",server_port:null,enabled:true,last_sync_at:now,last_sync_status:"ok",last_error:null,
    metadata:{...(intRow?.metadata||{}),source:"tracker_direct_alibi_ports",approved_ports:WITNESS_PORTS,offline_confirmation_failures:3,summary,units,reconciled_at:now}
  },{onConflict:"provider"});
  return {summary,results:probed.map(({ports,...x}:any)=>x)};
}

Deno.serve(async(req)=>{
  const requestStarted=Date.now();
  if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
  if(req.method!=="POST")return json({error:"POST required"},405);
  const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const {data:valid}=await db.rpc("verify_camera_health_cron_secret",{candidate:req.headers.get("x-camera-cron-secret")});
  if(valid!==true){
    const bearer=String(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
    if(!bearer)return json({error:"Forbidden"},403);
    const {data:auth,error:authError}=await db.auth.getUser(bearer);
    if(authError||!auth?.user)return json({error:"Forbidden"},403);
    const {data:profile}=await db.from("profiles").select("role,active").eq("user_id",auth.user.id).maybeSingle();
    if(!profile?.active||!["owner","it"].includes(String(profile.role).toLowerCase()))return json({error:"Forbidden"},403);
  }
  // Only the existing server cron path may start intake. Its own durable begin
  // gate throttles the 3/3/9-minute opportunities before any vendor access.
  scheduleCameraMhelpIntake({request:req,cronAuthenticated:valid===true,
    projectUrl:Deno.env.get("SUPABASE_URL"),db,fetch,startedAt:requestStarted,
    waitUntil:task=>EdgeRuntime.waitUntil(task)});
  const body=await req.json().catch(()=>({}));
  const mode=String(body.mode||"all").toLowerCase();
  try{
    const result:any={ok:true,reconciled_at:new Date().toISOString()};
    if(mode==="all"||mode==="vigilant")result.vigilant=await starInventory(db);
    if(mode==="all"||mode==="reconeyez"||mode==="recon"){
      result.reconeyez=await reconInventory(db);
    }
    if(mode==="all"||mode==="avigilon"||mode==="direct")result.avigilon=await avigilonInventory(db);
    if(mode==="all"||mode==="witness")result.witness=await witnessInventory(db);
    return json(result);
  }catch(e){
    if(e instanceof ReconOwnedConflict)return json({error:e.message,code:"PT409"},409);
    if(e instanceof ReconOwnedUnknown||e instanceof ReconSourceFailure)return json({ok:false,error:e.message},502);
    if(mode==="reconeyez"||mode==="recon")return json({ok:false,error:new ReconOwnedUnknown().message},502);
    const message=String((e as any)?.message||e);console.error("RECONCILE_FAILURE",message);
    if(["vigilant","reconeyez","recon","witness","avigilon","direct"].includes(mode))await db.from("camera_integrations").update({last_sync_status:"failed",last_error:message}).eq("provider",mode==="recon"?"reconeyez":mode==="direct"?"avigilon":mode);
    return json({ok:false,error:message},500)
  }
});
