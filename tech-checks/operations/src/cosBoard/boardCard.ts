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
`;
