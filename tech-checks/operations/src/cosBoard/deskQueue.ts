import type {DeskAnswer,DeskCamera,DeskClip,DeskSegment} from '../cameraDesk';
import {deskCoverage} from './deskCoverage';

export type Gap={camera:string;begin:number;end:number;reason:string};
export type Part={camera:DeskCamera;clip:DeskClip};
export type Job={id:number;unit:string;cameras:DeskCamera[];begin:number;seconds:number;state:'Queued'|'Working'|'Complete'|'Partial'|'Cancelled';done:number;total:number;parts:Part[];gaps:Gap[];stop:boolean;message:string};
type API={search(id:number,b:number,e:number):Promise<DeskAnswer<DeskSegment[]> & {camera?:string}>;clip(id:number,b:number,s:number,label?:string,proof?:boolean):Promise<DeskAnswer<DeskClip>>};
const cap=192*1024*1024;
const release=(c:DeskClip)=>{if(c.file&&c.url?.startsWith('blob:'))URL.revokeObjectURL(c.url);};
// One pull/search at a time across all Camera Desk instances in this signed-in
// board. Keep videos device-local; the queue survives card navigation only.
export function makeDeskQueue(api:API,can:()=>boolean,limit=cap){
  let next=0,running=false,dead=false;
  let tail:Promise<unknown>=Promise.resolve();
  function exclusive<T>(f:()=>Promise<T>):Promise<T>{const p=tail.then(f);tail=p.catch(()=>{});return p;}
  const jobs:Job[]=[], listeners=new Set<()=>void>();
  const used=()=>jobs.reduce((n,j)=>n+j.parts.reduce((m,p)=>m+p.clip.bytes,0),0);
  const change=()=>{for(const f of listeners)f();};
  const allowed=()=>!dead&&can();
  const gap=(j:Job,cam:DeskCamera,b:number,e:number,reason:string)=>{
    if(e>b)j.gaps.push({camera:cam.name,begin:b,end:e,reason});
  };
  const stopped=(j:Job)=>j.stop||!allowed();
  const failure=(e:string)=>/refus|sign in|forbidden|unauthor|password|different camera|identity/i.test(e);
  async function collect(j:Job,cam:DeskCamera){
    const b=j.begin,e=b+j.seconds;let t=b;
    if(stopped(j))return;
    j.message='Checking '+cam.name;change();
    const r=await exclusive(()=>stopped(j)?Promise.resolve({ok:false,error:'Stopped'} as const):api.search(cam.id,b,e));
    if(stopped(j))return;
    if(!r.ok||(r.camera&&r.camera!==cam.name)){
      gap(j,cam,b,e,r.ok?'Camera identity did not match':r.error);j.done+=j.seconds;return;
    }
    const coverage=deskCoverage(r.data,b,e);
    const ranges=coverage.recorded;
    for(const segment of ranges){
      const from=Math.max(b,Math.ceil(segment.begin)),to=Math.min(e,Math.floor(segment.end));
      if(t<from){gap(j,cam,t,from,r.warnings?.length?'Recording unverified':'No recording listed');j.done+=from-t;t=from;}
      if(to<=t)continue;
      while(t<to&&!stopped(j)){
        if(used()>=limit){gap(j,cam,t,e,'Device memory limit reached. Save completed files and request the remaining time.');j.done+=e-t;return;}
        const remaining=to-t;
        if(remaining<5){gap(j,cam,t,to,'Less than five seconds remain in listed recording');j.done+=remaining;t=to;break;}
        const length=remaining>55&&remaining<60?remaining-5:Math.min(55,remaining);
        j.message=cam.name+' · part '+(j.parts.length+1);change();
        let part=await exclusive(()=>stopped(j)?Promise.resolve({ok:false,error:'Stopped'} as const):api.clip(cam.id,t,length,undefined,true));
        if(stopped(j)){if(part.ok)release(part.data);return;}
        if(!part.ok&&!failure(part.error))part=await exclusive(()=>stopped(j)?Promise.resolve({ok:false,error:'Stopped'} as const):api.clip(cam.id,t,Math.min(15,length),undefined,true));
        if(stopped(j)){if(part.ok)release(part.data);return;}
        if(!part.ok){const end=failure(part.error)?e:t+length;gap(j,cam,t,end,part.error);j.done+=end-t;t=end;if(t===e)return;continue;}
        const c=part.data;
        if(c.cameraId!==cam.id||c.camera!==cam.name||c.begin!==t||!c.file||c.file.size!==c.bytes||!c.url||!Number.isFinite(c.seconds)||c.seconds<=0){
          release(c);gap(j,cam,t,e,'Clip identity or duration could not be verified');j.done+=e-t;return;
        }
        if(used()+c.bytes>limit){release(c);gap(j,cam,t,e,'Device memory limit reached. Save completed files and request the remaining time.');j.done+=e-t;return;}
        j.parts.push({camera:cam,clip:{...c,unit:j.unit}});
        // Whole-second requests cannot claim fractional gaps are fully recorded.
        const advance=Math.min(length,remaining,Math.floor(c.seconds));
        if(advance<=0){gap(j,cam,t,t+length,'Returned less than one second; cannot resume accurately');t+=length;j.done+=length;}
        else{if(!c.receipt)gap(j,cam,t,t+advance,'Video received; identity or upload receipt unverified');t+=advance;j.done+=advance;}
        change();
      }
      if(stopped(j))return;
    }
    if(t<e){gap(j,cam,t,e,r.warnings?.length?'Recording unverified':'No recording listed');j.done+=e-t;}
  }
  async function drain(){
    if(running||!allowed())return;
    running=true;
    try{
      for(;;){
        if(!allowed())break;
        const j=jobs.find(x=>x.state==='Queued');if(!j)break;
        j.state='Working';change();
        try{for(const cam of j.cameras){if(stopped(j))break;await collect(j,cam);change();}}
        catch{j.message='Connection interrupted. Completed files are retained.';j.gaps.push({camera:'Request',begin:j.begin,end:j.begin+j.seconds,reason:'Remaining coverage unverified'});}
        j.state=j.stop||!allowed()?'Cancelled':j.gaps.length?'Partial':'Complete';
        j.message=j.state==='Complete'?'Requested recording parts returned':j.state==='Cancelled'?'Stopped. Completed files retained.':'Review the missing or unverified intervals.';
        change();
      }
    }finally{running=false;}
  }
  function add(unit:string,cameras:DeskCamera[],begin:number,seconds:number){
    if(!allowed()||!Number.isSafeInteger(begin)||!Number.isSafeInteger(seconds)||seconds<5||seconds>1800||begin+seconds>Math.floor(Date.now()/1000)||!cameras.length||cameras.length>32)return null;
    const ids=new Set(cameras.map(c=>c.id));if(ids.size!==cameras.length)return null;
    if(jobs.length>=12||used()>=limit)return null;
    const same=jobs.find(j=>['Queued','Working'].includes(j.state)&&j.unit===unit&&j.begin===begin&&j.seconds===seconds&&j.cameras.map(c=>c.id).join(',')===cameras.map(c=>c.id).join(','));
    if(same)return same;
    const job:Job={id:++next,unit,cameras:[...cameras],begin,seconds,state:'Queued',done:0,total:seconds*cameras.length,parts:[],gaps:[],stop:false,message:'Waiting'};
    jobs.push(job);change();void drain();return job;
  }
  return {jobs,add,exclusive,subscribe(f:()=>void){listeners.add(f);return ()=>listeners.delete(f);},active:()=>running||jobs.some(j=>j.state==='Queued'),stop(j:Job){j.stop=true;if(j.state==='Queued')j.state='Cancelled';change();},remove(j:Job){if(j.state==='Working'||j.state==='Queued')return;for(const p of j.parts)release(p.clip);const i=jobs.indexOf(j);if(i>=0)jobs.splice(i,1);change();},reset(){for(const j of jobs){j.stop=true;for(const p of j.parts)release(p.clip);}jobs.length=0;change();},destroy(){dead=true;for(const j of jobs){j.stop=true;for(const p of j.parts)release(p.clip);}jobs.length=0;listeners.clear();}};
}
export type DeskQueue=ReturnType<typeof makeDeskQueue>;
