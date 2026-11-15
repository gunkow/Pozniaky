import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { groundClear, inRing, segmentDistance } from '../life/routes.js';
import { groundUV } from './landscape.js';

export const BRIDGE_ENDPOINTS = [[-546.79, -289.59], [-543.76, -238.11]];
export const PLAYGROUND_CENTER = [-74.8, -269.8];
export const FITNESS_CENTER = [-104.5, -217.5];
export const BEACH_POLYGON = [
  [-242.46, -93.52],
  [-245.01, -61.83],
  [-230.88, -47.97],
  [-208.44, -41.61],
  [-209.5, -54.5],
  [-216.8, -75.5],
  [-230.5, -94.2],
];
export const PICNIC_CENTER = [-219.8, -91.5];
export const SCHOOL_CENTER = [-501.4, -345.0];
export const STOREFRONTS_URLIVSKA23_CENTER = [-781.5, -144.0];
export const DNIPROVA_SCRUB_CENTER = [-202.8, -27.1];
export const H16_PARKING_POLYGON = [
  [106.5, -274.5],
  [58.5, -253.5],
  [90.2, -165.5],
  [141.5, -185.5],
  [120.5, -240.0],
];
export const URLIVSKA38_PARKING_POLYGON = [
  [-532.6, -173.8],
  [-536.4, -159.6],
  [-590.8, -174.1],
  [-587.0, -188.3],
];
export const SCHOOL_FENCE_POLYGON = [
  [-604.33, -428.97],
  [-619.47, -389.34],
  [-675.28, -363.08],
  [-653.44, -315.22],
  [-656.90, -313.49],
  [-636.71, -267.88],
  [-614.73, -270.62],
  [-447.57, -349.58],
  [-444.97, -454.25],
  [-523.21, -480.02],
  [-588.36, -448.78],
  [-594.79, -439.55],
];
const SCHOOL_FORECOURT_POLYGON = [
  [-536.0, -356.0],
  [-485.0, -331.0],
  [-496.5, -311.0],
  [-548.0, -335.5],
];
const SCHOOL_SOCCER_PITCH = [
  [-572.95, -354.42],
  [-630.75, -326.30],
  [-612.79, -287.48],
  [-554.87, -315.56],
];
const SCHOOL_BASKETBALL_COURT = [
  [-633.87, -366.44],
  [-668.60, -349.70],
  [-655.46, -321.54],
  [-620.55, -338.38],
];

const SHORELINE_CANDIDATE_TREES = [
  [-215.5, -88.8],
  [-226.2, -100.4],
  [-211.2, -68.4],
  [-215.8, -55.2],
  [-235.4, -106.2],
  [-206.8, -59.6],
];

export function isBridgePath(line) {
  const pts = line?.points;
  if (!pts || pts.length !== 2) return false;
  const [[x1, z1], [x2, z2]] = pts;
  const [[ax, az], [bx, bz]] = BRIDGE_ENDPOINTS;
  return (Math.hypot(x1 - ax, z1 - az) < 0.5 && Math.hypot(x2 - bx, z2 - bz) < 0.5)
    || (Math.hypot(x1 - bx, z1 - bz) < 0.5 && Math.hypot(x2 - ax, z2 - az) < 0.5);
}

export function isBeachSwimShore([x, z]) {
  return x >= -246.5 && x <= -207.5 && z >= -87.5 && z <= -49.5;
}

export function placeClear([x, z]) {
  if (Math.hypot(x - PLAYGROUND_CENTER[0], z - PLAYGROUND_CENTER[1]) < 9.2) return false;
  if (Math.abs(x - FITNESS_CENTER[0]) < 7.2 && Math.abs(z - FITNESS_CENTER[1]) < 5.4) return false;
  if (Math.hypot(x - PICNIC_CENTER[0], z - PICNIC_CENTER[1]) < 4.5) return false;
  if (inRing([x, z], H16_PARKING_POLYGON) || inRing([x, z], URLIVSKA38_PARKING_POLYGON)) return false;
  if (inRing([x, z], SCHOOL_FORECOURT_POLYGON) || inRing([x, z], SCHOOL_SOCCER_PITCH) || inRing([x, z], SCHOOL_BASKETBALL_COURT)) return false;
  return true;
}

export function parkedCarPlacements(data) {
  const boundary = data?.boundary?.length >= 3
    ? data.boundary
    : data?.bounds
      ? [
        [data.bounds.minX, data.bounds.minZ],
        [data.bounds.maxX, data.bounds.minZ],
        [data.bounds.maxX, data.bounds.maxZ],
        [data.bounds.minX, data.bounds.maxZ],
      ]
      : [];
  if (boundary.length < 3) return [];
  const hasDistrict = (data.buildings || []).some(b =>
    b.id === 'way/336648844' || b.id === 'way/51965651' || b.id === 'way/149100370');
  if (!hasDistrict) return [];
  const obstacles = [...(data.buildings || []), ...(data.water || data.waterAreas || [])];
  const roads = data.roads || [];
  const paths = data.paths || [];

  const candidates = [];
  const lotOrigin = [58.5, -253.5];
  const ux = 31.7 / 93.53, uz = 88.04 / 93.53;
  const rx = uz, rz = -ux;
  const lotYaw = Math.atan2(rx, rz);
  for (const [s, row, flip] of [
    [12, 5.2, 0], [16.4, 5.2, 0], [20.8, 5.2, Math.PI], [29.6, 5.2, 0], [34.0, 5.2, 0],
    [42.8, 5.2, Math.PI], [47.2, 5.2, 0], [56.0, 5.2, 0], [60.4, 5.2, 0],
    [18.0, 21.0, Math.PI], [22.4, 21.0, Math.PI], [31.2, 21.0, 0], [35.6, 21.0, Math.PI],
    [44.4, 21.0, 0], [53.2, 21.0, Math.PI], [57.6, 21.0, 0],
    [30.0, 33.5, Math.PI], [38.8, 33.5, Math.PI], [47.6, 33.5, Math.PI], [56.4, 33.5, Math.PI],
  ]) {
    candidates.push([lotOrigin[0] + ux * s + rx * row, lotOrigin[1] + uz * s + rz * row, lotYaw + flip]);
  }

  for (const spot of [
    [-61.0, -257.0, 0.36],
    [-55.2, -251.5, 0.36],
    [-97.0, -329.0, 1.92],
    [-90.8, -327.0, 1.92],
    [83.0, -124.0, 1.92],
    [89.0, -108.0, -1.22],
    [95.0, -92.0, 1.92],
    [101.0, -76.0, 1.92],
    [-545.0, -172.0, 0.26],
    [-553.0, -174.1, 0.26],
    [-561.0, -176.2, Math.PI + 0.26],
    [-569.0, -178.3, 0.26],
    [-577.0, -180.4, Math.PI + 0.26],
    [-794.0, -153.0, 1.24],
    [-777.0, -146.6, 1.24],
    [-703.0, -158.6, 1.35],
    [-695.5, -156.9, 1.35],
    [-688.0, -155.2, -1.79],
    [-436.0, 178.0, -0.82],
    [-428.0, 184.0, -0.82],
    [-420.0, 190.0, -0.82],
  ]) candidates.push(spot);

  const kept = [];
  candidates.forEach(([x, z, yaw], index) => {
    const p = [x, z];
    if (!inRing(p, boundary)) return;
    if (Math.hypot(x - PLAYGROUND_CENTER[0], z - PLAYGROUND_CENTER[1]) < 11) return;
    if (Math.hypot(x - (-77.25), z - (-314.84)) < 11.5) return;
    if (!groundClear(p, obstacles, 2.35)) return;
    const clearRoads = roads.every(r =>
      r.points.slice(1).every((b, i) => segmentDistance(p, r.points[i], b) >= (r.width || 7) / 2 + 1.25));
    const clearPaths = paths.every(r =>
      r.points.slice(1).every((b, i) => segmentDistance(p, r.points[i], b) >= (r.width || 2.1) / 2 + 1.15));
    if (!clearRoads || !clearPaths) return;
    if (kept.some(other => Math.hypot(other.x - x, other.z - z) < 4.1)) return;
    kept.push({ x, z, yaw, color: index % 7 });
  });
  return kept;
}

export function shorelineTrees(data, existing = []) {
  if (!data?.boundary?.length || !(data.water || []).some(w => w.id === 'relation/21084337/0')) return [];
  const obstacles = [...(data.buildings || []), ...(data.water || [])];
  const kept = [];
  for (const p of SHORELINE_CANDIDATE_TREES) {
    if (!inRing(p, data.boundary) || !placeClear(p) || !groundClear(p, obstacles, 3.4)) continue;
    const clearRoads = (data.roads || []).every(r =>
      r.points.slice(1).every((b, i) => segmentDistance(p, r.points[i], b) >= (r.width || 7) / 2 + 1.8));
    const clearPaths = (data.paths || []).every(r =>
      r.points.slice(1).every((b, i) => segmentDistance(p, r.points[i], b) >= (r.width || 2.1) / 2 + 1.2));
    if (!clearRoads || !clearPaths) continue;
    if ([...existing, ...kept].some(q => Math.hypot(p[0] - q[0], p[1] - q[1]) < 7.5)) continue;
    kept.push(p);
  }
  return kept;
}

function makeBuilder() {
  const parts = [];
  const up = new THREE.Vector3(0, 1, 0);
  const push = (source, color, matrix = null) => {
    const g = source.index ? source.toNonIndexed() : source;
    if (g !== source) source.dispose();
    g.deleteAttribute('uv');
    if (matrix) g.applyMatrix4(matrix);
    const c = new THREE.Color(color);
    const colors = new Float32Array(g.getAttribute('position').count * 3);
    for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(g);
  };
  const mat4 = (x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Matrix4();
    m.makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ'));
    m.setPosition(x, y, z);
    return m;
  };
  return {
    parts,
    push,
    box(w, h, d, x, y, z, color, rx = 0, ry = 0, rz = 0) {
      push(new THREE.BoxGeometry(w, h, d), color, mat4(x, y, z, rx, ry, rz));
    },
    cyl(rt, rb, h, segs, x, y, z, color, rx = 0, ry = 0, rz = 0) {
      push(new THREE.CylinderGeometry(rt, rb, h, segs), color, mat4(x, y, z, rx, ry, rz));
    },
    orb(r, sx, sy, sz, x, y, z, color, ry = 0) {
      const g = new THREE.IcosahedronGeometry(r, 1);
      g.scale(sx, sy, sz);
      push(g, color, mat4(x, y, z, 0, ry, 0));
    },
    bar3(a, b, w, d, color) {
      const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
      const delta = vb.clone().sub(va), len = delta.length();
      if (len < 1e-4) return;
      const q = new THREE.Quaternion().setFromUnitVectors(up, delta.divideScalar(len));
      const m = new THREE.Matrix4().makeRotationFromQuaternion(q);
      m.setPosition(va.add(vb).multiplyScalar(0.5));
      push(new THREE.BoxGeometry(w, len, d), color, m);
    },
    strokeXY(x1, y1, x2, y2, z, thickness, depth, color) {
      const len = Math.hypot(x2 - x1, y2 - y1);
      if (len < 1e-4) return;
      const m = new THREE.Matrix4().makeRotationZ(Math.atan2(y2 - y1, x2 - x1));
      m.setPosition((x1 + x2) / 2, (y1 + y2) / 2, z);
      push(new THREE.BoxGeometry(len + thickness * 0.35, thickness, depth), color, m);
    },
    build(transformMatrix = null) {
      if (!parts.length) return null;
      const merged = mergeGeometries(parts);
      parts.forEach(p => p.dispose());
      parts.length = 0;
      if (transformMatrix) merged.applyMatrix4(transformMatrix);
      merged.computeBoundingSphere();
      return merged;
    },
  };
}

