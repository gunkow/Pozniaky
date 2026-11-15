import * as THREE from 'three';
import { loft, pane, buildCarWheelGeometry } from './car-model.js';

export function createPatrolVan() {
  const root = new THREE.Group();
  root.name = 'Бус ТЦК';
  const paint = '#73764e', trim = '#323b34', glass = '#3e5860', roof = '#9b9b77';
  const box = new THREE.BoxGeometry();
  const wheel = buildCarWheelGeometry();
  const wheelMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .67 });
  const material = new THREE.MeshStandardMaterial({ roughness: .77 });
  const dummy = new THREE.Object3D(), color = new THREE.Color();
  function parts(parent, geometry, specs, mat = material) {
    const mesh = new THREE.InstancedMesh(geometry, mat, specs.length);
    specs.forEach(([tint, x, y, z, w, h, d, pitch = 0], i) => {
      dummy.position.set(x, y, z); dummy.scale.set(w, h, d); dummy.rotation.set(pitch, 0, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix); mesh.setColorAt(i, color.set(tint));
    });
    mesh.castShadow = true; mesh.receiveShadow = true;
    parent.add(mesh);
  }
  // A single folded shell sweeps down from the load bay into the windscreen and short bonnet.
  function section(z, width, floor, shoulder, height) {
    return [[-width+.06,floor,z],[width-.06,floor,z],[width,floor+.045,z],
      [width,shoulder,z],[width-.07,height-.07,z],[width-.15,height,z],
      [-width+.15,height,z],[-width+.07,height-.07,z],[-width,shoulder,z],[-width,floor+.045,z]];
  }
  function topAt(z) {
    if (z < 1.24) return 2.30;
    if (z < 2.02) return 2.30 - (z-1.24)*1.14;
    return 1.41 - (z-2.02)*.52;
  }
  const stations = [[-2.39,.42],[-2.20,.39]];
  for (const axle of [-1.51,1.51]) {
    stations.push([axle-.48,.39]);
    for (let i=0;i<=12;i++) {
      const a = Math.PI*i/12;
      stations.push([axle-.48*Math.cos(a),.42+.48*Math.sin(a)]);
    }
    stations.push([axle+.48,.39]);
  }
  stations.push([1.24, .42+Math.sqrt(.48**2-.27**2)], [2.02,.40], [2.38,.48]);
  stations.sort((a,b)=>a[0]-b[0]);
  const shell = loft(stations.map(([z,bottom]) => {
    const width=1.06-Math.max(0,Math.abs(z)-2.12)*.25;
    const h=topAt(z);
    return section(z,width,bottom,Math.min(h-.16,1.91),h);
  }), { openRear: true });
  const shellMesh=new THREE.Mesh(shell, new THREE.MeshStandardMaterial({color:paint,roughness:.53}));
  shellMesh.castShadow=shellMesh.receiveShadow=true;
  root.add(shellMesh);
  const panels = [
    [glass,0,1.858,1.641,1.83,1.11,.035,-.72],
    [trim,0,1.415,2.018,1.83,.055,.07],
    [trim,0,.86,2.386,1.09,.28,.06],
    [roof,0,.89,2.42,.92,.033,.02],
    [trim,0,.58,2.38,1.91,.19,.10],
    [trim,0,.54,-2.39,2.04,.15,.16],
    [trim,0,.61,-1.50,1.99,.13,1.76],
    [trim,0,1.36,-.62,1.95,1.55,.09],
    [trim,0,2.22,-2.34,1.82,.10,.11],
    [roof,0,2.297,-.50,1.73,.028,3.36],
    ['#e8e5ce',0,.64,2.445,.48,.115,.018],
  ];
  const glazing = new THREE.MeshStandardMaterial({color:glass, roughness:.28, side:THREE.DoubleSide});
  const sideGlass = [];
  const rollers = [];
  for (const side of [-1, 1]) {
    const window = pane([side*1.068,1.42,.28], [side*1.067,1.42,1.90],
      [side*1.065,2.15,1.23], [side*1.065,2.15,.28]);
    root.add(new THREE.Mesh(window,glazing));
    sideGlass.push(window);
    panels.push(
      [trim,side*1.067,1.394,1.075,.024,.032,1.61],
      [trim,side*.999,1.39,-2.33,.081,1.55,.11],
      [trim,side*.47,1.47,1.99,.66,.031,.032,-.72],
      [trim,side*1.125,1.60,1.15,.18,.047,.075],
      [trim,side*1.21,1.63,1.16,.11,.22,.14],
      [trim,side*1.07,1.23,.39,.035,.055,.21],
      [trim,side*1.061,.97,-.04,.027,.068,4.30],
      [roof,side*1.064,1.36,-.77,.018,.028,1.49],
      [trim,side*1.064,1.68,.18,.018,.88,.018],
      ['#e8dfb7',side*.743,1.028,2.385,.44,.175,.042],
      ['#e39c40',side*.947,1.02,2.377,.065,.14,.04],
      ['#ae3734', side*.974,1.14,-2.398,.12,.39,.055],
    );
    for (const z of [-1.51, 1.51]) rollers.push(['#ffffff',side*.99,.42,z,1.30,1.3125,1.3125]);
  }
  parts(root, box, panels); parts(root, wheel, rollers, wheelMaterial);

  const doors = [-1, 1].map(side => {
    const hinge = new THREE.Group();
    hinge.position.set(side * 1.015, 0, -2.4);
    parts(hinge, box, [
      [paint, -side * .50, 1.45, 0, .99, 1.54, .09],
      [glass, -side * .50, 1.83, -.055, .79, .49, .035],
      [trim, -side * .84, 1.35, -.07, .075, .19, .05],
    ]);
    root.add(hinge);
    return hinge;
  });
  let decal;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 96;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ece9c9'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = 'bold 80px sans-serif'; ctx.fillText('ТЦК', 128, 52);
      const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
      decal = new THREE.Mesh(new THREE.PlaneGeometry(1.45, .54), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
      for (const side of [-1, 1]) {
        const badge = decal.clone();
        badge.position.set(side * 1.07, 1.72, -.72); badge.rotation.y = side * Math.PI / 2;
        root.add(badge);
      }
    }
  }
  return {
    root,
    setOpen(open) {
      doors[0].rotation.y = open * 1.55;
      doors[1].rotation.y = -open * 1.55;
    },
    dispose() {
      root.traverse(m => { if (m.isInstancedMesh) m.dispose(); });
      sideGlass.forEach(g => g.dispose()); glazing.dispose();
      shell.dispose(); shellMesh.material.dispose(); wheelMaterial.dispose(); box.dispose(); wheel.dispose(); material.dispose();
      if (decal) { decal.geometry.dispose(); decal.material.map.dispose(); decal.material.dispose(); }
    },
  };
}
