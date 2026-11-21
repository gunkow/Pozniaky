import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createCity } from '../src/world/city.js';
import { createTraversal } from '../src/player/traversal.js';
import { createFollowCamera } from '../src/camera.js';
import { inRing } from '../src/life/routes.js';
import {
  createDefense,
  getNightWaveConfig,
  INITIAL_MISSILES,
  selectTurretSites,
  selectDefenseTargets,
  selectJarSites,
  segmentSphereHit,
  computeLeadPoint,
  MUZZLE_SPEED,
  BULLET_GRAVITY,
  PLAYER_DRONE_HIT_RADIUS,
  BLAST_KNOCKBACK_RADIUS,
  JARS_PER_MISSILE,
  KILLS_PER_MISSILE,
  MISSILE_START_SPEED,
} from '../src/defense/index.js';
import { actionHints } from '../src/ui/hud.js';

const data = JSON.parse(await readFile(new URL('../public/data/poz.json', import.meta.url)));
await RAPIER.init();

test('real district places 6 rooftop turrets and 3 protected objects clearly', async () => {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  const scene = new THREE.Scene();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => data });
  try {
    const city = await createCity({ scene, world, RAPIER, quality: 'low' });
    const sites = selectTurretSites(city, 6);
    assert.equal(sites.length, 6, 'places 6 rooftop turrets');
    assert.equal(sites[0].building.id, 'way/336648844', 'first turret sits on Hryhorenka 12 roof');
    for (const site of sites) {
      assert.ok(inRing([site.position.x, site.position.z], site.building.footprint), 'turret sits inside roof footprint');
      assert.ok(site.position.y >= 15, 'turret sits on tall rooftop');
    }
    for (let i = 0; i < sites.length; i++) {
      for (let j = i + 1; j < sites.length; j++) {
        assert.ok(sites[i].position.distanceTo(sites[j].position) >= 52, 'turrets sit on distinct roofs');
      }
    }
    const targets = selectDefenseTargets(city, sites);
    assert.equal(targets.length, 3, 'places substation, comms tower, and boiler house');
    assert.deepEqual(targets.map(t => t.kind), ['substation', 'comms', 'boiler']);
    city.dispose();
  } finally {
    globalThis.fetch = oldFetch;
    world.free();
  }
});

test('ballistic lead prediction and swept segment hit intercept a moving Shahed', () => {
  const shooter = new THREE.Vector3(0, 78, 0);
  const targetPos = new THREE.Vector3(180, 120, 60);
  const targetVel = new THREE.Vector3(-28, -4, 22);
  const lead = computeLeadPoint(shooter, targetPos, targetVel, MUZZLE_SPEED, BULLET_GRAVITY);
  const dir = lead.clone().sub(shooter).normalize();
  const pos = shooter.clone();
  const vel = dir.multiplyScalar(MUZZLE_SPEED);
  const drone = targetPos.clone();
  const dt = 1 / 60;
  let hit = false;
  for (let i = 0; i < 120; i++) {
    const prev = pos.clone();
    vel.y -= BULLET_GRAVITY * dt;
    pos.addScaledVector(vel, dt);
    drone.addScaledVector(targetVel, dt);
    if (segmentSphereHit(prev, pos, drone, 2.6)) {
      hit = true;
      break;
    }
  }
  assert.ok(hit, 'ballistic shot aimed at computed lead must intercept moving drone');
});

test('night alarm, turret mount, firing, overheat, Shift zoom, and disposal work end-to-end', async () => {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  const scene = new THREE.Scene();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => data });
  try {
    const city = await createCity({ scene, world, RAPIER, quality: 'low' });
    const input = { keys: new Set(), pressed: new Set(), buttons: new Set(), pointerLocked: false, yaw: 0, pitch: 0, zoom: 8, turretMode: false };
    const camera = new THREE.PerspectiveCamera(61, 16 / 9, 0.12, 6000);
    const player = createTraversal({ world, RAPIER, camera, scene, city, input });
    const follow = createFollowCamera(camera, world, RAPIER, input);
    const events = [];
    const defense = createDefense({
      scene, city, world, RAPIER, input,
      onEvent: (type, payload) => events.push({ type, payload }),
    });

    assert.equal(defense.getState().phase, 'day');
    defense.triggerNight();
    let elapsed = 0;
    for (let i = 0; i < 60 * 6; i++) {
      elapsed += 1 / 60;
      defense.update(1 / 60, player.state, elapsed);
    }
    const nightState = defense.getState();
    assert.equal(nightState.phase, 'night');
    assert.ok(nightState.nightFactor > 0.9);
    assert.ok(events.some(e => e.type === 'siren'));
    assert.ok(nightState.drones.length >= 1, 'Shahed drone spawned during night wave');

    // Move player onto first rooftop turret platform
    const turret = defense.turrets[0];
    assert.ok(Math.abs(turret.pivot.y - turret.position.y - 19.32) < 0.001);
    player.reset(turret.position.clone().add(new THREE.Vector3(0, 1.1, 0)));
    world.step();
    const roofPosition = player.state.position.clone();
    assert.equal(defense.getInteraction(player.state), 'E — Сісти за турель');
    assert.equal(defense.interact(player.state), true);
    assert.equal(input.turretMode, true);
    player.update(1 / 60);
    world.step();
    player.afterStep(1 / 60);
    assert.equal(player.state.mode, 'turret');
    assert.ok(player.state.position.y > turret.position.y + 18, 'gunner is raised above the roof');
    assert.ok(actionHints(player.state, defense.getInteraction(player.state)).some(h => h.id === 'turret-fire'));

    input.pitch = -1;
    defense.update(1 / 60, player.state, elapsed);
    assert.equal(turret.pitch, -1, 'turret can aim steeply down');
    turret.visual.root.updateMatrixWorld(true);
    assert.ok(turret.visual.yawPivot.getWorldPosition(new THREE.Vector3()).distanceTo(turret.pivot) < 0.01, 'gun matches firing position');

    // Zoom with Shift and fire until overheat (1.5x capacity: ~60 shots / ~5s)
    input.keys.add('ShiftLeft');
    input.buttons.add(0);
    input.pitch = 0.75;
    for (let i = 0; i < 60 * 3.6; i++) {
      elapsed += 1 / 60;
      player.update(1 / 60);
      world.step();
      player.afterStep(1 / 60);
      defense.update(1 / 60, player.state, elapsed);
      follow.update(1 / 60, player);
    }
    assert.ok(camera.fov < 36, `Shift zoom narrows turret FOV, got ${camera.fov}`);
    assert.ok(!events.some(e => e.type === 'overheat'), '1.5x heat capacity does not overheat within old 3.6s window');
    const shotsBeforeOverheat = events.filter(e => e.type === 'shot').length;
    assert.ok(shotsBeforeOverheat >= 43, `fires >42 rounds without overheating, got ${shotsBeforeOverheat}`);

    for (let i = 0; i < 60 * 2.4; i++) {
      elapsed += 1 / 60;
      player.update(1 / 60);
      world.step();
      player.afterStep(1 / 60);
      defense.update(1 / 60, player.state, elapsed);
      follow.update(1 / 60, player);
    }
    assert.ok(events.some(e => e.type === 'shot'), 'turret fired rounds');
    assert.ok(events.some(e => e.type === 'overheat'), 'sustained fire triggers overheat');
    const totalShotsToOverheat = events.filter(e => e.type === 'shot').length;
    assert.ok(totalShotsToOverheat >= 58 && totalShotsToOverheat <= 64, `overheats around 60 shots (1.5x of 40), got ${totalShotsToOverheat}`);

    // Dismount turret cleanly
    input.keys.clear();
    input.buttons.clear();
    assert.equal(defense.interact(player.state), true);
    assert.equal(input.turretMode, false);
    assert.equal(player.state.turret, null);
    player.update(1 / 60);
    assert.ok(new THREE.Vector3().copy(player.body.translation()).distanceTo(roofPosition) < 0.01, 'dismount returns to the roof');

    defense.dispose();
    player.dispose();
    city.dispose();
    assert.equal(scene.children.length, 0);
  } finally {
    globalThis.fetch = oldFetch;
    world.free();
  }
});

