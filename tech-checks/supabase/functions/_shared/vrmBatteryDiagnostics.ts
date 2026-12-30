// Bounded provider diagnostics already observed in Helios VRM records; no extra requests or device writes.
export const BATTERY_DIAGNOSTIC_PATHS = {
  'battery /System/NrOfModulesOnline': {label:'Battery modules online',min:0,max:1000,integer:true,unit:''},
  'battery /System/NrOfModulesOffline': {label:'Battery modules offline',min:0,max:1000,integer:true,unit:''},
  'bms /System/MinCellVoltage': {label:'Minimum cell voltage',min:0,max:6,integer:false,unit:'V'},
  'bms /System/MaxCellVoltage': {label:'Maximum cell voltage',min:0,max:6,integer:false,unit:'V'},
  'battery /History/DeepestDischarge': {label:'Deepest recorded discharge',min:-100000,max:100000,integer:false,unit:'Ah'},
  'battery /History/TimeSinceLastFullCharge': {label:'Time since last full charge',min:0,max:100000000,integer:false,unit:'s'},
} as const;
type Key=keyof typeof BATTERY_DIAGNOSTIC_PATHS;
export type BatteryDiagnostic = {service:string; instance:number; path:string; value:number; at:number};
export const diagnosticSpec=(service:string,path:string)=>BATTERY_DIAGNOSTIC_PATHS[(service+' '+path) as Key];
export function diagnosticValueValid(service:string,path:string,value:unknown):value is number {
  const spec=diagnosticSpec(service,path);
  return !!spec && typeof value==='number' && Number.isFinite(value) && value>=spec.min && value<=spec.max && (!spec.integer || Number.isSafeInteger(value));
}
// Undefined means the deployed reader predates this feature; an invalid supplied list fails closed.
export function parseBatteryDiagnostics(value:unknown,now:number):BatteryDiagnostic[]|undefined {
  if(value===undefined)return undefined;
  if(!Array.isArray(value)||value.length>60)throw Error('Battery diagnostics invalid');
  const seen=new Set<string>();
  return value.map(d=>{
    if(!d||typeof d.service!=='string'||typeof d.path!=='string'||!Number.isSafeInteger(d.instance)||d.instance<0||d.instance>1000||!Number.isSafeInteger(d.at)||d.at<946684800||d.at>now/1000+300||!diagnosticValueValid(d.service,d.path,d.value))throw Error('Battery diagnostic invalid');
    const key=d.service+'|'+d.instance+'|'+d.path;if(seen.has(key))throw Error('Duplicate battery diagnostic');seen.add(key);
    return {service:d.service,instance:d.instance,path:d.path,value:d.value,at:d.at};
  });
}
