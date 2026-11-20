import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createCity } from '../src/world/city.js';
import { createStreets } from '../src/world/streets.js';
import { createSkyTram, TRAM_STOPS } from '../src/world/sky-tram.js';
import { createTraversal } from '../src/player/traversal.js';
import { createDestructibles } from '../src/physics/destructibles.js';
import { FIXED_STEP as dt } from '../src/runtime.js';
import { actionHints } from '../src/ui/hud.js';

await RAPIER.init();

test('the tram wakes at dusk and clears the real map through all three stops', async () => {
  const data = JSON.parse(await readFile(new URL('../public/data/poz.json', import.meta.url)));
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  const fetch = globalThis.fetch;
  let city;
  globalThis.fetch = async () => ({ ok: true, json: async () => data });
  try {
    const scene = new THREE.Scene();
    city = await createCity({ scene, world, RAPIER, quality: 'low' });
    createStreets({ scene, world, RAPIER, city });
    world.step();
    const tram = city.skyTram;
    city.step(dt);
    assert.equal(tram.phase, 'sleep');
    assert.equal(tram.group.visible, false);
    city.setLighting(.23, 0, .31);
    const hull = new RAPIER.Cuboid(1.6, 1.48, 3.76);
    const checkedStops = [];
    let dwell = 0;
    for (let i = 0; i < 60 * 150 && checkedStops.length < 4; i++) {
      city.step(dt);
      if (i % 9 === 0) {
        for (const { mesh } of tram.anchors.values()) {
          const fixed = world.intersectionWithShape(mesh.position, mesh.quaternion, hull, RAPIER.QueryFilterFlags.ONLY_FIXED);
          assert.ok(!fixed, `${tram.phase} by ${tram.stop.name} at ${mesh.position.toArray().map(n => n.toFixed(1))}`);
        }
      }
      if (tram.phase === 'docked') {
        dwell += dt;
        if (dwell === dt) {
          checkedStops.push(tram.stop.name);
          assert.ok(Math.hypot(tram.position.x - tram.stop.x, tram.position.z - tram.stop.z) < .01);
          assert.ok([...tram.anchors.values()].every(car => Math.abs(car.mesh.position.y - tram.position.y) < .15));
        }
      } else if (dwell) {
        assert.ok(dwell >= 10.9 && dwell <= 11.1, `station dwell ${dwell}`);
        dwell = 0;
      }
    }
    assert.deepEqual(checkedStops, [...TRAM_STOPS, TRAM_STOPS[0]].map(stop => stop.name));
    city.setLighting(0);
    for (let i = 0; i < 1200 && tram.phase !== 'sleep'; i++) city.step(dt);
    assert.equal(tram.phase, 'sleep');
  } finally {
    globalThis.fetch = fetch;
    city?.dispose();
    world.free();
  }
});

function withTram(character, run) {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.timestep = dt;
  const scene = new THREE.Scene();
  const stop = TRAM_STOPS[0];
  const spawn = new THREE.Vector3(stop.x, 1.05, stop.z);
  world.createCollider(RAPIER.ColliderDesc.cuboid(900, .5, 900).setTranslation(0, -.5, 0));
  const destructibles = createDestructibles({ scene, world, RAPIER });
  const skyTram = createSkyTram({ scene, world, RAPIER, cruiseY: 43, destructibles });
  const city = { spawn, skyTram, colliderBuildings: new Map(), anchorPoints: [] };
  const input = { keys: new Set(), pressed: new Set(), buttons: new Set(), yaw: 0, pitch: 0, zoom: 8 };
  const player = createTraversal({ scene, world, RAPIER, city, input, character });
  const step = (count = 1) => {
    for (let i = 0; i < count; i++) {
      skyTram.step(dt, player.state.tram, input, true);
      player.update(dt);
      world.step();
      player.afterStep(dt);
    }
  };
  try {
    for (let i = 0; i < 240 && skyTram.phase !== 'docked'; i++) step();
    assert.equal(skyTram.phase, 'docked');
    run({ player, input, tram: skyTram, step, world, destructibles });
  } finally {
    player.dispose();
    skyTram.dispose();
    destructibles.dispose();
    world.free();
  }
}

test('a piloted tram breaks street props on impact and stops at a solid wall', () => {
  withTram('lera', ({ player, input, tram, step, world, destructibles }) => {
    assert.equal(player.interactTram(), true);
    const origin = tram.position.clone();
    const ahead = new THREE.Vector3(Math.sin(tram.heading), 0, Math.cos(tram.heading));
    const point = distance => origin.clone().addScaledVector(ahead, distance);
    const colliderAt = (distance, hx, hz) => {
      const { x, y, z } = point(distance);
      return world.createCollider(RAPIER.ColliderDesc.cuboid(hx, 1, hz).setTranslation(x, y, z));
    };
    const solidProp = destructibles.registerProp({ kind: 'lamp', ...point(14), collider: colliderAt(14, .3, .3) });
    const visualProp = destructibles.registerProp({ kind: 'planter', ...point(19) });
    const wall = colliderAt(26, 4, 4);
    const behindWall = destructibles.registerProp({ kind: 'planter', ...point(32) });
    step();
    input.pitch = 0;
    input.buttons.add(0);
    step(120);
    const advance = tram.position.clone().sub(origin).dot(ahead);
    assert.ok(solidProp.broken, `lamp should break (tram advanced ${advance} m)`);
    assert.ok(visualProp.broken, `planter should break (tram advanced ${advance} m)`);
    assert.equal(behindWall.broken, false);
    assert.ok(wall.isValid());
    assert.ok(advance < 26);
  });
});

