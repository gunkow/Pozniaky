import * as THREE from 'three';
import { groundClear, inRing, sampleSegment, segmentDistance } from '../life/routes.js';

// Added trees are plausible planting, not surveyed individual OSM trees.
export function treePositions(data) {
  const points = [], obstacles = [...data.buildings, ...data.water];
  const corridors = [...data.roads.map(line => [line, (line.width || 7)/2+1.7]),
    ...data.paths.map(line => [line, (line.width || 2.1)/2+1.1])].flatMap(([line, margin]) =>
    line.points.slice(1).map((b,i) => {
      const a = line.points[i];
      return { a, b, margin, minX: Math.min(a[0],b[0])-margin, maxX: Math.max(a[0],b[0])+margin,
        minZ: Math.min(a[1],b[1])-margin, maxZ: Math.max(a[1],b[1])+margin };
    }));
  const plant = p => {
    if (!inRing(p,data.boundary) || !groundClear(p,obstacles,3.4)) return;
    if (corridors.some(s => p[0]>=s.minX && p[0]<=s.maxX && p[1]>=s.minZ && p[1]<=s.maxZ && segmentDistance(p,s.a,s.b)<s.margin)) return;
    if (points.some(q => (p[0]-q[0])**2+(p[1]-q[1])**2 < 81)) return;
    points.push(p);
  };
  data.trees.forEach(plant);
  for (const area of data.green) {
    const xs=area.points.map(p=>p[0]), zs=area.points.map(p=>p[1]);
    for (let x=Math.min(...xs)+4; x<Math.max(...xs); x+=19) for (let z=Math.min(...zs)+4; z<Math.max(...zs); z+=19) {
      const p=[x+Math.sin(x*.73+z)*3,z+Math.cos(z*.43-x)*3];
      if (inRing(p,area.points) && !(area.holes||[]).some(h=>inRing(p,h))) plant(p);
    }
  }
  for (const path of data.paths) for (let i=1;i<path.points.length;i++) {
    const a=path.points[i-1],b=path.points[i],length=Math.hypot(b[0]-a[0],b[1]-a[1]);
    for (let d=8;d<length-4;d+=28) for (const side of [-1,1]) {
      const p=sampleSegment(a,b,d/length,side*4.4);
      if (inRing(p,data.priorityBoundary)) plant(p);
    }
  }
  return points;
}

export function groundUV(geometry, metres=4) {
  const p=geometry.getAttribute('position'), uv=new Float32Array(p.count*2);
  for (let i=0;i<p.count;i++) { uv[i*2]=p.getX(i)/metres; uv[i*2+1]=-p.getZ(i)/metres; }
  geometry.setAttribute('uv',new THREE.BufferAttribute(uv,2));
  return geometry;
}

// Folded, palm-shaped leaves give nearby crowns gaps and a recognisable chestnut silhouette.
export function chestnutFoliage() {
  const positions=[],colors=[],up=new THREE.Vector3(0,1,0),q=new THREE.Quaternion(),v=new THREE.Vector3();
  const palette=['#3b6739','#507d40','#6d944e','#81a557'].map(c=>new THREE.Color(c));
  for (let cluster=0;cluster<240;cluster++) {
    const lobe=cluster%5, angle=lobe*Math.PI/2;
    const center=new THREE.Vector3(lobe===4?0:Math.sin(angle)*1.5,lobe===4?7.4:6.4+(lobe%2)*.6,lobe===4?0:Math.cos(angle)*1.5);
    const y=1-2*((Math.floor(cluster/5)+.5)/48),azimuth=cluster*2.39996,r=Math.sqrt(1-y*y);
    const normal=new THREE.Vector3(Math.sin(azimuth)*r,y,Math.cos(azimuth)*r);
    center.addScaledVector(normal,1.5);q.setFromUnitVectors(up,normal);
    for (let leaf=0;leaf<7;leaf++) {
      const a=(leaf-3)*.52+azimuth,length=.32+Math.sin((leaf+1)*Math.PI/8)*.20,width=length*.2;
      const dx=Math.sin(a),dz=Math.cos(a);
      const corners=[[0,0,0],[dx*length*.55-dz*width,0,dz*length*.55+dx*width],
        [dx*length,0,dz*length],[dx*length*.55+dz*width,0,dz*length*.55-dx*width],[dx*length*.5,.045,dz*length*.5]];
      for (const index of [0,1,4,1,2,4,2,3,4,3,0,4]) {
        v.fromArray(corners[index]).applyQuaternion(q).add(center);positions.push(v.x,v.y,v.z);
        palette[(cluster+leaf)%palette.length].toArray(colors,colors.length);
      }
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.computeVertexNormals();
  return geometry;
}
