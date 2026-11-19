import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { inRing, segmentDistance } from '../src/life/routes.js';
import { createLandmarkFacades, hasLandmarkFacade, FACADE_STYLES, BUILDING_STYLES, getFacadeStyle } from '../src/world/facades.js';

const data=JSON.parse(await readFile(new URL('../public/data/poz.json',import.meta.url)));
const ids=['way/51965650','way/333088370','way/51965651','way/51965645','way/51965653','way/51965403'];
const styleIds=['way/151482056','way/336648844','way/377556445'];
const allIds=[...ids,...styleIds];
const buildings=data.buildings.filter(b=>ids.includes(b.id)).map(b=>({...b,footprint:b.points}));
const allBuildings=data.buildings.filter(b=>allIds.includes(b.id)).map(b=>({...b,footprint:b.points}));

test('reusable facade styles cover Hryhorenka 14/16, 12, and 12-A', () => {
  assert.equal(BUILDING_STYLES['way/51965651'],'ktu-red-accents');
  assert.equal(BUILDING_STYLES['way/151482056'],'ktu-red-accents');
  assert.equal(BUILDING_STYLES['way/336648844'],'ktu-yellow-ochre');
  assert.equal(BUILDING_STYLES['way/377556445'],'t25-terracotta');
  assert.strictEqual(getFacadeStyle('way/51965651'),getFacadeStyle('way/151482056'));
  assert.notEqual(FACADE_STYLES['ktu-red-accents'].wall,FACADE_STYLES['ktu-yellow-ochre'].wall);
  assert.notEqual(FACADE_STYLES['ktu-yellow-ochre'].wall,FACADE_STYLES['t25-terracotta'].wall);
  assert.equal(getFacadeStyle('way/1'),null);
  assert.equal(allBuildings.length,allIds.length);
  const scene=new THREE.Scene();
  const facades=createLandmarkFacades({scene,buildings:allBuildings});
  assert.equal(facades.group.children.length,allIds.length*2);
  const matrix=new THREE.Matrix4(), position=new THREE.Vector3(), rotation=new THREE.Quaternion(), scale=new THREE.Vector3();
  const permanent=facades.group.children.filter(m=>m.name==='landmark facade');
  for (const id of styleIds) {
    const building=allBuildings.find(b=>b.id===id), ring=building.footprint;
    const buildingMeshes=facades.group.children.filter(m=>m.userData.buildingId===id);
    assert.equal(buildingMeshes.length,2);
    assert.ok(buildingMeshes.reduce((sum,m)=>sum+m.count,0)<16000,`${id} instance budget`);
    for (const mesh of buildingMeshes) for (let i=0;i<mesh.count;i++) {
      mesh.getMatrixAt(i,matrix); matrix.decompose(position,rotation,scale);
      const distance=Math.min(...ring.map((p,j)=>segmentDistance([position.x,position.z],p,ring[(j+1)%ring.length])));
      assert.ok(distance<.56,`${id} detail stays on an OSM wall: ${distance}`);
      assert.ok(position.y-scale.y/2>=-1e-5 && position.y+scale.y/2<=building.height+1e-5,`${id} stays within OSM height`);
      const normal=new THREE.Vector3(0,0,1).applyQuaternion(rotation);
      assert.ok(!inRing([position.x+normal.x*.5,position.z+normal.z*.5],ring),`${id} faces outside`);
    }
    const mesh=permanent.find(m=>m.userData.buildingId===id);
    const hasColor=hex=>{const c=new THREE.Color(hex);return Array.from({length:mesh.count},(_,i)=>i).some(i=>Math.abs(mesh.instanceColor.getX(i)-c.r)<1e-5 && Math.abs(mesh.instanceColor.getY(i)-c.g)<1e-5 && Math.abs(mesh.instanceColor.getZ(i)-c.b)<1e-5);};
    assert.ok(hasColor(getFacadeStyle(id).wall),`${id} uses its style wall color`);
    if (id==='way/336648844') {
      assert.ok(hasColor(getFacadeStyle(id).accent),`${id} uses golden-ochre accents`);
      assert.ok(hasColor(getFacadeStyle(id).core),`${id} uses terracotta alternating core bays`);
    }
  }
  facades.dispose();
});

