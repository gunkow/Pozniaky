import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BOXER_BANDAGE_ORIGIN, createBoxerModel } from '../src/characters/boxer-model.js';

const joint = (model,name) => model.getObjectByName(name) || model.getObjectByName(name.replace('.', ''));
function checkModel(model) {
  model.updateMatrixWorld(true);
  const torso=joint(model,'Torso'); assert.ok(torso);
  assert.equal(joint(model,'Head').parent,torso);
  for (const side of ['L','R']) {
    const arm=joint(model,`Arm.${side}`), fore=joint(model,`Forearm.${side}`);
    const leg=joint(model,`Leg.${side}`), shin=joint(model,`Shin.${side}`);
    assert.equal(arm.parent,torso); assert.equal(fore.parent,arm);
    assert.equal(leg.parent,torso); assert.equal(shin.parent,leg);
    const hand=new THREE.Vector3(...BOXER_BANDAGE_ORIGIN);
    assert.ok(new THREE.Box3().setFromObject(fore).containsPoint(fore.localToWorld(hand)), 'bandage anchor lies inside the forearm geometry');
  }
  const bounds=new THREE.Box3().setFromObject(model);
  assert.ok(Math.abs(bounds.min.y)<.002, `ground: ${bounds.min.y}`);
  assert.ok(bounds.max.y>2.42 && bounds.max.y<2.48, `height: ${bounds.max.y}`);
  assert.ok(bounds.max.x-bounds.min.x>.88 && bounds.max.x-bounds.min.x<.96, 'shoulder width');
  assert.ok(bounds.max.z > -bounds.min.z, 'feet and face point forwards');
  let draws=0;
  model.traverse(o => {
    if (!o.isMesh) return;
    draws += Array.isArray(o.material) ? o.geometry.groups.length : 1;
    const position=o.geometry.getAttribute('position'); assert.ok(position.count>0);
    for (const value of position.array) assert.ok(Number.isFinite(value));
  });
  assert.ok(draws<35, `draw calls: ${draws}`);
}

test('GLB has grounded 2.45m boxer and articulated matching joints', async () => {
  const data=await readFile(new URL('../public/assets/characters/boxer.glb',import.meta.url));
  const model=(await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'')).scene;
  checkModel(model);
  const bounds=new THREE.Box3().setFromObject(model);
  assert.ok(Math.abs(bounds.max.y-2.450304)<.00001,'existing boxer height is unchanged');
  assert.ok(Math.abs(bounds.max.x-bounds.min.x-.91556)<.00001,'existing boxer width is unchanged');
  assert.deepEqual(BOXER_BANDAGE_ORIGIN,[0,-.39168,.012]);
  for (const name of ['Torso','Head','Arm.L','Arm.R','Forearm.L','Forearm.R','Leg.L','Leg.R','Shin.L','Shin.R']) {
    const part=joint(model,name);
    assert.ok(part.quaternion.angleTo(new THREE.Quaternion())<1e-6, `${name} exports at rest`);
    assert.deepEqual(part.scale.toArray(),[1,1,1], `${name} has baked proportions`);
  }
  let triangles=0;
  model.traverse(o=>{
    if(!o.isMesh) return;
    triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;
    assert.equal(o.geometry.attributes.color.count,o.geometry.attributes.position.count,'authored colour survives export');
    for(const key of ['normal','color']) assert.ok(o.geometry.attributes[key].array.every(Number.isFinite),key);
  });
  assert.ok(triangles<120000,`boxer triangle budget: ${triangles}`);
  const fore=joint(model,'Forearm.R'), origin=fore.localToWorld(new THREE.Vector3(...BOXER_BANDAGE_ORIGIN));
  joint(model,'Arm.R').rotation.x=-1; fore.rotation.x=-1.55; model.updateMatrixWorld(true);
  const moved=fore.localToWorld(new THREE.Vector3(...BOXER_BANDAGE_ORIGIN));
  assert.ok(origin.distanceTo(moved)>.2,'exported bandage anchor follows the articulated arm');
  assert.ok(new THREE.Box3().setFromObject(fore).containsPoint(moved));
  const json=JSON.parse(data.subarray(20,20+data.readUInt32LE(12)).toString());
  assert.equal((json.images||[]).length,0,'no source photograph is embedded');
  assert.ok((json.buffers||[]).every(buffer=>!buffer.uri),'asset loads entirely offline');
});

test('fallback has matching rig, finite geometry, and disposable resources', () => {
  const model=createBoxerModel(); checkModel(model);
  const fore=joint(model,'Forearm.L'); const before=fore.localToWorld(new THREE.Vector3(...BOXER_BANDAGE_ORIGIN));
  joint(model,'Arm.L').rotation.x=-1; model.updateMatrixWorld(true);
  const after=fore.localToWorld(new THREE.Vector3(...BOXER_BANDAGE_ORIGIN));
  assert.ok(before.distanceTo(after)>.2, 'anchor follows the animated arm');
  const geometries=new Set(), materials=new Set();
  model.traverse(o => { if(o.isMesh) { geometries.add(o.geometry); (Array.isArray(o.material)?o.material:[o.material]).forEach(m=>materials.add(m)); } });
  let disposed=0; for(const resource of [...geometries,...materials]) { resource.addEventListener('dispose',()=>disposed++); resource.dispose(); }
  assert.equal(disposed,geometries.size+materials.size);
});
