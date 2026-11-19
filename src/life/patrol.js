import * as THREE from 'three';
import { findGroundPath, detectVehicleHit, computeVehicleLaunch } from './people.js';
import { createPeopleModel, personAppearance } from './people-model.js';
import { groundClear, sampleSegment } from './routes.js';
import { createPatrolVan } from './patrol-van.js';
import { createRagdollPool } from '../physics/ragdoll.js';

const UP = new THREE.Vector3(0, 1, 0), IDENTITY = new THREE.Quaternion(), ZERO = new THREE.Vector3();
const NPC_GROUPS = 0x00020001;
const DOOR_OFFSET = 3.55;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const point = p => [p.x, p.z];

function curbSites(city, p) {
  const sites = [];
  for (const road of city.roads) {
    if (road.width < 5 || ['footway', 'path', 'steps', 'pedestrian', 'cycleway'].includes(road.type)) continue;
    for (let i = 1; i < road.points.length; i++) {
      const a = road.points[i - 1], b = road.points[i];
      const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
      if (len < 8 || p.x < Math.min(a[0], b[0]) - 68 || p.x > Math.max(a[0], b[0]) + 68 ||
          p.z < Math.min(a[1], b[1]) - 68 || p.z > Math.max(a[1], b[1]) + 68) continue;
      const near = ((p.x - a[0]) * dx + (p.z - a[1]) * dz) / len;
      for (const along of new Set([near, near - 25, near + 25].map(v => THREE.MathUtils.clamp(v, 3.8, len - 3.8)))) {
        for (const side of [-1, 1]) {
          const [x, z] = sampleSegment(a, b, along / len, side * ((road.width || 7) / 2 + 1.2));
          const range = Math.hypot(x - p.x, z - p.z);
          if (range < 13 || range > 65) continue;
          const yaw = Math.atan2(dx, dz) + ((p.x - x) * dx + (p.z - z) * dz > 0 ? Math.PI : 0);
          sites.push({ x, z, yaw, score: Math.abs(range - 27) });
        }
      }
    }
  }
  return sites.sort((a, b) => a.score - b.score);
}

