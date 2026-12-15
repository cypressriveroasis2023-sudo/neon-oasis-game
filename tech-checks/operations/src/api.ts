import {readConnectionDiagnostic,type ConnectionDiagnostic} from './connectionDiagnostics';
import {IT_DAILY_ONLY} from '../../it-feature-availability';
import {reconcileFleetSnapshot,type FleetSnapshot} from './fleetSnapshot';
import {validateCameraHealth} from './fieldCameraHealth';
import {checkedFieldMap} from './gpsPersistence';
import {CAMERA_AUTO_REFRESH_MS,PROOF_PRESENTATION_BUDGET_MS} from './refreshCadence';
import {readExactProductConnections} from './exactProductConnection';
export type ApiResponse<T = any> = { data: T };
export class OperationsApiError extends Error {
  response: { status: number; data: { error: string } };
  constructor(message: string, status = 503) {
    super(message);
    this.name = 'OperationsApiError';
    this.response = { status, data: { error: message } };
  }
}
const endpoint = 'https://tughscoxralhofrckvxy.supabase.co/functions/v1/cos-operations-pages';
// Unit camera status is served by its own function, so the board's own
// function - a frozen, hash-pinned artifact - is left exactly as it is.
// Authentication, origins and CORS are the same handler behind both. These two
// paths are kept in step with the function's own list by a test, rather than
// imported, so every existing harness that compiles this file keeps working.
const unitCameraStatusEndpoint = 'https://tughscoxralhofrckvxy.supabase.co/functions/v1/cos-unit-camera-status';
const unitCameraStatusPaths = ['/api/unit-camera-status', '/api/unit-camera-status/edit', '/api/unit-camera-status/troubleshoot', '/api/unit-camera-status/link-a', '/api/unit-camera-status/vcc-move', '/api/unit-camera-status/router-swap', '/api/unit-camera-status/troubleshoot-close', '/api/unit-camera-status/check-now'];
const endpointFor = (path: string) => unitCameraStatusPaths.includes(path) ? unitCameraStatusEndpoint : endpoint;
type ParentSession = { token: string; role: string };
// Only reviewed snapshot routes may share a pending read. A logical GET alone
// is not enough: new routes can perform work or have independent-read semantics.
const sharedReadPaths = new Set([
  '/api/field-map', '/api/routers', '/api/camera-health/summary-v3', '/api/vrm-portal', '/api/vrm-fleet',
]);
const pendingReads = new Map<string, Promise<ApiResponse>>();
const fleetSnapshots=new Map<string,{value:FleetSnapshot;at:number}>();
type FleetReads={revision:number;health:Promise<FleetSnapshot['health']>;fieldMap:Promise<FleetSnapshot['fieldMap']>;connectionMap:Promise<FleetSnapshot['fieldMap']>;paired:Promise<FleetSnapshot>};
const pendingFleetSnapshots=new Map<string,FleetReads>();
// James, 15 Dec 2026 ("Cos loading time is super slow"): every screen that asked for the saved board, and every
// listener of a new board, downloaded and parsed the whole 1.1 MB board again. A board this session read in the
// last minute is reused; a forced read, a new session or a hidden page still reads it again.
const DURABLE_REUSE_MS=60000,durableFetchedAt=new Map<string,number>();
let fleetRevision=0,privateSessionRevision=0;
let durableFleetEnabled=false,durableFleetStatus:any=null;
export function savedFleetStatus(){return durableFleetStatus;}
export function usesDurableFleetBoard(){return durableFleetEnabled;}
const publishDurableStatus=(value:any)=>{durableFleetStatus=value;window.dispatchEvent?.(new Event('cos-durable-fleet-status'));};
// Reasons contain no token or identity. Missing/unknown reasons remain hard stops.
function invalidatePrivateData(reason:'token-renewed'|'parent-timeout'|'authentication-denied'|'security-hide', path?: string) {
 window.dispatchEvent?.(Object.assign(new Event('cos-private-data-invalidated'),{detail:{reason, ...(path?{path}:{})}}));
}
function clearSharedReads(){pendingReads.clear();fleetSnapshots.clear();pendingFleetSnapshots.clear();durableFetchedAt.clear();fleetRevision++;}
if(typeof window!=='undefined'){
 window.addEventListener?.('cos-private-data-invalidated',()=>{privateSessionRevision++;durableFleetStatus=null;clearSharedReads();});
 window.addEventListener?.('pagehide',()=>{privateSessionRevision++;durableFleetStatus=null;clearSharedReads();});
 window.addEventListener?.('message',event=>{if(event.origin===location.origin&&event.source===window.parent&&event.data?.type==='COS_OPERATIONS_HIDE_PRIVATE_EVIDENCE'){privateSessionRevision++;durableFleetStatus=null;clearSharedReads();}});
}
let tokenRequest: Promise<ParentSession> | null = null;
let lastVerifiedSession: ParentSession | null = null;
function requestParentToken(): Promise<ParentSession> {
  if (window.parent === window || location.origin === 'null') {
    invalidatePrivateData('authentication-denied');
    return Promise.reject(new OperationsApiError('Open Operations from the Tech Check platform to use your existing account.', 401));
  }
  if (tokenRequest) return tokenRequest;
  const requestId = crypto.randomUUID();
  const request = new Promise<ParentSession>((resolve, reject) => {
    let timer = 0;
    const cleanup = () => { window.removeEventListener('message', receive); window.clearTimeout(timer); };
    const receive = (event: MessageEvent) => {
      if (event.origin !== location.origin || event.source !== window.parent) return;
      const message = event.data;
      if (!message || message.type !== 'COS_OPERATIONS_TOKEN_RESPONSE' || message.requestId !== requestId) return;
      cleanup();
      const queueMode = new URLSearchParams(location.search).get('mode') === 'production-assignments';
      if (!(queueMode ? ['it','service'].includes(message.role) : new URLSearchParams(location.search).get('mode') === 'fleet' ? message.role === 'it' : message.role === 'owner') || typeof message.accessToken !== 'string' || !message.accessToken.trim()) {
        invalidatePrivateData('authentication-denied');
        reject(new OperationsApiError('Your existing Tech Check session is unavailable. Return to Tech Check and sign in again.', 401));
      } else {
        const session = { token: message.accessToken, role: message.role };
        if (lastVerifiedSession && (lastVerifiedSession.token !== session.token || lastVerifiedSession.role !== session.role)) {
          clearSharedReads();
          // A changed bearer is only a recovery candidate, never proof of the same actor.
          invalidatePrivateData(lastVerifiedSession.role === session.role ? 'token-renewed' : 'authentication-denied');
        }
        lastVerifiedSession = session;
        resolve(session);
      }
    };
    window.addEventListener('message', receive);
    timer = window.setTimeout(() => {
      cleanup();
      invalidatePrivateData('parent-timeout');
      reject(new OperationsApiError('Operations could not verify the current Tech Check session. Return to the platform and refresh.', 401));
    }, 10000);
    window.parent.postMessage({ type: 'COS_OPERATIONS_TOKEN_REQUEST', requestId }, location.origin);
  });
  tokenRequest = request;
  void request.then(() => { if (tokenRequest === request) tokenRequest = null; }, () => { if (tokenRequest === request) tokenRequest = null; });
  return request;
}
export function permitsTechnicianRequest(method: string, path: string, body?: unknown): boolean {
  if (method === 'GET') return path.startsWith('/api/tech/');
  return method === 'POST' && /^\/api\/tech\/it-queue\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/claim$/i.test(path) &&
    (body == null || typeof body === 'object' && !Array.isArray(body) && Object.keys(body).length === 0);
}
async function request<T = any>(method: 'GET' | 'POST', path: string, body?: unknown, options?: { signal?: AbortSignal }): Promise<ApiResponse<T>> {
  if (options?.signal?.aborted) throw new OperationsApiError('The read was cancelled.', 499);
  const mode = new URLSearchParams(location.search).get('mode');
  if (!/^\/api\/[a-zA-Z0-9_\-\/]+$/.test(path)) throw new OperationsApiError('This Operations request is unavailable.', 400);
  if (mode === 'production-assignments' && !permitsTechnicianRequest(method, path, body)) throw new OperationsApiError('This assignment view permits technician reads and taking an available IT queue visit only.', 403);
  // Always verify the current parent session before consulting pending reads.
  // A path-only promise could otherwise expose a previous account's response.
  const sessionRevision = privateSessionRevision;
  const session = await requestParentToken();
  // A write still waiting for authorization belongs to its original private view.
  // Revalidation may start fresh reads, never submit that old unsent intent.
  if (method === 'POST' && sessionRevision !== privateSessionRevision) throw new OperationsApiError('Your session changed before the save. Reload COS Operations before trying again.', 401);
  if (options?.signal?.aborted) throw new OperationsApiError('The read was cancelled.', 499);
  if (mode !== new URLSearchParams(location.search).get('mode')) throw new OperationsApiError('The Operations view changed. Refresh to verify the current session.', 401);
  if (IT_DAILY_ONLY && session.role === 'it' && path.startsWith('/api/tech/') && path !== '/api/tech/session') throw new OperationsApiError('IT assignment workflows are paused until further notice.', 403);
  if (method === 'POST' && path.startsWith('/api/tech/') && session.role !== 'it') throw new OperationsApiError('Only an IT technician can take shared IT work.', 403);
  if(method==='POST'&&path==='/api/product-connections/verify')return sendRequest<T>(method,path,session.token,body,options?.signal);
  if (method === 'POST') {
    // Reads started before or during a save cannot satisfy its fresh readback.
    // Forget their lookup entries without cancelling their existing callers.
    clearSharedReads();
    try { return await sendRequest<T>(method, path, session.token, body, options?.signal); }
    finally { clearSharedReads(); }
  }
  if (!sharedReadPaths.has(path)) return sendRequest<T>(method, path, session.token, body);
  const key = JSON.stringify([session.token, session.role, mode, path]);
  const existing = pendingReads.get(key);
  if (existing) return existing;
  const pending = sendRequest<T>(method, path, session.token, body);
  pendingReads.set(key, pending);
  try { return await pending; }
  finally { if (pendingReads.get(key) === pending) pendingReads.delete(key); }
}
async function sendRequest<T>(method: 'GET' | 'POST', path: string, token: string, body?: unknown, signal?: AbortSignal): Promise<ApiResponse<T>> {
  const scopedRead=path==='/api/product-connections'||path==='/api/product-tcp-preview';
  const sessionRevision = privateSessionRevision;
  const sessionMode = location.search;
  const obsolete = () => sessionRevision !== privateSessionRevision || token !== lastVerifiedSession?.token || sessionMode !== location.search;
  const ownerAction = method === 'POST' && /^\/api\/field-map\/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\/owner-census-(prepare|once)$/.test(path);
  const preparation = ownerAction && path.endsWith('/owner-census-prepare');
  // Saved map reads can exceed 30s. Owner actions have a75s native admission
  // bound including authentication. These are observation limits, never retry grants.
  const connectionCheck = method === 'POST' && /^\/api\/camera-health\/devices\/[0-9]+\/check$/.test(path);
  const timeoutMs = method==='POST'&&path==='/api/product-connections/verify' ? 100000 : connectionCheck ? 60000 : ownerAction ? 120000 : method === 'GET' && path === '/api/field-map' ? 90000 : 30000;
  const controller = new AbortController();
  let abortKind: 'timeout' | 'cancelled' | null = null;
  const cancel = () => { abortKind ??= 'cancelled'; controller.abort(); };
  signal?.addEventListener('abort', cancel, { once: true });
  if (signal?.aborted) cancel();
  const timer = window.setTimeout(() => { abortKind ??= 'timeout'; controller.abort(); }, timeoutMs);
  const preparationFailure = (category: 'timeout' | 'auth' | 'source_hold' | 'upstream_failure' | 'cancelled', status = 503) =>
    Object.assign(new OperationsApiError('Approved lookup preparation could not be confirmed.', status), { preparationFailure: category });
  const requireCurrent = () => {
    if (!obsolete()) return;
    if (preparation) throw preparationFailure('auth', 409);
    throw new OperationsApiError(method === 'POST'
      ? 'The save could not be confirmed. Refresh this workspace before trying again.'
      : 'Your session changed. Reload the shared view.', method === 'POST' ? 503 : 409);
  };
  try {
    let response: Response;
    try {
      response = await fetch(endpointFor(path), {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ path, method, body: body ?? null }),
        signal: controller.signal,
        cache: 'no-store',
      });
    } catch (cause) {
      if (preparation) throw preparationFailure(abortKind || 'upstream_failure');
      if(scopedRead)throw Object.assign(new OperationsApiError('Saved connection source could not be verified.',503),{diagnostic:{stage:'connection_transport',code:abortKind==='timeout'?'timeout':abortKind==='cancelled'?'cancelled':'request_failed'}});
      throw new OperationsApiError(connectionCheck ? 'The connection check could not be completed. No new result is confirmed.' : method === 'POST'
        ? 'The save could not be confirmed. Refresh this workspace before trying again.'
        : 'Operations could not connect. Retry to verify the current records.', 503);
    }
    // An obsolete request still fails, but cannot revoke a newer session. No
    // data (including a late successful body) may cross this private-view fence.
    if (obsolete()) { void response.body?.cancel().catch(() => {}); requireCurrent(); }
    const authenticationDenied = !response.ok && [401,403].includes(response.status);
    if (authenticationDenied) invalidatePrivateData('authentication-denied', path);
    if (preparation && !response.ok) {
      // Only bounded categories escape this read-only path; do not parse or expose raw errors.
      void response.body?.cancel().catch(() => {});
      throw preparationFailure([401,403].includes(response.status) ? 'auth' : response.status === 409 ? 'source_hold' : [408,504].includes(response.status) ? 'timeout' : 'upstream_failure', response.status);
    }
    let data: any;
    try { data = await response.json(); } catch {
      if (preparation) throw preparationFailure(abortKind || 'upstream_failure');
      if(scopedRead)throw Object.assign(new OperationsApiError('Saved connection source could not be verified.',response.status||503),{diagnostic:{stage:'connection_transport',code:'incomplete_response'}});
      throw new OperationsApiError('Operations returned an incomplete response. Please refresh.', response.status || 503);
    }
    if (!authenticationDenied) requireCurrent();
    if(scopedRead&&abortKind)throw Object.assign(new OperationsApiError('Saved connection source could not be verified.',503),{diagnostic:{stage:'connection_transport',code:abortKind}});
    if (ownerAction && abortKind) {
      if (preparation) throw preparationFailure(abortKind);
      throw new OperationsApiError('The save could not be confirmed. Refresh this workspace before trying again.', 503);
    }
    if(!response.ok&&scopedRead)throw Object.assign(new OperationsApiError('Saved connection source could not be verified.',response.status),{diagnostic:readConnectionDiagnostic(data?.diagnostic)});
    if (!response.ok) throw new OperationsApiError(typeof data?.error === 'string' ? data.error : 'Operations request failed.', response.status);
    if(path==='/api/session')durableFleetEnabled=data?.features?.durableFleetBoard===true;
    return { data };
  } finally { window.clearTimeout(timer); signal?.removeEventListener('abort', cancel); }
}
/** Dashboard sources can settle separately; complete views still require the pair.
 * Every source completion carries the same actor and invalidation checks. */
