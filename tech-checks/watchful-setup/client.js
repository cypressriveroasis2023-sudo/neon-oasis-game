// Watchful setup check: talks to the server and uploads photos. The server checks everything again.
import {transferJpeg} from '../transfers/client.js';
import {selectionPayload} from './model.js?v=ws-v2';

export const BUCKET = 'techcheck-watchful-setup';

export function wsClient(context) {
  const actor = context.getSession()?.user?.id, role = context.getRole();
  const current = () => {
    const p = context.getProfile();
    return Boolean(actor && context.getSession()?.user?.id === actor && context.getRole() === role && p?.user_id === actor && p.active === true && !p.archived_at);
  };
  const assert = () => { if (!current()) throw new Error('Your signed-in account changed. Close this and open it again.'); };
  const rpc = async (name, args = {}) => {
    assert();
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('No signal right now. Nothing was lost: tap again when you have signal.');
    const {data, error} = await context.db.rpc(name, args);
    assert();
    if (error) throw new Error(cleanError(error.message));
    return shape(data);
  };
  // Photos: re-drawn on a canvas (drops GPS and other EXIF), named by their own hash, so a retry never makes a duplicate.
  async function upload(check, fileOrBlob) {
    assert();
    const blob = fileOrBlob instanceof Blob && fileOrBlob.type === 'image/jpeg' && fileOrBlob.__wsClean ? fileOrBlob : await transferJpeg(fileOrBlob);
    const bytes = await blob.arrayBuffer();
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(n => n.toString(16).padStart(2, '0')).join('');
    const path = actor + '/' + check + '/' + hash + '.jpg';
    const {error} = await context.db.storage.from(BUCKET).upload(path, blob, {contentType: 'image/jpeg', upsert: false});
    assert();
    if (error && String(error.statusCode) !== '409' && !/exists/i.test(error.message || '')) throw new Error('The photo did not upload. Check your signal and tap again. Nothing was lost.');
    return path;
  }
  // GB-24 calls answer with the plain check; r5 screens also need its .signal extras
  const sig = async promise => { const c = await promise; return c && c.id && !c.signal ? rpc('ws_signal_check_v1', {p_check: c.id}) : c; };
  const urls = new Map();
  return {
    actor, role, current,
    home: () => rpc('ws_home_v1'),
    findUnits: q => rpc('ws_find_units_v1', {p_q: q}),
    options: type => rpc('ws_options_v1', {p_unit_type: type}),
    start: ({unit, label, site, type, kind}) => rpc('ws_start_v1', {p_unit: unit, p_label: label, p_site: site || null, p_unit_type: type, p_kind: kind}),
    check: id => rpc('ws_signal_check_v1', {p_check: id}),
    async saveSelection(check, draft) {
      for (const c of draft.cameras) if (!c.model && c.labelFile && !c.labelPath) c.labelPath = await upload(check, c.labelFile);
      if (draft.recorderLabelFile && !draft.recorderLabelPath) draft.recorderLabelPath = await upload(check, draft.recorderLabelFile);
      const p = selectionPayload(draft);
      return sig(rpc('ws_save_selection_v1', {p_check: check, p_no_recorder: p.noRecorder, p_recorder: p.recorder,
        p_recorder_not_on_file: p.recorderNotOnFile, p_recorder_label_path: p.recorderLabelPath, p_system: p.system, p_cameras: p.cameras}));
    },
    setItem: (item, result, {value = null, reason = null, note = null} = {}) =>
      sig(rpc('ws_set_item_v1', {p_item: item, p_result: result, p_value: value, p_reason: reason, p_note: note})),
    async addPhoto(check, item, file) { return rpc('ws_add_photo_v1', {p_item: item, p_path: await upload(check, file)}); },
    async testMode(check, on, file) { return rpc('ws_test_mode_v1', {p_check: check, p_on: on, p_path: await upload(check, file)}); },
    async walk(check, camera, received, eventIso, file) {
      return rpc('ws_walk_v1', {p_camera: camera, p_received: received, p_event_time: received ? eventIso : null,
        p_path: received ? await upload(check, file) : null});
    },
    submit: check => sig(rpc('ws_submit_v1', {p_check: check})),
    sendBack: (check, reason, items) => sig(rpc('ws_send_back_v1', {p_check: check, p_reason: reason, p_items: items})),
    async signOff(check, x, y, file, override) {
      return rpc('ws_sign_off_v1', {p_check: check, p_x: x, p_y: y, p_path: await upload(check, file), p_override: override || null});
    },
    cancel: (check, reason) => sig(rpc('ws_cancel_v1', {p_check: check, p_reason: reason})),
    waiveItem: (item, reason) => sig(rpc('ws_waive_item_v1', {p_item: item, p_reason: reason})),
    waiveWalk: (camera, reason) => sig(rpc('ws_waive_walk_v1', {p_camera: camera, p_reason: reason})),
    mapModel: (check, camera, model, reason) => sig(rpc('ws_map_model_v1', {p_check: check, p_camera: camera, p_model: model, p_reason: reason})),
    hidePhoto: (evidence, reason) => rpc('ws_hide_photo_v1', {p_evidence: evidence, p_reason: reason}),
    quiet: () => rpc('ws_quiet_v1'),
    importRows: (readAt, rows) => rpc('ws_import_v1', {p_source: 'csv', p_read_at: readAt, p_rows: rows}),
    mapName: (row, camera, legacyUnit) => rpc('ws_map_name_v1', {p_site: row.site, p_unit: row.unit, p_camera: row.camera,
      p_unit_camera: camera || null, p_legacy_unit: legacyUnit || null}),
    ack: (alert, note) => rpc('ws_ack_v1', {p_alert: alert, p_note: note}),
    placement: (unit, placement, reason) => rpc('ws_placement_v1', {p_unit: unit, p_placement: placement, p_reason: reason}),
    // r5 Signal Jobs: every check comes back with its r5 extras (trigger, ticket, steps, proofs) under .signal
    signalStart: ({unit, label, site, type, trigger, ticket, positions}) => rpc('ws_signal_start_v1', {p_unit: unit, p_label: label,
      p_site: site || null, p_unit_type: type, p_trigger: trigger, p_ticket: ticket, p_positions: positions?.length ? positions : null}),
    signalCheck: id => rpc('ws_signal_check_v1', {p_check: id}),
    jobs: () => rpc('ws_signal_jobs_v1'),
    async signalPhoto(check, item, file, covered) { return rpc('ws_signal_photo_v1', {p_item: item, p_path: await upload(check, file), p_covered: covered === true}); },
    async signalStep(check, camera, key, result, file, covered, note) {
      return rpc('ws_signal_step_v1', {p_check: check, p_camera: camera || null, p_key: key, p_result: result,
        p_path: file ? await upload(check, file) : null, p_covered: covered === true, p_note: note || null});
    },
    async signalTestMode(check, on, file, covered) { return rpc('ws_signal_test_mode_v1', {p_check: check, p_on: on, p_path: await upload(check, file), p_covered: covered === true}); },
    async signalWalk(check, camera, received, eventIso, file, covered, alertId, namesOk) {
      return rpc('ws_signal_walk_v1', {p_camera: camera, p_received: received, p_event_time: received ? eventIso : null,
        p_path: received && file ? await upload(check, file) : null, p_covered: covered === true, p_alert_id: alertId || null, p_names_ok: namesOk === true});
    },
    redactionOk: (check, ids) => rpc('ws_signal_redaction_ok_v1', {p_check: check, p_evidence: ids}),
    async signalSignOff(check, x, y, file, covered, override) {
      return rpc('ws_signal_sign_off_v1', {p_check: check, p_x: x, p_y: y, p_path: await upload(check, file), p_covered: covered === true, p_override: override || null});
    },
    closePickup: check => rpc('ws_signal_close_pickup_v1', {p_check: check}),
    report: check => rpc('ws_signal_report_v1', {p_check: check}),
    daily: run => rpc('ws_signal_daily_v1', {p_run: run || null}),
    runCheck: () => rpc('ws_signal_run_check_v1'),
    signalAck: (unit, camera, note) => rpc('ws_signal_ack_v1', {p_unit: unit, p_camera: camera || null, p_note: note}),
    signalImport: (kind, readAt, sha, rows, dropped) => rpc('ws_signal_import_v1', {p_kind: kind, p_read_at: readAt, p_sha256: sha, p_rows: rows, p_dropped: dropped}),
    mapRouter: (router, unit) => rpc('ws_signal_map_router_v1', {p_router: router, p_unit: unit}),
    settings: () => rpc('ws_signal_settings_v1'),
    saveSettings: s => rpc('ws_signal_save_settings_v1', {p_quiet_days: s.quietDays, p_stale_hours: s.staleHours, p_walk_window: s.walkWindowMin, p_check_time: s.checkTime}),
    confirm: (key, note) => rpc('ws_signal_confirm_v1', {p_key: key, p_note: note}),
    packets: () => rpc('ws_signal_packets_v1'),
    packetNew: p => rpc('ws_signal_packet_new_v1', {p_unit: p.unit, p_site: p.site || null, p_camera: p.camera, p_nvr_time: p.nvrTime, p_notes: p.notes || null}),
    async packetFile(packet, kind, file, covered) { return rpc('ws_signal_packet_file_v1', {p_packet: packet, p_kind: kind, p_path: await upload(packet, file), p_covered: covered === true}); },
    async photoUrl(path) {
      if (urls.has(path)) return urls.get(path);
      assert();
      const {data, error} = await context.db.storage.from(BUCKET).createSignedUrl(path, 300);
      if (error || !data?.signedUrl) throw new Error('Photo not available.');
      urls.set(path, data.signedUrl); setTimeout(() => urls.delete(path), 240000);
      return data.signedUrl;
    },
  };
}

// r5: a camera the job does not walk-test (§3) has no walk card at all
export function shape(data) {
  if (data && data.signal && data.selection?.cameras) {
    data.selection.cameras = data.selection.cameras.map(c => {
      const w = data.signal.walk?.[c.id];
      return w && w.inScope === false ? {...c, walk: null, outOfScope: true} : c;
    });
  }
  return data;
}

// Server messages are already written for people; drop database noise around them.
export function cleanError(message) {
  const m = String(message || '').replace(/^(ERROR|error):\s*/, '').replace(/\s*CONTEXT:.*$/s, '').trim();
  if (!m) return 'That did not save. Check your signal and try again.';
  if (/JWT|session/i.test(m)) return 'You are signed out. Sign in again; nothing you saved was lost.';
  if (/Failed to fetch|NetworkError|network/i.test(m)) return 'No signal right now. Nothing was lost: tap again when you have signal.';
  return m.length > 400 ? m.slice(0, 400) + '…' : m;
}
