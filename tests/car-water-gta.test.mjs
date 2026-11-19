import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createParkedCars } from '../src/life/parked-cars.js';
import { createLife } from '../src/life/index.js';
import { createTraversal } from '../src/player/traversal.js';
import { createHero } from '../src/characters/hero.js';
import { FIXED_STEP as dt } from '../src/runtime.js';

await RAPIER.init();

function makeLakeCity() {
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
    // Lake placed 14m ahead of the -61, -257 parked car along +Z (and also covering around z=-240..z=-215)
    waterAreas: [
      {
        points: [[-90, -248], [-30, -248], [-30, -210], [-90, -210]],
      },
    ],
    anchorPoints: [],
    colliderBuildings: new Map(),
  };
}

function makeTrafficCity() {
  return {
    spawn: new THREE.Vector3(0, 1.05, 0),
    bounds: { minX: -200, maxX: 200, minZ: -200, maxZ: 200 },
    buildings: [],
    roads: [
      { width: 8, points: [[-90, 0], [0, 0], [90, 0]] },
      { width: 8, points: [[0, -90], [0, 0], [0, 90]] },
    ],
    paths: [],
    waterAreas: [],
    anchorPoints: [],
    colliderBuildings: new Map(),
  };
}

function setupTrafficWorld() {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.timestep = dt;
  world.createCollider(RAPIER.ColliderDesc.cuboid(400, 0.2, 400).setTranslation(0, -0.2, 0));

  const city = makeTrafficCity();
  const scene = new THREE.Scene();
  const input = { keys: new Set(), buttons: new Set(), pressed: new Set(), yaw: 0, pitch: 0 };
  const player = createTraversal({ world, RAPIER, city, input, character: 'hero' });
  const messages = [];
  const life = createLife({ scene, city, world, RAPIER, input, onMessage: m => messages.push(m) });

  world.step();
  player.afterStep(dt);

  function step(count = 1, t0 = 0) {
    for (let i = 0; i < count; i++) {
      life.beforeStep(dt, player);
      player.update(dt);
      world.step();
      player.afterStep(dt);
      life.afterStep(dt, player);
      life.update(dt, player.state, t0 + (i + 1) * dt);
    }
  }

  return {
    world,
    scene,
    city,
    input,
    player,
    life,
    messages,
    step,
    dispose() {
      life.dispose();
      player.dispose();
      world.free();
    },
  };
}

test('driving a car into a lake makes the car sink and auto-ejects the player into swim mode', () => {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.timestep = dt;
  world.createCollider(RAPIER.ColliderDesc.cuboid(400, 0.2, 400).setTranslation(0, -0.2, 0));

  const city = makeLakeCity();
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
    onMessage: m => messages.push(m),
  });

  world.step();
  player.afterStep(dt);

  const step = (n = 1) => {
    for (let i = 0; i < n; i++) {
      parkedCars.beforeStep(dt, player);
      player.update(dt);
      world.step();
      player.afterStep(dt);
      parkedCars.afterStep(dt, player);
      parkedCars.update(dt, player.state, (i + 1) * dt);
    }
  };

  try {
    const car0 = parkedCars.snapshot().find(c => Math.hypot(c.position[0] + 61, c.position[2] + 257) < 2);
    assert.ok(car0, 'expected car near lake');

    player.body.setTranslation({ x: car0.position[0] - 1.5, y: 1.05, z: car0.position[2] }, true);
    player.state.position.set(car0.position[0] - 1.5, 1.05, car0.position[2]);
    assert.equal(parkedCars.interact(player.state), true);
    assert.equal(player.state.mode, 'drive');

    // Aim car into lake (-Z or +Z depending on yaw; place lake ahead of car yaw)
    const active = parkedCars.activeCar();
    const fwdX = Math.sin(active.yaw), fwdZ = Math.cos(active.yaw);
    // Point car toward +Z where the lake is (-90..-30, -248..-210)
    if (fwdZ < 0.5) {
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0);
      active.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
      active.yaw = 0;
    }

    input.keys.add('KeyW');
    let sawSinking = false;
    let sawSwim = false;
    for (let i = 0; i < 240; i++) {
      step(1);
      const snap = parkedCars.snapshot().find(c => c.id === car0.id);
      if (snap.mode === 'sinking' || snap.mode === 'sunken') sawSinking = true;
      if (player.state.mode === 'swim') {
        sawSwim = true;
        break;
      }
    }
    input.keys.delete('KeyW');

    assert.ok(sawSinking, 'car should start sinking upon entering water');
    assert.ok(sawSwim, 'player should be automatically ejected into swim mode');
    assert.equal(parkedCars.metrics().driving, false);

    // Let the unmanned car finish sinking to the lake bed
    step(160);
    const finalCar = parkedCars.snapshot().find(c => c.id === car0.id);
    assert.equal(finalCar.mode, 'sunken');
    assert.ok(finalCar.position[1] < -0.5, `sunken car should rest beneath lake surface (y=${finalCar.position[1]})`);
    assert.ok(messages.some(m => m.includes('дно')), 'splash message should appear');

    // Player cannot re-enter a sunken car
    player.body.setTranslation({ x: finalCar.position[0], y: 1.1, z: finalCar.position[2] }, true);
    player.state.position.set(finalCar.position[0], 1.1, finalCar.position[2]);
    assert.equal(parkedCars.getInteraction(player.state), '');
    assert.equal(parkedCars.interact(player.state), false);
  } finally {
    parkedCars.dispose();
    player.dispose();
    world.free();
  }
});

