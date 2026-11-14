import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { createLife } from '../src/life/index.js';
import { groundClear, sampleSegment, safeSegments, advanceWithSeparation, intersection, trafficLinks, trafficPoint, advanceTraffic, trafficStep } from '../src/life/routes.js';

test('offset sampling and route splitting avoid footprints, water and courtyard edges', () => {
  assert.deepEqual(sampleSegment([0,0],[10,0],.5,2),[5,2]);
  assert.equal(sampleSegment([1,1],[1,1],.5),null);
  const building={footprint:[[7,-2],[9,-2],[9,2],[7,2]]};
  const water={points:[[15,-1],[16,-1],[16,1],[15,1]]};
  const pieces=safeSegments([0,0],[24,0],0,[building,water],.5);
  assert.ok(pieces.length>=2);
  for(const [a,b] of pieces) for(let t=0;t<=1;t+=.02) assert.ok(groundClear(sampleSegment(a,b,t),[building,water],.45));
  const courtyard={footprint:[[-5,-5],[5,-5],[5,5],[-5,5]],holes:[[[-2,-2],[2,-2],[2,2],[-2,2]]]};
  assert.ok(groundClear([0,0],[courtyard],.5));
  assert.ok(!groundClear([1.8,0],[courtyard],.5));
  assert.ok(!groundClear([3,0],[courtyard]));
});

test('traffic respects a forward gap and finds crossing routes', () => {
  assert.equal(advanceWithSeparation(10,4,[20],7),13);
  assert.equal(advanceWithSeparation(10,4,[15],7),10);
  assert.equal(advanceWithSeparation(10,4,[2],7),14);
  assert.equal(intersection([0,0],[10,0],[5,-5],[5,5]),.5);
  assert.equal(intersection([0,0],[10,0],[0,2],[10,2]),null);
});

test('life populates a real local city, offers grain only at ground level, and disposes', async () => {
  const data=JSON.parse(await readFile(new URL('../public/data/poz.json',import.meta.url)));
  const buildings=data.buildings.map(b=>{const xs=b.points.map(p=>p[0]),zs=b.points.map(p=>p[1]); return {...b,footprint:b.points,center:new THREE.Vector3((Math.min(...xs)+Math.max(...xs))/2,0,(Math.min(...zs)+Math.max(...zs))/2)};});
  const scene=new THREE.Scene(), messages=[], spawn=new THREE.Vector3(344.7967,50.7,622.5267);
  const life=createLife({scene,city:{spawn,buildings,roads:data.roads,paths:data.paths,waterAreas:data.water},onMessage:m=>messages.push(m)});
  const m=life.metrics();
  assert.ok(m.pedestrians>0 && m.pigeons>0 && m.cars>0 && m.grandma && m.feeder);
  const people=life.people();
  assert.equal(new Set(people.map(p=>p.appearance.style)).size,4);
  assert.ok(new Set(people.map(p=>p.appearance.skin)).size>=3 && new Set(people.map(p=>p.appearance.shirt)).size>=4);
  assert.ok(people.every(p=>p.appearance.height>=1.62 && p.appearance.height<=1.98));
  assert.ok(m.npcDraws<=12 && m.npcTriangles<36000,'24 varied people stay within the crowd rendering budget');
  const group=scene.getObjectByName('Ambient life');
  assert.ok(group.children.some(o=>o.isInstancedMesh && o.name==='Pigeon wings'));
  const instances=group.children.filter(o=>o.isInstancedMesh);
  assert.ok(instances.length<40,'crowds and pigeons remain batched');
  for(const [name,count] of [['Pedestrian heads',m.pedestrians],['Walking legs',m.pedestrians*4],['Pedestrian eyes',m.pedestrians*2],['Pigeon bodies',m.pigeons],['Pigeon wings',m.pigeons*2]]) {
    assert.equal(group.getObjectByName(name).count,count,name);
  }
  const feeder=group.getObjectByName('Pigeon feeder'), balcony=group.getObjectByName('Grandma balcony');
  assert.ok(feeder && balcony);
  assert.ok(Math.hypot(feeder.position.x-spawn.x,feeder.position.z-spawn.z)<60);
  assert.ok(Math.hypot(balcony.position.x-spawn.x,balcony.position.z-spawn.z)<60);
  const front=balcony.localToWorld(new THREE.Vector3(0,1.5,3));
  life.update(.1,{position:front},.1);
  assert.equal(messages.length,1,'grandma reacts on an accessible outward approach');
  messages.length=0;
  const state={position:new THREE.Vector3(feeder.position.x,1.05,feeder.position.z)};
  assert.match(life.getInteraction(state),/зерна/);
  assert.equal(life.getInteraction({position:state.position.clone().add(new THREE.Vector3(0,10,0))}),'');
  life.interact(state); assert.ok(life.metrics().grain); assert.equal(messages.length,1);
  life.update(.1,state,1);
  const wings=group.getObjectByName('Pigeon wings'); const matrix=new THREE.Matrix4(); wings.getMatrixAt(0,matrix);
  life.update(.1,state,1.1); const after=new THREE.Matrix4(); wings.getMatrixAt(0,after);
  assert.notDeepEqual(matrix.elements,after.elements,'nearby player makes pigeons animate');
  for(const mesh of instances) for(let i=0;i<mesh.count;i++) {
    mesh.getMatrixAt(i,matrix);
    assert.ok(matrix.elements.every(Number.isFinite),`${mesh.name} instance ${i} has a finite transform`);
  }
  life.dispose(); assert.equal(scene.children.length,0);
});