async function readFleet(force=false,onSaved?:(snapshot:FleetSnapshot)=>void):Promise<FleetReads>{
    // Match the camera hook's attempt clock, including parent-auth and response
    // latency. Dating the cache at completion can skip the next scheduled read.
    const requestedAt=Date.now();
    const mode=new URLSearchParams(location.search).get('mode');
    if(mode==='production-assignments')throw new OperationsApiError('Open Camera Health from your fleet dashboard.',403);
    // Re-authorize the parent before using even a cached snapshot.
    const session=await requestParentToken();
    if(mode!==new URLSearchParams(location.search).get('mode'))throw new OperationsApiError('The fleet view changed. Reload your session.',401);
    const key=JSON.stringify([session.token,session.role,mode]);
    if(durableFleetEnabled){
      const pending=pendingFleetSnapshots.get(key);if(pending)return pending;
      const reuse=fleetSnapshots.get(key),fetchedAt=durableFetchedAt.get(key);
      if(!force&&reuse&&fetchedAt&&Date.now()-fetchedAt<DURABLE_REUSE_MS){onSaved?.(reuse.value);const value=Promise.resolve(reuse.value);return {revision:reuse.value.readRevision??0,paired:value,health:value.then(v=>v.health),fieldMap:value.then(v=>v.fieldMap),connectionMap:value.then(v=>v.fieldMap)};}
      const generation=++fleetRevision,privateRevision=privateSessionRevision;
      const current=()=>generation===fleetRevision&&privateRevision===privateSessionRevision&&lastVerifiedSession?.token===session.token&&lastVerifiedSession?.role===session.role;
      const previous=fleetSnapshots.get(key);if(previous)onSaved?.(previous.value);
      const publish=(value:FleetSnapshot)=>{if(!current())return;fleetSnapshots.set(key,{value:{...value,readRevision:generation},at:Date.parse(value.readAt)});durableFetchedAt.set(key,Date.now());window.dispatchEvent?.(new Event('cos-fleet-snapshot-updated'));};
      const paired=import('./durableFleetClient').then(({durableFleetRead})=>durableFleetRead({
        read:async refresh=>(await sendRequest<any>(refresh?'POST':'GET',refresh?'/api/fleet-saved-board/refresh':'/api/fleet-saved-board',session.token,refresh?{}:undefined)).data,
        current,status:value=>{if(current())publishDurableStatus(value);},publish,
        failed:()=>{if(current())window.dispatchEvent?.(new Event('cos-fleet-snapshot-failed'));}
      },force)).then(value=>{if(!current())throw new OperationsApiError('Your fleet session changed.',409);const accepted={...value,readRevision:generation};fleetSnapshots.set(key,{value:accepted,at:Date.parse(value.readAt)});durableFetchedAt.set(key,Date.now());return accepted;});
      const health=paired.then(value=>value.health),fieldMap=paired.then(value=>value.fieldMap);
      const reads={revision:generation,paired,health,fieldMap,connectionMap:fieldMap};
      for(const part of [paired,health,fieldMap])void part.catch(()=>{});
      pendingFleetSnapshots.set(key,reads);void paired.finally(()=>{if(pendingFleetSnapshots.get(key)===reads)pendingFleetSnapshots.delete(key);}).catch(()=>{});
      return reads;
    }
    const saved=fleetSnapshots.get(key);
    if(force&&!pendingFleetSnapshots.has(key))clearSharedReads();
    if(!force&&saved&&Date.now()-saved.at<CAMERA_AUTO_REFRESH_MS)return {revision:saved.value.readRevision??0,health:Promise.resolve(saved.value.health),fieldMap:Promise.resolve(saved.value.fieldMap),connectionMap:Promise.resolve(saved.value.fieldMap),paired:Promise.resolve(saved.value)};
    // Only the newly authorized actor may see the dated complete saved pair.
    // This callback does not renew the cache or any observation timestamps.
    if(saved)onSaved?.(saved.value);
    const pending=pendingFleetSnapshots.get(key);if(pending)return pending;
    const revision=++fleetRevision;
    const current=()=>{
      if(revision!==fleetRevision||lastVerifiedSession?.token!==session.token||lastVerifiedSession?.role!==session.role||mode!==new URLSearchParams(location.search).get('mode'))throw new OperationsApiError('Your fleet session or records changed. Reload the shared view.',409);
    };
    const health=sendRequest('GET','/api/camera-health/summary-v3',session.token).then(result=>{current();return validateCameraHealth(result.data);});
    type ProofResult={receipt:any;state:'ready'|'error'|'timeout'|'rejected';diagnostic?:ConnectionDiagnostic};
    let proofCompletion:Promise<ProofResult>|undefined;
    // The presentation budget is not a discard deadline. Independently bound
    // the entire proof (including body parsing) and cancel its transport at 30s.
    const productConnections=(hash:string,ids:string[])=>{
      const controller=new AbortController();let timer=0;
      const deadline=new Promise<ProofResult>(resolve=>{timer=window.setTimeout(()=>{
        resolve({receipt:null,state:'timeout',diagnostic:{stage:'connection_transport',code:'timeout'}});controller.abort();
      },30000);});
      const attempt=()=>sendRequest<any>('GET','/api/product-connections',session.token,undefined,controller.signal)
        .then(({data})=>readExactProductConnections(data,hash,ids,Date.now())
          ?{receipt:data,state:'ready' as const}:{receipt:null,state:'rejected' as const,diagnostic:{stage:'connection_envelope' as const,code:data?.contract==='COS_EXACT_PRODUCT_CONNECTIONS_V2'&&/^[a-f0-9]{64}$/.test(data.sourceSha256)&&data.sourceSha256!==hash?'inventory_changed':'validation_rejected'}})
        .catch(cause=>({receipt:null,state:'error' as const,diagnostic:readConnectionDiagnostic(cause?.diagnostic)}));
      // A cold app open can lose the first request before it reaches the
      // network: the diagnostic is request_failed, not timeout, and the same
      // read succeeds immediately afterwards. That is why closing and
      // reopening the app works. Make that second attempt here, once, inside
      // the same 30s budget and the same abort controller, rather than showing
      // the person a failure they have to clear by hand. A timeout, a
      // cancellation, an auth refusal or a rejected envelope is a real answer
      // and is never retried.
      const response=attempt().then(first=>first.state==='error'
        &&first.diagnostic?.stage==='connection_transport'&&first.diagnostic?.code==='request_failed'
        &&!controller.signal.aborted?attempt():first);
      return Promise.race([response,deadline]).finally(()=>window.clearTimeout(timer));
    };
    // Native-only Fleet pages cannot attribute any Product-ID TCP results.
    // Avoid an unnecessary protected source read until this authenticated map
    // supplies a reviewed, complete Field Product-ID census.
    const fieldMap=sendRequest('GET','/api/field-map',session.token).then(async response=>{
      current();
      const map=checkedFieldMap(response.data),upload=(map as any).uploadInventory;
      const records=Array.isArray(upload?.records)?upload.records:[];
      const fieldIds=records.filter((r:any)=>r?.placement==='FIELD').map((r:any)=>r.productId);
      const sourceReady=upload?.contract==='COS_MHELP_UPLOAD_INVENTORY_V1'
        &&upload.countBasis==='mhelp_product_records_not_unique_physical_units'
        &&typeof upload.sourceSha256==='string'&&/^[a-f0-9]{64}$/.test(upload.sourceSha256)
        &&records.length>0&&records.length<=10000
        &&upload.summary?.totalRecords===records.length
        &&upload.summary?.fieldRecords===fieldIds.length
        &&fieldIds.length>0&&new Set(fieldIds).size===fieldIds.length
        &&fieldIds.every((id:unknown)=>typeof id==='string'&&/^[1-9][0-9]{0,14}$/.test(id));
      if(!sourceReady)return map;
      proofCompletion=productConnections(upload.sourceSha256,fieldIds);
      let timer=0;
      const budget=new Promise<null>(resolve=>{timer=window.setTimeout(()=>resolve(null),PROOF_PRESENTATION_BUDGET_MS);});
      const result=await Promise.race([proofCompletion,budget]).finally(()=>window.clearTimeout(timer));
      current();
      // Only still-valid exact proof for this census may bridge a pending read.
      // Never renew its observation/source times or carry it across a failure.
      const previous=(saved?.value.fieldMap as any)?.productConnections;
      const retained=!result&&readExactProductConnections(previous,upload.sourceSha256,fieldIds,Date.now())?previous:null;
      return {...map,productConnections:result?result.receipt:retained,productConnectionsState:result?.state||'pending',productConnectionsDiagnostic:result?.diagnostic};
    });
    // Fleet's independent placement reader must receive the completed TCP
    // source even when provider health fails and the paired cache is rejected.
    // It keeps the same actor, generation, census and transport deadline.
    const connectionMap=fieldMap.then(async map=>{
      if(!proofCompletion||(map as any).productConnectionsState!=='pending')return map;
      const result=await proofCompletion;current();
      const upload=(map as any).uploadInventory;
      const ids=upload.records.filter((r:any)=>r.placement==='FIELD').map((r:any)=>r.productId);
      const accepted=result.state==='ready'&&readExactProductConnections(result.receipt,upload.sourceSha256,ids,Date.now());
      return {...map,productConnections:accepted?result.receipt:null,
        productConnectionsState:result.state==='ready'&&!accepted?'rejected':result.state,
        productConnectionsDiagnostic:result.state==='ready'&&!accepted?{stage:'connection_envelope',code:'validation_rejected'}:result.diagnostic};
    });
    void connectionMap.catch(()=>{});
    const read: FleetReads={revision,health,fieldMap,connectionMap,paired:Promise.all([health,fieldMap]).then(([health,map])=>{
      current();const value={...reconcileFleetSnapshot(health,map),readStartedAt:requestedAt,readRevision:revision};fleetSnapshots.set(key,{value,at:requestedAt});window.dispatchEvent?.(new Event('cos-fleet-snapshot-updated'));return value;
    }).catch(cause=>{if(revision===fleetRevision&&lastVerifiedSession?.token===session.token&&mode===new URLSearchParams(location.search).get('mode')){fleetSnapshots.delete(key);window.dispatchEvent?.(new Event('cos-fleet-snapshot-failed'));}throw cause;})};
    // Publish only into this generation's successful pair. A failed pair,
    // refresh, write, hide, account/role/mode change cannot be revived by proof.
    void read.paired.then(async initial=>{
      if(!proofCompletion||(initial.fieldMap as any).productConnectionsState!=='pending')return;
      const result=await proofCompletion;
      current();
      if(fleetSnapshots.get(key)?.value!==initial)return;
      const map=initial.fieldMap as any,upload=map.uploadInventory;
      const ids=upload.records.filter((r:any)=>r.placement==='FIELD').map((r:any)=>r.productId);
      const accepted=result.state==='ready'&&readExactProductConnections(result.receipt,upload.sourceSha256,ids,Date.now());
      const value={...initial,fieldMap:{...map,productConnections:accepted?result.receipt:null,
        productConnectionsState:result.state==='ready'&&!accepted?'rejected':result.state,productConnectionsDiagnostic:result.state==='ready'&&!accepted?{stage:'connection_envelope',code:'validation_rejected'}:result.diagnostic}};
      fleetSnapshots.set(key,{value,at:requestedAt});
      window.dispatchEvent?.(new Event('cos-fleet-snapshot-updated'));
      window.dispatchEvent?.(new Event('cos-fleet-proof-updated'));
    }).catch(()=>{});
    // A source-only caller must not leave the optional pair's rejection unhandled.
    void read.paired.catch(()=>{});
    // Deliver pair errors immediately, but keep sharing a still-running source.
    // Invalidated reads may settle after a newer read has claimed the same key.
    void Promise.allSettled([health,fieldMap]).then(()=>{if(pendingFleetSnapshots.get(key)===read)pendingFleetSnapshots.delete(key);});
    pendingFleetSnapshots.set(key,read);return read;
}
async function readFleetConnectionMap(force=false,expectedSourceSha?:string){
 let read=await readFleet(force),map=await read.connectionMap;
 if(map.productConnectionsDiagnostic?.code==='inventory_changed'
   ||expectedSourceSha&&map.uploadInventory?.sourceSha256!==expectedSourceSha){
  // Preserve the existing single authority reload; this does not re-probe.
  clearSharedReads();read=await readFleet(true);map=await read.connectionMap;
 }
 return {map,revision:read.revision};
}
export const api = {
  usesDurableFleetBoard,
  fleetReadRevision:()=>fleetRevision,
  adoptProductConnections:(receipt:unknown)=>{
    if(!lastVerifiedSession)return false;const mode=new URLSearchParams(location.search).get('mode'),key=JSON.stringify([lastVerifiedSession.token,lastVerifiedSession.role,mode]),saved=fleetSnapshots.get(key),upload=(saved?.value.fieldMap as any)?.uploadInventory;
    if(!saved||!upload||!readExactProductConnections(receipt,upload.sourceSha256,upload.records.filter((r:any)=>r.placement==='FIELD').map((r:any)=>r.productId),Date.now()))return false;
    fleetSnapshots.set(key,{...saved,value:{...saved.value,fieldMap:{...saved.value.fieldMap,productConnections:receipt,productConnectionsState:'ready'} as FleetSnapshot['fieldMap']}});return true;
  },
  // Capture before asynchronous draft preparation, not after it has already crossed a session boundary.
  captureSession: () => { const revision=privateSessionRevision; return () => revision===privateSessionRevision; },
  get: <T = any>(path: string) => request<T>('GET', path),
  post: <T = any>(path: string, body?: unknown, options?: { signal?: AbortSignal }) => request<T>('POST', path, body, options),
  fleet: async(force=false,onSaved?:(snapshot:FleetSnapshot)=>void):Promise<FleetSnapshot>=>(await readFleet(force,onSaved)).paired,
  fleetConnectionMap:async(force=false,expectedSourceSha?:string):Promise<FleetSnapshot['fieldMap']>=>(await readFleetConnectionMap(force,expectedSourceSha)).map,
  fleetConnectionMapRead:readFleetConnectionMap,
  fleetSource:async<K extends 'health'|'fieldMap'>(source:K,force=false):Promise<FleetSnapshot[K]>=>await (await readFleet(force))[source] as FleetSnapshot[K],
};
const legacyRoutes = new Set(['today', 'calendar', 'attention', 'review', 'assign', 'team', 'units', 'handoffs', 'history', 'activity', 'accounts', 'more', 'testcenter', 'it', 'service', 'vision', 'camera-health', 'logout', 'operations', 'production-return']);
export function openLegacy(route: string) {
  if (!legacyRoutes.has(route) || window.parent === window || location.origin === 'null') return;
  window.parent.postMessage({ type: 'COS_OPERATIONS_NAVIGATE', route }, location.origin);
}
