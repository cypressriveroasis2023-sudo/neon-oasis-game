// Shared with the detached no-network print document. Use CSS page margins rather
// than fixed-height pages so long narratives and accessibility font sizes can flow.
export const reportStyle = `
.iv-paper {
  --paper:#0b111c; --ink:#f6f8fc; --muted:#c3cedc; --rule:#354152; --accent:#ff4455;
  color-scheme:dark; background:var(--paper); color:var(--ink);
  font:15px/1.52 var(--body,Arial,sans-serif); overflow-wrap:anywhere;
  border:1px solid var(--rule); border-radius:12px; padding:clamp(13px,3vw,28px);
  min-width:0; text-align:left; font-variant-numeric:tabular-nums;
}
.iv-paper *{box-sizing:border-box}
.iv-paper header,.iv-paper .iv-photo-meta,.iv-paper footer {
  display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px 16px;
}
.iv-paper header{border-bottom:1px solid var(--rule);padding-bottom:15px;break-inside:avoid;break-after:avoid}
.iv-paper .iv-wordmark{display:block;width:clamp(112px,22vw,167px);max-width:100%;height:auto}
.iv-paper .iv-report-id{margin-left:auto;text-align:right}
.iv-paper .iv-report-id strong{display:block;font-size:clamp(16px,2.6vw,21px);letter-spacing:-.025em}
.iv-paper .iv-report-id b,.iv-paper .iv-report-id small{font-size:12px;color:var(--muted);letter-spacing:.07em}
.iv-paper .iv-report-id b{color:#ffc581;text-transform:uppercase}
.iv-paper .iv-site{break-inside:avoid;margin-top:18px}
.iv-paper .iv-site h3{font-weight:730;font-size:clamp(19px,3.2vw,25px);line-height:1.25;margin:0;color:var(--ink)}
.iv-paper .iv-site p{font-size:14px;color:var(--muted);margin-top:6px}
.iv-paper h4{margin:23px 0 10px;padding-left:10px;border-left:4px solid var(--accent);text-transform:uppercase;
 font:750 13px/1.28 var(--body,Arial,sans-serif);letter-spacing:.085em;color:var(--ink);break-after:avoid}
.iv-paper p{margin:0;white-space:pre-line;orphans:3;widows:3}
.iv-paper p+p{margin-top:10px}
.iv-paper .iv-response{display:grid;grid-template-columns:1fr;row-gap:0}
.iv-paper .iv-response p{padding:9px 0;border-bottom:1px solid var(--rule);margin:0;break-inside:avoid}
.iv-paper .iv-response p:first-child{padding-top:0}
.iv-paper .iv-response p:last-child{padding-bottom:0;border:none}
.iv-paper figure{margin:0 0 18px;break-inside:avoid;page-break-inside:avoid}
.iv-paper .iv-photo-meta{margin:0 0 7px;font-size:13px;line-height:1.42;color:var(--muted)}
.iv-paper .iv-photo-meta strong{color:var(--ink);font-size:14px}
.iv-paper .iv-photo-meta time{font-weight:500}
.iv-paper .iv-photo{display:block;width:100%;height:auto;max-height:375px;object-fit:contain;
 background:#070a10;border-radius:6px}
.iv-paper figcaption{margin-top:8px;color:var(--muted);font-size:14px}
.iv-paper figcaption strong{display:block;color:var(--ink);font-size:16px;line-height:1.34;margin-bottom:4px}
.iv-paper footer{margin-top:24px;border-top:1px solid var(--rule);padding-top:12px;color:var(--muted);font-size:13px;break-inside:avoid}
.iv-paper footer strong{color:var(--ink)}
@media(max-width:420px) {
  .iv-paper .iv-report-id strong{font-size:15px}
  .iv-paper .iv-wordmark{width:105px}
  .iv-paper header{gap:9px}
  .iv-paper .iv-photo-meta{gap:3px 10px}
}
`;

export const printStyle = (approved:boolean) => reportStyle + `
@page {
  size:letter;
  margin:.55in .6in .62in;
  @bottom-left{content:"Cameras Onsite · ${approved?'Incident report':'Draft for owner review'}";font:9pt Arial,sans-serif;color:#415064}
  @bottom-right{content:counter(page) " / " counter(pages);font:9pt Arial,sans-serif;color:#415064}
}
body{color-scheme:light;background:#fff;margin:0 auto;max-width:820px;font-family:Arial,sans-serif}
.iv-paper {
  --paper:#fff;--ink:#131c2a;--muted:#415064;--rule:#c8d0d9;--accent:#b51c2b;
  color-scheme:light;font-family:Arial,sans-serif;border:0;border-radius:0;
}
.iv-paper .iv-report-id b{color:#a51427}
.iv-paper .iv-photo{background:white}
button{margin:16px;padding:12px 20px;font:600 15px Arial,sans-serif;background:#111b2a;color:white;border:none;border-radius:8px}
@media print {
  body{max-width:none}
  button{display:none}
  .iv-paper{font-size:10.75pt;line-height:1.42;padding:0}
  .iv-paper .iv-site h3{font-size:17pt}
  .iv-paper h4{font-size:9.5pt}
  .iv-paper .iv-photo{max-height:2.85in;width:auto;max-width:100%;margin-inline:auto;border-radius:0}
  .iv-paper .iv-photo-meta{font-size:9.5pt}
  .iv-paper figure{margin-bottom:16pt;border-top:1px solid var(--rule);padding-top:8pt}
  .iv-paper figcaption{font-size:10pt}
  .iv-paper figcaption strong{font-size:11pt}
  .iv-paper footer{display:none}
}
`;
