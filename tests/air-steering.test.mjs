import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createTraversal } from '../src/player/traversal.js';
import { createHero } from '../src/characters/hero.js';

await RAPIER.init();
const dt = 1 / 60;

function setup(character = 'hero') {
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  world.timestep = dt;
  const city = { spawn: new THREE.Vector3(0, 50, 0), colliderBuildings: new Map(), anchorPoints: [] };
  const input = { keys: new Set(), pressed: new Set(), buttons: new Set(), yaw: 0, pitch: 0 };
  const player = createTraversal({ world, RAPIER, city, input, character });
  world.step();
  const step = (count = 1) => {
    for (let i = 0; i < count; i++) { player.update(dt); world.step(); player.afterStep(dt); }
  };
  return { world, player, input, step };
}

test('air control carves and preserves fast momentum, brakes into reverse, and caps reverse speed', () => {
  const { world, player, input, step } = setup();
  player.body.setLinvel({ x: 0, y: 0, z: 40 }, true);
  input.keys.add('KeyW'); step(60);
  assert.ok(Math.abs(player.state.velocity.z - 40) < .01, 'forward input does not slow or accelerate fast flight');
  input.keys.clear(); input.keys.add('KeyD'); step(30);
  assert.ok(player.state.velocity.x < -15, 'side input strongly carves sideways');
  assert.ok(Math.abs(Math.hypot(player.state.velocity.x, player.state.velocity.z) - 40) < .05, 'carving preserves launch speed');
  assert.ok(player.state.velocity.z < 39, 'carving redirects forward momentum into the turn');
  const drifting = player.state.velocity.clone();
  input.keys.clear(); step(30);
  assert.ok(player.state.velocity.distanceTo(drifting) < .01, 'releasing keys preserves momentum');

  // Opposite input from fast forward flight brakes down and reverses up to AIR_SPEED (18 m/s).
  player.body.setLinvel({ x: 0, y: 0, z: 40 }, true);
  input.keys.add('KeyS'); step(120);
  assert.ok(player.state.velocity.z < -1, `opposite input brakes and reverses: vz=${player.state.velocity.z}`);
  step(120);
  assert.ok(player.state.velocity.z >= -18.01 && player.state.velocity.z <= -17.5, 'reverse acceleration stops at AIR_SPEED');
  world.free();
});

test('steering authority scales almost proportionally with launch speed and works with mouse aim + W', () => {
  const measureTurnDelta = (speed) => {
    const { world, player, input, step } = setup();
    player.body.setLinvel({ x: 0, y: 0, z: speed }, true);
    input.keys.add('KeyD');
    step(15);
    const lateral = Math.abs(player.state.velocity.x);
    const total = Math.hypot(player.state.velocity.x, player.state.velocity.z);
    world.free();
    return { lateral, total };
  };
  const slow = measureTurnDelta(18);
  const fast = measureTurnDelta(54);
  assert.ok(fast.lateral > slow.lateral * 2.4, `3x speed gives ~proportional lateral authority: ${slow.lateral.toFixed(2)} vs ${fast.lateral.toFixed(2)}`);
  assert.ok(Math.abs(fast.total - 54) < .05, 'high-speed carve preserves full launch speed');

  // Turning camera 35 degrees and holding W curves fast flight onto the aimed direction.
  const { world, player, input, step } = setup();
  input.yaw = -0.61;
  player.body.setLinvel({ x: 0, y: 0, z: 45 }, true);
  input.keys.add('KeyW'); step(45);
  assert.ok(player.state.velocity.x < -20, `aim + W carves toward camera yaw: vx=${player.state.velocity.x}`);
  assert.ok(Math.abs(Math.hypot(player.state.velocity.x, player.state.velocity.z) - 45) < .05, 'aim + W preserves flight speed');
  player.reset();
  assert.equal(player.state.airSteer.length(), 0, 'reset clears the steering pose');
  world.free();
});

