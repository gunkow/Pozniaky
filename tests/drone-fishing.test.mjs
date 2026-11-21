import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import {
  computeDroneLineWeights,
  computePlayerMass,
  createDefense,
  DRONE_LINE_REACH,
  DRONE_MASS,
} from '../src/defense/index.js';
import { createTraversal } from '../src/player/traversal.js';
import { createHero } from '../src/characters/hero.js';
import { actionHints, crosshairHint } from '../src/ui/hud.js';

await RAPIER.init();
const dt = 1 / 60;

function setup({ scale = 1, wall = false, character = 'lera' } = {}) {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.timestep = dt;
  world.createCollider(RAPIER.ColliderDesc.cuboid(2000, 0.5, 2000).setTranslation(0, -0.5, 0));
  const scene = new THREE.Scene();
  const city = { spawn: new THREE.Vector3(0, 1.05, 0), buildings: [], roads: [], waterAreas: [], anchorPoints: [], colliderBuildings: new Map() };
  if (wall) {
    const collider = world.createCollider(RAPIER.ColliderDesc.cuboid(120, 100, 2).setTranslation(0, 100, 168));
    city.colliderBuildings.set(collider.handle, { id: 'wall-behind-drone' });
    city.anchorPoints.push(new THREE.Vector3(0, 140, 166));
  }
  const input = { yaw: 0, pitch: 0, keys: new Set(), pressed: new Set(), buttons: new Set() };
  const camera = new THREE.PerspectiveCamera(61, 16 / 9, 0.12, 6000);
  const player = createTraversal({ world, RAPIER, camera, scene, city, input, character });
  player.state.targetScale = scale;
  player.reset(new THREE.Vector3(0, 1.05 * scale, 0), { resetGrowth: false });
  camera.position.set(-1.1 * scale, player.state.position.y + 1.45 * scale, -6.5 * scale);
  camera.userData.followActive = true;
  const events = [];
  const defense = createDefense({ scene, world, RAPIER, city, input, onEvent: (type, payload) => events.push({ type, payload }) });
  const drone = defense.drones[0];
  drone.active = true;
  drone.visual.root.visible = true;
  drone.pos.set(0, 65, 160);
  drone.vel.set(14, 0, 0);
  drone.waypoint.set(600, 65, 160);
  drone.waypoint2.set(700, 65, 200);
  const aimAt = (point = drone.pos) => {
    const delta = point.clone().sub(camera.position);
    input.yaw = Math.atan2(delta.x, delta.z);
    input.pitch = Math.atan2(delta.y, Math.hypot(delta.x, delta.z));
  };
  aimAt();
  let elapsed = 0;
  const step = (n = 1) => {
    for (let i = 0; i < n; i++) {
      defense.beforeStep(dt, player, camera);
      player.update(dt);
      world.step();
      player.afterStep(dt);
      defense.update(dt, player.state, elapsed += dt);
      input.pressed.clear();
    }
  };
  world.step();
  return { world, scene, city, input, camera, player, defense, drone, events, aimAt, step,
    dispose() { defense.dispose(); player.dispose(); world.free(); } };
}

test('weight proportion starts at 1:2 (Shahed 2x heavier) and doubles per milked deer', () => {
  assert.equal(DRONE_MASS, 2);
  assert.ok(Math.abs(computePlayerMass(1) - 1) < 1e-6);
  assert.ok(Math.abs(computePlayerMass(1.5) - 2) < 1e-6);
  assert.ok(Math.abs(computePlayerMass(1.5 ** 2) - 4) < 1e-6);
  assert.ok(Math.abs(computePlayerMass(1.5 ** 3) - 8) < 1e-6);

  const w0 = computeDroneLineWeights(1);
  assert.ok(Math.abs(w0.ratio - 0.5) < 1e-6, 'normal player is 2x lighter than Shahed');
  assert.ok(Math.abs(w0.playerShare - 2 / 3) < 1e-6);
  assert.ok(Math.abs(w0.droneShare - 1 / 3) < 1e-6);

  const w1 = computeDroneLineWeights(1.5);
  assert.ok(Math.abs(w1.ratio - 1) < 1e-6, '1 milked deer gives 1:1 equal weight');

  const w2 = computeDroneLineWeights(2.25);
  assert.ok(Math.abs(w2.ratio - 2) < 1e-6, '2 milked deer makes player 2x heavier');
});

