import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createBoxerModel, BOXER_BANDAGE_ORIGIN } from './boxer-model.js';

// The fallback is also useful when an asset request fails or while running headless tests.
function fallback() {
  const model = new THREE.Group();
  const mats = Object.fromEntries(Object.entries({ skin: 0xb97858, dress: 0x17171d, shoe: 0x090a0d, hair: 0xb98739, gold: 0xe0b566, lace: 0xeee5d1, eye: 0xf3ebdc, iris: 0x393e2b, lip: 0x974b45 }).map(([k, color]) => [k, new THREE.MeshStandardMaterial({ color, roughness: .7 })]));
  const sphere = new THREE.SphereGeometry(1, 20, 12);
  function part(parent, name, pos, scale, material) {
    const mesh = new THREE.Mesh(sphere, mats[material]); mesh.name = name; mesh.position.set(...pos); mesh.scale.set(...scale); parent.add(mesh); return mesh;
  }
  function pivot(parent, name, pos) { const g = new THREE.Group(); g.name = name; g.position.set(...pos); parent.add(g); return g; }
  const torso = pivot(model, 'Torso', [0, 1.08, 0]);
  part(torso, 'bodice', [0,.27,0], [.29,.38,.17], 'dress');
  part(torso, 'skirt', [0,-.08,0], [.34,.25,.2], 'dress');
  part(torso, 'neck', [0,.66,0], [.105,.15,.105], 'skin');
  const head = pivot(torso, 'Head', [0,.79,0]);
  part(head, 'face', [0,.13,0], [.205,.255,.17], 'skin');
  part(head, 'hair', [0,.20,-.075], [.211,.226,.14], 'hair');
  part(head, 'fringe', [-.055,.29,.135], [.155,.105,.052], 'hair');
  part(head, 'nose', [0,.095,.178], [.028,.055,.032], 'skin');
  part(head, 'mouth', [0,.035,.166], [.061,.013,.012], 'lip');
  for (const s of [-1,1]) {
    part(head, 'ear', [s*.205,.12,0], [.045,.07,.035], 'skin');
    part(head, 'earring', [s*.222,.065,.016], [.023,.023,.023], 'lace');
    part(head, 'eye', [s*.082,.16,.158], [.052,.029,.018], 'eye');
    part(head, 'iris', [s*.082,.16,.176], [.02,.021,.01], 'iris');
    for (let i=0; i<8; i++) part(torso, 'lace', [s*(.045+.027*i),.56+.009*i,.158], [.044,.025,.018], 'lace');
    const arm = pivot(torso, s<0?'Arm.L':'Arm.R', [s*.27,.48,0]);
    part(arm, 'upper sleeve', [s*.028,-.18,0], [.09,.20,.10], 'dress');
    const fore = pivot(arm, s<0?'Forearm.L':'Forearm.R', [s*.055,-.32,0]);
    part(fore, 'sleeve', [s*.012,-.13,0], [.065,.16,.07], 'dress');
    part(fore, 'hand', [s*.025,-.31,0], [.055,.09,.05], 'skin');
    const leg = pivot(torso, s<0?'Leg.L':'Leg.R', [s*.15,-.14,0]);
    part(leg, 'thigh', [0,-.18,0], [.10,.22,.10], 'skin');
    const shin = pivot(leg, s<0?'Shin.L':'Shin.R', [s*.01,-.35,0]);
    part(shin, 'calf', [0,-.22,0], [.07,.25,.07], 'skin');
    part(shin, 'shoe', [0,-.52,.055], [.075,.07,.14], 'shoe');
  }
  const crown = pivot(head, 'Crown', [0,.30,0]);
  for (let i=0;i<48;i++) for (let strand=0;strand<3;strand++) {
    const a=i*Math.PI*2/48, w=a*9+strand*Math.PI*2/3, rad=.205+.012*Math.sin(w);
    part(crown, 'crown', [rad*Math.cos(a),.025*Math.cos(w),-rad*.78*Math.sin(a)], [.047,.037,.039], strand===1?'gold':'hair');
  }
  // Merge fallback details too, retaining the pivots used by procedural animation.
  const pivots=[]; model.traverse(o => { if (o.isGroup) pivots.push(o); });
  for (const pivot of pivots) {
    const byMaterial=new Map();
    for (const child of [...pivot.children]) if (child.isMesh) {
      child.updateMatrix();
      const parts=byMaterial.get(child.material) || [];
      parts.push(child.geometry.clone().applyMatrix4(child.matrix));
      byMaterial.set(child.material,parts); pivot.remove(child);
    }
    for (const [material, parts] of byMaterial) {
      const geometry=mergeGeometries(parts); parts.forEach(part=>part.dispose());
      pivot.add(new THREE.Mesh(geometry,material));
    }
  }
  sphere.dispose();
  return model;
}

