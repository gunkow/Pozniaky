import * as THREE from 'three';
import { inRing } from '../life/routes.js';

const landmarks = new Set(['way/51965650', 'way/333088370']);
export const hasLandmarkFacade = id => landmarks.has(id);

// Photo references: Domik.ua, Grigorenka 18-A (2011) and Urlivska 24 (2012).
// shortcut: individual apartments and the unseen elevations are approximated; survey them to place exact openings.
export function createLandmarkFacades({ scene, buildings }) {
  const group = new THREE.Group();
  group.name = 'landmark facades';
  scene.add(group);
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshStandardMaterial({ roughness: 0.88 });
  const details = [];
  const dummy = new THREE.Object3D(), color = new THREE.Color();

  for (const building of buildings) {
    if (!hasLandmarkFacade(building.id) || !building.footprint?.length || !(building.height > 0)) continue;
    const ring = building.footprint;
    const edges = ring.map((a, i) => [a, ring[(i + 1) % ring.length]])
      .filter(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.1);
    if (!edges.length) continue;
    const longest = edges.reduce((best, edge) => Math.hypot(edge[1][0]-edge[0][0], edge[1][1]-edge[0][1]) > Math.hypot(best[1][0]-best[0][0], best[1][1]-best[0][1]) ? edge : best);
    const axisLength = Math.hypot(longest[1][0]-longest[0][0], longest[1][1]-longest[0][1]);
    const axis = [(longest[1][0]-longest[0][0])/axisLength, (longest[1][1]-longest[0][1])/axisLength];
    const projections = ring.map(p => p[0]*axis[0] + p[1]*axis[1]);
    const min = Math.min(...projections), span = Math.max(...projections)-min;
    const isUrlivska = building.id === 'way/333088370';
    const floors = Math.max(1, Math.round(building.height / 3.1)), floorHeight = building.height / floors;
    const solid = p => inRing(p, ring) && !(building.holes || []).some(h => inRing(p, h));
    const base = [], fine = [];

    for (const edgeRing of [ring, ...(building.holes || [])]) for (let i=0; i<edgeRing.length; i++) {
      const a=edgeRing[i], b=edgeRing[(i+1)%edgeRing.length];
      const dx=b[0]-a[0], dz=b[1]-a[1], length=Math.hypot(dx,dz);
      if (length < 0.1) continue;
      let nx=-dz/length, nz=dx/length;
      const x=(a[0]+b[0])/2, z=(a[1]+b[1])/2;
      const left=solid([x+nx*0.1,z+nz*0.1]), right=solid([x-nx*0.1,z-nz*0.1]);
      if (left === right) continue;
      if (left) { nx=-nx; nz=-nz; }
      const angle=Math.atan2(nx,nz);
      const put=(list,t,y,offset,w,h,depth,shade) => list.push([a[0]+dx*t+nx*offset,y,a[1]+dz*t+nz*offset,angle,w,h,depth,shade]);
      put(base,.5,building.height/2,.03,length,building.height,.04,isUrlivska?'#e1dfd2':'#d7d2c4');
      put(base,.5,Math.min(floorHeight,building.height)/2,.065,length,Math.min(floorHeight,building.height),.035,isUrlivska?'#999993':'#89847f');
      const cols=Math.floor(length / 3.1);
      if (!cols) continue;
      const cell=length/cols;
      const parallel=Math.abs((dx*axis[0]+dz*axis[1])/length) > .9;
      for (let col=0;col<cols;col++) {
        const t=(col+.5)/cols;
        const along=((a[0]+dx*t)*axis[0]+(a[1]+dz*t)*axis[1]-min)/span;
        const stair=isUrlivska && parallel && along>.43 && along<.57;
        const balcony=isUrlivska ? parallel && (along<.13 || along>.87) : col%5===1 || col%5===4;
        for (let floor=1;floor<floors;floor++) {
          const y=(floor+.5)*floorHeight;
          if (!isUrlivska) {
            const grey=(Math.floor(floor/4)+Math.floor(col/3))%2===1;
            put(base,t,y,.065,cell-.025,floorHeight-.025,.035,grey?'#b3b4ae':'#d7d1c2');
          } else if (stair) {
            put(base,t,y,.07,cell-.04,floorHeight-.04,.04,'#343b3c');
          } else {
            put(base,t,y-floorHeight*.31,.075,cell*.92,floorHeight*.32,.04,balcony?'#686c6c':'#d5a73f');
          }
          const open=!isUrlivska && balcony && (floor+col)%4===0;
          const width=Math.min(cell*.76, balcony?2.45:1.65), height=Math.min(floorHeight*.58,1.75);
          put(base,t,y+.1,.105,width,height,.035,open?'#485356':stair?'#788184':'#769098');
          if (open) put(base,t,y-floorHeight*.26,.18,width+.08,floorHeight*.29,.18,'#b5b4ac');
          if (isUrlivska && balcony) put(base,t,y-floorHeight*.21,.21,cell*.86,floorHeight*.36,.23,'#686c6c');
          const frame='#e3e1d7';
          put(fine,t,y+.1+height/2,.135,width+.07,.07,.04,frame);
          put(fine,t,y+.1-height/2,.135,width+.07,.07,.04,frame);
          put(fine,t-width/(2*length),y+.1,.135,.07,height,.04,frame);
          put(fine,t+width/(2*length),y+.1,.135,.07,height,.04,frame);
          if (width>1.3) put(fine,t,y+.1,.14,.055,height,.04,frame);
        }
      }
      for (let floor=1;floor<floors;floor++) put(fine,.5,floor*floorHeight,.095,length,.045,.025,isUrlivska?'#c5c2b7':'#a6a49d');
    }
    function batch(name, entries) {
      if (!entries.length) return null;
      const mesh=new THREE.InstancedMesh(geometry,material,entries.length);
      mesh.name=name; mesh.userData.buildingId=building.id;
      entries.forEach(([x,y,z,angle,w,h,d,shade],i) => {
        dummy.position.set(x,y,z); dummy.rotation.set(0,angle,0); dummy.scale.set(w,h,d); dummy.updateMatrix();
        mesh.setMatrixAt(i,dummy.matrix); mesh.setColorAt(i,color.set(shade));
      });
      mesh.computeBoundingSphere();
      group.add(mesh); return mesh;
    }
    batch('landmark facade',base);
    const detail=batch('landmark facade detail',fine);
    if (detail) details.push({ mesh:detail, center:building.center || new THREE.Vector3((Math.min(...ring.map(p=>p[0]))+Math.max(...ring.map(p=>p[0])))/2,0,(Math.min(...ring.map(p=>p[1]))+Math.max(...ring.map(p=>p[1])))/2) });
  }
  return {
    group,
    update(dt, playerPosition, quality) {
      for (const {mesh,center} of details) mesh.visible=quality !== 'low' && (!playerPosition || Math.hypot(center.x-playerPosition.x,center.z-playerPosition.z)<300);
    },
    dispose() { group.removeFromParent(); group.children.forEach(mesh => mesh.dispose()); geometry.dispose(); material.dispose(); }
  };
}
