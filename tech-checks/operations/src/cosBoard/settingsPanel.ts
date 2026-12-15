// Display names and search hints for the settings reader. Never derive device support from a label.
// Shorten the unit prefix only when the channel suffix is unambiguous.
// Dual-view PTZ cameras share one device and must keep both channel numbers.
export function cameraButtonLabel(name:string) {
  const m = /\b(PTZ\s+)?Cam(?:era)?\s*0*(\d+)(?:\s*&\s*(?:Cam(?:era)?\s*)?0*(\d+))?\s*$/i.exec(name);
  if (!m || /\b(?:PTZ|Cam(?:era)?\s*\d+)\b/i.test(name.slice(0, m.index))) return name;
  return (m[1] ? 'PTZ ' : 'Cam ') + m[2] + (m[3] ? ' & ' + m[3] : '');
}

export const settingGroups: Record<string, [string,string,string]> = {
  Motion: ['eye', '#8abaff', 'Detection, zones and schedule'],
  'Intrusion (Watchful)': ['lock', '#c5acff', 'Areas, schedule, light and sound'],
  'Other detection': ['person', '#85ddce', 'People, vehicles, sound and tamper'],
  'Sound and light': ['bell', '#f2c14e', 'Volume, microphone and voice clips'],
  Arming: ['cal', '#ffad8a', 'When to pause alarm actions'],
  Picture: ['cam', '#8abaff', 'Color, night vision and privacy masks'],
  'Video and recording': ['clip', '#85ddce', 'Streams and storage'],
  About: ['chip', '#b8c4d8', 'Power, runtime and clock'],
};
const aliases: Record<string,string> = {
  intrusionPlan: 'intrusion camera hours week',
  intrusionLink: 'warning siren alarms strobe lights sound schedules flash speaker voice warnings',
  intrusionAreas: 'zones draw mask polygon people', motionAreas: 'zones draw mask rectangle',
  motionGrid: 'zones mask sensitivity', hybridAreas: 'zones draw mask human',
  motionLink: 'lights sound warning siren alarms schedules', hybrid: 'people human car',
  privacy: 'hide block zones', video:'quality resolution bitrate fps', storage:'sd card',
  exposure: 'night vision', clips: 'audio warnings', mic: 'audio', speaker: 'audio',
};
export function settingMatches(search:string, page:{key:string;label:string;group:string}, fields:string) {
  const haystack = [page.group,page.label,aliases[page.key],fields].join(' ').toLowerCase();
  return search.toLowerCase().trim().split(/\s+/).every(term => haystack.includes(term));
}

// Format the camera's wall clock without applying the operator's time zone.
export function cameraPeriod(begin: string, end: string) {
  const midnight = end === '23:59:59' || end === '24:00:00';
  if (begin === '00:00:00' && midnight) return 'All day';
  const time = (t: string) => {
    const h = Number(t.slice(0, 2));
    return (h % 12 || 12) + t.slice(2, t.endsWith(':00') ? 5 : 8) + (h < 12 ? ' AM' : ' PM');
  };
  return time(begin) + ' – ' + (midnight ? 'midnight' : time(end));
}