test('selected OSM buildings receive bounded, batched facades', () => {
  assert.equal(buildings.length,ids.length);
  assert.ok(ids.every(hasLandmarkFacade));
  assert.equal(hasLandmarkFacade('51965650'),false);
  assert.equal(hasLandmarkFacade('way/1'),false);
  const scene=new THREE.Scene();
  const facades=createLandmarkFacades({scene,buildings:[...buildings,{...buildings[0],id:'way/1'}]});
  assert.equal(facades.group.parent,scene);
  assert.equal(facades.group.children.length,ids.length*2,'one permanent and one detail draw per building');
  assert.ok(facades.group.children.reduce((sum,mesh)=>sum+mesh.count,0)<55000,'total instance budget');
  for (const id of ids) assert.ok(facades.group.children.filter(m=>m.userData.buildingId===id).reduce((sum,m)=>sum+m.count,0)<16000,`${id} instance budget`);
  const matrix=new THREE.Matrix4(), position=new THREE.Vector3(), rotation=new THREE.Quaternion(), scale=new THREE.Vector3();
  for (const mesh of facades.group.children) {
    assert.ok(mesh.isInstancedMesh);
    assert.equal(mesh.geometry,facades.group.children[0].geometry);
    assert.equal(mesh.material,facades.group.children[0].material);
    assert.ok(ids.includes(mesh.userData.buildingId));
    const building=buildings.find(b=>b.id===mesh.userData.buildingId), ring=building.footprint;
    assert.ok(mesh.count>20);
    for (let i=0;i<mesh.count;i++) {
      mesh.getMatrixAt(i,matrix); matrix.decompose(position,rotation,scale);
      const distance=Math.min(...ring.map((p,j)=>segmentDistance([position.x,position.z],p,ring[(j+1)%ring.length])));
      assert.ok(distance<.56,`detail stays on an OSM wall: ${distance}`);
      assert.ok(position.y-scale.y/2>=-1e-5 && position.y+scale.y/2<=building.height+1e-5,'facade stays within OSM height');
      const normal=new THREE.Vector3(0,0,1).applyQuaternion(rotation);
      assert.ok(!inRing([position.x+normal.x*.5,position.z+normal.z*.5],ring),'facade faces outside');
    }
  }
  const permanent=facades.group.children.filter(m=>m.name==='landmark facade');
  const colors=mesh=>new Set(Array.from({length:mesh.count},(_,i)=>[mesh.instanceColor.getX(i),mesh.instanceColor.getY(i),mesh.instanceColor.getZ(i)].map(n=>n.toFixed(3)).join(',')));
  assert.ok(permanent.every(m=>colors(m).size>=5),'panels, glass and balcony accents are distinct');
  const expectedAccents = ['#9b5553','#b7a06e','#5e4848','#c3a36b'];
  for (const [index,id] of ids.slice(2).entries()) {
    const mesh=permanent.find(m=>m.userData.buildingId===id), accent=new THREE.Color(expectedAccents[index]);
    assert.ok(Array.from({length:mesh.count},(_,i)=>i).some(i=>Math.abs(mesh.instanceColor.getX(i)-accent.r)<1e-5 && Math.abs(mesh.instanceColor.getY(i)-accent.g)<1e-5 && Math.abs(mesh.instanceColor.getZ(i)-accent.b)<1e-5),`${id} retains its reference accent`);
  }
  facades.dispose();
});

test('windows remain at low quality and distance; owned resources are disposed', () => {
  const scene=new THREE.Scene(), facades=createLandmarkFacades({scene,buildings});
  const permanent=facades.group.children.filter(m=>m.name==='landmark facade');
  const detail=facades.group.children.filter(m=>m.name==='landmark facade detail');
  facades.update(0,new THREE.Vector3(10000,0,10000),'high');
  assert.ok(permanent.every(m=>m.visible));
  assert.ok(detail.every(m=>!m.visible));
  facades.update(0,new THREE.Vector3(0,0,0),'low');
  assert.ok(permanent.every(m=>m.visible));
  assert.ok(detail.every(m=>!m.visible));
  facades.update(0,new THREE.Vector3(0,0,0),'high');
  assert.ok(detail.every(m=>m.visible));
  const glass=new THREE.Color('#769098');
  assert.ok(permanent.every(mesh=>Array.from({length:mesh.count},(_,i)=>i).some(i=>Math.abs(mesh.instanceColor.getX(i)-glass.r)<1e-5 && Math.abs(mesh.instanceColor.getY(i)-glass.g)<1e-5 && Math.abs(mesh.instanceColor.getZ(i)-glass.b)<1e-5)), 'glass is in the always-visible batches');
  let geometryDisposed=0, materialDisposed=0, instancesDisposed=0;
  for (const mesh of facades.group.children) mesh.addEventListener('dispose',()=>instancesDisposed++);
  permanent[0].geometry.addEventListener('dispose',()=>geometryDisposed++);
  permanent[0].material.addEventListener('dispose',()=>materialDisposed++);
  facades.dispose();
  assert.equal(facades.group.parent,null);
  assert.equal(geometryDisposed,1);
  assert.equal(materialDisposed,1);
  assert.equal(instancesDisposed,ids.length*2);
});

