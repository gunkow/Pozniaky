import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createParkedCars, carAcceleration, CAR_MAX_SPEED, CAR_MAX_SPEED_KMH, CAR_SOFT_CAP_SPEED } from '../src/life/parked-cars.js';
import { createPeople, detectVehicleHit, computeVehicleLaunch } from '../src/life/people.js';
import { createPatrol } from '../src/life/patrol.js';
import { createLife } from '../src/life/index.js';
import { createTraversal } from '../src/player/traversal.js';
import { FIXED_STEP as dt } from '../src/runtime.js';

await RAPIER.init();

function makeCityWithCar() {
  return {
    spawn: new THREE.Vector3(-61, 1.05, -257),
    bounds: { minX: -200, maxX: 200, minZ: -360, maxZ: 250 },
    buildings: [
      {
        id: 'way/336648844',
        footprint: [[500, 500], [505, 500], [505, 505], [500, 505]],
        center: new THREE.Vector3(502.5, 0, 502.5),
        height: 12,
      },
    ],
    roads: [{ width: 7, points: [[-180, -240], [180, -240]] }],
    paths: [],
    waterAreas: [],
    anchorPoints: [],
    colliderBuildings: new Map(),
  };
}

function makeDriveWorld({ pedestrianAt = null } = {}) {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.timestep = dt;
  world.createCollider(RAPIER.ColliderDesc.cuboid(400, 0.2, 400).setTranslation(0, -0.2, 0));

  const city = makeCityWithCar();
  const scene = new THREE.Scene();
  const group = new THREE.Group();
  scene.add(group);
  const input = { keys: new Set(), buttons: new Set(), pressed: new Set(), yaw: 0, pitch: 0 };
  const player = createTraversal({ world, RAPIER, city, input, character: 'hero' });
  const messages = [];
  const parkedCars = createParkedCars({
    group,
    scene,
    city,
    world,
    RAPIER,
    input,
    onMessage: (msg) => messages.push(msg),
  });

  const car0 = parkedCars.snapshot().find(c => Math.hypot(c.position[0] + 61, c.position[2] + 257) < 2)
    || parkedCars.snapshot()[0];
  assert.ok(car0, 'expected street parked car in test city');

  const fwdX = Math.sin(car0.yaw);
  const fwdZ = Math.cos(car0.yaw);
  const target = pedestrianAt || [car0.position[0] + fwdX * 10, car0.position[2] + fwdZ * 10];
  const pedRoute = {
    a: [target[0] - fwdX * 6, target[1] - fwdZ * 6],
    b: [target[0] + fwdX * 6, target[1] + fwdZ * 6],
    length: 12,
  };
  const people = createPeople({
    group,
    pedestrians: [{ route: pedRoute, progress: 0.5, direction: 1, speed: 1.0, phase: 0 }],
    obstacles: [],
    world,
    RAPIER,
  });

  world.step();
  player.afterStep(dt);

  function step(count = 1) {
    for (let i = 0; i < count; i++) {
      parkedCars.beforeStep(dt, player);
      people.beforeStep(dt, player);
      player.update(dt);
      world.step();
      player.afterStep(dt);
      people.afterStep(dt, player);
      parkedCars.afterStep(dt, player);
      const sweeps = parkedCars.sweeps();
      const hits = people.checkVehicleImpacts(sweeps);
      if (hits.length) parkedCars.applyImpacts(hits);
      people.update(dt, player.state);
      parkedCars.update(dt, player.state, (i + 1) * dt);
    }
  }

  return {
    world,
    scene,
    city,
    input,
    player,
    parkedCars,
    people,
    car0,
    fwdX,
    fwdZ,
    messages,
    step,
    dispose() {
      parkedCars.dispose();
      people.dispose();
      player.dispose();
      world.free();
    },
  };
}