const LETTER_STROKES = {
  Ж: [
    [0.50, 0.00, 0.50, 1.00],
    [0.06, 0.98, 0.48, 0.50],
    [0.06, 0.02, 0.48, 0.50],
    [0.94, 0.98, 0.52, 0.50],
    [0.94, 0.02, 0.52, 0.50],
    [0.40, 0.50, 0.60, 0.50],
  ],
  А: [
    [0.07, 0.00, 0.50, 1.00],
    [0.93, 0.00, 0.50, 1.00],
    [0.23, 0.36, 0.77, 0.36],
  ],
  Н: [
    [0.12, 0.00, 0.12, 1.00],
    [0.88, 0.00, 0.88, 1.00],
    [0.12, 0.52, 0.88, 0.52],
  ],
  Д: [
    [0.02, 0.13, 0.98, 0.13],
    [0.06, 0.00, 0.06, 0.15],
    [0.94, 0.00, 0.94, 0.15],
    [0.18, 0.13, 0.36, 0.98],
    [0.82, 0.13, 0.64, 0.98],
    [0.35, 0.98, 0.65, 0.98],
  ],
  Р: [
    [0.14, 0.00, 0.14, 1.00],
    [0.14, 0.97, 0.72, 0.97],
    [0.72, 0.97, 0.89, 0.84],
    [0.89, 0.84, 0.89, 0.64],
    [0.89, 0.64, 0.72, 0.51],
    [0.14, 0.51, 0.72, 0.51],
  ],
  К: [
    [0.14, 0.00, 0.14, 1.00],
    [0.14, 0.50, 0.30, 0.50],
    [0.27, 0.50, 0.92, 0.98],
    [0.27, 0.50, 0.94, 0.02],
  ],
  Ш: [
    [0.08, 0.00, 0.08, 1.00],
    [0.50, 0.00, 0.50, 0.92],
    [0.92, 0.00, 0.92, 1.00],
    [0.08, 0.03, 0.92, 0.03],
  ],
  О: [
    [0.14, 0.12, 0.14, 0.88],
    [0.86, 0.12, 0.86, 0.88],
    [0.14, 0.96, 0.86, 0.96],
    [0.14, 0.04, 0.86, 0.04],
  ],
  Л: [
    [0.08, 0.02, 0.42, 0.98],
    [0.42, 0.98, 0.88, 0.98],
    [0.88, 0.00, 0.88, 0.98],
  ],
  П: [
    [0.12, 0.00, 0.12, 0.98],
    [0.88, 0.00, 0.88, 0.98],
    [0.12, 0.98, 0.88, 0.98],
  ],
  Т: [
    [0.50, 0.00, 0.50, 0.98],
    [0.06, 0.98, 0.94, 0.98],
  ],
  Е: [
    [0.14, 0.00, 0.14, 0.98],
    [0.14, 0.98, 0.88, 0.98],
    [0.14, 0.50, 0.78, 0.50],
    [0.14, 0.02, 0.88, 0.02],
  ],
  В: [
    [0.14, 0.00, 0.14, 0.98],
    [0.14, 0.98, 0.78, 0.98],
    [0.78, 0.98, 0.88, 0.74],
    [0.14, 0.52, 0.82, 0.52],
    [0.82, 0.52, 0.90, 0.24],
    [0.14, 0.02, 0.82, 0.02],
  ],
  У: [
    [0.10, 0.98, 0.50, 0.44],
    [0.90, 0.98, 0.24, 0.02],
  ],
  И: [
    [0.12, 0.00, 0.12, 0.98],
    [0.88, 0.00, 0.88, 0.98],
    [0.12, 0.06, 0.88, 0.94],
  ],
  '1': [
    [0.54, 0.00, 0.54, 0.98],
    [0.24, 0.74, 0.54, 0.98],
    [0.24, 0.02, 0.82, 0.02],
  ],
};

function addWorldLabel(m, text, origin, yaw, centerY, spanW, height, zOffset, thickness, color) {
  const chars = [...text];
  if (!chars.length) return;
  const slot = spanW / chars.length, gw = slot * 0.72;
  const local = makeBuilder();
  chars.forEach((ch, idx) => {
    if (ch === ' ') return;
    const left = -spanW / 2 + idx * slot + (slot - gw) / 2;
    for (const [u1, v1, u2, v2] of LETTER_STROKES[ch] || []) {
      local.strokeXY(
        left + u1 * gw, centerY - height / 2 + v1 * height,
        left + u2 * gw, centerY - height / 2 + v2 * height,
        zOffset, thickness, thickness * 1.2, color,
      );
    }
  });
  const built = local.build(new THREE.Matrix4().makeRotationY(yaw).setPosition(origin));
  if (built) m.parts.push(built);
}

