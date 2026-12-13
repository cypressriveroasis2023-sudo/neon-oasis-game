# cos-cam-probe-20261212 (Tech Check, v1, deployed 12 Dec 2026)

One-off, read-only look at the 21 SD-card cameras whose card held under a week (James: "I need this report to be
accurate on our video footage for the customer"). Only GET under `/LAPI/V1.0/` plus the sign-in PUT on the camera's own
web port; saved passwords one try each; refuses recorders (.19, port 81). Cron secret only. Nothing written to any camera,
no database write. Results are in `../equipment-reference.md` ("Measured on the camera itself").

Rollback / retire: redeploy as a 410 stub. No cron job calls it.
