import test from 'node:test';
import assert from 'node:assert/strict';
import {daylightHours, deployCheck, deployStart, newlyDeployed} from '../src/vrmDeployCheck.ts';
import {victronNeedsAttention} from '../src/victronAttention.ts';

const H = 3600, local = (d, h, m = 0) => Math.round(new Date(2026, 10, d, h, m).getTime() / 1000);
const run = (from, to, f) => { const pts = []; for (let t = from; t <= to; t += 1800) pts.push(f(t)); return pts; };
const day = t => { const h = new Date(t * 1000).getHours(); return h >= 9 && h < 16; };
const healthy = t => [t, day(t) ? 98 : 80, day(t) ? 300 : 0, day(t) ? 200 : -30];

test('a run of readings after 6+ hours off is a fresh start; a steady unit is not', () => {
  const fleetStart = local(25, 0);
  assert.equal(deployStart(run(local(25, 0), local(27, 12), healthy), fleetStart), null);
  const moved = [[local(10, 9), 90, 0, 0], ...run(local(27, 8), local(27, 12), healthy)];   // old Shop seed point, then on at site
  assert.equal(deployStart(moved, fleetStart), local(27, 8));
  assert.equal(deployStart(run(local(26, 14), local(27, 12), healthy), fleetStart), local(26, 14));  // first reading well after the rest
  assert.equal(deployStart(run(local(25, 2), local(27, 12), healthy), fleetStart), null);           // same start as the rest
  assert.equal(deployStart([], fleetStart), null);
});

test('several units "starting" in the same hour is a sync outage, not deploys; Shop units are skipped', () => {
  const history = new Map([[1, run(local(25, 0), local(27, 12), healthy)]]);
  for (let id = 2; id <= 6; id++) history.set(id, [...run(local(25, 0), local(26, 0), healthy), ...run(local(27, 8), local(27, 12), healthy)]);
  const units = [1, 2, 3, 4, 5, 6].map(id => ({installationId: id, name: 'HELIOS 00' + id}));
  assert.deepEqual(newlyDeployed(units, history, () => true), []);
  history.set(7, [[local(10, 9), 90, 0, 0], ...run(local(27, 9), local(27, 12), healthy)]);
  units.push({installationId: 7, name: 'HELIOS 007'});
  assert.deepEqual(newlyDeployed(units, history, () => true).map(u => u.name), ['HELIOS 007']);
  assert.deepEqual(newlyDeployed(units, history, name => name !== 'HELIOS 007'), []);
});

test('daylight hours count 9 AM to 4 PM only', () => {
  assert.equal(daylightHours(local(27, 6), local(27, 11)), 2);
  assert.equal(daylightHours(local(26, 15), local(27, 10)), 2);
  assert.equal(daylightHours(local(27, 17), local(27, 23)), 0);
});

const mpptOk = now => ({observedAt: now / 1000 - 300, yieldToday: 0.5, yieldYesterday: null, peakToday: 300, peakYesterday: null, panelVolts: 38, errorCode: 0});

test('a good setup: waits for what has not happened yet, then passes everything', () => {
  const since = local(27, 7), early = local(27, 8) * 1000;
  const a = deployCheck({installationId: 1, name: 'HELIOS 012', since, fresh: true, hasBattery: true, points: run(since, local(27, 8), healthy), mppt: mpptOk(early)}, early);
  assert.deepEqual(a.checks.map(c => c.state), ['ok', 'ok', 'ok', 'wait', 'wait', 'wait']);
  assert.equal(a.failed.length, 0); assert.equal(a.done, false);
  const later = local(28, 10) * 1000;
  const b = deployCheck({installationId: 1, name: 'HELIOS 012', since, fresh: true, hasBattery: true, points: run(since, local(28, 10), healthy), mppt: mpptOk(later)}, later);
  assert.deepEqual(b.checks.map(c => [c.label, c.state]), [['Reporting to Victron', 'ok'], ['Battery reading', 'ok'], ['Solar charger', 'ok'], ['Panels producing', 'ok'], ['Charged to full', 'ok'], ['First night', 'ok']]);
  assert.equal(b.done, true);
});

