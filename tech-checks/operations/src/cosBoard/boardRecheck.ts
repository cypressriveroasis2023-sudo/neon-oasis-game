// A camera can be up while Star4Live calls it offline (James, 16 Dec 2026: "Why am I still seeing things offline when I
// can get to it from the web link on COS? There has to be a way to make this to where I can press a button and fix it.").
// Helios 015 Cam 001 answered on its own port 1400 for two days while its Star4Live cloud link was down. The card
// now weighs COS's own check of the camera's own port beside Star4Live, and Recheck cameras asks both again now.
// Pure: the board passes in what it has, nothing here reads the network.

/** COS checks every camera port every 15 minutes; two missed rounds and the reading no longer counts. */
export const PORT_FRESH_MS = 35 * 60 * 1000;

export type PortCheck = {id: number; unit: string; name: string; port: number; star: 'online' | 'offline' | 'unknown';
  starAt?: string | null; starOnlineAt: string | null; open: boolean | null; at: string | null};
export type LiveCamera = {id: number; name: string; port: number; open: boolean; web: number | null;
  star: 'online' | 'offline' | 'unknown'; starLive: boolean; starOnlineAt: string | null; verdict: 'online' | 'reachable' | 'offline' | 'unknown'};
export type LiveCheck = {unit: string; checkedAt: string; starRead: boolean; cameras: LiveCamera[]};
export type CardCamera = {st: 1 | 0 | null; p?: number};
export type CamState = {status: 'Online' | 'Offline' | 'Reachable' | 'No reading'; tone: 'ok' | 'bad' | 'warn' | 'unk'; note: string};

const sec = (iso: string | null | undefined) => { const t = iso ? Date.parse(iso) : NaN; return Number.isFinite(t) ? t / 1000 : 0; };

/**
 * What one camera row says. A live Recheck wins over everything; then a fresh COS port check can lift Star4Live's
 * Offline to Reachable. It never turns a Star4Live Online into anything else, and never claims Online on its own:
 * an open port means the camera answers, not that Star4Live records or alerts on it.
 */
export function camState(c: CardCamera, port: PortCheck | null | undefined, live: LiveCamera | null | undefined,
  liveAt: string | null | undefined, now: number, when: (sec: number) => string): CamState {
  const base: CamState = c.st === 1 ? {status: 'Online', tone: 'ok', note: ''} : c.st === 0 ? {status: 'Offline', tone: 'bad', note: ''} : {status: 'No reading', tone: 'unk', note: ''};
  const at = liveAt ? when(sec(liveAt)) : '';
  if (live && sec(liveAt)>0 && sec(liveAt)*1000 <= now+5000 && now-sec(liveAt)*1000 < 10*60000 && live.starLive) {
    const down = live.starOnlineAt ? ' since ' + when(sec(live.starOnlineAt)) : '';
    if (live.verdict === 'online') return {status: 'Online', tone: 'ok', note: c.st === 0 ? 'Star4Live says online again (checked ' + at + '). The unit list catches up on its next read.' : 'Checked ' + at + '.'};
    if (live.verdict === 'reachable') return {status: 'Reachable', tone: 'warn',
      note: 'Camera answered on port ' + live.port + ' at ' + at + ', but Star4Live ' + (live.starLive ? 'still says' : 'last said') + ' offline' + down + '. Check the monitoring connection.'};
    if (live.verdict === 'offline') return {status: 'Offline', tone: 'bad', note: 'No answer on port ' + live.port + ' at ' + at + ', and Star4Live says offline' + down + '.'};
    return {...base, note: !live.open ? 'No answer on port ' + live.port + ' at ' + at + '. Star4Live could not be read just now.' : 'Port ' + live.port + ' opened at ' + at + ', but the camera page did not answer.'};
  }
  if (c.st !== 0 || !port || port.open !== true || !sec(port.at) || now < Date.parse(port.at!) - 5000 || now - Date.parse(port.at!) >= PORT_FRESH_MS || port.star === 'online') return base;
  return {status: 'Reachable', tone: 'warn',
    note: 'Camera answered on port ' + port.port + ' at ' + when(sec(port.at)) + ', but Star4Live says offline' + (port.starOnlineAt ? ' since ' + when(sec(port.starOnlineAt)) : '') + '. Check the monitoring connection.'};
}

/** The board's key for a camera: its unit and its port. */
export const portKey = (unit: string, port: number) => String(unit || '').trim().replace(/\s+/g, ' ').toUpperCase() + '|' + port;

/** One line under the button after a Recheck, so the result is said even when nothing on the rows changed. */
export function recheckLine(live: LiveCheck, when: (sec: number) => string): string {
  const cams = live.cameras.filter(c=>live.starRead && c.starLive && c.star!=='unknown');
  const missing=live.cameras.length-cams.length;
  if(!cams.length) return 'Checked '+when(sec(live.checkedAt))+'. No fresh Star4Live answer. Kept the saved monitoring status.';
  const n = (v: string) => cams.filter(c => c.verdict === v).length;
  const parts = [n('online') && n('online') + ' online', n('reachable') && n('reachable') + ' reachable with Star4Live down', n('offline') && n('offline') + ' not answering', n('unknown') && n('unknown') + ' unclear'].filter(Boolean);
  return 'Checked ' + when(sec(live.checkedAt)) + ': ' + (parts.join(', ') || 'no cameras') + '.' + (missing ? ' No fresh Star4Live answer for '+missing+'.' : '');
}

export const RECHECK_CSS = `
.cst.warn{color:var(--warn)}
#cosb #cameraRows .cst.warn{--state:#fbbf24}
#cosb #cameraRows .recheck{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin:0 0 10px}
/* Its own class: the camera card's Copy buttons (button.lk) carry a copy icon and a grid place. */
#cosb #cameraRows .recheck button.rk{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;min-height:44px;padding:10px 14px;border-radius:10px;border:1px solid #405d81;background:#1e324d;color:#d8e9ff;font:inherit;font-size:14.5px;font-weight:650;cursor:pointer}
#cosb #cameraRows .recheck button.rk:disabled{opacity:.7;cursor:progress}
#cosb #cameraRows .recheck .note{flex:1 1 220px;margin:0}
`;

export const CAMERA_EVIDENCE_CSS = `
#cosb #cameraEvidence{box-sizing:border-box;display:grid;gap:9px;margin:0 0 12px;padding:13px 15px;border-radius:13px;background:#152234;border:1px solid #705835;border-left:3px solid #f6bc58;overflow-wrap:anywhere;color:#f0f5ff;min-width:0}
#cosb #cameraEvidence div{display:grid;gap:4px;min-width:0;font-size:14px;line-height:1.4}
#cosb #cameraEvidence strong,#cosb #cameraEvidence .provider{color:#ffcf7b}
#cosb #cameraEvidence .direct{color:#9ce5dc}
#cosb #cameraEvidence small{color:#c2cfe0;line-height:1.45;font-size:13px}
`;
