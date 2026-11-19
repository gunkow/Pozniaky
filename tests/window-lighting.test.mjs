import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createCity } from '../src/world/city.js';
import { createLandmarkFacades } from '../src/world/facades.js';
import {
  HOUSE_MESSAGES,
  attachWindowGlowShader,
  buildingNightScale,
  createPanopticonController,
  encodeWindowMessage,
  encodeWindowNightScale,
  lightingMix,
} from '../src/world/window-lighting.js';

const data = JSON.parse(await readFile(new URL('../public/data/poz.json', import.meta.url)));
await RAPIER.init();

test('buildingNightScale disables non-occupied buildings and dims civic buildings', () => {
  assert.equal(buildingNightScale('apartments'), 1.0);
  assert.equal(buildingNightScale('yes'), 1.0);
  assert.equal(buildingNightScale('commercial'), 0.65);
  assert.equal(buildingNightScale('school'), 0.25);
  assert.equal(buildingNightScale('construction'), 0.0);
  assert.equal(buildingNightScale('industrial'), 0.0);
  assert.ok(encodeWindowNightScale('construction') > 0, 'encoded scale.z stays positive for Three.js normals');
  assert.equal(encodeWindowNightScale('apartments'), 1.0);

  const day = lightingMix(0, 0);
  assert.deepEqual(day, { main: 0, backup: 0, far: 0 });
  const night = lightingMix(1, 0);
  assert.deepEqual(night, { main: 1, backup: 1, far: 1 });
  const blackout = lightingMix(1, 1);
  assert.ok(blackout.main < 0.1 && blackout.backup > blackout.main && blackout.far <= 0.15);
});

test('landmark facades expose setLighting and tag glass depths for night glow', () => {
  const scene = new THREE.Scene();
  const sampleIds = ['way/336648844', 'way/333088370', 'way/51965650'];
  const buildings = data.buildings.filter(b => sampleIds.includes(b.id)).map(b => ({ ...b, footprint: b.points }));
  const facades = createLandmarkFacades({ scene, buildings });
  const permanent = facades.group.children.filter(m => m.name === 'landmark facade');
  assert.equal(permanent.length, sampleIds.length);
  const shaderInfo = permanent[0].material.userData.windowUniforms;
  assert.ok(shaderInfo && 'uWindowNight' in shaderInfo && 'uWindowBackup' in shaderInfo);
  assert.equal(shaderInfo.uWindowNight.value, 0);

  facades.setLighting(1, 0);
  assert.equal(shaderInfo.uWindowNight.value, 1);
  assert.equal(shaderInfo.uWindowBackup.value, 1);

  facades.setLighting(1, 1);
  assert.ok(shaderInfo.uWindowNight.value < 0.1);
  assert.ok(shaderInfo.uWindowBackup.value > shaderInfo.uWindowNight.value);

  const matrix = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  for (const mesh of permanent) {
    let taggedGlass = 0;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix); matrix.decompose(p, q, s);
      if (s.z > 0.0265 && s.z < 0.034) taggedGlass++;
    }
    assert.ok(taggedGlass > 20, `${mesh.userData.buildingId} must have tagged night-lit glass panes`);
  }
  facades.dispose();
});

test('city night lighting drives P1 windows, farFacades emissiveMap, and landmark facades together', async () => {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const scene = new THREE.Scene();
  const oldFetch = globalThis.fetch;
  const fixture = {
    ...data,
    roads: [], paths: [], water: [], green: [], trees: [],
    buildings: [
      data.buildings.find(b => b.id === 'way/336648844'),
      { id: 'p1-apt', building: 'apartments', points: [[-10, -10], [10, -10], [10, 10], [-10, 10]], height: 31, priority: 1 },
      { id: 'p1-const', building: 'construction', points: [[30, -10], [50, -10], [50, 10], [30, 10]], height: 31, priority: 1 },
      { id: 'p2-apt', building: 'apartments', points: [[80, -10], [100, -10], [100, 10], [80, 10]], height: 31, priority: 2 },
    ],
  };
  globalThis.fetch = async () => ({ ok: true, json: async () => fixture });
  try {
    const city = await createCity({ scene, world, RAPIER, quality: 'high' });
    let distantMesh = null;
    let windowGlassMat = null;
    const glassDepths = [];
    const matrix = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    city.group.traverse(o => {
      if (o.name === 'district facades') distantMesh = o;
      if (o.name === 'window glass') {
        windowGlassMat = o.material;
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, matrix); matrix.decompose(p, q, s);
          glassDepths.push({ x: p.x, sz: s.z });
        }
      }
    });
    assert.ok(distantMesh?.material.emissiveMap?.isDataTexture, 'farFacades has an emissiveMap DataTexture');
    assert.ok(distantMesh.geometry.getAttribute('aNightScale'), 'farFacades carries per-building aNightScale');
    assert.equal(distantMesh.material.emissiveIntensity, 0);
    assert.ok(glassDepths.some(g => g.x < 15 && Math.abs(g.sz - 1) < 1e-4), 'apartments windows enabled');
    assert.ok(glassDepths.some(g => g.x > 25 && Math.abs(g.sz - 0.1) < 1e-4), 'construction windows disabled');

    city.setLighting(1, 0);
    assert.ok(distantMesh.material.emissiveIntensity > 0.5);
    assert.equal(windowGlassMat.userData.windowUniforms.uWindowNight.value, 1);

    city.setLighting(1, 1);
    assert.ok(distantMesh.material.emissiveIntensity < 0.15);
    assert.ok(windowGlassMat.userData.windowUniforms.uWindowNight.value < 0.1);
    assert.ok(windowGlassMat.userData.windowUniforms.uWindowBackup.value > windowGlassMat.userData.windowUniforms.uWindowNight.value);

    city.dispose();
  } finally {
    globalThis.fetch = oldFetch;
    world.free();
  }
});