function addWorldFenceSpan(m, RAPIER, addCollider, a, b, height, postColor, wireColor, meshStyle = true) {
  const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
  if (len < 0.8) return;
  const bays = Math.max(1, Math.round(len / 2.6));
  for (let i = 0; i <= bays; i++) {
    const t = i / bays;
    m.box(0.065, height, 0.065, a[0] + dx * t, height / 2, a[1] + dz * t, postColor);
  }
  m.bar3([a[0], height - 0.05, a[1]], [b[0], height - 0.05, b[1]], 0.045, 0.045, postColor);
  m.bar3([a[0], 0.16, a[1]], [b[0], 0.16, b[1]], 0.045, 0.045, postColor);
  if (meshStyle) {
    for (const frac of [0.36, 0.58, 0.80]) {
      m.bar3([a[0], height * frac, a[1]], [b[0], height * frac, b[1]], 0.02, 0.02, wireColor);
    }
    const pickets = Math.min(80, Math.max(2, Math.floor(len / 0.42)));
    for (let k = 1; k < pickets; k++) {
      const t = k / pickets;
      m.box(0.016, height - 0.22, 0.016, a[0] + dx * t, height / 2 + 0.04, a[1] + dz * t, wireColor);
    }
  } else {
    const pickets = Math.min(90, Math.max(2, Math.floor(len / 0.34)));
    for (let k = 1; k < pickets; k++) {
      const t = k / pickets;
      m.box(0.024, height - 0.14, 0.024, a[0] + dx * t, height / 2 + 0.02, a[1] + dz * t, wireColor);
    }
  }
  const mid = new THREE.Vector3((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2);
  const yaw = Math.atan2(dx, dz);
  addCollider(rotatedCollider(RAPIER, 0.08, height / 2, len / 2, [0, height / 2, 0], mid, yaw));
}

function rotatedCollider(RAPIER, hx, hy, hz, localPos, worldOrigin, yaw, pitch = 0) {
  const euler = new THREE.Euler(pitch, 0, 0, 'YXZ');
  const qLocal = new THREE.Quaternion().setFromEuler(euler);
  const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  const q = qYaw.clone().multiply(qLocal);
  const worldPos = new THREE.Vector3(...localPos).applyQuaternion(qYaw).add(worldOrigin);
  return RAPIER.ColliderDesc.cuboid(hx, hy, hz)
    .setTranslation(worldPos.x, worldPos.y, worldPos.z)
    .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
}

function buildBridge({ RAPIER, addCollider }) {
  const [a, b] = BRIDGE_ENDPOINTS;
  const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
  const yaw = Math.atan2(dx, dz);
  const origin = new THREE.Vector3((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2);
  const halfL = L / 2;
  const flatHalf = 17.8;
  const rampLen = halfL - flatHalf;
  const deckTop = 0.86;
  const rampRise = deckTop - 0.03;
  const rampSlope = Math.atan2(rampRise, rampLen);
  const rampHyp = Math.hypot(rampLen, rampRise);
  const deckWidth = 3.0;
  const railX = 1.44;

  const deckY = u => {
    const au = Math.abs(u);
    if (au <= flatHalf) return deckTop;
    const t = Math.min(1, (au - flatHalf) / rampLen);
    return deckTop - t * rampRise;
  };

  const m = makeBuilder();
  const deckColor = '#cdc8bc', curbColor = '#a7a296', steelDark = '#3a464b', pierColor = '#8d8b82';
  const blue = '#3590cc', yellow = '#ecc12c', archColor = '#213339', birdColor = '#1b2428';

  // Level central deck + side fascia I-beams + crossbeams.
  m.box(deckWidth, 0.15, flatHalf * 2, 0, deckTop - 0.075, 0, deckColor);
  for (const side of [-1, 1]) {
    m.box(0.14, 0.10, flatHalf * 2, side * (deckWidth / 2 - 0.07), deckTop + 0.03, 0, curbColor);
    m.box(0.12, 0.20, flatHalf * 2, side * 1.24, deckTop - 0.24, 0, steelDark);
  }
  for (let u = -16.8; u <= 16.9; u += 4.2) {
    m.box(2.68, 0.14, 0.14, 0, deckTop - 0.24, u, steelDark);
  }

  // North (-u) and South (+u) approach ramps and concrete bank abutments.
  for (const sign of [-1, 1]) {
    const midU = sign * (flatHalf + rampLen / 2);
    const midY = (deckTop + 0.03) / 2;
    const rx = sign < 0 ? -rampSlope : rampSlope;
    m.box(deckWidth, 0.15, rampHyp, 0, midY - 0.075, midU, deckColor, rx, 0, 0);
    for (const side of [-1, 1]) {
      m.box(0.16, 0.48, rampLen, side * (deckWidth / 2 - 0.08), 0.18, midU, pierColor);
    }
  }

  // Twin support piers in the water channel.
  for (const u of [-14.4, -7.2, 0, 7.2, 14.4]) {
    for (const side of [-1, 1]) {
      m.cyl(0.17, 0.19, 2.22, 8, side * 1.12, -0.52, u, pierColor);
    }
    m.box(2.68, 0.20, 0.32, 0, deckTop - 0.38, u, pierColor);
  }

  // Alternating sky-blue and sunflower-yellow railings along both sides.
  const railStart = -halfL + 1.2, railEnd = halfL - 1.2;
  const bayCount = 22, bayLen = (railEnd - railStart) / bayCount;
  for (const side of [-1, 1]) {
    const sx = side * railX;
    for (let i = 0; i <= bayCount; i++) {
      const u = railStart + i * bayLen, y = deckY(u);
      const postColor = i % 2 === 0 ? blue : yellow;
      m.box(0.055, 0.98, 0.055, sx, y + 0.49, u, postColor);
    }
    for (let i = 0; i < bayCount; i++) {
      const u0 = railStart + i * bayLen, u1 = u0 + bayLen;
      const y0 = deckY(u0), y1 = deckY(u1);
      const sectionColor = (i + (side > 0 ? 0 : 1)) % 2 === 0 ? blue : yellow;
      m.bar3([sx, y0 + 0.96, u0], [sx, y1 + 0.96, u1], 0.05, 0.05, sectionColor);
      m.bar3([sx, y0 + 0.16, u0], [sx, y1 + 0.16, u1], 0.038, 0.038, sectionColor);
      const pickets = 9;
      for (let p = 1; p < pickets; p++) {
        const t = p / pickets, upos = u0 + (u1 - u0) * t, yp = deckY(upos);
        m.box(0.024, 0.78, 0.024, sx, yp + 0.56, upos, sectionColor);
      }
    }
  }

  // Central overhead steel arch with cutout «ЖАНДАРКА» lettering and perched birds.
  const tieY = deckTop + 2.64;
  const springY = deckTop + 2.84;
  const archRise = 0.54;
  const archY = x => springY + archRise * Math.max(0, 1 - (x / railX) ** 2);
  for (const side of [-1, 1]) {
    m.box(0.08, springY - deckTop, 0.08, side * railX, deckTop + (springY - deckTop) / 2, 0, archColor);
  }
  m.box(railX * 2 + 0.08, 0.065, 0.065, 0, tieY, 0, archColor);
  const archSegs = 20;
  for (let i = 0; i < archSegs; i++) {
    const x0 = -railX + (railX * 2 * i) / archSegs;
    const x1 = -railX + (railX * 2 * (i + 1)) / archSegs;
    m.strokeXY(x0, archY(x0), x1, archY(x1), 0, 0.065, 0.065, archColor);
  }
  // Small decorative center ironwork scroll curls on top of the arch crown.
  for (const side of [-1, 1]) {
    const cx = side * 0.09, cy = archY(cx) + 0.065;
    for (let k = 0; k < 6; k++) {
      const a0 = (k / 6) * Math.PI * 1.65, a1 = ((k + 1) / 6) * Math.PI * 1.65;
      m.strokeXY(
        cx + Math.cos(a0) * 0.055 * side, cy + Math.sin(a0) * 0.055,
        cx + Math.cos(a1) * 0.055 * side, cy + Math.sin(a1) * 0.055,
        0, 0.022, 0.03, archColor,
      );
    }
  }
  const word = [...'ЖАНДАРКА'];
  const spanX = 2.48, slotW = spanX / word.length, glyphW = slotW * 0.74;
  word.forEach((ch, idx) => {
    const leftX = -spanX / 2 + idx * slotW + (slotW - glyphW) / 2;
    const strokes = LETTER_STROKES[ch] || [];
    for (const [u1, v1, u2, v2] of strokes) {
      const x1 = leftX + u1 * glyphW, x2 = leftX + u2 * glyphW;
      const top1 = archY(x1) - 0.035, top2 = archY(x2) - 0.035;
      const y1 = tieY + 0.03 + v1 * (top1 - tieY - 0.03);
      const y2 = tieY + 0.03 + v2 * (top2 - tieY - 0.03);
      m.strokeXY(x1, y1, x2, y2, 0, 0.034, 0.046, archColor);
    }
  });
  // Perched bird silhouettes along the upper arch (matching the 2023 bridge photos).
  for (const [bx, dir] of [[-0.96, 1], [-0.62, 1], [-0.39, -1], [-0.19, 1], [0.07, -1], [0.27, 1], [0.53, -1], [0.97, -1]]) {
    const by = archY(bx) + 0.05;
    m.orb(0.075, 1.35, 0.92, 0.78, bx, by + 0.055, 0, birdColor, dir > 0 ? 0.2 : -0.2);
    m.orb(0.045, 1, 1, 0.95, bx + dir * 0.075, by + 0.115, 0, birdColor);
    m.box(0.09, 0.024, 0.045, bx - dir * 0.095, by + 0.03, 0, birdColor, 0, 0, dir * 0.32);
  }

  // Two lakeside benches by the south landing off the path (mapped OSM bench nodes).
  for (const [bx, bu, rot] of [[-2.4, halfL + 1.1, Math.PI / 2], [2.5, halfL - 0.4, -Math.PI / 2]]) {
    m.box(1.65, 0.07, 0.44, bx, 0.45, bu, '#866d50', 0, rot, 0);
    m.box(1.65, 0.22, 0.06, bx - Math.sin(rot) * 0.19, 0.72, bu - Math.cos(rot) * 0.19, '#866d50', 0, rot, 0);
    for (const s of [-0.62, 0.62]) {
      m.box(0.08, 0.44, 0.42, bx + Math.cos(rot) * s, 0.22, bu - Math.sin(rot) * s, steelDark, 0, rot, 0);
    }
  }

  // Physical colliders: flat center span, smooth north/south ramps, and side railings.
  addCollider(rotatedCollider(RAPIER, deckWidth / 2, deckTop / 2, flatHalf, [0, deckTop / 2, 0], origin, yaw));
  const rampThick = 0.26;
  for (const sign of [-1, 1]) {
    const midU = sign * (flatHalf + rampLen / 2);
    const midY = (deckTop + 0.03) / 2 - (rampThick / 2) * Math.cos(rampSlope);
    const pitch = sign < 0 ? -rampSlope : rampSlope;
    addCollider(rotatedCollider(RAPIER, deckWidth / 2, rampThick / 2, rampHyp / 2, [0, midY, midU], origin, yaw, pitch));
  }
  for (const side of [-1, 1]) {
    addCollider(rotatedCollider(RAPIER, 0.06, 0.49, flatHalf + rampLen * 0.75, [side * railX, deckTop + 0.49, 0], origin, yaw));
  }

  const worldTransform = new THREE.Matrix4().makeRotationY(yaw).setPosition(origin);
  return m.build(worldTransform);
}

function buildPlayground({ RAPIER, addCollider }) {
  const origin = new THREE.Vector3(PLAYGROUND_CENTER[0], 0, PLAYGROUND_CENTER[1]);
  const yaw = -0.58;
  const m = makeBuilder();
  const blue = '#2566ab', yellow = '#edc02c', red = '#cc3728', wood = '#b99362', dark = '#364046';

  // Elevated play tower frame (1.36 m × 1.36 m, platform at y = 1.32 m).
  const half = 0.66, platY = 1.32, roofBaseY = 2.56, roofPeakY = 3.06;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    m.cyl(0.05, 0.05, roofBaseY, 8, sx * half, roofBaseY / 2, sz * half, blue);
  }
  m.box(1.42, 0.10, 1.42, 0, platY - 0.05, 0, wood);
  for (const side of [-1, 1]) {
    m.box(0.055, 0.055, 1.34, side * half, platY + 0.70, 0, yellow);
    m.box(0.055, 0.055, 1.34, side * half, platY + 0.08, 0, yellow);
    for (let k = -3; k <= 3; k++) {
      m.box(0.042, 0.58, 0.11, side * half, platY + 0.39, k * 0.18, k % 2 === 0 ? yellow : blue);
    }
  }
  // Pitched colorful playhouse roof.
  for (const side of [-1, 1]) {
    m.box(0.96, 0.06, 1.56, side * 0.38, (roofBaseY + roofPeakY) / 2, 0, red, 0, 0, -side * 0.52);
  }
  for (const sz of [-half, half]) {
    m.bar3([-half, roofBaseY, sz], [0, roofPeakY, sz], 0.055, 0.055, yellow);
    m.bar3([half, roofBaseY, sz], [0, roofPeakY, sz], 0.055, 0.055, yellow);
  }
  m.cyl(0.04, 0.04, 1.58, 6, 0, roofPeakY, 0, yellow, Math.PI / 2, 0, 0);

  // Access ladder at the back (-Z) with yellow stringers, rungs, and blue grab rails.
  for (const sx of [-0.30, 0.30]) {
    m.bar3([sx, 0.02, -half - 0.78], [sx, platY + 0.04, -half], 0.05, 0.06, yellow);
    m.bar3([sx, platY, -half], [sx, platY + 0.68, -half + 0.08], 0.042, 0.042, blue);
  }
  for (let i = 1; i <= 5; i++) {
    const t = i / 6;
    const ry = 0.04 + t * (platY - 0.04);
    const rz = -half - 0.78 * (1 - t);
    m.cyl(0.022, 0.022, 0.60, 6, 0, ry, rz, blue, 0, 0, Math.PI / 2);
  }

  // Bright red slide chute extending forward (+Z) with protective side cheeks and support legs.
  m.cyl(0.035, 0.035, 0.76, 6, 0, platY + 0.68, half, yellow, 0, 0, Math.PI / 2);
  const slidePts = [
    [0, platY - 0.02, half],
    [0, platY - 0.18, half + 0.45],
    [0, 0.62, half + 1.65],
    [0, 0.24, half + 2.45],
    [0, 0.20, half + 2.90],
  ];
  for (let i = 0; i < slidePts.length - 1; i++) {
    const p0 = slidePts[i], p1 = slidePts[i + 1];
    m.bar3(p0, p1, 0.66, 0.055, red);
    for (const sx of [-0.33, 0.33]) {
      m.bar3([sx, p0[1] + 0.08, p0[2]], [sx, p1[1] + 0.08, p1[2]], 0.048, 0.14, red);
    }
  }
  for (const sx of [-0.26, 0.26]) {
    m.cyl(0.03, 0.03, 0.62, 6, sx, 0.31, half + 1.65, yellow);
    m.cyl(0.03, 0.03, 0.22, 6, sx, 0.11, half + 2.75, yellow);
  }

  // Companion courtyard bench & colorful low sandbox border on the same playground pad.
  const bx = -3.4, bz = 1.6, byaw = 0.95;
  m.box(1.75, 0.07, 0.45, bx, 0.45, bz, wood, 0, byaw, 0);
  m.box(1.75, 0.24, 0.06, bx - Math.sin(byaw) * 0.20, 0.73, bz - Math.cos(byaw) * 0.20, yellow, 0, byaw, 0);
  for (const s of [-0.65, 0.65]) {
    m.box(0.08, 0.44, 0.42, bx + Math.cos(byaw) * s, 0.22, bz - Math.sin(byaw) * s, blue, 0, byaw, 0);
  }
  const sbx = 3.2, sbz = -1.1;
  m.box(2.3, 0.05, 2.3, sbx, 0.04, sbz, '#dfc996');
  for (const [ox, oz, w, d, col] of [
    [0, -1.15, 2.42, 0.14, blue],
    [0, 1.15, 2.42, 0.14, yellow],
    [-1.15, 0, 0.14, 2.16, red],
    [1.15, 0, 0.14, 2.16, blue],
  ]) m.box(w, 0.22, d, sbx + ox, 0.11, sbz + oz, col);
  // Small spring-rocker toy beside sandbox.
  m.cyl(0.08, 0.09, 0.32, 8, 2.7, 0.16, 1.6, dark);
  m.box(0.24, 0.30, 0.68, 2.7, 0.46, 1.6, yellow);
  m.orb(0.16, 0.8, 1.1, 1.2, 2.7, 0.68, 1.84, red);

  addCollider(rotatedCollider(RAPIER, 0.72, platY / 2, 0.72, [0, platY / 2, 0], origin, yaw));
  addCollider(rotatedCollider(RAPIER, 0.36, 0.14, 1.48, [0, 0.68, half + 1.42], origin, yaw, 0.38));
  addCollider(rotatedCollider(RAPIER, 0.88, 0.42, 0.26, [bx, 0.42, bz], origin, yaw + byaw));

  const worldTransform = new THREE.Matrix4().makeRotationY(yaw).setPosition(origin);
  return m.build(worldTransform);
}

function buildFitness({ RAPIER, addCollider }) {
  const origin = new THREE.Vector3(FITNESS_CENTER[0], 0, FITNESS_CENTER[1]);
  const yaw = 0.24;
  const m = makeBuilder();
  const blue = '#2364aa', yellow = '#edc028', grip = '#2d3338', fencePost = '#1f4a2e', fenceWire = '#2e6440';
  const halfW = 5.4, halfD = 3.5, fenceH = 1.86;

  // Dark-green wire-mesh fence along North, East, and South sides (open entrance on West footpath side).
  const addFenceSpan = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const bays = Math.max(1, Math.round(len / 2.3));
    for (let i = 0; i <= bays; i++) {
      const t = i / bays, px = x0 + (x1 - x0) * t, pz = z0 + (z1 - z0) * t;
      m.box(0.055, fenceH, 0.055, px, fenceH / 2, pz, fencePost);
    }
    m.bar3([x0, fenceH - 0.04, z0], [x1, fenceH - 0.04, z1], 0.04, 0.04, fencePost);
    m.bar3([x0, 0.14, z0], [x1, 0.14, z1], 0.04, 0.04, fencePost);
    m.bar3([x0, fenceH * 0.52, z0], [x1, fenceH * 0.52, z1], 0.025, 0.025, fenceWire);
    for (const y of [0.46, 0.78, 1.18, 1.52]) {
      m.bar3([x0, y, z0], [x1, y, z1], 0.015, 0.015, fenceWire);
    }
    const wires = Math.floor(len / 0.28);
    for (let w = 1; w < wires; w++) {
      const t = w / wires, wx = x0 + (x1 - x0) * t, wz = z0 + (z1 - z0) * t;
      m.box(0.014, fenceH - 0.20, 0.014, wx, fenceH / 2 + 0.04, wz, fenceWire);
    }
  };
  addFenceSpan(-halfW, -halfD, halfW, -halfD);
  addFenceSpan(halfW, -halfD, halfW, halfD);
  addFenceSpan(halfW, halfD, -halfW, halfD);
  addFenceSpan(-halfW, -halfD, -halfW, -1.35);
  addFenceSpan(-halfW, 1.35, -halfW, halfD);

  // 1. Pull-up & monkey-bar workout rack (north-east corner).
  const rx = 2.9, rz = -1.55;
  for (const [ox, oz, h] of [[-1.1, -0.55, 2.35], [1.1, -0.55, 2.35], [-1.1, 0.55, 2.35], [1.1, 0.55, 2.35], [2.1, -0.55, 1.95]]) {
    m.cyl(0.045, 0.045, h, 8, rx + ox, h / 2, rz + oz, blue);
  }
  for (const oz of [-0.55, 0.55]) m.bar3([rx - 1.1, 2.26, rz + oz], [rx + 1.1, 2.26, rz + oz], 0.04, 0.04, yellow);
  for (let x = -0.9; x <= 0.91; x += 0.36) {
    m.bar3([rx + x, 2.26, rz - 0.55], [rx + x, 2.26, rz + 0.55], 0.032, 0.032, yellow);
  }
  m.bar3([rx + 1.1, 1.88, rz - 0.55], [rx + 2.1, 1.88, rz - 0.55], 0.036, 0.036, yellow);

  // 2. Air walker / elliptical trainer (north-west).
  const wx = -2.2, wz = -1.65;
  m.bar3([wx - 0.55, 0, wz], [wx - 0.25, 1.48, wz], 0.075, 0.075, blue);
  m.bar3([wx + 0.55, 0, wz], [wx + 0.25, 1.48, wz], 0.075, 0.075, blue);
  m.bar3([wx - 0.30, 1.46, wz], [wx + 0.30, 1.46, wz], 0.08, 0.08, blue);
  for (const s of [-0.22, 0.22]) {
    m.bar3([wx + s, 1.42, wz], [wx + s, 0.28, wz + s * 0.45], 0.04, 0.04, yellow);
    m.box(0.18, 0.045, 0.38, wx + s, 0.26, wz + s * 0.45, grip);
    m.bar3([wx + s * 1.3, 1.10, wz - 0.12], [wx + s * 1.3, 1.62, wz - 0.22], 0.032, 0.032, yellow);
  }

  // 3. Twin seated chest-press & lat-pulldown station (center).
  const cx = 0.2, cz = 0.15;
  m.cyl(0.075, 0.085, 2.08, 8, cx, 1.04, cz, blue);
  for (const side of [-1, 1]) {
    m.box(0.36, 0.06, 0.38, cx, 0.48, cz + side * 0.56, yellow);
    m.box(0.32, 0.44, 0.06, cx, 0.82, cz + side * 0.28, yellow);
    m.bar3([cx, 0.45, cz], [cx, 0.45, cz + side * 0.58], 0.06, 0.06, blue);
  }
  m.bar3([cx, 1.98, cz - 0.65], [cx, 1.98, cz + 0.65], 0.05, 0.05, blue);
  m.bar3([cx - 0.48, 1.84, cz + 0.62], [cx + 0.48, 1.84, cz + 0.62], 0.036, 0.036, yellow);
  for (const sx of [-0.34, 0.34]) {
    m.bar3([cx + sx, 1.36, cz - 0.22], [cx + sx, 0.96, cz - 0.72], 0.036, 0.036, yellow);
    m.box(0.12, 0.04, 0.04, cx + sx, 0.96, cz - 0.75, grip);
  }

  // 4. Parallel dip bars & leg-raise station (south-east).
  const px = 2.8, pz = 1.65;
  for (const sx of [-0.34, 0.34]) {
    for (const sz of [-0.72, 0.72]) m.cyl(0.042, 0.042, 1.30, 8, px + sx, 0.65, pz + sz, blue);
    m.bar3([px + sx, 1.28, pz - 0.78], [px + sx, 1.28, pz + 0.78], 0.042, 0.042, yellow);
  }
  m.box(0.62, 0.42, 0.07, px, 1.38, pz - 0.72, grip);

  // 5. Sit-up incline bench & standing waist-twister (south-west).
  const tx = -2.35, tz = 1.65;
  m.cyl(0.055, 0.065, 1.26, 8, tx - 0.85, 0.63, tz, blue);
  m.cyl(0.24, 0.24, 0.05, 12, tx - 0.85, 0.09, tz - 0.36, yellow);
  m.cyl(0.24, 0.24, 0.05, 12, tx - 0.85, 0.09, tz + 0.36, yellow);
  m.bar3([tx - 1.12, 1.18, tz], [tx - 0.58, 1.18, tz], 0.04, 0.04, yellow);
  m.bar3([tx + 0.15, 0.58, tz - 0.65], [tx + 0.15, 0.18, tz + 0.68], 0.42, 0.065, yellow);
  m.cyl(0.04, 0.04, 0.62, 8, tx + 0.15, 0.31, tz - 0.62, blue);
  m.cyl(0.04, 0.04, 0.20, 8, tx + 0.15, 0.10, tz + 0.62, blue);
  m.cyl(0.05, 0.05, 0.48, 8, tx + 0.15, 0.64, tz - 0.70, grip, 0, 0, Math.PI / 2);

  // Fence & equipment colliders (leaving the west entrance open).
  addCollider(rotatedCollider(RAPIER, halfW, fenceH / 2, 0.07, [0, fenceH / 2, -halfD], origin, yaw));
  addCollider(rotatedCollider(RAPIER, halfW, fenceH / 2, 0.07, [0, fenceH / 2, halfD], origin, yaw));
  addCollider(rotatedCollider(RAPIER, 0.07, fenceH / 2, halfD, [halfW, fenceH / 2, 0], origin, yaw));
  addCollider(rotatedCollider(RAPIER, 0.07, fenceH / 2, (halfD - 1.35) / 2, [-halfW, fenceH / 2, -(halfD + 1.35) / 2], origin, yaw));
  addCollider(rotatedCollider(RAPIER, 0.07, fenceH / 2, (halfD - 1.35) / 2, [-halfW, fenceH / 2, (halfD + 1.35) / 2], origin, yaw));
  addCollider(rotatedCollider(RAPIER, 1.65, 1.15, 0.62, [rx + 0.45, 1.15, rz], origin, yaw));
  addCollider(rotatedCollider(RAPIER, 0.62, 0.82, 0.45, [wx, 0.82, wz], origin, yaw));
  addCollider(rotatedCollider(RAPIER, 0.52, 1.02, 0.82, [cx, 1.02, cz], origin, yaw));
  addCollider(rotatedCollider(RAPIER, 0.42, 0.66, 0.80, [px, 0.66, pz], origin, yaw));
  addCollider(rotatedCollider(RAPIER, 0.85, 0.62, 0.72, [tx - 0.35, 0.62, tz], origin, yaw));

  const worldTransform = new THREE.Matrix4().makeRotationY(yaw).setPosition(origin);
  return m.build(worldTransform);
}

