import * as THREE from 'three';
import { groundClear } from '../life/routes.js';
import { createRagdoll } from '../physics/ragdoll.js';

const REACH = 200, AIR_SPEED = 18, BASE_AIR_ACCEL = 32;
const PLAYER_RAGDOLL_GROUPS = 0x00080001;
const PLAYER_SOLID_GROUPS = 0xfffbfffb; // excludes bit 2 (debris & giant-repelled cars)
const WATER_Y = 0.015;
const FISHING_REACH = 55;
const FISH_SCALE_FACTOR = 1.5;
const MIN_PLAYER_SCALE = 0.15;
const MAX_PLAYER_SCALE = 64;
const GIANT_JUMP_RATE = 1.25;

function movementSpeedScale(scale) {
  return scale > 1 ? 1 + 1.25 * (1 - 1 / Math.sqrt(scale)) : 1;
}

function jumpSpeedScale(scale) {
  return scale > 1 ? Math.min(1.4, scale ** 0.78) : 1;
}

export function createTraversal({ world, RAPIER, camera, scene, city, input, character = 'hero' }) {
  const HEIGHT = 1.05, radius = .35;
  let curHeight = HEIGHT, curRadius = radius, appliedScale = 1;
  const spawn = city.spawn.clone();
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(spawn.x, spawn.y, spawn.z).setCcdEnabled(true)
    .lockRotations());
  let collider = world.createCollider(RAPIER.ColliderDesc.capsule(HEIGHT-radius, radius)
    .setFriction(0).setRestitution(0).setCollisionGroups(PLAYER_SOLID_GROUPS), body);
  let savedColliderGroups = collider.collisionGroups();
  const state = {
    character, halfHeight: HEIGHT,
    scale: 1, targetScale: 1, fishCaught: 0, milkedCount: 0,
    position: spawn.clone(), velocity: new THREE.Vector3(), airSteer: new THREE.Vector3(), heading: 0, speed: 0,
    mode: 'air', grounded: false, anchor: null, candidateAnchor: null,
    milking: null,
    fishingCandidate: null, fishingAnchor: null, fishingPhase: 'idle', fishingBiteProgress: 0,
    fishingEvent: null, justCaughtFish: null,
    droneAim: null, droneAimNear: false, droneCastHeld: false, droneLine: null,
    ropeLength: 0, landImpact: 0, hardLandImpact: 0, waterImpact: 0, waterExit: 0, waterSkim: 0, rollProgress: null, wallNormal: null, message: '',
    turret: null, tram: null, ejectImpulse: null,
    mavicLaunch: null,
    pneumatic: null, pneumaticScale: 1, pneumaticPop: 0,
    knockbackImpulse: null, knockbackOrigin: null, knockbackLocalHit: null, knockbackStrength: 0, knockbackPhase: null, fallProgress: null,
    ragdoll: null,
    grabbed: false, patrolLegSide: 0, grabDragVel: null, grabStruggle: 0, grabStruggleDir: null, grabTetherPull: 0, grabTetherMaxRope: 0, grabTetherEffort: 0,
    actions: {
      wallClimb: false, wallClimbing: false, wallRun: false, wallJump: false,
      mantle: false, tether: false, tetherBurst: false, fish: false,
    },
  };
  const FALL_DURATION = 0.95;
  let wasOnTurret = false;
  let wasSwimming = false;
  let knockbackActive = false, knockbackTimer = 0, fallTimer = 0, knockbackFacing = 0;
  let playerRagdoll = null, ragdollHandles = null, ragdollTime = 0, ragdollLandTime = 0, ragdollSettled = 0, ragdollHasLanded = false;
  let ragdollMinHold = 0.32, ragdollMaxHold = 1.25;
  let lastDt = 1 / 60;
  let attachedCollider = null;
  const attachedNormal = new THREE.Vector3();
  let orbiting = false, orbitSign = 1;
  let tetherBurst = null;
  let regrabDelay = 0, sweepBlockedRope = false;
  let jumpHeld = false, giantJump = false;
  let previousVertical = 0, previousHorizX = 0, previousHorizZ = 0;
  let airPeakY = spawn.y, fallSaveTimer = 0;
  let groundedBeforeStep = false;
  let wallTime = 0, wallUsed = false, wallNormal = null, mantle = null;
  let vault = null, rollTime = 0, rollDur = 0.55, hopWindow = 0;
  let wallClimb = false, climbCooldown = 0, lmbHoldBlocked = false;
  let grabTugCooldown = 0, grabTugKick = 0;
  let fishingPhase = 'idle', fishingTimer = 0, fishingWaitDuration = 1.2, fishingGrace = 0;
  let wasHoldingLmb = false, fishingTargetFish = null, fishingBiteSplashTimer = 0, fishingBiteHoldTimer = 0;
  const fishingFishOrigin = new THREE.Vector3();
  const climbNormal = new THREE.Vector3(), climbDir = new THREE.Vector3(), lastClimbFace = new THREE.Vector3();
  const rotation = { x: 0, y: 0, z: 0, w: 1 }, sweepVelocity = new THREE.Vector3();
  let sweepShape = new RAPIER.Capsule(HEIGHT-radius, radius-.01);
  let clearShape = new RAPIER.Capsule(HEIGHT-radius-.02, radius-.03);

  const raycast = (origin, direction, distance) => world.castRayAndGetNormal(
    new RAPIER.Ray(origin, direction), distance, true, undefined, collider.collisionGroups(), collider, body,
  );
  const position = () => new THREE.Vector3().copy(body.translation());
  const isBuilding = hit => hit && city.colliderBuildings.has(hit.collider.handle);
  const getTramCar = handle => city.skyTram?.anchors.get(handle);
  const tramCarHit = hit => hit && getTramCar(hit.collider.handle);
  const isGrappleTarget = hit => isBuilding(hit) || tramCarHit(hit);
  const groundHit = p => {
    const groundTolerance = giantJump ? 0.05 : Math.min(0.16 * state.scale, 1.5);
    const hit = raycast(p, new THREE.Vector3(0, -1, 0), curHeight + groundTolerance);
    return hit && hit.normal.y > 0.55 ? hit : null;
  };
  const isGrounded = (hit, vy) => !!hit && vy <= Math.min(state.scale, 2) && knockbackTimer <= 0.35;
  const lookDirection = () => {
    const yaw = input.yaw || 0, pitch = input.pitch || 0;
    return new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  };
  const castRangeScale = () => state.scale > 1
    ? 2 * Math.sqrt(state.scale) - 1
    : 1;
  const currentReach = () => REACH * castRangeScale();
  const currentFishingReach = () => FISHING_REACH * castRangeScale();
  const syncScale = (dt, instant = false) => {
    const target = THREE.MathUtils.clamp(state.targetScale || 1, MIN_PLAYER_SCALE, MAX_PLAYER_SCALE);
    state.targetScale = target;
    let nextScale = instant
      ? target
      : THREE.MathUtils.lerp(state.scale || 1, target, 1 - Math.exp(-Math.max(0, dt) * 10));
    if (Math.abs(target - nextScale) < 0.002) nextScale = target;
    state.scale = nextScale;
    if (Math.abs(nextScale - appliedScale) > 1e-4) {
      const prevHeight = curHeight;
      appliedScale = nextScale;
      curHeight = HEIGHT * nextScale;
      curRadius = radius * nextScale;
      state.halfHeight = curHeight;
      const groups = collider.collisionGroups();
      const enabled = collider.isEnabled();
      world.removeCollider(collider, false);
      collider = world.createCollider(
        RAPIER.ColliderDesc.capsule(curHeight - curRadius, curRadius)
          .setFriction(0).setRestitution(0).setCollisionGroups(groups),
        body,
      );
      collider.setEnabled(enabled);
      sweepShape = new RAPIER.Capsule(curHeight - curRadius, Math.max(0.05, curRadius - 0.01 * nextScale));
      clearShape = new RAPIER.Capsule(Math.max(0.05, curHeight - curRadius - 0.02 * nextScale), Math.max(0.04, curRadius - 0.03 * nextScale));
      if (!playerRagdoll && curHeight > prevHeight) {
        const curPos = body.translation();
        const downHit = raycast(curPos, { x: 0, y: -1, z: 0 }, prevHeight + 0.35 * nextScale);
        if (downHit && downHit.timeOfImpact > 1e-4 && downHit.normal.y > 0.55) {
          const groundY = curPos.y - downHit.timeOfImpact;
          const minCenterY = groundY + curHeight + 0.005;
          if (curPos.y < minCenterY) {
            body.setTranslation({ x: curPos.x, y: minCenterY, z: curPos.z }, true);
            world.propagateModifiedBodyPositionsToColliders();
            airPeakY = Math.max(airPeakY, minCenterY);
          }
        } else if (state.grounded || curPos.y < curHeight) {
          const nextY = Math.max(curPos.y + (curHeight - prevHeight), curHeight + 0.005);
          body.setTranslation({ x: curPos.x, y: nextY, z: curPos.z }, true);
          world.propagateModifiedBodyPositionsToColliders();
          airPeakY = Math.max(airPeakY, nextY);
        }
      } else if (!playerRagdoll && curHeight < prevHeight && state.grounded) {
        const curPos = body.translation();
        const nextY = Math.max(curHeight + 0.005, curPos.y - (prevHeight - curHeight));
        body.setTranslation({ x: curPos.x, y: nextY, z: curPos.z }, true);
        world.propagateModifiedBodyPositionsToColliders();
        airPeakY = nextY;
      }
    }
  };
  const cancelFishing = () => {
    if (fishingPhase !== 'idle' || state.fishingAnchor) {
      city.fish?.releaseAttract?.();
    }
    fishingPhase = 'idle';
    fishingTimer = 0;
    fishingTargetFish = null;
    fishingBiteHoldTimer = 0;
    state.fishingPhase = 'idle';
    state.fishingAnchor = null;
    state.fishingBiteProgress = 0;
  };
  const findFishingCandidate = (p) => {
    if (!(city.waterAreas?.length > 0)) return null;
    const look = lookDirection();
    if (look.y >= -0.02) return null;
    const s = state.scale || 1;
    const maxRange = currentFishingReach();
    const minHorizRange = Math.max(1.2, 1.05 * s);
    const origins = camera?.userData?.followActive ? [camera.position, p] : [p];
    for (const origin of origins) {
      if (origin.y <= WATER_Y + 0.02) continue;
      const t = (WATER_Y - origin.y) / look.y;
      if (!(t > 0.2) || t > maxRange + 80 * s) continue;
      if (origin !== p) {
        const camHit = raycast(origin, look, Math.max(0.1, t - 0.15));
        if (isBuilding(camHit)) continue;
      }
      const hx = origin.x + look.x * t;
      const hz = origin.z + look.z * t;
      const dx = hx - p.x;
      const dy = WATER_Y - p.y;
      const dz = hz - p.z;
      const horizDist = Math.hypot(dx, dz);
      const dist = Math.hypot(dx, dy, dz);
      if (horizDist < minHorizRange || dist > maxRange) continue;
      if (dx * look.x + dz * look.z <= 0) continue;
      if (groundClear([hx, hz], city.waterAreas)) continue;
      const dir = new THREE.Vector3(dx, (WATER_Y + 0.14) - p.y, dz);
      const losLen = dir.length();
      if (losLen > 0.5) {
        dir.multiplyScalar(1 / losLen);
        const los = raycast(p, dir, Math.max(0.1, losLen - 0.45));
        if (isBuilding(los)) continue;
      }
      return new THREE.Vector3(hx, WATER_Y, hz);
    }
    return null;
  };
  const findCandidate = (p, support, belowOnly) => {
    const s = state.scale || 1;
    const reach = currentReach();
    const look = lookDirection();
    const minHeight = Math.max(5.5, p.y + 0.6 * s);
    const followActive = camera?.userData?.followActive;
    const canHitBelow = (point, hit) => look.y < 0 && point.y < p.y &&
      (point.y > 5.5 || point.y < p.y - curHeight) &&
      Math.hypot(point.x - p.x, point.z - p.z) > 3 * s &&
      (!support || city.colliderBuildings.get(hit.collider.handle) !== city.colliderBuildings.get(support.handle));

    // 1. Exact crosshair target along the live follow camera ray when reachable from player.
    if (followActive) {
      const camPos = camera.position;
      const camHit = raycast(camPos, look, reach + 35 * s);
      if (isGrappleTarget(camHit)) {
        const tramCar = tramCarHit(camHit);
        const hitPt = tramCar ? tramCar.anchor.clone() : camPos.clone().addScaledVector(look, camHit.timeOfImpact);
        const playerToHit = hitPt.clone().sub(p);
        const dist = playerToHit.length();
        const ahead = camHit.timeOfImpact > p.clone().sub(camPos).dot(look) + 0.5;
        const eligible = tramCar ? !belowOnly && hitPt.y > 4.5 :
          (!belowOnly && hitPt.y > minHeight) || canHitBelow(hitPt, camHit);
        if (eligible && ahead && dist > 3 * s && dist <= reach) {
          const dir = playerToHit.clone().multiplyScalar(1 / dist);
          const los = raycast(p, dir, dist + 0.15);
          if (!los || (tramCar && tramCarHit(los)) || (city.colliderBuildings.get(los.collider.handle) === city.colliderBuildings.get(camHit.collider.handle) && Math.abs(los.timeOfImpact - dist) < 0.85)) {
            return { point: hitPt, collider: camHit.collider, normal: tramCar ? { x: 0, y: 1, z: 0 } : camHit.normal };
          }
        }
      }
    }

    // 2. Direct ray from player center along aim vector.
    if (belowOnly && followActive) return null;
    const direct = raycast(p, look, reach);
    if (isGrappleTarget(direct) && direct.timeOfImpact > 3 * s) {
      const tramCar = tramCarHit(direct);
      const hitPt = tramCar ? tramCar.anchor.clone() : p.clone().addScaledVector(look, direct.timeOfImpact);
      const eligible = tramCar ? !belowOnly && hitPt.y > 4.5 :
        (!belowOnly && hitPt.y > minHeight) || (!followActive && canHitBelow(hitPt, direct));
      if (eligible) {
        return {
          point: hitPt,
          collider: direct.collider,
          normal: tramCar ? { x: 0, y: 1, z: 0 } : direct.normal,
        };
      }
    }

    // 3. Fallback when crosshair misses or exceeds reach: pick the nearest reachable anchor in look direction (or anywhere nearby when grabbed).
    if (belowOnly || (look.y < -0.35 && !state.grabbed && !state.patrolLegSide)) return null;
    const searchAnchors = (minAlignment) => {
      let best = null, bestScore = -Infinity;
      if (city.skyTram?.group.visible) {
        for (const { anchor, collider } of city.skyTram.anchors.values()) {
          const delta = new THREE.Vector3().subVectors(anchor, p);
          const distance = delta.length();
          if (distance < 3 * s || distance > reach || anchor.y <= 4.5) continue;
          const alignment = delta.multiplyScalar(1 / distance).dot(look);
          if (alignment < Math.min(minAlignment, 0.24)) continue;
          const score = alignment * 0.65 - (distance / reach) * 0.75 + 0.22;
          if (score <= bestScore) continue;
          const los = raycast(p, delta, distance - 1.5);
          if (los && !tramCarHit(los)) continue;
          bestScore = score;
          best = { point: anchor.clone(), collider, normal: { x: 0, y: 1, z: 0 } };
        }
      }
      for (const point of city.anchorPoints) {
        const delta = new THREE.Vector3().subVectors(point, p);
        const distance = delta.length();
        if (distance < 3 * s || distance > reach || point.y < Math.max(5.5, p.y + 1 * s)) continue;
        delta.multiplyScalar(1 / distance);
        const alignment = delta.dot(look);
        if (alignment < minAlignment) continue;
        let hit = raycast(p, delta, distance + 0.15);
        let rayDir = delta;
        if (!hit) {
          const sub = new THREE.Vector3(point.x - p.x, point.y - 0.12 - p.y, point.z - p.z);
          const subDist = sub.length();
          if (subDist > 3 * s) {
            sub.multiplyScalar(1 / subDist);
            hit = raycast(p, sub, subDist + 0.15);
            rayDir = sub;
          }
        }
        // The first hit must be at the nominated surface, not another wall on its way.
        if (!isBuilding(hit) || Math.abs(hit.timeOfImpact - distance) > 0.6) continue;
        const score = alignment * 0.65 - (distance / reach) * 0.85 + Math.max(0, delta.y) * 0.08;
        if (score > bestScore) {
          bestScore = score;
          best = { point: p.clone().addScaledVector(rayDir, hit.timeOfImpact), collider: hit.collider, normal: hit.normal };
        }
      }
      return best;
    };

    const forwardBest = searchAnchors(0.35);
    if (forwardBest) return forwardBest;
    if (state.grabbed || state.patrolLegSide) return searchAnchors(-1);
    return null;
  };
  const detach = () => {
    state.anchor = null;
    state.ropeLength = 0;
    attachedCollider = null;
    orbiting = false;
    tetherBurst = null;
  };
  const canTetherBurst = () => !!state.anchor && !state.grabbed && tetherBurst === null &&
    city.colliderBuildings.has(attachedCollider) && state.ropeLength > 8 * state.scale;
  const ropeClear = p => {
    if (getTramCar(attachedCollider)) {
      if (!city.skyTram.group.visible) return false;
      const delta = new THREE.Vector3().subVectors(state.anchor, p);
      const distance = delta.length();
      if (distance < 0.01) return true;
      const hit = raycast(p, delta.multiplyScalar(1 / distance), Math.max(0.05, distance - 1.8));
      return !hit || tramCarHit(hit);
    }
    const delta = new THREE.Vector3().subVectors(state.anchor, p);
    const distance = delta.length();
    if (distance < 0.01) return true;
    const hit = world.castRayAndGetNormal(
      new RAPIER.Ray(p, delta.multiplyScalar(1 / distance)), distance + 0.05, true,
      RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC | RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      collider.collisionGroups(), collider, body,
    );
    return !hit || (city.colliderBuildings.get(hit.collider.handle) === city.colliderBuildings.get(attachedCollider) && (state.grabbed || hit.timeOfImpact >= distance - 0.2));
  };
  const clearPlayerRagdoll = () => {
    if (!playerRagdoll) return;
    playerRagdoll.destroy();
    playerRagdoll = null;
    ragdollHandles = null;
    ragdollTime = 0;
    ragdollLandTime = 0;
    ragdollSettled = 0;
    ragdollHasLanded = false;
    ragdollMinHold = 0.32;
    ragdollMaxHold = 1.25;
    state.ragdoll = null;
    body.setEnabled(true);
    collider.setEnabled(true);
    collider.setCollisionGroups(savedColliderGroups);
    body.setGravityScale(1, true);
    body.wakeUp();
  };
  const spawnPlayerRagdoll = ({
    pos,
    vel,
    angvel,
    facing,
    rotation: customRotation = null,
    hitLocalPoint = null,
    hitOrigin = null,
    landed = false,
    minHold = 0.32,
    maxHold = 1.25,
    restitution = 0.05,
    friction = 0.82,
    linearDamping = 0.24,
    angularDamping = null,
    groundedLinearDamping = { torso: 0.95, limb: 1.20 },
    groundedAngularDamping = { torso: 1.65, limb: 2.65 },
    cohesiveSpin = false,
    activeRecovery = true,
  }) => {
    clearPlayerRagdoll();
    if (collider.isEnabled()) savedColliderGroups = collider.collisionGroups();
    const s = state.scale || 1;
    const scale = (character === 'boxer' ? 1.1 : character === 'lera' ? 0.94 : 1.0) * s;
    const width = character === 'boxer' ? 1.15 : character === 'lera' ? 0.90 : 1.0;
    playerRagdoll = createRagdoll({
      world,
      RAPIER,
      position: pos,
      rotation: customRotation || new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), facing),
      velocity: vel,
      angvel,
      scale,
      width,
      collisionGroups: PLAYER_RAGDOLL_GROUPS,
      hitLocalPoint,
      hitOrigin,
      restitution,
      friction,
      linearDamping,
      angularDamping,
      groundedLinearDamping,
      groundedAngularDamping,
      cohesiveSpin,
      activeRecovery,
      recoveryHeading: facing,
    });
    if (landed) playerRagdoll.setGrounded();
    ragdollHandles = new Set(playerRagdoll.handles);
    ragdollTime = 0;
    ragdollLandTime = 0;
    ragdollSettled = 0;
    ragdollHasLanded = landed;
    ragdollMinHold = minHold;
    ragdollMaxHold = maxHold;
    body.setTranslation(playerRagdoll.torsoPos(), false);
    body.setLinvel(vel, false);
    collider.setCollisionGroups(0);
    collider.setEnabled(false);
    body.setEnabled(false);
    state.position.copy(playerRagdoll.torsoPos());
    state.velocity.copy(vel);
    state.speed = Math.hypot(vel.x, vel.y, vel.z);
    state.ragdoll = playerRagdoll.samplePose();
  };
  const sync = () => {
    if (playerRagdoll) {
      state.position.copy(playerRagdoll.torsoPos());
      state.velocity.copy(playerRagdoll.torsoVel());
      state.speed = state.velocity.length();
      state.ragdoll = playerRagdoll.samplePose();
      body.setTranslation(state.position, false);
      body.setLinvel(state.velocity, false);
      return;
    }
    state.position.copy(body.translation());
    state.velocity.copy(body.linvel());
    state.speed = state.velocity.length();
  };

  function leaveTram() {
    state.tram = null;
    state.mode = 'air';
    body.setGravityScale(1, true);
    collider.setEnabled(true);
    body.wakeUp();
  }

  function interactTram() {
    const tram = city.skyTram;
    if (state.tram) {
      leaveTram();
      const velocity = tram.velocity.clone();
      velocity.x -= Math.cos(tram.heading) * 5;
      velocity.z += Math.sin(tram.heading) * 5;
      velocity.y += 6;
      body.setLinvel(velocity, true);
      regrabDelay = .3;
      lmbHoldBlocked = input.buttons.has(0);
      airPeakY = state.position.y;
      return true;
    }
    if (!tram?.canBoard(state)) return false;
    const from = state.position;
    const to = tram.seat.clone().addScaledVector(new THREE.Vector3(0, 1, 0), curHeight);
    const travel = to.sub(from);
    const distance = travel.length();
    const hit = distance > .05 && world.castRay(
      new RAPIER.Ray(from, travel.normalize()), distance, true,
      RAPIER.QueryFilterFlags.ONLY_FIXED | RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      undefined, collider, body,
    );
    if (hit) return false;
    detach();
    cancelFishing();
    mantle = null; vault = null; rollTime = 0; state.rollProgress = null;
    wallClimb = false; wallNormal = null; wallTime = 0; wallUsed = false;
    state.tram = tram;
    state.mode = 'tram';
    state.grounded = false;
    groundedBeforeStep = false;
    state.candidateAnchor = null;
    state.fishingCandidate = null;
    state.wallNormal = null;
    Object.keys(state.actions).forEach(key => { state.actions[key] = false; });
    input.yaw = tram.heading;
    input.pitch = tram.phase === 'docked' ? .08 : THREE.MathUtils.clamp(-(tram.pitch || 0), -.65, .65);
    body.setGravityScale(0, true);
    collider.setEnabled(false);
    return true;
  }

  function update(dt) {
    lastDt = dt > 0 ? dt : (1 / 60);
    state.airSteer.set(0, 0, 0);
    state.fishingEvent = null;
    state.justCaughtFish = null;
    syncScale(lastDt);
    const s = state.scale || 1;
    const moveScale = movementSpeedScale(s);
    const jumpScale = jumpSpeedScale(s);
    const horizontalJumpScale = Math.min(jumpScale, moveScale);
    if (state.mode !== 'air' || state.knockbackImpulse || state.turret || state.pneumatic) giantJump = false;
    if (state.knockbackImpulse) {
      if (state.tram) leaveTram();
      const imp = state.knockbackImpulse;
      const origin = state.knockbackOrigin;
      const localHit = state.knockbackLocalHit;
      state.knockbackImpulse = null;
      state.knockbackOrigin = null;
      state.knockbackLocalHit = null;
      clearPlayerRagdoll();
      wasOnTurret = false;
      body.setGravityScale(1, true);
      state.turret = null;
      state.mavicLaunch = null;
      state.ejectImpulse = null;
      state.turretReturnPosition = null;
      detach();
      cancelFishing();
      mantle = null; vault = null; rollTime = 0; state.rollProgress = null;
      wallClimb = false; wallNormal = null; wallTime = 0; wallUsed = false;
      regrabDelay = 0.55;
      climbCooldown = 0.55;
      lmbHoldBlocked = true;
      knockbackActive = true;
      knockbackTimer = 0.45;
      fallTimer = 0;
      state.fallProgress = null;
      state.knockbackPhase = 'fly';
      state.grounded = false;
      groundedBeforeStep = false;
      const curPos = body.translation();
      if (origin) {
        const toOriginX = origin.x - curPos.x;
        const toOriginZ = origin.z - curPos.z;
        if (Math.hypot(toOriginX, toOriginZ) > 0.1) knockbackFacing = Math.atan2(toOriginX, toOriginZ);
        else if (Math.hypot(imp.x, imp.z) > 0.1) knockbackFacing = Math.atan2(-imp.x, -imp.z);
        else knockbackFacing = state.heading || 0;
      } else if (Math.hypot(imp.x, imp.z) > 0.1) {
        knockbackFacing = Math.atan2(-imp.x, -imp.z);
      } else {
        knockbackFacing = state.heading || 0;
      }
      state.heading = knockbackFacing;
      state.mode = 'knockback';

      const impMag = Math.hypot(imp.x, imp.y, imp.z);
      if (impMag >= 6.5 * Math.max(1, s * 0.7)) {
        const horizLen = Math.hypot(imp.x, imp.z);
        const ang = horizLen > 0.1
          ? { x: (-imp.z / horizLen) * 4.8, y: 1.6, z: (imp.x / horizLen) * 4.8 }
          : { x: 2.2, y: 1.0, z: 0 };
        spawnPlayerRagdoll({
          pos: curPos,
          vel: imp,
          angvel: ang,
          facing: knockbackFacing,
          hitLocalPoint: localHit || null,
          hitOrigin: origin || null,
        });
      } else {
        body.setLinvel(imp, true);
      }
    }
    if (state.tram) {
      const { seat, heading } = state.tram;
      body.setTranslation({ x: seat.x, y: seat.y + curHeight, z: seat.z }, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      state.heading = heading;
      giantJump = false;
      return;
    }
    if (state.turret) {
      clearPlayerRagdoll();
      wasOnTurret = true;
      state.mavicLaunch = null;
      detach();
      cancelFishing();
      mantle = null; vault = null; rollTime = 0; state.rollProgress = null;
      wallClimb = false; wallNormal = null; wallTime = 0; wallUsed = false;
      const yaw = input.yaw || 0;
      const seat = state.turret.seat || state.turret.pivot;
      const gx = seat.x - Math.sin(yaw) * 0.82 * s;
      const gz = seat.z - Math.cos(yaw) * 0.82 * s;
      const gy = (state.turret.baseY ?? (seat.y - 1.32)) + curHeight;
      body.setGravityScale(0, true);
      body.setTranslation({ x: gx, y: gy, z: gz }, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      world.propagateModifiedBodyPositionsToColliders();
      state.heading = yaw;
      state.grounded = true;
      state.mode = 'turret';
      state.candidateAnchor = null;
      state.fishingCandidate = null;
      state.wallNormal = null;
      Object.keys(state.actions).forEach(key => { state.actions[key] = false; });
      return;
    }
    if (state.pneumatic) {
      clearPlayerRagdoll();
      wasOnTurret = false;
      state.mavicLaunch = null;
      detach();
      cancelFishing();
      mantle = null; vault = null; rollTime = 0; state.rollProgress = null;
      wallClimb = false; wallNormal = null; wallTime = 0; wallUsed = false;
      const pn = state.pneumatic;
      pn.timer -= dt;
      if (pn.timer > 0) {
        const cur = body.translation();
        const alpha = 1 - Math.exp(-dt * 18);
        body.setGravityScale(0, true);
        body.setTranslation({
          x: THREE.MathUtils.lerp(cur.x, pn.from.x, alpha),
          y: THREE.MathUtils.lerp(cur.y, pn.from.y, alpha),
          z: THREE.MathUtils.lerp(cur.z, pn.from.z, alpha),
        }, true);
        body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        world.propagateModifiedBodyPositionsToColliders();
        state.pneumaticScale = Math.max(0.14, pn.timer / (pn.total || 0.36));
        state.grounded = false;
        state.mode = 'air';
        state.candidateAnchor = null;
        state.fishingCandidate = null;
        Object.keys(state.actions).forEach(key => { state.actions[key] = false; });
        sync();
        return;
      }
      body.setGravityScale(1, true);
      state.pneumaticScale = 1;
      const exitY = Math.max(pn.to.y, curHeight + 1.25 * s);
      body.setTranslation({ x: pn.to.x, y: exitY, z: pn.to.z }, true);
      body.setLinvel({ x: pn.velocity.x, y: pn.velocity.y, z: pn.velocity.z }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      world.propagateModifiedBodyPositionsToColliders();
      airPeakY = exitY;
      previousVertical = pn.velocity.y;
      previousHorizX = pn.velocity.x;
      previousHorizZ = pn.velocity.z;
      input.yaw = pn.yaw;
      input.pitch = 0.12;
      state.heading = pn.yaw;
      state.grounded = false;
      groundedBeforeStep = false;
      state.mode = 'air';
      state.pneumatic = null;
      state.pneumaticPop = 1;
      sync();
      return;
    }
    if (playerRagdoll) {
      cancelFishing();
      playerRagdoll.step(dt);
      ragdollTime += dt;
      sync();
      state.heading = knockbackFacing;
      state.mode = 'knockback';
      state.grounded = false;
      state.candidateAnchor = null;
      state.fishingCandidate = null;
      state.wallNormal = null;
      Object.keys(state.actions).forEach(key => { state.actions[key] = false; });
      return;
    }
    if (wasOnTurret) {
      wasOnTurret = false;
      body.setGravityScale(1, true);
      if (state.turretReturnPosition) {
        body.setTranslation(state.turretReturnPosition, true);
        state.turretReturnPosition = null;
        world.propagateModifiedBodyPositionsToColliders();
      }
      if (state.ejectImpulse) {
        body.setLinvel(state.ejectImpulse, true);
        state.ejectImpulse = null;
      }
      groundedBeforeStep = true;
    }
    knockbackTimer = Math.max(0, knockbackTimer - dt);
    if (fallTimer > 0) {
      fallTimer = Math.max(0, fallTimer - dt);
      state.fallProgress = fallTimer > 0 ? 1 - fallTimer / FALL_DURATION : null;
      if (fallTimer === 0) {
        state.knockbackPhase = null;
        state.knockbackStrength = 0;
      }
    } else {
      state.fallProgress = null;
    }
    hopWindow = Math.max(0, hopWindow - dt);
    fallSaveTimer = Math.max(0, fallSaveTimer - dt);
    rollTime = Math.max(0, rollTime - dt);
    state.rollProgress = rollTime ? 1 - rollTime / rollDur : null;
    regrabDelay = Math.max(0,regrabDelay-dt);
    climbCooldown = Math.max(0, climbCooldown - dt);
    grabTugCooldown = Math.max(0, grabTugCooldown - dt);
    grabTugKick = Math.max(0, grabTugKick - dt * 5);
    if (!state.grabbed) {
      state.grabStruggle = 0;
      state.grabStruggleDir = null;
      grabTugKick = 0;
    }
    sweepBlockedRope = false;
    groundedBeforeStep = state.grounded;
    const hadAnchor = !!state.anchor;
    if (state.anchor && getTramCar(attachedCollider)) {
      if (!city.skyTram.group.visible) detach();
      else state.anchor.copy(getTramCar(attachedCollider).anchor);
    }
    const p = position();
    const v = new THREE.Vector3().copy(body.linvel());
    const support = groundHit(p);
    const grounded = isGrounded(support, v.y);
    state.grounded = grounded;
    if (state.milking) {
      const { stand, heading } = state.milking;
      const move = new THREE.Vector3(stand.x - p.x, 0, stand.z - p.z);
      const yaw = move.lengthSq() > 0.16 ? Math.atan2(move.x, move.z) : heading;
      move.clampLength(0, 8 * dt);
      if (dt > 0 && grounded && state.mode === 'ground' && !input.pressed.has('Space') && groundHit(p.clone().add(move))) {
        const turn = yaw - state.heading;
        state.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dt * 16));
        body.setLinvel({ x: move.x / dt, y: v.y, z: move.z / dt }, true);
        state.candidateAnchor = null;
        state.fishingCandidate = null;
        Object.keys(state.actions).forEach(key => { state.actions[key] = false; });
        return;
      }
      state.milking = null;
    }
    const droneCast = !!(state.droneLine || state.droneAimNear || state.droneCastHeld);
    const fishingBlocked = !!(droneCast || state.anchor || wallClimb || state.grabbed || knockbackActive || fallTimer > 0);
    const rawFishCand = !fishingBlocked ? findFishingCandidate(p) : null;
    const candidate = droneCast || fishingPhase !== 'idle' ? null : findCandidate(p, grounded ? support.collider : null, !!rawFishCand);
    state.candidateAnchor = candidate?.point.clone() ?? null;
    const holding = input.buttons.has(0);
    const lmbJustPressed = holding && !wasHoldingLmb;
    wasHoldingLmb = holding;
    if (!holding) { if (state.anchor) detach(); regrabDelay = 0; lmbHoldBlocked = false; }
    if (holding && !lmbHoldBlocked && !state.anchor && candidate && regrabDelay === 0 && knockbackTimer === 0 && fallTimer === 0) {
      cancelFishing();
      if (knockbackActive) {
        knockbackActive = false;
        state.knockbackPhase = null;
        state.knockbackStrength = 0;
      }
      state.anchor = candidate.point.clone();
      attachedCollider = candidate.collider.handle;
      attachedNormal.copy(candidate.normal);
      state.ropeLength = p.distanceTo(state.anchor);
      if (grounded) {
        const launch = state.anchor.clone().sub(p).setY(0).normalize();
        v.addScaledVector(launch, (state.grabbed ? 3.2 : 8) * moveScale);
      }
    }
    if (state.anchor && !ropeClear(p)) { detach(); regrabDelay = 0.2; }
    if (state.anchor && grounded && (state.anchor.y > p.y || getTramCar(attachedCollider)) &&
        (!state.grabbed || (state.grabTetherPull ?? 1) >= 0)) {
      v.y = Math.max(v.y, (state.grabbed ? 4.2 : 8.5) * jumpScale);
      state.grounded = false;
    }

    const yaw = input.yaw || 0;
    const look = lookDirection();
    const forward = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const right = new THREE.Vector3(-Math.cos(yaw), 0, Math.sin(yaw));

    // Fishing targeting & cast/wait/bite/reel state machine (runs only when not grappling buildings)
    fishingGrace = Math.max(0, fishingGrace - dt);
    if (fishingBlocked || state.anchor) {
      cancelFishing();
    }
    const fishCand = !fishingBlocked && !state.anchor && !candidate ? rawFishCand : null;
    state.fishingCandidate = fishCand;
    if (fishingPhase === 'idle') {
      if (lmbJustPressed && !lmbHoldBlocked && !fishingBlocked && !candidate && fishCand && knockbackTimer === 0) {
        fishingPhase = 'cast';
        state.fishingPhase = 'cast';
        state.fishingAnchor = fishCand.clone();
        state.fishingBiteProgress = 0;
        fishingTimer = 0.24;
        fishingGrace = 0.30;
        fishingWaitDuration = 0.9 + Math.random() * 0.65;
        fishingTargetFish = null;
        fishingBiteHoldTimer = 0;
        fishingBiteSplashTimer = 0;
        state.fishingEvent = 'cast';
        city.splashes?.emitBullet?.({ x: state.fishingAnchor.x, z: state.fishingAnchor.z });
      }
    } else {
      const anchorDist = state.fishingAnchor ? p.distanceTo(state.fishingAnchor) : Infinity;
      if (anchorDist > currentFishingReach() * 1.25) {
        cancelFishing();
      } else if (fishingPhase === 'cast') {
        fishingTimer -= dt;
        const res = city.fish?.attractTo?.(state.fishingAnchor.x, state.fishingAnchor.z, dt);
        if (res?.fish) fishingTargetFish = res.fish;
        if (fishingTimer <= 0) {
          fishingPhase = 'wait';
          state.fishingPhase = 'wait';
          fishingTimer = 0;
          city.splashes?.emitTreadRipple?.({ x: state.fishingAnchor.x, z: state.fishingAnchor.z });
        }
      } else if (fishingPhase === 'wait') {
        fishingTimer += dt;
        const res = city.fish?.attractTo?.(state.fishingAnchor.x, state.fishingAnchor.z, dt);
        if (res?.fish) fishingTargetFish = res.fish;
        if (lmbJustPressed && fishingGrace <= 0) {
          cancelFishing();
        } else if ((res?.arrived && fishingTimer >= 0.4) || fishingTimer >= fishingWaitDuration) {
          fishingPhase = 'bite';
          state.fishingPhase = 'bite';
          fishingTimer = 2.6;
          fishingBiteSplashTimer = 0.22;
          fishingBiteHoldTimer = 0;
          state.fishingBiteProgress = 0;
          state.fishingEvent = 'bite';
          city.splashes?.emitBullet?.({ x: state.fishingAnchor.x, z: state.fishingAnchor.z });
        }
      } else if (fishingPhase === 'bite') {
        fishingTimer -= dt;
        state.fishingBiteProgress = THREE.MathUtils.clamp(1 - fishingTimer / 2.6, 0, 1);
        fishingBiteSplashTimer -= dt;
        if (fishingBiteSplashTimer <= 0) {
          fishingBiteSplashTimer = 0.28;
          city.splashes?.emitBullet?.({ x: state.fishingAnchor.x, z: state.fishingAnchor.z });
        }
        const res = city.fish?.attractTo?.(state.fishingAnchor.x, state.fishingAnchor.z, dt);
        if (res?.fish) fishingTargetFish = res.fish;
        if (holding) fishingBiteHoldTimer += dt;
        else fishingBiteHoldTimer = 0;
        if (lmbJustPressed || fishingBiteHoldTimer >= 0.55) {
          fishingPhase = 'reel';
          state.fishingPhase = 'reel';
          fishingTimer = 0.42;
          fishingFishOrigin.copy(state.fishingAnchor);
          city.splashes?.emitExit?.({ x: state.fishingAnchor.x, z: state.fishingAnchor.z, vy: 7 * Math.min(2.5, s) });
        } else if (fishingTimer <= 0) {
          fishingPhase = 'wait';
          state.fishingPhase = 'wait';
          fishingTimer = 0;
          fishingWaitDuration = 0.95 + Math.random() * 0.55;
          state.fishingBiteProgress = 0;
        }
      } else if (fishingPhase === 'reel') {
        fishingTimer -= dt;
        const reelT = THREE.MathUtils.clamp(1 - fishingTimer / 0.42, 0, 1);
        const targetDest = p.clone().addScaledVector(forward, 1.05 * s);
        targetDest.y = Math.max(WATER_Y + 0.4 * s, p.y + 0.1 * s);
        state.fishingAnchor.lerpVectors(fishingFishOrigin, targetDest, reelT);
        state.fishingAnchor.y += Math.sin(reelT * Math.PI) * 1.45 * Math.min(3, s);
        if (fishingTargetFish && city.fish?.startReel) {
          city.fish.startReel(fishingTargetFish, state.fishingAnchor, 0.7 - reelT * 0.45);
        }
        if (fishingTimer <= 0) {
          const caughtInfo = city.fish?.catchFish?.(fishingTargetFish) || { species: 'carp', label: 'Короп', length: 0.9 };
          state.fishCaught += 1;
          const prevScale = state.targetScale || 1;
          state.targetScale = Math.max(MIN_PLAYER_SCALE, prevScale / FISH_SCALE_FACTOR);
          state.justCaughtFish = {
            fishCaught: state.fishCaught,
            scale: state.targetScale,
            prevScale,
            ...caughtInfo,
          };
          fishingPhase = 'idle';
          state.fishingPhase = 'idle';
          state.fishingAnchor = null;
          state.fishingBiteProgress = 0;
          fishingTargetFish = null;
        }
      }
    }

    const previousHeading = state.heading;
    const move = new THREE.Vector3();
    const stick = input.touch;
    if (stick?.magnitude) {
      move.addScaledVector(forward, stick.forward).addScaledVector(right, stick.x);
    } else {
      if (input.keys.has('KeyW')) move.add(forward);
      if (input.keys.has('KeyS')) move.sub(forward);
      if (input.keys.has('KeyD')) move.add(right);
      if (input.keys.has('KeyA')) move.sub(right);
    }
    const moving = move.lengthSq() > 0;
    if (moving) {
      move.normalize();
      if (!wallClimb && !knockbackActive && fallTimer === 0 && !state.grabbed) state.heading = Math.atan2(move.x, move.z);
    }
    const jump = input.pressed.has('Space');
    const spaceHeld = input.keys.has('Space');
    const jumpHeldBefore = jumpHeld;
    if (jump && !jumpHeld && grounded && !state.anchor && !wallClimb && !knockbackActive && fallTimer === 0 && !state.grabbed) {
      giantJump = s >= 7.5 && state.mode !== 'swim';
      v.y = 11.05 * jumpScale * (giantJump ? GIANT_JUMP_RATE : 1);
      state.grounded = false;
      rollTime = 0; state.rollProgress = null;
    }
    jumpHeld = jump;

    if (grounded && !wallClimb) { wallUsed = false; wallTime = 0; wallNormal = null; }
    if (state.anchor && !wallClimb && !(moving && jump && !jumpHeldBefore && !grounded && hadAnchor)) {
      mantle = null; wallNormal = null; wallClimb = false;
    }
    const forwardHeld = input.keys.has('KeyW');
    const clearPath = (from, delta) => !world.castShape(from, rotation, delta, clearShape, 0, 1, true, undefined, collider.collisionGroups(), collider, body);
    if (!state.droneLine && !vault && s <= 1.05 && !state.grabbed && grounded && moving && !state.anchor && !wallClimb && !mantle && !jump && !knockbackActive && fallTimer === 0 && v.dot(move) > 3 * s) {
      const foot = p.clone(); foot.y -= curHeight - 0.25 * s;
      const obstacle = raycast(foot, move, curRadius + 0.8 * s);
      if (obstacle && !city.destructibles?.byCollider?.has(obstacle.collider.handle) && Math.abs(obstacle.normal.y) < 0.2 && move.dot(obstacle.normal) < -0.5) {
        const topProbe = foot.clone().addScaledVector(move, obstacle.timeOfImpact + 0.1 * s);
        topProbe.y += 1.8 * s;
        const topHit = raycast(topProbe, new THREE.Vector3(0, -1, 0), 1.8 * s);
        const rise = topHit ? topProbe.y - topHit.timeOfImpact - (p.y - curHeight) : 0;
        if (topHit && topHit.collider.handle === obstacle.collider.handle && topHit.normal.y > 0.8 && rise > 0.3 * s && rise < 1.6 * s) {
          const above = p.clone(); above.y += rise + 0.12 * s;
          for (let d = obstacle.timeOfImpact + curRadius + 0.3 * s; d <= obstacle.timeOfImpact + 4 * s; d += 0.25 * s) {
            const end = above.clone().addScaledVector(move, d);
            const support = raycast(end, new THREE.Vector3(0, -1, 0), curHeight + rise + 0.35 * s);
            if (!support || support.collider.handle === obstacle.collider.handle || support.normal.y < 0.8) continue;
            if (clearPath(p, above.clone().sub(p)) && clearPath(above, end.clone().sub(above))) {
              vault = { above, end, momentum: new THREE.Vector3(v.x, 0, v.z), speed: Math.max(5 * s, Math.hypot(v.x, v.z)) };
              rollTime = 0; state.rollProgress = null;
            }
            break;
          }
        }
      }
    }
    if (vault && (state.anchor || jump || !moving)) vault = null;
    const canMantle = (wall, intoDir, sideDir, climbVault = false, assist = false) => {
      const landing = p.clone().addScaledVector(intoDir, wall.timeOfImpact + 0.55 * s);
      landing.y += 2.2 * s;
      const roof = raycast(landing, new THREE.Vector3(0, -1, 0), 2.8 * s);
      if (!roof || city.colliderBuildings.get(roof.collider.handle) !== city.colliderBuildings.get(wall.collider.handle) || roof.normal.y <= 0.8) return null;
      landing.y -= roof.timeOfImpact - curHeight - 0.05 * s;
      const rise = landing.y - p.y;
      const minRise = climbVault ? -0.35 * s : 0.1 * s;
      const handGap = landing.y - curHeight - 0.05 * s - (p.y + curHeight);
      if (rise <= minRise || (assist ? handGap < -0.15 * s || handGap > 0.35 * s : rise >= 2.2 * s)) return null;
      const top = new THREE.Vector3(p.x, Math.max(p.y, landing.y), p.z);
      const side = sideDir.clone().multiplyScalar(0.25 * s);
      const supported = [-1, 1].every(sign => {
        const probe = landing.clone().addScaledVector(side, sign);
        const roofHit = raycast(probe, new THREE.Vector3(0, -1, 0), curHeight + 0.25 * s);
        return roofHit && city.colliderBuildings.get(roofHit.collider.handle) === city.colliderBuildings.get(roof.collider.handle) && roofHit.normal.y > 0.8;
      });
      if (!supported || !clearPath(p, top.clone().sub(p)) || !clearPath(top, landing.clone().sub(top))) return null;
      const momentum = climbVault
        ? intoDir.clone().multiplyScalar(5.5 * moveScale).addScaledVector(sideDir, v.dot(sideDir) * 0.45)
        : new THREE.Vector3(v.x, 0, v.z);
      return { landing, height: landing.y, momentum, maxSpeed: (climbVault ? 7.5 : 5) * moveScale };
    };
    const tryMantle = (wall, intoDir, sideDir, climbVault = false, assist = false) => {
      const next = canMantle(wall, intoDir, sideDir, climbVault, assist);
      if (!next) return false;
      mantle = next;
      wallNormal = null;
      wallClimb = false;
      return true;
    };

    if (!state.anchor && !mantle && !wallClimb && !knockbackActive && fallTimer === 0 && jump && !jumpHeldBefore && !grounded && forwardHeld) {
      const wall = raycast(p, forward, 0.8 * s);
      if (isBuilding(wall) && Math.abs(wall.normal.y) < 0.2) {
        tryMantle(wall, forward, new THREE.Vector3(-forward.z, 0, forward.x), false);
      }
    }

    if (!state.droneLine && !state.grabbed && !state.anchor && !mantle && !vault && !wallClimb && !wallNormal && !knockbackActive && fallTimer === 0 && !grounded && forwardHeld && move.dot(forward) > 0.5 && !spaceHeld && v.y <= 1 * s && v.dot(forward) > 0.5 * moveScale) {
      const wall = raycast(p, forward, curRadius + 0.7 * s);
      if (isBuilding(wall) && Math.abs(wall.normal.y) < 0.2 && forward.dot(wall.normal) < -0.5) {
        tryMantle(wall, forward, new THREE.Vector3(-forward.z, 0, forward.x), false, true);
      }
    }

    const wallJumpFromRun = wallNormal && !wallClimb && jump && !jumpHeldBefore;
    let climbWallHit = null, justLatchedClimb = false;
    if (wallClimb && (state.anchor || mantle || state.grabbed)) {
      wallClimb = false;
      wallNormal = null;
      climbCooldown = 0.14;
    } else if (wallClimb && jump && !jumpHeldBefore) {
      const outward = v.dot(climbNormal);
      v.addScaledVector(climbNormal, 6.5 * horizontalJumpScale - Math.min(0, outward));
      v.y = Math.max(8.5 * jumpScale, Math.min(13 * jumpScale, Math.max(0, v.y) * 0.5 + 7.5 * jumpScale));
      wallClimb = false;
      wallNormal = null;
      climbCooldown = 0.25;
      if (Math.hypot(v.x, v.z) > 0.5) state.heading = Math.atan2(v.x, v.z);
      state.mode = 'air';
    } else if (!state.grabbed && (wallClimb || ((!state.anchor || hadAnchor) && !mantle && !knockbackActive && fallTimer === 0 && jump && !jumpHeldBefore && climbCooldown === 0 && !wallJumpFromRun && (!grounded || moving)))) {
      const probeRange = curRadius + 0.65 * s;
      if (wallClimb) {
        const into = climbNormal.clone().negate();
        const lowerOrigin = p.clone().add(new THREE.Vector3(0, -curHeight * 0.42, 0));
        const chestOrigin = p.clone().add(new THREE.Vector3(0, curHeight * 0.45, 0));
        const direct = raycast(p, into, probeRange + 0.15 * s);
        const lower = raycast(lowerOrigin, into, probeRange + 0.15 * s);
        const chest = raycast(chestOrigin, into, probeRange + 0.15 * s);
        const horizVel = new THREE.Vector3(v.x, 0, v.z);
        if (horizVel.lengthSq() > 0.2) {
          const hDir = horizVel.clone().normalize();
          const insideCorner = raycast(p, hDir, curRadius + 0.55 * s);
          if (isBuilding(insideCorner) && Math.abs(insideCorner.normal.y) < 0.2 &&
              insideCorner.normal.x * climbNormal.x + insideCorner.normal.z * climbNormal.z < 0.65) {
            climbWallHit = insideCorner;
          }
        }
        if (!climbWallHit && isBuilding(direct) && Math.abs(direct.normal.y) < 0.2) {
          climbWallHit = direct;
        }
        if (!climbWallHit && isBuilding(lower) && Math.abs(lower.normal.y) < 0.2) {
          climbWallHit = lower;
        }
        if (!climbWallHit && !direct && horizVel.lengthSq() > 0.2) {
          const tang = horizVel.clone().normalize();
          const clearStep = p.clone().addScaledVector(into, curRadius + 0.45 * s);
          const wrapDir = tang.clone().multiplyScalar(-0.85).addScaledVector(climbNormal, 0.25).normalize();
          const corner = raycast(clearStep, wrapDir, curRadius + 0.9 * s);
          if (isBuilding(corner) && Math.abs(corner.normal.y) < 0.2) climbWallHit = corner;
        }
        // Cresting a roof edge while climbing upward seamlessly vaults onto the roof.
        if (climbWallHit && (!chest || !isBuilding(chest)) && (climbDir.y > 0.15 || v.y > 1.2)) {
          const wallSide = new THREE.Vector3().crossVectors(into, new THREE.Vector3(0, 1, 0)).normalize();
          if (tryMantle(climbWallHit, into, wallSide, true)) {
            climbWallHit = null;
          }
        }
        if (climbWallHit) {
          const targetNormal = new THREE.Vector3(climbWallHit.normal.x, 0, climbWallHit.normal.z).normalize();
          const normalRate = climbWallHit === direct ? 60 : 18;
          climbNormal.lerp(targetNormal, 1 - Math.exp(-dt * normalRate)).normalize();
          wallNormal = climbNormal.clone();
        } else if (!mantle) {
          wallClimb = false;
          wallNormal = null;
          climbCooldown = 0.12;
        }
      } else {
        const lookHoriz = new THREE.Vector3(look.x, 0, look.z);
        if (lookHoriz.lengthSq() > 1e-4) lookHoriz.normalize();
        const vHoriz = new THREE.Vector3(v.x, 0, v.z);
        const vHorizNorm = vHoriz.lengthSq() > 0.25 ? vHoriz.clone().normalize() : null;
        if (grounded) {
          const upper = p.clone().add(new THREE.Vector3(0, 1.8 * s, 0));
          for (const dir of [lookHoriz.lengthSq() > 0.5 ? lookHoriz : null, move].filter(Boolean)) {
            const wall = raycast(p, dir, probeRange + 0.1 * s);
            if (isBuilding(wall) && Math.abs(wall.normal.y) < 0.2 && dir.dot(wall.normal) < -0.35 && isBuilding(raycast(upper, dir, probeRange + 0.3 * s))) {
              climbWallHit = wall;
              break;
            }
          }
        } else {
          const probes = [];
          if (vHorizNorm) probes.push(vHorizNorm);
          if (lookHoriz.lengthSq() > 0.5) probes.push(lookHoriz);
          if (moving) probes.push(move);
          if (!moving || forward.dot(move) < 0.95) probes.push(forward);
          const baseProbe = moving ? move : forward;
          for (const angle of [0.55, -0.55, 1.1, -1.1, Math.PI / 2, -Math.PI / 2]) {
            const c = Math.cos(angle), sn = Math.sin(angle);
            probes.push(new THREE.Vector3(baseProbe.x * c - baseProbe.z * sn, 0, baseProbe.x * sn + baseProbe.z * c));
          }
          for (const dir of probes) {
            const wall = raycast(p, dir, probeRange);
            if (isBuilding(wall) && Math.abs(wall.normal.y) < 0.2 &&
                (!moving || move.dot(wall.normal) < 0.25 || (vHorizNorm && vHorizNorm.dot(wall.normal) < -0.15) || lookHoriz.dot(wall.normal) < -0.15)) {
              climbWallHit = wall;
              break;
            }
          }
        }
        if (climbWallHit) {
          if (state.anchor) {
            detach();
            regrabDelay = 0.25;
            lmbHoldBlocked = true;
          }
          cancelFishing();
          climbNormal.set(climbWallHit.normal.x, 0, climbWallHit.normal.z).normalize();
          wallClimb = true;
          justLatchedClimb = true;
          wallNormal = climbNormal.clone();
          wallUsed = true;
          state.grounded = false;
          lastClimbFace.copy(climbNormal).negate();
        }
      }
    }

    if (!state.droneLine && !wallClimb && !state.grabbed && !state.anchor && !mantle && !knockbackActive && fallTimer === 0 && !grounded && forwardHeld && (!wallUsed || wallNormal)) {
      const sides = [right, right.clone().negate()];
      const wall = sides.map(side => raycast(p, side, curRadius + 0.3 * s)).find(hit => isBuilding(hit) && Math.abs(hit.normal.y) < 0.2 && Math.abs(move.dot(hit.normal)) < 0.65);
      if (wall && wallTime < 1.2) {
        wallNormal = new THREE.Vector3().copy(wall.normal);
        wallUsed = true;
        wallTime += dt;
      } else wallNormal = null;
    } else if (!mantle && !wallClimb) wallNormal = null;

    if (vault) {
      if (!vault.crossing && p.y >= vault.above.y - 0.08 * s) vault.crossing = true;
      const target = vault.crossing ? vault.end : vault.above;
      const delta = target.clone().sub(p);
      if (!clearPath(p, delta)) vault = null;
      else if (delta.length() < 0.08 * s) {
        v.x = vault.momentum.x; v.z = vault.momentum.z;
        vault = null;
      } else {
        v.copy(delta.normalize().multiplyScalar(Math.min(vault.speed, delta.length() / dt)));
        v.y -= world.gravity.y * dt;
        state.grounded = false;
        state.mode = 'vault';
      }
    }
    if (mantle && !vault) {
      const target = p.y < mantle.height - 0.04 * s ? new THREE.Vector3(p.x, mantle.height, p.z) : mantle.landing;
      const delta = target.clone().sub(p);
      if (!(forwardHeld || moving) || !clearPath(p, delta)) mantle = null;
      else if (delta.length() < 0.08 * s) {
        v.x = mantle.momentum.x; v.z = mantle.momentum.z;
        mantle = null;
      } else {
        const speed = Math.min(mantle.maxSpeed, delta.length() / dt);
        v.copy(delta.normalize().multiplyScalar(speed));
        v.y -= world.gravity.y * dt;
        state.mode = 'mantle';
      }
    }
    if (vault || mantle) {
      // Mantling remains a dynamic body, so collisions still stop the movement.
    } else if (wallClimb) {
      const into = climbNormal.clone().negate();
      const wallUp = new THREE.Vector3(0, 1, 0);
      const wallRight = new THREE.Vector3().crossVectors(into, wallUp).normalize();
      const rawForward = (input.keys.has('KeyW') ? 1 : 0) - (input.keys.has('KeyS') ? 1 : 0);
      const rawSide = (input.keys.has('KeyD') ? 1 : 0) - (input.keys.has('KeyA') ? 1 : 0);
      const climbInput = rawForward !== 0 || rawSide !== 0;

      if (!justLatchedClimb && grounded && rawForward < 0) {
        wallClimb = false;
        wallNormal = null;
        state.mode = 'ground';
      } else {
        const wallDist = climbWallHit ? Math.max(0, climbWallHit.timeOfImpact - curRadius) : 0;
        const stickNormal = wallDist > 0.02 * s
          ? -THREE.MathUtils.clamp((1.2 + wallDist * 14) * s, 1.2 * s, 6 * s)
          : (climbInput ? -1.2 * s : -0.15 * s);

        if (climbInput) {
          const facing = Math.max(0, look.x * into.x + look.z * into.z);
          let aimSide = move.dot(wallRight);
          if (rawForward > 0 && rawSide === 0) aimSide += look.dot(wallRight) * 0.45;
          else if (rawForward === 0 && Math.abs(aimSide) < 0.15) aimSide = rawSide;
          const aimUp = rawForward > 0
            ? Math.max(0.25, look.y + 0.72 * Math.max(0.45, facing))
            : rawForward < 0
              ? -0.85
              : 0;

          climbDir.copy(wallRight).multiplyScalar(aimSide).addScaledVector(wallUp, aimUp);
          if (climbDir.lengthSq() < 1e-4) climbDir.copy(wallUp);
          else climbDir.normalize();

          const targetClimbSpeed = (rawForward > 0 ? 18 : 12) * moveScale;
          const inwardSpeed = Math.max(0, -v.dot(climbNormal));
          const tangentVel = v.clone().addScaledVector(climbNormal, -v.dot(climbNormal));
          if (justLatchedClimb && climbDir.y > 0) {
            // Arrest downward fall immediately on foot/hand plant and convert impact inertia upward.
            if (tangentVel.y < 0) tangentVel.y = 0;
            tangentVel.addScaledVector(climbDir, Math.min(7 * moveScale, inwardSpeed * 0.35));
          }
          const speedLimit = Math.max(targetClimbSpeed, tangentVel.length() * Math.exp(-dt * 1.4));
          tangentVel.copy(climbDir).multiplyScalar(speedLimit);
          v.copy(tangentVel).addScaledVector(climbNormal, stickNormal);
        } else {
          climbDir.set(0, 0, 0);
          if (justLatchedClimb) {
            v.set(0, 0, 0);
          } else {
            const tangentVel = v.clone().addScaledVector(climbNormal, -v.dot(climbNormal));
            tangentVel.multiplyScalar(Math.exp(-dt * 28));
            if (tangentVel.lengthSq() < 0.04) tangentVel.set(0, 0, 0);
            v.copy(tangentVel);
          }
          v.addScaledVector(climbNormal, stickNormal);
        }
        v.y -= world.gravity.y * dt;

        // Face gently into the wall with a subtle lean toward horizontal climb direction.
        const desiredFace = into.clone().multiplyScalar(0.84)
          .addScaledVector(wallRight, climbDir.dot(wallRight) * 0.42).normalize();
        lastClimbFace.lerp(desiredFace, 1 - Math.exp(-dt * 14)).normalize();
        state.heading = Math.atan2(lastClimbFace.x, lastClimbFace.z);
        state.mode = 'wallclimb';
      }
    } else if (wallNormal && jump && !jumpHeldBefore) {
      v.addScaledVector(wallNormal, 5 * horizontalJumpScale - Math.min(0, v.dot(wallNormal)));
      v.y = 8 * jumpScale;
      wallNormal = null;
      climbCooldown = 0.22;
      state.mode = 'air';
    } else if (wallNormal) {
      const tangent = move.clone().addScaledVector(wallNormal, -move.dot(wallNormal)).normalize();
      const along = v.dot(tangent);
      v.addScaledVector(tangent, Math.max(0, Math.min(16 * moveScale * dt, 7 * moveScale - along)));
      if (v.dot(wallNormal) <= 0) v.addScaledVector(wallNormal, Math.max(-6 * moveScale * dt, -moveScale - v.dot(wallNormal)));
      v.y -= world.gravity.y * dt * 0.8;
      state.mode = 'wallrun';
    } else if (state.anchor) {
      const toward = new THREE.Vector3().subVectors(state.anchor, p);
      const distance = toward.length();
      if (distance > 1e-4) toward.multiplyScalar(1 / distance);
      else toward.set(0, 1, 0);
      if (forwardHeld && jump && !jumpHeldBefore && canTetherBurst()) tetherBurst = 0.24;
      if (spaceHeld || state.grabbed || tetherBurst > 0) orbiting = false;
      else if (!orbiting && moving && distance < 14 * s) {
        orbiting = true;
        orbitSign = input.keys.has('KeyA') || input.keys.has('KeyS') ? -1 : 1;
        state.ropeLength = Math.max(10 * s, state.ropeLength);
      }
      const onTram = !!getTramCar(attachedCollider);
      const minRope = (orbiting && !onTram ? 10 : 2.8) * s;
      const reelSpeed = moveScale * (state.grabbed
        ? 7.6
        : state.ropeLength > 8 * s ? 18 : THREE.MathUtils.lerp(6, 18, Math.max(0, (state.ropeLength - minRope) / (8 * s - minRope))));
      const burstStep = state.grabbed ? 0 : Math.min(dt, tetherBurst ?? 0);
      if (tetherBurst > 0) tetherBurst = Math.max(0, tetherBurst - dt);
      state.ropeLength = Math.max(minRope, state.ropeLength - reelSpeed * dt - 18 * moveScale * burstStep);
      if (onTram) {
        const { x, z } = city.skyTram.velocity;
        const blend = Math.min(1, dt * 3.2);
        v.x = THREE.MathUtils.lerp(v.x, x, blend);
        v.z = THREE.MathUtils.lerp(v.z, z, blend);
      }
      if (orbiting) {
        if (moving) {
          const side = Number(input.keys.has('KeyD')) - Number(input.keys.has('KeyA'));
          if (side) orbitSign = side;
          const orbitDir = new THREE.Vector3().crossVectors(attachedNormal, toward);
          if (orbitDir.lengthSq() < 1e-4) orbitDir.crossVectors(attachedNormal, new THREE.Vector3(0, 1, 0));
          if (orbitDir.lengthSq() < 1e-4) orbitDir.copy(right);
          orbitDir.normalize();
          const acceleration = THREE.MathUtils.clamp(50 * moveScale - v.dot(orbitDir) * orbitSign, 0, 55 * moveScale * dt);
          v.addScaledVector(orbitDir, acceleration * orbitSign);
        }
      } else {
        let pullAlign = 0;
        if (state.grabbed) {
          const hx = state.anchor.x - p.x, hz = state.anchor.z - p.z, hl = Math.hypot(hx, hz) || 1;
          pullAlign = Math.max(0, (move.x * hx + move.z * hz) / hl);
          state.grabTetherEffort = pullAlign + (jump && !jumpHeldBefore ? 0.75 : 0);
          const tug = state.grabTetherPull ?? 1;
          if (tug < 0) {
            const back = -tug * (1 - 0.32 * pullAlign);
            const maxRope = (state.grabTetherMaxRope || distance) + 2.5 * s;
            state.ropeLength = Math.min(maxRope, Math.max(state.ropeLength, distance) + 10.5 * moveScale * back * dt);
          } else {
            const surge = (2.2 + pullAlign * 2.8) * moveScale * tug;
            state.ropeLength = Math.max(minRope, Math.min(state.ropeLength, distance) - surge * dt);
          }
        }
        move.addScaledVector(toward, -move.dot(toward));
        v.addScaledVector(move, (state.grabbed ? 5.5 : 13 * moveScale) * dt);
        if (state.grabbed && toward.y > 0 && (state.grabTetherPull ?? 1) >= 0) v.y += toward.y * 6.8 * dt;
      }
      if (state.grabbed && !state.grounded) v.y -= 3.5 * dt;
      const outward = -v.dot(toward);
      const gravityOutward = -new THREE.Vector3().copy(world.gravity).dot(toward) * dt;
      const allowedOutward = (state.ropeLength - distance) / dt;
      const correction = outward + gravityOutward - allowedOutward;
      if (correction > 0) v.addScaledVector(toward, correction);
      if (state.grabbed) {
        state.grabStruggle = Math.max(0, state.grabStruggle - dt * 0.5);
        const tug = state.grabTetherPull ?? 1;
        if (tug < 0) {
          const hx = state.anchor.x - p.x, hz = state.anchor.z - p.z, hl = Math.hypot(hx, hz) || 1;
          const back = -tug * (1 - 0.32 * Math.min(1, state.grabTetherEffort || 0));
          const dragVel = state.grabDragVel;
          const backSpeed = 9.6 * moveScale * back;
          const blend = 1 - Math.exp(-dt * 22);
          v.x = THREE.MathUtils.lerp(v.x, -(hx / hl) * backSpeed + (dragVel?.x || 0) * 0.1, blend);
          v.z = THREE.MathUtils.lerp(v.z, -(hz / hl) * backSpeed + (dragVel?.z || 0) * 0.1, blend);
          if (!state.grounded) v.y = Math.min(v.y, -5.6 * back * jumpScale);
        } else {
          v.clampLength(0, 10.2 * moveScale);
          if (toward.y > 0.1 && !state.grounded) v.y = Math.max(v.y, (1.5 + 1.8 * tug) * jumpScale);
        }
      }
      state.mode = orbiting ? 'swing' : 'pull';

      // Auto-detach only when pulling straight into a wall near its roof cornice to arc onto the roof.
      if (!state.grabbed && distance <= minRope + 2.2 * s && state.ropeLength <= minRope + 1.8 * s && (v.dot(toward) > moveScale || v.y > jumpScale)) {
        const hToward = new THREE.Vector3(state.anchor.x - p.x, 0, state.anchor.z - p.z);
        const hDist = hToward.length();
        const lookHoriz = new THREE.Vector3(look.x, 0, look.z);
        if (hDist > 0.3 * s && lookHoriz.lengthSq() > 1e-4) {
          const hDir = hToward.multiplyScalar(1 / hDist);
          lookHoriz.normalize();
          const wallProbe = new THREE.Vector3(p.x, Math.min(p.y, state.anchor.y), p.z);
          const wallHit = raycast(wallProbe, hDir, 5.5 * s);
          const sameBuilding = (hit) => hit && city.colliderBuildings.get(hit.collider.handle) === city.colliderBuildings.get(attachedCollider);
          const vHoriz = new THREE.Vector3(v.x, 0, v.z);
          const vHorizOk = vHoriz.lengthSq() <= 4 * moveScale * moveScale || vHoriz.clone().normalize().dot(wallHit?.normal || hDir) < -0.75;
          if (sameBuilding(wallHit) && Math.abs(wallHit.normal.y) < 0.25 && wallHit.timeOfImpact <= 4.8 * s &&
              hDir.dot(wallHit.normal) < -0.88 && lookHoriz.dot(wallHit.normal) < -0.85 && vHorizOk) {
            const intoWall = new THREE.Vector3(-wallHit.normal.x, 0, -wallHit.normal.z).normalize();
            const roofOrigin = new THREE.Vector3(
              p.x + intoWall.x * (wallHit.timeOfImpact + 1.1 * s),
              Math.max(p.y, state.anchor.y) + 3.5 * s,
              p.z + intoWall.z * (wallHit.timeOfImpact + 1.1 * s),
            );
            const roofHit = raycast(roofOrigin, new THREE.Vector3(0, -1, 0), 7.0 * s);
            if (sameBuilding(roofHit) && roofHit.normal.y > 0.8) {
              const roofY = roofOrigin.y - roofHit.timeOfImpact;
              const clearanceHit = raycast(new THREE.Vector3(p.x, roofY + curHeight + 0.3 * s, p.z), intoWall, wallHit.timeOfImpact + 1.4 * s);
              const canArcOver = wallHit.timeOfImpact >= 1.1 * s || p.y >= roofY - 1.0 * s;
              if (roofY - state.anchor.y <= 3.0 * s && roofY - (p.y - curHeight) <= 5.5 * s && p.y <= roofY + 1.6 * s && !clearanceHit) {
                if (canArcOver) {
                  detach();
                  lmbHoldBlocked = true;
                  const riseNeeded = Math.max(0.5 * s, roofY + curHeight + 0.55 * s - p.y);
                  const minUp = Math.sqrt(2 * Math.abs(world.gravity.y) * riseNeeded) + 1.8 * jumpScale;
                  v.y = THREE.MathUtils.clamp(v.y, minUp, Math.max(minUp, 18 * jumpScale));
                  const intoSpeed = v.x * intoWall.x + v.z * intoWall.z;
                  const targetInto = Math.max(7.5 * moveScale, Math.min(12 * moveScale, wallHit.timeOfImpact * 2.8));
                  if (intoSpeed < targetInto) v.addScaledVector(intoWall, targetInto - intoSpeed);
                  state.mode = 'air';
                } else {
                  // Too close to the wall face below the lip: boost straight up past the lip first.
                  v.y = Math.max(v.y, 12 * jumpScale);
                }
              }
            }
          }
        }
      }
    } else if (knockbackActive) {
      state.heading = knockbackFacing;
      state.mode = 'knockback';
    } else if (fallTimer > 0) {
      if (state.grounded) {
        const damp = Math.exp(-dt * 5.5);
        v.x *= damp;
        v.z *= damp;
      }
      state.heading = knockbackFacing;
      state.mode = 'fall';
    } else if (state.grabbed) {
      const dragVel = state.grabDragVel;
      const dx = dragVel?.x || 0, dz = dragVel?.z || 0;
      const dragLen = Math.hypot(dx, dz);
      let scale = 1;
      let sideX = 0, sideZ = 0;
      if (moving && dragLen > 0.05) {
        const dirX = dx / dragLen, dirZ = dz / dragLen;
        const align = move.x * dirX + move.z * dirZ;
        if (align < 0) scale = 1 + align * 0.55; // pulling opposite slows drag up to 55%
        const perpX = move.x - dirX * align, perpZ = move.z - dirZ * align;
        sideX = perpX * 1.8;
        sideZ = perpZ * 1.8;
      }
      state.grabStruggle = Math.max(0, state.grabStruggle - dt * 0.10);
      if (jump && !jumpHeldBefore) {
        if (moving && grabTugCooldown === 0) {
          grabTugCooldown = 0.12;
          grabTugKick = 1;
          state.grabStruggle = Math.min(1, state.grabStruggle + 0.40);
          state.grabStruggleDir = move.clone();
          v.y = Math.max(v.y, (grounded ? 4.4 : 2.8) * jumpScale);
        } else if (grounded) {
          v.y = Math.max(v.y, 3.0);
        }
      }
      const kick = grabTugKick * 4.8 * s;
      const dir = state.grabStruggleDir;
      v.x = dx * scale + sideX + (dir ? dir.x * kick : 0);
      v.z = dz * scale + sideZ + (dir ? dir.z * kick : 0);
      state.mode = 'dragged';
    } else {
      const targetSpeed = (state.patrolLegSide ? 9 : 18) * moveScale * (stick?.magnitude || 1);
      const curAirSpeed = AIR_SPEED * moveScale;
      const curBaseAirAccel = BASE_AIR_ACCEL * moveScale;
      const horizontal = new THREE.Vector3(v.x, 0, v.z);
      if (!hadAnchor && state.grounded && !((hopWindow > 0 || !groundedBeforeStep) && moving && horizontal.dot(move) > 0 && horizontal.length() > targetSpeed)) {
        if (moving) {
          const target = move.multiplyScalar(targetSpeed);
          v.x = target.x; v.z = target.z;
        } else if (horizontal.length() <= targetSpeed) {
          v.x = 0; v.z = 0;
        } else {
          const delta = horizontal.clone().negate().clampLength(0, 55 * moveScale * dt);
          v.add(delta);
        }
      } else if (!hadAnchor && moving) {
        if (state.grounded) {
          const limit = Math.max(targetSpeed, horizontal.length());
          horizontal.addScaledVector(move, 8 * moveScale * dt).clampLength(0, limit);
        } else {
          state.airSteer.copy(move);
          const horizSpeed = horizontal.length();
          const flightSpeed = Math.max(horizSpeed, v.length() * 0.78);
          const speedRatio = Math.max(1, flightSpeed / curAirSpeed);
          const speedScale = 1 + (speedRatio - 1) * 0.9;
          const airAccel = curBaseAirAccel * speedScale;
          if (horizSpeed < 0.1 * moveScale) {
            horizontal.addScaledVector(move, Math.min(curAirSpeed, airAccel * dt));
          } else {
            const velDir = horizontal.clone().divideScalar(horizSpeed);
            const alignment = THREE.MathUtils.clamp(velDir.dot(move), -1, 1);
            const perp = move.clone().addScaledVector(velDir, -alignment);
            const perpLen = perp.length();
            const nextDir = velDir.clone();
            let nextSpeed = horizSpeed;
            if (perpLen > 1e-4 && alignment > -0.95) {
              perp.multiplyScalar(1 / perpLen);
              const angle = Math.acos(alignment);
              const maxTurn = (airAccel / Math.max(5 * moveScale, horizSpeed)) * dt;
              const turnAngle = Math.min(angle, maxTurn);
              nextDir.multiplyScalar(Math.cos(turnAngle)).addScaledVector(perp, Math.sin(turnAngle)).normalize();
            }
            if (alignment >= 0) {
              if (horizSpeed < curAirSpeed) nextSpeed = Math.min(curAirSpeed, horizSpeed + airAccel * dt);
            } else {
              const brake = airAccel * (-alignment) * dt;
              if (horizSpeed > brake) {
                nextSpeed = horizSpeed - brake;
              } else {
                nextDir.copy(move);
                nextSpeed = Math.min(curAirSpeed, brake - horizSpeed);
              }
            }
            horizontal.copy(nextDir).multiplyScalar(nextSpeed);

            if (world.gravity.y < 0 && horizSpeed > curAirSpeed && alignment > 0.25) {
              const glide = THREE.MathUtils.clamp((horizSpeed - curAirSpeed) / (36 * moveScale), 0, 1) * alignment;
              const pitch = input.pitch || 0;
              if (pitch < -0.3) {
                const dive = THREE.MathUtils.clamp((-pitch - 0.3) / 0.55, 0, 1) * glide;
                horizontal.addScaledVector(nextDir, 7 * moveScale * dive * dt);
                v.y += world.gravity.y * 0.14 * dive * dt;
              } else if (v.y < 4 * jumpScale) {
                v.y -= world.gravity.y * 0.24 * glide * dt;
              }
            }
          }
        }
        v.x = horizontal.x; v.z = horizontal.z;
      }
      if (!state.grounded) {
        state.heading = previousHeading;
        const hSpeed = Math.hypot(v.x, v.z);
        if (hSpeed > 0.5) {
          const angle = Math.atan2(v.x, v.z) - previousHeading;
          const turnFollow = 5.5 + THREE.MathUtils.clamp((hSpeed - curAirSpeed) / (14 * moveScale), 0, 3.5);
          state.heading += Math.atan2(Math.sin(angle), Math.cos(angle)) * (1 - Math.exp(-dt * turnFollow));
        }
      }
      state.mode = state.grounded ? 'ground' : 'air';
    }
    if (!state.grounded && !state.anchor && !wallClimb && !mantle && !vault && !knockbackActive && fallTimer === 0 && jump && v.y < -5 * jumpScale) {
      fallSaveTimer = 0.28;
    }
    if (state.mode !== 'air') giantJump = false;
    // Scale takeoff and gravity together to shorten the jump at the same height.
    if (giantJump) v.y += world.gravity.y * (GIANT_JUMP_RATE ** 2 - 1) * dt;
    const droneLine = state.droneLine;
    if (droneLine?.phase === 'tow' && !state.anchor && !wallClimb && !mantle && !knockbackActive && fallTimer === 0) {
      if (!droneLine.launched) {
        droneLine.launched = true;
        const share = droneLine.weights?.playerShare ?? 0.67;
        v.y = Math.max(v.y, 11 * share + 2);
      }
      if (droneLine.gravityLift > 0) {
        v.y -= world.gravity.y * droneLine.gravityLift * dt;
      }
      const rate = droneLine.pullResponse || 5;
      v.lerp(droneLine.pullVelocity, 1 - Math.exp(-dt * rate));
      state.grounded = false;
      state.mode = 'air';
    }
    if (droneLine?.phase === 'tow' || droneLine?.phase === 'reel') {
      state.heading = Math.atan2(droneLine.anchor.x - p.x, droneLine.anchor.z - p.z);
    }
    previousVertical = v.y;
    previousHorizX = v.x;
    previousHorizZ = v.z;
    city.destructibles?.checkPlayerImpact?.({ state, body, collider, velocity: v }, dt);
    // The 1 cm skin avoids ambiguous cast normals at an existing floor contact; CCD handles contact recovery.
    for (let i=0;i<3;i++) {
      sweepVelocity.copy(v).addScaledVector(world.gravity,dt);
      const impact=world.castShape(p,rotation,sweepVelocity,sweepShape,0,dt,false,undefined,collider.collisionGroups(),collider,body);
      if (!impact) break;
      let n=impact.normal1;
      if (state.mode==='ground' && n.y>0.02 && n.y<0.82) {
        const hLen=Math.hypot(n.x,n.z);
        if (hLen>1e-4) n=new THREE.Vector3(n.x/hLen,0,n.z/hLen);
      }
      const inward=-sweepVelocity.dot(n);
      if (inward<1e-5) break;
      const allowed=Math.max(0,inward*impact.time_of_impact-.01)/dt;
      if (state.anchor && Math.abs(impact.normal1.y)<.55 && inward>allowed &&
          (state.anchor.x-p.x)*impact.normal1.x+(state.anchor.y-p.y)*impact.normal1.y+(state.anchor.z-p.z)*impact.normal1.z < -1e-5) sweepBlockedRope=true;
      v.addScaledVector(n,inward-allowed);
    }
    body.setLinvel(v, true);

    const actions = state.actions;
    actions.tether = !state.anchor && !!state.candidateAnchor && knockbackTimer === 0 && fallTimer === 0;
    actions.fish = !state.anchor && !candidate && (!!state.fishingCandidate || !!state.fishingAnchor) && knockbackTimer === 0 && fallTimer === 0;
    actions.tetherBurst = canTetherBurst();
    actions.wallClimbing = wallClimb;
    actions.wallJump = !wallClimb && !!wallNormal && state.mode === 'wallrun';
    actions.mantle = false;
    actions.wallRun = false;
    actions.wallClimb = false;

    if (!wallClimb && !mantle && !knockbackActive && fallTimer === 0) {
      if (!state.anchor && !state.grounded) {
        const ledgeWall = raycast(p, forward, 1.35 * s);
        if (isBuilding(ledgeWall) && Math.abs(ledgeWall.normal.y) < 0.2) {
          actions.mantle = !!canMantle(ledgeWall, forward, new THREE.Vector3(-forward.z, 0, forward.x), false);
        }
        if (!wallUsed && !wallNormal) {
          actions.wallRun = [right, right.clone().negate()].some(side => {
            const sideHit = raycast(p, side, curRadius + 1.4 * s);
            return isBuilding(sideHit) && Math.abs(sideHit.normal.y) < 0.2 && Math.abs(forward.dot(sideHit.normal)) < 0.65;
          });
        }
      }
      if (climbCooldown === 0) {
        const lookHoriz = new THREE.Vector3(look.x, 0, look.z);
        const hasLook = lookHoriz.lengthSq() > 1e-4;
        if (hasLook) lookHoriz.normalize();
        const vHoriz = new THREE.Vector3(v.x, 0, v.z);
        const vHorizLen = vHoriz.length();
        const vHorizNorm = vHorizLen > 0.25 ? vHoriz.clone().divideScalar(vHorizLen) : null;
        if (!state.grounded) {
          const nearProbes = [vHorizNorm, hasLook ? lookHoriz : null, moving ? move : null, forward, right, right.clone().negate()].filter(Boolean);
          for (const dir of nearProbes) {
            const w = raycast(p, dir, curRadius + 2.5 * s);
            if (isBuilding(w) && Math.abs(w.normal.y) < 0.2) { actions.wallClimb = true; break; }
          }
          if (!actions.wallClimb && vHorizLen > 3 * s && vHorizNorm) {
            const ahead = Math.min(9 * s, Math.max(3.2 * s, vHorizLen * 0.48));
            const w = raycast(p, vHorizNorm, ahead);
            if (isBuilding(w) && Math.abs(w.normal.y) < 0.2 && vHorizNorm.dot(w.normal) < -0.2) {
              actions.wallClimb = true;
            }
          }
        } else {
          const upper = p.clone().add(new THREE.Vector3(0, 1.8 * s, 0));
          for (const dir of [hasLook ? lookHoriz : null, moving ? move : null].filter(Boolean)) {
            const w = raycast(p, dir, curRadius + 2.2 * s);
            if (isBuilding(w) && Math.abs(w.normal.y) < 0.2 && dir.dot(w.normal) < -0.35 && isBuilding(raycast(upper, dir, curRadius + 2.4 * s))) {
              actions.wallClimb = true;
              break;
            }
          }
        }
      }
    }
  }

  function afterStep(dt = lastDt) {
    sync();
    const s = state.scale || 1;
    const impactScale = Math.max(1, s ** 0.78);
    const prevMode = state.mode;
    if (prevMode === 'ground' && !playerRagdoll && !knockbackActive && !state.knockbackImpulse && state.velocity.y > 0) {
      body.setLinvel({ x: state.velocity.x, y: 0, z: state.velocity.z }, true);
      state.velocity.y = 0;
      state.speed = state.velocity.length();
    }
    state.waterImpact = 0;
    state.waterExit = 0;
    state.waterSkim = 0;
    if (state.tram) {
      wasSwimming = false;
      state.velocity.copy(state.tram.velocity);
      state.speed = state.velocity.length();
      state.landImpact = 0;
      state.hardLandImpact = 0;
      return;
    }
    if (state.mode === 'dragged') {
      wasSwimming = false;
      clearPlayerRagdoll();
      return;
    }
    if (state.turret) {
      wasSwimming = false;
      clearPlayerRagdoll();
      state.mode = 'turret';
      state.grounded = true;
      state.landImpact = 0;
      state.wallNormal = null;
      state.candidateAnchor = null;
      state.fishingCandidate = null;
      Object.keys(state.actions).forEach(key => { state.actions[key] = false; });
      return;
    }
    if (playerRagdoll) {
      state.landImpact = 0;
      state.hardLandImpact = 0;
      const stepDt = dt > 0 ? dt : lastDt;
      const ragFilter = c => !ragdollHandles.has(c.handle) && !c.isSensor();
      const probeOrigin = { x: state.position.x, y: state.position.y + 0.35 * s, z: state.position.z };
      const groundProbe = world.castRayAndGetNormal(
        new RAPIER.Ray(probeOrigin, { x: 0, y: -1, z: 0 }),
        1.95 * s, true, undefined, undefined, collider, body, ragFilter,
      );
      const groundY = groundProbe ? (probeOrigin.y - groundProbe.timeOfImpact) : null;
      const inWater = groundY !== null && groundY < 0.2 && !groundClear([state.position.x, state.position.z], city.waterAreas || []);
      if (inWater && state.position.y < 0.85 * s) {
        const tPos = state.position.clone();
        const tVel = state.velocity.clone();
        clearPlayerRagdoll();
        body.setTranslation({ x: tPos.x, y: Math.max(curHeight, groundY + curHeight), z: tPos.z }, true);
        body.setLinvel({ x: tVel.x * 0.35, y: 0, z: tVel.z * 0.35 }, true);
        world.propagateModifiedBodyPositionsToColliders();
        knockbackActive = false;
        knockbackTimer = 0;
        fallTimer = 0;
        state.fallProgress = null;
        state.knockbackPhase = null;
        state.knockbackStrength = 0;
        state.grounded = true;
        state.mode = 'swim';
        state.waterImpact = Math.max(4, Math.hypot(tVel.x * 0.65, tVel.y, tVel.z * 0.65));
        wasSwimming = true;
        sync();
        Object.keys(state.actions).forEach(key => { state.actions[key] = false; });
        return;
      }
      const fallingOrRest = state.velocity.y <= 1.5 * impactScale || ragdollHasLanded;
      const surfaceDist = (ragdollHasLanded || state.speed <= 1.8 * s) ? 1.35 * s : 0.72 * s;
      const onSurface = !!groundProbe && groundProbe.normal.y > 0.55 && (state.position.y - groundY) < surfaceDist && fallingOrRest;
      playerRagdoll.setGroundInfo(onSurface, groundY);
      if (onSurface && (ragdollTime > 0.20 || ragdollHasLanded)) {
        if (!ragdollHasLanded) {
          ragdollHasLanded = true;
          playerRagdoll.setGrounded();
          if (state.velocity.y < -3.5 * impactScale) {
            state.hardLandImpact = THREE.MathUtils.clamp(-state.velocity.y / (22 * impactScale), 0.4, 0.72);
          }
        }
        ragdollLandTime += stepDt;
      }
      const ang = playerRagdoll.torsoAngVel();
      const angSpd = Math.hypot(ang.x, ang.y, ang.z);
      const resting = ragdollHasLanded && onSurface && !playerRagdoll.recovering && state.speed < 1.25 * s && angSpd < 1.65;
      ragdollSettled = resting ? ragdollSettled + stepDt : 0;
      const recovered = playerRagdoll.isRecovered();
      if ((ragdollHasLanded && ((recovered && ragdollLandTime >= ragdollMinHold) || (!playerRagdoll.recovering && ragdollSettled >= 0.22 && ragdollLandTime >= ragdollMinHold) || ragdollLandTime >= ragdollMaxHold)) || ragdollTime >= 8.0) {
        const tPos = state.position.clone();
        const tVel = state.velocity.clone();
        const recHeading = playerRagdoll.getHeading(knockbackFacing);
        const safeY = groundY !== null ? groundY + curHeight + 0.005 * s : Math.max(curHeight + 0.005 * s, tPos.y + 0.4 * s);
        clearPlayerRagdoll();
        body.setTranslation({ x: tPos.x, y: safeY, z: tPos.z }, true);
        body.setLinvel({ x: tVel.x * 0.34, y: 0, z: tVel.z * 0.34 }, true);
        world.propagateModifiedBodyPositionsToColliders();
        knockbackActive = false;
        knockbackTimer = 0;
        knockbackFacing = recHeading;
        state.heading = recHeading;
        fallTimer = recovered ? 0.14 : 0.34;
        state.fallProgress = 1 - fallTimer / FALL_DURATION;
        state.knockbackPhase = 'fall';
        state.mode = 'fall';
        state.grounded = !!groundProbe;
        rollTime = 0;
        state.rollProgress = null;
        hopWindow = 0;
        airPeakY = safeY;
        sync();
        Object.keys(state.actions).forEach(key => { state.actions[key] = false; });
        return;
      }
      state.mode = 'knockback';
      state.grounded = false;
      Object.keys(state.actions).forEach(key => { state.actions[key] = false; });
      return;
    }
    if (sweepBlockedRope && state.anchor) {
      state.ropeLength = Math.max(state.ropeLength, state.position.distanceTo(state.anchor));
    }
    sweepBlockedRope = false;
    state.wallNormal = wallNormal?.clone() ?? null;
    const gHit = groundHit(state.position);
    state.grounded = isGrounded(gHit, state.velocity.y);
    state.landImpact = !groundedBeforeStep && state.grounded ? Math.max(0, -previousVertical) : 0;
    state.hardLandImpact = 0;
    const overWater = (city.waterAreas?.length || 0) > 0 && !groundClear([state.position.x, state.position.z], city.waterAreas);
    const waterDepth = gHit ? Math.max(0, WATER_Y - (state.position.y - gHit.timeOfImpact)) : 0;
    const swimming = state.grounded && state.position.y - curHeight < 0.2 && overWater && (s <= 2.2 || waterDepth >= curHeight * 0.45);
    if (swimming && !wasSwimming && prevMode !== 'swim' && prevMode !== 'drive') {
      const inVx = Math.abs(state.velocity.x) >= Math.abs(previousHorizX) ? state.velocity.x : previousHorizX;
      const inVz = Math.abs(state.velocity.z) >= Math.abs(previousHorizZ) ? state.velocity.z : previousHorizZ;
      state.waterImpact = Math.max(2.6, Math.hypot(inVx * 0.55, inVz * 0.55, Math.max(0, -previousVertical))) * Math.min(2.5, Math.sqrt(s));
    } else if (wasSwimming && !swimming && state.velocity.y > 2.5 * jumpSpeedScale(s) && prevMode !== 'drive') {
      state.waterExit = state.velocity.y;
    } else if (!swimming && overWater && prevMode !== 'drive' && state.position.y - curHeight < 0.38 * Math.min(2, s) && state.speed > 4.5) {
      state.waterSkim = state.speed;
    }
    if (!groundedBeforeStep && state.grounded && !swimming) {
      hopWindow = 0.12;
      const fallDrop = Math.max(0, airPeakY - state.position.y);
      const curHorizSq = state.velocity.x * state.velocity.x + state.velocity.z * state.velocity.z;
      const prevHorizSq = previousHorizX * previousHorizX + previousHorizZ * previousHorizZ;
      const inVx = curHorizSq >= prevHorizSq ? state.velocity.x : previousHorizX;
      const inVz = curHorizSq >= prevHorizSq ? state.velocity.z : previousHorizZ;
      const inHSpeed = Math.hypot(inVx, inVz);

      const impactLimit = 22 * impactScale;
      const tier3Limit = 34 * impactScale;
      const fallDropLimit = 8 * Math.max(1, Math.pow(s, 1.3));
      if (fallDrop >= fallDropLimit && state.landImpact >= impactLimit && !state.anchor && !knockbackActive && fallTimer === 0) {
        const tier3 = state.landImpact >= tier3Limit;
        const movingKey = !!(input.keys?.has('KeyW') || input.keys?.has('KeyA') || input.keys?.has('KeyS') || input.keys?.has('KeyD'));
        const rollSpeed = 4.5 * movementSpeedScale(s);
        const skillSaved = !tier3 && (fallSaveTimer > 0 || (movingKey && inHSpeed >= rollSpeed));
        if (skillSaved) {
          rollDur = 0.65;
          rollTime = rollDur;
          state.rollProgress = 0;
          fallSaveTimer = 0;
          if (inHSpeed > rollSpeed && curHorizSq < prevHorizSq) {
            body.setLinvel({ x: inVx, y: Math.max(0, state.velocity.y), z: inVz }, true);
            sync();
          }
        } else {
          const groundY = gHit ? (state.position.y - gHit.timeOfImpact) : (state.position.y - curHeight);
          const safePos = { x: state.position.x, y: groundY + curHeight + 0.06 * s, z: state.position.z };
          const facing = inHSpeed > 0.6 ? Math.atan2(inVx, inVz) : (state.heading || 0);
          const tier2T = THREE.MathUtils.clamp((state.landImpact - impactLimit) / (12 * impactScale), 0, 1);
          const tier3T = THREE.MathUtils.clamp((state.landImpact - tier3Limit) / (20 * impactScale), 0, 1);
          const bounceVy = (tier3
            ? THREE.MathUtils.lerp(5.7, 8.3, tier3T)
            : THREE.MathUtils.lerp(3.8, 5.1, tier2T)) * impactScale;
          let ragVx, ragVz;
          if (inHSpeed >= 3.0 * s) {
            const hScale = tier3 ? 0.85 : 0.65;
            const hMag = Math.min(24 * s, inHSpeed * hScale + (tier3 ? 2.2 : 1.2) * s);
            ragVx = (inVx / inHSpeed) * hMag;
            ragVz = (inVz / inHSpeed) * hMag;
          } else {
            const tumbleH = (tier3 ? 5.8 : 3.4) * s;
            ragVx = Math.sin(facing) * tumbleH;
            ragVz = Math.cos(facing) * tumbleH;
          }
          const ragVel = { x: ragVx, y: bounceVy, z: ragVz };
          const pitchRate = tier3
            ? THREE.MathUtils.lerp(6.4, 8.6, tier3T)
            : THREE.MathUtils.lerp(4.8, 6.4, tier2T);
          const rollRate = tier3 ? 1.15 : 0.65;
          const yawRate = tier3 ? 0.85 : 0.45;
          const cosF = Math.cos(facing), sinF = Math.sin(facing);
          const ang = {
            x: cosF * pitchRate + sinF * rollRate,
            y: yawRate,
            z: -sinF * pitchRate + cosF * rollRate,
          };
          const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), facing);
          const qTilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), tier3 ? 0.42 : 0.28);
          spawnPlayerRagdoll({
            pos: safePos,
            vel: ragVel,
            angvel: ang,
            facing,
            rotation: qYaw.multiply(qTilt),
            landed: false,
            cohesiveSpin: true,
            restitution: tier3 ? 0.42 : 0.30,
            friction: tier3 ? 0.38 : 0.45,
            linearDamping: 0.09,
            angularDamping: { torso: 0.72, limb: 1.85 },
            groundedLinearDamping: { torso: 0.85, limb: 1.10 },
            groundedAngularDamping: { torso: 1.45, limb: 2.55 },
            minHold: tier3 ? 0.65 : 0.36,
            maxHold: tier3 ? 1.85 : 1.05,
          });
          knockbackActive = true;
          knockbackTimer = 0.20;
          knockbackFacing = facing;
          fallTimer = 0;
          state.fallProgress = null;
          state.knockbackPhase = 'fly';
          state.knockbackStrength = THREE.MathUtils.clamp((state.landImpact - 18 * impactScale) / (26 * impactScale), 0.4, 1.35);
          state.hardLandImpact = state.knockbackStrength;
          state.heading = facing;
          state.mode = 'knockback';
          state.grounded = false;
          airPeakY = safePos.y;
          fallSaveTimer = 0;
          rollTime = 0;
          state.rollProgress = null;
          Object.keys(state.actions).forEach(key => { state.actions[key] = false; });
          return;
        }
      } else if (state.landImpact > 8 * impactScale && Math.hypot(state.velocity.x, state.velocity.z) > 4 * s && !state.anchor && !knockbackActive && fallTimer === 0) {
        rollDur = 0.55;
        rollTime = rollDur;
        state.rollProgress = 0;
      }
    }
    if (state.anchor || swimming) { rollTime = 0; state.rollProgress = null; }
    if (knockbackActive) {
      if (swimming) {
        knockbackActive = false;
        knockbackTimer = 0;
        fallTimer = 0;
        state.fallProgress = null;
        state.knockbackPhase = null;
        state.knockbackStrength = 0;
        state.mode = 'swim';
      } else if (state.grounded && knockbackTimer <= 0.35) {
        knockbackActive = false;
        knockbackTimer = 0;
        fallTimer = FALL_DURATION;
        state.fallProgress = 0;
        state.knockbackPhase = 'fall';
        state.mode = 'fall';
        rollTime = 0;
        state.rollProgress = null;
        hopWindow = 0;
      } else {
        state.mode = 'knockback';
      }
    } else if (fallTimer > 0) {
      if (swimming) {
        fallTimer = 0;
        state.fallProgress = null;
        state.knockbackPhase = null;
        state.knockbackStrength = 0;
        state.mode = 'swim';
      } else if (!state.grounded && state.velocity.y < -3 * impactScale) {
        knockbackActive = true;
        knockbackTimer = 0.12;
        fallTimer = 0;
        state.fallProgress = null;
        state.knockbackPhase = 'fly';
        state.mode = 'knockback';
      } else {
        state.mode = 'fall';
      }
    } else {
      if (state.grabbed && !state.anchor) state.mode = 'dragged';
      else if (!state.anchor && !mantle && !vault && !wallNormal) state.mode = swimming ? 'swim' : state.grounded ? 'ground' : 'air';
    }
    if (state.grounded || state.anchor || wallClimb || mantle || vault || swimming || knockbackActive) {
      airPeakY = state.position.y;
    } else if (state.position.y > airPeakY) {
      airPeakY = state.position.y;
    }
    state.actions.wallClimbing = wallClimb && state.mode === 'wallclimb';
    state.actions.wallJump = !wallClimb && !!wallNormal && state.mode === 'wallrun';
    state.actions.tether = !state.anchor && !!state.candidateAnchor && knockbackTimer === 0 && fallTimer === 0;
    state.actions.fish = !state.anchor && !state.candidateAnchor && (!!state.fishingCandidate || !!state.fishingAnchor) && knockbackTimer === 0 && fallTimer === 0;
    state.actions.tetherBurst = canTetherBurst();
    wasSwimming = state.mode === 'swim';
  }

  function reset(destination = spawn, options = {}) {
    if (state.tram) leaveTram();
    state.milking = null;
    detach();
    cancelFishing();
    clearPlayerRagdoll();
    state.droneAim = null;
    state.droneAimNear = false;
    state.droneCastHeld = false;
    state.droneLine = null;
    const resetGrowth = options.resetGrowth ?? (destination === spawn);
    if (resetGrowth) {
      state.fishCaught = 0;
      state.milkedCount = 0;
      state.targetScale = 1;
    }
    syncScale(0, true);
    state.fishingCandidate = null;
    state.fishingEvent = null;
    state.justCaughtFish = null;
    wasHoldingLmb = false;
    state.grabbed = false; state.patrolLegSide = 0; state.grabDragVel = null; state.grabStruggle = 0; state.grabStruggleDir = null; state.grabTetherPull = 0; state.grabTetherMaxRope = 0; state.grabTetherEffort = 0;
    state.turret = null; state.mavicLaunch = null; state.ejectImpulse = null; state.turretReturnPosition = null; wasOnTurret = false; wasSwimming = false;
    state.pneumatic = null; state.pneumaticScale = 1; state.pneumaticPop = 0;
    knockbackActive = false; knockbackTimer = 0; fallTimer = 0; knockbackFacing = 0;
    state.knockbackImpulse = null; state.knockbackOrigin = null; state.knockbackLocalHit = null; state.knockbackStrength = 0;
    state.knockbackPhase = null; state.fallProgress = null;
    body.setGravityScale(1, true);
    mantle = null; vault = null; rollTime = 0; rollDur = 0.55; hopWindow = 0; state.rollProgress = null; wallNormal = null; wallTime = 0; wallUsed = false;
    airPeakY = destination.y; fallSaveTimer = 0; previousVertical = 0; previousHorizX = 0; previousHorizZ = 0;
    wallClimb = false; climbCooldown = 0; lmbHoldBlocked = false; climbNormal.set(0, 0, 0); climbDir.set(0, 0, 0);
    grabTugCooldown = 0; grabTugKick = 0;
    body.setTranslation(destination, true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    world.propagateModifiedBodyPositionsToColliders();
    state.candidateAnchor = null;
    state.landImpact = 0;
    state.hardLandImpact = 0;
    state.waterImpact = 0;
    state.waterExit = 0;
    state.waterSkim = 0;
    state.wallNormal = null;
    state.airSteer.set(0, 0, 0);
    state.grounded = false;
    state.mode = 'air';
    Object.keys(state.actions).forEach(key => { state.actions[key] = false; });
    regrabDelay = 0; sweepBlockedRope = false;
    jumpHeld = input.pressed.has('Space');
    giantJump = false;
    sync();
  }
  function dispose() { cancelFishing(); clearPlayerRagdoll(); world.removeRigidBody(body); }
  return { body, get collider() { return collider; }, state, update, afterStep, interactTram, reset, dispose };
}
