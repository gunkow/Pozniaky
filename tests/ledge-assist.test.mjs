import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createTraversal } from '../src/player/traversal.js';

await RAPIER.init();
function setup({ character = 'hero', distance = .85, belowHands = .15, width = 5, blocked = false, move = true, speed = -3 } = {}) {
  const world = new RAPIER.World({x:0,y:-20,z:0}); world.timestep = 1/60;
  const wall = world.createCollider(RAPIER.ColliderDesc.cuboid(width,5,5).setTranslation(0,5,-5));
  if (blocked) world.createCollider(RAPIER.ColliderDesc.cuboid(2,.2,2).setTranslation(0,11.5,0));
  const height = 1.05;
  const city = {spawn:new THREE.Vector3(0,10-height-belowHands, distance), colliderBuildings:new Map([[wall.handle,{}]]), anchorPoints:[]};
  const input = {keys:new Set(move?['KeyW']:[]), pressed:new Set(), buttons:new Set(), yaw:Math.PI,pitch:0};
  const t = createTraversal({world,RAPIER,city,input,character});
  t.body.setTranslation({x:0,y:10-height-belowHands,z:distance},true);
  t.body.setLinvel({x:0,y:-2,z:speed},true); world.step();
  const step = (n=1) => {for(let i=0;i<n;i++){t.update(1/60);world.step();t.afterStep();input.pressed.clear();}};
  return {world,t,input,step};
}

test('near miss catches the roof smoothly for both characters', () => {
  for(const character of ['hero','boxer']) {
    const {world,t,step}=setup({character});
    try {
      let caught=false, maxStep=0, last=t.state.position.clone();
      for(let i=0;i<90;i++) {step();caught ||= t.state.mode==='mantle'; maxStep=Math.max(maxStep,last.distanceTo(t.state.position));last.copy(t.state.position);}
      assert.ok(caught,`${character} catches the edge`);
      assert.ok(t.state.position.y>10.9 && t.state.position.z<0,`${character} reaches roof: ${t.state.position.toArray()}`);
      assert.ok(maxStep<.3, `no teleport: ${maxStep}`);
    } finally {world.free();}
  }
});

test('assist does not grab without intent, from too far away, or into an obstructed or narrow roof', () => {
  for(const options of [{move:false},{speed:3},{distance:2},{belowHands:.65},{blocked:true},{width:.12}]) {
    const {world,t,step}=setup(options);
    try {step();assert.notEqual(t.state.mode,'mantle',JSON.stringify(options));} finally {world.free();}
  }
});

