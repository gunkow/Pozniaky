import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createHero } from '../src/characters/hero.js';
import { createLife } from '../src/life/index.js';
import { createDeer, buildLakesideDeerRoute } from '../src/life/deer.js';
import { createDeerRig } from '../src/life/deer-model.js';
import { groundClear } from '../src/life/routes.js';
import { createTraversal } from '../src/player/traversal.js';

await RAPIER.init();

test('deer model rig animates walk legs, lowers neck during grazing, and disposes cleanly', () => {
  const scene = new THREE.Scene();
  const rig = createDeerRig();
  scene.add(rig.root);

  assert.equal(rig.root.name, 'Lakeside deer');
  const meshNames = [];
  rig.root.traverse((o) => { if (o.isMesh) meshNames.push(o.name); });
  assert.ok(meshNames.includes('Deer torso'));
  assert.ok(meshNames.includes('Deer neck'));
  assert.ok(meshNames.includes('Deer head'));
  assert.ok(meshNames.includes('Deer tail'));
  assert.ok(meshNames.includes('Deer FL upper leg') && meshNames.includes('Deer BR lower leg'));

  rig.updatePose({ time: 1.0, phase: 0.4, speed: 1.4, grazeAmount: 0, alertAmount: 0 });
  const walkFL = rig.legs.FL.hip.rotation.x;
  const walkFR = rig.legs.FR.hip.rotation.x;
  assert.notEqual(walkFL, walkFR, 'walk cycle offsets front legs');

  rig.updatePose({ time: 2.0, phase: 0.4, speed: 0, grazeAmount: 1, alertAmount: 0 });
  assert.ok(rig.neckPivot.rotation.x > 1.3, `neck dips down to graze (${rig.neckPivot.rotation.x.toFixed(2)})`);

  rig.updatePose({ time: 2.5, phase: 0, speed: 0, grazeAmount: 0, alertAmount: 0.5, milkAmount: 1 });
  assert.ok(rig.bodyPivot.position.y < 0.84, 'deer braces slightly down when milked');

  const headMesh = rig.root.getObjectByName('Deer head');
  headMesh.geometry.computeBoundingBox();
  assert.ok(headMesh.geometry.boundingBox.max.y > 0.9, 'antlers reach tall crown height');
  assert.ok(headMesh.geometry.boundingBox.max.x > 0.4, 'antlers have wide majestic spread');

  rig.dispose();
  assert.equal(scene.children.length, 0);
});

