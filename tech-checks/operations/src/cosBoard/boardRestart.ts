// Reset on each camera row of the unit card (James, 17 Dec 2026: "I want there to be a reset button on the camera card
// somewhere in COS"; "bring the reset for all units"). Reset restarts that one device, as its own Restart does: a camera
// (a Ranger's too) is off for about two minutes, a recorder and every camera on it for about five. Every setting is kept.
// It is never a factory reset. Two taps on the row, never a browser dialog. The server (Tech Check cos-camera-restart)
// checks the person, the device, the wait between restarts and any firmware update, and logs who asked.
// Pure: the board passes in what it has, nothing here reads the network.

/** The row's port on the unit's address: a camera's own (1400 to 1700), or 1900, the recorder's place in the unit. */
export const RESET_PORTS = [1400, 1500, 1600, 1700, 1900];
/** The server holds ten minutes between restarts of one camera; the row offers Reset again after that. */
export const RESET_GAP_MS = 10 * 60 * 1000;
/** Thirty for a recorder: it takes every camera on the unit down with it. */
export const RESET_RECORDER_GAP_MS = 30 * 60 * 1000;
export type ResetKind = 'camera' | 'recorder';
/** A recorder by its model (ALI-NR / ALI-HR) or by its place in the unit (.19, shown as port 1900). */
export const resetKind = (c: ResetCamera): ResetKind => /^ALI-(NR|HR)/i.test(String(c?.model || '')) || Number(c?.p) === 1900 ? 'recorder' : 'camera';
export const resetGap = (kind: ResetKind) => kind === 'recorder' ? RESET_RECORDER_GAP_MS : RESET_GAP_MS;

export type ResetStep = {step: 'idle'} | {step: 'ask'} | {step: 'busy'} | {step: 'done'; ok: boolean; msg: string; at: number};
export type ResetCamera = {name?: string; p?: number; model?: string};

/**
 * The device's COS id when this row may show Reset, else 0. A row qualifies when it is a Star4Live camera or recorder
 * and COS's port check lists it (that list is Owner and IT only, and only holds active devices on a public address).
 * The server decides again on every press.
 */
export function resetId(c: ResetCamera, star4live: boolean, check: {id?: unknown; port?: unknown} | null | undefined): number {
  if (!star4live || !c || !RESET_PORTS.includes(Number(c.p)) || !check || Number(check.port) !== Number(c.p)) return 0;
  const id = Number(check.id);
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
}

/** "Cam 001" from "HELIOS 015 / Cam 001": the row already shows the unit, the question only needs the camera. */
export function shortName(name: unknown): string {
  const s = String(name || '').trim(), cut = s.lastIndexOf(' / ');
  return (cut >= 0 ? s.slice(cut + 3).trim() : s) || 'this camera';
}

export const resetQuestion = (name: unknown, kind: ResetKind = 'camera') => kind === 'recorder'
  ? 'Restart this recorder now? Every camera on it drops and nothing is recorded for about 5 minutes. No setting is changed.'
  : 'Restart ' + shortName(name) + ' now? It is off for about 2 minutes. No setting is changed.';

export const RESET_CSS = `
#cosb #cameraRows .cam .camreset{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin-top:10px}
/* Its own class: the camera card's Copy buttons (button.lk) carry a copy icon and a grid place. */
#cosb #cameraRows .camreset button.rsb{display:inline-flex;align-items:center;justify-content:center;gap:8px;box-sizing:border-box;min-height:44px;padding:10px 16px;border-radius:10px;border:1px solid #405d81;background:#1e324d;color:#d8e9ff;font:inherit;font-size:14.5px;font-weight:650;cursor:pointer}
#cosb #cameraRows .camreset button.rsb::before{content:"";width:16px;height:16px;flex:none;background:currentColor;-webkit-mask:var(--rsb-ico) center/contain no-repeat;mask:var(--rsb-ico) center/contain no-repeat;--rsb-ico:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 12a8 8 0 1 1-2.6-5.9'/%3E%3Cpath d='M20 4v5h-5'/%3E%3C/svg%3E")}
#cosb #cameraRows .camreset button.rsb.go{border-color:transparent;background:var(--cos-gold-button,#9fb3cc);color:var(--cos-gold-button-ink,#050a14);font-weight:700}
#cosb #cameraRows .camreset button.rsb.go::before,#cosb #cameraRows .camreset button.rsb.no::before{display:none}
#cosb #cameraRows .camreset button.rsb:disabled{opacity:.7;cursor:progress}
#cosb #cameraRows .camreset .note{flex:1 1 220px;margin:0}
#cosb #cameraRows .camreset button.rsb:focus-visible{outline:2px solid #fff;outline-offset:2px}
`;
