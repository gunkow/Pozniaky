import * as THREE from 'three';

const shirts=['#c05d40','#387c78','#d0a643','#526aa0','#966381','#73904f','#ddd4bd','#424954'];
const trousers=['#303c53','#67634d','#45677b','#3c3e40','#987f61'];
const skins=['#edbd96','#c89167','#925c3d','#603d31','#dcab7d','#b77b55'];
const hairs=['#292521','#59392a','#92704c','#bd9a56','#b9b6ac','#713b29'];

// Adult proportions stay independent of the clothing/hair choices.
export function personAppearance(random, index) {
  const height=1.62+random()*.36, width=.83+random()*.4;
  return {height,width,build:.85+random()*.35,style:index%4,hair:index%6,
    shirt:shirts[Math.floor(random()*shirts.length)],pants:trousers[Math.floor(random()*trousers.length)],
    skin:skins[Math.floor(random()*skins.length)],hairColor:hairs[Math.floor(random()*hairs.length)],
    bag:index%5===0,hat:index%7===0,beard:index%6===3};
}

export function createPeopleModel(group, people, { detailedFaces = false } = {}) {
  const material=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.88});
  const sphere=new THREE.SphereGeometry(1,8,6), box=new THREE.BoxGeometry(1,1,1);
  const limb=new THREE.CylinderGeometry(.83,1,1,8);
  const meshes=[];
  const colorEntries=[];
  function batch(name,geometry,count,perPerson,color) {
    const mesh=new THREE.InstancedMesh(geometry,material,count);mesh.name=name;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);mesh.frustumCulled=false;mesh.castShadow=true;
    const c=new THREE.Color();
    for(let i=0;i<count;i++) mesh.setColorAt(i,c.set(color(i)));
    group.add(mesh);meshes.push(mesh);colorEntries.push({mesh,perPerson,color});return mesh;
  }
  const n=people.length, appearance=i=>people[i].appearance;
  const body=batch('Pedestrian clothing',limb,n,1,i=>appearance(i).shirt);
  const hips=batch('Pedestrian hips',limb,n,1,i=>appearance(i).style===2?appearance(i).shirt:appearance(i).pants);
  const head=batch('Pedestrian heads',sphere,n,1,i=>appearance(i).skin);
  const legs=batch('Walking legs',limb,n*4,4,i=>appearance(Math.floor(i/4)).pants);
  const arms=batch('Walking arms',limb,n*4,4,i=>i%2 && appearance(Math.floor(i/4)).style===0?appearance(Math.floor(i/4)).skin:appearance(Math.floor(i/4)).shirt);
  const hands=batch('Pedestrian hands',sphere,n*2,2,i=>appearance(Math.floor(i/2)).skin);
  const shoes=batch('Shoes',sphere,n*2,2,i=>appearance(Math.floor(i/2)).style===3?'#ded7c7':'#30302c');
  const hair=batch('Pedestrian hair',sphere,n*4,4,i=>appearance(Math.floor(i/4)).hairColor);
  const eyes=batch('Pedestrian eyes',sphere,n*2,2,()=>'#252523');
  const details=batch('Pedestrian details',box,n*7,7,i=>{
    const a=appearance(Math.floor(i/7));
    return i%7===2?'#2c3339':i%7===3?'#a88958':i%7>=5?a.shirt:'#e8dfcc';
  });
  const faces=batch('Pedestrian faces',sphere,n*2,2,i=>i%2?appearance(Math.floor(i/2)).hairColor:appearance(Math.floor(i/2)).skin);
  const features=detailedFaces ? batch('Patrol facial details',sphere,n*7,7,i=>{
    const a=appearance(Math.floor(i/7)), feature=i%7;
    return feature<2?'#e5ded0':feature<4?a.hairColor:feature===4?'#583b32':a.skin;
  }) : null;
  function syncColors(personIndex) {
    if(personIndex<0 || personIndex>=n) return;
    const c=new THREE.Color();
    for(const {mesh,perPerson,color} of colorEntries) {
      const base=personIndex*perPerson;
      for(let k=0;k<perPerson;k++) mesh.setColorAt(base+k,c.set(color(base+k)));
      if(mesh.instanceColor) mesh.instanceColor.needsUpdate=true;
    }
  }
  const root=new THREE.Matrix4(), torso=new THREE.Matrix4(), headBone=new THREE.Matrix4(), joint=new THREE.Matrix4(), elbow=new THREE.Matrix4();
  const local=new THREE.Matrix4(), matrix=new THREE.Matrix4(), position=new THREE.Vector3(), scale=new THREE.Vector3();
  const quaternion=new THREE.Quaternion(), qTarget=new THREE.Quaternion(), euler=new THREE.Euler(), one=new THREE.Vector3(1,1,1), torsoShift=new THREE.Vector3();
  const torsoInverse=new THREE.Matrix4(), aim=new THREE.Vector3(), gazeEuler=new THREE.Euler(0,0,0,'YXZ');
  const gaze=detailedFaces ? people.map(()=>new THREE.Vector2()) : null;
  function bone(out,parent,x,y,z,rx=0,rz=0,ry=0,restQ=null,blendT=1) {
    qTarget.setFromEuler(euler.set(rx,ry,rz));
    if(restQ && blendT<1) quaternion.copy(restQ).slerp(qTarget,blendT);
    else quaternion.copy(qTarget);
    out.compose(position.set(x,y,z),quaternion,one).premultiply(parent);return out;
  }
  function boneQ(out,parent,x,y,z,q) {
    out.compose(position.set(x,y,z),q,one).premultiply(parent);return out;
  }
  function put(mesh,i,parent,x,y,z,sx,sy,sz,rx=0,rz=0) {
    quaternion.setFromEuler(euler.set(rx,0,rz));
    local.compose(position.set(x,y,z),quaternion,scale.set(sx,sy,sz));
    matrix.multiplyMatrices(parent,local);mesh.setMatrixAt(i,matrix);
  }
  function render(time, dt=0) {
    people.forEach((p,i)=>{
      const a=p.appearance, s=a.height/1.8, w=a.width, depth=a.build;
      const rag=p.mode==='fall' && p.ragdollPose ? p.ragdollPose : null;
      const rest=!rag && p.mode==='getup' && p.ragdollRest ? p.ragdollRest : null;
      const poseBlend=rest ? THREE.MathUtils.smoothstep(p.getup||0,0,0.72) : 1;
      const down=p.mode==='fall'?1:p.mode==='getup'?1-p.getup:0;
      const stride=(p.mode==='walk'||p.mode==='return') && p.moving?Math.sin(p.stridePhase??time*(p.cadence||7)+p.phase):0;
      const flail=Math.sin(p.fallTime*10+p.phase)*Math.min(1,(p.impact||0)/12)*Math.exp(-p.fallTime*.5);
      const legGrip=p.legGrip||0, stumble=(p.stumble||0)/.29;
      if(rag) {
        torsoShift.set(0,-0.16*s,0).applyQuaternion(rag.torso);
        position.copy(rag.torsoPos).add(torsoShift);
        torso.compose(position,rag.torso,scale.set(s,s,s));
        boneQ(headBone,torso,0,.62,0,rag.head);
      } else {
        qTarget.setFromEuler(euler.set(legGrip*1.38+stumble*.48,0,0));
        root.compose(p.position,quaternion.copy(p.rotation).multiply(qTarget),scale.set(s,s,s));
        const ty=rest ? THREE.MathUtils.lerp(-0.16,-0.04,poseBlend) : -0.04;
        bone(torso,root,0,ty,0,rest ? 0 : down*(.12+.08*flail));
        if(rest) bone(headBone,torso,0,.62,0,0,0,0,rest.head,poseBlend);
        else if(!gaze) bone(headBone,torso,0,.62,0);
        else {
          let pitch=0, yaw=0;
          if(p.lookTarget) {
            aim.copy(p.lookTarget).applyMatrix4(torsoInverse.copy(torso).invert()).sub(position.set(0,.76,0));
            pitch=THREE.MathUtils.clamp(Math.atan2(-aim.y,Math.hypot(aim.x,aim.z)),-.85,1.35);
            yaw=THREE.MathUtils.clamp(Math.atan2(aim.x,aim.z),-1.25,1.25);
          }
          const look=gaze[i];
          look.x=THREE.MathUtils.damp(look.x,pitch,14,dt);
          look.y=THREE.MathUtils.damp(look.y,yaw,14,dt);
          qTarget.setFromEuler(gazeEuler.set(look.x,look.y,0));
          boneQ(headBone,torso,0,.62,0,qTarget);
        }
      }
      put(body,i,torso,0,.32,0,.27*w,.57,.17*depth);
      put(hips,i,torso,0,a.style===2?-.17:-.035,0,(a.style===2?.34:.23)*w,a.style===2?.43:.24,.175*depth);
      // Neck, eyes and nose face +Z; every silhouette has the same readable facing.
      put(head,i,headBone,0,.14,.012,.15,.19,.145);
      for(let side=0;side<2;side++) {
        const sign=side?1:-1;
        put(eyes,i*2+side,headBone,sign*.052,.16,features?.158:.148,features?.009:.015,features?.012:.019,features?.006:.012);
        if(features) {
          put(features,i*7+side,headBone,sign*.052,.16,.147,.024,.014,.014);
          put(features,i*7+2+side,headBone,sign*.054,.193,.148,.031,.008,.011,0,sign*(i?.21:.09));
          put(features,i*7+5+side,headBone,sign*.145,.124,.009,.019,.036,.022);
        }
      }
      if(features) put(features,i*7+4,headBone,0,.069,a.beard?.184:.152,.044,.008,.013,0,i?.04:-.08);
      put(faces,i*2,headBone,0,.117,.16,.03,.042,.043);
      put(faces,i*2+1,headBone,0,.035,.105,a.beard?.12:0,a.beard?.064:0,a.beard?.085:0);
      const crown=a.hair===4?.09:.162;
      put(hair,i*4,headBone,0,.26,-.018,crown,a.hair===2?.12:.08,.148);
      put(hair,i*4+1,headBone,0,a.hair===1?.10:.18,-.105,a.hair===4?0:.153,a.hair===1?.22:.12,.078);
      put(hair,i*4+2,headBone,a.hair===3?.13:-.135,a.hair===3?.21:.14,a.hair===3?-.13:.008,a.hair===4?0:.055,a.hair===3?.09:a.hair===1?.17:.08,.078);
      put(hair,i*4+3,headBone,.135,.14,.008,a.hair===1||a.hair===2?.055:0,.14,.078);
      put(details,i*7,torso,0,.52,.166*depth,.16,.045,.03);
      put(details,i*7+1,torso,0,.31,.173*depth,a.style===1?.055:0,.4,.026);
      put(details,i*7+2,torso,0,.035,.17*depth,.39*w,.045,.035);
      put(details,i*7+3,torso,0,.27,-.23*depth,a.bag?.35:0,.43,.19);
      put(details,i*7+4,torso,-.14*w,.37,.175*depth,a.bag?.04:0,.43,.025);
      put(details,i*7+5,headBone,0,.30,-.01,a.hat?.33:0,.1,.29);
      put(details,i*7+6,headBone,0,.27,.15,a.hat?.32:0,.035,.19);
      for(let side=0;side<2;side++) {
        const sign=side?1:-1, swing=stride*sign;
        const thighKey=side?'legR':'legL', shinKey=side?'shinR':'shinL';
        const armKey=side?'armR':'armL', foreKey=side?'foreR':'foreL';
        if(rag) {
          boneQ(joint,torso,sign*.11*w,-.04,0,rag[thighKey]);
          put(legs,i*4+side*2,joint,0,-.19,0,.095*w,.38,.105);
          boneQ(elbow,joint,0,-.38,0,rag[shinKey]);
          put(legs,i*4+side*2+1,elbow,0,-.18,0,.078*w,.36,.087);
          put(shoes,i*2+side,elbow,0,-.36,.05,.096*w,.067,.165);
          boneQ(joint,torso,sign*.255*w,.52,0,rag[armKey]);
          put(arms,i*4+side*2,joint,0,-.155,0,.073*w,.31,.08);
          boneQ(elbow,joint,0,-.31,0,rag[foreKey]);
          put(arms,i*4+side*2+1,elbow,0,-.135,0,.061*w,.27,.065);
          put(hands,i*2+side,elbow,0,-.29,.005,.065,.085,.061);
        } else {
          if(rest) {
            bone(joint,torso,sign*.11*w,-.04,0,swing*.45-down*(.3+sign*flail*.22),sign*down*.18,0,rest[thighKey],poseBlend);
          } else {
            bone(joint,root,sign*.11*w,-.08,0,swing*.45-down*(.3+sign*flail*.22),sign*down*.18);
          }
          put(legs,i*4+side*2,joint,0,-.19,0,.095*w,.38,.105);
          const skid=legGrip*(.2+.15*Math.sin(time*19+sign));
          bone(elbow,joint,0,-.38,0,Math.max(0,-swing)*.48+down*(.65+sign*flail*.25)+skid,0,0,rest?.[shinKey],poseBlend);
          put(legs,i*4+side*2+1,elbow,0,-.18,0,.078*w,.36,.087);
          put(shoes,i*2+side,elbow,0,-.36,.05,.096*w,.067,.165);
          const holding=p.gripSide===sign;
          const reach=holding?-.5:-swing*.38+down*(-1+sign*flail*.55)-stumble*1.3;
          bone(joint,torso,sign*.255*w,.52,0,THREE.MathUtils.lerp(reach,-2.3,legGrip),sign*(holding?1.06:.08+down*(.8+.25*flail)-legGrip*.38+stumble*.5),0,rest?.[armKey],poseBlend);
          put(arms,i*4+side*2,joint,0,-.155,0,.073*w,.31,.08);
          bone(elbow,joint,0,-.31,0,holding?-.65:-.12-down*(.8+sign*flail*.4)-legGrip*.4,0,0,rest?.[foreKey],poseBlend);
          put(arms,i*4+side*2+1,elbow,0,-.135,0,.061*w,.27,.065);
          put(hands,i*2+side,elbow,0,-.29,.005,.065,.085,.061);
        }
      }
    });
    for(const mesh of meshes) mesh.instanceMatrix.needsUpdate=true;
  }
  function dispose() {
    for(const mesh of meshes) {mesh.removeFromParent();mesh.dispose();}
    sphere.dispose();box.dispose();limb.dispose();material.dispose();
  }
  return {render,syncColors,dispose,draws:meshes.length,triangles:meshes.reduce((sum,m)=>sum+m.geometry.index.count/3*m.count,0)};
}
