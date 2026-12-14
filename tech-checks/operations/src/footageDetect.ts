/* Footage "Look for it" on the phone, free (James, 13 Dec 2026: "I don't want to pay. Figure it out").
   A small object finder (COCO-SSD on TensorFlow.js) runs in the phone's own browser: it finds people, vehicles, bags,
   bikes and animals in each still. No account, no key, no cost; the pictures never leave the phone. The two scripts load
   from jsDelivr only when someone uses Look for it, pinned to exact versions with checksums (a changed file is refused);
   the model's weights come from Google's public tfjs-models storage once and the browser keeps them. */

const TF = {src: 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js', sri: 'sha384-vE8hbVJ4lezako5rlvE7bY0BVzWlFhZncPlckrqNwcUQpVtgbENTgZ8TBbnPjZre'};
const COCO = {src: 'https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js', sri: 'sha384-7qLdgfEQyO9ZQi9ArRHigK+IBto4XPk468jAqc+fnsXaZIcMAhQeLwzggRK7aESl'};

export type Detection = {cls: string; score: number; box: [number, number, number, number]};
type TestDetect = (blob: Blob) => Promise<Detection[]>;
const testDetect = (): TestDetect | null => {
  const t = (globalThis as {__COS_TEST_DETECT__?: unknown}).__COS_TEST_DETECT__;
  return typeof t === 'function' ? t as TestDetect : null;
};

function addScript(s: {src: string; sri: string}): Promise<void> {
  return new Promise((ok, no) => {
    const el = document.createElement('script');
    let done = false;
    const finish = (error?: Error) => { if (done) return; done = true; clearTimeout(timer); el.onload = el.onerror = null; if (error) { el.remove(); no(error); } else ok(); };
    const timer = setTimeout(() => finish(new Error('The picture finder download timed out. Retry, or pull camera clips from the recordings below.')), 20_000);
    el.src = s.src; el.integrity = s.sri; el.crossOrigin = 'anonymous'; el.async = true;
    el.onload = () => finish(); el.onerror = () => finish(new Error('The finder could not be downloaded. Check the connection and retry, or pull camera clips from the recordings below.'));
    document.head.appendChild(el);
  });
}

function startup<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    let expired = false;
    const timer = setTimeout(() => { expired = true; reject(new Error('The picture finder could not start on this device within a minute. Retry, or pull camera clips from the recordings below.')); }, Math.max(1, ms));
    work.then(value => { clearTimeout(timer); if (expired) { try { (value as any)?.dispose?.(); } catch { /* late model cleanup */ } } else resolve(value); }, error => { clearTimeout(timer); if (!expired) reject(error); });
  });
}

let model: Promise<any> | null = null;
/** Loads the finder once (about 69 MB with scripts/model on first use; later requests can use the browser cache). */
export function loadDetector(): Promise<any> {
  if (testDetect()) return Promise.resolve(true);
  if (!model) {
    const attempt = (async () => {
      const until = Date.now() + 60_000;
      const w = window as any;
      if (!w.tf) await addScript(TF);
      if (!w.cocoSsd) await addScript(COCO);
      await startup(w.tf.ready(), until - Date.now());
      return startup(w.cocoSsd.load({base: 'mobilenet_v2'}), until - Date.now());
    })();
    model = attempt;
    attempt.catch(() => { if (model === attempt) model = null; });
  }
  return model;
}

/** What the finder sees in one still: class, confidence 0-1 and box [x, y, w, h] in the still's pixels. */
export async function detectStill(blob: Blob): Promise<Detection[]> {
  const t = testDetect(); if (t) return t(blob);
  const m = await loadDetector();
  const bmp = await createImageBitmap(blob);
  try {
    const found = await m.detect(bmp, 20, 0.3);
    return (Array.isArray(found) ? found : []).map((d: any) => ({cls: String(d.class), score: Number(d.score) || 0,
      box: (Array.isArray(d.bbox) ? d.bbox.slice(0, 4).map(Number) : [0, 0, 0, 0]) as [number, number, number, number]}));
  } finally { try { bmp.close(); } catch { /* */ } }
}
