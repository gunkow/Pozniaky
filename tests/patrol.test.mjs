import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createPatrol } from '../src/life/patrol.js';
import { createDeer } from '../src/life/deer.js';
import { createLife } from '../src/life/index.js';
import { createTraversal } from '../src/player/traversal.js';

await RAPIER.init();
const dt = 1 / 60;

function street(t, { withBuilding = false } = {}) {
  const scene = new THREE.Scene(), world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.timestep = dt;
  world.createCollider(RAPIER.ColliderDesc.cuboid(250, .2, 250).setTranslation(0, -.2, 0));
  const colliderBuildings = new Map();
  const anchorPoints = [];
  if (withBuilding) {
    // Place a building beside the street (z = -24, height 22m) so LMB tether can latch from street grabs.
    const bCol = world.createCollider(RAPIER.ColliderDesc.cuboid(18, 11, 8).setTranslation(0, 11, -24));
    colliderBuildings.set(bCol.handle, { id: 'test-bldg', height: 22 });
    anchorPoints.push(new THREE.Vector3(0, 20, -16));
  }
  const city = { spawn: new THREE.Vector3(0, 1.05, 0), colliderBuildings, buildings: [], waterAreas: [],
    anchorPoints, roads: [{ width: 7, points: [[-80, 0], [80, 0]] }] };
  const input = { keys: new Set(), pressed: new Set(), buttons: new Set(), yaw: 0, pitch: 0 };
  const player = createTraversal({ world, RAPIER, city, input });
  let seizures = 0;
  const patrol = createPatrol({ scene, city, world, RAPIER, confiscate: () => { seizures++; return 2; }, onMessage() {} });
  world.step(); player.afterStep();
  t.after(() => { patrol.dispose(); player.dispose(); world.free(); });
  function step(daytime = true) {
    if (!patrol.step(dt, player, daytime)) player.update(dt);
    world.step(); player.afterStep(dt); input.pressed.clear();
  }
  function until(phase, maxSeconds = 12) {
    for (let i = 0; i < maxSeconds / dt && patrol.state.phase !== phase; i++) step();
    assert.equal(patrol.state.phase, phase);
  }
  return { scene, world, player, input, patrol, state: patrol.state, step, until, seizures: () => seizures };
}

test('both officers chase, physically escort to the rear doors and confiscate once on arrival', t => {
  const g = street(t);
  g.until('watch');
  assert.equal(g.scene.getObjectsByProperty('name', 'Бус ТЦК').length, 1);
  assert.equal(g.state.officers.length, 2);
  const start = g.state.officers.map(p => p.clone());
  g.until('drag');
  assert.equal(g.player.state.mode, 'dragged');
  assert.ok(start.every((p, i) => p.distanceTo(g.state.officers[i]) > 15));
  const grab = g.player.state.position.clone();
  g.input.keys.add('Space');
  for (let i = 0; i < 120; i++) g.step();
  assert.equal(g.player.state.mode, 'dragged');
  assert.ok(grab.distanceTo(g.player.state.position) > 2);
  assert.ok(g.state.officers.every(p => p.distanceTo(g.player.state.position) < 1.3));
  assert.equal(g.seizures(), 0);
  g.until('rest');
  const p = g.player.state.position;
  assert.ok(Math.hypot(p.x - g.state.door.x, p.z - g.state.door.z) < .5);
  for (let i = 0; i < 120; i++) g.step();
  assert.equal(g.seizures(), 1);
});

test('checkFirstGrab triggers once on the first patrol grab and stays false on later grabs', t => {
  const g = street(t);
  g.until('watch');
  assert.equal(g.patrol.checkFirstGrab(), false);
  g.until('latch');
  assert.equal(g.patrol.checkFirstGrab(), true);
  assert.equal(g.patrol.checkFirstGrab(), false);
  g.patrol.reset();
  g.until('watch');
  g.until('latch');
  assert.equal(g.patrol.checkFirstGrab(), false);
});

