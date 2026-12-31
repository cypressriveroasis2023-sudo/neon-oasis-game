// Recorder check on a schedule (James, 31 Dec 2026: "yes"). Pure: turns one "cameras" answer from a recorder into the row
// COS keeps (names and states only), using the same rules as the unit card (boardWep.ts wepCamWords): a camera is up when
// the recorder says CONNECTED and active, and recording when its recorded timeline reaches the last 30 minutes.
export type WepHealthRow = { ok: boolean; total: number; up: number; recording: number; recorder: string | null; error: string | null;
  cameras: { name: string; state: string; up: boolean; recording: boolean }[] };

export function wepHealthRow(status: number, json: any, now = Date.now()): WepHealthRow {
  if (status !== 200 || !json || json.ok !== true || !Array.isArray(json.cameras)) {
    const error = String(json?.error ?? 'The recorder did not answer.').slice(0, 200);
    return { ok: false, total: 0, up: 0, recording: 0, recorder: null, error, cameras: [] };
  }
  const cameras = json.cameras.slice(0, 16).map((c: any) => {
    const to = Date.parse(c?.recordedTo ?? '');
    return { name: String(c?.name ?? 'Camera').slice(0, 80), state: String(c?.state ?? 'UNKNOWN').slice(0, 40),
      up: c?.state === 'CONNECTED' && c?.active === true, recording: Number.isFinite(to) && now - to < 30 * 60000 };
  });
  return { ok: true, total: cameras.length, up: cameras.filter((c: any) => c.up).length, recording: cameras.filter((c: any) => c.recording).length,
    recorder: typeof json.recorder === 'string' ? json.recorder.slice(0, 20) : null, error: null, cameras };
}
