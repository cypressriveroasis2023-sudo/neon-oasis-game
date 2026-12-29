/**
 * The COS look, taken from the Victron Power page (James, 28 Nov 2026: "I want this theme on my entire program").
 *
 * One set of values every screen uses: graphite cards with a fine champagne edge, small gold uppercase
 * labels, light clean numbers, a gold main button with an outlined second button.
 *
 * Rules that do not change with the look:
 * - Status colours keep their meaning and their colours: red Down, amber Camera issues, green Up, grey Unknown.
 *   Champagne is chrome (labels, edges, buttons), never a status, so nothing gold can be read as a warning.
 * - The COS red mark and the red bottom bar stay; they are the brand.
 * - Text on lists and the board stays bigger and stronger than on the Victron page, for a phone in the sun.
 * - PDFs keep the red-and-black IT sheet look. This is the app only.
 */

/** The values, as CSS custom properties. Use these, not raw colours, so every screen moves together. */
export const COS_THEME_VARS = [
  '--cos-lux:#7fb0ff',
  '--cos-lux-strong:#ffffff',
  '--cos-lux-soft:rgba(74,134,255,.34)',
  '--cos-lux-faint:rgba(74,134,255,.14)',
  '--cos-ink:#f1f4f8',
  '--cos-mute:#98a1b0',
  '--cos-hair:rgba(255,255,255,.07)',
  '--cos-card:radial-gradient(130% 90% at 0% 0%,#12284a 0%,#0a1b33 60%,#061022 100%)',
  '--cos-card-flat:#0a1b33',
  '--cos-card-edge:inset 0 1px 0 rgba(255,255,255,.05),0 8px 20px rgba(0,0,0,.28)',
  '--cos-gold-button:linear-gradient(180deg,#4d86e8 0%,#2a5fc4 55%,#173f8f 100%)',
  '--cos-gold-button-ink:#ffffff',
  '--cos-radius:16px',
].join(';');

/**
 * The COS Board in this look. The board draws inside its own shadow root, so it gets the values
 * here and these rules are added after its own styles. Only how things look changes: no layout,
 * no wording, no status colour.
 */
