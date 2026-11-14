import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createCity } from '../src/world/city.js';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createTraversal } from '../src/player/traversal.js';

await RAPIER.init();
const dt = 1 / 60;

function setup({ spawn = [0, 5, 0], building = true, blocker = false } = {}) {
  const world = new RAPIER.World({ x: 0, y: -20, z: 0 });
  world.timestep = dt;
  const ground = world.createCollider(RAPIER.ColliderDesc.cuboid(100, 0.5, 100).setTranslation(0, -0.5, 0));
  const colliderBuildings = new Map();
  if (building) {
    const wall = world.createCollider(RAPIER.ColliderDesc.cuboid(8, 10, 2).setTranslation(0, 10, -20));
    colliderBuildings.set(wall.handle, {});
  }
  if (blocker) world.createCollider(RAPIER.ColliderDesc.cuboid(5, 12, 1).setTranslation(0, 12, -10));
  const city = { spawn: new THREE.Vector3(...spawn), colliderBuildings, anchorPoints: [new THREE.Vector3(0, 20, -18)] };
  const input = { keys: new Set(), pressed: new Set(), buttons: new Set(), yaw: Math.PI, pitch: Math.atan2(10, 20), pointerLocked: false };
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 5, 0);
  camera.lookAt(0, 15, -20);
  camera.updateMatrixWorld();
  const traversal = createTraversal({ world, RAPIER, camera, scene: null, city, input });
  world.step();
  const step = (count = 1) => {
    for (let i = 0; i < count; i++) {
      traversal.update(dt);
      world.step();
      traversal.afterStep(dt);
      input.pressed.clear();
    }
  };
  return { world, ground, city, input, camera, traversal, step };
}

test('only visible building surfaces can be selected and attached', () => {
  const empty = setup({ building: false });
  empty.input.buttons.add(0);
  empty.step();
  assert.equal(empty.traversal.state.anchor, null);
  assert.equal(empty.traversal.state.candidateAnchor, null);
  const blocked = setup({ blocker: true });
  blocked.input.buttons.add(0);
  blocked.step();
  assert.equal(blocked.traversal.state.anchor, null);
  const open = setup();
  open.input.buttons.add(0);
  open.step();
  assert.ok(open.traversal.state.anchor);
  assert.equal(open.traversal.state.mode, 'swing');
});

test('a held braid request catches an anchor that becomes visible after pressing', () => {
  const {traversal:t,input,step}=setup();
  input.yaw=0;input.buttons.add(0);step();
  assert.equal(t.state.anchor,null);
  input.yaw=Math.PI;step();
  assert.ok(t.state.anchor,'holding the button should not require a second click after aiming at a building');
});

test('an obstructed braid can catch again while held after a short release interval', () => {
  const {world,traversal:t,input,step}=setup();
  input.buttons.add(0);step();
  const middle=t.state.position.clone().lerp(t.state.anchor,.5);
  const blocker=world.createCollider(RAPIER.ColliderDesc.ball(1).setTranslation(middle.x,middle.y,middle.z));
  world.step();step();
  assert.equal(t.state.anchor,null);
  world.removeCollider(blocker,true);world.step();step();
  assert.equal(t.state.anchor,null,'an obstruction must visibly release before the next throw');
  step(20);
  assert.ok(t.state.anchor,'a valid new throw should not require releasing the held button');
});

test('landing with the braid held launches again instead of dragging along the ground', () => {
  const {world,traversal:t,input,step}=setup();
  input.buttons.add(0);step();
  const anchor=t.state.anchor.clone();
  t.body.setTranslation({x:0,y:1.06,z:0},true);
  t.body.setLinvel({x:3,y:-1,z:0},true);
  world.step();t.afterStep(dt);step();
  assert.ok(t.state.anchor?.distanceTo(anchor)<.01,'keep the existing visible anchor');
  assert.ok(t.state.velocity.y>7 && !t.state.grounded,'held swing lifts away from the landing');
  input.buttons.clear();step();
  assert.equal(t.state.anchor,null,'releasing the button still exits the swing');
});