test('driving a car hits a pedestrian with hood-pop launch, suspension jolt, speed scrub and recovery', () => {
  const f = makeDriveWorld();
  try {
    // Enter car0
    f.player.reset(new THREE.Vector3(f.car0.position[0] + 1.5, 1.05, f.car0.position[2]));
    f.step();
    assert.ok(f.parkedCars.interact(f.player.state), 'player enters parked car');
    assert.equal(f.player.state.mode, 'drive');
    assert.equal(f.parkedCars.snapshot()[f.car0.id].mode, 'driven');

    // Clear initial enter-car toast and accelerate into the pedestrian
    f.messages.length = 0;
    f.input.keys.add('KeyW');

    let hitStep = -1;
    let preSpeed = 0;
    let postSpeed = 0;
    for (let i = 0; i < 180; i++) {
      const beforeCarSpeed = f.player.state.speed;
      f.step();
      if (f.people.metrics().npcCarHits === 1 && hitStep === -1) {
        hitStep = i;
        preSpeed = beforeCarSpeed;
        postSpeed = f.player.state.speed;
        break;
      }
    }

    assert.ok(hitStep >= 0, 'car hit pedestrian within 3 seconds');
    assert.equal(f.people.metrics().npcCarHits, 1);
    assert.equal(f.people.metrics().npcHits, 1);
    assert.equal(f.parkedCars.metrics().carPeopleHits, 1);

    const ped = f.people.snapshot()[0];
    assert.equal(ped.mode, 'fall');
    assert.ok(ped.velocity[1] > 2.5, `expected hood-pop upward velocity, got ${ped.velocity[1]}`);
    const forwardDot = ped.velocity[0] * f.fwdX + ped.velocity[2] * f.fwdZ;
    assert.ok(forwardDot > 5, `expected forward launch velocity, got ${forwardDot}`);

    const carAfter = f.parkedCars.snapshot()[f.car0.id];
    assert.ok(carAfter.joltY < 0 || Math.abs(carAfter.joltY) > 0.001, 'car suspension reacts to impact');
    assert.ok(postSpeed < preSpeed + 0.3, 'car sheds slight momentum on impact');
    assert.ok(f.messages.length >= 1, 'driver receives impact toast');

    // Verify immediate next frames do not double-count hits
    f.step(6);
    assert.equal(f.people.metrics().npcCarHits, 1, 'rehit cooldown prevents double-counting');
    assert.equal(f.parkedCars.metrics().carPeopleHits, 1);

    // Stop car away from pedestrian and verify recovery to walk
    f.input.keys.delete('KeyW');
    f.input.keys.add('Space');
    f.step(40);
    f.input.keys.delete('Space');

    let sawGetup = false;
    let sawWalk = false;
    for (let i = 0; i < 1500; i++) {
      f.step();
      const mode = f.people.snapshot()[0].mode;
      if (mode === 'getup') sawGetup = true;
      if (sawGetup && mode === 'walk') { sawWalk = true; break; }
    }
    assert.ok(sawGetup, 'knocked-down pedestrian entered getup');
    assert.ok(sawWalk, 'pedestrian recovered and resumed walking');
  } finally {
    f.dispose();
  }
});

