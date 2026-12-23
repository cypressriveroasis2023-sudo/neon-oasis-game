import type {DeskAnswer, DeskCamera, DeskClip, DeskInfo, DeskSegment} from '../cameraDesk';
import {boldIcon, boldPaint} from './boardBold';
import {deskCoverage} from './deskCoverage';

type Reply<T> = Promise<DeskAnswer<T>>;
type Clip = DeskClip & {kept?: DeskClip};
type Desk = {
  cameras(unit: string): Reply<DeskCamera[]>;
  clips(unit: string): Reply<DeskClip[]>;
  requests(): Reply<DeskClip[]>;
  info(id: number): Reply<DeskInfo>;
  search(id: number, begin: number, end: number): Promise<DeskAnswer<DeskSegment[]> & {camera?: string}>;
  clip(id: number, begin: number, seconds: number): Reply<DeskClip>;
  keep(id: number, begin: number, seconds: number, label: string): Reply<DeskClip>;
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
const lengths = [5, 10, 15, 30, 45, 55];
const mismatch = 'The reply belongs to a different camera. Refresh cameras and try again.';

export function makeDesk({h, desk, unit, save, can}: Options) {
  let cameras: DeskCamera[] = [], camera: DeskCamera | undefined;
  let discovery: string[] = [], results: WindowResult | undefined;
  let busy = '', error = '', destroyed = false, view: 'Video' | 'Camera info' | 'Saved clips' = 'Video';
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
    results = undefined;
    view = 'Video';
  }
  async function run(label: string, job: () => Promise<void>, target = '.dk-msg') {
    if (busy || destroyed || !can()) return;
    busy = label;
    error = '';
    render();
    show('.dk-msg.run');
    try { await job(); }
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
      changeCamera(cameras.find(c => c.id === id) || cameras[0]);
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
    results = undefined;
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
    const t = startAt(), seconds = length;
    if (!Number.isFinite(t)) return fail('Enter a valid date and clip start time in Central time.');
    if (t + seconds > now()) return fail('This clip would end in the future. Start earlier or choose a shorter length.');
    return run('Getting '+seconds+' seconds from '+short(cam.name)+'…', async () => {
      const r = await desk.clip(cam.id,t,seconds);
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
    if (!c.file || !c.cameraId || !c.requestedSeconds || c.kept) return;
    const id = c.cameraId, seconds = c.requestedSeconds;
    return run('Saving the camera recording to Drive…',async () => {
      const r = await desk.keep(id,c.begin,seconds,unit+' '+desk.toCentral(c.begin).date);
      if (!r.ok) { error = r.error; return; }
      if (r.data.camera !== c.camera || !r.data.url) { error = 'Check COS Footage in Drive. The saved camera could not be verified.'; return; }
      c.kept = r.data;
      kept.set(r.data.url,r.data);
    },'.dk-player');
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
    const fileName = (c.camera+'_'+desk.toCentral(c.begin).date+'_'+desk.toCentral(c.begin).time.replace(/:/g,'-')+'.mp4').replace(/[^A-Za-z0-9_.-]+/g,'_');
    const fallback = message(c.file ? 'This browser could not play the video. Use Save / Send to open the file in a video player.' :
      'Playback failed. Refresh clips for a new link or try Save video.');
    fallback.hidden = true;
    const video = h('video',{controls:true,playsinline:true,preload:'metadata','aria-label':c.camera+' '+stamp(c),
      onerror:(e:Event)=>{
        const warning = (e.currentTarget as HTMLVideoElement).nextElementSibling as HTMLElement | null;
        if (warning) warning.hidden = false;
      },src:url});
    const lengthText = secondsText(c.seconds)+' of video'+(c.requestedSeconds?' · '+c.requestedSeconds+'s requested':'');
    const links = h('div',{class:'dk-links'},save(url,c.file?.name || fileName,c.file));
    if (c.file) {
      if (c.kept?.url) links.append(driveLink(c.kept.url));
      else links.append(button('Keep in Drive',()=>keep(c)));
    } else {
      links.append(button('Copy link',async ()=>{
        try {
          await navigator.clipboard.writeText(url);
          receipt.textContent='Copied. Anyone with the link can view it until it expires.';
        } catch { receipt.textContent='Could not copy the link. Check clipboard permissions or use Save video.'; }
      }));
    }
    const receipt = note(c.file ? c.kept ? 'Drive copy · '+secondsText(c.kept.seconds)+' of video. Sharing permissions are unchanged.' :
      'Save / Send keeps this file before you change the selection. Keep in Drive retrieves the same time again. The length can vary.' :
      'Anyone with the link can view it. COS links expire two hours after the list loads.');
    receipt.setAttribute('role','status');
    box.append(h('h4',{text:c.camera}),note(stamp(c)),video,fallback,
      note([lengthText,c.codec,c.size,c.bytes ? c.bytes<104858 ? Math.ceil(c.bytes/1024)+' KB' : (c.bytes/1048576).toFixed(1)+' MB' : ''].filter(Boolean).join(' · ')),
      links,receipt);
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
    const inside = results && t>=results.begin && t<results.end;
    let hint = '';
    if (valid && results) {
      if (!inside) hint = 'Outside the search window';
      else if (!results.recorded.some(r=>t>=r.begin && t<r.end)) hint = results.warnings.length ? 'Recording unverified here' : 'No recording listed here';
    }
    if (label) label.textContent = valid ? date(t)+' · '+time(t)+' CT'+(hint ? ' · '+hint:'') : 'Enter a valid clip start.';
    if (bar && marker && results) {
      marker.hidden = !inside;
      bar.disabled = !!busy;
      bar.value = String(inside ? t : results.begin);
      bar.setAttribute('aria-valuetext',inside ? time(t)+' Central' : 'Choose a time');
      if (inside) marker.style.left = (t-results.begin)/(results.end-results.begin)*100+'%';
    }
  }
  function timeline(cam: DeskCamera, r: WindowResult) {
    const {begin,end,motion,recorded,warnings} = r;
    const partial = warnings.length > 0;
    const box = h('div',{class:'dk-results'},
      note(date(begin)+' · '+short(cam.name)+(desk.toCentral(end).date===day && end<desk.toUnix(day,to)+60 ? ' · As of '+time(end)+' CT' : '')),
      partial ? message('Incomplete results. '+warnings.join(' '),'warn') : null);
    if (!recorded.length) {
      box.append(note(partial?'No recordings confirmed yet. Try a shorter window.':'No recordings listed in this window. Try another time or camera.'));
      return box;
    }
    const stat = (cls:string, number:string, text:string) => h('div',{class:'dk-stat '+cls},h('b',{text:number}),h('span',{text}));
    const segment = (s:{begin:number;end:number}, cls:string) =>
      h('i',{class:cls,style:'left:'+(s.begin-begin)*100/(end-begin)+'%;width:'+(s.end-s.begin)*100/(end-begin)+'%'});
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
          button('Pull this clip',()=>{ pick(at); length=seconds; void pull(cam); },'dk-pull-event',{'aria-label':'Pull this clip at '+time(s.begin)})));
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
      day=value(); picked=undefined; from='00:00'; to='23:59'; results=undefined; error=''; clearClip(); render();
    },'dk-quick');
    const searchBox = h('section',{class:'dk-step'},h('h4',null,'Find video',h('small',{text:'Central time'})),
      h('div',{class:'dk-row dk-date'},
        field('Date','date',day,x=>{day=x;picked=undefined;},{max:today()}),
        dayButton('Today',today),dayButton('Yesterday',yesterday)),
      h('div',{class:'dk-row'},field('From','time',from,x=>{from=x;}),field('To','time',to,x=>{to=x;})),
      button('Find recordings',()=>search(cam),'dk-go dk-wide'),
      results ? timeline(cam,results) : note('Know the time? Skip the search and pull a clip below.'));
    const select = h('select',{'aria-label':'Length',disabled:!!busy},lengths.map(n=>h('option',{value:n,selected:n===length},n+' seconds')));
    select.onchange=()=>{length=Number(select.value);clearClip();error='';body.querySelector('.dk-msg.err')?.remove();};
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
      h('div',{class:'dk-nudge'},[-30,-5,5,30].map(nudge)),h('p',{class:'dk-picked','aria-live':'polite'}),
      button('Pull clip',()=>pull(cam),'dk-go dk-wide'));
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
      button('Saved clips',loadHistory,'dk-go alt',{'aria-pressed':String(view==='Saved clips')}));
    const top = h('div',{class:'dk-top'},h('b',{text:'Choose camera'}),button('Refresh cameras',load,'dk-refresh'));
    const scrollTop = body.querySelector('.dk-events .dk-ev')?.scrollTop || 0;
    const tools = view==='Video' ? videoTools(cam) : null;
    const status = busy ? message(busy,'run') : error ? message(error) : null;
    const pane = view==='Camera info' ? cameraInfo(cam) : view==='Saved clips' ? history() : null;

    const current = body.querySelector('video');
    const next = (pane || tools)?.querySelector('video');
    if (current && next && current.src===next.src) {
      next.replaceWith(current);
      const fallback = current.nextElementSibling as HTMLElement | null;
      if (fallback) fallback.hidden = !current.error;
    } else current?.pause();
    const parts = [top,cards,...discovery.map(s=>message(s,'warn')),options];
    if (status) parts.push(status);
    if (pane) parts.push(pane);
    if (tools) parts.push(tools);
    body.replaceChildren(...parts);
    const eventsList = tools?.querySelector('.dk-events .dk-ev');
    if (eventsList && scrollTop) eventsList.scrollTop = scrollTop;
    syncPosition();
  }
  el.addEventListener('toggle',()=>{
    if (!el.open) body.querySelector('video')?.pause();
    else if (!camera && !busy) void load();
  });
  return {el,destroy(){destroyed=true;clearClip();}};
}