test('deer stalks player from Zhandarka, watches at safe distance, flees on approach, and can be milked when caught', async () => {
  const data = JSON.parse(await readFile(new URL('../public/data/poz.json', import.meta.url)));
  const buildings = data.buildings.map((b) => {
    const xs = b.points.map((p) => p[0]);
    const zs = b.points.map((p) => p[1]);
    return {
      ...b,
      footprint: b.points,
      center: new THREE.Vector3((Math.min(...xs) + Math.max(...xs)) / 2, 0, (Math.min(...zs) + Math.max(...zs)) / 2),
    };
  });
  const obstacles = [...buildings, ...data.water];
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.createCollider(RAPIER.ColliderDesc.cuboid(2000, 0.1, 2000).setTranslation(0, -0.1, 0));

  const scene = new THREE.Scene();
  const messages = [];
  const spawn = new THREE.Vector3(-104.42, 1.05, -310.06);
  const city = { spawn, buildings, roads: data.roads, paths: data.paths, waterAreas: data.water, colliderBuildings: new Map(), anchorPoints: [] };
  const life = createLife({
    scene,
    city,
    world,
    RAPIER,
    onMessage: (m) => messages.push(m),
  });

  const input = { keys: new Set(), pressed: new Set(), buttons: new Set(), yaw: 0, pitch: 0 };
  const player = createTraversal({ world, RAPIER, city, scene, input, camera: new THREE.PerspectiveCamera() });
  const hero = await createHero({ scene });
  const deerModel = scene.getObjectByName('Lakeside deer');
  const initialDeerScale = deerModel.scale.x;
  try {
    const m = life.metrics();
    assert.equal(m.deer, 1);
    const snap0 = life.deer();
    assert.ok(snap0 && snap0.lakeName === 'Жандарка');
    assert.ok(snap0.waypoints.length >= 10, 'builds scenic shoreline route along Zhandarka');
    assert.ok(life.places.some((p) => p.kind === 'deer' && p.label === 'Олень'), 'registers deer on HUD minimap');
    const distFromSpawn = Math.hypot(snap0.position[0] - spawn.x, snap0.position[2] - spawn.z);
    assert.ok(distFromSpawn < 110 && snap0.position[0] > -90 && snap0.position[2] < -345,
      `deer starts near Zhandarka NE cove in view of spawn (dist=${distFromSpawn.toFixed(1)}m)`);

    // Distant/absent player falls back to calm lakeside walking without obstacles
    let t = 0;
    for (let i = 0; i < 60; i++) {
      t += 0.1;
      life.update(0.1, { position: new THREE.Vector3(1e5, 1.05, 1e5) }, t);
      const cur = life.deer();
      assert.ok(groundClear([cur.position[0], cur.position[2]], obstacles, 1.15), 'deer stays clear of water and buildings');
    }
    const afterPatrol = life.deer();
    const patrolled = Math.hypot(afterPatrol.position[0] - snap0.position[0], afterPatrol.position[2] - snap0.position[2]);
    assert.ok(patrolled > 2, `deer patrols calmly when no player is nearby (moved ${patrolled.toFixed(1)}m)`);

    // Player stands at spawn (~60m away): deer stalks closer until safe distance, then stops and watches player
    let sawStalk = false;
    for (let i = 0; i < 160; i++) {
      t += 0.1;
      life.update(0.1, { position: spawn, mode: 'ground' }, t);
      const cur = life.deer();
      assert.ok(groundClear([cur.position[0], cur.position[2]], obstacles, 1.1), 'stalking deer avoids buildings and water');
      if (cur.mode === 'stalk') sawStalk = true;
      if (cur.mode === 'watch' && i > 20) break;
    }
    assert.ok(sawStalk, 'deer stalks toward distant player');
    const watchSnap = life.deer();
    assert.equal(watchSnap.mode, 'watch', 'deer stops in watch mode at safe distance');
    const watchDist = Math.hypot(watchSnap.position[0] - spawn.x, watchSnap.position[2] - spawn.z);
    assert.ok(watchDist >= 14 && watchDist <= 22.5, `keeps safe watching distance (${watchDist.toFixed(1)}m)`);

    // Let heading settle and verify deer faces/watches the player
    for (let i = 0; i < 15; i++) {
      t += 0.1;
      life.update(0.1, { position: spawn, mode: 'ground' }, t);
    }
    const settledWatch = life.deer();
    const toPlayerYaw = Math.atan2(spawn.x - settledWatch.position[0], spawn.z - settledWatch.position[2]);
    const yawDiff = Math.abs(Math.atan2(Math.sin(toPlayerYaw - settledWatch.heading), Math.cos(toPlayerYaw - settledWatch.heading)));
    assert.ok(yawDiff < 0.25, `watching deer faces player directly (yawDiff=${yawDiff.toFixed(2)} rad)`);

    // Approaching closer than 14m causes deer to flee away from player
    const approachPos = new THREE.Vector3(settledWatch.position[0] + 6, 1.05, settledWatch.position[2]);
    for (let i = 0; i < 10; i++) {
      t += 0.1;
      life.update(0.1, { position: approachPos, mode: 'ground' }, t);
      const cur = life.deer();
      assert.ok(groundClear([cur.position[0], cur.position[2]], obstacles, 1.1), 'fleeing deer stays clear of buildings and water');
    }
    const fleeSnap = life.deer();
    assert.equal(fleeSnap.mode, 'flee');
    const fleeDist = Math.hypot(fleeSnap.position[0] - approachPos.x, fleeSnap.position[2] - approachPos.z);
    assert.ok(fleeDist > 9, `fleeing deer opens distance from approaching player (dist=${fleeDist.toFixed(1)}m)`);

    // Catching up lets player milk the deer
    messages.length = 0;
    const catchPos = new THREE.Vector3(fleeSnap.position[0] + 2.0, 1.05, fleeSnap.position[2]);
    player.reset(catchPos);
    world.step();
    player.afterStep();
    assert.match(life.getInteraction(player.state), /Подоїти оленя/i);
    assert.equal(life.interact(player.state), true);
    assert.equal(life.deer().mode, 'milked');
    assert.equal(life.getInteraction(player.state), '');
    assert.equal(messages.length, 0);

    const { stand } = player.state.milking;
    const pail = scene.getObjectByName('Milking pail');
    const leftArm = hero.root.getObjectByName('Arm.L');
    const rightArm = hero.root.getObjectByName('Arm.R');
    const step = 1 / 60;
    let sawLeftStroke = false, sawRightStroke = false, sawMilk = false;
    for (let i = 0; i < 150; i++) {
      player.update(step);
      world.step();
      player.afterStep(step);
      t += step;
      life.update(step, player.state, t);
      hero.update(step, player.state);
      if (pail.visible && player.state.milking?.progress > 0.45) {
        assert.ok(Math.hypot(player.state.position.x - stand.x, player.state.position.z - stand.z) < 0.12);
        sawLeftStroke ||= leftArm.rotation.x - rightArm.rotation.x > 0.14;
        sawRightStroke ||= rightArm.rotation.x - leftArm.rotation.x > 0.14;
        sawMilk ||= pail.parent.children.some(o => o.name === 'Milk droplet' && o.visible);
      }
    }
    assert.ok(sawLeftStroke && sawRightStroke && sawMilk, 'both hands pump milk into the pail');
    assert.equal(pail.visible, false);
    assert.equal(player.state.milking, null);
    assert.equal(messages.length, 1);
    assert.match(messages[0], /подоєно|молока|молоко/i);
    assert.equal(life.deer().milkedCount, 1);
    assert.equal(player.state.milkedCount, 1);
    assert.equal(player.state.targetScale, 1.5);
    assert.equal(life.metrics().deerMilked, 1);
    assert.equal(life.getInteraction(player.state), '', 'interaction goes on brief cooldown right after milking');
    assert.equal(life.deer().mode, 'flee');

    for (let i = 0; i < 180; i++) {
      player.update(step);
      world.step();
      player.afterStep(step);
      t += step;
      life.update(step, player.state, t);
    }
    const firstDeerScale = deerModel.scale.x;
    assert.ok(firstDeerScale > initialDeerScale * 1.4 && firstDeerScale < initialDeerScale * 1.5);
    const [x, y, z] = life.deer().position;
    player.reset(new THREE.Vector3(x + 2, y + player.state.halfHeight, z));
    world.step();
    player.afterStep();
    assert.equal(life.interact(player.state), true);
    for (let i = 0; i < 210; i++) {
      player.update(step);
      world.step();
      player.afterStep(step);
      t += step;
      life.update(step, player.state, t);
    }
    assert.equal(player.state.milkedCount, 2);
    assert.equal(player.state.targetScale, 2.25);
    assert.ok(deerModel.scale.x > firstDeerScale * 1.4 && deerModel.scale.x < firstDeerScale * 1.5);
    player.reset();
    life.resetPlayer();
    life.update(step, player.state, t + step);
    assert.equal(deerModel.scale.x, initialDeerScale);
  } finally {
    hero.dispose();
    player.dispose();
    life.dispose();
    world.free();
  }
  assert.equal(scene.children.length, 0);
});

