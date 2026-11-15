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
  selectTurretSites,
  selectDefenseTargets,
  segmentSphereHit,
  computeLeadPoint,
  MUZZLE_SPEED,
  BULLET_GRAVITY,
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

test('night alarm, turret mount, firing, overheat, RMB zoom, and disposal work end-to-end', async () => {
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

    // Zoom with RMB and fire until overheat
    input.buttons.add(2);
    input.buttons.add(0);
    input.pitch = 0.75;
    for (let i = 0; i < 60 * 2.5; i++) {
      elapsed += 1 / 60;
      player.update(1 / 60);
      world.step();
      player.afterStep(1 / 60);
      defense.update(1 / 60, player.state, elapsed);
      follow.update(1 / 60, player);
    }
    assert.ok(camera.fov < 36, `RMB zoom narrows turret FOV, got ${camera.fov}`);
    assert.ok(events.some(e => e.type === 'shot'), 'turret fired rounds');
    assert.ok(events.some(e => e.type === 'overheat'), 'sustained fire triggers overheat');

    // Dismount turret cleanly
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
      const input = { yaw: 0.4, pitch: 0.3, zoom: 8, buttons: new Set() };
      const follow = createFollowCamera(camera, world, RAPIER, input);
      const baseY = 77.5;
      const pivot = new THREE.Vector3(0, baseY + 1.32, 0);
      const turret = { pivot, seat: pivot, baseY, recoil: 0 };
      for (const aiming of [false, true]) {
        if (aiming) input.buttons.add(2); else input.buttons.delete(2);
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
    assert.ok(events.some(e => e.type === 'droneHit'), 'emits droneHit event on bullet impact');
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
