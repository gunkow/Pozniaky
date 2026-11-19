import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createDestructibles } from '../src/physics/destructibles.js';
import { createCity } from '../src/world/city.js';
import { createStreets } from '../src/world/streets.js';
import { createParkedCars } from '../src/life/parked-cars.js';
import { createTraversal } from '../src/player/traversal.js';
import { FIXED_STEP as dt } from '../src/runtime.js';

await RAPIER.init();
const data = JSON.parse(await readFile(new URL('../public/data/poz.json', import.meta.url)));

function makeGroundWorld() {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.timestep = dt;
  world.createCollider(RAPIER.ColliderDesc.cuboid(400, 0.2, 400).setTranslation(0, -0.2, 0));
  return world;
}

test('tree light hit shakes foliage while high-speed hit shatters into ragdoll-jointed trunk, crown, limbs, stump and leaves', () => {
  const world = makeGroundWorld();
  const scene = new THREE.Scene();
  const sounds = [];
  const d = createDestructibles({
    scene,
    world,
    RAPIER,
    onSound: (kind, strength) => sounds.push({ kind, strength }),
  });

  try {
    let hidden = false;
    const collider = world.createCollider(RAPIER.ColliderDesc.cylinder(2.0, 0.45).setTranslation(10, 2.0, 0));
    const prop = d.registerTree({
      id: 'tree-1',
      x: 10,
      z: 0,
      scale: 1,
      rotation: 0.3,
      collider,
      onHide: () => { hidden = true; },
    });

    // Sub-threshold car bump shakes leaves without destroying the tree.
    const slowCar = {
      position: new THREE.Vector3(9.4, 0.65, 0),
      velocity: new THREE.Vector3(3.5, 0, 0),
      yaw: Math.PI / 2,
    };
    const slowHits = d.checkCarSweeps([{ car: slowCar, halfW: 0.9, halfL: 1.98 }], dt);
    assert.equal(slowHits.length, 0);
    assert.equal(prop.broken, false);
    assert.equal(hidden, false);
    assert.equal(collider.isValid(), true, 'static tree collider stays intact on light bump');
    d.step(dt);
    assert.ok(d.metrics().activeParticles >= 8, 'light bump shakes loose leaves/blossoms');

    // High-speed dynamic car slams through the tree.
    const carBody = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(9.2, 0.65, 0)
        .setLinvel(12.5, 0, 0),
    );
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.9, 0.55, 1.95), carBody);
    const fastCar = { body: carBody, yaw: Math.PI / 2 };

    const hits = d.checkCarSweeps([{ car: fastCar, halfW: 0.9, halfL: 1.98 }], dt);
    assert.equal(hits.length, 1);
    assert.ok(hits[0].scrub < 1 && hits[0].scrub > 0.65, 'car slows on impact instead of dead-stopping');
    assert.equal(prop.broken, true);
    assert.equal(hidden, true);
    assert.equal(collider.isValid(), false, 'static tree collider is removed on shatter');
    assert.equal(sounds.length, 1);
    assert.equal(sounds[0].kind, 'tree');

    const m0 = d.metrics();
    assert.equal(m0.brokenProps, 1);
    assert.equal(m0.activeDebrisGroups, 1);

    // Step simulation so debris flies, joints flex/break on impact, and sensor grace ends cleanly.
    const debrisRoot = scene.getObjectByName('Destructible debris');
    assert.ok(debrisRoot, 'destructible debris root added to scene');
    world.step();
    d.step(dt);
    assert.ok(d.metrics().activeParticles >= 24);
    assert.ok(carBody.linvel().x > 6, 'car keeps forward momentum right after shattering tree');
    for (let i = 1; i < 45; i++) {
      world.step();
      d.step(dt);
    }
    assert.ok(carBody.translation().x > 12, 'car plowed cleanly past the shattered tree position');
  } finally {
    d.dispose();
    world.free();
  }
});

test('walking into a tree breaks it only after two completed milkings', () => {
  const world = makeGroundWorld();
  const d = createDestructibles({ scene: new THREE.Scene(), world, RAPIER });
  try {
    const collider = world.createCollider(RAPIER.ColliderDesc.cylinder(2, 0.45).setTranslation(0, 2, 0));
    const tree = d.registerTree({ id: 'tree', x: 0, z: 0, scale: 1, rotation: 0, collider });
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(-1.1, 2.36, 0));
    const state = { mode: 'ground', scale: 2.25, milkedCount: 0 };
    const velocity = new THREE.Vector3(10, 0, 0);
    const player = { state, body, velocity };
    assert.equal(d.checkPlayerImpact(player, dt), 0);
    state.milkedCount = 1;
    assert.equal(d.checkPlayerImpact(player, dt), 0);
    state.milkedCount = 2;
    velocity.x = 0;
    assert.equal(d.checkPlayerImpact(player, dt), 0, 'standing still leaves the tree intact');
    velocity.x = 1;
    assert.equal(d.checkPlayerImpact(player, dt), 1);
    assert.equal(tree.broken, true);
    assert.equal(collider.isValid(), false);
  } finally {
    d.dispose();
    world.free();
  }
});

