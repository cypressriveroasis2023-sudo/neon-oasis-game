// The Owner's shelf buttons (James, 28 Dec 2026). The Shelf stock box asks the Tech Check page around this app
// (start-here/owner-shelf.js) to open IT's own shelf over it. That page answers whether it opened; an older copy of it, or this
// app opened on its own, does not answer, and the box says so instead of doing nothing.
import {parseManagerSnapshot, type ManagerSnapshot} from './managerBridge';

export type ShelfAsk = {add?: string; unit?: string; act?: 'transfer' | 'off' | 'test' | 'needs'};

let stop: (() => void) | null = null;
export function openShelf(ask: ShelfAsk, changed: () => void, wait = 2500): Promise<boolean> {
  return new Promise(resolve => {
    if (location.origin === 'null' || window.parent === window) { resolve(false); return; }
    stop?.();
    const end = () => { window.removeEventListener('message', hear); window.clearTimeout(timer); if (stop === end) stop = null; };
    const hear = (event: MessageEvent) => {
      if (event.origin !== location.origin || event.source !== window.parent) return;
      const type = event.data?.type;
      if (type === 'COS_SHELF_OPENED') { window.clearTimeout(timer); const ok = event.data.ok === true; if (!ok) end(); resolve(ok); }
      else if (type === 'COS_SHELF_CHANGED') changed();
      else if (type === 'COS_SHELF_CLOSED') end();
    };
    const timer = window.setTimeout(() => { end(); resolve(false); }, wait);
    stop = end;
    window.addEventListener('message', hear);
    window.parent.postMessage({...ask, type: 'COS_SHELF_OPEN'}, location.origin);
  });
}

// IT's own Shelf tab (James, 29 Dec 2026: "Is it set up on victors log in also?"). An IT sign-in has no manager read, so the
// Tech Check page around this app (start-here/owner-shelf.js) reads the shelf alone: the shelf and today's handoffs, nothing else.
// The Owner's page does not answer this (his shelf comes with his manager read), so for him it ends quietly.
function shelfAsk(kind: 'read' | 'photo', body: Record<string, unknown>, wait: number): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    if (location.origin === 'null' || window.parent === window) { reject(new Error('unavailable')); return; }
    const requestId = crypto.randomUUID();
    const end = () => { window.removeEventListener('message', hear); window.clearTimeout(timer); };
    const hear = (event: MessageEvent) => {
      if (event.origin !== location.origin || event.source !== window.parent || event.data?.type !== 'COS_SHELF_RESPONSE' || event.data.requestId !== requestId) return;
      end();
      if (typeof event.data.error === 'string') reject(new Error(event.data.error)); else resolve(event.data);
    };
    const timer = window.setTimeout(() => { end(); reject(new Error('timeout')); }, wait);
    window.addEventListener('message', hear);
    window.parent.postMessage({...body, type: 'COS_SHELF_REQUEST', requestId, kind}, location.origin);
  });
}
let held: {snapshot: ManagerSnapshot; at: number} | null = null;
export async function readShelfOnly(fresh = false): Promise<ManagerSnapshot> {
  if (!fresh && held && Date.now() - held.at < 20000) return held.snapshot;
  const answer = await shelfAsk('read', {}, held ? 20000 : 8000);
  const snapshot = parseManagerSnapshot(answer.snapshot);
  if (!snapshot.shelf) throw new Error('unavailable');
  held = {snapshot, at: Date.now()};
  return snapshot;
}
export async function shelfPhoto(path: string): Promise<string> {
  const answer = await shelfAsk('photo', {path}, 15000);
  if (typeof answer.url !== 'string' || !/^https:\/\//.test(answer.url)) throw new Error('unavailable');
  return answer.url;
}
