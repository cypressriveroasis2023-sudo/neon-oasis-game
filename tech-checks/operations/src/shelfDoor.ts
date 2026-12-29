// The Owner's shelf buttons (James, 28 Dec 2026). The Shelf stock box asks the Tech Check page around this app
// (start-here/owner-shelf.js) to open IT's own shelf over it. That page answers whether it opened; an older copy of it, or this
// app opened on its own, does not answer, and the box says so instead of doing nothing.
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