test('officers pace near a tiny hero, watch her head, and can grab again at normal height', t => {
  const g = street(t);
  const s = g.player.state;
  s.targetScale = .15;
  g.until('chase');
  for (let i = 0; i < 8 / dt; i++) g.step();
  const patrol = g.scene.getObjectByName('Денний патруль');
  const eyes = patrol.getObjectByName('Pedestrian eyes');
  assert.equal(patrol.getObjectByName('Patrol facial details').count, 14);
  const before = g.state.officers.map(p => p.clone());
  const matrix = new THREE.Matrix4();
  const faceTarget = s.position.clone();
  faceTarget.y += 1.8 * s.scale - s.halfHeight;
  for (let i = 0; i < 2; i++) {
    assert.ok(before[i].distanceTo(s.position) < 3.5);
    eyes.getMatrixAt(i * 2, matrix);
    const eye = new THREE.Vector3().setFromMatrixPosition(matrix);
    const forward = new THREE.Vector3().setFromMatrixColumn(matrix, 2).normalize();
    assert.ok(forward.y < -.35);
    assert.ok(forward.dot(faceTarget.clone().sub(eye).normalize()) > .95);
  }
  for (let i = 0; i < 1.25 / dt; i++) {
    g.step();
    assert.equal(g.state.phase, 'chase');
    assert.equal(s.patrolLegSide, 0);
    assert.equal(s.grabbed, false);
  }
  assert.ok(g.state.officers.every((p, i) => p.distanceTo(before[i]) > .35));
  assert.equal(g.seizures(), 0);
  s.targetScale = 1;
  g.until('latch');
  assert.equal(s.scale, 1);
  s.targetScale = .8;
  g.step();
  g.step();
  assert.equal(g.state.phase, 'chase');
  assert.equal(s.patrolLegSide, 0);
});

test('LMB tether from grab runs a multi-cycle back-and-forth tug-of-war before snapping and scattering both officers', t => {
  const g = street(t, { withBuilding: true });
  g.until('drag');
  // Look away from the building: grab fallback still finds nearest building anchor
  g.input.yaw = 0;
  g.input.pitch = 0.4;
  g.input.buttons.add(0);
  g.step();
  assert.ok(g.player.state.anchor, 'LMB attaches to nearby building straight out of TCC grab');
  const anchor = g.player.state.anchor.clone();
  assert.equal(g.state.phase, 'drag', 'initially remains tethered while starting to drag officers');
  assert.equal(g.state.tethered, true);
  assert.ok(g.patrol.snapshot().every(o => o.mode === 'fall' && o.ragdoll), 'both officers enter ragdoll when yanked by tether');

  // Track forward surges toward the anchor and officer counter-yanks away from the anchor.
  let surgedForward = 0, yankedBack = 0, reversals = 0, lastDir = 0;
  const stepTug = () => {
    const before = anchor.distanceTo(g.player.state.position);
    g.step();
    const delta = before - anchor.distanceTo(g.player.state.position);
    if (delta > 0.02) surgedForward += delta;
    else if (delta < -0.02) yankedBack += -delta;
    const dir = Math.abs(delta) > 0.02 ? Math.sign(delta) : lastDir;
    if (lastDir && dir && dir !== lastDir) reversals++;
    if (dir) lastDir = dir;
  };

  // Past 2.0s (120 ticks), grip must still hold while tug-of-war oscillates forward and back.
  for (let i = 0; i < 120; i++) stepTug();
  assert.equal(g.state.phase, 'drag', 'grip holds well past 2.0s during tug-of-war');
  assert.equal(g.player.state.grabbed, true);
  assert.ok(surgedForward > 3 && yankedBack > 2 && reversals >= 4,
    `tether pulls forward (${surgedForward.toFixed(2)}m) and officers yank back (${yankedBack.toFixed(2)}m) across ${reversals} reversals`);
  assert.ok(g.state.tetherAir >= 0.45 && g.state.tetherAir < 0.85, `tether tension builds gradually (${g.state.tetherAir.toFixed(2)})`);
  assert.ok(g.state.officers.every(p => p.distanceTo(g.player.state.position) < 5.2), 'dragged ragdoll officers stay in the tug-of-war');

  // Continue past ~3.1s -> grip finally snaps and scatters both officers outward
  for (let i = 0; i < 100 && g.state.phase === 'drag'; i++) stepTug();
  assert.equal(g.state.phase, 'rest', 'grip breaks once sustained tug-of-war reaches full tension');
  assert.equal(g.player.state.grabbed, false);
  assert.equal(g.seizures(), 0);
  assert.ok(g.patrol.snapshot().every(o => o.mode === 'fall' && o.ragdoll), 'both officers remain scattered in ragdoll');

  const [o0, o1] = g.patrol.snapshot();
  const sepBefore = Math.hypot(o0.position[0] - o1.position[0], o0.position[2] - o1.position[2]);
  for (let i = 0; i < 20; i++) g.step();
  const [n0, n1] = g.patrol.snapshot();
  const sepAfter = Math.hypot(n0.position[0] - n1.position[0], n0.position[2] - n1.position[2]);
  assert.ok(sepAfter > sepBefore + 1.0, `scattered officers fly apart (sep ${sepBefore.toFixed(2)} -> ${sepAfter.toFixed(2)})`);

  // Releasing LMB early (~1.2s) no longer snaps the grip for free
  const gEarly = street(t, { withBuilding: true });
  gEarly.until('drag');
  gEarly.input.buttons.add(0);
  for (let i = 0; i < 72; i++) gEarly.step();
  assert.equal(gEarly.state.phase, 'drag');
  gEarly.input.buttons.clear();
  gEarly.step();
  assert.equal(gEarly.state.phase, 'drag', 'releasing LMB early drops player back into escort instead of breaking free');
  assert.equal(gEarly.player.state.grabbed, true);
});

