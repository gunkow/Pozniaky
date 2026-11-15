import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { createWater } from '../src/world/water.js';
import { groundClear, inRing, segmentDistance } from '../src/life/routes.js';

const outer = [[-80,-60],[80,-60],[80,60],[20,60],[20,20],[-10,20],[-10,60],[-80,60]];
const island = [[-50,-20],[-20,-20],[-20,10],[-50,10]];
const fixture = {
  waterAreas:[{name:'test lake',points:outer,holes:[island]}],
  buildings:[{footprint:[[-88,-30],[-73,-30],[-73,-5],[-88,-5]]}],
  roads:[{width:8,points:[[83,-100],[83,100]]}],
  paths:[{width:2.1,points:[[-100,-62],[100,-62]]}],
  spawn:{x:0,y:2,z:-60},
};
const wet = (p,area) => inRing(p,area.points) && !(area.holes||[]).some(h=>inRing(p,h));
const shoreMeshes = water => water.group.children.filter(m=>m.isInstancedMesh);
function placements(water) {
  const result=[], matrix=new THREE.Matrix4(), position=new THREE.Vector3();
  for (const mesh of shoreMeshes(water)) for (let i=0;i<mesh.userData.fullCount;i++) {
    mesh.getMatrixAt(i,matrix); position.setFromMatrixPosition(matrix).add(mesh.position);
    result.push({kind:mesh.name,p:[position.x,position.z]});
  }
  return result;
}

test('flat water triangulates concave shores and islands with either ring winding',()=>{
  for (const reverseOuter of [false,true]) for (const reverseHole of [false,true]) {
    const area = {points:reverseOuter?[...outer].reverse():outer,holes:[reverseHole?[...island].reverse():island]};
    const water=createWater({scene:new THREE.Scene(),city:{waterAreas:[area]}});
    try {
      const surface=water.group.children.find(m=>!m.isInstancedMesh), geometry=surface.geometry;
      const positions=geometry.getAttribute('position'), index=geometry.index;
      let areaSum=0;
      for (let i=0;i<index.count;i+=3) {
        const a=index.getX(i),b=index.getX(i+1),c=index.getX(i+2);
        areaSum+=Math.abs((positions.getX(b)-positions.getX(a))*(positions.getZ(c)-positions.getZ(a))-
          (positions.getX(c)-positions.getX(a))*(positions.getZ(b)-positions.getZ(a)))/2;
      }
      assert.ok(Math.abs(areaSum-17100)<.01,'no triangles fill the island or the concave bay');
      assert.ok(positions.array.every(Number.isFinite));
      for(let i=0;i<positions.count;i++) assert.ok(Math.abs(positions.getY(i)-.015)<1e-7);
      surface.updateMatrixWorld();
      const ray=new THREE.Raycaster();
      for (let x=-84.3;x<86;x+=7) for (let z=-65.7;z<66;z+=7) {
        ray.set(new THREE.Vector3(x,5,z),new THREE.Vector3(0,-1,0));
        assert.equal(ray.intersectObject(surface).length>0,wet([x,z],area),`water coverage at ${x}, ${z}`);
      }
      const before=positions.array.slice();
      water.update(.1,{x:0,y:80,z:0});
      assert.deepEqual(positions.array,before,'wind must not produce large displaced triangle waves');
      assert.equal(surface.material.uniforms.waterTime.value,.1);
      assert.equal(surface.material.transparent,true,'submerged objects show through the surface');
      assert.equal(surface.material.depthWrite,false,'water does not obscure other transparent objects');
      const alpha=Number(surface.material.fragmentShader.match(/gl_FragColor\s*=\s*vec4\(color,([\d.]+)\)/)?.[1]);
      assert.ok(alpha>0 && alpha<1,'water blends with what is underneath');
    } finally {water.dispose();}
  }
});

test('shore colour field follows the outside and island edges without a large texture',()=>{
  const water=createWater({scene:new THREE.Scene(),city:fixture});
  try {
    const surface=water.group.children.find(m=>!m.isInstancedMesh);
    const texture=surface.material.uniforms.shoreDistance.value, {data,width,height}=texture.image;
    const depth=(x,z)=>data[Math.round((z+60)/120*(height-1))*width+Math.round((x+80)/160*(width-1))]/255*24;
    assert.ok(width<=256 && height<=256 && data.length===width*height);
    assert.ok(depth(-80,-60)<.1);
    assert.ok(depth(-18,-4)<3,'island shore should also be shallow');
    assert.ok(depth(38,-30)>20,'open lake retains deeper colour');
    assert.ok(depth(22,34)<3,'concave shoreline should also be shallow');
    assert.equal(texture.minFilter,THREE.LinearFilter);
    for (const attribute of Object.values(surface.geometry.attributes)) assert.ok(attribute.array.every(Number.isFinite));
  } finally {water.dispose();}
});

