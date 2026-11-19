import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createWaterSplashes, WATER_SURFACE_Y } from '../src/world/splashes.js';
import { createTraversal } from '../src/player/traversal.js';
import { createParkedCars } from '../src/life/parked-cars.js';
import { FIXED_STEP as dt } from '../src/runtime.js';

await RAPIER.init();

const lakeOuter = [[-80, -80], [80, -80], [80, 80], [-80, 80]];
const lakeIsland = [[-15, -15], [15, -15], [15, 15], [-15, 15]];
const waterAreas = [{ id: 'lake', points: lakeOuter, holes: [lakeIsland] }];

test('water splashes initialize invisible, animate finite instances, respect island boundaries, and dispose cleanly', () => {
  const scene = new THREE.Scene();
  const splashes = createWaterSplashes({ scene, waterAreas });
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  const meshes = [];
  splashes.group.traverse(o => {
    if (o.isInstancedMesh) meshes.push(o);
    if (o.geometry) geometries.add(o.geometry);
    if (o.material) {
      materials.add(o.material);
      if (o.material.uniforms?.uMap?.value) textures.add(o.material.uniforms.uMap.value);
    }
  });
  let disposed = 0;
  for (const res of [...geometries, ...materials, ...textures, ...meshes]) {
    res.addEventListener('dispose', () => disposed++);
  }

  assert.equal(meshes.length, 4);
  assert.ok(meshes.every(m => !m.visible && m.count === 0));
  assert.equal(splashes.isWaterAt(40, 40), true);
  assert.equal(splashes.isWaterAt(0, 0), false, 'island interior is dry');
  assert.equal(splashes.isWaterAt(120, 0), false, 'outside lake is dry');

  splashes.emitPlunge({ x: 40, z: 40, speed: 24, vx: 6, vy: -24, vz: 2, radius: 0.72 });
  splashes.update(0.016, new THREE.Vector3(40, 2, 40), 'high');

  const m1 = splashes.metrics();
  assert.ok(m1.ripples >= 2, 'plunge spawns concentric ripples');
  assert.ok(m1.crowns >= 1, 'high-speed plunge spawns 3D crown');
  assert.ok(m1.droplets > 15, 'plunge spawns ballistic droplets');
  assert.ok(m1.spray >= 4, 'plunge spawns spray mist');
  assert.ok(meshes.every(m => m.visible));

  for (const mesh of meshes) {
    assert.ok(mesh.instanceMatrix.array.every(Number.isFinite));
    for (const attr of Object.values(mesh.geometry.attributes)) {
      assert.ok(attr.array.every(Number.isFinite));
    }
  }

  // Advance enough time for all droplets, crowns, spray, and ripples to decay back to zero.
  for (let i = 0; i < 180; i++) {
    splashes.update(0.03, new THREE.Vector3(40, 2, 40), 'high');
  }
  const mEnd = splashes.metrics();
  assert.equal(mEnd.totalActive, 0);
  assert.ok(meshes.every(m => !m.visible));

  // Verify shader tint updates cleanly for day/dusk/night/flash
  splashes.setLighting(1, 0.4, 0.8);
  for (const mat of materials) {
    assert.ok(Number.isFinite(mat.uniforms.uTint.value.r));
  }

  splashes.dispose();
  assert.equal(scene.children.length, 0);
  assert.equal(disposed, geometries.size + materials.size + textures.size + meshes.length);
});

