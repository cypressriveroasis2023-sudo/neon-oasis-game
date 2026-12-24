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
  // The approved Back to More addition (17 Dec) records only the non-Watchful
  // destination. Require the exact branch and keep Watchful exclusively in its door.
  const areas=src('OperationsAreas.tsx');
  assert.match(areas, /import \{noteOpenedFromMore\} from '\.\/MoreBack';/);
  assert.match(areas, /const navigate=\(name:string\)=>\{if\(name===WATCHFUL_SETUP_TOOL\)openWatchfulSetup\(\);else\{noteOpenedFromMore\(name\);openWorkspace\(name\);\}\};/);
  assert.equal((areas.match(/openWatchfulSetup\(\)/g)||[]).length,1);
  assert.equal((areas.match(/noteOpenedFromMore\(name\)/g)||[]).length,1);
  assert.match(src('MoreBack.tsx'), /export function noteOpenedFromMore\(workspace: string\): void \{ openedFromMore = workspace; \}/);
});
