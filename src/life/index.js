import * as THREE from 'three';
import { groundClear, sampleSegment, safeSegments, intersection, segmentDistance, trafficLinks, trafficPoint, advanceTraffic, trafficStep, createWalkRouteIndex, createTrafficIndex } from './routes.js';
import { createPeople, detectVehicleHit, computeVehicleLaunch } from './people.js';
import { personAppearance } from './people-model.js';
import {
  createParkedCars,
  canGiantRepelCars,
  GIANT_CAR_CONTACT_MARGIN,
  CARJACK_YANK_TIME,
  PAINT_PALETTE,
  buildCarChassisGeometry,
  buildCarGlassGeometry,
  buildCarInteriorAndTrimGeometry,
  buildCarWheelGeometry,
} from './parked-cars.js';
import { CAR_STYLES } from './car-model.js';
import { createDrivers } from './drivers.js';
import { createDeer } from './deer.js';

const TRAFFIC_COLOR_HEX = PAINT_PALETTE;
const MAX_TRAFFIC_CARS = 24;
const CAR_SPAWN_RADIUS = 310;
const CAR_DESPAWN_RADIUS = 365;
const CAR_EDGE_REBALANCE_RADIUS = 285;
const MIN_CAR_PLAYER_DIST = 82;
const MIN_CAR_GAP = 34;
const EMPTY_CAR_GAP = 68;
const MAX_PEDESTRIANS = 24;
const SPAWN_RADIUS = 200;
const DESPAWN_RADIUS = 235;
const EDGE_REBALANCE_RADIUS = 175;
const MIN_PLAYER_DIST = 28;
const MIN_PED_GAP = 14;
const EMPTY_SECTOR_GAP = 55;
const FLOCK_SIZE = 14;