test('camera aiming catches a moving Shahed before the wall behind it, with modest aim assist', () => {
  const env = setup({ wall: true });
  try {
    env.input.yaw += 0.025;
    env.step();
    assert.ok(env.player.state.droneAim, 'slightly off-center aim is accepted');
    assert.equal(env.player.state.candidateAnchor, null, 'drone takes priority over rooftop targeting');
    assert.equal(crosshairHint(env.player.state).id, 'droneCatch');
    env.input.buttons.add(0);
    env.step(20);
    assert.equal(env.player.state.droneLine?.phase, 'tow');
    assert.ok(!crosshairHint(env.player.state).label.includes('%'), 'no accumulation progress bar');
    assert.equal(env.player.state.anchor, null);
    assert.equal(env.player.state.fishingAnchor, null);
    assert.equal(env.events.filter(e => e.type === 'droneHook').length, 1);
    assert.ok(actionHints(env.player.state, '', 'lera').some(h => h.id === 'droneReel'));
  } finally { env.dispose(); }
});

test('a near miss casts into empty air and never latches a wall until LMB is released', () => {
  const env = setup({ wall: true });
  try {
    env.input.yaw += 0.13;
    env.input.buttons.add(0);
    env.step();
    assert.equal(env.player.state.droneAim, null);
    assert.equal(env.player.state.droneLine?.phase, 'miss');
    assert.match(crosshairHint(env.player.state).label, /Промах/);
    assert.equal(env.player.state.anchor, null);
    env.input.yaw = -0.42;
    env.step(80);
    assert.equal(env.player.state.droneLine, null, 'empty line finishes retracting');
    assert.equal(env.player.state.anchor, null, 'held button cannot silently switch to a wall');
    assert.equal(env.events.filter(e => e.type === 'droneCast').length, 1);
    env.input.buttons.clear(); env.step();
    env.input.buttons.add(0); env.step();
    assert.ok(env.player.state.anchor, 'ordinary wall grappling still works on a fresh press away from the drone');
    assert.equal(env.defense.getState().totalShotDown, 0);
  } finally { env.dispose(); }
});

test('drone line reaches beyond ordinary fishing range, scales with growth, and respects solid occlusion', () => {
  for (const scale of [1, 4]) {
    const env = setup({ scale });
    try {
      const reach = DRONE_LINE_REACH * Math.sqrt(scale);
      env.drone.pos.set(0, 70, reach - 20);
      env.aimAt(); env.defense.beforeStep(dt, env.player, env.camera);
      assert.ok(env.player.state.droneAim, `scale ${scale}: enlarged line reach`);
      env.drone.pos.z = reach + 60;
      env.aimAt(); env.defense.beforeStep(dt, env.player, env.camera);
      assert.equal(env.player.state.droneAim, null, 'out-of-range target is not captured');
      env.drone.pos.z = 160;
      env.world.createCollider(RAPIER.ColliderDesc.cuboid(40, 100, 2).setTranslation(0, 100, 80));
      env.world.step();
      env.aimAt(); env.defense.beforeStep(dt, env.player, env.camera);
      assert.equal(env.player.state.droneAim, null, 'cannot hook through a wall');
    } finally { env.dispose(); }
  }
});

test('small Lera flies toward the curving Shahed, enters close-range spin, and nearby ground crash knocks her back', () => {
  const env = setup();
  try {
    env.input.buttons.add(0);
    let maxY = 0, maxSpeed = 0, spun = false, spinSteps = 0, fellTimer = false;
    let spinHintSeen = false;
    for (let i = 0; i < 420; i++) {
      env.step();
      maxY = Math.max(maxY, env.player.state.position.y);
      maxSpeed = Math.max(maxSpeed, env.player.state.speed);
      fellTimer ||= env.drone.falling;
      if (env.player.state.droneLine?.spinning) {
        spun = true;
        spinSteps++;
        spinHintSeen ||= crosshairHint(env.player.state)?.label?.includes('Закручує');
      }
      if (!env.drone.active) break;
    }
    assert.ok(maxY > 15, `drone lifts Lera high off the ground (${maxY})`);
    assert.ok(maxSpeed > 18, 'drone and player pull strongly toward each other');
    assert.equal(fellTimer, false, 'no artificial falling timer completes the catch');
    assert.ok(spun && spinSteps >= 45, `close-range airborne spin engages (${spinSteps} steps)`);
    assert.ok(spinHintSeen, 'HUD surfaces close-range spin state');
    assert.equal(env.drone.active, false);
    const kills = env.events.filter(e => e.type === 'droneKill');
    assert.equal(kills.length, 1);
    assert.equal(kills[0].payload.source, 'fishing');
    assert.equal(env.defense.getState().totalShotDown, 1);
    assert.ok(env.player.state.knockbackImpulse, 'explosion right next to the spinning player knocks her back');
    assert.equal(env.player.state.mode, 'knockback');
  } finally { env.dispose(); }
});