test('high-speed swept vehicle hit does not tunnel and corner hits deflect laterally', () => {
  const shape = new RAPIER.Cuboid(0.90, 0.61, 1.98);
  // 1. High-speed tunnel check: car sweeps 12m in 1/60s (720 m/s equivalent sweep) over person at (0, 0.9, 0)
  const fastSweep = {
    carId: 0,
    prePos: { x: 0, y: 0.63, z: -6 },
    preRot: { x: 0, y: 0, z: 0, w: 1 },
    pos: { x: 0, y: 0.63, z: 6 },
    rot: { x: 0, y: 0, z: 0, w: 1 },
    vel: { x: 0, y: 0, z: 12 / dt },
    angVelY: 0,
    dt,
    halfW: 0.90,
    halfH: 0.61,
    halfL: 1.98,
  };
  const person = {
    position: new THREE.Vector3(0, 0.9, 0),
    velocity: new THREE.Vector3(0, 0, 0),
    shape: new RAPIER.Capsule(0.62, 0.28),
    halfHeight: 0.9,
    radius: 0.28,
    mass: 75,
  };
  const hit = detectVehicleHit(fastSweep, person, shape);
  assert.ok(hit, 'swept cuboid must detect person even when crossing 12m in a single step');
  assert.ok(hit.speed > 40);
  const launch = computeVehicleLaunch(fastSweep, hit, person);
  assert.ok(launch.velocity.z > 15 && launch.velocity.y > 4);
  assert.ok(Math.hypot(launch.angvel.x, launch.angvel.z) > 2);

  // 2. Corner fender hit: person at right-front fender (x=0.85, z=-1.15)
  const cornerSweep = {
    carId: 0,
    prePos: { x: 0, y: 0.63, z: -3.5 },
    preRot: { x: 0, y: 0, z: 0, w: 1 },
    pos: { x: 0, y: 0.63, z: -3.5 + 18 * dt },
    rot: { x: 0, y: 0, z: 0, w: 1 },
    vel: { x: 0, y: 0, z: 18 },
    angVelY: 0,
    dt,
    halfW: 0.90,
    halfH: 0.61,
    halfL: 1.98,
  };
  const cornerPerson = {
    position: new THREE.Vector3(0.85, 0.9, -1.15),
    velocity: new THREE.Vector3(0, 0, 0),
    shape: new RAPIER.Capsule(0.62, 0.28),
    halfHeight: 0.9,
    radius: 0.28,
    mass: 75,
  };
  const cornerHit = detectVehicleHit(cornerSweep, cornerPerson, shape);
  assert.ok(cornerHit, 'corner fender swipe must hit');
  const cornerLaunch = computeVehicleLaunch(cornerSweep, cornerHit, cornerPerson);
  assert.ok(cornerLaunch.velocity.x > 2, `right-front fender should deflect pedestrian right (+X), got ${cornerLaunch.velocity.x}`);

  // 3. Overhead sweep does not hit
  const airSweep = {
    ...fastSweep,
    prePos: { x: 0, y: 6, z: -6 },
    pos: { x: 0, y: 6, z: 6 },
  };
  assert.equal(detectVehicleHit(airSweep, person, shape), null);

  // 4. Stationary car produces no sweeps / hits
  const slowSweep = {
    ...fastSweep,
    prePos: { x: 0, y: 0.63, z: 0 },
    pos: { x: 0, y: 0.63, z: 0.005 },
    vel: { x: 0, y: 0, z: 0.3 },
  };
  assert.equal(detectVehicleHit(slowSweep, person, shape), null);
});

