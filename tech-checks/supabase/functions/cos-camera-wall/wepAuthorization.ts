// Pure, server-side preparation for the Avigilon WEP partner integration.
// Official reference: https://docs.avigilon.com/bundle/web-endpoint-api/page/authorization.htm
// No network I/O, no logging, no persistence. Do not use until the partner login/logout
// contract and exact endpoint TLS identity are verified. Browser callers must never import this.
export const WEP_SECRET_NAMES = Object.freeze({
  nonce: 'AVIGILON_WEP_USER_NONCE',
  key: 'AVIGILON_WEP_USER_KEY',
  integrationId: 'AVIGILON_WEP_INTEGRATION_ID',
});
export function wepConfigurationPresence(readEnv: (name: string)=>string|undefined) {
  const present = (name: string) => {const value=readEnv(name);return typeof value==='string'&&!!value.trim();};
  // A pasted label or a second value ("User Nonce: ...") has a colon or a space; the token would
  // be malformed and the recorder refuses it. Report the shape problem, never the value.
  const clean = (name: string) => {const value=(readEnv(name)??'').trim();return !!value&&!/[:\s]/.test(value)&&value.length<=96;};
  const noncePresent = present(WEP_SECRET_NAMES.nonce);
  const keyPresent = present(WEP_SECRET_NAMES.key);
  const nonceClean = clean(WEP_SECRET_NAMES.nonce), keyClean = clean(WEP_SECRET_NAMES.key);
  return {configured: noncePresent && keyPresent && nonceClean && keyClean, noncePresent, keyPresent, nonceClean, keyClean, integrationIdPresent: present(WEP_SECRET_NAMES.integrationId)};
}
/**
 * Vendor documented SHA-256, not HMAC: hash UTF-8 bytes of Unix seconds followed by userKey.
 * Keep all output private. The complete login envelope and omitted-identifier wire form are
 * intentionally NOT implemented until the partner-provided reference is verified.
 * @param {{nonce:string,key:string,integrationId?:string,timestampSeconds?:number}} input
 */
export async function wepAuthorizationParts(input: {nonce:string,key:string,integrationId?:string,timestampSeconds?:number}) {
  if(!input) throw Error('Invalid WEP authorization configuration.');
  const {nonce,key,integrationId,timestampSeconds=Math.floor(Date.now()/1000)}=input;
  if(typeof nonce!=='string'||!nonce.trim()||nonce.includes(':')||typeof key!=='string'||!key.trim()||
     (integrationId!==undefined&&(typeof integrationId!=='string'||!integrationId.trim()||integrationId.includes(':'))) ||
     !Number.isSafeInteger(timestampSeconds)||timestampSeconds<=0) throw Error('Invalid WEP authorization configuration.');
  const timestamp = String(timestampSeconds);
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(timestamp+key));
  const hex=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
  return {nonce,timestamp,hex,...(integrationId===undefined?{}:{integrationId})};
}

/** A status response is configuration presence, never confirmation of credentials or video. */
export function wepReadiness(readEnv: (name:string)=>string|undefined) {
  return {ok:true,...wepConfigurationPresence(readEnv),
    authenticationVerified:false,channelInventoryVerified:false,liveVideoVerified:false,recordedPlaybackVerified:false,
    pilotEnabled:false,scope:'Configuration presence only; partner reference and exact trusted pilot endpoint required.'};
}
