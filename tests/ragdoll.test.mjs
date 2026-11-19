import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createRagdoll, createRagdollPool } from '../src/physics/ragdoll.js';
import { createPeople } from '../src/life/people.js';
import { createPatrol } from '../src/life/patrol.js';
import { createDrivers } from '../src/life/drivers.js';
import { createTraversal } from '../src/player/traversal.js';
import { createHero } from '../src/characters/hero.js';
import { createLife } from '../src/life/index.js';

await RAPIER.init();
const dt = 1 / 60;

function makeGroundWorld() {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.timestep = dt;
  world.createCollider(RAPIER.ColliderDesc.cuboid(120, 0.2, 120).setTranslation(0, -0.2, 0));
  return world;
}

test('createRagdoll builds 10 non-self-colliding bodies, obeys elbow/knee limits, settles on ground, and destroys cleanly', () => {
  const world = makeGroundWorld();
  try {
    assert.equal(world.bodies.len(), 0);
    const rag = createRagdoll({
      world,
      RAPIER,
      position: new THREE.Vector3(0, 1.5, 0),
      rotation: new THREE.Quaternion(),
      velocity: { x: 8, y: 4, z: 0 },
      angvel: { x: 0, y: 1.5, z: -4 },
      scale: 1,
      width: 1,
      hitLocalPoint: { x: 0.2, y: 0.1, z: 1.2 },
    });

    assert.equal(Object.keys(rag.parts).length, 10);
    assert.equal(rag.handles.length, 10);
    assert.equal(world.bodies.len(), 10);

    const kneeAngles = [];
    const elbowAngles = [];
    const e = new THREE.Euler();

    for (let i = 0; i < 90; i++) {
      rag.step(dt);
      world.step();
      const pose = rag.samplePose();
      e.setFromQuaternion(pose.shinL, 'XYZ');
      kneeAngles.push(e.x);
      e.setFromQuaternion(pose.foreL, 'XYZ');
      elbowAngles.push(e.x);
      if (i === 45) rag.setGrounded();
    }

    // Knees bend backward (+X within ~[-0.2, +2.45]) and elbows forward (-X within ~[-2.45, +0.2])
    assert.ok(Math.max(...kneeAngles) <= 2.45 && Math.min(...kneeAngles) >= -0.25, `knee range=${Math.min(...kneeAngles).toFixed(2)}..${Math.max(...kneeAngles).toFixed(2)}`);
    assert.ok(Math.max(...elbowAngles) <= 0.25 && Math.min(...elbowAngles) >= -2.45, `elbow range=${Math.min(...elbowAngles).toFixed(2)}..${Math.max(...elbowAngles).toFixed(2)}`);

    const settledVel = Math.hypot(rag.torsoVel().x, rag.torsoVel().y, rag.torsoVel().z);
    assert.ok(settledVel < 1.2, `ragdoll settled on ground (vel=${settledVel.toFixed(2)})`);

    const cloned = rag.clonePose();
    assert.ok(cloned.torsoPos instanceof THREE.Vector3);
    assert.ok(cloned.shinR instanceof THREE.Quaternion);

    rag.destroy();
    assert.equal(world.bodies.len(), 0);
  } finally {
    world.free();
  }
});

