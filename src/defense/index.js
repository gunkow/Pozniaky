import * as THREE from 'three';
import { groundClear, inRing, segmentDistance } from '../life/routes.js';

export const DAY_DURATION = 55;
export const DUSK_DEPLOY_LEAD = 16;
export const CLEAR_DURATION = 11;
export const MUZZLE_SPEED = 200;
export const BULLET_GRAVITY = 10.5;
export const DRONE_HIT_RADIUS = 3.2;
const TURRET_HEIGHT = 18;

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-5, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function solidOnRoof(building, x, z, margin = 1.6) {
  const ring = building.footprint;
  if (!ring || ring.length < 3) return false;
  const holes = building.holes || [];
  const inside = (px, pz) => inRing([px, pz], ring) && !holes.some(h => inRing([px, pz], h));
  return inside(x, z)
    && inside(x + margin, z)
    && inside(x - margin, z)
    && inside(x, z + margin)
    && inside(x, z - margin);
}

export function findRoofSpot(building, avoidPoints = []) {
  const ring = building.footprint;
  if (!ring || ring.length < 3) return null;
  const outer = ring.map(([x, z]) => new THREE.Vector2(x, -z));
  const holes = (building.holes || []).map(h => h.map(([x, z]) => new THREE.Vector2(x, -z)));
  const verts = outer.concat(...holes);
  const triangles = THREE.ShapeUtils.triangulateShape(outer, holes);
  const candidates = [];
  for (const tri of triangles) {
    const [a, b, c] = tri.map(i => verts[i]);
    const area = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) * 0.5;
    if (area < 12) continue;
    const x = (a.x + b.x + c.x) / 3;
    const z = -(a.y + b.y + c.y) / 3;
    for (const [ox, oz] of [[0, 0], [3.5, 0], [-3.5, 0], [0, 3.5], [0, -3.5]]) {
      const px = x + ox, pz = z + oz;
      if (!solidOnRoof(building, px, pz, 1.7)) continue;
      if (avoidPoints.some(q => Math.hypot(px - q[0], pz - q[1]) < 4.8)) continue;
      candidates.push({ x: px, z: pz, area });
    }
  }
  if (!candidates.length) {
    const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length;
    const cz = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    if (solidOnRoof(building, cx, cz, 0.8)) return { x: cx, z: cz };
    return null;
  }
  candidates.sort((a, b) => b.area - a.area);
  return { x: candidates[0].x, z: candidates[0].z };
}

export function selectTurretSites(city, count = 6, center = null) {
  const tallBuildings = (city.buildings || []).filter(b => b.footprint?.length >= 3 && b.height >= 15);
  const buildings = tallBuildings.length >= count
    ? tallBuildings
    : (city.buildings || []).filter(b => b.footprint?.length >= 3 && b.height >= 10);
  if (!buildings.length) return [];

  const origin = center || city.spawn || new THREE.Vector3();
  const units = (city.roofServiceUnits || []).map(u => [u[0], u[2]]);

  const sites = [];
  const usedBuildings = new Set();
  const spotCache = new Map();
  const getSpot = (b) => {
    if (!spotCache.has(b)) spotCache.set(b, findRoofSpot(b, units));
    return spotCache.get(b);
  };

  const tryAdd = (b) => {
    if (!b || usedBuildings.has(b)) return false;
    const spot = getSpot(b);
    if (!spot) return false;
    if (sites.some(s => Math.hypot(s.position.x - spot.x, s.position.z - spot.z) < 52)) return false;
    usedBuildings.add(b);
    sites.push({
      id: `turret-${sites.length + 1}`,
      building: b,
      label: b.address || `Дах #${sites.length + 1}`,
      position: new THREE.Vector3(spot.x, b.height, spot.z),
    });
    return true;
  };

  const sortedByOrigin = [...buildings].sort((a, b) => {
    const da = Math.hypot(a.center.x - origin.x, a.center.z - origin.z);
    const db = Math.hypot(b.center.x - origin.x, b.center.z - origin.z);
    return da - db;
  });

  // First turret on the nearest rooftop to the player (or Hryhorenka 12 landmark when near spawn).
  const spawnLandmark = sortedByOrigin.find(b =>
    b.id === 'way/336648844' && Math.hypot(b.center.x - origin.x, b.center.z - origin.z) < 65,
  );
  const firstCandidate = spawnLandmark || sortedByOrigin.find(b => getSpot(b));
  let baseAngle = 0;
  if (firstCandidate && tryAdd(firstCandidate)) {
    const p = sites[0].position;
    const dx = p.x - origin.x, dz = p.z - origin.z;
    if (dx * dx + dz * dz > 1) baseAngle = Math.atan2(dz, dx);
  }

  // Place remaining turrets in a circle of angular sectors around the player on the nearest valid roofs.
  const localPool = sortedByOrigin.filter(b => {
    if (usedBuildings.has(b)) return false;
    const d = Math.hypot(b.center.x - origin.x, b.center.z - origin.z);
    return d <= 520;
  });

  for (let s = 1; s < count; s++) {
    const sectorAngle = baseAngle + (s * Math.PI * 2) / count;
    let best = null;
    let bestScore = -Infinity;
    for (const b of localPool) {
      if (usedBuildings.has(b)) continue;
      const spot = getSpot(b);
      if (!spot) continue;
      const minOther = sites.reduce(
        (m, site) => Math.min(m, Math.hypot(spot.x - site.position.x, spot.z - site.position.z)),
        Infinity,
      );
      if (minOther < 52) continue;
      const dx = spot.x - origin.x;
      const dz = spot.z - origin.z;
      const dist = Math.hypot(dx, dz);
      const ang = Math.atan2(dz, dx);
      const dAng = Math.abs(Math.atan2(Math.sin(ang - sectorAngle), Math.cos(ang - sectorAngle)));
      const heightBonus = Math.min(1, b.height / 65) * 14;
      // Strongly prefer the closest roofs in each radial sector around the player.
      const score = -dist - dAng * 105 + heightBonus;
      if (score > bestScore) {
        bestScore = score;
        best = b;
      }
    }
    if (best) tryAdd(best);
  }

  // Fallback fill if any angular sector was empty (e.g. near lake shore).
  if (sites.length < count) {
    for (const b of sortedByOrigin) {
      if (sites.length >= count) break;
      tryAdd(b);
    }
  }

  return sites;
}

export function selectDefenseTargets(city, turretSites = [], center = null) {
  const origin = center || city.spawn || new THREE.Vector3();
  const obstacles = [...(city.buildings || []), ...(city.waterAreas || [])];
  const roads = city.roads || [];
  const offRoad = (p, margin) => roads.every(r => {
    for (let i = 1; i < (r.points || []).length; i++) {
      if (segmentDistance(p, r.points[i - 1], r.points[i]) < (r.width || 7) / 2 + margin) return false;
    }
    return true;
  });

  const placedPoints = [];
  const farFromPlaced = (x, z, minSep = 36) =>
    placedPoints.every(([px, pz]) => Math.hypot(x - px, z - pz) >= minSep);

  const clearSpot = (anchor, minR, maxR, margin, preferAngle = 0, minSep = 36) => {
    for (let r = minR; r <= maxR; r += 14) {
      for (let k = 0; k < 16; k++) {
        const a = preferAngle + (k % 2 === 0 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 8);
        const p = [anchor.x + Math.cos(a) * r, anchor.z + Math.sin(a) * r];
        if (groundClear(p, obstacles, margin) && offRoad(p, margin) && farFromPlaced(p[0], p[1], minSep)) {
          return p;
        }
      }
    }
    return null;
  };

  const targets = [];

  // 1. Substation / generator dynamically placed on clear ground near player
  const subPoint = clearSpot(origin, 32, 220, 4.5, 0.7) || clearSpot(origin, 24, 340, 3.8, 0.7, 20);
  let subAngle = 0.7;
  if (subPoint) {
    subAngle = Math.atan2(subPoint[1] - origin.z, subPoint[0] - origin.x);
    placedPoints.push(subPoint);
    targets.push({
      id: 'substation',
      kind: 'substation',
      label: 'Підстанція',
      position: new THREE.Vector3(subPoint[0], 0, subPoint[1]),
      hitRadius: 5.5,
      maxHp: 2,
    });
  }

  // 2. Comms tower on a nearby tall roof without a turret
  const turretIds = new Set(turretSites.map(s => s.building?.id));
  const units = (city.roofServiceUnits || []).map(u => [u[0], u[2]]);
  const roofPool = (city.buildings || [])
    .filter(b => b.height >= 20 && !turretIds.has(b.id) && b.footprint?.length >= 3)
    .sort((a, b) => {
      const da = Math.abs(Math.hypot(a.center.x - origin.x, a.center.z - origin.z) - 95) - (a.height >= 35 ? 18 : 0);
      const db = Math.abs(Math.hypot(b.center.x - origin.x, b.center.z - origin.z) - 95) - (b.height >= 35 ? 18 : 0);
      return da - db;
    });
  for (const b of roofPool) {
    const spot = findRoofSpot(b, units);
    if (spot && farFromPlaced(spot.x, spot.z, 32)) {
      placedPoints.push([spot.x, spot.z]);
      targets.push({
        id: 'comms',
        kind: 'comms',
        label: 'Вишка зв’язку',
        position: new THREE.Vector3(spot.x, b.height, spot.z),
        hitRadius: 5.2,
        maxHp: 2,
      });
      break;
    }
  }

  // 3. Boiler house (Котельня) on clear ground in another sector near the player
  const boilerPoint =
    clearSpot(origin, 44, 240, 6.2, subAngle + Math.PI * 0.85, 40)
    || clearSpot(origin, 30, 340, 5.2, subAngle - Math.PI * 0.8, 28);
  if (boilerPoint) {
    placedPoints.push(boilerPoint);
    targets.push({
      id: 'boiler',
      kind: 'boiler',
      label: 'Котельня',
      position: new THREE.Vector3(boilerPoint[0], 0, boilerPoint[1]),
      hitRadius: 6.5,
      maxHp: 2,
    });
  }

  return targets;
}

