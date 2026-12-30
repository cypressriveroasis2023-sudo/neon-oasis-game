// WEP pilot boundary: server-only, one exact current Field recorder. Not wired to live auth.
// No caller-supplied address, certificate bypass, redirect, credential forwarding or arbitrary URL.
export type WepPilotKey = {productId:string;deviceId:number;revision:number};
export type WepTarget = WepPilotKey & {unitKey:string;host:string;port:443;endpointCheckedAt:string;inhandCheckedAt:string};
const MAX_AGE_MS=35*60*1000;
const issuedTargets=new WeakSet<object>();
const canonicalId=(x:unknown)=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0;
export function parseWepPilotKey(value:Record<string,unknown>):WepPilotKey|null {
  const {product_id,camera_device_id,connection_revision}=value;
  if(typeof product_id!=='string'||!/^[0-9]{1,20}$/.test(product_id)||!canonicalId(camera_device_id)||
      typeof connection_revision!=='number'||!Number.isSafeInteger(connection_revision)||connection_revision<0) return null;
  return {productId:product_id,deviceId:camera_device_id as number,revision:connection_revision};
}
export function publicIpv4(value:unknown):value is string {
  if(typeof value!=='string'||!/^\d{1,3}(\.\d{1,3}){3}$/.test(value))return false;
  const [a,b,c,d]=value.split('.').map(Number);
  if([a,b,c,d].some(x=>x>255)||[a,b,c,d].join('.')!==value)return false;
  // Exclude private, loopback, link-local, shared, special-purpose and reserved networks.
  return !(a===0||a===10||a===127||a>=224||(a===100&&b>=64&&b<=127)||(a===169&&b===254)||
    (a===172&&b>=16&&b<=31)||(a===192&&(b===168||(b===0&&(c===0||c===2))||(b===88&&c===99)))||
    (a===198&&(b===18||b===19||(b===51&&c===100)))||(a===203&&b===0&&c===113));
}
function fresh(t:unknown,now:number):t is string {
  if(typeof t!=='string')return false;const at=Date.parse(t);return Number.isFinite(at)&&at<=now&&now-at<=MAX_AGE_MS;
}
type RpcResult={data?:unknown;error?:unknown};
export type WepTargetRpc={rpc:(name:string,args:Record<string,unknown>)=>PromiseLike<RpcResult>};
export async function resolveWepTarget(db:WepTargetRpc,key:WepPilotKey,now=Date.now()):Promise<WepTarget|null> {
  const result=await db.rpc('cos_av_wep_target_v1',{p_product_id:key.productId,p_camera_device_id:key.deviceId,p_connection_revision:key.revision});
  if(result.error)throw Error('Exact WEP target lookup unavailable.');
  if(!Array.isArray(result.data)||result.data.length!==1)return null;
  const row=result.data[0];
  if(!row||row.product_id!==key.productId||row.device_id!==key.deviceId||row.revision!==key.revision||
     typeof row.unit_key!=='string'||!row.unit_key.trim()||!publicIpv4(row.host_ip)||row.endpoint_port!==443||
     !fresh(row.endpoint_checked_at,now)||!fresh(row.inhand_checked_at,now))return null;
  const target:WepTarget={...key,unitKey:row.unit_key,host:row.host_ip,port:443,endpointCheckedAt:row.endpoint_checked_at,inhandCheckedAt:row.inhand_checked_at};
  Object.freeze(target);issuedTargets.add(target);return target;
}
export function wepPreflightReceipt(target:WepTarget|null) {
  const unverified={authenticationVerified:false,channelInventoryVerified:false,liveVideoVerified:false,recordedPlaybackVerified:false,tlsVerified:false,pilotEnabled:false};
  if(!target)return {ok:true,eligible:false,...unverified,reason:'No fresh exact Field/InHand endpoint match.'};
  const {productId,deviceId,revision,unitKey,endpointCheckedAt,inhandCheckedAt}=target;
  return {ok:true,eligible:true,productId,deviceId,revision,unitKey,endpointCheckedAt,inhandCheckedAt,port:443,...unverified,
    reason:'Endpoint candidate only; trusted TLS and vendor login/session contract still required.'};
}
// Future explicit one-recorder TLS proof, not called by the status or metadata preflight action.
// Official ACC7.14 ES appliances expose WEP on 443; landing page itself is documented.
// The standard fetch TLS verifier MUST remain enabled. Redirects denied and body bounded.
// `client` may only come from wepHttpClient (wepTls.ts): it narrows trust to the pinned WEP certificate.
export async function probeWepLanding(target:WepTarget,transport:typeof fetch=fetch,client?:unknown) {
  if(!target||!issuedTargets.has(target)||!publicIpv4(target.host)||target.port!==443||!fresh(target.endpointCheckedAt,Date.now())||!fresh(target.inhandCheckedAt,Date.now()))
    return {tlsVerified:false,wepLandingRecognized:false,reason:'Target not current and exact.'};
  const origin=new URL('https://'+target.host+'/');
  let response:Response;
  try{response=await transport(origin,{method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000),headers:{accept:'text/html'},...(client?{client}:{})} as RequestInit);}
  catch{return {tlsVerified:false,wepLandingRecognized:false,reason:'Trusted HTTPS request failed.'};}
  if(response.redirected||(response.url&&new URL(response.url).origin!==origin.origin)){
    await response.body?.cancel().catch(()=>{});
    return {tlsVerified:false,wepLandingRecognized:false,reason:'Unexpected HTTPS redirect.'};
  }
  // Neither TCP reachability nor a recognized title proves recorder login/playback.
  if(!response.ok||!response.headers.get('content-type')?.toLowerCase().includes('text/html')){
    await response.body?.cancel().catch(()=>{});
    return {tlsVerified:true,wepLandingRecognized:false,reason:'HTTPS answered without a WEP landing page.'};
  }
  const reader=response.body?.getReader();if(!reader)return {tlsVerified:true,wepLandingRecognized:false,reason:'WEP landing page unavailable.'};
  let size=0,html='';const decoder=new TextDecoder();let complete=false;
  try{
    while(size<16384){const {value,done}=await reader.read();if(done){complete=true;break;}
      const bytes=value.subarray(0,16384-size);size+=bytes.length;html+=decoder.decode(bytes,{stream:true});
      if(/(?:Avigilon Control Center|Unity Video) Web Endpoint/i.test(html))return {tlsVerified:true,wepLandingRecognized:true,reason:'Recognized HTTPS WEP landing page; login and video not verified.'};
    }
    return {tlsVerified:true,wepLandingRecognized:false,reason:'WEP landing page not recognized.'};
  }catch{return {tlsVerified:true,wepLandingRecognized:false,reason:'WEP landing body unavailable.'};}
  finally{if(!complete)await reader.cancel().catch(()=>{});reader.releaseLock();}
}
