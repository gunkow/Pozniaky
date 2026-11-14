import test from 'node:test';
import assert from 'node:assert/strict';
import { fixedSteps, FIXED_STEP } from '../src/runtime.js';

test('physics advances equally at 30, 60 and 120 render FPS', () => {
  for (const fps of [30, 60, 120]) {
    let accumulator = 0, time = 0;
    for (let i = 0; i < fps * 3; i++) accumulator = fixedSteps(accumulator, 1 / fps, dt => time += dt).accumulator;
    assert.ok(Math.abs(time - 3) < 1e-8, `${fps} FPS produced ${time} seconds`);
  }
});

test('tab suspension cannot create an unbounded physics catch-up loop', () => {
  let calls = 0;
  const result = fixedSteps(0, 30, dt => { assert.equal(dt, FIXED_STEP); calls++; });
  assert.equal(calls, 6);
  assert.ok(result.accumulator < FIXED_STEP);
});
