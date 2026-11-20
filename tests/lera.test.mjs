import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createHero } from '../src/characters/hero.js';
import { createLeraModel } from '../src/characters/lera-model.js';
import { actionHints } from '../src/ui/hud.js';

const joint = (model, name) => model.getObjectByName(name) || model.getObjectByName(name.replace('.', ''));

test('exported lera.glb has grounded feet, portrait head texture, outfit pivots, and articulated fishing rod within budget', async () => {
  const data = await readFile(new URL('../public/assets/characters/lera.glb', import.meta.url));
  const loader = new GLTFLoader().register(() => ({ name: 'test-texture', loadTexture: () => Promise.resolve(new THREE.Texture()) }));
  const model = (await loader.parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '')).scene;
  model.updateMatrixWorld(true);

  const required = ['Torso', 'Head', 'Scarf.L', 'Scarf.R', 'Arm.L', 'Arm.R', 'Forearm.L', 'Forearm.R', 'Leg.L', 'Leg.R', 'Shin.L', 'Shin.R', 'Rod', 'ReelSpool', 'RodSeg1', 'RodSeg2', 'RodSeg3', 'RodTip', 'RodLure'];
  for (const name of required) {
    const part = joint(model, name);
    assert.ok(part, `missing pivot ${name}`);
    assert.ok(part.quaternion.angleTo(new THREE.Quaternion()) < 1e-5, `${name} exports at rest rotation`);
    assert.deepEqual(part.scale.toArray(), [1, 1, 1], `${name} has unit scale`);
  }
  assert.equal(joint(model, 'Head').parent, joint(model, 'Torso'));
  assert.equal(joint(model, 'Rod').parent, joint(model, 'Forearm.R'));
  assert.equal(joint(model, 'RodSeg1').parent, joint(model, 'Rod'));
  assert.equal(joint(model, 'RodSeg2').parent, joint(model, 'RodSeg1'));
  assert.equal(joint(model, 'RodSeg3').parent, joint(model, 'RodSeg2'));
  assert.equal(joint(model, 'RodTip').parent, joint(model, 'RodSeg3'));

  // Exclude the long upward-angled rod tip when checking body ground & head height.
  const rodObj = joint(model, 'Rod');
  rodObj.visible = false;
  const bodyBounds = new THREE.Box3();
  model.traverse((o) => {
    if (!o.isMesh) return;
    let cur = o;
    while (cur) { if (cur === rodObj) return; cur = cur.parent; }
    bodyBounds.expandByObject(o);
  });
  rodObj.visible = true;
  assert.ok(Math.abs(bodyBounds.min.y) < 0.003, `feet sit on ground Y=0: ${bodyBounds.min.y}`);
  assert.ok(bodyBounds.max.y > 1.98 && bodyBounds.max.y < 2.25, `natural game height below crosshair: ${bodyBounds.max.y}`);

  const portrait = model.getObjectByName('Lera_Head');
  assert.ok(portrait?.isMesh, 'Lera_Head portrait mesh is present');
  assert.equal(portrait.parent, joint(model, 'Head'));
  assert.ok(portrait.material.map?.isTexture, 'Lera_Head uses embedded portrait texture');

  let draws = 0, triangles = 0;
  model.traverse((o) => {
    if (!o.isMesh) return;
    draws += Array.isArray(o.material) ? o.geometry.groups.length : 1;
    triangles += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3;
    assert.ok(o.geometry.attributes.position.array.every(Number.isFinite), `${o.name} finite positions`);
  });
  assert.ok(draws < 35, `draw calls within budget: ${draws}`);
  assert.ok(triangles < 120000, `triangles within budget: ${triangles}`);

  const json = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)).toString());
  assert.equal(json.images?.length, 1, 'exactly one embedded portrait texture');
  assert.equal(json.images[0].mimeType, 'image/png');
  assert.ok((json.buffers || []).every((b) => !b.uri), 'offline self-contained GLB');
});

