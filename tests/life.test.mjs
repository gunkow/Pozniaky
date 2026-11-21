import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createLife } from '../src/life/index.js';
import { createPeople, detectVehicleHit } from '../src/life/people.js';
import { createTraversal } from '../src/player/traversal.js';
import { FIXED_STEP } from '../src/runtime.js';
import { groundClear, sampleSegment, safeSegments, advanceWithSeparation, intersection, trafficLinks, trafficPoint, advanceTraffic, trafficStep, createWalkRouteIndex } from '../src/life/routes.js';

await RAPIER.init();

test('offset sampling and route splitting avoid footprints, water and courtyard edges', () => {
  assert.deepEqual(sampleSegment([0,0],[10,0],.5,2),[5,2]);
  assert.equal(sampleSegment([1,1],[1,1],.5),null);
  const building={footprint:[[7,-2],[9,-2],[9,2],[7,2]]};
  const water={points:[[15,-1],[16,-1],[16,1],[15,1]]};
  const pieces=safeSegments([0,0],[24,0],0,[building,water],.5);
  assert.ok(pieces.length>=2);
  for(const [a,b] of pieces) for(let t=0;t<=1;t+=.02) assert.ok(groundClear(sampleSegment(a,b,t),[building,water],.45));
  const courtyard={footprint:[[-5,-5],[5,-5],[5,5],[-5,5]],holes:[[[-2,-2],[2,-2],[2,2],[-2,2]]]};
  assert.ok(groundClear([0,0],[courtyard],.5));
  assert.ok(!groundClear([1.8,0],[courtyard],.5));
  assert.ok(!groundClear([3,0],[courtyard]));
});

test('traffic respects a forward gap and finds crossing routes', () => {
  assert.equal(advanceWithSeparation(10,4,[20],7),13);
  assert.equal(advanceWithSeparation(10,4,[15],7),10);
  assert.equal(advanceWithSeparation(10,4,[2],7),14);
  assert.equal(intersection([0,0],[10,0],[5,-5],[5,5]),.5);
  assert.equal(intersection([0,0],[10,0],[0,2],[10,2]),null);
});

test('life populates a real local city, offers grain only at ground level, and disposes', async () => {
  const data=JSON.parse(await readFile(new URL('../public/data/poz.json',import.meta.url)));
  const buildings=data.buildings.map(b=>{const xs=b.points.map(p=>p[0]),zs=b.points.map(p=>p[1]); return {...b,footprint:b.points,center:new THREE.Vector3((Math.min(...xs)+Math.max(...xs))/2,0,(Math.min(...zs)+Math.max(...zs))/2)};});
  const scene=new THREE.Scene(), messages=[], spawn=new THREE.Vector3(344.7967,50.7,622.5267);
  const life=createLife({scene,city:{spawn,buildings,roads:data.roads,paths:data.paths,waterAreas:data.water},onMessage:m=>messages.push(m)});
  const m=life.metrics();
  assert.ok(m.pedestrians>0 && m.pigeons>0 && m.cars>0 && m.grandma && m.feeder);
  const people=life.people();
  assert.equal(new Set(people.map(p=>p.appearance.style)).size,4);
  assert.ok(new Set(people.map(p=>p.appearance.skin)).size>=3 && new Set(people.map(p=>p.appearance.shirt)).size>=4);
  assert.ok(people.every(p=>p.appearance.height>=1.62 && p.appearance.height<=1.98));
  assert.ok(m.npcDraws<=12 && m.npcTriangles<36000,'24 varied people stay within the crowd rendering budget');
  const group=scene.getObjectByName('Ambient life');
  assert.ok(group.children.some(o=>o.isInstancedMesh && o.name==='Pigeon wings'));
  const instances=group.children.filter(o=>o.isInstancedMesh);
  assert.ok(instances.length<40,'crowds and pigeons remain batched');
  for(const [name,count] of [['Pedestrian heads',m.pedestrians],['Walking legs',m.pedestrians*4],['Pedestrian eyes',m.pedestrians*2],['Pigeon bodies',m.pigeons],['Pigeon wings',m.pigeons*2]]) {
    assert.equal(group.getObjectByName(name).count,count,name);
  }
  const feeder=group.getObjectByName('Pigeon feeder'), balcony=group.getObjectByName('Grandma balcony');
  assert.ok(feeder && balcony);
  assert.ok(Math.hypot(feeder.position.x-spawn.x,feeder.position.z-spawn.z)<60);
  assert.ok(Math.hypot(balcony.position.x-spawn.x,balcony.position.z-spawn.z)<60);
  const front=balcony.localToWorld(new THREE.Vector3(0,1.5,3));
  life.update(.1,{position:front},.1);
  assert.equal(messages.length,1,'grandma reacts on an accessible outward approach');
  messages.length=0;
  const state={position:new THREE.Vector3(feeder.position.x,1.05,feeder.position.z)};
  assert.match(life.getInteraction(state),/зерна/);
  assert.equal(life.getInteraction({position:state.position.clone().add(new THREE.Vector3(0,10,0))}),'');
  life.interact(state); assert.ok(life.metrics().grain); assert.equal(messages.length,1);
  life.update(.1,state,1);
  const wings=group.getObjectByName('Pigeon wings'); const matrix=new THREE.Matrix4(); wings.getMatrixAt(0,matrix);
  life.update(.1,state,1.1); const after=new THREE.Matrix4(); wings.getMatrixAt(0,after);
  assert.notDeepEqual(matrix.elements,after.elements,'nearby player makes pigeons animate');
  for(const mesh of instances) for(let i=0;i<mesh.count;i++) {
    mesh.getMatrixAt(i,matrix);
    assert.ok(matrix.elements.every(Number.isFinite),`${mesh.name} instance ${i} has a finite transform`);
  }
  life.dispose(); assert.equal(scene.children.length,0);
});