test('pedestrian ragdoll pool caps at 4 active ragdolls, falls back to capsules, and pose-matches recovery', () => {
  const world = makeGroundWorld();
  const group = new THREE.Group();
  const pedestrians = Array.from({ length: 6 }, (_, i) => ({
    route: { a: [i * 2.2 - 5, -10], b: [i * 2.2 - 5, 10], length: 20 },
    progress: 0.5,
    direction: 1,
    speed: 0,
    phase: 0,
  }));
  const people = createPeople({ group, pedestrians, obstacles: [], world, RAPIER });

  try {
    // Hit all 6 pedestrians simultaneously with vehicle sweeps
    const sweeps = pedestrians.map((_, i) => ({
      carId: i,
      prePos: { x: i * 2.2 - 5, y: 0.63, z: -2.5 },
      preRot: { x: 0, y: 0, z: 0, w: 1 },
      pos: { x: i * 2.2 - 5, y: 0.63, z: 0.5 },
      rot: { x: 0, y: 0, z: 0, w: 1 },
      vel: { x: 0, y: 0, z: 14 },
      angVelY: 0,
      dt,
      halfW: 0.9,
      halfH: 0.6,
      halfL: 1.9,
    }));

    const hits = people.checkVehicleImpacts(sweeps);
    assert.equal(hits.length, 6);
    assert.equal(people.metrics().npcRagdolls, 4, 'bounded pool caps active ragdolls at 4');
    assert.equal(people.metrics().npcFalling, 6, 'remaining 2 fall back seamlessly to single capsules');
    assert.equal(people.metrics().npcBodies, 6);
    assert.equal(world.bodies.len(), 4 * 10 + 2 * 1, '4*10 ragdoll bodies + 2 capsule fallback bodies');

    // Render visual meshes during ragdoll fall
    const dummyBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(100, 1.05, 100));
    const dummyPlayer = { body: dummyBody, collider: null, state: { character: 'hero', position: new THREE.Vector3(100, 1.05, 100), mode: 'ground', halfHeight: 1.05 } };
    people.update(dt, dummyPlayer.state);

    let sawGetup = false;
    for (let i = 0; i < 600; i++) {
      people.beforeStep(dt, dummyPlayer);
      world.step();
      people.afterStep(dt, dummyPlayer);
      people.update(dt, dummyPlayer.state);
      const snaps = people.snapshot();
      if (snaps.some(s => s.mode === 'getup')) sawGetup = true;
      if (snaps.every(s => s.mode === 'walk' || s.mode === 'return')) break;
    }

    assert.ok(sawGetup, 'pedestrians entered pose-matched getup');
    assert.equal(people.metrics().npcRagdolls, 0, 'all ragdolls destroyed after recovery');
    people.dispose();
    world.removeRigidBody(dummyBody);
    assert.equal(world.bodies.len(), 0);
  } finally {
    world.free();
  }
});

test('patrol officers spawn 10-bone ragdolls on vehicle hit and recover back to patrol', () => {
  const world = makeGroundWorld();
  const scene = new THREE.Scene();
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
  const patrol = createPatrol({ scene, city, world, RAPIER, confiscate: () => 0, onMessage() {} });

  try {
    world.step();
    player.afterStep();
    for (let i = 0; i < 120 && patrol.state.phase !== 'watch'; i++) {
      patrol.step(dt, player, true, false);
      world.step();
      player.afterStep();
    }
    assert.equal(patrol.state.phase, 'watch');

    const off = patrol.snapshot()[0];
    const sweep = {
      carId: 0,
      prePos: { x: off.position[0], y: 0.63, z: off.position[2] - 3.5 },
      preRot: { x: 0, y: 0, z: 0, w: 1 },
      pos: { x: off.position[0], y: 0.63, z: off.position[2] + 0.5 },
      rot: { x: 0, y: 0, z: 0, w: 1 },
      vel: { x: 0, y: 0, z: 15 },
      angVelY: 0,
      dt,
      halfW: 0.9,
      halfH: 0.6,
      halfL: 1.9,
    };
    const hits = patrol.checkVehicleImpacts([sweep]);
    assert.ok(hits.length >= 1, 'patrol officer hit by car');
    assert.ok(patrol.metrics().patrolRagdolls >= 1, 'patrol officer spawned 10-bone ragdoll');

    let sawGetup = false;
    for (let i = 0; i < 420; i++) {
      patrol.step(dt, player, true, false);
      world.step();
      player.afterStep();
      const s = patrol.snapshot();
      if (s.some(o => o.mode === 'getup')) sawGetup = true;
      if (s.every(o => o.mode === 'walk')) break;
    }

    assert.ok(sawGetup, 'officer recovered via getup');
    assert.equal(patrol.metrics().patrolRagdolls, 0, 'officer ragdoll destroyed upon recovery');
    assert.ok(patrol.snapshot().every(o => o.mode === 'walk'));
  } finally {
    patrol.dispose();
    player.dispose();
    world.free();
  }
});

