#!/usr/bin/env python3
"""Victor's IT sheets in the COS red and black look. Usage: build.py data.json out.pdf
This file holds no customer data. data.json:
 {"title":"DAILY IT","date":"Monday, January 4, 2027","tag":"", "intro":"", "note":"",
  "jobs":[{"pri":"P1","title":"","source":"","state":"","do":"","gate":""}],
  "tables":[{"title":"","index":"","intro":"","cols":[["Site",250],["Status",294]],"rows":[["",""]]}]}
Every text box takes 1000 characters (James Martin, 4 Dec 2026)."""
import json, re, sys, os
from reportlab.pdfgen import canvas
from reportlab.lib.utils import simpleSplit
from reportlab.lib.colors import HexColor, white
W, H, L, R = 612, 792, 34, 578
RED, INK, BAR, GOLD, LINE = map(HexColor, ('#BE1622', '#17181F', '#16181F', '#C9A24A', '#9A9CA3'))
MAX = 1000
def clean(s):
    s = str(s or '')
    s = re.sub(r'\s*-?\s*GATE\s*CODE\s*:?\s*[#\w-]*\d[\w#-]*', '', s, flags=re.I)
    for a, b in (('\u2013', '-'), ('\u2014', '-'), ('\u2019', "'"), ('\u2018', "'"), ('\u201c', '"'), ('\u201d', '"'), ('\u2022', '|'), ('\u00b7', '|'), ('\u2026', '...')): s = s.replace(a, b)
    return s.encode('latin-1', 'replace').decode('latin-1').strip()
def check(d):
    blob = json.dumps(d)
    bad = re.search(r'\b(?:\d{1,3}\.){3}\d{1,3}\b', blob) or re.search(r'\b(pass\s?word|passcode|code ?word|pin)\b\s*(is|:|=)', blob, re.I)
    if bad: sys.exit('Refused: full IP or secret in the data: ' + bad.group(0))
    for j in d['jobs']:
        for k in ('title', 'state', 'do'):
            if not j.get(k): sys.exit('Refused: a job has no ' + k + ': ' + str(j.get('title')))
def wrap(c, text, x, y, w, font='Helvetica', size=10.5, lead=14, color=INK, limit=99):
    c.setFont(font, size); c.setFillColor(color)
    lines = [l for part in clean(text).split('\n') for l in (simpleSplit(part, font, size, w) or [''])]
    if len(lines) > limit: sys.exit('Refused: text too long for its place: ' + clean(text)[:80])
    for l in lines: c.drawString(x, y, l); y -= lead
    return y
def head(c, d, n, total):
    c.setFillColor(BAR); c.rect(0, H - 94, W, 94, stroke=0, fill=1)
    c.setFillColor(GOLD); c.rect(0, H - 97, W, 3, stroke=0, fill=1)
    c.drawImage(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'logo.png'), 30, H - 82, width=176, height=62.7)
    c.setFillColor(white); c.setFont('Helvetica-Bold', 17); c.drawRightString(R, H - 34, d['title'])
    c.setFont('Helvetica', 10); c.drawRightString(R, H - 52, d['date'] + ' | Central')
    if d.get('tag'): c.setFillColor(HexColor('#FF6B74')); c.setFont('Helvetica-Bold', 10); c.drawRightString(R, H - 70, d['tag'])
    c.setFillColor(INK); c.setFont('Helvetica', 8.5); c.drawString(L, 22, 'Cameras Onsite | Internal IT'); c.drawRightString(R, 22, f'{n} / {total}')
