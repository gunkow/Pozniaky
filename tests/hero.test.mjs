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
  const rightForearm=hero.root.getObjectByName('Forearm.R');
  const origin=hero.getBraidOrigin(new THREE.Vector3());
  assert.ok(origin.distanceTo(rightForearm.localToWorld(new THREE.Vector3(0.02,-0.33,0)))<1e-6);
  const braid=scene.getObjectByName('Braid'); assert.equal(braid.visible,false);
  const buffers=braid.children.slice(0,3).map(mesh=>mesh.geometry.attributes.position.array);
  state.anchor=new THREE.Vector3(12,12,5); state.mode='swing'; state.grounded=false;
  for(let i=0;i<4;i++) hero.update(.1,state);
  assert.equal(braid.visible,true);
  assert.ok(hero.root.getObjectByName('Crown').scale.x < .5, 'crown visibly unwinds as the tether extends');
  assert.ok(braid.getObjectByName('BraidTip').position.distanceTo(state.anchor)<1e-6);
  assert.ok(hero.root.getObjectByName('Arm.R').rotation.x < -1.4 && hero.root.getObjectByName('Arm.R').rotation.x > -2.1, 'throwing arm reaches forward-up with slight bend');
  assert.ok(rightForearm.rotation.x < -0.5, 'throwing elbow stays slightly bent');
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

test('wallclimb runs a graceful alternating limb cycle for both characters and recovers cleanly', async () => {
  for (const character of ['hero', 'boxer']) {
    const hero = await createHero({ scene: new THREE.Scene(), character });
    const state = {
      position: new THREE.Vector3(0, 8, -17.6),
      halfHeight: character === 'boxer' ? 1.225 : 1.05,
      heading: Math.PI,
      velocity: new THREE.Vector3(0, 10.5, 0),
      speed: 10.5,
      grounded: false,
      mode: 'wallclimb',
      wallNormal: new THREE.Vector3(0, 0, 1),
      anchor: null,
    };
    const armAngles = [];
    for (let i = 0; i < 16; i++) {
      hero.update(0.05, state);
      armAngles.push(hero.root.getObjectByName('Arm.L').rotation.x - hero.root.getObjectByName('Arm.R').rotation.x);
    }
    const torso = hero.root.getObjectByName('Torso');
    const head = hero.root.getObjectByName('Head');
    assert.ok(torso.rotation.x > 0.34, `${character} leans forward into the facade`);
    assert.ok(head.rotation.x < -0.2, `${character} looks upward toward the climb path`);
    assert.ok(Math.max(...armAngles) > 0.5 && Math.min(...armAngles) < -0.5, `${character} alternates arms gracefully`);
    assert.ok(hero.root.getObjectByName('Arm.L').rotation.x < -0.5 && hero.root.getObjectByName('Arm.R').rotation.x < -0.5);

    state.mode = 'ground'; state.grounded = true; state.speed = 0; state.velocity.set(0, 0, 0); state.wallNormal = null;
    for (let i = 0; i < 25; i++) hero.update(0.1, state);
    assert.ok(Math.abs(torso.rotation.x) < 0.005, `${character} torso pitch recovers`);
    assert.ok(Math.abs(torso.rotation.y) < 0.005, `${character} torso yaw recovers`);
    assert.ok(Math.abs(head.rotation.x) < 0.005, `${character} head pitch recovers`);
    assert.ok(Math.abs(hero.root.children[0].position.z) < 0.005, `${character} wall clearance offset recovers`);
    hero.dispose();
  }
});