test('turret camera keeps gunner silhouette clear of the crosshair across all pitches and zoom modes', () => {
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  try {
    for (const character of ['hero', 'boxer']) {
      const halfHeight = character === 'boxer' ? 1.225 : 1.05;
      const headHeight = character === 'boxer' ? 2.3 : 1.95;
      const camera = new THREE.PerspectiveCamera(64, 16 / 9, 0.12, 6000);
      const input = { yaw: 0.4, pitch: 0.3, zoom: 8, buttons: new Set(), keys: new Set() };
      const follow = createFollowCamera(camera, world, RAPIER, input);
      const baseY = 77.5;
      const pivot = new THREE.Vector3(0, baseY + 1.32, 0);
      const turret = { pivot, seat: pivot, baseY, recoil: 0 };
      for (const aiming of [false, true]) {
        if (aiming) input.keys.add('ShiftLeft'); else input.keys.delete('ShiftLeft');
        for (const pitch of [-0.18, 0, 0.45, 1.15]) {
          input.pitch = pitch;
          const gx = pivot.x - Math.sin(input.yaw) * 0.82;
          const gz = pivot.z - Math.cos(input.yaw) * 0.82;
          const state = {
            character,
            position: new THREE.Vector3(gx, baseY + halfHeight, gz),
            velocity: new THREE.Vector3(),
            speed: 0,
            turret,
          };
          follow.reset();
          for (let i = 0; i < 60; i++) follow.update(1 / 60, { state });
          camera.updateMatrixWorld();
          for (const sampleY of [baseY + 0.9, baseY + halfHeight, baseY + headHeight]) {
            const point = new THREE.Vector3(gx, sampleY, gz).project(camera);
            const inFront = point.z > -1 && point.z < 1;
            const centerDist = Math.hypot(point.x, point.y);
            assert.ok(!inFront || centerDist > 0.25, `${character} aiming=${aiming} pitch=${pitch} y=${sampleY} blocked center (${point.x.toFixed(2)}, ${point.y.toFixed(2)})`);
          }
        }
      }
    }
  } finally {
    world.free();
  }
});

test('dusk deploys turrets in a circle and targets dynamically around player, drones fly close, and hit/kill signals fire', async () => {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  const scene = new THREE.Scene();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => data });
  try {
    const city = await createCity({ scene, world, RAPIER, quality: 'low' });
    const input = { keys: new Set(), pressed: new Set(), buttons: new Set(), pointerLocked: false, yaw: 0, pitch: 0, zoom: 8, turretMode: false };
    const camera = new THREE.PerspectiveCamera(61, 16 / 9, 0.12, 6000);
    const player = createTraversal({ world, RAPIER, camera, scene, city, input });
    const events = [];
    const defense = createDefense({
      scene, city, world, RAPIER, input,
      onEvent: (type, payload) => events.push({ type, payload }),
    });

    // During early day, neither turrets nor targets are statically spawned
    defense.update(1 / 60, player.state, 0);
    assert.equal(defense.getState().deployed, false);
    assert.equal(defense.turrets.length, 0);
    assert.equal(defense.targets.length, 0);

    // Move player away from spawn to another part of Pozniaky before dusk
    const remoteCenter = city.spawn.clone().add(new THREE.Vector3(240, 0, -180));
    player.reset(remoteCenter);
    world.step();

    // Trigger dusk/nightfall -> deploys turrets in a circle on nearest roofs and targets nearby around player
    defense.triggerNight();
    let elapsed = 0;
    for (let i = 0; i < 60 * 5.2; i++) {
      elapsed += 1 / 60;
      defense.update(1 / 60, player.state, elapsed);
    }

    const st = defense.getState();
    assert.equal(st.deployed, true);
    assert.equal(st.phase, 'night');
    assert.equal(st.turrets.length, 6, 'deploys 6 turrets around player');
    assert.equal(st.targets.length, 3, 'deploys 3 targets near player');
    assert.ok(events.some(e => e.type === 'deploy'));

    // Verify turrets surround the remote player position on nearby roofs (not stuck at spawn)
    const maxTurretDist = Math.max(...st.turrets.map(t => Math.hypot(t.x - remoteCenter.x, t.z - remoteCenter.z)));
    const maxTargetDist = Math.max(...st.targets.map(t => Math.hypot(t.x - remoteCenter.x, t.z - remoteCenter.z)));
    assert.ok(maxTurretDist < 340, `turrets deployed near player, maxDist=${maxTurretDist.toFixed(1)}`);
    assert.ok(maxTargetDist < 340, `targets deployed near player, maxDist=${maxTargetDist.toFixed(1)}`);

    // Verify Shaheds spawn/fly close around the defense perimeter
    assert.ok(st.drones.length >= 1);
    const firstDroneDist = Math.hypot(st.drones[0].x - remoteCenter.x, st.drones[0].z - remoteCenter.z);
    assert.ok(firstDroneDist < 290, `Shahed approaches closely (<290m), got ${firstDroneDist.toFixed(1)}m`);

    // Aim with ballistic lead at an incoming drone from turret and shoot it down -> emits droneHit & droneKill
    const turret = defense.turrets[0];
    player.reset(turret.position.clone().add(new THREE.Vector3(0, 1.1, 0)));
    world.step();
    defense.interact(player.state);

    let prevPos = null;
    for (let i = 0; i < 60 * 6; i++) {
      const live = defense.getState().drones[0];
      if (live) {
        const curPos = new THREE.Vector3(live.x, live.y, live.z);
        const estVel = prevPos ? curPos.clone().sub(prevPos).multiplyScalar(60) : new THREE.Vector3();
        prevPos = curPos;
        const aimPos = computeLeadPoint(turret.pivot, curPos, estVel, MUZZLE_SPEED, BULLET_GRAVITY);
        const dx = aimPos.x - turret.pivot.x;
        const dy = aimPos.y - turret.pivot.y;
        const dz = aimPos.z - turret.pivot.z;
        const horiz = Math.hypot(dx, dz);
        input.yaw = Math.atan2(dx, dz);
        input.pitch = Math.atan2(dy, Math.max(0.1, horiz));
        // Fire in short bursts after first frame so velocity estimate is valid
        if (i > 1 && i % 24 < 14) input.buttons.add(0);
        else input.buttons.delete(0);
      }
      elapsed += 1 / 60;
      player.update(1 / 60);
      world.step();
      player.afterStep(1 / 60);
      defense.update(1 / 60, player.state, elapsed);
      if (events.some(e => e.type === 'droneKill')) break;
    }
    assert.ok(events.some(e => e.type === 'droneHit' && e.payload.hp === e.payload.maxHp - 1),
      'the first turret hit takes one HP');
    assert.ok(events.some(e => e.type === 'droneKill'), 'emits droneKill event for green kill feedback');

    // Let wave run until a Shahed impacts a target/turret -> emits targetHit for red alarm feedback
    input.buttons.clear();
    defense.interact(player.state);
    for (let i = 0; i < 60 * 35; i++) {
      elapsed += 1 / 60;
      defense.update(1 / 60, player.state, elapsed);
      if (events.some(e => e.type === 'targetHit')) break;
    }
    assert.ok(events.some(e => e.type === 'targetHit'), 'emits targetHit event for red alarm feedback');

    defense.dispose();
    player.dispose();
    city.dispose();
  } finally {
    globalThis.fetch = oldFetch;
    world.free();
  }
});

