import type {DeskAnswer, DeskCamera, DeskClip, DeskInfo, DeskSegment, DeskCase} from '../cameraDesk';
import {boldIcon, boldPaint} from './boardBold';
import {deskCoverage} from './deskCoverage';
import type {DeskQueue, Job} from './deskQueue';
import {sdLatestDay,type SdReport} from '../sdCards';
import {makeCompatiblePreview} from '../deskPlayback/preview';
import {isHevc} from '../deskPlayback/limits';

type Reply<T> = Promise<DeskAnswer<T>>;
type Clip = DeskClip & {kept?: DeskClip; cases?: DeskCase[]; attached?: string; caseError?: string};
type Desk = {
  cameras(unit: string): Reply<DeskCamera[]>;
  clips(unit: string): Reply<DeskClip[]>;
  requests(): Reply<DeskClip[]>;
  info(id: number): Reply<DeskInfo>;
  search(id: number, begin: number, end: number): Promise<DeskAnswer<DeskSegment[]> & {camera?: string}>;
  clip(id: number, begin: number, seconds: number, label?:string, proof?:boolean): Reply<DeskClip>;
  keep(id: number, begin: number, seconds: number, label: string): Reply<DeskClip>;
  keepFile(c:DeskClip,label:string): Reply<DeskClip>;
  fileCases(c:DeskClip): Reply<DeskCase[]>;
  attachFile(c:DeskClip,id:string): Reply<boolean>;
  toCentral(t: number): {date: string; time: string};
  toUnix(day: string, time: string): number;
};
type ElementBuilder = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, unknown> | null, ...kids: unknown[]) => HTMLElementTagNameMap[K];
type Options = {
  h: ElementBuilder;
  desk: Desk;
  unit: string;
  save: (url: string, name: string, file?: File) => HTMLButtonElement;
  can: () => boolean;
  queue: DeskQueue;
  health: ()=>SdReport|null;
  readHealth: ()=>Promise<unknown>;
  isOwner: ()=>boolean;
};
type WindowResult = ReturnType<typeof deskCoverage> & {begin: number; end: number; warnings: string[]; shown?: number};
const clock = new Intl.DateTimeFormat('en-US', {timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit', second: '2-digit'});
const dateLabel = new Intl.DateTimeFormat('en-US', {timeZone: 'America/Chicago', month: 'short', day: 'numeric', year: 'numeric'});
const time = (s: number) => clock.format(s * 1000).replace(/:00 (AM|PM)$/, ' $1');
const date = (s: number) => dateLabel.format(s * 1000);
const now = () => Math.floor(Date.now() / 1000);
const short = (name: string) => name.replace(/^.*\/\s*/, '') || name;
const duration = (s: number) => [Math.floor(s/3600) + 'h', Math.floor(s/60)%60 + 'm', Math.floor(s%60) + 's'].filter(t => !t.startsWith('0')).join(' ') || '0s';
const release = (c?: DeskClip) => { if (c?.file && c.url?.startsWith('blob:')) URL.revokeObjectURL(c.url); };
const isRecorder = (cam: DeskCamera) => /^ALI-NR/i.test(cam.model || '');
const sourceId = (cam: DeskCamera) => isRecorder(cam) ? Math.floor((cam.id - 1_000_000) / 100) : cam.id;
const lengths = [5, 10, 15, 30, 45, 55, 60, 120, 300, 600, 1800];
const mismatch = 'The reply belongs to a different camera. Refresh cameras and try again.';

export function makeDesk({h, desk, unit, save, can, queue, health, readHealth, isOwner}: Options) {
  let cameras: DeskCamera[] = [], camera: DeskCamera | undefined;
  let discovery: string[] = [], results: WindowResult | undefined;
  let busy = '', error = '', destroyed = false, view: 'Video' | 'Camera info' | 'Saved clips' | 'Downloads' | 'Health' = 'Video';
  let requestDownloads=false;
  let compare=false, custom=false, customLength=300, zoom=1, zoomAt: number|undefined;
  let downloadPart:Clip|undefined, compareJob:Job|undefined, compareAt=0, compareAll=false;
  const angles=new Set<number>();
  const playbackChecks=new Map<number,{at:number;begin:number;result:'complete'|'failed'|'partial';compatible:boolean}>();
  let preview: {clip:Clip;pending?:ReturnType<typeof makeCompatiblePreview>;url?:string;seconds?:number;frames?:number;error?:string}|undefined;
  function clearPreview(){
    const old=preview;preview=undefined;old?.pending?.cancel();
    if(old?.url)URL.revokeObjectURL(old.url);
  }
  function preparePreview(c:Clip){
    if(!c.file||!isHevc(c.codec)||destroyed||!can())return;
    body.querySelector('video')?.pause();
    clearPreview();
    const job:NonNullable<typeof preview>={clip:c};preview=job;
    try{job.pending=makeCompatiblePreview(c.file);}catch(e){job.error=e instanceof Error?e.message:'Compatible preview unavailable.';render();return;}
    render();
    void job.pending.promise.then(result=>{
      if(preview!==job||destroyed||!can()||!el.open||!el.isConnected){if(preview===job)clearPreview();return;}
      job.pending=undefined;job.url=URL.createObjectURL(result.file);job.seconds=result.seconds;job.frames=result.frames;render();
      const v=body.querySelector<HTMLVideoElement>('.dk-player video');
      if(v&&v.src===job.url)void v.play().catch(()=>{/* Native Play remains available after preparation. */});
    }).catch(e=>{
      if(preview!==job||destroyed||!can()||!el.isConnected||!el.open){if(preview===job)clearPreview();return;}
      job.pending=undefined;job.error=e instanceof Error?e.message:'Compatible preview unavailable.';render();
    });
  }
  let info: DeskInfo | undefined, readAt = 0;
  let clip: Clip | undefined, recent: DeskClip[] = [], historyNotes: string[] = [];
  const kept = new Map<string, DeskClip>();
  const initial = desk.toCentral(now() - 600);
  let day = initial.date, from = '00:00', to = '23:59', start = initial.time.slice(0,5) + ':00', length = 30;
  // Retain the actual selected second across the repeated 1 AM hour in November.
  let picked: number | undefined;
  const startAt = () => picked ?? desk.toUnix(day, start);
  const today = () => desk.toCentral(now()).date;
  const yesterday = () => desk.toCentral(desk.toUnix(today(), '00:00') - 1).date;
  const body = h('div',{class:'desk-body'});
  const summary = h('span',{class:'fl',text:'Recorded video · Camera info · Saved clips'});
  const head = h('summary',null,h('span',{class:'ft',text:'Camera Desk'}),summary);
  const el = h('details',{class:'box fold desk',id:'cardDesk'},head,body);
  boldPaint(el,'Camera Desk',head);
  const note = (text: string) => h('p',{class:'dk-note',text});
  const message = (text: string, cls = 'err') => h('p',{class:'dk-msg '+cls,role:cls === 'err'?'alert':'status',text});
  const button = (text: string, run: () => void, cls = 'dk-go alt', attrs: Record<string,unknown> = {}) =>
    h('button',{class:cls,type:'button',disabled:!!busy,onclick:()=>{ if (!busy && !destroyed && can()) run(); },text,...attrs});
  const show = (selector: string) => {
    if (!el.open || !el.isConnected || !can()) return;
    body.querySelector<HTMLElement>(selector)?.scrollIntoView({block:'nearest'});
  };
  function clearClip() {
    clearPreview();
    release(clip);
    clip = undefined;
    body.querySelector('video')?.pause();
    body.querySelector('.dk-player')?.remove();
  }
  function changeCamera(next?: DeskCamera) {
    clearClip();
    camera = next;
    error = '';
    info = undefined;
    results = undefined; zoom=1; zoomAt=undefined;
    view = 'Video';
  }
  async function run(label: string, job: () => Promise<void>, target = '.dk-msg') {
    if (busy || destroyed || !can()) return;
    busy = label;
    error = '';
    render();
    show('.dk-msg.run');
    try { await queue.exclusive(async()=>{if(!destroyed&&can())await job();}); }
    catch { error = 'COS could not finish this request. Check your connection and try again.'; }
    finally {
      busy = '';
      if (!destroyed && can()) {
        render();
        show(error ? '.dk-msg.err' : target);
      }
    }
  }
  function load() {
    const id = camera?.id;
    changeCamera();
    cameras = [];
    kept.clear();
    discovery = [];
    return run('Loading cameras…', async () => {
      const r = await desk.cameras(unit);
      if (!r.ok) { error = r.error; return; }
      cameras = r.data;
      if (!cameras.length) { error = 'No Alibi cameras are listed for this unit. Check the unit record or try again.'; return; }
      discovery = [...new Set([...(r.warnings || []), ...cameras.flatMap(c => c.discoveryWarning ? [c.discoveryWarning] : [])])];
      changeCamera(cameras.find(c => c.id === id) || cameras[0]);if(requestDownloads){view='Downloads';requestDownloads=false;}
    }, '.dk-cams');
  }
  function readInfo(cam: DeskCamera) {
    view = 'Camera info';
    info = undefined;
    return run('Reading '+short(cam.name)+'…', async () => {
      const r = await desk.info(cam.id);
      if (!r.ok) { error = r.error; return; }
      if (r.data.camera !== cam.name) { error = mismatch; return; }
      info = r.data;
      readAt = now();
    }, '.dk-info');
  }
  function loadHistory() {
    view = 'Saved clips';
    historical = undefined;
    recent = [];
    historyNotes = [];
    return run('Loading saved clips…', async () => {
      // The unit endpoint signs storage files only. Drive entries come from the
      // existing requests list. Require the same unit and source device for those.
      const [files, requests] = await Promise.allSettled([desk.clips(unit),desk.requests()]);
      const key = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g,'');
      const ids = new Set(cameras.map(sourceId));
      if (files.status === 'fulfilled' && files.value.ok) {
        recent = files.value.data.filter(c=>c.cameraId && ids.has(c.cameraId) && (!c.unit || key(c.unit) === key(unit)));
        if (recent.length !== files.value.data.length) historyNotes.push('Some clips could not be matched to this unit and were left out.');
        historyNotes.push(...files.value.warnings || []);
      } else historyNotes.push(files.status === 'fulfilled' && !files.value.ok ? files.value.error : 'Could not read COS clips.');
      if (requests.status === 'fulfilled' && requests.value.ok) {
        historyNotes.push(...requests.value.warnings || []);
        for (const c of requests.value.data) {
          if (c.drive && c.url && c.cameraId && ids.has(c.cameraId) && c.unit && key(c.unit) === key(unit)) kept.set(c.url,c);
        }
      } else historyNotes.push('Could not check Drive clips. Refresh clips to try again.');
    }, '.dk-history');
  }
  function fail(text: string) { error = text; render(); show('.dk-msg.err'); }
  function pick(t: number) {
    const c = desk.toCentral(t);
    day = c.date;
    start = c.time;
    picked = t;
    error = '';
  }
  function search(cam: DeskCamera) {
    results = undefined; zoom=1; zoomAt=undefined;
    clearClip();
    const begin = desk.toUnix(day,from), end = Math.min(now(),desk.toUnix(day,to)+60);
    if (!Number.isFinite(begin) || !Number.isFinite(end)) return fail('Enter a valid date and both times in Central time.');
    if (begin >= now()) return fail('Choose a start time in the past.');
    if (end <= begin) return fail('Choose a To time on or after From on the same day.');
    return run('Finding recordings on '+short(cam.name)+'…', async () => {
      const segments: DeskSegment[] = [], warnings: string[] = [];
      // The service accepts up to 24 hours. A Central fall-back day has 25.
      for (let b=begin; b<end; b+=86400) {
        const r = await desk.search(cam.id,b,Math.min(end,b+86400));
        if (!r.ok) { error = r.error; return; }
        if (destroyed || !can()) return;
        if (r.camera && r.camera !== cam.name) { error = mismatch; return; }
        segments.push(...r.data);
        warnings.push(...r.warnings || []);
      }
      results = {...deskCoverage(segments,begin,end),begin,end,warnings:[...new Set(warnings)]};
      const t = startAt();
      if (results.recorded.length && !results.recorded.some(x => x.begin <= t && t < x.end)) pick(results.recorded[0].begin);
    },'.dk-results');
  }
  function pull(cam: DeskCamera) {
    clearClip();
    const t = startAt(), seconds = custom?customLength:length;
    if (!Number.isFinite(t)) return fail('Enter a valid date and clip start time in Central time.');
    if (!Number.isSafeInteger(seconds)||seconds<5||seconds>1800) return fail('Choose a length of 5 seconds to 30 minutes.');
    if (t + seconds > now()) return fail('This clip would end in the future. Start earlier or choose a shorter length.');
    if (seconds>55 || compare) {
      const chosen=compare?cameras.filter(c=>angles.has(c.id)):[cam];
      if(!chosen.length)return fail('Choose at least one camera.');
      const j=queue.add(unit,chosen,t,seconds);
      if(!j)return fail('The download queue is full or the time is invalid. Save and clear finished downloads first.');
      view='Downloads'; downloadPart=undefined;compareJob=undefined;render();return;
    }
    return run('Getting '+seconds+' seconds from '+short(cam.name)+'…', async () => {
      const r = await desk.clip(cam.id,t,seconds,undefined,true);
      if (!r.ok) { error = r.error; return; }
      if (destroyed || !can() || r.data.camera !== cam.name || r.data.cameraId !== cam.id || r.data.begin !== t) {
        release(r.data);
        error = r.warnings?.join(' ') || mismatch;
        return;
      }
      clip = r.data;
    },'.dk-player');
  }
  function keep(c: Clip) {
    if (!c.file || !c.receipt || c.kept) return;
    return run('Saving the camera recording to Drive…',async () => {
      const r = await desk.keepFile(c,(c.unit||unit)+' '+desk.toCentral(c.begin).date);
      if (!r.ok) { error = r.error; return; }
      if (r.data.camera !== c.camera || r.data.cameraId!==c.cameraId || r.data.begin!==c.begin || r.data.bytes!==c.bytes || !r.data.url) { error = 'Check COS Footage in Drive. The saved camera could not be verified.'; return; }
      c.kept = r.data;
      kept.set(r.data.url,r.data);
    },'.dk-player');
  }
  function fileCases(c:Clip){
    return run('Finding matching investigations…',async()=>{const r=await desk.fileCases(c);c.caseError=r.ok?'':r.error;c.cases=r.ok?r.data:undefined;},'.dk-case-picker');
  }
  function casePicker(c:Clip){
    const box=h('div',{class:'dk-case-picker'},h('b',{text:'Private investigation evidence'}),note('Only cases with this camera and recording window are listed. Attachments do not change any approved report.'));
    if(c.caseError)box.append(message(c.caseError));
    if(c.attached)box.append(note('Attached to case '+c.attached.slice(0,8)+'. Open the case in Investigate to review.'));
    else if(c.cases?.length)for(const j of c.cases)box.append(button(j.title+' · '+j.id.slice(0,8),()=>run('Attaching exact video…',async()=>{
      const r=await desk.attachFile(c,j.id);if(r.ok){c.attached=j.id;c.caseError='';}else c.caseError=r.error;
    },'.dk-case-picker')));
    else if(c.cases)box.append(note('No verified investigation matches this camera and time.'));
    return box;
  }
  function recordingHealth(cam:DeskCamera){
    const report=health(), source=sourceId(cam), key=(s:string)=>s.toUpperCase().replace(/[^A-Z0-9]/g,'');
    const rows=report?.cameras.filter(c=>c.id===source&&key(c.unit)===key(unit))||[];
    const row=rows.length===1?rows[0]:undefined;
    const playback=playbackChecks.get(cam.id);
    const box=h('section',{class:'dk-step dk-health'},h('h4',{text:'Recording health · '+short(cam.name)}));
    if(row&&report){
      const verdict=({green:'Index checked',red:'Needs IT review',amber:'Needs review',offline:'Connection unavailable',login:'Login needs IT',grey:'Unverified'} as const)[row.verdict];
      const stale=report.day!==sdLatestDay();
      box.append(message(verdict+' · '+report.day, row.verdict==='green'&&!stale?'run':'warn'), ...(stale?[note('Older SD report. Current recording health is unverified until checked again.')]:[]),note(row.reason),note(row.at?'Read '+new Date(row.at).toLocaleString('en-US',{timeZone:'America/Chicago'})+' CT':'Check time not reported'),note(row.recorder?'Recorder-level reading. Individual channel playback is separate.':'Camera SD card reading.'));
      if(row.totalMb!=null)box.append(note('Storage '+Math.round(row.totalMb/1024)+' GB'+(row.freeMb!=null?' · '+Math.round(row.freeMb/1024)+' GB free':'')));
      if(row.daysHeld!=null)box.append(note('Estimated footage retained: '+row.daysHeld+' days. Search video to check an exact date.'));
      if(row.recordedS!=null)box.append(note('Recording index on '+report.day+': '+duration(row.recordedS)));
      if(row.todo)box.append(note('IT next step: '+row.todo));
    }else box.append(note('No matching saved SD check for this camera. Recording health is unverified.'));
    const playbackLabel=playback?(
      playback.result==='complete'?(playback.compatible?'Playback confirmed on this device (compatible preview)':'Playback confirmed on this device'):
      playback.result==='failed'?'Playback failed on this device; recording playback remains unverified':
      'Playback was only partial; recording playback remains unverified'
    )+' at '+date(playback.at)+' '+time(playback.at)+' CT · clip from '+date(playback.begin)+' '+time(playback.begin):
      'No successful playback observed in this COS session. An SD index does not prove playback.';
    box.append(note(playbackLabel),button('Refresh SD report',()=>run('Reading latest SD report…',async()=>{if(!await readHealth())error='Latest SD report could not be read. The saved report may be older.';},'.dk-health')));
    return box;
  }
  function downloads(){
    const jobs=queue.jobs.filter(j=>compareAll||j.unit===unit);
    const box=h('section',{class:'dk-step dk-downloads'},h('h4',{text:'Downloads'}),note('One camera transfer at a time. Keep COS open; files live on this device until saved. Closing or reloading COS ends this session.'));
    if(!jobs.length)box.append(note('No downloads yet.'));
    for(const j of jobs){
      const row=h('section',{class:'dk-job'},h('b',{text:j.unit+' · '+j.state}),note(date(j.begin)+' · '+time(j.begin)+' CT · '+duration(j.seconds)+' · '+j.cameras.length+' camera(s)'),
        h('progress',{value:j.done,max:j.total,'aria-label':'Download progress'}),note(j.message+' · '+j.parts.length+' file(s)'));
      if(j.state==='Queued'||j.state==='Working')row.append(button('Stop after current request',()=>queue.stop(j),'dk-go alt'));
      else row.append(button('Discard local files',()=>{if(downloadPart&&j.parts.some(p=>p.clip===downloadPart))downloadPart=undefined;if(compareJob===j)compareJob=undefined;queue.remove(j);},'dk-go alt'));
      if(j.parts.length&&j.cameras.length>1&&j.state!=='Working'&&j.state!=='Queued')row.append(button('Compare downloaded angles',()=>{compareJob=j;compareAt=j.begin;downloadPart=undefined;render();},'dk-go alt'));
      const parts=h('div',{class:'dk-parts'});
      for(const p of j.parts)parts.append(button(short(p.camera.name)+' · '+time(p.clip.begin)+' · '+secondsText(p.clip.seconds),()=>{downloadPart=p.clip;compareJob=undefined;render();show('.dk-player');},'dk-quick'));
      row.append(parts);
      if(j.gaps.length)row.append(h('details',null,h('summary',{text:j.gaps.length+' unreturned interval(s)'}),...j.gaps.map(g=>note(g.camera+' · '+time(g.begin)+'–'+time(g.end)+' · '+g.reason))));
      box.append(row);
    }
    if(compareJob){
      const j=compareJob;
      const set=(n:number)=>{compareAt=n;render();};
      const range=h('input',{type:'range',min:j.begin,max:j.begin+j.seconds-1,step:1,value:compareAt,'aria-label':'Compare time',onchange:(e:Event)=>set(Number((e.target as HTMLInputElement).value))});
      const grid=h('section',{class:'dk-comparison'},h('h4',{text:'Same requested time · '+time(compareAt)+' CT'}),note('Angles use the same requested Central time. Camera clocks and decoded start times can differ.'),range,
        h('div',{class:'dk-zoom'},button('−5s',()=>set(Math.max(j.begin,compareAt-5)),'dk-quick'),button('+5s',()=>set(Math.min(j.begin+j.seconds-1,compareAt+5)),'dk-quick')));
      for(const cam of j.cameras){
        const p=j.parts.find(p=>p.camera.id===cam.id&&p.clip.begin<=compareAt&&p.clip.begin+p.clip.seconds>compareAt);
        if(!p){grid.append(note(cam.name+' · No retrieved video for this time'));continue;}
        const card=h('div',{class:'dk-angle'},h('b',{text:cam.name}));
        const v=h('video',{controls:true,playsinline:true,preload:'metadata',src:p.clip.url,'aria-label':cam.name+' angle',onloadedmetadata:(e:Event)=>{const v=e.currentTarget as HTMLVideoElement;v.currentTime=Math.min(v.duration||0,compareAt-p.clip.begin);}});
        card.append(v,button('Open this file',()=>{downloadPart=p.clip;compareJob=undefined;render();},'dk-go alt'));grid.append(card);
      }
      box.append(grid);
    }
    if(downloadPart)box.append(player(downloadPart));
    return box;
  }
  function cameraInfo(cam: DeskCamera) {
    const box = h('div',{class:'dk-step'},h('h4',{text:isRecorder(cam)?'Recorder details':'Camera details'}));
    if (info) {
      const rows = [['Model',info.model],['Manufacturer',info.manufacturer],['Address',info.address],
        ['Firmware',info.firmware],['Hardware',info.hardware],['MAC address',info.mac],
        ['Serial',info.serial ? info.serial+(info.serialMatches?' · matches COS':' · match unconfirmed') : 'Not reported']];
      box.append(note(cam.name+' · Read at '+time(readAt)+' CT'),
        h('dl',{class:'dk-info'},rows.filter(([,v])=>v).map(([k,v])=>h('div',{class:k==='Address'?'dk-address':null},
          h('dt',{text:k}),h('dd',{text:v,class:k==='Serial' ? info!.serialMatches?'good':'bad' : null})))));
    }
    box.append(button(info?'Read again':'Retry camera info',()=>readInfo(cam)));
    return box;
  }
  const driveLink = (url: string) => h('a',{class:'dk-go alt',href:url,target:'_blank',rel:'noopener noreferrer'},'Open in Drive');
  const stamp = (c: DeskClip) => date(c.begin)+' · '+time(c.begin)+' CT';
  const secondsText = (seconds: number) => seconds > 0 && seconds < 1 ? 'Under 1s' : seconds ? Math.round(seconds)+'s' : 'Length unknown';
  let historical: Clip | undefined;
  function history() {
    const rows = [...new Map([...kept.values(),...recent].map(c=>[c.url,c])).values()]
      .sort((a,b)=>b.begin-a.begin);
    const list = h('ul',{class:'dk-ev clips'},rows.map(c=>h('li',null,
      h('div',null,h('b',{text:c.camera}),note(stamp(c)+' · '+secondsText(c.seconds)+(c.by?' · '+c.by.split('@')[0]:''))),
      c.drive && c.url ? driveLink(c.url) : button('Play',()=>{
        historical = c;
        render();
        show('.dk-player');
        const v = body.querySelector('video');
        if (v) void v.play().catch(()=>{ /* Native controls remain available. */ });
      },'dk-play',{'aria-label':'Play '+c.camera+' '+stamp(c)}))));
    return h('div',{class:'dk-step dk-history'},h('h4',{text:'Recent clips · '+unit}),
      note('All cameras on this unit. Device-only downloads appear in your files.'),
      historyNotes.map(s=>message(s)),button('Refresh clips',loadHistory),
      historical ? player(historical) : null,
      rows.length ? list : !busy && !historyNotes.length ? note('No recent saved clips found.') : null);
  }
  function player(c: Clip) {
    const box = h('section',{class:'dk-step dk-player','aria-label':'Clip playback'});
    const url = c.url!;
    const compatibility=preview?.clip===c?preview:undefined;
    const playbackUrl=compatibility?.url||url;
    const fileName = (c.camera+'_'+desk.toCentral(c.begin).date+'_'+desk.toCentral(c.begin).time.replace(/:/g,'-')+'.mp4').replace(/[^A-Za-z0-9_.-]+/g,'_');
    const fallback = message(c.file ? 'Playback did not finish in this browser'+(c.codec?' ('+c.codec+')':'')+'. '+(isHevc(c.codec)?'Try Play compatible preview if available, or use Save / Send to open the original file in a compatible video player.':'Retry the clip or use Save / Send to open the retrieved file in a compatible video player.')+' Playback is not verified.' :
      'Playback failed. Refresh clips for a new link or try Save video.');
    fallback.hidden = true;
    const rememberPlayback=(v:HTMLVideoElement,result:'complete'|'failed'|'partial')=>{
      if(c.cameraId&&v.isConnected&&!destroyed&&can())playbackChecks.set(c.cameraId,{at:now(),begin:c.begin,result,compatible:!!compatibility?.url&&v.src===compatibility.url});
    };
    const video = h('video',{controls:true,playsinline:true,preload:'metadata','aria-label':c.camera+' '+stamp(c),
      ontimeupdate:(e:Event)=>{
        const v=e.currentTarget as HTMLVideoElement;
        if(v.currentTime>0&&v.played.length>0&&!v.ended&&!v.error&&v.readyState>=2)rememberPlayback(v,'partial');
      },
      onended:(e:Event)=>{
        const v=e.currentTarget as HTMLVideoElement;
        // A decoded first frame, a seek to the end, or a mid-stream decoder
        // failure is not proof of complete playback. Require actual contiguous
        // played coverage from start to end. Allow only small timestamp rounding.
        const tolerance=Math.min(.15,v.duration*.05);
        const complete=v.ended&&!v.error&&Number.isFinite(v.duration)&&v.duration>0&&
          v.played.length===1&&v.played.start(0)<=tolerance&&v.played.end(0)>=v.duration-tolerance&&
          (!compatibility?.url||v.src!==compatibility.url||Math.abs(v.duration-(compatibility.seconds||0))<=.05);
        rememberPlayback(v,v.error?'failed':complete?'complete':'partial');
      },
      onerror:(e:Event)=>{
        const v=e.currentTarget as HTMLVideoElement;
        rememberPlayback(v,'failed');
        const warning = v.nextElementSibling as HTMLElement | null;
        if (warning) warning.hidden = false;
      },src:playbackUrl});
    const lengthText = secondsText(c.seconds)+' of video'+(c.requestedSeconds?' · '+c.requestedSeconds+'s requested':'');
    const links = h('div',{class:'dk-links'},save(url,c.file?.name || fileName,c.file));
    if (c.file) {
      if (c.kept?.url) links.append(driveLink(c.kept.url));
      else links.append(button('Keep in Drive',()=>keep(c),'dk-go alt',{disabled:!!busy||!c.receipt,title:c.receipt?'Save the exact video file already downloaded':'No verified upload receipt. Save the video to this device.'}));
      if(c.receipt&&isOwner()) links.append(button('Add to investigation',()=>fileCases(c)));
    } else {
      links.append(button('Copy link',async ()=>{
        try {
          await navigator.clipboard.writeText(url);
          receipt.textContent='Copied. Anyone with the link can view it until it expires.';
        } catch { receipt.textContent='Could not copy the link. Check clipboard permissions or use Save video.'; }
      }));
    }
    const receipt = note(c.file ? c.kept ? 'Drive copy · '+secondsText(c.kept.seconds)+' of video. Sharing permissions are unchanged.' :
      c.receipt?'Save / Send uses this file. Keep in Drive saves these exact bytes without contacting the camera.':'Save / Send uses this file. A verified upload receipt is unavailable for this clip. Camera identity or file size could not be verified for upload.' :
      'Anyone with the link can view it. COS links expire two hours after the list loads.');
    receipt.setAttribute('role','status');
    box.append(h('h4',{text:c.camera}),note(stamp(c)),video,fallback);
    if(c.file&&isHevc(c.codec)){
      const controls=h('div',{class:'dk-links'});
      if(compatibility?.pending)controls.append(message('Preparing a compatible preview on this device…','run'),button('Cancel preview',()=>{clearPreview();render();}));
      else if(compatibility?.url)controls.append(note('Compatible H.264 preview · '+compatibility.seconds?.toFixed(2)+'s · '+compatibility.frames+' decoded pictures. Save / Send, Drive and investigation use the untouched original H.265 file.'),button('Original recording',()=>{clearPreview();render();}));
      else{if(compatibility?.error)controls.append(message(compatibility.error+' Playback is not verified. The original recording is still available.'));
        controls.append(button('Play compatible preview',()=>preparePreview(c),'dk-go alt',{title:'Prepare a playback copy on this device without another camera request'}));}
      controls.append(h('a',{href:'./decoder-notices/source.txt',target:'_blank',rel:'noopener noreferrer',text:'Decoder licenses'}),h('a',{href:'./decoder-notices/source.html',target:'_blank',rel:'noopener noreferrer',text:'Decoder source (LGPL)'}));
      box.append(controls);
    }
    box.append(note([lengthText,c.codec,c.size,c.bytes ? c.bytes<104858 ? Math.ceil(c.bytes/1024)+' KB' : (c.bytes/1048576).toFixed(1)+' MB' : ''].filter(Boolean).join(' · ')),
      links,receipt);
    if(c.cases||c.caseError||c.attached)box.append(casePicker(c));
    return box;
  }
  function field(label: string, type: string, value: string, set: (s:string)=>void, attrs: Record<string,unknown>={}) {
    const input = h('input',{type,value,disabled:!!busy,'aria-label':label,...attrs});
    const edit = () => {
      // A native date/time editor fires between segments. Never replace the field while typing.
      set(input.value);
      if (label !== 'Starts at') {
        results = undefined;
        body.querySelectorAll('.dk-results,.dk-events').forEach(n=>n.remove());
      }
      clearClip();
      error = '';
      body.querySelector('.dk-msg.err')?.remove();
      syncPosition();
    };
    input.addEventListener('input',edit);
    input.addEventListener('change',edit);
    return h('label',null,label,input);
  }
  function syncPosition() {
    const t = startAt();
    const label = body.querySelector<HTMLElement>('.dk-picked');
    const bar = body.querySelector<HTMLInputElement>('.dk-slider');
    const marker = body.querySelector<HTMLElement>('.dk-marker');
    const valid = Number.isFinite(t);
    const win=results&&zoomWindow(results);
    const inside = win && t>=win.begin && t<win.end;
    let hint = '';
    if (valid && results) {
      if(t<results.begin||t>=results.end) hint = 'Outside the search window';
      else if (!results.recorded.some(r=>t>=r.begin && t<r.end)) hint = results.warnings.length ? 'Recording unverified here' : 'No recording listed here';
    }
    if (label) label.textContent = valid ? date(t)+' · '+time(t)+' CT'+(hint ? ' · '+hint:'') : 'Enter a valid clip start.';
    if (bar && marker && win) {
      marker.hidden = !inside;
      bar.disabled = !!busy;
      bar.value = String(inside ? t : win.begin);
      bar.setAttribute('aria-valuetext',inside ? time(t)+' Central' : 'Choose a time');
      if (inside) marker.style.left = (t-win.begin)/(win.end-win.begin)*100+'%';
    }
  }
  function zoomWindow(r:WindowResult){
    const span=Math.max(10,Math.ceil((r.end-r.begin)/zoom));
    const begin=zoom===1?r.begin:Math.min(Math.max(r.begin,Math.floor((zoomAt??(Number.isFinite(startAt())?startAt():r.begin))-span/2)),Math.max(r.begin,r.end-span));
    return {begin,end:Math.min(r.end,begin+span)};
  }
  function timeline(cam: DeskCamera, r: WindowResult) {
    const {motion,recorded,warnings}=r;
    const {begin,end}=zoomWindow(r);
    const partial = warnings.length > 0;
    const box = h('div',{class:'dk-results'},
      note(date(r.begin)+' · '+short(cam.name)+(desk.toCentral(r.end).date===day && r.end<desk.toUnix(day,to)+60 ? ' · As of '+time(r.end)+' CT' : '')),
      partial ? message('Incomplete results. '+warnings.join(' '),'warn') : null);
    if (!recorded.length) {
      box.append(note(partial?'No recordings confirmed yet. Try a shorter window.':'No recordings listed in this window. Try another time or camera.'));
      return box;
    }
    const stat = (cls:string, number:string, text:string) => h('div',{class:'dk-stat '+cls},h('b',{text:number}),h('span',{text}));
    const segment = (s:{begin:number;end:number}, cls:string) =>
      s.end<=begin||s.begin>=end?null:h('i',{class:cls,style:'left:'+(Math.max(s.begin,begin)-begin)*100/(end-begin)+'%;width:'+(Math.min(s.end,end)-Math.max(s.begin,begin))*100/(end-begin)+'%'});
    const slider = h('input',{class:'dk-slider',type:'range',min:begin,max:end - 1,step:1,disabled:!!busy,'aria-label':'Clip start on recording timeline'});
    slider.oninput=()=>{
      pick(Number(slider.value));
      clearClip();
      body.querySelector('.dk-msg.err')?.remove();
      const input = body.querySelector<HTMLInputElement>('input[aria-label="Starts at"]');
      if (input) input.value = start;
      syncPosition();
    };
    const bar = h('div',{class:'dk-bar'},recorded.map(s=>segment(s,'r')),motion.map(s=>segment(s,'m')),h('span',{class:'dk-marker'}),slider);
    box.append(h('div',{class:'dk-stats'},stat('rec',duration(r.recordedSeconds),'Recorded'),
      stat('mot',String(motion.length),'Motion'),stat('gap',duration(r.gapSeconds),partial?'Unverified':'Not listed')),
      h('div',{class:'dk-zoom'},button('Zoom in',()=>{zoomAt=startAt();zoom=Math.min(128,zoom*4);render();},'dk-quick',{disabled:!!busy||zoom>=128}),button('Zoom out',()=>{zoom=Math.max(1,zoom/4);render();},'dk-quick',{disabled:!!busy||zoom===1}),button('Full window',()=>{zoom=1;render();},'dk-quick',{disabled:!!busy||zoom===1})),
      bar,h('div',{class:'dk-axis'},h('span',{text:time(begin)}),h('span',{text:time(end - 1)})),
      h('div',{class:'dk-key'},h('span',null,h('i',{class:'r'}),'Recorded'),h('span',null,h('i',{class:'m'}),'Motion'),h('span',null,h('i',{class:'g'}),partial?'Unverified':'Not listed')),
      note('Tap or drag to set the clip start.'));
    return box;
  }
  function events(cam: DeskCamera, r: WindowResult) {
    const list = h('ul',{class:'dk-ev'});
    let offset = 0;
    const more = button('Show more events',()=>add());
    function add(count=30) {
      for (const s of r.motion.slice(offset,offset+count)) {
        const row = r.recorded.find(x=>x.begin<=s.begin && x.end>s.begin);
        const at = Math.max(s.begin-5,row?.begin ?? r.begin);
        const seconds = [15,30,55].find(n=>n>=s.end-at+5) || 55;
        list.append(h('li',null,h('span',null,h('div',null,time(s.begin),note(duration(s.end-s.begin)+(s.end>at+seconds?' · First part only':'')))),
          button('Pull this clip',()=>{ pick(at); length=seconds; custom=false; compare=false; void pull(cam); },'dk-pull-event',{'aria-label':'Pull this clip at '+time(s.begin)})));
      }
      offset += count;
      r.shown = offset;
      more.hidden = offset >= r.motion.length;
    }
    add(r.shown);
    return h('div',{class:'dk-events'},h('h4',{text:r.motion.length+' motion event'+(r.motion.length===1?'':'s')}),list,more);
  }
  function videoTools(cam: DeskCamera) {
    const dayButton = (text:string, value:()=>string) => button(text,()=>{
      day=value(); picked=undefined; from='00:00'; to='23:59'; results=undefined; zoom=1; zoomAt=undefined; error=''; clearClip(); render();
    },'dk-quick');
    const searchBox = h('section',{class:'dk-step'},h('h4',null,'Find video',h('small',{text:'Central time'})),
      h('div',{class:'dk-row dk-date'},
        field('Date','date',day,x=>{day=x;picked=undefined;},{max:today()}),
        dayButton('Today',today),dayButton('Yesterday',yesterday)),
      h('div',{class:'dk-row'},field('From','time',from,x=>{from=x;}),field('To','time',to,x=>{to=x;})),
      button('Find recordings',()=>search(cam),'dk-go dk-wide'),
      results ? timeline(cam,results) : note('Know the time? Skip the search and pull a clip below.'));
    const select = h('select',{'aria-label':'Length',disabled:!!busy},[...lengths.map(n=>h('option',{value:n,selected:!custom&&n===length},n<60?n+' seconds':n/60+' minutes')),h('option',{value:'custom',selected:custom},'Custom length')]);
    select.onchange=()=>{custom=select.value==='custom';if(!custom)length=Number(select.value);clearClip();error='';render();};
    const nudge = (n:number) => button((n<0?'−':'+')+Math.abs(n)+'s',()=>{
      const t=startAt()+n;
      if (!Number.isFinite(t)) return fail('Choose a valid start time first.');
      if (t>=now()) return fail('Choose a time in the past.');
      if (desk.toCentral(t).date!==day) results=undefined;
      clearClip();
      pick(t);
      render();
      show('.dk-adjust');
    },'dk-quick',{'aria-label':Math.abs(n)+' seconds '+(n<0?'earlier':'later')});
    const pullBox=h('section',{class:'dk-step dk-adjust'},h('h4',null,'Pull a clip',h('small',{text:short(cam.name)})),
      h('div',{class:'dk-row dk-time'},field('Starts at','time',start,x=>{start=x;picked=undefined;},{step:1}),h('label',null,'Length',select)),
      custom?h('label',{class:'dk-custom'},'Length in seconds (5–1800)',h('input',{type:'number',min:5,max:1800,value:customLength,'aria-label':'Custom seconds',oninput:(e:Event)=>{customLength=Number((e.target as HTMLInputElement).value);}})):null,
      h('div',{class:'dk-nudge'},[-30,-5,5,30].map(nudge)),h('p',{class:'dk-picked','aria-live':'polite'}),
      h('label',{class:'dk-check'},h('input',{type:'checkbox',checked:compare,disabled:!!busy,onchange:(e:Event)=>{compare=(e.target as HTMLInputElement).checked;if(compare&&!angles.size)angles.add(cam.id);render();}}),'Compare cameras at this time'),
      compare?h('div',{class:'dk-angles'},cameras.map(c=>h('label',{class:'dk-check'},h('input',{type:'checkbox',checked:angles.has(c.id),onchange:(e:Event)=>{if((e.target as HTMLInputElement).checked)angles.add(c.id);else angles.delete(c.id);}}),short(c.name)))):null,
      button('Pull clip',()=>pull(cam),'dk-go dk-wide'),
      note('Long windows and multiple angles continue in Downloads while COS is open. One camera request at a time.'));
    return h('div',{class:'dk-video'},searchBox,pullBox,
      clip ? player(clip) : null,results?.motion.length ? events(cam,results) : null);
  }
  function render() {
    const cam = camera;
    summary.textContent = busy || (cam ? short(cam.name)+' · '+view : 'Recorded video · Camera info · Saved clips');
    if (!cam) {
      body.replaceChildren(busy ? message(busy,'run') : message(error),
        ...busy ? [] : [button('Retry cameras',load,'dk-go dk-retry')]);
      return;
    }
    const cards = h('div',{class:'dk-cams',role:'group','aria-label':'Camera'},cameras.map(c=>{
      const b = button('',()=>{ if (camera?.id!==c.id) { changeCamera(c); render(); } },'dk-cam',
        {'aria-pressed':String(c.id===cam.id),title:c.name});
      b.append(boldIcon('cam'),h('span',null,short(c.name),c.port?h('small',{text:'Port '+c.port}):null));
      return b;
    }));
    const options = h('div',{class:'dk-nav',role:'group','aria-label':'Camera tools'},
      button('Video',()=>{view='Video';error='';render();},'dk-go alt',{'aria-pressed':String(view==='Video')}),
      button('Camera info',()=>readInfo(cam),'dk-go alt',{'aria-pressed':String(view==='Camera info')}),
      button('Saved clips',loadHistory,'dk-go alt',{'aria-pressed':String(view==='Saved clips')}),
      button('Downloads',()=>{view='Downloads';compareAll=false;error='';render();},'dk-go alt',{'aria-pressed':String(view==='Downloads')}),
      button('Health',()=>{view='Health';error='';render();},'dk-go alt',{'aria-pressed':String(view==='Health')}));
    const top = h('div',{class:'dk-top'},h('b',{text:'Choose camera'}),button('Refresh cameras',load,'dk-refresh'));
    const scrollTop = body.querySelector('.dk-events .dk-ev')?.scrollTop || 0;
    const tools = view==='Video' ? videoTools(cam) : null;
    const status = busy ? message(busy,'run') : error ? message(error) : null;
    const pane = view==='Camera info' ? cameraInfo(cam) : view==='Saved clips' ? history() : view==='Downloads' ? downloads() : view==='Health' ? recordingHealth(cam) : null;

    const current = body.querySelector('video');
    const next = (pane || tools)?.querySelector('video');
    if(preview&&(!next||next.src!==(preview.url||preview.clip.url)))clearPreview();
    if (current && next && current.src===next.src) {
      next.replaceWith(current);
      const fallback = current.nextElementSibling as HTMLElement | null;
      if (fallback) fallback.hidden = !current.error;
    } else current?.pause();
    const parts:HTMLElement[] = [top,cards,...discovery.map(s=>message(s,'warn')),options];
    if (status) parts.push(status);
    if (pane) parts.push(pane);
    if (tools) parts.push(tools);
    body.replaceChildren(...parts);
    const eventsList = tools?.querySelector('.dk-events .dk-ev');
    if (eventsList && scrollTop) eventsList.scrollTop = scrollTop;
    syncPosition();
  }
  el.addEventListener('toggle',()=>{
    if (!el.open) {body.querySelector('video')?.pause();if(preview){clearPreview();render();}}
    else if (!camera && !busy) void load();
  });
  const unsubscribe=queue.subscribe(()=>{if(!destroyed&&can()&&view==='Downloads'&&!busy&&!compareJob){if(downloadPart&&!queue.jobs.some(j=>j.parts.some(p=>p.clip===downloadPart)))downloadPart=undefined;render();}});
  return {el,openDownloads(){view='Downloads';compareAll=true;error='';if(camera)render();else requestDownloads=true;},destroy(){destroyed=true;unsubscribe();clearClip();}};
}
