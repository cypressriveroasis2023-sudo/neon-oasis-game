/* The unit card, laid out so nothing has to be hunted for (James, 28 Nov: "I don't want to have to look for things -
   please make it look good and easy to understand"). The answer and what to do sit at the top; every other section
   folds to a single line that already says what is inside, and opens with one tap. */
export const CARD_CSS = `
.work-box{border-left:4px solid #e7b954}
.work-box h3{color:#fbe0a0}
.work-entry{margin:0 0 8px;line-height:1.5;overflow-wrap:anywhere}
.work-description{display:block;color:var(--tx2)}
.work-chip{display:inline-block;padding:3px 8px;border-radius:8px;background:#382e1a;color:#ffe1a0;border:1px solid #8c7038;font-size:12px}
.work-summary{justify-self:start;grid-column:1/-1;max-width:100%;text-align:left;white-space:normal}
.work-form{display:grid;gap:6px}
.work-form input,.work-form select{max-width:100%;width:100%;min-height:44px;color:var(--tx);background:var(--s2);border:1px solid var(--line2);padding:8px;border-radius:8px}
.work-form button{min-height:44px}

.box.diag{border-color:#2a3d5c;background:linear-gradient(180deg,#132036,var(--s1))}
.box.diag h3{color:#9cc4ff}
.box.diag .cause{font-size:20px;margin-bottom:12px}
.todo{background:var(--s2);border:1px solid var(--line2);border-left:4px solid var(--warn);border-radius:12px;padding:10px 12px;margin:0 0 12px}
.todo>b{display:block;font-size:12.5px;font-weight:750;letter-spacing:.08em;text-transform:uppercase;color:var(--warn);margin-bottom:4px}
.todo ol.steps{font-size:15.5px}
.box.diag .chk{margin-bottom:0}
details.fold{padding:0}
details.fold>summary{list-style:none;cursor:pointer;display:flex;align-items:center;gap:10px;padding:14px 15px;min-height:56px}
details.fold>summary::-webkit-details-marker{display:none}
details.fold>summary::after{content:"";flex:none;width:9px;height:9px;margin-left:auto;border-right:2.5px solid var(--tx3);border-bottom:2.5px solid var(--tx3);transform:rotate(45deg);margin-top:-4px;transition:transform .15s}
details.fold[open]>summary::after{transform:rotate(-135deg);margin-top:4px}
details.fold>summary .ft{flex:none;font-weight:750;font-size:16.5px;color:var(--tx)}
details.fold>summary .fl{flex:1;min-width:0;font-size:14px;color:var(--tx2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:right}
details.fold[open]>summary{border-bottom:1px solid var(--line)}
details.fold>*:not(summary){margin-left:15px;margin-right:15px}
details.fold>*:not(summary):first-of-type{margin-top:12px}
details.fold>*:last-child{margin-bottom:14px}
details.fold>summary:focus-visible{outline:3px solid #60a5fa;outline-offset:-3px;border-radius:var(--rad)}

.watchful-glance{grid-column:1/-1;display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 9px;min-width:0;margin-top:3px;padding:6px 8px;border:1px solid var(--line2);border-radius:7px;background:var(--s1);color:var(--tx2);font-size:11px}
.watchful-glance strong,.watchful-box li b{color:#8ce0b4;font-size:11px}
.watchful-glance.failing strong,.watchful-box li.failing b{color:#ffa9b0}
.watchful-glance time,.watchful-box li time{color:var(--tx2);font-size:11px}
.watchful-glance time{margin-left:auto}
.watchful-source{color:#85bcff;font-weight:750;font-size:10px;letter-spacing:.025em}
.watchful-box{border-color:var(--line2);background:var(--s1)}
.watchful-box header,.watchful-video,.watchful-box li{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:5px 10px}
.watchful-box header h3{font-size:17px;margin:2px 0 0}
.watchful-preview{color:#9dc7ff;border:1px solid #579afa57;background:#408ded18;border-radius:99px;font-size:11px;padding:4px 8px}
.watchful-video{margin:10px 0;padding:8px 9px;border:1px solid var(--line2);border-radius:8px;font-size:12px;background:var(--s2)}
.watchful-video span{color:var(--tx2)}
.watchful-box h4{font-size:13px;margin:8px 0 5px}
.watchful-box ul{padding:0;margin:0;list-style:none;border:1px solid var(--line2);border-radius:8px}
.watchful-box li{padding:7px 9px;font-size:12px}
.watchful-box li + li{border-top:1px solid var(--line2)}
.watchful-box li strong,.watchful-box li time{display:block}
.watchful-box li time{margin-top:2px}
.watchful-box p.note{margin:8px 0 0}

/* Evidence colors, not Fleet status. The text remains the source of meaning. */
.watchful-glance{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:5px 8px}
.watchful-glance time{justify-self:end;text-align:right}
.watchful-alert-pill,.watchful-action{display:inline-flex;align-items:center;gap:5px;justify-self:start;width:fit-content;border:1px solid currentColor;border-radius:999px;padding:3px 7px;font-size:11px;font-weight:750;line-height:1.15}
.watchful-alert-pill::before,.watchful-action::before{content:"";width:5px;height:5px;background:currentColor;border-radius:50%;flex:none}
.watchful-glance .watchful-alert-pill{justify-self:end}
.watchful-glance .watchful-alert-pill.recovered,.watchful-box .watchful-alert-pill.recovered{color:#57f2a3;background:#08291e;border-color:#2d7a54}
.watchful-glance .watchful-alert-pill.failing,.watchful-box .watchful-alert-pill.failing{color:#ff7789;background:#341823;border-color:#a34452}
.watchful-glance .watchful-action,.watchful-box .watchful-action{color:#ffe169;background:#2c250e;border-color:#8f762b}
@media(max-width:335px){.watchful-glance{gap:5px 6px}.watchful-glance .watchful-source,.watchful-glance time{font-size:10px}}

.saved-unit-ip{grid-column:1/-1;display:flex;align-items:baseline;gap:7px;color:var(--tx2);font-size:11px;line-height:1.4}
/* Put the saved IP in the desktop list's existing summary row, not between its connection timestamps.
   Maps and phones retain their original grid and full-width IP line. */
.cosb.wide:not(.tv) #boardList #list .row:has(>.saved-unit-ip){
  grid-template-columns:minmax(96px,1.05fr) minmax(0,1.65fr) auto auto;
}
.cosb.wide:not(.tv) #boardList #list .row:has(>.saved-unit-ip)>.side{
  grid-column:4;grid-row:1;
}
.cosb.wide:not(.tv) #boardList #list .row>.saved-unit-ip{
  grid-column:3;grid-row:1;gap:4px;white-space:nowrap
}
.saved-unit-ip code{font:inherit;font-weight:700;font-variant-numeric:tabular-nums;letter-spacing:.02em;color:var(--tx)}
`;
