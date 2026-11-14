import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createLife } from '../src/life/index.js';

function setup(roads) {
  const scene=new THREE.Scene();
  const life=createLife({scene,city:{spawn:new THREE.Vector3(),roads,paths:[],buildings:[],waterAreas:[]}});
  return {life,group:scene.getObjectByName('Ambient life')};
}
function transform(mesh,index=0) {
  const matrix=new THREE.Matrix4(), position=new THREE.Vector3(), rotation=new THREE.Quaternion();
  mesh.getMatrixAt(index,matrix); matrix.decompose(position,rotation,new THREE.Vector3());
  return {position,forward:new THREE.Vector3(0,0,1).applyQuaternion(rotation)};
}
const cross=[{points:[[-60,0],[60,0]],width:8},{points:[[0,-60],[0,60]],width:8}];
const far={position:new THREE.Vector3(1000,1000,1000)};

test('pedestrians pause and yield along their existing safe path, ignoring flights overhead',()=>{
  const a=setup(cross), b=setup(cross);
  const head=a.group.getObjectByName('Pedestrian heads'), other=b.group.getObjectByName('Pedestrian heads');
  const start=transform(head), player=start.position.clone().addScaledVector(start.forward,1.7); player.y=1.05;
  a.life.update(.1,{position:player},0);
  b.life.update(.1,{position:player.clone().setY(10)},0);
  assert.ok(transform(head).position.distanceTo(start.position)<.001,'pauses for the nearby player');
  assert.ok(transform(other).position.distanceTo(start.position)>.05,'keeps walking below an airborne player');
  for(let i=0;i<15;i++) a.life.update(.1,{position:player},i/10);
  const after=transform(head).position;
  assert.ok(after.distanceTo(player)>start.position.distanceTo(player),'moves away after pausing');
  assert.ok(Math.abs(after.z-start.position.z)<.001,'stays on the sampled path');
  a.life.dispose(); b.life.dispose();
});

test('cars yield to a heroine in their lane at street level, but not overhead',()=>{
  const a=setup(cross), b=setup(cross);
  const car=a.group.children.find(o=>o.name==='Car bodies'), other=b.group.children.find(o=>o.name==='Car bodies');
  const start=transform(car), player=start.position.clone().addScaledVector(start.forward,3); player.y=1.05;
  a.life.update(.1,{position:player},0);
  b.life.update(.1,{position:player.clone().setY(10)},0);
  assert.ok(transform(car).position.distanceTo(start.position)<.001,'stops for the player');
  assert.ok(transform(other).position.distanceTo(start.position)>.1,'continues beneath the player');
  a.life.dispose(); b.life.dispose();
});

test('visible signals share the phase that stops and releases approaching cars',()=>{
  const {life,group}=setup(cross), posts=group.getObjectByName('Traffic signal posts');
  const red=group.getObjectByName('Traffic signal red'), green=group.getObjectByName('Traffic signal green');
  assert.ok(posts && red && green);
  let index=-1;
  for(let i=0;i<posts.count;i++) {const p=transform(posts,i).position; if(p.x>0 && p.z<0 && Math.abs(p.x-4.8)<.1) index=i;}
  assert.ok(index>=0,'signal faces the northbound approach');
  assert.ok(transform(red,index).position.z<transform(posts,index).position.z,'lens faces approaching traffic');
  const color=new THREE.Color(); red.getColorAt(index,color); const redBefore=color.r;
  green.getColorAt(index,color); const greenBefore=color.g;
  const car=group.children.filter(o=>o.name==='Car bodies')[2];
  for(let i=0;i<60;i++) life.update(.1,far,0);
  const stopped=transform(car).position;
  life.update(.1,far,0);
  assert.ok(transform(car).position.distanceTo(stopped)<.001,'car waits at red');
  life.update(.1,far,7);
  red.getColorAt(index,color); assert.ok(color.r<redBefore);
  green.getColorAt(index,color); assert.ok(color.g>greenBefore);
  assert.ok(transform(car).position.distanceTo(stopped)>.1,'car moves when its signal turns green');
  life.dispose();
});