test('milked deer increases player weight share, lowering lift and pulling the Shahed down faster', () => {
  const env0 = setup({ scale: 1 });
  const env1 = setup({ scale: 1.5 });
  try {
    env0.input.buttons.add(0);
    env1.input.buttons.add(0);
    let maxY0 = 0, maxY1 = 0, killStep0 = 0, killStep1 = 0;
    for (let i = 1; i <= 420; i++) {
      if (env0.drone.active) { env0.step(); maxY0 = Math.max(maxY0, env0.player.state.position.y); if (!env0.drone.active) killStep0 = i; }
      if (env1.drone.active) { env1.step(); maxY1 = Math.max(maxY1, env1.player.state.position.y); if (!env1.drone.active) killStep1 = i; }
    }
    assert.ok(maxY1 > 8 && maxY1 < maxY0, `1 milked deer lifts lower (${maxY1.toFixed(1)} < ${maxY0.toFixed(1)})`);
    assert.ok(killStep1 > 0 && killStep1 < killStep0, `1 milked deer brings Shahed down faster (${killStep1} < ${killStep0})`);
  } finally { env0.dispose(); env1.dispose(); }
});

test('heavy player (2+ deer) stays planted, curves Shahed down fast without harming target, and avoids distant blast knockback', () => {
  const env = setup({ scale: 2.25 });
  try {
    const protectedObject = { position: env.drone.pos.clone().setY(0), hitRadius: 10, hp: 2, maxHp: 2, destroyed: false };
    env.drone.targetRef = protectedObject;
    env.drone.targetKind = 'target';
    env.input.buttons.add(0);
    env.step(20);
    assert.equal(env.player.state.droneLine?.phase, 'reel');
    const initialY = env.drone.pos.y;
    env.step(55);
    assert.ok(env.drone.pos.y < initialY - 14, 'taut line curves drone downward smoothly');
    assert.ok(env.player.state.position.y < 5, 'heavy player stays planted');
    env.step(180);
    assert.equal(env.defense.getState().totalShotDown, 1);
    assert.equal(protectedObject.hp, 2, 'caught drone cannot complete its attack');
    assert.equal(env.player.state.knockbackImpulse, null, 'distant ground explosion does not knock back');
  } finally { env.dispose(); }
});

test('releasing early keeps flight momentum, releases a live drone, and reset clears the line', () => {
  const env = setup();
  try {
    env.input.buttons.add(0); env.step(65);
    assert.equal(env.player.state.droneLine?.phase, 'tow');
    const velocity = env.player.state.velocity.clone();
    env.input.buttons.clear(); env.step();
    assert.equal(env.player.state.droneLine?.phase, 'retract');
    assert.ok(Math.hypot(env.player.state.velocity.x, env.player.state.velocity.z) > Math.hypot(velocity.x, velocity.z) * 0.9);
    assert.ok(env.drone.active && !env.drone.falling);
    env.defense.resetPlayer(env.player.state);
    env.player.reset();
    assert.equal(env.player.state.droneLine, null);
    assert.equal(env.player.state.droneAim, null);
    assert.equal(env.player.state.droneCastHeld, false);
    assert.equal(env.defense.getState().totalShotDown, 0);
  } finally { env.dispose(); }
});

test('a target destroyed during casting retracts the line without capturing a replacement or a roof', () => {
  const env = setup({ wall: true });
  try {
    env.input.buttons.add(0); env.step(4);
    env.drone.active = false;
    env.step(60);
    assert.equal(env.player.state.droneLine, null);
    assert.equal(env.player.state.anchor, null);
    assert.equal(env.defense.getState().totalShotDown, 0);
  } finally { env.dispose(); }
});

