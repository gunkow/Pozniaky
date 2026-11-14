import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createHero } from '../src/characters/hero.js';

test('exported heroine has animated pivots and feet at ground level', async () => {
  const data = await readFile(new URL('../public/assets/characters/hero.glb', import.meta.url));
  const gltf = await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '');
  const joints = Object.fromEntries(['Head', 'Torso', 'Crown', 'ArmL', 'ArmR', 'ForearmL', 'ForearmR', 'LegL', 'LegR', 'ShinL', 'ShinR'].map(name => [name,gltf.scene.getObjectByName(name)]));
  for (const [name,part] of Object.entries(joints)) {
    assert.ok(part,name);
    assert.ok(part.quaternion.angleTo(new THREE.Quaternion())<1e-6, `${name} exports in its rest pose`);
    assert.deepEqual(part.scale.toArray(),[1,1,1], `${name} has baked proportions`);
  }
  assert.equal(joints.Crown.parent,joints.Head); assert.equal(joints.Head.parent,joints.Torso);
  for (const side of ['L','R']) {
    assert.equal(joints[`Arm${side}`].parent,joints.Torso);
    assert.equal(joints[`Forearm${side}`].parent,joints[`Arm${side}`]);
    assert.equal(joints[`Leg${side}`].parent,joints.Torso);
    assert.equal(joints[`Shin${side}`].parent,joints[`Leg${side}`]);
  }
  let draws = 0, triangles = 0;
  gltf.scene.traverse(o => {
    if (!o.isMesh) return;
    draws += Array.isArray(o.material) ? o.geometry.groups.length : 1;
    triangles += (o.geometry.index?.count ?? o.geometry.attributes.position.count)/3;
    assert.equal(o.geometry.attributes.color.count,o.geometry.attributes.position.count,'authored colour survives export');
    for (const key of ['position','normal','color']) assert.ok(o.geometry.attributes[key].array.every(Number.isFinite),key);
  });
  assert.ok(draws < 35, `hero draw calls: ${draws}`);
  assert.ok(triangles < 120000, `hero triangle budget: ${triangles}`);
  const box = new THREE.Box3().setFromObject(gltf.scene);
  assert.ok(Math.abs(box.min.y) < .002, `feet: ${box.min.y}`);
  assert.ok(Math.abs(box.max.y-2.285)<.003, `height preserved: ${box.max.y}`);
  assert.ok(box.max.z > -box.min.z,'face and feet point +Z');
  const face=joints.Head.children.find(o=>o.isMesh), before=new THREE.Box3().setFromObject(face);
  joints.Crown.scale.setScalar(.2); joints.Crown.rotation.y=.9; gltf.scene.updateMatrixWorld(true);
  assert.ok(before.equals(new THREE.Box3().setFromObject(face)),'unwinding the crown leaves the portrait fixed');
  const json=JSON.parse(data.subarray(20,20+data.readUInt32LE(12)).toString());
  assert.equal((json.images||[]).length,0,'the portrait contains no source photographs');
  assert.ok((json.buffers||[]).every(buffer=>!buffer.uri),'asset loads entirely offline');
});

test('fallback positions the rig and extends and retracts three persistent strands', async () => {
  const scene = new THREE.Scene(); const hero = await createHero({scene});
  const state = {position:new THREE.Vector3(2,4,3), heading:Math.PI/2, speed:3, grounded:true, mode:'ground', anchor:null, landImpact:0};
  hero.update(.1,state);
  let fallbackDraws=0; hero.root.traverse(o=>{ if(o.isMesh) fallbackDraws++; });
  assert.ok(fallbackDraws < 35, `fallback draw calls: ${fallbackDraws}`);
  assert.equal(hero.root.position.y,2.95);
  const origin=hero.getBraidOrigin(new THREE.Vector3()); assert.ok(origin.y>4.9);
  const braid=scene.getObjectByName('Braid'); assert.equal(braid.visible,false);
  const buffers=braid.children.slice(0,3).map(mesh=>mesh.geometry.attributes.position.array);
  state.anchor=new THREE.Vector3(12,12,5); state.mode='swing'; state.grounded=false;
  for(let i=0;i<4;i++) hero.update(.1,state);
  assert.equal(braid.visible,true);
  assert.ok(hero.root.getObjectByName('Crown').scale.x < .5, 'crown visibly unwinds as the tether extends');
  assert.ok(braid.getObjectByName('BraidTip').position.distanceTo(state.anchor)<1e-6);
  assert.notEqual(hero.root.getObjectByName('Arm.L').rotation.x,0);
  for(let i=0;i<3;i++) { assert.equal(braid.children[i].geometry.attributes.position.array,buffers[i]); assert.ok(buffers[i].every(Number.isFinite)); }
  state.anchor=null; for(let i=0;i<4;i++) hero.update(.1,state);
  assert.equal(braid.visible,false);
  assert.equal(hero.root.getObjectByName('Crown').scale.x,1);
  hero.dispose(); assert.equal(scene.children.length,0);
});