function checkPlacement(water,city) {
  const items=placements(water), edges=city.waterAreas.flatMap(a=>[a.points,...(a.holes||[])]).flatMap(r=>r.map((a,i)=>[a,r[(i+1)%r.length]]));
  const routes=[...city.roads.map(line=>({line,margin:(line.width||7)/2+2.4})),...city.paths.map(line=>({line,margin:(line.width||2.1)/2+1.2}))];
  for(const {kind,p} of items) {
    assert.ok(groundClear(p,city.buildings,.849),`${kind} clears buildings with its full footprint`);
    if(kind==='shore reeds') {
      assert.ok(city.waterAreas.some(a=>wet(p,a)),'reeds root in the water, never on an island');
      assert.ok(edges.every(([a,b])=>segmentDistance(p,a,b)>=.849),'reed footprint cannot bridge a bank');
      assert.ok(edges.some(([a,b])=>segmentDistance(p,a,b)<=2.001),'reeds remain in the shallows');
    } else {
      assert.ok(groundClear(p,city.waterAreas,.849),'stones and low plants stay on land');
      assert.ok(edges.some(([a,b])=>segmentDistance(p,a,b)<=2.551),'land detail stays at the shore');
    }
    for (const {line,margin} of routes) for(let j=1;j<line.points.length;j++)
      assert.ok(segmentDistance(p,line.points[j-1],line.points[j])>=margin-.001,`${kind} clears road, sidewalk and pedestrian corridors`);
  }
  for(const mesh of shoreMeshes(water)) {
    const pos=mesh.geometry.getAttribute('position');
    for(const attribute of Object.values(mesh.geometry.attributes)) assert.ok(attribute.array.every(Number.isFinite));
    for(let i=0;i<pos.count;i++) {
      const wind=mesh.name==='shore stones'?0:Math.hypot(.035,.018)*pos.getY(i)**2;
      assert.ok((Math.hypot(pos.getX(i),pos.getZ(i))+wind)*1.15<.85,'full scaled geometry and wind fit reserved clearance');
    }
    assert.ok(mesh.geometry.getAttribute('position').count<2000,'each clump stays low polygon');
  }
  return items;
}

test('repeatable planting keeps complete footprints off walls, paths and islands',()=>{
  const water=createWater({scene:new THREE.Scene(),city:fixture}), repeat=createWater({scene:new THREE.Scene(),city:fixture});
  try {
    const items=checkPlacement(water,fixture);
    for(const kind of ['shore reeds','shore stones','shore low plants']) assert.ok(items.some(p=>p.kind===kind));
    assert.ok(items.some(({p})=>inRing(p,island)),'an island may have land plants without losing its dry interior');
    assert.deepEqual(items,placements(repeat),'deterministic planting');
    const perimeter=outer.reduce((n,p,i)=>n+Math.hypot(p[0]-outer[(i+1)%outer.length][0],p[1]-outer[(i+1)%outer.length][1]),0);
    assert.ok(items.filter(p=>p.kind==='shore reeds').length<perimeter/3.6,'reed beds should leave open gaps');
  } finally {water.dispose();repeat.dispose();}
});

test('quality and distance bound local detail and disposal releases shared resources once',()=>{
  const scene=new THREE.Scene(), water=createWater({scene,city:fixture});
  const geometries=new Set(),materials=new Set(),textures=new Set(),meshes=shoreMeshes(water);
  water.group.traverse(m=>{
    if(m.geometry) geometries.add(m.geometry);
    if(m.material) {materials.add(m.material);if(m.material.uniforms?.shoreDistance) textures.add(m.material.uniforms.shoreDistance.value);}
  });
  let disposed=0;
  for(const resource of [...geometries,...materials,...textures,...meshes]) resource.addEventListener('dispose',()=>disposed++);
  const count=()=>meshes.filter(m=>m.visible).reduce((n,m)=>n+m.count,0);
  water.update(.3,fixture.spawn,'high');const high=count();
  assert.ok(high>0 && meshes.filter(m=>m.visible).length<=24);
  water.update(0,fixture.spawn,'medium');const medium=count();
  assert.ok(medium>0 && medium<high && meshes.filter(m=>m.visible).length<=15);
  water.update(0,fixture.spawn,'low');
  assert.ok(count()>0 && count()<medium);
  assert.ok(meshes.filter(m=>m.visible).length<=2);
  assert.ok(meshes.filter(m=>m.visible).every(m=>m.name==='shore reeds'));
  assert.equal(water.group.children[0].material.uniforms.detail.value,0);
  water.update(0,{x:10000,y:0,z:10000},'high');assert.equal(count(),0,'teleport must cull immediately');
  water.update(0,{...fixture.spawn,y:800},'high');assert.equal(count(),0,'rooftop/overhead view omits tiny shore detail');
  assert.ok(water.group.children.filter(m=>!m.isInstancedMesh).every(m=>m.visible),'lake coverage remains at every quality and altitude');
  water.dispose();
  assert.equal(scene.children.length,0);
  assert.equal(disposed,geometries.size+materials.size+textures.size+meshes.length);
});

test('actual lake polygons retain islands and supply bounded detail at the P1 shore',async()=>{
  const data=JSON.parse(await readFile(new URL('../public/data/poz.json',import.meta.url)));
  const city={waterAreas:data.water,roads:data.roads,paths:data.paths,buildings:data.buildings};
  const water=createWater({scene:new THREE.Scene(),city});
  try {
    const items=checkPlacement(water,city);
    assert.equal(water.group.children.filter(m=>!m.isInstancedMesh).length,data.water.length);
    assert.ok(items.length>1000 && items.length<8000,'detail is bounded by shoreline length');
    assert.ok(items.filter(({p})=>inRing(p,data.priorityBoundary)).length>250,'P1 receives shore detail');
    water.update(.3,{x:-360,y:2,z:-15},'high');
    assert.ok(shoreMeshes(water).some(m=>m.visible && m.name==='shore reeds'));
    assert.ok(shoreMeshes(water).filter(m=>m.visible).length<=24);
    let bytes=0,triangles=0;
    for (const mesh of water.group.children.filter(m=>!m.isInstancedMesh)) {
      bytes+=mesh.material.uniforms.shoreDistance.value.image.data.byteLength;
      triangles+=mesh.geometry.index.count/3;
    }
    assert.ok(bytes<512*1024 && triangles<2000,'water does not require a dense animated mesh or large textures');
  } finally {water.dispose();}
});
