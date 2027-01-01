// "No blue" scan (James Martin, 1 Jan 2027: "I need the blue to disappear ... match the theme of the gold all the way
// through it"). Reads the colours the browser actually painted on everything visible and answers the blue ones.
// Blue = a hue between cyan and violet with real colour in it; near-black, near-white and plain greys are not blue.
export const blueScan = (page, rootSelector = 'body') => page.evaluate(selector => {
  const parse = text => {
    const out = [];
    for (const m of String(text).matchAll(/rgba?\(([^)]+)\)|color\(srgb ([^)]+)\)/g)) {
      const p = (m[1] || m[2]).split(/[,\s/]+/).filter(Boolean).map(Number), unit = m[2] ? 255 : 1;
      out.push({r: p[0] * unit, g: p[1] * unit, b: p[2] * unit, a: p[3] === undefined ? 1 : p[3]});
    }
    return out;
  };
  const blue = c => {
    if (!c || c.a < 0.2) return false;
    const r = c.r / 255, g = c.g / 255, b = c.b / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    if (d * 255 < 14 || l < 0.055 || l > 0.93) return false;
    const s = d / (1 - Math.abs(2 * l - 1));
    let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if (h < 0) h += 360;
    return h >= 186 && h <= 262 && s >= 0.2;
  };
  const hex = c => '#' + [c.r, c.g, c.b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('') + (c.a < 1 ? '/' + c.a : '');
  const seen = new Map();
  const note = (el, prop, c) => {
    const box = el.getBoundingClientRect();
    const name = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.') : '');
    const key = name + '|' + prop + '|' + hex(c);
    const had = seen.get(key);
    if (had) { had.n++; had.area = Math.max(had.area, Math.round(box.width * box.height)); }
    else seen.set(key, {el: name, prop, color: hex(c), n: 1, area: Math.round(box.width * box.height), text: (el.textContent || '').trim().slice(0, 40)});
  };
  const root = document.querySelector(selector) || document.body;
  const all = [root, ...root.querySelectorAll('*')];
  for (const el of all) {
    const box = el.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) < 0.05) continue;
    if (box.bottom < 0 || box.top > innerHeight * 6 || box.right < 0 || box.left > innerWidth) continue;
    for (const c of parse(cs.backgroundColor)) if (blue(c)) note(el, 'background', c);
    if (cs.backgroundImage && cs.backgroundImage !== 'none') for (const c of parse(cs.backgroundImage)) if (blue(c)) note(el, 'gradient', c);
    const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    if (own || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) for (const c of parse(cs.color)) if (blue(c)) note(el, 'text', c);
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) if (parseFloat(cs['border' + side + 'Width']) > 0 && cs['border' + side + 'Style'] !== 'none') for (const c of parse(cs['border' + side + 'Color'])) if (blue(c)) note(el, 'border', c);
    if (cs.boxShadow && cs.boxShadow !== 'none') for (const c of parse(cs.boxShadow)) if (blue(c)) note(el, 'shadow', c);
    if (parseFloat(cs.outlineWidth) > 0 && cs.outlineStyle !== 'none') for (const c of parse(cs.outlineColor)) if (blue(c)) note(el, 'outline', c);
    if (el instanceof SVGElement) { for (const c of parse(cs.fill)) if (blue(c)) note(el, 'fill', c); for (const c of parse(cs.stroke)) if (blue(c)) note(el, 'stroke', c); }
    for (const pseudo of ['::before', '::after']) {
      const ps = getComputedStyle(el, pseudo);
      if (!ps.content || ps.content === 'none' || ps.display === 'none') continue;
      for (const c of parse(ps.backgroundColor)) if (blue(c)) note(el, pseudo + ' background', c);
      if (ps.backgroundImage && ps.backgroundImage !== 'none') for (const c of parse(ps.backgroundImage)) if (blue(c)) note(el, pseudo + ' gradient', c);
      if (ps.boxShadow && ps.boxShadow !== 'none') for (const c of parse(ps.boxShadow)) if (blue(c)) note(el, pseudo + ' shadow', c);
    }
  }
  return [...seen.values()].sort((a, b) => b.area - a.area);
}, rootSelector);
export const blueLines = hits => hits.map(h => `${h.color} ${h.prop} x${h.n} ${h.el} [${h.area}px²] "${h.text}"`);
