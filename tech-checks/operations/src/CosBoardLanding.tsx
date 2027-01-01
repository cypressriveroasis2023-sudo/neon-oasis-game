import {openShelf, readShelfOnly, shelfPhoto, type ShelfAsk} from './shelfDoor';
import {readPulse} from "./cameraPulse";
import {noteBoardCount} from './needsYou';
import {valarmByProduct} from './valarmPreview';
import {useEffect, useMemo, useRef, useState} from 'react';
import {api, openLegacy} from './api';
import {readSingleVerification} from './fleetVerificationRun';
import {cameraFeedCensus, cameraFeedClock, recorderLinksFromHealth} from './sharedFleetCounts';
import {STAR_UNIT_STATUS_CONTRACT, type UnitCameraStatus} from '../shared/starUnitStatus';
import type {CameraRow} from './cameraEvidence';
import type {RouterRow} from '../../supabase/functions/cos-operations-pages/routers';
import type {MhelpAddressMapResult} from './mhelpAddressMapPins';
import {workspaceHash} from './workspaceNavigation';
import {setBoardSessionHold} from './tvSessionHold';
import {boardData} from './cosBoard/boardData';
import {boardPowerByUnit, type BoardPower} from './cosBoard/boardPower';
import {heliosSpots, readSunForecast, sunOutlook, type OutlookDay, type SunDay} from './vrmWeather';
import {getVrmFleet} from './vrmFleetApi';
import {readVrmHistory, type HistoryPoint} from './vrmHistory';
import {readVrmExtras, type MhelpPlace, type Mppt, type HeliosExtra} from './vrmMppt';
import {readSchedule, type Schedule} from './mhelpSchedule';
import {withMhelpPlacement} from './victronAttention';
import {readRouterDetails, readRouterTrend, restartRouter} from './routerDetails';
import {readSpeakers} from './heliosSpeakers';
import {readPortChecks, recheckUnit} from './cameraRecheck';
import {listAvigilon, restartAvigilon, restartCamera} from './cameraRestart';
import {readSdCards, scheduleSdUnit, sdLinkTarget} from './sdCards';
import {flagMotion, readMotion} from './cameraMotion';
import {captureSettingsFrame, readWall, readNvrs, snapWall, snapNvr, snapAvig, readDrops, saveWallThumb, loadWallPicture, readRecons, loadReconPicture, readAvigs} from './cameraWall';
import {readCamSettings, saveCamSetting} from './cameraSettings';
import {lastWatchful, linkOptions, linkSet, matchWatchful, matchWatchfulChannel, previewWatchful, undoWatchful} from './matchWatchful';
import {readUnitHoliday} from './unitHoliday';
import {wepCameras, wepEvents, wepMedia, wepTurnOn, wepHealth} from './avigilonWep';
import {readUnitUpdown} from './unitUpdown';
import {checkFirmware, enqueueFirmware, firmwareJobs, firmwareHistory} from './cameraFirmware';
import {detectStill, loadDetector} from './footageDetect';
import {centralToUnix, deskCameras, deskClipDrive, deskClipPhone, deskClips, deskFetchClip, deskInfo, deskLook, deskAlarms, deskRequests, deskSearch, unixToCentral} from './cameraDesk';
import {alertMail} from './alerts/client';
import {readDownAlerts, saveApproval, withdrawApproval} from './downAlerts';
import {forceInventory} from './inventoryCheck';
import {askInventory, askFreshReading, linkTrackerUnits, logContinue, readFixList, readTrackerUnits, releaseHold, readUnitSwaps, logUnitSwap, cancelUnitSwap} from './fixList';
import {boardEditState, handFixRequest, type BoardEditFlags, type BoardEditState, type BoardFixStep} from './cosBoard/boardEdit';
import {Investigations, type InvestigationHost} from './investigations/Investigations';
import {mountCosBoard} from './cosBoard/boardApp';
import {customerGoogleReady, customerPreview, customerRecent, customerSend} from './customerDownMail';
import {mailWatchConnect, mailWatchStatus} from './mailWatch';
import {readCheckNowPlan, followCheckNow, checkNowFailureIsQuiet, type CheckNowPlan} from './checkNowPlan';
import {loadBoardFonts} from './cosBoard/boardFonts';
import {vendorAccount, vendorAccountSet, vendorCameras, vendorCheck, vendorClose, vendorForm, vendorOpen, vendorPreview, vendorRecent, vendorSend, vendorTemplates, verifyVendorGmail} from './vendorRequest';
import {readNeedSources} from './needSources';
import {openTechText, type TechTextOpen} from './techText';
import {addSims, managerHost, managerKnown, managerPhoto, markSim, requireSims, readManager, rememberManager, removeTruckExtra, saveTruck, setTruckStandard, takeBoardView, type TruckKit, type TruckType} from './managerBridge';

/**
 * Tells the page around the frame that the board is, or is no longer, the TV display, so it gives the frame the
 * whole window and takes it back afterwards. It is the message the older TV display sends.
 */
function showTv(on: boolean) {
  if (window.parent === window || window.location.origin === 'null') return;
  window.parent.postMessage({type: 'COS_TV_BOARD_DISPLAY_MODE', active: on}, window.location.origin);
}

