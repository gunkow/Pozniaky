import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createStreets } from '../src/world/streets.js';
import { groundClear, segmentDistance } from '../src/life/routes.js';

await RAPIER.init();
const line=(a,b,type='secondary',width=10)=>({points:[a,b],type,width});
const fixture={
  spawn: {x:0,z:0},
  roads: [line([-100,0],[100,0]),line([0,-100],[0,100])],
  paths: [line([-90,25],[90,25],null,2)],
  buildings: [{footprint:[[-35,5],[-15,5],[-15,20],[-35,20]]}],
  waterAreas: [{points:[[25,5],[45,5],[45,20],[25,20]]}]
};

function inspect(city) {
  const scene=new THREE.Scene(), world=new RAPIER.World({x:0,y:-9.81,z:0});
  const streets=createStreets({scene,world,RAPIER,city});
  const group=scene.getObjectByName('streetscape'), found=new Map();
  const matrix=new THREE.Matrix4(), p=new THREE.Vector3(), rotation=new THREE.Quaternion(), scale=new THREE.Vector3();
  for (const mesh of group.children) {
    assert.ok(mesh.isInstancedMesh);
    for (const attribute of Object.values(mesh.geometry.attributes))
      assert.ok(attribute.array.every(Number.isFinite), `${mesh.name} geometry must be finite`);
    const positions=[];
    for (let i=0;i<mesh.count;i++) {
      mesh.getMatrixAt(i,matrix); matrix.decompose(p,rotation,scale);
      assert.ok([...p.toArray(),...rotation.toArray(),...scale.toArray()].every(Number.isFinite));
      positions.push([p.x,p.z]);
      assert.ok(groundClear([p.x,p.z],[...city.buildings,...city.waterAreas]), `${mesh.name} overlaps an obstacle`);
      if (['lamps','benches','litterbins','planters','curbs'].includes(mesh.name)) {
        for (const road of city.roads) for (let j=1;j<road.points.length;j++)
          assert.ok(segmentDistance([p.x,p.z],road.points[j-1],road.points[j]) >= (road.width || 7)/2, `${mesh.name} on road`);
      }
    }
    found.set(mesh.name,positions);
  }
  streets.update(1,{x:1,z:2});
  const colliderCount=world.colliders.len();
  let disposed=0;
  for (const mesh of group.children) { mesh.geometry.addEventListener('dispose',()=>disposed++); mesh.material.addEventListener('dispose',()=>disposed++); }
  streets.dispose();
  assert.equal(scene.children.length,0);
  assert.equal(world.colliders.len(),0);
  assert.equal(disposed,found.size*2);
  world.free();
  return {found,colliderCount};
}

test('streets follow crossings and keep objects clear, then release resources',()=>{
  const {found,colliderCount}=inspect(fixture);
  for (const name of ['lane dashes','crosswalks','curbs','lamps','benches','litterbins','planters']) assert.ok(found.get(name)?.length, name);
  assert.equal(colliderCount,found.get('lamps').length+found.get('benches').length);
  for (const [x,z] of found.get('crosswalks')) assert.ok(Math.hypot(x,z)<15);
});

test('real city data produces local details with finite, unobstructed placements', async()=>{
  const data=JSON.parse(await readFile(new URL('../public/data/poz.json',import.meta.url)));
  const {found,colliderCount}=inspect({spawn:{x:0,z:0},roads:data.roads,paths:data.paths,buildings:data.buildings,waterAreas:data.water});
  for (const name of ['lane dashes','crosswalks','curbs','lamps','benches','litterbins','planters']) assert.ok(found.get(name)?.length, name);
  assert.ok(colliderCount>0);
  for (const positions of found.values()) for (const [x,z] of positions) assert.ok(Math.hypot(x,z)<501);
});

test('furniture has open, recognizable silhouettes in the existing instance transforms',()=>{
  const scene=new THREE.Scene(), world=new RAPIER.World({x:0,y:-9.81,z:0});
  const streets=createStreets({scene,world,RAPIER,city:fixture});
  const group=scene.getObjectByName('streetscape');
  const furniture={lamps:[0.18,5,0.18],benches:[1.7,0.9,0.55],litterbins:[0.45,0.84,0.45],planters:[0.8,0.7,0.8]};
  const models={};
  try {
    for (const [name,size] of Object.entries(furniture)) {
      const instances=group.getObjectByName(name);
      const mesh=new THREE.Mesh(instances.geometry,instances.material);
      mesh.scale.set(...size); mesh.position.y=size[1]/2; mesh.updateMatrixWorld();
      models[name]=mesh;
      assert.equal(mesh.material.vertexColors,true, `${name} needs visible material contrasts`);
      assert.equal(mesh.geometry.groups.length,0, `${name} should stay a single draw per instance batch`);
      const position=mesh.geometry.getAttribute('position'), vertex=new THREE.Vector3();
      for (let i=0;i<position.count;i++) {
        vertex.fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld);
        assert.ok(Math.hypot(vertex.x,vertex.z)<1.2, `${name} must fit its reserved clearance`);
      }
      const matrix=new THREE.Matrix4(), p=new THREE.Vector3(), rotation=new THREE.Quaternion(), scale=new THREE.Vector3();
      for (let i=0;i<instances.count;i++) {
        instances.getMatrixAt(i,matrix); matrix.decompose(p,rotation,scale);
        for (let axis=0;axis<3;axis++) assert.ok(Math.abs(scale.getComponent(axis)-size[axis])<1e-6);
        assert.ok(Math.abs(p.y-size[1]/2)<1e-6);
      }
    }
    const ray=(name,origin,direction)=>new THREE.Raycaster(new THREE.Vector3(...origin),new THREE.Vector3(...direction)).intersectObject(models[name])[0];
    assert.equal(ray('benches',[0,0.2,1],[0,0,-1]),undefined,'space below the seat must stay open');
    assert.ok(Math.abs(ray('benches',[0,1,0],[0,-1,0]).point.y-0.49)<1e-5,'seat at sitting height');
    assert.ok(ray('benches',[0,0.83,1],[0,0,-1]),'raised backrest');
    assert.ok(ray('benches',[0.64,0.2,1],[0,0,-1]),'separate supporting legs');
    assert.ok(ray('lamps',[0,2,1],[0,0,-1]),'pole');
    assert.ok(ray('lamps',[0.4,6,0],[0,-1,0]).point.y>4.8,'arm extends from pole');
    assert.ok(ray('lamps',[0.88,6,0],[0,-1,0]).point.y>4.8,'lamp head beyond arm');
    assert.ok(ray('litterbins',[0,1,0],[0,-1,0]).point.y<0.15,'open mouth exposes the bottom');
    assert.ok(ray('litterbins',[0.198,1,0],[0,-1,0]).point.y>0.75,'raised top rim');
    assert.equal(ray('litterbins',[0.2,1,0.2],[0,-1,0]),undefined,'round bin has no square corners');
    const foliage=ray('planters',[0,2,0.13],[0,-1,0]);
    assert.ok(foliage.point.y>0.85,'foliage rises above the planter');
    const color=models.planters.geometry.getAttribute('color');
    assert.ok(color.getY(foliage.face.a)>color.getX(foliage.face.a) && color.getY(foliage.face.a)>color.getZ(foliage.face.a),'foliage is green');
    assert.ok(ray('planters',[0.36,1,0.3],[0,-1,0]).point.y>0.5,'visible planter rim');
  } finally { streets.dispose(); world.free(); }
});