test('Shahed direct hit dismounts gunner, throws player into knockback flight, transitions to fall on landing, and recovers', async () => {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  const scene = new THREE.Scene();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => data });
  try {
    const city = await createCity({ scene, world, RAPIER, quality: 'low' });
    const input = { keys: new Set(), pressed: new Set(), buttons: new Set(), pointerLocked: false, yaw: 0, pitch: 0, zoom: 8, turretMode: false };
    const camera = new THREE.PerspectiveCamera(61, 16 / 9, 0.12, 6000);
    const player = createTraversal({ world, RAPIER, camera, scene, city, input });
    const events = [];
    const defense = createDefense({
      scene, city, world, RAPIER, input,
      onEvent: (type, payload) => events.push({ type, payload }),
    });

    defense.triggerNight();
    let elapsed = 0;
    for (let i = 0; i < 60 * 5.2; i++) {
      elapsed += 1 / 60;
      defense.update(1 / 60, player.state, elapsed);
    }

    const turret = defense.turrets[0];
    const roofPos = turret.position.clone().add(new THREE.Vector3(0, 1.1, 0));
    player.reset(roofPos);
    world.step();
    assert.equal(defense.interact(player.state), true);

    // Hold LMB as if shooting when Shahed collides head-on with gunner
    input.buttons.add(0);
    player.update(1 / 60);
    world.step();
    player.afterStep(1 / 60);
    const gunnerStart = player.state.position.clone();

    const drone = defense.drones[0];
    assert.ok(drone, 'live Shahed present');
    drone.pos.set(gunnerStart.x, gunnerStart.y + 0.2, gunnerStart.z + PLAYER_DRONE_HIT_RADIUS + 0.6);
    drone.vel.set(0, -4, -45);
    drone.targetType = 'turret';
    drone.targetRef = turret;

    const stepFrame = () => {
      elapsed += 1 / 60;
      player.update(1 / 60);
      world.step();
      player.afterStep(1 / 60);
      defense.update(1 / 60, player.state, elapsed);
    };

    stepFrame();
    const hitEvent = events.find(e => e.type === 'playerHit');
    assert.ok(hitEvent, 'emits playerHit on direct Shahed impact');
    assert.equal(hitEvent.payload.direct, true);
    assert.equal(player.state.turret, null, 'dismounts turret on hit');
    assert.equal(input.turretMode, false, 'clears turret input mode');
    assert.ok(turret.disabledTimer > 0, 'temporarily disables struck turret');

    // Next physics frame consumes knockbackImpulse without triggering held LMB tether or snapping back to roofPos
    stepFrame();
    assert.equal(player.state.mode, 'knockback');
    assert.equal(player.state.anchor, null, 'held fire button does not latch tether during knockback');
    assert.ok(player.state.velocity.z < -8, `thrown backward along drone impact, vz=${player.state.velocity.z.toFixed(2)}`);
    assert.ok(player.state.velocity.y > 4, `launched upward off platform, vy=${player.state.velocity.y.toFixed(2)}`);
    assert.ok(player.state.position.y > turret.position.y + 10, 'stays airborne from turret elevation instead of snapping to turretReturnPosition');

    input.buttons.clear();
    const seenModes = new Set([player.state.mode]);
    for (let i = 0; i < 60 * 6; i++) {
      stepFrame();
      seenModes.add(player.state.mode);
      if (seenModes.has('fall') && (player.state.mode === 'ground' || player.state.mode === 'swim')) break;
    }

    assert.ok(seenModes.has('knockback'), 'entered knockback flight');
    assert.ok(seenModes.has('fall'), 'transitioned to fall state upon landing');
    assert.ok(
      player.state.mode === 'ground' || player.state.mode === 'swim',
      `recovered after fall, final mode=${player.state.mode}`,
    );
    const horizontalThrow = Math.hypot(
      player.state.position.x - gunnerStart.x,
      player.state.position.z - gunnerStart.z,
    );
    assert.ok(horizontalThrow > 10, `player thrown far away (${horizontalThrow.toFixed(1)}m)`);

    defense.dispose();
    player.dispose();
    city.dispose();
  } finally {
    globalThis.fetch = oldFetch;
    world.free();
  }
});

test('nearby Shahed explosion knocks player back and down while distant explosion leaves player undisturbed', async () => {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  const scene = new THREE.Scene();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => data });
  try {
    const city = await createCity({ scene, world, RAPIER, quality: 'low' });
    const input = { keys: new Set(), pressed: new Set(), buttons: new Set(), pointerLocked: false, yaw: 0, pitch: 0, zoom: 8, turretMode: false };
    const camera = new THREE.PerspectiveCamera(61, 16 / 9, 0.12, 6000);
    const player = createTraversal({ world, RAPIER, camera, scene, city, input });
    const events = [];
    const defense = createDefense({
      scene, city, world, RAPIER, input,
      onEvent: (type, payload) => events.push({ type, payload }),
    });

    defense.triggerNight();
    let elapsed = 0;
    for (let i = 0; i < 60 * 5.2; i++) {
      elapsed += 1 / 60;
      defense.update(1 / 60, player.state, elapsed);
    }

    const stepFrame = () => {
      elapsed += 1 / 60;
      player.update(1 / 60);
      world.step();
      player.afterStep(1 / 60);
      defense.update(1 / 60, player.state, elapsed);
    };

    // Settle player cleanly on ground
    for (let i = 0; i < 30; i++) stepFrame();
    const startPos = player.state.position.clone();

    // Distant Shahed impacts ground well outside BLAST_KNOCKBACK_RADIUS -> no knockback
    const farDrone = defense.drones[0];
    farDrone.active = true;
    farDrone.waypointStep = 2;
    farDrone.diving = true;
    farDrone.targetRef = null;
    farDrone.pos.set(startPos.x + BLAST_KNOCKBACK_RADIUS + 20, 1.35, startPos.z);
    farDrone.vel.set(0, -25, 0);
    for (let i = 0; i < 5; i++) stepFrame();
    assert.equal(farDrone.active, false, 'distant drone exploded on ground impact');
    assert.equal(events.filter(e => e.type === 'playerHit').length, 0, 'distant blast does not hit player');
    assert.equal(player.state.mode, 'ground');

    // Near-miss Shahed impacts ground 6m to +X of player -> radial blast throws player toward -X and upward, then fall
    const nearDrone = defense.drones.find(d => d.active) || farDrone;
    nearDrone.active = true;
    nearDrone.visual.root.visible = true;
    nearDrone.waypointStep = 2;
    nearDrone.diving = true;
    nearDrone.targetRef = null;
    nearDrone.pos.set(startPos.x + 6, 1.35, startPos.z);
    nearDrone.vel.set(0, -25, 0);
    for (let i = 0; i < 4; i++) stepFrame();

    const nearHits = events.filter(e => e.type === 'playerHit');
    assert.equal(nearHits.length, 1, 'near-miss blast triggers playerHit');
    assert.equal(nearHits[0].payload.direct, false);
    assert.equal(player.state.mode, 'knockback');
    assert.ok(player.state.velocity.x < -4, `blast pushes player away (-X), vx=${player.state.velocity.x.toFixed(2)}`);
    assert.ok(player.state.velocity.y > 4, `blast lifts player into the air, vy=${player.state.velocity.y.toFixed(2)}`);

    const seenModes = new Set([player.state.mode]);
    for (let i = 0; i < 60 * 4; i++) {
      stepFrame();
      seenModes.add(player.state.mode);
      if (seenModes.has('fall') && player.state.mode === 'ground') break;
    }
    assert.ok(seenModes.has('fall'), 'near-miss knockback ends in ground fall');
    assert.equal(player.state.mode, 'ground', 'recovers to ground after fall');

    defense.dispose();
    player.dispose();
    city.dispose();
  } finally {
    globalThis.fetch = oldFetch;
    world.free();
  }
});

test('daytime donation jars spawn near windows/courtyards and every 3 jars grant 1 Perun missile', async () => {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  const scene = new THREE.Scene();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => data });
  try {
    const city = await createCity({ scene, world, RAPIER, quality: 'low' });
    const input = { keys: new Set(), pressed: new Set(), buttons: new Set(), pointerLocked: false, yaw: 0, pitch: 0, zoom: 8, turretMode: false };
    const camera = new THREE.PerspectiveCamera(61, 16 / 9, 0.12, 6000);
    const player = createTraversal({ world, RAPIER, camera, scene, city, input });
    const events = [];
    const defense = createDefense({
      scene, city, world, RAPIER, input,
      onEvent: (type, payload) => events.push({ type, payload }),
    });

    const sites = selectJarSites(city, 6, city.spawn);
    assert.equal(sites.length, 6, 'selects 6 daytime jar sites');
    assert.ok(sites.some(s => s.kind === 'window' && s.wallPosition), 'places jars beside building windows');

    // Collect 3 active jars by flying past them
    let collected = 0;
    for (let attempt = 0; attempt < 4 && collected < JARS_PER_MISSILE; attempt++) {
      const activeJar = defense.jars.find(j => j.active);
      assert.ok(activeJar, 'active jar available during day');
      player.reset(activeJar.position.clone());
      world.step();
      player.afterStep(1 / 60);
      defense.update(1 / 60, player.state, attempt * 0.2 + 0.1);
      collected++;
    }

    const st = defense.getState();
    assert.equal(st.jarsCollected, 3);
    assert.equal(st.jarBank, 0);
    assert.equal(st.missiles, INITIAL_MISSILES + 1, 'starts with 1 drone and 3 jars add +1');
    const pickupEvents = events.filter(e => e.type === 'jarPickup');
    assert.equal(pickupEvents.length, 3);
    assert.equal(pickupEvents[2].payload.completed, true);

    defense.dispose();
    player.dispose();
    city.dispose();
  } finally {
    globalThis.fetch = oldFetch;
    world.free();
  }
});

