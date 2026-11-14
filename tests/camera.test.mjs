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
