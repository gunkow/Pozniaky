import * as THREE from 'three';
import { groundClear, inRing, segmentDistance } from '../life/routes.js';
import { FIXED_STEP } from '../runtime.js';
import { getMegaFormation } from './mega-formation.js';
import { buildMegaShahedMesh } from './mega-shahed-model.js';
import { createTramWhipEffect } from './tram-whip.js';

export const DAY_DURATION = 75;
export const DUSK_DEPLOY_LEAD = 16;
export const CLEAR_DURATION = 11;
export const MUZZLE_SPEED = 200;
export const BULLET_GRAVITY = 10.5;
export const DRONE_HIT_RADIUS = 3.2;
export const PLAYER_DRONE_HIT_RADIUS = 2.6;
export const BLAST_KNOCKBACK_RADIUS = 18;
export const KILL_BLAST_KNOCKBACK_RADIUS = 9;
export const HEAT_PER_SHOT = 0.0275 / 1.5;
export const HEAT_COOLING_FIRING = 0.03 / 1.5;
export const JARS_PER_MISSILE = 3;
export const KILLS_PER_MISSILE = 3;
export const INITIAL_MISSILES = 1;
export const MEGA_KILL_MISSILES = 2;
export const MAX_ACTIVE_JARS = 6;
export const JAR_PICKUP_RADIUS = 3.5;
export const SEEKER_HALF_ANGLE_DEG = 28;
export const SEEKER_LOCK_COS = Math.cos((SEEKER_HALF_ANGLE_DEG * Math.PI) / 180);
export const SEEKER_LOCK_RANGE = 620;
export const MISSILE_HIT_RADIUS = 6.5;
export const MISSILE_START_SPEED = 32;
export const MISSILE_MAX_SPEED = 142;
export const MISSILE_ACCEL = 92;
export const MISSILE_MAX_LIFE = 6.5;
export const DRONE_LINE_REACH = 320;
export const DRONE_MASS = 2;
const DRONE_HP = 3;
const MEGA_MULTIPLIER = 5;
const MEGA_BLAST_SCALE = 5.1;
const MAX_MEGA_DRONES = 10;
const MEGA_TRAIL_SPACING = 4.5;
const MAVIC_DAMAGE = DRONE_HP;
const LOG_DEER_SCALE = Math.log(1.5);
const LINE_PULL_FORCE = 54;
const DRONE_PULL_SPEED = 42;
const DRONE_CRUISE_DECAY = 0.55;
const DRONE_SINK_BASE = 8.0;
const DRONE_SINK_WEIGHTED = 26.0;
const SPIN_ENGAGE_DIST = 18.5;
const SPIN_EXIT_DIST = 26;
const SPIN_RADIUS_BASE = 11;
const SPIN_OMEGA_BASE = 2.75;
const SPIN_DESCENT_BASE = 7.5;
const TURRET_HEIGHT = 18;
const TRAM_WHIP_REACH = 285;
const TRAM_WHIP_DAMAGE_PER_SECOND = DRONE_HP / 3;
const TRAM_WHIP_RETRACT = .18;

const NIGHT_WAVE_TIERS = [
  { title: 'Перша тривога', summary: 'розвідувальний наліт' },
  { title: 'Щільний наліт', summary: 'парні пуски й подвійна спіраль Мегашахедів' },
  { title: 'Комбінована атака', summary: 'броньовані борти й посилені Мегашахеди' },
  { title: 'Масований удар', summary: 'частіші парні залпи й ескорт Мегашахедів' },
  { title: 'Шквал у небі', summary: 'висока швидкість, маневри й посилена броня' },
  { title: 'Затяжна облога', summary: 'максимальний тиск хвиль і важкий ескорт' },
];

export function getNightWaveConfig(wave = 1) {
  const n = Math.max(1, Math.floor(Number(wave) || 1));
  const tier = NIGHT_WAVE_TIERS[Math.min(n - 1, NIGHT_WAVE_TIERS.length - 1)];
  const regularCount = Math.min(40, 10 + (n - 1) * 3);
  const megaCount = Math.min(n, MAX_MEGA_DRONES);
  const waveTotal = regularCount + megaCount;
  const megaEscorts = n >= 4 ? Math.min(4, Math.floor((n - 2) / 2) + 1) : 0;
  const regularSpeedMin = +(Math.min(35.5, 24.5 + (n - 1) * 1.5)).toFixed(2);
  const regularSpeedJitter = 4;
  const diveMultiplier = +(Math.min(1.56, 1.28 + (n - 1) * 0.05)).toFixed(3);
  const megaHp = DRONE_HP * MEGA_MULTIPLIER + Math.min(15, Math.max(0, n - 2) * DRONE_HP);
  const megaSpeed = +(Math.min(24, 17 + (n - 1) * 1.2)).toFixed(2);
  const megaScale = +(Math.min(1.28, 1 + Math.max(0, n - 2) * 0.06)).toFixed(3);
  const armoredEvery = n < 3 ? 0 : n === 3 ? 4 : n <= 5 ? 3 : 2;
  const armoredHp = n >= 5 ? DRONE_HP + 2 : n >= 3 ? DRONE_HP + 1 : DRONE_HP;
  const salvoSize = Math.min(6, 3 + Math.floor(n / 2));
  const spawnIntervalMin = +(Math.max(0.75, 2.1 - (n - 1) * 0.28)).toFixed(2);
  const spawnIntervalMax = +(Math.max(1.35, 3.9 - (n - 1) * 0.52)).toFixed(2);
  const salvoPauseMin = +(Math.max(2.3, 5.8 - (n - 1) * 0.72)).toFixed(2);
  const salvoPauseMax = +(Math.max(3.6, 8.6 - (n - 1) * 1.05)).toFixed(2);
  const maxSimultaneous = Math.min(10, 3 + n);
  const pairEvery = n < 2 ? 0 : n === 2 ? 5 : n === 3 ? 4 : n <= 5 ? 3 : 2;
  const weaveAmp = n < 2 ? 0 : +(Math.min(0.48, 0.12 + (n - 2) * 0.09)).toFixed(3);
  const weaveFreq = +(1.35 + Math.min(1.1, (n - 1) * 0.16)).toFixed(2);
  const turretEvery = n >= 3 ? 3 : 4;
  const mannedPressureStart = n >= 3 ? 2 : n === 2 ? 3 : 4;
  const firstSpawnDelay = +(Math.max(0.6, 1.0 - (n - 1) * 0.08)).toFixed(2);
  return {
    wave: n,
    title: tier.title,
    summary: tier.summary,
    regularCount,
    waveTotal,
    megaCount,
    megaEscorts,
    regularSpeedMin,
    regularSpeedJitter,
    diveMultiplier,
    megaHp,
    megaSpeed,
    megaScale,
    armoredEvery,
    armoredHp,
    salvoSize,
    spawnIntervalMin,
    spawnIntervalMax,
    salvoPauseMin,
    salvoPauseMax,
    maxSimultaneous,
    pairEvery,
    weaveAmp,
    weaveFreq,
    turretEvery,
    mannedPressureStart,
    firstSpawnDelay,
  };
}

export function computePlayerMass(scale = 1) {
  return Math.pow(2, Math.log(Math.max(0.05, scale)) / LOG_DEER_SCALE);
}

export function computeDroneLineWeights(scale = 1, droneMass = DRONE_MASS) {
  const playerMass = computePlayerMass(scale);
  const totalMass = playerMass + droneMass;
  return {
    playerMass,
    droneMass,
    playerShare: droneMass / totalMass,
    droneShare: playerMass / totalMass,
    ratio: playerMass / droneMass,
  };
}