test('moving traffic cars have solid colliders (not ghosts) and block walking through or support standing on roof', () => {
  const f = setupTrafficWorld();
  try {
    const tCars = f.life.trafficCars();
    assert.ok(tCars.length > 0, 'expected traffic cars');
    const c0 = tCars[0];

    // Place player beside the traffic car's door (local right) and walk directly through it
    const rightX = Math.cos(c0.yaw), rightZ = -Math.sin(c0.yaw);
    const startX = c0.position[0] + rightX * 2.1;
    const startZ = c0.position[2] + rightZ * 2.1;
    f.player.body.setTranslation({ x: startX, y: 1.05, z: startZ }, true);
    f.player.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    f.player.state.position.set(startX, 1.05, startZ);

    // Face inward toward the car center
    f.input.yaw = Math.atan2(-rightX, -rightZ);
    f.input.keys.add('KeyW');
    f.step(40);
    f.input.keys.delete('KeyW');

    const latest = f.life.trafficCars().find(c => c.id === c0.id);
    const distAfterPush = Math.hypot(
      f.player.state.position.x - latest.position[0],
      f.player.state.position.z - latest.position[2],
    );
    assert.ok(distAfterPush >= 1.05, `player must not pass through solid traffic car (dist=${distAfterPush})`);

    // Drop player onto the traffic car's roof and verify solid vertical support
    f.player.body.setTranslation({ x: latest.position[0], y: 2.35, z: latest.position[2] }, true);
    f.player.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    f.step(20);
    assert.ok(f.player.state.position.y >= 1.9, `player should stand on traffic car roof (y=${f.player.state.position.y})`);
    assert.equal(f.player.state.grounded, true);
  } finally {
    f.dispose();
  }
});

test('moving traffic cars stop before an on-foot player standing in their lane', () => {
  const f = setupTrafficWorld();
  try {
    // Advance briefly so cars have non-zero cruise speed
    f.player.body.setTranslation({ x: 200, y: 1.05, z: 200 }, true);
    f.step(15);
    const moving = f.life.trafficCars().find(c => c.speed > 2);
    assert.ok(moving, 'expected a moving traffic car');

    const fwdX = Math.sin(moving.yaw), fwdZ = Math.cos(moving.yaw);
    const stopTargetX = moving.position[0] + fwdX * 7.5;
    const stopTargetZ = moving.position[2] + fwdZ * 7.5;
    f.player.body.setTranslation({ x: stopTargetX, y: 1.05, z: stopTargetZ }, true);
    f.player.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    f.player.state.position.set(stopTargetX, 1.05, stopTargetZ);

    f.step(150);

    const stoppedCar = f.life.trafficCars().find(c => c.id === moving.id);
    const gap = Math.hypot(stoppedCar.position[0] - stopTargetX, stoppedCar.position[2] - stopTargetZ);
    assert.ok(stoppedCar.speed < 0.25, `car should stop before player (speed=${stoppedCar.speed})`);
    assert.ok(gap >= 3.6 && gap <= 6.2, `car should hold safe stopping distance (gap=${gap})`);
  } finally {
    f.dispose();
  }
});