test('night turret seeker locks inside spotlight cone, RMB fires accelerating Perun missile, homes onto Shahed, and updates persistent stats', async () => {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  const scene = new THREE.Scene();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => data });
  try {
    const city = await createCity({ scene, world, RAPIER, quality: 'low' });
    const input = { keys: new Set(), pressed: new Set(), buttons: new Set(), pointerLocked: false, yaw: 0, pitch: 0, zoom: 8, turretMode: false };
    const camera = new THREE.PerspectiveCamera(61, 16 / 9, 0.12, 6000);
    const player = createTraversal({ world, RAPIER, camera, scene, city, input });
    const events = [];
    const defense = createDefense({
      scene, city, world, RAPIER, input,
      onEvent: (type, payload) => events.push({ type, payload }),
    });

    // Grant 1 Perun missile from 3 jars before nightfall
    assert.equal(defense.getState().missiles, INITIAL_MISSILES);
    defense.addJars(JARS_PER_MISSILE);
    assert.equal(defense.getState().missiles, INITIAL_MISSILES + 1);

    defense.triggerNight();
    let elapsed = 0;
    for (let i = 0; i < 60 * 5.2; i++) {
      elapsed += 1 / 60;
      defense.update(1 / 60, player.state, elapsed);
    }

    const turret = defense.turrets[0];
    player.reset(turret.position.clone().add(new THREE.Vector3(0, 1.1, 0)));
    world.step();
    assert.equal(defense.interact(player.state), true);

    // Position an active Shahed slightly off-axis (~5 deg inside 10.5 deg seeker cone) moving across sky
    const drone = defense.drones[0];
    assert.ok(drone && drone.active, 'active Shahed spawned');
    drone.waypointStep = 1;
    drone.pos.copy(turret.pivot).add(new THREE.Vector3(14, 38, 160));
    drone.vel.set(-22, 2, -6);

    // Aim roughly along +Z into the spotlight cone (approximate aim)
    const dirToDrone = drone.pos.clone().sub(turret.pivot).normalize();
    input.yaw = Math.atan2(dirToDrone.x, dirToDrone.z) + 0.08;
    input.pitch = Math.asin(dirToDrone.y) - 0.05;

    player.update(1 / 60);
    world.step();
    player.afterStep(1 / 60);
    elapsed += 1 / 60;
    defense.update(1 / 60, player.state, elapsed);

    const lockedState = defense.getState();
    assert.ok(lockedState.lockedDrone, 'seeker acquires Shahed within spotlight cone');
    assert.ok(events.some(e => e.type === 'missileLock'), 'emits missileLock event on acquisition');
    assert.equal(lockedState.mounted.missiles, INITIAL_MISSILES + 1);

    // Press RMB to launch Perun homing missile
    input.buttons.add(2);
    player.update(1 / 60);
    world.step();
    player.afterStep(1 / 60);
    elapsed += 1 / 60;
    defense.update(1 / 60, player.state, elapsed);
    input.buttons.delete(2);

    assert.ok(events.some(e => e.type === 'missileLaunch'), 'emits missileLaunch on RMB');
    const activeMissile = defense.missilesPool.find(m => m.active);
    assert.ok(activeMissile, 'Perun missile is in flight');
    assert.equal(defense.getState().missiles, INITIAL_MISSILES, 'consumes 1 missile');

    // Step forward and confirm booster acceleration + homing intercept kill
    let peakSpeed = activeMissile.speed;
    for (let i = 0; i < 60 * 3.5; i++) {
      elapsed += 1 / 60;
      player.update(1 / 60);
      world.step();
      player.afterStep(1 / 60);
      defense.update(1 / 60, player.state, elapsed);
      if (activeMissile.active) peakSpeed = Math.max(peakSpeed, activeMissile.speed);
      if (events.some(e => e.type === 'droneKill' && e.payload.source === 'missile')) break;
    }

    assert.ok(peakSpeed > MISSILE_START_SPEED + 15, `Perun booster accelerates in flight (peak=${peakSpeed.toFixed(1)} m/s)`);
    const killEvt = events.find(e => e.type === 'droneKill' && e.payload.source === 'missile');
    assert.ok(killEvt, 'Perun missile homes onto moving Shahed and destroys it');
    const finalState = defense.getState();
    assert.ok(finalState.totalShotDown >= 1, 'persistent totalShotDown increments');
    assert.equal(finalState.totalWaveDrones, finalState.waveTotal, 'persistent totalWaveDrones tracks spawned wave');

    defense.dispose();
    player.dispose();
    city.dispose();
  } finally {
    globalThis.fetch = oldFetch;
    world.free();
  }
});

test('every 3 downed Shaheds grant 1 Perun missile', async () => {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  const scene = new THREE.Scene();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => data });
  try {
    const city = await createCity({ scene, world, RAPIER, quality: 'low' });
    const input = { keys: new Set(), pressed: new Set(), buttons: new Set(), pointerLocked: false, yaw: 0, pitch: 0, zoom: 8, turretMode: false };
    const camera = new THREE.PerspectiveCamera(61, 16 / 9, 0.12, 6000);
    const player = createTraversal({ world, RAPIER, camera, scene, city, input });
    const events = [];
    const defense = createDefense({
      scene, city, world, RAPIER, input,
      onEvent: (type, payload) => events.push({ type, payload }),
    });

    assert.equal(KILLS_PER_MISSILE, 3);
    defense.triggerNight();
    let elapsed = 0;
    for (let i = 0; i < 60 * 5.2; i++) {
      elapsed += 1 / 60;
      defense.update(1 / 60, player.state, elapsed);
    }

    const turret = defense.turrets[0];
    player.reset(turret.position.clone().add(new THREE.Vector3(0, 1.1, 0)));
    world.step();
    assert.equal(defense.interact(player.state), true);

    // Shoot down 3 Shaheds sequentially with turret gun
    for (let k = 0; k < KILLS_PER_MISSILE; k++) {
      let drone = defense.drones.find(d => d.active);
      if (!drone) {
        for (let w = 0; w < 240 && !drone; w++) {
          elapsed += 1 / 60;
          defense.update(1 / 60, player.state, elapsed);
          drone = defense.drones.find(d => d.active);
        }
      }
      assert.ok(drone, `active Shahed #${k + 1} available`);
      drone.hp = 1;
      drone.speed = 0;
      drone.waypointStep = 1;
      drone.pos.copy(turret.pivot).add(new THREE.Vector3(0, 18, 60));
      drone.vel.set(0, 0, 0);

      const dir = drone.pos.clone().sub(turret.pivot).normalize();
      input.yaw = Math.atan2(dir.x, dir.z);
      input.pitch = Math.asin(dir.y);
      input.buttons.add(0);

      const killsBefore = events.filter(e => e.type === 'droneKill').length;
      for (let stepIdx = 0; stepIdx < 45; stepIdx++) {
        elapsed += 1 / 60;
        player.update(1 / 60);
        world.step();
        player.afterStep(1 / 60);
        defense.update(1 / 60, player.state, elapsed);
        if (events.filter(e => e.type === 'droneKill').length > killsBefore) break;
      }
      input.buttons.delete(0);
      for (let i = 0; i < 240 && drone.falling && drone.active; i++) {
        elapsed += 1 / 60;
        defense.update(1 / 60, player.state, elapsed);
      }

      const killsNow = events.filter(e => e.type === 'droneKill');
      assert.equal(killsNow.length, k + 1, `Shahed #${k + 1} shot down`);
      assert.ok(Number.isFinite(killsNow[k].payload.pos?.x) && Number.isFinite(killsNow[k].payload.pos?.y) && Number.isFinite(killsNow[k].payload.pos?.z), 'droneKill payload includes world pos for HUD orb animation');
      const st = defense.getState();
      if (k < KILLS_PER_MISSILE - 1) {
        assert.equal(st.missiles, INITIAL_MISSILES, `no bonus missile yet after ${k + 1} kills`);
        assert.equal(st.killBank, k + 1);
      } else {
        assert.equal(st.missiles, INITIAL_MISSILES + 1, '3 downed Shaheds grant +1 Shershen drone');
        assert.equal(st.mounted.missiles, INITIAL_MISSILES + 1, 'mounted turret sees granted missile immediately');
        assert.equal(st.killBank, 0);
        assert.equal(killsNow[k].payload.missileEarned, true);
      }
    }

    defense.dispose();
    player.dispose();
    city.dispose();
  } finally {
    globalThis.fetch = oldFetch;
    world.free();
  }
});

