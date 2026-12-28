// The full-screen sheet every start-here tool opens in: a title, a close button and a body. Shared by the home (host.js) and the
// Owner's shelf (owner-shelf.js).
const node = (tag, text = '', cls = '') => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };
export function sheet(titleText) {
  const d = node('dialog', '', 'sh-sheet');
  const bar = node('div', '', 'sh-bar'), close = node('button', '✕', 'sh-close'); close.type = 'button'; close.setAttribute('aria-label', 'Close');
  close.onclick = () => { d.close(); d.remove(); };
  bar.append(node('h2', titleText), close);
  const body = node('div', '', 'sh-body');
  d.append(bar, body); d.addEventListener('click', e => e.stopPropagation()); d.addEventListener('close', () => d.remove());
  document.body.append(d); d.showModal();
  return {d, body, done: () => { d.close(); }};
}