test('long braid has bounded twist, slack only when available, and a responsive swing pose', async () => {
  const scene=new THREE.Scene(); const hero=await createHero({scene});
  const state={position:new THREE.Vector3(0,1.05,0), heading:0, velocity:new THREE.Vector3(8,0,6), speed:10, grounded:false, mode:'swing', anchor:new THREE.Vector3(100,1.05,0), ropeLength:100, landImpact:0};
  for(let i=0;i<10;i++) hero.update(.1,state);
  const braid=scene.getObjectByName('Braid'), meshes=braid.children.slice(0,3);
  assert.equal(braid.children.length,4);
  const buffers=meshes.map(m=>m.geometry.attributes.position.array);
  const ring=(strand,i)=>{
    const result=new THREE.Vector3(), data=buffers[strand];
    for(let j=0;j<6;j++) result.add(new THREE.Vector3().fromArray(data,(i*7+j)*3));
    return result.multiplyScalar(1/6);
  };
  const center=i=>ring(0,i).add(ring(1,i)).add(ring(2,i)).multiplyScalar(1/3);
  const tautOrigin=hero.getBraidOrigin(new THREE.Vector3());
  const tautMid=center(60); const straightMid=tautOrigin.clone().lerp(state.anchor,.5);
  assert.ok(Math.abs(tautMid.y-straightMid.y)<.001, 'taut braid stays straight');
  const torso=hero.root.getObjectByName('Torso'); assert.ok(torso.rotation.z<-.05, 'leans against sideways velocity');
  const checkTwist=()=>{
    for(let i=20;i<100;i++) {
      const a=ring(0,i).sub(center(i)), b=ring(0,i+1).sub(center(i+1));
      assert.ok(a.angleTo(b)<.7, `twist undersampled at ring ${i}`);
    }
  };
  checkTwist();
  state.ropeLength=110;
  for(let i=0;i<5;i++) hero.update(.1,state);
  const slackOrigin=hero.getBraidOrigin(new THREE.Vector3());
  assert.ok(center(60).y<slackOrigin.clone().lerp(state.anchor,.5).y-.5, 'available rope sags');
  assert.ok(center(0).distanceTo(slackOrigin)<.001);
  assert.ok(center(120).distanceTo(state.anchor)<.001);
  state.anchor.set(500,1.05,0); state.ropeLength=500; hero.update(.1,state);
  assert.ok(braid.getObjectByName('BraidTip').position.distanceTo(state.anchor)<1e-6);
  checkTwist();
  state.anchor.set(0,101.05,0); state.ropeLength=100; hero.update(.1,state);
  checkTwist();
  for(let i=0;i<3;i++) { assert.equal(meshes[i].geometry.attributes.position.array,buffers[i]); assert.ok(buffers[i].every(Number.isFinite)); }
  state.anchor=null; for(let i=0;i<4;i++) hero.update(.1,state);
  assert.equal(hero.root.getObjectByName('Crown').rotation.y,0);
  hero.dispose();
});

test('parkour poses use the wall side, tuck for mantling, and recover on landing', async () => {
  const hero=await createHero({scene:new THREE.Scene()});
  const state={position:new THREE.Vector3(0,5,0),heading:0,velocity:new THREE.Vector3(0,0,7),speed:7,grounded:false,mode:'wallrun',wallNormal:new THREE.Vector3(1,0,0),anchor:null};
  for(let i=0;i<5;i++) hero.update(.1,state);
  assert.ok(hero.root.getObjectByName('Arm.L').rotation.z < -.4);
  assert.ok(hero.root.getObjectByName('Torso').rotation.z > .15);
  state.mode='mantle';state.wallNormal=null;
  for(let i=0;i<5;i++) hero.update(.1,state);
  assert.ok(hero.root.getObjectByName('Leg.L').rotation.x < -.9);
  assert.ok(hero.root.getObjectByName('Arm.L').rotation.x < -2.3);
  state.mode='ground';state.grounded=true;state.speed=0;state.landImpact=12;
  hero.update(.1,state);state.landImpact=0;
  for(let i=0;i<20;i++) hero.update(.1,state);
  assert.ok(Math.abs(hero.root.getObjectByName('Arm.L').rotation.z)<.001);
  assert.ok(Math.abs(hero.root.getObjectByName('Torso').rotation.z)<.001);
  hero.dispose();
});
