import { decodePackets, span } from './verify.ts';
import { samples } from './fixtures.ts';
Deno.test('five seconds of H264 and HEVC decode every synthetic picture', async ()=>{
  for(const [i, sample] of samples.entries()){
    const result=await decodePackets(sample.map(s=>Uint8Array.from(atob(s), c=>c.charCodeAt(0))),i===1,64,64);
    if(result.decoded!==50||!result.strict)throw new Error('Missing decoded frames');
  }
});
Deno.test('timestamp discontinuities and duplicates cannot satisfy a sample',()=>{
  const normal=Array.from({length:50},(_,i)=>i*9000);
  if(span(normal)!==4.9||span(normal.slice(0,5))!==0||span([...normal,normal[3]])!==0||span(normal.map(n=>n>100000?n+90000:n))!==0)throw new Error('Timestamp gate');
});

import { videoMedia, parseRtp, unwrap90k, consecutive, aggregate, fragment } from './rtp.ts';
function ok(v:unknown){if(!v)throw new Error('RTP gate failed');}
Deno.test('negotiated video payload and format do not pick up trailing audio tracks',()=>{
  const m=videoMedia('v=0\r\nm=video 0 RTP/AVP 96\r\na=rtpmap:96 H264/90000\r\na=control:video\r\nm=audio 0 RTP/AVP 97\r\na=rtpmap:97 H265/90000\r\na=control:audio\r\n');
  ok(m.pt===96&&!m.hevc&&!m.section.includes('control:audio'));
});
Deno.test('strict RTP header, padding, aggregation and fragment checks',()=>{
  const bytes=new Uint8Array([0xb0,96,255,255,0,0,0,1,0,0,0,2,0,0,0,1,10,11,12,13,0x65,9,0,2]);
  const r=parseRtp(bytes);
  ok(r?.seq===65535&&r?.payload.length===2&&r.payload[0]===0x65);
  ok(parseRtp(bytes.slice(0,15))===null);
  ok(parseRtp(new Uint8Array([0,96,0,0,0,0,0,0,0,0,0,0,1]))===null);
  ok(aggregate(new Uint8Array([24,0,3,1,2]),1,1)===null);
  ok(aggregate(new Uint8Array([24,0,2,1,2]),1,1)?.[0].length===2);
  ok(fragment(new Uint8Array([28,0xc5,1]),false)===null);
  ok(fragment(new Uint8Array([28,0x85,1]),false)?.header[0]===5);
  ok(consecutive(65535,0)&&!consecutive(65534,0));
  ok(unwrap90k(4294967000,100)===4294967396);
  ok(unwrap90k(4294967396,4294967000)===4294967000);
});

import {completeSample} from './rtp.ts';
import {independentGroups,packFrames,unpackFrames} from './decode-wire.ts';
Deno.test('cut oversent recorder video only at a complete continuous sample',()=>{
  const ticks=Array.from({length:150},(_,i)=>i*3000);
  ok(completeSample(ticks,450000,5));
  ok(!completeSample(ticks.slice(0,30),450000,5));
  ok(!completeSample(ticks.filter(n=>n<150000||n>240000),450000,5));
  ok(!completeSample([...ticks,ticks[3]],450000,5));
  ok(!completeSample(ticks,440000,5));
});
Deno.test('split only at independent IDR, preserve every compressed frame',()=>{
  const a=Array.from({length:150},(_,i)=>({ts:i*3000,key:i%30===0,nals:[new Uint8Array([i%30===0?0x65:0x41,1,2])]}));
  const groups=independentGroups(a,false,1920*1080);
  ok(groups.length===3&&groups.flat().length===150&&groups.every(g=>(g[0].nals[0][0]&31)===5));
  const hevc=[{ts:0,key:true,nals:[new Uint8Array([42,1])]}, {ts:1,key:true,nals:[new Uint8Array([42,1])]}, {ts:2,key:true,nals:[new Uint8Array([38,1])]}];
  ok(independentGroups(hevc,true,75_000_000).length===2);
  const packed=packFrames(a.map(x=>x.nals[0]));
  ok(unpackFrames(packed).every((p,i)=>p.every((v,j)=>v===a[i].nals[0][j])));
  let rejected=false;try{unpackFrames(packed.subarray(0,packed.length-1));}catch{rejected=true;}ok(rejected);
});

import {VideoSequence} from './rtp.ts';
Deno.test('ignore foreign payload without concealing missing negotiated video',()=>{
  const seq=new VideoSequence();
  ok(seq.accept({pt:96,seq:100,ssrc:7},96)?.discontinuity===false);
  ok(seq.accept({pt:110,seq:3400,ssrc:7},96)===null);
  ok(seq.accept({pt:96,seq:101,ssrc:7},96)?.discontinuity===false);
  ok(seq.accept({pt:110,seq:102,ssrc:7},96)===null);
  ok(seq.accept({pt:96,seq:103,ssrc:7},96)?.discontinuity===true);
  ok(seq.accept({pt:96,seq:104,ssrc:8},96)?.ssrcChanged===true);
  ok(seq.ignored===2);
});