test('WASD + Space tugs from grab build struggle and break grip while scattering officers in opposite directions', t => {
  const g = street(t);
  g.until('drag');
  g.input.yaw = 0;
  g.input.keys.add('KeyW');
  g.input.pressed.add('Space');
  g.step();
  assert.equal(g.state.phase, 'drag');
  assert.ok(g.state.struggle > 0.3, 'HUD state receives struggle progress after first tug');

  for (let i = 0; i < 10; i++) g.step();
  g.input.pressed.add('Space');
  g.step();
  assert.equal(g.state.phase, 'drag');
  assert.ok(g.state.struggle > 0.65, 'second tug builds struggle further even while hopping');

  for (let i = 0; i < 10; i++) g.step();
  g.input.pressed.add('Space');
  g.step();
  assert.equal(g.state.phase, 'rest');
  assert.equal(g.player.state.grabbed, false);
  assert.equal(g.seizures(), 0);
  assert.ok(g.player.state.speed > 10, 'player shoves free with momentum');
  const [o0, o1] = g.patrol.snapshot();
  assert.equal(o0.mode, 'fall');
  assert.equal(o1.mode, 'fall');
  assert.ok(o0.ragdoll && o1.ragdoll, 'both officers switch to ragdoll');
  // Forward is +Z (yaw = 0), so opposite lateral scatter is along X (o0.vx vs o1.vx have opposite signs)
  assert.ok(o0.velocity[0] * o1.velocity[0] < -10, `officers scatter in opposite directions (${o0.velocity[0].toFixed(1)} vs ${o1.velocity[0].toFixed(1)})`);
});

test('WASD resistance slows patrol drag speed', t => {
  const g1 = street(t);
  g1.until('drag');
  const p1Start = g1.player.state.position.clone();
  for (let i = 0; i < 60; i++) g1.step();
  const passiveDist = p1Start.distanceTo(g1.player.state.position);

  const g2 = street(t);
  g2.until('drag');
  const p2Start = g2.player.state.position.clone();
  // Pull opposite to patrol drag heading
  const h = g2.player.state.heading;
  g2.input.yaw = h;
  g2.input.keys.add('KeyS');
  for (let i = 0; i < 60; i++) {
    g2.input.yaw = g2.player.state.heading;
    g2.step();
  }
  const resistDist = p2Start.distanceTo(g2.player.state.position);
  assert.ok(resistDist < passiveDist * 0.65, `WASD resistance slows drag (${resistDist.toFixed(2)} vs passive ${passiveDist.toFixed(2)})`);
});

test('high-speed aerial impact into chasing patrol knocks officers into ragdoll instead of grabbing', t => {
  const g = street(t);
  g.until('chase');
  // Advance until officers are ~5m away
  for (let i = 0; i < 120 && g.state.distance > 5; i++) g.step();
  const [oPos] = g.state.officers;
  const pPos = g.player.state.position;
  const dx = oPos.x - pPos.x, dz = oPos.z - pPos.z, len = Math.hypot(dx, dz) || 1;
  g.player.body.setTranslation({ x: pPos.x, y: 2.2, z: pPos.z }, true);
  g.player.body.setLinvel({ x: (dx / len) * 22, y: 2.5, z: (dz / len) * 22 }, true);
  for (let i = 0; i < 25 && g.state.phase !== 'rest'; i++) g.step();
  assert.equal(g.state.phase, 'rest', 'aerial collision knocks patrol down instead of getting grabbed');
  assert.ok(g.patrol.snapshot().some(o => o.mode === 'fall' && o.ragdoll));
});