test('all house window messages and stamps encode cleanly into the bitmap font', () => {
  for (const [group, items] of Object.entries(HOUSE_MESSAGES)) {
    for (const entry of items) {
      const encoded = encodeWindowMessage(entry);
      assert.ok(encoded.width >= 3 && encoded.width <= 250, `${group} entry width in range`);
      assert.ok(encoded.litPixels >= 5, `${group} entry lights up pixels`);
      assert.equal(encoded.height, Array.isArray(entry) && entry.length > 1 ? 11 : 5);
    }
  }
});

test('talking windows scroll marquee under direct gaze, pick contextual lines, and fit 2-row stamps', () => {
  const uniforms = {
    uPanopticonOrigin: { value: new THREE.Vector3() },
    uPanopticonAxis: { value: new THREE.Vector2() },
    uPanopticonNormal: { value: new THREE.Vector2() },
    uPanopticonStep: { value: new THREE.Vector2() },
    uPanopticonBounds: { value: new THREE.Vector4() },
    uPanopticonScroll: { value: new THREE.Vector3() },
    uPanopticonBitmap: { value: null },
  };
  const tower = {
    id: 'tower-25',
    building: 'apartments',
    height: 77.5,
    center: new THREE.Vector3(0, 0, 80),
    footprint: [[-25, 72], [25, 72], [25, 88], [-25, 88]],
  };
  // rng = 0.5 selects marquee (> 0.28) and contextual category (< 0.72)
  const ctrl = createPanopticonController([tower], [uniforms], () => true, () => 0.5);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
  camera.position.set(0, 25, 0);
  camera.lookAt(0, 40, 80);
  camera.updateMatrixWorld();

  const playerState = { position: new THREE.Vector3(0, 25, 0), mode: 'wallclimb', patrolPhase: 'off', fishCaught: 0 };
  for (let i = 0; i < 60; i++) ctrl.update(1 / 60, playerState, camera, 0, 0, 0);
  const st1 = ctrl.getState();
  assert.equal(st1.towerId, 'tower-25');
  assert.equal(st1.mode, 'marquee');
  assert.equal(st1.category, 'parkour');
  assert.ok(HOUSE_MESSAGES.parkour.includes(st1.text), 'wallclimb picks parkour message');
  assert.ok(uniforms.uPanopticonScroll.value.z > 0.85, 'direct gaze keeps display bright and readable');
  assert.ok(uniforms.uPanopticonAxis.value.x < -0.9, 'text axis points to viewer right so glyphs are unmirrored');

  const startScroll = uniforms.uPanopticonScroll.value.x;
  for (let i = 0; i < 60; i++) ctrl.update(1 / 60, playerState, camera, 0, 0, 0);
  assert.ok([5, 6].includes(uniforms.uPanopticonScroll.value.x - startScroll), 'marquee advances in whole window columns');

  // Catching a fish finishes the active phrase and switches to a fish message
  playerState.fishCaught = 1;
  playerState.mode = 'ground';
  for (let i = 0; i < 120; i++) ctrl.update(1 / 60, playerState, camera, 0, 0, 0);
  assert.equal(ctrl.getState().category, 'fish');
  assert.ok(HOUSE_MESSAGES.fish.includes(ctrl.getState().text));

  // rng = 0.1 selects a 2-row stamp (< 0.28) on tall >= 17-floor towers
  const stampCtrl = createPanopticonController([tower], [uniforms], () => true, () => 0.1);
  for (let i = 0; i < 60; i++) stampCtrl.update(1 / 60, { position: new THREE.Vector3(0, 2, 0), mode: 'ground' }, camera, 0, 0, 0);
  assert.equal(stampCtrl.getState().mode, 'stamp');
  assert.equal(uniforms.uPanopticonScroll.value.y, 11, '2-row stamp spans 11 bitmap rows');
});

test('window glow shader samples one bitmap column per window in the vertex shader', () => {
  for (const mode of ['landmark', 'city-window', 'city-balcony']) {
    const mat = new THREE.MeshStandardMaterial();
    attachWindowGlowShader(mat, mode);
    const shader = {
      uniforms: {},
      vertexShader: '#include <common>\n#include <begin_vertex>',
      fragmentShader: '#include <common>\n#include <color_fragment>\n#include <emissivemap_fragment>',
    };
    mat.onBeforeCompile(shader);
    assert.match(shader.vertexShader, /float colIdx = floor\(gx \+ uPanopticonScroll.x \+ 0\.001\);/);
    assert.match(shader.vertexShader, /texture2D\(uPanopticonBitmap, uv\)/);
    assert.doesNotMatch(shader.fragmentShader, /uPanopticonBitmap/);
    mat.dispose();
  }
});
