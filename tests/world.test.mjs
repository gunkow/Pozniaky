import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createCity, lonLatToWorld, wallOutsideNormal } from '../src/world/city.js';
import { BUILDING_STYLES } from '../src/world/facades.js';
import { groundClear, inRing } from '../src/life/routes.js';
import { createTraversal } from '../src/player/traversal.js';

const data = JSON.parse(await readFile(new URL('../public/data/poz.json', import.meta.url)));
await RAPIER.init();

test('OSM data covers the expanded district and preserves height provenance', () => {
  assert.match(data.attribution, /OpenStreetMap/);
  assert.equal(data.sources.length, 5);
  const xs = data.boundary.map(([x]) => x), zs = data.boundary.map(([, z]) => z);
  assert.ok(Math.max(...xs) - Math.min(...xs) >= 4800);
  assert.ok(Math.max(...zs) - Math.min(...zs) >= 4000);
  assert.ok(data.buildings.length > 3500);
  assert.ok(data.buildings.filter(b => b.priority === 1).length > 250);
  assert.ok(data.buildings.some(b => b.heightSource === 'assumed'));
  assert.ok(data.buildings.some(b => b.heightSource === 'levels' && b.height > 50));
  assert.ok(data.paths.length > 4500);
  for (const street of ['Харківське шосе', 'вулиця Бориса Гмирі', 'проспект Павла Тичини']) {
    assert.ok(data.roads.some(road => road.name === street), street);
  }
  assert.ok(data.water.some(lake => lake.name === 'Тельбін'));
  assert.deepEqual(lonLatToWorld(data.origin.lon, data.origin.lat, data.origin), [0, 0]);
  assert.ok(lonLatToWorld(data.origin.lon + 0.001, data.origin.lat, data.origin)[0] > 70);
  assert.ok(lonLatToWorld(data.origin.lon, data.origin.lat + 0.001, data.origin)[1] < -111);
});