test('slingshot braces both characters, deploys compact uncrossed V-bands ahead, snaps back on release, and disposes cleanly', async () => {
  for (const character of ['hero', 'boxer']) {
    const scene = new THREE.Scene();
    const hero = await createHero({ scene, character });
    const state = {
      position: new THREE.Vector3(0, 1.05, 0),
      halfHeight: character === 'boxer' ? 1.225 : 1.05,
      heading: Math.PI,
      velocity: new THREE.Vector3(0, 0, 0),
      speed: 0,
      grounded: true,
      mode: 'slingshot',
      slingshotCharge: 0.9,
      slingshotRelease: 0,
      slingshotDir: new THREE.Vector3(0, 0.55, -0.835).normalize(),
      anchor: null,
    };
    for (let i = 0; i < 12; i++) hero.update(0.05, state);

    const torso = hero.root.getObjectByName('Torso');
    const armL = hero.root.getObjectByName('Arm.L');
    const armR = hero.root.getObjectByName('Arm.R');
    const slingshot = scene.getObjectByName('Slingshot');
    assert.ok(torso.rotation.x < -0.25, `${character} leans back under tension: ${torso.rotation.x}`);
    assert.ok(armL.rotation.x < -1.4 && armR.rotation.x < -1.4, `${character} reaches forward to anchor elastic bands`);
    assert.ok(armL.rotation.z < -0.35 && armR.rotation.z > 0.35, `${character} widens arms in a slingshot V`);
    assert.ok(slingshot && slingshot.visible, `${character} slingshot mesh becomes visible`);
    assert.equal(slingshot.children.length, 4, `${character} renders two bands and two tips`);

    const tipL = slingshot.getObjectByName('SlingshotTip.L');
    const tipR = slingshot.getObjectByName('SlingshotTip.R');
    assert.ok(tipL && tipR && tipL.position.z < -1.5 && tipL.position.z > -4.5, `${character} tips stay compact ahead: z=${tipL?.position.z}`);
    assert.ok(tipL.position.y < 3.2 && tipR.position.y < 3.2, `${character} tips do not shoot high into the sky: y=${tipL.position.y}`);
    const handLPos = new THREE.Vector3(), handRPos = new THREE.Vector3();
    hero.root.getObjectByName('Forearm.L').getWorldPosition(handLPos);
    hero.root.getObjectByName('Forearm.R').getWorldPosition(handRPos);
    const tipSpan = new THREE.Vector3().subVectors(tipR.position, tipL.position);
    const handSpan = new THREE.Vector3().subVectors(handRPos, handLPos);
    assert.ok(tipSpan.dot(handSpan) > 0, `${character} L/R bands never cross at heading=PI`);
    assert.ok(tipL.position.distanceTo(tipR.position) > handLPos.distanceTo(handRPos), `${character} bands flare outward in a V`);

    // Also verify uncrossed V orientation at heading = 0.
    state.heading = 0;
    state.slingshotDir.set(0, 0.55, 0.835).normalize();
    hero.update(0.05, state);
    hero.root.getObjectByName('Forearm.L').getWorldPosition(handLPos);
    hero.root.getObjectByName('Forearm.R').getWorldPosition(handRPos);
    tipSpan.subVectors(tipR.position, tipL.position);
    handSpan.subVectors(handRPos, handLPos);
    assert.ok(tipSpan.dot(handSpan) > 0, `${character} L/R bands never cross at heading=0`);
    for (let i = 0; i < 2; i++) {
      const pos = slingshot.children[i].geometry.attributes.position.array;
      assert.equal(pos.every(Number.isFinite), true, `${character} band ${i} vertices remain finite`);
    }

    // Release and return to idle ground stance.
    state.mode = 'air';
    state.grounded = false;
    state.slingshotCharge = 0;
    state.slingshotRelease = 1;
    hero.update(0.05, state);
    assert.ok(torso.rotation.x > -0.25, `${character} snaps torso forward after release`);

    state.mode = 'ground';
    state.grounded = true;
    state.slingshotRelease = 0;
    for (let i = 0; i < 25; i++) hero.update(0.1, state);
    assert.equal(slingshot.visible, false, `${character} slingshot hides cleanly after retraction`);
    assert.ok(Math.abs(torso.rotation.x) < 0.01, `${character} torso recovers`);

    hero.dispose();
    assert.equal(scene.children.length, 0, `${character} disposes root, braid, and slingshot`);
  }
});