export type CosBoardLandingProps = {
  /** The camera feed the shared count reads. Until it arrives the board shows its own "loading" line. */
  feed: UnitCameraStatus[] | null;
  recorderRows: readonly CameraRow[] | null | undefined;
  /** The same clock and field map the Fleet headline is counted with. */
  now: number;
  fieldMap: unknown;
  routers: readonly RouterRow[] | null | undefined;
  upload: unknown;
  addresses: MhelpAddressMapResult | null | undefined;
  /** Hands a newer camera feed back to Fleet, so the headline and the board move together. */
  onFeed: (units: UnitCameraStatus[]) => void;
  /** Called once the board is on screen. */
  onReady?: () => void;
  /** Called when the board was opened ahead of the camera feed and the feed then could not be read. */
  onNone?: () => void;
  /** A unit another COS screen asked for. The board opens its own card for it; n changes on every new ask. */
  unitAsked?: {name?: string; installationId?: number; n: number} | null;
  onVrmCardOpened?: (id:number,opened:boolean)=>void;
  /** Reads the mHelp inventory (the Fleet map) again. Refresh calls it, and so does the board when the copy it holds
   *  is old, so a phone left open never keeps an old mHelp list after mHelp has been read again (James, 28 Nov). */
  refreshInventory?: (background?: boolean) => unknown;
};

type Board = {update(data: unknown): void; setSchedule(schedule: Schedule | null): void; setEdit(state: BoardEditState): void; setVcc(moves: unknown): void; setMorning(list: unknown): void; setSwaps(list: unknown): void; setReports(list: unknown): void; destroy(): void; root: ShadowRoot; showView(view: string): void; openByName(name: string): boolean; openByVrmInstallation(id: number): boolean};
type Report = {
  contract?: string; units?: UnitCameraStatus[]; canEdit?: boolean; handEditsRead?: boolean;
  recorded?: {pinned?: boolean; pinNote?: string | null};
};
type Reading = Report & {units: UnitCameraStatus[]};

const REREAD_MS = 5 * 60 * 1000;
/** mHelp is read every 15 minutes; a copy older than this is behind. */
const INVENTORY_OLD_MS = 25 * 60 * 1000;
const INVENTORY_RETRY_MS = 10 * 60 * 1000;
/** The first automatic check waits this long after the board opens, so opening COS is never slowed by a rebuild. */
const INVENTORY_FIRST_CHECK_MS = 20 * 1000;
/** Fleet settles on its reading over a few quick steps as it opens. Wait for the last one. */
const SETTLE_MS = 1500;

function checked(value: unknown): Reading {
  const report = value as Report;
  if (report?.contract !== STAR_UNIT_STATUS_CONTRACT || !Array.isArray(report.units)) throw new Error('The camera reading did not load.');
  return report as Reading;
}

/**
 * The COS Board screen inside Fleet. It draws the camera feed Fleet already
 * holds and is counted by the shared count's own unit list, so its tiles are a
 * split of the Fleet headline and never a second count.
 */
