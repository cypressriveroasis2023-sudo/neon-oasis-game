// Local, single-video compatibility preview only. These limits do not alter
// the retrieved file or the camera request. A failure leaves the original
// available for save/receipt or a compatible external player.
export const MAX_PREVIEW_BYTES = 32 * 1024 * 1024;
export const MAX_PREVIEW_PIXELS = 1920 * 1080;
export const MAX_PREVIEW_SECONDS = 60;
export const MAX_PREVIEW_FRAMES = 1800;
export const PREVIEW_TIMEOUT_MS = 45_000;
export const isHevc = (codec?: string) => /^(?:H[. ]?265|HEVC)$/i.test(codec || '');