test('rope constrains the swing, pumping accelerates, release preserves momentum', () => {
  const { traversal: t, input, step } = setup();
  input.pitch=Math.atan2(25,20); // Use the roof anchor so the free swing clears the ground.
  t.body.setLinvel({ x: 7, y: 0, z: 0 }, true);
  input.buttons.add(0);
  input.keys.add('KeyD');
  step();
  const length = t.state.ropeLength;
  step(90);
  assert.ok(t.state.position.distanceTo(t.state.anchor) <= length + 0.35);
  assert.ok(t.state.velocity.length() > 7, `speed ${t.state.velocity.length()}`);
  const before = t.state.velocity.clone();
  input.buttons.delete(0);
  input.keys.clear();
  t.update(dt);
  const after = new THREE.Vector3().copy(t.body.linvel());
  assert.ok(after.distanceTo(before) < 1e-5, `${before.toArray()} -> ${after.toArray()}`);
  assert.equal(t.state.anchor, null);
});

test('pull shortens rope, and a new obstruction releases without a velocity reset', () => {
  const { world, traversal: t, input, step } = setup();
  input.buttons.add(0);
  step();
  const length = t.state.ropeLength;
  input.buttons.add(2);
  step(20);
  assert.ok(t.state.ropeLength < length - 3);
  assert.equal(t.state.mode, 'pull');
  const p = t.state.position.clone().lerp(t.state.anchor, 0.5);
  world.createCollider(RAPIER.ColliderDesc.ball(2).setTranslation(p.x, p.y, p.z));
  world.step();
  const before = new THREE.Vector3().copy(t.body.linvel());
  t.update(dt);
  assert.equal(t.state.anchor, null);
  assert.ok(new THREE.Vector3().copy(t.body.linvel()).distanceTo(before) < 0.01);
});

test('ground and roof landings, jump, wall collisions, and reset', () => {
  const { world, traversal: t, input, step, city } = setup({ spawn: [0, 5, 0] });
  step(90);
  assert.ok(t.state.grounded);
  assert.ok(Math.abs(t.state.position.y - 1.05) < 0.1);
  input.pressed.add('Space');
  step();
  assert.ok(t.state.velocity.y > 7);
  assert.equal(t.state.grounded, false);
  step(90);
  assert.ok(t.state.grounded);
  t.reset(new THREE.Vector3(0, 25, -20));
  step(90);
  assert.ok(t.state.grounded);
  assert.ok(Math.abs(t.state.position.y - 21.05) < 0.12, `roof y=${t.state.position.y}`);
  t.reset(new THREE.Vector3(0, 2, -15));
  input.keys.add('KeyW');
  step(120);
  assert.ok(t.state.position.z > -17.8, `wall z=${t.state.position.z}`);
  t.reset();
  assert.ok(t.state.position.distanceTo(city.spawn) < 1e-5);
  assert.ok(t.state.velocity.length() < 1e-5);
  t.dispose();
  assert.equal(world.getRigidBody(t.body.handle), null);
});

test('rooftop assistance finds a visible surface away from the direct aim', () => {
  const { traversal: t, camera, input, step } = setup();
  input.pitch = Math.atan2(25, 20);
  input.buttons.add(0);
  step();
  assert.ok(t.state.anchor, 'roof anchor should be selectable');
  assert.ok(t.state.anchor.distanceTo(new THREE.Vector3(0, 20, -18)) < 0.7);
});

test('walk, sprint, and airborne steering respond to input', () => {
  const { traversal: t, input, step } = setup({ spawn: [0, 1.05, 0] });
  step(5);
  input.keys.add('KeyW');
  step(60);
  assert.ok(t.state.velocity.z < -5);
  input.keys.add('ShiftLeft');
  step(60);
  assert.ok(t.state.velocity.z < -8.5);
  input.pressed.add('Space');
  input.keys.clear();
  input.keys.add('KeyD');
  step(20);
  assert.ok(t.state.velocity.x > 1);
  assert.ok(t.state.velocity.y > 0);
});

