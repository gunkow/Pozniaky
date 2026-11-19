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
export const NOVUS_CENTER = [56.7, -85.0];
export const POZNIAKY_SKY_CENTER = [170.2, -224.6];
export const USPENIE_CHURCH_CENTER = [-394.0, 105.5];
export const MCDONALDS_CENTER = [68.4, -524.8];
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

export const H12_ENTRANCE_EDGES = [15, 17, 19];
export const H12_ENTRANCE_ZONES = [
  [-100.5, -310.5],
  [-111.0, -297.1],
  [-132.7, -278.4],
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
  if (H12_ENTRANCE_ZONES.some(([ex, ez]) => Math.hypot(x - ex, z - ez) < 6.4)) return false;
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
    if (Math.hypot(x - (-104.42), z - (-310.06)) < 11.5) return;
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
  '2': [
    [0.14, 0.80, 0.34, 0.98],
    [0.34, 0.98, 0.72, 0.98],
    [0.72, 0.98, 0.88, 0.78],
    [0.88, 0.78, 0.84, 0.54],
    [0.84, 0.54, 0.14, 0.02],
    [0.14, 0.02, 0.90, 0.02],
  ],
  '3': [
    [0.14, 0.96, 0.76, 0.96],
    [0.76, 0.96, 0.88, 0.74],
    [0.88, 0.74, 0.72, 0.52],
    [0.34, 0.52, 0.74, 0.52],
    [0.74, 0.52, 0.90, 0.28],
    [0.90, 0.28, 0.76, 0.04],
    [0.76, 0.04, 0.14, 0.04],
  ],
  '0': [
    [0.18, 0.12, 0.18, 0.88],
    [0.82, 0.12, 0.82, 0.88],
    [0.18, 0.96, 0.82, 0.96],
    [0.18, 0.04, 0.82, 0.04],
  ],
  '5': [
    [0.86, 0.96, 0.18, 0.96],
    [0.18, 0.96, 0.18, 0.54],
    [0.18, 0.54, 0.76, 0.54],
    [0.76, 0.54, 0.88, 0.28],
    [0.88, 0.28, 0.72, 0.04],
    [0.72, 0.04, 0.14, 0.04],
  ],
  Б: [
    [0.14, 0.02, 0.14, 0.98],
    [0.14, 0.98, 0.84, 0.98],
    [0.14, 0.52, 0.78, 0.52],
    [0.78, 0.52, 0.88, 0.28],
    [0.88, 0.28, 0.78, 0.04],
    [0.14, 0.04, 0.78, 0.04],
  ],
  З: [
    [0.14, 0.96, 0.76, 0.96],
    [0.76, 0.96, 0.88, 0.74],
    [0.88, 0.74, 0.72, 0.52],
    [0.34, 0.52, 0.74, 0.52],
    [0.74, 0.52, 0.90, 0.28],
    [0.90, 0.28, 0.76, 0.04],
    [0.76, 0.04, 0.14, 0.04],
  ],
  N: [
    [0.14, 0.00, 0.14, 0.98],
    [0.14, 0.94, 0.86, 0.04],
    [0.86, 0.00, 0.86, 0.98],
  ],
  O: [
    [0.14, 0.12, 0.14, 0.88],
    [0.86, 0.12, 0.86, 0.88],
    [0.14, 0.96, 0.86, 0.96],
    [0.14, 0.04, 0.86, 0.04],
  ],
  V: [
    [0.08, 0.98, 0.50, 0.02],
    [0.92, 0.98, 0.50, 0.02],
  ],
  U: [
    [0.14, 0.98, 0.14, 0.14],
    [0.86, 0.98, 0.86, 0.14],
    [0.14, 0.04, 0.86, 0.04],
  ],
  S: [
    [0.84, 0.94, 0.22, 0.94],
    [0.22, 0.94, 0.14, 0.74],
    [0.14, 0.74, 0.86, 0.30],
    [0.86, 0.30, 0.78, 0.04],
    [0.78, 0.04, 0.14, 0.04],
  ],
  A: [
    [0.07, 0.00, 0.50, 1.00],
    [0.93, 0.00, 0.50, 1.00],
    [0.23, 0.36, 0.77, 0.36],
  ],
  R: [
    [0.14, 0.00, 0.14, 1.00],
    [0.14, 0.97, 0.72, 0.97],
    [0.72, 0.97, 0.89, 0.84],
    [0.89, 0.84, 0.89, 0.64],
    [0.89, 0.64, 0.72, 0.51],
    [0.14, 0.51, 0.72, 0.51],
    [0.44, 0.51, 0.90, 0.02],
  ],
  M: [
    [0.10, 0.00, 0.24, 0.98],
    [0.24, 0.98, 0.50, 0.36],
    [0.50, 0.36, 0.76, 0.98],
    [0.76, 0.98, 0.90, 0.00],
  ],
  Х: [
    [0.12, 0.02, 0.88, 0.98],
    [0.12, 0.98, 0.88, 0.02],
  ],
  І: [
    [0.50, 0.00, 0.50, 0.98],
  ],
};

function addWorldLabel(m, text, origin, yaw, centerY, spanW, height, zOffset, thickness, color, centerX = 0) {
  const chars = [...text];
  if (!chars.length) return;
  const slot = spanW / chars.length, gw = slot * 0.72;
  const local = makeBuilder();
  chars.forEach((ch, idx) => {
    if (ch === ' ') return;
    const left = centerX - spanW / 2 + idx * slot + (slot - gw) / 2;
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
  if (addCollider?.fenceBays) {
    const bayLen = len / bays;
    const yaw = Math.atan2(dx, dz);
    for (let i = 0; i < bays; i++) {
      const t0 = i / bays, t1 = (i + 1) / bays, tm = (t0 + t1) * 0.5;
      const midX = a[0] + dx * tm, midZ = a[1] + dz * tm;
      const mid = new THREE.Vector3(midX, 0, midZ);
      const collider = addCollider(rotatedCollider(RAPIER, 0.08, height / 2, bayLen / 2, [0, height / 2, 0], mid, yaw));
      addCollider.fenceBays.push({ x: midX, z: midZ, yaw, length: bayLen, height, postColor, wireColor, meshStyle, collider });
    }
    return;
  }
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

function rotatedCollider(RAPIER, hx, hy, hz, localPos, worldOrigin, yaw, pitch = 0, roll = 0) {
  const euler = new THREE.Euler(pitch, 0, roll, 'YXZ');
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
  const cYaw = Math.cos(yaw), sYaw = Math.sin(yaw);
  const toWorld = (lx, lz) => [origin.x + lx * cYaw + lz * sYaw, origin.z - lx * sYaw + lz * cYaw];
  if (addCollider?.fenceBays) {
    for (const [px, pz] of [[-halfW, -halfD], [halfW, -halfD], [halfW, halfD], [-halfW, halfD], [-halfW, -1.35], [-halfW, 1.35]]) {
      m.box(0.08, fenceH, 0.08, px, fenceH / 2, pz, fencePost);
    }
    addWorldFenceSpan(m, RAPIER, addCollider, toWorld(-halfW, -halfD), toWorld(halfW, -halfD), fenceH, fencePost, fenceWire, true);
    addWorldFenceSpan(m, RAPIER, addCollider, toWorld(halfW, -halfD), toWorld(halfW, halfD), fenceH, fencePost, fenceWire, true);
    addWorldFenceSpan(m, RAPIER, addCollider, toWorld(halfW, halfD), toWorld(-halfW, halfD), fenceH, fencePost, fenceWire, true);
    addWorldFenceSpan(m, RAPIER, addCollider, toWorld(-halfW, -halfD), toWorld(-halfW, -1.35), fenceH, fencePost, fenceWire, true);
    addWorldFenceSpan(m, RAPIER, addCollider, toWorld(-halfW, 1.35), toWorld(-halfW, halfD), fenceH, fencePost, fenceWire, true);
  } else {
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
  }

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
  if (!addCollider?.fenceBays) {
    addCollider(rotatedCollider(RAPIER, halfW, fenceH / 2, 0.07, [0, fenceH / 2, -halfD], origin, yaw));
    addCollider(rotatedCollider(RAPIER, halfW, fenceH / 2, 0.07, [0, fenceH / 2, halfD], origin, yaw));
    addCollider(rotatedCollider(RAPIER, 0.07, fenceH / 2, halfD, [halfW, fenceH / 2, 0], origin, yaw));
    addCollider(rotatedCollider(RAPIER, 0.07, fenceH / 2, (halfD - 1.35) / 2, [-halfW, fenceH / 2, -(halfD + 1.35) / 2], origin, yaw));
    addCollider(rotatedCollider(RAPIER, 0.07, fenceH / 2, (halfD - 1.35) / 2, [-halfW, fenceH / 2, (halfD + 1.35) / 2], origin, yaw));
  }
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

function makeSplitBrickTextures() {
  const size = 128;
  const diff = new Uint8Array(size * size * 4);
  const bump = new Uint8Array(size * size * 4);
  let seed = 48271;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const courses = 8;
  const courseH = size / courses;
  const cols = 3;
  const blockW = size / cols;

  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / courseH);
    const ly = y - row * courseH;
    const stagger = (row & 1) * (blockW * 0.5);
    for (let x = 0; x < size; x++) {
      const sx = (x + stagger) % size;
      const col = Math.floor(sx / blockW);
      const lx = sx - col * blockW;
      const mortar = ly < 2 || lx < 2;
      const blockHash = ((row * 37 + col * 17) % 11) - 5;
      const grain = (rand() - 0.5) * 20;
      const splitWave = Math.sin(x * 0.42 + row * 1.9) * 5 + Math.cos(y * 0.55 + col * 2.3) * 4;
      const i = (y * size + x) * 4;
      if (mortar) {
        diff[i] = 82;
        diff[i + 1] = 77;
        diff[i + 2] = 67;
        diff[i + 3] = 255;
        bump[i] = bump[i + 1] = bump[i + 2] = 68;
        bump[i + 3] = 255;
      } else {
        const base = 134 + blockHash * 2.2 + grain + splitWave;
        diff[i] = Math.max(92, Math.min(182, Math.round(base * 1.03)));
        diff[i + 1] = Math.max(88, Math.min(176, Math.round(base * 0.99)));
        diff[i + 2] = Math.max(76, Math.min(158, Math.round(base * 0.87)));
        diff[i + 3] = 255;
        const bh = Math.max(150, Math.min(248, Math.round(202 + grain * 1.4 + splitWave * 1.6)));
        bump[i] = bump[i + 1] = bump[i + 2] = bh;
        bump[i + 3] = 255;
      }
    }
  }
  const map = new THREE.DataTexture(diff, size, size);
  const bumpMap = new THREE.DataTexture(bump, size, size);
  for (const tex of [map, bumpMap]) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
  }
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, bumpMap };
}

function makeCorrugatedRoofTexture() {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const wave = Math.sin((x / size) * Math.PI * 16);
    const shade = 1 + wave * 0.16;
    const i = (y * size + x) * 4;
    data[i] = Math.min(255, Math.round(145 * shade));
    data[i + 1] = Math.min(255, Math.round(69 * shade));
    data[i + 2] = Math.min(255, Math.round(54 * shade));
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

function scaleBoxUVs(geometry, w, h, d, repeatU = 1.2, repeatV = 0.8) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  if (g !== geometry) geometry.dispose();
  const uv = g.getAttribute('uv');
  const faceScales = [
    [d / repeatU, h / repeatV], // +X
    [d / repeatU, h / repeatV], // -X
    [w / repeatU, d / repeatU], // +Y
    [w / repeatU, d / repeatU], // -Y
    [w / repeatU, h / repeatV], // +Z
    [w / repeatU, h / repeatV], // -Z
  ];
  for (let i = 0; i < uv.count; i++) {
    const [su, sv] = faceScales[Math.floor(i / 6)] || [1, 1];
    uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  }
  return g;
}