test('running over an already-fallen pedestrian bumps them without farming npcHits', () => {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.timestep = dt;
  world.createCollider(RAPIER.ColliderDesc.cuboid(200, 0.2, 200).setTranslation(0, -0.2, 0));
  const group = new THREE.Group();
  const people = createPeople({
    group,
    pedestrians: [{ route: { a: [0, -10], b: [0, 10], length: 20 }, progress: 0.5, direction: 1, speed: 1, phase: 0 }],
    obstacles: [],
    world,
    RAPIER,
  });
  try {
    const firstSweep = {
      carId: 0,
      prePos: { x: 0, y: 0.63, z: -3.5 },
      preRot: { x: 0, y: 0, z: 0, w: 1 },
      pos: { x: 0, y: 0.63, z: -1.5 },
      rot: { x: 0, y: 0, z: 0, w: 1 },
      vel: { x: 0, y: 0, z: 18 },
      angVelY: 0,
      dt,
      halfW: 0.90,
      halfH: 0.61,
      halfL: 1.98,
    };
    const hits1 = people.checkVehicleImpacts([firstSweep]);
    assert.equal(hits1.length, 1);
    assert.equal(hits1[0].rehit, undefined);
    assert.equal(people.metrics().npcCarHits, 1);

    // Wait >0.3s cooldown via physics beforeStep/afterStep, then sweep across fallen position
    const mockPlayer = { body: {}, collider: null, state: { mode: 'drive' } };
    for (let i = 0; i < 60; i++) {
      people.beforeStep(dt, mockPlayer);
      world.step();
      people.afterStep(dt, mockPlayer);
      people.update(dt, mockPlayer.state);
    }
    const fallenPos = people.snapshot()[0].position;
    const rehitSweep = {
      carId: 0,
      prePos: { x: fallenPos[0], y: 0.63, z: fallenPos[2] - 2.6 },
      preRot: { x: 0, y: 0, z: 0, w: 1 },
      pos: { x: fallenPos[0], y: 0.63, z: fallenPos[2] },
      rot: { x: 0, y: 0, z: 0, w: 1 },
      vel: { x: 0, y: 0, z: 2.6 / dt },
      angVelY: 0,
      dt,
      halfW: 0.90,
      halfH: 0.61,
      halfL: 1.98,
    };
    const hits2 = people.checkVehicleImpacts([rehitSweep]);
    assert.equal(hits2.length, 1);
    assert.equal(hits2[0].rehit, true);
    assert.equal(people.metrics().npcCarHits, 1, 'rehit must not increment npcCarHits');
    assert.ok(people.snapshot()[0].velocity[1] >= 2.5, 'rehit bumps fallen body upward');
  } finally {
    people.dispose();
    world.free();
  }
});

test('pedestrians panic and run faster when a car approaches or honks', () => {
  const group = new THREE.Group();
  const route = { a: [0, 0], b: [0, 30], length: 30 };
  const people = createPeople({
    group,
    pedestrians: [{ route, progress: 0.5, direction: 1, speed: 1.0, phase: 0 }],
    obstacles: [],
  });
  try {
    const startZ = people.snapshot()[0].position[2];
    // Car approaching at 10 m/s from behind, 6m away
    people.update(dt, {
      mode: 'drive',
      position: new THREE.Vector3(0, 1.05, startZ - 6),
      velocity: new THREE.Vector3(0, 0, 10),
      speed: 10,
      halfHeight: 1.05,
      carHorn: false,
    });
    const afterApproachZ = people.snapshot()[0].position[2];
    const dist = Math.abs(afterApproachZ - startZ);
    // Normal walk at speed 1.0 over dt would be 1.0 * dt; panic should be ~2.05 * dt
    assert.ok(dist > 1.8 * dt, `expected panic sprint speed (>1.8*dt), moved ${dist / dt} m/s`);

    // Honking near a pedestrian triggers panic even at low speed
    people.update(dt, {
      mode: 'drive',
      position: new THREE.Vector3(2, 1.05, afterApproachZ),
      velocity: new THREE.Vector3(0, 0, 0.2),
      speed: 0.2,
      halfHeight: 1.05,
      carHorn: true,
    });
    const afterHornZ = people.snapshot()[0].position[2];
    assert.ok(Math.abs(afterHornZ - afterApproachZ) > 1.8 * dt, 'carHorn triggers fast fleeing');
  } finally {
    people.dispose();
  }
});

