// The picture's real size, read from the stream's own sequence header (SPS).
// The camera's SDP often has no x-dimensions line; guessing 1920x1080 for a smaller sub stream made the browser draw the
// picture in the top-left corner of a green frame (James's Wall, 11 Dec 2026). H.264 and H.265, 4:2:0 or 4:2:2/4:4:4.

class Bits {
  private i = 0;
  constructor(private b: Uint8Array) {}
  u(n: number): number { let v = 0; for (let k = 0; k < n; k++) { const byte = this.b[this.i >> 3]; if (byte === undefined) throw new Error("sps ended"); v = v * 2 + ((byte >> (7 - (this.i & 7))) & 1); this.i++; } return v; }
  skip(n: number) { this.i += n; if (this.i > this.b.length * 8) throw new Error("sps ended"); }
  ue(): number { let z = 0; while (this.u(1) === 0) { if (++z > 31) throw new Error("bad ue"); } return z ? (2 ** z - 1) + this.u(z) : 0; }
  se(): number { const k = this.ue(); return k & 1 ? (k + 1) / 2 : -(k / 2); }
}
/** Drop emulation-prevention bytes (00 00 03 -> 00 00). */
function rbsp(n: Uint8Array): Uint8Array {
  const o: number[] = [];
  for (let i = 0; i < n.length; i++) { if (i >= 2 && n[i] === 3 && n[i - 1] === 0 && n[i - 2] === 0) continue; o.push(n[i]); }
  return new Uint8Array(o);
}
const HIGH = new Set([100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135]);

/** H.264 SPS (with its one-byte NAL header) -> [width, height], or null. */
export function avcSize(sps: Uint8Array): [number, number] | null {
  try {
    const r = new Bits(rbsp(sps.subarray(1)));
    const profile = r.u(8); r.skip(16); r.ue();
    let chroma = 1;
    if (HIGH.has(profile)) {
      chroma = r.ue(); if (chroma === 3) r.u(1);
      r.ue(); r.ue(); r.u(1);
      if (r.u(1)) for (let k = 0; k < (chroma === 3 ? 12 : 8); k++) if (r.u(1)) { let last = 8, next = 8; for (let j = 0; j < (k < 6 ? 16 : 64); j++) { if (next) next = (last + r.se() + 256) % 256; last = next || last; } }
    }
    r.ue();
    const poc = r.ue();
    if (poc === 0) r.ue(); else if (poc === 1) { r.u(1); r.se(); r.se(); const n = r.ue(); for (let k = 0; k < n; k++) r.se(); }
    r.ue(); r.u(1);
    const wMbs = r.ue() + 1, hMap = r.ue() + 1, frameOnly = r.u(1);
    if (!frameOnly) r.u(1);
    r.u(1);
    let cl = 0, cr = 0, ct = 0, cb = 0;
    if (r.u(1)) { cl = r.ue(); cr = r.ue(); ct = r.ue(); cb = r.ue(); }
    const subW = chroma === 1 || chroma === 2 ? 2 : 1, subH = chroma === 1 ? 2 : 1;
    const cx = chroma === 0 ? 1 : subW, cy = (chroma === 0 ? 1 : subH) * (2 - frameOnly);
    const w = wMbs * 16 - cx * (cl + cr), h = (2 - frameOnly) * hMap * 16 - cy * (ct + cb);
    return w > 0 && h > 0 && w <= 8192 && h <= 8192 ? [w, h] : null;
  } catch { return null; }
}

/** H.265 SPS (with its two-byte NAL header) -> [width, height], or null. */
export function hevcSize(sps: Uint8Array): [number, number] | null {
  try {
    const r = new Bits(rbsp(sps.subarray(2)));
    r.u(4); const maxSub = r.u(3); r.u(1);
    r.skip(88); r.skip(8);                       // general profile (88 bits) and level (8)
    const pp: number[] = [], lp: number[] = [];
    for (let k = 0; k < maxSub; k++) { pp.push(r.u(1)); lp.push(r.u(1)); }
    if (maxSub > 0) for (let k = maxSub; k < 8; k++) r.u(2);
    for (let k = 0; k < maxSub; k++) { if (pp[k]) r.skip(88); if (lp[k]) r.skip(8); }
    r.ue();
    const chroma = r.ue(); if (chroma === 3) r.u(1);
    let w = r.ue(), h = r.ue();
    if (r.u(1)) {
      const subW = chroma === 1 || chroma === 2 ? 2 : 1, subH = chroma === 1 ? 2 : 1;
      const cl = r.ue(), cr = r.ue(), ct = r.ue(), cb = r.ue();
      w -= subW * (cl + cr); h -= subH * (ct + cb);
    }
    return w > 0 && h > 0 && w <= 8192 && h <= 8192 ? [w, h] : null;
  } catch { return null; }
}