function buildWedgeGeometry(x0, x1, y0, y1, z0, z1, repeatU = 1.2, repeatV = 0.8) {
  const pos = [];
  const uvs = [];
  const pushTri = (a, b, c, ua, ub, uc) => {
    pos.push(...a, ...b, ...c);
    uvs.push(...ua, ...ub, ...uc);
  };
  const pushQuad = (a, b, c, d, ua, ub, uc, ud) => {
    pushTri(a, b, c, ua, ub, uc);
    pushTri(a, c, d, ua, uc, ud);
  };
  // Front (+Z) & Back (-Z)
  pushQuad(
    [x0, 0, z1], [x1, 0, z1], [x1, y1, z1], [x0, y0, z1],
    [x0 / repeatU, 0], [x1 / repeatU, 0], [x1 / repeatU, y1 / repeatV], [x0 / repeatU, y0 / repeatV],
  );
  pushQuad(
    [x1, 0, z0], [x0, 0, z0], [x0, y0, z0], [x1, y1, z0],
    [x1 / repeatU, 0], [x0 / repeatU, 0], [x0 / repeatU, y0 / repeatV], [x1 / repeatU, y1 / repeatV],
  );
  // Left (-X) & Right (+X)
  pushQuad(
    [x0, 0, z0], [x0, 0, z1], [x0, y0, z1], [x0, y0, z0],
    [z0 / repeatU, 0], [z1 / repeatU, 0], [z1 / repeatU, y0 / repeatV], [z0 / repeatU, y0 / repeatV],
  );
  pushQuad(
    [x1, 0, z1], [x1, 0, z0], [x1, y1, z0], [x1, y1, z1],
    [z1 / repeatU, 0], [z0 / repeatU, 0], [z0 / repeatU, y1 / repeatV], [z1 / repeatU, y1 / repeatV],
  );
  // Top (sloped) & Bottom
  pushQuad(
    [x0, y0, z1], [x1, y1, z1], [x1, y1, z0], [x0, y0, z0],
    [x0 / repeatU, z1 / repeatU], [x1 / repeatU, z1 / repeatU], [x1 / repeatU, z0 / repeatU], [x0 / repeatU, z0 / repeatU],
  );
  pushQuad(
    [x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1],
    [x0 / repeatU, z0 / repeatU], [x1 / repeatU, z0 / repeatU], [x1 / repeatU, z1 / repeatU], [x0 / repeatU, z1 / repeatU],
  );
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  return g;
}

function buildHryhorenka12Entrances({ data, RAPIER, addCollider }) {
  const h12 = (data.buildings || []).find(b => b.id === 'way/336648844');
  if (!h12 || !h12.points?.length) return null;

  const m = makeBuilder();
  const masonryParts = [];
  const roofParts = [];
  const plaqueSpecs = [];

  const soffitWood = '#c7ab8c';
  const soffitRib = '#b39576';
  const fascia = '#4d3f38';
  const darkWall = '#473c36';
  const doorDark = '#2d2420';
  const doorTrim = '#463a33';
  const granite = '#393d41';
  const riser = '#a6a197';
  const concrete = '#959187';
  const apron = '#aba79d';
  const steel = '#b9c0c4';
  const steelPost = '#8e969b';
  const pvcWhite = '#eceae2';
  const glassDark = '#49616b';
  const glassWarm = '#e4c788';
  const blueSign = '#1d5ea8';
  const whiteSign = '#f2f1eb';

  for (let idx = 0; idx < H12_ENTRANCE_EDGES.length; idx++) {
    const edgeIdx = H12_ENTRANCE_EDGES[idx];
    const entranceNum = idx + 1;
    const pA = h12.points[edgeIdx];
    const pB = h12.points[(edgeIdx + 1) % h12.points.length];
    if (!pA || !pB) continue;

    const [nx, nz] = outsideEdgeNormal(h12.points, pA, pB);
    const yaw = Math.atan2(nx, nz);
    const origin = new THREE.Vector3((pA[0] + pB[0]) / 2, 0, (pA[1] + pB[1]) / 2);
    const worldMat = new THREE.Matrix4().makeRotationY(yaw).setPosition(origin);

    const addMasonryBox = (w, h, d, x, y, z) => {
      const g = scaleBoxUVs(new THREE.BoxGeometry(w, h, d), w, h, d);
      g.translate(x, y, z);
      g.applyMatrix4(worldMat);
      masonryParts.push(g);
    };
    const addMasonryWedge = (x0, x1, y0, y1, z0, z1) => {
      const g = buildWedgeGeometry(x0, x1, y0, y1, z0, z1);
      g.applyMatrix4(worldMat);
      masonryParts.push(g);
    };

    // 1. Rusticated grey-taupe split-face masonry piers, front block, landing skirt, and ramp wall.
    addMasonryBox(0.68, 3.00, 0.72, -4.31, 1.50, 1.80); // Left outer pier
    addMasonryBox(1.84, 3.00, 2.08, -1.63, 1.50, 1.12); // Front masonry block (with window & address plaque)
    addMasonryBox(0.58, 3.00, 0.66, 2.49, 1.50, 1.83);  // Right vestibule pier
    addMasonryBox(0.28, 0.94, 1.38, 2.34, 0.47, 0.84);  // Right landing side masonry cheek
    addMasonryBox(0.46, 0.94, 0.28, 2.17, 0.47, 2.04);  // Landing front-right corner masonry
    addMasonryBox(0.58, 0.92, 1.20, 2.23, 0.46, 2.25);  // Upper ramp landing masonry block
    addMasonryWedge(2.50, 5.05, 0.93, 0.04, 1.65, 2.85); // Sloped wheelchair ramp retaining wall

    // 2. Corrugated terracotta canopy roof covering the full porch width.
    const roofGeo = scaleBoxUVs(new THREE.BoxGeometry(7.76, 0.08, 2.66), 7.76, 0.08, 2.66, 0.85, 0.85);
    const roofMat4 = new THREE.Matrix4().makeRotationX(0.105).setPosition(-0.94, 3.24, 1.28);
    roofGeo.applyMatrix4(roofMat4);
    roofGeo.applyMatrix4(worldMat);
    roofParts.push(roofGeo);

    // 3. Porch architectural details (soffit, stairs, railings, ramp deck, doors, windows, planters, signage).
    const local = makeBuilder();

    // Sidewalk concrete apron
    local.box(10.3, 0.05, 3.85, 0.15, 0.025, 1.92, apron);

    // Warm wood-slatted canopy soffit & dark gutter fascia
    local.box(7.64, 0.07, 2.56, -0.94, 3.06, 1.26, soffitWood, 0.105, 0, 0);
    for (let sx = -4.55; sx <= 2.7; sx += 0.6) {
      local.box(0.03, 0.02, 2.50, sx, 3.02, 1.26, soffitRib, 0.105, 0, 0);
    }
    local.box(7.78, 0.10, 0.07, -0.94, 3.13, 2.54, fascia);
    local.box(0.07, 0.10, 2.62, -4.80, 3.24, 1.28, fascia, 0.105, 0, 0);
    local.box(0.07, 0.10, 2.62, 2.92, 3.24, 1.28, fascia, 0.105, 0, 0);

    // Left covered side passage / alcove + side staircase & tubular handrails
    local.box(1.46, 0.08, 2.08, -3.26, 0.07, 1.08, concrete);
    local.box(1.46, 2.96, 0.14, -3.26, 1.52, 0.11, darkWall);
    const sideSteps = 5;
    for (let s = 0; s < sideSteps; s++) {
      const sy = 0.08 + s * 0.15;
      const sz = 2.58 - s * 0.21;
      local.box(1.36, 0.15, 0.24, -3.26, sy, sz, concrete);
    }
    for (const sx of [-3.91, -2.61]) {
      local.cyl(0.024, 0.024, 0.90, 6, sx, 0.48, 2.68, steelPost);
      local.cyl(0.024, 0.024, 0.90, 6, sx, 0.85, 2.16, steelPost);
      local.cyl(0.024, 0.024, 0.90, 6, sx, 1.22, 1.66, steelPost);
      local.bar3([sx, 0.92, 2.68], [sx, 1.66, 1.66], 0.036, 0.036, steel);
      local.bar3([sx, 0.64, 2.68], [sx, 1.38, 1.66], 0.024, 0.024, steel);
    }

    // Front masonry block narrow vertical PVC window & white sill
    local.box(0.60, 1.30, 0.07, -1.68, 1.84, 2.16, pvcWhite);
    local.box(0.42, 1.12, 0.09, -1.68, 1.84, 2.16, glassDark);
    local.box(0.66, 0.07, 0.14, -1.68, 1.18, 2.20, pvcWhite);

    // Blue-and-white Kyiv address plaque on the front masonry wall
    local.box(0.46, 0.54, 0.04, -0.98, 2.46, 2.17, whiteSign);
    local.box(0.40, 0.48, 0.045, -0.98, 2.46, 2.175, blueSign);
    local.box(0.36, 0.09, 0.05, -0.98, 2.63, 2.178, whiteSign);

    // Recessed entrance vestibule: raised tiled landing + dark masonry back wall
    local.box(3.16, 0.88, 2.12, 0.87, 0.44, 1.18, '#6f6b61');
    local.box(3.20, 0.08, 2.14, 0.87, 0.92, 1.18, granite);
    local.box(2.94, 2.14, 0.14, 0.75, 1.98, 0.14, darkWall);

    // Main double metal entrance door with handle, intercom, glass slit, and posted notices
    local.box(1.56, 2.10, 0.08, 0.35, 2.01, 0.22, doorTrim);
    local.box(1.42, 1.98, 0.09, 0.35, 1.98, 0.23, doorDark);
    local.box(0.05, 1.96, 0.11, 0.56, 1.98, 0.24, doorTrim); // vertical leaf seam
    local.box(0.04, 0.38, 0.06, 0.49, 1.98, 0.30, steel);    // pull handle
    local.box(0.16, 0.42, 0.03, 0.10, 2.14, 0.28, glassDark); // door vision slit
    local.box(0.14, 0.20, 0.03, 0.10, 1.84, 0.28, pvcWhite); // posted notice sheet
    local.box(0.16, 0.22, 0.03, 0.78, 1.96, 0.28, pvcWhite); // second notice sheet
    local.box(0.11, 0.22, 0.05, -0.49, 2.12, 0.24, steelPost); // intercom keypad
    local.box(0.03, 0.03, 0.06, -0.49, 2.19, 0.25, '#46d872');

    // Secondary service / concierge door on the right inside vestibule
    local.box(0.90, 1.98, 0.08, 1.62, 1.95, 0.22, doorTrim);
    local.box(0.78, 1.86, 0.09, 1.62, 1.92, 0.23, '#382f2b');
    local.box(0.56, 0.32, 0.04, 1.62, 2.66, 0.26, glassWarm);

    // Side bulletin board on left vestibule wall + warm ceiling lamp + potted plant
    local.box(0.04, 0.86, 1.10, -0.69, 1.88, 1.12, pvcWhite);
    local.box(0.05, 0.30, 0.34, -0.68, 2.04, 0.92, '#ead680');
    local.box(0.05, 0.34, 0.32, -0.68, 1.76, 1.32, '#86b8dc');
    local.box(0.52, 0.05, 0.52, 0.75, 2.98, 1.05, '#fff0c7');
    local.cyl(0.18, 0.14, 0.36, 8, 1.96, 1.14, 1.80, '#c8c0b2');
    local.orb(0.24, 1.0, 1.35, 1.0, 1.96, 1.56, 1.80, '#4f7d42');
    local.orb(0.18, 1.2, 0.95, 1.1, 1.86, 1.72, 1.76, '#629452');

    // Entrance number badge above the main door
    local.box(0.32, 0.32, 0.04, 0.35, 2.86, 0.26, whiteSign);
    local.box(0.27, 0.27, 0.045, 0.35, 2.86, 0.265, blueSign);

    // Main front stairs (6 dark granite treads + light risers)
    const frontSteps = 6;
    for (let s = 0; s < frontSteps; s++) {
      const yTop = 0.96 - (s + 1) * (0.96 / frontSteps);
      const zCenter = 2.35 + s * 0.22;
      local.box(2.60, yTop + 0.14, 0.22, 0.64, (yTop + 0.14) / 2, zCenter, riser);
      local.box(2.64, 0.045, 0.24, 0.64, yTop + 0.14, zCenter + 0.01, granite);
    }

    // Stainless steel tubular handrails on both sides of the main stairs
    for (const sx of [-0.62, 1.90]) {
      local.cyl(0.025, 0.025, 0.94, 6, sx, 0.47, 3.56, steelPost);
      local.cyl(0.025, 0.025, 0.94, 6, sx, 0.94, 2.90, steelPost);
      local.cyl(0.025, 0.025, 0.94, 6, sx, 1.42, 2.25, steelPost);
      local.bar3([sx, 0.93, 3.56], [sx, 1.88, 2.25], 0.038, 0.038, steel);
      local.bar3([sx, 0.62, 3.56], [sx, 1.57, 2.25], 0.024, 0.024, steel);
    }

    // Corner flower planters at bottom of front stairs
    local.box(0.46, 0.22, 0.32, -0.96, 0.11, 3.36, pvcWhite);
    local.box(0.38, 0.04, 0.24, -0.96, 0.22, 3.36, '#4d3e31');
    local.cyl(0.17, 0.15, 0.26, 8, 2.12, 0.13, 3.46, pvcWhite);
    local.cyl(0.14, 0.14, 0.03, 8, 2.12, 0.26, 3.46, '#4d3e31');

    // Right wheelchair ramp upper pad & sloped deck
    local.box(0.62, 0.08, 1.24, 2.23, 0.92, 2.25, granite);
    local.bar3([2.50, 0.935, 2.25], [5.05, 0.045, 2.25], 1.24, 0.08, granite);
    local.bar3([2.50, 0.955, 1.66], [5.05, 0.065, 1.66], 0.07, 0.07, concrete);
    local.bar3([2.50, 0.955, 2.84], [5.05, 0.065, 2.84], 0.07, 0.07, concrete);

    // Multi-bar stainless steel railings along the wheelchair ramp and landing
    const rampY = rx => (rx <= 2.50 ? 0.96 : 0.96 - ((rx - 2.50) / 2.55) * 0.91);
    for (const [rz, startX] of [[2.81, 1.94], [1.69, 2.78]]) {
      for (const px of [startX, 2.50, 3.35, 4.20, 5.02]) {
        if (px < startX - 0.01) continue;
        const py = rampY(px);
        local.cyl(0.024, 0.024, 0.96, 6, px, py + 0.48, rz, steelPost);
      }
      if (startX < 2.50) {
        for (const barH of [0.32, 0.53, 0.74, 0.95]) {
          local.bar3([startX, 0.96 + barH, rz], [2.50, 0.96 + barH, rz], barH > 0.9 ? 0.036 : 0.02, barH > 0.9 ? 0.036 : 0.02, steel);
        }
      }
      for (const barH of [0.32, 0.53, 0.74, 0.95]) {
        local.bar3([2.50, 0.96 + barH, rz], [5.02, 0.05 + barH, rz], barH > 0.9 ? 0.036 : 0.02, barH > 0.9 ? 0.036 : 0.02, steel);
      }
    }

    const built = local.build(worldMat);
    if (built) m.parts.push(built);

    // Crisp 3D vector numbers for house number ("12") and entrance number ("1", "2", "3")
    addWorldLabel(m, '12', origin, yaw, 2.41, 0.28, 0.22, 2.205, 0.028, whiteSign, -0.98);
    addWorldLabel(m, String(entranceNum), origin, yaw, 2.86, 0.16, 0.18, 0.292, 0.022, whiteSign, 0.35);

    plaqueSpecs.push({ origin, yaw, entranceNum });

    // Physical colliders so the player can walk up the stairs/ramp, stand on the landing, and climb the roof
    addCollider(rotatedCollider(RAPIER, 0.34, 1.50, 0.36, [-4.31, 1.50, 1.80], origin, yaw)); // Left pier
    addCollider(rotatedCollider(RAPIER, 0.92, 1.50, 1.04, [-1.63, 1.50, 1.12], origin, yaw)); // Front masonry block
    addCollider(rotatedCollider(RAPIER, 0.29, 1.50, 0.33, [2.49, 1.50, 1.83], origin, yaw));  // Right pier
    addCollider(rotatedCollider(RAPIER, 1.60, 0.48, 1.07, [0.87, 0.48, 1.18], origin, yaw));  // Main landing deck
    addCollider(rotatedCollider(RAPIER, 0.29, 0.48, 0.62, [2.23, 0.48, 2.25], origin, yaw));  // Upper ramp landing

    // Front stairs sloped collider (tilted downward along +Z)
    const stairRise = 0.96;
    const stairRun = 1.32;
    const stairPitch = Math.atan2(stairRise, stairRun);
    const stairHyp = Math.hypot(stairRise, stairRun);
    const stairThick = 0.24;
    addCollider(rotatedCollider(
      RAPIER, 1.32, stairThick / 2, stairHyp / 2,
      [0.64, stairRise / 2 - (stairThick / 2) * Math.cos(stairPitch), 2.24 + stairRun / 2],
      origin, yaw, stairPitch,
    ));

    // Side alcove stairs sloped collider
    const sideRise = 0.78;
    const sideRun = 0.98;
    const sidePitch = Math.atan2(sideRise, sideRun);
    const sideHyp = Math.hypot(sideRise, sideRun);
    addCollider(rotatedCollider(
      RAPIER, 0.68, 0.11, sideHyp / 2,
      [-3.26, sideRise / 2 - 0.11 * Math.cos(sidePitch), 1.70 + sideRun / 2],
      origin, yaw, sidePitch,
    ));

    // Wheelchair ramp sloped collider (tilted downward along +X)
    const rampRise = 0.91;
    const rampRun = 2.55;
    const rampRoll = -Math.atan2(rampRise, rampRun);
    const rampHyp = Math.hypot(rampRise, rampRun);
    const rampThick = 0.24;
    addCollider(rotatedCollider(
      RAPIER, rampHyp / 2, rampThick / 2, 0.62,
      [2.50 + rampRun / 2, 0.05 + rampRise / 2 - (rampThick / 2) * Math.cos(rampRoll), 2.25],
      origin, yaw, 0, rampRoll,
    ));

    // Canopy roof collider (sloped +Z)
    addCollider(rotatedCollider(RAPIER, 3.88, 0.11, 1.33, [-0.94, 3.16, 1.28], origin, yaw, 0.105));
  }

  const propGeo = m.build();
  const masonryGeo = masonryParts.length ? mergeGeometries(masonryParts) : null;
  masonryParts.forEach(p => p.dispose());
  const roofGeo = roofParts.length ? mergeGeometries(roofParts) : null;
  roofParts.forEach(p => p.dispose());

  return { propGeo, masonryGeo, roofGeo, plaqueSpecs };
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

export function isPrivateSectorHouse(b) {
  if (!b || b.priority !== 1 || !(b.height > 1.8 && b.height <= 3.5) || !b.points?.length) return false;
  if (['garage', 'service', 'kiosk', 'retail', 'shop', 'commercial', 'roof', 'industrial'].includes(b.building)) return false;
  if (b.building === 'house') return true;
  if (b.address && /Дніпрова|Бойка|Зовнішня|Батурин/.test(b.address)) return true;
  if (b.building === 'yes') {
    const cx = b.points.reduce((s, p) => s + p[0], 0) / b.points.length;
    const cz = b.points.reduce((s, p) => s + p[1], 0) / b.points.length;
    return cx >= -340 && cx <= -120 && cz >= -700 && cz <= -120;
  }
  return false;
}

function addOrthodoxCupola(m, x, baseY, z, drumR, drumH, domeR, domeCol = '#1d78c2', goldCol = '#e8be3a', drumCol = '#e8e3d8') {
  m.cyl(drumR, drumR * 1.05, drumH, 8, x, baseY + drumH / 2, z, drumCol);
  m.cyl(drumR * 1.12, drumR * 1.04, 0.18, 8, x, baseY + drumH + 0.06, z, '#f2eee4');
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    m.box(0.22, drumH * 0.56, 0.08, x + Math.sin(a) * drumR * 0.96, baseY + drumH * 0.52, z + Math.cos(a) * drumR * 0.96, '#395c78', 0, a, 0);
  }
  const domeCenterY = baseY + drumH + domeR * 0.78;
  m.orb(domeR, 1.0, 1.18, 1.0, x, domeCenterY, z, domeCol);
  const spireBase = domeCenterY + domeR * 1.05;
  m.cyl(0.05, 0.22, domeR * 0.75, 6, x, spireBase + domeR * 0.35, z, goldCol);
  const crossY = spireBase + domeR * 0.75 + 0.55;
  m.cyl(0.032, 0.04, 1.15, 6, x, crossY, z, goldCol);
  m.box(0.56, 0.065, 0.065, x, crossY + 0.14, z, goldCol);
  m.box(0.32, 0.05, 0.05, x, crossY + 0.36, z, goldCol);
  m.box(0.34, 0.048, 0.048, x, crossY - 0.14, z, goldCol, 0, 0, 0.28);
}

