// Read-only record of the live function archives. It does not call the
// platform and it does not write a file.
// Pin refresh 2026-11-19: camera v16/47f904b7 became v17, and
// operations-pages v169/5a2b1c67 became v170.
// Pin refresh 2026-11-25: camera v17/6d64057b became v18 (troubleshoot-route-v17).
// Pin refresh 2026-11-25: camera v18/3c521a58 became v19 (camera-ports-v18).
// Pin refresh 2026-11-25: camera v19/c434eaf6 became v20 (a-links-v19).
// Pin refresh 2026-11-25: camera v20/a9cc477f became v21 (vcc-moves-v20).
// Pin refresh 2026-11-26: camera v21/ac4a0ff3 became v22 (morning-list-v21).
// Pin refresh 2026-11-26: camera v22/a306656f became v23 (down-needs-two-misses-v22).
// Pin refresh 2026-11-26: camera v23/2efe829a became v24 (router-swap-v23).
// Pin refresh 2026-11-26: camera v24/45576950 became v25 (send-to-it-loop-v24).
// Pin refresh 2026-11-27: camera v25/2927fdeb became v26 (last-direct-check-v25).
// Pin refresh 2026-11-27: camera v26/d1136141 became v27 (check-now-v26).
// Pin refresh 2026-11-28: camera v27/81a7a8a5 became v28 (recon-window-v27).
// 2026-11-30: recon-offline-limit-v29 is prepared, not live. Version and archive
// stay v28 / e1fd4e2f until James says go. The Offline limit in that patch is
// a 48 h placeholder; he picks 24 h, 48 h or 72 h before that.
// Pin refresh 2026-12-03: operations-pages v170/69802c4e became v173.
// Archive read from the live function. Nothing was sent.
export const LIVE_FUNCTION_PINS = Object.freeze({
  'cos-unit-camera-status': Object.freeze({
    version: 28,
    ezbr_sha256: 'e1fd4e2f7455c949cdbe3f9e36ae53e5d802695898c4186d520431c5b933c709',
  }),
  'cos-operations-pages': Object.freeze({
    version: 173,
    ezbr_sha256: 'dad48cbb1d774c7e5eacb95cd336f505b1de6d391fb08e016bbce6d2d5664a91',
  }),
});

export function livePinsMatch(reported) {
  const camera = LIVE_FUNCTION_PINS['cos-unit-camera-status'];
  const pages = LIVE_FUNCTION_PINS['cos-operations-pages'];
  const problems = [];
  const cameraLive = reported?.['cos-unit-camera-status'];
  const pagesLive = reported?.['cos-operations-pages'];
  if (cameraLive?.version !== camera.version) problems.push('cos-unit-camera-status version');
  if (cameraLive?.ezbr_sha256 !== camera.ezbr_sha256) problems.push('cos-unit-camera-status archive');
  if (pagesLive?.version !== pages.version) problems.push('cos-operations-pages version');
  if (pagesLive?.ezbr_sha256 !== pages.ezbr_sha256) problems.push('cos-operations-pages archive');
  return problems;
}

const camera = LIVE_FUNCTION_PINS['cos-unit-camera-status'];
const pages = LIVE_FUNCTION_PINS['cos-operations-pages'];
console.log(`cos-unit-camera-status v${camera.version} archive ${camera.ezbr_sha256.slice(0, 8)}`);
console.log(`cos-operations-pages v${pages.version} archive ${pages.ezbr_sha256.slice(0, 8)}`);
console.log('Read-only pins. Nothing was requested and nothing was written.');