test('tether unwinds in a fast spinning spiral during launch and snaps taut on attach for both characters', async () => {
  for (const character of ['hero', 'boxer']) {
    const scene = new THREE.Scene();
    const hero = await createHero({ scene, character });
    const state = {
      position: new THREE.Vector3(0, 1.05, 0),
      halfHeight: 1.05,
      heading: 0,
      velocity: new THREE.Vector3(0, 0, 0),
      speed: 0,
      grounded: false,
      mode: 'pull',
      anchor: new THREE.Vector3(0, 15, 25),
      ropeLength: 28,
      landImpact: 0,
    };
    const tether = scene.getObjectByName(character === 'boxer' ? 'Bandage' : 'Braid');
    const tip = tether.getObjectByName('BraidTip');
    const strandCount = character === 'boxer' ? 1 : 3;
    const sides = character === 'boxer' ? 4 : 6;
    const centerAt = (ringIdx) => {
      const c = new THREE.Vector3();
      for (let s = 0; s < strandCount; s++) {
        const data = tether.children[s].geometry.attributes.position.array;
        const r = new THREE.Vector3();
        for (let j = 0; j < sides; j++) r.add(new THREE.Vector3().fromArray(data, (ringIdx * (sides + 1) + j) * 3));
        c.add(r.multiplyScalar(1 / sides));
      }
      return c.multiplyScalar(1 / strandCount);
    };

    hero.update(0.04, state);
    const origin1 = hero.getBraidOrigin(new THREE.Vector3());
    const reach1 = origin1.distanceTo(tip.position) / origin1.distanceTo(state.anchor);
    assert.ok(reach1 > 0.45 && reach1 < 0.99, `${character} launches rapidly: reach=${reach1.toFixed(3)}`);
    const mid1 = centerAt(60);
    const straight1 = origin1.clone().lerp(tip.position, 0.5);
    const offset1 = mid1.clone().sub(straight1);
    assert.ok(offset1.length() > 0.1, `${character} coils into a spiral while shooting: offset=${offset1.length().toFixed(3)}`);

    hero.update(0.04, state);
    const origin2 = hero.getBraidOrigin(new THREE.Vector3());
    const mid2 = centerAt(60);
    const offset2 = mid2.clone().sub(origin2.clone().lerp(tip.position, 0.5));
    assert.ok(offset1.angleTo(offset2) > 0.3, `${character} spiral rotates as it flies out`);

    for (let i = 0; i < 6; i++) hero.update(0.08, state);
    assert.ok(tip.position.distanceTo(state.anchor) < 1e-6, `${character} tip reaches anchor`);
    const originEnd = hero.getBraidOrigin(new THREE.Vector3());
    const midEnd = centerAt(60);
    const straightEnd = originEnd.clone().lerp(state.anchor, 0.5);
    assert.ok(midEnd.distanceTo(straightEnd) < 0.002, `${character} spiral snaps taut after attaching`);
    hero.dispose();
  }
});


test('both characters swim horizontally with alternating strokes and recover on shore', async () => {
  for (const character of ['hero', 'boxer']) {
    const hero = await createHero({scene:new THREE.Scene(), character});
    const state = {position:new THREE.Vector3(0,1.05,0), halfHeight:1.05, heading:0, velocity:new THREE.Vector3(0,0,5), speed:5, grounded:true, mode:'swim', anchor:null};
    const differences=[];
    for(let i=0;i<40;i++) {
      hero.update(.05,state);
      differences.push(hero.root.getObjectByName('Arm.L').rotation.x-hero.root.getObjectByName('Arm.R').rotation.x);
    }
    assert.ok(hero.root.children[0].rotation.x>1.5, `${character} lies horizontally`);
    assert.ok(Math.max(...differences)>.8 && Math.min(...differences)<-.8, `${character} alternates strokes`);
    const torsoBounds=new THREE.Box3().setFromObject(hero.root.getObjectByName('Torso'));
    assert.ok(torsoBounds.min.y<.015 && torsoBounds.max.y>.015, `${character} crosses the water surface`);
    state.mode='ground'; state.speed=0; state.velocity.set(0,0,0);
    for(let i=0;i<20;i++) hero.update(.1,state);
    assert.ok(Math.abs(hero.root.children[0].rotation.x)<.01, `${character} stands on shore`);
    hero.dispose();
  }
});
