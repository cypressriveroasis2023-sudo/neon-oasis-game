// View as IT / Service (James, 23 Dec 2026). The manager's Tech Check page asks the Tech Check page around this app
// (view-as/host.js) to lay the real tech screens over it. That page answers whether it opened; an older copy of it,
// or this app opened on its own, does not answer, and the switch says so instead of doing nothing.
export type ViewAsRole = 'it' | 'service';
export const VIEW_AS_WORD: Record<ViewAsRole, string> = {it: 'IT', service: 'Service'};

export function openViewAs(role: ViewAsRole, wait = 2500): Promise<boolean> {
  return new Promise(resolve => {
    if (location.origin === 'null' || window.parent === window) { resolve(false); return; }
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      window.removeEventListener('message', onAnswer);
      window.clearTimeout(timer);
      resolve(ok);
    };
    const onAnswer = (event: MessageEvent) => {
      if (event.origin !== location.origin || event.source !== window.parent) return;
      if (event.data?.type !== 'COS_VIEW_AS_OPENED' || event.data.role !== role) return;
      finish(event.data.ok === true);
    };
    window.addEventListener('message', onAnswer);
    const timer = window.setTimeout(() => finish(false), wait);
    window.parent.postMessage({type: 'COS_VIEW_AS_OPEN', role}, location.origin);
  });
}
