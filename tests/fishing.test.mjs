import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createFish } from '../src/world/fish.js';
import { createTraversal } from '../src/player/traversal.js';
import { createHero } from '../src/characters/hero.js';
import { createFollowCamera } from '../src/camera.js';
import { actionHints, crosshairHint } from '../src/ui/hud.js';
import { inRing } from '../src/life/routes.js';
import { createLife } from '../src/life/index.js';
import { createDestructibles } from '../src/physics/destructibles.js';

await RAPIER.init();
const dt = 1 / 60;

const LAKE_AREA = {
  name: 'Жандарка',
  points: [
    [-40, 6],
    [40, 6],
    [40, 70],
    [-40, 70],
  ],
  holes: [
    [
      [-8, 30],
      [8, 30],
      [8, 44],
      [-8, 44],
    ],
  ],
};

function createLakeWorld({ character = 'lera', withFarBuilding = false } = {}) {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.timestep = dt;
  // Ground + shallow lake bed
  world.createCollider(RAPIER.ColliderDesc.cuboid(120, 0.5, 120).setTranslation(0, -0.5, 0));

  const colliderBuildings = new Map();
  const anchorPoints = [];
  if (withFarBuilding) {
    // Tall building across the lake that would match cone-fallback if fishing did not take priority on water aim
    const tower = world.createCollider(RAPIER.ColliderDesc.cuboid(10, 20, 8).setTranslation(0, 20, 95));
    colliderBuildings.set(tower.handle, { id: 'tower-across-lake' });
    anchorPoints.push(new THREE.Vector3(0, 38, 87));
  }

  const scene = new THREE.Scene();
  const splashes = {
    bullets: 0,
    ripples: 0,
    exits: 0,
    emitBullet() { this.bullets++; },
    emitTreadRipple() { this.ripples++; },
    emitExit() { this.exits++; },
  };
  const fish = createFish({ scene, waterAreas: [LAKE_AREA], splashes });
  const city = {
    spawn: new THREE.Vector3(0, 1.05, 0),
    waterAreas: [LAKE_AREA],
    colliderBuildings,
    anchorPoints,
    splashes,
    fish,
  };
  const input = {
    keys: new Set(),
    pressed: new Set(),
    buttons: new Set(),
    yaw: 0, // facing +Z toward the lake
    pitch: -0.12, // aiming down onto lake water around z ~ 14..18
    zoom: 6.5,
  };
  const camera = new THREE.PerspectiveCamera(61, 16 / 9, 0.12, 6000);
  const player = createTraversal({ world, RAPIER, camera, scene, city, input, character });
  const follow = createFollowCamera(camera, world, RAPIER, input);
  world.step();
  player.afterStep(dt);
  follow.update(dt, player);

  const step = (n = 1) => {
    let caught = null;
    const events = [];
    for (let i = 0; i < n; i++) {
      player.update(dt);
      if (player.state.fishingEvent) events.push(player.state.fishingEvent);
      if (player.state.justCaughtFish) caught = player.state.justCaughtFish;
      world.step();
      player.afterStep(dt);
      fish.update(dt, player.state.position, 'high');
      follow.update(dt, player);
      input.pressed.clear();
    }
    return { caught, events };
  };

  return {
    world,
    scene,
    city,
    fish,
    splashes,
    input,
    camera,
    player,
    follow,
    step,
    dispose() {
      player.dispose();
      fish.dispose();
      world.free();
    },
  };
}

