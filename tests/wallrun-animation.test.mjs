import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createHero } from '../src/characters/hero.js';

test('wallrun tucks and drives alternating knees, mirrors wall contact, and releases into other poses', async () => {
  for (const character of ['hero', 'boxer']) for (const side of [-1, 1]) for (const heading of [0, Math.PI / 2]) {
    const hero = await createHero({ scene: new THREE.Scene(), character });
    const joint = name => hero.root.getObjectByName(name).rotation;
    const state = {
      position: new THREE.Vector3(0, 5, 0), heading, speed: 8, grounded: false,
      velocity: new THREE.Vector3(Math.sin(heading) * 8, 0, Math.cos(heading) * 8),
      mode: 'wallrun', wallNormal: new THREE.Vector3(-side * Math.cos(heading), 0, side * Math.sin(heading)),
    };
    for (let i = 0; i < 30; i++) hero.update(1 / 60, state);
    const knees = [], separation = [];
    for (let i = 0; i < 60; i++) {
      hero.update(1 / 60, state);
      knees.push(joint('Shin.L').x);
      separation.push(joint('Leg.L').x - joint('Leg.R').x);
      assert.ok(joint('Shin.L').x > .6 && joint('Shin.R').x > .6, 'both knees stay flexed');
      assert.ok(joint('Leg.L').x < -.1 && joint('Leg.R').x < -.1, 'thighs stay lifted instead of walking straight-legged');
    }
    assert.ok(Math.max(...knees) - Math.min(...knees) > .9, 'knees actively tuck and extend during each stride');
    assert.ok(Math.min(...separation) < -.8 && Math.max(...separation) > .8, 'legs exchange the driving role');
    assert.ok(joint('Torso').z * side < -.3, 'torso banks toward the correct wall');
    const inside = side < 0 ? 'L' : 'R', outside = side < 0 ? 'R' : 'L';
    assert.ok(joint(`Leg.${inside}`).z * side > .65, 'inside knee opens toward the wall');
    assert.ok(joint(`Arm.${inside}`).z * side > .65, 'inside hand reaches for support');
    assert.ok(joint(`Forearm.${outside}`).x < -1.2, 'outside elbow stays folded for balance');

    for (const mode of ['air', 'ground']) {
      state.mode = mode; state.grounded = mode === 'ground'; state.speed = 0; state.wallNormal = null;
      for (let i = 0; i < 30; i++) hero.update(.1, state);
      for (const name of ['Leg.L', 'Leg.R', 'Torso']) assert.ok(Math.abs(joint(name).z) < .001, `${name} releases wall bank in ${mode}`);
    }
    assert.ok(Math.abs(joint('Leg.L').x) < .001 && Math.abs(joint('Shin.L').x) < .001, 'standing pose returns');
    hero.dispose();
  }
});
