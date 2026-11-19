import * as THREE from 'three';
import { groundClear, sampleSegment, segmentDistance, intersection } from './routes.js';
import { createPeopleModel, personAppearance } from './people-model.js';
import { createRagdollPool } from '../physics/ragdoll.js';

// Bit 2 is reserved for NPC proxies. The player keeps all its other groups.
const NPC_GROUPS=0x00020001, PLAYER_MASK=0xfffdfffd, MAX_PEOPLE=24;
const identity=new THREE.Quaternion(), up=new THREE.Vector3(0,1,0), zero=new THREE.Vector3();
const clamp=THREE.MathUtils.clamp;

function projection(point,route) {
  return clamp(((point[0]-route.a[0])*(route.b[0]-route.a[0])+(point[1]-route.a[1])*(route.b[1]-route.a[1]))/(route.length*route.length),0,1);
}

function clearLine(a,b,obstacles,margin) {
  if(!groundClear(a,obstacles,margin)||!groundClear(b,obstacles,margin)) return false;
  return obstacles.every(o=>[o.footprint||o.points,...(o.holes||[])].filter(Boolean).every(r=>r.every((c,i)=>{
    const d=r[(i+1)%r.length];
    if(Math.max(c[0],d[0])+margin<Math.min(a[0],b[0]) || Math.min(c[0],d[0])-margin>Math.max(a[0],b[0]) ||
       Math.max(c[1],d[1])+margin<Math.min(a[1],b[1]) || Math.min(c[1],d[1])-margin>Math.max(a[1],b[1])) return true;
    return intersection(a,b,c,d)===null && Math.min(segmentDistance(a,c,d),segmentDistance(b,c,d),segmentDistance(c,a,b),segmentDistance(d,a,b))>=margin;
  })));
}

// A bounded local detour is only needed after a fall; ordinary walkers use the existing safe route.
export function findReturnPath(start,route,obstacles,margin) {
  const progress=projection(start,route), target=sampleSegment(route.a,route.b,progress);
  const points=findGroundPath(start,target,obstacles,margin);
  return points ? {points,progress} : null;
}

export function findGroundPath(start,target,obstacles,margin,canPass) {
  const detour=24;
  const local=obstacles.filter(o=>{
    const ring=o.footprint||o.points;if(!ring?.length) return false;
    const xs=ring.map(p=>p[0]),zs=ring.map(p=>p[1]);
    return Math.max(...xs)>=Math.min(start[0],target[0])-detour-margin && Math.min(...xs)<=Math.max(start[0],target[0])+detour+margin &&
      Math.max(...zs)>=Math.min(start[1],target[1])-detour-margin && Math.min(...zs)<=Math.max(start[1],target[1])+detour+margin;
  });
  const clear=(a,b)=>clearLine(a,b,local,margin) && (!canPass || canPass(a,b));
  if(clear(start,target)) return [target];
  if(!clear(start,start)||!clear(target,target)||Math.hypot(target[0]-start[0],target[1]-start[1])>64) return null;
  const open=[{x:0,z:0,point:start,cost:0,score:0,parent:null}], best=new Map([['0,0',0]]);
  // shortcut: detours beyond 24 m may remain unrecovered; expand the bounded search if longer walls are common.
  const minX=Math.min(0,target[0]-start[0])-detour,maxX=Math.max(0,target[0]-start[0])+detour;
  const minZ=Math.min(0,target[1]-start[1])-detour,maxZ=Math.max(0,target[1]-start[1])+detour;
  for(let visited=0;open.length && visited<1200;visited++) {
    let at=0;for(let i=1;i<open.length;i++) if(open[i].score<open[at].score) at=i;
    const current=open.splice(at,1)[0];
    if(Math.hypot(current.point[0]-target[0],current.point[1]-target[1])<1.5 && clear(current.point,target)) {
      const points=[target];for(let n=current;n.parent;n=n.parent) points.unshift(n.point);
      return points;
    }
    for(let dx=-1;dx<=1;dx++) for(let dz=-1;dz<=1;dz++) {
      if(!dx&&!dz) continue;
      const x=current.x+dx,z=current.z+dz,key=`${x},${z}`,cost=current.cost+Math.hypot(dx,dz);
      if(x<minX||x>maxX||z<minZ||z>maxZ||cost>=(best.get(key)??Infinity)) continue;
      const point=[start[0]+x,start[1]+z];
      if(!clear(current.point,point)) continue;
      best.set(key,cost);open.push({x,z,point,cost,score:cost+Math.hypot(point[0]-target[0],point[1]-target[1]),parent:current});
    }
  }
  return null;
}

const _tmpVecA = new THREE.Vector3(), _tmpVecB = new THREE.Vector3(), _tmpVecC = new THREE.Vector3();
const _tmpVecD = new THREE.Vector3(), _tmpQuatA = new THREE.Quaternion(), _tmpQuatB = new THREE.Quaternion();

