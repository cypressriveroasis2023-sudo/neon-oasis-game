// New install test form: the layout of the signed customer info form with made-up people, numbers and passwords.
const row = (y, cells) => cells.map(([x, s, w = s.length * 4]) => ({x, y: 792 - y, s, w}));
export const SECRETS = ['Tulip77', 'Maple-9', 'Quartz X'];
/** `over` swaps single values by their default text, so a test can break one thing at a time. */
export function formPages(over = {}) {
  const v = s => s in over ? over[s] : s;
  const items = [
    ...row(98, [[233, 'CUSTOMER BILLING INFORMATION:', 168]]),
    ...row(111, [[38.7, 'Company Name', 43], [290.5, 'Company Phone #', 49]]), ...row(112, [[110, v('Synthetic builders')], [363, v('55-555-0100')]]),
    ...row(124, [[38.7, 'Company Address', 49]]), ...row(125, [[110, '100 Test blvd']]),
    ...row(138, [[38.7, 'City', 10], [289.8, 'State', 14], [421.9, 'Zip', 8]]), ...row(138.8, [[110, 'houston'], [363, 'tx'], [490, '77000']]),
    ...row(151.8, [[38.7, 'Billing Contact Name', 57], [222.7, 'Billing Phone #', 40], [422.7, 'PO# /Reference', 43]]), ...row(152.6, [[110.5, 'Pat Sample'], [290.3, '555-555-0100']]),
    ...row(165.7, [[38.7, 'Billing Contact Phone', 58], [221.9, 'Email invoice', 32], [362.1, 'Billing Email', 33]]), ...row(165.2, [[306.9, 'Yes', 9], [330.3, 'No', 7]]), ...row(166.7, [[110.5, '555-555-0100'], [422.7, 'pat@synthetic.test']]),
    ...row(179.6, [[38.7, 'Tax Exempt', 31], [125.2, 'Yes', 9], [152.2, 'No', 7], [221.9, 'Email a copy of tax exemption form. Note without proper form sales tax is required by law.', 216]]),
    ...row(194, [[259, 'SITE LOCATION (Ship To)', 115]]),
    ...row(206.6, [[38.7, 'Site Name', 28]]), ...row(207.6, [[111.4, v('Sample landing')]]),
    ...row(220.5, [[38.7, 'Site Address', 33], [289.8, 'State', 14], [421.9, 'Zip', 8]]), ...row(220.9, [[110.9, v('12 Test str Houston')], [362.6, 'tx'], [489.8, '77001']]),
    ...row(233.6, [[38.7, 'Site Contact Name', 50], [222.7, 'Site Contact #', 37], [421.9, 'Site Email', 26]]),
    ...row(248.8, [[252.6, 'RESPONDER INFORMATION', 129]]),
    ...row(260.6, [[38, '1st Responder Name', 56], [221.9, '2nd Responder Name', 59], [421.9, '3rd Responder Name', 57]]), ...row(261.2, [[110.5, 'Ana Synthetic'], [290.7, 'Ray Example'], [489.4, v('Pat Sample')]]),
    ...row(273.8, [[38, 'Email:', 16], [221.9, 'Email:', 16], [421.9, 'Email:', 16]]), ...row(274.4, [[110.1, 'ana@synthetic.test'], [290.7, v('ray@synthetic.test')], [490.2, 'pat@synthetic.test']]),
    ...row(286.9, [[38, 'Ph# 1', 15], [221.9, 'Ph# 1', 15], [421.9, 'Ph# 1', 15]]), ...row(287.3, [[110.5, '555-555-0101'], [290.3, v('555-555-0102')], [490.2, '555-555-0100']]),
    ...row(300, [[38, 'Ph# 2', 15], [221.9, 'Ph# 2', 15], [421.9, 'Ph# 2', 15]]), ...row(300.4, [[290.3, '555-555-0103']]),
    ...row(313.2, [[38, 'Send email alerts', 47], [161.7, 'Yes', 9], [192.3, 'No', 7], [221.9, 'Send email alerts', 47], [342, 'Yes', 9], [379.2, 'No', 7], [421.9, 'Send email alerts', 47], [535.4, 'Yes', 9], [570.5, 'No', 7]]),
    ...row(326.3, [[38, 'Password', 26], [221.9, 'Password', 26], [421.9, 'Password', 26]]), ...row(326.9, [[110.5, SECRETS[0]], [297.2, SECRETS[1]], [489.8, SECRETS[2]]]),
    ...row(341.5, [[258.4, 'MONITORING SCHEDULE', 117]]),
    ...row(352.6, [[135.8, 'Day of the Week', 54], [424.1, 'Monitoring', 36]]),
    ...row(364.5, [[38.5, 'Monday - Friday'], [290.7, v('6 PM - 6 AM')]]),
    ...row(375.1, [[38.9, 'Saturday - Sunday'], ...(v('24 Hours') ? [[290.7, v('24 Hours')]] : [])]),
    ...row(432.7, [[271.6, 'Special Instructions', 90]]), ...(v('Gate code is at the office.') ? row(446, [[40, v('Gate code is at the office.')]]) : []),
    ...row(512.3, [[246.7, 'Verification and Authorization', 140]]),
    ...row(524.9, [[110.2, 'It is the Client Responsibility to Bring 120vac Power to the Surveillance Units', 300]]),
    ...row(566.5, [[38.7, 'Authorized Signature', 70]]),
  ];
  return [items, [{x: 60, y: 700, s: 'Cameras Onsite Standard Terms and Conditions', w: 200}]];
}
/** The made-up form as a real PDF (letter, portrait), for the app's own pdf.js to read. */
export function formPdf(over = {}, pages = formPages(over)) {
  const esc = s => s.replace(/[\\()]/g, m => '\\' + m);
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];
  const kids = [];
  for (const p of pages) {
    const body = p.map(i => 'BT /F1 7 Tf 1 0 0 1 ' + i.x + ' ' + i.y + ' Tm (' + esc(i.s) + ') Tj ET').join('\n');
    objs.push('<< /Length ' + body.length + ' >>\nstream\n' + body + '\nendstream');
    objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ' + objs.length + ' 0 R /Resources << /Font << /F1 3 0 R >> >> >>');
    kids.push(objs.length + ' 0 R');
  }
  objs[1] = '<< /Type /Pages /Count ' + kids.length + ' /Kids [' + kids.join(' ') + '] >>';
  let out = '%PDF-1.4\n'; const at = [];
  objs.forEach((o, i) => { at.push(out.length); out += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
  const xref = out.length;
  out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + at.map(a => String(a).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return out;
}