function addParcelLocker(local, { id, address, origin, yaw, offsetX = 0, RAPIER, addCollider, parcelLockers }) {
  local.box(3.4, 2.25, 0.62, offsetX, 1.125, 0.44, '#d63329');
  local.box(3.15, 1.85, 0.06, offsetX, 1.10, 0.76, '#f2f2ee');
  local.box(3.25, 0.24, 0.08, offsetX, 2.12, 0.76, '#d63329');
  // Dark open cavity behind cursed cell #12
  local.box(0.58, 0.36, 0.08, offsetX, 1.24, 0.77, '#1b110d');
  addCollider(rotatedCollider(RAPIER, 1.75, 1.15, 0.35, [offsetX, 1.15, 0.44], origin, yaw));
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  parcelLockers.push({
    id,
    address: address || id,
    x: origin.x + offsetX * cy + 0.80 * sy,
    y: 1.24,
    z: origin.z - offsetX * sy + 0.80 * cy,
    nx: sy,
    nz: cy,
    yaw,
  });
}

function buildCommercialAndSacredLandmarks({ data, RAPIER, addCollider, parcelLockers = [] }) {
  const m = makeBuilder();
  const byId = new Map((data.buildings || []).map(b => [b.id, b]));
  let built = 0;

  // 1. ТРЦ «Pozniaky Sky» / VARUS (way/395670166, проспект Петра Григоренка 7, h=6.2)
  const sky = byId.get('way/395670166');
  if (sky?.points?.length >= 4) {
    built++;
    const concreteBase = '#7d8184', graphite = '#2b3136', yellow = '#e4b62b';
    const glassCool = '#6a8994', glassWarm = '#edd28e', frame = '#d6d4cc';
    for (let i = 0; i < sky.points.length; i++) {
      const a = sky.points[i], b = sky.points[(i + 1) % sky.points.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 12) continue;
      const [nx, nz] = outsideEdgeNormal(sky.points, a, b);
      const yaw = Math.atan2(nx, nz);
      const origin = new THREE.Vector3((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2);
      const local = makeBuilder();
      local.box(len, 0.95, 0.14, 0, 0.475, 0.07, concreteBase);
      local.box(len, 0.24, 0.22, 0, 6.08, 0.11, graphite);
      const bays = Math.max(2, Math.floor(len / 5.2));
      const bayW = len / bays;
      for (let k = 0; k < bays; k++) {
        const bx = -len / 2 + (k + 0.5) * bayW;
        const hplCol = (k + i) % 3 === 1 ? yellow : graphite;
        local.box(bayW - 0.14, 2.05, 0.16, bx, 4.92, 0.08, hplCol);
        local.box(bayW - 0.55, 2.75, 0.10, bx, 2.40, 0.06, k % 2 === 0 ? glassCool : glassWarm);
        local.box(0.14, 5.95, 0.20, bx - bayW / 2, 2.98, 0.10, graphite);
      }
      if (i === 6 || i === 0) {
        const portalW = i === 6 ? 12.5 : 8.5;
        local.box(portalW, 4.25, 0.30, 0, 2.125, 0.18, graphite);
        local.box(portalW + 0.8, 0.28, 2.4, 0, 3.85, 1.25, graphite);
        local.box(portalW - 1.2, 3.10, 0.12, 0, 1.62, 0.32, glassWarm);
        local.box(portalW - 1.0, 0.16, 0.14, 0, 3.22, 0.32, frame);
        local.box(6.4, 0.88, 0.18, 0, 4.82, 0.24, graphite);
        addCollider(rotatedCollider(RAPIER, (portalW + 0.8) / 2, 0.14, 1.2, [0, 3.85, 1.25], origin, yaw));
        if (i === 6 && len >= 28) {
          addParcelLocker(local, { id: sky.id, address: sky.address, origin, yaw, offsetX: 10.5, RAPIER, addCollider, parcelLockers });
        }
      }
      const mesh = local.build(new THREE.Matrix4().makeRotationY(yaw).setPosition(origin));
      if (mesh) m.parts.push(mesh);
      if (i === 6 || i === 0) {
        addWorldLabel(m, 'VARUS', origin, yaw, 4.82, 4.6, 0.62, 0.36, 0.055, yellow);
      }
    }
  }

  // 2. ТЦ «NOVUS» x3 (way/336650215 Григоренка 18, way/336650156 Тальнівська 2, way/461937211 Урлівська 4)
  for (const [id, entranceEdge] of [['way/336650215', 0], ['way/336650156', 0], ['way/461937211', 7]]) {
    const nv = byId.get(id);
    if (!nv?.points?.length) continue;
    built++;
    const anth = '#2e3336', novusGreen = '#58a832', glassCool = '#6e8c96', glassWarm = '#eed493', white = '#f4f4ef';
    const h = nv.height || 8;
    const fasciaH = h > 5 ? 1.35 : 0.72;
    const winH = h > 5 ? 3.15 : 1.95;
    const winY = h > 5 ? 1.75 : 1.12;
    const canopyY = h > 5 ? 3.85 : 2.85;
    const signY = h > 5 ? h - 0.72 : h - 0.38;
    const signH = h > 5 ? 0.85 : 0.42;
    for (let i = 0; i < nv.points.length; i++) {
      const a = nv.points[i], b = nv.points[(i + 1) % nv.points.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 10) continue;
      const [nx, nz] = outsideEdgeNormal(nv.points, a, b);
      const yaw = Math.atan2(nx, nz);
      const origin = new THREE.Vector3((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2);
      const local = makeBuilder();
      local.box(len, h, 0.12, 0, h / 2, 0.06, anth);
      local.box(len + 0.16, fasciaH, 0.20, 0, h - fasciaH / 2 - 0.04, 0.10, novusGreen);
      const bays = Math.max(2, Math.floor(len / 8));
      const bayW = len / bays;
      for (let k = 0; k < bays; k++) {
        const bx = -len / 2 + (k + 0.5) * bayW;
        local.box(0.28, Math.max(0.5, h - fasciaH), 0.20, bx - bayW / 2, (h - fasciaH) / 2, 0.10, k % 2 === 0 ? novusGreen : '#43494d');
        local.box(bayW - 0.8, winH, 0.10, bx, winY, 0.10, k % 2 === 0 ? glassWarm : glassCool);
      }
      if (i === entranceEdge) {
        const canW = Math.min(len * 0.65, 14.5);
        local.box(canW, 0.24, 2.8, 0, canopyY, 1.4, anth);
        local.box(canW + 0.2, 0.12, 2.85, 0, canopyY + 0.16, 1.4, novusGreen);
        local.box(Math.min(canW * 0.7, 8.8), Math.min(winH + 0.1, h - 0.85), 0.16, 0, winY - 0.05, 0.18, glassWarm);
        local.box(0.10, Math.min(winH + 0.1, h - 0.85), 0.20, 0, winY - 0.05, 0.20, white);
        addCollider(rotatedCollider(RAPIER, canW / 2, 0.14, 1.4, [0, canopyY, 1.4], origin, yaw));
        if (len >= 24 && h >= 2.6) {
          // Nova Poshta parcel locker (поштомат) right beside the main hypermarket entrance canopy
          addParcelLocker(local, { id, address: nv.address, origin, yaw, offsetX: 9.8, RAPIER, addCollider, parcelLockers });
        }
      }
      const mesh = local.build(new THREE.Matrix4().makeRotationY(yaw).setPosition(origin));
      if (mesh) m.parts.push(mesh);
      if (i === entranceEdge || len > 55) {
        addWorldLabel(m, 'NOVUS', origin, yaw, signY, h > 5 ? 7.6 : 4.2, signH, 0.26, h > 5 ? 0.08 : 0.045, white);
      }
    }
  }

  // 2b. McDonald's (way/1373559951, проспект Петра Григоренка 1-Г, h=3.1)
  const mcd = byId.get('way/1373559951');
  if (mcd?.points?.length >= 4) {
    built++;
    const anth = '#3c3e40', woodFascia = '#9c7d5d', woodRib = '#7d5a3b';
    const glassCool = '#6e8c96', glassWarm = '#eed493', archesGold = '#f3ba22';
    const mh = mcd.height || 3.1;
    for (let i = 0; i < mcd.points.length; i++) {
      const a = mcd.points[i], b = mcd.points[(i + 1) % mcd.points.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 6) continue;
      const [nx, nz] = outsideEdgeNormal(mcd.points, a, b);
      const yaw = Math.atan2(nx, nz);
      const origin = new THREE.Vector3((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2);
      const local = makeBuilder();
      local.box(len, mh, 0.12, 0, mh / 2, 0.06, anth);
      local.box(len + 0.18, 0.78, 0.18, 0, mh - 0.39, 0.10, woodFascia);
      const slats = Math.max(4, Math.floor(len / 1.4));
      for (let s = 0; s < slats; s++) {
        local.box(0.08, 0.76, 0.20, -len / 2 + (s + 0.5) * (len / slats), mh - 0.39, 0.11, woodRib);
      }
      const bays = Math.max(2, Math.floor(len / 4.2));
      const bayW = len / bays;
      for (let k = 0; k < bays; k++) {
        const bx = -len / 2 + (k + 0.5) * bayW;
        local.box(bayW - 0.5, 1.95, 0.10, bx, 1.15, 0.10, k % 2 === 0 ? glassWarm : glassCool);
      }
      if (i === 2) {
        local.box(5.6, 0.18, 2.1, 0, 2.72, 1.05, anth);
        addCollider(rotatedCollider(RAPIER, 2.8, 0.09, 1.05, [0, 2.72, 1.05], origin, yaw));
      } else if (i === 3 && len >= 10) {
        addParcelLocker(local, { id: mcd.id, address: mcd.address, origin, yaw, offsetX: 0, RAPIER, addCollider, parcelLockers });
      }
      const mesh = local.build(new THREE.Matrix4().makeRotationY(yaw).setPosition(origin));
      if (mesh) m.parts.push(mesh);
      if (i === 2 || i === 1) {
        addWorldLabel(m, 'M', origin, yaw, mh - 0.38, 0.95, 0.56, 0.26, 0.06, archesGold);
      }
    }
  }

  // 2c. Neighborhood courtyard & streetfront Nova Poshta parcel lockers across residential blocks
  for (const [id, edgeIdx, offsetX] of [
    ['way/336648844', 5, 4.2],  // проспект Петра Григоренка 12 (двір біля старту)
    ['way/232368491', 1, 5.2],  // Урлівська вулиця 38-А (північний захід за Жандаркою)
    ['way/614813588', 0, 5.2],  // вулиця Анни Ахматової 33 (OSM Нова Пошта 7010)
    ['way/149100811', 0, 5.2],  // вулиця Анни Ахматової 32/18 (південний захід)
  ]) {
    const b = byId.get(id);
    const a = b?.points?.[edgeIdx], c = b?.points?.[(edgeIdx + 1) % (b?.points?.length || 1)];
    if (!a || !c || Math.hypot(c[0] - a[0], c[1] - a[1]) < 10) continue;
    built++;
    const [nx, nz] = outsideEdgeNormal(b.points, a, c);
    const yaw = Math.atan2(nx, nz);
    const origin = new THREE.Vector3((a[0] + c[0]) / 2, 0, (a[1] + c[1]) / 2);
    const local = makeBuilder();
    addParcelLocker(local, { id, address: b.address, origin, yaw, offsetX, RAPIER, addCollider, parcelLockers });
    const mesh = local.build(new THREE.Matrix4().makeRotationY(yaw).setPosition(origin));
    if (mesh) m.parts.push(mesh);
  }

  // 3. Храм Успіння Пресвятої Богородиці (way/404717687, Тальнівська 4, h=18.6)
  const uspenie = byId.get('way/404717687');
  if (uspenie?.points?.length >= 4) {
    built++;
    const wallCream = '#e4e0d6', trimWhite = '#f3efe6', archGold = '#e0be58', winBlue = '#486b86';
    const roofSlate = '#2d4a66', domeBlue = '#1d78c2', gold = '#e8be3a';
    const cx = uspenie.points.reduce((s, p) => s + p[0], 0) / uspenie.points.length;
    const cz = uspenie.points.reduce((s, p) => s + p[1], 0) / uspenie.points.length;
    const h = uspenie.height || 18.6;
    for (let i = 0; i < uspenie.points.length; i++) {
      const a = uspenie.points[i], b = uspenie.points[(i + 1) % uspenie.points.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 4) continue;
      const [nx, nz] = outsideEdgeNormal(uspenie.points, a, b);
      const yaw = Math.atan2(nx, nz);
      const origin = new THREE.Vector3((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2);
      const local = makeBuilder();
      local.box(len, h, 0.14, 0, h / 2, 0.07, wallCream);
      local.box(len + 0.3, 0.45, 0.34, 0, h - 0.22, 0.14, trimWhite);
      local.box(len + 0.16, 1.15, 0.22, 0, 0.575, 0.11, '#b5b0a4');
      const bays = Math.max(2, Math.floor(len / 5.4));
      const bayW = len / bays;
      for (let k = 0; k < bays; k++) {
        const bx = -len / 2 + (k + 0.5) * bayW;
        local.box(0.55, h - 0.8, 0.22, bx - bayW / 2, h / 2, 0.11, trimWhite);
        for (const wy of [4.6, 11.4]) {
          local.box(1.55, 3.8, 0.14, bx, wy, 0.14, winBlue);
          local.box(1.78, 0.18, 0.18, bx, wy + 1.98, 0.16, archGold);
          local.box(1.78, 0.16, 0.18, bx, wy - 1.95, 0.16, trimWhite);
        }
      }
      if (i === 1) {
        // East entrance steps & arched portico
        local.box(6.4, 0.55, 2.4, 0, 0.275, 1.2, '#b9b4a8');
        local.box(4.8, 4.4, 1.8, 0, 2.75, 0.9, trimWhite);
        local.box(2.4, 3.2, 0.16, 0, 2.15, 1.82, '#5c3c29');
        addCollider(rotatedCollider(RAPIER, 3.2, 0.28, 1.2, [0, 0.28, 1.2], origin, yaw));
      }
      const mesh = local.build(new THREE.Matrix4().makeRotationY(yaw).setPosition(origin));
      if (mesh) m.parts.push(mesh);
    }
    // Roof podium + 5 sky-blue ribbed onion domes & golden Orthodox crosses
    const [p0, p1] = [uspenie.points[0], uspenie.points[1]];
    const roofYaw = Math.atan2(p1[0] - p0[0], p1[1] - p0[1]);
    m.box(22.5, 0.9, 15.5, cx, h + 0.45, cz, roofSlate, 0, roofYaw, 0);
    addOrthodoxCupola(m, cx, h + 0.9, cz, 2.55, 2.4, 2.45, domeBlue, gold);
    const rc = Math.cos(roofYaw), rs = Math.sin(roofYaw);
    for (const [ox, oz] of [[-7.4, -4.4], [7.4, -4.4], [-7.4, 4.4], [7.4, 4.4]]) {
      addOrthodoxCupola(m, cx + ox * rc + oz * rs, h + 0.9, cz - ox * rs + oz * rc, 1.25, 1.45, 1.22, domeBlue, gold);
    }
  }

  // 4. Храмовий комплекс Богоявлення Господнього (way/103180963, біля Григоренка 3-А/3-Б, h=6.2)
  const hram2 = byId.get('way/103180963');
  if (hram2?.points?.length >= 4) {
    built++;
    const logLight = '#8c5f3c', logDark = '#734b2e', greenRoof = '#2c5b3e';
    const cx = hram2.points.reduce((s, p) => s + p[0], 0) / hram2.points.length;
    const cz = hram2.points.reduce((s, p) => s + p[1], 0) / hram2.points.length;
    const h = hram2.height || 6.2;
    for (let i = 0; i < hram2.points.length; i++) {
      const a = hram2.points[i], b = hram2.points[(i + 1) % hram2.points.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 3) continue;
      const [nx, nz] = outsideEdgeNormal(hram2.points, a, b);
      const yaw = Math.atan2(nx, nz);
      const origin = new THREE.Vector3((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2);
      const local = makeBuilder();
      local.box(len, h, 0.14, 0, h / 2, 0.07, logLight);
      for (let y = 0.4; y < h - 0.2; y += 0.42) {
        local.box(len + 0.06, 0.08, 0.18, 0, y, 0.09, logDark);
      }
      local.box(len + 0.35, 0.24, 0.55, 0, h + 0.06, 0.22, greenRoof);
      const mesh = local.build(new THREE.Matrix4().makeRotationY(yaw).setPosition(origin));
      if (mesh) m.parts.push(mesh);
    }
    const [q0, q1] = [hram2.points[6], hram2.points[7]];
    const rYaw = Math.atan2(q1[0] - q0[0], q1[1] - q0[1]);
    m.cyl(0.4, 9.8, 2.6, 4, cx, h + 1.3, cz, greenRoof, 0, rYaw + Math.PI / 4, 0);
    addOrthodoxCupola(m, cx, h + 2.2, cz, 1.15, 1.2, 1.1, '#246fb5', '#e8be3a', '#9c6c46');
  }

  // 5. ТЦ Урлівська 22 / АТБ (way/333089065) + P2 border commercial plazas + all P1 retail/kiosks
  const u22 = byId.get('way/333089065');
  if (u22?.points?.length >= 4) {
    built++;
    for (const edgeIdx of [0, 3]) {
      const a = u22.points[edgeIdx], b = u22.points[(edgeIdx + 1) % u22.points.length];
      if (!a || !b) continue;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const [nx, nz] = outsideEdgeNormal(u22.points, a, b);
      const yaw = Math.atan2(nx, nz);
      const origin = new THREE.Vector3((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2);
      const span = Math.min(len - 2, 14);
      const local = makeBuilder();
      local.box(span, 0.92, 0.22, 0, 3.45, 0.24, '#1b3b6f');
      local.box(span, 0.16, 0.26, 0, 2.95, 0.24, '#d4332a');
      local.box(4.2, 2.65, 0.12, 0, 1.48, 0.20, '#6e8c96');
      const mesh = local.build(new THREE.Matrix4().makeRotationY(yaw).setPosition(origin));
      if (mesh) m.parts.push(mesh);
      addWorldLabel(m, 'АТБ', origin, yaw, 3.45, 3.2, 0.46, 0.38, 0.048, '#ffffff');
    }
  }

  // P2 Border NOVUS stores (Akhmatovoi 49, Dniprovska Embk 17-A, Zdolbunivska 7-G)
  for (const [id, entranceEdge] of [['way/130760706', 3], ['way/357229122', 2], ['way/357228685', 2]]) {
    const nv = byId.get(id);
    if (!nv?.points?.length) continue;
    built++;
    const anth = '#2e3336', novusGreen = '#58a832', glassCool = '#6e8c96', glassWarm = '#eed493', white = '#f4f4ef';
    const h = nv.height || 4.2;
    const fasciaH = h > 5 ? 1.35 : 0.72;
    const winH = h > 5 ? 3.15 : 1.95;
    const winY = h > 5 ? 1.75 : 1.12;
    const signY = h > 5 ? h - 0.72 : h - 0.38;
    const signH = h > 5 ? 0.85 : 0.42;
    for (let i = 0; i < nv.points.length; i++) {
      const a = nv.points[i], b = nv.points[(i + 1) % nv.points.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 10) continue;
      const [nx, nz] = outsideEdgeNormal(nv.points, a, b);
      const yaw = Math.atan2(nx, nz);
      const origin = new THREE.Vector3((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2);
      const local = makeBuilder();
      local.box(len, h, 0.12, 0, h / 2, 0.06, anth);
      local.box(len + 0.16, fasciaH, 0.20, 0, h - fasciaH / 2 - 0.04, 0.10, novusGreen);
      const bays = Math.max(2, Math.floor(len / 8));
      const bayW = len / bays;
      for (let k = 0; k < bays; k++) {
        const bx = -len / 2 + (k + 0.5) * bayW;
        local.box(0.28, Math.max(0.5, h - fasciaH), 0.20, bx - bayW / 2, (h - fasciaH) / 2, 0.10, k % 2 === 0 ? novusGreen : '#43494d');
        local.box(bayW - 0.8, winH, 0.10, bx, winY, 0.10, k % 2 === 0 ? glassWarm : glassCool);
      }
      if (i === entranceEdge) {
        const canW = Math.min(len * 0.6, 12.5);
        local.box(canW, 0.22, 2.4, 0, Math.min(3.2, h - 0.2), 1.2, anth);
        local.box(canW + 0.2, 0.10, 2.45, 0, Math.min(3.34, h - 0.06), 1.2, novusGreen);
        addCollider(rotatedCollider(RAPIER, canW / 2, 0.12, 1.2, [0, Math.min(3.2, h - 0.2), 1.2], origin, yaw));
      }
      const mesh = local.build(new THREE.Matrix4().makeRotationY(yaw).setPosition(origin));
      if (mesh) m.parts.push(mesh);
      if (i === entranceEdge || len > 45) {
        addWorldLabel(m, 'NOVUS', origin, yaw, signY, h > 5 ? 7.2 : 4.2, signH, 0.26, h > 5 ? 0.07 : 0.045, white);
      }
    }
  }

  // P2 Border Commercial Centers (EcoTime, Antoshka, Kniazhyi 16-D, Pchilky 7-B, Auchan Rive Gauche, Villa Riviera)
  const borderCommercial = [
    ['way/110342947', '#d8d2c6', '#286496', 'АТБ'],         // ТЦ ЕкоТайм (Ахматової 46-А)
    ['way/110342938', '#e6dfd0', '#e0702c', 'АПТЕКА'],      // Антошка (Ахматової 48-А)
    ['way/119221863', '#dcd6c8', '#2c7e52', 'ПРОДУКТИ'],    // Княжий Затон 16-Д
    ['way/989906567', '#e0dad0', '#d4822a', 'ПРОДУКТИ'],    // Олени Пчілки 7-Б
    ['way/580228530', '#dad6ce', '#c63b2b', 'ПРОДУКТИ'],    // Ашан Рів Ґош (Здолбунівська 17)
    ['way/348354143', '#e8dfd0', '#7c5338', 'КАВА'],        // Villa Riviera (Дніпровська наб.)
  ];
  for (const [id, wallCol, fasciaCol, sign] of borderCommercial) {
    const b = byId.get(id);
    if (!b?.points?.length) continue;
    built++;
    const bh = b.height || 6.2;
    let bestI = 0, bestLen = 0;
    for (let i = 0; i < b.points.length; i++) {
      const p0 = b.points[i], p1 = b.points[(i + 1) % b.points.length];
      const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      if (len < 6) continue;
      if (len > bestLen) { bestLen = len; bestI = i; }
      const [nx, nz] = outsideEdgeNormal(b.points, p0, p1);
      const yaw = Math.atan2(nx, nz);
      const origin = new THREE.Vector3((p0[0] + p1[0]) / 2, 0, (p0[1] + p1[1]) / 2);
      const local = makeBuilder();
      local.box(len, bh, 0.14, 0, bh / 2, 0.07, wallCol);
      local.box(len + 0.14, 0.72, 0.20, 0, bh - 0.36, 0.10, fasciaCol);
      local.box(len + 0.10, 0.55, 0.18, 0, 0.275, 0.09, '#484b4e');
      const bays = Math.max(1, Math.floor(len / 5.5));
      const bayW = len / bays;
      for (let k = 0; k < bays; k++) {
        const bx = -len / 2 + (k + 0.5) * bayW;
        local.box(bayW - 0.65, Math.min(2.3, bh - 1.4), 0.10, bx, Math.min(1.85, bh * 0.45), 0.11, k % 2 === 0 ? '#6e8c96' : '#eed493');
        if (bh > 5.0) {
          local.box(bayW - 0.75, 1.45, 0.10, bx, bh - 1.65, 0.11, '#769098');
        }
      }
      const mesh = local.build(new THREE.Matrix4().makeRotationY(yaw).setPosition(origin));
      if (mesh) m.parts.push(mesh);
    }
    if (bestLen >= 6) {
      const pA = b.points[bestI], pB = b.points[(bestI + 1) % b.points.length];
      const [nx, nz] = outsideEdgeNormal(b.points, pA, pB);
      const yaw = Math.atan2(nx, nz);
      const origin = new THREE.Vector3((pA[0] + pB[0]) / 2, 0, (pA[1] + pB[1]) / 2);
      addWorldLabel(m, sign, origin, yaw, bh - 0.36, Math.min(bestLen * 0.45, sign.length * 0.56), 0.44, 0.24, 0.042, '#ffffff');
    }
  }

  const kioskStyles = [
    ['way/390647006', '#2b3136', '#d86e28', 'КАВА'],
    ['way/390647421', '#2c343a', '#2c7e52', 'КАВА'],
    ['way/1183623783', '#31363b', '#c63b2b', 'КАВА'],
    ['way/292744979', '#2e3338', '#d2932a', 'КАВА'],
    ['way/390649549', '#2b3136', '#286496', 'ПРОДУКТИ'],
    ['way/396543372', '#303439', '#228b54', 'КАВА'],
    ['way/433173495', '#2c3035', '#8a4a2b', 'ПРОДУКТИ'],
    ['way/28117333', '#2e3439', '#386d8a', 'ПРОДУКТИ'],
    ['way/441569400', '#31363b', '#2b7a53', 'ПРОДУКТИ'],
    ['way/1381654180', '#36322f', '#d4822a', 'ХЛІБ'],
    ['way/379556467', '#2b3136', '#c85a32', 'КАВА'],
    ['way/495968930', '#2d3533', '#39884a', 'КВІТИ'],
    // Remaining P1 retail strips, kiosks, and named shops
    ['way/149400894', '#2e3439', '#2c7e52', 'ПРОДУКТИ'],
    ['way/149407288', '#31353a', '#286496', 'ПРОДУКТИ'],
    ['way/155023447', '#2d3237', '#c63b2b', 'ПРОДУКТИ'],
    ['way/155023448', '#2e3338', '#d4822a', 'ХЛІБ'],
    ['way/160944573', '#2c3136', '#1f8a52', 'АПТЕКА'],
    ['way/378149054', '#2e3439', '#286496', 'ПРОДУКТИ'],
    ['way/390649373', '#303439', '#d86e28', 'КАВА'],
    ['way/390789943', '#2b3136', '#2c7e52', 'ПРОДУКТИ'],
    ['way/1200969073', '#2e3338', '#c85a32', 'КАВА'],
    ['way/1200969092', '#31363b', '#d2932a', 'КАВА'],
    ['way/1210539614', '#2c3035', '#286496', 'ПРОДУКТИ'],
    ['way/1381654179', '#33302d', '#d4822a', 'ХЛІБ'],
    ['way/390650222', '#2b3136', '#39884a', 'КВІТИ'],
    ['way/390650223', '#2e3439', '#286496', 'ПРОДУКТИ'],
    ['way/390650224', '#30353a', '#c63b2b', 'ПРОДУКТИ'],
    ['way/390848861', '#2c3136', '#1f8a52', 'АПТЕКА'],
    ['way/390849236', '#2e3338', '#d86e28', 'КАВА'],
    ['way/390849536', '#342c28', '#c85a32', 'КАВА'],
    ['way/495761603', '#2d3533', '#39884a', 'КВІТИ'],
    ['way/495761604', '#332f34', '#9b556b', 'АПТЕКА'],
    ['way/495968933', '#2e3439', '#286496', 'ПРОДУКТИ'],
    ['way/495968936', '#322b2c', '#d63329', 'ПРОДУКТИ'],
    ['way/495968938', '#2b3136', '#8a4a2b', 'ПРОДУКТИ'],
  ];
  for (const [id, wallCol, awningCol, sign] of kioskStyles) {
    const k = byId.get(id);
    if (!k?.points?.length) continue;
    built++;
    let bestI = 0, bestLen = 0;
    for (let i = 0; i < k.points.length; i++) {
      const a = k.points[i], b = k.points[(i + 1) % k.points.length];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l > bestLen) { bestLen = l; bestI = i; }
    }
    const pA = k.points[bestI], pB = k.points[(bestI + 1) % k.points.length];
    const [nx, nz] = outsideEdgeNormal(k.points, pA, pB);
    const yaw = Math.atan2(nx, nz);
    const origin = new THREE.Vector3((pA[0] + pB[0]) / 2, 0, (pA[1] + pB[1]) / 2);
    const span = Math.max(2.2, bestLen - 0.3);
    const kh = k.height || 3.1;
    const local = makeBuilder();
    local.box(span, kh, 0.10, 0, kh / 2, 0.05, wallCol);
    local.box(span + 0.2, 0.44, 0.14, 0, kh - 0.22, 0.08, awningCol);
    local.box(span + 0.2, 0.08, 0.72, 0, kh - 0.50, 0.42, awningCol, 0.22, 0, 0);
    local.box(span * 0.68, 1.35, 0.08, 0, 1.58, 0.10, '#eed493');
    local.box(span * 0.74, 0.10, 0.26, 0, 0.88, 0.20, '#d8d4ca');
    const mesh = local.build(new THREE.Matrix4().makeRotationY(yaw).setPosition(origin));
    if (mesh) m.parts.push(mesh);
    addWorldLabel(m, sign, origin, yaw, kh - 0.22, Math.min(span * 0.72, sign.length * 0.36), 0.28, 0.18, 0.028, '#ffffff');
  }

  // 6. ЗДО №550 Western Play Pavilions & Courtyard Sheds (way/456680902, 456680903, 606076614..617)
  const pavColors = ['#4b89c4', '#5ea058', '#e06b48', '#d49a2a', '#4b89c4', '#5ea058'];
  ['way/456680902', 'way/456680903', 'way/606076614', 'way/606076615', 'way/606076616', 'way/606076617'].forEach((id, pIdx) => {
    const pav = byId.get(id);
    if (!pav?.points?.length) return;
    built++;
    const ph = pav.height || 3.1;
    const roofCol = pavColors[pIdx % pavColors.length];
    const cx = pav.points.reduce((s, p) => s + p[0], 0) / pav.points.length;
    const cz = pav.points.reduce((s, p) => s + p[1], 0) / pav.points.length;
    for (let i = 0; i < pav.points.length; i++) {
      const p0 = pav.points[i], p1 = pav.points[(i + 1) % pav.points.length];
      const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      if (len < 2) continue;
      const [nx, nz] = outsideEdgeNormal(pav.points, p0, p1);
      const yaw = Math.atan2(nx, nz);
      const origin = new THREE.Vector3((p0[0] + p1[0]) / 2, 0, (p0[1] + p1[1]) / 2);
      const local = makeBuilder();
      local.box(len, ph, 0.10, 0, ph / 2, 0.05, '#eadbc0');
      local.box(len + 0.3, 0.26, 0.34, 0, ph - 0.10, 0.14, roofCol);
      if (i % 2 === 0 && len > 5) {
        local.box(len * 0.56, 1.35, 0.10, 0, 1.55, 0.10, '#769098');
        local.box(len * 0.58, 0.12, 0.14, 0, 0.88, 0.12, '#eceae2');
      }
      const mesh = local.build(new THREE.Matrix4().makeRotationY(yaw).setPosition(origin));
      if (mesh) m.parts.push(mesh);
    }
    m.box(3.2, 0.18, 3.2, cx, ph + 0.09, cz, roofCol);
  });

  // 7. P1 Open Canopies (building='roof': 4), Garages (garage + Baturinska rows), & Substations / Yard Utility Structures
  for (const id of ['way/310723144', 'way/310723146', 'way/310723151', 'way/310723154']) {
    const rf = byId.get(id);
    if (!rf?.points?.length) continue;
    built++;
    const rh = rf.height || 3.1;
    for (let i = 0; i < rf.points.length; i++) {
      const p0 = rf.points[i], p1 = rf.points[(i + 1) % rf.points.length];
      const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      if (len < 1.5) continue;
      const [nx, nz] = outsideEdgeNormal(rf.points, p0, p1);
      const yaw = Math.atan2(nx, nz);
      m.box(len + 0.16, 0.24, 0.16, (p0[0] + p1[0]) / 2 + nx * 0.06, rh - 0.12, (p0[1] + p1[1]) / 2 + nz * 0.06, '#395a73', 0, yaw, 0);
      m.cyl(0.06, 0.06, rh, 6, p0[0], rh / 2, p0[1], '#4a5258');
    }
  }

  for (const id of ['way/149407285', 'way/433333236', 'way/1084634219', 'way/1084634220']) {
    const gr = byId.get(id);
    if (!gr?.points?.length) continue;
    built++;
    const gh = gr.height || 3.1;
    let bestI = 0, bestLen = 0;
    for (let i = 0; i < gr.points.length; i++) {
      const p0 = gr.points[i], p1 = gr.points[(i + 1) % gr.points.length];
      const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      if (len > bestLen) { bestLen = len; bestI = i; }
    }
    const pA = gr.points[bestI], pB = gr.points[(bestI + 1) % gr.points.length];
    const [nx, nz] = outsideEdgeNormal(gr.points, pA, pB);
    const yaw = Math.atan2(nx, nz);
    const origin = new THREE.Vector3((pA[0] + pB[0]) / 2, 0, (pA[1] + pB[1]) / 2);
    const local = makeBuilder();
    local.box(bestLen, 0.22, 0.20, 0, gh - 0.11, 0.08, '#5a5d60');
    const doors = Math.max(1, Math.floor(bestLen / 4.2));
    for (let d = 0; d < doors; d++) {
      const dx = -bestLen / 2 + ((d + 0.5) / doors) * bestLen;
      local.box(2.55, 2.15, 0.09, dx, 1.08, 0.08, '#4e5b63');
      local.box(2.65, 0.14, 0.14, dx, 2.22, 0.09, '#9a968c');
    }
    const mesh = local.build(new THREE.Matrix4().makeRotationY(yaw).setPosition(origin));
    if (mesh) m.parts.push(mesh);
  }

  // Remaining P1 Substations / Pump Houses / Guardhouses / Utility Buildings (brick plinth, steel louvered doors, yellow HV plaque, roof vents)
  const utilityIds = [
    'way/98043653', 'way/127124187', 'way/133848763', 'way/133871680', 'way/133884191',
    'way/148568855', 'way/148568858', 'way/148568859', 'way/148568867', 'way/149100814',
    'way/149115537', 'way/149118183', 'way/149118184', 'way/149407289', 'way/151482051',
    'way/151482052', 'way/151482059', 'way/151482070', 'way/152263732', 'way/348357336',
    'way/373091813', 'way/375829440', 'way/376666329', 'way/376744262', 'way/377603350',
    'way/377848118', 'way/378081592', 'way/390788942', 'way/390790217', 'way/390790370',
    'way/390790656', 'way/390791234', 'way/390820459', 'way/390820461', 'way/390851750',
    'way/390902557', 'way/391227381', 'way/391227742', 'way/391227795', 'way/391227997',
    'way/391229246', 'way/391229248', 'way/391887934', 'way/391889501', 'way/391889502',
    'way/391889503', 'way/391890201', 'way/391890413', 'way/395057966', 'way/401086048',
    'way/402059334', 'way/407492966', 'way/407493986', 'way/407494080', 'way/407690047',
    'way/407690049', 'way/408853273', 'way/421282035', 'way/421283058', 'way/421487996',
    'way/421487997', 'way/421487998', 'way/421487999', 'way/433138812', 'way/433173488',
    'way/433173494', 'way/485905724', 'way/490487614', 'way/584259776', 'way/584259777',
    'way/584259778', 'way/585467550', 'way/782354718', 'way/857001002', 'way/1200969087',
    'way/1200969096', 'way/1465153462', 'way/1545925996', 'way/1545925997',
  ];
  for (const id of utilityIds) {
    const u = byId.get(id);
    if (!u?.points?.length) continue;
    built++;
    const uh = u.height || 3.1;
    const isSub = u.building === 'service' || u.building === 'industrial' || /^ТП/i.test(u.name || '');
    const wallCol = isSub ? '#c9c1b2' : '#cfc9bc';
    const plinthCol = '#66635d';
    const doorCol = '#3f484e';
    const cx = u.points.reduce((s, p) => s + p[0], 0) / u.points.length;
    const cz = u.points.reduce((s, p) => s + p[1], 0) / u.points.length;
    let bestI = 0, bestLen = 0;
    for (let i = 0; i < u.points.length; i++) {
      const p0 = u.points[i], p1 = u.points[(i + 1) % u.points.length];
      const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      if (len < 1.5) continue;
      if (len > bestLen) { bestLen = len; bestI = i; }
      const [nx, nz] = outsideEdgeNormal(u.points, p0, p1);
      const yaw = Math.atan2(nx, nz);
      const origin = new THREE.Vector3((p0[0] + p1[0]) / 2, 0, (p0[1] + p1[1]) / 2);
      const local = makeBuilder();
      local.box(len, uh, 0.10, 0, uh / 2, 0.05, wallCol);
      local.box(len + 0.08, Math.min(0.65, uh * 0.25), 0.14, 0, Math.min(0.325, uh * 0.125), 0.07, plinthCol);
      local.box(len + 0.22, 0.22, 0.28, 0, uh - 0.11, 0.11, '#585c60');
      if (len >= 5.0 && i % 2 === 1) {
        local.box(Math.min(1.85, len * 0.35), 0.82, 0.08, 0, uh * 0.56, 0.09, doorCol);
      }
      const mesh = local.build(new THREE.Matrix4().makeRotationY(yaw).setPosition(origin));
      if (mesh) m.parts.push(mesh);
    }
    if (bestLen >= 3.2) {
      const pA = u.points[bestI], pB = u.points[(bestI + 1) % u.points.length];
      const [nx, nz] = outsideEdgeNormal(u.points, pA, pB);
      const yaw = Math.atan2(nx, nz);
      const origin = new THREE.Vector3((pA[0] + pB[0]) / 2, 0, (pA[1] + pB[1]) / 2);
      const front = makeBuilder();
      const dw = Math.min(2.2, bestLen * 0.45);
      front.box(dw, Math.min(2.25, uh - 0.4), 0.10, 0, Math.min(1.125, (uh - 0.4) / 2), 0.10, doorCol);
      for (const ly of [0.55, 0.85, 1.55]) {
        if (ly < uh - 0.5) front.box(dw * 0.82, 0.06, 0.12, 0, ly, 0.11, '#2a3035');
      }
      if (isSub) {
        front.box(0.34, 0.34, 0.06, dw * 0.65, Math.min(1.85, uh - 0.6), 0.12, '#e8b824', 0, 0, Math.PI / 4);
      }
      const fMesh = front.build(new THREE.Matrix4().makeRotationY(yaw).setPosition(origin));
      if (fMesh) m.parts.push(fMesh);
    }
    m.cyl(0.28, 0.32, 0.45, 8, cx, uh + 0.225, cz, '#5c6266');
    m.cyl(0.42, 0.14, 0.18, 8, cx, uh + 0.52, cz, '#767c80');
  }

  return built ? m.build() : null;
}

export const CUSTOM_MODELED_IDS = new Set([
  'relation/2029380/0', 'way/133846450', 'way/395670166', 'way/336650215', 'way/336650156',
  'way/461937211', 'way/1373559951', 'way/404717687', 'way/103180963', 'way/130760706',
  'way/357229122', 'way/357228685', 'way/110342947', 'way/110342938', 'way/119221863',
  'way/989906567', 'way/580228530', 'way/348354143',
  'way/390647006', 'way/390647421', 'way/1183623783', 'way/292744979', 'way/390649549',
  'way/396543372', 'way/433173495', 'way/28117333', 'way/441569400', 'way/1381654180',
  'way/379556467', 'way/495968930', 'way/149400894', 'way/149407288', 'way/155023447',
  'way/155023448', 'way/160944573', 'way/378149054', 'way/390649373', 'way/390789943',
  'way/1200969073', 'way/1200969092', 'way/1210539614', 'way/1381654179', 'way/390650222',
  'way/390650223', 'way/390650224', 'way/390848861', 'way/390849236', 'way/390849536',
  'way/495761603', 'way/495761604', 'way/495968933', 'way/495968936', 'way/495968938',
  'way/456680902', 'way/456680903', 'way/606076614', 'way/606076615', 'way/606076616', 'way/606076617',
  'way/310723144', 'way/310723146', 'way/310723151', 'way/310723154',
  'way/149407285', 'way/433333236', 'way/1084634219', 'way/1084634220',
  'way/98043653', 'way/127124187', 'way/133848763', 'way/133871680', 'way/133884191',
  'way/148568855', 'way/148568858', 'way/148568859', 'way/148568867', 'way/149100814',
  'way/149115537', 'way/149118183', 'way/149118184', 'way/149407289', 'way/151482051',
  'way/151482052', 'way/151482059', 'way/151482070', 'way/152263732', 'way/348357336',
  'way/373091813', 'way/375829440', 'way/376666329', 'way/376744262', 'way/377603350',
  'way/377848118', 'way/378081592', 'way/390788942', 'way/390790217', 'way/390790370',
  'way/390790656', 'way/390791234', 'way/390820459', 'way/390820461', 'way/390851750',
  'way/390902557', 'way/391227381', 'way/391227742', 'way/391227795', 'way/391227997',
  'way/391229246', 'way/391229248', 'way/391887934', 'way/391889501', 'way/391889502',
  'way/391889503', 'way/391890201', 'way/391890413', 'way/395057966', 'way/401086048',
  'way/402059334', 'way/407492966', 'way/407493986', 'way/407494080', 'way/407690047',
  'way/407690049', 'way/408853273', 'way/421282035', 'way/421283058', 'way/421487996',
  'way/421487997', 'way/421487998', 'way/421487999', 'way/433138812', 'way/433173488',
  'way/433173494', 'way/485905724', 'way/490487614', 'way/584259776', 'way/584259777',
  'way/584259778', 'way/585467550', 'way/782354718', 'way/857001002', 'way/1200969087',
  'way/1200969096', 'way/1465153462', 'way/1545925996', 'way/1545925997',
]);

function buildPrivateSector({ data, RAPIER, addCollider }) {
  const m = makeBuilder();
  const houses = (data.buildings || []).filter(isPrivateSectorHouse);
  if (!houses.length) return null;

  const roofPalette = ['#9d4935', '#4a5258', '#315a40', '#6d4d3a', '#8c3d2d'];
  const frameCol = '#ece9df', glassCol = '#6d8b94', doorCol = '#5a3f2d', gableCol = '#dcd5c6';
  const roads = data.roads || [], paths = data.paths || [];
  const fenceOk = p =>
    roads.every(r => r.points.slice(1).every((q, i) => segmentDistance(p, r.points[i], q) >= (r.width || 7) / 2 + 1.0))
    && paths.every(r => r.points.slice(1).every((q, i) => segmentDistance(p, r.points[i], q) >= (r.width || 2.1) / 2 + 0.9));

  houses.forEach((b, idx) => {
    const ring = b.points;
    let bestA = ring[0], bestB = ring[1], bestLen = 0;
    for (let i = 0; i < ring.length; i++) {
      const p0 = ring[i], p1 = ring[(i + 1) % ring.length];
      const l = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      if (l > bestLen) { bestLen = l; bestA = p0; bestB = p1; }
    }
    if (bestLen < 1.5) return;
    const ux = (bestB[0] - bestA[0]) / bestLen, uz = (bestB[1] - bestA[1]) / bestLen;
    const vx = -uz, vz = ux;
    const uVals = ring.map(p => p[0] * ux + p[1] * uz);
    const vVals = ring.map(p => p[0] * vx + p[1] * vz);
    const uMin = Math.min(...uVals), uMax = Math.max(...uVals);
    const vMin = Math.min(...vVals), vMax = Math.max(...vVals);
    const uMid = (uMin + uMax) / 2, vMid = (vMin + vMax) / 2;
    const cx = uMid * ux + vMid * vx;
    const cz = uMid * uz + vMid * vz;
    const spanU = uMax - uMin, spanV = vMax - vMin;
    const roofCol = roofPalette[idx % roofPalette.length];
    const h = b.height || 3.1;
    const pitchH = Math.min(2.1, Math.max(1.25, spanV * 0.22));
    const yaw = Math.atan2(vx, vz);

    // Pitched roof centered at (cx, h, cz) aligned with longest edge
    const origin = new THREE.Vector3(cx, 0, cz);
    const local = makeBuilder();
    const halfU = spanU / 2 + 0.28, halfV = spanV / 2 + 0.34;
    const slopeLen = Math.hypot(halfV, pitchH);
    const slopeAng = Math.atan2(pitchH, halfV);
    for (const side of [-1, 1]) {
      local.box(halfU * 2, 0.14, slopeLen + 0.18, 0, h + pitchH / 2, side * (halfV / 2), roofCol, -side * slopeAng, 0, 0);
      // Gable end fill triangles
      local.box(0.16, pitchH * 0.52, spanV * 0.48, side * (spanU / 2 - 0.10), h + pitchH * 0.25, 0, gableCol);
    }
    local.box(halfU * 2 + 0.08, 0.12, 0.22, 0, h + pitchH + 0.03, 0, roofCol);
    // Small brick chimney
    local.box(0.42, 0.95, 0.42, halfU * 0.35, h + pitchH * 0.85, -halfV * 0.25, '#8a4836');

    const roofMesh = local.build(new THREE.Matrix4().makeRotationY(yaw).setPosition(origin));
    if (roofMesh) m.parts.push(roofMesh);

    // Windows & entry door along primary walls
    for (let i = 0; i < ring.length; i++) {
      const p0 = ring[i], p1 = ring[(i + 1) % ring.length];
      const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      if (len < 3.6) continue;
      const [nx, nz] = outsideEdgeNormal(ring, p0, p1);
      const eyaw = Math.atan2(nx, nz);
      const eOrg = new THREE.Vector3((p0[0] + p1[0]) / 2, 0, (p0[1] + p1[1]) / 2);
      const wall = makeBuilder();
      const wins = Math.min(3, Math.floor(len / 3.4));
      for (let w = 0; w < wins; w++) {
        const wx = -len / 2 + ((w + 0.5) / wins) * len;
        if (i === 0 && w === 0 && len > 5.5) {
          wall.box(0.96, 2.05, 0.08, wx, 1.025, 0.05, doorCol);
          wall.box(1.2, 0.12, 0.65, wx, 2.22, 0.34, roofCol);
        } else {
          wall.box(1.16, 1.26, 0.07, wx, 1.56, 0.05, frameCol);
          wall.box(0.98, 1.08, 0.09, wx, 1.56, 0.06, glassCol);
        }
      }
      const wm = wall.build(new THREE.Matrix4().makeRotationY(eyaw).setPosition(eOrg));
      if (wm) m.parts.push(wm);

      // Front yard picket fence 1.8m outside addressed house frontage when clear of roads/paths
      if (i === 0 && b.address && len >= 6) {
        const f0 = [p0[0] + nx * 1.8, p0[1] + nz * 1.8];
        const f1 = [p1[0] + nx * 1.8, p1[1] + nz * 1.8];
        const fMid = [(f0[0] + f1[0]) / 2, (f0[1] + f1[1]) / 2];
        if (inRing(fMid, data.boundary) && fenceOk(f0) && fenceOk(fMid) && fenceOk(f1)) {
          addWorldFenceSpan(m, RAPIER, addCollider, f0, f1, 1.15, '#5b4b3c', '#7c6550', false);
        }
      }
    }
  });

  return m.build();
}

function buildStreetscapeProps({ data, RAPIER, addCollider }) {
  const m = makeBuilder();
  const obstacles = [...(data.buildings || []), ...(data.water || [])];
  const roads = data.roads || [], paths = data.paths || [];
  const spotClear = (p, margin = 1.6) =>
    inRing(p, data.boundary)
    && groundClear(p, obstacles, margin)
    && roads.every(r => r.points.slice(1).every((q, i) => segmentDistance(p, r.points[i], q) >= (r.width || 7) / 2 + 1.0))
    && paths.every(r => r.points.slice(1).every((q, i) => segmentDistance(p, r.points[i], q) >= (r.width || 2.1) / 2 + 0.9));

  // 1. Kindergarten ЗДО №550 (way/148568852) yard play gazebos + low green perimeter fence
  if ((data.buildings || []).some(b => b.id === 'way/148568852')) {
    const gazeboSpots = [
      [-79.5, -106.5, 0.2, '#4b89c4', '#ecc138'],
      [-103.5, -52.5, -0.3, '#5ea058', '#f0a642'],
      [-72.0, -45.0, 0.4, '#e06b48', '#4b89c4'],
    ];
    for (const [gx, gz, gyaw, wallCol, roofCol] of gazeboSpots) {
      if (!spotClear([gx, gz], 2.2)) continue;
      const origin = new THREE.Vector3(gx, 0, gz);
      const gzB = makeBuilder();
      gzB.box(3.4, 0.08, 2.8, 0, 0.04, 0, '#c89b62');
      gzB.box(3.3, 1.9, 0.12, 0, 1.0, -1.34, wallCol);
      for (const sx of [-1.55, 1.55]) {
        gzB.box(0.12, 1.9, 2.6, sx, 1.0, 0, wallCol);
        gzB.cyl(0.06, 0.06, 2.4, 8, sx, 1.2, 1.32, '#f2eee4');
      }
      gzB.box(3.7, 0.12, 3.1, 0, 2.38, 0, roofCol, 0.12, 0, 0);
      gzB.box(2.6, 0.07, 0.45, 0, 0.42, -0.95, '#d6a45e');
      const gGeo = gzB.build(new THREE.Matrix4().makeRotationY(gyaw).setPosition(origin));
      if (gGeo) m.parts.push(gGeo);
      addCollider(rotatedCollider(RAPIER, 1.65, 1.2, 1.35, [0, 1.2, 0], origin, gyaw));
    }

    const kgFence = [[-120, -105], [-61, -105], [-61, -28], [-120, -28]];
    for (let i = 0; i < kgFence.length; i++) {
      const a = kgFence[i], b = kgFence[(i + 1) % kgFence.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const steps = Math.max(1, Math.ceil(len / 4));
      let spanStart = null;
      for (let s = 0; s <= steps; s++) {
        const pt = [a[0] + (b[0] - a[0]) * (s / steps), a[1] + (b[1] - a[1]) * (s / steps)];
        const mid = [a[0] + (b[0] - a[0]) * ((s + 0.5) / steps), a[1] + (b[1] - a[1]) * ((s + 0.5) / steps)];
        const ok = s < steps && spotClear(mid, 1.4);
        if (ok && !spanStart) spanStart = pt;
        if ((!ok || s === steps) && spanStart) {
          addWorldFenceSpan(m, RAPIER, addCollider, spanStart, pt, 1.45, '#1f4a2e', '#35744a', true);
          spanStart = null;
        }
      }
    }
  }

  // 2. Four Public Transit Bus Shelters (Зупинки) along Hryhorenka & Akhmatovoi
  const busStops = [
    [93.9, -109.2, 1.95],   // просп. П. Григоренка (біля NOVUS / 18)
    [106.5, -114.3, -1.19], // просп. П. Григоренка (зустрічна)
    [31.5, -273.4, 1.93],   // просп. П. Григоренка (біля 12 / 14)
    [65.1, 226.9, 0.39],    // вул. Анни Ахматової (біля 22 / 24)
  ];
  for (const [bx, bz, byaw] of busStops) {
    if (!spotClear([bx, bz], 1.8)) continue;
    const origin = new THREE.Vector3(bx, 0, bz);
    const bs = makeBuilder();
    const steel = '#343c42', glass = '#7fa2ae', wood = '#a57c4b';
    bs.box(4.2, 0.06, 1.75, 0, 0.03, 0, '#9d9a90');
    for (const sx of [-1.95, 0, 1.95]) {
      bs.cyl(0.05, 0.05, 2.45, 8, sx, 1.225, -0.72, steel);
    }
    bs.box(3.9, 2.15, 0.04, 0, 1.22, -0.72, glass);
    bs.box(0.04, 2.15, 1.25, -1.95, 1.22, -0.10, glass);
    bs.box(4.3, 0.10, 1.75, 0, 2.48, -0.02, steel, -0.06, 0, 0);
    bs.box(2.4, 0.08, 0.42, 0.3, 0.46, -0.36, wood);
    for (const lx of [-0.65, 1.25]) bs.box(0.08, 0.44, 0.36, lx, 0.22, -0.36, steel);
    // Yellow-and-blue Kyiv transit route totem pole
    bs.cyl(0.045, 0.045, 3.05, 8, -2.35, 1.525, 0.15, steel);
    bs.box(0.54, 0.72, 0.08, -2.35, 2.65, 0.15, '#1d5ea8');
    bs.box(0.56, 0.18, 0.09, -2.35, 2.92, 0.15, '#ecc028');
    const bMesh = bs.build(new THREE.Matrix4().makeRotationY(byaw).setPosition(origin));
    if (bMesh) m.parts.push(bMesh);
    addCollider(rotatedCollider(RAPIER, 2.0, 1.2, 0.35, [0, 1.2, -0.55], origin, byaw));
  }

  // 3. Courtyard Waste-Bin Enclosures near Hryhorenka 12–16
  const binEnclosures = [
    [-51.0, -328.0, 0.36],
    [12.5, -242.0, -1.21],
  ];
  for (const [wx, wz, wyaw] of binEnclosures) {
    if (!placeClear([wx, wz]) || !spotClear([wx, wz], 2.0)) continue;
    const origin = new THREE.Vector3(wx, 0, wz);
    const wb = makeBuilder();
    wb.box(4.4, 0.06, 2.2, 0, 0.03, 0, '#8d8a81');
    wb.box(4.3, 1.45, 0.08, 0, 0.75, -1.04, '#245435');
    for (const sx of [-2.11, 2.11]) wb.box(0.08, 1.45, 2.1, sx, 0.75, 0, '#245435');
    for (const [bx, col] of [[-1.35, '#2b6b43'], [-0.45, '#2b6b43'], [0.45, '#d49a2a'], [1.35, '#2a65a6']]) {
      wb.box(0.72, 1.05, 0.68, bx, 0.56, -0.15, col);
      wb.box(0.76, 0.10, 0.72, bx, 1.12, -0.15, '#2b3035');
    }
    const wMesh = wb.build(new THREE.Matrix4().makeRotationY(wyaw).setPosition(origin));
    if (wMesh) m.parts.push(wMesh);
    addCollider(rotatedCollider(RAPIER, 2.2, 0.75, 1.1, [0, 0.75, 0], origin, wyaw));
  }

  // 4. Zhandarka East Shoreline Viewing Benches & Timber Trash Bins + Hryhorenka / Akhmatovoi Boulevard Benches & Street Lamps
  const shoreBenches = [
    [-212.0, -110.0, -1.35, true],
    [-208.0, -75.0, -1.48, true],
    [-200.0, -52.0, -1.62, false],
    [-192.0, -32.0, -1.72, true],
    [15.0, -245.0, 1.92, true],
    [45.0, -145.0, 1.92, true],
    [-145.0, -295.0, 0.36, true],
    [-190.0, -250.0, 0.36, false],
    [-255.0, -195.0, 0.36, true],
  ];
  for (const [bx, bz, byaw, addLamp] of shoreBenches) {
    if (!placeClear([bx, bz]) || !spotClear([bx, bz], 1.4)) continue;
    const origin = new THREE.Vector3(bx, 0, bz);
    const sb = makeBuilder();
    // Timber & dark steel park bench
    sb.box(1.9, 0.07, 0.50, 0, 0.44, 0, '#9e6b3f');
    sb.box(1.9, 0.38, 0.06, 0, 0.72, -0.22, '#9e6b3f', -0.14, 0, 0);
    for (const lx of [-0.76, 0.76]) {
      sb.box(0.08, 0.44, 0.46, lx, 0.22, 0, '#2a3036');
      sb.box(0.08, 0.46, 0.06, lx, 0.66, -0.22, '#2a3036', -0.14, 0, 0);
    }
    // Timber-slat park trash bin beside the bench
    sb.cyl(0.20, 0.18, 0.68, 8, 1.28, 0.34, 0.06, '#7b5536');
    sb.cyl(0.22, 0.22, 0.06, 8, 1.28, 0.70, 0.06, '#2a3036');
    if (addLamp) {
      sb.cyl(0.06, 0.09, 4.1, 8, -1.35, 2.05, -0.25, '#2d353c');
      sb.box(0.46, 0.08, 0.22, -1.16, 4.10, -0.25, '#3b454e');
      sb.box(0.32, 0.04, 0.16, -1.12, 4.05, -0.25, '#fae4a2');
    }
    const sMesh = sb.build(new THREE.Matrix4().makeRotationY(byaw).setPosition(origin));
    if (sMesh) m.parts.push(sMesh);
    addCollider(rotatedCollider(RAPIER, 0.95, 0.42, 0.28, [0, 0.42, 0], origin, byaw));
  }

  return m.parts.length ? m.build() : null;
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
  destructibles = null,
  registerDetailMesh = null,
}) {
  const landmarks = [];
  const parcelLockers = [];
  const boundary = data?.boundary || [];
  if (boundary.length < 3) return { landmarks, parcelLockers };

  const rawAddCollider = addCollider;
  const fenceBays = [];
  if (destructibles && registerDetailMesh) {
    addCollider = desc => rawAddCollider(desc);
    addCollider.fenceBays = fenceBays;
  }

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

  if (hasH12 && H12_ENTRANCE_ZONES.some(z => inRing(z, boundary))) {
    const h12Entrances = buildHryhorenka12Entrances({ data, RAPIER, addCollider });
    if (h12Entrances) {
      if (h12Entrances.masonryGeo) {
        const brick = makeSplitBrickTextures();
        textures?.push(brick.map, brick.bumpMap);
        const masonryMaterial = material('#ffffff', {
          map: brick.map,
          bumpMap: brick.bumpMap,
          bumpScale: 0.035,
          roughness: 0.90,
        });
        const masonryMesh = add(h12Entrances.masonryGeo, masonryMaterial);
        masonryMesh.castShadow = true;
        masonryMesh.name = 'hryhorenka 12 entrance masonry';
      }
      if (h12Entrances.roofGeo) {
        const roofMap = makeCorrugatedRoofTexture();
        textures?.push(roofMap);
        const roofMaterial = material('#ffffff', {
          map: roofMap,
          roughness: 0.65,
          metalness: 0.25,
        });
        const roofMesh = add(h12Entrances.roofGeo, roofMaterial);
        roofMesh.castShadow = true;
        roofMesh.name = 'hryhorenka 12 entrance roofs';
      }
      if (h12Entrances.propGeo) {
        const propMesh = add(h12Entrances.propGeo, propMaterial);
        propMesh.castShadow = true;
        propMesh.name = 'hryhorenka 12 entrances';
      }
      if (h12Entrances.plaqueSpecs.length && typeof document !== 'undefined') {
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 64;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#f2f1eb';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.fillStyle = '#1d5ea8';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = 'bold 19px sans-serif';
          ctx.fillText('просп. П. Григоренка', 128, 32, 240);
          const headerTex = new THREE.CanvasTexture(canvas);
          headerTex.colorSpace = THREE.SRGBColorSpace;
          textures?.push(headerTex);
          const headerParts = h12Entrances.plaqueSpecs.map(({ origin, yaw }) => {
            const g = new THREE.PlaneGeometry(0.35, 0.085);
            g.translate(-0.98, 2.63, 2.205);
            g.applyMatrix4(new THREE.Matrix4().makeRotationY(yaw).setPosition(origin));
            return g;
          });
          const mergedHeaders = mergeGeometries(headerParts);
          headerParts.forEach(p => p.dispose());
          const headerMat = material('#ffffff', { map: headerTex, roughness: 0.65 });
          add(mergedHeaders, headerMat).name = 'hryhorenka 12 plaque headers';
        }
      }
    }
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

  const civicGeo = buildCommercialAndSacredLandmarks({ data, RAPIER, addCollider, parcelLockers });
  if (civicGeo) {
    const civicMesh = add(civicGeo, propMaterial);
    civicMesh.castShadow = true;
    civicMesh.name = 'district commercial and church landmarks';
    if ((data.buildings || []).some(b => b.id === 'way/336650215')) {
      landmarks.push({ label: 'ТЦ «NOVUS»', position: new THREE.Vector3(NOVUS_CENTER[0], 0, NOVUS_CENTER[1]) });
    }
    if ((data.buildings || []).some(b => b.id === 'way/395670166')) {
      landmarks.push({ label: 'ТРЦ «Pozniaky Sky» / VARUS', position: new THREE.Vector3(POZNIAKY_SKY_CENTER[0], 0, POZNIAKY_SKY_CENTER[1]) });
    }
    if ((data.buildings || []).some(b => b.id === 'way/404717687')) {
      landmarks.push({ label: 'Храм Успіння Пресвятої Богородиці', position: new THREE.Vector3(USPENIE_CHURCH_CENTER[0], 0, USPENIE_CHURCH_CENTER[1]) });
    }
    if ((data.buildings || []).some(b => b.id === 'way/1373559951')) {
      landmarks.push({ label: "McDonald's", position: new THREE.Vector3(MCDONALDS_CENTER[0], 0, MCDONALDS_CENTER[1]) });
    }
  }

  const privateGeo = buildPrivateSector({ data, RAPIER, addCollider });
  if (privateGeo) {
    const privateMesh = add(privateGeo, propMaterial);
    privateMesh.castShadow = true;
    privateMesh.name = 'private sector houses';
  }

  const propsGeo = buildStreetscapeProps({ data, RAPIER, addCollider });
  if (propsGeo) {
    const propsMesh = add(propsGeo, propMaterial);
    propsMesh.castShadow = true;
    propsMesh.name = 'district streetscape and transit stops';
  }

  if (fenceBays.length && destructibles && registerDetailMesh) {
    const styleGroups = new Map();
    for (const bay of fenceBays) {
      const key = `${bay.height.toFixed(2)}|${bay.postColor}|${bay.wireColor}|${bay.meshStyle ? 1 : 0}`;
      if (!styleGroups.has(key)) styleGroups.set(key, []);
      styleGroups.get(key).push(bay);
    }
    const dummy = new THREE.Object3D();
    const zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const groupBays of styleGroups.values()) {
      const sample = groupBays[0];
      const h = sample.height;
      const bm = makeBuilder();
      bm.box(0.065, h, 0.065, 0, h / 2, -0.47, sample.postColor);
      bm.box(0.065, h, 0.065, 0, h / 2, 0.47, sample.postColor);
      bm.box(0.045, 0.045, 1.0, 0, h - 0.05, 0, sample.postColor);
      bm.box(0.045, 0.045, 1.0, 0, 0.16, 0, sample.postColor);
      if (sample.meshStyle) {
        for (const frac of [0.36, 0.58, 0.80]) {
          bm.box(0.02, 0.02, 1.0, 0, h * frac, 0, sample.wireColor);
        }
        for (let k = 1; k <= 5; k++) {
          bm.box(0.016, h - 0.22, 0.016, 0, h / 2 + 0.04, -0.5 + k / 6, sample.wireColor);
        }
      } else {
        for (let k = 1; k <= 6; k++) {
          bm.box(0.024, h - 0.14, 0.024, 0, h / 2 + 0.02, -0.5 + k / 7, sample.wireColor);
        }
      }
      const bayGeo = bm.build();
      if (!bayGeo) continue;
      const tileMap = new Map();
      for (const bay of groupBays) {
        const tkey = `${Math.floor(bay.x / 200)},${Math.floor(bay.z / 200)}`;
        if (!tileMap.has(tkey)) tileMap.set(tkey, []);
        tileMap.get(tkey).push(bay);
      }
      for (const [tkey, tileBays] of tileMap) {
        const [tx, tz] = tkey.split(',').map(Number);
        const cx = (tx + 0.5) * 200, cz = (tz + 0.5) * 200;
        const mesh = new THREE.InstancedMesh(bayGeo.clone(), propMaterial, tileBays.length);
        mesh.name = 'destructible fences';
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        tileBays.forEach((bay, idx) => {
          dummy.position.set(bay.x, 0, bay.z);
          dummy.rotation.set(0, bay.yaw, 0);
          dummy.scale.set(1, 1, bay.length);
          dummy.updateMatrix();
          mesh.setMatrixAt(idx, dummy.matrix);
          destructibles.registerFenceBay({
            id: `fence-${tx}-${tz}-${idx}`,
            x: bay.x,
            z: bay.z,
            yaw: bay.yaw,
            length: bay.length,
            height: bay.height,
            postColor: bay.postColor,
            wireColor: bay.wireColor,
            meshStyle: bay.meshStyle,
            collider: bay.collider,
            onHide() {
              mesh.setMatrixAt(idx, zeroMatrix);
              mesh.instanceMatrix.needsUpdate = true;
            },
          });
        });
        mesh.instanceMatrix.needsUpdate = true;
        registerDetailMesh(mesh, cx, cz, 1400);
      }
      bayGeo.dispose();
    }
  }

  return { landmarks, parcelLockers };
}