test('panels not wired: no solar after daylight, battery never fills, first night drops low', () => {
  const since = local(27, 7), now = local(28, 8) * 1000;
  let soc = 70; const points = run(since, local(28, 8), t => [t, (soc = Math.max(5, soc - 1.2)), 0, -30]);
  const d = deployCheck({installationId: 1, name: 'HELIOS 012', since, fresh: true, hasBattery: true, points, mppt: {...mpptOk(now), panelVolts: 2, errorCode: 0}}, now);
  assert.deepEqual(d.failed.map(c => c.label), ['Panels producing', 'Charged to full', 'First night']);
  assert.match(d.failed[0].note, /^nothing in 7 h of daylight$/);
});

test('Needs attention lists a failed setup near the top, even when the unit has other lines', () => {
  const now = Date.parse('2026-11-27T18:00:00Z'), at = m => new Date(now - m * 60000).toISOString();
  const units = [{installationId: 12, name: 'HELIOS 012', portalUrl: 'https://vrm.victronenergy.com/installation/12/dashboard', embedUrl: null}];
  const rows = [{installationId: 12, name: 'HELIOS 012', lastAttemptAt: at(1), errorCode: null, measurements: [{metric: 'battery_soc', value: 15, unit: '%', source: 'system', instance: 0, observedAt: at(2)}]}];
  const deploys = [{installationId: 12, name: 'HELIOS 012', since: now / 1000 - 6 * H, checks: [], done: false,
    failed: [{label: 'Panels producing', state: 'fail', note: 'nothing in 4 h of daylight'}, {label: 'Solar charger', state: 'fail', note: 'not seen'}]}];
  const list = victronNeedsAttention(units, rows, [{unitNumber: 'HELIOS 012', placement: 'FIELD'}], now, null, null, null, null, deploys);
  assert.deepEqual(list.map(i => [i.kind, i.line]), [
    ['deploy', 'Just set up · panels producing (nothing in 4 h of daylight), solar charger (not seen)'],
    ['low', 'Low battery · 15%']]);
});

import {darkHours, withoutSun} from '../src/vrmHistory.ts';
test('Without sun: all-day use (night draw after dark, daytime load in daylight), counted to empty', () => {
  const now = new Date(2026, 10, 28, 7, 30).getTime(), N = now / 1000, pts = [];
  for (let t = N - 40 * 3600; t <= N; t += 1800) { const h = new Date(t * 1000).getHours(), dark = h < 6 || h >= 19, sun = h >= 10 && h < 16;
    pts.push([t, 82, sun ? 300 : 0, dark ? -36 : sun ? 271 : -30]); }       // daytime load 300 - 271 = 29 W
  assert.equal(darkHours(new Date(now)), 13.8);
  const r = withoutSun(pts, now);
  assert.deepEqual(r, {fromNow: 2.9, full: 3.5, safe: 2.8, watts: 33, soc: 82, usedWh: 793});   // GAGO DD3 2772 Wh at 33 W all day
  assert.equal(withoutSun(pts.slice(0, -4), now), null);                    // last reading too old
  assert.equal(withoutSun([], now), null);
  assert.ok(darkHours(new Date(2026, 5, 21)) < 10.5 && darkHours(new Date(2026, 11, 21)) > 13.5);
});