test('patrol recovers quickly after scatter and resumes chasing without a long pause', t => {
  const g = street(t);
  g.until('drag');
  g.input.yaw = 0;
  g.input.keys.add('KeyW');
  for (let tug = 0; tug < 3; tug++) {
    g.input.pressed.add('Space');
    g.step();
    if (g.state.phase === 'rest') break;
    for (let i = 0; i < 9; i++) g.step();
  }
  g.input.keys.clear();
  assert.equal(g.state.phase, 'rest');

  // Stand still on the street a bit away from the van and wait up to 5s (previously took ~21s).
  g.until('chase', 5.5);
  assert.equal(g.state.phase, 'chase');
});

test('capture at the door gives time to recover and night releases the player', t => {
  const g = street(t);
  g.until('watch');
  const { x, z } = g.state.door;
  g.player.reset(new THREE.Vector3(x, 1.05, z));
  g.until('drag');
  for (let i = 0; i < 6 / dt; i++) g.step();
  assert.equal(g.state.phase, 'drag');
  g.step(false);
  assert.equal(g.state.phase, 'off'); assert.equal(g.seizures(), 0);
  assert.notEqual(g.player.state.mode, 'dragged');
  assert.equal(g.scene.getObjectByName('Денний патруль').visible, false);
  g.until('watch');
  assert.equal(g.scene.getObjectsByProperty('name', 'Бус ТЦК').length, 1);
});

test('street patrol cannot grab a rooftop player or drag through a wall', t => {
  const g = street(t);
  g.until('watch');
  const { x, z } = g.state.door;
  g.world.createCollider(RAPIER.ColliderDesc.cuboid(.55, 3, 3).setTranslation(x / 2, 3, z / 2));
  g.player.reset(new THREE.Vector3(0, 9, 0));
  const roof = g.world.createCollider(RAPIER.ColliderDesc.cuboid(1, .2, 1).setTranslation(0, 7.7, 0));
  for (let i = 0; i < 240; i++) g.step();
  assert.equal(g.state.phase, 'watch');
  g.world.removeCollider(roof, true); g.player.reset(new THREE.Vector3(0, 1.05, 0));
  g.until('drag');
  for (let i = 0; i < 14 / dt && g.state.phase === 'drag'; i++) {
    g.step();
    const p = g.player.state.position;
    assert.ok(Math.abs(p.x - x / 2) > .8 || Math.abs(p.z - z / 2) > 3.15);
  }
  assert.equal(g.seizures(), 1, 'escort reached the door via the detour');
});

test('officers trade pace independently in a turning chase and both physically reach the player to escort', t => {
  const g = street(t);
  g.until('chase');
  g.input.keys.add('KeyW');
  let grabbed = false, firstSurged = false, secondSurged = false, split = false, latchedAt = null;
  for (let i = 0; i < 600; i++) {
    g.input.yaw += 0.05;
    if (i > 120) g.input.keys.clear();
    const prevOfficers = g.state.officers.map(p => p.clone());
    g.step();
    if (g.state.phase === 'chase') {
      const [a, b] = g.patrol.snapshot().map(o => Math.hypot(o.velocity[0], o.velocity[2]));
      firstSurged ||= a > b + 3;
      secondSurged ||= b > a + 3;
      split ||= g.state.officers[0].distanceTo(g.state.officers[1]) > 2.4;
    }
    if (g.state.phase === 'latch') latchedAt ??= i;
    if (g.state.phase === 'drag') {
      const p = g.player.state.position;
      const dists = prevOfficers.map(o => Math.hypot(o.x - p.x, o.z - p.z));
      assert.ok(dists.every(d => d < 1.9), `both officers must reach player before grab (${dists.map(d => d.toFixed(2)).join(', ')})`);
      assert.ok(latchedAt !== null && (i - latchedAt) * dt >= .8, 'first contact gives time to react');
      grabbed = true;
      break;
    }
  }
  assert.ok(grabbed, 'patrol eventually catches player once player stops');
  assert.ok(firstSurged && secondSurged && split, 'officers do not move as a fixed formation');
});

