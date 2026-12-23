// Every camera settings page the COS card shows (James 13 Dec 2026: "ALL" the settings). Mapped from the Alibi camera's own
// web page (cos-cam-ui-map-20261213) and read live on Helios 007 Cam 1 (PB50) and SS006 Cam 1 (PB81).
// write: true = the card may change it (PUT the same page back, same shape, before / after logged).
// Network, users, passwords, firmware, reboot, reset and time are left out on purpose.
export type Page = { key: string; path: string; group: string; label: string; write: boolean; watchful?: boolean };
const L = '/LAPI/V1.0/';
export const PAGES: Page[] = [
  // Motion
  { key: 'motion', path: L + 'Channels/0/Alarm/MotionDetection/Rule', group: 'Motion', label: 'Motion detection', write: true },
  { key: 'motionGrid', path: L + 'Channels/0/Alarm/MotionDetection/Areas/Grid', group: 'Motion', label: 'Motion area (grid)', write: true },
  { key: 'motionAreaType', path: L + 'Channels/0/Alarm/MotionDetection/AreaType', group: 'Motion', label: 'Area type', write: true },
  { key: 'motionAreas', path: L + 'Channels/0/Alarm/MotionDetection/Areas/RECTAreas', group: 'Motion', label: 'Motion areas (shapes)', write: true },
  { key: 'motionLink', path: L + 'Channels/0/Alarm/MotionDetection/LinkageActions', group: 'Motion', label: 'What motion sets off', write: true },
  { key: 'motionPlan', path: L + 'Channels/0/Alarm/MotionDetection/WeekPlan', group: 'Motion', label: 'Motion schedule', write: true },
  { key: 'motionInterval', path: L + 'Channel/0/Alarm/MotionInterval', group: 'Motion', label: 'Time between alerts', write: true },
  // Intrusion (Watchful / Becklar)
  { key: 'intrusion', path: L + 'Channels/0/Smart/IntrusionDetection/Rule', group: 'Intrusion (Watchful)', label: 'Intrusion detection', write: true, watchful: true },
  { key: 'intrusionAreas', path: L + 'Channels/0/Smart/IntrusionDetection/Areas', group: 'Intrusion (Watchful)', label: 'Intrusion areas', write: true, watchful: true },
  { key: 'intrusionLink', path: L + 'Channels/0/Smart/IntrusionDetection/LinkageActions', group: 'Intrusion (Watchful)', label: 'What intrusion sets off', write: true, watchful: true },
  { key: 'intrusionPlan', path: L + 'Channels/0/Smart/IntrusionDetection/WeekPlan', group: 'Intrusion (Watchful)', label: 'Intrusion schedule', write: true, watchful: true },
  // Other detection
  { key: 'crossLine', path: L + 'Channels/0/Smart/CrossLineDetection/Rule', group: 'Other detection', label: 'Line crossing', write: true, watchful: true },
  { key: 'hybrid', path: L + 'Channels/0/Smart/HybridDetection/Rule', group: 'Other detection', label: 'Person / vehicle detection', write: true },
  { key: 'hybridAreas', path: L + 'Channels/0/Smart/HybridDetection/Areas', group: 'Other detection', label: 'Person / vehicle area', write: true },
  { key: 'hybridLink', path: L + 'Channels/0/Smart/HybridDetection/LinkageActions', group: 'Other detection', label: 'What person / vehicle sets off', write: true },
  { key: 'tamper', path: L + 'Channels/0/Alarm/TamperDetection/Rule', group: 'Other detection', label: 'Tamper (lens covered)', write: true },
  { key: 'tamperLink', path: L + 'Channels/0/Alarm/TamperDetection/LinkageActions', group: 'Other detection', label: 'What tamper sets off', write: true },
  { key: 'soundDetect', path: L + 'Channels/0/Alarm/AudioDetection/Rule', group: 'Other detection', label: 'Sound detection', write: true },
  { key: 'soundDetectLink', path: L + 'Channels/0/Alarm/AudioDetection/LinkageActions', group: 'Other detection', label: 'What sound detection sets off', write: true },
  // Sound and light
  { key: 'speaker', path: L + 'Channels/0/Media/Audio/Output', group: 'Sound and light', label: 'Speaker volume', write: true },
  { key: 'mic', path: L + 'Media/Audio/Input', group: 'Sound and light', label: 'Microphone', write: true },
  { key: 'clips', path: L + 'System/AudioFile/Info', group: 'Sound and light', label: 'Voice clips on the camera', write: false },
  // Arming
  { key: 'arming', path: L + 'Channels/0/System/ShieldLinkage', group: 'Arming', label: 'Disarm schedule (alarm actions held off)', write: true, watchful: true },
  // Picture
  { key: 'picture', path: L + 'Channels/0/Image/Enhance', group: 'Picture', label: 'Brightness, contrast, color', write: true },
  { key: 'exposure', path: L + 'Channels/0/Image/Advanced/Exposure', group: 'Picture', label: 'Exposure and day / night', write: true },
  { key: 'whiteBalance', path: L + 'Channel/0/Image/WhiteBalance', group: 'Picture', label: 'White balance', write: true },
  { key: 'lightMode', path: L + 'Channel/0/Image/LightMode', group: 'Picture', label: 'Light mode', write: true },
  { key: 'privacy', path: L + 'Channel/0/Media/PrivacyMask', group: 'Picture', label: 'Privacy masks', write: true },
  // Video and recording
  { key: 'video', path: L + 'Channel/0/Media/Video/Streams/DetailInfos', group: 'Video and recording', label: 'Video streams', write: true },
  { key: 'preRecord', path: L + 'Channel/0/Media/AlarmStorage', group: 'Video and recording', label: 'Recording kept before an alarm', write: true },
  { key: 'storage', path: L + 'Channels/0/Storage/StoreStrategy', group: 'Video and recording', label: 'Storage', write: false },
  // About
  { key: 'runInfo', path: L + 'System/DeviceRunInfo', group: 'About', label: 'Running', write: false },
  { key: 'power', path: L + 'System/PowerMode', group: 'About', label: 'Power mode', write: false },
  { key: 'dst', path: L + 'System/Time/DST', group: 'About', label: 'Daylight saving', write: false },
];
export const BY_KEY = new Map(PAGES.map(p => [p.key, p]));

