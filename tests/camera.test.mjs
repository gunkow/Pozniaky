import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createFollowCamera } from '../src/camera.js';

await RAPIER.init();

test('camera follows aim and keeps the heroine below the crosshair', () => {
  const camera = new THREE.PerspectiveCamera(61, 1.4, .1, 1000);
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  const input = { yaw: .7, pitch: -.2, zoom: 8 };
  const follow = createFollowCamera(camera, world, RAPIER, input);
  const player = { state: { position: new THREE.Vector3(0, 1.05, 0), velocity: new THREE.Vector3(), speed: 0 } };
  follow.update(1 / 60, player);
  camera.updateMatrixWorld();
  const expected = new THREE.Vector3(Math.sin(.7)*Math.cos(-.2), Math.sin(-.2), Math.cos(.7)*Math.cos(-.2));
  assert.ok(camera.getWorldDirection(new THREE.Vector3()).distanceTo(expected) < 1e-8);
  const head = new THREE.Vector3(0, 2.05, 0).project(camera);
  assert.ok(head.y < -.03, 'head must not cover aiming point');
  world.free();
});

test('camera retracts before walls and remains finite beside the character', () => {
  const camera = new THREE.PerspectiveCamera();
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  world.createCollider(RAPIER.ColliderDesc.cuboid(10, 10, .5).setTranslation(0, 5, -3));
  world.step();
  const follow = createFollowCamera(camera, world, RAPIER, { yaw: 0, pitch: 0, zoom: 8 });
  const state = { position: new THREE.Vector3(0, 1.05, 0), velocity: new THREE.Vector3(), speed: 0 };
  follow.update(1 / 60, { state });
  assert.ok(camera.position.z > -2.5, `camera crossed wall: ${camera.position.z}`);
  assert.ok(camera.position.toArray().every(Number.isFinite));
  world.free();
});

test('camera leaves room for the near plane when the player is already against a wall', () => {
  const camera=new THREE.PerspectiveCamera(61,1.4,.12,1000);
  const world=new RAPIER.World({x:0,y:0,z:0});
  world.createCollider(RAPIER.ColliderDesc.cuboid(10,10,.5).setTranslation(0,5,-.85));
  world.step();
  const follow=createFollowCamera(camera,world,RAPIER,{yaw:0,pitch:0,zoom:8});
  const state={position:new THREE.Vector3(0,1.05,0),velocity:new THREE.Vector3(),speed:0};
  for(let i=0;i<30;i++)follow.update(1/60,{state});
  assert.ok(camera.position.z>-.15,`camera needs clearance, got z=${camera.position.z}`);
  world.free();
});

test('camera treats hero and boxer identically on landing', () => {
  const run = (character) => {
    const camera=new THREE.PerspectiveCamera(61,1.4,.12,1000), world=new RAPIER.World({x:0,y:0,z:0});
    const follow=createFollowCamera(camera,world,RAPIER,{yaw:0,pitch:0,zoom:8});
    const state={position:new THREE.Vector3(0,1.05,0),velocity:new THREE.Vector3(),speed:0,character,landImpact:0};
    follow.update(1/60,{state});
    state.landImpact=24;follow.update(1/60,{state});
    const after=camera.position.clone();
    world.free();
    return after;
  };
  assert.ok(run('hero').distanceTo(run('boxer')) < 1e-8);
});

test('all near-plane corners clear the wall at speed on wide displays', () => {
  for(const aspect of [16/9,3440/1440,32/9]) {
    const world=new RAPIER.World({x:0,y:0,z:0});
    const wall=world.createCollider(RAPIER.ColliderDesc.cuboid(.5,10,100).setTranslation(-.85,5,0));world.step();
    const camera=new THREE.PerspectiveCamera(61,aspect,.12,1000);
    const follow=createFollowCamera(camera,world,RAPIER,{yaw:0,pitch:0,zoom:8});
    const state={position:new THREE.Vector3(0,1.05,0),velocity:new THREE.Vector3(0,0,87),speed:87};
    for(let i=0;i<180;i++)follow.update(1/60,{state});camera.updateMatrixWorld();
    for(const x of [-1,1]) for(const y of [-1,1]) {
      const corner=new THREE.Vector3(x,y,-1).unproject(camera);
      assert.equal(wall.containsPoint(corner),false,`aspect ${aspect}: ${corner.toArray()}`);
    }
    world.free();
  }
});

