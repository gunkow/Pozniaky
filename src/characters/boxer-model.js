import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Forearm.L/R local coordinates at the wrapped fist, shared with boxer.glb.
export const BOXER_BANDAGE_ORIGIN = Object.freeze([0, -.39168, .012]);

export function createBoxerModel() {
  const model = new THREE.Group(); model.name = 'Boxer';
  const materials = Object.fromEntries(Object.entries({ skin:0x9c573b, shadow:0x381b12, hair:0x080605, blue:0x03246b, yellow:0xfaa306, white:0xe0ded0, boot:0x060a11, eye:0xccc2ab }).map(([name,color]) => [name,new THREE.MeshStandardMaterial({color,roughness:.75})]));
  const sphere = new THREE.SphereGeometry(1, 20, 12);
  const profiles=[];
  const pivot = (parent,name,pos) => { const g=new THREE.Group(); g.name=name; g.position.set(...pos); parent.add(g); return g; };
  const part = (parent,pos,scale,material) => { const m=new THREE.Mesh(sphere,materials[material]); m.position.set(...pos); m.scale.set(...scale); parent.add(m); };
  const form = (parent,pos,profile,depth,material) => {
    const geometry=new THREE.LatheGeometry(profile.map(([y,r])=>new THREE.Vector2(r,y)),24);
    profiles.push(geometry);
    const m=new THREE.Mesh(geometry,materials[material]); m.position.set(...pos); m.scale.z=depth; parent.add(m);
  };
  const torso=pivot(model,'Torso',[0,1.03,0]);
  form(torso,[0,0,0],[[-.02,.24],[.04,.25],[.12,.255],[.22,.27],[.32,.32],[.41,.35],[.48,.32],[.53,.24],[.57,.11]],.52,'skin');
  form(torso,[0,0,0],[[-.20,.255],[-.16,.29],[-.08,.29],[.015,.255],[.04,.25]],.61,'blue');
  form(torso,[0,0,0],[[.006,.256],[.065,.256]],.61,'yellow');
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
    form(arm,[s*.04,0,0],[[-.31,.072],[-.26,.082],[-.18,.098],[-.10,.105],[-.025,.10],[.025,.075]],.94,'skin');
    const fore=pivot(arm,s<0?'Forearm.L':'Forearm.R',[s*.045,-.30,0]);
    form(fore,[0,0,0],[[-.24,.066],[-.20,.073],[-.13,.083],[-.06,.086],[.01,.073],[.04,.06]],.95,'skin');
    form(fore,[0,0,0],[[-.29,.071],[-.24,.073],[-.19,.071]],1,'white');
    part(fore,[0,-.335,.012],[.092,.10,.082],'white');
    part(fore,[s*.071,-.31,.045],[.038,.056,.045],'white');
    for (let i=0;i<3;i++) part(fore,[0,-.30-i*.031,.083],[.077,.006,.012],'eye');
    const leg=pivot(torso,s<0?'Leg.L':'Leg.R',[s*.145,-.15,0]);
    form(leg,[0,0,0],[[-.21,.14],[-.17,.15],[-.08,.155],[.02,.14],[.08,.12]],.91,'blue');
    form(leg,[0,0,0],[[-.215,.142],[-.19,.145]],.91,'yellow');
    form(leg,[0,0,0],[[-.38,.075],[-.33,.095],[-.25,.115],[-.17,.12]],.94,'skin');
    const shin=pivot(leg,s<0?'Shin.L':'Shin.R',[0,-.36,0]);
    form(shin,[0,0,0],[[-.29,.065],[-.24,.071],[-.16,.088],[-.08,.09],[0,.075],[.03,.07]],.9,'skin');
    form(shin,[0,0,0],[[-.49,.075],[-.43,.08],[-.33,.073],[-.25,.08],[-.22,.082]],.95,'boot');
    part(shin,[0,-.445,.045],[.08,.068,.14],'boot');
    part(shin,[0,-.505,.055],[.082,.015,.15],'white');
    for (let i=0;i<6;i++) part(shin,[0,-.265-i*.031,.077],[.046,.006,.008],'white');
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
  profiles.forEach(geometry=>geometry.dispose());
  return model;
}