test('GTA carjacking ejects the driver onto the street, seats player in the car, and lets driver flee', () => {
  const f = setupTrafficWorld();
  try {
    f.player.body.setTranslation({ x: 200, y: 1.05, z: 200 }, true);
    f.step(10);
    const initialTrafficCount = f.life.trafficCars().length;
    const target = f.life.trafficCars()[0];
    assert.ok(target, 'expected traffic car to hijack');

    const sideX = -Math.cos(target.yaw), sideZ = Math.sin(target.yaw);
    const px = target.position[0] + sideX * 2.1;
    const pz = target.position[2] + sideZ * 2.1;
    f.player.body.setTranslation({ x: px, y: 1.05, z: pz }, true);
    f.player.state.position.set(px, 1.05, pz);

    const hint = f.life.getInteraction(f.player.state);
    assert.match(hint, /Викинути водія/);

    assert.equal(f.life.interact(f.player.state), true);
    assert.equal(f.player.state.mode, 'drive');
    assert.equal(f.life.metrics().driving, true);
    assert.equal(f.life.metrics().carjacks, 1);
    assert.equal(f.life.trafficCars().length, initialTrafficCount - 1);

    const ejected = f.life.drivers();
    assert.equal(ejected.length, 1);
    assert.equal(ejected[0].mode, 'yank', 'driver starts in cab yank-out animation');
    const ejectOrigin = [...ejected[0].position];

    // Step forward while hero yanks driver out into ragdoll, climbs in, and drives away while driver flees
    f.input.keys.add('KeyW');
    let sawFallRagdoll = false;
    let sawDoorOpen = false;
    for (let i = 0; i < 200; i++) {
      f.step(1);
      const drv = f.life.drivers()[0];
      if (drv?.mode === 'fall' && drv.ragdoll) sawFallRagdoll = true;
      const hijacked = f.life.parkedCars().find(c => c.mode === 'driven');
      if (hijacked && (hijacked.leftDoorAngle > 0.4 || hijacked.rightDoorAngle > 0.4)) sawDoorOpen = true;
    }
    f.input.keys.delete('KeyW');

    assert.ok(sawDoorOpen, 'car door visibly swings open during carjacking');
    assert.ok(sawFallRagdoll, 'yanked driver launches into 10-bone physics ragdoll onto the street');
    const hijackedFinal = f.life.parkedCars().find(c => c.mode === 'driven');
    assert.equal(hijackedFinal.leftDoorAngle, 0, 'left door slams shut once hero is seated');
    assert.equal(hijackedFinal.rightDoorAngle, 0, 'right door slams shut once hero is seated');
    assert.ok(f.player.state.speed > 5, `hijacked car should accelerate smoothly (speed=${f.player.state.speed})`);
    const afterDrivers = f.life.drivers();
    if (afterDrivers.length > 0) {
      const moved = Math.hypot(
        afterDrivers[0].position[0] - ejectOrigin[0],
        afterDrivers[0].position[2] - ejectOrigin[2],
      );
      assert.ok(moved > 1.5, 'ejected driver should tumble/flee away from the car');
    }
  } finally {
    f.dispose();
  }
});

