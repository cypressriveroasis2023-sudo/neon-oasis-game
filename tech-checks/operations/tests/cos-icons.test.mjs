import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {COS_ICON_PATHS} from '../src/cosIcons.ts';

// The COS app draws the same icons as the Tech Check pages. They are drawn once, in tech-checks/cos-look/icons.js.
test('the COS app\'s icons are the Tech Check icons, word for word', async () => {
  const source = readFileSync(new URL('../../cos-look/icons.js', import.meta.url), 'utf8');
  const {COS_ICON_NAMES} = await import('../../cos-look/icons.js');
  assert.deepEqual(Object.keys(COS_ICON_PATHS), COS_ICON_NAMES);
  for (const [name, path] of Object.entries(COS_ICON_PATHS)) assert.ok(source.includes(name + ": '" + path + "'"), name);
});