test('fixed steps produce the same result at different rendering intervals', () => {
  function simulate(stepsPerFrame) {
    const { world, traversal: t, input } = setup();
    input.buttons.add(0);
    input.keys.add('KeyD');
    for (let frame = 0; frame < 120 / stepsPerFrame; frame++) {
      for (let i = 0; i < stepsPerFrame; i++) {
        t.update(dt);
        world.step();
        t.afterStep(dt);
      }
      input.pressed.clear();
    }
    return { position: t.state.position.clone(), velocity: t.state.velocity.clone() };
  }
  const one = simulate(1), two = simulate(2), four = simulate(4);
  assert.ok(one.position.distanceTo(two.position) < 1e-6);
  assert.ok(one.position.distanceTo(four.position) < 1e-6);
  assert.ok(one.velocity.distanceTo(four.velocity) < 1e-6);
});

test('yaw zero moves forward along +Z and right along -X without pointer lock', () => {
  const { traversal: t, input, step } = setup({ spawn: [0, 1.05, 0] });
  input.yaw = 0;
  input.keys.add('KeyW');
  step(60);
  assert.ok(t.state.velocity.z > 5);
  input.keys.clear();
  input.keys.add('KeyD');
  step(60);
  assert.ok(t.state.velocity.x < -5);
  assert.ok(Math.abs(t.state.velocity.z) < 0.1);
});

test('air steering keeps fast forward momentum and allows deliberate braking', () => {
  const { traversal: t, input } = setup({ spawn: [0, 100, 0], building: false });
  input.yaw = 0;
  input.keys.add('KeyW');
  t.body.setLinvel({ x: 0, y: 0, z: 40 }, true);
  t.update(dt);
  assert.ok(t.body.linvel().z >= 39.999, 'holding forward after a fast swing must not brake to walking speed');
  input.keys.clear(); input.keys.add('KeyD');
  for (let i = 0; i < 60; i++) t.update(dt);
  const turned = t.body.linvel();
  assert.ok(turned.x < -5, 'side input steers the flight');
  assert.ok(Math.hypot(turned.x, turned.z) >= 39.9, 'steering preserves flight speed');
  input.keys.clear(); input.keys.add('KeyS');
  const before = t.body.linvel().z;
  t.update(dt);
  assert.ok(t.body.linvel().z < before, 'opposite input can brake');
});

test('wall running follows forward along a wall, expires, and never steals the rope', () => {
  const { traversal: t, input, step } = setup({ spawn: [0, 8, -17.55] });
  input.yaw = Math.PI / 2;
  input.keys.add('KeyW');
  t.body.setLinvel({ x: 6, y: 0, z: 0 }, true);
  step(10);
  assert.equal(t.state.mode, 'wallrun');
  assert.equal(t.state.anchor, null);
  assert.ok(t.state.position.x > 0.5);
  assert.ok(t.state.position.z > -18);
  step(80);
  assert.notEqual(t.state.mode, 'wallrun');
  assert.equal(t.state.anchor, null);
});

test('mantle climbs a supported roof with clearance and remains collision bound', () => {
  const run = (obstacle = false, narrow = false) => {
    const { world, city, traversal: t, input, step } = setup({ spawn: [0, 19.3, -17.55], building: !narrow });
    if (narrow) {
      const wall = world.createCollider(RAPIER.ColliderDesc.cuboid(0.12, 10, 2).setTranslation(0, 10, -20));
      city.colliderBuildings.set(wall.handle, {});
    }
    if (obstacle) world.createCollider(RAPIER.ColliderDesc.cuboid(2, 0.2, 2).setTranslation(0, 21.2, -17.5));
    world.step();
    input.keys.add('KeyW');
    input.pressed.add('Space');
    step();
    const started = t.state.mode === 'mantle';
    for (let i = 0; i < 90 && t.state.mode === 'mantle'; i++) step();
    input.keys.clear();
    step(30);
    return { t, started };
  };
  const clear = run();
  assert.ok(clear.started, 'clear ledge starts mantle');
  assert.ok(clear.t.state.grounded && clear.t.state.position.y > 21, `landed ${clear.t.state.position.toArray()}`);
  assert.equal(run(true).started, false, 'overhead obstruction blocks mantle');
  assert.equal(run(false, true).started, false, 'narrow unsupported ledge blocks mantle');
});

