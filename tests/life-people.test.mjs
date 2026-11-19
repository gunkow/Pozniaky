import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createPeople, findReturnPath } from '../src/life/people.js';
import { createTraversal } from '../src/player/traversal.js';
import { groundClear } from '../src/life/routes.js';
import { fixedSteps, FIXED_STEP as dt } from '../src/runtime.js';

await RAPIER.init();

function setup({character='hero',spawn=[-2,1.5,0],speed=300,walkSpeed=1.1,obstacles=[]}={}) {
  const world=new RAPIER.World({x:0,y:-22,z:0});world.timestep=dt;
  world.createCollider(RAPIER.ColliderDesc.cuboid(200,.1,200).setTranslation(0,-.1,0));
  const city={spawn:new THREE.Vector3(...spawn),anchorPoints:[],colliderBuildings:new Map()};
  const input={keys:new Set(),buttons:new Set(),pressed:new Set(),yaw:0,pitch:0};
  const player=createTraversal({world,RAPIER,city,input,character});
  const group=new THREE.Group(), route={a:[0,-10],b:[0,10],length:20};
  const people=createPeople({group,world,RAPIER,obstacles,pedestrians:[{route,progress:.5,direction:1,speed:walkSpeed,phase:0}]});
  world.step();player.body.setLinvel({x:speed,y:0,z:0},true);
  function step(count=1) {
    for(let i=0;i<count;i++) {people.beforeStep(dt,player);player.update(dt);world.step();player.afterStep(dt);people.afterStep(dt,player);}
    people.update(0,player.state);
  }
  return {world,player,people,group,route,step,dispose(){people.dispose();player.dispose();world.free();}};
}

test('both heroes hit a person swept between frames, with bounded directional launch',()=>{
  for(const character of ['hero','boxer']) {
    const f=setup({character});
    try {
      f.step();const p=f.people.snapshot()[0];
      assert.ok(f.player.state.position.x>2,'the hero crossed the whole person in one step');
      assert.equal(f.people.metrics().npcHits,1);assert.equal(p.mode,'fall');
      assert.ok(p.velocity[0]>15 && p.velocity[0]<28 && p.velocity[1]>3);
      assert.ok(p.impact>250);assert.equal(f.people.metrics().npcBodies,1);assert.equal(f.world.bodies.len(),11);
      f.step(5);assert.equal(f.people.metrics().npcHits,1,'one contact cannot pinball repeatedly');
      assert.ok(f.people.snapshot()[0].position[0]>1,'the body actually travels');
    } finally {f.dispose();}
  }
});

test('overhead flights, lateral misses and stationary overlap do not knock people over',()=>{
  for(const args of [{spawn:[-2,6,0]},{spawn:[-2,1.5,1.2]},{spawn:[0,1.05,0],speed:0},{spawn:[0,1.5,0],speed:300}]) {
    const f=setup(args);
    try {f.step(5);assert.equal(f.people.metrics().npcHits,0,JSON.stringify(args));}
    finally {f.dispose();}
  }
});

test('a slow bump is mild and a faster opposite impact follows the incoming direction',()=>{
  const slow=setup({spawn:[-.75,1.5,0],speed:3,walkSpeed:0});
  const fast=setup({spawn:[.95,1.5,0],speed:-20,walkSpeed:0});
  try {
    slow.step();fast.step();const a=slow.people.snapshot()[0],b=fast.people.snapshot()[0];
    assert.equal(a.mode,'fall');assert.equal(b.mode,'fall');
    assert.ok(a.velocity[0]>0 && a.velocity[0]<3);
    assert.ok(b.velocity[0]<-8 && Math.abs(b.velocity[0])>Math.abs(a.velocity[0])*3);
  } finally {slow.dispose();fast.dispose();}
});

test('approaches over several steps hit instead of latching contact while still separated',()=>{
  const crossing=setup({character:'boxer',spawn:[-4,1.5,0],speed:28});
  try {crossing.step(20);assert.equal(crossing.people.metrics().npcHits,1);}
  finally {crossing.dispose();}
  for(const speed of [3,5.5,9,28]) {
    const f=setup({character:'boxer',spawn:[0,1.5,speed===28?-4.025:-4],speed:0});
    try {
      for(let i=0;i<180 && !f.people.metrics().npcHits;i++) {
        f.player.body.setLinvel({x:0,y:0,z:speed},true);f.step();
      }
      assert.equal(f.people.metrics().npcHits,1,`missed at ${speed} m/s`);
    } finally {f.dispose();}
  }
});

