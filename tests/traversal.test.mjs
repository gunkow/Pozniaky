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

test('the touch stick preserves its angle and scales ground speed from walking to running', () => {
  const { world, traversal, input, step } = setup({ spawn: [0, 1.05, 0], building: false });
  try {
    step(12);
    input.keys.add('KeyW');
    input.keys.add('KeyD');
    for (const magnitude of [0.25, 1]) {
      input.touch = { magnitude, x: 0.6 * magnitude, forward: 0.8 * magnitude };
      step(6);
      const { x, z } = traversal.state.velocity;
      assert.ok(Math.abs(Math.hypot(x, z) - 18 * magnitude) < 0.4);
      assert.ok(Math.abs(x / -z - 0.75) < 0.02);
    }
  } finally { world.free(); }
});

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
  assert.equal(open.traversal.state.mode, 'pull');
});

test('hero and boxer share identical capsule, jump, wall collision, and tether physics', () => {
  const simulate = (character) => {
    const {world,traversal:t,input,step}=setup({character,spawn:[0,1.05,-16]});
    try {
      step(90);
      assert.equal(t.state.character,character);
      assert.equal(t.state.halfHeight,1.05);
      assert.ok(Math.abs(t.state.position.y-1.05)<.02,'feet meet the floor');
      input.keys.add('KeyW');step(120);
      const wallPos = t.state.position.clone();
      assert.ok(wallPos.z>=-17.66,'capsule stays in front of the wall');
      input.pressed.add('Space');step(10);
      const jumpPos = t.state.position.clone();
      assert.ok(jumpPos.y>2,'player jumps');
      input.keys.clear();t.reset();step(90);
      assert.ok(Math.abs(t.state.position.y-1.05)<.02,'reset lands at shared height');
      input.buttons.add(0);step(30);
      assert.ok(t.state.anchor && !t.state.grounded,'tether attachment lifts the body');
      return { wallPos, jumpPos, finalPos: t.state.position.clone(), finalVel: t.state.velocity.clone(), anchor: t.state.anchor.clone(), ropeLength: t.state.ropeLength };
    } finally {world.free();}
  };
  const h = simulate('hero'), b = simulate('boxer');
  assert.ok(h.wallPos.distanceTo(b.wallPos) < 1e-6);
  assert.ok(h.jumpPos.distanceTo(b.jumpPos) < 1e-6);
  assert.ok(h.finalPos.distanceTo(b.finalPos) < 1e-6);
  assert.ok(h.finalVel.distanceTo(b.finalVel) < 1e-6);
  assert.ok(h.anchor.distanceTo(b.anchor) < 1e-6);
  assert.equal(h.ropeLength, b.ropeLength);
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

test('an automatic midair regrab reattaches and pulls with only the left button held', () => {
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
      t.update(dt);
      if(t.state.anchor) {
        attached=true;
        assert.equal(t.state.mode,'pull');
        assert.ok(Math.abs(t.state.ropeLength-(p.distanceTo(t.state.anchor)-18*dt))<1e-5, 'regrab attaches and reels in immediately with LMB');
      }
      world.step();t.afterStep();
    }
    assert.ok(attached,'held request reattaches after the cooldown');
    const length=t.state.ropeLength; step();
    assert.ok(t.state.ropeLength<length-.25,'holding LMB alone continues reeling in');
  } finally {world.free();}
});

