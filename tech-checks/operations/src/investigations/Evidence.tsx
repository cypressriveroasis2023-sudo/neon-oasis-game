import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {displayText, type Investigation, type Evidence as Recording} from './client';
import {cameraLabel, cameraRolls, eventCaption, eventGroups, eventTime, previewWindow, rollSpan, type Roll} from './evidenceTools';
import {SaveFile, fileName} from './saveFile';
import {evidenceStyle} from './evidenceStyle';

function EnlargedPicture({url, caption, label, close}: {url:string; caption:string; label:string; close:()=>void}) {
  const modal = useRef<HTMLDialogElement>(null);
  const [large, setLarge] = useState(false);
  useEffect(() => { modal.current?.showModal(); }, []);
  return <dialog className="iv-enlarged" ref={modal} aria-label={label} onClose={close}>
    <div className="iv-row">
      <strong>{label}</strong>
      <div className="iv-row">
        <button type="button" className="iv-btn" onClick={() => setLarge(v => !v)}>{large ? 'Fit picture' : 'Zoom in'}</button>
        <button type="button" className="iv-btn" onClick={() => modal.current?.close()}>Close</button>
      </div>
    </div>
    <div className={'iv-zoom' + (large ? ' big' : '')}>
      <img src={url} alt={caption || label} referrerPolicy="no-referrer"/>
    </div>
  </dialog>;
}