export function detectVehicleHit(sweep, person, vehicleShape) {
  const prePos = sweep.prePos, pos = sweep.pos;
  const reach = Math.hypot(sweep.halfW, sweep.halfL) + person.radius + 0.6;
  const vertical = sweep.halfH + person.halfHeight + 0.4;
  const pPos = person.position;
  if (pPos.x < Math.min(prePos.x, pos.x) - reach || pPos.x > Math.max(prePos.x, pos.x) + reach ||
      pPos.z < Math.min(prePos.z, pos.z) - reach || pPos.z > Math.max(prePos.z, pos.z) + reach ||
      pPos.y < Math.min(prePos.y, pos.y) - vertical || pPos.y > Math.max(prePos.y, pos.y) + vertical) {
    return null;
  }
  const pRot = person.rotation || identity;
  const pVel = person.velocity || zero;
  const pPrev = person.previous || pPos;
  const preQuat = _tmpQuatA.set(sweep.preRot.x, sweep.preRot.y, sweep.preRot.z, sweep.preRot.w);
  const endQuat = _tmpQuatB.set(sweep.rot.x, sweep.rot.y, sweep.rot.z, sweep.rot.w);

  const cast = vehicleShape.castShape(prePos, sweep.preRot, sweep.vel, person.shape, pPrev, pRot, pVel, 0, sweep.dt, true);
  let worldNormal, localHit, worldOffset, penetration = 0;

  if (cast) {
    worldNormal = _tmpVecA.set(cast.normal1.x, cast.normal1.y, cast.normal1.z).applyQuaternion(preQuat).normalize();
    localHit = _tmpVecB.set(cast.witness1.x, cast.witness1.y, cast.witness1.z);
    worldOffset = _tmpVecC.copy(localHit).applyQuaternion(preQuat);
    if (cast.time_of_impact === 0) {
      const contact = vehicleShape.contactShape(pos, sweep.rot, person.shape, pPos, pRot, 0.04);
      if (contact) penetration = Math.max(0, -contact.distance);
    }
  } else {
    const contact = vehicleShape.contactShape(pos, sweep.rot, person.shape, pPos, pRot, 0.04);
    if (!contact) return null;
    worldNormal = _tmpVecA.set(contact.normal1.x, contact.normal1.y, contact.normal1.z).normalize();
    worldOffset = _tmpVecC.set(contact.point1.x - pos.x, contact.point1.y - pos.y, contact.point1.z - pos.z);
    localHit = _tmpVecB.copy(worldOffset).applyQuaternion(endQuat.clone().conjugate());
    penetration = Math.max(0, -contact.distance);
  }

  const angVelY = sweep.angVelY || 0;
  const pointVel = _tmpVecD.set(
    sweep.vel.x + angVelY * worldOffset.z,
    sweep.vel.y,
    sweep.vel.z - angVelY * worldOffset.x,
  );
  const relX = pointVel.x - pVel.x;
  const relY = pointVel.y - pVel.y;
  const relZ = pointVel.z - pVel.z;
  const approach = relX * worldNormal.x + relY * worldNormal.y + relZ * worldNormal.z;
  const pointSpeed = Math.hypot(pointVel.x, pointVel.z);
  if (approach <= 1.15 && !(penetration > 0.005 && pointSpeed > 1.4)) return null;
  const speed = Math.max(approach, pointSpeed * 0.82);
  if (speed < 1.35) return null;

  return {
    speed,
    worldNormal: worldNormal.clone(),
    localHit: localHit.clone(),
    penetration,
    relVel: new THREE.Vector3(relX, relY, relZ),
    pointVel: pointVel.clone(),
  };
}

