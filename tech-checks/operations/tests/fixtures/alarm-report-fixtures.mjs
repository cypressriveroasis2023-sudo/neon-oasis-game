// Synthetic Becklar "Detailed Activity" pages and Watchful answers for the alarm report tests. Made-up sites, people
// and numbers only. The layout copies the real file's columns (where each column's text starts and where its heading
// sits), so the reader is tested on the shape it meets; becklarPdf() writes the same pages as a real PDF for pdf.js.
export const S1 = '11111111-1111-4111-8111-111111111111', S2 = '22222222-2222-4222-8222-222222222222', S3 = '33333333-3333-4333-8333-333333333333';
export const BEGIN = Date.parse('2026-12-22T13:00:00Z'), END = Date.parse('2026-12-23T13:00:00Z');   // 7 AM to 7 AM Central
const X = {date: 57.6, xmit: 167.9, action: 241.9, initials: 388.6, signal: 426.8, comment: 613.5};
const HEAD = [[103.8, 'Date'], [193.9, 'Xmit#'], [275.3, 'Event / Operator Action'], [395.5, 'Initials'], [433.9, 'Signal'], [473.9, 'Area'], [510.9, 'Point'], [546.4, 'Point Description'], [687.5, 'Comment']];
const w = s => Math.round(s.length * 3.3 * 10) / 10;
const it = (x, y, s) => ({x, y, s, w: w(s)});

/** rows: [stamp, action, initials, comment, signal?]; a comment given as an array is wrapped over that many lines. */
function page(blocks, n, of) {
  const items = [it(354.5, 572.8, 'Detailed Activity Report'), it(352.7, 559.6, 'Dec 22, 2026 07:00:00 - Dec 23, 2026 07:00:00')];
  let y = 536;
  for (const b of blocks) {
    if (b.name) { items.push(it(57, y, b.name)); y -= 11; items.push(it(57.6, y, '100 Synthetic Way')); y -= 9; items.push(it(57.6, y, 'Houston, TX, 77000')); y -= 18; }
    if (b.header !== false) { for (const [x, s] of HEAD) items.push(it(x, y, s)); y -= 14; }
    for (const [stamp, action, initials, comment, signal] of b.rows) {
      items.push(it(X.date, y, stamp), it(X.xmit, y, b.xmit), it(X.action, y, action));
      if (initials) items.push(it(X.initials, y, initials));
      if (signal) items.push(it(X.signal, y, signal));
      const lines = Array.isArray(comment) ? comment : comment ? [comment] : [];
      lines.forEach((c, i) => items.push(it(X.comment, y - i * 8.9, c)));
      y -= Math.max(1, lines.length) * 8.9 + 2.4;
    }
    if (b.total) { items.push(it(741.7, y, 'Total Events ' + b.total)); y -= 18; }
  }
  items.push(it(60, 22, 'Dec 23, 2026 06:15:35'), it(740, 22, 'Page ' + n + ' of ' + of));
  return items;
}
const ev = (ref, site) => ["New alert " + ref + " from site '" + site.slice(0, 9), site.slice(9) + "' [Cameras On Site]"];
export function becklarPages() {
  return [
    page([
      {name: 'Synthetic Yard (W)', xmit: 'EYE90001', total: 12, rows: [
        ['Dec 22, 2026 18:30:00', '04322 - Video Event', '', ev('A-100', 'Synthetic Yard'), 'Alarm'],
        ['Dec 22, 2026 18:33:00', 'Checking Video Feed', 'OP1', ''],
        ['Dec 22, 2026 18:35:00', 'Disregard Per Instructions', 'OP1', 'personnel in ppe onsite seen. disregard per note.'],
        ['Dec 22, 2026 22:00:00', '04322 - Video Event', '', ev('A-101', 'Synthetic Yard'), 'Alarm'],
        ['Dec 22, 2026 22:03:00', 'Full Clear', 'OP2', 'security seen on site'],
        ['Dec 23, 2026 02:00:00', '04310 - Video Loss', '', 'Camera 2 video loss', 'Trouble'],
        ['Dec 23, 2026 05:10:00', '04322 - Video Event', '', ev('A-102', 'Synthetic Yard'), 'Alarm'],
        ['Dec 23, 2026 05:12:00', 'Full Clear - False Alarm', 'OP2', 'lights/shadows'],
        ['Dec 23, 2026 05:30:00', '04322 - Video Event', '', ev('A-103', 'Synthetic Yard'), 'Alarm'],
        ['Dec 23, 2026 05:33:00', 'Full Clear', 'OP3', 'personnel seen arriving'],
      ]},
      {name: 'Synthetic Depot (W)', xmit: 'EYE90002', rows: [
        ['Dec 22, 2026 23:00:00', '04322 - Video Event', '', ev('A-200', 'Synthetic Depot'), 'Alarm'],
        ['Dec 22, 2026 23:02:00', 'Checking Video Feed', 'OP4', ''],
        ['Dec 22, 2026 23:04:00', 'Call (555)010-0100 - Agency dispatched', 'OP4', 'person seen loitering, called rp and dispatched police'],
        ['Dec 22, 2026 23:05:00', 'Valid PIN', 'OP4', 'Name: Synthetic Keyholder PIN 4471'],
        ['Dec 22, 2026 23:10:00', 'Full Clear', 'OP4', 'police on site, all clear'],
      ]},
    ], 1, 2),
    page([
      {xmit: 'EYE90002', total: 10, rows: [
        ['Dec 23, 2026 01:00:00', '04322 - Video Event', '', ev('A-201', 'Synthetic Depot'), 'Alarm'],
        ['Dec 23, 2026 01:02:00', 'Activate Talk-Down', 'OP5', ''],
        ['Dec 23, 2026 01:03:00', 'Full Clear', 'OP5', 'it is raining on the site'],
        ['Dec 23, 2026 03:00:00', '04322 - Video Event', '', ev('A-202', 'Synthetic Depot'), 'Alarm'],
        ['Dec 23, 2026 03:05:00', 'Disregard Per Instructions', 'OP5', 'white van arriving. okay per gate access'],
      ]},
    ], 2, 2),
  ];
}

