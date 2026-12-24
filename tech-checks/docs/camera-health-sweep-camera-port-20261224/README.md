# camera-health-sweep: port 80 alone is not a working Sniper / CAM V (24 Dec 2026)

James 12:23 PM CT: "snipers are not updating like they should. currently it shows online on the cos card but its
actually offline when i click the ip."

Sniper 227 read online at the 18:15 UTC sweep with only port 80 answering (443, 38881, 8443, 38880 closed). Port 80 is
the cellular router's own web page; a working Sniper answers on 443 and 38881 (CAM Vs also on 1400-1700).

Change, one line in the Avigilon path of `source/index.ts` (copy of `../camera-health-sweep-checker-refused-20261126/source/index.ts`):
`reachable` counts any answering port except 80. Detail text says when only port 80 answered. The VCC path is unchanged.

Deployed as a loader pinned to the merge commit of this change. Rollback: redeploy the v104 loader
(`caa6d89`, `.../camera-health-sweep-checker-refused-20261126/source/index.ts`).
