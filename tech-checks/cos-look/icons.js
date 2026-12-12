// COS icons for Tech Check: drawn for COS, in the same hand as the COS app's own icons
// (24 grid, 1.8 line, round ends, currentColor). One icon per job, so a tech learns them.
// Never an emoji or a stock icon. Add new ones here, in the same style.
const P = {
  // Service jobs
  bringBack: '<path d="M2.5 21V10l6.5-4.5L15.5 10v11"/><path d="M6.5 21v-5h5v5"/><path d="M22 13.5h-5.5"/><path d="m19 11-2.5 2.5L19 16"/><path d="M1.5 21h15"/>',
  signFor: '<path d="M9 3.5h6v3H9z"/><path d="M8.5 5H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-2.5"/><path d="m8.5 13.5 2.5 2.5 4.5-5"/>',
  install: '<path d="M3.5 6.5h10l2.5 2.5-2.5 2.5h-10z"/><path d="M8 11.5V21M5 21h6"/><path d="M18.5 4.5a6 6 0 0 1 0 9"/><path d="M20.8 2.5a9 9 0 0 1 0 13"/>',
  handOver: '<path d="M3.5 8h13"/><path d="m13.5 4.5 3.5 3.5-3.5 3.5"/><path d="M20.5 16h-13"/><path d="m10.5 12.5-3.5 3.5 3.5 3.5"/>',
  whereIs: '<path d="M11.5 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0"/><circle cx="11.5" cy="10" r="2.2"/><circle cx="17" cy="17" r="2.7"/><path d="m19 19 2.5 2.5"/>',
  // IT takes a handoff back: the unit, and the arrow turning round to it
  cancelHandoff: '<rect x="3" y="10.5" width="8" height="8" rx="1.3"/><path d="M3 13.8h8"/><path d="M21 16a5.5 5.5 0 0 0-5.5-5.5H14"/><path d="m16.3 8-2.5 2.5 2.5 2.5"/>',
  // Daily tools
  truck: '<path d="M2.5 6.5h11v10h-11z"/><path d="M13.5 9.5h4l3.5 3.5v3.5h-7.5"/><circle cx="6.5" cy="18" r="1.8"/><circle cx="16.5" cy="18" r="1.8"/>',
  truckCheck: '<path d="M2.5 9.5h9v7h-9z"/><path d="M11.5 11.5h3.5l3 3v2h-6.5"/><circle cx="6" cy="18.3" r="1.6"/><circle cx="15" cy="18.3" r="1.6"/><path d="m14 5 2 2 4.5-4.5"/>',
  trailer: '<path d="M2.5 7.5h14v9h-14z"/><path d="M16.5 14.5h5"/><circle cx="7" cy="18.3" r="1.7"/><circle cx="12" cy="18.3" r="1.7"/><path d="M6 11h7"/>',
  inventory: '<path d="M8 3.5h8v7H8z"/><path d="M3.5 13.5h8v7h-8z"/><path d="M12.5 13.5h8v7h-8z"/><path d="M10.5 7h3"/><path d="M6 17h3M15 17h3"/>',
  ticket: '<path d="M3.5 6.5h17v3a2.5 2.5 0 0 0 0 5v3h-17v-3a2.5 2.5 0 0 0 0-5z"/><path d="M14.5 7v2M14.5 11v2M14.5 15v2"/><path d="M7 10.5h4M7 13.5h3"/>',
  swaps: '<path d="M19.5 10.5A7.5 7.5 0 0 0 6 6.3"/><path d="M5 3v4h4"/><path d="M4.5 13.5A7.5 7.5 0 0 0 18 17.7"/><path d="M19 21v-4h-4"/>',
  returnIT: '<rect x="3.5" y="9" width="10" height="11" rx="1.5"/><path d="M3.5 13h10"/><path d="M16 12.5h5"/><path d="m18.5 10 2.5 2.5-2.5 2.5"/><path d="M8.5 4.5h7a2 2 0 0 1 2 2V9"/>',
  watchful: '<path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.8"/><path d="M12 2.5v1.5M4.8 4.8l1 1M19.2 4.8l-1 1"/>',
  // IT jobs
  outToTech: '<rect x="2.5" y="8" width="9" height="9" rx="1.5"/><path d="M2.5 11.5h9"/><path d="M14 12.5h6.5"/><path d="m17.5 9.5 3 3-3 3"/>',
  outToSite: '<rect x="2.5" y="9" width="7.5" height="7.5" rx="1.3"/><path d="M2.5 12.3H10"/><path d="M11.5 12.7h3.5"/><path d="m13.3 10.7 2 2-2 2"/><path d="M19 20.5s-3.3-2.9-3.3-5.6a3.3 3.3 0 0 1 6.6 0c0 2.7-3.3 5.6-3.3 5.6z"/><circle cx="19" cy="14.9" r="1.1"/>',
  checkIn: '<path d="M4 9.5 12 5l8 4.5v9L12 23l-8-4.5z"/><path d="M4 9.5 12 14l8-4.5M12 14v9"/><path d="M12 1v6"/><path d="m9.5 4.5 2.5 2.5 2.5-2.5"/>',
  // Small marks used inside screens
  photo: '<path d="M3.5 8.5a1.5 1.5 0 0 1 1.5-1.5h2.5L9 5h6l1.5 2H19a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z"/><circle cx="12" cy="13" r="3.3"/>',
  map: '<path d="M3 6.5 8.5 4l7 2.5L21 4v13.5L15.5 20l-7-2.5L3 20z"/><path d="M8.5 4v13.5M15.5 6.5V20"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4h-4"/>',
  add: '<path d="M12 5v14M5 12h14"/>',
  upload: '<path d="M12 15V4"/><path d="m7.5 8.5 4.5-4.5 4.5 4.5"/><path d="M4.5 15v3.5a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5V15"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  warning: '<path d="M12 4 21 19.5H3z"/><path d="M12 10v4.5"/><path d="M12 17.2v.1"/>',
  flag: '<path d="M5.5 21V4"/><path d="M5.5 4.5h11l-2 4 2 4h-11"/>',
  person: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  noPhoto: '<circle cx="12" cy="12" r="8.5"/><path d="m6 6 12 12"/>',
};
export const COS_ICON_NAMES = Object.keys(P);
export function cosIcon(name, cls = 'cl-ico') {
  const span = document.createElement('span');
  span.className = cls; span.setAttribute('aria-hidden', 'true'); span.dataset.ico = name;
  span.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" focusable="false">' + (P[name] || '') + '</svg>';
  return span;
}
// A small icon in front of words, inline (no tile), for marks inside a screen.
export function withIcon(el, name) { el.prepend(cosIcon(name, 'cl-inline')); return el; }
