// Synthetic replay only. No credentials, network, database writes, or UI wiring.
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const product = /^[1-9]\d{0,15}$/;
const hour = 3_600_000;
// Candidate pilot limits, not a statement about live health or a production SLA.
export const pilotLimits = Object.freeze({eventAge: 24*hour, bindingAge: 7*24*hour, feedAge: 15*60_000});
const watchKey = (d,c) => d+'/'+(c ?? 'recorder');
const targetKey = (u,p,ch) => u+'/'+p+'/'+ch;
const versionKey = b => JSON.stringify([b.cosId,b.productId,b.channel,b.device,b.camera??null,b.verifiedAt,b.boundSince??null,b.fieldSince]);
const isStamp = n => Number.isSafeInteger(n) && n>0;
const validId = s => typeof s==='string' && uuid.test(s);
const validProduct = s => typeof s==='string' && product.test(s);
const inWindow = (t,now,limit) => isStamp(t)&&t<=now&&now-t<=limit;
const counts = (items,key) => {
  const out = new Map();
  for (const item of items) { const k = key(item); out.set(k,(out.get(k)??0)+1); }
  return out;
};
const validSource = e => e && validId(e.device) && (e.camera===undefined||validId(e.camera));
const validBinding = b => validSource(b)&&validId(b.cosId)&&validProduct(b.productId)&&
  (b.camera===undefined?b.channel==='recorder':Number.isInteger(b.channel)&&b.channel>=1&&b.channel<=256);
const unique = (count,key) => count.get(key)===1;

function eligibleBindings(bindings, inventory, now) {
  const inv = inventory.filter(x=>x&&validId(x.cosId)&&validProduct(x.productId));
  const uuids = counts(inv,x=>x.cosId), products = counts(inv,x=>x.productId);
  const active = new Map(inv.filter(x=>x.placement==='field'&&x.active===true&&x.support===false&&x.held===false&&
    unique(uuids,x.cosId)&&unique(products,x.productId)&&inWindow(x.fieldSince,now,Number.MAX_SAFE_INTEGER)).map(x=>[x.cosId+'/'+x.productId,x.fieldSince]));
  const candidates = bindings.filter(validBinding);
  const wCounts = counts(candidates,b=>watchKey(b.device,b.camera));
  const cameraCounts = counts(candidates.filter(b=>b.camera!==undefined),b=>b.camera);
  const tCounts = counts(candidates,b=>targetKey(b.cosId,b.productId,b.channel));
  const byDevice = new Map();
  for(const b of candidates){
    if(!byDevice.has(b.device)) byDevice.set(b.device,new Set());
    byDevice.get(b.device).add(b.cosId+'/'+b.productId);
  }
  return candidates.filter(b=>b.verified===true&&inWindow(b.verifiedAt,now,pilotLimits.bindingAge)&&
    (b.boundSince===undefined||inWindow(b.boundSince,b.verifiedAt,Number.MAX_SAFE_INTEGER))&&
    isStamp(b.fieldSince)&&b.fieldSince===active.get(b.cosId+'/'+b.productId)&&b.fieldSince<=b.verifiedAt&&
    (b.camera===undefined||unique(cameraCounts,b.camera))&&byDevice.get(b.device)?.size===1&&
    unique(wCounts,watchKey(b.device,b.camera))&&unique(tCounts,targetKey(b.cosId,b.productId,b.channel)));
}

// events must be emitted by the trusted mailbox parser, never consumed from HTTP/UI.
// In production the adapter must also supply a complete cursor/checkpoint. This
// pure harness models its result; verified mailbox/auth is outside this module.
export function replayValarmPilot({previous=[],events=[],bindings=[],inventory=[],now,feed}){
  if(!isStamp(now)) return {checkpoint:[],cards:[]};
  const bs=eligibleBindings(bindings,inventory,now), state=new Map();
  const bySource = new Map(bs.map(b=>[watchKey(b.device,b.camera),b]));
  const byVersion = new Map(bs.map(b=>[versionKey(b),b]));
  function apply(b, occurredAt, observedState) {
    // Baseline starts at verifiedAt unless authoritative historical effective time is supplied.
    if(!inWindow(occurredAt,now,pilotLimits.eventAge)||occurredAt<Math.max(b.fieldSince,b.boundSince??b.verifiedAt)) return;
    const version=versionKey(b), old=state.get(version);
    if(!old||occurredAt>old.occurredAt){state.set(version,{version,occurredAt,state:observedState}); return;}
    if(occurredAt===old.occurredAt&&observedState!==old.state)
      state.set(version,{version,occurredAt,state:'conflict'});
  }
  for(const old of previous) if(old&&byVersion.has(old.version)&&['failing','recovered','conflict'].includes(old.state))
    apply(byVersion.get(old.version),old.occurredAt,old.state);
  for(const e of events){
    if(!validSource(e)||!['failing','recovered'].includes(e.state)) continue;
    const b=bySource.get(watchKey(e.device,e.camera));
    if(b) apply(b,e.occurredAt,e.state);
  }
  const feedFresh=feed?.complete===true&&inWindow(feed.checkedAt,now,pilotLimits.feedAge);
  const cards=bs.map(b=>{
    const event=state.get(versionKey(b)), base={productId:b.productId,label:b.channel==='recorder'?'Recorder':`Camera ${b.channel}`};
    return !feedFresh||!event||event.state==='conflict'?{...base,state:'not_verified'}:
      {...base,state:event.state==='failing'?'failure_reported':'recovery_reported',occurredAt:event.occurredAt};
  }).sort((a,b)=>a.productId.localeCompare(b.productId)||a.label.localeCompare(b.label));
  return {checkpoint:[...state.values()].sort((a,b)=>a.version.localeCompare(b.version)),cards};
}