test('empty city is supported without creating invalid instances', () => {
  const scene=new THREE.Scene(),life=createLife({scene,city:{spawn:new THREE.Vector3(),roads:[],paths:[],buildings:[],waterAreas:[]}});
  assert.equal(life.getInteraction({position:new THREE.Vector3()}),'');
  life.update(.016,{position:new THREE.Vector3()},0); life.dispose(); assert.equal(scene.children.length,0);
});


test('cars follow connected road sections and turn around continuously at a dead end', () => {
  const road={points:[[0,0],[30,0],[60,0]],width:8}, routes=[];
  for(let i=1;i<road.points.length;i++) for(const direction of [1,-1]) {
    const a=sampleSegment(road.points[i-1],road.points[i],0,-2*direction);
    const b=sampleSegment(road.points[i-1],road.points[i],1,-2*direction);
    routes.push({a,b,length:30,direction,line:road,index:i});
  }
  const links=trafficLinks(routes,[]);
  const car={route:routes[0],position:27};
  let previous=trafficPoint(car), sawSecond=false, sawReturn=false;
  for(let i=0;i<400;i++) {
    advanceTraffic(car,.5,links);
    const p=trafficPoint(car);
    assert.ok(Math.hypot(p[0]-previous[0],p[1]-previous[1])<=.501,'car must not jump');
    assert.ok(Math.abs(p[1])<=3.1,'car remains on the road');
    if(p[0]>28 && p[0]<32) assert.ok(Math.abs(Math.abs(p[1])-2)<.01,'joining a straight road stays in its lane');
    if(car.route.index===2) sawSecond=true;
    if(sawSecond && car.route.direction===-1) sawReturn=true;
    previous=p;
  }
  assert.ok(sawSecond,'follows the next segment');
  assert.ok(sawReturn,'turns onto the returning lane');
});

test('cars give way to pedestrians in their path and keep moving for people beside it', () => {
  assert.equal(trafficStep([0,0],[1,0],1,[],[[5,0]]),.5);
  assert.equal(trafficStep([0,0],[1,0],1,[],[[4,0]]),0);
  assert.equal(trafficStep([0,0],[1,0],1,[],[[4,3]]),1);
  assert.equal(trafficStep([0,0],[1,0],1,[[7.5,0]],[]),.5);
  assert.equal(trafficStep([0,0],[1,0],1,[],[[-2,0]]),1);
});


test('traffic does not enter a turnaround blocked by a building', () => {
  const road={points:[[0,0],[30,0]],width:8};
  const routes=[1,-1].map(direction=>({a:sampleSegment(road.points[0],road.points[1],0,-2*direction),b:sampleSegment(road.points[0],road.points[1],1,-2*direction),length:30,direction,line:road,index:1}));
  const building={footprint:[[26,-5],[31,-5],[31,5],[26,5]]};
  const links=trafficLinks(routes,[building]);
  assert.equal(links.size,0,'a route without a safe return must not be used');
});
