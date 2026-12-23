# 13 Dec 2026: recorder VBR rollout (24 recorders)

James, 3:05 PM CT: "Yes" after the SPOTTER 180 test held (its oldest recording moved ~5.5 h in 24 h vs ~24 h on the
unchanged SPOTTER 179; see `20261212_recorder_vbr_test_spotter180.md`).

- Tool: the same one-off `cos-rec-encode-20261212` used on SPOTTER 180 (only the channel stream page GET/PUT and the
  sign-in; one sign-in per call with the recorder's known password). Main stream only: BitRateType 0 → 1 (VBR),
  BitRate 2048 normal / 4096 event; resolution, frame rate, codec and sub stream unchanged.
- Read all 28 short-retention field recorders (under 7 days held, SD check of 13 Dec) first; saved every channel's
  settings into `app_private.rec_encode_changes` (action `backup`, 96 rows), then applied one recorder at a time
  (action `apply`, 96 rows, every PUT `Succeed`, every read-back BitRateType 1), ~21:10-21:28 UTC.
- Switched (24): SPOTTER 271, 219, 292, 286, 296, 281, 282, 198, 209, 294, 279, 239, 257, 293, 269, 233, 255, 192,
  184, 259, 179 (the old control), 230, 223, 204.
- Skipped, already VBR: SPOTTER 224 (2048), SPOTTER 028 (6144).
- Skipped, did not answer (timed out): SPOTTER 261, SPOTTER 268. Retry scheduled Mon 14 Dec 7:40 AM CT, along with
  a check that every switched recorder still recorded a full day.

Rollback, per recorder: call `cos-rec-encode-20261212` with `{"id":<id>,"action":"restore","restore":{"<channel>":<before>}}`
using that recorder's `backup` rows.