function addPerson(m, x, z, rotY, shirtColor, seated = false) {
  const skin = '#d7a17d', pants = '#363e45', hair = '#4b3b30';
  const c = Math.cos(rotY), s = Math.sin(rotY);
  const at = (lx, ly, lz) => [x + lx * c + lz * s, ly, z - lx * s + lz * c];
  if (seated) {
    m.cyl(0.14, 0.16, 0.54, 7, ...at(0, 0.42, 0), shirtColor, 0, rotY, 0);
    m.orb(0.15, 1, 1.18, 0.95, ...at(0, 0.82, 0.02), skin, rotY);
    m.orb(0.155, 1.02, 0.72, 1.02, ...at(0, 0.90, -0.02), hair, rotY);
    for (const side of [-1, 1]) {
      m.bar3(at(side * 0.11, 0.18, 0.04), at(side * 0.14, 0.12, 0.48), 0.11, 0.11, pants);
      m.bar3(at(side * 0.19, 0.60, 0.02), at(side * 0.16, 0.34, 0.26), 0.08, 0.08, shirtColor);
    }
  } else {
    m.cyl(0.15, 0.16, 0.66, 7, ...at(0, 1.15, 0), shirtColor, 0, rotY, 0);
    m.orb(0.15, 1, 1.18, 0.95, ...at(0, 1.63, 0), skin, rotY);
    m.orb(0.155, 1.02, 0.68, 1.02, ...at(0, 1.72, -0.02), hair, rotY);
    for (const side of [-1, 1]) {
      m.cyl(0.065, 0.055, 0.82, 6, ...at(side * 0.11, 0.43, 0), pants, 0, rotY, 0);
    }
    m.bar3(at(-0.21, 1.38, 0), at(-0.25, 0.95, 0.12), 0.08, 0.08, shirtColor);
    m.bar3(at(0.21, 1.38, 0), at(0.22, 0.98, 0.36), 0.08, 0.08, shirtColor);
  }
}