test('Perun missile locks in wide cone, auto-acquires off-axis/behind Shaheds, splits across targets, avoids wasting on empty sky, and clears buildings', async () => {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  const scene = new THREE.Scene();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => data });
  try {
    const city = await createCity({ scene, world, RAPIER, quality: 'low' });
    const input = { keys: new Set(), pressed: new Set(), buttons: new Set(), pointerLocked: false, yaw: 0, pitch: 0, zoom: 8, turretMode: false };
    const camera = new THREE.PerspectiveCamera(61, 16 / 9, 0.12, 6000);
    const player = createTraversal({ world, RAPIER, camera, scene, city, input });
    const events = [];
    const defense = createDefense({
      scene, city, world, RAPIER, input,
      onEvent: (type, payload) => events.push({ type, payload }),
    });

    defense.addJars(JARS_PER_MISSILE * 4);
    assert.equal(defense.getState().missiles, INITIAL_MISSILES + 4);

    defense.triggerNight();
    let elapsed = 0;
    for (let i = 0; i < 60 * 5.2; i++) {
      elapsed += 1 / 60;
      defense.update(1 / 60, player.state, elapsed);
    }

    const turret = defense.turrets[0];
    player.reset(turret.position.clone().add(new THREE.Vector3(0, 1.1, 0)));
    world.step();
    assert.equal(defense.interact(player.state), true);

    const stepFrame = () => {
      elapsed += 1 / 60;
      player.update(1 / 60);
      world.step();
      player.afterStep(1 / 60);
      defense.update(1 / 60, player.state, elapsed);
    };

    // 1. Empty sky guard: deactivating all drones prevents RMB from wasting a missile
    for (const d of defense.drones) {
      d.active = false;
      d.visual.root.visible = false;
    }
    input.buttons.add(2);
    stepFrame();
    input.buttons.delete(2);
    stepFrame();
    assert.equal(defense.getState().missiles, INITIAL_MISSILES + 4, 'does not waste a Shershen drone when sky has no active Shaheds');

    // 2. Wide seeker lock (~20 deg off-axis) acquires target easily
    const d0 = defense.drones[0];
    d0.active = true;
    d0.visual.root.visible = true;
    d0.waypointStep = 1;
    d0.hp = 3;
    d0.pos.copy(turret.pivot).add(new THREE.Vector3(0, 20, 150));
    d0.vel.set(-14, 0, -4);
    const dir0 = d0.pos.clone().sub(turret.pivot).normalize();
    input.yaw = Math.atan2(dir0.x, dir0.z) + 0.35; // ~20 deg off-axis
    input.pitch = Math.asin(dir0.y);
    stepFrame();
    assert.ok(defense.getState().lockedDrone, 'locks Shahed ~20 deg off-axis inside wide seeker cone');

    // 3. Aim completely away (180 deg behind) with NO manual lock -> Perun auto-acquires and kills Shahed
    input.yaw = Math.atan2(dir0.x, dir0.z) + Math.PI;
    input.pitch = 0.2;
    stepFrame();
    assert.equal(defense.getState().lockedDrone, null, 'no manual lock when aiming away');

    input.buttons.add(2);
    stepFrame();
    input.buttons.delete(2);
    assert.equal(defense.getState().missiles, INITIAL_MISSILES + 3, 'consumes 1 missile on autonomous launch');
    const launchEvt = events.findLast(e => e.type === 'missileLaunch');
    assert.equal(launchEvt?.payload?.locked, true, 'missile auto-acquires target even when aiming away');
    assert.equal(launchEvt?.payload?.autoAcquired, true);

    for (let i = 0; i < 60 * 5.0; i++) {
      stepFrame();
      if (!d0.active) break;
    }
    assert.equal(d0.active, false, 'auto-acquired Perun turns around and destroys Shahed behind turret');

    // 4. Rapidly fire 2 Perun missiles when 2 Shaheds are active -> splits onto distinct targets
    for (const d of defense.drones) {
      d.active = false;
      d.visual.root.visible = false;
    }
    const d1 = defense.drones[0];
    const d2 = defense.drones[1];
    d1.active = true; d1.visual.root.visible = true; d1.falling = false; d1.waypointStep = 1; d1.hp = 3;
    d1.pos.copy(turret.pivot).add(new THREE.Vector3(90, 35, 130));
    d1.vel.set(-12, 0, -8);
    d2.active = true; d2.visual.root.visible = true; d2.falling = false; d2.waypointStep = 1; d2.hp = 3;
    d2.pos.copy(turret.pivot).add(new THREE.Vector3(-110, 42, -90));
    d2.vel.set(14, 0, 10);

    input.yaw = 0;
    input.pitch = 0.25;
    stepFrame();

    input.buttons.add(2);
    stepFrame();
    input.buttons.delete(2);
    for (let i = 0; i < 32; i++) stepFrame(); // wait past 0.45s cooldown
    input.buttons.add(2);
    stepFrame();
    input.buttons.delete(2);

    const activeMissiles = defense.missilesPool.filter(m => m.active);
    assert.equal(activeMissiles.length, 2, '2 Perun missiles in flight');
    assert.notEqual(activeMissiles[0].target, activeMissiles[1].target, 'two Perun missiles split onto distinct Shaheds');

    const killsBeforeSplit = events.filter(e => e.type === 'droneKill' && e.payload.source === 'missile').length;
    let d1Dead = false;
    let d2Dead = false;
    for (let i = 0; i < 60 * 5.0; i++) {
      stepFrame();
      if (!d1.active) d1Dead = true;
      if (!d2.active) d2Dead = true;
      if (d1Dead && d2Dead) break;
    }
    assert.equal(d1Dead, true, 'first Shahed destroyed');
    assert.equal(d2Dead, true, 'second Shahed destroyed');
    const killsAfterSplit = events.filter(e => e.type === 'droneKill' && e.payload.source === 'missile').length;
    assert.ok(killsAfterSplit >= killsBeforeSplit + 2, 'both Perun missiles scored kills');

    // 5. Building occlusion avoidance: place Shahed low behind a neighboring building so direct LOS is blocked
    for (const d of defense.drones) {
      d.active = false;
      d.visual.root.visible = false;
    }
    const blockingBuilding = city.buildings.find((b) => {
      if (b === turret.building || b.height < 25) return false;
      const d = Math.hypot(b.center.x - turret.pivot.x, b.center.z - turret.pivot.z);
      if (d < 35 || d > 180) return false;
      const toB = new THREE.Vector3(b.center.x - turret.pivot.x, 0, b.center.z - turret.pivot.z).normalize();
      const probeTarget = new THREE.Vector3(b.center.x + toB.x * 45, b.height * 0.65, b.center.z + toB.z * 45);
      const rayDir = probeTarget.clone().sub(turret.pivot);
      const rayLen = rayDir.length();
      const hit = world.castRay(new RAPIER.Ray(turret.pivot, rayDir.normalize()), rayLen, true);
      return !!(hit && city.colliderBuildings?.has(hit.collider.handle));
    });
    assert.ok(blockingBuilding, 'found building blocking direct line of sight from turret');
    const toBldg = new THREE.Vector3(blockingBuilding.center.x - turret.pivot.x, 0, blockingBuilding.center.z - turret.pivot.z).normalize();
    const d3 = defense.drones[2];
    d3.active = true; d3.visual.root.visible = true; d3.falling = false; d3.waypointStep = 1; d3.hp = 3;
    d3.pos.set(
      blockingBuilding.center.x + toBldg.x * 45,
      blockingBuilding.height * 0.65,
      blockingBuilding.center.z + toBldg.z * 45,
    );
    d3.vel.set(0, 0, 0);
    const aimToD3 = d3.pos.clone().sub(turret.pivot).normalize();
    input.yaw = Math.atan2(aimToD3.x, aimToD3.z);
    input.pitch = Math.asin(aimToD3.y);
    stepFrame();
    input.buttons.add(2);
    stepFrame();
    input.buttons.delete(2);

    let d3Dead = false;
    for (let i = 0; i < 60 * 5.0; i++) {
      stepFrame();
      if (!d3.active) { d3Dead = true; break; }
    }
    assert.equal(d3Dead, true, 'Perun missile lofts over blocking building and destroys Shahed behind it');

    defense.dispose();
    player.dispose();
    city.dispose();
  } finally {
    globalThis.fetch = oldFetch;
    world.free();
  }
});