export function segmentSphereHit(a, b, center, radius) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const acx = center.x - a.x, acy = center.y - a.y, acz = center.z - a.z;
  const abLen2 = abx * abx + aby * aby + abz * abz;
  const t = abLen2 > 1e-8 ? Math.max(0, Math.min(1, (acx * abx + acy * aby + acz * abz) / abLen2)) : 0;
  const cx = a.x + abx * t - center.x;
  const cy = a.y + aby * t - center.y;
  const cz = a.z + abz * t - center.z;
  return cx * cx + cy * cy + cz * cz <= radius * radius;
}

export function computeLeadPoint(shooterPos, targetPos, targetVel, speed = MUZZLE_SPEED, gravity = BULLET_GRAVITY) {
  const dx = targetPos.x - shooterPos.x;
  const dy = targetPos.y - shooterPos.y;
  const dz = targetPos.z - shooterPos.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 1) return targetPos.clone();
  let t = dist / speed;
  // Two fixed-point iterations converge tightly for subsonic targets vs 200 m/s rounds.
  for (let i = 0; i < 2; i++) {
    const px = targetPos.x + targetVel.x * t - shooterPos.x;
    const py = targetPos.y + targetVel.y * t + 0.5 * gravity * t * t - shooterPos.y;
    const pz = targetPos.z + targetVel.z * t - shooterPos.z;
    t = Math.hypot(px, py, pz) / speed;
  }
  return new THREE.Vector3(
    targetPos.x + targetVel.x * t,
    targetPos.y + targetVel.y * t + 0.5 * gravity * t * t,
    targetPos.z + targetVel.z * t,
  );
}

function buildTurretMesh(mats) {
  const root = new THREE.Group();

  const beamGeo = new THREE.BoxGeometry(1, 1, 1);
  const beam = (a, b, width) => {
    const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b);
    const bar = new THREE.Mesh(beamGeo, mats.oliveDark);
    bar.position.copy(start).add(end).multiplyScalar(0.5);
    const direction = end.sub(start);
    bar.scale.set(width, direction.length(), width);
    bar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
    bar.castShadow = true;
    root.add(bar);
  };
  const corner = (level, x, z) => {
    const halfWidth = 1.5 - 0.7 * level / 6;
    return [x * halfWidth, TURRET_HEIGHT * level / 6, z * halfWidth];
  };
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    beam(corner(0, x, z), corner(6, x, z), 0.15);
  }
  for (let level = 0; level < 6; level++) {
    for (const side of [-1, 1]) {
      for (const axis of [0, 1]) {
        const point = (y, across) => axis ? corner(y, across, side) : corner(y, side, across);
        beam(point(level, -1), point(level, 1), 0.1);
        beam(point(level, -1), point(level + 1, 1), 0.075);
        beam(point(level, 1), point(level + 1, -1), 0.075);
      }
    }
  }

  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.72, 1.05, 8), mats.oliveDark);
  pedestal.position.y = TURRET_HEIGHT + 0.525;
  pedestal.castShadow = true;
  pedestal.receiveShadow = true;
  root.add(pedestal);

  const deck = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.18, 0.08, 12), mats.steel);
  deck.position.y = TURRET_HEIGHT + 0.04;
  deck.receiveShadow = true;
  root.add(deck);

  const yawPivot = new THREE.Group();
  yawPivot.position.y = TURRET_HEIGHT + 1.32;
  root.add(yawPivot);

  const yoke = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.42, 0.64), mats.olive);
  yoke.position.set(0, -0.1, 0);
  yawPivot.add(yoke);

  const shield = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.72, 0.08), mats.olive);
  shield.position.set(0, 0.14, 0.34);
  shield.rotation.x = -0.16;
  yawPivot.add(shield);

  for (const side of [-1, 1]) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 0.42), mats.ammo);
    box.position.set(side * 0.44, 0.02, 0.04);
    yawPivot.add(box);
  }

  const pitchPivot = new THREE.Group();
  yawPivot.add(pitchPivot);

  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.24, 0.92), mats.gunmetal);
  receiver.position.set(0, 0.04, 0.12);
  pitchPivot.add(receiver);

  const barrelMat = mats.barrelBase.clone();
  const barrels = [];
  const flashes = [];
  const barrelGeo = new THREE.CylinderGeometry(0.036, 0.048, 2.05, 8);
  barrelGeo.rotateX(Math.PI / 2);
  const muzzleGeo = new THREE.CylinderGeometry(0.055, 0.04, 0.18, 8);
  muzzleGeo.rotateX(Math.PI / 2);
  const flashGeo = new THREE.SphereGeometry(0.18, 8, 6);

  for (const side of [-1, 1]) {
    const barrel = new THREE.Mesh(barrelGeo, barrelMat);
    barrel.position.set(side * 0.19, 0.05, 1.25);
    pitchPivot.add(barrel);
    barrels.push(barrel);

    const tip = new THREE.Mesh(muzzleGeo, mats.gunmetal);
    tip.position.set(side * 0.19, 0.05, 2.28);
    pitchPivot.add(tip);

    const flash = new THREE.Mesh(flashGeo, mats.flash);
    flash.position.set(side * 0.19, 0.05, 2.45);
    flash.scale.set(1, 1, 2.1);
    flash.visible = false;
    pitchPivot.add(flash);
    flashes.push(flash);
  }

  // Tactical weapon light cone along barrel axis (visible when manned / RMB zoomed at night)
  const spotConeGeo = new THREE.ConeGeometry(7.5, 90, 14, 1, true);
  spotConeGeo.rotateX(-Math.PI / 2);
  spotConeGeo.translate(0, 0, 45);
  const spotMat = mats.beam.clone();
  const spotBeam = new THREE.Mesh(spotConeGeo, spotMat);
  spotBeam.position.set(0, 0.18, 0.6);
  spotBeam.visible = false;
  pitchPivot.add(spotBeam);

  // Vertical golden locator beacon when alarm is active and turret is unmanned
  const beaconGeo = new THREE.CylinderGeometry(0.18, 0.85, 95, 10, 1, true);
  beaconGeo.translate(0, 47.5, 0);
  const beaconMat = mats.beacon.clone();
  const beacon = new THREE.Mesh(beaconGeo, beaconMat);
  beacon.visible = false;
  root.add(beacon);

  const ringGeo = new THREE.RingGeometry(1.12, 1.32, 24);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({ color: '#f3d182', side: THREE.DoubleSide, transparent: true, opacity: 0.55 });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = 0.06;
  root.add(ring);

  return { root, yawPivot, pitchPivot, barrelMat, barrels, flashes, spotBeam, spotMat, beacon, beaconMat, ring, ringMat };
}

