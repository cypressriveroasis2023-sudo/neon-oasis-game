// What the camera's cloud upgrade answers mean, in plain words. No network here, so node --test can check it.
// Codes from the camera's own web page (UpdateCloudResult / UpdateResult in its scripts, read 14 Dec 2026).
export type Phase = 'downloading' | 'installing' | 'installed' | 'failed' | 'idle' | 'unknown';
export type Step = { phase: Phase; percent: number | null; text: string; retry?: boolean; busy?: boolean; code?: number };

const FAIL: Record<number, string> = {
  3: 'The camera says the update is not valid.',
  5: 'The update file failed the camera\'s check.',
  6: 'The camera ran out of memory for the update.',
  7: 'The camera could not open the update file.',
  8: 'The update file does not fit this camera.',
  9: 'The update version does not fit this camera.',
  10: 'The camera could not write the update.',
  11: 'The camera is busy with another update.',
  12: 'The update file was damaged on the way (CRC).',
  13: 'The camera could not start the update.',
  14: 'The update file was damaged on the way (MD5).',
  17: 'The update server did not answer the camera.',
  18: 'The download was too slow and stopped.',
  23: 'The update server had no file for this camera.',
};
// Failures where the camera kept its old firmware and one more try can work: a bad or cut-off download, or a busy server.
// (SS029 Cam 1, 14 Dec 2026, failed with 5 twice in a row, so status says so when the same failure comes back.)
const RETRY = new Set([5, 7, 10, 12, 13, 14, 17, 18]);

/** One UpdateStatus code from the camera. */
export function step(code: unknown): Step {
  const n = typeof code === 'number' || (typeof code === 'string' && /^\d+$/.test(code)) ? Number(code) : NaN;
  if (!Number.isInteger(n)) return { phase: 'unknown', percent: null, text: 'The camera gave no progress.' };
  if (n >= 1001 && n <= 1100) return { phase: 'downloading', percent: n - 1000, text: 'Downloading the update' };
  if (n === 2 || n === 15) return { phase: 'downloading', percent: null, text: 'Downloading the update' };
  if (n === 0) return { phase: 'installing', percent: null, text: 'Downloaded. The camera is installing it' };
  if (n === 4 || n === 16) return { phase: 'installed', code: n, percent: 100, text: 'Installed. The camera is restarting' };
  if (FAIL[n]) return { phase: 'failed', code: n, percent: null, text: FAIL[n], retry: RETRY.has(n), busy: n===11 };
  return { phase: 'unknown', percent: null, text: 'The camera answered ' + n + '.' };
}

/** Version strings: the date at the end (YYMMDD) orders them, e.g. GIPC-B6213.6.9.C00702.NB.260917. */
export function stamp(v: unknown): string {
  const m = String(v ?? '').match(/\.(\d{6})$/);
  if (!m) return '';
  const [y, month, d] = m[1].match(/../g)!.map(Number);
  const date = new Date(Date.UTC(2000+y, month-1, d));
  return date.getUTCMonth()===month-1 && date.getUTCDate()===d ? m[1] : '';
}
/** true when b is newer than a by its date stamp, null when either has none. */
export function newer(a: unknown, b: unknown): boolean | null {
  const x = stamp(a), y = stamp(b);
  if (!x || !y) return null;
  return y > x;
}
