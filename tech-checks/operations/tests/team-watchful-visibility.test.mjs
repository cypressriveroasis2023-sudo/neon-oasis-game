import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {teamWatchfulPaused} from '../../watchful-setup/team-visibility.js';

const shell = paused => ({
  getElementById: id => id === 'appView' ?
    {hasAttribute: key => paused && key === 'data-cos-pause-team-watchful'} : null,
});

test('production Tech Check pauses Watchful for Service and IT but not Owner', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  assert.match(html, /<div id="appView"[^>]*data-cos-pause-team-watchful/);
  assert.equal(teamWatchfulPaused('service', shell(true)), true);
  assert.equal(teamWatchfulPaused('it', shell(true)), true);
  assert.equal(teamWatchfulPaused('owner', shell(true)), false);
});

test('clearing the presentation setting restores staff tools without touching data', () => {
  for (const role of ['service', 'it']) {
    assert.equal(teamWatchfulPaused(role, shell(false)), false);
  }
});
