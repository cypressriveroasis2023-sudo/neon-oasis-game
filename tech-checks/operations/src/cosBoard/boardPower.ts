import {readVrmFleetConfig} from '../../../supabase/functions/cos-operations-pages/vrm';
import {canonicalCameraUnit} from '../fieldCameraHealth';
import {readDashboardPower, unitTileSummary, chargeReadings, readingIsFresh, selectReading, type TileTone} from '../vrmReadOnlyModel';
import {cloudyWarning, outlookLine, type OutlookDay} from '../vrmWeather';
import {mpptFlags, mpptLine, type Mppt, type HeliosExtra} from '../vrmMppt';
import {diagnosticSpec, type BatteryDiagnostic} from '../../../supabase/functions/_shared/vrmBatteryDiagnostics';
import {DD3_BATTERY_WH, batteryHealth, healthLabel, healthTrend, HEALTH_WARN, historyFlags, overnightLow, systemLead, tonightBasis, tonightForecast, tonightHeadline, tonightSteps, withoutSun, type HistoryPoint} from '../vrmHistory';

/** One Helios unit's Victron reading as the COS Board draws it.
 * b = battery %, w = solar W, v = battery volts, t = reading time in seconds (0 = none), q = tone,
 * f = charging/draining now (with watts), al = Victron's own alarm ("Low voltage", level 1 warning / 2 alarm),
 * ls = when the installation last sent Victron anything, in seconds (0 = never). */
export type BoardPower = {b: number | null; w: number | null; v: number | null; t: number; q: Exclude<TileTone, 'unavailable'> | 'off';
  installationId?: number; unitName?: string;
  sources?: {label?:string;source:string;instance:number;value:number;at:number;fresh:boolean;primary:boolean}[];
  difference?: number;
  // Each separately timed meter is reported as supplied; signed watts are net battery charging/discharging.
  meters?: {label:string;value:number;unit:string;source:string;instance:number;at:number;fresh:boolean}[];
  eta?: {to50:number;to100:number;net:number;at:number};
  diagnostics?: BatteryDiagnostic[];
  temp?: {value:number;at:number};
  f?: {s: 'charging' | 'draining' | 'idle'; w: number | null}; al?: {k: string; l: 1 | 2}; ls: number;
  /** From saved history, when it has been read: last night's lowest battery %, and plain-language flags. */
  nl?: number; hf?: string[];
  /** Tonight's estimate (5 PM to 7 AM): verdict, one-line headline, why, and steps for a tech. */
  tn?: {v: 'ok' | 'tight' | 'low' | 'charging'; h: string; b: string; s: string[]};
  /** Sun for the next two days at this unit's site ("☀ Today · ☁ Tomorrow"), and a warning when gray days meet a low battery. */
  sk?: {o: string; w?: string};
  /** Solar charger (MPPT): what the panels made, and any charger or panel trouble. Only while the charger is reporting. */
  mp?: {l: string; w?: string[]};
  /** Days on the battery alone with no sun: from now, and from full (GAGO DD3, the unit's real all-day use). */
  ds?: {n: number; f: number};
  /** Battery health: label (100%+ / 76%), what it holds in kWh, nights measured, and whether it is wearing out. */
  bh?: {l: string; k: number; n: number; w: boolean}};

const seconds = (value?: string) => {
  const time = value ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? Math.round(time / 1000) : 0;
};

/**
 * Victron power by exact Helios number, from the same saved fleet reading the Victron Power page shows.
 * Only HELIOS names are matched. Two installations with the same number match nothing rather than a guess.
 * Separate batteries are never averaged: the system reading wins, otherwise the lowest single monitor.
 */