function buildTargetMesh(target, mats) {
  const group = new THREE.Group();
  group.position.copy(target.position);

  const beaconMat = new THREE.MeshBasicMaterial({ color: '#58d084' });
  const ringMat = new THREE.MeshBasicMaterial({
    color: '#58d084', side: THREE.DoubleSide, transparent: true, opacity: 0.42,
  });
  const spireMat = new THREE.MeshBasicMaterial({
    color: '#58d084', transparent: true, opacity: 0.06, depthWrite: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  let beacon = null;
  let ringRadius = 4.8;

  if (target.kind === 'substation') {
    const pad = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.3, 6.2), mats.concrete);
    pad.position.y = 0.15;
    group.add(pad);
    const body = new THREE.Mesh(new THREE.BoxGeometry(5.0, 2.7, 3.6), mats.substation);
    body.position.set(-0.3, 1.65, 0);
    body.castShadow = true; body.receiveShadow = true;
    group.add(body);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(5.3, 0.25, 3.9), mats.steel);
    roof.position.set(-0.3, 3.05, 0);
    group.add(roof);
    for (const z of [-1.0, 0, 1.0]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.45, 2.0, 0.45), mats.copper);
      fin.position.set(2.55, 1.3, z);
      group.add(fin);
    }
    beacon = new THREE.Mesh(new THREE.SphereGeometry(0.26, 8, 6), beaconMat);
    beacon.position.set(-0.3, 3.4, 0);
    group.add(beacon);
    ringRadius = 5.4;
  } else if (target.kind === 'comms') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.6, 2.6), mats.concrete);
    base.position.y = 0.3;
    group.add(base);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.55, 12.5, 6), mats.steel);
    mast.position.y = 6.55;
    mast.castShadow = true;
    group.add(mast);
    for (const [y, a] of [[7.5, 0], [9.6, 1.9], [11.0, -1.3]]) {
      const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.32, 10), mats.white);
      dish.rotation.set(Math.PI / 2, 0, a);
      dish.position.set(Math.sin(a) * 0.65, y, Math.cos(a) * 0.65);
      group.add(dish);
    }
    beacon = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 6), beaconMat);
    beacon.position.y = 13.0;
    group.add(beacon);
    ringRadius = 3.2;
  } else {
    // Boiler house (Котельня)
    const hall = new THREE.Mesh(new THREE.BoxGeometry(7.2, 4.2, 8.8), mats.brick);
    hall.position.y = 2.1;
    hall.castShadow = true; hall.receiveShadow = true;
    group.add(hall);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.35, 9.2), mats.steel);
    cap.position.y = 4.3;
    group.add(cap);
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.72, 13.5, 10), mats.steel);
    stack.position.set(2.2, 6.75, -2.1);
    stack.castShadow = true;
    group.add(stack);
    beacon = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), beaconMat);
    beacon.position.set(2.2, 13.7, -2.1);
    group.add(beacon);
    ringRadius = 6.2;
  }

  const ringGeo = new THREE.RingGeometry(ringRadius, ringRadius + 0.32, 28);
  ringGeo.rotateX(-Math.PI / 2);
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = 0.09;
  group.add(ring);

  const spireGeo = new THREE.CylinderGeometry(0.08, 0.45, 42, 8, 1, true);
  spireGeo.translate(0, 21, 0);
  const spire = new THREE.Mesh(spireGeo, spireMat);
  group.add(spire);

  return { group, beacon, beaconMat, ring, ringMat, spire, spireMat };
}

function buildDroneMesh(mats) {
  const root = new THREE.Group();
  root.visible = false;

  // Delta-wing Shahed silhouette oriented with nose at +Z
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 2.25);
  wingShape.lineTo(1.65, -1.35);
  wingShape.lineTo(0.28, -1.15);
  wingShape.lineTo(-0.28, -1.15);
  wingShape.lineTo(-1.65, -1.35);
  wingShape.closePath();
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.14, bevelEnabled: false });
  wingGeo.rotateX(Math.PI / 2);
  wingGeo.translate(0, 0.07, 0);
  const wing = new THREE.Mesh(wingGeo, mats.droneBody);
  root.add(wing);

  const fuselageGeo = new THREE.CylinderGeometry(0.22, 0.28, 3.2, 8);
  fuselageGeo.rotateX(Math.PI / 2);
  const fuselage = new THREE.Mesh(fuselageGeo, mats.droneBody);
  fuselage.position.set(0, 0.08, 0.15);
  root.add(fuselage);

  const noseGeo = new THREE.ConeGeometry(0.22, 0.7, 8);
  noseGeo.rotateX(Math.PI / 2);
  const nose = new THREE.Mesh(noseGeo, mats.droneNose);
  nose.position.set(0, 0.08, 2.05);
  root.add(nose);

  for (const side of [-1, 1]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.55, 0.68), mats.droneBody);
    fin.position.set(side * 1.55, 0.12, -1.05);
    root.add(fin);
  }

  const prop = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.09, 0.04), mats.steel);
  prop.position.set(0, 0.08, -1.52);
  root.add(prop);

  const strobeMat = new THREE.MeshBasicMaterial({ color: '#ff4234' });
  const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.2, 6, 6), strobeMat);
  strobe.position.set(0, -0.12, -0.3);
  root.add(strobe);

  const exhaustMat = new THREE.MeshBasicMaterial({
    color: '#ff9642', transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending,
  });
  const exhaust = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 6), exhaustMat);
  exhaust.position.set(0, 0.08, -1.62);
  root.add(exhaust);

  return { root, prop, strobe, strobeMat, exhaustMat };
}