function buildBeachAndPicnic({ RAPIER, addCollider }) {
  const m = makeBuilder();

  // Coastal shrubs transitioning from the open sandy beach into overgrown north and south banks.
  const shrubs = [
    [-239.5, -96.5, 1.25], [-235.2, -98.8, 1.05], [-230.6, -100.2, 1.35],
    [-242.8, -99.8, 1.15], [-227.4, -97.6, 0.92], [-217.5, -96.8, 1.10],
    [-228.5, -46.2, 1.22], [-223.2, -44.2, 1.08], [-216.8, -43.4, 1.30],
    [-211.6, -44.8, 0.95], [-207.8, -48.6, 1.12], [-233.8, -49.2, 0.96],
  ];
  const shrubPalette = ['#3f6737', '#537d41', '#6b924d', '#486e3b'];
  shrubs.forEach(([sx, sz, sc], idx) => {
    for (let lobe = 0; lobe < 5; lobe++) {
      const a = idx * 1.7 + lobe * 1.26, r = (lobe === 4 ? 0.08 : 0.42) * sc;
      const g = new THREE.IcosahedronGeometry((lobe === 4 ? 0.56 : 0.48) * sc, 0);
      g.scale(1.12, lobe === 4 ? 1.05 : 0.86, 1.04);
      const rot = new THREE.Matrix4().makeRotationY(a);
      rot.setPosition(sx + Math.cos(a) * r, (lobe === 4 ? 0.68 : 0.42) * sc, sz + Math.sin(a) * r);
      m.push(g, shrubPalette[(idx + lobe) % shrubPalette.length], rot);
    }
  });

  // Picnic scene under the shady trees beside the beach (observed August 2024 mangal & resting group).
  const [px, pz] = PICNIC_CENTER;
  const steel = '#2b3035', ember = '#e35620', glow = '#f49a35', skewer = '#c9cdd0', meat = '#7c4627';
  const gx = px - 1.25, gz = pz + 0.55, gyaw = -0.35;
  const gc = Math.cos(gyaw), gs = Math.sin(gyaw);
  const gat = (lx, ly, lz) => [gx + lx * gc + lz * gs, ly, gz - lx * gs + lz * gc];

  // Dark ash patch on the grass, portable steel mangal on 4 angled legs, grill rack handle, and red charcoal bag.
  m.cyl(0.62, 0.68, 0.018, 10, ...gat(-0.08, 0.02, 0.04), '#343330');
  m.box(0.78, 0.19, 0.38, ...gat(0, 0.68, 0), steel, 0, gyaw, 0);
  m.box(0.68, 0.045, 0.28, ...gat(0, 0.65, 0), ember, 0, gyaw, 0);
  for (const [ex, ez] of [[-0.18, -0.05], [0.04, 0.06], [0.21, -0.03], [-0.05, -0.07]]) {
    m.orb(0.055, 1.3, 0.5, 1.1, ...gat(ex, 0.68, ez), glow, gyaw);
  }
  for (const sx of [-0.32, 0.32]) for (const sz of [-0.14, 0.14]) {
    m.bar3(gat(sx, 0.60, sz), gat(sx * 1.24, 0.0, sz * 1.28), 0.026, 0.026, steel);
  }
  m.box(0.56, 0.018, 0.36, ...gat(0.04, 0.785, 0), skewer, 0, gyaw, 0);
  m.bar3(gat(0.32, 0.785, 0), gat(0.58, 0.79, 0), 0.028, 0.028, '#9c663b');
  for (let k = -2; k <= 2; k++) {
    const lx = k * 0.11;
    m.bar3(gat(lx, 0.785, -0.24), gat(lx, 0.785, 0.25), 0.012, 0.012, skewer);
    for (const lz of [-0.09, 0.0, 0.09]) {
      m.box(0.058, 0.048, 0.062, ...gat(lx, 0.80, lz), meat, 0, gyaw + k * 0.15, 0);
    }
  }
  m.box(0.28, 0.48, 0.18, px + 2.5, 0.24, pz + 1.9, '#b63126', 0.12, -0.4, 0.08);

  // Plaid picnic blanket, cooler bag, weathered driftwood log seat, and relaxing friends.
  const blx = px + 0.95, blz = pz - 0.25, blyaw = 0.28;
  m.box(2.15, 0.025, 1.62, blx, 0.03, blz, '#b85a43', 0, blyaw, 0);
  for (const stripe of [-0.52, 0, 0.52]) {
    m.box(2.13, 0.028, 0.18, blx - Math.sin(blyaw) * stripe, 0.032, blz - Math.cos(blyaw) * stripe, '#e7dcc5', 0, blyaw, 0);
  }
  // Blue cooler box & dark thermos on the blanket corner.
  m.box(0.42, 0.32, 0.28, blx + 0.62, 0.19, blz - 0.42, '#3574a8', 0, blyaw, 0);
  m.box(0.44, 0.05, 0.30, blx + 0.62, 0.36, blz - 0.42, '#eceae2', 0, blyaw, 0);
  m.cyl(0.055, 0.055, 0.26, 8, blx + 0.25, 0.16, blz - 0.46, '#3b4248');

  // Fallen shoreline log bench beside the blanket.
  const logX = px + 0.35, logZ = pz + 1.55, logYaw = -0.22;
  m.cyl(0.19, 0.21, 2.25, 8, logX, 0.20, logZ, '#7c6751', 0, logYaw, Math.PI / 2);

  addPerson(m, gx + 0.18, gz - 0.62, 0.12, '#4d6179', false);
  addPerson(m, blx - 0.42, blz + 0.18, -1.25, '#b26d59', true);
  addPerson(m, logX - 0.15, logZ - 0.04, -1.75, '#55766d', true);

  addCollider(rotatedCollider(RAPIER, 0.42, 0.40, 0.24, [0, 0.40, 0], new THREE.Vector3(gx, 0, gz), gyaw));
  addCollider(rotatedCollider(RAPIER, 1.12, 0.21, 0.22, [0, 0.21, 0], new THREE.Vector3(logX, 0, logZ), logYaw));

  return m.build();
}

function outsideEdgeNormal(ring, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
  if (len < 1e-4) return [0, 1];
  const nx = -dz / len, nz = dx / len;
  const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
  return inRing([mx + nx * 0.25, mz + nz * 0.25], ring) ? [-nx, -nz] : [nx, nz];
}

function buildSchool111({ data, RAPIER, addCollider }) {
  const m = makeBuilder();
  const school = (data.buildings || []).find(b => b.id === 'relation/2029380/0');
  if (!school) return null;
  const cream = '#ece4d2', trimBlue = '#4b7fa8', flagBlue = '#1f6ec4', flagYellow = '#f0c428';
  const plinth = '#7a756c', steel = '#283137', fenceDark = '#232b30', white = '#f3f1ea';

  for (let i = 0; i < school.points.length; i++) {
    const a = school.points[i], b = school.points[(i + 1) % school.points.length];
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    if (len < 6) continue;
    const [nx, nz] = outsideEdgeNormal(school.points, a, b);
    const yaw = Math.atan2(nx, nz);
    const cx = (a[0] + b[0]) / 2, cz = (a[1] + b[1]) / 2;
    m.box(len + 0.16, 0.34, 0.18, cx + nx * 0.08, school.height - 0.17, cz + nz * 0.08, cream, 0, yaw, 0);
    m.box(len + 0.12, 0.65, 0.12, cx + nx * 0.06, 0.325, cz + nz * 0.06, plinth, 0, yaw, 0);
    if (i === 12 || i === 13 || i === 14 || i === 15 || i === 16) {
      m.box(len * 0.96, 0.28, 0.11, cx + nx * 0.07, 3.35, cz + nz * 0.07, trimBlue, 0, yaw, 0);
      m.box(len * 0.96, 0.28, 0.11, cx + nx * 0.07, 6.45, cz + nz * 0.07, trimBlue, 0, yaw, 0);
    }
  }

  const eA = school.points[13], eB = school.points[14];
  const [enx, enz] = outsideEdgeNormal(school.points, eA, eB);
  const eyaw = Math.atan2(enx, enz);
  const pOrigin = new THREE.Vector3((eA[0] + eB[0]) / 2, 0, (eA[1] + eB[1]) / 2);
  const porch = makeBuilder();
  porch.box(8.8, 0.22, 3.1, 0, 0.11, 1.55, '#b8b3a8');
  porch.box(7.6, 0.22, 2.3, 0, 0.33, 1.15, '#c7c2b7');
  porch.box(8.6, 0.34, 3.0, 0, 3.72, 1.48, cream);
  porch.box(8.7, 0.16, 3.12, 0, 3.95, 1.50, trimBlue);
  porch.box(5.6, 0.68, 0.16, 0, 4.35, 2.92, cream);
  porch.box(5.7, 0.12, 0.22, 0, 4.72, 2.93, flagYellow);
  for (const x of [-3.6, -1.35, 1.35, 3.6]) {
    porch.cyl(0.17, 0.19, 3.35, 10, x, 1.92, 2.72, white);
  }
  porch.box(3.4, 2.75, 0.14, 0, 1.82, 0.14, '#3c5363');
  porch.box(0.08, 2.75, 0.18, 0, 1.82, 0.16, white);
  porch.cyl(0.055, 0.085, 7.6, 8, 6.2, 3.8, 4.6, '#cfd4d8');
  porch.box(1.55, 0.48, 0.04, 6.98, 7.12, 4.6, flagBlue);
  porch.box(1.55, 0.48, 0.04, 6.98, 6.64, 4.6, flagYellow);
  const porchGeo = porch.build(new THREE.Matrix4().makeRotationY(eyaw).setPosition(pOrigin));
  if (porchGeo) m.parts.push(porchGeo);
  addWorldLabel(m, 'ШКОЛА 111', pOrigin, eyaw, 4.34, 4.8, 0.44, 3.02, 0.042, trimBlue);
  addCollider(rotatedCollider(RAPIER, 4.3, 0.22, 1.5, [0, 0.22, 1.5], pOrigin, eyaw));

  const annex = (data.buildings || []).find(b => b.id === 'way/133846450');
  if (annex?.points?.length >= 4) {
    const ax = annex.points.reduce((s, p) => s + p[0], 0) / annex.points.length;
    const az = annex.points.reduce((s, p) => s + p[1], 0) / annex.points.length;
    const dx = annex.points[1][0] - annex.points[0][0], dz = annex.points[1][1] - annex.points[0][1];
    const ayaw = Math.atan2(dx, dz), alen = Math.hypot(dx, dz);
    const wid = Math.hypot(annex.points[2][0] - annex.points[1][0], annex.points[2][1] - annex.points[1][1]);
    m.box(wid + 0.5, 0.28, alen + 0.5, ax, (annex.height || 3.1) + 0.14, az, '#53626d', 0, ayaw, 0);
  }

  const [s0, s1, s2, s3] = SCHOOL_SOCCER_PITCH;
  const sMidA = [(s0[0] + s3[0]) / 2, (s0[1] + s3[1]) / 2];
  const sMidB = [(s1[0] + s2[0]) / 2, (s1[1] + s2[1]) / 2];
  const sYaw = Math.atan2(sMidB[0] - sMidA[0], sMidB[1] - sMidA[1]);
  const pitchLine = (a, b) => m.bar3([a[0], 0.032, a[1]], [b[0], 0.032, b[1]], 0.12, 0.015, white);
  pitchLine(s0, s1);
  pitchLine(s1, s2);
  pitchLine(s2, s3);
  pitchLine(s3, s0);
  pitchLine([(s0[0] + s1[0]) / 2, (s0[1] + s1[1]) / 2], [(s2[0] + s3[0]) / 2, (s2[1] + s3[1]) / 2]);
  for (const [end, dir] of [[sMidA, 1], [sMidB, -1]]) {
    const gOrigin = new THREE.Vector3(end[0], 0, end[1]);
    const goal = makeBuilder();
    for (const sx of [-1.8, 1.8]) {
      goal.cyl(0.05, 0.05, 2.1, 8, sx, 1.05, dir * 1.4, white);
      goal.bar3([sx, 2.1, dir * 1.4], [sx, 0, dir * 0.45], 0.04, 0.04, '#cfd6da');
    }
    goal.bar3([-1.8, 2.1, dir * 1.4], [1.8, 2.1, dir * 1.4], 0.06, 0.06, white);
    const gMesh = goal.build(new THREE.Matrix4().makeRotationY(sYaw).setPosition(gOrigin));
    if (gMesh) m.parts.push(gMesh);
  }

  const [b0, b1, b2, b3] = SCHOOL_BASKETBALL_COURT;
  const bMidA = [(b0[0] + b3[0]) / 2, (b0[1] + b3[1]) / 2];
  const bMidB = [(b1[0] + b2[0]) / 2, (b1[1] + b2[1]) / 2];
  const bYaw = Math.atan2(bMidB[0] - bMidA[0], bMidB[1] - bMidA[1]);
  for (const [end, dir] of [[bMidA, 1], [bMidB, -1]]) {
    const hOrigin = new THREE.Vector3(end[0], 0, end[1]);
    const hoop = makeBuilder();
    hoop.cyl(0.065, 0.075, 3.15, 8, 0, 1.575, dir * 1.1, steel);
    hoop.bar3([0, 2.95, dir * 1.1], [0, 3.05, dir * 1.75], 0.06, 0.06, steel);
    hoop.box(1.35, 0.92, 0.05, 0, 3.12, dir * 1.8, white);
    hoop.box(0.48, 0.36, 0.06, 0, 2.98, dir * 1.82, '#d84b2a');
    hoop.cyl(0.24, 0.24, 0.04, 12, 0, 2.82, dir * (1.82 + 0.26), '#d84b2a');
    const hMesh = hoop.build(new THREE.Matrix4().makeRotationY(bYaw).setPosition(hOrigin));
    if (hMesh) m.parts.push(hMesh);
  }

  const walkLines = [...(data.paths || []), ...(data.roads || [])];
  const isGatePoint = pt =>
    Math.hypot(pt[0] - (-510.0), pt[1] - (-320.0)) < 5.2
    || walkLines.some(line =>
      line.points.slice(1).some((q, idx) => segmentDistance(pt, line.points[idx], q) < 2.2));

  for (let i = 0; i < SCHOOL_FENCE_POLYGON.length; i++) {
    const a = SCHOOL_FENCE_POLYGON[i], b = SCHOOL_FENCE_POLYGON[(i + 1) % SCHOOL_FENCE_POLYGON.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.ceil(len / 3.2));
    let spanStart = null;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const blocked = s < steps && isGatePoint([
        a[0] + (b[0] - a[0]) * ((s + 0.5) / steps),
        a[1] + (b[1] - a[1]) * ((s + 0.5) / steps),
      ]);
      if (!blocked && !spanStart) spanStart = pt;
      if ((blocked || s === steps) && spanStart) {
        addWorldFenceSpan(m, RAPIER, addCollider, spanStart, pt, 1.78, fenceDark, '#364147', false);
        m.box(0.24, 1.96, 0.24, spanStart[0], 0.98, spanStart[1], fenceDark);
        m.box(0.24, 1.96, 0.24, pt[0], 0.98, pt[1], fenceDark);
        spanStart = null;
      }
    }
  }

  return m.build();
}