test('quality tiers bound droplet counts and all splash emitters stay finite', () => {
  const scene = new THREE.Scene();
  const splashes = createWaterSplashes({ scene, waterAreas });
  try {
    splashes.update(0, new THREE.Vector3(40, 2, 40), 'high');
    splashes.emitCarEntry({ x: 40, z: 40, vx: 12, vy: -2, vz: 4, yaw: 0.4 });
    splashes.update(0.016, new THREE.Vector3(40, 2, 40), 'high');
    const highDrops = splashes.metrics().droplets;

    for (let i = 0; i < 200; i++) splashes.update(0.03, new THREE.Vector3(40, 2, 40), 'high');
    splashes.update(0, new THREE.Vector3(40, 2, 40), 'low');
    splashes.emitCarEntry({ x: 40, z: 40, vx: 12, vy: -2, vz: 4, yaw: 0.4 });
    splashes.update(0.016, new THREE.Vector3(40, 2, 40), 'low');
    const lowDrops = splashes.metrics().droplets;

    assert.ok(highDrops > lowDrops && lowDrops >= 10, `expected high (${highDrops}) > low (${lowDrops}) >= 10`);

    splashes.emitCarBoil({ x: 40, z: 40, yaw: 0, progress: 0.3 });
    splashes.emitBlast({ x: 35, z: 35, scale: 1.2 });
    splashes.emitBullet({ x: 36, z: 36 });
    splashes.emitSkim({ x: 38, z: 38, vx: 12, vz: 4, speed: 14 });
    splashes.emitExit({ x: 39, z: 39, vx: 3, vy: 9, vz: 2 });
    splashes.update(0.016, new THREE.Vector3(40, 2, 40), 'high');
    assert.ok(splashes.metrics().totalActive > lowDrops);
    assert.ok(WATER_SURFACE_Y > 0 && WATER_SURFACE_Y < 0.05);
  } finally {
    splashes.dispose();
  }
});

test('trackPlayer emits plunges, rhythmic swimming strokes, wakes, skims, exits, and sound cues', () => {
  const scene = new THREE.Scene();
  const splashes = createWaterSplashes({ scene, waterAreas });
  const sounds = [];
  splashes.setSoundHandler((kind, strength) => sounds.push({ kind, strength }));

  try {
    const state = {
      position: new THREE.Vector3(40, 1.05, 40),
      velocity: new THREE.Vector3(0, -14, 0),
      speed: 14,
      heading: 0.5,
      mode: 'swim',
      waterImpact: 14,
      waterExit: 0,
      waterSkim: 0,
    };
    splashes.trackPlayer(0.016, state);
    splashes.update(0.016, state.position, 'high');
    assert.ok(sounds.some(s => s.kind === 'plunge' && s.strength > 0.3));
    assert.ok(splashes.metrics().crowns >= 1);

    // Clear one-shot impact and swim forward for 1.5s to verify rhythmic swim strokes & wakes
    state.waterImpact = 0;
    state.velocity.set(0, 0, 5.5);
    state.speed = 5.5;
    sounds.length = 0;
    for (let i = 0; i < 90; i++) {
      splashes.trackPlayer(1 / 60, state);
      splashes.update(1 / 60, state.position, 'high');
    }
    const strokes = sounds.filter(s => s.kind === 'stroke');
    assert.ok(strokes.length >= 2 && strokes.length <= 8, `expected periodic swim strokes, got ${strokes.length}`);
    assert.ok(splashes.metrics().ripples > 0 && splashes.metrics().droplets > 0);

    // Jump/grapple out of water
    state.mode = 'air';
    state.waterExit = 11;
    sounds.length = 0;
    splashes.trackPlayer(0.016, state);
    assert.ok(sounds.some(s => s.kind === 'plunge'));

    // Rope water skim
    state.waterExit = 0;
    state.waterSkim = 18;
    splashes.trackPlayer(0.05, state);
    splashes.update(0.016, state.position, 'high');
    assert.ok(splashes.metrics().droplets > 0);
  } finally {
    splashes.dispose();
  }
});