export default function CosBoardLanding({feed, recorderRows, now, fieldMap, routers, upload, addresses, onFeed, onReady, onNone, unitAsked = null, onVrmCardOpened, refreshInventory}: CosBoardLandingProps) {
  const [investigationHost, setInvestigationHost] = useState<InvestigationHost | null>(null);
  const [investigationOpen, setInvestigationOpen] = useState(false);
  const receipt = useRef<unknown>(null);
  const rereadInventory = useRef(refreshInventory);
  rereadInventory.current = refreshInventory;
  // The mHelp copy this screen holds is older than mHelp's own read cadence: ask for it again, at most every 10 minutes.
  const inventoryAsked = useRef(0);
  useEffect(() => {
    const read = (upload as {lastApiReadAt?: unknown} | null)?.lastApiReadAt;
    const at = typeof read === 'string' ? Date.parse(read) : NaN;
    const tick = () => {
      if (!Number.isFinite(at) || Date.now() - at < INVENTORY_OLD_MS || Date.now() - inventoryAsked.current < INVENTORY_RETRY_MS) return;
      inventoryAsked.current = Date.now();
      try { void Promise.resolve(rereadInventory.current?.(true)).catch(() => undefined); } catch { /* the next tick tries again */ }
    };
    // Not at the moment the app opens: the screen first shows the copy it has, then the rebuild runs behind it.
    const first = window.setTimeout(tick, INVENTORY_FIRST_CHECK_MS);
    const timer = window.setInterval(tick, 60000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [upload]);
  const host = useRef<HTMLDivElement>(null), board = useRef<Board | null>(null), tvOn = useRef(false), tvKeep = useRef(0);
  const deliver = useRef(onFeed);
  deliver.current = onFeed;
  const held = useRef(feed);
  held.current = feed;
  const ready = useRef(onReady);
  ready.current = onReady;
  const none = useRef(onNone);
  none.current = onNone;
  const [flags, setFlags] = useState<BoardEditFlags | null>(null), [locked, setLocked] = useState(false);
  const writing = useRef(false);
  // Victron power for the Helios cards: the saved fleet reading the Victron Power page shows. Never triggers a
  // Victron sync; a failed read keeps the last reading, and readings older than 30 minutes draw grey.
  const [vrm, setVrm] = useState<{data: unknown; at: number} | null>(null);
  useEffect(() => {
    let live = true;
    const read = () => { getVrmFleet(api).then(response => { if (live) setVrm({data: response.data, at: Date.now()}); }).catch(() => {}); };
    read();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') read(); }, REREAD_MS);
    return () => { live = false; window.clearInterval(timer); };
  }, []);
  // Saved Victron history (best-effort, every 15 minutes): last night's low and history flags on Helios cards.
  const [history, setHistory] = useState<Map<number, HistoryPoint[]> | null>(null);
  const [healthNights, setHealthNights] = useState<ReadonlyMap<number, [string, number][]> | null>(null);
  const [mppt, setMppt] = useState<Map<number, Mppt> | null>(null);
  const [powerExtras,setPowerExtras] = useState<Map<number, HeliosExtra> | null>(null);
  // mHelp's own Field/Shop for any Helios the saved equipment list does not hold (so its site gets a forecast too).
  const [places, setPlaces] = useState<MhelpPlace[] | null>(null);
  useEffect(() => {
    let live = true;
    const read = () => {
      void readVrmHistory().then(units => { if (live && units) setHistory(new Map(units.map(u => [u.installationId, u.points]))); });
      void readVrmExtras().then(extra => { if (!live) return; if (extra.mppt) setMppt(extra.mppt); if (extra.places?.length) setPlaces(extra.places); if (extra.health) setHealthNights(extra.health); if (extra.extras) setPowerExtras(extra.extras); });
    };
    read();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') read(); }, 15 * 60 * 1000);
    const drop = () => { setHistory(null); setMppt(null); setPlaces(null); setHealthNights(null); setPowerExtras(null); };
    window.addEventListener('cos-private-data-invalidated', drop);
    return () => { live = false; window.clearInterval(timer); window.removeEventListener('cos-private-data-invalidated', drop); };
  }, []);
  // Today's mHelpDesk schedule for the wall screen (best-effort, every 5 minutes; mHelp itself is read four times an hour).
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const scheduleNow = useRef<Schedule | null>(null); scheduleNow.current = schedule;
  useEffect(() => {
    let live = true;
    const read = () => { void readSchedule().then(s => { if (live && s) setSchedule(s); }); };
    read();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') read(); }, 5 * 60 * 1000);
    const drop = () => setSchedule(null);
    window.addEventListener('cos-private-data-invalidated', drop);
    return () => { live = false; window.clearInterval(timer); window.removeEventListener('cos-private-data-invalidated', drop); };
  }, []);
  // Sun forecast for Field Helios sites (best-effort, every 3 hours): "cloudy days ahead" on Helios cards. Nothing is stored.
  const [sky, setSky] = useState<Map<string, SunDay[]> | null>(null);
  const spots = useMemo(() => {
    const m = fieldMap as {inventoryItems?: unknown; items?: unknown} | null | undefined;
    return heliosSpots(withMhelpPlacement(Array.isArray(m?.inventoryItems) ? m.inventoryItems as {unitNumber?: unknown}[] : Array.isArray(m?.items) ? m.items as {unitNumber?: unknown}[] : null, places));
  }, [fieldMap, places]);
  const spotsKey = [...spots].map(([k, v]) => k + '@' + v.lat + ',' + v.lon).join(';');
  useEffect(() => {
    if (!spotsKey) return;
    let live = true;
    const read = () => { void readSunForecast(spots).then(map => { if (live && map) setSky(map); }); };
    read();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') read(); }, 3 * 3600 * 1000);
    return () => { live = false; window.clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spotsKey]);
  const weather = useMemo(() => {
    const out = new Map<string, OutlookDay[]>();
    if (sky) for (const [key, days] of sky) { const o = sunOutlook(days, now); if (o.length) out.set(key, o); }
    return out;
  }, [sky, now]);
  const power = useMemo<Map<string, BoardPower> | null>(() => vrm ? boardPowerByUnit(vrm.data, Math.max(vrm.at, now), history, weather, mppt, healthNights, powerExtras) : null, [vrm, now, history, weather, mppt, healthNights, powerExtras]);
  const data = useMemo(() => {
    if (!feed) return null;
    const clock = cameraFeedClock(feed, now);
    const census = cameraFeedCensus(feed, recorderLinksFromHealth(recorderRows), clock, fieldMap) || [];
    return boardData({feed, census, now: clock, routers, upload, addresses, power, health: recorderRows, ...(import.meta.env.DEV&&window.__cosValarmPreview?{valarm:valarmByProduct(fieldMap,window.__cosValarmPreview)}:{})});
  }, [feed, recorderRows, now, fieldMap, routers, upload, addresses, power]);
  // A full reading: the units go to Fleet, and it says whether this person may make hand fixes.
  const vccHeld = useRef<unknown>(null), morningHeld = useRef<unknown>(null), swapsHeld = useRef<unknown>(null), reportsHeld = useRef<unknown>(null);
  const take = useRef((_reading: Reading) => {});
  take.current = reading => {
    held.current = reading.units;
    deliver.current(reading.units);
    setFlags({canEdit: reading.canEdit === true, handEditsRead: reading.handEditsRead === true});
    // Camera records that no longer match VCC, for the Owner and approved IT (null for anyone else).
    vccHeld.current = (reading as {vccMoves?: unknown}).vccMoves ?? null;
    board.current?.setVcc(vccHeld.current);
    // The morning list: field cameras down, for the Owner and approved IT (null for anyone else).
    morningHeld.current = (reading as {overnight?: unknown}).overnight ?? null;
    board.current?.setMorning(morningHeld.current);
    // Routers swapped on a unit, for the Owner and approved IT (null for anyone else).
    swapsHeld.current = (reading as {routerSwaps?: unknown}).routerSwaps ?? null;
    board.current?.setSwaps(swapsHeld.current);
    // Send to IT reports, open and recently closed.
    reportsHeld.current = (reading as {troubleshootReports?: unknown}).troubleshootReports ?? null;
    board.current?.setReports(reportsHeld.current);
  };
  // A save moves this on. A read that started before a save is older than what the save returned, so it is dropped.
  const generation = useRef(0);
  // A timer, a return to Fleet and a tap can all ask at once. Share a pending
  // read only within the same board, session and edit generation.
  const reading = useRef<{current: () => boolean; done: Promise<boolean>} | null>(null);
  const reread = useRef(async () => false);
  reread.current = () => {
    if (writing.current || !board.current) return Promise.resolve(false);
    if (reading.current?.current()) return reading.current.done;
    const started = generation.current;
    const session = api.captureSession(), mounted = board.current;
    const current = () => session() && board.current === mounted && started === generation.current && !writing.current;
    const done = api.get('/api/unit-camera-status').then(response => {
      if (!current()) return false;
      take.current(checked(response.data));
      return true;
    }).catch(() => {
      if (!current()) return false;
      if (!held.current) none.current?.();
      return false;
    }).finally(() => { if (reading.current?.current === current) reading.current = null; });
    reading.current = {current, done};
    return done;
  };
  // One save at a time, each through the route Camera status uses. The board asks; this is the only place that sends.
  const fix = useRef(async (_unit: string, _steps: BoardFixStep[]): Promise<string> => 'Saved.');
  fix.current = async (unitKey, steps) => {
    if (writing.current) throw new Error('Another save is still in progress.');
    writing.current = true;
    let saved = 0;
    const notes: string[] = [];
    try {
      for (const step of steps) {
        const unit = held.current?.find(row => row.unit === unitKey);
        if (!unit) throw new Error('COS is no longer reporting ' + unitKey + '.');
        generation.current += 1;
        const result = checked((await api.post('/api/unit-camera-status/edit', handFixRequest(unit, step, crypto.randomUUID()))).data);
        generation.current += 1;
        saved += 1;
        take.current(result);
        if (step.field === 'address' && step.value !== null && result.recorded?.pinned === false) {
          notes.push('The address is saved without a pin: ' + (result.recorded.pinNote || 'no location was found').replace(/[.\s]+$/, '') + '.');
        }
      }
      return ['Saved.', ...notes].join(' ');
    } catch (failure: any) {
      // What was saved cannot be assumed. Nothing more is saved until the person refreshes and looks.
      setLocked(true);
      const said = failure?.response?.data?.error || failure?.message || 'COS could not confirm the save.';
      throw new Error((saved ? saved + ' of ' + steps.length + ' changes were saved before this one failed. ' : '') + said + ' Tap Refresh before making another fix.');
    } finally { writing.current = false; }
  };
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    loadBoardFonts();
    let checking: {current: () => boolean; done: Promise<boolean | null>} | null = null;
    const mounted: Board = mountCosBoard(element, {
      onForceInventory: async (say: (message: string) => void) => {
        if (writing.current) throw Error('Finish saving the open edit first.');
        const current = api.captureSession();
        return forceInventory({
          current: () => current() && board.current === mounted && !writing.current,
          read: () => receipt.current, request: askInventory, now: Date.now, say,
          wait: ms => new Promise(resolve => window.setTimeout(resolve, ms)),
          rebuild: async () => {
            if (!api.usesDurableFleetBoard()) return rereadInventory.current?.();
            // One authorized POST, followed by the existing saved-board poller.
            await api.fleet(true);
            if (current() && board.current === mounted) window.dispatchEvent(new Event('cos-fleet-snapshot-updated'));
          },
        });
      },
      onInvestigationHost: setInvestigationHost, onInvestigationView: setInvestigationOpen,
      // Paint the saved feed as soon as it arrives. Follow the one manual check
      // in the background. Further taps during that run only read saved data.
      onRefresh: async (say?: (text: string) => void) => {
        if (writing.current) throw new Error('A save is still in progress.');
        const started = generation.current, session = api.captureSession();
        const current = () => session() && board.current === mounted && started === generation.current && !writing.current;
        const read = async () => {
          if (!current() || !await reread.current() || !current()) return false;
          setLocked(false);
          return true;
        };
        const first = read();
        if (checking?.current()) {
          const pending = checking.done;
          return {live: true, saved: await first, pending};
        }
        // The mHelp list is read again alongside the cameras, so Refresh never leaves an old mHelp copy on screen.
        try { void Promise.resolve(rereadInventory.current?.()).catch(() => undefined); } catch { /* cameras still read */ }
        let plan: CheckNowPlan | null = null, quiet = false;
        try { plan = readCheckNowPlan((await api.post('/api/unit-camera-status/check-now', {})).data); } catch (error) { plan = null; quiet = checkNowFailureIsQuiet(error); }
        if (plan && plan.waitSeconds > 0 && current()) {
          say?.('Checking…');
          const pending = followCheckNow(plan, {
            current, read, now: Date.now, visible: () => document.visibilityState === 'visible',
            wait: ms => new Promise(resolve => window.setTimeout(resolve, ms)),
          }).finally(() => { if (checking?.current === current) checking = null; });
          checking = {current, done: pending};
          return {live: true, saved: await first, pending};
        }
        if (!await first) throw new Error('The camera reading did not load.');
        return {live: plan !== null ? true : quiet ? null : false};
      },
      onEdit: (unitKey: string, steps: BoardFixStep[]) => fix.current(unitKey, steps),
      // A tech standing at a unit asks the cameras now rather than waiting for the next sweep. This is the same
      // check Verify now runs, for one unit, followed by a fresh board read so the card shows what came back.
      // A check that cannot run throws: the board says so and keeps showing the old reading as old.
      onCheckUnit: async (_unitKey: string, productId: string) => {
        if (writing.current) throw new Error('A save is still in progress. Try again once it finishes.');
        if (!productId) throw new Error('This unit has no A# in COS, so there is nothing to check it against.');
        const started = generation.current;
        // Say what the check found, not that it ran. An answer COS cannot confirm, or one where the cameras were not
        // reached, is not a check: the card keeps the old reading and says so.
        const item = readSingleVerification((await api.post('/api/product-connections/verify', {productIds: [productId]})).data, productId);
        if (item.status === 'unknown') throw new Error('The check did not reach the cameras' + (item.reason ? ': ' + item.reason : '.') + ' Still showing the last reading.');
        const at = item.checkedAt ? new Date(item.checkedAt).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}) : '';
        const found = (item.status === 'online' ? 'Online' : 'Offline') + (at ? ' at ' + at : '') + (item.reason ? ' · ' + item.reason : '');
        const tone = item.status === 'online' ? 'up' as const : 'down' as const;
        const result = checked((await api.get('/api/unit-camera-status')).data);
        // The board moved on while the check ran. The answer is still true; this reading may not be.
        if (started !== generation.current) return {said: found + '. The board had already moved on, so tap Refresh to see it.', tone};
        take.current(result);
        return {said: found + '.', tone};
      },
      // An A# linked by hand from the unit card (James, 25 Nov), for a unit mHelp could not match by name. Tech Check
      // checks the person and the A#; only the server's own confirmation is called linked.
      onLinkA: async (unitKey: string, productId: string) => {
        if (writing.current) throw new Error('A save is still in progress. Try again once it finishes.');
        writing.current = true;
        try {
          generation.current += 1;
          const data = (await api.post('/api/unit-camera-status/link-a', {unitKey, productId})).data as {linked?: {productId?: string; label?: string; duplicate?: boolean}} | null;
          const result = checked(data);
          generation.current += 1;
          if (data?.linked?.productId !== productId) throw new Error('COS could not confirm the link. Tap Refresh.');
          take.current(result);
          return data.linked.duplicate ? 'A# ' + productId + ' was already linked to this unit.' : 'A# ' + productId + ' linked' + (data.linked.label ? ' (' + data.linked.label + ')' : '') + '. Check this unit now can use it.';
        } catch (failure: any) {
          throw new Error(failure?.response?.data?.error || failure?.message || 'COS could not confirm the link.');
        } finally { writing.current = false; }
      },
      // A camera record matched to VCC by hand from the punch list (James, 25 Nov: "build move in VCC"). Tech Check
      // works the list out again and refuses anything no longer listed; only its own confirmation is called done.
      // A unit's router link moved to its new router (James, 25 Nov: "build router swap"). Tech Check checks again
      // before the swap; only its own confirmation is called done.
      // Close a Send to IT report as fixed or not needed, with a note (James, 26 Nov: close the loop).
      onTroubleClose: async (id: string, outcome: 'fixed' | 'not_needed', note: string) => {
        try {
          const data = (await api.post('/api/unit-camera-status/troubleshoot-close', {id, outcome, note})).data as {contract?: string; id?: string; troubleshootReports?: unknown} | null;
          if (data?.contract !== 'COS_TROUBLESHOOT_CLOSED_V1' || data.id !== id) throw new Error('COS could not confirm it. Tap Refresh.');
          if (Array.isArray(data.troubleshootReports)) { reportsHeld.current = data.troubleshootReports; board.current?.setReports(data.troubleshootReports); }
          return true;
        } catch (failure: any) {
          throw new Error(failure?.response?.data?.error || failure?.message || 'COS could not confirm it.');
        }
      },
      onRouterSwap: async (key: string) => {
        if (writing.current) throw new Error('A save is still in progress. Try again once it finishes.');
        writing.current = true;
        try {
          generation.current += 1;
          const data = (await api.post('/api/unit-camera-status/router-swap', {key})).data as {routerSwapped?: {key?: string; unit?: string}} | null;
          const result = checked(data);
          generation.current += 1;
          if (data?.routerSwapped?.key !== key) throw new Error('COS could not confirm the swap. Tap Refresh.');
          take.current(result);
          return (data.routerSwapped.unit || 'The unit') + ' now uses its new router. Its reading shows after the next InHand pull, within 30 minutes.';
        } catch (failure: any) {
          throw new Error(failure?.response?.data?.error || failure?.message || 'COS could not confirm the swap.');
        } finally { writing.current = false; }
      },
      onVccMove: async (key: string) => {
        if (writing.current) throw new Error('A save is still in progress. Try again once it finishes.');
        writing.current = true;
        try {
          generation.current += 1;
          const data = (await api.post('/api/unit-camera-status/vcc-move', {key})).data as {vccMoved?: {key?: string; kind?: string; unit?: string; name?: string}} | null;
          const result = checked(data);
          generation.current += 1;
          if (data?.vccMoved?.key !== key) throw new Error('COS could not confirm the change. Tap Refresh.');
          take.current(result);
          const m = data.vccMoved;
          return m.kind === 'gone' ? (m.name || 'The camera') + ' is turned off in COS.' : (m.name || 'The camera') + ' is now on ' + (m.unit || 'its unit') + '.';
        } catch (failure: any) {
          throw new Error(failure?.response?.data?.error || failure?.message || 'COS could not confirm the change.');
        } finally { writing.current = false; }
      },
      // Tech checks are their own screen in COS.
      // An IT sign-in keeps its tech checks in the Tech Check app around this frame, so the tab opens them there.
      // James: "i clicked tech check on the IT board and it is showing return to my IT tech checks."
      onTechCheck: (manager?: boolean) => {
        // An IT sign-in keeps its checks in the Tech Check app around this frame. The board knows an IT sign-in by
        // its refused manager read, and hands it straight there instead of the app screen that only pointed back.
        if (manager === false) { openLegacy('it'); return; }
        window.location.hash = workspaceHash({workspace: 'Tech Check', jobId: '', detail: false});
      },
      // The board is the screen James works from, so the other COS screens open from it, not only from More.
      // The unit card's router box: InHand status, signal and the :8080 link, read from Tech Check.
      loadRouters: () => readRouterDetails(),
      // The Helios IP speaker check (port 1700), Owner and IT only.
      loadSpeakers: () => readSpeakers(),
      // Camera Recheck (James, 16 Dec 2026): COS's own check of each camera's port beside Star4Live, and a live check on a
      // press. Owner and IT; Tech Check cos-camera-recheck only opens the camera's port and asks for its web page.
      onSavedStatus: () => reread.current(),
      onCameraPulse: readPulse, recheck: {read: () => readPortChecks(), check: (unit: string) => recheckUnit(unit)},
      // Reset on each camera row (James, 17 Dec 2026): restart one camera, as its own Restart does. Owner and IT; Tech
      // Check cos-camera-restart checks the camera, the wait between restarts and any firmware update, and logs who asked.
      camRestart: (cameraId: number, unit: string) => restartCamera(cameraId, unit),
      avigilon: {list: (unit: string) => listAvigilon(unit), restart: (unit: string, port: number) => restartAvigilon(unit, port)},
      // Camera Desk (James, 11 Dec 2026): find recordings, pull a clip, read a camera's info. Owner and IT; the camera
      // login stays on the server (Tech Check cos-camera-desk), which only reads from the camera.
      desk: {
        cameras: (unit: string) => deskCameras(unit),
        clips: (unit: string) => deskClips(unit),
        search: (cameraId: number, begin: number, end: number) => deskSearch(cameraId, begin, end),
        // 13 Dec 2026 (James: offload to the phone, keep nothing unless needed, then Drive): a clip comes to the phone only
        clip: (cameraId: number, begin: number, seconds: number, caseName?: string) => deskClipPhone(cameraId, begin, seconds, caseName),
        keep: (cameraId: number, begin: number, seconds: number, caseName?: string) => deskClipDrive(cameraId, begin, seconds, caseName),
        requests: () => deskRequests(),
        // 13 Dec 2026: score the phone's stills against what the person is looking for (nothing kept)
        look: (want: string, frames: {key: string; jpeg: string}[]) => deskLook(want, frames),
        alarms: (site: string, also: string[], hours: number, siteId?: string, range?: {begin: number; end: number}) => deskAlarms(site, also, hours, siteId, range),
        // 13 Dec 2026 (James: "I don't want to pay. Figure it out"): the finder runs on the phone, free, nothing sent
        detect: (blob: Blob) => detectStill(blob),
        detectReady: () => loadDetector().then(() => true),
        info: (cameraId: number) => deskInfo(cameraId),
        save: (url: string, name: string, progress: (pct: number) => void) => deskFetchClip(url, name, progress),
        toUnix: (date: string, time: string) => centralToUnix(date, time),
        toCentral: (sec: number) => unixToCentral(sec),
      },
      // Down alerts (James, 6 Dec): what the down-unit email watch knows now. Owner and IT only.
      loadDown: () => readDownAlerts(),
      approval: {save: saveApproval, withdraw: withdrawApproval},
      // Needs you (James, 23 Dec 2026): the board's own count, kept in memory for the owner's list. Nothing is sent.
      onCount: (count: unknown) => noteBoardCount(count),
      alertMail,
      // SD cards (James, 11 Dec 2026): the overnight SD card check. Owner and IT only.
      loadSd: (day?: string) => readSdCards(undefined, undefined, day),
      sdSchedule: (unit: string, until: string | null, note: string) => scheduleSdUnit(unit, until, note),
      // Camera settings (James, 13 Dec 2026: "ALL" the camera's settings in its card). Tech Check cos-camera-settings
      // reads them live and saves one page at a time (checked, read back, logged); the camera login stays on the server.
      camset: {picture: captureSettingsFrame, read: (cameraId: number, options?: Parameters<typeof readCamSettings>[3]) => readCamSettings(cameraId, fetch, undefined, options), save: (cameraId: number, key: string, data: unknown, expected: unknown) => saveCamSetting(cameraId, key, data, fetch, undefined, expected)},
      // Match Watchful (James, 14 Dec 2026): one press sets the unit's cameras' intrusion, light and sound schedules to
      // its Watchful site's armed time. Tech Check cos-match-watchful checks the person and every rule, reads back, keeps undo.
      // Holiday schedule on the card (James, 24 Dec 2026): read only, Owner and IT; the server checks the person.
      holiday: (unit: string) => readUnitHoliday(unit),
      // Up and down history on the card (James, 28 Dec 2026, chose A: Sites, then up/down history). Read only, Owner and IT.
      updown: (unit: string) => readUnitUpdown(unit),
      // Recorder video through the Avigilon Web Endpoint (James, 30 Dec 2026: "A", Sniper 166 first). Owner and IT; read only.
      wep: {cameras: (unit: string) => wepCameras(unit), events: (unit: string) => wepEvents(unit),
        media: (unit: string, op: 'snapshot' | 'live' | 'clip', camera: string, extra?: {at?: string; seconds?: number}) => wepMedia(unit, op, camera, extra),
        turnOn: (unit: string) => wepTurnOn(unit), health: () => wepHealth()},
      match: {apply: (unit: string) => matchWatchful(unit), applyChannel: (unit: string, channel: number) => matchWatchfulChannel(unit, channel), preview: (unit: string) => previewWatchful(unit), undo: (runId: number) => undoWatchful(runId), last: (unit: string) => lastWatchful(unit), linkOptions: (unit: string) => linkOptions(unit), linkSet: (unit: string, id: string | null) => linkSet(unit, id)},
      // Confirm once. The server owns the batch even when this component is unmounted.
      firmware: {check: (unit: string) => checkFirmware(unit), enqueue: enqueueFirmware, jobs: firmwareJobs, history: firmwareHistory},
      motion: {read: (hours: number) => readMotion(hours), flag: (cameraId: number, begin: number, on: boolean, note?: string | null) => flagMotion(cameraId, begin, on, note)},
      // Video wall (James, 11 Dec 2026): each Alibi camera's last picture; a new one on tap. Owner and IT only.
      wall: {read: () => readWall(), snap: (cameraId: number, autoPid?: string) => snapWall(cameraId, undefined, undefined, autoPid), avsnap: (device: number, port: number, autoPid?: string) => snapAvig(device, port, undefined, undefined, autoPid), drops: () => readDrops(), thumb: (cameraId: number, takenAt: string, jpeg: Blob) => saveWallThumb(cameraId, takenAt, jpeg), picture: (url: string) => loadWallPicture(url), recons: () => readRecons(), reconPic: (id: number) => loadReconPicture(id), avigs: () => readAvigs(),
        // Cameras 2 to 4 behind a recorder, for its unit card (James, 24 Dec 2026).
        nvrs: () => readNvrs(), nvrsnap: (recorder: number, channel: number, autoPid?: string) => snapNvr(recorder, channel, undefined, undefined, autoPid)},
      loadRouterTrend: (unit: string) => readRouterTrend(unit),
      // The one command COS sends to InHand: restart this unit's router (Owner and IT; the server checks every rule).
      onRouterRestart: (unit: string) => restartRouter(unit),
      // The Fix list (James, 3 Dec): each card's Continue. The board decides what to ask; these only carry it to
      // Tech Check's cos-fix-list, which checks the person (Owner or approved IT) before anything is read or written.
      fix: {
        read: () => readFixList(),
        refresh: () => askFreshReading(),
        release: (productId: string, unitNumber: string) => releaseHold(productId, unitNumber),
        log: (kind: string, key: string, unit: string, result: string, detail: Record<string, unknown>) => logContinue(kind, key, unit, result, detail),
        trackers: () => readTrackerUnits(),
        linkTrackers: (links: {productId: string; unitId: string; deviceId: string}[]) => linkTrackerUnits(links),
        // Unit swaps COS follows by itself, and what is still to change in mHelp (James, 1 Jan 2027).
        unitSwaps: () => readUnitSwaps(),
        logSwap: (old: string, nu: string, note: string) => logUnitSwap(old, nu, note),
        cancelSwap: (id: number) => cancelUnitSwap(id),
      },
      // Email a vendor from the unit card (James, 25 Nov): SIM cancellations and Eyeforce account changes.
      // The server keeps the templates, decides who may send which, and verifies the signed-in person's Gmail.
      // Email the customer from a down unit's card (James, 19 Dec 2026). The server decides who may send (Owner or approved IT).
      // Emails sent from Gmail show in Done so far once the Owner connects a mailbox read-only (James, 31 Dec 2026).
      mailWatch: {status: () => mailWatchStatus(), connect: (google: {client: string; email: string}) => mailWatchConnect(google)},
      customer: {preview: (product: string) => customerPreview(product), send: (product: string, fingerprint: string, id: string, google?: {client: string; email: string} | null) => customerSend(product, fingerprint, id, google), ready: () => customerGoogleReady(),
        recent: (product: string) => customerRecent(product)},
      vendor: managerHost() ? {
        templates: () => vendorTemplates(),
        preview: vendorPreview,
        send: vendorSend,
        recent: (unit: string) => vendorRecent(unit),
        check: () => vendorCheck(),
        verify: verifyVendorGmail,
        cameras: (unit: string) => vendorCameras(unit),
        form: (kind: string, values: Record<string, string>) => vendorForm(kind, values),
        account: vendorAccount,
        accountSet: vendorAccountSet,
        open: () => vendorOpen(),
        close: (id: string, note: string, eye: string) => vendorClose(id, note, eye),
      } : undefined,
      onScreen: (workspace: string, installationId?:number) => { window.location.hash = workspaceHash({workspace, jobId: '', detail: false, installationId}); },
      // The owner's manager view. The signed-in Tech Check app around this frame reads the trucks, inspections and
      // handoffs; the board only draws them. A sign-in with no manager view never gets an answer, and never a tab.
      manager: managerHost() ? {
        read: (fresh: boolean) => readManager(fresh, true),
        save: (techId: string, kit: TruckKit) => saveTruck(techId, kit),
        photo: (path: string) => managerPhoto(path),
        needs: () => readNeedSources(),
        shelf: (ask: ShelfAsk, changed: () => void) => openShelf(ask, changed),
        simAdd: (numbers: string[], carrier: string, note: string) => addSims(numbers, carrier, note),
        simMark: (sim: string, status: 'in_drawer' | 'bad' | 'deactivated' | 'removed', note: string) => markSim(sim, status, note),
        simRequire: (on: boolean) => requireSims(on),
        truckStandard: (type: TruckType, required: number) => setTruckStandard(type, required),
        truckExtraRemove: (extraId: string, reason: string) => removeTruckExtra(extraId, reason),
        open: (route: string) => openLegacy(route),
        known: (shown: boolean) => rememberManager(shown),
        wasKnown: () => managerKnown(),
      } : undefined,
      // IT's Shelf tab (James, 29 Dec 2026): the Tech Check page reads the shelf alone for an IT sign-in, and opens IT's own shelf.
      shelfOnly: managerHost() ? {
        read: (fresh: boolean) => readShelfOnly(fresh),
        photo: (path: string) => shelfPhoto(path),
        open: (ask: ShelfAsk, changed: () => void) => openShelf(ask, changed),
      } : undefined,
      // Text a tech (James, 30 Dec 2026). The server lets only the Owner and IT send.
      techText: managerHost() ? (o: TechTextOpen) => openTechText(o) : undefined,
      // Tech Check sends the owner here to the manager view, and Boards sends anyone here to the TV board.
      // Camera Health in the side menu opens the board's Cameras tab (James, 3 Dec 2026).
      startView: /^#camera-health\b/.test(window.location.hash) ? 'cams' : sdLinkTarget(window.location.search) ? 'sd' : takeBoardView(),
      startSdDay: sdLinkTarget(window.location.search),
      // The TV board is the board itself, drawn large. The app around the frame is told so it clears its own chrome,
      // and the session is held through a silent re-login the way the older TV display held it.
      onTv: (on: boolean) => {
        tvOn.current = on; showTv(on);
        // The older map on this page hands the window back when it loads, whenever that is. While the TV is up it is asked for again.
        window.clearInterval(tvKeep.current);
        if (on) tvKeep.current = window.setInterval(() => { if (tvOn.current) showTv(true); }, 3000);
      },
    });
    board.current = mounted;
    mounted.setSchedule(scheduleNow.current);
    // Camera Health and Fleet are the same board: the side menu's choice picks its tab while it is open.
    const followHash = () => { const hash = window.location.hash; if (/^#camera-health\b/.test(hash)) mounted.showView('cams'); else if (/^#fleet-dashboard\b/.test(hash)) mounted.showView(takeBoardView() || 'leaveCams'); };
    window.addEventListener('hashchange', followHash);
    if (vccHeld.current) mounted.setVcc(vccHeld.current);
    if (morningHeld.current) mounted.setMorning(morningHeld.current);
    if (swapsHeld.current) mounted.setSwaps(swapsHeld.current);
    if (reportsHeld.current) mounted.setReports(reportsHeld.current);
    // The board's own browser test reads the screen through this handle.
    Object.defineProperty(element, 'cosBoardRoot', {value: mounted.root, configurable: true});
    // Fleet keeps only the units from its own read. Read once more to learn whether this person may make hand fixes.
    void reread.current();
    ready.current?.();
    return () => { window.removeEventListener('hashchange', followHash); board.current = null; mounted.destroy(); window.clearInterval(tvKeep.current); if (tvOn.current) { tvOn.current = false; showTv(false); } };
  }, []);
  // While the board is up, a sign-in hiccup refreshes quietly instead of dropping it.
  useEffect(() => { setBoardSessionHold(true); return () => setBoardSessionHold(false); }, []);
  useEffect(() => { if (data) board.current?.update(data); }, [data]);
  useEffect(() => {
    receipt.current = data?.mhelp ? (fieldMap as any)?.uploadInventory ?? upload : null;
  }, [fieldMap, upload, data]);
  useEffect(() => { board.current?.setSchedule(schedule); }, [schedule]);
  // "Take me to the unit in COS" lands on the board's own unit card, not the older Fleet details drawer.
  useEffect(() => { if (unitAsked?.name) board.current?.openByName(unitAsked.name); }, [unitAsked?.n]);
  const vrmOpened = useRef<number | null>(null);
  useEffect(() => {
    if (!unitAsked?.installationId) { vrmOpened.current = null; return; }
    if (vrmOpened.current === unitAsked.installationId || !data || !power) return;
    if (board.current?.openByVrmInstallation(unitAsked.installationId)) {
      vrmOpened.current = unitAsked.installationId;
      onVrmCardOpened?.(unitAsked.installationId,true);
    } else if(data.mhelp?.complete) onVrmCardOpened?.(unitAsked.installationId,false);
  }, [data, power, unitAsked?.installationId]);
  // COS has a bar across the bottom of a phone. Tell the board how much room it takes, so its messages sit above it.
  useEffect(() => {
    const element = host.current, bar = document.querySelector('.operations-bottom-nav');
    if (!element) return;
    const measure = () => {
      const box = bar instanceof HTMLElement ? bar.getBoundingClientRect() : null;
      const shown = box && box.height > 0 && box.bottom >= window.innerHeight - 1;
      element.style.setProperty('--cos-board-clear', (shown ? Math.max(0, Math.round(window.innerHeight - box.top)) : 0) + 'px');
    };
    measure();
    window.addEventListener('resize', measure);
    const watch = bar && typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    if (bar) watch?.observe(bar);
    return () => { window.removeEventListener('resize', measure); watch?.disconnect(); };
  }, []);
  useEffect(() => { board.current?.setEdit(boardEditState(flags, locked)); }, [flags, locked]);
  // Fleet reads the camera feed once when it opens. When Fleet moves on to a
  // newer reading, read the feed again, or every unit would age into Unknown.
  const readAt = useRef(now);
  useEffect(() => {
    if (readAt.current === now) return;
    readAt.current = now;
    const timer = window.setTimeout(() => { void reread.current(); }, SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [now]);
  // The visible Owner / IT board already picks up the saved feed with its port
  // readings every minute. Keep the slower fallback for other states.
  useEffect(() => {
    if (boardEditState(flags, locked).can) return;
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void reread.current(); }, REREAD_MS);
    return () => window.clearInterval(timer);
  }, [flags?.canEdit, flags?.handEditsRead, locked]);
  return <><div ref={host} className='cos-board-host'/>
    {investigationHost && <Investigations host={investigationHost} open={investigationOpen}/>}</>;
}