test('createFish populates lake inside water polygon, avoids islands, attracts, reels, respawns, and disposes', () => {
  const scene = new THREE.Scene();
  const fish = createFish({ scene, waterAreas: [LAKE_AREA] });
  try {
    assert.ok(fish.fishes.length >= 6, 'spawns visible fish school in lake');
    for (const f of fish.fishes) {
      assert.ok(inRing([f.x, f.z], LAKE_AREA.points), 'fish starts inside outer shore');
      assert.ok(!inRing([f.x, f.z], LAKE_AREA.holes[0]), 'fish avoids island hole');
    }

    fish.update(0.5, new THREE.Vector3(0, 1, 0), 'high');
    for (const f of fish.fishes) {
      assert.ok(Number.isFinite(f.x) && Number.isFinite(f.y) && Number.isFinite(f.z));
      assert.ok(inRing([f.x, f.z], LAKE_AREA.points), 'wandering fish stays in water');
    }

    let attract = null;
    for (let i = 0; i < 180; i++) {
      attract = fish.attractTo(0, 16, dt);
      if (attract.arrived) break;
    }
    assert.ok(attract?.fish && attract.arrived, 'nearest fish swims up to cast point');

    const caught = fish.catchFish(attract.fish);
    assert.ok(caught.label && caught.length > 0.4);
    assert.equal(attract.fish.mesh.visible, false);
    assert.ok(attract.fish.respawnTimer > 5);

    for (let i = 0; i < 200; i++) fish.update(0.1, new THREE.Vector3(0, 1, 0), 'high');
    assert.equal(attract.fish.respawnTimer, 0, 'caught fish respawns after cooldown');
    assert.equal(attract.fish.mesh.visible, true);
  } finally {
    fish.dispose();
    assert.equal(scene.children.length, 0);
  }
});

test('all three characters (lera, hero, boxer) catch fish in lake even with far buildings ahead and grow +50% per fish', async () => {
  for (const character of ['lera', 'hero', 'boxer']) {
    const env = createLakeWorld({ character, withFarBuilding: true });
    const hero = await createHero({ scene: env.scene, character });
    try {
      env.step(2);
      assert.ok(env.player.state.fishingCandidate, `${character} targets water under crosshair`);
      assert.equal(env.player.state.candidateAnchor, null, `${character} prefers water cast over cone-fallback building across lake`);
      assert.equal(env.player.state.actions.fish, true);

      // Measure baseline run speed at scale = 1
      env.input.keys.add('KeyW');
      env.step(6);
      const baseSpeed = Math.hypot(env.player.state.velocity.x, env.player.state.velocity.z);
      env.input.keys.clear();
      env.player.reset();
      env.step(2);

      // Catch 2 fish sequentially: click to cast -> wait for bite -> click to hook & reel
      for (let targetCount = 1; targetCount <= 2; targetCount++) {
        assert.ok(env.player.state.fishingCandidate, `${character} ready for cast #${targetCount}`);
        env.input.buttons.add(0);
        const castRes = env.step(1);
        env.input.buttons.delete(0);
        assert.ok(castRes.events.includes('cast'), `${character} emitted cast event`);
        assert.equal(env.player.state.fishingPhase, 'cast');

        // Animate hero extending rod/braid/bandage into the lake
        hero.update(dt, env.player.state);

        let sawBite = false;
        for (let i = 0; i < 200; i++) {
          const r = env.step(1);
          hero.update(dt, env.player.state);
          if (r.events.includes('bite') || env.player.state.fishingPhase === 'bite') {
            sawBite = true;
            break;
          }
        }
        assert.ok(sawBite, `${character} got a bite on cast #${targetCount}`);

        // Click LMB to hook & reel in
        env.input.buttons.add(0);
        env.step(1);
        env.input.buttons.delete(0);
        assert.equal(env.player.state.fishingPhase, 'reel');

        let caughtInfo = null;
        for (let i = 0; i < 60; i++) {
          const r = env.step(1);
          hero.update(dt, env.player.state);
          if (r.caught) {
            caughtInfo = r.caught;
            break;
          }
        }
        assert.ok(caughtInfo, `${character} reeled in fish #${targetCount}`);
        const expectedScale = Math.pow(1 / 1.5, targetCount);
        assert.ok(Math.abs(env.player.state.targetScale - expectedScale) < 1e-4);
      }

      // Let smooth scale interpolation settle to 1 / 2.25x (~0.444x)
      const shrunkTarget = 1 / 2.25;
      env.step(45);
      hero.update(dt, env.player.state);
      assert.equal(env.player.state.fishCaught, 2);
      assert.ok(Math.abs(env.player.state.scale - shrunkTarget) < 0.02, `${character} shrunk to ${shrunkTarget.toFixed(3)}x`);
      assert.ok(Math.abs(hero.root.scale.x - shrunkTarget) < 0.02, `${character} mesh scaled to ${shrunkTarget.toFixed(3)}x`);
      assert.ok(Math.abs(env.player.state.halfHeight - 1.05 * shrunkTarget) < 0.03, 'capsule halfHeight scaled down');
      assert.ok(env.player.state.position.y >= env.player.state.halfHeight - 0.05, 'feet remain cleanly above ground');

      // At 1/2.25x, absolute run speed and jump height stay the same as at 1x.
      env.input.keys.add('KeyS'); // run on dry ground (-Z)
      env.step(8);
      const shrunkSpeed = Math.hypot(env.player.state.velocity.x, env.player.state.velocity.z);
      assert.ok(Math.abs(shrunkSpeed - baseSpeed) < 0.5,
        `${character} keeps normal run speed ${shrunkSpeed.toFixed(2)} m/s after two fish (base: ${baseSpeed.toFixed(2)} m/s)`);
      env.input.keys.clear();
      env.step(4);

      // A shrunk player keeps normal jump velocity.
      env.input.pressed.add('Space');
      env.step(1);
      assert.ok(env.player.state.velocity.y > 10.2 && env.player.state.velocity.y < 11.5,
        `shrunk jump vy=${env.player.state.velocity.y.toFixed(2)}`);

      // Positional reset (used by teleport / patrol) preserves size, while full reset() restores 1x
      env.player.reset(new THREE.Vector3(2, 5, -10));
      assert.equal(env.player.state.fishCaught, 2, 'positional reset preserves fishCaught');
      assert.ok(Math.abs(env.player.state.scale - shrunkTarget) < 0.01, 'positional reset preserves shrunk scale');

      env.player.reset();
      assert.equal(env.player.state.fishCaught, 0, 'full spawn reset clears fishCaught');
      assert.equal(env.player.state.scale, 1, 'full spawn reset restores 1x scale');
    } finally {
      hero.dispose();
      env.dispose();
    }
  }
});