test('empty city is supported without creating invalid instances', () => {
  const scene=new THREE.Scene(),life=createLife({scene,city:{spawn:new THREE.Vector3(),roads:[],paths:[],buildings:[],waterAreas:[]}});
  assert.equal(life.getInteraction({position:new THREE.Vector3()}),'');
  life.update(.016,{position:new THREE.Vector3()},0); life.dispose(); assert.equal(scene.children.length,0);
});


test('cars follow connected road sections and turn around continuously at a dead end', () => {
  const road={points:[[0,0],[30,0],[60,0]],width:8}, routes=[];
  for(let i=1;i<road.points.length;i++) for(const direction of [1,-1]) {
    const a=sampleSegment(road.points[i-1],road.points[i],0,-2*direction);
    const b=sampleSegment(road.points[i-1],road.points[i],1,-2*direction);
    routes.push({a,b,length:30,direction,line:road,index:i});
  }
  const links=trafficLinks(routes,[]);
  const car={route:routes[0],position:27};
  let previous=trafficPoint(car), sawSecond=false, sawReturn=false;
  for(let i=0;i<400;i++) {
    advanceTraffic(car,.5,links);
    const p=trafficPoint(car);
    assert.ok(Math.hypot(p[0]-previous[0],p[1]-previous[1])<=.501,'car must not jump');
    assert.ok(Math.abs(p[1])<=3.1,'car remains on the road');
    if(p[0]>28 && p[0]<32) assert.ok(Math.abs(Math.abs(p[1])-2)<.01,'joining a straight road stays in its lane');
    if(car.route.index===2) sawSecond=true;
    if(sawSecond && car.route.direction===-1) sawReturn=true;
    previous=p;
  }
  assert.ok(sawSecond,'follows the next segment');
  assert.ok(sawReturn,'turns onto the returning lane');
});

test('cars give way to pedestrians in their path and keep moving for people beside it', () => {
  assert.equal(trafficStep([0,0],[1,0],1,[],[[5,0]]),.5);
  assert.equal(trafficStep([0,0],[1,0],1,[],[[4,0]]),0);
  assert.equal(trafficStep([0,0],[1,0],1,[],[[4,3]]),1);
  assert.equal(trafficStep([0,0],[1,0],1,[[7.5,0]],[]),.5);
  assert.equal(trafficStep([0,0],[1,0],1,[],[[-2,0]]),1);
});