test('Mavic quadcopter uses 4-rotor mesh, cannot launch from hand by day, and hand-launches on RMB at night with arm animation and homing kill', async () => {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  const scene = new THREE.Scene();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => data });
  try {
    const city = await createCity({ scene, world, RAPIER, quality: 'low' });
    const input = { keys: new Set(), pressed: new Set(), buttons: new Set(), pointerLocked: false, yaw: 0, pitch: 0.25, zoom: 8, turretMode: false };
    const camera = new THREE.PerspectiveCamera(61, 16 / 9, 0.12, 6000);
    const player = createTraversal({ world, RAPIER, camera, scene, city, input });
    const events = [];
    const messages = [];
    const defense = createDefense({
      scene, city, world, RAPIER, input,
      onEvent: (type, payload) => events.push({ type, payload }),
      onMessage: (msg) => messages.push(msg),
    });

    const visual = defense.missilesPool[0]?.visual;
    assert.ok(visual?.bodyGroup, 'Mavic mesh has bodyGroup');
    assert.equal(visual?.rotors?.length, 4, 'Mavic mesh has 4 quadcopter rotors');
    assert.ok(visual?.led, 'Mavic mesh has status LED');
    assert.equal(visual?.plume, undefined, 'Mavic mesh has no rocket flame plume');

    defense.addJars(JARS_PER_MISSILE * 2);
    assert.equal(defense.getState().missiles, INITIAL_MISSILES + 2);

    let elapsed = 0;
    const stepFrame = () => {
      elapsed += 1 / 60;
      player.update(1 / 60);
      world.step();
      player.afterStep(1 / 60);
      defense.update(1 / 60, player.state, elapsed);
    };

    // 1. Daytime guard: RMB off-turret does not fire Mavic or consume ammo
    assert.equal(defense.getState().canHandLaunch, false);
    input.buttons.add(2);
    stepFrame();
    input.buttons.delete(2);
    stepFrame();
    assert.equal(defense.getState().missiles, INITIAL_MISSILES + 2, 'daytime RMB off-turret does not launch a Shershen');
    assert.equal(events.some(e => e.type === 'missileLaunch'), false);

    // 2. Advance to night wave while remaining off-turret
    defense.triggerNight();
    for (let i = 0; i < 60 * 5.2; i++) stepFrame();
    assert.equal(defense.getState().phase, 'night');
    assert.equal(defense.getState().canHandLaunch, true);

    // Start above the roofs and use a fixed crossing path for the interceptor test.
    player.reset(player.state.position.clone().setY(145));
    for (const d of defense.drones) {
      d.active = false;
      d.visual.root.visible = false;
    }
    const targetDrone = defense.drones[0];
    targetDrone.active = true;
    targetDrone.visual.root.visible = true;
    targetDrone.waypointStep = 1;
    targetDrone.hp = 3;
    targetDrone.pos.copy(player.state.position).add(new THREE.Vector3(25, 42, 120));
    targetDrone.waypoint2.copy(targetDrone.pos).add(new THREE.Vector3(-200, 0, 0));
    targetDrone.speed = 25;
    targetDrone.vel.set(-25, 0, 0);

    input.yaw = 0.2;
    input.pitch = 0.3;
    stepFrame();
    assert.ok(defense.getState().lockedDrone, 'night off-turret seeker locks Shahed in aim cone');
    assert.ok(defense.getState().lockedDrone.dist > 50, 'lockedDrone reports nonzero distance from player');

    const prevRotorAngles = visual.rotors.map(r => r.rotation.y);
    input.buttons.add(2);
    stepFrame();
    input.buttons.delete(2);

    const launchEvt = events.findLast(e => e.type === 'missileLaunch');
    assert.ok(launchEvt, 'emits missileLaunch event on night RMB off-turret');
    assert.equal(launchEvt.payload.fromHand, true, 'marks missileLaunch as fromHand: true');
    assert.equal(defense.getState().missiles, INITIAL_MISSILES + 1, 'consumes 1 Shershen');
    assert.ok(player.state.mavicLaunch && player.state.mavicLaunch.timer > 0.3, 'sets player.state.mavicLaunch animation state');

    // Step a couple of frames and verify flight telemetry + rotor spin
    for (let i = 0; i < 4; i++) stepFrame();
    const stFlight = defense.getState();
    assert.equal(stFlight.activeMavics, 1, 'reports 1 active Mavic for audio modulation');
    assert.ok(Number.isFinite(stFlight.nearestMavicDist) && stFlight.nearestMavicDist < 120);
    assert.ok(stFlight.nearestMavicSpeed > 32, `Mavic accelerates past launch speed (${stFlight.nearestMavicSpeed.toFixed(1)})`);
    assert.ok(Math.abs(visual.rotors[0].rotation.y - prevRotorAngles[0]) > 0.5, 'Mavic rotors spin in flight');
    assert.ok(visual.bodyGroup.rotation.x > 0.15, 'Mavic body pitches forward in quadcopter flight');

    // Continue until Mavic intercepts and destroys the Shahed
    for (let i = 0; i < 60 * 5.0; i++) {
      stepFrame();
      if (!targetDrone.active) break;
    }
    assert.equal(targetDrone.active, false, 'hand-launched Mavic homes onto and destroys moving Shahed');
    for (let i = 0; i < 32 && player.state.mavicLaunch; i++) stepFrame();
    assert.equal(player.state.mavicLaunch, null, 'mavicLaunch timer expires and clears automatically');
    assert.ok(messages.some(m => m.includes('Шершень')), 'displays Ukrainian Shershen status message');

    defense.dispose();
    player.dispose();
    city.dispose();
  } finally {
    globalThis.fetch = oldFetch;
    world.free();
  }
});