test('water under the crosshair takes priority over Sky Tsar-Carp within grapple range', () => {
  const env = createLakeWorld();
  try {
    const finAnchor = new THREE.Vector3(0, 12, 26);
    const collider = env.world.createCollider(RAPIER.ColliderDesc.ball(2).setTranslation(0, 12, 26));
    env.city.skyCarp = { active: true, collider, colliderHandle: collider.handle, finAnchor };
    env.world.step();

    env.step(2);
    assert.equal(crosshairHint(env.player.state)?.id, 'fishCast');
    assert.equal(env.player.state.candidateAnchor, null);
    env.input.buttons.add(0);
    assert.ok(env.step().events.includes('cast'));
    assert.equal(env.player.state.anchor, null);
  } finally {
    env.dispose();
  }
});

test('holding LMB through bite automatically hooks fish, and HUD hints surface cast/wait/bite states', () => {
  const env = createLakeWorld({ character: 'lera' });
  try {
    env.step(2);
    const castHints = actionHints(env.player.state, '', 'lera');
    assert.ok(castHints.some((h) => h.id === 'fish-cast' && h.featured));
    assert.equal(crosshairHint(env.player.state)?.id, 'fishCast');

    // Press and keep holding LMB all the way through cast -> wait -> bite -> reel -> catch
    env.input.buttons.add(0);
    let sawWaitHint = false;
    let sawBiteHint = false;
    let caught = null;
    for (let i = 0; i < 320; i++) {
      const r = env.step(1);
      if (env.player.state.fishingPhase === 'wait') {
        sawWaitHint ||= crosshairHint(env.player.state)?.id === 'fishWait';
      }
      if (env.player.state.fishingPhase === 'bite') {
        sawBiteHint ||= crosshairHint(env.player.state)?.id === 'fishBite';
      }
      if (r.caught) {
        caught = r.caught;
        break;
      }
    }
    assert.ok(sawWaitHint, 'HUD surfaces wait hint');
    assert.ok(sawBiteHint, 'HUD surfaces bite alert hint');
    assert.ok(caught, 'holding LMB hooks and catches fish');
    assert.equal(env.player.state.fishCaught, 1);
    assert.ok(Math.abs(env.player.state.targetScale - 1 / 1.5) < 1e-4);
  } finally {
    env.dispose();
  }
});

