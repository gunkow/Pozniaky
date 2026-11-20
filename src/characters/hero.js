import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createBoxerModel, BOXER_BANDAGE_ORIGIN } from './boxer-model.js';
import { createLeraModel, LERA_ROD_AXIS } from './lera-model.js';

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

function createFishingLine(segments) {
  // Keep the two-tone strand readable when the world-space line would be subpixel.
  const geometry = new LineSegmentsGeometry().setPositions(new Float32Array(segments * 6));
  geometry.attributes.instanceStart.data.setUsage(THREE.DynamicDrawUsage);
  const material = new LineMaterial({ linewidth: 2.5, alphaToCoverage: true, fog: true, toneMapped: false });
  material.uniforms.lineTime = { value: 0 };
  material.uniforms.glintScale = { value: 1 / segments };
  material.vertexShader = material.vertexShader.replace('void main() {', `
    varying float vLineSegment;
    void main() {
      vLineSegment = float(gl_InstanceID) + clamp(0.5 + 0.5 * uv.y, 0.0, 1.0);
  `);
  material.fragmentShader = material.fragmentShader.replace('void main() {', `
    uniform float lineTime;
    uniform float glintScale;
    varying float vLineSegment;
    void main() {
  `).replace('gl_FragColor = vec4( diffuseColor.rgb, alpha );', `
    float phase = vLineSegment * glintScale - lineTime * 0.55;
    float glint = smoothstep(0.76, 0.99, cos(phase * 6.2831853));
    vec3 pearl = mix(vec3(0.72, 0.91, 1.0), vec3(0.95, 0.83, 1.0), 0.5 + 0.5 * sin(phase * 3.0 + lineTime));
    vec3 silver = mix(vec3(0.36, 0.54, 0.64), pearl, glint);
    float core = 1.0 - smoothstep(0.18, 0.70, abs(vUv.x));
    vec3 color = mix(vec3(0.018, 0.045, 0.070), silver, core);
    gl_FragColor = vec4(color, alpha * mix(0.76, 1.0, core));
  `);
  const line = new LineSegments2(geometry, material);
  line.frustumCulled = false;
  return line;
}

