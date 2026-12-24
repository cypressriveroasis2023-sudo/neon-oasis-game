// A file can be kept or attached only if the authenticated camera retrieval
// issued a receipt for these exact bytes. No raw file, URL or camera address
// supplied by a browser can manufacture camera evidence.
const te = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const un64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
export const maxFile = 24 * 1024 * 1024;
export const digest = async (b: ArrayBuffer) => hex(await crypto.subtle.digest('SHA-256',b));
const key = (secret: string) => crypto.subtle.importKey('raw',te.encode('cos-desk-file-v1:'+secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
export type Receipt = {v:1; user:string; cameraId:number; sourceId:number; camera:string; unit:string; begin:number; seconds:number; requestedSeconds:number; bytes:number; sha:string; exp:number};
export async function issue(secret:string, meta:Omit<Receipt,'v'|'sha'|'exp'>, bytes:Blob, now=Date.now()) {
  if (!bytes.size || bytes.size>maxFile) return null;
  const r:Receipt = {...meta,v:1,sha:await digest(await bytes.arrayBuffer()),exp:now+12*3600_000};
  const p=b64(te.encode(JSON.stringify(r)));
  return p+'.'+b64(new Uint8Array(await crypto.subtle.sign('HMAC',await key(secret),te.encode(p))));
}
export async function readReceipt(secret:string,token:string,user:string,now=Date.now()):Promise<Receipt|null> {
  try {
    if (!secret || token.length>3000 || !/^[\w-]+\.[\w-]+$/.test(token)) return null;
    const [p,s]=token.split('.');
    if (!await crypto.subtle.verify('HMAC',await key(secret),un64(s),te.encode(p))) return null;
    const r=JSON.parse(new TextDecoder().decode(un64(p))) as Receipt;
    if (r.v!==1 || r.user!==user || !Number.isSafeInteger(r.exp) || r.exp<now || !/^[a-f0-9]{64}$/.test(r.sha) ||
      !Number.isSafeInteger(r.cameraId)||r.cameraId<1||!Number.isSafeInteger(r.sourceId)||r.sourceId<1||
      !r.camera||typeof r.camera!=='string'||!r.unit||typeof r.unit!=='string'||
      !Number.isSafeInteger(r.begin)||r.begin<1700000000||
      !Number.isFinite(r.seconds)||r.seconds<0||r.seconds>120||
      !Number.isInteger(r.requestedSeconds)||r.requestedSeconds<5||r.requestedSeconds>55||
      !Number.isSafeInteger(r.bytes)||r.bytes<1||r.bytes>maxFile) return null;
    return r;
  } catch { return null; }
}
export async function checkedFile(req:Request,r:Receipt):Promise<Blob|null> {
  // Read at most the signed size, even with no Content-Length or a malicious header.
  if (!/^video\/mp4$/i.test(req.headers.get('content-type')||'') || !req.body) return null;
  const n=req.headers.get('content-length');
  if(n!==null && Number(n)!==r.bytes) return null;
  const reader=req.body.getReader(), data=new Uint8Array(r.bytes); let at=0;
  try {
    for (;;) {
      const {value,done}=await reader.read(); if(done) break;
      if(at+value.length>data.length){ await reader.cancel(); return null; }
      data.set(value,at); at+=value.length;
    }
    if(at!==r.bytes || await digest(data.buffer)!==r.sha) return null;
    return new Blob([data],{type:'video/mp4'});
  } catch {return null;} finally {reader.releaseLock();}
}
const unitKey=(s:string)=>s.toUpperCase().replace(/[^A-Z0-9]/g,'');
export function fitsCase(work:any,r:Receipt) {
  return Number.isFinite(work?.begin)&&Number.isFinite(work?.end)&&r.begin>=work.begin&&
    r.begin+Math.max(r.seconds,r.requestedSeconds)<=work.end&&Array.isArray(work.cameras)&&
    work.cameras.some((c:any)=>c.id===r.cameraId&&typeof c.unit==='string'&&unitKey(c.unit)===unitKey(r.unit));
}
export const attachmentName=(r:Receipt)=>[r.cameraId,r.begin,Math.round(r.seconds*1000),r.sha,b64(te.encode(r.camera))].join('_')+'.mp4';
export function attachmentInfo(n:string) {
  const m=/^(\d+)_(\d+)_(\d+)_([a-f0-9]{64})_([\w-]+)\.mp4$/.exec(n);
  if(!m) return null;
  try {return {cameraId:Number(m[1]),begin:Number(m[2]),seconds:Number(m[3])/1000,sha:m[4],camera:new TextDecoder().decode(un64(m[5]))};}catch{return null;}
}
