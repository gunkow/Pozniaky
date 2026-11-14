import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createCity } from '../src/world/city.js';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createTraversal } from '../src/player/traversal.js';

await RAPIER.init();
const dt = 1 / 60;

function setup({ spawn = [0, 5, 0], building = true, blocker = false, character = 'hero' } = {}) {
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
  const traversal = createTraversal({ world, RAPIER, camera, scene: null, city, input, character });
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

test('boxer stands, jumps and stops at walls with his larger capsule', () => {
  const {world,traversal:t,input,step}=setup({character:'boxer',spawn:[0,1.05,-16]});
  try {
    step(90);
    assert.equal(t.state.character,'boxer');
    assert.equal(t.state.halfHeight,1.225);
    assert.ok(Math.abs(t.state.position.y-1.225)<.02,'feet meet the floor');
    input.keys.add('KeyW');step(120);
    assert.ok(t.state.position.z>=-17.59,'larger radius stays in front of the wall');
    input.pressed.add('Space');step(10);
    assert.ok(t.state.position.y>2,'boxer still jumps');
    t.reset();step(90);
    assert.ok(Math.abs(t.state.position.y-1.225)<.02,'reset accounts for the different height');
    input.keys.clear();input.buttons.add(0);step(30);
    assert.ok(t.state.anchor && !t.state.grounded,'bandage attachment lifts the larger body');
  } finally {world.free();}
});

test('a swept landing retains incoming impact speed for animation and sound', () => {
  const {world,traversal:t,step}=setup({spawn:[0,1.08,0],building:false});
  t.body.setLinvel({x:0,y:-35,z:0},true);step();
  assert.ok(t.state.grounded);
  assert.ok(t.state.landImpact>=35);
  world.free();
});

test('ground contact cannot redirect a fast diagonal impact through a corner', () => {
  for(const character of ['hero','boxer']) {
    const {world,ground,traversal:t,step}=setup({spawn:[3.5,1.05,3.5],building:false,character});
    try {
      ground.setShape(new RAPIER.Cuboid(30,.5,30));
      world.gravity.y=-22;
      world.createCollider(RAPIER.ColliderDesc.cuboid(.5,10,10).setTranslation(4.5,10,0));
      world.createCollider(RAPIER.ColliderDesc.cuboid(10,10,.5).setTranslation(0,10,4.5));
      world.step();
      t.body.setTranslation({x:3.5,y:t.state.halfHeight,z:3.5},true);
      world.propagateModifiedBodyPositionsToColliders();
      t.body.setLinvel({x:40,y:0,z:80},true);
      step();
      const limit=4-t.collider.shape.radius+.005;
      assert.ok(t.state.position.x<=limit && t.state.position.z<=limit, `${character}: ${t.state.position.toArray()}`);
      step(60);
      assert.ok(t.state.position.x<=limit && t.state.position.z<=limit);
    } finally {world.free();}
  }
});

test('a fast angled wall impact preserves tangential travel', () => {
  const {world,traversal:t,step}=setup({spawn:[3,1.05,0],building:false});
  try {
    world.createCollider(RAPIER.ColliderDesc.cuboid(.5,10,100).setTranslation(4.5,10,0));
    world.step();t.body.setLinvel({x:40,y:0,z:60},true);step();
    assert.ok(t.state.position.x<=3.655);
    assert.ok(t.state.position.z>.9 && t.state.velocity.z>59,'the wall removes inward speed, leaving motion along it');
    step(10);
    assert.ok(t.state.position.x<=3.655 && t.state.position.z>9);
  } finally {world.free();}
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

test('an automatic midair regrab keeps its initial length until pull is requested', () => {
  const {world,traversal:t,input,step}=setup({spawn:[0,10,0]});
  try {
    world.gravity.y=0; input.pitch=.45; input.buttons.add(0); step();
    const middle=t.state.position.clone().lerp(t.state.anchor,.5);
    const blocker=world.createCollider(RAPIER.ColliderDesc.ball(1).setTranslation(middle.x,middle.y,middle.z));
    world.step();step(); assert.equal(t.state.anchor,null);
    world.removeCollider(blocker,true);world.step();
    let attached=false;
    for(let i=0;i<30 && !attached;i++) {
      const p=new THREE.Vector3().copy(t.body.translation());
      const before=new THREE.Vector3().copy(t.body.linvel());
      t.update(dt);
      if(t.state.anchor) {
        attached=true;
        assert.ok(Math.abs(t.state.ropeLength-p.distanceTo(t.state.anchor))<1e-5, 'regrab must not shorten the rope');
        assert.ok(new THREE.Vector3().copy(t.body.linvel()).distanceTo(before)<1e-4, 'regrab must not inject speed');
      }
      world.step();t.afterStep();
    }
    assert.ok(attached,'held request reattaches after the cooldown');
    const length=t.state.ropeLength; input.buttons.add(2); step();
    assert.ok(t.state.ropeLength<length-.25,'explicit pull still reels in');
  } finally {world.free();}
});

test('a clear rope cannot accumulate a pull gap when a pole blocks the capsule', () => {
  const {world,traversal:t,input,step}=setup({spawn:[0,10,0]});
  try {
    world.gravity.y=0; input.pitch=.45; input.buttons.add(0); step();
    const pole=world.createCollider(RAPIER.ColliderDesc.cuboid(.1,3,.1).setTranslation(.38,10,-.8));
    world.step(); input.buttons.add(2);
    let blocked=false;
    for(let i=0;i<8;i++) {
      const p=t.state.position.clone(),before=t.state.velocity.clone();
      const ray=t.state.anchor.clone().sub(p),distance=ray.length();
      const hit=world.castRay(new RAPIER.Ray(p,ray.normalize()),distance+.05,true,undefined,undefined,t.collider,t.body);
      assert.notEqual(hit?.collider.handle,pole.handle,'the rope centre ray clears the pole');
      const cast=world.castShape; let sweptPole=false;
      world.castShape=function(...args) {const result=cast.apply(this,args); if(result?.collider.handle===pole.handle) sweptPole=true; return result;};
      try {step();} finally {world.castShape=cast;}
      assert.ok(t.state.anchor,'the clear rope stays attached');
      const gap=t.state.position.distanceTo(t.state.anchor)-t.state.ropeLength;
      if(sweptPole) {
        blocked=true;
        assert.ok(gap<.001, `blocked capsule must not accumulate rope gap: ${gap}, velocity ${before.toArray()} -> ${t.state.velocity.toArray()}`);
        assert.ok(t.state.velocity.y>6,'the sweep preserves motion tangent to the pole');
      }
    }
    assert.ok(blocked,'the capsule must actually meet the pole');
  } finally {world.free();}
});

test('a blocked passive regrab does not start reeling on the next step', async () => {
  const data=JSON.parse(await readFile(new URL('../public/data/poz.json',import.meta.url)));
  const world=new RAPIER.World({x:0,y:-22,z:0}),scene=new THREE.Scene(),oldFetch=globalThis.fetch;
  world.timestep=dt; globalThis.fetch=async()=>({ok:true,json:async()=>data});
  try {
    const city=await createCity({scene,world,RAPIER,quality:'low'});
    const yaw=Math.atan2(city.spawnTarget.x-city.spawn.x,city.spawnTarget.z-city.spawn.z);
    const input={keys:new Set(),pressed:new Set(),buttons:new Set([0]),yaw,pitch:-.17};
    const t=createTraversal({world,RAPIER,city,input}); world.step();
    t.reset(new THREE.Vector3(30.4427,6.7131,4.7794));
    t.body.setLinvel({x:2.74,y:-18.503,z:7.1356},true);
    t.update(dt); assert.ok(t.state.anchor);
    const initial=t.state.ropeLength;
    world.step(); t.afterStep();
    const length=t.state.ropeLength;
    assert.ok(length>initial+.01,'the wall sweep prevented the rope correction');
    t.update(dt);
    assert.equal(t.state.ropeLength,length,'a passive rope must not start reeling after obstruction');
    t.dispose(); city.dispose();
  } finally {globalThis.fetch=oldFetch;world.free();}
});

test('a wall sweep perpendicular to the rope does not lengthen it', () => {
  const {world,traversal:t,input,step}=setup({spawn:[0,10,0]});
  try {
    world.gravity.y=0; input.pitch=.45; input.buttons.add(0); step();
    const wall=world.createCollider(RAPIER.ColliderDesc.cuboid(.1,3,5).setTranslation(.5,10,0));
    world.step(); t.state.ropeLength-=.5;
    const length=t.state.ropeLength,cast=world.castShape; let sweptWall=false;
    t.body.setLinvel({x:6,y:0,z:0},true);
    world.castShape=function(...args) {const result=cast.apply(this,args); if(result?.collider.handle===wall.handle) sweptWall=true; return result;};
    try {step();} finally {world.castShape=cast;}
    assert.ok(sweptWall,'the capsule sweeps into the wall');
    assert.equal(t.state.ropeLength,length,'unrelated wall contact does not change rope length');
  } finally {world.free();}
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


test('street-level city spawn selects a useful overhead anchor with the default pitch', async () => {
  const data = JSON.parse(await readFile(new URL('../public/data/poz.json', import.meta.url)));
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  const scene = new THREE.Scene(), oldFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => data });
  try {
    const city = await createCity({ scene, world, RAPIER, quality: 'low' });
    const yaw = Math.atan2(city.spawnTarget.x-city.spawn.x,city.spawnTarget.z-city.spawn.z);
    for (const character of ['hero','boxer']) {
      const input = { keys: new Set(), pressed: new Set(), buttons: new Set(), yaw, pitch: -0.17 };
      const t = createTraversal({ world, RAPIER, camera: null, scene, city, input, character });
      world.step();
      for(let i=0;i<18;i++) { t.update(dt);world.step();t.afterStep(dt); }
      input.buttons.add(0);t.update(dt);
      assert.ok(t.state.anchor && t.state.anchor.y > city.spawn.y + 1, `${character}: no anchor after settling on the ground`);
      assert.ok(t.body.linvel().y > 4, `${character}: attaching from the ground launches upward`);
      for(let i=0;i<120;i++) { world.step(); t.afterStep(dt); t.update(dt); }
      assert.ok(t.state.position.distanceTo(city.spawn)>5 && !t.state.grounded, `${character}: holding the tether lifts the player`);
      assert.ok(t.state.position.y>3, `${character}: first swing clears the street`);
      t.dispose();
    }
    city.dispose();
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
