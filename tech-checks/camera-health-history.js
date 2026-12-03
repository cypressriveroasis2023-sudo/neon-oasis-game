/* Read-only presentation of separate observation/attempt and success records.
 * A provider observation is not a direct ping, and a port response is not video proof.
 * Never infer a success from a failed attempt, a generic event, or a recovery timestamp.
 */
(function (root) {
  'use strict';
  const ttl = 20 * 60 * 1000;
  function timestamp(value, now = Date.now()) {
    if (value == null || value === '') return { at: null, state: 'missing' };
    // Stored timestamptz values must identify a real calendar date and timezone.
    // Date.parse alone silently normalizes impossible dates such as February 30.
    const parts = typeof value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(?:Z|[+-]\d{2}(?::\d{2})?)$/.exec(value) : null;
    const calendar = parts ? new Date(Date.UTC(+parts[1], +parts[2] - 1, +parts[3])) : null;
    const valid = parts && calendar.getUTCFullYear() === +parts[1] && calendar.getUTCMonth() === +parts[2] - 1 && calendar.getUTCDate() === +parts[3] && +parts[4] < 24 && +parts[5] < 60 && +parts[6] < 60;
    const at = valid ? Date.parse(value.replace(/([+-]\d{2})$/, '$1:00')) : NaN;
    if (!Number.isFinite(at) || at <= 0 || at > now) return { at: null, state: 'invalid' };
    return { at: new Date(at).toISOString(), state: now - at > ttl ? 'stale' : 'fresh' };
  }
  // Same 20-minute window as the board. A value that is stale, missing, or in
  // the future is grey Unknown. It is not online and it is not Down.
  function presentedHealth(status, observedAt, now = Date.now(), enabled = true) {
    const raw = String(status || '').trim().toLowerCase();
    const known = raw === 'online' ? 'online' : raw === 'offline' || raw === 'down' ? 'offline' : 'unknown';
    const chip = state => state === 'online'
      ? {state, label: 'ONLINE', color: '#2bff35'}
      : state === 'offline'
        ? {state, label: 'Down', color: '#ff2734'}
        : {state: 'unknown', label: 'Unknown', color: '#94a3b8'};
    if (!enabled) return chip(known);
    if (timestamp(observedAt, now).state !== 'fresh') return chip('unknown');
    return chip(known);
  }
  function format(value, now = Date.now()) {
    const time = timestamp(value, now);
    if (!time.at) return time.state === 'missing' ? 'Never recorded' : 'Unknown (invalid timestamp)';
    return new Intl.DateTimeFormat('en-US', {
      year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short'
    }).format(new Date(time.at));
  }
  function connectionSnapshot(health={},device) {
    const meta=health.port_status?._connection;
    const empty={...health,checked_at:null,overall_status:'unknown',ip_reachable:null,confirmed_outage:false,consecutive_failures:0,port_status:{}};
    if(device){const revision=device.connection_revision??0;if(meta){if(String(meta.revision)!==String(revision)||String(meta.ip||'')!==String(device.public_ip||'').replace(/\/32$/,''))return empty;}else if(revision!==0)return empty;}
    if(!meta||typeof meta!=='object'||Array.isArray(meta)){
      if(device&&/Star4Live live API|Control Center live API|^Reconeyez cloud event:/i.test(String(health.detail||'')))return empty;
      if(device&&['vigilant_control_center','reconeyez'].includes(device.source)&&!Object.entries(health.port_status||{}).some(([key,value])=>/^[1-9]\d{0,4}$/.test(key)&&typeof value?.online==='boolean'))return empty;
      return health;
    }
    return {...health,checked_at:typeof meta.checkedAt==='string'?meta.checkedAt:null,overall_status:['online','offline','unknown','verifying'].includes(meta.status)?meta.status:'unknown',ip_reachable:typeof meta.reachable==='boolean'?meta.reachable:null,confirmed_outage:meta.confirmedOutage===true,consecutive_failures:Number.isInteger(meta.consecutiveFailures)?meta.consecutiveFailures:0,detail:'Saved direct service-port observation'};
  }
  function port(health = {}, key, now = Date.now(), device) {
    health=connectionSnapshot(health,device);
    const results = health?.port_status;
    const result = results && typeof results === 'object' && !Array.isArray(results)
      && Object.prototype.hasOwnProperty.call(results, key) ? results[key] : null;
    // A configured/displayed port is not an attempted check. Do not turn absent,
    // malformed, or skipped evidence into a failed connection (or a success).
    if (!result || typeof result !== 'object' || Array.isArray(result)
      || !Object.prototype.hasOwnProperty.call(result, 'online')
      || typeof result.online !== 'boolean' || result.attempted === false) {
      return { state: 'unchecked', label: 'Not checked', at: null, latencyMs: null };
    }
    // Direct sweeps replace port_status and checked_at together. That timestamp
    // applies only to explicit results present in the snapshot. A per-port time,
    // when supplied, must be valid itself; an aggregate time cannot freshen it.
    const checked = timestamp(Object.prototype.hasOwnProperty.call(result, 'checked_at')
      ? result.checked_at : health.checked_at, now);
    const providerOnly = /Star4Live live API|Control Center live API|^Reconeyez cloud event:/i.test(String(health.detail || ''));
    if (checked.state !== 'fresh' || providerOnly) {
      return { state: 'unverified', label: 'No recent result', at: checked.at, latencyMs: null };
    }
    const latencyMs = result.online && typeof result.latency_ms === 'number'
      && Number.isFinite(result.latency_ms) && result.latency_ms >= 0 ? result.latency_ms : null;
    return { state: result.online ? 'responding' : 'failed',
      label: result.online ? 'Responding' : 'No response', at: checked.at, latencyMs };
  }
  // Describe the recorded direct attempt without turning an unconfirmed failure
  // into camera OFFLINE. Provider availability is presented independently.
  function directDiagnostic(device = {}, health = {}, now = Date.now()) {
    health = health && typeof health === 'object' && !Array.isArray(health) ? health : {};
    const meta = health.port_status?._connection;
    const malformed = health.port_status && Object.prototype.hasOwnProperty.call(health.port_status, '_connection')
      && (!meta || typeof meta !== 'object' || Array.isArray(meta));
    const snapshot = malformed ? {} : connectionSnapshot(health, device);
    const checked = timestamp(snapshot.checked_at, now);
    const results = snapshot.port_status;
    const attempts = results && typeof results === 'object' && !Array.isArray(results)
      ? Object.keys(results).filter(key => /^[1-9]\d{0,4}$/.test(key) && Number(key) <= 65535)
        .map(key => ({ port: Number(key), ...port(health, key, now, device) }))
        // A differently timed port result must not be attributed to this attempt.
        .filter(result => result.at && result.at === checked.at).sort((a, b) => a.port - b.port) : [];
    const responding = attempts.some(result => result.state === 'responding');
    const failed = attempts.some(result => result.state === 'failed');
    const state = checked.state !== 'fresh' ? 'unverified'
      : snapshot.ip_reachable === true && responding ? 'responding'
      : snapshot.ip_reachable === false && failed && !responding
        ? snapshot.confirmed_outage === true && snapshot.overall_status === 'offline' ? 'offline' : 'failed' : 'unverified';
    const label = { responding: 'Service reachable', failed: 'Check failed',
      offline: 'Confirmed service outage', unverified: 'Reachability unverified' }[state];
    const note = state === 'failed' ? 'Reachability unverified; outage not confirmed.'
      : state === 'responding' ? 'Service-port response only; video not verified.'
      : state === 'offline' ? 'Direct-service outage; provider camera status is separate.'
      : checked.state === 'stale' ? 'Previous result; not current.' : 'No recent verified direct result.';
    const ports = attempts.map(result => result.port);
    const detail = (ports.length ? (checked.state === 'stale' ? 'Previous attempted ports: ' : 'Attempted ports: ') + ports.join(', ') + '.' : 'No verified attempted ports.')
      + ' Last direct check: ' + format(snapshot.checked_at, now) + '. ' + note;
    return { state, label, checked, ports, detail };
  }
  // Saved destinations remain available regardless of diagnostic state. A port
  // number is not proof of HTTP: Unity client/service ports stay plain endpoints.
  function connections(device = {}, health = {}, address) {
    const ip = String(address || '').trim().replace(/\/32$/, '');
    if (!/^(?:\d{1,3}\.){3}\d{1,3}$/.test(ip) || ip.split('.').some(part => Number(part) > 255 || part.length > 1 && part.startsWith('0'))) return [];
    const validPort = value => /^(?:[1-9]\d{0,4})$/.test(String(value)) && Number(value) <= 65535;
    const expected = Array.isArray(device.expected_ports) ? device.expected_ports : [];
    const observed = health.port_status && typeof health.port_status === 'object' && !Array.isArray(health.port_status) ? Object.keys(health.port_status) : [];
    const ports = [...new Set([...expected, ...observed].filter(validPort).map(Number))].sort((a, b) => a - b);
    const labels = device.port_labels && typeof device.port_labels === 'object' ? device.port_labels : {};
    // No rule yet means no device URL. A late module must not leave a login link up.
    const blocked = typeof root.blocksDeviceLogin !== 'function' || root.blocksDeviceLogin(device);
    const result = [{address: ip, url: blocked ? null : 'http://' + ip, label: blocked ? 'Public IP' : 'Open public IP', port: null}];
    for (const value of ports) {
      const endpoint = ip + ':' + value;
      const protocol = value === 80 ? 'http' : value === 443 || value === 8443 ? 'https' : null;
      const label = typeof labels[value] === 'string' && labels[value].trim() ? labels[value] : 'Port ' + value;
      result.push({address: endpoint, url: blocked || !protocol ? null : protocol + '://' + ip + (value === 80 || value === 443 ? '' : ':' + value), label, port: value});
    }
    return result;
  }
  function record(device = {}, health = {}, group, now = Date.now()) {
    const provider = group === 'Vigilant' || group === 'Reconeyez';
    if(!provider)health=connectionSnapshot(health,device);
    const source = group === 'Vigilant' ? 'Star4Live provider' : group === 'Reconeyez' ? 'Reconeyez cloud' : 'Direct service-port check';
    const attempt = timestamp(provider ? device.source_last_seen_at : health.checked_at || device.last_health_checked_at, now);
    const success = timestamp(provider ? device.last_online_at : device.last_probe_online_at, now);
    const status = String(provider ? device.source_status || '' : health.overall_status || '').toLowerCase();
    let outcome = !attempt.at ? 'No verified result' : provider
      ? (['online', 'offline'].includes(status) ? 'Reported ' + status.toUpperCase() : 'Status unknown')
      : health.checked_at && health.ip_reachable === false ? 'No response'
      : health.checked_at && health.ip_reachable === true ? 'Service port responded'
      : 'Result unknown';
    if (attempt.state === 'stale') outcome += ' · Stale observation';
    return {
      device: String(device.device_name || device.unit_key || 'Resource'),
      attempt: { ...attempt, label: group === 'Reconeyez' ? 'Last cloud status update' : 'Last check attempted', source, outcome },
      success: { ...success, label: 'Last successful connection', source,
        note: provider ? source + ' reported online · Historical record' : 'Service-port response only · Historical record; video not verified' }
    };
  }
  function latest(records, kind) {
    const valid = records.filter(row => row[kind].at).sort((a, b) => Date.parse(b[kind].at) - Date.parse(a[kind].at));
    return valid[0] || records.find(row => row[kind].state === 'invalid') || records[0];
  }
  function escape(value) { return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c])); }
  function strip(devices, health, getGroup, now = Date.now()) {
    const records = devices.map(device => record(device, health[device.id] || {}, getGroup(device), now));
    const attemptRow = latest(records, 'attempt'), successRow = latest(records, 'success');
    if (!attemptRow || !successRow) return '';
    const cell = (row, kind) => {
      const data = row[kind];
      const date = data.at ? format(data.at, now) : data.state === 'invalid' ? 'Unknown (invalid timestamp)' : 'Never recorded';
      const note = kind === 'attempt' ? data.source + ' · ' + data.outcome : data.at ? data.note : 'No verified successful connection time';
      const identity = devices.length > 1 ? row.device + ' · ' : '';
      return '<div class="time-' + (kind === 'attempt' ? 'attempt' : 'history') + '"><span>' + escape(data.label) + '</span><b>' + escape(date) + '</b><small>' + escape(identity + note) + '</small></div>';
    };
    return '<div class="unit-time-strip" aria-label="Connection check history">' + cell(attemptRow, 'attempt') + cell(successRow, 'success') + '</div>';
  }
  root.CameraHealthHistory = { timestamp, format, port, connections, record, strip, connectionSnapshot, directDiagnostic, presentedHealth };
})(globalThis);