test('wall normals work for reversed outlines and courtyard holes', () => {
  const footprint=[[0,0],[0,20],[20,20],[20,0]], holes=[[[5,5],[15,5],[15,15],[5,15]]];
  const scene=new THREE.Scene(), facades=createLandmarkFacades({scene,buildings:ids.map(id=>({id,height:12.4,footprint,holes}))});
  const matrix=new THREE.Matrix4(), p=new THREE.Vector3(), q=new THREE.Quaternion(), scale=new THREE.Vector3();
  let courtyard=0;
  for (const mesh of facades.group.children) for (let i=0;i<mesh.count;i++) {
    mesh.getMatrixAt(i,matrix); matrix.decompose(p,q,scale);
    const normal=new THREE.Vector3(0,0,1).applyQuaternion(q), point=[p.x+normal.x*.3,p.z+normal.z*.3];
    if (inRing([p.x,p.z],holes[0])) { courtyard++; assert.ok(inRing(point,holes[0])); }
    else assert.ok(!inRing(point,footprint));
  }
  assert.ok(courtyard>0);
  facades.dispose();
});

test('expanded P1 + P2 perimeter district styles and unfinished Priozernyi integrate cleanly', () => {
  const mappedIds = Object.keys(BUILDING_STYLES);
  assert.ok(mappedIds.length >= 173, `expected >=173 mapped buildings, got ${mappedIds.length}`);
  for (const styleKey of [
    'urlivska-slate-blue',
    'pozniaky2-lime-ochre',
    'akhmatovoi-cobalt-beige',
    'unfinished-priozernyi',
    'korona-silver-tower',
    'abrikos-scanroc',
    'pozniaky8-espresso',
    'kindergarten-pastel',
    'civic-clinic-stone',
    'office-beige-glass',
    'tradytsiia-yellow-orange',
    'dniprovska-curved-sand',
    'civic-logos-school',
  ]) {
    assert.ok(FACADE_STYLES[styleKey], `missing style ${styleKey}`);
  }
  assert.equal(BUILDING_STYLES['way/433138786'], 'tradytsiia-yellow-orange');
  assert.equal(BUILDING_STYLES['way/62175609'], 'dniprovska-curved-sand');
  assert.equal(BUILDING_STYLES['way/110342948'], 'civic-logos-school');
  const mappedBuildings = data.buildings.filter(b => BUILDING_STYLES[b.id]).map(b => ({ ...b, footprint: b.points }));
  assert.equal(mappedBuildings.length, mappedIds.length, 'every BUILDING_STYLES id exists in poz.json');

  const scene = new THREE.Scene();
  const facades = createLandmarkFacades({ scene, buildings: mappedBuildings });
  assert.ok(facades.group.children.length >= mappedIds.length && facades.group.children.length <= mappedIds.length * 2);

  const matrix = new THREE.Matrix4(), pos = new THREE.Vector3(), rot = new THREE.Quaternion(), scale = new THREE.Vector3();
  for (const b of mappedBuildings) {
    const meshes = facades.group.children.filter(m => m.userData.buildingId === b.id);
    assert.ok(meshes.length >= 1 && meshes.length <= 2, `${b.id} produces 1..2 facade meshes`);
    assert.ok(meshes.some(m => m.name === 'landmark facade'), `${b.id} has permanent facade batch`);
    assert.ok(meshes.reduce((s, m) => s + m.count, 0) < 16000, `${b.id} stays within instance budget`);
    const rings = [b.footprint, ...(b.holes || [])];
    const isPriozernyi = b.id === 'way/133887298';
    for (const mesh of meshes) {
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        matrix.decompose(pos, rot, scale);
        const dist = Math.min(...rings.flatMap(r => r.map((p, j) => segmentDistance([pos.x, pos.z], p, r[(j + 1) % r.length]))));
        assert.ok(dist < 0.56, `${b.id} stays on OSM wall/hole: ${dist}`);
        assert.ok(pos.y - scale.y / 2 >= -1e-4 && pos.y + scale.y / 2 <= b.height + 1e-4, `${b.id} within height`);
        const n = new THREE.Vector3(0, 0, 1).applyQuaternion(rot);
        const outPt = [pos.x + n.x * 0.4, pos.z + n.z * 0.4];
        const hole = (b.holes || []).find(h => inRing([pos.x, pos.z], h));
        if (hole) assert.ok(inRing(outPt, hole), `${b.id} courtyard faces inside hole`);
        else assert.ok(!inRing(outPt, b.footprint), `${b.id} exterior faces outside footprint`);
        if (isPriozernyi) {
          assert.ok(!(scale.z > 0.0265 && scale.z < 0.034), `Priozernyi dark voids must not trigger night glow depth: ${scale.z}`);
        }
      }
    }
  }
  facades.dispose();
  assert.equal(scene.children.length, 0);
});

