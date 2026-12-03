import test from 'node:test';
import assert from 'node:assert/strict';
import {readinessWords} from '../src/teamReadiness.ts';

test('Team readiness codes read as plain words',()=>{
 assert.equal(readinessWords('not_started'),'Not started');
 assert.equal(readinessWords('Ready'),'Ready');
 assert.equal(readinessWords('IN_PROGRESS'),'In progress');
 assert.equal(readinessWords(''),'No readiness record');
});