test('driving into TCK patrol officers knocks them down, breaks chase/drag, and lets them recover', () => {
  const scene = new THREE.Scene();
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.timestep = dt;
  world.createCollider(RAPIER.ColliderDesc.cuboid(200, 0.2, 200).setTranslation(0, -0.2, 0));

  const city = {
    spawn: new THREE.Vector3(0, 1.05, 0),
    colliderBuildings: new Map(),
    buildings: [],
    waterAreas: [],
    anchorPoints: [],
    roads: [{ width: 7, points: [[-80, 0], [80, 0]] }],
  };
  const input = { keys: new Set(), pressed: new Set(), buttons: new Set(), yaw: 0, pitch: 0 };
  const player = createTraversal({ world, RAPIER, city, input });
  const patrol = createPatrol({ scene, city, world, RAPIER, confiscate: () => 1, onMessage() {} });
  world.step();
  player.afterStep(dt);

  try {
    // Advance until patrol enters drag phase
    for (let i = 0; i < 12 / dt && patrol.state.phase !== 'drag'; i++) {
      if (!patrol.step(dt, player, true, false)) player.update(dt);
      world.step();
      player.afterStep(dt);
    }
    assert.equal(patrol.state.phase, 'drag');
    assert.equal(player.state.mode, 'dragged');

    // Sweep a vehicle directly through officer 0
    const officer0 = patrol.snapshot()[0];
    const sweep = {
      carId: 0,
      prePos: { x: officer0.position[0] - 3, y: 0.63, z: officer0.position[2] },
      preRot: { x: 0, y: Math.sin(Math.PI / 4), z: 0, w: Math.cos(Math.PI / 4) },
      pos: { x: officer0.position[0] + 2, y: 0.63, z: officer0.position[2] },
      rot: { x: 0, y: Math.sin(Math.PI / 4), z: 0, w: Math.cos(Math.PI / 4) },
      vel: { x: 18, y: 0, z: 0 },
      angVelY: 0,
      dt,
      halfW: 0.90,
      halfH: 0.61,
      halfL: 1.98,
    };
    const hits = patrol.checkVehicleImpacts([sweep]);
    assert.ok(hits.length >= 1, 'car sweep hits at least one patrol officer');
    assert.equal(hits[0].isPatrol, true);
    assert.ok(patrol.metrics().patrolHits >= 1);
    assert.equal(patrol.state.phase, 'rest', 'knocking officer down breaks chase/drag immediately');
    assert.notEqual(player.state.mode, 'dragged', 'player is freed when escorting officer is hit');
    assert.equal(patrol.snapshot()[0].mode, 'fall');

    // Advance physics until officer settles, gets up, and returns to walk
    let sawWalk = false;
    for (let i = 0; i < 720; i++) {
      patrol.step(dt, player, true, false);
      world.step();
      player.afterStep(dt);
      if (patrol.snapshot()[0].mode === 'walk') { sawWalk = true; break; }
    }
    assert.ok(sawWalk, 'knocked-down patrol officer gets back up and resumes patrol');
  } finally {
    patrol.dispose();
    player.dispose();
    world.free();
  }
});

test('createLife exposes vehicleSweeps and processes vehicle-pedestrian impacts in afterStep', () => {
  const scene = new THREE.Scene();
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.timestep = dt;
  world.createCollider(RAPIER.ColliderDesc.cuboid(400, 0.2, 400).setTranslation(0, -0.2, 0));

  const city = makeCityWithCar();
  const input = { keys: new Set(), buttons: new Set(), pressed: new Set(), yaw: 0, pitch: 0 };
  const player = createTraversal({ world, RAPIER, city, input });
  const life = createLife({ scene, city, world, RAPIER, input });

  try {
    assert.equal(typeof life.vehicleSweeps, 'function');
    assert.equal(typeof life.applyVehicleImpacts, 'function');

    const car0 = life.parkedCars()[0];
    assert.ok(car0);
    player.reset(new THREE.Vector3(car0.position[0] + 1.5, 1.05, car0.position[2]));
    world.step();
    player.afterStep(dt);
    assert.ok(life.interact(player.state), 'enter car via createLife.interact');
    input.keys.add('KeyW');

    for (let i = 0; i < 20; i++) {
      life.beforeStep(dt, player);
      player.update(dt);
      world.step();
      player.afterStep(dt);
      life.afterStep(dt, player);
      life.update(dt, player.state, i * dt);
    }

    assert.ok(life.vehicleSweeps().length >= 1, 'moving driven car produces active vehicle sweeps');
    assert.equal(life.metrics().driving, true);
  } finally {
    life.dispose();
    player.dispose();
    world.free();
  }
});