export function computeVehicleLaunch(sweep, hit, person) {
  const relDir = hit.relVel.clone();
  if (relDir.lengthSq() > 1e-6) relDir.normalize();
  else relDir.copy(hit.worldNormal);

  const dir = relDir.multiplyScalar(0.76).addScaledVector(hit.worldNormal, 0.24);
  dir.y = 0;
  if (dir.lengthSq() < 1e-5) dir.set(hit.worldNormal.x, 0, hit.worldNormal.z);
  if (dir.lengthSq() < 1e-5) dir.set(0, 0, 1);
  dir.normalize();

  // Glancing corner/fender hits deflect pedestrians sideways off the hood rather than dragging them straight ahead.
  if (Math.abs(hit.localHit.x) > 0.32 && Math.abs(hit.localHit.z) > 0.85) {
    const endQuat = _tmpQuatB.set(sweep.rot.x, sweep.rot.y, sweep.rot.z, sweep.rot.w);
    const lateral = _tmpVecA.set(Math.sign(hit.localHit.x), 0, 0).applyQuaternion(endQuat);
    lateral.y = 0;
    if (lateral.lengthSq() > 1e-5) {
      lateral.normalize();
      dir.addScaledVector(lateral, 0.28).normalize();
    }
  }

  const massScale = clamp(75 / (person.mass || 75), 0.82, 1.15);
  const transfer = clamp(hit.speed * 0.88, 2.8, 27) * massScale;
  const vy = hit.speed < 3.5
    ? 1.9 + hit.speed * 0.25
    : Math.min(10.8, 2.3 + hit.speed * 0.36);

  const spin = Math.min(13, 2.4 + hit.speed * 0.42);
  const spawnOffset = {
    x: hit.worldNormal.x * (hit.penetration + 0.06),
    y: hit.speed > 4 ? Math.max(0.06, sweep.pos.y + 0.35 - person.position.y) : 0.04,
    z: hit.worldNormal.z * (hit.penetration + 0.06),
  };

  return {
    velocity: { x: dir.x * transfer, y: vy, z: dir.z * transfer },
    angvel: { x: -dir.z * spin + 0.35, y: clamp(hit.localHit.x * 3.0, -3.5, 3.5), z: dir.x * spin },
    spawnOffset,
  };
}