export async function createHero({ scene, character = 'hero' }) {
  const boxer = character === 'boxer';
  const root = new THREE.Group(); root.name = 'HeroRoot'; scene.add(root);
  root.userData.character = character;
  let model;
  try {
    if (typeof window === 'undefined') throw new Error('No browser asset loader');
    model = (await new GLTFLoader().loadAsync(`/assets/characters/${boxer ? 'boxer' : 'hero'}.glb`)).scene;
  } catch { model = boxer ? createBoxerModel() : fallback(); }
  root.add(model);
  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  const rig = Object.fromEntries(['Torso','Head','Crown','Arm.L','Arm.R','Forearm.L','Forearm.R','Leg.L','Leg.R','Shin.L','Shin.R'].map(name => [name, model.getObjectByName(name) || model.getObjectByName(name.replace('.', ''))]));
  const braid = new THREE.Group(); braid.name = boxer ? 'Bandage' : 'Braid'; scene.add(braid);
  const rings=120, sides=boxer?4:6, geometries=[];
  const colors=boxer?[0xe5e1cf]:[0xd2a04d,0xe5bb6b,0xb98535];
  for (let s=0;s<colors.length;s++) {
    const geometry=new THREE.BufferGeometry(); const positions=new Float32Array((rings+1)*(sides+1)*3); const indices=[];
    for(let i=0;i<rings;i++) for(let j=0;j<sides;j++) { const a=i*(sides+1)+j,b=a+sides+1; indices.push(a,b,a+1,b,b+1,a+1); }
    geometry.setIndex(indices); geometry.setAttribute('position',new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage));
    const mesh=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color:colors[s],roughness:.65})); mesh.frustumCulled=false; braid.add(mesh); geometries.push(geometry);
  }
  const tip=new THREE.Mesh(boxer?new THREE.BoxGeometry(.17,.025,.12):new THREE.SphereGeometry(.065,12,8),new THREE.MeshStandardMaterial({color:boxer?0xe5e1cf:0xc69546,roughness:.7})); tip.name='BraidTip'; braid.add(tip);
  const slingshotGroup=new THREE.Group(); slingshotGroup.name='Slingshot'; scene.add(slingshotGroup);
  const slingRings=28, slingSides=boxer?4:5, slingGeometries=[], slingTips=[];
  const slingColor=boxer?0xe5e1cf:0xe5bb6b, slingTipColor=boxer?0xe5e1cf:0xc69546;
  const slingMat=new THREE.MeshStandardMaterial({color:slingColor,roughness:boxer?.65:.52});
  const slingTipMat=new THREE.MeshStandardMaterial({color:slingTipColor,roughness:.65});
  for (let s=0;s<2;s++) {
    const geometry=new THREE.BufferGeometry(); const positions=new Float32Array((slingRings+1)*(slingSides+1)*3); const indices=[];
    for(let i=0;i<slingRings;i++) for(let j=0;j<slingSides;j++) { const a=i*(slingSides+1)+j,b=a+slingSides+1; indices.push(a,b,a+1,b,b+1,a+1); }
    geometry.setIndex(indices); geometry.setAttribute('position',new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage));
    const mesh=new THREE.Mesh(geometry,slingMat); mesh.frustumCulled=false; slingshotGroup.add(mesh); slingGeometries.push(geometry);
    const sTip=new THREE.Mesh(boxer?new THREE.BoxGeometry(.14,.024,.10):new THREE.SphereGeometry(.056,10,8),slingTipMat);
    sTip.name=s===0?'SlingshotTip.L':'SlingshotTip.R'; slingshotGroup.add(sTip); slingTips.push(sTip);
  }
  let time=0, climbPhase=0, extension=0, whip=0, whipSpin=0, wasAnchored=false, slingExtension=0, lastAnchor=new THREE.Vector3(), hasAnchor=false, landing=0, visible=true;
  const torsoY=rig.Torso.position.y, modelY=model.position.y, modelZ=model.position.z;
  let wallRunPhase=0, runPhase=0;
  const origin=new THREE.Vector3(), end=new THREE.Vector3(), dir=new THREE.Vector3(), u=new THREE.Vector3(1,0,0), v=new THREE.Vector3(), reference=new THREE.Vector3(), point=new THREE.Vector3();
  const slingForks=[new THREE.Vector3(),new THREE.Vector3()], slingDirVec=new THREE.Vector3(), slingRightVec=new THREE.Vector3(), slingUpVec=new THREE.Vector3(), worldUp=new THREE.Vector3(0,1,0);
  const handL=new THREE.Vector3(), handR=new THREE.Vector3(), handSpan=new THREE.Vector3();
  function getBraidOrigin(target) {
    root.updateWorldMatrix(true,true);
    return getHandOrigin('R', target);
  }
  function getHandOrigin(side, target) {
    const fore=rig[`Forearm.${side}`];
    if (!fore) return rig.Head.localToWorld(target.set(0,.30,0));
    return boxer
      ? fore.localToWorld(target.fromArray(BOXER_BANDAGE_ORIGIN))
      : fore.localToWorld(target.set(side==='L'?-.02:.02,-.33,0));
  }
  function update(dt,state) {
    dt=Math.max(0,Math.min(dt,.1)); time+=dt;
    const charScale = state.scale || 1;
    const milking = state.mode === 'ground' ? state.milking : null;
    const crouch = milking ? THREE.MathUtils.smoothstep(milking.progress, 0.27, 0.44) *
      (1 - THREE.MathUtils.smoothstep(milking.progress, 0.81, 1)) : 0;
    if (visible && state.anchor) {
      if (!wasAnchored || lastAnchor.distanceToSquared(state.anchor)>2.25) {
        whip=1; whipSpin=0;
      }
      lastAnchor.copy(state.anchor); hasAnchor=true; wasAnchored=true;
    } else {
      wasAnchored=false;
      if (!visible) { extension=0; whip=0; whipSpin=0; hasAnchor=false; }
    }
    if (visible) {
      extension=THREE.MathUtils.clamp(extension+(state.anchor?7.5:-8)*dt,0,1);
      if (whip>0) whipSpin+=dt*36;
      if (state.anchor && extension<.99) whip=Math.max(whip*Math.exp(-dt*2.2),.72);
      else whip=Math.max(0,whip-dt*(state.anchor?5.5:8));
    }
    const throwFlick=visible && state.anchor ? whip*(1-extension*.65) : 0;

    root.position.set(state.position.x,state.position.y-(state.halfHeight || 1.05),state.position.z); root.rotation.y=state.heading || 0;
    const groundSpeed=state.velocity ? Math.min(state.speed||0,Math.hypot(state.velocity.x,state.velocity.z)) : (state.speed||0);
    const moving=state.grounded && (state.speed||0)>.15, run=state.mode==='ground' && groundSpeed>.15 && moving && state.rollProgress==null;
    if (run) runPhase+=dt*Math.min(30,groundSpeed*1.3);
    const stride=run ? Math.sin(runPhase)*Math.min(groundSpeed/4,1) : Math.sin(time*(state.speed>4?11:7))*Math.min((state.speed||0)/4,1);
    const air=!state.grounded, swing=state.mode==='swing', pull=state.mode==='pull', wallrun=state.mode==='wallrun', wallclimb=state.mode==='wallclimb', vault=state.mode==='vault', mantle=state.mode==='mantle' || vault;
    const swim=state.mode==='swim', swimMoving=swim && (state.speed||0)>.3;
    const slingshot=state.mode==='slingshot', slingCharge=slingshot ? Math.max(0,Math.min(1,state.slingshotCharge||0)) : 0;
    const slingSnap=!slingshot && (state.slingshotRelease||0)>0 ? state.slingshotRelease : 0;
    if (wallclimb || swimMoving) climbPhase += dt * (3.2 + Math.min(14, state.speed || 0) * 0.72);
    landing=Math.max(landing*Math.exp(-dt*(boxer?3.8:9)),Math.min((state.landImpact||0)/24,boxer?.8:.45));
    if (wallrun) wallRunPhase += dt * 2 * (6 + Math.min(state.speed || 0, 14) * .55);
    const wallStride=Math.sin(wallRunPhase), wallPulse=Math.cos(wallRunPhase*2);
    const runStride=stride*1.05;
    const guard=boxer && !mantle && !wallrun && !wallclimb && !swim && !slingshot, settle=boxer && !swim && state.grounded && !moving && !slingshot;
    const blend=1-Math.exp(-dt*(wallrun?24:wallclimb?15:slingshot?18:run?32:12)), pose=(name, axis, value)=>{ if(rig[name]) rig[name].rotation[axis]+=(value-rig[name].rotation[axis])*blend; };
    const roll = state.rollProgress == null ? 0 : state.rollProgress * Math.PI * 2;
    const rollZ = -Math.sin(roll) * (boxer ? 1.1 : .9);
    const slingOffsetZ = slingshot ? -0.22 - 0.24 * slingCharge : 0;
    const slingOffsetY = slingshot ? -0.14 * slingCharge : 0;
    model.position.z += ((wallclimb ? modelZ - (boxer ? .30 : .26) : modelZ) + slingOffsetZ + rollZ - model.position.z) * blend;
    model.rotation.x += ((swim ? Math.PI/2 : roll) - model.rotation.x) * (roll ? 1 : blend);
    model.position.y += (modelY + (swim ? .04 : 0) + (run ? .06*(1-Math.cos(runPhase*2)) : 0) + slingOffsetY + (1 - Math.cos(roll)) * (boxer ? 1.1 : .9) - (boxer ? 0.61 : 0.55) * crouch - model.position.y) * (roll ? 1 : blend);
    const velocity=state.velocity, heading=state.heading || 0;
    const forward=velocity ? velocity.x*Math.sin(heading)+velocity.z*Math.cos(heading) : 0;
    const sideways=velocity ? velocity.x*Math.cos(heading)-velocity.z*Math.sin(heading) : 0;
    const steer=state.mode==='air' && air ? state.airSteer : null;
    const steerForward=steer ? steer.x*Math.sin(heading)+steer.z*Math.cos(heading) : 0;
    const steerSide=steer ? steer.x*Math.cos(heading)-steer.z*Math.sin(heading) : 0;
    const wallSide=state.wallNormal ? -(state.wallNormal.x*Math.cos(heading)-state.wallNormal.z*Math.sin(heading)) : 0;

    const turret = state.mode === 'turret';
    const turretPitch = turret ? (state.turret?.pitch || 0) : 0;
    const sL=Math.sin(climbPhase), cL=Math.cos(climbPhase), sR=-sL, cR=-cL;
    const climbVert=(state.speed||0)>.2 ? THREE.MathUtils.clamp((velocity?.y||0)/(state.speed||1),-1,1) : 1;
    const upBlend=THREE.MathUtils.smoothstep(climbVert,-.5,.1);
    const climbBank=THREE.MathUtils.clamp(-sideways*.032,-.22,.22);
    const tremor=slingshot && slingCharge>.7 ? Math.sin(time*48)*.026*((slingCharge-.7)/.3) : 0;

    pose('Leg.L','x',turret ? -.16 : roll ? -1.1 : slingshot ? -.78-.35*slingCharge : slingSnap ? -.55*slingSnap-.35*(1-slingSnap) : swim ? .25*(swimMoving?sL:0) : wallclimb ? -.68+.56*sL : settle ? -landing*.9 : mantle ? -1.1 : wallrun ? -.72+.68*wallStride : !air ? runStride : -.35);
    pose('Leg.R','x',turret ? .14 : roll ? -1.1 : slingshot ? .22-.18*slingCharge : slingSnap ? .45 : swim ? .25*(swimMoving?sR:0) : wallclimb ? -.68+.56*sR : settle ? -landing*.9 : mantle ? -.5 : wallrun ? -.72-.68*wallStride : !air ? -runStride : .45);
    pose('Shin.L','x',turret ? .28 : roll ? 1.6 : slingshot ? 1.15+.45*slingCharge : slingSnap ? .95*slingSnap+.55*(1-slingSnap) : swim ? .18+.12*(swimMoving?sR:0) : wallclimb ? .52-.34*sL+.24*Math.max(0,-cL) : settle ? landing*1.9 : mantle ? 1.45 : wallrun ? 1.25-.75*wallStride : air ? .55 : Math.max(0,-stride)*1.4+landing);
    pose('Shin.R','x',turret ? .12 : roll ? 1.6 : slingshot ? .65+.35*slingCharge : slingSnap ? .75 : swim ? .18+.12*(swimMoving?sL:0) : wallclimb ? .52-.34*sR+.24*Math.max(0,-cR) : settle ? landing*1.9 : mantle ? 1.2 : wallrun ? 1.25+.75*wallStride : air ? .75 : Math.max(0,stride)*1.4+landing);
    pose('Arm.L','x',turret ? -1.15 - turretPitch * 0.45 : roll ? -1.4 : slingshot ? -1.52-.38*slingCharge+tremor : slingSnap ? -2.35*slingSnap-1.0*(1-slingSnap) : swim ? -1.45-(swimMoving?1.05*sL:0) : wallclimb ? -1.78-.68*sL : vault ? -1.35 : guard ? -1.2+stride*(run?-.65:.08) : swing||pull ? -1.05 : mantle ? -2.5 : wallrun ? (wallSide<0 ? -1.15-.12*wallStride : -.65-.5*wallStride) : air ? -1.0 : run ? -.35-stride*.85 : -stride*.55);
    pose('Arm.R','x',turret ? -1.15 - turretPitch * 0.45 : roll ? -1.4 : slingshot ? -1.52-.38*slingCharge-tremor : slingSnap ? -2.35*slingSnap-.75*(1-slingSnap) : swim ? -1.45-(swimMoving?1.05*sR:0) : wallclimb ? -1.78-.68*sR : vault ? -1.65 : swing||pull ? -1.75+Math.sin(whipSpin)*.18*throwFlick : guard ? -1.15+stride*(run?.65:-.08) : mantle ? -2.7 : wallrun ? (wallSide>0 ? -1.15+.12*wallStride : -.65+.5*wallStride) : air ? -.75 : run ? -.35+stride*.85 : stride*.55);
    pose('Forearm.L','x',turret ? -.65 : slingshot ? -.25-.25*slingCharge : slingSnap ? -.35*slingSnap-.2*(1-slingSnap) : swim ? -.4+.2*(swimMoving?sL:0) : wallclimb ? -.74+.36*sL : guard ? -1.55 : wallrun ? (wallSide<0 ? -.55 : -1.35) : swing||pull ? -.65 : mantle ? -.9 : run ? -1.05 : -.2);
    pose('Forearm.R','x',turret ? -.65 : slingshot ? -.25-.25*slingCharge : slingSnap ? -.35*slingSnap-.2*(1-slingSnap) : swim ? -.4+.2*(swimMoving?sR:0) : wallclimb ? -.74+.36*sR : swing||pull ? -.75-Math.cos(whipSpin)*.12*throwFlick : guard ? -1.55 : wallrun ? (wallSide>0 ? -.55 : -1.35) : mantle ? -.9 : run ? -1.05 : -.2);

    pose('Torso','x',turret ? .12 - turretPitch * 0.25 : slingshot ? -.20-.32*slingCharge+tremor : slingSnap ? .36*slingSnap : swim ? -.08 : wallclimb ? THREE.MathUtils.lerp(.18,.40,upBlend)+.04*Math.sin(climbPhase*2) : vault ? .7 : settle ? landing*.3 : mantle ? .35 : wallrun ? .32+.035*wallPulse : pull ? -.22 : swing ? .18+THREE.MathUtils.clamp(forward*.012,-.2,.2) : steer ? steerForward*.38 : run ? .25 : landing);
    pose('Torso','y',wallclimb ? .16*sL : 0);
    pose('Torso','z',slingshot ? tremor*.6 : swim ? (swimMoving?.12*cL:0) : wallclimb ? climbBank+.055*cL : wallrun ? -wallSide*(.38+.035*wallPulse) : swing || pull ? THREE.MathUtils.clamp(-sideways*.012,-.2,.2) : -steerSide*.42);
    pose('Arm.L','z',turret ? .22 : slingshot ? -.42-.18*slingCharge : slingSnap ? -.25*slingSnap : wallclimb ? -.24-.12*sL : guard ? .1 : swing||pull ? -.12 : wallrun ? (wallSide<0 ? -.75 : -.3) : 0);
    pose('Arm.R','z',turret ? -.22 : slingshot ? .42+.18*slingCharge : slingSnap ? .25*slingSnap : wallclimb ? .24+.12*sR : swing||pull ? -.14+Math.cos(whipSpin)*.18*throwFlick : guard ? -.1 : wallrun ? (wallSide>0 ? .75 : .3) : 0);
    pose('Head','x',turret ? -turretPitch * 0.5 : slingshot ? .18+.16*slingCharge : slingSnap ? -.15*slingSnap : swim ? -.4 : wallclimb ? THREE.MathUtils.lerp(.16,-.32,upBlend)-.035*Math.sin(climbPhase*2) : boxer ? landing*.18 : 0);
    pose('Head','y',wallclimb ? -.10*sL : 0);
    pose('Head','z',wallclimb ? -climbBank*.35 : moving ? Math.sin(time*3)*.025 : 0);
    if (boxer) {
      rig.Torso.position.y=torsoY-landing*.24;
    }
    pose('Leg.L','z',wallrun ? wallSide*(wallSide<0 ? .72 : .32) : 0);
    pose('Leg.R','z',wallrun ? wallSide*(wallSide>0 ? .72 : .32) : 0);
    if (crouch > 0) {
      const crouchedPose = (name, x, z = 0) => {
        const joint = rig[name];
        if (!joint) return;
        joint.rotation.x = THREE.MathUtils.lerp(joint.rotation.x, x, crouch);
        joint.rotation.z = THREE.MathUtils.lerp(joint.rotation.z, z, crouch);
      };
      const left = Math.max(0, milking.stroke), right = Math.max(0, -milking.stroke);
      const lean = 0.37 + (1 - 1 / charScale) * 0.58;
      crouchedPose('Torso', lean, (left - right) * 0.04);
      crouchedPose('Head', 0.37, (right - left) * 0.06);
      crouchedPose('Leg.L', -1.21 - lean, -0.10);
      crouchedPose('Leg.R', -1.15 - lean, 0.10);
      crouchedPose('Shin.L', 2.30);
      crouchedPose('Shin.R', 2.22);
      crouchedPose('Arm.L', -1.10 + left * 0.25, 0.42);
      crouchedPose('Arm.R', -1.10 + right * 0.25, -0.42);
      crouchedPose('Forearm.L', -0.78 + left * 0.16);
      crouchedPose('Forearm.R', -0.78 + right * 0.16);
    }
    getBraidOrigin(origin);
    slingExtension=THREE.MathUtils.clamp(slingExtension+(slingshot?8:-5.2)*dt,0,1);
    if (rig.Crown) {
      const unwind=Math.max(extension*.55, slingExtension*.35);
      rig.Crown.scale.setScalar(1-unwind + (state.candidateAnchor && !state.anchor && !slingshot ? .025*Math.sin(time*5) : 0));
      rig.Crown.rotation.y=Math.max(extension,slingExtension)*1.3+whip*Math.PI*2;
    }
    braid.visible=visible && !milking && hasAnchor && extension>.001;
    if (!braid.visible && !state.anchor) hasAnchor=false;
    if (braid.visible) {
      const reach=state.anchor ? 1-Math.pow(1-extension,2.2) : extension;
      end.copy(origin).lerp(lastAnchor,reach); dir.subVectors(end,origin); const length=dir.length();
      if (length<.0001) dir.set(0,1,0); else dir.multiplyScalar(1/length);
      // Carry the strand frame between updates to avoid a visible flip near vertical anchors.
      u.addScaledVector(dir,-u.dot(dir));
      if (u.lengthSq()<1e-6) {
        reference.set(0,1,0); if(Math.abs(dir.y)>.9) reference.set(1,0,0);
        u.crossVectors(dir,reference);
      }
      u.normalize(); v.crossVectors(dir,u).normalize();
      // Limit turns so every twist has at least ten longitudinal samples, even for distant anchors.
      const turns=THREE.MathUtils.clamp(length/2,1,12);
      const helixTurns=THREE.MathUtils.clamp(length*.18,1.5,4.5);
      const spiralRadius=whip*Math.min(.65,.14+length*.025);
      const anchorDistance=state.anchor ? state.position.distanceTo(state.anchor) : 0;
      const slack=state.anchor ? Math.max(0,(state.ropeLength || 0)-anchorDistance) : 0;
      const horizontal=state.anchor ? Math.hypot(state.anchor.x-state.position.x,state.anchor.z-state.position.z) : 0;
      const sag=Math.min(3,length*.12,Math.sqrt(slack*anchorDistance*3/8)) * (anchorDistance ? horizontal/anchorDistance : 0) * extension;
      for(let s=0;s<geometries.length;s++) {
        const attr=geometries[s].attributes.position, array=attr.array;
        for(let i=0;i<=rings;i++) {
          const t=i/rings, taper=Math.sin(Math.PI*t)**.35, angle=t*turns*2*Math.PI+s*2*Math.PI/3;
          point.copy(origin).lerp(end,t); point.y-=4*sag*t*(1-t);
          if (spiralRadius>.0005) {
            const spiralEnv=Math.sin(Math.PI*t), spiralAngle=t*helixTurns*Math.PI*2-whipSpin;
            point.addScaledVector(u,Math.cos(spiralAngle)*spiralRadius*spiralEnv).addScaledVector(v,Math.sin(spiralAngle)*spiralRadius*spiralEnv);
          }
          if (!boxer) point.addScaledVector(u,Math.cos(angle)*.055*taper).addScaledVector(v,Math.sin(angle)*.055*taper);
          for(let j=0;j<=sides;j++) {
            const a=j*2*Math.PI/sides, radius=.025*(.45+.55*taper), idx=(i*(sides+1)+j)*3;
            const width=boxer?((j===0||j===3||j===4)?-.085:.085):radius*Math.cos(a);
            const thickness=boxer?(j<2||j===4?-.009:.009):radius*Math.sin(a);
            array[idx]=point.x+u.x*width+v.x*thickness; array[idx+1]=point.y+u.y*width+v.y*thickness; array[idx+2]=point.z+u.z*width+v.z*thickness;
          }
        }
        attr.needsUpdate=true; geometries[s].computeVertexNormals();
      }
      tip.position.copy(end);
    }

    slingshotGroup.visible=visible && slingExtension>.001;
    if (slingshotGroup.visible) {
      getHandOrigin('L', handL);
      getHandOrigin('R', handR);
      if (slingshot) {
        if (state.slingshotDir) slingDirVec.copy(state.slingshotDir);
        else slingDirVec.set(Math.sin(heading), .35, Math.cos(heading));
        slingDirVec.y = THREE.MathUtils.clamp(slingDirVec.y * .42, .08, .28);
        slingDirVec.normalize();
        slingRightVec.crossVectors(worldUp, slingDirVec);
        if (slingRightVec.lengthSq()<1e-5) slingRightVec.set(1,0,0); else slingRightVec.normalize();
        handSpan.subVectors(handR, handL);
        if (handSpan.lengthSq()>1e-6 && handSpan.dot(slingRightVec)<0) slingRightVec.negate();
        slingUpVec.crossVectors(slingDirVec, slingRightVec).normalize();
        if (slingUpVec.y<0) slingUpVec.negate();
        const forkDist=1.9+.75*slingCharge, spread=.72+.24*slingCharge, lift=.22+.12*slingCharge;
        const cx=(handL.x+handR.x)*.5, cy=(handL.y+handR.y)*.5, cz=(handL.z+handR.z)*.5;
        for (let s=0;s<2;s++) {
          const sign=s===0?-1:1;
          slingForks[s].set(
            cx + slingDirVec.x*forkDist + slingRightVec.x*spread*sign + slingUpVec.x*lift,
            cy + slingDirVec.y*forkDist + slingRightVec.y*spread*sign + slingUpVec.y*lift,
            cz + slingDirVec.z*forkDist + slingRightVec.z*spread*sign + slingUpVec.z*lift,
          );
        }
      }
      const slingSag=(slingshot ? (1-slingCharge)*.11 : .04)*slingExtension;
      for (let s=0;s<2;s++) {
        origin.copy(s===0 ? handL : handR);
        end.copy(origin).lerp(slingForks[s], slingExtension);
        dir.subVectors(end, origin); const len=dir.length();
        if (len<.0001) dir.set(0,1,0); else dir.multiplyScalar(1/len);
        reference.set(0,1,0); if (Math.abs(dir.y)>.9) reference.set(1,0,0);
        u.crossVectors(dir, reference).normalize(); v.crossVectors(dir, u).normalize();
        const attr=slingGeometries[s].attributes.position, array=attr.array;
        const vib=slingshot && slingCharge>.72 ? Math.sin(time*56+s*1.7)*.018*((slingCharge-.72)/.28) : 0;
        for (let i=0;i<=slingRings;i++) {
          const t=i/slingRings, taper=Math.sin(Math.PI*t)**.35, env=Math.sin(Math.PI*t);
          point.copy(origin).lerp(end,t);
          point.y-=4*slingSag*t*(1-t);
          point.addScaledVector(u, vib*env);
          for (let j=0;j<=slingSides;j++) {
            const a=j*2*Math.PI/slingSides, r=.034*(.55+.45*taper), idx=(i*(slingSides+1)+j)*3;
            const w=boxer?((j===0||j===3||j===4)?-.068:.068):r*Math.cos(a);
            const th=boxer?(j<2||j===4?-.009:.009):r*Math.sin(a);
            array[idx]=point.x+u.x*w+v.x*th; array[idx+1]=point.y+u.y*w+v.y*th; array[idx+2]=point.z+u.z*w+v.z*th;
          }
        }
        attr.needsUpdate=true; slingGeometries[s].computeVertexNormals();
        slingTips[s].position.copy(end);
        if (boxer && len>.0001) slingTips[s].lookAt(origin);
      }
    }
  }
  function dispose() {
    scene.remove(root,braid,slingshotGroup); const geometries=new Set(),materials=new Set(),textures=new Set();
    for(const group of [root,braid,slingshotGroup]) group.traverse(o=>{ if(o.geometry) geometries.add(o.geometry); if(o.material) (Array.isArray(o.material)?o.material:[o.material]).forEach(m=>materials.add(m)); });
    materials.forEach(m=>{ for(const value of Object.values(m)) if(value?.isTexture) textures.add(value); });
    geometries.forEach(g=>g.dispose()); materials.forEach(m=>m.dispose()); textures.forEach(t=>t.dispose());
    const skeletons=new Set(); root.traverse(o=>{ if(o.skeleton) skeletons.add(o.skeleton); });
    skeletons.forEach(s=>s.dispose());
  }
  braid.visible=false; slingshotGroup.visible=false;
  return { root, update, getBraidOrigin, dispose,
    setVisible(value) { visible=value; root.visible=value; if (!value) { braid.visible=false; slingshotGroup.visible=false; extension=0; whip=0; whipSpin=0; wasAnchored=false; slingExtension=0; hasAnchor=false; landing=0; climbPhase=0; } }
  };
}