function View({entry, site}: {entry:Recording; site:string}) {
  const video = useRef<HTMLVideoElement>(null);
  const [enlarged, setEnlarged] = useState(false);
  const [failedPicture, setFailedPicture] = useState('');
  const [playing, setPlaying] = useState(false);
  const [full, setFull] = useState(false);
  const [duration, setDuration] = useState<number>();
  const [failed, setFailed] = useState(false);
  // A token change for this recording must not reload or rewind a playing video.
  // Install the refreshed URL only at the next explicit play request.
  const [initial] = useState(entry.url);
  const previewEnd = useRef<number | undefined>(undefined);
  const clock = eventTime(entry);
  const camera = cameraLabel(displayText(entry.camera));
  const label = camera + ' · ' + (clock.estimate ? 'Approx. ' : '') + clock.time;
  const body = eventCaption(displayText(entry.caption));
  const heading = displayText(entry.headline || '') || body || 'Awaiting visual review';
  const available = !!entry.url && entry.seconds > 0 && !entry.posterOnly;
  const range = previewWindow(entry, duration);
  const short = range.partial;
  const length = range.seconds < .1 ? '<0.1' : String(Math.floor((range.seconds + Number.EPSILON) * 100) / 100);
  const playLabel = short ? 'Play ' + length + ' s' : 'Play 5 Seconds';

  const checkEnd = () => {
    const player = video.current;
    if (player && !player.seeking && previewEnd.current !== undefined && player.currentTime >= previewEnd.current) {
      player.pause();
      previewEnd.current = undefined;
    }
  };
  // timeupdate is throttled and cannot stop reliably on its own. Also check
  // the media clock while visible. Network buffering does not use preview time.
  useEffect(() => {
    if (!playing || full) return;
    const timer = window.setInterval(checkEnd, 25);
    return () => window.clearInterval(timer);
  }, [playing, full]);

  const play = (entire:boolean) => {
    const player = video.current;
    if (!player || !entry.url) return;
    if (!entire && playing && !full) {
      player.pause();
      return;
    }
    // The control lives below the still. Bring a scrolled-off player back
    // into view only on an explicit play request.
    player.scrollIntoView({block:'nearest'});
    setFailed(false);
    setFull(entire);
    if (player.src !== entry.url || player.error) player.src = entry.url;
    player.playbackRate = 1;
    player.loop = false;
    previewEnd.current = entire ? undefined : range.end;
    player.currentTime = entire ? 0 : range.start;
    // Request play inside the user gesture, including with iOS preload="none".
    player.play().catch(error => { if (error.name !== 'AbortError') setFailed(true); });
  };
  return <div className={'iv-evidence' + (available && entry.still ? ' iv-has-both' : '')}>
    <figure>
      <div className="iv-clip-head">
        <img alt="Cameras Onsite" loading="lazy" src={new URL('./resources/company-logo-poster.webp', document.baseURI).href}/>
        <div><strong>{site}</strong><small>{clock.date} &nbsp; / &nbsp; {camera}</small></div>
      </div>
      {available && <>
        <div className="iv-clip-strip iv-red">
          <strong>{full ? 'Full recording' : short ? 'Partial video / ' + length + ' s' : 'Video   /   5 seconds'}</strong>
          {!full && <span className="iv-speed">Normal speed</span>}
          <time className="iv-clip-time" dateTime={entry.clock || entry.stillAt || entry.at}>{clock.estimate && 'Approx. '}{clock.time}</time>
        </div>
        <div className="iv-player">
          <video ref={video} aria-label={label} src={initial || entry.url} controls={full} playsInline preload="none"
            poster={entry.still}
            onError={() => {setFailed(true); setPlaying(false);}}
            onLoadedMetadata={event => {
              const node = event.currentTarget;
              if (!Number.isFinite(node.duration) || node.duration <= 0) return;
              setDuration(node.duration);
              if (previewEnd.current === undefined) return;
              const exact = previewWindow(entry, node.duration);
              previewEnd.current = exact.end;
              if (Math.abs(node.currentTime - exact.start) > .01) node.currentTime = exact.start;
            }}
            onPlay={event => {
              const node = event.currentTarget;
              node.closest('.iv-body')?.querySelectorAll('video').forEach(other => { if (other !== node) other.pause(); });
              setPlaying(true);
            }}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onTimeUpdate={checkEnd}
          />
          {!full && <button type="button" className="iv-press-video" aria-label={playing ? 'Pause ' + label : playLabel + ' · ' + label}
            onClick={() => play(false)}/>}
        </div>
      </>}
      {entry.still && <>
        <div className="iv-clip-strip iv-still-strip">
          <strong>{entry.posterOnly ? 'Still only · unverified video' : entry.seconds > 0 ? 'Still from video' : 'Camera picture'}</strong>
          <time dateTime={entry.clock || entry.stillAt || entry.at}>{clock.estimate && 'Approx. '}{clock.time}</time>
        </div>
        <button type="button" className="iv-pic-open" onClick={() => setEnlarged(true)} aria-label={'Enlarge ' + label}>
          <img src={entry.still} alt={body || label} loading="lazy" referrerPolicy="no-referrer"
            onError={() => setFailedPicture(entry.still || '')} onLoad={() => setFailedPicture('')} />
        </button>
      </>}
      <figcaption><strong>{heading}</strong>{heading !== body && body && <span>{body}</span>}</figcaption>
    </figure>
    <div className="iv-media-tools">
      {available && <button className="iv-btn primary" type="button" onClick={() => play(false)}>
        {playing && !full ? 'Pause' : playLabel}
      </button>}
      {available && !failed && <button className="iv-btn" type="button" onClick={() => play(true)}>View Full Recording</button>}
      {entry.url && (!available || failed) &&
        <a className="iv-btn" href={entry.url} target="_blank" rel="noopener noreferrer">{entry.posterOnly ? "Inspect source file (private)" : "Open recording file"}</a>}
      {entry.original && <a className="iv-btn" href={entry.original} target="_blank" rel="noopener noreferrer">Original file</a>}
      {available && <SaveFile url={entry.original || entry.url} kind="video" label="Clip"
        name={fileName([site, camera, clock.date, clock.time.replace(/:/g, '.')], 'video')}/>}
      {entry.still && <button className="iv-btn" type="button" onClick={() => setEnlarged(true)}>Enlarge Picture</button>}
    </div>
    {enlarged && entry.still && <EnlargedPicture label={label} caption={body} url={entry.still} close={() => setEnlarged(false)} />}
    {entry.original && <p className="iv-source-note">Playback copy · The unmodified source file is preserved.</p>}
    {failedPicture && failedPicture === entry.still && <p className="iv-source-note iv-incomplete">Picture unavailable. Refresh cases to renew the private link.</p>}
    {failed && <p role="alert" className="iv-source-note iv-incomplete">Playback failed. Refresh cases to renew links, or open the recording on a compatible device.</p>}
    {!available && <p className="iv-source-note iv-incomplete">{entry.posterOnly && entry.url
      ? 'A continuous preview could not be verified. Inspect the original for gaps or clock changes.'
      : entry.still ? 'Picture only. A verified video preview is unavailable.' : 'Preview unavailable.'}</p>}
    {available && short && <p className="iv-source-note iv-incomplete">Only {length} seconds available. The rest of this interval is missing.</p>}
    {available && !entry.still && <p className="iv-source-note iv-incomplete">No matching picture is available.</p>}
    {available && !range.verified && !short && <p className="iv-source-note">Preview position estimated from the recording time.</p>}
  </div>;
}

