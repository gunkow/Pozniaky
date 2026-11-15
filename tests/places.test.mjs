import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createCity } from '../src/world/city.js';
import {
  BEACH_POLYGON,
  BRIDGE_ENDPOINTS,
  FITNESS_CENTER,
  PICNIC_CENTER,
  PLAYGROUND_CENTER,
} from '../src/world/places.js';
import { createTraversal } from '../src/player/traversal.js';
import { locationName } from '../src/ui/hud.js';
import { groundClear, inRing, sampleSegment, segmentDistance } from '../src/life/routes.js';

const data = JSON.parse(await readFile(new URL('../public/data/poz.json', import.meta.url)));
await RAPIER.init();

function makeInput(yaw = 0) {
  return { keys: new Set(), pressed: new Set(), buttons: new Set(), pointerLocked: true, yaw, pitch: 0 };
}

test('Zhandarka bridge, courtyard slide, workout cage, and sandy beach with picnic integrate cleanly', async () => {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.timestep = 1 / 60;
  const scene = new THREE.Scene();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => data });
  try {
    const city = await createCity({ scene, world, RAPIER, quality: 'high' });
    world.step();

    for (const meshName of [
      'zhandarka bridge',
      'hryhorenka 12 playground',
      'courtyard street workout',
      'courtyard play and workout pads',
      'zhandarka sandy beach',
      'zhandarka beach paths and shallows',
      'zhandarka beach and picnic',
    ]) {
      const mesh = city.group.getObjectByName(meshName);
      assert.ok(mesh, meshName + ' exists');
      for (const attr of Object.values(mesh.geometry.attributes)) {
        assert.ok(attr.array.every(Number.isFinite), meshName + ' attributes are finite');
      }
    }

    assert.ok(city.landmarks.some(l => l.label === 'Міст Жандарка'));
    assert.ok(city.landmarks.some(l => l.label === 'Пляж Жандарка'));
    assert.equal(locationName(city, { x: -545.28, z: -263.85 }), 'Жандарка');
    assert.equal(locationName(city, { x: -226, z: -72 }), 'Жандарка');

    const [bA, bB] = BRIDGE_ENDPOINTS;
    const bridgeMid = sampleSegment(bA, bB, 0.5);
    assert.equal(groundClear(bridgeMid, city.waterAreas), false, 'bridge midpoint crosses actual lake polygon');

    const down = { x: 0, y: -1, z: 0 };
    for (const frac of [0.18, 0.35, 0.5, 0.65, 0.82]) {
      const [bx, bz] = sampleSegment(bA, bB, frac);
      const hit = world.castRay(new RAPIER.Ray({ x: bx, y: 3, z: bz }, down), 4, true);
      assert.ok(hit, 'bridge deck supports ray at t=' + frac);
      const surfaceY = 3 - hit.timeOfImpact;
      assert.ok(surfaceY > 0.75 && surfaceY < 0.95, 'bridge deck elevated above water: ' + surfaceY);
      assert.equal(city.colliderBuildings.has(hit.collider.handle), false, 'bridge collider is not treated as high-rise building');
    }

    const bridgeMesh = city.group.getObjectByName('zhandarka bridge');
    bridgeMesh.geometry.computeBoundingBox();
    assert.ok(bridgeMesh.geometry.boundingBox.max.y > 4.0, 'overhead ЖАНДАРКА arch rises above pedestrian headroom');

    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
    const bridgeYaw = Math.atan2(bB[0] - bA[0], bB[1] - bA[1]);
    const input = makeInput(bridgeYaw);
    const traversal = createTraversal({ world, RAPIER, camera, scene, city, input, character: 'hero' });
    const [startX, startZ] = sampleSegment(bA, bB, -0.04);
    traversal.reset(new THREE.Vector3(startX, 1.12, startZ));
    input.keys.add('KeyW');
    let crossedElevatedWater = false;
    for (let step = 0; step <= 190; step++) {
      traversal.update(1 / 60);
      world.step();
      traversal.afterStep(1 / 60);
      assert.notEqual(traversal.state.mode, 'swim', 'bridge keeps player dry above water at step ' + step);
      const overLake = !groundClear([traversal.state.position.x, traversal.state.position.z], city.waterAreas);
      if (overLake) {
        crossedElevatedWater = true;
        assert.ok(traversal.state.position.y > 1.8, 'elevated deck supports player over water');
      }
    }
    assert.ok(crossedElevatedWater, 'player physically crossed the water span');
    assert.ok(traversal.state.position.z > -238.5, 'player descended south ramp onto south bank');

    const slideHit = world.castRay(
      new RAPIER.Ray({ x: PLAYGROUND_CENTER[0], y: 3, z: PLAYGROUND_CENTER[1] }, down), 4, true,
    );
    assert.ok(slideHit && 3 - slideHit.timeOfImpact > 1.2, 'playground tower platform has physical support');
    const slideColors = city.group.getObjectByName('hryhorenka 12 playground').geometry.getAttribute('color');
    let hasRed = false, hasBlue = false, hasYellow = false;
    for (let i = 0; i < slideColors.count; i++) {
      const r = slideColors.getX(i), g = slideColors.getY(i), b = slideColors.getZ(i);
      if (r > 0.5 && g < 0.1 && b < 0.1) hasRed = true;
      if (b > 0.3 && r < 0.1) hasBlue = true;
      if (r > 0.6 && g > 0.45 && b < 0.1) hasYellow = true;
    }
    assert.ok(hasRed && hasBlue && hasYellow, 'playground slide uses red chute and blue-yellow frame');

    for (const road of city.roads) {
      for (let i = 1; i < road.points.length; i++) {
        assert.ok(
          segmentDistance(FITNESS_CENTER, road.points[i - 1], road.points[i]) > (road.width || 7) / 2 + 4,
          'fitness pad stays clear of roads',
        );
      }
    }
    const fitColors = city.group.getObjectByName('courtyard street workout').geometry.getAttribute('color');
    let hasGreenFence = false;
    for (let i = 0; i < fitColors.count; i++) {
      const r = fitColors.getX(i), g = fitColors.getY(i), b = fitColors.getZ(i);
      if (g > 0.05 && g > r * 2 && g > b * 1.5) { hasGreenFence = true; break; }
    }
    assert.ok(hasGreenFence, 'workout zone includes dark-green mesh fence');

    assert.ok(inRing([-226, -72], BEACH_POLYGON));
    const waterGroup = city.group.getObjectByName('lakes and shores');
    const mat4 = new THREE.Matrix4(), pos = new THREE.Vector3();
    for (const m of waterGroup.children.filter(c => c.isInstancedMesh && c.name === 'shore reeds')) {
      for (let i = 0; i < m.userData.fullCount; i++) {
        m.getMatrixAt(i, mat4);
        pos.setFromMatrixPosition(mat4).add(m.position);
        assert.equal(
          pos.x >= -246.5 && pos.x <= -207.5 && pos.z >= -87.5 && pos.z <= -49.5,
          false,
          'sandy beach entry stays clear of dense reed beds',
        );
      }
    }

    input.keys.clear();
    traversal.reset(new THREE.Vector3(-250, 1.15, -72));
    for (let step = 0; step < 20; step++) {
      traversal.update(1 / 60);
      world.step();
      traversal.afterStep(1 / 60);
    }
    assert.equal(traversal.state.mode, 'swim', 'entering lake off sandy beach switches to swim');

    let picnicColliderHit = false;
    for (let dx = -2; dx <= 0; dx += 0.35) {
      for (let dz = -0.5; dz <= 1.5; dz += 0.35) {
        const h = world.castRay(new RAPIER.Ray({ x: PICNIC_CENTER[0] + dx, y: 2, z: PICNIC_CENTER[1] + dz }, down), 2.5, true);
        if (h && 2 - h.timeOfImpact > 0.35) picnicColliderHit = true;
      }
    }
    assert.ok(picnicColliderHit, 'picnic mangal/log has physical collision');

    traversal.dispose();
    city.dispose();
    assert.equal(scene.children.length, 0);
    assert.equal(world.colliders.len(), 0);
  } finally {
    globalThis.fetch = oldFetch;
    world.free();
  }
});