test('an initial overlap clears after separation and allows a later impact',()=>{
  const f=setup({spawn:[0,1.5,0],speed:-300,walkSpeed:0});
  try {
    f.step();assert.equal(f.people.metrics().npcHits,0);
    assert.ok(f.player.state.position.x< -2);
    f.player.body.setLinvel({x:300,y:0,z:0},true);f.step();
    assert.equal(f.people.metrics().npcHits,1);
  } finally {f.dispose();}
});

test('a wall stops the hero before a person rather than transmitting a phantom impact',()=>{
  const f=setup();
  try {
    f.world.createCollider(RAPIER.ColliderDesc.cuboid(.1,5,4).setTranslation(-1,5,0));
    f.world.step();f.step(6);
    assert.ok(f.player.state.position.x< -1.4);assert.equal(f.people.metrics().npcHits,0);
  } finally {f.dispose();}
});

test('fallen proxies do not become an invisible wall for the next flight',()=>{
  const f=setup();
  try {
    f.step();const fallen=f.world.getRigidBody(f.people.snapshot()[0].bodyHandle);
    fallen.setTranslation({x:1.5,y:1.4,z:0},true);fallen.setLinvel({x:0,y:0,z:0},true);
    f.people.afterStep(dt,f.player);
    f.player.reset(new THREE.Vector3(-2,1.5,0));f.people.resetPlayer();f.player.body.setLinvel({x:300,y:0,z:0},true);
    f.step();assert.ok(f.player.state.position.x>2.5);assert.equal(f.people.metrics().npcHits,1);
  } finally {f.dispose();}
});

test('falling people collide with buildings and ground, get up and walk back without teleporting',()=>{
  const wall={footprint:[[3,-6],[5,-6],[5,6],[3,6]]};
  const f=setup({speed:120,obstacles:[wall]});
  try {
    f.world.createCollider(RAPIER.ColliderDesc.cuboid(1,5,6).setTranslation(4,5,0));
    f.player.body.setLinvel({x:0,y:0,z:0},true);f.world.step();f.player.body.setLinvel({x:120,y:0,z:0},true);
    f.step();assert.equal(f.people.metrics().npcHits,1);
    f.player.reset(new THREE.Vector3(-20,1.05,0));f.people.resetPlayer();
    let previous=f.people.snapshot()[0].position,turned=false,getup=false,returning=false;
    for(let i=0;i<1800;i++) {
      f.step();const p=f.people.snapshot()[0];
      assert.ok(p.position[0]<3.01 && p.position[1]>.1,'solid floor and wall constrain the falling body');
      assert.ok(Math.hypot(...p.position.map((v,j)=>v-previous[j]))<.6,'recovery never jumps back to the route');
      turned ||= Math.abs(p.rotation[0])+Math.abs(p.rotation[2])>.2;
      getup ||= p.mode==='getup';returning ||= p.mode==='return';previous=p.position;
    }
    const p=f.people.snapshot()[0];
    assert.ok(turned&&getup&&returning,JSON.stringify({turned,getup,returning,p}));assert.equal(p.mode,'walk');assert.ok(Math.abs(p.position[0])<.01);
    assert.equal(f.people.metrics().npcBodies,0,'the temporary rigid body is released after recovery');
  } finally {f.dispose();}
});

test('return routes detour around walls rather than crossing footprints',()=>{
  const wall={footprint:[[1,-2],[3,-2],[3,2],[1,2]]};
  const path=findReturnPath([4,0],{a:[0,-10],b:[0,10],length:20},[wall],.35);
  assert.ok(path?.points.length>2);let before=[4,0];
  for(const next of path.points) {
    for(let i=0;i<=20;i++) assert.ok(groundClear(before.map((v,j)=>v+(next[j]-v)*i/20),[wall],.34));
    before=next;
  }
  assert.deepEqual(before,[0,0]);
});