const nightly = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [String(d), ['00:00:00-06:00:00', '18:00:00-23:59:59']]));
export const schedules = [{id: S1, name: 'Synthetic Yard', armed: nightly}, {id: S2, name: 'Synthetic Depot', armed: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [String(d), []]))}];
const A = (ref, site, siteId, at, more = {}) => ({ref, site, siteId, at, status: 'no threat', closed: true, closedBy: 'Synthetic Operator', person: true, outcome: 'Confirmed as no threat', note: '', done: [], ...more});
export const alerts = [
  A('A-100', 'Synthetic Yard', S1, '2026-12-23T00:26:00Z', {note: 'Personnel'}), A('A-101', 'Synthetic Yard', S1, '2026-12-23T03:56:00Z', {note: 'Security seen onsite'}),
  A('A-102', 'Synthetic Yard', S1, '2026-12-23T11:06:00Z', {note: 'Lights/shadows'}), A('A-103', 'Synthetic Yard', S1, '2026-12-23T11:26:00Z', {note: 'Personnel seen arriving'}),
  A('A-104', 'Synthetic Yard', S1, '2026-12-23T08:00:00Z', {person: false, closedBy: 'Quill', status: 'false alarm'}),
  A('A-200', 'Synthetic Depot', S2, '2026-12-23T04:56:00Z', {done: ['police'], note: 'Police on site'}), A('A-201', 'Synthetic Depot', S2, '2026-12-23T06:56:00Z', {note: 'Weather'}),
  A('A-202', 'Synthetic Depot', S2, '2026-12-23T08:56:00Z', {note: 'Gate access'}),
  A('A-300', 'Synthetic Test Site', S3, '2026-12-23T09:00:00Z', {closed: false, closedBy: '', person: false, status: 'intruder', outcome: ''}),
  A('A-301', 'Synthetic Test Site', S3, '2026-12-23T09:30:00Z', {closed: false, closedBy: '', person: false, status: 'intruder', outcome: ''}),
];

/** The same pages as a real PDF (Helvetica, one text run per piece), for the browser's pdf.js. */
export function becklarPdf(pages = becklarPages()) {
  const esc = s => s.replace(/[\\()]/g, m => '\\' + m);
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];
  const kids = [];
  for (const p of pages) {
    const body = p.map(i => 'BT /F1 7 Tf 1 0 0 1 ' + i.x + ' ' + i.y + ' Tm (' + esc(i.s) + ') Tj ET').join('\n');
    objs.push('<< /Length ' + body.length + ' >>\nstream\n' + body + '\nendstream');
    objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Contents ' + objs.length + ' 0 R /Resources << /Font << /F1 3 0 R >> >> >>');
    kids.push(objs.length + ' 0 R');
  }
  objs[1] = '<< /Type /Pages /Count ' + kids.length + ' /Kids [' + kids.join(' ') + '] >>';
  let out = '%PDF-1.4\n'; const at = [];
  objs.forEach((o, i) => { at.push(out.length); out += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
  const xref = out.length;
  out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + at.map(a => String(a).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return Uint8Array.from(out, c => c.charCodeAt(0) & 0xff);
}