test('the first officer halves running speed and can be shaken off with a jump before the partner grabs', t => {
  const g = street(t);
  g.until('latch');
  g.input.keys.add('KeyW');
  for (let i = 0; i < 15; i++) g.step();
  assert.equal(g.state.phase, 'latch');
  assert.equal(g.player.state.grabbed, false);
  assert.ok(Math.abs(g.player.state.velocity.z - 9) < .5);

  g.input.pressed.add('Space');
  g.step();
  g.step();
  assert.equal(g.state.phase, 'rest');
  assert.equal(g.player.state.patrolLegSide, 0);
  assert.equal(g.patrol.snapshot().filter(o => o.ragdoll).length, 1);
  assert.ok(g.player.state.velocity.y > 4);
});

test('a roof tether and nightfall each release the first officer before an escort', t => {
  const g = street(t, { withBuilding: true });
  g.until('latch');
  g.input.buttons.add(0);
  g.step();
  g.step();
  assert.ok(g.player.state.anchor);
  assert.equal(g.state.phase, 'rest');
  assert.equal(g.player.state.patrolLegSide, 0);
  assert.equal(g.seizures(), 0);

  g.input.buttons.clear();
  g.player.reset(new THREE.Vector3(0, 1.05, 0));
  g.until('latch');
  g.step(false);
  assert.equal(g.state.phase, 'off');
  assert.equal(g.player.state.patrolLegSide, 0);
});

test('the leg hold expires if the second officer is cut off', t => {
  const g = street(t);
  g.until('latch');
  g.world.createCollider(RAPIER.ColliderDesc.cuboid(30, 1.5, .05).setTranslation(0, 1.5, 1.04));
  for (let i = 0; i < 2.6 / dt; i++) g.step();
  assert.equal(g.state.phase, 'latch');
  g.until('rest', .4);
  assert.equal(g.player.state.patrolLegSide, 0);
  assert.equal(g.seizures(), 0);
});

test('walking away on one leg or hugging a wall does not shake off the first officer before the partner catches up', t => {
  for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const g = street(t);
    g.until('latch');
    g.input.yaw = yaw;
    g.input.keys.add('KeyW');
    g.until('drag', 3);
    assert.equal(g.player.state.mode, 'dragged');
  }

  const g = street(t);
  g.world.createCollider(RAPIER.ColliderDesc.cuboid(30, 4, 1).setTranslation(0, 4, -1.4));
  g.until('latch');
  const partner = g.state.officers[g.player.state.patrolLegSide > 0 ? 0 : 1];
  partner.set(g.player.state.position.x - 22, partner.y, 1.2);
  g.input.yaw = Math.PI / 2;
  g.input.keys.add('KeyW');
  for (let i = 0; i < 3 / dt; i++) g.step();
  assert.equal(g.state.phase, 'latch', 'first officer stays on the leg past 2.8s while partner is actively closing');
  g.until('drag', 2.5);
  assert.equal(g.player.state.mode, 'dragged');
});

test('after breaking free and recovering, patrol must physically walk up to player before grabbing again', t => {
  const g = street(t);
  g.until('drag');
  g.input.yaw = 0;
  g.input.keys.add('KeyW');
  for (let tug = 0; tug < 3; tug++) {
    g.input.pressed.add('Space');
    g.step();
    if (g.state.phase === 'rest') break;
    for (let i = 0; i < 9; i++) g.step();
  }
  g.input.keys.clear();
  assert.equal(g.state.phase, 'rest');

  let regrabbed = false;
  for (let i = 0; i < 600; i++) {
    const prevOfficers = g.state.officers.map(p => p.clone());
    g.step();
    if (g.state.phase === 'drag') {
      const p = g.player.state.position;
      const dists = prevOfficers.map(o => Math.hypot(o.x - p.x, o.z - p.z));
      assert.ok(dists.every(d => d < 1.9), `both officers must physically reach player after recovery (${dists.map(d => d.toFixed(2)).join(', ')})`);
      regrabbed = true;
      break;
    }
  }
  assert.ok(regrabbed, 'recovered patrol chases and grabs again');
});