export function createLife({scene, city, world, RAPIER, input = null, onMessage = () => {}, onOpenLocker = null}) {
  const physics=!!(world&&RAPIER);
  const group=new THREE.Group(); group.name='Ambient life'; scene.add(group);
  const obstacles=[...(city.buildings||[]),...(city.waterAreas||[])];
  const spawn=city.spawn || new THREE.Vector3();
  let seed=190734; const random=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296);
  const geometries=[], materials=[];
  const mat=(color)=>{const m=new THREE.MeshStandardMaterial({color,roughness:.82}); materials.push(m); return m;};
  const skin=mat('#d7a17d'), dark=mat('#343b40'), white=mat('#e9e3d4'), grey=mat('#7a8388'), wing=mat('#535e67'), metal=mat('#bbb7a8');
  const glass=new THREE.MeshStandardMaterial({side:THREE.DoubleSide,color:'#7395a6',roughness:.14,metalness:.22,transparent:true,opacity:.58,depthWrite:false}); materials.push(glass);
  const carTrimMat=new THREE.MeshStandardMaterial({color:'#ffffff',vertexColors:true,roughness:.72,metalness:.12}); materials.push(carTrimMat);
  const carWheelMat=new THREE.MeshStandardMaterial({color:'#ffffff',vertexColors:true,roughness:.68,metalness:.22}); materials.push(carWheelMat);
  const driverTintMat=new THREE.MeshStandardMaterial({color:'#ffffff',roughness:.84}); materials.push(driverTintMat);
  const clothing=['#55766d','#b26d59','#4d6179','#bd9c69','#8b7485','#7e8760'].map(mat);
  const carPaint=new THREE.MeshStandardMaterial({roughness:.36,metalness:.24}); materials.push(carPaint);
  const trafficChassisGeo=CAR_STYLES.map(style=>buildCarChassisGeometry({style,includeFrontDoors:true}));
  const trafficGlassGeo=CAR_STYLES.map(style=>buildCarGlassGeometry(style,true));
  const trafficInteriorGeo=buildCarInteriorAndTrimGeometry();
  const trafficWheelGeo=buildCarWheelGeometry();
  const sphere=new THREE.SphereGeometry(1,10,7), box=new THREE.BoxGeometry(1,1,1), cone=new THREE.ConeGeometry(1,1,6), limb=new THREE.CylinderGeometry(.65,1,1,7);
  geometries.push(sphere,box,cone,limb,...trafficChassisGeo,...trafficGlassGeo,trafficInteriorGeo,trafficWheelGeo);
  const dummy=new THREE.Object3D();
  function batch(geo,material,count,name) {
    if(!count) return null;
    const m=new THREE.InstancedMesh(geo,material,count); m.name=name; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled=false; m.castShadow=true; group.add(m); return m;
  }
  function put(mesh,i,x,y,z,sx,sy,sz,ry=0,rx=0,rz=0) {
    if(!mesh) return;
    dummy.position.set(x,y,z); dummy.rotation.set(rx,ry,rz); dummy.scale.set(sx,sy,sz); dummy.updateMatrix(); mesh.setMatrixAt(i,dummy.matrix);
  }
  function finish(mesh) { if(mesh) mesh.instanceMatrix.needsUpdate=true; }
  const near=([x,z])=>Math.hypot(x-spawn.x,z-spawn.z);
  // Reject remote geometry first; buildings and water outside this radius cannot affect local placements.
  const localObstacles=obstacles.filter(o=>{const r=o.footprint||o.points; if(!r?.length) return false; const xs=r.map(p=>p[0]),zs=r.map(p=>p[1]); return Math.min(...xs)<spawn.x+700 && Math.max(...xs)>spawn.x-700 && Math.min(...zs)<spawn.z+700 && Math.max(...zs)>spawn.z-700;});
  function routes(lines,kind) {
    const candidates=[];
    for(const line of lines||[]) {
      if(kind==='car' && ((line.width||7)<5 || ['footway','path','pedestrian','steps','cycleway'].includes(line.type||line.highway))) continue;
      for(let i=1;i<(line.points||[]).length;i++) {
        const a=line.points[i-1],b=line.points[i];
        if(Math.min(near(a),near(b))>500 && near([(a[0]+b[0])/2,(a[1]+b[1])/2])>500) continue;
        const len=Math.hypot(b[0]-a[0],b[1]-a[1]); if(len<8) continue;
        const offsets=kind==='path'?[0]:kind==='walk'?[-((line.width||7)/2+1),((line.width||7)/2+1)]:[-(line.width||7)*.25,(line.width||7)*.25];
        for(const offset of offsets) for(const [p,q] of safeSegments(a,b,offset,localObstacles,kind==='car'?1.05:.5)) {
          const length=Math.hypot(q[0]-p[0],q[1]-p[1]);
          if(length<8 || near(p)>650 || near(q)>650) continue;
          candidates.push({a:p,b:q,length, line, index:i, distance:near([(p[0]+q[0])/2,(p[1]+q[1])/2]), direction:offset<0?1:-1});
        }
      }
    }
    return candidates.sort((a,b)=>a.distance-b.distance);
  }
  const walkIndex=createWalkRouteIndex({roads:city.roads,paths:city.paths,obstacles});
  let walking=walkIndex.routesNear(spawn.x,spawn.z,260).sort((a,b)=>a.distance-b.distance);
  if(!walking.length && walkIndex.segmentCount>0) {
    walking=walkIndex.routesNear(spawn.x,spawn.z,1200).sort((a,b)=>a.distance-b.distance);
  }
  const trafficIndex=createTrafficIndex({roads:city.roads,obstacles});
  const streamingTraffic=trafficIndex.segmentCount>16;
  const roadRoutes=streamingTraffic?[]:routes(city.roads,'car').slice(0,180);
  const links=streamingTraffic?trafficIndex.links:trafficLinks(roadRoutes,localObstacles);
  const signalRoutes=streamingTraffic?trafficIndex.routesNear(spawn.x,spawn.z,500):roadRoutes;
  const pedestrians=[];
  const placedPoints=[];
  const usedInitialRoutes=new Set();
  let walkSeed=739103; const walkRandom=()=>((walkSeed=(walkSeed*1664525+1013904223)>>>0)/4294967296);
  function addInitialPedestrian(route, minGap) {
    if(pedestrians.length>=MAX_PEDESTRIANS || usedInitialRoutes.has(route)) return false;
    const mid=sampleSegment(route.a,route.b,.5);
    if(!mid) return false;
    if(minGap>0 && placedPoints.some(([px,pz])=>Math.hypot(px-mid[0],pz-mid[1])<minGap)) return false;
    const progress=.15+random()*.7;
    const pt=sampleSegment(route.a,route.b,progress) || mid;
    usedInitialRoutes.add(route);
    placedPoints.push(pt);
    pedestrians.push({route,progress, direction:random()<.5?-1:1, speed:.8+random()*.55, phase:random()*6.28, color:pedestrians.length%clothing.length});
    return true;
  }
  function shuffleWith(arr) {
    const copy=[...arr];
    for(let i=copy.length-1;i>0;i--) {
      const j=Math.floor(walkRandom()*(i+1));
      const tmp=copy[i]; copy[i]=copy[j]; copy[j]=tmp;
    }
    return copy;
  }
  if(walking.length) {
    addInitialPedestrian(walking[0], 0);
    const closePool=shuffleWith(walking.slice(1).filter(r=>r.distance<=110));
    const widePool=shuffleWith(walking.slice(1).filter(r=>r.distance>110));
    for(const r of closePool) {
      if(pedestrians.length>=8) break;
      addInitialPedestrian(r, 14);
    }
    for(const r of widePool) addInitialPedestrian(r, 18);
    for(const r of [...closePool,...widePool]) addInitialPedestrian(r, 10);
    for(const r of walking) addInitialPedestrian(r, 0);
  }
  const offRoad=(p)=>(city.roads||[]).every(road=>road.points.every((a,i)=>
    i===0 || segmentDistance(p,road.points[i-1],a)>(road.width||7)/2+3.8));
  // Leave room for the whole flock beside the path.
  let feeder=null;
  for(const route of walking) {
    for(const t of [.5,.25,.75]) for(const side of [-1,1]) {
      const p=sampleSegment(route.a,route.b,t,side*2.8);
      if(p && groundClear(p,localObstacles,4.3) && offRoad(p)) {feeder=p; break;}
    }
    if(feeder) break;
  }
  function flockBirds([cx,cz]) {
    return Array.from({length:FLOCK_SIZE},(_,i)=>{
      const angle=i*2.399, radius=.8+Math.sqrt(i)*.7;
      return {x:cx+Math.cos(angle)*radius,z:cz+Math.sin(angle)*radius,phase:random()*6.28,angle:random()*6.28,flight:0};
    });
  }
  const homeFlock={point:feeder,birds:feeder?flockBirds(feeder):[],grain:0};
  const patrolFlock={point:null,birds:[],grain:0};
  const flocks=[homeFlock,patrolFlock];
  const patrolPlace={kind:'patrol-pigeons',label:'Бабуся з голубами',point:null};
  const people=createPeople({group,pedestrians,obstacles,waterAreas:city.waterAreas||[],splashes:city.splashes||null,world,RAPIER});
  const parkedCars=createParkedCars({group,scene,city,world,RAPIER,input,onMessage});
  const drivers=createDrivers({scene,obstacles,waterAreas:city.waterAreas||[],splashes:city.splashes||null,world,RAPIER});
  const deer=createDeer({group,city,world,RAPIER,onMessage});
  const birdCapacity=homeFlock.birds.length+FLOCK_SIZE;
  const grainMesh=batch(sphere,mat('#d5b96f'),birdCapacity*2,'Scattered grain');
  const birdBody=batch(sphere,grey,birdCapacity,'Pigeon bodies'), birdHead=batch(sphere,grey,birdCapacity,'Pigeon heads'), birdWings=batch(sphere,wing,birdCapacity*2,'Pigeon wings'), birdTail=batch(cone,wing,birdCapacity,'Pigeon tails'), birdBeak=batch(cone,dark,birdCapacity,'Pigeon beaks');
  function setBirdCount(count) {
    birdBody.count=birdHead.count=birdBeak.count=birdTail.count=count;
    birdWings.count=grainMesh.count=count*2;
  }
  const parcelLockers=city.parcelLockers||[];
  const cellGlowMat=new THREE.MeshStandardMaterial({color:'#ffae24',emissive:'#ff7b00',emissiveIntensity:0.95,roughness:0.35});
  materials.push(cellGlowMat);
  const lockerCellMesh=batch(box,cellGlowMat,parcelLockers.length,'Poshtomat cell 12');
  const beamGeo=new THREE.CylinderGeometry(0.34,1.45,1,16,8,true);
  beamGeo.translate(0,0.5,0);
  const beamPos=beamGeo.getAttribute('position');
  const beamColors=new Float32Array(beamPos.count*4);
  for(let v=0;v<beamPos.count;v++) {
    const y=THREE.MathUtils.clamp(beamPos.getY(v),0,1);
    const fade=Math.pow(1-y,1.65);
    beamColors[v*4]=1.0;
    beamColors[v*4+1]=THREE.MathUtils.lerp(0.24,0.78,y*0.7);
    beamColors[v*4+2]=THREE.MathUtils.lerp(0.14,0.36,y*0.7);
    beamColors[v*4+3]=0.58*fade;
  }
  beamGeo.setAttribute('color',new THREE.BufferAttribute(beamColors,4));
  geometries.push(beamGeo);
  const beamMat=new THREE.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false,side:THREE.DoubleSide});
  materials.push(beamMat);
  const lockerBeamMesh=batch(beamGeo,beamMat,parcelLockers.length,'Poshtomat sky beam');
  if(lockerBeamMesh) { lockerBeamMesh.castShadow=false; lockerBeamMesh.receiveShadow=false; lockerBeamMesh.renderOrder=2; }
  let lockerSignTex=null;
  const lockerSigns=[];
  if(parcelLockers.length) {
    const canvas=typeof document!=='undefined' ? document.createElement('canvas') : null;
    const ctx=canvas?.getContext?.('2d');
    if(ctx) {
      canvas.width=512; canvas.height=384;
      const cx=256, cy=146, R=114;
      ctx.beginPath();
      // Top arrow (pointing up, short vertical stem)
      ctx.moveTo(cx,cy-R); ctx.lineTo(cx+0.44*R,cy-0.56*R); ctx.lineTo(cx+0.175*R,cy-0.56*R);
      ctx.lineTo(cx+0.175*R,cy-0.16*R); ctx.lineTo(cx-0.175*R,cy-0.16*R); ctx.lineTo(cx-0.175*R,cy-0.56*R);
      ctx.lineTo(cx-0.44*R,cy-0.56*R); ctx.closePath();
      // Bottom arrow (pointing down, short vertical stem)
      ctx.moveTo(cx,cy+R); ctx.lineTo(cx+0.44*R,cy+0.56*R); ctx.lineTo(cx+0.175*R,cy+0.56*R);
      ctx.lineTo(cx+0.175*R,cy+0.16*R); ctx.lineTo(cx-0.175*R,cy+0.16*R); ctx.lineTo(cx-0.175*R,cy+0.56*R);
      ctx.lineTo(cx-0.44*R,cy+0.56*R); ctx.closePath();
      // Left & right triangles (forming negative-space "Н" in the middle)
      ctx.moveTo(cx-R,cy); ctx.lineTo(cx-0.56*R,cy-0.44*R); ctx.lineTo(cx-0.56*R,cy+0.44*R); ctx.closePath();
      ctx.moveTo(cx+R,cy); ctx.lineTo(cx+0.56*R,cy-0.44*R); ctx.lineTo(cx+0.56*R,cy+0.44*R); ctx.closePath();
      ctx.lineJoin='round'; ctx.lineWidth=18; ctx.strokeStyle='#ffffff'; ctx.stroke();
      ctx.fillStyle='#eb1f27'; ctx.fill();
      // Crisp label pill below the Nova Poshta symbol
      ctx.beginPath(); ctx.roundRect(78,286,356,64,14);
      ctx.fillStyle='rgba(255,255,255,0.96)'; ctx.fill();
      ctx.lineWidth=5; ctx.strokeStyle='#eb1f27'; ctx.stroke();
      ctx.fillStyle='#eb1f27'; ctx.font='800 36px "Avenir Next","Segoe UI",Arial,sans-serif';
      ctx.textAlign='center'; ctx.textBaseline='middle';
      ctx.fillText('ПОШТОМАТ',256,319);
      lockerSignTex=new THREE.CanvasTexture(canvas);
      lockerSignTex.colorSpace=THREE.SRGBColorSpace;
    } else {
      lockerSignTex=new THREE.DataTexture(new Uint8Array([235,31,39,255]),1,1,THREE.RGBAFormat);
      lockerSignTex.needsUpdate=true;
    }
    const signMat=new THREE.SpriteMaterial({map:lockerSignTex,transparent:true,depthWrite:false});
    materials.push(signMat);
    const markerGroup=new THREE.Group();
    markerGroup.name='Poshtomat markers';
    group.add(markerGroup);
    for(const lk of parcelLockers) {
      const sp=new THREE.Sprite(signMat);
      sp.position.set(lk.x-lk.nx*0.32,5.2,lk.z-lk.nz*0.32);
      sp.scale.set(4.4,3.3,1);
      sp.renderOrder=3;
      markerGroup.add(sp);
      lockerSigns.push(sp);
    }
  }
  const TORUS_SCATTER=0.75, TORUS_CONVERGE=0.55, TORUS_HOLD=10.0, TORUS_RETURN=1.1;
  const TORUS_TOTAL=TORUS_SCATTER+TORUS_CONVERGE+TORUS_HOLD+TORUS_RETURN;
  let torusElapsed=0, torusCooldown=0, torusFlock=null;
  const upAxis=new THREE.Vector3(0,1,0);
  const cars=[];
  let carRelocations=0;
  let cachedTrafficCenter=null, cachedTrafficRoutes=[];
  let carSpawnTimer=0.4+Math.random()*0.6, carFillTimer=1.6+Math.random()*1.8;
  function createTrafficBody(x,z,q) {
    if(!physics) return {body:null,collider:null};
    const body=world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased()
      .setTranslation(x,0.63,z).setRotation({x:q.x,y:q.y,z:q.z,w:q.w}).setCcdEnabled(true));
    const collider=world.createCollider(RAPIER.ColliderDesc.cuboid(0.88,0.61,1.90).setFriction(0.55).setRestitution(0.08),body);
    return {body,collider};
  }
  function trafficSpeedForRoute(route, rand) {
    const t=route?.roadType || route?.line?.type || route?.line?.highway || 'residential';
    if(t==='trunk' || t==='primary' || t==='secondary') return 8.0+rand()*3.5;
    if(t==='tertiary' || t.endsWith('_link')) return 6.6+rand()*2.6;
    return 5.2+rand()*2.3;
  }
  function getLocalTrafficRoutes(px,pz) {
    if(!cachedTrafficCenter || Math.hypot(px-cachedTrafficCenter[0],pz-cachedTrafficCenter[1])>22) {
      cachedTrafficCenter=[px,pz];
      cachedTrafficRoutes=trafficIndex.routesNear(px,pz,CAR_SPAWN_RADIUS+20)
        .filter(r=>r.length>=2*r.trim+6 && links.has(r));
    }
    return cachedTrafficRoutes;
  }
  function pickTrafficRoute(routesList, px, pz, parkedSnaps, {minPlayerDist=MIN_CAR_PLAYER_DIST, preferEmpty=false, excludeCar=null}={}) {
    if(!routesList.length) return null;
    const sampleCount=Math.min(80,routesList.length);
    const step=routesList.length<=sampleCount?1:Math.max(1,Math.floor(routesList.length/sampleCount));
    const start=Math.floor(Math.random()*routesList.length);
    const tiers=[[],[],[],[]];
    for(let k=0;k<sampleCount;k++) {
      const idx=(start+k*step+Math.floor(Math.random()*step))%routesList.length;
      const r=routesList[idx];
      if(r.length<2*r.trim+6) continue;
      const position=r.trim+(r.length-2*r.trim)*(0.15+Math.random()*0.7);
      const pt=sampleSegment(r.a,r.b,r.direction>0?position/r.length:1-position/r.length);
      if(!pt) continue;
      const playerDist=Math.hypot(pt[0]-px,pt[1]-pz);
      if(playerDist>CAR_SPAWN_RADIUS) continue;
      let tooCloseToParked=false;
      for(const p of parkedSnaps) {
        if(Math.hypot(pt[0]-p.position[0],pt[1]-p.position[2])<7) {tooCloseToParked=true; break;}
      }
      if(tooCloseToParked) continue;
      let nearestCar=Infinity;
      for(const c of cars) {
        if(!c.active || c===excludeCar) continue;
        const d=Math.hypot(pt[0]-c.x,pt[1]-c.z);
        if(d<nearestCar) nearestCar=d;
      }
      const entry={route:r,position,pt};
      if(playerDist>=minPlayerDist && nearestCar>=EMPTY_CAR_GAP) {
        if(!preferEmpty || playerDist<=260) tiers[0].push(entry);
      } else if(!preferEmpty) {
        if(playerDist>=minPlayerDist && nearestCar>=48) tiers[1].push(entry);
        else if(playerDist>=minPlayerDist && nearestCar>=MIN_CAR_GAP) tiers[2].push(entry);
        else if(playerDist>=Math.min(minPlayerDist,35) && nearestCar>=22) tiers[3].push(entry);
      }
    }
    for(const tier of tiers) {
      if(tier.length) return tier[Math.floor(Math.random()*tier.length)];
    }
    return null;
  }

  if(streamingTraffic) {
    const initialRoutes=getLocalTrafficRoutes(spawn.x,spawn.z);
    const initialParked=parkedCars.snapshot().filter(p=>p.mode!=='sinking' && p.mode!=='sunken');
    for(let i=0;i<MAX_TRAFFIC_CARS;i++) {
      const style=i%CAR_STYLES.length;
      const color=Math.floor(Math.random()*TRAFFIC_COLOR_HEX.length);
      const driver=personAppearance(Math.random,i+Math.floor(Math.random()*10000));
      const pick=pickTrafficRoute(initialRoutes,spawn.x,spawn.z,initialParked,{minPlayerDist:25,preferEmpty:false});
      if(pick) {
        const r=pick.route;
        const ux=(r.b[0]-r.a[0])/r.length*r.direction, uz=(r.b[1]-r.a[1])/r.length*r.direction;
        const angle=Math.atan2(ux,uz), q=new THREE.Quaternion().setFromAxisAngle(upAxis,angle);
        const {body,collider}=createTrafficBody(pick.pt[0],pick.pt[1],q);
        cars.push({id:i,route:r,position:pick.position,turn:null,speed:trafficSpeedForRoute(r,Math.random),style,color,
          driver,wheelSpin:0,active:true,stuckTime:0,respawnAt:0,
          x:pick.pt[0],z:pick.pt[1],angle,preX:pick.pt[0],preZ:pick.pt[1],preAngle:angle,preQuat:q.clone(),quat:q.clone(),
          velX:0,velZ:0,angVelY:0,lastSpeed:0,pos2:[pick.pt[0],pick.pt[1]],body,collider});
      } else {
        const q=new THREE.Quaternion();
        cars.push({id:i,route:initialRoutes[0]||null,position:0,turn:null,speed:6,style,color,
          driver,wheelSpin:0,active:false,stuckTime:0,respawnAt:0,
          x:0,z:-20,angle:0,preX:0,preZ:-20,preAngle:0,preQuat:q.clone(),quat:q.clone(),
          velX:0,velZ:0,angVelY:0,lastSpeed:0,pos2:[0,-20],body:null,collider:null});
      }
    }
  } else {
    for(const route of roadRoutes) {
      if(cars.length>=14 || route.length<18 || !links.has(route)) continue;
      const position=route.trim+(route.length-2*route.trim)*(.2+random()*.55), point=sampleSegment(route.a,route.b,route.direction>0?position/route.length:1-position/route.length);
      if(cars.some(c=>{const p=trafficPoint(c); return Math.hypot(p[0]-point[0],p[1]-point[1])<8;})) continue;
      const ux=(route.b[0]-route.a[0])/route.length*route.direction, uz=(route.b[1]-route.a[1])/route.length*route.direction;
      const angle=Math.atan2(ux,uz), q=new THREE.Quaternion().setFromAxisAngle(upAxis,angle);
      const {body,collider}=createTrafficBody(point[0],point[1],q);
      cars.push({id:cars.length,route,position,speed:5+random()*2,style:cars.length%CAR_STYLES.length,color:cars.length%TRAFFIC_COLOR_HEX.length,
        driver:personAppearance(random,cars.length+41),wheelSpin:0,
        active:true,stuckTime:0,respawnAt:0,x:point[0],z:point[1],angle,preX:point[0],preZ:point[1],preAngle:angle,preQuat:q.clone(),quat:q.clone(),
        velX:0,velZ:0,angVelY:0,lastSpeed:0,pos2:[point[0],point[1]],body,collider});
    }
  }
  const styleCounts=CAR_STYLES.map((_,i)=>cars.filter(c=>c.style===i).length);
  const carBody=trafficChassisGeo.map((g,i)=>batch(g,carPaint,styleCounts[i],'Car bodies'));
  const carInterior=batch(trafficInteriorGeo,carTrimMat,cars.length,'Car interiors');
  const carCab=trafficGlassGeo.map((g,i)=>batch(g,glass,styleCounts[i],'Car windows'));
  for(const mesh of carCab) if(mesh) mesh.castShadow=false;
  const carWheels=batch(trafficWheelGeo,carWheelMat,cars.length*4,'Car wheels');
  const carLights=batch(box,white,cars.length*4,'Headlights');
  const carDriverTorso=batch(limb,driverTintMat,cars.length,'Traffic driver torsos');
  const carDriverHead=batch(sphere,driverTintMat,cars.length,'Traffic driver heads');
  const carDriverHair=batch(sphere,driverTintMat,cars.length,'Traffic driver hair');
  const tintTmp=new THREE.Color();
  const styleSlots=CAR_STYLES.map(()=>0);
  cars.forEach((car,i)=>{
    car.slot=styleSlots[car.style]++;
    carBody[car.style]?.setColorAt(car.slot,tintTmp.set(TRAFFIC_COLOR_HEX[car.color]));
    carDriverTorso?.setColorAt(i,tintTmp.set(car.driver.shirt));
    carDriverHead?.setColorAt(i,tintTmp.set(car.driver.skin));
    carDriverHair?.setColorAt(i,tintTmp.set(car.driver.hairColor));
    for(let s=0;s<2;s++) {
      carLights?.setColorAt(i*4+s,tintTmp.set('#fff6d6'));
      carLights?.setColorAt(i*4+2+s,tintTmp.set('#cf2922'));
    }
  });
  [...carBody,carDriverTorso,carDriverHead,carDriverHair,carLights].forEach(m=>{if(m?.instanceColor) m.instanceColor.needsUpdate=true;});
  // shortcut: lane crossings and a shared two-axis cycle approximate OSM junctions; use mapped signal phases for real traffic rules.
  for(const r of signalRoutes) r.crossings=[];
  for(let i=0;i<signalRoutes.length;i++) {
    const r=signalRoutes[i];
    const rMinX=Math.min(r.a[0],r.b[0]), rMaxX=Math.max(r.a[0],r.b[0]);
    const rMinZ=Math.min(r.a[1],r.b[1]), rMaxZ=Math.max(r.a[1],r.b[1]);
    for(let j=0;j<signalRoutes.length;j++) {
      if(j===i) continue;
      const s=signalRoutes[j];
      if(r.line===s.line) continue;
      if(Math.max(s.a[0],s.b[0])<rMinX || Math.min(s.a[0],s.b[0])>rMaxX ||
         Math.max(s.a[1],s.b[1])<rMinZ || Math.min(s.a[1],s.b[1])>rMaxZ) continue;
      const t=intersection(r.a,r.b,s.a,s.b);
      if(t!==null) r.crossings.push({at:t*r.length,axis:Math.abs(r.b[0]-r.a[0])>Math.abs(r.b[1]-r.a[1])?0:1});
    }
  }
  const signals=[];
  for(const r of signalRoutes) {
    for(const crossing of r.crossings) {
      const at=r.direction>0?crossing.at:r.length-crossing.at;
      if(signals.some(s=>s.route===r && Math.abs(s.at-at)<8)) continue;
      for(const distance of [5,7,9,11]) {
        const along=at-distance;
        if(along<0) continue;
        const point=sampleSegment(r.a,r.b,r.direction>0?along/r.length:1-along/r.length,-r.direction*((r.line.width||7)/4+.8));
        if(!groundClear(point,localObstacles,.3) || signalRoutes.some(s=>segmentDistance(point,s.line.points[s.index-1],s.line.points[s.index])<(s.line.width||7)/2+.3)) continue;
        signals.push({route:r,at,point,axis:crossing.axis}); break;
      }
    }
  }
  const signalPosts=batch(box,dark,signals.length,'Traffic signal posts'), signalHousings=batch(box,dark,signals.length,'Traffic signal housings');
  const signalRed=batch(sphere,white,signals.length,'Traffic signal red'), signalGreen=batch(sphere,white,signals.length,'Traffic signal green');
  const signalColor=new THREE.Color();
  signals.forEach((signal,i)=>{
    const [x,z]=signal.point, r=signal.route;
    const angle=Math.atan2((r.a[0]-r.b[0])*r.direction,(r.a[1]-r.b[1])*r.direction);
    const lx=x+Math.sin(angle)*.17, lz=z+Math.cos(angle)*.17;
    put(signalPosts,i,x,1.25,z,.12,2.5,.12); put(signalHousings,i,x,2.55,z,.4,.85,.3,angle);
    put(signalRed,i,lx,2.77,lz,.14,.14,.09,angle); put(signalGreen,i,lx,2.34,lz,.14,.14,.09,angle);
  });
  [signalPosts,signalHousings,signalRed,signalGreen].forEach(finish);
  function part(parent,geo,material,pos,scale,rot=0) { const m=new THREE.Mesh(geo,material); m.position.set(...pos);m.scale.set(...scale);m.rotation.y=rot; m.castShadow=true;parent.add(m);return m; }
  function buildFeeder(flock, roadside=false) {
    const feederGroup=new THREE.Group();
    feederGroup.name=roadside?'Grandma with pigeons':'Pigeon feeder';
    group.add(feederGroup);
    flock.group=feederGroup;
    const shirt=clothing[roadside?4:1];
    part(feederGroup,limb,shirt,[0,1.17,0],[.31,.7,.2]); part(feederGroup,sphere,skin,[0,1.66,0],[.16,.2,.15]);
    if(roadside) {
      part(feederGroup,sphere,clothing[1],[0,1.69,-.07],[.174,.218,.155]);
      part(feederGroup,sphere,clothing[1],[0,1.52,.12],[.085,.069,.068]);
      part(feederGroup,limb,shirt,[0,.62,0],[.31,.63,.24]);
    } else part(feederGroup,sphere,white,[0,1.81,-.04],[.17,.09,.15]);
    for(const s of [-1,1]) {
      part(feederGroup,limb,dark,[s*.12,.46,0],[.1,.82,.1]);
      part(feederGroup,sphere,dark,[s*.12,.07,.055],[.1,.07,.16]);
      part(feederGroup,sphere,dark,[s*.055,1.68,.14],[.018,.022,.014]);
    }
    const bagArm=part(feederGroup,limb,shirt,[-.29,1.14,.02],[.075,.5,.075]); bagArm.rotation.z=-.16;
    part(feederGroup,sphere,skin,[-.33,.87,.04],[.065,.075,.065]);
    part(feederGroup,box,white,[-.36,.68,.08],[.26,.32,.14]);
    part(feederGroup,box,dark,[-.36,.86,.08],[.14,.035,.04]);
    const feedingArm=new THREE.Group(); feedingArm.position.set(.25,1.42,.02); feederGroup.add(feedingArm);
    flock.arm=feedingArm;
    const sleeve=part(feedingArm,limb,shirt,[.08,-.2,.12],[.075,.46,.075]); sleeve.rotation.set(-.5,0,.35);
    part(feedingArm,sphere,skin,[.16,-.39,.23],[.075,.07,.08]);
  }
  if(feeder) {
    buildFeeder(homeFlock);
    homeFlock.group.position.set(feeder[0],0,feeder[1]);
  }
  buildFeeder(patrolFlock,true);
  patrolFlock.group.visible=false;
  const flockSpace=physics?new RAPIER.Cylinder(.9,4.3):null;
  const flockApproach=physics?new RAPIER.Ball(.45):null;
  const fixedOnly=physics?RAPIER.QueryFilterFlags.ONLY_FIXED|RAPIER.QueryFilterFlags.EXCLUDE_SENSORS:0;
  const flockCenter=new THREE.Vector3(), flockDirection=new THREE.Vector3(), upright=new THREE.Quaternion();
  let patrolSite=null;

  function findPatrolFlock(van,player) {
    const away=Math.atan2(player.z-van.z,player.x-van.x);
    const first=Math.floor(Math.random()*16), jitter=Math.random();
    let fallback=null, bestGap=12;
    for(const radius of [14,19,24,29,34]) for(let i=0;i<16;i++) {
      const angle=away+(((i+first)%16+jitter)/16-.5)*Math.PI;
      const x=player.x+Math.cos(angle)*radius, z=player.z+Math.sin(angle)*radius;
      const distance=Math.hypot(x-van.x,z-van.z);
      const homeGap=feeder?Math.hypot(x-feeder[0],z-feeder[1]):Infinity;
      if(distance<34 || distance>72 || homeGap<=bestGap) continue;
      const point=[x,z];
      if(!groundClear(point,obstacles,4.3) || !offRoad(point)) continue;
      // shortcut: check a straight escape path. Try walking detours if dense blocks need more coverage.
      if(physics && (world.intersectionWithShape(flockCenter.set(x,1,z),upright,flockSpace,fixedOnly) ||
        world.castShape(flockCenter, upright, flockDirection.set(player.x-x,0,player.z-z),flockApproach,0,1,true,fixedOnly))) continue;
      if(city.waterAreas?.length) {
        const [dry]=safeSegments([player.x,player.z],point,0,city.waterAreas,.5);
        if(!dry || Math.hypot(dry[1][0]-dry[0][0],dry[1][1]-dry[0][1])<radius-.01) continue;
      }
      if(homeGap>=20) return point;
      bestGap=homeGap; fallback=point;
    }
    return fallback;
  }

  function setPatrolFlock(point,player) {
    patrolFlock.point=patrolPlace.point=point;
    patrolFlock.birds=point?flockBirds(point):[];
    patrolFlock.grain=0;
    patrolFlock.group.visible=!!point;
    if(point) {
      const [x,z]=point, yaw=Math.atan2(x-player.x,z-player.z);
      patrolFlock.group.position.set(x+Math.sin(yaw)*1.8,0,z+Math.cos(yaw)*1.8);
      patrolFlock.group.rotation.y=yaw+Math.PI;
    } else setBirdCount(homeFlock.birds.length);
  }

  function syncPatrol(patrol, state) {
    if(patrol.phase==='off') {
      patrolSite=null;
      if(patrolFlock.point && torusFlock!==patrolFlock) setPatrolFlock(null);
      return;
    }
    const {x,z}=patrol.van, player=state.position;
    if(torusFlock===patrolFlock || (patrolSite?.x===x && patrolSite.z===z &&
      (patrolFlock.point || Math.hypot(player.x-patrolSite.playerX,player.z-patrolSite.playerZ)<12))) return;
    patrolSite={x,z,playerX:player.x,playerZ:player.z};
    setPatrolFlock(findPatrolFlock(patrol.van,player),player);
  }
  let balcony=null, benchCollider=null;
  const h12=(city.buildings||[]).find(b=>b.id==='way/336648844' && b.footprint?.length>16);
  if(h12) {
    const a=h12.footprint[15], c=h12.footprint[16], len=Math.hypot(c[0]-a[0],c[1]-a[1]);
    if(len>4) {
      let nx=-(c[1]-a[1])/len, nz=(c[0]-a[0])/len;
      const mx=(a[0]+c[0])/2, mz=(a[1]+c[1])/2;
      if(!groundClear([mx+nx*.4,mz+nz*.4],[h12])) { nx=-nx; nz=-nz; }
      if(near([mx+nx*2,mz+nz*2])<35) {
        const porchYaw=Math.atan2(nx,nz);
        const lx=1.45, lz=1.05;
        const bx=mx+lx*Math.cos(porchYaw)+lz*Math.sin(porchYaw);
        const bz=mz-lx*Math.sin(porchYaw)+lz*Math.cos(porchYaw);
        balcony={mid:[bx,bz],outside:[bx+nx*2,bz+nz*2],y:.96,yaw:porchYaw-.2,inPorch:true};
      }
    }
  }
  const buildings=(city.buildings||[]).filter(b=>b.priority===1 && b.height>=9 && b.footprint?.length>=3).sort((a,b)=>Math.hypot(a.center.x-spawn.x,a.center.z-spawn.z)-Math.hypot(b.center.x-spawn.x,b.center.z-spawn.z));
  if(!balcony) for(const b of buildings.slice(0,30)) {
    let best=null;
    for(let i=0;i<b.footprint.length;i++) {
      const a=b.footprint[i],c=b.footprint[(i+1)%b.footprint.length],len=Math.hypot(c[0]-a[0],c[1]-a[1]); if(len<4) continue;
      for(const sign of [-1,1]) {
        const mid=sampleSegment(a,c,.5,sign*.4), outside=sampleSegment(a,c,.5,sign*2);
        if(!groundClear(mid,[b]) || !groundClear(outside,localObstacles,.2)) continue;
        const dist=near(outside); if(!best || dist<best.dist) best={mid,outside,dist};
      }
    }
    if(best && (!balcony || best.dist<balcony.dist)) balcony={...best,y:Math.min(b.height-2.4,Math.max(3.1,Math.round((spawn.y-1.05)/3.1)*3.1-3.1))};
  }
  let grandma=null, wavingArm=null;
  if(balcony) {
    const g=new THREE.Group(); g.name='Grandma balcony'; group.add(g); g.position.set(balcony.mid[0],balcony.y,balcony.mid[1]);
    g.rotation.y=balcony.yaw ?? Math.atan2(balcony.outside[0]-balcony.mid[0],balcony.outside[1]-balcony.mid[1]);
    grandma=new THREE.Group(); g.add(grandma);
    if(balcony.inPorch) {
      const benchWood=mat('#916948');
      part(g,box,benchWood,[0,.42,0],[1.06,.05,.42]);
      part(g,box,benchWood,[0,.72,-.19],[1.06,.34,.045],0,-.14);
      for(const x of [-.45,.45]) {
        part(g,box,dark,[x,.21,0],[.055,.42,.38]);
        part(g,box,dark,[x,.57,-.02],[.05,.04,.38]);
      }
      if(world && RAPIER) {
        const hy=Math.sin(g.rotation.y/2), hw=Math.cos(g.rotation.y/2);
        benchCollider=world.createCollider(
          RAPIER.ColliderDesc.cuboid(.54,.44,.26)
            .setTranslation(balcony.mid[0],balcony.y+.44,balcony.mid[1])
            .setRotation({x:0,y:hy,z:0,w:hw}),
        );
      }
      grandma.position.set(0,0,.02);
      part(grandma,limb,clothing[4],[0,.76,-.02],[.29,.60,.18]);
      part(grandma,box,clothing[4],[0,.49,.10],[.34,.18,.38]);
      part(grandma,box,white,[0,.50,.23],[.32,.20,.16]);
      part(grandma,sphere,white,[0,1.22,-.05],[.19,.23,.16]);
      part(grandma,sphere,skin,[0,1.21,.06],[.14,.17,.11]);
      for(const s of [-1,1]) {
        part(grandma,sphere,dark,[s*.05,1.24,.161],[.016,.02,.012]);
        part(grandma,limb,dark,[s*.11,.20,.28],[.075,.40,.085]);
        part(grandma,box,dark,[s*.11,.035,.32],[.09,.07,.16]);
        const shawl=part(grandma,limb,white,[s*.15,.91,.11],[.07,.42,.035]); shawl.rotation.z=s*.55;
      }
      const leftArm=part(grandma,limb,clothing[4],[-.26,.76,.06],[.07,.42,.07]); leftArm.rotation.x=-.45;
      part(grandma,sphere,skin,[-.26,.58,.15],[.06,.065,.06]);
      wavingArm=new THREE.Group(); wavingArm.position.set(.25,1.00,0); grandma.add(wavingArm);
      const sleeve=part(wavingArm,limb,clothing[4],[.16,.11,.04],[.07,.40,.07]); sleeve.rotation.z=-1;
      part(wavingArm,sphere,skin,[.32,.22,.08],[.07,.08,.06]);
    } else {
      part(g,box,metal,[0,-.12,.65],[3,.22,1.5]); part(g,box,metal,[0,.9,1.35],[3,.06,.06]);
      for(const x of [-1.45,-.72,0,.72,1.45]) part(g,box,metal,[x,.45,1.35],[.045,.9,.045]);
      for(const x of [-1.45,1.45]) part(g,box,metal,[x,.9,.65],[.05,.05,1.4]);
      grandma.position.set(-.35,0,.75);
      part(grandma,limb,clothing[4],[0,1.12,0],[.29,.65,.18]); part(grandma,limb,clothing[4],[0,.63,0],[.34,.5,.22]);
      part(grandma,box,white,[0,.72,.2],[.36,.48,.025]);
      part(grandma,sphere,white,[0,1.62,-.035],[.19,.23,.16]); part(grandma,sphere,skin,[0,1.61,.08],[.14,.17,.11]);
      for(const s of [-1,1]) {
        part(grandma,sphere,dark,[s*.05,1.64,.181],[.016,.02,.012]);
        part(grandma,limb,dark,[s*.11,.2,0],[.075,.4,.085]);
        const shawl=part(grandma,limb,white,[s*.15,1.29,.13],[.07,.44,.035]); shawl.rotation.z=s*.55;
      }
      part(grandma,limb,clothing[4],[-.27,1.1,.03],[.07,.48,.07]);
      part(grandma,sphere,skin,[-.27,.85,.03],[.06,.065,.06]);
      wavingArm=new THREE.Group(); wavingArm.position.set(.25,1.37,0); grandma.add(wavingArm);
      const sleeve=part(wavingArm,limb,clothing[4],[.16,.11,.04],[.07,.4,.07]); sleeve.rotation.z=-1;
      part(wavingArm,sphere,skin,[.32,.22,.08],[.07,.08,.06]);
      part(g,box,white,[.75,1.75,.35],[.8,.65,.025],0);part(g,box,clothing[2],[1.24,1.68,.35],[.25,.48,.025]);
    }
  }
  function boxesOverlap2D(ax, az, aYaw, aHW, aHL, bx, bz, bYaw, bHW, bHL) {
    const dx = bx - ax, dz = bz - az;
    if (dx * dx + dz * dz > (aHL + bHL + 2) * (aHL + bHL + 2)) return false;
    const ac = Math.cos(aYaw), as = Math.sin(aYaw);
    const bc = Math.cos(bYaw), bs = Math.sin(bYaw);
    const axes = [[ac, -as], [as, ac], [bc, -bs], [bs, bc]];
    for (const [nx, nz] of axes) {
      const dist = Math.abs(dx * nx + dz * nz);
      const ra = Math.abs(aHW * (ac * nx - as * nz)) + Math.abs(aHL * (as * nx + ac * nz));
      const rb = Math.abs(bHW * (bc * nx - bs * nz)) + Math.abs(bHL * (bs * nx + bc * nz));
      if (dist > ra + rb) return false;
    }
    return true;
  }

  const lines=['Ой, а я думала, то знову пакет полетів!', 'Ви там обережно, білизна ще мокра!', 'Таксі дорожчає, а люди знаходять вихід.', 'Передавайте голубам: борг за насіння записаний!'];
  let cooldown=0,lastClose=false,time=0,physicsTime=0;
  let combinedSweeps=[];

  let streamTime=0;
  const otherCarsBuf=[];

  function stepTraffic(dt, state, syncPhysics, clockTime) {
    if(!(dt>0)) return;
    const player=state?.position;
    // shortcut: height above the flat street approximates player overlap; use ground geometry if roads gain elevation.
    const streetPlayer=player && state?.mode!=='drive' && Math.abs(player.y-1.05)<1.8 ? [player.x,player.z] : null;
    const pedestrianPositions=people.positions();
    const peds=streetPlayer?[...pedestrianPositions,streetPlayer]:pedestrianPositions;
    const parkedSnaps=parkedCars.snapshot().filter(p=>p.mode!=='sinking' && p.mode!=='sunken');
    const parkedPoints=parkedSnaps.map(p=>[p.position[0],p.position[2]]);
    const greenAxis=Math.floor(clockTime/7)%2;
    const activeCars=[];
    for(const car of cars) {
      if(!car.active) continue;
      car.pos2[0]=car.x; car.pos2[1]=car.z;
      activeCars.push(car);
    }
    for(const car of activeCars) {
      car.preX=car.x; car.preZ=car.z; car.preAngle=car.angle; car.preQuat.copy(car.quat);
      const r=car.route, direction=r.direction, current=trafficPoint(car);
      const target=car.turn ? car.turn.points[car.turn.index+1] : sampleSegment(r.a,r.b,direction>0?1:0);
      const length=Math.hypot(target[0]-current[0],target[1]-current[1]);
      let ux, uz;
      if(length>1e-3) {
        ux=(target[0]-current[0])/length;
        uz=(target[1]-current[1])/length;
      } else if(car.turn) {
        const pts=car.turn.points, idx=car.turn.index;
        const a=pts[idx], b=pts[Math.min(idx+1,pts.length-1)];
        const d=Math.hypot(b[0]-a[0],b[1]-a[1]);
        ux=d>1e-3?(b[0]-a[0])/d:Math.sin(car.angle);
        uz=d>1e-3?(b[1]-a[1])/d:Math.cos(car.angle);
      } else {
        ux=(r.b[0]-r.a[0])/r.length*direction;
        uz=(r.b[1]-r.a[1])/r.length*direction;
      }
      otherCarsBuf.length=0;
      for(const other of activeCars) if(other!==car) otherCarsBuf.push(other.pos2);
      for(const p of parkedPoints) otherCarsBuf.push(p);
      // Cars give way to people already crossing or about to step into their lane, and to parked/driven cars.
      let step=trafficStep(current,[ux,uz],car.speed*dt,otherCarsBuf,peds);
      let stoppedByLight=false;
      if(!car.turn && r.crossings?.length) for(const crossing of r.crossings) {
        const d=(direction>0?crossing.at:r.length-crossing.at)-car.position;
        if(d>=0 && d<6 && greenAxis!==crossing.axis) {
          step=Math.min(step,Math.max(0,d-3));
          stoppedByLight=true;
        }
      }
      advanceTraffic(car,step,links);
      const [nx,nz]=trafficPoint(car), angle=Math.atan2(ux,uz);
      car.velX=(nx-car.preX)/dt;
      car.velZ=(nz-car.preZ)/dt;
      const dAng=Math.atan2(Math.sin(angle-car.preAngle),Math.cos(angle-car.preAngle));
      car.angVelY=dAng/dt;
      car.lastSpeed=Math.hypot(car.velX,car.velZ);
      if(streamingTraffic) {
        if(car.lastSpeed<0.2 && !stoppedByLight) car.stuckTime=(car.stuckTime||0)+dt;
        else car.stuckTime=0;
      }
      car.x=nx; car.z=nz; car.angle=angle;
      car.pos2[0]=nx; car.pos2[1]=nz;
      car.quat.setFromAxisAngle(upAxis,angle);
      if(syncPhysics && car.body) {
        car.body.setNextKinematicTranslation({x:nx,y:0.63,z:nz});
        car.body.setNextKinematicRotation({x:car.quat.x,y:car.quat.y,z:car.quat.z,w:car.quat.w});
      }
    }
  }

  function activateTrafficSlot(car, pick) {
    if(!car || !pick) return false;
    const r=pick.route;
    const ux=(r.b[0]-r.a[0])/r.length*r.direction, uz=(r.b[1]-r.a[1])/r.length*r.direction;
    const angle=Math.atan2(ux,uz);
    car.route=r;
    car.position=pick.position;
    car.turn=null;
    car.speed=trafficSpeedForRoute(r,Math.random);
    car.color=Math.floor(Math.random()*TRAFFIC_COLOR_HEX.length);
    car.driver=personAppearance(Math.random,car.id+Math.floor(Math.random()*10000));
    car.active=true;
    car.stuckTime=0;
    car.respawnAt=0;
    car.x=pick.pt[0]; car.z=pick.pt[1]; car.angle=angle;
    car.pos2[0]=car.x; car.pos2[1]=car.z;
    car.quat.setFromAxisAngle(upAxis,angle);
    car.preX=car.x; car.preZ=car.z; car.preAngle=angle; car.preQuat.copy(car.quat);
    car.velX=0; car.velZ=0; car.angVelY=0; car.lastSpeed=0;
    if(physics) {
      if(car.body) {
        car.body.setTranslation({x:car.x,y:0.63,z:car.z},true);
        car.body.setRotation({x:car.quat.x,y:car.quat.y,z:car.quat.z,w:car.quat.w},true);
      } else {
        const created=createTrafficBody(car.x,car.z,car.quat);
        car.body=created.body;
        car.collider=created.collider;
      }
    }
    const bm=carBody[car.style];
    if(bm) {
      bm.setColorAt(car.slot,tintTmp.set(TRAFFIC_COLOR_HEX[car.color]));
      if(bm.instanceColor) bm.instanceColor.needsUpdate=true;
    }
    if(carDriverTorso) { carDriverTorso.setColorAt(car.id,tintTmp.set(car.driver.shirt)); if(carDriverTorso.instanceColor) carDriverTorso.instanceColor.needsUpdate=true; }
    if(carDriverHead) { carDriverHead.setColorAt(car.id,tintTmp.set(car.driver.skin)); if(carDriverHead.instanceColor) carDriverHead.instanceColor.needsUpdate=true; }
    if(carDriverHair) { carDriverHair.setColorAt(car.id,tintTmp.set(car.driver.hairColor)); if(carDriverHair.instanceColor) carDriverHair.instanceColor.needsUpdate=true; }
    carRelocations++;
    return true;
  }

  function streamTraffic(dt, state) {
    if(!streamingTraffic || !(dt>0) || !cars.length || !state?.position) return;
    const px=state.position.x, pz=state.position.z;
    if(!Number.isFinite(px) || !Number.isFinite(pz)) return;
    const localRoutes=getLocalTrafficRoutes(px,pz);
    let nearCount=0;
    const farActive=[], edgeActive=[], readyIdle=[];
    for(const car of cars) {
      if(!car.active) {
        if(streamTime>=(car.respawnAt||0)) readyIdle.push({car,d:Infinity});
        continue;
      }
      const d=Math.hypot(car.x-px,car.z-pz);
      if(d<=240) nearCount++;
      if(d>CAR_DESPAWN_RADIUS || (car.stuckTime>10 && d>75)) farActive.push({car,d});
      else if(d>CAR_EDGE_REBALANCE_RADIUS) edgeActive.push({car,d});
    }
    if(!localRoutes.length) {
      for(const {car} of farActive) {
        car.active=false;
        removeTrafficBody(car);
        car.respawnAt=streamTime+2;
      }
      return;
    }
    const parkedSnaps=parkedCars.snapshot().filter(p=>p.mode!=='sinking' && p.mode!=='sunken');
    farActive.sort((a,b)=>b.d-a.d);
    const relocateQueue=[...farActive,...readyIdle];
    if(relocateQueue.length) {
      if(nearCount<10) {
        const wave=Math.min(6,relocateQueue.length);
        let placed=0;
        for(let i=0;i<wave;i++) {
          const item=relocateQueue[i];
          const pick=pickTrafficRoute(localRoutes,px,pz,parkedSnaps,{minPlayerDist:MIN_CAR_PLAYER_DIST,preferEmpty:false,excludeCar:item.car})
            || pickTrafficRoute(localRoutes,px,pz,parkedSnaps,{minPlayerDist:38,preferEmpty:false,excludeCar:item.car});
          if(pick && activateTrafficSlot(item.car,pick)) {
            placed++;
          } else if(item.car.active) {
            item.car.active=false;
            removeTrafficBody(item.car);
            item.car.respawnAt=streamTime+2;
          }
        }
        carSpawnTimer=0.4+Math.random()*0.5;
        if(placed) return;
      }
      carSpawnTimer-=dt;
      if(carSpawnTimer<=0) {
        const item=relocateQueue[0];
        const pick=pickTrafficRoute(localRoutes,px,pz,parkedSnaps,{minPlayerDist:MIN_CAR_PLAYER_DIST,preferEmpty:false,excludeCar:item.car})
          || (nearCount<10 ? pickTrafficRoute(localRoutes,px,pz,parkedSnaps,{minPlayerDist:45,preferEmpty:false,excludeCar:item.car}) : null);
        if(pick) activateTrafficSlot(item.car,pick);
        else if(item.car.active) {
          item.car.active=false;
          removeTrafficBody(item.car);
          item.car.respawnAt=streamTime+3;
        }
        carSpawnTimer=0.45+Math.random()*0.55;
      }
      return;
    }
    if(edgeActive.length && nearCount<16) {
      carFillTimer-=dt;
      if(carFillTimer<=0) {
        edgeActive.sort((a,b)=>b.d-a.d);
        const item=edgeActive[0];
        const pick=pickTrafficRoute(localRoutes,px,pz,parkedSnaps,{minPlayerDist:MIN_CAR_PLAYER_DIST,preferEmpty:true,excludeCar:item.car});
        if(pick) activateTrafficSlot(item.car,pick);
        carFillTimer=1.6+Math.random()*1.8;
      }
    }
  }

  let cachedRouteCenter=null, cachedLocalRoutes=[];
  let spawnTimer=0.35+Math.random()*0.65, fillTimer=1.4+Math.random()*1.6;
  function getLocalRoutes(px,pz) {
    if(!cachedRouteCenter || Math.hypot(px-cachedRouteCenter[0],pz-cachedRouteCenter[1])>18) {
      cachedRouteCenter=[px,pz];
      cachedLocalRoutes=walkIndex.routesNear(px,pz,SPAWN_RADIUS+20);
    }
    return cachedLocalRoutes;
  }
  function pickEmptyLocationRoute(routesList, slots, px, pz, emptyOnly=false) {
    if(!routesList.length) return null;
    const sampleCount=Math.min(64,routesList.length);
    const step=routesList.length<=sampleCount?1:Math.max(1,Math.floor(routesList.length/sampleCount));
    const start=Math.floor(Math.random()*routesList.length);
    const tiers=[[],[],[],[],[]];
    for(let k=0;k<sampleCount;k++) {
      const idx=(start+k*step+Math.floor(Math.random()*step))%routesList.length;
      const r=routesList[idx];
      const progress=0.1+Math.random()*0.8;
      const pt=sampleSegment(r.a,r.b,progress);
      if(!pt) continue;
      const playerDist=Math.hypot(pt[0]-px,pt[1]-pz);
      if(playerDist>SPAWN_RADIUS) continue;
      let nearestPed=Infinity;
      for(const s of slots) {
        const d=Math.hypot(pt[0]-s.x,pt[1]-s.z);
        if(d<nearestPed) nearestPed=d;
      }
      const entry={route:r,progress,pt,playerDist,nearestPed};
      if(playerDist>=MIN_PLAYER_DIST && nearestPed>=EMPTY_SECTOR_GAP) {
        if(!emptyOnly || playerDist<=170) tiers[0].push(entry);
      } else if(!emptyOnly) {
        if(playerDist>=MIN_PLAYER_DIST && nearestPed>=28) tiers[1].push(entry);
        else if(playerDist>=MIN_PLAYER_DIST && nearestPed>=MIN_PED_GAP) tiers[2].push(entry);
        else if(playerDist>=14 && nearestPed>=MIN_PED_GAP) tiers[3].push(entry);
        else if(nearestPed>=8) tiers[4].push(entry);
      }
    }
    for(const tier of tiers) {
      if(tier.length) return tier[Math.floor(Math.random()*tier.length)];
    }
    return null;
  }
  function spawnOnRoute(index, pick, slots) {
    const ok=people.relocate(index,{
      route:pick.route,
      progress:pick.progress,
      direction:Math.random()<0.5?-1:1,
      speed:0.8+Math.random()*0.55,
      phase:Math.random()*6.28,
    });
    if(ok && slots[index]) {
      slots[index].x=pick.pt[0];
      slots[index].z=pick.pt[1];
    }
    return ok;
  }
  function streamPedestrians(dt, state) {
    if(!(dt>0) || !pedestrians.length || !state?.position) return;
    const px=state.position.x, pz=state.position.z;
    if(!Number.isFinite(px) || !Number.isFinite(pz)) return;
    const localRoutes=getLocalRoutes(px,pz);
    if(!localRoutes.length) return;
    const slots=people.slots();
    let nearCount=0;
    const farIdle=[], edgeIdle=[];
    for(const s of slots) {
      const d=Math.hypot(s.x-px,s.z-pz);
      if(d<=170) nearCount++;
      if(s.mode==='walk' && !s.hasBody) {
        if(d>DESPAWN_RADIUS) farIdle.push({index:s.id,d});
        else if(d>EDGE_REBALANCE_RADIUS) edgeIdle.push({index:s.id,d});
      }
    }
    if(farIdle.length) {
      farIdle.sort((a,b)=>b.d-a.d);
      if(nearCount<6) {
        const wave=Math.min(4,farIdle.length);
        let spawned=0;
        for(let i=0;i<wave;i++) {
          const pick=pickEmptyLocationRoute(localRoutes,slots,px,pz,false);
          if(!pick) break;
          if(spawnOnRoute(farIdle[i].index,pick,slots)) spawned++;
        }
        spawnTimer=0.25+Math.random()*0.55;
        if(spawned) return;
      }
      spawnTimer-=dt;
      if(spawnTimer<=0) {
        const pick=pickEmptyLocationRoute(localRoutes,slots,px,pz,false);
        if(pick) spawnOnRoute(farIdle[0].index,pick,slots);
        spawnTimer=0.25+Math.random()*0.75;
      }
      return;
    }
    if(edgeIdle.length) {
      fillTimer-=dt;
      if(fillTimer<=0) {
        edgeIdle.sort((a,b)=>b.d-a.d);
        const pick=pickEmptyLocationRoute(localRoutes,slots,px,pz,true);
        if(pick) spawnOnRoute(edgeIdle[0].index,pick,slots);
        fillTimer=1.4+Math.random()*1.6;
      }
    }
  }

  function update(dt,state,elapsed) {
    dt=Math.max(0,Math.min(Number.isFinite(dt)?dt:0,.1)); time=Number.isFinite(elapsed)?elapsed:time+dt; cooldown=Math.max(0,cooldown-dt);
    physicsTime=time;
    streamTime+=dt;
    const player=state?.position;
    if(grandma && player) {
      const dx=player.x-balcony.mid[0], dz=player.z-balcony.mid[1], dy=player.y-balcony.y-(balcony.inPorch?1.1:1.5);
      const close=Math.hypot(dx,dy,dz)<13 && dx*(balcony.outside[0]-balcony.mid[0])+dz*(balcony.outside[1]-balcony.mid[1])>(balcony.inPorch?-1.5:0);
      if(close && !lastClose && cooldown<=0) {onMessage(lines[Math.floor(random()*lines.length)]);cooldown=18;}
      lastClose=close; grandma.rotation.z=(close?(balcony.inPorch?.06:.12):.02)*Math.sin(time*(close?4:1.5));
      wavingArm.rotation.z=close?.45*Math.sin(time*5):-.35;
    }
    streamPedestrians(dt,state);
    streamTraffic(dt,state);
    people.update(dt,state);
    parkedCars.update(dt,state,time);
    drivers.update(time);
    deer.update(dt,state,time,[...cars.filter(c=>c.active),...parkedCars.snapshot().filter(p=>p.mode!=='sinking'&&p.mode!=='sunken')]);
    const activeSweeps=parkedCars.sweeps();
    const driving=state?.mode==='drive' && player;
    const honking=driving && state?.carHorn;
    parcelLockers.forEach((lk,k)=>{
      const jitter=Math.sin(time*42+k*2.1)*0.022;
      const ajar=0.14+Math.sin(time*27+k)*0.05;
      put(lockerCellMesh,k,lk.x+lk.nx*0.03+lk.nz*jitter,lk.y+jitter*0.4,lk.z+lk.nz*0.03-lk.nx*jitter,0.54,0.32,0.05,lk.yaw+ajar);
      const pulse=1+Math.sin(time*2.8+k*1.7)*0.12;
      put(lockerBeamMesh,k,lk.x-lk.nx*0.32,0.1,lk.z-lk.nz*0.32,pulse,195,pulse,time*0.4);
      const sp=lockerSigns[k];
      if(sp) {
        const d=player ? Math.hypot(player.x-lk.x,player.z-lk.z) : 40;
        const w=THREE.MathUtils.clamp(4.2+d*0.024,4.2,14);
        sp.scale.set(w,w*0.75,1);
        sp.position.y=4.8+w*0.28+Math.sin(time*2.4+k)*0.22;
      }
    });
    finish(lockerCellMesh);
    finish(lockerBeamMesh);
    torusCooldown=Math.max(0,torusCooldown-dt);
    if(player && player.y>=0 && player.y<=4.2 && !torusFlock && torusCooldown<=0) {
      torusFlock=flocks.find(({point})=>point && Math.hypot(player.x-point[0],player.z-point[1])<3.4) || null;
      if(torusFlock) torusElapsed=0.001;
    }
    if(torusElapsed>0) {
      torusElapsed+=dt;
      if(torusElapsed>=TORUS_TOTAL) {
        torusElapsed=0;
        torusFlock=null;
        torusCooldown=1.5;
      }
    }
    const inTorusHold=torusElapsed>TORUS_SCATTER+TORUS_CONVERGE && torusElapsed<=TORUS_SCATTER+TORUS_CONVERGE+TORUS_HOLD;
    if(state) state.pigeonTorus=inTorusHold?1:0;
    let birdCount=0;
    for(const flock of flocks) {
      if(!flock.point) continue;
      const {birds,arm}=flock, [fx,fz]=flock.point;
      flock.grain=Math.max(0,flock.grain-dt);
      arm.rotation.x=flock.grain>0?-.45+.35*Math.sin(time*5):.12*Math.sin(time*1.5);
      birds.forEach((b,i)=>{
        let x,y,z,angle,flying;
        if(torusFlock===flock) {
          b.flight=0;
          flying=true;
          const radial=Math.atan2(b.z-fz,b.x-fx);
          const scT=Math.min(1,torusElapsed/TORUS_SCATTER);
          const easeSc=1-(1-scT)*(1-scT);
          const sx=b.x+Math.cos(radial)*(4.4*easeSc);
          const sz=b.z+Math.sin(radial)*(4.4*easeSc);
          const sy=0.24+2.35*easeSc+Math.sin(b.phase+time*8)*0.14;
          const pScale=state?.scale||1;
          const cx=player?player.x:fx, cy=(player?player.y:1.05)+0.95*pScale, cz=player?player.z:fz;
          const majorR=1.65*pScale, minorR=0.30*pScale;
          const theta=(i/birds.length)*Math.PI*2+(torusElapsed-.001)*3.6;
          const phi=(i*3/birds.length)*Math.PI*2+(torusElapsed-.001)*8.2;
          const ringR=majorR+minorR*Math.cos(phi);
          const tx=cx+Math.cos(theta)*ringR, tz=cz+Math.sin(theta)*ringR, ty=cy+minorR*Math.sin(phi);
          const tAngle=Math.atan2(-Math.sin(theta),Math.cos(theta));
          if(torusElapsed<=TORUS_SCATTER) {
            x=sx; y=sy; z=sz; angle=radial;
          } else if(torusElapsed<=TORUS_SCATTER+TORUS_CONVERGE) {
            const u=(torusElapsed-TORUS_SCATTER)/TORUS_CONVERGE;
            const k=u*u*(3-2*u);
            x=sx+(tx-sx)*k; y=sy+(ty-sy)*k; z=sz+(tz-sz)*k;
            angle=radial+Math.atan2(Math.sin(tAngle-radial),Math.cos(tAngle-radial))*k;
          } else if(torusElapsed<=TORUS_SCATTER+TORUS_CONVERGE+TORUS_HOLD) {
            x=tx; y=ty; z=tz; angle=tAngle;
          } else {
            const u=Math.min(1,(torusElapsed-TORUS_SCATTER-TORUS_CONVERGE-TORUS_HOLD)/TORUS_RETURN);
            const k=u*u*(3-2*u);
            x=tx+(b.x-tx)*k; y=ty+(0.24-ty)*k; z=tz+(b.z-tz)*k;
            angle=Math.atan2(b.x-tx,b.z-tz);
          }
        } else {
          const distance=player?Math.hypot(player.x-b.x,player.z-b.z,player.y-1.05):999;
          let scared=distance<(honking?11:driving?7:5);
          if(!scared && activeSweeps.length) {
            for(const sw of activeSweeps) {
              if(Math.hypot(sw.pos.x-b.x,sw.pos.z-b.z)<7) {scared=true; break;}
            }
          }
          if(scared && b.flight<=0) b.flight=4+i*.09;
          b.flight=Math.max(0,b.flight-dt); flying=b.flight>0;
          const lift=flying?Math.min(1,(4.5-b.flight)*2,b.flight*1.5):0;
          const radial=Math.atan2(b.z-fz,b.x-fx), scatter=lift*Math.max(0,3.8-Math.hypot(b.x-fx,b.z-fz));
          x=b.x+Math.cos(radial)*scatter+Math.cos(b.angle)*Math.sin(time*.7+b.phase)*.12;
          z=b.z+Math.sin(radial)*scatter+Math.sin(b.angle)*Math.sin(time*.7+b.phase)*.12;
          y=.24+lift*2.2;
          angle=flying?radial:b.angle+Math.sin(time*.7+b.phase)*.25;
        }
        const j=birdCount+i, grain=flock.grain>0;
        for(let seed=0;seed<2;seed++) put(grainMesh,j*2+seed,b.x+seed*.11,.06,b.z-seed*.1,grain?.035:0,grain?.02:0,grain?.035:0);
        const peck=!flying && Math.sin(time*3+b.phase)>0, sn=Math.sin(angle),cs=Math.cos(angle);
        put(birdBody,j,x,y,z,.14,.13,.25,angle);put(birdHead,j,x+sn*.18,y+(peck?-.03:.13),z+cs*.18,.095,.095,.095,angle);put(birdBeak,j,x+sn*.27,y+(peck?-.05:.12),z+cs*.27,.035,.11,.035,angle,Math.PI/2);
        put(birdTail,j,x-sn*.22,y-.015,z-cs*.22,.13,.24,.09,angle,-Math.PI/2);
        for(let side=0;side<2;side++) {const sign=side?1:-1, flap=flying?Math.sin(time*15+b.phase)*.85:1.25, reach=flying?.27:.1, offset=.1+Math.cos(flap)*reach;put(birdWings,j*2+side,x+cs*sign*offset,y+Math.sin(flap)*reach,z-sn*sign*offset,flying?.3:.12,.035,.17,angle,0,sign*flap);}
      });
      birdCount+=birds.length;
    }
    setBirdCount(birdCount);
    [birdBody,birdHead,birdBeak,birdTail,birdWings,grainMesh].forEach(finish);
    const greenAxis=Math.floor(time/7)%2;
    signals.forEach((signal,i)=>{
      const green=greenAxis===signal.axis;
      signalRed.setColorAt(i,signalColor.set(green?'#3a0b0b':'#ff2920'));
      signalGreen.setColorAt(i,signalColor.set(green?'#39ff64':'#0b3514'));
    });
    if(signalRed?.instanceColor) signalRed.instanceColor.needsUpdate=true;
    if(signalGreen?.instanceColor) signalGreen.instanceColor.needsUpdate=true;
    if(!physics) stepTraffic(dt,state,false,time);
    cars.forEach((car,i)=>{
      const idx=car.slot;
      if(!car.active) {
        put(carBody[car.style],idx,0,-20,0,0,0,0,0);
        put(carInterior,i,0,-20,0,0,0,0,0);
        put(carCab[car.style],idx,0,-20,0,0,0,0,0);
        put(carDriverTorso,i,0,-20,0,0,0,0,0);
        put(carDriverHead,i,0,-20,0,0,0,0,0);
        put(carDriverHair,i,0,-20,0,0,0,0,0);
        for(let side=0;side<2;side++) for(let end=0;end<2;end++) put(carWheels,i*4+side*2+end,0,-20,0,0,0,0,0);
        for(let k=0;k<4;k++) put(carLights,i*4+k,0,-20,0,0,0,0,0);
        return;
      }
      car.wheelSpin=(car.wheelSpin||0)+(car.lastSpeed/0.32)*dt;
      const x=car.x, z=car.z, angle=car.angle, c=Math.cos(angle), s=Math.sin(angle), at=(lx,lz)=>[x+lx*c+lz*s,z-lx*s+lz*c];
      put(carBody[car.style],idx,x,.63,z,1,1,1,angle);
      put(carInterior,i,x,.63,z,1,1,1,angle);
      put(carCab[car.style],idx,x,.63,z,1,1,1,angle);
      const drv=at(.36,-.02), headBob=Math.sin(time*2.6+i)*.025;
      put(carDriverTorso,i,drv[0],.68,drv[1],.22*car.driver.width,.36,.15,angle);
      put(carDriverHead,i,drv[0],.96,drv[1],.125,.155,.12,angle+headBob);
      const hairP=at(.36,-.04);
      put(carDriverHair,i,hairP[0],1.06,hairP[1],.132,.075,.125,angle+headBob);
      for(let side=0;side<2;side++) for(let end=0;end<2;end++) {
        const v=at((side?1:-1)*.86,(end?1:-1)*1.24);
        dummy.position.set(v[0],.32,v[1]); dummy.rotation.set(car.wheelSpin,angle,0,'YXZ'); dummy.scale.set(1,1,1); dummy.updateMatrix();
        carWheels?.setMatrixAt(i*4+side*2+end,dummy.matrix);
      }
      for(let side=0;side<2;side++) {
        const fv=at((side?1:-1)*.62,1.97); put(carLights,i*4+side,fv[0],.61,fv[1],.28,.13,.06,angle);
        const rv=at((side?1:-1)*.62,-1.97); put(carLights,i*4+2+side,rv[0],.65,rv[1],.28,.13,.06,angle);
      }
    });
    [...carBody,carInterior,...carCab,carWheels,carLights,carDriverTorso,carDriverHead,carDriverHair].forEach(finish);
  }

  function nearestTrafficCar(position) {
    if(!position) return null;
    let best=null, bestDist=3.6;
    for(const car of cars) {
      if(!car.active) continue;
      if(Math.abs(position.y-1.05)>2.2) continue;
      const d=Math.hypot(position.x-car.x,position.z-car.z);
      if(d<bestDist) {best=car; bestDist=d;}
    }
    return best;
  }

  function removeTrafficBody(car) {
    if(physics && car.body) {
      world.removeRigidBody(car.body);
      car.body=null;
      car.collider=null;
    }
  }

  function nearestLocker(position) {
    if(!position || !parcelLockers.length) return null;
    let best=null, bestDist=3.8;
    for(const lk of parcelLockers) {
      if(Math.abs(position.y-lk.y)>2.6) continue;
      const d=Math.hypot(position.x-lk.x,position.z-lk.z);
      if(d<bestDist) {best=lk; bestDist=d;}
    }
    return best;
  }

  function nearbyFlock(p) {
    return p && flocks.find(({point})=>point && Math.hypot(p.x-point[0],p.y-1.05,p.z-point[1])<3);
  }

  function getInteraction(state) {
    if(state?.milking) return '';
    const carHint=parkedCars.getInteraction(state);
    if(carHint) return carHint;
    if(!state?.turret && !state?.pneumatic && state?.mode!=='dragged' && state?.mode!=='fall' && state?.mode!=='knockback' && !parkedCars.activeCar()) {
      if(nearestLocker(state?.position)) return 'E — Комірка №12 (термін зберігання сплив у 1997-му)';
      if(!canGiantRepelCars(state) && nearestTrafficCar(state?.position)) return 'E — Викинути водія і сісти';
    }
    const deerHint=deer.getInteraction(state);
    if(deerHint) return deerHint;
    return nearbyFlock(state?.position) ? 'E — насипати зерна голубам' : '';
  }

  function interact(state) {
    if(state?.milking) return false;
    if(parkedCars.interact(state)) return true;
    if(!state?.turret && !state?.pneumatic && state?.mode!=='dragged' && state?.mode!=='fall' && state?.mode!=='knockback' && !parkedCars.activeCar()) {
      const locker=nearestLocker(state?.position);
      if(locker) {
        const exitLocker=parcelLockers.find(l=>l.id==='way/461937211') || parcelLockers[parcelLockers.length-1] || locker;
        const exitYaw=exitLocker.id==='way/461937211' ? 0.894 : Math.atan2(exitLocker.nx,exitLocker.nz);
        const elev=0.62, speed=60;
        const cosE=Math.cos(elev), sinE=Math.sin(elev);
        state.pneumatic={
          total:0.36,
          timer:0.36,
          from:new THREE.Vector3(locker.x,locker.y,locker.z),
          to:new THREE.Vector3(exitLocker.x+exitLocker.nx*1.65,2.35,exitLocker.z+exitLocker.nz*1.65),
          velocity:new THREE.Vector3(Math.sin(exitYaw)*speed*cosE,speed*sinE,Math.cos(exitYaw)*speed*cosE),
          yaw:exitYaw,
        };
        onMessage('Комірка №12 засмоктала посилку. Пневмопошта → Урлівська, 4!');
        return true;
      }
      const car=!canGiantRepelCars(state) ? nearestTrafficCar(state?.position) : null;
      if(car) {
        car.active=false;
        car.respawnAt=streamTime+10+Math.random()*6;
        removeTrafficBody(car);
        const dx=(state?.position?.x??car.x)-car.x, dz=(state?.position?.z??car.z)-car.z;
        const localX=dx*Math.cos(car.angle)-dz*Math.sin(car.angle);
        const entrySide=localX<-0.28?-1:1;
        const adopted=parkedCars.adoptCar(
          {x:car.x,z:car.z,yaw:car.angle,style:car.style,color:TRAFFIC_COLOR_HEX[car.color],speed:car.lastSpeed},
          state,
          {enter:true,carjack:true,entrySide},
        );
        drivers.spawnDriver({
          x:car.x,
          z:car.z,
          yaw:car.angle,
          appearance:car.driver,
          yankDuration:adopted?CARJACK_YANK_TIME:0,
          car:adopted,
          entrySide,
        });
        if(adopted) return true;
      }
    }
    if(deer.interact(state)) return true;
    const flock=nearbyFlock(state?.position);
    if(!flock) return false;
    flock.grain=8; for(const b of flock.birds) b.flight=0; onMessage('Голуби передають подяку. І просять добавки.');
    return true;
  }

  function beforeStep(dt,player) {
    physicsTime+=dt;
    drivers.step(dt);
    if(physics) stepTraffic(dt,player?.state,true,physicsTime);
    if(physics && player?.collider && canGiantRepelCars(player.state)) {
      for(const car of cars) {
        if(!car.active || !player.collider.contactCollider(car.collider,GIANT_CAR_CONTACT_MARGIN)) continue;
        const adopted=parkedCars.adoptCar({x:car.preX,z:car.preZ,yaw:car.preAngle,style:car.style,color:TRAFFIC_COLOR_HEX[car.color],speed:car.lastSpeed},null);
        if(!adopted) continue;
        car.active=false;
        car.respawnAt=streamTime+10+Math.random()*6;
        removeTrafficBody(car);
      }
    }
    parkedCars.beforeStep(dt,player);
    city?.destructibles?.checkPlayerImpact?.(player);
    people.beforeStep(dt,player);
  }

  function afterStep(dt,player) {
    people.afterStep(dt,player);
    parkedCars.afterStep(dt,player);
    const active=parkedCars.activeCar();
    const parkedSweeps=parkedCars.sweeps();
    const activeSweep=parkedSweeps.find(s=>s.isDriven);
    if(active) {
      const preSpd=active.preVelocity?Math.hypot(active.preVelocity.x,active.preVelocity.z):0;
      const hitSpeed=Math.max(active.velocity.length(),preSpd,activeSweep?Math.hypot(activeSweep.vel.x,activeSweep.vel.z):0);
      if(hitSpeed>3.2) {
        for(const car of cars) {
          if(!car.active) continue;
          if(boxesOverlap2D(active.position.x,active.position.z,active.yaw,1.04,2.12,car.x,car.z,car.angle,1.02,2.04)) {
            car.active=false;
            car.respawnAt=streamTime+10+Math.random()*6;
            removeTrafficBody(car);
            const dx=car.x-active.position.x, dz=car.z-active.position.z;
            const vx=preSpd>1?active.preVelocity.x:(activeSweep?activeSweep.vel.x:active.velocity.x);
            const vz=preSpd>1?active.preVelocity.z:(activeSweep?activeSweep.vel.z:active.velocity.z);
            parkedCars.adoptCar(
              {x:car.x,z:car.z,yaw:car.angle,style:car.style,color:TRAFFIC_COLOR_HEX[car.color]},
              null,
              {skid:{dirX:dx||vx,dirZ:dz||vz,speed:Math.max(5.5,hitSpeed*1.15),spin:(dx*vz-dz*vx)*0.08}},
            );
          }
        }
      }
    }
    const trafficSweeps=[];
    if(physics && dt>0) {
      for(const car of cars) {
        if(!car.active || car.lastSpeed<1.2) continue;
        trafficSweeps.push({
          carId:-100-car.id,
          prePos:{x:car.preX,y:0.63,z:car.preZ},
          preRot:{x:car.preQuat.x,y:car.preQuat.y,z:car.preQuat.z,w:car.preQuat.w},
          pos:{x:car.x,y:0.63,z:car.z},
          rot:{x:car.quat.x,y:car.quat.y,z:car.quat.z,w:car.quat.w},
          vel:{x:car.velX,y:0,z:car.velZ},
          angVelY:car.angVelY,
          dt,
          halfW:0.88,
          halfH:0.61,
          halfL:1.90,
          isDriven:false,
          honking:false,
        });
      }
    }
    combinedSweeps=[...parkedSweeps,...trafficSweeps];
    const hits=[...people.checkVehicleImpacts(combinedSweeps),...drivers.checkVehicleImpacts(combinedSweeps)];
    const parkedHits=hits.filter(h=>h.carId>=0);
    if(parkedHits.length) parkedCars.applyImpacts(parkedHits);
    playerHitCooldown=Math.max(0,playerHitCooldown-dt);
    const ps=player?.state;
    if(physics && ps && playerHitCooldown<=0 && combinedSweeps.length &&
       !canGiantRepelCars(ps) &&
       ps.mode!=='drive' && ps.mode!=='turret' && ps.mode!=='dragged' &&
       ps.mode!=='knockback' && ps.mode!=='fall' && !ps.ragdoll) {
      const pScale=ps.scale||1;
      const pRadius=0.35*pScale;
      const pHalfH=ps.halfHeight||1.05*pScale;
      if(!playerProxyShape || Math.abs(playerProxyScale-pScale)>1e-3) {
        playerProxyShape=new RAPIER.Capsule(Math.max(0.1,pHalfH-pRadius),pRadius);
        playerProxyScale=pScale;
      }
      const playerProxy={position:ps.position,previous:ps.position,rotation:upQuatId,velocity:ps.velocity,halfHeight:pHalfH,radius:pRadius,mass:72*pScale*pScale,shape:playerProxyShape};
      const minKnockSpeed=pScale>1.8 ? 4.2*pScale : 4.2;
      for(const sweep of combinedSweeps) {
        if(sweep.isDriven || sweep.playerGrace) continue;
        if(ps.position.y-pHalfH>=sweep.pos.y+sweep.halfH-0.12) continue;
        const dims=`${sweep.halfW},${sweep.halfH},${sweep.halfL}`;
        if(!cachedSweepShape || cachedSweepDims!==dims) {
          cachedSweepShape=new RAPIER.Cuboid(sweep.halfW,sweep.halfH,sweep.halfL);
          cachedSweepDims=dims;
        }
        const hit=detectVehicleHit(sweep,playerProxy,cachedSweepShape);
        if(hit && hit.speed>=minKnockSpeed) {
          const launch=computeVehicleLaunch(sweep,hit,playerProxy);
          ps.knockbackImpulse=new THREE.Vector3(launch.velocity.x,Math.max(launch.velocity.y,4.4),launch.velocity.z);
          ps.knockbackOrigin=new THREE.Vector3(sweep.pos.x,sweep.pos.y,sweep.pos.z);
          ps.knockbackLocalHit=hit.localHit.clone();
          ps.knockbackStrength=THREE.MathUtils.clamp(hit.speed/12,0.7,2.2);
          playerHitCooldown=1.4;
          if(sweep.carId>=0) parkedCars.applyImpacts([{carId:sweep.carId,speed:hit.speed*0.45,localX:hit.localHit.x,localZ:hit.localHit.z,isPatrol:false}]);
          break;
        }
      }
    }
  }

  let playerHitCooldown=0, playerProxyShape=null, playerProxyScale=1, cachedSweepShape=null, cachedSweepDims='';
  const upQuatId=new THREE.Quaternion();
  function resetPlayer() {
    playerHitCooldown=0; torusElapsed=0; torusCooldown=0; torusFlock=null;
    patrolSite=null; setPatrolFlock(null);
    parkedCars.resetPlayer(); people.resetPlayer(); deer.resetPlayer();
  }
  function metrics() {
    const torusPhase=torusElapsed<=0?'idle':torusElapsed<=TORUS_SCATTER?'scatter':torusElapsed<=TORUS_SCATTER+TORUS_CONVERGE?'converge':torusElapsed<=TORUS_SCATTER+TORUS_CONVERGE+TORUS_HOLD?'torus':'return';
    return {pedestrians:pedestrians.length,pigeons:homeFlock.birds.length+patrolFlock.birds.length,pigeonTorus:torusPhase==='torus',pigeonTorusPhase:torusPhase,lockers:parcelLockers.length,cars:cars.filter(c=>c.active).length,carRelocations,feeder:!!feeder,grandma:!!grandma,grain:flocks.some(flock=>flock.grain>0),...deer.metrics(),...people.metrics(),...parkedCars.metrics(),...drivers.metrics()};
  }
  function dispose() {if(benchCollider && world){world.removeCollider(benchCollider,true);benchCollider=null;}if(physics) for(const car of cars) removeTrafficBody(car);deer.dispose();drivers.dispose();parkedCars.dispose();group.removeFromParent();people.dispose();group.children.forEach(o=>{if(o.isInstancedMesh)o.dispose();});geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());lockerSignTex?.dispose();}
  update(0,{position:new THREE.Vector3(1e6,1e6,1e6)},0);
  const places=[];
  if(feeder) places.push({kind:'pigeons',label:'Голуби',point:feeder});
  if(balcony) places.push({kind:'grandma',label:'Бабуся',point:balcony.mid});
  if(deer.place) places.push(deer.place);
  for(const lk of parcelLockers) places.push({kind:'locker',label:'Поштомат №12',point:[lk.x,lk.z]});
  places.push(patrolPlace);
  return {
    update,interact,getInteraction,metrics,dispose,places,beforeStep,afterStep,resetPlayer,syncPatrol,
    vehicleSweeps:()=>combinedSweeps,applyVehicleImpacts:parkedCars.applyImpacts,
    people:people.snapshot,parkedCars:parkedCars.snapshot,
    trafficCars:()=>cars.filter(c=>c.active).map(c=>({id:c.id,position:[c.x,0.63,c.z],yaw:c.angle,speed:c.lastSpeed,driver:c.driver})),
    drivers:drivers.snapshot,
    deer:deer.snapshot,
  };
}
