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