export function createDefense({ scene, city, world, RAPIER, input, onMessage = () => {}, onEvent = () => {} }) {
  const group = new THREE.Group();
  group.name = 'Air defense';
  scene.add(group);

  const materials = [];
  const trackMat = (m) => { materials.push(m); return m; };
  const mats = {
    olive: trackMat(new THREE.MeshStandardMaterial({ color: '#4c5742', roughness: 0.72, metalness: 0.25 })),
    oliveDark: trackMat(new THREE.MeshStandardMaterial({ color: '#333b2e', roughness: 0.78, metalness: 0.35 })),
    steel: trackMat(new THREE.MeshStandardMaterial({ color: '#586166', roughness: 0.58, metalness: 0.45 })),
    gunmetal: trackMat(new THREE.MeshStandardMaterial({ color: '#2b3033', roughness: 0.45, metalness: 0.65 })),
    ammo: trackMat(new THREE.MeshStandardMaterial({ color: '#615d3c', roughness: 0.75 })),
    barrelBase: trackMat(new THREE.MeshStandardMaterial({ color: '#24272a', roughness: 0.4, metalness: 0.7, emissive: '#ff4814', emissiveIntensity: 0 })),
    flash: trackMat(new THREE.MeshBasicMaterial({ color: '#ffdf88' })),
    beam: trackMat(new THREE.MeshBasicMaterial({ color: '#d7eeff', transparent: true, opacity: 0.08, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })),
    beacon: trackMat(new THREE.MeshBasicMaterial({ color: '#f3d182', transparent: true, opacity: 0.14, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })),
    concrete: trackMat(new THREE.MeshStandardMaterial({ color: '#8f9088', roughness: 0.94 })),
    substation: trackMat(new THREE.MeshStandardMaterial({ color: '#54646c', roughness: 0.78, metalness: 0.2 })),
    copper: trackMat(new THREE.MeshStandardMaterial({ color: '#a87846', roughness: 0.55, metalness: 0.5 })),
    white: trackMat(new THREE.MeshStandardMaterial({ color: '#e6e3d8', roughness: 0.65 })),
    brick: trackMat(new THREE.MeshStandardMaterial({ color: '#8a594a', roughness: 0.9 })),
    droneBody: trackMat(new THREE.MeshStandardMaterial({ color: '#262b30', roughness: 0.75, metalness: 0.2 })),
    droneNose: trackMat(new THREE.MeshStandardMaterial({ color: '#393e44', roughness: 0.6 })),
  };

  const spawn = city.spawn || new THREE.Vector3();
  const turrets = [];
  const targets = [];
  const defenseCenter = spawn.clone();
  let deployed = false;
  let deployProgress = 0;
  let globalKillGlow = 0;

  // 3 sweeping AA searchlights positioned dynamically around dusk defenseCenter
  const searchlights = [];
  const searchlightGeo = new THREE.ConeGeometry(26, 340, 16, 1, true);
  searchlightGeo.rotateX(Math.PI);
  searchlightGeo.translate(0, 170, 0);
  const searchlightMat = trackMat(new THREE.MeshBasicMaterial({
    color: '#cde7ff', transparent: true, opacity: 0.055, depthWrite: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  }));
  for (let i = 0; i < 3; i++) {
    const angle = i * (Math.PI * 2 / 3) + 0.4;
    const dist = 95 + i * 35;
    const pivot = new THREE.Group();
    pivot.position.set(spawn.x + Math.cos(angle) * dist, 12, spawn.z + Math.sin(angle) * dist);
    const cone = new THREE.Mesh(searchlightGeo, searchlightMat);
    pivot.add(cone);
    pivot.visible = false;
    group.add(pivot);
    searchlights.push({ pivot, phase: i * 2.1, baseYaw: angle + Math.PI, angle, dist });
  }

  // Green interception shock rings when Shaheds are shot down
  const MAX_KILL_RINGS = 8;
  const killRingGeo = new THREE.RingGeometry(0.85, 1.18, 28);
  const killRings = Array.from({ length: MAX_KILL_RINGS }, () => {
    const mat = trackMat(new THREE.MeshBasicMaterial({
      color: '#42f58d', transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    const mesh = new THREE.Mesh(killRingGeo, mat);
    mesh.visible = false;
    group.add(mesh);
    return { active: false, life: 0, maxLife: 0.58, mesh, mat };
  });
  let killRingCursor = 0;

  // Bullet / Tracer pool (InstancedMesh)
  const MAX_BULLETS = 160;
  const bulletGeo = new THREE.BoxGeometry(0.14, 0.14, 3.1);
  const bulletMat = trackMat(new THREE.MeshBasicMaterial({ color: '#ffd977' }));
  const bulletMesh = new THREE.InstancedMesh(bulletGeo, bulletMat, MAX_BULLETS);
  bulletMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  bulletMesh.frustumCulled = false;
  bulletMesh.count = 0;
  group.add(bulletMesh);
  const bullets = Array.from({ length: MAX_BULLETS }, () => ({
    active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0,
  }));

  // Particle pool (sparks, fireballs, dark smoke)
  const MAX_PARTICLES = 240;
  const particleGeo = new THREE.IcosahedronGeometry(0.55, 0);
  const particleMat = trackMat(new THREE.MeshBasicMaterial({ color: '#ffffff' }));
  const particleMesh = new THREE.InstancedMesh(particleGeo, particleMat, MAX_PARTICLES);
  particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  particleMesh.frustumCulled = false;
  particleMesh.count = 0;
  group.add(particleMesh);
  const particles = Array.from({ length: MAX_PARTICLES }, () => ({
    active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(),
    life: 0, maxLife: 1, size: 1, gravity: 0, color: new THREE.Color(),
  }));
  let particleCursor = 0;

  const flashLight = new THREE.PointLight('#ff9e44', 0, 260, 1.5);
  group.add(flashLight);

  // Shahed drone pool
  const MAX_DRONES = 16;
  const drones = Array.from({ length: MAX_DRONES }, () => {
    const visual = buildDroneMesh(mats);
    group.add(visual.root);
    materials.push(visual.strobeMat, visual.exhaustMat);
    return {
      active: false,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      waypoint: new THREE.Vector3(),
      waypoint2: new THREE.Vector3(),
      waypointStep: 0,
      targetRef: null,
      targetKind: 'target',
      hp: 3,
      maxHp: 3,
      speed: 26,
      diving: false,
      smokeTimer: 0,
      phase: 0,
      visual,
    };
  });

  // Scenario state
  let phase = 'day'; // 'day' | 'night' | 'clear'
  let phaseTimer = 0;
  let wave = 0;
  let nightFactor = 0;
  let duskFactor = 0;
  let blackoutFactor = 0;
  let blackoutActive = false;
  let flashIntensity = 0;
  let waveTotal = 0;
  let waveSpawned = 0;
  let waveShotDown = 0;
  let spawnTimer = 0;
  let mountedTurret = null;
  let leadPoint = null;
  let nearestTurret = null;
  let nearestDroneDist = Infinity;
  let nearestDroneDiving = false;

  const dummy = new THREE.Object3D();
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const zForward = new THREE.Vector3(0, 0, 1);

  const tallObstacles = (city.buildings || []).filter(b => b.height >= 20 && b.footprint?.length >= 3);

  function disposeVisualSubtree(rootObj) {
    rootObj.removeFromParent();
    rootObj.traverse(obj => {
      if (obj.geometry) obj.geometry.dispose();
    });
  }

  function clearDeployment() {
    for (const t of turrets) {
      disposeVisualSubtree(t.visual.root);
      t.visual.barrelMat.dispose();
      t.visual.spotMat.dispose();
      t.visual.beaconMat.dispose();
      t.visual.ringMat.dispose();
    }
    turrets.length = 0;
    for (const target of targets) {
      disposeVisualSubtree(target.visual.group);
      target.visual.beaconMat.dispose();
      target.visual.ringMat.dispose();
      target.visual.spireMat.dispose();
    }
    targets.length = 0;
    nearestTurret = null;
    deployed = false;
    deployProgress = 0;
  }

  function deployDefense(centerPos) {
    clearDeployment();
    defenseCenter.copy(centerPos || spawn);

    const sites = selectTurretSites(city, 6, defenseCenter);
    for (let i = 0; i < sites.length; i++) {
      const site = sites[i];
      const visual = buildTurretMesh(mats);
      visual.root.position.copy(site.position);
      visual.root.position.y -= 1.2;
      group.add(visual.root);
      const pivot = site.position.clone().add(new THREE.Vector3(0, TURRET_HEIGHT + 1.32, 0));
      turrets.push({
        ...site,
        index: i,
        pivot,
        seat: pivot,
        baseY: site.position.y + TURRET_HEIGHT,
        yaw: 0,
        pitch: 0.22,
        heat: 0,
        overheated: false,
        overheatTimer: 0,
        fireCooldown: 0,
        barrelSide: 0,
        flashTimer: 0,
        recoil: 0,
        disabledTimer: 0,
        alarmTimer: 0,
        visual,
      });
    }

    const targetConfigs = selectDefenseTargets(city, sites, defenseCenter);
    for (const cfg of targetConfigs) {
      const visual = buildTargetMesh(cfg, mats);
      group.add(visual.group);
      targets.push({
        ...cfg,
        hp: cfg.maxHp,
        destroyed: false,
        alarmTimer: 0,
        visual,
      });
    }

    // Relocate AA searchlights dynamically around the active defense perimeter
    for (const s of searchlights) {
      s.pivot.position.set(
        defenseCenter.x + Math.cos(s.angle) * s.dist,
        12,
        defenseCenter.z + Math.sin(s.angle) * s.dist,
      );
    }

    deployed = true;
    deployProgress = 0;
    nearestTurret = nearestReadyTurret(defenseCenter);
    onEvent('deploy', { turrets: turrets.length, targets: targets.length });
    onMessage('Сутінки! Турелі та об’єкти оборони розгорнуто на дахах навколо.');
  }

  function spawnParticle(pos, vel, size, life, hex, gravity = 0) {
    const p = particles[particleCursor];
    particleCursor = (particleCursor + 1) % MAX_PARTICLES;
    p.active = true;
    p.pos.copy(pos);
    p.vel.copy(vel);
    p.size = size;
    p.life = life;
    p.maxLife = life;
    p.gravity = gravity;
    p.color.set(hex);
  }

  function spawnKillRing(pos, listenerPos) {
    const kr = killRings[killRingCursor];
    killRingCursor = (killRingCursor + 1) % MAX_KILL_RINGS;
    kr.active = true;
    kr.life = kr.maxLife;
    kr.mesh.visible = true;
    kr.mesh.position.copy(pos);
    kr.mesh.lookAt(listenerPos);
    kr.mesh.scale.setScalar(1);
    kr.mat.opacity = 0.88;
  }

  function spawnExplosion(pos, scale = 1, kind = 'impact') {
    flashLight.position.copy(pos);
    flashLight.color.set(kind === 'kill' ? '#62ff9d' : '#ff9e44');
    flashLight.intensity = 18 * scale;
    flashIntensity = Math.min(1, flashIntensity + 0.85 * scale);
    for (let i = 0; i < 24; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.35) * Math.PI;
      const spd = (8 + Math.random() * 24) * scale;
      tmpDir.set(Math.cos(theta) * Math.cos(phi), Math.sin(phi), Math.sin(theta) * Math.cos(phi));
      const hot = i < 14;
      const color = kind === 'kill' && i < 6
        ? '#4cf596'
        : hot ? (i % 2 ? '#ffae38' : '#ff4d1a') : '#2c2f33';
      spawnParticle(
        pos,
        tmpDir.clone().multiplyScalar(spd),
        (hot ? 1.1 + Math.random() * 1.4 : 1.8 + Math.random() * 1.8) * scale,
        hot ? 0.45 + Math.random() * 0.4 : 1.1 + Math.random() * 0.9,
        color,
        hot ? 6 : -2.5,
      );
    }
    const listener = mountedTurret ? mountedTurret.pivot : defenseCenter;
    if (kind === 'kill') spawnKillRing(pos, listener);
    onEvent('explosion', { distance: pos.distanceTo(listener), kind });
  }

  function spawnSparks(pos, normal, hex = '#ffe082') {
    for (let i = 0; i < 6; i++) {
      tmpDir.set((Math.random() - 0.5) * 2, Math.random() * 1.4, (Math.random() - 0.5) * 2);
      if (normal) tmpDir.addScaledVector(normal, 1.5);
      tmpDir.normalize().multiplyScalar(7 + Math.random() * 11);
      spawnParticle(pos, tmpDir, 0.22, 0.25 + Math.random() * 0.15, hex, 14);
    }
  }

  function pickDroneTarget(index) {
    const aliveTargets = targets.filter(t => !t.destroyed);
    const readyTurrets = turrets.filter(t => t.disabledTimer <= 0);
    // Primarily attack nearby dynamic targets, occasionally pressuring unoccupied turrets.
    if ((index % 4 === 2 || !aliveTargets.length) && readyTurrets.length) {
      const unoccupied = readyTurrets.filter(t => t !== mountedTurret);
      const pool = unoccupied.length ? unoccupied : readyTurrets;
      const t = pool[Math.floor(Math.random() * pool.length)];
      return { ref: t, kind: 'turret' };
    }
    if (aliveTargets.length) {
      const t = aliveTargets[index % aliveTargets.length];
      return { ref: t, kind: 'target' };
    }
    const fallback = turrets[Math.floor(Math.random() * turrets.length)];
    return fallback ? { ref: fallback, kind: 'turret' } : null;
  }

  function spawnDrone() {
    const drone = drones.find(d => !d.active);
    const assignment = pickDroneTarget(waveSpawned);
    if (!drone || !assignment) return false;
    const goal = assignment.ref.position;

    // Approach from varied 360-degree directions, then sweep close around the defense perimeter
    const angle = (waveSpawned * 2.39996 + wave * 0.85 + Math.random() * 0.35) % (Math.PI * 2);
    const spawnDist = 210 + Math.random() * 65;
    const startAlt = Math.max(goal.y + 34, 64 + Math.random() * 26);
    drone.pos.set(
      defenseCenter.x + Math.cos(angle) * spawnDist,
      startAlt,
      defenseCenter.z + Math.sin(angle) * spawnDist,
    );

    const side = waveSpawned % 2 === 0 ? 1 : -1;
    const wp1Angle = angle + side * (0.62 + Math.random() * 0.28);
    const wp1Dist = 105 + Math.random() * 32;
    drone.waypoint.set(
      defenseCenter.x + Math.cos(wp1Angle) * wp1Dist,
      Math.max(goal.y + 24, 52 + Math.random() * 22),
      defenseCenter.z + Math.sin(wp1Angle) * wp1Dist,
    );

    const wp2Angle = wp1Angle + side * (0.95 + Math.random() * 0.45);
    const wp2Dist = 72 + Math.random() * 38;
    drone.waypoint2.set(
      defenseCenter.x + Math.cos(wp2Angle) * wp2Dist,
      Math.max(goal.y + 18, 44 + Math.random() * 18),
      defenseCenter.z + Math.sin(wp2Angle) * wp2Dist,
    );

    drone.waypointStep = 0;
    drone.targetRef = assignment.ref;
    drone.targetKind = assignment.kind;
    drone.maxHp = 3;
    drone.hp = 3;
    drone.speed = 24 + Math.min(5, wave * 1.1) + Math.random() * 4;
    drone.diving = false;
    drone.smokeTimer = 0;
    drone.phase = Math.random() * Math.PI * 2;
    drone.active = true;
    drone.visual.root.visible = true;
    drone.visual.root.position.copy(drone.pos);
    tmpDir.subVectors(drone.waypoint, drone.pos).normalize();
    drone.vel.copy(tmpDir).multiplyScalar(drone.speed);
    waveSpawned++;
    return true;
  }

  function startNightWave() {
    phase = 'night';
    phaseTimer = 0;
    wave++;
    waveTotal = 8 + Math.min(6, wave * 2);
    waveSpawned = 0;
    waveShotDown = 0;
    spawnTimer = 1.0;
    onEvent('siren', { wave });
    onMessage(`Повітряна тривога! Хвиля ${wave} — лети на найближчий дах до турелі (E)!`);
  }

  function finishNightWave() {
    phase = 'clear';
    phaseTimer = 0;
    const intact = targets.filter(t => !t.destroyed).length;
    onEvent('allClear', { wave, shotDown: waveShotDown, total: waveTotal, intact, totalTargets: targets.length });
    onMessage(`Відбій тривоги! Збито ${waveShotDown} із ${waveTotal} «Шахедів». Об’єктів цілих: ${intact}/${targets.length}.`);
  }

  function fireTurret(turret) {
    if (turret.overheated || turret.disabledTimer > 0) return;
    const b = bullets.find(item => !item.active);
    if (!b) return;
    const yaw = turret.yaw, pitch = turret.pitch;
    const aimDir = tmpDir.set(
      Math.sin(yaw) * Math.cos(pitch),
      Math.sin(pitch),
      Math.cos(yaw) * Math.cos(pitch),
    ).normalize();

    const barrelIndex = turret.barrelSide;
    const side = barrelIndex ? 1 : -1;
    turret.barrelSide = 1 - barrelIndex;
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    const muzzle = turret.pivot.clone()
      .addScaledVector(aimDir, 2.25)
      .add(new THREE.Vector3(rightX * side * 0.19, 0.05, rightZ * side * 0.19));

    // Converge tracers onto the center crosshair at 150m, then apply heat-based spread
    const aimPoint = turret.pivot.clone().addScaledVector(aimDir, 150);
    const shotDir = aimPoint.sub(muzzle).normalize();
    const spread = 0.002 + turret.heat * turret.heat * 0.03;
    shotDir.x += (Math.random() - 0.5) * 2 * spread;
    shotDir.y += (Math.random() - 0.5) * 2 * spread;
    shotDir.z += (Math.random() - 0.5) * 2 * spread;
    shotDir.normalize();

    b.active = true;
    b.pos.copy(muzzle);
    b.vel.copy(shotDir).multiplyScalar(MUZZLE_SPEED);
    b.life = 2.6;

    turret.fireCooldown = 0.082;
    turret.flashTimer = 0.045;
    turret.recoil = 1;
    turret.visual.flashes[barrelIndex].visible = true;
    turret.heat = Math.min(1, turret.heat + 0.055);
    onEvent('shot', { heat: turret.heat });

    if (turret.heat >= 1) {
      turret.overheated = true;
      turret.overheatTimer = 2.4;
      onEvent('overheat');
      onMessage('Стволи перегрілись! Стріляй короткими чергами.');
    }
  }

  function mountTurret(turret, playerState) {
    mountedTurret = turret;
    turret.returnPosition = playerState.position.clone();
    playerState.turret = turret;
    input.turretMode = true;
    turret.yaw = input.yaw || 0;
    turret.pitch = Math.max(-0.22, Math.min(1.42, Math.max(0.18, input.pitch || 0.2)));
    input.pitch = turret.pitch;
  }

  function dismountTurret(playerState, impulse = null) {
    if (!mountedTurret) return;
    mountedTurret.visual.flashes.forEach(f => { f.visible = false; });
    if (!impulse) playerState.turretReturnPosition = mountedTurret.returnPosition;
    mountedTurret = null;
    playerState.turret = null;
    playerState.ejectImpulse = impulse;
    input.turretMode = false;
    input.pitch = Math.max(-0.85, Math.min(0.72, input.pitch));
  }

  function nearestReadyTurret(pos) {
    let best = null, bestDist = Infinity;
    for (const t of turrets) {
      if (t.disabledTimer > 0) continue;
      const d = t.position.distanceTo(pos);
      if (d < bestDist) { bestDist = d; best = t; }
    }
    return best;
  }

  function interact(playerState) {
    if (!playerState) return false;
    if (mountedTurret) {
      dismountTurret(playerState);
      return true;
    }
    const p = playerState.position;
    let best = null, bestDist = 4.2;
    for (const t of turrets) {
      const d = Math.hypot(p.x - t.position.x, p.z - t.position.z);
      const dy = Math.abs(p.y - (t.position.y + (playerState.halfHeight || 1.05)));
      if (d < bestDist && dy < 3.2) {
        bestDist = d;
        best = t;
      }
    }
    if (!best) return false;
    if (best.disabledTimer > 0) {
      onMessage(`Турель пошкоджена — ремонт ще ${Math.ceil(best.disabledTimer)} с.`);
      return true;
    }
    mountTurret(best, playerState);
    return true;
  }

  function getInteraction(playerState) {
    if (!playerState) return '';
    if (mountedTurret) return 'E — Злізти з турелі';
    const p = playerState.position;
    for (const t of turrets) {
      const d = Math.hypot(p.x - t.position.x, p.z - t.position.z);
      const dy = Math.abs(p.y - (t.position.y + (playerState.halfHeight || 1.05)));
      if (d < 4.2 && dy < 3.2) {
        return t.disabledTimer > 0
          ? `Турель на ремонті (${Math.ceil(t.disabledTimer)} с)`
          : 'E — Сісти за турель';
      }
    }
    return '';
  }

  function triggerNight() {
    if (phase === 'day') {
      phaseTimer = Math.max(phaseTimer, DAY_DURATION - 3.5);
      onMessage('Сутінки згущуються над Позняками…');
    } else if (phase === 'clear') {
      phaseTimer = CLEAR_DURATION;
    } else if (phase === 'night') {
      spawnDrone();
    }
  }

  function update(dt, playerState, elapsed = 0) {
    dt = Math.max(0, Math.min(0.1, Number.isFinite(dt) ? dt : 0));
    phaseTimer += dt;
    flashIntensity = Math.max(0, flashIntensity - dt * 2.8);
    flashLight.intensity = Math.max(0, flashLight.intensity - dt * 42);
    globalKillGlow = Math.max(0, globalKillGlow - dt * 1.4);

    const playerPos = playerState?.position || spawn;

    // Day -> Dusk (dynamic deploy around player) -> Night -> Clear cycle
    if (phase === 'day') {
      duskFactor = smoothstep(DAY_DURATION - 18, DAY_DURATION - 2, phaseTimer) * (1 - smoothstep(DAY_DURATION - 1, DAY_DURATION + 3, phaseTimer));
      nightFactor = smoothstep(DAY_DURATION - 12, DAY_DURATION, phaseTimer);
      if (!deployed && phaseTimer >= DAY_DURATION - DUSK_DEPLOY_LEAD) {
        deployDefense(playerPos);
      }
      if (phaseTimer >= DAY_DURATION) startNightWave();
    } else if (phase === 'night') {
      if (!deployed) deployDefense(playerPos);
      nightFactor = Math.min(1, nightFactor + dt * 0.9);
      duskFactor = Math.max(0, duskFactor - dt * 0.45);
      spawnTimer -= dt;
      if (waveSpawned < waveTotal && spawnTimer <= 0) {
        spawnDrone();
        const burstNext = waveSpawned % 3 === 0 ? (6.0 + Math.random() * 3.5) : (2.0 + Math.random() * 2.2);
        spawnTimer = burstNext;
      }
      const activeCount = drones.filter(d => d.active).length;
      if (waveSpawned >= waveTotal && activeCount === 0) finishNightWave();
    } else if (phase === 'clear') {
      const progress = Math.min(1, phaseTimer / CLEAR_DURATION);
      nightFactor = 1 - smoothstep(0.25, 0.95, progress);
      duskFactor = Math.sin(progress * Math.PI) * 0.45;
      blackoutFactor = Math.max(0, blackoutFactor - dt * 0.25);
      if (phaseTimer >= CLEAR_DURATION) {
        if (mountedTurret && playerState) dismountTurret(playerState);
        clearDeployment();
        phase = 'day';
        phaseTimer = 0;
        blackoutActive = false;
        blackoutFactor = 0;
      }
    }

    if (blackoutActive) blackoutFactor = Math.min(1, blackoutFactor + dt * 1.4);
    if (deployed && deployProgress < 1) deployProgress = Math.min(1, deployProgress + dt * 1.35);

    // Update turrets
    nearestTurret = nearestReadyTurret(playerPos);
    const riseOffset = (1 - smoothstep(0, 1, deployProgress)) * 1.2;

    for (const t of turrets) {
      t.fireCooldown = Math.max(0, t.fireCooldown - dt);
      t.flashTimer = Math.max(0, t.flashTimer - dt);
      t.recoil = Math.max(0, t.recoil - dt * 9);
      t.alarmTimer = Math.max(0, t.alarmTimer - dt);
      if (t.flashTimer <= 0) t.visual.flashes.forEach(f => { f.visible = false; });

      t.visual.root.position.y = t.position.y - riseOffset;

      if (t.disabledTimer > 0) {
        t.disabledTimer = Math.max(0, t.disabledTimer - dt);
        if (Math.random() < dt * 8) {
          spawnParticle(
            t.pivot,
            new THREE.Vector3((Math.random() - 0.5) * 1.5, 2 + Math.random() * 2, (Math.random() - 0.5) * 1.5),
            0.7, 1.1, '#34373b', -0.4,
          );
        }
      }

      const firing = mountedTurret === t && input.buttons.has(0) && !t.overheated && t.disabledTimer <= 0;
      if (t.overheated) {
        t.overheatTimer -= dt;
        t.heat = Math.max(0, t.overheatTimer / 2.4);
        if (Math.random() < dt * 14) {
          spawnParticle(t.pivot, new THREE.Vector3((Math.random() - 0.5), 1.6, (Math.random() - 0.5)), 0.35, 0.5, '#cbd4d8', -0.6);
        }
        if (t.overheatTimer <= 0) { t.overheated = false; t.heat = 0; }
      } else {
        t.heat = Math.max(0, t.heat - dt * (firing ? 0.06 : 0.32));
      }

      if (mountedTurret === t) {
        t.yaw = input.yaw || 0;
        t.pitch = Math.max(-1, Math.min(1.42, input.pitch || 0));
        if (firing && t.fireCooldown <= 0) fireTurret(t);
      }

      t.visual.yawPivot.rotation.y = t.yaw;
      t.visual.pitchPivot.rotation.x = -t.pitch;
      t.visual.pitchPivot.position.z = -t.recoil * 0.08;
      t.visual.barrelMat.emissiveIntensity = t.heat * t.heat * 2.2;

      const aiming = mountedTurret === t && input.buttons.has(2);
      t.visual.spotBeam.visible = mountedTurret === t && (nightFactor > 0.2 || aiming);
      t.visual.spotMat.opacity = aiming ? 0.12 : 0.055;

      const activeAlert = phase === 'night' || (deployed && phase === 'day');
      const showBeacon = activeAlert && !mountedTurret && t.disabledTimer <= 0;
      t.visual.beacon.visible = showBeacon;
      if (showBeacon) {
        const isNearest = t === nearestTurret;
        t.visual.beacon.scale.y = isNearest ? 1.0 : 0.42;
        t.visual.beaconMat.color.set(globalKillGlow > 0.1 ? '#58e896' : isNearest ? '#f3d182' : '#73d6ef');
        t.visual.beaconMat.opacity = (isNearest ? 0.105 : 0.048) + 0.035 * Math.sin(elapsed * 4.5 + t.index);
      }

      if (t.alarmTimer > 0 || t.disabledTimer > 0) {
        const pulse = 0.55 + 0.4 * Math.sin(elapsed * 12);
        t.visual.ringMat.color.set('#ff4236');
        t.visual.ringMat.opacity = t.alarmTimer > 0 ? pulse : 0.45;
      } else if (globalKillGlow > 0.1 && mountedTurret === t) {
        t.visual.ringMat.color.set('#46e88e');
        t.visual.ringMat.opacity = 0.55;
      } else {
        t.visual.ringMat.color.set(t === nearestTurret && activeAlert ? '#ffe074' : '#7cb8c9');
        t.visual.ringMat.opacity = mountedTurret === t ? 0.18 : (activeAlert && t === nearestTurret ? 0.65 + 0.28 * Math.sin(elapsed * 6) : 0.38);
      }
    }

    // Update targets visuals (subtle green/red signaling & damage smoke)
    for (const target of targets) {
      target.alarmTimer = Math.max(0, target.alarmTimer - dt);
      const isAlarm = target.alarmTimer > 0 || target.destroyed || target.hp < target.maxHp;
      const alarmPulse = 0.5 + 0.5 * Math.sin(elapsed * 11);

      if (target.alarmTimer > 0 || target.destroyed) {
        target.visual.beaconMat.color.set('#ff3b30');
        target.visual.ringMat.color.set('#ff3b30');
        target.visual.spireMat.color.set('#ff3b30');
        target.visual.beacon.visible = target.destroyed ? (Math.sin(elapsed * 8) > 0) : true;
        target.visual.ringMat.opacity = target.alarmTimer > 0 ? (0.45 + 0.45 * alarmPulse) : 0.35;
        target.visual.spire.visible = target.alarmTimer > 0;
        target.visual.spireMat.opacity = 0.05 + 0.08 * alarmPulse;
      } else if (target.hp < target.maxHp) {
        target.visual.beaconMat.color.set('#ff8f3a');
        target.visual.ringMat.color.set('#ff583a');
        target.visual.spireMat.color.set('#ff583a');
        target.visual.beacon.visible = Math.sin(elapsed * 6) > -0.2;
        target.visual.ringMat.opacity = 0.4 + 0.25 * alarmPulse;
        target.visual.spire.visible = true;
        target.visual.spireMat.opacity = 0.055;
      } else if (globalKillGlow > 0.05) {
        target.visual.beaconMat.color.set('#46e88e');
        target.visual.ringMat.color.set('#46e88e');
        target.visual.spireMat.color.set('#46e88e');
        target.visual.beacon.visible = true;
        target.visual.ringMat.opacity = 0.4 + 0.35 * globalKillGlow;
        target.visual.spire.visible = true;
        target.visual.spireMat.opacity = 0.045 * globalKillGlow;
      } else {
        const normalCol = target.kind === 'comms' ? '#70d6ff' : '#58d084';
        target.visual.beaconMat.color.set(normalCol);
        target.visual.ringMat.color.set(normalCol);
        target.visual.spireMat.color.set(normalCol);
        target.visual.beacon.visible = target.kind === 'comms'
          ? Math.sin(elapsed * 4.2) > 0.2
          : (nightFactor > 0.2 || deployed);
        target.visual.ringMat.opacity = deployed ? 0.36 : 0;
        target.visual.spire.visible = deployed && phase !== 'clear';
        target.visual.spireMat.opacity = 0.032;
      }

      if (!target.destroyed && target.hp < target.maxHp && Math.random() < dt * 7) {
        spawnParticle(
          target.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2, 2.5, (Math.random() - 0.5) * 2)),
          new THREE.Vector3((Math.random() - 0.5) * 2, 3.5 + Math.random() * 2, (Math.random() - 0.5) * 2),
          1.1, 1.4, '#36393d', -0.5,
        );
      }
      if (target.destroyed && Math.random() < dt * 10) {
        spawnParticle(
          target.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2.5, 2, (Math.random() - 0.5) * 2.5)),
          new THREE.Vector3((Math.random() - 0.5) * 2.2, 4.5 + Math.random() * 2.5, (Math.random() - 0.5) * 2.2),
          1.5, 1.8, '#232528', -0.6,
        );
      }
      if (isAlarm && target.alarmTimer > 0 && Math.random() < dt * 4) {
        spawnParticle(
          target.position.clone().add(new THREE.Vector3(0, 3.5, 0)),
          new THREE.Vector3((Math.random() - 0.5) * 3, 4 + Math.random() * 2, (Math.random() - 0.5) * 3),
          0.55, 0.5, '#ff4538', 2,
        );
      }
    }

    // Update sweeping AA searchlights
    const activeDrones = drones.filter(d => d.active);
    for (const s of searchlights) {
      s.pivot.visible = nightFactor > 0.35 && phase === 'night';
      if (!s.pivot.visible) continue;
      let sweepYaw = s.baseYaw + Math.sin(elapsed * 0.42 + s.phase) * 0.85;
      let sweepTilt = 0.45 + Math.sin(elapsed * 0.67 + s.phase) * 0.22;
      const nearby = activeDrones.find(d => d.pos.distanceTo(s.pivot.position) < 340);
      if (nearby) {
        tmpDir.subVectors(nearby.pos, s.pivot.position);
        const horiz = Math.hypot(tmpDir.x, tmpDir.z);
        sweepYaw = Math.atan2(tmpDir.x, tmpDir.z);
        sweepTilt = Math.max(0.15, Math.atan2(horiz, Math.max(10, tmpDir.y)));
      }
      s.pivot.rotation.set(sweepTilt, sweepYaw, 0, 'YXZ');
    }

    // Update drones (close orbital sweeps around defense perimeter before diving)
    nearestDroneDist = Infinity;
    nearestDroneDiving = false;
    for (const d of drones) {
      if (!d.active) continue;
      const goal = d.targetRef.position.clone().add(new THREE.Vector3(0, d.targetKind === 'comms' ? 5 : 2, 0));
      const distToGoal = d.pos.distanceTo(goal);

      if (d.waypointStep === 0 && d.pos.distanceTo(d.waypoint) < 28) {
        d.waypointStep = 1;
      } else if (d.waypointStep === 1 && (d.pos.distanceTo(d.waypoint2) < 28 || distToGoal < 85)) {
        d.waypointStep = 2;
      }

      const steerTarget = d.waypointStep === 0 ? d.waypoint : d.waypointStep === 1 ? d.waypoint2 : goal;
      d.diving = d.waypointStep >= 2 && distToGoal < 115;
      const desiredSpeed = d.diving ? d.speed * 1.28 : d.speed;

      tmpDir.subVectors(steerTarget, d.pos);
      const len = tmpDir.length();
      if (len > 0.001) tmpDir.multiplyScalar(1 / len);

      // Keep clear of tall building roofs while orbiting
      if (!d.diving) {
        for (const b of tallObstacles) {
          if (Math.abs(b.center.x - d.pos.x) > 85 || Math.abs(b.center.z - d.pos.z) > 85) continue;
          if (d.pos.y < b.height + 10 && inRing([d.pos.x + tmpDir.x * 16, d.pos.z + tmpDir.z * 16], b.footprint)) {
            tmpDir.y = Math.max(tmpDir.y, 0.55);
            tmpDir.normalize();
            break;
          }
        }
      }

      const desiredVel = tmpDir.multiplyScalar(desiredSpeed);
      d.vel.lerp(desiredVel, 1 - Math.exp(-dt * (d.diving ? 4.2 : 2.8)));
      d.pos.addScaledVector(d.vel, dt);

      // Visual orientation
      d.visual.root.position.copy(d.pos);
      if (d.vel.lengthSq() > 0.1) {
        tmpA.copy(d.pos).add(d.vel);
        d.visual.root.lookAt(tmpA);
      }
      d.visual.prop.rotation.z += dt * (d.diving ? 58 : 42);
      const strobeFreq = d.diving ? 14 : 8;
      d.visual.strobe.visible = Math.sin(elapsed * strobeFreq + d.phase) > 0.15;
      d.visual.exhaustMat.opacity = 0.55 + 0.3 * Math.sin(elapsed * 24 + d.phase);

      // Damaged smoke trail
      if (d.hp < d.maxHp) {
        d.smokeTimer -= dt;
        if (d.smokeTimer <= 0) {
          d.smokeTimer = 0.04;
          spawnParticle(
            d.pos,
            new THREE.Vector3((Math.random() - 0.5) * 3, 1.5, (Math.random() - 0.5) * 3),
            d.hp === 1 ? 1.0 : 0.65, 0.85, d.hp === 1 ? '#292b2e' : '#55585c', -0.4,
          );
        }
      }

      const distPlayer = d.pos.distanceTo(playerPos);
      if (distPlayer < nearestDroneDist) {
        nearestDroneDist = distPlayer;
        nearestDroneDiving = d.diving;
      }

      // Impact check against goal
      const hitRadius = d.targetKind === 'target' ? d.targetRef.hitRadius : 3.2;
      if (d.pos.distanceTo(goal) <= hitRadius || d.pos.y <= 1.2) {
        d.active = false;
        d.visual.root.visible = false;
        spawnExplosion(d.pos, 1.25, 'impact');
        if (d.targetKind === 'target') {
          d.targetRef.alarmTimer = 5.5;
          if (!d.targetRef.destroyed) {
            d.targetRef.hp = Math.max(0, d.targetRef.hp - 1);
            if (d.targetRef.hp <= 0) {
              d.targetRef.destroyed = true;
              if (d.targetRef.kind === 'substation') {
                blackoutActive = true;
                onMessage('Влучання в підстанцію — у дворах блекаут!');
              } else {
                onMessage(`Ворог уразив об’єкт: ${d.targetRef.label}!`);
              }
            } else {
              onMessage(`${d.targetRef.label} пошкоджено! Прикрий об’єкт!`);
            }
          }
          onEvent('targetHit', { kind: 'target', label: d.targetRef.label, destroyed: d.targetRef.destroyed });
        } else if (d.targetKind === 'turret') {
          const hitTurret = d.targetRef;
          hitTurret.disabledTimer = 14;
          hitTurret.alarmTimer = 5.5;
          if (mountedTurret === hitTurret && playerState) {
            const outDir = new THREE.Vector3(Math.sin(hitTurret.yaw), 0.7, Math.cos(hitTurret.yaw)).normalize();
            dismountTurret(playerState, outDir.multiplyScalar(9));
            onMessage('Влучання поруч із туреллю! Змінюй позицію!');
          } else {
            onMessage(`Турель «${hitTurret.label}» пошкоджено на 14 с!`);
          }
          onEvent('targetHit', { kind: 'turret', label: hitTurret.label, destroyed: false });
        }
      }
    }

    // Update bullets & swept collisions
    let activeBullets = 0;
    for (const b of bullets) {
      if (!b.active) continue;
      b.life -= dt;
      if (b.life <= 0 || b.pos.y < 0) { b.active = false; continue; }
      tmpA.copy(b.pos);
      b.vel.y -= BULLET_GRAVITY * dt;
      tmpB.copy(b.pos).addScaledVector(b.vel, dt);

      // Check drone hits along segment [tmpA, tmpB]
      let hitDrone = null;
      for (const d of drones) {
        if (!d.active) continue;
        if (segmentSphereHit(tmpA, tmpB, d.pos, DRONE_HIT_RADIUS)) {
          hitDrone = d;
          break;
        }
      }
      if (hitDrone) {
        b.active = false;
        hitDrone.hp -= 1;
        if (hitDrone.hp <= 0) {
          hitDrone.active = false;
          hitDrone.visual.root.visible = false;
          waveShotDown++;
          globalKillGlow = 1.0;
          spawnSparks(hitDrone.pos, null, '#4cf596');
          spawnExplosion(hitDrone.pos, 1.0, 'kill');
          onEvent('droneKill', { shotDown: waveShotDown, total: waveTotal });
          onMessage(`Ціль знищено! (${waveShotDown}/${waveTotal})`);
        } else {
          spawnSparks(hitDrone.pos, null, '#ffe082');
          onEvent('droneHit', { hp: hitDrone.hp, maxHp: hitDrone.maxHp });
        }
        continue;
      }

      // Check building occlusion along bullet path
      const segDelta = tmpDir.subVectors(tmpB, tmpA);
      const segLen = segDelta.length();
      if (segLen > 0.001) {
        const hit = world.castRayAndGetNormal(new RAPIER.Ray(tmpA, segDelta.multiplyScalar(1 / segLen)), segLen, true);
        if (hit && city.colliderBuildings?.has(hit.collider.handle)) {
          const hitPos = tmpA.clone().addScaledVector(segDelta, hit.timeOfImpact);
          spawnSparks(hitPos, hit.normal);
          b.active = false;
          continue;
        }
      }

      b.pos.copy(tmpB);
      dummy.position.copy(b.pos);
      tmpDir.copy(b.vel).normalize();
      tmpQuat.setFromUnitVectors(zForward, tmpDir);
      dummy.quaternion.copy(tmpQuat);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      bulletMesh.setMatrixAt(activeBullets++, dummy.matrix);
    }
    bulletMesh.count = activeBullets;
    bulletMesh.instanceMatrix.needsUpdate = true;

    // Update green interception shock rings
    for (const kr of killRings) {
      if (!kr.active) continue;
      kr.life -= dt;
      if (kr.life <= 0) {
        kr.active = false;
        kr.mesh.visible = false;
        continue;
      }
      const p = 1 - kr.life / kr.maxLife;
      kr.mesh.scale.setScalar(1 + p * 11.5);
      kr.mat.opacity = 0.88 * (1 - p) * (1 - p);
    }

    // Update particles
    let activeParticles = 0;
    for (const p of particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) { p.active = false; continue; }
      p.vel.y -= p.gravity * dt;
      p.pos.addScaledVector(p.vel, dt);
      const t = p.life / p.maxLife;
      const s = p.size * (0.4 + 0.8 * (1 - t));
      dummy.position.copy(p.pos);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      particleMesh.setMatrixAt(activeParticles, dummy.matrix);
      particleMesh.setColorAt(activeParticles, p.color);
      activeParticles++;
    }
    particleMesh.count = activeParticles;
    particleMesh.instanceMatrix.needsUpdate = true;
    if (particleMesh.instanceColor) particleMesh.instanceColor.needsUpdate = true;

    // Compute subtle optical lead indicator when RMB aiming from turret
    leadPoint = null;
    if (mountedTurret && input.buttons.has(2)) {
      const aimDir = tmpDir.set(
        Math.sin(mountedTurret.yaw) * Math.cos(mountedTurret.pitch),
        Math.sin(mountedTurret.pitch),
        Math.cos(mountedTurret.yaw) * Math.cos(mountedTurret.pitch),
      ).normalize();
      let best = null, bestDot = 0.92;
      for (const d of drones) {
        if (!d.active) continue;
        tmpA.subVectors(d.pos, mountedTurret.pivot);
        const dist = tmpA.length();
        if (dist > 360) continue;
        const dot = tmpA.multiplyScalar(1 / Math.max(1, dist)).dot(aimDir);
        if (dot > bestDot) { bestDot = dot; best = d; }
      }
      if (best) {
        leadPoint = computeLeadPoint(mountedTurret.pivot, best.pos, best.vel, MUZZLE_SPEED, BULLET_GRAVITY);
      }
    }
  }

  function getState() {
    const remaining = Math.max(0, waveTotal - waveSpawned) + drones.filter(d => d.active).length;
    return {
      phase,
      phaseTimer,
      dayRemaining: phase === 'day' ? Math.max(0, DAY_DURATION - phaseTimer) : 0,
      deployed,
      dusk: deployed && phase === 'day',
      wave,
      nightFactor,
      duskFactor,
      blackoutFactor,
      flashIntensity,
      night: nightFactor > 0.3,
      dronesRemaining: remaining,
      waveTotal,
      waveShotDown,
      intactTargets: targets.filter(t => !t.destroyed).length,
      totalTargets: targets.length,
      mounted: mountedTurret ? {
        id: mountedTurret.id,
        label: mountedTurret.label,
        heat: mountedTurret.heat,
        overheated: mountedTurret.overheated,
        aiming: input.buttons.has(2),
      } : null,
      nearestTurret: nearestTurret ? {
        label: nearestTurret.label,
        position: nearestTurret.position,
      } : null,
      leadPoint,
      nearestDroneDist,
      nearestDroneDiving,
      turrets: turrets.map(t => ({
        x: t.position.x,
        y: t.position.y,
        z: t.position.z,
        occupied: t === mountedTurret,
        disabled: t.disabledTimer > 0,
        alarm: t.alarmTimer > 0,
        nearest: t === nearestTurret,
      })),
      targets: targets.map(t => ({
        x: t.position.x,
        y: t.position.y,
        z: t.position.z,
        label: t.label,
        destroyed: t.destroyed,
        damaged: t.hp < t.maxHp && !t.destroyed,
        alarm: t.alarmTimer > 0,
      })),
      drones: drones.filter(d => d.active).map(d => ({
        x: d.pos.x,
        y: d.pos.y,
        z: d.pos.z,
        heading: Math.atan2(d.vel.x, d.vel.z),
        diving: d.diving,
        hp: d.hp,
        maxHp: d.maxHp,
      })),
    };
  }

  function resetPlayer(playerState) {
    if (playerState && mountedTurret) dismountTurret(playerState);
  }

  function dispose() {
    clearDeployment();
    group.removeFromParent();
    group.traverse(o => {
      if (o.geometry) o.geometry.dispose();
    });
    materials.forEach(m => m.dispose());
  }

  return {
    update,
    interact,
    getInteraction,
    triggerNight,
    resetPlayer,
    getState,
    turrets,
    targets,
    dispose,
  };
}