test('city creates matching colliders and a safe spawn near Hryhorenka 12, then disposes', async () => {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const scene = new THREE.Scene();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => data });
  try {
    const city = await createCity({ scene, world, RAPIER, quality: 'high' });
    assert.equal(city.buildings.length, data.buildings.length);
    assert.equal(new Set(city.colliderBuildings.values()).size, city.buildings.length);
    assert.ok(city.anchorPoints.length > 1500);
    assert.ok(Math.abs(city.spawn.y-1.1)<.001);
    let windowCount = 0, detailMeshes = [], facades = [];
    city.group.traverse(o => { if (o.name === 'distant facades') facades.push(o); if (o.isInstancedMesh) { detailMeshes.push(o); if (o.name === 'window glass') windowCount += o.count; } });
    assert.ok(windowCount > 1000, 'P1 facades use instanced windows');
    assert.ok(facades.length > 0 && facades.every(mesh => mesh.material.map?.isDataTexture));
    assert.ok(facades.every(mesh => mesh.geometry.getAttribute('uv').count === mesh.geometry.getAttribute('position').count));
    city.update(0, {x: 1e6, z: 1e6});
    assert.ok(detailMeshes.filter(mesh=>mesh.name!=='landmark facade').every(mesh => !mesh.visible));
    assert.equal(detailMeshes.filter(mesh=>mesh.name==='landmark facade' && mesh.visible).length,Object.keys(BUILDING_STYLES).length,'landmark windows remain visible at a distance');
    assert.deepEqual(city.waterAreas,data.water,'lake islands survive city integration');
    assert.equal(city.group.getObjectByName('lakes and shores').children.filter(mesh=>mesh.name.startsWith('water:')).length,data.water.length);
    const soil=city.group.getObjectByName('courtyard ground'), bed=city.group.getObjectByName('lake bed');
    const surfaceRay=new THREE.Raycaster();
    for (const lake of data.water) {
      const xs=lake.points.map(p=>p[0]), zs=lake.points.map(p=>p[1]);
      for (let i=0;i<8;i++) for (let j=0;j<8;j++) {
        const x=Math.min(...xs)+(Math.max(...xs)-Math.min(...xs))*(i+.37)/8;
        const z=Math.min(...zs)+(Math.max(...zs)-Math.min(...zs))*(j+.41)/8;
        const land=groundClear([x,z],data.water);
        surfaceRay.set(new THREE.Vector3(x,3,z),new THREE.Vector3(0,-1,0));
        assert.equal(surfaceRay.intersectObject(soil).length>0,land,`soil coverage at ${x}, ${z}`);
        assert.equal(surfaceRay.intersectObject(bed).length>0,!land,`lake bed coverage at ${x}, ${z}`);
      }
    }
    const bank=city.group.getObjectByName('lake bank');
    for (const lake of data.water) for (const ring of [lake.points,...(lake.holes || [])]) {
      const [a,b]=ring, dx=b[0]-a[0], dz=b[1]-a[1], length=Math.hypot(dx,dz);
      if (!length) continue;
      const normal=new THREE.Vector3(-dz/length,0,dx/length);
      surfaceRay.set(new THREE.Vector3((a[0]+b[0])/2,-.75,(a[1]+b[1])/2).add(normal),normal.clone().negate());
      assert.ok(surfaceRay.intersectObject(bank).some(hit=>hit.distance<1.01),'lake and island shores enclose the submerged space');
    }
    assert.ok(facades.every(mesh => mesh.visible), 'distant buildings retain textured walls');
    city.update(0, city.spawn);
    assert.ok(detailMeshes.some(mesh => mesh.visible));
    const shells = [...new Set(city.buildings.map(building => building.mesh))];
    const trees = detailMeshes.filter(mesh => mesh.name.startsWith('tree '));
    for (const meshes of [shells, trees]) {
      assert.ok(meshes.some(mesh => mesh.castShadow), 'nearby city geometry casts shadows');
      assert.ok(meshes.some(mesh => !mesh.castShadow), 'distant city geometry skips shadows');
    }
    assert.ok(shells.every(mesh => mesh.visible && mesh.receiveShadow), 'shadow culling preserves visible buildings');
    assert.ok(facades.some(mesh => !mesh.visible) && facades.some(mesh => mesh.visible), 'near and distant facade LODs coexist');
    for (const facade of facades) {
      const windows = facade.parent.children.find(mesh => mesh.name === 'window glass');
      if (windows) assert.notEqual(facade.visible, windows.visible, 'a tile switches between detailed and textured windows');
    }
    const outerFacades=[];
    city.group.traverse(o=>{if(o.name==='district facades')outerFacades.push(o);});
    assert.ok(outerFacades.length>0, 'district outside P1 also has readable facades');
    city.setQuality('low'); city.update(0,city.spawn);
    assert.ok([...shells, ...trees].every(mesh => !mesh.castShadow));
    assert.ok(detailMeshes.filter(mesh=>mesh.userData.buildingDetail).every(mesh=>!mesh.visible));
    assert.ok(facades.every(mesh=>mesh.visible), 'low detail keeps windows through textured facades');
    city.setQuality('high'); city.update(0,city.spawn);
    world.step();
    for (const id of ['way/30172779', 'way/28220873']) {
      const addedBuilding = city.buildings.find(b => b.id === id);
      assert.ok(addedBuilding, `expanded district includes ${id}`);
      const { x, z } = addedBuilding.center;
      const roofRay = new RAPIER.Ray({ x, y: addedBuilding.height + 5, z }, { x: 0, y: -1, z: 0 });
      const roofHit = world.castRay(roofRay, 6, true);
      assert.equal(city.colliderBuildings.get(roofHit?.collider.handle), addedBuilding);
    }
    const ray = new RAPIER.Ray({ x: city.spawn.x, y: city.spawn.y, z: city.spawn.z }, { x: 0, y: -1, z: 0 });
    const hit = world.castRay(ray, 2, true);
    assert.ok(hit && !city.colliderBuildings.has(hit.collider.handle), 'spawn must be above ground');
    assert.ok(Math.abs(hit.timeOfImpact - 1.1) < 0.05);
    const building = city.buildings.find(b=>b.id==='way/336648844');
    assert.ok(building && city.spawnTarget && city.spawnTarget.y > 8);
    const delta = city.spawnTarget.clone().sub(city.spawn), distance = delta.length();
    assert.ok(distance < 120);
    const targetHit = world.castRay(new RAPIER.Ray(city.spawn,delta.normalize()),distance+0.2,true);
    assert.ok(targetHit && Math.abs(targetHit.timeOfImpact-distance) < 0.1, 'higher neighbour must be visible from spawn');
    assert.equal(city.colliderBuildings.get(targetHit.collider.handle)?.id,building.id);
    const edgeDistance = Math.min(...building.footprint.map((a,i) => {
      const b = building.footprint[(i+1)%building.footprint.length], dx = b[0]-a[0], dz = b[1]-a[1];
      const t = Math.max(0,Math.min(1,((city.spawn.x-a[0])*dx+(city.spawn.z-a[1])*dz)/(dx*dx+dz*dz || 1)));
      return Math.hypot(city.spawn.x-a[0]-t*dx,city.spawn.z-a[1]-t*dz);
    }));
    assert.ok(edgeDistance >= 2 && edgeDistance < 7, 'spawn is near the building without touching its walls');
    for (const [height,radius] of [[1.05,.35],[1.225,.43]]) {
      const shape=new RAPIER.Capsule(height-radius,radius-.01);
      assert.equal(world.intersectionWithShape({x:city.spawn.x,y:city.spawn.y+height-1.05,z:city.spawn.z},{x:0,y:0,z:0,w:1},shape),null,'both heroes have clear space');
    }
    const handles = [...city.colliderBuildings.keys()];
    city.dispose();
    assert.equal(scene.children.length, 0);
    assert.ok(handles.every(h => !world.getCollider(h)));
  } finally { globalThis.fetch = oldFetch; world.free(); }
});