export function boardPowerByUnit(fleetData: unknown, now: number, history?: ReadonlyMap<number, HistoryPoint[]> | null, weather?: ReadonlyMap<string, OutlookDay[]> | null, mppt?: ReadonlyMap<number, Mppt> | null, healthNights?: ReadonlyMap<number, [string, number][]> | null, extras?: ReadonlyMap<number,HeliosExtra> | null): Map<string, BoardPower> {
  const out = new Map<string, BoardPower>();
  let items: ReturnType<typeof readVrmFleetConfig>['items'];
  try { items = readVrmFleetConfig(fleetData).items; } catch { return out; }
  const rows = readDashboardPower((fleetData as {power?: unknown} | null)?.power, items).rows;
  const seen = new Map<string, number>();
  for (const item of items) {
    const key = canonicalCameraUnit(item.name);
    if (key?.startsWith('HELIOS|')) seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  for (const item of items) {
    const key = canonicalCameraUnit(item.name);
    if (!key?.startsWith('HELIOS|') || seen.get(key) !== 1) continue;
    const tile = unitTileSummary(item, rows, now);
    const row = rows.find(r => r.installationId === item.installationId && r.name === item.name);
    const volts = row?.measurements?.find(m => m.metric === 'battery_voltage' && m.source === tile.soc?.source && m.instance === tile.soc?.instance)
      ?? row?.measurements?.find(m => m.metric === 'battery_voltage');
    const charges=chargeReadings(row,now);
    const current=charges.filter(m=>readingIsFresh(m,now));
    const difference=current.length>=2?Math.max(...current.map(m=>m.value))-Math.min(...current.map(m=>m.value)):0;
    const meters=([['solar_power','Solar input'],['battery_power','Net battery power'],['battery_current','Battery current'],['battery_voltage','Battery voltage'],['load_power','DC load']] as const).flatMap(([metric,label])=>{
      const m=selectReading(row,metric,now); return m?[{label,value:m.value,unit:m.unit,source:m.source,instance:m.instance,at:seconds(m.observedAt),fresh:!row?.errorCode&&item.available!==false&&readingIsFresh(m,now)}]:[];
    });
    const system=current.find(m=>m.source==='system'), net=row?.measurements?.find(m=>m.metric==='battery_power'&&m.source==='system'&&m.instance===system?.instance&&readingIsFresh(m,now));
    const sameTime=system&&net&&Math.abs(Date.parse(system.observedAt)-Date.parse(net.observedAt))<=10*60_000;
    const eta=tile.fresh&&sameTime&&net.value>=3?{to50:Math.max(0,50-system.value)*DD3_BATTERY_WH/100/net.value,to100:Math.max(0,100-system.value)*DD3_BATTERY_WH/100/net.value,net:net.value,at:seconds(net.observedAt)}:undefined;
    const extra=extras?.get(item.installationId);
    out.set(key, {
      installationId:item.installationId,unitName:item.name,
      ...(charges.length?{sources:charges.map(m=>({source:m.source,instance:m.instance,...(m.source==='battery'&&extra?.batteryDiagnostics?.some(d=>d.instance===m.instance&&(d.path==='/System/NrOfModulesOnline'||d.path==='/System/NrOfModulesOffline')&&now-d.at*1000<=45*60*1000)?{label:'BMS / battery monitor #'+m.instance}:{}),value:m.value,at:seconds(m.observedAt),fresh:!row?.errorCode&&item.available!==false&&readingIsFresh(m,now),primary:m===tile.soc||Boolean(tile.soc&&m.source===tile.soc.source&&m.instance===tile.soc.instance)}))}:{}),
      ...(difference>10&&!row?.errorCode&&item.available!==false?{difference}:{}),
      ...(meters.length?{meters}:{}),...(eta?{eta}:{}),
      ...(extra?.batteryDiagnostics?{diagnostics:extra.batteryDiagnostics}:{}),
      ...(extra?.batteryTemp!=null&&extra.batteryTempAt!=null?{temp:{value:extra.batteryTemp,at:extra.batteryTempAt}}:{}),
      b: tile.soc ? Math.round(tile.soc.value) : null,
      w: tile.solar ? Math.round(tile.solar.value) : null,
      v: volts ? Math.round(volts.value * 10) / 10 : null,
      t: seconds(tile.soc?.observedAt ?? tile.solar?.observedAt),
      q: tile.tone === 'unavailable' ? 'off' : tile.tone,
      ...(tile.flow ? {f: {s: tile.flow.state, w: tile.flow.watts}} : {}),
      ...(tile.alarms[0] ? {al: {k: tile.alarms[0].kind, l: tile.alarms[0].level}} : {}),
      ls: seconds(tile.lastSeen),
      ...((points => {
        if (!points?.length) return {};
        const night = overnightLow(points, now), flags = historyFlags(points, now).map(f => f.line);
        const t = tile.fresh ? tonightForecast(points, now, systemLead(points, now)) : null;
        return {...(night ? {nl: night.low} : {}), ...(flags.length ? {hf: flags} : {}),
          ...(t ? {tn: {v: t.verdict, h: tonightHeadline(t), b: tonightBasis(t), s: tonightSteps(t)}} : {})};
      })(history?.get(item.installationId))),
      ...((o => {
        if (!o?.length) return {};
        const w = tile.fresh && tile.soc ? cloudyWarning(o, tile.soc.value) : null;
        return {sk: {o: outlookLine(o), ...(w ? {w} : {})}};
      })(weather?.get(key))),
      ...((points => {
        const d = tile.fresh ? withoutSun(points, now) : null;
        const h = healthTrend(healthNights?.get(item.installationId), now) ?? batteryHealth(points, now);
        return {...(d ? {ds: {n: d.fromNow, f: d.full}} : {}),
          ...(h ? {bh: {l: healthLabel(h), k: Math.round(h.capacityWh / 100) / 10, n: h.nights, w: h.health < HEALTH_WARN && h.nights >= 2}} : {})};
      })(history?.get(item.installationId))),
      ...((m => {
        const l = mpptLine(m, now);
        if (!l) return {};
        const w = mpptFlags(m, now).map(f => f.line);
        return {mp: {l, ...(w.length ? {w} : {})}};
      })(mppt?.get(item.installationId))),
    });
  }
  return out;
}

export function batteryDiagnosticText(r:BatteryDiagnostic):string {
  const spec=diagnosticSpec(r.service,r.path);
  if(!spec)return '';
  const value=spec.unit==='s'?Math.round(r.value/3600*10)/10+' h':`${Math.round(r.value*1000)/1000}${spec.unit?' '+spec.unit:''}`;
  return `${spec.label} · ${value} (${r.service} #${r.instance})`;
}
export function chargeDuration(hours:number):string {
  if(hours===0)return 'Reached';
  const minutes=Math.ceil(hours*60);
  return minutes<60?`${minutes} min`:`${Math.floor(minutes/60)}h ${minutes%60}m`;
}
/** The fold line under Power. A stale, missing or off reading never prints a battery percent or solar watts.
 * It does keep the last-connected time the old wording showed. */
export function powerFoldLine(p: {q?: string; b?: number | null; w?: number | null; ls?: number} | null | undefined, now = Date.now()): string {
  if (!p) return 'No Victron reading';
  const connected = p.ls ? ' · last connected ' + new Intl.DateTimeFormat('en-US', (now - p.ls * 1000 < 6 * 864e5)
    ? {weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago'}
    : {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago'}).format(new Date(p.ls * 1000)) : '';
  if (p.q === 'off') return 'Victron: not in the latest sync' + connected;
  if (p.q === 'stale' || p.q === 'none') return 'No current Victron reading' + connected;
  if (typeof p.b === 'number') return 'Battery ' + p.b + '%' + (typeof p.w === 'number' ? ' · ' + p.w + ' W solar' : '');
  return 'No Victron reading';
}
/** Battery health on the unit card. No saved night recent enough is the word Unknown, never a percent. */
export function batteryHealthText(bh: BoardPower['bh'] | null | undefined): string {
  if (!bh || typeof bh.k !== 'number' || !Number.isFinite(bh.k)) return 'Unknown';
  return bh.l + ' · ' + bh.k.toFixed(1) + ' kWh';
}

export function boardPowerFor(power: Map<string, BoardPower> | null | undefined, unitName: string): BoardPower | undefined {
  if (!power) return undefined;
  const key = canonicalCameraUnit(unitName);
  return key ? power.get(key) : undefined;
}
