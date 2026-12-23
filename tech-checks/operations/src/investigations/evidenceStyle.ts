// Match the portrait video export. Scope media and dialog styles to the Fleet shadow root.
export const evidenceStyle = `
.iv-views{display:grid;gap:16px;min-width:0}
.iv-views .iv-media{display:grid;gap:18px;grid-template-columns:minmax(0,1fr);min-width:0}
.iv-media .iv-angle-group{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(100%,350px),1fr));align-items:start}
.iv-media .iv-angle-group>strong{grid-column:1/-1;color:#b9c8d9;font-size:14px}
.iv-media .iv-evidence{margin:0 auto;width:100%;max-width:660px;min-width:0;container-type:inline-size}
.iv-media .iv-evidence figure{padding:0;margin:0;background:#0b111c;overflow:hidden;border-radius:14px;color:#f4f6fa;border:1px solid #334155;text-align:left;line-height:1.32}
.iv-media .iv-evidence img,.iv-media .iv-evidence video{display:block;width:100%;max-height:none;aspect-ratio:16/9;object-fit:contain;background:#000;border:0;border-radius:0}
.iv-views .iv-clip-head{display:grid;grid-template-columns:27% minmax(0,1fr);gap:2%;align-items:center;text-align:right;padding:1.45cqw 3.28cqw 1.45cqw 2.8cqw;border-bottom:1px solid #334155;min-height:12cqw}
.iv-media .iv-clip-head img{height:auto;aspect-ratio:auto;background:none}
.iv-clip-head strong{display:block;font-size:clamp(15px,3.83cqw,26px);line-height:1.18}
.iv-clip-head small{display:block;font-size:clamp(10px,2.27cqw,15px);font-weight:650;line-height:1.28;margin-top:.85cqw;color:#b9c8d9;text-transform:uppercase;letter-spacing:.015em}
.iv-clip-strip{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:4px 8px;padding:2.22cqw 3.28cqw;min-height:7.3cqw;font-size:clamp(12px,2.82cqw,19px)}
.iv-clip-strip>strong{display:inline-flex;align-items:center;gap:1.46cqw;letter-spacing:.012em;text-transform:uppercase;line-height:1.24}
.iv-clip-strip>strong::before{content:"";display:block;flex:none;width:max(4px,1.16cqw);height:.84em;background:#c9d7e6}
.iv-clip-strip.iv-red>strong::before{background:#ff313b}
.iv-clip-strip>span{color:#c4d1e0}
.iv-clip-strip time{font-weight:700;font-variant-numeric:tabular-nums}
.iv-media .iv-evidence figcaption{display:grid;gap:1.6cqw;padding:3cqw 3.28cqw 3.3cqw;font-size:clamp(14px,2.66cqw,18px);color:#c4d1e0;line-height:1.42}
.iv-media .iv-evidence figcaption strong{font-size:clamp(16px,3.44cqw,23px);color:#f4f6fa;line-height:1.28}
.iv-views .iv-media-tools{display:flex;flex-wrap:wrap;gap:7px;margin-top:9px}
.iv-views .iv-media-tools .iv-btn{font-size:14px;min-height:44px;flex:1 1 auto;padding:9px 10px}
.iv-views .iv-media-tools .iv-btn.primary{flex-grow:2}
.iv-views .iv-player{position:relative}
.iv-views .iv-player video{scroll-margin-block:92px calc(var(--cos-board-clear,0px) + 84px)}
.iv-views .iv-press-video{position:absolute;inset:0;background:transparent;border:0;border-radius:0;display:block;width:100%;height:100%;padding:0;cursor:pointer}
.iv-views .iv-press-video:focus-visible{outline:3px solid #a6e9d8;outline-offset:-3px}
.iv-views .iv-pic-open{background:transparent;border:none;border-radius:0;cursor:zoom-in;width:100%;padding:0;display:block}
.iv-views .iv-pic-open:focus-visible{outline:3px solid #a6e9d8;outline-offset:-3px}
.iv-views .iv-source-note{font-size:13px;color:#bac9dc;line-height:1.45;margin-top:7px}
.iv-views .iv-incomplete{color:#ffd797}
.iv-views .iv-originals{min-width:0}
.iv-views .iv-originals>.iv-media{grid-template-columns:repeat(auto-fit,minmax(min(100%,350px),1fr));align-items:start}
.iv-views .iv-enlarged{padding:0;background:#0b111c;border-radius:12px;border:1px solid #43516a;color:#f4f6fa;width:min(98vw,1460px);max-width:98vw;max-height:96vh;max-height:96dvh;margin:auto;overflow:auto}
.iv-views .iv-enlarged::backdrop{background:#000e}
.iv-views .iv-enlarged .iv-row{padding:12px 16px}
.iv-views .iv-enlarged img{display:block;width:100%;height:auto;max-height:none;aspect-ratio:auto;object-fit:contain;touch-action:pan-x pan-y pinch-zoom}
.iv-views .iv-enlarged .iv-zoom{overflow:auto;max-height:74vh;max-height:74dvh}
.iv-views .iv-enlarged .iv-zoom.big img{width:240%;max-width:none}
@container (max-width:480px) {
  .iv-views .iv-media-tools .iv-btn.primary{flex-basis:100%}
}
.iv-sofar .iv-roll .iv-media{grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:14px;align-items:start}
.iv-sofar .iv-roll .iv-evidence{max-width:none}

.iv-timeline-layout{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;align-items:start;min-width:0}
.iv-event-list{display:grid;gap:6px;overflow:auto;overscroll-behavior:contain;padding:3px;min-width:0}
.iv-event-list .iv-event-choice{display:grid;gap:4px;text-align:left;border:1px solid #43516a;background:#0b111c;color:#f4f6fa;padding:10px;border-radius:8px;min-width:0;cursor:pointer;overflow-wrap:anywhere}
.iv-event-choice.selected{border-color:#ff3940;box-shadow:inset 3px 0 #ff3940}
.iv-event-choice small{display:block;color:#b9c8d9;font-size:12px}
.iv-event-choice strong{font-size:14px}
.iv-event-badge{color:#ffd797;font-size:12px;font-weight:700}
.iv-event-badge.playable{color:#a6e9d8}
.iv-archive-filter{display:flex;flex-wrap:wrap;gap:10px;margin:10px 0}
.iv-archive-filter label{display:grid;gap:4px;flex:1 1 150px;min-width:0}
.iv-archive-filter select{width:100%;max-width:100%;min-height:42px;color:#f4f6fa;background:#0b111c;border:1px solid #43516a;border-radius:6px;padding:5px}
.iv-clip-strip .iv-clip-time{display:none}
.iv-event-list .iv-event-choice{scroll-margin-top:12px}
@media(max-width:759px){
  .iv-timeline-layout{gap:8px}
  .iv-timeline-layout .iv-event-list{display:contents}
  .iv-timeline-layout .iv-event-open{margin-bottom:8px}
  .iv-has-both .iv-still-strip,.iv-has-both .iv-pic-open,.iv-has-both .iv-speed{display:none}
  .iv-has-both .iv-clip-strip .iv-clip-time{display:block}
}
@media(min-width:760px){.iv-timeline-layout{grid-template-columns:minmax(210px,1fr) minmax(0,2fr)}.iv-event-list{max-height:680px}}
`;
