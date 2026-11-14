import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Forearm.L/R local coordinates at the wrapped fist, shared with boxer.glb.
export const BOXER_BANDAGE_ORIGIN = Object.freeze([0, -.39168, .012]);

export function createBoxerModel() {
  const model = new THREE.Group(); model.name = 'Boxer';
  const materials = Object.fromEntries(Object.entries({ skin:0x9c573b, shadow:0x381b12, hair:0x080605, blue:0x03246b, yellow:0xfaa306, white:0xe0ded0, boot:0x060a11, eye:0xccc2ab }).map(([name,color]) => [name,new THREE.MeshStandardMaterial({color,roughness:.75})]));
  const sphere = new THREE.SphereGeometry(1, 20, 12);
  const pivot = (parent,name,pos) => { const g=new THREE.Group(); g.name=name; g.position.set(...pos); parent.add(g); return g; };
  const part = (parent,pos,scale,material) => { const m=new THREE.Mesh(sphere,materials[material]); m.position.set(...pos); m.scale.set(...scale); parent.add(m); };
  const torso=pivot(model,'Torso',[0,1.03,0]);
  part(torso,[0,.32,0],[.36,.26,.18],'skin');
  part(torso,[0,.10,0],[.26,.25,.15],'skin');
  part(torso,[0,-.10,0],[.29,.17,.175],'blue');
  part(torso,[0,.045,0],[.25,.045,.15],'yellow');
  part(torso,[0,.64,0],[.105,.12,.09],'skin');
  const head=pivot(torso,'Head',[0,.72,0]);
  part(head,[0,.12,0],[.18,.22,.15],'skin');
  part(head,[0,.0,.04],[.15,.08,.12],'skin');
  part(head,[0,.26,-.02],[.17,.115,.127],'hair');
  part(head,[0,.09,.16],[.04,.08,.055],'skin');
  part(head,[0,.008,.15],[.065,.006,.008],'shadow');
  for (const s of [-1,1]) {
    part(head,[s*.175,.11,0],[.035,.055,.03],'skin');
    part(head,[s*.075,.157,.14],[.043,.02,.012],'eye');
    part(head,[s*.075,.158,.152],[.012,.013,.008],'hair');
    part(head,[s*.075,.193,.14],[.064,.015,.023],'hair');
    const arm=pivot(torso,s<0?'Arm.L':'Arm.R',[s*.33,.43,0]);
    part(arm,[s*.035,-.04,0],[.115,.14,.125],'skin');
    part(arm,[s*.04,-.17,0],[.10,.17,.095],'skin');
    const fore=pivot(arm,s<0?'Forearm.L':'Forearm.R',[s*.045,-.30,0]);
    part(fore,[0,-.095,0],[.085,.15,.08],'skin');
    part(fore,[0,-.24,0],[.08,.085,.075],'white');
    part(fore,[0,-.335,.012],[.092,.10,.082],'white');
    part(fore,[s*.075,-.30,.037],[.037,.061,.047],'white');
    const leg=pivot(torso,s<0?'Leg.L':'Leg.R',[s*.145,-.15,0]);
    part(leg,[0,-.09,0],[.15,.14,.14],'blue');
    part(leg,[0,-.19,0],[.145,.025,.13],'yellow');
    part(leg,[0,-.25,0],[.118,.17,.115],'skin');
    const shin=pivot(leg,s<0?'Shin.L':'Shin.R',[0,-.36,0]);
    part(shin,[0,-.13,0],[.09,.19,.085],'skin');
    part(shin,[0,-.405,.035],[.085,.115,.14],'boot');
    part(shin,[0,-.505,.055],[.082,.015,.15],'white');
  }
  // Bake proportions before merging, preserving local pivot rotations and ownership.
  const pivots=[]; model.traverse(o => { if(o.isGroup) pivots.push(o); });
  for (const group of pivots) {
    group.position.x*=.94; group.position.y*=1.152;
    const byMaterial=new Map();
    for (const child of [...group.children]) if(child.isMesh) {
      child.updateMatrix();
      const geometry=child.geometry.clone().applyMatrix4(child.matrix).scale(.94,1.152,1);
      const pieces=byMaterial.get(child.material) || []; pieces.push(geometry); byMaterial.set(child.material,pieces); group.remove(child);
    }
    for (const [material,pieces] of byMaterial) {
      const geometry=mergeGeometries(pieces); pieces.forEach(piece=>piece.dispose()); group.add(new THREE.Mesh(geometry,material));
    }
  }
  sphere.dispose();
  return model;
}
