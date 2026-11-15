import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { groundClear, inRing, sampleSegment, segmentDistance } from '../life/routes.js';
import { isBeachSwimShore, isBridgePath } from './places.js';

const WATER_Y = .015, SHORE_DEPTH = 24, TILE = 80, CLEARANCE = .85;
const rings = area => [area.points, ...(area.holes || [])];
const wet = (p, area) => inRing(p, area.points) && !(area.holes || []).some(h => inRing(p, h));
const bounds = points => points.reduce((b, [x,z]) => [Math.min(b[0],x), Math.max(b[1],x), Math.min(b[2],z), Math.max(b[3],z)], [Infinity,-Infinity,Infinity,-Infinity]);

function lakeSurface(area) {
  const [minX,maxX,minZ,maxZ] = bounds(area.points), dx = maxX-minX, dz = maxZ-minZ;
  const ring = points => points.map(([x,z]) => new THREE.Vector2(x,-z));
  const shape = new THREE.Shape(ring(area.points));
  for (const hole of area.holes || []) shape.holes.push(new THREE.Path(ring(hole)));
  const geometry = new THREE.ShapeGeometry(shape).rotateX(-Math.PI/2);
  // shortcut: shore distance suggests depth; replace with surveyed bathymetry if terrain gains a lake bed.
  const width = Math.max(8,Math.min(256,Math.ceil(dx/2)+1)), height = Math.max(8,Math.min(256,Math.ceil(dz/2)+1));
  const distances = new Uint8Array(width*height).fill(255), sx = dx/(width-1), sz = dz/(height-1);
  for (const points of rings(area)) for (let i=0;i<points.length;i++) {
    const a = points[i], b = points[(i+1)%points.length];
    const x0 = Math.max(0,Math.floor((Math.min(a[0],b[0])-SHORE_DEPTH-minX)/sx));
    const x1 = Math.min(width-1,Math.ceil((Math.max(a[0],b[0])+SHORE_DEPTH-minX)/sx));
    const z0 = Math.max(0,Math.floor((Math.min(a[1],b[1])-SHORE_DEPTH-minZ)/sz));
    const z1 = Math.min(height-1,Math.ceil((Math.max(a[1],b[1])+SHORE_DEPTH-minZ)/sz));
    for (let z=z0;z<=z1;z++) for (let x=x0;x<=x1;x++) {
      const distance = Math.min(255,Math.round(segmentDistance([minX+x*sx,minZ+z*sz],a,b)/SHORE_DEPTH*255));
      distances[z*width+x] = Math.min(distances[z*width+x],distance);
    }
  }
  const texture = new THREE.DataTexture(distances,width,height,THREE.RedFormat);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  const positions = geometry.getAttribute('position'), uv = geometry.getAttribute('uv');
  for (let i=0;i<positions.count;i++) {
    uv.setXY(i, (.5+(positions.getX(i)-minX)/dx*(width-1))/width, (.5+(positions.getZ(i)-minZ)/dz*(height-1))/height);
    positions.setY(i,WATER_Y);
  }
  geometry.computeBoundingSphere();
  return { geometry, texture };
}