test('traffic does not enter a turnaround blocked by a building', () => {
  const road={points:[[0,0],[30,0]],width:8};
  const routes=[1,-1].map(direction=>({a:sampleSegment(road.points[0],road.points[1],0,-2*direction),b:sampleSegment(road.points[0],road.points[1],1,-2*direction),length:30,direction,line:road,index:1}));
  const building={footprint:[[26,-5],[31,-5],[31,5],[26,5]]};
  const links=trafficLinks(routes,[building]);
  assert.equal(links.size,0,'a route without a safe return must not be used');
});

test('walk route index finds obstacle-free routes across distant city locations', async () => {
  const data = JSON.parse(await readFile(new URL('../public/data/poz.json', import.meta.url)));
  const obstacles = [
    ...data.buildings.map(b => ({ ...b, footprint: b.points })),
    ...data.water,
  ];
  const index = createWalkRouteIndex({ roads: data.roads, paths: data.paths, obstacles });
  const locations = [
    [-501.4, -345.0], // School 111
    [-226.0, -72.0],  // Beach
    [-781.5, -144.0], // Urlivska 23
    [-394.0, 105.5],  // Uspenie Church
    [68.4, -524.8],   // McDonald's
    [600.0, -600.0],  // Far NE
    [-900.0, 400.0],  // Far SW
  ];
  for (const [x, z] of locations) {
    const routes = index.routesNear(x, z, 200);
    assert.ok(routes.length >= 20, `expected walking routes at [${x}, ${z}], got ${routes.length}`);
    for (const r of routes.slice(0, 15)) {
      for (const t of [0, 0.5, 1]) {
        assert.ok(groundClear(sampleSegment(r.a, r.b, t), obstacles, 0.45), `route at [${x}, ${z}] clears obstacles`);
      }
    }
  }
});

test('pedestrians dynamically and randomly appear in previously unpopulated locations as the player travels', async () => {
  const data = JSON.parse(await readFile(new URL('../public/data/poz.json', import.meta.url)));
  const buildings = data.buildings.map(b => {
    const xs = b.points.map(p => p[0]), zs = b.points.map(p => p[1]);
    return { ...b, footprint: b.points, center: new THREE.Vector3((Math.min(...xs) + Math.max(...xs)) / 2, 0, (Math.min(...zs) + Math.max(...zs)) / 2) };
  });
  const obstacles = [...buildings, ...data.water];
  const spawn = new THREE.Vector3(-99.14, 1.05, -316.94);

  const runSession = () => {
    const scene = new THREE.Scene();
    const life = createLife({ scene, city: { spawn, buildings, roads: data.roads, paths: data.paths, waterAreas: data.water } });
    const locations = [
      new THREE.Vector3(-501.4, 1.05, -345.0), // School 111
      new THREE.Vector3(-394.0, 1.05, 105.5),  // Church
      new THREE.Vector3(68.4, 1.05, -524.8),   // McDonald's
      new THREE.Vector3(600.0, 1.05, -600.0),  // Far NE
    ];
    const snapshots = [];
    let t = 0;
    for (const loc of locations) {
      // Confirm no pedestrians were already at this distant location before visiting
      for (let step = 0; step < 80; step++) {
        t += 0.1;
        life.update(0.1, { position: loc }, t);
      }
      const people = life.people();
      const near = people.filter(p => Math.hypot(p.position[0] - loc.x, p.position[2] - loc.z) <= 210);
      assert.ok(near.length >= 12, `expected pedestrians to populate [${loc.x}, ${loc.z}], got ${near.length}`);
      for (const p of near) {
        assert.ok(groundClear([p.position[0], p.position[2]], obstacles, 0.25), 'spawned pedestrian stands clear of buildings and water');
      }
      snapshots.push(near.map(p => [Math.round(p.position[0] * 10), Math.round(p.position[2] * 10)]));
    }
    const m = life.metrics();
    assert.ok(m.npcRelocations > 0, 'pedestrian pool relocated across locations');
    assert.ok(m.npcDraws <= 12 && m.npcTriangles < 36000, 'crowd rendering budget stays bounded');
    assert.equal(new Set(life.people().map(p => p.appearance.style)).size, 4, 'all 4 styles preserved after relocations');
    const group = scene.getObjectByName('Ambient life');
    const matrix = new THREE.Matrix4();
    for (const mesh of group.children.filter(o => o.isInstancedMesh)) {
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        assert.ok(matrix.elements.every(Number.isFinite));
      }
    }
    life.dispose();
    return snapshots;
  };

  const runA = runSession();
  const runB = runSession();
  assert.notDeepEqual(runA, runB, 'spawning across locations varies randomly between sessions');
});