const ROLL_STEP = 6;
function CameraRoll({roll, site, open}: {roll:Roll; site:string; open:boolean}) {
  const [shown, setShown] = useState(open ? ROLL_STEP : 0);
  const more = roll.entries.length - shown;
  return <details className="iv-card iv-roll" open={open} onToggle={event => {
    const panel = event.currentTarget;
    if (panel.open && !shown) setShown(ROLL_STEP);
    if (!panel.open) panel.querySelectorAll('video').forEach(video => video.pause());
  }}>
    <summary><strong>{displayText(roll.camera)}</strong>
      <span className="iv-quiet">{roll.videos} {roll.videos === 1 ? 'clip' : 'clips'}{roll.entries.length > roll.videos ? ' · ' + (roll.entries.length - roll.videos) + ' pictures' : ''} · {rollSpan(roll)}</span></summary>
    {shown > 0 && <div className="iv-media">
      {roll.entries.slice(0, shown).map(entry => <View key={entry.id} entry={entry} site={site}/>)}
    </div>}
    {shown > 0 && more > 0 && <button type="button" className="iv-btn" onClick={() => setShown(n => n + ROLL_STEP)}>
      Show {Math.min(more, ROLL_STEP)} more · {more} left</button>}
  </details>;
}

// While the case is still working (or Vision picked no key moment), the saved footage is the
// answer so far: show it by camera, the first camera open, instead of one closed box.
export function FootageSoFar({item, working}: {item:Investigation; working:boolean}) {
  if (!item.evidence?.length) return null;
  const site = displayText(item.shortSite || item.site?.split(' · ')[0] || 'Cameras Onsite');
  const rolls = cameraRolls(item.evidence);
  const clips = rolls.reduce((n, r) => n + r.videos, 0);
  return <section className="iv-views iv-sofar" aria-label="Footage so far">
    <style>{evidenceStyle}</style>
    <div className="iv-row"><h3>Footage so far</h3>
      <span className="iv-quiet">{clips} {clips === 1 ? 'clip' : 'clips'} from {rolls.length} {rolls.length === 1 ? 'camera' : 'cameras'} · Central time</span></div>
    <p className="iv-quiet">{working
      ? 'Saved from the cameras for this case. Watch or save them now; Vision is still picking the key moments.'
      : 'Vision has not marked key moments in this case. Here is everything saved, by camera.'}</p>
    {rolls.map((roll, i) => <CameraRoll key={roll.camera} roll={roll} site={site} open={i === 0}/>)}
  </section>;
}

const playable = (e:Recording) => !!e.url && e.seconds > 0 && !e.posterOnly;
const mediaType = (e:Recording) => playable(e) ? 'Playable clip' : e.still ? 'Still only' : 'Source only';
const PAGE = 6;