test('respawning patrol after reset places officers cleanly at the new van door', t => {
  const g = street(t);
  g.until('drag');
  g.patrol.reset();
  assert.equal(g.state.phase, 'off');
  g.player.reset(new THREE.Vector3(10, 1.05, 0));
  g.until('watch');
  const distsToDoor = g.state.officers.map(o => Math.hypot(o.x - g.state.door.x, o.z - g.state.door.z));
  assert.ok(distsToDoor.every(d => d < 1.2), `respawned officers start at van door (${distsToDoor.map(d => d.toFixed(2)).join(', ')})`);
});

test('patrol waits nearby without interrupting once deer milking reaches half progress, then resumes after', t => {
  const g = street(t);
  const deer = createDeer({
    group: g.scene,
    city: {
      spawn: new THREE.Vector3(0, 1.05, 0),
      waterAreas: [{ id: 'pond', points: [[-30, -30], [-10, -30], [-10, -10], [-30, -10]] }],
    },
  });
  t.after(() => deer.dispose());

  // Place player beside the deer so milking can start while patrol approaches
  const deerPos = deer.snapshot().position;
  g.player.reset(new THREE.Vector3(deerPos[0] + 1.5, 1.05, deerPos[2]));
  g.world.step();
  g.player.afterStep();

  // Let patrol spawn and begin chasing before milking starts
  g.until('chase', 5);
  assert.equal(deer.interact(g.player.state), true, 'starts milking the deer');
  let elapsed = 0;

  // Step both patrol and deer together; patrol arrives after 50% milking progress and waits until finished
  let sawHalfMilking = false;
  let sawWaiting = false;
  for (let i = 0; i < 240 && g.player.state.milking; i++) {
    elapsed += dt;
    g.step();
    deer.update(dt, g.player.state, elapsed);
    if (g.player.state.milking?.progress >= 0.5) sawHalfMilking = true;
    assert.equal(g.player.state.grabbed, false, 'patrol must not interrupt milking past half progress');
    assert.notEqual(g.state.phase, 'drag', 'patrol stays out of drag while waiting for milking');
    if (g.state.waiting) {
      assert.ok(sawHalfMilking, 'patrol only waits once milking reached 50%');
      sawWaiting = true;
    }
  }
  assert.ok(sawHalfMilking, 'milking passed 50%');
  assert.ok(sawWaiting, 'patrol enters waiting state beside the milking player');
  assert.equal(g.player.state.milking, null, 'milking finishes undisturbed');
  assert.equal(g.player.state.milkedCount, 1, 'player receives milking reward');
  assert.equal(g.player.state.targetScale, 1.5);

  // After milking completes, the waiting patrol stops waiting and grabs the player
  g.until('drag', 2);
  assert.equal(g.state.waiting, false);
  assert.equal(g.player.state.grabbed, true);
});

test('patrol still interrupts milking before half progress, and scatters if finishing milking makes player giant', t => {
  // 1. Before 50% progress, patrol can still grab and interrupt
  const g1 = street(t);
  g1.until('chase');
  g1.player.state.milking = {
    stand: g1.player.state.position.clone(),
    heading: 0,
    deerHeading: 0,
    side: 1,
    progress: 0.4,
    stroke: 0,
  };
  g1.until('drag', 6);
  assert.equal(g1.player.state.grabbed, true, 'patrol interrupts milking when progress < 0.5');

  // 2. Finishing a 2nd milking (scale 1.5 -> targetScale 2.25) causes waiting patrol to scatter instead of grabbing
  const g2 = street(t);
  g2.player.state.scale = 1.5;
  g2.player.state.targetScale = 1.5;
  g2.until('chase');
  g2.player.state.milking = {
    stand: g2.player.state.position.clone(),
    heading: 0,
    deerHeading: 0,
    side: 1,
    progress: 0.75,
    stroke: 0,
  };
  for (let i = 0; i < 180 && !g2.state.waiting; i++) g2.step();
  assert.equal(g2.state.waiting, true, 'patrol waits at >= 50% progress');
  assert.equal(g2.player.state.grabbed, false);

  // Milking finishes and bumps targetScale to 2.25
  g2.player.state.milking = null;
  g2.player.state.targetScale = 2.25;
  g2.step();
  assert.equal(g2.state.phase, 'rest', 'waiting patrol scatters instead of grabbing newly-giant player');
  assert.equal(g2.player.state.grabbed, false);
  assert.ok(g2.patrol.snapshot().some(o => o.mode === 'fall'));
});