import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {batteryFadeLine, batteryHealth, healthLabel, healthReadout} from '../src/vrmHistory.ts';
test('battery health: night energy out over the charge it took, against the DD3 rating', () => {
  const start = Math.round(new Date(2026, 10, 27, 19, 0).getTime() / 1000), pts = [];
  // Judged the afternoon after this night, so the freshness rule does not depend on the wall clock.
  const now = new Date(2026, 10, 28, 14, 0).getTime();
  // 11 hours after dark at 36 W, 30 Wh per 1% → ~13 points down: a healthy 3.0 kWh battery.
  for (let i = 0; i <= 22; i++) pts.push([start + i * 1800, 96 - i * 0.6, 0, -36]);
  const h = batteryHealth(pts, now);
  assert.equal(h.nights, 1); assert.ok(h.capacityWh > 2900 && h.capacityWh < 3100, String(h.capacityWh)); assert.equal(healthLabel(h), '100%+');
  // A worn battery: same draw, the charge falls twice as fast → about half the energy.
  const worn = pts.map(([t, s, sw, bw], i) => [t, 96 - i * 1.2, sw, bw]);
  const w = batteryHealth(worn, now); assert.ok(w.health < 0.6, String(w.health)); assert.match(healthLabel(w), /^\d+%$/);
  // Daytime, charging, or too small a drop: no reading.
  assert.equal(batteryHealth(pts.map(([t, s]) => [t, s, 200, 150]), now), null);
  assert.equal(batteryHealth(pts.slice(0, 6), now), null);
  assert.equal(batteryHealth([], now), null);
  // A 2-hour hole in the night is skipped, not counted as a worn battery.
  const gapped = pts.filter((_, i) => i < 8 || i > 12);
  assert.equal(batteryHealth(gapped, now), null);
  // The newest night 3 days later is Unknown, not the old percent.
  assert.equal(batteryHealth(pts, new Date(2026, 10, 31, 14, 0).getTime()), null);
  assert.equal(healthReadout(null), 'Unknown');
  assert.equal(healthReadout(h).includes('%'), true);
  assert.equal(batteryFadeLine(null, h.capacityWh), null);
  assert.equal(batteryFadeLine(undefined, undefined), null);
  const sql = readFileSync(new URL('../../docs/db-changes/20261130_cos_vrm_battery_health_gaps.sql', import.meta.url), 'utf8');
  const fn = sql.slice(sql.indexOf('create or replace function cos_vrm_private.battery_health_refresh'), sql.indexOf('-- ===== ROLLBACK'));
  assert.match(fn, /sum\(soc - soc2\)/);
  assert.match(fn, /bool_or\(t2 - t > interval '1 hour'\)/);
  assert.match(fn, /0\.8 \* 11 \* 3600/);
  assert.doesNotMatch(fn, /max\(soc\) - min\(soc2\)/);
});

