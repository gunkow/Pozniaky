import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const COAT_MAIN = '#a96b3d';
const COAT_BACK = '#824b26';
const COAT_LIGHT = '#c48a57';
const CREAM = '#ede2cb';
const RUMP_WHITE = '#f5f0e4';
const DARK = '#24201c';
const ANTLER = '#d8cab0';
const EAR_INNER = '#d8b49c';

function createPartBuilder() {
  const parts = [];
  const up = new THREE.Vector3(0, 1, 0);

  const push = (source, color, matrix = null) => {
    const g = source.index ? source.toNonIndexed() : source;
    if (g !== source) source.dispose();
    g.deleteAttribute('uv');
    if (matrix) g.applyMatrix4(matrix);
    const c = new THREE.Color(color);
    const count = g.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(g);
  };

  const mat4 = (x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ'));
    m.setPosition(x, y, z);
    return m;
  };

  return {
    ellipsoid(rx, ry, rz, x, y, z, color, segW = 12, segH = 8, rotX = 0, rotY = 0, rotZ = 0) {
      const g = new THREE.SphereGeometry(1, segW, segH);
      g.scale(rx, ry, rz);
      push(g, color, mat4(x, y, z, rotX, rotY, rotZ));
    },
    cyl(rt, rb, h, segs, x, y, z, color, rx = 0, ry = 0, rz = 0) {
      push(new THREE.CylinderGeometry(rt, rb, h, segs), color, mat4(x, y, z, rx, ry, rz));
    },
    taperSegment(a, b, rA, rB, segs, color) {
      const va = new THREE.Vector3(...a);
      const vb = new THREE.Vector3(...b);
      const delta = vb.clone().sub(va);
      const len = delta.length();
      if (len < 1e-4) return;
      const q = new THREE.Quaternion().setFromUnitVectors(up, delta.divideScalar(len));
      const m = new THREE.Matrix4().makeRotationFromQuaternion(q);
      m.setPosition(va.add(vb).multiplyScalar(0.5));
      push(new THREE.CylinderGeometry(rB, rA, len, segs), color, m);
    },
    build() {
      const merged = mergeGeometries(parts);
      parts.forEach((p) => p.dispose());
      parts.length = 0;
      merged.computeBoundingSphere();
      return merged;
    },
  };
}

function buildTorsoGeometry() {
  const b = createPartBuilder();
  // Ribcage / chest (wider and deeper in front)
  b.ellipsoid(0.205, 0.235, 0.42, 0, 0.02, 0.14, COAT_MAIN, 14, 10);
  // Waist / mid-back bridge
  b.ellipsoid(0.185, 0.21, 0.34, 0, 0.035, -0.06, COAT_MAIN, 12, 8);
  // Muscular hindquarters
  b.ellipsoid(0.205, 0.225, 0.33, 0, 0.035, -0.26, COAT_MAIN, 14, 10);
  // Dorsal spine shading along back and withers
  b.ellipsoid(0.12, 0.11, 0.56, 0, 0.165, -0.02, COAT_BACK, 10, 6);
  // Rounded brisket / front chest
  b.ellipsoid(0.175, 0.20, 0.21, 0, -0.015, 0.42, COAT_LIGHT, 10, 8);
  b.ellipsoid(0.11, 0.14, 0.11, 0, -0.03, 0.53, CREAM, 10, 6);
  // Cream underbelly
  b.ellipsoid(0.155, 0.13, 0.48, 0, -0.105, -0.03, CREAM, 12, 8);
  // White rump patch
  b.ellipsoid(0.145, 0.165, 0.11, 0, 0.035, -0.515, RUMP_WHITE, 10, 8);
  return b.build();
}

function buildNeckGeometry() {
  const b = createPartBuilder();
  // Tapered graceful neck rising forward from chest/withers
  b.taperSegment([0, 0.0, -0.02], [0, 0.43, 0.24], 0.145, 0.092, 12, COAT_MAIN);
  // Dorsal neck mane ridge
  b.taperSegment([0, 0.05, -0.10], [0, 0.44, 0.17], 0.075, 0.052, 8, COAT_BACK);
  // Cream throat blaze
  b.taperSegment([0, -0.04, 0.07], [0, 0.39, 0.29], 0.088, 0.054, 8, CREAM);
  return b.build();
}

