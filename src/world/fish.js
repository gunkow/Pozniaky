import * as THREE from 'three';
import { inRing, segmentDistance } from '../life/routes.js';

const WATER_Y = 0.015;
const SHORE_MARGIN = 2.2;
const MAX_FISH = 64;

const SPECIES = [
  { species: 'carp', label: 'Короп', bodyColor: 0xd99432, bellyColor: 0xf4d68a, finColor: 0xc25824, length: 0.95, thickness: 0.24 },
  { species: 'perch', label: 'Окунь', bodyColor: 0x4e7a3f, bellyColor: 0xd6de9e, finColor: 0xd94b2b, length: 0.78, thickness: 0.21 },
  { species: 'crucian', label: 'Карась', bodyColor: 0xb7ab7a, bellyColor: 0xeae5cf, finColor: 0x9b794a, length: 0.72, thickness: 0.23 },
  { species: 'pike', label: 'Щука', bodyColor: 0x3b6647, bellyColor: 0xc9d7b8, finColor: 0x705b38, length: 1.15, thickness: 0.18 },
];

const ringsOf = (area) => [area.points, ...(area.holes || [])];

function inWaterArea(p, area) {
  if (!area?.points?.length) return false;
  if (!inRing(p, area.points)) return false;
  if (area.holes?.length) {
    for (const hole of area.holes) {
      if (inRing(p, hole)) return false;
    }
  }
  return true;
}

function boundaryDistance(p, area) {
  let minD = Infinity;
  for (const ring of ringsOf(area)) {
    for (let i = 0; i < ring.length; i++) {
      const d = segmentDistance(p, ring[i], ring[(i + 1) % ring.length]);
      if (d < minD) minD = d;
    }
  }
  return minD;
}

function areaBounds(points) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of points) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return [minX, maxX, minZ, maxZ];
}

function approxArea(points) {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, z1] = points[i];
    const [x2, z2] = points[(i + 1) % points.length];
    sum += x1 * z2 - x2 * z1;
  }
  return Math.abs(sum) * 0.5;
}

function createFishGeometries() {
  const bodyGeo = new THREE.SphereGeometry(0.5, 12, 8);
  bodyGeo.scale(0.32, 0.42, 1.0);

  const bellyGeo = new THREE.SphereGeometry(0.46, 10, 6);
  bellyGeo.scale(0.28, 0.28, 0.88);
  bellyGeo.translate(0, -0.07, 0.02);

  const dorsalGeo = new THREE.BufferGeometry();
  dorsalGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    0, 0.16, 0.16,
    0, 0.34, -0.05,
    0, 0.14, -0.24,
  ]), 3));
  dorsalGeo.computeVertexNormals();

  const tailGeo = new THREE.BufferGeometry();
  tailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    0, 0, 0,
    0, 0.24, -0.34,
    0, 0.03, -0.22,
    0, 0, 0,
    0, 0.03, -0.22,
    0, -0.24, -0.34,
  ]), 3));
  tailGeo.computeVertexNormals();

  const eyeGeo = new THREE.SphereGeometry(0.042, 6, 5);
  return { bodyGeo, bellyGeo, dorsalGeo, tailGeo, eyeGeo };
}

const ZHANDARKA_SKY_WAYPOINTS = [
  [-345, -275],
  [-220, -455],
  [25, -430],
  [125, -180],
  [205, 45],
  [315, 295],
  [185, 25],
  [85, -210],
  [-45, -450],
  [-245, -435],
];
const SKY_CARP_ALTITUDE = 49.6; // ~16th floor along Hryhorenka canyon
const SKY_CARP_FLIGHT_DUR = 104;
const SKY_CARP_PAUSE_DUR = 18;
const SKY_CARP_CYCLE = SKY_CARP_FLIGHT_DUR + SKY_CARP_PAUSE_DUR;