test('20m Sky Tsar-Carp rises to 16th-floor altitude and lets hero, boxer, and lera grapple its dorsal fin and ride across the sky', () => {
  for (const character of ['hero', 'boxer', 'lera']) {
    const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
    world.timestep = dt;
    world.createCollider(RAPIER.ColliderDesc.cuboid(600, 0.5, 600).setTranslation(0, -0.5, 0));
    const scene = new THREE.Scene();
    const zhandarka = {
      points: [[-410, -340], [-280, -340], [-280, -210], [-410, -210]],
    };
    const fish = createFish({ scene, waterAreas: [zhandarka], world, RAPIER });
    assert.ok(fish.skyCarp, 'skyCarp created over Zhandarka');
    assert.equal(fish.skyCarp.mesh.scale.z, 20, '20-meter length');

    // Advance Tsar-Carp into Hryhorenka canyon cruise (~16th floor altitude)
    fish.skyCarp.cycleTime = 34;
    fish.step(dt, 0);
    world.step();
    assert.ok(fish.skyCarp.active && fish.skyCarp.position.y > 44, `cruising high at y=${fish.skyCarp.position.y}`);

    const fin = fish.skyCarp.finAnchor.clone();
    const spawn = new THREE.Vector3(fin.x - 18, fin.y - 12, fin.z - 18);
    const city = {
      spawn,
      colliderBuildings: new Map(),
      anchorPoints: [],
      waterAreas: [zhandarka],
      fish,
      skyCarp: fish.skyCarp,
    };
    const toFin = fin.clone().sub(spawn).normalize();
    const yaw = Math.atan2(toFin.x, toFin.z);
    const pitch = Math.asin(THREE.MathUtils.clamp(toFin.y, -0.99, 0.99));
    const input = { keys: new Set(), pressed: new Set(), buttons: new Set([0]), yaw, pitch };
    const player = createTraversal({ world, RAPIER, scene, city, input, character });
    try {
      const startPos = player.state.position.clone();
      for (let i = 0; i < 90; i++) {
        fish.step(dt, 0);
        player.update(dt);
        world.step();
        player.afterStep(dt);
      }
      assert.ok(player.state.anchor, `${character} stays tethered to Sky Tsar-Carp dorsal fin`);
      const movedHoriz = Math.hypot(player.state.position.x - startPos.x, player.state.position.z - startPos.z);
      assert.ok(movedHoriz > 14, `${character} is towed across the district by Sky Tsar-Carp (${movedHoriz.toFixed(1)}m)`);
      assert.ok(player.state.position.y > 35, `${character} stays airborne high in the canyon`);
    } finally {
      player.dispose();
      fish.dispose();
      world.free();
    }
  }
});

test('the fifth fish shortens a ground jump at nearly the same height and shakes the view on landing', () => {
  const env = createLakeWorld();
  const { player, world, camera, input, follow, step } = env;
  const quietCamera = camera.clone();
  const quietFollow = createFollowCamera(quietCamera, world, RAPIER, input);
  const advance = () => {
    step();
    quietFollow.update(dt, { ...player, state: { ...player.state, quietCamera: true } });
  };

  const jump = (fishCaught) => {
    player.state.fishCaught = fishCaught;
    player.state.targetScale = 1.5 ** fishCaught;
    player.reset(new THREE.Vector3(0, 1.05 * player.state.targetScale, -15));
    follow.reset();
    quietFollow.reset();
    for (let i = 0; i < 5; i++) advance();
    assert.ok(player.state.grounded);
    const start = player.state.position.y;
    let highest = start;
    input.pressed.add('Space');
    for (let ticks = 1; ticks <= 120; ticks++) {
      advance();
      highest = Math.max(highest, player.state.position.y);
      if (!player.state.grounded) continue;
      assert.ok(ticks > 1 && player.state.landImpact > 6);
      if (fishCaught >= 5) assert.ok(player.state.position.y - player.state.halfHeight <= 0.05);
      const shake = camera.position.distanceTo(quietCamera.position);
      for (let i = 0; i < 90; i++) advance();
      assert.ok(camera.position.distanceTo(quietCamera.position) < 0.001, 'camera settles after landing');
      return { ticks, height: highest - start, shake };
    }
    assert.fail('jump did not land');
  };

  try {
    const four = jump(4);
    const five = jump(5);
    assert.ok(five.ticks < four.ticks * 0.85, `flight time: ${four.ticks} → ${five.ticks} ticks`);
    assert.ok(Math.abs(five.height - four.height) < 0.15, `height: ${four.height} → ${five.height} m`);
    assert.equal(four.shake, 0);
    assert.ok(five.shake > 0.12, `camera displacement on impact: ${five.shake} m`);
  } finally {
    env.dispose();
  }
});