test('relocate skips active ragdoll/falling pedestrians and preserves physics hit detection on relocated walkers', () => {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.timestep = FIXED_STEP;
  world.createCollider(RAPIER.ColliderDesc.cuboid(800, 0.2, 800).setTranslation(0, -0.2, 0));

  const city = {
    spawn: new THREE.Vector3(0, 1.05, 0),
    bounds: { minX: -800, maxX: 800, minZ: -800, maxZ: 800 },
    buildings: [],
    roads: [
      { width: 7, points: [[-60, 0], [60, 0]] },
      { width: 7, points: [[340, 0], [460, 0]] },
    ],
    paths: [],
    waterAreas: [],
    anchorPoints: [],
    colliderBuildings: new Map(),
  };

  const scene = new THREE.Scene();
  const input = { keys: new Set(), buttons: new Set(), pressed: new Set(), yaw: 0, pitch: 0 };
  const player = createTraversal({ world, RAPIER, city, input, character: 'hero' });
  const life = createLife({ scene, city, world, RAPIER, input });

  try {
    const target = life.people()[0];
    assert.ok(target, 'expected pedestrian at spawn');
    const [tx, , tz] = target.position;
    player.reset(new THREE.Vector3(tx, 1.5, tz - 1.5));
    world.step();
    player.body.setLinvel({ x: 0, y: 0, z: 40 }, true);
    for (let i = 0; i < 6; i++) {
      life.beforeStep(FIXED_STEP, player);
      player.update(FIXED_STEP);
      world.step();
      player.afterStep(FIXED_STEP);
      life.afterStep(FIXED_STEP, player);
    }
    assert.ok(life.metrics().npcHits >= 1, 'player sweep hits spawn pedestrian');

    const hitId = target.id;
    const afterHit = life.people().find(p => p.id === hitId);
    assert.equal(afterHit.mode, 'fall');
    assert.ok(afterHit.ragdoll || afterHit.bodyHandle !== null, 'hit pedestrian has active ragdoll/physics body');

    // Move player to distant road at x=400 and step both Rapier and life streaming
    player.reset(new THREE.Vector3(400, 1.05, 0));
    let t = 0;
    for (let i = 0; i < 40; i++) {
      t += FIXED_STEP;
      life.beforeStep(FIXED_STEP, player);
      player.update(FIXED_STEP);
      world.step();
      player.afterStep(FIXED_STEP);
      life.afterStep(FIXED_STEP, player);
      life.update(FIXED_STEP, player.state, t);
    }

    const hitDuringFall = life.people().find(p => p.id === hitId);
    assert.ok(Math.hypot(hitDuringFall.position[0] - tx, hitDuringFall.position[2] - tz) < 40,
      'falling/ragdoll pedestrian must not be relocated while in fall state');

    const relocatedNearFar = life.people().filter(p => p.id !== hitId && Math.hypot(p.position[0] - 400, p.position[2]) <= 205);
    assert.ok(relocatedNearFar.length >= 1, 'idle walking pedestrians relocate to distant road');
    assert.ok(life.metrics().npcRelocations >= 1);

    // Direct createPeople physics check: relocated walker retains valid Rapier capsule hit detection
    const group = new THREE.Group();
    const people = createPeople({
      group,
      pedestrians: [{ route: { a: [-20, 0], b: [20, 0], length: 40 }, progress: 0.5, direction: 1, speed: 1, phase: 0 }],
      obstacles: [],
      world,
      RAPIER,
    });
    const ok = people.relocate(0, {
      route: { a: [400, -20], b: [400, 20], length: 40 },
      progress: 0.5,
      direction: 1,
      speed: 0,
      phase: 0,
    });
    assert.equal(ok, true);
    for (let i = 0; i < 40; i++) {
      people.beforeStep(FIXED_STEP, player);
      world.step();
      people.afterStep(FIXED_STEP, player);
    }
    const moved = people.snapshot()[0];
    assert.ok(Math.abs(moved.position[0] - 400) < 1e-3);
    const relocatedHit = people.checkVehicleImpacts([{
      carId: 0,
      prePos: { x: 400, y: 0.63, z: -2.3 },
      preRot: { x: 0, y: 0, z: 0, w: 1 },
      pos: { x: 400, y: 0.63, z: -2.0 },
      rot: { x: 0, y: 0, z: 0, w: 1 },
      vel: { x: 0, y: 0, z: 18 },
      angVelY: 0,
      dt: FIXED_STEP,
      halfW: 0.9,
      halfH: 0.61,
      halfL: 1.98,
    }]);
    assert.equal(relocatedHit.length, 1, 'relocated walker has working physics capsule collision');
    assert.equal(people.relocate(0, {
      route: { a: [0, -20], b: [0, 20], length: 40 },
      progress: 0.5,
      direction: 1,
      speed: 1,
      phase: 0,
    }), false, 'relocate refuses while pedestrian is in fall/ragdoll mode');
    people.dispose();
  } finally {
    life.dispose();
    player.dispose();
    world.free();
  }
});