test('ejected GTA drivers spawn articulated ragdolls, drive limbs, recover to flee, and re-ragdoll on impact', () => {
  const world = makeGroundWorld();
  const scene = new THREE.Scene();
  const drivers = createDrivers({ scene, obstacles: [], world, RAPIER });

  try {
    const d = drivers.spawnDriver({ x: 0, z: 0, yaw: 0 });
    assert.equal(d.mode, 'fall');
    assert.equal(drivers.snapshot()[0].ragdoll, true);
    assert.equal(drivers.metrics().ejectedRagdolls, 1);

    drivers.update(0.1);
    assert.ok(d.rig.head && d.rig.shinL && d.rig.foreR, 'ejected driver rig has articulated limbs and head pivots');

    let sawGetup = false;
    for (let i = 0; i < 360; i++) {
      drivers.step(dt);
      world.step();
      drivers.update(i * dt);
      const s = drivers.snapshot()[0];
      if (s.mode === 'getup') sawGetup = true;
      if (s.mode === 'flee') break;
    }

    assert.ok(sawGetup, 'ejected driver ran pose-matched getup');
    assert.equal(drivers.snapshot()[0].mode, 'flee');
    assert.equal(drivers.metrics().ejectedRagdolls, 0, 'ragdoll cleaned up when fleeing');

    // Hit fleeing driver with a vehicle sweep
    const fleeSnap = drivers.snapshot()[0];
    const hits = drivers.checkVehicleImpacts([{
      carId: 1,
      prePos: { x: fleeSnap.position[0], y: 0.63, z: fleeSnap.position[2] - 3 },
      preRot: { x: 0, y: 0, z: 0, w: 1 },
      pos: { x: fleeSnap.position[0], y: 0.63, z: fleeSnap.position[2] + 0.5 },
      rot: { x: 0, y: 0, z: 0, w: 1 },
      vel: { x: 0, y: 0, z: 12 },
      angVelY: 0,
      dt,
      halfW: 0.9,
      halfH: 0.6,
      halfL: 1.9,
    }]);
    assert.equal(hits.length, 1);
    assert.equal(drivers.metrics().ejectedRagdolls, 1, 'fleeing driver re-enters ragdoll when hit by car');
  } finally {
    drivers.dispose();
    assert.equal(world.bodies.len(), 0);
    world.free();
  }
});

test('player enters 10-bone ragdoll on strong knockback or vehicle impact, drives hero bones, and cleans up cleanly', async () => {
  const world = makeGroundWorld();
  const scene = new THREE.Scene();
  const city = {
    spawn: new THREE.Vector3(0, 1.05, 0),
    colliderBuildings: new Map(),
    buildings: [],
    waterAreas: [],
    anchorPoints: [],
    roads: [{ width: 7, points: [[-60, 10], [60, 10]] }],
    paths: [],
  };
  const input = { keys: new Set(), pressed: new Set(), buttons: new Set(), yaw: 0, pitch: 0 };
  const player = createTraversal({ world, RAPIER, city, input, character: 'hero' });
  const hero = await createHero({ scene, character: 'hero' });

  try {
    // 1. Direct strong impulse -> spawns 10-bone player ragdoll + drives hero limbs
    player.state.knockbackImpulse = new THREE.Vector3(10, 6, -4);
    player.state.knockbackOrigin = new THREE.Vector3(-4, 1, 2);

    player.update(dt);
    assert.ok(player.state.ragdoll, 'player entered ragdoll state');
    assert.equal(player.state.mode, 'knockback');
    assert.equal(world.bodies.len(), 11, '1 main player body + 10 ragdoll bone bodies');

    let sawFall = false;
    let sawGround = false;
    for (let i = 0; i < 300; i++) {
      player.update(dt);
      world.step();
      player.afterStep(dt);
      hero.update(dt, player.state);
      if (player.state.mode === 'fall') sawFall = true;
      if (sawFall && player.state.mode === 'ground') {
        sawGround = true;
        break;
      }
    }

    assert.ok(sawFall && sawGround, 'player recovered cleanly through fall -> ground');
    assert.equal(player.state.ragdoll, null, 'state.ragdoll cleared on recovery');
    assert.equal(world.bodies.len(), 1, 'only player capsule body remains after ragdoll recovery');

    // Step hero through stand-up slerp fade
    for (let i = 0; i < 30; i++) hero.update(dt, player.state);
    assert.ok(Math.abs(hero.root.children[0].rotation.x) < 0.05, 'hero returned upright after fade');

    // 2. Strong vehicle hit in life.afterStep against on-foot player triggers knockback ragdoll, while roof stand does not
    const life = createLife({ scene, city: {
      ...city,
      roads: [
        { width: 7, points: [[-60, 0], [60, 0]] },
        { width: 7, points: [[60, 0], [60, 40]] },
        { width: 7, points: [[60, 40], [-60, 40]] },
        { width: 7, points: [[-60, 40], [-60, 0]] },
      ],
    }, world, RAPIER, input });
    try {
      // Standing on a parked car roof must NOT knock down the player even if car drifts slightly
      const parked = life.parkedCars()[0];
      if (parked) {
        player.reset(new THREE.Vector3(parked.position[0], 1.35 + 1.05, parked.position[2]));
        life.beforeStep(dt, player);
        player.update(dt);
        world.step();
        player.afterStep(dt);
        life.afterStep(dt, player);
        assert.equal(player.state.ragdoll, null, 'standing on car roof never triggers ragdoll');
      }

      // Launching player into ragdoll and disposing cleanly
      player.state.knockbackImpulse = new THREE.Vector3(0, 7, 11);
      player.update(dt);
      assert.ok(player.state.ragdoll);
      assert.ok(world.bodies.len() >= 11);
      player.dispose();
    } finally {
      life.dispose();
    }
    assert.equal(world.bodies.len(), 0, 'player.dispose + life.dispose destroys all active ragdoll bodies');
  } finally {
    hero.dispose();
    world.free();
  }
});

