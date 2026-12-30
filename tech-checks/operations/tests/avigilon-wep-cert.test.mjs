// COS signs a recorder's own certificate request (wepCert.ts): the request must check out, the address always comes
// from COS, the result can never sign other certificates, and a stranger's request or a changed file is refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
import {X509Certificate, createPublicKey, generateKeyPairSync, createSign, sign as nodeSign} from 'node:crypto';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const load=s=>{
  const r=ts.transpileModule(s,{reportDiagnostics:true,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}});
  assert.equal((r.diagnostics||[]).filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);
  const o={exports:{}};new Function('exports','require','module',r.outputText)(o.exports,()=>{throw Error('no import')},o);return o.exports;
};
const W=load(read('../../supabase/functions/cos-camera-wall/wepCert.ts'));
const REAL=read('./fixtures/wep-recorder-request.csr');

/* A small DER writer, only to make test requests the way a recorder would. */
const L=n=>n<128?[n]:n<256?[0x81,n]:[0x82,n>>8,n&255];
const T=(t,b)=>Buffer.concat([Buffer.from([t,...L(b.length)]),b]);
const S=(...a)=>T(0x30,Buffer.concat(a));
const O=s=>{const p=s.split('.').map(Number),o=[p[0]*40+p[1]];for(const v of p.slice(2)){const t=[];let x=v;do{t.unshift(x&127);x=Math.floor(x/128)}while(x);for(let i=0;i<t.length-1;i++)t[i]|=128;o.push(...t)}return T(6,Buffer.from(o))};
function makeCsr({kind='rsa',cn='203.0.113.7',tamper=false}={}){
  const pair=kind==='rsa'?generateKeyPairSync('rsa',{modulusLength:2048}):generateKeyPairSync('ec',{namedCurve:'P-256'});
  const spki=pair.publicKey.export({type:'spki',format:'der'});
  const subj=S(T(0x31,S(O('2.5.4.3'),T(0x0c,Buffer.from(cn)))));
  const info=S(T(2,Buffer.from([0])),subj,spki,T(0xa0,Buffer.alloc(0)));
  const alg=kind==='rsa'?S(O('1.2.840.113549.1.1.11'),T(5,Buffer.alloc(0))):S(O('1.2.840.10045.4.3.2'));
  let sig=nodeSign('sha256',info,pair.privateKey);
  if(tamper){sig=Buffer.from(sig);sig[sig.length-3]^=0x55}
  const der=S(info,alg,T(3,Buffer.concat([Buffer.from([0]),sig])));
  return '-----BEGIN CERTIFICATE REQUEST-----\n'+der.toString('base64').match(/.{1,64}/g).join('\n')+'\n-----END CERTIFICATE REQUEST-----\n';
}

test('a new COS CA can only sign server certificates, and its key comes back only as PKCS#8',async()=>{
  const ca=await W.makeCa(new Date('2026-12-30T22:00:00Z'));
  const c=new X509Certificate(ca.certPem);
  assert.equal(c.ca,true);assert.match(c.subject,/COS WEP CA/);assert.ok(c.verify(c.publicKey));
  assert.equal(c.fingerprint256.replace(/:/g,'').toLowerCase(),ca.fingerprint);
  assert.ok(ca.keyB64.length>100);assert.doesNotMatch(ca.certPem,/PRIVATE/);
  assert.ok(new Date(c.validTo)>new Date('2036-01-01'));
});

test('the recorder\'s real request (Sniper 166) is read and signed for the COS address',async()=>{
  const ca=await W.makeCa(),key=await W.importCaKey(ca.keyB64);
  const csr=await W.readCsr(REAL);assert.equal(csr.keyKind,'rsa');assert.equal(csr.keyBits,2048);
  const out=await W.signRecorder({csr,ip:'198.51.100.20',caPem:ca.certPem,caKey:key,now:new Date('2026-12-30T22:00:00Z')});
  const c=new X509Certificate(out.certPem),root=new X509Certificate(ca.certPem);
  assert.ok(c.verify(root.publicKey));assert.equal(c.ca,false);assert.ok(c.checkIssued(root));
  assert.equal(c.checkIP('198.51.100.20'),'198.51.100.20');assert.equal(c.checkIP('38.246.195.68'),undefined);
  assert.equal(c.subjectAltName,'IP Address:198.51.100.20');assert.equal(c.publicKey.export({type:'spki',format:'der'}).toString('hex'),
    createPublicKey({key:Buffer.from(csr.spki),format:'der',type:'spki'}).export({type:'spki',format:'der'}).toString('hex'));
  assert.match(out.serial,/^[0-9a-f]{32}$/);assert.equal(out.fingerprint,c.fingerprint256.replace(/:/g,'').toLowerCase());
  assert.ok(new Date(c.validTo)-new Date('2026-12-30T22:00:00Z')<826*86400e3);
});

test('EC requests work; the address in the request is ignored',async()=>{
  const ca=await W.makeCa(),key=await W.importCaKey(ca.keyB64);
  const csr=await W.readCsr(makeCsr({kind:'ec',cn:'10.0.0.1'}));assert.equal(csr.keyKind,'ec');
  const out=await W.signRecorder({csr,ip:'203.0.113.9',caPem:ca.certPem,caKey:key});
  const c=new X509Certificate(out.certPem);
  assert.equal(c.subjectAltName,'IP Address:203.0.113.9');assert.match(c.subject,/CN=203\.0\.113\.9/);assert.ok(c.verify(new X509Certificate(ca.certPem).publicKey));
});

test('a changed request, a non-request file, or no confirmed address is refused',async()=>{
  const ca=await W.makeCa(),key=await W.importCaKey(ca.keyB64);
  await assert.rejects(W.readCsr(makeCsr({tamper:true})),/does not check out/);
  await assert.rejects(W.readCsr(ca.certPem),/not a certificate request/);
  await assert.rejects(W.readCsr('hello'),/not a certificate request/);
  await assert.rejects(W.readCsr('x'.repeat(13000)),/not a certificate request/);
  const csr=await W.readCsr(makeCsr());
  for(const ip of ['','999.1.1.1','10.0.0','203.0.113.7:443','::1']) await assert.rejects(W.signRecorder({csr,ip,caPem:ca.certPem,caKey:key}),/no confirmed address/);
});

test('the signer never returns or logs the CA key',()=>{
  const src=read('../../supabase/functions/cos-camera-wall/wepCert.ts');
  assert.doesNotMatch(src,/console\./);assert.doesNotMatch(src,/fetch\(/);
});
