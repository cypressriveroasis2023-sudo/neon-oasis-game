/* One rule for a one-tap login to a camera or recorder.
   Block ip_check / Avigilon (Snipers and CAM V included) and unit_key SPOTTER 179.
   Loaded as a classic script by the Camera Health pages. The Operations app
   evaluates this same file. Router pages and InHand :8080 links are not this rule. */
export function blocksDeviceLogin(subject, cam) {
  if (!subject || typeof subject !== 'object') return false;
  var read = function (value) { return value == null ? '' : String(value); };
  var key = read(subject.k || subject.unitKey || subject.unit_key || subject.unit).trim().replace(/\s+/g, ' ').toUpperCase();
  if (key === 'SPOTTER 179') return true;
  var source = read(subject.s || subject.source || (subject.u && subject.u.s)).trim().toLowerCase();
  if (source === 'a' || source === 'ip_check') return true;
  var fam = read(subject.fam || subject.family).trim();
  if (fam === 'Avigilon' || /avigilon/i.test(fam)) return true;
  var profile = read(subject.monitoring_profile || subject.profile).trim().toLowerCase();
  if (profile === 'sniper' || profile === 'avigilon' || profile === 'camv') return true;
  var parts = [key, read(subject.name), read(subject.nm), read(subject.device_name), read(subject.type), read(subject.device_type), read(subject.device_model), read(subject.tech_check_unit_type), fam, profile];
  if (cam && typeof cam === 'object') parts.push(read(cam.name), read(cam.model), read(cam.type));
  var blob = parts.join(' ');
  if (/sniper\s+alibi/i.test(blob) && source !== 'a' && source !== 'ip_check' && fam !== 'Avigilon') return false;
  if (/\bsniper\b/i.test(blob)) return true;
  if (/\bcam\s*-?\s*v\b/i.test(blob) || /\bcamv\b/i.test(blob)) return true;
  if (/avigilon/i.test(blob)) return true;
  return false;
}
globalThis.blocksDeviceLogin = blocksDeviceLogin;
