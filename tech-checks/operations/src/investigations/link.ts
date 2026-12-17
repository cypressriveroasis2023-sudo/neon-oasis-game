// The same-origin COS host keeps the case ID in its own address. This is
// only a locator. Both the owner list and the case require server authorization.
const pattern=/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
export function linkedCase():string {
  try {
    if (window.parent === window) return '';
    const id = new URLSearchParams(window.parent.location.search).get('visionCase') || '';
    return pattern.test(id) ? id.toLowerCase() : '';
  } catch { return ''; }
}

// James, 17 Dec 2026: "I was using [Tech Check] earlier and it took me to the
// investigation tab for no reason." A Vision report link is followed once. The
// board mounts again when Tech Check opens the manager view or the Fleet screen
// comes back, and a case ID left in the address sent every one of those mounts to
// Investigations. Take it out of the address as soon as it has been followed.
export function forgetLinkedCase():void {
  try {
    if (window.parent === window) return;
    const url = new URL(window.parent.location.href);
    if (!url.searchParams.has('visionCase')) return;
    url.searchParams.delete('visionCase');
    window.parent.history.replaceState(window.parent.history.state, '', url.pathname + url.search + url.hash);
  } catch { /* another origin or no history: nothing to tidy */ }
}
