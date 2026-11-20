import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createHero } from '../src/characters/hero.js';
import { BOXER_BANDAGE_ORIGIN } from '../src/characters/boxer-model.js';

test('a failed optional model load leaves the scene untouched for a retry', async () => {
  const scene = new THREE.Scene();
  await assert.rejects(createHero({scene, character: 'boxer', allowFallback: false}));
  assert.equal(scene.children.length, 0);
});

test('boxer keeps his guard and shoots a persistent flat bandage from the wrapped fist',async()=>{
  const scene=new THREE.Scene(),hero=await createHero({scene,character:'boxer'});
  const state={position:new THREE.Vector3(2,1.225,3),halfHeight:1.225,heading:0,velocity:new THREE.Vector3(),speed:0,grounded:true,mode:'ground',anchor:null,landImpact:0};
  for(let i=0;i<10;i++)hero.update(.1,state);
  assert.equal(hero.root.position.y,0);
  const left=hero.root.getObjectByName('Forearm.L'),right=hero.root.getObjectByName('Forearm.R');
  assert.ok(left.rotation.x < -1.5 && right.rotation.x < -1.5,'both fists guard at rest');
  const bandage=scene.getObjectByName('Bandage'),mesh=bandage.children[0],buffer=mesh.geometry.attributes.position.array;
  assert.equal(bandage.children.length,2,'one ribbon and a tip');
  state.anchor=new THREE.Vector3(30,25,10);state.ropeLength=40;state.grounded=false;state.mode='swing';
  for(let i=0;i<10;i++)hero.update(.1,state);
  assert.ok(left.rotation.x < -1.5,'free arm retains its boxing guard in flight');
  assert.ok(hero.root.getObjectByName('Arm.R').rotation.x < -1.4 && hero.root.getObjectByName('Arm.R').rotation.x > -2.1,'throwing arm reaches forward-up');
  assert.ok(right.rotation.x < -0.5,'throwing forearm stays slightly bent');
  const origin=hero.getBraidOrigin(new THREE.Vector3());
  assert.ok(origin.distanceTo(right.localToWorld(new THREE.Vector3(...BOXER_BANDAGE_ORIGIN)))<1e-6);
  const vertex=i=>new THREE.Vector3().fromArray(buffer,i*3),center=new THREE.Vector3();
  for(let i=0;i<4;i++)center.add(vertex(i));center.multiplyScalar(.25);
  assert.ok(center.distanceTo(origin)<1e-5);
  assert.ok(Math.abs(vertex(0).distanceTo(vertex(1))-.17)<1e-5);
  assert.ok(Math.abs(vertex(1).distanceTo(vertex(2))-.018)<1e-5);
  assert.ok(bandage.getObjectByName('BraidTip').position.distanceTo(state.anchor)<1e-6);
  assert.equal(mesh.geometry.attributes.position.array,buffer);
  assert.ok(buffer.every(Number.isFinite));
  hero.setVisible(false);hero.update(.1,state);
  assert.equal(hero.root.visible,false);assert.equal(bandage.visible,false);
  state.anchor=null;hero.setVisible(true);hero.update(.1,state);
  assert.equal(bandage.visible,false,'changing back does not resurrect the previous tether');
  hero.dispose();assert.equal(scene.children.length,0);
});

test('boxer compresses into a deliberate landing and settles back into his guard',async()=>{
  const hero=await createHero({scene:new THREE.Scene(),character:'boxer'});
  const state={position:new THREE.Vector3(0,1.225,0),heading:0,velocity:new THREE.Vector3(),speed:0,grounded:true,mode:'ground',anchor:null,landImpact:0};
  for(let i=0;i<10;i++)hero.update(.1,state);
  const torso=hero.root.getObjectByName('Torso'),rest=torso.position.y;
  state.landImpact=24;hero.update(.1,state);state.landImpact=0;
  assert.ok(torso.position.y<rest-.15);
  assert.ok(hero.root.getObjectByName('Shin.L').rotation.x>.8);
  hero.update(.1,state);assert.ok(torso.position.y<rest-.1,'the heavy landing has a visible recovery');
  for(let i=0;i<25;i++)hero.update(.1,state);
  assert.ok(Math.abs(torso.position.y-rest)<.001);
  assert.ok(Math.abs(hero.root.getObjectByName('Shin.L').rotation.x)<.001);
  assert.ok(hero.root.getObjectByName('Forearm.L').rotation.x < -1.5);
  hero.dispose();
});

test('boxer disposes a shared texture once and removes its scene objects',async()=>{
  const scene=new THREE.Scene(),hero=await createHero({scene,character:'boxer'}),texture=new THREE.Texture();
  let mesh; hero.root.traverse(o=>{ if(o.isMesh && !mesh) mesh=o; });
  mesh.material.map=texture; mesh.material.normalMap=texture;
  let textures=0,materials=0,geometries=0;
  texture.addEventListener('dispose',()=>textures++);
  mesh.material.addEventListener('dispose',()=>materials++);
  mesh.geometry.addEventListener('dispose',()=>geometries++);
  hero.dispose();
  assert.equal(textures,1); assert.equal(materials,1); assert.equal(geometries,1);
  assert.equal(scene.children.length,0);
});
