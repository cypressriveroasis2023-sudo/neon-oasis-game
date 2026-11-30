/** Display metadata only. Canonical routes and authorization remain in App. */
export const approvedPrimaryAreas = [
  {workspace:'Fleet Dashboard', label:'Fleet', icon:'fleet'},
  {workspace:'Daily Board', label:'Boards', icon:'boards'},
  {workspace:'Tech Check', label:'Tech Check', icon:'checks'},
  {workspace:'Team', label:'Team', icon:'team'},
  {workspace:'Operations', label:'More', icon:'more'},
] as const;
export type ApprovedIcon = typeof approvedPrimaryAreas[number]['icon'];

const fleetAreas = new Set(['Fleet Dashboard','Camera Health','Unit Tracker','Units On Hand','InHand Routers','Victron VRM','Equipment']);
export function approvedArea(workspace:string):string {
  if(fleetAreas.has(workspace))return 'Fleet Dashboard';
  if(workspace==='Daily Board')return 'Daily Board';
  if(workspace==='Tech Check'||workspace==='Handoffs')return 'Tech Check';
  if(workspace==='Team')return 'Team';
  return 'Operations';
}
export function approvedWorkspaceLabel(workspace:string, fallback=workspace):string {
  return approvedPrimaryAreas.find(area=>area.workspace===workspace)?.label || fallback;
}

// These are the original workspace keys, not replacement pages or data sources.
// The tools in daily use come first and stand open. The older screens are kept, folded below them and found by search.
export const approvedToolGroups = [
  {label:'In use', items:['Watchful setup check','Unit Tracker','InHand Routers','Victron VRM']},
  {label:'Older screens', items:['Camera Health','Units On Hand','Equipment','Today','Handoffs','Owner Review']},
] as const;
export function visibleApprovedTools(items:readonly string[],trackerVisible:boolean):string[] {
  return items.filter(workspace=>workspace!=='Unit Tracker'||trackerVisible);
}