function buildStorefronts({ data, RAPIER, addCollider }) {
  const m = makeBuilder();
  const plinth = '#3b3e42', mullion = '#ebe8de', glassWarm = '#e6c98a', glassCool = '#6d8b94';
  const stepCol = '#b9b4a8', railCol = '#2d5c3f';

  const specs = [
    { id: 'way/149100370', edge: 4, label: 'АПТЕКА', awning: '#1f8a52', textCol: '#ffffff', pharmacyCross: true },
    { id: 'way/149100370', edge: 2, label: 'КАВА', awning: '#6d442a', textCol: '#f6e7c8', pharmacyCross: false },
    { id: 'way/149100370', edge: 7, label: 'ПРОДУКТИ', awning: '#285a8c', textCol: '#f5d061', pharmacyCross: false },
    { id: 'way/336649892', edge: 1, label: 'АПТЕКА', awning: '#228b54', textCol: '#ffffff', pharmacyCross: true },
    { id: 'way/336649892', edge: 0, label: 'ПРОДУКТИ', awning: '#8a3d2e', textCol: '#f7ead2', pharmacyCross: false },
    { id: 'way/177596907', edge: 17, label: 'АПТЕКА', awning: '#1f8a52', textCol: '#ffffff', pharmacyCross: true },
  ];

  let builtCount = 0;
  for (const spec of specs) {
    const b = (data.buildings || []).find(x => x.id === spec.id);
    if (!b || !b.points[spec.edge]) continue;
    const pA = b.points[spec.edge], pB = b.points[(spec.edge + 1) % b.points.length];
    const len = Math.hypot(pB[0] - pA[0], pB[1] - pA[1]);
    if (len < 8) continue;
    const [nx, nz] = outsideEdgeNormal(b.points, pA, pB);
    const yaw = Math.atan2(nx, nz);
    const origin = new THREE.Vector3((pA[0] + pB[0]) / 2, 0, (pA[1] + pB[1]) / 2);
    const span = Math.min(len - 1.2, 18.5);
    const local = makeBuilder();

    local.box(span, 3.85, 0.22, 0, 1.925, 0.11, plinth);
    local.box(span + 0.25, 0.22, 0.36, 0, 3.92, 0.18, '#cdc6b8');
    local.box(span * 0.78, 0.68, 0.14, 0, 3.36, 0.26, spec.awning);
    local.box(span * 0.80, 0.10, 0.95, 0, 2.86, 0.62, spec.awning, 0.24, 0, 0);

    local.box(2.5, 0.26, 1.45, 0, 0.13, 0.82, stepCol);
    local.box(2.1, 0.14, 0.95, 0, 0.33, 0.56, stepCol);
    local.box(1.72, 2.38, 0.08, 0, 1.56, 0.24, glassCool);
    local.box(1.86, 2.48, 0.10, 0, 1.58, 0.22, mullion);
    local.box(1.56, 2.24, 0.12, 0, 1.56, 0.23, glassWarm);
    local.box(0.07, 2.34, 0.14, 0, 1.56, 0.25, mullion);
    for (const sx of [-1.08, 1.08]) {
      local.bar3([sx, 0.26, 1.42], [sx, 1.02, 1.42], 0.04, 0.04, '#8b9499');
      local.bar3([sx, 1.02, 1.42], [sx, 1.18, 0.28], 0.04, 0.04, '#8b9499');
    }

    const bayCount = Math.max(1, Math.floor((span - 3.2) / 5.4));
    for (const side of [-1, 1]) {
      for (let k = 0; k < Math.ceil(bayCount / 2); k++) {
        const wx = side * (2.55 + k * 2.85);
        if (Math.abs(wx) + 1.15 > span / 2) continue;
        local.box(2.18, 2.02, 0.08, wx, 1.68, 0.22, mullion);
        local.box(1.98, 1.82, 0.10, wx, 1.68, 0.23, glassWarm);
        local.box(1.88, 0.08, 0.12, wx, 1.32, 0.25, '#6d5c49');
        local.box(1.88, 0.08, 0.12, wx, 1.82, 0.25, '#6d5c49');
      }
    }

    if (spec.pharmacyCross) {
      // Front-facing green cross badge beside lettering + 3D projecting corner sign visible down the street.
      const fx = -span * 0.30;
      local.box(0.54, 0.18, 0.08, fx, 3.36, 0.35, '#26d46c');
      local.box(0.18, 0.54, 0.08, fx, 3.36, 0.35, '#26d46c');
      local.box(0.36, 0.10, 0.10, fx, 3.36, 0.36, '#e6ffef');
      local.box(0.10, 0.36, 0.10, fx, 3.36, 0.36, '#e6ffef');
      const cx = span * 0.35;
      local.bar3([cx, 3.12, 0.22], [cx, 3.12, 0.95], 0.06, 0.06, '#2d3538');
      local.box(0.68, 0.22, 0.22, cx, 3.12, 1.02, '#23c464');
      local.box(0.22, 0.68, 0.22, cx, 3.12, 1.02, '#23c464');
      local.box(0.22, 0.22, 0.68, cx, 3.12, 1.02, '#23c464');
      local.box(0.46, 0.12, 0.25, cx, 3.12, 1.02, '#d9ffe6');
      local.box(0.12, 0.46, 0.25, cx, 3.12, 1.02, '#d9ffe6');
    }

    const mesh = local.build(new THREE.Matrix4().makeRotationY(yaw).setPosition(origin));
    if (mesh) m.parts.push(mesh);
    addWorldLabel(
      m,
      spec.label,
      origin,
      yaw,
      3.36,
      Math.min(span * 0.56, spec.label.length * 0.52),
      0.38,
      0.36,
      0.036,
      spec.textCol,
    );
    addCollider(rotatedCollider(RAPIER, 1.25, 0.18, 0.72, [0, 0.18, 0.82], origin, yaw));
    builtCount++;
  }

  const u23 = (data.buildings || []).find(x => x.id === 'way/149100370');
  if (u23) {
    for (const idx of [1, 2, 4, 7]) {
      const a = u23.points[idx], b = u23.points[(idx + 1) % u23.points.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const [nx, nz] = outsideEdgeNormal(u23.points, a, b);
      const yaw = Math.atan2(nx, nz);
      m.box(len, 0.45, 0.24, (a[0] + b[0]) / 2 + nx * 0.08, u23.height - 0.22, (a[1] + b[1]) / 2 + nz * 0.08, '#cfc6b4', 0, yaw, 0);
    }
    addWorldFenceSpan(m, RAPIER, addCollider, [-798.5, -151.6], [-786.2, -147.2], 0.86, railCol, '#3e7a55', false);
    addWorldFenceSpan(m, RAPIER, addCollider, [-781.0, -145.3], [-769.2, -143.2], 0.86, railCol, '#3e7a55', false);
    addWorldFenceSpan(m, RAPIER, addCollider, [-706.5, -162.8], [-696.2, -160.5], 0.86, railCol, '#3e7a55', false);
  }

  return builtCount ? m.build() : null;
}

function buildParkingLots({ data, RAPIER, addCollider }) {
  const m = makeBuilder();
  const fencePost = '#1f4a2e', fenceWire = '#2f6943', stripeWhite = '#e8e4d8', stopYellow = '#dfb434';

  const h16 = H16_PARKING_POLYGON;
  for (let i = 0; i < h16.length; i++) {
    const a = h16[i], b = h16[(i + 1) % h16.length];
    if (i === 1) {
      const g1 = [a[0] + (b[0] - a[0]) * 0.76, a[1] + (b[1] - a[1]) * 0.76];
      const g2 = [a[0] + (b[0] - a[0]) * 0.88, a[1] + (b[1] - a[1]) * 0.88];
      addWorldFenceSpan(m, RAPIER, addCollider, a, g1, 1.92, fencePost, fenceWire, true);
      addWorldFenceSpan(m, RAPIER, addCollider, g2, b, 1.92, fencePost, fenceWire, true);

      const lotYaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
      const boothOrigin = new THREE.Vector3(g1[0] + 2.6, 0, g1[1] - 1.4);
      const booth = makeBuilder();
      booth.box(2.25, 2.42, 2.25, 0, 1.21, 0, '#cfd6dc');
      booth.box(2.29, 0.92, 2.29, 0, 0.46, 0, '#2c5d8f');
      booth.box(2.62, 0.16, 2.62, 0, 2.50, 0, '#264b73');
      booth.box(1.62, 0.88, 2.33, 0, 1.56, 0, '#789bb0');
      booth.box(2.33, 0.88, 1.62, 0, 1.56, 0, '#789bb0');
      booth.box(1.35, 0.65, 1.35, 0, 1.55, 0, '#f3d58d');
      booth.box(0.36, 1.06, 0.36, -1.65, 0.53, 1.65, '#d96b27');
      for (let seg = 0; seg < 6; seg++) {
        const t0 = seg * 0.68, t1 = (seg + 1) * 0.68;
        booth.bar3(
          [-1.65, 0.98 + Math.sin(0.58) * t0, 1.65 + Math.cos(0.58) * t0],
          [-1.65, 0.98 + Math.sin(0.58) * t1, 1.65 + Math.cos(0.58) * t1],
          0.075, 0.075, seg % 2 === 0 ? '#d63229' : '#f4f3ee',
        );
      }
      const bGeo = booth.build(new THREE.Matrix4().makeRotationY(lotYaw).setPosition(boothOrigin));
      if (bGeo) m.parts.push(bGeo);
      addCollider(rotatedCollider(RAPIER, 1.15, 1.25, 1.15, [0, 1.25, 0], boothOrigin, lotYaw));
    } else {
      addWorldFenceSpan(m, RAPIER, addCollider, a, b, 1.92, fencePost, fenceWire, true);
    }
  }

  const ux = 31.7 / 93.53, uz = 88.04 / 93.53;
  const rx = uz, rz = -ux, stallYaw = Math.atan2(rx, rz);
  for (let s = 9.8; s <= 64; s += 4.4) {
    for (const row of [5.2, 21.0]) {
      const lx = 58.5 + ux * s + rx * row, lz = -253.5 + uz * s + rz * row;
      if (!inRing([lx, lz], h16)) continue;
      m.box(0.09, 0.015, 4.4, lx, 0.032, lz, stripeWhite, 0, stallYaw, 0);
    }
  }
  for (const [cx, cz] of [[68, -242], [86, -196], [118, -206]]) {
    m.cyl(0.08, 0.11, 6.2, 8, cx, 3.1, cz, '#4b5458');
    m.box(0.65, 0.16, 0.34, cx, 6.18, cz, '#363e42');
    m.box(0.52, 0.05, 0.26, cx, 6.09, cz, '#f7e9be');
    addCollider(RAPIER.ColliderDesc.cylinder(3.1, 0.12).setTranslation(cx, 3.1, cz));
  }

  const u38 = URLIVSKA38_PARKING_POLYGON;
  for (let i = 0; i < u38.length; i++) {
    if (i === 0) continue;
    addWorldFenceSpan(m, RAPIER, addCollider, u38[i], u38[(i + 1) % u38.length], 1.82, fencePost, fenceWire, true);
  }
  for (let k = 0; k <= 6; k++) {
    const sx = -541.5 - k * 7.4, sz = -171.2 - k * 1.95;
    m.box(0.09, 0.015, 4.3, sx, 0.032, sz, stripeWhite, 0, 0.26, 0);
    m.box(1.5, 0.11, 0.16, sx - 0.4, 0.06, sz - 1.6, stopYellow, 0, 0.26, 0);
  }

  addWorldFenceSpan(m, RAPIER, addCollider, [-441.5, 173.5], [-424.0, 180.8], 1.25, fencePost, fenceWire, false);

  return m.build();
}

function buildDniprovaScrub({ data, RAPIER, addCollider }) {
  const m = makeBuilder();
  const obstacles = [...(data.buildings || []), ...(data.water || [])];
  const roads = data.roads || [];
  const clearSpot = (p, margin = 1.6) =>
    inRing(p, data.boundary)
    && groundClear(p, obstacles, margin)
    && roads.every(r => r.points.slice(1).every((b, i) => segmentDistance(p, r.points[i], b) >= (r.width || 7) / 2 + 1.2));

  let seed = 604219;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const bushColors = ['#466b38', '#587e42', '#3d5e33', '#6d8d4a', '#5f773d'];
  const weedColors = ['#87964c', '#9da158', '#6b8340', '#b2a35c'];
  const earthColors = ['#9c8b68', '#8a7b5c', '#afa07b'];

  for (let i = 0; i < 95; i++) {
    const x = -236 + rand() * 70;
    const z = -76 + rand() * 102;
    if (!clearSpot([x, z], 2.0)) continue;
    if (i % 3 === 0) {
      const r = 1.8 + rand() * 2.4;
      m.orb(r, 1.3, 0.16, 1.1, x, 0.04, z, earthColors[i % earthColors.length], rand() * 6.28);
    }
    const sc = 0.72 + rand() * 0.95;
    const lobes = 3 + (i % 3);
    for (let l = 0; l < lobes; l++) {
      const a = rand() * 6.28, rad = (l === 0 ? 0.05 : 0.44) * sc;
      m.orb(
        0.52 * sc,
        1.15,
        l === 0 ? 1.08 : 0.82,
        1.05,
        x + Math.cos(a) * rad,
        (l === 0 ? 0.62 : 0.38) * sc,
        z + Math.sin(a) * rad,
        bushColors[(i + l) % bushColors.length],
        a,
      );
    }
  }

  for (let i = 0; i < 120; i++) {
    const x = -234 + rand() * 68;
    const z = -78 + rand() * 104;
    if (!clearSpot([x, z], 1.2)) continue;
    const h = 0.65 + rand() * 0.85;
    const col = weedColors[i % weedColors.length];
    for (let stalk = 0; stalk < 3; stalk++) {
      const a = rand() * 6.28, lean = 0.12 + rand() * 0.18;
      const ox = Math.cos(a) * 0.18, oz = Math.sin(a) * 0.18;
      m.bar3([x + ox, 0.02, z + oz], [x + ox + Math.cos(a) * lean, h, z + oz + Math.sin(a) * lean], 0.035, 0.035, col);
    }
  }

  const rawPoles = [
    [-191.5, -18.5],
    [-192.8, -34.5],
    [-199.5, -51.5],
    [-208.5, -69.5],
    [-217.5, -87.5],
  ].filter(p => clearSpot(p, 1.1));

  const poleConcrete = '#9d9b93', wireDark = '#2a3033', crossSteel = '#4a5256';
  rawPoles.forEach(([px, pz], idx) => {
    const next = rawPoles[idx + 1] || rawPoles[idx - 1] || [px, pz + 1];
    const pyaw = Math.atan2(next[0] - px, next[1] - pz);
    m.cyl(0.11, 0.16, 8.2, 8, px, 4.1, pz, poleConcrete);
    m.box(1.55, 0.09, 0.09, px, 7.65, pz, crossSteel, 0, pyaw, 0);
    for (const s of [-0.62, 0, 0.62]) {
      m.cyl(0.04, 0.05, 0.16, 6, px + Math.cos(pyaw) * s, 7.77, pz - Math.sin(pyaw) * s, '#dce6e8');
    }
    if (idx === 1) {
      m.bar3([px, 5.8, pz], [px - 1.9, 0, pz + 0.9], 0.16, 0.16, poleConcrete);
    }
    addCollider(RAPIER.ColliderDesc.cylinder(4.1, 0.17).setTranslation(px, 4.1, pz));

    if (idx < rawPoles.length - 1) {
      const [nx, nz] = rawPoles[idx + 1];
      const nYaw = Math.atan2(nx - px, nz - pz);
      for (const s of [-0.58, 0.58]) {
        const segs = 6;
        for (let k = 0; k < segs; k++) {
          const t0 = k / segs, t1 = (k + 1) / segs;
          const sag0 = Math.sin(t0 * Math.PI) * 0.52, sag1 = Math.sin(t1 * Math.PI) * 0.52;
          m.bar3(
            [px + (nx - px) * t0 + Math.cos(nYaw) * s, 7.80 - sag0, pz + (nz - pz) * t0 - Math.sin(nYaw) * s],
            [px + (nx - px) * t1 + Math.cos(nYaw) * s, 7.80 - sag1, pz + (nz - pz) * t1 - Math.sin(nYaw) * s],
            0.018, 0.018, wireDark,
          );
        }
      }
    }
  });

  const fA = [-198.2, -124.5], fB = [-212.5, -126.8];
  if (clearSpot(fA, 1.2) && clearSpot(fB, 1.2)) {
    addWorldFenceSpan(m, RAPIER, addCollider, fA, fB, 1.68, '#5b4d3e', '#766754', false);
  }

  return m.build();
}

function ringShape(points) {
  return new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
}

function flatShapeGeometry(points, y) {
  const indexed = new THREE.ShapeGeometry(ringShape(points));
  indexed.rotateX(-Math.PI / 2);
  indexed.translate(0, y, 0);
  const g = indexed.toNonIndexed();
  indexed.dispose();
  g.deleteAttribute('uv');
  return g;
}

function ribbonGeometry(lines, defaultWidth, y) {
  const positions = [];
  for (const line of lines) {
    const w = (line.width || defaultWidth) / 2;
    for (let i = 1; i < line.points.length; i++) {
      const [x1, z1] = line.points[i - 1], [x2, z2] = line.points[i];
      const len = Math.hypot(x2 - x1, z2 - z1);
      if (!len) continue;
      const dx = (z2 - z1) / len * w, dz = (x1 - x2) / len * w;
      positions.push(
        x1 + dx, y, z1 + dz, x2 - dx, y, z2 - dz, x2 + dx, y, z2 + dz,
        x1 + dx, y, z1 + dz, x1 - dx, y, z1 - dz, x2 - dx, y, z2 - dz,
      );
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}

function submergedSandApron() {
  const shore = [
    [-242.46, -93.52],
    [-245.01, -61.83],
    [-230.88, -47.97],
    [-208.44, -41.61],
  ];
  const positions = [];
  for (let i = 0; i < shore.length - 1; i++) {
    const [x1, z1] = shore[i], [x2, z2] = shore[i + 1];
    const len = Math.hypot(x2 - x1, z2 - z1);
    if (!len) continue;
    // Lake interior lies to the west/south-west of these shoreline segments.
    let nx = -(z2 - z1) / len, nz = (x2 - x1) / len;
    if (nx > 0) { nx = -nx; nz = -nz; }
    const ox1 = x1 + nx * 6.2, oz1 = z1 + nz * 6.2;
    const ox2 = x2 + nx * 6.2, oz2 = z2 + nz * 6.2;
    positions.push(
      x1, 0.01, z1, ox2, -0.78, oz2, x2, 0.01, z2,
      x1, 0.01, z1, ox1, -0.78, oz1, ox2, -0.78, oz2,
    );
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}

function makeGranularTexture() {
  const size = 128, data = new Uint8Array(size * size * 4);
  let seed = 918273;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const wave = Math.sin(x * 0.19 + y * 0.07) * 5 + Math.cos(y * 0.23 - x * 0.11) * 4;
    const speck = (rand() - 0.5) * 26 + (rand() < 0.08 ? -16 : 0);
    const v = Math.max(185, Math.min(255, Math.round(234 + wave + speck)));
    const i = (y * size + x) * 4;
    data[i] = v;
    data[i + 1] = Math.round(v * 0.985);
    data[i + 2] = Math.round(v * 0.94);
    data[i + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function createPlaces({
  data,
  RAPIER,
  add,
  addCollider,
  material,
  textures,
  asphaltMaterial = null,
  pavementMaterial = null,
}) {
  const landmarks = [];
  const boundary = data?.boundary || [];
  if (boundary.length < 3) return { landmarks };

  const hasBridge = (data.paths || []).some(isBridgePath);
  const hasZhandarka = (data.water || []).some(w => w.id === 'relation/21084337/0');
  const hasH12 = (data.buildings || []).some(b => b.id === 'way/336648844');
  const hasH14 = (data.buildings || []).some(b => b.id === 'way/151482056');
  const hasSchool = (data.buildings || []).some(b => b.id === 'relation/2029380/0');
  const hasUrlivska23 = (data.buildings || []).some(b => b.id === 'way/149100370');
  if (!hasBridge && !hasZhandarka && !hasH12 && !hasH14 && !hasSchool && !hasUrlivska23) return { landmarks };

  const propMaterial = material('#ffffff', { vertexColors: true, roughness: 0.78 });
  const grainMap = makeGranularTexture();
  textures?.push(grainMap);
  const sandMaterial = material('#e4ca96', {
    roughness: 0.96,
    side: THREE.DoubleSide,
    map: grainMap,
  });
  const trailMaterial = material('#c6ae82', {
    roughness: 0.95,
    side: THREE.DoubleSide,
    map: grainMap,
  });
  const courtPadMaterial = material('#dcd3be', {
    roughness: 0.93,
    side: THREE.DoubleSide,
    map: grainMap,
  });
  const lotAsphalt = asphaltMaterial || material('#525759', { roughness: 0.92, side: THREE.DoubleSide });
  const apronPavement = pavementMaterial || courtPadMaterial;

  const padParts = [];
  if (hasH12 && inRing(PLAYGROUND_CENTER, boundary)) {
    const osmPad = (data.green || []).find(g => g.id === 'way/606069567');
    const ring = osmPad?.points || Array.from({ length: 16 }, (_, i) => {
      const a = (i / 16) * Math.PI * 2;
      return [PLAYGROUND_CENTER[0] + Math.cos(a) * 8.2, PLAYGROUND_CENTER[1] + Math.sin(a) * 8.2];
    });
    padParts.push(flatShapeGeometry(ring, 0.022));
    const slideMesh = add(buildPlayground({ RAPIER, addCollider }), propMaterial);
    slideMesh.castShadow = true;
    slideMesh.name = 'hryhorenka 12 playground';
  }

  if ((hasH12 || hasH14) && inRing(FITNESS_CENTER, boundary)) {
    const yaw = 0.24, c = Math.cos(yaw), s = Math.sin(yaw);
    const [fx, fz] = FITNESS_CENTER;
    const rect = [[-5.6, -3.7], [5.6, -3.7], [5.6, 3.7], [-5.6, 3.7]].map(([lx, lz]) => [
      fx + lx * c + lz * s,
      fz - lx * s + lz * c,
    ]);
    padParts.push(flatShapeGeometry(rect, 0.024));
    padParts.push(ribbonGeometry([{ points: [[-117.32, -217.23], [fx - 5.4 * c, fz + 5.4 * s]], width: 1.7 }], 1.7, 0.024));
    const fitnessMesh = add(buildFitness({ RAPIER, addCollider }), propMaterial);
    fitnessMesh.castShadow = true;
    fitnessMesh.name = 'courtyard street workout';
  }

  if (padParts.length) {
    const mergedPads = mergeGeometries(padParts);
    padParts.forEach(p => p.dispose());
    add(groundUV(mergedPads), courtPadMaterial).name = 'courtyard play and workout pads';
  }

  if (hasBridge && inRing([-545.28, -263.85], boundary)) {
    const bridgeMesh = add(buildBridge({ RAPIER, addCollider }), propMaterial);
    bridgeMesh.castShadow = true;
    bridgeMesh.name = 'zhandarka bridge';
    landmarks.push({ label: 'Міст Жандарка', position: new THREE.Vector3(-545.28, 0.86, -263.85) });
  }

  if (hasZhandarka && inRing([-226, -72], boundary)) {
    const beachGeo = new THREE.ShapeGeometry(ringShape(BEACH_POLYGON));
    beachGeo.rotateX(-Math.PI / 2);
    beachGeo.translate(0, 0.019, 0);
    add(groundUV(beachGeo, 2.4), sandMaterial).name = 'zhandarka sandy beach';

    const trails = [
      { points: [[-204.2, -78.8], [-212.5, -77.2], [-221.5, -74.5], [-233.5, -70.2]], width: 1.45 },
      { points: [[-212.5, -77.2], [-214.8, -86.5], [-219.2, -97.2], [-232.5, -104.8], [-246.2, -109.2]], width: 1.25 },
      { points: [[-212.5, -77.2], [-208.2, -64.5], [-206.8, -51.5]], width: 1.15 },
    ];
    const trailParts = [ribbonGeometry(trails, 1.3, 0.022), submergedSandApron()];
    const mergedTrails = mergeGeometries(trailParts);
    trailParts.forEach(p => p.dispose());
    add(groundUV(mergedTrails, 2.4), trailMaterial).name = 'zhandarka beach paths and shallows';

    const beachProps = add(buildBeachAndPicnic({ RAPIER, addCollider }), propMaterial);
    beachProps.castShadow = true;
    beachProps.name = 'zhandarka beach and picnic';
    landmarks.push({ label: 'Пляж Жандарка', position: new THREE.Vector3(-226, 0, -72) });
  }

  if (hasSchool && inRing(SCHOOL_CENTER, boundary)) {
    const schoolAsphaltParts = [
      flatShapeGeometry(SCHOOL_FORECOURT_POLYGON, 0.023),
      ribbonGeometry([
        { points: [[-547.8, -298.6], [-506.9, -318.0], [-511.5, -333.5]], width: 3.2 },
        { points: [[-532.0, -350.0], [-566.0, -334.0], [-582.0, -365.0]], width: 2.6 },
      ], 2.8, 0.023),
    ];
    const mergedSchoolAsphalt = mergeGeometries(schoolAsphaltParts);
    schoolAsphaltParts.forEach(p => p.dispose());
    add(groundUV(mergedSchoolAsphalt), lotAsphalt).name = 'school 111 asphalt yard';

    const turfMat = material('#4a7c47', { roughness: 0.92, side: THREE.DoubleSide, map: grainMap });
    const courtRedMat = material('#9e533e', { roughness: 0.90, side: THREE.DoubleSide, map: grainMap });
    add(groundUV(flatShapeGeometry(SCHOOL_SOCCER_PITCH, 0.022), 2.0), turfMat).name = 'school 111 soccer pitch';
    add(groundUV(flatShapeGeometry(SCHOOL_BASKETBALL_COURT, 0.022), 2.0), courtRedMat).name = 'school 111 basketball court';

    const schoolGeo = buildSchool111({ data, RAPIER, addCollider });
    if (schoolGeo) {
      const schoolMesh = add(schoolGeo, propMaterial);
      schoolMesh.castShadow = true;
      schoolMesh.name = 'school 111 territory';
      landmarks.push({ label: 'Школа №111', position: new THREE.Vector3(SCHOOL_CENTER[0], 0, SCHOOL_CENTER[1]) });
    }
  }

  if (hasUrlivska23 && inRing(STOREFRONTS_URLIVSKA23_CENTER, boundary)) {
    const storefrontAprons = [
      ribbonGeometry([
        { points: [[-801.5, -150.8], [-787.5, -145.6], [-766.5, -142.8]], width: 5.2 },
        { points: [[-774.2, -131.0], [-774.8, -105.0]], width: 4.4 },
        { points: [[-710.2, -164.8], [-684.0, -159.2]], width: 4.6 },
      ], 4.6, 0.023),
    ];
    const mergedAprons = mergeGeometries(storefrontAprons);
    storefrontAprons.forEach(p => p.dispose());
    add(groundUV(mergedAprons), apronPavement).name = 'urlivska storefront sidewalks';

    const shopGeo = buildStorefronts({ data, RAPIER, addCollider });
    if (shopGeo) {
      const shopMesh = add(shopGeo, propMaterial);
      shopMesh.castShadow = true;
      shopMesh.name = 'urlivska ground-floor storefronts';
      landmarks.push({ label: 'Вітрини на Урлівській', position: new THREE.Vector3(STOREFRONTS_URLIVSKA23_CENTER[0], 0, STOREFRONTS_URLIVSKA23_CENTER[1]) });
    }
  }

  if ((hasH12 || hasUrlivska23) && inRing([95, -215], boundary)) {
    const lotSurfaces = [
      flatShapeGeometry(H16_PARKING_POLYGON, 0.021),
      flatShapeGeometry(URLIVSKA38_PARKING_POLYGON, 0.021),
    ];
    const mergedLots = mergeGeometries(lotSurfaces);
    lotSurfaces.forEach(p => p.dispose());
    add(groundUV(mergedLots), lotAsphalt).name = 'fenced parking lots asphalt';

    const lotProps = buildParkingLots({ data, RAPIER, addCollider });
    if (lotProps) {
      const lotMesh = add(lotProps, propMaterial);
      lotMesh.castShadow = true;
      lotMesh.name = 'parking lot fences and booths';
      landmarks.push({ label: 'Стоянка на Григоренка', position: new THREE.Vector3(92, 0, -212) });
    }
  }

  if (hasZhandarka && inRing(DNIPROVA_SCRUB_CENTER, boundary)) {
    const dniprovaTrails = [
      { points: [[-182.8, -28.0], [-192.5, -26.5], [-203.2, -27.2], [-215.5, -31.8], [-208.4, -41.6]], width: 1.35 },
      { points: [[-203.2, -27.2], [-205.5, -40.5], [-206.8, -51.5]], width: 1.25 },
      { points: [[-193.5, -58.5], [-201.5, -56.2], [-206.8, -51.5]], width: 1.15 },
      { points: [[-203.2, -27.2], [-212.0, -12.5], [-222.5, 4.5], [-231.0, 21.5]], width: 1.20 },
    ];
    const scrubTrails = ribbonGeometry(dniprovaTrails, 1.25, 0.022);
    add(groundUV(scrubTrails, 2.4), trailMaterial).name = 'dniprova scrubland trails';

    const scrubGeo = buildDniprovaScrub({ data, RAPIER, addCollider });
    if (scrubGeo) {
      const scrubMesh = add(scrubGeo, propMaterial);
      scrubMesh.castShadow = true;
      scrubMesh.name = 'dniprova overgrown scrubland';
      landmarks.push({ label: 'Зарості на Дніпровій', position: new THREE.Vector3(DNIPROVA_SCRUB_CENTER[0], 0, DNIPROVA_SCRUB_CENTER[1]) });
    }
  }

  return { landmarks };
}
