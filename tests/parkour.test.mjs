import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createTraversal } from '../src/player/traversal.js';
import { createHero } from '../src/characters/hero.js';

await RAPIER.init();
const dt = 1 / 60;
function setup(character = 'hero', groundWidth = 50) {
  const world = new RAPIER.World({ x: 0, y: -20, z: 0 }); world.timestep = dt;
  world.createCollider(RAPIER.ColliderDesc.cuboid(10, .5, groundWidth).setTranslation(0, -.5, 0));
  const input = {keys: new Set(), pressed: new Set(), buttons: new Set(), yaw: 0, pitch: 0};
  const city = {spawn: new THREE.Vector3(0, 1.05, 0), colliderBuildings: new Map(), anchorPoints: []};
  const t = createTraversal({world, RAPIER, city, input, character});
  world.step();
  const step = (n = 1) => { for (let i=0;i<n;i++) { t.update(dt); world.step(); t.afterStep(); input.pressed.clear(); } };
  return { world, input, t, step };
}

test('hard landing rolls, quick jump preserves speed and interrupts roll for both characters', async () => {
  for (const character of ['hero', 'boxer']) {
    const {world,input,t,step} = setup(character);
    try {
      t.body.setTranslation({x:0,y:t.state.halfHeight+.05,z:0},true);
      world.propagateModifiedBodyPositionsToColliders();
      t.body.setLinvel({x:0,y:-16,z:18},true); input.keys.add('KeyW'); step();
      assert.ok(t.state.grounded && t.state.rollProgress === 0, `${character} starts roll`);
      const speed = t.state.velocity.z;
      const hero = await createHero({scene:new THREE.Scene(),character});
      t.state.rollProgress=.25; hero.update(dt,t.state);
      assert.ok(hero.root.children[0].rotation.x > 1, 'whole model rotates during roll');
      input.pressed.add('Space'); input.keys.add('Space'); step();
      assert.ok(t.state.velocity.y > 7 && t.state.velocity.z >= speed - .1, `${character} jumps without losing speed`);
      assert.equal(t.state.rollProgress,null);
      hero.update(dt,t.state); assert.equal(hero.root.children[0].rotation.x,0);
      hero.dispose();
    } finally { world.free(); }
  }
});

test('running vault crosses low obstacle and retains momentum for both characters', () => {
  for (const character of ['hero','boxer']) {
    const {world,input,t,step} = setup(character);
    try {
      world.createCollider(RAPIER.ColliderDesc.cuboid(2,.5,.4).setTranslation(0,.5,3)); world.step();
      input.keys.add('KeyW');
      let vault = false, crossedDuringVault = false;
      for(let i=0;i<180;i++) { step(); vault ||= t.state.mode === 'vault'; crossedDuringVault ||= t.state.mode === 'vault' && t.state.position.z > 3.4; }
      assert.ok(vault, `${character} vault started`);
      assert.ok(crossedDuringVault, `${character} stayed in vault until over obstacle`);
      assert.ok(t.state.position.z > 4, `${character} cleared obstacle: ${t.state.position.toArray()}`);
    } finally { world.free(); }
  }
});

test('vault does not start if there is no landing beyond the obstacle', () => {
  const {world,input,t,step} = setup('hero', 3.4);
  try {
    world.createCollider(RAPIER.ColliderDesc.cuboid(2,.5,.4).setTranslation(0,.5,3)); world.step();
    input.keys.add('KeyW'); let vault=false;
    for(let i=0;i<120;i++) {step(); vault ||= t.state.mode==='vault';}
    assert.equal(vault,false); assert.ok(t.state.position.z < 3);
  } finally { world.free(); }
});

test('vault does not start when overhead clearance is blocked', () => {
  const {world,input,t,step} = setup();
  try {
    world.createCollider(RAPIER.ColliderDesc.cuboid(2,.5,.4).setTranslation(0,.5,3));
    world.createCollider(RAPIER.ColliderDesc.cuboid(2,.25,3).setTranslation(0,3,3)); world.step();
    input.keys.add('KeyW'); let vault=false;
    for(let i=0;i<120;i++) {step(); vault ||= t.state.mode==='vault';}
    assert.equal(vault,false); assert.ok(t.state.position.z < 3);
  } finally { world.free(); }
});
