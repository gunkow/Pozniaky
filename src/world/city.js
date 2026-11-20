import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { treePositions, groundUV, chestnutFoliage } from './landscape.js';
import { createLandmarkFacades, hasLandmarkFacade } from './facades.js';
import { createWater } from './water.js';
import { createWaterSplashes } from './splashes.js';
import { createFish } from './fish.js';
import { createSkyTram } from './sky-tram.js';
import { createPlaces, isBridgePath, placeClear, shorelineTrees } from './places.js';
import { createDestructibles } from '../physics/destructibles.js';
import {
  attachFarFacadeNightShader,
  attachWindowGlowShader,
  buildingNightScale,
  createPanopticonController,
  encodeWindowNightScale,
  lightingMix,
} from './window-lighting.js';

export function lonLatToWorld(lon, lat, origin) {
  return [(lon - origin.lon) * 111320 * Math.cos(origin.lat * Math.PI / 180), (origin.lat - lat) * 111320];
}

function inRing([x, z], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[j];
    if ((az > z) !== (bz > z) && x < (bx-ax)*(z-az)/(bz-az)+ax) inside = !inside;
  }
  return inside;
}

export function wallOutsideNormal(feature, a, b) {
  const dx = b[0]-a[0], dz = b[1]-a[1], length = Math.hypot(dx, dz);
  if (!length) return null;
  const nx = -dz/length, nz = dx/length, x = (a[0]+b[0])/2, z = (a[1]+b[1])/2;
  const solid = p => inRing(p, feature.points) && !(feature.holes || []).some(h => inRing(p, h));
  for (const offset of [0.02, 0.1, 0.5]) {
    const left = solid([x+nx*offset, z+nz*offset]), right = solid([x-nx*offset, z-nz*offset]);
    if (left !== right) return left ? [-nx, -nz] : [nx, nz];
  }
  return null;
}

function chooseSpawn(features) {
  const solid = (f, p) => inRing(p, f.points) && !(f.holes || []).some(h => inRing(p, h));
  const usable = features.filter(f => f.points.length >= 3 && f.height > 0).map(f => ({
    ...f, minX: Math.min(...f.points.map(p => p[0])), maxX: Math.max(...f.points.map(p => p[0])),
    minZ: Math.min(...f.points.map(p => p[1])), maxZ: Math.max(...f.points.map(p => p[1]))
  }));
  const candidates = [];
  for (const f of usable) {
    if (f.priority !== 1 || f.height < 15 || f.height > 40) continue;
    for (let i=0; i<f.points.length; i++) {
      const a = f.points[i], b = f.points[(i+1)%f.points.length];
      if (Math.hypot(b[0]-a[0],b[1]-a[1]) < 6) continue;
      const normal = wallOutsideNormal(f,a,b);
      if (!normal) continue;
      const x = (a[0]+b[0])/2-normal[0]*2.5, z = (a[1]+b[1])/2-normal[1]*2.5;
      if (![[0,0],[-0.8,0],[0.8,0],[0,-0.8],[0,0.8]].every(([dx,dz]) => solid(f,[x+dx,z+dz]))) continue;
      for (const other of usable) {
        if (other === f || other.height < f.height+10 || x < other.minX-115 || x > other.maxX+115 || z < other.minZ-115 || z > other.maxZ+115) continue;
        for (let j=0;j<other.points.length;j++) {
          const c = other.points[j], d = other.points[(j+1)%other.points.length], dx = d[0]-c[0], dz = d[1]-c[1], len2 = dx*dx+dz*dz;
          if (len2 < 9) continue;
          const t = Math.max(0.1,Math.min(0.9,((x-c[0])*dx+(z-c[1])*dz)/len2));
          const tx = c[0]+dx*t, tz = c[1]+dz*t, horizontal = Math.hypot(tx-x,tz-z), ty = other.height-1.5;
          if (horizontal < 15 || Math.hypot(horizontal,ty-f.height-1.1) > 115) continue;
          // The target should lie in front of the exit wall, not across the source roof.
          if ((tx-x)*normal[0]+(tz-z)*normal[1] <= 0) continue;
          candidates.push({ point: new THREE.Vector3(x,f.height,z), target: new THREE.Vector3(tx,ty,tz), score: Math.hypot(x,z)+Math.abs(horizontal-65)*2 });
        }
      }
    }
  }
  candidates.sort((a,b) => a.score-b.score);
  for (const candidate of candidates) {
    const a = candidate.point, b = candidate.target;
    const obstacles = usable.filter(f => f.maxX >= Math.min(a.x,b.x) && f.minX <= Math.max(a.x,b.x) && f.maxZ >= Math.min(a.z,b.z) && f.minZ <= Math.max(a.z,b.z));
    const steps = Math.ceil(a.distanceTo(b));
    let clear = true;
    for (let i=0;i<steps && clear;i++) {
      const t = i/steps, x = a.x+(b.x-a.x)*t, z = a.z+(b.z-a.z)*t, y = a.y+1.1+(b.y-a.y-1.1)*t;
      clear = !obstacles.some(f => y < f.height && x > f.minX && x < f.maxX && z > f.minZ && z < f.maxZ && solid(f,[x,z]));
    }
    if (clear) return candidate;
  }
  return null;
}

function shapeFor(feature) {
  const ring = points => points.map(([x, z]) => new THREE.Vector2(x, -z));
  const shape = new THREE.Shape(ring(feature.points));
  for (const hole of feature.holes || []) shape.holes.push(new THREE.Path(ring(hole)));
  return shape;
}

