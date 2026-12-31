// The COS tray (James Martin, 31 Dec 2026: "i would like my tabs to be in a tray at the top so i dont hsve to go to
// more"). This file is the list of tools and the pins, pure: no reads, no React. The pins are kept on the device
// only (localStorage), because which tabs a person wants is a convenience of that phone or computer, not a record.
import {workspaceLabel} from './workspaceNavigation';

export type TrayIcon = 'home' | 'fleet' | 'check' | 'jobs' | 'cal' | 'router' | 'power' | 'text' | 'team' | 'eye' | 'list' | 'doc' | 'bell' | 'sim' | 'shield'
  | 'pulse' | 'plus' | 'boards' | 'camera' | 'box' | 'clock' | 'swap' | 'star' | 'gauge';
/** A workspace opens a COS screen. An action opens something that is not a screen of this app (Ask Vision, the Watchful setup check). */
export type TrayTool = {key: string; label: string; short: string; icon: TrayIcon; action?: 'vision' | 'watchful' | 'timing'};
export type TrayGroup = {label: string; items: TrayTool[]; folded?: boolean};

const t = (key: string, icon: TrayIcon, short?: string, label?: string, action?: TrayTool['action']): TrayTool =>
  ({key, icon, label: label ?? (key === 'Units On Hand' ? 'Shop inventory' : workspaceLabel(key)), short: short ?? label ?? workspaceLabel(key), ...(action ? {action} : {})});

/** Home is the manager view. It is always the first tab and cannot be taken out. */
export const HOME = 'Home';
export const TRAY_GROUPS: TrayGroup[] = [
  {label: 'Every day', items: [t(HOME, 'home', 'Home', 'Home (manager view)'), t('Fleet Dashboard', 'fleet', 'Fleet', 'Fleet board'), t('Tech Check', 'check', 'Tech Check', 'Tech Check'),
    t('Team', 'team'), t('Daily Board', 'boards', 'Boards', 'TV boards'), t('Ask Vision', 'eye', 'Vision', 'Ask Vision', 'vision')]},
  {label: 'Office', items: [t('Work Desk', 'jobs', 'Jobs'), t('Holidays', 'cal', 'Holidays'), t('Text customers', 'text', 'Text'), t('New install', 'plus')]},
  {label: 'Equipment', items: [t('InHand Routers', 'router', 'Routers'), t('Victron VRM', 'power', 'Power'), t('Camera Health', 'camera', 'Cameras'), t('Unit Tracker', 'list', 'Tracker'),
    t('Idle SIMs', 'sim'), t('Watchful setup check', 'shield', 'Watchful', 'Watchful setup check', 'watchful')]},
  {label: 'Reports', items: [t('Owner Report', 'doc'), t('Alarm Report', 'bell'), t('COS Health', 'pulse')]},
  {label: 'Older screens', folded: true, items: [t('Needs You', 'star'), t('Units On Hand', 'box'), t('Equipment', 'box'), t('Today', 'clock'), t('Handoffs', 'swap'), t('Owner Review', 'star')]},
  {label: 'This device', folded: true, items: [t('Load timing', 'gauge', 'Timing', 'Load timing', 'timing')]},
];
export const TRAY_TOOLS: TrayTool[] = TRAY_GROUPS.flatMap(g => g.items);
const BY_KEY = new Map(TRAY_TOOLS.map(x => [x.key, x]));
export const trayTool = (key: string): TrayTool | undefined => BY_KEY.get(key);

export const DEFAULT_PINS: readonly string[] = [HOME, 'Fleet Dashboard', 'Tech Check', 'Work Desk', 'Holidays', 'InHand Routers', 'Victron VRM', 'Text customers', 'Team'];
export const MAX_PINS = 12;
export const PINS_KEY = 'cos.tray.pins.v1';

/** Whatever was saved, made safe: known tools only, each once, Home first, at most twelve. */
export function cleanPins(value: unknown): string[] {
  const list = Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string' && BY_KEY.has(x) && BY_KEY.get(x)!.action !== 'timing') : [...DEFAULT_PINS];
  const once = [...new Set([HOME, ...list])];
  return once.slice(0, MAX_PINS);
}
export function readPins(store: Pick<Storage, 'getItem'> | null = safeStore()): string[] {
  try { const raw = store?.getItem(PINS_KEY); return cleanPins(raw ? JSON.parse(raw) : null); } catch { return cleanPins(null); }
}
export function savePins(pins: string[], store: Pick<Storage, 'setItem'> | null = safeStore()): string[] {
  const clean = cleanPins(pins);
  try { store?.setItem(PINS_KEY, JSON.stringify(clean)); } catch { /* a device that cannot keep it still works this visit */ }
  return clean;
}
function safeStore(): Storage | null { try { return window.localStorage; } catch { return null; } }

/** Pin a tool, or take it out. Home stays. Says why when the tray is full. */
export function togglePin(pins: string[], key: string): {pins: string[]; note: string} {
  if (key === HOME || !BY_KEY.has(key)) return {pins, note: ''};
  if (pins.includes(key)) return {pins: pins.filter(x => x !== key), note: ''};
  if (pins.length >= MAX_PINS) return {pins, note: 'The tray holds ' + MAX_PINS + ' tabs. Take one out first.'};
  return {pins: [...pins, key], note: ''};
}

/** What this sign-in may see: a screen it may not open, or the tracker and power where it has none, is left out. */
export type TrayMay = {tracker: boolean; power: boolean};
/** As the Owner's menus were before the tray: every tool was listed in More (the Unit Tracker only where the sign-in has it),
 * and Victron Power was on the bar only for a sign-in that may read Victron. Each page still decides what it shows. */
export function mayUse(tool: TrayTool, may: TrayMay, asTab = false): boolean {
  if (tool.action) return true;
  if (tool.key === 'Unit Tracker' && !may.tracker) return false;
  if (tool.key === 'Victron VRM' && asTab && !may.power) return false;
  return true;
}
/** The tabs in the tray, in the person's order. The screen they are on is added at the end when it is not pinned, so they always see where they are. */
export function trayTabs(pins: string[], may: TrayMay, active: string): (TrayTool & {here: boolean; pinned: boolean})[] {
  const tabs = pins.map(trayTool).filter((x): x is TrayTool => !!x && mayUse(x, may, true)).map(x => ({...x, here: x.key === active, pinned: true}));
  const on = trayTool(active);
  if (on && !on.action && !tabs.some(x => x.key === active)) tabs.push({...on, here: true, pinned: false});
  return tabs;
}
/** The All tools list, narrowed by what was typed. */
export function trayGroups(may: TrayMay, query = ''): TrayGroup[] {
  const q = query.trim().toLowerCase();
  return TRAY_GROUPS.map(g => ({...g, items: g.items.filter(x => mayUse(x, may) && (!q || x.label.toLowerCase().includes(q) || x.short.toLowerCase().includes(q) || x.key.toLowerCase().includes(q)))}))
    .filter(g => g.items.length);
}

// The number on the Home tab: how many things need a person. Home fills it when it reads; other screens show the last one.
let homeCount: number | null = null;
const heard = new Set<() => void>();
export const noteHomeCount = (n: number | null): void => { if (homeCount === n) return; homeCount = n; heard.forEach(f => f()); };
export const lastHomeCount = (): number | null => homeCount;
export const onHomeCount = (f: () => void): (() => void) => { heard.add(f); return () => { heard.delete(f); }; };
