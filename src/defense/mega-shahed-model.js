import * as THREE from 'three';

export function buildMegaShahedMesh() {
  const root = new THREE.Group();
  root.name = 'Червоний Мегашахед';

  const armor = new THREE.MeshStandardMaterial({ color: 0x2b2831, roughness: .72 });
  const red = new THREE.MeshStandardMaterial({
    color: 0xa2202c, emissive: 0x350409, roughness: .64, metalness: .16,
  });
  const strobeMat = new THREE.MeshBasicMaterial({ color: 0xff5345, toneMapped: false });
  const exhaustMat = new THREE.MeshBasicMaterial({
    color: 0xff7848, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  });

  function piece(geometry, material, x, y, z, parent = root) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  function panel(outline, depth) {
    const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
    return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 1 });
  }

  // Match the regular drone's +Z nose and propeller rotation around Z.
  function plate(outline, y, depth, material) {
    return piece(panel(outline.map(([x, z]) => [x, -z]), depth)
      .rotateX(-Math.PI / 2), material, 0, y, 0);
  }

  plate([[0, 3.7], [1.02, 1.46], [3.45, -1.87], [3.18, -2.46], [1.04, -1.94],
    [.58, -2.52], [-.58, -2.52], [-1.04, -1.94], [-3.18, -2.46], [-3.45, -1.87],
    [-1.02, 1.46]], -.14, .28, armor);
  plate([[0, 3.6], [.55, 2.06], [.56, -1.95], [.39, -2.48], [-.39, -2.48],
    [-.56, -1.95], [-.55, 2.06]], -.27, .68, armor);
  plate([[0, 3.62], [.35, 2.55], [.42, .62], [-.42, .62], [-.35, 2.55]], .41, .09, red);

  const strobe = new THREE.Group();
  root.add(strobe);
  piece(new THREE.BoxGeometry(.46, .12, .51), strobeMat, 0, -.3, .57, strobe);
  for (const side of [-1, 1]) {
    const wingPanel = [[.68, 1.61], [3.3, -1.90], [2.97, -2.22], [1.4, -1.76], [.68, -.92]]
      .map(([x, z]) => [side * x, z]);
    plate(wingPanel, .14, .065, red);
    plate(wingPanel, -.205, .065, red);

    const fin = panel([[-.62, 0], [.43, 0], [-.05, .77], [-.51, 1.02]], .1)
      .rotateY(-Math.PI / 2).rotateZ(-side * .23);
    piece(fin, armor, side * 3, .17, -1.8);
    piece(new THREE.BoxGeometry(.24, .28, .42), strobeMat, side * 3.12, 0, -1.99);
    piece(new THREE.BoxGeometry(.19, .11, 1.32), strobeMat, side * 1.62, -.23, -.86, strobe)
      .rotation.y = -side * .67;
  }

  const hub = new THREE.CylinderGeometry(.17, .26, .43, 8).rotateX(Math.PI / 2);
  piece(hub, armor, 0, .06, -2.64);
  const prop = new THREE.Group();
  prop.position.set(0, .06, -2.77);
  root.add(prop);
  const blade = new THREE.BoxGeometry(2.04, .13, .08);
  piece(blade, armor, 0, 0, 0, prop);
  piece(blade, armor, 0, 0, 0, prop).rotation.z = Math.PI / 2;
  piece(new THREE.SphereGeometry(.23, 8, 6), exhaustMat, 0, .06, -2.88);

  return { root, prop, strobe, strobeMat, exhaustMat };
}