test('active pigeon torus epically flings nearby patrol officers into ragdoll and frees grabbed player', t => {
  // 1. Chasing patrol gets blasted into ragdoll with upward + outward/swirl velocity when approaching active torus
  const g1 = street(t);
  g1.until('chase');
  g1.player.state.pigeonTorus = 1;
  for (let i = 0; i < 300 && g1.state.phase !== 'rest'; i++) g1.step();
  assert.equal(g1.state.phase, 'rest', 'chasing patrol is knocked down when entering pigeon torus');
  assert.equal(g1.player.state.grabbed, false);
  const snap1 = g1.patrol.snapshot();
  assert.ok(snap1.every(o => o.mode === 'fall' && o.ragdoll), 'both officers are flung into ragdoll');
  assert.ok(snap1.every(o => o.velocity[1] > 6 && Math.hypot(o.velocity[0], o.velocity[2]) > 8),
    `officers launch epically upward and outward (${snap1.map(o => o.velocity.map(v => v.toFixed(1)).join(',')).join(' | ')})`);
  assert.ok(g1.patrol.metrics().patrolHits >= 2);

  // 2. Activating pigeon torus while already grabbed immediately scatters patrol and breaks the grab
  const g2 = street(t);
  g2.until('drag');
  assert.equal(g2.player.state.grabbed, true);
  g2.player.state.pigeonTorus = 1;
  g2.step();
  assert.equal(g2.state.phase, 'rest', 'activating pigeon torus breaks drag immediately');
  assert.equal(g2.player.state.grabbed, false);
  assert.ok(g2.patrol.snapshot().every(o => o.mode === 'fall' && o.ragdoll));
});

test('pigeon torus activated via createLife feeder knocks down chasing patrol', t => {
  const scene = new THREE.Scene();
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.timestep = dt;
  world.createCollider(RAPIER.ColliderDesc.cuboid(250, 0.2, 250).setTranslation(0, -0.2, 0));
  const city = {
    spawn: new THREE.Vector3(0, 1.05, 0),
    colliderBuildings: new Map(),
    buildings: [],
    waterAreas: [],
    anchorPoints: [],
    roads: [{ width: 7, points: [[-80, 0], [80, 0]] }],
    paths: [{ points: [[-30, 6], [30, 6]], width: 2.4 }],
  };
  const input = { keys: new Set(), pressed: new Set(), buttons: new Set(), yaw: 0, pitch: 0 };
  const player = createTraversal({ world, RAPIER, city, input });
  const messages = [];
  const life = createLife({ scene, city, world, RAPIER, onMessage: m => messages.push(m) });
  const patrol = createPatrol({ scene, city, world, RAPIER, confiscate: () => 0, onMessage: m => messages.push(m) });
  t.after(() => { patrol.dispose(); life.dispose(); player.dispose(); world.free(); });

  world.step();
  player.afterStep();

  // Move player onto the pigeon feeder to trigger the 10-second torus
  const feederPos = life.places.find(p => p.kind !== 'deer')?.point;
  // Walk to the pigeon feeder location from the path (0, 6 +/- offset)
  const birdsMesh = scene.getObjectByName('Pigeon bodies');
  assert.ok(birdsMesh, 'pigeons spawned');
  const m = new THREE.Matrix4();
  birdsMesh.getMatrixAt(0, m);
  const bPos = new THREE.Vector3().setFromMatrixPosition(m);
  player.reset(new THREE.Vector3(bPos.x, 1.05, bPos.z));
  world.step();
  player.afterStep();

  let elapsed = 0;
  for (let i = 0; i < 120 && !player.state.pigeonTorus; i++) {
    elapsed += dt;
    life.update(dt, player.state, elapsed);
  }
  assert.equal(player.state.pigeonTorus, 1, 'pigeon torus activated');

  // Let patrol spawn, chase into the active torus, and get blasted down
  let knocked = false;
  for (let i = 0; i < 420; i++) {
    elapsed += dt;
    if (!patrol.step(dt, player, true)) player.update(dt);
    world.step();
    player.afterStep(dt);
    life.update(dt, player.state, elapsed);
    if (patrol.state.phase === 'rest' && patrol.snapshot().every(o => o.mode === 'fall')) {
      knocked = true;
      break;
    }
  }
  assert.ok(knocked, 'chasing patrol knocked into ragdoll by active pigeon torus');
  assert.ok(messages.some(msg => msg.includes('тор')), 'shows torus knockback message');
  void feederPos;
});