test('giants launch cars and crush props on contact while walking past nearby objects', () => {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.timestep = dt;
  world.createCollider(RAPIER.ColliderDesc.cuboid(400, 0.2, 400).setTranslation(0, -0.2, 0));

  const scene = new THREE.Scene();
  const destructibles = createDestructibles({ scene, world, RAPIER });
  const city = {
    spawn: new THREE.Vector3(-61, 1.05, -257),
    bounds: { minX: -220, maxX: 220, minZ: -360, maxZ: 250 },
    buildings: [
      {
        id: 'way/336648844',
        footprint: [[500, 500], [505, 500], [505, 505], [500, 505]],
        center: new THREE.Vector3(502.5, 0, 502.5),
        height: 12,
      },
    ],
    roads: [
      { width: 8, points: [[-180, -240], [0, -240], [180, -240]] },
      { width: 8, points: [[0, -340], [0, -240], [0, -140]] },
    ],
    paths: [],
    waterAreas: [],
    anchorPoints: [],
    colliderBuildings: new Map(),
    destructibles,
  };

  const input = { keys: new Set(), pressed: new Set(), buttons: new Set(), yaw: 0, pitch: 0 };
  const player = createTraversal({ world, RAPIER, scene, city, input, character: 'lera' });
  const life = createLife({ scene, city, world, RAPIER, input });

  const stepSim = (n = 1) => {
    let maxVy = -Infinity;
    let maxFootY = -Infinity;
    for (let i = 0; i < n; i++) {
      life.beforeStep(dt, player);
      player.update(dt);
      world.step();
      destructibles.step(dt);
      player.afterStep(dt);
      life.afterStep(dt, player);
      life.update(dt, player.state, i * dt);
      maxVy = Math.max(maxVy, player.state.velocity.y);
      maxFootY = Math.max(maxFootY, player.state.position.y - player.state.halfHeight);
    }
    return { maxVy, maxFootY };
  };

  try {
    // 0. Normal-size character crashing into a tree at run or grapple speed shakes leaves without breaking the tree.
    const intactTreeCol = world.createCollider(RAPIER.ColliderDesc.cylinder(2.0, 0.36).setTranslation(-50, 2.0, -250));
    const intactTree = destructibles.registerTree({ id: 'normal-size-tree', x: -50, z: -250, scale: 1, collider: intactTreeCol });
    player.reset(new THREE.Vector3(-50, 1.05, -250.5));
    player.body.setLinvel({ x: 0, y: 0, z: 32 }, true);
    destructibles.checkPlayerImpact(player);
    destructibles.step(dt);
    assert.equal(intactTree.broken, false, 'normal-size player crashing into tree does not break it');
    assert.equal(intactTreeCol.isValid(), true, 'tree collider stays solid for normal-size player');
    assert.ok(destructibles.metrics().activeParticles > 0, 'crashing into tree at normal size shakes foliage');

    const car0 = life.parkedCars()[0];
    assert.ok(car0, 'spawned street parked car');
    const startCarPos = [...car0.position];

    // 1. With only 2 fish (< 3), standing 5.5m from a parked car does NOT auto-launch it.
    player.reset(new THREE.Vector3(startCarPos[0] - 5.5, 1.05, startCarPos[2]));
    player.state.fishCaught = 2;
    player.state.targetScale = Math.pow(1.5, 2);
    player.state.scale = player.state.targetScale;
    stepSim(12);
    assert.equal(life.parkedCars()[0].mode, 'parked', '2-fish player standing nearby does not auto-repel car');

    // 2. The third fish enables launching parked cars on contact.
    player.state.fishCaught = 3;
    player.state.targetScale = Math.pow(1.5, 3);
    stepSim(30);
    assert.equal(life.parkedCars()[0].mode, 'parked', 'the nearby parked car stays put after the third fish');
    input.yaw = Math.PI / 2;
    input.keys.add('KeyW');
    for (let i = 0; i < 20 && life.parkedCars()[0].mode === 'parked'; i++) stepSim();
    input.keys.clear();
    const launchedSnap = life.parkedCars()[0];
    assert.equal(launchedSnap.mode, 'skid', '3-fish giant launches the parked car on contact');
    assert.ok(launchedSnap.alarm > 0, 'repelled car triggers alarm');
    assert.equal(life.getInteraction(player.state), '', '3-fish giant does not get enter-car prompt');

    let peakCarY = launchedSnap.position[1];
    for (let i = 0; i < 35; i++) {
      stepSim(1);
      peakCarY = Math.max(peakCarY, life.parkedCars()[0].position[1]);
    }
    const afterCarPos = life.parkedCars()[0].position;
    const carMoved = Math.hypot(afterCarPos[0] - startCarPos[0], afterCarPos[2] - startCarPos[2]);
    assert.ok(peakCarY > 1.5, `repelled car flies upward in an arc (peak y=${peakCarY.toFixed(2)})`);
    assert.ok(carMoved > 6, `repelled car flies far away from giant (moved ${carMoved.toFixed(2)}m)`);

    // 3. Traffic stays on its route until the giant touches the car.
    const tCar = life.trafficCars()[0];
    assert.ok(tCar, 'fixture has moving traffic');
    player.reset(new THREE.Vector3(tCar.position[0] - 5, player.state.halfHeight, tCar.position[2]));
    stepSim(3);
    const nearby = life.trafficCars().find(car => car.id === tCar.id);
    assert.ok(nearby, 'traffic keeps moving beside the giant');
    const parkedCount = life.parkedCars().length;
    player.reset(new THREE.Vector3(nearby.position[0] - 0.5, player.state.halfHeight, nearby.position[2]));
    stepSim();
    assert.ok(!life.trafficCars().some(car => car.id === tCar.id), 'traffic car is adopted on contact');
    assert.equal(life.parkedCars()[parkedCount].mode, 'skid', 'contact launches the traffic car');

    // 4. Walking a 5-fish giant straight through trees, low obstacles, and cars crushes trees, scatters cars, and never launches upward.
    player.reset(new THREE.Vector3(-40, 1.05, -200));
    player.state.fishCaught = 5;
    player.state.targetScale = Math.pow(1.5, 5);
    player.state.scale = player.state.targetScale;
    stepSim(2);

    for (let k = 1; k <= 4; k++) {
      const z = -200 + k * 9;
      const treeCol = world.createCollider(RAPIER.ColliderDesc.cylinder(2.0, 0.36).setTranslation(-40, 2.0, z));
      destructibles.registerTree({ id: `gauntlet-tree-${k}`, x: -40, z, scale: 1, collider: treeCol });
    }
    const sideTreeCol = world.createCollider(RAPIER.ColliderDesc.cylinder(2, 0.36).setTranslation(-36, 2, -180));
    const sideTree = destructibles.registerTree({ id: 'side-tree', x: -36, z: -180, collider: sideTreeCol });
    const sideBin = destructibles.registerProp({ id: 'side-bin', kind: 'litterbin', x: -37.5, y: 0.42, z: -178, hx: 0.28, hy: 0.42, hz: 0.28 });
    const pathBin = destructibles.registerProp({ id: 'path-bin', kind: 'litterbin', x: -40, y: 0.42, z: -174, hx: 0.28, hy: 0.42, hz: 0.28 });
    // Low non-destructible street obstacle (like a bus-stop bench / enclosure) directly in path
    world.createCollider(RAPIER.ColliderDesc.cuboid(1.5, 0.65, 0.8).setTranslation(-40, 0.65, -155));

    input.yaw = 0; // +Z
    input.keys.add('KeyW');
    const walkStats = stepSim(420);
    assert.equal(destructibles.metrics().brokenProps, 5, 'giant crushes the four trees and bin in its path');
    assert.ok(!sideTree.broken && !sideBin.broken, 'nearby tree and bin stay intact');
    assert.equal(pathBin.broken, true, 'a prop without a solid collider also breaks on contact');
    assert.ok(walkStats.maxFootY <= 2.1, `giant steps over 1.3m obstacle without sky-launching (maxFootY=${walkStats.maxFootY.toFixed(2)})`);
    assert.ok(player.state.position.z > -140, `giant walks past trees and obstacles (z=${player.state.position.z.toFixed(2)})`);
    assert.ok(walkStats.maxVy <= 2, `giant never launches upward while stepping over obstacles (maxVy=${walkStats.maxVy.toFixed(2)})`);
  } finally {
    life.dispose();
    player.dispose();
    destructibles.dispose();
    world.free();
  }
});
