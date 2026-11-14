import * as THREE from 'three';
import { groundClear, sampleSegment, segmentDistance, intersection } from './routes.js';
import { createPeopleModel, personAppearance } from './people-model.js';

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
  const detour=24;
  const local=obstacles.filter(o=>{
    const ring=o.footprint||o.points;if(!ring?.length) return false;
    const xs=ring.map(p=>p[0]),zs=ring.map(p=>p[1]);
    return Math.max(...xs)>=Math.min(start[0],target[0])-detour-margin && Math.min(...xs)<=Math.max(start[0],target[0])+detour+margin &&
      Math.max(...zs)>=Math.min(start[1],target[1])-detour-margin && Math.min(...zs)<=Math.max(start[1],target[1])+detour+margin;
  });
  if(clearLine(start,target,local,margin)) return {points:[target],progress};
  if(!groundClear(start,local,margin)||Math.hypot(target[0]-start[0],target[1]-start[1])>64) return null;
  const open=[{x:0,z:0,point:start,cost:0,score:0,parent:null}], best=new Map([['0,0',0]]);
  // shortcut: detours beyond 24 m may remain unrecovered; expand the bounded search if longer walls are common.
  const minX=Math.min(0,target[0]-start[0])-detour,maxX=Math.max(0,target[0]-start[0])+detour;
  const minZ=Math.min(0,target[1]-start[1])-detour,maxZ=Math.max(0,target[1]-start[1])+detour;
  for(let visited=0;open.length && visited<1200;visited++) {
    let at=0;for(let i=1;i<open.length;i++) if(open[i].score<open[at].score) at=i;
    const current=open.splice(at,1)[0];
    if(Math.hypot(current.point[0]-target[0],current.point[1]-target[1])<1.5 && clearLine(current.point,target,local,margin)) {
      const points=[target];for(let n=current;n.parent;n=n.parent) points.unshift(n.point);
      return {points,progress};
    }
    for(let dx=-1;dx<=1;dx++) for(let dz=-1;dz<=1;dz++) {
      if(!dx&&!dz) continue;
      const x=current.x+dx,z=current.z+dz,key=`${x},${z}`,cost=current.cost+Math.hypot(dx,dz);
      if(x<minX||x>maxX||z<minZ||z>maxZ||cost>=(best.get(key)??Infinity)) continue;
      const point=[start[0]+x,start[1]+z];
      if(!clearLine(current.point,point,local,margin)) continue;
      best.set(key,cost);open.push({x,z,point,cost,score:cost+Math.hypot(point[0]-target[0],point[1]-target[1]),parent:current});
    }
  }
  return null;
}

