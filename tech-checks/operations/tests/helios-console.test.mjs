import test from 'node:test';
import assert from 'node:assert/strict';
import {consoleReading, consoleSources, readingClock, signed, solarBars} from '../src/heliosConsole.ts';

// The Helios unit console's numbers. Every record is synthetic.
const NOW = new Date(2026, 11, 15, 21, 11, 0).getTime();
const unit = {installationId: 3100001, name: 'HELIOS 001', portalUrl: 'https://vrm.victronenergy.com/installation/3100001/dashboard', embedUrl: null};
const at = (min = 1) => new Date(NOW - min * 60000).toISOString();
const m = (metric, value, unit, observedAt = at(), source = 'system', instance = 0) => ({metric, value, unit, observedAt, source, instance});
const row = (measurements, errorCode = null) => [{installationId: 3100001, name: 'HELIOS 001', lastAttemptAt: at(0), errorCode, measurements}];
const night = [m('battery_soc', 45, '%'), m('battery_voltage', 22.2, 'V'), m('battery_current', -1.5, 'A'), m('battery_power', -33, 'W'), m('solar_power', 0, 'W'), m('load_power', 33, 'W')];

test('a current night reading reads as on Victron: 45%, 22.20 V, minus 33 W, discharging', () => {
  const r = consoleReading(unit, row(night), NOW);
  assert.equal(r.state, 'discharging'); assert.equal(r.fresh, true); assert.equal(r.tone, 'fair');
  assert.deepEqual([r.soc, r.volts, r.amps, r.battW, r.solarW, r.loadW], [45, 22.2, -1.5, -33, 0, 33]);
  assert.equal(r.story, 'Running on battery: 33 W out, no sun.');
  assert.equal(r.solarShare, 0); assert.ok(r.loadShare > 0 && r.loadShare <= 1);
  assert.equal(signed(r.battW), '\u221233'); assert.equal(signed(r.amps, 1), '\u22121.5'); assert.equal(signed(null), '--');
});

test('charging, full and idle come from the battery power, not from a guess', () => {
  const day = [m('battery_soc', 60, '%'), m('battery_power', 220, 'W'), m('solar_power', 253, 'W'), m('load_power', 33, 'W')];
  const charging = consoleReading(unit, row(day), NOW);
  assert.equal(charging.state, 'charging');
  assert.equal(charging.story, 'The sun is covering the 33 W load and putting 220 W into the battery.');
  assert.equal(consoleReading(unit, row([m('battery_soc', 100, '%'), m('battery_power', 2, 'W'), m('solar_power', 40, 'W'), m('load_power', 33, 'W')]), NOW).state, 'full');
  assert.equal(consoleReading(unit, row([m('battery_soc', 70, '%'), m('battery_power', 1, 'W')]), NOW).state, 'idle');
});

test('an old reading keeps its battery number but is never drawn as current', () => {
  const old = night.map(x => ({...x, observedAt: at(9 * 24 * 60)}));
  const r = consoleReading(unit, row(old), NOW);
  assert.equal(r.state, 'old'); assert.equal(r.fresh, false); assert.equal(r.tone, 'stale'); assert.equal(r.soc, 45);
  assert.deepEqual([r.volts, r.amps, r.battW, r.solarW, r.loadW], [null, null, null, null, null]);
  assert.equal(r.solarShare, 0); assert.equal(r.loadShare, 0); assert.equal(r.story, '');
  assert.equal(r.lastSeen, old[0].observedAt);
});

test('no reading, a failed read and an unavailable installation each say so', () => {
  assert.equal(consoleReading(unit, [], NOW).state, 'none');
  const failed = consoleReading(unit, row(night, 'provider'), NOW);
  assert.equal(failed.state, 'old'); assert.equal(failed.error, true); assert.equal(failed.battW, null);
  assert.equal(consoleReading({...unit, available: false}, row(night), NOW).state, 'unavailable');
});

test("Victron's own alarm turns the battery red and is carried to the Alerts tab", () => {
  const r = consoleReading(unit, row([...night, m('low_soc_alarm', 2, 'state')]), NOW);
  assert.equal(r.tone, 'low'); assert.deepEqual(r.alarms, [{kind: 'Low battery', level: 2}]);
});

test('the side arcs are measured against the unit\'s own recent peak and never overfill', () => {
  const s = Math.floor(NOW / 1000), points = [[s - 7200, 80, 300, 260], [s - 3600, 85, 150, 110], [s - 600, 86, 20, -15]];
  const r = consoleReading(unit, row([m('battery_soc', 86, '%'), m('battery_power', 115, 'W'), m('solar_power', 150, 'W'), m('load_power', 35, 'W')]), NOW, points);
  assert.equal(r.solarShare, 0.5);
  const over = consoleReading(unit, row([m('battery_soc', 86, '%'), m('battery_power', 900, 'W'), m('solar_power', 950, 'W'), m('load_power', 400, 'W')]), NOW, points);
  assert.equal(over.solarShare, 1); assert.equal(over.loadShare, 1);
});

test('the solar charger\'s own count gives today\'s yield', () => {
  const mppt = {observedAt: Math.floor(NOW / 1000) - 60, yieldToday: 0.62, yieldYesterday: 1.1, peakToday: 310, peakYesterday: 330, panelVolts: 38, errorCode: 0};
  const r = consoleReading(unit, row(night), NOW, null, mppt);
  assert.equal(r.madeToday, 0.62); assert.equal(r.panelVolts, 38);
  assert.equal(consoleReading(unit, row(night), NOW, null, {...mppt, observedAt: Math.floor(NOW / 1000) - 3 * 3600}).panelVolts, null);
});

test('each reporting source is listed once with its own newest readings', () => {
  const list = consoleSources(row([...night, m('battery_soc', 44, '%', at(2), 'battery', 512), m('solar_power', 0, 'W', at(90), 'solarcharger', 279), m('low_soc_alarm', 0, 'state')])[0], NOW);
  assert.deepEqual(list.map(s => s.label), ['System', 'Battery monitor 512', 'Solar charger 279']);
  assert.equal(list[0].line, '45% \u00b7 22.20 V \u00b7 \u22121.5 A \u00b7 \u221233 W \u00b7 solar 0 W \u00b7 loads 33 W');
  assert.deepEqual(list.map(s => s.fresh), [true, true, false]);
});

test('solar bars are the last 24 clock hours, oldest first, and an hour with no reading stays blank', () => {
  const hour = new Date(NOW); hour.setMinutes(0, 0, 0);
  const h = hour.getTime() / 1000;
  const bars = solarBars([[h - 7 * 3600 + 60, 80, 200, 150], [h - 7 * 3600 + 1800, 81, 100, 60], [h + 300, 60, 0, -33]], NOW);
  assert.equal(bars.length, 24); assert.equal(bars[23].from, h); assert.equal(bars[23].watts, 0);
  assert.equal(bars[16].watts, 150); assert.equal(bars[0].watts, null);
  assert.equal(solarBars(null, NOW).every(b => b.watts === null), true);
});

test('a reading from today shows its time and an older one its day', () => {
  assert.match(readingClock(at(1), NOW), /9:10/);
  assert.match(readingClock(at(9 * 24 * 60), NOW), /Dec 6/);
  assert.equal(readingClock(undefined, NOW), '');
});
