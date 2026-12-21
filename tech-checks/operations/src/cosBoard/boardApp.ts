Warning: truncated output (original token count: 137500)
Total output lines: 6358

// @ts-nocheck
/* The COS Board screen, running inside the Fleet page.
 *
 * This is the board's own drawing code, so the tiles, unit list and unit page are the same screen James uses,
 * not a second design. What changed for the app:
 *  - it draws inside a shadow root, so its styles and the app's styles cannot touch each other;
 *  - it is handed the app's camera feed and mHelp list (see boardData.ts) and never reads anything itself;
 *  - shop or field, and up or down, are the app's shared count's own calls, not a second set of rules;
 *  - a hand fix is handed to Fleet, which saves it through the same route as Camera status. The board itself
 *    still sends nothing. The work log and the board's own tech check form need a place to save and are off.
 */
import {mountAlerts} from '../alerts/panel.js';
import {summarizeValarm} from '../valarmPreview';
import {BOLD_CSS, boldPaint, boldIcon, boldHeads} from './boardBold';
import mapData from './boardMap.json';
import {makeScheduleView, SCHEDULE_CSS} from './boardSchedules';
import {scheduleDuration} from './scheduleTimes';
import {makeUnitPictures} from './boardPictures';
import {managerStockPhone} from './managerStockPhone';
import {MANAGER_PHONE_MEDIA} from '../managerBridge';
import {BOARD_CSS} from './boardStyle';
import {CARD_CSS} from './boardCard';
import {COS_BOARD_THEME_CSS} from '../cosTheme';
import {chicagoDay} from '../dailyBoardData';
import {CAMERA_CARD_PARITY_CSS, FLEET_FOCUS_CSS} from './boardFleetFocus';
import {indexRouters, routerCurrent, signalWord, milesBetween, unitKeyOf, trendWords, powerHint} from '../routerDetails';
import {diagnoseRouter, otherProvider, requestRouterCheck} from '../routerCheck';
import {batteryHealthText, powerFoldLine} from './boardPower';
import {SPEAKER_FRESH_MS, SPEAKER_PORT} from '../heliosSpeakers';
import {lastSeenDetail, lastSeenLine, offCameraSince, offlineReadingLine} from './boardData';
import {fixItems, stillThere, punchTasks, punchAction, splitSite} from './boardFix';
import {trackerLinks, trackerOutcome, trackerNeedSteps, reconProblems} from './boardTrackers';
import {downView, tabLabel, decisions, headline, alignWithBoard, restartFor, staleWords} from './boardDown';
import {downPlan, planLine} from './boardPlan';
import {CAMSET_CSS, makeCamSet} from './boardCamSet';
import {MATCH_CSS, makeMatch} from './boardMatch';
import {footageAddress, footageCustomer, footageSource, footageSuggestions, footageUnitKey, footageUnitMatches} from '../footageSearch';
import {makeDesk} from './boardDesk';
import {FW_CSS, makeFirmware} from './boardFirmware';
import {CAMERA_EVIDENCE_CSS, RECHECK_CSS, camState, portKey, recheckLine} from './boardRecheck';
import {mergePulses,pulseUnit} from '../cameraPulse';
/* Last two-vote Up time per camera, for the short-gap hold in pulseUnit (kept while this board is open). */
const PULSE_LAST_UP=new Map<number,number>();
import {cameraEvidence,checkedUnit,matchingCheck,portIndex,withPortIds} from './cameraEvidence';
import {RESET_CSS, RESET_GAP_MS, resetGap, resetId, resetKind, resetQuestion} from './boardRestart';
import {sdLatestDay, sdLinkTarget} from '../sdCards';
import {SD_GROUPS, SD_GROUP_KEY, SD_JOBS, SD_RANK, SD_WORDS, buildSdPdf, sdDayHours, sdWarnings, sdGbText, sdGroupCameras, sdGroupInfo, sdGroupOf, sdHeadline, sdHoursText, sdReportFileName, sdRows, sdTally, sdUnits, shortCam} from '../sdReport';

/* The router box on a unit card: the open-router button, signal bars and the warnings. */
const ROUTER_CSS = `
.rtr .rtop{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px}
.rtr .rbtn{display:flex;flex-direction:column;gap:2px;padding:12px 14px;margin:0 0 12px;border-radius:10px;background:#0e7a3c;color:#fff;text-decoration:none;border:1px solid #13a352}
.rtr .rbtn b{font-size:16px}.rtr .rbtn span{font-size:12px;opacity:.85}
.rtr .rbtn:hover,.rtr .rbtn:focus-visible{background:#11904a;outline:2px solid #fff;outline-offset:2px}
.rtr .rbtn.off{background:#2a2d33;border-color:#555;color:#ddd}.rtr .rbtn.off:hover,.rtr .rbtn.off:focus-visible{background:#33373e}
.rtr .bars{display:inline-flex;align-items:flex-end;gap:2px;height:14px;vertical-align:middle}
.rtr .bars i{display:block;width:4px;background:rgba(255,255,255,.18);border-radius:1px}
.rtr .bars i:nth-child(1){height:20%}.rtr .bars i:nth-child(2){height:40%}.rtr .bars i:nth-child(3){height:60%}.rtr .bars i:nth-child(4){height:80%}.rtr .bars i:nth-child(5){height:100%}
.rtr .bars.good i.on{background:#2ecc71}.rtr .bars.fair i.on{background:#f1c40f}.rtr .bars.poor i.on{background:#e74c3c}.rtr .bars i.on{background:#9aa}
.rtr .note.warn{color:#ffcf66;border-left:3px solid #ffcf66;padding-left:8px}
.rtr .rrst{margin:0 0 12px}.rtr .rrst .note{margin:0 0 8px}
/* Inside the card's Router section these three sat edge to edge: their own margins beat the section's 15px inset. */
.rtr.fold>.rbtn,.rtr.fold>.rrst{margin:0 15px 12px}.rtr.fold>.trend{margin:10px 15px 4px}
.rtr .rrbtn{display:flex;flex-direction:column;gap:2px;width:100%;text-align:left;padding:12px 14px;border-radius:10px;background:#2a2d33;color:#fff;border:1px solid #6b7280;min-height:48px;font:inherit;cursor:pointer}
.rtr .rrbtn b{font-size:16px}.rtr .rrbtn span{font-size:12px;opacity:.85}
.rtr .rrbtn:hover,.rtr .rrbtn:focus-visible{background:#33373e;outline:2px solid #fff;outline-offset:2px}
.rtr .rrgo{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:0 0 8px}
.rtr .rrgo .rrbtn{align-items:center;justify-content:center;text-align:center;font-weight:700;font-size:15.5px}
.rtr .rrbtn.go{background:#b45309;border-color:#f59e0b}.rtr .rrbtn.go:hover,.rtr .rrbtn.go:focus-visible{background:#c2610c}
.rtr .note.rrok{color:#7ee2a8;border-left:3px solid #7ee2a8;padding-left:8px}
.rtr .rcheck{display:grid;gap:9px;min-width:0;margin-bottom:12px;overflow-wrap:anywhere}
.diag #diagRouterFix{display:block;width:100%;margin-top:8px;padding:8px 12px}
.rtr .rcheck button.rcgo,.diag #diagRouterFix{min-height:48px;border:0;border-radius:12px;background:var(--cos-gold-button);color:var(--cos-gold-button-ink);font:inherit;font-weight:800;cursor:pointer}
.rtr .rcheck button.rcgo:focus-visible,.diag #diagRouterFix:focus-visible{outline:2px solid white;outline-offset:2px}
.rtr .rcheck button.rcgo:disabled{opacity:.7;cursor:progress}
.rtr .rcheck .rcout{display:grid;gap:6px;padding:12px;border-radius:12px;background:rgba(255,255,255,.055);font-size:15px;line-height:1.45}
.rtr .rcheck .rcout b{color:var(--cos-lux-strong)}
.rtr .rcheck .rcout .note{margin:0}
.rtr .trend{margin:10px 0 4px;padding:10px;border-radius:10px;background:rgba(255,255,255,.04)}
.rtr .trend .tt{margin:0 0 6px}
.rtr .trend .spark{display:block;width:100%;height:64px}
.rtr .trend .spark .ln{fill:none;stroke:#7fb3ff;stroke-width:2;stroke-linejoin:round;stroke-linecap:round;vector-effect:non-scaling-stroke}
.rtr .trend.worse .spark .ln{stroke:#ffcf66}
.rtr .trend .spark .ref{stroke-width:1;stroke-dasharray:3 3;vector-effect:non-scaling-stroke}
.rtr .trend .spark .ref.g{stroke:#2ecc71;opacity:.6}.rtr .trend .spark .ref.f{stroke:#e74c3c;opacity:.6}
.rtr .trend .axis{display:flex;justify-content:space-between;gap:6px;margin:2px 0 6px;font-size:11px;opacity:.7}
.rtr dd a{color:inherit}
`;

/* Camera Desk (James, 11 Dec 2026): find and pull recorded video from an Alibi camera on the unit card. */
const DESK_CSS = `
.desk .dk-cams{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px}
.desk .dk-cam{padding:8px 12px;border-radius:999px;border:1px solid var(--cos-lux-soft,#555);background:transparent;color:inherit;font:inherit;cursor:pointer}
.desk .dk-cam[aria-pressed="true"]{background:var(--cos-lux-faint,rgba(216,191,138,.14));border-color:var(--cos-lux,#d8bf8a);color:var(--cos-lux-strong,#e6d8b8);font-weight:600}
.desk .dk-row{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;margin:6px 0 10px}
.desk .dk-row label{display:flex;flex-direction:column;gap:3px;font-size:12px;opacity:.85}
.desk .dk-row input,.desk .dk-row select{font:inherit;font-size:15px;padding:8px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.18);background:#0b0d12;color:inherit;color-scheme:dark}
.desk .dk-go{text-decoration:none;display:inline-block;padding:10px 16px;border-radius:10px;border:0;background:var(--cos-gold-button,#d8bf8a);color:var(--cos-gold-button-ink,#1b1408);font:inherit;font-weight:700;cursor:pointer}
.desk .dk-go.alt{background:transparent;color:inherit;border:1px solid rgba(255,255,255,.22);font-weight:600}
.desk .dk-go:disabled{opacity:.5;cursor:default}
.desk .dk-bar{position:relative;height:26px;border-radius:6px;background:rgba(255,255,255,.05);overflow:hidden;margin:4px 0 2px;cursor:pointer}
.desk .dk-bar i{position:absolute;top:0;bottom:0;background:rgba(127,179,255,.45)}
.desk .dk-bar i.m{background:#ffcf66;top:4px;bottom:4px}
.desk .dk-axis{display:flex;justify-content:space-between;font-size:11px;opacity:.7;margin-bottom:8px}
.desk .dk-ev{list-style:none;margin:0 0 10px;padding:0;max-height:220px;overflow:auto}
.desk .dk-ev li{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--cos-hair,rgba(255,255,255,.07))}
.desk .dk-ev button{padding:6px 10px;border-radius:8px;border:1px solid var(--cos-lux-soft,#555);background:transparent;color:inherit;font:inherit;font-size:13px;cursor:pointer}
.desk video{display:block;width:100%;max-height:60vh;border-radius:10px;background:#000;margin:6px 0}
.desk .dk-msg{margin:6px 0;padding:8px 10px;border-radius:8px;background:rgba(255,255,255,.05)}
.desk .dk-msg.err{border-left:3px solid #e74c3c}.desk .dk-msg.run{border-left:3px solid var(--cos-lux,#d8bf8a)}
.desk .dk-links{display:flex;flex-wrap:wrap;gap:8px;margin:4px 0 10px}
.desk .dk-info{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin:6px 0 10px;font-size:14px}
.desk .dk-info dt{opacity:.7}.desk .dk-info dd{margin:0}
.desk h4{margin:14px 0 6px;font-size:14px;color:var(--cos-lux-strong,#e6d8b8)}
`;
/* Video wall (James, 11 Dec 2026): pictures big and edge to edge; the state reads in colour on every tile. */
const WALL_CSS = `
#tvGrid[hidden],#tvWall[hidden]{display:none!important}
#tvWall{display:flex;flex-direction:column;gap:clamp(8px,1.4vh,18px);min-height:0}
.tvwhead{font-size:clamp(16px,2.6vh,34px);color:#e6d8b8}.tvwhead b{color:#fff}.tvwhead .tvstep{margin-left:14px;opacity:.7}
.tvwgrid{flex:1;min-height:0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));grid-template-rows:repeat(3,minmax(0,1fr));gap:clamp(8px,1.3vw,20px)}
.tvwtile{min-height:0;border-radius:14px;overflow:hidden;background:#10131a;display:flex;flex-direction:column;outline:3px solid transparent;outline-offset:-3px}
.tvwtile.w-down{outline-color:#e5484d}.tvwtile.w-unknown{outline-color:#5b6474}
.tvwtile .wpic{flex:1;min-height:0;aspect-ratio:auto}
.tvwtile .wcap{padding:6px 12px 8px}.tvwtile .wcap b{display:block;font-size:clamp(13px,1.9vh,24px)}.tvwtile .wcap small{font-size:clamp(11px,1.4vh,18px);opacity:.75}
.tvwtile .wst{font-size:clamp(11px,1.5vh,18px);padding:4px 10px}
@media (max-width:899px){.tvwgrid{grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:none;grid-auto-rows:auto}.tvwtile .wpic{aspect-ratio:16/9}}
.wtop h2{margin:4px 0;font-size:20px;color:var(--cos-lux-strong,#e6d8b8)}
.wstats{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:12px 0}
@media (max-width:620px){.wstats{grid-template-columns:repeat(2,1fr)}}
.wstat{padding:12px 14px;border-radius:14px;color:#fff;box-shadow:0 8px 20px rgba(0,0,0,.28);display:flex;flex-direction:column}
.wstat b{font-size:30px;line-height:1}.wstat span{font-weight:700;font-size:14px;margin-top:2px}
.wstat.w-down{background:linear-gradient(160deg,#e5484d,#a3171c)}.wstat.w-issues{background:linear-gradient(160deg,#f2c14e,#a77a12);color:#1a1300}.wstat.w-unknown{background:linear-gradient(160deg,#5b6474,#343a46)}
.wstat.w-up{background:linear-gradient(160deg,#2fb867,#11733a)}.wstat.w-pics{background:linear-gradient(160deg,#d8bf8a,#9a7b3f);color:#1b1408}
.chip.wdown{border-color:#e5484d;color:#ffb3b5}
.wgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px;margin-top:10px}
@media (max-width:620px){.wgrid{grid-template-columns:1fr 1fr;gap:8px}}
.wtile{display:block;padding:0;border:0;border-radius:12px;overflow:hidden;background:var(--cos-card,#10131a);color:inherit;font:inherit;text-align:left;cursor:pointer;box-shadow:var(--cos-card-edge);outline:3px solid transparent}
.wtile.w-down{outline-color:#e5484d}.wtile.w-unknown{outline-color:#5b6474}.wtile.w-issues{outline-color:#f2c14e}
.wtile:focus-visible{outline-color:var(--cos-lux,#d8bf8a)}
.wpic{position:relative;aspect-ratio:16/9;background:#05070a;display:flex;align-items:center;justify-content:center}
.wpic video,.wpic img{width:100%;height:100%;object-fit:cover;display:block;pointer-events:none}
.wpic img.wwait{background:linear-gradient(100deg,#0b0e14 30%,#1a2030 50%,#0b0e14 70%);background-size:300% 100%;animation:wshim 1.1s linear infinite}
.wpic img.wnopic{background:#0b0e14}
.wage.wupd::after{content:"";display:inline-block;width:6px;height:6px;margin-left:6px;border-radius:50%;background:#d8bf8a;vertical-align:middle;animation:wpulse 1.4s ease-in-out infinite}
@keyframes wpulse{0%,100%{opacity:.35}50%{opacity:1}}
@media (prefers-reduced-motion:reduce){.wage.wupd::after{animation:none}}
@keyframes wshim{0%{background-position:100% 0}100%{background-position:0 0}}
@media (prefers-reduced-motion:reduce){.wpic img.wwait{animation:none}}
.wpic.big{aspect-ratio:auto;max-height:70vh;border-radius:10px;overflow:hidden}.wpic.big video,.wpic.big img{object-fit:contain;max-height:70vh;width:100%}
.wnone{font-size:12px;opacity:.7;padding:10px;text-align:center}
.wkind{position:absolute;left:8px;bottom:8px;font-size:11px;font-weight:700;padding:2px 7px;border-radius:999px;background:rgba(5,7,10,.72);color:#ffd98a}
.wst{position:absolute;top:6px;left:6px;padding:3px 8px;border-radius:999px;font-size:11px;font-weight:800;text-transform:uppercase;background:#2fb867;color:#062012}
.w-down .wst{background:#e5484d;color:#fff}.w-issues .wst{background:#f2c14e;color:#1a1300}.w-unknown .wst{background:#5b6474;color:#fff}.w-shop .wst{background:#3a4150;color:#ddd}
.wage{position:absolute;bottom:6px;right:6px;padding:2px 7px;border-radius:999px;font-size:11px;background:rgba(0,0,0,.65);color:#fff}
.wfail{position:absolute;bottom:6px;left:6px;padding:2px 7px;border-radius:999px;font-size:11px;background:rgba(150,30,30,.85);color:#fff}
.wage.old{background:#f5b33a;color:#1b1408;font-weight:700}
.wcap{padding:7px 9px}.wcap b{display:block;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wcap small{display:block;font-size:11px;opacity:.7;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.allports{margin:8px 0 4px}.allports>summary{cursor:pointer;font-weight:600;padding:8px 0;color:var(--cos-lux,#d8bf8a);list-style:revert}.allports .camaddr{margin-top:6px}
.wbig{position:fixed;inset:0;z-index:50;background:rgba(0,0,0,.82);display:flex;align-items:center;justify-content:center;padding:14px}
.wbigin{width:min(1100px,100%);max-height:100%;overflow:auto;background:var(--cos-card,#10131a);border-radius:16px;padding:14px}
.wbighead{display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:10px}
.wbighead b{display:block;font-size:17px}.wbighead small{opacity:.75}
.wbig .dk-go{text-decoration:none;display:inline-block;padding:10px 16px;border-radius:10px;border:0;background:var(--cos-gold-button,#d8bf8a);color:var(--cos-gold-button-ink,#1b1408);font:inherit;font-weight:700;cursor:pointer}
.wbig .dk-go.alt{background:transparent;color:inherit;border:1px solid rgba(255,255,255,.22);font-weight:600}
.wbig .dk-msg{margin:6px 0;padding:8px 10px;border-radius:8px;background:rgba(255,255,255,.05)}
.wbig .links{display:flex;gap:8px;flex-wrap:wrap}
`;
/* SD cards tab (James, 11 Dec 2026): bold colour blocks so a service call jumps out. */
const FOOT_CSS = `
#footBody .ft-reqs,#motBody .ft-reqs{display:grid;gap:10px}
#footBody .ft-req,#motBody .ft-req{padding:12px 14px;border-radius:14px;background:#121722;border:1px solid rgba(255,255,255,.08)}
#footBody .ft-req>b,#motBody .ft-req>b{display:block;font-size:15px;color:#f6f7fa}
#footBody .ft-req>span,#motBody .ft-req>span{display:block;font-size:13px;color:#aab3c2;margin:2px 0 8px}
#footBody .ft-cam,#motBody .ft-cam{margin:10px 0;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.06)}
/* 13 Dec 2026 (James: the Footage tab "should be better looking instead of all black") */
#footBody .ft-hero{position:relative;overflow:hidden;padding:18px 18px 14px;border-radius:20px;margin:0 0 14px;background:linear-gradient(135deg,#3a2a0b 0%,#1d2340 55%,#0f2a34 100%);border:1px solid rgba(242,193,78,.35);box-shadow:0 18px 40px -24px rgba(242,193,78,.55)}
#footBody .ft-hero::after{content:"";position:absolute;right:-60px;top:-60px;width:200px;height:200px;border-radius:50%;background:radial-gradient(circle,rgba(242,193,78,.25),transparent 70%)}
#footBody .ft-hero-top{display:flex;gap:12px;align-items:center}
#footBody .ft-hero-top b{display:block;font-size:21px;color:#ffd98a}#footBody .ft-hero-top span{display:block;color:#d6deea;font-size:14px;line-height:1.4}
#footBody .ft-steps{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;list-style:none;margin:14px 0 0;padding:0}
#footBody .ft-steps li{display:flex;align-items:center;gap:8px;padding:9px 10px;border-radius:12px;background:rgba(255,255,255,.08);font-weight:700;font-size:13px;color:#eef2f8}
#footBody .ft-steps i{font-style:normal;display:grid;place-items:center;min-width:22px;height:22px;border-radius:50%;background:#f2c14e;color:#1b1408;font-size:12px}
#footBody .dk-step{background:linear-gradient(180deg,rgba(64,120,255,.10),rgba(18,23,34,.92) 70%);border:1px solid rgba(120,160,255,.22)}
#footBody .dk-step.ft-mine{background:linear-gradient(180deg,rgba(47,184,103,.16),rgba(18,23,34,.92) 70%);border-color:rgba(63,210,127,.35)}
#footBody .dk-step.ft-kept{background:linear-gradient(180deg,rgba(167,139,250,.14),rgba(18,23,34,.92) 70%);border-color:rgba(167,139,250,.3)}
#footBody .ft-quicks{display:flex;flex-wrap:wrap;gap:8px;margin:4px 0 10px}
#footBody .ft-quick{font:inherit;font-weight:700;font-size:13px;padding:8px 14px;border-radius:999px;border:1px solid rgba(242,193,78,.45);background:rgba(242,193,78,.12);color:#ffd98a;cursor:pointer}
#footBody .ft-quick:active{transform:scale(.97)}
/* 13 Dec 2026: unit or customer, and Look for it */
#footBody .ft-quick.on{background:#f2c14e;color:#1b1406;border-color:#f2c14e}
#footBody .ft-sug{display:grid;gap:6px;margin:-4px 0 8px}
#footBody .ft-sug:empty{display:none}
#footBody .ft-sugi{display:flex;flex-direction:column;align-items:flex-start;gap:2px;text-align:left;font:inherit;padding:10px 12px;border-radius:12px;border:1px solid rgba(255,255,255,.10);background:#161c29;color:#f6f7fa;cursor:pointer}
#footBody .ft-sugi b{font-size:15px}
#footBody .ft-sugi span{font-size:12.5px;color:#aab3c2}
#footBody .ft-sugi.cust{border-color:rgba(242,193,78,.45);background:rgba(242,193,78,.08)}
#footBody .ft-alarms h4{display:flex;align-items:center;gap:8px}
#footBody .ft-al-head{display:flex;flex-direction:column;gap:2px;padding:12px 14px;border-radius:14px;margin:4px 0 10px;border:1px solid rgba(255,255,255,.1)}
#footBody .ft-al-head b{font-size:17px}
#footBody .ft-al-head span{font-size:13px;opacity:.8}
#footBody .ft-al-head.bad{background:rgba(229,72,77,.16);border-color:rgba(229,72,77,.5)}
#footBody .ft-al-head.bad b{color:#ff8a8d}
#footBody .ft-al-head.warn{background:rgba(242,193,78,.12);border-color:rgba(242,193,78,.4)}
#footBody .ft-al-head.ok{background:rgba(70,190,120,.12);border-color:rgba(70,190,120,.4)}
#footBody .ft-al-head.ok b{color:#8be0ad}
#footBody .ft-als{list-style:none;margin:0 0 8px;padding:0;display:grid;gap:8px}
#footBody .ft-al{padding:10px 12px;border-radius:12px;background:#0e131c;border:1px solid rgba(255,255,255,.08);display:grid;gap:4px}
#footBody .ft-al.sent{border-color:rgba(229,72,77,.55)}
#footBody .ft-al-top{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px}
#footBody .ft-al-top span{opacity:.75;font-size:13px}
#footBody .ft-al p{margin:0;font-size:14px}
#footBody .ft-al small{opacity:.7}
#footBody .ft-al .dk-go{justify-self:start;padding:6px 12px;font-size:13px}
#footBody .ft-al-b{font-style:normal;font-size:12px;font-weight:700;padding:2px 8px;border-radius:999px;background:rgba(255,255,255,.08)}
#footBody .ft-al-b.police{background:#e5484d;color:#fff}
#footBody .ft-al-b.guard,#footBody .ft-al-b.talkdown,#footBody .ft-al-b.keyholder{background:#f2c14e;color:#121a26}
#footBody .ft-al-b.none{opacity:.75}
#footBody .ft-sel{margin:-2px 0 8px;color:#ffd98a}
#footBody .ft-custunits small{display:block;color:#aab3c2;margin:2px 0 6px}
#footBody .ft-lookask{display:flex;gap:8px;flex-wrap:wrap;margin:6px 0 10px}
#footBody .ft-lookask input{flex:1 1 220px;min-width:0;font:inherit;font-size:15px;padding:10px 12px;border-radius:12px;border:1px solid rgba(255,255,255,.12);background:#0e131c;color:#f6f7fa}
#footBody .ft-lookbox{border-color:rgba(242,193,78,.35)}
#footBody .ft-meter{height:6px;border-radius:99px;background:rgba(255,255,255,.08);margin:8px 0;overflow:hidden}
#footBody .ft-meter i{display:block;height:100%;background:linear-gradient(90deg,#f2c14e,#ffd98a);transition:width .3s}
#footBody .ft-looks{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px;margin:8px 0}
#footBody .ft-look{border-radius:14px;overflow:hidden;background:#121722;border:1px solid rgba(255,255,255,.08)}
#footBody .ft-look.hit{border-color:rgba(242,193,78,.6);box-shadow:0 0 0 1px rgba(242,193,78,.25)}
#footBody .ft-look img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;background:#05070b}
#footBody .ft-look-txt{padding:10px 12px;display:grid;gap:4px}
#footBody .ft-look-txt b{font-size:14px;color:#f6f7fa;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
#footBody .ft-look-txt>span{font-size:13px;color:#c5cbd6}
#footBody .ft-score{font-size:11.5px;font-weight:800;padding:2px 8px;border-radius:99px;background:rgba(255,255,255,.08);color:#aab3c2}
#footBody .ft-score.hit{background:#f2c14e;color:#1b1406}
#footBody .ft-score.maybe{background:rgba(242,193,78,.18);color:#ffd98a}
#footBody .ft-cam{background:rgba(255,255,255,.05);border-color:rgba(120,160,255,.18)}
#footBody .ft-clipgrid{display:grid;grid-template-columns:1fr;gap:12px;margin-top:10px}
@media (min-width:900px){#footBody .ft-clipgrid{grid-template-columns:repeat(2,1fr)}}
#footBody .ft-clip{display:flex;flex-direction:column;gap:4px;padding:10px;border-radius:14px;background:rgba(0,0,0,.25);border:1px solid rgba(63,210,127,.25)}
#footBody .ft-clip video{width:100%;border-radius:10px;background:#000;max-height:260px}
#footBody .ft-clip b{font-size:15px}#footBody .ft-clip span{color:#c9d2e0;font-size:13px}
#footBody .ft-req{background:rgba(255,255,255,.05);border-color:rgba(167,139,250,.25)}
#footBody .ft-req.drive b::before{content:"Drive";display:inline-block;margin-right:8px;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:800;background:#4285f4;color:#fff;vertical-align:middle}
@media (max-width:620px){#footBody .ft-steps{grid-template-columns:1fr}}
#footBody .ft-cam>b,#motBody .ft-cam>b{font-size:14px;color:#f6f7fa}
#footBody .ft-cam>span,#motBody .ft-cam>span{display:block;font-size:12.5px;color:#aab3c2;margin:2px 0}
#footBody .ft-clips,#motBody .ft-clips{list-style:none;margin:8px 0 0;padding:0;display:grid;gap:8px}
#footBody .ft-clips li,#motBody .ft-clips li{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:13px;color:#d6dbe4}
#footBody .ft-clips li>span,#motBody .ft-clips li>span{flex:1 1 200px}
#footBody .ft-prog,#motBody .ft-prog{font-weight:800;color:#ffcf66}
#footBody video,#motBody video{width:100%;max-height:60vh;border-radius:12px;background:#000;margin-top:8px}
/* 15 Dec 2026 (James: "Need better controls for it ... make it easier for my team and myself"): a taller bar with the
   chosen moment marked, nudge buttons, one length list up to 30 minutes, and one choice of where clips go. */
#footBody .dk-bar{height:40px;border-radius:8px}
#footBody .dk-bar .ft-at{position:absolute;top:0;bottom:0;width:3px;margin-left:-1px;background:#ff5a5f;box-shadow:0 0 0 1px rgba(0,0,0,.55);pointer-events:none}
#footBody .ft-ends{display:flex;justify-content:space-between;font-size:11.5px;color:#8f99aa;margin:0 0 6px}
#footBody .ft-nudge{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 8px}
#footBody .ft-nudge button{font:inherit;font-size:13px;font-weight:700;min-width:60px;min-height:38px;padding:6px 10px;border-radius:10px;border:1px solid rgba(255,255,255,.18);background:#161c29;color:#eef2f8;cursor:pointer}
#footBody .ft-nudge button:disabled,#footBody .ft-dest button:disabled{opacity:.5;cursor:default}
#footBody .ft-dest{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:4px 0 6px}
#footBody .ft-dest>small{flex:1 1 100%;color:#aab3c2;font-size:12.5px}
#footBody .ft-clip.drive{border-color:rgba(66,133,244,.5)}
#footBody .ft-cam .ft-retry{margin-top:6px}
@media (max-width:620px){#footBody .ft-pullrow label{flex:1 1 40%}#footBody .ft-pullrow .dk-go{flex:1 1 100%}#footBody .ft-nudge button{flex:1 1 0}#footBody .ft-dest .ft-quick{flex:1 1 0}}
`;
const SD_CSS = `
.sdtop h2{margin:4px 0 4px;font-size:20px;color:var(--cos-lux-strong,#e6d8b8)}
.sdstats{display:grid;grid-template-columns:repeat(6,1fr);gap:10px;margin:12px 0}
@media (max-width:1300px){.sdstats{grid-template-columns:repeat(3,1fr)}}
@media (max-width:620px){.sdstats{grid-template-columns:repeat(2,1fr)}}
.sdtodo{margin:6px 0 0;padding:7px 10px;border-radius:9px;background:rgba(216,191,138,.1);border-left:3px solid #d8bf8a;color:#eef1f6;font-size:13.5px;line-height:1.4}.sdtodo b{color:#d8bf8a}
.sdstat{display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:14px 16px;border-radius:14px;border:2px solid transparent;color:#fff;font:inherit;text-align:left;cursor:pointer;box-shadow:0 8px 20px rgba(0,0,0,.28)}
.sdstat b{font-size:34px;line-height:1}.sdstat span{font-weight:700;font-size:15px}.sdstat small{font-size:12px;opacity:.85}
.sdstat[aria-pressed="true"]{border-color:#fff;outline:2px solid var(--cos-lux,#d8bf8a);outline-offset:2px}
.sdstat.sd-red{background:linear-gradient(160deg,#e5484d,#a3171c)}.sdstat.sd-amber{background:linear-gradient(160deg,#f5b33a,#b8740a);color:#1b1408}
.sdstat.sd-grey{background:linear-gradient(160deg,#5b6474,#343a46)}.sdstat.sd-offline{background:linear-gradient(160deg,#e8652a,#8a3312)}.sdstat.sd-login{background:linear-gradient(160deg,#7c5cf0,#3b2590)}.sdstat.sd-green{background:linear-gradient(160deg,#2fb867,#11733a)}
/* 13 Dec 2026: the SD tab leads with one answer and a short job list (James: "I don't know what I'm looking at") */
#sdBody .sdacts{display:grid;grid-template-columns:1fr;gap:10px;margin:14px 0 6px}
@media (min-width:900px){#sdBody .sdacts{grid-template-columns:repeat(2,1fr)}}
#sdBody .sdacts .sdstat{display:grid;grid-template-columns:64px 1fr auto;grid-template-rows:auto auto;column-gap:14px;row-gap:2px;align-items:center;min-height:0;padding:14px 16px;border-radius:16px;overflow:hidden}
#sdBody .sdacts .sdstat::before,#sdBody .sdacts .sdstat::after,#sdBody .sdquiets .sdstat::before,#sdBody .sdquiets .sdstat::after{display:none!important}
@media (max-width:620px){#sdBody .sdacts .sdstat{grid-template-columns:44px 1fr auto;column-gap:10px;padding:12px 14px}#sdBody .sdacts .sdstat b{font-size:32px}#sdBody .sdacts .sdstat span{font-size:16.5px}#sdBody .sdacts .sdstat small{font-size:12.5px}#sdBody .sdacts .sdstat .sdgo{padding:6px 10px;font-size:12px}}
#sdBody .sdacts .sdstat b{grid-row:1/3;font-size:40px;line-height:1;text-align:center}
#sdBody .sdacts .sdstat span{font-size:18px;font-weight:800}
#sdBody .sdacts .sdstat small{grid-column:2;font-size:13.5px;opacity:.92;line-height:1.35}
#sdBody .sdacts .sdstat .sdgo{grid-column:3;grid-row:1/3;font-style:normal;font-weight:800;font-size:13px;padding:7px 12px;border-radius:999px;background:rgba(0,0,0,.25)}
#sdBody .sdacts .sdstat .fi,#sdBody .sdacts .sdstat svg{display:none}
#sdBody .sdquiets{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 2px}
#sdBody .sdquiets .sdstat{display:inline-flex;flex-direction:row;align-items:baseline;gap:6px;min-height:0;padding:7px 12px;border-radius:999px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);box-shadow:none;color:#c9d2e0}
#sdBody .sdquiets .sdstat b{font-size:16px}#sdBody .sdquiets .sdstat span{font-size:14px;font-weight:600}
#sdBody .sdquiets .sdstat.sd-green b{color:#3fd27f}
#sdBody .sdquiets .sdstat[aria-pressed="true"]{border-color:var(--cos-lux,#d8bf8a);outline:none}
#sdBody .sdlisthead{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:18px 2px 8px;scroll-margin-top:12px}
#sdBody .sdlisthead h3{margin:0;font-size:17px;font-weight:600;color:#c9d2e0}#sdBody .sdlisthead h3 b{color:#fff}
#sdBody .sdall{font:inherit;font-weight:700;font-size:13px;padding:7px 12px;border-radius:999px;border:1px solid rgba(255,255,255,.2);background:transparent;color:var(--cos-lux,#d8bf8a);cursor:pointer}
#sdBody #sdCards{margin-top:18px}
/* 17 Dec 2026 (James: a Helios report button, an all-but-Helios one, "fix the way that tab looks"): three group buttons,
   the report button under the answer, jobs as slim rows with a bright number block, and quiet units folded to one line.
   #sdBody in front so these beat the bold look's own SD rules, which come later in the sheet. */
#sdBody .sd-red{--v:#ff5d63}#sdBody .sd-novideo{--v:#f25fb8}#sdBody .sd-login{--v:#a78bfa}#sdBody .sd-offline{--v:#ff7a3d}#sdBody .sd-amber{--v:#ffb52e}#sdBody .sd-green{--v:#3fd27f}#sdBody .sd-grey{--v:#7a8496}
#sdBody .sdhero{padding:16px 16px 14px}
#sdBody .sdwarning{margin:10px 0;padding:8px 12px;border-left:3px solid #ffb52e;background:rgba(255,181,46,.11);color:#ffda91;font-weight:700;line-height:1.4}
#sdBody .sdhero h2{margin:2px 0 0}
#sdBody .sdhero h2 em{color:#ffcf6b}#sdBody .sdhero h2 em.ok{color:#5fe39a}
#sdBody .sdhero .sdsub{margin:12px 0 0}
#sdBody .sdgroups{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:12px 0 14px}
#sdBody .sdgroup{display:flex;flex-direction:column;align-items:flex-start;gap:3px;min-width:0;padding:10px 12px 11px;border-radius:14px;border:1px solid rgba(255,255,255,.13);background:rgba(255,255,255,.045);color:#c9d2e0;font:inherit;text-align:left;cursor:pointer}
#sdBody .sdgroup b{font-size:16px;font-weight:850;line-height:1.15;color:#fff}
#sdBody .sdgroup span{font-size:12.5px;font-weight:700;color:#8ff0b8;line-height:1.25}
#sdBody .sdgroup.need span{color:#c9d2e0}
#sdBody .sdgroup i{font-style:normal;font-size:11px;font-weight:850;line-height:1;padding:4px 7px;border-radius:999px;background:rgba(255,181,46,.18);color:#ffcf6b;margin-top:2px}
#sdBody .sdgroup[aria-pressed="true"]{border-color:var(--cos-lux,#d8bf8a);background:linear-gradient(160deg,rgba(216,191,138,.26),rgba(216,191,138,.07));box-shadow:inset 0 0 0 1px var(--cos-lux,#d8bf8a)}
#sdBody .sdgroup[aria-pressed="true"] b{color:var(--cos-lux-strong,#e6d8b8)}
#sdBody .sdreport{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;margin:12px 0 0}
#sdBody .sdpdf{display:inline-flex;align-items:center;justify-content:center;gap:9px;min-height:46px;padding:10px 18px;border:0;border-radius:13px;background:linear-gradient(150deg,#f3e2b8,#d8bf8a 55%,#b0925a);color:#1b1408;font:inherit;font-size:15.5px;font-weight:850;cursor:pointer;box-shadow:0 10px 22px -14px rgba(216,191,138,.9)}
#sdBody .sdpdf .fi{--tone:#1b1408;width:24px;height:24px;border-radius:8px;background:rgba(27,20,8,.14);box-shadow:none;color:#1b1408}
#sdBody .sdreport small{flex:1 1 240px;font-size:12px;line-height:1.4;color:#8e9aad}
#sdBody .sdmade{display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;margin:10px 0 0;padding:9px 12px;border-radius:12px;background:rgba(63,210,127,.09);border:1px solid rgba(63,210,127,.32);font-size:13.5px;color:#d6dde8}#sdBody .sdmade b{color:#fff;font-weight:700;overflow-wrap:anywhere}#sdBody .sdmade span{flex:1 1 220px}
#sdBody .sdmadebtn{display:inline-flex;align-items:center;min-height:36px;padding:6px 14px;border-radius:10px;border:1px solid rgba(216,191,138,.5);color:#e6d8b8;font-weight:800;text-decoration:none}
#sdBody .sdacts{grid-template-columns:1fr;gap:8px;margin:10px 0 4px}
@media (min-width:900px){#sdBody .sdacts{grid-template-columns:repeat(2,minmax(0,1fr))}}
#sdBody .sdacts .sdstat{grid-template-columns:46px minmax(0,1fr) auto;column-gap:12px;row-gap:1px;padding:9px 12px 9px 9px;border-radius:14px;border:1px solid rgba(255,255,255,.1);background:#141a25;color:#eef1f6;box-shadow:none}
#sdBody .sdacts .sdstat b{display:grid;place-items:center;width:46px;height:46px;border-radius:12px;font-size:24px;font-weight:900;color:#fff;background:linear-gradient(155deg,color-mix(in srgb,var(--v) 88%,#fff),var(--v) 55%,color-mix(in srgb,var(--v) 62%,#000))}
#sdBody .sdacts .sdstat.sd-amber b{color:#1b1408}
#sdBody .sdacts .sdstat span{font-size:15.5px;font-weight:850;color:#fff;line-height:1.2}
#sdBody .sdacts .sdstat small{font-size:12.5px;line-height:1.3;color:#aeb8c8;opacity:1}
#sdBody .sdacts .sdstat .sdgo{padding:6px 11px;font-size:12px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.14);color:#e6d8b8}
#sdBody .sdacts .sdstat[aria-pressed="true"]{outline:none;border-color:var(--v);background:color-mix(in srgb,var(--v) 15%,#141a25)}
#sdBody .sdacts .sdstat[aria-pressed="true"] .sdgo{background:var(--v);border-color:transparent;color:#10131a}
@media (max-width:620px){#sdBody .sdacts .sdstat{grid-template-columns:42px minmax(0,1fr) auto;column-gap:10px;padding:8px 10px 8px 8px}#sdBody .sdacts .sdstat b{width:42px;height:42px;font-size:22px}#sdBody .sdacts .sdstat span{font-size:15px}#sdBody .sdacts .sdstat small{font-size:12px}
  #sdBody .sdgroup{padding:9px 9px 10px}#sdBody .sdgroup b{font-size:14.5px}#sdBody .sdgroup span{font-size:11.5px}#sdBody .sdpdf{width:100%}#sdBody .sdreport small{flex-basis:100%}}
#sdBody .sdquiets{margin:10px 0 0}
#sdBody .sdlisthead{margin:16px 2px 8px}
#sdBody .sdlist{align-items:start}
#sdBody .sdkey{margin:0 2px 10px;font-size:13px;color:#9aa7bd;line-height:1.4}#sdBody .sdkey b{color:#e6d8b8}
#sdBody .sdfound{margin:8px 0 0;padding:9px 12px;border-radius:10px;font-size:13.5px;line-height:1.45;color:#e8edf5;background:rgba(96,165,250,.10);border:1px solid rgba(96,165,250,.35)}#sdBody .sdfound b{color:#9cc7ff}
#sdBody .sdfound.sdc-power,#sdBody .sdfound.sdc-battery{background:rgba(255,122,61,.10);border-color:rgba(255,122,61,.4)}#sdBody .sdfound.sdc-power b,#sdBody .sdfound.sdc-battery b{color:#ffb38a}
#sdBody .sdfound.sdc-cos{background:rgba(63,210,127,.09);border-color:rgba(63,210,127,.35)}#sdBody .sdfound.sdc-cos b{color:#8ff0b8}
#sdBody .sdunit .sdhead{gap:10px;padding:11px 14px 10px}
#sdBody .sdname{flex:1;min-width:0}
#sdBody .sdname b{font-size:16.5px}
#sdBody .sdname small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#sdBody .sdunit.sd-novideo{border-color:rgba(242,95,184,.45)}
#sdBody .sdpill.sd-novideo{background:#f25fb8;color:#fff}
#sdBody .sdcam{gap:11px;padding:10px 14px;align-items:start}
#sdBody .sdring{width:56px;height:56px}
#sdBody .sdring b{font-size:13.5px}#sdBody .sdring b small{font-size:8px;letter-spacing:.03em}
#sdBody details.sdfold>summary{list-style:none;cursor:pointer;background:none}
#sdBody details.sdfold>summary::-webkit-details-marker{display:none}
#sdBody details.sdfold>summary::after{content:"";flex:none;width:8px;height:8px;margin:0 2px 3px 2px;border-right:2px solid #97a3b6;border-bottom:2px solid #97a3b6;transform:rotate(45deg)}
#sdBody details.sdfold[open]>summary::after{transform:rotate(225deg);margin-bottom:-3px}
#sdBody details.sdfold{border-left:4px solid var(--v)}
#sdBody .sdsum{display:flex;flex-direction:column;align-items:flex-end;gap:1px;flex:none;text-align:right}
#sdBody .sdsum b{display:block;font-size:13px;font-weight:800;color:#8ff0b8}
#sdBody .sd-grey .sdsum b,#sdBody .sdsum b.shop{color:#aab3c2}
#sdBody .sdsum small{font-size:11.5px;color:#97a3b6;opacity:1}#sdBody .sdsum small.low{color:#ffc23d}
#sdBody .sdfoldbar{display:flex;justify-content:flex-end;padding:2px 14px 10px}
.sdlist{display:grid;gap:10px}
@media (min-width:900px){.sdlist{grid-template-columns:1fr 1fr}}
.sdunit{border-radius:14px;background:var(--cos-card,#10131a);box-shadow:var(--cos-card-edge);padding:12px 14px;border-left:6px solid #5b6474}
.sdunit.sd-red{border-left-color:#e5484d}.sdunit.sd-amber{border-left-color:#f5b33a}.sdunit.sd-green{border-left-color:#2fb867}
.sdhead{display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:6px}
.sdhead b{font-size:16px;display:block}.sdhead small{opacity:.75;font-size:12px}
.sdopen{padding:7px 12px;border-radius:999px;border:1px solid var(--cos-lux-soft,#555);background:transparent;color:var(--cos-lux-strong,#e6d8b8);font:inherit;font-size:13px;cursor:pointer;white-space:nowrap}
.sdcam{display:grid;grid-template-columns:auto 1fr;gap:4px 10px;align-items:center;padding:8px 0;border-top:1px solid var(--cos-hair,rgba(255,255,255,.07))}
.sdtxt b{display:block;font-size:14px}.sdtxt span{font-size:13px;opacity:.85}
.sdpill{padding:4px 9px;border-radius:999px;font-size:11px;font-weight:800;letter-spacing:.02em;text-transform:uppercase;white-space:nowrap}
.sdpill.sd-red{background:#e5484d;color:#fff}.sdpill.sd-amber{background:#f5b33a;color:#1b1408}.sdpill.sd-grey{background:#5b6474;color:#fff}.droplist{display:grid;gap:10px}.droprow{padding:10px 12px;border-radius:12px;background:#151a23;border:1px solid #2a3140}.drophead{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline}.drophead span{color:#9aa7bd;font-size:13px}.dropvid{width:100%;max-height:60vh;margin-top:8px;border-radius:10px;background:#000}.dropparts{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}.droppart{min-height:36px;padding:6px 14px}.droppart.on{background:rgba(216,191,138,.22);border-color:rgba(216,191,138,.6);color:#f3e6c6}.dnclip{margin-top:8px;padding:8px 12px;border-radius:10px;border:1px solid rgba(216,191,138,.45);background:rgba(216,191,138,.12);color:#e6d8b8;font:inherit;font-weight:700;cursor:pointer;text-align:left}.schlist.one{grid-template-columns:1fr}.schpill{font-size:12px;font-weight:800;padding:3px 9px;border-radius:999px;background:#202734;color:#cfd6e2;white-space:nowrap}.sch-match .schpill{background:#14532d;color:#bbf7d0}.schrow.sch-match{--v:#3fd27f}.schrow.sch-unlinked{--v:#7a8496}#cardSched .fl.bad{color:#ff8f93}
.schlist{display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:10px;margin:10px 0}
.schrow{border-radius:12px;padding:12px 14px;background:#151a23;border:1px solid #2a3140;border-left:5px solid var(--v,#7a8496)}.schrow.sch-gap{--v:#ff5d63}.schrow.sch-extra{--v:#96c9ff}
.schhead{display:flex;align-items:center;gap:10px}.schhead>div{flex:1;min-width:0}.schhead b{display:block}.schhead small{color:#9aa7bd;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.schmin{font-weight:800;color:var(--v);font-size:14px;overflow-wrap:anywhere}.schtimes{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;min-height:min-content}.schtimes span{font-size:12px;padding:3px 8px;border-radius:999px;background:#202734;color:#dfe5ee;max-width:100%;overflow-wrap:anywhere}.schrow .sdtodo{position:static;clear:both;margin-top:12px}.schrow{display:flex;flex-direction:column;min-width:0}.sched .sch-meta{font-size:13px;color:#b9c7d9;padding:0 12px}
@media (max-width:620px){.schlist{grid-template-columns:1fr}.schhead{flex-wrap:wrap}.schhead>div{flex-basis:100%}}.sdpill.sd-offline{background:#e8652a;color:#fff}.sdpill.sd-login{background:#7c5cf0;color:#fff}.sdpill.sd-green{background:#2fb867;color:#062012}
.sdbar{grid-column:1 / -1;position:relative;height:8px;border-radius:99px;background:rgba(255,255,255,.08);margin-top:2px}
.sdbar i{position:absolute;left:0;top:0;bottom:0;border-radius:99px;background:linear-gradient(90deg,#7fb3ff,#d8bf8a)}
.sdbar em{position:absolute;right:0;top:-18px;font-size:11px;font-style:normal;opacity:.7}
#tabSd.alert{color:#fff;background:#a3171c}
.sdcards{margin:0 0 12px;border-radius:14px;background:var(--cos-card,#10131a);box-shadow:var(--cos-card-edge);padding:4px 14px}
.sdcards>summary{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;padding:10px 0;cursor:pointer;list-style:none}.sdcards>summary::-webkit-details-marker{display:none}
.sdcards>summary::after{content:"Show";margin-left:auto;font-size:12px;color:var(--cos-lux,#d8bf8a)}.sdcards[open]>summary::after{content:"Hide"}
.cdtitle{display:flex;align-items:center;gap:8px;font-weight:800;font-size:16px;color:var(--cos-lux-strong,#e6d8b8)}
.cdchips{display:flex;flex-wrap:wrap;gap:6px}.cdchip{display:inline-flex;align-items:baseline;gap:5px;padding:4px 10px;border-radius:999px;background:rgba(216,191,138,.12);border:1px solid rgba(216,191,138,.35);color:#eef1f6;font-size:13px;white-space:nowrap}
.cdchip b{font-size:15px;color:#fff}.cdchip.mute{background:#1a1f29;border-color:#2a3140;color:#9aa7bd}
.cdmodels{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:8px;margin:6px 0 12px}
.cdmodel{padding:10px 12px;border-radius:12px;background:#151a23;border:1px solid #2a3140}.cdmhead{display:flex;justify-content:space-between;gap:8px;margin-bottom:6px}.cdmhead small{color:#9aa7bd}
.cdsmall{margin:0 0 12px}.cdsmall h4{margin:4px 0 8px;font-size:14px;color:var(--cos-lux-strong,#e6d8b8)}
.cdsite{padding:8px 0;border-top:1px solid var(--cos-hair,rgba(255,255,255,.07))}.cdsite>b{display:block;margin-bottom:4px}
.cdunit{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;padding:3px 0}.cdunit span{font-size:13px;color:#cfd6e2}
@media (max-width:620px){.sdcards{padding:4px 10px}.cdmodels{grid-template-columns:1fr}.cdchip{font-size:12px}}
`;
const SHELL = "<div class=\"cosb\" id=\"cosb\"><header class=\"top\"><div class=\"wrap\">\n  <span class=\"topbtns\"><button class=\"tvgo\" id=\"tvGo\" type=\"button\">TV board</button><button class=\"refresh\" id=\"refresh\" type=\"button\">Refresh</button></span>\n</div></header>\n<div class=\"asof\" id=\"asof\"><div class=\"wrap\"><span id=\"asofMain\">Loading the camera reading…</span><span id=\"asofSub\"></span></div></div>\n\n<main class=\"wrap\">\n  <div class=\"tabs\" role=\"tablist\">\n    <button class=\"tab\" role=\"tab\" id=\"tabBoard\" aria-selected=\"true\" type=\"button\">Board</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabInvestigations\" aria-selected=\"false\" aria-controls=\"viewInvestigations\" type=\"button\" hidden>Investigate</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabMap\" aria-selected=\"false\" type=\"button\">Map</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabCams\" aria-selected=\"false\" type=\"button\">Cameras</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabDown\" aria-selected=\"false\" type=\"button\" aria-label=\"Down alerts\" hidden>Alerts</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabWall\" aria-selected=\"false\" type=\"button\" aria-label=\"Video wall\" hidden>Wall</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabFoot\" aria-selected=\"false\" type=\"button\" aria-label=\"Footage requests\" hidden>Footage</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabMotion\" aria-selected=\"false\" type=\"button\" aria-label=\"Motion\" hidden>Motion</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabSd\" aria-selected=\"false\" type=\"button\" aria-label=\"SD cards\" hidden>SD cards</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabSched\" aria-selected=\"false\" type=\"button\" aria-label=\"Watchful schedules\" hidden>Schedules</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabTech\" aria-selected=\"false\" type=\"button\">Tech check</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabManager\" aria-selected=\"false\" type=\"button\" hidden>Manager</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabPunch\" aria-selected=\"false\" type=\"button\">Punch list</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabActivity\" aria-selected=\"false\" type=\"button\">Changes</button>\n  </div>\n\n  <section id=\"viewBoard\">\n    <div id=\"boardMain\">\n    <div class=\"mode\" id=\"modeRow\"></div>\n    <div class=\"kpi\" id=\"kpi\">\n    <p class=\"provnote\" id=\"provNote\" hidden></p>\n    <div id=\"fieldHeadline\"></div>\n    <p class=\"fleet-health-label\">Camera units in the field</p>\n    <div class=\"tiles\" id=\"tiles\"></div>\n    <div class=\"shoprow\" id=\"shoprow\"></div>\n    </div>\n    <div id=\"boardList\">\n    <div class=\"controls\">\n      <input class=\"search\" id=\"q\" type=\"search\" placeholder=\"Find a unit, site, A# or IP\" autocomplete=\"off\" aria-label=\"Find a unit, site, A number or IP\">\n      <div class=\"chips\" id=\"fam\"></div>\n    </div>\n    <div class=\"count\" id=\"count\"></div>\n    <div class=\"list\" id=\"list\"></div>\n    <div class=\"screens\" id=\"screensRow\"><h3>Other COS screens</h3><div class=\"links\" id=\"screensLinks\"></div></div><ul class=\"foot\"><li>One unit counts once, however many cameras it has.</li><li>Field equipment is the mHelp equipment total, including stands and poles. The four camera counts cover camera units only; camera units with no current reading show Unknown.</li><li>A unit in the shop never counts as down.</li><li>A reading that is missing or too old shows Unknown, never Down.</li><li>Router checks are a reference only. A router online does not prove the cameras work.</li><li>Hand fixes made here are saved in COS with your name and the time. Nothing here changes mHelp, Star4Live or InHand.</li></ul>\n    </div>\n    </div>\n    <aside id=\"boardSide\" aria-label=\"Map of field units\" hidden></aside>\n  </section>\n\n  <section id=\"viewInvestigations\" role=\"tabpanel\" aria-labelledby=\"tabInvestigations\" hidden></section>\n\n  <section id=\"viewMap\" hidden>\n    <div id=\"mapBlock\">\n    <div class=\"chips\" id=\"mapChips\"></div>\n    <div class=\"chips\" id=\"mapGo\" style=\"margin-top:8px\"></div>\n    <div class=\"mapwrap\" id=\"mapWrap\">\n      <svg id=\"mapSvg\" role=\"img\" aria-label=\"Map of field units\"><g id=\"mapBase\"></g><g id=\"mapLabels\"></g><g id=\"mapPins\"></g></svg>\n      <div class=\"mapbtns\"><button type=\"button\" id=\"zin\" aria-label=\"Zoom in\">+</button><button type=\"button\" id=\"zout\" aria-label=\"Zoom out\">&minus;</button></div>\n      <div class=\"mapmsg\" id=\"mapMsg\" hidden></div>\n      <div class=\"mapsel\" id=\"mapSel\" hidden></div>\n    </div>\n    <p class=\"note\" id=\"mapNote\" style=\"margin-top:10px\"></p>\n    <div class=\"list\" id=\"mapList\"></div>\n    </div>\n  </section>\n\n  <section id=\"viewCams\" hidden>\n    <div class=\"controls\"><input class=\"search\" id=\"camQ\" type=\"search\" placeholder=\"Find a camera, unit, site or IP\" autocomplete=\"off\" aria-label=\"Find a camera, unit, site or IP\"><div class=\"chips\" id=\"camChips\"></div></div>\n    <div class=\"count\" id=\"camCount\"></div>\n    <div class=\"list\" id=\"camList\"></div>\n    <p class=\"note\" id=\"camNote\"></p>\n  </section>\n\n  <section id=\"viewDown\" hidden>\n    <div id=\"dnBody\"><p class=\"note\">Loading the down alerts…</p></div>\n  </section>\n\n  <section id=\"viewWall\" hidden>\n    <div id=\"wallBody\"><p class=\"note\">Loading the video wall…</p></div>\n  </section>\n\n  <section id=\"viewFoot\" hidden>\n    <div id=\"footBody\" class=\"desk\"><p class=\"note\">Loading footage requests…</p></div>\n  </section>\n\n  <section id=\"viewMotion\" hidden>\n    <div id=\"motBody\" class=\"desk\"><p class=\"note\">Loading motion…</p></div>\n  </section>\n\n  <section id=\"viewSd\" hidden>\n    <div id=\"sdBody\"><p class=\"note\">Loading the SD card report…</p></div>\n  </section>\n\n  <section id=\"viewSched\" hidden>\n    <div id=\"schedBody\"><p class=\"note\">Loading the Watchful schedules…</p></div>\n  </section>\n\n  <section id=\"viewTech\" hidden>\n    <div id=\"techForm\"></div>\n    <div id=\"techList\"></div>\n  </section>\n\n  <section id=\"viewManager\" hidden>\n    <div id=\"mgNow\"></div>\n    <div id=\"mgChecks\"></div>\n    <div id=\"mgTrucks\"></div>\n    <div id=\"mgStd\"></div>\n    <div id=\"mgGap\"></div>\n    <div id=\"mgVen\"></div>\n    <div id=\"mgSim\"></div>\n    <div id=\"mgX\"></div>\n    <div id=\"mgTools\"></div>\n  </section>\n\n  <section id=\"viewPunch\" hidden>\n    <div class=\"box\" id=\"punchTop\"><p class=\"note\">Loading the mHelp list…</p></div>\n    <div class=\"chips\" id=\"punchChips\" style=\"margin-top:12px\"></div>\n    <div class=\"count\" id=\"punchCount\"></div>\n    <div class=\"list\" id=\"punchList\"></div>\n  </section>\n\n  <section id=\"viewActivity\" hidden>\n    <p class=\"note\" id=\"actNote\">Every change made by hand on this board, newest first.</p>\n    <div class=\"controls\" id=\"actControls\" hidden><input class=\"search\" id=\"actQ\" type=\"search\" placeholder=\"Find a unit, person or value\" autocomplete=\"off\" aria-label=\"Find a change by unit, person or value\"><div class=\"chips\" id=\"actKinds\"></div><div class=\"chips\" id=\"actPeople\"></div></div>\n    <div class=\"count\" id=\"actCount\"></div>\n    <ul class=\"hist\" id=\"activity\"></ul>\n  </section>\n</main>\n\n<section id=\"viewTv\" hidden><header class=\"tvtop\"><div class=\"logo\"><span class=\"mk\" aria-hidden=\"true\"><i></i></span><div><h1>COS Board</h1><div class=\"eyebrow\">Cameras Onsite</div></div></div><div class=\"tvread\" id=\"tvRead\" role=\"status\">Loading the camera reading…</div><div class=\"tvclock\"><b id=\"tvClock\"></b><span id=\"tvDate\"></span></div><button type=\"button\" class=\"tvx\" id=\"tvExitTop\">Exit TV</button></header><div class=\"tvgrid\" id=\"tvGrid\"><div class=\"tvleft\" id=\"tvKpi\"><div class=\"tvtiles\" id=\"tvTiles\"></div><div class=\"tvminis\" id=\"tvMinis\"></div><div class=\"tvhead\" id=\"tvHead\"></div><div class=\"tvlist\" id=\"tvList\"></div></div><div class=\"tvright\" id=\"tvRight\"><div class=\"tvmaptitle\" id=\"tvMapTitle\"></div><div class=\"tvmap\" id=\"tvMap\"></div><div class=\"tvday\" id=\"tvDay\" hidden></div></div></div><div class=\"tvwall\" id=\"tvWall\" hidden></div><footer class=\"tvfoot\"><span id=\"tvNote\"></span><span class=\"tvscr\" id=\"tvScr\"></span><span class=\"tvbtns\"><button type=\"button\" id=\"tvScreens\">Screens</button><button type=\"button\" id=\"tvRefresh\">Refresh</button><button type=\"button\" id=\"tvFull\">Full screen</button><button type=\"button\" id=\"tvExit\">Exit TV</button></span></footer><div class=\"tvset\" id=\"tvSet\" hidden></div></section><div class=\"sheet\" id=\"sheet\" role=\"dialog\" aria-modal=\"true\" aria-labelledby=\"pname\"><div class=\"panel\" id=\"panel\"></div></div>\n<div class=\"toast\" id=\"toast\" role=\"status\" aria-live=\"polite\"></div></div>";
/* A shadow root can be attached to an element only once, so a host that is mounted again gets its first root back. */
const ROOTS = new WeakMap();

export function mountCosBoard(host, hooks){
/* Closed, so a page-wide lookup anywhere else in COS can never match a board element by accident. */
let root = ROOTS.get(host);
if(!root){ root = host.attachShadow({mode:'closed'}); ROOTS.set(host, root); }
root.replaceChildren();
/* The wall screen's Screens panel and its "Screen 2 of 4" line. Chrome only: no status colour is set here. */
const TV_SCREENS_CSS = `
.tvscr{color:var(--tx2);font-weight:650;white-space:nowrap}
/* Today's schedule. Champagne and graphite only: gold marks the time now, never a camera status. */
.cosb.tv .tvtech{position:relative;overflow:hidden;display:grid;gap:clamp(3px,.6vh,10px);background:var(--cos-card);border:1px solid var(--cos-hair);border-radius:clamp(14px,1.8vh,26px);
  box-shadow:var(--cos-card-edge);padding:clamp(8px,1.15vh,20px) clamp(16px,1.4vw,32px)}
.cosb.tv .tvtech::before{content:"";position:absolute;inset:0 auto 0 0;width:clamp(4px,.4vw,8px);background:var(--cos-lux-soft)}
.cosb.tv .tvtech.on{border-color:var(--cos-lux-soft);background:linear-gradient(110deg,rgba(216,191,138,.13),rgba(216,191,138,.02) 60%),var(--cos-card-flat);box-shadow:0 0 0 1px rgba(216,191,138,.16),0 12px 36px rgba(0,0,0,.35)}
.cosb.tv .tvtech.on::before{background:var(--cos-gold-button)}
.cosb.tv .tvthead{display:flex;align-items:baseline;gap:.8em;min-width:0}
.cosb.tv .tvtname{font-family:var(--display);font-weight:800;font-size:clamp(18px,2.9vh,46px);letter-spacing:-.01em;color:var(--cos-ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cosb.tv .tvtcount{margin-left:auto;flex:none;font-size:clamp(11px,1.55vh,22px);color:var(--cos-mute);letter-spacing:.04em}
.cosb.tv .tvtcount b{font-family:var(--display);font-weight:800;font-size:1.35em;color:var(--cos-lux)}
.cosb.tv .tvtnow{display:grid;gap:clamp(2px,.35vh,6px);padding:clamp(5px,.8vh,14px) clamp(10px,1vw,20px);border-radius:clamp(10px,1.3vh,18px);background:rgba(255,255,255,.025);border:1px solid var(--cos-hair)}
.cosb.tv .tvtech.on .tvtnow{border-color:rgba(216,191,138,.28);background:rgba(216,191,138,.06)}
.cosb.tv .tvtlab{display:flex;align-items:center;gap:.8em;font-size:clamp(10px,1.35vh,20px)}
.cosb.tv .tvtlab b{font-weight:800;letter-spacing:.14em;text-transform:uppercase;padding:.3em .85em;border-radius:999px;background:var(--cos-gold-button);color:var(--cos-gold-button-ink)}
.cosb.tv .tvtnow.idle .tvtlab b{background:transparent;color:var(--cos-mute);border:1px solid var(--cos-hair);letter-spacing:.1em}
.cosb.tv .tvtlab span{color:var(--cos-lux-strong);font-weight:750;letter-spacing:.04em}
.cosb.tv .tvtwhere{font-size:clamp(14px,2.1vh,33px);color:var(--cos-ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.cosb.tv .tvtwhere em{font-style:normal;font-weight:800;color:var(--cos-lux)}
.cosb.tv .tvtplace{color:var(--cos-mute)}
.cosb.tv .tvtwhat{font-size:clamp(12px,1.7vh,26px);color:var(--cos-mute);line-height:1.25;display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden}
.cosb.tv .tvtbar{height:clamp(4px,.55vh,8px);border-radius:999px;background:rgba(255,255,255,.07);overflow:hidden;margin-top:.2em}
.cosb.tv .tvtbar i{display:block;height:100%;border-radius:inherit;background:var(--cos-gold-button);box-shadow:0 0 12px rgba(216,191,138,.5)}
.cosb.tv .tvtnext{display:flex;align-items:baseline;gap:.7em;min-width:0;font-size:clamp(12px,1.7vh,26px);color:var(--cos-ink)}
.cosb.tv .tvtnext b{flex:none;font-size:.72em;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:var(--cos-mute)}
.cosb.tv .tvtnext .tvtwhen{flex:none;font-weight:800;color:var(--cos-lux-strong)}
.cosb.tv .tvtnext .tvtwhere{font-size:1em}
.cosb.tv .tvtnote{font-size:clamp(11px,1.6vh,23px);color:var(--cos-lux-strong);font-style:italic}
.cosb.tv .tvday{min-height:0;display:grid;grid-template-rows:auto auto minmax(0,1fr) auto;gap:clamp(6px,1vh,14px);
  background:radial-gradient(120% 80% at 100% 0%,rgba(216,191,138,.07),transparent 55%),linear-gradient(180deg,#151a23,#0f131a);
  border:1px solid rgba(216,191,138,.16);border-radius:clamp(18px,2.2vh,30px);box-shadow:inset 0 1px 0 rgba(255,255,255,.04),0 18px 50px rgba(0,0,0,.35);
  padding:clamp(16px,2.2vh,36px) clamp(16px,1.5vw,34px) clamp(14px,2vh,30px);--lab:clamp(120px,10.5vw,240px);--g:clamp(12px,1.1vw,26px)}
.cosb.tv .tvday[hidden],.cosb.tv .tvmap[hidden]{display:none}
.cosb.tv .tvdhead,.cosb.tv .tvdlane{display:grid;grid-template-columns:var(--lab) minmax(0,1fr);gap:var(--g);align-items:stretch}
.cosb.tv .tvdhead{align-items:end;padding-bottom:clamp(4px,.6vh,10px);border-bottom:1px solid rgba(216,191,138,.14)}
.cosb.tv .tvdticks{position:relative;height:1.7em;font-size:clamp(11px,1.55vh,23px)}
.cosb.tv .tvdtick{position:absolute;bottom:0;transform:translateX(-50%);color:var(--cos-mute);font-weight:650;letter-spacing:.08em;font-variant-numeric:tabular-nums}
.cosb.tv .tvdlanes{position:relative;display:grid;grid-template-rows:repeat(var(--lanes,2),minmax(0,1fr));gap:clamp(10px,1.4vh,20px);min-height:0}
.cosb.tv .tvdwho{display:flex;align-items:center;gap:clamp(8px,.8vw,16px);min-width:0}
.cosb.tv .tvdmark{flex:none;display:grid;place-items:center;width:clamp(34px,4.6vh,64px);height:clamp(34px,4.6vh,64px);border-radius:50%;
  font-family:var(--display);font-weight:800;font-size:clamp(12px,1.7vh,24px);letter-spacing:.04em;color:var(--cos-lux-strong);
  background:radial-gradient(circle at 30% 25%,rgba(216,191,138,.22),rgba(216,191,138,.04));border:1px solid rgba(216,191,138,.45);box-shadow:0 0 0 4px rgba(216,191,138,.05)}
.cosb.tv .tvdwhotxt{min-width:0}
.cosb.tv .tvdname{white-space:pre-line;font-family:var(--display);font-weight:800;font-size:clamp(14px,2.1vh,31px);line-height:1.08;color:var(--cos-ink);overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.cosb.tv .tvdsub{font-size:clamp(10px,1.35vh,19px);color:var(--cos-mute);letter-spacing:.06em;margin-top:.2em}
.cosb.tv .tvdtrack{position:relative;height:100%;box-sizing:border-box;border-radius:clamp(12px,1.6vh,22px);
  background:repeating-linear-gradient(90deg,rgba(255,255,255,.055) 0,rgba(255,255,255,.055) 1px,transparent 1px,transparent calc(100%/var(--hrs,11))),
    repeating-linear-gradient(90deg,rgba(255,255,255,.018) 0,rgba(255,255,255,.018) calc(100%/var(--hrs,11)),transparent calc(100%/var(--hrs,11)),transparent calc(200%/var(--hrs,11)));
  box-shadow:inset 0 0 0 1px rgba(255,255,255,.05)}
.cosb.tv .tvdpast{position:absolute;top:0;bottom:0;left:calc(var(--lab) + var(--g));right:0;pointer-events:none;z-index:1}
.cosb.tv .tvdpast::before{content:"";position:absolute;top:0;bottom:0;left:0;width:var(--x);background:linear-gradient(90deg,rgba(6,8,12,.05),rgba(6,8,12,.32));border-radius:clamp(12px,1.6vh,22px) 0 0 clamp(12px,1.6vh,22px)}
.cosb.tv .tvdjob{position:absolute;min-width:6px;box-sizing:border-box;border-radius:clamp(10px,1.3vh,18px);overflow:hidden;display:flex;flex-direction:column;justify-content:flex-start;
  padding:.65em .8em .65em 1em;color:var(--cos-ink);font-size:clamp(11px,1.6vh,23px);line-height:1.2;z-index:2;container-type:inline-size;
  background:linear-gradient(180deg,rgba(38,45,58,.96),rgba(24,29,38,.96));border:1px solid rgba(216,191,138,.22);box-shadow:0 6px 18px rgba(0,0,0,.3)}
.cosb.tv .tvdjob::before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:var(--cos-lux-soft)}
.cosb.tv .tvdjob b{font-family:var(--display);font-weight:800;font-size:1.05em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cosb.tv .tvdjob span{color:var(--cos-lux);font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:.82em;letter-spacing:.02em;margin-top:.2em}
.cosb.tv .tvdjob em{font-style:italic;color:var(--cos-mute);font-size:.82em;margin-top:.45em;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;white-space:normal}
.cosb.tv .tvdjob.st-now{background:linear-gradient(160deg,#f1dcab,#d8bf8a 55%,#b99a5c);color:var(--cos-gold-button-ink);border-color:transparent;box-shadow:0 10px 30px rgba(216,191,138,.28),inset 0 1px 0 rgba(255,255,255,.5)}
.cosb.tv .tvdjob.st-now::before{background:rgba(27,20,8,.35)}
.cosb.tv .tvdjob.st-now span{color:rgba(27,20,8,.78)}
.cosb.tv .tvdjob.st-now em{color:rgba(27,20,8,.68)}
.cosb.tv .tvdjob.st-done,.cosb.tv .tvdjob.st-off{opacity:.42;filter:saturate(.6);box-shadow:none}
.cosb.tv .tvdjob.st-done::before,.cosb.tv .tvdjob.st-off::before{background:rgba(255,255,255,.18)}
.cosb.tv .tvdjob.st-late{border-style:dashed}
.cosb.tv .tvdjob i{display:none;font-style:normal;font-weight:800;text-align:center}
.cosb.tv .tvdjob.packed em{display:none}
@container (max-width:70px){.cosb.tv .tvdjob b{display:none!important}.cosb.tv .tvdjob i{display:block}.cosb.tv .tvdjob{padding:.4em .2em .4em .35em}}
@container (max-width:120px){.cosb.tv .tvdjob span,.cosb.tv .tvdjob em{display:none}.cosb.tv .tvdjob b{white-space:normal;font-size:.86em;line-height:1.1;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical}}
.cosb.tv .tvdnow{position:absolute;top:0;bottom:0;left:calc(var(--lab) + var(--g));right:0;pointer-events:none;z-index:3}
.cosb.tv .tvdnow::before{content:"";position:absolute;top:-6px;bottom:0;left:var(--x);width:2px;margin-left:-1px;background:linear-gradient(180deg,#f1dcab,rgba(216,191,138,.15));box-shadow:0 0 16px rgba(216,191,138,.6)}
.cosb.tv .tvdnow::after{content:"";position:absolute;top:-10px;left:var(--x);width:10px;height:10px;margin-left:-5px;border-radius:50%;background:#f1dcab;box-shadow:0 0 0 4px rgba(216,191,138,.2),0 0 14px rgba(216,191,138,.7)}
.cosb.tv .tvdnowrow{display:grid;grid-template-columns:var(--lab) minmax(0,1fr);gap:var(--g);height:clamp(20px,2.8vh,38px)}
.cosb.tv .tvdnowlab{position:relative}
.cosb.tv .tvdnowlab span{position:absolute;top:0;transform:translateX(-50%);z-index:4;background:var(--cos-gold-button);color:var(--cos-gold-button-ink);font-weight:800;font-size:clamp(10px,1.4vh,20px);letter-spacing:.06em;padding:.25em .8em;border-radius:999px;white-space:nowrap;box-shadow:0 4px 14px rgba(216,191,138,.3)}
.cosb.tv .tvdall{color:var(--cos-mute);font-size:clamp(12px,1.6vh,22px)}
.cosb.tv .tvdall b{color:var(--cos-lux)}
.cosb.tv .tvdold{color:var(--cos-lux-strong);font-style:italic}
.cosb.tv .tvrow.tvcount .pill{color:var(--tx2);background:transparent;border-color:var(--line2)}
.tvset{position:fixed;inset:0;z-index:30;display:grid;place-items:center;background:rgba(0,0,0,.62);padding:3vh 3vw}
.tvset[hidden]{display:none}
.tvsetin{width:min(640px,100%);max-height:100%;overflow:auto;background:var(--s1);border:1px solid var(--line2);border-radius:18px;padding:22px 24px;color:var(--tx);font-size:17px}
.tvsetin h2{margin:0 0 6px;font-family:var(--display);font-weight:800;font-size:26px}
.tvsethelp{margin:0 0 14px;color:var(--tx2);font-size:15px;line-height:1.4}
.tvsetrow{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:8px;align-items:center;padding:8px 0;border-top:1px solid var(--line)}
.tvsetrow label{display:flex;align-items:center;gap:12px;font-weight:750;font-size:19px;min-height:48px;cursor:pointer}
.tvsetrow input[type=checkbox]{width:26px;height:26px;flex:none;accent-color:var(--cos-lux,#c9a45c)}
.tvsetin button{min-height:48px;border:1px solid var(--line2);border-radius:12px;padding:10px 14px;font-weight:750;font-size:15px;background:var(--s2);color:var(--tx);cursor:pointer}
.tvsetin button[disabled]{opacity:.35;cursor:default}
.tvsetsec{display:grid;grid-template-columns:minmax(0,1fr) 110px;gap:12px;align-items:center;padding:14px 0 6px;border-top:1px solid var(--line);font-weight:750}
.tvsetsec input{min-height:48px;border:1px solid var(--line2);border-radius:12px;padding:8px 12px;font-size:20px;font-weight:800;background:var(--s2);color:var(--tx);width:100%}
.tvsetend{display:flex;justify-content:flex-end;padding-top:12px}
.tvsetin .tvsetdone{min-width:140px;font-size:17px}
`;
/* Punch list cards. Final layout and action colors are shared with the board theme. */
const DOWN_CSS = `
/* Alerts tab (6 Dec 2026): a decision list. One sentence, cards that need you, the rest folded away. */
#dnBody{display:flex;flex-direction:column;gap:14px;padding-bottom:28px;max-width:820px}
.dnhead{padding:4px 2px 2px}
.dnmode{display:inline-flex;align-items:center;gap:8px;font-size:12.5px;font-weight:650;letter-spacing:.04em;text-transform:uppercase;color:var(--cos-lux,#d9c08c)}
.dnmode i{width:8px;height:8px;border-radius:50%;background:var(--cos-lux,#d9c08c);box-shadow:0 0 0 4px color-mix(in srgb,var(--cos-lux,#d9c08c) 18%,transparent)}
.dnmode.dn-live{color:var(--up)}.dnmode.dn-live i{background:var(--up)}
.dnmode.dn-off{color:var(--unk)}.dnmode.dn-off i{background:var(--unk)}
.dnh{font-family:var(--display);font-weight:800;font-size:30px;line-height:1.1;letter-spacing:-.01em;margin:10px 0 12px;color:var(--tx)}
.dnstats{display:flex;flex-wrap:wrap;gap:6px 18px;font-size:14px;color:var(--tx2)}
.dnstat{display:inline-flex;align-items:baseline;gap:6px}
.dnstat b{font-family:var(--display);font-weight:800;font-size:20px;color:var(--c);font-variant-numeric:tabular-nums}
.dnstat.zero b{color:var(--tx3)}
.dncards{display:grid;gap:12px}
@media (min-width:760px){.dncards{grid-template-columns:repeat(2,minmax(0,1fr))}}
.dncard{position:relative;background:var(--cos-card,var(--s1));border:1px solid var(--line);border-radius:16px;padding:14px 16px 15px;box-shadow:var(--cos-card-edge,none);overflow:hidden}
.dncard::before{content:"";position:absolute;inset:0 auto 0 0;width:4px;background:var(--c)}
.dncard.t-bad{--c:var(--down)}.dncard.t-warn{--c:var(--warn)}.dncard.t-info{--c:#5b7fb3}
.dntop{display:flex;justify-content:space-between;align-items:center;gap:10px}
.dntag{font-size:12px;font-weight:750;letter-spacing:.06em;text-transform:uppercase;color:var(--c)}
.dnrestart{margin:6px 0 0;font-size:14px;line-height:1.4;color:var(--tx);opacity:.9;padding-left:22px;position:relative}
.dnrestart::before{content:"";position:absolute;left:0;top:2px;width:15px;height:15px;background:currentColor;-webkit-mask:var(--rsi) center/contain no-repeat;mask:var(--rsi) center/contain no-repeat;--rsi:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 12a8 8 0 1 1-2.6-5.9'/%3E%3Cpath d='M20 4v5h-5'/%3E%3C/svg%3E")}
.dncard h3{font-family:var(--display);font-weight:800;font-size:21px;line-height:1.15;margin:6px 0 2px;color:var(--tx);overflow-wrap:anywhere}
.dnsite{margin:0;font-size:13.5px;color:var(--tx3);overflow-wrap:anywhere}
.dnwhat{margin:10px 0 0;font-size:14.5px;color:var(--tx2);line-height:1.45}
.dntodo{margin:10px 0 0;padding:10px 12px;border-radius:12px;background:color-mix(in srgb,var(--c) 10%,transparent);font-size:15px;line-height:1.4;color:var(--tx)}
.dntodo b{color:var(--c)}
.dnto{margin:8px 0 0;font-size:12.5px;color:var(--tx3);overflow-wrap:anywhere}
.dnopen{background:var(--cos-gold-button,var(--brand));color:var(--cos-gold-button-ink,#fff);border:0;border-radius:10px;padding:7px 14px;font-weight:700;font-size:14px}
.dnchips{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.dnclear{display:flex;flex-direction:column;gap:4px;background:var(--cos-card,var(--s1));border:1px solid var(--line);border-left:4px solid var(--up);border-radius:16px;padding:16px}
.dnclear b{font-family:var(--display);font-size:20px;color:var(--up)}.dnclear span{color:var(--tx2)}
.dnfold{background:var(--s1);border:1px solid var(--line);border-radius:14px;padding:0 14px}
.dnfold summary{display:flex;justify-content:space-between;align-items:center;cursor:pointer;list-style:none;padding:13px 0;font-weight:650;color:var(--tx2)}
.dnfold summary::-webkit-details-marker{display:none}
.dnfold summary::after{content:"";width:8px;height:8px;border-right:2px solid var(--tx3);border-bottom:2px solid var(--tx3);transform:rotate(45deg);margin-left:12px;transition:transform .15s}
.dnfold[open] summary::after{transform:rotate(225deg)}
.dnfold summary b{margin-left:auto;font-family:var(--display);color:var(--tx3);font-weight:750}
.dnfold .note{margin:0 0 10px}
.dnlist{display:flex;flex-direction:column;gap:6px;padding-bottom:12px}
.dnrow2{display:flex;flex-direction:column;gap:2px;text-align:left;background:var(--s2);border:1px solid var(--line);border-radius:10px;padding:9px 12px;color:inherit;font-family:inherit}
.dnrow2 b{font-weight:700;font-size:15px}.dnrow2 span{font-size:13px;color:var(--tx3);overflow-wrap:anywhere}
.dnfoot{font-size:12.5px;color:var(--tx3);margin:2px}
.cosb.wide .top .tabs{flex:1 1 auto;min-width:0;display:flex;flex-wrap:wrap;gap:6px}
`;
const FIX_CSS = `
.fixc{background:var(--s1);border:1px solid var(--line);border-left:6px solid var(--c,var(--line2));border-radius:var(--rad);padding:14px 14px 12px;display:grid;gap:8px}
.fixc .fhead{display:flex;justify-content:space-between;align-items:flex-start;gap:10px}
.fixc .fname{font-weight:800;font-size:17px;background:transparent;border:0;padding:0;color:var(--tx);text-align:left;cursor:pointer}
.fixc .fname[disabled]{cursor:default}
.fixc .fwhat{font-size:15.5px;line-height:1.4}
#viewPunch > #punchTop:last-child{margin-top:16px}
.fixc .fnote{font-size:14px;line-height:1.4;color:var(--cos-lux,#d8c08a);margin-top:4px}
.fixc .fwhere{font-size:13.5px;color:var(--tx2)}.fixc .fwhere b{color:var(--tx)}.fixc .fwhere a{color:inherit}
.fixc ol{margin:0;padding-left:20px;font-size:14.5px;line-height:1.45}
.fixc .frow{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.fixc .fgo{min-height:48px;min-width:150px;border:0;border-radius:12px;padding:12px 18px;font-weight:800;font-size:16px;background:#c8102e;color:#fff;cursor:pointer}
.fixc .fgo[disabled]{opacity:.55;cursor:default}
.fixc .fopen{min-height:48px;border:1px solid var(--line2);border-radius:12px;padding:12px 14px;font-weight:700;font-size:14.5px;background:var(--s2);color:var(--tx);cursor:pointer}
.fixc .fsaid{font-size:14.5px;font-weight:700;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,.05)}
.fixc .fsaid.up{color:#2ecc71}.fixc .fsaid.down{color:#ff6b6b}.fixc .fsaid.work{color:#ffcf66}
.fixtop{display:flex;gap:10px;flex-wrap:wrap;margin:0 0 10px}.fixtop .note{margin:0}
.fixdone{font-size:13.5px;color:var(--tx2);padding:6px 2px;border-top:1px solid var(--line)}
`;
const VENDOR_CSS = `
/* Keep headings and form fields aligned clear of the stripe inside the card. */
#venBox.fold>:not(summary){margin-inline:15px;min-width:0;overflow-wrap:anywhere}
#cosb #panel #venBox>summary :is(.ft,.fl){min-width:0;white-space:normal;overflow-wrap:anywhere;line-height:1.3}
#venBox .vlabel{margin-block:12px 6px;font-weight:800;font-size:13px;line-height:1.4;letter-spacing:.04em;text-transform:uppercase;text-wrap:balance;color:var(--tx2)}
#venBox .vinfo{display:grid;grid-template-columns:minmax(0,1fr);gap:4px;margin-block:10px;padding:12px;border:1px solid var(--line2);border-radius:12px}
#venBox .vinfo small{color:var(--tx2);font-size:14px}
#venBox .kv dd,#venBox .note{overflow-wrap:anywhere;min-width:0}
#venBox :is(.vbtn,.lk,.vhead>b,.vsec>summary>span){min-width:0;max-width:100%;white-space:normal;overflow-wrap:anywhere}
.ven .vbtns{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(170px,100%),1fr));gap:8px}
.ven .vbtn{min-height:52px;border:0;border-radius:12px;padding:12px 14px;font-weight:800;font-size:15.5px;background:var(--s2);color:var(--tx);box-shadow:inset 0 0 0 1px var(--line2);cursor:pointer}
.ven .vbtn.vsend{background:#c8102e;color:#fff;box-shadow:none}
.ven .cmbody{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;font-size:14.5px;line-height:1.45;margin:10px 0;padding:12px;border-radius:12px;background:var(--bg2);box-shadow:inset 0 0 0 1px var(--line2);max-height:340px;overflow:auto}
.diag .cmgo{display:block;width:100%;margin-top:12px;min-height:50px;border:0;border-radius:12px;font:inherit;font-weight:800;font-size:16px;cursor:pointer;color:#1b1406;background:linear-gradient(180deg,#f3dfb0,#cfae6a)}
.ven .vbtn.alt{background:transparent}
.ven .vbtn:disabled{opacity:.5}
.ven .vhead{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;font-size:16px}
.ven .mgfield{display:flex;flex-direction:column;gap:4px;margin:10px 0;font-weight:700}
.ven .vsec{border:1px solid var(--line2);border-radius:12px;margin:10px 0;padding:0 12px;background:var(--bg2)}
.ven .vsec>summary{display:flex;justify-content:space-between;gap:8px;align-items:center;min-height:52px;font-weight:800;font-size:15.5px;cursor:pointer;list-style:none}
.ven .vsec>summary::-webkit-details-marker{display:none}
.ven .vsec[open]>summary{border-bottom:1px solid var(--line2);margin-bottom:6px}
.ven .vcount{font-size:13px;font-weight:800;color:var(--tx2)}
.ven select.tin{min-height:44px}
.ven .vdays{display:grid;grid-template-columns:minmax(84px,1.1fr) repeat(3,minmax(0,1fr));gap:6px;align-items:center;margin:10px 0;font-size:14px}
.ven .vdays .tin{min-width:0;padding-inline:5px}
.ven .vdays b{font-size:12px;text-transform:uppercase;color:var(--tx2)}
.ven .vday{font-weight:700}
.ven .vcam{border:1px solid var(--line2);border-radius:10px;padding:10px;margin:10px 0;display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:0 10px}
.ven .vcam>b{grid-column:1/-1}
.ven .vcam .mgfield{margin:6px 0}
@media (max-width:520px){.ven .vdays{grid-template-columns:repeat(3,minmax(0,1fr))}.ven .vdays b:first-child,.ven .vday{grid-column:1/-1}.ven .vdays b:first-child{display:none}}
.ven .vmail{white-space:pre-wrap;font:13.5px/1.5 ui-monospace,Menlo,monospace;background:var(--bg2);border:1px solid var(--line2);border-radius:10px;padding:12px;margin:10px 0;overflow-wrap:anywhere}
`;
const RESPONSIVE_BOARD_CSS = `
.mg-phone-flow.box{background:var(--manager-card,var(--cos-card));border-color:var(--manager-edge,var(--line));color:var(--manager-title,var(--cos-ink))}
.mg-phone-flow .mg-phone-list{display:grid;gap:10px}
.mg-phone-flow :is(h3,.mgfield,p){color:var(--manager-title,var(--cos-ink))}
.mg-phone-flow :is(.lk,.tin){background:var(--manager-card,var(--s1));border-color:var(--manager-edge,var(--line));color:var(--manager-title,var(--cos-ink))}
.mg-phone-flow .mg-phone-option small{color:var(--manager-status,var(--cos-mute))}
.mg-phone-flow :is(button,input,textarea):focus-visible{outline:3px solid var(--manager-focus,var(--cos-lux));outline-offset:2px}

.mg-phone-flow h3{font-size:1.35rem;line-height:1.25;text-transform:none;letter-spacing:normal;margin-bottom:16px}
.mg-phone-flow .mg-phone-option{display:grid;align-content:center;gap:4px;text-align:left;min-height:62px;width:100%;padding:12px 16px;overflow-wrap:anywhere}
.mg-phone-flow .mg-phone-option small{font-weight:400}
.mg-phone-flow .mgfield{display:grid;gap:6px}
.mg-phone-flow .tin{width:100%;box-sizing:border-box;min-height:48px}

#inventoryLine{grid-area:mode;min-width:0}
#inventoryBar:not([hidden]){display:flex;flex-wrap:wrap;grid-column:1/-1;gap:6px 10px;align-items:center;min-width:0;font-size:14px;font-weight:650}
#inventoryNote{flex:1 1 205px;color:var(--tx2);line-height:1.35;overflow-wrap:anywhere}
#inventoryNote[data-tone="warn"]{color:#ffd489}
#inventoryNote[data-tone="checked"]{color:#7fe2bc}
#inventoryBar button{border:1px solid #526179;border-radius:9px;min-height:42px;padding:7px 12px;font:inherit;cursor:pointer}
#inventoryBar #forceInventory{background:#e8c884;color:#111a27;border-color:#e8c884;font-weight:800}
#inventoryBar #inventoryReview{color:#ffda90;background:#252331;border-color:#86683a}
#inventoryBar button:disabled{opacity:.65;cursor:wait}
#inventoryBar button:focus-visible{outline:2px solid white;outline-offset:2px}
@media (max-width:540px){#inventoryNote{flex-basis:100%}#inventoryBar button{flex:auto}}
/* One grid gives field, camera, and shop count buttons the same footprint. */
.cosb:not(.tv) #kpi{
  --count-height:92px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));
  grid-auto-flow:row;gap:8px;margin-bottom:12px
}
.cosb.mid:not(.tv) #kpi,.cosb.wide:not(.tv) #kpi{grid-template-columns:repeat(5,minmax(0,1fr))}
.cosb.wide:not(.tv) #kpi{--count-height:86px;margin-bottom:0}
.cosb:not(.tv) #kpi :is(#fieldHeadline,#tiles,#shoprow){display:contents}
.cosb:not(.tv) #kpi #provNote{grid-column:1/-1;order:-2;margin:0}
.cosb:not(.tv) #kpi .fleet-health-label{grid-column:1/-1;order:-1;margin:0;color:#c7d5e9;font-size:13px}
.cosb.mid:not(.tv) #kpi .fleet-health-label,.cosb.wide:not(.tv) #kpi .fleet-health-label{grid-column:2/-1}
.cosb:not(.tv) #kpi :is(.field-total,.tile,.mini){
  box-sizing:border-box;width:100%;height:var(--count-height);min-width:0;min-height:0;
  display:flex;flex-direction:column;align-items:flex-start;justify-content:flex-start;gap:4px;
  padding:10px 11px 8px;text-align:left
}
.cosb:not(.tv) #kpi :is(.field-total strong,.tile .num,.mini b){
  order:-1;font-size:30px;line-height:1.05;font-variant-numeric:tabular-nums;
  letter-spacing:-.02em;font-family:var(--display);padding-right:15px
}
.cosb:not(.tv) #kpi :is(.field-total b,.tile .lab,.mini .lab){
  font-size:13px;font-weight:780;line-height:1.15;white-space:normal;overflow-wrap:normal
}
.cosb:not(.tv) #kpi .field-total span{gap:2px}
.cosb:not(.tv) #kpi .field-total small{font-size:11px;line-height:1.1}
.cosb:not(.tv) #kpi .mini .lab{color:var(--tx2)}
.cosb.wide:not(.tv) #viewBoard{
  grid-template-columns:minmax(0,1fr) minmax(245px,39%);
  grid-template-rows:auto auto minmax(0,1fr);gap:8px 16px
}
.cosb.wide:not(.tv) #boardSide{width:auto;min-width:0;min-height:0}
.cosb.wide:not(.tv) #boardSide #mapGo{flex-wrap:wrap;overflow:visible}
.cosb.wide:not(.tv) #boardSide .mapwrap{max-width:100%;align-self:center}
.cosb.wide:not(.tv) #boardList .controls{flex-wrap:wrap;gap:6px 10px;padding-top:2px}
.cosb.wide:not(.tv) #boardList #fam{max-width:100%;flex-wrap:wrap}
.cosb.wide:not(.tv) #boardList .search{flex:1 1 208px;min-width:0}
.cosb.wide:not(.tv) #boardList #list .row .name{font-weight:820}
.cosb.wide:not(.tv) #boardList #list .row .sub{color:#c7d6e9}
.cosb.wide:not(.roomy):not(.tv) #list .row{
  grid-template-columns:minmax(110px,135px) minmax(0,1fr) auto;gap:2px 8px;padding:8px 10px
}
.cosb.wide:not(.roomy):not(.tv) #list .row .name{font-size:17px}
.cosb.wide:not(.roomy):not(.tv) #list .row .sub{grid-column:2;grid-row:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cosb.wide:not(.roomy):not(.tv) #list .row .side{grid-column:3;grid-row:1;font-size:17px}
.cosb.wide:not(.roomy):not(.tv) #list .row .seen{grid-row:2}
.cosb.wide:not(.roomy):not(.tv) #list .row .read{grid-row:3}
.cosb.wide:not(.roomy):not(.tv) .panel{width:min(440px,46vw)}
.cosb.wide:not(.tv) .top .wrap{display:flex;flex-wrap:wrap;align-items:center;gap:10px 12px}
.cosb.wide:not(.tv) .top .tab{white-space:nowrap;min-width:0}
.cosb.wide:not(.tv) .top .topbtns{display:inline-flex;align-items:center;gap:8px;margin-left:auto;flex:0 0 auto;align-self:center;padding-left:12px;border-left:1px solid var(--cos-lux-soft,#2b3a4e)}
.cosb.wide:not(.tv) .top .topbtns .tvgo,.cosb.wide:not(.tv) .top .topbtns #fwActivity{padding:7px 12px;font-size:13px}
@media (max-height:560px){
  .cosb.wide:not(.tv) #viewBoard{overflow-y:auto;grid-template-rows:auto auto minmax(250px,1fr)}
}

@media (max-width:619px){
  .tabs{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px;overflow:visible}
  .tabs .tab{min-width:0;min-height:44px;padding:6px 2px;font-size:clamp(10px,3.2vw,14px);line-height:1.15;white-space:normal;overflow-wrap:anywhere}
}
`;
/* Field stands: a round pin like the others, in a purple of their own that is none of the camera states. */
const STAND_CSS = `
#mapNote .mapkey summary{cursor:pointer;list-style-position:inside}
#mapNote .mapkey summary:focus-visible{outline:2px solid #fff;outline-offset:2px;border-radius:6px}
#mapNote .mapkeytext{display:block;margin-top:6px}
:host{--stand:#b794f6}
.s-stand{--c:var(--stand)}
.dot.s-stand,.chip .dot.s-stand{border-radius:2px}
.pin circle.standpin{stroke:#060a11;stroke-width:2}
.pin circle.standbadge{fill:var(--stand);stroke:#060a11;stroke-width:1.5}
`;
const style = document.createElement('style'); style.textContent = CAMERA_EVIDENCE_CSS + BOARD_CSS + ROUTER_CSS + FIX_CSS + DOWN_CSS + VENDOR_CSS + CARD_CSS + COS_BOARD_THEME_CSS + FLEET_FOCUS_CSS + CAMERA_CARD_PARITY_CSS + RESPONSIVE_BOARD_CSS + TV_SCREENS_CSS + STAND_CSS + DESK_CSS + CAMSET_CSS + MATCH_CSS + FW_CSS + RECHECK_CSS + RESET_CSS + FOOT_CSS + SD_CSS + WALL_CSS + BOLD_CSS + SCHEDULE_CSS;
const frame = document.createElement('template'); frame.innerHTML = SHELL;
root.append(style, frame.content);
const cleanups=[];
cleanups.push(boldHeads(root));
const onWin=(type,fn,opt)=>{ window.addEventListener(type,fn,opt); cleanups.push(()=>window.removeEventListener(type,fn,opt)); };
const onDoc=(type,fn,opt)=>{ document.addEventListener(type,fn,opt); cleanups.push(()=>document.removeEventListener(type,fn,opt)); };

style.textContent += `
#mgBack,#mgHome {min-height:44px;margin:.4rem 0 .7rem}
.row .plan{grid-column:1/-1;min-width:0;white-space:normal;overflow-wrap:anywhere;font-size:13px;line-height:1.4;color:var(--tx2);margin-top:4px;padding:6px 9px;border-radius:8px;background:rgba(255,255,255,.045);border-left:3px solid var(--cos-lux,#d8b46a)}
.row .plan b{color:var(--tx);font-weight:650}
#cosb.wide .row .plan,#cosb.mid .row .plan{margin-top:1px;padding:0 0 0 8px;background:none;border-radius:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.3}
.dnplan{margin:6px 0 0;font-size:13px;line-height:1.4;color:var(--tx2);padding:6px 9px;border-radius:8px;background:rgba(255,255,255,.045);border-left:3px solid var(--cos-lux,#d8b46a)}
@media ${MANAGER_PHONE_MEDIA} {
  .cosb:has(#viewManager:not([hidden]) #mgBack:not([hidden])) > .top,
  .cosb:has(#viewManager:not([hidden]) #mgBack:not([hidden])) > .asof,
  .cosb:has(#viewManager:not([hidden]) #mgBack:not([hidden])) > main > .tabs {display:none!important}
}
#mgEdit.mgphoneedit {display:grid;gap:.7rem}
#mgEdit.mgphoneedit button {min-height:48px;width:100%;text-align:left}
#mgEdit.mgphoneedit h3 {font-size:1.2rem;text-transform:none;letter-spacing:0}
#viewManager > [hidden] {display:none!important}
`;
/* ---------- settings ---------- */
const VCC_STALE_MIN = 45;                          // board reading older than this = stale banner
const TZ = "America/Chicago";
/* ---------- state ---------- */
/** When the board was last opened or brought back on screen; the mHelp catch-up runs from here. */
let BOARD_SHOWN_AT = Date.now();
const MH_CATCH_UP_MS = 2 * 60 * 1000;
try { document.addEventListener("visibilitychange", () => { if(!document.hidden) BOARD_SHOWN_AT = Date.now(); }); } catch { /* no document: nothing to watch */ }
const S = { meta:null, units:[], edits:{}, filter:"down", fam:"all", q:"", view:"board", openId:null, section:null, form:null,
            db:null, user:null, mcp:null, uid:null, canWrite:null, feedNote:"", editsReady:false, busy:false,
            mh:null, pdone:{}, psec:"fix", pins0:null, checks:{}, tc:null, tcOpen:false, chk:null };
/* One count. A device that had picked a way of counting forgets it. */
try{ localStorage.removeItem("cos-count-mode"); }catch(_){}
const $ = id => root.getElementById(id);

function h(tag, attrs, ...kids){
  const e = document.createElement(tag);
  if(attrs) for(const [k,v] of Object.entries(attrs)){
    if(v==null || v===false) continue;
    if(k==="class") e.className = v; else if(k==="text") e.textContent = v;
    else if(k.startsWith("on")) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v===true ? "" : v);
  }
  for(const kid of kids.flat()){ if(kid==null || kid===false) continue; e.append(kid.nodeType ? kid : document.createTextNode(String(kid))); }
  return e;
}
const fmtDay = new Intl.DateTimeFormat("en-US",{weekday:"short",hour:"numeric",minute:"2-digit",timeZone:TZ});
const fmtDate = new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZone:TZ});
function when(sec){ if(!sec) return ""; const d=new Date(sec*1000); return (Date.now()-d.getTime() < 6*864e5 ? fmtDay : fmtDate).format(d); }
function ago(sec, nowSec){ const m=Math.max(0,Math.round(((nowSec||Date.now()/1000)-sec)/60)); if(m<60) return m+" min"; const hr=Math.round(m/60); if(hr<48) return hr+" h"; return Math.round(hr/24)+" days"; }
let toastTimer=null;
function toast(msg, keep){ const t=$("toast"); t.textContent=msg; t.classList.add("show"); clearTimeout(toastTimer); toastTimer=setTimeout(()=>t.classList.remove("show"), keep||7000); }

function unitId(k){ let x=5381; for(let i=0;i<k.length;i++) x=((x*33)^k.charCodeAt(i))>>>0; return (k.replace(/[^A-Za-z0-9]+/g,"_").replace(/^_+|_+$/g,"").slice(0,60)||"unit")+"~"+x.toString(36); }
function typeOf(k,s){ const K=k.toUpperCase();
  if(s==="r") return "Recon II";
  if(/^SNIPER ALIBI/.test(K)) return "Sniper (Alibi)";
  if(/^SNIPER [24] \d/.test(K)) return "Sniper "+K.charAt(7);
  if(/^SNIPER/.test(K)) return "Sniper";
  if(/^CAM ?V/.test(K)) return "CAM V";
  if(/^SS HYBRID/.test(K)) return "SS Hybrid";
  if(/^SOLAR ?SPOTTER|^SS ?\d/.test(K)) return "Solar Spotter";
  if(/^SPOTTER/.test(K)) return "Spotter";
  if(/^RANGER/.test(K)) return "Ranger";
  if(/^HELIOS/.test(K)) return "Helios";
  return "Other"; }
function nameOf(k,s){
  if(s==="r"){ const m=k.match(/^RII[- ]?0*(\d+)/i); return m ? "RII-"+m[1].padStart(3,"0") : k; }
  const pairs=[[/^SOLAR ?SPOTTER\s*/i,"Solar Spotter "],[/^SS HYBRID\s*/i,"SS Hybrid "],[/^SPOTTER NVR\s*/i,"Spotter NVR "],[/^SPOTTER\s*/i,"Spotter "],
    [/^RANGER\s*/i,"Ranger "],[/^HELIOS\s*/i,"Helios "],[/^SNIPER ALIBI\s*/i,"Sniper Alibi "],[/^SNIPER\s*/i,"Sniper "],[/^CAM ?V\s*/i,"CAM V "]];
  for(const [re,rep] of pairs) if(re.test(k)) return k.replace(re,rep).trim();
  return k; }
function famOfCat(c){ if(/^Spotter/.test(c)) return "SP"; if(c==="Solar Spotter") return "SS"; if(c==="Sniper 4") return "S4"; if(/^Thermal/.test(c)) return "TH"; if(/^Radar/.test(c)) return "RD";
  if(/^Sniper/.test(c)) return "SN"; if(c==="CAM-V") return "CV"; if(c==="Recon II") return "RC"; if(/^RANGER/i.test(c)) return "RG"; if(/^Helios/.test(c)) return "HE"; return c; }
/* Product IDs are the only identity link. A shared name or number is never proof, even
   within a camera family. Hold an ID if either source claims it more than once. */
const productId = (id: unknown) => typeof id==="string" && /^[1-9][0-9]{0,14}$/.test(id) ? id : "";
function reconcile(vs, mh){
  const out={ match:{}, items:[], mhOnly:[], claims:new Map<string,number>(), duplicateIds:new Set<string>() };
  const byId=new Map<string,any[]>();
  for(const v of vs){ const pid=productId(v.u.pid); if(pid) out.claims.set(pid,(out.claims.get(pid)||0)+1); }
  if(!mh) return out;
  const supportIds=new Set<string>();
  for(const r of [...(mh.fieldSupport||[]), ...(mh.shopSupport||[])]){
    const pid=productId(r.id);
    if(!pid) continue;
    if(supportIds.has(pid)) out.duplicateIds.add(pid);
    supportIds.add(pid);
  }
  for(const r of mh.recs){ const pid=productId(r.id); if(!pid) continue;
    const records=byId.get(pid)||[]; records.push(r); byId.set(pid,records);
    if(records.length>1 || supportIds.has(pid)) out.duplicateIds.add(pid);
  }
  const used=new Set();
  const sorted=vs.slice().sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));
  const pl=p=>p==="field"?"Field":"Shop";
  for(const v of sorted){
    const pid=productId(v.u.pid), records=byId.get(pid)||[];
    const r=records.length===1 && !out.duplicateIds.has(pid) && out.claims.get(pid)===1 ? records[0] : null;
    if(r){
      used.add(r); out.match[v.id]={rec:r};
      if(v.place!==r.place) out.items.push({ id:"place~"+v.id, sec:"place", fixed:!!v.hand.place, unit:v.id, name:v.name, st:v.status,
        text:[["mHelp: ",pl(r.place)+(r.cust?" at "+r.cust:"")],[SRC(v)+": ",pl(v.place)+(v.site?" at "+v.site:"")]] });
      else if(normName(v.name)!==normName(r.label)) out.items.push({ id:"name~"+v.id, sec:"name", fixed:!!v.hand.name, unit:v.id, name:v.name, st:v.status,
        text:[["mHelp: ",r.label+" (A# "+r.id+")"],[SRC(v)+": ",v.name]] });
      /* Field units COS checks itself with no address saved: Unknown until someone enters the IP. */
      if((v.hand.place?v.place:r.place)==="field" && v.u.s==="a" && !v.ip)
        out.items.push({ id:"noip~"+v.id, sec:"noip", fixed:!!v.hand.ip, unit:v.id, name:v.name, st:v.status,
          text:[["COS: ","no IP address saved, so this unit has never been checked"],["What to do: ","open the unit and add the IP under Fix the record using Correct IP"]] });
    } else {
      v.identityHold=!pid ? "No A# linked in COS." : records.length || out.claims.get(pid)>1
        ? "A# "+pid+" is claimed by more than one record." : "A# "+pid+" is not in the current mHelp equipment list.";
      out.items.push({ id:"bd~"+v.id, sec:v.place==="field"?"bdField":"bdShop", unit:v.id, name:v.name, st:v.status,
        text:[[SRC(v)+": ",pl(v.place)+(v.site?" at "+v.site:"")+" · "+v.type],["Identity held: ",v.identityHold+" Not counted."]] });
    }
  }
  for(const pid of out.duplicateIds){
    out.items.push({ id:"mh-hold~"+pid, sec:"mhField", unit:null, name:"A# "+pid, st:null,
      text:[["mHelp: ","More than one row claims this A#."],["Identity held: ","Ask the Owner to confirm the correct mHelp record. Not counted or pinned."]] });
  }
  mh.recs.forEach(r=>{ if(!productId(r.id) || used.has(r) || out.duplicateIds.has(r.id)) return; out.mhOnly.push(r);
    if(r.place==="field" && notMonitored(r)) return;
    out.items.push({ id:"mh~"+r.id, sec:r.place==="field"?"mhField":"mhShop", unit:"mh~"+r.id, name:r.label, st:null, flag:r.flag,
      text:[["mHelp: ",pl(r.place)+(r.cust?" at "+r.cust:"")+" · "+r.cat+" · A# "+r.id],["Camera feed: ","no unique A# link"]] }); });
  return out;
}
const FAM = { v:"Alibi", a:"Avigilon", r:"Recon II", x:"Other" };
/* One count everywhere (James, 12 Dec 2026: "I need all numbers to match everywhere all the time"). The board tiles,
   the map chips, the TV board, the change log and the video wall all count units with this rule: a unit counts under its
   status, and an Unknown counts only when it is a field unit COS is meant to check (the board's own rule since Nov). */
const countable = (v:any) => v.status!=="unknown" || (v.place==="field" && (!v.mhOnly || (v.fam!=="Other" && !v.nm)));
function countsOf(vs:any[]){ const c:any={down:0,issues:0,up:0,unknown:0,shop:0,shopOnline:0,notin:0,excl:0,nm:0}; for(const v of vs) if(countable(v)) c[v.status]=(c[v.status]||0)+1; return c; }
const LABEL = { down:"Down", issues:"Camera issues", up:"Up", unknown:"Unknown", shop:"In shop", shopOnline:"Online in shop", notin:"Identity held", excl:"Not counted", nm:"Not monitored", stand:"Stand" };
/* Field equipment James says is not monitored (28 Nov 2026). It still counts in the field and sits on the map
   at its mHelp site, but it has no camera status, so it is never Unknown. Wall-E is the stand a Recon goes on;
   the two Spotters at David Weekley Sunfield are witness cameras that are watched but not monitored. */
const WITNESS_PIDS = { "1713914":"Spotter 052", "2036036":"Spotter 088" };
const notMonitored = r => r.cat==="Wall-E" || Object.prototype.hasOwnProperty.call(WITNESS_PIDS, String(r.id));
const SRC = v => v.hand && v.hand.place ? "COS, by hand" : v.u.s==="v" ? "Star4Live" : v.u.s==="a" ? "COS record" : "Recon cloud";
const ORDER = { down:0, issues:1, unknown:2, up:3, nm:3.5, stand:3.6, shopOnline:4, shop:5, notin:6, excl:7 };
/* James, 3 Dec 2026: stands assigned in the field go on the map and get a place of their own. mHelp keeps them in
   categories of their own, and a Stand (ST) is not a Solar Stand (SS), so each keeps its mHelp category. A stand has
   no cameras: it is never Down, Unknown or Up, and it never changes the colour of a camera pin it shares a site with. */
const STAND_CATS = { "Stand":"Stand", "Solar Stand 72":"Solar Stand", "Solar Pole 72":"Solar Pole", "Solar Skid 144":"Solar Skid" };
const isStandCat = c => Object.prototype.hasOwnProperty.call(STAND_CATS, c);
/* What a unit is called on its pill: a stand says which kind of stand it is. */
const stateWord = v => v.u?.pulseAt && v.status==="issues" ? "Online · Camera issues" : v.u?.pulseAt && v.status==="up" ? "Online" : v.stand ? STAND_CATS[v.type] : LABEL[v.status];
const fieldStands = () => S.mh ? (S.mh.fieldSupport || []).filter(r => r.place==="field" && isStandCat(r.cat) && !S.rec?.duplicateIds.has(r.id)) : [];

/* Turn one unit from the app's camera feed into what the board shows. Shop or field, and up or down, are the
   app's own calls: the same ones its shared count makes, so a tile here always equals the headline.
   What the provider says and what a person set by hand in COS are kept apart, so the unit page can show both. */
function view(u){
  const place = u.pl==="shop" ? "shop" : "field", site = u.st || "";
  const e = {}; if(u.hp) e.pin = {lat:u.hp[0],lng:u.hp[1]}; if((u.he||[]).includes("place")) e.place = place;
  const v = { u, id:u.id, k:u.k, fam:FAM[u.s]||"Other", type:typeOf(u.k,u.s), hand:{}, e };
  v.feedName = nameOf(u.k,u.s); v.name = u.nm || v.feedName;
  v.retired = false; v.feedPlace = u.fp || place; v.feedSite = u.fst!=null ? u.fst : site; v.feedIp = u.fip!=null ? u.fip : u.ip;
  for(const f of (u.he||[])) v.hand[f]=1;
  v.ip = u.ip; v.place = place; v.site = site; v.note = "";
  v.edited = Object.keys(v.hand).length>0;
  const unk = Math.max(0,u.n-u.on-u.off), fs = u.vd || "unknown";
  if(u.s==="a") v.last = u.on ? "online" : u.off ? "offline" : "";
  v.fs = fs; v.unk = unk; v.excl = !!u.x;
  v.why = fs!=="unknown" ? "" : u.s==="a" ? (u.ip ? "No fresh check of this unit's address." : "COS has no IP address saved for this unit, so there is nothing to check.") : u.s==="r" ? "The Recon cloud has no fresh reading for this unit." : "Star4Live has no fresh reading for every camera on this unit.";
  v.status = (v.excl && !S.mh) ? "excl" : place==="shop" ? (u.so ? "shopOnline" : "shop") : fs;
  v.side = (u.s==="a" || u.on+u.off===0) ? "" : (u.on+"/"+(u.on+u.off));
  return v;
}

/* ---------- drawing ---------- */
/* A unit that is in mHelp but has no camera record. It still counts, because mHelp is the official count. */
function pseudo(r, support = false){ const f=famOfCat(r.cat), place=r.place, nm = place==="field" && (support || notMonitored(r));
  const fam = ({SP:1,SS:1,RG:1,HE:1}[f]) ? "Alibi" : ({SN:1,S4:1,CV:1,TH:1,RD:1,RSU:1}[f]) ? "Avigilon" : (f==="RC"||f==="Recon") ? "Recon II" : "Other";
  return { id:"mh~"+r.id, k:r.label, name:r.label.replace(/\s*-?\s*DO NOT USE/i,"").trim(), fam, type:r.cat, place, site: place==="field" ? r.cust : "", ip:"", note:"", hand:{}, e:S.edits["mh~"+r.id]||{}, edited:false,
    mhOnly:true, nm, support, counted:true, rec:r, fs: nm ? "nm" : "unknown", status: nm ? "nm" : place==="field" ? "unknown" : "shop", side:"",
    why: support ? "This equipment has no camera health status." : nm ? (r.cat==="Wall-E" ? "Equipment that goes with a Recon. It has no cameras of its own, so there is nothing to check." : "A witness camera: watched, not monitored, so COS does not check it.")
      : "mHelp lists this unit. COS has no verified camera link for this A#, so the board cannot tell whether it is up.",
    u:{ s:"m", o:"", n:0, on:0, off:0, t:0, lo:0, ip:"", bad:"", pid:r.id, fl:r.flag==="D"?"x":"", rs:"", rt:0, ri:"", rp:"", rr:"", ro:0, rm:"" } }; }
/* A field stand from mHelp. It is its own state on the map and in the list, and stays not monitored everywhere else. */
function standView(r){ const v=pseudo(r,true); if(v.nm && isStandCat(r.cat)){ v.stand=true; v.status="stand"; v.why="A "+STAND_CATS[r.cat].toLowerCase()+". It has no cameras of its own, so there is nothing to check."; } return v; }
/* mHelp is the official count: a unit counts only if mHelp has it, and mHelp decides shop or field unless someone set it by hand here. */
const AVIG_PICTURE_MS=15*60000;
function avigPictureUp(v, now){
  if(v.u?.s!=="a" || v.fs!=="unknown" || v.place!=="field" || !Array.isArray(WALL.avigs)) return;
  const k=squash(v.k);
  let newest=0;
  for(const p of WALL.avigs){
    if(p.src!=="direct" || !p.url || squash(p.unit)!==k) continue;
    const t=Date.parse(p.at);
    if(Number.isFinite(t) && t<=now+60000 && t>newest) newest=t;
  }
  if(!newest || now-newest>AVIG_PICTURE_MS) return;
  v.fs="up"; v.side=""; v.picUp=newest; if(v.status==="unknown") v.status="up";
  v.why="The connection check missed once, but COS took a picture from this unit at "+when(Math.round(newest/1000))+", so its camera is working.";
}
function allViews(){
  // Always start from the untouched feed. A new provider pass retires the temporary recheck.
  S.dev=S.feedCameras;
  if(S.cc) for(const u of S.units){
    const list=S.feedCameras[u.k];
    if(u.s!=="v" || !u.pid || !list) continue;
    const checked=withPortIds(u.k,list,S.cc);
    if(checked===list) continue;
    if(S.dev===S.feedCameras) S.dev={...S.feedCameras};
    S.dev[u.k]=checked;
  }
  const vs = S.units.map(view), rec = reconcile(vs, S.mh); S.rec = rec;
  for(const [id,entry] of rechecks){
    const i=vs.findIndex(v=>v.id===id), v=vs[i], list=S.dev[v?.k]||[];
    if(!v || entry.pid!==v.u.pid || entry.ip!==v.u.ip || !matchingCheck(v.k,list,entry.read,v.u.t,Date.now())){
      rechecks.delete(id); continue;
    }
    const m=rec.match[id]?.rec;
    if(S.mh && (!m || m.review || m.flag || m.place!=="field")) continue;
    const next=checkedUnit(v.u,list,entry.read,Date.now());
    if(next){
      if(S.dev===S.feedCameras) S.dev={...S.feedCameras};
      S.dev[v.k]=next.cameras;
      vs[i]=view(next.unit);
    }
  }
  // Project exact fresh checks onto a copy. Monitoring and alert records remain independent.
  if(S.can && S.mh && pulses.size){
    const frames=new Map(), seen=new Set(), now=Date.now();
    for(const c of WALL.cams||[]){
      const p=pulses.get(c.id);
      if(!p) continue;
      if(seen.has(c.id)){ frames.delete(c.id); continue; }
      seen.add(c.id);
      if(c.ok && c.placement==="FIELD" && c.unit===p.unit && c.takenAt) frames.set(c.id,c.takenAt);
    }
    for(let i=0;i<vs.length;i++){
      const v=vs[i], m=rec.match[v.id]?.rec;
      if(!m || m.review || m.flag || m.place!=="field" || m.id!==v.u.pid || notMonitored(m) || rec.claims.get(m.id)!==1) continue;
      const next=pulseUnit(v.u,S.dev[v.k]||[],pulses,now,frames,PULSE_LAST_UP);
      if(!next) continue;
      if(S.dev===S.feedCameras) S.dev={...S.feedCameras};
      S.dev[v.k]=next.cameras;
      vs[i]=view(next.unit);
      if(vs[i].fs==="unknown") vs[i].why="Waiting for two fresh checks or a repeat outage confirmation.";
      vs[i].side=next.unit.on+"/"+next.unit.n;
    }
  }
  /* James, 20 Dec 2026 ("A"): at midnight CAM V 008, Sniper 193 and 324 read Unknown for 15 minutes on one missed
     connection check while their cameras had sent COS a picture 2 minutes before. A Sniper / CAM V with no current verdict
     reads Up when COS itself took a picture from one of its cameras in the last AVIG_PICTURE_MS. A unit really down sends
     no picture, and its second miss in a row (or a confirmed outage) is Down, which this never touches. */
  for(const v of vs) avigPictureUp(v, Date.now());
  if(S.mh){
    for(const v of vs){ const m=rec.match[v.id];
      if(m){ v.mh=m; v.counted=true;
        if(!v.hand.place && v.place!==m.rec.place){ v.srcDiff=true; v.place=m.rec.place; }
        if(!v.hand.site) v.site = v.place==="field" && m.rec.place==="field" ? m.rec.cust : "";
        /* James, 19 Dec 2026 ("Fix it", 12 Unknown): Helios 009, Ranger 029, Solar Spotter 012/034, Spotter 263/265 all had
           every camera online but read Unknown because their mHelp record is waiting in "to review" (a name or record to
           confirm). The camera reading is matched by the same A#, so it still counts; the record stays in "to review".
           A missing / do-not-use mark, a different A#, or an A# claimed by more than one unit still reads Unknown. */
        const sameA = !!m.rec.review && !m.rec.flag && m.rec.id===v.u.pid && rec.claims.get(m.rec.id)===1;
        if(sameA) v.reviewNote=m.rec.review;
        else if(m.rec.review || m.rec.flag){
          v.fs="unknown"; v.side=""; v.why=m.rec.review || (m.rec.flag==="M" ? "Marked missing in mHelp." : "Marked do not use in mHelp.");
        }
        v.status = v.place==="shop" ? ((v.fs==="up"||v.fs==="issues") ? "shopOnline" : "shop") : v.fs;
      } else { v.counted=false; v.status="notin"; }
    }
    for(const r of rec.mhOnly) vs.push(pseudo(r));
    for(const r of S.mh.shopSupport||[]) if(!rec.duplicateIds.has(r.id)) vs.push(pseudo(r,true));
  }
  const map={}; for(const v of vs) map[v.id]=v; S.vmap=map;
  return vs;
}
/* A camera check and a complete inventory read have independent evidence. */
const inventoryButton=h("button",{type:"button",id:"forceInventory",onclick:forceList,text:"Force inventory"});
const inventoryReviewButton=h("button",{type:"button",id:"inventoryReview",onclick:()=>{ S.fam="all"; openCount("identity"); }});
const inventoryNote=h("span",{role:"status",id:"inventoryNote","aria-live":"polite"});
const inventoryBar=h("div",{id:"inventoryBar",hidden:true},inventoryNote,inventoryReviewButton,inventoryButton);
const inventoryLine=h("div",{id:"inventoryLine"});
$("modeRow").before(inventoryLine);
inventoryLine.append($("modeRow"),inventoryBar);
let inventoryBusy=false, inventoryOutcome=null, candidate=null, rejectedAt=0;
onWin("cos-private-data-invalidated",()=>{ S.mh=null; candidate=null; inventoryOutcome=null; rejectedAt=0; });
function inventoryDisplay(){
  inventoryBar.hidden=!S.can || typeof hooks.onForceInventory!=="function";
  if(inventoryBar.hidden) return;
  const mh=S.mh, m=mh?.meta;
  if(!inventoryBusy){
    const saved=m ? m.total+" total · "+m.field+" Field · "+m.shop+" Shop" : "Waiting for inventory";
    const outcome=inventoryOutcome && inventoryOutcome.at===mh?.observedMs && (inventoryOutcome.tone!=="checked" || Date.now()-inventoryOutcome.at<45*60000) ? inventoryOutcome : null;
    inventoryNote.dataset.tone=outcome?.tone||"";
    inventoryNote.textContent=(outcome ? outcome.text+" · " : "")+saved;
  }
  const n=S.inventoryIssues?.length||0;
  inventoryReviewButton.hidden=!n;
  inventoryReviewButton.textContent=n+" to review";
  inventoryReviewButton.setAttribute("aria-pressed",String(S.filter==="identity"));
  inventoryButton.disabled=inventoryBusy;
}
async function forceList(){
  if(inventoryBusy || !S.can || typeof hooks.onForceInventory!=="function") return;
  inventoryBusy=true; inventoryOutcome=null; candidate=null;
  inventoryButton.textContent="Checking…"; inventoryButton.disabled=true;
  inventoryNote.dataset.tone="";
  try{
    const result=await hooks.onForceInventory(text=>{inventoryNote.textContent=text;});
    const at=Date.parse(result.receivedAt);
    if(!candidate?.complete || at!==candidate.observedMs || candidate.meta.total!==result.total || candidate.sourceSha!==result.sourceSha256)
      throw Error("The screen changed. Check the inventory again.");
    S.mh=candidate; rejectedAt=0; render();
    inventoryOutcome={tone:"checked",text:result.total+" A#s checked at "+when(at/1000),at};
  }catch(e){
    if(candidate?.observedMs>(S.mh?.observedMs||0)) rejectedAt=candidate.observedMs;
    inventoryOutcome={tone:"warn",text:(e?.message||"Could not verify the list.")+" Showing saved counts",at:S.mh?.observedMs};
  }finally{
    inventoryBusy=false; candidate=null; inventoryButton.textContent="Force inventory"; inventoryDisplay();
  }
}
function render(){
  if(!S.meta){ return; }
  const now = Date.now()/1000, ageMin = (now - S.meta.v)/60, stale = ageMin > VCC_STALE_MIN;
  $("cosb").classList.toggle("stale", stale); $("asof").classList.toggle("stale", stale);
  if(!S.meta.v) $("asofMain").replaceChildren("Star4Live has not given a reading time. Tap Refresh for a new one.");
  else $("asofMain").replaceChildren(stale ? "Old reading. " : "", "Star4Live read ", h("b",{text:when(S.meta.v)}), " · "+ago(S.meta.v)+" ago"+(stale ? ". Tap Refresh for a new one." : "")+(S.feedNote ? " · "+S.feedNote : ""));
  const sub=[];
  if(S.refreshNote) sub.push(S.refreshNote);
  /* James, 12 Dec 2026: InHand refused COS's saved sign-in on Wed 9 Dec and every router read Unknown for three days
     with nothing on the board to say so. The newest router reading across the fleet is the feed's own clock. */
  const rtrAt = S.rd ? [...S.rd.values()].reduce((m,r)=>Math.max(m, r && r.at ? secOf(r.at) : 0), 0) : 0;
  if(rtrAt && Date.now() - rtrAt*1000 > ROUTER_FEED_BEHIND_MS) sub.push("InHand routers last read "+when(rtrAt)+". Routers read Unknown until InHand is reconnected (Owner).");
  $("asofSub").replaceChildren(...sub.map(t=>h("span",{class:"warnline",text:t})),
    ...(S.mh?.meta.at ? [h("span",{text:"mHelp read "+when(S.mh.meta.at)})] : []));

  const vs = allViews();
  const pulseTimes=vs.map(v=>v.u.pulseAt).filter(Boolean);
  if(pulseTimes.length) $("asofSub").append(h("span",{text:($("asofSub").childNodes.length ? " · " : "")+"COS direct · "+when(Math.max(...pulseTimes))+" · "+pulseTimes.length+" units"}));
  const c = {down:0,issues:0,up:0,unknown:0,shop:0,shopOnline:0,notin:0,excl:0,nm:0};
  /* Count what the family chips are showing. The tiles used to count every unit
     while the list under them obeyed the chips, so with Avigilon picked the tile
     could read "2 online in shop" above a list that said nothing matches. A tile
     and the list it sits over must never disagree. The TV board has no chips. */
  const inFamily = (v:any) => S.fam === "all" || v.fam === S.fam;
  if(TV.on){ drawTv(vs, countsOf(vs)); return; }
  const health = (v:any) => v.place==="field" && (!v.mhOnly || (v.fam!=="Other" && !v.nm));
  const wholeField = S.mh ? [
    ...vs.filter(v => (v.mhOnly ? v.rec : v.mh && v.mh.rec)?.place === "field")
      .map(v => v.place === "field" ? (v.mhOnly && !health(v) && !v.nm ? pseudo(v.rec,true) : v) : pseudo(v.mh.rec)),
    ...(S.mh.fieldSupport || []).filter(r=>!S.rec.duplicateIds.has(r.id)).map(standView),
  ] : vs.filter(v => v.place==="field" && v.status!=="excl");
  for(const v of wholeField) if(v.support || !S.vmap[v.id]) S.vmap[v.id]=v;
  S.inventoryIssues=[...vs,...wholeField.filter(v=>v.stand)].filter(v=>{
    const r=v.mhOnly ? v.rec : v.mh?.rec;
    if(!r) return false;
    v.inventoryIssue=r.review || (S.rec.claims.get(r.id)>1 ? "Duplicate camera links" :
      v.hand?.place && v.place!==r.place ? "Manual placement differs from mHelp" :
      r.flag==="M" ? "Marked missing in mHelp" : "");
    return !!v.inventoryIssue;
  });
  inventoryDisplay();
  Object.assign(c, countsOf(vs.filter(inFamily)));
  S.downBySite = new Map(); for(const v of vs) if(v.status==="down" && v.place==="field" && v.site) S.downBySite.set(v.site,(S.downBySite.get(v.site)||0)+1);
  /* One count. mHelp is the official list: a unit is in the field, at the site mHelp gives, until mHelp shows it back in the shop or it is moved by hand here. */
  if(S.mh ? S.filter==="excl" : S.filter==="notin") S.filter="field";
  /* James, 27 Nov: mHelpDesk refused COS's saved login at 2 AM and nobody knew until 3 PM, while Snipers and CAM Vs
     sat at Unknown. mHelp is read every 15 minutes; three missed reads in a row says so in red above the counts. */
  const mhAge = S.mh && S.mh.meta && S.mh.meta.at ? Date.now()/1000 - S.mh.meta.at : 0;
  /* James, 29 Nov: the red box met him every morning. Nothing rebuilds the saved board overnight, so the first look of the
     day always shows last night's mHelp read, and the board asks for a fresh one by itself within a minute. Until that has
     had its two minutes, say so quietly; red only if the copy is still old after that. */
  const mhCatchingUp = mhAge > 50*60 && Date.now() - BOARD_SHOWN_AT < MH_CATCH_UP_MS;
  const mhLate = mhAge > 50*60 && !mhCatchingUp ? h("p",{class:"mgerr",role:"alert",style:"flex-basis:100%;margin:0 0 4px",text:"mHelpDesk was last read "+when(S.mh.meta.at)+". COS tries again every 15 minutes; use Force inventory for a new mHelp check. "+(mhAge > 24*3600 ? "Camera checks have stopped using the old list, so Snipers and CAM Vs can read Unknown. The Owner can reconnect mHelpDesk: Unit Tracker → Advanced / IT tools → Reconnect mHelpDesk." : "Camera checks keep using the last good mHelp list for 24 hours. If this stays for over an hour, the Owner can reconnect mHelpDesk: Unit Tracker → Advanced / IT tools → Reconnect mHelpDesk.")}) : null;
  $("modeRow").hidden = !mhLate && !mhCatchingUp;
  $("modeRow").replaceChildren(...(mhLate ? [mhLate] : []), ...(mhCatchingUp ? [h("p",{class:"hint mhcatch",style:"margin:0 0 4px",text:"Getting the latest mHelp list. Using the saved list for now."})] : []));
  /* James read the board twice within a minute and got two different counts, because the first read came before
     the mHelp list arrived. Both counts were honest: without mHelp the board can only count the camera records
     COS holds, which is a different set of units. That count is still worth showing, and a board with no numbers
     is worse, so it stays, marked so it cannot be taken for the official one. A sentence above the tiles did not
     do that: a glance takes in the numbers, not the caveat. Dimmed, dashed and labelled in the block, it does. */
  $("kpi").classList.toggle("prov", !S.mh);
  /* The opening screen (Tech Check page) waits for this: "official" once the camera reading and mHelp's count are both in (James, 11 Dec 2026: one COS screen until the real numbers are ready). */
  host.setAttribute("data-cos-board", S.meta ? (S.mh ? "official" : "cameras") : "loading");
  const tile=(key,cls,lab)=>h("button",{class:"tile "+cls,type:"button","aria-pressed":String(S.filter===key),"aria-controls":"list",onclick:()=>openCount(key)},
    h("span",{class:"num",text:c[key]}),h("span",{class:"lab",text:lab}));
  $("fieldHeadline").replaceChildren(h("button",{class:"field-total",type:"button","aria-controls":"viewMap",onclick:()=>{setView("map");$("tabMap").focus();}},
    h("span",null,h("b",{text:"Field equipment"}),h("small",{text:S.mh ? "All of it, stands included" : "Field total unavailable"})),h("strong",{text:S.mh ? S.mh.meta.field : "—"})));
  $("tiles").replaceChildren(tile("up","t-up","Up"),tile("down","t-down","Down"),tile("unknown","t-unknown","Unknown"),tile("issues","t-issues","Camera Issues"));
  const mini=(key,num,lab)=>h("button",{class:"mini",type:"button","aria-pressed":String(S.filter===key),"aria-controls":"list",onclick:()=>openCount(key)},
    h("b",{text:num}),h("span",{class:"lab",text:lab}));
  $("shoprow").replaceChildren(...[mini("shopAll",c.shop+c.shopOnline,"in the shop"),mini("shopOnline",c.shopOnline,"online in shop"), !S.mh ? (c.excl ? mini("excl",c.excl,"marked do not use") : null) : mini("notin",c.notin,"identity held")].filter(Boolean));
  $("provNote").textContent = S.mh ? "" : "Not the official count. These are what the camera systems can see, until mHelp has loaded.";
  $("provNote").hidden = Boolean(S.mh);
  const fams=[["all","All"],["Alibi","Alibi"],["Avigilon","Avigilon"],["Recon II","Recon II"]];
  /* Stands sit beside the camera families: one tap lists every stand in the field, by its mHelp category. The chip
     shows only when mHelp has a stand in the field. Picking a family again goes back to the units in the field. */
  const nStands = fieldStands().length, onStands = S.filter==="stands";
  $("fam").replaceChildren(...fams.map(([k,l])=>h("button",{class:"chip",type:"button","aria-pressed":String(S.fam===k && !onStands),onclick:()=>{S.fam=k;if(S.filter==="stands")S.filter="field";render();}},l)),
    ...(nStands ? [h("button",{class:"chip",type:"button","data-stands":"","aria-pressed":String(onStands),onclick:()=>{ if(S.q){ S.q=""; $("q").value=""; } S.filter = onStands ? "field" : "stands"; render(); }}, h("i",{class:"dot s-stand","aria-hidden":"true"}), "Stands "+nStands)] : []));

  const q=S.q.trim().toLowerCase();
  if(S.filter==="stands" && !S.mh) S.filter="field";
  /* James, 12 Dec 2026 (devil's advocate pass): typing "Helios 004" answered "0 field units down" because the box
     only narrowed whatever list was open, and the board opens on the down list. A search now looks through every
     unit the board knows (field, shop, stands), whichever count was open. The family chips still narrow it, and
     clearing the box goes back to the list that was open. */
  const fieldSrc = S.mh ? new Set(vs.filter(v => (v.mhOnly ? v.rec : v.mh && v.mh.rec)?.place === "field").map(v=>v.id)) : null;
  const everything = q ? [...new Map([...wholeField, ...vs.filter(v => fieldSrc ? !fieldSrc.has(v.id) : !(v.place==="field" && v.status!=="excl"))].map(v=>[v.id,v])).values()] : null;
  const rows = (everything || (S.filter==="identity" ? S.inventoryIssues : S.filter==="field" || S.filter==="stands" ? wholeField : vs)).filter(v=>{
    if(everything || S.filter==="identity"){ /* Already selected. */ }
    else if(S.filter==="stands"){ if(!v.stand) return false; }
    else if(S.filter==="field"){ /* Already selected from mHelp placement above. */ }
    else if(S.filter==="shopAll"){ if(v.place!=="shop" || v.status==="notin" || v.status==="excl") return false; }
    else if(v.status!==S.filter || (S.filter==="unknown" && !health(v))) return false;
    if(S.fam!=="all" && v.fam!==S.fam && (everything || S.filter!=="stands")) return false;
    if(q && !(v.name+" "+v.k+" "+v.site+" "+v.u.o+" "+v.type+" "+(v.u.pid||"")+" "+(v.ip||"")+" "+v.note).toLowerCase().includes(q)) return false;
    return true;
  }).sort((a,b)=>ORDER[a.status]-ORDER[b.status] || (S.filter==="stands" ? a.type.localeCompare(b.type) : 0) || a.name.localeCompare(b.name,undefined,{numeric:true}));
  const what = {identity:"inventory records to review",stands:"stands in the field",field:"units in the field",shopAll:"units in the shop",shopOnline:"units online in the shop",down:"field units down",issues:"field units with camera issues",up:"field units up",unknown:"field units unknown",notin:"camera records without a unique mHelp A# link (not counted)",excl:"units marked DO NOT USE (not counted)"}[S.filter];
  /* One unit reads "1 field unit down", not "1 field units down". */
  const said = rows.length===1 ? what.replace(/^(stands|units|records)\b/, w=>w.slice(0,-1)).replace(/^(field|camera) (units|records)\b/, (m,a,b)=>a+" "+b.slice(0,-1)) : what;
  $("count").textContent = everything ? rows.length+(rows.length===1?" unit":" units")+" matching “"+S.q.trim()+"”"+(S.fam!=="all"?" · "+S.fam:"")
    : rows.length+" "+said+(S.fam!=="all" && S.filter!=="stands"?" · "+S.fam:"");
  $("list").replaceChildren(...(rows.length ? rows.map(rowEl) : [h("div",{class:"empty",text: everything ? (S.fam!=="all" ? "Nothing matches in "+S.fam+". Tap All to look through every unit." : "Nothing matches. Check the spelling, or try the unit number alone.") : S.filter==="down"||S.filter==="issues" ? "None right now." : "Nothing matches."})]));
  pictures.render();
  /* How the Field equipment total adds up, so the tiles, the map and the TV board can be checked against it. */
  const sumLine = $("boardList").querySelector(".foot li:nth-child(2)");
  if(sumLine && S.mh && S.fam==="all"){
    const cam=c.up+c.down+c.issues+c.unknown, nmN=wholeField.filter(v=>v.nm && !v.stand).length, stN=wholeField.filter(v=>v.stand).length, rest=S.mh.meta.field-cam-nmN-stN;
    if(rest>=0) sumLine.textContent = "Field equipment "+S.mh.meta.field+" = "+cam+" camera units"+(nmN ? " + "+nmN+" not monitored" : "")+(stN ? " + "+stN+(stN===1?" stand":" stands") : "")+(rest ? " + "+rest+" other" : "")+". The four camera counts cover camera units only; camera units with no current reading show Unknown.";
  }
  if(S.openId) drawPanel();
  if(S.view==="activity") drawActivity();
  if(S.view==="cams") drawCams();
  if(S.view==="punch") drawPunch(vs);
  sideFilter();
  if(S.view==="map" || W.side) drawMap(vs);
  if(S.view==="manager") mgDraw("feed");
}
const PSEC = [["fix","Fix list","Down units come first. Check the cause, make the repair, then recheck."],
  ["place","Placed differently","Confirm the site and Field or Shop placement in mHelp. Correct the camera system if it differs."],
  ["noip","Field, no IP in COS","Verify the unit’s IP in InHand. Open Fix record and choose Correct IP."],
  ["mhField","Field, no camera feed","Check the unit name and camera connection. mHelp lists it in the field, but COS has no camera record."],
  ["bdField","Field feed, identity held","The camera feed calls these Field, but COS has no unique A# link to mHelp. Names alone are not proof."],
  ["name","Names differ","A verified A# can have different names in each system. Names do not establish identity."],
  ["mhShop","Shop, no camera feed","No camera feed is expected for equipment on the shelf. These are inventory records."],
  ["bdShop","Shop feed, identity held","The camera feed calls these Shop, but COS has no unique A# link to mHelp. Not counted."],
  ["morning","Morning list","Copy the field outages to the IT sheet. New outages appear first, followed by those still down."],
  ["sent","Sent to IT","Oldest reports first. Open a report, record what you did, then choose Fixed or Not needed."],
  ["swap","Router swapped","Verify the new router in InHand before changing the COS link. Allow up to 30 minutes for the next reading."],
  ["vcc","Moved in VCC","Verify each camera in VCC. Apply the change in COS only when the unit and camera match."],
  ["far","Router far from site","Confirm the site before moving a pin or changing a link. Cell towers can be more than 25 miles away."],
  ["routers","Router problems","Start with the first check on each card. Open Router for details. Router status alone cannot confirm camera health."],
  ["done","Fixed by hand","Set by hand in COS, so these are off the list and stay off. mHelp still shows them differently: make the same change there when you can."]];
/* The answers James added for the punch list: where each unit really is, what record to fix, and who fixes it. */
function normName(n){ return String(n||"").toUpperCase().replace(/SOLAR\s*SPOTTER/,"SS").replace(/RECON\s*(II|2)/,"RII").replace(/CAM[\s-]*V/,"CAMV").replace(/[^A-Z0-9.]/g,""); }
function resFor(...names){ if(!S.res) return null;
  for(const nm of names){ const k=normName(nm); if(!k) continue;
    for(const r of S.res.items){ const i=k.indexOf(r.key); if(i<0) continue; const nx=k[i+r.key.length]||"", pv=i>0?k[i-1]:""; if(/[0-9.]/.test(nx) || /[0-9]/.test(pv)) continue; if(i>0 && r.key.startsWith("SS")) continue; return r; } }
  return null; }
const CONF = { confirmed:"confirmed", likely:"likely, not yet confirmed", unknown:"not known yet" };
function resBox(r){ if(!r) return null;
  return h("div",{class:"box res"},h("h3",{text:"Punch list answer"}),
    h("p",{class:"cause",style:"font-size:16.5px",text:r.verdict}),
    h("dl",{class:"kv"},h("dt",{text:"How sure"}),h("dd",{text:CONF[r.conf]||r.conf}),h("dt",{text:"Fix"}),h("dd",{text:r.fix||"—"}),h("dt",{text:"Who fixes it"}),h("dd",{text:r.who||"—"})),
    h("p",{class:"note",text:"From James's resolution of "+S.res.at+". Nothing has been changed in COS, Star4Live, mHelp or the tracker from this board."})); }
/* The four everyday lists are overlapping views. Only Fix list counts task cards. */
const PUNCH_MAIN = [["fix","fix","#ff8fb0"],["sent","mail","#6fc3ff"],["morning","cal","#edc88e"],["routers","router","#76d9ca"]];
const PUNCH = {more:false, query:"", group:"", folds:new Set(), history:false, compare:false};
function punchOpen(uv, section){
  if(!uv) return;
  openUnit(uv.id);
  if(section && $(section)) showCardSection(section);
}
function punchNav(cnt){
  const main=$("punchChips"), section=$("viewPunch");
  const available=PSEC.filter(([k])=>(k!=="vcc" || S.vcc) && (k!=="morning" || S.morning) && (k!=="swap" || cnt.swap) && (k!=="sent" || S.tsr));
  if(!available.some(([k])=>k===S.psec)) S.psec="fix";
  const chip=([key,title],icon,tone)=>{
    const count=(!S.rd && (key==="routers" || key==="far")) ? "No data" : (cnt[key]||0);
    return h("button",{class:"chip"+(icon?" pl-tile":""),type:"button","data-list":key,style:tone?"--tone:"+tone:null,
      "aria-pressed":String(S.psec===key),onclick:()=>{
        S.psec=key; PUNCH.more=false; drawPunch();
        (main.querySelector(".pl-tile[aria-pressed=true]") || main.querySelector(".pl-more")).focus({preventScroll:true});
      }},icon?boldIcon(icon):null,h("span",null,title," · ",h("strong",{text:String(count)})));
  };
  const primary=PUNCH_MAIN.map(([key,icon,tone])=>{
    const entry=available.find(([k])=>k===key);
    return entry ? chip(entry,icon,tone) : null;
  });
  const extra=available.filter(([k])=>!PUNCH_MAIN.some(([id])=>id===k)), active=extra.find(([k])=>k===S.psec);
  const more=h("div",{class:"pl-extra",id:"punchExtra",hidden:!PUNCH.more},extra.map(row=>chip(row)));
  const toggle=h("button",{type:"button",class:"pl-more","aria-controls":"punchExtra","aria-expanded":String(PUNCH.more),
    "aria-pressed":String(!!active),onclick:()=>{
      PUNCH.more=!PUNCH.more; more.hidden=!PUNCH.more; toggle.setAttribute("aria-expanded",String(PUNCH.more));
    }},active ? active[1]+" · "+(cnt[active[0]]||0) : "More lists");
  main.replaceChildren(h("div",{class:"pl-nav"},...primary,toggle),more);
  if(!$("punchTools")){
    const search=h("input",{type:"search",placeholder:"Find a unit, site or A#","aria-label":"Search fixes by unit, site or A#",autocomplete:"off",
      oninput:e=>{PUNCH.query=e.target.value;drawFix();}});
    const filter=h("select",{"aria-label":"Filter fixes",onchange:e=>{PUNCH.group=e.target.value;drawFix();}},
      ...[["","All fixes"],["down","Down"],["camera","Camera checks"],["tracker","2027 tracker"],["recon","Recon detectors"],["record","Record fixes"]].map(([value,label])=>h("option",{value,text:label})));
    section.insertBefore(h("div",{id:"punchTools"},h("label",{class:"pl-search"},boldIcon("search"),search),filter),$("punchCount"));
  }
  $("punchTools").hidden=S.psec!=="fix";
  section.append($("punchTop"));
}
function taskList(){
  return punchTasks(fixList(),S.vmap||{},TR.items||[],TR.recons||[]);
}
function drawPunch(vs){
  const top=$("punchTop"), mh=S.mh;
  if(!mh){ if($("punchTools")) $("punchTools").hidden=true; top.replaceChildren(h("p",{class:"note",text:"mHelp inventory is unavailable. Refresh before reviewing fixes."})); $("punchChips").replaceChildren(); $("punchList").replaceChildren(); $("punchCount").textContent=""; return; }
  vs = vs || allViews(); const items=S.rec.items, done=S.pdone;
  /* What a person set by hand in COS is settled: it is off the open list for as long as the hand fix stands. */
  const settled=i=>!!(done[i.id] || i.fixed);
  const open=items.filter(i=>!settled(i)), cnt={}; for(const i of open) cnt[i.sec]=(cnt[i.sec]||0)+1; cnt.done=items.filter(settled).length;
  const real=vs.filter(v=>!v.mhOnly), sf=real.filter(v=>v.feedPlace==="field").length, cam=mh.recs.length, mf=mh.recs.filter(r=>r.place==="field").length;
  const blocking=(cnt.place||0)+(cnt.mhField||0)+(cnt.bdField||0);
  top.replaceChildren(h("details",{open:PUNCH.compare,ontoggle:e=>{if(e.target.isConnected) PUNCH.compare=e.target.open;}},
    h("summary",{text:"Inventory comparison · mHelp and camera systems"}),
    h("p",{class:"big"}, blocking ? h("em",{text:blocking}) : "No", blocking===1 ? " place where the camera systems disagree with mHelp" : " places where the camera systems disagree with mHelp"),
    /* James, 3 Dec: a 0 headline over lists that still hold items read as "nothing to do". */
    !blocking && open.length ? h("p",{class:"note",text:"Check the individual lists for other work."}) : null,
    h("div",{class:"cmp"}, h("span",{class:"hd",text:""}),h("span",{class:"hd",text:"mHelp (official)"}),h("span",{class:"hd",text:"Camera systems"}),
      h("span",{class:"lb",text:"Camera units in the field"}),h("b",{text:mf}),h("b",{text:sf}),
      h("span",{class:"lb",text:"Camera units in the shop"}),h("b",{text:cam-mf}),h("b",{text:real.length-sf}),
      h("span",{class:"lb",text:"All camera units"}),h("b",{text:cam}),h("b",{text:real.length})),
    h("p",{class:"note",text:"mHelp is the official count: "+mh.meta.total+" pieces of equipment, "+mh.meta.field+" in the field and "+mh.meta.shop+" in the shop. "+mh.meta.stands+" of those are stands, poles and skids ("+mh.meta.standsField+" in the field). They count, but they have no cameras, so they are never Down or Unknown. The ones in the field are on the map, and the Stands button above the list shows them all."}),
    h("p",{class:"note",text:"mHelp read "+when(mh.meta.at)+". Camera systems read "+when(S.meta.v)+"."})));
  cnt.vcc = S.vcc ? S.vcc.items.length : 0;
  cnt.routers = routerProblems(vs).length;
  cnt.far = routersFar(vs).length;
  cnt.morning = S.morning ? morningItems().length : 0;
  cnt.swap = S.swaps ? S.swaps.length : 0;
  cnt.sent = S.tsr ? S.tsr.filter(r=>!r.closed).length : 0;
  const tasks=taskList();
  cnt.fix=tasks.length;
  punchNav(cnt);
  if(S.psec==="fix"){ drawFix(tasks); return; }
  if(S.psec==="vcc"){ drawVcc(); return; }
  if(S.psec==="morning"){ drawMorning(); return; }
  if(S.psec==="routers"){ drawRouterProblems(vs); return; }
  if(S.psec==="far"){ drawRoutersFar(vs); return; }
  if(S.psec==="swap"){ drawSwaps(); return; }
  if(S.psec==="sent"){ drawSent(); return; }
  const sec=PSEC.find(p=>p[0]===S.psec), rows = S.psec==="done" ? items.filter(settled) : open.filter(i=>i.sec===S.psec);
  $("punchCount").textContent=sec[2];
  const can = S.db && S.canWrite!==false;
  $("punchList").replaceChildren(...(rows.length ? rows.map(it=>{
    const main=h("button",{class:"pmain",type:"button",disabled:!it.unit,onclick:()=>{ if(it.unit) punchOpen(S.vmap[it.unit],it.sec==="noip" && S.can ? "cardFix" : null); }},
      h("span",{class:"name"},it.name, it.flag==="D"?h("span",{class:"tag",text:"Do not use"}):null),
      it.text.map(([a,b])=>h("span",{class:"sub"},h("b",{text:a}),b)),
      (r=>r ? [h("span",{class:"sub ans"},h("b",{text:"Answer: "}),r.verdict+" ("+(CONF[r.conf]||r.conf)+")"),h("span",{class:"sub ans"},h("b",{text:"Fix: "}),r.fix),h("span",{class:"sub ans"},h("b",{text:"Who: "}),r.who)] : null)(resFor(it.name)));
    const btn = can ? h("button",{class:"pdone",type:"button",disabled:S.busy,onclick:()=>markPunch(it, !done[it.id])}, done[it.id] ? "Reopen" : "Handled") : null;
    const uv = it.unit && S.vmap ? S.vmap[it.unit] : null;
    return h("div",{class:"prow"+(uv?" s-"+uv.status:"")},main,btn);
  }) : [h("div",{class:"empty",text:"Nothing here."})]));
}
/* Router problems (James, 25 Nov: "make it better"). Field units only, from the 30-minute InHand reading (fresh
   readings only, never a guess). Worst first: a down unit whose router is also off, then any router off, then poor
   signal, then an IP that differs from the COS record. Each line says what to check first. */
function routerProblems(vs){
  if(!S.rd) return [];
  const out=[];
  for(const v of (vs||allViews())){
    if(v.mhOnly || v.place!=="field") continue;
    const ih=inhandNow(v.u); if(!ih.r || !ih.st) continue;
    const r=ih.r, word=signalWord(r.sig), why=[];
    let rank=9, first="";
    if(ih.st==="of"){ rank = v.status==="down" ? 0 : 1; why.push("Router offline (InHand read "+when(secOf(r.at))+")"); first="Check power at the unit first, then the SIM and antenna."; }
    if(powerHint(r.nightDrops)){ rank=Math.min(rank,ih.st==="of"?rank:4); why.push("Drops overnight ("+r.nightDrops+" of 7 days)"); first=powerHint(r.nightDrops); }
    if(ih.st==="on" && word==="Poor"){ rank=Math.min(rank,2); why.push("Poor signal"+(r.sig && typeof r.sig.rsrp==="number" ? " ("+r.sig.rsrp+" dBm)" : "")); first = first || "Check the antenna and its cable; a higher mount or a different carrier SIM may help."; }
    if(r.cosDiffers){ rank=Math.min(rank,3); why.push("InHand IP "+r.ip+" differs from the COS record"); first = first || "Check which address the cameras answer on before changing the COS record."; }
    if(rank<9) out.push({v, r, rank, why, first});
  }
  return out.sort((a,b)=>a.rank-b.rank || String(a.v.name).localeCompare(String(b.v.name)));
}
/* Router far from site (James, 26 Nov, after Sniper 168: router near Schiller Road, COS site Presidio Square).
   Field units only, with a COS pin and an InHand cell-tower spot; over 25 miles apart, farthest first. Read only. */
const FAR_MI = 25;
function routersFar(vs){
  if(!S.rd) return [];
  const out=[];
  for(const v of (vs||allViews())){
    if(v.mhOnly || v.place!=="field") continue;
    const ih = inhandNow(v.u), r = ih.st ? ih.r : null;
    if(!r || !r.gps) continue;
    const pin=pinOf(v); if(!pin) continue;
    const mi=milesBetween(r.gps, pin);
    if(mi!==null && mi>FAR_MI) out.push({v, r, mi, pin});
  }
  return out.sort((a,b)=>b.mi-a.mi);
}
function drawRoutersFar(vs){
  const sec=PSEC.find(p=>p[0]==="far"), list=routersFar(vs);
  $("punchCount").textContent = sec[2] + (S.rd ? "" : " Router readings have not loaded yet.");
  const maps = p => "https://www.google.com/maps/dir/"+p.r.gps.lat.toFixed(5)+","+p.r.gps.lng.toFixed(5)+"/"+p.pin.lat.toFixed(5)+","+p.pin.lng.toFixed(5);
  const lineOf = p => p.v.name+(p.v.site ? " ("+p.v.site+")" : "")+": router's cell tower is about "+Math.round(p.mi)+" miles from the COS pin. Check where the unit really is before changing anything.";
  const copy = list.length ? h("div",{class:"prow"},h("button",{class:"pdone",type:"button",onclick:()=>{
    const text="Routers far from their site, "+new Date().toLocaleDateString()+"\n"+list.map(p=>"- "+lineOf(p)).join("\n");
    try{ navigator.clipboard.writeText(text).then(()=>toast("List copied."),()=>toast("Couldn't copy in this view.")); }catch(_){ toast("Couldn't copy in this view."); } }},"Copy list for the IT sheet")) : null;
  $("punchList").replaceChildren(...(list.length ? [copy, ...list.map(p=>{
    const main=h("button",{class:"pmain",type:"button",onclick:()=>punchOpen(p.v,"rtrBox")},
      h("span",{class:"name"},p.v.name, h("span",{class:"tag",text:Math.round(p.mi)+" mi"})),
      p.v.site ? h("span",{class:"sub"},h("b",{text:"COS site: "}),p.v.site) : null,
      h("span",{class:"sub"},h("b",{text:"Router: "}),(p.r.status==="online" ? "online" : p.r.status==="offline" ? "offline" : "no fresh reading")+(p.r.gps.t ? " · cell-tower spot from "+new Date(p.r.gps.t).toLocaleDateString() : "")),
      h("span",{class:"sub ans"},h("b",{text:"Check first: "}),"Is the unit at the COS site? If it moved, fix the site; if not, the router may belong to another unit."));
    const map=h("a",{class:"lk",href:maps(p),target:"_blank",rel:"noopener noreferrer"},"Map: router → site");
    return h("div",{class:"prow s-"+p.v.status},main,h("div",{class:"links"},map));
  })] : [h("div",{class:"empty",text: S.rd ? "No field router more than "+FAR_MI+" miles from its site." : "Router readings have not loaded yet."})]));
}
function drawRouterProblems(vs){
  const sec=PSEC.find(p=>p[0]==="routers"), list=routerProblems(vs);
  $("punchCount").textContent = sec[2] + (S.rd ? "" : " Router readings have not loaded yet.");
  const lineOf = p => p.v.name+(p.v.site ? " ("+p.v.site+")" : "")+": "+p.why.join("; ")+". "+p.first;
  const copy = list.length ? h("div",{class:"prow"},h("button",{class:"pdone",type:"button",onclick:()=>{
    const text="Router problems, "+new Date().toLocaleDateString()+"\n"+list.map(p=>"- "+lineOf(p)).join("\n");
    try{ navigator.clipboard.writeText(text).then(()=>toast("Router list copied."),()=>toast("Couldn't copy in this view.")); }catch(_){ toast("Couldn't copy in this view."); } }},"Copy list for the IT sheet")) : null;
  $("punchList").replaceChildren(...(list.length ? [copy, ...list.map(p=>{
    const main=h("button",{class:"pmain",type:"button",onclick:()=>punchOpen(p.v,"rtrBox")},
      h("span",{class:"name"},p.v.name, p.v.status==="down" ? h("span",{class:"tag",text:"Down"}) : null),
      p.v.site ? h("span",{class:"sub"},h("b",{text:"Site: "}),p.v.site) : null,
      h("span",{class:"sub"},h("b",{text:"What: "}),p.why.join("; ")),
      h("span",{class:"sub ans"},h("b",{text:"Check first: "}),p.first));
    return h("div",{class:"prow s-"+p.v.status},main);
  })] : [h("div",{class:"empty",text: S.rd ? "No field router problems in the latest InHand reading." : "Router readings have not loaded yet."})]));
}
/* Moved in VCC (James, 25 Nov). VCC is right about its own cameras; COS's records follow it one tap at a time.
   Tech Check works the list out again before any change and refuses one that is no longer listed or not safe. */
/* ---------- Fix list (James, 3 Dec: "fix it and press continue somewhere and it should update and fix") ---------- */
const FX = { readSeq:0, holds:null, holdsError:"", recent:[], busy:null, said:{}, loaded:false };
function fixList(){
  if(!S.meta || !S.rec) return [];
  return fixItems({recItems:S.rec.items.filter(i=>!S.pdone[i.id]), vmap:S.vmap||{}, vcc:S.vcc, swaps:S.swaps, holds:FX.holds});
}
async function loadFix(){
  if(!hooks || !hooks.fix) return;
  const seq=++FX.readSeq;
  try{ const r = await hooks.fix.read(); if(seq!==FX.readSeq) return; FX.holds=r.holds; FX.holdsError=r.holdsError||""; FX.recent=r.recent||[]; FX.loaded=true; }
  catch(e){ if(seq!==FX.readSeq) return; FX.holdsError=(e && e.message) || "The mHelp name holds could not be read."; }
  if(typeof hooks.fix.trackers==="function"){
    try{ const t = await hooks.fix.trackers(); if(seq!==FX.readSeq) return; TR.items=t.items; TR.recons=t.recons||[]; TR.boardAt=t.boardAt; TR.err=""; }
    catch(e){ if(seq!==FX.readSeq) return; TR.err=(e && e.message) || "The unknown Sniper list could not be read."; }
  }
  if(S.view==="punch") drawPunch();
}
/* Unknown Snipers and CAM Vs (James, 15 Dec 2026: "there should be a button where i can push it and it fixes what the
   issues are and if its not fixed it will tell me what i need to do"). One big button links every unit the server
   says is ready to its 2027 tracker unit; the rest each say what to do. The server re-checks every line. */
const TR = { items:null, recons:[], boardAt:null, err:"", busy:false, said:null, tone:"work" };
function trSay(text, tone){ TR.said=text; TR.tone=tone||"work"; if(S.view==="punch" && S.psec==="fix") drawFix(); }
async function reloadTracker(){
  if(TR.loading || FX.busy || TR.busy) return;
  TR.loading=true; TR.said=null; drawFix();
  try{ await loadFix(); }
  finally{
    TR.loading=false;
    if(!TR.err){ TR.said="Tracker and detector lists reloaded."; TR.tone="work"; }
    if(S.view==="punch" && S.psec==="fix") drawPunch();
  }
}
async function fixTrackers(){
  if(TR.busy || TR.loading || TR.err || FX.busy || S.busy || !fxCan() || !TR.items || PUNCH.query.trim()) return;
  const before = TR.items.slice(), links = trackerLinks(before).slice(0,200);
  if(!links.length) return;
  TR.busy = true; FX.busy = "trackers"; FX.name="2027 tracker"; delete FX.said.trackers; trSay("Linking "+links.length+" tracker matches…", "work");
  let saved = 0, text = "", result = "failed";
  try{
    const r = await hooks.fix.linkTrackers(links); saved = r.saved;
    trSay("Linked "+saved+". Reading the cameras again…", "work");
    await fxFresh("trackers");
    text = TR.err ? "Saved "+saved+" links. Reload to confirm the remaining items." : trackerOutcome(links.length, saved, before.filter(i=>r.savedProductIds.includes(i.productId)), TR.items || []); result = saved===links.length && !TR.err ? "applied" : "not_fixed";
  } catch(e){ text = (saved ? "Saved "+saved+" links. " : "")+((e && e.message) || "COS could not confirm the result.")+" Reload the tracker before trying again."; }
  TR.busy = false; FX.busy = null;
  trSay(text, result==="applied" ? "up" : "down");
  render();
}
const fxCan = () => S.can===true && !!(hooks && hooks.fix);
function fxSay(id,text,tone){
  FX.said[id]={text,tone:tone||"work"};
  if(S.view!=="punch" || S.psec!=="fix") return;
  // Updating the countdown must not replace the search field, controls or open steps every second.
  const progress=$("punchProgress");
  if(progress && FX.busy===id && progress.dataset.task===id && !tone?.match(/^(up|down)$/)){
    progress.textContent=FX.name+" · "+text;
    return;
  }
  drawFix();
}
const TASK_NAMES={camera_down:"Down",camera_issues:"Camera issue",camera_unknown:"Unknown",noip:"Missing IP",place:"Placement",name:"Name mismatch",no_feed:"Missing feed",not_in_mhelp:"Missing in mHelp",mhelp_hold:"Name on hold",router_swap:"Router swap",vcc_gone:"Removed in VCC",vcc_new:"New in VCC",vcc_moved:"VCC change"};
function taskCard(it,can){
  const uv=S.vmap[it.unit], tr=it.tracker, rec=it.recon, c=it.cont, camera=it.group==="camera";
  const status=it.down ? "down" : it.kind==="camera_issues" ? "issues" : "unknown";
  const tag=rec ? "Recon · "+(it.down?"Down":"Unknown") : tr ? "2027 tracker" : TASK_NAMES[it.kind] || "Review";
  const site=splitSite(rec?.site || tr?.customer || uv?.site);
  const pid=rec?.productId || tr?.productId || c?.productId || uv?.u?.pid;
  const plan=camera && it.down ? planFor(uv) : null;
  const offline=it.kind==="camera_issues" && uv ? offCams(uv).map(x=>x.name).join(", ") : "";
  const facts=rec ? reconProblems(rec) : [];
  const tracker=tr && tr.verdict!=="link" ? trackerNeedSteps(tr) : null;
  const issue=rec ? facts[0].what : tr ? tracker ? tracker[0] : "Ready to link to "+tr.trackerName+"."
    : plan ? plan.likely : offline ? "Offline · "+offline : camera && uv?.why ? uv.why : it.what;
  const steps=rec ? [facts[0].do,...facts.slice(1).map(p=>p.what+" "+p.do)]
    : tr ? [tracker ? tracker[1] : "The owner can review and link matches at the top of the unfiltered Fix list."]
    : plan ? [plan.next,"Check mHelp for an open service call before dispatching anyone."] : it.steps;
  const note=it.note || site.note;
  const title=h("div",{class:"fhead"},h("span",{class:"pl-status",text:tag}),h("strong",{class:"pl-unit",text:it.name}),
    h("span",{class:"pl-site",text:[site.site,pid?"A# "+pid:""].filter(Boolean).join(" · ")}));
  const extra=steps.length>1 ? h("details",{class:"pl-steps",open:PUNCH.folds.has(it.id),ontoggle:e=>{
    if(e.target.isConnected){ if(e.target.open) PUNCH.folds.add(it.id); else PUNCH.folds.delete(it.id); }
  }},h("summary",{text:rec?"More detectors · "+(steps.length-1):"More steps"}),h("ol",{start:2},steps.slice(1).map(x=>h("li",{text:x})))) : null;
  const btn=(label,fn,primary=false,disabled=false)=>h("button",{type:"button",class:primary?"fgo":"fopen",disabled,onclick:fn},label);
  const actions=[], lock=!!FX.busy || S.busy || TR.busy || TR.loading;
  if(tr && typeof hooks?.onScreen==="function") actions.push(btn("Open tracker",()=>hooks.onScreen("Unit Tracker"),true));
  if(uv){
    const target=it.kind==="noip" && S.can && !uv.mhOnly ? ["Fix record","cardFix"] :
      (camera || rec) && !uv.mhOnly ? ["Open cameras","cameraRows"] : ["Open unit",null];
    actions.push(btn(target[0],()=>punchOpen(uv,target[1]),!tr));
    if(it.down && !uv.mhOnly && S.rd) actions.push(btn("Router",()=>punchOpen(uv,"rtrBox")));
  }
  if(it.where?.href) actions.push(h("a",{class:"fopen",href:it.where.href,target:"_blank",rel:"noopener noreferrer"},"Open "+it.where.label));
  const vcc=c?.type==="apply_vcc", apply=vcc && it.change?.canApply;
  const blocked=c?.type==="apply_swap" && typeof hooks?.onRouterSwap!=="function" || apply && (!S.vcc?.fresh || typeof hooks?.onVccMove!=="function") || c?.type==="release" && !!FX.holdsError;
  if(tr || (rec && !c)){
    actions.push(btn(TR.loading?"Reloading…":tr?"Reload tracker":"Reload detectors",reloadTracker,false,lock || TR.loading));
  }
  if(can && c){
    actions.push(btn(FX.busy===it.id?"Checking…":tr ? "Recheck cameras" : punchAction(it),()=>continueFix(it),c.type!=="recheck" && !uv,lock || blocked));
  }
  const said=FX.said[it.id];
  return h("article",{class:"fixc pl-task s-"+status,"aria-label":it.name+" · "+tag,"data-task":it.id},
    h("div",{class:"pl-body"},title,h("div",{class:"fwhat",text:issue}),
      h("div",{class:"pl-next"},h("b",{text:"Next"}),h("span",{text:steps[0]})),
      note ? h("div",{class:"fnote"},h("b",{text:"mHelp note · "}),note) : null,extra,
      blocked && can ? h("div",{class:"fnote",text:"Refresh the board for a current record before making this change."}) : null,
      said && FX.busy!==it.id ? h("div",{class:"fsaid "+said.tone,role:"status",text:said.text}) : null),
    h("div",{class:"frow"},actions));
}
function drawFix(tasks=taskList()){
  const can=fxCan(), q=PUNCH.query.toLowerCase().trim(), group=PUNCH.group;
  const visible=tasks.filter(it=>{
    if(group && !(group==="down" ? it.down : it.group===group)) return false;
    if(!q) return true;
    const uv=S.vmap[it.unit], t=it.tracker || it.recon;
    return [it.name,uv?.name,uv?.site,it.what,t?.site,t?.customer,t?.trackerName,"A# "+(t?.productId || it.cont?.productId || uv?.u?.pid || "")]
      .join(" ").toLowerCase().includes(q.replace(/^a#\s*/,"a# "));
  });
  const filtered=!!q || !!group;
  const notice=(text,tone="work")=>h("div",{class:"pl-notice fsaid "+tone,role:"status",text});
  const rows=[], pending=hooks?.fix && (!FX.loaded && !FX.holdsError || !TR.items && !TR.err && hooks.fix.trackers);
  $("punchCount").textContent=(filtered ? visible.length+" of "+tasks.length+" fixes" : PSEC[0][2]);
  if(!can) rows.push(notice(S.canWhy || "Read only. The owner or approved IT can make changes."));
  if(pending) rows.push(notice("Loading name holds and tracker checks…"));
  if(FX.holdsError) rows.push(notice("Could not verify name holds. "+FX.holdsError,"down"));
  if(TR.err) rows.push(h("div",{class:"pl-notice down"},TR.err,h("button",{class:"fopen",type:"button",disabled:TR.loading,onclick:reloadTracker},"Retry")));
  if(FX.busy){
    const id=FX.busy;
    rows.push(h("div",{class:"pl-notice work",id:"punchProgress","data-task":id},
      FX.name+" · "+(FX.said[id]?.text || TR.said || "Checking…")));
  }
  const ready=trackerLinks(TR.items||[]).length, waiting=(TR.items||[]).filter(x=>x.need==="already_linked").length;
  if(TR.said && !TR.busy) rows.push(notice(TR.said,TR.tone));
  if(ready && !q && (!group || group==="tracker")){
    const take=Math.min(200,ready);
    rows.push(h("div",{class:"pl-notice pl-links"},
      h("span",null,h("strong",{text:take+" tracker "+(take===1?"match":"matches")+" ready · Owner only"}),
        h("details",null,h("summary",{text:"Review matches"}),h("ul",null,(TR.items||[]).filter(x=>x.verdict==="link").slice(0,take).map(x=>h("li",{text:x.unitNumber+" · A# "+x.productId+" → "+x.trackerName}))))),
      can && typeof hooks?.fix?.linkTrackers==="function" ? h("button",{class:"fgo",type:"button",disabled:!!FX.busy||S.busy||TR.loading||!!TR.err,onclick:()=>fixTrackers()},"Link "+take+" "+(take===1?"match":"matches")) : null));
  }
  if(waiting && !filtered) rows.push(notice(waiting+" linked · waiting for the next board reading."));
  if(FX.last && !tasks.some(t=>t.id===FX.last.id)) rows.push(notice(FX.last.name+" · "+FX.last.text,FX.last.tone));
  if(!visible.length && !pending && !FX.busy){
    rows.push(h("div",{class:"empty",text:filtered?"No matches. Clear the search or change the filter.":
      TR.err || FX.holdsError ? "No other fixes in the available readings." : "No open fixes in this list."}));
  }
  for(const it of visible) rows.push(taskCard(it,can));
  const recent=(FX.recent||[]).filter(r=>["fixed","applied","released"].includes(r.result)).slice(0,8);
  if(recent.length) rows.push(h("details",{class:"pl-history",open:PUNCH.history,ontoggle:e=>{if(e.target.isConnected) PUNCH.history=e.target.open;}},
    h("summary",null,boldIcon("hist"),"Recent fixes and changes · Last 7 days"),
    recent.map(r=>h("div",{class:"fixdone",text:[r.unit||r.key,({fixed:"Fixed",applied:"Changed in COS",released:"Hold released"})[r.result],r.by,when(Date.parse(r.at)/1000)].join(" · ")}))));
  $("punchList").replaceChildren(...rows);
}
/* Ask every source for a reading now, wait for it, and load it onto the board. */
async function fxFresh(id){
  const pressed = Math.max(Date.now(), S.mh?.observedMs || 0);
  let plan = null;
  try{ plan = await hooks.fix.refresh(); } catch(e){ fxSay(id, "Couldn't ask for a new reading ("+((e && e.message)||"no answer")+"). Checking what COS has now.", "work"); }
  for(let left = plan ? plan.waitSeconds : 0; left > 0; left--){
    fxSay(id, "Reading mHelp, VCC and the cameras again… "+Math.floor(left/60)+":"+String(left%60).padStart(2,"0"), "work");
    await new Promise(r=>setTimeout(r, 1000));
  }
  fxSay(id, "Loading the new reading…", "work");
  const stamp=S.meta;
  const response=typeof hooks.onRefresh==="function" ? await hooks.onRefresh(label=>fxSay(id,label,"work")) : null;
  // Continue must verify the final reading, even though Fleet shows saved results right away.
  const completed=response?.pending ? await response.pending : true;
  /* The mHelp list arrives a moment after the cameras. Give it up to 30 seconds to show a read newer than the tap. */
  for(let i=0; i<30 && !(S.mh?.observedMs > pressed); i++) await new Promise(r=>setTimeout(r, 1000));
  await loadFix();
  return {inventory:!!(S.mh?.observedMs > pressed), board:stamp!==S.meta && response?.live===true && completed===true};
}
async function continueFix(it){
  if(FX.busy || S.busy || TR.loading || !fxCan()) return;
  FX.name=it.name; FX.last=null; FX.busy = it.id; fxSay(it.id, "Working…", "work");
  const c = it.cont, uv = it.unit && S.vmap ? S.vmap[it.unit] : null, unit = (uv && uv.k) || it.name || "";
  let result = "failed", text = "", detail = {kind:it.kind}, released=false;
  try{
    if(c.type==="apply_swap"){
      text = await hooks.onRouterSwap(c.key) || "Moved to the new router."; result = "applied";
    } else if(c.type==="release"){
      const r = await hooks.fix.release(c.productId, c.unitNumber);
      released=true;
      fxSay(it.id, r.already ? "The hold was already off. Checking again…" : "Hold taken off for “"+c.unitNumber+"”. Reading mHelp again…", "work");
      const refreshed = await fxFresh(it.id);
      const again = stillThere(fixList(), it.id);
      result = !refreshed.inventory || again || FX.holdsError ? "released" : "fixed";
      text = result==="released" ? "Hold released. Wait for the next mHelp reading." : "Hold released. COS no longer lists this name hold.";
    } else {
      const fresh = await fxFresh(it.id);
      const again = stillThere(fixList(), it.id);
      if(c.type==="apply_vcc"){
        const v = S.vcc?.items.find(x=>x.key===c.key);
        if(!S.vcc?.fresh || !fresh.board){
          result="not_fixed"; text="Waiting for a current VCC reading. Refresh the board before making a change.";
        }else if(!v){
          result="fixed"; text="This difference is no longer listed in VCC.";
        }else if(it.change?.canApply && v.canApply && fxCan() && !S.busy && typeof hooks.onVccMove==="function" &&
          ["kind","rename","serial","toUnit","fromUnit","vccName","cosName"].every(field=>v[field]===it.change[field])){
          text = await hooks.onVccMove(c.key) || "COS now matches VCC."; result = "applied";
        }else{
          result="not_fixed"; text=v.canApply ? "Review the current VCC change before applying it." : v.why || "Correct the VCC record and recheck.";
        }
      }else if(it.kind.startsWith("camera_")){
        const now=S.vmap?.[it.unit];
        const same=now && now.k===uv?.k && now.u?.pid===uv?.u?.pid;
        const verified=same && now.place==="field" && now.status==="up" && fresh.board && now.u.t>uv.u.t && (!it.recon || (!TR.err && !TR.recons.some(r=>r.productId===it.recon.productId)));
        result=verified?"fixed":"not_fixed";
        text=verified ? "Verified up on a new camera reading." : !same ? "Unit identity could not be confirmed. Refresh before retrying." :
          !fresh.board || !(now.u.t>uv.u.t) || (it.recon && now.status==="up") ? "Waiting for a new camera reading. Check the unit again after the next update." :
          "Latest camera status · "+stateWord(now)+". "+(now.why||"Check the unit card.");
      }else if(!again && fresh.board && (it.kind==="noip" ? !!S.vmap?.[it.unit]?.ip : fresh.inventory)){
        result="fixed"; text="This issue is no longer listed after the refresh.";
      }else{
        result="not_fixed"; text=again ? "Still open. "+again.what : "Waiting for updated records. Refresh to confirm.";
      }
    }
  } catch(e){
    result = released ? "released" : "failed";
    text = (released ? "Hold released. " : "")+((e && e.message) || "COS could not confirm the outcome.")+" Refresh before retrying.";
  }
  detail.said = text.slice(0, 300);
  FX.busy = null;
  const tone=result==="fixed"||result==="applied" ? "up" : result==="released" ? "work" : "down";
  FX.last={id:it.id,name:it.name,text,tone};
  fxSay(it.id,text,tone);
  try{ await hooks.fix.log(it.kind.replace(/[^a-z_]/g,"_").slice(0,32), it.id, unit, result, detail); } catch(_){ /* the answer still shows */ }
  void loadFix(); render();
}
const VCC_KIND = { moved:"Moved in VCC", new:"New in VCC", gone:"Gone from VCC" };
const VCC_BTN = { moved:"Move in COS", new:"Add to COS", gone:"Turn off in COS" };
function drawVcc(){
  const vc=S.vcc, sec=PSEC.find(p=>p[0]==="vcc");
  $("punchCount").textContent = sec[2] + (vc && !vc.fresh ? " The last VCC read is too old to act on, so nothing can be changed until the next one." : "");
  const items = vc ? vc.items : [];
  const go = !!(hooks && typeof hooks.onVccMove==="function") && S.can===true && vc && vc.fresh;
  $("punchList").replaceChildren(...(items.length ? items.map(it=>{
    const unit = it.toUnit || it.fromUnit || "", uv = Object.values(S.vmap||{}).find(v=>v.k===unit);
    const lines = [["What: ", it.rename ? "Camera number differs from VCC" : (VCC_KIND[it.kind]||it.kind)], it.vccName ? ["VCC calls it: ", it.vccName] : null, it.cosName ? ["COS calls it: ", it.cosName+(it.fromUnit ? " on "+it.fromUnit : "")] : null,
      it.toUnit && !it.rename ? ["Goes to: ", it.toUnit] : null, ["Why: ", it.why||""]].filter(Boolean);
    const main=h("button",{class:"pmain",type:"button",disabled:!uv,onclick:()=>{ if(uv) openUnit(uv.id); }},
      h("span",{class:"name",text: it.vccName || it.cosName || it.serial}), lines.map(([a,b])=>h("span",{class:"sub"},h("b",{text:a}),b)));
    const btn = go && it.canApply ? h("button",{class:"pdone",type:"button",disabled:S.busy||!!FX.busy,onclick:()=>vccMove(it)}, it.rename ? "Use VCC's name" : (VCC_BTN[it.kind]||"Apply")) : null;
    return h("div",{class:"prow"+(uv?" s-"+uv.status:"")},main,btn);
  }) : [h("div",{class:"empty",text: vc ? "COS and VCC agree on every camera." : "Nothing here."})]));
}
async function vccMove(it){
  if(S.busy || FX.busy || !S.vcc?.fresh || !it.canApply || S.can!==true || !hooks || typeof hooks.onVccMove!=="function") return;
  S.busy=true; drawPunch();
  try{ const said = await hooks.onVccMove(it.key); toast(said || "Done.", 9000); }
  catch(err){ toast("Not changed. "+((err && err.message) || "COS could not confirm the change."), 14000); }
  S.busy=false; render();
}
/* The morning list (James, 25 Nov: "build the morning list"). Tech Check lists field cameras that are down;
   the board drops units it knows are in the shop and adds nothing of its own. It only reads. */
function morningItems(){
  const byKey={}; for(const v of Object.values(S.vmap||{})) byKey[String(v.k).toUpperCase()]=v;
  return (S.morning ? S.morning.items : []).filter(it=>{ const v=byKey[String(it.unitKey||"").toUpperCase()]; return !v || (v.place!=="shop" && v.status!=="excl" && v.status!=="notin"); });
}
/* James, 27 Nov: Helios 016 was "Likely power, check battery first" with Victron reading 100%. Tech Check has no battery
   readings, so the board corrects the line from the unit's own current Victron reading: a full battery is not a power
   problem, a low one is. Without a current reading the Tech Check line stands as it is. */
function morningPower(it){
  const v=Object.values(S.vmap||{}).find(x=>String(x.k).toUpperCase()===String(it.unitKey||"").toUpperCase());
  const pw=v && v.u && v.u.pw;
  if(!pw || pw.q==="off" || pw.q==="stale" || pw.q==="none" || typeof pw.b!=="number") return null;
  if(pw.b<20) return {b:pw.b, cause:"Victron shows the battery at "+pw.b+"%, so the unit is most likely out of power. Check the panels and the charge controller first.", sheet:"Battery "+pw.b+"% (Victron): likely out of power, check panels and charge controller."};
  if(pw.b>=50) return {b:pw.b, cause:"Victron shows the battery at "+pw.b+"%, so it is not power. "+(it.router && it.router.status==="offline" ? "The router is offline too, so check the router and the SIM (Coverage map, Downdetector, Simetry)" : "Check the cameras and the NVR")+", then Check this unit now.", sheet:"Battery "+pw.b+"% (Victron), so not power: check "+(it.router && it.router.status==="offline" ? "router and SIM." : "cameras and NVR.")};
  return null;
}
function morningCause(it){ const p=morningPower(it); return p ? p.cause : (it.cause||""); }
function morningSheet(it){ const p=morningPower(it), line=String(it.sheetLine||""); if(!p) return line; const cut=line.search(/ Likely /); return (cut>0 ? line.slice(0,cut) : line)+" "+p.sheet; }
function morningWhen(t){ if(!t) return ""; const d=new Date(t); return isNaN(d) ? "" : d.toLocaleString([], {month:"short", day:"numeric", hour:"numeric", minute:"2-digit"}); }
function drawMorning(){
  const sec=PSEC.find(p=>p[0]==="morning"), items=morningItems(), fresh=items.filter(it=>it.new), old=items.filter(it=>!it.new);
  $("punchCount").textContent = sec[2];
  const byKey={}; for(const v of Object.values(S.vmap||{})) byKey[String(v.k).toUpperCase()]=v;
  const row = it => {
    const uv=byKey[String(it.unitKey||"").toUpperCase()], r=it.router||{};
    const cams=(it.cameras||[]).map(c=>c.name).join(", ");
    const lines=[["Down: ", it.down+" of "+it.total+" camera"+(it.total===1?"":"s")+(it.downSince ? " since "+morningWhen(it.downSince) : "")], cams ? ["Cameras: ", cams] : null,
      ["Router: ", r.status ? r.status+(r.carrier ? " · "+r.carrier : "")+(r.bars ? " · "+r.bars+" bars" : "") : "none linked"], ["Likely: ", morningCause(it)]].filter(Boolean);
    return h("div",{class:"prow"+(uv?" s-"+uv.status:"")},h("button",{class:"pmain",type:"button",disabled:!uv,onclick:()=>{ if(uv) openUnit(uv.id); }},
      h("span",{class:"name",text:(uv && uv.name) || it.unitKey}), lines.map(([a,b])=>h("span",{class:"sub"},h("b",{text:a}),b))));
  };
  const copy = h("button",{class:"fixbtn",type:"button",disabled:!items.length,onclick:async()=>{
    const text=["New since yesterday:",...(fresh.length?fresh.map(it=>"- "+morningSheet(it)):["- none"]),"","Still down:",...(old.length?old.map(it=>"- "+morningSheet(it)):["- none"])].join("\n");
    try{ await navigator.clipboard.writeText(text); toast("Copied "+items.length+" line"+(items.length===1?"":"s")+" for the IT sheet.", 6000); }
    catch(_){ toast("Copy did not work here. Long-press a line to copy it instead.", 8000); }
  }},"Copy for the IT sheet");
  $("punchList").replaceChildren(...(items.length ? [
    h("div",{class:"btns"},copy),
    h("h3",{class:"mhead",text:"New since yesterday · "+fresh.length}), ...(fresh.length ? fresh.map(row) : [h("div",{class:"empty",text:"Nothing new went down in the last 24 hours."})]),
    h("h3",{class:"mhead",text:"Still down · "+old.length}), ...old.map(row)
  ] : [h("div",{class:"empty",text:"Every field camera COS can see is up."})]));
}
/* Router swapped (James, 25 Nov: "build router swap"). Tech Check lists it and checks again before the swap. */
function drawSwaps(){
  const sec=PSEC.find(p=>p[0]==="swap"), items=S.swaps||[];
  $("punchCount").textContent = sec[2];
  const go = !!(hooks && typeof hooks.onRouterSwap==="function") && S.can===true;
  const byKey={}; for(const v of Object.values(S.vmap||{})) byKey[String(v.k).toUpperCase()]=v;
  $("punchList").replaceChildren(...(items.length ? items.map(it=>{
    const uv=byKey[String(it.unit||"").toUpperCase()];
    const lines=[["Unit: ", it.unit], ["Linked now: ", "old router, "+(it.oldStatus||"not reporting")+(it.oldLastOnline ? ", last online "+morningWhen(it.oldLastOnline) : "")],
      ["In InHand: ", "\u201c"+it.newName+"\u201d, online, linked to nothing"], ["Why: ", it.why||""]];
    return h("div",{class:"prow"+(uv?" s-"+uv.status:"")},h("button",{class:"pmain",type:"button",disabled:!uv,onclick:()=>{ if(uv) openUnit(uv.id); }},
      h("span",{class:"name",text:(uv && uv.name) || it.unit}), lines.map(([a,b])=>h("span",{class:"sub"},h("b",{text:a}),b))),
      go ? h("button",{class:"pdone",type:"button",disabled:S.busy||!!FX.busy,onclick:()=>routerSwap(it)},"Use the new router") : null);
  }) : [h("div",{class:"empty",text:"No router swaps waiting."})]));
}
async function routerSwap(it){
  if(S.busy || FX.busy || S.can!==true || !hooks || typeof hooks.onRouterSwap!=="function") return;
  S.busy=true; drawPunch();
  try{ const said = await hooks.onRouterSwap(it.key); toast(said || "Swapped.", 9000); }
  catch(err){ toast("Not swapped. "+((err && err.message) || "COS could not confirm the swap."), 14000); }
  S.busy=false; render();
}
/* Send to IT, closed loop (James, 26 Nov). A report stays Open until someone closes it with a note. */
function sentFor(v){ const k=String(v.k||"").toUpperCase(); return (S.tsr||[]).filter(r=>String(r.unitKey||"").toUpperCase()===k); }
function drawSent(){
  const sec=PSEC.find(p=>p[0]==="sent"), items=(S.tsr||[]).filter(r=>!r.closed).slice().sort((a,b)=>String(a.at).localeCompare(String(b.at)));
  $("punchCount").textContent = sec[2];
  const byKey={}; for(const v of Object.values(S.vmap||{})) byKey[String(v.k).toUpperCase()]=v;
  $("punchList").replaceChildren(...(items.length ? items.map(r=>{
    const uv=byKey[String(r.unitKey||"").toUpperCase()];
    return h("div",{class:"prow"+(uv?" s-"+uv.status:"")},h("button",{class:"pmain",type:"button",disabled:!uv,onclick:()=>{ if(uv) punchOpen(uv,"sentBox"); }},
      h("span",{class:"name",text:(uv && uv.name) || r.unitName || r.unitKey}),
      h("span",{class:"sub"},h("b",{text:"Sent: "}),morningWhen(r.at)+" by "+(r.by||"someone")+(r.managerHelp ? " · manager help asked" : "")),
      h("span",{class:"sub"},h("b",{text:"Found: "}),r.result||""),
      h("span",{class:"sub"},h("b",{text:"Note: "}),r.note||"—"),h("span",{class:"sub ans",text:uv?"Open IT report →":"Unit unavailable · check its A#"})));
  }) : [h("div",{class:"empty",text:"Nothing sent to IT is waiting."})]));
}
function sentBox(v){
  const list=sentFor(v); if(!list.length) return null;
  const can = S.can===true && !!(hooks && typeof hooks.onTroubleClose==="function");
  const rows=list.map(r=>{
    const head=h("p",{class:"note"},h("b",{text:r.closed ? (r.outcome==="not_needed" ? "Not needed" : "Fixed")+" · " : "Open · "}),"sent "+morningWhen(r.at)+" by "+(r.by||"someone")+": "+(r.result||""));
    const note=h("p",{class:"note",text:r.note||""});
    if(r.closed) return h("div",{class:"tsr done"},head,note,h("p",{class:"note"},h("b",{text:"Closed: "}),morningWhen(r.closedAt)+" by "+(r.closedBy||"someone")+": "+(r.closedNote||"")));
    if(!can) return h("div",{class:"tsr open"},head,note);
    const inp=h("input",{type:"text",maxlength:"1000",placeholder:"What was done (last octet only, no full IP)","aria-label":"What was done"});
    const close=async(outcome)=>{
      const said=inp.value.trim(); if(!said){ toast("Say what was done before closing it.", 6000); inp.focus(); return; }
      if(S.busy) return; S.busy=true; drawPanel();
      try{ await hooks.onTroubleClose(r.id, outcome, said); toast(outcome==="fixed" ? "Closed as fixed." : "Closed as not needed.", 6000); }
      catch(err){ toast("Not closed. "+((err && err.message) || "COS could not confirm it."), 12000); }
      S.busy=false; render();
    };
    return h("div",{class:"tsr open"},head,note,inp,h("div",{class:"btns"},
      h("button",{class:"fixbtn",type:"button",disabled:S.busy,onclick:()=>close("fixed")},"Fixed"),
      h("button",{class:"fixbtn alt",type:"button",disabled:S.busy,onclick:()=>close("not_needed")},"Not needed")));
  });
  return h("div",{class:"box",id:"sentBox"},h("h3",{text:"Sent to IT · "+list.filter(r=>!r.closed).length+" open"}),rows);
}
/* Today's mHelpDesk schedule, as COS last saved it. Shown only on the wall screen. */
function setSchedule(v){ S.sched = v && Array.isArray(v.jobs) && typeof v.day==="string" ? v : null; if(TV.on && S.meta) tvShow(); }
function setReports(v){ S.tsr = Array.isArray(v) ? v.filter(x=>x && typeof x.id==="string") : null; if(S.meta) render(); }
function setSwaps(v){ S.swaps = Array.isArray(v) ? v.filter(x=>x && typeof x.key==="string" && /^swap:/.test(x.key)) : null; if(S.meta) render(); }
function setMorning(v){ S.morning = v && Array.isArray(v.items) ? {since: v.since||null, items: v.items.filter(x=>x && typeof x.unitKey==="string")} : null; if(S.meta) render(); }
function setVcc(v){ S.vcc = v && Array.isArray(v.items) ? {fresh: v.fresh===true, syncedAt: v.syncedAt||null, items: v.items.filter(x=>x && typeof x.key==="string")} : null; if(S.meta) render(); }
async function markPunch(it, on){
  if(!S.db || S.busy) return; S.busy=true;
  try{ if(on){ const d={by:S.uid,at:Date.now(),name:it.name,sec:it.sec}; await S.db.doc("punch/"+it.id).set(d); S.pdone[it.id]=d; } else { await S.db.doc("punch/"+it.id).delete(); delete S.pdone[it.id]; } }
  catch(err){ if(err&&err.code==="invalid_argument") S.canWrite=false; toast("Not saved. "+(err&&err.code==="invalid_argument" ? "This sign-in can't change the board." : "The board couldn't be reached. Try again in a moment.")); }
  S.busy=false; drawPunch();
}
/* The list is judged on the feed clock (meta.gen). Last-seen ages use that same clock, so a row does not grow older than the reading the filter used. */
function feedNowMs(){ return S.meta && S.meta.gen ? S.meta.gen * 1000 : Date.now(); }
const mailClock = new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
function mailTime(n){return h("time",{datetime:new Date(n.occurredAt).toISOString(),text:mailClock.format(new Date(n.occurredAt))});}
function valarmRow(notices){
  const n=summarizeValarm(notices||[]);
  if(!n) return null;
  return h("span",{class:"watchful-glance "+n.state},
    h("span",{class:"watchful-source",text:"Watchful · Last alert"}),
    h("strong",{class:"watchful-alert-pill "+n.state,text:n.headline}),
    h("span",{class:"watchful-action",text:n.state==="failing"?"Check feed":"Verify live video"}),mailTime(n));
}
function valarmBox(notices){
  if(!notices?.length) return null;
  return h("section",{class:"box watchful-box","aria-label":"Watchful Health preview"},
    h("header",null,h("div",null,h("span",{class:"watchful-source",text:"Monitoring"}),h("h3",{text:"Watchful Health"})),h("span",{class:"watchful-preview",text:"Preview"})),
    h("div",{class:"watchful-video"},h("strong",{text:"Live video"}),h("span",{class:"watchful-action",text:"Not verified"})),
    h("h4",{text:"Last vAlarm alerts"}),h("ul",null,...notices.map(n=>h("li",{class:n.state},
      h("span",null,h("strong",{text:n.label}),mailTime(n)),h("b",{class:"watchful-alert-pill "+n.state,text:n.state==="recovered"?"Recovery reported":"Failure reported"})))),
    h("p",{class:"note",text:"Alerts don’t verify live video or change Fleet status."}));
}
function savedIpRow(v){
  if(TV.on||v.mhOnly||v.place!=="field"||v.retired||v.u.x) return null;
  const ip=typeof v.ip==="string"&&IPV4.test(v.ip)&&v.ip.split(".").every(part=>Number(part)<=255)?v.ip:"";
  return h("span",{class:"saved-unit-ip"},h("span",{text:"Saved IP"}),h(ip?"code":"span",{text:ip||"Not on file"}));
}
/* What a down field unit most likely needs and what to bring: see boardPlan.ts. Only for a unit that is Down in the field. */
function planFor(v){
  if(!v || v.status!=="down" || v.place!=="field" || !v.u) return null;
  const r=routerRead(v.u), ih=inhandNow(v.u), rd=ih.st ? ih.r : null;
  const mates = v.site && S.downBySite ? Math.max(0,(S.downBySite.get(v.site)||0)-1) : 0;
  return downPlan({router: r.off ? "off" : r.on ? "on" : "", lowBattery: lowBattery(v.u.pw) ? v.u.pw.b : null,
    nightDrops: rd && typeof rd.nightDrops==="number" ? rd.nightDrops : 0, siteMatesDown: mates});
}
function rowEl(v){
  const sub=[h("span",{class:"pill",text:stateWord(v)})];
  sub.push(v.place==="field" ? (v.site||"No site on record") : (v.site||(v.retired?"Retired":"Shop")));
  if(v.edited) sub.push(h("span",{class:"tag",text:"By hand"}));
  if(v.mhOnly && !v.stand) sub.push(h("span",{class:"tag",text: v.nm ? (v.support || v.type==="Wall-E" ? "Equipment" : "Witness") : "No camera feed"}));
  if(v.status==="down"){ const r=routerRead(v.u); if(r.off) sub.push(h("span",{class:"tag",text:"Router down too"})); else if(r.on) sub.push(h("span",{class:"tag",text:"Router up"})); }
  if(v.srcDiff) sub.push(h("span",{class:"tag",text:SRC(v)+": "+v.feedPlace}));
  if(v.u.fl.includes("x")) sub.push(h("span",{class:"tag",text:"Do not use"}));
  if(v.u.pw) sub.push(powerChip(v.u.pw));
  // Every list that draws this row (the down card, camera issues, the map's lists)
  // says when a unit whose cameras are down was last connected.
  const downish = v.fs==="down" || v.fs==="issues";
  const split=(downish || v.u.pulseAt) && splitReadings(v);
  if(split?.length) sub.push(h("span",{class:"tag",text:v.u.pulseAt ? (split.some(x=>x.star.includes("offline")) ? "Check monitoring · Star4Live offline" : "Check monitoring") : split.some(x=>x.photo) ? "COS picture · Star4Live offline" : "Port answered · Star4Live offline"}));
  const seen = downish ? h("span",{class:"seen",text:lastSeenLine(v.u.lo, feedNowMs(), v.u.lv)}) : null;
  const read = downish && v.u.lr ? h("span",{class:"read",text:offlineReadingLine(v.u.lr)}) : null;
  const pl = !split?.length && planFor(v), plan = pl ? h("span",{class:"plan"},h("b",{text:pl.likely})," "+pl.next) : null;
  return h("button",{class:"row s-"+v.status,type:"button","data-unit-id":v.id,onclick:()=>openUnit(v.id)},
    h("span",{class:"name",text:v.name}),
    h("span",{class:"side"}, v.side, h("small",{text: v.side ? "online" : v.type})),
    h("span",{class:"sub"}, S.filter==="identity" && v.inventoryIssue ? "A# "+v.u.pid+" · "+v.inventoryIssue+" · " : "",sub),
    savedIpRow(v), import.meta.env.DEV ? valarmRow(v.u.valarm) : null, seen, read, plan);
}
/* A count is a direct link to those rows, not an on/off toggle. Searches narrow the
   rows but not the tiles, so a count opens the full matching set for the current family. */
function openCount(key){
  S.filter=key;
  if(key==="field") S.fam="all";
  if(S.q){ S.q=""; $("q").value=""; }
  render();
  const count=$("count");
  count.tabIndex=-1;
  count.focus({preventScroll:true});
  if($("cosb").classList.contains("wide")) $("boardList").scrollTop=0;
  else count.scrollIntoView({block:"start",behavior:"instant"});
}

/* ---------- one unit ---------- */
function openUnit(id){ S.openId=id; S.section=null; S.form=null; S.ipShown=false; $("sheet").classList.add("open"); drawPanel(); $("sheet").scrollTop=0; }
function closeUnit(){ VEN.unit=null; VEN.id=null; VEN.vals={}; VEN.mail=null; CAMSET?.pause(); if(S.section) showCardSection(null,false); S.openId=null; S.form=null; S.ipShown=false; $("sheet").classList.remove("open"); pictures.panel(); }
function steps(v){
  if(v.nm) return [v.why, "It counts in the field at the site mHelp gives, and shows on the map there. It is never counted as Down or Unknown.", "If that changes, tell James."];
  if(v.mhOnly) return v.place==="field"
    ? ["mHelp says this unit is in the field. COS has no verified camera link for its A#.","Ask James to verify the equipment's exact mHelp Product ID before linking its camera record.","If it is not out there, tell James. James makes any mHelp edit."]
    : ["In the shop per mHelp. No verified camera link, which is normal for a unit on the shelf."];
  if(v.status==="excl") return ["This unit is marked DO NOT USE, so it is left out of every total.","If that is wrong, the flag is on its mHelp record."];
  if(v.status==="notin") return ["This camera record is not counted without a unique mHelp A# link.","Ask James to verify and link its exact mHelp Product ID. Renaming the record will not link it.","If it is a test device or an old record, leave it."];
  const pre = v.srcDiff ? ["mHelp says "+v.place+", and mHelp is the official count. "+SRC(v)+" says "+v.feedPlace+". "+(v.u.s==="a" ? "That is a COS record for James to fix. Do not change mHelp or the tracker because of it." : "Fix it in "+SRC(v)+". Do not change mHelp to match it.")] : [];
  return pre.concat(steps0(v));
}
function steps0(v){
  if(splitReadings(v).length) return ["Confirm the affected camera in Star4Live.","Open Cameras and tap Recheck cameras. Confirm live video and alerts before closing the issue."];
  const u=v.u, {on:routerOn, off:routerOff}=routerRead(u);
  if(v.status==="down") return [(routerOn ? "The router answers, so the unit likely has signal. Look at camera or recorder power and cabling." : routerOff ? "The router is not answering either. Check site power, then the SIM and signal." : u.rr ? "Start from the diagnosis above." : "COS has no router reading for this unit. Start with site power."),"Check mHelp for an open job on this unit before sending anyone.","When it is fixed or moved, update it here with Fix it."];
  if(v.status==="issues") return ["Some cameras are off, listed above. The unit itself is reachable.","Check power and cabling on just those cameras.","When it is fixed, tap Refresh on the board to confirm."];
  if(v.status==="unknown") return v.u.s==="a" && !v.u.ip
    ? ["COS has no IP address for this unit, so it cannot be checked at all. That is why it shows Unknown and not Down.",
       "Add the IP under Fix the record. COS checks the address within the hour and the unit stops being Unknown.",
       "Only a tech or the 2027 tracker has that address. mHelp does not hold it and no camera system reports it."]
    : ["No fresh reading. Do not treat this as down.","Tap Refresh on the board. If it stays Unknown, check the unit directly."];
  if(v.status==="shopOnline") return ["This unit is online but sits in the shop.","If it is really on a site, use Move to field and set the site.","If it is on the bench, nothing to do."];
  if(v.status==="shop") return ["In the shop. Not counted as down.","When it goes out, use Move to field and set the site."];
  return ["Nothing to do. All cameras are reporting."];
}
/* Victron power for a Helios: one reading, never an average of separate batteries. Older than 45 min draws grey. */
const PWQ = { good:"ok", fair:"warn", low:"bad", stale:"unk", none:"unk", off:"unk" };
function flowText(f){ if(!f) return ""; return f.s==="charging" ? "charging"+(f.w!==null ? " "+Math.abs(f.w)+" W" : "") : f.s==="draining" ? "draining"+(f.w!==null ? " "+Math.abs(f.w)+" W" : "") : "idle"; }
function powerText(p){ if(!p) return ""; if(p.q==="off") return "Victron: not in the latest sync"+(p.ls ? " · last connected "+when(p.ls) : "");
  if(p.q==="stale"||p.q==="none") return "No current Victron reading"+(p.ls ? " · last connected "+when(p.ls) : "");
  return (p.al ? "Victron "+(p.al.l===2 ? "alarm" : "warning")+": "+p.al.k+" · " : "")+(p.b!==null ? p.b+"% battery" : "No battery reading")+(p.f ? " · "+flowText(p.f) : "")+(p.w!==null ? " · "+p.w+" W solar" : ""); }
function powerChip(p){ if(!p) return null;
  const live = p.q!=="off" && p.q!=="stale" && p.q!=="none";
  return h("span",{class:"pwr q-"+p.q,title:powerText(p)},h("i",{"aria-hidden":"true"}),p.al && live ? "⚠ " : "",p.q==="off" ? "Victron off" : (p.b!==null ? p.b+"%" : "—"),
    live && p.f && p.f.s!=="idle" ? h("small",{class:"fl-"+p.f.s,text:p.f.s==="charging" ? "↑" : "↓"}) : null,
    p.w!==null && live ? h("small",{text:"☀ "+p.w+" W"}) : null,
    live && p.tn && (p.tn.v==="low"||p.tn.v==="tight") ? h("small",{class:"night-"+p.tn.v,text:"🌙"}) : null); }
/* The fresh InHand reading for a unit from the 30-minute pull, as "on", "of" or "" (none, or too old to trust). */
function inhandNow(u){
  const key = unitKeyOf(u?.k), r = S.rd?.get(key) || null;
  // A missing unit link can still be diagnosed from an exact camera A#. Never use a display-name match.
  const item = S.routerInventory?.get(key) || S.routerProducts?.get(String(u?.pid || ""));
  const checkedId = S.routerCheck?.id===u?.id ? S.routerCheck?.productId : "";
  const mismatch = item && ((u.pid && item.productId!==String(u.pid)) || (checkedId && item.productId!==checkedId)
    || (key && item.unit && unitKeyOf(item.unit)!==key));
  const issue = mismatch ? "The camera and router have different Product IDs. Check the unit record."
    : r?.linkDoubt ? "Link in doubt. This router's address matches the cameras on "+r.linkDoubt+", not this unit's. Verify the installed serial."
    : item?.issue || r?.issue || (item && !item.unit ? "No camera unit linked to this Product ID." : "");
  const provider = !mismatch && item && otherProvider(item,r);
  const st = !issue && routerCurrent(r) ? (r.status==="online" ? "on" : "of") : "";
  return {r, item, issue, st, mismatch, provider};
}
function routerRead(u){
  const ih=inhandNow(u);
  if(ih.issue || (S.rd && !ih.r)) return {on:false, off:false};
  const rr = S.rd ? ih.st : u.rr;
  return { on: u.rs==="on" || (u.rs!=="of" && rr==="on"), off: u.rs==="of" || (u.rs!=="on" && rr==="of") };
}
const WORD = { ok:"OK", warn:"Check", bad:"Problem", unk:"Unknown" }, RW = { on:"Online", of:"Offline", un:"Unknown" };
/* Read the signs we have and say what is most likely wrong. A router reading is a hint only, never proof the cameras work. */
function diagnose(v){
  const u=v.u, fs=v.fs, r=routerRead(u), ck=[];
  const offline=fs==="issues" || fs==="down";
  const checked=offline && u.s==="v" && u.t ? when(u.t) : "";
  const firmware=offline && FIRMWARE?.providerNote(v);
  const split=splitReadings(v);
  let cam;
  if(u.s==="a") cam = u.w && v.last ? "Router reports "+v.last+" (InHand) · "+when(u.t)+". COS's own check last read this unit "+when(u.wt)+" and cannot reach it now." : u.t && v.last ? "COS checked this unit's address · "+v.last+" · "+when(u.t) : (u.ip ? "No check on record" : "No IP address saved, so COS has never checked it");
  else cam = (u.pulseAt ? "COS" : u.s==="r" ? "Recon cloud" : "Star4Live")+": "+u.on+" of "+u.n+" online"+(u.off ? ", "+u.off+" offline" : "")+(v.unk ? ", "+v.unk+" no reading" : "");
  ck.push({k:"Cameras", s: fs==="up"?"ok":fs==="issues"?"warn":fs==="down"?"bad":"unk", t:cam+(checked ? " · "+checked : "")});
  const ih = inhandNow(u);
  if(u.rs && u.rs!=="un" && !ih.issue && (!S.rd || ih.r)) ck.push({k:"Router, COS check", s: u.rs==="on"?"ok":"bad", t:(RW[u.rs]||u.rs)+(u.rt ? " · "+when(u.rt) : "")});
  if(ih.provider) ck.push({k:"Connectivity",s:"info",t:ih.provider+" · Tracked separately from InHand"});
  else if(ih.issue) ck.push({k:"Router, InHand says", s:"warn", t:ih.issue, review:ih});
  else if(ih.st) ck.push({k:"Router, InHand says", s: ih.st==="on"?"ok":"bad", t:(ih.st==="on"?"Online":"Offline")+" · "+when(secOf(ih.r.at))+(ih.st==="of" ? " · the router itself is not reaching InHand" : "")});
  else if(!S.rd && u.rr && u.rr!=="un") ck.push({k:"Router, InHand says", s:u.rr==="on"?"ok":"bad", t:RW[u.rr]+" · "+when(u.ro)});
  else ck.push({k:"Router, InHand says", s:"unk", t: ih.r ? "No current InHand reading" : S.rd ? "No InHand router linked to this unit" : "Router readings unavailable",
    review:S.rd && !ih.r ? ih : null});
  if(u.pw && u.pw.tn && (u.pw.tn.v==="low"||u.pw.tn.v==="tight")) ck.push({k:"Tonight, Victron", s:u.pw.tn.v==="low" ? "bad" : "warn", t:u.pw.tn.h});
  if(u.pw && u.pw.hf) ck.push({k:"Victron history", s:"warn", t:u.pw.hf.join(" · ")});
  if(u.pw && u.pw.sk && u.pw.sk.w) ck.push({k:"Weather, Victron", s:"warn", t:u.pw.sk.w});
  if(u.pw && u.pw.mp && u.pw.mp.w) ck.push({k:"Solar charger, Victron", s:"bad", t:u.pw.mp.w.join(" · ")});
  if(u.pw && u.pw.bh && u.pw.bh.w) ck.push({k:"Battery, Victron", s:"warn", t:"Battery holds about "+u.pw.bh.k.toFixed(1)+" kWh ("+u.pw.bh.l+" of rated) · plan a replacement"});
  { const sp=speakerOf(v); if(sp) ck.push({k:"IP speaker", s: sp.st==="on" ? "ok" : sp.st==="off" ? "bad" : "unk", t:sp.text}); }
  if(u.pw) ck.push({k:"Battery, Victron", s:u.pw.al && u.pw.q!=="stale" && u.pw.q!=="off" ? (u.pw.al.l===2 ? "bad" : "warn") : (PWQ[u.pw.q]||"unk"), t:powerText(u.pw)+(u.pw.t ? " · "+when(u.pw.t) : "")});
  if(fs==="issues" && !split.length){ const off=offCams(v); if(off.length) ck.unshift({k:checked ? "Offline at last check" : "Off now", s:"bad", t:off.map(c=>c.name+(c.since ? " · since "+when(c.since)+" · "+ago(c.since)+" ago" : "")).join(" · ")}); }
  if(fs==="down" || fs==="issues") ck.push({k:"Last seen", s:"info", t:lastSeenDetail(u.lo, feedNowMs(), u.lv)});
  if((fs==="down" || fs==="issues") && u.lr) ck.push({k:"Last reading", s:"info", t:offlineReadingLine(u.lr)});
  const m = S.mh && S.rec ? S.rec.match[v.id] : null;
  if(S.mh){
    if(!m) ck.push({k:"mHelp", s:"warn", t:(v.identityHold || "No unique A# link.")+" Not counted."});
    else { const cur = v.hand.place ? v.e.place : v.feedPlace;
      ck.push(cur!==m.rec.place ? {k:"Shop or field", s:"warn", t:"mHelp says "+m.rec.place+". "+SRC(v)+" says "+cur+"."} : {k:"Shop or field", s:"ok", t:"mHelp and "+SRC(v)+" agree: "+m.rec.place}); }
  }
  let cause;
  if(v.status==="notin") cause="This camera record has no verified mHelp A# link, so it is not counted.";
  else if(v.place==="shop") cause = (fs==="up"||fs==="issues") ? "Online, but filed under shop. If it is really on a site, the placement is what needs fixing." : "In the shop. Nothing to troubleshoot unless it should be on a site.";
  else if(u.pulseAt && split.length) cause="Camera contact and monitoring differ. Verify the Star4Live connection and alert delivery.";
  else if(u.pulseAt && fs==="issues") cause="The unit is online. Check the individual cameras marked offline or unverified.";
  else if(split.length) cause="Star4Live still reports a camera offline. Check live video and alert delivery before closing this issue.";
  else if(firmware) cause=firmware+" Check any other offline cameras separately.";
  else if(fs==="down" && lowBattery(u.pw)) cause = "Victron shows the battery at "+u.pw.b+"%"+(u.pw.w!==null ? " with "+u.pw.w+" W of solar coming in" : "")+". The unit is most likely out of power. Check the panels and the charge controller before anything else."
  else if(fs==="down") cause = r.off ? "The whole unit looks dark. Cameras and router are both not answering. Think site power, SIM or signal first."
    : r.on ? "The router answers, but nothing behind it is reporting. Think power to the cameras or recorder, the switch, or cabling."
    : "Cameras are not reporting and there is no router reading to narrow it down. Start with site power.";
  else if(fs==="issues"){ const off=offCams(v);
    cause = off.length ? "The unit is reachable. Off: "+off.map(c=>c.name+(c.since ? " (since "+when(c.since)+")" : "")).join(", ")+". Check power and cabling on the affected cameras."
      : "The unit is reachable. Some cameras are off. Check their power and cabling."; }
  else if(fs==="up") cause = ih.issue && !ih.provider ? "All cameras are reporting. Check the router link."
    : r.off ? "Cameras are reporting. The router check fails, which usually means the router address on record is out of date."
    : speakerOf(v)?.st==="off" ? "All cameras are reporting. The IP speaker is not answering on port "+SPEAKER_PORT+": check its power (24 V) and the port 1700 forward." : ih.st==="on" || (!S.rd && u.rr==="on") ? "Nothing wrong. All cameras are reporting." : "All cameras are reporting.";
  else cause = v.why || "No fresh reading. Do not treat this as down.";
  return { cause, ck };
}
/* Use the same header for simple sections and tools with their own controls. */
function fold(box, title, line, id=box?.id){
  if(!box) return null;
  const h3=[...box.children].find(k=>k.tagName==="H3");
  const d=h("details",{class:box.className+" fold",id});
  const sum=h("summary",null,h("span",{class:"ft",text:title}),line ? h("span",{class:"fl",text:line}) : null);
  d.append(sum); boldPaint(d, title, sum);
  for(const k of [...box.childNodes]) if(k!==h3) d.append(k);
  return d;
}
/* James, 28 Nov: "I don't want to have to look for things." The answer and what to do now sit together at the top;
   the steps join the diagnosis instead of a separate box further down. */
function diagBox(v, todo){ const d=diagnose(v);
  const st = todo ? todo.filter(t=>t && !/^Nothing to do\b/.test(t)) : [];
  return h("div",{class:"box diag"},h("h3",{text:"What's going on"}),h("p",{class:"cause",text:d.cause}),
    st.length ? h("div",{class:"todo"},h("b",{text:"What to do"}),h("ol",{class:"steps"},st.map(t=>h("li",{text:t})))) : null,
    h("div",{class:"chk"}, d.ck.flatMap(c=>[h("span",{class:"dot "+c.s}), h("div",null,h("b",{text:c.k}),h("span",{text:(WORD[c.s] ? WORD[c.s]+" · " : "")+c.t}),
      c.review && v.place==="field" && (!c.review.item || c.review.item.placement==="FIELD") ? routerReviewButton(c.review,true) : null)]))); }
function camsBox(v){
  if(v.mhOnly) return null;
  const list = S.dev && S.dev[v.k];
  const provider = v.u.s==="a" ? "Avigilon/COS" : v.u.s==="r" ? "Recon cloud" : "Star4Live";
  const ip = v.ip && IPV4.test(v.ip) ? v.ip : "";
  const addr = ip ? addrLine(ip, v.hand.ip) : h("p",{class:"note s-down",text:"COS has no IP address saved for this unit. Owner or IT can add it under Fix the record."});
  if(!list || !list.length) return h("div",{class:"box",id:"cameraRows"},h("h3",{text:"Cameras on this unit"}), addr,
    v.u.s==="a" && ip ? portRows(ip, [["Web",80,"http"],["HTTPS",443,"https"],["HTTPS",8443,"https"]]) : null,
    v.u.s==="v" && ip ? allPortsFold(ip) : null,
    v.u.s==="a" && ip ? avRows(v, ip) : null,
    v.u.s==="a" && ip && avAsked(v) ? null : h("p",{class:"note",text:"No individual camera readings available here from "+provider+". A unit connection result is not a camera-by-camera test."}));
  /* James, 25 Nov: "a link to each cameras interface directly." Each camera's own page through the router's forwarded
     port (1400 → .14, 1500 → .15, 1600 → .16, 1700 → .17, 1900 → .19; https on the same port + 43). */
  const nvr = nvrWeb(v);
  const camLinks = c => !nvrOnly(v) && v.u.s!=="a" && ip && c.p && c.p!==81 ? h("span",{class:"camlinks"},
    h("a",{class:"lk camlk",href:"http://"+ip+":"+c.p,target:"_blank",rel:"noopener noreferrer"},"Web"),
    h("a",{class:"lk camlk",href:"https://"+ip+":"+(c.p+43),target:"_blank",rel:"noopener noreferrer"},"HTTPS")) : null;
  /* James, 16 Dec 2026: a camera can be up while Star4Live calls it offline. COS's own check of the camera's own port,
     and a Recheck pressed here, can show it as Reachable; Star4Live's own Online is never overruled. */
  const rows=list.map(c=>{
    const cs = v.u.s==="v" && c.p ? cameraReading(v,c)
      : {status: c.st===1 ? "Online" : c.st===0 ? "Offline" : "No reading", tone:"", note:""};
    const meta=[c.type,c.model,c.fw ? "Firmware "+c.fw : "",cs.status==="Offline" && c.lo ? "Offline since "+when(c.lo) : "",
      cs.note || (c.st===0 && v.u.s==="v" && v.u.t ? "Star4Live read "+when(v.u.t) : "")].filter(Boolean).join(" · ");
    return deviceRow(c.name, cs.status, meta, camAddr(ip,c), camLinks(c), "cam", resetBox(v, c));
  });
  return h("div",{class:"box",id:"cameraRows"},h("h3",{text:"Cameras on this unit"}), addr,
    recheckBar(v, list),
    nvr && ip ? h("div",{class:"camaddr ports nvrweb","aria-label":"Recorder links"},...nvrLinks(ip)) : null,
    v.u.s==="v" && ip ? allPortsFold(ip) : null, rows, v.u.s==="a" && ip ? avRows(v, ip) : null, speakerRow(v, ip),
    v.u.t ? h("p",{class:"note",text:"Camera list read "+when(v.u.t)+"."}) : null);
}
function deviceRow(name,status,meta,address,links,icon="cam",extra=null){
  const tone=status==="Online" ? "ok" : status==="Offline" ? "bad" : status==="Reachable" ? "warn" : "unk";
  return h("div",{class:"cam",role:"group","aria-label":name},
    h("div",{class:"device-head"},boldIcon(icon),h("b",{text:name}),h("span",{class:"cst "+tone,text:status})),
    meta ? h("p",{class:"device-note",text:meta}) : null,
    address,links,extra);
}
/* Reset on each camera row (James, 17 Dec 2026: "I want there to be a reset button on the camera card somewhere in COS";
   then "bring the reset for all units"). It restarts that one device, as its own Restart does: a camera (a Ranger's too)
   is off for about 2 minutes, a recorder and every camera on it for about 5; every setting is kept. Two taps on the row,
   never a browser dialog. Shown to Owner and IT on Star4Live cameras and recorders COS can address. The server checks
   the person, the serial, the wait between restarts (10 minutes, 30 for a recorder) and any firmware update, and logs it. */
/* Snipers and CAM Vs (James, 17 Dec 2026: "A then b", after "bring the reset for all units"). One COS record covers the
   whole unit; its Avigilon cameras answer on the unit's IP at ports 1400 to 1900. Opening the card asks the unit which
   ports have a camera (Owner and IT, read only, about 10 seconds; kept 5 minutes), and each camera gets its own Reset.
   The server reads the camera's serial again just before it sends the one restart. */
const AV_KEEP_MS = 5*60000;
const avAsked = v => !!(hooks && hooks.avigilon && typeof hooks.avigilon.list==="function" && !v.mhOnly);
function avRows(v, ip){
  if(!avAsked(v)) return null;
  S.avl = S.avl || new Map();
  const cache=S.avl, k=unitKeyOf(v.k), got=cache.get(k);
  const redraw=()=>{ if(S.avl!==cache) return; const open=S.openId && S.vmap && S.vmap[S.openId]; if(open && unitKeyOf(open.k)===k) drawPanel(); };
  const load=()=>{ cache.set(k,{state:"busy",at:Date.now()});
    Promise.resolve(hooks.avigilon.list(v.k)).then(r=>{ if(S.avl!==cache) return;
      cache.set(k, r && r.ok ? {state:"ok",cams:r.cameras,at:Date.now()} : {state:"err",msg:(r&&r.message)||"COS could not ask this unit's cameras.",at:Date.now()}); redraw(); },
      ()=>{ if(S.avl!==cache) return; cache.set(k,{state:"err",msg:"COS could not ask this unit's cameras. Check your connection and try again.",at:Date.now()}); redraw(); }); };
  if(!got || (got.state==="ok" && Date.now()-got.at>AV_KEEP_MS)) load();
  const now=cache.get(k);
  const head=h("p",{class:"note avhead",text:"Avigilon cameras on this unit, asked just now"});
  if(now.state==="busy") return h("div",{class:"avcams"},h("p",{class:"note",role:"status",text:"Asking this unit's Avigilon cameras… (about 10 seconds)"}));
  const again=msg=>h("div",{class:"avcams cam"},h("div",{class:"camreset"},h("p",{class:"note warn",text:msg}),
    h("button",{class:"rsb",type:"button",onclick:()=>{ cache.delete(k); redraw(); }},"Ask again")));
  if(now.state==="err") return again(now.msg);
  if(!now.cams.length) return again("No Avigilon camera answered on ports 1400 to 1900 just now. The unit may be off or its router may not forward these ports.");
  return h("div",{class:"avcams"},head,...now.cams.map(c=>{
    const meta=[c.model, c.firmware ? "Firmware "+c.firmware : "", c.login ? "" : "Refused the stored Avigilon login",
      c.restarted ? "Restarted "+when(c.restarted.at)+(c.restarted.by ? " by "+c.restarted.by : "") : ""].filter(Boolean).join(" · ");
    return deviceRow("Camera on "+c.port, c.login ? "Online" : "Reachable", meta, camAddr(ip,{p:c.port}), null, "cam",
      c.login ? resetFlow("a:"+k+":"+c.port, "camera on "+c.port, RESET_GAP_MS, avQuestion(c.port), ()=>hooks.avigilon.restart(v.k, c.port), v) : null);
  }));
}
const avQuestion = port => "Restart the camera on port "+port+" now? It is off for about 3 minutes. No setting is changed.";
/* The two-tap Reset, shared by every kind of device: Reset, then Reset now / Cancel, then what the server said. */
function resetFlow(id, what, gap, question, run, v, label="Reset", name=what){
  S.cr = S.cr || new Map();
  const cache=S.cr, kept=cache.get(id) || {step:"idle"};
  const got = kept.step==="done" && kept.ok && Date.now()-kept.at > gap ? {step:"idle"} : kept;
  const set=next=>{ if(S.cr!==cache) return; cache.set(id,next); const open=S.openId && S.vmap && S.vmap[S.openId]; if(open && unitKeyOf(open.k)===unitKeyOf(v.k)) drawPanel(); };
  const wrap=(...kids)=>h("div",{class:"camreset","data-camera":String(id)},...kids);
  const ask=h("button",{class:"rsb",type:"button","aria-label":"Reset "+name,onclick:()=>set({step:"ask"})},label);
  if(got.step==="busy") return wrap(h("button",{class:"rsb",type:"button",disabled:true,"aria-busy":"true"},"Sending…"),h("p",{class:"note",role:"status",text:"Sending the restart to the "+what+"…"}));
  if(got.step==="ask") return wrap(
    h("p",{class:"note warn",text:question}),
    h("button",{class:"rsb go",type:"button",onclick:()=>{ set({step:"busy"});
      Promise.resolve(run())
        .then(res=>set({step:"done",ok:!!(res&&res.ok),msg:(res&&res.message)||"The restart was not sent.",at:Date.now()}),
              ()=>set({step:"done",ok:false,msg:"The restart was not sent. Check your connection and try again.",at:Date.now()})); }},"Reset now"),
    h("button",{class:"rsb no",type:"button",onclick:()=>set({step:"idle"})},"Cancel"));
  if(got.step==="done") return wrap(got.ok ? null : ask, h("p",{class:"note "+(got.ok?"rrok":"warn"),role:"status",text:got.msg}));
  return wrap(ask);
}
function resetBox(v, c){
  if(!hooks || typeof hooks.camRestart!=="function" || v.mhOnly) return null;
  const id = resetId(c, v.u.s==="v", S.cc && S.cc.get(portKey(v.k, c.p)));
  if(!id) return null;
  const kind = resetKind(c), rec = kind==="recorder";
  /* The server holds 10 minutes between restarts of one camera (30 for a recorder), so the button comes back after that. */
  return resetFlow(id, rec ? "recorder" : "camera", resetGap(kind), resetQuestion(c.name, kind), ()=>hooks.camRestart(id, v.k), v, rec ? "Reset recorder" : "Reset", c.name);
}
/* Addresses on the card (James, 3 Dec 2026: "I don't even see the current IP address and ports"). A camera answers on
   the unit's public IP at its forwarded port; inside the unit it is 192.168.10.<port/100> (1400 -> .14). */
function copyBtn(text, said){ return h("button",{class:"lk",type:"button",onclick:()=>{ try{ navigator.clipboard.writeText(text).then(()=>toast(said),()=>toast("Couldn't copy in this view.")); }catch(_){ toast("Couldn't copy in this view."); } }},"Copy"); }
function addrLine(ip, byHand){ return h("div",{class:"addr"},h("span",{class:"k",text:"Unit IP"}),h("b",{class:"ipline",text:ip}),byHand ? h("small",{text:"typed by hand"}) : null,copyBtn(ip,"IP copied.")); }
function camAddr(ip, c){
  if(!c.p) return null;
  const at = ip ? ip+":"+c.p : "Port "+c.p;
  return h("span",{class:"camaddr"},h("b",{text:at}),h("small",{text:"Inside 192.168.10."+(c.p/100)}),ip ? copyBtn(at,"Address copied.") : null);
}
/* James, 11 Dec 2026: Rangers and NVR units open their web page on the unit IP at 81 (usually), 80, or 1900, not at a
   camera's 1400-1700 port. */
const NVR_WEB_PORTS = [81, 80, 1900];
const nvrWeb = v => !!v && (v.type==="Ranger" || v.type==="Spotter");
/* A Ranger is one NVR: only the unit's web page. A Spotter can carry several cameras, each with its own page, so it
   keeps those links beside the unit's 81/80/1900. */
const nvrOnly = v => !!v && v.type==="Ranger";
/* James, 11 Dec 2026: "Get them all but hide them in a collapsing area. 80-81-1400-1500-1600-1700". Every Star4Live
   unit's card has the six web ports on the unit IP, folded away under the camera list's own links. */
const ALL_WEB_PORTS = [80, 81, 1400, 1500, 1600, 1700];
function webPorts(ip){
  return h("div",{class:"camaddr ports"},...ALL_WEB_PORTS.map(port=>h("a",{class:"lk camlk",href:"http://"+ip+(port===80?"":":"+port),target:"_blank",rel:"noopener noreferrer"},"Web :"+port)));
}
function allPortsFold(ip){
  return h("details",{class:"allports"},h("summary",{text:"All web ports ("+ALL_WEB_PORTS.join(", ")+")"}),webPorts(ip));
}
function nvrLinks(ip){ return NVR_WEB_PORTS.map(port=>h("a",{class:"lk camlk",href:"http://"+ip+(port===80?"":":"+port),target:"_blank",rel:"noopener noreferrer"},"Web :"+port)); }
function portRows(ip, ports){ return h("div",{class:"camaddr ports"},...ports.map(([label,port,proto])=>h("a",{class:"lk camlk",href:proto+"://"+ip+((port===80||port===443)?"":":"+port),target:"_blank",rel:"noopener noreferrer"},label+" :"+port))); }
/* The unit's InHand router, from the 30-minute InHand pull. A hint only: router up never means the cameras are up.
   No SIM numbers ever reach the board. The router page is plain http on a public address, so it opens in a new tab. */
const ROUTER_FEED_BEHIND_MS = 150*60000; // five missed half-hour pulls
const secOf = iso => { const t=Date.parse(iso||""); return isFinite(t) ? Math.round(t/1000) : 0; };
/* Restart the router from the card (James, 12 Dec 2026: COS may change InHand when it helps the team). The one
   command COS sends to InHand. Offered only while InHand shows the router connected, because a restart cannot reach a
   router that is off. Two taps on the card, never a browser dialog. The server checks the person (Owner or IT), that
   the router is online, and the limits (30 minutes between restarts of one router), and logs who asked and when. */
function restartBox(r, st, unit, place){
  if(!hooks || typeof hooks.onRouterRestart!=="function" || !r.canRestart) return null;
  /* Link in doubt: the server refuses the restart, so the card does not offer it. The note above it says why. */
  if(r.linkDoubt) return null;
  /* Shop trial: until the first restart is confirmed on a shop router, a field unit's card does not offer it. */
  if(S.restartShopOnly!==false && place!=="shop") return null;
  const key=unitKeyOf(unit); S.rr = S.rr || new Map();
  const got=S.rr.get(key) || {step:"idle"};
  const cache=S.rr;
  const set=next=>{ if(S.rr!==cache) return; cache.set(key,next); const open=S.openId && S.vmap && S.vmap[S.openId]; if(open && unitKeyOf(open.k)===key) drawPanel(); };
  const last = r.restartAt ? h("p",{class:"note rrlast",text:"Last restarted from COS "+when(secOf(r.restartAt))+(r.restartBy ? " by "+r.restartBy : "")+"."}) : null;
  const wrap=(...kids)=>h("div",{class:"rrst",id:"rtrRestart"},...kids);
  const ask=h("button",{class:"rrbtn",type:"button",id:"rtrRestartAsk",onclick:()=>set({step:"ask"})},
    h("b",{text:"Restart router"}),h("span",{text:"For a router that is on while its cameras do not answer"}));
  if(got.step==="busy") return wrap(h("p",{class:"note",role:"status",text:"Sending the restart to InHand…"}));
  if(got.step==="done") return wrap(h("p",{class:"note "+(got.ok?"rrok":"warn"),role:"status",text:got.msg}), got.ok||st!=="ok" ? null : ask, last);
  if(st!=="ok") return last ? wrap(last) : null;
  if(got.step==="ask") return wrap(
    h("p",{class:"note warn",text:"Restart this router now? It drops for about 2 minutes, and every camera on it drops with it."}),
    h("div",{class:"rrgo"},
      h("button",{class:"rrbtn go",type:"button",id:"rtrRestartGo",onclick:()=>{ set({step:"busy"});
        Promise.resolve(hooks.onRouterRestart(r.unit||unit))
          .then(res=>set({step:"done",ok:!!(res&&res.ok),msg:(res&&res.message)||"The restart was not sent."}),
                ()=>set({step:"done",ok:false,msg:"The restart was not sent. Check your connection and try again."}))
          .then(()=>{ void loadRouters(); }); }},"Restart now"),
      h("button",{class:"rrbtn",type:"button",id:"rtrRestartNo",onclick:()=>set({step:"idle"})},"Cancel")));
  return wrap(ask, last);
}
function routerCheckBox(v, item, mismatch){
  if(!S.routerProducts || typeof hooks?.loadRouters!=="function") return null;
  const check = S.routerCheck?.id===v.id ? S.routerCheck : null;
  const pending = !!check?.pending;
  let result=null;
  if(check && !pending){
    if(check.error) result={title:"Check incomplete",step:"COS could not read the latest router links. Check your connection and try again."};
    else if(mismatch || (check.productId && check.productId!==item?.productId))
      result={title:"Product ID changed or conflicted",step:"Compare the camera’s A# with mHelp and the installed serial. Confirm both in InHand Routers before changing any link.",
        evidence:check.productId ? "Expected A#"+check.productId+" on "+v.name+"." : ""};
    else if(!item) result={title:"No verified Product ID",step:"Find the A# on the mHelp equipment record. Open InHand Routers and search for that A# to see its next step."};
    else result=diagnoseRouter(item,S.routerDetails,Date.now(),S.rd);
  }
  return h("div",{class:"rcheck"},
    h("button",{id:"rtrCheck",class:"rcgo",type:"button",disabled:pending,"aria-busy":String(pending),onclick:()=>{
      if(!S.routerProducts || S.openId!==v.id || (S.routerCheck?.id===v.id && S.routerCheck.pending)) return;
      void loadRouters({id:v.id,productId:v.u.pid || check?.productId || item?.productId || "",pending:true});
    }},pending ? "Checking router…" : "Check & Fix"),
    result ? h("div",{class:"rcout",id:"rtrCheckResult",role:"status","aria-live":"polite"},
      h("b",{text:result.title}),result.step ? h("span",{text:result.step}) : null,
      result.evidence ? h("span",{class:"note",text:result.evidence}) : null) : null);
}
function routerReviewButton({r,item,issue,mismatch},diagnosis=false){
  if(typeof hooks?.onScreen!=="function") return null;
  const exact = item?.placement==="FIELD" && !mismatch && S.routerProducts?.get(item.productId)===item;
  const label = diagnosis ? "Fix router link" : exact && (issue || !r) ? "Open A#"+item.productId+" in InHand Routers" : "Open InHand Routers";
  return h("button",{class:diagnosis ? null : "lk",type:"button",id:diagnosis ? "diagRouterFix" : "rtrReview",onclick:()=>{
    if(!S.rd) return;
    requestRouterCheck(exact && S.routerProducts?.get(item.productId)===item ? item.productId : "");
    hooks.onScreen("InHand Routers");
  }},label);
}
function routerBox(v){
  if(!S.rd) return null;
  const ih = inhandNow(v.u);
  const {r, item, issue, mismatch, provider} = ih;
  if(v.mhOnly && (!item || item.placement!=="FIELD" || !item.issue)) return null;
  const check = routerCheckBox(v,item,mismatch);
  const goScreen = routerReviewButton(ih);
  if(issue || !r){
    return h("div",{class:"box rtr",id:"rtrBox"},h("h3",{text:"Router"}),
      check,
      provider ? h("p",{class:"note",text:provider+" · No InHand link required."}) :
        h("p",{class:"note warn",id: r?.linkDoubt ? "rtrLinkDoubt" : null,text:issue || "No InHand router is linked to this unit in COS. Verify the provider and installed serial before linking."}),
      item ? h("p",{class:"note",text:item.label+" · A# "+item.productId}) : null,
      r?.serial ? h("p",{class:"note",text:"Saved serial · "+r.serial}) : null,
      goScreen ? h("div",{class:"links"},goScreen) : null);
  }
  const fresh = routerCurrent(r);
  const st = !fresh ? "unk" : r.status==="online" ? "ok" : r.status==="offline" ? "bad" : "unk";
  const stText = st==="ok" ? "Connected" : st==="bad" ? "Offline" : "Unknown";
  const kids=[h("h3",{text:"Router"}),check,
    h("div",{class:"rtop"},h("span",{class:"cst "+st,text:stText}),
      h("span",{class:"note",text: r.at ? (fresh ? "InHand read "+when(secOf(r.at)) : "No InHand reading since "+when(secOf(r.at))) : "No InHand reading yet"}))];
  /* Green only when the router is connected. An offline router's page will not open, and a green button next to a red
     Offline read as "online" (James, 25 Nov, Sniper 168). */
  if(fresh && r.ip && IPV4.test(r.ip)) kids.push(h("a",{class:"rbtn"+(st==="ok"?"":" off"),href:"http://"+r.ip+":"+(r.port||8080),target:"_blank",rel:"noopener noreferrer"},
    h("b",{text:"Open router (:"+(r.port||8080)+")"}),h("span",{text: st==="ok" ? "Opens the router's own page in a new tab" : st==="bad" ? "The router is offline, so its page will not open until it is back. Last known address." : "No fresh InHand reading, so the page may not open."})));
  /* Bug fixed 26 Nov: this "no IP" line had slipped under the offline warning's if, so it showed on every connected router. */
  if(!(r.ip && IPV4.te…37500 tokens truncated…length ? h("p",{class:"note s-issues",text:mgPlural(late.length,"email")+" sent 3 or more days ago with no answer marked. Follow up with the vendor."}) : null,
    other.length ? h("p",{class:"note s-down",text:mgPlural(other.length,"email")+" did not go out cleanly. Check below."}) : null,
    VQ.err ? h("p",{class:"note",role:"alert",text:VQ.err}) : null,
    ...other.map(row), ...waiting.map(row),
    h("p",{class:"note",text:"Mark an email done when the vendor confirms. It leaves this list and stays on the unit card."}),
    VQ.data.done.length ? h("div",{class:"links"},h("button",{class:"lk",type:"button",onclick:()=>{ VQ.done=!VQ.done; mgDraw("ven"); }},VQ.done?"Hide the last done":"Show the last done ("+VQ.data.done.length+")")) : null,
    ...(VQ.done ? VQ.data.done.map(r=>h("p",{class:"note",text:(VKIND[r.kind]||"Email")+" · "+r.unit+" · done by "+r.by+(r.at?" · "+mgWhen(r.at):"")+(r.note?" · "+r.note:"")})) : []));
}
async function vqClose(){
  const c=VQ.close; if(!c || VQ.busy) return;
  const eye=String(c.eye||"").toUpperCase().replace(/\s/g,"");
  if(eye && !/^EYE\d{3,8}$/.test(eye)){ c.err="Enter EYE followed by 3 to 8 digits."; mgDraw("ven"); return; }
  VQ.busy=true; c.err=""; mgDraw("ven");
  try{ VQ.data=await hooks.vendor.close(c.id, String(c.note||"").trim(), eye); VQ.close=null; toast(eye ? "Done. "+eye+" is saved on the unit." : "Done.", 6000); }
  catch(x){ c.err=(x && x.message) || "That could not be saved."; }
  VQ.busy=false; mgDraw("ven");
}
const simSplit = t => String(t||"").split(/[\r\n,;]+/).map(x=>x.replace(/[^0-9A-Za-z]/g,"")).filter(Boolean);
function mgSims(d){
  const title=h("h3",{text:"SIM drawer"});
  const g=d.sims;
  if(!g) return h("div",{class:"box"},title,h("p",{class:"note",text:"The SIM drawer could not be read just now."}));
  const by=st=>g.cards.filter(c=>c.status===st);
  const inDrawer=by("in_drawer"), out=g.cards.filter(c=>c.status==="in_unit"||c.status==="on_truck"), bad=g.cards.filter(c=>c.status==="bad"||c.status==="deactivated");
  const tab=(key,label,n)=>h("button",{type:"button",class:"lk"+(SIMF.show===key?" on":""),"aria-pressed":String(SIMF.show===key),onclick:()=>{ SIMF.show=key; SIMF.all=false; SIMF.mark=null; mgDraw("sim"); }},label+" ("+n+")");
  const shown=SIMF.show==="out"?out:SIMF.show==="bad"?bad:inDrawer;
  const rows=(SIMF.all?shown:shown.slice(0,12)).map(simRow);
  return h("div",{class:"box",id:"mgSimBox"},title,
    h("p",{class:"big",text:mgPlural(inDrawer.length,"SIM")+" in the drawer."}),
    h("p",{class:"note",text:out.length+" out in units or on trucks · "+bad.length+" bad or deactivated."}),
    simRule(g),
    g.notListed.length ? h("div",{class:"prow s-issues"},h("div",{class:"pmain"},h("span",{class:"name",text:mgPlural(g.notListed.length,"SIM")+" handed out that were not on the drawer list"}),
      h("span",{class:"sub",text:g.notListed.slice(0,5).map(x=>x.sim+" ("+x.detail+")").join(" · ")+(g.notListed.length>5?" …":"")}))) : null,
    h("div",{class:"links"},tab("in_drawer","In the drawer",inDrawer.length),tab("out","Out",out.length),tab("bad","Bad",bad.length)),
    ...(rows.length ? rows : [h("p",{class:"note",text:SIMF.show==="in_drawer" ? "No cards on the list yet. Add them below." : "None."})]),
    shown.length>12 && !SIMF.all ? h("div",{class:"links"},h("button",{class:"lk",type:"button",onclick:()=>{ SIMF.all=true; mgDraw("sim"); }},"Show all "+shown.length)) : null,
    simAddForm());
}
function simRow(c){
  const st=SIMSTATE[c.status]||SIMSTATE.removed, marking=SIMF.mark && SIMF.mark.sim===c.sim;
  const act=(status,label)=>h("button",{class:"lk",type:"button",disabled:SIMF.busy,onclick:()=>{ if(status==="in_drawer"){ simMark(c.sim,"in_drawer",""); } else { SIMF.mark={sim:c.sim,status,note:"",err:""}; mgDraw("sim"); } }},label);
  return h("div",{class:"prow "+st[1]},
    h("div",{class:"pmain"},h("span",{class:"name",text:c.sim+(c.carrier?" · "+c.carrier:"")}),
      h("span",{class:"sub",text:st[0]+(c.location?" · "+c.location:"")+(c.note?" · "+c.note:"")+(c.by?" · "+c.by:"")+(c.at?" · "+mgWhen(c.at):"")})),
    marking ? h("div",{class:"simmark",style:"grid-column:1 / -1;display:flex;flex-direction:column;gap:8px"},
      h("label",{class:"mgfield"},"Why is "+c.sim+" "+SIMF.mark.status+"?",h("input",{class:"tin",type:"text",maxlength:"300",value:SIMF.mark.note,oninput:e=>{ SIMF.mark.note=e.target.value; }})),
      SIMF.mark.err ? h("p",{class:"note",role:"alert",text:SIMF.mark.err}) : null,
      h("div",{class:"links"},h("button",{class:"fixbtn",type:"button",disabled:SIMF.busy,onclick:()=>{ if(!SIMF.mark.note.trim()){ SIMF.mark.err="Write why first."; mgDraw("sim"); return; } simMark(c.sim,SIMF.mark.status,SIMF.mark.note); }},"Save"),
        h("button",{class:"lk",type:"button",onclick:()=>{ SIMF.mark=null; mgDraw("sim"); }},"Cancel")))
    : h("div",{class:"links"},...(c.status==="in_drawer" ? [act("bad","Mark bad"),act("removed","Remove")] : [act("in_drawer","Back in drawer"),act("bad","Mark bad"),act("deactivated","Deactivated")])));
}
async function simMark(sim,status,note){
  if(SIMF.busy) return; SIMF.busy=true;
  try{ MG.data=await MGK.simMark(sim,status,note); MG.at=Date.now(); SIMF.mark=null; toast(status==="in_drawer" ? sim+" is back in the drawer." : sim+" is marked "+status+".", 6000); }
  catch(x){ if(SIMF.mark) SIMF.mark.err=(x && x.message) || "That could not be saved."; else toast((x && x.message) || "That could not be saved.", 8000); }
  SIMF.busy=false; mgDraw("sim");
}
function simAddForm(){
  if(!SIMF.open) return h("div",{class:"links"},h("button",{class:"fixbtn",type:"button",onclick:()=>{ SIMF.open=true; SIMF.done=""; mgDraw("sim"); }},"Add SIM cards"),
    SIMF.done ? h("span",{class:"note",role:"status",text:SIMF.done}) : null);
  const n=simSplit(SIMF.text).length;
  return h("div",{class:"simadd mgedit",style:"display:flex;flex-direction:column;gap:9px;margin-top:10px"},
    h("label",{class:"mgfield"},"SIM numbers (one per line, or scan them)",h("textarea",{class:"tin",rows:"5","aria-label":"SIM numbers",oninput:e=>{ SIMF.text=e.target.value; const c=$("simCount"); if(c) c.textContent=mgPlural(simSplit(SIMF.text).length,"number")+" entered"; }},SIMF.text)),
    h("p",{class:"note",id:"simCount",text:mgPlural(n,"number")+" entered"}),
    h("label",{class:"mgfield"},"Carrier",h("input",{class:"tin",type:"text",maxlength:"40",list:"simCarriers",value:SIMF.carrier,oninput:e=>{ SIMF.carrier=e.target.value; }}),
      h("datalist",{id:"simCarriers"},h("option",{value:"Simetry"}),h("option",{value:"Vendera"}))),
    h("label",{class:"mgfield"},"Note (optional)",h("input",{class:"tin",type:"text",maxlength:"300",value:SIMF.note,oninput:e=>{ SIMF.note=e.target.value; }})),
    SIMF.done ? h("p",{class:"note",role:"status",text:SIMF.done}) : null,
    SIMF.err ? h("p",{class:"note",role:"alert",text:SIMF.err}) : null,
    h("div",{class:"links"},h("button",{class:"fixbtn",type:"button",disabled:SIMF.busy,onclick:simAdd},SIMF.busy?"Adding…":"Add to drawer"),
      h("button",{class:"lk",type:"button",onclick:()=>{ SIMF.open=false; SIMF.err=""; mgDraw("sim"); }},"Close")));
}
async function simAdd(){
  const numbers=simSplit(SIMF.text);
  if(!numbers.length){ SIMF.err="Enter at least one SIM number."; mgDraw("sim"); return; }
  if(numbers.length>500){ SIMF.err="Add at most 500 at a time."; mgDraw("sim"); return; }
  SIMF.busy=true; SIMF.err=""; mgDraw("sim");
  try{ const {result,snapshot}=await MGK.simAdd(numbers,SIMF.carrier.trim(),SIMF.note.trim()); MG.data=snapshot; MG.at=Date.now();
    SIMF.done=mgPlural(result.added.length,"SIM")+" added."+(result.already.length?" "+result.already.length+" already on the list.":"")+(result.bad.length?" Not SIM numbers: "+result.bad.join(", ")+".":"");
    SIMF.text=""; SIMF.note=""; SIMF.open=result.bad.length>0; SIMF.show="in_drawer"; }
  catch(x){ SIMF.err=(x && x.message) || "The cards could not be added."; }
  SIMF.busy=false; mgDraw("sim");
}
function mgExchanges(d, idx){
  const title=h("h3",{text:"Handed between IT and Service"});
  if(d.exchanges===null) return h("div",{class:"box"},title,h("p",{class:"note",text:"The handoff log could not be read just now."}),h("div",{class:"links"},mgTool("handoffs","Open the handoffs desk")));
  const xs=d.exchanges, open=xs.filter(x=>x.state==="awaiting_service"||x.state==="discrepancy").length, show=MG.allX ? xs : xs.slice(0,5);
  return h("div",{class:"box"},title,
    h("p",{class:"big",text: !xs.length ? "No handoff is on record yet." : mgPlural(xs.length,"handoff")+" on record, "+(open ? open+" still open." : "none open.")}),
    h("div",{class:"mgxs"},...show.map(x=>mgExchange(x, idx))),
    xs.length>show.length ? h("div",{class:"links mgmore"},h("button",{class:"lk",type:"button",onclick:()=>{ MG.allX=true; mgDraw("x"); }},"Show all "+xs.length)) : null,
    h("p",{class:"note",text:"IT starts a handoff in Tech Check and Service signs for it. Each step is saved with its photos and signature."}),
    h("div",{class:"links"},mgTool("handoffs","Open the handoffs desk")));
}
function mgExchange(x, idx){ const st=MGSTATE[x.state]||[x.state.replace(/_/g," "),"s-unknown"], isOpen=!!MG.open[x.id];
  const shots=x.events.reduce((n,e)=>n+e.photos.filter(p=>p.kind!=="signature").length,0), signs=x.events.filter(e=>e.photos.some(p=>p.kind==="signature")).length;
  return h("div",{class:"prow mgx "+st[1]},
    h("button",{class:"pmain",type:"button","aria-expanded":String(isOpen),onclick:()=>{ MG.open[x.id]=!isOpen; mgDraw("x"); }},
      h("span",{class:"mgxtop"},h("span",{class:"name",text:x.items.join(", ")||"Equipment"}),h("span",{class:"pill "+st[1],text:st[0]})),
      h("span",{class:"sub"},x.purpose+" · ",h("b",{text:x.from})," to ",h("b",{text:x.to})),
      h("span",{class:"sub",text:mgWhen(x.at)+" · "+mgPlural(shots,"photo")+" · "+mgPlural(signs,"signature")+(isOpen ? "" : " · Tap to see them")})),
    isOpen ? h("div",{class:"mgxlog"},...x.events.map(mgEvent)) : null);
}
function mgEvent(e){ const signed=e.photos.some(p=>p.kind==="signature");
  return h("div",{class:"mgev"},
    h("p",null,h("b",{text:(MGKIND[e.kind]||MGKIND.other)+e.who})," · "+mgWhen(e.at)+(signed ? " · signed" : "")+(e.differences ? " · "+mgPlural(e.differences,"difference")+" recorded" : "")),
    e.photos.length ? h("div",{class:"mgshots"},...e.photos.map(mgShot)) : null,
    e.report ? h("div",{class:"links"},h("a",{class:"lk",href:e.report,target:"_blank",rel:"noopener noreferrer"},"Open the signed report")) : null);
}
/* A saved photo or signature. Its link is fetched when the handoff is opened and lasts a few minutes. */
function mgShot(p){ const s=MG.shots[p.path], label=p.kind==="signature" ? "Signature" : "Photo";
  if(s && s.url && Date.now()-s.at<240000) return h("a",{class:"mgshot"+(p.kind==="signature"?" sig":""),href:s.url,target:"_blank",rel:"noopener noreferrer"},h("img",{src:s.url,alt:label,loading:"lazy"}),h("span",{text:label}));
  if(!s || s.url){ MG.shots[p.path]={ wait:true };
    MGK.photo(p.path).then(url=>{ MG.shots[p.path]={ url:url, at:Date.now() }; },()=>{ MG.shots[p.path]={ failed:true }; }).then(()=>{ if(S.view==="manager") mgDraw("x"); }); }
  return h("span",{class:"mgshot wait",text: s && s.failed ? label+" not available" : "Loading…"});
}

/* The other COS screens. The board is the screen James works from, so its own doors go here, named as IT sees them. */
const SCREENS = [["Camera Health","Camera Health"],["InHand Routers","InHand Routers"],["Victron VRM","Victron Power"],["Unit Tracker","2027 Unit Tracker"]];
function screensRow(){
  const row=$("screensLinks"); if(!row) return;
  if(!hooks || typeof hooks.onScreen!=="function"){ $("screensRow").hidden = true; return; }
  row.replaceChildren(...SCREENS.map(([workspace,label])=>h("button",{class:"lk",type:"button",onclick:()=>hooks.onScreen(workspace)},label)));
}
function mgTools(){
  const tools=[["handoffs","Handoffs desk"],["history","Check history"],["review","Completed checks"],["attention","Needs attention"],["assign","Assign checks"],["calendar","Schedule"],["units","Equipment records"],["activity","Activity log"],["accounts","Tech accounts"],["team","Older truck screen"],["it","IT tech screen"],["service","Service tech screen"]];
  return h("div",{class:"box"},h("h3",{text:"More"}),
    h("div",{class:"links"},h("button",{class:"lk",type:"button","aria-expanded":String(MG.tools),onclick:()=>{ MG.tools=!MG.tools; mgDraw("tools"); }},MG.tools ? "Hide the Tech Check screens" : "Other Tech Check screens"),
      h("button",{class:"lk",type:"button",disabled:MG.state==="loading",onclick:()=>mgLoad(true)},MG.state==="loading" ? "Reading…" : "Read trucks again")),
    MG.tools ? h("div",{class:"links mgmore"},...tools.map(([r,l])=>mgTool(r,l))) : null,
    hooks && typeof hooks.onScreen==="function" ? h("div",{class:"links mgapps"},...SCREENS.map(([workspace,label])=>h("button",{class:"lk",type:"button",onclick:()=>hooks.onScreen(workspace)},label))) : null,
    h("p",{class:"note",text:(MG.err ? MG.err+" " : "")+(MG.at ? "Trucks and inspections read "+fmtClock.format(new Date(MG.at))+"." : "")}));
}

/* ---------- wide screens ----------
   On a desk the board is one screen: a slim bar, grouped counts, then the list and the live map side by
   side, each filling the window. The board's own width decides, so it is right at any size inside the app's frame. */
const W = { wide:false, side:false };
/* The one map lives on the Map tab, and on a wide Board tab it sits beside the list. */
function placeMap(){
  /* The board is the first screen of the day, so the map is on it, not a tab away. On a desk it sits beside the
     list; on a phone there is no room beside, so it goes under the counts and above the list. Same map either way. */
  const side = W.wide && S.view==="board", onBoard = !W.wide && S.view==="board";
  const block=$("mapBlock"), home = side ? $("boardSide") : onBoard ? $("boardList") : $("viewMap");
  /* James, 3 Dec (fix list item 5): on a phone the list comes right after the counts, so what is down shows first;
     the map follows the list. */
  if(block.parentNode!==home || (onBoard && block.nextSibling!==$("screensRow"))){ if(onBoard) $("boardList").insertBefore(block, $("screensRow")); else home.append(block); }
  block.classList.toggle("onboard", onBoard);
  $("boardSide").hidden = !side;
  /* On the board the count tiles choose what the map shows. On its own tab the map shows everything again. */
  const withList = side || onBoard;
  if(W.side!==withList){ W.side=withList; M.fitted=false; M.manualFrame=false; M.sel=null; M.w=0; if(!withList) M.f="all"; }
  sideFilter();
}
function sideFilter(){ if(!W.side) return; const f=["down","issues","unknown","up"].includes(S.filter) ? S.filter : "all"; const g = S.filter==="stands" ? "stand" : f; if(M.f!==g){ M.f=g; M.sel=null; } }
/* On a desk the tabs sit in the header beside the actions; on a phone they are first in the main content. */
function placeTabs(){
  const tabs=root.querySelector(".tabs"), bar=root.querySelector(".top .wrap"), main=root.querySelector("main");
  if(W.wide){ if(tabs.parentNode!==bar) bar.insertBefore(tabs, bar.firstChild); }
  else if(tabs.parentNode!==main) main.insertBefore(tabs, main.firstChild);
}
/* The map is as tall as the pane it is in and keeps the drawing's own shape, so all of it shows.
   It never takes the room the list beside it needs. */
function fitMap(){
  if(!W.wide) return;
  const pane = W.side ? $("boardSide") : S.view==="map" ? $("viewMap") : null; if(!pane) return;
  const above = W.side ? $("mapGo").getBoundingClientRect().height + 8 : 0;
  const tall = pane.clientHeight - above - (W.side ? 0 : 14);
  const across = $("cosb").getBoundingClientRect().width, room = across - 56 - 18 - (W.side ? 480 : 380);
  const horizontal = W.side ? pane.clientWidth : room;
  const size = Math.floor(Math.max(180, Math.min(tall, horizontal / 0.9841)));
  if(W.mh!==size){ W.mh=size; $("cosb").style.setProperty("--mh", size+"px"); }
}
function measureWide(){
  const across = $("cosb").getBoundingClientRect().width, on = across >= 840;
  $("cosb").classList.toggle("mid", across >= 680 && !on);
  $("cosb").classList.toggle("roomy", across >= 1200);
  if(W.wide!==on){ W.wide=on; $("cosb").classList.toggle("wide",on); placeTabs(); placeMap(); if(S.meta) render(); }
}
/* The app can give the board more room without the window changing size, so the board watches its own size. */
function watchWidth(){
  if(typeof ResizeObserver!=="function") return;
  // Moving the controls can resize this same element at the 840px breakpoint.
  // Coalesce changes and finish layout outside the observer's delivery cycle.
  let frame=0;
  const seen=new ResizeObserver(()=>{
    if(frame) return;
    frame=requestAnimationFrame(()=>{
      frame=0; measureWide();
      if(S.meta && (S.view==="map" || W.side)){ fitMap(); sizeMap(); paint(); }
    });
  });
  seen.observe($("cosb")); cleanups.push(()=>{ seen.disconnect(); cancelAnimationFrame(frame); });
}
/* ---------- the TV board ---------- */
/* The same reading and the same count as the board, drawn to be read from across the shop. Nothing on it needs
   a tap: it lists the field units that are down or have camera issues, and walks the map one area at a time. */
const TV = { on:false, step:0, scr:0, pages:1, listPages:1, kind:"field", count:1, every: Math.max(5, Math.min(300, (hooks && +hooks.tvEvery) || 10)), turn:null, tick:null, areas:[], rows:[], vs:[], c:null, sets:null, set:null };
/* The wall screen takes turns between screens. Which ones, in what order and for how long is kept on this
   screen (per browser), so the shop TV and a phone can each have their own. Storage can be missing: never throw. */
const TV_SCREENS = [["power","Helios power"],["recon","Recons"],["down","Down units"],["field","Field totals"],["sched","Today's schedule"],["wall","Video wall"]];
const TV_NAME = Object.fromEntries(TV_SCREENS);
const TV_SET_KEY = "cos-tv-screens";
function tvSaved(){
  let v=null; try{ v=JSON.parse(localStorage.getItem(TV_SET_KEY)||"null"); }catch(_){ v=null; }
  const ids=TV_SCREENS.map(x=>x[0]);
  const order=(v && Array.isArray(v.order)) ? v.order.filter((id,i,a)=>ids.includes(id) && a.indexOf(id)===i) : [];
  for(const id of ids) if(!order.includes(id)) order.push(id);
  const off={}; if(v && Array.isArray(v.off)) for(const id of v.off) if(ids.includes(id)) off[id]=true;
  const every=(v && Number.isFinite(+v.every) && +v.every>0) ? Math.max(5,Math.min(300,Math.round(+v.every))) : 0;
  return {order, off, every};
}
function tvSave(){ try{ localStorage.setItem(TV_SET_KEY, JSON.stringify({order:TV.set.order, off:TV.set.order.filter(id=>TV.set.off[id]), every:TV.every})); }catch(_){} }
TV.set = tvSaved(); if(TV.set.every) TV.every = TV.set.every;
/* The TV board is a wall screen: a reload must not drop it back to the board.
   Only Exit TV or Escape turns it off, so the choice is remembered per browser
   and read back at start. Storage can be unavailable, so never let it throw. */
const TV_KEY = "cos-tv-board";
function tvRemember(on){ try{ on ? localStorage.setItem(TV_KEY,"1") : localStorage.removeItem(TV_KEY); }catch(_){} }
function tvWanted(){ try{ return localStorage.getItem(TV_KEY)==="1"; }catch(_){ return false; } }
const TVAREAS = [["Houston",29.80,-95.42],["Austin",30.27,-97.74],["San Antonio",29.45,-98.50],["Dallas–Fort Worth",32.80,-97.00]];
const tvClockFmt = new Intl.DateTimeFormat("en-US",{hour:"numeric",minute:"2-digit",timeZone:TZ});
const tvDayFmt = new Intl.DateTimeFormat("en-US",{weekday:"long",month:"short",day:"numeric",timeZone:TZ});
function tvNow(){ const d=new Date(); $("tvClock").textContent=tvClockFmt.format(d); $("tvDate").textContent=tvDayFmt.format(d)+" · CT"; }
function tvRow(v){
  const more=[];
  if(v.side) more.push(v.side.replace("/"," of ")+" online");
  if(v.status==="down"){ const r=routerRead(v.u); if(r.off) more.push("router down too"); else if(r.on) more.push("router up"); }
  if((v.status==="down"||v.status==="issues") && v.u && v.u.lo>0) more.push(lastSeenLine(v.u.lo, feedNowMs(), v.u.lv));
  return h("div",{class:"tvrow s-"+v.status},
    h("span",{class:"name",text:v.name}),
    h("span",{class:"pill",text:LABEL[v.status]}),
    h("span",{class:"site"},v.site||"No site on record", more.length ? h("span",{class:"more",text:" · "+more.join(" · ")}) : null));
}
function tvLine(name,pill,cls,site,more){
  return h("div",{class:"tvrow s-"+cls}, h("span",{class:"name",text:name}), h("span",{class:"pill",text:pill}), h("span",{class:"site"}, site, more ? h("span",{class:"more",text:" · "+more}) : null));
}
const tvIsHelios = v => /^HELIOS/i.test(v.name||"");
const tvIsRecon = v => !!(v.u && v.u.s==="r");
const tvInField = v => ["down","issues","unknown","up","nm"].includes(v.status);
/* Helios: the battery decides the colour. Under 20% is the same line the board uses for "out of power". */
function tvPowerRow(v){
  const p=v.u && v.u.pw, live=!!p && typeof p.b==="number" && p.q!=="off" && p.q!=="stale" && p.q!=="none";
  const cls=!live ? "unknown" : p.b<20 ? "down" : p.b<40 ? "issues" : "up";
  const pill=!live ? "No reading" : p.b<20 ? "Low battery" : (p.f && p.f.s==="charging") ? "Charging" : (p.f && p.f.s==="draining") ? "On battery" : "Holding";
  return tvLine(v.name, pill, cls, tvInField(v) ? (v.site||"No site on record") : (LABEL[v.status]||"In shop"), powerFoldLine(p, Date.now()));
}
/* James, 12 Dec 2026: one TV screen read 192 in the field, "191 units" and a row adding to 188. A row counted its
   map pins (not-monitored units included, units with no pin left out). Each row now counts the same camera units
   as the tiles; "All field units" is the tiles' own count, pin or no pin. */
const TV_HEALTH = ["up","down","issues","unknown"];
function tvAreaCount(a){
  const cnt={};
  if(a.all && TV.c) for(const k of TV_HEALTH) cnt[k]=TV.c[k]|0;
  else for(const q of a.pts) if(TV_HEALTH.includes(q.v.status)) cnt[q.v.status]=(cnt[q.v.status]||0)+1;
  return {cnt, n:TV_HEALTH.reduce((t,k)=>t+(cnt[k]||0),0)};
}
function tvAreaRow(a){
  const {cnt, n}=tvAreaCount(a), bits=[(cnt.up||0)+" up"]; if(cnt.down) bits.push(cnt.down+" down"); if(cnt.issues) bits.push(cnt.issues+" with camera issues"); if(cnt.unknown) bits.push(cnt.unknown+" unknown");
  const row=tvLine(a.name, n+(n===1?" unit":" units"), cnt.down ? "down" : cnt.issues ? "issues" : "up", bits.join(" · "), "");
  row.classList.add("tvcount"); // a count is not a status: the pill stays plain, the edge keeps the area's colour
  return row;
}
/* What each screen has to show, from the reading the board already holds. Nothing is read again. */
/* ---------- Today's schedule (James: the tech, the job and what they are doing) ----------
   Times are Chicago times. Nothing here decides a camera status; gold marks the time now, never a unit's state. */
const CT_TIME = new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",hour:"numeric",minute:"2-digit"});
const CT_LONG = new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",weekday:"long",month:"long",day:"numeric"});
const CT_HOUR = new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",hour:"numeric",hourCycle:"h23"});
const SCHED_OLD_MIN = 45;
const ctTime = ms => CT_TIME.format(new Date(ms)).replace(":00 "," ");
const ctHour = ms => { const d=new Date(ms); return +CT_HOUR.format(d) + d.getUTCMinutes()/60; };
/* Where each job stands right now. Done in mHelp wins; then the clock. */
function jobState(j, now){
  if(j.stage==="withdrawn") return ["off","Withdrawn"];
  if(j.stage==="done") return ["done","Done"];
  if(j.stage==="return") return ["back","Return trip needed"];
  if(j.allDay) return ["now","Today"];
  if(now>=j.start && now<j.end) return ["now","On the job now"];
  if(now>=j.end) return ["late","Past its window"];
  return ["next","Coming up"];
}
function schedToday(){
  const sc=S.sched; if(!sc) return null;
  if(sc.day!==chicagoDay(new Date())) return {jobs:[], old:true, stale:true, readAt:sc.readAt};
  const old=!sc.readAt || (Date.now()-sc.readAt)/60000 > SCHED_OLD_MIN;
  return {jobs:sc.jobs.slice().sort((a,b)=>a.start-b.start||String(a.tech||"~").localeCompare(String(b.tech||"~"))), old, readAt:sc.readAt};
}
/* One card per tech: what they are on now, what is next, and how the day is going. */
function schedTechs(jobs){
  const now=Date.now(), techs=[];
  for(const j of jobs){ const k=j.tech||"Not assigned"; let t=techs.find(x=>x.name===k); if(!t){ t={name:k,jobs:[]}; techs.push(t); } t.jobs.push(j); }
  for(const t of techs){
    const st=t.jobs.map(j=>jobState(j,now)[0]);
    t.now=t.jobs.find((j,i)=>st[i]==="now"&&!j.allDay)||t.jobs.find((j,i)=>st[i]==="now")||null;
    t.next=t.jobs.find((j,i)=>st[i]==="next")||null;
    t.done=st.filter(x=>x==="done").length; t.total=t.jobs.filter(j=>j.stage!=="withdrawn").length;
    t.back=t.jobs.filter((j,i)=>st[i]==="back"); t.late=t.jobs.filter((j,i)=>st[i]==="late");
  }
  /* Whoever is on a job now first, then by their next start. */
  const key=t=>t.now ? t.now.start : t.next ? t.next.start : 9e15;
  return techs.sort((a,b)=>(Number(!a.now)-Number(!b.now))||(key(a)-key(b))||a.name.localeCompare(b.name));
}
/* "Phoenix Forest Oak Middle School - Ft. Worth" already says Fort Worth. */
const schedSays = (site, place) => { const last=String(place).trim().split(/\s+/).pop().toLowerCase(); return !!last && String(site).toLowerCase().includes(last); };
const span2 = j => j.allDay ? "All day" : ctTime(j.start).replace(/ [AP]M$/, ctTime(j.start).slice(-2)===ctTime(j.end).slice(-2) ? "" : ctTime(j.start).slice(-3))+"–"+ctTime(j.end);
function tvTechRow(t){
  const now=Date.now();
  const where=j=>[h("em",{text:j.job}), " · ", h("span",{text:j.site}), ...(j.place && !schedSays(j.site,j.place) ? [h("span",{class:"tvtplace",text:" · "+j.place})] : [])];
  let main;
  if(t.now){
    const j=t.now, p=j.allDay ? null : Math.max(0,Math.min(1,(now-j.start)/Math.max(1,j.end-j.start)));
    main=h("div",{class:"tvtnow"},
      h("div",{class:"tvtlab"}, h("b",{text:"Now"}), h("span",{text:span2(j)})),
      h("div",{class:"tvtwhere"}, ...where(j)),
      ...(j.what ? [h("div",{class:"tvtwhat",text:j.what})] : []),
      ...(p===null ? [] : [h("div",{class:"tvtbar"}, h("i",{style:"width:"+(p*100).toFixed(1)+"%"}))]));
  } else {
    const word = t.total && t.done>=t.total ? "Day done" : t.next && t.done===0 && !t.late.length ? "Not started yet" : "Between jobs";
    main=h("div",{class:"tvtnow idle"}, h("div",{class:"tvtlab"}, h("b",{text:word})));
  }
  const more=[];
  if(t.next) more.push(h("div",{class:"tvtnext"}, h("b",{text:"Next"}), h("span",{class:"tvtwhen",text:ctTime(t.next.start)}), h("span",{class:"tvtwhere"}, ...where(t.next))));
  if(t.back.length) more.push(h("div",{class:"tvtnote",text:"Return trip needed · "+t.back.map(j=>j.site).join(" · ")}));
  if(t.late.length) more.push(h("div",{class:"tvtnote",text:"Not marked done in mHelp · "+t.late.map(j=>j.site).join(" · ")}));
  return h("div",{class:"tvtech"+(t.now?" on":"")},
    h("div",{class:"tvthead"}, h("span",{class:"tvtname",text:t.name}),
      h("span",{class:"tvtcount"}, h("b",{text:String(t.done)}), " of "+t.total+" done")),
    main, ...more);
}
/* The day at a glance: one lane per tech, each job where it sits in the day, and a gold line for now. */
function drawDay(today){
  const box=$("tvDay"), jobs=today.jobs.filter(j=>!j.allDay), now=Date.now();
  const lanes=[]; for(const j of jobs){ const k=j.tech||"Not assigned"; let l=lanes.find(x=>x.name===k); if(!l){ l={name:k,jobs:[]}; lanes.push(l); } l.jobs.push(j); }
  const span=j=>{ const a=ctHour(j.start), e=ctHour(j.end); return [a, Math.max(a+.25, e<a ? 24 : e)]; };
  let from=Math.min(7, ...jobs.map(j=>Math.floor(span(j)[0]))), to=Math.max(18, ...jobs.map(j=>Math.ceil(span(j)[1])));
  from=Math.max(0,from); to=Math.min(24,Math.max(from+4,to));
  const pct=hr=>((Math.max(from,Math.min(to,hr))-from)/(to-from)*100).toFixed(2)+"%";
  const lab=hr=>hr===0||hr===24?"12a":hr===12?"12p":hr>12?(hr-12)+"p":hr+"a";
  const ticks=[]; for(let hr=from; hr<=to; hr++) ticks.push(h("span",{class:"tvdtick",style:"left:"+pct(hr),text:lab(hr)}));
  const nowHr=ctHour(now), showNow=nowHr>=from && nowHr<=to;
  /* Jobs that overlap in one tech's day stack in rows instead of covering each other. */
  for(const l of lanes){ const ends=[]; l.row=new Map();
    for(const j of l.jobs.slice().sort((x,y)=>span(x)[0]-span(y)[0])){ const [a,b]=span(j); let r=ends.findIndex(e=>e<=a+1e-6); if(r<0){ r=ends.length; ends.push(b); } else ends[r]=b; l.row.set(j,r); }
    l.rows=Math.max(1,ends.length); }
  const initials=n=>n.split(/\s+/).filter(Boolean).map(w=>w[0]).slice(0,2).join("").toUpperCase();
  const lane=l=>h("div",{class:"tvdlane"},
    h("div",{class:"tvdwho"}, h("span",{class:"tvdmark",text:initials(l.name)}),
      h("div",{class:"tvdwhotxt"}, h("div",{class:"tvdname",text:l.name.replace(" ","\n")}),
        h("div",{class:"tvdsub",text:l.jobs.length+(l.jobs.length===1?" job":" jobs")}))),
    h("div",{class:"tvdtrack"}, ...l.jobs.map(j=>{
      const [a,b]=span(j), st=jobState(j,now)[0], r=l.row.get(j), n=l.rows;
      const top=(4+r*92/n).toFixed(2), tall=(92/n-(n>1?2:0)).toFixed(2);
      return h("div",{class:"tvdjob st-"+st+(n>1?" packed":""), style:"left:"+pct(a)+";width:calc("+pct(b)+" - "+pct(a)+");top:"+top+"%;bottom:auto;height:"+tall+"%", title:j.site},
        h("b",{text:j.site}), h("span",{text:ctTime(j.start)+" · "+j.job}), ...(j.what ? [h("em",{text:j.what})] : []), h("i",{text:ctTime(j.start).replace(/:00/,"").replace(/ ([AP])M$/,(m,x)=>x.toLowerCase())}));
    })));
  const all=today.jobs.filter(j=>j.allDay);
  box.style.setProperty("--hrs", String(to-from));
  box.style.setProperty("--lanes", String(Math.max(2,lanes.length)));
  box.replaceChildren(...[
    h("div",{class:"tvdhead"}, h("div",{}), h("div",{class:"tvdticks"}, ...ticks)),
    h("div",{class:"tvdnowrow"}, h("div",{}), h("div",{class:"tvdnowlab"}, ...(showNow ? [h("span",{style:"left:"+pct(nowHr),text:"Now · "+ctTime(now)})] : []))),
    h("div",{class:"tvdlanes"}, ...[showNow ? h("div",{class:"tvdpast",style:"--x:"+pct(nowHr)}) : null, ...lanes.map(lane), showNow ? h("div",{class:"tvdnow",style:"--x:"+pct(nowHr)}) : null].filter(Boolean)),
    all.length ? h("div",{class:"tvdall"}, h("b",{text:"All day"}), " · "+all.map(j=>(j.tech||"Not assigned")+": "+j.site).join(" · ")) : null].filter(Boolean));
}
function tvBuild(){
  const vs=TV.vs||[], c=TV.c||{}, byName=(a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true});
  const rank=v=>{ const r={down:0,issues:1,unknown:2,up:3,nm:4}[v.status]; return r==null ? 5 : r; };
  const helios=vs.filter(tvIsHelios).sort((a,b)=>(Number(tvInField(b))-Number(tvInField(a)))||byName(a,b));
  const recon=vs.filter(tvIsRecon).sort((a,b)=>(rank(a)-rank(b))||byName(a,b));
  const down=[...vs.filter(v=>v.status==="down").sort(byName), ...vs.filter(v=>v.status==="issues").sort(byName)];
  const nDown=down.filter(v=>v.status==="down").length, said=[]; if(nDown) said.push(nDown+" down"); if(down.length-nDown) said.push((down.length-nDown)+" with camera issues");
  const hf=helios.filter(tvInField).length, rf=recon.filter(tvInField), rd=rf.filter(v=>v.status==="down").length;
  const field=(c.down|0)+(c.issues|0)+(c.up|0)+(c.unknown|0);
  TV.sets={
    power:{rows:helios, row:tvPowerRow, only:tvIsHelios, head:hf+" in the field · "+(helios.length-hf)+" in the shop"},
    recon:{rows:recon, row:tvRow, only:tvIsRecon, head:rf.length+" in the field"+(rd ? " · "+rd+" down" : "")},
    down:{rows:down, row:tvRow, only:v=>v.status==="down"||v.status==="issues", head:said.join(" · "), none:["Nothing is down.","No field unit is down or showing camera issues on this reading."]},
    field:{rows:TV.areas, row:tvAreaRow, only:null, head:field+" in the field · "+(c.up|0)+" up"},
  };
  const today=schedToday(), techs=today ? schedTechs(today.jobs) : [];
  TV.today=today;
  const tally=k=>today ? today.jobs.filter(j=>jobState(j,Date.now())[0]===k).length : 0;
  const bits=today && today.jobs.length ? [today.jobs.length+(today.jobs.length===1?" job":" jobs"), tally("now")+" on the job", tally("done")+" done"] : [];
  TV.sets.sched={rows:techs, row:tvTechRow, only:()=>false,
    head:bits.join(" · ")+(today && today.jobs.length && today.old ? " · old: mHelp last read "+(today.readAt ? ctTime(today.readAt) : "never") : ""),
    none:["Nothing scheduled today.","mHelpDesk has no appointments for today."]};
  /* James, 11 Dec 2026: the video wall on the TV. Field cameras with a picture, down ones first. */
  const wall=(WALL.cams||[]).map(c=>Object.assign({c},wallState(c))).filter(x=>!x.shop && x.c.url)
    .sort((a,b)=>({down:0,unknown:1,up:2}[a.st]-{down:0,unknown:1,up:2}[b.st]) || a.c.unit.localeCompare(b.c.unit,undefined,{numeric:true}) || a.c.camera.localeCompare(b.c.camera,undefined,{numeric:true}));
  const wd=wall.filter(x=>x.st==="down").length;
  TV.sets.wall={rows:wall, row:null, only:()=>false, head:wall.length+" cameras"+(wd ? " · "+wd+" down" : ""), none:["No pictures yet.","The video wall has no pictures to show."]};
}
/* The video wall fills the screen: pictures in a grid, as many pages as it takes. */
const TV_WALL_PER = 12;
function tvWallDraw(){
  const box=$("tvWall"), rows=TV.sets.wall.rows, pages=Math.max(1,Math.ceil(rows.length/TV_WALL_PER)), page=TV.step%pages;
  TV.listPages=pages;
  if(S.view!=="wall") wallHotReset();
  box.replaceChildren(
    h("div",{class:"tvwhead"},h("b",{text:"Video wall"}),h("span",{text:" · "+TV.sets.wall.head}),pages>1 ? h("span",{class:"tvstep",text:(page+1)+" / "+pages}) : null),
    h("div",{class:"tvwgrid"},...rows.slice(page*TV_WALL_PER,page*TV_WALL_PER+TV_WALL_PER).map(x=>h("div",{class:"tvwtile w-"+x.st},
      h("div",{class:"wpic"},...wallFace(x.c,true),h("span",{class:"wst",text:WALL_WORD[x.st]})),
      h("div",{class:"wcap"},h("b",{text:x.c.camera}),h("small",{text:[x.c.unit,x.site].filter(Boolean).join(" · ")}))))));
}

/* The screens that take a turn: ticked, in the saved order, and with something on them. Field totals always has. */
function tvActive(){
  const s=TV.sets, ticked=TV.set.order.filter(id=>!TV.set.off[id]);
  const on=ticked.filter(id=>id==="field" || s[id].rows.length);
  return on.length ? on : [ticked[0] || "field"];
}
function tvShow(){
  tvBuild();
  const on=tvActive(); TV.count=on.length; TV.scr=((TV.scr%on.length)+on.length)%on.length; TV.kind=on[TV.scr];
  const set=TV.sets[TV.kind]; TV.rows=set.rows; M.only=set.only; M.sel=null;
  /* A screen about one kind of unit names its pins, while they are few enough to read from across a room. */
  M.names=!!set.only && TV.kind!=="down" && M.pts.filter(q=>set.only(q.v)).length<=20;
  const isWall=TV.kind==="wall";
  $("tvGrid").hidden=isWall; $("tvWall").hidden=!isWall;
  if(isWall) tvWallDraw(); else { tvList(); tvTour(); }
  TV.pages=Math.max(TV.listPages||1, TV.kind==="field" ? TV.areas.length : 1);
  if(TV.step>=TV.pages) TV.step=0;
  $("tvScr").textContent=(on.length>1 ? "Screen "+(TV.scr+1)+" of "+on.length+" · " : "")+TV_NAME[TV.kind]+" · "+TV.every+" s each";
}
/* One step on: the next page of this screen, and after its last page the next screen. */
function tvNext(d){
  TV.step+=d;
  if(TV.step>=Math.max(1,TV.pages||1)){ TV.step=0; TV.scr++; } else if(TV.step<0){ TV.step=0; TV.scr--; }
  tvShow();
}
/* As many rows as fit, never a cut-off one. More than fit take turns, a screenful at a time. */
function tvList(){
  const box=$("tvList"), rows=TV.rows, head=$("tvHead"), set=(TV.sets && TV.sets[TV.kind])||{}, draw=set.row||tvRow, name=TV_NAME[TV.kind]||"";
  TV.listPages=1;
  if(!rows.length){ const none=set.none||["Nothing to show.",""]; head.replaceChildren(h("b",{text:name})); box.classList.remove("two"); box.replaceChildren(h("div",{class:"tvnone"},h("b",{text:none[0]}),h("span",{text:none[1]}))); return; }
  let per=rows.length;
  if(box.clientHeight>40 && !matchMedia("(max-width:899px)").matches){
    const probe=draw(rows[0]); box.classList.remove("two"); box.replaceChildren(probe);
    const rh=probe.getBoundingClientRect().height, gap=parseFloat(getComputedStyle(box).rowGap)||0;
    const down1=rh>0 ? Math.max(1,Math.floor((box.clientHeight+gap)/(rh+gap))) : rows.length;
    /* One column while everything fits in it. Two when it does not and there is the width for them. */
    const two = rows.length>down1 && box.clientWidth>=760;
    box.classList.toggle("two",two);
    per = down1*(two?2:1);
  }
  const pages=Math.max(1,Math.ceil(rows.length/per)), page=TV.step%pages; TV.listPages=pages;
  head.replaceChildren(...[h("b",{text:name}), set.head ? h("span",{text:" · "+set.head}) : null, pages>1 ? h("span",{class:"tvstep",text:(page+1)+" / "+pages}) : null].filter(Boolean));
  box.replaceChildren(...rows.slice(page*per,page*per+per).map(draw));
}
/* Pins near a city are that city's page. A city holding every pin would only repeat the first page. */
function tvAreas(){
  const near={};
  for(const q of M.pts){ let best=-1, bd=1.7; TVAREAS.forEach(([,la,lo],i)=>{ const d=Math.hypot(q.p.lat-la,(q.p.lng-lo)*.86); if(d<bd){ bd=d; best=i; } }); if(best>=0) (near[best]=near[best]||[]).push(q); }
  const list=[{name:"All field units",pts:M.pts,all:true}];
  TVAREAS.forEach(([name],i)=>{ if(near[i] && near[i].length<M.pts.length) list.push({name,pts:near[i]}); });
  TV.areas=list;
}
function tvTour(){
  const title=$("tvMapTitle"), sched=TV.kind==="sched";
  $("tvMap").hidden=sched; $("tvDay").hidden=!sched;
  if(sched){
    const t=TV.today||{jobs:[],old:true};
    title.replaceChildren(h("b",{text:CT_LONG.format(new Date())}), " · ", h("span",{class:t.old?"tvdold":"",text:t.readAt ? (t.old?"old: ":"")+"mHelp read "+ctTime(t.readAt) : "mHelp not read yet"}));
    drawDay(t); return;
  }
  if(TV.kind!=="field"){
    const pts=M.pts.filter(q=>!M.only||M.only(q.v)), n=pts.length;
    title.replaceChildren(h("b",{text:TV_NAME[TV.kind]||"Map"}), " · "+(n ? n+" on the map" : "none has a map pin"));
    if(n && M.w) fitPts(pts, Math.max(44, Math.min(M.w,M.h)*.1), 60);
    paint(); return;
  }
  if(!M.pts.length){ title.replaceChildren(h("b",{text:"Map"})," · no field unit has a pin yet"); paint(); return; }
  const at=TV.step%TV.areas.length, a=TV.areas[at], {cnt, n}=tvAreaCount(a);
  const said=[n+(n===1?" unit":" units")]; if(cnt.down) said.push(cnt.down+" down"); if(cnt.issues) said.push(cnt.issues+" with camera issues");
  const pinned=a.pts.filter(q=>TV_HEALTH.includes(q.v.status)).length; if(a.all && n>pinned) said.push((n-pinned)+" with no pin");
  title.replaceChildren(...[h("b",{text:a.name}), " · "+said.join(" · "), TV.areas.length>1 ? h("span",{class:"tvstep",text:(at+1)+" / "+TV.areas.length}) : null].filter(Boolean));
  if(M.w) fitPts(a.pts, Math.max(44, Math.min(M.w,M.h)*.1), 60);
  paint();
}
/* The map panel takes the drawing's own shape, as tall as the screen allows. The counts and the list take the rest. */
function tvSize(){
  const right=$("tvRight");
  if(matchMedia("(max-width:899px)").matches){ right.style.width=""; M.pk=1.25; return; }
  const grid=$("tvGrid"), gw=grid.clientWidth, room=grid.clientHeight-$("tvMapTitle").offsetHeight-(parseFloat(getComputedStyle(right).rowGap)||0);
  right.style.width=Math.round(Math.max(gw*.36, Math.min(gw*.6, room*(M.data ? M.data.w/M.data.h : 1))))+"px";
  M.pk=Math.max(1.25, Math.min(2.4, room/430));
}
function drawTv(vs, c){
  const at=S.meta.v, now=Date.now()/1000, stale=!at || (now-at)/60 > VCC_STALE_MIN, read=$("tvRead");
  read.classList.toggle("stale", stale);
  if(!at) read.replaceChildren("Star4Live has not given a reading time.");
  else read.replaceChildren(stale ? "Old reading. " : "", "Star4Live read ", h("b",{text:when(at)}), " · "+ago(at)+" ago");
  /* The wall screen is read from across the shop, so the mark has to carry at that distance: the block dims. */
  $("tvKpi").classList.toggle("prov", !S.mh);
  const tile=(key,cls)=>h("div",{class:"tile "+cls+(c[key]?"":" zero")},h("span",{class:"num",text:c[key]}),h("span",{class:"lab",text:LABEL[key]}));
  $("tvTiles").replaceChildren(tile("down","t-down"),tile("issues","t-issues"),tile("unknown","t-unknown"),tile("up","t-up"));
  const mini=(num,lab)=>h("span",{},h("b",{text:num}),lab);
  $("tvMinis").replaceChildren(mini(c.down+c.issues+c.up+c.unknown,"in the field"),mini(c.shop+c.shopOnline,"in the shop"),mini(c.shopOnline,"online in shop"));
  TV.vs=vs; TV.c=c;
  const feeds = !S.mh;
  $("tvNote").textContent=(feeds ? "Not the official count: what the camera systems see, until mHelp has loaded." : "Counting what mHelp lists.")+" A unit in the shop never counts as down. A reading that is missing or too old shows Unknown, never Down.";
  tvSize();
  drawMap(vs); tvAreas(); tvShow();
}
/* On and off. The one map moves onto the TV screen and back to where it was. */
function tvEnter(){
  if(TV.on) return;
  closeUnit(); TV.on=true; TV.step=0; TV.scr=0; tvRemember(true);
  $("cosb").classList.add("tv"); $("viewTv").hidden=false;
  $("tvMap").append($("mapWrap"));
  M.near=40;                                        // bigger pins need more room before they share a circle
  M.f="all"; M.sel=null; M.drop=null; M.fitted=false;
  tvNow(); TV.tick=setInterval(tvNow,10000); tvTurn(TV.every);
  if(hooks && typeof hooks.onTv==="function") hooks.onTv(true);
  if(S.meta) render();
}
function tvLeave(){
  if(!TV.on) return;
  TV.on=false; tvRemember(false); clearInterval(TV.tick); clearInterval(TV.turn); M.only=null; M.names=false; tvSetClose(); $("tvMap").hidden=false; $("tvDay").hidden=true; $("tvGrid").hidden=false; $("tvWall").hidden=true;
  $("cosb").classList.remove("tv"); $("viewTv").hidden=true;
  $("mapBlock").insertBefore($("mapWrap"), $("mapNote"));
  M.near=0; M.pk=0; M.fitted=false; M.sel=null; M.w=0;
  if(hooks && typeof hooks.onTv==="function") hooks.onTv(false);
  setView(S.view); if(S.meta) render();
}
function tvStart(){
  $("tvGo").addEventListener("click",tvEnter);
  $("tvRefresh").addEventListener("click",refresh);
  $("tvScreens").addEventListener("click",tvSetOpen);
  $("tvFull").addEventListener("click",async()=>{ try{ if(document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); }catch(_){ toast("Use the browser's own full-screen option to fill the TV."); } });
  $("tvExit").addEventListener("click",tvLeave); $("tvExitTop").addEventListener("click",tvLeave);
  /* Escape leaves. The arrow keys step to the next or the last page by hand, and the turn starts again from there. */
  onDoc("keydown",ev=>{ if(!TV.on || S.openId) return;
    if(ev.key==="Escape"){ if(!$("tvSet").hidden) tvSetClose(); else tvLeave(); }
    else if((ev.key==="ArrowRight" || ev.key==="ArrowLeft") && $("tvSet").hidden){ tvTurn(TV.every); if(S.meta) tvNext(ev.key==="ArrowRight"?1:-1); } });
  onWin("resize",()=>{ if(TV.on && S.meta) render(); });
  cleanups.push(()=>{ clearInterval(TV.tick); clearInterval(TV.turn); });
  if((hooks && hooks.startView==="tv") || tvWanted()) tvEnter();
}
/* How long each page stays up. */
function tvTurn(seconds){
  TV.every=Math.max(5,Math.min(300,+seconds||15)); clearInterval(TV.turn);
  TV.turn=setInterval(()=>{ if(S.meta && $("tvSet").hidden) tvNext(1); }, TV.every*1000);
}
/* Screens: which ones this TV shows, in what order, and for how long. Every change is kept and shown at once. */
function tvSetOpen(){
  const box=$("tvSet"), set=TV.set;
  const apply=()=>{ tvSave(); TV.scr=0; TV.step=0; if(S.meta) tvShow(); draw(); };
  const move=(i,to)=>{ set.order.splice(to,0,set.order.splice(i,1)[0]); apply(); };
  const draw=()=>box.replaceChildren(h("div",{class:"tvsetin",role:"dialog","aria-label":"Screens"},
    h("h2",{text:"Screens"}),
    h("p",{class:"tvsethelp",text:"Tick the screens this TV shows, put them in order, and set how long each one stays up. Saved on this screen only. A screen with nothing on it is skipped."}),
    ...set.order.map((id,i)=>h("div",{class:"tvsetrow","data-tv-screen":id},
      h("label",{}, h("input",{type:"checkbox",checked:!set.off[id],onchange:ev=>{ set.off[id]=!ev.target.checked; apply(); }}), h("span",{text:TV_NAME[id]})),
      h("button",{type:"button","data-tv-move":"up",disabled:i===0,onclick:()=>move(i,i-1)},"Move up"),
      h("button",{type:"button","data-tv-move":"down",disabled:i===set.order.length-1,onclick:()=>move(i,i+1)},"Move down"))),
    h("label",{class:"tvsetsec"}, h("span",{text:"Seconds each screen stays up (5 to 300)"}),
      h("input",{type:"number",id:"tvEvery",min:"5",max:"300",step:"1",value:String(TV.every),onchange:ev=>{ tvTurn(ev.target.value); ev.target.value=String(TV.every); tvSave(); if(S.meta) tvShow(); }})),
    h("div",{class:"tvsetend"}, h("button",{type:"button",class:"tvsetdone",id:"tvSetDone",onclick:tvSetClose},"Done"))));
  draw(); box.hidden=false;
}
function tvSetClose(){ const box=$("tvSet"); if(!box) return; box.hidden=true; box.replaceChildren(); }

/* ---------- start ---------- */
const VIEWS = { board:["viewBoard","tabBoard"], investigations:["viewInvestigations","tabInvestigations"], map:["viewMap","tabMap"], cams:["viewCams","tabCams"], down:["viewDown","tabDown"], foot:["viewFoot","tabFoot"], motion:["viewMotion","tabMotion"], sd:["viewSd","tabSd"], sched:["viewSched","tabSched"], wall:["viewWall","tabWall"], punch:["viewPunch","tabPunch"], activity:["viewActivity","tabActivity"], manager:["viewManager","tabManager"] };
/* Investigate (James, 19 Dec 2026: "revamp the whole area ... I need to be able to get what I need when I need it").
   Vision's Cases, the Footage pull and Motion were three tabs for one job. They are one tab now; the three screens
   stay exactly as they were and a small switch at the top of each moves between them. #tabInvestigations is the
   one tab (labelled Investigate); #tabFoot and #tabMotion still exist and still say whether their read answered
   (their `hidden`), but are not drawn. The Cases part shows only for the verified Owner. */
const INV = { owner:false, sub:"", navs:{} };
const INV_SUBS = [["investigations","Cases"],["foot","Footage"],["motion","Motion"]];
function invAvail(){ return { investigations:INV.owner, foot:!$("tabFoot").hidden, motion:!$("tabMotion").hidden }; }
function invGo(vw){
  const a=invAvail(); if(!a[vw]) return;
  INV.sub=vw; setView(vw);
  if(vw==="foot"){ drawFoot(); void loadFoot(); } if(vw==="motion"){ drawMotion(); void loadMotion(); }
}
function invRender(){
  const a=invAvail(), open=INV_SUBS.filter(([k])=>a[k]);
  for(const [vw,nav] of Object.entries(INV.navs)){
    nav.hidden = open.length<2 || S.view!==vw;
    nav.replaceChildren(...open.map(([k,label])=>h("button",{type:"button",class:"inv-sub-btn","data-sub":k,"aria-pressed":String(k===vw),onclick:()=>invGo(k)},label)));
  }
}
function invSync(){
  const a=invAvail(), any=a.investigations||a.foot||a.motion;
  $("tabInvestigations").hidden=!any; invRender();
}
function invMount(){
  for(const [vw] of INV_SUBS){
    const panel=$(VIEWS[vw][0]); if(!panel || INV.navs[vw]) continue;
    const nav=h("div",{class:"inv-sub",role:"group","aria-label":"Investigate"}); nav.hidden=true;
    panel.insertBefore(nav,panel.firstChild); INV.navs[vw]=nav;
  }
  const watch=new MutationObserver(invSync);
  for(const id of ["tabFoot","tabMotion"]) watch.observe($(id),{attributes:true,attributeFilter:["hidden"]});
}
function setView(vw){
  if(vw==="investigations" && $("tabInvestigations").hidden) return;
  const was=S.view; S.view=vw; placeMap();
  if(was!==vw && (was==="investigations" || vw==="investigations")) hooks.onInvestigationView?.(vw==="investigations");
  /* James, 12 Dec 2026 ("Cos not working right", phone): switching tabs kept the old scroll, so leaving a long tab
     (the Wall) for the Board showed only empty space below the board. A new tab opens at its top. */
  if(was!==vw){ try{ const top=$("cosb"); if(top && top.scrollIntoView) top.scrollIntoView({block:"start"}); else window.scrollTo(0,0); }catch(_){ } } for(const [k,[sec,tab]] of Object.entries(VIEWS)){ $(sec).hidden = k!==vw; $(tab).setAttribute("aria-selected",String(k===vw)); }
  $("tabInvestigations").setAttribute("aria-selected",String(vw==="investigations"||vw==="foot"||vw==="motion")); invRender();
  /* phone: the tab row scrolls sideways, so keep the chosen tab in sight */
  if(!W.wide && VIEWS[vw]){ const tb=$(VIEWS[vw][1]), row=tb && tb.parentElement; if(row && row.scrollWidth>row.clientWidth) row.scrollLeft=Math.max(0, tb.offsetLeft - 16); }
  if(vw!=="map"){ M.drop=null; M.sel=null; }
  if(vw==="activity") drawActivity(); if(vw==="cams") drawCams(); if(vw==="down") drawDown(); if(vw==="sd") drawSd(); if(vw==="sched") drawSched(); if(vw==="wall") drawWall(); if(vw==="punch" && S.meta) drawPunch(); if(vw==="map" || W.side) drawMap(); if(vw==="manager") mgOpen(); }
$("tabBoard").addEventListener("click",()=>setView("board"));
invMount();
$("tabInvestigations").addEventListener("click",()=>{ const a=invAvail(); invGo(INV.sub && a[INV.sub] ? INV.sub : (INV_SUBS.find(([k])=>a[k])||[])[0]); });
hooks.onInvestigationHost?.({
  panel:$("viewInvestigations"), tab:$("tabInvestigations"),
  owner:b=>{ INV.owner=b; invSync(); }, openCases:()=>invGo("investigations"),
  leave:()=>{ if(S.view==="investigations") setView("board"); },
  notify:message=>{ if(!TV.on) toast(message); },
});
$("tabMap").addEventListener("click",()=>setView("map"));
$("tabCams").addEventListener("click",()=>setView("cams"));
$("tabDown").addEventListener("click",()=>{ setView("down"); void loadDown(); });
$("tabMotion").addEventListener("click",()=>{ setView("motion"); drawMotion(); void loadMotion(); });
$("tabFoot").addEventListener("click",()=>{ setView("foot"); drawFoot(); void loadFoot(); });
$("tabSd").addEventListener("click",()=>{ setView("sd"); void loadSd(); });
$("tabSched").addEventListener("click",()=>{ setView("sched"); void loadSd(); });
$("tabWall").addEventListener("click",()=>{ setView("wall"); void loadWall(); });
$("camQ").addEventListener("input",e=>{ S.camQ=e.target.value; drawCams(); });
$("actQ").addEventListener("input",e=>{ ACT.q=e.target.value; drawActivity(); });

$("tabPunch").addEventListener("click",()=>setView("punch"));
$("tabActivity").addEventListener("click",()=>setView("activity"));
/* Tech checks are their own screen in COS. The tab goes there. */
if(hooks && typeof hooks.onTechCheck==="function") $("tabTech").addEventListener("click",()=>hooks.onTechCheck(MG.on===true || MG.state!=="failed")); else $("tabTech").hidden = true;
const WALL = { cams:null, drops:null, at:0, f:"field", q:"", open:null, aopen:null, busy:false, msg:"", io:null, readId:0, closed:false };
const pictures=makeUnitPictures({root,state:S,wall:WALL,api:hooks?.wall,h,squash:s=>squash(s),riiNo:s=>riiNo(s),when,
  canAuto:v=>S.can===true && !!S.mh && !v.identityHold && !!checkPid(v) && v.place==="field" && v.mh?.rec?.place==="field" &&
    !v.mh.rec.review && !v.mh.rec.flag && !notMonitored(v.mh.rec),
  idle:()=>!S.busy && !S.form && !S.section && !WALL.busy && S.ccRun?.state!=="run",
  get:wallGet,fallback:wallFallback,slot:wallSlot,reload:loadWall,drawWall,onCapture:()=>{ if(!WALL.closed) render(); }});
cleanups.push(()=>{
  WALL.closed=true; checkGeneration++; portRequest++; rechecks.clear(); pictures.destroy(); clearTimeout(WALL.warmT); clearTimeout(WALL.allT);
  WALL.io?.disconnect(); wallHotReset();
});
mgStart();
screensRow();
$("q").addEventListener("input",ev=>{ S.q=ev.target.value; render(); });
$("refresh").addEventListener("click",refresh);
$("sheet").addEventListener("click",ev=>{ if(ev.target===$("sheet")) closeUnit(); });
onDoc("keydown",ev=>{ if(ev.key==="Escape" && S.openId && !$("fwJobs")?.open) closeUnit(); });
// One visible-board timer for saved direct and provider readings, including
// open cards. Never start a camera check or ask for an image on this timer.
let lastWatch=Date.now(), watching=false;
async function watchSavedFleet(){
  if(watching || document.visibilityState!=="visible" || !S.can || S.form || S.busy ||
    S.ccRun?.state==="run" || Date.now()-lastWatch<45000) return;
  lastWatch=Date.now(); watching=true;
  try { await Promise.all([loadCamChecks(), hooks.onSavedStatus?.()]); } finally { watching=false; }
}
onDoc("visibilitychange",watchSavedFleet);
const tick=setInterval(()=>{
  if(S.meta && (!S.openId || rechecks.size || pulses.size || $("cameraEvidence"))) render();
  void watchSavedFleet();
}, 60000);
cleanups.push(()=>clearInterval(tick));
M.data = mapData;
measureWide(); watchWidth();
/* Camera Health in the side menu opens this board on its Cameras tab (James, 3 Dec 2026). The page around the board says which. */
if (MGK && hooks.startView==="manager" && matchMedia(MANAGER_PHONE_MEDIA).matches && hooks.onTechCheck) {
  setView("board");
  queueMicrotask(()=>hooks.onTechCheck(true));
} else setView(MGK && (hooks.startView==="manager" || detail) ? "manager" : hooks.startView==="cams" ? "cams" : "board");
tvStart();
void loadRouters(); void loadSpeakers(); void loadCamChecks();
void loadFix();
const fixTick=setInterval(()=>{ if(!FX.busy && !TR.loading) void loadFix(); }, 15*60000);
cleanups.push(()=>clearInterval(fixTick));
const rtrTick=setInterval(()=>{ void loadRouters(); void loadSpeakers(); }, 15*60000);
cleanups.push(()=>clearInterval(rtrTick));
void loadDown(); void loadSd(); void loadWall(); void loadFoot(); void loadMotion();
// Read the saved wall only. Opening a unit card controls its separate, single-camera timer.
const wallTick=setInterval(()=>{ if(document.visibilityState==="visible") void loadWall(); }, 15*60000);
onDoc("visibilitychange",()=>{
  if(document.visibilityState==="visible" && WALL.at && Date.now()-WALL.at>=15*60000) void loadWall();
});
cleanups.push(()=>clearInterval(wallTick));
const sdTick=setInterval(()=>{ void loadSd(); }, 15*60000);
cleanups.push(()=>clearInterval(sdTick));
const dnTick=setInterval(()=>{ void loadDown(); }, 2*60000);
cleanups.push(()=>clearInterval(dnTick));

/* ---------- Down alerts (James, 6 Dec 2026: "I want something to be able to use this info on COS") ----------
   What the down-unit email watch knows right now: who is down, what was emailed and to whom, what is held and why,
   which units keep dropping. Owner and IT only; when the read is refused or fails the tab stays hidden. Read only:
   nothing here sends an email or changes the watch. */
/* ---------- Video wall (James, 11 Dec 2026) ----------
   "I want to be able to view the cameras last image on each camera. Is there a way to get a video wall and see what is up
   or down?" Every Alibi camera's last picture, with that camera's own up/down
   from the board's reading. Pictures load only as they scroll into view. Read-only at the cameras. */
async function loadWall(){
  if(!hooks?.wall?.read || WALL.closed) return;
  const generation=++WALL.readId;
  const active=()=>!WALL.closed && generation===WALL.readId;
  const denied=r=>r?.status===401 || r?.status===403;
  function revoke(){
    WALL.readId++;
    WALL.cams=WALL.avigs=WALL.recons=WALL.drops=WALL.memo=WALL.open=WALL.aopen=null;
    $("tabWall").hidden=true;
    $("wallBody")?.replaceChildren();
    pictures.clear();
    if(S.meta) render();
    refreshCardTool("cardDrops",dropBox);
  }
  try{
    const r=await hooks.wall.read();
    if(!active()) return;
    if(denied(r)){ revoke(); return; }
    if(!r?.ok) return;
    WALL.cams=r.data; WALL.at=Date.now(); WALL.memo=null;
    /* the SD tab reads the Wall's last picture as proof that video comes out (17 Dec 2026) */
    sdBadge(); if(S.view==="sd") drawSd();
    wallWarm();
    $("tabWall").hidden=false;
    if(S.meta) render(); else pictures.render();
    // A slow clip or detector lookup must not delay the unit's own camera preview.
    await Promise.all(["drops","recons","avigs"].map(async name=>{
      if(typeof hooks.wall[name]!=="function") return;
      try{
        const result=await hooks.wall[name]();
        if(!active()) return;
        if(denied(result)){ revoke(); return; }
        if(!result?.ok) return;
        WALL[name]=result.data;
        if(name==="drops") refreshCardTool("cardDrops",dropBox);
        // A new Avigilon picture can turn a unit with one missed check back to Up (avigPictureUp).
        else if(name==="avigs" && S.meta) render();
        else pictures.render();
      }catch(_){ /* retain the last successful authorized reading */ }
    }));
    if(active() && S.view==="wall") drawWall();
  }catch(_){ /* the tab keeps its last answer */ }
}
/* One wall camera with the board's own reading: unit (by key) and that camera's line (by name). */
/* James, 11 Dec 2026: "This is slow when I click it or any of the options." The wall used to look every camera's unit up
   by scanning every unit, rebuild all tiles and reload every picture on each tap. Units are now found through one map,
   the rows are kept until the data changes, and each picture's player is kept and reused. */
function wallUnitMap(){
  if(WALL.umap && WALL.umapOf===S.vmap) return WALL.umap;
  const m=new Map(); for(const x of Object.values(S.vmap||{})) m.set(squash(x.k), x);
  WALL.umap=m; WALL.umapOf=S.vmap; return m;
}
function wallRows(){
  const memo=WALL.memo;
  if(memo && memo.cams===WALL.cams && memo.vmap===S.vmap && memo.dev===S.dev) return memo.all;
  const all=WALL.cams.map(c=>Object.assign({c},wallState(c)));
  WALL.memo={cams:WALL.cams, vmap:S.vmap, dev:S.dev, all};
  return all;
}
function wallState(c){
  const v=S.vmap ? wallUnitMap().get(squash(c.unit)) || null : null;
  const list = v && S.dev && S.dev[v.k], camKey=squash(c.camera), cam = list && list.find(x=>squash(x.name)===camKey);
  const shop = (v && v.place==="shop") || c.placement==="SHOP";
  const st = shop ? "shop" : cam ? (cam.st===1 ? "up" : cam.st===0 ? "down" : "unknown") : v ? (v.status==="up" ? "up" : v.status==="down" ? "down" : "unknown") : "unknown";
  return {v, st, shop, ust: shop ? "shop" : v ? v.status : "unknown", site: (v && v.site) || c.customer || ""};
}
const WALL_WORD = { up:"Up", down:"Down", unknown:"No reading", shop:"Shop" };
/* Why a camera has no picture, in words a tech can act on (James, 11 Dec 2026). */
function wallWhy(x){
  const c=x.c;
  if(x.st==="shop") return "In the shop · no picture taken";
  if(x.st==="down") return "Camera is down · no picture";
  if(!c.error) return "Not tried yet · comes with the next run";
  return "No picture · "+c.error;
}
const wallAge = iso => { const t=Date.parse(iso||""); return isFinite(t) ? when(Math.round(t/1000)) : ""; };
const wallOld = iso => { const t=Date.parse(iso||""); return !isFinite(t) || Date.now()-t > 3*3600e3; };
/* James, 12 Dec 2026 (screen recording: most wall tiles black). Each picture is a one-frame MP4, and an iPhone keeps only
   a few video players alive on a page, so most tiles never drew. Now each picture is decoded once, a few at a time, by a
   player that is then let go, and kept as an ordinary image (JPEG in memory). If a phone will not hand the frame over
   (no CORS, or it times out), that tile falls back to the old player. A tile's image is kept, so a redraw reuses it. */
/* James, 13 Dec 2026 ("I see the blank blue screen when I scroll up or down and the last pic taken shows slowly. I need
   this to be super fast"). Each picture now comes, fastest first, from: this page's memory; this phone's own saved copy
   (kept between visits, by camera and picture time); the JPEG another phone already made (Tech Check keeps it as
   thumbs/<id>-<time>.jpg); and only last from the one-frame clip, which this phone then turns into a JPEG once and hands
   back, so nobody has to do it again. Pictures are keyed by camera + picture time, not by the link, so a refresh no
   longer throws them away; the whole list loads ahead of the scroll, the ones on screen first. */
const WALL_DECODE_AT_ONCE = 3, WALL_FETCH_AT_ONCE = 8, WALL_CACHE = "cos-wall-v1";
const wallKey = c => c.id+"@"+(c.takenAt||"");
// New pictures only replace the last good JPEG for this camera. Read older browser
// versions' timestamped entries if present, but don't add a permanent copy each minute.
async function wallCacheGet(camera){
  try{
    if(typeof caches==="undefined") return null;
    const cache=await caches.open(WALL_CACHE);
    let r=await cache.match(wallLastReq(camera.id));
    if(!r || r.headers.get("x-cos-at")!==camera.takenAt){
      r=await cache.match(location.origin+"/__cos_wall__/"+encodeURIComponent(wallKey(camera)));
    }
    return r ? URL.createObjectURL(await r.blob()) : null;
  }catch(_){ return null; }
}
/* One camera's picture as a blob: URL (null if none could be had). Shared by the tiles, the big view, the TV and the card. */
function wallGet(c){
  if(!c || !c.url) return Promise.resolve(null);
  const key=wallKey(c);
  WALL.pics=WALL.pics||new Map(); WALL.wait=WALL.wait||new Map();
  const have=WALL.pics.get(key); if(have) return Promise.resolve(have);
  const busy=WALL.wait.get(key); if(busy) return busy;
  const job=(async()=>{
    let src=await wallCacheGet(c);
    if(!src && c.thumb && hooks && hooks.wall && typeof hooks.wall.picture==="function"){ src=await wallSlot("fetch", async()=>{ try{ const b=await hooks.wall.picture(c.thumb); if(!b) return null; void wallLastPut(c.id,c.takenAt,b); return URL.createObjectURL(b); }catch(_){ return null; } }, key); }
    if(!src){
      // the fast decoder runs with the downloads (8 at once); only a phone without it uses the slow player queue (3)
      let made=await wallSlot("fetch", ()=>wallFrameFast(c.url).catch(()=>null), key);
      if(!made) made=await wallSlot("decode", ()=>wallFrameSlow(c.url).catch(()=>null), key);
      if(made){ src=URL.createObjectURL(made); void wallLastPut(c.id,c.takenAt,made);
        if(hooks && hooks.wall && typeof hooks.wall.thumb==="function" && c.takenAt) hooks.wall.thumb(c.id, c.takenAt, made).then(u=>{ if(u) c.thumb=u; }).catch(()=>{}); }
    }
    if(src){ WALL.pics.set(key, src); wallRemember(c, src); }
    WALL.wait.delete(key);
    return src;
  })();
  WALL.wait.set(key, job);
  return job;
}
/* Two small queues: plain downloads (8 at once) and clip-to-picture turns (3 at once; a phone keeps few players). */
/* James, 14 Dec 2026 (9:32 PM, tiles black far down the list): a picture on the screen goes ahead of the ones that are
   only being made ahead of the scroll. WALL.hot holds the keys of the pictures on screen now. */
function wallSlot(kind, work, key){
  WALL.slots=WALL.slots||{fetch:{n:0,q:[]},decode:{n:0,q:[]}};
  const s=WALL.slots[kind], max=kind==="fetch" ? WALL_FETCH_AT_ONCE : WALL_DECODE_AT_ONCE;
  const pick=()=>{ const hot=WALL.hot; let i=hot && hot.size ? s.q.findIndex(e=>hot.has(e.key)) : -1; if(i<0) i=0; return s.q.splice(i,1)[0]; };
  return new Promise(done=>{
    const run=()=>{ s.n++; Promise.resolve().then(work).then(done,()=>done(null)).finally(()=>{ s.n--; const next=s.q.length ? pick() : null; if(next) next.run(); }); };
    if(s.n<max) run(); else s.q.push({run, key});
  });
}
/* The last good picture of each camera (James, 14 Dec 2026: "I Need this video wall to work all the time"). When the wall
   gets newer pictures, a tile keeps showing the one it had, with that picture's own time, until the newer one is ready on
   this device, so a refresh never turns a tile black. Kept in memory, on this phone between visits (by camera only), and
   Tech Check hands out the newest JPEG any device made for each camera (lastThumb). The time shown is always the time of
   the picture on screen, so an older picture never looks current. */
function wallRemember(c, src){
  WALL.last=WALL.last||new Map();
  const had=WALL.last.get(c.id), at=c.takenAt||"";
  if(had && had.at && at && Date.parse(had.at)>Date.parse(at)) return;
  WALL.last.set(c.id,{src, at, key:wallKey(c)});
  // the picture it replaced is let go a minute later (tiles still showing it keep their copy)
  if(had && had.key && had.key!==wallKey(c)) setTimeout(()=>{
    if(WALL.pics?.get(had.key)!==had.src || WALL.last?.get(c.id)?.src===had.src) return;
    WALL.pics.delete(had.key);
    if(!pictures.retains(had.src)) URL.revokeObjectURL(had.src);
  },60000);
}
function wallLastReq(id){ return new Request(location.origin+"/__cos_wall__/last-"+encodeURIComponent(String(id))); }
async function wallLastPut(id, at, blob){ try{ if(typeof caches==="undefined" || !blob || !at) return; const c=await caches.open(WALL_CACHE); const old=await c.match(wallLastReq(id));
  const oldAt=old && old.headers.get("x-cos-at"); if(oldAt && Date.parse(oldAt)>=Date.parse(at)) return;
  await c.put(wallLastReq(id), new Response(blob,{headers:{"content-type":"image/jpeg","x-cos-at":at}})); }catch(_){} }
async function wallLastGet(id){ try{ if(typeof caches==="undefined") return null; const c=await caches.open(WALL_CACHE); const r=await c.match(wallLastReq(id)); if(!r) return null;
  return {src:URL.createObjectURL(await r.blob()), at:r.headers.get("x-cos-at")||""}; }catch(_){ return null; } }
/* An older picture of this camera to show at once while the current one is made: memory, this phone, then Tech Check's. */
async function wallFallback(c){
  const mem=WALL.last && WALL.last.get(c.id);
  if(mem && mem.src) return mem;
  const kept=await wallLastGet(c.id);
  if(kept){ WALL.last=WALL.last||new Map(); if(!WALL.last.get(c.id)) WALL.last.set(c.id,kept); return kept; }
  if(c.lastThumb && hooks && hooks.wall && typeof hooks.wall.picture==="function"){
    const b=await wallSlot("fetch", ()=>hooks.wall.picture(c.lastThumb).catch(()=>null), wallKey(c));
    if(b){ const f={src:URL.createObjectURL(b), at:c.lastThumbAt||""}; void wallLastPut(c.id,f.at,b); WALL.last=WALL.last||new Map(); if(!WALL.last.get(c.id)) WALL.last.set(c.id,f); return f; }
  }
  return null;
}
/* A tile's picture and the time of the picture shown. The current picture shows at once when it is already here; else the
   camera's last good picture shows at once with its own (older) time and a small "updating" mark, and the current one
   takes its place when it is ready. With no picture at all yet, a loading shimmer. If this device cannot make the picture,
   the tile tries again by itself (James, 14 Dec 2026: "I Need this video wall to work all the time"). */
function wallFace(c, eager){
  const img=h("img",{alt:"","aria-hidden":"true",decoding:"async"});
  const stamp=c.takenAt ? h("span",{class:"wage"+(wallOld(c.takenAt)?" old":""),text:wallAge(c.takenAt)}) : null;
  const key=wallKey(c);
  img.dataset.wkey=key;
  const have=WALL.pics && WALL.pics.get(key);
  if(have){ img.src=have; return [img, stamp]; }
  const older=src=>{ if(!src || !src.src || img.dataset.cur==="1") return; img.src=src.src; img.classList.remove("wwait","wnopic");
    if(stamp){ stamp.textContent=src.at ? wallAge(src.at) : "Older picture"; stamp.className="wage wupd"+(wallOld(src.at)?" old":""); stamp.title="Newer picture on its way"; } };
  const mem=WALL.last && WALL.last.get(c.id);
  if(mem && mem.src) older(mem); else img.className="wwait";
  let tries=0;
  const show=()=>{
    if(!(mem && mem.src)) void wallFallback(c).then(older);
    return wallGet(c).then(src=>{
      if(src){ img.dataset.cur="1"; img.src=src; img.classList.remove("wwait","wnopic"); if(stamp){ stamp.textContent=wallAge(c.takenAt); stamp.className="wage"+(wallOld(c.takenAt)?" old":""); stamp.removeAttribute("title"); } return; }
      if(!img.src){ img.classList.remove("wwait"); img.classList.add("wnopic"); }
      // try again by itself while the tile is on the page (30 s, then 2 min, then every 5 min)
      const wait=[30000,120000][tries++] || 300000;
      setTimeout(()=>{ if(img.isConnected && img.dataset.cur!=="1") void show(); }, wait);
    });
  };
  if(eager) void show(); else { img.dataset.wall=String(c.id); WALL.lazy=WALL.lazy||new Map(); WALL.lazy.set(img, show); }
  wallWatch(img);
  return [img, stamp];
}
/* Which pictures are on screen now (they go first in the queues). */
function wallWatch(img){
  if(typeof IntersectionObserver==="undefined") return;
  WALL.hot=WALL.hot||new Set();
  if(!WALL.hotIo) WALL.hotIo=new IntersectionObserver(es=>{ for(const e of es){ const k=e.target.dataset.wkey; if(!k) continue; if(e.isIntersecting) WALL.hot.add(k); else WALL.hot.delete(k); } },{rootMargin:"200px 0px"});
  WALL.hotIo.observe(img);
}
/* A redraw starts the on-screen list again (the old tiles are gone from the page). */
function wallHotReset(){ try{ if(WALL.hotIo) WALL.hotIo.disconnect(); }catch(_){} if(WALL.hot) WALL.hot.clear(); }
/* While the board is open, a desk (or the TV) quietly makes the JPEGs that are still missing, one at a time, so the wall
   is ready before anyone scrolls it. A phone does this only while the Wall itself is open. */
function wallWarm(){
  clearTimeout(WALL.warmT);
  const step=()=>{
    if(WALL.closed) return;
    if(!WALL.cams || document.hidden) { WALL.warmT=setTimeout(step, 20000); return; }
    const wide=window.innerWidth>=900, onWall=S.view==="wall" || (TV && TV.on);
    if(!wide && !onWall){ WALL.warmT=setTimeout(step, 20000); return; }
    // a picture this device could not make is tried again after 10 minutes, not never, but only while the wall is open.
    // James, 15 Dec 2026 ("Cos loading time is super slow"): off the wall a desktop kept turning the same clips into
    // pictures all day. Off the wall each camera is tried once, as before 15 Dec; opening the wall resumes the retries.
    const now=Date.now(), tried=WALL.tried=WALL.tried instanceof Map ? WALL.tried : new Map();
    const next=WALL.cams.find(c=>{ const k=wallKey(c), at=tried.get(k);
      return c.url && !c.thumb && !(WALL.pics && WALL.pics.get(k)) && !(at && (!onWall || now-at<600000)); });
    if(!next){ WALL.warmT=setTimeout(step, 60000); return; }
    tried.set(wallKey(next), now);
    wallGet(next).finally(()=>{ WALL.warmT=setTimeout(step, onWall ? 50 : 400); });
  };
  WALL.warmT=setTimeout(step, 1500);
}
function wallFrame(url){ return wallFrameBlob(url).then(b=>URL.createObjectURL(b)); }
/* James, 13 Dec 2026 ("Still slow. Still not loading them all"): playing each clip in a hidden player took a second or more
   per picture on an iPhone, so 336 pictures took minutes and many gave up. The phone's own video decoder (WebCodecs) turns
   the clip's one key frame into a picture in a few milliseconds, many at once; the hidden player is now only the fallback. */
function mp4Box(b, start, end, path){
  let i=start;
  while(i+8<=end){
    const size=(b[i]<<24|b[i+1]<<16|b[i+2]<<8|b[i+3])>>>0, type=String.fromCharCode(b[i+4],b[i+5],b[i+6],b[i+7]);
    if(size<8 || i+size>end) return null;
    if(type===path[0]){
      if(path.length===1) return [i+8, i+size];
      // stsd has 8 bytes of header; avc1/hvc1 sample entries have 78
      const skip = type==="stsd" ? 8 : (type==="avc1"||type==="hvc1"||type==="hev1") ? 78 : 0;
      return mp4Box(b, i+8+skip, i+size, path.slice(1));
    }
    i+=size;
  }
  return null;
}
function mp4Frame(buf){
  const b=new Uint8Array(buf), u32=i=>(b[i]<<24|b[i+1]<<16|b[i+2]<<8|b[i+3])>>>0;
  const moov=mp4Box(b,0,b.length,["moov"]); if(!moov) return null;
  const stbl=mp4Box(b,moov[0],moov[1],["trak","mdia","minf","stbl"]); if(!stbl) return null;
  const hevc=!!mp4Box(b,stbl[0],stbl[1],["stsd","hvc1"]);
  const cfg=mp4Box(b,stbl[0],stbl[1], hevc ? ["stsd","hvc1","hvcC"] : ["stsd","avc1","avcC"]); if(!cfg) return null;
  const stsz=mp4Box(b,stbl[0],stbl[1],["stsz"]), stco=mp4Box(b,stbl[0],stbl[1],["stco"]); if(!stsz||!stco) return null;
  const fixed=u32(stsz[0]+4), size=fixed || u32(stsz[0]+12), off=u32(stco[0]+8);
  if(!size || off+size>b.length) return null;
  const desc=b.slice(cfg[0],cfg[1]);
  const hx=n=>n.toString(16).padStart(2,"0");
  // avc1.PPCCLL from the avcC; hvc1: profile/level from the hvcC
  const codec = hevc ? "hvc1."+(desc[1]&31)+".6.L"+desc[12]+".90" : "avc1."+hx(desc[1])+hx(desc[2])+hx(desc[3]);
  return {codec, desc, data:b.slice(off,off+size)};
}
async function wallFrameFast(url){
  if(typeof VideoDecoder==="undefined" || typeof EncodedVideoChunk==="undefined") return null;
  if(!(hooks && hooks.wall && typeof hooks.wall.picture==="function")) return null;
  const clip=await hooks.wall.picture(url); if(!clip) return null;
  return mp4Still(await clip.arrayBuffer(), 1280);
}
/* The first key frame of an MP4 as a JPEG no wider than maxW (the phone's own decoder). Also used by Footage "look for it". */
async function mp4Still(buf, maxW){
  if(typeof VideoDecoder==="undefined" || typeof EncodedVideoChunk==="undefined") return null;
  const f=mp4Frame(buf); if(!f) return null;
  const config={codec:f.codec, description:f.desc, optimizeForLatency:true};
  try{ const s=await VideoDecoder.isConfigSupported(config); if(!s || !s.supported) return null; }catch(_){ return null; }
  return await new Promise(ok=>{
    let done=false; const fin=v=>{ if(done) return; done=true; clearTimeout(t); try{ dec.close(); }catch(_){} ok(v); };
    const t=setTimeout(()=>fin(null), 4000);
    const dec=new VideoDecoder({ output: frame=>{
        try{
          const w=frame.displayWidth, hh=frame.displayHeight, sc=Math.min(1, maxW/w);
          const cv=document.createElement("canvas"); cv.width=Math.round(w*sc); cv.height=Math.round(hh*sc);
          cv.getContext("2d").drawImage(frame,0,0,cv.width,cv.height); frame.close();
          cv.toBlob(b=>fin(b||null),"image/jpeg",0.82);
        }catch(_){ try{ frame.close(); }catch(__){} fin(null); }
      }, error: ()=>fin(null) });
    try{ dec.configure(config); dec.decode(new EncodedVideoChunk({type:"key",timestamp:0,data:f.data})); dec.flush().catch(()=>fin(null)); }catch(_){ fin(null); }
  });
}
function wallFrameBlob(url){
  return wallFrameFast(url).catch(()=>null).then(b=>b || wallFrameSlow(url));
}
function wallFrameSlow(url){
  return new Promise((ok,no)=>{
    const v=document.createElement("video"); v.muted=true; v.playsInline=true; v.setAttribute("playsinline",""); v.crossOrigin="anonymous"; v.preload="auto";
    v.style.cssText="position:fixed;left:-10px;top:-10px;width:2px;height:2px;opacity:0;pointer-events:none";
    let over=false;
    const end=(e,src)=>{ if(over) return; over=true; clearTimeout(t); try{ v.removeAttribute("src"); v.load(); v.remove(); }catch(_){} e ? no(e) : ok(src); };
    const t=setTimeout(()=>end(new Error("slow")), 12000);
    v.addEventListener("error",()=>end(new Error("load")));
    /* iPhone (James, 12 Dec 2026: most tiles black on the phone, fine on a desk): Safari says "loaded" before it has
       painted the frame, so drawing at once gives a black picture. Play the muted clip, draw only once a frame has
       really been shown (requestVideoFrameCallback, else after it starts playing), and if the picture is still all
       black try again a little later; after three black tries the tile falls back to the player. */
    let tries=0, drawn=false;
    const black=cv=>{ try{ const s=document.createElement("canvas"); s.width=16; s.height=9; const c=s.getContext("2d"); c.drawImage(cv,0,0,16,9);
      const d=c.getImageData(0,0,16,9).data; let m=0; for(let i=0;i<d.length;i+=4) m=Math.max(m,d[i],d[i+1],d[i+2]); return m<6; }catch(_){ return false; } };
    const draw=()=>{ if(over||drawn) return; try{
      const w=v.videoWidth, hh=v.videoHeight; if(!w||!hh) return end(new Error("size"));
      const sc=Math.min(1, 1280/w), cv=document.createElement("canvas"); cv.width=Math.round(w*sc); cv.height=Math.round(hh*sc);
      cv.getContext("2d").drawImage(v,0,0,cv.width,cv.height);
      if(black(cv) && ++tries<3){ setTimeout(draw, 400); return; }
      if(tries>=3) return end(new Error("black"));
      drawn=true; try{ v.pause(); }catch(_){}
      cv.toBlob(b=>b ? end(null, b) : end(new Error("blob")), "image/jpeg", 0.82);
    }catch(e){ end(e); } };
    v.addEventListener("loadeddata",()=>{
      if(typeof v.requestVideoFrameCallback==="function") v.requestVideoFrameCallback(()=>requestAnimationFrame(draw));
      const p=v.play && v.play(); if(p && p.catch) p.catch(()=>{});
      v.addEventListener("playing",()=>setTimeout(draw, 120),{once:true});
      setTimeout(draw, 900);
    });
    document.body.appendChild(v); v.src=url+"#t=0.01";
  });
}
function wallLazy(box){
  try{ if(WALL.io) WALL.io.disconnect(); }catch(_){}
  const imgs=[...box.querySelectorAll("img[data-wall]")];
  const go=el=>{ const f=WALL.lazy && WALL.lazy.get(el); if(f){ WALL.lazy.delete(el); el.removeAttribute("data-wall"); f(); } };
  if(typeof IntersectionObserver!=="undefined"){
    WALL.io=new IntersectionObserver(es=>{ for(const e of es) if(e.isIntersecting){ WALL.io.unobserve(e.target); go(e.target); } },{rootMargin:"1200px 0px"});
    imgs.forEach(v=>WALL.io.observe(v));
  }
  // then the rest of the list, in order, so scrolling finds them ready
  clearTimeout(WALL.allT); WALL.allT=setTimeout(()=>imgs.forEach(el=>{ if(el.isConnected) go(el); }), 600);
}
/* Recon pictures (James, 13 Dec 2026: "For the recons ... can't you just use that pic ... for my wall?"). A Recon unit's
   tile becomes one tile per detector with its newest photo (Routine Check or alarm) from the Reconeyez events COS keeps.
   Units are matched by their RII number. */
const riiNo = t => { const m=String(t||"").match(/RII\s*-?\s*0*(\d+)/i); return m ? m[1] : ""; };
function reconFor(v){
  if(!WALL.recons || !WALL.recons.length) return null;
  const n=riiNo(v.k)||riiNo(v.name); if(!n) return null;
  const list=WALL.recons.filter(p=>riiNo(p.unit)===n);
  return list.length ? list : null;
}
function reconImg(p){
  const img=h("img",{alt:"","aria-hidden":"true",decoding:"async"});
  WALL.rpics=WALL.rpics||new Map();
  const have=WALL.rpics.get(p.id);
  if(have){ img.src=have; return img; }
  img.className="wwait";
  const show=()=>Promise.resolve(hooks.wall.reconPic ? hooks.wall.reconPic(p.id) : null).then(b=>{
    img.classList.remove("wwait");
    if(b){ const u=URL.createObjectURL(b); WALL.rpics.set(p.id,u); img.src=u; } else img.classList.add("wnopic");
  }).catch(()=>{ img.classList.remove("wwait"); img.classList.add("wnopic"); });
  img.dataset.wall="r"+p.id; WALL.lazy=WALL.lazy||new Map(); WALL.lazy.set(img, show);
  return img;
}

/* Avigilon pictures (James, 15 Dec 2026: "i need to figure out a way to get my avigilon cameras and camv units to send a
   snapshot of the camera like all the others on the video wall"). A Sniper or CAM V tile becomes one tile per camera, with
   the still picture the server took with the stored Avigilon login. Units are matched by their key (SNIPER 311, CAMV 008). */
function avigFor(v){
  if(!WALL.avigs || !WALL.avigs.length || v.fam!=="Avigilon") return null;
  const k=squash(v.k), list=WALL.avigs.filter(p=>p.url && squash(p.unit)===k);
  return list.length ? list : null;
}
function avigImg(p){
  const img=h("img",{alt:"","aria-hidden":"true",decoding:"async"});
  WALL.apics=WALL.apics||new Map();
  const key=p.device+"-"+p.port+"-"+p.camera+"@"+p.at, have=WALL.apics.get(key);
  if(have){ img.src=have; return img; }
  img.className="wwait";
  const show=()=>{
    img.onload=()=>{ img.classList.remove("wwait"); WALL.apics.set(key,p.url); };
    img.onerror=()=>{ img.classList.remove("wwait"); img.classList.add("wnopic"); };
    img.src=p.url;
  };
  img.dataset.wall="a"+key; WALL.lazy=WALL.lazy||new Map(); WALL.lazy.set(img, show);
  return img;
}

function drawWall(){
  const box=$("wallBody"); if(!box) return;
  if(!WALL.cams){ box.replaceChildren(h("p",{class:"note",text:"Loading the video wall…"})); return; }
  wallHotReset();
  const all = wallRows();
  const field = all.filter(x=>!x.shop);
  /* James, 12 Dec 2026 ("These down numbers don't match... I need all numbers to match everywhere"): the wall counted
     cameras (Down 6) while the board counts units (11 Down). The wall's numbers are now the board's own unit counts
     (countsOf), each status shows every unit the board puts there, and a unit with no Alibi camera on the wall
     (Avigilon, Recon, or no camera record) still gets a tile that says why it has no picture. */
  const bc = S.meta ? countsOf(allViews()) : {down:0,issues:0,unknown:0,up:0};
  const onWall = new Set(field.map(x=>squash(x.c.unit)));
  const unitsNoPic = S.meta ? allViews().filter(v=>v.place==="field" && countable(v) && ["down","issues","unknown","up"].includes(v.status) && !onWall.has(squash(v.k)))
    .map(v=>({unitOnly:true, v, st:v.status, ust:v.status, shop:false, site:v.site||"", c:{id:"u:"+v.id, unit:v.name, camera:v.name, url:null}})) : [];
  const want=squash(WALL.q);
  const fieldAll = [...field, ...unitsNoPic];
  let list = WALL.f==="all" ? [...all, ...unitsNoPic] : WALL.f==="field" ? fieldAll : WALL.f==="nopic" ? field.filter(x=>!x.c.url && x.ust==="up") : fieldAll.filter(x=>x.ust===WALL.f);
  // a Recon unit with photos shows one tile per detector
  list=list.flatMap(x=>{ const r=x.unitOnly && reconFor(x.v); return r ? r.map(p=>Object.assign({},x,{recon:p,c:Object.assign({},x.c,{id:"r:"+p.id,camera:p.name})})) : [x]; });
  // a Sniper or CAM V with pictures shows one tile per camera
  list=list.flatMap(x=>{ const a=x.unitOnly && avigFor(x.v); return a ? a.map(p=>Object.assign({},x,{avig:p,c:Object.assign({},x.c,{id:"a:"+p.device+"-"+p.port+"-"+p.camera,camera:p.camera})})) : [x]; });
  if(want) list=list.filter(x=>[x.c.unit,x.c.camera,x.site].some(t=>t && squash(t).includes(want)));
  const rank={down:0,issues:1,unknown:2,up:3,shop:4};
  list=list.slice().sort((a,b)=>(rank[a.ust]??5)-(rank[b.ust]??5) || a.c.unit.localeCompare(b.c.unit,undefined,{numeric:true}) || a.c.camera.localeCompare(b.c.camera,undefined,{numeric:true}));
  const unitTile=x=>h("button",{class:"wtile wunit w-"+x.st,type:"button","aria-label":x.v.name+", "+LABEL[x.st],onclick:()=>openUnit(x.v.id)},
    h("div",{class:"wpic"},h("div",{class:"wnone",text:(x.v.fam==="Alibi" ? "No Alibi camera record on the wall for this unit" : (x.v.fam==="Avigilon" ? "No picture from this unit yet (it was offline, or no camera answered)" : (x.v.fam||"This")+" unit · the wall shows Alibi, Avigilon and Recon cameras"))+" · tap to open the unit"}),
      h("span",{class:"wst",text:LABEL[x.st]})),
    h("div",{class:"wcap"},h("b",{text:x.v.name}),h("small",{text:[x.v.k!==x.v.name?x.v.k:"",x.site].filter(Boolean).join(" · ")})));
  const chip=(k,label,count)=>h("button",{class:"chip"+(k==="down"&&count?" wdown":""),type:"button","aria-pressed":String(WALL.f===k),onclick:()=>{ WALL.f=k; drawWall(); }},label+" "+count);
  const reconTile=x=>{ const p=x.recon, old=wallOld(p.at);
    return h("button",{class:"wtile wrecon w-"+x.st,type:"button","aria-label":p.name+", "+x.v.name+", "+LABEL[x.st]+", use on card",onclick:()=>{ pictures.useDetector(x.v,p); openUnit(x.v.id); }},
      h("div",{class:"wpic"},reconImg(p),
        h("span",{class:"wst",text:LABEL[x.st]}),
        h("span",{class:"wage"+(old?" old":""),text:wallAge(p.at)}),
        h("span",{class:"wkind",text:p.kind==="alarm"?"Alarm photo":"Routine photo"})),
      h("div",{class:"wcap"},h("b",{text:p.name}),h("small",{text:[x.v.name,x.site,p.battery!=null?"battery "+p.battery+"%":""].filter(Boolean).join(" · ")})));
  };
  const avigTile=x=>{ const p=x.avig, old=wallOld(p.at);
    return h("button",{class:"wtile wrecon w-"+x.st,type:"button","aria-label":p.camera+", "+x.v.name+", "+LABEL[x.st],onclick:()=>{ WALL.open=null; WALL.aopen={p, v:x.v, site:x.site, st:x.st}; WALL.msg=""; drawWallBig(); }},
      h("div",{class:"wpic"},avigImg(p),
        h("span",{class:"wst",text:LABEL[x.st]}),
        h("span",{class:"wage"+(old?" old":""),text:(p.src==="watchful" ? "Watchful alarm · " : "")+wallAge(p.at)}),
        p.skip ? h("span",{class:"wfail",text:"Last try failed"}) : null),
      h("div",{class:"wcap"},h("b",{text:p.camera}),h("small",{text:[x.v.name,x.site].filter(Boolean).join(" · ")})));
  };
  const tile=x=>{
    if(x.recon) return reconTile(x);
    if(x.avig) return avigTile(x);
    if(x.unitOnly) return unitTile(x);
    const c=x.c, old=wallOld(c.takenAt);
    return h("button",{class:"wtile w-"+x.st,type:"button","aria-label":c.camera+", "+WALL_WORD[x.st],onclick:()=>{ WALL.open=c.id; WALL.aopen=null; WALL.msg=""; drawWallBig(); }},
      h("div",{class:"wpic"}, ...(c.url ? wallFace(c,false) : [h("div",{class:"wnone",text: wallWhy(x)}), c.takenAt ? h("span",{class:"wage"+(old?" old":""),text:wallAge(c.takenAt)}) : null]),
        h("span",{class:"wst",text:WALL_WORD[x.st]}),
        c.url && c.ok===false ? h("span",{class:"wfail",text:"Last try failed"}) : null),
      h("div",{class:"wcap"},h("b",{text:c.camera}),h("small",{text:[c.unit,x.site].filter(Boolean).join(" · ")})));
  };
  const kids=[
    h("div",{class:"wtop"},h("h2",{text:"Video wall"}),
      h("p",{class:"note",text:"Eligible Field cameras refresh about every 15 minutes. Open a unit card for 60-second updates from the selected camera. Recon shows its latest event photo. A Sniper or CAM V that sends no picture shows its last Watchful alarm picture instead. The numbers are units, the same as the board. Each picture's tag is that camera's own reading. Tap a picture to see it big or take a new one."})),
    h("div",{class:"wstats"},
      h("div",{class:"wstat w-down"},h("b",{text:String(bc.down)}),h("span",{text:"Down"})),
      h("div",{class:"wstat w-unknown"},h("b",{text:String(bc.unknown)}),h("span",{text:"Unknown"})),
      h("div",{class:"wstat w-up"},h("b",{text:String(bc.up)}),h("span",{text:"Up"})),
      h("div",{class:"wstat w-issues"},h("b",{text:String(bc.issues)}),h("span",{text:"Camera issues"}))),
    h("div",{class:"controls"},
      h("input",{class:"search",type:"search",placeholder:"Find a camera, unit or site",value:WALL.q,"aria-label":"Find a camera, unit or site",oninput:ev=>{ WALL.q=ev.target.value; clearTimeout(WALL.qt); WALL.qt=setTimeout(()=>{ drawWall(); const i=$("wallBody").querySelector("input.search"); if(i){ i.focus(); i.setSelectionRange(i.value.length,i.value.length); } },250); }}),
      h("div",{class:"chips"},chip("field","Field units",bc.down+bc.issues+bc.unknown+bc.up),chip("down","Down",bc.down),chip("issues","Camera issues",bc.issues),chip("unknown","Unknown",bc.unknown),chip("up","Up",bc.up),
        chip("nopic","Up, camera with no picture",field.filter(x=>!x.c.url && x.ust==="up").length))),
    list.length ? h("div",{class:"wgrid"},list.map(tile)) : h("div",{class:"empty",text:"Nothing matches."})];
  box.replaceChildren(...kids, h("div",{id:"wallBig"}));
  wallLazy(box);
  drawWallBig();
}
function drawWallBig(){
  const slot=$("wallBody") && $("wallBody").querySelector("#wallBig"); if(!slot) return;
  const kids=[];
  const open = WALL.open!=null && WALL.cams && wallRows().find(x=>x.c.id===WALL.open);
  /* James, 15 Dec 2026 ("if i press "new pic" in the camera area will it grab a new pic from the camera and update it"):
     a Sniper or CAM V tile opens big too, and Take a new picture asks that camera for its still picture now. A Watchful
     backup tile has no camera port, so the button asks every camera of the unit. */
  const ao = !open && WALL.aopen;
  if(ao){
    const p=ao.p, wf=p.src==="watchful", close=()=>{ WALL.aopen=null; WALL.msg=""; drawWallBig(); };
    const can = hooks.wall && typeof hooks.wall.avsnap==="function";
    kids.push(h("div",{class:"wbig",role:"dialog","aria-modal":"true","aria-label":p.camera,onclick:ev=>{ if(ev.target.classList.contains("wbig")) close(); }},
      h("div",{class:"wbigin"},
        h("div",{class:"wbighead"},h("div",null,h("b",{text:p.camera}),h("small",{text:[ao.v.name,ao.site].filter(Boolean).join(" · ")})),
          h("button",{class:"close",type:"button",onclick:close},"Close")),
        h("div",{class:"wpic big w-"+ao.st}, p.url ? h("img",{alt:"",src:p.url,decoding:"async"}) : h("div",{class:"wnone",text:"No picture yet"}), h("span",{class:"wst",text:LABEL[ao.st]})),
        h("p",{class:"note",text:(wf ? "Watchful alarm picture taken " : "Picture taken ")+wallAge(p.at)+"."+(wallOld(p.at) ? " This is more than 3 hours old." : "")+(wf ? " The cameras of this unit don't answer COS directly, so this is Watchful's last alarm picture." : "")}),
        WALL.msg ? h("p",{class:"dk-msg"+(WALL.busy?" run":" err"),role:"status",text:WALL.msg}) : null,
        h("div",{class:"links"},
          can ? h("button",{class:"dk-go",type:"button",disabled:WALL.busy,onclick:async()=>{
            WALL.busy=true; WALL.msg=wf ? "Asking this unit's cameras for a new picture… up to 20 seconds." : "Taking a new picture… a few seconds."; drawWallBig();
            const r=await hooks.wall.avsnap(p.device, wf ? 0 : p.port);
            WALL.busy=false;
            if(r && r.ok){
              if(wf && typeof hooks.wall.avigs==="function"){ try{ const ra=await hooks.wall.avigs(); if(ra && ra.ok===true) WALL.avigs=ra.data; }catch(_){} WALL.aopen=null; }
              else { p.url=r.url; p.at=r.takenAt; p.skip=null; p.src="direct"; }
              WALL.msg=""; pictures.render(); drawWall();
            } else { WALL.msg=(r && r.error) || "No picture came back."; drawWallBig(); } }},WALL.busy ? "Taking…" : "Take a new picture") : null,
          pictures.useButton(ao.v,p,()=>{ close(); openUnit(ao.v.id); }),
          h("button",{class:"dk-go alt",type:"button",onclick:()=>{ WALL.aopen=null; drawWallBig(); openUnit(ao.v.id); }},"Open unit")))));
  }
  if(open){
    const c=open.c;
    kids.push(h("div",{class:"wbig",role:"dialog","aria-modal":"true","aria-label":c.camera,onclick:ev=>{ if(ev.target.classList.contains("wbig")){ WALL.open=null; drawWallBig(); } }},
      h("div",{class:"wbigin"},
        h("div",{class:"wbighead"},h("div",null,h("b",{text:c.camera}),h("small",{text:[c.unit,open.site].filter(Boolean).join(" · ")})),
          h("button",{class:"close",type:"button",onclick:()=>{ WALL.open=null; drawWallBig(); }},"Close")),
        h("div",{class:"wpic big w-"+open.st}, ...(c.url ? wallFace(c,true) : [h("div",{class:"wnone",text:"No picture yet"})]),h("span",{class:"wst",text:WALL_WORD[open.st]})),
        h("p",{class:"note",text: c.takenAt ? "Picture taken "+wallAge(c.takenAt)+"."+(wallOld(c.takenAt) ? " This is more than 3 hours old"+(open.st==="down" ? ": the camera is down, so this is how it last looked." : ".") : "")+(c.ok===false && c.error ? " Latest try"+(c.triedAt ? " "+wallAge(c.triedAt) : "")+": "+c.error+", so this is the last good picture." : "") : "COS has no picture from this camera yet."+(c.error ? " Last try: "+c.error+"." : "")}),
        WALL.msg ? h("p",{class:"dk-msg"+(WALL.busy?" run":" err"),role:"status",text:WALL.msg}) : null,
        h("div",{class:"links"},
          hooks.wall && typeof hooks.wall.snap==="function" ? h("button",{class:"dk-go",type:"button",disabled:WALL.busy,onclick:async()=>{
            WALL.busy=true; WALL.msg="Taking a new picture… a few seconds."; drawWallBig();
            const r=await hooks.wall.snap(c.id);
            WALL.busy=false;
            if(r && r.ok){ c.url=r.url; c.takenAt=r.takenAt; c.thumb=null; c.ok=true; c.error=null; WALL.msg=""; WALL.memo=null; pictures.render(); drawWall(); } else { WALL.msg=(r && r.error) || "No picture came back."; drawWallBig(); } }},WALL.busy ? "Taking…" : "Take a new picture") : null,
          pictures.useButton(open.v,c,()=>{ WALL.open=null; drawWallBig(); openUnit(open.v.id); }),
          open.v ? h("button",{class:"dk-go alt",type:"button",onclick:()=>{ WALL.open=null; drawWallBig(); openByName(c.unit,true); }},"Open unit") : null))));
  }
  slot.replaceChildren(...kids);
}
/* ---------- SD cards (James, 11 Dec 2026) ----------
   "I need a good way to check this and get a daily report so I can see if something is not working, abnormal, or has 0
   footage. That would be a service call." Tech Check's cos-sd-check reads every Alibi camera's card and its recording list
   for yesterday overnight (read-only) and emails James and IT@ before 7 AM; this tab is the full list. */
async function loadSd(){
  if(!hooks || typeof hooks.loadSd!=="function") return false;
  const generation=++SD.readGeneration;
  const failed=status=>{
    if(generation!==SD.readGeneration) return false;
    SD.refreshFailed=true;
    if(status===401 || status===403){
      $("tabSd").hidden=true; $("tabSched").hidden=true;
      SD.rep=null; SD.history=null; SD.historyGen++;
      if(SD.made?.url) URL.revokeObjectURL(SD.made.url);
      SD.made=null;
      drawSd(); drawSched(); refreshSchedCards();
    }else if(SD.rep){ sdBadge(); if(S.view==="sd") drawSd(); }
    return false;
  };
  try{
    const r = await hooks.loadSd();
    if(generation!==SD.readGeneration) return false;
    if(!r || r.ok!==true) return failed(r?.status);
    if(SD.made && (!SD.day || SD.day===r.data.day) && (r.data.day!==SD.rep?.day || r.data.checkedAt!==SD.rep?.checkedAt)){
      URL.revokeObjectURL(SD.made.url); SD.made=null;
    }
    SD.rep = r.data; SD.refreshFailed=false;
    $("tabSd").hidden=false; sdBadge();
    /* open on the first job that has something in it, for the units this device reports on */
    if(SD.f==="red"){ const k=sdTally(sdGroupCameras(sdNow(), SD.g)); SD.f = SD_JOBS.find(key=>k[key]) || "all"; }
    const sc=r.data.schedule, st=$("tabSched");
    if(sc){ const g=sc.counts.gap; st.hidden=false; st.textContent = g ? "Schedules "+g : "Schedules"; st.classList.toggle("alert", g>0); }
    if(SD.openOnLoad){ SD.openOnLoad=false; setView("sd"); }
    if(S.view==="sd"){
      if(SD.day && SD.day!==SD.rep.day) void loadSdHistory();
      else drawSd();
    }
    if(S.view==="sched") drawSched();
    refreshSchedCards();
    return true;
  }catch(_){ return failed(0); }
}
const sdHours = s => s==null ? "—" : sdHoursText(s);
/* The tab's rows: the nightly report plus the latest Video Wall picture status (see sdReport.ts). */
function sdVisible(){ return !SD.day || SD.day===SD.rep?.day ? SD.rep : SD.history?.day===SD.day ? SD.history : null; }
function sdIsHistorical(){ return !!SD.day && SD.day!==SD.rep?.day; }
function sdVisibleFailed(){ return sdIsHistorical() ? SD.historyFailed : SD.refreshFailed; }
function sdNow(rep=SD.rep){ return rep ? sdRows(rep.cameras, rep===SD.rep ? WALL.cams : null, Date.now()) : []; }
function sdClearFile(){ if(SD.made?.url) URL.revokeObjectURL(SD.made.url); SD.made=null; }
async function loadSdHistory(){
  if(!SD.day || !sdIsHistorical()) return;
  const day=SD.day, generation=++SD.historyGen;
  try{
    const r=await hooks.loadSd(day);
    if(generation!==SD.historyGen || SD.day!==day) return;
    if(!r?.ok || r.data.day!==day){
      SD.historyFailed=true;
      if(r?.status===401 || r?.status===403){ SD.history=null; sdClearFile(); }
    }else{
      if(SD.history?.checkedAt!==r.data.checkedAt) sdClearFile();
      SD.history=r.data; SD.historyFailed=false;
    }
  }catch(_){ if(generation!==SD.historyGen) return; SD.historyFailed=true; }
  if(S.view==="sd") drawSd();
}
function sdSelectDay(value){
  const day=sdLinkTarget("?sdReport="+encodeURIComponent(value));
  if(!day) return;
  SD.day=day==="latest" ? null : day; SD.history=null; SD.historyFailed=false; SD.historyGen++;
  SD.q=""; SD.g="all"; SD.f="all"; sdClearFile();
  try{ const u=new URL(window.location.href); u.searchParams.set("sdReport",day); window.history.replaceState(window.history.state,"",u); }catch(_){}
  drawSd();
  if(sdIsHistorical()) void loadSdHistory(); else void loadSd();
}
function sdDateControls(){
  const day=SD.day || SD.rep?.day || sdLatestDay();
  return h("div",{class:"sdreport",style:"display:flex;align-items:center;gap:10px;flex-wrap:wrap"},
    h("label",null,"Recording day ",h("input",{type:"date",value:day,max:sdLatestDay(), "aria-label":"Recording day",onchange:e=>sdSelectDay(e.target.value)})),
    h("button",{class:"sdall",type:"button",onclick:()=>sdSelectDay("latest")},"Latest report"));
}
function sdBadge(){
  const t=$("tabSd"); if(!t || !SD.rep) return;
  const k=sdTally(sdNow()), incomplete=sdWarnings(SD.rep, Date.now(), SD.refreshFailed).length>0;
  t.textContent = k.need ? "SD cards "+k.need : incomplete ? "SD cards · Check" : "SD cards";
  t.classList.toggle("alert", k.need>0 || incomplete);
}
/* The COS wordmark for the report file, made once (a small JPEG on the header's own dark blue). */
function sdLogo(){
  if(SD.logoAsked) return; SD.logoAsked=true;
  try{
    const img=new Image();
    img.onload=()=>{ try{
      const c=document.createElement("canvas"); c.width=596; c.height=212; const g=c.getContext("2d");
      g.fillStyle="#0f1a2b"; g.fillRect(0,0,596,212); g.drawImage(img,0,0,596,212);
      c.toBlob(b=>{ if(b) b.arrayBuffer().then(a=>{ SD.logo={jpeg:new Uint8Array(a),width:596,height:212}; }).catch(()=>{}); },"image/jpeg",0.9);
    }catch(_){} };
    img.src=new URL("./resources/company-logo-poster.webp",document.baseURI).href;
  }catch(_){}
}
/* The report file (James, 17 Dec 2026: "a button that gets me the report I need"). Made in the browser from what the tab
   already shows; COS keeps nothing. James, 17 Dec 2026 2:52 PM CT: "when i go to my get full report i cant copy it. i would
   like to be able to save it to my computer so i can send it": a computer (no touch screen) always downloads the PDF to
   its Downloads folder, never the system share menu (Windows has no Save there). A phone opens its share sheet (Files,
   Mail, Messages). Either way the made file stays on the tab as "Save again" and "Open" until the tab is redrawn. */
const sdOnPhone = () => { try{ return !W.wide && matchMedia("(pointer: coarse)").matches; }catch(_){ return false; } };
function sdSaveFile(file){
  const u=URL.createObjectURL(file), a=document.createElement("a"); a.href=u; a.download=file.name; a.style.display="none"; document.body.appendChild(a); a.click();
  setTimeout(()=>{ try{ a.remove(); }catch(_){} }, 1000);
  return u;
}
async function sdReportFile(g){
  const report=sdVisible(); if(!report) return;
  const info=sdGroupInfo(g), name=sdReportFileName(g, report.day);
  let file;
  try{ file=new File([buildSdPdf({report, group:g, wall:sdIsHistorical()?null:WALL.cams, logo:SD.logo||null, cached:sdVisibleFailed(), historical:sdIsHistorical()})], name, {type:"application/pdf"}); }
  catch(_){ toast("Couldn't make the report. Tap again."); return; }
  let shared=false;
  if(sdOnPhone()){
    try{ if(navigator.share && navigator.canShare && navigator.canShare({files:[file]})){ await navigator.share({files:[file], title:info.report}); shared=true; } }
    catch(e){ if(e && e.name==="AbortError") shared=true; /* closed the sheet: still offer the file below */ }
  }
  if(SD.made && SD.made.url) try{ URL.revokeObjectURL(SD.made.url); }catch(_){}
  const url = shared ? URL.createObjectURL(file) : sdSaveFile(file);
  SD.made={g, name, url, shared};
  if(!shared) toast("Saved to your Downloads folder: "+name);
  drawSd();
}
function drawSd(){
  const box=$("sdBody"); if(!box) return;
  const r=sdVisible();
  if(!r){ box.replaceChildren(sdDateControls(),h("p",{class:"note",text:sdVisibleFailed() ? "SD report unavailable. Check your sign-in or choose another day." : "Loading the SD card report…"})); return; }
  sdLogo();
  const c=r.counts, day=new Date(r.day+"T12:00:00Z").toLocaleDateString("en-US",{weekday:"long",month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
  const hours=sdDayHours(r.day), warnings=sdWarnings(r, Date.now(), sdVisibleFailed(), sdIsHistorical());
  const every=sdNow(r), mine=sdGroupCameras(every, SD.g), k=sdTally(mine), n=key=>k[key]||0;
  const want=squash(SD.q);
  const shown=mine.filter(x=>(SD.f==="all" || x.verdict===SD.f) && (!want || [x.unit,x.camera,x.customer].some(v=>v && squash(v).includes(want))));
  const list=sdUnits(shown);
  const gb = sdGbText;
  const fact = (icon, tone, text) => { const i=boldIcon(icon); i.style.setProperty("--tone",tone); return h("span",null,i,text); };
  const camRow=(u,x,told)=>{
    /* one unit, one instruction: the same "what to do" is not repeated under each of its cameras */
    const todo = x.todo && !told.has(x.todo) ? x.todo : null; if(x.todo) told.add(x.todo);
    const why=x.reason;
    const pct=x.recordedS==null ? 0 : Math.min(100,Math.floor(x.recordedS*100/(hours*3600)));
    const facts=[];
    /* a recorder (.19) reports its hard drive, which runs full and overwrites, so its free space is left out */
    if(x.totalMb) facts.push(fact("sd","#d8bf8a",gb(x.totalMb)+(x.recorder ? " recorder drive" : " card"+(x.freeMb!=null ? " · "+gb(x.freeMb)+" free" : ""))));
    if(x.motion) facts.push(fact("eye","#ffc23d",x.motion+" motion event"+(x.motion===1?"":"s")));
    /* days of video really kept (12 Dec 2026, James: accurate footage answers for customers) */
    if(x.daysHeld!=null) facts.push(fact("hist",x.daysHeld<7 ? "#ffc23d" : "#9aa7bd","Estimated retention "+x.daysHeld+" day"+(x.daysHeld===1?"":"s")+" of video"));
    else if(x.weekOld===false) facts.push(fact("hist","#9aa7bd","No recording found in the week-old sample"));
    if(x.at && Number.isFinite(Date.parse(x.at))) facts.push(fact("hist","#9aa7bd","Checked "+when(Math.round(Date.parse(x.at)/1000))));
    /* Live picture status is independent of playback. */
    if(x.videoOk===true && x.videoAt) facts.push(fact("wall","#3fd27f","Live picture "+when(Math.round(Date.parse(x.videoAt)/1000))));
    return h("div",{class:"sdcam"},
      h("div",{class:"sdring sd-"+x.verdict,style:"--p:"+pct,title:x.recordedS==null ? "Recording duration unknown" : sdHours(x.recordedS)+" of "+hours+" h listed"},h("b",null,x.recordedS==null ? "—" : sdHours(x.recordedS),h("small",{text:x.recordedS==null ? "UNKNOWN" : "OF "+hours+" H"}))),
      h("div",{class:"sdtxt"},h("div",{class:"sdline"},h("b",{text:shortCam(u.unit,x.camera),title:x.camera}),h("span",{class:"sdpill sd-"+x.verdict,text:SD_WORDS[x.verdict]})),why ? h("span",{text:why}) : null,
        /* James, 17 Dec 2026: "COS should figure out on its own and report the solutions back" (cos_sd_why_v1) */
        x.found ? h("p",{class:"sdfound sdc-"+(x.cause||"camera")},h("b",{text:"COS found: "}),x.found) : null,
        todo ? h("p",{class:"sdtodo"},h("b",{text:"What to do: "}),todo) : null,
        facts.length ? h("div",{class:"sdfacts"},...facts) : null));
  };
  /* A unit with nothing to do is one line (tap to open); a unit with a job shows its cameras. */
  const card=u=>{
    const where=[u.customer, u.placement==="SHOP" ? "In the shop" : !u.placement ? "Not matched in mHelp" : ""].filter(Boolean).join(" · ");
    const name=h("div",{class:"sdname"},h("b",{text:u.unit}),h("small",{text:where}));
    const open=h("button",{class:"sdopen",type:"button",onclick:ev=>{ ev.preventDefault(); openByName(u.unit,true); }},"Open unit");
    const quietUnit = SD_RANK[u.worst]>=SD_RANK.green;
    const told=new Set();
    if(!(quietUnit && SD.f==="all" && !want)) return h("div",{class:"sdunit sd-"+u.worst},h("div",{class:"sdhead"},name,open),...u.cameras.map(x=>camRow(u,x,told)));
    const kept=u.cameras.map(x=>x.daysHeld).filter(d=>d!=null), least=kept.length ? Math.min(...kept) : null;
    const rec=u.cameras.filter(x=>x.recordedS>0).length, inShop=u.placement==="SHOP" || !u.good;
    const sum = !inShop ? u.good+" of "+u.cameras.length+" passed" : u.placement!=="SHOP" ? "Excluded" : rec ? "In the shop · "+rec+" with recordings" : "In the shop · excluded";
    return h("details",{class:"sdunit sdfold sd-"+u.worst,open:SD.open.has(u.unit),ontoggle:ev=>{ ev.currentTarget.open ? SD.open.add(u.unit) : SD.open.delete(u.unit); }},
      h("summary",{class:"sdhead"},name,h("span",{class:"sdsum"},h("b",{class:inShop?"shop":"",text:sum}),least!=null ? h("small",{class:least<7?"low":"",text:"estimated "+least+(kept.length>1?"+":"")+" day"+(least===1?"":"s")}) : null)),
      h("div",{class:"sdfoldbar"},open),...u.cameras.map(x=>camRow(u,x,told)));
  };
  /* Card sizes (James, 12 Dec 2026: "how many of each camera have 512 GB or 128 GB, one terabyte etc."). One line of counts,
     opened for each model's sizes and the cameras with the smallest card, by site. Chrome only: no status colour here. */
  const cardsBox=k=>{
    if(!k || (!k.sizes.length && !k.unknown)) return null;
    const chip=(n,label,mute)=>h("span",{class:"cdchip"+(mute?" mute":"")},h("b",{text:String(n)}),label);
    const order=k.sizes.map(x=>x.size);
    const sum=[...k.sizes.map(x=>chip(x.n,x.size)), k.noCard ? chip(k.noCard,"no card",true) : null, k.unknown ? chip(k.unknown,"not read yet",true) : null];
    const sites=new Map();
    for(const x of k.small){ const site=x.customer || "No site in mHelp"; if(!sites.has(site)) sites.set(site,new Map()); const u=sites.get(site); if(!u.has(x.unit)) u.set(x.unit,[]); u.get(x.unit).push(x); }
    const smallLabel = k.smallest ? (k.smallest>=1024 ? (k.smallest/1024)+" TB" : k.smallest+" GB") : "";
    const drives = k.drives.length ? "Recorder hard drives: "+k.drives.map(x=>x.n+" × "+x.size).join(", ")+(k.drivesUnknown ? ", "+k.drivesUnknown+" not read yet" : "")+"." : "";
    return h("details",{class:"sdcards",id:"sdCards",open:SD.cardsOpen,ontoggle:ev=>{ SD.cardsOpen=ev.currentTarget.open; }},
      h("summary",null,h("span",{class:"cdtitle"},(()=>{ const i=boldIcon("sd"); i.style.setProperty("--tone","#d8bf8a"); return i; })(),"Card sizes"),h("span",{class:"cdchips"},...sum)),
      h("p",{class:"sdsub",text:"Each camera's SD card as the nightly check last read it (cameras report size only, not the card's speed class). "+drives}),
      h("div",{class:"cdmodels"},...k.models.map(m=>h("div",{class:"cdmodel"},
        h("div",{class:"cdmhead"},h("b",{text:m.model}),h("small",{text:m.n+" camera"+(m.n===1?"":"s")})),
        h("div",{class:"cdchips"},...order.filter(z=>m.sizes[z]).map(z=>chip(m.sizes[z],z)), m.noCard ? chip(m.noCard,"no card",true) : null, m.unknown ? chip(m.unknown,"not read yet",true) : null)))),
      k.small.length ? h("div",{class:"cdsmall"},h("h4",{text:"Smallest cards ("+smallLabel+"): "+k.small.length+" camera"+(k.small.length===1?"":"s")}),
        ...[...sites.entries()].map(([site,u])=>h("div",{class:"cdsite"},h("b",{text:site}),
          ...[...u.entries()].map(([unit,cams])=>h("div",{class:"cdunit"},h("button",{type:"button",class:"sdopen",onclick:()=>openByName(unit,true)},unit),h("span",{text:cams.map(x=>shortCam(unit,x.camera)).join(", ")})))))) : null);
  };
  /* James, 13 Dec 2026 ("I don't even know what I'm looking at when I first get there"): the top answers one question,
     "is every camera recording?", then lists only the jobs, in order, each with who does it; good and shop cameras are
     one quiet line; card sizes sit at the bottom. Tapping a job shows those cameras below.
     James, 17 Dec 2026: three buttons on top split the same report into Helios / all but Helios / everything, each with
     its own answer, jobs, list and report file. The jobs are slim rows so the list starts on the first phone screen. */
  const head=sdHeadline(k, SD.g);
  const answer = h("h2",null, head.count ? h("em",{class:head.ok && !warnings.length?"ok":"",text:head.count}) : null, head.rest);
  const SD_JOB={
    red:["Priority review","Check the recording schedule and playback. Preserve needed footage before servicing storage."],
    novideo:["Check live picture","The picture request failed. Test playback separately."],
    login:["Check access","IT should verify the connection and permissions, then retry."],
    offline:["Get it back online","Check power and the router. Recording status is unknown."],
    amber:["Review results","Check the warning or follow up on an incomplete read."]
  };
  const listTop=()=>{ const t=$("sdBody") && $("sdBody").querySelector(".sdlisthead"); if(t && t.scrollIntoView) t.scrollIntoView({block:"start",behavior:"smooth"}); };
  const pick=key=>{ SD.f = SD.f===key ? "all" : key; drawSd(); listTop(); };
  const job=key=>h("button",{class:"sdstat sdjob sd-"+key,type:"button","aria-pressed":String(SD.f===key),onclick:()=>pick(key)},
    h("b",{text:String(n(key))}),h("span",{text:SD_JOB[key][0]}),h("small",{text:SD_JOB[key][1]}),h("i",{class:"sdgo",text:SD.f===key ? "Showing" : "Show"}));
  const quiet=(key,label)=>h("button",{class:"sdstat sdquiet sd-"+key,type:"button","aria-pressed":String(SD.f===key),onclick:()=>pick(key)},h("b",{text:String(n(key))}),h("span",{text:label}));
  const showing = SD.f==="all" ? "All cameras" : SD.f==="green" ? "Passed" : SD.f==="grey" ? "Outside field totals" : SD_JOB[SD.f] ? SD_JOB[SD.f][0] : SD_WORDS[SD.f];
  const jobs=SD_JOBS.filter(key=>n(key));
  const groupBtn=g=>{
    const t = g.key===SD.g ? k : sdTally(sdGroupCameras(every, g.key));
    const line = !t.eligible ? "No eligible checks" : t.green+" of "+t.eligible+" passed";
    return h("button",{class:"sdgroup"+(t.need || warnings.length ?" need":""),type:"button","data-g":g.key,"aria-pressed":String(SD.g===g.key),onclick:()=>{
      if(SD.g!==g.key){ SD.g=g.key; SD.f="all"; SD.q=""; try{ localStorage.setItem(SD_GROUP_KEY,g.key); }catch(_){} }
      drawSd(); }},h("b",{text:g.label}),h("span",{text:line}),t.need ? h("i",{text:t.need+" to do"}) : null);
  };
  const info=sdGroupInfo(SD.g);
  const getBtn=h("button",{class:"sdpdf",type:"button",id:"sdGet"},boldIcon("sd"),(sdOnPhone() ? "Get " : "Save ")+(SD.g==="helios" ? "the Helios report" : SD.g==="rest" ? "the report without Helios" : "the full report"));
  getBtn.addEventListener("click",()=>{ void sdReportFile(SD.g); });
  /* the file just made: save it again (to this computer or phone) or open it to read or print */
  const made = SD.made && SD.made.g===SD.g ? SD.made : null;
  const madeRow = made ? h("div",{class:"sdmade",id:"sdMade"},h("span",null,made.shared ? "Shared " : "Saved to Downloads: ",h("b",{text:made.name})),
    h("a",{class:"sdmadebtn",href:made.url,download:made.name,id:"sdSaveAgain"},"Save again"),
    h("a",{class:"sdmadebtn",href:made.url,target:"_blank",rel:"noopener",id:"sdOpen"},"Open")) : null;
  box.replaceChildren(
    h("div",{class:"sdtop sdhero"},h("div",{class:"sdeyebrow"},boldIcon("sd"),"SD cards · "+day),
      sdDateControls(),
      sdIsHistorical() ? h("p",{class:"sdmeta",text:"Historical recording results matched to the current COS roster. Live picture status is not included."}) : null,
      warnings.length ? h("p",{class:"sdwarning",role:"status",text:warnings.join(" ")}) : null,
      h("div",{class:"sdgroups",role:"group","aria-label":"Which units to report on"},...SD_GROUPS.map(groupBtn)),
      answer,
      h("div",{class:"sdreport"},getBtn,h("small",{text:k.units+" unit"+(k.units===1?"":"s")+", "+k.cameras+" "+(k.cameras===1?"entry":"entries")+". "+(sdOnPhone() ? "A PDF made on this phone to save or send." : "A PDF saved to this computer's Downloads folder, ready to attach to an email.")})),
      madeRow,
      h("p",{class:"sdsub",text: k.need ? k.need+(k.need===1?" needs review. ":" need review. ")+(k.unverified ? "Recording duration unknown for "+k.unverified+"." : "") : "No issues listed for this selection."}),
      jobs.length ? h("div",{class:"sdacts"},...jobs.map(job)) : null,
      h("div",{class:"sdquiets"},quiet("green","passed"),quiet("grey","outside field totals")),
      h("p",{class:"sdmeta",text:["COS reads storage and recording lists. A live picture does not verify recorded playback.", Number.isFinite(Date.parse(r.checkedAt)) ? "Last read "+when(Math.round(Date.parse(r.checkedAt)/1000))+"." : "",
        SD.g==="all" && c.underWeek ? c.underWeek+" with estimated retention under a week." : "",
        r.mailed ? "A report for this day was emailed." : ""].filter(Boolean).join(" ")})),
    h("div",{class:"sdlisthead"},h("h3",null,"Showing: ",h("b",{text:showing})," · "+list.length+" "+(SD.g==="helios"?"Helios ":"")+"unit"+(list.length===1?"":"s")),
      SD.f!=="all" ? h("button",{class:"sdall",type:"button",onclick:()=>{ SD.f="all"; drawSd(); }},"Show all "+mine.length) : null),
    /* James, 17 Dec 2026: "what does 15 of 24 hrs mean?" One line says what the ring is. */
    h("p",{class:"sdkey"},h("b",{text:"The ring shows "}),"listed recording time (hours:minutes) out of "+hours+" hours Central. A recorder shows its shortest channel. Passing allows less than 10 minutes missing in total."),
    h("div",{class:"controls sdbar-ctl"},h("input",{class:"search",type:"search",placeholder:"Find a unit, camera or customer",value:SD.q,"aria-label":"Find a unit, camera or customer",oninput:ev=>{ SD.q=ev.target.value; drawSd(); const i=$("sdBody").querySelector("input.search"); if(i){ i.focus(); i.setSelectionRange(i.value.length,i.value.length); } }})),
    list.length ? h("div",{class:"sdlist"},list.map(card)) : h("div",{class:"empty",text:"No matching results. Check the filters or choose Show all."}),
    ...[sdIsHistorical()?null:cardsBox(r.cards)].filter(Boolean));
}
/* Saved Watchful comparisons. The tab groups equal hours, the unit card keeps each individual day. */
const showSchedule = makeScheduleView($("schedBody"), h, q=>squash(q), unit=>openByName(unit,true));
function drawSched(){
  const report=SD.rep?.schedule;
  if(report) showSchedule(report);
  else $("schedBody").replaceChildren(h("p",{class:"note",text:SD.rep ? "No saved schedule check yet." : "Loading schedules…"}));
}
const SCH_WORD = { gap:"Detection gap", extra:"Extra detection", match:"Matches", unlinked:"Not compared" };
function schedTodo(k){
  return k.verdict==="gap" ? "Review the intrusion schedule. Watchful is armed while camera detection is off."
    : k.verdict==="extra" ? "Detection runs outside Watchful’s armed hours. No action needed."
    : k.verdict==="unlinked" ? "Check the Watchful site link and the last schedule reading."
    : "";
}
function schedRow(k){
  const mins = k.verdict==="gap" ? k.gapMin : k.verdict==="extra" ? k.extraMin : 0;
  const times = k.verdict==="gap" ? k.gaps : k.verdict==="extra" ? k.extras : [];
  const todo = schedTodo(k);
  return h("div",{class:"schrow sch-"+k.verdict},
    h("div",{class:"schhead"},h("div",null,h("b",{text:k.camera}),h("small",{text:k.watchful ? "Watchful site · "+k.watchful : "Watchful site unavailable"})),
      mins ? h("span",{class:"schmin",text:SCH_WORD[k.verdict]+" · "+scheduleDuration(mins)+"/week"}) : h("span",{class:"schpill",text:SCH_WORD[k.verdict]})),
    (k.cameraAt || k.watchfulAt)?h('p',{class:'sdmeta',text:[k.cameraAt?'Camera read '+new Date(k.cameraAt).toLocaleString('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'Camera read time unavailable',k.watchfulAt?'Watchful read '+new Date(k.watchfulAt).toLocaleString('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'Watchful read time unavailable'].join(' · ')+' Central'}):null,
    times.length ? h("div",{class:"schtimes"},...times.map(t=>h("span",{text:t}))) : null,
    todo ? h("p",{class:"sdtodo"},todo) : null);
}
/* ---------- Before it went offline (James, 11 Dec 2026: "when the camera goes offline we can see the last 30 seconds")
   COS cannot reach a camera while it is offline, but its SD card keeps the recording. Once Star4Live shows the camera
   online again, the next Wall run pulls 35 s to 5 s before the drop. Read only at the camera. */
const DROP_WORD = { waiting:"Waiting for it to come back online", pulled:"", no_video:"No recording on the card for that time", failed:"Could not pull it yet, trying again", gave_up:"Not back online within 7 days" };
function dropsFor(k){ const l=WALL.drops; if(!l) return []; const u=squash(k); return l.filter(d=>squash(d.unit)===u); }
const dropWhen = iso => { const t=Date.parse(iso||""); return isFinite(t) ? when(Math.round(t/1000)) : ""; };
function dropRow(d){
  return h("div",{class:"droprow d-"+d.state},
    h("div",{class:"drophead"},h("b",{text:d.camera}),h("span",{text:"Went offline "+dropWhen(d.droppedAt)+(d.backAt ? " · back "+dropWhen(d.backAt) : "")})),
    d.url ? dropPlayer(d) : h("p",{class:"note",text:DROP_WORD[d.state] || ""}),
    d.url ? h("p",{class:"note",text:"The "+Math.round(dropSecs(d)||30)+" seconds of recording just before it went offline, from its SD card."}) : null);
}
const dropSecs = d => d.parts && d.parts.length>1 ? d.parts.reduce((a,p)=>a+(Number(p.seconds)||0),0) : d.seconds;
/* 18 Dec 2026: the 30 s comes in up to three 10-second pieces (one long pull ran out of computing time). One player plays
   them in order, and Part 1 / 2 / 3 jumps to a piece; a clip in one piece plays as before. Same on a desk and a phone. */
function dropPlayer(d){
  const parts=(d.parts&&d.parts.length) ? d.parts : [{url:d.url,seconds:d.seconds}];
  const vid=h("video",{class:"dropvid",controls:true,playsinline:true,preload:"metadata",src:parts[0].url});
  if(parts.length<2) return vid;
  let at=0;
  const btns=parts.map((p,i)=>h("button",{class:"chip droppart"+(i===0?" on":""),type:"button",onclick:()=>go(i,true)},"Part "+(i+1)));
  function go(i,play){ at=i; vid.src=parts[i].url; btns.forEach((b,k)=>b.classList.toggle("on",k===i)); if(play) vid.play().catch(()=>{}); }
  vid.addEventListener("ended",()=>{ if(at+1<parts.length) go(at+1,true); });
  return h("div",{class:"dropplay"},vid,h("div",{class:"dropparts"},...btns));
}
function dropBox(v){
  const l=dropsFor(v.k); if(!l.length) return null;
  const pulled=l.filter(d=>d.url).length, waiting=l.filter(d=>d.state==="waiting").length;
  const line = pulled ? pulled+" clip"+(pulled===1?"":"s")+" from just before it went offline" : waiting ? "Pulled once the camera is back online" : "No clip";
  const sum=h("summary",null,h("span",{class:"ft",text:"Before it went offline"}),h("span",{class:"fl",text:line}));
  const el=h("details",{class:"box fold drops",id:"cardDrops"},sum,h("div",{class:"droplist"},...l.slice(0,8).map(dropRow)));
  boldPaint(el,"Before it went offline",sum);
  return el;
}
/* The unit card's own part: this unit's cameras against its Watchful site. */
function schedFor(v){ const x=SD.rep && SD.rep.schedule; if(!x) return null; const k=squash(v.k); const l=x.cameras.filter(c=>squash(c.unit)===k); return l.length ? l : null; }
function schedBox(v){
  const l=schedFor(v); if(!l) return null;
  const gaps=l.filter(k=>k.verdict==="gap").length;
  const savedCheck=SCHED_CHECKS.get(v.k);
  const check=savedCheck?.compareRefreshed && !schedulesCoverCheck(l,savedCheck)?{...savedCheck,compareRefreshed:false,
    compareNote:'This saved report is older than the latest camera check. Use Verify now to refresh the comparison.'}:savedCheck;
  const line = check && !check.compareRefreshed ? 'Saved comparison · verification needed' : gaps ? gaps+" camera"+(gaps===1?"":"s")+" miss Watchful time" : l.some(k=>k.verdict==="unlinked") ? l.filter(k=>k.verdict==="unlinked").length+" not compared" : "Covers Watchful's armed time";
  const sum=h("summary",null,h("span",{class:"ft",text:"Schedule vs Watchful"}),h("span",{class:"fl"+(gaps?" bad":""),text:line}));
  const el=h("details",{class:"box fold sched",id:"cardSched"},sum,
    h('p',{class:'sch-meta',text:check?.compareRefreshed?'Comparison refreshed from the camera and Watchful.':'Saved comparison. Camera and Watchful reads may be older than the last change.'}),
    check && !check.compareRefreshed?h('p',{class:'sch-meta',text:check.compareNote||'The latest camera check could not refresh this comparison.'}):null,
    hooks?.match?.preview && S.can===true && v.u.s==='v'?h('div',{class:'mw-top'},h('button',{class:'mw-alt',type:'button',onclick:()=>{showCardSection('cardMatch');void MATCH?.verify(v);}},'Verify now')):null,
    h("div",{class:"schlist one"},...l.map(k=>schedRow(k))));
  boldPaint(el,"Schedule",sum);
  return el;
}
const DN = { view:null, at:0, more:false, desk:null, disposed:false };
cleanups.push(()=>{ DN.disposed=true; DN.desk?.dispose(); });
async function loadDown(){
  if(!hooks || typeof hooks.loadDown!=="function") return;
  try{
    const r = await hooks.loadDown();
    if(DN.disposed) return;
    if(!r || r.ok!==true){ if(r && (r.status===401 || r.status===403)) $("tabDown").hidden = true;
      if($("tabDown").hidden){ DN.desk?.dispose(); DN.desk=null; DN.view=null; } if(S.view==="down") drawDown(); return; }
    DN.view = downView(r.data, Date.now()); DN.at = Date.now();
    /* A paused watch is a snapshot: the tab's number is then the Board's own down count (see boardDown). */
    const bdn = DN.view.stale ? (S.meta && S.vmap ? allViews().filter(u=>u.status==="down").length : 0) : null;
    const t=$("tabDown"); t.hidden=false; t.textContent=tabLabel(DN.view, bdn); t.classList.toggle("alert", (DN.view.stale ? bdn : DN.view.counts.down)>0);
    if(hooks.alertMail && DN.view.mode.tone==="dry"){
      if(!DN.desk) DN.desk=mountAlerts(root,hooks.alertMail,n=>openByName(n,true));
      else DN.desk.badge();
    }else if(DN.desk){ DN.desk.dispose(); DN.desk=null; }
    if(S.view==="down") drawDown();
  }catch(_){ /* the tab keeps its last answer */ }
}
const dnWhen = ms => ms ? when(ms/1000) : "";
/* The tab reads top to bottom as a decision: one sentence, the cards that need you, then everything else folded away. */
function drawDown(){
  const box=$("dnBody"); if(!box) return;
  const v=DN.view;
  if(!v){ box.replaceChildren(h("p",{class:"note",text:"The alerts could not be read yet. They load again every 2 minutes."})); return; }
  /* The cards are lined up with the Board's own reading before they are shown: see alignWithBoard. */
  const bvs = S.meta && S.vmap ? allViews() : null, bidx = {};
  if(bvs) for(const u of Object.values(S.vmap)) for(const n of [u.k, u.name]) if(n){ const k=squash(n); (bidx[k]=bidx[k]||new Set()).add(u); }
  const one = n => { const hit=bidx[squash(n)]; return hit && hit.size===1 ? [...hit][0] : null; };
  const c=v.counts, cards=alignWithBoard(decisions(v, Date.now()), bvs ? {keyOf:squash,
    placeOf:n=>{ const u=one(n); return u ? (u.place==="shop" ? "shop" : "field") : ""; },
    statusOf:n=>{ const u=one(n); return u && !splitReadings(u).length ? u.status : ""; },
    down:bvs.filter(u=>u.status==="down").sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true})).map(u=>({name:u.name}))} : null, v.stale), out=[];
  const downNow = v.stale && bvs ? bvs.filter(u=>u.status==="down").length : c.down, paused = staleWords(v);
  if(bvs) for(const d of cards){ if(d.group || d.shop) continue; const u=one(d.unit), pl=u ? planFor(u) : null; if(pl) d.plan=planLine(pl); }
  out.push(h("div",{class:"dnhead"},
    h("div",{class:"dnmode dn-"+v.mode.tone},h("i"),v.mode.title==="Dry run" ? "Dry run · emails go to valarm@" : "Emails "+v.mode.title.toLowerCase()),
    h("h2",{class:"dnh",text:headline(v, cards)}),
    paused ? h("p",{class:"note",id:"dnPaused",text:paused}) : null,
    h("div",{class:"dnstats"},
      dnStat(downNow,"down now","down"), dnStat(c.repeat,"keep dropping","warn"), dnStat(c.checking,"checking","unk"),
      dnStat(c.downToday,"down today","unk"), dnStat(c.backToday,"back today","up"))));
  if(cards.length) out.push(h("div",{class:"dncards"},...cards.map(dnCard)));
  else out.push(h("div",{class:"dnclear"},h("b",{text:"All clear"}),h("span",{text:"No field unit is down and none keep dropping."})));
  out.push(dnFold("Checking again", v.checking.length, "Missed one check. COS checks again in 5 minutes before anyone is emailed.",
    v.checking.map(u=>dnLine2(u.unit, "First miss "+dnWhen(u.since)+(u.check?" · "+u.check:""), u.unit))));
  const em = DN.more ? v.emails : v.emails.slice(0,25);
  out.push(dnFold("Emails, last 48 hours", v.emails.length, v.live ? "" : "Dry run: each one went to valarm@ instead of the people listed.",
    [...em.map(e=>dnLine2(e.unit, dnWhen(e.at)+" · "+e.kind+" · to "+[...e.to, ...e.cc].join(", "), e.unit)),
     v.emails.length>25 ? h("button",{class:"lk",type:"button",onclick:()=>{ DN.more=!DN.more; drawDown(); }},DN.more ? "Show fewer" : "Show all "+v.emails.length) : null]));
  const back=v.recent.filter(r=>!r.open).slice(0,40);
  out.push(dnFold("Down and back, last 48 hours", back.length, "",
    back.map(r=>{ const rs=restartFor(v, r.unit, r.started), helped=rs && rs.at<=r.closed;
      return dnLine2(r.unit, dnWhen(r.started)+" to "+dnWhen(r.closed)+" · "+r.lasted+(helped?" · back after a restart from COS":"")+(r.site?" · "+r.site:""), r.unit); })));
  out.push(h("p",{class:"dnfoot",text:"COS checks every field unit's IP every minute. Down means two missed checks 5 minutes apart. Read "+dnWhen(DN.at)+"."}));
  box.replaceChildren(...out);
}
const dnStat = (n,label,tone) => h("span",{class:"dnstat"+(n?"":" zero"),style:"--c:var(--"+tone+")"},h("b",{text:String(n)}),label);
function dnCard(d){
  const open = d.group ? null : h("button",{class:"dnopen",type:"button","aria-label":"Open "+d.unit,onclick:()=>openByName(d.unit,true)},"Open");
  return h("article",{class:"dncard t-"+d.tone},
    h("div",{class:"dntop"},h("span",{class:"dntag",text:d.title}),open),
    h("h3",{text:d.unit}),
    d.site ? h("p",{class:"dnsite",text:d.site}) : null,
    d.group ? h("div",{class:"dnchips"},...d.group.map(n=>h("button",{class:"chip",type:"button",onclick:()=>openByName(n,true)},n))) : (d.what ? h("p",{class:"dnwhat",text:d.what}) : null),
    d.restart ? h("p",{class:"dnrestart",text:d.restart}) : null,
    h("p",{class:"dntodo"},h("b",{text:"Do: "}),d.todo),
    d.plan ? h("p",{class:"dnplan",text:d.plan}) : null,
    (()=>{ if(d.group) return null; const l=dropsFor(d.unit), got=l.filter(x=>x.url).length;
      return l.length ? h("button",{class:"dnclip",type:"button",onclick:()=>{ if(openByName(d.unit,true)) showCardSection("cardDrops"); }},
        got ? "Watch the 30 s before it went offline" : "Clip from before it went offline: pulled once it is back") : null; })(),
    d.to && d.to.length ? h("p",{class:"dnto",text:"Email "+(DN.view.live?"goes":"would go")+" to "+d.to.join(", ")+(d.cc&&d.cc.length?" · Cc "+d.cc.join(", "):"")}) : null);
}
function dnFold(title, n, note, kids){
  return h("details",{class:"dnfold"},h("summary",null,h("span",{text:title}),h("b",{text:String(n)})),
    note ? h("p",{class:"note",text:note}) : null,
    n ? h("div",{class:"dnlist"},...kids) : h("p",{class:"note",text:"Nothing here."}));
}
const dnLine2 = (name, sub, open) => h("button",{class:"dnrow2",type:"button",onclick:()=>openByName(open,true)},h("b",{text:name}),h("span",{text:sub}));

/* ---------- Cameras tab: every camera, one row each, with its address and port ---------- */
const CAM_F = [["off","Offline"],["unk","No reading"],["on","Online"],["all","All"]];
function camItems(){
  const out=[];
  for(const v of Object.values(S.vmap||{})){
    if(v.mhOnly || v.retired || v.status==="notin" || v.status==="excl" || v.status==="nm") continue;
    if(!S.camShop && v.place!=="field") continue;
    const ip = v.ip && IPV4.test(v.ip) ? v.ip : "";
    const list = S.dev && S.dev[v.k];
    if(list && list.length) for(const c of list) out.push({v, ip, name:c.name, p:c.p, st: c.st===1 ? "on" : c.st===0 ? "off" : "unk", lo:c.lo, cam:c});
    else out.push({v, ip, name: v.u.s==="a" ? "Avigilon unit (one check for the whole unit)" : v.u.s==="r" ? "Recon unit (no camera list)" : "No camera list", p:0,
      st: v.fs==="up" ? "on" : (v.fs==="down"||v.fs==="issues") ? "off" : "unk", lo:0, unitOnly:true});
    const sp=speakerOf(v);
    if(sp) out.push({v, ip: ip || sp.ip, name:(v.name||v.k)+" / IP speaker", p:SPEAKER_PORT, st:sp.st, lo:sp.lo||0, speaker:true});
  }
  return out;
}
function drawCams(){
  if(!S.vmap) return;
  const all=camItems(), f=S.camF||"off", q=(S.camQ||"").trim().toLowerCase();
  const n={off:0,unk:0,on:0,all:all.length}; for(const x of all) n[x.st]++;
  $("camChips").replaceChildren(...CAM_F.map(([k,label])=>h("button",{class:"chip",type:"button","aria-pressed":String(f===k),onclick:()=>{ S.camF=k; drawCams(); }},label+" "+n[k])),
    h("button",{class:"chip",type:"button","aria-pressed":String(!!S.camShop),onclick:()=>{ S.camShop=!S.camShop; drawCams(); }},"Include shop"));
  const rank={off:0,unk:1,on:2};
  const rows=all.filter(x=>(f==="all"||x.st===f) && (!q || (x.name+" "+x.v.name+" "+x.v.site+" "+x.ip+" "+(x.p||"")).toLowerCase().includes(q)))
    .sort((a,b)=>rank[a.st]-rank[b.st] || a.v.name.localeCompare(b.v.name,undefined,{numeric:true}) || a.name.localeCompare(b.name,undefined,{numeric:true}));
  const word={off:"offline",unk:"with no reading",on:"online",all:""}[f];
  $("camCount").textContent = rows.length+" camera"+(rows.length===1?"":"s")+(word?" "+word:"")+(S.camShop?"":" in the field")+(q?" · matching “"+S.camQ.trim()+"”":"");
  $("camList").replaceChildren(...(rows.length ? rows.slice(0,400).map(camRow) : [h("div",{class:"empty",text:"Nothing matches."})]));
  $("camNote").textContent = (S.devAt ? "Camera list read "+when(S.devAt)+". " : "")+"Tap a unit to open its card. Avigilon units have one check for the whole unit, so they show as one line. Each Helios also lists its IP speaker (port 1700, checked every 30 minutes).";
}
function camRow(x){
  const split=x.cam && x.st==="off" && x.v.u.s==="v" && cameraReading(x.v,x.cam).split;
  const st = split ? ["warn","Reachable · Star4Live offline"] : x.st==="on" ? ["ok","Online"] : x.st==="off" ? ["bad","Offline"+(x.lo ? " since "+when(x.lo) : "")] : ["unk","No reading"];
  const links=[];
  if(!x.speaker && x.ip && nvrOnly(x.v)) links.push(...nvrLinks(x.ip));
  else if(x.speaker && x.ip) links.push(h("a",{class:"lk camlk",href:"http://"+x.ip+":"+x.p,target:"_blank",rel:"noopener noreferrer"},"Web"));
  else if(x.ip && x.p){ links.push(h("a",{class:"lk camlk",href:"http://"+x.ip+":"+x.p,target:"_blank",rel:"noopener noreferrer"},"Web")); links.push(h("a",{class:"lk camlk",href:"https://"+x.ip+":"+(x.p+43),target:"_blank",rel:"noopener noreferrer"},"HTTPS")); }
  else if(x.ip && x.v.u.s==="a"){ links.push(h("a",{class:"lk camlk",href:"http://"+x.ip,target:"_blank",rel:"noopener noreferrer"},"Web :80")); links.push(h("a",{class:"lk camlk",href:"https://"+x.ip+":8443",target:"_blank",rel:"noopener noreferrer"},"HTTPS :8443")); }
  const addr = x.ip ? (x.p ? x.ip+":"+x.p : x.ip) : "No IP saved";
  return h("div",{class:"camrow c-"+x.st},
    h("div",{class:"cw"},h("b",{text:x.name}),
      h("button",{class:"unitlk",type:"button",onclick:()=>openUnit(x.v.id)},x.v.name+(x.v.site?" · "+x.v.site:""))),
    h("span",{class:"cst "+st[0],text:st[1]}),
    h("div",{class:"camaddr"},h("b",{text:addr}),x.p ? h("small",{text:"inside 192.168.10."+(x.p/100)}) : null,x.ip ? copyBtn(x.p ? x.ip+":"+x.p : x.ip,"Address copied.") : null,...links));
}

/* ---------- data in ---------- */
function update(data){
  if(!data || !data.meta || !Array.isArray(data.units)) return;
  const units = data.units.map(u=>Object.assign({}, u, {id:unitId(u.k)}));
  S.feedCameras = data.cameras || {}; S.dev = S.feedCameras; S.devAt = data.meta.v; S.health = Array.isArray(data.health) ? data.health : [];
  if(inventoryBusy) candidate=data.mhelp||null;
  else if(!data.mhelp || data.mhelp.observedMs!==rejectedAt || !rejectedAt){
    if(!S.mh?.complete || (data.mhelp?.complete && data.mhelp.observedMs>=S.mh.observedMs)) S.mh=data.mhelp||null;
  }
  S.meta = data.meta; S.units = units; S.feedNote = ""; S.changes = Array.isArray(data.changes) ? data.changes : [];
  render();
  announce();
  saidSaved();
  if(S.ask) openByName(S.ask);
}
/* Another COS screen asked for a unit ("take me to the unit in COS"). James: the unit card here is the troubleshooting
   screen, so the unit opens on this card, never on the older Fleet details drawer. A name matches when it is the same
   once spaces, dashes and case are ignored, against the unit's name, its key and its mHelp listing; only one unit may
   match. Asked before the first reading arrives, it waits for it. Returns whether a unit was opened. */
const squash = x => String(x||"").toUpperCase().replace(/\d+/g,d=>"#"+String(+d)).replace(/[^A-Z0-9#]/g,"").replace(/^SS(?=#)/,"SOLARSPOTTER");
function openByName(name, stay = false){
  const want=squash(name); if(!want) return false;
  if(!S.meta || !S.vmap){ S.ask=name; return false; }
  S.ask=null;
  const hits=Object.values(S.vmap).filter(v=>[v.k, v.name, v.mh && v.mh.rec && v.mh.rec.label, v.rec && v.rec.label].some(x=>x && squash(x)===want));
  if(hits.length!==1){ toast(hits.length ? name+" matches more than one unit on the board. Search for it to pick the right one." : name+" is not on the board. Search for it, or check the Punch list."); return false; }
  /* The card lies over whichever tab is open. From inside the board (Wall, SD cards, Schedules, Alerts) the tab
     stays, so closing the card puts the person back where they were (James, 12 Dec 2026). */
  if(!stay && S.view!=="board") setView("board");
  openUnit(hits[0].id);
  return true;
}
/* Footage requests (James, 12 Dec 2026: "I get requests for footage from time to time I would like to have an area where I
   can investigate on COS make my job easy"). One place for a customer's request: pick the unit, the day and the times,
   COS asks every camera on that unit what it recorded, then pulls the clips you choose under the request's name. Each
   request keeps its clips together, with links good for 7 days to copy or email to the customer. Same Camera Desk
   function and rules (Owner and IT, read only at the camera, one pull at a time per camera). */
const FT = { focusNext:"", dest:"phone", batch:0, alarms:null, want:"", cust:"", unitId:"", revision:0, initialized:false, timeDirty:false, look:null, mine:[], pick:{}, len:30, reqs:null, at:0, unit:"", day:"", from:"", to:"", name:"", cams:null, rows:{}, busy:"", msg:null, prog:"", stop:false, open:null, play:null };
const FT_WHOLE_MAX_S = 30*60, FT_MOTION_MAX = 15, FT_PART_S = 55;
/* 15 Dec 2026 (James: "Need better controls"): on 14 Dec the Blazer Clay police review was pulled by hand, 55 seconds at a
   time (Spotter 236HD Cam 3, 17:48:00, 17:48:55, 17:49:50 ...), and some parts came back short (7.8 s of 55). One length
   list now runs up to 30 minutes: COS pulls it part after part, picks up where a short part stopped, skips stretches the
   camera did not record, and keeps going after a part fails. */
const FT_LENS = [15,30,60,120,300,600,1800];
function footLenLabel(s){ s=Math.max(0,Math.round(s)); if(s<60) return s+" s"; const m=Math.floor(s/60), r=s%60; return r ? m+" min "+r+" s" : m+" min"; }
/* The next moment at or after t that the camera listed as recorded (end when nothing else is recorded before it). */
function footRecordedFrom(cam, t, end){
  const r=FT.rows[cam.id]; if(!r || !r.segs || !r.segs.length) return t;
  for(const x of r.segs){ if(x.end<=t) continue; return x.begin<=t ? t : Math.min(x.begin, end); }
  return end;
}
function footClearLook(){
  if(FT.look){ FT.look.stop=true; for(const i of FT.look.items||[]) try{ URL.revokeObjectURL(i.img); }catch(_){} }
  FT.look=null;
}
/* A changed unit or time must never reuse the previous request's recordings or finish its asynchronous search. */
function footReset(){ FT.revision++; footClearLook(); FT.stop=true; FT.cams=null; FT.win=null; FT.rows={}; FT.pick={}; FT.busy=""; FT.prog=""; FT.msg=null; FT.alarms=null; FT.timeDirty=false; }
function footTimeChanged(field, value){
  if(FT[field]===value) return;
  FT[field]=value; footReset(); FT.timeDirty=true;
  FT.msg={text:"Time window changed. Find footage again to check recordings and Watchful for this window."};
  const box=$("footBody"); if(!box) return;
  // Native date/time controls emit changes between segments. Keep the input and
  // its ancestors connected; refocusing a replacement loses the active segment.
  box.querySelectorAll(".ft-result,.ft-alarms,.ft-lookbox,.ft-search-msg,.dk-msg.run").forEach(el=>el.remove());
  const form=box.querySelector(".ft-form"), find=box.querySelector(".ft-find");
  if(find) find.disabled=false;
  if(form) form.after(h("p",{class:"dk-msg ft-search-msg",text:FT.msg.text}));
}
async function loadFoot(){
  if(!hooks || !hooks.desk || typeof hooks.desk.requests!=="function") return;
  try{
    const r = await hooks.desk.requests();
    if(!r || r.ok!==true){ if(S.view==="foot"){ FT.msg = {err:true, text:(r && r.error) || "Footage requests could not be read."}; drawFoot(true); } return; }
    FT.reqs = r.data; FT.at = Date.now(); $("tabFoot").hidden = false;
    if(S.view==="foot") drawFoot(true);
  }catch(_){ /* the tab stays hidden */ }
}
function footUnits(){ return S.vmap ? Object.values(S.vmap).filter(v=>v.u && !v.stand && !v.support && ["Alibi","Avigilon","Recon II"].includes(v.fam)).sort((a,b)=>String(a.name).localeCompare(String(b.name),undefined,{numeric:true})) : []; }
function footUnit(){
  const units=footUnits(), w=footageUnitKey(FT.unit); if(!w) return null;
  const chosen=FT.unitId && units.find(v=>v.id===FT.unitId && footageUnitKey(v.name)===w); if(chosen) return chosen;
  const matches=units.filter(v=>footageUnitKey(v.name)===w || footageUnitKey(v.k)===w);
  return matches.length===1 ? matches[0] : null;
}
/* By customer (James, 13 Dec 2026: "a way to pull up equipment by customer names also. You should have it all in mHelp").
   A unit's customer is its mHelp customer while it is in the field (else the site COS has for it). */
function footCust(v){ return footageCustomer(v); }
function footCustUnits(c){ const w=squash(c); return w ? footUnits().filter(v=>squash(footCust(v))===w) : []; }
function footSuggest(q){ return footageSuggestions(footUnits(),q); }
/* Look for it (James, 13 Dec 2026: "make it easier and smarter to pick up what we are looking for. For instance; guy
   stealing a box. Cos would look for that in the footage"). For every camera COS takes a 5-second look at each motion
   event (two for a long one), or one every few minutes where the camera marks no motion, turns each into a still on this
   phone, and asks the AI how well each still fits what was asked. Best matches first. Nothing is kept anywhere. */
const LOOK_PER_CAM = 24, LOOK_MAX = 72;
/* 13 Dec 2026 (James: "I don't want to pay. Figure it out"): the finder runs on the phone (free, nothing leaves it). It
   knows people, vehicles, bags, bikes and animals, not what someone is doing, so the words pick what to find. */
const LOOK_WORDS = [
  [/\b(guy|guys|man|men|woman|women|person|people|someone|somebody|anyone|kid|kids|child|worker|thief|thieves|intruder|trespass\w*|steal\w*|stole|carry\w*|walk\w*|climb\w*|jump\w*|loiter\w*|break\w*|broke)\b/i, ["person"]],
  [/\b(truck|pickup|car|cars|van|suv|vehicle|vehicles|trailer|semi|jeep|driv\w*)\b/i, ["car","truck","bus"]],
  [/\b(bike|bicycle)\b/i, ["bicycle"]], [/\b(motorcycle|motorbike|dirt ?bike|atv)\b/i, ["motorcycle"]],
  [/\b(dog|dogs|animal|animals|cat|deer|coyote|horse|cow)\b/i, ["dog","cat","horse","cow","sheep","bear"]],
  [/\b(bag|bags|backpack|suitcase|purse|duffel)\b/i, ["backpack","handbag","suitcase"]],
];
const LOOK_NAMES = {person:"Person", car:"Car", truck:"Truck", bus:"Bus", bicycle:"Bike", motorcycle:"Motorcycle", dog:"Dog", cat:"Cat", horse:"Horse", cow:"Cow", sheep:"Animal", bear:"Animal", backpack:"Bag", handbag:"Bag", suitcase:"Bag"};
function footWanted(w){ const s=new Set(); for(const [re,cls] of LOOK_WORDS) if(re.test(w)) for(const c of cls) s.add(c); return s; }
function footScore(dets, wanted){
  const mine=dets.filter(d=>wanted.has(d.cls)); if(!mine.length) return 0;
  let best=Math.max(...mine.map(d=>d.score));
  // two kinds asked for and both seen (a person and a bag, a person and a truck): a little higher
  const kinds=new Set(mine.map(d=>LOOK_NAMES[d.cls]||d.cls)); if(kinds.size>1) best=Math.min(1,best+0.1);
  return Math.round(best*100);
}
function footNote(dets, wanted){
  const seen=new Map(); for(const d of dets){ const n=LOOK_NAMES[d.cls]; if(!n) continue; const k=n+(wanted.has(d.cls)?"":"~"); seen.set(k,Math.max(seen.get(k)||0,d.score)); }
  const parts=[...seen].sort((a,b)=>(a[0].endsWith("~")-b[0].endsWith("~")) || b[1]-a[1]).map(([k,v])=>k.replace("~","")+" "+Math.round(v*100)+"%");
  return parts.length ? "Seen: "+parts.join(", ") : "No people, vehicles, bags or animals seen";
}
async function footBoxes(blob, dets, wanted){
  try{
    const bmp=await createImageBitmap(blob), cv=document.createElement("canvas"); cv.width=bmp.width; cv.height=bmp.height;
    const g=cv.getContext("2d"); g.drawImage(bmp,0,0); try{ bmp.close(); }catch(_){}
    g.lineWidth=Math.max(2,Math.round(cv.width/240));
    for(const d of dets){ if(!LOOK_NAMES[d.cls]) continue; g.strokeStyle=wanted.has(d.cls)?"#f2c14e":"rgba(255,255,255,.55)"; g.strokeRect(d.box[0],d.box[1],d.box[2],d.box[3]); }
    return await new Promise(ok=>cv.toBlob(b=>ok(b||blob),"image/jpeg",0.82));
  }catch(_){ return blob; }
}
function footThin(ts, n){ ts=[...new Set(ts)].sort((a,b)=>a-b); if(ts.length<=n) return ts; const out=[]; for(let i=0;i<n;i++) out.push(ts[Math.floor(i*ts.length/n)]); return out; }
function footMoments(){
  const w=FT.win, out=[]; if(!w || !FT.cams) return out;
  for(const cam of FT.cams){
    const r=FT.rows[cam.id]; if(!r || !r.segs || !r.segs.length) continue;
    const mot=r.segs.filter(x=>x.motion && x.end>w.b && x.begin<w.e); let ts=[];
    if(mot.length) for(const x of mot){ const a=Math.max(w.b,x.begin), b=Math.min(w.e,x.end); ts.push(a+1); if(b-a>40) ts.push(Math.floor((a+b)/2)); }
    else {
      const rec=r.segs.map(x=>[Math.max(w.b,x.begin),Math.min(w.e,x.end)]).filter(x=>x[1]-x[0]>=6), total=rec.reduce((n,x)=>n+x[1]-x[0],0);
      const step=Math.max(120, Math.ceil(total/LOOK_PER_CAM));
      for(const [a,b] of rec) for(let t=a+1;t<b-5;t+=step) ts.push(t);
    }
    for(const t of footThin(ts, LOOK_PER_CAM)) out.push({cam, t, key:cam.id+":"+t});
  }
  if(out.length<=LOOK_MAX) return out;
  // keep every camera in: thin each camera's share evenly
  const per=Math.max(1, Math.floor(LOOK_MAX/FT.cams.length)), kept=[];
  for(const cam of FT.cams){ const mine=out.filter(m=>m.cam===cam); for(const t of footThin(mine.map(m=>m.t), per)) kept.push(mine.find(m=>m.t===t)); }
  return kept;
}
async function footLook(){
  const w=FT.win, want=FT.want.trim(); if(!w || !FT.cams || want.length<3) return;
  if(!hooks.desk || typeof hooks.desk.detect!=="function"){ FT.msg={err:true,text:"Look for it is not on this version of COS yet. Close COS and open it again."}; drawFoot(); return; }
  const moments=footMoments(), wanted=footWanted(want);
  footClearLook();
  if(!wanted.size){ FT.look={want, wanted, items:[], done:0, total:0, run:false, failed:0, err:"The picture finder recognizes people, vehicles, bags, bikes and animals. Put the customer, site, address or unit in the first field. It cannot identify a customer, read a full description or recognize boxes. The camera recordings are listed below."}; drawFoot(); return; }
  if(!moments.length){
    const failed=FT.cams.filter(c=>c.discoveryWarning || (FT.rows[c.id] && (FT.rows[c.id].err || (FT.rows[c.id].warnings||[]).length))).length;
    const recorded=FT.cams.some(c=>FT.rows[c.id] && FT.rows[c.id].segs && FT.rows[c.id].segs.length);
    FT.look={want, wanted, items:[], done:0, total:0, run:false, failed:0, err:failed
      ? "Recording search is incomplete: "+failed+" camera"+(failed===1?"":"s")+" could not be checked. See each camera below; this does not mean no footage exists."
      : recorded ? "Recordings were found, but no sample of at least 6 seconds fits this window. Pull a clip from the recordings below."
      : "The cameras that answered listed no recordings in this time window. Check the day and Central time. Watchful clips are a separate source."};
    drawFoot(); return;
  }
  const L = FT.look = {want, wanted, items:[], done:0, total:moments.length, run:true, err:"", stop:false, failed:0, failures:[], ready:false};
  drawFoot();
  try{ await hooks.desk.detectReady(); L.ready=true; }
  catch(e){ if(FT.look!==L || L.stop) return; L.run=false; L.err=(e && e.message) || "The finder could not start on this phone."; drawFoot(true); return; }
  if(FT.look!==L || L.stop) return;
  drawFoot(true);
  // a camera serves one playback at a time, and a recorder's channels share one box: one line of pulls per box
  const lines=new Map(); for(const m of moments){ const k=m.cam.id>=1000000 ? "rec" : String(m.cam.id); if(!lines.has(k)) lines.set(k,[]); lines.get(k).push(m); }
  // Keep inference sequential on phones even when separate cameras can deliver their samples in parallel.
  let detectorQueue=Promise.resolve();
  const detect=blob=>{ const next=detectorQueue.then(()=>hooks.desk.detect(blob)); detectorQueue=next.catch(()=>undefined); return next; };
  const runLine=async list=>{ for(const m of list){
    if(L.stop || FT.look!==L) return;
    let item=null, url=null, stage="Video transfer", reason="";
    try{
      const r=await hooks.desk.clip(m.cam.id, m.t, 5);
      if(!r || !r.ok || !r.data || !r.data.file) throw new Error((r && r.error) || "The camera returned no video file.");
      url=r.data.url;
      if(L.stop || FT.look!==L) return;
      stage="Picture decoding";
      const buf=await r.data.file.arrayBuffer();
      let blob=await mp4Still(buf, 960).catch(()=>null);
      if(!blob && url) blob=await wallFrameSlow(url).catch(()=>null);
      if(!blob) throw new Error("Video arrived, but this device could not read a picture from it. Pull the clip below to review it in a compatible player.");
      if(L.stop || FT.look!==L) return;
      stage="Picture finder";
      const dets=await detect(blob);
      if(!Array.isArray(dets)) throw new Error("The picture finder returned an unreadable answer.");
      if(L.stop || FT.look!==L) return;
      const shown=await footBoxes(blob, dets, wanted);
      item={key:m.key, cam:m.cam, t:m.t, img:URL.createObjectURL(shown), score:footScore(dets, wanted), note:footNote(dets, wanted)};
    }catch(e){ reason=(e && e.message) || "The check could not complete."; }
    finally{ if(url) try{ URL.revokeObjectURL(url); }catch(_){} }
    if(FT.look!==L){ if(item) URL.revokeObjectURL(item.img); return; }
    L.done++; if(!item){ L.failed++; if(L.failures.length<20 && !L.failures.some(f=>f.camera===m.cam.name && f.stage===stage && f.reason===reason)) L.failures.push({camera:m.cam.name,stage,reason}); } else L.items.push(item);
    drawFoot(true);
  } };
  const all=[...lines.values()];
  for(let i=0;i<all.length;i+=4) await Promise.all(all.slice(i,i+4).map(runLine));
  if(FT.look===L){ L.run=false; drawFoot(true); }
}
function footLookBox(busy){
  const L=FT.look, w=FT.win; if(!L || !w) return null;
  const scored=L.items.filter(i=>typeof i.score==="number").sort((a,b)=>b.score-a.score || a.t-b.t);
  const waiting=L.items.filter(i=>i.score===undefined).length;
  const card=it=>h("div",{class:"ft-look"+(it.score>=50?" hit":"")},
    h("img",{src:it.img,alt:it.note||"Still from "+it.cam.name,loading:"lazy"}),
    h("div",{class:"ft-look-txt"},
      h("b",null,h("span",{class:"ft-score"+(it.score>=50?" hit":it.score>=20?" maybe":""),text:it.score>=50?"Subject detected":it.score>=20?"Possible subject":"No subject detected"}),it.cam.name.replace(/^.*\/\s*/,"")+" · "+deskTime(it.t)),
      h("span",{text:it.note||""}),
      h("div",{class:"dk-links"},h("button",{class:"dk-go",type:"button",disabled:busy||L.run,onclick:()=>{ void footPull([{cam:it.cam, begin:Math.max(w.b,it.t-10), seconds:30}]); }},"Pull 30 s here"))));
  const hits=scored.filter(i=>i.score>=50), maybe=scored.filter(i=>i.score>=20 && i.score<50), rest=scored.filter(i=>i.score<20);
  const kids=[h("h4",null,h("span",{class:"n",text:"★"}),"Looking for “"+L.want+"”"),
    h("p",{class:"note",text:L.wanted && L.wanted.size ? "COS looks on this phone for "+[...new Set([...(L.wanted||[])].map(c=>(LOOK_NAMES[c]||c).toLowerCase()+"s"))].join(", ").replace(/persons/,"people").replace(/buss/,"buses")+" in sampled still pictures. It cannot verify actions, colors, customer names or the full description. Up to 24 samples per camera and 72 total; activity between samples can be missed. Free; pictures stay on this device." : "The description must include a supported visible subject."})];
  if(L.run) kids.push(h("div",{class:"dk-msg run"},h("span",{class:"ft-prog",text: !L.ready ? "Getting the finder ready on this phone (the first time takes a minute)…" : "Looked at "+L.done+" of "+L.total+" moments"+(waiting?" · checking "+waiting+"…":"")+". Keep this screen open."}),
    h("div",{class:"ft-meter"},h("i",{style:"width:"+Math.round(L.done/Math.max(1,L.total)*100)+"%"})),
    h("button",{class:"dk-go alt",type:"button",onclick:()=>{ L.stop=true; toast("Stopping after the moments already started."); }},"Stop")));
  else kids.push(h("p",{class:"note",text: L.err && !scored.length ? L.err
    : !scored.length && L.failed ? "No pictures could be checked. This search failed; it does not show that the event or footage is absent. See the reasons below."
    : hits.length ? hits.length+" sampled picture"+(hits.length===1?"":"s")+" contains a requested subject, out of "+scored.length+" checked. Review the pictures, then Pull 30 s to get the video. This does not confirm the described event."
    : "No requested subject detected in "+scored.length+" sampled pictures."+(L.stop?" The search was stopped.":"")+(maybe.length?" Possible subjects are below.":"")+" This does not rule out an event between samples. Review the camera clips below."}));
  if(L.err && scored.length) kids.push(h("p",{class:"dk-msg err",text:L.err}));
  if(L.failed && !L.run) kids.push(h("p",{class:"dk-msg err",text:"Incomplete search: "+L.failed+" of "+L.done+" sample"+(L.done===1?"":"s")+" could not be checked."}),
    h("ul",{class:"note"},(L.failures||[]).map(f=>h("li",{text:f.camera+" · "+f.stage+": "+f.reason}))));
  if(hits.length) kids.push(h("div",{class:"ft-looks"},hits.map(card)));
  if(maybe.length) kids.push(hits.length ? h("details",null,h("summary",{text:"Maybe ("+maybe.length+")"}),h("div",{class:"ft-looks"},maybe.map(card))) : h("div",{class:"ft-looks"},maybe.map(card)));
  if(rest.length) kids.push(h("details",null,h("summary",{text:"No subject detected in these samples ("+rest.length+")"}),h("div",{class:"ft-looks"},rest.map(card))));
  return h("div",{class:"dk-step ft-lookbox"},...kids);
}
function footGroups(){
  const by = new Map();
  for(const c of FT.reqs||[]){ const g = by.get(c.case) || {name:c.case, clips:[], units:new Set(), newest:""}; g.clips.push(c); if(c.unit) g.units.add(c.unit); if(String(c.at||"")>g.newest) g.newest=String(c.at||""); by.set(c.case, g); }
  for(const g of by.values()) g.clips.sort((a,b)=>a.begin-b.begin || String(a.camera).localeCompare(String(b.camera)));
  return [...by.values()].sort((a,b)=>b.newest.localeCompare(a.newest));
}
function footDate(d){ try{ return new Date(d+"T12:00:00").toLocaleDateString("en-US",{weekday:"short",month:"short",day:"numeric"}); }catch(_){ return d; } }
function footClipLine(c){ return c.camera.replace(/^.*\/\s*/,"")+" · "+deskDay(c.begin)+" · "+Math.round(c.seconds)+" s"; }
function footLinksText(g){
  const units=[...g.units].join(", ");
  return "Here is the video you asked for"+(units?" from "+units:"")+".\n\n"
    + g.clips.map(c=>c.camera+" · "+deskDay(c.begin)+" Central · "+Math.round(c.seconds)+" s\n"+c.url+"\n"+(c.drive?"Google Drive: the recipient must already have access; sharing permissions have not been changed.":"COS signed link: expires 7 days after it was generated.")).join("\n\n");
}
async function footSearch(){
  if(FT.busy) return;
  const v=footUnit();
  if(!v){
    const matches=FT.cust ? footCustUnits(FT.cust) : footUnits().filter(u=>footageUnitMatches(u,FT.unit));
    FT.msg={err:true,text:matches.length>1 ? "More than one unit matches. Choose the correct site and unit from the list above."
      : matches.length ? "Choose the matching unit from the list above before searching its footage."
      : "No exact unit or matching customer, site or address was found. Check the unit family and number, or try part of the customer or address, then choose a result."};
    drawFoot(); return;
  }
  if(v.mhOnly || v.u.s!=="v"){
    footReset();
    FT.msg={err:true,text:v.mhOnly ? v.name+" is in inventory, but COS has no linked camera record for it. Its recordings have not been searched."
      : v.name+" uses "+footageSource(v)+". Direct recording retrieval from that source is not connected to this COS footage tool. Its recordings have not been searched. Watchful activity, when available, is shown separately below."};
    drawFoot(); return;
  }
  const b = hooks.desk.toUnix(FT.day, FT.from);
  /* James, 13 Dec 2026 (screenshot, Helios 012 at 7:41 AM): the window ran to 11:59 PM, so the rest of the day showed as
     not recorded. It now stops at the present. */
  const e = Math.min(hooks.desk.toUnix(FT.day, FT.to) + 59, Math.floor(Date.now()/1000));
  if(!isFinite(b) || !isFinite(e) || e<=b){ FT.msg={err:true,text:"Pick the day, and a From time before the To time."}; drawFoot(); return; }
  if(e-b > 24*3600){ FT.msg={err:true,text:"Pick a window of 24 hours or less."}; drawFoot(); return; }
  if(!FT.name.trim()) FT.name = (footCust(v) ? footCust(v)+" · "+v.name : v.name)+" "+FT.day;
  footReset(); const revision=FT.revision, requested={b,e,unit:v.name,k:v.k,day:FT.day};
  const current=()=>revision===FT.revision;
  FT.busy="Asking "+v.name+"'s cameras what they recorded…"; FT.msg=null; FT.rows={}; FT.cams=null; drawFoot();
  try{
    const c = await hooks.desk.cameras(v.k);
    if(!current()) return;
    if(!c.ok){ FT.msg={err:true,text:c.error}; return; }
    if(!c.data.length){ FT.msg={err:true,text:"No supported camera records were returned for "+v.name+". Its recordings have not been searched. Check the unit's camera mapping."}; return; }
    FT.cams = c.data; FT.win = requested;
    // one camera at a time: a camera serves one playback session, and a recorder's channels share one box
    for(const cam of c.data){
      if(!current()) return;
      FT.busy = "Asking "+cam.name+"…"; drawFoot();
      try{
        const r = await hooks.desk.search(cam.id, b, e);
        if(!current()) return;
        FT.rows[cam.id] = r.ok ? {segs:r.data,warnings:r.warnings||[]} : {err:r.error};
      }catch(e){ if(!current()) return; FT.rows[cam.id]={err:(e&&e.message)||"The recording search could not complete. Try this camera again."}; }
    }
    const failed=FT.cams.filter(c=>FT.rows[c.id] && FT.rows[c.id].err).length;
    if(failed) FT.msg={err:true,text:"Recording search incomplete: "+(FT.cams.length-failed)+" of "+FT.cams.length+" cameras answered. See the failed cameras below; missing answers do not mean no recording exists."};
  }catch(e){ if(current()) FT.msg={err:true,text:(e&&e.message)||"The camera list could not be checked. Try again."}; }
  finally{ if(current()){ FT.busy=""; drawFoot(); } }
  if(current() && FT.cams && FT.want.trim().length>=3) void footLook();
}
async function footPull(items){
  if(FT.busy || !items.length) return;
  if(FT.look && FT.look.run){ toast("Wait for the look to finish, or Stop it first."); return; }
  const revision=FT.revision, unit=FT.win && FT.win.unit, current=()=>revision===FT.revision;
  const name = FT.name.trim() || (FT.win && FT.win.unit+" "+FT.win.day) || "Footage request";
  /* Straight to Drive (15 Dec 2026): for police or customer evidence one pull saves it, instead of a pull to the phone and
     a second pull from the camera for Keep in Drive. */
  const toDrive = FT.dest==="drive" && !!hooks.desk && typeof hooks.desk.keep==="function";
  const batch = ++FT.batch, want = items.reduce((n,x)=>n+x.seconds,0);
  FT.name = name; FT.stop=false; FT.msg=null; let ok=0, bad=0, lastErr="", done=0, skipped=0, n=0;
  let stretch=false;
  const one = async (cam, t, ask) => {
    n++;
    FT.busy = "Pulling "+cam.name.replace(/^.*\/\s*/,"")+" · "+deskTime(t)+(items.length===1 && want<=FT_PART_S ? "" : " · "+footLenLabel(done)+" of "+footLenLabel(want)+" done")+(toDrive?" · to Drive":"")+". Keep this screen open.";
    FT.prog = FT.busy; drawFoot();
    const ask1 = () => (toDrive ? hooks.desk.keep : hooks.desk.clip)(cam.id, t, ask, name);
    let r;
    try{ r = await ask1(); }catch(e){ r = {ok:false, error:(e&&e.message)||"The video transfer could not complete."}; }
    // one more try on a failed transfer, unless the person stopped or moved on
    if(!r.ok && !FT.stop && current()){ try{ r = await ask1(); }catch(e){ r = {ok:false, error:(e&&e.message)||"The video transfer could not complete."}; } }
    // Retain the original unit/request even if the user changes the form during this transfer.
    if(r.ok){ ok++; FT.mine.push(Object.assign({}, r.data, {case:name, unit, batch, stretch, requestedSeconds:r.data.requestedSeconds||ask}, toDrive ? {drive:true} : {})); return Number(r.data.seconds)||ask; }
    bad++; lastErr=r.error; return 0;
  };
  try{
    for(const it of items){
      if(FT.stop || !current()) break;
      stretch = it.seconds>FT_PART_S;
      if(!stretch){ await one(it.cam, it.begin, it.seconds); done+=it.seconds; continue; }
      const end=it.begin+it.seconds; let t=it.begin, guard=Math.ceil(it.seconds/FT_PART_S)*3+4;
      while(guard-- > 0){
        if(FT.stop || !current()) break;
        const nt=footRecordedFrom(it.cam, t, end); if(nt>t){ skipped+=nt-t; done+=nt-t; t=nt; }
        if(end-t < 5) break;
        const ask=Math.min(FT_PART_S, end-t), got=await one(it.cam, t, ask);
        // a short part: the next one starts where its video stopped, so the stretch has no hole
        const step = got>=5 && got<ask-2 ? Math.floor(got) : ask;
        done+=step; t+=step;
      }
    }
  }finally{
    if(current()){
      FT.busy=""; FT.prog="";
      const where = toDrive ? " in Drive under “"+name+"”." : " on this phone below. Save / Send, or Keep in Drive.";
      const gap = skipped>=5 ? " "+footLenLabel(skipped)+" had no recording on the camera and was skipped." : "";
      FT.msg = bad ? {err:true, text:ok+" pulled, "+bad+" could not be pulled. "+lastErr+gap}
        : FT.stop && ok<n ? {text:"Stopped. "+ok+(ok===1?" clip is":" clips are")+where+gap}
        : {text:ok+(ok===1?" clip is":" clips are")+where+gap};
    }
    FT.mine.sort((x,y)=>(y.batch||0)-(x.batch||0) || x.begin-y.begin);
    drawFoot(true);
    if(toDrive && ok) void loadFoot();
    const m=$("footBody") && $("footBody").querySelector(".ft-mine"); if(current() && ok && m && m.scrollIntoView) m.scrollIntoView({block:"start",behavior:"smooth"});
  }
}
/* A clip that came back shorter than asked (14 Dec: 7.8 s of 55, 17.8 s of 55): pull the part that is missing, from where
   its video stopped, for the same camera while that search is still on screen. */
function footMissingButton(c, busy){
  const req=Number(c.requestedSeconds), got=Math.floor(Number(c.seconds)||0), cam=FT.cams && FT.cams.find(x=>x.id===c.cameraId), w=FT.win;
  if(c.stretch || c.drive || !cam || !w || !(req>0) || got<1 || got>=req-2 || c.missingAsked) return null;
  const begin=c.begin+got, seconds=Math.min(req-got, w.e-begin);
  if(seconds<5) return null;
  return h("button",{class:"dk-go alt",type:"button",disabled:busy,onclick:()=>{ c.missingAsked=true; void footPull([{cam, begin, seconds}]); }},"Pull the missing "+footLenLabel(seconds));
}
/* Keep all in Drive (15 Dec 2026): every clip on this phone that is not in Drive yet, one after another. */
async function footKeepAll(){
  if(FT.busy || !hooks.desk || typeof hooks.desk.keep!=="function") return;
  const list=FT.mine.filter(c=>!c.drive && !c.keptUrl && c.cameraId);
  if(!list.length) return;
  FT.stop=false; let ok=0, bad=0, lastErr="";
  try{
    for(let i=0;i<list.length;i++){
      if(FT.stop) break;
      const c=list[i], secs=Number.isFinite(c.requestedSeconds) && c.requestedSeconds>=5 && c.requestedSeconds<=FT_PART_S ? Math.floor(c.requestedSeconds) : Math.min(FT_PART_S,Math.max(5,Math.round(c.seconds||30)));
      FT.busy=FT.prog="Saving to Drive "+(i+1)+" of "+list.length+" · "+String(c.camera).replace(/^.*\/\s*/,"")+" · "+deskTime(c.begin)+". Keep this screen open."; drawFoot();
      try{
        const r=await hooks.desk.keep(c.cameraId, c.begin, secs, c.case||FT.name||undefined);
        if(r.ok){ ok++; c.keptUrl=r.data.url; } else { bad++; lastErr=r.error; }
      }catch(e){ bad++; lastErr=(e&&e.message)||"Drive could not be reached."; }
    }
  }finally{
    FT.busy=""; FT.prog="";
    FT.msg = bad ? {err:true,text:ok+" kept in Drive, "+bad+" could not be kept. "+lastErr} : {text:ok+(ok===1?" clip is":" clips are")+" in Drive."};
    drawFoot(true); if(ok) void loadFoot();
  }
}
/* Try one camera's recording list again (15 Dec 2026: a recorder channel that timed out was a dead end). */
async function footRetryCam(cam){
  const w=FT.win; if(FT.busy || !w) return;
  const revision=FT.revision, current=()=>revision===FT.revision;
  FT.busy="Asking "+cam.name+" again…"; delete FT.rows[cam.id]; drawFoot();
  try{
    const r=await hooks.desk.search(cam.id, w.b, w.e);
    if(!current()) return;
    FT.rows[cam.id] = r.ok ? {segs:r.data,warnings:r.warnings||[]} : {err:r.error};
  }catch(e){ if(current()) FT.rows[cam.id]={err:(e&&e.message)||"The recording search could not complete. Try this camera again."}; }
  finally{
    if(current()){
      FT.busy="";
      const failed=FT.cams ? FT.cams.filter(c=>FT.rows[c.id] && FT.rows[c.id].err).length : 0;
      FT.msg = failed ? {err:true,text:"Recording search incomplete: "+(FT.cams.length-failed)+" of "+FT.cams.length+" cameras answered. See the failed cameras below; missing answers do not mean no recording exists."} : null;
      drawFoot();
    }
  }
}
function footMotion(cam){
  const r=FT.rows[cam.id]; if(!r || !r.segs) return [];
  return r.segs.filter(x=>x.motion).slice(0, FT_MOTION_MAX).map(x=>({cam, begin:Math.max(FT.win.b, x.begin-5), seconds:Math.min(55, Math.max(15, x.end-x.begin+10))}));
}
/* Watchful alarms at the picked site (James, 13 Dec 2026, a text from the field: "Blazer Clay Road has somebody on property
   taking pictures and Mario trying to figure out if we dispatched on them" -> "I need to be able to get it"). Read only in
   Watchful; each incident says what was done. Its occurrence/observation is not an individual event or verified camera. */
const ALARM_DONE = {police:"Police called", guard:"Guard requested", talkdown:"Talk-down", keyholder:"Keyholder reached"};
function footAlarmAsk(){
  const v=footUnit(), cust=(v && footCust(v)) || FT.cust || "";
  if(!cust && !v) return null;
  const site=(v && v.site) || cust, also=[]; if(cust && cust!==site) also.push(cust); if(v && v.mh && v.mh.rec && v.mh.rec.site) also.push(v.mh.rec.site);
  const begin=hooks.desk.toUnix(FT.day,FT.from), end=Math.min(hooks.desk.toUnix(FT.day,FT.to)+59,Math.floor(Date.now()/1000));
  const range=isFinite(begin) && isFinite(end) && end>begin && end-begin<=24*3600 ? {begin,end} : null;
  return {site, also, range, key:[v&&v.id,site,cust,FT.day,FT.from,FT.to].join("|")};
}
async function footAlarms(hours, siteId){
  const ask=footAlarmAsk(); if(FT.timeDirty || !ask || !hooks.desk.alarms) return;
  const hrs=hours!==undefined ? hours : (FT.alarms && FT.alarms.key===ask.key ? FT.alarms.hours : 0);
  if(!hrs && !ask.range){ FT.alarms={key:ask.key,hours:0,run:false,data:null,err:"Choose a valid day and time window to read matching Watchful records."}; drawFoot(true); return; }
  /* A unit with no customer or site on record (a shop unit like Helios 012) has nothing to look up in Watchful; say so
     instead of sending an empty ask that came back "Pick a customer or unit first." though a unit was picked. */
  if(!String(ask.site||"").trim() && !ask.also.length){ const v=footUnit(); FT.alarms={key:ask.key,hours:hrs,run:false,data:null,err:(v&&v.name?v.name:"This unit")+" has no customer or site on record, so COS can't find its Watchful site. Search by the customer's name to see its alarms."}; drawFoot(true); return; }
  const A=FT.alarms={ key:ask.key, hours:hrs, run:true, data:null, err:"" };
  drawFoot(true);
  try{
    const r=await hooks.desk.alarms(ask.site, ask.also, hrs||24, siteId, hrs ? undefined : ask.range);
    if(FT.alarms!==A) return;
    FT.alarms = r.ok ? { key:ask.key, hours:hrs, run:false, data:r.data, err:"" } : { key:ask.key, hours:hrs, run:false, data:null, err:r.error };
  }catch(e){ if(FT.alarms!==A) return; FT.alarms={key:ask.key,hours:hrs,run:false,data:null,err:(e&&e.message)||"Watchful could not be checked. Dispatch status is unknown."}; }
  drawFoot(true);
}
function alarmClock(iso){ const t=Math.floor(Date.parse(iso)/1000); if(!isFinite(t)) return ""; const c=hooks.desk.toCentral(t), n=hooks.desk.toCentral(Math.floor(Date.now()/1000));
  return (c.date===n.date ? "" : footDate(c.date)+" ")+deskTime(t); }
function footAlarmBox(busy){
  const ask=footAlarmAsk(); if(FT.timeDirty || !ask || !hooks.desk.alarms) return null;
  if(!FT.alarms || FT.alarms.key!==ask.key){ const revision=FT.revision; setTimeout(()=>{
    const current=footAlarmAsk();
    if(!FT.timeDirty && revision===FT.revision && current && current.key===ask.key && (!FT.alarms || FT.alarms.key!==ask.key)) void footAlarms();
  },0); }
  const A=(FT.alarms && FT.alarms.key===ask.key) ? FT.alarms : {run:true, hours:0, data:null, err:""};
  const kids=[h("h4",null,boldIcon("alert"),"Alarms here · did we dispatch?")];
  kids.push(h("p",{class:"note",text:"Watchful incident records are a separate source from camera recordings. This section reads incident notes and recorded actions; it does not retrieve Watchful video clips. Records opened after the start are filtered by occurrence time, so an earlier-opened or reopened incident may need a separate Watchful review."}));
  const d=A.data;
  if(A.err) kids.push(h("p",{class:"dk-msg err",text:A.err}));
  if(d && !d.site){
    kids.push(h("p",{class:"note",text: d.maybe.length ? "Which Watchful site is it?" : "No Watchful site matches "+ask.site+". Watchful may name it differently."}));
    if(d.maybe.length) kids.push(h("div",{class:"ft-quicks"},d.maybe.map(m=>h("button",{type:"button",class:"ft-quick",onclick:()=>{ void footAlarms(A.hours, m.id); }},m.name))));
  }
  if(d && d.site){
    const al=d.alarms, sent=al.filter(x=>x.done.length), police=al.filter(x=>x.done.includes("police"));
    const policeTimes=police.flatMap(x=>(x.actions||[]).filter(a=>a.kind==="police" && a.at).map(a=>a.at)).sort((a,b)=>Date.parse(b)-Date.parse(a));
    const span=d.range ? deskDay(d.range.begin)+" to "+deskDay(d.range.end)+" Central" : d.hours>=48 ? "the last "+Math.round(d.hours/24)+" days" : "the last "+d.hours+" hours";
    const head = police.length ? h("div",{class:"ft-al-head bad"},h("b",{text:"Police call recorded in "+police.length+(police.length===1?" incident":" incidents")}),h("span",{text:(policeTimes.length?"Latest recorded call at "+alarmClock(policeTimes[0]):"Police-call time not supplied")+" · "+d.site.name}))
      : sent.length ? h("div",{class:"ft-al-head warn"},h("b",{text:"Recorded actions: "+[...new Set(sent.flatMap(x=>x.done.map(k=>ALARM_DONE[k]||k)))].join(", ")}),h("span",{text:d.site.name}))
      : h("div",{class:"ft-al-head"+(d.complete?"":" warn")},h("b",{text:d.complete?"No dispatch action recorded in returned incidents":"Dispatch status not established — incomplete Watchful results"}),h("span",{text:al.length+" returned alarm"+(al.length===1?"":"s")+" · "+d.site.name}));
    kids.push(head);
    kids.push(h("p",{class:"note",text:"Watchful window: "+span}));
    kids.push(h("p",{class:"note",text:"Individual event times and cameras are not included here. Review each event in Watchful before choosing camera footage. Watchful time and the camera’s on-screen clock can differ."}));
    if(!d.complete) kids.push(h("p",{class:"dk-msg err",text:"Incomplete Watchful search. "+(d.note||"Some incidents may be missing.")+" Do not use this result to conclude no dispatch occurred."}));
    const row=x=>{
      const t=Math.floor(Date.parse(x.at)/1000), unit=footUnit();
      const badges=x.done.length ? x.done.map(k=>h("i",{class:"ft-al-b "+k,text:ALARM_DONE[k]||k})) : [h("i",{class:"ft-al-b none",text:x.open?"Open":"No dispatch action recorded"})];
      const pull=isFinite(t) && unit ? h("button",{type:"button",class:"dk-go alt",disabled:busy,onclick:()=>{
        const a=hooks.desk.toCentral(t-300), b=hooks.desk.toCentral(t+600);
        footReset();
        FT.day=a.date; FT.from=a.time.slice(0,5); FT.to=(b.date===a.date?b.time:"23:59").slice(0,5);
        if(!FT.name) FT.name=(x.ref?x.ref+" ":"")+(ask.site||"").slice(0,60);
        void footSearch(); }},"Search "+unit.name+" near incident time") : null;
      return h("li",{class:"ft-al"+(x.done.length?" sent":"")},
        h("div",{class:"ft-al-top"},h("b",{text:"Incident occurrence · "+alarmClock(x.at)}),h("span",{text:[x.ref,x.status].filter(Boolean).join(" · ")}),...badges),
        x.seen ? h("p",{text:"Latest incident observation: "+x.seen}) : null,
        h("small",{text:[x.outcome, ...(x.actions||[]).map(a=>(ALARM_DONE[a.kind]||a.kind)+" · "+(a.at?alarmClock(a.at):"time unavailable")), x.handled||x.by?"by "+(x.handled||x.by):""].filter(Boolean).join(" · ")}),
        h("div",{class:"dk-links"},x.reviewUrl ? h("a",{class:"dk-go",href:x.reviewUrl,target:"_blank",rel:"noopener noreferrer"},"Review events in Watchful") : null, pull));
    };
    const top=al.filter(x=>x.done.length || !/no threat|false alarm/i.test(x.status)), rest=al.filter(x=>!top.includes(x));
    if(top.length) kids.push(h("ul",{class:"ft-als"},top.slice(0,40).map(row)));
    if(rest.length) kids.push(h("details",null,h("summary",{text:"False alarms and no threat ("+rest.length+")"}),h("ul",{class:"ft-als"},rest.slice(0,120).map(row))));
    if(!al.length) kids.push(h("p",{class:"note",text:d.complete ? "No matching incidents were returned for this window. This does not establish whether Watchful holds a video clip." : "No matching incidents were returned in the pages checked so far. The search is incomplete."}));
  }
  kids.push(h("div",{class:"ft-quicks"},
    A.run ? h("span",{class:"ft-prog",text:"Reading Watchful…"}) : null,
    [0,24,72].map(n=>h("button",{type:"button",class:"ft-quick"+(A.hours===n?" on":""),disabled:A.run,onclick:()=>{ void footAlarms(n, d && d.site ? d.site.id : undefined); }},n===0?"Selected date / time":n===24?"Last 24 h":"Last 3 days")),
    h("button",{type:"button",class:"ft-quick",disabled:A.run,onclick:()=>{ void footAlarms(A.hours, d && d.site ? d.site.id : undefined); }},"Check again")));
  return h("div",{class:"dk-step ft-alarms"},...kids);
}

/* 15 Dec 2026 (James: "make it easier for my team and myself"). The panel is drawn again on every change, which dropped the
   cursor to the top of the page or back to the search box. Each redraw now puts the cursor back on the same control, a
   finished step moves it to the next one, and a control that is busy hands the cursor to the progress line. */
function footFocusKey(el){ if(!el || !el.getAttribute) return ""; return el.getAttribute("data-fk") || (el.tagName+":"+(el.getAttribute("aria-label") || (el.textContent||"").trim().slice(0,60))); }
function footByKey(box,key){ if(!key) return null; return [...box.querySelectorAll("button,input,select,[tabindex]")].find(el=>footFocusKey(el)===key) || null; }
function footFocus(box,key,scroll){ const t=footByKey(box,key); if(!t || t.disabled) return false; try{ t.focus({preventScroll:!scroll}); }catch(_){ t.focus(); } return true; }
function drawFoot(preserveForm=false){
  const box=$("footBody"); if(!box) return;
  if(!FT.initialized){ const now=Math.floor(Date.now()/1000); FT.day=hooks.desk.toCentral(now).date; FT.from="00:00"; FT.to="23:59"; FT.initialized=true; }
  const active=root.activeElement, oldForm=(preserveForm || FT.timeDirty) && active && active.matches('input[type="date"],input[type="time"]') ? box.querySelector(".ft-form") : null;
  const inBox=active && box.contains(active), held=inBox && active.getAttribute("data-fk")==="busy";
  // a key waiting from a busy step is used only while the cursor is lost (on the page itself) or held on the progress line,
  // never to pull the cursor back from somewhere the person moved it
  const docA=box.ownerDocument.activeElement, lost=!active && (!docA || docA===box.ownerDocument.body || docA===root.host);
  const wantKey=(inBox && !held ? footFocusKey(active) : "") || ((held || lost) ? FT.focusNext : "") || (held ? "busy" : ""), moveTo=(held || lost) && !!FT.focusNext && wantKey===FT.focusNext;
  if(!(inBox || held || lost)) FT.focusNext="";
  const busy=!!FT.busy, kids=[];
  /* 13 Dec 2026 (James: "better looking instead of all black ... more efficient ... use the person's phone"). Three plain
     steps across the top, quick time picks, clips land on the phone, Drive only when kept. */
  const hi=boldIcon("desk"); hi.style.setProperty("--tone","#f2c14e");
  const hero=h("div",{class:"ft-hero"},h("div",{class:"ft-hero-top"},hi,h("div",null,h("b",{text:"Footage requests"}),h("span",{text:"Find it, pull it to your phone, send it. COS keeps nothing; Drive only when you choose."}))),
    h("ol",{class:"ft-steps"},h("li",null,h("i",{text:"1"}),"Unit and time"),h("li",null,h("i",{text:"2"}),"Pull the moments"),h("li",null,h("i",{text:"3"}),"Save, send or keep")));
  kids.push(hero);
  const quick=(label,fn)=>h("button",{type:"button",class:"ft-quick",disabled:busy,onclick:()=>{ footReset(); fn(); FT.focusNext="find"; drawFoot(); footFocus(box,"find",true); FT.focusNext=""; }},label);
  const nowC=()=>hooks.desk.toCentral(Math.floor(Date.now()/1000));
  const inp=(type,value,set,extra)=>h("input",Object.assign({type,value,disabled:busy,onchange:ev=>{ set(ev.target.value); }},extra||{}));
  const timeInp=(type,field,label)=>inp(type,FT[field],value=>footTimeChanged(field,value),{"aria-label":label,oninput:ev=>footTimeChanged(field,ev.target.value)});
  /* Unit or customer (James, 13 Dec 2026): type part of a unit or a customer's name; tap the match. */
  const sug=h("div",{class:"ft-sug",role:"listbox"});
  const pickUnit=v=>{ footReset(); FT.unit=v.name; FT.unitId=v.id; FT.cust=footCust(v); FT.focusNext="BUTTON:Last hour"; drawFoot(); footFocus(box,"BUTTON:Last hour",true); FT.focusNext=""; };
  const fillSug=q=>{ const m=footSuggest(q); sug.replaceChildren(...m.map(x=>x.cust
      ? h("button",{type:"button",class:"ft-sugi cust",onclick:()=>{ footReset(); FT.cust=x.cust; FT.unit=x.units.length===1?x.units[0].name:""; FT.unitId=x.units.length===1?x.units[0].id:""; const k=x.units.length===1?"BUTTON:Last hour":"BUTTON:"+(x.units[0]?x.units[0].name:"Last hour"); FT.focusNext=k; drawFoot(); footFocus(box,k,true); FT.focusNext=""; }},h("b",{text:x.cust}),h("span",{text:x.units.length+(x.units.length===1?" unit":" units")+" · customer"}))
      : h("button",{type:"button",class:"ft-sugi",onclick:()=>pickUnit(x.v)},h("b",{text:x.v.name}),h("span",{text:[footCust(x.v)||"No customer on record",x.v.site!==footCust(x.v)?x.v.site:"",footageAddress(x.v),footageSource(x.v)].filter(Boolean).join(" · ")}))));
    if(!m.length && q.trim().length>=2) sug.append(h("p",{class:"note",text:"No matching unit in the loaded inventory. Try part of the customer, site, address or unit name."}));
  };
  const unitBox=inp("search",FT.unit,x=>{ if(FT.unit!==x){ footReset(); FT.unitId=""; FT.cust=""; FT.unit=x; } },{placeholder:"Customer, site, address or unit…",autocomplete:"off","aria-label":"Unit",enterkeyhint:"search",onkeydown:ev=>{ if(ev.key==="Enter" && footUnit()){ ev.preventDefault(); footFind(); } }});
  unitBox.addEventListener("input",ev=>{ footReset(); FT.unit=ev.target.value; FT.unitId=""; FT.cust=""; box.querySelectorAll(".ft-result,.ft-alarms,.ft-lookbox,.ft-search-msg,.ft-sel,.ft-custunits,.dk-msg.run").forEach(el=>el.remove()); const find=box.querySelector(".ft-find"); if(find) find.disabled=false; fillSug(ev.target.value); });
  const custUnits = FT.cust ? footCustUnits(FT.cust) : [];
  const custRow = custUnits.length>1 ? h("div",{class:"ft-custunits"},h("small",{text:FT.cust+": pick the unit"}),
    h("div",{class:"ft-quicks"},custUnits.map(v=>h("button",{type:"button",class:"ft-quick"+(squash(v.name)===squash(FT.unit)?" on":""),disabled:busy,onclick:()=>pickUnit(v)},v.name)))) : null;
  const sel=footUnit();
  if(!sel && !FT.cust && FT.unit) fillSug(FT.unit);
  kids.push(h("div",{class:"dk-step ft-form"},h("h4",null,h("span",{class:"n",text:"1"}),"What did they ask for?"),
    h("div",{class:"dk-row"},h("label",null,"Customer, site, address or unit",unitBox)),
    sug,
    sel ? h("p",{class:"note ft-sel",text:[sel.name,footCust(sel),sel.site!==footCust(sel)?sel.site:"",footageAddress(sel),footageSource(sel)].filter(Boolean).join(" · ")}) : null,
    custRow,
    h("div",{class:"ft-quicks"},
      quick("Last hour",()=>{ const n=nowC(), a=hooks.desk.toCentral(Math.floor(Date.now()/1000)-3600); FT.day=n.date; FT.from=a.date===n.date?a.time.slice(0,5):"00:00"; FT.to=n.time.slice(0,5); }),
      quick("Today",()=>{ const n=nowC(); FT.day=n.date; FT.from="00:00"; FT.to=n.time.slice(0,5); }),
      quick("Yesterday",()=>{ FT.day=hooks.desk.toCentral(Math.floor(Date.now()/1000)-86400).date; FT.from="00:00"; FT.to="23:59"; }),
      quick("Last night",()=>{ FT.day=hooks.desk.toCentral(Math.floor(Date.now()/1000)-86400).date; FT.from="18:00"; FT.to="23:59"; })),
    h("div",{class:"dk-row"},h("label",null,"Day (Central)",timeInp("date","day","Day")),h("label",null,"From",timeInp("time","from","From")),h("label",null,"To",timeInp("time","to","To"))),
    h("div",{class:"dk-row"},h("label",null,"Visible subject to look for (optional)",inp("text",FT.want,x=>{ FT.want=x; footClearLook(); setTimeout(()=>drawFoot(),0); },{placeholder:"Person, car, truck, bicycle, bag or animal…",maxlength:"200","aria-label":"Looking for",enterkeyhint:"search",onkeydown:ev=>{ if(ev.key==="Enter"){ ev.preventDefault(); FT.want=ev.target.value; footClearLook(); footFind(); } }}))),
    h("div",{class:"dk-row"},h("label",null,"Request name",inp("text",FT.name,x=>{ FT.name=x; },{placeholder:"Customer, site or ticket #",maxlength:"80","aria-label":"Request name",enterkeyhint:"search",onkeydown:ev=>{ if(ev.key==="Enter"){ ev.preventDefault(); FT.name=ev.target.value; footFind(); } }}))),
    h("button",{class:"dk-go ft-find","data-fk":"find",type:"button",disabled:busy||!!(FT.look&&FT.look.run),onclick:()=>footFind()},FT.want.trim().length>=3 ? "Find it on every camera" : "Find footage on every camera"),
    FT.want.trim().length>=3 ? h("p",{class:"note",text:"The free picture finder samples up to 24 moments per camera (72 total) from the recordings that can be read. It recognizes common subjects, not customer names, colors or actions. A missed subject is not proof that an event did not happen."}) : null));
  const alarmBox=footAlarmBox(busy); if(alarmBox) kids.push(alarmBox);
  if(FT.busy) kids.push(h("p",{class:"dk-msg run",role:"status","data-fk":"busy",tabindex:"-1"},h("span",{class:"ft-prog",text:FT.busy}),FT.prog?h("button",{class:"dk-go alt",type:"button",style:"margin-left:10px",onclick:()=>{ FT.stop=true; toast("Stopping after this clip."); }},"Stop"):null));
  if(FT.msg) kids.push(h("p",{class:"dk-msg ft-search-msg"+(FT.msg.err?" err":""),role:FT.msg.err?"alert":"status","data-fk":"msg",tabindex:"-1",text:FT.msg.text}));
  const lookBox=footLookBox(busy); if(lookBox) kids.push(lookBox);
  if(FT.cams && FT.win){
    const w=FT.win, span=w.e-w.b, pct=t=>((Math.max(w.b,Math.min(w.e,t))-w.b)/span*100);
    const lens=FT_LENS.filter(n=>n<=Math.max(30,span));
    if(span<=FT_WHOLE_MAX_S && !lens.includes(span)) lens.push(span);
    lens.sort((x,y)=>x-y);
    const lenName=n=>(n===span && !FT_LENS.includes(n) ? "Whole window · " : "")+footLenLabel(n)+(n>FT_PART_S?" ("+Math.ceil(n/FT_PART_S)+" parts)":"");
    const rows=FT.cams.map(cam=>{
      const r=FT.rows[cam.id];
      if(!r) return h("div",{class:"ft-cam"},h("b",{text:cam.name}),h("span",{text:"Waiting…"}));
      if(r.err) return h("div",{class:"ft-cam"},h("b",{text:cam.name}),h("span",{class:"dk-msg err",text:"Recording search failed: "+r.err}),
        h("button",{class:"dk-go alt ft-retry",type:"button",disabled:busy,onclick:()=>{ void footRetryCam(cam); }},"Try this camera again"));
      const segs=r.segs, rec=segs.reduce((n,x)=>n+Math.max(0,Math.min(w.e,x.end)-Math.max(w.b,x.begin)),0), mot=segs.filter(x=>x.motion).length;
      /* Pull at a time (James, 13 Dec 2026: Helios 012 had 460 min recorded, 0 motion events and a window over 15 min, so
         nothing could be pulled). Tap the bar to pick the time, nudge it, or type it; then one Pull for the length chosen. */
      const atStr = FT.pick[cam.id] || hooks.desk.toCentral(Math.max(w.b, w.e - 120)).time;
      const atT = hooks.desk.toUnix(w.day, atStr);
      const bar=h("div",{class:"dk-bar",role:"slider","aria-label":"Recording timeline "+cam.name,"aria-valuemin":String(w.b),"aria-valuemax":String(w.e),"aria-valuenow":String(isFinite(atT)?atT:w.b),"aria-valuetext":deskTime(isFinite(atT)?atT:w.b)},
        segs.map(x=>h("i",{class:x.motion?"m":null,style:"left:"+pct(x.begin).toFixed(2)+"%;width:"+Math.max(x.motion?1:.4,pct(x.end)-pct(x.begin)).toFixed(2)+"%"})),
        isFinite(atT) ? h("b",{class:"ft-at",style:"left:"+pct(atT).toFixed(2)+"%"}) : null);
      // a native time field sends changes between its segments: move the marker in place, never redraw under the cursor
      const moveMark=v=>{ const t=hooks.desk.toUnix(w.day, v), m=bar.querySelector(".ft-at"); if(m && isFinite(t)) m.style.left=pct(t).toFixed(2)+"%"; };
      const setAt=t=>{ FT.pick[cam.id]=hooks.desk.toCentral(Math.min(w.e-5,Math.max(w.b,Math.round(t)))).time; drawFoot(); };
      if(!busy) bar.addEventListener("click", ev=>{ const rc=bar.getBoundingClientRect(); setAt(w.b + (ev.clientX-rc.left)/Math.max(1,rc.width)*span); });
      if(!busy){ bar.tabIndex=0; bar.addEventListener("keydown", ev=>{ const d={ArrowLeft:-10,ArrowRight:10,PageDown:-60,PageUp:60}[ev.key]; if(!d) return; ev.preventDefault(); const t=hooks.desk.toUnix(w.day, FT.pick[cam.id] || atStr); if(isFinite(t)){ setAt(t+d); const nb=$("footBody") && [...$("footBody").querySelectorAll(".ft-cam .dk-bar")].find(x=>x.getAttribute("aria-label")===bar.getAttribute("aria-label")); if(nb) nb.focus(); } }); }
      const nudge=d=>h("button",{type:"button",disabled:busy,"aria-label":(d<0?"Back ":"Forward ")+footLenLabel(Math.abs(d))+" "+cam.name,onclick:()=>{ const t=hooks.desk.toUnix(w.day, FT.pick[cam.id] || atStr); if(isFinite(t)) setAt(t+d); }},(d<0?"−":"+")+footLenLabel(Math.abs(d)));
      const len=Math.min(FT.len, w.e-(isFinite(atT)?atT:w.b));
      const pullAt=()=>{ const t=hooks.desk.toUnix(w.day, FT.pick[cam.id] || atStr); if(!isFinite(t) || t<w.b || t>=w.e){ toast("Pick a time inside the searched window."); return; } void footPull([{cam, begin:t, seconds:Math.min(FT.len,w.e-t)}]); };
      const atRow=rec ? [
        h("div",{class:"ft-nudge"},nudge(-60),nudge(-10),nudge(10),nudge(60)),
        h("div",{class:"dk-row ft-pullrow"},
          h("label",null,"Start at",h("input",{type:"time",step:"1",value:atStr,disabled:busy,"aria-label":"Start at "+cam.name,onchange:ev=>{ FT.pick[cam.id]=ev.target.value; moveMark(ev.target.value); }})),
          h("label",null,"Length",h("select",{disabled:busy,"aria-label":"Length "+cam.name,onchange:ev=>{ FT.len=Number(ev.target.value)||30; drawFoot(); }},lens.map(n=>h("option",{value:String(n),selected:FT.len===n},lenName(n))))),
          h("button",{class:"dk-go",type:"button",disabled:busy,onclick:pullAt},FT.len<=FT_PART_S ? "Pull this clip" : "Pull "+footLenLabel(len)+" of video"))] : null;
      const btns=mot ? h("div",{class:"dk-links"},h("button",{class:"dk-go alt",type:"button",disabled:busy,onclick:()=>{ void footPull(footMotion(cam)); }},"Pull motion clips ("+Math.min(mot,FT_MOTION_MAX)+")")) : null;
      const evs = segs.filter(x=>x.motion).slice(0,40);
      return h("div",{class:"ft-cam"},h("b",{text:cam.name}),
        cam.discoveryWarning ? h("p",{class:"dk-msg err",text:cam.discoveryWarning}) : null,
        (r.warnings||[]).map(text=>h("p",{class:"dk-msg err",text})),
        h("span",{text: rec ? Math.round(rec/60)+" min recorded in this window · "+mot+" motion event"+(mot===1?"":"s") : cam.discoveryWarning || (r.warnings||[]).length ? "No recordings returned; coverage is incomplete." : "The camera returned no recordings in this window."}),
        rec ? bar : null, rec ? h("div",{class:"ft-ends"},h("span",{text:deskTime(w.b)}),h("span",{text:deskTime(w.e)})) : null, ...(atRow||[]), btns,
        evs.length ? h("details",null,h("summary",{text:"Motion events ("+mot+")"}),h("ul",{class:"dk-ev"},evs.map(x=>h("li",null,h("span",{text:deskTime(x.begin)+" · "+Math.max(1,Math.round(x.end-x.begin))+" s"}),
          h("button",{type:"button",disabled:busy,onclick:()=>{ void footPull([{cam, begin:Math.max(w.b,x.begin-5), seconds:Math.min(55,Math.max(15,x.end-x.begin+10))}]); }},"Pull"),
          h("button",{type:"button",disabled:busy,onclick:()=>setAt(Math.max(w.b,x.begin-5))},"Start here"))))) : null);
    });
    /* Where clips go (15 Dec 2026): one choice for the whole request. */
    const dest=h("div",{class:"ft-dest",role:"group","aria-label":"Where clips go"},
      ...[["phone","To this phone"],["drive","Straight to Drive"]].map(([k,label])=>h("button",{type:"button",class:"ft-quick"+(FT.dest===k?" on":""),"aria-pressed":String(FT.dest===k),disabled:busy,onclick:()=>{ FT.dest=k; drawFoot(); }},label)),
      h("small",{text:FT.dest==="drive" ? "Each clip is saved in Google Drive under “"+(FT.name.trim()||w.unit+" "+w.day)+"”. Use this for police or customer evidence." : "Clips come to this phone to watch, save or send. Nothing is kept unless you press Keep in Drive."}));
    const lookAgain = !(FT.look && FT.look.run) ? h("div",{class:"ft-lookask"},
      h("input",{type:"text",value:FT.want,placeholder:"Look for: person, car, truck or bag…",maxlength:"200","aria-label":"Look for in these cameras",disabled:busy,onchange:ev=>{ FT.want=ev.target.value; }}),
      h("button",{class:"dk-go",type:"button",disabled:busy,onclick:()=>{ if(FT.want.trim().length<3){ toast("Say what you are looking for."); return; } void footLook(); }},"Let COS look")) : null;
    kids.push(h("div",{class:"dk-step ft-result"},h("h4",{"data-fk":"pull",tabindex:"-1"},h("span",{class:"n",text:"2"}),"Pull what you need"),
      h("p",{class:"note",text:w.unit+" · "+footDate(w.day)+" · "+deskTime(w.b)+" to "+deskTime(w.e)+" Central. Tap a camera's bar (yellow marks are motion) to pick the moment, nudge it, choose how long, then Pull. Longer stretches come as 55-second parts, back to back."}),
      dest,lookAgain,
      FT.cams.length>1 ? h("div",{class:"dk-links"},h("button",{class:"dk-go alt",type:"button",disabled:busy,onclick:()=>{
        const items=FT.cams.filter(c=>FT.rows[c.id] && FT.rows[c.id].segs && FT.rows[c.id].segs.length).map(c=>({cam:c, begin:hooks.desk.toUnix(w.day, FT.pick[c.id] || hooks.desk.toCentral(Math.max(w.b, w.e-120)).time), seconds:FT.len})).filter(x=>isFinite(x.begin) && x.begin>=w.b && x.begin<w.e).map(x=>Object.assign(x,{seconds:Math.min(x.seconds,w.e-x.begin)})).filter(x=>x.seconds>=5);
        void footPull(items); }},"Pull "+footLenLabel(FT.len)+" from every camera at its chosen time")) : null,
      ...rows));
  }
  // 3. on this phone (13 Dec 2026): what was pulled this visit; nothing of it is kept in COS
  if(FT.mine.length){
    const files=FT.mine.map(c=>c.file).filter(Boolean);
    const keepable=FT.mine.filter(c=>!c.drive && !c.keptUrl && c.cameraId).length;
    const canAll=(()=>{ try{ return !!(navigator.share && navigator.canShare && files.length>1 && navigator.canShare({files})); }catch(_){ return false; } })();
    kids.push(h("div",{class:"dk-step ft-mine"},h("h4",null,h("span",{class:"n",text:"3"}),FT.mine.every(c=>c.drive) ? "Pulled to Drive ("+FT.mine.length+")" : "On this phone ("+FT.mine.length+")"),
      h("p",{class:"note",text:"These are only on this phone until you leave the page. Save / Send preserves these files. Keep in Drive retrieves each original requested camera window again and saves it under the request. Recording gaps and playback timing can change the returned length."}),
      (canAll || keepable>1) ? h("div",{class:"dk-links"},
        canAll ? h("button",{class:"dk-go",type:"button",disabled:busy,onclick:async()=>{ try{ await navigator.share({files, title:FT.name||"Camera footage"}); }catch(_){} }},"Send all "+files.length) : null,
        keepable>1 ? h("button",{class:"dk-go alt",type:"button",disabled:busy,onclick:()=>{ void footKeepAll(); }},"Keep all "+keepable+" in Drive") : null) : null,
      h("div",{class:"ft-clipgrid"},FT.mine.map(c=>h("div",{class:"ft-clip"+(c.drive?" drive":"")},
        c.drive ? null : h("video",{src:c.url,controls:true,playsinline:true,preload:"metadata"}),
        h("b",{text:c.camera}),
        h("span",{text:deskDay(c.begin)+" · "+deskClipLength(c)+(c.bytes?" · "+deskMb(c.bytes):"")}),
        h("div",{class:"dk-links"},c.drive ? null : deskSaveButton(c.url,(c.file&&c.file.name)||"clip.mp4",c.file),deskKeepButton(c,c.case,()=>{ void loadFoot(); }),footMissingButton(c,busy)))))));
  }
  // 4. kept: requests kept in Drive (and older ones COS kept before 13 Dec), last 60 days
  const groups=footGroups();
  const reqKids = groups.length ? groups.map(g=>{
    const open=FT.open===g.name, stored=g.clips.filter(c=>!c.drive), inDrive=g.clips.length-stored.length;
    const cont=h("button",{class:"dk-go alt",type:"button",disabled:busy,onclick:()=>{ FT.name=g.name; const u=[...g.units][0]; if(u) FT.unit=u; drawFoot(); box.scrollIntoView({block:"start"}); toast("New clips will go under “"+g.name+"”."); }},"Add clips");
    const mail=stored.length ? h("a",{class:"dk-go alt",href:"mailto:?subject="+encodeURIComponent("Camera footage · "+g.name)+"&body="+encodeURIComponent(footLinksText(Object.assign({},g,{clips:stored})))},"Email links") : null;
    return h("div",{class:"ft-req"+(inDrive?" drive":"")},h("b",{text:g.name}),
      h("span",{text:[[...g.units].join(", "), g.clips.length+(g.clips.length===1?" clip":" clips"), inDrive?(inDrive===g.clips.length?"in Drive":inDrive+" in Drive"):"kept in COS (older)", g.newest?when(Date.parse(g.newest)/1000):""].filter(Boolean).join(" · ")}),
      h("div",{class:"dk-links"},h("button",{class:"dk-go",type:"button",onclick:()=>{ FT.open=open?null:g.name; FT.play=null; drawFoot(); }},open?"Close":"Open"),mail,cont),
      open ? h("ul",{class:"ft-clips"},g.clips.map(c=>h("li",null,h("span",{text:footClipLine(c)+(c.bytes?" · "+deskMb(c.bytes):"")}),
        c.drive ? h("a",{class:"dk-go alt",href:c.url,target:"_blank",rel:"noopener"},"Open in Drive") : h("button",{class:"dk-go alt",type:"button",onclick:()=>{ FT.play=FT.play===c.url?null:c.url; drawFoot(); }},FT.play===c.url?"Hide":"Play"),
        c.drive ? null : deskSaveButton(c.url,(c.camera+"_"+hooks.desk.toCentral(c.begin).date+"_"+hooks.desk.toCentral(c.begin).time.replace(/:/g,"-")+".mp4").replace(/[^A-Za-z0-9_.-]+/g,"_")),
        !c.drive && FT.play===c.url ? h("video",{src:c.url,controls:true,playsinline:true,preload:"metadata",autoplay:true}) : null))) : null);
  }) : [h("p",{class:"note",text: FT.reqs ? "Nothing kept yet. Clips you Keep in Drive show here, grouped by request." : "Loading…"})];
  kids.push(h("div",{class:"dk-step ft-kept"},h("h4",null,h("span",{class:"n",text:FT.mine.length?"4":"3"}),"Kept in Drive (last 60 days)"),h("div",{class:"ft-reqs"},reqKids)));
  if(oldForm && oldForm.contains(active)){
    // Background replies may update evidence and saved clips while a native
    // segment is focused. Replace only siblings; never detach the active form.
    for(const el of [...box.children]) if(el!==oldForm) el.remove();
    let before=true;
    for(const kid of kids){ if(kid.classList.contains("ft-form")){ before=false; continue; } if(before) oldForm.before(kid); else box.append(kid); }
    oldForm.querySelectorAll("input,button").forEach(el=>{ el.disabled=busy || (el.classList.contains("ft-find") && !!(FT.look&&FT.look.run)); });
  }else{
    box.replaceChildren(...kids);
    if(wantKey && !footFocus(box,wantKey,moveTo)){
      const t=footByKey(box,wantKey);
      if(t && t.disabled){ FT.focusNext=wantKey; const b=box.querySelector('[data-fk="busy"]'); if(b) try{ b.focus({preventScroll:true}); }catch(_){} }
      else FT.focusNext="";
    }else if(wantKey===FT.focusNext) FT.focusNext="";
  }
}
/* Find, then put the cursor on what came back: the clips to pull, or the reason there are none. */
function footFind(){
  FT.focusNext="";
  const from=root.activeElement ? footFocusKey(root.activeElement) : "";
  void footSearch().then(()=>{ const box=$("footBody"); if(!box) return; const a=root.activeElement;
    if(a && box.contains(a) && !["busy","find",from].includes(footFocusKey(a))) return;
    if(!a && box.ownerDocument.activeElement && ![box.ownerDocument.body,root.host].includes(box.ownerDocument.activeElement)) return;
    FT.focusNext=""; if(!footFocus(box,"pull",true)) footFocus(box,"msg",true); });
}
/* Motion (James, 13 Dec 2026: "get the cameras to all start sending motion as well so we can see it and flag it"). COS
   reads each online field camera's motion events off its card about every 30 minutes (read only; cos-camera-motion).
   Busiest units first; Flag keeps an event for 90 days; Pull clip saves the moment under a "Motion <day>" request. */
const MO = { data:null, hours:24, only:false, open:{}, busy:"", clips:{} };
async function loadMotion(){
  if(!hooks || !hooks.motion || typeof hooks.motion.read!=="function") return;
  try{
    const r = await hooks.motion.read(MO.hours);
    if(!r || r.ok!==true) return;
    MO.data = r.data; $("tabMotion").hidden = false;
    if(S.view==="motion") drawMotion();
  }catch(_){ /* stays hidden */ }
}
async function motionFlag(e, on){
  if(MO.busy) return; MO.busy="flag";
  try{
    const r = await hooks.motion.flag(e.cameraId, e.begin, on, null);
    if(r && r.ok){ toast(on ? "Flagged. It stays on the list for 90 days." : "Flag taken off."); await loadMotion(); }
    else toast((r && r.error) || "The flag could not be saved.");
  }finally{ MO.busy=""; drawMotion(); }
}
async function motionPull(e){
  if(MO.busy || !hooks.desk) return;
  const key=e.cameraId+":"+e.begin; MO.busy="pull"; MO.clips[key]={run:true}; drawMotion();
  try{
    const day=hooks.desk.toCentral(e.begin).date, secs=Math.min(55, Math.max(15, e.end-e.begin+10));
    const r = await hooks.desk.clip(e.cameraId, e.begin-5, secs, "Motion "+day);
    MO.clips[key] = r.ok ? {url:r.data.url, file:r.data.file, clip:r.data, name:(e.camera+"_"+day+"_"+hooks.desk.toCentral(e.begin).time.replace(/:/g,"-")+".mp4").replace(/[^A-Za-z0-9_.-]+/g,"_")} : {err:r.error};
    if(r.ok) toast("Clip is on this phone: Save / Send it, or Keep in Drive.");
  }finally{ MO.busy=""; drawMotion(); }
}
function drawMotion(){
  const box=$("motBody"); if(!box) return;
  const d=MO.data, kids=[];
  const hero=h("div",{class:"dk-hero"},boldIcon("desk"),h("div",null,h("b",{text:"Motion"}),h("span",{text:"Every online camera in the field is read about every 30 minutes. Flag what is worth a look; Pull clip saves it for the customer."})));
  hero.firstChild.style.setProperty("--tone","#ff8a5c"); kids.push(hero);
  if(!d){ kids.push(h("p",{class:"note",text:"Loading motion…"})); box.replaceChildren(...kids); return; }
  kids.push(h("p",{class:"note",text:d.scan.cameras+" cameras read in the last 2 hours"+(d.scan.reached<d.scan.cameras?" ("+(d.scan.cameras-d.scan.reached)+" did not answer)":"")+(d.scan.lastRun?" · last read "+when(Date.parse(d.scan.lastRun)/1000):"")+". Helios cameras do not mark motion on their cards, so they show none here."}));
  const chip=(label,on,fn)=>h("button",{type:"button",class:"chip"+(on?" on":""),"aria-pressed":on?"true":"false",onclick:fn},label);
  kids.push(h("div",{class:"chips"},
    chip("Last 6 hours",MO.hours===6,()=>{ MO.hours=6; void loadMotion(); }),
    chip("Last 24 hours",MO.hours===24,()=>{ MO.hours=24; void loadMotion(); }),
    chip("Last 3 days",MO.hours===72,()=>{ MO.hours=72; void loadMotion(); }),
    chip("Flagged ("+d.flagged.length+")",MO.only,()=>{ MO.only=!MO.only; drawMotion(); })));
  const line=e=>{
    const key=e.cameraId+":"+e.begin, c=MO.clips[key];
    return h("li",null,
      h("span",{text:e.camera.replace(/^.*\/\s*/,"")+" · "+deskDay(e.begin)+" · "+Math.max(1,Math.round(e.end-e.begin))+" s"+(e.flagged?" · flagged"+(e.flaggedBy?" by "+e.flaggedBy.replace(/@.*/,""):""):"")}),
      h("button",{type:"button",class:"dk-go alt",disabled:!!MO.busy,onclick:()=>{ void motionFlag(e, !e.flagged); }},e.flagged?"Unflag":"Flag"),
      c && c.url ? h("span",{class:"dk-links"},deskSaveButton(c.url, c.name, c.file), c.clip ? deskKeepButton(c.clip, "Motion "+hooks.desk.toCentral(e.begin).date) : null) : h("button",{type:"button",class:"dk-go",disabled:!!MO.busy,onclick:()=>{ void motionPull(e); }},c && c.run ? "Pulling…" : "Pull clip"),
      c && c.err ? h("span",{class:"dk-msg err",text:c.err}) : null,
      c && c.url ? h("video",{src:c.url,controls:true,playsinline:true,preload:"metadata"}) : null);
  };
  const list = MO.only ? d.flagged : d.events;
  if(!list.length){ kids.push(h("p",{class:"note",text: MO.only ? "Nothing flagged yet." : "No motion in this time."})); box.replaceChildren(...kids); return; }
  const by=new Map(); for(const e of list){ const g=by.get(e.unit)||[]; g.push(e); by.set(e.unit,g); }
  const groups=[...by.entries()].sort((a,b)=>b[1].length-a[1].length || String(a[0]).localeCompare(String(b[0]),undefined,{numeric:true}));
  kids.push(h("div",{class:"ft-reqs"},groups.map(([unit,evs])=>{
    const open=MO.open[unit]===true || groups.length<=3;
    return h("div",{class:"ft-req"},h("b",{text:unit}),
      h("span",{text:evs.length+" motion event"+(evs.length===1?"":"s")+" · newest "+deskDay(evs[0].begin)+(evs.some(e=>e.flagged)?" · "+evs.filter(e=>e.flagged).length+" flagged":"")}),
      h("div",{class:"dk-links"},h("button",{class:"dk-go alt",type:"button",onclick:()=>{ MO.open[unit]=!open; drawMotion(); }},open?"Close":"Show events"),
        h("button",{class:"dk-go alt",type:"button",onclick:()=>{ openByName(unit, true); }},"Open unit")),
      open ? h("ul",{class:"ft-clips"},evs.slice(0,60).map(line)) : null);
  })));
  box.replaceChildren(...kids);
}
/* Whether this person may make a hand fix right now, and the reason when not. */
function setEdit(state){ const entered=!S.can && state?.can===true; if(S.can && state?.can!==true){ resetPulse(); checkGeneration++; portRequest++; rechecks.clear(); S.cc=null; S.ccRun=null; } S.can = !!(state && state.can===true); S.canWhy = (state && state.why) || ""; if(entered) void loadLatestPulse(); setupFirmware(); if(S.meta) render(); }
function destroy(){ footReset(); for(const c of FT.mine) if(c.file && c.url) try{ URL.revokeObjectURL(c.url); }catch(_){} for(const fn of cleanups.splice(0)){ try{ fn(); }catch(_){} } clearTimeout(toastTimer); clearTimeout(announceTimer); clearTimeout(savedTimer); cancelAnimationFrame(M.raf); root.replaceChildren(); }
/* "leaveCams": the side menu went back to Fleet. Only the Cameras tab gives way; any other tab (Manager, Punch list) stays. */
const showView = vw => {
  if (vw==="manager" && MGK && matchMedia(MANAGER_PHONE_MEDIA).matches && hooks.onTechCheck) { hooks.onTechCheck(true); return; }
  if (MGK && managerDetail(vw)) {
    stockPhone.reset(); detail = managerDetail(vw);
    if (!MG.on) mgShow(true);
    setView("manager");
    return;
  }
  if(vw==="manager" && MGK && !MG.on) mgShow(true); if(vw==="leaveCams"){ if(S.view==="cams") setView("board"); return; } if(VIEWS[vw] && S.view!==vw) setView(vw); };
return { update, setEdit, setVcc, setMorning, setSwaps, setReports, setSchedule, destroy, root, setTurn: tvTurn, openByName, showView };
}
