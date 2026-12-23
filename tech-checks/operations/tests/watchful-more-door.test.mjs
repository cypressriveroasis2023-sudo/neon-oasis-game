import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {approvedToolGroups} from '../src/approvedCosNavigation.ts';

const src = name => readFileSync(new URL('../src/' + name, import.meta.url), 'utf8');

test('More > In use lists the Watchful setup check first', () => {
  assert.equal(approvedToolGroups[0].label, 'In use');
  assert.equal(approvedToolGroups[0].items[0], 'Watchful setup check');
});
test('the More item asks the Tech Check page to open it, same origin only, and nothing else', () => {
  const door = src('watchfulSetupDoor.ts');
  assert.match(door, /const ask = \{ type: 'COS_WATCHFUL_OPEN' \};/);
  assert.match(door, /window\.parent\.postMessage\(ask, location\.origin\)/);
  assert.match(door, /'\.\.\/\.\.\/index\.html\?watchful=1'/);
  assert.doesNotMatch(door, /\bfetch\b|api\.|localStorage|'\*'/);
  assert.match(src('OperationsAreas.tsx'), /if\(name===WATCHFUL_SETUP_TOOL\)openWatchfulSetup\(\);else\{noteOpenedFromMore\(name\);openWorkspace\(name\);\}/);
});