test('Shahed crashing into substation, comms tower, or boiler house blows it apart with ruins, Rapier debris, secondary blasts, and shake', async () => {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  const scene = new THREE.Scene();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => data });
  try {
    const city = await createCity({ scene, world, RAPIER, quality: 'low' });
    const input = { keys: new Set(), pressed: new Set(), buttons: new Set(), pointerLocked: false, yaw: 0, pitch: 0, zoom: 8, turretMode: false };
    const camera = new THREE.PerspectiveCamera(61, 16 / 9, 0.12, 6000);
    const player = createTraversal({ world, RAPIER, camera, scene, city, input });
    const events = [];
    const messages = [];
    const defense = createDefense({
      scene, city, world, RAPIER, input,
      onEvent: (type, payload) => events.push({ type, payload }),
      onMessage: (msg) => messages.push(msg),
    });

    let elapsed = 0;
    const stepFrame = () => {
      elapsed += 1 / 60;
      player.update(1 / 60);
      world.step();
      player.afterStep(1 / 60);
      defense.update(1 / 60, player.state, elapsed);
    };

    defense.triggerNight();
    for (let i = 0; i < 60 * 5.2; i++) stepFrame();
    assert.ok(defense.targets.length >= 2, 'defense deploys targets');

    const initialIntact = defense.targets.length;
    assert.equal(defense.getState().intactTargets, initialIntact);
    for (const target of defense.targets) {
      assert.equal(target.maxHp, 1, `${target.kind} target has 1 HP`);
      assert.equal(target.visual.intactGroup.visible, true, `${target.kind} intactGroup initially visible`);
      assert.equal(target.visual.ruinGroup.visible, false, `${target.kind} ruinGroup initially hidden`);
    }

    const bodiesBeforeBlasts = world.bodies.len();

    for (let idx = 0; idx < defense.targets.length; idx++) {
      const target = defense.targets[idx];
      const eventStart = events.length;
      const debrisBefore = defense.targetDebris.length;

      for (const d of defense.drones) {
        d.active = false;
        d.visual.root.visible = false;
      }

      const drone = defense.drones[0];
      const goalOffsetY = target.kind === 'comms' ? 5 : 2;
      const goalPos = target.position.clone().add(new THREE.Vector3(0, goalOffsetY, 0));
      drone.active = true;
      drone.visual.root.visible = true;
      drone.targetRef = target;
      drone.targetKind = 'target';
      drone.waypointStep = 2;
      drone.hp = 3;
      drone.speed = 32;
      drone.pos.copy(goalPos).add(new THREE.Vector3(10, 6, 8));
      drone.vel.copy(goalPos).sub(drone.pos).normalize().multiplyScalar(32);

      // Keep player safely back from target while within blast awareness range
      player.reset(target.position.clone().add(new THREE.Vector3(45, 2, 0)));
      world.step();

      for (let i = 0; i < 90; i++) {
        stepFrame();
        if (!drone.active) break;
      }

      assert.equal(drone.active, false, `Shahed detonates on ${target.kind}`);
      assert.equal(target.destroyed, true, `${target.kind} is immediately destroyed on first Shahed hit`);
      assert.equal(target.hp, 0);
      assert.equal(target.visual.intactGroup.visible, false, `${target.kind} intact structure is hidden`);
      assert.equal(target.visual.ruinGroup.visible, true, `${target.kind} scorched ruins are shown`);
      assert.ok(target.visual.beacon.position.y <= 1.25, `${target.kind} beacon lowers onto ruins instead of floating`);

      const spawnedCount = defense.targetDebris.length - debrisBefore;
      assert.ok(spawnedCount >= 18, `${target.kind} spawns at least 18 flying wreckage chunks (got ${spawnedCount})`);

      const sampleDebris = defense.targetDebris[defense.targetDebris.length - 1];
      assert.ok(sampleDebris.body, `${target.kind} debris has Rapier rigid body`);
      assert.equal(sampleDebris.collider.collisionGroups(), 0x00040001, 'debris uses non-player-tripping collision mask');

      // Step 0.5s for staggered secondary blasts and airborne debris trajectory
      const initialYs = defense.targetDebris.slice(debrisBefore).map(d => d.mesh.position.y);
      for (let i = 0; i < 32; i++) stepFrame();
      const postYs = defense.targetDebris.slice(debrisBefore).map(d => d.mesh.position.y);
      const anyFlew = postYs.some((y, i) => Math.abs(y - initialYs[i]) > 0.35);
      assert.ok(anyFlew, `${target.kind} debris chunks actively launch and move under physics`);

      const recentEvents = events.slice(eventStart);
      const hitEvt = recentEvents.find(e => e.type === 'targetHit' && e.payload.kind === 'target');
      assert.equal(hitEvt?.payload?.destroyed, true, `${target.kind} emits destroyed targetHit event`);

      const targetExplosions = recentEvents.filter(e => e.type === 'explosion' && e.payload.kind === 'target');
      const audibleExplosions = targetExplosions.filter(e => !e.payload.silent);
      assert.ok(targetExplosions.length >= 3, `${target.kind} triggers primary + staggered secondary visual blasts (got ${targetExplosions.length})`);
      assert.equal(audibleExplosions.length, 1, `${target.kind} triggers exactly one explosion sound event`);
      assert.ok(targetExplosions.every(e => e.payload.targetKind === target.kind));
      assert.ok(targetExplosions[0].payload.shake > 0.1, `${target.kind} blast emits camera shake`);

      if (target.kind === 'substation') {
        assert.ok(defense.getState().blackoutFactor > 0.1, 'destroying substation triggers neighborhood blackout');
      }
    }

    assert.equal(defense.getState().intactTargets, 0, 'all targets destroyed');
    const debrisHandles = defense.targetDebris.map(d => d.body.handle);
    assert.ok(debrisHandles.length >= 36, 'all destroyed targets contributed Rapier debris rigid bodies');
    assert.ok(debrisHandles.every(h => world.bodies.get(h)), 'debris rigid bodies exist in Rapier world before disposal');

    defense.dispose();
    assert.equal(defense.targetDebris.length, 0, 'dispose cleans up targetDebris array');
    assert.ok(debrisHandles.every(h => !world.bodies.get(h)), 'dispose removes all target debris rigid bodies from Rapier world');
    player.dispose();
    city.dispose();
    assert.equal(world.bodies.len(), 0, 'city.dispose and player.dispose clean up all remaining Rapier bodies');
    assert.equal(scene.children.length, 0, 'scene has no leaked objects after dispose');
  } finally {
    globalThis.fetch = oldFetch;
    world.free();
  }
});

test('getNightWaveConfig scales Shahed count, speed, cadence, armor, and MegaShahed strength across nights', () => {
  const cfgs = Array.from({ length: 12 }, (_, idx) => getNightWaveConfig(idx + 1));

  assert.deepEqual(cfgs.slice(0, 5).map(c => c.waveTotal), [11, 15, 19, 23, 27]);
  assert.deepEqual(cfgs.map(c => c.megaCount), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 10]);

  for (let i = 1; i < cfgs.length; i++) {
    const prev = cfgs[i - 1];
    const cur = cfgs[i];
    assert.ok(cur.waveTotal >= prev.waveTotal, `night ${cur.wave} keeps or increases the previous night's Shahed count`);
    assert.equal(cur.waveTotal, cur.regularCount + cur.megaCount);
    assert.ok(cur.regularSpeedMin >= prev.regularSpeedMin, `night ${cur.wave} regular speed does not decrease`);
    assert.ok(cur.diveMultiplier >= prev.diveMultiplier, `night ${cur.wave} dive speed does not decrease`);
    assert.ok(cur.maxSimultaneous >= prev.maxSimultaneous, `night ${cur.wave} simultaneous cap does not decrease`);
    assert.ok(cur.spawnIntervalMax <= prev.spawnIntervalMax, `night ${cur.wave} spawn interval tightens`);
    assert.ok(cur.salvoPauseMax <= prev.salvoPauseMax, `night ${cur.wave} salvo pause tightens`);
    assert.ok(cur.megaSpeed < cur.regularSpeedMin, `night ${cur.wave} MegaShahed stays slower than regular drones`);
  }

  assert.equal(cfgs[0].armoredEvery, 0);
  assert.equal(cfgs[1].armoredEvery, 0);
  assert.equal(cfgs[2].armoredEvery, 4);
  assert.equal(cfgs[2].armoredHp, 4);
  assert.equal(cfgs[4].armoredHp, 5);

  assert.equal(cfgs[0].megaHp, 15);
  assert.equal(cfgs[1].megaHp, 15);
  assert.equal(cfgs[2].megaHp, 18);
  assert.equal(cfgs[3].megaHp, 21);
  assert.equal(cfgs[3].megaEscorts, 2);
  assert.equal(cfgs[5].megaEscorts, 3);
});

