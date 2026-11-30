// The Watchful setup check lives in the Tech Check page that holds this app (watchful-setup/host.js).
// This asks that page to open it; the page checks who is signed in, as it does for its own button.
export const WATCHFUL_SETUP_TOOL = 'Watchful setup check';
export function openWatchfulSetup(): void {
  if (window.parent === window || location.origin === 'null') return;
  window.parent.postMessage({ type: 'COS_WATCHFUL_OPEN' }, location.origin);
}