test('car tops out at 150 km/h with progressively harder hyperbolic acceleration above 80 km/h', () => {
  assert.equal(CAR_MAX_SPEED_KMH, 150);
  // Curve monotonicity and continuity at 80 km/h
  const a0 = carAcceleration(0);
  const a40 = carAcceleration(40 / 3.6);
  const a80 = carAcceleration(CAR_SOFT_CAP_SPEED);
  const a100 = carAcceleration(100 / 3.6);
  const a120 = carAcceleration(120 / 3.6);
  const a145 = carAcceleration(145 / 3.6);
  assert.ok(a0 > a40 && a40 > a80 && a80 > a100 && a100 > a120 && a120 > a145 && a145 > 0,
    'acceleration decreases monotonically with speed');
  assert.ok(Math.abs(carAcceleration(CAR_SOFT_CAP_SPEED - 0.001) - carAcceleration(CAR_SOFT_CAP_SPEED + 0.001)) < 0.01,
    'acceleration curve is continuous at 80 km/h');
  assert.ok(a100 < a80 * 0.55, 'acceleration drops sharply past 80 km/h');

  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.timestep = dt;
  world.createCollider(RAPIER.ColliderDesc.cuboid(2000, 0.2, 2000).setTranslation(0, -0.2, 0));
  const city = makeCityWithCar();
  const scene = new THREE.Scene();
  const group = new THREE.Group();
  scene.add(group);
  const input = { keys: new Set(), buttons: new Set(), pressed: new Set(), yaw: 0, pitch: 0 };
  const player = createTraversal({ world, RAPIER, city, input, character: 'hero' });
  const parkedCars = createParkedCars({ group, scene, city, world, RAPIER, input });

  try {
    const car0 = parkedCars.snapshot().find(c => Math.hypot(c.position[0] + 61, c.position[2] + 257) < 2);
    assert.ok(car0, 'expected clear parked car near spawn');
    player.reset(new THREE.Vector3(car0.position[0] + 1.5, 1.05, car0.position[2]));
    world.step();
    player.afterStep(dt);
    assert.ok(parkedCars.interact(player.state), 'enter parked car');

    input.keys.add('KeyW');
    let timeTo80 = null;
    let timeTo120 = null;
    let timeTo150 = null;
    for (let i = 1; i <= 1800; i++) {
      parkedCars.beforeStep(dt, player);
      player.update(dt);
      world.step();
      player.afterStep(dt);
      parkedCars.afterStep(dt, player);
      const kmh = player.state.speed * 3.6;
      if (timeTo80 === null && kmh >= 80) timeTo80 = i * dt;
      if (timeTo120 === null && kmh >= 120) timeTo120 = i * dt;
      if (timeTo150 === null && Math.round(kmh) >= 150) timeTo150 = i * dt;
    }

    assert.ok(timeTo80 !== null && timeTo80 < 2.5, `expected 0-80 km/h under 2.5s, got ${timeTo80}`);
    assert.ok(timeTo120 !== null && (timeTo120 - timeTo80) > (timeTo80 * 1.4),
      `expected 80-120 km/h (${(timeTo120 - timeTo80).toFixed(2)}s) to take noticeably longer than 0-80 (${timeTo80.toFixed(2)}s)`);
    assert.ok(timeTo150 !== null && (timeTo150 - timeTo120) > (timeTo120 - timeTo80),
      `expected 120-150 km/h (${(timeTo150 - timeTo120).toFixed(2)}s) to be even harder than 80-120 (${(timeTo120 - timeTo80).toFixed(2)}s)`);
    assert.equal(Math.round(player.state.speed * 3.6), 150, 'top speed settles cleanly at 150 km/h');
    assert.ok(player.state.speed <= CAR_MAX_SPEED + 0.02, 'speed does not exceed 150 km/h cap');
  } finally {
    parkedCars.dispose();
    player.dispose();
    world.free();
  }
});
