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

test('air control preserves fast momentum, drifts sideways and brakes into reverse', () => {
  const { world, player, input, step } = setup();
  player.body.setLinvel({ x: 0, y: 0, z: 40 }, true);
  input.keys.add('KeyW'); step(60);
  assert.ok(Math.abs(player.state.velocity.z - 40) < .01, 'forward input does not slow or accelerate fast flight');
  input.keys.clear(); input.keys.add('KeyD'); step(60);
  assert.ok(player.state.velocity.x < -10, 'side input adds noticeable sideways drift');
  assert.ok(Math.abs(player.state.velocity.z - 40) < .01, 'side input retains forward momentum');
  const drifting = player.state.velocity.clone();
  input.keys.clear(); step(30);
  assert.ok(player.state.velocity.distanceTo(drifting) < .01, 'releasing keys preserves momentum');
  input.keys.add('KeyS'); step(180);
  assert.ok(player.state.velocity.z < -1, 'opposite input brakes and eventually reverses');
  assert.ok(Math.abs(player.state.velocity.x - drifting.x) < .01, 'braking leaves sideways momentum intact');
  step(120);
  assert.ok(player.state.velocity.z >= -18.01, 'acceleration stops at the normal speed in the held direction');
  world.free();
});

test('diagonal air control still drifts when the forward component is already fast', () => {
  const { world, player, input, step } = setup();
  input.yaw = Math.PI / 2;
  player.body.setLinvel({ x: 40, y: 0, z: 0 }, true);
  input.keys.add('KeyW'); input.keys.add('KeyD'); step(60);
  assert.ok(Math.abs(player.state.velocity.x - 40) < .01, 'diagonal input preserves the fast forward component');
  assert.ok(player.state.velocity.z > 10, 'diagonal input adds camera-relative sideways drift');
  player.reset();
  assert.equal(player.state.airSteer.length(), 0, 'reset clears the steering pose');
  world.free();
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

test('both characters lean toward airborne input and recover when it is released', async () => {
  for (const character of ['hero', 'boxer']) {
    for (const [key, axis, sign] of [['KeyW', 'x', 1], ['KeyS', 'x', -1], ['KeyD', 'z', 1], ['KeyA', 'z', -1]]) {
      const { world, player, input, step } = setup(character);
      const hero = await createHero({ scene: new THREE.Scene(), character });
      player.body.setLinvel({ x: 0, y: 0, z: 40 }, true);
      input.keys.add(key);
      for (let i = 0; i < 12; i++) { step(); hero.update(dt, player.state); }
      const torso = hero.root.getObjectByName('Torso');
      assert.ok(torso.rotation[axis] * sign > .08, `${character} leans toward ${key}`);
      if (axis === 'z') assert.ok(Math.abs(player.state.heading) < .3, 'sideways steering does not instantly turn away from momentum');
      input.keys.clear();
      for (let i = 0; i < 45; i++) { step(); hero.update(dt, player.state); }
      assert.ok(Math.abs(torso.rotation[axis]) < .02, `${character} recovers after ${key}`);
      hero.dispose(); world.free();
    }
  }
});