test('driver-side carjacking animates open -> yank -> climb -> seated, preserves traffic driver appearance, and solo parked entry skips yank', async () => {
  const f = setupTrafficWorld();
  const lera = await createHero({ scene: f.scene, character: 'lera' });
  const heroine = await createHero({ scene: f.scene, character: 'hero' });
  const boxer = await createHero({ scene: f.scene, character: 'boxer' });
  try {
    f.player.body.setTranslation({ x: 200, y: 1.05, z: 200 }, true);
    f.step(8);
    const target = f.life.trafficCars()[0];
    assert.ok(target && target.driver?.shirt, 'traffic car carries a visible seated driver appearance');

    // Approach from the left (driver's) door (+X in car local space)
    const leftX = Math.cos(target.yaw), leftZ = -Math.sin(target.yaw);
    const px = target.position[0] + leftX * 1.9;
    const pz = target.position[2] + leftZ * 1.9;
    f.player.body.setTranslation({ x: px, y: 1.05, z: pz }, true);
    f.player.state.position.set(px, 1.05, pz);

    assert.equal(f.life.interact(f.player.state), true);
    const phasesSeen = new Set([f.player.state.carPose?.phase]);
    let maxLeftDoor = 0;
    for (let i = 0; i < 70; i++) {
      f.step(1);
      lera.update(dt, f.player.state);
      heroine.update(dt, f.player.state);
      boxer.update(dt, f.player.state);
      if (f.player.state.carPose?.phase) phasesSeen.add(f.player.state.carPose.phase);
      const active = f.life.parkedCars().find(c => c.mode === 'driven');
      if (active) maxLeftDoor = Math.max(maxLeftDoor, active.leftDoorAngle);
    }

    assert.ok(phasesSeen.has('open'), 'carjacking plays door-open phase');
    assert.ok(phasesSeen.has('yank'), 'carjacking plays driver yank-out phase');
    assert.ok(phasesSeen.has('climb'), 'carjacking plays climb-into-seat phase');
    assert.equal(f.player.state.carPose?.phase, 'seated', 'carjacking settles into seated driving pose');
    assert.ok(maxLeftDoor > 1.0, `driver door opens wide during yank (max=${maxLeftDoor})`);
    assert.ok(lera.root.scale.x > 0.5 && boxer.root.scale.x > 0.5, 'characters remain visible inside glass cabin instead of shrinking to 0.0001');

    // Steer left/right and verify hero arms respond to steering wheel
    f.input.keys.add('KeyA');
    f.step(12);
    lera.update(dt, f.player.state);
    const armLeftSteer = lera.root.getObjectByName('Arm.L').rotation.x;
    f.input.keys.delete('KeyA');
    f.input.keys.add('KeyD');
    f.step(20);
    lera.update(dt, f.player.state);
    const armRightSteer = lera.root.getObjectByName('Arm.L').rotation.x;
    f.input.keys.delete('KeyD');
    assert.notEqual(armLeftSteer, armRightSteer, 'driver arms rotate with steering wheel');

    // Exit hijacked car: door swings open and shuts cleanly
    assert.equal(f.life.interact(f.player.state), true);
    assert.equal(f.player.state.mode, 'ground');
    assert.equal(f.player.state.carPose, null);
    f.step(6);
    const parkedAfterExit = f.life.parkedCars()[f.life.parkedCars().length - 1];
    assert.ok(parkedAfterExit.leftDoorAngle > 0.2 || parkedAfterExit.rightDoorAngle > 0.2, 'door swings open on exit');
    f.step(30);
    const parkedClosed = f.life.parkedCars()[f.life.parkedCars().length - 1];
    assert.equal(parkedClosed.leftDoorAngle, 0, 'exit door springs shut');

    // Re-enter the now-empty parked car ("якщо персонаж один — тільки як залазить в неї")
    const carjacksBeforeSolo = f.life.metrics().carjacks;
    const driversBeforeSolo = f.life.drivers().length;
    f.player.body.setTranslation({ x: parkedClosed.position[0] + Math.cos(parkedClosed.yaw) * 1.7, y: 1.05, z: parkedClosed.position[2] - Math.sin(parkedClosed.yaw) * 1.7 }, true);
    f.player.state.position.set(parkedClosed.position[0] + Math.cos(parkedClosed.yaw) * 1.7, 1.05, parkedClosed.position[2] - Math.sin(parkedClosed.yaw) * 1.7);
    assert.equal(f.life.interact(f.player.state), true);

    const soloPhases = new Set([f.player.state.carPose?.phase]);
    let soloDoorMax = 0;
    for (let i = 0; i < 45; i++) {
      f.step(1);
      lera.update(dt, f.player.state);
      if (f.player.state.carPose?.phase) soloPhases.add(f.player.state.carPose.phase);
      const active = f.life.parkedCars().find(c => c.mode === 'driven');
      if (active) soloDoorMax = Math.max(soloDoorMax, active.leftDoorAngle, active.rightDoorAngle);
    }
    assert.equal(f.life.metrics().carjacks, carjacksBeforeSolo, 'solo entry into empty car must NOT count a carjack');
    assert.equal(f.life.drivers().length, driversBeforeSolo, 'solo entry into empty car must NOT spawn an ejected driver');
    assert.equal(soloPhases.has('yank'), false, 'solo entry skips yank phase');
    assert.ok(soloPhases.has('open') && soloPhases.has('climb'), 'solo entry plays open + climb-in animation');
    assert.equal(f.player.state.carPose?.phase, 'seated');
    assert.ok(soloDoorMax > 0.9, 'door swings open during solo entry');
    const finalDriven = f.life.parkedCars().find(c => c.mode === 'driven');
    assert.equal(finalDriven.leftDoorAngle, 0, 'door closes after solo climb-in');
  } finally {
    lera.dispose();
    heroine.dispose();
    boxer.dispose();
    f.dispose();
  }
});

