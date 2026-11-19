import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

test('the textured portrait meets its triangle budget and keeps a solid scalp when the braid unwinds', async () => {
  const data = await readFile(new URL('../public/assets/characters/hero.glb', import.meta.url));
  const json = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)).toString());
  assert.ok(json.buffers.every(buffer => !buffer.uri), 'asset loads entirely offline');
  assert.equal(json.images?.length, 4, 'face and braid each have a colour map and a normal map');
  assert.ok(json.images.every(image => image.mimeType === 'image/png' && Number.isInteger(image.bufferView)),
    'all baked maps are embedded PNGs');
  const loader = new GLTFLoader().register(() => ({ name: 'test-texture', loadTexture: () => Promise.resolve(new THREE.Texture()) }));
  const { scene } = await loader.parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '');
  const head = scene.getObjectByName('Head'), crown = scene.getObjectByName('Crown');
  let triangles = 0;
  head.traverse(mesh => {
    if (!mesh.isMesh) return;
    triangles += (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3;
    assert.ok(mesh.material.map?.isTexture && mesh.material.normalMap?.isTexture, mesh.name);
  });
  assert.ok(triangles >= 7000 && triangles <= 20000, `head and braid triangles: ${triangles}`);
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
