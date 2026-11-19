import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createCity, wallOutsideNormal } from '../src/world/city.js';
import { BUILDING_STYLES } from '../src/world/facades.js';
import {
  BEACH_POLYGON,
  BRIDGE_ENDPOINTS,
  CUSTOM_MODELED_IDS,
  DNIPROVA_SCRUB_CENTER,
  FITNESS_CENTER,
  H12_ENTRANCE_EDGES,
  H12_ENTRANCE_ZONES,
  H16_PARKING_POLYGON,
  MCDONALDS_CENTER,
  NOVUS_CENTER,
  PICNIC_CENTER,
  PLAYGROUND_CENTER,
  POZNIAKY_SKY_CENTER,
  SCHOOL_CENTER,
  STOREFRONTS_URLIVSKA23_CENTER,
  USPENIE_CHURCH_CENTER,
  isPrivateSectorHouse,
  parkedCarPlacements,
} from '../src/world/places.js';
import { createTraversal } from '../src/player/traversal.js';
import { createLife } from '../src/life/index.js';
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

test('School 111, Urlivska storefronts, Dniprova scrubland, parking lots, and interactive cars work end to end', async () => {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.timestep = 1 / 60;
  const scene = new THREE.Scene();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => data });
  try {
    const city = await createCity({ scene, world, RAPIER, quality: 'high' });
    const input = makeInput(0);
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
    const traversal = createTraversal({ world, RAPIER, camera, scene, city, input, character: 'hero' });
    const messages = [];
    const life = createLife({ scene, city, world, RAPIER, input, onMessage: m => messages.push(m) });
    world.step();

    for (const meshName of [
      'school 111 asphalt yard',
      'school 111 soccer pitch',
      'school 111 basketball court',
      'school 111 territory',
      'urlivska storefront sidewalks',
      'urlivska ground-floor storefronts',
      'fenced parking lots asphalt',
      'parking lot fences and booths',
      'dniprova scrubland trails',
      'dniprova overgrown scrubland',
    ]) {
      const mesh = city.group.getObjectByName(meshName);
      assert.ok(mesh, meshName + ' exists');
      for (const attr of Object.values(mesh.geometry.attributes)) {
        assert.ok(attr.array.every(Number.isFinite), meshName + ' attributes are finite');
      }
    }

    for (const label of ['Школа №111', 'Вітрини на Урлівській', 'Стоянка на Григоренка', 'Зарості на Дніпровій']) {
      assert.ok(city.landmarks.some(l => l.label === label), 'landmark ' + label);
    }

    // School #111 south gateway facing Zhandarka Bridge remains open while perimeter fence has colliders.
    const gateShape = new RAPIER.Capsule(0.65, 0.32);
    assert.equal(
      world.intersectionWithShape({ x: -510.0, y: 1.15, z: -320.0 }, { x: 0, y: 0, z: 0, w: 1 }, gateShape),
      null,
      'School #111 south gate facing Zhandarka Bridge is unobstructed',
    );
    const schoolColors = city.group.getObjectByName('school 111 territory').geometry.getAttribute('color');
    let hasSchoolBlue = false;
    for (let i = 0; i < schoolColors.count; i++) {
      if (schoolColors.getZ(i) > 0.35 && schoolColors.getZ(i) > schoolColors.getX(i) * 1.5) { hasSchoolBlue = true; break; }
    }
    assert.ok(hasSchoolBlue && Math.hypot(SCHOOL_CENTER[0] - (-501.4), SCHOOL_CENTER[1] - (-345.0)) < 1);

    // Storefronts on Urlivska 23 include bright green pharmacy cross and warm display windows.
    const shopColors = city.group.getObjectByName('urlivska ground-floor storefronts').geometry.getAttribute('color');
    let hasPharmacyGreen = false, hasWarmWindow = false;
    for (let i = 0; i < shopColors.count; i++) {
      const r = shopColors.getX(i), g = shopColors.getY(i), b = shopColors.getZ(i);
      if (g > 0.45 && r < 0.05 && b < 0.2) hasPharmacyGreen = true;
      if (r > 0.7 && g > 0.5 && b < 0.35) hasWarmWindow = true;
    }
    assert.ok(hasPharmacyGreen && hasWarmWindow && STOREFRONTS_URLIVSKA23_CENTER[0] < -770);
    assert.ok(DNIPROVA_SCRUB_CENTER[0] < -190 && inRing([95, -215], H16_PARKING_POLYGON));

    // Parked cars: valid placements + interactive driving (E), roof bounce, dynamic skid, and car alarm.
    const placements = parkedCarPlacements(data);
    assert.ok(placements.length >= 25, 'parked cars populate Hryhorenka and Urlivska');
    assert.equal(life.metrics().parkedCars, placements.length);

    // Pick a courtyard car with open driving room around [-61, -257].
    const cars0 = life.parkedCars();
    const driveCar = cars0.find(c => Math.hypot(c.position[0] - (-61), c.position[2] - (-257)) < 2) || cars0[0];
    const startCarPos = [...driveCar.position];
    traversal.reset(new THREE.Vector3(startCarPos[0] - 1.8, 1.12, startCarPos[2]));
    life.beforeStep(1 / 60, traversal);
    traversal.update(1 / 60);
    world.step();
    traversal.afterStep(1 / 60);
    life.afterStep(1 / 60, traversal);

    assert.match(life.getInteraction(traversal.state), /Сісти за кермо/);
    assert.equal(life.interact(traversal.state), true);
    assert.equal(life.metrics().driving, true);
    assert.match(life.getInteraction(traversal.state), /Вийти з машини/);

    input.keys.add('KeyW');
    input.keys.add('KeyA');
    for (let step = 0; step < 65; step++) {
      life.beforeStep(1 / 60, traversal);
      traversal.update(1 / 60);
      world.step();
      traversal.afterStep(1 / 60);
      life.afterStep(1 / 60, traversal);
      life.update(1 / 60, traversal.state, step / 60);
    }
    input.keys.clear();
    assert.equal(traversal.state.mode, 'drive');
    assert.ok(traversal.state.speed > 5, 'driven car accelerates smoothly');
    const movedCar = life.parkedCars().find(c => c.id === driveCar.id);
    const drivenDist = Math.hypot(movedCar.position[0] - startCarPos[0], movedCar.position[2] - startCarPos[2]);
    assert.ok(drivenDist > 5, 'car physically drives across the courtyard: ' + drivenDist);
    assert.notEqual(movedCar.yaw, driveCar.yaw, 'A/D steering rotates car heading while driving');

    // Exit the car with E and verify clean dismount outside the chassis.
    assert.equal(life.interact(traversal.state), true);
    assert.equal(life.metrics().driving, false);
    assert.equal(traversal.state.mode, 'ground');
    assert.equal(
      world.intersectionWithShape(traversal.body.translation(), { x: 0, y: 0, z: 0, w: 1 }, gateShape, undefined, undefined, traversal.collider, traversal.body),
      null,
      'exiting car places player in unobstructed space',
    );

    // Roof drop onto a second parked car: verify upward bounce, suspension jolt, and car alarm!
    const bounceCar = life.parkedCars().find(c => c.id !== driveCar.id);
    traversal.reset(new THREE.Vector3(bounceCar.position[0], 4.6, bounceCar.position[2]));
    let bounced = false;
    for (let step = 0; step < 50; step++) {
      life.beforeStep(1 / 60, traversal);
      traversal.update(1 / 60);
      world.step();
      traversal.afterStep(1 / 60);
      life.afterStep(1 / 60, traversal);
      life.update(1 / 60, traversal.state, 2 + step / 60);
      if (step > 5 && traversal.state.velocity.y > 14) {
        bounced = true;
        break;
      }
    }
    assert.ok(bounced, 'landing on parked car roof bounces player upward');
    const bouncedSnap = life.parkedCars().find(c => c.id === bounceCar.id);
    assert.ok(bouncedSnap.alarm > 1.5 && bouncedSnap.alarm <= 2.0, 'hard roof landing triggers 2-second car alarm');
    assert.ok(bouncedSnap.joltY !== 0, 'roof impact compresses suspension');

    // High-speed side impact into a third parked car: verify dynamic skid + alarm!
    const skidCar = life.parkedCars().find(c => c.id !== driveCar.id && c.id !== bounceCar.id);
    const skidBefore = [...skidCar.position];
    traversal.reset(new THREE.Vector3(skidBefore[0] - 2.2, 1.08, skidBefore[2]));
    traversal.body.setLinvel({ x: 18, y: 0, z: 0 }, true);
    for (let step = 0; step < 25; step++) {
      life.beforeStep(1 / 60, traversal);
      world.step();
      traversal.afterStep(1 / 60);
      life.afterStep(1 / 60, traversal);
      life.update(1 / 60, traversal.state, 4 + step / 60);
    }
    const skidAfter = life.parkedCars().find(c => c.id === skidCar.id);
    assert.ok(Math.hypot(skidAfter.position[0] - skidBefore[0], skidAfter.position[2] - skidBefore[2]) > 0.4, 'high-speed impact dynamically shoves parked car');
    assert.ok(skidAfter.alarm > 1.0 && skidAfter.alarm <= 2.0, 'high-speed impact triggers 2-second car alarm');
    for (let step = 0; step < 120; step++) {
      life.update(1 / 60, traversal.state, 4.5 + step / 60);
    }
    const alarmEnded = life.parkedCars().find(c => c.id === skidCar.id);
    assert.equal(alarmEnded.alarm, 0, 'car alarm stops after 2 seconds');
    assert.equal(life.metrics().carAlarms, 0, 'all car alarms clear after 2 seconds');
    assert.ok(messages.length >= 2, 'car interactions emit Ukrainian neighborhood toasts');

    life.dispose();
    traversal.dispose();
    city.dispose();
    assert.equal(scene.children.length, 0);
    assert.equal(world.colliders.len(), 0);
  } finally {
    globalThis.fetch = oldFetch;
    world.free();
  }
});