test('high-speed forward flight glides further under gravity without altering low-speed jumps', () => {
  const dropAfter = (vx, vz, steerForward) => {
    const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
    world.timestep = dt;
    const city = { spawn: new THREE.Vector3(0, 80, 0), colliderBuildings: new Map(), anchorPoints: [] };
    const input = { keys: new Set(steerForward ? ['KeyW'] : []), pressed: new Set(), buttons: new Set(), yaw: 0, pitch: 0 };
    const player = createTraversal({ world, RAPIER, city, input });
    world.step();
    player.body.setLinvel({ x: vx, y: 0, z: vz }, true);
    for (let i = 0; i < 60; i++) { player.update(dt); world.step(); player.afterStep(dt); }
    const y = player.state.position.y;
    world.free();
    return y;
  };
  const fastGlide = dropAfter(0, 45, true);
  const fastBallistic = dropAfter(0, 45, false);
  assert.ok(fastGlide > fastBallistic + 1.5, `high-speed forward steering extends glide: ${fastGlide.toFixed(2)} vs ${fastBallistic.toFixed(2)}`);

  const slowJumpSteered = dropAfter(0, 18, true);
  const slowJumpFree = dropAfter(0, 18, false);
  assert.ok(Math.abs(slowJumpSteered - slowJumpFree) < 1e-4, 'normal run-speed jumps keep standard gravity');
});

test('slowing to a stop does not snap the character around', () => {
  const { world, player, input, step } = setup();
  player.body.setLinvel({ x: 0, y: 0, z: .1 }, true);
  input.keys.add('KeyS'); step();
  assert.ok(Math.abs(player.state.heading) < .1, 'facing stays steady near zero speed');
  step(60);
  assert.ok(Math.abs(player.state.heading) > 2, 'facing gradually follows the reversed flight');
  world.free();
});

test('both characters lean toward airborne input, scale tilt with speed, and recover on release', async () => {
  for (const character of ['hero', 'boxer']) {
    const measureLean = async (speed, key, axis) => {
      const { world, player, input, step } = setup(character);
      const hero = await createHero({ scene: new THREE.Scene(), character });
      player.body.setLinvel({ x: 0, y: 0, z: speed }, true);
      input.keys.add(key);
      for (let i = 0; i < 12; i++) { step(); hero.update(dt, player.state); }
      const torsoAngle = hero.root.getObjectByName('Torso').rotation[axis];
      const modelRoll = hero.root.children[0].rotation.z;
      hero.dispose(); world.free();
      return { torsoAngle, modelRoll };
    };

    const slowSide = await measureLean(18, 'KeyD', 'z');
    const fastSide = await measureLean(48, 'KeyD', 'z');
    assert.ok(fastSide.torsoAngle > slowSide.torsoAngle * 1.25, `${character} banks torso more deeply at high speed: ${slowSide.torsoAngle.toFixed(3)} -> ${fastSide.torsoAngle.toFixed(3)}`);
    assert.ok(fastSide.modelRoll > slowSide.modelRoll * 1.25 && fastSide.modelRoll > 0.2, `${character} rolls whole body into high-speed turns: ${fastSide.modelRoll.toFixed(3)}`);

    const slowFwd = await measureLean(18, 'KeyW', 'x');
    const fastFwd = await measureLean(48, 'KeyW', 'x');
    assert.ok(fastFwd.torsoAngle > slowFwd.torsoAngle * 1.25, `${character} pitches more deeply at high speed: ${slowFwd.torsoAngle.toFixed(3)} -> ${fastFwd.torsoAngle.toFixed(3)}`);

    for (const [key, axis, sign] of [['KeyW', 'x', 1], ['KeyS', 'x', -1], ['KeyD', 'z', 1], ['KeyA', 'z', -1]]) {
      const { world, player, input, step } = setup(character);
      const hero = await createHero({ scene: new THREE.Scene(), character });
      player.body.setLinvel({ x: 0, y: 0, z: 40 }, true);
      input.keys.add(key);
      for (let i = 0; i < 12; i++) { step(); hero.update(dt, player.state); }
      const torso = hero.root.getObjectByName('Torso');
      assert.ok(torso.rotation[axis] * sign > .25, `${character} leans expressively toward ${key}`);
      if (axis === 'z') assert.ok(Math.abs(player.state.heading) < .3, 'sideways steering does not instantly turn away from momentum');
      input.keys.clear();
      for (let i = 0; i < 45; i++) { step(); hero.update(dt, player.state); }
      assert.ok(Math.abs(torso.rotation[axis]) < .02, `${character} recovers torso after ${key}`);
      assert.ok(Math.abs(hero.root.children[0].rotation.z) < .02, `${character} recovers roll after ${key}`);
      hero.dispose(); world.free();
    }
  }
});
