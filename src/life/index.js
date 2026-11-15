import * as THREE from 'three';
import { groundClear, sampleSegment, safeSegments, intersection, segmentDistance, trafficLinks, trafficPoint, advanceTraffic, trafficStep } from './routes.js';
import { createPeople } from './people.js';
import { CAR_STYLES, buildCarChassisGeometry, buildCarGlassGeometry, buildCarInteriorAndTrimGeometry, buildCarWheelGeometry } from './car-model.js';
import { createParkedCars } from './parked-cars.js';
import { createDeer } from './deer.js';

export function createLife({scene, city, world, RAPIER, input = null, onMessage = () => {}}) {
  const group=new THREE.Group(); group.name='Ambient life'; scene.add(group);
  const obstacles=[...(city.buildings||[]),...(city.waterAreas||[])];
  const spawn=city.spawn || new THREE.Vector3();
  let seed=190734; const random=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296);
  const geometries=[], materials=[];
  const mat=(color)=>{const m=new THREE.MeshStandardMaterial({color,roughness:.82}); materials.push(m); return m;};
  const skin=mat('#d7a17d'), dark=mat('#343b40'), white=mat('#e9e3d4'), grey=mat('#7a8388'), wing=mat('#535e67'), metal=mat('#bbb7a8');
  const clothing=['#55766d','#b26d59','#4d6179','#bd9c69','#8b7485','#7e8760'].map(mat);
  const paintColors=['#cfd6da','#b03a35','#2c587c','#d4be94'];
  const glass=new THREE.MeshStandardMaterial({side:THREE.DoubleSide,color:'#7395a6',roughness:.14,metalness:.22,transparent:true,opacity:.58,depthWrite:false}); materials.push(glass);
  const carTrimMat=new THREE.MeshStandardMaterial({color:'#ffffff',vertexColors:true,roughness:.72,metalness:.12}); materials.push(carTrimMat);
  const carWheelMat=new THREE.MeshStandardMaterial({color:'#ffffff',vertexColors:true,roughness:.68,metalness:.22}); materials.push(carWheelMat);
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
  const walking=[...routes(city.paths,'path'),...routes(city.roads,'walk')].sort((a,b)=>a.distance-b.distance);
  const roadRoutes=routes(city.roads,'car').slice(0,180);
  const links=trafficLinks(roadRoutes,localObstacles);
  const pedestrians=[];
  for(const route of walking) {
    if(pedestrians.length>=24 || route.distance>300) break;
    if(pedestrians.some(p=>Math.hypot(p.route.a[0]-route.a[0],p.route.a[1]-route.a[1])<7)) continue;
    pedestrians.push({route,progress:.15+random()*.7, direction:random()<.5?-1:1, speed:.8+random()*.55, phase:random()*6.28, color:pedestrians.length%clothing.length});
  }
  // Flock and feeder use a clear patch near a real pedestrian route, including space for the birds.
  let feeder=null;
  for(const route of walking) {
    for(const t of [.5,.25,.75]) for(const side of [-1,1]) {
      const p=sampleSegment(route.a,route.b,t,side*2.8);
      if(p && groundClear(p,localObstacles,4.3) && (city.roads||[]).every(road=>road.points.every((a,i)=>i===0 || segmentDistance(p,road.points[i-1],a)>(road.width||7)/2+3.8))) {feeder=p; break;}
    }
    if(feeder) break;
  }
  const birds=[];
  if(feeder) for(let i=0;i<14;i++) {
    const angle=i*2.399, radius=.8+Math.sqrt(i)*.7;
    const x=feeder[0]+Math.cos(angle)*radius,z=feeder[1]+Math.sin(angle)*radius;
    if(groundClear([x,z],localObstacles,.4)) birds.push({x,z,phase:random()*6.28,angle:random()*6.28, flight:0});
  }
  const people=createPeople({group,pedestrians,obstacles:localObstacles,world,RAPIER});
  const parkedCars=createParkedCars({group,scene,city,world,RAPIER,input,onMessage});
  const deer=createDeer({group,city,world,RAPIER,onMessage});
  const grainMesh=batch(sphere,mat('#d5b96f'),birds.length*2,'Scattered grain');
  const birdBody=batch(sphere,grey,birds.length,'Pigeon bodies'), birdHead=batch(sphere,grey,birds.length,'Pigeon heads'), birdWings=batch(sphere,wing,birds.length*2,'Pigeon wings'), birdTail=batch(cone,wing,birds.length,'Pigeon tails'), birdBeak=batch(cone,dark,birds.length,'Pigeon beaks');
  const cars=[];
  for(const route of roadRoutes) {
    if(cars.length>=14 || route.length<18 || !links.has(route)) continue;
    const position=route.trim+(route.length-2*route.trim)*(.2+random()*.55), point=sampleSegment(route.a,route.b,route.direction>0?position/route.length:1-position/route.length);
    if(cars.some(c=>{const p=trafficPoint(c); return Math.hypot(p[0]-point[0],p[1]-point[1])<8;})) continue;
    cars.push({route,position,speed:5+random()*2,style:cars.length%CAR_STYLES.length,color:cars.length%paintColors.length,wheelSpin:0});
  }
  const styleCounts=CAR_STYLES.map((_,i)=>cars.filter(c=>c.style===i).length);
  const carBody=trafficChassisGeo.map((g,i)=>batch(g,carPaint,styleCounts[i],'Car bodies'));
  const carInterior=batch(trafficInteriorGeo,carTrimMat,cars.length,'Car interiors');
  const carCab=trafficGlassGeo.map((g,i)=>batch(g,glass,styleCounts[i],'Car windows'));
  for(const mesh of carCab) if(mesh) mesh.castShadow=false;
  const carWheels=batch(trafficWheelGeo,carWheelMat,cars.length*4,'Car wheels');
  const carLights=batch(box,white,cars.length*4,'Headlights');
  const tint=new THREE.Color(), slots=CAR_STYLES.map(()=>0);
  cars.forEach((car,i)=>{
    car.slot=slots[car.style]++;
    carBody[car.style].setColorAt(car.slot,tint.set(paintColors[car.color]));
    for(let side=0;side<2;side++){
      carLights.setColorAt(i*4+side,tint.set('#fff6d6'));
      carLights.setColorAt(i*4+2+side,tint.set('#cf2922'));
    }
  });
  // shortcut: lane crossings and a shared two-axis cycle approximate OSM junctions; use mapped signal phases for real traffic rules.
  const crossings=roadRoutes.map((r,i)=>roadRoutes.flatMap((s,j)=> {
    if(j===i || r.line===s.line) return [];
    const t=intersection(r.a,r.b,s.a,s.b); return t===null?[]:[{at:t*r.length,axis:Math.abs(r.b[0]-r.a[0])>Math.abs(r.b[1]-r.a[1])?0:1}];
  }));
  const signals=[];
  roadRoutes.forEach((r,i)=>{
    for(const crossing of crossings[i]) {
      const at=r.direction>0?crossing.at:r.length-crossing.at;
      if(signals.some(s=>s.route===r && Math.abs(s.at-at)<8)) continue;
      for(const distance of [5,7,9,11]) {
        const along=at-distance;
        if(along<0) continue;
        const point=sampleSegment(r.a,r.b,r.direction>0?along/r.length:1-along/r.length,-r.direction*((r.line.width||7)/4+.8));
        if(!groundClear(point,localObstacles,.3) || roadRoutes.some(s=>segmentDistance(point,s.line.points[s.index-1],s.line.points[s.index])<(s.line.width||7)/2+.3)) continue;
        signals.push({route:r,at,point,axis:crossing.axis}); break;
      }
    }
  });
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
  const feederGroup=new THREE.Group(); feederGroup.name='Pigeon feeder'; group.add(feederGroup);
  function part(parent,geo,material,pos,scale,rot=0) { const m=new THREE.Mesh(geo,material); m.position.set(...pos);m.scale.set(...scale);m.rotation.y=rot; m.castShadow=true;parent.add(m);return m; }
  let feedingArm=null;
  if(feeder) {
    feederGroup.position.set(feeder[0],0,feeder[1]);
    part(feederGroup,limb,clothing[1],[0,1.17,0],[.31,.7,.2]); part(feederGroup,sphere,skin,[0,1.66,0],[.16,.2,.15]);
    part(feederGroup,sphere,white,[0,1.81,-.04],[.17,.09,.15]);
    for(const s of [-1,1]) {
      part(feederGroup,limb,dark,[s*.12,.46,0],[.1,.82,.1]);
      part(feederGroup,sphere,dark,[s*.12,.07,.055],[.1,.07,.16]);
      part(feederGroup,sphere,dark,[s*.055,1.68,.14],[.018,.022,.014]);
    }
    const bagArm=part(feederGroup,limb,clothing[1],[-.29,1.14,.02],[.075,.5,.075]); bagArm.rotation.z=-.16;
    part(feederGroup,sphere,skin,[-.33,.87,.04],[.065,.075,.065]);
    part(feederGroup,box,white,[-.36,.68,.08],[.26,.32,.14]);
    part(feederGroup,box,dark,[-.36,.86,.08],[.14,.035,.04]);
    feedingArm=new THREE.Group(); feedingArm.position.set(.25,1.42,.02); feederGroup.add(feedingArm);
    const sleeve=part(feedingArm,limb,clothing[1],[.08,-.2,.12],[.075,.46,.075]); sleeve.rotation.set(-.5,0,.35);
    part(feedingArm,sphere,skin,[.16,-.39,.23],[.075,.07,.08]);
  }
  let balcony=null;
  const buildings=(city.buildings||[]).filter(b=>b.priority===1 && b.height>=9 && b.footprint?.length>=3).sort((a,b)=>Math.hypot(a.center.x-spawn.x,a.center.z-spawn.z)-Math.hypot(b.center.x-spawn.x,b.center.z-spawn.z));
  for(const b of buildings.slice(0,30)) {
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
    g.rotation.y=Math.atan2(balcony.outside[0]-balcony.mid[0],balcony.outside[1]-balcony.mid[1]);
    part(g,box,metal,[0,-.12,.65],[3,.22,1.5]); part(g,box,metal,[0,.9,1.35],[3,.06,.06]);
    for(const x of [-1.45,-.72,0,.72,1.45]) part(g,box,metal,[x,.45,1.35],[.045,.9,.045]);
    for(const x of [-1.45,1.45]) part(g,box,metal,[x,.9,.65],[.05,.05,1.4]);
    grandma=new THREE.Group(); g.add(grandma); grandma.position.set(-.35,0,.75);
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
  const lines=['Ой, а я думала, то знову пакет полетів!', 'Ви там обережно, білизна ще мокра!', 'Таксі дорожчає, а люди знаходять вихід.', 'Передайте голубам: борг за насіння записаний!'];
  let cooldown=0,lastClose=false,grain=0,time=0;
  function update(dt,state,elapsed) {
    dt=Math.max(0,Math.min(Number.isFinite(dt)?dt:0,.1)); time=Number.isFinite(elapsed)?elapsed:time+dt; cooldown=Math.max(0,cooldown-dt); grain=Math.max(0,grain-dt);
    const player=state?.position;
    // shortcut: height above the flat street approximates player overlap; use ground geometry if roads gain elevation.
    const streetPlayer=player && Math.abs(player.y-1.05)<1.8 ? [player.x,player.z] : null;
    if(grandma && player) {
      const dx=player.x-balcony.mid[0], dz=player.z-balcony.mid[1], dy=player.y-balcony.y-1.5;
      const close=Math.hypot(dx,dy,dz)<13 && dx*(balcony.outside[0]-balcony.mid[0])+dz*(balcony.outside[1]-balcony.mid[1])>0;
      if(close && !lastClose && cooldown<=0) {onMessage(lines[Math.floor(random()*lines.length)]);cooldown=18;}
      lastClose=close; grandma.rotation.z=close?.12*Math.sin(time*4):.02*Math.sin(time*1.5);
      wavingArm.rotation.z=close?.45*Math.sin(time*5):-.35;
    }
    if(feedingArm) feedingArm.rotation.x=grain>0?-.45+.35*Math.sin(time*5):.12*Math.sin(time*1.5);
    people.update(dt,state);
    parkedCars.update(dt,state,time);
    const pedestrianPositions=people.positions();
    birds.forEach((b,i)=>{
      const distance=player?Math.hypot(player.x-b.x,player.z-b.z,player.y-1.05):999;
      if(distance<5 && b.flight<=0) b.flight=4+i*.09;
      b.flight=Math.max(0,b.flight-dt); const flying=b.flight>0, lift=flying?Math.min(1,(4.5-b.flight)*2,b.flight*1.5):0;
      const radial=Math.atan2(b.z-feeder[1],b.x-feeder[0]), scatter=lift*Math.max(0,3.8-Math.hypot(b.x-feeder[0],b.z-feeder[1]));
      const x=b.x+Math.cos(radial)*scatter+Math.cos(b.angle)*Math.sin(time*.7+b.phase)*.12,z=b.z+Math.sin(radial)*scatter+Math.sin(b.angle)*Math.sin(time*.7+b.phase)*.12, y=.24+lift*2.2, angle=flying?radial:b.angle+Math.sin(time*.7+b.phase)*.25;
      for(let j=0;j<2;j++) put(grainMesh,i*2+j,b.x+j*.11,.06,b.z-j*.1,grain>0?.035:0,grain>0?.02:0,grain>0?.035:0);
      const peck=!flying && Math.sin(time*3+b.phase)>0, sn=Math.sin(angle),cs=Math.cos(angle);
      put(birdBody,i,x,y,z,.14,.13,.25,angle);put(birdHead,i,x+sn*.18,y+(peck?-.03:.13),z+cs*.18,.095,.095,.095,angle);put(birdBeak,i,x+sn*.27,y+(peck?-.05:.12),z+cs*.27,.035,.11,.035,angle,Math.PI/2);
      put(birdTail,i,x-sn*.22,y-.015,z-cs*.22,.13,.24,.09,angle,-Math.PI/2);
      for(let side=0;side<2;side++) {const sign=side?1:-1, flap=flying?Math.sin(time*15+b.phase)*.85:1.25, reach=flying?.27:.1, offset=.1+Math.cos(flap)*reach;put(birdWings,i*2+side,x+cs*sign*offset,y+Math.sin(flap)*reach,z-sn*sign*offset,flying?.3:.12,.035,.17,angle,0,sign*flap);}
    });
    [birdBody,birdHead,birdBeak,birdTail,birdWings,grainMesh].forEach(finish);
    const greenAxis=Math.floor(time/7)%2;
    signals.forEach((signal,i)=>{
      const green=greenAxis===signal.axis;
      signalRed.setColorAt(i,signalColor.set(green?'#3a0b0b':'#ff2920'));
      signalGreen.setColorAt(i,signalColor.set(green?'#39ff64':'#0b3514'));
    });
    if(signalRed?.instanceColor) signalRed.instanceColor.needsUpdate=true;
    if(signalGreen?.instanceColor) signalGreen.instanceColor.needsUpdate=true;
    cars.forEach((car,i)=>{
      const r=car.route, direction=r.direction, current=trafficPoint(car);
      const target=car.turn ? car.turn.points[car.turn.index+1] : sampleSegment(r.a,r.b,direction>0?1:0);
      const length=Math.hypot(target[0]-current[0],target[1]-current[1]);
      const ux=length?(target[0]-current[0])/length:(r.b[0]-r.a[0])/r.length*direction, uz=length?(target[1]-current[1])/length:(r.b[1]-r.a[1])/r.length*direction;
      // Cars give way to people already crossing or about to step into their lane.
      let step=trafficStep(current,[ux,uz],car.speed*dt,cars.filter(other=>other!==car).map(trafficPoint),streetPlayer?[...pedestrianPositions,streetPlayer]:pedestrianPositions);
      if(!car.turn) for(const crossing of crossings[roadRoutes.indexOf(r)]) {
        const d=(direction>0?crossing.at:r.length-crossing.at)-car.position;
        if(d>=0 && d<6 && greenAxis!==crossing.axis) step=Math.min(step,Math.max(0,d-3));
      }
      advanceTraffic(car,step,links);
      const [x,z]=trafficPoint(car), angle=Math.atan2(ux,uz), c=Math.cos(angle),s=Math.sin(angle), at=(lx,lz)=>[x+lx*c+lz*s,z-lx*s+lz*c];
      put(carBody[car.style],car.slot,x,.63,z,1,1,1,angle);
      put(carCab[car.style],car.slot,x,.63,z,1,1,1,angle);
      put(carInterior,i,x,.63,z,1,1,1,angle);
      car.wheelSpin+=step/.32;
      for(let side=0;side<2;side++) for(let end=0;end<2;end++){
        const v=at((side?1:-1)*.86,(end?1:-1)*1.24);
        dummy.position.set(v[0],.32,v[1]); dummy.rotation.set(car.wheelSpin,angle,0,'YXZ');
        dummy.scale.set(1,1,1); dummy.updateMatrix(); carWheels.setMatrixAt(i*4+side*2+end,dummy.matrix);
      }
      for(let side=0;side<2;side++) {
        const fv=at((side?1:-1)*.62,1.97); put(carLights,i*4+side,fv[0],.61,fv[1],.28,.13,.06,angle);
        const rv=at((side?1:-1)*.62,-1.97); put(carLights,i*4+2+side,rv[0],.65,rv[1],.28,.13,.06,angle);
      }
    });
    [...carBody,...carCab,carInterior,carWheels,carLights].forEach(finish);
    deer.update(dt,state,time,[...cars.map(car=>{const [x,z]=trafficPoint(car); return {x,z};}),...parkedCars.snapshot()]);
  }
  function getInteraction(state) {
    if(state?.milking) return '';
    const carHint=parkedCars.getInteraction(state);
    if(carHint) return carHint;
    const deerHint=deer.getInteraction(state);
    if(deerHint) return deerHint;
    const p=state?.position;
    return feeder && p && Math.hypot(p.x-feeder[0],p.y-1.05,p.z-feeder[1])<3 ? 'E — насипати зерна голубам' : '';
  }
  function interact(state) {
    if(state?.milking) return false;
    if(parkedCars.interact(state)) return true;
    if(deer.interact(state)) return true;
    const p=state?.position;
    if(!(feeder && p && Math.hypot(p.x-feeder[0],p.y-1.05,p.z-feeder[1])<3)) return false;
    grain=8; for(const b of birds) b.flight=0; onMessage('Голуби передають подяку. І просять добавки.');
    return true;
  }
  function beforeStep(dt,player) { parkedCars.beforeStep(dt,player); people.beforeStep(dt,player); }
  function afterStep(dt,player) { people.afterStep(dt,player); parkedCars.afterStep(dt,player); }
  function resetPlayer() { parkedCars.resetPlayer(); people.resetPlayer(); deer.resetPlayer(); }
  function metrics() {return {pedestrians:pedestrians.length,pigeons:birds.length,cars:cars.length,feeder:!!feeder,grandma:!!grandma,grain:grain>0,...deer.metrics(),...people.metrics(),...parkedCars.metrics()};}
  function dispose() {deer.dispose();parkedCars.dispose();group.removeFromParent();people.dispose();group.children.forEach(o=>{if(o.isInstancedMesh)o.dispose();});geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());}
  update(0,{position:new THREE.Vector3(1e6,1e6,1e6)},0);
  const places=[];
  if(feeder) places.push({kind:'pigeons',label:'Голуби',point:feeder});
  if(balcony) places.push({kind:'grandma',label:'Бабуся',point:balcony.mid});
  if(deer.place) places.push(deer.place);
  return {update,interact,getInteraction,metrics,dispose,places,beforeStep,afterStep,resetPlayer,people:people.snapshot,parkedCars:parkedCars.snapshot,deer:deer.snapshot};
}