test('Hryhorenka 12 places all 3 modeled entrance porches on the NW side with entrance #1 at the spawn corner', async () => {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.timestep = 1 / 60;
  const scene = new THREE.Scene();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => data });
  try {
    const city = await createCity({ scene, world, RAPIER, quality: 'high' });
    world.step();

    for (const meshName of [
      'hryhorenka 12 entrance masonry',
      'hryhorenka 12 entrance roofs',
      'hryhorenka 12 entrances',
    ]) {
      const mesh = city.group.getObjectByName(meshName);
      assert.ok(mesh, meshName + ' exists');
      for (const attr of Object.values(mesh.geometry.attributes)) {
        assert.ok(attr.array.every(Number.isFinite), meshName + ' attributes are finite');
      }
    }

    const h12 = data.buildings.find(b => b.id === 'way/336648844');
    assert.ok(h12);
    const e1A = h12.points[15];
    const e1B = h12.points[16];
    const [nx1, nz1] = wallOutsideNormal(h12, e1A, e1B);
    const e1MidX = (e1A[0] + e1B[0]) / 2;
    const e1MidZ = (e1A[1] + e1B[1]) / 2;
    assert.ok(
      Math.hypot(city.spawn.x - (e1MidX + nx1 * 6), city.spawn.z - (e1MidZ + nz1 * 6)) < 0.1,
      'spawn stands 6m outside edge 15 (1st entrance around the second right corner)',
    );

    const down = { x: 0, y: -1, z: 0 };
    assert.equal(H12_ENTRANCE_EDGES.length, 3);
    assert.equal(H12_ENTRANCE_ZONES.length, 3);

    for (const edgeIdx of H12_ENTRANCE_EDGES) {
      const pA = h12.points[edgeIdx];
      const pB = h12.points[(edgeIdx + 1) % h12.points.length];
      const [nx, nz] = wallOutsideNormal(h12, pA, pB);
      const yaw = Math.atan2(nx, nz);
      const ox = (pA[0] + pB[0]) / 2;
      const oz = (pA[1] + pB[1]) / 2;
      const toWorld = (lx, lz) => [
        ox + lx * Math.cos(yaw) + lz * Math.sin(yaw),
        oz - lx * Math.sin(yaw) + lz * Math.cos(yaw),
      ];

      // Roof canopy hit (~3.2m height)
      const [rx, rz] = toWorld(-0.9, 1.5);
      const roofHit = world.castRay(new RAPIER.Ray({ x: rx, y: 4.5, z: rz }, down), 4.5, true);
      assert.ok(roofHit, 'porch roof exists at edge ' + edgeIdx);
      const roofY = 4.5 - roofHit.timeOfImpact;
      assert.ok(roofY > 3.0 && roofY < 3.5, 'porch roof elevation around 3.2m: ' + roofY);
      assert.equal(city.colliderBuildings.has(roofHit.collider.handle), false, 'porch collider is separate from main building prism');

      // Raised vestibule landing below roof (~0.96m height)
      const [lx, lz] = toWorld(0.85, 1.2);
      const landingHit = world.castRay(new RAPIER.Ray({ x: lx, y: 2.2, z: lz }, down), 2.5, true);
      assert.ok(landingHit, 'vestibule landing supports player at edge ' + edgeIdx);
      const landingY = 2.2 - landingHit.timeOfImpact;
      assert.ok(landingY > 0.90 && landingY < 1.02, 'landing height ~0.96m: ' + landingY);

      // Sloped wheelchair ramp midpoint (~0.5m height)
      const [wx, wz] = toWorld(3.75, 2.25);
      const rampHit = world.castRay(new RAPIER.Ray({ x: wx, y: 2.0, z: wz }, down), 2.2, true);
      assert.ok(rampHit, 'wheelchair ramp supports player at edge ' + edgeIdx);
      const rampY = 2.0 - rampHit.timeOfImpact;
      assert.ok(rampY > 0.35 && rampY < 0.65, 'ramp midpoint height ~0.5m: ' + rampY);

      // Spawn-facing stairs midpoint (~0.48m height)
      const [sx, sz] = toWorld(0.64, 2.90);
      const stairHit = world.castRay(new RAPIER.Ray({ x: sx, y: 2.0, z: sz }, down), 2.2, true);
      assert.ok(stairHit, 'front stairs slope supports player at edge ' + edgeIdx);
      const stairY = 2.0 - stairHit.timeOfImpact;
      assert.ok(stairY > 0.30 && stairY < 0.70, 'front stairs midpoint ~0.48m: ' + stairY);
    }

    // Physical walk test: walk forward toward entrance #1 stairs and climb onto the raised landing
    const facingDir = new THREE.Vector3(-nx1, 0, -nz1).normalize();
    const walkYaw = Math.atan2(facingDir.x, facingDir.z);
    const e1Yaw = Math.atan2(nx1, nz1);
    const input = makeInput(walkYaw);
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
    const traversal = createTraversal({ world, RAPIER, camera, scene, city, input, character: 'hero' });
    const approachX = e1MidX + 0.64 * Math.cos(e1Yaw) + 4.4 * Math.sin(e1Yaw);
    const approachZ = e1MidZ - 0.64 * Math.sin(e1Yaw) + 4.4 * Math.cos(e1Yaw);
    traversal.reset(new THREE.Vector3(approachX, 1.12, approachZ));
    input.keys.add('KeyW');
    let maxY = 0;
    for (let step = 0; step < 90; step++) {
      traversal.update(1 / 60);
      world.step();
      traversal.afterStep(1 / 60);
      maxY = Math.max(maxY, traversal.state.position.y);
    }
    assert.ok(maxY > 1.85, 'player can walk straight up front stairs onto ~0.96m porch landing (center y > 1.85, got ' + maxY + ')');

    const messages = [];
    const life = createLife({ scene, city, world, RAPIER, input, onMessage: m => messages.push(m) });
    const grandmaGroup = scene.getObjectByName('Grandma balcony');
    assert.ok(grandmaGroup, 'grandma group exists');
    assert.ok(
      grandmaGroup.position.y > 0.90 && grandmaGroup.position.y < 1.05,
      'grandma is seated on the 0.96m porch landing, NOT on top of the 3.2m roof: y=' + grandmaGroup.position.y,
    );
    assert.ok(
      Math.hypot(grandmaGroup.position.x - e1MidX, grandmaGroup.position.z - e1MidZ) < 3.0,
      'grandma sits inside entrance #1 vestibule',
    );
    life.update(0.1, { position: traversal.state.position }, 0.1);
    assert.equal(messages.length, 1, 'grandma greets player inside the entrance porch');

    life.dispose();
    traversal.dispose();
    city.dispose();
    assert.equal(scene.children.length, 0);
    assert.equal(world.colliders.len(), 0);
  } finally {
    globalThis.fetch = oldFetch;
    world.free();
  }
});

