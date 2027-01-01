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
import {MANAGER_PHONE_MEDIA, shelfRoom, shelfTally} from '../managerBridge';
import {managerToday} from '../managerToday';
import {opsBoard, OPS_COLUMNS, powerOf} from '../opsBoard';
import {BOARD_CSS} from './boardStyle';
import {CARD_CSS} from './boardCard';
import {COS_BOARD_THEME_CSS} from '../cosTheme';
import {chicagoDay} from '../dailyBoardData';
import {CAMERA_CARD_PARITY_CSS, FLEET_FOCUS_CSS} from './boardFleetFocus';
import {indexRouters, routerCurrent, signalWord, milesBetween, unitKeyOf, trendWords, powerHint} from '../routerDetails';
import {diagnoseRouter, otherProvider, requestRouterCheck} from '../routerCheck';
import {batteryHealthText, powerFoldLine, batteryDiagnosticText, chargeDuration} from './boardPower';
import {SPEAKER_FRESH_MS, SPEAKER_PORT} from '../heliosSpeakers';
import {lastSeenDetail, lastSeenLine, offCameraSince, offlineReadingLine} from './boardData';
import {fixItems, stillThere, punchTasks, punchAction, splitSite} from './boardFix';
import {trackerLinks, trackerOutcome, trackerNeedSteps, reconProblems} from './boardTrackers';
import {sitesOf, siteCountLine, sitesTally, siteMatches, NO_SITE, type Site, type SiteUnit} from './boardSites';
import {parseActions, unitDone, approvalFor, priorApproval, shortDay, HOW_WORD, ticketKind} from './boardActions';
import {downView, tabLabel, decisions, headline, alignWithBoard, restartFor, staleWords, currentBoardAlerts, avigilonEvidence} from './boardDown';
import {downPlan, planLine} from './boardPlan';
import {CAMSET_CSS, makeCamSet} from './boardCamSet';
import {MATCH_CSS, makeMatch} from './boardMatch';
import {swapWords, swapOrder, swapsToFix, unitTyped, swapMoves, UNIT_SWAP_CSS, type UnitSwap, type SwapMove} from './boardUnitSwaps';
import {HOLIDAY_CSS, makeHoliday} from './boardHoliday';
import {UPDOWN_CSS, makeUpdown} from './boardUpdown';
import {WEP_CSS, makeWep} from './boardWep';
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
import {SD_GROUPS, SD_GROUP_KEY, SD_RANK, SD_WORDS, buildSdPdf, sdDayHours, sdWarnings, sdGbText, sdGroupCameras, sdGroupInfo, sdGroupOf, sdHoursText, sdIssueHeadline, sdIssues, sdNightsText, sdReportFileName, sdRows, sdUnits, sdVisitText, shortCam, keepReport, keepLine, keepVisitText, KEEP_WORDS, KEEP_ORDER} from '../sdReport';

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
.rtr .rcheck button.rcgo,.diag #diagRouterFix{min-height:48px;border:0;border-radius:12px;background:var(--cos-gold-button) #d4af37;color:var(--cos-gold-button-ink);font:inherit;font-weight:800;cursor:pointer}
.rtr .rcheck button.rcgo:focus-visible,.diag #diagRouterFix:focus-visible{outline:2px solid white;outline-offset:2px}
.rtr .rcheck button.rcgo:disabled{opacity:.7;cursor:progress}
.rtr .rcheck .rcout{display:grid;gap:6px;padding:12px;border-radius:12px;background:rgba(255,255,255,.055);font-size:15px;line-height:1.45}
.rtr .rcheck .rcout b{color:var(--cos-lux-strong)}
.rtr .rcheck .rcout .note{margin:0}
.rtr .trend{margin:10px 0 4px;padding:10px;border-radius:10px;background:rgba(255,255,255,.04)}
.rtr .trend .tt{margin:0 0 6px}
.rtr .trend .spark{display:block;width:100%;height:64px}
.rtr .trend .spark .ln{fill:none;stroke:#eee7d3;stroke-width:2;stroke-linejoin:round;stroke-linecap:round;vector-effect:non-scaling-stroke}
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
.desk .dk-cam[aria-pressed="true"]{background:var(--cos-lux-faint,rgba(212,175,55,.14));border-color:var(--cos-lux,#f2d680);color:var(--cos-lux-strong,#ffffff);font-weight:600}
.desk .dk-row{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;margin:6px 0 10px}
.desk .dk-row label{display:flex;flex-direction:column;gap:3px;font-size:12px;opacity:.85}
.desk .dk-row input,.desk .dk-row select{font:inherit;font-size:15px;padding:8px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.18);background:#0c0c0b;color:inherit;color-scheme:dark}
.desk .dk-go{text-decoration:none;display:inline-block;padding:10px 16px;border-radius:10px;border:0;background:var(--cos-gold-button,#f2d680);color:var(--cos-gold-button-ink,#ffffff);font:inherit;font-weight:700;cursor:pointer}
.desk .dk-go.alt{background:transparent;color:inherit;border:1px solid rgba(255,255,255,.22);font-weight:600}
.desk .dk-go:disabled{opacity:.5;cursor:default}
.desk .dk-bar{position:relative;height:26px;border-radius:6px;background:rgba(255,255,255,.05);overflow:hidden;margin:4px 0 2px;cursor:pointer}
.desk .dk-bar i{position:absolute;top:0;bottom:0;background:rgba(238,231,211,.45)}
.desk .dk-bar i.m{background:#ffcf66;top:4px;bottom:4px}
.desk .dk-axis{display:flex;justify-content:space-between;font-size:11px;opacity:.7;margin-bottom:8px}
.desk .dk-ev{list-style:none;margin:0 0 10px;padding:0;max-height:220px;overflow:auto}
.desk .dk-ev li{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--cos-hair,rgba(255,255,255,.07))}
.desk .dk-ev button{padding:6px 10px;border-radius:8px;border:1px solid var(--cos-lux-soft,#555);background:transparent;color:inherit;font:inherit;font-size:13px;cursor:pointer}
.desk video{display:block;width:100%;max-height:60vh;border-radius:10px;background:#000;margin:6px 0}
.desk .dk-msg{margin:6px 0;padding:8px 10px;border-radius:8px;background:rgba(255,255,255,.05)}
.desk .dk-msg.err{border-left:3px solid #e74c3c}.desk .dk-msg.run{border-left:3px solid var(--cos-lux,#f2d680)}
.desk .dk-links{display:flex;flex-wrap:wrap;gap:8px;margin:4px 0 10px}
.desk .dk-info{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin:6px 0 10px;font-size:14px}
.desk .dk-info dt{opacity:.7}.desk .dk-info dd{margin:0}
.desk h4{margin:14px 0 6px;font-size:14px;color:var(--cos-lux-strong,#ffffff)}
`;
/* Video wall (James, 11 Dec 2026): pictures big and edge to edge; the state reads in colour on every tile. */
const WALL_CSS = `
#tvGrid[hidden],#tvWall[hidden]{display:none!important}
#tvWall{display:flex;flex-direction:column;gap:clamp(8px,1.4vh,18px);min-height:0}
.tvwhead{font-size:clamp(16px,2.6vh,34px);color:#ffffff}.tvwhead b{color:#fff}.tvwhead .tvstep{margin-left:14px;opacity:.7}
.tvwgrid{flex:1;min-height:0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));grid-template-rows:repeat(3,minmax(0,1fr));gap:clamp(8px,1.3vw,20px)}
.tvwtile{min-height:0;border-radius:14px;overflow:hidden;background:#131211;display:flex;flex-direction:column;outline:3px solid transparent;outline-offset:-3px}
.tvwtile.w-down{outline-color:#e5484d}.tvwtile.w-unknown{outline-color:#5b6474}
.tvwtile .wpic{flex:1;min-height:0;aspect-ratio:auto}
.tvwtile .wcap{padding:6px 12px 8px}.tvwtile .wcap b{display:block;font-size:clamp(13px,1.9vh,24px)}.tvwtile .wcap small{font-size:clamp(11px,1.4vh,18px);opacity:.75}
.tvwtile .wst{font-size:clamp(11px,1.5vh,18px);padding:4px 10px}
@media (max-width:899px){.tvwgrid{grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:none;grid-auto-rows:auto}.tvwtile .wpic{aspect-ratio:16/9}}
.wtop h2{margin:4px 0;font-size:20px;color:var(--cos-lux-strong,#ffffff)}
.wstats{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:12px 0}
@media (max-width:620px){.wstats{grid-template-columns:repeat(2,1fr)}}
.wstat{padding:12px 14px;border-radius:14px;color:#fff;box-shadow:0 8px 20px rgba(0,0,0,.28);display:flex;flex-direction:column}
.wstat b{font-size:30px;line-height:1}.wstat span{font-weight:700;font-size:14px;margin-top:2px}
.wstat.w-down{background:linear-gradient(160deg,#e5484d,#a3171c)}.wstat.w-issues{background:linear-gradient(160deg,#f2c14e,#a77a12);color:#1a1300}.wstat.w-unknown{background:linear-gradient(160deg,#5b6474,#343a46)}
.wstat.w-up{background:linear-gradient(160deg,#2fb867,#11733a)}.wstat.w-pics{background:linear-gradient(160deg,#f2d680,#9a7b3f);color:#080707}
.chip.wdown{border-color:#e5484d;color:#ffb3b5}
.wgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px;margin-top:10px}
@media (max-width:620px){.wgrid{grid-template-columns:1fr 1fr;gap:8px}}
.wtile{display:block;padding:0;border:0;border-radius:12px;overflow:hidden;background:var(--cos-card,#131211);color:inherit;font:inherit;text-align:left;cursor:pointer;box-shadow:var(--cos-card-edge);outline:3px solid transparent}
.wtile.w-down{outline-color:#e5484d}.wtile.w-unknown{outline-color:#5b6474}.wtile.w-issues{outline-color:#f2c14e}
.wtile:focus-visible{outline-color:var(--cos-lux,#f2d680)}
.wpic{position:relative;aspect-ratio:16/9;background:#050404;display:flex;align-items:center;justify-content:center}
.wpic video,.wpic img{width:100%;height:100%;object-fit:cover;display:block;pointer-events:none}
.wpic img.wwait{background:linear-gradient(100deg,#050404 30%,#171614 50%,#050404 70%);background-size:300% 100%;animation:wshim 1.1s linear infinite}
.wpic img.wnopic{background:#050404}
.wage.wupd::after{content:"";display:inline-block;width:6px;height:6px;margin-left:6px;border-radius:50%;background:#f2d680;vertical-align:middle;animation:wpulse 1.4s ease-in-out infinite}
@keyframes wpulse{0%,100%{opacity:.35}50%{opacity:1}}
@media (prefers-reduced-motion:reduce){.wage.wupd::after{animation:none}}
@keyframes wshim{0%{background-position:100% 0}100%{background-position:0 0}}
@media (prefers-reduced-motion:reduce){.wpic img.wwait{animation:none}}
.wpic.big{aspect-ratio:auto;max-height:70vh;border-radius:10px;overflow:hidden}.wpic.big video,.wpic.big img{object-fit:contain;max-height:70vh;width:100%}
.wnone{font-size:12px;opacity:.7;padding:10px;text-align:center}
.wkind{position:absolute;left:8px;bottom:8px;font-size:11px;font-weight:700;padding:2px 7px;border-radius:999px;background:rgba(5,4,4,.72);color:#ffd98a}
.wst{position:absolute;top:6px;left:6px;padding:3px 8px;border-radius:999px;font-size:11px;font-weight:800;text-transform:uppercase;background:#2fb867;color:#062012}
.w-down .wst{background:#e5484d;color:#fff}.w-issues .wst{background:#f2c14e;color:#1a1300}.w-unknown .wst{background:#5b6474;color:#fff}.w-shop .wst{background:#3a4150;color:#ddd}
.wage{position:absolute;bottom:6px;right:6px;padding:2px 7px;border-radius:999px;font-size:11px;background:rgba(0,0,0,.65);color:#fff}
.wfail{position:absolute;bottom:6px;left:6px;padding:2px 7px;border-radius:999px;font-size:11px;background:rgba(150,30,30,.85);color:#fff}
.wage.old{background:#f5b33a;color:#080707;font-weight:700}
.sitepics{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:6px;margin-top:8px}
.sitepic{border-radius:8px;overflow:hidden;box-shadow:0 0 0 1px rgba(242,214,128,.18),0 4px 12px rgba(0,0,0,.35)}
.sitepic.p-down{box-shadow:0 0 0 2px #e5484d,0 4px 12px rgba(229,72,77,.25)}.sitepic.p-unknown{box-shadow:0 0 0 2px #5b6474}
.sitepic.p-down img{filter:grayscale(.55) brightness(.8)}
.sitepic .wage{font-size:10px;bottom:4px;right:4px;padding:1px 6px}
.sitecam{position:absolute;top:4px;left:4px;padding:1px 6px;border-radius:999px;font-size:10px;font-weight:800;background:rgba(5,4,4,.72);color:#fff}
.p-down .sitecam{background:#e5484d}
.sitemore{display:flex;flex-direction:column;align-items:center;justify-content:center;aspect-ratio:16/9;border-radius:8px;font-size:15px;font-weight:800;color:#fff;background:rgba(242,214,128,.1);box-shadow:0 0 0 1px rgba(242,214,128,.18)}
.sitemore small{font-size:10px;font-weight:600;color:#dfdcd4}
.siteu .sun{flex:1}
.wcap{padding:7px 9px}.wcap b{display:block;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wcap small{display:block;font-size:11px;opacity:.7;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.allports{margin:8px 0 4px}.allports>summary{cursor:pointer;font-weight:600;padding:8px 0;color:var(--cos-lux,#f2d680);list-style:revert}.allports .camaddr{margin-top:6px}
.wbig{position:fixed;inset:0;z-index:50;background:rgba(0,0,0,.82);display:flex;align-items:center;justify-content:center;padding:14px}
.wbigin{width:min(1100px,100%);max-height:100%;overflow:auto;background:var(--cos-card,#131211);border-radius:16px;padding:14px}
.wbighead{display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:10px}
.wbighead b{display:block;font-size:17px}.wbighead small{opacity:.75}
.wbig .dk-go{text-decoration:none;display:inline-block;padding:10px 16px;border-radius:10px;border:0;background:var(--cos-gold-button,#f2d680);color:var(--cos-gold-button-ink,#ffffff);font:inherit;font-weight:700;cursor:pointer}
.wbig .dk-go.alt{background:transparent;color:inherit;border:1px solid rgba(255,255,255,.22);font-weight:600}
.wbig .dk-msg{margin:6px 0;padding:8px 10px;border-radius:8px;background:rgba(255,255,255,.05)}
.wbig .links{display:flex;gap:8px;flex-wrap:wrap}
`;
/* SD cards tab (James, 11 Dec 2026): bold colour blocks so a service call jumps out. */
const FOOT_CSS = `
#footBody .ft-reqs,#motBody .ft-reqs{display:grid;gap:10px}
#footBody .ft-req,#motBody .ft-req{padding:12px 14px;border-radius:14px;background:#100f0e;border:1px solid rgba(255,255,255,.08)}
#footBody .ft-req>b,#motBody .ft-req>b{display:block;font-size:15px;color:#f9f8f7}
#footBody .ft-req>span,#motBody .ft-req>span{display:block;font-size:13px;color:#c0baac;margin:2px 0 8px}
#footBody .ft-cam,#motBody .ft-cam{margin:10px 0;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.06)}
/* 13 Dec 2026 (James: the Footage tab "should be better looking instead of all black") */
#footBody .ft-hero{position:relative;overflow:hidden;padding:18px 18px 14px;border-radius:20px;margin:0 0 14px;background:linear-gradient(135deg,#3a2a0b 0%,#1c1b1a 55%,#141412 100%);border:1px solid rgba(242,193,78,.35);box-shadow:0 18px 40px -24px rgba(242,193,78,.55)}
#footBody .ft-hero::after{content:"";position:absolute;right:-60px;top:-60px;width:200px;height:200px;border-radius:50%;background:radial-gradient(circle,rgba(242,193,78,.25),transparent 70%)}
#footBody .ft-hero-top{display:flex;gap:12px;align-items:center}
#footBody .ft-hero-top b{display:block;font-size:21px;color:#ffd98a}#footBody .ft-hero-top span{display:block;color:#e4e2dc;font-size:14px;line-height:1.4}
#footBody .ft-steps{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;list-style:none;margin:14px 0 0;padding:0}
#footBody .ft-steps li{display:flex;align-items:center;gap:8px;padding:9px 10px;border-radius:12px;background:rgba(255,255,255,.08);font-weight:700;font-size:13px;color:#f5f4f1}
#footBody .ft-steps i{font-style:normal;display:grid;place-items:center;min-width:22px;height:22px;border-radius:50%;background:#f2c14e;color:#080707;font-size:12px}
#footBody .dk-step{background:linear-gradient(180deg,rgba(238,231,211,.10),rgba(16,15,14,.92) 70%);border:1px solid rgba(238,231,211,.22)}
#footBody .dk-step.ft-mine{background:linear-gradient(180deg,rgba(47,184,103,.16),rgba(16,15,14,.92) 70%);border-color:rgba(63,210,127,.35)}
#footBody .dk-step.ft-kept{background:linear-gradient(180deg,rgba(238,231,211,.14),rgba(16,15,14,.92) 70%);border-color:rgba(238,231,211,.3)}
#footBody .ft-quicks{display:flex;flex-wrap:wrap;gap:8px;margin:4px 0 10px}
#footBody .ft-quick{font:inherit;font-weight:700;font-size:13px;padding:8px 14px;border-radius:999px;border:1px solid rgba(242,193,78,.45);background:rgba(242,193,78,.12);color:#ffd98a;cursor:pointer}
#footBody .ft-quick:active{transform:scale(.97)}
/* 13 Dec 2026: unit or customer, and Look for it */
#footBody .ft-quick.on{background:#f2c14e;color:#1b1406;border-color:#f2c14e}
#footBody .ft-sug{display:grid;gap:6px;margin:-4px 0 8px}
#footBody .ft-sug:empty{display:none}
#footBody .ft-sugi{display:flex;flex-direction:column;align-items:flex-start;gap:2px;text-align:left;font:inherit;padding:10px 12px;border-radius:12px;border:1px solid rgba(255,255,255,.10);background:#131311;color:#f9f8f7;cursor:pointer}
#footBody .ft-sugi b{font-size:15px}
#footBody .ft-sugi span{font-size:12.5px;color:#c0baac}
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
#footBody .ft-al{padding:10px 12px;border-radius:12px;background:#0d0c0c;border:1px solid rgba(255,255,255,.08);display:grid;gap:4px}
#footBody .ft-al.sent{border-color:rgba(229,72,77,.55)}
#footBody .ft-al-top{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px}
#footBody .ft-al-top span{opacity:.75;font-size:13px}
#footBody .ft-al p{margin:0;font-size:14px}
#footBody .ft-al small{opacity:.7}
#footBody .ft-al .dk-go{justify-self:start;padding:6px 12px;font-size:13px}
#footBody .ft-al-b{font-style:normal;font-size:12px;font-weight:700;padding:2px 8px;border-radius:999px;background:rgba(255,255,255,.08)}
#footBody .ft-al-b.police{background:#e5484d;color:#fff}
#footBody .ft-al-b.guard,#footBody .ft-al-b.talkdown,#footBody .ft-al-b.keyholder{background:#f2c14e;color:#11110f}
#footBody .ft-al-b.none{opacity:.75}
#footBody .ft-sel{margin:-2px 0 8px;color:#ffd98a}
#footBody .ft-custunits small{display:block;color:#c0baac;margin:2px 0 6px}
#footBody .ft-lookask{display:flex;gap:8px;flex-wrap:wrap;margin:6px 0 10px}
#footBody .ft-lookask input{flex:1 1 220px;min-width:0;font:inherit;font-size:15px;padding:10px 12px;border-radius:12px;border:1px solid rgba(255,255,255,.12);background:#0d0c0c;color:#f9f8f7}
#footBody .ft-lookbox{border-color:rgba(242,193,78,.35)}
#footBody .ft-meter{height:6px;border-radius:99px;background:rgba(255,255,255,.08);margin:8px 0;overflow:hidden}
#footBody .ft-meter i{display:block;height:100%;background:linear-gradient(90deg,#f2c14e,#ffd98a);transition:width .3s}
#footBody .ft-looks{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px;margin:8px 0}
#footBody .ft-look{border-radius:14px;overflow:hidden;background:#100f0e;border:1px solid rgba(255,255,255,.08)}
#footBody .ft-look.hit{border-color:rgba(242,193,78,.6);box-shadow:0 0 0 1px rgba(242,193,78,.25)}
#footBody .ft-look img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;background:#050504}
#footBody .ft-look-txt{padding:10px 12px;display:grid;gap:4px}
#footBody .ft-look-txt b{font-size:14px;color:#f9f8f7;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
#footBody .ft-look-txt>span{font-size:13px;color:#d4d0c7}
#footBody .ft-score{font-size:11.5px;font-weight:800;padding:2px 8px;border-radius:99px;background:rgba(255,255,255,.08);color:#c0baac}
#footBody .ft-score.hit{background:#f2c14e;color:#1b1406}
#footBody .ft-score.maybe{background:rgba(242,193,78,.18);color:#ffd98a}
#footBody .ft-cam{background:rgba(255,255,255,.05);border-color:rgba(238,231,211,.18)}
#footBody .ft-clipgrid{display:grid;grid-template-columns:1fr;gap:12px;margin-top:10px}
@media (min-width:900px){#footBody .ft-clipgrid{grid-template-columns:repeat(2,1fr)}}
#footBody .ft-clip{display:flex;flex-direction:column;gap:4px;padding:10px;border-radius:14px;background:rgba(0,0,0,.25);border:1px solid rgba(63,210,127,.25)}
#footBody .ft-clip video{width:100%;border-radius:10px;background:#000;max-height:260px}
#footBody .ft-clip b{font-size:15px}#footBody .ft-clip span{color:#dad7cf;font-size:13px}
#footBody .ft-req{background:rgba(255,255,255,.05);border-color:rgba(238,231,211,.25)}
#footBody .ft-req.drive b::before{content:"Drive";display:inline-block;margin-right:8px;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:800;background:#eee7d3;color:#fff;vertical-align:middle}
@media (max-width:620px){#footBody .ft-steps{grid-template-columns:1fr}}
#footBody .ft-cam>b,#motBody .ft-cam>b{font-size:14px;color:#f9f8f7}
#footBody .ft-cam>span,#motBody .ft-cam>span{display:block;font-size:12.5px;color:#c0baac;margin:2px 0}
#footBody .ft-clips,#motBody .ft-clips{list-style:none;margin:8px 0 0;padding:0;display:grid;gap:8px}
#footBody .ft-clips li,#motBody .ft-clips li{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:13px;color:#e2dfd8}
#footBody .ft-clips li>span,#motBody .ft-clips li>span{flex:1 1 200px}
#footBody .ft-prog,#motBody .ft-prog{font-weight:800;color:#ffcf66}
#footBody video,#motBody video{width:100%;max-height:60vh;border-radius:12px;background:#000;margin-top:8px}
/* 15 Dec 2026 (James: "Need better controls for it ... make it easier for my team and myself"): a taller bar with the
   chosen moment marked, nudge buttons, one length list up to 30 minutes, and one choice of where clips go. */
#footBody .dk-bar{height:40px;border-radius:8px}
#footBody .dk-bar .ft-at{position:absolute;top:0;bottom:0;width:3px;margin-left:-1px;background:#ff5a5f;box-shadow:0 0 0 1px rgba(0,0,0,.55);pointer-events:none}
#footBody .ft-ends{display:flex;justify-content:space-between;font-size:11.5px;color:#8f99aa;margin:0 0 6px}
#footBody .ft-nudge{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 8px}
#footBody .ft-nudge button{font:inherit;font-size:13px;font-weight:700;min-width:60px;min-height:38px;padding:6px 10px;border-radius:10px;border:1px solid rgba(255,255,255,.18);background:#131311;color:#f5f4f1;cursor:pointer}
#footBody .ft-nudge button:disabled,#footBody .ft-dest button:disabled{opacity:.5;cursor:default}
#footBody .ft-dest{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:4px 0 6px}
#footBody .ft-dest>small{flex:1 1 100%;color:#c0baac;font-size:12.5px}
#footBody .ft-clip.drive{border-color:rgba(238,231,211,.5)}
#footBody .ft-cam .ft-retry{margin-top:6px}
@media (max-width:620px){#footBody .ft-pullrow label{flex:1 1 40%}#footBody .ft-pullrow .dk-go{flex:1 1 100%}#footBody .ft-nudge button{flex:1 1 0}#footBody .ft-dest .ft-quick{flex:1 1 0}}
`;
const SD_CSS = `
.sdtop h2{margin:4px 0 4px;font-size:20px;color:var(--cos-lux-strong,#ffffff)}
.sdstats{display:grid;grid-template-columns:repeat(6,1fr);gap:10px;margin:12px 0}
@media (max-width:1300px){.sdstats{grid-template-columns:repeat(3,1fr)}}
@media (max-width:620px){.sdstats{grid-template-columns:repeat(2,1fr)}}
.sdtodo{margin:6px 0 0;padding:7px 10px;border-radius:9px;background:rgba(212,175,55,.1);border-left:3px solid #f2d680;color:#f4f3f0;font-size:13.5px;line-height:1.4}.sdtodo b{color:#f2d680}
.sdstat{display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:14px 16px;border-radius:14px;border:2px solid transparent;color:#fff;font:inherit;text-align:left;cursor:pointer;box-shadow:0 8px 20px rgba(0,0,0,.28)}
.sdstat b{font-size:34px;line-height:1}.sdstat span{font-weight:700;font-size:15px}.sdstat small{font-size:12px;opacity:.85}
.sdstat[aria-pressed="true"]{border-color:#fff;outline:2px solid var(--cos-lux,#f2d680);outline-offset:2px}
.sdstat.sd-red{background:linear-gradient(160deg,#e5484d,#a3171c)}.sdstat.sd-amber{background:linear-gradient(160deg,#f5b33a,#b8740a);color:#080707}
.sdstat.sd-grey{background:linear-gradient(160deg,#5b6474,#343a46)}.sdstat.sd-offline{background:linear-gradient(160deg,#e8652a,#8a3312)}.sdstat.sd-login{background:linear-gradient(160deg,#eee7d3,#98771d)}.sdstat.sd-green{background:linear-gradient(160deg,#2fb867,#11733a)}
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
#sdBody .sdquiets .sdstat{display:inline-flex;flex-direction:row;align-items:baseline;gap:6px;min-height:0;padding:7px 12px;border-radius:999px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);box-shadow:none;color:#dad7cf}
#sdBody .sdquiets .sdstat b{font-size:16px}#sdBody .sdquiets .sdstat span{font-size:14px;font-weight:600}
#sdBody .sdquiets .sdstat.sd-green b{color:#3fd27f}
#sdBody .sdquiets .sdstat[aria-pressed="true"]{border-color:var(--cos-lux,#f2d680);outline:none}
#sdBody .sdlisthead{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:18px 2px 8px;scroll-margin-top:12px}
#sdBody .sdlisthead h3{margin:0;font-size:17px;font-weight:600;color:#dad7cf}#sdBody .sdlisthead h3 b{color:#fff}
#sdBody .sdall{font:inherit;font-weight:700;font-size:13px;padding:7px 12px;border-radius:999px;border:1px solid rgba(255,255,255,.2);background:transparent;color:var(--cos-lux,#f2d680);cursor:pointer}
#sdBody #sdCards{margin-top:18px}
/* Two weeks of video (30 Dec 2026). */
#sdBody .sdkeep{margin:14px 0 4px;padding:14px 14px 12px;border-radius:16px;background:#10100f;border:1px solid rgba(255,255,255,.1)}
#sdBody .sdkeep h3{margin:0 0 2px;font-size:17px;color:#fff}
#sdBody .sdkeep .sdkeepsub{margin:0 0 10px;font-size:13.5px;line-height:1.45;color:#c5bfb1}#sdBody .sdkeep .sdkeepsub b{color:#fff}
#sdBody .sdkeeptiles{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px}
@media (max-width:760px){#sdBody .sdkeeptiles{grid-template-columns:repeat(2,minmax(0,1fr))}#sdBody .sdkeeptile.k-ok{grid-column:1/-1}}
#sdBody .sdkeeptile{display:flex;flex-direction:column;align-items:flex-start;gap:3px;min-width:0;padding:10px 12px;border-radius:13px;border:1px solid rgba(255,255,255,.12);background:#141312;color:#eae8e3;font:inherit;text-align:left;cursor:pointer}
#sdBody .sdkeeptile b{font-size:26px;line-height:1;font-weight:900;color:var(--kv)}
#sdBody .sdkeeptile span{font-size:13px;font-weight:750;line-height:1.25}
#sdBody .sdkeeptile[aria-pressed="true"]{border-color:var(--kv);background:color-mix(in srgb,var(--kv) 16%,#141312)}
#sdBody .sdkeeptile[disabled]{cursor:default;opacity:.55}#sdBody .sdkeeptile.k-ok[disabled]{opacity:1;background:rgba(63,210,127,.07);border-color:rgba(63,210,127,.3)}
#sdBody .k-card{--kv:#ff6b70}#sdBody .k-lower{--kv:#ffb52e}#sdBody .k-climbing{--kv:#f2d680}#sdBody .k-filling{--kv:#cec9be}#sdBody .k-ok{--kv:#3fd27f}
#sdBody .sdkeeplist{display:grid;grid-template-columns:1fr;gap:8px;margin:12px 0 0}
@media (min-width:900px){#sdBody .sdkeeplist{grid-template-columns:repeat(2,minmax(0,1fr))}}
#sdBody .sdkeepunit{padding:10px 12px;border-radius:12px;background:#141312;border-left:3px solid var(--kv)}
#sdBody .sdkeepunit .sdkhead{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
#sdBody .sdkeepunit .sdkhead b{font-size:15.5px;color:#fff}#sdBody .sdkeepunit .sdkhead small{display:block;font-size:12.5px;color:#b7b0a0}
#sdBody .sdkeepunit ul{margin:6px 0 0;padding-left:18px;font-size:13.5px;line-height:1.45;color:#edebe6}
#sdBody .sdkeepunit .sdknext{margin:6px 0 0;font-size:13px;line-height:1.4;color:#d6d2c9}
#sdBody .sdkeepunit .sdcopy{margin:8px 0 0;min-height:40px}
/* 17 Dec 2026 (James: a Helios report button, an all-but-Helios one, "fix the way that tab looks"): three group buttons,
   the report button under the answer, jobs as slim rows with a bright number block, and quiet units folded to one line.
   #sdBody in front so these beat the bold look's own SD rules, which come later in the sheet. */
#sdBody .sd-red{--v:#ff5d63}#sdBody .sd-novideo{--v:#f25fb8}#sdBody .sd-login{--v:#eee7d3}#sdBody .sd-offline{--v:#ff7a3d}#sdBody .sd-amber{--v:#ffb52e}#sdBody .sd-green{--v:#3fd27f}#sdBody .sd-grey{--v:#7a8496}
#sdBody .sdhero{padding:16px 16px 14px}
#sdBody .sdwarning{margin:10px 0;padding:8px 12px;border-left:3px solid #ffb52e;background:rgba(255,181,46,.11);color:#ffda91;font-weight:700;line-height:1.4}
#sdBody .sdhero h2{margin:2px 0 0}
#sdBody .sdhero h2 em{color:#ffcf6b}#sdBody .sdhero h2 em.ok{color:#5fe39a}
#sdBody .sdhero .sdsub{margin:12px 0 0}
#sdBody .sdgroups{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:12px 0 14px}
#sdBody .sdgroup{display:flex;flex-direction:column;align-items:flex-start;gap:3px;min-width:0;padding:10px 12px 11px;border-radius:14px;border:1px solid rgba(255,255,255,.13);background:rgba(255,255,255,.045);color:#dad7cf;font:inherit;text-align:left;cursor:pointer}
#sdBody .sdgroup b{font-size:16px;font-weight:850;line-height:1.15;color:#fff}
#sdBody .sdgroup span{font-size:12.5px;font-weight:700;color:#8ff0b8;line-height:1.25}
#sdBody .sdgroup.need span{color:#dad7cf}
#sdBody .sdgroup i{font-style:normal;font-size:11px;font-weight:850;line-height:1;padding:4px 7px;border-radius:999px;background:rgba(255,181,46,.18);color:#ffcf6b;margin-top:2px}
#sdBody .sdgroup[aria-pressed="true"]{border-color:var(--cos-lux,#f2d680);background:linear-gradient(160deg,rgba(212,175,55,.26),rgba(212,175,55,.07));box-shadow:inset 0 0 0 1px var(--cos-lux,#f2d680)}
#sdBody .sdgroup[aria-pressed="true"] b{color:var(--cos-lux-strong,#ffffff)}
#sdBody .sdreport{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;margin:12px 0 0}
#sdBody .sdunit .sdcopy{display:flex;width:auto;max-width:100%;margin:12px 16px 4px}
#sdBody .sdpdf{display:inline-flex;align-items:center;justify-content:center;gap:9px;min-height:46px;padding:10px 18px;border:0;border-radius:13px;background:var(--cos-gold-button,linear-gradient(180deg,#f2d680,#d4af37 55%,#a88420)) #d4af37;color:var(--cos-gold-button-ink,#fff);font:inherit;font-size:15.5px;font-weight:850;cursor:pointer;box-shadow:0 10px 22px -14px rgba(212,175,55,.9)}
#sdBody .sdpdf .fi{--tone:#080707;width:24px;height:24px;border-radius:8px;background:rgba(27,20,8,.14);box-shadow:none;color:#080707}
#sdBody .sdreport small{flex:1 1 240px;font-size:12px;line-height:1.4;color:#8e9aad}
#sdBody .sdmade{display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;margin:10px 0 0;padding:9px 12px;border-radius:12px;background:rgba(63,210,127,.09);border:1px solid rgba(63,210,127,.32);font-size:13.5px;color:#e3e1db}#sdBody .sdmade b{color:#fff;font-weight:700;overflow-wrap:anywhere}#sdBody .sdmade span{flex:1 1 220px}
#sdBody .sdmadebtn{display:inline-flex;align-items:center;min-height:36px;padding:6px 14px;border-radius:10px;border:1px solid rgba(212,175,55,.5);color:#ffffff;font-weight:800;text-decoration:none}
#sdBody .sdacts{grid-template-columns:1fr;gap:8px;margin:10px 0 4px}
@media (min-width:900px){#sdBody .sdacts{grid-template-columns:repeat(2,minmax(0,1fr))}}
#sdBody .sdacts .sdstat{grid-template-columns:46px minmax(0,1fr) auto;column-gap:12px;row-gap:1px;padding:9px 12px 9px 9px;border-radius:14px;border:1px solid rgba(255,255,255,.1);background:#111110;color:#f4f3f0;box-shadow:none}
#sdBody .sdacts .sdstat b{display:grid;place-items:center;width:46px;height:46px;border-radius:12px;font-size:24px;font-weight:900;color:#fff;background:linear-gradient(155deg,color-mix(in srgb,var(--v) 88%,#fff),var(--v) 55%,color-mix(in srgb,var(--v) 62%,#000))}
#sdBody .sdacts .sdstat.sd-amber b{color:#080707}
#sdBody .sdacts .sdstat span{font-size:15.5px;font-weight:850;color:#fff;line-height:1.2}
#sdBody .sdacts .sdstat small{font-size:12.5px;line-height:1.3;color:#c5bfb1;opacity:1}
#sdBody .sdacts .sdstat .sdgo{padding:6px 11px;font-size:12px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.14);color:#ffffff}
#sdBody .sdacts .sdstat[aria-pressed="true"]{outline:none;border-color:var(--v);background:color-mix(in srgb,var(--v) 15%,#111110)}
#sdBody .sdacts .sdstat[aria-pressed="true"] .sdgo{background:var(--v);border-color:transparent;color:#131211}
@media (max-width:620px){#sdBody .sdacts .sdstat{grid-template-columns:42px minmax(0,1fr) auto;column-gap:10px;padding:8px 10px 8px 8px}#sdBody .sdacts .sdstat b{width:42px;height:42px;font-size:22px}#sdBody .sdacts .sdstat span{font-size:15px}#sdBody .sdacts .sdstat small{font-size:12px}
  #sdBody .sdgroup{padding:9px 9px 10px}#sdBody .sdgroup b{font-size:14.5px}#sdBody .sdgroup span{font-size:11.5px}#sdBody .sdpdf{width:100%}#sdBody .sdreport small{flex-basis:100%}}
#sdBody .sdquiets{margin:10px 0 0}
#sdBody .sdlisthead{margin:16px 2px 8px}
#sdBody .sdlist{align-items:start}
#sdBody .sdkey{margin:0 2px 10px;font-size:13px;color:#b7b0a0;line-height:1.4}#sdBody .sdkey b{color:#ffffff}
#sdBody .sdfound{margin:8px 0 0;padding:9px 12px;border-radius:10px;font-size:13.5px;line-height:1.45;color:#f1efec;background:rgba(238,231,211,.10);border:1px solid rgba(238,231,211,.35)}#sdBody .sdfound b{color:#eee7d3}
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
#sdBody details.sdfold>summary::after{content:"";flex:none;width:8px;height:8px;margin:0 2px 3px 2px;border-right:2px solid #b3ab9a;border-bottom:2px solid #b3ab9a;transform:rotate(45deg)}
#sdBody details.sdfold[open]>summary::after{transform:rotate(225deg);margin-bottom:-3px}
#sdBody details.sdfold{border-left:4px solid var(--v)}
#sdBody .sdsum{display:flex;flex-direction:column;align-items:flex-end;gap:1px;flex:none;text-align:right}
#sdBody .sdsum b{display:block;font-size:13px;font-weight:800;color:#8ff0b8}
#sdBody .sd-grey .sdsum b,#sdBody .sdsum b.shop{color:#c0baac}
#sdBody .sdsum small{font-size:11.5px;color:#b3ab9a;opacity:1}#sdBody .sdsum small.low{color:#ffc23d}
#sdBody .sdfoldbar{display:flex;justify-content:flex-end;padding:2px 14px 10px}
.sdlist{display:grid;gap:10px}
@media (min-width:900px){.sdlist{grid-template-columns:1fr 1fr}}
.sdunit{border-radius:14px;background:var(--cos-card,#131211);box-shadow:var(--cos-card-edge);padding:12px 14px;border-left:6px solid #5b6474}
.sdunit.sd-red{border-left-color:#e5484d}.sdunit.sd-amber{border-left-color:#f5b33a}.sdunit.sd-green{border-left-color:#2fb867}
.sdhead{display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:6px}
.sdhead b{font-size:16px;display:block}.sdhead small{opacity:.75;font-size:12px}
.sdopen{padding:7px 12px;border-radius:999px;border:1px solid var(--cos-lux-soft,#555);background:transparent;color:var(--cos-lux-strong,#ffffff);font:inherit;font-size:13px;cursor:pointer;white-space:nowrap}
.sdcam{display:grid;grid-template-columns:auto 1fr;gap:4px 10px;align-items:center;padding:8px 0;border-top:1px solid var(--cos-hair,rgba(255,255,255,.07))}
.sdtxt b{display:block;font-size:14px}.sdtxt span{font-size:13px;opacity:.85}
.sdpill{padding:4px 9px;border-radius:999px;font-size:11px;font-weight:800;letter-spacing:.02em;text-transform:uppercase;white-space:nowrap}
.sdpill.sd-red{background:#e5484d;color:#fff}.sdpill.sd-amber{background:#f5b33a;color:#080707}.sdpill.sd-grey{background:#5b6474;color:#fff}.droplist{display:grid;gap:10px}.droprow{padding:10px 12px;border-radius:12px;background:#11110f;border:1px solid #201f1d}.drophead{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline}.drophead span{color:#b7b0a0;font-size:13px}.dropvid{width:100%;max-height:60vh;margin-top:8px;border-radius:10px;background:#000}.dropparts{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}.droppart{min-height:36px;padding:6px 14px}.droppart.on{background:rgba(212,175,55,.22);border-color:rgba(212,175,55,.6);color:#ffffff}.dnclip{margin-top:8px;padding:8px 12px;border-radius:10px;border:1px solid rgba(212,175,55,.45);background:rgba(212,175,55,.12);color:#ffffff;font:inherit;font-weight:700;cursor:pointer;text-align:left}.schlist.one{grid-template-columns:1fr}.schpill{font-size:12px;font-weight:800;padding:3px 9px;border-radius:999px;background:#1a1917;color:#dedbd3;white-space:nowrap}.sch-match .schpill{background:#14532d;color:#bbf7d0}.schrow.sch-match{--v:#3fd27f}.schrow.sch-unlinked{--v:#7a8496}#cardSched .fl.bad{color:#ff8f93}
.schlist{display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:10px;margin:10px 0}
.schrow{border-radius:12px;padding:12px 14px;background:#11110f;border:1px solid #201f1d;border-left:5px solid var(--v,#7a8496)}.schrow.sch-gap{--v:#ff5d63}.schrow.sch-extra{--v:#eee7d3}
.schhead{display:flex;align-items:center;gap:10px}.schhead>div{flex:1;min-width:0}.schhead b{display:block}.schhead small{color:#b7b0a0;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.schmin{font-weight:800;color:var(--v);font-size:14px;overflow-wrap:anywhere}.schtimes{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;min-height:min-content}.schtimes span{font-size:12px;padding:3px 8px;border-radius:999px;background:#1a1917;color:#eae8e3;max-width:100%;overflow-wrap:anywhere}.schrow .sdtodo{position:static;clear:both;margin-top:12px}.schrow{display:flex;flex-direction:column;min-width:0}.sched .sch-meta{font-size:13px;color:#d1ccc1;padding:0 12px}
@media (max-width:620px){.schlist{grid-template-columns:1fr}.schhead{flex-wrap:wrap}.schhead>div{flex-basis:100%}}.sdpill.sd-offline{background:#e8652a;color:#fff}.sdpill.sd-login{background:#eee7d3;color:#fff}.sdpill.sd-green{background:#2fb867;color:#062012}
.sdbar{grid-column:1 / -1;position:relative;height:8px;border-radius:99px;background:rgba(255,255,255,.08);margin-top:2px}
.sdbar i{position:absolute;left:0;top:0;bottom:0;border-radius:99px;background:linear-gradient(90deg,#eee7d3,#f2d680)}
.sdbar em{position:absolute;right:0;top:-18px;font-size:11px;font-style:normal;opacity:.7}
#tabSd.alert{color:#fff;background:#a3171c}
.sdcards{margin:0 0 12px;border-radius:14px;background:var(--cos-card,#131211);box-shadow:var(--cos-card-edge);padding:4px 14px}
.sdcards>summary{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;padding:10px 0;cursor:pointer;list-style:none}.sdcards>summary::-webkit-details-marker{display:none}
.sdcards>summary::after{content:"Show";margin-left:auto;font-size:12px;color:var(--cos-lux,#f2d680)}.sdcards[open]>summary::after{content:"Hide"}
.cdtitle{display:flex;align-items:center;gap:8px;font-weight:800;font-size:16px;color:var(--cos-lux-strong,#ffffff)}
.cdchips{display:flex;flex-wrap:wrap;gap:6px}.cdchip{display:inline-flex;align-items:baseline;gap:5px;padding:4px 10px;border-radius:999px;background:rgba(212,175,55,.12);border:1px solid rgba(212,175,55,.35);color:#f4f3f0;font-size:13px;white-space:nowrap}
.cdchip b{font-size:15px;color:#fff}.cdchip.mute{background:#1c1b19;border-color:#201f1d;color:#b7b0a0}
.cdmodels{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:8px;margin:6px 0 12px}
.cdmodel{padding:10px 12px;border-radius:12px;background:#11110f;border:1px solid #201f1d}.cdmhead{display:flex;justify-content:space-between;gap:8px;margin-bottom:6px}.cdmhead small{color:#b7b0a0}
.cdsmall{margin:0 0 12px}.cdsmall h4{margin:4px 0 8px;font-size:14px;color:var(--cos-lux-strong,#ffffff)}
.cdsite{padding:8px 0;border-top:1px solid var(--cos-hair,rgba(255,255,255,.07))}.cdsite>b{display:block;margin-bottom:4px}
.cdunit{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;padding:3px 0}.cdunit span{font-size:13px;color:#dedbd3}
@media (max-width:620px){.sdcards{padding:4px 10px}.cdmodels{grid-template-columns:1fr}.cdchip{font-size:12px}}
`;
const SHELL = "<div class=\"cosb\" id=\"cosb\"><header class=\"top\"><div class=\"wrap\">\n  <span class=\"topbtns\"><button class=\"tvgo\" id=\"tvGo\" type=\"button\">TV board</button><button class=\"refresh\" id=\"refresh\" type=\"button\">Refresh</button></span>\n</div></header>\n<div class=\"asof\" id=\"asof\"><div class=\"wrap\"><span id=\"asofMain\">Loading the camera reading…</span><span id=\"asofSub\"></span></div></div>\n\n<main class=\"wrap\">\n  <div class=\"tabs\" role=\"tablist\">\n    <button class=\"tab\" role=\"tab\" id=\"tabBoard\" aria-selected=\"true\" type=\"button\">Board</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabShelf\" aria-selected=\"false\" type=\"button\" aria-label=\"Shelf stock\" hidden>Shelf</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabInvestigations\" aria-selected=\"false\" aria-controls=\"viewInvestigations\" type=\"button\" hidden>Investigate</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabSites\" aria-selected=\"false\" type=\"button\">Sites</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabMap\" aria-selected=\"false\" type=\"button\">Map</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabCams\" aria-selected=\"false\" type=\"button\">Cameras</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabDown\" aria-selected=\"false\" type=\"button\" aria-label=\"Down alerts\" hidden>Alerts</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabWall\" aria-selected=\"false\" type=\"button\" aria-label=\"Video wall\" hidden>Wall</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabFoot\" aria-selected=\"false\" type=\"button\" aria-label=\"Footage requests\" hidden>Footage</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabMotion\" aria-selected=\"false\" type=\"button\" aria-label=\"Motion\" hidden>Motion</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabSd\" aria-selected=\"false\" type=\"button\" aria-label=\"SD cards\" hidden>SD cards</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabSched\" aria-selected=\"false\" type=\"button\" aria-label=\"Watchful schedules\" hidden>Schedules</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabTech\" aria-selected=\"false\" type=\"button\">Tech check</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabManager\" aria-selected=\"false\" type=\"button\" hidden>Manager</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabPunch\" aria-selected=\"false\" type=\"button\">Punch list</button>\n    <button class=\"tab\" role=\"tab\" id=\"tabActivity\" aria-selected=\"false\" type=\"button\">Changes</button>\n  </div>\n\n  <section id=\"viewBoard\">\n    <div id=\"boardMain\">\n    <div class=\"mode\" id=\"modeRow\"></div>\n    <div class=\"kpi\" id=\"kpi\">\n    <p class=\"provnote\" id=\"provNote\" hidden></p>\n    <div id=\"fieldHeadline\"></div>\n    <p class=\"fleet-health-label\">Camera units in the field</p>\n    <div class=\"tiles\" id=\"tiles\"></div>\n    <div class=\"shoprow\" id=\"shoprow\"></div>\n    </div>\n    <div id=\"boardList\">\n    <div class=\"controls\">\n      <input class=\"search\" id=\"q\" type=\"search\" placeholder=\"Find a unit, site, A# or IP\" autocomplete=\"off\" aria-label=\"Find a unit, site, A number or IP\">\n      <div class=\"chips\" id=\"fam\"></div>\n    </div>\n    <div class=\"count\" id=\"count\"></div>\n    <div class=\"list\" id=\"list\"></div>\n    <div class=\"screens\" id=\"screensRow\"><h3>Other COS screens</h3><div class=\"links\" id=\"screensLinks\"></div></div><ul class=\"foot\"><li>One unit counts once, however many cameras it has.</li><li>Field equipment is the mHelp equipment total, including stands and poles. The four camera counts cover camera units only; camera units with no current reading show Unknown.</li><li>A unit in the shop never counts as down.</li><li>A reading that is missing or too old shows Unknown, never Down.</li><li>Router checks are a reference only. A router online does not prove the cameras work.</li><li>Hand fixes made here are saved in COS with your name and the time. Nothing here changes mHelp, Star4Live or InHand.</li></ul>\n    </div>\n    </div>\n    <aside id=\"boardSide\" aria-label=\"Map of field units\" hidden></aside>\n  </section>\n\n  <section id=\"viewInvestigations\" role=\"tabpanel\" aria-labelledby=\"tabInvestigations\" hidden></section>\n\n  <section id=\"viewMap\" hidden>\n    <div id=\"mapBlock\">\n    <div class=\"chips\" id=\"mapChips\"></div>\n    <div class=\"chips\" id=\"mapGo\" style=\"margin-top:8px\"></div>\n    <div class=\"mapwrap\" id=\"mapWrap\">\n      <svg id=\"mapSvg\" role=\"img\" aria-label=\"Map of field units\"><g id=\"mapBase\"></g><g id=\"mapLabels\"></g><g id=\"mapPins\"></g></svg>\n      <div class=\"mapbtns\"><button type=\"button\" id=\"zin\" aria-label=\"Zoom in\">+</button><button type=\"button\" id=\"zout\" aria-label=\"Zoom out\">&minus;</button></div>\n      <div class=\"mapmsg\" id=\"mapMsg\" hidden></div>\n      <div class=\"mapsel\" id=\"mapSel\" hidden></div>\n    </div>\n    <p class=\"note\" id=\"mapNote\" style=\"margin-top:10px\"></p>\n    <div class=\"list\" id=\"mapList\"></div>\n    </div>\n  </section>\n\n  <section id=\"viewSites\" hidden>\n    <div id=\"sitesHead\"></div>\n    <div class=\"controls\"><input class=\"search\" id=\"siteQ\" type=\"search\" placeholder=\"Find a site or unit\" autocomplete=\"off\" aria-label=\"Find a site or unit\"><div class=\"chips\" id=\"siteChips\"></div></div>\n    <div class=\"count\" id=\"siteCount\"></div>\n    <div class=\"sitegrid\" id=\"siteList\"></div>\n    <p class=\"note\" id=\"siteNote\"></p>\n  </section>\n\n  <section id=\"viewCams\" hidden>\n    <div class=\"controls\"><input class=\"search\" id=\"camQ\" type=\"search\" placeholder=\"Find a camera, unit, site or IP\" autocomplete=\"off\" aria-label=\"Find a camera, unit, site or IP\"><div class=\"chips\" id=\"camChips\"></div></div>\n    <div class=\"count\" id=\"camCount\"></div>\n    <div class=\"list\" id=\"camList\"></div>\n    <p class=\"note\" id=\"camNote\"></p>\n  </section>\n\n  <section id=\"viewDown\" hidden>\n    <div id=\"dnBody\"><p class=\"note\">Loading the down alerts…</p></div>\n  </section>\n\n  <section id=\"viewWall\" hidden>\n    <div id=\"wallBody\"><p class=\"note\">Loading the video wall…</p></div>\n  </section>\n\n  <section id=\"viewFoot\" hidden>\n    <div id=\"footBody\" class=\"desk\"><p class=\"note\">Loading footage requests…</p></div>\n  </section>\n\n  <section id=\"viewMotion\" hidden>\n    <div id=\"motBody\" class=\"desk\"><p class=\"note\">Loading motion…</p></div>\n  </section>\n\n  <section id=\"viewSd\" hidden>\n    <div id=\"sdBody\"><p class=\"note\">Loading the SD card report…</p></div>\n  </section>\n\n  <section id=\"viewSched\" hidden>\n    <div id=\"schedBody\"><p class=\"note\">Loading the Watchful schedules…</p></div>\n  </section>\n\n  <section id=\"viewTech\" hidden>\n    <div id=\"techForm\"></div>\n    <div id=\"techList\"></div>\n  </section>\n\n  <section id=\"viewManager\" hidden>\n    <div id=\"mgToday\"></div>\n    <div id=\"mgNow\"></div>\n    <div id=\"mgShelf\"></div>\n    <div id=\"mgRestart\"></div>\n    <div id=\"mgChecks\"></div>\n    <div id=\"mgTrucks\"></div>\n    <div id=\"mgStd\"></div>\n    <div id=\"mgGap\"></div>\n    <div id=\"mgVen\"></div>\n    <div id=\"mgSim\"></div>\n    <div id=\"mgX\"></div>\n    <div id=\"mgTools\"></div>\n  </section>\n\n  <section id=\"viewShelf\" hidden>\n    <div id=\"shelfBody\"><p class=\"note\">Reading the shelf…</p></div>\n  </section>\n\n  <section id=\"viewPunch\" hidden>\n    <div class=\"box\" id=\"punchTop\"><p class=\"note\">Loading the mHelp list…</p></div>\n    <div class=\"chips\" id=\"punchChips\" style=\"margin-top:12px\"></div>\n    <div class=\"count\" id=\"punchCount\"></div>\n    <div class=\"list\" id=\"punchList\"></div>\n  </section>\n\n  <section id=\"viewActivity\" hidden>\n    <p class=\"note\" id=\"actNote\">Every change made by hand on this board, newest first.</p>\n    <div class=\"controls\" id=\"actControls\" hidden><input class=\"search\" id=\"actQ\" type=\"search\" placeholder=\"Find a unit, person or value\" autocomplete=\"off\" aria-label=\"Find a change by unit, person or value\"><div class=\"chips\" id=\"actKinds\"></div><div class=\"chips\" id=\"actPeople\"></div></div>\n    <div class=\"count\" id=\"actCount\"></div>\n    <ul class=\"hist\" id=\"activity\"></ul>\n  </section>\n</main>\n\n<section id=\"viewTv\" hidden><header class=\"tvtop\"><div class=\"logo\"><span class=\"mk\" aria-hidden=\"true\"><i></i></span><div><h1>COS Board</h1><div class=\"eyebrow\">Cameras Onsite</div></div></div><div class=\"tvread\" id=\"tvRead\" role=\"status\">Loading the camera reading…</div><div class=\"tvclock\"><b id=\"tvClock\"></b><span id=\"tvDate\"></span></div><button type=\"button\" class=\"tvx\" id=\"tvExitTop\">Exit TV</button></header><div class=\"tvgrid\" id=\"tvGrid\"><div class=\"tvleft\" id=\"tvKpi\"><div class=\"tvtiles\" id=\"tvTiles\"></div><div class=\"tvminis\" id=\"tvMinis\"></div><div class=\"tvhead\" id=\"tvHead\"></div><div class=\"tvlist\" id=\"tvList\"></div></div><div class=\"tvright\" id=\"tvRight\"><div class=\"tvmaptitle\" id=\"tvMapTitle\"></div><div class=\"tvmap\" id=\"tvMap\"></div><div class=\"tvday\" id=\"tvDay\" hidden></div></div></div><div class=\"tvwall\" id=\"tvWall\" hidden></div><footer class=\"tvfoot\"><span id=\"tvNote\"></span><span class=\"tvscr\" id=\"tvScr\"></span><span class=\"tvbtns\"><button type=\"button\" id=\"tvScreens\">Screens</button><button type=\"button\" id=\"tvRefresh\">Refresh</button><button type=\"button\" id=\"tvFull\">Full screen</button><button type=\"button\" id=\"tvExit\">Exit TV</button></span></footer><div class=\"tvset\" id=\"tvSet\" hidden></div></section><div class=\"sheet\" id=\"sheet\" role=\"dialog\" aria-modal=\"true\" aria-labelledby=\"pname\"><div class=\"panel\" id=\"panel\"></div></div>\n<div class=\"toast\" id=\"toast\" role=\"status\" aria-live=\"polite\"></div></div>";
/* A shadow root can be attached to an element only once, so a host that is mounted again gets its first root back. */
const ROOTS = new WeakMap();
/* Scroll watch per shadow root, so a board mounted again does not stack listeners. */
const HANDS = new WeakMap();
const HAND_STILL_MS = 800;

export function mountCosBoard(host, hooks){
/* Closed, so a page-wide lookup anywhere else in COS can never match a board element by accident. */
let root = ROOTS.get(host);
if(!root){ root = host.attachShadow({mode:'closed'}); ROOTS.set(host, root); }
root.replaceChildren();
/* James, 30 Dec 2026 (screen recording, phone and desk): "This is always happening with my screens when I scroll". A
   background read redrew the open card and the list in the middle of his scroll, and putting the scroll back fought the
   finger and the phone's glide, so the page jumped. While a person is scrolling (wheel, finger, or the glide after it),
   a background redraw waits until the page has been still for a moment. A tap or a button still redraws at once. */
const HAND = HANDS.get(root) || (()=>{ const st={at:-Infinity}; HANDS.set(root,st);
  const mark=()=>{ st.at=performance.now(); };
  root.addEventListener("wheel",mark,{capture:true,passive:true});
  root.addEventListener("touchmove",mark,{capture:true,passive:true});
  // A tap ends the scroll: what it asks for (open a unit, a chip, a button) draws at once.
  root.addEventListener("click",()=>{ st.at=-Infinity; },{capture:true,passive:true});
  root.addEventListener("scroll",()=>{ if(performance.now()-st.at<HAND_STILL_MS) mark(); },{capture:true,passive:true});
  return st; })();
const scrolling=()=>performance.now()-HAND.at<HAND_STILL_MS;
const waits=new Map();
/* Runs fn once the page has been still; a second wait for the same job replaces the first. True when it had to wait. */
function whenStill(job, fn){
  if(!scrolling()) return false;
  if(!waits.has(job)) waits.set(job, setTimeout(function go(){ if(scrolling()){ waits.set(job, setTimeout(go, HAND_STILL_MS)); return; } waits.delete(job); fn(); }, HAND_STILL_MS));
  return true;
}
/* The wall screen's Screens panel and its "Screen 2 of 4" line. Chrome only: no status colour is set here. */
const TV_SCREENS_CSS = `
.tvscr{color:var(--tx2);font-weight:650;white-space:nowrap}
/* Today's schedule. Champagne and graphite only: gold marks the time now, never a camera status. */
.cosb.tv .tvtech{position:relative;overflow:hidden;display:grid;gap:clamp(3px,.6vh,10px);background:var(--cos-card);border:1px solid var(--cos-hair);border-radius:clamp(14px,1.8vh,26px);
  box-shadow:var(--cos-card-edge);padding:clamp(8px,1.15vh,20px) clamp(16px,1.4vw,32px)}
.cosb.tv .tvtech::before{content:"";position:absolute;inset:0 auto 0 0;width:clamp(4px,.4vw,8px);background:var(--cos-lux-soft)}
.cosb.tv .tvtech.on{border-color:var(--cos-lux-soft);background:linear-gradient(110deg,rgba(212,175,55,.13),rgba(212,175,55,.02) 60%),var(--cos-card-flat);box-shadow:0 0 0 1px rgba(212,175,55,.16),0 12px 36px rgba(0,0,0,.35)}
.cosb.tv .tvtech.on::before{background:var(--cos-gold-button) #d4af37}
.cosb.tv .tvthead{display:flex;align-items:baseline;gap:.8em;min-width:0}
.cosb.tv .tvtname{font-family:var(--display);font-weight:800;font-size:clamp(18px,2.9vh,46px);letter-spacing:-.01em;color:var(--cos-ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cosb.tv .tvtcount{margin-left:auto;flex:none;font-size:clamp(11px,1.55vh,22px);color:var(--cos-mute);letter-spacing:.04em}
.cosb.tv .tvtcount b{font-family:var(--display);font-weight:800;font-size:1.35em;color:var(--cos-lux)}
.cosb.tv .tvtnow{display:grid;gap:clamp(2px,.35vh,6px);padding:clamp(5px,.8vh,14px) clamp(10px,1vw,20px);border-radius:clamp(10px,1.3vh,18px);background:rgba(255,255,255,.025);border:1px solid var(--cos-hair)}
.cosb.tv .tvtech.on .tvtnow{border-color:rgba(212,175,55,.28);background:rgba(212,175,55,.06)}
.cosb.tv .tvtlab{display:flex;align-items:center;gap:.8em;font-size:clamp(10px,1.35vh,20px)}
.cosb.tv .tvtlab b{font-weight:800;letter-spacing:.14em;text-transform:uppercase;padding:.3em .85em;border-radius:999px;background:var(--cos-gold-button) #d4af37;color:var(--cos-gold-button-ink)}
.cosb.tv .tvtnow.idle .tvtlab b{background:transparent;color:var(--cos-mute);border:1px solid var(--cos-hair);letter-spacing:.1em}
.cosb.tv .tvtlab span{color:var(--cos-lux-strong);font-weight:750;letter-spacing:.04em}
.cosb.tv .tvtwhere{font-size:clamp(14px,2.1vh,33px);color:var(--cos-ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.cosb.tv .tvtwhere em{font-style:normal;font-weight:800;color:var(--cos-lux)}
.cosb.tv .tvtplace{color:var(--cos-mute)}
.cosb.tv .tvtwhat{font-size:clamp(12px,1.7vh,26px);color:var(--cos-mute);line-height:1.25;display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden}
.cosb.tv .tvtbar{height:clamp(4px,.55vh,8px);border-radius:999px;background:rgba(255,255,255,.07);overflow:hidden;margin-top:.2em}
.cosb.tv .tvtbar i{display:block;height:100%;border-radius:inherit;background:var(--cos-gold-button) #d4af37;box-shadow:0 0 12px rgba(212,175,55,.5)}
.cosb.tv .tvtnext{display:flex;align-items:baseline;gap:.7em;min-width:0;font-size:clamp(12px,1.7vh,26px);color:var(--cos-ink)}
.cosb.tv .tvtnext b{flex:none;font-size:.72em;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:var(--cos-mute)}
.cosb.tv .tvtnext .tvtwhen{flex:none;font-weight:800;color:var(--cos-lux-strong)}
.cosb.tv .tvtnext .tvtwhere{font-size:1em}
.cosb.tv .tvtnote{font-size:clamp(11px,1.6vh,23px);color:var(--cos-lux-strong);font-style:italic}
.cosb.tv .tvday{min-height:0;display:grid;grid-template-rows:auto auto minmax(0,1fr) auto;gap:clamp(6px,1vh,14px);
  background:radial-gradient(120% 80% at 100% 0%,rgba(212,175,55,.07),transparent 55%),linear-gradient(180deg,#11110f,#0c0c0b);
  border:1px solid rgba(212,175,55,.16);border-radius:clamp(18px,2.2vh,30px);box-shadow:inset 0 1px 0 rgba(255,255,255,.04),0 18px 50px rgba(0,0,0,.35);
  padding:clamp(16px,2.2vh,36px) clamp(16px,1.5vw,34px) clamp(14px,2vh,30px);--lab:clamp(120px,10.5vw,240px);--g:clamp(12px,1.1vw,26px)}
.cosb.tv .tvday[hidden],.cosb.tv .tvmap[hidden]{display:none}
.cosb.tv .tvdhead,.cosb.tv .tvdlane{display:grid;grid-template-columns:var(--lab) minmax(0,1fr);gap:var(--g);align-items:stretch}
.cosb.tv .tvdhead{align-items:end;padding-bottom:clamp(4px,.6vh,10px);border-bottom:1px solid rgba(212,175,55,.14)}
.cosb.tv .tvdticks{position:relative;height:1.7em;font-size:clamp(11px,1.55vh,23px)}
.cosb.tv .tvdtick{position:absolute;bottom:0;transform:translateX(-50%);color:var(--cos-mute);font-weight:650;letter-spacing:.08em;font-variant-numeric:tabular-nums}
.cosb.tv .tvdlanes{position:relative;display:grid;grid-template-rows:repeat(var(--lanes,2),minmax(0,1fr));gap:clamp(10px,1.4vh,20px);min-height:0}
.cosb.tv .tvdwho{display:flex;align-items:center;gap:clamp(8px,.8vw,16px);min-width:0}
.cosb.tv .tvdmark{flex:none;display:grid;place-items:center;width:clamp(34px,4.6vh,64px);height:clamp(34px,4.6vh,64px);border-radius:50%;
  font-family:var(--display);font-weight:800;font-size:clamp(12px,1.7vh,24px);letter-spacing:.04em;color:var(--cos-lux-strong);
  background:radial-gradient(circle at 30% 25%,rgba(212,175,55,.22),rgba(212,175,55,.04));border:1px solid rgba(212,175,55,.45);box-shadow:0 0 0 4px rgba(212,175,55,.05)}
.cosb.tv .tvdwhotxt{min-width:0}
.cosb.tv .tvdname{white-space:pre-line;font-family:var(--display);font-weight:800;font-size:clamp(14px,2.1vh,31px);line-height:1.08;color:var(--cos-ink);overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.cosb.tv .tvdsub{font-size:clamp(10px,1.35vh,19px);color:var(--cos-mute);letter-spacing:.06em;margin-top:.2em}
.cosb.tv .tvdtrack{position:relative;height:100%;box-sizing:border-box;border-radius:clamp(12px,1.6vh,22px);
  background:repeating-linear-gradient(90deg,rgba(255,255,255,.055) 0,rgba(255,255,255,.055) 1px,transparent 1px,transparent calc(100%/var(--hrs,11))),
    repeating-linear-gradient(90deg,rgba(255,255,255,.018) 0,rgba(255,255,255,.018) calc(100%/var(--hrs,11)),transparent calc(100%/var(--hrs,11)),transparent calc(200%/var(--hrs,11)));
  box-shadow:inset 0 0 0 1px rgba(255,255,255,.05)}
.cosb.tv .tvdpast{position:absolute;top:0;bottom:0;left:calc(var(--lab) + var(--g));right:0;pointer-events:none;z-index:1}
.cosb.tv .tvdpast::before{content:"";position:absolute;top:0;bottom:0;left:0;width:var(--x);background:linear-gradient(90deg,rgba(5,5,5,.05),rgba(5,5,5,.32));border-radius:clamp(12px,1.6vh,22px) 0 0 clamp(12px,1.6vh,22px)}
.cosb.tv .tvdjob{position:absolute;min-width:6px;box-sizing:border-box;border-radius:clamp(10px,1.3vh,18px);overflow:hidden;display:flex;flex-direction:column;justify-content:flex-start;
  padding:.65em .8em .65em 1em;color:var(--cos-ink);font-size:clamp(11px,1.6vh,23px);line-height:1.2;z-index:2;container-type:inline-size;
  background:linear-gradient(180deg,rgba(29,28,26,.96),rgba(19,18,17,.96));border:1px solid rgba(212,175,55,.22);box-shadow:0 6px 18px rgba(0,0,0,.3)}
.cosb.tv .tvdjob::before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:var(--cos-lux-soft)}
.cosb.tv .tvdjob b{font-family:var(--display);font-weight:800;font-size:1.05em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cosb.tv .tvdjob span{color:var(--cos-lux);font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:.82em;letter-spacing:.02em;margin-top:.2em}
.cosb.tv .tvdjob em{font-style:italic;color:var(--cos-mute);font-size:.82em;margin-top:.45em;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;white-space:normal}
.cosb.tv .tvdjob.st-now{background:linear-gradient(160deg,#f1dcab,#f2d680 55%,#a88420);color:var(--cos-gold-button-ink);border-color:transparent;box-shadow:0 10px 30px rgba(212,175,55,.28),inset 0 1px 0 rgba(255,255,255,.5)}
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
.cosb.tv .tvdnow::before{content:"";position:absolute;top:-6px;bottom:0;left:var(--x);width:2px;margin-left:-1px;background:linear-gradient(180deg,#f1dcab,rgba(212,175,55,.15));box-shadow:0 0 16px rgba(212,175,55,.6)}
.cosb.tv .tvdnow::after{content:"";position:absolute;top:-10px;left:var(--x);width:10px;height:10px;margin-left:-5px;border-radius:50%;background:#f1dcab;box-shadow:0 0 0 4px rgba(212,175,55,.2),0 0 14px rgba(212,175,55,.7)}
.cosb.tv .tvdnowrow{display:grid;grid-template-columns:var(--lab) minmax(0,1fr);gap:var(--g);height:clamp(20px,2.8vh,38px)}
.cosb.tv .tvdnowlab{position:relative}
.cosb.tv .tvdnowlab span{position:absolute;top:0;transform:translateX(-50%);z-index:4;background:var(--cos-gold-button) #d4af37;color:var(--cos-gold-button-ink);font-weight:800;font-size:clamp(10px,1.4vh,20px);letter-spacing:.06em;padding:.25em .8em;border-radius:999px;white-space:nowrap;box-shadow:0 4px 14px rgba(212,175,55,.3)}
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
.dncard.t-bad{--c:var(--down)}.dncard.t-warn{--c:var(--warn)}.dncard.t-info{--c:#988e76}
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
.diag .cmgo{display:block;width:100%;margin-top:12px;min-height:50px;border:0;border-radius:12px;font:inherit;font-weight:800;font-size:16px;cursor:pointer;color:var(--cos-gold-button-ink,#fff);background:var(--cos-gold-button,linear-gradient(180deg,#f2d680,#d4af37 55%,#a88420)) #d4af37}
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
#inventoryBar button{border:1px solid #61573e;border-radius:9px;min-height:42px;padding:7px 12px;font:inherit;cursor:pointer}
#inventoryBar #forceInventory{background:var(--cos-gold-button,#f2d680);color:var(--cos-gold-button-ink,#ffffff);border-color:rgba(238,231,211,.5);font-weight:800}
#inventoryBar #inventoryReview{color:#ffda90;background:#1a1917;border-color:#86683a}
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
.cosb:not(.tv) #kpi .fleet-health-label{grid-column:1/-1;order:-1;margin:0;color:#dddad3;font-size:13px}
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
  grid-template-rows:auto auto minmax(320px,1fr);gap:8px 16px;overflow-y:auto
}
.cosb.wide:not(.tv) #boardSide{width:auto;min-width:0;min-height:0}
.cosb.wide:not(.tv) #boardSide #mapGo{flex-wrap:wrap;overflow:visible}
.cosb.wide:not(.tv) #boardSide .mapwrap{max-width:100%;align-self:center}
.cosb.wide:not(.tv) #boardList .controls{flex-wrap:wrap;gap:6px 10px;padding-top:2px}
.cosb.wide:not(.tv) #boardList #fam{max-width:100%;flex-wrap:wrap}
.cosb.wide:not(.tv) #boardList .search{flex:1 1 208px;min-width:0}
.cosb.wide:not(.tv) #boardList #list .row .name{font-weight:820}
.cosb.wide:not(.tv) #boardList #list .row .sub{color:#dddad3}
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
.cosb.wide:not(.tv) .top .tabs{flex:1 1 0;min-width:min(520px,100%)}
.cosb.wide:not(.tv) .top .tab{white-space:nowrap;min-width:0}
.cosb.wide:not(.tv) .top .topbtns{display:inline-flex;align-items:center;gap:8px;margin-left:auto;flex:0 0 auto;align-self:center;padding-left:12px;border-left:1px solid var(--cos-lux-soft,#3a3425)}
.cosb.wide:not(.tv) .top .topbtns .tvgo,.cosb.wide:not(.tv) .top .topbtns #fwActivity{padding:7px 12px;font-size:13px}
@media (max-height:560px){
  .cosb.wide:not(.tv) #viewBoard{overflow-y:auto;grid-template-rows:auto auto minmax(320px,1fr)}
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
:host{--stand:#eee7d3}
.s-stand{--c:var(--stand)}
.dot.s-stand,.chip .dot.s-stand{border-radius:2px}
.pin circle.standpin{stroke:#070706;stroke-width:2}
.pin circle.standbadge{fill:var(--stand);stroke:#070706;stroke-width:1.5}
`;
/* Truck inventory after the 23 Dec 2026 restart: before, counted, now, side by side on a desk and stacked on a phone. */
const RESTART_CSS = `
#mgRestartBox .rstruck{margin:12px 0 0}
#mgRestartBox .rstruck>h4{margin:0 0 8px;font-size:17px;color:var(--cos-lux-strong,#ffffff)}
#mgRestartBox .rscols{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:10px;margin-top:10px}
#mgRestartBox .rscol{border:1px solid var(--line);border-radius:12px;padding:10px 12px;background:rgba(255,255,255,.02);min-width:0}
#mgRestartBox .rscol h5{margin:0 0 6px;font-size:12.5px;letter-spacing:.06em;text-transform:uppercase;color:var(--tx2)}
#mgRestartBox .rscol ul{list-style:none;margin:0;padding:0}
#mgRestartBox .rscol li{padding:5px 0;border-top:1px solid var(--line);font-size:15px;overflow-wrap:anywhere}
#mgRestartBox .rscol li:first-child{border-top:0}
#mgRestartBox .rscol li b{font-weight:800}
#mgRestartBox .rscol li small{display:block;font-size:12.5px;color:var(--tx2)}
#mgRestartBox .rscol li.rsflag small{color:var(--warn)}
#mgRestartBox .rscol p{margin:6px 0 0;font-size:14px;color:var(--tx2);overflow-wrap:anywhere}
#mgRestartBox .rsdiff{margin:10px 0 0;padding:0 0 0 18px;font-size:15px}
#mgRestartBox .rsdiff li{margin:3px 0}
#mgRestartBox .mgshots{margin:10px 0 0}
.cosb:not(.wide) #mgRestartBox .rstruck>.prow{flex-direction:column;align-items:stretch;gap:8px}
.cosb:not(.wide) #mgRestartBox .rstruck>.prow .links{justify-content:flex-start}
/* The first screen, then one record at a time under it. */
.cosb.wide #viewManager{display:block}
#mgToday{padding-top:14px}
#mgToday h2,#mgToday h3,#mgToday h4,#mgToday p{margin:0}
#mgToday .mt-hero{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:18px 20px;border-radius:18px;border:1px solid var(--line);background:linear-gradient(120deg,rgba(47,211,166,.16),transparent 60%),#131211}
#mgToday .mt-heroacts{display:flex;gap:10px;flex-wrap:wrap;justify-content:flex-end}
#mgToday .mt-hero.act{background:linear-gradient(120deg,rgba(227,38,45,.24),transparent 60%),#131211}
#mgToday .mt-hero h2{font-size:clamp(24px,3.2vw,34px);line-height:1.1;font-weight:850;color:#fff}#mgToday .mt-hero p{margin-top:6px;color:var(--tx2);font-size:14px}
#mgToday .mt-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:12px 0}
#mgToday .mt-tile{display:flex;flex-direction:column;align-items:flex-start;gap:4px;min-height:92px;padding:14px 16px;border-radius:16px;border:1px solid var(--line);border-top:4px solid var(--tc,#d4af37);background:#131211;color:#fff;text-align:left;cursor:pointer;font:inherit}
#mgToday .mt-tile b{font-size:30px;line-height:1;font-weight:850;color:var(--tc,#fff)}#mgToday .mt-tile span{font-size:14.5px;line-height:1.25;font-weight:650}
#mgToday .t-bad{--tc:var(--down)}#mgToday .t-warn{--tc:var(--warn)}#mgToday .t-ok{--tc:var(--up)}#mgToday .t-info{--tc:#f2d680}
#mgToday .mt-tile:hover,#mgToday .mt-unit:hover,#mgToday .mt-recs button:hover{background:#1c1b19}#mgToday button:focus-visible{outline:3px solid #f2d680;outline-offset:2px}
#mgToday .mt-cols{display:grid;grid-template-columns:minmax(0,1fr);gap:18px;align-items:start}.cosb.wide #mgToday .mt-cols{grid-template-columns:minmax(0,8fr) minmax(300px,5fr)}
#mgToday section,#mgToday .mt-recs{min-width:0}#mgToday section>h3,#mgToday .mt-recs>h3{margin:6px 0 10px;font:800 19px/1.2 system-ui,Arial,sans-serif;letter-spacing:0;text-transform:none;color:#fff}
#mgToday .mt-row{display:flex;gap:16px;align-items:center;justify-content:space-between;margin:0 0 10px;padding:14px 16px;border-radius:14px;border:1px solid var(--line);border-left:6px solid var(--tc);background:#131211}
#mgToday .mt-main{min-width:0;flex:1}#mgToday .mt-row h4{font-size:18px;line-height:1.25;color:#fff}#mgToday .mt-detail{margin-top:4px;font-size:15px;line-height:1.4;overflow-wrap:anywhere}#mgToday .mt-todo{margin-top:6px;font-size:14px;color:var(--tx2)}
#mgToday .mt-row>.lk{flex:none;max-width:190px}
#mgToday .mt-units{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:8px;margin-top:10px}
#mgToday .mt-row.wide{flex-direction:column;align-items:stretch;gap:12px}#mgToday .mt-row.wide>.lk{align-self:flex-start}
#mgToday .mt-unit{display:block;padding:9px 12px;border-radius:10px;border:1px solid rgba(255,107,122,.4);background:#0c0c0b;color:#fff;text-align:left;font:inherit;cursor:pointer;min-width:0}
#mgToday .mt-unit b{display:block;font-size:15.5px}#mgToday .mt-unit span{display:block;font-size:13px;line-height:1.35;color:var(--tx2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* The Operations board (28 Dec 2026): every piece of work today, four columns, one owner, one next step, one time each. */
#mgToday .mt-ops{margin:6px 0 18px}#mgToday .mt-ops>header{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:8px 16px;margin:6px 0 10px}
#mgToday .mt-ops>header h3{margin:0;font:800 19px/1.2 system-ui,Arial,sans-serif;color:#fff}#mgToday .mt-ops>header p{font-size:14px;color:var(--tx2)}
#mgToday .mt-opstabs{display:none;gap:6px;margin:0 0 10px;overflow-x:auto}#mgToday .mt-opstabs button{flex:none;padding:8px 12px;border-radius:999px;border:1px solid var(--line);background:#131211;color:#fff;font:700 14px/1 system-ui,Arial,sans-serif;cursor:pointer}
#mgToday .mt-opstabs button[aria-pressed="true"]{background:#d4af37;border-color:#f2d680}
#mgToday .mt-opscols{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;align-items:start}
#mgToday .mt-opscol{min-width:0;padding:10px;border-radius:14px;border:1px solid var(--line);background:#0c0c0b}
#mgToday .mt-opscol>h4{display:flex;justify-content:space-between;gap:8px;margin:2px 2px 10px;font-size:16px;color:#fff}#mgToday .mt-opscol>h4 span{color:var(--tx2);font-weight:700}
#mgToday .mt-opscard{display:block;width:100%;margin:0 0 8px;padding:10px 12px;border-radius:12px;border:1px solid var(--line);border-left:5px solid var(--oc,#d4af37);background:#131211;color:#fff;text-align:left;font:inherit;cursor:pointer}
#mgToday .mt-opscard:hover{background:#1c1b19}#mgToday .mt-opscard.c-done{--oc:var(--up);opacity:.85}#mgToday .mt-opscard.late{--oc:var(--down)}#mgToday .mt-opscard.you{--oc:var(--warn)}
#mgToday .mt-opscard b{display:block;font-size:15px;line-height:1.3;overflow-wrap:anywhere}#mgToday .mt-opscard .o-next{display:block;margin-top:4px;font-size:13.5px;line-height:1.35;color:#f5f1e5;overflow-wrap:anywhere}
#mgToday .mt-opscard .o-meta{display:flex;flex-wrap:wrap;gap:4px 10px;margin-top:6px;font-size:12.5px;color:var(--tx2)}#mgToday .mt-opscard .o-who{font-weight:750;color:#fff}
#mgToday .mt-opscard .o-tag{padding:1px 7px;border-radius:999px;font-weight:750;font-size:11.5px}#mgToday .mt-opscard .o-late{background:rgba(227,38,45,.22);color:#ffb3b8}#mgToday .mt-opscard .o-you{background:rgba(237,194,123,.2);color:#edc27b}#mgToday .mt-opscard .o-cust{background:rgba(237,194,123,.16);color:#f3d79f}#mgToday .mt-opscard .o-unv,#mgToday .mt-opscard .o-old{background:rgba(242,214,128,.16);color:#eee7d3}
#mgToday .mt-opsempty{margin:4px 2px 8px;font-size:13.5px;color:var(--tx2)}#mgToday .mt-opsmore{margin:2px;font:700 13.5px/1.2 system-ui,Arial,sans-serif;color:#f2d680;background:none;border:0;cursor:pointer;padding:4px 0}
.cosb:not(.wide) #mgToday .mt-opstabs{display:flex}.cosb:not(.wide) #mgToday .mt-opscols{grid-template-columns:minmax(0,1fr)}.cosb:not(.wide) #mgToday .mt-opscol:not(.on){display:none}
#mgToday .mt-unread{padding:10px 14px;border-radius:12px;border:1px dashed var(--warn);color:var(--warn);font-size:14px}
#mgToday .mt-truck{margin:0 0 10px;padding:14px 16px;border-radius:14px;border:1px solid var(--line);border-top:4px solid var(--up);background:#131211}#mgToday .mt-truck.bad{border-top-color:var(--down)}
#mgToday .mt-who{display:flex;align-items:center;justify-content:space-between;gap:10px}#mgToday .mt-who h4{font-size:19px;color:#fff}
#mgToday .mt-truck dl{display:grid;grid-template-columns:auto minmax(0,1fr);gap:7px 14px;margin:12px 0 0;font-size:15px}#mgToday .mt-truck dt{white-space:nowrap;color:var(--tx2);font-weight:650}#mgToday .mt-truck dt::before{content:"";display:inline-block;width:9px;height:9px;margin-right:8px;border-radius:50%;background:var(--fc)}#mgToday .mt-truck dd{margin:0;overflow-wrap:anywhere}
#mgToday .f-ok{--fc:var(--up)}#mgToday .f-bad{--fc:var(--down)}#mgToday .f-warn{--fc:var(--warn)}#mgToday .f-none{--fc:var(--unk)}
#mgToday .mt-recs{margin-top:10px}#mgToday .mt-recs>div{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px}
#mgToday .mt-recs button{padding:12px 14px;border-radius:12px;border:1px solid rgba(212,175,55,.35);background:#131211;color:#fff;text-align:left;font:inherit;cursor:pointer}#mgToday .mt-recs b{display:block;font-size:15.5px}#mgToday .mt-recs small{font-size:13px;color:var(--tx2)}#mgToday .mt-recs button[aria-expanded=true]{border-color:#f2d680;background:#a88420}
#viewManager>div:not(#mgToday){scroll-margin-top:12px;margin-top:14px}
.cosb:not(.wide) #mgToday .mt-row{flex-direction:column;align-items:stretch}.cosb:not(.wide) #mgToday .mt-row>.lk{max-width:none}
#mgShelfBox .shshort{margin:6px 0 0;font-size:16px;color:var(--warn)}
#mgShelfBox .shcols{display:grid;gap:0;margin:14px 0;padding:0 10px;border-left:10px solid #896b1a;border-right:10px solid #896b1a;border-radius:6px}
#mgShelfBox .shcol{padding:14px 4px 12px;border-bottom:12px solid #d4af37;box-shadow:0 10px 16px -12px #000;min-width:0}#mgShelfBox .shcol:last-child{border-bottom:12px solid #433d2b}
#mgShelfBox .shrowunits{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px}#mgShelfBox .shnone{margin:4px 0;color:var(--tx2);font-size:15px}
#mgShelfBox h4{margin:0 0 8px;font-size:17px;color:#fff}#mgShelfBox h4 span{font-size:14px;white-space:nowrap}#mgShelfBox h4 .low{color:var(--warn)}#mgShelfBox h4 .full{color:var(--up)}
#mgShelfBox .shunit{display:flex;gap:10px;align-items:center;padding:10px;border:1px solid var(--line);border-radius:12px;background:#1c1b19}
#mgShelfBox .shunit b{font-size:16px}#mgShelfBox .shunit small{display:block;font-size:13px;color:var(--tx2);overflow-wrap:anywhere}
#mgShelfBox .shunit .mgshot{flex:none;width:64px;min-width:0;margin:0;padding:0;overflow:hidden}#mgShelfBox .shunit .mgshot img{width:64px;height:64px;object-fit:cover;border-radius:8px}#mgShelfBox .shunit .mgshot span{display:none}
#mgShelfBox h4{display:flex;align-items:center;gap:8px;flex-wrap:wrap}#mgShelfBox .shadd,#mgShelfBox .shgo{border:0;border-radius:10px;background:linear-gradient(180deg,#f2d680,#d4af37 55%,#a88420) #d4af37;color:#0a0a0a;font-family:inherit;font-size:15px;font-weight:800;padding:10px 14px;min-height:44px;cursor:pointer}#mgShelfBox .shadd{margin-left:auto}
#shText .shacts{display:flex;gap:10px;flex-wrap:wrap;margin-top:8px}#shText .shgo{border:0;border-radius:10px;background:linear-gradient(180deg,#f2d680,#d4af37 55%,#a88420) #d4af37;color:#0a0a0a;font-family:inherit;font-size:15px;font-weight:800;padding:10px 14px;min-height:44px;cursor:pointer}#shText .lk{min-height:44px}#mgShelfBox .shacts{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}#mgShelfBox .shacts button{min-height:44px;margin:0}
.shkinds{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:0 0 14px}
.shkind{display:grid;gap:2px;justify-items:start;text-align:left;min-height:88px;padding:12px;border:1px solid var(--line);border-left:5px solid var(--up);border-radius:14px;background:linear-gradient(160deg,#1c1b19,#131211);color:#fff;font-family:inherit;cursor:pointer}
.shkind.low{border-left-color:var(--warn)}.shkind b{font-size:30px;line-height:1.1}.shkind span{font-size:16px;font-weight:700}.shkind small{font-size:14px;color:var(--up)}.shkind.low small{color:var(--warn)}
.shkind:focus-visible{outline:2px solid #f2d680;outline-offset:2px}.cosb:not(.wide):not(.mid) .shkinds{grid-template-columns:repeat(2,minmax(0,1fr))}
#viewShelf #mgShelfBox .shcol{scroll-margin-top:12px}#shSentBox{margin-top:14px}.shrow{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:baseline;padding:10px 0;border-top:1px solid var(--line);font-size:16px}.shrow span{color:var(--tx2);font-size:15px}.shrow .ok{color:var(--up)}.shrow .low{color:var(--warn)}
.shread{margin:14px 0}
/* a phone keeps every open spot, on one row that slides sideways, so the next shelf is not a long scroll away */
.cosb:not(.wide):not(.mid) #mgShelfBox .shopen{grid-template-columns:none;grid-auto-flow:column;grid-auto-columns:50px;overflow-x:auto;padding-bottom:6px}
#mgShelfBox .shwaits{margin-top:12px}#mgShelfBox .shwaits h5{margin:0 0 8px;font-size:15px;color:var(--warn)}#mgShelfBox .shwait{border:2px dashed rgba(237,194,123,.55);background:#131211}#mgShelfBox .shneeds{display:block;margin:2px 0;font-size:15px;font-weight:700;color:var(--warn);overflow-wrap:anywhere}
#mgShelfBox .shhint{margin:10px 0 6px;font-size:14px;color:var(--tx2)}#mgShelfBox .shopen{display:grid;grid-template-columns:repeat(auto-fill,minmax(46px,1fr));gap:6px}#mgShelfBox .shspot{display:grid;place-items:center;box-sizing:border-box;width:100%;min-width:0;min-height:44px;margin:0;padding:0;border:2px dashed rgba(242,214,128,.45);border-radius:10px;background:transparent;color:var(--tx2);font-family:inherit;font-size:15px;font-weight:700}#mgShelfBox button.shspot{cursor:pointer}
`;
const style = document.createElement('style'); style.textContent = CAMERA_EVIDENCE_CSS + BOARD_CSS + ROUTER_CSS + FIX_CSS + DOWN_CSS + VENDOR_CSS + CARD_CSS + COS_BOARD_THEME_CSS + FLEET_FOCUS_CSS + CAMERA_CARD_PARITY_CSS + RESPONSIVE_BOARD_CSS + TV_SCREENS_CSS + STAND_CSS + DESK_CSS + CAMSET_CSS + MATCH_CSS + UNIT_SWAP_CSS + HOLIDAY_CSS + UPDOWN_CSS + WEP_CSS + FW_CSS + RECHECK_CSS + RESET_CSS + FOOT_CSS + SD_CSS + WALL_CSS + BOLD_CSS + SCHEDULE_CSS + RESTART_CSS;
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
.row .done{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:5px;margin-top:5px;min-width:0}
.row .dchip{font-size:12px;line-height:1.3;padding:3px 8px;border-radius:999px;white-space:normal;overflow-wrap:anywhere;border:1px solid rgba(255,255,255,.14);color:var(--tx2);background:rgba(255,255,255,.04)}
.row .dchip.d-done{color:#bfeacb;border-color:rgba(76,201,122,.45);background:rgba(76,201,122,.10)}
.row .dchip.d-open{color:#ffe2a8;border-color:rgba(237,194,123,.55);background:rgba(237,194,123,.12)}
.row .dchip.d-warn{color:#ffc9a8;border-color:rgba(240,140,80,.55);background:rgba(240,140,80,.12)}
.row .dchip.d-none{color:var(--tx2);border-style:dashed}
.diag .donebox{margin:8px 0 10px;padding:8px 11px;border-radius:10px;background:rgba(255,255,255,.04);border-left:3px solid var(--cos-lux,#f2d680)}
.diag .donebox b{display:block;font-size:12px;color:var(--tx2);margin-bottom:3px}
.diag .donebox ul{margin:0;padding-left:18px}
.diag .donebox li{font-size:13.5px;line-height:1.45;color:var(--tx)}
.diag .donebox .mw{margin-top:8px;display:grid;gap:6px;justify-items:start}.diag .donebox .mwline{margin:6px 0 0;font-size:13px;color:var(--tx2)}.diag .donebox .mwline.bad{color:#ffc9a8}.diag .donebox .mwline.good{color:#bfeacb}.diag .donebox .mwgo{font-size:14px}
.diag .donebox li.d-open{color:#ffe2a8}.diag .donebox li.d-done{color:#bfeacb}.diag .donebox li.d-none{color:var(--tx2)}.diag .donebox li.d-warn{color:#ffc9a8}
.diag .apbox{margin:8px 0 10px;padding:10px 12px;border-radius:10px;background:rgba(237,194,123,.07);border:1px solid rgba(237,194,123,.32)}
.diag .apbox>b{display:block;font-size:13px;color:#f3d79f;margin-bottom:4px}
.diag .apbox p{margin:0 0 8px;font-size:13px;line-height:1.45;color:var(--tx2)}
.diag .apbox p.apold{color:#ffc9a8}.diag .apbox .apnote{display:block;margin:4px 0 2px;font-size:12px;color:var(--tx2)}
.diag .apbox .apok{display:flex;gap:8px;align-items:flex-start;justify-content:space-between;margin:0 0 8px;font-size:13.5px;color:#bfeacb}
.diag .apbox .apok small{display:block;color:var(--tx2);font-size:12px;margin-top:2px;white-space:pre-wrap}
.diag .apbox label{display:block;font-size:12px;color:var(--tx2);margin:8px 0 3px}
.diag .apbox .tin{width:100%;box-sizing:border-box}
.diag .apbox .aphow{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
.diag .apbox .aphow button{min-height:38px;border-radius:9px;border:1px solid rgba(242,214,128,.35);background:rgba(255,255,255,.04);color:var(--tx);font-weight:650}
.diag .apbox .aphow button[aria-pressed="true"]{background:var(--cos-gold-button,#d4af37);color:#0a0a0a;border-color:transparent}
.diag .apbox .aprow{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}
.diag .apbox .apmsg{margin-top:6px;font-size:13px}.diag .apbox .apmsg.bad{color:#ffb3b8}.diag .apbox .apmsg.good{color:#bfeacb}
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
const stateWord = v => v.u?.s==="a" && v.status==="up" && recorderVerified(v) ? "Online · recorder verified" : v.u?.s==="a" && v.status==="up" ? (v.picUp?"Recent still · verify video":"Reachable · video unverified") : v.u?.pulseAt && v.status==="issues" ? "Online · Camera issues" : v.u?.pulseAt && v.status==="up" ? "Online" : v.stand ? STAND_CATS[v.type] : LABEL[v.status];
const siteKey = s => String(s||"").toLowerCase().replace(/[^a-z0-9]/g,"");
/** 110 V or solar for a down unit, from mHelp's stands at the same site (opsBoard.powerOf; same test as the down-unit emails). */
function powerFor(v){ const k=siteKey(v.site), cats=k ? fieldStands().filter(r=>siteKey(r.cust)===k).map(r=>r.cat) : []; return powerOf(v.name, cats); }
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
/* James, 29 Dec 2026 ("A and b"): Spotter 268 read Up all day because its recorder answers the camera check (one device,
   "1 of 1"), while the cameras behind it had sent COS no video since morning. A recorder answering is not proof its
   cameras work, so a field recorder unit that reads Up becomes Camera issues when every camera COS reads through it
   (channels 2 to 4, cos-nvr-pictures) was tried in the last REC_TRIED_MS, failed each time, and has given no picture for
   REC_NO_VIDEO_MS. Never Down, never on a missing or old reading: no rows, a try too old, or one picture = no change. */
const REC_NO_VIDEO_MS=60*60000, REC_TRIED_MS=45*60000;
function recorderNoVideo(v, now){
  if(v.place!=="field" || v.fs!=="up" || !Array.isArray(WALL.nvrs) || !WALL.nvrs.length) return;
  const k=squash(v.k), rows=WALL.nvrs.filter(c=>squash(c.unit)===k);
  if(!rows.length) return;
  let last=0;
  for(const c of rows){
    const tried=Date.parse(c.triedAt||""), taken=Date.parse(c.takenAt||"");
    if(c.ok || !Number.isFinite(tried) || now-tried>REC_TRIED_MS) return;
    if(Number.isFinite(taken)){ if(now-taken<REC_NO_VIDEO_MS) return; last=Math.max(last,taken); }
  }
  v.fs="issues"; if(v.status==="up") v.status="issues";
  v.recNoVideo={cams:rows.length, last};
  v.why="The recorder answers, but its cameras have sent COS no video"+(last ? " since "+when(Math.round(last/1000)) : "")
    +". Press Reset recorder on this card; if the cameras still send nothing, send a tech.";
}
/* James, 1 Jan 2027 ("Yes. I'm just worried there will be a mistake. There can't be a mistake when swapping equipment and
   keeping track of it all."): a logged unit swap moves the two units on the Board before mHelp is changed: the unit that came
   out reads Shop, the unit that went in reads Field at the swap's site. Only a swap the server marks follow (not taken back,
   no clash with another swap or with mHelp, router not somewhere else, mHelp still to change); the board moves a unit only
   when exactly one counted unit has that name, never a unit set by hand, and never a stand. Once mHelp shows the move,
   the server stops marking it and mHelp decides again. Nothing here writes anywhere. */
function followSwaps(vs){
  const moves=swapMoves(US.list, squash);
  if(!moves.size) return;
  const byK=new Map();
  for(const v of vs){ if(v.counted===false || v.stand) continue; const k=squash(v.k); if(!byK.has(k)) byK.set(k,[]); byK.get(k).push(v); }
  const one=k=>{ const l=byK.get(k); return l && l.length===1 ? l[0] : null; };
  const pins=new Map();
  for(const [k,m] of moves) if(m.role==="in"){ const old=one(squash(m.swap.old)); if(old) pins.set(k,pinOf(old)); }
  for(const [k,m] of moves){
    const v=one(k); if(!v || (v.hand && v.hand.place)) continue;
    if(m.role==="out" && v.place==="field"){
      v.swap={...m}; v.place="shop"; v.site="";
      v.status=(v.fs==="up"||v.fs==="issues") ? "shopOnline" : "shop";
    } else if(m.role==="in" && v.place!=="field"){
      v.swap={...m, pin:pins.get(k)||null}; v.place="field"; v.site=m.swap.site||"";
      v.status=v.nm ? "nm" : v.fs;
    }
  }
}
/* The official field list is mHelp's, except where a trusted swap has moved a unit (followSwaps). */
function officialField(v){
  if(v.swap) return v.swap.role==="in";
  return (v.mhOnly ? v.rec : v.mh && v.mh.rec)?.place === "field";
}
function swapTag(v){ const s=v.swap; if(!s) return "";
  return (s.role==="in" ? "Swapped in" : "Swapped out")+" "+when(Math.round(Date.parse(s.swap.at)/1000)); }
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
  for(const v of vs) recorderNoVideo(v, Date.now());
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
    followSwaps(vs);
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
  if(whenStill("render", render)) return;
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
  /* Needs you (James, 23 Dec 2026): the board hands its own all-family count and down list to the owner's list, so the two cannot disagree. Memory only. */
  if(hooks.onCount){ try{ const all=countsOf(vs); hooks.onCount({official:!!S.mh, down:all.down, issues:all.issues, unknown:all.unknown, up:all.up, downUnits:vs.filter(v=>countable(v) && v.status==="down").map(v=>{ let why=""; try{ const p=planFor(v); why=p ? p.likely : ""; }catch(_){} let done; try{ done=DN.actions ? doneFor(v).map(x=>({k:x.k, text:x.text})) : undefined; }catch(_){} return {name:v.name, site:v.site||"", seen:(v.u&&v.u.lo ? v.u.lo*1000 : 0), why, power:powerFor(v), ...(done ? {done} : {})}; })}); }catch(_){} }
  if(TV.on){ drawTv(vs, countsOf(vs)); return; }
  const health = (v:any) => v.place==="field" && (!v.mhOnly || (v.fam!=="Other" && !v.nm));
  const wholeField = S.mh ? [
    ...vs.filter(officialField)
      .map(v => v.place === "field" ? (v.mhOnly && !health(v) && !v.nm && !v.swap ? pseudo(v.rec,true) : v) : pseudo(v.mh.rec)),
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
  S.siteField = wholeField; if(S.view==="sites") drawSites();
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
  const fieldSrc = S.mh ? new Set(vs.filter(officialField).map(v=>v.id)) : null;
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
  /* James, 30 Dec 2026: "glitches so bad i cant work ... kicks me out of where i was". The open card is still drawn again on each
     read, but drawPanel keeps the reader's place: scroll, open folds, the box being typed in and what was typed (keepPlace). */
  if(S.openId) drawPanel();
  if(S.view==="activity") drawActivity();
  if(S.view==="cams") drawCams();
  if(DN.view) { updateDownBadge(vs); if(S.view==="down") drawDown(vs); }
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
const PUNCH_MAIN = [["fix","fix","#ff8fb0"],["sent","mail","#eee7d3"],["morning","cal","#edc88e"],["routers","router","#76d9ca"]];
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
  if(typeof hooks.fix.unitSwaps==="function"){
    try{ const l = await hooks.fix.unitSwaps(); if(seq!==FX.readSeq) return; const was=swapSig(US.list); US.list=l; US.err=""; if(swapSig(l)!==was) render(); }
    catch(e){ if(seq!==FX.readSeq) return; US.err=(e && e.message) || "The unit swaps could not be read."; }
  }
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
/* Unit swaps (James, 1 Jan 2027: "My way every time"). COS follows a logged swap on the holiday lists by itself; the mHelp
   API cannot move a unit, so each card says what is still to change in mHelp by hand. */
const swapSig = l => JSON.stringify([...swapMoves(l, squash)].map(([k,m])=>[k,m.role,m.swap.id]));
const US = { list:null, err:"", busy:false, said:null, tone:"work", old:"", nu:"", note:"", undo:null };
function usSay(text,tone){ US.said=text; US.tone=tone||"work"; if(S.view==="punch" && S.psec==="fix") drawFix(); }
async function usLog(){
  if(US.busy || !fxCan() || typeof hooks.fix.logSwap!=="function") return;
  const o=US.old.trim(), n=US.nu.trim();
  if(!unitTyped(o) || !unitTyped(n)){ usSay("Type both units, like Spotter 292 and Spotter 245.","down"); return; }
  if(o.toUpperCase()===n.toUpperCase()){ usSay("The unit that came out and the unit that went in are the same.","down"); return; }
  US.busy=true; usSay("Logging "+o+" → "+n+"…","work");
  try{
    const r = await hooks.fix.logSwap(o,n,US.note.trim());
    US.old=""; US.nu=""; US.note="";
    try{ US.list = await hooks.fix.unitSwaps(); US.err=""; render(); }catch(_){ /* the card still says it was logged */ }
    US.busy=false;
    usSay("Logged "+r.old+" → "+r.new+". COS puts "+r.new+" in "+r.old+"'s place on any holiday list by itself. The card below says what to change in mHelp.","up");
  }catch(e){ US.busy=false; usSay((e && e.message) || "COS could not log the swap.","down"); }
}
async function usCancel(id){
  if(US.busy || !fxCan() || typeof hooks.fix.cancelSwap!=="function") return;
  if(US.undo!==id){ US.undo=id; drawFix(); return; }
  US.busy=true; US.undo=null; usSay("Taking it back…","work");
  try{
    await hooks.fix.cancelSwap(id);
    try{ US.list = await hooks.fix.unitSwaps(); render(); }catch(_){ /* next read */ }
    US.busy=false; usSay("Taken back. COS no longer follows that swap; anything it already changed on a holiday list stays as it is.","work");
  }catch(e){ US.busy=false; usSay((e && e.message) || "COS could not take it back.","down"); }
}
function unitSwapBox(can){
  if(!hooks?.fix || typeof hooks.fix.unitSwaps!=="function") return null;
  const list = swapOrder((US.list||[]).filter(x=>!x.cancelledAt || Date.now()-Date.parse(x.cancelledAt)<3*864e5));
  const open = swapsToFix(US.list||[]);
  const field=(label,key,ph)=>h("label",null,label,h("input",{type:"text","aria-label":label,placeholder:ph,value:US[key],maxlength:60,autocomplete:"off",
    oninput:e=>{US[key]=e.target.value;},onkeydown:e=>{if(e.key==="Enter"){e.preventDefault();usLog();}}}));
  const form = can && typeof hooks.fix.logSwap==="function" ? h("form",{onsubmit:e=>{e.preventDefault();usLog();}},
    field("Came out","old","Spotter 292"), field("Went in","nu","Spotter 245"),
    h("label",{class:"usnote"},"Note (optional)",h("input",{type:"text","aria-label":"Swap note",value:US.note,maxlength:500,oninput:e=>{US.note=e.target.value;}})),
    h("div",{class:"usgo"},h("button",{class:"fgo",type:"submit",disabled:US.busy},US.busy?"Logging…":"Log swap"))) : null;
  const cards = list.map(x=>{
    const w = swapWords(x, at=>when(Date.parse(at)/1000));
    return h("article",{class:"usc "+w.tone,"aria-label":w.title},
      h("div",{class:"ust"},h("strong",{text:w.title}),h("span",{class:"uss",text:w.state})),
      h("div",{class:"usm",text:w.meta}),
      x.note ? h("div",{class:"usm",text:"Note: "+x.note}) : null,
      w.todo.length ? h("ol",null,w.todo.map(t=>h("li",{text:t}))) : null,
      can && !x.cancelledAt && typeof hooks.fix.cancelSwap==="function" ? h("div",{class:"frow"},
        h("button",{class:"fopen",type:"button",disabled:US.busy,onclick:()=>usCancel(x.id)},US.undo===x.id?"Tap again to take it back":"Take back")) : null);
  });
  return h("section",{class:"uswap","aria-label":"Unit swaps"},
    h("h4",{text:"Unit swaps"+(open?" · "+open+" to fix in mHelp":"")}),
    h("p",{class:"uswhy",text:"Log a swap and COS follows it by itself: the Board shows the unit that came out in the shop and the unit that went in on the site, and the holiday lists follow. COS checks each swap first and does not follow one that clashes with another swap or with mHelp. mHelp cannot be changed by COS, so each swap says what to change there."}),
    form,
    US.said ? h("div",{class:"fsaid "+US.tone,role:"status",text:US.said}) : null,
    US.err ? h("div",{class:"fsaid down",role:"status",text:"Could not read the swaps. "+US.err}) : null,
    !US.list && !US.err ? h("div",{class:"usm",text:"Loading swaps…"}) : null,
    US.list && !list.length ? h("div",{class:"usm",text:"No swaps in the last 30 days."}) : null,
    cards.length ? h("div",{class:"uslist"},cards) : null);
}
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
  if(!filtered){ const box=unitSwapBox(can); if(box) rows.push(box); }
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
/* What COS has already done for a down field unit (James, 28 Dec 2026): customer emailed, service call open in mHelp,
   restarted from COS. Empty until the Owner / IT read of cos-down-alerts answers. See boardActions.ts. */
function doneFor(v){
  if(!v || TV.on || v.place!=="field" || !(v.fs==="down" || v.fs==="issues") || !DN.actions) return [];
  return unitDone({actions:DN.actions, restarts:DN.view?.restarts || [], pid:productId(v.u.pid), unit:v.name, since:(v.u.lo||0)*1000,
    now:Date.now(), fmt:t=>when(t/1000)});
}
function doneRow(v){
  const d=doneFor(v); if(!d.length) return null;
  return h("span",{class:"done"},...d.map(x=>h("span",{class:"dchip d-"+x.tone,text:x.text})));
}
function rowEl(v){
  const sub=[h("span",{class:"pill",text:stateWord(v)})];
  sub.push(v.place==="field" ? (v.site||"No site on record") : (v.site||(v.retired?"Retired":"Shop")));
  if(v.edited) sub.push(h("span",{class:"tag",text:"By hand"}));
  if(v.swap) sub.push(h("span",{class:"tag",text:swapTag(v)}));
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
  const seen = downish ? h("span",{class:"seen",text:v.u.s==="a" ? "Last endpoint contact: "+lastSeenDetail(v.u.lo,feedNowMs(),v.u.lv) : lastSeenLine(v.u.lo, feedNowMs(), v.u.lv)}) : null;
  const read = downish && v.u.lr ? h("span",{class:"read",text:v.u.s==="a" ? "Latest failed endpoint check: "+when(v.u.lr) : offlineReadingLine(v.u.lr)}) : null;
  const pl = !split?.length && planFor(v), plan = pl ? h("span",{class:"plan"},h("b",{text:pl.likely})," "+pl.next) : null;
  return h("button",{class:"row s-"+v.status,type:"button","data-unit-id":v.id,onclick:()=>openUnit(v.id)},
    h("span",{class:"name",text:v.name}),
    h("span",{class:"side"}, v.side, h("small",{text: v.side ? "online" : v.type})),
    h("span",{class:"sub"}, S.filter==="identity" && v.inventoryIssue ? "A# "+v.u.pid+" · "+v.inventoryIssue+" · " : "",sub),
    savedIpRow(v), import.meta.env.DEV ? valarmRow(v.u.valarm) : null, seen, read, doneRow(v), plan);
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
function openUnit(id){ $("panel").dataset.unit=""; $("panel").style.minHeight=""; S.openId=id; S.section=null; S.form=null; S.ipShown=false; $("sheet").classList.add("open"); drawPanel(); $("sheet").scrollTop=0;
  /* a card opens on the newest saved pictures, not on a list read minutes ago */
  if(WALL.cams && WALL.at && Date.now()-WALL.at>=60000) void loadWall();
  else if(WALL.cams && !WALL.nvrs && hasRecorder(S.vmap?.[id]?.k)) void loadNvrs(WALL.readId); }
function closeUnit(){ $("panel").dataset.unit=""; VEN.unit=null; VEN.id=null; VEN.vals={}; VEN.mail=null; CAMSET?.pause(); if(S.section) showCardSection(null,false); S.openId=null; S.form=null; S.ipShown=false; $("sheet").classList.remove("open"); pictures.panel(); }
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
  if(v.status==="issues" && v.recNoVideo) return ["The recorder answers, but no camera behind it is sending video. Press Reset recorder in Cameras on this unit.","If the cameras still send nothing after the restart, send a tech to check the cameras' power and cables at the recorder.","Check mHelp for an open job on this unit before sending anyone."];
  if(v.status==="issues") return ["Some cameras are off, listed above. The unit itself is reachable.","Check power and cabling on just those cameras.","When it is fixed, tap Refresh on the board to confirm."];
  if(v.status==="unknown") return v.u.s==="a" && !v.u.ip
    ? ["COS has no IP address for this unit, so it cannot be checked at all. That is why it shows Unknown and not Down.",
       "Add the IP under Fix the record. COS checks the address within the hour and the unit stops being Unknown.",
       "Only a tech or the 2027 tracker has that address. mHelp does not hold it and no camera system reports it."]
    : ["No fresh reading. Do not treat this as down.","Tap Refresh on the board. If it stays Unknown, check the unit directly."];
  if(v.status==="shopOnline") return ["This unit is online but sits in the shop.","If it is really on a site, use Move to field and set the site.","If it is on the bench, nothing to do."];
  if(v.status==="shop") return ["In the shop. Not counted as down.","When it goes out, use Move to field and set the site."];
  if(u.s==="a") return ["A network response is not video proof. Verify live views and recording on every camera in Avigilon before marking this unit clear."];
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
  const wp=u.s==="a" ? WEP?.proof(v.k) : null;
  let cam;
  if(u.s==="a") cam = u.w && v.last ? "Router reports "+v.last+" (InHand) · "+when(u.t)+". COS's own check last read this unit "+when(u.wt)+" and cannot reach it now." : u.t && v.last ? "COS checked this unit's address · "+v.last+" · "+when(u.t) : (u.ip ? "No check on record" : "No IP address saved, so COS has never checked it");
  else cam = (u.pulseAt ? "COS" : u.s==="r" ? "Recon cloud" : "Star4Live")+": "+u.on+" of "+u.n+" online"+(u.off ? ", "+u.off+" offline" : "")+(v.unk ? ", "+v.unk+" no reading" : "");
  ck.push({k:u.s==="a"?"Recorder / endpoint":"Cameras", s: fs==="up"?(u.s==="a" && v.picUp?"warn":"ok"):fs==="issues"?"warn":fs==="down"?"bad":"unk", t:cam+(checked ? " · "+checked : "")});
  if(u.s==="a") ck.push(wp ? {k:"Live video and recording, recorder", s:wp.total && wp.up===wp.total && wp.rec ? "ok" : wp.up ? "warn" : "bad",
      t:wp.up+" of "+wp.total+" cameras connected"+(wp.rec ? ", recording now" : ", recording not current")+" · the recorder answered over its secured connection · "+when(secOf(wp.at))}
    : {k:"Live video and recording",s:"warn",t:"Not verified camera by camera. A reachable address or saved picture does not prove live video, playback or monitoring."});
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
  if(fs==="down" || fs==="issues") ck.push({k:u.s==="a"?"Last endpoint contact":"Last seen", s:"info", t:lastSeenDetail(u.lo, feedNowMs(), u.lv)});
  if((fs==="down" || fs==="issues") && u.lr) ck.push({k:u.s==="a"?"Latest failed endpoint check":"Last reading", s:"info", t:u.s==="a"?when(u.lr):offlineReadingLine(u.lr)});
  const m = S.mh && S.rec ? S.rec.match[v.id] : null;
  if(S.mh){
    if(!m) ck.push({k:"mHelp", s:"warn", t:(v.identityHold || "No unique A# link.")+" Not counted."});
    else { const cur = v.hand.place ? v.e.place : v.feedPlace;
      ck.push(cur!==m.rec.place ? {k:"Shop or field", s:"warn", t:"mHelp says "+m.rec.place+". "+SRC(v)+" says "+cur+"."} : {k:"Shop or field", s:"ok", t:"mHelp and "+SRC(v)+" agree: "+m.rec.place}); }
  }
  let cause;
  if(v.status==="notin") cause="This camera record has no verified mHelp A# link, so it is not counted.";
  else if(v.place==="shop") cause = (fs==="up"||fs==="issues") ? "Online, but filed under shop. If it is really on a site, the placement is what needs fixing." : "In the shop. Nothing to troubleshoot unless it should be on a site.";
  else if(u.s==="a" && fs==="up" && wp && wp.total && wp.up===wp.total && wp.rec) cause="The recorder answers over its secured connection: all "+wp.total+" cameras are connected and recording.";
  else if(u.s==="a" && fs==="up" && wp && wp.up<wp.total) cause="The recorder answers, but only "+wp.up+" of "+wp.total+" cameras are connected. Check the camera"+(wp.total-wp.up===1?"":"s")+" it shows as not connected in Recorder video.";
  else if(u.s==="a" && fs==="up") cause=r.off ? "The saved endpoint responds, but InHand reports the router offline. Verify live video with Avigilon; do not close this as recovered." : v.picUp ? "COS received a recent direct still from one camera. Other cameras, live video and recording are not verified." : "The saved endpoint is reachable. Individual camera video, recording and monitoring have not been verified.";
  else if(u.s==="a" && fs==="down") cause=r.off ? "The saved recorder endpoint and router are not answering. Check power, SIM and signal first. Individual video is unverified." : "The saved recorder endpoint is not answering. Check the recorder and network. Individual video is unverified.";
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
    : speakerOf(v)?.st==="off" ? "All cameras are reporting. The IP speaker is not answering on port "+SPEAKER_PORT+": check its power (24 V) and the port 1700 forward." : "All cameras are reporting.";
  else cause = v.why || "No fresh reading. Do not treat this as down.";
  // Connection counts stay unchanged; a failed or old saved still is not a camera outage.
  if(fs==="up" && u.s==="v" && v.status!=="notin"){
    const picture=pictures.summary(v);
    if(picture?.unverified) cause="VIDEO UNVERIFIED: "+picture.current+" of "+picture.total+" current pictures ("+picture.detail+"). "+cause+" Verify live views, recording and monitoring separately.";
    else if(picture) cause+=" Recent pictures are available. Verify live views, recording and monitoring separately.";
  }
  return { cause, ck };
}
function updatePictureEvidence(){
  const v=S.openId && S.vmap?.[S.openId], badge=$("panel").querySelector("#pictureEvidenceBadge"), cause=$("panel").querySelector(".diag .cause");
  if(!v || !badge || !cause) return;
  if(v.u.s!=="v" || v.fs!=="up" || v.status==="notin") { badge.hidden=true; return; }
  badge.hidden=!pictures.summary(v)?.unverified;
  const next=diagnose(v).cause;
  if(cause.textContent!==next) cause.textContent=next;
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
/* Customer approval (James, 28 Dec 2026 7:51 PM CT): a 110 V unit is serviced only with the customer's OK, recorded here
   against the exact mHelp work order with who approved it, the date, how, and the supporting email line or call note.
   Owner and IT (the server checks). Solar units need no approval, so the box is not shown for them. */
const APR = { unit:"", open:false, wo:"", contact:"", on:"", how:"", note:"", busy:false, msg:"", tone:"", undo:0, why:"" };
function aprQuiet(e){ if(APR.tone==='bad'){ APR.msg=''; e.target.closest('.apbox')?.querySelector('.apmsg')?.remove(); } }
function centralDay(t){ return new Date(t).toLocaleDateString("en-CA",{timeZone:"America/Chicago"}); }
function approvalBox(v){
  if(!hooks || !hooks.approval || !DN.actions || TV.on || v.place!=="field" || !(v.fs==="down" || v.fs==="issues")) return null;
  if(powerFor(v)==="solar") return null;
  if(APR.unit!==v.name) Object.assign(APR,{unit:v.name, open:false, wo:"", contact:"", on:"", how:"", note:"", busy:false, msg:"", tone:"", undo:0, why:""});
  const pid=productId(v.u.pid), tickets=pid ? DN.actions.tickets.filter(t=>t.product===pid && /^\d{3,10}$/.test(t.number)) : [];
  const redraw=()=>{ if(S.openId) drawPanel(); };
  const since=(v.u.lo||0)*1000;
  const have=tickets.map(t=>approvalFor(DN.actions,t.number,since)).filter(Boolean);
  const prior=tickets.map(t=>have.some(a=>a.wo===t.number) ? null : priorApproval(DN.actions,t.number,since)).filter(Boolean);
  const kids=[h("b",{text:"Customer approval"})];
  for(const a of have){
    const taking=APR.undo===a.id;
    kids.push(h("div",{class:"apok"},h("div",null,"Approved WO #"+a.wo+" · "+a.contact+" · "+shortDay(a.on)+" "+(HOW_WORD[a.how]||""),
      h("small",{text:a.note+(a.by ? "\nRecorded by "+a.by : "")})),
      taking ? null : h("button",{type:"button",class:"lk",onclick:()=>{ APR.undo=a.id; APR.why=""; redraw(); }},"Take back")));
    if(taking) kids.push(h("label",null,"Why is it being taken back?"),
      h("input",{class:"tin",type:"text",maxlength:"300","aria-label":"Why it is being taken back",value:APR.why,oninput:e=>{ APR.why=e.target.value; }}),
      h("div",{class:"aprow"},
        h("button",{type:"button",class:"cmgo",disabled:APR.busy,onclick:async()=>{
          APR.busy=true; APR.msg=""; redraw();
          const r=await hooks.approval.withdraw(a.id, APR.why);
          APR.busy=false; if(r.ok){ APR.undo=0; APR.msg="Taken back."; APR.tone="good"; await loadDown(); } else { APR.msg=r.error; APR.tone="bad"; }
          redraw(); }},"Take it back"),
        h("button",{type:"button",class:"lk",onclick:()=>{ APR.undo=0; redraw(); }},"Keep it")));
  }
  for(const a of prior) kids.push(h("p",{class:"apold",text:"An approval on WO #"+a.wo+" from "+shortDay(a.on)+" ("+a.contact+") was for an earlier outage. It does not cover this one: get the customer's approval again."}));
  if(!tickets.length){
    kids.push(h("p",{text:"110 V unit: no tech goes until the customer approves. Open a service call in mHelp first; the approval is recorded against its work order number."}));
  } else if(!APR.open){
    if(!have.length) kids.push(h("p",{text:"110 V unit: no tech goes until the customer approves the service call. Record their approval here once you have it."}));
    if(tickets.some(t=>!approvalFor(DN.actions,t.number,since)))
      kids.push(h("div",{class:"aprow"},h("button",{type:"button",class:"cmgo",onclick:()=>{ APR.open=true; APR.msg="";
        if(!APR.wo){ const free=tickets.find(t=>!approvalFor(DN.actions,t.number,since)); APR.wo=free ? free.number : tickets[0].number; }
        if(!APR.on) APR.on=centralDay(Date.now()); redraw(); }},"Record customer approval")));
  } else {
    const today=centralDay(Date.now()), month=centralDay(Date.now()-30*864e5), began=since ? centralDay(since) : "", oldest=began>month ? began : month;
    kids.push(
      h("label",null,"Work order"),
      tickets.length===1 ? h("p",{text:"WO #"+tickets[0].number+" · "+ticketKind(tickets[0].type)})
        : h("select",{class:"tin","aria-label":"Work order",onchange:e=>{ APR.wo=e.target.value; }},
            ...tickets.map(t=>h("option",{value:t.number,selected:APR.wo===t.number},"WO #"+t.number+" · "+ticketKind(t.type)))),
      h("label",null,"Who approved it"),
      h("input",{class:"tin",type:"text",maxlength:"120",autocomplete:"off","aria-label":"Who approved it",placeholder:"Customer's name",value:APR.contact,oninput:e=>{ APR.contact=e.target.value; aprQuiet(e); }}),
      h("label",null,"Date they approved"),
      h("input",{class:"tin",type:"date",min:oldest,max:today,"aria-label":"Date they approved",value:APR.on,onchange:e=>{ APR.on=e.target.value; aprQuiet(e); }}),
      since ? h("small",{class:"apnote",text:"For this outage only: down since about "+when(since/1000)+". An approval from before then does not count."}) : null,
      h("label",null,"How"),
      h("div",{class:"aphow",role:"group","aria-label":"How they approved"},...[["email","Email"],["call","Call"],["text","Text"],["in_person","In person"]].map(([k,t])=>
        h("button",{type:"button","aria-pressed":String(APR.how===k),onclick:()=>{ APR.how=k; redraw(); }},t))),
      h("label",null,APR.how==="call" ? "Call note" : APR.how==="email" ? "The email line" : "Note"),
      h("textarea",{class:"tin",rows:"3",maxlength:"1000","aria-label":"Supporting note",
        placeholder:APR.how==="call" ? "Who you spoke to, when, and what they said" : "Paste the customer's words, or say what they said",oninput:e=>{ APR.note=e.target.value; aprQuiet(e); }},APR.note),
      h("div",{class:"aprow"},
        h("button",{type:"button",class:"cmgo",disabled:APR.busy,onclick:async()=>{
          const wo=tickets.length===1 ? tickets[0].number : APR.wo;
          if(APR.contact.trim().length<2 || !APR.on || !APR.how || APR.note.trim().length<5){
            APR.msg=APR.contact.trim().length<2 ? "Give the name of who approved it." : !APR.how ? "Pick how they approved it." : !APR.on ? "Give the date." : "Paste the email line or write the call note.";
            APR.tone="bad"; redraw(); return; }
          if(began && APR.on<began){ APR.msg="That date is before this outage started. Get the customer's approval for this outage."; APR.tone="bad"; redraw(); return; }
          APR.busy=true; APR.msg=""; redraw();
          const r=await hooks.approval.save({workOrder:wo, unit:v.name, contact:APR.contact, on:APR.on, how:APR.how, note:APR.note, since});
          APR.busy=false;
          if(r.ok){ Object.assign(APR,{open:false, contact:"", note:"", how:"", wo:"", msg:"Saved. The board will show it cleared for a tech.", tone:"good"}); await loadDown(); }
          else { APR.msg=r.error; APR.tone="bad"; }
          redraw(); }},APR.busy ? "Saving…" : "Save approval"),
        h("button",{type:"button",class:"lk",onclick:()=>{ APR.open=false; APR.msg=""; redraw(); }},"Cancel")));
  }
  if(APR.msg) kids.push(h("p",{class:"apmsg "+APR.tone,role:"status",text:APR.msg}));
  return h("div",{class:"apbox"},...kids);
}
/* James, 28 Nov: "I don't want to have to look for things." The answer and what to do now sit together at the top;
   the steps join the diagnosis instead of a separate box further down. */
function diagBox(v, todo){ const d=diagnose(v);
  const st = todo ? todo.filter(t=>t && !/^Nothing to do\b/.test(t)) : [];
  const done=doneFor(v);
  return h("div",{class:"box diag"},h("h3",{text:"What's going on"}),h("p",{class:"cause",text:d.cause}),
    done.length ? h("div",{class:"donebox"},h("b",{text:"Done so far"}),h("ul",null,done.map(x=>h("li",{class:"d-"+x.tone,text:x.text}))),mailWatchLine()) : null,
    approvalBox(v),
    st.length ? h("div",{class:"todo"},h("b",{text:"What to do"}),h("ol",{class:"steps"},st.map(t=>h("li",{text:t})))) : null,
    h("div",{class:"chk"}, d.ck.flatMap(c=>[h("span",{class:"dot "+c.s}), h("div",null,h("b",{text:c.k}),h("span",{text:(WORD[c.s] ? WORD[c.s]+" · " : "")+c.t}),
      c.review && v.place==="field" && (!c.review.item || c.review.item.placement==="FIELD") ? routerReviewButton(c.review,true) : null)]))); }
/* Emails sent from Gmail (James, 31 Dec 2026: "this unit doesn't have an email that I sent ... and the follow up I did after").
   One status read per board; the Owner connects a mailbox read-only once and COS finds those emails by itself. */
const MW={st:undefined,busy:false,msg:"",asked:false};
async function mwLoad(){ if(!hooks?.mailWatch) return; MW.asked=true; try{ MW.st=await hooks.mailWatch.status(); }catch(_){ MW.st=null; } if(S.openId) drawPanel(); }
function mailWatchLine(){
  if(!hooks?.mailWatch) return null;
  if(!MW.asked){ mwLoad(); return null; }
  const st=MW.st; if(!st) return null;
  const say=(t,c)=>h("p",{class:"mwline "+(c||""),role:"status",text:t});
  if(st.connected && st.lastError) return h("div",{class:"mw"},say("Gmail emails stopped showing: "+st.lastError,"bad"),st.canConnect && st.google ? mwButton(st,"Connect Gmail again") : null);
  if(st.connected) return MW.msg ? say(MW.msg,"good") : null;
  if(!st.canConnect || !st.google) return say("Emails sent from Gmail do not show here yet. The Owner can connect Gmail on this card.");
  return h("div",{class:"mw"},say(MW.msg || "Emails you or IT send from Gmail do not show here yet. Connect Gmail once (read only) and COS adds them, and the customer's replies, by itself.",MW.msg ? "bad" : ""),mwButton(st,"Connect Gmail (read only)"));
}
function mwButton(st,label){
  return h("button",{class:"lk mwgo",type:"button",disabled:MW.busy,onclick:async()=>{
    MW.busy=true; MW.msg=""; drawPanel();
    try{ const who=await hooks.mailWatch.connect(st.google); MW.msg="Connected "+who+". Emails from the last 3 weeks show here within a minute, then every 15 minutes."; await mwLoad(); setTimeout(()=>loadDown(),20000); }
    catch(e){ MW.msg=e?.message||"Gmail was not connected."; }
    MW.busy=false; drawPanel(); }},MW.busy ? "Connecting…" : label);
}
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
    v.u.s==="v" && ip ? allPortsFold(ip) : null, rows, behindRows(v), v.u.s==="a" && ip ? avRows(v, ip) : null, speakerRow(v, ip),
    v.u.t ? h("p",{class:"note",text:"Camera list read "+when(v.u.t)+"."}) : null);
}
/* A recorder is one row above; each camera behind it gets a row here from its own last picture. A picture is not Star4Live's
   Online, so the row never says Online. */
function behindRows(v){
  return pictures.behind(v).map(c=>{
    const good=c.ok && !c.old;
    return h("div",{class:"cam nvrcam",role:"group","aria-label":c.label},
      h("div",{class:"device-head"},boldIcon("cam"),h("b",{text:c.label}),
        h("span",{class:"cst "+(good?"ok":c.tried?"bad":"unk"),text:good?"Picture OK":!c.tried?"No picture yet":c.ok?"Old picture":"No new picture"})),
      h("p",{class:"device-note",text:[c.ok?"":c.error,c.at?"Last picture "+wallAge(c.at):""].filter(Boolean).join(" · ") || "Behind this unit's recorder"}));
  });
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
    return deviceRow("Camera on "+c.port, "Reachable", [meta,"Login is not video proof"].filter(Boolean).join(" · "), camAddr(ip,{p:c.port}), null, "cam",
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
  if(!(r.ip && IPV4.test(r.ip))) kids.push(h("p",{class:"note",text:"No public IP for this router yet, so there is no router page to open."}));
  { const rr=restartBox(r, st, r.unit || v.k, item?.placement==="FIELD" ? "field" : v.place); if(rr) kids.push(rr); }
  if(st==="bad") kids.push(h("p",{class:"note warn",text:"The router is not reaching InHand. Check camera status separately, then verify power, the SIM and the antenna."}));
  const kv=[];
  const word = signalWord(r.sig);
  if(r.sig){
    const lv = typeof r.sig.level==="number" ? Math.max(0,Math.min(5,Math.round(r.sig.level))) : (word==="Good"?4:word==="Fair"?3:word==="Poor"?1:0);
    const bars=h("span",{class:"bars "+(word||"").toLowerCase(),"aria-label":(word||"Signal")+", "+lv+" of 5 bars"},...[1,2,3,4,5].map(i=>h("i",{class:i<=lv?"on":""})));
    const parts=[word, r.sig.radio, r.sig.band ? "band "+r.sig.band : "", typeof r.sig.rsrp==="number" ? r.sig.rsrp+" dBm" : ""].filter(Boolean).join(" · ");
    kv.push([st==="ok" ? "Signal" : "Last signal", h("span",null,bars," ",parts||"No reading")]);
  }
  if(r.carrier) kv.push(["Carrier", r.carrier]);
  if(item) kv.push(["mHelp", item.label+" · A# "+item.productId]);
  kv.push(["Router", [r.model, r.serial].filter(Boolean).join(" · ")]);
  if(r.fw) kv.push(["Firmware", r.fw]);
  if(r.ip) kv.push(["Router IP", ipCard(r.ip)+(r.ipFrom==="cos" ? " (from the COS record)" : "")]);
  let far=null;
  if(r.gps){
    const pin=pinOf(v), maps="https://www.google.com/maps?q="+r.gps.lat.toFixed(5)+","+r.gps.lng.toFixed(5);
    const mi = pin ? milesBetween(r.gps, pin) : null;
    kv.push(["Cell-tower spot", h("span",null, mi===null ? "No unit pin to compare" : mi<1 ? "Under a mile from the unit's pin" : Math.round(mi)+" mi from the unit's pin"," · ",
      h("a",{href:maps,target:"_blank",rel:"noopener noreferrer"},"map"))]);
    if(mi!==null && mi>25) far=h("p",{class:"note warn",text:"The router's cell tower is about "+Math.round(mi)+" miles from where COS has this unit. The unit may have moved, or the router may be on a different unit. Cell-tower spots are rough, so check before changing anything."});
  }
  const dl=h("dl",{class:"kv"}); for(const [a,b] of kv) dl.append(h("dt",{text:a}), typeof b==="string" ? h("dd",{text:b}) : h("dd",null,b));
  kids.push(dl);
  kids.push(trendBox(r.unit || v.k));
  if(fresh && r.cosDiffers) kids.push(h("p",{class:"note warn",text:"InHand reports a different public IP than the COS record. The button uses InHand's, which is newer. Correct the COS record if the cameras use the same address."}));
  if(far) kids.push(far);
  if(fresh && powerHint(r.nightDrops)) kids.push(h("p",{class:"note warn power",text:"Power, not the router: "+powerHint(r.nightDrops)}));
  kids.push(h("p",{class:"note",text:"Router status is a hint, not camera health. A connected router with offline cameras is still a camera problem."}));
  if(goScreen) kids.push(h("div",{class:"links"},goScreen));
  return h("div",{class:"box rtr",id:"rtrBox"},kids);
}
/* Signal over the last 7 days (James, 25 Nov): one line per hour, so a slowly failing antenna shows as a slope and a
   one-off drop as a dip. Read when a card opens, kept 15 minutes. Gaps are hours the router was offline. */
const TREND_KEEP_MS = 15*60000;
function trendBox(unit){
  const key=unitKeyOf(unit); S.rt = S.rt || new Map();
  const got=S.rt.get(key);
  if(!got || (Date.now()-got.at > TREND_KEEP_MS && !got.busy)){
    if(hooks && typeof hooks.loadRouterTrend==="function"){
      const cache=S.rt;
      cache.set(key,{at:Date.now(),busy:true,t:got?got.t:null});
      Promise.resolve(hooks.loadRouterTrend(unit)).catch(()=>null).then(t=>{
        if(S.rt!==cache) return;
        cache.set(key,{at:Date.now(),busy:false,t:t||null});
        const open=S.openId && S.vmap && S.vmap[S.openId]; if(open && unitKeyOf(open.k)===key) drawPanel();
      });
    }
    if(!got || !got.t) return h("div",{class:"trend"},h("p",{class:"note",text:"Reading signal history…"}));
  }
  const t=got.t;
  if(!t) return h("div",{class:"trend"},h("p",{class:"note",text: got.busy ? "Reading signal history…" : "Signal history could not be read right now."}));
  const words=trendWords(t), pts=t.points.filter(p=>typeof p.rsrp==="number");
  const wrap=h("div",{class:"trend"+(t.verdict==="worse"?" worse":"")},h("p",{class:"tt"},h("b",{text:"Signal, last 7 days"})));
  /* James, 3 Dec (fix list): a router offline most of the week drew an almost empty chart. Under 24 readings (about
     half a day) the sentence below says it alone. */
  if(pts.length>=24){
    const W=300,H=64,lo=-125,hi=-65,t1=Date.now(),t0=t1-7*864e5;
    const X=ms=>Math.round(((ms-t0)/(t1-t0))*W*10)/10, Y=v=>Math.round((1-(Math.max(lo,Math.min(hi,v))-lo)/(hi-lo))*H*10)/10;
    const NS="http://www.w3.org/2000/svg", el=(n,a)=>{ const e=document.createElementNS(NS,n); for(const k in a) e.setAttribute(k,String(a[k])); return e; };
    const svg=el("svg",{viewBox:"0 0 "+W+" "+H,class:"spark",role:"img","aria-label":"Signal strength over the last 7 days. "+words});
    for(const [v,c] of [[-90,"g"],[-105,"f"]]) svg.append(el("line",{x1:0,x2:W,y1:Y(v),y2:Y(v),class:"ref "+c}));
    let d="", prev=0;
    for(const p of pts){ const ms=Date.parse(p.t); d += (d && ms-prev<=2.5*3600e3 ? " L" : " M")+X(ms)+" "+Y(p.rsrp); prev=ms; }
    svg.append(el("path",{d:d.trim(),class:"ln"}));
    wrap.append(svg, h("p",{class:"axis"},h("span",{text:"7 days ago"}),h("span",{text:"green = good · red = poor"}),h("span",{text:"now"})));
  }
  wrap.append(h("p",{class:"note"+(t.verdict==="worse"?" warn":""),text:words}));
  return wrap;
}
/* The Helios IP speaker (James, 3 Dec 2026): port 1700 on the unit's IP, inside 192.168.10.17, checked every 30 minutes
   by Tech Check. Shown beside the cameras and in What's going on; it does not change the unit's Up or Down. */
const isHelios = v => /^helios\b/i.test(String(v.k||v.name||""));
async function loadSpeakers(){
  if(!hooks || typeof hooks.loadSpeakers!=="function") return;
  try{ const res = await hooks.loadSpeakers(); if(!res || res.ok!==true) return;
    S.spk = new Map(res.speakers.map(x=>[unitKeyOf(x.unit), x])); render(); }catch(_){ /* the card simply leaves the speaker out */ }
}
/* Camera port checks (James, 16 Dec 2026): COS's own 15-minute check of each Star4Live camera's own port, read with
   the speakers. Best effort: without it the card shows Star4Live alone, as before. */
// A recheck is scoped to this account, camera assignment and open board instance.
const rechecks=new Map();
let pulses=new Map(), pulseReady=false;
function resetPulse(){ pulses.clear(); pulseReady=false; if(S.chk?.pulse){ S.chk=null; S.busy=false; } }
async function loadLatestPulse(){
  if(!S.can || !hooks?.onCameraPulse || WALL.closed) return;
  const generation=checkGeneration;
  try {
    const rows=await hooks.onCameraPulse();
    if(!rows || generation!==checkGeneration || WALL.closed || !S.can) return;
    pulseReady=true;
    pulses=mergePulses(pulses,rows,Date.now());
    if(S.meta && !S.form) render();
  }catch{ /* The original saved feed remains available. */ }
}
function quickUnit(v){
  return !!(pulseReady && S.can && !v.mhOnly && !v.u.x && !v.identityHold && !v.mh?.rec?.review &&
    !v.mh?.rec?.flag && v.place==="field" && checkPid(v) && v.u.s==="v" && v.mh?.rec?.place==="field" &&
    !notMonitored(v.mh.rec) && S.dev[v.k]?.some(c=>!c.type));
}
async function refreshOne(v){
  if(!quickUnit(v) || S.busy || S.ccRun?.state==="run") return;
  const generation=checkGeneration;
  S.busy=true; S.chk={unit:v.id,pulse:true,state:"run",said:"Checking the direct connection and Star4Live. A split reading may need a fresh picture."}; drawPanel();
  try{
    const rows=await hooks.onCameraPulse(v.k,v.u.pid);
    if(WALL.closed || generation!==checkGeneration) return;
    const current=S.vmap[v.id];
    if(!current || !quickUnit(current) || v.u.pid!==current.u.pid || v.ip!==current.ip) throw Error("The assignment changed. Refresh again.");
    if(rows===null){ S.busy=false; return checkNow(current); }
    const fresh=mergePulses(new Map(),rows,Date.now());
    if(!fresh.size || [...fresh.values()].some(r=>r.unit!==v.k || r.pid!==v.u.pid || r.ip!==v.ip))
      throw Error("The returned cameras could not be verified.");
    pulses=mergePulses(pulses,rows,Date.now());
    rechecks.delete(v.id); S.ccRun=null;
    const unit=allViews().find(u=>u.id===v.id)?.u;
    if(!unit?.pulseAt) throw Error("Camera identities could not be verified. Refresh inventory.");
    const warning=splitReadings(S.vmap[v.id]).length;
    S.chk={unit:v.id,pulse:true,at:unit.pulseAt,state:"done",tone:unit.on?"up":unit.vd==="down"?"down":"info",
      said:unit.on+" of "+unit.n+" cameras online · "+when(unit.pulseAt)+(warning ? ". Monitoring needs confirmation." : "")};
    if(rows.some(r=>r.frameAt && Date.parse(r.frameAt)>=Date.parse(r.at))) void loadWall();
  }catch(e){
    if(generation===checkGeneration && !WALL.closed) S.chk={unit:v.id,state:"fail",said:e?.message||"Refresh failed. Try again."};
  }finally{
    if(generation===checkGeneration && !WALL.closed && S.chk?.state!=="run"){ S.busy=false; render(); }
  }
}
let portRequest=0, checkGeneration=0;
const activeCheck=v=>rechecks.get(v.id)?.read||null;
function cameraReading(v,c){
  if(c.pulse){
    const r=c.pulse;
    const status=c.st===1?"Online":c.st===0?"Offline":r.misses===1?"Checking":"Unverified";
    const star=r.star==="unknown"?"Star4Live unconfirmed":"Star4Live "+r.star;
    const direct=[r.direct===true?"Direct connection answered":r.direct===false?"No direct response":"Direct check unavailable",
      r.frameAt && "COS picture · "+when(Date.parse(r.frameAt)/1000)].filter(Boolean);
    const summary=r.votes+" of 3 passed · "+when(Date.parse(r.at)/1000);
    return {status,star,direct,summary,split:r.star!=="online" && r.votes>0,photo:!!r.frameAt,
      note:[summary,...direct,star,r.misses===1 && "Awaiting a second check"].filter(Boolean).join(" · ")};
  }
  const live=activeCheck(v);
  const evidence=cameraEvidence(v.k,c,S.dev[v.k]||[],WALL.cams,S.cc,live,v.u.t,Date.now());
  const base=camState(c,null,null,null,Date.now(),when);
  if(!evidence) return base;
  const {pictureAt,portAt,starAt,hit,failedAt}=evidence;
  const direct=[pictureAt && "COS picture · "+when(pictureAt),portAt && "Camera answered on port "+c.p+" at "+when(portAt)].filter(Boolean);
  if(c.st===0 && direct.length){
    const star="Star4Live offline"+(starAt ? " · "+when(starAt) : "");
    const laterMiss=failedAt>Math.max(pictureAt,portAt);
    if(laterMiss) direct.push("No port response at "+when(failedAt));
    return {status:laterMiss?"Offline":"Reachable",tone:laterMiss?"bad":"warn",note:direct.join(". ")+". "+star,
      split:!laterMiss,photo:!!pictureAt,direct,star};
  }
  if(c.st===0 && failedAt) return {...base,note:"No answer on port "+c.p+" at "+when(failedAt)+". Star4Live offline"+(starAt ? " · "+when(starAt) : "")};
  if(c.st===1 && hit?.starLive && hit.star==="online" && live?.starRead) return {...base,note:"Star4Live online · "+when(starAt)};
  return base;
}
function splitReadings(v){
  if(v?.u?.s!=="v" || (!["down","issues"].includes(v.status) && !v.u.pulseAt) || v.place!=="field") return [];
  return (S.dev?.[v.k]||[]).filter(c=>(c.pulse || c.st===0) && !c.type).map(c=>({...cameraReading(v,c),name:c.name})).filter(x=>x.split);
}
function evidenceBox(v){
  const split=splitReadings(v);
  if(!split.length) return null;
  return h("section",{id:"cameraEvidence",role:"status","aria-label":"Camera and monitoring status"},
    h("strong",{text:"Check monitoring"}),
    split.map(x=>h("div",null,h("b",{text:x.name+(x.summary ? " · "+x.status+" · "+x.summary : "")}),h("span",{class:"direct",text:x.direct.join(" · ")}),h("span",{class:"provider",text:x.star}))),
    h("small",{text:v.u.pulseAt ? "Camera contact does not confirm alerts or recording. Verify monitoring separately." : "Open Cameras and tap Recheck cameras to check both connections."}));
}
async function loadCamChecks(){
  void loadLatestPulse();
  if(!hooks || !hooks.recheck || typeof hooks.recheck.read!=="function") return;
  const request=++portRequest;
  try{ const res = await hooks.recheck.read(); if(request!==portRequest || WALL.closed || !res || res.ok!==true) return;
    S.cc = portIndex(res.cameras);
    render();
  }catch(_){ /* Star4Live alone */ }
}
const canRecheck = (v, list) => !!(hooks && hooks.recheck && typeof hooks.recheck.check==="function") && v.u.s==="v" && !v.mhOnly && !nvrOnly(v) && list.some(c=>c.p);
function recheckBar(v, list){
  if(!canRecheck(v, list)) return null;
  const mine = S.ccRun && S.ccRun.unit===v.id ? S.ccRun : null, busy = !!(mine && mine.state==="run") || !!(S.busy && S.chk?.unit===v.id && S.chk?.state==="run");
  const live = activeCheck(v);
  const said = quickUnit(v) ? (busy ? "Checking camera contact…" : "Refresh the direct connection and Star4Live. A split reading may need a picture.") : busy ? "Opening each camera's port and asking Star4Live…" : mine && mine.state==="fail" ? mine.said : live ? recheckLine(live, when)
    : "Checks each camera's own web port now and asks Star4Live again.";
  return h("div",{class:"recheck"},h("button",{class:"rk",type:"button",disabled:busy,"aria-busy":String(busy),onclick:()=>recheckCams(v)},busy ? "Checking…" : "Recheck cameras"),
    h("p",{class:"note"+(mine && mine.state==="fail" ? " s-down" : ""),role:"status",text:said}));
}
async function recheckCams(v){
  if(S.busy || S.ccRun && S.ccRun.state==="run") return;
  if(quickUnit(v)) return refreshOne(v);
  const generation=checkGeneration;
  S.ccRun={unit:v.id, state:"run"}; drawPanel();
  try{
    const res = await hooks.recheck.check(v.k);
    if(generation!==checkGeneration || WALL.closed) return;
    const current=S.units.find(x=>x.id===v.id);
    if(!res?.ok) throw Error(res?.error || "The camera check did not answer. Try again.");
    if(!current || current.pid!==v.u.pid || current.ip!==v.u.ip ||
       !matchingCheck(v.k,S.dev[v.k]||[],res.data,current.t,Date.now()))
      throw Error("The camera list or reading changed. Check again.");
    rechecks.set(v.id,{read:res.data,pid:current.pid,ip:current.ip});
    S.ccRun={unit:v.id,state:"done"};
  }catch(err){
    if(generation!==checkGeneration || WALL.closed) return;
    S.ccRun={unit:v.id,state:"fail",said:err?.message || "The camera check did not answer. Try again."};
  }
  render();
}
function speakerOf(v){
  if(!S.spk || !isHelios(v) || v.mhOnly) return null;
  const x = S.spk.get(unitKeyOf(v.k)) || S.spk.get(unitKeyOf(v.name));
  if(!x){ if(v.place!=="field") return null; return {st:"unk", ip:"", text: v.ip ? "Not checked yet. The check runs every 30 minutes." : "No IP saved for this unit, so the speaker cannot be checked."}; }
  const t = Date.parse(x.at), fresh = isFinite(t) && Date.now()-t < SPEAKER_FRESH_MS;
  if(!fresh) return {st:"unk", ip:x.ip, at:t, text:"No current reading · last check "+when(t/1000)};
  return x.ok ? {st:"on", ip:x.ip, at:t, text:"Answering on port "+SPEAKER_PORT+" · "+when(t/1000)}
    : {st:"off", ip:x.ip, at:t, lo: x.lastOk ? Date.parse(x.lastOk)/1000 : 0, text:"Not answering on port "+SPEAKER_PORT+" · "+when(t/1000)+(x.lastOk ? " · last answered "+when(Date.parse(x.lastOk)/1000) : "")};
}
function speakerRow(v, ip){
  const sp=speakerOf(v); if(!sp) return null;
  const at = ip || sp.ip;
  const status=sp.st==="on" ? "Online" : sp.st==="off" ? "Offline" : "No reading";
  return deviceRow((v.name||v.k)+" / IP speaker",status,sp.lo ? "Offline since "+when(sp.lo) : "",
    at ? h("span",{class:"camaddr"},h("b",{text:at+":"+SPEAKER_PORT}),h("small",{text:"Inside 192.168.10.17"}),copyBtn(at+":"+SPEAKER_PORT,"Address copied.")) : null,
    at ? h("span",{class:"camlinks"},h("a",{class:"lk camlk",href:"http://"+at+":"+SPEAKER_PORT,target:"_blank",rel:"noopener noreferrer"},"Web")) : null,"speaker");
}
let routerRequest=0;
function clearRouters(){
  ++routerRequest;
  S.rd=null; S.routerInventory=null; S.routerProducts=null; S.routerDetails=null; S.routerCheck=null;
  S.rt=null; S.rr=null; S.cr=null; S.avl=null; S.restartShopOnly=true;
}
onWin("cos-private-data-invalidated",()=>{ resetPulse(); checkGeneration++; portRequest++; rechecks.clear(); S.cc=null; S.ccRun=null; clearRouters(); if(S.meta) render(); });
cleanups.push(clearRouters);
async function loadRouters(check=null){
  if(!hooks || typeof hooks.loadRouters!=="function" || (!check && S.routerCheck?.pending)) return;
  const request=++routerRequest;
  let timer, res;
  if(check){ S.routerCheck=check; drawPanel(); }
  try{
    const read=hooks.loadRouters();
    res=await (check ? Promise.race([read,new Promise(resolve=>{ timer=setTimeout(()=>resolve(null),20000); })]) : read);
  }catch(_){ /* Keep the previous snapshot. A requested check must explicitly report failure. */ }
  finally { clearTimeout(timer); }
  if(request!==routerRequest) return;
  if(res?.denied){
    clearRouters();
    if(check && S.openId===check.id) toast("Sign in as Owner or IT to check router links.");
  }else if(res?.ok && res.data && (!S.routerProducts || res.data.inventory)){
    S.rd = indexRouters(res.data.routers);
    S.routerDetails=res.data;
    S.routerInventory = new Map((res.data.inventory || []).filter(i=>i.unit).map(i=>[unitKeyOf(i.unit),i]));
    S.routerProducts=res.data.inventory ? new Map(res.data.inventory.map(i=>[i.productId,i])) : null;
    S.restartShopOnly = res.data.restartShopOnly!==false;
    if(check) S.routerCheck={...check,pending:false};
  }else if(check) S.routerCheck={...check,pending:false,error:true};
  else return;
  if(S.meta) render(); else if(S.openId) drawPanel();
  if(S.view==="punch" && S.meta) drawPunch();
}
/* The cameras COS has as off right now, by name, with when each was last online. The camera list first.
   With no list, each name is looked up on the health rows. A missing time stays 0. The unit's newest connection is not used. */
function offCams(v){
  const list = S.dev && S.dev[v.k];
  if(list && list.length) return list.filter(c=>c.st===0).map(c=>({name:c.name, since:c.lo||0}));
  return v.u.bad ? v.u.bad.split(";").map(x=>x.trim()).filter(Boolean).map(name=>({name, since: offCameraSince(v.k, name, S.health, feedNowMs())})) : [];
}
/* Out of power means the battery reading itself is low (under 20%), from a current reading. A Victron alarm on a full battery
   (Felix found 95% flagged) is shown as an alarm on the card, but it is not a reason to tell a tech the unit ran out of power. */
function lowBattery(pw){ return !!(pw && pw.q!=="off" && pw.q!=="stale" && pw.q!=="none" && typeof pw.b==="number" && pw.b<20); }
/* The menu and its content share the actual boxes returned for this unit and sign-in.
   Keep the nodes mounted so changing tools does not discard a draft or restart a job. */
function showCardSection(id, navigate=true){
  const area=$("cardSections");
  if(!area) return;
  const previous=S.section, box=id && $(id);
  if(id && box?.parentElement!==area) return;
  if(previous==="cardCamSet" && previous!==id) CAMSET?.pause();
  S.section=id;
  for(const part of area.children){
    const active=part===box;
    if(!active && !part.hidden) part.querySelectorAll("video").forEach(video=>video.pause());
    part.hidden=!active;
    if(part instanceof HTMLDetailsElement && part.open!==active) part.open=active;
  }
  const grid=$("cardTools");
  const back=$("cardBack");
  back.hidden=area.hidden=!id;
  for(const tile of grid.querySelectorAll("button[aria-controls]")){
    tile.setAttribute("aria-expanded",String(tile.getAttribute("aria-controls")===id));
  }
  if(!navigate) return;
  if(box){
    const heading=box.querySelector(":scope > summary, :scope > h3") || box;
    if(heading.tagName!=="SUMMARY") heading.tabIndex=-1;
    heading.focus({preventScroll:true});
    // Keep whole rows of tools in sight above the newly opened section. On a
    // short screen leave space for the section title and its first controls.
    const room=Math.max(0,$("sheet").clientHeight-350);
    const firstTop=grid.getBoundingClientRect().bottom-room;
    const firstRow=[...grid.children].find(tile=>tile.getBoundingClientRect().top>=firstTop);
    (firstRow || back).scrollIntoView({block:"start"});
  }else{
    grid.querySelector('[aria-controls="'+previous+'"]')?.focus({preventScroll:true});
    grid.scrollIntoView({block:"nearest"});
  }
}
const toolNames=new Intl.Collator("en",{sensitivity:"base"});
function toolsBar(v, sections, result){
  const checking = S.chk && S.chk.unit===v.id && S.chk.state==="run";
  const quick=quickUnit(v), enabled=pulseReady && S.can && v.place==="field" && !!checkPid(v) && !v.identityHold && !v.mh?.rec?.review && !v.mh?.rec?.flag;
  const unavailable = !hooks || typeof hooks.onCheckUnit!=="function" ? "This check is not available in this view."
    : !checkPid(v) ? "No verified mHelp A# is available for this check."
    : v.place!=="field" ? "Live connection check is for Field equipment." : "";
  const tiles=sections.map(({label,box,notice,href})=>{
    if(href) return jumpTile(h("a",{class:"card-jump card-app",href,target:"_blank",rel:"noopener noreferrer"},label),label);
    return jumpTile(h("button",{
      class:"card-jump",type:"button",disabled:!box,"aria-controls":box?.id,
      onclick:()=>showCardSection(S.section===box.id ? null : box.id)
    },label,notice ? h("small",{class:box?"attention":null,text:notice}) : null),label);
  });
  return h("div",{class:"tools"},h("button",{class:"tool t-ck",...(enabled?{id:"unitRefresh"}:{}),type:"button",disabled:S.busy || Boolean(unavailable) || (quick && S.ccRun?.state==="run"),"aria-busy":String(Boolean(checking)),onclick:()=>quick ? refreshOne(v) : checkNow(v)},
    h("b",{text:checking ? "Checking…" : enabled ? "Refresh unit" : "Check this unit now"}),
    h("span",{text:checking ? "Waiting for the latest result" : unavailable || quick && "Two of three checks confirm camera contact" || "Run a live connection check"})),
    result,
    h("div",{id:"cardTools",class:"card-shortcuts",role:"group","aria-label":"Camera card sections"},tiles));
}
/* The shortcut keeps its label as its first child (tests and screen readers read it); the icon is appended and shown first by CSS. */
function jumpTile(el, label){ boldPaint(el, label); const i=el.querySelector(".fi"); if(i){ el.append(i); i.style.order="-1"; } return el; }
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
/* Cards show the last part of an IP only. Copy IP and the unit links still use the whole address. */
/* James, 3 Dec 2026: the card shows the full IP to him and IT (only they see the board). Printed IT sheets keep the last digits only. */
const ipCard = ip => String(ip||"");
const ipShort = ip => { ip=String(ip||""); return IPV4.test(ip) ? "ending ."+ip.split(".")[3] : ip; };
function openBox(v){
  const u=v.u, m = S.mh && S.rec ? S.rec.match[v.id] : (v.mhOnly ? {rec:v.rec} : null), sys=[], own=[];
  const lk=(label,url)=>h("a",{class:"lk",href:url,target:"_blank",rel:"noopener noreferrer"},label);
  /* James, 25 Nov: keep the Star4Live button, and a VCC button (Vigilant Control Center, the address he gave). */
  if(u.s==="v"){ sys.push(lk("VCC","https://www.vigilantcontrolcenter.com/login")); sys.push(lk("Star4Live","https://global.star4live.com/userWeb/device/device-management")); }
  if(u.rs || u.rr || u.ri) sys.push(lk("InHand routers","https://iot.inhandnetworks.com/device/list"));
  if(v.type==="Helios" || /^Helios/.test(v.type)) sys.push(lk("Victron VRM","https://vrm.victronenergy.com/"));
  sys.push(lk("Watchful","https://v2.watchful.co.nz/alerts"));
  if(v.ip && IPV4.test(v.ip)){
    const ports = u.s==="v" && nvrOnly(v) ? NVR_WEB_PORTS.map(p=>["Web :"+p,"http",p]) : u.s==="v" && nvrWeb(v) ? [...NVR_WEB_PORTS.map(p=>["Web :"+p,"http",p]),["Port 1400","http",1400],["Port 1500","http",1500],["Port 1600","http",1600],["Port 1700","http",1700]] : u.s==="a" ? [["Web","http",80],["HTTPS","https",443],["HTTPS 8443","https",8443]] : u.s==="v" ? [["Port 80","http",80],["Port 1400","http",1400],["Port 1500","http",1500],["Port 1600","http",1600],["Port 1700","http",1700]] : [];
    for(const [label,proto,port] of ports) own.push(lk(label, proto+"://"+v.ip+((port===80||port===443) ? "" : ":"+port)));
  }
  // Do not offer a second route around a disputed link in Other apps.
  const ih=inhandNow(u), routerIP=ih.st && ih.r?.ip, routerPort=ih.r?.port;
  if(routerIP && IPV4.test(routerIP) && /^\d+$/.test(routerPort)) own.push(lk("Router page", "http://"+routerIP+":"+routerPort));
  /* SIM and cell signal (James, 25 Nov): carrier coverage at the site, carrier outages, and Simetry to work on the SIM.
     Simetry opens its own sign-in page; the long sign-in link James pasted expires, so it is not kept. */
  const sim=[lk("Coverage map","https://map.coveragemap.com/"), lk("Downdetector","https://downdetector.com/"), lk("Simetry","https://simetry.onelogin.com/login2/")];
  const copy = v.ip ? h("button",{class:"lk",type:"button",onclick:()=>{ try{ navigator.clipboard.writeText(v.ip).then(()=>toast("IP copied."),()=>toast("Couldn't copy the IP in this view.")); }catch(_){ toast("Couldn't copy the IP in this view."); } }},"Copy IP") : null;
  return h("div",{class:"box"},h("h3",{text:"Open"}),
    v.ip ? h("p",{class:"ipline",text:v.ip}) : null,
    h("div",{class:"links"},sys,copy),
    h("p",{class:"note",style:"margin-top:10px",text:"SIM and cell signal: check the carrier's coverage at the site, look for a carrier outage, and work on the SIM in Simetry."}),
    h("div",{class:"links simtools"},sim),
    own.length ? h("p",{class:"note",style:"margin-top:10px",text:"This unit's own pages. They only open if the unit is online and your network can reach it."}) : null,
    own.length ? h("div",{class:"links"},own) : null); }
function logBox(){ return null; }
/* Email a vendor (James, 25 Nov): cancel a SIM with Vendera or Simetry, or add / remove / swap a unit at an Eyeforce
   account (Stages and Watchful). The server keeps one template per request, the same every time; the card fills the
   blanks it knows, shows the exact email, and sends it with one tap. The server verifies the sender for every action. */
/* Email the customer (James, 19 Dec 2026: "When cameras go down, there needs to be a way for me to click it and send the
   email to the customer we have on file, with the standard email we send when it goes down"). The server
   (cos-customer-down-mail) holds the template, reads the contact card in mHelp and checks the customer's replies; this
   only shows the exact email and sends it on a second, deliberate tap. */
const CM = { key:null, denied:false, busy:false, prev:null, err:"", done:null, recent:null };
function custDown(v){ return v.place==="field" && (v.status==="down" || v.status==="issues"); }
function custBox(v){
  if(!hooks || !hooks.customer || CM.denied || v.place!=="field") return null;
  const pid=String(v.mh?.rec?.id || v.u?.pid || "").trim();
  if(CM.key!==v.name+"|"+pid){
    Object.assign(CM,{key:v.name+"|"+pid,busy:false,prev:null,err:"",done:null,recent:null});
    if(pid) hooks.customer.recent(pid).then(r=>{ if(CM.key===v.name+"|"+pid){ CM.recent=r; if(S.section==="custBox") drawPanel(); } }).catch(()=>{});
  }
  const box=h("div",{class:"box ven",id:"custBox"},h("h3",{text:"Email the customer"}));
  if(!pid){ box.append(h("p",{class:"note",text:"This unit has no A# link to mHelp, so COS does not know the customer. Add the A# under Fix record first."})); return box; }
  const again=()=>{ if(S.section==="custBox") drawPanel(); };
  const prepare=async()=>{
    CM.busy=true; CM.err=""; CM.done=null; again();
    try{ CM.prev=await hooks.customer.preview(pid); if(CM.prev?.google && hooks.customer.ready) hooks.customer.ready().catch(()=>{}); }
    catch(e){ if(/owner or approved IT/i.test(String(e?.message))) CM.denied=true; CM.err=String(e?.message||e); CM.prev=null; }
    CM.busy=false; again();
  };
  if(CM.done){
    box.append(h("p",{class:"note s-up",role:"status",text:"Sent to "+CM.done.to.join(", ")+(CM.done.cc.length?" (cc "+CM.done.cc.join(", ")+")":"")+"."}));
  } else if(!CM.prev){
    box.append(h("p",{class:"note",text:"Sends the standard offline email to the customer contact on file in mHelp, with IT copied. You see the exact email first; nothing goes until you press Send."}),
      CM.err ? h("p",{class:"note s-down",role:"alert",text:CM.err}) : null,
      h("div",{class:"vbtns"},h("button",{class:"vbtn vsend",type:"button",disabled:CM.busy,"aria-busy":CM.busy?"true":"false",onclick:prepare},CM.busy?"Checking the contact and replies…":"Prepare the email")));
  } else {
    const m=CM.prev.mail;
    box.append(
      h("dl",{class:"kv"},h("dt",{text:"Customer"}),h("dd",{text:CM.prev.customer}),h("dt",{text:"To"}),h("dd",{text:m.to.join(", ")}),
        m.cc.length?h("dt",{text:"Cc"}):null,m.cc.length?h("dd",{text:m.cc.join(", ")}):null,h("dt",{text:"From"}),h("dd",{text:m.from}),
        h("dt",{text:"Subject"}),h("dd",{text:m.subject})),
      h("pre",{class:"cmbody",text:m.body}),
      ...CM.prev.warnings.map(w=>h("p",{class:"note s-issues",text:w})),
      CM.prev.blocked && CM.prev.google ? h("p",{class:"note s-issues",text:"Before sending, COS checks this customer's replies in your Gmail. Send opens Google once so COS can read them; if anyone asked to be taken off, nothing is sent."})
        : CM.prev.blocked ? h("p",{class:"note s-down",role:"alert",text:CM.prev.blocked}) : h("p",{class:"note",text:"Replies from this customer were checked: nobody asked to be taken off."}),
      CM.err ? h("p",{class:"note s-down",role:"alert",text:CM.err}) : null,
      h("div",{class:"vbtns"},
        h("button",{class:"vbtn vsend",type:"button",disabled:CM.busy||(!!CM.prev.blocked&&!CM.prev.google),onclick:async()=>{
          CM.busy=true; CM.err=""; again();
          try{ CM.done=await hooks.customer.send(pid,CM.prev.fingerprint,crypto.randomUUID(),CM.prev.blocked?CM.prev.google:null); CM.prev=null;
            hooks.customer.recent(pid).then(r=>{ CM.recent=r; again(); }).catch(()=>{}); toast("Email sent to the customer"); }
          catch(e){ CM.err=String(e?.message||e); }
          CM.busy=false; again();
        }},CM.busy?"Sending…":"Send to "+(m.to.length===1?m.to[0]:m.to.length+" contacts")),
        h("button",{class:"vbtn alt",type:"button",disabled:CM.busy,onclick:()=>{ CM.prev=null; CM.err=""; again(); }},"Cancel")));
  }
  const sent=(CM.recent||[]).filter(r=>r.state!=="failed").slice(0,5);
  if(sent.length) box.append(h("p",{class:"vlabel",text:"Sent before"}),h("ul",{class:"hist"},sent.map(r=>h("li",{text:(r.sent_at?when(secOf(r.sent_at)):when(secOf(r.at)))+" · "+(r.by||"COS")+" · to "+(r.to||[]).join(", ")+(r.state==="sent"?"":" · "+(r.state==="review"?"not confirmed, check IT Sent mail":r.state))}))));
  return box;
}
const VEN = { conn:null, denied:false, unit:null, tpls:null, err:"", kind:null, vals:{}, mail:null, missing:[], busy:false, result:null, id:null, recent:null, open:{}, cams:0, camMsg:"", form:null, account:null, acct:null };
function vendorBox(v, mm){
  if(!hooks || !hooks.vendor || VEN.denied) return null;
  const product=String(v.u?.pid||"").trim()||undefined;
  if(VEN.unit!==v.name || VEN.product!==product){
    Object.assign(VEN,{unit:v.name,product,kind:null,vals:{},mail:null,review:null,missing:[],result:null,id:null,recent:null,account:null,acct:null,busy:false});
    vendorRecentLoad(v.name); vendorAccountLoad(v.name);
  }
  const box=h("div",{class:"box ven",id:"venBox"},h("h3",{text:"Email a vendor"}));
  if(!VEN.tpls){
    if(!VEN.err && !VEN.busy){ VEN.busy=true; hooks.vendor.templates().then(t=>{ VEN.tpls=t; VEN.err=""; if(typeof hooks.vendor.check==="function") hooks.vendor.check().then(c=>{ VEN.conn=c; drawPanel(); },()=>{}); },e=>{ if(e&&e.denied) VEN.denied=true; else VEN.err=(e&&e.message)||"Vendor emails are not available right now."; }).finally(()=>{ VEN.busy=false; drawPanel(); }); }
    box.append(h("p",{class:"note",text: VEN.err || "Loading…"})); return box;
  }
  const a=VEN.account||{}, rec=product && mm?.rec.id===product && !mm.fuzzy ? mm.rec : null;
  const known={unit:v.name, customer:(a.customer||rec?.cust||"").split(":")[0].trim(), site:a.site||v.site||a.customer||"",
    address:a.address||rec?.addr||v.u?.ta||v.u?.ad||"", eye:a.eye||"", sim:a.sim||"", job:a.job||"",
    date:new Intl.DateTimeFormat("en-US",{timeZone:TZ,month:"2-digit",day:"2-digit",year:"numeric"}).format(new Date())};
  const start=kind=>{ const t=VEN.tpls[kind]; VEN.kind=kind; VEN.mail=null; VEN.missing=[]; VEN.result=null; VEN.id=crypto.randomUUID();
    VEN.vals=Object.assign({}, t.defaults||{}, Object.fromEntries(t.fields.map(f=>[f.key, known[f.key]!==undefined ? known[f.key] : (t.defaults||{})[f.key]||""])));
    VEN.open={}; VEN.cams=0; VEN.camMsg=""; VEN.form=null;
    // Eyeforce forms: today's date, and the unit's cameras from COS for the camera tab (an account add only; a swap asks which unit went in).
    if(t.form){
      if(t.fields.some(f=>f.key==="s_sun_start")) VEN.vals.cams_total=VEN.vals.cams_total||String((v.u&&v.u.n)||"");
      VEN.cams=1; if(kind==="monitor_add") vendorCams(v.name); }
    drawPanel(); };
  const groups=[["SIM card",["sim_cancel_vendera","sim_cancel_simetry"]],["Monitoring account (Stages and Watchful)",["monitor_add","monitor_remove","monitor_swap"]]];
  const c=VEN.conn, owner=!!VEN.tpls.sim_cancel_vendera;
  if(c && (!c.account_ok || c.can_send===false)) box.append(h("p",{class:"note s-down",role:"alert",text:c.error||"Check your company Gmail connection before sending."}));
  else if(owner && c && (c.can_edit_sheets===false || c.sheet_opens===false)) box.append(h("p",{class:"note s-issues",text:"COS can send the emails, but it cannot write to the deactivation sheet yet. After a SIM or monitoring cancellation, add the row by hand."}));
  if(!VEN.kind){
    if(c?.email) box.append(h("p",{class:"note",text:"From "+c.email+" · IT copied"}));
    box.append(h("p",{class:"note",text:owner?"Review the details before you send.":"Fill in Eyeforce's form here. Review the attachment and send from your company Gmail."}));
    const info=h("div",{class:"vinfo"},h("b",{text:known.site||known.unit}));
    for(const line of [known.customer!==known.site && known.customer,known.address,
        [known.unit,(a.product||product) && "A# "+(a.product||product),v.u?.n && v.u.n+(Number(v.u.n)===1?" camera":" cameras")].filter(Boolean).join(" · "),
        known.job && "mHelp job "+known.job, known.sim && "SIM "+known.sim]){
      if(line) info.append(h("small",{text:line}));
    }
    const acct=vendorAccountRow(v); if(acct) info.append(acct);
    box.append(info);
    const approvalLabels={sim_cancel_vendera:"Cancel SIM: Vendera",sim_cancel_simetry:"Cancel SIM: Simetry",monitor_remove:"Remove account"};
    if(Object.keys(approvalLabels).some(k=>!VEN.tpls[k])){
      box.append(h("p",{class:"note",id:"venOwnerOnly",text:"Only the owner can send SIM cancellation or monitoring account removal requests."}));
    }
    for(const [label,kinds] of groups){
      const buttons=kinds.flatMap(k=>VEN.tpls[k]
        ? [h("button",{class:"vbtn",type:"button",disabled:!!hooks.vendor.account && !VEN.account,onclick:()=>start(k)},VEN.tpls[k].button)]
        : approvalLabels[k] ? [h("button",{class:"vbtn",type:"button",disabled:true,"aria-describedby":"venOwnerOnly"},
            approvalLabels[k])] : []);
      if(buttons.length) box.append(h("p",{class:"vlabel",text:label}),h("div",{class:"vbtns"},...buttons));
    }

  } else {
    const t=VEN.tpls[VEN.kind];
    box.append(h("div",{class:"vhead"},h("b",{text:t.title}),h("button",{class:"lk",type:"button",disabled:VEN.busy,onclick:()=>{ VEN.kind=null; drawPanel(); }},"Back")));
    if(VEN.kind==="monitor_remove" && a.shared>1 && !VEN.result)
      box.append(h("p",{class:"note s-issues",role:"alert",text:a.shared+" units are at this site. This email asks Eyeforce to remove the entire account."}));
    if(VEN.kind==="monitor_add" && a.eye && !VEN.result)
      box.append(h("p",{class:"note s-issues",text:"This site already has "+a.eye+". Only continue if you need a separate new account."}));
    if(VEN.result){
      const r=VEN.result, ok=r.state==="sent";
      box.append(h("p",{class:"big "+(ok?"s-up":"s-down"),role:ok?"status":"alert",text: ok ? "Sent to "+t.to+"." : r.state==="review" ? r.error : "Not sent. "+(r.error||"")}));
      if(ok && r.warning) box.append(h("p",{class:"note s-issues",role:"alert",text:r.warning}));
      if(ok && t.sheet) box.append(h("p",{class:"note",text: /^added/.test(r.sheet) ? "Added to the deactivation sheet ("+r.sheet.replace(/^added /,"")+")." : "The deactivation sheet was NOT updated ("+r.sheet+"). Add the row by hand."}));
      box.append(h("div",{class:"vbtns"},h("button",{class:"vbtn",type:"button",onclick:()=>{ VEN.kind=null; VEN.result=null; drawPanel(); }},"Done")));
    } else if(VEN.mail){
      const m=VEN.mail;
      if(VEN.review?.client) {
        const email=m.fromEmail, id=VEN.id;
        const verify=h("button",{type:"button",class:"lk",disabled:VEN.busy,onclick:async()=>{
          if(VEN.busy) return;
          VEN.busy=true; VEN.sendError=""; drawPanel();
          try{
            const result=await hooks.vendor.verify({email,google_client:VEN.review.client});
            if(VEN.id===id) VEN.conn=result;
          }catch(e){ if(VEN.id===id) VEN.sendError=e.message||"Google did not verify this mailbox."; }
          if(VEN.id===id){ VEN.busy=false; drawPanel(); }
        }},"Check Gmail without sending");
        box.append(h("p",{class:"note"},"When you send, choose "+email+" in Google. ",
          c?.verified && c.email===email ? "Gmail verified." : verify));
      }
      if(VEN.sendError) box.append(h("p",{class:"note s-down",role:"alert",text:VEN.sendError}));
      box.append(h("dl",{class:"kv"},h("dt",{text:"From"}),h("dd",{text:m.fromEmail}),h("dt",{text:"To"}),h("dd",{text:m.to}),h("dt",{text:"Copy"}),h("dd",{text:m.cc}),h("dt",{text:"Subject"}),h("dd",{text:m.subject}),
          VEN.form?h("dt",{text:"Attached"}):null, VEN.form?h("dd",{},VEN.form," ",h("button",{class:"lk",type:"button",disabled:VEN.busy,onclick:()=>vendorOpenForm()},"Open it")):null),
        h("pre",{class:"vmail",text:m.body}),
        h("div",{class:"vbtns"},
          h("button",{class:"vbtn vsend",type:"button",disabled:VEN.busy,onclick:()=>vendorSend()},VEN.busy?"Sending…":"Send email"),
          h("button",{class:"vbtn alt",type:"button",disabled:VEN.busy,onclick:()=>{ VEN.mail=null; drawPanel(); }},"Change something")));
    } else if(t.form){
      vendorFormFields(t, box);
      if(VEN.missing.length) box.append(h("p",{class:"note s-down",role:"alert",text:"Fill in: "+VEN.missing.join(", ")}));
      box.append(h("div",{class:"vbtns"},h("button",{class:"vbtn vsend",type:"button",disabled:VEN.busy,onclick:()=>vendorPreview()},VEN.busy?"Preparing…":"Preview email and form")));
    } else {
      for(const f of t.fields){
        const input=f.long ? h("textarea",{class:"tin",rows:"3","aria-label":f.label,oninput:e=>{ VEN.vals[f.key]=e.target.value; }},VEN.vals[f.key]||"")
          : h("input",{class:"tin",type:"text","aria-label":f.label,value:VEN.vals[f.key]||"",oninput:e=>{ VEN.vals[f.key]=e.target.value; }});
        box.append(h("label",{class:"mgfield"},f.label+(f.required?"":" (optional)"),input,f.hint?h("span",{class:"note",text:f.hint}):null));
      }
      if(VEN.missing.length) box.append(h("p",{class:"note s-down",role:"alert",text:"Fill in: "+VEN.missing.join(", ")}));
      box.append(h("div",{class:"vbtns"},h("button",{class:"vbtn vsend",type:"button",disabled:VEN.busy,onclick:()=>vendorPreview()},VEN.busy?"Preparing…":"Preview email")));
    }
  }
  if(VEN.recent && VEN.recent.length) box.append(h("p",{class:"vlabel",text:"Sent for "+v.name}),
    ...VEN.recent.map(r=>h("p",{class:"note",text:(r.state==="sent"?"Sent":r.state==="review"?"Check Sent folder":"Not sent")+" · "+r.subject+" · "+r.by+(r.at?" · "+when(Math.round(Date.parse(r.at)/1000)):"")})));
  return box;
}
// The Eyeforce form, section by section, with Eyeforce's own drop-down lists.
function vendorFormFields(t, box){
  const vals=VEN.vals, sections=[];
  for(const f of t.fields){ const sec=f.section||""; let s=sections.find(x=>x.name===sec); if(!s){ s={name:sec,fields:[]}; sections.push(s); } s.fields.push(f); }
  const control=(f, label)=>{
    const set=e=>{ vals[f.key]=e.target.value; };
    let input;
    if(f.options){ input=h("select",{class:"tin","aria-label":label||f.label,onchange:set},h("option",{value:""},f.required?"Pick":"—"),
        ...f.options.map(o=>h("option",{value:o,selected:vals[f.key]===o},(f.labels&&f.labels[o])||o)));
      if(vals[f.key] && !f.options.includes(vals[f.key])) input.append(h("option",{value:vals[f.key],selected:true},vals[f.key])); }
    else if(f.long) input=h("textarea",{class:"tin",rows:"3","aria-label":label||f.label,oninput:set},vals[f.key]||"");
    else input=h("input",{class:"tin",type:f.secret?"password":"text",autocomplete:f.secret?"new-password":"off","aria-label":label||f.label,value:vals[f.key]||"",oninput:set});
    return input;
  };
  const blank=s=>s.fields.filter(f=>f.required && !(vals[f.key]||"").trim()).length;
  sections.forEach((s,i)=>{
    const open = VEN.open[s.name]!==undefined ? VEN.open[s.name] : i===0;
    const left=blank(s);
    const d=h("details",{class:"vsec",open:open,ontoggle:e=>{ VEN.open[s.name]=e.target.open; }},
      h("summary",{},h("span",{text:s.name}),h("span",{class:"vcount"+(left?" s-down":""),text:left?left+" to fill":"✓"})));
    const days=s.fields.filter(f=>f.group==="day"), cams=s.fields.filter(f=>f.group==="cam"), rest=s.fields.filter(f=>!f.group);
    for(const f of rest) d.append(h("label",{class:"mgfield"},f.label+(f.required?"":" (optional)"),control(f),f.hint?h("span",{class:"note",text:f.hint}):null));
    if(days.length){
      const rows=[]; for(const f of days){ const m=/^(\w)_(\w+)_(start|end|cams)$/.exec(f.key); if(!m) continue; let r=rows.find(x=>x.k===m[1]+m[2]); if(!r){ r={k:m[1]+m[2],p:m[1],d:m[2],name:f.label.replace(/ (start|end|cameras)$/,""),f:{}}; rows.push(r); } r.f[m[3]]=f; }
      const p=rows[0].p;
      d.append(h("div",{class:"vbtns"},h("button",{class:"vbtn alt",type:"button",onclick:()=>{ const a=vals[p+"_sun_start"], b=vals[p+"_sun_end"];
        if(!a||!b){ toast("Pick Sunday's start and end first."); return; }
        for(const r of rows) if(r.p===p && r.d!=="sun" && ["mon","tue","wed","thu","fri","sat"].includes(r.d)){ vals[r.k[0]+"_"+r.d+"_start"]="Same as above"; vals[r.k[0]+"_"+r.d+"_end"]="Same as above"; }
        drawPanel(); }},"Same hours every day")));
      const grid=h("div",{class:"vdays"},h("b",{text:"Day"}),h("b",{text:"Start"}),h("b",{text:"End"}),h("b",{text:"Cameras"}));
      for(const r of rows) grid.append(h("span",{class:"vday",text:r.name+(r.f.start&&r.f.start.required?" *":"")}),
        control(r.f.start,r.name+" start"),control(r.f.end,r.name+" end"),r.f.cams?control(r.f.cams,r.name+" cameras"):h("span"));
      d.append(grid);
    }
    if(cams.length){
      const unitFor = t.fields.some(f=>f.key==="new_unit") ? "new_unit" : "unit";
      d.append(h("div",{class:"vbtns"},
        h("button",{class:"vbtn alt",type:"button",disabled:VEN.busy,onclick:()=>{ const u=(vals[unitFor]||"").trim(); if(!u){ toast("Type the unit first."); return; } vendorCams(u); }},"Fill cameras from COS"),
        h("button",{class:"vbtn alt",type:"button",onclick:()=>{ const n=Math.max(1,camCount()); for(let i=2;i<=n;i++){ if(!vals["cam"+i+"_login"]) vals["cam"+i+"_login"]=vals.cam1_login||""; if(!vals["cam"+i+"_password"]) vals["cam"+i+"_password"]=vals.cam1_password||""; } drawPanel(); }},"Use camera 1's login for all")));
      if(VEN.camMsg) d.append(h("p",{class:"note",role:"status",text:VEN.camMsg}));
      const n=Math.min(16,Math.max(VEN.cams,camCount(),1));
      for(let i=1;i<=n;i++){
        const card=h("div",{class:"vcam"},h("b",{text:"Camera "+i}));
        for(const f of cams.filter(x=>x.row===i)) card.append(h("label",{class:"mgfield"},f.label,control(f,"Camera "+i+" "+f.label)));
        d.append(card);
      }
      if(n<16) d.append(h("div",{class:"vbtns"},h("button",{class:"vbtn alt",type:"button",onclick:()=>{ VEN.cams=n+1; drawPanel(); }},"Add a camera")));
    }
    box.append(d);
  });
}
function camCount(){ let n=0; for(let i=1;i<=16;i++) if(["name","type","ip","port","login","password","serial","audio"].some(k=>(VEN.vals["cam"+i+"_"+k]||"").trim())) n=i; return n; }
async function vendorCams(unit){
  if(!hooks.vendor.cameras) return;
  const id=VEN.id, valid=()=>VEN.id===id && (VEN.vals.new_unit||VEN.vals.unit||"").trim()===unit && !VEN.mail;
  VEN.camMsg="Looking up "+unit+"'s cameras in COS…"; drawPanel();
  try{
    const list=await hooks.vendor.cameras(unit); if(!valid()) return;
    if(!list.length){ VEN.camMsg="COS has no cameras on record for "+unit+". Type them in."; }
    else {
      for(let i=1;i<=16;i++) for(const k of ["name","type","ip","port","serial"]) delete VEN.vals["cam"+i+"_"+k];
      list.forEach((c,i)=>{ const n=i+1; VEN.vals["cam"+n+"_name"]=c.name; VEN.vals["cam"+n+"_type"]=c.type; VEN.vals["cam"+n+"_ip"]=c.ip; VEN.vals["cam"+n+"_port"]=c.port; VEN.vals["cam"+n+"_serial"]=c.serial; });
      VEN.cams=list.length;
      VEN.camMsg=list.length+" camera"+(list.length===1?"":"s")+" filled in from COS. Add the login and password for each, and whether it has audio.";
    }
  }catch(_){ if(!valid()) return; VEN.camMsg="COS could not look up the cameras. Type them in."; }
  drawPanel();
}
async function vendorOpenForm(){
  if(VEN.busy || !hooks.vendor.form) return; VEN.busy=true; drawPanel();
  try{ await hooks.vendor.form(VEN.kind, VEN.vals); }catch(e){ toast((e&&e.message)||"The form could not be opened."); }
  VEN.busy=false; drawPanel();
}
/* The unit's Eyeforce account number: saved once, then Remove account and Swap unit fill it in. */
function vendorAccountRow(v){
  if(typeof hooks.vendor.account!=="function") return null;
  if(!VEN.account) return h("small",{role:"status",text:"Checking Eyeforce and site details…"});
  const a=VEN.account, e=VEN.acct, wrap=h("div",{id:"venAcct"},h("p",{class:"vlabel",text:"Eyeforce account number"}));
  if(e){
    wrap.append(h("label",{class:"mgfield"},"Account number for "+v.name,h("input",{class:"tin",type:"text",maxlength:"12",placeholder:"EYE + digits","aria-label":"Eyeforce account number",value:e.text,oninput:x=>{ e.text=x.target.value; }}),
        h("span",{class:"note",text:"Leave it empty and save to clear it."})),
      ...(e.err ? [h("p",{class:"note s-down",role:"alert",text:e.err})] : []),
      h("div",{class:"vbtns"},h("button",{class:"vbtn vsend",type:"button",disabled:e.busy,onclick:()=>vendorAccountSave(v.name)},e.busy?"Saving…":"Save number"),
        h("button",{class:"vbtn alt",type:"button",disabled:e.busy,onclick:()=>{ VEN.acct=null; drawPanel(); }},"Cancel")));
    return wrap;
  }
  if(a.issue){
    wrap.append(h("p",{class:"note s-issues",role:"status",text:a.issue}),
      h("button",{class:"lk",type:"button",onclick:()=>{VEN.account=null; vendorAccountLoad(v.name); drawPanel();}},"Check again"));
    return wrap;
  }
  if(!a.eye && a.review) wrap.append(h("p",{class:"note s-issues",role:"status",text:a.review}));
  wrap.append(h("p",{class:"note"},a.eye ? h("b",{text:a.eye}) : a.review ? "Have a confirmed number?" : "No verified number for this site.",
    a.eye ? (a.how==="verified_site" ? " · verified for this site" : a.by ? " · saved by "+a.by : "") : "", " ",
    h("button",{class:"lk",type:"button",onclick:()=>{ VEN.acct={text:a.eye||"",err:"",busy:false}; drawPanel(); }},a.eye?"Change":"Add it")));
  return wrap;
}
async function vendorAccountLoad(unit){
  if(typeof hooks.vendor.account!=="function") return;
  const product=VEN.product, run=VEN.lookup=crypto.randomUUID();
  const account=await hooks.vendor.account(unit,product).catch(()=>({issue:"Site details could not be loaded."}));
  if(VEN.unit===unit && VEN.lookup===run){ VEN.account=account; drawPanel(); }
}
async function vendorAccountSave(unit){
  const e=VEN.acct; if(!e || e.busy) return;
  const eye=String(e.text||"").toUpperCase().replace(/\s/g,"");
  if(eye && !/^EYE\d{3,8}$/.test(eye)){ e.err="Enter EYE followed by 3 to 8 digits."; drawPanel(); return; }
  e.busy=true; e.err=""; drawPanel();
  try{ const a=await hooks.vendor.accountSet(unit, eye, VEN.account?.product||VEN.product); if(VEN.unit===unit && VEN.acct===e){ VEN.account=a; VEN.acct=null; } toast(eye ? eye+" is saved on "+unit+"." : "The account number is cleared.", 6000); }
  catch(x){ e.busy=false; e.err=(x&&x.message)||"The account number could not be saved."; }
  drawPanel();
}
async function vendorRecentLoad(unit){ try{ const r=await hooks.vendor.recent(unit); if(VEN.unit===unit){ VEN.recent=r; drawPanel(); } }catch(_){} }
async function vendorPreview(){
  if(VEN.busy) return;
  const id=VEN.id, values={...VEN.vals};
  VEN.busy=true; VEN.missing=[]; VEN.sendError=""; drawPanel();
  try{
    const r=await hooks.vendor.preview(VEN.kind, values, VEN.account?.product||VEN.product);
    if(VEN.id!==id) return;
    if(r.mail){ VEN.vals=values; VEN.mail=r.mail; VEN.form=r.form||null; VEN.review=r.review; }
    else VEN.missing=r.missing||[];
  } catch(e){ if(VEN.id===id) VEN.missing=[(e&&e.message)||"The email could not be prepared."]; }
  if(VEN.id===id){ VEN.busy=false; drawPanel(); }
}
async function vendorSend(){
  if(VEN.busy || !VEN.review) return;
  const id=VEN.id, active=()=>VEN.id===id && !!VEN.mail && !!S.openId;
  VEN.busy=true; VEN.sendError=""; drawPanel();
  try{
    const result=await hooks.vendor.send(VEN.kind, VEN.vals, id, VEN.review, ()=>active() && S.section==="venBox");
    if(!active()) return;
    VEN.result=result;
  }catch(e){
    if(!active()) return;
    VEN.sendError=(e&&e.message)||"Check Sent mail before retrying.";
  }
  VEN.busy=false; drawPanel(); vendorRecentLoad(VEN.unit);
  if(VEN.kind==="monitor_swap" && VEN.result?.state==="sent") vendorAccountLoad(VEN.unit);
  if(VQ.data) vqLoad();
}
function histBox(v){ const hist=(v.u && v.u.hx)||[]; return hist.length ? h("div",{class:"box"},h("h3",{text:"Set by hand on this unit"}),h("ul",{class:"hist"},hist.map(x=>histLi(x,null)))) : null; }
function drawMhPanel(v){
  const P=$("panel"), r=v.rec, dl=h("dl",{class:"kv"});
  for(const [a,b] of [["Where",(v.place==="field"?"Field":"Shop")+" · per mHelp"],["Site",v.site||"—"],["Type",v.type+" · "+v.fam],["mHelp","A# "+r.id+" · listed as "+r.label+(r.flag==="D"?" · marked DO NOT USE":"")],["Camera feed",v.nm ? "None. Not monitored" : "No verified A# link"]]) dl.append(h("dt",{text:a}),h("dd",{text:b}));
  P.className="panel s-"+v.status;
  P.replaceChildren(h("div",{class:"phead"},h("div",null,h("span",{class:"pill s-"+v.status,text:stateWord(v)}),h("h2",{id:"pname",text:v.name})),h("button",{class:"close",type:"button",onclick:closeUnit},"Close")),
    h("div",{class:"pbody"}, h("div",{class:"box"},h("h3",{text:"What it says"}),dl,h("p",{class:"note",text:v.why})),
      h("div",{class:"box"},h("h3",{text:"What to do"}),h("ol",{class:"steps"},steps(v).map(t=>h("li",{text:t})))),
      routerBox(v), resBox(resFor(v.name, v.k)), locBox(v), openBox(v), logBox(v),
      h("div",{class:"box"},h("h3",{text:"Fix it"}),h("p",{class:"note",text:"This unit comes straight from mHelp. Change its name or placement in mHelp, then tap Refresh."})),
      histBox(v)));
}
function powerBox(v){
  const p=v.u.pw, go = hooks && typeof hooks.onScreen==="function" ? h("button",{class:"lk",type:"button",onclick:()=>hooks.onScreen("Victron VRM",p?.installationId)},"Open Victron Power") : null;
  if(!p) return h("div",{class:"box"},h("h3",{text:"Power"}),h("p",{class:"note",text:S.meta ? "No Victron installation matches this Helios number, or the Victron reading has not loaded yet." : "Loading the Victron reading…"}),go?h("div",{class:"links"},go):null);
  const fill = h("b"); fill.style.width = (p.b!==null ? Math.max(0,Math.min(100,p.b)) : 0)+"%"; const bar = h("span",{class:"pwbar"},fill);
  const tiles = h("div",{class:"pwtiles"},
    h("div",{class:"pwt q-"+p.q},h("span",{text:p.q==="stale"||p.q==="off"?"Last battery reading":"Battery"}),h("b",{text:p.b!==null ? p.b+"%" : "—"}),bar),
    h("div",{class:"pwt"},h("span",{text:"Solar"}),h("b",{text:p.w!==null ? p.w+" W" : "—"})),
    h("div",{class:"pwt"},h("span",{text:"Voltage"}),h("b",{text:p.v!==null ? p.v+" V" : "—"})),
    h("div",{class:"pwt fl-"+(p.f ? p.f.s : "none")},h("span",{text:"Right now"}),h("b",{text:p.f && p.q!=="stale" ? (p.f.s==="charging" ? "↑ Charging" : p.f.s==="draining" ? "↓ Draining" : "Idle") : "—"}),p.f && p.f.s!=="idle" && p.f.w!==null ? h("small",{text:Math.abs(p.f.w)+" W"}) : null));
  const current = p.q!=="off" && p.q!=="stale";
  const sourceName = s=>s.source==="system"?"Victron system SOC":s.label||"Battery monitor #"+s.instance;
  const timestamp = (s, fresh)=>when(s)+(fresh?" · Current":" · Last saved (not current)");
  const sources=h("div",{class:"box"},h("h3",{text:"Battery charge sources"}),
    ...(p.sources||[]).map(s=>h("p",{class:"pwsky"},h("span",{text:sourceName(s)+" · "}),h("b",{text:s.value+"%"+(s.primary?" · COS reference":"")}),h("small",{text:timestamp(s.at,s.fresh)}))),
    p.sources?.length?h("p",{class:"note",text:"System and individual battery monitors (BMS / SmartShunt) are kept separate. Monitor numbers are Victron device instances; hardware model is not assumed."}):h("p",{class:"note",text:"No battery charge sources reported."}),
    p.difference?h("p",{class:"pwalarm l1",text:"Battery monitors disagree by "+Math.round(p.difference)+" percentage points. Do not average these or use a high secondary reading to declare the battery full."}):null);
  const meters=h("div",{class:"box"},h("h3",{text:"Power readings"}),...(p.meters||[]).map(m=>h("p",{class:"pwsky"},h("span",{text:m.label+" · "}),h("b",{text:Math.round(m.value*10)/10+" "+m.unit}),h("small",{text:m.source+" #"+m.instance+" · "+timestamp(m.at,m.fresh)}))),
    p.temp?h("p",{class:"pwsky"},h("span",{text:"Battery temperature · "}),h("b",{text:p.temp.value+" °C"}),h("small",{text:timestamp(p.temp.at,current&&Date.now()-p.temp.at*1000<=45*60*1000)})):null);
  const eta=h("div",{class:"box"},h("h3",{text:"Estimated charging time"}),p.eta&&current?h("div",null,
    h("p",{class:"pwsky"},h("span",{text:"To 50% · "}),h("b",{text:chargeDuration(p.eta.to50)})),h("p",{class:"pwsky"},h("span",{text:"To 100% · "}),h("b",{text:chargeDuration(p.eta.to100)})),
    h("p",{class:"note",text:"At sustained "+Math.round(p.eta.net)+" W net charge, using the rated 2.77 kWh DD3 bank. Actual time may be longer as sunlight drops or charging tapers; unavailable modules or an incorrect capacity make this estimate unreliable. Reading: "+when(p.eta.at)+"."})):h("p",{class:"note",text:current&&p.sources?.some(s=>s.source==="system"&&s.fresh&&s.value===100)?"System reports 100%. Check the separate monitors and diagnostics for disagreement.":"Not available: requires fresh system SOC and positive net system charge from the same measurement window."}));
  const diagnostics=h("div",{class:"box"},h("h3",{text:"Battery diagnostics"}),...(p.diagnostics||[]).map(d=>h("p",{class:"pwsky"+(d.path==="/System/NrOfModulesOffline"&&d.value>0?" flag":"")},h("b",{text:batteryDiagnosticText(d)}),h("small",{text:timestamp(d.at,current&&Date.now()-d.at*1000<=45*60*1000)}))),
    !p.diagnostics?.length?h("p",{class:"note",text:"Battery module counts, cell voltages and charge history are not reported in this saved Victron reading."}):null);
  const last = p.ls ? " Last connected to Victron "+when(p.ls)+"." : "";
  const note = p.q==="off" ? "This installation was not in the latest Victron sync."+last : p.q==="stale" ? "No reading in the last 45 minutes, so it is not called current."+last : p.q==="none" ? "Victron has no battery reading for this unit."+last : "Victron reading"+(p.t ? " · "+when(p.t) : "")+". Cameras come from Star4Live; power comes from Victron. A low battery is not the same as a camera being down.";
  const alarm = p.al && p.q!=="stale" && p.q!=="off" ? h("p",{class:"pwalarm l"+p.al.l,text:"⚠ Victron "+(p.al.l===2 ? "alarm" : "warning")+": "+p.al.k+". Victron raised this itself, so check the battery and charge controller."}) : null;
  const hist = p.nl!==undefined || p.hf ? h("p",{class:"pwhist"+(p.hf ? " flag" : "")},
    p.nl!==undefined ? "Last night's low: "+p.nl+"%." : "", p.hf ? " "+p.hf.join(" · ")+"." : "") : null;
  const tn = p.tn && p.q!=="stale" && p.q!=="off" ? h("div",{class:"pwnight n-"+p.tn.v},
    h("span",{class:"pwnight-k",text:"Tonight"}),h("b",{text:p.tn.h}),h("small",{text:p.tn.b}),
    p.tn.s.length ? h("ol",null,...p.tn.s.map(step => h("li",{text:step}))) : null) : null;
  const sky = p.sk ? h("p",{class:"pwsky"+(p.sk.w ? " flag" : "")},h("span",{text:"Sun ahead "}),h("b",{text:p.sk.o}),p.sk.w ? h("small",{text:p.sk.w}) : null) : null;
  const panels = p.mp ? h("p",{class:"pwsky"+(p.mp.w ? " flag" : "")},h("span",{text:"Panels "}),h("b",{text:p.mp.l}),p.mp.w ? h("small",{text:p.mp.w.join(" · ")}) : null) : null;
  const reserve = h("p",{class:"pwsky"+(p.bh && p.bh.w ? " flag" : "")},
    p.ds ? h("span",{text:"Without sun "}) : null, p.ds ? h("b",{text:"about "+p.ds.n.toFixed(1)+" days from now"}) : null,
    p.ds ? h("small",{text:"("+p.ds.f.toFixed(1)+" from full)"}) : null,
    h("span",{text:(p.ds ? " · " : "")+"Battery health "}), h("b",{text:batteryHealthText(p.bh)}),
    p.bh && p.bh.w ? h("small",{text:"Wearing out · plan a replacement"}) : null);
  return h("div",{class:"box pwbox"},h("h3",{text:"Power"}),alarm,tn,tiles,sources,meters,eta,diagnostics,hist,reserve,sky,panels,h("p",{class:"note",text:note}),go?h("div",{class:"links"},go):null);
}
/* ---------- Camera Desk (James, 11 Dec 2026) ----------
   "make a tool that will help you get into the camera, read info on the interface that i ask for, and pull video
   clips if requested" -> "a": incident pulls first. Owner and IT, Alibi (Star4Live) units. Tech Check's
   cos-camera-desk signs in to the camera with the login stored on the server and only reads: its info, the list of
   recordings on its SD card, and recorded video. One request at a time, since a camera plays back one session.
   The desk keeps its own element per unit, so a board refresh does not wipe a search or a clip being watched. */
const DESK = new Map();
cleanups.push(()=>{ for (const desk of DESK.values()) desk.destroy(); DESK.clear(); });
/* Camera settings (James, 13 Dec 2026: "ALL" the camera's settings in its card). Drawn by boardCamSet.ts; the settings
   are read and saved through the camset hook, and the area editors share a fresh picture of the selected camera. */
let CAMSET=null;
cleanups.push(()=>CAMSET?.destroy());
const SCHED_CHECKS=new Map();
/* g: which units the SD tab reports on (Helios / all but Helios / everything), kept on this device (James, 17 Dec 2026) */
const SD = { rep:null, day:hooks.startView==="sd" && hooks.startSdDay!=="latest" ? hooks.startSdDay : null, history:null, historyFailed:false, historyGen:0, openOnLoad:hooks.startView==="sd", refreshFailed:false, f:"red", q:"", g:"all", open:new Set(), logo:null, logoAsked:false, cardsOpen:false, readGeneration:0, made:null, sched:null, schedErr:null, schedBusy:null, keep:undefined };
try{ if(!SD.openOnLoad) SD.g=sdGroupOf(localStorage.getItem(SD_GROUP_KEY)); if(SD.g!=="all") SD.f="all"; }catch(_){}
/* A first report can arrive after the unit opens. Only rebuild the whole menu if
   availability changes. Otherwise update just that section, leaving editors intact. */
function refreshCardTool(id,build){
  const v=S.openId && S.vmap?.[S.openId];
  if(!v || v.mhOnly || !$("cardSections")) return;
  const old=$(id), next=build(v);
  if(!old || !next){ if(old || next) drawPanel(); return; }
  if([...old.querySelectorAll("video")].some(video=>!video.paused)) return;
  next.hidden=old.hidden;
  next.open=old.open;
  old.replaceWith(next);
}
function refreshSchedCards(){ refreshCardTool("cardSched",schedBox); }
function schedulesCoverCheck(rows,check){
  return !!(check?.cameras?.length && check.cameras.every(c=>{
    const row=rows.find(r=>c.id!=null && r.id===c.id);
    return row && c.checkedAt && row.cameraAt && row.watchfulAt && check.watchfulReadAt &&
      Date.parse(row.cameraAt)>=Date.parse(c.checkedAt)-1000 && Date.parse(row.watchfulAt)>=Date.parse(check.watchfulReadAt)-1000;
  }));
}
async function cameraSchedulesChecked(v,result){
  const loaded=await loadSd();
  const rows=schedFor(v)||[];
  const verifiedRows=loaded && schedulesCoverCheck(rows,result);
  SCHED_CHECKS.set(v.k,{...result,compareRefreshed:!!(result.compareRefreshed && verifiedRows),
    compareNote:verifiedRows?result.compareNote:'The saved comparison has not been confirmed against this camera check. Check the reading times below and use the live Match Watchful results.'});
  refreshSchedCards();
}
async function cameraSettingSaved(v,key){
  if(/Plan$|Link$|^intrusion$|^arming$/.test(key)){
    SCHED_CHECKS.set(v.k,{compareRefreshed:false,compareNote:'Camera settings changed. Use Verify now to compare the current schedules with Watchful.'});
    if(MATCH) MATCH.invalidate(v);
    refreshSchedCards();
  }
}
function camSetBox(v){
  if(!hooks || !hooks.camset) return null;
  if(!CAMSET) CAMSET=makeCamSet({h, toast, boldPaint, boldIcon, hooks, can:()=>S.can, picture:camPicture,onSaved:cameraSettingSaved,isLocked:v=>MATCH?.busy(v)});
  return CAMSET.box(v);
}
/* Match Watchful (James, 14 Dec 2026: "all I have to do is press a button on cos in the camera to fix the schedule to
   match with watchful including the lights and sounds"). Drawn by boardMatch.ts; the press goes through hooks.match. */
let MATCH=null;
function matchBox(v){
  if(!hooks || !hooks.match) return null;
  if(!MATCH) MATCH=makeMatch({h, boldPaint, hooks, can:()=>S.can,holiday:v=>HOLIDAY?.get(v),onChecked:cameraSchedulesChecked,onIdle:v=>CAMSET?.invalidate(v),isLocked:v=>CAMSET?.busy(v),adjust:()=>showCardSection('cardCamSet')});
  return MATCH.box(v);
}
/* Holiday schedule (James, 24 Dec 2026: "if the camera im looking at is in the middle of a holiday scheudle then there should be
   an area on the camera card when opened to see it"). Drawn by boardHoliday.ts near the top of the card; read through hooks.holiday. */
let HOLIDAY=null;
function holidayArea(v){
  if(!hooks || !hooks.holiday) return null;
  if(!HOLIDAY) HOLIDAY=makeHoliday({h, hooks, onScreen:typeof hooks.onScreen==="function" ? w=>hooks.onScreen(w) : null, onRead:v=>MATCH?.refresh?.(v)});
  return HOLIDAY.area(v);
}
/* Up and down (James, 28 Dec 2026): when each camera went down and for how long, 30 days. Read through hooks.updown. */
let UPDOWN=null;
function updownBox(v){
  if(!hooks || !hooks.updown) return null;
  if(!UPDOWN) UPDOWN=makeUpdown({h, boldPaint, hooks});
  return UPDOWN.box(v, ()=>{ if(S.openId && S.vmap?.[S.openId]?.k===v.k) drawPanel(); });
}
/* Recorder video through the Avigilon Web Endpoint (James, 30 Dec 2026: "A", Sniper 166 first). Read through hooks.wep. */
let WEP=null;
function wepBox(v){
  if(!hooks || !hooks.wep) return null;
  if(!WEP) WEP=makeWep({h, boldPaint, hooks});
  return WEP.box(v, ()=>{ if(S.openId && S.vmap?.[S.openId]?.k===v.k) drawPanel(); });
}
/* Firmware activity belongs to the board, independent of the currently open card. */
let FIRMWARE=null;
function setupFirmware(){
  if(!hooks?.firmware || S.can!==true){ FIRMWARE?.destroy(); FIRMWARE=null; return; }
  if(FIRMWARE) return;
  FIRMWARE=makeFirmware({h, boldPaint, hooks, can:()=>S.can, header:root.querySelector(".topbtns"), host:$("cosb"),
    onStatus:()=>{
      const v=S.vmap?.[S.openId], cause=$("panel").querySelector(".diag .cause");
      if(cause && v?.u.s==="v" && (v.fs==="issues" || v.fs==="down")) cause.textContent=diagnose(v).cause;
    },
    open:unit=>{
      const hits=Object.values(S.vmap||{}).filter(v=>!v.mhOnly && v.k.trim().toUpperCase()===unit);
      if(hits.length!==1){ toast("This unit is unavailable on the current board."); return; }
      openUnit(hits[0].id);
      showCardSection("cardFirmware");
    }});
}
cleanups.push(()=>FIRMWARE?.destroy());
function fwBox(v){ return FIRMWARE?.box(v) || null; }
// Use the same fresh bytes for both decoders. The slow path must never re-fetch the mutable Wall URL.
async function camPicture(id, signal){
  const result=await hooks.camset.picture(id, signal);
  if(!result.ok || signal.aborted) return result;
  const {clip,at}=result;
  let jpeg=await mp4Still(await clip.arrayBuffer(),1920).catch(()=>null);
  if(!jpeg && !signal.aborted){
    const local=URL.createObjectURL(clip);
    try{ jpeg=await wallFrameSlow(local); }finally{ URL.revokeObjectURL(local); }
  }
  return {ok:!!jpeg, jpeg, at};
}
function deskBox(v){
  if(!hooks || !hooks.desk || S.can!==true || !v.u || v.u.s!=="v" || v.mhOnly) return null;
  let desk = DESK.get(v.k);
  if(!desk){
    desk = makeDesk({h, desk:hooks.desk, unit:v.k, save:deskSaveButton, can:()=>S.can===true});
    DESK.set(v.k,desk);
  }
  return desk.el;
}
/* "1:20:05 PM": seconds only when they are not :00, since a clip start is picked to the second. */
const deskTime = sec => { const [H,M,Sx] = hooks.desk.toCentral(sec).time.split(":").map(Number); return ((H%12)||12)+":"+String(M).padStart(2,"0")+(Sx?":"+String(Sx).padStart(2,"0"):"")+" "+(H<12?"AM":"PM"); };
const deskDay = sec => when(sec);
const deskMb = n => n ? (n/1048576).toFixed(n<10485760?1:0)+" MB" : "";
/* James, 12 Dec 2026 10:33 PM: "I try to download footage and it kicked me out and takes me back to the opening of the app."
   The old Download was a plain link to the clip on another site: on an iPhone the COS app left itself to open it, and
   coming back started the app over. Now the clip is fetched inside COS (with a percent so a 15 MB clip does not look
   stuck), then a second tap opens the phone's share sheet (Save Video puts it in Photos; iOS needs that tap to be
   fresh). Where the share sheet cannot take a file (a desk computer), the clip downloads as a file. COS never leaves. */
function deskSaveButton(url, name, have){
  /* 13 Dec 2026: a clip pulled to the phone is already a file here, so the first tap opens the share sheet (Save Video,
     Messages, Mail, AirDrop) with nothing to download. */
  let file=have||null, busy=false;
  const b=h("button",{class:"dk-go"+(have?"":" alt"),type:"button"},have?"Save / Send":"Save video");
  const label=t=>{ b.textContent=t; };
  const asFile=f=>{ const u=URL.createObjectURL(f); const a=document.createElement("a"); a.href=u; a.download=name; a.style.display="none"; document.body.appendChild(a); a.click(); setTimeout(()=>{ try{ a.remove(); URL.revokeObjectURL(u); }catch(_){} }, 60000); };
  const canShare=f=>{ try{ return !!(navigator.share && navigator.canShare && navigator.canShare({files:[f]})); }catch(_){ return false; } };
  const share=async()=>{
    try{ await navigator.share({files:[file], title:name}); label("Saved ✓ · Save again"); }
    catch(e){ if(e && e.name==="AbortError"){ label("Save to phone"); return; } asFile(file); label("Downloaded ✓"); }
  };
  b.onclick=async()=>{
    if(busy) return;
    if(file){ if(canShare(file)) return share(); asFile(file); label("Downloaded ✓"); return; }
    if(!/^https:/.test(String(url))){ toast("This clip is no longer on this phone. Pull it again."); return; }
    busy=true; b.setAttribute("aria-busy","true"); label("Getting video…");
    try{
      file=await hooks.desk.save(url, name, pct=>label("Getting video… "+pct+"%"));
      if(canShare(file)) label("Save to phone");
      else { asFile(file); label("Downloaded ✓"); }
    }catch(_){ label("Couldn't get it · Try again"); toast("Couldn't get the video. Check the signal and tap again."); }
    finally{ busy=false; b.removeAttribute("aria-busy"); }
  };
  return b;
}
/* Keep in Drive (13 Dec 2026, James: keep nothing in COS; when it has to be kept, Drive). COS pulls the same moment
   from the camera again and puts it in his Google Drive, folder "COS Footage" / the request name. */
function deskKeepButton(c, caseName, after){
  if(c && c.drive && c.url) return h("a",{class:"dk-go alt",href:c.url,target:"_blank",rel:"noopener"},"Open in Drive");
  if(!c || !c.cameraId || !hooks.desk || typeof hooks.desk.keep!=="function") return null;
  const seconds=Number.isFinite(c.requestedSeconds) && c.requestedSeconds>=5 && c.requestedSeconds<=55 ? Math.floor(c.requestedSeconds) : Math.min(55,Math.max(5,Math.round(c.seconds||30)));
  const b=h("button",{class:"dk-go alt",type:"button",title:"Retrieve the "+seconds+" second camera window again and save it in Drive."},"Keep in Drive");
  b.onclick=async()=>{
    if(b.getAttribute("aria-busy")) return;
    b.setAttribute("aria-busy","true"); b.textContent="Saving to Drive…";
    try{
      const r=await hooks.desk.keep(c.cameraId, c.begin, seconds, caseName||undefined);
      if(r.ok){ c.keptUrl=r.data.url; b.replaceWith(h("a",{class:"dk-go alt",href:r.data.url,target:"_blank",rel:"noopener"},"In Drive ✓ · Open")); toast("Kept in Drive under “"+(r.data.case||caseName||"COS Footage")+"”."); if(after) after(r.data); }
      else { b.textContent="Keep in Drive"; toast(r.error); }
    }finally{ b.removeAttribute("aria-busy"); }
  };
  return c.keptUrl ? h("a",{class:"dk-go alt",href:c.keptUrl,target:"_blank",rel:"noopener"},"In Drive ✓ · Open") : b;
}
function deskClipLength(c){
  return Math.round(c.seconds)+" s video"+(c.requestedSeconds ? " · "+c.requestedSeconds+" s requested" : "");
}
function drawPanel(){
  if(whenStill("panel", ()=>{ if(S.openId) drawPanel(); })) return;
  const v = S.vmap && S.vmap[S.openId]; if(!v){ closeUnit(); return; }
  if(v.mhOnly){ drawMhPanel(v); return; }
  // Reparenting a focused native time field loses its active segment. Keep this unit's
  // editor in place during a background read, and render pending changes on blur.
  const desk = DESK.get(v.k)?.el;
  if(S.can===true && v.u?.s==="v" && desk?.isConnected && desk.open && desk.contains(root.activeElement) && root.activeElement?.matches("input,select")){
    const field=root.activeElement;
    if(!field.dataset.pendingPanel){
      field.dataset.pendingPanel="true";
      field.addEventListener("blur",()=>setTimeout(()=>{
        delete field.dataset.pendingPanel;
        if(S.openId===v.id && desk.isConnected) drawPanel();
      },0),{once:true});
    }
    return;
  }
  const u=v.u, P=$("panel");
  const src = u.pulseAt ? "COS connection" : u.s==="v" ? "Star4Live" : u.s==="a" ? (u.w ? "Router (InHand)" : "COS's own check") : "Recon cloud";
  let reading;
  if(u.s==="a") reading = u.w && v.last ? (v.last==="online"?"Online":"Offline")+" · reported "+when(u.t)+" · COS's own check last read it "+when(u.wt) : u.t && v.last ? (v.last==="online"?"Online":"Offline")+" · checked "+when(u.t) : "No check on record";
  else reading = u.on+" of "+u.n+" online"+(u.off?" · "+u.off+" offline":"")+(v.unk?" · "+v.unk+" no reading":"")+(u.s==="r"&&u.t?" · last heard "+when(u.t):"");
  const kv=[["Where", (v.place==="field" ? "Field" : "Shop")+(v.hand.place ? " · set by hand" : v.swap ? " · "+swapTag(v).toLowerCase()+" (logged by "+v.swap.swap.by+"; mHelp not changed yet)" : v.mh ? " · per mHelp" : v.identityHold ? " · feed only, not verified" : "")],["Site", v.site|| (v.place==="field"?"No site on record":"—")],["Type", v.type+" · "+v.fam],[src, reading]];
  if(v.srcDiff) kv.splice(2,0,[SRC(v)+" says", (v.feedPlace==="field"?"Field":"Shop")+(v.feedSite?" at "+v.feedSite:"")]);
  if(u.bad) kv.push([u.pulseAt ? "Offline or unverified" : u.off ? (u.s==="v" ? "Star4Live offline" : "Not online") : "No reading", u.bad.split(";").join(", ")]);
  if(v.fs==="down" || v.fs==="issues") kv.push([u.s==="a"?"Last endpoint contact":"Last seen", lastSeenDetail(u.lo, feedNowMs(), u.lv)]);
  if(u.s==="a"){ const wp=WEP?.proof(v.k), wh=wp?null:wepHealthFor(v.k); kv.push(["Video verification", wp ? wp.up+" of "+wp.total+" cameras connected on the recorder"+(wp.rec ? ", recording now" : "") : wh && wh.ok ? wh.up+" of "+wh.total+" cameras connected, "+wh.recording+" recording (COS recorder check, "+new Date(wh.at).toLocaleTimeString("en-US",{timeZone:"America/Chicago",hour:"numeric",minute:"2-digit"})+")" : wh && wh.error ? "Recorder check: "+wh.error : "Not verified camera by camera"]); }
  if((v.fs==="down" || v.fs==="issues") && u.lr) kv.push([u.s==="a"?"Latest failed endpoint check":"Last reading", offlineReadingLine(u.lr).replace(/^Last reading \(offline\) /,"Offline · ")]);
  if(v.ip) kv.push(["IP", ipCard(v.ip)+(v.hand.ip?" (typed by hand)":"")]);
  const mm = S.mh ? (S.rec && S.rec.match[v.id]) : undefined;
  if(mm) kv.push(["mHelp", (mm.rec.place==="field"?"Field":"Shop")+(mm.rec.cust?" · "+mm.rec.cust:"")+" · A# "+mm.rec.id+(mm.rec.flag==="D"?" · marked DO NOT USE":"")]);
  else if(S.mh) kv.push(["mHelp",(v.identityHold || "No unique A# link.")+" Not counted."]);
  if(u.pid && (!mm || mm.rec.id!==u.pid)) kv.push(["A# in COS", u.pid]);
  if(u.rs && u.rs!=="un" && !inhandNow(u).issue && (!S.rd || inhandNow(u).r)) kv.push(["Router check", ({on:"Online",of:"Offline",un:"Unknown"}[u.rs]||u.rs)+(u.rt?" · "+when(u.rt):"")+" · reference only"]);
  if(u.fl.includes("d")) kv.push(["COS record","Marked deactivated"]);
  if(v.retired) kv.push(["Tracker","Retired"]);
  if(u.fl.includes("x")) kv.push(["Flag","Do not use"]);
  if(v.note) kv.push(["Note", v.note]);
  const dl=h("dl",{class:"kv"}); for(const [a,b] of kv) dl.append(h("dt",{text:a}),h("dd",{text:b}));

  const ob = openBox(v);
  if(ob) ob.id="cardApps";
  const dg = diagBox(v, null);
  if(v.status==="down" && custDown(v) && hooks?.customer && !CM.denied)
    dg.append(h("button",{class:"cmgo",type:"button",onclick:()=>showCardSection("custBox")},"Email the customer"));
  /* Fix it */
  const can = S.can===true;
  const fx=h("div",{class:"box",id:"cardFix"},h("h3",{text:"Fix the record"}),h("p",{class:"note",text:"Only when COS has this unit's facts wrong. These change the record, not the cameras."}));
  if(can){
    const b=(label,key,alt)=>h("button",{class:"fixbtn"+(alt?" alt":""),type:"button",disabled:S.busy,onclick:()=>{S.form=key;drawPanel();}},label);
    fx.append(h("div",{class:"fix"},
      h("button",{class:"fixbtn alt",type:"button",disabled:S.busy,onclick:()=>{ if(v.place==="field") save(v,{place:"shop"}); else { S.form="tofield"; drawPanel(); } }}, v.place==="field"?"Move to shop":"Move to field"),
      b("Change site","site",true), b("Rename","name",true), b("Correct IP","ip",true),
      canLinkA(v) ? b("Add A#","pid",true) : null,
      v.edited ? b("Undo hand edits","undo",true) : null));
    const F={ site:["Site name",v.site,"site"], tofield:["Which site is it on?",v.site||v.feedSite,"site"], name:["Unit name",v.name,"name"], ip:["IP address",v.ip||"","ip"] }[S.form];
    if(S.form==="pid" && canLinkA(v)){
      /* An A# linked by hand (James, 25 Nov): so a unit mHelp could not match by name can still be checked. */
      const inp=h("input",{id:"fixInput",type:"text",inputmode:"numeric",autocomplete:"off",placeholder:"e.g. 2226712"});
      const go=()=>linkA(v, inp.value.replace(/^\s*A#?\s*/i,"").trim());
      fx.append(h("form",{class:"form",onsubmit:ev=>{ev.preventDefault();go();}},h("label",{for:"fixInput",text:"A# from mHelp"}),inp,
        h("p",{class:"note",text:"Digits only, as mHelp shows it. COS checks it is on the mHelp list and not already on another unit, then saves it with your name and the time."}),
        h("div",{class:"btns"},h("button",{class:"fixbtn",type:"submit",disabled:S.busy},"Link A#"),h("button",{class:"fixbtn alt",type:"button",onclick:()=>{S.form=null;drawPanel();}},"Cancel"))));
      setTimeout(()=>{ try{ inp.focus(); }catch(_){} },0);
    } else if(S.form==="undo"){
      fx.append(h("div",{class:"form"},
        h("p",{class:"note",text:"This clears what was set by hand on "+v.name+": "+((u.hx||[]).map(x=>FIELD[x.f]||x.f).join(", ")||"nothing")+". The unit goes back to what "+(u.s==="v"?"Star4Live":u.s==="a"?"the COS record":"the Recon cloud")+" reports."}),
        h("div",{class:"btns"},h("button",{class:"fixbtn",type:"button",disabled:S.busy,onclick:()=>save(v,{__reset:true})},"Clear them"),h("button",{class:"fixbtn alt",type:"button",onclick:()=>{S.form=null;drawPanel();}},"Cancel"))));
    } else if(F){
      const inp=h("input",{id:"fixInput",type:"text",value:F[1]||"",autocomplete:"off"});
      const go=()=>{ const val=inp.value.trim(); const ch={}; ch[F[2]]=val; if(S.form==="tofield") ch.place="field"; if(S.form==="site" && val && v.place==="shop") ch.place="field"; save(v,ch); };
      fx.append(h("form",{class:"form",onsubmit:ev=>{ev.preventDefault();go();}},h("label",{for:"fixInput",text:F[0]}),inp,
        h("p",{class:"note",text: S.form==="ip" ? "A public IP address. COS checks the unit at this address. Leave empty to go back to the IP on record." : S.form==="name" ? "Leave empty to go back to the name on record." : S.form==="tofield" ? "Saved exactly as typed. Leave empty to move it without naming a site." : "Saved exactly as typed. Leave empty to go back to the site on record."}),
        h("div",{class:"btns"},h("button",{class:"fixbtn",type:"submit",disabled:S.busy},"Save"),h("button",{class:"fixbtn alt",type:"button",onclick:()=>{S.form=null;drawPanel();}},"Cancel"))));
      setTimeout(()=>{ try{ inp.focus(); }catch(_){} },0);
    }
    fx.append(h("p",{class:"note",text:"A fix made by hand wins in COS and stays until someone undoes it. No new reading from mHelp or Star4Live replaces it. It is saved with your name and the time. mHelp is the official count, so make the same change in mHelp."}));
  }
  /* One "Check this unit now": the bright button in the tools bar. Its answer shows right under it. */
  let cb=null;
  if(!v.mhOnly && hooks && typeof hooks.onCheckUnit==="function"){
    const c = S.chk && S.chk.unit===v.id && (!S.chk.at || S.chk.at===u.pulseAt) ? S.chk : null, pid = checkPid(v);
    if(!pid) cb=h("p",{class:"note",id:"chkBox",style:"margin:-4px 2px 0",text:(v.identityHold ? v.identityHold+" COS did not run a check. " : "This unit has no unique A# in COS, so there is nothing to check it against. ")+(canLinkA(v) && S.can===true ? "Add it under Fix the record with Add A#." : "Ask the Owner to confirm the mHelp link.")});
    else if(c){
      const tone = c.state==="run" ? "checking" : c.state==="fail" ? "unconfirmed" : c.tone==="up" ? "reachable" : c.tone==="down" ? "down" : "unconfirmed";
      const heading={checking:"Checking the cameras",unconfirmed:"No confirmed result",reachable:"Connection check: Online",down:"Connection check: Offline"}[tone];
      cb=h("div",{class:"box chkb check-"+tone,id:"chkBox",role:"status","aria-live":"polite"},
        h("strong",{class:"check-title",text:heading}),c.said ? h("p",{class:"check-detail",text:c.said}) : null,
        c.tone==="up" && !c.pulse && v.u.s==="v" && v.u.off ? h("p",{class:"note",text:"The unit answered. Star4Live still reports an offline camera."}) : null);
    }
  }
  const ih=inhandNow(v.u), rr=ih.r, rFresh=!!ih.st;
  const rOk = !!rr && !ih.issue;
  const rWord = ih.provider || (!rr ? "No router linked" : !rOk ? "Not confirmed" : !rFresh ? "No fresh reading" : rr.status==="online" ? "Connected" : "Offline");
  const rLine = [rWord, rr && rOk && rFresh && rr.status==="online" ? signalWord(rr.sig) && signalWord(rr.sig)+" signal" : "", rr && rOk && rr.carrier, rr && rOk && rr.at ? "read "+when(secOf(rr.at)) : ""].filter(Boolean).join(" · ");
  const pw = v.u.pw, pLine = powerFoldLine(pw, Date.now());
  const linkNames = ob ? [...ob.querySelectorAll(".links > .lk, .links > a")].map(x=>x.textContent).filter(t=>!/IP$/.test(t)) : [];
  const where = (v.u && v.u.ta) || (mm && mm.rec.addr) || (v.u && v.u.ad) || v.site || "";
  const hx = (v.u && v.u.hx) || [];
  const cameras=camsBox(v), deskCard=deskBox(v);
  if(!deskCard) cameras.append(h("p",{class:"note card-playback",text:"Recording playback is not available in this card. A connection check does not verify recordings."}));
  const details=h("div",{class:"box"},h("h3",{text:"Details"}),dl,v.why?h("p",{class:"note",text:v.why}):null);
  const health=import.meta.env.DEV ? valarmBox(v.u.valarm) : null;
  if(health) health.id="cardHealth";
  const sent=sentBox(v), openReports=sent?.querySelectorAll(".tsr.open").length;
  const sections=[
    {label:"Cameras",box:cameras},
    {label:"Router",box:fold(routerBox(v),"Router",rLine),unavailable:!S.rd,
      notice:!S.rd ? "Not confirmed" : !rOk && S.routerProducts && !ih.provider ? "Check link" : rOk && rFresh && rr.status==="offline" ? "Offline" : null},
    {label:"Other apps",box:fold(ob,"Open in other apps",linkNames.slice(0,5).join(" · ")+(linkNames.length>5 ? " · more" : ""))},
    {label:"Camera Desk",box:deskCard},
    {label:"Firmware",box:fwBox(v)},
    {label:"Fix record",box:can ? fold(fx,"Fix the record","Move, rename, correct the IP"+(canLinkA(v) ? ", add A#" : "")) : null},
    {label:"Camera settings",box:camSetBox(v)},
    {label:"Schedule",box:schedBox(v)},
    {label:"Match Watchful",box:matchBox(v)},
    {label:"Offline clips",box:dropBox(v)},
    {label:"Power",box:v.type==="Helios" ? fold(powerBox(v),"Power",pLine,"cardPower") : null,
      notice:lowBattery(pw) ? "Low battery" : pw?.al ? "Check alarm" : null},
    {label:"Up and down",box:updownBox(v)},
    {label:"Recorder video",box:wepBox(v)},
    {label:"Where it is",box:fold(locBox(v),"Where it is",where,"cardLocation")},
    {label:"Email a vendor",box:fold(vendorBox(v,mm),"Email a vendor","Cancel a SIM · Eyeforce account")},
    {label:"Email customer",box:custDown(v) ? fold(custBox(v),"Email the customer","Standard offline email to the contact on file") : null},
    {label:"Sent to IT",box:sent,notice:openReports ? openReports+" open" : null},
    {label:"Watchful Health",box:health},
    {label:"Details",box:fold(details,"Details",[v.place==="field" ? "Field" : "Shop",v.site,mm ? "A# "+mm.rec.id : ""].filter(Boolean).join(" · "),"cardDetails")},
    {label:"Set by hand",box:hx.length ? fold(histBox(v),"Set by hand",hx.length+" change"+(hx.length===1?"":"s")+(hx[0]?.by ? " · latest by "+hx[0].by : ""),"cardHistory") : null},
    {label:"Web ports",box:u.s==="v" && v.ip && IPV4.test(v.ip)
      ? fold(h("div",{class:"box",id:"cardPorts"},webPorts(v.ip)),"Web ports",v.ip) : null}
  ].filter(s=>s.box || s.unavailable);
  if(u.s==="v") sections.push(
    {label:"VCC",href:"https://www.vigilantcontrolcenter.com/login"},
    {label:"Star4Live",href:"https://global.star4live.com/userWeb/device/device-management"});
  // Use the same A–Z order for the visible grid, keyboard navigation and panels.
  sections.sort((a,b)=>toolNames.compare(a.label,b.label));
  const boxes=sections.map(s=>s.box).filter(Boolean);
  const back=h("div",{id:"cardBack"},h("button",{type:"button",onclick:()=>showCardSection(null)},"‹ All tools"),h("strong",{text:v.name}));
  const area=h("div",{id:"cardSections",onclick:ev=>{
    // Close a section from its own heading, without intercepting nested controls.
    const summary=ev.target.closest("summary");
    if(summary && summary.parentElement.parentElement===area){ ev.preventDefault(); showCardSection(null); }
  }},boxes);
  const body=[resBox(resFor(v.name,v.k,mm&&mm.rec.label)),evidenceBox(v),
    h("section",{id:"unitPicture",hidden:true,"aria-label":"Camera picture"}),dg,holidayArea(v),toolsBar(v,sections,cb),
    !can ? h("p",{class:"note",text:S.canWhy || "Hand fixes are not available right now."}) : null,back,area];

  const keep = P.dataset.unit===v.id ? keepPlace(P) : null;
  P.className="panel s-"+v.status;
  P.dataset.unit=v.id;
  P.replaceChildren(h("div",{class:"phead"},h("div",null,h("span",{class:"pill s-"+v.status,text:stateWord(v)}),h("span",{id:"pictureEvidenceBadge",class:"pill s-issues",hidden:true,text:"VIDEO UNVERIFIED"}),h("h2",{id:"pname",text:v.name})),h("button",{class:"close",type:"button",onclick:closeUnit},"Close")),h("div",{class:"pbody"},body));
  pictures.panel();
  showCardSection(boxes.some(box=>box.id===S.section) ? S.section : null,false);
  keep?.();
}
/* The reader's place on the open card, taken before a background redraw and put back after it (James, 30 Dec 2026:
   "kicks me out of where i was"): how far down the card is scrolled, which folds are open, the box with the cursor and
   anything typed and not yet saved. Matched by id, else by label and position, so a box the redraw took away is skipped. */
function keepPlace(P){
  const keys=list=>{ const seen=new Map(); return list.map(el=>{
    const host=el.parentElement?.closest("[id]")?.id||"";
    const name=el.id ? "#"+el.id : [el.tagName,el.getAttribute("aria-label")||"",el.getAttribute("name")||"",el.getAttribute("placeholder")||"",
      el.tagName==="DETAILS" ? (el.querySelector(":scope>summary")?.textContent||"").slice(0,60) : "",host].join("|");
    const n=(seen.get(name)||0)+1; seen.set(name,n); return name+"@"+n; }); };
  const fields=()=>[...P.querySelectorAll("input:not([type=file]),textarea,select")];
  const folds=()=>[...P.querySelectorAll("details")];
  const of=fields(), fk=keys(of), od=folds(), dk=keys(od);
  const typed=new Map(), open=new Map();
  of.forEach((el,i)=>{
    if(el.type==="checkbox" || el.type==="radio"){ if(el.checked!==el.defaultChecked) typed.set(fk[i],{checked:el.checked}); }
    else if(el.tagName==="SELECT"){ if([...el.options].some(o=>o.selected!==o.defaultSelected)) typed.set(fk[i],{value:el.value}); }
    else if(el.value!==el.defaultValue) typed.set(fk[i],{value:el.value});
  });
  // The card's own sections are opened and closed by showCardSection; only folds inside them are kept here, and only open ones.
  od.forEach((el,i)=>{ if(el.open && el.parentElement?.id!=="cardSections") open.set(dk[i],true); });
  const act=root.activeElement && P.contains(root.activeElement) ? root.activeElement : null;
  const ai=act ? of.indexOf(act) : -1, actKey=ai>=0 ? fk[ai] : null;
  const sel=act && typeof act.selectionStart==="number" ? [act.selectionStart,act.selectionEnd] : null;
  const sheet=$("sheet"), top=sheet?.scrollTop||0, inner=P.scrollTop||0;
  // Pictures and sections fill in a moment after a redraw. Hold the card's height until they have, so the scroll is not cut short.
  clearTimeout(P._calm); P.style.minHeight=P.offsetHeight+"px";
  return ()=>{
    P._calm=setTimeout(()=>{ P.style.minHeight=""; },2000);
    const nf=fields(), nk=keys(nf);
    nf.forEach((el,i)=>{ const t=typed.get(nk[i]); if(!t) return;
      if("checked" in t){ if(el.checked===el.defaultChecked) el.checked=t.checked; } else if(el.value===el.defaultValue) el.value=t.value; });
    const nd=folds(), ndk=keys(nd);
    nd.forEach((el,i)=>{ if(open.has(ndk[i]) && !el.open && el.parentElement?.id!=="cardSections") el.open=true; });
    if(actKey){ const i=nk.indexOf(actKey); const el=i>=0 ? nf[i] : null;
      if(el){ try{ el.focus({preventScroll:true}); if(sel && typeof el.setSelectionRange==="function") el.setSelectionRange(sel[0],sel[1]); }catch(_){} } }
    if(sheet) sheet.scrollTop=top;
    P.scrollTop=inner;
  };
}
/* Every camera connected and recording on the unit's recorder, read over its COS certificate this session (Recorder video). */
/* Recorder check on a schedule (James, 31 Dec 2026: "yes"): what COS's own recorder check last found, by unit, so the list can
   say "recorder verified" without the card being opened. A reading over 40 minutes old counts for nothing. */
const WEPH={map:new Map(),at:0};
const wephKey=k=>String(k||"").toUpperCase().replace(/[^A-Z0-9]/g,"");
async function loadWepHealth(){
  if(!hooks?.wep?.health) return;
  const rows=await hooks.wep.health().catch(()=>[]);
  WEPH.map=new Map(rows.map(r=>[wephKey(r.unit),r])); WEPH.at=Date.now();
  if(rows.length) render();
}
function wepHealthFor(k){ const r=WEPH.map.get(wephKey(k)); return r && Date.now()-Date.parse(r.at)<40*60000 ? r : null; }
function recorderVerified(v){ try{ const p=WEP ? WEP.proof(v.k) : null; if(p) return !!(p.total>0 && p.up===p.total && p.rec);
  const r=wepHealthFor(v.k); return !!(r && r.ok && r.total>0 && r.up===r.total && r.recording===r.total); }catch(_){ return false; } }
const FIELD = { place:"placement", site:"site", name:"name", ip:"IP", address:"address" };
/* A hand fix as it reads on a card: an IP by its last part only, and Shop or Field in plain words. */
const handValue = x => x.f==="ip" ? String(x.b||"") : x.f==="place" ? (x.b==="SHOP" ? "Shop" : x.b==="FIELD" ? "Field" : x.b) : x.b;
function histLi(x, unitName){
  return h("li",null, unitName?h("b",{text:unitName+": "}):null, h("b",{text:x.by||"Someone"}),
    " set "+(FIELD[x.f]||x.f)+" to “"+(handValue(x)||"empty")+"”"+(x.why ? " · "+x.why : ""),
    h("time",{text: x.at ? when(Math.round(x.at/1000)) : "no time on record"}));
}
/* Every hand fix that is in force, across the fleet. COS keeps who made each one and when. */
/* James, 3 Dec (fix list): the list could not be narrowed. A search box (unit, person or value), one row of kinds of
   change and one of people; tap a change to open that unit. Filters live only on this screen and reset on reload. */
const ACT = { q:"", f:"all", by:"all" };
function drawActivity(){
  const all=S.changes||[];
  $("actNote").textContent = all.length ? "Every hand fix in force in COS, newest first." : "No hand fixes are in force. When someone moves, renames or fixes a unit, it shows here with who and when.";
  $("actControls").hidden = !all.length;
  const nameOf = x => { const v=S.vmap && S.vmap[unitId(x.k)]; return v ? v.name : (x.nm || x.k); };
  const kinds = [...new Set(all.map(x=>x.f))].filter(Boolean), people = [...new Set(all.map(x=>x.by||"Someone"))].sort();
  if(ACT.f!=="all" && !kinds.includes(ACT.f)) ACT.f="all";
  if(ACT.by!=="all" && !people.includes(ACT.by)) ACT.by="all";
  const chip=(label,on,go)=>h("button",{class:"chip",type:"button","aria-pressed":String(on),onclick:go},label);
  $("actKinds").replaceChildren(chip("All changes",ACT.f==="all",()=>{ACT.f="all";drawActivity();}),
    ...kinds.map(k=>chip((FIELD[k]||k).replace(/^./,c=>c.toUpperCase())+" "+all.filter(x=>x.f===k).length,ACT.f===k,()=>{ACT.f=k;drawActivity();})));
  $("actPeople").replaceChildren(...(people.length>1 ? [chip("Everyone",ACT.by==="all",()=>{ACT.by="all";drawActivity();}),
    ...people.map(p=>chip(p,ACT.by===p,()=>{ACT.by=p;drawActivity();}))] : []));
  const q=ACT.q.trim().toLowerCase();
  const rows=all.filter(x=>(ACT.f==="all"||x.f===ACT.f) && (ACT.by==="all"||(x.by||"Someone")===ACT.by)
    && (!q || [nameOf(x), x.k, x.by, handValue(x), x.why].some(t=>String(t||"").toLowerCase().includes(q))));
  $("actCount").textContent = rows.length===all.length ? "" : rows.length+" of "+all.length+" changes";
  $("activity").replaceChildren(...(rows.length ? rows.slice(0,300).map(x=>{ const v=S.vmap && S.vmap[unitId(x.k)]; const li=histLi(x, nameOf(x));
    if(v){ li.classList.add("hist-open"); li.tabIndex=0; li.setAttribute("role","button"); li.title="Open "+v.name;
      li.onclick=()=>openUnit(v.id); li.onkeydown=ev=>{ if(ev.key==="Enter"||ev.key===" "){ ev.preventDefault(); openUnit(v.id); } }; }
    return li; }) : (all.length ? [h("li",{class:"empty",text:"No change matches."})] : [])));
}


/* ---------- where a unit is: pins ---------- */
const GEO = { W:-100.7, N:33.5, kx:86.60254037844388 };
const toXY=(lat,lng)=>[(lng-GEO.W)*GEO.kx,(GEO.N-lat)*100];
const toLL=(x,y)=>[GEO.N-y/100, x/GEO.kx+GEO.W];
const recOf = v => v.mhOnly ? v.rec : (S.rec && S.rec.match[v.id] ? S.rec.match[v.id].rec : null);
/* A pin dropped by hand wins. Otherwise the pin is the site address from mHelp, as the COS app already placed it. */
function pinOf(v){
  if(v.identityHold) return null;
  if(v.swap && v.swap.role==="in") return v.swap.pin||null;
  const e=v.e||{};
  if(e.pin && isFinite(+e.pin.lat) && isFinite(+e.pin.lng)) return {lat:+e.pin.lat,lng:+e.pin.lng,kind:"hand"};
  const rec=recOf(v); if(!rec || rec.place!=="field") return null;
  if(rec.lat && rec.lng) return {lat:rec.lat,lng:rec.lng,kind:rec.pk||"m"};
  const p=S.pins0 && S.pins0[rec.id]; return p ? {lat:p[0],lng:p[1],kind:p[2]} : null;
}
const llText = p => p.lat.toFixed(5)+", "+p.lng.toFixed(5);
/* Where a unit is. Inside COS a hand pin is an address a person typed: it is saved exactly as typed, and COS
   looks it up only to place the pin. */
function locBox(v){
  const rec=recOf(v), pin=pinOf(v), can = S.can===true && !v.mhOnly, hand = pin && pin.kind==="hand", typed = (v.u && v.u.ta) || "";
  if(v.place!=="field" && !hand) return null;
  const addr = typed || (rec && rec.addr ? rec.addr : "") || (v.u && v.u.ad) || "";
  const dest = hand ? pin.lat+","+pin.lng : addr ? addr : pin ? pin.lat+","+pin.lng : "";
  const says = hand ? "Pin is from the address typed by hand in COS."
    : typed ? "This address was typed by hand in COS. COS could not place a pin for it"+(pin ? ", so the map still shows the mHelp address." : ", so it is not on the map.")
    : !pin ? "No pin yet, so it is not on the map."
    : pin.kind==="r" ? "Pin is from the mHelp address and is approximate."
    : "Pin is from the mHelp address. It marks the address, not the unit's exact spot.";
  const box=h("div",{class:"box"},h("h3",{text:"Where it is"}),
    h("p",{style:"margin-bottom:6px;font-size:16px;font-weight:650;overflow-wrap:anywhere",text: addr || (v.site ? v.site : "No address on record")}),
    h("p",{class:"note",text:says}),
    h("div",{class:"links",style:"margin-top:8px"},
      dest ? h("a",{class:"lk",href:"https://www.google.com/maps/dir/?api=1&destination="+encodeURIComponent(dest),target:"_blank",rel:"noopener noreferrer"},"Directions") : null,
      pin ? h("button",{class:"lk",type:"button",onclick:()=>showOnMap(v)},"Show on map") : null,
      can ? h("button",{class:"lk",type:"button",disabled:S.busy,onclick:()=>{ S.form = S.form==="pin" ? null : "pin"; drawPanel(); }}, typed ? "Change the address" : "Set the address") : null));
  if(S.form==="pin" && can){
    const inp=h("input",{id:"pinInput",type:"text",autocomplete:"off",value:typed,placeholder:"1200 Main St, Houston, TX 77002"});
    box.append(h("form",{class:"form",onsubmit:ev=>{ ev.preventDefault(); const val=inp.value.trim(); if(!val && !typed){ toast("Type the site address first."); return; } save(v,{address:val}); }},
      h("label",{for:"pinInput",text:"Site address"}), inp,
      h("p",{class:"note",text:"Saved exactly as typed. COS looks the address up only to place the pin."+(typed ? " Leave empty to clear the address typed by hand." : "")}),
      h("div",{class:"btns"},h("button",{class:"fixbtn",type:"submit",disabled:S.busy},"Save address"),h("button",{class:"fixbtn alt",type:"button",onclick:()=>{ S.form=null; drawPanel(); }},"Cancel"))));
    setTimeout(()=>{ try{ inp.focus(); }catch(_){} },0);
  }
  return box;
}

/* ---------- map ---------- */
const NS="http://www.w3.org/2000/svg";
function sv(tag, attrs, ...kids){ const e=document.createElementNS(NS,tag);
  if(attrs) for(const [k,val] of Object.entries(attrs)){ if(val==null||val===false) continue; if(k==="text") e.textContent=val; else if(k.startsWith("on")) e.addEventListener(k.slice(2),val); else e.setAttribute(k,val); }
  for(const kid of kids.flat()){ if(kid) e.append(kid); } return e; }
const M = { data:null, failed:false, built:false, z:1, tx:0, ty:0, w:0, h:0, f:"all", pts:[], none:[], sel:null, drop:null, focus:null, fitted:false, manualFrame:false, raf:0, dragged:false };
const SEV = { down:0, issues:1, unknown:2, up:3, nm:4, stand:5 }, PCOL = { down:"var(--down)", issues:"var(--warn)", unknown:"var(--unk)", up:"var(--up)", nm:"var(--nm)", stand:"var(--stand)" };
const ZMAX = 900, clampZ = z => Math.max(zMin(), Math.min(ZMAX, z));
function sizeMap(){
  const r=$("mapWrap").getBoundingClientRect();
  if(r.width<=50) return;
  const resized=Math.abs(M.w-r.width)>1 || Math.abs(M.h-r.height)>1;
  M.w=r.width; M.h=r.height;
  if(resized && W.wide && W.side && !TV.on && M.fitted && !M.manualFrame) fitPts(M.pts,36,60);
}
function centerOn(x,y,z){ M.z=clampZ(z); M.tx=M.w/2-x*M.z; M.ty=M.h/2-y*M.z; paint(); }
function fitPts(pts,pad,zcap){ if(!pts.length||!M.w) return; let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9; for(const q of pts){ x0=Math.min(x0,q.x); y0=Math.min(y0,q.y); x1=Math.max(x1,q.x); y1=Math.max(y1,q.y); }
  pad=pad||40; let z=Math.min((M.w-2*pad)/Math.max(x1-x0,.01),(M.h-2*pad)/Math.max(y1-y0,.01),zcap||60); if(z<zMin()*1.25) z=zMin(); centerOn((x0+x1)/2,(y0+y1)/2,z); }
function zoomAt(px,py,f){ M.manualFrame=true; const nz=clampZ(M.z*f), k=nz/M.z; M.tx=px-(px-M.tx)*k; M.ty=py-(py-M.ty)*k; M.z=nz; paint(); }
/* The drawing has edges, so it is held inside its box: it can never be dragged away to leave the box empty.
   Pins beyond the drawn map still count as part of it, so every unit can be reached.
   When all of it already fits top to bottom there is nothing to move that way, so an up-or-down swipe scrolls the page. */
function mapEdges(){ let x0=0,y0=0,x1=M.data?M.data.w:660,y1=M.data?M.data.h:670; for(const q of M.pts){ x0=Math.min(x0,q.x-8); y0=Math.min(y0,q.y-8); x1=Math.max(x1,q.x+8); y1=Math.max(y1,q.y+8); } return [x0,y0,x1,y1]; }
/* The drawing is never smaller than its box, so the box is never part empty. */
function zMin(){ if(!M.w) return .3; const [x0,y0,x1,y1]=mapEdges(); return Math.max(M.w/(x1-x0), M.h/(y1-y0)); }
function hold(){
  if(!M.w) return;
  M.z=clampZ(M.z);
  const [x0,y0,x1,y1]=mapEdges(), cw=(x1-x0)*M.z, ch=(y1-y0)*M.z;
  M.tx = cw<=M.w ? (M.w-cw)/2-x0*M.z : Math.min(-x0*M.z, Math.max(M.w-x1*M.z, M.tx));
  M.ty = ch<=M.h ? (M.h-ch)/2-y0*M.z : Math.min(-y0*M.z, Math.max(M.h-y1*M.z, M.ty));
  $("mapSvg").style.touchAction = ch>M.h+.5 ? "none" : "pan-y";
}
function buildBase(){ if(M.built||!M.data) return; const d=M.data, P=(cls,dd)=>dd?sv("path",{class:cls,d:dd}):null;
  $("mapBase").replaceChildren(...[P("m-land",d.land),P("m-urban",d.urban),P("m-water",d.lakes),P("m-river",d.rivers),P("m-county",d.counties),P("m-road",d.roads),P("m-state",d.states),P("m-hwy",d.hwy)].filter(Boolean)); M.built=true; }
function clusters(){
  const show = M.pts.filter(q=>(M.f==="all"||q.v.status===M.f)&&(!M.only||M.only(q.v))).map(q=>({q,sx:q.x*M.z+M.tx,sy:q.y*M.z+M.ty})).filter(a=>a.sx>-24&&a.sy>-24&&a.sx<M.w+24&&a.sy<M.h+24);
  show.sort((a,b)=>(SEV[a.q.v.status]??2)-(SEV[b.q.v.status]??2));
  const cl=[]; for(const a of show){ let c=cl.find(c=>Math.hypot(c.sx-a.sx,c.sy-a.sy)<(M.near||26)); if(!c){ c={sx:a.sx,sy:a.sy,m:[]}; cl.push(c); } c.m.push(a.q); }
  return cl;
}
function paint(){ hold(); cancelAnimationFrame(M.raf); M.raf=requestAnimationFrame(paintNow); }
function paintNow(){
  if(!M.w) return;
  $("mapBase").setAttribute("transform","translate("+M.tx.toFixed(1)+","+M.ty.toFixed(1)+") scale("+M.z.toFixed(4)+")");
  const cl=clusters(), PK=M.pk||1, LK=M.pk?1.35:1, L=[], boxes=cl.map(c=>{ const n=c.m.length, r=(n===1?10:n>99?18:n>9?16:14.5)*PK; return [c.sx-r,c.sy-r,c.sx+r,c.sy+r]; });
  if(M.data){
    const minPop = M.z<1.5 ? 900000 : M.z<3 ? 250000 : M.z<5.5 ? 60000 : 0;
    for(const [name,x,y,pop] of M.data.places){ if(pop<minPop) continue; const sx=x*M.z+M.tx, sy=y*M.z+M.ty; if(sx<-60||sy<-10||sx>M.w+10||sy>M.h+10) continue;
      const tw=(name.length*7+10)*LK, up=9*LK, dn=7*LK;
      const under=boxes.find((o,k)=>k<cl.length && sx>o[0]&&sx<o[2]&&sy>o[1]&&sy<o[3]), a=under||[sx-3,sy-3,sx+3,sy+3], cx=(a[0]+a[2])/2, cy=(a[1]+a[3])/2;
      const spot=[[a[2]+3,cy-up,a[2]+3+tw,cy+dn,"start"],[a[0]-3-tw,cy-up,a[0]-3,cy+dn,"end"],[cx-tw/2,a[3]+2,cx+tw/2,a[3]+2+up+dn,"middle"],[cx-tw/2,a[1]-2-up-dn,cx+tw/2,a[1]-2,"middle"]].find(b=>!boxes.some(o=>o!==under && b[0]<o[2]&&b[2]>o[0]&&b[1]<o[3]&&b[3]>o[1]));
      if(!spot) continue; boxes.push(spot.slice(0,4));
      if(!under) L.push(sv("circle",{cx:sx.toFixed(1),cy:sy.toFixed(1),r:2.2,class:"pl-dot"}));
      L.push(sv("text",{x:(spot[4]==="start" ? spot[0]+3 : spot[4]==="end" ? spot[2]-3 : (spot[0]+spot[2])/2).toFixed(1),y:(spot[1]+13*LK).toFixed(1),class:"pl","text-anchor":spot[4],text:name})); }
    if(M.z>=2) for(const [name,x,y] of M.data.hl){ const sx=x*M.z+M.tx, sy=y*M.z+M.ty; if(sx<0||sy<0||sx>M.w||sy>M.h) continue;
      const b=[sx-14,sy-9,sx+14,sy+6]; if(boxes.some(o=>b[0]<o[2]&&b[2]>o[0]&&b[1]<o[3]&&b[3]>o[1])) continue; boxes.push(b); L.push(sv("text",{x:sx.toFixed(1),y:(sy+3).toFixed(1),class:"hl",text:name})); }
  }
  $("mapLabels").replaceChildren(...L);
  const G=[]; M.cl=cl;
  for(let i=cl.length-1;i>=0;i--){ const all=cl[i].m, cams=all.filter(q=>!q.v.stand), ns=all.length-cams.length, focus = M.focus && all.some(q=>q.v.id===M.focus);
    /* A stand shares its site with the camera unit on it. The pin is drawn from the camera units alone, so one glance
       still reads camera health; the stands there show as a small purple dot on the pin's shoulder. A spot with only
       stands is a round pin in the stand purple, like any other pin. */
    const c={sx:cl[i].sx,sy:cl[i].sy,m:cams.length ? cams : all}, n=c.m.length, st=c.m[0].v.status, only = !cams.length;
    const by={}; for(const q of c.m) by[q.v.status]=(by[q.v.status]||0)+1;
    const kinds=["down","issues","unknown","up","nm"].filter(k=>by[k]), mixed=kinds.length>1;
    const more = ns && !only ? ", "+ns+" stand"+(ns===1?"":"s") : "";
    const label = (n===1 ? c.m[0].v.name+", "+stateWord(c.m[0].v) : only ? n+" stands here" : n+" units here: "+kinds.map(k=>by[k]+" "+LABEL[k]).join(", "))+more;
    const R=(n===1?(st==="down"?10:8.5):n>99?17:n>9?15:13.5)*PK, kids=[focus ? sv("circle",{class:"ring",r:(R+5*PK).toFixed(1)}) : null];
    if(only) kids.push(sv("circle",{class:"standpin",r:R.toFixed(1),fill:PCOL.stand}), n>1 ? sv("text",{y:4*PK,text:String(n)}) : null);
    else if(!mixed) kids.push(sv("circle",{r:R.toFixed(1),fill:PCOL[st]||"var(--unk)"}), n>1 ? sv("text",{y:4*PK,text:String(n)}) : null);
    else {
      /* Units in more than one state at one spot. The ring shows the mix, the middle says how many there are in
         all, and the red number on its shoulder is how many are down. One down unit never paints the rest red. */
      const RR=R-2.2*PK, C=2*Math.PI*RR, least=Math.min(6*PK, C/kinds.length*.5); let lens=kinds.map(k=>by[k]/n*C), owed=0;
      lens=lens.map(l=>{ if(l<least){ owed+=least-l; return least; } return l; }); lens[lens.indexOf(Math.max(...lens))]-=owed;
      kids.push(sv("circle",{class:"mixbase",r:R.toFixed(1)}));
      let at=0; kinds.forEach((k,j)=>{ kids.push(sv("circle",{class:"arc",r:RR.toFixed(1),style:"stroke:"+PCOL[k]+";stroke-width:"+(4.4*PK).toFixed(1)+"px","stroke-dasharray":lens[j].toFixed(2)+" "+(C-lens[j]).toFixed(2),"stroke-dashoffset":(-at).toFixed(2),transform:"rotate(-90)"})); at+=lens[j]; });
      kids.push(sv("text",{class:"mix",y:4*PK,text:String(n)}));
      if(by.down){ const b=R*.82; kids.push(sv("circle",{class:"bad",cx:b.toFixed(1),cy:(-b).toFixed(1),r:(7.4*PK).toFixed(1)}), sv("text",{class:"badn",x:b.toFixed(1),y:(-b+3.6*PK).toFixed(1),text:String(by.down)})); }
    }
    if(more){ const b=R*.82; kids.push(sv("circle",{class:"standbadge",cx:b.toFixed(1),cy:b.toFixed(1),r:(4.8*PK).toFixed(1)})); }
    if(M.pk && n===1 && (st==="down" || M.names)){ const left=c.sx>M.w*.68; kids.push(sv("text",{class:"tvlab"+(left?" l":""),x:(left?-14:14)*PK,y:5*PK,text:c.m[0].v.name})); }
    G.push(sv("g",{class:"pin",role:"button",tabindex:"0","aria-label":label,transform:"translate("+c.sx.toFixed(1)+","+c.sy.toFixed(1)+")",onclick:ev=>{ if(M.drop) return; ev.stopPropagation(); if(!M.dragged) pick(cl[i]); },onkeydown:ev=>{ if(ev.key==="Enter"||ev.key===" "){ ev.preventDefault(); pick(cl[i]); } }}, kids)); }
  if(M.drop && M.drop.ll){ const [x,y]=toXY(M.drop.ll.lat,M.drop.ll.lng), sx=x*M.z+M.tx, sy=y*M.z+M.ty;
    G.push(sv("g",{transform:"translate("+sx.toFixed(1)+","+sy.toFixed(1)+")"},sv("path",{d:"M0,0 L-9,-18 A10,10 0 1 1 9,-18 Z",fill:"var(--brand)",stroke:"#fff","stroke-width":2}),sv("circle",{cy:-21,r:3.5,fill:"#fff"}))); }
  $("mapPins").replaceChildren(...G);
}
function pick(c){
  if(M.drop) return;
  if(c.m.length===1){ M.focus=c.m[0].v.id; openUnit(c.m[0].v.id); paint(); return; }
  let spread=0; for(const q of c.m) spread=Math.max(spread,Math.hypot(q.x-c.m[0].x,q.y-c.m[0].y));
  const ns=c.m.filter(q=>q.v.stand).length, nu=c.m.length-ns;
  M.sel={ ids:c.m.map(q=>q.v.id), zoom: spread>0.03 && M.z<ZMAX*0.8, title: !ns ? c.m.length+" units here" : !nu ? ns+" stands here" : nu+" unit"+(nu===1?"":"s")+" and "+ns+" stand"+(ns===1?"":"s")+" here" }; drawSel();
}
function drawSel(){
  const el=$("mapSel"); if(!M.sel || M.drop){ el.hidden=true; return; }
  const vs=M.sel.ids.map(id=>S.vmap&&S.vmap[id]).filter(Boolean); if(!vs.length){ M.sel=null; el.hidden=true; return; }
  vs.sort((a,b)=>(SEV[a.status]??2)-(SEV[b.status]??2)||a.name.localeCompare(b.name,undefined,{numeric:true}));
  el.replaceChildren(h("div",{class:"selhead"},h("span",{text:M.sel.title}),
    h("span",{class:"links"}, M.sel.zoom ? h("button",{class:"lk",type:"button",onclick:()=>{ const pts=M.pts.filter(q=>M.sel.ids.includes(q.v.id)); M.sel=null; drawSel(); M.manualFrame=true; fitPts(pts,70,ZMAX); }},"Zoom in") : null,
      h("button",{class:"lk",type:"button",onclick:()=>{ M.sel=null; drawSel(); }},"Close"))),
    h("div",{class:"list"},vs.map(rowEl)));
  el.hidden=false; el.scrollTop=0;
}
function drawMsg(){ $("mapMsg").hidden=true; }
function showOnMap(v){ const pin=pinOf(v); if(!pin) return; closeUnit(); M.focus=v.id; M.f="all"; M.sel=null; M.drop=null; setView("map");
  const [x,y]=toXY(pin.lat,pin.lng); M.fitted=true; M.manualFrame=true; centerOn(x,y,Math.max(M.z,40)); }
const GO = [["All units",null],["Houston",29.80,-95.42,7.5],["Austin",30.22,-97.72,9],["San Antonio",29.45,-98.5,11],["Dallas–Fort Worth",32.7,-97.2,8]];
function drawMap(vs){
  if(!(S.view==="map" || W.side || TV.on) || !S.meta) return;
  vs = vs || allViews();
  /* Field stands come from mHelp's own stand categories. They are pins too, but never part of a camera count:
     "All" stays the camera units, as the tiles count them, and Stands is a count of its own. The TV wall keeps
     to camera health. */
  const stands = TV.on ? [] : fieldStands().map(r=>{ const v=standView(r); if(S.vmap) S.vmap[v.id]=v; return v; });
  const field = vs.filter(v=>v.place==="field" && v.status!=="notin" && v.status!=="excl"), pts=[], none=[];
  for(const v of [...field, ...stands]){ const p=pinOf(v); if(p){ const [x,y]=toXY(p.lat,p.lng); pts.push({v,p,x,y}); } else none.push(v); }
  M.pts=pts; M.none=none;
  const standPts = pts.filter(q=>q.v.stand).length, unitPts = pts.length-standPts;
  if(M.f==="stand" && !stands.length) M.f="all";
  const oc=countsOf(field), cnt:any={all:oc.down+oc.issues+oc.unknown+oc.up, down:oc.down, issues:oc.issues, unknown:oc.unknown, up:oc.up, stand:pts.filter(q=>q.v.stand).length};
  $("mapChips").replaceChildren(...[["all","All"],...(stands.length ? [["stand","Stands"]] : []),["down","Down"],["issues","Camera issues"],["unknown","Unknown"],["up","Up"]].map(([k,l])=>h("button",{class:"chip",type:"button","aria-pressed":String(M.f===k),onclick:()=>{ M.f=k; M.sel=null; drawMap(); }}, k==="all" ? null : h("i",{class:"dot s-"+k,"aria-hidden":"true"}), l+" "+(cnt[k]||0))));
  const nmField = field.filter(v=>v.status==="nm").length;
  $("mapGo").replaceChildren(...GO.map(([l,la,lo,z])=>h("button",{class:"chip",type:"button",onclick:()=>{ M.sel=null; drawSel(); M.manualFrame=la!=null; if(la==null) fitPts(M.pts.filter(q=>M.f==="all"||q.v.status===M.f),36,60); else { const [x,y]=toXY(la,lo); centerOn(x,y,z*(M.w/390)); } }},l)));
  fitMap(); sizeMap(); buildBase();
  if(!M.fitted && pts.length && M.w){ fitPts(pts,36,60); M.fitted=true; }
  const hand=pts.filter(q=>q.p.kind==="hand").length;
  // The board's tiles count every field unit; the map can only draw the ones
  // with a pin. Saying "193 of 198" here ties the two screens together, so the
  // gap reads as units without a pin rather than as the two screens disagreeing.
  /* James, 3 Dec: the paragraph under the map is hidden. One short line says how much is on the map; a tap opens
     how to read it, and it stays open or closed as he left it. */
  const noteHead = unitPts+" of "+field.length+" camera units in the field on the map"+(field.length>unitPts ? ", "+(field.length-unitPts)+" with no pin" : "")+(nmField ? " · "+nmField+" of the "+field.length+" not monitored" : "")+(stands.length ? " · "+standPts+" of "+stands.length+" stands" : "");
  const noteBody = (hand ? hand+" from an address typed by hand. " : "")+(stands.length ? "A stand is purple: a purple pin where it is the only thing at a site, a small purple dot on a camera pin where it shares the site. Stands have no cameras, so they never change a pin's colour. " : "")+"A full colour means every unit at that spot is in that state. A ring is a mix, and its red number is how many are down. Tap a pin to open it. Pins mark the site address from mHelp unless someone typed an address in COS. Shop units are not on the map."+(M.failed ? " The background map didn't load, but the pins still work." : "");
  $("mapNote").replaceChildren(h("details",{class:"mapkey",open:M.keyOpen===true,ontoggle:ev=>{ M.keyOpen=ev.currentTarget.open; }},h("summary",{text:noteHead}),h("span",{class:"mapkeytext",text:noteBody})));
  $("mapList").replaceChildren(...(none.length ? [h("div",{class:"count",text:none.length+" field unit"+(none.length===1?"":"s")+" with no pin yet."}), ...none.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true})).map(rowEl)] : []));
  drawMsg(); drawSel(); paint();
}
(function wireMap(){
  const svg=$("mapSvg"), ptrs=new Map(); let pinch=0;
  svg.addEventListener("pointerdown",ev=>{ if(ev.isPrimary) ptrs.clear(); ptrs.set(ev.pointerId,{x:ev.clientX,y:ev.clientY,sx:ev.clientX,sy:ev.clientY}); if(ptrs.size===1) M.dragged=false; if(ptrs.size===2){ const [a,b]=[...ptrs.values()]; pinch=Math.hypot(a.x-b.x,a.y-b.y); M.dragged=true; } });
  svg.addEventListener("pointermove",ev=>{ const p=ptrs.get(ev.pointerId); if(!p) return;
    if(ptrs.size===1){ if(!M.dragged){ if(Math.hypot(ev.clientX-p.sx,ev.clientY-p.sy)<7) return; M.dragged=true; try{ svg.setPointerCapture(ev.pointerId); }catch(_){} }
      M.manualFrame=true; M.tx+=ev.clientX-p.x; M.ty+=ev.clientY-p.y; p.x=ev.clientX; p.y=ev.clientY; paint(); }
    else if(ptrs.size===2){ p.x=ev.clientX; p.y=ev.clientY; const [a,b]=[...ptrs.values()], d=Math.hypot(a.x-b.x,a.y-b.y), r=svg.getBoundingClientRect(); if(pinch>0 && d>0) zoomAt((a.x+b.x)/2-r.left,(a.y+b.y)/2-r.top,d/pinch); pinch=d; } });
  const up=ev=>{ ptrs.delete(ev.pointerId); if(ptrs.size<2) pinch=0; if(ptrs.size===1){ const p=[...ptrs.values()][0]; p.sx=p.x; p.sy=p.y; } };
  svg.addEventListener("pointerup",up); svg.addEventListener("pointercancel",up); svg.addEventListener("pointerleave",up);
  svg.addEventListener("wheel",ev=>{ ev.preventDefault(); const r=svg.getBoundingClientRect(); zoomAt(ev.clientX-r.left,ev.clientY-r.top,ev.deltaY<0?1.3:1/1.3); },{passive:false});
  svg.addEventListener("click",ev=>{ if(M.dragged) return; const r=svg.getBoundingClientRect(), px=ev.clientX-r.left, py=ev.clientY-r.top;
    if(M.drop){ const [lat,lng]=toLL((px-M.tx)/M.z,(py-M.ty)/M.z); M.drop.ll={lat,lng}; drawMsg(); paint(); }
    else if(M.sel){ M.sel=null; drawSel(); } });
  $("zin").addEventListener("click",()=>zoomAt(M.w/2,M.h/2,1.8)); $("zout").addEventListener("click",()=>zoomAt(M.w/2,M.h/2,1/1.8));
  onWin("resize",()=>{ measureWide(); if(S.view==="map" || W.side){ fitMap(); sizeMap(); paint(); } });
})();

/* What a hand fix did to the count. The saved reading reaches the board a moment after the save, so the answer waits
   for it, and says a plain "Saved." when the count did not move. */
let savedTimer=null;
function countNow(){ const a=S.meta ? countsOf(allViews()) : {}; return {down:a.down||0,issues:a.issues||0,unknown:a.unknown||0,up:a.up||0}; }
function saidSaved(){ if(!S.saved) return; const was=S.saved.was, said=S.saved.said, id=S.saved.unit, ip=S.saved.ip; S.saved=null; clearTimeout(savedTimer);
  const now=countNow(), moved=["down","issues","unknown","up"].filter(k=>was[k]!==now[k]).map(k=>LABEL[k]+" "+was[k]+" to "+now[k]);
  /* A corrected IP is kept, but it is not what makes a unit Up or Down. Say so, so a unit that still shows
     Down after its IP was fixed is not a puzzle. */
  const v=S.vmap && S.vmap[id], still = !moved.length && ip && v && ["down","issues","unknown"].includes(v.status);
  toast(said+(moved.length ? " The count changed: "+moved.join(", ")+"." : "")
    +(still ? " "+v.name+" still shows "+LABEL[v.status]+": "+(v.u.s==="a" ? "Up or Down comes from COS's own check of this unit, so it clears at the next check that finds its cameras online." : v.u.s==="r" ? "Up or Down comes from the Recon cloud's own reading, so it clears when Recon sees the cameras online." : "Up or Down comes from Star4Live's own reading of its cameras, so it clears when Star4Live sees them online.") : ""), still ? 14000 : 9000); }
/* ---------- saving a hand fix ---------- */
/* The board sends nothing itself. It hands Fleet the edits in order, and Fleet saves each one through the same
   route as Camera status. An empty value clears a hand fix, and only where there is one to clear. */
async function save(v, ch){
  if(S.can!==true || S.busy || v.mhOnly || !hooks || typeof hooks.onEdit!=="function") return;
  const steps=[];
  if(ch.__reset){ for(const [f,field] of [["address","address"],["site","site"],["name","name"],["ip","public_ip"],["place","placement"]]) if(v.hand[f]) steps.push({field, value:null}); }
  else {
    if(ch.place!==undefined && ch.place!==v.place) steps.push({field:"placement", value: ch.place==="field" ? "FIELD" : "SHOP"});
    for(const [f,field] of [["site","site"],["name","name"],["ip","public_ip"],["address","address"]]){
      if(ch[f]===undefined) continue;
      const before = f==="site" ? v.site : f==="name" ? v.name : f==="ip" ? (v.ip||"") : (v.u.ta||"");
      if(ch[f]===before) continue;
      if(ch[f]===""){ if(v.hand[f]) steps.push({field, value:null}); }
      else steps.push({field, value:ch[f]});
    }
  }
  if(!steps.length){ S.form=null; drawPanel(); return; }
  S.busy=true; drawPanel();
  const was=countNow();
  try{ const said = await hooks.onEdit(v.k, steps); S.form=null; S.saved={was, said: said || "Saved.", unit:v.id, ip:steps.some(x=>x.field==="public_ip")}; clearTimeout(savedTimer); savedTimer=setTimeout(saidSaved, 1500); }
  catch(err){ S.form=null; toast("Not saved. "+((err && err.message) || "COS could not confirm the save."), 14000); }
  S.busy=false; render();
}

/* ---------- check one unit on demand ----------
   Refresh asks for the latest saved reading. This asks the cameras themselves, for this unit only, so a tech
   standing at a unit does not wait for the next sweep. A check that does not run says so: a stale reading is
   never redrawn as if it were current, and nothing is written to mHelp, Star4Live or InHand. */
/* Add A#: drawn only where the unit has no A# to check against and the app can link one. */
function canLinkA(v){ return !v.mhOnly && v.u.s!=="r" && !productId(v.u.pid) && !!(hooks && typeof hooks.onLinkA==="function"); }
async function linkA(v, pid){
  if(S.can!==true || S.busy || !canLinkA(v)) return;
  if(!/^[1-9][0-9]{0,14}$/.test(pid)){ toast("Not linked. Enter the A# from mHelp, digits only.", 8000); return; }
  S.busy=true; drawPanel();
  try{ const said = await hooks.onLinkA(v.k, pid); S.form=null; toast(said || ("A# "+pid+" linked."), 9000); }
  catch(err){ toast("Not linked. "+((err && err.message) || "COS could not confirm the link."), 14000); }
  S.busy=false; render();
}
function checkPid(v){
  const pid=productId(v.u.pid);
  if(!pid || S.rec?.claims.get(pid)!==1) return "";
  // When a current mHelp list exists, a saved A# absent from it is not a verified link.
  return !S.mh || S.rec.match[v.id]?.rec.id===pid ? pid : "";
}
async function checkNow(v){
  if(S.busy || v.mhOnly || v.place!=="field" || !checkPid(v) || !hooks || typeof hooks.onCheckUnit!=="function") return;
  S.busy=true; S.chk={unit:v.id, state:"run", said:""}; drawPanel();
  try{
    const got = await hooks.onCheckUnit(v.k, checkPid(v));
    const said = got && typeof got==="object" ? got.said : got, tone = got && typeof got==="object" ? got.tone : "info";
    S.chk={unit:v.id, state:"done", tone: tone==="up"||tone==="down" ? tone : "info", said: said || "The check finished, but COS was not told what it found. Tap Refresh."};
  }catch(err){
    S.chk={unit:v.id, state:"fail", said: (err && err.message) || "COS could not run the check."};
  }
  S.busy=false; render();
  if(v.u.s==="v") void loadCamChecks();
}

/* ---------- fresh reading on demand ---------- */
let refreshRequest=0;
async function refresh(){
  const btn=$("refresh"); if(btn.disabled) return;
  const was = S.meta ? when(S.meta.v) : "the last reading";
  if(!hooks || typeof hooks.onRefresh!=="function"){ toast("Refresh isn't available here. Still showing the reading from "+was+"."); return; }
  const request=++refreshRequest;
  btn.disabled=true; btn.textContent="Reading…"; S.announce=false;
  lastWatch=Date.now();
  void loadRouters(); void loadCamChecks();
  S.before = S.meta ? S.meta.v : null;
  // A second tap during the background run only reloads saved readings.
  try{
    const got = await hooks.onRefresh(text => { if(typeof text==="string" && text) btn.textContent=text.slice(0,24); });
    if(WALL.closed || request!==refreshRequest) return;
    if(got?.pending){
      btn.disabled=false; btn.textContent="Refresh";
      toast((got.saved ? "Saved readings loaded. " : "Still showing the last reading. ")+"Camera checks are running in the background.", 6000);
      const completed=await got.pending;
      if(WALL.closed || request!==refreshRequest || completed===null) return;
      if(!completed){ toast("Couldn’t load the check results. Still showing the last saved reading.", 9000); return; }
      lastWatch=Date.now();
      void loadCamChecks();
    }
    void loadRouters();
    S.live = !got || got.live!==false;
    S.announce=true; clearTimeout(announceTimer); announceTimer=setTimeout(announce, 1500);
  }
  catch(_){ if(!WALL.closed && request===refreshRequest) toast("Couldn't get a new reading. Still showing "+was+".", 12000); }
  finally{ if(!WALL.closed && request===refreshRequest){ btn.disabled=false; btn.textContent="Refresh"; } }
}
/* The reading reaches this screen a moment after it is read. Say what came back once it is on screen:
   a newer Star4Live reading, or the same one because Star4Live has not been read again yet. */
let announceTimer=null;
function announce(){ if(!S.announce) return; S.announce=false; clearTimeout(announceTimer);
  const at = S.meta && S.meta.v;
  const live = S.live===false ? " COS could not run a live check, so this is the saved reading." : "";
  toast((!at ? "New reading loaded." : at===S.before ? "No newer Star4Live reading yet. Last read "+when(at)+"." : "New reading: Star4Live "+when(at)+".")+live, live ? 9000 : 5000); }
/* ---------- manager view ----------
   For the owner sign-in only. One screen of what Tech Check already records: today's truck inspections, what each
   truck carries, and what IT and Service handed to each other. The camera numbers at the top are the board's own.
   Nothing here is read by the board: the app hands it in (hooks.manager), and takes a truck change back out. */
const MGK = hooks && hooks.manager && typeof hooks.manager.read==="function" ? hooks.manager : null;
const MG = { on:false, state:"idle", data:null, err:"", at:0, edit:null, busy:false, open:{}, shots:{}, tests:false, tools:false, allX:false, rec:"", need:null, needAt:0, needBusy:false };
const fmtClock = new Intl.DateTimeFormat("en-US",{hour:"numeric",minute:"2-digit",timeZone:TZ});
const fmtLongDay = new Intl.DateTimeFormat("en-US",{weekday:"short",month:"short",day:"numeric",timeZone:"UTC"});
const mgClock = iso => iso ? fmtClock.format(new Date(iso)) : "";
const mgWhen = iso => iso ? when(Date.parse(iso)/1000) : "";
const mgDay = day => fmtLongDay.format(new Date(day+"T12:00:00Z"));
const mgFirst = name => String(name||"").trim().split(/\s+/)[0] || "The tech";
const mgPlural = (n, one, many) => n+" "+(n===1 ? one : (many || one+"s"));
const mgKey = n => normName(n).replace(/([A-Z])0+(?=\d)/g,"$1");
const mgQty = v => /^\d{1,4}$/.test(String(v).trim()) ? Number(String(v).trim()) : null;
const mgTool = (route,label) => h("button",{class:"lk",type:"button",onclick:()=>MGK.open(route)},label);
const mgCheck = (tone,label,text) => h("div",{class:"chk"},h("span",{class:"dot "+tone}),h("div",null,h("b",{text:label}),h("span",{text:text})));

const phoneManagerSections = {
  truck: 'mgTrucks', inspection: 'mgChecks', conflicts: 'mgTrucks', handoff: 'mgX', received: 'mgX', handoffs: 'mgX', standard: 'mgStd',
  sim: 'mgSim', vendor: 'mgVen', gaps: 'mgGap', cameras: 'mgNow', restart: 'mgRestart', shelf: 'mgShelf',
};
function managerDetail(view) {
  const [route, section, id] = String(view || '').split('/');
  return route === 'manager' && Object.hasOwn(phoneManagerSections, section) ? {section, id} : null;
}
let detail = managerDetail(hooks.startView);
const stockPhone = managerStockPhone(MGK, () => { mgDraw('phoneStock'); $('viewManager')?.querySelector('.mg-phone-flow h3')?.focus({preventScroll:true}); },
  snapshot => { MG.data=snapshot; MG.at=Date.now(); }, value=>simSplit(value));
const isStockDetail = () => detail && matchMedia(MANAGER_PHONE_MEDIA).matches && ['sim','standard'].includes(detail.section);
function drawManagerDetail(part, vs) {
  const {section, id} = detail;
  const parent = $('viewManager'), visible = phoneManagerSections[section];
  let back = $('mgBack');
  if (!back) {
    back = h('button', {id:'mgBack', class:'lk', type:'button', onclick:() => { if (!isStockDetail() || !stockPhone.back()) hooks.onTechCheck(true); }}, '‹ Tech Check');
    parent.prepend(back);
  }
  /* James, 12 Dec 2026: on a truck page the bottom bar's Fleet button was already lit, so tapping it did nothing and
     the only way out was back to Tech Check. A second button goes to the Fleet board. */
  let home = $('mgHome');
  if (!home) {
    home = h('button', {id:'mgHome', class:'lk', type:'button', style:'margin-left:8px', onclick:() => {
      detail = null; home.remove();
      for (const panel of parent.children) panel.hidden = panel.id === 'mgBack';
      setView('board'); $('tabBoard')?.focus();
    }}, 'Fleet board');
    back.after(home);
  }
  home.disabled = MG.busy || (isStockDetail() && stockPhone.busy());
  back.hidden = false; back.disabled = MG.busy || (isStockDetail() && stockPhone.busy());
  back.textContent = isStockDetail() && stockPhone.hasBack() ? '‹ Back' : '‹ Tech Check';
  for (const panel of parent.children) if (panel !== back && panel !== home) panel.hidden = panel.id !== visible;
  const box = $(visible), d = MG.data;
  if (section === 'cameras') { if (!part || part === 'feed') mgNow(vs); return; }
  if (!d) {
    const failed = MG.state === 'failed';
    box.replaceChildren(h('p', {role:'status'}, failed ? MG.err : 'Reading Tech Check records…'),
      ...(failed ? [h('button', {class:'lk', type:'button', onclick:() => mgLoad(true)}, 'Try again')] : []));
    return;
  }
  if (isStockDetail()) {
    if (!part || part==='phoneStock') box.replaceChildren(stockPhone.render(section,d));
    return;
  }
  const openDetail = (target, techId) => { detail = {section:target, id:techId}; mgDraw(); $('mgBack')?.focus(); };
  if (section === 'conflicts') {
    const idx = mgIndex(vs), conflicts = [];
    for (const tech of d.techs.filter(t => !t.test)) {
      for (const item of tech.units.filter(u => u.tag && u.status !== 'missing')) {
        const name = item.type + ' ' + item.tag, unit = mgUnitOf(idx, name);
        if (unit?.place === 'field') conflicts.push(h('button', {type:'button', class:'lk',
          onclick:() => openDetail('truck', tech.id)}, name + ' · ' + tech.name + '’s truck / field board'));
      }
    }
    const message = S.meta ? 'No truck units also appear in the field on this board reading.' : 'Waiting for the field board reading…';
    box.replaceChildren(h('h3', {text:'Truck and field conflicts'}), ...(conflicts.length ? conflicts : [h('p', {role:'status',text:message})]));
    return;
  }
  if (section === 'inspection') {
    const tech = d.techs.find(t => t.id === id);
    box.replaceChildren(tech ? mgChecks(d,[tech]) : h('p',{role:'status'},'This truck is no longer on the list.'));
    if (tech) box.append(h('button', {type:'button',class:'lk',onclick:() => openDetail('truck',id)}, 'View truck stock'));
    return;
  }
  if (section === 'truck') {
    if (part && !['trucks', 'feed'].includes(part)) return;
    const tech = d.techs.find(t => t.id === id);
    if (!tech) { box.replaceChildren(h('p', {role:'status'}, 'This truck is no longer on the list.')); return; }
    if (MG.edit && $('mgEdit') && part !== 'trucks') return;
    box.replaceChildren(mgTruck(tech, mgIndex(vs)));
    if (MG.edit) mgEditSync(tech);
    else box.append(h('button', {type:'button',class:'lk',onclick:() => openDetail('inspection',id)}, 'View inspection results'));
    return;
  }
  if (part === 'feed') return;
  if (section === 'handoff') {
    const x = d.exchanges?.find(row => row.id === id);
    box.replaceChildren(x ? mgExchange(x, mgIndex(vs)) : h('p', {role:'status'}, d.exchanges ? 'This handoff is no longer on the list.' : 'The handoff log could not be read.'));
  } else if (section === 'received') {
    const rows = d.exchanges?.filter(row => row.state === 'accepted');
    box.replaceChildren(h('h3', {text:'Received handoffs'}), ...(rows?.length ? rows.map(x => mgExchange(x, mgIndex(vs))) :
      [h('p', {role:'status'}, rows ? 'No received handoffs.' : 'The handoff log could not be read.')]));
  } else if (section === 'handoffs') box.replaceChildren(mgExchanges(d, mgIndex(vs)));
  else if (section === 'vendor') box.replaceChildren(mgVendors() || h('p', {role:'status'}, 'Vendor follow-up is unavailable.'));
  else if (section === 'sim') box.replaceChildren(mgSims(d));
  else if (section === 'standard') box.replaceChildren(mgStd(d));
  else if (section === 'gaps') box.replaceChildren(mgGaps(d));
  else if (section === 'shelf') box.replaceChildren(mgShelf(d) || h('p', {role:'status'}, 'The shelf could not be read just now.'));
  else if (section === 'restart') box.replaceChildren(mgRestart(d) || h('p', {role:'status'}, 'There is no truck restart to show.'));
}

function mgShow(on){ MG.on=on; $("tabManager").hidden=!on;
  $("tabTech").hidden = on || !(hooks && typeof hooks.onTechCheck==="function");
  if(MGK && typeof MGK.known==="function") MGK.known(on);
  if(!on && S.view==="manager") setView("board"); shShow(); }
function mgLoad(fresh){
  if(!MGK || MG.state==="loading") return;
  MG.state="loading"; mgSeen();
  MGK.read(!!fresh).then(d=>{ MG.data=d; MG.err=""; MG.at=Date.now(); MG.state="ready"; if(!MG.on) mgShow(true); },
    e=>{ MG.err=(e && e.message) || "Trucks and inspections could not be read just now."; MG.state = MG.data ? "ready" : "failed"; if(e && e.gone) mgShow(false); })
   .then(()=>{ shShow(); mgSeen(); });
}
/* What the Owner is looking at, drawn again: the Manager tab, or the Shelf tab (its own area since 29 Dec 2026). */
function mgSeen(part){ if(S.view==="manager") mgDraw(part); else if(S.view==="shelf" && (!part || part==="shelf")) shDraw(); }
/* IT's own Shelf tab (James, 29 Dec 2026: "Is it set up on victors log in also?"). An IT sign-in has no manager read, so the
   Tech Check page around this app reads the shelf alone (hooks.shelfOnly). The Owner's shelf still comes with his manager read. */
const SHK = hooks && hooks.shelfOnly && typeof hooks.shelfOnly.read==="function" ? hooks.shelfOnly : null;
const SH = { data:null, at:0, state:"idle" };
const shOwn = () => Boolean(MG.on && MG.data && MG.data.shelf);
const shData = () => shOwn() ? MG.data : (SH.data && SH.data.shelf ? SH.data : null);
function shLoad(fresh){
  if(!SHK || SH.state==="loading" || shOwn()) return;
  SH.state="loading"; if(S.view==="shelf") shDraw();
  SHK.read(!!fresh).then(d=>{ SH.data=d; SH.at=Date.now(); },()=>{}).then(()=>{ SH.state="ready"; shShow(); if(S.view==="shelf") shDraw(); });
}
const shReload = () => shOwn() ? mgLoad(true) : shLoad(true);
function mgStart(){
  $("tabManager").addEventListener("click",()=>{
    if (matchMedia(MANAGER_PHONE_MEDIA).matches && hooks.onTechCheck) { hooks.onTechCheck(true); return; }
    detail = null;
    $("mgHome")?.remove();
    for (const panel of $("viewManager").children) panel.hidden = panel.id === "mgBack";
    setView("manager");
  });
  $("tabShelf").addEventListener("click",()=>setView("shelf"));
  shLoad(false);
  if(!MGK) return;
  if(detail || hooks.startView==="manager" || (typeof MGK.wasKnown==="function" && MGK.wasKnown())) mgShow(true);
  mgLoad(false);
}
function mgOpen(){ if (!detail || detail.section === "vendor") vqLoad(); mgDraw(); if(MG.state==="idle" || MG.state==="failed" || (MG.state==="ready" && Date.now()-MG.at>60000 && !MG.edit && !MG.busy)) mgLoad(true); }
/* Which board unit a truck's unit is, when exactly one carries that name. */
function mgIndex(vs){ const idx={}; for(const v of vs){ if(v.mhOnly && !v.name) continue; const k=mgKey(v.name); if(k) (idx[k]=idx[k]||[]).push(v); } return idx; }
const mgUnitOf = (idx, name) => { const hit=idx[mgKey(name)]; return hit && hit.length===1 ? hit[0] : null; };

/* part: nothing for everything, or one of "checks", "trucks", "x", "tools"; "feed" is what a new camera reading can change. */
function mgDraw(part){
  const vs = S.meta ? allViews() : [], feed = part==="feed";
  if (detail) { drawManagerDetail(part, vs); return; }
  $("mgShelf").replaceChildren(); $("mgShelf").hidden=true;
  if(!part || feed) mgNow(vs);
  const d=MG.data;
  if(!d){
    if(feed) return;
    $("mgToday").replaceChildren(MG.state==="failed" ? h("div",{class:"box"},h("p",{text:MG.err}),h("div",{class:"links"},h("button",{class:"lk",type:"button",onclick:()=>mgLoad(true)},"Try again"),mgTool("team","Open the older truck screen")))
      : h("div",{class:"box"},h("p",{class:"note",text:"Reading what needs you…"})));
    for(const [id] of MGREC) $(id).replaceChildren(); mgRecs(); return;
  }
  if(!part || part!=="phoneStock") mgTodayDraw(d);
  const real=d.techs.filter(t=>!t.test), tests=d.techs.filter(t=>t.test), idx=mgIndex(vs);
  if(!part || part==="x" || part==="restart"){ const box=$("mgRestart"); box.replaceChildren(...[mgRestart(d)].filter(Boolean));
    box.toggleAttribute("data-pending", Boolean(d.restart && d.restart.trucks.some(t=>t.active && !t.countedAt))); }
  if(!part || part==="checks") $("mgChecks").replaceChildren(mgChecks(d, real));
  if(!part || feed || part==="trucks"){
    const editing = MG.edit ? d.techs.find(x=>x.id===MG.edit.id) : null;
    if(MG.edit && !editing) MG.edit=null;
    /* A truck being changed is left alone when the rest is redrawn, so the typing is never lost. */
    if(part==="trucks" || !editing || !$("mgEdit")) $("mgTrucks").replaceChildren(mgTrucks(real, tests, idx));
    if(editing) mgEditSync(editing);
  }
  if(!part || part==="x"){ $("mgGap").replaceChildren(mgGaps(d)); $("mgX").replaceChildren(mgExchanges(d, idx)); }
  if(!part || part==="x" || part==="ven") $("mgVen").replaceChildren(...[mgVendors()].filter(Boolean));
  if(!part || part==="x" || part==="sim") $("mgSim").replaceChildren(mgSims(d));
  if(!part || part==="x" || part==="std") $("mgStd").replaceChildren(mgStd(d));
  if(!part || part==="tools") $("mgTools").replaceChildren(mgTools());
  mgRecs();
}
/* The manager's first screen (James, 28 Dec 2026: "should show everything i need to look at and everything needing my
   attention"): one line, the numbers, what needs him, today's trucks. Every older box is one tap under it, one at a time. */
const MGREC = [["mgTrucks","trucks","What is on each truck"],["mgChecks","checks","Truck inspections"],["mgX","handoffs","Handoffs"],["mgGap","gaps","Handoff check"],
  ["mgSim","sims","SIM drawer"],["mgStd","standard","Truck standard"],["mgVen","vendor","Waiting on vendor"],["mgRestart","restart","Truck inventory"],["mgNow","cameras","Cameras right now"],["mgTools","tools","Other screens"]];
function mgRecs(){ for(const [id,key] of MGREC) $(id).hidden = MG.rec!==key; }
function mgRec(key){ MG.rec = MG.rec===key ? "" : key; mgTodayDraw(MG.data); mgRecs();
  const at=MGREC.find(r=>r[1]===MG.rec); if(at) $(at[0]).scrollIntoView({block:"start",behavior:matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth"}); }
function mgGo(go){
  if(go.unit){ openByName(go.unit,true); return; }
  if(go.section==="shelf"){ setView("shelf"); return; }
  if(go.section){ MG.rec=""; mgRec(go.section); return; }
  if(go.view){ if(go.view==="board"){ S.filter="down"; S.fam="all"; setView("board"); render(); } else { const tab=VIEWS[go.view] && $(VIEWS[go.view][1]); if(tab && !tab.hidden) tab.click(); } return; }
  if(go.workspace && hooks && typeof hooks.onScreen==="function") hooks.onScreen(go.workspace);
}
/* The rest of the list (investigations, POs, holidays, text replies, the Fix list) is read beside the trucks, at most every 5 minutes. */
function mgNeeds(fresh){
  if(!MGK || typeof MGK.needs!=="function" || MG.needBusy || detail || (!fresh && Date.now()-MG.needAt<300000)) return;
  MG.needBusy=true; MGK.needs().then(n=>{ MG.need=n; MG.needAt=Date.now(); },()=>{}).then(()=>{ MG.needBusy=false; if(S.view==="manager" && !detail && MG.data) mgTodayDraw(MG.data); });
}
/* The Operations board: every piece of work today in four columns. Six cards a column, then "Show all". */
function mgOps(ops, reading){
  const card=c=>h("button",{type:"button",class:"mt-opscard c-"+c.col+(c.late && c.col!=="done" ? " late" : "")+(c.you ? " you" : ""),"data-ops":c.id,onclick:()=>mgGo(c.go)},
    h("b",{text:c.title}),h("span",{class:"o-next",text:c.next}),
    h("span",{class:"o-meta"},h("span",{class:"o-who",text:c.owner}),h("span",{text:c.when}),
      c.late && c.col!=="done" ? h("span",{class:"o-tag o-late",text:"Late"}) : null,c.you ? h("span",{class:"o-tag o-you",text:"Needs you"}) : null,
      c.tag ? h("span",{class:"o-tag o-cust",text:c.tag}) : null,c.unverified ? h("span",{class:"o-tag o-unv",text:"Not confirmed in mHelp"}) : null,c.stale ? h("span",{class:"o-tag o-old",text:"Old reading"}) : null));
  if(!MG.opsCol) MG.opsCol="ready";
  const total=ops.cards.length, sub=[total ? mgPlural(total,"item")+" today" : (reading ? "Reading…" : "No work found today"), ops.late ? ops.late+" late" : "", ops.you ? ops.you+" need you" : ""].filter(Boolean).join(" · ");
  return h("section",{class:"mt-ops","aria-label":"Operations board"},
    h("header",null,h("h3",{text:"Operations board"}),h("p",{text:sub})),
    h("div",{class:"mt-opstabs",role:"group","aria-label":"Column"},...OPS_COLUMNS.map(k=>h("button",{type:"button","aria-pressed":String(MG.opsCol===k.key),onclick:()=>{ MG.opsCol=k.key; mgTodayDraw(MG.data); }},k.label+" "+ops.cols[k.key].length))),
    h("div",{class:"mt-opscols"},...OPS_COLUMNS.map(k=>{ const list=ops.cols[k.key], open=MG.opsAll===k.key, shown=open ? list : list.slice(0,6);
      return h("div",{class:"mt-opscol"+(MG.opsCol===k.key ? " on" : ""),"data-col":k.key},h("h4",null,k.label,h("span",{text:String(list.length)})),
        ...shown.map(card),!list.length ? h("p",{class:"mt-opsempty",text:k.empty}) : null,
        list.length>6 ? h("button",{type:"button",class:"mt-opsmore",onclick:()=>{ MG.opsAll=open ? "" : k.key; mgTodayDraw(MG.data); }},open ? "Show fewer" : "Show all "+list.length) : null); })),
    ops.stale.length ? h("p",{class:"mt-unread",text:"Old reading: "+ops.stale.join("; ")+". Cards from it may be out of date."}) : null,
    ops.unread.length && !reading ? h("p",{class:"mt-unread",text:"Could not read: "+ops.unread.join("; ")+". Work there is not on this board."}) : null);
}
function mgTodayDraw(d){
  if(!d || detail) return;
  const vs=S.meta ? allViews() : null, all=vs && countsOf(vs), n=MG.need;
  const board=all && {at:Date.now(), official:!!S.mh, down:all.down, issues:all.issues, unknown:all.unknown, up:all.up,
    downUnits:vs.filter(v=>countable(v) && v.status==="down").map(v=>{ let why=""; try{ const p=planFor(v); why=p ? p.likely : ""; }catch(_){} return {name:v.name, site:v.site||"", why, seen:(v.u && v.u.lo ? v.u.lo*1000 : 0), power:powerFor(v)}; })};
  const t=managerToday({...(n||{}), board:board||null, manager:d}, Date.now(), SD.rep ? sdIssues(sdNow(), SD.rep, sdToday()).card.length : undefined);
  const done={}; if(vs) for(const v of vs) if(countable(v) && v.status==="down"){ const x=doneFor(v); if(x.length) done[v.name]=x; }
  const ops=opsBoard({...(n||{}), board:board||null, manager:d, done}, Date.now());
  const reading=(typeof MGK.needs==="function" && !n) || !S.meta;
  const line={trucks:"Change what a truck carries", checks:"Today, item by item", shelf:d.shelf ? shelfTally(d.shelf).ready+" ready" : "", handoffs:d.exchanges ? mgPlural(d.exchanges.length,"handoff")+" on record" : "",
    gaps:d.gaps && d.gaps.selftest ? (d.gaps.selftest.failed ? "Self-test failed" : "Self-test passed") : "", sims:d.sims ? d.sims.cards.filter(c=>c.status==="in_drawer").length+" in the drawer" : "", standard:"How many each truck carries",
    vendor:"Open emails", restart:"Before and after the 23 Dec clear-out", cameras:"Up, down and unknown", tools:"Tech Check and COS"};
  const btn=(text,go,cls)=>h("button",{class:cls||"lk",type:"button",onclick:()=>mgGo(go)},text);
  $("mgToday").replaceChildren(
    h("header",{class:"mt-hero"+(t.act ? " act" : "")},h("div",{role:"status"},h("h2",{text:t.act || !reading ? t.headline : "Reading what needs you…"}),
        h("p",{text:(MG.err ? MG.err+" " : "")+(MG.at ? "Read "+fmtClock.format(new Date(MG.at))+"." : "")+(reading ? " Still reading the rest…" : "")})),
      h("div",{class:"mt-heroacts"},TT ? h("button",{class:"lk",type:"button",id:"mgText",onclick:()=>TT({})},"Text a tech") : null,
        h("button",{class:"lk",type:"button",disabled:MG.state==="loading",onclick:()=>{ mgLoad(true); mgNeeds(true); }},MG.state==="loading" ? "Reading…" : "Read again"))),
    h("div",{class:"mt-tiles"},...t.tiles.map(x=>h("button",{class:"mt-tile t-"+x.tone,type:"button","data-tile":x.key,onclick:()=>mgGo(x.go)},h("b",{text:x.value}),h("span",{text:x.label})))),
    mgOps(ops, reading),
    h("div",{class:"mt-cols"},
      h("section",{class:"mt-need","aria-label":"What needs you"},h("h3",{text:"What needs you"}),
        ...t.rows.map(x=>h("article",{class:"mt-row t-"+x.tone+(x.units ? " wide" : ""),"data-need":x.id},h("div",{class:"mt-main"},h("h4",{text:x.title}),
          x.detail ? h("p",{class:"mt-detail",text:x.detail}) : null,
          x.units && x.units.length ? h("div",{class:"mt-units"},...x.units.map(u=>h("button",{type:"button",class:"mt-unit",title:u.why||null,onclick:()=>mgGo({unit:u.name})},h("b",{text:u.name}),u.site ? h("span",{text:u.site}) : null))) : null,
          h("p",{class:"mt-todo",text:x.todo})),btn(x.button,x.go))),
        !t.rows.length && !reading ? h("p",{class:"note",text:t.unread.length ? "Nothing found in what could be read." : "Everything was read. Nothing is waiting on you."}) : null,
        t.unread.length && !reading ? h("p",{class:"mt-unread",text:"Could not read: "+t.unread.join("; ")+". Anything waiting there is not on this list."}) : null),
      h("section",{class:"mt-trucks","aria-label":"Trucks today"},h("h3",{text:"Trucks today"}),
        ...t.trucks.map(k=>h("article",{class:"mt-truck "+(k.ready ? "ok" : "bad"),"data-truck":k.id},h("div",{class:"mt-who"},h("h4",{text:k.name}),h("span",{class:"pill "+(k.ready ? "s-up" : "s-down"),text:k.ready ? "Ready" : "Not ready"})),
          h("dl",null,...k.facts.flatMap(f=>[h("dt",{class:"f-"+f.tone,text:f.label}),h("dd",{text:f.text})])))),
        !t.trucks.length ? h("p",{class:"note",text:"No service tech is set up."}) : null)),
    h("section",{class:"mt-need","aria-label":"Today's MHelp work orders"},h("h3",{text:"Today's MHelp work orders"}),h("p",{class:"note",text:t.workOrders.note}),
      ...t.workOrders.rows.map(w=>h("article",{class:"mt-row t-"+(w.tone==="ok"?"info":w.tone),"data-wo":w.ticket||""},h("div",{class:"mt-main"},
        h("h4",{text:(w.ticket?"WO #"+w.ticket:"Unlinked appointment")+" · "+w.site}),
        h("p",{class:"mt-detail",text:w.job+" · "+w.tech+" · "+w.time}),h("p",{class:"mt-detail"},h("b",{text:w.status})),
        h("p",{class:"mt-todo",text:w.next}),w.equipment.length?h("p",{class:"mt-todo",text:"Truck records: "+w.equipment.join(", ")}):null)))),
    h("nav",{class:"mt-recs","aria-label":"Records and tools"},h("h3",{text:"Records and tools"}),h("div",null,...MGREC.filter(([,key])=>key!=="restart" || d.restart).map(([id,key,label])=>
      h("button",{type:"button","aria-expanded":String(MG.rec===key),"aria-controls":id,"data-rec":key,onclick:()=>mgRec(key)},h("b",{text:label}),h("small",{text:line[key]||"Could not be read"}))))));
  mgNeeds(false);
}

/* Cameras right now: the same numbers as the Board tab, and the down units by name. */
function mgNow(vs){
  if(!S.meta){ $("mgNow").replaceChildren(h("div",{class:"box"},h("h3",{text:"Cameras right now"}),h("p",{class:"note",text:"Loading the camera reading…"}))); return; }
  const c={down:0,issues:0,unknown:0,up:0}; for(const v of vs) if(c[v.status]!==undefined) c[v.status]++;
  const down=vs.filter(v=>v.status==="down").sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));
  const num=k=>h("button",{class:"mgnum s-"+k,type:"button","aria-label":c[k]+" "+LABEL[k]+". Show them on the board.",onclick:()=>{ S.filter=k; S.fam="all"; setView("board"); render(); }},h("b",{text:c[k]}),h("span",{text:LABEL[k]}));
  $("mgNow").replaceChildren(h("div",{class:"box"},h("h3",{text:"Cameras right now"}),
    h("div",{class:"mgnums"},num("down"),num("issues"),num("unknown"),num("up")),
    down.length ? [h("p",{class:"note",text:"Down now. Tap one to open it."}), h("div",{class:"chips mgdown"},...down.map(v=>h("button",{class:"chip",type:"button",onclick:()=>openUnit(v.id)},v.name)))]
                : h("p",{class:"note",text:"No field unit is down."}),
    h("div",{class:"links"},h("button",{class:"lk",type:"button",onclick:()=>{ M.f = down.length ? "down" : "all"; setView("map"); }}, down.length ? "Show the down units on the map" : "Open the map"))));
}

/* Today's truck inspections. Techs do these on their phone; this only reads them. */
function mgChecks(d, techs){
  const ready=techs.filter(t=>t.ready).length, none=techs.filter(t=>!t.inspection.done);
  const line = !techs.length ? "No service tech is set up."
    : ready===techs.length ? (techs.length===1 ? "The truck is ready." : "All "+techs.length+" trucks are ready.")
    : ready+" of "+mgPlural(techs.length,"truck")+" ready."+(none.length ? " No inspection today from "+none.map(t=>t.name).join(", ")+"." : "");
  return h("div",{class:"box"},h("h3",{text:"Truck inspections · "+mgDay(d.day)}),h("p",{class:"big",text:line}),
    ...techs.map(t=>{ const i=t.inspection, s=t.stockCheck;
      return h("div",{class:"mgtech"},
        h("div",{class:"mgwho"},h("span",{class:"who",text:t.name}),h("span",{class:"pill "+(t.ready?"s-up":"s-down"),text:t.ready?"Truck ready":"Not ready"})),
        h("div",{class:"mgchecks"},
          mgCheck(i.truck?"ok":"bad","Truck inspection", i.truck ? "Done "+mgClock(i.at) : i.done ? "Sent "+mgClock(i.at)+". Not every item passed." : "Not done today"),
          mgCheck(i.trailer==="done"?"ok":i.trailer==="not_taking"?"info":"bad","Trailer inspection", i.trailer==="done" ? "Done "+mgClock(i.at) : i.trailer==="not_taking" ? "Not taking a trailer" : i.done ? "Sent "+mgClock(i.at)+". Not every item passed." : "Not done today"),
          mgCheck(s.state==="done"?"ok":s.state==="verify"?"warn":"bad","Truck stock check", s.state==="done" ? "Done "+mgClock(s.at) : s.state==="verify" ? "Waiting on "+mgFirst(t.name)+" to check the truck" : "Stock is short")));
    }),
    h("p",{class:"note",text:"Techs do these in Tech Check on their phone. This screen only reads them."}));
}

/* What each truck carries. */
function mgTrucks(techs, tests, idx){
  return h("div",{class:"box"},h("h3",{text:"What is on each truck"}),
    techs.length ? h("div",{class:"mgcards"},...techs.map(t=>mgTruck(t, idx))) : h("p",{class:"note",text:"No truck is set up."}),
    tests.length ? h("div",{class:"links mgmore"},h("button",{class:"lk",type:"button","aria-expanded":String(MG.tests),onclick:()=>{ MG.tests=!MG.tests; mgDraw("trucks"); }},(MG.tests?"Hide ":"Show ")+mgPlural(tests.length,"test account"))) : null,
    tests.length && MG.tests ? h("div",{class:"mgcards"},...tests.map(t=>mgTruck(t, idx))) : null);
}
function mgTruck(t, idx){
  if(MG.edit && MG.edit.id===t.id) return mgEditor(t);
  const short=t.stock.filter(s=>s.have<s.need), gone=t.units.filter(u=>u.status==="missing"), used=t.units.filter(u=>u.status==="used").length+t.sims.filter(s=>s.status==="used").length, nosim=t.sims.filter(s=>s.status==="missing");
  const parts=[]; if(gone.length) parts.push(mgPlural(gone.length,"unit")+" missing"); if(nosim.length) parts.push(mgPlural(nosim.length,"SIM")+" missing"); if(short.length) parts.push("batteries short"); if(used) parts.push(used+" used, waiting on a replacement");
  const tone = gone.length||nosim.length||short.length ? " h" : used ? " p" : "";
  const flags=[];
  const unit=u=>{ if(u.status==="missing") return h("span",{class:"mgitem none",text:"No "+u.type});
    const name=u.type+" "+u.tag, v=mgUnitOf(idx,name);
    if(v && v.place==="field") flags.push(name+" is on this truck, but the board has it in the field"+(LABEL[v.status] ? " ("+LABEL[v.status]+")" : "")+".");
    const text=name+(u.status==="used" ? " · used"+(u.ticket?" on #"+u.ticket:"") : "");
    return v ? h("button",{class:"mgitem"+(u.status==="used"?" used":""),type:"button","aria-label":"Open "+name,onclick:()=>openUnit(v.id)},text) : h("span",{class:"mgitem"+(u.status==="used"?" used":""),text:text}); };
  const units=t.units.map(unit);
  return h("div",{class:"tcard mgtruck"+tone},
    h("div",{class:"mgwho"},h("span",{class:"who"},t.name,t.test?h("span",{class:"tag",text:"Test"}):null),h("span",{class:"mgsum",text:parts.length ? parts.join(" · ") : "Fully stocked"})),
    h("dl",{class:"kv mgkit"},
      h("dt",{text:"Units"}),h("dd",null,...units),
      h("dt",{text:"SIMs"}),h("dd",null,...t.sims.map(s=>s.status==="missing" ? h("span",{class:"mgitem none",text:"No SIM "+s.slot}) : h("span",{class:"mgitem"+(s.status==="used"?" used":""),text:s.number+(s.status==="used"?" · used":"")}))),
      h("dt",{text:"Batteries"}),h("dd",null,...t.stock.map(s=>h("span",{class:"mgitem"+(s.have<s.need?" none":""),text:s.label+" "+s.have+" of "+s.need})))),
    flags.map(f=>h("p",{class:"mgflag",text:f})),
    t.restock.length ? h("p",{class:"note",text:"Waiting on IT: "+t.restock.map(r=>r.item+" ("+r.status+")").join(", ")+"."}) : null,
    h("div",{class:"links"},h("button",{class:"lk",type:"button",disabled:MG.busy||!!MG.edit,onclick:()=>{ MG.edit=mgDraft(t); mgDraw("trucks"); const first=$("mgEdit") && $("mgEdit").querySelector("input"); if(first) first.focus(); }},"Add or remove")));
}

/* Changing one truck. Nothing is saved until the list of changes has been read and Save is tapped. */
function mgDraft(t){ const e={ id:t.id, units:{}, sims:{}, stock:{}, err:"" };
  for(const u of t.units) e.units[u.type]=u.tag; for(const s of t.sims) e.sims[String(s.slot)]=s.number; for(const s of t.stock) e.stock[s.key]=String(s.have); return e; }
function mgChanges(t, e){ const out=[];
  for(const u of t.units){ const now=(e.units[u.type]||"").trim();
    if(now!==u.tag) out.push(u.tag ? (now ? u.type+" "+u.tag+" comes off, "+u.type+" "+now+" goes on" : u.type+" "+u.tag+" comes off the truck") : u.type+" "+now+" goes on the truck");
    else if(u.status==="used" && now) out.push(u.type+" "+u.tag+" is marked used. Saving marks it ready on the truck again."); }
  for(const s of t.sims){ const now=(e.sims[String(s.slot)]||"").trim(); if(now && now!==s.number) out.push(s.number ? "SIM "+s.slot+": "+s.number+" is replaced by "+now : "SIM "+s.slot+": "+now+" goes on the truck"); }
  for(const s of t.stock){ const now=mgQty(e.stock[s.key]); if(now!==null && now!==s.have) out.push(s.label+": "+s.have+" becomes "+now); }
  return out; }
/* Only a real change is worth a save: a save always sends the tech back to check the truck. */
function mgReal(t, e){ return t.units.some(u=>(e.units[u.type]||"").trim()!==u.tag) || t.sims.some(s=>{ const now=(e.sims[String(s.slot)]||"").trim(); return now && now!==s.number; }) || t.stock.some(s=>{ const now=mgQty(e.stock[s.key]); return now!==null && now!==s.have; }); }
function mgBad(t, e){ for(const s of t.stock) if(mgQty(e.stock[s.key])===null) return "Enter a whole number for "+s.label+"."; return ""; }
function mgPhoneEditor(t, field) {
  const draft = MG.edit;
  const edit = draft.phone || (draft.phone = {step:'category', category:'', key:''});
  const go = step => {
    edit.step = step; draft.err = '';
    if (step === 'value') edit.input = String((edit.category === 'unit' ? draft.units : edit.category === 'sim' ? draft.sims : draft.stock)[edit.key] ?? '');
    mgDraw('trucks');
    ($('mgEdit')?.querySelector('input') || $('mgEdit')?.querySelector('h3'))?.focus();
  };
  const pick = (label, action) => h('button', {type:'button', class:'lk', onclick:action}, label);
  const title = text => h('h3', {tabindex:'-1', text});
  const rows = edit.category === 'unit' ? t.units.map(u => ({key:u.type, label:u.type, current:u.tag || 'Empty'}))
    : edit.category === 'sim' ? t.sims.map(s => ({key:String(s.slot), label:'SIM ' + s.slot, current:s.number || 'Empty'}))
    : t.stock.map(s => ({key:s.key, label:s.label, current:s.have + ' of ' + s.need}));
  const selected = rows.find(row => row.key === edit.key);
  const cancel = pick('Cancel edit', () => { if (!MG.busy) { MG.edit = null; mgDraw('trucks'); } });
  const controls = [];
  if (edit.step === 'category') {
    controls.push(title('What do you want to change?'));
    for (const [key, label] of [['unit','Unit on this truck'],['sim','Spare SIM'],['stock','Battery count']])
      controls.push(pick(label, () => { edit.category = key; edit.key = ''; go('item'); }));
  } else if (edit.step === 'item') {
    controls.push(title(edit.category === 'stock' ? 'Which battery?' : edit.category === 'unit' ? 'Which unit slot?' : 'Which SIM slot?'));
    for (const row of rows) controls.push(pick(row.label + ' · ' + row.current, () => { edit.key = row.key; go(edit.category === 'unit' && t.units.find(u => u.type === row.key)?.tag ? 'action' : 'value'); }));
    if (!rows.length) controls.push(h('p', {text:'No items in this category.'}));
    controls.push(pick('Back', () => go('category')));
  } else if (edit.step === 'action' && selected) {
    controls.push(title('What should happen to ' + selected.label + ' ' + selected.current + '?'),
      pick('Remove from this truck', () => { draft.units[edit.key] = ''; go('review'); }),
      pick('Replace this unit', () => go('value')), pick('Back', () => go('item')));
  } else if (edit.step === 'value' && selected) {
    const values = edit.category === 'unit' ? draft.units : edit.category === 'sim' ? draft.sims : draft.stock;
    const question = edit.category === 'unit' ? 'Which ' + selected.label + ' number goes on this truck?' :
      edit.category === 'sim' ? 'Which SIM number goes in this slot?' : 'How many ' + selected.label + ' are on the truck?';
    controls.push(title(question), field(selected.label, edit.input ?? '', value => { edit.input = value; },
      edit.category === 'stock' ? {inputmode:'numeric',maxlength:'4'} : {}),
      h('p', {id:'mgValueError', role:'alert'}), pick('Review change', () => {
        const message = edit.category === 'stock' && mgQty(edit.input) === null ? 'Enter a whole battery count.' : !String(edit.input || '').trim() ? 'Enter a number to continue.' : '';
        if (!message) values[edit.key] = edit.input;
        if (message || !mgReal(t, draft)) { $('mgValueError').textContent = message || 'Enter a different value to save a change.'; return; }
        go('review');
      }), pick('Back', () => go('item')));
  } else {
    controls.push(title('Save this truck change?'), h('div', {id:'mgDiff'}),
      h('button', {class:'fixbtn', id:'mgSave', type:'button', onclick:() => mgSave(t)}, 'Save truck'),
      pick('Change another item', () => { if (!MG.busy) go('category'); }));
  }
  cancel.id = 'mgCancel';
  return h('div', {class:'box mgtruck mgedit mgphoneedit',id:'mgEdit'},
    h('p', {class:'who',text:t.name + '’s truck'}), ...controls, cancel);
}

function mgEditor(t){ const e=MG.edit;
  const field=(label, value, set, attrs)=>h("label",{class:"mgfield"},h("span",{text:label}),
    h("input",Object.assign({class:"tin",value:value,autocomplete:"off",autocapitalize:"characters",spellcheck:"false",maxlength:"40",oninput:ev=>{ set(ev.target.value); e.err=""; mgEditSync(t); }},attrs||{})));
  if (detail?.section === "truck") return mgPhoneEditor(t, field);
  return h("div",{class:"tcard mgtruck mgedit",id:"mgEdit"},
    h("div",{class:"mgwho"},h("span",{class:"who",text:"Change "+t.name+"’s truck"})),
    h("h3",{text:"Units"}),
    h("div",{class:"mgfields"},...t.units.map(u=>field(u.type, e.units[u.type]||"", v=>{ e.units[u.type]=v; }, {placeholder:"None on the truck"}))),
    h("p",{class:"note",text:"Type the unit number. Clear a box to take that unit off the truck."}),
    h("h3",{text:"SIM cards"}),
    h("div",{class:"mgfields"},...t.sims.map(s=>field("SIM "+s.slot, e.sims[String(s.slot)]||"", v=>{ e.sims[String(s.slot)]=v; }, {placeholder:"None"}))),
    h("p",{class:"note",text:"A SIM can be replaced here, not removed. A cleared box leaves that SIM as it is."}),
    h("h3",{text:"Batteries on the truck"}),
    h("div",{class:"mgfields"},...t.stock.map(s=>field(s.label+" (carries "+s.need+")", e.stock[s.key], v=>{ e.stock[s.key]=v; }, {inputmode:"numeric",maxlength:"4"}))),
    h("div",{id:"mgDiff"}),
    h("div",{class:"form"},h("div",{class:"btns"},
      h("button",{class:"fixbtn",id:"mgSave",type:"button",onclick:()=>mgSave(t)},"Save truck"),
      h("button",{class:"fixbtn alt",id:"mgCancel",type:"button",onclick:()=>{ if(MG.busy) return; MG.edit=null; mgDraw("trucks"); }},"Cancel"))));
}
function mgEditSync(t){ const e=MG.edit, box=$("mgDiff"), btn=$("mgSave"); if(!e || !box || !btn) return;
  const ch=mgChanges(t,e), real=mgReal(t,e), bad=mgBad(t,e);
  box.replaceChildren(...[
    e.err ? h("p",{class:"mgerr",role:"alert",text:e.err}) : null,
    bad ? h("p",{class:"mgerr",text:bad}) : null,
    real ? [h("p",{class:"note",text:"This will change:"}),h("ul",{class:"mgdiff"},...ch.map(x=>h("li",{text:x}))),
            h("p",{class:"note",text:"It is saved with your name. "+mgFirst(t.name)+" then has to check the truck again in Tech Check before leaving."})]
         : h("p",{class:"note",text:"Nothing is changed yet."})].flat().filter(Boolean));
  btn.disabled = MG.busy || !real || !!bad; btn.textContent = MG.busy ? "Saving…" : "Save truck"; $("mgCancel").disabled = MG.busy;
  for(const input of $("mgEdit").querySelectorAll("input")) input.disabled = MG.busy;
  if (detail && $("mgBack")) $("mgBack").disabled = MG.busy; }
async function mgSave(t){ const e=MG.edit; if(!e || MG.busy || !mgReal(t,e) || mgBad(t,e)) return;
  const kit={ units:{}, sims:{}, stock:{} };
  for(const u of t.units) kit.units[u.type]=(e.units[u.type]||"").trim();
  /* A SIM that is not being replaced is sent blank, which leaves it exactly as it is. */
  for(const s of t.sims){ const now=(e.sims[String(s.slot)]||"").trim(); kit.sims[String(s.slot)] = now!==s.number ? now : ""; }
  for(const s of t.stock) kit.stock[s.key]=mgQty(e.stock[s.key]);
  MG.busy=true; e.err=""; mgEditSync(t);
  try{ const d=await MGK.save(t.id, kit); MG.data=d; MG.at=Date.now(); MG.edit=null; MG.busy=false; mgDraw();
    toast(t.name+"’s truck is saved. "+mgFirst(t.name)+" has to check the truck again before leaving.", 9000); }
  catch(x){ MG.busy=false; e.err=(x && x.message) || "The truck could not be saved."; mgEditSync(t); }
}

/* Equipment handed between IT and Service: every step signed, with its photos. */
const MGSTATE = { awaiting_service:["Waiting on Service","s-issues"], accepted:["Received","s-up"], discrepancy:["Differences to review","s-down"], cancelled:["Cancelled","s-unknown"], returned_review:["Returned for review","s-unknown"], returned_repair:["Returned for repair","s-unknown"] };
const MGKIND = { checkout:"Handed over by ", receipt:"Received by ", owner:"Completed by ", other:"Updated by " };
/* Handoff check: every unit that went on a truck without a signed handoff, and handoffs left unsigned. */
const MGGAPKIND = { owner_override:"You loaded it without a handoff", owner_edit_no_reason:"Owner truck edit, no reason given", system:"Changed by the system", log_mode:"Let through while the block was off", other:"Loaded without a handoff" };
function mgGaps(d){
  const title=h("h3",{text:"Handoff check"});
  const g=d.gaps;
  if(!g) return h("div",{class:"box"},title,h("p",{class:"note",text:"The handoff check could not be read just now."}));
  const gone=g.gone||[];
  const total=g.noHandoff.length+g.loaded.length+g.late.length+(g.returns||[]).length+gone.length;
  const row=(cls, main, sub)=>h("div",{class:"prow "+cls},h("div",{class:"pmain"},h("span",{class:"name",text:main}),h("span",{class:"sub",text:sub})));
  const part=(head, rows)=>rows.length ? h("div",null,h("p",null,h("b",{text:head})),...rows) : null;
  const st=g.selftest;
  const selftest=st ? h("div",{class:"prow "+(st.failed ? "s-down" : "s-up"),id:"mgSelftest"},h("div",{class:"pmain"},
      h("span",{class:"name",text: st.failed ? "Handoff self-test: "+st.failed+" of "+(st.passed+st.failed)+" steps failed" : "Handoff self-test: all "+st.passed+" steps passed"}),
      h("span",{class:"sub",text:(st.at ? "Ran "+mgWhen(st.at) : "Last run")+(st.unit ? " on "+st.unit : "")+" · IT to Service and back, as the test accounts, undone after"}),
      ...st.fails.map(f=>h("span",{class:"sub",text:f.step+(f.got ? ": "+f.got : "")}))))
    : h("p",{class:"note",id:"mgSelftest",text:"Handoff self-test: no run yet. It runs every night at 2:29 AM."});
  return h("div",{class:"box",id:"mgGapBox"},title,selftest,
    h("p",{class:"big",text: total ? mgPlural(total,"thing")+" to look at." : "All clear. Every unit on a truck came through a signed handoff."}),
    part("Still logged to a tech who has left", gone.map(x=>row("s-down", x.tech+" · "+x.item,
      x.holds+(x.leftOn ? " · left "+mgWhen(x.leftOn) : "")+(x.since ? " · held since "+mgWhen(x.since) : "")+" · nobody is coming back to sign for this"))),
    part("On a truck with no handoff", g.noHandoff.map(x=>row("s-down", x.tech+" · "+x.unit,
      (x.by ? "Put on by "+x.by : "On the truck")+(x.at ? " · "+mgWhen(x.at) : "")+(x.listed ? "" : " · Not in the COS equipment list")))),
    part("Loaded without a handoff (last 7 days)", g.loaded.map(x=>row("s-issues", x.tech+" · "+x.unit,
      (MGGAPKIND[x.kind]||MGGAPKIND.other)+" · "+x.by+(x.at ? " · "+mgWhen(x.at) : "")+(x.reason ? " · "+x.reason : "")))),
    part("Handoffs not finished after 4 hours", g.late.map(x=>row("s-issues", (x.units.join(", ")||"Equipment"),
      x.from+" to "+x.to+" · "+(MGSTATE[x.state]||[x.state.replace(/_/g," ")])[0]+(x.hours!==null ? " · waiting "+Math.round(x.hours)+" h" : "")))),
    part("Returns not checked in by IT after 4 hours", (g.returns||[]).map(x=>row("s-issues", x.unit,
      "Sent back by "+x.from+" · "+(x.state==="identity_review" ? "Unit ID review" : "Waiting for IT")+(x.hours!==null ? " · waiting "+Math.round(x.hours)+" h" : "")))),
    h("p",{class:"note",text:(g.enforced ? "A new unit can only go on a Service truck after IT hands it over in Tech Check and Service signs for it." : "The handoff block is switched off. Units are let through and listed here.")+" Units on the trucks on 25 Nov 2026 were counted as handed over."}));
}
/* SIM drawer: every SIM card on hand, and where each one went. */
const SIMSTATE = { in_drawer:["In the drawer","s-up"], in_unit:["In a unit","s-unknown"], on_truck:["On a truck","s-unknown"], bad:["Bad","s-down"], deactivated:["Deactivated","s-down"], removed:["Removed","s-unknown"] };
/* Truck standard: every Service truck against how many of each unit it must carry. */
const STDF = { busy:false, err:"", remove:null };
/* Truck inventory after a restart (James, 23 Dec 2026: "Clear it but give me an inventory page that shows what was on
   there"). Per truck: what the app held before it was cleared, what the tech counted and signed, what is on it now, and
   what changed. Read only. A photo is fetched only when its truck's photos are opened. */
const RS_STOCK = [["recon_battery_qty","Recon"],["agm_12v_110ah_qty","AGM 110Ah"],["litime_12v_100ah_qty","LiTime 100Ah"],["battery_12v_35ah_qty","12V 35Ah"]];
const rsKey = u => (u.type+" "+String(u.tag).replace(/^0+(?=\d)/,"")).toLowerCase();
const rsName = u => u.type+" "+u.tag;
const rsStock = k => RS_STOCK.map(([key,label])=>(k[key]||0)+" "+label).join(" · ");
const rsSims = list => list.length ? mgPlural(list.length,"SIM card")+": ending "+list.map(x=>x.slice(-4)).join(", ") : "No SIM cards";
function rsShot(path,label,sig,part="restart"){ const s=MG.shots[path];
  if(s && s.url && Date.now()-s.at<240000) return h("a",{class:"mgshot"+(sig?" sig":""),href:s.url,target:"_blank",rel:"noopener noreferrer"},h("img",{src:s.url,alt:label,loading:"lazy"}),h("span",{text:label}));
  if(!s || s.url){ MG.shots[path]={ wait:true };
    (part==="shelf" && !shOwn() && SHK ? SHK.photo : MGK.photo)(path).then(url=>{ MG.shots[path]={ url:url, at:Date.now() }; },()=>{ MG.shots[path]={ failed:true }; }).then(()=>mgSeen(part)); }
  return h("span",{class:"mgshot wait",text: s && s.failed ? label+" not available" : "Loading…"});
}
/* IT's shelf: tested units ready to hand out, one column per kind, then its open spots by number (a tap adds a unit).
   Its buttons open IT's own shelf over the page (same tests, photo and rules), and the box reads again when something changed. */
function mgShelfOpen(ask){
  MG.shelfSay="";
  (shOwn() ? MGK.shelf : SHK.open)(ask,()=>shReload()).then(ok=>{ if(!ok){ MG.shelfSay="The shelf did not open. Close COS, open it again, and try once more."; mgSeen(); } });
}
/* The shop's own rack, top to bottom, as its tape labels read (James's photo, 29 Dec 2026): Spotters, Solar Spotters, Snipers.
   The Rangers stand on the floor under it. Each kind is one row, its units standing on the beam. */
const SHRACK=["Spotter","Solar Spotter","Sniper","Ranger"];
const shRack=kinds=>[...kinds].sort((a,b)=>SHRACK.indexOf(a.type)-SHRACK.indexOf(b.type));
function mgShelf(d){
  if(!d.shelf) return null;
  const can=shOwn() ? typeof MGK.shelf==="function" : Boolean(SHK && typeof SHK.open==="function"), go=(text,label,ask,cls)=>can ? h("button",{class:cls||"lk",type:"button","aria-label":label,onclick:()=>mgShelfOpen(ask)},text) : null;
  const t=shelfTally(d.shelf);
  return h("div",{class:"box",id:"mgShelfBox"},h("h3",{text:"Shelf stock"}),
    h("p",{class:"big",text:!t.ready ? "Nothing is on the shelf." : mgPlural(t.ready,"unit")+" ready on the shelf."+(t.short.length ? "" : " Every kind is stocked.")}),
    t.short.length ? h("p",{class:"shshort",text:"IT needs to get ready: "+t.short.map(k=>k.short+" "+k.type).join(", ")+"."}) : null,
    h("div",{class:"shcols"},...shRack(t.kinds).map(k=>h("div",{class:"shcol","data-shelf":k.type},h("h4",null,k.type+" ",h("span",{class:k.short ? "low" : "full",text:k.units.length+" of "+shelfRoom(k.units.length)}),go("+ Add","Add a "+k.type,{add:k.type},"shadd")),
      h("div",{class:"shrowunits"},...(k.units.length ? [] : [h("p",{class:"shnone",text:"None ready"})]),...k.units.map(u=>h("div",{class:"shunit"},u.photo ? rsShot(u.photo,rsName(u),false,"shelf") : null,h("div",null,h("b",{text:rsName(u)}),h("small",{text:"Ready · tested by "+u.by+(u.at ? " "+mgWhen(u.at) : "")}),
        can && u.key ? h("div",{class:"shacts"},go("Transfer","Transfer "+rsName(u),{unit:u.key,act:"transfer"},"shgo"),go("Take off","Take "+rsName(u)+" off the shelf",{unit:u.key,act:"off"})) : null)))),
      k.waiting.length ? h("div",{class:"shwaits"},h("h5",{text:"Not ready yet"}),h("div",{class:"shrowunits"},...k.waiting.map(u=>h("div",{class:"shunit shwait"},h("div",null,h("b",{text:rsName(u)}),h("span",{class:"shneeds",text:"Needs "+u.needs}),h("small",{text:u.by+(u.at ? " · "+mgWhen(u.at) : "")}),
        can && u.key ? h("div",{class:"shacts"},go("Fixed. Test it","Fixed. Test "+rsName(u),{unit:u.key,act:"test"},"shgo"),go("Change","Change what "+rsName(u)+" needs",{unit:u.key,act:"needs"})) : null))))) : null,
      h("p",{class:"shhint",text:can ? "Open spots. Tap one to add." : "Open spots"}),
      h("div",{class:"shopen"},...Array.from({length:shelfRoom(k.units.length)-k.units.length},(_,i)=>{ const n=k.units.length+i+1; return go(String(n),"Open "+k.type+" spot "+n+", add a unit",{add:k.type},"shspot") || h("span",{class:"shspot",text:String(n)}); }))))),
    h("p",{class:"note",text:"Tested units IT can hand to a tech. Keep at least "+d.shelf.want+" of each kind. There is room for 20 or more."+(!can ? " IT adds, transfers and takes off in Tech Check." : shOwn() ? " You and IT can both add, transfer and take off." : " You can add, transfer and take off here or in Tech Check.")}),
    MG.shelfSay ? h("p",{role:"alert",class:"shshort",text:MG.shelfSay}) : null);
}
/* The Shelf tab (James, 29 Dec 2026: "i would like to make a shelf area on cos"): the shelf, how many of each kind, and what
   went to the techs today. The Owner's comes with his Manager read; an IT sign-in reads the shelf alone (shLoad). */
function shShow(){ const on=Boolean(shData()); $("tabShelf").hidden=!on; if(!on && S.view==="shelf") setView("board"); }
function shOpen(){ $("mgShelf").replaceChildren(); shDraw();
  if(shOwn()){ if(MG.state!=="loading" && Date.now()-MG.at>60000 && !MG.edit && !MG.busy) mgLoad(true); } else if(Date.now()-SH.at>60000) shLoad(true); }
function shSent(d){
  if(!d.exchanges) return h("p",{role:"status",text:"The handoff log could not be read."});
  const dayOf=iso=>iso ? new Intl.DateTimeFormat("en-CA",{timeZone:TZ}).format(new Date(iso)) : "";
  const went=x=>(x.events.find(e=>e.kind==="checkout")||x).at, rows=d.exchanges.filter(x=>["accepted","awaiting_service"].includes(x.state) && dayOf(went(x))===d.day);
  return rows.length ? h("div",{class:"shsent"},...rows.map(x=>h("div",{class:"shrow"},h("b",{text:x.items.join(", ")||"Equipment"}),h("span",{text:"to "+x.to+" · "+mgClock(went(x))}),
    h("span",{class:x.state==="accepted" ? "ok" : "low",text:x.state==="accepted" ? "Signed for" : "Not signed yet"})))) : h("p",{class:"note",text:"Nothing has gone to a tech today."});
}
/* Text a tech (James, 30 Dec 2026: "He needs to get texted when ever we need to do it and we need to be able to text the techs also").
   The sheet lives outside the board (src/techText.ts); the server lets only the Owner and IT send. */
const TT = hooks && typeof hooks.techText==="function" ? hooks.techText : null;
function ttShelfWords(d){ const short=shelfTally(d.shelf).kinds.filter(k=>k.short).map(k=>k.type+"s ("+k.units.length+" of "+(k.units.length+k.short)+")");
  return short.length ? "The shelf needs "+short.join(", ")+". Please test some onto the shelf today (Tech Check, Shelf stock, + Add). Pick any that are free in the shop." : ""; }
function ttBox(d){
  if(!TT) return null;
  const words=ttShelfWords(d);
  return h("div",{class:"box ttbox",id:"shText"},h("h3",{text:"Text a tech"}),
    h("p",{class:"note",text:words ? "The shelf is short. Send IT a text so they test units today." : "Send any tech a text from the office line."}),
    h("div",{class:"shacts"},
      words ? h("button",{class:"shgo",type:"button",onclick:()=>TT({toUsername:"Victor",text:words,title:"Text Victor about the shelf"})},"Text Victor about the shelf") : null,
      h("button",{class:words ? "lk" : "shgo",type:"button",onclick:()=>TT({})},"Text a tech")));
}
function shDraw(){
  const d=shData(), box=$("shelfBody"); if(!d) return;
  const own=shOwn(), at=own ? MG.at : SH.at, busy=own ? MG.state==="loading" : SH.state==="loading";
  const t=shelfTally(d.shelf), jump=k=>{ const at=box.querySelector('[data-shelf="'+k+'"]'); if(at) at.scrollIntoView({block:"start",behavior:matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth"}); };
  box.replaceChildren(
    h("div",{class:"shkinds",role:"group","aria-label":"How many of each are ready"},...shRack(t.kinds).map(k=>h("button",{type:"button",class:"shkind"+(k.short ? " low" : " full"),onclick:()=>jump(k.type)},h("b",{text:String(k.units.length)}),h("span",{text:k.type}),h("small",{text:(k.short ? "Need "+k.short+" more" : "Stocked")+(k.waiting.length ? " · "+k.waiting.length+" not ready" : "")})))),
    mgShelf(d),
    ttBox(d),
    h("div",{class:"box",id:"shSentBox"},h("h3",{text:"Sent to techs today"}),shSent(d)),
    h("p",{class:"note shread"},"Read at "+mgClock(new Date(at).toISOString())+". ",h("button",{class:"lk",type:"button",disabled:busy,onclick:()=>shReload()},busy ? "Reading…" : "Read again")));
}
function mgRestart(d){
  const r=d.restart; if(!r || !r.trucks.length) return null;
  const active=r.trucks.filter(t=>t.active), counted=active.filter(t=>t.countedAt);
  /* Where a unit is now, by any truck's list: another tech may have counted a unit that was on this truck. */
  const holder={}; for(const t of r.trucks) for(const u of t.now.units) holder[rsKey(u)]=t.name;
  /* A counted unit says whether COS knows the number; a unit saved before the restart is unknown when mHelp has no place for it.
     The "now" list carries neither, so it is never flagged. */
  const flag=(u,kind)=>kind==="now" ? "" : (kind==="count" ? u.known===false : u.mhelp==="") ? "Not in the COS equipment list" : u.mhelp==="FIELD" ? "mHelp says it is in the field" : "";
  const unitLine=kind=>u=>{ const f=flag(u,kind); return h("li",{class:f?"rsflag":""},h("b",{text:rsName(u)}),u.extra?" (extra)":"",f?h("small",{text:f}):null); };
  const col=(kind,title,units,lines,empty)=>h("div",{class:"rscol","data-rs":kind},h("h5",{text:title}),
    units.length ? h("ul",null,...units.map(unitLine(kind))) : h("p",{text:empty}),...lines.filter(Boolean).map(text=>h("p",{text})));
  const truck=t=>{
    const was=t.was, c=t.count, open=MG.open["rs:"+t.id]===true;
    const wasKeys=new Set((was?was.units:[]).map(rsKey)), cKeys=new Set((c?c.units:[]).map(rsKey));
    const diff=[];
    if(was){
      /* Before the count, and for a tech who has left, every unit the truck held is unaccounted for until someone counts it. */
      for(const u of was.units) if(!cKeys.has(rsKey(u))){ const at=holder[rsKey(u)];
        diff.push(rsName(u)+(c ? " was on the truck and was not counted" : " was on the truck")+(at && at!==t.name ? ". It is on "+at+"’s truck now." : c || !t.active ? ". It is not on any truck in the app." : ". Waiting for the count.")); }
    }
    if(c){
      for(const u of c.units) if(was && !wasKeys.has(rsKey(u))) diff.push(rsName(u)+" was counted and was not on the truck before.");
      if(was) for(const [key,label] of RS_STOCK) if((was.stock[key]||0)!==(c.stock[key]||0)) diff.push(label+" batteries: "+(was.stock[key]||0)+" before, "+(c.stock[key]||0)+" counted.");
      if(was && was.sims.length!==c.sims.length) diff.push("SIM cards: "+was.sims.length+" before, "+c.sims.length+" counted.");
    }
    const tone=t.countedAt ? "s-up" : t.active ? "s-issues" : "s-unknown";
    const head=t.countedAt ? "Counted "+mgWhen(t.countedAt)+(t.signature ? " · signed by "+t.signature.name : "") : t.active ? "Not counted yet" : "No longer with the company. This truck will not be counted.";
    const sub=t.countedAt && c ? mgPlural(c.units.length,"unit")+" · "+mgPlural(c.sims.length,"SIM card")+" · "+rsStock(c.stock) : t.active ? "The tech sees Count my truck first on their Tech Check home." : "";
    const photos=c ? c.units.filter(u=>u.photo) : [];
    const nowSame=c && t.now.units.length===c.units.length && t.now.units.every(u=>cKeys.has(rsKey(u)));
    return h("div",{class:"box rstruck","data-rs-truck":t.id},h("h4",{text:t.name}),
      h("div",{class:"prow "+tone},h("div",{class:"pmain"},h("span",{class:"name",text:head}),sub?h("span",{class:"sub",text:sub}):null),
        photos.length ? h("div",{class:"links"},h("button",{class:"lk",type:"button","aria-expanded":String(open),onclick:()=>{ MG.open["rs:"+t.id]=!open; mgDraw("restart"); }},open ? "Hide the photos" : "Show the "+mgPlural(photos.length,"photo"))) : null),
      open ? h("div",{class:"mgshots"},...photos.map(u=>rsShot(u.photo,rsName(u),false)),...(t.signature && t.signature.path ? [rsShot(t.signature.path,"Signature",true)] : [])) : null,
      h("div",{class:"rscols"},
        was ? col("was","Before the restart",was.units,[rsSims(was.sims),"Batteries: "+rsStock(was.stock),was.lastCheck ? "Last truck check "+fmtLongDay.format(new Date(was.lastCheck+"T12:00:00Z")) : "No truck check on record"],"No camera units") :
          col("was","Before the restart",[],["This truck was added after the restart."],"Nothing"),
        c ? col("count","Counted by "+t.name,c.units,[rsSims(c.sims),"Batteries: "+rsStock(c.stock),c.note ? "Note: "+c.note : "",t.signature ? (t.signature.typed ? "Signed by typing the name" : "Signed by hand") : ""],"No camera units on the truck") :
          t.active ? col("count","Counted by "+t.name,[],[],"Not counted yet") : null,
        c && !nowSame ? col("now","On the truck now",t.now.units,[rsSims(t.now.sims)],"No camera units") : null),
      diff.length ? h("ul",{class:"rsdiff"},...diff.map(text=>h("li",{text}))) : c ? h("p",{class:"note",text:"The count matches what the truck held before."}) : null);
  };
  return h("div",{class:"box",id:"mgRestartBox"},h("h3",{text:"Truck inventory"}),
    h("p",{class:"big",text: !active.length ? "No Service trucks are set up." : counted.length===active.length ? (active.length===1 ? "The truck is counted." : "All "+active.length+" trucks are counted.") : counted.length+" of "+mgPlural(active.length,"truck")+" counted since the fresh start."}),
    h("p",{class:"note",text:"Every Service truck was cleared in the app"+(r.openedAt ? " "+mgWhen(r.openedAt) : "")+". Each tech lists what is really on the truck, with a photo of every unit, and signs. Anything added after that needs a signed handoff."}),
    ...r.trucks.map(truck));
}
function mgStd(d){
  const title=h("h3",{text:"Truck standard"});
  const g=d.standard;
  if(!g) return h("div",{class:"box"},title,h("p",{class:"note",text:"The truck standard could not be read just now."}));
  const short=g.trucks.flatMap(t=>t.kinds.filter(k=>k.have<k.required).map(k=>t.name+": "+k.type+" "+k.have+" of "+k.required));
  const setter=s=>h("div",{class:"prow"},h("div",{class:"pmain"},h("span",{class:"name",text:s.type}),h("span",{class:"sub",text:"Every truck carries "+s.required})),
    h("div",{class:"links"},
      h("button",{class:"lk",type:"button","aria-label":"One less "+s.type,disabled:STDF.busy||s.required<=0,onclick:()=>stdSet(s.type,s.required-1)},"−"),
      h("span",{class:"big",style:"min-width:2ch;text-align:center",text:String(s.required)}),
      h("button",{class:"lk",type:"button","aria-label":"One more "+s.type,disabled:STDF.busy||s.required>=10,onclick:()=>stdSet(s.type,s.required+1)},"+")));
  const truck=t=>h("div",{class:"box",style:"margin:10px 0 0"},h("h4",{text:t.name}),
    ...t.kinds.map(k=>h("div",{class:"prow "+(k.have<k.required?"s-down":"s-up")},
      h("div",{class:"pmain"},h("span",{class:"name",text:k.type+": has "+k.have+" of "+k.required}),
        h("span",{class:"sub",text:[k.slot,...k.extras.map(x=>x.tag+" (extra)")].filter(Boolean).join(" · ")||"None"})),
      h("div",{class:"links"},...k.extras.map(x=>h("button",{class:"lk",type:"button",disabled:STDF.busy,onclick:()=>{ STDF.remove={id:x.id,label:k.type+" "+x.tag+" on "+t.name+"'s truck",reason:"",err:""}; mgDraw("std"); }},"Take "+x.tag+" off"))))),
    ...t.waiting.map(m=>h("p",{class:"note",text:"On its way: "+m.type+" "+m.tag+" from "+m.from+" to "+m.to+" (waiting for the signature)"})));
  const remove=STDF.remove ? h("div",{class:"mgedit",style:"display:flex;flex-direction:column;gap:8px;margin-top:10px"},
    h("label",{class:"mgfield"},"Why is "+STDF.remove.label+" coming off in the app?",h("input",{class:"tin",type:"text",maxlength:"300",value:STDF.remove.reason,oninput:e=>{ STDF.remove.reason=e.target.value; }})),
    STDF.remove.err ? h("p",{class:"note",role:"alert",text:STDF.remove.err}) : null,
    h("div",{class:"links"},h("button",{class:"fixbtn",type:"button",disabled:STDF.busy,onclick:()=>stdRemove()},"Take it off"),h("button",{class:"lk",type:"button",onclick:()=>{ STDF.remove=null; mgDraw("std"); }},"Cancel"))) : null;
  const moves=g.moves.filter(m=>m.state!=="waiting").slice(0,5);
  return h("div",{class:"box",id:"mgStdBox"},title,
    h("p",{class:"big",text: short.length ? mgPlural(short.length,"type")+" short on a truck." : "Every truck meets the standard."}),
    short.length ? h("p",{class:"note",text:short.join(" · ")}) : null,
    ...g.standard.map(setter),
    STDF.err ? h("p",{class:"note",role:"alert",text:STDF.err}) : null,
    ...g.trucks.map(truck), remove,
    moves.length ? h("div",{},h("h4",{text:"Last moves between techs"}),...moves.map(m=>h("p",{class:"note",text:m.type+" "+m.tag+": "+m.from+" → "+m.to+" · "+(m.state==="accepted"?"signed":m.state==="refused"?"not taken"+(m.note?" ("+m.note+")":""):"cancelled")+(m.at?" · "+mgWhen(m.at):"")}))) : null);
}
async function stdSet(type,required){
  if(STDF.busy) return; STDF.busy=true; STDF.err=""; mgDraw("std");
  try{ MG.data=await MGK.truckStandard(type,required); MG.at=Date.now(); toast("Every truck now carries "+required+" "+type+".", 6000); }
  catch(x){ STDF.err=(x && x.message) || "That could not be saved."; }
  STDF.busy=false; mgDraw("std");
}
async function stdRemove(){
  const r=STDF.remove; if(!r || STDF.busy) return;
  if(r.reason.trim().length<10){ r.err="Write why (at least 10 characters)."; mgDraw("std"); return; }
  STDF.busy=true; mgDraw("std");
  try{ MG.data=await MGK.truckExtraRemove(r.id,r.reason.trim()); MG.at=Date.now(); STDF.remove=null; toast("Taken off in the app.", 6000); }
  catch(x){ r.err=(x && x.message) || "That could not be saved."; }
  STDF.busy=false; mgDraw("std");
}
const SIMF = { open:false, text:"", carrier:"", note:"", busy:false, err:"", done:"", mark:null, show:"in_drawer", all:false, rule:false, ruleErr:"" };
/* The owner's switch for "SIMs must come from the drawer". Turning it on asks once more, because it can stop a handoff. */
function simRule(g){
  if(!MGK || typeof MGK.simRequire!=="function") return null;
  const on=g.requireListed;
  if(SIMF.rule && !on) return h("div",{class:"mgedit",id:"simRule",style:"display:flex;flex-direction:column;gap:8px;margin:10px 0"},
    h("p",{class:"note s-issues",role:"alert",text:"When this is on, IT cannot hand over a unit with a SIM that is not on the drawer list, or that the list shows somewhere else. The handoff is refused and says what to do next."
      +(g.notListed.length ? " "+mgPlural(g.notListed.length,"SIM")+" handed out lately "+(g.notListed.length===1?"was":"were")+" not on the list, so add every card on hand first." : "")}),
    SIMF.ruleErr ? h("p",{class:"note",role:"alert",text:SIMF.ruleErr}) : null,
    h("div",{class:"links"},h("button",{class:"fixbtn",type:"button",disabled:SIMF.busy,onclick:()=>simRequire(true)},"Yes, turn it on"),
      h("button",{class:"lk",type:"button",onclick:()=>{ SIMF.rule=false; SIMF.ruleErr=""; mgDraw("sim"); }},"Cancel")));
  return h("div",{class:"prow "+(on?"s-up":""),id:"simRule"},
    h("div",{class:"pmain"},h("span",{class:"name",text:"SIMs must come from the drawer: "+(on?"On":"Off")}),
      h("span",{class:"sub",text:(on ? "A handoff with a SIM that is not free in the drawer is refused." : "Any SIM can be handed over. A SIM not on the list is only recorded.")+(SIMF.ruleErr?" "+SIMF.ruleErr:"")})),
    h("div",{class:"links"},h("button",{class:"lk",type:"button",disabled:SIMF.busy,onclick:()=>{ if(on) simRequire(false); else { SIMF.rule=true; SIMF.ruleErr=""; mgDraw("sim"); } }},on?"Turn off":"Turn on")));
}
async function simRequire(on){
  if(SIMF.busy) return; SIMF.busy=true; SIMF.ruleErr=""; mgDraw("sim");
  try{ MG.data=await MGK.simRequire(on); MG.at=Date.now(); SIMF.rule=false; toast(on ? "On. Handoffs now only take SIMs from the drawer." : "Off. Any SIM can be handed over again.", 7000); }
  catch(x){ SIMF.ruleErr=(x && x.message) || "That could not be saved."; }
  SIMF.busy=false; mgDraw("sim");
}
/* Waiting on vendor: every email COS sent that nobody has marked done yet (owner). */
const VQ = { data:null, err:"", loading:false, busy:false, close:null, done:false };
const VKIND = { sim_cancel_vendera:"Cancel SIM (Vendera)", sim_cancel_simetry:"Cancel SIM (Simetry)", monitor_add:"Add account", monitor_remove:"Remove account", monitor_swap:"Swap unit" };
function vqLoad(){
  if(!hooks || !hooks.vendor || typeof hooks.vendor.open!=="function" || VQ.loading) return;
  VQ.loading=true;
  hooks.vendor.open().then(d=>{ VQ.data=d; VQ.err=""; },()=>{ VQ.err="The vendor list could not be read just now."; }).finally(()=>{ VQ.loading=false; mgDraw("ven"); });
}
function mgVendors(){
  if(!hooks || !hooks.vendor || typeof hooks.vendor.open!=="function") return null;
  const title=h("h3",{text:"Waiting on vendor"});
  if(!VQ.data) return h("div",{class:"box",id:"mgVenBox"},title,h("p",{class:"note",text:VQ.err||"Loading the emails sent to vendors…"}),
    VQ.err ? h("div",{class:"links"},h("button",{class:"lk",type:"button",onclick:()=>{ vqLoad(); mgDraw("ven"); }},"Try again")) : null);
  const open=VQ.data.open, waiting=open.filter(r=>r.state==="sent"), other=open.filter(r=>r.state!=="sent");
  const days=r=>r.at ? Math.floor((Date.now()-Date.parse(r.at))/864e5) : 0, late=waiting.filter(r=>days(r)>=3);
  const row=r=>{
    const sent=r.state==="sent", closing=VQ.close && VQ.close.id===r.id, c=VQ.close;
    const what=(VKIND[r.kind]||"Email")+" · "+r.unit;
    return h("div",{class:"prow "+(sent ? (days(r)>=3?"s-issues":"") : "s-down"),"data-vq":r.id},
      h("div",{class:"pmain"},h("span",{class:"name",text:what}),
        h("span",{class:"sub",text: sent ? "Sent to "+r.to+" by "+r.by+(r.at?" · "+mgWhen(r.at):"")+(days(r)>=3?" · no answer marked in "+days(r)+" days":"")
          : r.state==="review" ? "Gmail did not answer. Check your Sent folder to see if it went."+(r.at?" · "+mgWhen(r.at):"") : "Not sent"+(r.error?": "+r.error:".")+(r.at?" · "+mgWhen(r.at):"")})),
      closing ? h("div",{style:"grid-column:1 / -1;display:flex;flex-direction:column;gap:8px"},
        sent && r.kind==="monitor_add" ? h("label",{class:"mgfield"},"Eyeforce account number from their reply (optional)",h("input",{class:"tin",type:"text",maxlength:"12",placeholder:"EYE + digits","aria-label":"Eyeforce account number",value:c.eye,oninput:e=>{ c.eye=e.target.value; }}),
          h("span",{class:"note",text:"COS saves it on "+r.unit+", so Remove account and Swap unit fill it in later."})) : null,
        h("label",{class:"mgfield"},"Note (optional)",h("input",{class:"tin",type:"text",maxlength:"300","aria-label":"Note",value:c.note,oninput:e=>{ c.note=e.target.value; }})),
        c.err ? h("p",{class:"note",role:"alert",text:c.err}) : null,
        h("div",{class:"links"},h("button",{class:"fixbtn",type:"button",disabled:VQ.busy,onclick:()=>vqClose()},VQ.busy?"Saving…":sent?"Mark done":"Clear it"),
          h("button",{class:"lk",type:"button",onclick:()=>{ VQ.close=null; mgDraw("ven"); }},"Cancel")))
      : h("div",{class:"links"},h("button",{class:"lk",type:"button",disabled:VQ.busy,onclick:()=>{ VQ.close={id:r.id,eye:"",note:"",err:""}; mgDraw("ven"); }},sent?"Mark done":r.state==="review"?"Mark done":"Clear")));
  };
  return h("div",{class:"box",id:"mgVenBox"},title,
    h("p",{class:"big",text: waiting.length ? mgPlural(waiting.length,"email")+" waiting on a vendor." : "Nothing is waiting on a vendor."}),
    late.length ? h("p",{class:"note s-issues",text:mgPlural(late.length,"email")+" sent 3 or more days ago with no answer marked. Follow up with the vendor."}) : null,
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
const VIEWS = { board:["viewBoard","tabBoard"], investigations:["viewInvestigations","tabInvestigations"], map:["viewMap","tabMap"], sites:["viewSites","tabSites"], cams:["viewCams","tabCams"], down:["viewDown","tabDown"], foot:["viewFoot","tabFoot"], motion:["viewMotion","tabMotion"], sd:["viewSd","tabSd"], sched:["viewSched","tabSched"], wall:["viewWall","tabWall"], punch:["viewPunch","tabPunch"], activity:["viewActivity","tabActivity"], manager:["viewManager","tabManager"], shelf:["viewShelf","tabShelf"] };
/* Investigate (James, 19 Dec 2026: "revamp the whole area ... I need to be able to get what I need when I need it").
   Vision's Cases, the Footage pull and Motion were three tabs for one job. They are one tab now; the three screens
   stay exactly as they were and a small switch at the top of each moves between them. #tabInvestigations is the
   one tab (labelled Investigate); #tabFoot and #tabMotion still exist and still say whether their read answered
   (their `hidden`), but are not drawn. The Cases part shows for the bound Owner and for active IT (James, 31 Dec 2026); it shows once the server answers the case list. */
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
  if(vw==="activity") drawActivity(); if(vw==="cams") drawCams(); if(vw==="sites") drawSites(); if(vw==="down") drawDown(); if(vw==="sd") drawSd(); if(vw==="sched") drawSched(); if(vw==="wall") drawWall(); if(vw==="punch" && S.meta) drawPunch(); if(vw==="map" || W.side) drawMap(); if(vw==="manager") mgOpen(); if(vw==="shelf") shOpen(); }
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
$("tabSites").addEventListener("click",()=>setView("sites"));
$("siteQ").addEventListener("input",e=>{ S.siteQ=e.target.value; drawSites(); });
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
  get:wallGet,fallback:wallFallback,slot:wallSlot,reload:loadWall,drawWall,onEvidence:updatePictureEvidence,recorder:v=>WEP?.recorder(v.k)||null,onCapture:()=>{ if(!WALL.closed) render(); }});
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
void loadWepHealth(); setInterval(()=>{ if(!document.hidden) void loadWepHealth(); },5*60000);
// Read the saved wall only. Opening a unit card controls its separate, single-camera timer.
// Every 2 minutes (was 15: with the cameras' own 15-minute rotation a card could show a picture half an hour old
// while a newer one was already saved; James, 24 Dec 2026). This reads COS's saved list, never a camera.
const WALL_REREAD_MS=2*60000;
const wallTick=setInterval(()=>{ if(document.visibilityState==="visible") void loadWall(); }, WALL_REREAD_MS);
onDoc("visibilitychange",()=>{
  if(document.visibilityState==="visible" && WALL.at && Date.now()-WALL.at>=WALL_REREAD_MS) void loadWall();
});
cleanups.push(()=>clearInterval(wallTick));
const sdTick=setInterval(()=>{ void loadSd(); }, 15*60000);
cleanups.push(()=>clearInterval(sdTick));
const dnTick=setInterval(()=>{ void loadDown(); }, 2*60000);
const shTick=setInterval(()=>{ if(S.view==="shelf" && document.visibilityState==="visible" && !MG.edit && !MG.busy) shReload(); }, 2*60000);
cleanups.push(()=>clearInterval(dnTick)); cleanups.push(()=>clearInterval(shTick));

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
    WALL.cams=WALL.nvrs=WALL.avigs=WALL.avcoverage=WALL.recons=WALL.drops=WALL.memo=WALL.open=WALL.aopen=null;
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
    if(hasRecorder()) void loadNvrs(generation);
    await Promise.all(["drops","recons","avigs"].map(async name=>{
      if(typeof hooks.wall[name]!=="function") return;
      try{
        const result=await hooks.wall[name]();
        if(!active()) return;
        if(denied(result)){ revoke(); return; }
        if(!result?.ok) return;
        WALL[name]=result.data;
        if(name==="avigs")WALL.avcoverage=result.coverage||null;
        if(name==="drops") refreshCardTool("cardDrops",dropBox);
        // A new Avigilon picture can turn a unit with one missed check back to Up (avigPictureUp).
        else if(name==="avigs" && S.meta) render();
        else pictures.render();
      }catch(_){ /* retain the last successful authorized reading */ }
    }));
    if(active() && S.view==="wall") drawWall();
  }catch(_){ /* the tab keeps its last answer */ }
}
/* Cameras 2 to 4 behind each recorder (James, 24 Dec 2026: "i want the nvr units to show all 4 cameras like the other do
   on cos in the camera card when opend up"). Read only when this board has a recorder; the Wall itself is unchanged. */
const hasRecorder = key => (key ? [S.dev?.[key]] : Object.values(S.dev||{})).some(list=>list?.some(c=>resetKind(c)==="recorder"));
async function loadNvrs(generation){
  if(typeof hooks?.wall?.nvrs!=="function") return;
  try{
    const r=await hooks.wall.nvrs();
    if(WALL.closed || generation!==WALL.readId || !r?.ok) return;
    WALL.nvrs=r.data;
    if(S.meta) render(); else pictures.render();
  }catch(_){ /* the card keeps the recorder's own picture */ }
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
    if(SD.f==="red"){ const i=sdIssues(sdGroupCameras(sdNow(), SD.g), SD.rep, sdToday()); SD.f = i.card.length ? "card" : "all"; }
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
const sdToday = () => new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Chicago",year:"numeric",month:"2-digit",day:"2-digit"}).format(Date.now());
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
  /* 29 Dec 2026: the number is units with a card or recording problem, not every camera that did not pass */
  const n=sdIssues(sdNow(), SD.rep, sdToday()).card.length, incomplete=sdWarnings(SD.rep, Date.now(), SD.refreshFailed).length>0;
  t.textContent = n ? "SD cards "+n : incomplete ? "SD cards · Check" : "SD cards";
  t.classList.toggle("alert", n>0 || incomplete);
}
/* The COS wordmark for the report file, made once (a small JPEG on the header's own dark blue). */
function sdLogo(){
  if(SD.logoAsked) return; SD.logoAsked=true;
  try{
    const img=new Image();
    img.onload=()=>{ try{
      const c=document.createElement("canvas"); c.width=596; c.height=212; const g=c.getContext("2d");
      g.fillStyle="#121110"; g.fillRect(0,0,596,212); g.drawImage(img,0,0,596,212);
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
/* 30 Dec 2026: plain words on the SD tab's pills (the report file keeps SD_WORDS). */
const SD_PLAIN={red:"Not recording",novideo:"No picture",login:"Can't read",offline:"Offline",amber:"Missing hours",green:"Recording",grey:"In the shop"};
function drawSd(){
  const box=$("sdBody"); if(!box) return;
  const r=sdVisible();
  if(!r){ box.replaceChildren(sdDateControls(),h("p",{class:"note",text:sdVisibleFailed() ? "SD report unavailable. Check your sign-in or choose another day." : "Loading the SD card report…"})); return; }
  sdLogo();
  const c=r.counts, day=new Date(r.day+"T12:00:00Z").toLocaleDateString("en-US",{weekday:"long",month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
  const hours=sdDayHours(r.day), warnings=sdWarnings(r, Date.now(), sdVisibleFailed(), sdIsHistorical());
  const every=sdNow(r), mine=sdGroupCameras(every, SD.g);
  const want=squash(SD.q);
  const match=x=>!want || [x.unit,x.camera,x.customer].some(v=>v && squash(v).includes(want));
  /* 29 Dec 2026 (James: "It's showing issues all the time"; chose A): units, not cameras, and only card or recording
     problems are counted. Power / offline units are the Board's, COS-could-not-read is unknown, Tech scheduled waits. */
  const today=sdToday(), iss=sdIssues(mine, r, today);
  if(!["card","access","power","fixed","later","all"].includes(SD.f)) SD.f = iss.card.length ? "card" : "all";
  /* 30 Dec 2026 (James: "you trigger it to fix all that stuff ... if it can't ... Somebody needs to physically look at this
     unit"): COS works on each problem by itself from 6 AM; the card says what it did, and only what it could not fix needs a person. */
  const visits=[...iss.card,...iss.access].filter(u=>u.cos && u.cos.state==="physical").length;
  const KIND={card:["Card or recording problems",visits ? visits+" need someone on site. COS works on the rest by itself." : "COS works on each one by itself first.",iss.card,"sd-red"],
    access:["COS could not read","Unknown, not failed. COS tries again.",iss.access,"sd-login"],
    power:["Not a card problem","Lost power or offline. Follow it on the Board.",iss.power,"sd-offline"],
    fixed:["Fixed by COS","Recording again. COS checks them again tonight.",iss.fixed,"sd-green"],
    later:["Tech scheduled","Left out of the count until the date shown.",iss.later,"sd-amber"]};
  const findU=u=>!want || squash(u.unit).includes(want) || (u.customer && squash(u.customer).includes(want)) || u.rows.some(match);
  const issueList = SD.f==="all" ? null : KIND[SD.f][2].filter(findU);
  const allIssues = [...iss.card,...iss.access,...iss.power,...iss.fixed,...iss.later].filter(findU);
  const issueNames = new Set([...iss.card,...iss.access,...iss.power,...iss.fixed,...iss.later].map(u=>u.unit));
  const shown=mine.filter(match);
  const list=sdUnits(shown).filter(u=>!issueNames.has(u.unit));
  const gb = sdGbText;
  const fact = (icon, tone, text) => { const i=boldIcon(icon); i.style.setProperty("--tone",tone); return h("span",null,i,text); };
  const camRow=(u,x,told)=>{
    /* one unit, one instruction: the same "what to do" is not repeated under each of its cameras */
    const todo = x.todo && !told.has(x.todo) ? x.todo : null; if(x.todo) told.add(x.todo);
    const why=x.reason;
    const pct=x.recordedS==null ? 0 : Math.min(100,Math.floor(x.recordedS*100/(hours*3600)));
    const facts=[];
    /* a recorder (.19) reports its hard drive, which runs full and overwrites, so its free space is left out */
    if(x.totalMb) facts.push(fact("sd","#f2d680",gb(x.totalMb)+(x.recorder ? " recorder drive" : " card"+(x.freeMb!=null ? " · "+gb(x.freeMb)+" free" : ""))));
    if(x.motion) facts.push(fact("eye","#ffc23d",x.motion+" motion event"+(x.motion===1?"":"s")));
    /* days of video really kept (12 Dec 2026, James: accurate footage answers for customers) */
    if(x.daysHeld!=null) facts.push(fact("hist",x.daysHeld<7 ? "#ffc23d" : "#b7b0a0","Estimated retention "+x.daysHeld+" day"+(x.daysHeld===1?"":"s")+" of video"));
    else if(x.weekOld===false) facts.push(fact("hist","#b7b0a0","No recording found in the week-old sample"));
    if(x.at && Number.isFinite(Date.parse(x.at))) facts.push(fact("hist","#b7b0a0","Checked "+when(Math.round(Date.parse(x.at)/1000))));
    /* Live picture status is independent of playback. */
    if(x.videoOk===true && x.videoAt) facts.push(fact("wall","#3fd27f","Live picture "+when(Math.round(Date.parse(x.videoAt)/1000))));
    return h("div",{class:"sdcam"},
      h("div",{class:"sdring sd-"+x.verdict,style:"--p:"+pct,title:x.recordedS==null ? "Recording duration unknown" : sdHours(x.recordedS)+" of "+hours+" h listed"},h("b",null,x.recordedS==null ? "—" : sdHours(x.recordedS),h("small",{text:x.recordedS==null ? "UNKNOWN" : "OF "+hours+" H"}))),
      h("div",{class:"sdtxt"},h("div",{class:"sdline"},h("b",{text:x.recorder ? "Recorder" : shortCam(u.unit,x.camera),title:x.camera}),h("span",{class:"sdpill sd-"+x.verdict,text:SD_PLAIN[x.verdict]||SD_WORDS[x.verdict]})),why ? h("span",{text:why}) : null,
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
      h("summary",null,h("span",{class:"cdtitle"},(()=>{ const i=boldIcon("sd"); i.style.setProperty("--tone","#f2d680"); return i; })(),"Card sizes"),h("span",{class:"cdchips"},...sum)),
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
  const head=sdIssueHeadline(iss);
  const answer = h("h2",null, head.count ? h("em",{text:head.count}) : null, head.rest, head.ok && !warnings.length ? h("span",{class:"sdokdot","aria-hidden":"true"}) : null);
  const listTop=()=>{ const t=$("sdBody") && $("sdBody").querySelector(".sdlisthead"); if(t && t.scrollIntoView) t.scrollIntoView({block:"start",behavior:"smooth"}); };
  const pick=key=>{ SD.f = SD.f===key ? "all" : key; drawSd(); listTop(); };
  const job=key=>{ const [label,sub,units,tone]=KIND[key];
    return h("button",{class:"sdstat sdjob "+tone+(key==="card" ? (units.length ? "" : " sdzero") : " sdsoft"),type:"button","data-k":key,"aria-pressed":String(SD.f===key),onclick:()=>pick(key)},
      h("b",{text:String(units.length)}),h("span",{text:label}),h("small",{text:key==="card" && iss.known && iss.fresh ? iss.fresh+" new last night. "+sub : sub}),h("i",{class:"sdgo",text:SD.f===key ? "Showing" : "Show"})); };
  const showing = SD.f==="all" ? "Every unit" : KIND[SD.f][0];
  const groupBtn=g=>{
    const t = g.key===SD.g ? iss : sdIssues(sdGroupCameras(every, g.key), r, today), n=t.card.length;
    const line = n ? n+" card problem"+(n===1?"":"s") : "No card problems";
    return h("button",{class:"sdgroup"+(n || warnings.length ?" need":""),type:"button","data-g":g.key,"aria-pressed":String(SD.g===g.key),onclick:()=>{
      if(SD.g!==g.key){ SD.g=g.key; SD.f="red"; SD.q=""; try{ localStorage.setItem(SD_GROUP_KEY,g.key); }catch(_){} }
      SD.f = sdIssues(sdGroupCameras(every, g.key), r, today).card.length ? "card" : "all";
      drawSd(); }},h("b",{text:g.label}),h("span",{text:line}));
  };
  const getBtn=h("button",{class:"sdpdf",type:"button",id:"sdGet"},boldIcon("sd"),(sdOnPhone() ? "Get " : "Save ")+(SD.g==="helios" ? "the Helios report" : SD.g==="rest" ? "the report without Helios" : "the full report"));
  getBtn.addEventListener("click",()=>{ void sdReportFile(SD.g); });
  /* the file just made: save it again (to this computer or phone) or open it to read or print */
  const made = SD.made && SD.made.g===SD.g ? SD.made : null;
  const madeRow = made ? h("div",{class:"sdmade",id:"sdMade"},h("span",null,made.shared ? "Shared " : "Saved to Downloads: ",h("b",{text:made.name})),
    h("a",{class:"sdmadebtn",href:made.url,download:made.name,id:"sdSaveAgain"},"Save again"),
    h("a",{class:"sdmadebtn",href:made.url,target:"_blank",rel:"noopener",id:"sdOpen"},"Open")) : null;
  /* "Tech scheduled" (29 Dec 2026): Owner or IT puts a unit aside until a date; it comes back by itself if not fixed. */
  const addDays=(day,n)=>new Date(Date.parse(day+"T12:00:00Z")+n*86400000).toISOString().slice(0,10);
  const niceDay=day=>new Date(day+"T12:00:00Z").toLocaleDateString("en-US",{weekday:"short",month:"short",day:"numeric",timeZone:"UTC"});
  const saveSchedule=async(unit,until,note)=>{
    if(!hooks.sdSchedule){ toast("Tech scheduled is not available here."); return; }
    SD.schedBusy=unit; drawSd();
    const res=await hooks.sdSchedule(unit,until,note);
    SD.schedBusy=null;
    if(res && res.ok){ SD.sched=null; SD.schedErr=null; toast(until ? unit+" is Tech scheduled until "+niceDay(until)+"." : unit+" is back in the count."); await loadSd(); return; }
    SD.schedErr={unit,text:res && res.error ? res.error : "It could not be saved. Try again."}; drawSd();
  };
  const schedBox=u=>{
    if(sdIsHistorical() || !iss.known) return null;
    if(u.scheduled) return h("div",{class:"sdsched on"},h("span",null,h("b",{text:"Tech scheduled until "+niceDay(u.scheduled.until)}),u.scheduled.note ? " · "+u.scheduled.note : "",u.scheduled.by ? " · set by "+u.scheduled.by : ""),
      h("button",{class:"sdall",type:"button",disabled:SD.schedBusy===u.unit,onclick:()=>{ void saveSchedule(u.unit,null,""); }},"Put it back in the count"));
    if(SD.sched!==u.unit) return h("div",{class:"sdsched"},h("button",{class:"sdall",type:"button","data-sched":u.unit,onclick:()=>{ SD.sched=u.unit; SD.schedErr=null; drawSd(); }},"Tech scheduled"));
    const date=h("input",{type:"date",value:addDays(today,2),min:today,max:addDays(today,60),"aria-label":"Tech scheduled until"});
    const note=h("input",{type:"text",maxlength:"300",placeholder:"Who and when (optional)","aria-label":"Note"});
    const err=SD.schedErr && SD.schedErr.unit===u.unit ? h("p",{class:"sdwarning",role:"alert",text:SD.schedErr.text}) : null;
    return h("div",{class:"sdsched open"},h("p",{class:"sdsub",text:"Leave it out of the count until this date. It comes back by itself if the next nights still show it."}),
      h("div",{class:"sdschedrow"},h("label",null,"Until ",date),note),
      err,
      h("div",{class:"sdschedrow"},h("button",{class:"sdpdf",type:"button",disabled:SD.schedBusy===u.unit,onclick:()=>{ void saveSchedule(u.unit,date.value,note.value); }},SD.schedBusy===u.unit ? "Saving…" : "Save"),
        h("button",{class:"sdall",type:"button",onclick:()=>{ SD.sched=null; SD.schedErr=null; drawSd(); }},"Cancel")));
  };
  const kindNote=u=>{
    if(u.kind==="power") return h("p",{class:"sdtodo sdkind"},h("b",{text:"Not a card problem: "}),"the unit lost power or is offline, so nothing could record. Follow it on the Board.");
    return null;
  };
  /* One plain sentence for the unit; the camera-by-camera detail is folded under it. */
  const plainOf=u=>{
    const x=u.rows[0]; if(!x) return "";
    const n=u.rows.length, many=n>1 ? " ("+n+" cameras)" : "";
    if(x.verdict==="red") return (x.recorder ? "The recorder saved no video yesterday." : (n>1 ? n+" cameras" : "The camera")+" saved no video yesterday"+(x.totalMb ? ", with the card in." : "."));
    if(x.verdict==="novideo") return "It lists recordings, but no picture comes out"+many+".";
    if(x.verdict==="login" || (u.kind==="access")) return "COS could not read it last night"+many+".";
    if(x.verdict==="offline") return "Offline: no power or no connection.";
    if(x.recordedS!=null) return (x.recorder ? "The recorder" : n>1 ? n+" cameras" : "The camera")+" recorded only "+sdHours(x.recordedS)+" of "+hours+" hours yesterday.";
    return x.reason;
  };
  const cosBox=u=>{
    if(u.kind!=="card" && u.kind!=="access") return null;
    const c=u.cos;
    if(c && c.state==="physical") return h("div",{class:"sdcos physical",role:"status"},h("b",{text:"Somebody needs to physically look at this unit."}),c.text ? h("span",{text:c.text}) : null);
    if(c && c.state==="working") return h("div",{class:"sdcos working",role:"status"},h("b",{text:"COS is working on it."}),h("span",{text:c.text}));
    if(sdIsHistorical() || !iss.known) return null;
    return h("div",{class:"sdcos wait"},h("b",{text:"COS will work on it this morning."}),h("span",{text:"At 5:00 AM it checks again, and restarts it at 7:00 if it is still not recording."}));
  };
  const details=(u,rows)=>{ const told=new Set();
    return h("details",{class:"sdmorecams",open:SD.open.has("d:"+u.unit),ontoggle:ev=>{ ev.currentTarget.open ? SD.open.add("d:"+u.unit) : SD.open.delete("d:"+u.unit); }},
      h("summary",null,"Details"+(rows.length>1 ? " · "+rows.length+" cameras" : "")),...rows.map(x=>camRow({unit:u.unit},x,told))); };
  const head2=(u,nightsOn=true)=>h("div",{class:"sdhead"},h("div",{class:"sdname"},h("b",{text:u.unit}),h("small",{text:u.customer||""})),
    h("div",{class:"sdhright"},nightsOn && iss.known && u.nights!=null ? h("span",{class:"sdnights"+(u.nights===1 ? " new" : ""),text:sdNightsText(u.nights)}) : null,
      h("button",{class:"sdopen",type:"button",onclick:ev=>{ ev.preventDefault(); openByName(u.unit,true); }},"Open unit")));
  /* Copy for mHelp: the unit, its site and address from the board's own record, the problem and what COS tried. */
  const placeOf=unit=>{ const want=squash(unit); if(!want || !S.vmap) return {};
    const hits=Object.values(S.vmap).filter(v=>[v.k, v.name, v.mh && v.mh.rec && v.mh.rec.label, v.rec && v.rec.label].some(x=>x && squash(x)===want));
    if(hits.length!==1) return {};
    const v=hits[0], rec=recOf(v);
    return {site:(v.site || (rec && rec.site) || null), address:((v.u && v.u.ta) || (rec && rec.addr) || (v.u && v.u.ad) || null)}; };
  const visitCopy=u=>h("button",{class:"sdpdf sdcopy",type:"button",onclick:()=>{ const text=sdVisitText(u,placeOf(u.unit),plainOf(u));
    try{ navigator.clipboard.writeText(text).then(()=>toast("Copied. Paste it into the mHelp ticket.",5000),()=>toast("Couldn't copy in this view.")); }catch(_){ toast("Couldn't copy in this view."); } }},"Copy for mHelp");
  /* Two weeks of video (James, 30 Dec 2026: "I definitely need at least 2 weeks of footage ... send a tech to fix it.
     Unless you can do it"). Each field device's days against 14: what COS did, what is still growing, who goes out. */
  const keepDate=iso=>{ const t=Date.parse(iso||""); return isFinite(t) ? new Date(t).toLocaleDateString("en-US",{month:"short",day:"numeric",timeZone:"America/Chicago"}) : ""; };
  const keepBox=()=>{
    if(sdIsHistorical()) return null;
    const now=Date.now(), kr=keepReport(mine, now); if(!kr.measured) return null;
    const k=kr.counts;
    if(SD.keep===undefined) SD.keep = k.card ? "card" : k.lower ? "lower" : null;
    const tile=kind=>h("button",{class:"sdkeeptile k-"+kind,type:"button","aria-pressed":String(SD.keep===kind),disabled:kind==="ok"||!k[kind] ? true : null,
      onclick:()=>{ SD.keep = SD.keep===kind ? null : kind; drawSd(); }},h("b",{text:String(k[kind])}),h("span",{text:KEEP_WORDS[kind]}));
    const units=SD.keep && SD.keep!=="ok" ? kr.units.filter(u=>u.kind===SD.keep) : [];
    const next=u=>{
      if(u.kind==="card") return "Send a tech with a 512 GB card for each camera listed. Save any footage the customer needs first.";
      if(u.kind==="lower") return "COS can lower this one's data from the office (Smart Encoding, 15 fps, a lower cap).";
      if(u.kind==="climbing"){ const at=u.rows.map(x=>Date.parse(x.loweredAt||"")).filter(isFinite); const last=at.length ? Math.max(...at) : NaN;
        return isFinite(last) ? "COS lowered its data on "+keepDate(new Date(last).toISOString())+". It should show 14 days by about "+keepDate(new Date(last+14*864e5).toISOString())+"." : "COS lowered its data. The days climb as old footage rolls off."; }
      if(u.kind==="filling") return "The card is not full yet, so the days grow by themselves.";
      return "";
    };
    const unitCard=u=>h("div",{class:"sdkeepunit k-"+u.kind},
      h("div",{class:"sdkhead"},h("div",null,h("b",{text:u.unit}),h("small",{text:u.customer||""})),
        h("button",{class:"sdopen",type:"button",onclick:ev=>{ ev.preventDefault(); openByName(u.unit,true); }},"Open unit")),
      h("ul",null,...u.rows.map(x=>h("li",{text:keepLine(u.unit,x)}))),
      h("p",{class:"sdknext",text:next(u)}),
      u.kind==="card" ? h("button",{class:"sdpdf sdcopy",type:"button",onclick:()=>{ const text=keepVisitText(u,placeOf(u.unit));
        try{ navigator.clipboard.writeText(text).then(()=>toast("Copied. Paste it into the mHelp ticket.",5000),()=>toast("Couldn't copy in this view.")); }catch(_){ toast("Couldn't copy in this view."); } }},"Copy for mHelp") : null);
    return h("section",{class:"sdkeep","aria-label":"Two weeks of video"},
      h("h3",null,"Two weeks of video"),
      h("p",{class:"sdkeepsub"},h("b",{text:k.ok+" of "+kr.measured}),
        " measured field devices keep 14 days or more."+(kr.readyBy ? " The ones COS lowered should show 14 days by about "+keepDate(kr.readyBy+"T18:00:00Z")+"." : "")),
      h("div",{class:"sdkeeptiles",role:"group","aria-label":"Days of video"},...KEEP_ORDER.map(tile)),
      units.length ? h("div",{class:"sdkeeplist"},...units.map(unitCard)) : null);
  };
  const issueCard=u=>{
    const c=u.cos, physical=c && c.state==="physical";
    const tone = u.kind==="card" ? (physical ? "red" : "amber") : u.kind==="access" ? "login" : "grey";
    return h("div",{class:"sdunit sdissue sd-"+tone+(physical ? " sdvisit" : "")},
      head2(u),
      h("p",{class:"sdplain",text:plainOf(u)}),
      cosBox(u), kindNote(u),
      physical ? visitCopy(u) : null,
      u.kind==="card" && (!c || physical) ? schedBox(u) : null,
      details(u, u.kind==="power" ? u.rows.slice(0,1) : u.rows));
  };
  const fixedCard=u=>h("div",{class:"sdunit sdissue sd-green"},head2(u,false),
    h("div",{class:"sdcos fixed",role:"status"},h("b",{text:"Fixed by COS."}),h("span",{text:u.cos ? u.cos.text : "Recording again."})),
    details(u,u.rows));
  const laterCard=u=>h("div",{class:"sdunit sdissue sd-amber"},head2(u),
    h("p",{class:"sdplain",text:plainOf(u)}), schedBox(u), details(u,u.rows));
  const cardFor=u=>(u.kind==="fixed" ? fixedCard : u.scheduled && u.kind==="card" ? laterCard : issueCard)(u);
  const sections=["card","access","power","fixed","later"].filter(key=>key==="card" || KIND[key][2].length);
  box.replaceChildren(
    h("div",{class:"sdtop sdhero"},h("div",{class:"sdeyebrow"},boldIcon("sd"),"SD cards · "+day),
      sdDateControls(),
      sdIsHistorical() ? h("p",{class:"sdmeta",text:"Historical recording results matched to the current COS roster. Live picture status is not included."}) : null,
      warnings.length ? h("p",{class:"sdwarning",role:"status",text:warnings.join(" ")}) : null,
      h("div",{class:"sdgroups",role:"group","aria-label":"Which units to report on"},...SD_GROUPS.map(groupBtn)),
      answer,
      head.sub ? h("p",{class:"sdsub sdheadsub",text:head.sub}) : null,
      h("div",{class:"sdacts",role:"group","aria-label":"What to show"},...sections.map(job)),
      h("div",{class:"sdquiets"},h("button",{class:"sdstat sdquiet sd-green",type:"button","aria-pressed":String(SD.f==="all"),onclick:()=>pick("all")},h("b",{text:String(iss.passed)}),h("span",{text:"units passed · show every unit"}))),
      h("div",{class:"sdreport"},getBtn,h("small",{text:(sdOnPhone() ? "A PDF made on this phone to save or send." : "A PDF saved to this computer's Downloads folder, ready to attach to an email.")})),
      madeRow,
      h("p",{class:"sdmeta",text:["COS reads storage and recording lists. A live picture does not verify recorded playback.", Number.isFinite(Date.parse(r.checkedAt)) ? "Last read "+when(Math.round(Date.parse(r.checkedAt)/1000))+"." : "",
        SD.g==="all" && c.underWeek ? c.underWeek+" with estimated retention under a week." : "",
        r.mailed ? "A report for this day was emailed." : ""].filter(Boolean).join(" ")})),
    keepBox(),
    h("div",{class:"sdlisthead"},h("h3",null,"Showing: ",h("b",{text:showing})," · "+(issueList ? issueList.length : list.length+allIssues.length)+" "+(SD.g==="helios"?"Helios ":"")+"unit"+((issueList ? issueList.length : list.length+allIssues.length)===1?"":"s")),
      SD.f!=="all" ? h("button",{class:"sdall",type:"button",onclick:()=>{ SD.f="all"; drawSd(); }},"Show every unit") : null),
    /* James, 17 Dec 2026: "what does 15 of 24 hrs mean?" One line says what the ring is. */
    h("details",{class:"sdkey"},h("summary",{"aria-label":"What the ring shows"},"ⓘ What the ring shows"),h("p",{text:"Listed recording time (hours:minutes) out of "+hours+" hours Central. A recorder shows its shortest channel. Passing allows less than 10 minutes missing in total."})),
    h("div",{class:"controls sdbar-ctl"},h("input",{class:"search",type:"search",placeholder:"Find a unit, camera or customer",value:SD.q,"aria-label":"Find a unit, camera or customer",oninput:ev=>{ SD.q=ev.target.value; drawSd(); const i=$("sdBody").querySelector("input.search"); if(i){ i.focus(); i.setSelectionRange(i.value.length,i.value.length); } }})),
    issueList ? (issueList.length ? h("div",{class:"sdlist"},issueList.map(SD.f==="later" ? laterCard : SD.f==="fixed" ? fixedCard : issueCard))
        : h("div",{class:"empty",text:SD.f==="card" ? "No card or recording problems for these units." : "Nothing here."}))
      : (allIssues.length || list.length) ? h("div",{class:"sdlist"},...allIssues.map(cardFor),...list.map(card)) : h("div",{class:"empty",text:"No matching results. Check the filters or choose Show every unit."}),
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
const DN = { view:null, at:0, more:false, desk:null, disposed:false, actions:null, actKey:"" };
cleanups.push(()=>{ DN.disposed=true; DN.desk?.dispose(); });
async function loadDown(){
  if(!hooks || typeof hooks.loadDown!=="function") return;
  try{
    const r = await hooks.loadDown();
    if(DN.disposed) return;
    if(!r || r.ok!==true){ if(r && (r.status===401 || r.status===403)) $("tabDown").hidden = true;
      if($("tabDown").hidden){ DN.desk?.dispose(); DN.desk=null; DN.view=null; } if(S.view==="down") drawDown(); return; }
    DN.view = downView(r.data, Date.now()); DN.at = Date.now();
    /* What COS has already done for each unit (28 Dec 2026): redraw the board's cards only when it changed. */
    DN.actions = parseActions(r.data && r.data.actions);
    const actKey = DN.actions ? JSON.stringify([DN.actions, DN.view.restarts]) : "";
    if(actKey !== DN.actKey){ DN.actKey = actKey; if(S.meta && S.vmap && S.view!=="down") render(); if(S.openId) drawPanel(); }
    const t=$("tabDown"); t.hidden=false;
    updateDownBadge(S.meta && S.vmap ? allViews() : null);
    if(hooks.alertMail && DN.view.mode.tone==="dry"){
      if(!DN.desk) DN.desk=mountAlerts(root,hooks.alertMail,n=>openByName(n,true));
      else DN.desk.badge();
    }else if(DN.desk){ DN.desk.dispose(); DN.desk=null; }
    if(S.view==="down") drawDown();
  }catch(_){ /* the tab keeps its last answer */ }
}
const dnWhen = ms => ms ? when(ms/1000) : "";
/* The tab reads top to bottom as a decision: one sentence, the cards that need you, then everything else folded away. */
// mHelp Product ID is the identity authority. Include mHelp-only Shop rows so the old watch
// can be labelled correctly, but never bind a field camera by a similar name or a held identity.
function fleetAlertRows(vs){
  if(!S.mh || !Array.isArray(vs)) return null;
  return vs.map(u=>{
    const rec=u.mhOnly ? u.rec : u.mh?.rec;
    const pid=productId(rec?.id);
    const verified=!!pid && !S.rec?.duplicateIds.has(pid) && (u.mhOnly ? u.place==="shop" : u.u?.pid===pid && S.rec?.claims.get(pid)===1);
    return {id:u.id,name:u.name,site:u.site,place:u.place,status:u.status,productId:pid,identityVerified:verified,
      countable:countable(u),avigilon:u.u?.s==="a",recentStill:!!u.picUp,videoEvidence:verified&&u.u?.s==="a"?avigilonEvidence(pid,WALL.avcoverage):null,routerConflict:u.u?.s==="a"&&routerRead(u.u).off,checkedAt:(u.status==="down" && u.u?.lr ? u.u.lr : u.u?.t || 0)*1000,lastSeen:(u.u?.lo||0)*1000};
  });
}
function updateDownBadge(vs){
  const v=DN.view,t=$("tabDown"); if(!v||!t||t.hidden) return;
  const current=currentBoardAlerts(v,fleetAlertRows(vs));
  const n=current ? current.down : (v.stale ? null : v.counts.down+v.repeat.filter(r=>!v.down.some(d=>d.key===r.key)).length);
  t.textContent=n ? "Alerts "+n : "Alerts";
  t.classList.toggle("alert",Boolean(n));
}
function drawDown(vs = null){
  const box=$("dnBody"); if(!box) return;
  const opened=new Set([...box.querySelectorAll("details[open] summary span")].map(x=>x.textContent));
  const v=DN.view;
  if(!v){ box.replaceChildren(h("p",{class:"note",text:"The alerts could not be read yet. They load again every 2 minutes."})); return; }
  /* The cards are lined up with the Board's own reading before they are shown: see alignWithBoard. */
  const bvs = vs || (S.meta && S.vmap ? allViews() : null), bidx = {};
  if(bvs) for(const u of Object.values(S.vmap)) for(const n of [u.k, u.name]) if(n){ const k=squash(n); (bidx[k]=bidx[k]||new Set()).add(u); }
  const one = n => { const hit=bidx[squash(n)]; return hit && hit.size===1 ? [...hit][0] : null; };
  const current=currentBoardAlerts(v,fleetAlertRows(bvs)), c=v.counts;
  const cards=current ? current.cards : v.stale ? [] : alignWithBoard(decisions(v,Date.now()),null);
  const downNow=current ? current.down : v.stale ? 0 : c.down, paused=staleWords(v), out=[];
  if(bvs) for(const d of cards){ if(d.group || d.shop) continue; const u=d.unitId ? S.vmap[d.unitId] : one(d.unit), pl=u ? planFor(u) : null; if(pl) d.plan=planLine(pl); }
  const htext=current ? (current.down ? current.down+" field unit"+(current.down===1?" is":"s are")+" down" : current.issues || current.unknown || current.videoChecks.length ? "No confirmed field outage · checks needed" : "No field units down") : v.stale ? "Current Fleet status unavailable" : "Current Fleet not verified · watch only";
  out.push(h("div",{class:"dnhead"},
    h("div",{class:"dnmode dn-"+v.mode.tone},h("i"),v.mode.title==="Dry run" ? "Dry run · emails go to valarm@" : "Emails "+v.mode.title.toLowerCase()),
    h("h2",{class:"dnh",text:htext}),
    current ? h("p",{class:"note",text:"Current health matches Fleet. Email watch history is separate."}) : h("p",{class:"note",text:"Current Fleet health is not verified; watch records are not a current outage count."}),
    paused ? h("p",{class:"note",id:"dnPaused",text:paused}) : null,
    h("div",{class:"dnstats"},
      ...(current || !v.stale ? [dnStat(downNow,current ? "down now" : "watch down","down")] : []),
      ...(current ? [dnStat(current.issues,"camera issues","warn"),dnStat(current.unknown,"unknown","unk"),...(current.videoChecks.length?[dnStat(current.videoChecks.length,"Avigilon video checks","warn")]:[])] : []),
      ...(!v.stale ? [dnStat(c.repeat,"watch repeat","warn"),dnStat(c.checking,"watch checking","unk"),dnStat(c.downToday,"watch down today","unk"),dnStat(c.backToday,"watch back today","up")] : [])) ));
  if(cards.length) out.push(h("div",{class:"dncards"},...cards.map(dnCard)));
  else if(current) out.push(h("div",{class:"dnclear"},h("b",{text:current.videoChecks.length?"No confirmed outage · video checks remain":"All clear"}),h("span",{text:"No field unit is currently down, with camera issues or unknown in Fleet."})));
  if(current && current.videoChecks.length) out.push(dnFold("Avigilon video verification",current.videoChecks.length,
    "Reachable is not verified video. These are IT checks, not additional outages. Check live views and playback in Avigilon.",
    current.videoChecks.map(r=>h("div",{class:"dnrow2"},h("b",{text:r.name}),h("span",{text:r.routerConflict?"Router reported offline · priority check"+(r.videoEvidence?" · "+r.videoEvidence.detail:""):r.videoEvidence?.detail||(r.recentStill?"Recent direct still · individual video unverified":"Network reachable · individual video unverified")}),h("button",{type:"button",class:"lk",onclick:()=>openUnit(r.id)},"Open unit")))));
  if(current && current.history.length) {
    out.push(dnFold("Prior watch records (not current outages)",current.history.length,
      "These are the email watch's saved checks, not active outages. Only Fleet health is current.",
      current.history.map(r=>h("div",{class:"dnrow2"},h("b",{text:r.unit+" · "+r.status}),h("span",{text:(r.checked?"Last watch check "+dnWhen(r.checked)+". ":"")+(r.old||"")+(r.customer?" · "+r.customer:"")}),r.unitId?h("button",{type:"button",class:"lk",onclick:()=>openUnit(r.unitId)},"Open unit"):null))));
  }
  if(current && v.repeat.length) out.push(dnFold("Repeat drops · email watch history",v.repeat.length,
    "Watch events are not proof of a current outage. Review the actual Fleet card before acting.",
    v.repeat.map(r=>dnLine2(r.unit,r.times+" recorded drops"+(r.last?" · Last "+dnWhen(r.last):""),r.unit))));
  if(current && v.standing.length) out.push(dnFold("Watch baseline · already down",v.standing.length,
    "These are old watch baseline entries, not additional units down now.",
    v.standing.map(r=>dnLine2(r.unit,r.check||"No current watch evidence",r.unit))));
  out.push(dnFold(v.stale ? "Prior pending watch checks" : "Checking again", v.checking.length, v.stale ? "Saved pending checks; watch is not currently checking." : "Missed one check. The email watch checks again before emailing.",
    v.checking.map(u=>dnLine2(u.unit, "First miss "+dnWhen(u.since)+(u.check?" · "+u.check:""), u.unit))));
  const em = DN.more ? v.emails : v.emails.slice(0,25);
  out.push(dnFold("Emails, last 48 hours", v.emails.length, "Actual delivery is listed by each saved record. A dry run is not a customer email.",
    [...em.map(e=>dnLine2(e.unit, dnWhen(e.at)+" · "+e.kind+" · "+(e.dry?"DRY RUN · ":"")+(e.state||"")+" · "+(e.deliveredTo.length?"Delivered to "+e.deliveredTo.join(", "):"Delivery destination not recorded"), e.unit)),
     v.emails.length>25 ? h("button",{class:"lk",type:"button",onclick:()=>{ DN.more=!DN.more; drawDown(); }},DN.more ? "Show fewer" : "Show all "+v.emails.length) : null]));
  const back=v.recent.filter(r=>!r.open).slice(0,40);
  out.push(dnFold("Down and back, last 48 hours", back.length, "",
    back.map(r=>{ const rs=restartFor(v, r.unit, r.started), helped=rs && rs.at<=r.closed;
      return dnLine2(r.unit, dnWhen(r.started)+" to "+dnWhen(r.closed)+" · "+r.lasted+(helped?" · back after a restart from COS":"")+(r.site?" · "+r.site:""), r.unit); })));
  out.push(h("p",{class:"dnfoot",text:"Fleet health and the separate email watch are different checks. Watch record read "+dnWhen(DN.at)+"."}));
  box.replaceChildren(...out);
  for(const d of box.querySelectorAll("details")) if(opened.has(d.querySelector("summary span")?.textContent)) d.open=true;
}
const dnStat = (n,label,tone) => h("span",{class:"dnstat"+(n?"":" zero"),style:"--c:var(--"+tone+")"},h("b",{text:String(n)}),label);
function dnCard(d){
  const open = d.group ? null : h("button",{class:"dnopen",type:"button","aria-label":"Open "+d.unit,onclick:()=>d.unitId ? openUnit(d.unitId) : openByName(d.unit,true)},"Open");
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
/* Sites (James, 28 Dec 2026 6:43 PM CT: "a better grasp on the cameras and locations and when they are up and down?
   All in one?"; chose A: Sites first). One card per location, from the board's own units and states, so a site never
   says something the board does not: a missing or old reading stays No reading, a router online is never a camera up,
   and "down since" is the unit's last real answer. */
const SITE_F = [["need","Needs attention"],["all","All sites"]];
const SITE_DOT = {down:"bad",issues:"warn",unknown:"unk",up:"ok",nm:"unk"};
const SITE_WORD = {down:"Down",issues:"Camera issues",unknown:"No reading",up:"Up",nm:"Not monitored"};
function siteRows(){
  return (S.siteField||[]).filter(v=>v && v.place==="field").map(v=>{
    let r = ""; try{ const rr = v.stand ? null : routerRead(v.u||{}); r = rr && rr.on ? "on" : rr && rr.off ? "off" : ""; }catch(_){}
    let done = []; try{ done = doneFor(v).map(d=>d.text); }catch(_){}
    let pin = false; try{ pin = !!pinOf(v); }catch(_){}
    const status = v.stand ? "stand" : v.nm ? "nm" : (v.fs || v.status || "unknown");
    return {id:v.id, name:v.name, site:v.site||"", status, side:v.side||"", lo:(v.u && v.u.lo ? v.u.lo*1000 : 0), router:r, done, pin};
  });
}
function drawSites(){
  if(!$("siteList")) return;
  const all = sitesOf(siteRows()), f = S.siteF || "need", q = S.siteQ || "";
  const t = sitesTally(all);
  $("sitesHead").replaceChildren(h("div",{class:"sitehead"},
    h("b",{text: t.down ? t.down+" site"+(t.down===1?"":"s")+" with a unit down" : "No site has a unit down"}),
    h("span",{text:[t.issues ? t.issues+" with camera issues" : "", t.unknown ? t.unknown+" with no reading" : "", t.allUp+" all up", t.sites+" sites in the field"].filter(Boolean).join(" · ")})));
  const need = s => s.worst!=="up" && s.worst!=="nm";
  $("siteChips").replaceChildren(...SITE_F.map(([k,label])=>h("button",{class:"chip",type:"button","aria-pressed":String(f===k),onclick:()=>{ S.siteF=k; drawSites(); }},label+" "+(k==="need" ? all.filter(need).length : all.length))));
  const rows = all.filter(s=>(f==="all" || need(s)) && siteMatches(s,q));
  $("siteCount").textContent = rows.length+" site"+(rows.length===1?"":"s")+(f==="need"?" need attention":"")+(q.trim()?" · matching “"+q.trim()+"”":"");
  $("siteList").replaceChildren(...(rows.length ? rows.slice(0,300).map(siteCard) : [h("div",{class:"empty",text: f==="need" && !q.trim() ? "Every site's units are up." : "Nothing matches."})]));
  if(WALL.cams) wallLazy($("siteList"));
  $("siteNote").textContent = (WALL.cams ? "Pictures are the last ones COS took of each camera; the time on each says how old it is. " : "")+"Each site shows the same reading as the board"+(S.devAt ? " (camera list read "+when(S.devAt)+")" : "")+". A missing or old reading shows No reading, never Down. A router online does not prove the cameras work. Tap a unit to open its card.";
}
/* Pictures on the Sites tab (James, 29 Dec 2026: "Yes sites tab"). Each unit on a site card shows the last picture of its
   cameras: the same pictures the Wall already keeps, so nothing new is asked of a camera. Each picture shows how old it is;
   an old one is marked, so a down camera's last picture is never mistaken for a live one. Owner and IT only (the Wall read). */
const SITE_PICS = 4;
const sitePicAge = at => at ? h("span",{class:"wage"+(wallOld(at)?" old":""),text:wallAge(at)}) : null;
/* The camera's number for the corner badge: "SPOTTER 002 / Cam 1" -> 1, "Camera 3" -> 3; a name with no number shows none. */
const siteCamNo = x => { const t=String(x||""); const m=t.match(/cam(?:era)?\s*-?\s*0*(\d+)/i) || t.match(/_0*(\d+)\s*$/); return m ? m[1] : ""; };
const siteBadge = name => { const n=siteCamNo(name); return n ? h("span",{class:"sitecam",text:"Cam "+n}) : null; };
/* A Spotter recorder is ONE device to the camera checks (it answers for all of its cameras), so the board reads it
   "1 of 1". On the Sites tab say what it is (James, 29 Dec 2026: "1 of 1 when there is 4 cameras"): the recorder and
   how many cameras are on it, counted from the recorder pictures COS keeps (camera 1 plus channels 2 to 4). The board's
   own counts are not changed. */
function siteRecorder(id){
  const v=S.vmap && S.vmap[id]; if(!v || !WALL.nvrs || !WALL.nvrs.length) return null;
  const k=squash(v.k), chans=new Set(WALL.nvrs.filter(c=>squash(c.unit)===k).map(c=>c.channel));
  if(!chans.size) return null;
  const recs=new Set(WALL.nvrs.filter(c=>squash(c.unit)===k).map(c=>c.recorder));
  return {recs, cams: 1+chans.size};
}
function siteSide(u){
  if(!u.side) return "";
  const r=siteRecorder(u.id), m=String(u.side).match(/^(\d+)\/(\d+)$/);
  const nv=S.vmap && S.vmap[u.id] && S.vmap[u.id].recNoVideo;
  if(r && m && m[2]==="1" && nv) return "recorder answering · its cameras send no video";
  if(r && m && m[2]==="1") return (m[1]==="1" ? "recorder answering" : "recorder not answering")+" · "+r.cams+" cameras on it";
  return u.side.replace("/"," of ")+" cameras answering";
}
function sitePics(id){
  const v=S.vmap && S.vmap[id]; if(!v || !WALL.cams) return null;
  const k=squash(v.k), tiles=[];
  const byName=(a,b)=>String(a.camera||a.name||"").localeCompare(String(b.camera||b.name||""),undefined,{numeric:true});
  // a unit's own state colours its pictures when the camera has none of its own (Snipers, CAM Vs and Recons are read per unit)
  const unitSt = v.fs==="down" || v.status==="down" ? "down" : v.status==="up" || v.fs==="up" ? "up" : v.status==="issues" ? "up" : "unknown";
  const av=avigFor(v), rc=riiNo(v.k)||riiNo(v.name) ? reconFor(v) : null;
  if(av) for(const p of [...av].sort(byName)) tiles.push(h("span",{class:"wpic sitepic p-"+unitSt},avigImg(p),siteBadge(p.camera),sitePicAge(p.at)));
  else if(rc) for(const p of [...rc].sort(byName)) tiles.push(h("span",{class:"wpic sitepic p-"+unitSt},reconImg(p),p.name ? h("span",{class:"sitecam",text:p.name}) : null,sitePicAge(p.at)));
  else {
    // a recorder's own row is its camera 1; its other cameras carry their channel (2 to 4)
    const rec=siteRecorder(id), chOf=c=>c.channel || (rec && rec.recs.has(c.id) ? 1 : 0);
    const list=[...WALL.cams,...(WALL.nvrs||[])].filter(c=>squash(c.unit)===k && (c.url||c.lastThumb));
    list.sort((a,b)=>rec ? (chOf(a)||9)-(chOf(b)||9) || byName(a,b) : byName(a,b));
    for(const c of list){
      const st=wallState(c).st, ch=chOf(c);
      tiles.push(h("span",{class:"wpic sitepic p-"+st,title:c.camera+" · "+WALL_WORD[st]+(c.takenAt ? " · picture "+wallAge(c.takenAt) : "")},...wallFace(c,false),
        ch ? h("span",{class:"sitecam",text:"Cam "+ch}) : siteBadge(c.camera)));
    }
  }
  if(!tiles.length) return null;
  const more=tiles.length-SITE_PICS;
  return h("span",{class:"sitepics","aria-label":"Last pictures from "+v.name},...tiles.slice(0,SITE_PICS),
    more>0 ? h("span",{class:"sitemore"},h("b",{text:"+"+more}),h("small",{text:"on the card"})) : null);
}
function siteCard(s){
  const head = h("div",{class:"sitetop"},
    h("span",{class:"sitedot "+SITE_DOT[s.worst]}),
    h("div",{class:"sitettl"},h("b",{text:s.name}),h("small",{text:siteCountLine(s)})),
    s.pinId ? h("button",{class:"lk",type:"button",onclick:()=>{ const v=S.vmap && S.vmap[s.pinId]; if(v) showOnMap(v); }},"Map") : null);
  const since = s.worst==="down" ? h("p",{class:"sitesince",text: s.downSince ? "Down since about "+when(s.downSince/1000)+" (last answer)" : "Down; no answer on record"}) : null;
  const units = s.units.map(u=>h("button",{class:"siteu s-"+u.status,type:"button",onclick:()=>openUnit(u.id)},
    h("span",{class:"sitedot "+(SITE_DOT[u.status]||"unk")}),
    h("span",{class:"sun"},h("b",{text:u.name}),
      h("small",{text:[SITE_WORD[u.status]||"No reading", siteSide(u), u.router==="on" ? "router up" : u.router==="off" ? "router down" : "", (u.status==="down"||u.status==="issues") && u.lo ? "last answer "+when(u.lo/1000) : ""].filter(Boolean).join(" · ")}),
      ...(u.done||[]).slice(0,2).map(d=>h("small",{class:"sdone",text:d})),
      sitePics(u.id))));
  return h("div",{class:"sitecard w-"+s.worst+(s.name===NO_SITE?" nosite":"")},head,since,h("div",{class:"siteus"},...units));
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
/* A VRM route is not a generic name search. The exact saved installation and a unique, unheld A# must agree. */
function openByVrmInstallation(id){
  if(!S.meta || !S.vmap || !S.mh?.complete) return false;
  const hits=Object.values(S.vmap).filter(v=>!v.mhOnly && v.u?.pw?.installationId===id);
  if(hits.length!==1) return false;
  const v=hits[0], rec=v.mh?.rec;
  if(!v.counted || !rec || rec.id!==v.u.pid || rec.flag || rec.review || v.identityHold || v.retired || v.u.x || v.type!=="Helios" || squash(rec.label)!==squash(v.u.pw.unitName)) return false;
  if(S.view!=="board") setView("board");
  openUnit(v.id); // Keep the camera overview visible. Power remains a single tap in the menu.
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
  if(INV.owner) kids.push(h("div",{class:"ft-hero"},h("b",{text:"Looking for an investigation report?"}),h("p",{class:"note",text:"Footage requests is for pulling new recordings. Saved case footage, timelines and compiled reports are under Cases."}),h("button",{type:"button",class:"ft-quick",onclick:()=>invGo("investigations")},"Open investigation cases")));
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
return { update, setEdit, setVcc, setMorning, setSwaps, setReports, setSchedule, destroy, root, setTurn: tvTurn, openByName, openByVrmInstallation, showView };
}
