import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { groundClear, sampleSegment, segmentDistance } from '../life/routes.js';

function furnitureGeometry(name, color) {
  const size = {lamps:[0.18,5,0.18], benches:[1.7,0.9,0.55], litterbins:[0.45,0.84,0.45], planters:[0.8,0.7,0.8]}[name];
  if (!size) return new THREE.BoxGeometry(1,1,1);
  const parts = [];
  const part = (source,x,y,z,tint=color) => {
    const geometry = source.index ? source.toNonIndexed() : source;
    if (geometry !== source) source.dispose();
    geometry.translate(x,y,z);
    const rgb = new THREE.Color(tint), colors = new Float32Array(geometry.getAttribute('position').count*3);
    for (let i=0;i<colors.length;i+=3) rgb.toArray(colors,i);
    geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
    parts.push(geometry);
  };
  const box = (w,h,d,x,y,z,tint) => part(new THREE.BoxGeometry(w,h,d),x,y,z,tint);
  if (name === 'benches') {
    for (const z of [-0.17,0,0.17]) box(1.7,0.08,0.15,0,0.45,z);
    for (const y of [0.68,0.83]) box(1.7,0.12,0.07,0,y,-0.23);
    for (const x of [-0.64,0.64]) {
      for (const z of [-0.19,0.19]) box(0.08,0.41,0.08,x,0.205,z,'#424b49');
      box(0.07,0.48,0.07,x,0.65,-0.23,'#424b49');
    }
  } else if (name === 'lamps') {
    part(new THREE.CylinderGeometry(0.065,0.09,4.85,8),0,2.425,0);
    part(new THREE.CylinderGeometry(0.13,0.13,0.18,8),0,0.09,0);
    box(0.85,0.09,0.1,0.375,4.83,0);
    box(0.45,0.16,0.27,0.88,4.82,0);
    box(0.37,0.025,0.21,0.88,4.73,0,'#f2e6bd');
  } else if (name === 'litterbins') {
    part(new THREE.CylinderGeometry(0.2,0.175,0.74,12,1,true),0,0.38,0);
    part(new THREE.CylinderGeometry(0.18,0.18,0.08,12),0,0.04,0,'#343e38');
    part(new THREE.TorusGeometry(0.198,0.025,6,12).rotateX(Math.PI/2),0,0.77,0,'#a4aaa1');
  } else {
    box(0.8,0.07,0.8,0,0.035,0);
    for (const side of [-1,1]) {
      box(0.1,0.52,0.8,side*0.35,0.26,0);
      box(0.6,0.52,0.1,0,0.26,side*0.35);
      box(0.8,0.07,0.08,0,0.52,side*0.36,'#b5a08a');
      box(0.08,0.07,0.64,side*0.36,0.52,0,'#b5a08a');
    }
    box(0.6,0.035,0.6,0,0.47,0,'#514638');
    for (const [x,y,z,tint] of [[-0.13,0.68,-0.1,'#567a45'],[0.13,0.7,-0.08,'#719254'],[0,0.76,0.13,'#648849']])
      part(new THREE.IcosahedronGeometry(0.25,0).scale(1,1.25,1),x,y,z,tint);
  }
  const geometry = mergeGeometries(parts);
  parts.forEach(p=>p.dispose());
  // Keep the existing placement matrices and colliders while modelling in metres.
  return geometry.translate(0,-size[1]/2,0).scale(1/size[0],1/size[1],1/size[2]);
}