test('district commercial, sacred, private-sector houses, and transit streetscape integrate cleanly', async () => {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.timestep = 1 / 60;
  const scene = new THREE.Scene();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => data });
  try {
    const city = await createCity({ scene, world, RAPIER, quality: 'high' });
    world.step();

    for (const meshName of [
      'district commercial and church landmarks',
      'private sector houses',
      'district streetscape and transit stops',
    ]) {
      const mesh = city.group.getObjectByName(meshName);
      assert.ok(mesh, meshName + ' exists');
      for (const attr of Object.values(mesh.geometry.attributes)) {
        assert.ok(attr.array.every(Number.isFinite), meshName + ' attributes finite');
      }
    }

    for (const label of [
      'ТЦ «NOVUS»',
      'ТРЦ «Pozniaky Sky» / VARUS',
      'Храм Успіння Пресвятої Богородиці',
      "McDonald's",
    ]) {
      assert.ok(city.landmarks.some(l => l.label === label), 'landmark present: ' + label);
    }

    const civicMesh = city.group.getObjectByName('district commercial and church landmarks');
    civicMesh.geometry.computeBoundingBox();
    assert.ok(civicMesh.geometry.boundingBox.max.y > 22, 'Uspenie church onion domes rise above 18.6m parapet');

    const civicColors = civicMesh.geometry.getAttribute('color');
    const civicPos = civicMesh.geometry.getAttribute('position');
    let hasBlueDomeHigh = false;
    for (let i = 0; i < civicPos.count; i++) {
      if (civicPos.getY(i) > 19.5 && civicColors.getZ(i) > 0.35 && civicColors.getZ(i) > civicColors.getX(i) * 2) {
        hasBlueDomeHigh = true;
        break;
      }
    }
    assert.ok(hasBlueDomeHigh, 'sky-blue Orthodox domes render atop church roof');

    const privateHouses = data.buildings.filter(isPrivateSectorHouse);
    assert.ok(privateHouses.length >= 45, 'private sector filter matches Dniprova/Boika/Zovnishnia/Baturynska houses');
    const privateMesh = city.group.getObjectByName('private sector houses');
    privateMesh.geometry.computeBoundingBox();
    assert.ok(privateMesh.geometry.boundingBox.max.y > 4.2, 'private houses receive pitched roofs above 3.1m eaves');

    assert.ok(NOVUS_CENTER[0] > 40 && POZNIAKY_SKY_CENTER[0] > 150 && USPENIE_CHURCH_CENTER[0] < -350 && MCDONALDS_CENTER[1] < -500);

    // Every single P1 building in poz.json is covered either by a photo-matched facade or a custom places.js model.
    assert.ok(CUSTOM_MODELED_IDS.size >= 146, 'CUSTOM_MODELED_IDS covers kiosks, substations, garages, canopies, and border retail');
    const unmodeledP1 = data.buildings.filter(b => b.priority === 1 && !BUILDING_STYLES[b.id] && !CUSTOM_MODELED_IDS.has(b.id) && !isPrivateSectorHouse(b));
    assert.equal(unmodeledP1.length, 0, '100% of P1 structures are detailed');

    // Substations carry yellow HV diamond markers in commercial/utility mesh and lakeside viewing benches have physical colliders.
    let hasHvYellow = false;
    for (let i = 0; i < civicColors.count; i++) {
      if (civicColors.getX(i) > 0.7 && civicColors.getY(i) > 0.4 && civicColors.getZ(i) < 0.05) {
        hasHvYellow = true;
        break;
      }
    }
    assert.ok(hasHvYellow, 'substation HV diamond and warm commercial awnings render');

    const benchHit = world.castRay(new RAPIER.Ray({ x: -212.0, y: 2.0, z: -110.0 }, { x: 0, y: -1, z: 0 }), 2.5, true);
    assert.ok(benchHit && 2.0 - benchHit.timeOfImpact > 0.3, 'Zhandarka east shoreline viewing bench has physical collision');

    assert.equal(city.parcelLockers.length, 9, 'expanded Nova Poshta parcel lockers cover commercial and residential sectors');
    assert.equal(new Set(city.parcelLockers.map(lk => lk.id)).size, 9, 'each parcel locker sits at a distinct building');
    for (const lk of city.parcelLockers) {
      const lkHit = world.castRay(new RAPIER.Ray({ x: lk.x - lk.nx * 0.35, y: 3.0, z: lk.z - lk.nz * 0.35 }, { x: 0, y: -1, z: 0 }), 3.2, true);
      assert.ok(lkHit && 3.0 - lkHit.timeOfImpact > 2.1, 'parcel locker collider present at ' + lk.address);
    }

    city.dispose();
    assert.equal(scene.children.length, 0);
    assert.equal(world.colliders.len(), 0);
  } finally {
    globalThis.fetch = oldFetch;
    world.free();
  }
});