function surfaceGeometry(feature, height = 0) {
  const geometry = new THREE.ShapeGeometry(shapeFor(feature));
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, height, 0);
  return geometry;
}

function lineGeometry(lines, width, y) {
  const positions = [];
  for (const line of lines) {
    const w = (line.width || width) / 2;
    for (let i = 1; i < line.points.length; i++) {
      const [x1, z1] = line.points[i - 1], [x2, z2] = line.points[i];
      const len = Math.hypot(x2 - x1, z2 - z1);
      if (!len) continue;
      const dx = (z2 - z1) / len * w, dz = (x1 - x2) / len * w;
      positions.push(x1+dx,y,z1+dz, x2+dx,y,z2+dz, x2-dx,y,z2-dz, x1+dx,y,z1+dz, x2-dx,y,z2-dz, x1-dx,y,z1-dz);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export async function createCity({ scene, world, RAPIER, quality = 'high' }) {
  const response = await fetch('/data/poz.json');
  if (!response.ok) throw new Error(`Unable to load local OSM city data: ${response.status}`);
  const data = await response.json();
  const group = new THREE.Group();
  group.name = 'Pozniaky — © OpenStreetMap contributors';
  group.userData.exteriorDetail = 'Procedural approximation; details and entrances are not surveyed';
  scene.add(group);
  const geometries = [], materials = [], textures = [], colliders = [], extraDistances = [];
  const destructibles = createDestructibles({ scene: group, world, RAPIER });
  const material = (color, extra = {}) => {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.92, ...extra });
    materials.push(m); return m;
  };
  const add = (geometry, mat) => {
    geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.receiveShadow = true;
    group.add(mesh); return mesh;
  };
  const addCollider = desc => {
    const collider = world.createCollider(desc);
    colliders.push(collider); return collider;
  };
  const groundMaterials = ['#78845c','#555a5b','#aaa79c'].map(color => material(color,{side:THREE.DoubleSide}));
  if (typeof window !== 'undefined') await Promise.all(['leafy_grass','asphalt_02','concrete_pavement'].map(async (name,i) => {
    try {
      const [map,normalMap] = await Promise.all(['diff','nor_gl'].map(async channel => {
        const texture=await new THREE.TextureLoader().loadAsync(`/assets/ground/${name}_${channel}_1k.jpg`);
        texture.wrapS=texture.wrapT=THREE.RepeatWrapping; texture.anisotropy=4;
        if (channel==='diff') texture.colorSpace=THREE.SRGBColorSpace;
        textures.push(texture);return texture;
      }));
      Object.assign(groundMaterials[i],{map,normalMap,normalScale:new THREE.Vector2(.35,.35)});
      groundMaterials[i].color.set(i===0?'#cfdfb6':'#ffffff');
    } catch (error) { console.warn(`Ground texture ${name} unavailable; using solid colour.`,error); }
  }));
  const xs = data.boundary.map(p => p[0]), zs = data.boundary.map(p => p[1]);
  const bounds = { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
  const minX=bounds.minX-200, maxX=bounds.maxX+200, minZ=bounds.minZ-200, maxZ=bounds.maxZ+200;
  const groundShape=shapeFor({points:[[minX,minZ],[maxX,minZ],[maxX,maxZ],[minX,maxZ]],holes:data.water.map(w=>w.points)});
  const ground = new THREE.ShapeGeometry([groundShape,...data.water.flatMap(w=>(w.holes || []).map(points=>shapeFor({points})))]);
  ground.rotateX(-Math.PI / 2);
  add(groundUV(ground), groundMaterials[0]).name='courtyard ground';
  addCollider(RAPIER.ColliderDesc.cuboid((bounds.maxX-bounds.minX+400)/2, 0.1, (bounds.maxZ-bounds.minZ+400)/2).setTranslation((bounds.minX+bounds.maxX)/2, -0.1, (bounds.minZ+bounds.maxZ)/2));
  function surfaces(items, mat, y) {
    const parts = items.map(item => surfaceGeometry(item, y));
    if (!parts.length) return;
    const merged = mergeGeometries(parts);
    parts.forEach(p => p.dispose());
    return add(groundUV(merged), mat);
  }
  if (data.water.length) {
    const bedMaterial=material('#293c32',{side:THREE.DoubleSide}), bank=[];
    surfaces(data.water, bedMaterial, -1.5).name='lake bed';
    for (const lake of data.water) for (const ring of [lake.points,...(lake.holes || [])]) {
      for (let i=0;i<ring.length;i++) {
        const [x,z]=ring[i], [nx,nz]=ring[(i+1)%ring.length];
        bank.push(x,0,z, nx,0,nz, x,-1.5,z, nx,0,nz, nx,-1.5,nz, x,-1.5,z);
      }
    }
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(bank,3)); geometry.computeVertexNormals();
    add(geometry,bedMaterial).name='lake bank';
  }
  surfaces(data.green, groundMaterials[0], 0.005);
  add(groundUV(lineGeometry(data.roads, 7, 0.03)), groundMaterials[1]).name='asphalt roads';
  add(groundUV(lineGeometry(data.paths.filter(p => !isBridgePath(p)), 2.1, 0.04)), groundMaterials[2]).name='paved paths';
  const palette = ['#d2c5b0', '#c3bbb0', '#c9b6a0', '#c6c4b6', '#d5c4ac', '#b9c1be'];
  const shellMaterial = material('#ffffff', { vertexColors: true });
  const buildings = [], colliderBuildings = new Map(), anchorPoints = [];
  const shellBatches = new Map(), shellTileSize = 600, buildingShadows = [];
  const detailTiles = new Map(), tileSize = 200, tileRadius = Math.SQRT2 * tileSize / 2;
  const tileKey = (x, z) => `${Math.floor(x/tileSize)},${Math.floor(z/tileSize)}`;
  function getTile(key) {
    if (!detailTiles.has(key)) {
      const [x,z] = key.split(',').map(Number);
      const tile = { group: new THREE.Group(), x: (x+0.5)*tileSize, z: (z+0.5)*tileSize, distances: [], facade: null, shadowCasters: [] };
      detailTiles.set(key, tile); group.add(tile.group);
    }
    return detailTiles.get(key);
  }
  const shellColors = palette.map(c => new THREE.Color(c));
  const farFacades = new Map();
  const windows = [], balconies = [], openBalconyCandidates = [], acCandidates = [], seams = [], bands = [], parapets = [], rooftopUnits = [], canopies = [], plaques = [], priorityRoofs = [];
  let spawnCandidate = null, requestedSpawn = null;
  for (let n = 0; n < data.buildings.length; n++) {
    const f = data.buildings[n];
    if (f.points.length < 3 || !(f.height > 0)) continue;
    const shape = shapeFor(f);
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: f.height, bevelEnabled: false, curveSegments: 1 });
    geometry.rotateX(-Math.PI / 2);
    const minX = Math.min(...f.points.map(p => p[0])), maxX = Math.max(...f.points.map(p => p[0]));
    const minZ = Math.min(...f.points.map(p => p[1])), maxZ = Math.max(...f.points.map(p => p[1]));
    const building = { id: f.id, building: f.building, center: new THREE.Vector3((minX+maxX)/2, 0, (minZ+maxZ)/2), height: f.height, footprint: f.points, holes: f.holes, address: f.address, priority: f.priority, heightSource: f.heightSource, mesh: null };
    buildings.push(building);
    const bucket = n % palette.length;
    const color = shellColors[bucket];
    const colors = new Float32Array(geometry.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const shellKey = `${Math.floor(building.center.x/shellTileSize)},${Math.floor(building.center.z/shellTileSize)}`;
    if (!shellBatches.has(shellKey)) shellBatches.set(shellKey, []);
    shellBatches.get(shellKey).push({ geometry, building });
    const outer = f.points.map(([x,z]) => new THREE.Vector2(x, -z));
    const holes = (f.holes || []).map(h => h.map(([x,z]) => new THREE.Vector2(x, -z)));
    const verts = outer.concat(...holes);
    const triangles = THREE.ShapeUtils.triangulateShape(outer, holes);
    let winding = 0, convex = !holes.length;
    for (let i=0;i<outer.length;i++) {
      const a=outer[i],b=outer[(i+1)%outer.length],c=outer[(i+2)%outer.length];
      const cross=(b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x);
      if (Math.abs(cross)<1e-5) continue;
      if (winding && Math.sign(cross)!==winding) convex=false;
      winding=Math.sign(cross);
    }
    // Solid prisms push shallow penetrations outward; thin two-sided triangle walls can trap the player inside.
    const parts=convex?[outer]:triangles.map(tri=>tri.map(i=>verts[i]));
    let solidParts=0;
    for (const part of parts) {
      const vertices=new Float32Array(part.flatMap(p=>[p.x,0,-p.y,p.x,f.height,-p.y]));
      const desc=RAPIER.ColliderDesc.convexHull(vertices);
      if (!desc) continue;
      colliderBuildings.set(addCollider(desc).handle,building);solidParts++;
    }
    if (!solidParts) throw new Error(`Building ${f.id} has no valid collision volume`);
    let largest = null;
    for (const tri of triangles) {
      const [a,b,c] = tri.map(i => verts[i]);
      const area = Math.abs((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x));
      if (!largest || area > largest.area) largest = { area, point: new THREE.Vector3((a.x+b.x+c.x)/3, f.height, -(a.y+b.y+c.y)/3) };
    }
    if (largest) {
      anchorPoints.push(largest.point);
      if (f.priority === 1) {
        priorityRoofs.push(surfaceGeometry(f, f.height + 0.015));
        if (quality !== 'low' && largest.area > 120) {
          const {x, z} = largest.point;
          const solid = p => inRing(p, f.points) && !(f.holes || []).some(h => inRing(p, h));
          if ([[-1,-1],[-1,1],[1,-1],[1,1]].every(([dx,dz]) => solid([x+dx*2, z+dz*2]))) rooftopUnits.push([x, f.height+0.7, z, 0, 3, 1.4, 2.5]);
        }
        const edges = f.points.map((p, i) => [p, f.points[(i+1)%f.points.length]])
          .sort((a,b) => Math.hypot(b[1][0]-b[0][0], b[1][1]-b[0][1]) - Math.hypot(a[1][0]-a[0][0], a[1][1]-a[0][1]));
        for (const [a,b] of edges.slice(0, 3)) anchorPoints.push(new THREE.Vector3((a[0]+b[0])/2, f.height * 0.8, (a[1]+b[1])/2));
      }
      if (f.priority === 1 && f.height > 15 && largest.area > 100 && (!spawnCandidate || largest.area > spawnCandidate.area)) spawnCandidate = largest;
    }
    if (f.height >= 6) {
      let entrance = null;
      for (const ring of [f.points, ...(f.holes || [])]) for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i+1)%ring.length];
        const length = Math.hypot(b[0]-a[0], b[1]-a[1]), cols = Math.floor(length / 3.4);
        const normal = wallOutsideNormal(f, a, b);
        if (!normal || length < 1) continue;
        const [nx,nz] = normal, angle = Math.atan2(nx, nz);
        if (cols && !hasLandmarkFacade(f.id)) {
          const wall = new THREE.PlaneGeometry(length, f.height);
          const color = new THREE.Color(palette[bucket]);
          wall.setAttribute('color',new THREE.Float32BufferAttribute(Array.from({length:4},()=>color.toArray()).flat(),3));
          const uOff = ((n * 3 + i * 5) % 8) / 8;
          const vOff = ((n * 5 + i * 3) % 8) / 8;
          const uv = wall.getAttribute('uv');
          for (let j=0; j<uv.count; j++) uv.setXY(j, uv.getX(j)*length/(3.4*8) + uOff, uv.getY(j)*f.height/(3.1*8) + vOff);
          const farNight = buildingNightScale(f.building);
          wall.setAttribute('aNightScale', new THREE.Float32BufferAttribute([farNight, farNight, farNight, farNight], 1));
          wall.rotateY(angle);
          wall.translate((a[0]+b[0])/2+nx*0.025, f.height/2, (a[1]+b[1])/2+nz*0.025);
          const key = `${Math.floor((a[0]+b[0])/400)},${Math.floor((a[1]+b[1])/400)}`;
          if (!farFacades.has(key)) farFacades.set(key, { near: [], distant: [] });
          farFacades.get(key)[f.priority === 1 ? 'near' : 'distant'].push(wall);
        }
        if (f.priority !== 1) continue;
        const at = (t,y,offset,sx,sy,sz) => [a[0]+(b[0]-a[0])*t+nx*offset, y, a[1]+(b[1]-a[1])*t+nz*offset, angle,sx,sy,sz];
        if (f.building !== 'church' && f.building !== 'construction') {
          parapets.push(at(0.5, f.height+0.35, 0, length, 0.7, 0.18));
        }
        if (!cols) continue;
        // Hryhorenka 12 (way/336648844) has 3 surveyed entrances on the NW side (edges 15, 17, 19); edge 15 is entrance #1 right after the 2nd corner.
        if (ring === f.points && length > 8 && (f.id === 'way/336648844' ? i === 15 : !entrance || length > entrance.length)) entrance = {length, at};
        if (hasLandmarkFacade(f.id)) continue;
        seams.push(at(0.015, f.height/2, 0.04, 0.075, f.height, 0.04));
        bands.push(at(0.5, Math.min(3.1, f.height-0.15), 0.05, length, 0.14, 0.06));
        const floors = Math.min(40, Math.floor((f.height-0.2) / 3.1));
        const nightCategory = encodeWindowNightScale(f.building);
        for (let col = 0; col < cols; col++) for (let floor = 0; floor < floors; floor++) {
          const t = (col+0.5)/cols, y = 1.6+floor*3.1;
          // Alternating enclosed balcony stacks leave enough plain windows to read as apartments.
          if (floor > 0 && (col+n)%4 === 0 && f.building === 'apartments') {
            const balcony = [...at(t,y,0.27,1,1,1), nightCategory];
            if (f.height >= 25 && (col+floor+n)%3 === 0) openBalconyCandidates.push(balcony);
            else balconies.push(balcony);
          } else {
            windows.push([...at(t,y,0.12,1,1,1), nightCategory]);
            if (f.building === 'apartments' && f.height >= 25 && floor > 0 && (col*3+floor+n)%11 === 0)
              acCandidates.push(at(t,y-1.18,0.25,1,1,1));
          }
        }
      }
      if (entrance && f.address) {
        if (f.id === 'way/336648844') {
          const [x,,z] = entrance.at(.5, 0, 6, 1, 1, 1), [tx,,tz] = entrance.at(.5, 0, 0, 1, 1, 1);
          requestedSpawn = {point:new THREE.Vector3(x,0,z), target:new THREE.Vector3(tx,10,tz)};
        } else {
          canopies.push(entrance.at(0.5, 3.15, 0.75, 3, 0.18, 1.5));
          plaques.push({ transform: entrance.at(0.5 + 1.9/entrance.length, 2.3, 0.12, 1, 1, 1), text: f.address });
        }
      }
    }
  }
  const selectedSpawn = requestedSpawn || chooseSpawn(data.buildings);
  if (selectedSpawn) {
    spawnCandidate = selectedSpawn;
    anchorPoints.push(selectedSpawn.target.clone());
  }
  const nearSpawn = e => spawnCandidate && Math.hypot(e[0]-spawnCandidate.point.x,e[2]-spawnCandidate.point.z) < 700;
  const openBalconies = openBalconyCandidates.filter(nearSpawn);
  windows.push(...openBalconies.map(e => [e[0]-Math.sin(e[3])*0.15,e[1],e[2]-Math.cos(e[3])*0.15,e[3],e[4],e[5],e[6],e[7]]));
  balconies.push(...openBalconyCandidates.filter(e => !nearSpawn(e)));
  const airConditioners = acCandidates.filter(nearSpawn);
  // Shells use larger batches than facade details to limit draw calls in the main pass.
  for (const batch of shellBatches.values()) {
    const merged = mergeGeometries(batch.map(b => b.geometry));
    merged.computeBoundingBox();
    const mesh = add(merged, shellMaterial);
    mesh.name = 'building shells';
    buildingShadows.push(mesh);
    for (const b of batch) { b.building.mesh = mesh; b.geometry.dispose(); }
  }
  shellBatches.clear();
  if (priorityRoofs.length) {
    const roofGeometry = mergeGeometries(priorityRoofs);
    priorityRoofs.forEach(g => g.dispose());
    add(roofGeometry, material('#a59f91', { side: THREE.DoubleSide }));
  }
  let facadeMaterial = null;
  if (farFacades.size) {
    const size = 256, cell = 32;
    const pixels = new Uint8Array(size * size * 4);
    const emissivePixels = new Uint8Array(size * size * 4);
    const cellHash = (a, b) => {
      const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
      return s - Math.floor(s);
    };
    const cellGlow = Array.from({ length: 64 }, (_, idx) => {
      const col = idx % 8, row = Math.floor(idx / 8), room = col >> 1;
      const pick = cellHash(room, row) * 0.7 + cellHash(col + 19, row + 7) * 0.3;
      if (pick > 0.38) return null;
      const tintH = cellHash(room + 5, row + 13);
      const brightH = cellHash(room + 23, row + 3);
      const k = 0.48 + 0.52 * brightH;
      const base = tintH < 0.72
        ? [245 + 10 * brightH, 182 + 30 * brightH, 88 + 38 * brightH]
        : tintH < 0.92
          ? [174, 212, 246]
          : [228, 148, 72];
      return base.map(v => Math.min(255, Math.round(v * k)));
    });
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const lx = x & (cell - 1), ly = y & (cell - 1);
      const col = x >> 5, row = y >> 5;
      const frame = lx >= 7 && lx < 25 && ly >= 6 && ly < 26;
      const glass = lx >= 9 && lx < 23 && ly >= 8 && ly < 24 && lx !== 15 && lx !== 16;
      const color = glass ? [118,150,157] : frame ? [245,243,235] : ly < 1 ? [215,211,203] : [255,255,255];
      const offset = (y * size + x) * 4;
      pixels.set([...color, 255], offset);
      const glow = glass ? cellGlow[row * 8 + col] : null;
      emissivePixels.set(glow ? [...glow, 255] : [0, 0, 0, 255], offset);
    }
    const texture = new THREE.DataTexture(pixels, size, size);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = THREE.SRGBColorSpace; texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter; texture.magFilter = THREE.LinearFilter; texture.needsUpdate = true;
    const emissiveTexture = new THREE.DataTexture(emissivePixels, size, size);
    emissiveTexture.wrapS = emissiveTexture.wrapT = THREE.RepeatWrapping;
    emissiveTexture.colorSpace = THREE.SRGBColorSpace; emissiveTexture.generateMipmaps = true;
    emissiveTexture.minFilter = THREE.LinearMipmapLinearFilter; emissiveTexture.magFilter = THREE.LinearFilter; emissiveTexture.needsUpdate = true;
    textures.push(texture, emissiveTexture);
    facadeMaterial = material('#ffffff', {
      map: texture, emissive: '#ffffff', emissiveMap: emissiveTexture, emissiveIntensity: 0,
      vertexColors: true, side: THREE.DoubleSide,
    });
    attachFarFacadeNightShader(facadeMaterial);
    for (const [key, layers] of farFacades) for (const [layer, parts] of Object.entries(layers)) {
      if (!parts.length) continue;
      const geometry = mergeGeometries(parts); parts.forEach(g => g.dispose());
      geometries.push(geometry);
      const mesh = new THREE.Mesh(geometry, facadeMaterial); mesh.name = layer === 'near' ? 'distant facades' : 'district facades'; mesh.receiveShadow = true;
      const tile = getTile(key);
      if (layer === 'near') tile.facade = mesh;
      tile.group.add(mesh);
    }
  }
  function detailInstances(name, geometry, mat, entries, distance = 300) {
    geometries.push(geometry);
    const tiles = new Map();
    const refs = new Array(entries.length);
    entries.forEach((e, idx) => {
      const key = tileKey(e[0], e[2]);
      if (!tiles.has(key)) tiles.set(key, []);
      tiles.get(key).push({ entry: e, idx });
    });
    const dummy = new THREE.Object3D();
    for (const [key, items] of tiles) {
      const tile = getTile(key);
      const mesh = new THREE.InstancedMesh(geometry, mat, items.length);
      mesh.name = name;
      if (name.startsWith('tree ')) tile.shadowCasters.push(mesh);
      mesh.receiveShadow = true;
      mesh.userData.buildingDetail = !name.startsWith('tree ') && !name.includes('chestnut');
      items.forEach(({ entry: [x,y,z,angle,sx,sy,sz], idx }, i) => {
        dummy.position.set(x,y,z); dummy.rotation.set(0,angle,0); dummy.scale.set(sx,sy,sz);
        dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix);
        refs[idx] = { mesh, index: i };
      });
      mesh.instanceMatrix.needsUpdate = true;
      tile.group.add(mesh); tile.distances.push([mesh,distance]);
    }
    return refs;
  }
  function mergedBoxes(parts) {
    const boxes = parts.map(([w,h,d,x,y,z]) => {
      const g = new THREE.BoxGeometry(w,h,d); g.translate(x,y,z); return g;
    });
    const result = mergeGeometries(boxes); boxes.forEach(g => g.dispose()); return result;
  }
  const frameParts = [[1.8,0.1,0,0.9],[1.8,0.1,0,-0.9],[0.1,1.9,-0.85,0],[0.1,1.9,0.85,0],[0.08,1.7,0,0]].map(([w,h,x,y]) => {
    const g = new THREE.PlaneGeometry(w,h); g.translate(x,y,0); return g;
  });
  const frame = mergeGeometries(frameParts); frameParts.forEach(g => g.dispose());
  detailInstances('window frames', frame, material('#ded8c8', { side: THREE.DoubleSide }), windows);
  const windowGlassMat = material('#66828a', { side: THREE.DoubleSide, roughness: 0.4, emissive: '#000000', emissiveIntensity: 0 });
  const windowUniforms = attachWindowGlowShader(windowGlassMat, 'city-window');
  detailInstances('window glass', new THREE.PlaneGeometry(1.62,1.68), windowGlassMat, windows.map(e => [e[0]-Math.sin(e[3])*0.03,e[1],e[2]-Math.cos(e[3])*0.03,e[3],e[4],e[5],e[7] ?? 1]));
  const balconyFrame = mergedBoxes([[2,0.18,0.62,0,1.12,0],[2,0.25,0.62,0,-1.05,0],[0.14,2,0.62,-0.93,0,0],[0.14,2,0.62,0.93,0,0],[0.1,1.9,0.08,0,0,0.31]]);
  detailInstances('enclosed balconies', balconyFrame, material('#e0d9ca'), balconies);
  const balconyGlassMat = material('#86a0a1', { side: THREE.DoubleSide, roughness: 0.38, emissive: '#000000', emissiveIntensity: 0 });
  const balconyUniforms = attachWindowGlowShader(balconyGlassMat, 'city-balcony');
  detailInstances('balcony glass', new THREE.PlaneGeometry(1.72,1.83), balconyGlassMat, balconies.map(e => [e[0]+Math.sin(e[3])*0.32,e[1],e[2]+Math.cos(e[3])*0.32,e[3],e[4],e[5],e[7] ?? 1]));
  // Approximate open balcony slabs and rails, not surveyed individual apartments.
  const openBalcony = mergedBoxes([[2.05,0.18,0.9,0,-1.05,0.14],[2.05,0.08,0.08,0,0.05,0.55],
    [0.08,1.05,0.08,-0.96,-0.5,0.55],[0.08,1.05,0.08,0.96,-0.5,0.55],
    [0.05,1.05,0.05,-0.48,-0.5,0.55],[0.05,1.05,0.05,0,-0.5,0.55],[0.05,1.05,0.05,0.48,-0.5,0.55]]);
  detailInstances('open balconies', openBalcony, material('#bcb5a7'), openBalconies, 500);
  const acUnit = mergedBoxes([[0.9,0.55,0.4,0,0,0],[0.65,0.32,0.025,0,0,0.21]]);
  detailInstances('air conditioners', acUnit, material('#d4d3ca'), airConditioners, 500);
  const trim = material('#a99e90');
  detailInstances('panel seams', new THREE.BoxGeometry(1,1,1), trim, seams);
  detailInstances('facade bands', new THREE.BoxGeometry(1,1,1), trim, bands);
  detailInstances('roof parapets', new THREE.BoxGeometry(1,1,1), material('#c4baab'), parapets);
  const equipment = mergedBoxes([[1,1,1,0,0,0],[1.08,0.08,1.08,0,0.54,0],[0.45,0.3,0.06,0,0,0.53]]);
  const roofEquipment = rooftopUnits.filter(e => !spawnCandidate || Math.hypot(e[0]-spawnCandidate.point.x,e[2]-spawnCandidate.point.z)>5);
  detailInstances('roof service units', equipment, material('#aaa69c'), roofEquipment);
  for (const [x,y,z,,sx,sy,sz] of roofEquipment) {
    addCollider(RAPIER.ColliderDesc.cuboid(sx/2, sy/2, sz/2).setTranslation(x,y,z));
  }
  if (spawnCandidate) {
    const distance = e => (e[0]-spawnCandidate.point.x)**2 + (e[2]-spawnCandidate.point.z)**2;
    const selected = plaques.map((p,i) => ({p, canopy: canopies[i]})).sort((a,b) => distance(a.canopy)-distance(b.canopy)).slice(0,32);
    plaques.splice(0,plaques.length,...selected.map(v => v.p));
    canopies.splice(0,canopies.length,...selected.map(v => v.canopy));
  }
  detailInstances('entrance canopies', new THREE.BoxGeometry(1,1,1), material('#7f8987'), canopies);
  // These doors are placed beneath representative canopies, not mapped as exact entrances.
  const doors = canopies.map(e => [e[0]-Math.sin(e[3])*0.59,1.25,e[2]-Math.cos(e[3])*0.59,e[3],1,1,1]);
  const doorGeometry = mergedBoxes([[1.85,2.5,0.06,0,0,0],[0.05,2.5,0.06,0,0,0.05]]);
  detailInstances('entrance doors', doorGeometry, material('#52696c'), doors, 500);
  // Canvas is optional in headless tests; every plaque uses a real OSM address.
  if (plaques.length && typeof document !== 'undefined') {
    const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 64 * plaques.length;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#e5e2d5'; ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.fillStyle = '#304e60'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = 'bold 25px sans-serif';
      plaques.forEach((p,i) => ctx.fillText(p.text,256,i*64+32,480));
      const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
      const parts = plaques.map((p,i) => {
        const g = new THREE.PlaneGeometry(2.4,0.45), uv = g.getAttribute('uv');
        for (let j=0;j<uv.count;j++) uv.setY(j, 1-(i+1)/plaques.length + uv.getY(j)/plaques.length);
        const [x,y,z,angle] = p.transform; g.rotateY(angle); g.translate(x,y,z); return g;
      });
      const merged = mergeGeometries(parts); parts.forEach(g => g.dispose());
      add(merged, material('#ffffff', { map: texture, side: THREE.DoubleSide }));
      textures.push(texture);
    }
  }
  const baseTrees = treePositions(data).filter(([x,z]) => placeClear([x,z]) && (!requestedSpawn || Math.hypot(x-requestedSpawn.point.x,z-requestedSpawn.point.z)>6));
  const treePoints = [...baseTrees, ...shorelineTrees(data, baseTrees)];
  const trunks = [], branches = [], crowns = [], foliage = [], flowersWhite = [], flowersPink = [];
  const treeRecords = [];
  treePoints.forEach(([x,z],i) => {
    const scale = 0.85 + (i%5)*0.07, rotation = (i*2.399) % (Math.PI*2);
    const rec = {
      x, z, scale, rotation,
      trunkIdx: trunks.length,
      foliageIdx: foliage.length,
      branchIdxs: [],
      crownIdxs: [],
      whiteIdxs: [],
      pinkIdxs: [],
      collider: null,
    };
    trunks.push([x,2*scale,z,rotation,scale,scale,scale]);
    foliage.push([x,0,z,rotation,scale,scale,scale]);
    rec.collider = addCollider(RAPIER.ColliderDesc.cylinder(2*scale,.34*scale).setTranslation(x,2*scale,z));
    for (let j=0;j<4;j++) {
      const angle = rotation+j*Math.PI/2, dx = Math.sin(angle), dz = Math.cos(angle);
      rec.branchIdxs.push(branches.length);
      branches.push([x+dx*0.8*scale,4.1*scale,z+dz*0.8*scale,angle,scale,scale,scale]);
      rec.crownIdxs.push(crowns.length);
      crowns.push([x+dx*1.5*scale,(6.4+(j%2)*0.6)*scale,z+dz*1.5*scale,angle,scale,scale*(0.92+(j%2)*0.14),scale]);
    }
    rec.crownIdxs.push(crowns.length);
    crowns.push([x,7.4*scale,z,rotation,scale,scale,scale]);
    if (i%3 !== 0) for (let j=0;j<18;j++) {
      const angle = rotation+j*2.399, radius = (1.1+(j%4)*0.53)*scale;
      const flower = [x+Math.sin(angle)*radius,(7.2+(j%5)*0.35)*scale,z+Math.cos(angle)*radius,angle,scale,scale,scale];
      if (j%5 === 0) { rec.pinkIdxs.push(flowersPink.length); flowersPink.push(flower); }
      else { rec.whiteIdxs.push(flowersWhite.length); flowersWhite.push(flower); }
    }
    treeRecords.push(rec);
  });
  const bark = material('#786552'), leaves = material('#537342');
  const trunkRefs = detailInstances('tree trunks', new THREE.CylinderGeometry(0.25,0.38,4,6), bark, trunks, 1200);
  const branch = new THREE.CylinderGeometry(0.10,0.19,2.8,5); branch.rotateX(Math.PI/4);
  const branchRefs = detailInstances('tree branches', branch, bark, branches, 900);
  const crownRefs = detailInstances('tree crowns', new THREE.IcosahedronGeometry(1.55,1), leaves, crowns, 1200);
  const foliageRefs = detailInstances('tree foliage', chestnutFoliage(), material('#ffffff',{vertexColors:true,side:THREE.DoubleSide}), foliage, 120);
  const whiteRefs = detailInstances('white chestnut blossoms', new THREE.ConeGeometry(0.12,0.38,6), material('#f2eee3'), flowersWhite, 350);
  const pinkRefs = detailInstances('pink chestnut blossoms', new THREE.ConeGeometry(0.11,0.35,6), material('#e9b7bd'), flowersPink, 350);
  const zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  treeRecords.forEach((rec, i) => {
    const targets = [
      trunkRefs[rec.trunkIdx],
      foliageRefs[rec.foliageIdx],
      ...rec.branchIdxs.map(idx => branchRefs[idx]),
      ...rec.crownIdxs.map(idx => crownRefs[idx]),
      ...rec.whiteIdxs.map(idx => whiteRefs[idx]),
      ...rec.pinkIdxs.map(idx => pinkRefs[idx]),
    ].filter(Boolean);
    destructibles.registerTree({
      id: `tree-${i}`,
      x: rec.x,
      z: rec.z,
      scale: rec.scale,
      rotation: rec.rotation,
      collider: rec.collider,
      onHide() {
        for (const t of targets) {
          t.mesh.setMatrixAt(t.index, zeroMatrix);
          t.mesh.instanceMatrix.needsUpdate = true;
        }
      },
    });
  });
  const spawn = spawnCandidate ? spawnCandidate.point.clone().add(new THREE.Vector3(0, 1.1, 0)) : new THREE.Vector3(0, 1.1, 0);
  const spawnTarget = selectedSpawn?.target.clone() || null;
  const waterAreas = data.water;
  const places = createPlaces({
    data,
    RAPIER,
    add,
    addCollider,
    material,
    textures,
    asphaltMaterial: groundMaterials[1],
    pavementMaterial: groundMaterials[2],
    destructibles,
    registerDetailMesh: (mesh, cx, cz, limit = 1400) => {
      group.add(mesh);
      geometries.push(mesh.geometry);
      extraDistances.push([mesh, cx, cz, limit]);
    },
  });
  const landmarkFacades = createLandmarkFacades({scene:group,buildings});
  const panopticon = createPanopticonController(buildings, [windowUniforms, balconyUniforms, landmarkFacades.uniforms], hasLandmarkFacade);
  const water = createWater({scene:group,city:{waterAreas,buildings,roads:data.roads,paths:data.paths,spawn}});
  const splashes = createWaterSplashes({scene:group,waterAreas});
  const fish = createFish({scene:group,waterAreas,splashes});
  const skyTram = createSkyTram({
    scene: group, world, RAPIER, destructibles,
    cruiseY: Math.max(90, ...buildings.map(b => b.height + 12)),
  });
  let curNight = 0, curDusk = 0, curBlackout = 0;
  const landmarks = [
    ...data.water.filter(w => w.name).map(w => ({ label: w.name, position: new THREE.Vector3(w.points[0][0], 0, w.points[0][1]) })),
    ...places.landmarks,
  ];
  return { group, buildings, colliderBuildings, anchorPoints, roofServiceUnits: roofEquipment, spawn, spawnTarget, roads: data.roads, paths: data.paths, waterAreas, bounds, landmarks, origin: data.origin, destructibles, splashes, fish, skyTram, parcelLockers: places.parcelLockers || [], panopticon,
    setQuality(value) { quality = value; },
    setLighting(night = 0, blackout = 0, dusk = 0, flash = 0) {
      curNight = night;
      curDusk = dusk;
      curBlackout = blackout;
      const mix = lightingMix(night, blackout);
      windowUniforms.uWindowNight.value = mix.main;
      windowUniforms.uWindowBackup.value = mix.backup;
      balconyUniforms.uWindowNight.value = mix.main;
      balconyUniforms.uWindowBackup.value = mix.backup;
      if (facadeMaterial) facadeMaterial.emissiveIntensity = mix.far * 0.78;
      landmarkFacades.setLighting?.(night, blackout);
      splashes.setLighting(night, dusk, flash);
    },
    step(dt, state, input) {
      skyTram.step(dt, state?.tram, input, curDusk > .15 || curNight > .12);
    },
    update(dt, playerPosition, playerState = null, camera = null) {
      landmarkFacades.update(dt,playerPosition,quality);
      water.update(dt,playerPosition,quality);
      splashes.update(dt,playerPosition,quality);
      fish.update(dt,playerPosition,quality);
      panopticon.update(dt, playerState || (playerPosition ? { position: playerPosition, mode: 'ground' } : null), camera, curDusk, curNight, curBlackout);
      if (!playerPosition) return;
      const facadeDistance = quality === 'high' ? 300 : 160;
      const shadowRange = (quality === 'high' ? 100 : 70) * Math.min(4.5, Math.sqrt(Math.max(1, playerState?.scale || 1)));
      const { x, z } = playerPosition;
      for (const mesh of buildingShadows) {
        const { min, max } = mesh.geometry.boundingBox;
        const dx = Math.max(0, min.x-x, x-max.x), dz = Math.max(0, min.z-z, z-max.z);
        mesh.castShadow = quality !== 'low' && Math.hypot(dx, dz) < shadowRange;
      }
      for (const tile of detailTiles.values()) {
        const dx = Math.abs(tile.x-x), dz = Math.abs(tile.z-z);
        const distance = Math.hypot(dx, dz);
        const castsShadow = quality !== 'low' &&
          Math.hypot(Math.max(0, dx-tileSize/2), Math.max(0, dz-tileSize/2)) < shadowRange;
        for (const mesh of tile.shadowCasters) mesh.castShadow = castsShadow;
        for (const [mesh, limit] of tile.distances) mesh.visible = mesh.userData.buildingDetail
          ? quality !== 'low' && distance < Math.min(limit, facadeDistance) + tileRadius
          : distance < limit * (quality === 'high' ? 1 : .65) + tileRadius && (quality !== 'low' || !(mesh.name.includes('blossoms') || mesh.name==='tree foliage'));
        if (tile.facade) tile.facade.visible = quality === 'low' || distance >= facadeDistance + tileRadius;
      }
      for (const [mesh, cx, cz, limit] of extraDistances) {
        mesh.visible = Math.hypot(cx - playerPosition.x, cz - playerPosition.z) < limit * (quality === 'high' ? 1 : .65);
      }
    },
    dispose() { destructibles.dispose(); landmarkFacades.dispose(); water.dispose(); splashes.dispose(); fish.dispose(); skyTram.dispose(); for (const collider of colliders) { if (collider?.isValid?.()) world.removeCollider(collider, true); } group.removeFromParent(); geometries.forEach(g => g.dispose()); materials.forEach(m => m.dispose()); textures.forEach(t => t.dispose()); }
  };
}
