# Camera settings read recovery · December 15, 2026

The Helios 020 Cam 001 report showed five successful pages and 29 missing pages. The older function returned HTTP 200 for a partial read and discarded individual failure reasons. That response alone cannot distinguish a session loss from a camera feature limit.

## Released reader

Tech Check project `goqrnolcvqnirjmzaeyk`, function `cos-camera-settings` v6. Source files are `index.ts`, `camera.ts`, `pages.ts` and `verification.ts` in the function folder. The deployed source was read back and compared with the tested files. Retain the existing in-function user validation, active Owner or IT profile requirement and device serial checks. No schema change, inventory update, scheduled job or automatic save.

The settings card requests the server catalog and six priority pages, then the remaining entries in batches of up to eight. Camera requests within a batch stay sequential. Every batch has a new login and a new serial check. Limit a session to 22 seconds of camera I/O, a page to five seconds, and the card read to 90 seconds. A transient miss gets one smaller retry pass of up to four pages per request within that limit. Each batch logs the device ID, successful page keys and missing keys with reasons. No camera values or credentials are logged by the reader.

The card keeps per-batch reading times and protects drafts. An unread page is never editable. A fresh, conflicting read requires review. A serial mismatch hides the editor. A manual retry requests only missing keys and keeps other pages' original times. An explicit unsupported response has no retry button. Read again rescans all 34 pages. Device administration, credentials, networking, reset and firmware are outside this settings catalog.

## Verification and rollback

Test with the camera settings handler and verification suites, both camera settings client suites, the camera schedule cards browser suite and the Camera settings tests in the COS board browser suite. For live checks, open Camera settings using an authorized COS session and inspect the page counts and per-page results without pressing Save, Undo or Match Watchful. Check function logs for the settings_read event.

To roll back, revert the Operations UI change and rebuild its published assets. Restore the four v5 function files from commit 700e23e1f7b2f8f1aa8cf9618e5d6009611c6e55 with the same function config. Existing clients can still request the single-response read without specifying keys.

## Live verification and follow-up

The first release recovered 27 of 34 pages on Helios 020 Cam 001. The camera returned HTTP 200 headers but stalled sending seven bodies of 1,545–8,429 bytes. These were motion shapes and week, intrusion areas, linkage and week, voice clip list and disarm schedule. The same motion schedule still failed on an isolated 17-second read. A request for the first 1,024 bytes returned HTTP 200 for all 2,310 bytes, so the final reader uses normal complete GETs. A different camera of the same model, Helios 017 Cam 001, returned all 34 pages in COS at 1:38 PM Central. No settings were written. A truncated reply cannot establish a setting, a feature limit or a verified schedule.

The v9 reader records interrupted response status, declared size and duration without logging payloads. A single manual retry accepts gzip and allows up to 17 seconds for the setting, within the same 22-second camera session limit. The client retries up to three pages per request, prioritizing missed sessions before interrupted responses. The card reports the retry pass separately and labels both channels on a dual-view PTZ. Existing save and identity checks are unchanged. Roll back this follow-up with the four function files and frontend from 903d2d725dc6394fd9a0fe580ef95f65c20311af, preserving the existing function authorization.

## Alternate intrusion hours

The v13 settings reader checks the same camera week endpoint used by the overnight SD check after a timeout or incomplete intrusion schedule. For a dedicated single-page intrusion retry it checks that week first. Both require the verified camera serial, and neither can extend the 22-second session. A complete editable response takes precedence. The alternate must have seven distinct valid days with consistent slot counts, switches and times. Only a separate read-only comparison can use it. The card displays the time of that observation and clears it on stale or failed reads and on schedule changes.

The read transport counts bytes when the device starts but fails to finish a settings reply. No partial data is exposed or used for writes. The second US region test also received an incomplete motion week and was removed. At 1:56:40 PM Central on Helios 020 Cam 001, the dedicated retry recovered the actual native intrusion plan after the comparison itself stalled. Six other bodies remained incomplete. No gateway, camera settings, role or scheduled jobs changed. Roll back to the four reader files and the UI at 94103ddea536e571519c4e95b66a7d1d259431fe, keeping existing in-function authorization.