test('courtyard holes remain open in the physical footprint', async () => {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const scene = new THREE.Scene();
  const oldFetch = globalThis.fetch;
  const fixture = { ...data, boundary: [[-30,-30],[30,-30],[30,30],[-30,30]], roads: [], paths: [], water: [], green: [], trees: [], buildings: [{ id: 'test', points: [[-10,-10],[10,-10],[10,10],[-10,10]], holes: [[[-4,-4],[-4,4],[4,4],[4,-4]]], height: 20, priority: 1 }] };
  globalThis.fetch = async () => ({ ok: true, json: async () => fixture });
  try {
    const city = await createCity({ scene, world, RAPIER, quality: 'low' });
    world.step();
    const ray = (x,z) => world.castRay(new RAPIER.Ray({x,y:25,z}, {x:0,y:-1,z:0}), 30, true);
    assert.ok(city.colliderBuildings.has(ray(7,0).collider.handle));
    assert.ok(!city.colliderBuildings.has(ray(0,0).collider.handle), 'courtyard must not collide with the roof');
    assert.ok(Math.abs(25-ray(0,0).timeOfImpact)<.005,'the walkable courtyard is at ground level');
    const ground=city.group.getObjectByName('courtyard ground');
    ground.geometry.computeBoundingBox();
    assert.ok(Math.abs(ground.geometry.boundingBox.min.y)<.005,'visible soil meets the physical ground');
    city.dispose();
  } finally { globalThis.fetch = oldFetch; world.free(); }
});

test('a shallow wall penetration is pushed outside the solid building', async () => {
  const world=new RAPIER.World({x:0,y:0,z:0}),scene=new THREE.Scene(),oldFetch=globalThis.fetch;
  const points=[[-2.99,382.16],[29.26,461.62],[45.9,454.86],[13.65,375.4]];
  const fixture={...data,roads:[],paths:[],water:[],green:[],trees:[],buildings:[{id:'wall',points,height:49.6,priority:1}]};
  globalThis.fetch=async()=>({ok:true,json:async()=>fixture});
  try {
    const city=await createCity({scene,world,RAPIER,quality:'low'});
    const body=world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(29.775-.9265*.08,10,415.13+.376*.08).setCcdEnabled(true).lockRotations());
    world.createCollider(RAPIER.ColliderDesc.capsule(.7,.35).setFriction(0),body);
    for(let i=0;i<30;i++)world.step();
    const p=body.translation();
    assert.equal(inRing([p.x,p.z],points),false,'contact recovery must push toward the exterior, not further inside');
    city.dispose();
  } finally {globalThis.fetch=oldFetch;world.free();}
});