test('Nova Poshta cell #12 sucks player in and launches pneumatically from Urlivska 4 locker at 60 m/s', () => {
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.timestep = FIXED_STEP;
  world.createCollider(RAPIER.ColliderDesc.cuboid(1200, 0.5, 1200).setTranslation(0, -0.5, 0));
  const scene = new THREE.Scene();
  const parcelLockers = [
    { id: 'way/336650215', address: 'Григоренка 18', x: 38.8, y: 1.24, z: -70.2, nx: -0.94, nz: 0.35, yaw: Math.atan2(-0.94, 0.35) },
    { id: 'way/461937211', address: 'Урлівська 4', x: 59.6, y: 1.24, z: 796.0, nx: 0.91, nz: -0.41, yaw: Math.atan2(0.91, -0.41) },
  ];
  const spawn = new THREE.Vector3(37.4, 1.05, -69.5);
  const city = { spawn, buildings: [], roads: [], paths: [], waterAreas: [], colliderBuildings: new Map(), anchorPoints: [], parcelLockers };
  const input = { keys: new Set(), pressed: new Set(), buttons: new Set(), yaw: 0, pitch: 0 };
  const messages = [];
  const life = createLife({ scene, city, world, RAPIER, input, onMessage: m => messages.push(m) });
  const player = createTraversal({ world, RAPIER, scene, city, input });
  try {
    const ambient = scene.getObjectByName('Ambient life');
    const beam = ambient.getObjectByName('Poshtomat sky beam');
    const markers = ambient.getObjectByName('Poshtomat markers');
    assert.ok(beam?.isInstancedMesh && beam.count === 2 && beam.castShadow === false, 'sky beam highlights parcel lockers without casting shadows');
    assert.equal(markers?.children.length, 2, 'floating Nova Poshta symbol + ПОШТОМАТ sign above each locker');
    assert.match(life.getInteraction(player.state), /Комірка №12/);
    assert.equal(life.interact(player.state), true);
    assert.ok(player.state.pneumatic, 'pneumatic suction initiated');
    assert.ok(messages.some(m => m.includes('Урлівська, 4')));

    let minVisualScale = 1;
    for (let i = 0; i < 30; i++) {
      player.update(FIXED_STEP);
      minVisualScale = Math.min(minVisualScale, player.state.pneumaticScale);
      world.step();
      player.afterStep(FIXED_STEP);
      if (player.state.pneumaticPop) break;
    }
    assert.ok(minVisualScale < 0.35, 'player visibly shrinks into cell #12 during suction');
    assert.equal(player.state.pneumatic, null, 'ejected after suction completes');
    assert.ok(Math.hypot(player.state.position.x - 59.6, player.state.position.z - 796.0) < 4.5, 'ejected at Urlivska 4 Novus locker');
    assert.ok(Math.abs(player.state.speed - 60) < 1.2, `launched at ~60 m/s (got ${player.state.speed.toFixed(2)})`);
  } finally {
    life.dispose();
    player.dispose();
    world.free();
  }
});

