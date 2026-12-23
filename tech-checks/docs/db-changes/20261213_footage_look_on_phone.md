# 13 Dec 2026: Footage "Look for it" runs on the phone, free

James, 5:47 PM CT: "I don't want to pay. Figure it out" (the OpenAI key he added has no credit: `credit_balance_exhausted`).

Client only; no function, table, cron or camera change.

- New `src/footageDetect.ts`: COCO-SSD (`mobilenet_v2`) on TensorFlow.js in the phone's browser. `tf.min.js` 4.22.0 and
  `coco-ssd.min.js` 2.2.3 load from jsDelivr only when Look for it runs, pinned with SRI (sha384 in the file); the weights
  come once from `storage.googleapis.com/tfjs-models` and the browser keeps them. Hooks `desk.detect` / `desk.detectReady`.
- `boardApp.ts` `footLook`: each 5-second look → still (`mp4Still`, 960 px) → `hooks.desk.detect` → score from the words
  (`footWanted`: person / vehicle / bike / motorcycle / animal / bag words), boxes drawn on the still (`footBoxes`), note
  "Seen: Person 91%, Bag 55%". Nothing is sent to any AI service; `cos-camera-desk` `look` (v8) stays but is not called.
- Limit: it finds people, vehicles, bags, bikes and animals, not what someone is doing; the screen says so.
- Not checked against the real model here (the workspace cannot reach jsDelivr / Google storage, and auto mode blocked the
  check in James's Chrome); the browser test uses a stand-in finder (`window.__COS_TEST_DETECT__`).
- One-offs `cos-look-test-20261213`, `cos-ai-key-names-20261213` (Tech Check and Operations) are 410 stubs.
- Test: `footage-requests` "finds a unit by customer and lets COS look for what was asked" (3 widths).

Rollback: revert this commit (the look then goes back to the server `look` action, which needs a paid AI key).
