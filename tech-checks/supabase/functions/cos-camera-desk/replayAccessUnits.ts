// Some Main- and High-profile recorder replays include this standalone, non-picture payload
// with its own unrelated RTP timestamp. It must not become a timed MP4 picture.
// This is deliberately an observed signature, not a blanket type-21 filter:
// H.264 extensions use type 21 for pictures, and the reserved bit alone is not
// sufficient evidence to remove one. Ordinary pictures and their NALs stay intact.
function recorderMetadata(n: Uint8Array): boolean {
  return n.length === 407 && n[0] === 0x15 && n[1] === 0x01 && n[2] === 0x94 && n[3] === 0x00;
}

export function avcExtensionSignal(n: Uint8Array): boolean {
  const type = n[0] & 31;
  return [13, 14, 15, 16, 19, 20].includes(type) || (type === 21 && !recorderMetadata(n));
}

/** Compact the original array before timing is inferred. The caller uses this
 * same array for clip duration, and toMp4 releases its NAL buffers in place. */
export function omitAvcReplayMetadata<T extends {nals: Uint8Array[]}>(aus: T[], sps: Uint8Array, extensions = false): number {
  if (![77, 100].includes(sps[1]) || extensions || aus.some(a => a.nals.some(avcExtensionSignal))) return 0;
  const before = aus.length;
  let keep = 0;
  for (const a of aus) {
    if (!a.nals.length || !a.nals.every(recorderMetadata)) aus[keep++] = a;
  }
  aus.length = keep;
  return before - keep;
}