test('forward input knocks down a tree at the third size only', () => {
  for (const milkedCount of [0, 1, 2]) {
    const world = makeGroundWorld();
    const scene = new THREE.Scene();
    const destructibles = createDestructibles({ scene, world, RAPIER });
    const collider = world.createCollider(RAPIER.ColliderDesc.cylinder(2, 0.45).setTranslation(0, 2, 5));
    const tree = destructibles.registerTree({ id: 'tree', x: 0, z: 5, scale: 1, rotation: 0, collider });
    const city = { spawn: new THREE.Vector3(0, 1.05, 0), destructibles, buildings: [], anchorPoints: [], colliderBuildings: new Map() };
    const input = { keys: new Set(['KeyW']), pressed: new Set(), buttons: new Set(), yaw: 0, pitch: 0 };
    const player = createTraversal({ world, RAPIER, camera: new THREE.PerspectiveCamera(), scene, city, input });
    try {
      player.state.milkedCount = milkedCount;
      player.state.targetScale = 1.5 ** milkedCount;
      for (let i = 0; i < 120; i++) {
        destructibles.checkPlayerImpact(player);
        player.update(dt);
        world.step();
        destructibles.step(dt);
        player.afterStep(dt);
      }
      assert.equal(tree.broken, milkedCount === 2);
      if (milkedCount === 2) assert.ok(player.state.position.z > 5);
    } finally {
      player.dispose();
      destructibles.dispose();
      world.free();
    }
  }
});

test('fence bays break with domino chain reaction on violent impacts and form ragdoll link on medium hits', () => {
  const world = makeGroundWorld();
  const scene = new THREE.Scene();
  const d = createDestructibles({ scene, world, RAPIER });

  try {
    const hiddenIds = new Set();
    const bays = [];
    for (let i = 0; i < 3; i++) {
      const x = i * 2.6;
      const col = world.createCollider(RAPIER.ColliderDesc.cuboid(0.14, 0.7, 1.3).setTranslation(x, 0.7, 12));
      bays.push(d.registerFenceBay({
        id: `bay-${i}`,
        x,
        z: 12,
        yaw: Math.PI / 2,
        length: 2.6,
        height: 1.4,
        collider: col,
        onHide: () => hiddenIds.add(i),
      }));
    }

    // Violent blast at bay-0 should domino to bay-1 (2.6m away <= 3.35m) and stop before bay-2 (5.2m away).
    d.shatterProp(bays[0], 0, 1, 12.0, 0.12);
    assert.equal(bays[0].broken, true);
    assert.equal(bays[1].broken, true, 'adjacent fence bay within 3.35m triggers domino break');
    assert.equal(bays[2].broken, false, 'distant fence bay 5.2m away remains standing');
    assert.deepEqual([...hiddenIds].sort(), [0, 1]);

    // Medium speed hit on bay-2 (< 10.5 m/s) creates a ragdoll joint between post and top rail without domino.
    d.shatterProp(bays[2], 0, 1, 6.5, 0.12);
    assert.equal(bays[2].broken, true);
    assert.equal(hiddenIds.has(2), true);
    assert.equal(d.metrics().activeDebrisGroups, 3);

    for (let i = 0; i < 20; i++) {
      world.step();
      d.step(dt);
    }
    const particleMesh = scene.getObjectByName('Destructible particles');
    assert.equal(particleMesh.visible, true);
    for (let i = 0; i < 300; i++) d.step(dt);
    assert.equal(d.metrics().activeParticles, 0);
    assert.equal(particleMesh.visible, false, 'particle mesh hides when zero particles remain');
  } finally {
    d.dispose();
    world.free();
  }
});