test('a clear rope cannot accumulate a pull gap when a pole blocks the capsule', () => {
  const {world,traversal:t,input,step}=setup({spawn:[0,10,0]});
  try {
    world.gravity.y=0; input.pitch=.45; input.buttons.add(0); step();
    const pole=world.createCollider(RAPIER.ColliderDesc.cuboid(.1,3,.1).setTranslation(.38,10,-.8));
    world.step();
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

test('a blocked pull regrab clamps rope length to actual wall distance without accumulating a gap', async () => {
  const data=JSON.parse(await readFile(new URL('../public/data/poz.json',import.meta.url)));
  const world=new RAPIER.World({x:0,y:-22,z:0}),scene=new THREE.Scene(),oldFetch=globalThis.fetch;
  world.timestep=dt; globalThis.fetch=async()=>({ok:true,json:async()=>data});
  try {
    const city=await createCity({scene,world,RAPIER,quality:'low'});
    // Captured repro yaw (-1.3388 rad toward the west wall at (30.4427, 6.7131, 4.7794)).
    const input={keys:new Set(),pressed:new Set(),buttons:new Set([0]),yaw:-1.3388,pitch:-.17};
    const t=createTraversal({world,RAPIER,city,input}); world.step();
    t.reset(new THREE.Vector3(30.4427,6.7131,4.7794));
    t.body.setLinvel({x:2.74,y:-18.503,z:7.1356},true);
    t.update(dt); assert.ok(t.state.anchor);
    const initial=t.state.ropeLength;
    world.step(); t.afterStep();
    const length=t.state.ropeLength;
    assert.ok(length>initial+.01,'the wall sweep prevented the rope correction');
    t.update(dt);
    assert.ok(Math.abs(t.state.ropeLength-(length-18*dt))<1e-6,'LMB reels by a single step');
    world.step(); t.afterStep();
    assert.ok(t.state.position.distanceTo(t.state.anchor)-t.state.ropeLength<.001,'afterStep keeps rope clamped to actual distance');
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
    assert.ok(Math.abs(t.state.ropeLength-Math.max(2,length-18*dt))<1e-6,'unrelated wall contact does not lengthen the rope');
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

test('rope constrains and reels the pull, pumping accelerates, release preserves momentum', () => {
  const { traversal: t, input, step } = setup();
  input.pitch=Math.atan2(25,20); // Use the roof anchor so the free flight clears the ground.
  t.body.setLinvel({ x: 7, y: 0, z: 0 }, true);
  input.buttons.add(0);
  input.keys.add('KeyD');
  step();
  const length = t.state.ropeLength;
  step(40);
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

test('LMB shortens rope automatically, and a new obstruction releases without a velocity reset', () => {
  const { world, traversal: t, input, step } = setup();
  input.buttons.add(0);
  step();
  const length = t.state.ropeLength;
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

test('W + Space adds one burst per building tether and releasing keeps the speed', () => {
  function run(burst) {
    const { world, city, traversal: t, input, step } = setup({ spawn: [0, 1.05, 0], building: false, character: 'lera' });
    try {
      const wall = world.createCollider(RAPIER.ColliderDesc.cuboid(8, 18, 2).setTranslation(0, 18, -122));
      city.colliderBuildings.set(wall.handle, {});
      input.pitch = Math.atan2(34, 120);
      world.step();
      input.keys.add('KeyW');
      input.buttons.add(0);
      step(30);
      assert.ok(t.state.actions.tetherBurst);
      if (burst) input.pressed.add('Space');
      step(16);
      const speed = -t.state.velocity.z;
      const length = t.state.ropeLength;
      assert.equal(t.state.actions.tetherBurst, !burst);
      if (burst) {
        input.pressed.add('Space');
        step();
        assert.ok(Math.abs(t.state.ropeLength - (length - 18 * dt)) < 1e-6);
        const velocity = t.state.velocity.clone();
        input.buttons.clear();
        t.update(dt);
        assert.equal(t.state.anchor, null);
        assert.ok(velocity.distanceTo(new THREE.Vector3().copy(t.body.linvel())) < 1e-5);
        step();
        input.buttons.add(0);
        step();
        assert.ok(t.state.actions.tetherBurst);
      }
      return speed;
    } finally { world.free(); }
  }
  const normal = run(false);
  const boosted = run(true);
  assert.ok(boosted > normal + 10, `forward speed: ${normal} → ${boosted}`);
});

test('ground and roof landings, jump, wall collisions, and reset', () => {
  const { world, traversal: t, input, step, city } = setup({ spawn: [0, 5, 0] });
  step(90);
  assert.ok(t.state.grounded);
  assert.ok(Math.abs(t.state.position.y - 1.05) < 0.1);
  input.pressed.add('Space');
  step();
  assert.ok(t.state.velocity.y > 10);
  assert.equal(t.state.grounded, false);
  step(180);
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

test('default running without ramp-up or Shift and airborne steering respond to input', () => {
  const { traversal: t, input, step } = setup({ spawn: [0, 1.05, 0], building: false });
  step(5);
  input.keys.add('KeyW');
  step(1);
  assert.ok(t.state.velocity.z < -17, `immediate run speed without ramp-up or Shift: ${t.state.velocity.z}`);
  input.keys.clear();
  step(1);
  assert.ok(Math.abs(t.state.velocity.z) < 0.1, `stops without sliding: ${t.state.velocity.z}`);
  input.keys.add('KeyW');
  step(5);
  input.pressed.add('Space');
  input.keys.clear();
  input.keys.add('KeyD');
  step(20);
  assert.ok(t.state.velocity.x > 1);
  assert.ok(t.state.velocity.y > 0);
});

test('growth raises travel speed while lowering speed relative to body size and capping jump height', () => {
  const { world, traversal: t, input, step } = setup({ spawn: [0, 1.05, 0], building: false });
  const measureTravel = (scale) => {
    t.state.targetScale = scale;
    t.reset(new THREE.Vector3(0, 1.05 * scale, 0));
    input.keys.clear();
    step(5);
    input.keys.add('KeyW');
    step(60);
    assert.equal(t.state.mode, 'ground');
    const distance = -t.state.position.z;
    input.keys.clear();
    step();
    const takeoffY = t.state.position.y;
    input.pressed.add('Space');
    step();
    assert.equal(t.state.mode, 'air');
    let apex = t.state.position.y;
    for (let i = 0; i < 120; i++) {
      step();
      apex = Math.max(apex, t.state.position.y);
    }
    assert.equal(t.state.mode, 'ground');

    t.reset(new THREE.Vector3(0, t.state.halfHeight + 100, 0));
    input.keys.add('KeyW');
    step(60);
    assert.equal(t.state.mode, 'air');
    return { distance, airSpeed: -t.state.velocity.z, jumpHeight: apex - takeoffY, scale };
  };

  try {
    let previous = measureTravel(1);
    assert.ok(previous.jumpHeight > 2.8 && previous.jumpHeight < 3.2);
    for (let fish = 1; fish <= 11; fish++) {
      const scale = Math.min(64, 1.5 ** fish);
      const travel = measureTravel(scale);
      assert.ok(travel.distance > previous.distance, `ground travel at ${scale}x: ${travel.distance}`);
      assert.ok(travel.airSpeed > previous.airSpeed, `air speed at ${scale}x: ${travel.airSpeed}`);
      assert.ok(travel.distance / scale < previous.distance / previous.scale, `distance per body length drops at ${scale}x`);
      assert.ok(travel.jumpHeight > 5.5 && travel.jumpHeight < 6.2, `jump height at ${scale}x: ${travel.jumpHeight}`);
      previous = travel;
    }
  } finally {
    world.free();
  }
});

test('growth increases grapple and fishing range by less than the character scale', () => {
  const { world, city, traversal: t, input, step } = setup({ building: false });
  const north = world.createCollider(RAPIER.ColliderDesc.cuboid(6, 15, 2).setTranslation(0, 15, -392));
  const east = world.createCollider(RAPIER.ColliderDesc.cuboid(2, 15, 6).setTranslation(412, 15, 0));
  city.colliderBuildings.set(north.handle, { id: 'north' });
  city.colliderBuildings.set(east.handle, { id: 'east' });
  city.anchorPoints = [];
  city.waterAreas = [{ points: [[-20, 80], [20, 80], [20, 130], [-20, 130]] }];

  const aimAtRoof = (yaw, distance) => {
    input.yaw = yaw;
    input.pitch = Math.atan2(12, distance);
    step();
    return t.state.candidateAnchor;
  };
  const aimAtWater = (distance) => {
    input.yaw = 0;
    input.pitch = Math.atan2(0.015 - t.state.position.y, distance);
    step();
    return t.state.fishingCandidate;
  };

  try {
    t.reset(new THREE.Vector3(0, 8, 0));
    assert.equal(aimAtRoof(Math.PI, 390), null);
    assert.equal(aimAtWater(105), null);

    t.state.targetScale = 2.25;
    t.reset(new THREE.Vector3(0, 8, 0));
    assert.equal(aimAtRoof(Math.PI / 2, 410), null);
    assert.ok(Math.abs(aimAtRoof(Math.PI, 390)?.z + 390) < 0.1);
    input.buttons.add(0);
    step();
    assert.ok(t.state.anchor && t.state.ropeLength > 380, 'long grapple is usable');

    input.buttons.clear();
    t.reset(new THREE.Vector3(0, 8, 0));
    assert.equal(aimAtWater(115), null);
    assert.ok(Math.abs(aimAtWater(105)?.z - 105) < 0.1);
    input.buttons.add(0);
    step();
    assert.equal(t.state.fishingPhase, 'cast');
    assert.ok(t.state.fishingAnchor.z > 104, 'long fishing cast is usable');
  } finally {
    world.free();
  }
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

test('shallow downward aim can still select an overhead anchor when the crosshair misses', () => {
  const { world, city, traversal: t, input, step } = setup({ spawn: [0, 21.05, -20] });
  const high = world.createCollider(RAPIER.ColliderDesc.cuboid(4, 20, 2).setTranslation(6, 20, -50));
  city.colliderBuildings.set(high.handle, {});
  city.anchorPoints = [new THREE.Vector3(6, 40, -48)];
  input.pitch = -0.17;
  world.step();
  input.buttons.add(0);
  step();
  assert.ok(t.state.anchor && t.state.anchor.y > t.state.position.y + 1, `anchor ${t.state.anchor?.toArray()}`);
});

test('the live crosshair hooks a lower roof across the gap but ignores the roof underfoot', () => {
  const { world, city, traversal: t, camera, input, step } = setup({ spawn: [0, 31.05, -4.5] });
  try {
    const support = world.createCollider(RAPIER.ColliderDesc.cuboid(6, 15, 5).setTranslation(0, 15, 0));
    city.colliderBuildings.set(support.handle, { id: 'support' });
    camera.userData.followActive = true;
    camera.position.set(0, 33, -2);
    world.step();

    input.pitch = -0.85;
    step();
    assert.ok(t.state.grounded);
    assert.equal(t.state.candidateAnchor, null);

    input.pitch = Math.atan2(-13, 18);
    input.buttons.add(0);
    step();
    assert.ok(t.state.anchor?.distanceTo(new THREE.Vector3(0, 20, -20)) < 0.05);
    step(10);
    assert.ok(t.state.position.z < -5.5 && t.state.position.y < 31.05, `pulled forward off the roof: ${t.state.position.toArray()}`);

    input.buttons.clear();
    step();
    world.createCollider(RAPIER.ColliderDesc.cuboid(3, 3, 1).setTranslation(0, 26, -11));
    world.step();
    step();
    assert.equal(t.state.candidateAnchor, null, 'an obstruction blocks the downward cast');
  } finally { world.free(); }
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
  input.keys.add('Space');
  step();
  assert.equal(t.state.mode, 'air');
  assert.ok(t.state.velocity.z > 4 && t.state.velocity.y > 7);
  input.yaw = Math.PI;
  input.pitch = 0.5;
  input.buttons.add(0);
  step();
  assert.ok(t.state.anchor);
  assert.equal(t.state.mode, 'pull');
});

test('pressing Space near a wall toggles wallclimb and vaults onto the roof while holding Space does not', () => {
  const { world, traversal: t, input, step } = setup({ spawn: [0, 6, -17.4] });
  try {
    input.yaw = Math.PI;
    input.pitch = -0.17;
    input.keys.add('KeyW');
    input.keys.add('Space');
    step(3);
    assert.notEqual(t.state.mode, 'wallclimb', 'holding Space alone does not enter wallclimb');

    input.keys.delete('Space');
    t.reset(new THREE.Vector3(0, 6, -17.4));
    input.pressed.add('Space');
    step();
    assert.equal(t.state.mode, 'wallclimb', 'pressing Space toggles into wallclimb');
    step(24);
    assert.equal(t.state.mode, 'wallclimb', 'wallclimb stays active without holding Space');
    assert.ok(t.state.position.y > 8.0, `climbed y=${t.state.position.y}`);
    assert.ok(t.state.wallNormal && t.state.wallNormal.z > 0.9);
    let sawMantle = false;
    for (let i = 0; i < 120; i++) {
      step();
      if (t.state.mode === 'mantle') sawMantle = true;
      if (t.state.grounded && t.state.position.y > 20.5) break;
    }
    assert.ok(sawMantle, 'cresting the wall smoothly vaults onto the roof');
    assert.ok(t.state.position.y > 20.8 && t.state.position.z < -18, `landed on roof: ${t.state.position.toArray()}`);
  } finally { world.free(); }
});

test('wall mode hangs stationary without movement keys and climbs in all 4 WASD directions when pressed', () => {
  const { world, traversal: t, input, step } = setup({ spawn: [0, 8, -17.4] });
  try {
    input.yaw = Math.PI;
    input.pitch = 0;
    // Latch onto wall without holding WASD -> hangs stationary without falling or climbing.
    input.pressed.add('Space');
    step(20);
    assert.equal(t.state.mode, 'wallclimb');
    const hangPos = t.state.position.clone();
    step(20);
    assert.equal(t.state.mode, 'wallclimb');
    assert.ok(t.state.position.distanceTo(hangPos) < 0.05, `hangs still without WASD: moved=${t.state.position.distanceTo(hangPos)}`);
    assert.ok(t.state.speed < 0.5, `hanging speed near zero: ${t.state.speed}`);

    // Pressing D climbs right (+X) along the wall without auto-climbing up.
    input.keys.add('KeyD');
    step(15);
    assert.ok(t.state.position.x > hangPos.x + 1.5, `D climbs right: x=${t.state.position.x}`);
    assert.ok(Math.abs(t.state.position.y - hangPos.y) < 0.25, `D stays level horizontally: dy=${t.state.position.y - hangPos.y}`);

    // Pressing A climbs left (-X) along the wall.
    input.keys.delete('KeyD');
    input.keys.add('KeyA');
    const rightX = t.state.position.x;
    step(15);
    assert.ok(t.state.position.x < rightX - 1.5, `A climbs left: x=${t.state.position.x}`);

    // Pressing W climbs upward (+Y).
    input.keys.delete('KeyA');
    input.keys.add('KeyW');
    const beforeUpY = t.state.position.y;
    step(15);
    assert.ok(t.state.position.y > beforeUpY + 2.0, `W climbs up: y=${t.state.position.y}`);

    // Pressing S climbs downward (-Y).
    input.keys.delete('KeyW');
    input.keys.add('KeyS');
    const beforeDownY = t.state.position.y;
    step(15);
    assert.ok(t.state.position.y < beforeDownY - 1.5, `S climbs down: y=${t.state.position.y}`);

    // Releasing S hangs still again.
    input.keys.delete('KeyS');
    step(10);
    const rehangPos = t.state.position.clone();
    step(15);
    assert.equal(t.state.mode, 'wallclimb');
    assert.ok(t.state.position.distanceTo(rehangPos) < 0.05, 'releasing WASD returns to stationary wall hang');
  } finally { world.free(); }
});

test('wall climb steers diagonally in the camera aim direction, wraps around corners, and second Space jumps off', () => {
  const { world, traversal: t, input, step } = setup({ spawn: [5, 8, -17.5] });
  try {
    // Aim up-right toward the wall corner (+X, +Y).
    input.yaw = Math.PI - 0.65;
    input.pitch = 0.2;
    input.keys.add('KeyW');
    input.pressed.add('Space');
    step(12);
    assert.equal(t.state.mode, 'wallclimb');
    assert.ok(t.state.speed > 17 && t.state.speed < 19, `wallclimb matches run speed: ${t.state.speed}`);
    assert.ok(t.state.position.x > 6.5 && t.state.position.y > 9.5, `diagonal climb pos=${t.state.position.toArray()}`);

    // Continue around the x = +8 corner onto the +X side wall.
    for (let i = 0; i < 32; i++) {
      if (t.state.wallNormal?.x > 0.7 && input.yaw > Math.PI / 2) input.yaw = -Math.PI / 2;
      step();
    }
    assert.equal(t.state.mode, 'wallclimb');
    assert.ok(t.state.position.z < -18.1, `wrapped onto side wall: ${t.state.position.toArray()}`);
    assert.ok(t.state.wallNormal && t.state.wallNormal.x > 0.7, `normal wrapped: ${t.state.wallNormal?.toArray()}`);

    // Pressing Space again jumps cleanly away from the wall into air.
    input.pressed.add('Space');
    step(2);
    assert.equal(t.state.mode, 'air');
    assert.ok(t.state.velocity.x > 4 && t.state.velocity.y > 7, `wall jump velocity=${t.state.velocity.toArray()}`);
  } finally { world.free(); }
});

test('swinging into a wall or diving downward catches into upward wallclimb on Space press', () => {
  const { world, traversal: t, input, step } = setup({ spawn: [0, 12, -14] });
  try {
    input.yaw = Math.PI;
    input.pitch = 0.25;
    input.buttons.add(0);
    input.keys.add('KeyW');
    input.keys.add('Space');
    for (let i = 0; i < 20; i++) step();
    assert.notEqual(t.state.mode, 'wallclimb', 'holding Space on swing does not auto-latch wallclimb');
    for (let i = 0; i < 40 && t.state.mode !== 'wallclimb'; i++) {
      if (t.state.position.z < -17.0) input.pressed.add('Space');
      step();
    }
    assert.equal(t.state.mode, 'wallclimb', 'pressing Space near wall on braid swing transitions into wallclimb');
    assert.equal(t.state.anchor, null, 'braid detaches cleanly on wall catch');

    // Reset and slam downward at an angle while looking slightly down (-0.35).
    input.buttons.clear();
    input.keys.delete('Space');
    t.reset(new THREE.Vector3(0, 14, -17.35));
    input.pitch = -0.35;
    t.body.setLinvel({ x: 8, y: -15, z: -22 }, true);
    input.pressed.add('Space');
    step(10);
    assert.equal(t.state.mode, 'wallclimb');
    assert.ok(t.state.velocity.y > 4, `immediately arrests dive and climbs upward: vy=${t.state.velocity.y}`);
  } finally { world.free(); }
});

test('ground jump parallel to a wall stays a normal jump while running into a tall wall toggles wallclimb', () => {
  const { world, traversal: t, input, step } = setup({ spawn: [0, 1.05, -17.2] });
  try {
    // Walking parallel along the wall on the ground + pressing Space performs a normal jump.
    input.yaw = Math.PI / 2;
    input.keys.add('KeyW');
    step(2);
    input.pressed.add('Space');
    step(2);
    assert.equal(t.state.mode, 'air', 'parallel ground jump near wall does not stick to wall');
    assert.ok(t.state.velocity.y > 9, 'normal ground jump velocity preserved');

    // Facing and running into the tall wall on the ground + pressing Space toggles wallclimb.
    t.reset(new THREE.Vector3(0, 1.05, -17.3));
    input.yaw = Math.PI;
    input.pitch = 0.1;
    step(2);
    input.pressed.add('Space');
    step(4);
    assert.equal(t.state.mode, 'wallclimb', 'running into tall wall and pressing Space toggles wallclimb');
  } finally { world.free(); }
});

test('traversal reports contextual action availability near walls, side walls, swings, and open air', () => {
  const { world, traversal: t, input, step } = setup({ spawn: [0, 8, 5] });
  try {
    // Open air far from walls: wall parkour actions are inactive.
    input.yaw = 0;
    input.pitch = -0.2;
    step();
    assert.equal(t.state.actions.wallClimb, false);
    assert.equal(t.state.actions.wallRun, false);
    assert.equal(t.state.actions.mantle, false);

    // Flying fast toward a building wall highlights wallClimb before impact.
    t.reset(new THREE.Vector3(0, 10, -13));
    input.yaw = Math.PI;
    input.pitch = 0.1;
    t.body.setLinvel({ x: 0, y: 0, z: -12 }, true);
    step();
    assert.equal(t.state.actions.wallClimb, true, 'approaching wall highlights wallClimb');

    // Pressing Space near the wall latches into wallClimbing state.
    input.keys.add('KeyW');
    for (let i = 0; i < 35 && !t.state.actions.wallClimbing; i++) {
      if (t.state.position.z < -17.0) input.pressed.add('Space');
      step();
    }
    assert.equal(t.state.actions.wallClimbing, true);

    // Parallel airborne flight beside a wall highlights wallRun, and wallrun highlights wallJump.
    input.keys.clear();
    t.reset(new THREE.Vector3(0, 8, -17.4));
    input.yaw = Math.PI / 2;
    step();
    assert.equal(t.state.actions.wallRun, true, 'side wall in air highlights wallRun');
    input.keys.add('KeyW');
    step(2);
    assert.equal(t.state.actions.wallJump, true, 'active wallrun highlights wallJump');
  } finally { world.free(); }
});

test('pulling onto a wall spins quickly and smoothly with A/D', () => {
  const { world, city, traversal: t, input, step } = setup({ spawn: [3, 5, 0], building: false });
  try {
    const wall = world.createCollider(RAPIER.ColliderDesc.cuboid(20, 15, 2).setTranslation(0, 15, -20));
    city.colliderBuildings.set(wall.handle, {});
    city.anchorPoints = [new THREE.Vector3(0, 28, -18)];
    world.step();
    input.yaw = Math.PI;
    input.pitch = 0.45;
    input.keys.add('KeyD');
    input.buttons.add(0);
    let prevAngle = null, maxOmega = 0, totalSwept = 0;
    for (let i = 0; i < 180; i++) {
      step();
      if (t.state.anchor) {
        const ang = Math.atan2(t.state.position.y - t.state.anchor.y, t.state.position.x - t.state.anchor.x);
        const dAng = prevAngle !== null ? Math.atan2(Math.sin(ang - prevAngle), Math.cos(ang - prevAngle)) : 0;
        prevAngle = ang;
        maxOmega = Math.max(maxOmega, Math.abs(dAng / dt));
        if (i >= 60) totalSwept += Math.abs(dAng);
      }
    }
    assert.ok(maxOmega > 4.5 && maxOmega < 7, `wall orbital spin must be fast and controlled: maxOmega=${maxOmega.toFixed(2)} rad/s`);
    assert.ok(totalSwept > Math.PI * 1.5, `player should keep spinning smoothly with D held: swept=${(totalSwept * 180 / Math.PI).toFixed(0)} deg`);
  } finally { world.free(); }
});

test('pulling straight into a roof cornice auto-detaches onto the roof, while angled approaches stay attached', () => {
  const { world, city, traversal: t, input, step } = setup({ spawn: [0, 1.1, 0], building: false });
  try {
    const wall = world.createCollider(RAPIER.ColliderDesc.cuboid(12, 7, 6).setTranslation(0, 7, -24));
    city.colliderBuildings.set(wall.handle, { height: 14 });
    city.anchorPoints = [new THREE.Vector3(0, 14, -18)];
    world.step();
    input.yaw = Math.PI;
    input.pitch = 0.62;
    input.buttons.add(0);
    let detached = false;
    for (let i = 0; i < 160; i++) {
      step();
      if (i > 5 && !t.state.anchor) {
        detached = true;
        if (t.state.grounded) break;
        input.keys.add('KeyW');
      }
    }
    assert.ok(detached, 'straight-on cornice pull should auto-detach to clear the roof edge');
    assert.ok(t.state.grounded && t.state.position.y > 14.5 && t.state.position.z < -18, `should land cleanly on roof: ${t.state.position.toArray()}`);

    // An angled approach stays attached until the roof itself obstructs the larger orbit.
    input.keys.clear();
    input.buttons.clear();
    t.reset(new THREE.Vector3(10, 1.1, -6));
    input.yaw = Math.PI + 0.72;
    input.pitch = 0.68;
    input.keys.add('KeyD');
    input.buttons.add(0);
    let stayedAttached = true;
    for (let i = 0; i < 90; i++) {
      step();
      if (i > 5 && !t.state.anchor) stayedAttached = false;
    }
    assert.ok(stayedAttached, 'angled approach must stay attached');
  } finally { world.free(); }
});

test('right mouse button does not hijack ground movement outside turrets', () => {
  const { world, traversal: t, input, step } = setup({ spawn: [0, 1.05, 0], building: false });
  try {
    input.yaw = Math.PI;
    input.keys.add('KeyW');
    input.buttons.add(2);
    step(15);
    assert.equal(t.state.mode, 'ground');
    assert.ok(Math.hypot(t.state.velocity.x, t.state.velocity.z) > 15, 'running speed is unaffected by holding RMB');
  } finally { world.free(); }
});


test('lake surface selects swimming but islands and air do not', () => {
  const {world,city,traversal:t,input,step}=setup({spawn:[0,1.05,0],building:false});
  try {
    city.waterAreas=[{points:[[-10,-10],[10,-10],[10,10],[-10,10]], holes:[[[4,-2],[8,-2],[8,2],[4,2]]]}];
    step(30); assert.equal(t.state.mode,'swim');
    input.keys.add('KeyW'); step(25);
    assert.equal(t.state.mode,'swim');
    assert.ok(t.state.speed > 17 && t.state.speed < 18.5, `swim speed ${t.state.speed}`);
    t.reset(new THREE.Vector3(6,1.05,0)); input.keys.clear(); step(30);
    assert.equal(t.state.mode,'ground', 'island is land');
    t.reset(new THREE.Vector3(0,10,0)); step();
    assert.equal(t.state.mode,'air', 'air above lake is not swimming');
  } finally {world.free();}
});

test('tether supports 200m reach, exact live camera crosshair hit, and nearest-anchor fallback', () => {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.timestep = dt;
  world.createCollider(RAPIER.ColliderDesc.cuboid(300, 0.2, 300).setTranslation(0, -0.2, 0));
  const farWall = world.createCollider(RAPIER.ColliderDesc.cuboid(12, 30, 4).setTranslation(0, 30, -160));
  const nearWall = world.createCollider(RAPIER.ColliderDesc.cuboid(8, 12, 4).setTranslation(20, 12, -25));
  const city = {
    spawn: new THREE.Vector3(0, 1.05, 0),
    colliderBuildings: new Map([[farWall.handle, {}], [nearWall.handle, {}]]),
    anchorPoints: [new THREE.Vector3(20, 22, -21)],
    waterAreas: [],
  };
  const camera = new THREE.PerspectiveCamera(64, 16 / 9, 0.1, 1000);
  camera.position.set(0, 6, 8); // offset behind & above player
  camera.userData.followActive = true;
  const input = { keys: new Set(), pressed: new Set(), buttons: new Set(), yaw: Math.PI, pitch: 0.12 };
  const t = createTraversal({ world, RAPIER, camera, city, input });
  try {
    world.step();
    t.afterStep(dt);

    // 1. Live camera crosshair ray hits the 156m distant facade accurately.
    t.update(dt);
    assert.ok(t.state.candidateAnchor, 'attaches beyond old 120m reach up to 200m');
    assert.ok(Math.abs(t.state.candidateAnchor.z - (-156)) < 0.25, `hits exact front face at z=-156 (got ${t.state.candidateAnchor.z.toFixed(2)})`);
    const camDir = new THREE.Vector3(
      Math.sin(input.yaw) * Math.cos(input.pitch),
      Math.sin(input.pitch),
      Math.cos(input.yaw) * Math.cos(input.pitch),
    );
    const expectedY = camera.position.y + camDir.y * ((-156 - camera.position.z) / camDir.z);
    assert.ok(Math.abs(t.state.candidateAnchor.y - expectedY) < 0.25, `matches camera crosshair height (${t.state.candidateAnchor.y.toFixed(2)} vs ${expectedY.toFixed(2)})`);

    // 2. When aiming high above the distant roof (miss) while angled toward the nearby anchor, falls back to nearest reachable anchor.
    input.yaw = Math.atan2(20, -21);
    input.pitch = 0.85;
    t.update(dt);
    assert.ok(t.state.candidateAnchor, 'falls back to nearest reachable anchor in look sector');
    assert.ok(t.state.candidateAnchor.distanceTo(new THREE.Vector3(20, 22, -21)) < 1.5);
  } finally {
    t.dispose();
    world.free();
  }
});

