import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createHero } from '../src/characters/hero.js';

test('both characters run faster as ground speed rises and settle when stopped', async () => {
  for (const character of ['hero', 'boxer']) {
    const hero = await createHero({ scene: new THREE.Scene(), character });
    const state = { position: new THREE.Vector3(0, 1.05, 0), heading: 0, velocity: new THREE.Vector3(), speed: 0, grounded: true, mode: 'ground', anchor: null };
    const leg = hero.root.getObjectByName('Leg.L'), otherLeg = hero.root.getObjectByName('Leg.R');
    const shin = hero.root.getObjectByName('Shin.L'), arm = hero.root.getObjectByName('Arm.L'), torso = hero.root.getObjectByName('Torso');
    const sample = speed => {
      state.speed = speed; state.velocity.set(0, 0, speed);
      const legs = [], knees = [], arms = [];
      for (let i = 0; i < 240; i++) {
        hero.update(1 / 120, state);
        legs.push(leg.rotation.x - otherLeg.rotation.x);
        knees.push(shin.rotation.x);
        arms.push(arm.rotation.x);
      }
      const crossings = legs.slice(1).filter((value, i) => value * legs[i] < 0).length;
      return { crossings, legRange: Math.max(...legs) - Math.min(...legs), kneeMax: Math.max(...knees), armRange: Math.max(...arms) - Math.min(...arms) };
    };
    const slow = sample(5), fast = sample(18);
    assert.ok(fast.crossings > slow.crossings * 2, `${character} increases cadence with speed`);
    assert.ok(fast.legRange > 1.5 && fast.kneeMax > .7, `${character} runs with a full stride and bent knees`);
    assert.ok(fast.armRange > .35, `${character} pumps their arms`);
    assert.ok(torso.rotation.x > .15, `${character} leans into the run`);
    state.speed = 0; state.velocity.set(0, 0, 0);
    for (let i = 0; i < 120; i++) hero.update(1 / 120, state);
    assert.ok(Math.abs(leg.rotation.x) < .02 && Math.abs(otherLeg.rotation.x) < .02, `${character} stops moving their legs`);
    assert.ok(Math.abs(torso.rotation.x) < .02, `${character} stands upright after stopping`);
    hero.dispose();
  }
});