test('Lera braces with both arms under load and an empty cast visibly extends, loops, and retracts', async () => {
  const env = setup();
  const hero = await createHero({ scene: env.scene, character: 'lera' });
  try {
    env.input.buttons.add(0); env.step(30);
    for (let i = 0; i < 20; i++) hero.update(dt, env.player.state);
    const line = env.scene.getObjectByName('FishingLine');
    const spool = hero.root.getObjectByName('ReelSpool');
    assert.ok(line.visible);
    assert.ok(hero.root.getObjectByName('Arm.L').rotation.x < -1, 'free hand braces the loaded rod');
    assert.ok(spool.rotation.x > 1, 'reel turns while struggling');
    assert.ok(hero.root.getObjectByName('Torso').rotation.x > 0.25, 'small fisher is pulled forward');
    env.defense.resetPlayer(env.player.state); env.player.reset(); env.input.buttons.clear(); env.step();
    env.aimAt(); env.input.yaw += 0.13; env.input.buttons.add(0); env.step();
    const lengths = [];
    const segments = line.children[0].geometry.attributes.instanceStart.data.array;
    for (let i = 0; i < 55; i++) {
      env.step(); hero.update(dt, env.player.state);
      if (line.visible) lengths.push(line.getObjectByName('BraidTip').position.distanceTo(hero.getBraidOrigin(new THREE.Vector3())));
      assert.ok(segments.every(Number.isFinite));
    }
    assert.ok(Math.max(...lengths) > 50, 'empty cast travels visibly outward');
    assert.ok(lengths.at(-1) < Math.max(...lengths) * 0.2, 'line returns toward the rod');
    assert.equal(line.visible, false);
  } finally { hero.dispose(); env.dispose(); }
});

test('releasing hooked Shahed preserves carried inertia and delays autopilot course recovery', () => {
  const env = setup({ scale: 1.5 });
  try {
    env.drone.pos.set(0, 95, 160);
    env.drone.vel.set(22, 0, 0);
    env.drone.waypoint.set(600, 95, 160);
    env.aimAt();
    env.input.buttons.add(0);
    env.step(55);
    assert.equal(env.player.state.droneLine?.phase, 'tow');

    // Release line while drone has downward & inward momentum toward player (-Z, -Y)
    env.input.buttons.clear();
    env.step();
    assert.ok(env.drone.inertiaTimer >= 2.0, `inertia window set after release (${env.drone.inertiaTimer.toFixed(2)}s)`);
    const velAtRelease = env.drone.vel.clone();
    const posAtRelease = env.drone.pos.clone();
    assert.ok(velAtRelease.y < -2 && velAtRelease.z < -2, `pulled off course at release (${velAtRelease.toArray().map(v => v.toFixed(1))})`);

    // After 0.75s (45 frames) without line, it must still drift off-course and drop instead of snapping back to +X cruise
    env.step(45);
    assert.ok(env.drone.active, 'remains airborne long enough to observe post-release drift');
    assert.ok(env.drone.pos.z < posAtRelease.z - 4, `inertia continues carrying drone off-course along Z (${env.drone.pos.z.toFixed(1)} < ${posAtRelease.z.toFixed(1)})`);
    assert.ok(env.drone.pos.y < posAtRelease.y - 6, `inertia + lift loss continues dropping drone (${env.drone.pos.y.toFixed(1)} < ${posAtRelease.y.toFixed(1)})`);
    assert.ok(env.drone.vel.x < 16, `autopilot has not snapped back to full +X course (${env.drone.vel.x.toFixed(1)})`);
  } finally { env.dispose(); }
});

test('briefly hooking and releasing a Shahed lets it gradually level out and recover instead of crashing', () => {
  const env = setup({ scale: 1 });
  try {
    env.drone.pos.set(0, 62, 145);
    env.drone.vel.set(16, 0, 0);
    env.drone.waypoint.set(600, 62, 145);
    env.aimAt();
    env.input.buttons.add(0);
    env.step(26); // finish cast (14 frames) + brief ~0.2s tow without rocking

    env.input.buttons.clear();
    env.step();
    assert.ok(env.drone.inertiaTimer > 1.0, `brief tap still applies mild inertia (${env.drone.inertiaTimer.toFixed(2)}s)`);
    assert.ok(env.drone.vel.y < -1, `brief tug dips nose downward (${env.drone.vel.y.toFixed(2)})`);

    // Give autopilot time to fight inertia and level back out
    env.step(270);
    assert.equal(env.drone.active, true, 'lightly-tapped Shahed recovers flight instead of crashing');
    assert.ok(env.drone.pos.y > 45, `levels out at safe altitude (y=${env.drone.pos.y.toFixed(1)})`);
    assert.ok(env.drone.vel.y > -1.5, `vertical velocity levels out (${env.drone.vel.y.toFixed(2)})`);
    assert.equal(env.defense.getState().totalShotDown, 0);
  } finally { env.dispose(); }
});