test('battery_health_refresh SQL saves a clean night, drops a 2-hour hole, keeps 45 minutes, and skips thin coverage', async () => {
  const sql = readFileSync(new URL('../../docs/db-changes/20261130_cos_vrm_battery_health_gaps.sql', import.meta.url), 'utf8');
  const apply = sql.slice(sql.indexOf('-- ===== APPLY ====='), sql.indexOf('-- ===== ROLLBACK'));
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create schema cos_vrm_private;
    create table cos_vrm_private.power_history (
      installation_id bigint, observed_at timestamptz, soc numeric, battery_w numeric, solar_w numeric);
    create table cos_vrm_private.battery_health_nights (
      installation_id bigint not null, night date not null,
      energy_wh numeric not null check (energy_wh > 0),
      soc_drop numeric not null check (soc_drop >= 8),
      capacity_wh integer not null check (capacity_wh between 200 and 20000),
      saved_at timestamptz not null default now(),
      primary key (installation_id, night));
  `);
  const rollback = sql.slice(sql.indexOf('-- ===== ROLLBACK'));
  const restored = [];
  let inFn = false;
  for (const line of rollback.split('\n')) {
    if (line.startsWith('-- create or replace function')) inFn = true;
    if (!inFn) continue;
    restored.push(line.slice(3));
    if (line.startsWith('-- end $$')) break;
  }
  await db.exec(restored.join('\n'));
  const before = await db.query(`select md5(p.prosrc) as h from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'cos_vrm_private' and p.proname = 'battery_health_refresh'`);
  assert.equal(before.rows[0].h, '9fe3ccd9a20f505f6769970cc7229e3a');
  await db.exec(apply);
  const finger = await db.query(`select md5(p.prosrc) as h from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'cos_vrm_private' and p.proname = 'battery_health_refresh'`);
  assert.equal(finger.rows[0].h, '15bbd99a11621551b849491b469a665e');
  // 30-minute samples across 19:00-06:00 Chicago. A hole skips the open interval (from, to).
  const load = async (id, day, {holeFrom = null, holeMin = 0, skipUntilMin = 0, stepMin = 30, watts = -36, dropPerHour = 1.2, hours = 11} = {}) => {
    const start = Date.parse(day + 'T19:00:00-06:00');
    const hole0 = holeFrom == null ? null : start + holeFrom * 60000;
    const stop = start + hours * 3600000;
    for (let t = start; t <= stop; t += stepMin * 60000) {
      if (t < start + skipUntilMin * 60000) continue;
      if (hole0 != null && t > hole0 && t < hole0 + holeMin * 60000) continue;
      const into = (t - start) / 3600000;
      await db.query('insert into cos_vrm_private.power_history values ($1,$2,$3,$4,0)', [id, new Date(t).toISOString(), 96 - into * dropPerHour, watts]);
    }
  };
  await load(1, '2026-11-20');                                          // clean: 3000 Wh
  await load(1, '2026-11-21', {holeFrom: 180, holeMin: 120, watts: -52.7, dropPerHour: 20 / 11}); // 22:00 to 00:00 missing
  await load(1, '2026-11-22', {holeFrom: 180, holeMin: 45, stepMin: 15}); // 45 minutes, still inside 1 hour
  await load(1, '2026-11-23', {hours: 8});                               // 8 of 11 hours: under 80%
  await load(2, '2026-11-20', {skipUntilMin: 120, hours: 6});            // history starts at 21:00; the 19:00 start has aged out
  // One hour of charging in the middle. The charge is not wear, so it is left out of the drop.
  // max(soc) - min(soc2) still spans it, and would save a different capacity.
  {
    const start = Date.parse('2026-11-24T19:00:00-06:00');
    const charge0 = start + 4 * 3600000, charge1 = charge0 + 3600000;
    let soc = 90;
    for (let t = start, prev = null; t <= start + 11 * 3600000; prev = t, t += 1800000) {
      if (prev != null) {
        const hours = (t - prev) / 3600000;
        const charging = prev >= charge0 && prev < charge1;
        soc += charging ? 8 * hours : -1.2 * hours;
      }
      const charging = t >= charge0 && t < charge1;
      await db.query('insert into cos_vrm_private.power_history values ($1,$2,$3,$4,0)', [1, new Date(t).toISOString(), soc, charging ? 80 : -36]);
    }
  }
  const old = await db.query(`
    with p as (
      select h.installation_id, h.observed_at t, h.soc, h.battery_w bw, h.solar_w sw,
        lead(h.observed_at) over w t2, lead(h.soc) over w soc2, lead(h.battery_w) over w bw2, lead(h.solar_w) over w sw2,
        ((h.observed_at at time zone 'America/Chicago') - interval '12 hours')::date night
      from cos_vrm_private.power_history h
      window w as (partition by h.installation_id order by h.observed_at)),
    nights as (
      select installation_id, night, sum(-(bw + bw2) / 2 * extract(epoch from t2 - t) / 3600) wh, max(soc) - min(soc2) soc_drop, count(*) k
      from p
      where t2 - t <= interval '1 hour' and t2 > t and bw < 0 and bw2 < 0 and coalesce(sw, 0) < 5 and coalesce(sw2, 0) < 5
        and soc is not null and soc2 is not null
        and (extract(hour from t at time zone 'America/Chicago') >= 19 or extract(hour from t at time zone 'America/Chicago') < 6)
      group by 1, 2)
    select installation_id, night::text, round(wh / soc_drop * 100)::int cap
    from nights where k >= 8 and soc_drop >= 8 and wh > 0`);
  const oldCap = (id, night) => old.rows.find(r => r.installation_id === id && r.night === night)?.cap;
  assert.equal(oldCap(1, '2026-11-20'), 3000);
  assert.equal(oldCap(1, '2026-11-21'), 2372);   // the worn-battery bug: the hole's charge is counted, its energy is not
  assert.equal(oldCap(1, '2026-11-24'), undefined); // max-min across the charge is under 8, so the old formula saves nothing
  await db.query(`insert into cos_vrm_private.battery_health_nights (installation_id, night, energy_wh, soc_drop, capacity_wh)
    values (1, '2026-11-21', 474.3, 20, 2372), (2, '2026-11-20', 396, 13.2, 3000)`);
  await db.query('select cos_vrm_private.battery_health_refresh()');
  const saved = await db.query(`select installation_id, night::text, capacity_wh from cos_vrm_private.battery_health_nights order by 1, 2`);
  const got = saved.rows.map(r => [r.installation_id, r.night, r.capacity_wh]);
  assert.deepEqual(got, [
    [1, '2026-11-20', 3000],   // clean night, same capacity as the old function
    [1, '2026-11-22', 3000],   // a 45-minute hole is still inside 1 hour
    [1, '2026-11-24', 3000],   // the charging hour is left out of the drop; max-min would not save 3000
    [2, '2026-11-20', 3000],   // start of the night has aged out of the 8-day history: the old row stays
  ]);
});
