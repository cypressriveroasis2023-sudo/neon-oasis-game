/** Display metadata only. Canonical routes and authorization remain in App. */
export const approvedPrimaryAreas = [
  {workspace:'Fleet Dashboard', label:'Fleet', icon:'fleet'},
  {workspace:'Daily Board', label:'Boards', icon:'boards'},
  {workspace:'Tech Check', label:'Tech Check', icon:'checks'},
  {workspace:'Team', label:'Team', icon:'team'},
  {workspace:'Operations', label:'More', icon:'more'},
] as const;
export type ApprovedIcon = typeof approvedPrimaryAreas[number]['icon'] | 'power' | 'vision';
/** The phone bar's Victron button (6 Dec 2026). Not a main area: the desktop sidebar has it as an Owner shortcut. */
export const approvedPowerArea = {workspace:'Victron VRM', label:'Power', icon:'power'} as const;
/** Ask Vision button (18 Dec 2026, James: "center of COS"). Opens the full Ask Vision page, not an app route.
 *  Workspace key 'Ask Vision' deliberately avoids the retired CRM 'Vision' module key. */
export const approvedVisionArea = {workspace:'Ask Vision', label:'Vision', icon:'vision'} as const;

const fleetAreas = new Set(['Fleet Dashboard','Camera Health','Unit Tracker','Units On Hand','InHand Routers','Victron VRM','Equipment']);
export function approvedArea(workspace:string):string {
  if(fleetAreas.has(workspace))return 'Fleet Dashboard';
  if(workspace==='Daily Board')return 'Daily Board';
  if(workspace==='Tech Check'||workspace==='Handoffs')return 'Tech Check';
  if(workspace==='Team')return 'Team';
  return 'Operations';
}
/** The Owner's equipment shortcuts, which sit in the desktop sidebar under the main areas (OwnerEquipmentShortcuts). */
export const ownerShortcutWorkspaces:readonly string[] = ['Camera Health','InHand Routers','Victron VRM','Unit Tracker'];
/**
 * Which main area is lit. In the desktop sidebar a screen that has its own shortcut lights only that shortcut, so Fleet
 * is not lit at the same time (James, 3 Dec 2026: only the screen you are on). The phone bar has no shortcuts, so
 * there Fleet still stands for them.
 */
export function approvedSelectedArea(workspace:string, withShortcuts:boolean):string {
  if(withShortcuts&&ownerShortcutWorkspaces.includes(workspace))return '';
  return approvedArea(workspace);
}
export function approvedWorkspaceLabel(workspace:string, fallback=workspace):string {
  return approvedPrimaryAreas.find(area=>area.workspace===workspace)?.label || fallback;
}

// These are the original workspace keys, not replacement pages or data sources.
// The tools in daily use come first and stand open. The older screens are kept, folded below them and found by search.
export const approvedToolGroups = [
  // Holiday calendar (20 Dec 2026, James: "an area with a calendar where we can set holidays through out the year").
  // Needs you (23 Dec 2026, James: "let's do all upgrades"): one list of everything waiting on the owner. Then Jobs and POs (same day: IT jobs on the phone and PO requests). Both last here so the tools before them keep their places.
  {label:'In use', items:['Watchful setup check','Holidays','Unit Tracker','InHand Routers','Victron VRM','Needs You','Work Desk','Owner Report','Alarm Report','Idle SIMs','New install','Text customers','COS Health','Scheduled dispatch']},
  {label:'Older screens', items:['Camera Health','Units On Hand','Equipment','Today','Handoffs','Owner Review']},
] as const;
export function visibleApprovedTools(items:readonly string[],trackerVisible:boolean):string[] {
  return items.filter(workspace=>workspace!=='Unit Tracker'||trackerVisible);
}