test('rocking a hooked Shahed destabilizes it on release so it crashes and explodes into ground or a building', () => {
  // Case A: Alternating A/D rocking + release causes airborne Shahed to lose stability and crash into ground
  const envGround = setup({ scale: 1 });
  try {
    envGround.drone.pos.set(0, 62, 145);
    envGround.drone.vel.set(16, 0, 0);
    envGround.drone.waypoint.set(600, 62, 145);
    envGround.aimAt();
    envGround.input.buttons.add(0);
    envGround.step(20); // finish cast -> tow

    for (let cycle = 0; cycle < 4; cycle++) {
      envGround.input.keys.clear();
      envGround.input.keys.add(cycle % 2 === 0 ? 'KeyA' : 'KeyD');
      envGround.input.keys.add('KeyS');
      envGround.step(14);
    }
    const instBeforeRelease = envGround.drone.instability;
    assert.ok(instBeforeRelease > 0.7, `WASD rocking accumulates instability (${instBeforeRelease.toFixed(2)})`);

    // Release line cleanly and verify the destabilized drone crashes into the ground and explodes
    envGround.input.keys.clear();
    envGround.input.buttons.clear();
    envGround.step(240);
    assert.equal(envGround.drone.active, false, 'rocked Shahed crashes into ground after release');
    const kills = envGround.events.filter(e => e.type === 'droneKill');
    assert.equal(kills.length, 1);
    assert.equal(kills[0].payload.source, 'fishing');
    assert.ok(envGround.events.some(e => e.type === 'explosion'), 'emits explosion on ground crash');
  } finally { envGround.dispose(); }

  // Case B: Steering/rocking a hooked Shahed sideways into a building collider and releasing makes it slam & explode
  const envBldg = setup({ scale: 1.5 });
  try {
    const bldgCollider = envBldg.world.createCollider(
      RAPIER.ColliderDesc.cuboid(14, 60, 16).setTranslation(62, 60, 134),
    );
    envBldg.city.colliderBuildings.set(bldgCollider.handle, { id: 'rock-target-building' });
    envBldg.world.step();

    envBldg.drone.pos.set(16, 86, 160);
    envBldg.drone.vel.set(12, 0, 0);
    envBldg.drone.waypoint.set(600, 86, 160);
    envBldg.aimAt();
    envBldg.input.buttons.add(0);
    envBldg.step(20);

    // Rock/steer sideways (+X) and backward (-Z) toward the building beside its path, then release while high above ground
    envBldg.input.keys.add('KeyA');
    envBldg.input.keys.add('KeyS');
    envBldg.step(48);
    envBldg.input.keys.clear();
    envBldg.input.buttons.clear();
    envBldg.step(140);

    assert.equal(envBldg.drone.active, false, 'released Shahed crashes into building collider under inertia');
    assert.ok(envBldg.drone.pos.y > 10, `crashed high on building wall (y=${envBldg.drone.pos.y.toFixed(1)}), not ground`);
    const kills = envBldg.events.filter(e => e.type === 'droneKill');
    assert.equal(kills.length, 1);
    assert.equal(kills[0].payload.source, 'fishing');
    assert.ok(envBldg.events.some(e => e.type === 'explosion'));
  } finally { envBldg.dispose(); }
});

test('any unhooked Shahed colliding with a building or solid object explodes immediately', () => {
  const env = setup();
  try {
    const blastCalls = [];
    env.city.destructibles = {
      applyBlast(pos, radius, strength) {
        blastCalls.push({ pos: pos.clone(), radius, strength });
      },
    };
    const objCollider = env.world.createCollider(
      RAPIER.ColliderDesc.cuboid(6, 40, 6).setTranslation(42, 40, 160),
    );
    env.city.colliderBuildings.set(objCollider.handle, { id: 'solid-object' });
    env.world.step();

    env.drone.pos.set(18, 55, 160);
    env.drone.vel.set(28, 0, 0);
    env.drone.waypoint.set(600, 55, 160);

    env.step(90);
    assert.equal(env.drone.active, false, 'unhooked Shahed explodes on hitting solid object');
    assert.ok(env.drone.pos.x <= 38, `stopped at object wall (x=${env.drone.pos.x.toFixed(1)}) instead of flying through`);
    assert.ok(env.events.some(e => e.type === 'explosion' && e.payload.kind === 'impact'), 'triggers impact explosion');
    assert.equal(blastCalls.length, 1, 'triggers blast impulse against nearby destructibles');
    assert.equal(env.defense.getState().totalShotDown, 0, 'unhooked crash is not credited as a player kill');
  } finally { env.dispose(); }
});

