import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createTraversal } from '../src/player/traversal.js';

await RAPIER.init();
const dt = 1 / 60;

function setup(character = 'hero', spawn = [3, 15, 0]) {
  const world = new RAPIER.World({ x: 0, y: -20, z: 0 });
  world.timestep = dt;
  world.createCollider(RAPIER.ColliderDesc.cuboid(100, .5, 100).setTranslation(0, -.5, 0));
  const wall = world.createCollider(RAPIER.ColliderDesc.cuboid(40, 30, 2).setTranslation(0, 30, -20));
  const city = { spawn: new THREE.Vector3(...spawn), colliderBuildings: new Map([[wall.handle, {}]]), anchorPoints: [] };
  const input = { keys: new Set(), pressed: new Set(), buttons: new Set([0]), yaw: Math.PI, pitch: .4 };
  const player = createTraversal({ world, RAPIER, city, input, character });
  world.step();
  const step = (n = 1) => { for (let i = 0; i < n; i++) { player.update(dt); world.step(); player.afterStep(); } };
  return { world, input, player, step };
}

for (const character of ['hero', 'boxer']) for (const key of ['KeyW', 'KeyA', 'KeyS', 'KeyD']) {
  test(`${character}: ${key} builds a large sustained wall orbit and releases its momentum`, () => {
    const { world, input, player, step } = setup(character);
    try {
      input.keys.add(key);
      let previous, swept = 0, peak = 0;
      for (let i = 0; i < 240; i++) {
        step();
        assert.ok(player.state.anchor, `lost anchor at step ${i}`);
        const offset = player.state.position.clone().sub(player.state.anchor);
        const angle = Math.atan2(offset.y, offset.x);
        if (previous !== undefined && i > 90) swept += Math.atan2(Math.sin(angle - previous), Math.cos(angle - previous));
        previous = angle;
        if (i > 90) peak = Math.max(peak, player.state.speed);
      }
      const radius = player.state.ropeLength;
      assert.ok(radius >= 9 && radius <= 10.1, `radius ${radius}`);
      assert.ok(Math.abs(swept) / (149 * dt) > 4.5, `average rotation ${swept / (149 * dt)} rad/s`);
      assert.ok(peak > 45, `peak speed ${peak}`);
      const before = player.state.velocity.clone();
      input.buttons.clear(); input.keys.clear();
      player.update(dt);
      assert.equal(player.state.anchor, null);
      assert.ok(new THREE.Vector3().copy(player.body.linvel()).distanceTo(before) < 1e-4, 'release keeps the earned velocity');
    } finally { world.free(); }
  });
}

test('a close attachment opens into an orbit, coasts, and releases on an obstruction', () => {
  const { world, input, player, step } = setup('hero', [0, 15, -14]);
  try {
    step(60);
    assert.ok(player.state.position.distanceTo(player.state.anchor) < 4, 'initial pull gets close to the wall');
    input.keys.add('KeyW');
    step(120);
    assert.ok(player.state.position.distanceTo(player.state.anchor) > 9, 'the small initial loop expands');
    assert.ok(player.state.speed > 25, 'the expanded loop builds speed');
    input.keys.clear();
    const anchor = player.state.anchor.clone();
    step(12);
    assert.ok(player.state.anchor?.distanceTo(anchor) < .01, 'coasting keeps the same attachment');
    assert.ok(player.state.ropeLength >= 9.9, 'coasting keeps the orbit radius');
    const obstruction = player.state.position.clone().lerp(anchor, .5);
    world.createCollider(RAPIER.ColliderDesc.ball(1).setTranslation(obstruction.x, obstruction.y, obstruction.z));
    world.step();
    player.update(dt);
    assert.equal(player.state.anchor, null, 'an obstacle still breaks the tether');
  } finally { world.free(); }
});