test('passing through pigeons scatters them and converges into a 10-second spinning torus around the player', () => {
  const scene = new THREE.Scene();
  const spawn = new THREE.Vector3(0, 1.05, 0);
  const life = createLife({ scene, city: { spawn, buildings: [], roads: [], paths: [{ points: [[-25, 0], [25, 0]], width: 2.2 }], waterAreas: [] } });
  try {
    const group = scene.getObjectByName('Ambient life');
    const feederObj = group.getObjectByName('Pigeon feeder');
    const bodies = group.getObjectByName('Pigeon bodies');
    const state = { position: new THREE.Vector3(feederObj.position.x, 1.05, feederObj.position.z), scale: 1 };

    // Trigger by walking through the flock
    life.update(0.1, state, 0.1);
    assert.equal(life.metrics().pigeonTorusPhase, 'scatter', 'starts with outward scatter');

    // Advance past scatter (0.75s) + converge (0.55s) = 1.30s into torus hold, while player moves away!
    state.position.set(feederObj.position.x + 25, 8.0, feederObj.position.z - 15);
    for (let i = 0; i < 15; i++) life.update(0.1, state, 0.2 + i * 0.1);
    assert.equal(life.metrics().pigeonTorusPhase, 'torus');
    assert.equal(life.metrics().pigeonTorus, true);

    const mat = new THREE.Matrix4(), p0 = new THREE.Vector3(), p1 = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    bodies.getMatrixAt(0, mat); mat.decompose(p0, q, sc);
    const distFromPlayer = Math.hypot(p0.x - state.position.x, p0.z - state.position.z);
    assert.ok(distFromPlayer > 1.2 && distFromPlayer < 2.1, `pigeon orbits player torus radius (${distFromPlayer.toFixed(2)}m)`);
    assert.ok(Math.abs(p0.y - (state.position.y + 0.95)) < 0.45, 'pigeon orbits at upper-body/halo height');

    // Verify the torus spins and persists across the 10s window (~9.5s later still in torus!)
    life.update(0.1, state, 2.0);
    bodies.getMatrixAt(0, mat); mat.decompose(p1, q, sc);
    assert.ok(p0.distanceTo(p1) > 0.2, 'torus actively rotates around player');
    for (let i = 0; i < 90; i++) life.update(0.1, state, 2.1 + i * 0.1);
    assert.equal(life.metrics().pigeonTorus, true, 'still spinning just before 10s expires');

    // Advance past 10s hold + return -> back to idle
    for (let i = 0; i < 25; i++) life.update(0.1, state, 12.0 + i * 0.1);
    assert.equal(life.metrics().pigeonTorusPhase, 'idle', 'returns to idle after 10s torus + return glide');
  } finally {
    life.dispose();
  }
});