test('all three characters (lera, hero, boxer) hook, tow, spin, and bring down Shaheds equivalently', async () => {
  const specs = [
    { character: 'lera', lineName: 'FishingLine', missWord: 'ліску' },
    { character: 'hero', lineName: 'Braid', missWord: 'косу' },
    { character: 'boxer', lineName: 'Bandage', missWord: 'бинт' },
  ];
  for (const { character, lineName, missWord } of specs) {
    const env = setup({ character });
    const model = await createHero({ scene: env.scene, character });
    try {
      env.defense.beforeStep(dt, env.player, env.camera);
      assert.ok(env.player.state.droneAim, `${character}: acquires Shahed aim at ${DRONE_LINE_REACH}m reach class`);
      assert.equal(crosshairHint(env.player.state).id, 'droneCatch');

      env.input.buttons.add(0);
      let maxY = 0, spun = false, lineShown = false;
      for (let i = 0; i < 420; i++) {
        env.step();
        model.update(dt, env.player.state);
        const lineObj = env.scene.getObjectByName(lineName);
        if (lineObj?.visible) {
          lineShown = true;
          const { instanceStart, position } = lineObj.children[0].geometry.attributes;
          assert.ok((instanceStart?.data.array ?? position.array).every(Number.isFinite));
        }
        maxY = Math.max(maxY, env.player.state.position.y);
        if (env.player.state.droneLine?.spinning) spun = true;
        if (!env.drone.active) break;
      }
      assert.ok(lineShown, `${character}: renders ${lineName} while hooking Shahed`);
      assert.ok(maxY > 15, `${character}: towed airborne toward Shahed (${maxY.toFixed(1)}m)`);
      assert.ok(spun, `${character}: enters close-range spin`);
      assert.equal(env.drone.active, false, `${character}: brings down Shahed`);
      const castEvent = env.events.find(e => e.type === 'droneCast');
      assert.equal(castEvent?.payload?.character, character);
      assert.equal(env.defense.getState().totalShotDown, 1);

      // Verify character-specific miss hint
      env.defense.resetPlayer(env.player.state);
      env.player.reset();
      env.input.buttons.clear();
      env.step();
      env.drone.active = true;
      env.drone.pos.set(0, 65, 160);
      env.aimAt();
      env.input.yaw += 0.13;
      env.input.buttons.add(0);
      env.step();
      assert.equal(env.player.state.droneLine?.phase, 'miss');
      assert.ok(crosshairHint(env.player.state).label.includes(missWord), `${character}: miss hint mentions ${missWord}`);
    } finally {
      model.dispose();
      env.dispose();
    }
  }
});


function mountTramFixture(env) {
  const { camera, city, input, player } = env;
  const seat = new THREE.Vector3(0, 74, 0);
  player.reset(seat.clone().add(new THREE.Vector3(0, 1.05, 0)));
  player.state.mode = 'tram';
  city.skyTram = player.state.tram = {
    seat, heading: 0, velocity: new THREE.Vector3(), anchors: new Map(), group: { visible: false },
    pantograph: seat.clone().add(new THREE.Vector3(0, 2, 0)),
  };
  camera.position.set(-8, 82, -30);
  input.yaw = 0;
  input.pitch = 0;
}

function placeWhipDrone(drone, x, y, z, speed = 0) {
  drone.active = drone.visual.root.visible = true;
  drone.falling = drone.tramThrown = false;
  drone.pos.set(x, y, z);
  drone.vel.set(speed, 0, 0);
  drone.waypoint.set(600, y, z);
  drone.speed = speed;
}

function withRandom(value, fn) {
  const random = Math.random;
  Math.random = () => value;
  try { fn(); } finally { Math.random = random; }
}

test('lethal damage either throws or immediately explodes regular and Mega Shaheds', () => {
  for (const mega of [false, true]) {
    for (const [random, falls] of [[0.499, true], [0.5, false]]) {
      const env = setup();
      try {
        mountTramFixture(env);
        env.drone.active = false;
        const target = mega ? env.defense.drones.find(d => d.mega) : env.drone;
        placeWhipDrone(target, 0, 76, 105);
        target.hp = .01;
        withRandom(random, () => env.step());
        assert.equal(target.hp, 0);
        assert.equal(target.active, falls);
        assert.equal(target.falling, falls);
        assert.equal(target.tramThrown, falls);
        assert.equal(env.events.filter(e => e.type === 'droneKill').length, falls ? 0 : 1);
        if (falls) {
          env.step(180);
          assert.equal(target.active, false);
          assert.equal(env.events.filter(e => e.type === 'droneKill').length, 1);
        }
      } finally { env.dispose(); }
    }
  }
});

