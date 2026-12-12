import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// 28 Nov 2026, James: Wall-E goes with a Recon and is just equipment; Spotter 052 and 088 are
// witnesses, watched but not monitored. They count in the field at their mHelp site and on the
// map, but are never Unknown.
const src = readFileSync(new URL('../src/cosBoard/boardApp.ts', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/cosBoard/boardStyle.ts', import.meta.url), 'utf8');
const pick = re => { const m = src.match(re); assert.ok(m, String(re)); return m[0]; };

test('only Wall-E and the two named witness Spotters are not monitored', () => {
  const body = pick(/const WITNESS_PIDS = [^\n]+\nconst notMonitored = [^\n]+/);
  const {notMonitored, WITNESS_PIDS} = new Function(body.replace(/^const /gm, 'var ') + '\nreturn {notMonitored, WITNESS_PIDS};')();
  assert.deepEqual(WITNESS_PIDS, {'1713914': 'Spotter 052', '2036036': 'Spotter 088'});
  assert.equal(notMonitored({cat: 'Wall-E', id: '1713609'}), true);
  assert.equal(notMonitored({cat: 'Wall-E', id: '2144841'}), true);
  assert.equal(notMonitored({cat: 'Spotter', id: '1713914'}), true);
  assert.equal(notMonitored({cat: 'Spotter', id: 2036036}), true);
  for (const r of [{cat: 'Spotter', id: '2264694'}, {cat: 'Sniper ES', id: '1832148'}, {cat: 'Recon II', id: '2034052'}, {cat: 'Spotter', id: 'toString'}]) assert.equal(notMonitored(r), false, JSON.stringify(r));
});

test('a not-monitored unit is its own state: field, on the map, never Unknown', () => {
  assert.match(src, /nm:"Not monitored"/);
  assert.match(src, /status: nm \? "nm" : place==="field" \? "unknown" : "shop"/);
  // Exercise the actual classifier for a witness, ordinary camera and support equipment.
  const classifier = pick(/function pseudo\(r,[\s\S]*?\}; \}/);
  const witness = pick(/const WITNESS_PIDS = [^\n]+\nconst notMonitored = [^\n]+/);
  const pseudo = new Function('famOfCat', 'S', witness + '\n' + classifier + '\nreturn pseudo;')(() => 'SP', {edits:{}});
  const row = {id:'1713914', cat:'Spotter', label:'Synthetic witness', place:'field'};
  assert.equal(pseudo(row).status, 'nm');
  assert.equal(pseudo({...row,place:'shop'}).status, 'shop');
  assert.equal(pseudo({...row,id:'fixture-camera'}).status, 'unknown');
  assert.equal(pseudo({...row,id:'fixture-support'},true).status, 'nm');
  // The four camera counts and the TV list never include it.
  // James, 12 Dec 2026: every screen counts with the one rule (countsOf); the change log keeps only the four camera counts.
  assert.match(src, /function countNow\(\)\{ const a=S\.meta \? countsOf\(allViews\(\)\) : \{\}; return \{down:a\.down\|\|0,issues:a\.issues\|\|0,unknown:a\.unknown\|\|0,up:a\.up\|\|0\}; \}/);
  assert.match(src, /const countable = \(v:any\) => v\.status!=="unknown" \|\| \(v\.place==="field" && \(!v\.mhOnly \|\| \(v\.fam!=="Other" && !v\.nm\)\)\);/);
  // It stays on the map with its own colour, and out of the punch list's "Field, no camera feed".
  assert.match(src, /nm:"var\(--nm\)"/);
  assert.match(src, /if\(r\.place==="field" && notMonitored\(r\)\) return;/);
  assert.match(css, /\.s-nm\{--c:var\(--nm\)\}/);
});