export function createStreets({ scene, world, RAPIER, city }) {
  const group = new THREE.Group();
  group.name = 'streetscape';
  scene.add(group);
  const geometries = [], materials = [], colliders = [];
  const spawn = [city.spawn?.x || 0, city.spawn?.z || 0];
  const obstacles = [...(city.buildings || []), ...(city.waterAreas || [])];
  const segments = lines => (lines || []).flatMap(line => line.points.slice(1).map((b, i) => {
    const a = line.points[i], length = Math.hypot(b[0]-a[0], b[1]-a[1]);
    return { a, b, length, line, angle: Math.atan2(-(b[1]-a[1]), b[0]-a[0]) };
  })).filter(s => s.length > 1 && segmentDistance(spawn,s.a,s.b) < 550);
  const roads = segments(city.roads), paths = segments(city.paths);
  const major = roads.filter(s => ['primary','secondary','tertiary'].includes(s.line.type) && (s.line.width || 7) >= 7);
  const clear = (p, margin) => groundClear(p, obstacles, margin) && roads.every(s => segmentDistance(p,s.a,s.b) >= (s.line.width || 7)/2 + margin);
  const entries = { 'lane dashes': [], crosswalks: [], curbs: [], lamps: [], benches: [], litterbins: [], planters: [] };
  const put = (name, p, y, angle, sx, sy, sz) => entries[name].push([p[0],y,p[1],angle,sx,sy,sz]);
  const near = p => Math.hypot(p[0]-spawn[0],p[1]-spawn[1]) < 500;

  // Shared OSM nodes and geometric crossings both represent possible junctions.
  const junctions = [];
  for (let i=0; i<major.length; i++) for (let j=i+1; j<major.length; j++) {
    const a=major[i], b=major[j];
    if (a.line === b.line) continue;
    const ax=a.b[0]-a.a[0], az=a.b[1]-a.a[1], bx=b.b[0]-b.a[0], bz=b.b[1]-b.a[1];
    const den=ax*bz-az*bx;
    if (Math.abs(den)/(a.length*b.length) < 0.5) continue;
    const x=b.a[0]-a.a[0], z=b.a[1]-a.a[1], t=(x*bz-z*bx)/den, u=(x*az-z*ax)/den;
    if (t < 0 || t > 1 || u < 0 || u > 1) continue;
    const p=sampleSegment(a.a,a.b,t);
    if (near(p) && !junctions.some(q => Math.hypot(q.p[0]-p[0],q.p[1]-p[1]) < 15)) junctions.push({p, a, b});
  }
  for (const {p,a,b} of junctions) for (const [road,other] of [[a,b],[b,a]]) for (const side of [-1,1]) {
    const dx=(road.b[0]-road.a[0])/road.length, dz=(road.b[1]-road.a[1])/road.length;
    const dist=(other.line.width || 7)/2+3;
    const center=[p[0]+side*dx*dist,p[1]+side*dz*dist];
    const width=(road.line.width || 7)-1;
    if (segmentDistance(center,road.a,road.b)>0.1 || Math.hypot(center[0]-road.a[0],center[1]-road.a[1])>road.length || Math.hypot(center[0]-road.b[0],center[1]-road.b[1])>road.length) continue;
    for (let offset=-width/2+0.5; offset<=width/2-0.5; offset+=1.2) {
      const stripe=[center[0]-dz*offset,center[1]+dx*offset];
      if (groundClear(stripe,obstacles,1.1)) put('crosswalks',stripe,0.047,road.angle,2.2,0.012,0.55);
    }
  }
  for (const s of major) for (let d=4; d<s.length-3; d+=9) {
    const p=sampleSegment(s.a,s.b,d/s.length);
    if (near(p) && groundClear(p,obstacles,2) && !junctions.some(q=>Math.hypot(q.p[0]-p[0],q.p[1]-p[1]) < 18) && roads.every(r=>r===s || r.line===s.line || segmentDistance(p,r.a,r.b)>(r.line.width || 7)/2+2)) put('lane dashes',p,0.045,s.angle,3,0.01,0.13);
  }
  const furniture = [], lampColliders = [], benchColliders = [];
  const furnitureLimits = {lamps:45, benches:24, litterbins:18, planters:8};
  for (const s of [...major,...paths].sort((a,b)=>segmentDistance(spawn,a.a,a.b)-segmentDistance(spawn,b.a,b.b))) {
    if (s.length < 12) continue;
    for (let d=8; d<s.length-4; d+=24) for (const side of [-1,1]) {
      const isRoad=major.includes(s), offset=(isRoad ? (s.line.width || 7)/2+1.4 : (s.line.width || 2.1)/2+1.3)*side;
      const p=sampleSegment(s.a,s.b,d/s.length,offset);
      if (!near(p) || !clear(p,1.2) || furniture.some(q=>Math.hypot(p[0]-q[0],p[1]-q[1])<14)) continue;
      const types=['lamps','benches','litterbins','lamps','planters'];
      const type=types.map((_,i)=>types[(furniture.length+i+1)%types.length]).find(name=>entries[name].length < furnitureLimits[name]);
      if (!type) continue;
      furniture.push(p);
      if (type==='lamps') {
        put(type,p,2.5,s.angle,0.18,5,0.18);
        const c = world.createCollider(RAPIER.ColliderDesc.cuboid(0.16,2.5,0.16).setTranslation(p[0],2.5,p[1]));
        colliders.push(c); lampColliders.push(c);
      } else if (type==='benches') {
        put(type,p,0.45,s.angle,1.7,0.9,0.55);
        const rotation={x:0,y:Math.sin(s.angle/2),z:0,w:Math.cos(s.angle/2)};
        const c = world.createCollider(RAPIER.ColliderDesc.cuboid(0.85,0.45,0.275).setTranslation(p[0],0.45,p[1]).setRotation(rotation));
        colliders.push(c); benchColliders.push(c);
      } else if (type==='litterbins') put(type,p,0.42,s.angle,0.45,0.84,0.45);
      else put(type,p,0.35,s.angle,0.8,0.7,0.8);
    }
    if (major.includes(s)) for (let d=3; d<s.length-3; d+=6) for (const side of [-1,1]) {
      const p=sampleSegment(s.a,s.b,d/s.length,side*((s.line.width || 7)/2+0.18));
      if (near(p) && clear(p,0.12) && clear(sampleSegment(s.a,s.b,(d-2)/s.length,side*((s.line.width || 7)/2+0.18)),0.12) && clear(sampleSegment(s.a,s.b,(d+2)/s.length,side*((s.line.width || 7)/2+0.18)),0.12)) put('curbs',p,0.07,s.angle,4,0.14,0.2);
    }
  }
  const colors = { 'lane dashes':'#e8e2c8', crosswalks:'#eeeadd', curbs:'#aaa99e', lamps:'#515a58', benches:'#80694e', litterbins:'#59635b', planters:'#9c8371' };
  const meshesByName = {};
  for (const [name, items] of Object.entries(entries)) {
    if (!items.length) continue;
    const geometry=furnitureGeometry(name,colors[name]);
    const vertexColors=geometry.hasAttribute('color');
    const material=new THREE.MeshStandardMaterial({color:vertexColors ? '#ffffff' : colors[name],vertexColors,roughness:0.9,side:name==='litterbins' ? THREE.DoubleSide : THREE.FrontSide});
    geometries.push(geometry); materials.push(material);
    const mesh=new THREE.InstancedMesh(geometry,material,items.length), dummy=new THREE.Object3D();
    mesh.name=name;
    items.forEach(([x,y,z,angle,sx,sy,sz],i)=>{
      dummy.position.set(x,y,z); dummy.rotation.set(0,angle,0); dummy.scale.set(sx,sy,sz); dummy.updateMatrix(); mesh.setMatrixAt(i,dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate=true; mesh.receiveShadow=true; group.add(mesh);
    meshesByName[name] = mesh;
  }
  let lampGlow = null, lampGlowMaterial = null;
  if (entries.lamps.length) {
    const glowGeo = new THREE.ConeGeometry(4.2, 4.7, 10, 1, true);
    glowGeo.translate(0, -2.35, 0);
    lampGlowMaterial = new THREE.MeshBasicMaterial({
      color: '#ffcf7d', transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    geometries.push(glowGeo); materials.push(lampGlowMaterial);
    lampGlow = new THREE.InstancedMesh(glowGeo, lampGlowMaterial, entries.lamps.length);
    lampGlow.name = 'streetlamp glow';
    lampGlow.visible = false;
    const dummy = new THREE.Object3D();
    entries.lamps.forEach(([x, , z, angle], i) => {
      dummy.position.set(x + Math.cos(angle) * 0.88, 4.72, z - Math.sin(angle) * 0.88);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      lampGlow.setMatrixAt(i, dummy.matrix);
    });
    lampGlow.instanceMatrix.needsUpdate = true;
    group.add(lampGlow);
  }
  if (city?.destructibles) {
    const zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
    entries.lamps.forEach(([x, y, z, angle], i) => {
      city.destructibles.registerProp({
        id: `lamp-${i}`,
        kind: 'lamp',
        x, y, z, yaw: angle,
        hx: 0.24, hy: 2.5, hz: 0.24, radius: 0.34,
        collider: lampColliders[i] || null,
        onHide() {
          if (meshesByName.lamps) { meshesByName.lamps.setMatrixAt(i, zeroMatrix); meshesByName.lamps.instanceMatrix.needsUpdate = true; }
          if (lampGlow) { lampGlow.setMatrixAt(i, zeroMatrix); lampGlow.instanceMatrix.needsUpdate = true; }
        },
      });
    });
    entries.benches.forEach(([x, y, z, angle], i) => {
      city.destructibles.registerProp({
        id: `bench-${i}`,
        kind: 'bench',
        x, y, z, yaw: angle,
        hx: 0.85, hy: 0.45, hz: 0.30, radius: 0.85,
        collider: benchColliders[i] || null,
        onHide() {
          if (meshesByName.benches) { meshesByName.benches.setMatrixAt(i, zeroMatrix); meshesByName.benches.instanceMatrix.needsUpdate = true; }
        },
      });
    });
    entries.litterbins.forEach(([x, y, z, angle], i) => {
      city.destructibles.registerProp({
        id: `litterbin-${i}`,
        kind: 'litterbin',
        x, y, z, yaw: angle,
        hx: 0.28, hy: 0.42, hz: 0.28, radius: 0.36,
        onHide() {
          if (meshesByName.litterbins) { meshesByName.litterbins.setMatrixAt(i, zeroMatrix); meshesByName.litterbins.instanceMatrix.needsUpdate = true; }
        },
      });
    });
    entries.planters.forEach(([x, y, z, angle], i) => {
      city.destructibles.registerProp({
        id: `planter-${i}`,
        kind: 'planter',
        x, y, z, yaw: angle,
        hx: 0.44, hy: 0.35, hz: 0.44, radius: 0.52,
        onHide() {
          if (meshesByName.planters) { meshesByName.planters.setMatrixAt(i, zeroMatrix); meshesByName.planters.instanceMatrix.needsUpdate = true; }
        },
      });
    });
  }
  return {
    update() {},
    setLighting(night = 0, blackout = 0) {
      if (!lampGlow || !lampGlowMaterial) return;
      const strength = Math.max(0, Math.min(1, night)) * (1 - Math.max(0, Math.min(1, blackout)) * 0.92);
      lampGlow.visible = strength > 0.02;
      lampGlowMaterial.opacity = strength * 0.2;
    },
    dispose() {
      for (const collider of colliders) { if (collider?.isValid?.()) world.removeCollider(collider,true); }
      group.removeFromParent(); geometries.forEach(g=>g.dispose()); materials.forEach(m=>m.dispose());
    }
  };
}