export async function createHero({ scene, character = 'hero', onProgress, allowFallback = true }) {
  const boxer = character === 'boxer', lera = character === 'lera';
  let model;
  try {
    if (typeof window === 'undefined') throw new Error('No browser asset loader');
    model = (await new GLTFLoader().loadAsync(`/assets/characters/${boxer ? 'boxer' : lera ? 'lera' : 'hero'}.glb`, onProgress)).scene;
  } catch (error) {
    if (!allowFallback) throw error;
    model = boxer ? createBoxerModel() : lera ? createLeraModel() : fallback();
  }
  const root = new THREE.Group(); root.name = 'HeroRoot'; scene.add(root);
  root.userData.character = character;
  root.add(model);
  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  const rigNames = ['Torso','Head','Crown','Arm.L','Arm.R','Forearm.L','Forearm.R','Leg.L','Leg.R','Shin.L','Shin.R','Scarf.L','Scarf.R','Rod','ReelSpool','RodSeg1','RodSeg2','RodSeg3','RodTip','RodLure'];
  const rig = Object.fromEntries(rigNames.map(name => [name, model.getObjectByName(name) || model.getObjectByName(name.replace('.', ''))]));
  const braid = new THREE.Group(); braid.name = lera ? 'FishingLine' : boxer ? 'Bandage' : 'Braid'; scene.add(braid);
  const rings=120, sides=boxer?4:6, geometries=[];
  const fishingLine = lera ? createFishingLine(rings) : null;
  if (fishingLine) braid.add(fishingLine);
  const colors=lera?[]:boxer?[0xe5e1cf]:[0xd2a04d,0xe5bb6b,0xb98535];
  for (let s=0;s<colors.length;s++) {
    const geometry=new THREE.BufferGeometry(); const positions=new Float32Array((rings+1)*(sides+1)*3); const indices=[];
    for(let i=0;i<rings;i++) for(let j=0;j<sides;j++) { const a=i*(sides+1)+j,b=a+sides+1; indices.push(a,b,a+1,b,b+1,a+1); }
    geometry.setIndex(indices); geometry.setAttribute('position',new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.MeshStandardMaterial({ color: colors[s], roughness: .65 });
    const mesh=new THREE.Mesh(geometry,mat); mesh.frustumCulled=false; braid.add(mesh); geometries.push(geometry);
  }
  let tip;
  if (lera) {
    tip = new THREE.Group(); tip.name = 'BraidTip';
    const hookMat = new THREE.MeshStandardMaterial({ color: 0xd8e0e8, roughness: 0.2, metalness: 0.75 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xf04424, emissive: 0x551205, emissiveIntensity: 0.25, roughness: 0.35 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f4ee, roughness: 0.35 });
    const shank = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.09, 6), hookMat);
    shank.rotation.x = Math.PI / 2; shank.position.z = 0.045;
    const bend = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.005, 6, 12, Math.PI * 1.25), hookMat);
    bend.rotation.y = Math.PI / 2; bend.position.set(0, -0.024, 0.004);
    const bobRed = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), redMat);
    bobRed.rotation.x = Math.PI / 2; bobRed.position.z = 0.22;
    const bobWhite = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), whiteMat);
    bobWhite.rotation.x = Math.PI / 2; bobWhite.position.z = 0.22;
    tip.add(shank, bend, bobRed, bobWhite);
  } else {
    tip=new THREE.Mesh(boxer?new THREE.BoxGeometry(.17,.025,.12):new THREE.SphereGeometry(.065,12,8),new THREE.MeshStandardMaterial({color:boxer?0xe5e1cf:0xc69546,roughness:.7})); tip.name='BraidTip';
  }
  braid.add(tip);
  let time=0, climbPhase=0, extension=0, whip=0, whipSpin=0, lasso=0, wasAnchored=false, lastAnchor=new THREE.Vector3(), hasAnchor=false, landing=0, visible=true;
  const torsoY=rig.Torso.position.y, modelY=model.position.y, modelZ=model.position.z;
  let wallRunPhase=0, runPhase=0, rodLoad=0, rodSnap=0, reelAngle=0;
  const rodRestPos = rig.Rod ? rig.Rod.position.clone() : null;
  const rodRestQuat = rig.Rod ? rig.Rod.quaternion.clone() : null;
  const rodRestAxis = new THREE.Vector3(...LERA_ROD_AXIS).normalize();
  const rodLocalTarget = new THREE.Vector3(), rodBendAxis = new THREE.Vector3(), rodFullQuat = new THREE.Quaternion(), identQuat = new THREE.Quaternion();
  const rodWorldOrigin = new THREE.Vector3(), rodInvQuat = new THREE.Quaternion();
  const origin=new THREE.Vector3(), end=new THREE.Vector3(), dir=new THREE.Vector3(), u=new THREE.Vector3(1,0,0), v=new THREE.Vector3(), reference=new THREE.Vector3(), point=new THREE.Vector3();
  const headCenter=new THREE.Vector3(), lassoHorizFwd=new THREE.Vector3(), lassoRight=new THREE.Vector3(), lassoNormal=new THREE.Vector3(), lassoU=new THREE.Vector3(), lassoV=new THREE.Vector3();
  const lassoHandVec=new THREE.Vector3(), lassoExitPt=new THREE.Vector3(), lassoExitPrev=new THREE.Vector3(), lassoJoinPt=new THREE.Vector3(), lassoJoinNext=new THREE.Vector3();
  const lassoExitTan=new THREE.Vector3(), lassoJoinTan=new THREE.Vector3(), lassoChord=new THREE.Vector3(), lassoStraight=new THREE.Vector3();
  const lu=new THREE.Vector3(), lv=new THREE.Vector3(), ltan=new THREE.Vector3();
  const centerPoints=Array.from({ length: rings + 1 }, () => new THREE.Vector3());
  const worldUp=new THREE.Vector3(0,1,0);
  const ragBones=[['Head','head'],['Arm.L','armL'],['Forearm.L','foreL'],['Arm.R','armR'],['Forearm.R','foreR'],['Leg.L','legL'],['Shin.L','shinL'],['Leg.R','legR'],['Shin.R','shinR']];
  const lastRagPose={ torsoPos:new THREE.Vector3(), torso:new THREE.Quaternion(), head:new THREE.Quaternion(), armL:new THREE.Quaternion(), foreL:new THREE.Quaternion(), armR:new THREE.Quaternion(), foreR:new THREE.Quaternion(), legL:new THREE.Quaternion(), shinL:new THREE.Quaternion(), legR:new THREE.Quaternion(), shinR:new THREE.Quaternion() };
  const ragInvBase=new THREE.Quaternion(), ragTorsoLocal=new THREE.Quaternion();
  const ragFadeDur=0.26;
  let ragFade=0, wasRagdoll=false;
  function getBraidOrigin(target) {
    root.updateWorldMatrix(true,true);
    if (lera && rig.RodTip) return rig.RodTip.getWorldPosition(target);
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
    const droneLine = state.droneLine;
    const droneTow = droneLine?.phase === 'tow', droneReel = droneLine?.phase === 'reel';
    const droneHooked = droneTow || droneReel;
    const droneLoose = droneLine?.phase === 'miss' || droneLine?.phase === 'retract';
    const droneHeave = droneReel ? (0.5 + 0.5 * Math.sin(time * 9)) : 0;
    const activeAnchor = state.anchor || state.fishingAnchor || droneLine?.anchor;
    const isFishing = !state.anchor && (!!state.fishingAnchor || !!droneLine);
    const isFishingBite = isFishing && state.fishingPhase === 'bite';
    const isFishingReel = isFishing && state.fishingPhase === 'reel' || droneHooked;
    const isFishingWait = isFishing && (state.fishingPhase === 'wait' || state.fishingPhase === 'cast');
    if (visible && activeAnchor) {
      if (!wasAnchored || (!isFishing && lastAnchor.distanceToSquared(activeAnchor) > 2.25 * charScale * charScale)) {
        whip=1; whipSpin=0; if (!boxer && !lera && !state.fishingAnchor) lasso=1;
      }
      lastAnchor.copy(activeAnchor);
      if (isFishingWait) lastAnchor.y += Math.sin(time * 3.4) * 0.04;
      else if (isFishingBite) lastAnchor.y -= 0.06 + Math.abs(Math.sin(time * 18)) * 0.16;
      hasAnchor=true; wasAnchored=true;
    } else {
      if (wasAnchored && lera) rodSnap = 0.55;
      wasAnchored=false;
      if (!visible) { extension=0; whip=0; whipSpin=0; lasso=0; hasAnchor=false; rodLoad=0; rodSnap=0; }
    }
    if (visible) {
      extension=THREE.MathUtils.clamp(extension+(activeAnchor?7.5:-8)*dt,0,1);
      if (droneLoose) extension = droneLine.phase === 'retract' ? 1 - droneLine.progress
        : Math.min(1, droneLine.progress / 0.4, (1 - droneLine.progress) / 0.6);
      if (whip>0) whipSpin+=dt*36;
      if (activeAnchor && extension<.99) whip=Math.max(whip*Math.exp(-dt*2.2),.72);
      else whip=Math.max(0,whip-dt*(activeAnchor?5.5:8));
      if (lasso>0) lasso=Math.max(0,lasso-dt/(state.anchor?.28:.14));
    }
    const throwFlick=visible && activeAnchor ? whip*(1-extension*.65) : 0;

    root.scale.setScalar(charScale * (state.pneumaticScale ?? 1));

    if (state.ragdoll) {
      const rag = state.ragdoll;
      const headAlpha = wasRagdoll ? (1 - Math.exp(-dt * 14)) : 1;
      const limbAlpha = wasRagdoll ? (1 - Math.exp(-dt * 28)) : 1;
      const rootPosAlpha = wasRagdoll ? (1 - Math.exp(-dt * 45)) : 1;
      const rootRotAlpha = wasRagdoll ? (1 - Math.exp(-dt * 34)) : 1;
      wasRagdoll = true;
      ragFade = ragFadeDur;
      if (rootPosAlpha >= 1) root.position.copy(rag.torsoPos);
      else root.position.lerp(rag.torsoPos, rootPosAlpha);
      if (rootRotAlpha >= 1) root.quaternion.copy(rag.torso);
      else root.quaternion.slerp(rag.torso, rootRotAlpha);
      lastRagPose.torsoPos.copy(root.position);
      lastRagPose.torso.copy(root.quaternion);
      model.position.set(0, -torsoY - 0.08, 0);
      model.rotation.set(0, 0, 0);
      rig.Torso.position.set(0, torsoY, 0);
      rig.Torso.quaternion.identity();
      for (const [rigKey, poseKey] of ragBones) {
        const bone = rig[rigKey];
        if (!bone) continue;
        const alpha = rigKey === 'Head' ? headAlpha : limbAlpha;
        if (alpha >= 1) bone.quaternion.copy(rag[poseKey]);
        else bone.quaternion.slerp(rag[poseKey], alpha);
        lastRagPose[poseKey].copy(bone.quaternion);
      }
      if (lera && rig.Rod) {
        if (rig.Rod.parent !== rig.Torso) rig.Torso.add(rig.Rod);
        rig.Rod.position.set(-0.14, 0.08, -0.155);
        rig.Rod.rotation.set(1.28, 0.12, -0.48);
        if (rig.RodLure) rig.RodLure.visible = true;
      }
      braid.visible = false;
      hasAnchor = false;
      return;
    }
    const exitingRagdoll = wasRagdoll;
    wasRagdoll = false;

    if (state.mode === 'drive' && state.carPose) {
      const cp = state.carPose;
      const side = cp.entrySide || 1;
      const t = THREE.MathUtils.clamp(cp.phaseT ?? 1, 0, 1);
      const steer = cp.steer || 0;
      const seatedScale = boxer ? 0.65 : 0.84;
      const effScale = THREE.MathUtils.lerp(charScale, seatedScale, cp.seatBlend ?? 1);
      root.scale.setScalar(effScale);
      root.position.set(cp.x, cp.y, cp.z);
      root.rotation.set((cp.pitch || 0) * (cp.seatBlend ?? 1), cp.yaw || 0, (cp.roll || 0) * (cp.seatBlend ?? 1), 'YXZ');

      model.position.set(0, THREE.MathUtils.lerp(modelY, 0.25 / Math.max(0.3, effScale) - torsoY, cp.seatBlend ?? 1), modelZ);
      model.rotation.set(0, 0, 0);
      rig.Torso.position.set(0, torsoY, 0);

      const dBlend = 1 - Math.exp(-dt * 24);
      const setRot = (name, rx, ry = 0, rz = 0) => {
        const b = rig[name];
        if (!b) return;
        b.rotation.x += (rx - b.rotation.x) * dBlend;
        b.rotation.y += (ry - b.rotation.y) * dBlend;
        b.rotation.z += (rz - b.rotation.z) * dBlend;
      };

      if (cp.phase === 'open') {
        const reach = Math.sin(Math.PI * Math.min(1, t * 0.85));
        setRot('Torso', 0.22 * reach, -side * 0.16 * reach, 0);
        setRot('Head', 0.08 * reach, -side * 0.18, 0);
        setRot(side > 0 ? 'Arm.L' : 'Arm.R', THREE.MathUtils.lerp(-1.18, -0.58, t), 0, -side * 0.18);
        setRot(side > 0 ? 'Forearm.L' : 'Forearm.R', -0.52, 0, 0);
        setRot(side > 0 ? 'Arm.R' : 'Arm.L', -0.34, 0, side * 0.12);
        setRot(side > 0 ? 'Forearm.R' : 'Forearm.L', -0.35, 0, 0);
        setRot('Leg.L', 0.24 * reach, 0, 0);
        setRot('Leg.R', -0.22 * reach, 0, 0);
        setRot('Shin.L', 0.22, 0, 0);
        setRot('Shin.R', 0.28 * reach, 0, 0);
      } else if (cp.phase === 'yank') {
        if (side > 0) {
          if (t < 0.38) {
            const g = t / 0.38;
            setRot('Torso', THREE.MathUtils.lerp(0.18, 0.56, g), 0.12 * g, 0);
            setRot('Head', -0.16 * g, 0.15 * g, 0);
            setRot('Arm.L', THREE.MathUtils.lerp(-0.65, -1.48, g), 0, -0.14);
            setRot('Arm.R', THREE.MathUtils.lerp(-0.52, -1.46, g), 0, 0.14);
            setRot('Forearm.L', -0.55, 0, 0);
            setRot('Forearm.R', -0.55, 0, 0);
            setRot('Leg.L', -0.46 * g, 0, -0.12 * g);
            setRot('Leg.R', 0.30 * g, 0, 0.12 * g);
            setRot('Shin.L', 0.65 * g, 0, 0);
            setRot('Shin.R', 0.25, 0, 0);
          } else {
            const v = THREE.MathUtils.smoothstep(t, 0.38, 1.0);
            setRot('Torso', THREE.MathUtils.lerp(0.56, -0.24, v), THREE.MathUtils.lerp(0.12, -0.54, v), -0.14 * v);
            setRot('Head', 0.08 * v, THREE.MathUtils.lerp(0.15, -0.38, v), 0);
            setRot('Arm.L', THREE.MathUtils.lerp(-1.48, -0.78, v), 0, THREE.MathUtils.lerp(-0.14, -0.84, v));
            setRot('Arm.R', THREE.MathUtils.lerp(-1.46, -0.96, v), 0, THREE.MathUtils.lerp(0.14, -0.52, v));
            setRot('Forearm.L', THREE.MathUtils.lerp(-0.55, -0.28, v), 0, 0);
            setRot('Forearm.R', THREE.MathUtils.lerp(-0.55, -0.34, v), 0, 0);
            setRot('Leg.L', THREE.MathUtils.lerp(-0.46, 0.18, v), 0, -0.12);
            setRot('Leg.R', THREE.MathUtils.lerp(0.30, -0.35, v), 0, 0.12);
            setRot('Shin.L', THREE.MathUtils.lerp(0.65, 0.25, v), 0, 0);
            setRot('Shin.R', THREE.MathUtils.lerp(0.25, 0.55, v), 0, 0);
          }
        } else {
          const push = Math.sin(Math.PI * Math.min(1, t * 1.1));
          setRot('Torso', 0.52, 0.16 * t, -0.18 * push);
          setRot('Head', -0.14, 0.22 * t, 0);
          setRot('Arm.L', -1.52 - 0.25 * push, 0, -0.16);
          setRot('Arm.R', -1.52 - 0.25 * push, 0, 0.16);
          setRot('Forearm.L', THREE.MathUtils.lerp(-0.92, -0.18, t), 0, 0);
          setRot('Forearm.R', THREE.MathUtils.lerp(-0.92, -0.18, t), 0, 0);
          setRot('Leg.L', -1.16 * t, 0, -0.08);
          setRot('Leg.R', -0.58 * t, 0, 0.08);
          setRot('Shin.L', 1.04 * t, 0, 0);
          setRot('Shin.R', 0.72 * t, 0, 0);
        }
      } else if (cp.phase === 'climb') {
        const duck = Math.sin(Math.PI * t);
        setRot('Torso', THREE.MathUtils.lerp(0.28, -0.08, t) + duck * 0.38, 0, -side * 0.18 * duck);
        setRot('Head', 0.06 + duck * 0.28, 0, 0);
        const leadLeg = side > 0 ? 'Leg.R' : 'Leg.L';
        const trailLeg = side > 0 ? 'Leg.L' : 'Leg.R';
        const leadShin = side > 0 ? 'Shin.R' : 'Shin.L';
        const trailShin = side > 0 ? 'Shin.L' : 'Shin.R';
        setRot(leadLeg, THREE.MathUtils.lerp(-0.55, -1.28, Math.min(1, t * 1.35)), 0, side > 0 ? 0.08 : -0.08);
        setRot(trailLeg, THREE.MathUtils.lerp(0.18, -1.30, t), 0, side > 0 ? -0.08 : 0.08);
        setRot(leadShin, THREE.MathUtils.lerp(1.15, 0.80, t), 0, 0);
        setRot(trailShin, THREE.MathUtils.lerp(0.45, 0.86, t), 0, 0);
        const outArm = side > 0 ? 'Arm.L' : 'Arm.R';
        const inArm = side > 0 ? 'Arm.R' : 'Arm.L';
        setRot(inArm, -0.98, 0, side > 0 ? -0.14 : 0.14);
        setRot(outArm, -0.88, 0, -side * 0.46 * (1 - t * 0.35));
        setRot('Forearm.L', -0.54, 0, 0);
        setRot('Forearm.R', -0.54, 0, 0);
      } else {
        const pullShut = cp.phase === 'close' ? (1 - t) : 0;
        const brk = cp.braking ? 1 : 0;
        setRot('Torso', -0.08 + brk * 0.07, steer * 0.18, -steer * 0.22);
        setRot('Head', 0.06, steer * 0.38, -steer * 0.12);
        setRot('Leg.L', -1.30, 0, -0.08);
        setRot('Leg.R', -1.26 - brk * 0.08, 0, 0.08);
        setRot('Shin.L', 0.86, 0, 0);
        setRot('Shin.R', 0.78 + brk * 0.12, 0, 0);
        setRot('Arm.L', -0.96 - steer * 0.34, 0, 0.14 - steer * 0.18 - (side > 0 ? pullShut * 0.42 : 0));
        setRot('Arm.R', -0.96 + steer * 0.34, 0, -0.14 - steer * 0.18 + (side < 0 ? pullShut * 0.42 : 0));
        setRot('Forearm.L', -0.52, 0, 0);
        setRot('Forearm.R', -0.52, 0, 0);
      }

      if (lera && rig.Rod) {
        if (rig.Rod.parent !== rig.Torso) rig.Torso.add(rig.Rod);
        rig.Rod.position.set(-0.14, 0.08, -0.155);
        rig.Rod.rotation.set(1.28, 0.12, -0.48);
        if (rig.RodLure) rig.RodLure.visible = true;
      }
      if (rig.Crown) rig.Crown.scale.setScalar(1);
      braid.visible = false;
      hasAnchor = false;
      return;
    }

    root.position.set(state.position.x,state.position.y-(state.halfHeight || 1.05 * charScale),state.position.z); root.rotation.set(0,state.heading || 0,0);
    if (exitingRagdoll) {
      model.position.y = (lastRagPose.torsoPos.y - root.position.y) / charScale - 0.08 - torsoY;
      model.rotation.set(0, 0, 0);
    }
    const groundSpeed=state.velocity ? Math.min(state.speed||0,Math.hypot(state.velocity.x,state.velocity.z)) : (state.speed||0);
    const relGroundSpeed = groundSpeed / charScale;
    const relSpeed = (state.speed || 0) / charScale;
    const moving = state.grounded && state.speed > .15;
    const run = state.mode === 'ground' && groundSpeed > .15 && moving && state.rollProgress == null;
    const walkBlend = THREE.MathUtils.smoothstep(charScale, 1.5, 3);
    if (run) runPhase += dt * Math.min(30, relGroundSpeed * 1.3);
    const stride = state.tram ? 0 : run
      ? Math.sin(runPhase) * THREE.MathUtils.clamp(relGroundSpeed / 4, 0.45 * walkBlend, 1)
      : Math.sin(time * (relSpeed > 4 ? 11 : 7)) * Math.min(relSpeed / 4, 1);
    const air=!state.grounded && !state.tram, swing=state.mode==='swing', pull=state.mode==='pull', wallrun=state.mode==='wallrun', wallclimb=state.mode==='wallclimb', vault=state.mode==='vault', mantle=state.mode==='mantle' || vault;
    const swim=state.mode==='swim', swimMoving=swim && relSpeed>.3;
    const climbMoving=wallclimb && relSpeed>.45;
    const knockback=state.mode==='knockback', fall=state.mode==='fall';
    const fallProgress=fall ? THREE.MathUtils.clamp(state.fallProgress ?? 0, 0, 1) : 0;
    const fallBlend=fall ? 1 - THREE.MathUtils.smoothstep(fallProgress, 0.54, 1) : 0;
    if (climbMoving || swimMoving) climbPhase += dt * (climbMoving ? 2 : 1) * (3.2 + Math.min(14, relSpeed) * 0.72);
    landing=Math.max(landing*Math.exp(-dt*(boxer?3.8:9)),Math.min((state.landImpact||0)/(24 * Math.pow(charScale, 0.78)),boxer?.8:.45));
    if (wallrun) wallRunPhase += dt * 2 * (6 + Math.min(relSpeed, 14) * .55);
    const wallStride=Math.sin(wallRunPhase), wallPulse=Math.cos(wallRunPhase*2);
    const runStride=stride*1.05;
    const legGrip = state.grounded ? state.patrolLegSide || 0 : 0;
    const leftStride = legGrip < 0 ? .22 + runStride * .18 : runStride;
    const rightStride = legGrip > 0 ? .22 - runStride * .18 : -runStride;
    const freeAir = air && state.mode === 'air' && state.rollProgress == null;
    const guard=boxer && !mantle && !wallrun && !wallclimb && !swim && !knockback && !fall, settle=boxer && !swim && state.grounded && !moving && !knockback && !fall;
    const blend=1-Math.exp(-dt*(wallrun?24:wallclimb?26:knockback?20:fall?16:run?32:freeAir?16:12)), pose=(name, axis, value)=>{ if(rig[name]) rig[name].rotation[axis]+=(value-rig[name].rotation[axis])*blend; };
    const roll = state.rollProgress == null ? 0 : state.rollProgress * Math.PI * 2;
    const rollZ = -Math.sin(roll) * (boxer ? 1.1 : .9);
    const velocity=state.velocity, heading=state.heading || 0;
    const flail = knockback ? Math.sin(time * 18) : 0;
    const flailCos = knockback ? Math.cos(time * 15) : 0;
    const centerH = boxer ? 1.1 : 0.9;
    const knockPitch = knockback ? -0.82 - THREE.MathUtils.clamp(-((velocity?.y || 0) / charScale) * 0.025, -0.22, 0.42) : 0;
    const fallPitch = fall ? -Math.PI * 0.48 * fallBlend : 0;
    const targetModelZ = knockback
      ? modelZ - Math.sin(knockPitch) * centerH
      : fall
        ? modelZ + 0.85 * fallBlend
        : (wallclimb ? modelZ - (boxer ? .30 : .26) : modelZ) + rollZ;
    const targetModelX = knockback ? knockPitch : fall ? fallPitch : swim ? Math.PI/2 : roll;
    const targetModelY = knockback
      ? modelY + (1 - Math.cos(knockPitch)) * centerH
      : fall
        ? modelY + 0.20 * fallBlend
        : modelY + (swim ? .04 : 0) + (run ? (.06 - .04 * walkBlend) * (1 - Math.cos(runPhase * 2)) : 0) + (1 - Math.cos(roll)) * (boxer ? 1.1 : .9) - (boxer ? 0.61 : 0.55) * crouch;
    model.position.z += (targetModelZ - model.position.z) * blend;
    model.rotation.x += (targetModelX - model.rotation.x) * (roll ? 1 : blend);
    model.position.y += (targetModelY - model.position.y) * (roll ? 1 : blend);
    const forward=velocity ? (velocity.x*Math.sin(heading)+velocity.z*Math.cos(heading))/charScale : 0;
    const sideways=velocity ? (velocity.x*Math.cos(heading)-velocity.z*Math.sin(heading))/charScale : 0;
    const steer=state.mode==='air' && air ? state.airSteer : null;
    const steerForward=steer ? steer.x*Math.sin(heading)+steer.z*Math.cos(heading) : 0;
    const steerSide=steer ? steer.x*Math.cos(heading)-steer.z*Math.sin(heading) : 0;
    const wallSide=state.wallNormal ? -(state.wallNormal.x*Math.cos(heading)-state.wallNormal.z*Math.sin(heading)) : 0;

    const airSpeed = relSpeed || (velocity ? velocity.length() / charScale : 0);
    const airSpeedFactor = THREE.MathUtils.clamp(airSpeed / 18, 0.55, 2.5);
    const highFlight = freeAir ? THREE.MathUtils.smoothstep(airSpeed, 12, 48) : 0;
    const freefallDive = freeAir ? THREE.MathUtils.smoothstep(-((velocity?.y || 0) / charScale), 18, 38) : 0;
    const climbRatio = freeAir && airSpeed > 2 ? THREE.MathUtils.clamp(((velocity?.y || 0) / charScale) / Math.max(12, airSpeed), -1, 1) : 0;
    const airFlutter = freeAir ? Math.sin(time * (8 + highFlight * 11 + freefallDive * 7)) * (0.025 + 0.045 * highFlight + 0.04 * freefallDive) : 0;
    const steerPitch = steer ? steerForward * (0.42 + 0.24 * Math.min(2.2, airSpeedFactor)) : 0;
    const trajPitch = freeAir ? (climbRatio < 0 ? -climbRatio * 0.28 * highFlight : -climbRatio * 0.14 * highFlight) : 0;
    const airPitch = THREE.MathUtils.clamp(steerPitch + trajPitch + freefallDive * 0.18, -0.95, 1.05);
    const turnBank = steer ? -steerSide * (0.30 + 0.22 * Math.min(2.2, airSpeedFactor)) : 0;
    const driftBank = freeAir ? THREE.MathUtils.clamp(-sideways * (0.015 + 0.008 * highFlight), -0.34, 0.34) : 0;
    const airBank = THREE.MathUtils.clamp(turnBank + driftBank, -1.05, 1.05);
    model.rotation.z += ((knockback ? flailCos * 0.16 : fall ? fallBlend * 0.06 : freeAir ? airBank * 0.42 : 0) - model.rotation.z) * blend;

    const airFwd = freeAir ? THREE.MathUtils.clamp(steerForward, -1, 1) : 0;
    const airLegL = -0.35 + highFlight * 0.45 + airFwd * 0.38 + (climbRatio > 0 ? -climbRatio * 0.32 : 0) + airFlutter - freefallDive * 0.18;
    const airLegR = 0.45 + highFlight * 0.22 + airFwd * 0.32 - airFlutter - freefallDive * 0.15;
    const airShinL = 0.55 - highFlight * 0.15 - airFwd * 0.32 + (airFwd < 0 ? -airFwd * 0.45 : 0) + (climbRatio > 0 ? climbRatio * 0.35 : 0) + freefallDive * 0.32;
    const airShinR = 0.75 - highFlight * 0.20 - airFwd * 0.28 + (airFwd < 0 ? -airFwd * 0.35 : 0) + freefallDive * 0.26;
    const airArmSweep = (highFlight * 0.55 + Math.max(0, airFwd) * 0.75) - Math.max(0, -airFwd) * 0.55;
    const airArmL = (boxer ? -1.15 : -0.95) + airArmSweep + airBank * 0.26 + airFlutter * 0.8 - freefallDive * 0.35;
    const airArmR = (boxer ? -1.05 : -0.75) + airArmSweep - airBank * 0.26 - airFlutter * 0.8 - freefallDive * 0.35;
    const airArmLZ = -0.18 - highFlight * 0.24 - Math.max(0, -airFwd) * 0.45 - Math.abs(airBank) * 0.22 - airBank * 0.28 - freefallDive * 0.52;
    const airArmRZ = 0.18 + highFlight * 0.24 + Math.max(0, -airFwd) * 0.45 + Math.abs(airBank) * 0.22 - airBank * 0.28 + freefallDive * 0.52;

    const turret = state.mode === 'turret';
    const turretPitch = turret ? (state.turret?.pitch || 0) : 0;
    const rodHolstered = lera && (milking || turret || state.tram || (swim && !isFishing) || wallclimb || mantle || roll !== 0 || knockback || fall);
    const leraCarry = lera && !rodHolstered;
    const sL=Math.sin(climbPhase), cL=Math.cos(climbPhase), sR=-sL, cR=-cL;
    const climbMove=wallclimb ? THREE.MathUtils.clamp((relSpeed-0.35)/2.2, 0, 1) : 0;
    const csL=sL*climbMove, csR=sR*climbMove, ccL=cL*climbMove;
    const climbVert=relSpeed>.45 ? THREE.MathUtils.clamp(((velocity?.y||0)/charScale)/(relSpeed||1),-1,1) : 0.25;
    const upBlend=THREE.MathUtils.smoothstep(climbVert,-.5,.1);
    const climbBank=THREE.MathUtils.clamp(-sideways*.032,-.22,.22);

    const mavicLaunch = (state.mavicLaunch && state.mavicLaunch.timer > 0 && !turret && !knockback && !fall && !wallclimb && !mantle && !milking)
      ? state.mavicLaunch : null;
    const launchP = mavicLaunch ? THREE.MathUtils.clamp(1 - mavicLaunch.timer / (mavicLaunch.duration || 0.52), 0, 1) : 0;
    const launchWeight = mavicLaunch
      ? Math.min(1, launchP / 0.08 + 0.35 * (1 - launchP / 0.08)) * (1 - THREE.MathUtils.smoothstep(launchP, 0.54, 1))
      : 0;
    const launchFlick = THREE.MathUtils.smoothstep(launchP, 0.06, 0.34);
    const launchArmLX = THREE.MathUtils.lerp(-1.55, -2.42, launchFlick);
    const launchForearmLX = THREE.MathUtils.lerp(-0.98, -0.16, launchFlick);
    const launchArmLZ = -0.22 - 0.10 * launchFlick;
    const launchTorsoX = -0.12 * launchFlick;
    const launchTorsoY = -0.20 * launchFlick;
    const launchHeadX = -0.28 * launchFlick;
    const poseLaunch = (name, axis, baseVal, launchVal) => {
      const target = launchWeight > 0 ? THREE.MathUtils.lerp(baseVal, launchVal, launchWeight) : baseVal;
      const b = launchWeight > 0 ? Math.max(blend, 1 - Math.exp(-dt * 26)) : blend;
      if (rig[name]) rig[name].rotation[axis] += (target - rig[name].rotation[axis]) * b;
    };

    pose('Leg.L','x',droneTow ? .15+Math.sin(time*9)*.12 : droneReel ? -.28 : turret ? -.16 : knockback ? -0.45 + flail * 0.42 : fall ? -0.14 * fallBlend : roll ? -1.1 : swim ? .25*(swimMoving?sL:0) : wallclimb ? -.68+.56*csL : settle ? -landing*.9 : mantle ? -1.1 : wallrun ? -.72+.68*wallStride : !air ? leftStride : freeAir ? airLegL : -.35);
    pose('Leg.R','x',droneTow ? -.18-Math.sin(time*9)*.12 : droneReel ? .32 : turret ? .14 : knockback ? -0.25 - flail * 0.42 : fall ? -0.06 * fallBlend : roll ? -1.1 : swim ? .25*(swimMoving?sR:0) : wallclimb ? -.68+.56*csR : settle ? -landing*.9 : mantle ? -.5 : wallrun ? -.72-.68*wallStride : !air ? rightStride : freeAir ? airLegR : .45);
    pose('Shin.L','x',droneTow ? .35 : droneReel ? .42 : turret ? .28 : knockback ? 0.55 + Math.max(0, -flail) * 0.6 : fall ? 0.22 * fallBlend : roll ? 1.6 : swim ? .18+.12*(swimMoving?sR:0) : wallclimb ? .52-.34*csL+.24*climbMove*Math.max(0,-cL) : settle ? landing*1.9 : mantle ? 1.45 : wallrun ? 1.25-.75*wallStride : freeAir ? airShinL : air ? .55 : legGrip < 0 ? .22 : Math.max(0,-stride)*1.4+landing);
    pose('Shin.R','x',droneTow ? .55 : droneReel ? .22 : turret ? .12 : knockback ? 0.65 + Math.max(0, flail) * 0.6 : fall ? 0.14 * fallBlend : roll ? 1.6 : swim ? .18+.12*(swimMoving?sL:0) : wallclimb ? .52-.34*csR+.24*climbMove*Math.max(0,-cR) : settle ? landing*1.9 : mantle ? 1.2 : wallrun ? 1.25+.75*wallStride : freeAir ? airShinR : air ? .75 : legGrip > 0 ? .22 : Math.max(0,stride)*1.4+landing);
    poseLaunch('Arm.L','x',droneHooked ? (droneTow ? -1.5 : -1.12-.2*droneHeave) : turret ? -1.15 - turretPitch * 0.45 : knockback ? -1.85 + flail * 0.55 : fall ? -0.35 * fallBlend : roll ? -1.4 : swim ? -1.45-(swimMoving?1.05*sL:0) : wallclimb ? -1.78-.68*csL : vault ? -1.35 : swing||pull ? (guard ? -1.2 : -1.05) : mantle ? -2.5 : wallrun ? (wallSide<0 ? -1.15-.12*wallStride : -.65-.5*wallStride) : freeAir ? airArmL : guard ? -1.2+stride*(run?-.65:.08) : air ? -1.0 : run ? -.35-stride*.85 : -stride*.55, launchArmLX);
    pose('Arm.R','x',droneHooked ? (droneTow ? -1.6 : -.92-.3*droneHeave) : turret ? -1.15 - turretPitch * 0.45 : knockback ? -1.85 - flail * 0.55 : fall ? -0.28 * fallBlend : roll ? -1.4 : swim ? -1.45-(swimMoving?1.05*sR:0) : wallclimb ? -1.78-.68*csR : vault ? -1.65 : leraCarry ? (swing||pull||isFishing ? -.95-.55*throwFlick+Math.sin(whipSpin)*.12*throwFlick : wallrun ? (wallSide>0 ? -1.15+.12*wallStride : -.55+.25*wallStride) : freeAir ? -.52+airArmSweep*.45 : air ? -.52 : run ? -.34+stride*.32 : -.20+stride*.18) : swing||pull||isFishing ? -1.75+Math.sin(whipSpin)*.18*throwFlick : mantle ? -2.7 : wallrun ? (wallSide>0 ? -1.15+.12*wallStride : -.65+.5*wallStride) : freeAir ? airArmR : guard ? -1.15+stride*(run?.65:-.08) : air ? -.75 : run ? -.35+stride*.85 : stride*.55);
    poseLaunch('Forearm.L','x',droneHooked ? -.95 : turret ? -.65 : knockback ? -0.65 + flailCos * 0.25 : fall ? -0.28 * fallBlend : swim ? -.4+.2*(swimMoving?sL:0) : wallclimb ? -.74+.36*csL : freeAir ? (boxer ? -1.18 + Math.max(0, airFwd) * 0.35 : -0.35 - highFlight * 0.15) : guard ? -1.55 : wallrun ? (wallSide<0 ? -.55 : -1.35) : swing||pull ? -.65 : mantle ? -.9 : run ? -1.05 : -.2, launchForearmLX);
    pose('Forearm.R','x',droneHooked ? (droneTow ? -.25 : -.7) : turret ? -.65 : knockback ? -0.65 - flailCos * 0.25 : fall ? -0.22 * fallBlend : swim ? -.4+.2*(swimMoving?sR:0) : wallclimb ? -.74+.36*csR : leraCarry ? (swing||pull||isFishing ? -.48-.22*throwFlick : wallrun ? -.72 : air ? -.68 : run ? -.84 : -.70) : swing||pull||isFishing ? -.75-Math.cos(whipSpin)*.12*throwFlick : freeAir ? (boxer ? -1.18 + Math.max(0, airFwd) * 0.35 : -0.35 - highFlight * 0.15) : guard ? -1.55 : wallrun ? (wallSide>0 ? -.55 : -1.35) : mantle ? -.9 : run ? -1.05 : -.2);

    poseLaunch('Torso','x',droneHooked ? (droneTow ? .42 : -.28-.22*droneHeave) : turret ? .12 - turretPitch * 0.25 : knockback ? -0.32 + flailCos * 0.12 : fall ? (fallBlend > 0.5 ? -0.14 * fallBlend : (1 - fallBlend) * 0.28) : swim ? -.08 : wallclimb ? THREE.MathUtils.lerp(.18,.40,upBlend)+.04*climbMove*Math.sin(climbPhase*2) : vault ? .7 : settle ? landing*.3 : mantle ? .35 : wallrun ? .32+.035*wallPulse : pull ? (state.grabbed ? .22 * (state.grabTetherPull || 0) - .08 : -.22) : swing ? .18+THREE.MathUtils.clamp(forward*.012,-.2,.2) : freeAir ? airPitch : run ? .25 - .2 * walkBlend : landing, launchTorsoX);
    poseLaunch('Torso','y',droneHooked ? (droneLine?.spinning ? -0.18 * (droneLine.spinDir || 1) : .08*Math.sin(time*11)) : wallclimb ? .16*csL : freeAir ? airBank*.24 : 0, launchTorsoY);
    pose('Torso','z',droneHooked ? (droneLine?.spinning ? -0.34 * (droneLine.spinDir || 1) : .06*Math.sin(time*17)) : knockback ? flail * 0.14 : fall ? 0 : swim ? (swimMoving?.12*cL:0) : wallclimb ? climbBank+.055*ccL : wallrun ? -wallSide*(.38+.035*wallPulse) : swing || pull ? THREE.MathUtils.clamp(-sideways*.012,-.2,.2) : freeAir ? airBank*.65 : legGrip ? legGrip * (.12 + stride * .07) : -steerSide*.42);
    poseLaunch('Arm.L','z',droneHooked ? .48 : turret ? .22 : knockback ? -0.58 - flailCos * 0.25 : fall ? -0.68 * fallBlend : wallclimb ? -.24-.12*csL : freeAir ? airArmLZ : guard ? .1 : swing||pull ? -.12 : wallrun ? (wallSide<0 ? -.75 : -.3) : 0, launchArmLZ);
    pose('Arm.R','z',droneHooked ? -.1 : turret ? -.22 : knockback ? 0.58 + flailCos * 0.25 : fall ? 0.72 * fallBlend : wallclimb ? .24+.12*csR : leraCarry ? (wallrun && wallSide>0 ? .75 : -.15+Math.cos(whipSpin)*.10*throwFlick) : swing||pull||isFishing ? -.14+Math.cos(whipSpin)*.18*throwFlick : freeAir ? airArmRZ : guard ? -.1 : wallrun ? (wallSide>0 ? .75 : .3) : 0);
    poseLaunch('Head','x',turret ? -turretPitch * 0.5 : knockback ? 0.34 + flail * 0.12 : fall ? 0.26 * fallBlend : swim ? -.4 : wallclimb ? THREE.MathUtils.lerp(.16,-.32,upBlend)-.035*climbMove*Math.sin(climbPhase*2) : freeAir ? -airPitch*.58 - climbRatio*.14 : boxer ? landing*.18 : 0, launchHeadX);
    pose('Head','y',wallclimb ? -.10*csL : 0);
    pose('Head','z',wallclimb ? -climbBank*.35 : freeAir ? -airBank*.30 : moving ? Math.sin(time*3)*.025 : 0);
    if (boxer) {
      rig.Torso.position.y=torsoY-landing*.24;
    }
    pose('Leg.L','z',knockback ? -0.18 : fall ? -0.14 * fallBlend : wallrun ? wallSide*(wallSide<0 ? .72 : .32) : freeAir ? airBank*.22 : 0);
    pose('Leg.R','z',knockback ? 0.18 : fall ? 0.16 * fallBlend : wallrun ? wallSide*(wallSide>0 ? .72 : .32) : freeAir ? airBank*.26 : 0);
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
    if (lera) {
      const windFlutter = Math.min(1, relSpeed / 18);
      const scarfTrail = turret ? 0 : THREE.MathUtils.clamp(forward * 0.016 + (air ? 0.14 : 0) - ((velocity?.y || 0) / charScale) * 0.012, -0.14, 0.42);
      pose('Scarf.L', 'x', -scarfTrail - Math.sin(time * 7.5) * 0.07 * windFlutter);
      pose('Scarf.R', 'x', -scarfTrail - Math.cos(time * 7.1 + 0.8) * 0.07 * windFlutter);
      if (rig.Rod && rig['Forearm.R']) {
        if (rodHolstered) {
          if (rig.Rod.parent !== rig.Torso) rig.Torso.add(rig.Rod);
          rig.Rod.position.set(-0.14, 0.08, -0.155);
          rig.Rod.rotation.set(1.28, 0.12, -0.48);
        } else {
          if (rig.Rod.parent !== rig['Forearm.R']) rig['Forearm.R'].add(rig.Rod);
          rig.Rod.position.copy(rodRestPos);
          rig.Rod.quaternion.copy(rodRestQuat);
        }
        if (rig.RodLure) rig.RodLure.visible = !(hasAnchor && extension > 0.01);
        if (rig.ReelSpool) {
          if (whip > 0.02) reelAngle += dt * 34 * whip;
          else if ((pull && state.anchor) || isFishingReel) reelAngle += dt * (isFishingReel ? 28 : state.grabbed ? 22 * (state.grabTetherPull || 1) : 18);
          rig.ReelSpool.rotation.x = reelAngle;
        }
        const desiredRodLoad = (!rodHolstered && (state.anchor || isFishingReel))
          ? (droneHooked ? droneLine.tension : state.grabbed ? 1.05 - 0.28 * (state.grabTetherPull || 0) : 1)
          : (!rodHolstered && isFishingBite)
            ? 0.65 + 0.2 * Math.sin(time * 24)
            : (!rodHolstered && isFishingWait)
              ? 0.22
              : 0;
        rodLoad = THREE.MathUtils.lerp(rodLoad, desiredRodLoad, 1 - Math.exp(-dt * 16));
        rodSnap = Math.max(0, rodSnap - dt * 2.4);
        const segs = [rig.RodSeg1, rig.RodSeg2, rig.RodSeg3];
        segs.forEach(seg => seg && seg.quaternion.identity());
        if (!rodHolstered && rodLoad > 0.01 && hasAnchor && segs[0] && segs[1] && segs[2]) {
          root.updateWorldMatrix(true, true);
          rig.Rod.getWorldPosition(rodWorldOrigin);
          rig.Rod.getWorldQuaternion(rodInvQuat).invert();
          rodLocalTarget.subVectors(lastAnchor, rodWorldOrigin);
          if (rodLocalTarget.lengthSq() > 1e-4) {
            rodLocalTarget.normalize().applyQuaternion(rodInvQuat);
            const dot = THREE.MathUtils.clamp(rodRestAxis.dot(rodLocalTarget), -1, 1);
            const maxBend = 0.88 * rodLoad * (1 - 0.35 * throwFlick);
            const angle = Math.min(Math.acos(dot), maxBend);
            rodBendAxis.crossVectors(rodRestAxis, rodLocalTarget);
            if (rodBendAxis.lengthSq() > 1e-6 && angle > 1e-4) {
              rodBendAxis.normalize();
              rodFullQuat.setFromAxisAngle(rodBendAxis, angle);
              segs[0].quaternion.slerpQuaternions(identQuat, rodFullQuat, 0.18);
              segs[1].quaternion.slerpQuaternions(identQuat, rodFullQuat, 0.33);
              segs[2].quaternion.slerpQuaternions(identQuat, rodFullQuat, 0.49);
            }
          }
        } else if (!rodHolstered && segs[0] && segs[1] && segs[2]) {
          const bounce = (run ? Math.cos(runPhase * 2) * 0.09 * Math.min(1, relGroundSpeed / 8) : 0)
            + THREE.MathUtils.clamp(-((velocity?.y || 0) / charScale) * 0.008, -0.14, 0.14)
            + Math.sin(time * 26) * rodSnap * 0.32;
          const sway = (run ? stride * 0.05 : 0) + THREE.MathUtils.clamp(-sideways * 0.006, -0.08, 0.08);
          segs[0].rotation.set(bounce * 0.22, sway * 0.22, 0);
          segs[1].rotation.set(bounce * 0.35, sway * 0.35, 0);
          segs[2].rotation.set(bounce * 0.48, sway * 0.48, 0);
        }
      }
    }
    if (ragFade > 0) {
      ragFade = Math.max(0, ragFade - dt);
      const t = THREE.MathUtils.clamp(ragFade / ragFadeDur, 0, 1);
      const smooth = t * t * (3 - 2 * t);
      if (smooth > 0.001) {
        ragInvBase.copy(root.quaternion).multiply(model.quaternion).invert();
        ragTorsoLocal.copy(ragInvBase).multiply(lastRagPose.torso);
        rig.Torso.quaternion.slerp(ragTorsoLocal, smooth);
        for (const [rigKey, poseKey] of ragBones) {
          if (rig[rigKey]) rig[rigKey].quaternion.slerp(lastRagPose[poseKey], smooth);
        }
      }
    }
    getBraidOrigin(origin);
    if (state.mode === 'dragged') {
      const sway = state.gripSway || 0;
      rig.Torso.rotation.set(-.24, .11 * sway, .20 * sway);
      rig['Arm.L'].rotation.set(-.62, 0, -.86 + .12 * sway);
      rig['Arm.R'].rotation.set(-.62, 0, .86 + .12 * sway);
    }
    if (rig.Crown) {
      const unwind=extension*.55;
      rig.Crown.scale.setScalar(1-unwind + (state.candidateAnchor && !state.anchor ? .025*Math.sin(time*5) : 0));
      rig.Crown.rotation.y=extension*1.3+whip*Math.PI*2;
    }
    braid.visible=visible && !milking && hasAnchor && extension>.001;
    if (!braid.visible && !activeAnchor) hasAnchor=false;
    if (braid.visible) {
      const reach=activeAnchor ? 1-Math.pow(1-extension,2.2) : extension;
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
      const lassoP=1-lasso;
      const lassoActive=!boxer && !lera && lasso>.001
        ? (1-THREE.MathUtils.smoothstep(lassoP,.42,1))*THREE.MathUtils.smoothstep(length,.25 * charScale,2.2 * charScale)
        : 0;
      const turns=THREE.MathUtils.clamp(length/(2 * charScale),1,lassoActive>.001?9:12);
      const helixTurns=THREE.MathUtils.clamp(length*(.18 / charScale),1.5,4.5);
      const spiralRadius=whip*Math.min(.65 * charScale,(.14 + length * .025 / charScale) * charScale)
        + (droneLoose ? Math.min(8 * Math.sqrt(charScale), length * .06) * Math.sin(droneLine.progress * Math.PI) : 0);
      const anchorDistance=state.anchor ? state.position.distanceTo(state.anchor) : 0;
      const slack=state.anchor ? Math.max(0,(state.ropeLength || 0)-anchorDistance) : 0;
      const horizontal=state.anchor ? Math.hypot(state.anchor.x-state.position.x,state.anchor.z-state.position.z) : 0;
      const sag=droneLoose ? Math.min(length * .12, 9 * Math.sqrt(charScale)) * Math.sin(droneLine.progress * Math.PI) : isFishing
        ? (isFishingWait ? Math.min(1.1 * charScale, length * 0.05) : isFishingBite ? 0.06 * charScale : 0.03 * charScale) * extension
        : Math.min(3 * charScale,length*.12,Math.sqrt(slack*anchorDistance*3/8)) * (anchorDistance ? horizontal/anchorDistance : 0) * extension;
      const evalBasePoint=(t,target)=>{
        target.copy(origin).lerp(end,t); target.y-=4*sag*t*(1-t);
        if (spiralRadius>.0005) {
          const spiralEnv=Math.sin(Math.PI*t), spiralAngle=t*helixTurns*Math.PI*2-whipSpin;
          target.addScaledVector(u,Math.cos(spiralAngle)*spiralRadius*spiralEnv).addScaledVector(v,Math.sin(spiralAngle)*spiralRadius*spiralEnv);
        }
        return target;
      };
      if (lassoActive>.001) {
        if (rig.Head) rig.Head.getWorldPosition(headCenter);
        else headCenter.copy(root.position).addScaledVector(worldUp,1.87 * charScale);
        headCenter.y+=.11 * charScale;
        lassoHorizFwd.set(dir.x,0,dir.z);
        if (lassoHorizFwd.lengthSq()<1e-4) lassoHorizFwd.set(Math.sin(heading),0,Math.cos(heading));
        lassoHorizFwd.normalize();
        lassoRight.crossVectors(worldUp,lassoHorizFwd).normalize();
        lassoNormal.copy(worldUp).addScaledVector(lassoHorizFwd,-.25).addScaledVector(lassoRight,.16).normalize();
        lassoU.copy(lassoHorizFwd).addScaledVector(lassoNormal,-lassoHorizFwd.dot(lassoNormal)).normalize();
        lassoV.crossVectors(lassoNormal,lassoU).normalize();
        lassoHandVec.subVectors(origin,headCenter);
        const hx=lassoHandVec.dot(lassoU), hy=lassoHandVec.dot(lassoV), hz=lassoHandVec.dot(lassoNormal);
        const r0=Math.hypot(hx,hy), theta0=r0>.05*charScale?Math.atan2(hy,hx):-.5;
        let targetTheta=-Math.PI*.5;
        while (targetTheta<theta0+Math.PI*1.75) targetTheta+=Math.PI*2;
        const lassoSweep=(targetTheta-theta0)*(1-.25*THREE.MathUtils.smoothstep(lassoP,.45,1));
        const lassoMaxR=Math.max(.65,1.05*(1-.32*lassoP)+.14*Math.sin(Math.min(1,lassoP*2.5)*Math.PI)) * charScale;
        const lassoFwdTravel=Math.min(2.2 * charScale,length*.30)*THREE.MathUtils.smoothstep(lassoP,.18,.90);
        const lassoSpinWave=lassoP*Math.PI*2*1.6;
        const loopT=.28, bridgeT=.44;
        const evalLassoSpiral=(s,target)=>{
          const rEnv=Math.sin(s*Math.PI);
          const rad=r0*(1-s*.55)+lassoMaxR*Math.sin(Math.min(1,s*1.15)*Math.PI*.55)+.10*charScale*rEnv*Math.sin(s*Math.PI*2-lassoSpinWave);
          const th=theta0+s*lassoSweep;
          const hLift=hz*(1-s)+.22*charScale*rEnv*Math.cos(s*Math.PI*2-lassoSpinWave);
          const cShift=lassoFwdTravel*THREE.MathUtils.smoothstep(s,0,.4);
          return target.copy(headCenter)
            .addScaledVector(dir,cShift)
            .addScaledVector(lassoU,Math.cos(th)*rad)
            .addScaledVector(lassoV,Math.sin(th)*rad)
            .addScaledVector(lassoNormal,hLift);
        };
        evalLassoSpiral(1,lassoExitPt);
        evalLassoSpiral(.95,lassoExitPrev);
        evalBasePoint(bridgeT,lassoJoinPt);
        evalBasePoint(Math.min(1,bridgeT+.02),lassoJoinNext);
        lassoChord.subVectors(lassoJoinPt,lassoExitPt);
        const chordLen=Math.max(.1 * charScale,lassoChord.length());
        lassoExitTan.subVectors(lassoExitPt,lassoExitPrev);
        if (lassoExitTan.lengthSq()>1e-8) lassoExitTan.normalize(); else lassoExitTan.copy(dir);
        lassoExitTan.multiplyScalar(Math.min(chordLen*.45,3.5 * charScale));
        lassoJoinTan.subVectors(lassoJoinNext,lassoJoinPt);
        if (lassoJoinTan.lengthSq()>1e-8) lassoJoinTan.normalize(); else lassoJoinTan.copy(dir);
        lassoJoinTan.multiplyScalar(chordLen*.65);
        for (let i=0;i<=rings;i++) {
          const t=i/rings;
          evalBasePoint(t,lassoStraight);
          if (t<=loopT) {
            evalLassoSpiral(t/loopT,centerPoints[i]);
          } else if (t<bridgeT) {
            const uB=(t-loopT)/(bridgeT-loopT), u2=uB*uB, u3=u2*uB;
            centerPoints[i].copy(lassoExitPt).multiplyScalar(2*u3-3*u2+1)
              .addScaledVector(lassoExitTan,u3-2*u2+uB)
              .addScaledVector(lassoJoinPt,-2*u3+3*u2)
              .addScaledVector(lassoJoinTan,u3-u2);
          } else {
            centerPoints[i].copy(lassoStraight);
          }
          if (lassoActive<1) centerPoints[i].lerp(lassoStraight,1-lassoActive);
        }
      } else {
        for (let i=0;i<=rings;i++) evalBasePoint(i/rings,centerPoints[i]);
      }
      if (fishingLine) {
        const { instanceStart, instanceEnd } = fishingLine.geometry.attributes;
        for (let i = 0; i < rings; i++) {
          const start = centerPoints[i], end = centerPoints[i + 1];
          instanceStart.setXYZ(i, start.x, start.y, start.z);
          instanceEnd.setXYZ(i, end.x, end.y, end.z);
        }
        instanceStart.data.needsUpdate = true;
        fishingLine.material.uniforms.lineTime.value = time;
        fishingLine.material.uniforms.glintScale.value = THREE.MathUtils.clamp(length / 22, 1, 5) / rings;
      }
      const useLocalFrame=lassoActive>.001;
      for(let s=0;s<geometries.length;s++) {
        const attr=geometries[s].attributes.position, array=attr.array;
        if (useLocalFrame) lu.copy(u);
        for(let i=0;i<=rings;i++) {
          const t=i/rings, taper=Math.sin(Math.PI*t)**.35, angle=t*turns*2*Math.PI+s*2*Math.PI/3;
          point.copy(centerPoints[i]);
          if (useLocalFrame) {
            ltan.subVectors(centerPoints[Math.min(rings,i+1)],centerPoints[Math.max(0,i-1)]);
            if (ltan.lengthSq()>1e-8) ltan.normalize(); else ltan.copy(dir);
            lu.addScaledVector(ltan,-lu.dot(ltan));
            if (lu.lengthSq()<1e-6) {
              reference.set(0,1,0); if (Math.abs(ltan.y)>.9) reference.set(1,0,0);
              lu.crossVectors(ltan,reference);
            }
            lu.normalize(); lv.crossVectors(ltan,lu).normalize();
          } else {
            lu.copy(u); lv.copy(v);
          }
          if (!boxer) point.addScaledVector(lu,Math.cos(angle)*.055*charScale*taper).addScaledVector(lv,Math.sin(angle)*.055*charScale*taper);
          for(let j=0;j<=sides;j++) {
            const a=j*2*Math.PI/sides, radius=.025*charScale*(.45+.55*taper), idx=(i*(sides+1)+j)*3;
            const width=boxer?((j===0||j===3||j===4)?-.085:.085)*charScale:radius*Math.cos(a);
            const thickness=boxer?(j<2||j===4?-.009:.009)*charScale:radius*Math.sin(a);
            array[idx]=point.x+lu.x*width+lv.x*thickness; array[idx+1]=point.y+lu.y*width+lv.y*thickness; array[idx+2]=point.z+lu.z*width+lv.z*thickness;
          }
        }
        attr.needsUpdate=true; geometries[s].computeVertexNormals();
      }
      tip.position.copy(end);
      tip.scale.setScalar(charScale);
      if (lera && length>.001) tip.lookAt(origin);
    }
  }
  function dispose() {
    scene.remove(root,braid); const geometries=new Set(),materials=new Set(),textures=new Set();
    for(const group of [root,braid]) group.traverse(o=>{ if(o.geometry) geometries.add(o.geometry); if(o.material) (Array.isArray(o.material)?o.material:[o.material]).forEach(m=>materials.add(m)); });
    materials.forEach(m=>{ for(const value of Object.values(m)) if(value?.isTexture) textures.add(value); });
    geometries.forEach(g=>g.dispose()); materials.forEach(m=>m.dispose()); textures.forEach(t=>t.dispose());
    const skeletons=new Set(); root.traverse(o=>{ if(o.skeleton) skeletons.add(o.skeleton); });
    skeletons.forEach(s=>s.dispose());
  }
  braid.visible=false;
  return { root, update, getBraidOrigin, dispose,
    setVisible(value) { visible=value; root.visible=value; if (!value) { braid.visible=false; extension=0; whip=0; whipSpin=0; lasso=0; wasAnchored=false; hasAnchor=false; landing=0; climbPhase=0; } }
  };
}