test('distant deer accelerates to catch a running player and slows back to watching distance', () => {
  const deer = createDeer({
    group: new THREE.Group(),
    city: { waterAreas: [{ id: 'pond', points: [[-20, -20], [20, -20], [20, 20], [-20, 20]] }] },
  });
  const state = { position: new THREE.Vector3(), mode: 'ground' };
  const step = 1 / 60;
  try {
    const speeds = [];
    for (const distance of [50, 100, 240, 600]) {
      for (let i = 0; i < 120; i++) {
        const { position } = deer.snapshot();
        state.position.set(position[0] + distance, 1.05, position[2]);
        deer.update(step, state);
      }
      speeds.push(deer.snapshot().speed);
    }
    assert.ok(speeds[0] > 3.2 && speeds[0] < 9.3, 'ordinary following keeps its existing speed');
    assert.ok(speeds[1] > speeds[0] + 3, 'falling farther behind increases pursuit speed');
    assert.ok(speeds[2] > 41.7, 'distant deer can outrun even a car at its maximum speed');
    assert.ok(speeds[3] <= 60, 'catch-up speed stays capped');

    const start = deer.snapshot().position;
    state.position.set(start[0] + 240, 1.05, start[2]);
    for (let i = 0; i < 600; i++) {
      state.position.x += 18 * step;
      deer.update(step, state);
    }
    const following = deer.snapshot();
    const gap = state.position.x - following.position[0];
    assert.ok(gap > 0 && gap < 140, `deer closes the gap on a running player (${gap.toFixed(1)}m)`);

    for (let i = 0; i < 1800; i++) deer.update(step, state);
    const watching = deer.snapshot();
    const watchDistance = Math.hypot(state.position.x - watching.position[0], state.position.z - watching.position[2]);
    assert.equal(watching.mode, 'watch');
    assert.ok(watchDistance >= 14 && watchDistance <= 22, 'deer slows to its safe watching distance');
    assert.ok(watching.speed < 0.05, 'deer stops after catching up');
  } finally {
    deer.dispose();
  }
});

test('deer handles synthetic lake loops and empty cities safely', () => {
  const route = buildLakesideDeerRoute({
    waterAreas: [{ id: 'pond', name: 'Ставок', points: [[-20, -20], [20, -20], [20, 20], [-20, 20]] }],
  });
  assert.ok(route && route.closed && route.waypoints.length >= 4);

  const emptyGroup = new THREE.Group();
  const emptyDeer = createDeer({ group: emptyGroup, city: { waterAreas: [] } });
  assert.equal(emptyDeer.count, 0);
  assert.equal(emptyDeer.snapshot(), null);
  assert.equal(emptyDeer.getInteraction({ position: new THREE.Vector3() }), '');
  assert.equal(emptyDeer.interact({ position: new THREE.Vector3() }), false);
  emptyDeer.dispose();
});
