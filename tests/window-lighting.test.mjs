import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createCity } from '../src/world/city.js';
import { createLandmarkFacades } from '../src/world/facades.js';
import { buildingNightScale, encodeWindowNightScale, lightingMix } from '../src/world/window-lighting.js';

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