test('entering a stationary parked car solo accelerates smoothly within 65 steps and exits into clear space', () => {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.timestep = dt;
  world.createCollider(RAPIER.ColliderDesc.cuboid(400, 0.2, 400).setTranslation(0, -0.2, 0));
  const city = makeLakeCity();
  city.waterAreas = [];
  const scene = new THREE.Scene();
  const input = { keys: new Set(), buttons: new Set(), pressed: new Set(), yaw: 0, pitch: 0 };
  const player = createTraversal({ world, RAPIER, city, input, character: 'hero' });
  const life = createLife({ scene, city, world, RAPIER, input });

  try {
    const driveCar = life.parkedCars().find(c => Math.hypot(c.position[0] + 61, c.position[2] + 257) < 2) || life.parkedCars()[0];
    const startCarPos = [...driveCar.position];
    player.reset(new THREE.Vector3(startCarPos[0] - 1.8, 1.12, startCarPos[2]));
    life.beforeStep(dt, player);
    player.update(dt);
    world.step();
    player.afterStep(dt);
    life.afterStep(dt, player);

    assert.equal(life.interact(player.state), true);
    assert.equal(life.drivers().length, 0, 'solo parked car entry spawns no driver');

    input.keys.add('KeyW');
    input.keys.add('KeyA');
    for (let step = 0; step < 65; step++) {
      life.beforeStep(dt, player);
      player.update(dt);
      world.step();
      player.afterStep(dt);
      life.afterStep(dt, player);
      life.update(dt, player.state, step * dt);
    }
    input.keys.clear();

    assert.equal(player.state.mode, 'drive');
    assert.ok(player.state.speed > 5, `driven car accelerates smoothly (${player.state.speed})`);
    const movedCar = life.parkedCars().find(c => c.id === driveCar.id);
    const drivenDist = Math.hypot(movedCar.position[0] - startCarPos[0], movedCar.position[2] - startCarPos[2]);
    assert.ok(drivenDist > 5, `car drives >5m in 65 steps (${drivenDist})`);

    assert.equal(life.interact(player.state), true);
    assert.equal(life.metrics().driving, false);
    assert.equal(player.state.mode, 'ground');
  } finally {
    life.dispose();
    player.dispose();
    world.free();
  }
});

test('ramming a traffic car with a driven car knocks it into a dynamic skid instead of ghosting', () => {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.timestep = dt;
  world.createCollider(RAPIER.ColliderDesc.cuboid(400, 0.2, 400).setTranslation(0, -0.2, 0));

  const city = {
    spawn: new THREE.Vector3(0, 1.05, 0),
    bounds: { minX: -200, maxX: 200, minZ: -200, maxZ: 200 },
    buildings: [],
    roads: [
      { width: 8, points: [[-100, 0], [-20, 0], [60, 0], [140, 0]] },
    ],
    paths: [],
    waterAreas: [],
    anchorPoints: [],
    colliderBuildings: new Map(),
  };
  const scene = new THREE.Scene();
  const input = { keys: new Set(), buttons: new Set(), pressed: new Set(), yaw: 0, pitch: 0 };
  const player = createTraversal({ world, RAPIER, city, input, character: 'hero' });
  const life = createLife({ scene, city, world, RAPIER, input });

  world.step();
  player.afterStep(dt);

  const step = (count = 1) => {
    for (let i = 0; i < count; i++) {
      life.beforeStep(dt, player);
      player.update(dt);
      world.step();
      player.afterStep(dt);
      life.afterStep(dt, player);
      life.update(dt, player.state, (i + 1) * dt);
    }
  };

  try {
    const cars = life.trafficCars();
    assert.ok(cars.length >= 2, 'expected at least 2 traffic cars');
    let attacker = null, victim = null;
    for (const a of cars) {
      const fx = Math.sin(a.yaw), fz = Math.cos(a.yaw);
      const ahead = cars.find(b => {
        if (b === a) return false;
        const dx = b.position[0] - a.position[0], dz = b.position[2] - a.position[2];
        const fwd = dx * fx + dz * fz;
        const lat = Math.abs(dx * fz - dz * fx);
        // Ensure victim has > 50m straight road ahead before turnaround
        const endDist = fx > 0 ? 140 - b.position[0] : b.position[0] + 100;
        return fwd > 4 && fwd < 75 && lat < 1.2 && endDist > 50;
      });
      if (ahead) { attacker = a; victim = ahead; break; }
    }
    assert.ok(attacker && victim, 'expected two traffic cars in the same lane');

    // Hijack the trailing car
    player.body.setTranslation({ x: attacker.position[0], y: 1.05, z: attacker.position[2] - 1.8 }, true);
    player.state.position.set(attacker.position[0], 1.05, attacker.position[2] - 1.8);
    assert.equal(life.interact(player.state), true);
    const countAfterHijack = life.trafficCars().length;

    // Accelerate straight down the lane into the leading traffic car
    input.keys.add('KeyW');
    let skidded = null;
    for (let i = 0; i < 420; i++) {
      step(1);
      skidded = life.parkedCars().find(c => c.mode === 'skid' && c.alarm > 0);
      if (skidded) break;
    }
    input.keys.delete('KeyW');

    assert.ok(skidded, 'rammed traffic car should be knocked into dynamic skid with alarm');
    assert.equal(life.trafficCars().length, countAfterHijack - 1);
  } finally {
    life.dispose();
    player.dispose();
    world.free();
  }
});