test('looking down at a nearby roof selects a visible overhead anchor instead', () => {
  const { world, city, traversal: t, input, step } = setup({ spawn: [0, 21.05, -20] });
  const high = world.createCollider(RAPIER.ColliderDesc.cuboid(4, 20, 2).setTranslation(0, 20, -50));
  city.colliderBuildings.set(high.handle, {});
  city.anchorPoints = [new THREE.Vector3(0, 40, -48)];
  input.pitch = -0.17;
  world.step();
  input.buttons.add(0);
  step();
  assert.ok(t.state.anchor && t.state.anchor.y > t.state.position.y + 1, `anchor ${t.state.anchor?.toArray()}`);
});

test('street-level attachment ignores kiosks too low to support a swing',()=>{
  const {world,city,traversal:t,input,step}=setup({spawn:[0,1.05,0],building:false});
  const kiosk=world.createCollider(RAPIER.ColliderDesc.cuboid(4,1.5,2).setTranslation(0,1.5,-20));
  city.colliderBuildings.set(kiosk.handle,{});
  city.anchorPoints=[new THREE.Vector3(0,3,-18)];
  input.pitch=.1;input.buttons.add(0);world.step();step();
  assert.equal(t.state.anchor,null);
  assert.equal(t.state.candidateAnchor,null);
});


test('actual city spawn selects a useful overhead anchor with the default downward pitch', async () => {
  const data = JSON.parse(await readFile(new URL('../public/data/poz.json', import.meta.url)));
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  const scene = new THREE.Scene(), oldFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => data });
  try {
    const city = await createCity({ scene, world, RAPIER, quality: 'low' });
    const yaw = Math.atan2(city.spawnTarget.x-city.spawn.x,city.spawnTarget.z-city.spawn.z);
    const input = { keys: new Set(), pressed: new Set(), buttons: new Set([0]), yaw, pitch: -0.17 };
    const t = createTraversal({ world, RAPIER, camera: null, scene, city, input });
    world.step(); t.update(dt);
    assert.ok(t.state.anchor && t.state.anchor.y > city.spawn.y + 1, `spawn ${city.spawn.toArray()}, anchor ${t.state.anchor?.toArray()}`);
    assert.ok(t.body.linvel().y > 4, 'attaching on the roof launches upward');
    for(let i=0;i<120;i++) { world.step(); t.afterStep(dt); t.update(dt); }
    assert.ok(t.state.position.distanceTo(city.spawn)>5 && !t.state.grounded, 'holding the braid alone must clear the starting roof');
    assert.ok(t.state.position.y>3, 'the first swing should clear the street without mandatory reeling');
    t.dispose(); city.dispose();
  } finally { globalThis.fetch = oldFetch; world.free(); }
});


test('wall jump pushes away and a held swing takes priority over parkour', () => {
  const { traversal: t, input, step } = setup({ spawn: [0, 8, -17.55] });
  input.yaw = Math.PI / 2;
  input.keys.add('KeyW');
  step(4);
  assert.equal(t.state.mode, 'wallrun');
  input.pressed.add('Space');
  step();
  assert.equal(t.state.mode, 'air');
  assert.ok(t.state.velocity.z > 4 && t.state.velocity.y > 7);
  input.yaw = Math.PI;
  input.pitch = 0.5;
  input.buttons.add(0);
  step();
  assert.ok(t.state.anchor);
  assert.equal(t.state.mode, 'swing');
});