test('fast courtyard-corner impacts keep both characters outside the building volume', async () => {
  const world=new RAPIER.World({x:0,y:-22,z:0}),oldFetch=globalThis.fetch;
  const points=[[-10,-10],[10,-10],[10,10],[-10,10]],hole=[[-4,-4],[-4,4],[4,4],[4,-4]];
  const fixture={...data,roads:[],paths:[],water:[],green:[],trees:[],buildings:[{id:'ring',points,holes:[hole],height:20,priority:1}]};
  globalThis.fetch=async()=>({ok:true,json:async()=>fixture});
  try {
    const city=await createCity({scene:new THREE.Scene(),world,RAPIER,quality:'low'});
    city.spawn=new THREE.Vector3(2.9,10,-3.6);
    for(const character of ['hero','boxer']) for(const speed of [20,40,80,120]) {
      const input={keys:new Set(),pressed:new Set(),buttons:new Set(),yaw:Math.PI/2,pitch:0};
      const player=createTraversal({world,RAPIER,city,input,character});
      world.step();player.body.setLinvel({x:speed,y:0,z:0},true);
      for(let i=0;i<180;i++) {
        player.update(1/60);world.step();player.afterStep();
        const p=player.state.position,solid=inRing([p.x,p.z],points)&&!inRing([p.x,p.z],hole);
        assert.equal(solid,false,`${character}, ${speed}m/s, step ${i+1}: ${p.toArray()}`);
      }
      player.dispose();
    }
    city.dispose();
  } finally {globalThis.fetch=oldFetch;world.free();}
});


test('wall normals point out of solid for either winding and courtyard walls', () => {
  const outer = [[-10,-10],[10,-10],[10,10],[-10,10]];
  const hole = [[-4,-4],[-4,4],[4,4],[4,-4]];
  const solid = ([x,z]) => Math.abs(x)<10 && Math.abs(z)<10 && !(Math.abs(x)<4 && Math.abs(z)<4);
  for (const reversedOuter of [false,true]) for (const reversedHole of [false,true]) {
    const f = { points: reversedOuter ? [...outer].reverse() : outer, holes: [reversedHole ? [...hole].reverse() : hole] };
    for (const ring of [f.points,...f.holes]) for (let i=0; i<ring.length; i++) {
      const a=ring[i], b=ring[(i+1)%ring.length], n=wallOutsideNormal(f,a,b);
      assert.ok(n);
      const x=(a[0]+b[0])/2, z=(a[1]+b[1])/2;
      assert.equal(solid([x+n[0]*0.1,z+n[1]*0.1]), false);
      assert.equal(solid([x-n[0]*0.1,z-n[1]*0.1]), true);
    }
  }
});

test('window glass sits outside both outer and courtyard walls, with real address plaques', async () => {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const scene = new THREE.Scene(), oldFetch = globalThis.fetch, oldDocument = globalThis.document;
  const labels = [];
  const ctx = { fillRect() {}, fillText(text) { labels.push(text); } };
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  const fixture = { ...data, boundary: [[-30,-30],[30,-30],[30,30],[-30,30]], roads: [], paths: [], water: [], green: [], trees: [], buildings: [{ id: 'test', address: 'Урлівська 12', building: 'apartments', points: [[-10,10],[10,10],[10,-10],[-10,-10]], holes: [[[-4,-4],[-4,4],[4,4],[4,-4]]], height: 31, priority: 1 }] };
  globalThis.fetch = async () => ({ ok: true, json: async () => fixture });
  try {
    const city = await createCity({ scene, world, RAPIER });
    const solid = (x,z) => Math.abs(x)<10 && Math.abs(z)<10 && !(Math.abs(x)<4 && Math.abs(z)<4);
    let count = 0;
    city.group.traverse(mesh => {
      if (mesh.name !== 'window glass') return;
      const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), rotation = new THREE.Quaternion(), scale = new THREE.Vector3();
      for (let i=0;i<mesh.count;i++) {
        mesh.getMatrixAt(i,matrix); matrix.decompose(position,rotation,scale);
        const normal = new THREE.Vector3(0,0,1).applyQuaternion(rotation);
        assert.equal(solid(position.x,position.z),false);
        assert.equal(solid(position.x-normal.x*0.2,position.z-normal.z*0.2),true);
        count++;
      }
    });
    assert.ok(count > 0);
    const details = new Map();
    city.group.traverse(mesh => { if (mesh.isInstancedMesh) details.set(mesh.name, (details.get(mesh.name) || 0) + mesh.count); });
    for (const name of ['open balconies', 'air conditioners', 'roof parapets', 'entrance canopies', 'entrance doors'])
      assert.ok(details.get(name) > 0, `${name} must be instantiated`);
    assert.match(city.group.userData.exteriorDetail, /approximation/);
    assert.deepEqual(labels, ['Урлівська 12']);
    city.dispose();
  } finally { globalThis.fetch = oldFetch; globalThis.document = oldDocument; world.free(); }
});