test('street props (lamp, bench, litterbin, planter), explosions, high-speed player slam, and pool recycling', () => {
  const world = makeGroundWorld();
  const scene = new THREE.Scene();
  const d = createDestructibles({ scene, world, RAPIER });

  try {
    const hidden = [];
    const lampCol = world.createCollider(RAPIER.ColliderDesc.cylinder(2.5, 0.14).setTranslation(0, 2.5, 0));
    const benchCol = world.createCollider(RAPIER.ColliderDesc.cuboid(0.9, 0.45, 0.3).setTranslation(4, 0.45, 0));

    const lamp = d.registerProp({ id: 'lamp', kind: 'lamp', x: 0, y: 2.5, z: 0, radius: 0.35, hx: 0.25, hy: 2.5, hz: 0.25, collider: lampCol, onHide: () => hidden.push('lamp') });
    const bench = d.registerProp({ id: 'bench', kind: 'bench', x: 4, y: 0.45, z: 0, radius: 0.95, hx: 0.9, hy: 0.45, hz: 0.35, collider: benchCol, onHide: () => hidden.push('bench') });
    const bin = d.registerProp({ id: 'bin', kind: 'litterbin', x: 6, y: 0.4, z: 0, radius: 0.4, hx: 0.3, hy: 0.4, hz: 0.3, onHide: () => hidden.push('bin') });
    const planter = d.registerProp({ id: 'planter', kind: 'planter', x: 8, y: 0.45, z: 0, radius: 0.6, hx: 0.5, hy: 0.45, hz: 0.5, onHide: () => hidden.push('planter') });

    // Explosion breaks nearby lamp and bench (within radius 3.0m) without touching bin/planter outside radius.
    const blastBroken = d.applyBlast(new THREE.Vector3(2, 0.5, 0), 3.0, 18);
    assert.equal(blastBroken, 2);
    assert.equal(lamp.broken, true);
    assert.equal(bench.broken, true);
    assert.equal(lampCol.isValid(), false);
    assert.equal(benchCol.isValid(), false);
    assert.equal(bin.broken, false);
    assert.equal(planter.broken, false);

    // High-speed player impact breaks litterbin & planter.
    const pBody = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(6.1, 1.0, 0).setLinvel(9.0, 0, 0));
    const player = {
      body: pBody,
      state: { mode: 'air', knockbackPhase: null, character: 'hero' },
    };
    const pBroken1 = d.checkPlayerImpact(player);
    assert.equal(pBroken1, 1);
    assert.equal(bin.broken, true);

    pBody.setTranslation({ x: 8.1, y: 1.0, z: 0 }, true);
    const pBroken2 = d.checkPlayerImpact(player);
    assert.equal(pBroken2, 1);
    assert.equal(planter.broken, true);
    assert.deepEqual(hidden.sort(), ['bench', 'bin', 'lamp', 'planter']);

    // Pool cap keeps activeDebrisGroups bounded at 32 when breaking many props rapidly.
    for (let i = 0; i < 40; i++) {
      const extra = d.registerProp({ id: `bin-${i}`, kind: 'litterbin', x: 40 + i * 2, y: 0.4, z: 0, radius: 0.4 });
      d.shatterProp(extra, 1, 0, 10, 0.1);
    }
    assert.equal(d.metrics().activeDebrisGroups, 32, 'debris group pool caps at 32 active groups');
  } finally {
    d.dispose();
    world.free();
  }
});

test('full Pozniaky city + streets + parkedCars integration shatters real props cleanly and preserves visibility/disposal invariants', async () => {
  const world = makeGroundWorld();
  const scene = new THREE.Scene();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => data });

  let city, streets, player, parkedCars;
  try {
    city = await createCity({ scene, world, RAPIER, quality: 'high' });
    streets = createStreets({ scene, world, RAPIER, city });

    const m = city.destructibles.metrics();
    assert.ok(m.totalProps > 200, `expected hundreds of destructible props registered, got ${m.totalProps}`);

    // Verify world.test.mjs distance-culling invariant still holds for all city InstancedMeshes including destructible fences.
    city.update(0, new THREE.Vector3(1e6, 0, 1e6));
    city.group.traverse((obj) => {
      if (obj.isInstancedMesh && obj.name !== 'landmark facade') {
        assert.equal(obj.visible, false, `expected ${obj.name} hidden when far away`);
      }
    });
    city.update(0, city.spawn);

    const fenceMesh = city.group.getObjectByName('destructible fences');
    assert.ok(fenceMesh, 'destructible fences instanced mesh created');

    const group = new THREE.Group();
    scene.add(group);
    const input = { keys: new Set(), buttons: new Set(), pressed: new Set(), yaw: 0, pitch: 0 };
    player = createTraversal({ world, RAPIER, city, input, character: 'hero' });
    parkedCars = createParkedCars({ group, scene, city, world, RAPIER, input });

    // Drive a car directly into the nearest fence bay (or tree) using parkedCars.beforeStep.
    const car0 = parkedCars.snapshot()[0];
    assert.ok(car0, 'parked car exists in real city');
    const targetProp = city.destructibles.props.find(p => p.kind === 'fence') || city.destructibles.props[0];
    assert.ok(targetProp, 'destructible prop exists in real city');

    const adopted = parkedCars.adoptCar(
      { x: targetProp.x, z: targetProp.z - 4.5, yaw: 0, color: '#aa6551', speed: 12 },
      player.state,
      { enter: true },
    );
    assert.ok(adopted, 'adopted car positioned before target prop');
    input.keys.add('KeyW');
    for (let i = 0; i < 40; i++) {
      parkedCars.beforeStep(dt, player);
      world.step();
      city.destructibles.step(dt);
      parkedCars.afterStep(dt, player);
    }
    assert.equal(targetProp.broken, true, 'driven car plowed through and broke the real city prop');
    assert.ok(city.destructibles.metrics().brokenProps >= 1);
    assert.ok(city.destructibles.metrics().activeDebrisGroups >= 1);

    // Also verify applyBlast on real city props near spawn.
    const brokenBlast = city.destructibles.applyBlast(city.spawn, 35, 16);
    assert.ok(brokenBlast >= 1, 'blast broke real city props near spawn');
    for (let i = 0; i < 10; i++) {
      world.step();
      city.destructibles.step(dt);
    }
  } finally {
    parkedCars?.dispose();
    player?.dispose();
    streets?.dispose();
    city?.dispose();
    globalThis.fetch = oldFetch;
    world.free();
  }
});
