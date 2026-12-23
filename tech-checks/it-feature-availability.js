// Deliberate, reversible product availability switch. Never tied to mHelp health.
// Existing authorization, records and Owner controls remain unchanged.
export const IT_DAILY_ONLY = true;
// Every stand and every camera: the same equipment screens the owner has, so a
// tech can find a unit and put it right without asking anyone. The COS Board is
// here too (James, 23 Dec 2026: "i want cos to show up on victors account like
// mine minus the owner app controls"); every board read is already Owner or IT,
// and the Manager tab stays the owner's because its own read refuses anyone
// else. Team, mHelp sync and the owner's record-authority screens are still not
// here, and IT_DAILY_ONLY still holds the paused IT modules shut - the
// standalone repair page, production assignments and ticket instructions are
// untouched by this list. Each entry is filtered again by what the session
// actually grants.
export const IT_DAILY_WORKSPACES = Object.freeze([
  'Fleet Dashboard','Daily Board','Camera Health','InHand Routers','Victron VRM','Unit Tracker','Tech Check',
]);
export const itDailyLabel = name => ({'Field Map':'Fleet Dashboard','Fleet Dashboard':'Fleet Dashboard','Daily Board':'COS Board','Victron VRM':'Victron Power','Unit Tracker':'2027 Unit Tracker'}[name] || name);

// Keep the explicit daily context across the existing camera tools, including new tabs.
export function itDailyCameraUrl(href, search = globalThis.location?.search || '') {
  const params = new URLSearchParams(search);
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href) || !IT_DAILY_ONLY || !(params.get('itDaily') === '1' || ['fleet','it-daily'].includes(params.get('mode'))) || !/(?:^|\/)camera-(?:health|detail)\.html(?:[?#]|$)/.test(href)) return href;
  const [path, ...fragment] = href.split('#'), at = path.indexOf('?');
  const query = new URLSearchParams(at < 0 ? '' : path.slice(at + 1));
  if (query.getAll('itDaily').length === 1 && query.get('itDaily') === '1') return href;
  query.set('itDaily','1');
  return (at < 0 ? path : path.slice(0,at)) + '?' + query.toString() + (fragment.length ? '#' + fragment.join('#') : '');
}
