import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canOpenWorkspace, BOARD_CAPABILITIES} from '../src/cosCapabilities.ts';
import {approvedPrimaryAreas} from '../src/approvedCosNavigation.ts';
import {IT_DAILY_ONLY, IT_DAILY_WORKSPACES, itDailyLabel} from '../../it-feature-availability.js';

// James, 23 Dec 2026: "i want cos to show up on victors account like mine minus the owner app controls.
// I still want him to do tech chck from the phone options but i want cos to show up on the phone like mine is."
// Victor Garcia (vgarcia) signs in as IT. Before this his phone bar was a hard-coded Fleet Dashboard /
// Camera Health pair and the COS Board was not reachable at all. The rendered bar is covered by the
// browser specs; this file pins what decides it. ApprovedCosNavigation.tsx imports a stylesheet, so it is
// read here as source, the way the other tests on that file read it.
const read = name => readFileSync(new URL('../src/' + name, import.meta.url), 'utf8');
const it = {authorized: true, role: 'IT', legacyOwner: false, features: {fleetAccess: true, vrmRead: true}};
const owner = {authorized: true, role: 'Owner', features: {vrmRead: true}};

test('a tech may open the board, and none of the owner screens', () => {
  assert.deepEqual([...BOARD_CAPABILITIES], ['boards.see']);
  assert.equal(canOpenWorkspace(it, 'Daily Board'), true);
  assert.equal(canOpenWorkspace(it, 'Tech Check'), true, 'James: "I still want him to do tech chck"');
  for (const workspace of ['Team', 'Today', 'MHelp', 'Owner Tasks'])
    assert.equal(canOpenWorkspace(it, workspace), false, workspace + ' is the owner’s');
  for (const workspace of ['Daily Board', 'Tech Check', 'Team', 'Today'])
    assert.equal(canOpenWorkspace(owner, workspace), true, 'the owner keeps everything: ' + workspace);
  assert.equal(canOpenWorkspace(null, 'Daily Board'), false, 'still nothing without a sign-in');
});

test('the board is a route a tech may actually reach, named as that menu names things', () => {
  assert.ok(IT_DAILY_WORKSPACES.includes('Daily Board'), 'the route allow-list lets the board through');
  assert.equal(itDailyLabel('Daily Board'), 'COS Board');
  // The phone bar says "Boards", the same word on the owner's bar.
  assert.equal(approvedPrimaryAreas.find(area => area.workspace === 'Daily Board').label, 'Boards');
});

test('the phone bar asks before it offers an area, and offers everything when nobody asks', () => {
  const nav = read('ApprovedCosNavigation.tsx');
  assert.match(nav, /canOpen\?:\(workspace:string\)=>boolean/, 'the filter is a declared prop');
  assert.match(nav, /\(!canOpen\|\|canOpen\(area\.workspace\)\)/, 'left out, every area still shows');
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.equal(app.split('canOpen={workspace=>canOpenWorkspace(session,workspace)').length - 1, 1,
    'the phone navigation is handed the session’s own answer, once');
  assert.ok(!/\{label:'Camera Health',workspace:'Camera Health'\}/.test(app),
    'the hard-coded two-button IT bar is gone');
});

// None of this reopens the paused IT modules: the standalone repair page,
// production assignments and ticket instructions are untouched.
test('the IT pause switch stays on', () => {
  assert.equal(IT_DAILY_ONLY, true);
});