test('high-altitude player fall stays controllable midair, triggers grounded ragdoll on splat, allows Tier-2 skill-save roll, and lands safely in water', () => {
  const world = makeGroundWorld();
  const city = {
    spawn: new THREE.Vector3(0, 48, 0),
    colliderBuildings: new Map(),
    buildings: [],
    waterAreas: [{ footprint: [[40, -10], [80, -10], [80, 10], [40, 10]] }],
    anchorPoints: [],
  };
  const input = { keys: new Set(), pressed: new Set(), buttons: new Set(), yaw: 0, pitch: 0 };
  const player = createTraversal({ world, RAPIER, city, input, character: 'hero' });

  try {
    // 1. Tier 3 skyscraper fall (~47m): remains controllable in air until impact, then bounces, rolls in 10-bone ragdoll, and recovers
    let midAirRagdoll = false;
    let sawImpactRagdoll = false;
    let maxHardLand = 0;
    let maxRagY = 0;
    let minRagY = Infinity;
    let totalSpin = 0;
    let maxHeadAngle = 0;
    let maxLegAngle = 0;
    let prevTorsoQ = null;
    const identQ = new THREE.Quaternion();
    let sawFall = false;
    let recovered = false;

    for (let i = 0; i < 400; i++) {
      player.update(dt);
      world.step();
      player.afterStep(dt);
      if (!sawImpactRagdoll && player.state.mode === 'air' && player.state.ragdoll) midAirRagdoll = true;
      if (player.state.ragdoll) {
        sawImpactRagdoll = true;
        maxRagY = Math.max(maxRagY, player.state.position.y);
        minRagY = Math.min(minRagY, player.state.position.y);
        maxHeadAngle = Math.max(maxHeadAngle, player.state.ragdoll.head.angleTo(identQ));
        maxLegAngle = Math.max(
          maxLegAngle,
          player.state.ragdoll.legL.angleTo(identQ),
          player.state.ragdoll.legR.angleTo(identQ),
        );
        if (prevTorsoQ) totalSpin += prevTorsoQ.angleTo(player.state.ragdoll.torso);
        prevTorsoQ = player.state.ragdoll.torso.clone();
      }
      maxHardLand = Math.max(maxHardLand, player.state.hardLandImpact || 0);
      if (sawImpactRagdoll && player.state.mode === 'fall') sawFall = true;
      if (sawFall && player.state.mode === 'ground') {
        recovered = true;
        break;
      }
    }

    assert.equal(midAirRagdoll, false, 'player remains free/controllable in air until impact');
    assert.ok(sawImpactRagdoll, 'skyscraper impact spawns 10-bone landing ragdoll');
    assert.ok(maxRagY >= 1.8, `skyscraper impact rebounds visibly off ground (maxY=${maxRagY.toFixed(2)})`);
    assert.ok(minRagY < 0.4, `ragdoll settles onto ground without capsule hover (minY=${minRagY.toFixed(2)})`);
    assert.ok(totalSpin > Math.PI * 1.5, `ragdoll rolls/tumbles meaningfully (spin=${totalSpin.toFixed(2)} rad)`);
    assert.ok(maxHeadAngle <= 0.45, `head stays within natural neck limits without snapping (maxHead=${maxHeadAngle.toFixed(2)} rad)`);
    assert.ok(maxLegAngle <= 1.4, `hips stay within natural limits without pelvis fold (maxLeg=${maxLegAngle.toFixed(2)} rad)`);
    assert.ok(maxHardLand >= 0.6, `hardLandImpact emitted on skyscraper splat (${maxHardLand})`);
    assert.ok(sawFall && recovered, 'player stands back up cleanly after skyscraper fall');
    assert.equal(world.bodies.len(), 1, 'ragdoll bodies cleaned up after recovery');

    // 2. Tier 2 medium-high fall (~16m): without save triggers brief ragdoll; with Space/forward horizontal momentum performs skill-save roll
    player.reset(new THREE.Vector3(0, 17, 0));
    input.keys.clear();
    input.pressed.clear();
    let tier2Ragdoll = false;
    let tier2Recovered = false;
    for (let i = 0; i < 240; i++) {
      player.update(dt);
      world.step();
      player.afterStep(dt);
      if (player.state.ragdoll) tier2Ragdoll = true;
      if (tier2Ragdoll && player.state.mode === 'ground') {
        tier2Recovered = true;
        break;
      }
    }
    assert.ok(tier2Ragdoll && tier2Recovered, 'uncontrolled 16m drop triggers brief ragdoll and recovers');

    player.reset(new THREE.Vector3(0, 17, 0));
    player.body.setLinvel({ x: 0, y: 0, z: 7 }, true);
    input.keys.add('KeyW');
    let savedByRoll = false;
    let tier2SavedRagdoll = false;
    for (let i = 0; i < 160; i++) {
      if (player.state.position.y < 4 && player.state.velocity.y < -8 && !savedByRoll) {
        input.pressed.add('Space');
      }
      player.update(dt);
      world.step();
      player.afterStep(dt);
      input.pressed.clear();
      if (player.state.ragdoll) tier2SavedRagdoll = true;
      if (player.state.rollProgress !== null) savedByRoll = true;
      if (player.state.grounded && i > 40) break;
    }
    assert.equal(tier2SavedRagdoll, false, 'skill-save roll avoids Tier-2 ragdoll');
    assert.ok(savedByRoll, 'Tier-2 skill-save triggers extended parkour roll');

    // 3. Skyscraper drop into lake water skips ragdoll and enters swim directly
    input.keys.clear();
    player.reset(new THREE.Vector3(60, 48, 0));
    let waterRagdoll = false;
    let enteredSwim = false;
    for (let i = 0; i < 200; i++) {
      player.update(dt);
      world.step();
      player.afterStep(dt);
      if (player.state.ragdoll) waterRagdoll = true;
      if (player.state.mode === 'swim') {
        enteredSwim = true;
        break;
      }
    }
    assert.equal(waterRagdoll, false, 'falling into water never triggers landing ragdoll');
    assert.ok(enteredSwim, 'high fall into water transitions cleanly into swim');
  } finally {
    player.dispose();
    world.free();
  }
});