function buildHeadGeometry() {
  const b = createPartBuilder();
  // Cranium
  b.ellipsoid(0.098, 0.096, 0.128, 0, 0.022, 0.01, COAT_MAIN, 12, 8);
  // Forehead darker shading
  b.ellipsoid(0.068, 0.055, 0.095, 0, 0.068, 0.03, COAT_BACK, 8, 6);
  // Tapered muzzle / snout
  b.taperSegment([0, 0.005, 0.08], [0, -0.035, 0.255], 0.074, 0.038, 10, COAT_MAIN);
  // Pale chin & underside of jaw
  b.taperSegment([0, -0.042, 0.07], [0, -0.052, 0.235], 0.052, 0.028, 8, CREAM);
  // Glossy dark nose tip
  b.ellipsoid(0.034, 0.028, 0.032, 0, -0.032, 0.265, DARK, 8, 6);
  // Dark eyes
  for (const s of [-1, 1]) {
    b.ellipsoid(0.018, 0.021, 0.021, s * 0.082, 0.048, 0.072, DARK, 8, 6);
  }
  // Large branched ivory-bone antlers
  for (const s of [-1, 1]) {
    const p0 = [s * 0.046, 0.086, -0.005];
    const p1 = [s * 0.135, 0.285, -0.075];
    const p2 = [s * 0.270, 0.540, -0.145];
    const p3 = [s * 0.345, 0.785, -0.055];
    const p4 = [s * 0.310, 0.960, 0.095];
    b.taperSegment(p0, p1, 0.028, 0.024, 8, ANTLER);
    b.taperSegment(p1, p2, 0.024, 0.020, 8, ANTLER);
    b.taperSegment(p2, p3, 0.020, 0.016, 7, ANTLER);
    b.taperSegment(p3, p4, 0.016, 0.006, 6, ANTLER);
    // Brow tine
    b.taperSegment([s * 0.092, 0.185, -0.040], [s * 0.145, 0.295, 0.175], 0.017, 0.005, 6, ANTLER);
    // Bez tine
    b.taperSegment([s * 0.185, 0.380, -0.102], [s * 0.265, 0.535, 0.135], 0.016, 0.005, 6, ANTLER);
    // Trez tine
    b.taperSegment([s * 0.285, 0.585, -0.130], [s * 0.355, 0.785, 0.095], 0.015, 0.005, 6, ANTLER);
    // Royal back fork tine
    b.taperSegment([s * 0.325, 0.715, -0.085], [s * 0.435, 0.915, -0.185], 0.014, 0.005, 6, ANTLER);
    // Crown outer fork tine
    b.taperSegment([s * 0.335, 0.835, -0.020], [s * 0.425, 0.990, 0.040], 0.012, 0.005, 6, ANTLER);
  }
  return b.build();
}

function buildEarGeometry() {
  const b = createPartBuilder();
  b.ellipsoid(0.036, 0.085, 0.018, 0, 0.07, 0, COAT_MAIN, 8, 6);
  b.ellipsoid(0.022, 0.062, 0.011, 0, 0.068, 0.011, EAR_INNER, 8, 6);
  return b.build();
}

function buildTailGeometry() {
  const b = createPartBuilder();
  b.taperSegment([0, 0, 0], [0, -0.14, -0.09], 0.038, 0.014, 8, COAT_BACK);
  b.taperSegment([0, -0.01, 0.012], [0, -0.13, -0.075], 0.030, 0.010, 8, RUMP_WHITE);
  return b.build();
}

function buildUpperLegGeometry(isBack) {
  const b = createPartBuilder();
  if (isBack) {
    b.cyl(0.092, 0.052, 0.43, 9, 0, -0.20, 0.01, COAT_MAIN, -0.12, 0, 0);
    b.ellipsoid(0.065, 0.13, 0.085, 0, -0.11, 0.0, COAT_LIGHT, 8, 6);
  } else {
    b.cyl(0.074, 0.046, 0.42, 9, 0, -0.20, 0, COAT_MAIN);
    b.ellipsoid(0.062, 0.12, 0.072, 0, -0.08, 0.01, COAT_LIGHT, 8, 6);
  }
  return b.build();
}