export function createFish({ scene, waterAreas = [], splashes = null, world = null, RAPIER = null }) {
  const group = new THREE.Group();
  group.name = 'lake fish';
  scene.add(group);

  let seed = 77319;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);

  const geometries = [];
  const materials = [];
  const shared = createFishGeometries();
  geometries.push(shared.bodyGeo, shared.bellyGeo, shared.dorsalGeo, shared.tailGeo, shared.eyeGeo);

  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x11161b, roughness: 0.25 });
  materials.push(eyeMat);

  const speciesMats = SPECIES.map((sp) => {
    const bodyMat = new THREE.MeshStandardMaterial({ color: sp.bodyColor, roughness: 0.38, metalness: 0.12 });
    const bellyMat = new THREE.MeshStandardMaterial({ color: sp.bellyColor, roughness: 0.48 });
    const finMat = new THREE.MeshStandardMaterial({ color: sp.finColor, roughness: 0.45, side: THREE.DoubleSide });
    materials.push(bodyMat, bellyMat, finMat);
    return { bodyMat, bellyMat, finMat };
  });

  const lakes = (waterAreas || []).filter((a) => a?.points?.length >= 3).map((area) => ({
    area,
    bounds: areaBounds(area.points),
    areaSq: approxArea(area.points),
  }));

  function sampleLakePoint(lake, minMargin = SHORE_MARGIN) {
    const [minX, maxX, minZ, maxZ] = lake.bounds;
    const margin = Math.min(minMargin, Math.max(0.4, Math.min(maxX - minX, maxZ - minZ) * 0.12));
    for (let attempt = 0; attempt < 48; attempt++) {
      const x = minX + random() * (maxX - minX);
      const z = minZ + random() * (maxZ - minZ);
      const p = [x, z];
      if (!inWaterArea(p, lake.area)) continue;
      if (boundaryDistance(p, lake.area) < margin) continue;
      return p;
    }
    // Fallback without strict margin if the lake is very narrow
    for (let attempt = 0; attempt < 32; attempt++) {
      const x = minX + random() * (maxX - minX);
      const z = minZ + random() * (maxZ - minZ);
      const p = [x, z];
      if (inWaterArea(p, lake.area)) return p;
    }
    return null;
  }

  const fishes = [];
  const totalArea = lakes.reduce((sum, l) => sum + l.areaSq, 0) || 1;
  let remainingBudget = MAX_FISH;

  for (let li = 0; li < lakes.length; li++) {
    const lake = lakes[li];
    if (remainingBudget <= 0) break;
    const share = Math.max(2, Math.round((lake.areaSq / totalArea) * MAX_FISH));
    const targetCount = Math.min(remainingBudget, li === 0 ? Math.max(6, share) : share);

    for (let i = 0; i < targetCount; i++) {
      const pt = sampleLakePoint(lake);
      if (!pt) continue;
      const spIdx = Math.floor(random() * SPECIES.length);
      const sp = SPECIES[spIdx];
      const mats = speciesMats[spIdx];
      const sizeScale = 0.85 + random() * 0.42;

      const mesh = new THREE.Group();
      mesh.name = `fish-${sp.species}`;
      const body = new THREE.Mesh(shared.bodyGeo, mats.bodyMat);
      const belly = new THREE.Mesh(shared.bellyGeo, mats.bellyMat);
      const dorsal = new THREE.Mesh(shared.dorsalGeo, mats.finMat);
      const tailPivot = new THREE.Group();
      tailPivot.position.set(0, 0, -0.44);
      const tail = new THREE.Mesh(shared.tailGeo, mats.finMat);
      tailPivot.add(tail);

      const eyeL = new THREE.Mesh(shared.eyeGeo, eyeMat);
      eyeL.position.set(-0.11, 0.06, 0.34);
      const eyeR = new THREE.Mesh(shared.eyeGeo, eyeMat);
      eyeR.position.set(0.11, 0.06, 0.34);

      mesh.add(body, belly, dorsal, tailPivot, eyeL, eyeR);
      mesh.scale.set(sp.thickness * 4.2 * sizeScale, sp.thickness * 4.2 * sizeScale, sp.length * sizeScale);
      const depth = -0.22 - random() * 0.38;
      mesh.position.set(pt[0], WATER_Y + depth, pt[1]);
      const heading = random() * Math.PI * 2;
      mesh.rotation.y = heading;
      group.add(mesh);

      fishes.push({
        id: fishes.length,
        lake,
        species: sp.species,
        label: sp.label,
        length: +(sp.length * sizeScale).toFixed(2),
        mesh,
        tailPivot,
        x: pt[0],
        y: WATER_Y + depth,
        z: pt[1],
        baseDepth: depth,
        heading,
        turnRate: (random() - 0.5) * 0.45,
        wanderTimer: 1 + random() * 3.5,
        speed: 1.4 + random() * 1.4,
        phase: random() * Math.PI * 2,
        rippleTimer: 2 + random() * 7,
        attracted: false,
        hooked: false,
        respawnTimer: 0,
      });
      remainingBudget--;
    }
  }

  let activeAttractFish = null;

  // 20m translucent Sky Tsar-Carp rising from Zhandarka and cruising the Hryhorenka canyon.
  let skyCarp = null;
  if (lakes.length > 0) {
    const zhandarka = lakes.find((l) => inWaterArea([-345, -275], l.area));
    const homeCenter = zhandarka
      ? [-345, -275]
      : [(lakes[0].bounds[0] + lakes[0].bounds[1]) * 0.5, (lakes[0].bounds[2] + lakes[0].bounds[3]) * 0.5];
    const pts = (zhandarka
      ? ZHANDARKA_SKY_WAYPOINTS
      : [0, 1, 2, 3, 4, 5].map((k) => [
          homeCenter[0] + Math.cos((k / 6) * Math.PI * 2) * 95,
          homeCenter[1] + Math.sin((k / 6) * Math.PI * 2) * 95,
        ])
    ).map(([x, z], idx, arr) => {
      const u = idx / arr.length;
      const alt = idx === 0
        ? WATER_Y - 4.5
        : idx === 1 || idx === arr.length - 1
          ? SKY_CARP_ALTITUDE * 0.62
          : SKY_CARP_ALTITUDE + Math.sin(u * Math.PI * 4) * 3.2;
      return new THREE.Vector3(x, alt, z);
    });
    const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.5);

    const tsarBodyMat = new THREE.MeshStandardMaterial({
      color: 0xe6a23c, emissive: 0x5c3608, emissiveIntensity: 0.42,
      roughness: 0.24, metalness: 0.14, transparent: true, opacity: 0.74,
    });
    const tsarBellyMat = new THREE.MeshStandardMaterial({
      color: 0xfff0b8, emissive: 0x4a3310, emissiveIntensity: 0.30,
      roughness: 0.32, transparent: true, opacity: 0.66,
    });
    const tsarFinMat = new THREE.MeshStandardMaterial({
      color: 0xff7b29, emissive: 0x7a2b08, emissiveIntensity: 0.58,
      roughness: 0.28, side: THREE.DoubleSide, transparent: true, opacity: 0.84,
    });
    materials.push(tsarBodyMat, tsarBellyMat, tsarFinMat);

    const mesh = new THREE.Group();
    mesh.name = 'sky-tsar-carp';
    const body = new THREE.Mesh(shared.bodyGeo, tsarBodyMat);
    const belly = new THREE.Mesh(shared.bellyGeo, tsarBellyMat);
    const dorsal = new THREE.Mesh(shared.dorsalGeo, tsarFinMat);
    dorsal.scale.set(1, 1.35, 1.25);
    const tailPivot = new THREE.Group();
    tailPivot.position.set(0, 0, -0.44);
    tailPivot.add(new THREE.Mesh(shared.tailGeo, tsarFinMat));
    for (const s of [-1, 1]) {
      const pect = new THREE.Mesh(shared.dorsalGeo, tsarFinMat);
      pect.position.set(s * 0.13, -0.06, 0.14);
      pect.rotation.set(0.2, 0, s * 1.18);
      pect.scale.set(0.8, 0.75, 0.75);
      mesh.add(pect);
      const eye = new THREE.Mesh(shared.eyeGeo, eyeMat);
      eye.position.set(s * 0.11, 0.06, 0.34);
      mesh.add(eye);
    }
    mesh.add(body, belly, dorsal, tailPivot);
    mesh.scale.set(5.6, 6.2, 20.0);
    mesh.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
    group.add(mesh);

    let kBody = null, kCollider = null;
    if (world && RAPIER) {
      kBody = world.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(homeCenter[0], -40, homeCenter[1]),
      );
      kCollider = world.createCollider(
        RAPIER.ColliderDesc.cuboid(1.65, 2.25, 6.4).setTranslation(0, 1.65, -0.4),
        kBody,
      );
    }

    const pos = new THREE.Vector3(homeCenter[0], WATER_Y - 4.5, homeCenter[1]);
    const finAnchor = new THREE.Vector3(homeCenter[0], WATER_Y - 2.0, homeCenter[1]);
    const prevFin = finAnchor.clone();
    const delta = new THREE.Vector3();
    const tangent = new THREE.Vector3(0, 0, 1);
    const quat = new THREE.Quaternion();
    const euler = new THREE.Euler(0, 0, 0, 'YXZ');

    skyCarp = {
      mesh,
      tailPivot,
      curve,
      homeCenter,
      cycleTime: 0,
      phase: 0,
      active: false,
      wasAboveWater: false,
      stepped: false,
      position: pos,
      finAnchor,
      delta,
      heading: 0,
      pitch: 0,
      body: kBody,
      collider: kCollider,
      colliderHandle: kCollider ? kCollider.handle : null,
      advance(dt, dusk = 0) {
        if (!(dt > 0)) { delta.set(0, 0, 0); return; }
        // Wake early if dusk approaches while resting underwater.
        if (this.cycleTime > SKY_CARP_FLIGHT_DUR && dusk > 0.15) {
          this.cycleTime = 0.05;
        } else {
          this.cycleTime = (this.cycleTime + dt) % SKY_CARP_CYCLE;
        }
        prevFin.copy(finAnchor);
        if (this.cycleTime <= SKY_CARP_FLIGHT_DUR) {
          const u = this.cycleTime / SKY_CARP_FLIGHT_DUR;
          curve.getPointAt(u, pos);
          curve.getTangentAt(u, tangent);
          this.heading = Math.atan2(tangent.x, tangent.z);
          this.pitch = THREE.MathUtils.clamp(-Math.asin(THREE.MathUtils.clamp(tangent.y, -0.85, 0.85)), -0.65, 0.65);
          this.phase += dt * 2.35;
          const sway = Math.sin(this.phase * 0.5) * 0.05;
          mesh.visible = pos.y > WATER_Y - 3.8;
          mesh.position.copy(pos);
          euler.set(this.pitch, this.heading, sway, 'YXZ');
          quat.setFromEuler(euler);
          mesh.quaternion.copy(quat);
          tailPivot.rotation.y = Math.sin(this.phase) * 0.30;

          const above = pos.y > WATER_Y + 0.2;
          if (above !== this.wasAboveWater) {
            this.wasAboveWater = above;
            splashes?.emitSplash?.({ x: pos.x, z: pos.z, vy: above ? 14 : -14 });
          }
          this.active = pos.y > 6.0;
          finAnchor.set(0, 2.35, -0.35).applyQuaternion(quat).add(pos);
          if (kBody) {
            const targetPos = this.active ? pos : { x: homeCenter[0], y: -40, z: homeCenter[1] };
            kBody.setTranslation(targetPos, true);
            kBody.setRotation(quat, true);
            kBody.setNextKinematicTranslation(targetPos);
            kBody.setNextKinematicRotation(quat);
          }
        } else {
          this.active = false;
          this.wasAboveWater = false;
          mesh.visible = false;
          pos.set(homeCenter[0], WATER_Y - 5, homeCenter[1]);
          finAnchor.copy(pos);
          if (kBody) {
            kBody.setTranslation({ x: homeCenter[0], y: -40, z: homeCenter[1] }, true);
            kBody.setNextKinematicTranslation({ x: homeCenter[0], y: -40, z: homeCenter[1] });
          }
        }
        delta.subVectors(finAnchor, prevFin);
      },
      dispose() {
        if (kBody && world) {
          world.removeRigidBody(kBody);
          kBody = null;
          kCollider = null;
        }
      },
    };
    // Start right as the Tsar-Carp begins breaching Zhandarka so players can spot it early.
    skyCarp.cycleTime = 1.5;
    skyCarp.advance(0.016, 0);
    skyCarp.delta.set(0, 0, 0);
  }

  function findLakeAt(x, z) {
    for (const lake of lakes) {
      if (inWaterArea([x, z], lake.area)) return lake;
    }
    return null;
  }

  function attractTo(x, z, dt = 0.016) {
    const lake = findLakeAt(x, z);
    if (!lake) return { fish: null, distance: Infinity, arrived: false };

    // Reuse previously attracted fish if still valid & available in same lake
    let fish = activeAttractFish && !activeAttractFish.hooked && activeAttractFish.respawnTimer <= 0 && activeAttractFish.lake === lake
      ? activeAttractFish
      : null;

    if (!fish) {
      let bestDist = Infinity;
      for (const f of fishes) {
        if (f.hooked || f.respawnTimer > 0 || f.lake !== lake) continue;
        const d = Math.hypot(f.x - x, f.z - z);
        if (d < bestDist) {
          bestDist = d;
          fish = f;
        }
      }
      if (!fish) return { fish: null, distance: Infinity, arrived: false };

      // If the nearest roaming fish in a huge lake is > 18m away, smoothly reposition it to an open spot 9..14m away
      if (bestDist > 18) {
        for (let a = 0; a < 16; a++) {
          const ang = random() * Math.PI * 2;
          const dist = 9 + random() * 5;
          const nx = x + Math.cos(ang) * dist;
          const nz = z + Math.sin(ang) * dist;
          if (inWaterArea([nx, nz], lake.area) && boundaryDistance([nx, nz], lake.area) >= 1.2) {
            fish.x = nx;
            fish.z = nz;
            fish.heading = Math.atan2(x - nx, z - nz);
            break;
          }
        }
      }
      activeAttractFish = fish;
    }

    fish.attracted = true;
    const dx = x - fish.x;
    const dz = z - fish.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.2) {
      const targetHeading = Math.atan2(dx, dz);
      let diff = targetHeading - fish.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      fish.heading += diff * Math.min(1, dt * 7);
      const stepSpeed = Math.min(10.5, 4.5 + dist * 0.45);
      const stepDist = Math.min(dist, stepSpeed * dt);
      const nx = fish.x + Math.sin(fish.heading) * stepDist;
      const nz = fish.z + Math.cos(fish.heading) * stepDist;
      if (inWaterArea([nx, nz], lake.area)) {
        fish.x = nx;
        fish.z = nz;
      }
    }
    fish.y = THREE.MathUtils.lerp(fish.y, WATER_Y - 0.08, Math.min(1, dt * 6));
    fish.phase += dt * 18;
    fish.mesh.visible = true;
    fish.mesh.position.set(fish.x, fish.y, fish.z);
    fish.mesh.rotation.set(-0.08, fish.heading, 0);
    fish.tailPivot.rotation.y = Math.sin(fish.phase) * 0.55;

    return { fish, distance: dist, arrived: dist <= 1.0 };
  }

  function releaseAttract() {
    if (activeAttractFish) {
      activeAttractFish.attracted = false;
      activeAttractFish = null;
    }
  }

  function startReel(fishObj, pos, pitch = 0.5) {
    if (!fishObj) return;
    fishObj.hooked = true;
    fishObj.attracted = false;
    fishObj.mesh.visible = true;
    fishObj.x = pos.x;
    fishObj.y = pos.y;
    fishObj.z = pos.z;
    fishObj.mesh.position.copy(pos);
    fishObj.mesh.rotation.set(pitch, fishObj.heading, Math.sin(fishObj.phase) * 0.25);
    fishObj.tailPivot.rotation.y = Math.sin((fishObj.phase += 0.45)) * 0.72;
  }

  function catchFish(fishObj) {
    const target = fishObj || activeAttractFish;
    activeAttractFish = null;
    if (!target) {
      const sp = SPECIES[Math.floor(random() * SPECIES.length)];
      return { species: sp.species, label: sp.label, length: sp.length };
    }
    target.hooked = false;
    target.attracted = false;
    target.respawnTimer = 11 + random() * 6;
    target.mesh.visible = false;
    return { species: target.species, label: target.label, length: target.length };
  }

  function reset() {
    activeAttractFish = null;
    for (const f of fishes) {
      f.attracted = false;
      f.hooked = false;
      f.respawnTimer = 0;
      const pt = sampleLakePoint(f.lake);
      if (pt) {
        f.x = pt[0];
        f.z = pt[1];
      }
      f.y = WATER_Y + f.baseDepth;
      f.mesh.visible = true;
    }
    if (skyCarp) {
      skyCarp.cycleTime = 1.5;
      skyCarp.advance(0.016, 0);
      skyCarp.delta.set(0, 0, 0);
    }
  }

  function step(dt, dusk = 0) {
    if (!skyCarp) return;
    skyCarp.stepped = true;
    skyCarp.advance(dt, dusk);
  }

  function update(dt, playerPosition = null, quality = 'high', dusk = 0) {
    const stepDt = Number.isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0;
    if (skyCarp) {
      if (!skyCarp.stepped) skyCarp.advance(stepDt, dusk);
      skyCarp.stepped = false;
    }
    const cullDist = quality === 'low' ? 140 : quality === 'medium' ? 220 : 310;

    for (const f of fishes) {
      if (f.respawnTimer > 0) {
        f.respawnTimer -= stepDt;
        f.mesh.visible = false;
        if (f.respawnTimer <= 0) {
          f.respawnTimer = 0;
          const pt = sampleLakePoint(f.lake);
          if (pt) {
            f.x = pt[0];
            f.z = pt[1];
            f.y = WATER_Y + f.baseDepth;
            f.heading = random() * Math.PI * 2;
          }
        }
        continue;
      }

      if (f.hooked || f.attracted) {
        // Controlled directly by attractTo / startReel this frame; clear attracted flag cleanly if not refreshed next step
        continue;
      }

      const distToPlayer = playerPosition
        ? Math.hypot(f.x - playerPosition.x, f.z - playerPosition.z)
        : 0;

      f.wanderTimer -= stepDt;
      if (f.wanderTimer <= 0) {
        f.wanderTimer = 1.4 + random() * 3.2;
        f.turnRate = (random() - 0.5) * 0.75;
        f.speed = 1.2 + random() * 1.8;
      }

      f.heading += f.turnRate * stepDt;
      const lookAhead = 2.6;
      const ax = f.x + Math.sin(f.heading) * lookAhead;
      const az = f.z + Math.cos(f.heading) * lookAhead;
      if (!inWaterArea([ax, az], f.lake.area) || boundaryDistance([ax, az], f.lake.area) < SHORE_MARGIN * 0.75) {
        f.heading += Math.PI * (0.45 + random() * 0.45);
        f.turnRate = (random() - 0.5) * 0.8;
      }

      const nx = f.x + Math.sin(f.heading) * f.speed * stepDt;
      const nz = f.z + Math.cos(f.heading) * f.speed * stepDt;
      if (inWaterArea([nx, nz], f.lake.area)) {
        f.x = nx;
        f.z = nz;
      } else {
        f.heading += Math.PI * 0.75;
      }

      f.phase += stepDt * (5.5 + f.speed * 3.2);
      const targetY = WATER_Y + f.baseDepth + Math.sin(f.phase * 0.25) * 0.07;
      f.y = THREE.MathUtils.lerp(f.y, targetY, Math.min(1, stepDt * 4));

      f.rippleTimer -= stepDt;
      if (f.rippleTimer <= 0) {
        f.rippleTimer = 4.5 + random() * 8.5;
        if (splashes && distToPlayer < 75 && f.y > WATER_Y - 0.35) {
          splashes.emitTreadRipple?.({ x: f.x, z: f.z });
        }
      }

      const vis = !playerPosition || distToPlayer <= cullDist;
      f.mesh.visible = vis;
      if (vis) {
        f.mesh.position.set(f.x, f.y, f.z);
        f.mesh.rotation.set(0, f.heading, Math.sin(f.phase * 0.5) * 0.05);
        f.tailPivot.rotation.y = Math.sin(f.phase) * 0.38;
      }
    }
  }

  return {
    group,
    fishes,
    skyCarp,
    isWaterPoint: (x, z) => !!findLakeAt(x, z),
    attractTo,
    releaseAttract,
    startReel,
    catchFish,
    reset,
    step,
    update,
    metrics() {
      let active = 0;
      for (const f of fishes) if (f.respawnTimer <= 0) active++;
      return { total: fishes.length, active, lakes: lakes.length, skyCarp: !!skyCarp?.active };
    },
    dispose() {
      skyCarp?.dispose();
      group.removeFromParent();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