PER = 27
def chunks(rows, n): return [rows[i:i + n] for i in range(0, len(rows), n)] or [[]]
def build(d, out):
    check(d); jobs, tables = d['jobs'], d.get('tables', [])
    tables = sorted(tables, key=lambda t: not t.get('first')); nf = sum(1 for t in tables if t.get('first'))  # "first" tables sit before the jobs
    idx = [(t.get('index', 'LIST'), t['title'], None) for t in tables]
    index = idx[:nf] + [(j['pri'], j['title'], None) for j in jobs] + idx[nf:]
    ipages = chunks(index, PER)
    first = len(ipages) + 1
    tp = [chunks(t['rows'], 32) for t in tables]
    total = len(ipages) + len(jobs) + sum(map(len, tp))
    size = [len(t) for t in tp]; jobs_at = first + sum(size[:nf])
    nums = [first + sum(size[:i]) for i in range(nf)] + [jobs_at + i for i in range(len(jobs))] + [jobs_at + len(jobs) + sum(size[nf:i]) for i in range(nf, len(tp))]
    c = canvas.Canvas(out, pagesize=(W, H)); c.setTitle(f"{d['title']} | {d['date']}"); c.setAuthor('Cameras Onsite'); f = c.acroForm
    n = 0; k = 0
    for ip in ipages:
        n += 1; head(c, d, n, total)
        c.setFillColor(INK); c.setFont('Helvetica-Bold', 18); c.drawString(L, H - 126, 'VICTOR - PRIORITY INDEX')
        y = wrap(c, d.get('intro', ''), L, H - 144, R - L, size=10, lead=13, limit=5) - 6
        for pri, title, _ in ip:
            c.setFillColor(RED if pri in ('P1', 'SITES') else INK); c.setFont('Helvetica-Bold', 9.5); c.drawString(L, y, clean(pri))
            c.setFillColor(INK); c.setFont('Helvetica', 10); c.drawString(L + 68, y, clean(title)); c.drawRightString(R, y, str(nums[k])); c.linkAbsolute('', f'p{nums[k]}', (L, y - 3, R, y + 10)); k += 1; y -= 17
        if n == len(ipages) and d.get('note'): wrap(c, d['note'], L, y - 6, R - L, size=8.5, lead=11, limit=8)
        c.showPage()
    def draw(pairs):
        nonlocal n
        for t, pages in pairs:
            for pi, rows in enumerate(pages):
                n += 1; head(c, d, n, total)
                if pi == 0: c.bookmarkPage(f'p{n}')
                c.setFillColor(INK); c.setFont('Helvetica-Bold', 15); c.drawString(L, H - 124, clean(t['title']) + (' (continued)' if pi else ''))
                y = wrap(c, t.get('intro', '') if not pi else '', L, H - 140, R - L, size=9.5, lead=12, limit=3) - 8
                x = L; c.setFillColor(RED); c.setFont('Helvetica-Bold', 9)
                for name, w in t['cols']: c.drawString(x, y, name); x += w
                y -= 15
                for r in rows:
                    x = L
                    for v, (_, w) in zip(r, t['cols']):
                        s = clean(v); c.setFillColor(RED if s.startswith('FIX') or s.startswith('ASK') else INK); c.setFont('Helvetica', 9)
                        while c.stringWidth(s, 'Helvetica', 9) > w - 6: s = s[:-1]
                        c.drawString(x, y, s); x += w
                    c.setStrokeColor(HexColor('#E3E4E8')); c.setLineWidth(.5); c.line(L, y - 4, R, y - 4); y -= 16.5
                c.showPage()
    draw(list(zip(tables, tp))[:nf])
    for j in jobs:
        n += 1; c.bookmarkPage(f'p{n}'); head(c, d, n, total)
        c.setFillColor(RED); c.roundRect(L, H - 164, 55, 35, 4, stroke=0, fill=1); c.setFillColor(white); c.setFont('Helvetica-Bold', 11); c.drawCentredString(L + 27.5, H - 150, clean(j['pri']))
        wrap(c, j['title'], 100, H - 144, R - 100, 'Helvetica-Bold', 15, 16, limit=1); wrap(c, j.get('source', ''), 100, H - 160, R - 100, size=9.5, limit=1)
        y = wrap(c, 'WHAT WE KNOW', L, H - 186, 500, 'Helvetica-Bold', 10, 15, RED); y = wrap(c, j['state'], L, y, R - L, limit=7) - 5
        y = wrap(c, 'DO THIS TODAY', L, y, 500, 'Helvetica-Bold', 10, 15, RED); y = wrap(c, j['do'], L, y, R - L, limit=7)
        if y < 448: sys.exit('Refused: too much text on ' + j['title'])
        wrap(c, 'Status (choose one)', L, 436, 300, 'Helvetica-Bold', 9.5)
        for i, s in enumerate(('Open', 'Waiting on customer', 'Needs manager', 'Ready for review')):
            x = 38 + i * 138
            f.radio(name=f'status_{n}', value=s, selected=False, x=x, y=416, size=12, buttonStyle='cross', shape='square', borderColor=INK, fillColor=white, textColor=RED, forceBorder=True, tooltip=s)
            c.setFillColor(INK); c.setFont('Helvetica', 9.5); c.drawString(x + 18, 419, s)
        y = 404
        for i, (label, h) in enumerate((('What I did today and what happened', 92), ('Proof and the time (Central)', 54), ("Manager's help: what do you need from James, and by when?", 70), ('What is left, who has it, and when', 70))):
            wrap(c, label, L, y, 500, 'Helvetica-Bold', 9.5); y -= h + 5
            f.textfield(name=f'page_{n}_{i}', x=L, y=y, width=R - L, height=h, fontSize=0, fontName='Helvetica', maxlen=MAX, fieldFlags='multiline', borderColor=LINE, fillColor=white, textColor=INK, borderWidth=1, forceBorder=True, tooltip=label)
            y -= 16
        c.showPage()
    draw(list(zip(tables, tp))[nf:])
    c.save(); print(out, total, 'pages')
if __name__ == '__main__': build(json.load(open(sys.argv[1])), sys.argv[2])
