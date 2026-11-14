import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

test('the supplied portrait keeps a solid scalp when its sculpted braid unwinds', async () => {
  const data = await readFile(new URL('../public/assets/characters/hero.glb', import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '');
  const head = scene.getObjectByName('Head'), crown = scene.getObjectByName('Crown');
  assert.equal(head.userData.portrait_source, 'timoshe_v2.stl');
  assert.equal(crown.userData.portrait_source, 'timoshe_v2.stl');
  const fixed = head.children.filter(child => child !== crown);
  const bounds = fixed.map(child => new THREE.Box3().setFromObject(child));
  crown.scale.setScalar(.45);
  crown.rotation.y = 1.3;
  scene.updateMatrixWorld(true);
  fixed.forEach((child, i) => assert.ok(bounds[i].equals(new THREE.Box3().setFromObject(child)), 'all fixed portrait surfaces stay still'));
  for (const height of [.10, .22, .30]) {
    const origin = head.localToWorld(new THREE.Vector3(0, height, -.8));
    const ray = new THREE.Raycaster(origin, new THREE.Vector3(0, 0, 1), 0, 1);
    assert.ok(ray.intersectObjects(fixed, true).length, `scalp closes the head behind the braid at ${height}`);
  }
});
