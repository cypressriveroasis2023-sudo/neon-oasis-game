import test from 'node:test';
import assert from 'node:assert/strict';
import { centralDay, centralHour, message, unitName } from './summary.ts';

test('6:45 Central in winter and summer', () => {
  assert.equal(centralHour(new Date('2026-12-30T12:45:00Z')), 6);
  assert.equal(centralHour(new Date('2026-07-01T11:45:00Z')), 6);
  assert.equal(centralDay(new Date('2026-12-30T12:45:00Z')), '2026-12-30');
});

test('groups field units by what to do, with the site', () => {
  const row = { unit: 'SPOTTER247', cameras: 1, total: 1, since: '2026-12-29T19:00:00Z', router: 'offline', customer: 'A & B <Yard>', address: '1 Main St' };
  const m = message({ units: [row], shop: 2 }, new Date('2026-12-30T12:45:00Z'));
  assert.equal(m.title, 'COS morning: 1 field unit needs attention');
  assert.match(m.text, /SEND A TECH \(1\)/);
  assert.match(m.text, /Spotter 247 - camera down, 18 hr \(since Dec 29, 1:00 PM\)/);
  assert.match(m.html, /A &amp; B &lt;Yard&gt;/);
  assert.match(m.text, /2 shop units are also offline/);
  assert.equal(message({ units: [], shop: 0 }, new Date()).title, 'COS morning: all field units answering');
  assert.equal(unitName('SNIPER 2 347'), 'Sniper 2-347');
  assert.equal(unitName('SOLARSPOTTER 049'), 'Solar Spotter 049');
});
