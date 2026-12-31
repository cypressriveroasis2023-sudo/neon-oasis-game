export const investigationsCSS=`
#viewInvestigations{overflow-wrap:anywhere}
.iv-main{margin:6px auto 0;max-width:1120px;padding-bottom:calc(var(--cos-board-clear,0px) + 26px);line-height:1.48;color:var(--tx,#f8f7f6);font-size:16px}
.iv-main :where(h2,h3,h4,p,ol,ul){margin:0}
.iv-main :where(h2,h3,h4,label){font-family:var(--display);color:var(--cos-ink,#f8f7f6);text-transform:none;letter-spacing:normal}
.iv-main h2{font-size:clamp(23px,2.6vw,31px);line-height:1.18}
.iv-main :where(h3,label){font-size:20px;font-weight:720;line-height:1.24}
.iv-main label{display:block}
.iv-main>*+*,.iv-card>*+*,.iv-list>*+*{margin-top:12px}
.iv-layout{display:grid;gap:18px;align-items:start;grid-template-columns:minmax(0,1fr)}
.iv-row{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between}
.iv-row>*,.iv-layout>*,.iv-body>*{min-width:0}
.iv-nav{margin-bottom:16px}
.iv-brand{display:flex;align-items:center;gap:12px}
.iv-brand img{width:clamp(90px,17vw,145px);height:auto}
.iv-eyebrow{letter-spacing:.12em;text-transform:uppercase;color:var(--cos-lux-strong,#ecd4a3);font-size:12px;font-weight:750}
.iv-quiet{color:#d1ccc1;font-size:14px}
.iv-card,.iv-case{min-width:0;border:1px solid var(--cos-lux-faint,#413a29);border-radius:var(--cos-radius,14px);background:var(--cos-card,#0c0b0b);box-shadow:var(--cos-card-edge)}
.iv-card{padding:clamp(14px,2.6vw,22px)}
.iv-card.iv-intake,.iv-card.iv-heading{background:linear-gradient(150deg,#13121199,transparent 85%),var(--cos-card,#0c0b0b)}
.iv-main textarea{width:100%;box-sizing:border-box;display:block;resize:vertical;border:1px solid #544c36;border-radius:12px;padding:12px;background:#090808;color:var(--tx);font:16px/1.5 var(--body)}
.iv-main textarea::placeholder{color:#b5ae9e}
.iv-main :is(textarea,button,a,summary):focus-visible{outline:2px solid var(--cos-lux-strong,#ecd4a3);outline-offset:2px}
.iv-btn{display:inline-flex;align-items:center;justify-content:center;text-decoration:none;min-height:44px;font:650 14.5px var(--body);background:#191816;color:var(--cos-ink,#f8f7f6);border-radius:11px;border:1px solid var(--cos-lux-soft,#4f4732);padding:10px 15px;text-align:center;cursor:pointer}
.iv-btn.primary{background:var(--cos-gold-button,#e5c489);color:var(--cos-gold-button-ink,#ffffff);font-size:15px}
.iv-btn.alt{border-color:#a04c54;color:#ffb5bf}
.iv-btn:disabled,.iv-case:disabled{opacity:.56;cursor:default}
.iv-main :is(.iv-btn,.iv-case):not(:disabled):hover{border-color:var(--cos-lux-strong,#ecd4a3);filter:brightness(1.08)}
.iv-links{display:flex;gap:9px;flex-wrap:wrap}
.iv-links .iv-btn{flex:1 1 9rem}
.iv-intake .iv-btn,.iv-review>.iv-btn{width:100%;font-size:16px;min-height:50px}
.iv-review>label{margin-top:20px}
.iv-case{display:grid;gap:7px;width:100%;text-align:left;padding:16px;font:inherit;line-height:1.4;color:inherit;cursor:pointer}
.iv-case strong{font-size:18px;line-height:1.3}
.iv-state{display:inline-flex;align-items:center;gap:7px;width:fit-content;font-size:14px;font-weight:720;color:#d9d5cc}
.iv-state::before{content:"";width:8px;height:8px;flex:none;background:currentColor;border-radius:50%}
.iv-state.ready{color:#69edbb}.iv-state.running,.iv-state.queued{color:#eee7d3}
.iv-state.needs_input,.iv-state.failed{color:#ffca75}
.iv-progress{display:flex;align-items:center;gap:12px;color:#eee7d3;font-size:14px;font-weight:700;font-variant-numeric:tabular-nums}
.iv-progress progress{width:100%;min-width:0;height:9px;flex:1;accent-color:#58dbc0;border:0;border-radius:8px;background:#413b2a;overflow:hidden}
.iv-progress progress::-webkit-progress-bar{background:#413b2a}
.iv-progress progress::-webkit-progress-value{background:#58dbc0}
.iv-body{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;max-width:920px;margin-inline:auto}
.iv-anchor{scroll-margin-top:40px}
.iv-body .iv-card>p,.iv-note,.iv-finding p,.iv-body .iv-card>details>p{white-space:pre-wrap}
.iv-body summary{cursor:pointer;min-height:44px;padding:10px 0;font-size:16px;font-weight:700;color:var(--cos-lux-strong,#ecd4a3)}
.iv-body summary::marker{font-size:.88em}
.iv-fold{border-top:1px solid #413a29;padding-top:4px}
.iv-body .iv-fold+.iv-fold{margin-top:4px}
.iv-body .iv-fold[open]{padding-bottom:12px}
.iv-note{font-size:15px;color:#d8d5cc}
.iv-history{width:100%;justify-content:space-between;gap:10px;flex-wrap:wrap}
.iv-history time{color:#d8d5cc;font-size:14px}
.iv-body ul{padding-left:1.3em}
.iv-body ul li{margin-top:8px}
.iv-body .iv-limit summary{color:#ffca75}
.iv-body .iv-limit ul{font-size:14px;color:#d8d5cc}
.iv-lead{font-weight:550;line-height:1.5;font-size:17px}
.iv-sections{display:grid;gap:10px}
.iv-finding{padding:10px 13px;border-left:3px solid currentColor;background:#0c0b0b;border-radius:3px 10px 10px 3px;overflow-wrap:anywhere}
.iv-finding.fact{color:#69edbb}.iv-finding.lead{color:#ffca75}.iv-finding.open{color:#eee7d3}
.iv-finding h4{font:720 15px/1.45 var(--body);color:inherit}
.iv-finding p{font-size:15px;color:#f1f0ed;margin-top:4px}
.iv-warning,.iv-notice{background:#302513;color:#ffe2ad;padding:12px 14px;border-radius:12px;border-left:3px solid #e6b557}
.iv-notice{color:#a9f7dd;background:#0c2e29;border-color:#58dbc0}
.iv-warning:empty{display:none}
.iv-line{padding:0 0 0 15px;list-style:none;border-left:1px solid #4e4732}
.iv-line li{position:relative;line-height:1.5;margin-bottom:14px}
.iv-line li::before{content:"";position:absolute;left:-20px;top:6px;background:var(--cos-lux-strong,#ecd4a3);border-radius:50%;width:9px;height:9px}
.iv-line time{font-size:14px;color:#cbc5b9}
.iv-line a{color:var(--cos-lux-strong,#ecd4a3);display:inline-block;padding:10px 0}
.iv-input{width:100%;box-sizing:border-box;min-height:46px;border:1px solid #544c36;border-radius:12px;padding:10px 12px;background:#090808;color:var(--tx);font:16px/1.4 var(--body);color-scheme:dark}
.iv-input::placeholder{color:#b5ae9e}
.iv-main .iv-input:focus-visible{outline:2px solid var(--cos-lux-strong,#ecd4a3);outline-offset:2px}
.iv-intake>.iv-input,.iv-intake>textarea,.iv-intake>label{margin-top:6px}
.iv-intake label{font-size:15px;font-weight:700}
.iv-fields{display:grid;gap:10px;grid-template-columns:repeat(2,minmax(0,1fr))}
.iv-fields label{display:grid;gap:6px;font-size:14px;font-weight:650;color:#d8d5cc}
.iv-fields label .iv-input{font-weight:400}
.iv-quicks,.iv-chips{display:flex;flex-wrap:wrap;gap:8px}
.iv-quicks .iv-btn{min-height:40px;flex:1 1 7rem}
.iv-link{align-self:flex-start;background:none;border:0;padding:8px 0;min-height:44px;color:var(--cos-lux-strong,#ecd4a3);font:650 14.5px var(--body);text-decoration:underline;cursor:pointer}
.iv-link:disabled{opacity:.56;cursor:default}
.iv-picks{display:grid;gap:6px;margin:-2px 0 4px}
.iv-pick{display:grid;gap:2px;text-align:left;min-height:48px;padding:9px 12px;border-radius:12px;border:1px solid rgba(236,212,163,.28);background:rgba(255,255,255,.04);color:inherit;font:inherit;cursor:pointer}
.iv-pick:hover,.iv-pick:focus-visible{border-color:var(--cos-lux-strong,#ecd4a3);background:rgba(236,212,163,.09)}
.iv-pick b{font:700 15px var(--body);overflow-wrap:anywhere}
.iv-pick span{font-size:13px;opacity:.75;overflow-wrap:anywhere}
.iv-pick:disabled{opacity:.56;cursor:default}
.iv-picked{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:-2px 0 4px;color:#58dbc0;font-weight:650}
.iv-picked .iv-link{padding:4px 0;min-height:36px}
select.iv-input{appearance:auto}
.iv-chip{display:inline-flex;align-items:center;gap:7px;min-height:40px;padding:6px 13px;border:1px solid #544c36;border-radius:999px;background:#0e0d0c;color:#e7e5df;font:650 14px var(--body);cursor:pointer}
.iv-chip b{font-variant-numeric:tabular-nums;color:#b5ae9e;font-weight:700}
.iv-chip.on{background:var(--cos-gold-button,#e5c489);border-color:transparent;color:var(--cos-gold-button-ink,#ffffff)}
.iv-chip.on b{color:inherit}
.iv-glance{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:14px 0 0;padding:0}
.iv-glance div{background:#0c0b0b;border:1px solid #413a29;border-radius:11px;padding:9px 6px;text-align:center}
.iv-glance dt{font:760 22px/1.1 var(--display);color:var(--cos-ink,#f8f7f6);font-variant-numeric:tabular-nums}
.iv-glance dd{margin:3px 0 0;font-size:12px;line-height:1.25;color:#d1ccc1}
.iv-gaps{display:grid;gap:4px;margin-top:6px}
.iv-gap{border-top:1px solid #363122}
.iv-gap>summary{font-size:15px;color:#ffca75}
.iv-gap ul{font-size:14px;color:#d8d5cc;margin-bottom:8px}
@media(min-width:900px){.iv-layout{grid-template-columns:minmax(0,1.05fr) minmax(0,1fr)}}
.iv-save{display:contents}
.iv-files{flex-wrap:wrap}
.iv-roll{padding:0}
.iv-roll>summary{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline;padding:14px 16px;cursor:pointer;min-height:44px}
.iv-roll>.iv-media,.iv-roll>.iv-btn{margin:0 12px 14px}
.iv-sofar>p{margin:0}
@media(max-width:380px){.iv-glance{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:520px){.iv-actions .iv-btn{width:100%}.iv-main .iv-btn{padding:10px 12px}.iv-main .iv-card{padding:13px}.iv-case{padding:12px}.iv-main .iv-nav{gap:7px}.iv-main .iv-nav .iv-btn{font-size:14px;padding-inline:10px}.iv-body{gap:12px}.iv-links .iv-btn{flex-basis:7.4rem}}

.iv-compiled{display:grid;gap:12px;min-width:0}
.iv-compiled video{width:100%;max-height:65vh;aspect-ratio:16/9;object-fit:contain;background:#000;border:1px solid #524a35;border-radius:8px}
.iv-compiled .iv-btn{justify-self:start}
/* 24 Dec 2026: the Investigate area in the COS look. A case's status is its edge colour. No robot lettering (James, 24 Dec). */
.iv-eyebrow{font-size:11px;letter-spacing:.2em;color:#eee7d3}
.iv-state{text-transform:uppercase;letter-spacing:.1em;font-size:11.5px;padding:4px 9px 4px 8px;border-radius:999px;border:1px solid currentColor;background:color-mix(in srgb,currentColor 12%,transparent)}
.iv-state.running::before{animation:iv-pulse 1.6s ease-in-out infinite}
@keyframes iv-pulse{50%{opacity:.25}}
.iv-case{position:relative;padding:15px 16px 15px 20px;overflow:hidden;--edge:#6a6044;transition:transform .12s ease,border-color .12s ease}
.iv-case::before{content:"";position:absolute;inset:0 auto 0 0;width:5px;background:var(--edge);box-shadow:0 0 18px 1px var(--edge)}
.iv-case.needs_input,.iv-case.failed{--edge:#ffca75}.iv-case.ready{--edge:#69edbb}.iv-case.running,.iv-case.queued{--edge:#eee7d3}
.iv-case.approved,.iv-case.cancelled{background:#0e0d0c}
.iv-case.approved strong,.iv-case.cancelled strong{color:#d8d5cc}
.iv-case:not(:disabled):active{transform:scale(.992)}
.iv-case>.iv-eyebrow{position:absolute;top:12px;right:14px;font-size:10px;letter-spacing:.14em;color:#a79f8b}
.iv-case>strong{padding-right:0;margin-top:14px}
.iv-case .iv-progress progress{height:6px}
.iv-chips{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.iv-chip{flex-direction:column-reverse;justify-content:center;gap:2px;min-height:62px;padding:8px 4px;border-radius:14px;border-color:#4b4430;background:linear-gradient(180deg,#191816,#121110);text-transform:uppercase;letter-spacing:.08em;font-size:10.5px;line-height:1.2;text-align:center}
.iv-chip b{font:760 22px/1 var(--display);letter-spacing:0;color:#f8f7f6}
.iv-chip.on{box-shadow:0 0 0 1px #f2d68066,0 8px 22px -10px #d4af37}
.iv-chip:nth-child(2):not(.on) b{color:#ffca75}.iv-chip:nth-child(3):not(.on) b{color:#eee7d3}
.iv-new{width:100%;min-height:54px;font-size:16px}
.iv-close{display:none;min-height:36px;padding:4px 0}
@media(max-width:899px){.iv-layout>.iv-cases{order:1}.iv-layout>.iv-new{order:0}.iv-layout>.iv-intake{order:2}.iv-intake.closed{display:none}.iv-layout>.iv-intake:not(.closed){order:0}.iv-close{display:inline-block}}
@media(min-width:900px){.iv-new{display:none}}
.iv-cases{scroll-margin-top:12px}
.iv-steps{list-style:none;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));padding:0;margin:16px 0 4px}
.iv-main .iv-steps{margin-top:16px}
.iv-steps li{position:relative;display:grid;justify-items:center;gap:6px;text-align:center;color:#a79f8b}
.iv-steps li+li::before{content:"";position:absolute;top:13px;right:calc(50% + 17px);left:calc(-50% + 17px);height:2px;background:#3d3727}
.iv-steps li.done+li::before{background:#69edbb}
.iv-steps i{display:grid;place-items:center;width:28px;height:28px;border-radius:50%;border:2px solid #4d4631;background:#0e0d0c;font-weight:760;font-size:13px;line-height:1;font-style:normal}
.iv-steps span{font-size:10.5px;letter-spacing:.1em;text-transform:uppercase;line-height:1.25}
.iv-steps .done{color:#69edbb}.iv-steps .done i{border-color:#69edbb;background:#0c2e29}
.iv-steps .now{color:#f8f7f6}.iv-steps .now i{border-color:#f2d680;background:#d4af37;color:#0a0a0a;box-shadow:0 0 0 4px #d4af3733,0 0 18px #d4af37}
.iv-steps .stopped{color:#ffca75}.iv-steps .stopped i{border-color:#ffca75;background:#302513;box-shadow:0 0 0 4px #ffca7526,0 0 18px #ffca7566}
.iv-period{font-size:13px}
.iv-glance div.zero{opacity:.45}
.iv-glance dd{font-size:10px;letter-spacing:.08em;text-transform:uppercase}
.iv-glance div{background:linear-gradient(180deg,#191816,#121110);border-color:#4b4430;border-radius:14px}
.iv-answer{border-color:#8a6a2c;box-shadow:inset 4px 0 #ffca75,0 0 26px -12px #ffca75}
.iv-answer h3{color:#ffca75}
.iv-ask{font-size:18px;font-weight:600;line-height:1.45}
.iv-answer>label{margin-top:14px;font-size:15px}
.iv-links .iv-btn{font-size:13.5px;line-height:1.25}
.iv-intake>.iv-row>.iv-btn{width:auto;min-height:36px;font-size:12.5px;padding:6px 11px;background:transparent}
.iv-fields label:first-child:nth-last-child(3){grid-column:1/-1}
@media(min-width:900px){.iv-fields:has(>label:first-child:nth-last-child(3)){grid-template-columns:1.3fr 1fr 1fr}.iv-fields label:first-child:nth-last-child(3){grid-column:auto}}
.iv-progress progress::-webkit-progress-value{background:linear-gradient(90deg,#d4af37,#58dbc0)}
@media(prefers-reduced-motion:reduce){.iv-state.running::before{animation:none}.iv-case{transition:none}}
.iv-clear{display:grid;gap:8px}.iv-clear h3{margin:0}.iv-clear.archived{border-color:#f2d68055}
.iv-review .iv-cancel{justify-self:start}
.iv-archive summary{cursor:pointer;font-weight:700;padding:8px 0}
.iv-arch-row{display:grid;grid-template-columns:1fr auto;gap:8px;align-items:center;margin-top:8px}
.iv-arch-row .iv-case{opacity:.85}
@media(max-width:520px){.iv-arch-row{grid-template-columns:1fr}.iv-arch-row>.iv-btn{justify-self:start}}
/* 31 Dec 2026 (James, 11:01 AM CT: "Needs to be more of an AMAZING COS look ... It's narrow and the logo is off").
   The whole board width; the COS wordmark with no box behind it; the form stays beside the cases on a desk. */
.iv-main{max-width:none;margin:4px 0 0}
.iv-hero{position:relative;display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:clamp(14px,2.4vw,30px);
  padding:clamp(16px,2.4vw,26px) clamp(16px,2.6vw,30px);border-radius:18px;overflow:hidden;margin-bottom:18px;
  border:1px solid #4b4430;background:radial-gradient(120% 160% at 0% 0%,#7f6318 0%,#191816 42%,#0c0c0b 100%);
  box-shadow:0 20px 44px -28px #d4af37,inset 0 1px 0 #f2d68033}
.iv-hero::after{content:"";position:absolute;left:0;right:0;bottom:0;height:2px;background:linear-gradient(90deg,transparent,#e3262d 18%,#e3262d 50%,transparent 85%);opacity:.85}
.iv-hero-mark{width:clamp(150px,19vw,250px);height:auto;filter:drop-shadow(0 6px 18px #000a) drop-shadow(0 0 22px #e3262d33)}
.iv-hero-text{display:grid;gap:4px;min-width:0}
.iv-hero-text h2{font-size:clamp(25px,3vw,38px);line-height:1.08;letter-spacing:-.01em}
.iv-hero-line{color:#e0ddd5;font-size:15px;max-width:52ch}
.iv-hero-side{display:grid;gap:10px;justify-items:end}
.iv-hero-stats{display:flex;gap:8px}
.iv-hero-stat{display:grid;justify-items:center;min-width:76px;padding:8px 10px;border-radius:14px;border:1px solid #4b4430;background:#121110cc;
  font-size:10.5px;letter-spacing:.1em;text-transform:uppercase;color:#eee7d3}
.iv-hero-stat b{font:760 24px/1.05 var(--display);letter-spacing:0;color:#f8f7f6}
.iv-hero-stat.working b{color:#eee7d3}.iv-hero-stat.done b{color:#69edbb}
.iv-hero-stat.needs.on{border-color:#ffca75;box-shadow:0 0 18px -6px #ffca75}.iv-hero-stat.needs.on b{color:#ffca75}
.iv-hero-side .iv-btn{min-height:38px;font-size:13.5px}
@media(min-width:900px){
  .iv-layout{grid-template-columns:minmax(380px,460px) minmax(0,1fr);gap:22px}
  .iv-layout>.iv-intake{position:sticky;top:12px}
  .iv-cases>h3{font-size:22px}
}
@media(min-width:1180px){
  .iv-cases{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;align-content:start}
  .iv-cases>*{grid-column:1/-1;margin-top:0!important}
  .iv-cases>.iv-case{grid-column:auto}
}
.iv-body{max-width:1100px}
.iv-fields .iv-input{min-width:0;padding-inline:10px}
.iv-fields label{min-width:0}
.iv-fields input[type=time]::-webkit-calendar-picker-indicator,.iv-fields input[type=date]::-webkit-calendar-picker-indicator{margin-left:2px}
@media(max-width:899px){
  .iv-hero{grid-template-columns:minmax(0,1fr);justify-items:start;gap:12px}
  .iv-hero-mark{width:min(220px,62vw)}
  .iv-hero-side{justify-items:stretch;width:100%}
  .iv-hero-stats .iv-hero-stat{flex:1}
}
`;