export const COS_BOARD_THEME_CSS = `
/* ---- COS look (from the Victron Power page, 28 Nov 2026) ---- */
:host{${COS_THEME_VARS}}
.cosb{--s1:#0a1b33;--s2:#0d2244;--s3:#0f1a2b;--line:var(--cos-lux-faint);--line2:rgba(74,134,255,.22);--rad:var(--cos-radius)}
.top{background:linear-gradient(180deg,#0a0a0a,#000);border-bottom:1px solid var(--cos-lux-faint)}
.eyebrow{color:var(--cos-lux);letter-spacing:.16em;text-transform:uppercase;font-size:11px}
h1{letter-spacing:-.005em}
.asof{background:#060606;border-bottom:1px solid var(--cos-lux-faint)}
.refresh,.fixbtn,.trbtn.go,.tool.t-tr{background:var(--cos-gold-button);color:var(--cos-gold-button-ink);box-shadow:0 6px 18px -8px rgba(227,38,45,.5),inset 0 1px 0 rgba(255,255,255,.45)}
.fixbtn.alt,.close,.lk,.segb,.pdone{background:transparent;border:1px solid var(--cos-lux-soft);box-shadow:none;color:var(--cos-ink)}
a.lk,button.mgitem{color:var(--cos-lux-strong)}
.tab{border-color:var(--cos-lux-faint);color:var(--cos-mute)}
.tab[aria-selected="true"]{background:var(--cos-card);border-color:var(--cos-lux-soft);color:var(--cos-ink);box-shadow:var(--cos-card-edge)}
.chip{background:transparent;border-color:var(--cos-lux-faint);color:var(--cos-mute)}
.chip[aria-pressed="true"]{background:var(--cos-card);border-color:var(--cos-lux-soft);color:var(--cos-ink)}
.search{background:#03060c;border-color:var(--cos-lux-faint)}
.search:focus{border-color:var(--cos-lux-soft);outline:none}
/* The four counts: graphite cards, a status dot in the corner, the number light but still bold enough to read outside. */
.tile,.mini,.mgnum{background:var(--cos-card);border:1px solid var(--cos-lux-faint);box-shadow:var(--cos-card-edge)}
.tile{position:relative;border-radius:var(--cos-radius)}
.tile .num{font-weight:600;letter-spacing:-.025em}
.tile .lab{font-size:11.5px;font-weight:650;letter-spacing:.13em;text-transform:uppercase;color:var(--cos-mute)}
.tile[aria-pressed="true"]{background:var(--cos-card);border-color:var(--c);box-shadow:0 0 0 1px var(--c),var(--cos-card-edge)}
.tile[aria-pressed="true"] .lab{color:var(--cos-ink)}
.mini{border-radius:14px;color:var(--cos-mute);font-size:12px;letter-spacing:.08em;text-transform:uppercase}
.mini b{font-weight:600;color:var(--cos-ink);letter-spacing:-.02em;text-transform:none}
.mini[aria-pressed="true"]{border-color:var(--cos-lux-soft);color:var(--cos-ink)}
.count{color:var(--cos-lux);font-size:11.5px;font-weight:600;letter-spacing:.16em;text-transform:uppercase}
/* Unit rows: the status colour keeps its edge, on a graphite card. */
.row{background:var(--cos-card);border-color:var(--cos-lux-faint);border-left-color:var(--c);box-shadow:inset 0 1px 0 rgba(255,255,255,.04)}
.row .name{color:var(--cos-ink)}
.row .side small{color:var(--cos-mute)}
.tag{background:transparent;border-color:var(--cos-lux-faint);color:var(--cos-mute)}
/* A unit's card. */
.panel{background:radial-gradient(900px 520px at 70% -10%,#12284a 0%,transparent 60%),#07090d}
.phead{background:linear-gradient(180deg,#0c1119,#080b11)}
.phead h2{color:var(--cos-ink)}
.box,.prow,.tcard,.hist li{background:var(--cos-card);border-color:var(--cos-lux-faint);border-radius:var(--cos-radius);box-shadow:var(--cos-card-edge)}
.box h3,.tsec h3,.mgedit h3,.cmp .hd{color:var(--cos-lux);letter-spacing:.16em}
.kv dt,.note{color:var(--cos-mute)}
.box.trb,.box.chkb{background:var(--cos-card)}
.empty{background:var(--cos-card);border-color:var(--cos-lux-faint)}
.mapwrap{border-color:var(--cos-lux-faint);border-radius:var(--cos-radius)}
.toast{background:#141821;border-color:var(--cos-lux-faint);border-left-color:var(--cos-lux)}
/* ---- Style kit, 3 Dec 2026 (James: "go" on the before/after). Counts in two labelled rows: camera status
   on top, equipment under it. In Field counts all field equipment (stands too), so it joins the equipment
   row instead of sitting beside the camera counts. Same buttons, same numbers, same filters. ---- */
#cosb:not(.tv) #kpi .fleet-health-label{grid-column:1/-1;order:-1;margin:0;font-size:11.5px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--cos-lux)}
#cosb:not(.tv) #kpi #tiles>*{order:0}
#cosb:not(.tv) #kpi #shoprow::before{content:"Equipment";grid-column:1/-1;order:1;margin:6px 0 0;font-size:11.5px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--cos-lux)}
#cosb:not(.tv) #kpi :is(#fieldHeadline,#shoprow)>*{order:2}
#cosb.mid:not(.tv) #kpi,#cosb.wide:not(.tv) #kpi{grid-template-columns:repeat(4,minmax(0,1fr))}
/* The second label adds a line, so the desk count boxes give back a few pixels to keep the list as tall as before. */
#cosb.wide:not(.tv) #kpi{--count-height:78px;row-gap:6px}
#cosb:not(.tv) #kpi #shoprow::before{margin-top:2px;line-height:1.2}
#cosb.mid:not(.tv) #kpi .fleet-health-label,#cosb.wide:not(.tv) #kpi .fleet-health-label{grid-column:1/-1}
#cosb:not(.tv) #kpi .field-total{background:var(--cos-card);border:1px solid var(--cos-lux-faint);box-shadow:var(--cos-card-edge)}
#cosb:not(.tv) #kpi .field-total strong{color:var(--cos-ink)}
#cosb:not(.tv) #kpi .field-total small{color:var(--cos-mute)}
/* The unit card's main action is the COS gold button, and "What's going on" is a COS card. */
#cosb:not(.tv) #panel .tool.t-ck:not(:disabled){background:var(--cos-gold-button);color:var(--cos-gold-button-ink);border:0;box-shadow:0 6px 18px -8px rgba(227,38,45,.5),inset 0 1px 0 rgba(255,255,255,.45)}
#cosb:not(.tv) #panel .tool.t-ck:not(:disabled) *{color:var(--cos-gold-button-ink)}
#cosb:not(.tv) #panel .box.diag{background:var(--cos-card);border-color:var(--cos-lux-faint)}
#cosb:not(.tv) #panel .box.diag h3{color:var(--cos-lux)}
/* Addresses (3 Dec 2026): the unit IP and each camera's IP:port on the card, and the Cameras tab. */
.addr{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin:0 0 12px;padding:10px 12px;border:1px solid var(--cos-lux-faint);border-radius:12px;background:#03060c}
.addr .k{font-size:11.5px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--cos-lux)}
.addr .ipline,.ipline{font-size:18px;font-weight:700;letter-spacing:.02em;color:var(--cos-ink);font-variant-numeric:tabular-nums}
.addr small,.camaddr small{color:var(--cos-mute);font-size:12.5px}
.camaddr{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin-top:6px}
.camaddr b{font-size:15px;font-weight:700;color:var(--cos-ink);font-variant-numeric:tabular-nums}
.camrow{display:grid;grid-template-columns:minmax(0,1.2fr) auto minmax(0,1.6fr);align-items:center;gap:8px 14px;padding:12px 14px;margin:0 0 8px;border:1px solid var(--cos-lux-faint);border-left:4px solid var(--unk);border-radius:12px;background:var(--cos-card)}
.camrow.c-off{border-left-color:var(--down)}.camrow.c-on{border-left-color:var(--up)}
.camrow .cw{display:flex;flex-direction:column;gap:3px;min-width:0}
.camrow .cw b{font-size:16px;color:var(--cos-ink)}
.camrow .camaddr{margin:0}
.unitlk{all:unset;cursor:pointer;color:var(--cos-lux-strong);font-size:13.5px;text-decoration:underline;text-underline-offset:3px}
.unitlk:focus-visible{outline:2px solid var(--cos-lux);outline-offset:2px}
@media(max-width:700px){.camrow{grid-template-columns:minmax(0,1fr) auto}.camrow .camaddr{grid-column:1/-1}}
.sitehead{display:flex;flex-direction:column;gap:2px;margin:2px 0 12px}.sitehead b{font-size:18px;color:#fff}.sitehead span{font-size:13px;color:var(--tx2)}
.sitegrid{display:grid;grid-template-columns:1fr;gap:10px}
#cosb.wide .sitegrid,#cosb.mid .sitegrid{grid-template-columns:repeat(auto-fill,minmax(360px,1fr));align-items:start}
.sitecard{border:1px solid var(--cos-lux-faint);border-left:4px solid var(--unk);border-radius:12px;background:var(--cos-card);padding:12px 14px}
.sitecard.w-down{border-left-color:var(--down)}.sitecard.w-issues{border-left-color:var(--warn)}.sitecard.w-up{border-left-color:var(--up)}
.sitetop{display:flex;align-items:flex-start;gap:10px}.sitettl{flex:1;min-width:0}.sitettl b{display:block;color:#fff;font-size:15px;line-height:1.3;overflow-wrap:anywhere}.sitettl small{display:block;color:var(--tx2);font-size:12px;margin-top:2px}
.sitedot{flex:none;width:10px;height:10px;border-radius:50%;margin-top:5px;background:var(--unk)}.sitedot.bad{background:var(--down)}.sitedot.warn{background:var(--warn)}.sitedot.ok{background:var(--up)}
.sitesince{margin:8px 0 0;font-size:13px;color:#ffb4b4}
.siteus{display:flex;flex-direction:column;gap:4px;margin-top:8px}
.siteu{display:flex;align-items:flex-start;gap:8px;width:100%;text-align:left;padding:7px 8px;border-radius:9px;border:1px solid transparent;background:rgba(255,255,255,.03);color:inherit;font:inherit;cursor:pointer}
.siteu:hover,.siteu:focus-visible{border-color:var(--cos-lux-faint)}.siteu .sun{min-width:0}.siteu .sun b{display:block;font-size:14px;color:#fff}.siteu .sun small{display:block;font-size:12px;color:var(--tx2);overflow-wrap:anywhere}.siteu .sun small.sdone{color:#bfeacb}.siteu .sun small.shist{color:#c9d6ea}.siteu .sun small.shist.rep{color:#ffd28a}
.siterep{flex:none;font-size:11px;font-weight:700;padding:3px 8px;border-radius:999px;background:rgba(237,194,123,.16);color:#ffd28a;border:1px solid rgba(237,194,123,.45)}
.ud-flag{margin:0 0 10px;padding:8px 10px;border-radius:8px;background:rgba(237,194,123,.12);border:1px solid rgba(237,194,123,.4);color:#ffd28a;font-size:13px}
.ud-list{list-style:none;margin:0 0 8px;padding:0;display:grid;gap:6px}.ud-row{display:grid;gap:2px;padding:8px 10px;border-radius:8px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.07)}.ud-row b{font-size:13px;color:#fff}.ud-row span{font-size:13px;color:var(--tx2)}.ud-row small{font-size:12px;color:var(--tx2)}.ud-row.open{border-color:rgba(227,38,45,.5)}.ud-row.open span{color:#ffb4b4}
/* The card's camera lines: the address, its inside address and Copy sit on one spaced line (3 Dec 2026). */
#cosb #panel .cam div span.camaddr,#cosb #panel .cam div span.camlinks{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin-top:8px}
#cosb #panel .cam div span.camaddr small{color:var(--cos-mute);font-size:12.5px}
#cosb #panel .cam div span.camaddr b{display:inline;font-size:15px}
#cosb #panel .cam{align-items:flex-start;padding:12px 0}
/* While a live check runs, Check this unit now stays the COS gold button, a little dimmed. */
#cosb:not(.tv) #panel .tool.t-ck[aria-busy="true"]{background:var(--cos-gold-button);color:var(--cos-gold-button-ink);border:0;opacity:.85}
#cosb:not(.tv) #panel .tool.t-ck[aria-busy="true"] *{color:var(--cos-gold-button-ink)}
/* Phone (James, 3 Dec, fix list item 5): the four equipment counts share one short row, so the down list comes up
   sooner. The four camera tiles stay big. Desk and mid widths are untouched (they carry .wide or .mid). */
#cosb:not(.wide):not(.mid):not(.tv) #kpi{grid-template-columns:repeat(4,minmax(0,1fr))}
#cosb:not(.wide):not(.mid):not(.tv) #kpi .tile{grid-column:span 2}
#cosb:not(.wide):not(.mid):not(.tv) #kpi :is(.field-total,.mini){height:64px;padding:8px 6px 6px 8px;gap:2px;justify-content:flex-start;align-items:flex-start;flex-direction:column}
#cosb:not(.wide):not(.mid):not(.tv) #kpi :is(.field-total strong,.mini b){font-size:21px;padding-right:8px}
#cosb:not(.wide):not(.mid):not(.tv) #kpi :is(.field-total b,.mini .lab){font-size:10.5px;letter-spacing:.02em;line-height:1.1}
#cosb:not(.wide):not(.mid):not(.tv) #kpi .field-total small{display:none}
#cosb:not(.wide):not(.mid):not(.tv) #kpi :is(.field-total,.mini)::after{display:none}
/* Phone top (James, 3 Dec: "the top is spaced too much"): Refresh sits beside the read times instead of on a row of
   its own, every tab fits on one row, and the four camera tiles are a little shorter. */
@media (max-width:619px){
  #cosb:not(.tv){position:relative}
  #cosb:not(.tv) .top{position:absolute;top:0;right:0;z-index:3;background:none;border:0}
  #cosb:not(.tv) .top .wrap{padding-top:8px;padding-bottom:0}
  #cosb:not(.tv) .top .refresh{padding:8px 14px;font-size:14px;border-radius:10px}
  /* Refresh + Firmware box (James, 18 Dec 2026): a tidy equal-width column that blends into the black header. */
  #cosb:not(.tv) .top .topbtns{display:flex;flex-direction:column;align-items:stretch;gap:6px;padding-left:0;border-left:0;margin-left:0}
  #cosb:not(.tv) .top .topbtns .tvgo{display:none}
  #cosb:not(.tv) .top .topbtns .refresh,#cosb:not(.tv) .top .topbtns #fwActivity{width:100%;min-width:96px;box-sizing:border-box;padding:8px 12px;font-size:13px;font-weight:650;border-radius:10px;text-align:center;line-height:1.15}
  #cosb:not(.tv) .top .topbtns #fwActivity{background:#0c0c0e;color:var(--cos-lux,#f4f7fb);border:1px solid var(--cos-lux-soft,#3a3320);box-shadow:none}
  #cosb:not(.tv) .asof .wrap{padding-right:112px;min-height:40px;align-content:center}
  #cosb:not(.tv) .tabs{grid-template-columns:none;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr)}
  #cosb:not(.tv) .tabs{gap:3px}
  #cosb:not(.tv) .tabs .tab{min-height:40px;padding:4px 1px;font-size:12px;overflow-wrap:normal;word-break:normal;hyphens:none}
  #cosb:not(.wide):not(.mid):not(.tv) #kpi .tile{min-height:0;height:72px}
}
/* Changes tab: a change you can tap opens its unit. */
#cosb #viewActivity .controls{margin:6px 0 4px}
#cosb #viewActivity .chips{margin-top:8px}
#cosb #activity li.hist-open{cursor:pointer;border-radius:10px}
#cosb #activity li.hist-open:hover,#cosb #activity li.hist-open:focus-visible{background:var(--cos-card);outline:1px solid var(--cos-lux-faint)}
/* Phone city buttons (fix list): the row scrolls sideways, so its right edge fades to show there is more. */
@media (max-width:619px){
  #cosb:not(.tv) #mapGo{-webkit-mask-image:linear-gradient(90deg,#000 82%,transparent);mask-image:linear-gradient(90deg,#000 82%,transparent);padding-right:64px}
}
/* VCC and Star4Live on the card's top row: the same size as the jump buttons, champagne text because they leave COS. */
#cosb #panel .card-shortcuts a.card-app{display:flex;align-items:center;justify-content:center;min-height:45px;text-decoration:none;font-weight:750;font-size:14.5px;background:var(--s2);border:1px solid var(--line2);border-radius:10px;padding:10px 13px;color:var(--cos-lux)}
#cosb #panel .card-shortcuts a.card-app::after{content:" \\2197";margin-left:6px;font-size:12px}
#cosb #panel .card-shortcuts a.card-app:focus-visible{outline:3px solid var(--cos-lux);outline-offset:2px}
/* ---- Robot intro look (James, 18 Dec 2026): black, brushed steel, white and the COS red glow, as the opening intro.
   Chrome is steel; COS red is only a glow (picked tab, focus, header hairline), never a filled card, so it is not
   read as Down. Small labels in the intro's monospace. Status colours unchanged. ---- */
:host{--cos-red:#e3262d;--cos-red-hot:#ff5a5f;--cos-mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.top{background:#000;border-bottom:1px solid rgba(227,38,45,.35);box-shadow:0 1px 10px -2px rgba(227,38,45,.4)}
.asof{background:#000}
.eyebrow,.box h3,.tsec h3,#cosb:not(.tv) #kpi .fleet-health-label,#cosb:not(.tv) #kpi #shoprow::before,.addr .k{font-family:var(--cos-mono);letter-spacing:.22em}
.count{letter-spacing:.12em}
.eyebrow,#cosb:not(.tv) #kpi .fleet-health-label,#cosb:not(.tv) #kpi #shoprow::before{color:var(--cos-red-hot)}
.tab[aria-selected="true"]{border-color:rgba(227,38,45,.8)!important;box-shadow:0 0 0 1px rgba(227,38,45,.55),0 0 16px -4px rgba(227,38,45,.6),inset 0 1px 0 rgba(255,255,255,.08)!important}
.chip[aria-pressed="true"]{border-color:rgba(227,38,45,.7);box-shadow:0 0 12px -4px rgba(227,38,45,.55)}
.search:focus{border-color:rgba(227,38,45,.7);box-shadow:0 0 0 3px rgba(227,38,45,.16)}
.refresh,.fixbtn,.trbtn.go,.tool.t-tr,#cosb:not(.tv) #panel .tool.t-ck:not(:disabled){border:1px solid rgba(255,255,255,.55);box-shadow:0 0 0 1px rgba(227,38,45,.45),0 6px 18px -6px rgba(227,38,45,.55),inset 0 1px 0 rgba(255,255,255,.6)}
.panel{background:radial-gradient(900px 520px at 70% -10%,#0b1322 0%,transparent 60%),#000}
.phead{background:linear-gradient(180deg,#05080f,#000);border-bottom:1px solid rgba(227,38,45,.3)}
.toast{border-left-color:var(--cos-red)}
`;