function PrivateArchive({entries, site}:{entries:Recording[];site:string}) {
  const [expanded,setExpanded] = useState(false);
  const [camera,setCamera] = useState('');
  const [format,setFormat] = useState('');
  const [page,setPage] = useState(0);
  const cameras = [...new Set(entries.map(e=>cameraLabel(e.camera)))].sort();
  const filtered = entries.filter(e=>(!camera || cameraLabel(e.camera)===camera) && (!format || mediaType(e)===format));
  const pages = Math.max(1, Math.ceil(filtered.length/PAGE));
  const current = Math.min(page,pages-1);
  return <details className="iv-card iv-originals" onToggle={event=>{
    const panel=event.currentTarget;
    if (!panel.open) panel.querySelectorAll('video').forEach(v=>v.pause());
    setExpanded(panel.open);
  }}>
    <summary>Other private evidence · {entries.length}</summary>
    <p className="iv-quiet">Additional source recordings and pictures, not selected findings. Review by camera or evidence type.</p>
    {expanded && <>
      <div className="iv-archive-filter">
        <label>Camera<select aria-label="Filter private evidence by camera" value={camera} onChange={e=>{setCamera(e.target.value);setPage(0);}}>
          <option value="">All cameras</option>{cameras.map(c=><option key={c}>{c}</option>)}
        </select></label>
        <label>Evidence type<select aria-label="Filter private evidence by type" value={format} onChange={e=>{setFormat(e.target.value);setPage(0);}}>
          <option value="">All types</option>{['Playable clip','Still only','Source only'].map(t=><option key={t}>{t}</option>)}
        </select></label>
      </div>
      <div className="iv-row"><span className="iv-quiet">{filtered.length ? current*PAGE+1 : 0}–{Math.min((current+1)*PAGE,filtered.length)} of {filtered.length} items</span>
        <div className="iv-row"><button className="iv-btn" disabled={!current} onClick={()=>setPage(current-1)}>Previous</button><button className="iv-btn" disabled={current+1>=pages} onClick={()=>setPage(current+1)}>Next</button></div></div>
      <div className="iv-media">{filtered.slice(current*PAGE,(current+1)*PAGE).map(e=><View key={e.id} entry={e} site={site}/>)}</div>
    </>}
  </details>;
}

export function Evidence({item}: {item:Investigation}) {
  const [chosen,setChosen] = useState('');
  const picked = useRef<HTMLButtonElement>(null);
  // On a phone the evidence opens under its row. An open event above it closes at the same
  // moment, so bring the chosen row back to the top instead of letting it slide away.
  useLayoutEffect(() => {
    if (chosen && window.matchMedia('(max-width:759px)').matches) picked.current?.scrollIntoView({block:'start'});
  }, [chosen]);
  if (!item.evidence?.length) return null;
  const site = displayText(item.shortSite || item.site?.split(' · ')[0] || 'Cameras Onsite');
  const {groups, other} = eventGroups(item.evidence);
  const selected = groups.find(([id])=>id===chosen) || groups[0];
  const position = groups.indexOf(selected);
  const clips = groups.filter(([,angles])=>angles.some(playable)).length;
  return <section className="iv-views" aria-label="Case camera evidence">
    <style>{evidenceStyle}</style>
    {!!groups.length && <>
      <div className="iv-row"><h3>Case footage &amp; timeline</h3><span className="iv-quiet">{groups.length} key {groups.length === 1 ? 'event' : 'events'} · Central time</span></div>
      <p className="iv-quiet">{clips} {clips===1?'event with video':'events with video'} · {groups.length-clips} without verified video. Select an event to view its evidence.</p>
      <div className="iv-timeline-layout">
        <nav className="iv-event-list" aria-label="Chronological evidence">
          {groups.map(([id,angles],i)=>{
            const e=angles[0], clock=eventTime(e), heading=displayText(e.headline || '') || eventCaption(displayText(e.caption)) || 'Awaiting visual review';
            return <button type="button" key={id} ref={selected?.[0]===id?picked:undefined} style={{order:i*2}} className={'iv-event-choice'+(selected?.[0]===id?' selected':'')} aria-pressed={selected?.[0]===id} onClick={()=>setChosen(id)}>
              <span><b>{i+1}. {clock.time}</b><small>{clock.date} · {cameraLabel(displayText(e.camera))}</small></span>
              <strong>{heading}</strong>
              <span className={'iv-event-badge'+(angles.some(playable)?' playable':'')}>{angles.some(playable)?'Playable clip':angles.some(a=>a.still)?'Still only · video unverified':'Source only'}{angles.length>1?' · '+angles.length+' views':''}</span>
            </button>;
          })}
        </nav>
        {selected && <div className="iv-media iv-event-open" key={selected[0]} style={{order:position*2+1}}>
          <div className="iv-angle-group">
            {selected[1].length>1 && <strong>Same event · {selected[1].length} views</strong>}
            {selected[1].map(entry => <View key={entry.id} entry={entry} site={site}/>)}
          </div>
        </div>}
      </div>
    </>}
    {!!other.length && <PrivateArchive entries={other} site={site}/>}
  </section>;
}