test('the tram automatically shocks the nearest visible target for three seconds before throwing', () => {
  const env = setup();
  const { defense, drone, events, step, scene } = env;
  try {
    mountTramFixture(env);
    placeWhipDrone(drone, 105, 76, 0, 22); // Outside the pilot's aim.
    placeWhipDrone(defense.drones[1], 0, 76, 293);
    placeWhipDrone(defense.drones[2], 0, 76, 82);
    env.world.createCollider(RAPIER.ColliderDesc.cuboid(4, 12, 2).setTranslation(0, 76, 44));
    env.world.step();
    step(90);
    assert.ok(Math.abs(drone.hp - 1.5) < 1e-8, 'health drains throughout the contact');
    assert.equal(defense.getState().tramWhip.target.hp, drone.hp);
    step(89);
    assert.ok(defense.getState().tramWhip.target.x >= 105);
    assert.ok(scene.getObjectByName('Трамвай · електрохлист').visible);
    assert.ok(drone.hp > 0 && drone.hp < .02);
    assert.equal(events.filter(e => e.type === 'droneHit').length, 0, 'the arc has separate feedback');
    assert.ok(drone.vel.length() < 1);
    assert.equal(drone.falling, false);
    withRandom(.25, () => step());
    assert.equal(drone.tramThrown, true);
    assert.ok(drone.active && drone.vel.length() > 100 && drone.vel.y < -30);
    assert.equal(defense.getState().tramWhip.target, null);
    assert.equal(actionHints(env.player.state, '', 'lera', defense.getState()).find(h => h.id === 'tram-whip').key, 'Авто');

    const obstacle = drone.pos.clone().addScaledVector(drone.vel, .35);
    env.world.createCollider(RAPIER.ColliderDesc.cuboid(9, 9, 9).setTranslation(...obstacle.toArray()));
    env.world.step();
    step(105);
    const shot = events.filter(e => e.type === 'droneKill' && e.payload.source === 'tram-whip');
    assert.equal(shot.length, 1);
    assert.ok(obstacle.distanceTo(shot[0].payload.pos) < 16);
    assert.equal(drone.active, false);
    assert.equal(scene.getObjectByName('Трамвай · електрохлист').visible, false);
  } finally { env.dispose(); }
});

test('a thrown Shahed can down a second regular drone on impact', () => {
  const env = setup();
  const { defense, drone, events, step } = env;
  try {
    mountTramFixture(env);
    placeWhipDrone(drone, 0, 76, 105);
    withRandom(.25, () => step(180));
    assert.equal(drone.tramThrown, true);
    const second = defense.drones[1];
    const point = drone.pos.clone().addScaledVector(drone.vel, .075);
    placeWhipDrone(second, ...point.toArray());
    withRandom(.75, () => step(12));
    assert.equal(drone.active, false);
    assert.equal(second.active, false);
    assert.deepEqual(events.filter(e => e.type === 'droneKill').map(e => e.payload.source), ['tram-whip', 'tram-chain']);
  } finally { env.dispose(); }
});

test('boost cannot shock beyond reach and damage persists between contacts', () => {
  const env = setup();
  const { defense, drone, events, step, input, player } = env;
  try {
    mountTramFixture(env);
    input.buttons.add(0);
    placeWhipDrone(drone, 0, 76, 293);
    step(15);
    assert.equal(defense.getState().tramWhip.target, null);
    input.buttons.delete(0);
    placeWhipDrone(drone, 0, 76, 105);
    step(90);
    const woundedHp = drone.hp;
    assert.ok(Math.abs(defense.getState().tramWhip.remaining - 1.5) < 1e-8);
    placeWhipDrone(drone, 0, 76, 293);
    step();
    assert.equal(drone.hp, woundedHp);
    assert.equal(defense.getState().tramWhip.target, null);
    placeWhipDrone(drone, 0, 76, 105);
    step(60);
    assert.ok(Math.abs(defense.getState().tramWhip.remaining - .5) < 1e-8);
    assert.ok(Math.abs(drone.hp - .5) < 1e-8);
    player.interactTram();
    step(180);
    assert.equal(defense.getState().tramWhip.target, null);
    assert.equal(drone.tramThrown, false);
    assert.equal(events.filter(e => e.type === 'tramWhip' && e.payload.phase === 'hook').length, 2);
  } finally { env.dispose(); }
});

