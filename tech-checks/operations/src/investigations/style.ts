export const investigationsCSS=`
#viewInvestigations{overflow-wrap:anywhere}
.iv-main{margin:4px auto 0;max-width:1080px;padding-bottom:calc(var(--cos-board-clear,0px) + 24px);line-height:1.46;color:var(--tx);font-size:15px}
.iv-main :where(h2,h3,p,ol,ul){margin:0}
.iv-main h2,.iv-main h3,.iv-main label{font-family:var(--display);color:var(--cos-ink)}
.iv-main h2{font-size:clamp(23px,2.6vw,32px);line-height:1.18}
.iv-main h3,.iv-main label{font-size:19px;font-weight:720;line-height:1.24}
.iv-main>*+*,.iv-card>*+*,.iv-list>*+*{margin-top:12px}
.iv-layout{display:grid;gap:16px;align-items:start;grid-template-columns:minmax(0,1fr)}
.iv-row{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between}
.iv-row>*{min-width:0}
.iv-eyebrow{letter-spacing:.14em;text-transform:uppercase;color:#7fdfcc;font-size:11px;font-weight:750}
.iv-quiet{color:#b5bfcf;font-size:14px}
.iv-card,.iv-case{min-width:0;border:1px solid var(--cos-lux-faint);border-radius:var(--cos-radius);background:var(--cos-card);box-shadow:var(--cos-card-edge)}
.iv-card{padding:clamp(14px,2.6vw,22px)}
.iv-card.iv-intake{background:radial-gradient(105% 100% at 100% -24%,#14443f 0%,transparent 78%),var(--cos-card);border-color:#36524f}
.iv-main textarea{width:100%;display:block;resize:vertical;border:1px solid #46546a;border-radius:12px;padding:12px;background:#080d14;color:var(--tx);font:16px/1.5 var(--body)}
.iv-main textarea::placeholder{color:#97a6bc}
.iv-main textarea:focus{outline:2px solid #7fdfcc;outline-offset:1px}
.iv-btn,.iv-media a{display:inline-flex;justify-content:center;align-items:center;text-decoration:none;min-height:44px;font:650 14.5px var(--body);background:#161b24;color:var(--cos-ink);border-radius:11px;border:1px solid var(--cos-lux-soft);padding:10px 15px}
.iv-btn.primary{background:var(--cos-gold-button);color:var(--cos-gold-button-ink);font-size:15px}
.iv-btn.alt{border-color:#a04c54;color:#ffb5bf}
.iv-btn:disabled,.iv-case:disabled{opacity:.56;cursor:default}
.iv-main button:not(:disabled):hover,.iv-media a:hover{border-color:#7fdfcc;filter:brightness(1.08)}
.iv-intake .iv-btn{width:100%;font-size:16px;min-height:50px}
.iv-case{display:grid;gap:7px;width:100%;text-align:left;padding:14px}
.iv-case strong{font-size:17px;line-height:1.3}
.iv-state{display:inline-flex;gap:7px;align-items:center;width:fit-content;font-size:13px;font-weight:750;color:#c5cfe0}
.iv-state::before{content:"";width:8px;height:8px;flex:none;background:currentColor;border-radius:50%}
.iv-state.ready{color:#69edbb}.iv-state.running,.iv-state.queued{color:#90c8ff}
.iv-state.needs_input,.iv-state.failed{color:#ffca75}
.iv-progress{display:flex;align-items:center;gap:12px;color:#bce0ff;font-size:14px;font-weight:700;font-variant-numeric:tabular-nums}
.iv-progress progress{width:100%;min-width:0;height:9px;flex:1;accent-color:#58dbc0;border:0;border-radius:8px;background:#324057;overflow:hidden}
.iv-progress progress::-webkit-progress-bar{background:#324057}
.iv-progress progress::-webkit-progress-value{background:#58dbc0}
.iv-body{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;max-width:880px;margin-inline:auto}
.iv-body .iv-card>p,.iv-note{white-space:pre-wrap}
.iv-body summary{cursor:pointer;min-height:44px;padding:10px 0;font-size:16px;font-weight:700;color:var(--cos-lux-strong)}
.iv-body ul{padding-left:1.3em}
.iv-warning,.iv-notice{background:#302513;color:#ffe2ad;padding:12px 14px;border-radius:12px;border-left:3px solid #e6b557}
.iv-notice{color:#a9f7dd;background:#0c2e29;border-color:#58dbc0}
.iv-warning:empty{display:none}
.iv-media{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr));gap:12px}
.iv-media figure{margin:0;padding:10px;background:#080d14;border-radius:12px}
.iv-media video,.iv-media img{width:100%;max-height:340px;display:block;object-fit:contain;aspect-ratio:16/9;background:#000;border-radius:9px}
.iv-media figcaption{display:grid;gap:6px;font-size:14px}
.iv-media a{font-size:14px;flex:1}
.iv-line{padding:0 0 0 15px;list-style:none;border-left:1px solid #435761}
.iv-line li{position:relative;line-height:1.5;margin-bottom:14px}
.iv-line li::before{content:"";position:absolute;left:-20px;top:6px;background:#7fdfcc;border-radius:50%;width:9px;height:9px}
.iv-line time{font-size:13px;color:#b5bfcf}
.iv-line a{color:var(--cos-lux-strong)}
.iv-main .iv-paper h3{color:#1a202c}
@media(min-width:900px){.iv-layout{grid-template-columns:minmax(0,1.05fr) minmax(0,1fr)}}
@media(max-width:520px){.iv-actions .iv-btn{width:100%}.iv-main .iv-btn{padding:10px 12px}.iv-main .iv-card{padding:13px}.iv-case{padding:12px}}
`;
