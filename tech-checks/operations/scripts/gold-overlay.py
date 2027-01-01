#!/usr/bin/env python3
"""Builds tech-checks/company-host-gold.css from the frozen company-host-theme.css: the same selectors, rule for rule,
with only the colours changed (navy and blue-grey to black, graphite and gold). Run: python3 gold_overlay.py <tech-checks dir>"""
import re, sys, pathlib
root = pathlib.Path(sys.argv[1])
src = (root / 'company-host-theme.css').read_text()
src = re.sub(r'/\*.*?\*/', '', src, flags=re.S)

MAP = {  # the older navy family -> black, graphite, gold
    '#0B111C': '#000000', '#111B2A': '#0d0d0c', '#172337': '#171716', '#2C3B51': '#4f4424', '#203456': '#2a2210', '#355587': '#8f7a3a',
    '#415777': '#6b5a2a', '#617895': '#8f7a3a', '#A3B3CA': '#b9b3a3', '#C5D2E4': '#e6dfca', '#E6EDF7': '#f5f3ee',
}
GOLD, GOLD_L, EDGE = '#d4af37', '#f2d680', '#8f7a3a'
GENERIC_BUTTON = ('button', ':is(button,.primary)')

def rules(text):
    out, i, n = [], 0, len(text)
    while i < n:
        j = text.find('{', i)
        if j < 0: break
        sel = text[i:j].strip()
        depth, k = 1, j + 1
        while k < n and depth:
            depth += text[k] == '{'; depth -= text[k] == '}'; k += 1
        out.append((sel, text[j + 1:k - 1]))
        i = k
    return out

def recolor(sel, body):
    decls = [d.strip() for d in body.split(';') if d.strip()]
    red_fill = any(re.match(r'background(-color)?\s*:\s*#C8102E', d, re.I) for d in decls)
    generic = red_fill and sel.split()[-1] in GENERIC_BUTTON
    keep_red = '.red' in sel or 'danger' in sel or 'signout' in sel
    out = []
    for d in decls:
        prop, _, val = d.partition(':'); prop = prop.strip().lower(); new = val
        for old, to in MAP.items(): new = re.sub(re.escape(old) + r'\b', to, new, flags=re.I)
        new = re.sub(r'rgba\(3,8,16,\.76\)', 'rgba(0,0,0,.82)', new)
        if prop.startswith('--') and re.search(r'red', prop): new = val          # the named reds stay red
        elif prop == 'accent-color': new = re.sub(r'#C8102E', GOLD, new, flags=re.I)
        elif red_fill and generic:                                                 # every older button: black, gold edge, white words
            if prop.startswith('background'): new = re.sub(r'#C8102E', '#141414', new, flags=re.I)
            elif prop.startswith('border'): new = re.sub(r'#FF8A93|#C8102E', EDGE, new, flags=re.I)
        elif red_fill:                                                             # a picked / next button, a progress bar: gold
            if prop.startswith('background') or prop.startswith('border'): new = re.sub(r'#C8102E', GOLD, new, flags=re.I)
            elif prop == 'color': new = re.sub(r'#fff\b', '#111111', new, flags=re.I)
        elif not keep_red: new = re.sub(r'#FF8A93', GOLD_L, new, flags=re.I)     # the pink accent (focus ring, links, picked tab) is gold
        if new != val: out.append(prop + ':' + new.strip())
    return out

lines = []
for sel, body in rules(src):
    if sel.startswith('@font-face'): continue
    if sel.startswith('@media'):
        inner = [(s, recolor(s, b)) for s, b in rules(body)]
        inner = [s + '{' + ';'.join(d) + '}' for s, d in inner if d]
        if inner: lines.append(sel + '{' + ''.join(inner) + '}')
        continue
    d = recolor(sel, body)
    if d: lines.append(sel + '{' + ';'.join(d) + '}')
head = """/* COS black and gold over the older navy Tech Check theme (James Martin, 1 Jan 2027: "I need the blue to disappear ...
   Should match the theme of the gold all the way through it").
   company-host-theme.css is frozen (tests pin its colours), so this file repeats its selectors, rule for rule, with only
   the colours changed, and is linked right after it: same strength, later in the page, so it wins, and every newer
   screen style that already beat the older theme still beats this. Built by operations/scripts/gold-overlay.py; do not
   edit by hand. Nothing here sets display, visibility or pointer-events. */
"""
EXTRAS = """/* The first Tech Check sheet (styles.css) paints every typed-in box dark blue and keeps its own blue-grey variables. */
:root{--tc-bg:#000000;--tc-panel:#0d0d0c;--tc-panel2:#141413;--tc-panel3:#1a1a18;--tc-line:#4f4424;--tc-line2:#6b5a2a;--tc-text:#f5f3ee;--tc-muted:#b9b3a3}
html body :is(input,select,textarea){background-color:#0d0d0d!important}
html body select option{background:#0d0d0d!important}
"""
(root / 'company-host-gold.css').write_text(head + '\n'.join(lines) + '\n' + EXTRAS)
print(len(lines), 'rules')