const vertexShader = /* glsl */`
  varying vec3 lakePosition;
  varying vec2 shoreUV;
  #include <fog_pars_vertex>
  void main() {
    lakePosition = (modelMatrix * vec4(position,1.)).xyz;
    shoreUV = uv;
    vec4 mvPosition = modelViewMatrix * vec4(position,1.);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;
const fragmentShader = /* glsl */`
  uniform float waterTime;
  uniform float detail;
  uniform sampler2D shoreDistance;
  varying vec3 lakePosition;
  varying vec2 shoreUV;
  #include <fog_pars_fragment>
  float hash(vec2 p) { return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
  float noise(vec2 p) {
    vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.)),f.x),f.y);
  }
  float ripple(float phase) { return cos(phase)*(1.-smoothstep(.35,2.5,fwidth(phase))); }
  void main() {
    vec2 p = lakePosition.xz;
    vec3 view = normalize(cameraPosition-lakePosition);
    float nearDetail = 1.-smoothstep(35.,260.,distance(cameraPosition,lakePosition));
    float drift = noise(p*.19+waterTime*.013)*5.;
    float a = ripple(dot(p,vec2(3.7,1.5))-waterTime*1.7+drift);
    float b = ripple(dot(p,vec2(-2.3,5.1))-waterTime*2.1-drift*1.4);
    float c = ripple(dot(p,vec2(8.1,3.2))-waterTime*2.8+drift*.8)*detail*nearDetail;
    vec3 normal = normalize(vec3(-.055*a+.025*b-.022*c,1.,-.022*a-.055*b-.009*c));
    vec3 reflected = reflect(-view,normal);
    vec3 sky = mix(vec3(.19,.34,.37),vec3(.06,.18,.26),pow(max(0.,reflected.y),.45));
    if (detail > .5) {
      vec2 cloudPoint = reflected.xz/max(.18,reflected.y)*2.8;
      float cloud = noise(cloudPoint)*.7+noise(cloudPoint*2.1)*.3;
      sky = mix(sky,vec3(.45,.5,.46),smoothstep(.57,.8,cloud)*smoothstep(.04,.3,reflected.y)*.4);
    }
    float shore = texture2D(shoreDistance,shoreUV).r*24.;
    float depth = smoothstep(.4,13.,shore);
    vec3 bed = mix(vec3(.07,.105,.035),vec3(.012,.055,.052),depth);
    bed *= .86+.14*smoothstep(0.,1.2,shore);
    float fresnel = .025+.6*pow(1.-max(0.,dot(view,normal)),5.);
    vec3 color = mix(bed,sky,fresnel);
    vec3 sun = normalize(vec3(-.55,.65,-.28));
    float glint = pow(max(0.,dot(normal,normalize(view+sun))),180.);
    color += vec3(1.,.88,.64)*glint*.45;
    gl_FragColor = vec4(color,.72);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

function shorePositions(city) {
  let seed = 532817;
  const random = () => ((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const corridors = [...(city.roads || []).map(line => [line,(line.width||7)/2+2.4]),
    ...(city.paths || []).map(line => [line, isBridgePath(line) ? 2.8 : (line.width||2.1)/2+1.2])].flatMap(([line,margin]) =>
    line.points.slice(1).map((b,i) => ({a:line.points[i],b,margin,bounds:bounds([line.points[i],b])})));
  const buildings = (city.buildings || []).map(b => ({area:b,bounds:bounds(b.footprint || b.points)}));
  const placements = [], lakes = city.waterAreas || [];
  for (const area of lakes) {
    const box = bounds(area.points);
    const overlaps = (b,margin) => b[1]+margin>=box[0] && b[0]-margin<=box[1] && b[3]+margin>=box[2] && b[2]-margin<=box[3];
    const localBuildings = buildings.filter(b => overlaps(b.bounds,5)).map(b => b.area);
    const routes = corridors.filter(s => overlaps(s.bounds,s.margin+5));
    const edges = rings(area).flatMap(r => r.map((a,i) => [a,r[(i+1)%r.length]]));
    const clear = p => groundClear(p,localBuildings,CLEARANCE) && !routes.some(s =>
      p[0]>=s.bounds[0]-s.margin && p[0]<=s.bounds[1]+s.margin && p[1]>=s.bounds[2]-s.margin && p[1]<=s.bounds[3]+s.margin && segmentDistance(p,s.a,s.b)<s.margin);
    for (const [a,b] of edges) {
      const length = Math.hypot(b[0]-a[0],b[1]-a[1]);
      if (length<.1) continue;
      const count = Math.ceil(length/3.6);
      for (let i=0;i<count;i++) {
        const t = (i+.2+random()*.6)/count;
        const left = sampleSegment(a,b,t,1.5), right = sampleSegment(a,b,t,-1.5);
        if (wet(left,area) === wet(right,area)) continue;
        const direction = wet(left,area) ? 1 : -1;
        const waterPoint = sampleSegment(a,b,t,direction*(1.1+random()*.9));
        const landPoint = sampleSegment(a,b,t,-direction*(1.25+random()*1.3));
        const patch = Math.sin(left[0]*.041+left[1]*.027)+Math.sin(left[1]*.073-left[0]*.016);
        const add = (kind,p) => placements.push({kind,p,angle:random()*Math.PI*2,scale:.8+random()*.35,order:random()});
        const openBeach = area.id === 'relation/21084337/0' && isBeachSwimShore(waterPoint);
        if (!openBeach && patch>-.3 && random()<.82 && wet(waterPoint,area) && clear(waterPoint) &&
          edges.every(([c,d]) => segmentDistance(waterPoint,c,d)>=CLEARANCE)) add('reeds',waterPoint);
        if (!openBeach && clear(landPoint) && groundClear(landPoint,lakes,CLEARANCE)) {
          const choice = random();
          if (choice<.12) add('stones',landPoint);
          else if (choice<.56 && patch>-.6) add('low plants',landPoint);
        }
      }
    }
  }
  return placements;
}

function plants(reeds) {
  const parts = [];
  const add = (geometry,color) => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (g!==geometry) geometry.dispose();
    g.deleteAttribute('uv');
    const colors = new Float32Array(g.getAttribute('position').count*3), c = new THREE.Color(color);
    for (let i=0;i<colors.length;i+=3) c.toArray(colors,i);
    g.setAttribute('color',new THREE.BufferAttribute(colors,3)); parts.push(g);
  };
  const blade = (x,y,z,angle,length,height,width,color) => {
    const dx=Math.sin(angle),dz=Math.cos(angle), mx=x+dx*length*.55,mz=z+dz*length*.55;
    const points=[[x,y,z],[mx-dz*width,y+height*.7,mz+dx*width],[x+dx*length,y+height,z+dz*length],
      [mx+dz*width,y+height*.7,mz-dx*width],[mx,y+height*.77,mz]];
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute([0,1,4,1,2,4,2,3,4,3,0,4].flatMap(i=>points[i]),3));
    g.computeVertexNormals(); add(g,color);
  };
  if (reeds) for (let i=0;i<5;i++) {
    const angle=i*2.399, x=Math.sin(angle)*.23,z=Math.cos(angle)*.23,h=1.05+(i%3)*.27;
    add(new THREE.CylinderGeometry(.009,.017,h,4).translate(x,h/2,z),'#738246');
    for (let j=0;j<3;j++) blade(x,h*(.25+j*.17),z,angle+j*2.1,.34,.16,.035,j%2?'#78944c':'#56793f');
    if (i%2===0) add(new THREE.CylinderGeometry(.025,.035,.23,5).translate(x,h+.08,z),'#706047');
  } else for (let i=0;i<9;i++) blade(0,0,0,i*2.399,.38+(i%3)*.1,.22+(i%4)*.08,.06,i%2?'#729151':'#4c703e');
  const geometry=mergeGeometries(parts); parts.forEach(g=>g.dispose()); return geometry;
}

export function createWater({scene,city}) {
  const group = new THREE.Group(); group.name = 'lakes and shores';
  group.userData.approximation = 'OSM water outlines; inferred depth, sky reflections and plausible unsurveyed shore planting';
  scene.add(group);
  const geometries = [], materials = [], textures = [], batches = [], tiles = new Map();
  const time = {value:0}, detail = {value:1};
  for (const area of city.waterAreas || []) {
    if (area.points.length<3) continue;
    const box=bounds(area.points);
    if (box[1]<=box[0] || box[3]<=box[2]) continue;
    const {geometry,texture} = lakeSurface(area);
    const material = new THREE.ShaderMaterial({fog:true,transparent:true,depthWrite:false,uniforms:{...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      waterTime:time,detail,shoreDistance:{value:texture}},vertexShader,fragmentShader});
    const mesh = new THREE.Mesh(geometry,material); mesh.name = `water: ${area.name || area.id || 'lake'}`;
    group.add(mesh); geometries.push(geometry); materials.push(material); textures.push(texture);
  }
  const reedGeometry = plants(true), plantGeometry = plants(false);
  const stoneGeometry = new THREE.IcosahedronGeometry(.5,0).scale(1,.5,.78).translate(0,.16,0);
  geometries.push(reedGeometry,plantGeometry,stoneGeometry);
  const foliage = new THREE.MeshStandardMaterial({vertexColors:true,roughness:.9,side:THREE.DoubleSide});
  foliage.onBeforeCompile = shader => {
    shader.uniforms.shoreTime = time;
    shader.vertexShader = `uniform float shoreTime;\n${shader.vertexShader}`.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      float phase = instanceMatrix[3].x*.17 + instanceMatrix[3].z*.11;
      transformed.x += sin(shoreTime*1.6+phase)*.035*position.y*position.y;
      transformed.z += cos(shoreTime*1.3+phase)*.018*position.y*position.y;
    `);
  };
  const stoneMaterial = new THREE.MeshStandardMaterial({color:'#8a8776',roughness:1,flatShading:true});
  materials.push(foliage,stoneMaterial);
  for (const placement of shorePositions(city)) {
    const [x,z] = placement.p, tx = Math.floor(x/TILE), tz = Math.floor(z/TILE), key = `${tx},${tz}`;
    if (!tiles.has(key)) tiles.set(key,{x:(tx+.5)*TILE,z:(tz+.5)*TILE,placements:new Map(),meshes:[]});
    const tile = tiles.get(key);
    if (!tile.placements.has(placement.kind)) tile.placements.set(placement.kind,[]);
    tile.placements.get(placement.kind).push(placement);
  }
  const dummy = new THREE.Object3D();
  for (const tile of tiles.values()) {
    for (const [kind,placements] of tile.placements) {
      placements.sort((a,b) => a.order-b.order);
      const mesh = new THREE.InstancedMesh(kind==='reeds'?reedGeometry:kind==='stones'?stoneGeometry:plantGeometry,kind==='stones'?stoneMaterial:foliage,placements.length);
      mesh.name = `shore ${kind}`; mesh.position.set(tile.x,0,tile.z);
      placements.forEach(({p,angle,scale},i) => {
        dummy.position.set(p[0]-tile.x,kind==='reeds'?WATER_Y:-.075,p[1]-tile.z);
        dummy.rotation.set(0,angle,0); dummy.scale.setScalar(scale); dummy.updateMatrix(); mesh.setMatrixAt(i,dummy.matrix);
        mesh.setColorAt(i,new THREE.Color().setScalar(.86+(i%5)*.045));
      });
      mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere(); mesh.boundingSphere.radius += .2;
      mesh.visible = false; mesh.userData.fullCount = placements.length;
      tile.meshes.push(mesh); batches.push(mesh); group.add(mesh);
    }
    delete tile.placements;
  }
  let lastQuality, age = Infinity, lastX = Infinity, lastZ = Infinity;
  const update = (dt,playerPosition,quality='high') => {
    const step = Number.isFinite(dt)?Math.max(0,dt):0;
    time.value += Math.min(step,.1); age += step;
    detail.value = quality==='low'?0:quality==='medium'?.5:1;
    if (!playerPosition) return;
    if (age<.25 && quality===lastQuality && Math.hypot(playerPosition.x-lastX,playerPosition.z-lastZ)<16) return;
    age = 0; lastQuality = quality; lastX = playerPosition.x; lastZ = playerPosition.z;
    const range = quality==='high'?170:quality==='medium'?120:85, limit = quality==='high'?8:quality==='medium'?5:2;
    const nearby = [...tiles.values()].map(tile => ({tile,distance:Math.hypot(tile.x-lastX,tile.z-lastZ,playerPosition.y||0)})).sort((a,b)=>a.distance-b.distance);
    nearby.forEach(({tile,distance},i) => {
      for (const mesh of tile.meshes) {
        mesh.visible = i<limit && distance<range && (quality!=='low' || mesh.name==='shore reeds');
        mesh.count = Math.max(1,Math.ceil(mesh.userData.fullCount*(quality==='high'?1:quality==='medium'?.6:.25)));
      }
    });
  };
  update(0,city.spawn);
  return {group,update,dispose() {
    group.removeFromParent(); batches.forEach(m=>m.dispose());
    geometries.forEach(g=>g.dispose()); materials.forEach(m=>m.dispose()); textures.forEach(t=>t.dispose());
  }};
}