export function createPatrol({ scene, city, world, RAPIER, confiscate, onMessage }) {
  const group = new THREE.Group(), van = createPatrolVan();
  group.name = 'Денний патруль'; group.visible = false;
  scene.add(group); group.add(van.root);
  const officerHandles = new Set();
  const ragdolls = createRagdollPool({ world, RAPIER, maxActive: 2 });
  const officers = [0, 1].map(i => {
    const appearance = { ...personAppearance(() => .38 + i * .26, i), height: 1.84 + i * .08, width: 1.12,
      shirt: i ? '#696f4c' : '#556246', pants: '#434b39', bag: false, hat: true, beard: !!i, style: 1 };
    const halfHeight = appearance.height / 2;
    const radius = 0.34;
    return {
      id: i,
      appearance,
      halfHeight,
      radius,
      mass: 84 + i * 6,
      shape: new RAPIER.Capsule(halfHeight - radius, radius),
      position: new THREE.Vector3(), previous: new THREE.Vector3(), rotation: new THREE.Quaternion(),
      velocity: new THREE.Vector3(), phase: i * 2.1,
      mode: 'walk', moving: false, fallTime: 0, getup: 0, impact: 0, settled: 0,
      rehitCooldown: 0, gripSide: 0, tetherHeld: false, recovering: false, body: null, collider: null,
      ragdoll: null, ragdollPose: null, ragdollRest: null,
      restPosition: new THREE.Vector3(), restRotation: new THREE.Quaternion(),
      standPosition: new THREE.Vector3(), standRotation: new THREE.Quaternion(), groundY: 0,
    };
  });
  const model = createPeopleModel(group, officers);
  const center = new THREE.Vector3(), door = new THREE.Vector3(), velocity = new THREE.Vector3();
  const sweepOrigin = new THREE.Vector3(), sweepDelta = new THREE.Vector3();
  const nextPosition = new THREE.Vector3(), nextRotation = new THREE.Quaternion(), axis = new THREE.Vector3();
  const clearance = new RAPIER.Ball(.88), parkingBox = new RAPIER.Cuboid(1.35, 1.06, 3.65);
  const flags = RAPIER.QueryFilterFlags.EXCLUDE_SENSORS | RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC;
  const fixedOnly = RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC | RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC | RAPIER.QueryFilterFlags.EXCLUDE_SENSORS;
  const staticFilter = c => !officerHandles.has(c.handle) && !c.isSensor();
  const water = city.waterAreas || [];
  const state = {
    phase: 'off', van: van.root.position, door, officers: officers.map(o => o.position),
    distance: 0, waiting: false, tethered: false, tetherAir: 0, struggle: 0, canTether: false, feedback: '',
  };
  let collider, held, route = [], heading = 0, time = 0, age = 0, retry = 1, lost = 0;
  let dragSpeed = 0, opening = 0, patrolHits = 0, wasDown = false;
  let tetherActive = false, tetherTime = 0, tetherAirTime = 0;
  let cachedVehicleShape = null, cachedShapeDims = '';

  function removeOfficerBody(o) {
    if (o.ragdoll) {
      for (const h of o.ragdoll.handles) officerHandles.delete(h);
      o.ragdoll.destroy();
      o.ragdoll = null;
      o.ragdollPose = null;
      o.body = null;
      o.collider = null;
      return;
    }
    if (!o.body) return;
    if (o.collider) officerHandles.delete(o.collider.handle);
    world.removeRigidBody(o.body);
    o.body = null;
    o.collider = null;
  }

  function resetOfficers() {
    for (const o of officers) {
      removeOfficerBody(o);
      o.ragdollRest = null;
      o.mode = 'walk';
      o.moving = false;
      o.gripSide = 0;
      o.tetherHeld = false;
      o.recovering = false;
      o.fallTime = 0;
      o.getup = 0;
      o.impact = 0;
      o.settled = 0;
      o.rehitCooldown = 0;
      o.position.set(0, 0, 0);
      o.previous.set(0, 0, 0);
      o.rotation.copy(IDENTITY);
      o.velocity.set(0, 0, 0);
    }
  }

  function snapFormation() {
    officers.forEach((o, i) => {
      const side = i ? 1 : -1, spread = side * .56;
      o.position.set(
        center.x + Math.cos(heading) * spread,
        o.appearance.height / 2,
        center.z - Math.sin(heading) * spread,
      );
      o.previous.copy(o.position);
      o.rotation.setFromAxisAngle(UP, heading);
      o.velocity.set(0, 0, 0);
      o.moving = false;
      o.gripSide = 0;
      o.recovering = false;
    });
  }

  function clearSpot(x, z, player) {
    return groundClear([x, z], water, clearance.radius) &&
      !world.intersectionWithShape(sweepOrigin.set(x, 1.13, z), IDENTITY, clearance, flags, undefined, player.collider, player.body);
  }

  function reconcileCenter(player) {
    const a = officers[0].position, b = officers[1].position;
    const mx = (a.x + b.x) * 0.5, mz = (a.z + b.z) * 0.5;
    if (clearSpot(mx, mz, player)) center.set(mx, 0, mz);
    else if (clearSpot(a.x, a.z, player)) center.set(a.x, 0, a.z);
    else if (clearSpot(b.x, b.z, player)) center.set(b.x, 0, b.z);
    else center.set(mx, 0, mz);
    const px = player.state.position.x, pz = player.state.position.z;
    if (Math.hypot(px - center.x, pz - center.z) > 0.05) {
      heading = Math.atan2(px - center.x, pz - center.z);
    }
    for (const o of officers) o.recovering = true;
  }

  function phase(value) {
    state.phase = value; state.waiting = false; age = 0; retry = 0; lost = 0; route = [];
    if (value !== 'drag') {
      tetherActive = false; tetherTime = 0; tetherAirTime = 0;
      state.tethered = false; state.tetherAir = 0; state.struggle = 0; state.canTether = false;
    }
  }

  function release() {
    for (const o of officers) o.tetherHeld = false;
    tetherActive = false; tetherTime = 0; tetherAirTime = 0;
    if (!held) return;
    held.state.grabbed = false;
    held.state.grabDragVel = null;
    held.state.grabStruggle = 0;
    held.state.grabStruggleDir = null;
    held.state.gripSway = 0;
    if (held.state.mode === 'dragged') held.state.mode = held.state.grounded ? 'ground' : 'air';
    held = null;
  }

  function reset() {
    release(); resetOfficers(); phase('off'); retry = 1; wasDown = false;
    group.visible = false;
    if (collider) { world.removeCollider(collider, true); collider = null; }
  }

  function park(player) {
    for (const site of curbSites(city, player.state.position)) {
      van.root.position.set(site.x, 0, site.z); van.root.rotation.y = site.yaw;
      door.set(site.x - Math.sin(site.yaw) * DOOR_OFFSET, 0, site.z - Math.cos(site.yaw) * DOOR_OFFSET);
      if (!groundClear(point(van.root.position), water, 3.7) || !groundClear(point(door), water, 1)) continue;
      if (world.intersectionWithShape(sweepOrigin.set(site.x, 1.16, site.z), van.root.quaternion, parkingBox,
        flags, undefined, player.collider, player.body)) continue;
      collider = world.createCollider(RAPIER.ColliderDesc.cuboid(1.06, 1.10, 2.40)
        .setTranslation(site.x, 1.15, site.z).setRotation(van.root.quaternion));
      group.visible = true; center.copy(door); heading = site.yaw + Math.PI;
      wasDown = false; snapFormation();
      opening = 0; phase('watch');
      return true;
    }
    return false;
  }

  function passable(a, b, player) {
    sweepOrigin.set(a[0], 1.13, a[1]); sweepDelta.set(b[0] - a[0], 0, b[1] - a[1]);
    if (!sweepDelta.lengthSq()) return !world.intersectionWithShape(sweepOrigin, IDENTITY, clearance, flags, undefined, player.collider, player.body);
    return !world.castShape(sweepOrigin, IDENTITY, sweepDelta, clearance, 0, 1, true, flags, undefined, player.collider, player.body);
  }

  function path(from, to, player) {
    return findGroundPath(point(from), point(to), water, clearance.radius, (a, b) => passable(a, b, player));
  }

  function walk(from, speed, dt) {
    while (route.length && Math.hypot(route[0][0] - from.x, route[0][1] - from.z) < .07) route.shift();
    if (!route.length) return velocity.set(0, 0, 0);
    velocity.set(route[0][0] - from.x, 0, route[0][1] - from.z).multiplyScalar(1 / dt).clampLength(0, speed);
    if (velocity.lengthSq()) heading = Math.atan2(velocity.x, velocity.z);
    return velocity;
  }

  function spawnOfficerFallBody(o, pos, vel, angvel, hitLocalPoint = null, hitOrigin = null) {
    const rag = ragdolls?.spawn({
      position: pos,
      rotation: o.rotation,
      velocity: vel,
      angvel,
      scale: o.appearance.height / 1.8,
      width: o.appearance.width,
      collisionGroups: NPC_GROUPS,
      hitLocalPoint,
      hitOrigin,
    });
    if (rag) {
      o.ragdoll = rag;
      o.ragdollPose = rag.samplePose();
      o.ragdollRest = null;
      o.body = rag.torso;
      o.collider = rag.torsoCollider;
      for (const h of rag.handles) officerHandles.add(h);
      return;
    }
    o.ragdoll = null;
    o.ragdollPose = null;
    o.ragdollRest = null;
    o.body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(pos.x, pos.y, pos.z).setRotation(o.rotation)
      .setCcdEnabled(true).setLinearDamping(0.30).setAngularDamping(1.05));
    o.collider = world.createCollider(RAPIER.ColliderDesc.capsule(o.halfHeight - o.radius, o.radius)
      .setMass(o.mass).setFriction(0.85).setRestitution(0.08).setCollisionGroups(NPC_GROUPS), o.body);
    officerHandles.add(o.collider.handle);
    o.body.setLinvel(vel, true);
    o.body.setAngvel(angvel, true);
  }

  function scatterOfficer(o, vx, vy, vz, angvel, hitOrigin = null) {
    o.tetherHeld = false;
    if (o.mode === 'walk') {
      o.position.y = Math.max(o.halfHeight + 0.08, o.position.y);
      spawnOfficerFallBody(o, o.position, { x: vx, y: vy, z: vz }, angvel, null, hitOrigin);
    } else if (o.ragdoll) {
      o.ragdoll.fling(vx, vy, vz, angvel);
    } else if (o.body) {
      o.body.setLinvel({ x: vx, y: vy, z: vz }, true);
      o.body.setAngvel(angvel, true);
    }
    o.velocity.set(vx, vy, vz);
    o.mode = 'fall';
    o.fallTime = 0;
    o.impact = Math.max(o.impact || 0, Math.hypot(vx, vy, vz));
    o.settled = 0;
    o.rehitCooldown = 0.35;
    patrolHits++;
  }

  function scatterBoth(fwdX, fwdZ, sideSpeed, backSpeed, upSpeed, hitOrigin = null) {
    const rightX = -fwdZ, rightZ = fwdX;
    for (const o of officers) {
      const side = o.id ? 1 : -1;
      if (o.mode === 'walk' && hitOrigin) {
        o.position.x = hitOrigin.x - fwdX * 0.65 + rightX * side * 0.95;
        o.position.z = hitOrigin.z - fwdZ * 0.65 + rightZ * side * 0.95;
      }
      const vx = fwdX * backSpeed + rightX * side * sideSpeed;
      const vz = fwdZ * backSpeed + rightZ * side * sideSpeed;
      const angvel = { x: (o.id ? 4.8 : -4.8), y: side * 5.8, z: -side * 6.4 };
      scatterOfficer(o, vx, upSpeed, vz, angvel, hitOrigin);
    }
  }

  function advanceOfficers(dt) {
    for (const o of officers) {
      o.rehitCooldown = Math.max(0, o.rehitCooldown - dt);
      if (!o.body) continue;
      if (o.mode === 'fall' && o.ragdoll) o.ragdoll.step(dt);
      o.position.copy(o.body.translation());
      o.rotation.copy(o.body.rotation());
      o.velocity.copy(o.body.linvel());
      if (o.ragdoll) o.ragdollPose = o.ragdoll.samplePose();
      if (o.mode === 'fall') {
        if (o.tetherHeld) { o.settled = 0; continue; }
        o.fallTime += dt;
        const angular = o.body.angvel();
        const resting = (o.velocity.length() < 0.75 && Math.hypot(angular.x, angular.y, angular.z) < 1.2) || (o.ragdoll && o.fallTime > 1.8);
        o.settled = resting ? o.settled + dt : 0;
        if (o.settled > 0.28 && o.fallTime > 0.7) {
          const support = world.castRayAndGetNormal(
            new RAPIER.Ray(o.position, { x: 0, y: -1, z: 0 }),
            o.halfHeight + 0.25, true, fixedOnly, undefined, o.collider, o.body, staticFilter,
          );
          if (support?.normal.y > 0.65) {
            const groundY = o.position.y - support.timeOfImpact;
            if (groundY <= 0.2) {
              const standHeading = Math.atan2(center.x - o.position.x, center.z - o.position.z);
              nextRotation.setFromAxisAngle(UP, standHeading);
              nextPosition.set(o.position.x, groundY + o.halfHeight + 0.015, o.position.z);
              if (!world.intersectionWithShape(nextPosition, nextRotation, o.shape, fixedOnly, undefined, o.collider, o.body, staticFilter)) {
                o.groundY = groundY;
                o.restPosition.copy(o.position);
                o.restRotation.copy(o.rotation);
                o.standPosition.copy(nextPosition);
                o.standRotation.copy(nextRotation);
                o.mode = 'getup';
                o.getup = 0;
                if (o.ragdoll) {
                  o.ragdollRest = o.ragdoll.clonePose();
                  removeOfficerBody(o);
                  o.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased()
                    .setTranslation(o.restPosition.x, o.restPosition.y, o.restPosition.z)
                    .setRotation(o.restRotation));
                  o.collider = world.createCollider(RAPIER.ColliderDesc.capsule(o.halfHeight - o.radius, o.radius)
                    .setMass(o.mass).setFriction(0.85).setRestitution(0.08).setCollisionGroups(NPC_GROUPS), o.body);
                  officerHandles.add(o.collider.handle);
                } else {
                  o.body.setLinvel(ZERO, true);
                  o.body.setAngvel(ZERO, true);
                  o.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
                }
              }
            }
          }
        }
      } else if (o.mode === 'getup') {
        o.getup = Math.min(1, o.getup + dt / 0.75);
        const t = o.getup * o.getup * (3 - 2 * o.getup);
        nextRotation.copy(o.restRotation).slerp(o.standRotation, t);
        axis.copy(UP).applyQuaternion(nextRotation);
        nextPosition.copy(o.restPosition).lerp(o.standPosition, t);
        nextPosition.y = Math.max(nextPosition.y, o.groundY + o.radius + (o.halfHeight - o.radius) * Math.abs(axis.y) + 0.015);
        if (world.intersectionWithShape(nextPosition, nextRotation, o.shape, fixedOnly, undefined, o.collider, o.body, staticFilter)) {
          o.mode = 'fall';
          o.settled = 0;
          o.ragdollRest = null;
          o.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
        } else {
          o.body.setNextKinematicTranslation(nextPosition);
          o.body.setNextKinematicRotation(nextRotation);
        }
        if (o.getup >= 1) {
          removeOfficerBody(o);
          o.ragdollRest = null;
          o.mode = 'walk';
          o.recovering = true;
          o.fallTime = 0;
          o.impact = 0;
          o.velocity.set(0, 0, 0);
        }
      }
    }
  }

  function pose(moving, dt, anyDown = false) {
    const dragging = state.phase === 'drag', chasing = state.phase === 'chase';
    const stepDt = dt || 1 / 60;
    officers.forEach((o, i) => {
      o.previous.copy(o.position);
      if (o.mode !== 'walk') {
        o.gripSide = 0;
        o.moving = false;
        return;
      }
      if (anyDown && !dragging) {
        o.gripSide = 0;
        o.moving = false;
        o.velocity.set(0, 0, 0);
        return;
      }
      const side = i ? 1 : -1, spread = side * (dragging ? .65 : .56), fore = chasing ? side * .23 : 0;
      const tx = center.x + Math.cos(heading) * spread + Math.sin(heading) * fore;
      const ty = o.appearance.height / 2;
      const tz = center.z - Math.sin(heading) * spread + Math.cos(heading) * fore;
      if (o.recovering && !dragging) {
        const moveX = chasing ? velocity.x * stepDt : 0;
        const moveZ = chasing ? velocity.z * stepDt : 0;
        o.position.x += moveX;
        o.position.z += moveZ;
        const dx = tx - o.position.x, dz = tz - o.position.z;
        const dist = Math.hypot(dx, dz);
        const catchup = (chasing ? 7.5 : 5.5) * stepDt;
        if (dist <= catchup || dist >= 45) {
          o.position.set(tx, ty, tz);
          o.rotation.setFromAxisAngle(UP, heading);
          o.moving = moving;
          o.recovering = false;
        } else {
          const sx = (dx / dist) * catchup, sz = (dz / dist) * catchup;
          o.position.x += sx;
          o.position.z += sz;
          o.position.y = ty;
          const faceX = moveX + sx, faceZ = moveZ + sz;
          if (Math.hypot(faceX, faceZ) > 1e-4) o.rotation.setFromAxisAngle(UP, Math.atan2(faceX, faceZ));
          o.moving = true;
        }
      } else {
        o.recovering = false;
        o.position.set(tx, ty, tz);
        o.rotation.setFromAxisAngle(UP, heading);
        o.moving = moving;
      }
      o.gripSide = dragging ? -side : 0;
      o.cadence = chasing ? 14 : 7;
      if (dt > 0) o.velocity.subVectors(o.position, o.previous).multiplyScalar(1 / dt);
    });
    model.render(time); van.setOpen(opening);
  }

  function finish(message) {
    release(); phase('rest'); onMessage(message);
  }

  function grab(player) {
    const p = player.state.position;
    const back = path(p, door, player);
    if (!back) return false;
    phase('drag'); route = back;
    let length = 0, prev = point(p);
    for (const waypoint of route) { length += Math.hypot(waypoint[0] - prev[0], waypoint[1] - prev[1]); prev = waypoint; }
    dragSpeed = THREE.MathUtils.clamp(length / 7.5, .25, 4.2);
    player.reset(p);
    held = player;
    player.state.grabbed = true;
    player.state.grabDragVel = velocity;
    player.state.grounded = true;
    player.state.mode = 'dragged';
    tetherActive = false; tetherTime = 0; tetherAirTime = 0;
    center.copy(p);
    Object.assign(state, {
      tethered: false, tetherAir: 0, struggle: 0, canTether: !!player.state.candidateAnchor,
      feedback: '', distance: distance(p, door),
    });
    return true;
  }

  function drag(dt, player) {
    const p = player.state.position;
    age += dt;
    walk(p, dragSpeed, dt);
    player.state.grabbed = true;
    player.state.grabDragVel = velocity;
    player.update(dt);

    const s = player.state;
    state.canTether = !!s.candidateAnchor;
    state.struggle = s.anchor ? 0 : (s.grabStruggle || 0);

    // 1. WASD + Space struggle tugs: shove & scatter both officers outward in ragdoll.
    if (state.struggle >= 1) {
      const dir = s.grabStruggleDir;
      const hLen = dir ? Math.hypot(dir.x, dir.z) : 0;
      const fwdX = hLen > 0.05 ? dir.x / hLen : -Math.sin(heading);
      const fwdZ = hLen > 0.05 ? dir.z / hLen : -Math.cos(heading);
      const pScale = s.scale || 1;
      const jumpScale = Math.pow(pScale, 0.78);
      scatterBoth(fwdX, fwdZ, 7.8, -3.8, 4.8, p);
      player.body.setLinvel({
        x: fwdX * 11.5 * pScale,
        y: 6.2 * jumpScale,
        z: fwdZ * 11.5 * pScale,
      }, true);
      s.velocity.set(fwdX * 11.5 * pScale, 6.2 * jumpScale, fwdZ * 11.5 * pScale);
      s.speed = s.velocity.length();
      s.heading = Math.atan2(fwdX, fwdZ);
      s.grounded = false;
      finish('Вирвались із хватки! Патруль розкидало.');
      return;
    }

    // 2. LMB tether pull: drag both officers in ragdoll; >=1.0s airborne snaps the grip & scatters them.
    if (s.anchor) {
      if (!tetherActive) {
        tetherActive = true;
        tetherTime = 0;
        tetherAirTime = 0;
        for (const o of officers) {
          o.tetherHeld = true;
          if (o.mode === 'walk') {
            o.position.y = Math.max(o.halfHeight + 0.08, o.position.y);
            spawnOfficerFallBody(o, o.position, { x: s.velocity.x, y: Math.max(1.2, s.velocity.y), z: s.velocity.z }, { x: 0, y: 0, z: 0 }, null, p);
            o.mode = 'fall';
          }
          o.fallTime = 0;
          o.settled = 0;
        }
      }
      tetherTime += dt;
      const airborne = !s.grounded || p.y > 1.32;
      if (airborne) tetherAirTime += dt;
      state.tethered = true;
      state.tetherAir = THREE.MathUtils.clamp(tetherAirTime / 1.0, 0, 1);

      const dx = s.anchor.x - p.x, dy = s.anchor.y - p.y, dz = s.anchor.z - p.z;
      const dLen = Math.hypot(dx, dy, dz) || 1;
      const px = dx / dLen, py = dy / dLen, pz = dz / dLen;
      const hLen = Math.hypot(dx, dz) || 1;
      const fx = dx / hLen, fz = dz / hLen;
      const rx = -fz, rz = fx;
      for (const o of officers) {
        const side = o.id ? 1 : -1;
        const targetPos = {
          x: p.x - fx * 1.25 + rx * side * 0.68,
          y: Math.max(0.75, p.y - 0.72),
          z: p.z - fz * 1.25 + rz * side * 0.68,
        };
        if (o.ragdoll) o.ragdoll.dragToward(targetPos, s.velocity, 14.5);
        else if (o.body) o.body.setLinvel({
          x: s.velocity.x + (targetPos.x - o.position.x) * 9,
          y: s.velocity.y + (targetPos.y - o.position.y) * 9,
          z: s.velocity.z + (targetPos.z - o.position.z) * 9,
        }, true);
      }

      if (tetherAirTime >= 1.0 || tetherTime >= 2.2) {
        scatterBoth(fx, fz, 7.8, -2.6, 4.4, p);
        const cur = player.body.linvel();
        player.body.setLinvel({
          x: cur.x + px * 6.0,
          y: Math.max(cur.y + 4.0, 9.0),
          z: cur.z + pz * 6.0,
        }, true);
        finish('Натяг зірвав хватку! Патруль розкидало.');
        return;
      }

      state.distance = distance(p, door);
      state.feedback = 'Тягни вгору — тримай натяг!';
      center.copy(p);
      return;
    }

    // 3. Player let go of LMB early before snapping the grip.
    if (tetherActive) {
      tetherActive = false;
      state.tethered = false;
      state.tetherAir = 0;
      if (tetherAirTime >= 0.9 || p.y > 5.5) {
        const fx = Math.sin(s.heading || heading), fz = Math.cos(s.heading || heading);
        scatterBoth(fx, fz, 5.2, -1.8, 2.8, p);
        finish('Хватку зірвано!');
        return;
      }
      for (const o of officers) {
        o.tetherHeld = false;
        removeOfficerBody(o);
        o.mode = 'walk';
        o.fallTime = 0;
        o.settled = 0;
      }
      tetherTime = 0;
      tetherAirTime = 0;
      state.feedback = 'Тримай зачіп довше, щоб вирватися!';
    } else if (state.struggle > 0) {
      state.feedback = 'Ще ривок WASD + Space — хватка тріщить!';
    } else if (s.candidateAnchor) {
      state.feedback = 'ЛКМ за дах або WASD + Space ривок!';
    } else {
      state.feedback = 'Тисни WASD + Space — розштовхай патруль!';
    }

    state.distance = distance(p, door);
    if (state.distance < .38 && age >= 7.4) {
      const count = confiscate();
      finish(count ? `Дотягли до буса. Забрали всі пачки гривень · −${count}.` : 'Дотягли до буса, а в кишенях порожньо.');
      return;
    }

    center.copy(p);
    player.state.heading = heading;
    player.state.gripSway = Math.sin(age * (6.5 + state.struggle * 10)) * (0.65 + state.struggle * 0.55);

    // A vehicle can move into a previously clear escort route. Release if it pins the group.
    const actual = player.state.velocity;
    lost = state.struggle === 0 && velocity.lengthSq() > .01 && actual.x * velocity.x + actual.z * velocity.z < .08 * velocity.lengthSq() ? lost + dt : 0;
    if (lost > 1.35) finish('На дорозі перешкода. Вдалося вислизнути!');
  }

  function checkPlayerImpact(player) {
    const s = player.state, p = s.position, v = s.velocity;
    const pScale = s.scale || 1;
    const speed = s.speed || v.length();
    const highImpact = (pScale >= 2.2 && speed > 3.5) || (!s.grounded && speed > 13) || (!!s.anchor && speed > 13) || (p.y > 1.35 * pScale && v.y < -6);
    if (!highImpact) return false;
    let hitAny = false;
    const hLen = Math.hypot(v.x, v.z);
    const fx = hLen > 0.5 ? v.x / hLen : Math.sin(s.heading || 0);
    const fz = hLen > 0.5 ? v.z / hLen : Math.cos(s.heading || 0);
    const rx = -fz, rz = fx;
    const impactSpeed = Math.min(26, Math.max(8, speed * 0.55 * Math.min(1.8, Math.sqrt(pScale))));
    for (const o of officers) {
      if (o.mode !== 'walk') continue;
      if (distance(p, o.position) < 2.2 * pScale && Math.abs(p.y - o.position.y) < 2.2 * pScale) {
        const side = o.id ? 1 : -1;
        scatterOfficer(
          o,
          fx * impactSpeed + rx * side * 4.5,
          4.2 + Math.min(4.5, speed * 0.14 * Math.min(1.6, Math.sqrt(pScale))),
          fz * impactSpeed + rz * side * 4.5,
          { x: (o.id ? 4 : -4), y: side * 5, z: -side * 5 },
          p,
        );
        hitAny = true;
      }
    }
    if (hitAny) {
      release();
      phase('rest');
      onMessage(pScale >= 2.2 ? 'Ти завеликий для бусика! Патруль розкидало!' : 'Патруль збито з ніг!');
    }
    return hitAny;
  }

  function checkPigeonTorusImpact(player) {
    const s = player.state;
    if (!s.pigeonTorus) return false;
    const p = s.position;
    const pScale = s.scale || 1;
    const radius = Math.max(3.6, 2.8 * pScale);
    const scaleBoost = Math.min(1.6, Math.sqrt(pScale));
    const radialSpeed = 11.5 * scaleBoost;
    const swirlSpeed = 8.5 * scaleBoost;
    const upSpeed = 8.2 * Math.min(1.5, scaleBoost);
    const triggered = officers.some(o =>
      o.mode === 'walk' &&
      Math.hypot(o.position.x - p.x, o.position.z - p.z) < radius &&
      Math.abs(p.y - o.position.y) < 3.0 * pScale,
    );
    if (!triggered) return false;
    let hitAny = false;
    for (const o of officers) {
      if (o.mode !== 'walk') continue;
      const dx = o.position.x - p.x;
      const dz = o.position.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d < radius + 1.2 && Math.abs(p.y - o.position.y) < 3.0 * pScale) {
        const nx = d > 0.05 ? dx / d : Math.sin(heading + o.id * Math.PI);
        const nz = d > 0.05 ? dz / d : Math.cos(heading + o.id * Math.PI);
        const tx = -nz;
        const tz = nx;
        const side = o.id ? 1 : -1;
        scatterOfficer(
          o,
          nx * radialSpeed + tx * swirlSpeed,
          upSpeed,
          nz * radialSpeed + tz * swirlSpeed,
          { x: side * 7.5, y: side * 11.0, z: -side * 8.5 },
          p,
        );
        hitAny = true;
      }
    }
    if (hitAny) {
      release();
      phase('rest');
      onMessage('Голубиний тор зніс патруль!');
    }
    return hitAny;
  }

  function checkVehicleImpacts(sweeps) {
    if (state.phase === 'off' || !sweeps?.length) return [];
    const results = [];
    for (const sweep of sweeps) {
      const dims = `${sweep.halfW},${sweep.halfH},${sweep.halfL}`;
      if (!cachedVehicleShape || cachedShapeDims !== dims) {
        cachedVehicleShape = new RAPIER.Cuboid(sweep.halfW, sweep.halfH, sweep.halfL);
        cachedShapeDims = dims;
      }
      for (const o of officers) {
        if (o.mode === 'walk') {
          const hit = detectVehicleHit(sweep, o, cachedVehicleShape);
          if (hit) {
            const launch = computeVehicleLaunch(sweep, hit, o);
            const sx = o.position.x + launch.spawnOffset.x;
            const sy = Math.max(o.halfHeight, o.position.y + launch.spawnOffset.y);
            const sz = o.position.z + launch.spawnOffset.z;
            o.position.set(sx, sy, sz);
            spawnOfficerFallBody(o, o.position, launch.velocity, launch.angvel, hit.localHit, sweep.pos);
            o.velocity.set(launch.velocity.x, launch.velocity.y, launch.velocity.z);
            o.mode = 'fall';
            o.fallTime = 0;
            o.impact = hit.speed;
            o.settled = 0;
            o.rehitCooldown = 0.3;
            patrolHits++;
            if (state.phase === 'chase' || state.phase === 'drag') {
              release();
              phase('rest');
            }
            results.push({ carId: sweep.carId, speed: hit.speed, localX: hit.localHit.x, localZ: hit.localHit.z, isPatrol: true });
          }
        } else if (o.mode === 'fall' && o.body && o.rehitCooldown <= 0) {
          const hit = detectVehicleHit(sweep, o, cachedVehicleShape);
          if (hit && hit.speed > 2.2) {
            const cur = o.body.linvel();
            const vy = Math.max(cur.y, 2.8 + Math.min(4.2, hit.speed * 0.25));
            const vxAdd = hit.worldNormal.x * 2.4 + sweep.vel.x * 0.25;
            const vzAdd = hit.worldNormal.z * 2.4 + sweep.vel.z * 0.25;
            const vx = cur.x + vxAdd;
            const vz = cur.z + vzAdd;
            if (o.ragdoll) o.ragdoll.bump(vxAdd, vy, vzAdd);
            else o.body.setLinvel({ x: vx, y: vy, z: vz }, true);
            o.velocity.set(vx, vy, vz);
            o.settled = 0;
            o.rehitCooldown = 0.28;
            o.impact = Math.max(o.impact || 0, hit.speed);
            results.push({ carId: sweep.carId, speed: hit.speed * 0.6, localX: hit.localHit.x, localZ: hit.localHit.z, isPatrol: true, rehit: true });
          }
        }
      }
    }
    return results;
  }

  function step(dt, player, daytime) {
    if (!daytime) { if (state.phase !== 'off') reset(); return false; }
    time += dt; retry -= dt;
    if (state.phase === 'off') {
      if (retry > 0 || !park(player)) { if (retry <= 0) retry = 0.8; return false; }
    }
    advanceOfficers(dt);
    const anyDown = officers.some(o => o.mode !== 'walk');
    if (anyDown) wasDown = true;
    else if (wasDown) {
      wasDown = false;
      reconcileCenter(player);
    }
    const p = player.state.position, s = player.state;
    const waitMilking = Boolean(s.milking && s.milking.progress >= 0.5);
    const street = s.grounded && !s.turret && !s.anchor && s.mode !== 'drive' && s.mode !== 'swim' &&
      p.y > .45 && p.y < s.halfHeight + .75;
    const range = distance(center, p);
    if (state.phase !== 'drag' && !anyDown && distance(door, p) > 115) { reset(); retry = 0.5; return false; }
    velocity.set(0, 0, 0);
    if (checkPigeonTorusImpact(player)) {
      opening = THREE.MathUtils.damp(opening, 0, 5, dt);
      pose(false, dt, true);
      return false;
    }
    if (state.phase === 'drag') drag(dt, player);
    else {
      age += dt;
      if ((state.phase === 'watch' || state.phase === 'chase') && !anyDown && !waitMilking && checkPlayerImpact(player)) {
        pose(false, dt, true);
        return false;
      }
      if (state.phase === 'watch' && !anyDown && age > 0.35 && street && range < 98 && retry <= 0) {
        const toward = path(center, p, player);
        if (toward) { phase('chase'); route = toward; }
        retry = toward ? .35 : .8;
      }
      if (state.phase === 'chase') {
        const pScale = Math.max(s.scale || 1, s.targetScale || 1);
        if (anyDown) {
          phase('rest');
        } else if (!waitMilking && pScale >= 2.2 && street && range < 1.6 * pScale) {
          const fx = Math.sin(s.heading || heading), fz = Math.cos(s.heading || heading);
          scatterBoth(fx, fz, 7.2, 6.5, 5.0, p);
          finish('Ти вже завеликий для бусика! Патруль розбігся.');
          pose(false, dt, true); return false;
        } else if (waitMilking && street && range < 2.4 && passable(point(center), point(p), player)) {
          lost = 0;
          state.waiting = true;
          state.distance = range;
          if (range > 0.05) heading = Math.atan2(p.x - center.x, p.z - center.z);
        } else if (!waitMilking && street && range < 1.1 && passable(point(center), point(p), player) &&
            officers.every(o => o.mode === 'walk' && distance(o.position, p) < 1.9)) {
          if (!grab(player)) finish('Шлях до буса перекрито. Патруль відстав.');
          pose(false, dt, false); return state.phase === 'drag';
        } else {
          state.waiting = false;
          if (retry <= 0) { route = path(center, p, player) || route; retry = .35; }
          lost = street && (route.length || waitMilking) ? 0 : lost + dt;
          if (lost > 5.5 || distance(door, p) > 105) finish('Патруль відстав.');
          else { walk(center, Math.min(20.2, 11.5 + age * 6.5), dt); center.addScaledVector(velocity, dt); state.distance = range; }
        }
      } else if (state.phase === 'rest') {
        if (!anyDown && age >= 2.2) phase('watch');
      }
    }
    opening = THREE.MathUtils.damp(opening, state.phase === 'drag' ? 1 : 0, 5, dt);
    pose(velocity.lengthSq() > .01, dt, officers.some(o => o.mode !== 'walk'));
    return state.phase === 'drag';
  }

  function snapshot() {
    return officers.map(o => ({
      id: o.id,
      mode: o.mode,
      ragdoll: Boolean(o.ragdoll),
      position: o.position.toArray(),
      velocity: o.velocity.toArray(),
      impact: o.impact || 0,
      bodyHandle: o.body?.handle ?? null,
    }));
  }

  function metrics() {
    return {
      patrolHits,
      patrolFalling: officers.filter(o => o.mode === 'fall').length,
      patrolRagdolls: officers.filter(o => o.ragdoll).length,
    };
  }

  function dispose() { reset(); model.dispose(); van.dispose(); group.removeFromParent(); }
  return { state, step, checkVehicleImpacts, snapshot, metrics, reset, dispose };
}
