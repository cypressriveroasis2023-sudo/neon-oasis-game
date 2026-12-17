// Reset on each camera row of the unit card (James, 17 Dec 2026: "I want there to be a reset button on the camera card
// somewhere in COS"). Reset restarts that one camera, as the camera's own Restart does: off for about two minutes, every
// setting kept. It is never a factory reset. Two taps on the row, never a browser dialog. The server (Tech Check
// cos-camera-restart) checks the person, the camera, the wait between restarts and any firmware update, and logs who asked.
// Pure: the board passes in what it has, nothing here reads the network.

/** A camera's own web port on the unit's address. 1900 is the recorder and is never offered a Reset. */
export const RESET_PORTS = [1400, 1500, 1600, 1700];
/** The server holds ten minutes between restarts of one camera; the row offers Reset again after that. */
export const RESET_GAP_MS = 10 * 60 * 1000;

export type ResetStep = {step: 'idle'} | {step: 'ask'} | {step: 'busy'} | {step: 'done'; ok: boolean; msg: string; at: number};
export type ResetCamera = {name?: string; p?: number; model?: string};

/**
 * The camera's COS id when this row may show Reset, else 0. A row qualifies when it is a Star4Live camera on its own
 * camera port, is not a recorder, and COS's port check lists it (that list is Owner and IT only, and only holds active
 * cameras on a public address). The server decides again on every press.
 */
export function resetId(c: ResetCamera, star4live: boolean, check: {id?: unknown; port?: unknown} | null | undefined): number {
  if (!star4live || !c || !RESET_PORTS.includes(Number(c.p)) || !check || Number(check.port) !== Number(c.p)) return 0;
  if (/^ALI-(NR|HR)/i.test(String(c.model || ''))) return 0;
  const id = Number(check.id);
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
}

/** "Cam 001" from "HELIOS 015 / Cam 001": the row already shows the unit, the question only needs the camera. */
export function shortName(name: unknown): string {
  const s = String(name || '').trim(), cut = s.lastIndexOf(' / ');
  return (cut >= 0 ? s.slice(cut + 3).trim() : s) || 'this camera';
}

export const resetQuestion = (name: unknown) => 'Restart ' + shortName(name) + ' now? It is off for about 2 minutes. No setting is changed.';

export const RESET_CSS = `
#cosb #cameraRows .cam .camreset{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin-top:10px}
/* Its own class: the camera card's Copy buttons (button.lk) carry a copy icon and a grid place. */
#cosb #cameraRows .camreset button.rsb{display:inline-flex;align-items:center;justify-content:center;gap:8px;box-sizing:border-box;min-height:44px;padding:10px 16px;border-radius:10px;border:1px solid #405d81;background:#1e324d;color:#d8e9ff;font:inherit;font-size:14.5px;font-weight:650;cursor:pointer}
#cosb #cameraRows .camreset button.rsb::before{content:"";width:16px;height:16px;flex:none;background:currentColor;-webkit-mask:var(--rsb-ico) center/contain no-repeat;mask:var(--rsb-ico) center/contain no-repeat;--rsb-ico:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 12a8 8 0 1 1-2.6-5.9'/%3E%3Cpath d='M20 4v5h-5'/%3E%3C/svg%3E")}
#cosb #cameraRows .camreset button.rsb.go{border-color:transparent;background:var(--cos-gold-button,#d8bf8a);color:var(--cos-gold-button-ink,#1b1408);font-weight:700}
#cosb #cameraRows .camreset button.rsb.go::before,#cosb #cameraRows .camreset button.rsb.no::before{display:none}
#cosb #cameraRows .camreset button.rsb:disabled{opacity:.7;cursor:progress}
#cosb #cameraRows .camreset .note{flex:1 1 220px;margin:0}
#cosb #cameraRows .camreset button.rsb:focus-visible{outline:2px solid #fff;outline-offset:2px}
`;
