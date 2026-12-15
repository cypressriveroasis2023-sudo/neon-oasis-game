# Camera Wall: never go black between pictures

## Cause and change

The wall's cameras were answering and the server was saving fresh one-frame
clips, but tiles went black. Each list refresh brings a new picture time, and
every tile dropped the picture it had and waited for the browser to turn the new
clip into a JPEG. The browser worked through the whole list in order, so
on-screen tiles had no priority, and a tile that failed once was never retried.
The server's `read` action only returned a browser-made thumb that matched the
current picture.

`cos-camera-wall` `read` now also returns, per camera, the newest kept thumb
that is not the current picture (`lastThumb`, a signed URL, and `lastThumbAt`,
the time encoded in its file name). The client shows the last good picture with
its own time stamp and a small gold dot until the new one is ready, decodes
on-screen tiles first, keeps the last good picture in memory and in the phone's
cache, and retries a failed tile after 30 s, 2 min, then every 5 min.

`run` now saves each picture's row as soon as it is taken instead of every 8,
because most cron runs end at the platform resource limit (HTTP 546) and the
unsaved pictures were lost.

## Verification

Unit test covers `parseWall` keeping `lastThumb`/`lastThumbAt` and dropping
foreign links. A browser test holds the new clip and checks the tile shows the
older picture at once with its own time, then swaps to the new one with no black
tile and no errors, at phone and desktop widths.

No table, policy, cron, camera or device setting changes. Production checks were
read-only. Deploy the function as a new loader pinned to the merged main commit;
the client works with the old function too because `lastThumb` is optional.

Rollback: redeploy the previous loader pin
`15262845fe99ba83ef5040e25015f075f8af53df` and revert the frontend commit.