/** The new value must have the same shape as the camera's own: same keys, same types; arrays up to 64 items, each shaped
 *  like the camera's first item. Strings at most 4000 characters. */
export function sameShape(before: unknown, next: unknown, depth = 0): string | null {
  if (depth > 12) return 'too deep';
  if (before === null || before === undefined) return next === before ? null : 'unexpected value';
  if (Array.isArray(before)) {
    if (!Array.isArray(next)) return 'expected a list';
    if (next.length > 64) return 'list too long';
    // an empty list on the camera (an area not drawn yet) may take points: flat objects of numbers, all alike
    if (before.length === 0) {
      if (next.length === 0) return null;
      const keys = JSON.stringify(Object.keys(next[0] ?? {}).sort());
      const flat = (x: any) => x && typeof x === 'object' && !Array.isArray(x) && JSON.stringify(Object.keys(x).sort()) === keys
        && Object.values(x).every(v => typeof v === 'number' && Number.isFinite(v));
      return next.every(flat) ? null : 'new list items must be points';
    }
    // match each item to the camera's own item with the same ActID / ID, else the same place, else the first
    const twin = (x: any, i: number) => {
      for (const id of ['ActID', 'ID']) if (x && typeof x === 'object' && id in x) { const m = before.find((b: any) => b && b[id] === x[id]); if (m) return m; }
      return before[i] ?? before[0];
    };
    for (let i = 0; i < next.length; i++) { const e = sameShape(twin(next[i], i), next[i], depth + 1); if (e) return '[' + i + '] ' + e; }
    return null;
  }
  if (typeof before === 'object') {
    if (!next || typeof next !== 'object' || Array.isArray(next)) return 'expected an object';
    const bk = Object.keys(before as object), nk = Object.keys(next as object);
    for (const k of nk) if (!bk.includes(k)) return 'unknown field ' + k;
    for (const k of bk) {
      if (!(k in (next as object))) return 'missing field ' + k;
      const e = sameShape((before as any)[k], (next as any)[k], depth + 1); if (e) return k + ': ' + e;
    }
    return null;
  }
  if (typeof before !== typeof next) return 'expected ' + typeof before;
  if (typeof next === 'number' && !Number.isFinite(next)) return 'bad number';
  if (typeof next === 'string' && next.length > 4000) return 'text too long';
  return null;
}