test('active recovery braces and springs ragdoll upright before stillness with seamless hero handoff', async () => {
  const world = makeGroundWorld();
  const scene = new THREE.Scene();
  const city = {
    spawn: new THREE.Vector3(0, 1.05, 0),
    colliderBuildings: new Map(),
    buildings: [],
    waterAreas: [],
    anchorPoints: [],
  };
  const input = { keys: new Set(), pressed: new Set(), buttons: new Set(), yaw: 0, pitch: 0 };
  const player = createTraversal({ world, RAPIER, city, input, character: 'hero' });
  const hero = await createHero({ scene, character: 'hero' });

  try {
    // 1. Direct activeRecovery unit check: sliding supine ragdoll engages recovery while moving and springs upright
    const rag = createRagdoll({
      world,
      RAPIER,
      position: new THREE.Vector3(0, 0.55, 0),
      rotation: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI * 0.48),
      velocity: { x: 0, y: -1, z: 4.2 },
      activeRecovery: true,
    });
    rag.setGrounded();
    rag.setGroundInfo(true, 0);

    let speedAtRecoveryStart = 0;
    let maxKneeDuringBrace = 0;
    const euler = new THREE.Euler();
    const upVec = new THREE.Vector3();
    for (let i = 0; i < 60; i++) {
      const wasRec = rag.recovering;
      rag.step(dt);
      if (!wasRec && rag.recovering) {
        const tv = rag.torsoVel();
        speedAtRecoveryStart = Math.hypot(tv.x, tv.y, tv.z);
      }
      world.step();
      const pose = rag.samplePose();
      euler.setFromQuaternion(pose.shinL, 'XYZ');
      maxKneeDuringBrace = Math.max(maxKneeDuringBrace, euler.x);
      if (rag.isRecovered()) break;
    }

    const finalRot = rag.torsoRot();
    upVec.set(0, 1, 0).applyQuaternion(new THREE.Quaternion(finalRot.x, finalRot.y, finalRot.z, finalRot.w));
    assert.ok(rag.recovering, 'activeRecovery engaged automatically after ground contact');
    assert.ok(speedAtRecoveryStart >= 1.2, `recovery started before corpse stillness (speed=${speedAtRecoveryStart.toFixed(2)} m/s)`);
    assert.ok(maxKneeDuringBrace >= 0.85, `knees tucked/braced before straightening (maxKnee=${maxKneeDuringBrace.toFixed(2)})`);
    assert.ok(upVec.y >= 0.80, `torso righted upright inside ragdoll (upY=${upVec.y.toFixed(2)})`);
    assert.ok(rag.torsoPos().y >= 0.68, `ragdoll sprung upward off ground (posY=${rag.torsoPos().y.toFixed(2)})`);
    rag.destroy();

    // 2. Player knockback -> ragdoll straightens up before handoff and hero torso never dips underground
    player.state.knockbackImpulse = new THREE.Vector3(10, 6, -4);
    player.state.knockbackOrigin = new THREE.Vector3(-4, 1, 2);

    let lastRagUpY = 0;
    let lastRagPosY = 0;
    let minHandoffTorsoY = Infinity;
    let exitedRagdoll = false;
    const torsoWorld = new THREE.Vector3();
    const torsoObj = hero.root.getObjectByName('Torso');

    for (let i = 0; i < 180; i++) {
      player.update(dt);
      world.step();
      player.afterStep(dt);
      hero.update(dt, player.state);

      if (player.state.ragdoll) {
        upVec.set(0, 1, 0).applyQuaternion(player.state.ragdoll.torso);
        lastRagUpY = upVec.y;
        lastRagPosY = player.state.ragdoll.torsoPos.y;
      } else if (lastRagPosY > 0) {
        exitedRagdoll = true;
        hero.root.updateWorldMatrix(true, true);
        torsoObj.getWorldPosition(torsoWorld);
        minHandoffTorsoY = Math.min(minHandoffTorsoY, torsoWorld.y);
        if (player.state.mode === 'ground') break;
      }
    }

    assert.ok(exitedRagdoll, 'player exited ragdoll recovery cleanly');
    assert.ok(lastRagUpY >= 0.78, `player ragdoll straightened upright before handoff (upY=${lastRagUpY.toFixed(2)})`);
    assert.ok(lastRagPosY >= 0.65, `player ragdoll lifted off ground before handoff (posY=${lastRagPosY.toFixed(2)})`);
    assert.ok(minHandoffTorsoY >= 0.50, `hero torso stayed well above ground during handoff (minTorsoY=${minHandoffTorsoY.toFixed(2)})`);
  } finally {
    hero.dispose();
    player.dispose();
    world.free();
  }
});



