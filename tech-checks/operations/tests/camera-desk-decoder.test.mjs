import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import LibAV from '../src/deskPlayback/decoder/libav-cos-preview.mjs';
const decoder=new URL('../src/deskPlayback/decoder/',import.meta.url);
const read=(name)=>readFileSync(new URL(name,decoder));
const sha=(data)=>createHash('sha256').update(data).digest('hex');
const wasm='libav-0.21.8.0.3-cos-preview.wasm.wasm';
const factory='libav-0.21.8.0.3-cos-preview.wasm.mjs';
const notices=new URL('../public/decoder-notices/',import.meta.url);
const sourceName='cos-preview-corresponding-source.tar.gz';
const partSizes=[4194304,4194304,4194304,4067853];
function leb(b,p){let n=0,s=0;for(let i=0;i<5;i++){const x=b[p++];n+=(x&127)*2**s;if(!(x&128))return [n,p];s+=7;}throw Error('Invalid WASM integer');}
function tarEntries(data){const out=new Map();for(let p=0;p+512<=data.length;){const name=data.subarray(p,p+100).toString().split('\0')[0];if(!name)break;const size=parseInt(data.subarray(p+124,p+136).toString().replace(/\0/g,'').trim(),8);assert.ok(Number.isSafeInteger(size)&&size>=0);const end=p+512+size;assert.ok(end<=data.length);out.set(name,data.subarray(p+512,end));p+=512+Math.ceil(size/512)*512;}return out;}
test('Camera Desk uses the exact separate video-only decoder, 256 MiB WASM cap, and pinned corresponding source',()=>{
  assert.equal(sha(read('libav-cos-preview.mjs')),'9ffd02186dccc0e3edf84e33cfe930768f20e038d2dd87ac9d13c065e7d79100');
  assert.equal(sha(read(factory)),'df33a6c5879472d7d333ca753851bf41521622abb75656876e002621e132f060');
  const bytes=read(wasm);assert.equal(sha(bytes),'98627cd4b8dedf06f34489526d22628cd3ab1be7a8feabb4dfe898fb0f6dbef5');
  let memory;for(let p=8;p<bytes.length;){const id=bytes[p++];const [size,start]=leb(bytes,p);p=start+size;if(id!==5)continue;const [count,a]=leb(bytes,start);const [flags,b]=leb(bytes,a);const [min,c]=leb(bytes,b);const [max]=leb(bytes,c);memory={count,flags,min,max};}
  assert.deepEqual(memory,{count:1,flags:1,min:384,max:4096});
  const html=readFileSync(new URL('source.html',notices),'utf8');
  const script=readFileSync(new URL('source-download.js',notices),'utf8');
  assert.match(script,/credentials:'omit',redirect:'error',mode:'same-origin'/);
  assert.match(script,/crypto.subtle.digest\('SHA-256',bytes\)/);
  const archive=Buffer.concat(partSizes.map((size,index)=>{
    const name=sourceName+'.part0'+index;
    assert.ok(html.includes('href="./'+name+'" download'));
    const part=readFileSync(new URL(name,notices));assert.equal(part.length,size);return part;
  }));assert.equal(sha(archive),'8fe76bd3069496ac33c2c1f05c3ac349a71e872c5fb0813f9a126e72e81242ad');
  const entries=tarEntries(gunzipSync(archive));
  assert.equal(sha(entries.get('./libav/build/ffmpeg-8.0.3.tar.xz')),'6136812ea6d4e68bdba27e33c2a94382711cdf4f8602ffef056ff792bd6f9818');
  assert.equal(sha(entries.get('./libav/build/emfiberthreads-1.3.tar.gz')),'0fe933d7742de3b3213608e0fb087a1ae0d060604d5835f7c9cdfcee0fc8cbcb');
  assert.ok(entries.get('./BUILD.md')&&entries.get('./expected-binary-sha256.txt'));
  assert.equal(entries.get('./libav/configs/configs/cos-preview/ffmpeg-config.txt').toString().trim(),'--enable-demuxer=mov\n--enable-parser=hevc\n--enable-decoder=hevc\n--enable-bsf=hevc_metadata\n--enable-bsf=extract_extradata\n--enable-protocol=file');
});
test('actual patched decoder contains HEVC only, no unrelated decoder or software encoder',async()=>{
  const av=await LibAV.LibAV({noworker:true,nothreads:true,toImport:new URL(factory,decoder).pathname,wasmurl:new URL(wasm,decoder).pathname});
  try{assert.ok(await av.avcodec_find_decoder_by_name('hevc'));for(const name of ['h264','magicyuv','rv60','aac','libopenh264'])assert.equal(Boolean(await av.avcodec_find_decoder_by_name(name)),false,name);assert.equal(Boolean(await av.avcodec_find_encoder_by_name('libopenh264')),false);}finally{av.terminate();}
});