function buildLowerLegGeometry() {
  const b = createPartBuilder();
  b.cyl(0.041, 0.028, 0.40, 8, 0, -0.195, 0, COAT_LIGHT);
  // Fetlock + dark cloven hoof resting at y = -0.42
  b.cyl(0.030, 0.038, 0.058, 8, 0, -0.395, 0.014, DARK);
  return b.build();
}

export function createDeerRig() {
  const root = new THREE.Group();
  root.name = 'Lakeside deer';
  root.scale.setScalar(1.15);

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.02,
  });

  const geometries = {
    torso: buildTorsoGeometry(),
    neck: buildNeckGeometry(),
    head: buildHeadGeometry(),
    ear: buildEarGeometry(),
    tail: buildTailGeometry(),
    frontUpper: buildUpperLegGeometry(false),
    backUpper: buildUpperLegGeometry(true),
    lowerLeg: buildLowerLegGeometry(),
  };

  const makeMesh = (geo, name) => {
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };

  const bodyPivot = new THREE.Group();
  bodyPivot.position.set(0, 0.86, 0);
  root.add(bodyPivot);
  bodyPivot.add(makeMesh(geometries.torso, 'Deer torso'));

  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.095, -0.53);
  bodyPivot.add(tailPivot);
  tailPivot.add(makeMesh(geometries.tail, 'Deer tail'));

  const neckPivot = new THREE.Group();
  neckPivot.position.set(0, 0.11, 0.40);
  bodyPivot.add(neckPivot);
  neckPivot.add(makeMesh(geometries.neck, 'Deer neck'));

  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.43, 0.24);
  neckPivot.add(headPivot);
  headPivot.add(makeMesh(geometries.head, 'Deer head'));

  const earL = new THREE.Group();
  earL.position.set(-0.075, 0.088, -0.025);
  earL.rotation.set(-0.18, -0.35, 0.65);
  headPivot.add(earL);
  earL.add(makeMesh(geometries.ear, 'Deer left ear'));

  const earR = new THREE.Group();
  earR.position.set(0.075, 0.088, -0.025);
  earR.rotation.set(-0.18, 0.35, -0.65);
  headPivot.add(earR);
  earR.add(makeMesh(geometries.ear, 'Deer right ear'));

  const legSpecs = [
    { key: 'FL', pos: [-0.135, -0.04, 0.34], kneePos: [0, -0.40, 0], back: false },
    { key: 'FR', pos: [0.135, -0.04, 0.34], kneePos: [0, -0.40, 0], back: false },
    { key: 'BL', pos: [-0.145, -0.02, -0.34], kneePos: [0, -0.40, 0.02], back: true },
    { key: 'BR', pos: [0.145, -0.02, -0.34], kneePos: [0, -0.40, 0.02], back: true },
  ];

  const legs = {};
  for (const spec of legSpecs) {
    const hip = new THREE.Group();
    hip.position.set(...spec.pos);
    hip.add(makeMesh(spec.back ? geometries.backUpper : geometries.frontUpper, `Deer ${spec.key} upper leg`));
    const knee = new THREE.Group();
    knee.position.set(...spec.kneePos);
    knee.add(makeMesh(geometries.lowerLeg, `Deer ${spec.key} lower leg`));
    hip.add(knee);
    bodyPivot.add(hip);
    legs[spec.key] = { hip, knee };
  }

  const pail = new THREE.Group();
  pail.name = 'Milking pail';
  pail.visible = false;
  root.add(pail);
  const enamel = new THREE.MeshStandardMaterial({ color: 0x3d7880, roughness: 0.42, metalness: 0.25 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xb1c1c9, roughness: 0.35, metalness: 0.45 });
  const milk = new THREE.MeshStandardMaterial({ color: 0xfff8dd, emissive: 0x817253, emissiveIntensity: 0.32, roughness: 0.28 });
  geometries.pail = new THREE.LatheGeometry([
    [0, 0], [0.145, 0], [0.205, 0.252], [0.188, 0.252], [0.134, 0.026], [0, 0.026],
  ].map(([x, y]) => new THREE.Vector2(x, y)), 20);
  geometries.rim = new THREE.TorusGeometry(0.197, 0.011, 6, 20);
  geometries.handle = new THREE.TorusGeometry(0.20, 0.008, 6, 16, Math.PI);
  geometries.milkSurface = new THREE.CircleGeometry(1, 20);
  geometries.droplet = new THREE.SphereGeometry(1, 7, 5);
  const rim = new THREE.Mesh(geometries.rim, steel);
  rim.rotation.x = -Math.PI / 2;
  rim.position.y = 0.252;
  const handle = new THREE.Mesh(geometries.handle, steel);
  handle.position.y = 0.21;
  handle.rotation.x = 1.08;
  const milkSurface = new THREE.Mesh(geometries.milkSurface, milk);
  milkSurface.rotation.x = -Math.PI / 2;
  const pailBody = new THREE.Mesh(geometries.pail, enamel);
  pailBody.castShadow = true;
  pail.add(pailBody, rim, handle, milkSurface);

  const droplets = Array.from({ length: 5 }, (_, i) => {
    const drop = new THREE.Mesh(geometries.droplet, milk);
    drop.name = 'Milk droplet';
    drop.visible = false;
    drop.scale.set(0.026, 0.038 - i * 0.003, 0.026);
    root.add(drop);
    return drop;
  });

  function updateMilking(side = 1, progress = 0, strokes = 0) {
    const placePail = THREE.MathUtils.smoothstep(progress, 0.30, 0.43) * (1 - THREE.MathUtils.smoothstep(progress, 0.87, 1));
    pail.visible = placePail > 0;
    pail.scale.setScalar(placePail);
    pail.position.set(side * 0.40, 0.008, -0.21);
    milkSurface.position.y = 0.038 + strokes * 0.034;
    milkSurface.scale.setScalar(0.135 + strokes * 0.009);

    const cycle = Math.floor(strokes);
    for (const [i, drop] of droplets.entries()) {
      const t = (strokes - cycle) * 1.65 - 0.20 - i * 0.12;
      drop.visible = cycle < 4 && t > 0 && t < 1;
      if (drop.visible) {
        const streamZ = (cycle % 2 === 0 ? -0.07 : 0.07) * side;
        drop.position.set(side * (0.23 + t * 0.17), 0.62 - t * t * (0.62 - milkSurface.position.y), -0.21 + streamZ * (1 - t));
      }
    }
  }

  function updatePose({
    time = 0,
    phase = 0,
    speed = 0,
    grazeAmount = 0,
    alertAmount = 0,
    milkAmount = 0,
    lookYaw = 0,
    nodAmount = 0,
    isTrotting = false,
  } = {}) {
    const moveFactor = THREE.MathUtils.clamp(speed / 1.45, 0, 1.45);
    const gaitAmp = THREE.MathUtils.clamp(moveFactor, 0, 1) * (1 - grazeAmount * 0.85) * (1 - milkAmount * 0.65);
    const trotBoost = isTrotting ? (speed > 8 ? 1.5 : 1.35) : 1.0;

    // Lateral-sequence 4-beat walk (BL -> FL -> BR -> FR), transitioning to diagonal trot/gallop
    const walkOffsets = { BL: 0, FL: Math.PI * 0.5, BR: Math.PI, FR: Math.PI * 1.5 };
    const trotOffsets = { FL: 0, BR: 0, FR: Math.PI, BL: Math.PI };
    const trotBlend = isTrotting ? 1 : 0;

    let bodyBob = 0;
    for (const key of ['FL', 'FR', 'BL', 'BR']) {
      const isBack = key[0] === 'B';
      const wP = phase + walkOffsets[key];
      const tP = phase + trotOffsets[key];
      const sinSwing = THREE.MathUtils.lerp(Math.sin(wP), Math.sin(tP), trotBlend);
      const lift = THREE.MathUtils.lerp(Math.max(0, Math.cos(wP)), Math.max(0, Math.cos(tP)), trotBlend);

      const swingAmp = (isBack ? 0.38 : 0.42) * trotBoost * gaitAmp;
      // Negative rotation.x swings a downward leg forward (+Z).
      const milkBrace = milkAmount * (isBack ? 0.24 : -0.10);
      const hipRx = -sinSwing * swingAmp + milkBrace + (grazeAmount * (key === 'FL' ? -0.10 : key === 'FR' ? 0.06 : 0));
      const kneeRx = (isBack
        ? lift * 0.42 * gaitAmp * trotBoost - Math.max(0, -sinSwing) * 0.14 * gaitAmp
        : lift * 0.62 * gaitAmp * trotBoost) + (isBack ? milkAmount * 0.36 : milkAmount * 0.12);

      legs[key].hip.rotation.x = hipRx;
      legs[key].knee.rotation.x = kneeRx;
      bodyBob += lift * 0.012 * gaitAmp;
    }

    // Subtle body breathing, gait bob, and gentle forward tilt while grazing or braced when milked
    const breathe = Math.sin(time * 2.1) * 0.006;
    const trotBounce = isTrotting ? Math.abs(Math.sin(phase)) * 0.045 * Math.min(1.3, moveFactor) : 0;
    bodyPivot.position.y = 0.86 + bodyBob + trotBounce + breathe - grazeAmount * 0.04 - milkAmount * 0.055;
    bodyPivot.rotation.x = grazeAmount * 0.16 + Math.sin(phase * 2) * 0.018 * gaitAmp - alertAmount * 0.04 - milkAmount * 0.05;
    bodyPivot.rotation.z = Math.sin(phase) * 0.022 * gaitAmp + milkAmount * Math.sin(time * 16) * 0.025;

    // Neck & head posture: upright when alert/watching, dipping gracefully to grass/water when grazing
    const baseNeckX = 0.10 + Math.sin(phase * 2) * 0.035 * gaitAmp;
    const alertNeckX = -0.22;
    const grazeNeckX = 1.72 + Math.sin(time * 3.8) * 0.04;
    neckPivot.rotation.x = THREE.MathUtils.lerp(baseNeckX, alertNeckX, alertAmount) * (1 - grazeAmount) + grazeNeckX * grazeAmount - milkAmount * 0.18;
    neckPivot.rotation.y = lookYaw * 0.45 * (1 - grazeAmount * 0.7);

    const nodX = nodAmount > 0 ? Math.sin(nodAmount * Math.PI * 3) * 0.24 : 0;
    const nibbleX = grazeAmount * Math.sin(time * 7.5) * 0.055;
    const baseHeadX = -0.06 - Math.sin(phase * 2) * 0.03 * gaitAmp;
    const alertHeadX = 0.14;
    const grazeHeadX = -0.52;
    headPivot.rotation.x = (THREE.MathUtils.lerp(baseHeadX, alertHeadX, alertAmount) * (1 - grazeAmount) + grazeHeadX * grazeAmount) + nodX + nibbleX;
    headPivot.rotation.y = lookYaw * 0.65 * (1 - grazeAmount * 0.65);

    // Occasional ear twitches & alert ear rotation
    const twitchL = Math.pow(Math.max(0, Math.sin(time * 1.7 + 0.4)), 24) * 0.28;
    const twitchR = Math.pow(Math.max(0, Math.sin(time * 2.1 + 2.3)), 28) * 0.28;
    earL.rotation.set(-0.18 + alertAmount * 0.22 + twitchL - milkAmount * 0.28, -0.35 + alertAmount * 0.28, 0.65 - alertAmount * 0.18 + milkAmount * 0.25);
    earR.rotation.set(-0.18 + alertAmount * 0.22 + twitchR - milkAmount * 0.28, 0.35 - alertAmount * 0.28, -0.65 + alertAmount * 0.18 - milkAmount * 0.25);

    // Tail flick
    const flick = Math.sin(time * (4.2 + milkAmount * 12)) * (0.08 + milkAmount * 0.18) + Math.pow(Math.max(0, Math.sin(time * 1.3)), 18) * 0.35;
    tailPivot.rotation.x = 0.18 + alertAmount * 0.45 + milkAmount * 0.55 + flick;
    tailPivot.rotation.z = Math.sin(time * (6.5 + milkAmount * 10)) * (0.06 + milkAmount * 0.22);
  }

  function dispose() {
    root.removeFromParent();
    Object.values(geometries).forEach((g) => g.dispose());
    material.dispose();
    enamel.dispose();
    steel.dispose();
    milk.dispose();
  }

  return { root, bodyPivot, neckPivot, headPivot, earL, earR, tailPivot, legs, updatePose, updateMilking, dispose };
}