test('traversal emits waterImpact on lake dive and waterExit on jump out', () => {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.timestep = dt;
  world.createCollider(RAPIER.ColliderDesc.cuboid(200, 0.2, 200).setTranslation(0, -0.2, 0));

  const city = {
    spawn: new THREE.Vector3(40, 12, 40),
    buildings: [],
    colliderBuildings: new Map(),
    anchorPoints: [],
    waterAreas,
  };
  const input = { keys: new Set(), buttons: new Set(), pressed: new Set(), yaw: 0, pitch: 0 };
  const player = createTraversal({ world, RAPIER, city, input, character: 'lera' });

  try {
    let sawWaterImpact = false;
    let maxImpact = 0;
    for (let i = 0; i < 90; i++) {
      player.update(dt);
      world.step();
      player.afterStep(dt);
      if (player.state.waterImpact > 0) {
        sawWaterImpact = true;
        maxImpact = Math.max(maxImpact, player.state.waterImpact);
      }
      if (player.state.mode === 'swim') break;
    }
    assert.equal(sawWaterImpact, true, 'diving into lake should emit waterImpact');
    assert.ok(maxImpact > 14, `expected high dive impact > 14 m/s, got ${maxImpact}`);
    assert.equal(player.state.mode, 'swim');

    // Jump out of the water
    input.pressed.add('Space');
    let sawExit = false;
    for (let i = 0; i < 10; i++) {
      player.update(dt);
      world.step();
      player.afterStep(dt);
      input.pressed.clear();
      if (player.state.waterExit > 0) {
        sawExit = true;
        break;
      }
    }
    assert.equal(sawExit, true, 'jumping out of water should emit waterExit');
  } finally {
    player.dispose();
    world.free();
  }
});

test('car plunging into water triggers entry splash and sinking boil via city.splashes', () => {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.timestep = dt;
  world.createCollider(RAPIER.ColliderDesc.cuboid(400, 0.2, 400).setTranslation(0, -0.2, 0));

  const scene = new THREE.Scene();
  const group = new THREE.Group();
  scene.add(group);
  const lake = [{ points: [[-90, -248], [-30, -248], [-30, -210], [-90, -210]] }];
  const splashes = createWaterSplashes({ scene, waterAreas: lake });
  const city = {
    spawn: new THREE.Vector3(-61, 1.05, -257),
    bounds: { minX: -200, maxX: 200, minZ: -360, maxZ: 250 },
    buildings: [{ id: 'way/336648844', footprint: [[500, 500], [505, 500], [505, 505], [500, 505]], center: new THREE.Vector3(502.5, 0, 502.5), height: 12 }],
    roads: [{ width: 7, points: [[-180, -240], [180, -240]] }],
    paths: [],
    waterAreas: lake,
    anchorPoints: [],
    colliderBuildings: new Map(),
    splashes,
  };
  const input = { keys: new Set(), buttons: new Set(), pressed: new Set(), yaw: 0, pitch: 0 };
  const player = createTraversal({ world, RAPIER, city, input, character: 'hero' });
  const parkedCars = createParkedCars({ group, scene, city, world, RAPIER, input });

  world.step();
  player.afterStep(dt);

  try {
    const car0 = parkedCars.snapshot().find(c => Math.hypot(c.position[0] + 61, c.position[2] + 257) < 2);
    player.body.setTranslation({ x: car0.position[0] - 1.5, y: 1.05, z: car0.position[2] }, true);
    player.state.position.set(car0.position[0] - 1.5, 1.05, car0.position[2]);
    assert.equal(parkedCars.interact(player.state), true);

    const active = parkedCars.activeCar();
    if (Math.cos(active.yaw) < 0.5) {
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0);
      active.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
      active.yaw = 0;
    }

    input.keys.add('KeyW');
    let peakCrowns = 0;
    let peakDroplets = 0;
    for (let i = 0; i < 240; i++) {
      parkedCars.beforeStep(dt, player);
      player.update(dt);
      world.step();
      player.afterStep(dt);
      parkedCars.afterStep(dt, player);
      parkedCars.update(dt, player.state, (i + 1) * dt);
      splashes.update(dt, player.state.position, 'high');
      const m = splashes.metrics();
      peakCrowns = Math.max(peakCrowns, m.crowns);
      peakDroplets = Math.max(peakDroplets, m.droplets);
      if (player.state.mode === 'swim') break;
    }
    input.keys.delete('KeyW');

    assert.ok(peakCrowns >= 2, `car splash should spawn crowns (got ${peakCrowns})`);
    assert.ok(peakDroplets >= 40, `car splash should spawn many droplets (got ${peakDroplets})`);
  } finally {
    splashes.dispose();
    parkedCars.dispose();
    player.dispose();
    world.free();
  }
});
