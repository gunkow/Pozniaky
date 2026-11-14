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
  const loader=new GLTFLoader().register(()=>({name:'test-texture',loadTexture:()=>Promise.resolve(new THREE.Texture())}));
  const model=(await loader.parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'')).scene;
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
  const head=joint(model,'Head'), portrait=model.getObjectByName('Klitschko_Head');
  assert.ok(portrait?.isMesh, 'imported portrait head exists');
  assert.equal(portrait.parent,head, 'portrait is attached to the head pivot');
  assert.equal(portrait.userData.portrait_source,'Politics Pack Caricature / Klishko_low_face_1_0');
  assert.ok(head.position.distanceTo(new THREE.Vector3(0,.8294401168823242,0))<1e-6, 'head pivot position is unchanged');
  const headMeshes=[]; head.traverse(o=>{ if(o.isMesh) headMeshes.push(o); });
  assert.deepEqual(headMeshes,[portrait], 'old procedural face, hair and eyes are removed');
  assert.ok(portrait.material.map?.isTexture, 'portrait uses a texture');
  let triangles=0;
  model.traverse(o=>{
    if(!o.isMesh) return;
    triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;
    const attributes=o.geometry.attributes;
    for(const key of o===portrait?['normal','uv']:['normal','color']) {
      assert.equal(attributes[key]?.count,attributes.position.count,`${o.name}: ${key} covers every vertex`);
      assert.ok(attributes[key].array.every(Number.isFinite),`${o.name}: finite ${key}`);
    }
    if(attributes.uv) assert.ok(attributes.uv.array.every(Number.isFinite),`${o.name}: finite uv`);
    if(o!==portrait) assert.ok((Array.isArray(o.material)?o.material:[o.material]).every(m=>m.vertexColors),`${o.name}: body uses vertex colors`);
  });
  assert.ok(triangles<120000,`boxer triangle budget: ${triangles}`);
  const geometry=portrait.geometry, position=geometry.attributes.position, normal=geometry.attributes.normal, index=geometry.index;
  let matching=0, faces=0;
  const a=new THREE.Vector3(), b=new THREE.Vector3(), c=new THREE.Vector3(), face=new THREE.Vector3(), average=new THREE.Vector3(), vertexNormal=new THREE.Vector3();
  for(let i=0;i<(index?.count??position.count);i+=3) {
    const x=index?index.getX(i):i, y=index?index.getX(i+1):i+1, z=index?index.getX(i+2):i+2;
    a.fromBufferAttribute(position,x); b.fromBufferAttribute(position,y); c.fromBufferAttribute(position,z);
    face.subVectors(b,a).cross(c.sub(a));
    if(face.lengthSq()<1e-20) continue;
    average.fromBufferAttribute(normal,x).add(vertexNormal.fromBufferAttribute(normal,y)).add(vertexNormal.fromBufferAttribute(normal,z));
    faces++; if(face.dot(average)>0) matching++;
  }
  assert.ok(faces>0 && matching/faces>.95, `portrait normals match outward faces: ${matching}/${faces}`);
  const pivot=head.getWorldPosition(new THREE.Vector3());
  let point, distance=0;
  for(let i=0;i<position.count;i++) {
    const candidate=portrait.localToWorld(new THREE.Vector3().fromBufferAttribute(position,i));
    if(candidate.distanceToSquared(pivot)>distance) { point=candidate; distance=candidate.distanceToSquared(pivot); }
  }
  const localPoint=portrait.worldToLocal(point.clone()), pitch=.35;
  const expected=head.localToWorld(head.worldToLocal(point.clone()).applyAxisAngle(new THREE.Vector3(1,0,0),pitch));
  head.rotation.x=pitch; model.updateMatrixWorld(true);
  const pitched=portrait.localToWorld(localPoint);
  assert.ok(pitched.distanceTo(point)>.02, 'head pitch moves the portrait');
  assert.ok(pitched.distanceTo(expected)<1e-6, 'portrait follows the head pivot rotation');
  head.rotation.x=0; model.updateMatrixWorld(true);
  const fore=joint(model,'Forearm.R'), origin=fore.localToWorld(new THREE.Vector3(...BOXER_BANDAGE_ORIGIN));
  joint(model,'Arm.R').rotation.x=-1; fore.rotation.x=-1.55; model.updateMatrixWorld(true);
  const moved=fore.localToWorld(new THREE.Vector3(...BOXER_BANDAGE_ORIGIN));
  assert.ok(origin.distanceTo(moved)>.2,'exported bandage anchor follows the articulated arm');
  assert.ok(new THREE.Box3().setFromObject(fore).containsPoint(moved));
  const json=JSON.parse(data.subarray(20,20+data.readUInt32LE(12)).toString());
  assert.equal(json.images?.length,1,'one portrait image is embedded');
  const image=json.images[0], view=json.bufferViews[image.bufferView];
  assert.equal(image.mimeType,'image/png');
  assert.equal(image.uri,undefined,'portrait image has no external URI');
  assert.ok(view && view.buffer===0 && view.byteLength>8, 'portrait image has an embedded buffer view');
  assert.ok((view.byteOffset||0)+view.byteLength<=json.buffers[0].byteLength, 'portrait image fits in the embedded buffer');
  const binOffset=20+data.readUInt32LE(12)+8+(view.byteOffset||0);
  assert.deepEqual([...data.subarray(binOffset,binOffset+8)],[137,80,78,71,13,10,26,10], 'embedded image has a PNG signature');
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