test('Lera runs with her fishing rod, flexes the blank toward an anchor while casting fishing line, and holsters on climb/swim/turret', async () => {
  const scene = new THREE.Scene();
  const hero = await createHero({ scene, character: 'lera' });
  const state = {
    position: new THREE.Vector3(0, 1.05, 0),
    halfHeight: 1.05,
    heading: 0,
    velocity: new THREE.Vector3(0, 0, 12),
    speed: 12,
    grounded: true,
    mode: 'ground',
    anchor: null,
    landImpact: 0,
  };

  for (let i = 0; i < 12; i++) hero.update(1 / 60, state);
  const rod = joint(hero.root, 'Rod');
  const seg1 = joint(hero.root, 'RodSeg1');
  const seg2 = joint(hero.root, 'RodSeg2');
  const seg3 = joint(hero.root, 'RodSeg3');
  const tip = joint(hero.root, 'RodTip');
  const lure = joint(hero.root, 'RodLure');
  const spool = joint(hero.root, 'ReelSpool');
  const line = scene.getObjectByName('FishingLine');

  assert.ok(line, 'FishingLine group created for Lera');
  assert.equal(line.visible, false);
  assert.equal(rod.parent, joint(hero.root, 'Forearm.R'), 'rod held in right hand while running');
  assert.equal(lure.visible, true, 'bobber & hook visible on rod tip before cast');

  // Cast line to an elevated rooftop anchor off to the side so rod flexes visibly.
  state.anchor = new THREE.Vector3(18, 22, 24);
  state.ropeLength = 34;
  state.grounded = false;
  state.mode = 'pull';
  const spoolBefore = spool.rotation.x;
  for (let i = 0; i < 8; i++) hero.update(0.05, state);

  assert.equal(line.visible, true, 'fishing line visible during cast/pull');
  assert.equal(lure.visible, false, 'stowed lure hides while cast hook is on the building');
  assert.ok(spool.rotation.x > spoolBefore + 0.5, 'spinning reel rotates during cast & pull');

  const bend1 = seg1.quaternion.angleTo(new THREE.Quaternion());
  const bend2 = seg2.quaternion.angleTo(new THREE.Quaternion());
  const bend3 = seg3.quaternion.angleTo(new THREE.Quaternion());
  assert.ok(bend3 > bend2 && bend2 > bend1 && bend1 > 0.02, `progressive fast-action rod flex: ${bend1.toFixed(3)} < ${bend2.toFixed(3)} < ${bend3.toFixed(3)}`);

  const lineOrigin = hero.getBraidOrigin(new THREE.Vector3());
  const tipWorld = tip.getWorldPosition(new THREE.Vector3());
  assert.ok(lineOrigin.distanceTo(tipWorld) < 1e-6, 'fishing line originates cleanly from bent RodTip');
  assert.ok(line.getObjectByName('BraidTip').position.distanceTo(state.anchor) < 1e-5, 'hook & bobber reach building anchor');
  const strand = line.children[0];
  const { instanceStart, instanceEnd } = strand.geometry.attributes;
  assert.ok(new THREE.Vector3().fromBufferAttribute(instanceStart, 0).distanceTo(tipWorld) < 1e-5);
  assert.ok(new THREE.Vector3().fromBufferAttribute(instanceEnd, instanceEnd.count - 1).distanceTo(state.anchor) < 1e-5);
  assert.equal(strand.material.worldUnits, false, 'strand width stays readable at a distance');
  const glintTime = strand.material.uniforms.lineTime.value;
  hero.update(0.05, state);
  assert.ok(strand.material.uniforms.lineTime.value > glintTime, 'glint moves while the line is taut');

  // Release anchor -> line retracts and lure returns to rod tip.
  state.anchor = null;
  state.mode = 'ground';
  state.grounded = true;
  for (let i = 0; i < 10; i++) hero.update(0.06, state);
  assert.equal(line.visible, false);
  assert.equal(lure.visible, true, 'lure snaps back onto rod tip after retracting');

  // Hands-busy modes holster the rod onto Torso and restore it afterward.
  for (const busyMode of ['wallclimb', 'swim', 'turret']) {
    state.mode = busyMode;
    state.grounded = busyMode !== 'wallclimb';
    hero.update(0.05, state);
    assert.equal(rod.parent, joint(hero.root, 'Torso'), `rod holsters cleanly on back during ${busyMode}`);
  }
  state.mode = 'ground';
  state.grounded = true;
  hero.update(0.05, state);
  assert.equal(rod.parent, joint(hero.root, 'Forearm.R'), 'rod returns to right hand on ground');

  const fallbackModel = createLeraModel();
  assert.ok(joint(fallbackModel, 'RodTip'), 'fallback model has matching rod rig');

  const hints = actionHints({ grounded: false, actions: { wallClimbing: true, tether: true } }, '', 'lera');
  assert.ok(hints.some((h) => h.id === 'tether' && h.label.includes('ліску')), 'HUD shows Ukrainian fishing-line prompt for Lera');

  hero.dispose();
  assert.equal(scene.children.length, 0, 'disposes all scene groups cleanly');
});
