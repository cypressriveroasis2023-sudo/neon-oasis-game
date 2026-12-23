import {useEffect, useRef, useState} from 'react';

/* Save a case file (report PDF, compiled video or one clip) to the person's own device.
   James, 13 Dec 2026: use the phone to offload things; COS keeps nothing extra.
   Nothing is uploaded or stored by COS here: the private link is read once into the page,
   then handed to the phone's share sheet (Save to Files / Photos, Mail, Messages) or,
   on a computer, downloaded. A phone only opens the share sheet on a fresh tap, so the
   first tap gets the file and a second tap shares it. */

export type Kind = 'pdf' | 'video';
const MIME: Record<Kind, string> = {pdf: 'application/pdf', video: 'video/mp4'};
const EXT: Record<Kind, string> = {pdf: '.pdf', video: '.mp4'};

// Letters, digits, spaces and . _ - only, so a saved file keeps its name on every device.
export function fileName(parts: (string | undefined)[], kind: Kind): string {
  const base = parts.filter(Boolean).join(' ')
    .replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 90) || 'COS case';
  return base + EXT[kind];
}

export function onPhone(win: Window = window): boolean {
  try { return win.matchMedia('(pointer: coarse)').matches && win.innerWidth < 900; } catch { return false; }
}

export function canShareFile(file: File, nav: Navigator = navigator): boolean {
  try { return typeof nav.share === 'function' && typeof nav.canShare === 'function' && nav.canShare({files: [file]}); }
  catch { return false; }
}

// Read the file with a running percent. Gives up after 3 minutes (a phone on a weak signal).
export async function readFile(url: string, kind: Kind, name: string, progress: (pct: number) => void,
  fetcher: typeof fetch = fetch): Promise<File> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 180000);
  try {
    const res = await fetcher(url, {signal: stop.signal, credentials: 'omit', referrerPolicy: 'no-referrer'});
    if (!res.ok) throw Error(res.status === 400 || res.status === 403 ? 'expired' : 'failed');
    const total = Number(res.headers.get('content-length')) || 0;
    const chunks: Uint8Array[] = [];
    let got = 0;
    if (res.body && total) {
      const reader = res.body.getReader();
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        chunks.push(value); got += value.length;
        progress(Math.min(99, Math.round(got / total * 100)));
      }
    } else {
      chunks.push(new Uint8Array(await res.arrayBuffer()));
    }
    progress(100);
    return new File(chunks as BlobPart[], name, {type: MIME[kind]});
  } finally {
    clearTimeout(timer);
  }
}

export function download(file: File, doc: Document = document) {
  const href = URL.createObjectURL(file);
  const a = doc.createElement('a');
  a.href = href; a.download = file.name; a.rel = 'noopener'; a.style.display = 'none';
  doc.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 60000);
}

type State = {step: 'idle'} | {step: 'getting'; pct: number} | {step: 'ready'; file: File} | {step: 'done'; how: string} | {step: 'error'; why: string};

export function SaveFile({url, kind, name, label, primary}: {url?: string; kind: Kind; name: string; label: string; primary?: boolean}) {
  const [state, setState] = useState<State>({step: 'idle'});
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  if (!url) return null;
  const phone = onPhone();

  const share = async (file: File) => {
    try {
      await navigator.share({files: [file], title: file.name});
      if (alive.current) setState({step: 'done', how: 'Shared'});
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') { if (alive.current) setState({step: 'ready', file}); return; }
      download(file);
      if (alive.current) setState({step: 'done', how: 'Saved to Downloads'});
    }
  };
  const get = async () => {
    setState({step: 'getting', pct: 0});
    try {
      const file = await readFile(url, kind, name, pct => { if (alive.current) setState({step: 'getting', pct}); });
      if (!alive.current) return;
      if (phone && canShareFile(file)) setState({step: 'ready', file});
      else { download(file); setState({step: 'done', how: 'Saved to Downloads'}); }
    } catch (e) {
      if (!alive.current) return;
      const why = (e as Error)?.message === 'expired' ? 'The private link expired. Tap Refresh cases, then try again.'
        : (e as Error)?.name === 'AbortError' ? 'The signal is too weak to finish. Try again on Wi-Fi.'
        : 'Could not get the file. Try again, or open it instead.';
      setState({step: 'error', why});
    }
  };

  const cls = 'iv-btn' + (primary ? ' primary' : '');
  if (state.step === 'getting') {
    return <button type="button" className={cls} disabled aria-live="polite">Getting {label.toLowerCase()}… {state.pct}%</button>;
  }
  if (state.step === 'ready') {
    return <button type="button" className="iv-btn primary" onClick={() => void share(state.file)}>Share or save {label.toLowerCase()}</button>;
  }
  return <>
    <button type="button" className={cls} onClick={() => void get()}>
      {state.step === 'done' ? state.how + ' · Save again' : (phone ? 'Save ' : 'Download ') + label.toLowerCase()}
    </button>
    {state.step === 'error' && <>
      <span role="alert" className="iv-source-note iv-incomplete">{state.why}</span>
      <a className="iv-btn" href={url} target="_blank" rel="noopener noreferrer">Open instead</a>
    </>}
  </>;
}