export function createPeople({group,pedestrians,obstacles=[],world,RAPIER}) {
  const physics=!!(world&&RAPIER), handles=new Set();
  let seed=48021,time=0,hits=0,disposed=false,pending=null,playerRef=null,playerGroups=null,playerShape=null,fixedSteps=0;
  const random=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296);
  const people=pedestrians.slice(0,MAX_PEOPLE).map((p,index)=>{
    const appearance=personAppearance(random,index),[x,z]=sampleSegment(p.route.a,p.route.b,p.progress);
    const halfHeight=appearance.height/2,radius=.29*appearance.width*appearance.height/1.8;
    const heading=Math.atan2((p.route.b[0]-p.route.a[0])*p.direction,(p.route.b[1]-p.route.a[1])*p.direction);
    return {...p,id:index,appearance,halfHeight,radius,mass:55+appearance.width*appearance.build*23,
      position:new THREE.Vector3(x,halfHeight,z),previous:new THREE.Vector3(x,halfHeight,z),rotation:new THREE.Quaternion().setFromAxisAngle(up,heading),
      velocity:new THREE.Vector3(),shape:physics?new RAPIER.Capsule(halfHeight-radius,radius):null,
      heading,mode:'walk',moving:false,body:null,collider:null,cooldown:0,contact:false,fallTime:0,getup:0,retry:0};
  });
  const model=createPeopleModel(group,people);
  const movement=new THREE.Vector3(),relative=new THREE.Vector3(),incoming=new THREE.Vector3(),direction=new THREE.Vector3(),normal=new THREE.Vector3();
  const nextPosition=new THREE.Vector3(),nextRotation=new THREE.Quaternion(),axis=new THREE.Vector3();
  const staticFilter=c=>!handles.has(c.handle) && c.handle!==playerRef?.collider?.handle && !c.isSensor();
  const fixedOnly=physics?RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC|RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC|RAPIER.QueryFilterFlags.EXCLUDE_SENSORS:0;

  function releasePlayer() {
    if(playerRef?.collider?.isValid()) playerRef.collider.setCollisionGroups(playerGroups);
    playerRef=null;playerGroups=null;playerShape=null;
  }
  function resetPlayer() {pending=null;for(const p of people) p.contact=false;}
  function attachPlayer(player) {
    if(playerRef?.body===player.body && playerRef?.collider===player.collider) return;
    releasePlayer();resetPlayer();playerRef=player;
    if(player.collider) {
      playerGroups=player.collider.collisionGroups();
      player.collider.setCollisionGroups((playerGroups&PLAYER_MASK)>>>0);
      playerShape=player.collider.shape;
    } else {
      const radius=player.state.character==='boxer'?.43:.35;
      playerShape=new RAPIER.Capsule((player.state.halfHeight||1.05)-radius,radius);
    }
  }
  function removeBody(p) {
    if(!p.body) return;
    handles.delete(p.collider.handle);world.removeRigidBody(p.body);p.body=null;p.collider=null;
  }
  function face(p,x,z) {if(Math.hypot(x,z)>.0001) p.heading=Math.atan2(x,z);p.rotation.setFromAxisAngle(up,p.heading);}
  function walk(p,dt,state) {
    const player=state?.position;
    const street=player && player.y-(state.halfHeight||1.05)<1.8 && player.y+(state.halfHeight||1.05)>0;
    const dx=p.route.b[0]-p.route.a[0],dz=p.route.b[1]-p.route.a[1];
    const px=street?player.x-p.position.x:Infinity,pz=street?player.z-p.position.z:Infinity;
    const distance=street?Math.hypot(px,pz):Infinity;
    if(distance>4) p.alerted=false;
    if(distance<2.5&&!p.alerted) {
      p.alerted=true;p.pause=.7;
      if((px*dx+pz*dz)*p.direction>0) p.direction*=-1;
    }
    const forward=street?(px*dx+pz*dz)*p.direction/p.route.length:Infinity;
    const sideways=street?Math.abs(px*dz-pz*dx)/p.route.length:Infinity;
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
      p.previous.copy(p.position);p.cooldown=Math.max(0,p.cooldown-dt);p.retry=Math.max(0,p.retry-dt);
      if(p.mode==='walk') walk(p,dt,state);
      else if(p.mode==='return') returnWalk(p,dt);
      if(!p.body) p.velocity.subVectors(p.position,p.previous).multiplyScalar(dt>0?1/dt:0);
      if(p.mode==='fall') {
        p.fallTime+=dt;
        if(p.escape) {
          const dx=p.escape[0]-p.position.x,dz=p.escape[1]-p.position.z,length=Math.hypot(dx,dz);
          if(length<.03) p.escape=null;
          else p.body.setLinvel({x:dx/length*1.6,y:p.body.linvel().y,z:dz/length*1.6},true);
        }
      } else if(p.mode==='getup') {
        p.getup=Math.min(1,p.getup+dt/.95);const t=p.getup*p.getup*(3-2*p.getup);
        nextRotation.copy(p.restRotation).slerp(p.standRotation,t);
        axis.copy(up).applyQuaternion(nextRotation);
        nextPosition.copy(p.restPosition).lerp(p.standPosition,t);
        nextPosition.y=Math.max(nextPosition.y,p.groundY+p.radius+(p.halfHeight-p.radius)*Math.abs(axis.y)+.015);
        if(world.intersectionWithShape(nextPosition,nextRotation,p.shape,fixedOnly,undefined,p.collider,p.body,staticFilter)) {
          p.mode='fall';p.retry=1;p.settled=0;p.body.setBodyType(RAPIER.RigidBodyType.Dynamic,true);
        } else {p.body.setNextKinematicTranslation(nextPosition);p.body.setNextKinematicRotation(nextRotation);}
      }
    }
  }
  function beforeStep(dt,player) {
    if(disposed||!physics||!player?.body||!(dt>0&&dt<=.05)) {pending=null;return;}
    attachPlayer(player);
    const start=new THREE.Vector3().copy(player.body.translation());
    pending={body:player.body,character:player.state.character,dt,start,velocity:new THREE.Vector3().copy(player.body.linvel())};
    // Initial overlap after a reset/spawn is not an impact, even if debug code sets a large velocity.
    for(const p of people) if(!p.contact && playerShape.intersectsShape(start,identity,p.shape,p.position,p.rotation)) p.contact=true;
    advance(dt,player.state);fixedSteps++;
  }
  function impact(p,speed,hit,relativeVelocity) {
    const movingVelocity=p.velocity.clone();direction.copy(relativeVelocity).normalize();
    normal.copy(hit.normal1);direction.multiplyScalar(.8).addScaledVector(normal,.2).normalize();
    const transfer=Math.min(24,speed*.58)*clamp(75/p.mass,.8,1.15);
    movement.copy(direction).multiplyScalar(transfer).addScaledVector(movingVelocity,.2);
    movement.y=clamp(movement.y+Math.min(7.5,speed*.15),-24,12);
    p.body=world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(p.position.x,p.position.y,p.position.z)
      .setRotation(p.rotation).setCcdEnabled(true).setLinearDamping(.32).setAngularDamping(1.2));
    p.collider=world.createCollider(RAPIER.ColliderDesc.capsule(p.halfHeight-p.radius,p.radius).setMass(p.mass)
      .setFriction(.85).setRestitution(.08).setCollisionGroups(NPC_GROUPS),p.body);
    handles.add(p.collider.handle);p.body.setLinvel(movement,true);
    const spin=Math.min(10,.4+speed*.23),side=clamp(hit.witness1.x*.8,-1,1);
    p.body.setAngvel({x:direction.z*spin+.3,z:-direction.x*spin,y:side*spin*.35},true);
    p.velocity.copy(movement);p.mode='fall';p.fallTime=0;p.impact=speed;p.settled=0;p.contact=true;p.escape=null;p.moving=false;hits++;
  }
  function escapePoint(p) {
    let closest=null,best=Infinity;
    const clearance=p.halfHeight+.12;
    for(const o of obstacles) {
      for(const ring of [o.footprint||o.points,...(o.holes||[])].filter(Boolean)) for(let i=0;i<ring.length;i++) {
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
    p.body.setLinvel(zero,true);p.body.setAngvel(zero,true);p.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased,true);
  }
  function afterStep(dt,player) {
    if(disposed||!physics) return;
    let searched=false;
    for(const p of people) if(p.body) {
      p.position.copy(p.body.translation());p.rotation.copy(p.body.rotation());p.velocity.copy(p.body.linvel());
      if(p.mode==='getup'&&p.getup>=1) {removeBody(p);p.mode='return';p.cooldown=1.5;p.position.y=p.halfHeight;p.velocity.set(0,0,0);}
      else if(p.mode==='fall') {
        const angular=p.body.angvel();
        const resting=p.velocity.length()<.65 && Math.hypot(angular.x,angular.y,angular.z)<1;
        p.settled=resting?p.settled+dt:0;
        if(!searched && p.settled>.35 && p.fallTime>.75 && p.retry<=0 && !p.escape) {
          const support=world.castRayAndGetNormal(new RAPIER.Ray(p.position,{x:0,y:-1,z:0}),p.halfHeight+.2,true,fixedOnly,undefined,p.collider,p.body,staticFilter);
          if(support?.normal.y>.65) {startRecovery(p,support);searched=true;}
        }
      }
    }
    const step=pending;pending=null;
    if(!step||player?.body!==step.body||player.state.character!==step.character||Math.abs(dt-step.dt)>1e-7) return;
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
            if(approach>1 && speed>1.2) impact(p,speed,hit,relative);
          }
        }
      }
      p.contact=p.contact && !!playerShape.contactShape(end,identity,p.shape,p.position,p.rotation,.18);
    }
  }
  function update(dt,state) {if(disposed) return;if(!physics) advance(dt,state);model.render(time);}
  function positions() {return people.filter(p=>p.position.y-p.halfHeight<2).map(p=>[p.position.x,p.position.z]);}
  function snapshot() {return people.map(p=>({id:p.id,mode:p.mode,position:p.position.toArray(),rotation:p.rotation.toArray(),velocity:p.velocity.toArray(),
    halfHeight:p.halfHeight,radius:p.radius,progress:p.progress,appearance:{...p.appearance},impact:p.impact||0,bodyHandle:p.body?.handle??null,colliderHandle:p.collider?.handle??null}));}
  function metrics() {return {npcPhysics:physics,npcFixedSteps:fixedSteps,npcHits:hits,npcBodies:handles.size,npcFalling:people.filter(p=>p.mode==='fall').length,
    npcRecovering:people.filter(p=>p.mode==='getup'||p.mode==='return').length,npcDraws:model.draws,npcTriangles:model.triangles};}
  function dispose() {if(disposed) return;disposed=true;pending=null;for(const p of people) removeBody(p);releasePlayer();model.dispose();}
  return {beforeStep,afterStep,resetPlayer,update,positions,snapshot,metrics,dispose,isNpcCollider:collider=>handles.has(collider.handle)};
}