test('the heavy Mega Shahed takes 15 seconds of electricity at full health', () => {
  const env = setup();
  const { defense, drone, step, player, input, aimAt } = env;
  try {
    drone.active = false;
    const mega = defense.drones.find(d => d.mega);
    placeWhipDrone(mega, 0, 76, 105, 17);
    aimAt(mega.pos);
    input.buttons.add(0);
    step(30);
    const line = player.state.droneLine;
    assert.equal(line.phase, 'tow');
    assert.equal(line.weights.droneMass, DRONE_MASS * 5);
    assert.ok(line.weights.droneShare < .1);
    assert.ok(mega.vel.length() > 14, 'a normal hero barely slows the boss');

    mountTramFixture(env);
    input.buttons.delete(0);
    placeWhipDrone(mega, 0, 76, 105);
    assert.equal(mega.maxHp, drone.maxHp * 5);
    for (let seconds = 1; seconds < 15; seconds++) {
      step(60);
      assert.ok(Math.abs(mega.hp - (15 - seconds)) < 1e-8);
      assert.equal(mega.falling, false);
    }
    step(59);
    assert.ok(mega.hp > 0 && mega.hp < .02);
    withRandom(.25, () => step());
    assert.equal(mega.hp, 0);
    assert.ok(mega.tramThrown && mega.vel.length() > 100);
  } finally { env.dispose(); }
});

test('Night 1 spawns one slower red boss and the fifth Mavic drops it into a large water blast before all-clear', () => {
  const env = setup();
  const { defense, drone, city, input, player, events } = env;
  const update = (seconds, state) => {
    for (let t = 0; t < seconds; t += .05) defense.update(.05, state);
  };
  const state = { position: player.state.position.clone().set(0, 25, 0), scale: 1 };
  const splashes = [];
  try {
    drone.active = false;
    defense.triggerNight();
    update(3.6, state);
    assert.equal(defense.getState().phase, 'night');
    function spawnBosses() {
      const cfg = defense.getState().waveConfig;
      const normal = cfg.regularCount - cfg.megaEscorts;
      for (let i = 0; i < normal; i++) defense.triggerNight();
      defense.triggerNight();
      assert.ok(!defense.drones.some(d => d.active && d.mega), 'boss waits for the other drones');
      const normalDrone = defense.drones.find(d => d.active);
      for (const d of defense.drones) d.active = d.visual.root.visible = false;
      update(1, state);
      const bosses = defense.drones.filter(d => d.active && d.mega);
      assert.equal(bosses.length, cfg.megaCount);
      for (const boss of bosses) {
        assert.equal(boss.visual.root.name, 'Червоний Мегашахед');
        assert.equal(boss.hp, cfg.megaHp);
        assert.ok(boss.speed < normalDrone.speed);
      }
      return bosses;
    }

    const [boss] = spawnBosses();
    for (let i = 0; i < 20; i++) defense.triggerNight();
    assert.deepEqual(defense.drones.filter(d => d.active), [boss]);
    placeWhipDrone(boss, 0, 27, 40);
    city.waterAreas.push({ points: [[-80, 8], [80, 8], [80, 90], [-80, 90]] });
    city.splashes = { emitBlast: splash => splashes.push(splash) };
    assert.equal(defense.getState().missiles, 1, 'starts with 1 drone in inventory');
    defense.addJars(15);
    assert.equal(defense.getState().missiles, 6);
    for (const hp of [12, 9, 6, 3, 0]) {
      input.buttons.add(2);
      update(.05, state);
      input.buttons.delete(2);
      withRandom(.25, () => update(.95, state));
      assert.equal(boss.hp, hp);
    }
    assert.equal(defense.getState().missiles, 1, '5 interceptor drones spent on red boss');
    assert.ok(boss.falling && boss.active, 'lethal damage starts the crash');
    assert.equal(defense.getState().phase, 'night');
    update(2, state);
    assert.equal(boss.active, false);
    assert.equal(defense.getState().missiles, 3, 'downing the red MegaShahed awards +2 drones');
    assert.equal(events.findLast(e => e.type === 'droneKill')?.payload?.missilesEarned, 2);
    assert.equal(defense.getState().phase, 'clear');
    assert.equal(events.filter(e => e.type === 'allClear').length, 1);
    assert.ok(events.some(e => e.type === 'explosion' && e.payload.kind === 'mega' && e.payload.shake > 1));
    assert.ok(splashes.some(splash => splash.scale > 2.8), JSON.stringify({ splashes, pos: boss.pos.toArray() }));

    defense.triggerNight();
    update(.05, state);
    defense.triggerNight();
    update(3.6, state);
    const bosses = spawnBosses();
    assert.equal(bosses[0], boss, 'the next wave reuses the lead boss at full health');
    assert.deepEqual(events.filter(e => e.type === 'megaShahed').map(e => [e.payload.wave, e.payload.count]), [[1, 1], [2, 2]]);
  } finally { env.dispose(); }
});
