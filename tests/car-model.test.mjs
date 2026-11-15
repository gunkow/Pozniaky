import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CAR_STYLES, buildCarChassisGeometry, buildCarDoorGeometry, buildDoorWindowGeometry } from '../src/life/car-model.js';

test('each body has clear wheel wells, a distinct roofline and room for the hinged doors', () => {
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const heights = [];
  for (const style of CAR_STYLES) {
    const shell = buildCarChassisGeometry({ style });
    shell.computeBoundingBox();
    heights.push(shell.boundingBox.max.y);
    const mesh = new THREE.Mesh(shell, material);
    for (const z of [-1.24, 1.24]) {
      const ray = new THREE.Raycaster(new THREE.Vector3(1.2, -.26, z), new THREE.Vector3(-1, 0, 0), 0, .44);
      assert.equal(ray.intersectObject(mesh).length, 0, style + ' wheel clearance');
    }
    const doorRay = new THREE.Raycaster(new THREE.Vector3(1.3, -.1, 0), new THREE.Vector3(-1, 0, 0), 0, .59);
    assert.equal(doorRay.intersectObject(mesh).length, 0);
    const closed = buildCarChassisGeometry({ style, includeFrontDoors: true });
    assert.ok(doorRay.intersectObject(new THREE.Mesh(closed, material)).length);
    closed.dispose();
    shell.dispose();
  }
  assert.equal(new Set(heights).size, CAR_STYLES.length);
  for (const side of [-1, 1]) {
    const hinge = new THREE.Group();
    const door = buildCarDoorGeometry(side), window = buildDoorWindowGeometry(side);
    hinge.position.set(side * .88, 0, .58);
    hinge.add(new THREE.Mesh(door, material), new THREE.Mesh(window, material));
    hinge.rotation.y = -side * 1.2;
    hinge.updateMatrixWorld();
    for (const mesh of hinge.children) {
      const bounds = new THREE.Box3().setFromObject(mesh);
      assert.ok(side > 0 ? bounds.max.x > 1.55 : bounds.min.x < -1.55);
      mesh.geometry.dispose();
    }
  }
  material.dispose();
});