test('consecutive nights grow the MegaShahed formation to ten alongside armored drones and escorts', async () => {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  const scene = new THREE.Scene();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => data });
  try {
    const city = await createCity({ scene, world, RAPIER, quality: 'low' });
    const input = { keys: new Set(), pressed: new Set(), buttons: new Set(), pointerLocked: false, yaw: 0, pitch: 0.25, zoom: 8, turretMode: false };
    const camera = new THREE.PerspectiveCamera(61, 16 / 9, 0.12, 6000);
    const player = createTraversal({ world, RAPIER, camera, scene, city, input });
    const events = [];
    const messages = [];
    const defense = createDefense({
      scene, city, world, RAPIER, input,
      onEvent: (type, payload) => events.push({ type, payload }),
      onMessage: (msg) => messages.push(msg),
    });

    let elapsed = 0;
    const step = (seconds) => {
      const steps = Math.max(1, Math.round(seconds * 60));
      for (let i = 0; i < steps; i++) {
        elapsed += 1 / 60;
        defense.update(1 / 60, player.state, elapsed);
      }
    };
    const clearSky = () => {
      for (const d of defense.drones) {
        d.active = false;
        d.visual.root.visible = false;
      }
    };
    const startNextNight = () => {
      if (defense.getState().phase === 'clear') {
        defense.triggerNight();
        step(0.1);
      }
      assert.equal(defense.getState().phase, 'day');
      defense.triggerNight();
      step(3.8);
      assert.equal(defense.getState().phase, 'night');
    };

    const waveTotals = [];
    const megaHps = [];

    for (let targetWave = 1; targetWave <= 11; targetWave++) {
      startNextNight();
      const st = defense.getState();
      assert.equal(st.wave, targetWave);
      assert.ok(st.waveTitle.length > 0, `Night ${targetWave} exposes Ukrainian waveTitle`);
      assert.equal(st.nextWaveTotal, getNightWaveConfig(targetWave + 1).waveTotal);
      waveTotals.push(st.waveTotal);

      const cfg = getNightWaveConfig(targetWave);
      const preMegaCount = cfg.regularCount - cfg.megaEscorts;

      let sawArmored = false;
      for (let i = 0; i < preMegaCount; i++) {
        defense.triggerNight();
        if (defense.drones.some(d => d.active && !d.mega && d.armored && d.maxHp === cfg.armoredHp)) {
          sawArmored = true;
        }
        if (targetWave > 4) clearSky();
      }
      if (targetWave < 3) {
        assert.equal(sawArmored, false, `Night ${targetWave} has no armored regular Shaheds yet`);
      } else {
        assert.equal(sawArmored, true, `Night ${targetWave} spawns armored ${cfg.armoredHp}-HP regular Shaheds`);
      }

      // On Night 3, verify a Shershen still one-shots an armored regular Shahed
      if (targetWave === 3) {
        const armoredDrone = defense.drones.find(d => d.active && !d.mega && d.armored);
        assert.ok(armoredDrone, 'armored Shahed active on Night 3');
        assert.equal(armoredDrone.maxHp, 4);
        for (const d of defense.drones) {
          if (d !== armoredDrone) { d.active = false; d.visual.root.visible = false; }
        }
        player.reset(player.state.position.clone().setY(145));
        armoredDrone.waypointStep = 1;
        armoredDrone.pos.copy(player.state.position).add(new THREE.Vector3(0, 22, 95));
        armoredDrone.vel.set(-10, 0, 0);
        input.yaw = 0;
        input.pitch = 0.22;
        defense.addJars(JARS_PER_MISSILE);
        input.buttons.add(2);
        step(0.05);
        input.buttons.delete(2);
        step(2.5);
        assert.equal(armoredDrone.hp, 0, 'Shershen depletes armored Shahed health in one hit');
        if (armoredDrone.falling && armoredDrone.active) step(4);
        assert.equal(armoredDrone.active, false, 'the downed armored Shahed explodes');
      }

      // Clear remaining regular drones (without wiping an already-spawned MegaShahed) so MegaShahed enters
      for (const d of defense.drones) {
        if (!d.mega) {
          d.active = false;
          d.visual.root.visible = false;
        }
      }
      step(0.1);
      const bosses = defense.drones.filter(d => d.active && d.mega);
      assert.equal(bosses.length, Math.min(targetWave, 10), `Night ${targetWave} spawns the formation once preceding drones clear`);
      assert.ok(bosses.every(d => d.hp === cfg.megaHp && d.maxHp === cfg.megaHp));
      megaHps.push(bosses[0].maxHp);

      if (cfg.megaEscorts) {
        step(cfg.megaEscorts * 0.55 + 0.3);
        const escorts = defense.drones.filter(d => d.active && !d.mega);
        assert.equal(escorts.length, cfg.megaEscorts);
        const megaEvt = events.findLast(e => e.type === 'megaShahed');
        assert.equal(megaEvt?.payload?.escorts, cfg.megaEscorts);
      }

      if (targetWave > 1) {
        const { path } = bosses[0].formation;
        const names = ['Подвійна спіраль', 'Трикутник', 'Ромб', 'Хвиля', 'Дві трійки',
          'Пульсуюча спіраль', 'Подвійне колесо', 'Клин', 'Два ряди'];
        const event = events.findLast(e => e.type === 'megaShahed');
        assert.equal(event.payload.formation, names[Math.min(targetWave, 10) - 2]);
        const initialPositions = bosses.map(boss => boss.pos.clone());
        step(1.5);
        const phases = bosses.map((boss, index) => {
          const offset = boss.pos.clone().sub(path.origin);
          assert.ok(Math.abs(offset.dot(path.forward) - (bosses[0].formation.distance - path.trails[index])) < 1e-5);
          assert.ok(Math.abs(offset.dot(path.right)) <= path.pattern.width + 1e-5);
          assert.ok(Math.abs(offset.y) <= path.pattern.height + 1e-5);
          return Math.atan2(offset.y, offset.dot(path.right));
        });
        assert.ok(bosses.some((boss, i) => Math.abs(boss.pos.y - initialPositions[i].y) > 0.25));
        if (targetWave === 2) {
          assert.ok(Math.abs(Math.cos(phases[1] - phases[0]) + 1) < 1e-5);
          assert.ok(bosses.every(boss => Math.abs(boss.vel.length() - cfg.megaSpeed) < 0.01));
        }
      }

      if (targetWave === 2) {
        const { distance, path } = bosses[0].formation;
        step((path.length - distance) / path.axisSpeed + 0.05);
        assert.equal(bosses[0].formation, null, 'the lead boss exits the helix into its attack');
        assert.ok(bosses[1].formation, 'the trailing boss briefly remains in the helix');
        step(0.45);
        assert.ok(bosses.every(d => d.active && d.waypointStep === 2 && !d.formation));
      }

      for (const d of defense.drones) {
        if (d !== bosses.at(-1)) d.active = d.visual.root.visible = false;
      }
      step(0.1);
      assert.equal(defense.getState().phase, 'night', 'all-clear waits for the last boss');
      clearSky();
      step(0.1);
      assert.equal(defense.getState().phase, 'clear', `Night ${targetWave} finishes cleanly into dawn`);
    }

    assert.deepEqual(waveTotals, [11, 15, 19, 23, 27, 31, 35, 39, 43, 47, 50]);
    assert.deepEqual(megaHps, [15, 15, 18, 21, 24, 27, 30, 30, 30, 30, 30]);
    assert.ok(messages.some(m => m.includes('Ніч 2') && m.includes('15')), 'Night 2 toast announces escalated wave count');
    assert.ok(messages.some(m => m.includes('Ніч 4') && m.includes('23')), 'Night 4 toast announces escalated wave count');

    startNextNight();
    defense.triggerNight();
    assert.ok(defense.drones.some(d => d.active && !d.mega));
    defense.triggerNight({ skipToMega: true });
    assert.equal(defense.drones.filter(d => d.active && d.mega).length, 10);
    assert.equal(defense.drones.filter(d => d.active && !d.mega).length, 0);
    const alerts = events.filter(e => e.type === 'megaShahed').length;
    defense.triggerNight({ skipToMega: true });
    assert.equal(events.filter(e => e.type === 'megaShahed').length, alerts);

    defense.dispose();
    player.dispose();
    city.dispose();
  } finally {
    globalThis.fetch = oldFetch;
    world.free();
  }
});
