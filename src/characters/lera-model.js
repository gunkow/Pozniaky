import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Unit axis of the fishing rod blank in Rod/RodSeg* local Three.js space (+Z forward, slight +Y rise).
export const LERA_ROD_AXIS = Object.freeze([0, 0.204, 0.979]);
export const LERA_HAND_GRIP = Object.freeze([0.018, -0.275, 0.015]);

export function createLeraModel() {
  const model = new THREE.Group();
  model.name = 'Lera';
  const materials = Object.fromEntries(
    Object.entries({
      skin: [0xc48b78, 0.65],
      hair: [0x3b2418, 0.65],
      tee: [0xc2c6d4, 0.85],
      jacket: [0x1c1f28, 0.65],
      pants: [0x15171e, 0.85],
      scarf: [0xaeb942, 0.85],
      cork: [0xb98252, 0.85],
      carbon: [0x232730, 0.26],
      metal: [0xb8bec7, 0.26],
      gold: [0xd4a449, 0.26],
      accent: [0xe84824, 0.65],
      white: [0xeeeee6, 0.65],
      lip: [0x9e5652, 0.65],
    }).map(([name, [color, roughness]]) => [name, new THREE.MeshStandardMaterial({ color, roughness })]),
  );

  const sphere = new THREE.SphereGeometry(1, 18, 12);
  const cyl = new THREE.CylinderGeometry(1, 1, 1, 10);
  const pivot = (parent, name, pos) => {
    const g = new THREE.Group();
    g.name = name;
    g.position.set(...pos);
    parent.add(g);
    return g;
  };
  const part = (parent, pos, scale, mat, geom = sphere, rotX = 0) => {
    const m = new THREE.Mesh(geom, materials[mat]);
    m.position.set(...pos);
    m.scale.set(...scale);
    if (rotX) m.rotation.x = rotX;
    parent.add(m);
  };

  const torso = pivot(model, 'Torso', [0, 1.07, 0]);
  part(torso, [0, 0.24, 0], [0.18, 0.30, 0.12], 'tee');
  part(torso, [0, 0.20, -0.01], [0.22, 0.34, 0.14], 'jacket');
  part(torso, [0, -0.06, 0], [0.18, 0.10, 0.12], 'pants');
  part(torso, [-0.01, -0.02, 0.14], [0.06, 0.035, 0.025], 'metal');
  part(torso, [0, 0.50, 0], [0.15, 0.05, 0.14], 'scarf');
  part(torso, [0, 0.58, 0], [0.065, 0.10, 0.065], 'skin');

  for (const s of [-1, 1]) {
    const sc = pivot(torso, s < 0 ? 'Scarf.L' : 'Scarf.R', [s * 0.112, 0.482, 0.142]);
    part(sc, [0, -0.40, 0], [0.052, 0.42, 0.014], 'scarf', cyl);
    const arm = pivot(torso, s < 0 ? 'Arm.L' : 'Arm.R', [s * 0.218, 0.45, 0]);
    part(arm, [s * 0.015, -0.15, 0], [0.068, 0.17, 0.068], 'jacket');
    const fore = pivot(arm, s < 0 ? 'Forearm.L' : 'Forearm.R', [s * 0.034, -0.29, 0]);
    part(fore, [s * 0.008, -0.12, 0], [0.054, 0.14, 0.054], 'jacket');
    part(fore, [s * 0.014, -0.29, 0.008], [0.038, 0.055, 0.028], 'skin');
    const leg = pivot(torso, s < 0 ? 'Leg.L' : 'Leg.R', [s * 0.112, -0.14, 0]);
    part(leg, [0, -0.21, 0], [0.095, 0.24, 0.098], 'pants');
    const shin = pivot(leg, s < 0 ? 'Shin.L' : 'Shin.R', [s * 0.005, -0.44, -0.003]);
    part(shin, [0, -0.21, 0], [0.082, 0.23, 0.084], 'pants');
    part(shin, [0, -0.455, 0.042], [0.058, 0.035, 0.118], 'jacket');
  }

  const head = pivot(torso, 'Head', [0, 0.65, 0]);
  part(head, [0, 0.14, 0], [0.132, 0.165, 0.142], 'skin');
  part(head, [0, 0.15, -0.02], [0.156, 0.185, 0.155], 'hair');
  part(head, [0, 0.065, 0.138], [0.045, 0.010, 0.012], 'lip');

  // Articulated 3-segment spinning rod matching lera.glb hierarchy.
  const foreR = model.getObjectByName('Forearm.R');
  const rod = pivot(foreR, 'Rod', [...LERA_HAND_GRIP]);
  const rodTilt = Math.atan2(0.979, 0.204);
  part(rod, [0, -0.02, -0.08], [0.014, 0.24, 0.014], 'cork', cyl, rodTilt);
  part(rod, [0, 0.048, 0.23], [0.007, 0.26, 0.007], 'carbon', cyl, rodTilt);
  const spool = pivot(rod, 'ReelSpool', [0, -0.056, 0.034]);
  part(spool, [0, 0, 0], [0.021, 0.042, 0.021], 'gold', cyl, Math.PI / 2);

  const seg1 = pivot(rod, 'RodSeg1', [0, 0.072, 0.348]);
  part(seg1, [0, 0.038, 0.184], [0.0055, 0.375, 0.0055], 'carbon', cyl, rodTilt);
  const seg2 = pivot(seg1, 'RodSeg2', [0, 0.075, 0.362]);
  part(seg2, [0, 0.037, 0.178], [0.0042, 0.365, 0.0042], 'carbon', cyl, rodTilt);
  const seg3 = pivot(seg2, 'RodSeg3', [0, 0.073, 0.352]);
  part(seg3, [0, 0.035, 0.168], [0.003, 0.345, 0.003], 'accent', cyl, rodTilt);
  const tip = pivot(seg3, 'RodTip', [0, 0.068, 0.345]);
  part(tip, [0, 0, 0], [0.005, 0.005, 0.005], 'metal');
  const lure = pivot(tip, 'RodLure', [0, -0.022, 0]);
  part(lure, [0, 0.008, 0], [0.011, 0.012, 0.011], 'accent');
  part(lure, [0, -0.008, 0], [0.011, 0.012, 0.011], 'white');

  const pivots = [];
  model.traverse((o) => { if (o.isGroup) pivots.push(o); });
  for (const group of pivots) {
    const byMat = new Map();
    for (const child of [...group.children]) {
      if (!child.isMesh) continue;
      child.updateMatrix();
      const list = byMat.get(child.material) || [];
      list.push(child.geometry.clone().applyMatrix4(child.matrix));
      byMat.set(child.material, list);
      group.remove(child);
    }
    for (const [mat, list] of byMat) {
      const merged = mergeGeometries(list);
      list.forEach((g) => g.dispose());
      group.add(new THREE.Mesh(merged, mat));
    }
  }
  sphere.dispose();
  cyl.dispose();
  return model;
}
