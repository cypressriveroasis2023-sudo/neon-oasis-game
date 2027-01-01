// Where the holiday camera writer reaches a camera that has no saved original yet.
// Pure: no network, no database. Addresses come from COS only.
export const CAM_BASE = [1400, 1500, 1600, 1700];

/** The router port Star4Live's own local address gives a camera: 192.168.10.14-17 = 1400-1700. */
export function starPort(c: any): number | null {
  const m = String(c?.source_metadata?.localIp ?? "").trim().match(/^192\.168\.10\.(1[4-7])$/);
  return m ? Number(m[1]) * 100 : null;
}

/** Camera number 1-4 from the COS name ("Cam 002", "SS011_3", "CAM 4"), as 0-3. */
export function cameraIndex(name: string): number | null {
  const s = String(name).toUpperCase();
  let n: number | null = null;
  const m = s.match(/CAM(?:ERA)?\s*0*(\d{1,3})/);
  if (m) n = Number(m[1]);
  else { const u = s.match(/_0*(\d{1,3})\s*$/); if (u) n = Number(u[1]); }
  if (n === null || !Number.isFinite(n)) return null;
  return n >= 1 && n <= 4 ? n - 1 : null;
}
/** Where to reach a camera that has no saved original yet. Address from COS only. */
export function captureAddress(c: any, unitCams: any[]): { host: string; port: number; rule: string } | { skip: string } {
  const host = String(c?.source_metadata?.publicIp ?? "").replace("/32", "").trim();
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return { skip: "COS has no plain IPv4 address for it" };
  if (String(c?.source_status ?? "").toLowerCase() !== "online") return { skip: `COS shows it ${c?.source_status ?? "unknown"}, not online` };
  const model = String(c?.source_metadata?.deviceModel ?? "");
  const name = String(c?.device_name ?? "");
  const unit = String(c?.unit_key ?? "");
  if (unitCams.length === 1 && /^ALI-PT/i.test(model)) return { host, port: 80, rule: "single Ranger camera: web port 80" };
  let idx = cameraIndex(name);
  let rule = "camera number in the COS name";
  if (idx === null && /^HELIOS/i.test(unit) && /\bPTZ\b/i.test(name)) { idx = 2; rule = "Helios PTZ = camera 3"; }
  if (idx === null && /^HELIOS/i.test(unit) && /\bCAM\s*$/i.test(name) &&
      !unitCams.some((o) => o.id !== c.id && cameraIndex(String(o.device_name)) === 0)) {
    idx = 0; rule = "Helios camera with no number, and no other camera 1 on the unit";
  }
  if (idx === null) return { skip: `COS name "${name.slice(0, 60)}" has no camera number, so the port cannot be chosen; not guessing` };
  return { host, port: CAM_BASE[idx], rule };
}