export const SETTINGS_PANEL_CSS = `
#cardCamSet .desk-body{container:settings / inline-size;overflow-wrap:anywhere;line-height:1.4}
#cardCamSet [hidden]{display:none!important}
#cardCamSet :is(button,input,summary,select,textarea):focus-visible{outline:2px solid #f2c14e;outline-offset:2px}
#cardCamSet .dk-cams{grid-template-columns:repeat(auto-fit,minmax(95px,1fr));gap:6px;margin-bottom:10px}
#cardCamSet .dk-cam{border-radius:10px;justify-content:center;min-height:44px;padding:9px;cursor:pointer}
#cardCamSet .dk-cam .fi{display:none}
#cardCamSet .dk-go,#cardCamSet .cs-x{min-height:42px;line-height:1.25;font-size:14px;font-weight:700;white-space:normal;padding:9px 13px;cursor:pointer}
#cardCamSet button:disabled{opacity:.55;cursor:default}
#cardCamSet .cs-head{display:block;border-radius:14px;padding:14px 15px;background:#131b27;border:1px solid #303d50;margin:0 0 12px}
#cardCamSet .cs-line{display:flex;align-items:center;gap:8px 12px;justify-content:space-between;flex-wrap:wrap}
#cardCamSet .cs-head b{font-size:17px;line-height:1.24;color:#f6f8fd}
#cardCamSet .cs-head .cs-line>div{flex:1 1 132px}
#cardCamSet .cs-head span{display:block;color:#b8c7dc;opacity:1;margin-top:3px}
#cardCamSet .cs-head .cs-health{font-weight:750;color:#7fdfbd;font-size:15px}
#cardCamSet .cs-head .cs-health.pending{color:#ffda83}
#cardCamSet progress{display:block;appearance:none;border:0;border-radius:6px;overflow:hidden;width:100%;height:6px;margin:12px 0 8px;background:#344056;accent-color:#50cea1}
#cardCamSet progress::-webkit-progress-bar{background:#344056}
#cardCamSet progress::-webkit-progress-value{background:#50cea1;border-radius:6px}
#cardCamSet .cs-working{padding:12px;background:#1a2232;border-radius:12px;margin-bottom:12px;color:#e3eaf6;font-weight:650}
#cardCamSet .cs-working progress{margin-bottom:0}
#cardCamSet .cs-working progress::-webkit-progress-value{background:#9bc3ff}
#cardCamSet .cs-checked{font-size:13px;margin:6px 0 0;color:#b8c7dc}
#cardCamSet .cs-find{display:flex;align-items:center;gap:9px;margin:0 0 12px}
#cardCamSet .cs-find label{display:flex;flex:1;align-items:center;min-width:0;border-radius:10px;border:1px solid #45536a;background:#0b101a;padding:0 10px}
#cardCamSet .cs-find label:focus-within{border-color:#f2c14e}
#cardCamSet .cs-find input{padding:10px 6px;min-width:0;min-height:44px;width:100%;font-size:16px;background:none;color:white;border:0;outline:none}
#cardCamSet .cs-find input::placeholder{color:#a8b6cb}
#cardCamSet .cs-find .fi{background:none;border:0;color:#a8b6cb;box-shadow:none;width:22px;height:22px}
#cardCamSet .cs-find [aria-pressed=true]{background:#ffdf91;color:#17140c}
#cardCamSet .cs-grp{background:#121925;border:1px solid #2e3949;margin-bottom:8px;border-radius:13px}
#cardCamSet .cs-grp[open]{border-color:#52647d}
#cardCamSet .cs-grp>summary{display:grid;grid-template-columns:36px minmax(0,1fr) auto 10px;align-items:center;gap:11px;padding:13px;font-size:16px;line-height:1.25;color:#f3f6fc}
#cardCamSet .cs-grp>summary .fi{width:36px;height:36px;border-radius:10px}
#cardCamSet .cs-grp>summary small{display:block;font-weight:500;font-size:13px;margin-top:4px;color:#b3c2d7;opacity:1}
#cardCamSet .cs-grp>summary::after{content:'';display:block;width:7px;height:7px;border:solid #b8c4d4;border-width:0 2px 2px 0;transform:rotate(-45deg)}
#cardCamSet .cs-grp[open]>summary::after{transform:rotate(45deg)}
#cardCamSet .cs-grp>summary .cs-count{font-size:13px;color:#83e4c1;white-space:nowrap;font-variant-numeric:tabular-nums}
#cardCamSet .cs-grp>summary .pending{color:#ffda83}
#cardCamSet .cs-missing{padding:13px 0;border-top:1px solid #334055;font-size:15px}
#cardCamSet .cs-missing small{color:#ffda83;display:block;margin-top:3px;font-size:13px}
#cardCamSet .cs-missing small.unsupported{color:#b3c2d7}
#cardCamSet .cs-hours{margin:0 0 12px;padding:12px;background:#0d141f;border-radius:10px;border:1px solid #344257;font-size:14px;color:#eff4ff}
#cardCamSet .cs-hours small,#cardCamSet .cs-hours time{display:block;font-size:13px;color:#bacbe0;margin-top:3px}
#cardCamSet .cs-hours dl{margin:10px 0 0;font-variant-numeric:tabular-nums}
#cardCamSet .cs-hours dl>div{display:grid;grid-template-columns:36px minmax(0,1fr);gap:6px;padding:6px 0;border-top:1px solid #283548}
#cardCamSet .cs-hours dt{color:#c5acff;font-weight:700}
#cardCamSet .cs-hours dd{margin:0;text-align:right}
#cardCamSet .cs-hours dd span{display:block}
#cardCamSet .cs-page{padding:14px 0;border-top:1px solid #334055}
#cardCamSet .cs-page:last-child{padding-bottom:0}
#cardCamSet .cs-page h5{font-size:16px;color:#f6f8ff;line-height:1.35}
#cardCamSet .cs-page .note{font-size:13px;color:#c0cde1;margin:6px 0 10px;line-height:1.45}
#cardCamSet .cs-sub{margin:10px 0;padding:10px 12px;border-radius:10px;border:1px solid #334055;background:#0d131e}
#cardCamSet .cs-sub .cs-sub{padding:5px 0 5px 9px;border-width:0 0 0 2px;border-radius:0}
#cardCamSet .cs-f{font-weight:550;line-height:1.3;margin:8px 0;min-height:38px;font-size:15px}
#cardCamSet .cs-f>span{opacity:1;color:#dce6f5}
#cardCamSet .cs-f:has(.cs-sw){display:flex;justify-content:space-between;cursor:pointer}
#cardCamSet .cs-f input:not([type=range]),#cardCamSet .cs-f select{font-size:16px;min-height:40px}
#cardCamSet .cs-sw{margin-right:1px;background:#465570}
#cardCamSet .cs-sw[aria-checked=true]{background:#18af85}
#cardCamSet .cs-rng output{background:#253249;color:#fff;padding:6px;text-align:center;border-radius:7px}
#cardCamSet .cs-rng input{height:32px}
#cardCamSet .cs-adv>summary,#cardCamSet .cs-history>summary{font-size:14px;font-weight:600;color:#b8cae3;opacity:1;cursor:pointer;padding:9px 0;margin:2px 0}
#cardCamSet .cs-plan{padding:9px}
#cardCamSet .cs-slot .cs-x{padding:6px 8px}
#cardCamSet .cs-day{padding:6px 0;border-top:1px solid #343c48}
#cardCamSet .cs-day>b{font-size:15px}
#cardCamSet .cs-slot input{min-width:0;max-width:100%;min-height:39px}
#cardCamSet .cs-page .cs-stamp{font-size:12px;color:#aebed5;font-variant-numeric:tabular-nums}
@container settings (max-width:420px){
  #cardCamSet .cs-head{padding:11px}
  #cardCamSet .cs-grp>summary{grid-template-columns:30px minmax(0,1fr) auto 9px;padding:11px 9px;gap:8px;font-size:15px}
  #cardCamSet .cs-grp>summary .fi{width:30px;height:32px}
  #cardCamSet .cs-grp>summary small{font-size:12px}
  #cardCamSet .cs-find{flex-wrap:wrap}
  #cardCamSet .cs-find label{flex-basis:100%}
  #cardCamSet .cs-f,#cardCamSet .cs-day{grid-template-columns:minmax(0,1fr);gap:4px}
  #cardCamSet .cs-grp>div{padding:0 9px 9px}
  #cardCamSet .cs-plan{padding:7px}
  #cardCamSet .cs-sub{padding:8px}
  #cardCamSet .cs-slot{gap:3px;width:100%}
  #cardCamSet .cs-slot input{flex:1 1 95px}
  #cardCamSet .cs-slot .cs-x{padding:4px;min-width:32px}
}
`;