function makePuffTexture(size = 64) {
  const data = new Uint8Array(size * size * 4);
  const hash = (ix, iy) => {
    const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453;
    return n - Math.floor(n);
  };
  const vnoise = (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy), b = hash(ix + 1, iy);
    const c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size * 2 - 1;
      const v = (y + 0.5) / size * 2 - 1;
      const r = Math.hypot(u, v);
      const radial = Math.max(0, 1 - r);
      const baseFalloff = radial * radial * (3 - 2 * radial);
      const n = vnoise(u * 2.4 + 3.1, v * 2.4 + 5.7) * 0.62
        + vnoise(u * 5.2 + 11.3, v * 5.2 + 7.9) * 0.28
        + vnoise(u * 10.5 + 1.7, v * 10.5 + 19.3) * 0.1;
      const billow = Math.max(0, Math.min(1, baseFalloff * (0.52 + 0.72 * n)));
      const edgeFade = Math.max(0, Math.min(1, (1 - r) * 3.2));
      const alpha = Math.round(billow * edgeFade * 255);
      const shade = Math.round((0.78 + 0.22 * n) * 255);
      const idx = (y * size + x) * 4;
      data[idx] = shade;
      data[idx + 1] = shade;
      data[idx + 2] = shade;
      data[idx + 3] = alpha;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.needsUpdate = true;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

function makeBillboardMaterial(map, additive = false) {
  return new THREE.ShaderMaterial({
    uniforms: { uMap: { value: map } },
    vertexShader: `
      attribute vec3 aColor;
      attribute vec2 aMeta;
      varying vec2 vUv;
      varying vec3 vColor;
      varying float vOpacity;
      void main() {
        vUv = uv;
        vColor = aColor;
        vOpacity = aMeta.x;
        float rot = aMeta.y;
        float c = cos(rot), s = sin(rot);
        vec2 rotated = vec2(position.x * c - position.y * s, position.x * s + position.y * c);
        vec4 worldCenter = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float size = length(vec3(instanceMatrix[0].xyz));
        vec4 mvCenter = modelViewMatrix * worldCenter;
        mvCenter.xy += rotated * size;
        gl_Position = projectionMatrix * mvCenter;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      varying vec2 vUv;
      varying vec3 vColor;
      varying float vOpacity;
      void main() {
        vec4 tex = texture2D(uMap, vUv);
        float a = tex.a * vOpacity;
        if (a < 0.008) discard;
        gl_FragColor = vec4(vColor * tex.rgb, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}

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
      maxHp: 1,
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
        maxHp: 1,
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
      maxHp: 1,
    });
  }

  return targets;
}

export function selectJarSites(city, count = MAX_ACTIVE_JARS, center = null, existing = [], rng = Math.random) {
  const origin = center || city?.spawn || new THREE.Vector3();
  const obstacles = [...(city?.buildings || []), ...(city?.waterAreas || [])];
  const roads = city?.roads || [];
  const existingPts = existing.map(j => [j.position.x, j.position.z]);
  const sites = [];

  const farEnough = (x, z, minSep = 28) =>
    sites.every(s => Math.hypot(s.position.x - x, s.position.z - z) >= minSep)
    && existingPts.every(([px, pz]) => Math.hypot(px - x, pz - z) >= minSep);

  // 1. Collect facade/window candidates on nearby buildings (varied heights from 2nd floor up)
  const windowCandidates = [];
  const buildings = (city?.buildings || []).filter(b => {
    if (!b.footprint || b.footprint.length < 3 || b.height < 6.5) return false;
    const d = Math.hypot(b.center.x - origin.x, b.center.z - origin.z);
    return d >= 22 && d <= 245;
  });
  for (const b of buildings) {
    const ring = b.footprint;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], c = ring[(i + 1) % ring.length];
      const dx = c[0] - a[0], dz = c[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 6) continue;
      const mx = (a[0] + c[0]) * 0.5, mz = (a[1] + c[1]) * 0.5;
      const dMid = Math.hypot(mx - origin.x, mz - origin.z);
      if (dMid < 24 || dMid > 240) continue;
      const nx = -dz / len, nz = dx / len;
      let outX = nx, outZ = nz;
      if (inRing([mx + outX * 0.45, mz + outZ * 0.45], ring)) {
        outX = -nx; outZ = -nz;
        if (inRing([mx + outX * 0.45, mz + outZ * 0.45], ring)) continue;
      }
      const jarPt = [mx + outX * 1.9, mz + outZ * 1.9];
      if (!groundClear(jarPt, obstacles, 0.9)) continue;
      windowCandidates.push({
        kind: 'window',
        x: jarPt[0],
        z: jarPt[1],
        wallX: mx + outX * 0.08,
        wallZ: mz + outZ * 0.08,
        wallYaw: Math.atan2(outX, outZ),
        maxH: Math.min(b.height - 2.3, 23),
        label: b.address ? `Вікно · ${b.address}` : 'Вікно у дворі',
      });
    }
  }

  // Shuffle window candidates using rng
  for (let i = windowCandidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [windowCandidates[i], windowCandidates[j]] = [windowCandidates[j], windowCandidates[i]];
  }

  const windowTarget = Math.max(1, Math.round(count * 0.7));
  for (const cand of windowCandidates) {
    if (sites.length >= windowTarget) break;
    if (!farEnough(cand.x, cand.z, 30)) continue;
    const minFloor = 3.3;
    const floors = Math.max(1, Math.floor((cand.maxH - minFloor) / 3.1) + 1);
    const floorIdx = Math.floor(rng() * floors);
    const y = Math.min(cand.maxH, minFloor + floorIdx * 3.1);
    sites.push({
      kind: 'window',
      label: cand.label,
      position: new THREE.Vector3(cand.x, y, cand.z),
      wallPosition: new THREE.Vector3(cand.wallX, y - 0.15, cand.wallZ),
      wallYaw: cand.wallYaw,
    });
  }

  // 2. Fill remaining spots with accessible courtyard / street-level spots
  const offRoad = (p, margin) => roads.every(r => {
    for (let i = 1; i < (r.points || []).length; i++) {
      if (segmentDistance(p, r.points[i - 1], r.points[i]) < (r.width || 7) / 2 + margin) return false;
    }
    return true;
  });

  for (let attempt = 0; attempt < 90 && sites.length < count; attempt++) {
    const angle = rng() * Math.PI * 2;
    const dist = 28 + rng() * 175;
    const x = origin.x + Math.cos(angle) * dist;
    const z = origin.z + Math.sin(angle) * dist;
    if (!farEnough(x, z, 28)) continue;
    if (!groundClear([x, z], obstacles, 2.0) || !offRoad([x, z], 1.5)) continue;
    sites.push({
      kind: 'courtyard',
      label: 'Двір Позняків',
      position: new THREE.Vector3(x, 1.75, z),
      wallPosition: null,
      wallYaw: 0,
    });
  }

  return sites;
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

  // Tactical weapon light cone along barrel axis (aligns with Perun seeker cone)
  const spotConeGeo = new THREE.ConeGeometry(16.5, 92, 16, 1, true);
  spotConeGeo.rotateX(-Math.PI / 2);
  spotConeGeo.translate(0, 0, 46);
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
  const intactGroup = new THREE.Group();
  const ruinGroup = new THREE.Group();
  ruinGroup.visible = false;
  group.add(intactGroup, ruinGroup);

  const beaconMat = new THREE.MeshBasicMaterial({ color: '#58d084' });
  const ringMat = new THREE.MeshBasicMaterial({
    color: '#58d084', side: THREE.DoubleSide, transparent: true, opacity: 0.42,
  });
  const spireMat = new THREE.MeshBasicMaterial({
    color: '#58d084', transparent: true, opacity: 0.06, depthWrite: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  let beacon = null;
  let beaconBaseY = 3.4;
  let ringRadius = 4.8;

  if (target.kind === 'substation') {
    const pad = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.3, 6.2), mats.concrete);
    pad.position.y = 0.15;
    intactGroup.add(pad);
    const body = new THREE.Mesh(new THREE.BoxGeometry(5.0, 2.7, 3.6), mats.substation);
    body.position.set(-0.3, 1.65, 0);
    body.castShadow = true; body.receiveShadow = true;
    intactGroup.add(body);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(5.3, 0.25, 3.9), mats.steel);
    roof.position.set(-0.3, 3.05, 0);
    intactGroup.add(roof);
    for (const z of [-1.0, 0, 1.0]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.45, 2.0, 0.45), mats.copper);
      fin.position.set(2.55, 1.3, z);
      intactGroup.add(fin);
    }

    // Ruins: scorched pad, jagged wall stubs, twisted steel frame, glowing transformer core
    const scorchPad = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.24, 6.4), mats.scorch);
    scorchPad.position.y = 0.12;
    ruinGroup.add(scorchPad);
    for (const [w, h, d, x, y, z, rx, ry, rz, m] of [
      [2.2, 1.15, 0.48, -1.6, 0.72, -1.55, 0.08, 0.14, -0.1, mats.substation],
      [1.75, 0.9, 2.6, -2.55, 0.6, 0.2, -0.06, -0.08, 0.16, mats.substation],
      [1.45, 0.78, 0.45, 0.9, 0.55, 1.5, -0.15, -0.22, 0.12, mats.substation],
      [0.2, 2.1, 0.2, -1.1, 1.15, 0.9, 0.28, 0.2, -0.34, mats.steelDark],
      [2.6, 0.16, 0.24, 0.2, 0.88, -0.7, 0.14, 0.42, -0.22, mats.steelDark],
      [0.45, 0.85, 0.45, 2.45, 0.55, -0.9, 0.25, 0.1, 0.35, mats.copper],
    ]) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, rz);
      mesh.castShadow = true;
      ruinGroup.add(mesh);
    }
    const coreEmber = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.62, 1.25), mats.ember);
    coreEmber.position.set(-0.2, 0.44, 0.1);
    coreEmber.rotation.y = 0.22;
    ruinGroup.add(coreEmber);

    beaconBaseY = 3.4;
    beacon = new THREE.Mesh(new THREE.SphereGeometry(0.26, 8, 6), beaconMat);
    beacon.position.set(-0.3, beaconBaseY, 0);
    group.add(beacon);
    ringRadius = 5.4;
  } else if (target.kind === 'comms') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.6, 2.6), mats.concrete);
    base.position.y = 0.3;
    intactGroup.add(base);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.55, 12.5, 6), mats.steel);
    mast.position.y = 6.55;
    mast.castShadow = true;
    intactGroup.add(mast);
    for (const [y, a] of [[7.5, 0], [9.6, 1.9], [11.0, -1.3]]) {
      const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.32, 10), mats.white);
      dish.rotation.set(Math.PI / 2, 0, a);
      dish.position.set(Math.sin(a) * 0.65, y, Math.cos(a) * 0.65);
      intactGroup.add(dish);
    }

    // Ruins: scorched base, twisted snapped mast stump, bent crossbeam, sparking junction box
    const scorchBase = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.46, 2.8), mats.scorch);
    scorchBase.position.y = 0.23;
    ruinGroup.add(scorchBase);
    const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.56, 2.35, 6), mats.steelDark);
    stump.position.set(0.15, 1.32, -0.1);
    stump.rotation.set(0.24, 0.3, -0.35);
    stump.castShadow = true;
    ruinGroup.add(stump);
    const brace = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.16, 0.18), mats.steelDark);
    brace.position.set(-0.45, 0.85, 0.45);
    brace.rotation.set(0.35, -0.5, 0.28);
    ruinGroup.add(brace);
    const junctionEmber = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.36, 0.45), mats.ember);
    junctionEmber.position.set(0.65, 0.58, 0.55);
    junctionEmber.rotation.y = -0.3;
    ruinGroup.add(junctionEmber);

    beaconBaseY = 13.0;
    beacon = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 6), beaconMat);
    beacon.position.y = beaconBaseY;
    group.add(beacon);
    ringRadius = 3.2;
  } else {
    // Boiler house (Котельня)
    const hall = new THREE.Mesh(new THREE.BoxGeometry(7.2, 4.2, 8.8), mats.brick);
    hall.position.y = 2.1;
    hall.castShadow = true; hall.receiveShadow = true;
    intactGroup.add(hall);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.35, 9.2), mats.steel);
    cap.position.y = 4.3;
    intactGroup.add(cap);
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.72, 13.5, 10), mats.steel);
    stack.position.set(2.2, 6.75, -2.1);
    stack.castShadow = true;
    intactGroup.add(stack);

    // Ruins: scorched slab, jagged broken brick wall stubs, snapped chimney stump, glowing coal bed
    const scorchFloor = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.26, 9.4), mats.scorch);
    scorchFloor.position.y = 0.13;
    ruinGroup.add(scorchFloor);
    for (const [w, h, d, x, y, z, rx, ry, rz] of [
      [6.6, 1.55, 0.68, -0.2, 0.9, -4.05, 0.04, 0.05, -0.04],
      [2.9, 2.25, 0.68, -2.0, 1.25, 4.0, -0.05, -0.08, 0.06],
      [0.68, 1.75, 6.1, -3.25, 1.0, -0.5, 0.03, 0.04, 0.09],
      [0.68, 1.35, 5.2, 3.25, 0.8, 0.9, -0.04, -0.06, -0.1],
      [2.6, 0.25, 1.8, -0.9, 0.55, 1.2, 0.22, 0.4, -0.28],
    ]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats.brickRuins);
      wall.position.set(x, y, z);
      wall.rotation.set(rx, ry, rz);
      wall.castShadow = true;
      ruinGroup.add(wall);
    }
    const stackStump = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.76, 2.6, 10), mats.steelDark);
    stackStump.position.set(2.2, 1.35, -2.1);
    stackStump.rotation.set(0.14, 0, -0.18);
    stackStump.castShadow = true;
    ruinGroup.add(stackStump);
    const furnaceEmber = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.52, 3.8), mats.ember);
    furnaceEmber.position.set(-0.35, 0.34, -0.3);
    furnaceEmber.rotation.y = 0.12;
    ruinGroup.add(furnaceEmber);

    beaconBaseY = 13.7;
    beacon = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), beaconMat);
    beacon.position.set(2.2, beaconBaseY, -2.1);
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

  return { group, intactGroup, ruinGroup, beacon, beaconBaseY, beaconMat, ring, ringMat, spire, spireMat };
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

function makeHryvniaTextures() {
  if (typeof document === 'undefined') return null;
  const mkTex = (w, h, draw) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    draw(ctx, w, h);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  };

  const face = mkTex(512, 256, (ctx, w, h) => {
    ctx.fillStyle = '#ece5cb';
    ctx.fillRect(0, 0, w, h);

    const bg = ctx.createLinearGradient(16, 16, w - 16, h - 16);
    bg.addColorStop(0, '#0d5e48');
    bg.addColorStop(0.42, '#17835f');
    bg.addColorStop(0.74, '#c79626');
    bg.addColorStop(1, '#0e634c');
    ctx.fillStyle = bg;
    ctx.fillRect(16, 16, w - 32, h - 32);

    // Subtle banknote guilloche grid
    ctx.strokeStyle = 'rgba(255, 244, 196, 0.22)';
    ctx.lineWidth = 2;
    for (let x = -h; x < w + h; x += 22) {
      ctx.beginPath(); ctx.moveTo(x, 16); ctx.lineTo(x + h * 0.7, h - 16); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + h * 0.7, 16); ctx.lineTo(x, h - 16); ctx.stroke();
    }

    // Crisp inner banknote frame
    ctx.strokeStyle = '#062e23';
    ctx.lineWidth = 6;
    ctx.strokeRect(20, 20, w - 40, h - 40);
    ctx.strokeStyle = '#f3c64f';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(28, 28, w - 56, h - 56);

    // Left Ukrainian banknote watermark oval + denomination
    ctx.fillStyle = 'rgba(238, 232, 206, 0.92)';
    ctx.beginPath();
    ctx.ellipse(106, 114, 50, 62, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0b4f3c';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#0d634b';
    ctx.font = '900 62px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('₴', 106, 116);

    ctx.fillStyle = '#fff3be';
    ctx.strokeStyle = '#05291f';
    ctx.lineWidth = 5;
    ctx.font = '900 38px sans-serif';
    ctx.textAlign = 'left';
    ctx.strokeText('1000', 42, 208);
    ctx.fillText('1000', 42, 208);

    // Right medallion + bold Hryvnia emblem & 1000 UAH
    const med = ctx.createRadialGradient(394, 124, 6, 394, 124, 66);
    med.addColorStop(0, '#ffe98a');
    med.addColorStop(0.65, '#d69d24');
    med.addColorStop(1, '#0b523e');
    ctx.fillStyle = med;
    ctx.beginPath();
    ctx.arc(394, 124, 62, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#05291f';
    ctx.lineWidth = 4.5;
    ctx.stroke();

    ctx.fillStyle = '#05291f';
    ctx.font = '900 76px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('₴', 394, 128);

    ctx.fillStyle = '#ffe98a';
    ctx.strokeStyle = '#05291f';
    ctx.lineWidth = 6;
    ctx.font = '900 40px sans-serif';
    ctx.textAlign = 'right';
    ctx.strokeText('1000', w - 36, 58);
    ctx.fillText('1000', w - 36, 58);

    ctx.fillStyle = '#ffe98a';
    ctx.font = '900 22px sans-serif';
    ctx.strokeText('ГРИВЕНЬ', w - 36, 212);
    ctx.fillText('ГРИВЕНЬ', w - 36, 212);
  });

  const edge = mkTex(256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#dfd8bc';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 3) {
      ctx.fillStyle = y % 6 === 0 ? '#cfc8ab' : '#eae3c8';
      ctx.fillRect(0, y, w, 2);
      ctx.fillStyle = y % 9 === 0 ? '#1b4f3d' : '#6c8573';
      ctx.fillRect(0, y + 2, w, 1);
    }
    ctx.fillStyle = 'rgba(18, 108, 78, 0.34)';
    ctx.fillRect(22, 0, 68, h);
    ctx.fillRect(w - 94, 0, 72, h);
  });

  const strap = mkTex(128, 256, (ctx, w, h) => {
    ctx.fillStyle = '#efe7cd';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#b9ad8c';
    ctx.fillRect(0, 0, 8, h);
    ctx.fillRect(w - 8, 0, 8, h);
    // Blue & yellow Ukrainian bank-strap stripe
    ctx.fillStyle = '#0e5ec4';
    ctx.fillRect(8, 24, w - 16, 15);
    ctx.fillRect(8, h - 54, w - 16, 15);
    ctx.fillStyle = '#eab316';
    ctx.fillRect(8, 39, w - 16, 15);
    ctx.fillRect(8, h - 39, w - 16, 15);

    ctx.fillStyle = '#073528';
    ctx.font = '900 60px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('₴', w / 2, h / 2 - 10);
    ctx.font = '900 26px sans-serif';
    ctx.fillText('НБУ', w / 2, h / 2 + 34);
  });

  if (!face || !edge || !strap) return null;
  return {
    face,
    edge,
    strap,
    dispose() {
      face.dispose();
      edge.dispose();
      strap.dispose();
    },
  };
}

function buildJarMesh(mats, geos) {
  const root = new THREE.Group();
  root.visible = false;

  const spinGroup = new THREE.Group();
  root.add(spinGroup);

  // Tilted, self-glowing wad of Ukrainian hryvnia banknotes ("пачка гривень") spinning cleanly
  const tiltGroup = new THREE.Group();
  tiltGroup.rotation.set(0.58, 0, 0.22);
  spinGroup.add(tiltGroup);

  const slabMats = [mats.billEdge, mats.billEdge, mats.billFace, mats.billFace, mats.billEdge, mats.billEdge];
  const fanOffsets = [
    { y: -0.098, yaw: -0.055, x: -0.008, z: -0.01 },
    { y: 0, yaw: 0.012, x: 0.008, z: 0 },
    { y: 0.098, yaw: 0.06, x: -0.004, z: 0.012 },
  ];
  for (const off of fanOffsets) {
    const slab = new THREE.Mesh(geos.billSlab, slabMats);
    slab.position.set(off.x, off.y, off.z);
    slab.rotation.y = off.yaw;
    tiltGroup.add(slab);
  }

  const strapMats = [mats.billStrapSide, mats.billStrapSide, mats.billStrap, mats.billStrap, mats.billStrap, mats.billStrap];
  const strap = new THREE.Mesh(geos.billStrap, strapMats);
  tiltGroup.add(strap);

  // Optional window sill + waving silhouette sticking out beside facade jars
  const windowGroup = new THREE.Group();
  windowGroup.visible = false;
  const frame = new THREE.Mesh(geos.winFrame, mats.gunmetal);
  windowGroup.add(frame);
  const pane = new THREE.Mesh(geos.winPane, mats.jarWindow);
  pane.position.z = 0.04;
  windowGroup.add(pane);
  const sill = new THREE.Mesh(geos.winSill, mats.concrete);
  sill.position.set(0, -0.68, 0.18);
  windowGroup.add(sill);
  const torso = new THREE.Mesh(geos.winTorso, mats.droneBody);
  torso.position.set(-0.22, -0.22, 0.26);
  windowGroup.add(torso);
  const head = new THREE.Mesh(geos.winHead, mats.copper);
  head.position.set(-0.22, 0.16, 0.28);
  windowGroup.add(head);
  const armPivot = new THREE.Group();
  armPivot.position.set(0.02, -0.08, 0.28);
  const arm = new THREE.Mesh(geos.winArm, mats.copper);
  arm.position.set(0.18, 0.18, 0.12);
  arm.rotation.set(-0.35, 0, -0.6);
  armPivot.add(arm);
  windowGroup.add(armPivot);

  return { root, spinGroup, windowGroup, armPivot };
}

function buildMavicMesh(mats, geos) {
  const root = new THREE.Group();
  root.visible = false;

  const bodyGroup = new THREE.Group();
  bodyGroup.scale.setScalar(2.85);
  root.add(bodyGroup);

  const hull = new THREE.Mesh(geos.mavicBody, mats.mavicBody);
  bodyGroup.add(hull);

  const canopy = new THREE.Mesh(geos.mavicTop, mats.mavicTop);
  canopy.position.set(0, 0.068, -0.02);
  bodyGroup.add(canopy);

  const gimbal = new THREE.Mesh(geos.mavicGimbal, mats.gunmetal);
  gimbal.position.set(0, -0.025, 0.22);
  bodyGroup.add(gimbal);

  const lens = new THREE.Mesh(geos.mavicCamera, mats.mavicCamera);
  lens.position.set(0, -0.025, 0.265);
  bodyGroup.add(lens);

  const led = new THREE.Mesh(geos.mavicLed, mats.mavicLed);
  led.position.set(0, -0.055, -0.18);
  bodyGroup.add(led);

  const topBeacon = new THREE.Mesh(geos.mavicLed, mats.mavicLed);
  topBeacon.scale.setScalar(0.72);
  topBeacon.position.set(0, 0.11, -0.06);
  bodyGroup.add(topBeacon);

  const armAnchors = [
    { x: -0.25, y: 0.02, z: 0.22, yaw: 0.68 },
    { x: 0.25, y: 0.02, z: 0.22, yaw: -0.68 },
    { x: -0.24, y: -0.01, z: -0.22, yaw: -0.66 },
    { x: 0.24, y: -0.01, z: -0.22, yaw: 0.66 },
  ];

  const rotors = [];
  for (const a of armAnchors) {
    const arm = new THREE.Mesh(geos.mavicArm, mats.mavicArm);
    arm.position.set(a.x * 0.56, a.y * 0.5, a.z * 0.54);
    arm.rotation.y = a.yaw;
    bodyGroup.add(arm);

    const motor = new THREE.Mesh(geos.mavicMotor, mats.gunmetal);
    motor.position.set(a.x, a.y + 0.018, a.z);
    bodyGroup.add(motor);

    const rotorGroup = new THREE.Group();
    rotorGroup.position.set(a.x, a.y + 0.044, a.z);
    const bladeA = new THREE.Mesh(geos.mavicBlade, mats.mavicBlade);
    const bladeB = new THREE.Mesh(geos.mavicBlade, mats.mavicBlade);
    bladeB.rotation.y = Math.PI / 2;
    const disc = new THREE.Mesh(geos.mavicRotorDisc, mats.mavicRotorDisc);
    rotorGroup.add(bladeA, bladeB, disc);
    bodyGroup.add(rotorGroup);
    rotors.push(rotorGroup);
  }

  return { root, bodyGroup, rotors, led };
}

export function createDefense({ scene, city, world, RAPIER, input, onMessage = () => {}, onEvent = () => {} }) {
  let jarBank = 0;
  const group = new THREE.Group();
  group.name = 'Air defense';
  scene.add(group);

  const billTextures = makeHryvniaTextures();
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
    scorch: trackMat(new THREE.MeshStandardMaterial({ color: '#1b1918', roughness: 0.96, metalness: 0.08 })),
    brickRuins: trackMat(new THREE.MeshStandardMaterial({ color: '#5b392e', roughness: 0.94 })),
    steelDark: trackMat(new THREE.MeshStandardMaterial({ color: '#31363a', roughness: 0.66, metalness: 0.52 })),
    ember: trackMat(new THREE.MeshStandardMaterial({ color: '#2b130b', emissive: '#ff5214', emissiveIntensity: 1.35, roughness: 0.82 })),
    droneBody: trackMat(new THREE.MeshStandardMaterial({ color: '#262b30', roughness: 0.75, metalness: 0.2 })),
    droneNose: trackMat(new THREE.MeshStandardMaterial({ color: '#393e44', roughness: 0.6 })),
    billFace: trackMat(new THREE.MeshStandardMaterial({ color: billTextures ? '#b9decb' : '#35b879', map: billTextures?.face || null, roughness: 0.68, metalness: 0.02, emissive: '#58f2a2', emissiveMap: billTextures?.face || null, emissiveIntensity: 0.46 })),
    billEdge: trackMat(new THREE.MeshStandardMaterial({ color: billTextures ? '#cec8b0' : '#d6d0b8', map: billTextures?.edge || null, roughness: 0.74, metalness: 0.01, emissive: '#5ae098', emissiveMap: billTextures?.edge || null, emissiveIntensity: 0.32 })),
    billStrap: trackMat(new THREE.MeshStandardMaterial({ color: billTextures ? '#d8d0ba' : '#eee4c8', map: billTextures?.strap || null, roughness: 0.66, metalness: 0.01, emissive: '#ffd978', emissiveMap: billTextures?.strap || null, emissiveIntensity: 0.36 })),
    billStrapSide: trackMat(new THREE.MeshStandardMaterial({ color: '#cfc6ab', roughness: 0.7, emissive: '#ffcf66', emissiveIntensity: 0.25 })),
    mavicBody: trackMat(new THREE.MeshStandardMaterial({ color: '#454c54', roughness: 0.52, metalness: 0.35 })),
    mavicTop: trackMat(new THREE.MeshStandardMaterial({ color: '#6b7580', roughness: 0.48, metalness: 0.28 })),
    mavicArm: trackMat(new THREE.MeshStandardMaterial({ color: '#343940', roughness: 0.58, metalness: 0.38 })),
    mavicBlade: trackMat(new THREE.MeshStandardMaterial({ color: '#c4cdd6', roughness: 0.42, metalness: 0.2 })),
    mavicRotorDisc: trackMat(new THREE.MeshBasicMaterial({ color: '#9cf5ff', transparent: true, opacity: 0.34, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })),
    mavicLed: trackMat(new THREE.MeshBasicMaterial({ color: '#5effae' })),
    mavicCamera: trackMat(new THREE.MeshBasicMaterial({ color: '#78e8ff' })),
    jarWindow: trackMat(new THREE.MeshBasicMaterial({ color: '#ffe094' })),
  };

  const sharedGeos = {
    billSlab: new THREE.BoxGeometry(1.06, 0.096, 0.54),
    billStrap: new THREE.BoxGeometry(0.22, 0.312, 0.568),
    winFrame: new THREE.BoxGeometry(1.24, 1.44, 0.12),
    winPane: new THREE.BoxGeometry(1.04, 1.24, 0.08),
    winSill: new THREE.BoxGeometry(1.36, 0.12, 0.42),
    winTorso: new THREE.BoxGeometry(0.34, 0.48, 0.24),
    winHead: new THREE.SphereGeometry(0.14, 8, 6),
    winArm: new THREE.BoxGeometry(0.11, 0.42, 0.11),
    mavicBody: new THREE.BoxGeometry(0.18, 0.09, 0.34),
    mavicTop: new THREE.BoxGeometry(0.14, 0.045, 0.24),
    mavicGimbal: new THREE.SphereGeometry(0.052, 8, 6),
    mavicCamera: new THREE.CylinderGeometry(0.026, 0.026, 0.03, 8),
    mavicArm: new THREE.BoxGeometry(0.034, 0.026, 0.31),
    mavicMotor: new THREE.CylinderGeometry(0.032, 0.036, 0.044, 8),
    mavicBlade: new THREE.BoxGeometry(0.26, 0.008, 0.026),
    mavicRotorDisc: new THREE.CylinderGeometry(0.14, 0.14, 0.006, 12),
    mavicLed: new THREE.SphereGeometry(0.042, 8, 6),
    debrisBox: new THREE.BoxGeometry(1, 1, 1),
    debrisCyl: new THREE.CylinderGeometry(0.42, 0.5, 1, 8),
    debrisDish: new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
  };
  sharedGeos.mavicCamera.rotateX(Math.PI / 2);

  const spawn = city.spawn || new THREE.Vector3();
  const turrets = [];
  const targets = [];
  const targetDebris = [];
  const pendingBlasts = [];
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

  const puffTexture = makePuffTexture(64);

  // Blast shockwave rings
  const MAX_SHOCK_RINGS = 16;
  const shockRingGeo = new THREE.RingGeometry(0.72, 1.0, 32);
  const shockRings = Array.from({ length: MAX_SHOCK_RINGS }, () => {
    const mat = trackMat(new THREE.MeshBasicMaterial({
      color: '#ffe3b3', transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    const mesh = new THREE.Mesh(shockRingGeo, mat);
    mesh.visible = false;
    group.add(mesh);
    return { active: false, life: 0, maxLife: 0.36, maxScale: 18, baseOpacity: 0.58, mesh, mat };
  });
  let shockRingCursor = 0;

  // Billowing smoke pool (alpha-blended soft cloudy billboards)
  const MAX_SMOKE = 360;
  const smokeGeo = new THREE.PlaneGeometry(1, 1);
  const smokeColorBuf = new Float32Array(MAX_SMOKE * 3);
  const smokeMetaBuf = new Float32Array(MAX_SMOKE * 2);
  const smokeColorAttr = new THREE.InstancedBufferAttribute(smokeColorBuf, 3);
  const smokeMetaAttr = new THREE.InstancedBufferAttribute(smokeMetaBuf, 2);
  smokeColorAttr.setUsage(THREE.DynamicDrawUsage);
  smokeMetaAttr.setUsage(THREE.DynamicDrawUsage);
  smokeGeo.setAttribute('aColor', smokeColorAttr);
  smokeGeo.setAttribute('aMeta', smokeMetaAttr);
  const smokeMat = trackMat(makeBillboardMaterial(puffTexture, false));
  const smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, MAX_SMOKE);
  smokeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  smokeMesh.frustumCulled = false;
  smokeMesh.renderOrder = 4;
  smokeMesh.count = 0;
  group.add(smokeMesh);
  const smokeParticles = Array.from({ length: MAX_SMOKE }, () => ({
    active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(),
    life: 0, maxLife: 1, startSize: 1, endSize: 3, drag: 2.5, buoyancy: 1.5,
    rot: 0, rotVel: 0, opacity: 0.6,
    colorStart: new THREE.Color(), colorEnd: new THREE.Color(),
  }));
  let smokeCursor = 0;

  // Incandescent fireball & flash pool (additive soft cloudy billboards)
  const MAX_FIRE = 260;
  const fireGeo = new THREE.PlaneGeometry(1, 1);
  const fireColorBuf = new Float32Array(MAX_FIRE * 3);
  const fireMetaBuf = new Float32Array(MAX_FIRE * 2);
  const fireColorAttr = new THREE.InstancedBufferAttribute(fireColorBuf, 3);
  const fireMetaAttr = new THREE.InstancedBufferAttribute(fireMetaBuf, 2);
  fireColorAttr.setUsage(THREE.DynamicDrawUsage);
  fireMetaAttr.setUsage(THREE.DynamicDrawUsage);
  fireGeo.setAttribute('aColor', fireColorAttr);
  fireGeo.setAttribute('aMeta', fireMetaAttr);
  const fireMat = trackMat(makeBillboardMaterial(puffTexture, true));
  const fireMesh = new THREE.InstancedMesh(fireGeo, fireMat, MAX_FIRE);
  fireMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  fireMesh.frustumCulled = false;
  fireMesh.renderOrder = 5;
  fireMesh.count = 0;
  group.add(fireMesh);
  const fireParticles = Array.from({ length: MAX_FIRE }, () => ({
    active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(),
    life: 0, maxLife: 0.6, startSize: 1, endSize: 4, drag: 4.5, buoyancy: 2.5,
    rot: 0, rotVel: 0, peakOpacity: 0.9,
    colorHot: new THREE.Color('#fff5cf'), colorMid: new THREE.Color('#ff841f'), colorCool: new THREE.Color('#b82406'),
  }));
  let fireCursor = 0;

  // Glowing shrapnel & spark streaks
  const MAX_SPARKS = 360;
  const sparkGeo = new THREE.BoxGeometry(0.11, 0.11, 1.0);
  const sparkMat = trackMat(new THREE.MeshBasicMaterial({ color: '#ffffff' }));
  const sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
  sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  sparkMesh.frustumCulled = false;
  sparkMesh.count = 0;
  group.add(sparkMesh);
  const sparks = Array.from({ length: MAX_SPARKS }, () => ({
    active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(),
    life: 0, maxLife: 0.6, thickness: 1, drag: 1.4, gravity: 15,
    colorStart: new THREE.Color('#fff0a8'), colorEnd: new THREE.Color('#ff5514'),
  }));
  let sparkCursor = 0;
  const tmpCol = new THREE.Color();

  const flashLight = new THREE.PointLight('#ff9e44', 0, 380, 1.4);
  group.add(flashLight);

  // Shahed drone pool
  const MAX_DRONES = 24;
  const drones = Array.from({ length: MAX_DRONES + MAX_MEGA_DRONES }, (_, index) => {
    const mega = index >= MAX_DRONES;
    const visual = mega ? buildMegaShahedMesh() : buildDroneMesh(mats);
    visual.root.visible = false;
    group.add(visual.root);
    if (mega) {
      const megaMaterials = new Set();
      visual.root.traverse(mesh => { if (mesh.isMesh) megaMaterials.add(mesh.material); });
      materials.push(...megaMaterials);
    } else {
      materials.push(visual.strobeMat, visual.exhaustMat);
    }
    const maxHp = DRONE_HP * (mega ? MEGA_MULTIPLIER : 1);
    return {
      id: index,
      active: false,
      mega,
      armored: false,
      mass: DRONE_MASS * (mega ? MEGA_MULTIPLIER : 1),
      hitRadius: DRONE_HIT_RADIUS * (mega ? 1.8 : 1),
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      waypoint: new THREE.Vector3(),
      waypoint2: new THREE.Vector3(),
      waypointStep: 0,
      targetRef: null,
      targetKind: 'target',
      hp: maxHp,
      maxHp,
      speed: 26,
      diveMultiplier: 1.28,
      weaveAmp: 0,
      weaveFreq: 1.35,
      formation: null,
      formationRoll: 0,
      diving: false,
      falling: false,
      tramThrown: false,
      finishSource: null,
      smokeTimer: 0,
      phase: 0,
      inertiaTimer: 0,
      inertiaMax: 0,
      instability: 0,
      wobblePhase: 0,
      fishingCreditTimer: 0,
      visual,
    };
  });

  // Donation jar pool ("Банки" for daytime collection)
  const jars = Array.from({ length: MAX_ACTIVE_JARS }, (_, index) => {
    const visual = buildJarMesh(mats, sharedGeos);
    group.add(visual.root);
    group.add(visual.windowGroup);
    return {
      id: `jar-${index + 1}`,
      active: false,
      kind: 'courtyard',
      label: '',
      position: new THREE.Vector3(),
      wallPosition: null,
      wallYaw: 0,
      phase: index * 1.15,
      visual,
    };
  });

  // Mavic quadcopter interceptor pool
  const MAX_MISSILES_IN_FLIGHT = 6;
  const missilesPool = Array.from({ length: MAX_MISSILES_IN_FLIGHT }, () => {
    const visual = buildMavicMesh(mats, sharedGeos);
    group.add(visual.root);
    return {
      active: false,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      speed: MISSILE_START_SPEED,
      age: 0,
      life: 0,
      target: null,
      smokeTimer: 0,
      visual,
    };
  });

  // Scenario state
  let phase = 'day'; // 'day' | 'night' | 'clear'
  let phaseTimer = 0;
  let wave = 0;
  let currentWaveCfg = getNightWaveConfig(1);
  let lastMegaAngle = 0;
  let nightFactor = 0;
  let duskFactor = 0;
  let blackoutFactor = 0;
  let blackoutActive = false;
  let flashIntensity = 0;
  let waveTotal = 0;
  let waveSpawned = 0;
  let waveShotDown = 0;
  let totalShotDown = 0;
  let totalWaveDrones = 0;
  let wavesCleared = 0;
  let jarsCollected = 0;
  let killBank = 0;
  let missiles = INITIAL_MISSILES;
  let missileCooldown = 0;
  let emptyClickCooldown = 0;
  let prevRmbDown = false;
  let lockedDrone = null;
  let spawnTimer = 0;
  let mountedTurret = null;
  let leadPoint = null;
  let nearestTurret = null;
  let nearestDroneDist = Infinity;
  let nearestDroneDiving = false;
  const lastPlayerPos = spawn.clone();
  let handLaunchAllowed = true;

  function canHandLaunchState(playerState) {
    if (!playerState || mountedTurret || playerState.turret || playerState.tram || playerState.grabbed || playerState.pneumatic ||
        playerState.milking || playerState.ragdoll || playerState.knockbackImpulse) {
      return false;
    }
    return !['turret', 'drive', 'knockback', 'fall', 'dragged'].includes(playerState.mode);
  }

  const dummy = new THREE.Object3D();
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  const tmpPrev = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpM1 = new THREE.Vector3();
  const tmpM2 = new THREE.Vector3();
  const tmpM3 = new THREE.Vector3();
  const tmpImpactDelta = new THREE.Vector3();
  const zForward = new THREE.Vector3(0, 0, 1);
  const IDENTITY_ROT = { x: 0, y: 0, z: 0, w: 1 };
  const droneCollisionShape = RAPIER?.Ball ? new RAPIER.Ball(0.85) : null;
  let lastPlayerCollider = null;
  let lastPlayerBody = null;

  const tallObstacles = (city.buildings || []).filter(b => b.height >= 20 && b.footprint?.length >= 3);
  let lineOwner = null, lineDrone = null, lineLmbDown = false;
  let tramWhip = null, tramEffect = null;
  const tramReleasePoint = new THREE.Vector3(), tramImpactPoint = new THREE.Vector3();

  function clearTramWhip() {
    tramWhip = null;
    tramEffect?.hide();
  }

  function releaseHookedDrone(line, drone) {
    if (!drone?.active || !line) return;
    if (line.phase !== 'tow' && line.phase !== 'reel') return;
    const wD = line.weights?.droneShare ?? 0.333;
    const speedRef = Math.max(18, line.initialSpeed || drone.speed || 24);
    const expectedCruise = tmpM1.copy(line.cruiseDir || zForward).multiplyScalar(speedRef);
    const impulseFrac = THREE.MathUtils.clamp(drone.vel.distanceTo(expectedCruise) / speedRef, 0, 1.5);
    const towTimeGain = Math.min(0.72, Math.max(0, line.time - 0.14) * 0.48);
    const hookGain = towTimeGain * (0.65 + 0.75 * wD)
      + impulseFrac * 0.58
      + (line.spinning ? 0.55 : 0)
      + (line.rockBoost || 0);
    const traction = drone.mega ? Math.min(1, line.weights.ratio) : 1;
    drone.instability = Math.min(1.85, ((drone.instability || 0) * 0.78 + hookGain) * traction);
    const duration = THREE.MathUtils.clamp(1.3 + drone.instability * 1.65 + (line.spinning ? 0.5 : 0), 1.3, 4.4);
    drone.inertiaMax = duration;
    drone.inertiaTimer = duration;
    drone.fishingCreditTimer = Math.max(drone.fishingCreditTimer || 0, duration + (drone.instability > 0.45 ? 1.4 : 0.4));
    if (!drone.wobblePhase) drone.wobblePhase = drone.phase || 0;
  }

  function castDroneObstacleImpact(from, to, queryFlags) {
    if (!world || !RAPIER) return null;
    const delta = tmpImpactDelta.subVectors(to, from);
    const dist = delta.length();
    if (dist <= 1e-4) return null;
    const flags = (queryFlags ?? RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC) | RAPIER.QueryFilterFlags.EXCLUDE_SENSORS;
    if (droneCollisionShape && world.castShape) {
      return world.castShape(
        from,
        IDENTITY_ROT,
        delta,
        droneCollisionShape,
        0,
        1,
        true,
        flags,
        undefined,
        lastPlayerCollider || undefined,
        lastPlayerBody || undefined,
      );
    }
    const dir = delta.multiplyScalar(1 / dist);
    const rayHit = world.castRay(
      new RAPIER.Ray(from, dir),
      dist,
      true,
      flags,
      undefined,
      lastPlayerCollider || undefined,
      lastPlayerBody || undefined,
    );
    return rayHit ? { time_of_impact: rayHit.timeOfImpact / dist } : null;
  }

  function retractDroneLine(applyInertia = true) {
    const line = lineOwner?.droneLine;
    if (applyInertia && lineDrone) releaseHookedDrone(line, lineDrone);
    if (line && line.phase !== 'retract') {
      line.phase = 'retract';
      line.time = 0;
      line.progress = 0;
    }
    lineDrone = null;
  }

  function clearDroneLine(applyInertia = true) {
    if (applyInertia && lineDrone) releaseHookedDrone(lineOwner?.droneLine, lineDrone);
    if (lineOwner) lineOwner.droneLine = null;
    lineOwner = null;
    lineDrone = null;
  }

  function updateTramWhip(dt, state) {
    const tram = state?.tram;
    if (!tram || state.knockbackImpulse) {
      if (tramWhip) clearTramWhip();
      return;
    }
    if (tramWhip && tramWhip.tram !== tram) clearTramWhip();
    if (tramWhip?.released) {
      tramWhip.age += dt;
      if (tramWhip.age < TRAM_WHIP_RETRACT) return;
      clearTramWhip();
    }

    const origin = tram.pantograph;
    const inReach = drone => drone.active && !drone.falling
      && drone.pos.distanceToSquared(origin) <= TRAM_WHIP_REACH ** 2
      && !castDroneObstacleImpact(origin, drone.pos, RAPIER?.QueryFilterFlags.ONLY_FIXED);
    if (tramWhip && !inReach(tramWhip.target)) clearTramWhip();
    if (!tramWhip) {
      let nearest = Infinity;
      let target = null;
      for (const drone of drones) {
        if (!drone.active || drone.falling) continue;
        const dist = drone.pos.distanceToSquared(origin);
        if (dist >= nearest || !inReach(drone)) continue;
        nearest = dist;
        target = drone;
      }
      if (!target) return;
      tramWhip = { tram, target, age: 0, pulse: 0, released: false };
      tramEffect ??= createTramWhipEffect(group);
      onEvent('tramWhip', { phase: 'hook' });
    }

    const { target } = tramWhip;
    tramWhip.pulse -= dt;
    if (tramWhip.pulse <= 0) {
      tramWhip.pulse = .24;
      spawnSparks(target.pos, null, '#9beaff');
      onEvent('tramWhip', { phase: 'pulse' });
    }
    damageDrone(target, state, TRAM_WHIP_DAMAGE_PER_SECOND * dt, 'tram-whip');
    if (!target.falling) return;

    tramWhip.released = true;
    tramReleasePoint.copy(target.pos);
    const yaw = Math.random() * Math.PI * 2;
    const dive = .42 + Math.random() * .36;
    target.vel.set(Math.sin(yaw) * Math.cos(dive), -Math.sin(dive), Math.cos(yaw) * Math.cos(dive))
      .multiplyScalar(102 + Math.random() * 26);
    target.tramThrown = true;
    spawnSparks(target.pos, null, '#a5eeff');
    onEvent('tramWhip', { phase: 'throw' });
  }

  function resolveTramImpact(drone, from, impact, state) {
    let fraction = impact?.time_of_impact ?? 1;
    const groundHit = drone.pos.y <= 1.2;
    if (groundHit && from.y > 1.2) fraction = Math.min(fraction, (from.y - 1.2) / (from.y - drone.pos.y));
    tramImpactPoint.copy(from).lerp(drone.pos, fraction);
    let chained = null, nearest = Infinity;
    for (const other of drones) {
      if (other === drone || !other.active || other.falling) continue;
      const dist = from.distanceToSquared(other.pos);
      if (dist >= nearest || !segmentSphereHit(from, tramImpactPoint, other.pos, other.hitRadius)) continue;
      chained = other;
      nearest = dist;
    }
    if (!chained && !impact && !groundHit) return;
    if (chained) {
      const segment = tmpM1.subVectors(tramImpactPoint, from);
      const t = tmpM2.subVectors(chained.pos, from).dot(segment) / Math.max(segment.lengthSq(), 1e-6);
      tramImpactPoint.copy(from).addScaledVector(segment, THREE.MathUtils.clamp(t, 0, 1));
    }
    drone.pos.copy(tramImpactPoint);
    killDrone(drone, state, 'tram-whip');
    if (chained) damageDrone(chained, state, DRONE_HP, 'tram-chain');
  }

  function beforeStep(dt, player, camera) {
    lastPlayerCollider = player?.collider || null;
    lastPlayerBody = player?.body || null;
    const state = player.state;
    const held = input.buttons.has(0);
    const pressed = held && !lineLmbDown;
    lineLmbDown = held;
    if (lineOwner && (lineOwner !== state || !state.droneLine)) clearDroneLine();
    state.droneAim = null;
    state.droneAimNear = false;
    if (!held) state.droneCastHeld = false;
    if (state.tram) {
      clearDroneLine();
      return;
    }
    if (state.turret || state.grabbed || state.anchor || state.pneumatic || state.milking || state.ragdoll ||
        state.knockbackImpulse || ['wallclimb', 'wallrun', 'mantle', 'vault', 'knockback', 'fall', 'drive'].includes(state.mode) || state.fishingAnchor) {
      clearDroneLine();
      return;
    }
    const scale = state.scale || 1;
    const reach = DRONE_LINE_REACH * Math.min(3, Math.sqrt(scale));
    const p = state.position;
    const look = new THREE.Vector3(Math.sin(input.yaw) * Math.cos(input.pitch), Math.sin(input.pitch), Math.cos(input.yaw) * Math.cos(input.pitch));
    const origin = camera?.userData?.followActive ? camera.position : p;
    const castRay = (from, dir, distance) => world.castRay(new RAPIER.Ray(from, dir), Math.max(0, distance), true,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, player.collider, player.body);
    const lineClear = (from, to) => {
      const delta = to.clone().sub(from), dist = delta.length();
      return dist < 0.5 || !castRay(from, delta.multiplyScalar(1 / dist), dist - 0.5);
    };
    let line = state.droneLine;
    if (!line) {
      let best = null, bestScore = Infinity, missDepth = reach;
      for (const d of drones) {
        if (!d.active || d.falling) continue;
        const delta = d.pos.clone().sub(origin), depth = delta.dot(look);
        if (depth <= 0) continue;
        const offAxis = Math.sqrt(Math.max(0, delta.lengthSq() - depth * depth));
        if (offAxis > Math.max(7, depth * 0.25) || !lineClear(origin, d.pos)) continue;
        state.droneAimNear = true;
        missDepth = Math.min(missDepth, depth);
        const score = offAxis / depth;
        if (offAxis <= Math.max(DRONE_HIT_RADIUS * 1.4, depth * 0.0524) && p.distanceTo(d.pos) <= reach && score < bestScore && lineClear(p, d.pos)) {
          best = d;
          bestScore = score;
        }
      }
      // Empty sky casts must not snap to a distant roof through the broad parkour fallback.
      if (phase === 'night' && look.y > 0.12 && !castRay(origin, look, reach)) state.droneAimNear = true;
      state.droneAim = best?.pos.clone() || null;
      if (!pressed || state.droneCastHeld || !state.droneAimNear) return;
      const end = origin.clone().addScaledVector(look, missDepth);
      const delta = end.clone().sub(p).clampLength(0, reach);
      const obstruction = castRay(p, delta.clone().normalize(), delta.length());
      if (obstruction) delta.setLength(Math.max(0.5, obstruction.timeOfImpact - 0.8 * scale));
      line = state.droneLine = {
        phase: best ? 'cast' : 'miss', anchor: best ? best.pos.clone() : p.clone().add(delta),
        time: 0, progress: 0, tension: 0, distance: best ? p.distanceTo(best.pos) : delta.length(),
        pullVelocity: new THREE.Vector3(), flightVelocity: new THREE.Vector3(),
        cruiseDir: new THREE.Vector3(0, 0, 1), initialSpeed: 24,
        droneSteer: new THREE.Vector3(), rockBoost: 0, lastSideInput: 0,
        weights: computeDroneLineWeights(scale, best?.mass),
        gravityLift: 0, pullResponse: 0, launched: false, airborneTime: 0, occlusionTime: 0,
        spinning: false, spinTime: 0, spinDir: 1, spinOmega: SPIN_OMEGA_BASE,
        spinRadius: SPIN_RADIUS_BASE * Math.sqrt(scale),
        spinAxis: new THREE.Vector3(0, 1, 0), comVel: new THREE.Vector3(),
      };
      lineOwner = state;
      lineDrone = best;
      state.droneCastHeld = true;
      onEvent('droneCast', { character: state.character });
    }
    line.time += dt;
    if (line.phase === 'miss' || line.phase === 'retract') {
      line.progress = Math.min(1, line.time / (line.phase === 'miss' ? 0.7 : 0.24));
      line.anchor.y -= dt * 9 * line.progress;
      if (line.progress >= 1) clearDroneLine();
      return;
    }
    const dist = p.distanceTo(lineDrone?.pos || p);
    const occluded = !!(lineDrone?.active && !lineClear(p, lineDrone.pos));
    if (occluded && line.spinning && dist < 24) line.occlusionTime += dt;
    else line.occlusionTime = occluded ? 1 : 0;
    if (!held || !lineDrone?.active || lineDrone.falling || dist > reach * 1.3 || line.occlusionTime > 0.25) {
      retractDroneLine();
      return;
    }
    line.anchor.copy(lineDrone.pos);
    const weights = computeDroneLineWeights(scale, lineDrone.mass);
    line.weights = weights;
    const canFly = weights.playerShare >= 0.45;
    if (line.phase === 'cast') {
      if (line.time >= 0.22) {
        line.phase = canFly ? 'tow' : 'reel';
        line.time = 0;
        line.progress = 0;
        line.flightVelocity.copy(lineDrone.vel).multiplyScalar(0.65);
        if (lineDrone.vel.lengthSq() > 1e-4) line.cruiseDir.copy(lineDrone.vel).normalize();
        else line.cruiseDir.set(0, 0, 1);
        line.initialSpeed = Math.max(lineDrone.speed || 24, lineDrone.vel.length());
        line.launched = false;
        line.airborneTime = 0;
        line.spinning = false;
        lineDrone.fishingCreditTimer = Math.max(lineDrone.fishingCreditTimer || 0, 5.0);
        onEvent('droneHook');
      }
      return;
    }

    line.phase = canFly ? 'tow' : 'reel';
    line.progress = 0;
    line.distance = dist;
    lineDrone.fishingCreditTimer = Math.max(lineDrone.fishingCreditTimer || 0, 5.0);
    if (!state.grounded) line.airborneTime += dt;

    const u = tmpA.subVectors(lineDrone.pos, p);
    if (u.lengthSq() > 1e-6) u.multiplyScalar(1 / Math.max(0.001, dist));
    else u.set(0, 1, 0);

    const sqrtScale = Math.sqrt(scale);
    const spinEngageDist = SPIN_ENGAGE_DIST * sqrtScale;
    const spinExitDist = SPIN_EXIT_DIST * sqrtScale;
    const spinRadius = SPIN_RADIUS_BASE * sqrtScale;
    line.spinRadius = spinRadius;

    const sideInput = (input.keys?.has('KeyD') ? 1 : 0) - (input.keys?.has('KeyA') ? 1 : 0);
    const fwdInput = (input.keys?.has('KeyW') ? 1 : 0) - (input.keys?.has('KeyS') ? 1 : 0);

    if (!line.droneSteer) line.droneSteer = new THREE.Vector3();
    line.droneSteer.set(0, 0, 0);
    if (!line.spinning && (fwdInput !== 0 || sideInput !== 0)) {
      const yaw = input.yaw || 0;
      const whip = tmpM1.set(
        Math.sin(yaw) * fwdInput - Math.cos(yaw) * sideInput,
        0,
        Math.cos(yaw) * fwdInput + Math.sin(yaw) * sideInput,
      );
      if (whip.lengthSq() > 1e-4) {
        whip.normalize();
        const instBoost = Math.min(1, lineDrone.instability || 0);
        const whipMag = (26 + 14 * instBoost) * weights.droneShare + (fwdInput < 0 ? 12 * weights.droneShare : 0);
        line.droneSteer.copy(whip).multiplyScalar(whipMag);
        if (fwdInput < 0) line.droneSteer.y -= 12 * weights.droneShare;
      }
      if (sideInput !== 0) {
        if (line.lastSideInput && line.lastSideInput !== sideInput) {
          line.rockBoost = Math.min(0.9, (line.rockBoost || 0) + 0.28);
          lineDrone.instability = Math.min(1.85, (lineDrone.instability || 0) + 0.22);
        }
        line.lastSideInput = sideInput;
      }
      lineDrone.instability = Math.min(1.85, (lineDrone.instability || 0) + dt * 0.35);
    }

    if (!line.spinning) {
      if (canFly && (!lineDrone.mega || weights.ratio >= .5) && dist <= spinEngageDist && (!state.grounded || line.airborneTime > 0.1 || dist <= spinRadius * 1.15)) {
        line.spinning = true;
        line.spinTime = 0;
        const vRel = tmpB.subVectors(state.velocity, lineDrone.vel);
        const vTang = tmpPrev.copy(vRel).addScaledVector(u, -vRel.dot(u));
        const up = tmpM1.set(0, 1, 0);
        const tiltRef = vTang.lengthSq() > 1 ? vTang : lineDrone.vel;
        const tilt = tmpM2.crossVectors(u, tiltRef);
        if (tilt.lengthSq() > 1e-4) tilt.normalize();
        else tilt.set(0, 1, 0);
        line.spinAxis.copy(up).multiplyScalar(0.84).addScaledVector(tilt, 0.28).normalize();
        if (line.spinAxis.y < 0.72) {
          line.spinAxis.y = 0.72;
          line.spinAxis.normalize();
        }
        if (sideInput !== 0) {
          line.spinDir = sideInput;
        } else {
          const spinSeed = tmpM3.crossVectors(u, tiltRef).dot(line.spinAxis);
          line.spinDir = spinSeed >= 0 ? 1 : -1;
        }
        line.spinOmega = THREE.MathUtils.clamp(Math.max(SPIN_OMEGA_BASE, vTang.length() / Math.max(6, dist)), 2.2, 3.6);
        line.comVel.copy(state.velocity).multiplyScalar(weights.droneShare)
          .addScaledVector(lineDrone.vel, weights.playerShare);
        line.comVel.y = Math.min(line.comVel.y, -2.5);
      }
    } else if (!canFly || (lineDrone.mega && weights.ratio < .5) || dist > spinExitDist) {
      line.spinning = false;
    }

    if (line.spinning) {
      line.spinTime += dt;
      lineDrone.instability = Math.min(1.85, (lineDrone.instability || 0) + dt * 0.45);
      const omegaTarget = THREE.MathUtils.clamp(
        SPIN_OMEGA_BASE + 0.45 * Math.min(1, line.spinTime * 0.35) + sideInput * line.spinDir * 0.95,
        1.6,
        4.2,
      );
      line.spinOmega = THREE.MathUtils.lerp(line.spinOmega, omegaTarget, 1 - Math.exp(-dt * 4));
      const hDamp = Math.exp(-dt * 0.85);
      line.comVel.x *= hDamp;
      line.comVel.z *= hDamp;
      if (fwdInput !== 0) {
        const yaw = input.yaw || 0;
        line.comVel.x += Math.sin(yaw) * fwdInput * 9 * weights.playerShare * dt;
        line.comVel.z += Math.cos(yaw) * fwdInput * 9 * weights.playerShare * dt;
      }
      const targetSinkY = -(SPIN_DESCENT_BASE + 6 * weights.droneShare);
      line.comVel.y = THREE.MathUtils.lerp(line.comVel.y, targetSinkY, 1 - Math.exp(-dt * 2.4));

      const rOut = tmpM1.copy(u).negate(); // from CoM toward player
      const tHatP = tmpM2.crossVectors(line.spinAxis, rOut);
      if (tHatP.lengthSq() < 1e-6) tHatP.set(1, 0, 0).cross(rOut);
      tHatP.normalize().multiplyScalar(line.spinDir);
      const vTangP = line.spinOmega * weights.playerShare * spinRadius;
      const radialSpeed = THREE.MathUtils.clamp((dist - spinRadius) * 4.2, -16, 16);
      line.pullVelocity.copy(line.comVel)
        .addScaledVector(tHatP, vTangP)
        .addScaledVector(u, weights.playerShare * radialSpeed);
      if (p.y < (state.halfHeight || 1.05 * scale) + 1.8 * scale && lineDrone.pos.y > p.y + 1.2) {
        line.pullVelocity.y = Math.max(line.pullVelocity.y, 3.2);
      }
      line.gravityLift = 0.96;
      line.pullResponse = 11;
      line.tension = 0.94 + 0.06 * Math.sin(line.time * 28);
    } else if (canFly) {
      const pullSpeed = LINE_PULL_FORCE * weights.playerShare;
      const carry = Math.exp(-line.time * 1.15) * 0.38 * weights.playerShare;
      line.pullVelocity.copy(u).multiplyScalar(pullSpeed).addScaledVector(lineDrone.vel, carry);
      const minLiftY = (state.grounded || line.time < 0.45) ? 14 * weights.playerShare : 6 * (weights.playerShare - 0.35);
      line.pullVelocity.y = Math.max(line.pullVelocity.y, minLiftY);

      if (fwdInput !== 0 || sideInput !== 0) {
        const yaw = input.yaw || 0;
        const steer = tmpM1.set(
          Math.sin(yaw) * fwdInput - Math.cos(yaw) * sideInput,
          0,
          Math.cos(yaw) * fwdInput + Math.sin(yaw) * sideInput,
        );
        if (steer.lengthSq() > 1e-4) {
          steer.normalize();
          steer.addScaledVector(u, -steer.dot(u));
          line.pullVelocity.addScaledVector(steer, 18 * weights.playerShare);
        }
      }
      line.gravityLift = THREE.MathUtils.smoothstep(weights.playerShare, 0.36, 0.60);
      line.pullResponse = 4.2 + 1.8 * weights.playerShare;
      line.tension = THREE.MathUtils.clamp(0.65 + 0.25 * weights.playerShare + 0.08 * Math.sin(line.time * 22), 0.3, 1);
    } else {
      line.pullVelocity.set(u.x, 0, u.z);
      if (line.pullVelocity.lengthSq() > 1e-4) line.pullVelocity.normalize().multiplyScalar(6 * weights.playerShare);
      line.gravityLift = 0;
      line.pullResponse = 0;
      line.tension = THREE.MathUtils.clamp(0.72 + 0.2 * weights.droneShare + 0.08 * Math.sin(line.time * 25), 0.3, 1);
    }
  }

  function disposeVisualSubtree(rootObj) {
    rootObj.removeFromParent();
    rootObj.traverse(obj => {
      if (obj.geometry) obj.geometry.dispose();
    });
  }

  function clearTargetDebris() {
    for (const d of targetDebris) {
      d.mesh.removeFromParent();
      if (d.body && world) {
        try { world.removeRigidBody(d.body); } catch {}
      }
    }
    targetDebris.length = 0;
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
    clearTargetDebris();
    pendingBlasts.length = 0;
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
        wreckFireTimer: 0,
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

  function spawnSmoke(pos, vel, startSize, endSize, life, colorStart = '#3a3430', colorEnd = '#1c1e22', opacity = 0.62, buoyancy = 2.4, drag = 2.4) {
    const p = smokeParticles[smokeCursor];
    smokeCursor = (smokeCursor + 1) % MAX_SMOKE;
    p.active = true;
    p.pos.copy(pos);
    p.vel.copy(vel);
    p.startSize = startSize;
    p.endSize = endSize;
    p.life = life;
    p.maxLife = life;
    p.drag = drag;
    p.buoyancy = buoyancy;
    p.rot = Math.random() * Math.PI * 2;
    p.rotVel = (Math.random() - 0.5) * 1.6;
    p.opacity = opacity;
    p.colorStart.set(colorStart);
    p.colorEnd.set(colorEnd);
  }

  function spawnFire(pos, vel, startSize, endSize, life, peakOpacity = 0.88, drag = 4.6, buoyancy = 2.8, hot = '#fff6d6', mid = '#ff851b', cool = '#a82205') {
    const p = fireParticles[fireCursor];
    fireCursor = (fireCursor + 1) % MAX_FIRE;
    p.active = true;
    p.pos.copy(pos);
    p.vel.copy(vel);
    p.startSize = startSize;
    p.endSize = endSize;
    p.life = life;
    p.maxLife = life;
    p.drag = drag;
    p.buoyancy = buoyancy;
    p.rot = Math.random() * Math.PI * 2;
    p.rotVel = (Math.random() - 0.5) * 2.8;
    p.peakOpacity = peakOpacity;
    p.colorHot.set(hot);
    p.colorMid.set(mid);
    p.colorCool.set(cool);
  }

  function spawnSpark(pos, vel, thickness, life, colorStart = '#fff0a8', colorEnd = '#ff5a14', gravity = 15, drag = 1.3) {
    const s = sparks[sparkCursor];
    sparkCursor = (sparkCursor + 1) % MAX_SPARKS;
    s.active = true;
    s.pos.copy(pos);
    s.vel.copy(vel);
    s.thickness = thickness;
    s.life = life;
    s.maxLife = life;
    s.gravity = gravity;
    s.drag = drag;
    s.colorStart.set(colorStart);
    s.colorEnd.set(colorEnd);
  }

  function spawnShockRing(pos, listenerPos, scale = 1, color = '#ffe3b3', flat = false, opacity = 0.58) {
    const sr = shockRings[shockRingCursor];
    shockRingCursor = (shockRingCursor + 1) % MAX_SHOCK_RINGS;
    sr.active = true;
    sr.life = sr.maxLife;
    sr.maxScale = 16 * scale;
    sr.baseOpacity = opacity;
    sr.mesh.visible = true;
    sr.mesh.position.copy(pos);
    if (flat) {
      sr.mesh.rotation.set(-Math.PI / 2, 0, 0);
    } else {
      sr.mesh.lookAt(listenerPos);
    }
    sr.mesh.scale.setScalar(0.8 * scale);
    sr.mat.color.set(color);
    sr.mat.opacity = opacity;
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
    kr.mat.opacity = 0.85;
  }

  function spawnExplosion(pos, scale = 1, kind = 'impact', targetKind = null, silent = false) {
    const mega = kind === 'mega';
    const isTarget = kind === 'target' || mega;
    const isImpact = kind === 'impact' || isTarget;
    flashLight.position.copy(pos);
    flashLight.color.set(isTarget && targetKind === 'substation' ? '#bce9ff' : (isImpact ? '#ffa046' : '#ffbd66'));
    flashLight.intensity = isTarget ? Math.min(120, 48 * scale) : 34 * scale;
    flashIntensity = Math.min(1, flashIntensity + (isTarget ? 1.0 : 0.95 * scale));

    const listener = mountedTurret ? mountedTurret.pivot : lastPlayerPos;
    if (isTarget) {
      const groundPos = pos.clone();
      groundPos.y = Math.max(0.25, pos.y - 1.4);
      spawnShockRing(groundPos, listener, scale * 1.45, '#ffdca8', true, 0.78);
      spawnShockRing(pos, listener, scale * 1.15, '#ffe8be', false, 0.66);
      if (targetKind === 'substation') {
        spawnShockRing(pos, listener, scale * 1.25, '#8ee4ff', false, 0.72);
      }
    } else {
      spawnShockRing(pos, listener, scale);
    }

    // 1. Instant white-hot core flash
    const flashCount = isTarget ? 5 : 3;
    for (let i = 0; i < flashCount; i++) {
      const jitter = new THREE.Vector3((Math.random() - 0.5) * 1.4, (Math.random() - 0.5) * 1.4, (Math.random() - 0.5) * 1.4).multiplyScalar(scale);
      spawnFire(
        pos.clone().add(jitter),
        jitter.multiplyScalar(3),
        3.2 * scale,
        (isTarget ? 9.4 : 7.8) * scale,
        (isTarget ? 0.18 : 0.13) + Math.random() * 0.06,
        0.95,
        7.0,
        0.6,
        '#ffffff', '#ffd98a', '#ff7b1c',
      );
    }

    // 2. Turbulent fireball clusters
    const fireCount = isTarget ? 28 : isImpact ? 18 : 15;
    for (let i = 0; i < fireCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = isImpact ? (Math.random() * 0.65 - 0.06) * Math.PI : (Math.random() - 0.42) * Math.PI;
      const spd = (5 + Math.random() * (isTarget ? 20 : 16)) * scale;
      tmpDir.set(Math.cos(theta) * Math.cos(phi), Math.sin(phi), Math.sin(theta) * Math.cos(phi));
      const offset = tmpDir.clone().multiplyScalar((0.4 + Math.random() * 1.2) * scale);
      spawnFire(
        pos.clone().add(offset),
        tmpDir.clone().multiplyScalar(spd),
        (2.1 + Math.random() * 1.8) * scale,
        (4.8 + Math.random() * 3.8) * scale,
        (isTarget ? 0.52 : 0.38) + Math.random() * 0.42,
        isTarget ? 0.86 : 0.78,
        4.6 + Math.random() * 1.8,
        isTarget ? 3.8 : 3.2,
      );
    }

    // 3. Billowing dark smoke plume
    const smokeCount = isTarget ? 32 : isImpact ? 20 : 16;
    for (let i = 0; i < smokeCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = isImpact ? (Math.random() * 0.72 - 0.04) * Math.PI : (Math.random() - 0.38) * Math.PI;
      const spd = (3.5 + Math.random() * (isTarget ? 15 : 11)) * scale;
      tmpDir.set(Math.cos(theta) * Math.cos(phi), Math.sin(phi), Math.sin(theta) * Math.cos(phi));
      const offset = tmpDir.clone().multiplyScalar((0.6 + Math.random() * 1.8) * scale);
      spawnSmoke(
        pos.clone().add(offset),
        tmpDir.clone().multiplyScalar(spd),
        (2.2 + Math.random() * 1.8) * scale,
        (6.4 + Math.random() * 4.8) * scale,
        (isTarget ? 2.4 : 1.7) + Math.random() * 1.6,
        isTarget ? '#3b2e28' : '#4b3930',
        '#17191d',
        0.62 + Math.random() * 0.18,
        (isTarget ? 3.2 : 2.6) + Math.random() * 1.5,
        2.6,
      );
    }

    // 4. High-velocity glowing shrapnel & burning debris streaks
    const sparkCount = isTarget ? 38 : isImpact ? 22 : 18;
    for (let i = 0; i < sparkCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = isImpact ? (Math.random() * 0.78 - 0.04) * Math.PI : (Math.random() - 0.45) * Math.PI;
      const spd = (18 + Math.random() * (isTarget ? 42 : 36)) * scale;
      tmpDir.set(Math.cos(theta) * Math.cos(phi), Math.sin(phi), Math.sin(theta) * Math.cos(phi));
      const electric = isTarget && targetKind === 'substation' && i % 3 === 0;
      spawnSpark(
        pos,
        tmpDir.clone().multiplyScalar(spd),
        (0.9 + Math.random() * 0.9) * scale,
        (isTarget ? 0.7 : 0.55) + Math.random() * 0.65,
        electric ? '#e0f7ff' : '#fff3b8',
        electric ? '#2aaeff' : '#ff4d12',
        16,
        1.15,
      );
    }

    if (kind === 'kill') spawnKillRing(pos, listener);
    city?.destructibles?.applyBlast?.(pos, scale * (isTarget ? 16 : 11), (isTarget ? 26 : 18) * scale);
    if (pos.y <= 9 && city?.splashes && city?.waterAreas?.length && !groundClear([pos.x, pos.z], city.waterAreas)) {
      city.splashes.emitBlast({ x: pos.x, z: pos.z, scale: scale * Math.max(0.45, 1 - pos.y / 14) });
    }
    const distance = pos.distanceTo(listener);
    const shake = mega ? THREE.MathUtils.clamp(1.9 * (1 - distance / 410), 0.2, 1.9)
      : isTarget ? THREE.MathUtils.clamp(1.25 * (1 - distance / 240), 0.14, 1.25)
      : (kind === 'impact' ? THREE.MathUtils.clamp(0.45 * (1 - distance / 130), 0, 0.45) : 0);
    onEvent('explosion', { distance, kind, targetKind, shake, silent });
  }

  const DEBRIS_COLLISION_GROUPS = 0x00040001;

  function spawnTargetDebris(target, impactPos) {
    const specs = [];
    const origin = target.position;
    if (target.kind === 'substation') {
      specs.push(
        { sx: 2.6, sy: 0.25, sz: 2.0, ox: -1.3, oy: 3.1, oz: -0.7, mat: mats.steel, shape: 'box', speed: 24, smoking: true },
        { sx: 2.4, sy: 0.25, sz: 1.9, ox: 1.0, oy: 3.0, oz: 0.8, mat: mats.steel, shape: 'box', speed: 22 },
        { sx: 1.8, sy: 1.4, sz: 0.42, ox: -1.2, oy: 1.8, oz: -1.7, mat: mats.substation, shape: 'box', speed: 19, smoking: true },
        { sx: 1.6, sy: 1.2, sz: 0.42, ox: 1.1, oy: 1.9, oz: 1.6, mat: mats.substation, shape: 'box', speed: 20 },
        { sx: 0.45, sy: 1.4, sz: 1.8, ox: -2.4, oy: 1.7, oz: 0.2, mat: mats.substation, shape: 'box', speed: 18 },
        { sx: 0.45, sy: 1.3, sz: 1.5, ox: 2.0, oy: 1.6, oz: -0.3, mat: mats.substation, shape: 'box', speed: 19 },
      );
      for (const z of [-1.0, 0, 1.0]) {
        specs.push({ sx: 0.42, sy: 1.4, sz: 0.42, ox: 2.4, oy: 1.5, oz: z, mat: mats.copper, shape: 'box', speed: 25, smoking: z === 0 });
      }
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        specs.push({
          sx: 0.55 + Math.random() * 0.6,
          sy: 0.35 + Math.random() * 0.4,
          sz: 0.5 + Math.random() * 0.5,
          ox: Math.cos(a) * 1.4,
          oy: 1.2 + Math.random() * 1.4,
          oz: Math.sin(a) * 1.4,
          mat: i % 2 === 0 ? mats.steelDark : mats.concrete,
          shape: i % 3 === 0 ? 'cyl' : 'box',
          speed: 17 + Math.random() * 9,
        });
      }
    } else if (target.kind === 'comms') {
      for (const oy of [3.8, 7.2, 10.6]) {
        specs.push({ sx: 0.78, sy: 3.1, sz: 0.78, ox: (Math.random() - 0.5) * 0.5, oy, oz: (Math.random() - 0.5) * 0.5, mat: mats.steel, shape: 'cyl', speed: 23, smoking: oy > 6 });
      }
      for (const [oy, a] of [[7.5, 0], [9.6, 1.9], [11.0, -1.3]]) {
        specs.push({ sx: 1.24, sy: 0.3, sz: 1.24, ox: Math.sin(a) * 0.8, oy, oz: Math.cos(a) * 0.8, mat: mats.white, shape: 'dish', speed: 25 });
      }
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        specs.push({
          sx: 0.22 + Math.random() * 0.25,
          sy: 0.22 + Math.random() * 0.25,
          sz: 1.1 + Math.random() * 1.2,
          ox: Math.cos(a) * 0.8,
          oy: 2.2 + (i % 4) * 2.1,
          oz: Math.sin(a) * 0.8,
          mat: i % 3 === 0 ? mats.concrete : mats.steelDark,
          shape: 'box',
          speed: 18 + Math.random() * 10,
          smoking: i === 2,
        });
      }
    } else {
      // Boiler house (Котельня)
      specs.push(
        { sx: 3.2, sy: 0.34, sz: 3.6, ox: -1.6, oy: 4.3, oz: -1.6, mat: mats.steel, shape: 'box', speed: 22, smoking: true },
        { sx: 3.2, sy: 0.34, sz: 3.6, ox: 1.6, oy: 4.3, oz: 1.6, mat: mats.steel, shape: 'box', speed: 21 },
      );
      for (const oy of [4.6, 8.2, 11.4]) {
        specs.push({ sx: 1.12, sy: 3.0, sz: 1.12, ox: 2.2, oy, oz: -2.1, mat: mats.steelDark, shape: 'cyl', speed: 24, smoking: oy > 7 });
      }
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + Math.random() * 0.2;
        const r = 1.6 + Math.random() * 1.8;
        specs.push({
          sx: 0.7 + Math.random() * 0.9,
          sy: 0.45 + Math.random() * 0.65,
          sz: 0.6 + Math.random() * 0.8,
          ox: Math.cos(a) * r,
          oy: 1.3 + Math.random() * 2.3,
          oz: Math.sin(a) * r,
          mat: i % 4 === 0 ? mats.ember : (i % 2 === 0 ? mats.brick : mats.brickRuins),
          shape: 'box',
          speed: 16 + Math.random() * 11,
          smoking: i === 0 || i === 5,
        });
      }
    }

    // Add Shahed wreckage shards
    for (let i = 0; i < 4; i++) {
      specs.push({
        sx: i < 2 ? 1.5 : 0.55,
        sy: 0.14,
        sz: i < 2 ? 0.65 : 1.1,
        ox: (Math.random() - 0.5) * 1.4,
        oy: (target.kind === 'comms' ? 4.2 : 2.2) + Math.random() * 1.2,
        oz: (Math.random() - 0.5) * 1.4,
        mat: i % 2 === 0 ? mats.droneBody : mats.droneNose,
        shape: 'box',
        speed: 24 + Math.random() * 10,
        smoking: i === 0,
      });
    }

    const blastCenter = impactPos ? origin.clone().lerp(impactPos, 0.35) : origin.clone().add(new THREE.Vector3(0, 1.5, 0));

    for (const spec of specs) {
      const geo = spec.shape === 'cyl'
        ? sharedGeos.debrisCyl
        : spec.shape === 'dish'
          ? sharedGeos.debrisDish
          : sharedGeos.debrisBox;
      const mesh = new THREE.Mesh(geo, spec.mat);
      mesh.scale.set(spec.sx, spec.sy, spec.sz);
      const px = origin.x + spec.ox;
      const py = origin.y + spec.oy;
      const pz = origin.z + spec.oz;
      mesh.position.set(px, py, pz);
      mesh.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
      mesh.castShadow = true;
      group.add(mesh);

      let dirX = px - blastCenter.x;
      let dirZ = pz - blastCenter.z;
      const hLen = Math.hypot(dirX, dirZ);
      if (hLen < 0.25) {
        const randA = Math.random() * Math.PI * 2;
        dirX = Math.cos(randA);
        dirZ = Math.sin(randA);
      } else {
        dirX /= hLen;
        dirZ /= hLen;
      }
      const speed = spec.speed * (0.75 + Math.random() * 0.55);
      const vx = dirX * speed + (Math.random() - 0.5) * 6;
      const vy = 9.5 + Math.random() * 16.5;
      const vz = dirZ * speed + (Math.random() - 0.5) * 6;

      let body = null;
      let collider = null;
      if (world && RAPIER) {
        try {
          const rbDesc = RAPIER.RigidBodyDesc.dynamic()
            .setTranslation(px, py, pz)
            .setLinvel(vx, vy, vz)
            .setAngvel({
              x: (Math.random() - 0.5) * 14,
              y: (Math.random() - 0.5) * 14,
              z: (Math.random() - 0.5) * 14,
            })
            .setLinearDamping(0.32)
            .setAngularDamping(0.32);
          body = world.createRigidBody(rbDesc);
          const colDesc = spec.shape === 'box'
            ? RAPIER.ColliderDesc.cuboid(Math.max(0.08, spec.sx * 0.5), Math.max(0.08, spec.sy * 0.5), Math.max(0.08, spec.sz * 0.5))
            : RAPIER.ColliderDesc.cylinder(Math.max(0.08, spec.sy * 0.5), Math.max(0.1, Math.max(spec.sx, spec.sz) * 0.5));
          colDesc
            .setCollisionGroups(DEBRIS_COLLISION_GROUPS)
            .setRestitution(0.28)
            .setFriction(0.75)
            .setSensor(true);
          collider = world.createCollider(colDesc, body);
        } catch {
          body = null;
          collider = null;
        }
      }

      targetDebris.push({
        mesh,
        body,
        collider,
        grace: 0.09,
        age: 0,
        maxLife: 11 + Math.random() * 4,
        baseSx: spec.sx,
        baseSy: spec.sy,
        baseSz: spec.sz,
        floorY: origin.y + Math.max(spec.sx, spec.sy, spec.sz) * 0.25,
        vel: new THREE.Vector3(vx, vy, vz),
        angVel: new THREE.Vector3((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9),
        smoking: !!spec.smoking,
        smokeTimer: Math.random() * 0.06,
      });
    }
  }

  function destroyTarget(target, impactPos, droneVel, mega) {
    target.hp = 0;
    target.destroyed = true;
    target.alarmTimer = 9.0;
    target.wreckFireTimer = 14.0;

    target.visual.intactGroup.visible = false;
    target.visual.ruinGroup.visible = true;
    target.visual.beacon.position.y = 1.15;

    const blastOrigin = target.position.clone().add(
      new THREE.Vector3(0, target.kind === 'comms' ? 3.2 : 2.1, 0),
    );
    if (impactPos) blastOrigin.lerp(impactPos, 0.3);

    spawnExplosion(blastOrigin, mega ? MEGA_BLAST_SCALE : 2.15, mega ? 'mega' : 'target', target.kind);
    city?.destructibles?.applyBlast?.(target.position, 28, 30);
    spawnTargetDebris(target, impactPos || blastOrigin);

    pendingBlasts.push(
      {
        delay: 0.14,
        pos: target.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2.6, target.kind === 'comms' ? 4.2 : 2.8, (Math.random() - 0.5) * 2.6)),
        scale: 1.65,
        kind: 'target',
        targetKind: target.kind,
      },
      {
        delay: 0.34,
        pos: target.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3.0, target.kind === 'boiler' ? 5.2 : 3.8, (Math.random() - 0.5) * 3.0)),
        scale: 1.35,
        kind: 'target',
        targetKind: target.kind,
      },
    );

    if (target.kind === 'substation') {
      blackoutActive = true;
      onMessage('Влучання в підстанцію — підстанцію рознесено, у дворах блекаут!');
    } else {
      onMessage(`Ворог знищив об’єкт: ${target.label} — рознесено вщент!`);
    }
  }

  function spawnSparks(pos, normal, hex = '#ffe082') {
    for (let i = 0; i < 8; i++) {
      tmpDir.set((Math.random() - 0.5) * 2, Math.random() * 1.4, (Math.random() - 0.5) * 2);
      if (normal) tmpDir.addScaledVector(normal, 1.5);
      tmpDir.normalize().multiplyScalar(8 + Math.random() * 14);
      spawnSpark(pos, tmpDir, 0.75, 0.24 + Math.random() * 0.16, hex, '#ff6820', 16, 1.5);
    }
  }

  function pickDroneTarget(index) {
    const aliveTargets = targets.filter(t => !t.destroyed);
    const readyTurrets = turrets.filter(t => t.disabledTimer <= 0);
    const turretEvery = currentWaveCfg.turretEvery || 4;
    const mannedStart = currentWaveCfg.mannedPressureStart ?? 4;
    // Primarily attack nearby dynamic targets, pressuring turrets more aggressively on later nights.
    if ((index % turretEvery === turretEvery - 2 || !aliveTargets.length) && readyTurrets.length) {
      const unoccupied = readyTurrets.filter(t => t !== mountedTurret);
      const pool = (index >= mannedStart || !unoccupied.length) ? readyTurrets : unoccupied;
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

  function spawnRaidDrone() {
    const { megaCount, megaEscorts, regularCount, megaSpeed } = currentWaveCfg;
    if (waveSpawned !== regularCount - megaEscorts) return spawnDrone();
    if (drones.some(d => d.active)) return false;

    const assignments = Array.from({ length: megaCount }, (_, i) => pickDroneTarget(waveSpawned + i));
    if (assignments.some(assignment => !assignment)) return false;
    lastMegaAngle = (waveSpawned * 2.39996 + wave * 0.85 + Math.random() * 0.35) % (Math.PI * 2);
    const formation = megaCount > 1 ? createMegaFormation(lastMegaAngle, megaCount, megaSpeed) : null;
    for (let i = 0; i < megaCount; i++) {
      spawnDrone({ assignment: assignments[i], megaIndex: i, formation });
    }
    spawnTimer = 0.55;
    onEvent('megaShahed', { wave, count: megaCount, hp: currentWaveCfg.megaHp, escorts: megaEscorts, formation: formation?.pattern.name });
    return true;
  }

  function createMegaFormation(angle, count, speed) {
    const forward = new THREE.Vector3(-Math.cos(angle), 0, -Math.sin(angle));
    const right = new THREE.Vector3(forward.z, 0, -forward.x);
    const origin = defenseCenter.clone().addScaledVector(forward, -266);
    const length = 244;
    const pattern = getMegaFormation(count);
    const trails = Array.from({ length: count }, (_, i) => pattern.trail?.(i) ?? i * MEGA_TRAIL_SPACING);
    const rear = origin.clone().addScaledVector(forward, -Math.max(...trails));
    const end = origin.clone().addScaledVector(forward, length);
    const from = [rear.x, rear.z], to = [end.x, end.z];
    let floor = 68;
    for (const { center, height, footprint } of tallObstacles) {
      const extent = Math.max(...footprint.map(([x, z]) => Math.hypot(x - center.x, z - center.z)));
      if (segmentDistance([center.x, center.z], from, to) <= pattern.width + extent + 6) {
        floor = Math.max(floor, height + 12);
      }
    }
    origin.y = floor + pattern.height;
    const angularSpeed = pattern.rate ?? speed * 0.67 / pattern.width;
    const axisSpeed = speed * (count === 2 ? Math.sqrt(1 - 0.67 ** 2) : 0.84);
    return { origin, forward, right, length, pattern, trails, angularSpeed, axisSpeed };
  }

  function sampleMegaFormation({ path, distance, phase, index }, out, ahead = 0) {
    const roll = path.pattern.pose(out, phase + ahead * path.angularSpeed, index);
    const { x, y } = out;
    out.copy(path.origin).addScaledVector(path.forward, distance + ahead * path.axisSpeed)
      .addScaledVector(path.right, x);
    out.y += y;
    return Math.atan2(Math.sin(roll), Math.cos(roll));
  }

  function spawnDrone({ angleOffset = 0, megaIndex = null, formation = null, assignment = pickDroneTarget(waveSpawned) } = {}) {
    if (waveSpawned >= waveTotal) return false;
    const mega = megaIndex !== null;
    const escortStart = waveTotal - currentWaveCfg.megaEscorts;
    const isEscort = waveSpawned >= escortStart;
    const drone = drones.find(d => d.mega === mega && !d.active);
    if (!drone || !assignment) return false;
    const goal = assignment.kind === 'turret' ? assignment.ref.pivot : assignment.ref.position;

    const clearBuildingAlt = (x, z, alt) => {
      let y = alt;
      for (const b of tallObstacles) {
        if (Math.abs(b.center.x - x) > 95 || Math.abs(b.center.z - z) > 95) continue;
        if (inRing([x, z], b.footprint)) y = Math.max(y, b.height + 16);
      }
      return y;
    };

    // Approach from varied 360-degree directions (or flank the MegaShahed when escorting), then sweep close around perimeter
    let angle;
    if (mega) {
      angle = lastMegaAngle;
    } else if (isEscort) {
      const escortIdx = waveSpawned - escortStart;
      const flankSide = escortIdx % 2 === 0 ? 1 : -1;
      const flankRing = Math.floor(escortIdx / 2) + 1;
      angle = (lastMegaAngle + flankSide * (0.36 * flankRing) + (Math.random() - 0.5) * 0.14 + Math.PI * 2) % (Math.PI * 2);
    } else {
      angle = (waveSpawned * 2.39996 + wave * 0.85 + angleOffset + Math.random() * 0.35 + Math.PI * 2) % (Math.PI * 2);
    }
    const spawnDist = (isEscort ? 195 : 210) + Math.random() * 65;
    const spawnX = defenseCenter.x + Math.cos(angle) * spawnDist;
    const spawnZ = defenseCenter.z + Math.sin(angle) * spawnDist;
    const startAlt = clearBuildingAlt(spawnX, spawnZ, Math.max(goal.y + 34, 64 + Math.random() * 26));
    drone.pos.set(spawnX, startAlt, spawnZ);

    const side = waveSpawned % 2 === 0 ? 1 : -1;
    const wp1Angle = angle + side * (0.62 + Math.random() * 0.28);
    const wp1Dist = 105 + Math.random() * 32;
    const wp1X = defenseCenter.x + Math.cos(wp1Angle) * wp1Dist;
    const wp1Z = defenseCenter.z + Math.sin(wp1Angle) * wp1Dist;
    drone.waypoint.set(
      wp1X,
      clearBuildingAlt(wp1X, wp1Z, Math.max(goal.y + 24, 52 + Math.random() * 22)),
      wp1Z,
    );

    const wp2Angle = wp1Angle + side * (0.95 + Math.random() * 0.45);
    const wp2Dist = 72 + Math.random() * 38;
    const wp2X = defenseCenter.x + Math.cos(wp2Angle) * wp2Dist;
    const wp2Z = defenseCenter.z + Math.sin(wp2Angle) * wp2Dist;
    drone.waypoint2.set(
      wp2X,
      clearBuildingAlt(wp2X, wp2Z, Math.max(goal.y + 18, 44 + Math.random() * 18)),
      wp2Z,
    );

    const regularNumber = waveSpawned + 1 - (isEscort ? currentWaveCfg.megaCount : 0);
    const armored = !mega && currentWaveCfg.armoredEvery > 0 && regularNumber % currentWaveCfg.armoredEvery === 0;
    drone.armored = armored;
    drone.maxHp = mega ? currentWaveCfg.megaHp : armored ? currentWaveCfg.armoredHp : DRONE_HP;
    drone.hp = drone.maxHp;
    drone.speed = mega
      ? currentWaveCfg.megaSpeed
      : currentWaveCfg.regularSpeedMin + Math.random() * currentWaveCfg.regularSpeedJitter + (isEscort ? 1.5 : 0);
    drone.diveMultiplier = currentWaveCfg.diveMultiplier;
    drone.weaveAmp = mega ? currentWaveCfg.weaveAmp * 0.45 : currentWaveCfg.weaveAmp;
    drone.weaveFreq = currentWaveCfg.weaveFreq;
    drone.formation = formation ? {
      path: formation,
      distance: -formation.trails[megaIndex],
      index: megaIndex,
      phase: 0,
    } : null;
    drone.formationRoll = 0;
    drone.visual.root.scale.setScalar(mega ? currentWaveCfg.megaScale : armored ? 1.14 : 1);
    if (!mega && drone.visual.strobeMat) {
      drone.visual.strobeMat.color.set(armored ? '#ffaa24' : '#ff4234');
    }

    drone.waypointStep = 0;
    drone.targetRef = assignment.ref;
    drone.targetKind = assignment.kind;
    drone.diving = false;
    drone.falling = false;
    drone.tramThrown = false;
    drone.finishSource = null;
    drone.smokeTimer = 0;
    drone.phase = Math.random() * Math.PI * 2;
    drone.inertiaTimer = 0;
    drone.inertiaMax = 0;
    drone.instability = 0;
    drone.wobblePhase = 0;
    drone.fishingCreditTimer = 0;
    drone.active = true;
    drone.visual.root.visible = true;
    if (drone.formation) {
      const flight = drone.formation;
      drone.formationRoll = sampleMegaFormation(flight, drone.pos);
      sampleMegaFormation(flight, tmpA, FIXED_STEP);
      drone.vel.subVectors(tmpA, drone.pos).divideScalar(FIXED_STEP);
    } else {
      drone.vel.subVectors(drone.waypoint, drone.pos).setLength(drone.speed);
    }
    drone.visual.root.position.copy(drone.pos);
    waveSpawned++;
    return true;
  }

  function populateJars(centerPos) {
    const active = jars.filter(j => j.active);
    const needed = MAX_ACTIVE_JARS - active.length;
    if (needed <= 0) return;
    const sites = selectJarSites(city, needed, centerPos || spawn, active);
    let idx = 0;
    for (const j of jars) {
      if (j.active || idx >= sites.length) continue;
      const site = sites[idx++];
      j.active = true;
      j.kind = site.kind;
      j.label = site.label;
      j.position.copy(site.position);
      j.wallPosition = site.wallPosition ? site.wallPosition.clone() : null;
      j.wallYaw = site.wallYaw || 0;
      j.visual.root.visible = true;
      j.visual.root.position.copy(j.position);
      if (j.kind === 'window' && j.wallPosition) {
        j.visual.windowGroup.visible = true;
        j.visual.windowGroup.position.copy(j.wallPosition);
        j.visual.windowGroup.rotation.set(0, j.wallYaw, 0);
      } else {
        j.visual.windowGroup.visible = false;
      }
    }
  }

  function hideJars() {
    for (const j of jars) {
      j.active = false;
      j.visual.root.visible = false;
      j.visual.windowGroup.visible = false;
    }
  }

  function addJars(count = 1) {
    for (let i = 0; i < count; i++) {
      jarsCollected++;
      jarBank++;
      const completed = jarBank >= JARS_PER_MISSILE;
      if (completed) {
        jarBank -= JARS_PER_MISSILE;
        missiles++;
      }
      onEvent('jarPickup', { jarsCollected, jarBank, missiles, completed });
    }
  }

  function startNightWave({ silent = false } = {}) {
    phase = 'night';
    phaseTimer = 0;
    wave++;
    currentWaveCfg = getNightWaveConfig(wave);
    waveTotal = currentWaveCfg.waveTotal;
    totalWaveDrones += waveTotal;
    waveSpawned = 0;
    waveShotDown = 0;
    spawnTimer = currentWaveCfg.firstSpawnDelay;
    hideJars();
    onEvent('siren', {
      wave,
      waveTotal,
      title: currentWaveCfg.title,
      summary: currentWaveCfg.summary,
    });
    if (!silent) {
      if (wave === 1) {
        onMessage(`Повітряна тривога! Ніч 1 · ${currentWaveCfg.title} — сідай на турель (E) або пускай «Шершні» з руки (ПКМ)!`);
      } else {
        onMessage(`Повітряна тривога! Ніч ${wave} · ${currentWaveCfg.title} — ${waveTotal} «Шахедів» (${currentWaveCfg.summary})!`, 5.5);
      }
    }
  }

  function finishNightWave() {
    phase = 'clear';
    phaseTimer = 0;
    wavesCleared++;
    const intact = targets.filter(t => !t.destroyed).length;
    const nextCfg = getNightWaveConfig(wave + 1);
    onEvent('allClear', {
      wave,
      shotDown: waveShotDown,
      total: waveTotal,
      intact,
      totalTargets: targets.length,
      nextWaveTotal: nextCfg.waveTotal,
    });
    onMessage(
      `Відбій тривоги! Ніч ${wave} пройдено (${waveShotDown}/${waveTotal} «Шахедів», цілих ${intact}/${targets.length}). Далі: Ніч ${wave + 1} · ${nextCfg.title} (${nextCfg.waveTotal} бортів)!`,
      5.5,
    );
  }

  function damageDrone(drone, playerState, amount, source) {
    if (!drone.active || drone.falling || amount <= 0) return;
    drone.hp = Math.max(0, drone.hp - amount);
    if (drone.hp > 1e-9) {
      // The arc already supplies its own timed sparks and audio.
      if (source !== 'tram-whip') {
        spawnSparks(drone.pos, null, '#ffe082');
        onEvent('droneHit', { hp: drone.hp, maxHp: drone.maxHp });
      }
      return;
    }
    drone.hp = 0;
    if (Math.random() < 0.5) {
      if (drone === lineDrone) retractDroneLine(false);
      drone.falling = true;
      drone.finishSource = source;
      drone.diving = false;
      drone.inertiaTimer = 0;
      drone.smokeTimer = 0;
    } else {
      killDrone(drone, playerState, source);
    }
  }

  function killDrone(hitDrone, playerState, source) {
    if (!hitDrone.active) return;
    if (hitDrone === lineDrone) retractDroneLine(false);
    if (hitDrone === tramWhip?.target && !tramWhip.released) clearTramWhip();
    hitDrone.hp = 0;
    hitDrone.active = false;
    hitDrone.inertiaTimer = 0;
    hitDrone.inertiaMax = 0;
    hitDrone.instability = 0;
    hitDrone.fishingCreditTimer = 0;
    hitDrone.visual.root.visible = false;
    waveShotDown++;
    totalShotDown++;
    const mega = hitDrone.mega;
    if (!mega) killBank = (killBank + 1) % KILLS_PER_MISSILE;
    const missilesEarned = mega ? MEGA_KILL_MISSILES : (killBank === 0 ? 1 : 0);
    const missileEarned = missilesEarned > 0;
    if (missilesEarned) {
      missiles += missilesEarned;
      if (mountedTurret) mountedTurret.missiles = missiles;
    }
    globalKillGlow = 1.0;
    const isMissile = source === 'missile';
    const isGiant = source === 'giant';
    const isFishing = source === 'fishing';
    const isWhip = source === 'tram-whip';
    spawnSparks(hitDrone.pos, null, isWhip ? '#9cefff' : isMissile ? '#5ef2a8' : '#4cf596');
    spawnExplosion(hitDrone.pos, mega ? MEGA_BLAST_SCALE : isWhip ? 1.9 : isMissile ? 1.45 : isFishing ? 1.2 : 1.0,
      mega ? 'mega' : isWhip ? 'impact' : 'kill');
    if (isWhip) spawnShockRing(hitDrone.pos, lastPlayerPos, 1.8, '#73caff');
    if (mega) {
      applyBlastKnockback(playerState, hitDrone.pos, 34, 36, 20, hitDrone.vel, false);
    } else if (!isGiant) {
      const blastRadius = isWhip ? 22 : isFishing ? BLAST_KNOCKBACK_RADIUS : KILL_BLAST_KNOCKBACK_RADIUS;
      const blastHoriz = isWhip ? 28 : isFishing ? 21 : 17;
      const blastUp = isWhip ? 14 : isFishing ? 12 : 10;
      applyBlastKnockback(playerState, hitDrone.pos, blastRadius, blastHoriz, blastUp, hitDrone.vel, false);
    }
    onEvent('droneKill', {
      shotDown: waveShotDown,
      total: waveTotal,
      totalShotDown,
      totalWaveDrones,
      killBank,
      killsPerMissile: KILLS_PER_MISSILE,
      source,
      missileEarned,
      missilesEarned,
      missiles,
      pos: { x: hitDrone.pos.x, y: hitDrone.pos.y, z: hitDrone.pos.z },
    });
    const killMsg = mega ? 'Мегашахед збито!'
      : isMissile ? `«Шершень» перехопив «Шахед»! (${waveShotDown}/${waveTotal})`
      : source === 'tram-chain'
        ? `Подвійне збиття електрохлистом! (${waveShotDown}/${waveTotal})`
      : isWhip
        ? `Електрохлист збив «Шахед»! (${waveShotDown}/${waveTotal})`
      : isFishing
        ? `Виловлено з неба! (${waveShotDown}/${waveTotal})`
      : isGiant
        ? `Збито голіруч у польоті! (${waveShotDown}/${waveTotal})`
        : `Ціль знищено! (${waveShotDown}/${waveTotal})`;
    const earnedLabel = missilesEarned > 1
      ? `+${missilesEarned} дрони «Шершень» (всього: ${missiles})`
      : `+1 дрон «Шершень» (всього: ${missiles})`;
    onMessage(missileEarned ? `${killMsg} ${earnedLabel}` : killMsg);
  }

  function findBestMissileTarget(origin, forwardDir, maxRange = 760, excludeMissile = null) {
    let best = null;
    let bestScore = -Infinity;
    let fallbackClosest = null;
    let fallbackDist = Infinity;

    for (const d of drones) {
      if (!d.active || d.falling) continue;
      tmpM1.subVectors(d.pos, origin);
      const dist = tmpM1.length();
      let targetedCount = 0;
      for (const other of missilesPool) {
        if (other.active && other !== excludeMissile && other.target === d) targetedCount++;
      }
      if (dist < fallbackDist) {
        fallbackDist = dist;
        fallbackClosest = d;
      }
      if (dist > maxRange) continue;
      const dot = tmpM1.multiplyScalar(1 / Math.max(1, dist)).dot(forwardDir);
      const score = dot * 1.35 + (1 - dist / maxRange) * 0.85 + (d.diving ? 0.5 : 0) - targetedCount * 2.5;
      if (score > bestScore) {
        bestScore = score;
        best = d;
      }
    }
    return best || fallbackClosest;
  }

  function fireMissile(turret, playerState = null) {
    const fromHand = !turret;
    if (turret && turret.disabledTimer > 0) return false;
    if (fromHand && (phase !== 'night' || !canHandLaunchState(playerState))) return false;
    if (missiles <= 0) {
      if (emptyClickCooldown <= 0) {
        emptyClickCooldown = 1.1;
        onEvent('missileEmpty');
        onMessage('Немає дронів «Шершень» — наповни банку вдень (3 пачки) або збий 3 «Шахеди»!');
      }
      return false;
    }
    if (!drones.some(d => d.active && !d.falling)) {
      if (emptyClickCooldown <= 0) {
        emptyClickCooldown = 0.9;
        onEvent('missileEmpty');
        onMessage('У небі зараз немає «Шахедів» — «Шершень» чекає на ціль!');
      }
      return false;
    }
    if (missileCooldown > 0) return false;
    const m = missilesPool.find(item => !item.active);
    if (!m) return false;

    const yaw = turret
      ? turret.yaw
      : (Number.isFinite(input.yaw) ? input.yaw : (playerState.heading || 0));
    const pitch = turret
      ? turret.pitch
      : THREE.MathUtils.clamp(Number.isFinite(input.pitch) ? input.pitch : 0.25, -0.8, 1.35);
    const aimDir = tmpDir.set(
      Math.sin(yaw) * Math.cos(pitch),
      Math.sin(pitch),
      Math.cos(yaw) * Math.cos(pitch),
    ).normalize();
    const scale = playerState?.scale || 1;
    const halfH = playerState?.halfHeight || 1.05 * scale;
    const origin = turret
      ? turret.pivot
      : tmpB.copy(playerState.position).setY(playerState.position.y + halfH * 0.95);

    const hadManualLock = !!(lockedDrone?.active && !lockedDrone.falling);
    const target = hadManualLock ? lockedDrone : findBestMissileTarget(origin, aimDir);
    const targetDot = target
      ? tmpM1.subVectors(target.pos, origin).normalize().dot(aimDir)
      : 1;

    m.active = true;
    if (turret) {
      const rightX = Math.cos(yaw), rightZ = -Math.sin(yaw);
      m.pos.copy(turret.pivot)
        .addScaledVector(aimDir, 2.3)
        .add(new THREE.Vector3(rightX * 0.78, 0.45, rightZ * 0.78));
    } else {
      const horizFwdX = Math.sin(yaw), horizFwdZ = Math.cos(yaw);
      const leftX = -Math.cos(yaw), leftZ = Math.sin(yaw);
      m.pos.copy(playerState.position).add(new THREE.Vector3(
        leftX * 0.62 * scale + horizFwdX * 0.78 * scale,
        halfH * 1.12,
        leftZ * 0.62 * scale + horizFwdZ * 0.78 * scale,
      ));
      playerState.mavicLaunch = { timer: 0.52, duration: 0.52, yaw, pitch };
      if (playerState.mode !== 'wallclimb' && playerState.mode !== 'wallrun' && !playerState.grabbed) {
        playerState.heading = yaw;
      }
    }

    // Launch with steep upward climb when hand-launched (or lofted off-axis) so Mavic clears rooftops cleanly
    m.speed = MISSILE_START_SPEED;
    if (fromHand) {
      m.vel.set(
        aimDir.x * MISSILE_START_SPEED * 0.45,
        Math.max(24, aimDir.y * MISSILE_START_SPEED + 18),
        aimDir.z * MISSILE_START_SPEED * 0.45,
      );
    } else if (targetDot < 0.55) {
      m.vel.copy(aimDir).multiplyScalar(MISSILE_START_SPEED * 0.65);
      m.vel.y = Math.max(m.vel.y + 14, 18);
    } else {
      m.vel.copy(aimDir).multiplyScalar(MISSILE_START_SPEED);
      m.vel.y = Math.max(m.vel.y + 6.5, 8);
    }
    m.age = 0;
    m.life = MISSILE_MAX_LIFE;
    m.target = target;
    m.smokeTimer = 0;
    m.visual.root.visible = true;
    m.visual.root.position.copy(m.pos);
    tmpA.copy(m.pos).add(m.vel);
    m.visual.root.lookAt(tmpA);
    m.visual.bodyGroup.rotation.set(0.24, 0, 0);

    missiles--;
    missileCooldown = 0.45;
    if (turret) turret.recoil = Math.max(turret.recoil, 0.85);
    const sparkDir = aimDir.clone();
    spawnSparks(m.pos, sparkDir, '#80ffca');
    spawnSmoke(m.pos, new THREE.Vector3(0, 1.2, 0), 0.35, 1.1, 0.38, '#d4fff0', '#6ea89c', 0.28, 1.8, 1.2);
    onEvent('missileLaunch', { missiles, locked: !!m.target, autoAcquired: !hadManualLock && !!m.target, fromHand });
    return true;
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
    turret.heat = Math.min(1, turret.heat + HEAT_PER_SHOT);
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
    turret.missiles = missiles;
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

  function applyBlastKnockback(playerState, blastPos, radius, maxHorizSpeed, maxUpSpeed, droneVel = null, forceFullHit = false) {
    if (!playerState?.position) return false;
    const playerPos = playerState.position;
    const dx = playerPos.x - blastPos.x;
    const dy = playerPos.y - blastPos.y;
    const dz = playerPos.z - blastPos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (!forceFullHit && dist > radius) return false;

    const strength = forceFullHit
      ? Math.max(0.75, 1 - Math.min(dist, radius) / Math.max(1, radius) * 0.35)
      : Math.max(0.4, 1 - dist / Math.max(1, radius));

    let hx = 0;
    let hz = 0;
    const hDist = Math.hypot(dx, dz);
    if (hDist >= 0.4) {
      hx = dx / hDist;
      hz = dz / hDist;
    }

    const dvLen = droneVel ? Math.hypot(droneVel.x, droneVel.z) : 0;
    if (dvLen > 0.5) {
      const dHx = droneVel.x / dvLen;
      const dHz = droneVel.z / dvLen;
      if (hDist >= 0.4) {
        if (forceFullHit) {
          hx = hx * 0.65 + dHx * 0.35;
          hz = hz * 0.65 + dHz * 0.35;
          const n = Math.hypot(hx, hz) || 1;
          hx /= n;
          hz /= n;
        }
      } else {
        hx = dHx;
        hz = dHz;
      }
    } else if (hDist < 0.4) {
      const yaw = playerState.heading ?? input.yaw ?? 0;
      hx = -Math.sin(yaw);
      hz = -Math.cos(yaw);
    }

    const horizSpeed = maxHorizSpeed * strength;
    const upSpeed = Math.max(5.5, maxUpSpeed * strength);
    const impulse = new THREE.Vector3(hx * horizSpeed, upSpeed, hz * horizSpeed);

    if (mountedTurret) dismountTurret(playerState, impulse);

    if (playerState.knockbackImpulse) {
      playerState.knockbackImpulse.add(impulse);
    } else {
      playerState.knockbackImpulse = impulse.clone();
    }
    playerState.knockbackOrigin = blastPos.clone();
    playerState.knockbackStrength = Math.max(playerState.knockbackStrength || 0, strength);
    playerState.knockbackPhase = 'fly';
    playerState.mode = 'knockback';

    onEvent('playerHit', { distance: dist, direct: forceFullHit, strength, impulse: impulse.toArray() });
    return true;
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
    const pScale = Math.max(1, playerState.scale || 1);
    let best = null, bestDist = 4.2 * Math.max(1, pScale * 0.7);
    for (const t of turrets) {
      const d = Math.hypot(p.x - t.position.x, p.z - t.position.z);
      const dy = Math.abs(p.y - (t.position.y + (playerState.halfHeight || 1.05 * pScale)));
      if (d < bestDist && dy < 3.2 * pScale) {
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
    onEvent('turretEntered', { wave });
    return true;
  }

  function getInteraction(playerState) {
    if (!playerState) return '';
    if (mountedTurret) return 'E — Злізти з турелі';
    const p = playerState.position;
    const pScale = Math.max(1, playerState.scale || 1);
    const maxDist = 4.2 * Math.max(1, pScale * 0.7);
    for (const t of turrets) {
      const d = Math.hypot(p.x - t.position.x, p.z - t.position.z);
      const dy = Math.abs(p.y - (t.position.y + (playerState.halfHeight || 1.05 * pScale)));
      if (d < maxDist && dy < 3.2 * pScale) {
        return t.disabledTimer > 0
          ? `Турель на ремонті (${Math.ceil(t.disabledTimer)} с)`
          : 'E — Сісти за турель';
      }
    }
    return '';
  }

  function triggerNight({ skipToMega = false } = {}) {
    if (phase === 'day') {
      phaseTimer = Math.max(phaseTimer, DAY_DURATION - 3.5);
      onMessage('Сутінки згущуються над Позняками…');
    } else if (phase === 'clear') {
      phaseTimer = CLEAR_DURATION;
    } else if (phase === 'night') {
      if (skipToMega) {
        const megaStart = currentWaveCfg.regularCount - currentWaveCfg.megaEscorts;
        if (waveSpawned > megaStart) return;
        if (lineDrone && !lineDrone.mega) retractDroneLine(false);
        if (tramWhip && !tramWhip.target.mega) clearTramWhip();
        for (const drone of drones) {
          if (!drone.mega) drone.active = drone.visual.root.visible = false;
        }
        waveSpawned = megaStart;
      }
      spawnRaidDrone();
    }
  }

  function update(dt, playerState, elapsed = 0) {
    dt = Math.max(0, Math.min(0.1, Number.isFinite(dt) ? dt : 0));
    phaseTimer += dt;
    missileCooldown = Math.max(0, missileCooldown - dt);
    emptyClickCooldown = Math.max(0, emptyClickCooldown - dt);
    flashIntensity = Math.max(0, flashIntensity - dt * 2.6);
    flashLight.intensity = flashLight.intensity * Math.exp(-dt * 8.5);
    if (flashLight.intensity < 0.05) flashLight.intensity = 0;
    globalKillGlow = Math.max(0, globalKillGlow - dt * 1.4);

    const playerPos = playerState?.position || spawn;
    lastPlayerPos.copy(playerPos);
    updateTramWhip(dt, playerState);
    handLaunchAllowed = canHandLaunchState(playerState);
    if (playerState?.mavicLaunch) {
      playerState.mavicLaunch.timer -= dt;
      if (playerState.mavicLaunch.timer <= 0) playerState.mavicLaunch = null;
    }
    const rmbDown = !!input.buttons?.has(2);
    const rmbJustPressed = rmbDown && !prevRmbDown;
    prevRmbDown = rmbDown;
    const shiftAiming = !!(input.keys?.has('ShiftLeft') || input.keys?.has('ShiftRight'));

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
      const megaStart = currentWaveCfg.regularCount - currentWaveCfg.megaEscorts;
      let activeRegular = 0;
      for (const d of drones) if (d.active && !d.mega) activeRegular++;
      if (waveSpawned === megaStart) {
        spawnRaidDrone();
      } else if (waveSpawned > megaStart) {
        if (spawnTimer <= 0 && spawnDrone()) {
          spawnTimer = 0.55;
        }
      } else if (spawnTimer <= 0 && activeRegular < currentWaveCfg.maxSimultaneous && spawnDrone()) {
        activeRegular++;
        if (
          currentWaveCfg.pairEvery > 0
          && waveSpawned < megaStart
          && waveSpawned % currentWaveCfg.pairEvery === 0
          && activeRegular < currentWaveCfg.maxSimultaneous
        ) {
          spawnDrone({ angleOffset: Math.PI + (Math.random() - 0.5) * 0.55 });
        }
        const inPause = waveSpawned % currentWaveCfg.salvoSize === 0;
        const minWait = inPause ? currentWaveCfg.salvoPauseMin : currentWaveCfg.spawnIntervalMin;
        const maxWait = inPause ? currentWaveCfg.salvoPauseMax : currentWaveCfg.spawnIntervalMax;
        spawnTimer = minWait + Math.random() * Math.max(0, maxWait - minWait);
      }
      if (waveSpawned >= waveTotal && !drones.some(d => d.active)) finishNightWave();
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
        populateJars(playerPos);
        onEvent('dayStarted', { wave });
      }
    }

    // Update daytime donation jars ("Банки")
    if (phase === 'day') {
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 3.1);
      mats.billFace.emissiveIntensity = 0.38 + 0.28 * pulse;
      mats.billEdge.emissiveIntensity = 0.24 + 0.18 * pulse;
      mats.billStrap.emissiveIntensity = 0.28 + 0.2 * pulse;
    }
    if (phase === 'day') {
      let activeJarCount = 0;
      for (const j of jars) {
        if (!j.active) continue;
        activeJarCount++;
        j.visual.spinGroup.rotation.y += dt * 1.85;
        j.visual.root.position.y = j.position.y + Math.sin(elapsed * 2.4 + j.phase) * 0.18;
        if (j.kind === 'window') {
          j.visual.armPivot.rotation.z = Math.sin(elapsed * 4.6 + j.phase) * 0.36;
        }
        const pScale = playerState?.scale || 1;
        let canPickJar = false;
        if (playerState?.mode !== 'dragged' && playerState?.position) {
          if (pScale > 1.05) {
            const halfH = playerState.halfHeight || 1.05 * pScale;
            const dx = playerState.position.x - j.position.x;
            const dz = playerState.position.z - j.position.z;
            const clampedY = THREE.MathUtils.clamp(j.position.y, playerState.position.y - halfH, playerState.position.y + halfH);
            const dy = j.position.y - clampedY;
            canPickJar = Math.hypot(dx, dy, dz) <= JAR_PICKUP_RADIUS * Math.max(1, pScale * 0.75);
          } else {
            canPickJar = playerState.position.distanceTo(j.position) <= JAR_PICKUP_RADIUS;
          }
        }
        if (canPickJar) {
          j.active = false;
          j.visual.root.visible = false;
          j.visual.windowGroup.visible = false;
          activeJarCount--;
          spawnSparks(j.position, null, '#5ef2a8');
          const beforeMissiles = missiles;
          addJars(1);
          if (missiles > beforeMissiles) {
            onMessage(`Банку зібрано! +1 дрон «Шершень» (всього: ${missiles})`);
          } else {
            onMessage(`+1 пачка гривень у банку (${jarBank}/${JARS_PER_MISSILE} до «Шершня»)`);
          }
        }
      }
      if (!deployed && activeJarCount <= 2) {
        populateJars(playerPos);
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
          spawnSmoke(
            t.pivot,
            new THREE.Vector3((Math.random() - 0.5) * 1.5, 2 + Math.random() * 2, (Math.random() - 0.5) * 1.5),
            1.1, 2.8, 1.3, '#3a3d42', '#202327', 0.48, 1.2, 1.2,
          );
        }
      }

      const firing = mountedTurret === t && input.buttons.has(0) && !t.overheated && t.disabledTimer <= 0;
      if (t.overheated) {
        t.overheatTimer -= dt;
        t.heat = Math.max(0, t.overheatTimer / 2.4);
        if (Math.random() < dt * 14) {
          spawnSmoke(t.pivot, new THREE.Vector3((Math.random() - 0.5) * 1.1, 1.8, (Math.random() - 0.5) * 1.1), 0.55, 1.6, 0.55, '#dce5ea', '#a4b1b8', 0.36, 1.4, 1.8);
        }
        if (t.overheatTimer <= 0) { t.overheated = false; t.heat = 0; }
      } else {
        t.heat = Math.max(0, t.heat - dt * (firing ? HEAT_COOLING_FIRING : 0.32));
      }

      if (mountedTurret === t) {
        t.missiles = missiles;
        t.yaw = input.yaw || 0;
        t.pitch = Math.max(-1, Math.min(1.42, input.pitch || 0));
        if (firing && t.fireCooldown <= 0) fireTurret(t);
      }

      t.visual.yawPivot.rotation.y = t.yaw;
      t.visual.pitchPivot.rotation.x = -t.pitch;
      t.visual.pitchPivot.position.z = -t.recoil * 0.08;
      t.visual.barrelMat.emissiveIntensity = t.heat * t.heat * 2.2;

      const aiming = mountedTurret === t && shiftAiming;
      t.visual.spotBeam.visible = mountedTurret === t && (nightFactor > 0.2 || aiming);
      t.visual.spotMat.opacity = aiming ? 0.12 : 0.065;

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
      target.wreckFireTimer = Math.max(0, (target.wreckFireTimer || 0) - dt);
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
        spawnSmoke(
          target.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2, 2.5, (Math.random() - 0.5) * 2)),
          new THREE.Vector3((Math.random() - 0.5) * 2, 3.5 + Math.random() * 2, (Math.random() - 0.5) * 2),
          1.7, 4.2, 1.8, '#44413f', '#222428', 0.5, 1.5, 1.4,
        );
      }
      if (target.destroyed) {
        const heavyFire = target.wreckFireTimer > 0;
        if (Math.random() < dt * (heavyFire ? 18 : 9)) {
          spawnSmoke(
            target.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2.8, 1.2 + Math.random() * 0.8, (Math.random() - 0.5) * 2.8)),
            new THREE.Vector3((Math.random() - 0.5) * 2.4, (heavyFire ? 5.2 : 3.8) + Math.random() * 2.8, (Math.random() - 0.5) * 2.4),
            heavyFire ? 2.5 : 1.9, heavyFire ? 6.8 : 5.2, heavyFire ? 2.5 : 2.0,
            '#2b2624', '#131518', heavyFire ? 0.68 : 0.52, 2.0, 1.15,
          );
        }
        if (heavyFire && Math.random() < dt * 16) {
          spawnFire(
            target.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2.6, 0.7 + Math.random() * 0.9, (Math.random() - 0.5) * 2.6)),
            new THREE.Vector3((Math.random() - 0.5) * 2.5, 4.5 + Math.random() * 4.5, (Math.random() - 0.5) * 2.5),
            1.4 + Math.random() * 1.1, 3.0 + Math.random() * 1.8, 0.45 + Math.random() * 0.35, 0.82, 3.2, 2.2,
          );
        }
        if (heavyFire && Math.random() < dt * (target.kind === 'substation' ? 12 : 6)) {
          const arc = target.kind === 'substation' && Math.random() < 0.7;
          spawnSpark(
            target.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2.2, 0.9 + Math.random() * 0.8, (Math.random() - 0.5) * 2.2)),
            new THREE.Vector3((Math.random() - 0.5) * 9, 4 + Math.random() * 9, (Math.random() - 0.5) * 9),
            arc ? 0.95 : 0.75, 0.32 + Math.random() * 0.3,
            arc ? '#dff7ff' : '#ffe399', arc ? '#28a8ff' : '#ff5a14', 15, 1.4,
          );
        }
      } else if (isAlarm && target.alarmTimer > 0 && Math.random() < dt * 4) {
        spawnFire(
          target.position.clone().add(new THREE.Vector3(0, 3.5, 0)),
          new THREE.Vector3((Math.random() - 0.5) * 3, 4 + Math.random() * 2, (Math.random() - 0.5) * 3),
          0.9, 1.8, 0.45, 0.72, 2.5, 1.0, '#ff8f70', '#ff4538', '#991810',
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
      const line = d === lineDrone ? lineOwner?.droneLine : null;
      const hooked = line?.phase === 'tow' || line?.phase === 'reel';
      const caughtByWhip = d === tramWhip?.target && !tramWhip.released;
      if (d.formation && (hooked || caughtByWhip || d.falling || d.inertiaTimer > 0)) {
        d.formation = null;
        d.waypointStep = 2;
      }
      if (d.targetKind === 'target' && d.targetRef?.destroyed && d.waypointStep < 2) {
        const preGoalDist = d.pos.distanceTo(d.targetRef.position);
        if (preGoalDist > 55) {
          const reassigned = pickDroneTarget(waveSpawned + Math.floor(elapsed));
          if (reassigned) {
            d.targetRef = reassigned.ref;
            d.targetKind = reassigned.kind;
          }
        }
      }
      const goal = d.targetRef
        ? (d.targetKind === 'turret'
          ? d.targetRef.pivot.clone()
          : d.targetRef.position.clone().add(new THREE.Vector3(0, d.targetRef.kind === 'comms' && !d.targetRef.destroyed ? 5 : 2, 0)))
        : playerPos.clone();
      const distToGoal = d.pos.distanceTo(goal);

      if (!d.formation && d.waypointStep === 0 && d.pos.distanceTo(d.waypoint) < 28) {
        d.waypointStep = 1;
      } else if (d.waypointStep === 1 && (d.pos.distanceTo(d.waypoint2) < 28 || distToGoal < 85)) {
        d.waypointStep = 2;
      }

      const steerTarget = d.waypointStep === 0 ? d.waypoint : d.waypointStep === 1 ? d.waypoint2 : goal;
      d.diving = !d.formation && !d.falling && d.waypointStep >= 2 && distToGoal < 115;
      const desiredSpeed = d.diving ? d.speed * (d.diveMultiplier || 1.28) : d.speed;

      tmpDir.subVectors(steerTarget, d.pos);
      const len = tmpDir.length();
      if (len > 0.001) tmpDir.multiplyScalar(1 / len);

      // Subtle lateral evasive weaving on later nights during cruise approach (never during final dive or hooked/whip states)
      if (!d.formation && !caughtByWhip && !hooked && !d.falling && !d.diving && (d.inertiaTimer || 0) <= 0 && d.weaveAmp > 0) {
        const dirX = tmpDir.x, dirZ = tmpDir.z;
        const hLen = Math.hypot(dirX, dirZ);
        if (hLen > 0.05) {
          const weave = Math.sin(elapsed * (d.weaveFreq || 1.35) + d.phase) * d.weaveAmp;
          tmpDir.x += (-dirZ / hLen) * weave;
          tmpDir.z += (dirX / hLen) * weave;
          tmpDir.normalize();
        }
      }

      // Keep clear of tall building roofs during normal undisturbed autopilot flight
      if (!d.formation && !caughtByWhip && !hooked && !d.falling && (d.inertiaTimer || 0) <= 0 && (!d.diving || distToGoal > 26)) {
        for (const b of tallObstacles) {
          if (Math.abs(b.center.x - d.pos.x) > 85 || Math.abs(b.center.z - d.pos.z) > 85) continue;
          if (d.pos.y < b.height + 10 && (
            inRing([d.pos.x + tmpDir.x * 16, d.pos.z + tmpDir.z * 16], b.footprint) ||
            inRing([d.pos.x + tmpDir.x * 26, d.pos.z + tmpDir.z * 26], b.footprint)
          )) {
            tmpDir.y = Math.max(tmpDir.y, 0.65);
            tmpDir.normalize();
            break;
          }
        }
      }

      const desiredVel = tmpDir.multiplyScalar(desiredSpeed);
      if (caughtByWhip) {
        d.diving = false;
        d.vel.multiplyScalar(Math.exp(-dt * 16));
      } else if (d.falling) {
        d.vel.y -= 40 * dt;
      } else if (hooked) {
        d.diving = false;
        d.inertiaTimer = 0;
        const weights = line.weights || computeDroneLineWeights(playerState?.scale || 1, d.mass);
        const wD = weights.droneShare;
        const toDrone = tmpM1.subVectors(d.pos, playerPos);
        const dist = toDrone.length();
        const u = dist > 1e-4 ? toDrone.multiplyScalar(1 / dist) : tmpM1.set(0, 1, 0);

        if (line.spinning) {
          const rIn = tmpM2.copy(u); // from CoM toward drone
          const tHatD = tmpM3.crossVectors(line.spinAxis, rIn);
          if (tHatD.lengthSq() < 1e-6) tHatD.set(1, 0, 0).cross(rIn);
          tHatD.normalize().multiplyScalar(line.spinDir);
          const spinRadius = line.spinRadius || SPIN_RADIUS_BASE;
          const vTangD = line.spinOmega * wD * spinRadius;
          const radialSpeed = THREE.MathUtils.clamp((dist - spinRadius) * 4.2, -16, 16);
          desiredVel.copy(line.comVel)
            .addScaledVector(tHatD, vTangD)
            .addScaledVector(u, -wD * radialSpeed);
          if (playerPos.y < (playerState?.halfHeight || 1.05) + 2.2 && d.pos.y > playerPos.y + 1.2) {
            desiredVel.y = Math.min(desiredVel.y, -10);
          }
        } else {
          const t = line.time;
          const traction = d.mega ? Math.min(1, weights.ratio) : 1;
          const thrustFactor = Math.exp(-t * (DRONE_CRUISE_DECAY + 1.35 * wD) * traction);
          const pullMag = DRONE_PULL_SPEED * wD;
          const sinkRate = (DRONE_SINK_BASE + DRONE_SINK_WEIGHTED * wD) * (1 - Math.exp(-t * (0.55 + 0.75 * wD))) * traction;
          const tetherDownY = u.y > 0 ? -u.y * pullMag * 0.75 : -u.y * pullMag * 0.15;
          desiredVel.copy(line.cruiseDir).multiplyScalar(line.initialSpeed * thrustFactor);
          desiredVel.x -= u.x * pullMag;
          desiredVel.z -= u.z * pullMag;
          desiredVel.y += tetherDownY - sinkRate;
          if (line.droneSteer) desiredVel.add(line.droneSteer);
        }
        d.vel.lerp(desiredVel, 1 - Math.exp(-dt * (line.spinning ? 12 : 6.5)));
      } else if (d.inertiaTimer > 0) {
        d.diving = false;
        d.inertiaTimer = Math.max(0, d.inertiaTimer - dt);
        d.fishingCreditTimer = Math.max(0, (d.fishingCreditTimer || 0) - dt);
        const inertiaFrac = d.inertiaMax > 0 ? THREE.MathUtils.clamp(d.inertiaTimer / d.inertiaMax, 0, 1) : 0;
        const recovery = 1 - inertiaFrac;
        const inst = Math.min(1.85, d.instability || 0);
        const severe = THREE.MathUtils.smoothstep(inst, 0.45, 1.15);
        const authority = Math.pow(recovery, 1.6 + 1.4 * severe);

        const stallGravity = (0.8 + 11.5 * severe) * inertiaFrac;
        d.vel.y -= stallGravity * dt;
        d.wobblePhase = (d.wobblePhase || 0) + dt * (6.5 + 4.5 * inst);
        if (inst > 0.3 && inertiaFrac > 0.08) {
          const hLen = Math.hypot(d.vel.x, d.vel.z);
          if (hLen > 0.5) {
            const px = -d.vel.z / hLen;
            const pz = d.vel.x / hLen;
            const wobbleAccel = Math.sin(d.wobblePhase) * (3.5 + 9.5 * inst) * inertiaFrac;
            d.vel.x += px * wobbleAccel * dt;
            d.vel.z += pz * wobbleAccel * dt;
          }
        }
        d.vel.multiplyScalar(Math.exp(-(0.08 + 0.12 * severe) * inertiaFrac * dt));
        const baseRate = d.diving ? 4.2 : 2.8;
        const initialAuthority = THREE.MathUtils.lerp(1.05, 0.14, severe);
        const steerRate = THREE.MathUtils.lerp(initialAuthority, baseRate, authority);
        d.vel.lerp(desiredVel, 1 - Math.exp(-dt * steerRate));
        if (d.inertiaTimer <= 0) {
          d.instability = 0;
          d.inertiaMax = 0;
        }
      } else if (d.formation) {
        const flight = d.formation;
        flight.distance += flight.path.axisSpeed * dt;
        flight.phase += flight.path.angularSpeed * dt;
        d.formationRoll = sampleMegaFormation(flight, tmpA);
        if (dt > 0) d.vel.subVectors(tmpA, d.pos).divideScalar(dt);
        if (flight.distance >= flight.path.length) {
          d.waypointStep = 2;
          d.formation = null;
        }
      } else {
        if (d.fishingCreditTimer > 0) d.fishingCreditTimer = Math.max(0, d.fishingCreditTimer - dt);
        d.vel.lerp(desiredVel, 1 - Math.exp(-dt * (d.diving ? 4.2 : 2.8)));
      }
      tmpPrev.copy(d.pos);
      d.pos.addScaledVector(d.vel, dt);
      if (hooked) line.anchor.copy(d.pos);

      // Visual orientation
      d.visual.root.position.copy(d.pos);
      if (d.vel.lengthSq() > 0.1) {
        tmpA.copy(d.pos).add(d.vel);
        d.visual.root.lookAt(tmpA);
      }
      if (d.falling) d.visual.root.rotateZ(elapsed * 7 + d.phase);
      else if (caughtByWhip) d.visual.root.rotateZ(Math.sin(elapsed * 70) * .3);
      else if (hooked) d.visual.root.rotateZ(Math.sin(line.time * 19) * 0.32);
      else if (d.inertiaTimer > 0 && d.inertiaMax > 0) {
        const inertiaFrac = d.inertiaTimer / d.inertiaMax;
        const rollAmp = Math.min(1.4, (0.45 + 0.65 * (d.instability || 0)) * inertiaFrac);
        d.visual.root.rotateZ(Math.sin(d.wobblePhase || elapsed * 8) * rollAmp);
      }
      if (!d.formation) d.formationRoll *= Math.exp(-dt * 3.5);
      if (d.vel.lengthSq() > 0.1 && Math.abs(d.formationRoll) > 0.001) d.visual.root.rotateZ(d.formationRoll);
      d.visual.prop.rotation.z += dt * (caughtByWhip ? 4 : d.falling ? 9 : d.diving ? 58 : 42) * (d.mega ? .62 : 1);
      const strobeFreq = d.diving ? 14 : 8;
      d.visual.strobe.visible = caughtByWhip || Math.sin(elapsed * strobeFreq + d.phase) > 0.15;
      d.visual.exhaustMat.opacity = caughtByWhip || d.falling ? 0 : 0.55 + 0.3 * Math.sin(elapsed * 24 + d.phase);

      // Damaged or destabilized smoke trail
      if (!d.tramThrown && (d.hp < d.maxHp || d.inertiaTimer > 0.25)) {
        d.smokeTimer -= dt;
        if (d.smokeTimer <= 0) {
          const damaged = d.hp < d.maxHp;
          d.smokeTimer = damaged ? 0.045 : 0.075;
          spawnSmoke(
            d.pos,
            new THREE.Vector3((Math.random() - 0.5) * 3, 1.5, (Math.random() - 0.5) * 3),
            d.hp <= 1 ? 1.5 : damaged ? 0.95 : 0.72,
            d.hp <= 1 ? 4.2 : damaged ? 2.6 : 1.9,
            damaged ? 0.95 : 0.65,
            d.hp <= 1 ? '#362d29' : '#55585c',
            '#1d1f23',
            d.hp <= 1 ? 0.56 : damaged ? 0.4 : 0.26,
            1.4,
            1.8,
          );
          if (d.hp <= 1 && Math.random() < 0.45) {
            spawnFire(d.pos, new THREE.Vector3((Math.random() - 0.5) * 2, 0.8, (Math.random() - 0.5) * 2), 0.7, 1.4, 0.22, 0.7, 3.0, 1.0);
          }
        }
      }

      const distPlayer = d.pos.distanceTo(playerPos);
      if (distPlayer < nearestDroneDist) {
        nearestDroneDist = distPlayer;
        nearestDroneDiving = d.diving;
      }

      if (d.falling || hooked) {
        const impact = castDroneObstacleImpact(tmpPrev, d.pos);
        if (d.tramThrown) {
          d.smokeTimer -= dt;
          if (d.smokeTimer <= 0) {
            d.smokeTimer = .025;
            const drift = tmpA.copy(d.vel).multiplyScalar(.06);
            spawnSmoke(d.pos, drift, 1.3, 5.6, .85, '#83adbf', '#273045', .54, 1.3, 1.7);
            spawnFire(d.pos, drift, .68, 2.8, .29, .95, 6, 0, '#f1fcff', '#45d7ff', '#3656ff');
            spawnSpark(d.pos, tmpB.set((Math.random() - .5) * 9, 2, (Math.random() - .5) * 9),
              .78, .33, '#e3fbff', '#3786ff', 5);
          }
          resolveTramImpact(d, tmpPrev, impact, playerState);
        } else if (impact || d.pos.y <= 1.2) {
          if (impact) d.pos.copy(tmpPrev).lerp(d.pos, impact.time_of_impact);
          killDrone(d, playerState, d.finishSource || 'fishing');
        }
        continue;
      }

      // Impact check against player, goal, buildings/objects, or ground
      const pScale = playerState?.scale || 1;
      const hitPlayer = !!(playerState && segmentSphereHit(tmpPrev, d.pos, playerPos, PLAYER_DRONE_HIT_RADIUS * pScale));
      const hitRadius = d.targetKind === 'target' && d.targetRef ? d.targetRef.hitRadius : 3.6;
      const hitGoal = !!d.targetRef && segmentSphereHit(tmpPrev, d.pos, goal, hitRadius);
      if (hitPlayer && pScale >= 2.25 && (!d.mega || computePlayerMass(pScale) >= d.mass) && !mountedTurret && !hitGoal) {
        killDrone(d, playerState, 'giant');
        continue;
      }
      const worldImpact = (!hitPlayer && !hitGoal) ? castDroneObstacleImpact(tmpPrev, d.pos) : null;
      const hitGround = d.pos.y <= 1.2;
      if (worldImpact) {
        d.pos.copy(tmpPrev).lerp(d.pos, worldImpact.time_of_impact);
      }
      if ((worldImpact || hitGround) && !hitPlayer && !hitGoal && (d.inertiaTimer > 0 || d.fishingCreditTimer > 0)) {
        killDrone(d, playerState, 'fishing');
        continue;
      }
      if (hitPlayer || hitGoal || hitGround || worldImpact) {
        d.active = false;
        const blastScale = d.mega ? 1.8 : 1;
        const impactKind = d.mega ? 'mega' : 'impact';
        d.inertiaTimer = 0;
        d.inertiaMax = 0;
        d.instability = 0;
        d.fishingCreditTimer = 0;
        d.visual.root.visible = false;

        let hitTurret = null;
        let blewTarget = false;
        if (hitGoal && d.targetKind === 'target') {
          d.targetRef.alarmTimer = 5.5;
          if (!d.targetRef.destroyed) {
            d.targetRef.hp = Math.max(0, d.targetRef.hp - (d.mega ? 2 : 1));
            if (d.targetRef.hp <= 0) {
              blewTarget = true;
              destroyTarget(d.targetRef, d.pos, d.vel, d.mega);
            } else {
              spawnExplosion(d.pos, 1.25 * blastScale, impactKind);
              onMessage(`${d.targetRef.label} \u043f\u043e\u0448\u043a\u043e\u0434\u0436\u0435\u043d\u043e! \u041f\u0440\u0438\u043a\u0440\u0438\u0439 \u043e\u0431\u2019\u0454\u043a\u0442!`);
            }
          } else {
            d.targetRef.wreckFireTimer = Math.max(d.targetRef.wreckFireTimer || 0, 5.0);
            spawnExplosion(d.pos, 1.35 * blastScale, impactKind);
          }
          onEvent('targetHit', { kind: 'target', label: d.targetRef.label, destroyed: d.targetRef.destroyed });
        } else {
          spawnExplosion(d.pos, (hitPlayer ? 1.35 : 1.25) * blastScale, impactKind);
          if (hitGoal && d.targetKind === 'turret') {
            hitTurret = d.targetRef;
          }
        }
        if (hitPlayer && mountedTurret) {
          hitTurret = mountedTurret;
        }

        const wasMountedHit = !!(hitTurret && mountedTurret === hitTurret);
        if (hitTurret) {
          hitTurret.disabledTimer = 14;
          hitTurret.alarmTimer = 5.5;
          onEvent('targetHit', { kind: 'turret', label: hitTurret.label, destroyed: false });
        }

        const knocked = applyBlastKnockback(
          playerState,
          blewTarget ? d.targetRef.position : d.pos,
          BLAST_KNOCKBACK_RADIUS * (blewTarget ? 1.45 : 1) * blastScale,
          (blewTarget ? 32 : hitPlayer ? 26 : 24) * blastScale,
          (blewTarget ? 16 : hitPlayer ? 14.5 : 13.5) * blastScale,
          d.vel,
          hitPlayer || wasMountedHit,
        );

        if (hitTurret) {
          if (wasMountedHit || knocked) {
            onMessage('\u0412\u043b\u0443\u0447\u0430\u043d\u043d\u044f \u043f\u043e\u0440\u0443\u0447 \u0456\u0437 \u0442\u0443\u0440\u0435\u043b\u043b\u044e! \u0422\u0435\u0431\u0435 \u0432\u0456\u0434\u043a\u0438\u043d\u0443\u043b\u043e!');
          } else {
            onMessage(`\u0422\u0443\u0440\u0435\u043b\u044c \u00ab${hitTurret.label}\u00bb \u043f\u043e\u0448\u043a\u043e\u0434\u0436\u0435\u043d\u043e \u043d\u0430 14 \u0441!`);
          }
        } else if (knocked) {
          onMessage(hitPlayer
            ? '\u0428\u0430\u0445\u0435\u0434 \u0432\u043b\u0443\u0447\u0438\u0432 \u043f\u043e\u0440\u044f\u0434! \u0412\u0438\u0431\u0443\u0445\u043e\u0432\u0430 \u0445\u0432\u0438\u043b\u044f!'
            : '\u0412\u0438\u0431\u0443\u0445\u043e\u0432\u0430 \u0445\u0432\u0438\u043b\u044f \u0432\u0456\u0434\u043a\u0438\u043d\u0443\u043b\u0430 \u0442\u0435\u0431\u0435!');
        }
      }
    }

    if (tramWhip) {
      const { age, target, tram, released } = tramWhip;
      const reach = released
        ? 1 - smoothstep(0, TRAM_WHIP_RETRACT, age)
        : 1;
      if (released || target.active) {
        tramEffect.draw(tram.pantograph, released ? tramReleasePoint : target.pos, reach, elapsed,
          1 - target.hp / target.maxHp);
      } else {
        clearTramWhip();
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
        if (!d.active || d.falling) continue;
        if (segmentSphereHit(tmpA, tmpB, d.pos, d.hitRadius)) {
          hitDrone = d;
          break;
        }
      }
      if (hitDrone) {
        b.active = false;
        damageDrone(hitDrone, playerState, 1, 'gun');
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
      if (b.pos.y <= 0.015 && tmpA.y > 0.015 && city?.splashes && city?.waterAreas?.length) {
        const frac = (tmpA.y - 0.015) / Math.max(1e-4, tmpA.y - tmpB.y);
        const hx = THREE.MathUtils.lerp(tmpA.x, tmpB.x, frac);
        const hz = THREE.MathUtils.lerp(tmpA.z, tmpB.z, frac);
        if (!groundClear([hx, hz], city.waterAreas)) {
          city.splashes.emitBullet({ x: hx, z: hz });
          b.active = false;
          continue;
        }
      }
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

    // Evaluate Mavic seeker lock inside spotlight/view cone + Shift optical lead indicator
    const prevLocked = lockedDrone;
    lockedDrone = null;
    leadPoint = null;
    const handReady = !mountedTurret && phase === 'night' && canHandLaunchState(playerState);
    if (mountedTurret || handReady) {
      const aimYaw = mountedTurret
        ? mountedTurret.yaw
        : (Number.isFinite(input.yaw) ? input.yaw : (playerState?.heading || 0));
      const aimPitch = mountedTurret
        ? mountedTurret.pitch
        : THREE.MathUtils.clamp(Number.isFinite(input.pitch) ? input.pitch : 0.25, -0.8, 1.35);
      const scale = playerState?.scale || 1;
      const halfH = playerState?.halfHeight || 1.05 * scale;
      const aimOrigin = mountedTurret
        ? mountedTurret.pivot
        : tmpB.copy(playerPos).setY(playerPos.y + halfH * 0.95);
      const aimDir = tmpDir.set(
        Math.sin(aimYaw) * Math.cos(aimPitch),
        Math.sin(aimPitch),
        Math.cos(aimYaw) * Math.cos(aimPitch),
      ).normalize();

      let bestLock = null, bestLockScore = -Infinity;
      let bestLead = null, bestLeadDot = 0.92;
      for (const d of drones) {
        if (!d.active || d.falling) continue;
        tmpA.subVectors(d.pos, aimOrigin);
        const dist = tmpA.length();
        const dot = tmpA.multiplyScalar(1 / Math.max(1, dist)).dot(aimDir);
        if (dist <= SEEKER_LOCK_RANGE && dot > SEEKER_LOCK_COS) {
          const score = dot + (d.diving ? 0.04 : 0) + Math.max(0, 1 - dist / SEEKER_LOCK_RANGE) * 0.025;
          if (score > bestLockScore) {
            bestLockScore = score;
            bestLock = d;
          }
        }
        if (mountedTurret && shiftAiming && dist <= 360 && dot > bestLeadDot) {
          bestLeadDot = dot;
          bestLead = d;
        }
      }
      lockedDrone = bestLock;
      if (missiles > 0 && lockedDrone && lockedDrone !== prevLocked) {
        onEvent('missileLock');
      }
      if (bestLead && mountedTurret) {
        leadPoint = computeLeadPoint(mountedTurret.pivot, bestLead.pos, bestLead.vel, MUZZLE_SPEED, BULLET_GRAVITY);
      }

      if (rmbJustPressed) {
        if (drones.some(d => d.active && !d.falling)) {
          fireMissile(mountedTurret, playerState);
        } else if (emptyClickCooldown <= 0) {
          emptyClickCooldown = 1.1;
          onEvent('missileEmpty');
          onMessage(missiles > 0
            ? (phase === 'night'
              ? 'У небі зараз немає «Шахедів» — «Шершень» чекає на ціль!'
              : 'Дрон «Шершень» готовий — чекай на «Шахеди»!')
            : 'Немає дронів «Шершень» — наповни банку вдень (3 пачки) або збий 3 «Шахеди»!');
        }
      }
    }

    // Update Mavic homing quadcopters (brisk acceleration + agile autonomous lead pursuit + obstacle lofting)
    for (const m of missilesPool) {
      if (!m.active) continue;
      m.age += dt;
      m.life -= dt;
      if (m.life <= 0 || m.pos.y < 0.5) {
        m.active = false;
        m.visual.root.visible = false;
        continue;
      }

      const accelMul = m.age < 0.14 ? 0.55 : 1.0;
      m.speed = Math.min(MISSILE_MAX_SPEED, m.speed + MISSILE_ACCEL * accelMul * dt);

      const curDir = m.vel.lengthSq() > 1e-4 ? tmpM2.copy(m.vel).normalize() : tmpM2.set(0, 0, 1);

      // Re-acquire any active Shahed autonomously if target is missing or destroyed mid-flight
      if (!m.target?.active || m.target.falling) {
        m.target = findBestMissileTarget(m.pos, curDir, 850, m);
      }

      if (m.target && m.target.active) {
        const dist = m.pos.distanceTo(m.target.pos);
        const leadScale = dist < 24 ? Math.max(0, (dist - 8) / 16) : 1;
        const tLead = Math.min(0.6, dist / Math.max(55, m.speed)) * leadScale;
        const desiredDir = tmpM1.copy(m.target.pos).addScaledVector(m.target.vel, tLead).sub(m.pos).normalize();

        // Loft/steer sharply around buildings if blocking flight path
        let avoidingBuilding = false;
        if (dist > 12) {
          const lookAhead = Math.min(40, Math.max(16, m.speed * 0.48));
          const fwdHit = world.castRayAndGetNormal(new RAPIER.Ray(m.pos, curDir), lookAhead, true);
          if (fwdHit && city.colliderBuildings?.has(fwdHit.collider.handle)) {
            avoidingBuilding = true;
            desiredDir.y = Math.max(desiredDir.y, 0.94);
            desiredDir.addScaledVector(fwdHit.normal, 0.85).normalize();
          } else if (dist > 28) {
            const pathHit = world.castRayAndGetNormal(new RAPIER.Ray(m.pos, desiredDir), Math.min(dist - 8, 72), true);
            if (pathHit && city.colliderBuildings?.has(pathHit.collider.handle)) {
              avoidingBuilding = true;
              desiredDir.y = Math.max(desiredDir.y, 0.88);
              desiredDir.addScaledVector(pathHit.normal, 0.45).normalize();
            }
          }
        }

        const dot = Math.max(-1, Math.min(1, curDir.dot(desiredDir)));
        const angle = Math.acos(dot);
        const closeBoost = dist < 55 ? (1 - dist / 55) * 6.5 : 0;
        const offAxisBoost = angle > 0.7 ? 3.5 : 0;
        const baseTurn = m.age < 0.12 ? 5.2 : m.age < 0.28 ? 7.8 : 9.5;
        const turnRate = avoidingBuilding ? Math.max(20, baseTurn + closeBoost + offAxisBoost) : (baseTurn + closeBoost + offAxisBoost);
        const maxAngle = turnRate * dt;
        if (angle > 1e-4) {
          const rotAxis = tmpM3.crossVectors(curDir, desiredDir);
          if (rotAxis.lengthSq() <= 1e-8) {
            rotAxis.set(0, 1, 0).cross(curDir);
            if (rotAxis.lengthSq() <= 1e-8) rotAxis.set(1, 0, 0);
          }
          rotAxis.normalize();
          tmpQuat.setFromAxisAngle(rotAxis, Math.min(angle, maxAngle));
          curDir.applyQuaternion(tmpQuat).normalize();
        }
      }

      m.vel.copy(curDir).multiplyScalar(m.speed);
      tmpA.copy(m.pos);
      tmpB.copy(m.pos).addScaledVector(m.vel, dt);

      // Check proximity detonation against Shaheds
      let hitDrone = null;
      for (const d of drones) {
        if (!d.active || d.falling) continue;
        if (segmentSphereHit(tmpA, tmpB, d.pos, Math.max(MISSILE_HIT_RADIUS, d.hitRadius))) {
          hitDrone = d;
          break;
        }
      }
      if (hitDrone) {
        m.active = false;
        m.visual.root.visible = false;
        const missileDamage = hitDrone.mega ? MAVIC_DAMAGE : Math.max(MAVIC_DAMAGE, hitDrone.maxHp);
        damageDrone(hitDrone, playerState, missileDamage, 'missile');
        if (hitDrone.active) spawnExplosion(m.pos, .85, 'impact');
        continue;
      }

      // Check building collision
      const segDelta = tmpDir.subVectors(tmpB, tmpA);
      const segLen = segDelta.length();
      if (segLen > 0.001) {
        const hit = world.castRayAndGetNormal(new RAPIER.Ray(tmpA, segDelta.multiplyScalar(1 / segLen)), segLen, true);
        if (hit && city.colliderBuildings?.has(hit.collider.handle)) {
          const hitPos = tmpA.clone().addScaledVector(segDelta, hit.timeOfImpact);
          m.active = false;
          m.visual.root.visible = false;
          spawnExplosion(hitPos, 0.85, 'impact');
          continue;
        }
      }

      m.pos.copy(tmpB);
      m.visual.root.position.copy(m.pos);
      tmpA.copy(m.pos).add(m.vel);
      m.visual.root.lookAt(tmpA);
      m.visual.bodyGroup.rotation.x = 0.24;
      m.visual.bodyGroup.rotation.z = Math.sin(m.age * 11) * 0.08;
      for (let r = 0; r < m.visual.rotors.length; r++) {
        m.visual.rotors[r].rotation.y += dt * (r % 2 === 0 ? 48 : -48);
      }
      if (m.visual.led) {
        m.visual.led.scale.setScalar(0.85 + 0.35 * Math.sin(elapsed * 26 + m.age * 18));
      }

      m.smokeTimer -= dt;
      if (m.smokeTimer <= 0) {
        m.smokeTimer = 0.055;
        const tailPos = m.pos.clone().addScaledVector(curDir, -1.08);
        if (Math.random() < 0.75) {
          spawnSpark(
            tailPos,
            curDir.clone().multiplyScalar(-9).add(new THREE.Vector3((Math.random() - 0.5) * 3.5, (Math.random() - 0.5) * 3.5, (Math.random() - 0.5) * 3.5)),
            0.38, 0.16, '#9cffd8', '#24d8ff', 2, 2.2,
          );
        }
      }
    }

    // Step staggered secondary target explosions
    for (let i = pendingBlasts.length - 1; i >= 0; i--) {
      const b = pendingBlasts[i];
      b.delay -= dt;
      if (b.delay <= 0) {
        pendingBlasts.splice(i, 1);
        spawnExplosion(b.pos, b.scale, b.kind, b.targetKind, true);
      }
    }

    // Step flying target wreckage debris
    for (let i = targetDebris.length - 1; i >= 0; i--) {
      const d = targetDebris[i];
      d.age += dt;
      if (d.age >= d.maxLife) {
        d.mesh.removeFromParent();
        if (d.body && world) {
          try { world.removeRigidBody(d.body); } catch {}
        }
        targetDebris.splice(i, 1);
        continue;
      }

      let spdSq = 0;
      if (d.body) {
        if (d.grace > 0) {
          d.grace -= dt;
          if (d.grace <= 0 && d.collider) {
            try { d.collider.setSensor(false); } catch {}
          }
        }
        try {
          const t = d.body.translation();
          const r = d.body.rotation();
          const lv = d.body.linvel();
          d.mesh.position.set(t.x, t.y, t.z);
          d.mesh.quaternion.set(r.x, r.y, r.z, r.w);
          spdSq = lv.x * lv.x + lv.y * lv.y + lv.z * lv.z;
        } catch {
          d.body = null;
        }
      } else {
        d.vel.y -= 24 * dt;
        d.mesh.position.addScaledVector(d.vel, dt);
        d.mesh.rotation.x += d.angVel.x * dt;
        d.mesh.rotation.y += d.angVel.y * dt;
        d.mesh.rotation.z += d.angVel.z * dt;
        if (d.mesh.position.y <= d.floorY) {
          d.mesh.position.y = d.floorY;
          d.vel.y = Math.abs(d.vel.y) * 0.28;
          d.vel.x *= 0.65;
          d.vel.z *= 0.65;
          d.angVel.multiplyScalar(0.6);
        }
        spdSq = d.vel.lengthSq();
      }

      if (d.smoking && d.age < 3.6 && spdSq > 4) {
        d.smokeTimer -= dt;
        if (d.smokeTimer <= 0) {
          d.smokeTimer = 0.055;
          spawnSmoke(
            d.mesh.position,
            new THREE.Vector3((Math.random() - 0.5) * 2, 1.2 + Math.random() * 1.5, (Math.random() - 0.5) * 2),
            0.9, 2.8, 1.15, '#3b302a', '#181a1e', 0.52, 1.4, 1.8,
          );
          if (d.age < 1.6 && Math.random() < 0.45) {
            spawnFire(
              d.mesh.position,
              new THREE.Vector3((Math.random() - 0.5) * 2, 0.8, (Math.random() - 0.5) * 2),
              0.7, 1.4, 0.22, 0.72, 3.2, 1.2,
            );
          }
        }
      }

      const remain = d.maxLife - d.age;
      if (remain < 1.8) {
        const sFrac = Math.max(0.01, remain / 1.8);
        d.mesh.scale.set(d.baseSx * sFrac, d.baseSy * sFrac, d.baseSz * sFrac);
      }
    }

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

    // Update blast shockwave rings
    for (const sr of shockRings) {
      if (!sr.active) continue;
      sr.life -= dt;
      if (sr.life <= 0) {
        sr.active = false;
        sr.mesh.visible = false;
        continue;
      }
      const p = 1 - sr.life / sr.maxLife;
      const easeOut = 1 - (1 - p) * (1 - p);
      sr.mesh.scale.setScalar(1 + easeOut * sr.maxScale);
      sr.mat.opacity = (sr.baseOpacity ?? 0.58) * (1 - p) * (1 - p);
    }

    // Update billowing smoke puffs
    let activeSmoke = 0;
    for (const p of smokeParticles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) { p.active = false; continue; }
      const dragFactor = Math.exp(-p.drag * dt);
      p.vel.multiplyScalar(dragFactor);
      p.vel.y += p.buoyancy * dt;
      p.pos.addScaledVector(p.vel, dt);
      p.rot += p.rotVel * dt;
      const t = 1 - p.life / p.maxLife;
      const easeOut = 1 - (1 - t) * (1 - t);
      const s = p.startSize + (p.endSize - p.startSize) * easeOut;
      const fadeIn = Math.min(1, t / 0.12);
      const fadeOut = (1 - t) * (1 - t * 0.35);
      const alpha = p.opacity * fadeIn * fadeOut;
      tmpCol.copy(p.colorStart).lerp(p.colorEnd, Math.min(1, t * 1.4));
      dummy.position.copy(p.pos);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      smokeMesh.setMatrixAt(activeSmoke, dummy.matrix);
      smokeColorBuf[activeSmoke * 3] = tmpCol.r;
      smokeColorBuf[activeSmoke * 3 + 1] = tmpCol.g;
      smokeColorBuf[activeSmoke * 3 + 2] = tmpCol.b;
      smokeMetaBuf[activeSmoke * 2] = alpha;
      smokeMetaBuf[activeSmoke * 2 + 1] = p.rot;
      activeSmoke++;
    }
    smokeMesh.count = activeSmoke;
    smokeMesh.instanceMatrix.needsUpdate = true;
    smokeColorAttr.needsUpdate = true;
    smokeMetaAttr.needsUpdate = true;

    // Update incandescent fireball & flash puffs
    let activeFire = 0;
    for (const p of fireParticles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) { p.active = false; continue; }
      const dragFactor = Math.exp(-p.drag * dt);
      p.vel.multiplyScalar(dragFactor);
      p.vel.y += p.buoyancy * dt;
      p.pos.addScaledVector(p.vel, dt);
      p.rot += p.rotVel * dt;
      const t = 1 - p.life / p.maxLife;
      const easeOut = 1 - Math.pow(1 - t, 3);
      const s = p.startSize + (p.endSize - p.startSize) * easeOut;
      const fadeIn = Math.min(1, t / 0.08);
      const fadeOut = Math.pow(1 - t, 1.65);
      const alpha = p.peakOpacity * fadeIn * fadeOut;
      if (t < 0.35) {
        tmpCol.copy(p.colorHot).lerp(p.colorMid, t / 0.35);
      } else {
        tmpCol.copy(p.colorMid).lerp(p.colorCool, (t - 0.35) / 0.65);
      }
      dummy.position.copy(p.pos);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      fireMesh.setMatrixAt(activeFire, dummy.matrix);
      fireColorBuf[activeFire * 3] = tmpCol.r;
      fireColorBuf[activeFire * 3 + 1] = tmpCol.g;
      fireColorBuf[activeFire * 3 + 2] = tmpCol.b;
      fireMetaBuf[activeFire * 2] = alpha;
      fireMetaBuf[activeFire * 2 + 1] = p.rot;
      activeFire++;
    }
    fireMesh.count = activeFire;
    fireMesh.instanceMatrix.needsUpdate = true;
    fireColorAttr.needsUpdate = true;
    fireMetaAttr.needsUpdate = true;

    // Update glowing shrapnel & spark streaks
    let activeSparks = 0;
    for (const s of sparks) {
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) { s.active = false; continue; }
      const dragFactor = Math.exp(-s.drag * dt);
      s.vel.multiplyScalar(dragFactor);
      s.vel.y -= s.gravity * dt;
      s.pos.addScaledVector(s.vel, dt);
      const remain = s.life / s.maxLife;
      const t = 1 - remain;
      const spd = s.vel.length();
      dummy.position.copy(s.pos);
      if (spd > 0.05) {
        tmpDir.copy(s.vel).multiplyScalar(1 / spd);
        tmpQuat.setFromUnitVectors(zForward, tmpDir);
        dummy.quaternion.copy(tmpQuat);
      } else {
        dummy.quaternion.identity();
      }
      const w = s.thickness * (0.35 + 0.65 * remain);
      const len = Math.max(0.35, Math.min(3.2, spd * 0.055)) * s.thickness * (0.4 + 0.6 * remain);
      dummy.scale.set(w, w, len);
      dummy.updateMatrix();
      tmpCol.copy(s.colorStart).lerp(s.colorEnd, t).multiplyScalar(0.35 + 0.65 * remain);
      sparkMesh.setMatrixAt(activeSparks, dummy.matrix);
      sparkMesh.setColorAt(activeSparks, tmpCol);
      activeSparks++;
    }
    sparkMesh.count = activeSparks;
    sparkMesh.instanceMatrix.needsUpdate = true;
    if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;
  }

  function getState() {
    const remaining = Math.max(0, waveTotal - waveSpawned) + drones.filter(d => d.active).length;
    const listenerPos = mountedTurret ? mountedTurret.pivot : lastPlayerPos;
    let activeMavics = 0;
    let nearestMavicDist = Infinity;
    let nearestMavicSpeed = 0;
    for (const m of missilesPool) {
      if (!m.active) continue;
      activeMavics++;
      const d = m.pos.distanceTo(listenerPos);
      if (d < nearestMavicDist) {
        nearestMavicDist = d;
        nearestMavicSpeed = m.speed;
      }
    }
    const whipTarget = tramWhip && !tramWhip.released && !tramWhip.target.falling ? tramWhip.target : null;
    const nextCfg = getNightWaveConfig(wave + 1);
    return {
      tramWhip: {
        remaining: whipTarget?.active ? whipTarget.hp / TRAM_WHIP_DAMAGE_PER_SECOND : 0,
        target: whipTarget?.active ? {
          id: whipTarget.id,
          x: whipTarget.pos.x, y: whipTarget.pos.y, z: whipTarget.pos.z,
          hp: whipTarget.hp,
          maxHp: whipTarget.maxHp,
        } : null,
      },
      phase,
      phaseTimer,
      dayRemaining: phase === 'day' ? Math.max(0, DAY_DURATION - phaseTimer) : 0,
      deployed,
      dusk: deployed && phase === 'day',
      wave,
      waveTitle: wave > 0 ? currentWaveCfg.title : '',
      waveSummary: wave > 0 ? currentWaveCfg.summary : '',
      nextWave: nextCfg.wave,
      nextWaveTotal: nextCfg.waveTotal,
      nextWaveTitle: nextCfg.title,
      waveConfig: wave > 0 ? { ...currentWaveCfg } : null,
      nightFactor,
      duskFactor,
      blackoutFactor,
      flashIntensity,
      night: nightFactor > 0.3,
      dronesRemaining: remaining,
      waveTotal,
      waveShotDown,
      totalShotDown,
      totalWaveDrones,
      wavesCleared,
      jarsCollected,
      jarBank,
      jarsPerMissile: JARS_PER_MISSILE,
      killBank,
      killsPerMissile: KILLS_PER_MISSILE,
      missiles,
      activeMavics,
      nearestMavicDist,
      nearestMavicSpeed,
      canHandLaunch: phase === 'night' && !mountedTurret && handLaunchAllowed,
      seekerHalfAngleDeg: SEEKER_HALF_ANGLE_DEG,
      lockedDrone: lockedDrone?.active && !lockedDrone.falling ? {
        x: lockedDrone.pos.x,
        y: lockedDrone.pos.y,
        z: lockedDrone.pos.z,
        dist: Math.round(lockedDrone.pos.distanceTo(listenerPos)),
      } : null,
      intactTargets: targets.filter(t => !t.destroyed).length,
      totalTargets: targets.length,
      mounted: mountedTurret ? {
        id: mountedTurret.id,
        label: mountedTurret.label,
        heat: mountedTurret.heat,
        overheated: mountedTurret.overheated,
        aiming: !!(input.keys?.has('ShiftLeft') || input.keys?.has('ShiftRight')),
        missiles,
        canFireMissile: missiles > 0 && missileCooldown <= 0,
      } : null,
      nearestTurret: nearestTurret ? {
        label: nearestTurret.label,
        position: nearestTurret.position,
      } : null,
      leadPoint,
      nearestDroneDist,
      nearestDroneDiving,
      jars: phase === 'day' ? jars.filter(j => j.active).map(j => ({
        x: j.position.x,
        y: j.position.y,
        z: j.position.z,
        kind: j.kind,
        label: j.label,
      })) : [],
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
        id: d.id,
        x: d.pos.x,
        y: d.pos.y,
        z: d.pos.z,
        heading: Math.atan2(d.vel.x, d.vel.z),
        mega: d.mega,
        armored: d.armored,
        diving: d.diving,
        falling: d.falling,
        hp: d.hp,
        maxHp: d.maxHp,
      })),
    };
  }

  function resetPlayer(playerState) {
    clearTramWhip();
    clearDroneLine(false);
    lineLmbDown = false;
    if (playerState) {
      playerState.droneAim = null;
      playerState.droneAimNear = false;
      playerState.droneCastHeld = false;
      playerState.mavicLaunch = null;
    }
    if (playerState && mountedTurret) dismountTurret(playerState);
    if (playerState) {
      playerState.knockbackImpulse = null;
      playerState.knockbackOrigin = null;
      playerState.knockbackStrength = 0;
      playerState.knockbackPhase = null;
      playerState.fallProgress = null;
    }
  }

  function dispose() {
    tramEffect?.dispose();
    clearDroneLine(false);
    lastPlayerCollider = null;
    lastPlayerBody = null;
    clearDeployment();
    group.removeFromParent();
    group.traverse(o => {
      if (o.geometry) o.geometry.dispose();
    });
    Object.values(sharedGeos).forEach(g => g.dispose());
    puffTexture.dispose();
    billTextures?.dispose();
    materials.forEach(m => m.dispose());
  }

  populateJars(spawn);

  return {
    get daytime() { return phase === 'day'; },
    confiscateCash() {
      const lost = jarBank;
      jarBank = 0;
      return lost;
    },
    update,
    beforeStep,
    interact,
    getInteraction,
    triggerNight,
    resetPlayer,
    getState,
    addJars,
    turrets,
    targets,
    targetDebris,
    drones,
    jars,
    missilesPool,
    dispose,
  };
}