export function createPeople({group,pedestrians,obstacles=[],waterAreas=[],splashes=null,world,RAPIER,ragdolls:sharedRagdolls=null}) {
  const physics=!!(world&&RAPIER), handles=new Set();
  const ragdolls=physics ? (sharedRagdolls || createRagdollPool({world,RAPIER,maxActive:4})) : null;
  let seed=48021,time=0,hits=0,carHits=0,relocations=0,disposed=false,pending=null,playerRef=null,playerGroups=null,playerShape=null,playerAppliedScale=1,fixedSteps=0;
  let cachedVehicleShape=null, cachedShapeDims='';
  const random=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296);
  const people=pedestrians.slice(0,MAX_PEOPLE).map((p,index)=>{
    const appearance=personAppearance(random,index),[x,z]=sampleSegment(p.route.a,p.route.b,p.progress);
    const halfHeight=appearance.height/2,radius=.29*appearance.width*appearance.height/1.8;
    const heading=Math.atan2((p.route.b[0]-p.route.a[0])*p.direction,(p.route.b[1]-p.route.a[1])*p.direction);
    return {...p,id:index,appearance,halfHeight,radius,mass:55+appearance.width*appearance.build*23,
      position:new THREE.Vector3(x,halfHeight,z),previous:new THREE.Vector3(x,halfHeight,z),rotation:new THREE.Quaternion().setFromAxisAngle(up,heading),
      velocity:new THREE.Vector3(),shape:physics?new RAPIER.Capsule(halfHeight-radius,radius):null,
      heading,mode:'walk',moving:false,body:null,collider:null,ragdoll:null,ragdollPose:null,ragdollRest:null,
      cooldown:0,rehitCooldown:0,panic:0,cadence:7,contact:false,fallTime:0,getup:0,retry:0,inWater:false};
  });
  const model=createPeopleModel(group,people);
  const movement=new THREE.Vector3(),relative=new THREE.Vector3(),incoming=new THREE.Vector3(),direction=new THREE.Vector3(),normal=new THREE.Vector3();
  const nextPosition=new THREE.Vector3(),nextRotation=new THREE.Quaternion(),axis=new THREE.Vector3();
  const staticFilter=c=>!handles.has(c.handle) && c.handle!==playerRef?.collider?.handle && !c.isSensor();
  const fixedOnly=physics?RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC|RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC|RAPIER.QueryFilterFlags.EXCLUDE_SENSORS:0;

  function releasePlayer() {
    if(playerRef?.collider?.isValid()) playerRef.collider.setCollisionGroups(playerGroups);
    playerRef=null;playerGroups=null;playerShape=null;playerAppliedScale=1;
  }
  function resetPlayer() {pending=null;for(const p of people) p.contact=false;}
  function attachPlayer(player) {
    const curScale=player.state?.scale||1;
    if(playerRef?.body===player.body && playerRef?.collider===player.collider) {
      if(Math.abs(curScale-playerAppliedScale)>1e-3) {
        playerAppliedScale=curScale;
        playerShape=player.collider ? player.collider.shape : new RAPIER.Capsule((player.state.halfHeight||1.05*curScale)-.35*curScale,.35*curScale);
      }
      return;
    }
    releasePlayer();resetPlayer();playerRef=player;playerAppliedScale=curScale;
    if(player.collider) {
      playerGroups=player.collider.collisionGroups();
      player.collider.setCollisionGroups((playerGroups&PLAYER_MASK)>>>0);
      playerShape=player.collider.shape;
    } else {
      const radius=.35*curScale;
      playerShape=new RAPIER.Capsule((player.state.halfHeight||1.05*curScale)-radius,radius);
    }
  }
  function removeBody(p) {
    if(p.ragdoll) {
      for(const h of p.ragdoll.handles) handles.delete(h);
      p.ragdoll.destroy();
      p.ragdoll=null;p.ragdollPose=null;
      p.body=null;p.collider=null;
      return;
    }
    if(!p.body) return;
    handles.delete(p.collider.handle);world.removeRigidBody(p.body);p.body=null;p.collider=null;
  }
  function face(p,x,z) {if(Math.hypot(x,z)>.0001) p.heading=Math.atan2(x,z);p.rotation.setFromAxisAngle(up,p.heading);}
  function walk(p,dt,state) {
    const player=state?.position;
    const driving=state?.mode==='drive';
    const street=player && player.y-(state.halfHeight||1.05)<1.8 && player.y+(state.halfHeight||1.05)>0;
    const dx=p.route.b[0]-p.route.a[0],dz=p.route.b[1]-p.route.a[1];
    const px=street?player.x-p.position.x:Infinity,pz=street?player.z-p.position.z:Infinity;
    const distance=street?Math.hypot(px,pz):Infinity;
    p.panic=Math.max(0,(p.panic||0)-dt);

    if(driving && street) {
      const carVel=state.velocity;
      const carSpeed=state.speed ?? (carVel ? Math.hypot(carVel.x, carVel.z) : 0);
      let threatened=!!(state.carHorn && distance<14);
      if(!threatened && carSpeed>3.2 && distance<13 && carVel) {
        const vx=carVel.x/Math.max(0.01,carSpeed), vz=carVel.z/Math.max(0.01,carSpeed);
        const toPersonX=p.position.x-player.x, toPersonZ=p.position.z-player.z;
        const ahead=toPersonX*vx+toPersonZ*vz;
        const lat=Math.abs(toPersonX*vz-toPersonZ*vx);
        if(ahead>-0.5 && ahead<13 && lat<3.2) threatened=true;
      }
      if(threatened) {
        p.panic=Math.max(p.panic, state.carHorn ? 1.8 : 1.1);
        p.pause=0;
        if((px*dx+pz*dz)*p.direction>0) p.direction*=-1;
      }
    }

    if(!driving && street && (state?.scale||1)>=2.0 && distance<4.5*Math.min(3.5,(state.scale||1)*0.65)) {
      p.panic=Math.max(p.panic, 1.4);
      p.pause=0;
      if((px*dx+pz*dz)*p.direction>0) p.direction*=-1;
    }

    if(p.panic>0) {
      p.cadence=12;
      p.moving=true;
      p.progress+=p.direction*p.speed*2.05*dt/p.route.length;
      if(p.progress>=1 || p.progress<=0) {p.progress=clamp(p.progress,0,1);p.direction*=-1;}
      const [x,z]=sampleSegment(p.route.a,p.route.b,p.progress);
      p.position.set(x,p.halfHeight,z);face(p,dx*p.direction,dz*p.direction);
      return;
    }

    p.cadence=7;
    if(distance>4) p.alerted=false;
    if(!driving && distance<2.5&&!p.alerted) {
      p.alerted=true;p.pause=.7;
      if((px*dx+pz*dz)*p.direction>0) p.direction*=-1;
    }
    const forward=!driving && street?(px*dx+pz*dz)*p.direction/p.route.length:Infinity;
    const sideways=!driving && street?Math.abs(px*dz-pz*dx)/p.route.length:Infinity;
    const paused=p.pause>0 || forward>0&&forward<1.5&&sideways<.9;
    p.pause=Math.max(0,(p.pause||0)-dt);p.moving=!paused;
    if(!paused) p.progress+=p.direction*p.speed*dt/p.route.length;
    if(p.progress>=1 || p.progress<=0) {p.progress=clamp(p.progress,0,1);p.direction*=-1;}
    const [x,z]=sampleSegment(p.route.a,p.route.b,p.progress);
    p.position.set(x,p.halfHeight,z);face(p,paused&&street?px:dx*p.direction,paused&&street?pz:dz*p.direction);
  }
  function returnWalk(p,dt) {
    let distance=p.speed*dt;
    while(distance>0 && p.returnPath.points.length) {
      const [x,z]=p.returnPath.points[0],dx=x-p.position.x,dz=z-p.position.z,length=Math.hypot(dx,dz),step=Math.min(length,distance);
      if(length>.00001) {p.position.x+=dx/length*step;p.position.z+=dz/length*step;face(p,dx,dz);}
      distance-=step;
      if(length<=step+.00001) p.returnPath.points.shift();else break;
    }
    p.moving=true;
    if(!p.returnPath.points.length) {p.progress=p.returnPath.progress;p.mode='walk';p.cooldown=Math.max(p.cooldown,1.2);}
  }
  function advance(dt,state) {
    time+=dt;
    for(const p of people) {
      p.previous.copy(p.position);p.cooldown=Math.max(0,p.cooldown-dt);p.rehitCooldown=Math.max(0,p.rehitCooldown-dt);p.retry=Math.max(0,p.retry-dt);
      if(p.mode==='walk') walk(p,dt,state);
      else if(p.mode==='return') returnWalk(p,dt);
      if(!p.body) p.velocity.subVectors(p.position,p.previous).multiplyScalar(dt>0?1/dt:0);
      if(p.mode==='fall') {
        p.fallTime+=dt;
        if(p.ragdoll) p.ragdoll.step(dt);
        if(p.escape) {
          const dx=p.escape[0]-p.position.x,dz=p.escape[1]-p.position.z,length=Math.hypot(dx,dz);
          if(length<.03) p.escape=null;
          else if(p.ragdoll) p.ragdoll.setHorizontalVelocity(dx/length*1.6,dz/length*1.6);
          else p.body.setLinvel({x:dx/length*1.6,y:p.body.linvel().y,z:dz/length*1.6},true);
        }
      } else if(p.mode==='getup') {
        p.getup=Math.min(1,p.getup+dt/.95);const t=p.getup*p.getup*(3-2*p.getup);
        nextRotation.copy(p.restRotation).slerp(p.standRotation,t);
        axis.copy(up).applyQuaternion(nextRotation);
        nextPosition.copy(p.restPosition).lerp(p.standPosition,t);
        nextPosition.y=Math.max(nextPosition.y,p.groundY+p.radius+(p.halfHeight-p.radius)*Math.abs(axis.y)+.015);
        if(world.intersectionWithShape(nextPosition,nextRotation,p.shape,fixedOnly,undefined,p.collider,p.body,staticFilter)) {
          p.mode='fall';p.retry=1;p.settled=0;p.ragdollRest=null;p.body.setBodyType(RAPIER.RigidBodyType.Dynamic,true);
        } else {p.body.setNextKinematicTranslation(nextPosition);p.body.setNextKinematicRotation(nextRotation);}
      }
    }
  }
  function beforeStep(dt,player) {
    if(disposed||!physics||!player?.body||!(dt>0&&dt<=.05)) {pending=null;return;}
    if(player.state?.mode==='drive') {
      pending=null;
      for(const p of people) p.contact=false;
      advance(dt,player.state);fixedSteps++;
      return;
    }
    attachPlayer(player);
    const start=new THREE.Vector3().copy(player.body.translation());
    pending={body:player.body,character:player.state.character,dt,start,velocity:new THREE.Vector3().copy(player.body.linvel())};
    // Initial overlap after a reset/spawn is not an impact, even if debug code sets a large velocity.
    for(const p of people) if(!p.contact && playerShape.intersectsShape(start,identity,p.shape,p.position,p.rotation)) p.contact=true;
    advance(dt,player.state);fixedSteps++;
  }
  function spawnFallBody(p, pos, vel, angvel, hitLocalPoint = null, hitOrigin = null) {
    const rag=ragdolls?.spawn({
      position:pos,
      rotation:p.rotation,
      velocity:vel,
      angvel,
      scale:p.appearance.height/1.8,
      width:p.appearance.width,
      collisionGroups:NPC_GROUPS,
      hitLocalPoint,
      hitOrigin,
    });
    if(rag) {
      p.ragdoll=rag;p.ragdollPose=rag.samplePose();p.ragdollRest=null;
      p.body=rag.torso;p.collider=rag.torsoCollider;
      for(const h of rag.handles) handles.add(h);
      return;
    }
    p.ragdoll=null;p.ragdollPose=null;p.ragdollRest=null;
    p.body=world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(pos.x,pos.y,pos.z)
      .setRotation(p.rotation).setCcdEnabled(true).setLinearDamping(.30).setAngularDamping(1.05));
    p.collider=world.createCollider(RAPIER.ColliderDesc.capsule(p.halfHeight-p.radius,p.radius).setMass(p.mass)
      .setFriction(.85).setRestitution(.08).setCollisionGroups(NPC_GROUPS),p.body);
    handles.add(p.collider.handle);
    p.body.setLinvel(vel,true);
    p.body.setAngvel(angvel,true);
  }
  function impact(p,speed,hit,relativeVelocity,playerScale=1) {
    const movingVelocity=p.velocity.clone();direction.copy(relativeVelocity).normalize();
    normal.copy(hit.normal1);direction.multiplyScalar(.8).addScaledVector(normal,.2).normalize();
    const scaleBoost=playerScale>1.05?Math.min(2.2,Math.pow(playerScale,0.4)):1;
    const transfer=Math.min(24*scaleBoost,speed*.58*scaleBoost)*clamp(75/p.mass,.8,1.15);
    movement.copy(direction).multiplyScalar(transfer).addScaledVector(movingVelocity,.2);
    movement.y=clamp(movement.y+Math.min(7.5*scaleBoost,speed*.15*scaleBoost),-24,12*scaleBoost);
    const spin=Math.min(10,.4+speed*.23),side=clamp(hit.witness1.x*.8,-1,1);
    const ang={x:direction.z*spin+.3,z:-direction.x*spin,y:side*spin*.35};
    spawnFallBody(p, p.position, movement, ang, hit.witness1, null);
    p.velocity.copy(movement);p.mode='fall';p.fallTime=0;p.impact=speed;p.settled=0;p.contact=true;p.escape=null;p.moving=false;hits++;
  }
  function vehicleImpact(p, sweep, hit) {
    const launch=computeVehicleLaunch(sweep, hit, p);
    const sx=p.position.x+launch.spawnOffset.x;
    const sy=Math.max(p.halfHeight, p.position.y+launch.spawnOffset.y);
    const sz=p.position.z+launch.spawnOffset.z;
    p.position.set(sx,sy,sz);
    spawnFallBody(p, p.position, launch.velocity, launch.angvel, hit.localHit, sweep.pos);
    p.velocity.set(launch.velocity.x,launch.velocity.y,launch.velocity.z);
    p.mode='fall';p.fallTime=0;p.impact=hit.speed;p.settled=0;p.contact=false;p.returnPath=null;p.escape=null;p.moving=false;
    p.panic=0;p.cadence=7;p.rehitCooldown=0.3;
    hits++;carHits++;
  }
  function checkVehicleImpacts(sweeps) {
    if(disposed||!physics||!sweeps?.length) return [];
    const results=[];
    for(const sweep of sweeps) {
      const dims=`${sweep.halfW},${sweep.halfH},${sweep.halfL}`;
      if(!cachedVehicleShape || cachedShapeDims!==dims) {
        cachedVehicleShape=new RAPIER.Cuboid(sweep.halfW,sweep.halfH,sweep.halfL);
        cachedShapeDims=dims;
      }
      for(const p of people) {
        if((p.mode==='walk'||p.mode==='return') && p.cooldown<=0) {
          const hit=detectVehicleHit(sweep, p, cachedVehicleShape);
          if(hit) {
            vehicleImpact(p, sweep, hit);
            results.push({carId:sweep.carId, speed:hit.speed, localX:hit.localHit.x, localZ:hit.localHit.z, isPatrol:false});
          }
        } else if(p.mode==='fall' && p.body && p.rehitCooldown<=0) {
          const hit=detectVehicleHit(sweep, p, cachedVehicleShape);
          if(hit && hit.speed>2.2) {
            const cur=p.body.linvel();
            const vy=Math.max(cur.y, 2.8+Math.min(4.2, hit.speed*0.25));
            const vx=cur.x+hit.worldNormal.x*2.4+sweep.vel.x*0.25;
            const vz=cur.z+hit.worldNormal.z*2.4+sweep.vel.z*0.25;
            if(p.ragdoll) {
              p.ragdoll.bump(hit.worldNormal.x*2.4+sweep.vel.x*0.25, vy, hit.worldNormal.z*2.4+sweep.vel.z*0.25);
            } else {
              p.body.setLinvel({x:vx,y:vy,z:vz},true);
            }
            p.velocity.set(vx,vy,vz);
            p.settled=0;p.rehitCooldown=0.28;p.impact=Math.max(p.impact||0, hit.speed);
            results.push({carId:sweep.carId, speed:hit.speed*0.6, localX:hit.localHit.x, localZ:hit.localHit.z, isPatrol:false, rehit:true});
          }
        }
      }
    }
    return results;
  }
  function escapePoint(p) {
    let closest=null,best=Infinity;
    const clearance=p.halfHeight+.12;
    for(const o of obstacles) {
      const ring0=o.footprint||o.points; if(!ring0?.length) continue;
      let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
      for(const pt of ring0) { if(pt[0]<minX) minX=pt[0]; if(pt[0]>maxX) maxX=pt[0]; if(pt[1]<minZ) minZ=pt[1]; if(pt[1]>maxZ) maxZ=pt[1]; }
      const range=Math.min(best,40)+clearance;
      if(p.position.x<minX-range || p.position.x>maxX+range || p.position.z<minZ-range || p.position.z>maxZ+range) continue;
      for(const ring of [ring0,...(o.holes||[])].filter(Boolean)) for(let i=0;i<ring.length;i++) {
        const a=ring[i],b=ring[(i+1)%ring.length],length=Math.hypot(b[0]-a[0],b[1]-a[1]);if(!length) continue;
        const t=clamp(((p.position.x-a[0])*(b[0]-a[0])+(p.position.z-a[1])*(b[1]-a[1]))/length**2,0,1);
        for(const side of [-1,1]) {
          const point=sampleSegment(a,b,t,side*clearance),distance=Math.hypot(point[0]-p.position.x,point[1]-p.position.z);
          if(distance<best && groundClear(point,obstacles,clearance-.01)) {closest=point;best=distance;}
        }
      }
    }
    return closest;
  }
  function startRecovery(p,support) {
    p.retry=2;
    const groundY=p.position.y-support.timeOfImpact,start=[p.position.x,p.position.z];
    // A low roof or water edge is left under gravity; recovery never teleports through a footprint.
    // Turning an entire capsule upright needs room for its length, not only its standing radius.
    if(groundY>.15 || !groundClear(start,obstacles,p.halfHeight+.05)) {p.escape=escapePoint(p);return;}
    const path=findReturnPath(start,p.route,obstacles,p.radius+.04);if(!path) return;
    const target=path.points[0],heading=Math.atan2(target[0]-p.position.x,target[1]-p.position.z);
    nextRotation.setFromAxisAngle(up,heading);nextPosition.set(p.position.x,groundY+p.halfHeight+.015,p.position.z);
    if(world.intersectionWithShape(nextPosition,nextRotation,p.shape,fixedOnly,undefined,p.collider,p.body,staticFilter)) return;
    p.returnPath=path;p.heading=heading;p.groundY=groundY;p.restPosition=p.position.clone();p.restRotation=p.rotation.clone();
    p.standPosition=nextPosition.clone();p.standRotation=nextRotation.clone();p.mode='getup';p.getup=0;p.escape=null;
    if(p.ragdoll) {
      p.ragdollRest=p.ragdoll.clonePose();
      removeBody(p);
      p.body=world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased()
        .setTranslation(p.restPosition.x,p.restPosition.y,p.restPosition.z)
        .setRotation(p.restRotation));
      p.collider=world.createCollider(RAPIER.ColliderDesc.capsule(p.halfHeight-p.radius,p.radius).setMass(p.mass)
        .setFriction(.85).setRestitution(.08).setCollisionGroups(NPC_GROUPS),p.body);
      handles.add(p.collider.handle);
    } else {
      p.body.setLinvel(zero,true);p.body.setAngvel(zero,true);p.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased,true);
    }
  }
  function afterStep(dt,player) {
    if(disposed||!physics) return;
    let searched=false;
    for(const p of people) if(p.body) {
      p.position.copy(p.body.translation());p.rotation.copy(p.body.rotation());p.velocity.copy(p.body.linvel());
      if(p.ragdoll) p.ragdollPose=p.ragdoll.samplePose();
      if(p.mode==='getup'&&p.getup>=1) {removeBody(p);p.ragdollRest=null;p.mode='return';p.cooldown=1.5;p.position.y=p.halfHeight;p.velocity.set(0,0,0);p.inWater=false;}
      else if(p.mode==='fall') {
        if(splashes && waterAreas.length) {
          const wet = p.position.y < 0.72 && !groundClear([p.position.x, p.position.z], waterAreas);
          if(wet && !p.inWater) {
            splashes.emitPlunge({x:p.position.x,z:p.position.z,speed:Math.max(4,p.velocity.length()),vx:p.velocity.x,vy:p.velocity.y,vz:p.velocity.z,radius:0.55});
          }
          p.inWater = wet;
        }
        const angular=p.body.angvel();
        const resting=(p.velocity.length()<.65 && Math.hypot(angular.x,angular.y,angular.z)<1) || (p.ragdoll && p.fallTime>2.3);
        p.settled=resting?p.settled+dt:0;
        if(!searched && p.settled>.35 && p.fallTime>.75 && p.retry<=0 && !p.escape) {
          const support=world.castRayAndGetNormal(new RAPIER.Ray(p.position,{x:0,y:-1,z:0}),p.halfHeight+.2,true,fixedOnly,undefined,p.collider,p.body,staticFilter);
          if(support?.normal.y>.65) {startRecovery(p,support);searched=true;}
        }
      }
    }
    const step=pending;pending=null;
    if(!step||player?.body!==step.body||player.state.character!==step.character||Math.abs(dt-step.dt)>1e-7) return;
    if(player.state?.mode==='drive') return;
    const end=player.body.translation();movement.subVectors(end,step.start);
    const distance=movement.length(),endVelocity=player.body.linvel();
    const possible=Math.max(step.velocity.length(),Math.hypot(endVelocity.x,endVelocity.y,endVelocity.z))*dt*1.5+.15;
    const valid=Number.isFinite(distance)&&distance<=possible;
    const velocity=movement.clone().multiplyScalar(1/dt);
    for(const p of people) {
      if(valid && distance>.002 && !p.contact && p.cooldown<=0 && (p.mode==='walk'||p.mode==='return')) {
        // The broad phase includes the whole swept AABB, not just the end-of-frame neighbourhood.
        const reach=p.radius+(playerShape.radius||.43),vertical=p.halfHeight+(player.state.halfHeight||1.05);
        if(p.position.x>=Math.min(step.start.x,end.x)-reach && p.position.x<=Math.max(step.start.x,end.x)+reach &&
           p.position.z>=Math.min(step.start.z,end.z)-reach && p.position.z<=Math.max(step.start.z,end.z)+reach &&
           p.position.y>=Math.min(step.start.y,end.y)-vertical && p.position.y<=Math.max(step.start.y,end.y)+vertical) {
          const hit=playerShape.castShape(step.start,identity,velocity,p.shape,p.previous,identity,p.velocity,0,dt,true);
          if(hit) {
            relative.copy(velocity).sub(p.velocity);normal.copy(hit.normal1);
            const approach=relative.dot(normal);
            incoming.copy(step.velocity).sub(p.velocity);
            // Preserve incoming energy only along actual contact motion; a wall cannot transmit a phantom hit.
            const speed=Math.max(approach,Math.min(incoming.dot(normal),approach*2+2));
            if(approach>1 && speed>1.2) impact(p,speed,hit,relative,player.state.scale||1);
          }
        }
      }
      p.contact=p.contact && !!playerShape.contactShape(end,identity,p.shape,p.position,p.rotation,.18);
    }
  }
  function relocate(index, spec) {
    if(disposed) return false;
    const p=people[index];
    if(!p || p.mode!=='walk' || p.body || p.ragdoll) return false;
    relocations++;
    const prevStyle=p.appearance.style;
    const appearance=personAppearance(random, p.id + relocations * 24);
    appearance.style=prevStyle;
    const halfHeight=appearance.height/2, radius=.29*appearance.width*appearance.height/1.8;
    p.appearance=appearance; p.halfHeight=halfHeight; p.radius=radius;
    p.mass=55+appearance.width*appearance.build*23;
    if(physics) p.shape=new RAPIER.Capsule(halfHeight-radius,radius);
    p.route=spec.route; p.progress=spec.progress; p.direction=spec.direction; p.speed=spec.speed; p.phase=spec.phase;
    const [x,z]=sampleSegment(p.route.a,p.route.b,p.progress);
    const heading=Math.atan2((p.route.b[0]-p.route.a[0])*p.direction,(p.route.b[1]-p.route.a[1])*p.direction);
    p.heading=heading;
    p.position.set(x,halfHeight,z); p.previous.copy(p.position);
    p.rotation.setFromAxisAngle(up,heading); p.velocity.set(0,0,0);
    p.moving=false; p.cooldown=0.5; p.rehitCooldown=0; p.panic=0; p.pause=0; p.alerted=false;
    p.cadence=7; p.contact=false; p.inWater=false;
    model.syncColors?.(index);
    return true;
  }
  function slots() {return people.map(p=>({id:p.id,x:p.position.x,z:p.position.z,mode:p.mode,hasBody:Boolean(p.body||p.ragdoll)}));}
  function update(dt,state) {if(disposed) return;if(!physics) advance(dt,state);model.render(time);}
  function positions() {return people.filter(p=>p.position.y-p.halfHeight<2).map(p=>[p.position.x,p.position.z]);}
  function snapshot() {return people.map(p=>({id:p.id,mode:p.mode,ragdoll:Boolean(p.ragdoll),position:p.position.toArray(),rotation:p.rotation.toArray(),velocity:p.velocity.toArray(),
    halfHeight:p.halfHeight,radius:p.radius,progress:p.progress,appearance:{...p.appearance},impact:p.impact||0,bodyHandle:p.body?.handle??null,colliderHandle:p.collider?.handle??null}));}
  function metrics() {return {npcPhysics:physics,npcFixedSteps:fixedSteps,npcHits:hits,npcCarHits:carHits,npcRelocations:relocations,npcBodies:people.filter(p=>p.body||p.ragdoll).length,npcRagdolls:people.filter(p=>p.ragdoll).length,npcFalling:people.filter(p=>p.mode==='fall').length,
    npcRecovering:people.filter(p=>p.mode==='getup'||p.mode==='return').length,npcDraws:model.draws,npcTriangles:model.triangles};}
  function dispose() {if(disposed) return;disposed=true;pending=null;for(const p of people) removeBody(p);releasePlayer();model.dispose();}
  return {beforeStep,afterStep,checkVehicleImpacts,resetPlayer,relocate,slots,update,positions,snapshot,metrics,dispose,isNpcCollider:collider=>handles.has(collider.handle)};
}