test('a new patrol places its own flock on the escape side and lets it finish the torus before leaving', t => {
  const scene = new THREE.Scene();
  const world = new RAPIER.World({ x: 0, y: -22, z: 0 });
  world.createCollider(RAPIER.ColliderDesc.cuboid(250, .2, 250).setTranslation(0, -.2, 0));
  const state = { position: new THREE.Vector3(0, 1.05, 12), scale: 1 };
  const city = {
    spawn: state.position.clone(),
    roads: [{ width: 7, points: [[-200, 0], [200, 0]] }],
    paths: [{ points: [[-50, -15], [50, -15]] }],
  };
  const life = createLife({ scene, city, world, RAPIER });
  t.after(() => { life.dispose(); world.free(); });
  world.step();
  const marker = life.places.find(p => p.label === 'Бабуся з голубами');
  const grandma = scene.getObjectByName('Grandma with pigeons');
  const bodies = scene.getObjectByName('Pigeon bodies');
  const homeCount = bodies.count;
  const patrol = { phase: 'watch', van: new THREE.Vector3(-27, 0, 12) };
  assert.ok(homeCount > 0 && !grandma.visible && marker.point === null);

  life.syncPatrol(patrol, state);
  assert.ok(marker.point && grandma.visible);
  const [x, z] = marker.point;
  assert.ok(x > 0 && Math.abs(z) > 7.3, 'escape side of the player, clear of the road');
  assert.ok(Math.hypot(x + 27, z - 12) >= 34, 'away from the van');
  state.position.set(x, 1.05, z);
  assert.match(life.getInteraction(state), /зерна/);
  assert.ok(life.interact(state));
  for (let i = 0; i < 15; i++) life.update(.1, state);
  assert.equal(state.pigeonTorus, 1);
  assert.equal(bodies.count, homeCount + 14);
  const matrix = new THREE.Matrix4();
  bodies.getMatrixAt(0, matrix);
  assert.ok(new THREE.Vector3().setFromMatrixPosition(matrix).distanceTo(state.position) > 10, 'home flock stays home');
  bodies.getMatrixAt(homeCount, matrix);
  assert.ok(new THREE.Vector3().setFromMatrixPosition(matrix).distanceTo(state.position) < 3, 'patrol flock circles the player');

  patrol.phase = 'off';
  life.syncPatrol(patrol, state);
  assert.ok(grandma.visible && marker.point);
  for (let i = 0; i < 120; i++) life.update(.1, state);
  life.syncPatrol(patrol, state);
  assert.equal(state.pigeonTorus, 0);
  assert.ok(!grandma.visible && marker.point === null);
  assert.equal(bodies.count, homeCount);

  state.position.set(100, 1.05, 12);
  patrol.van.x = 73;
  patrol.phase = 'watch';
  life.syncPatrol(patrol, state);
  assert.ok(marker.point?.[0] > 100, 'another patrol gets a flock in its own area');
});

test('random traffic streams across the whole district with moderate, spread-out density', async () => {
  const data = JSON.parse(await readFile(new URL('../public/data/poz.json', import.meta.url)));
  const buildings = data.buildings.map(b => {
    const xs = b.points.map(p => p[0]), zs = b.points.map(p => p[1]);
    return { ...b, footprint: b.points, center: new THREE.Vector3((Math.min(...xs) + Math.max(...xs)) / 2, 0, (Math.min(...zs) + Math.max(...zs)) / 2) };
  });
  const obstacles = [...buildings, ...data.water];
  const spawn = new THREE.Vector3(-99.14, 1.05, -316.94);
  const run = () => {
    const scene = new THREE.Scene();
    const life = createLife({ scene, city: { spawn, buildings, roads: data.roads, paths: data.paths, waterAreas: data.water } });
    const out = [];
    let t = 0;
    for (const loc of [[-501.4, -345.0], [-394.0, 105.5], [68.4, -524.8], [600, -600]]) {
      const p = new THREE.Vector3(loc[0], 1.05, loc[1]);
      for (let i = 0; i < 120; i++) { t += 0.1; life.update(0.1, { position: p, mode: 'ground' }, t); }
      const near = life.trafficCars().filter(c => Math.hypot(c.position[0] - p.x, c.position[2] - p.z) <= 330);
      assert.ok(near.length >= 8 && near.length <= 24, `moderate traffic near [${loc}], got ${near.length}`);
      for (const c of near) assert.ok(groundClear([c.position[0], c.position[2]], obstacles, 0.3), 'car stands clear of buildings and water');
      let close = 0;
      for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) {
        if (Math.hypot(near[i].position[0] - near[j].position[0], near[i].position[2] - near[j].position[2]) < 4) close++;
      }
      assert.ok(close <= 2, `cars are not stacked (${close} overlapping pairs; oncoming passes allowed)`);
      out.push(near.map(c => [Math.round(c.position[0]), Math.round(c.position[2])]));
    }
    assert.ok(life.metrics().carRelocations > 0, 'cars were relocated along with the player');
    const group = scene.getObjectByName('Ambient life');
    const m = new THREE.Matrix4();
    for (const mesh of group.children.filter(o => o.isInstancedMesh)) for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m); assert.ok(m.elements.every(Number.isFinite));
    }
    life.dispose();
    return out;
  };
  assert.notDeepEqual(run(), run(), 'traffic differs between sessions');
});
