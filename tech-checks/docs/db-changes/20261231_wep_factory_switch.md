# Recorders back on their factory web certificate (31 Dec 2026)

James 3:41 PM CT: a CAMV 008 customer could not see the cameras in their app while ACC desktop showed them fine.
Cause: the COS-signed web certificate put on 31 recorders (30-31 Dec) replaced the certificate the customers' Avigilon
phone app / browser had trusted. James switched CAMV 008 back by hand at 3:43 PM CT; it was then the cause.

James 4:05 PM CT ("Yes" / "A"): COS switches the rest back itself.

- `cos-camera-wall` platform v58 = loader pinned to `a9ace94` (branch `cos/wep-factory-switch`). New Owner/IT action
  `wep_factory` (`look` / `switch`, `wepFactory.ts`): signs in to the recorder's admin API
  (`POST /api/system/auth/login`, saved `avigilon_username` / `avigilon_password(_2,_3)`, one try each) over the same strict
  TLS as Recorder video, reads `GET /api/system/certs`, and turns the factory web certificate on (`POST /api/system/certs`).
  Proof of each switch: COS's own strict TLS no longer reaches the recorder. Nothing else on a recorder is read or changed.
- Switched 4:07-4:20 PM CT: CAMV 013; Sniper 148, 166, 179, 181, 190, 193, 228, 231, 304, 308, 310, 311, 312, 315, 317, 318,
  320, 324, 325, 328, 331, 333, 334, 335, 338, 339. By hand in the admin page: CAMV 008 (James), Sniper 2-348 and 4-100 (ENVR1).
- **Not done: Sniper 321** (offline from 3:45 PM CT; still serves the COS certificate). Switch it when it is back.
- Effect: Recorder video (WEP) and the scheduled recorder check fail on these units until COS trusts each recorder's own
  factory certificate; the board falls back to the earlier checks. No database change.

Rollback (do not, customers' apps break): upload the COS certificate again in each recorder's admin page.
Function rollback: the v57 loader pinned to `073c9dbed3086e5e1d50bbe2b488a8efe0ae31d6`.