test('return routes reach around a 40 m wall without crossing it',()=>{
  const wall={footprint:[[1,-20],[3,-20],[3,20],[1,20]]};
  const start=[4,0],path=findReturnPath(start,{a:[0,-10],b:[0,10],length:20},[wall],.35);
  assert.ok(path,'a route exists around either end of the wall');
  let before=start;
  for(const next of path.points) {
    for(let i=0;i<=20;i++) assert.ok(groundClear(before.map((v,j)=>v+(next[j]-v)*i/20),[wall],.34));
    before=next;
  }
  assert.deepEqual(before,[0,0]);
});

test('long detours avoid water beyond the old search area and fail safely inside an enclosed courtyard',()=>{
  const wall={footprint:[[1,-20],[3,-20],[3,20],[1,20]]};
  const water={points:[[-2,20],[6,20],[6,26],[-2,26]]};
  const start=[4,0],route={a:[0,-10],b:[0,10],length:20},obstacles=[wall,water];
  const path=findReturnPath(start,route,obstacles,.35);
  assert.ok(path);let before=start;
  for(const next of path.points) {
    for(let i=0;i<=20;i++) assert.ok(groundClear(before.map((v,j)=>v+(next[j]-v)*i/20),obstacles,.34));
    before=next;
  }
  assert.ok(path.points.some(p=>p[1]<-20),'the return route uses the dry end');
  const courtyard={footprint:[[-6,-6],[6,-6],[6,6],[-6,6]],holes:[[[-4,-4],[4,-4],[4,4],[-4,4]]]};
  assert.equal(findReturnPath([0,0],{a:[10,-1],b:[10,1],length:2},[courtyard],.35),null);
});

test('return routes respect concave building footprints',()=>{
  const building={footprint:[[1,-4],[3,-4],[3,2],[5,2],[5,4],[1,4]]};
  const start=[6,0],path=findReturnPath(start,{a:[0,-10],b:[0,10],length:20},[building],.35);
  assert.ok(path);let before=start;
  for(const next of path.points) {
    for(let i=0;i<=20;i++) assert.ok(groundClear(before.map((v,j)=>v+(next[j]-v)*i/20),[building],.34));
    before=next;
  }
  assert.deepEqual(before,[0,0]);
});

test('a fallen person beyond a long building gets up and returns without crossing it',()=>{
  const wall={footprint:[[1,-20],[3,-20],[3,20],[1,20]]};
  const f=setup({obstacles:[wall]});
  try {
    f.world.createCollider(RAPIER.ColliderDesc.cuboid(1,5,20).setTranslation(2,5,0));
    f.player.body.setLinvel({x:0,y:0,z:0},true);f.world.step();f.player.body.setLinvel({x:300,y:0,z:0},true);
    f.step();assert.equal(f.people.metrics().npcHits,1);
    const anchor=f.world.getRigidBody(f.people.snapshot()[0].bodyHandle).translation();
    const dx=4.5-anchor.x, dy=2-anchor.y, dz=-anchor.z;
    f.world.forEachRigidBody(b=>{
      if(b.handle===f.player.body.handle) return;
      const t=b.translation();
      b.setTranslation({x:t.x+dx,y:t.y+dy,z:t.z+dz},true);
      b.setLinvel({x:0,y:0,z:0},true);b.setAngvel({x:0,y:0,z:0},true);
    });
    f.people.afterStep(dt,f.player);f.player.reset(new THREE.Vector3(-20,1.05,0));f.people.resetPlayer();
    let previous=f.people.snapshot()[0].position,getup=false,returning=false;
    for(let i=0;i<4200;i++) {
      f.step();const p=f.people.snapshot()[0];
      assert.ok(Math.hypot(...p.position.map((v,j)=>v-previous[j]))<.6,'recovery does not teleport');
      if(p.mode==='return') assert.ok(groundClear([p.position[0],p.position[2]],[wall],p.radius+.03));
      getup ||= p.mode==='getup';returning ||= p.mode==='return';previous=p.position;
      if(returning && p.mode==='walk') break;
    }
    assert.ok(getup && returning);assert.equal(f.people.snapshot()[0].mode,'walk');
    assert.equal(f.people.metrics().npcBodies,0);
  } finally {f.dispose();}
});