test('E boards at a stop, flight controls bend the train, and dismount inherits its velocity', () => {
  withTram('lera', ({ player, input, tram, step }) => {
    assert.equal(player.interactTram(), true);
    assert.equal(player.state.mode, 'tram');
    assert.deepEqual(actionHints(player.state).map(h => h.key), ['ЛКМ', 'Миша / A D', 'W / S', 'Авто', 'E']);
    for (const key of ['KeyW', 'Space', 'KeyD']) input.keys.add(key);
    step(120);
    assert.equal(tram.phase, 'piloted');
    assert.ok(tram.position.y > 25);
    assert.ok(player.state.position.distanceTo(tram.seat) < 1.1);
    const tail = Array.from(tram.anchors.values()).at(-1).mesh;
    assert.ok(Math.abs(Math.sin(tail.rotation.y - tram.heading)) > .25);

    input.keys.clear();
    input.keys.add('KeyS');
    input.keys.add('KeyC');
    const beforeBrake = tram.velocity.length();
    const beforeDescent = tram.position.y;
    step(65);
    assert.ok(tram.position.y < beforeDescent);
    assert.ok(tram.velocity.length() < beforeBrake);
    input.keys.clear();
    input.keys.add('KeyW');
    input.keys.add('Space');
    step(90);
    const launch = tram.velocity.clone();
    assert.equal(player.interactTram(), true);
    assert.ok(player.collider.isEnabled());
    const actual = player.body.linvel();
    assert.ok(Math.hypot(actual.x - launch.x, actual.z - launch.z) < 5.1);
    assert.ok(actual.y > launch.y + 5.9);
    step();
    assert.ok(['climbing', 'flying'].includes(tram.phase));
    assert.equal(player.state.mode, 'air');
    assert.equal(tram.stop.name, TRAM_STOPS[1].name);
    assert.equal(player.state.tram, null);
  });
});

test('LMB thrusts toward 3D cursor aim up/down and releasing decelerates into a gentle glide', () => {
  withTram('lera', ({ player, input, tram, step }) => {
    assert.equal(player.interactTram(), true);
    input.buttons.add(0);
    input.yaw = tram.heading - .9;
    input.pitch = .45;
    step(15);
    assert.ok(tram.velocity.length() >= 10 && tram.velocity.length() < 20, 'boost ramps up immediately');
    step(75);
    assert.ok(tram.position.y > 18, 'LMB + upward cursor pitch climbs');
    assert.ok(tram.velocity.length() > 62, 'LMB accelerates beyond cruising speed');
    assert.ok(Math.abs(Math.atan2(Math.sin(tram.heading - input.yaw), Math.cos(tram.heading - input.yaw))) < .15, 'tram steers toward cursor yaw');

    const peakY = tram.position.y;
    input.pitch = -.45;
    step(50);
    assert.ok(tram.position.y < peakY - 5, 'LMB + downward cursor pitch dives');

    input.buttons.delete(0);
    input.pitch = .2;
    const speedAtRelease = tram.velocity.length();
    const yAtRelease = tram.position.y;
    step(90);
    assert.ok(tram.velocity.length() < speedAtRelease - 12, 'releasing LMB slows the tram down');
    assert.ok(tram.position.y < yAtRelease - 1, 'releasing LMB gently glides downward');
  });
});

test('all three characters can grapple a rear carriage and board the cab in the air', () => {
  for (const character of ['hero', 'boxer', 'lera']) {
    withTram(character, ({ player, input, tram, step }) => {
      step(12 * 60);
      const tail = Array.from(tram.anchors.values()).at(-1).anchor;
      const from = tail.clone().add(new THREE.Vector3(-13, -7, 6));
      player.reset(from);
      const aim = tail.clone().sub(from).normalize();
      input.yaw = Math.atan2(aim.x, aim.z);
      input.pitch = Math.asin(aim.y);
      input.buttons.add(0);
      step(3);
      assert.ok(player.state.anchor?.distanceTo(tail) < .6, `${character} grabs the tail`);
      const y = player.state.anchor.y;
      step(30);
      assert.ok(player.state.anchor.y > y + 1, `${character} follows the moving anchor`);
      input.buttons.clear();
      player.reset(tram.seat.clone().add(new THREE.Vector3(.8, 1.3, 0)));
      assert.equal(player.interactTram(), true, `${character} can mount in the air`);
      step();
      player.reset();
      assert.equal(player.state.tram, null);
      assert.ok(player.collider.isEnabled());
    });
  }
});
