import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { treePositions, groundUV, chestnutFoliage } from '../src/world/landscape.js';
import { groundClear, segmentDistance } from '../src/life/routes.js';

test('planting fills usable green space without blocking walls, water, roads or paths', () => {
  const boundary=[[-70,-70],[70,-70],[70,70],[-70,70]];
  const data={boundary,priorityBoundary:boundary,trees:[[0,0],[40,40]],
    buildings:[{points:[[-9,-9],[9,-9],[9,9],[-9,9]]}],
    water:[{points:[[25,-60],[60,-60],[60,-25],[25,-25]]}],
    green:[{points:boundary,holes:[]}],
    roads:[{width:10,points:[[-60,20],[60,20]]}], paths:[{points:[[-55,-50],[-55,50]]}]};
  const trees=treePositions(data);
  assert.ok(trees.length>15,'usable lawns and path edges should be planted');
  assert.deepEqual(trees,treePositions(data),'layout must be deterministic');
  assert.ok(trees.some(([x,z])=>x===40&&z===40),'safe mapped trees are retained');
  for (const p of trees) {
    assert.ok(groundClear(p,[...data.buildings,...data.water],3.4));
    assert.ok(segmentDistance(p,...data.roads[0].points)>=6.7);
    assert.ok(segmentDistance(p,...data.paths[0].points)>=2.15);
    assert.ok(trees.every(q=>p===q || Math.hypot(p[0]-q[0],p[1]-q[1])>=9));
  }
});

test('ground texture scale stays the same across separate surface meshes', () => {
  const a=groundUV(new THREE.PlaneGeometry(8,8).rotateX(-Math.PI/2));
  const b=groundUV(new THREE.PlaneGeometry(8,8).rotateX(-Math.PI/2).translate(8,0,0));
  const uvA=a.getAttribute('uv'),uvB=b.getAttribute('uv');
  for(let i=0;i<uvA.count;i++) {
    assert.equal(uvB.getX(i)-uvA.getX(i),2);
    assert.equal(uvB.getY(i),uvA.getY(i));
  }
  a.dispose();b.dispose();
});

test('chestnut foliage has finite coloured leaves above pedestrian headroom', () => {
  const geometry=chestnutFoliage();geometry.computeBoundingBox();
  for(const name of ['position','normal','color']) assert.ok(geometry.getAttribute(name).array.every(Number.isFinite));
  assert.equal(geometry.getAttribute('color').count,geometry.getAttribute('position').count);
  assert.ok(geometry.boundingBox.min.y>3.5 && geometry.boundingBox.max.y<10);
  assert.ok(geometry.boundingBox.max.x>3 && geometry.boundingBox.min.x< -3);
  geometry.dispose();
});