test('a person knocked against a courtyard wall escapes inward and recovers',()=>{
  const courtyard={footprint:[[-5,-5],[5,-5],[5,5],[-5,5]],holes:[[[-3,-3],[3,-3],[3,3],[-3,3]]]};
  const f=setup({speed:120,obstacles:[courtyard]});
  try {
    for(const [x,z,hx,hz] of [[-4,0,1,5],[4,0,1,5],[0,-4,3,1],[0,4,3,1]])
      f.world.createCollider(RAPIER.ColliderDesc.cuboid(hx,5,hz).setTranslation(x,5,z));
    f.player.body.setLinvel({x:0,y:0,z:0},true);f.world.step();f.player.body.setLinvel({x:120,y:0,z:0},true);
    f.step();assert.equal(f.people.metrics().npcHits,1);
    f.player.reset(new THREE.Vector3(20,1.05,0));f.people.resetPlayer();
    let getup=false,returned=false;
    for(let i=0;i<1800;i++) {
      f.step();const p=f.people.snapshot()[0];
      assert.ok(Math.abs(p.position[0])<3 && Math.abs(p.position[2])<3,'the body stays inside the courtyard');
      getup ||= p.mode==='getup';returned ||= p.mode==='return';
      if(returned && p.mode==='walk') break;
    }
    assert.ok(getup && returned);assert.equal(f.people.snapshot()[0].mode,'walk');
  } finally {f.dispose();}
});

test('teleport reset clears a pending sweep and disposal restores player groups and resources',()=>{
  const f=setup();
  try {
    const groups=f.player.collider.collisionGroups();
    f.people.beforeStep(dt,f.player);f.player.reset(new THREE.Vector3(20,1.5,0));f.people.resetPlayer();
    f.world.step();f.player.afterStep(dt);f.people.afterStep(dt,f.player);
    assert.equal(f.people.metrics().npcHits,0);
    f.player.reset(new THREE.Vector3(-2,1.5,0));f.player.body.setLinvel({x:300,y:0,z:0},true);f.step();
    assert.equal(f.people.metrics().npcBodies,1);
    let disposed=0;for(const mesh of f.group.children) mesh.addEventListener('dispose',()=>disposed++);
    f.people.dispose();assert.equal(f.world.bodies.len(),1);assert.equal(f.world.colliders.len(),2);
    assert.equal(f.player.collider.collisionGroups(),groups);assert.equal(f.group.children.length,0);assert.equal(disposed,11);
  } finally {f.dispose();}
});

test('NPC impacts and recovery advance identically across render frame rates',()=>{
  const results=[];
  for(const fps of [30,60,120]) {
    const f=setup();
    try {
      let accumulator=0;
      for(let i=0;i<fps*3;i++) accumulator=fixedSteps(accumulator,1/fps,()=>f.step()).accumulator;
      const p=f.people.snapshot()[0];results.push({position:p.position,rotation:p.rotation,mode:p.mode,hits:f.people.metrics().npcHits});
      assert.equal(f.people.metrics().npcFixedSteps,180);
    } finally {f.dispose();}
  }
  assert.deepEqual(results[0],results[1]);assert.deepEqual(results[0],results[2]);
});

test('switching player bodies discards the old sweep and restores the new collision groups on disposal',()=>{
  const f=setup();let next;
  try {
    f.people.beforeStep(dt,f.player);f.player.dispose();
    next=createTraversal({world:f.world,RAPIER,city:{spawn:new THREE.Vector3(0,1.5,0),anchorPoints:[],colliderBuildings:new Map()},
      input:{keys:new Set(),buttons:new Set(),pressed:new Set()},character:'boxer'});
    const groups=next.collider.collisionGroups();next.body.setLinvel({x:300,y:0,z:0},true);
    f.people.beforeStep(dt,next);next.update(dt);f.world.step();next.afterStep(dt);f.people.afterStep(dt,next);
    assert.equal(f.people.metrics().npcHits,0,'new player starts overlapping without an impact');
    assert.notEqual(next.collider.collisionGroups(),groups);
    f.people.dispose();assert.equal(next.collider.collisionGroups(),groups);
  } finally {f.people.dispose();next?.dispose();f.world.free();}
});