test('wide camera can move away from an initially overlapping wall and still stops at the next wall', () => {
  for (const withBlocker of [false, true]) {
    const world=new RAPIER.World({x:0,y:0,z:0});
    const touching=world.createCollider(RAPIER.ColliderDesc.cuboid(.5,10,100).setTranslation(.85,5,0));
    const blocker=withBlocker && world.createCollider(RAPIER.ColliderDesc.cuboid(10,10,.5).setTranslation(0,5,-4));
    const body=world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0,1.05,0));
    const collider=world.createCollider(RAPIER.ColliderDesc.capsule(.7,.35),body);
    world.step();
    const camera=new THREE.PerspectiveCamera(77,32/9,.12,1000);
    const follow=createFollowCamera(camera,world,RAPIER,{yaw:Math.PI/6,pitch:0,zoom:8});
    const state={position:new THREE.Vector3(0,1.05,0),velocity:new THREE.Vector3(0,0,100),speed:100};
    follow.update(1/60,{state,body,collider});camera.updateMatrixWorld();
    assert.ok(camera.position.x < -1, `camera should move away: ${camera.position.toArray()}`);
    if (blocker) assert.ok(camera.position.z > -3.5, `camera crossed second wall: ${camera.position.z}`);
    for(const x of [-1,1]) for(const y of [-1,1]) {
      const corner=new THREE.Vector3(x,y,-1).unproject(camera);
      assert.equal(touching.containsPoint(corner),false);
      if (blocker) assert.equal(blocker.containsPoint(corner),false);
    }
    world.free();
  }
});

test('an overlapping wall still blocks travel into it but allows the interpolated camera to leave', () => {
  const world=new RAPIER.World({x:0,y:0,z:0});
  world.createCollider(RAPIER.ColliderDesc.cuboid(.5,10,100).setTranslation(.85,5,0));world.step();
  const state={position:new THREE.Vector3(0,1.05,0),velocity:new THREE.Vector3(0,0,100),speed:100};
  const camera=new THREE.PerspectiveCamera(77,32/9,.12,1000);
  const input={yaw:-Math.PI/2,pitch:0,zoom:8};
  const follow=createFollowCamera(camera,world,RAPIER,input);
  follow.update(1/60,{state});
  assert.ok(camera.position.x < .01, `camera crossed touching wall: ${camera.position.x}`);
  state.position.x=-5;input.yaw=Math.PI/6;follow.reset();follow.update(1/60,{state});
  state.position.x=0;follow.update(1/60,{state});
  assert.ok(camera.position.x < -1, `interpolated camera snapped to wall: ${camera.position.x}`);
  world.free();
});

test('camera tightens FOV while charging slingshot and widens on launch', () => {
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  const camera = new THREE.PerspectiveCamera(61, 16 / 9, 0.12, 1000);
  const input = { yaw: Math.PI, pitch: 0, zoom: 8, buttons: new Set([2]) };
  const follow = createFollowCamera(camera, world, RAPIER, input);
  const state = {
    position: new THREE.Vector3(0, 1.05, 0),
    velocity: new THREE.Vector3(0, 0, 0),
    speed: 0,
    mode: 'slingshot',
    slingshotCharge: 1,
    slingshotRelease: 0,
  };
  for (let i = 0; i < 15; i++) follow.update(0.05, { state });
  const chargedFov = camera.fov;
  assert.ok(chargedFov < 55, `FOV narrows during slingshot tension: ${chargedFov}`);

  input.buttons.clear();
  state.mode = 'air';
  state.slingshotCharge = 0;
  state.slingshotRelease = 1;
  state.speed = 42;
  state.velocity.set(0, 18, -38);
  for (let i = 0; i < 10; i++) follow.update(0.05, { state });
  assert.ok(camera.fov > 70, `FOV punches wide after catapult launch: ${camera.fov}`);
  world.free();
});

