import * as THREE from 'three';
import { groundClear } from '../life/routes.js';

const REACH = 120, AIR_SPEED = 18;

export function createTraversal({ world, RAPIER, camera, scene, city, input, character = 'hero' }) {
  const HEIGHT = 1.05, radius = .35;
  const spawn = city.spawn.clone();
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(spawn.x, spawn.y, spawn.z).setCcdEnabled(true)
    .lockRotations());
  const collider = world.createCollider(RAPIER.ColliderDesc.capsule(HEIGHT-radius, radius)
    .setFriction(0).setRestitution(0), body);
  const state = {
    character, halfHeight: HEIGHT,
    position: spawn.clone(), velocity: new THREE.Vector3(), airSteer: new THREE.Vector3(), heading: 0, speed: 0,
    mode: 'air', grounded: false, anchor: null, candidateAnchor: null,
    milking: null,
    ropeLength: 0, landImpact: 0, rollProgress: null, wallNormal: null, message: '',
    turret: null, ejectImpulse: null,
    slingshotCharge: 0, slingshotDir: null, slingshotRelease: 0, slingshotPower: 0,
    actions: {
      wallClimb: false, wallClimbing: false, wallRun: false, wallJump: false,
      mantle: false, tether: false, pull: false,
    },
  };
  const SLINGSHOT_CHARGE_TIME = 0.75, SLINGSHOT_COOLDOWN = 0.85, SLINGSHOT_RELEASE_TIME = 0.35;
  let wasOnTurret = false;
  let attachedCollider = null;
  const attachedNormal = new THREE.Vector3();
  let orbiting = false, orbitSign = 1;
  let regrabDelay = 0, sweepBlockedRope = false;
  let jumpHeld = false;
  let previousVertical = 0;
  let groundedBeforeStep = false;
  let wallTime = 0, wallUsed = false, wallNormal = null, mantle = null;
  let vault = null, rollTime = 0, hopWindow = 0;
  let wallClimb = false, climbCooldown = 0, lmbHoldBlocked = false;
  let slingshotCharging = false, slingshotTime = 0, slingshotCooldown = 0, slingshotBlock = false;
  const climbNormal = new THREE.Vector3(), climbDir = new THREE.Vector3(), lastClimbFace = new THREE.Vector3();
  const rotation = { x: 0, y: 0, z: 0, w: 1 }, sweepVelocity = new THREE.Vector3();
  const sweepShape = new RAPIER.Capsule(HEIGHT-radius, radius-.01);
  const slingshotLaunchDir = (yaw, pitch) => {
    const elev = THREE.MathUtils.clamp(0.52 + pitch * 0.44, 0.36, 0.86);
    const cosE = Math.cos(elev);
    return new THREE.Vector3(Math.sin(yaw) * cosE, Math.sin(elev), Math.cos(yaw) * cosE);
  };

  const raycast = (origin, direction, distance) => world.castRayAndGetNormal(
    new RAPIER.Ray(origin, direction), distance, true, undefined, collider.collisionGroups(), collider, body,
  );
  const position = () => new THREE.Vector3().copy(body.translation());
  const isBuilding = hit => hit && city.colliderBuildings.has(hit.collider.handle);
  const groundHit = p => {
    const hit = raycast(p, new THREE.Vector3(0, -1, 0), HEIGHT + 0.16);
    return hit && hit.normal.y > 0.55 ? hit : null;
  };
  const flatGround = (p, hit) => {
    if (!hit || hit.normal.y < 0.96) return false;
    const groundY = p.y - hit.timeOfImpact;
    const down = new THREE.Vector3(0, -1, 0);
    for (const [ox, oz] of [[0.22, 0], [-0.22, 0], [0, 0.22], [0, -0.22]]) {
      const probe = raycast(new THREE.Vector3(p.x + ox, p.y, p.z + oz), down, HEIGHT + 0.28);
      if (!probe || probe.normal.y < 0.94 || Math.abs((p.y - probe.timeOfImpact) - groundY) > 0.12) {
        return false;
      }
    }
    return true;
  };
  const lookDirection = () => {
    const yaw = input.yaw || 0, pitch = input.pitch || 0;
    return new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  };
  const findCandidate = p => {
    const look = lookDirection();
    let best = null, bestScore = -Infinity;
    const direct = raycast(p, look, REACH);
    if (isBuilding(direct) && direct.timeOfImpact > 3 && p.y + look.y * direct.timeOfImpact > Math.max(8, p.y + 1)) {
      best = { point: p.clone().addScaledVector(look, direct.timeOfImpact), collider: direct.collider, normal: direct.normal };
      bestScore = 1.1;
    }
    for (const point of city.anchorPoints) {
      const delta = new THREE.Vector3().subVectors(point, p);
      const distance = delta.length();
      if (distance < 3 || distance > REACH || point.y < Math.max(8, p.y + 1)) continue;
      delta.multiplyScalar(1 / distance);
      const alignment = delta.dot(look);
      if (alignment < 0.35) continue;
      let hit = raycast(p, delta, distance + 0.15);
      let rayDir = delta;
      if (!hit) {
        const sub = new THREE.Vector3(point.x - p.x, point.y - 0.12 - p.y, point.z - p.z);
        const subDist = sub.length();
        if (subDist > 3) {
          sub.multiplyScalar(1 / subDist);
          hit = raycast(p, sub, subDist + 0.15);
          rayDir = sub;
        }
      }
      // The first hit must be at the nominated surface, not another wall on its way.
      if (!isBuilding(hit) || Math.abs(hit.timeOfImpact - distance) > 0.6) continue;
      const score = alignment - distance / REACH * 0.2 + Math.max(0, delta.y) * 0.12;
      if (score > bestScore) {
        bestScore = score;
        best = { point: p.clone().addScaledVector(rayDir, hit.timeOfImpact), collider: hit.collider, normal: hit.normal };
      }
    }
    return best;
  };
  const detach = () => {
    state.anchor = null;
    state.ropeLength = 0;
    attachedCollider = null;
    orbiting = false;
  };
  const ropeClear = p => {
    const delta = new THREE.Vector3().subVectors(state.anchor, p);
    const distance = delta.length();
    if (distance < 0.01) return true;
    const hit = raycast(p, delta.multiplyScalar(1 / distance), distance + 0.05);
    return !hit || (city.colliderBuildings.get(hit.collider.handle) === city.colliderBuildings.get(attachedCollider) && hit.timeOfImpact >= distance - 0.2);
  };
  const sync = () => {
    state.position.copy(body.translation());
    state.velocity.copy(body.linvel());
    state.speed = state.velocity.length();
  };

  function update(dt) {
    state.airSteer.set(0, 0, 0);
    if (state.turret) {
      wasOnTurret = true;
      detach();
      mantle = null; vault = null; rollTime = 0; state.rollProgress = null;
      wallClimb = false; wallNormal = null; wallTime = 0; wallUsed = false;
      slingshotCharging = false; slingshotTime = 0; slingshotCooldown = 0; slingshotBlock = true;
      state.slingshotCharge = 0; state.slingshotDir = null; state.slingshotRelease = 0; state.slingshotPower = 0;
      const yaw = input.yaw || 0;
      const seat = state.turret.seat || state.turret.pivot;
      const gx = seat.x - Math.sin(yaw) * 0.82;
      const gz = seat.z - Math.cos(yaw) * 0.82;
      const gy = (state.turret.baseY ?? (seat.y - 1.32)) + HEIGHT;
      body.setGravityScale(0, true);
      body.setTranslation({ x: gx, y: gy, z: gz }, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      world.propagateModifiedBodyPositionsToColliders();
      state.heading = yaw;
      state.grounded = true;
      state.mode = 'turret';
      state.candidateAnchor = null;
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
    hopWindow = Math.max(0, hopWindow - dt);
    rollTime = Math.max(0, rollTime - dt);
    state.rollProgress = rollTime ? 1 - rollTime / 0.55 : null;
    regrabDelay = Math.max(0,regrabDelay-dt);
    climbCooldown = Math.max(0, climbCooldown - dt);
    slingshotCooldown = Math.max(0, slingshotCooldown - dt);
    state.slingshotRelease = Math.max(0, state.slingshotRelease - dt / SLINGSHOT_RELEASE_TIME);
    if (state.slingshotRelease === 0) state.slingshotPower = 0;
    sweepBlockedRope = false;
    groundedBeforeStep = state.grounded;
    const hadAnchor = !!state.anchor;
    const p = position();
    const v = new THREE.Vector3().copy(body.linvel());
    const hit = groundHit(p);
    const grounded = !!hit && v.y <= 1;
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
        Object.keys(state.actions).forEach(key => { state.actions[key] = false; });
        return;
      }
      state.milking = null;
    }
    const candidate = findCandidate(p);
    state.candidateAnchor = candidate?.point.clone() ?? null;
    const holding = input.buttons.has(0);
    const rmbHeld = input.buttons.has(2);
    if (!rmbHeld) slingshotBlock = false;
    if (!holding) { if (state.anchor) detach(); regrabDelay = 0; lmbHoldBlocked = false; }
    if (holding && !lmbHoldBlocked && !state.anchor && candidate && regrabDelay === 0) {
      if (slingshotCharging) {
        slingshotCharging = false; slingshotTime = 0; slingshotBlock = true;
        state.slingshotCharge = 0; state.slingshotDir = null;
      }
      state.anchor = candidate.point.clone();
      attachedCollider = candidate.collider.handle;
      attachedNormal.copy(candidate.normal);
      state.ropeLength = p.distanceTo(state.anchor);
      if (grounded) {
        const launch = state.anchor.clone().sub(p).setY(0).normalize();
        v.addScaledVector(launch, 8);
      }
    }
    if (state.anchor && !ropeClear(p)) { detach(); regrabDelay = 0.2; }
    if (state.anchor && grounded) {
      v.y = Math.max(v.y, 8.5);
      state.grounded = false;
    }

    const yaw = input.yaw || 0;
    const look = lookDirection();
    const forward = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const right = new THREE.Vector3(-Math.cos(yaw), 0, Math.sin(yaw));

    const onFlatGround = grounded && flatGround(p, hit);
    if (!state.anchor && !slingshotCharging && onFlatGround && rmbHeld && !slingshotBlock && slingshotCooldown === 0) {
      slingshotCharging = true;
      slingshotTime = 0;
      if (wallClimb) climbCooldown = 0.22;
      wallClimb = false; wallNormal = null; mantle = null; vault = null;
      rollTime = 0; state.rollProgress = null;
    }
    let slingshotJustLaunched = false;
    if (slingshotCharging) {
      if (!onFlatGround) {
        slingshotCharging = false;
        slingshotTime = 0;
        slingshotBlock = true;
        state.slingshotCharge = 0;
        state.slingshotDir = null;
      } else if (!rmbHeld) {
        const charge = Math.min(1, slingshotTime / SLINGSHOT_CHARGE_TIME);
        const power = 0.25 + 0.75 * Math.pow(charge, 0.85);
        const dir = slingshotLaunchDir(yaw, input.pitch || 0);
        const baseSpeed = 16 + 32 * power;
        const along = Math.max(0, v.dot(dir));
        const launchSpeed = Math.max(baseSpeed, along + 6 * power);
        v.copy(dir).multiplyScalar(launchSpeed);
        state.grounded = false;
        state.heading = Math.atan2(dir.x, dir.z);
        state.mode = 'air';
        state.slingshotCharge = 0;
        state.slingshotDir = dir.clone();
        state.slingshotRelease = 1;
        state.slingshotPower = power;
        slingshotCharging = false;
        slingshotTime = 0;
        slingshotCooldown = SLINGSHOT_COOLDOWN;
        slingshotJustLaunched = true;
        hopWindow = 0; rollTime = 0; state.rollProgress = null;
      } else {
        slingshotTime += dt;
        const charge = Math.min(1, slingshotTime / SLINGSHOT_CHARGE_TIME);
        const dir = slingshotLaunchDir(yaw, input.pitch || 0);
        state.slingshotCharge = charge;
        state.slingshotDir = dir;
        state.heading = yaw;
        state.mode = 'slingshot';
        rollTime = 0; state.rollProgress = null;
      }
    } else if (state.slingshotRelease === 0) {
      state.slingshotCharge = 0;
      state.slingshotDir = null;
    }

    const previousHeading = state.heading;
    const move = new THREE.Vector3();
    if (input.keys.has('KeyW')) move.add(forward);
    if (input.keys.has('KeyS')) move.sub(forward);
    if (input.keys.has('KeyD')) move.add(right);
    if (input.keys.has('KeyA')) move.sub(right);
    const moving = move.lengthSq() > 0;
    if (moving) {
      move.normalize();
      if (!wallClimb && !slingshotCharging && !slingshotJustLaunched) state.heading = Math.atan2(move.x, move.z);
    }
    const jump = input.pressed.has('Space');
    const spaceHeld = input.keys.has('Space');
    const jumpHeldBefore = jumpHeld;
    if (jump && !jumpHeld && grounded && !state.anchor && !wallClimb && !slingshotCharging && !slingshotJustLaunched) {
      v.y = 8.5;
      state.grounded = false;
      rollTime = 0; state.rollProgress = null;
    }
    jumpHeld = jump;

    if (grounded && !wallClimb) { wallUsed = false; wallTime = 0; wallNormal = null; }
    if ((state.anchor || slingshotCharging || slingshotJustLaunched) && !wallClimb && !(moving && spaceHeld && !grounded && hadAnchor)) {
      mantle = null; wallNormal = null; wallClimb = false;
    }
    const forwardHeld = input.keys.has('KeyW');
    const shape = new RAPIER.Capsule(HEIGHT-radius-.02, radius-.03);
    const clearPath = (from, delta) => !world.castShape(from, rotation, delta, shape, 0, 1, true, undefined, collider.collisionGroups(), collider, body);
    if (!vault && grounded && moving && !state.anchor && !slingshotCharging && !slingshotJustLaunched && !wallClimb && !mantle && !jump && v.dot(move) > 3) {
      const foot = p.clone(); foot.y -= HEIGHT - 0.25;
      const obstacle = raycast(foot, move, radius + 0.8);
      if (obstacle && Math.abs(obstacle.normal.y) < 0.2 && move.dot(obstacle.normal) < -0.5) {
        const topProbe = foot.clone().addScaledVector(move, obstacle.timeOfImpact + 0.1);
        topProbe.y += 1.8;
        const topHit = raycast(topProbe, new THREE.Vector3(0, -1, 0), 1.8);
        const rise = topHit ? topProbe.y - topHit.timeOfImpact - (p.y - HEIGHT) : 0;
        if (topHit && topHit.collider.handle === obstacle.collider.handle && topHit.normal.y > 0.8 && rise > 0.3 && rise < 1.6) {
          const above = p.clone(); above.y += rise + 0.12;
          for (let d = obstacle.timeOfImpact + radius + 0.3; d <= obstacle.timeOfImpact + 4; d += 0.25) {
            const end = above.clone().addScaledVector(move, d);
            const support = raycast(end, new THREE.Vector3(0, -1, 0), HEIGHT + rise + 0.35);
            if (!support || support.collider.handle === obstacle.collider.handle || support.normal.y < 0.8) continue;
            if (clearPath(p, above.clone().sub(p)) && clearPath(above, end.clone().sub(above))) {
              vault = { above, end, momentum: new THREE.Vector3(v.x, 0, v.z), speed: Math.max(5, Math.hypot(v.x, v.z)) };
              rollTime = 0; state.rollProgress = null;
            }
            break;
          }
        }
      }
    }
    if (vault && (state.anchor || slingshotCharging || slingshotJustLaunched || jump || !moving)) vault = null;
    const canMantle = (wall, intoDir, sideDir, climbVault = false, assist = false) => {
      const landing = p.clone().addScaledVector(intoDir, wall.timeOfImpact + 0.55);
      landing.y += 2.2;
      const roof = raycast(landing, new THREE.Vector3(0, -1, 0), 2.8);
      if (!roof || city.colliderBuildings.get(roof.collider.handle) !== city.colliderBuildings.get(wall.collider.handle) || roof.normal.y <= 0.8) return null;
      landing.y -= roof.timeOfImpact - HEIGHT - 0.05;
      const rise = landing.y - p.y;
      const minRise = climbVault ? -0.35 : 0.1;
      const handGap = landing.y - HEIGHT - 0.05 - (p.y + HEIGHT);
      if (rise <= minRise || (assist ? handGap < -0.15 || handGap > 0.35 : rise >= 2.2)) return null;
      const top = new THREE.Vector3(p.x, Math.max(p.y, landing.y), p.z);
      const side = sideDir.clone().multiplyScalar(0.25);
      const supported = [-1, 1].every(sign => {
        const probe = landing.clone().addScaledVector(side, sign);
        const roofHit = raycast(probe, new THREE.Vector3(0, -1, 0), HEIGHT + 0.25);
        return roofHit && city.colliderBuildings.get(roofHit.collider.handle) === city.colliderBuildings.get(roof.collider.handle) && roofHit.normal.y > 0.8;
      });
      if (!supported || !clearPath(p, top.clone().sub(p)) || !clearPath(top, landing.clone().sub(top))) return null;
      const momentum = climbVault
        ? intoDir.clone().multiplyScalar(5.5).addScaledVector(sideDir, v.dot(sideDir) * 0.45)
        : new THREE.Vector3(v.x, 0, v.z);
      return { landing, height: landing.y, momentum, maxSpeed: climbVault ? 7.5 : 5 };
    };
    const tryMantle = (wall, intoDir, sideDir, climbVault = false, assist = false) => {
      const next = canMantle(wall, intoDir, sideDir, climbVault, assist);
      if (!next) return false;
      mantle = next;
      wallNormal = null;
      wallClimb = false;
      return true;
    };

    if (!state.anchor && !slingshotCharging && !slingshotJustLaunched && !mantle && !wallClimb && jump && !jumpHeldBefore && !grounded && forwardHeld) {
      const wall = raycast(p, forward, 0.8);
      if (isBuilding(wall) && Math.abs(wall.normal.y) < 0.2) {
        tryMantle(wall, forward, new THREE.Vector3(-forward.z, 0, forward.x), false);
      }
    }

    if (!state.anchor && !slingshotCharging && !slingshotJustLaunched && !mantle && !vault && !wallClimb && !wallNormal && !grounded && forwardHeld && move.dot(forward) > 0.5 && !spaceHeld && v.y <= 1 && v.dot(forward) > 0.5) {
      const wall = raycast(p, forward, radius + 0.7);
      if (isBuilding(wall) && Math.abs(wall.normal.y) < 0.2 && forward.dot(wall.normal) < -0.5) {
        tryMantle(wall, forward, new THREE.Vector3(-forward.z, 0, forward.x), false, true);
      }
    }

    const wallJumpFromRun = wallNormal && !wallClimb && jump && !jumpHeldBefore;
    let climbWallHit = null, justLatchedClimb = false;
    if (wallClimb && (!spaceHeld || !moving || state.anchor || mantle)) {
      wallClimb = false;
      wallNormal = null;
      climbCooldown = 0.14;
      if (!state.anchor && !mantle && spaceHeld === false) {
        if (input.keys.has('KeyS') || look.dot(climbNormal) > 0.2) {
          v.addScaledVector(climbNormal, 4.5);
          v.y = Math.max(v.y, 6.5);
        } else {
          const outward = v.dot(climbNormal);
          if (outward < 0.7) v.addScaledVector(climbNormal, 0.7 - outward);
        }
      }
    } else if ((!state.anchor || (!grounded && hadAnchor)) && !slingshotCharging && !slingshotJustLaunched && !mantle && moving && spaceHeld && climbCooldown === 0 && !wallJumpFromRun) {
      const probeRange = radius + 0.65;
      if (wallClimb) {
        const into = climbNormal.clone().negate();
        const lowerOrigin = p.clone().add(new THREE.Vector3(0, -HEIGHT * 0.42, 0));
        const chestOrigin = p.clone().add(new THREE.Vector3(0, HEIGHT * 0.45, 0));
        const direct = raycast(p, into, probeRange + 0.15);
        const lower = raycast(lowerOrigin, into, probeRange + 0.15);
        const chest = raycast(chestOrigin, into, probeRange + 0.15);
        const horizVel = new THREE.Vector3(v.x, 0, v.z);
        if (horizVel.lengthSq() > 0.2) {
          const hDir = horizVel.clone().normalize();
          const insideCorner = raycast(p, hDir, radius + 0.55);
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
          const clearStep = p.clone().addScaledVector(into, radius + 0.45);
          const wrapDir = tang.clone().multiplyScalar(-0.85).addScaledVector(climbNormal, 0.25).normalize();
          const corner = raycast(clearStep, wrapDir, radius + 0.9);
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
        const probes = [];
        if (vHorizNorm) probes.push(vHorizNorm);
        if (lookHoriz.lengthSq() > 0.5) probes.push(lookHoriz);
        probes.push(move);
        if (forward.dot(move) < 0.95) probes.push(forward);
        for (const angle of [0.55, -0.55, 1.1, -1.1, Math.PI / 2, -Math.PI / 2]) {
          const c = Math.cos(angle), s = Math.sin(angle);
          probes.push(new THREE.Vector3(move.x * c - move.z * s, 0, move.x * s + move.z * c));
        }
        const maxDist = state.anchor ? radius + 0.45 : probeRange;
        for (const dir of probes) {
          const wall = raycast(p, dir, maxDist);
          if (isBuilding(wall) && Math.abs(wall.normal.y) < 0.2 &&
              (move.dot(wall.normal) < 0.25 || (vHorizNorm && vHorizNorm.dot(wall.normal) < -0.15) || lookHoriz.dot(wall.normal) < -0.15)) {
            climbWallHit = wall;
            break;
          }
        }
        if (climbWallHit) {
          if (state.anchor) {
            detach();
            regrabDelay = 0.25;
            lmbHoldBlocked = true;
          }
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

    if (!wallClimb && !state.anchor && !slingshotCharging && !slingshotJustLaunched && !mantle && !grounded && forwardHeld && (!wallUsed || wallNormal)) {
      const sides = [right, right.clone().negate()];
      const wall = sides.map(side => raycast(p, side, 0.65)).find(hit => isBuilding(hit) && Math.abs(hit.normal.y) < 0.2 && Math.abs(move.dot(hit.normal)) < 0.65);
      if (wall && wallTime < 1.2) {
        wallNormal = new THREE.Vector3().copy(wall.normal);
        wallUsed = true;
        wallTime += dt;
      } else wallNormal = null;
    } else if (!mantle && !wallClimb) wallNormal = null;

    if (vault) {
      if (!vault.crossing && p.y >= vault.above.y - 0.08) vault.crossing = true;
      const target = vault.crossing ? vault.end : vault.above;
      const delta = target.clone().sub(p);
      if (!clearPath(p, delta)) vault = null;
      else if (delta.length() < 0.08) {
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
      const target = p.y < mantle.height - 0.04 ? new THREE.Vector3(p.x, mantle.height, p.z) : mantle.landing;
      const delta = target.clone().sub(p);
      if (!(forwardHeld || moving) || !clearPath(p, delta)) mantle = null;
      else if (delta.length() < 0.08) {
        v.x = mantle.momentum.x; v.z = mantle.momentum.z;
        mantle = null;
      } else {
        const speed = Math.min(mantle.maxSpeed || 5, delta.length() / dt);
        v.copy(delta.normalize().multiplyScalar(speed));
        v.y -= world.gravity.y * dt;
        state.mode = 'mantle';
      }
    }
    if (vault || mantle) {
      // Mantling remains a dynamic body, so collisions still stop the movement.
    } else if (slingshotCharging) {
      const damp = Math.exp(-dt * 20);
      v.x *= damp;
      v.z *= damp;
      state.mode = 'slingshot';
    } else if (slingshotJustLaunched) {
      state.mode = 'air';
    } else if (wallClimb) {
      const into = climbNormal.clone().negate();
      const wallUp = new THREE.Vector3(0, 1, 0);
      const wallRight = new THREE.Vector3().crossVectors(into, wallUp).normalize();
      const facing = Math.max(0, look.x * into.x + look.z * into.z);
      let aimSide = look.dot(wallRight) + move.dot(wallRight) * 0.45;
      let aimUp = look.y + 0.72 * facing;
      if (input.keys.has('KeyS') && !input.keys.has('KeyW')) aimUp -= 0.75;
      if (grounded && aimUp < 0.05) {
        wallClimb = false;
        wallNormal = null;
        state.mode = 'ground';
      } else {
        climbDir.copy(wallRight).multiplyScalar(aimSide).addScaledVector(wallUp, aimUp);
        if (climbDir.lengthSq() < 1e-4) climbDir.copy(wallUp);
        else climbDir.normalize();

        const targetClimbSpeed = 18;
        const inwardSpeed = Math.max(0, -v.dot(climbNormal));
        const tangentVel = v.clone().addScaledVector(climbNormal, -v.dot(climbNormal));
        if (justLatchedClimb && climbDir.y > 0) {
          // Arrest downward fall immediately on foot/hand plant and convert impact inertia upward.
          if (tangentVel.y < 0) tangentVel.y = 0;
          tangentVel.addScaledVector(climbDir, Math.min(7, inwardSpeed * 0.35));
        }
        const speedLimit = Math.max(targetClimbSpeed, tangentVel.length() * Math.exp(-dt * 1.4));
        tangentVel.copy(climbDir).multiplyScalar(speedLimit);

        // Keep gentle wall adhesion without fighting corner curvature.
        const wallDist = climbWallHit ? Math.max(0, climbWallHit.timeOfImpact - radius) : 0;
        const stickNormal = -THREE.MathUtils.clamp(1.2 + wallDist * 14, 1.2, 6);
        v.copy(tangentVel).addScaledVector(climbNormal, stickNormal);
        v.y -= world.gravity.y * dt;

        // Face gently into the wall with a subtle lean toward horizontal climb direction.
        const desiredFace = into.clone().multiplyScalar(0.84)
          .addScaledVector(wallRight, climbDir.dot(wallRight) * 0.42).normalize();
        lastClimbFace.lerp(desiredFace, 1 - Math.exp(-dt * 14)).normalize();
        state.heading = Math.atan2(lastClimbFace.x, lastClimbFace.z);
        state.mode = 'wallclimb';
      }
    } else if (wallNormal && jump && !jumpHeldBefore) {
      v.addScaledVector(wallNormal, 5 - Math.min(0, v.dot(wallNormal)));
      v.y = 8;
      wallNormal = null;
      climbCooldown = 0.22;
      state.mode = 'air';
    } else if (wallNormal) {
      const tangent = move.clone().addScaledVector(wallNormal, -move.dot(wallNormal)).normalize();
      const along = v.dot(tangent);
      v.addScaledVector(tangent, Math.max(0, Math.min(16 * dt, 7 - along)));
      if (v.dot(wallNormal) <= 0) v.addScaledVector(wallNormal, Math.max(-6 * dt, -1 - v.dot(wallNormal)));
      v.y -= world.gravity.y * dt * 0.8;
      state.mode = 'wallrun';
    } else if (state.anchor) {
      const toward = new THREE.Vector3().subVectors(state.anchor, p);
      const distance = toward.length();
      if (distance > 1e-4) toward.multiplyScalar(1 / distance);
      else toward.set(0, 1, 0);
      if (spaceHeld) orbiting = false;
      if (!orbiting && !spaceHeld && moving && distance < 14) {
        orbiting = true;
        orbitSign = input.keys.has('KeyA') || input.keys.has('KeyS') ? -1 : 1;
        state.ropeLength = Math.max(10, state.ropeLength);
      }
      const minRope = orbiting ? 10 : 2.8;
      const reelSpeed = state.ropeLength > 8 ? 18 : THREE.MathUtils.lerp(6, 18, Math.max(0, (state.ropeLength - minRope) / (8 - minRope)));
      state.ropeLength = Math.max(minRope, state.ropeLength - reelSpeed * dt);
      if (orbiting) {
        if (moving) {
          const side = Number(input.keys.has('KeyD')) - Number(input.keys.has('KeyA'));
          if (side) orbitSign = side;
          const orbitDir = new THREE.Vector3().crossVectors(attachedNormal, toward);
          if (orbitDir.lengthSq() < 1e-4) orbitDir.crossVectors(attachedNormal, new THREE.Vector3(0, 1, 0));
          if (orbitDir.lengthSq() < 1e-4) orbitDir.copy(right);
          orbitDir.normalize();
          const acceleration = THREE.MathUtils.clamp(50 - v.dot(orbitDir) * orbitSign, 0, 55 * dt);
          v.addScaledVector(orbitDir, acceleration * orbitSign);
        }
      } else {
        move.addScaledVector(toward, -move.dot(toward));
        v.addScaledVector(move, 13 * dt);
      }
      const outward = -v.dot(toward);
      const gravityOutward = -new THREE.Vector3().copy(world.gravity).dot(toward) * dt;
      const allowedOutward = (state.ropeLength - distance) / dt;
      const correction = outward + gravityOutward - allowedOutward;
      if (correction > 0) v.addScaledVector(toward, correction);
      state.mode = orbiting ? 'swing' : 'pull';

      // Auto-detach only when pulling straight into a wall near its roof cornice to arc onto the roof.
      if (distance <= minRope + 2.2 && state.ropeLength <= minRope + 1.8 && (v.dot(toward) > 1.0 || v.y > 1.0)) {
        const hToward = new THREE.Vector3(state.anchor.x - p.x, 0, state.anchor.z - p.z);
        const hDist = hToward.length();
        const lookHoriz = new THREE.Vector3(look.x, 0, look.z);
        if (hDist > 0.3 && lookHoriz.lengthSq() > 1e-4) {
          const hDir = hToward.multiplyScalar(1 / hDist);
          lookHoriz.normalize();
          const wallProbe = new THREE.Vector3(p.x, Math.min(p.y, state.anchor.y), p.z);
          const wallHit = raycast(wallProbe, hDir, 5.5);
          const sameBuilding = (hit) => hit && city.colliderBuildings.get(hit.collider.handle) === city.colliderBuildings.get(attachedCollider);
          const vHoriz = new THREE.Vector3(v.x, 0, v.z);
          const vHorizOk = vHoriz.lengthSq() <= 4 || vHoriz.clone().normalize().dot(wallHit?.normal || hDir) < -0.75;
          if (sameBuilding(wallHit) && Math.abs(wallHit.normal.y) < 0.25 && wallHit.timeOfImpact <= 4.8 &&
              hDir.dot(wallHit.normal) < -0.88 && lookHoriz.dot(wallHit.normal) < -0.85 && vHorizOk) {
            const intoWall = new THREE.Vector3(-wallHit.normal.x, 0, -wallHit.normal.z).normalize();
            const roofOrigin = new THREE.Vector3(
              p.x + intoWall.x * (wallHit.timeOfImpact + 1.1),
              Math.max(p.y, state.anchor.y) + 3.5,
              p.z + intoWall.z * (wallHit.timeOfImpact + 1.1),
            );
            const roofHit = raycast(roofOrigin, new THREE.Vector3(0, -1, 0), 7.0);
            if (sameBuilding(roofHit) && roofHit.normal.y > 0.8) {
              const roofY = roofOrigin.y - roofHit.timeOfImpact;
              const clearanceHit = raycast(new THREE.Vector3(p.x, roofY + HEIGHT + 0.3, p.z), intoWall, wallHit.timeOfImpact + 1.4);
              const canArcOver = wallHit.timeOfImpact >= 1.1 || p.y >= roofY - 1.0;
              if (roofY - state.anchor.y <= 3.0 && roofY - (p.y - HEIGHT) <= 5.5 && p.y <= roofY + 1.6 && !clearanceHit) {
                if (canArcOver) {
                  detach();
                  lmbHoldBlocked = true;
                  const riseNeeded = Math.max(0.5, roofY + HEIGHT + 0.55 - p.y);
                  const minUp = Math.sqrt(2 * Math.abs(world.gravity.y) * riseNeeded) + 1.8;
                  v.y = Math.min(18, Math.max(v.y, minUp));
                  const intoSpeed = v.x * intoWall.x + v.z * intoWall.z;
                  const targetInto = Math.max(7.5, Math.min(12, wallHit.timeOfImpact * 2.8));
                  if (intoSpeed < targetInto) v.addScaledVector(intoWall, targetInto - intoSpeed);
                  state.mode = 'air';
                } else {
                  // Too close to the wall face below the lip: boost straight up past the lip first.
                  v.y = Math.max(v.y, 12);
                }
              }
            }
          }
        }
      }
    } else {
      const targetSpeed = 18;
      const horizontal = new THREE.Vector3(v.x, 0, v.z);
      if (!hadAnchor && state.grounded && !((hopWindow > 0 || !groundedBeforeStep) && moving && horizontal.dot(move) > 0 && horizontal.length() > targetSpeed)) {
        if (moving) {
          const target = move.multiplyScalar(targetSpeed);
          v.x = target.x; v.z = target.z;
        } else if (horizontal.length() <= targetSpeed) {
          v.x = 0; v.z = 0;
        } else {
          const delta = horizontal.clone().negate().clampLength(0, 55 * dt);
          v.add(delta);
        }
      } else if (!hadAnchor && moving) {
        if (state.grounded) {
          const limit = Math.max(targetSpeed, horizontal.length());
          horizontal.addScaledVector(move, 8 * dt).clampLength(0, limit);
        } else {
          state.airSteer.copy(move);
          for (const direction of [forward, right]) {
            const intent = move.dot(direction);
            const along = horizontal.dot(direction) * Math.sign(intent);
            const acceleration = Math.min(16 * dt * Math.abs(intent), Math.max(0, AIR_SPEED * Math.abs(intent) - along));
            horizontal.addScaledVector(direction, Math.sign(intent) * acceleration);
          }
        }
        v.x = horizontal.x; v.z = horizontal.z;
      }
      if (!state.grounded) {
        state.heading = previousHeading;
        if (Math.hypot(v.x, v.z) > 0.5) {
          const angle = Math.atan2(v.x, v.z) - previousHeading;
          state.heading += Math.atan2(Math.sin(angle), Math.cos(angle)) * (1 - Math.exp(-dt * 4));
        }
      }
      state.mode = state.grounded ? 'ground' : 'air';
    }
    previousVertical = v.y;
    // The 1 cm skin avoids ambiguous cast normals at an existing floor contact; CCD handles contact recovery.
    for (let i=0;i<3;i++) {
      sweepVelocity.copy(v).addScaledVector(world.gravity,dt);
      const impact=world.castShape(p,rotation,sweepVelocity,sweepShape,0,dt,false,undefined,collider.collisionGroups(),collider,body);
      if (!impact) break;
      const inward=-sweepVelocity.dot(impact.normal1);
      if (inward<1e-5) break;
      const allowed=Math.max(0,inward*impact.time_of_impact-.01)/dt;
      if (state.anchor && Math.abs(impact.normal1.y)<.55 && inward>allowed &&
          (state.anchor.x-p.x)*impact.normal1.x+(state.anchor.y-p.y)*impact.normal1.y+(state.anchor.z-p.z)*impact.normal1.z < -1e-5) sweepBlockedRope=true;
      v.addScaledVector(impact.normal1,inward-allowed);
    }
    body.setLinvel(v, true);

    const actions = state.actions;
    actions.tether = !state.anchor && !!state.candidateAnchor;
    actions.pull = false;
    actions.wallClimbing = wallClimb;
    actions.wallJump = !wallClimb && !!wallNormal && state.mode === 'wallrun';
    actions.mantle = false;
    actions.wallRun = false;
    actions.wallClimb = false;

    if (!wallClimb && !mantle && !slingshotCharging) {
      if (!state.anchor && !state.grounded) {
        const ledgeWall = raycast(p, forward, 1.35);
        if (isBuilding(ledgeWall) && Math.abs(ledgeWall.normal.y) < 0.2) {
          actions.mantle = !!canMantle(ledgeWall, forward, new THREE.Vector3(-forward.z, 0, forward.x), false);
        }
        if (!wallUsed && !wallNormal) {
          actions.wallRun = [right, right.clone().negate()].some(side => {
            const sideHit = raycast(p, side, 1.75);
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
            const w = raycast(p, dir, radius + 2.5);
            if (isBuilding(w) && Math.abs(w.normal.y) < 0.2) { actions.wallClimb = true; break; }
          }
          if (!actions.wallClimb && vHorizLen > 3 && vHorizNorm) {
            const ahead = Math.min(9, Math.max(3.2, vHorizLen * 0.48));
            const w = raycast(p, vHorizNorm, ahead);
            if (isBuilding(w) && Math.abs(w.normal.y) < 0.2 && vHorizNorm.dot(w.normal) < -0.2) {
              actions.wallClimb = true;
            }
          }
        } else {
          const upper = p.clone().add(new THREE.Vector3(0, 1.8, 0));
          for (const dir of [hasLook ? lookHoriz : null, moving ? move : null].filter(Boolean)) {
            const w = raycast(p, dir, radius + 2.2);
            if (isBuilding(w) && Math.abs(w.normal.y) < 0.2 && dir.dot(w.normal) < -0.35 && isBuilding(raycast(upper, dir, radius + 2.4))) {
              actions.wallClimb = true;
              break;
            }
          }
        }
      }
    }
  }

  function afterStep() {
    sync();
    if (state.turret) {
      state.mode = 'turret';
      state.grounded = true;
      state.landImpact = 0;
      state.wallNormal = null;
      state.candidateAnchor = null;
      Object.keys(state.actions).forEach(key => { state.actions[key] = false; });
      return;
    }
    if (sweepBlockedRope && state.anchor) {
      state.ropeLength = Math.max(state.ropeLength, state.position.distanceTo(state.anchor));
    }
    sweepBlockedRope = false;
    state.wallNormal = wallNormal?.clone() ?? null;
    state.grounded = !!groundHit(state.position) && state.velocity.y <= 1;
    state.landImpact = !groundedBeforeStep && state.grounded ? Math.max(0, -previousVertical) : 0;
    const swimming = state.grounded && state.position.y - HEIGHT < 0.2 && !groundClear([state.position.x, state.position.z], city.waterAreas || []);
    if (!groundedBeforeStep && state.grounded && !swimming) {
      hopWindow = 0.12;
      if (state.landImpact > 8 && Math.hypot(state.velocity.x, state.velocity.z) > 4 && !state.anchor && !slingshotCharging) {
        rollTime = 0.55; state.rollProgress = 0;
      }
    }
    if (state.anchor || slingshotCharging || swimming) { rollTime = 0; state.rollProgress = null; }
    if (slingshotCharging) state.mode = 'slingshot';
    else if (!state.anchor && !mantle && !vault && !wallNormal) state.mode = swimming ? 'swim' : state.grounded ? 'ground' : 'air';
    state.actions.wallClimbing = wallClimb && state.mode === 'wallclimb';
    state.actions.wallJump = !wallClimb && !!wallNormal && state.mode === 'wallrun';
    state.actions.tether = !state.anchor && !!state.candidateAnchor;
    state.actions.pull = false;
  }

  function reset(destination = spawn) {
    state.milking = null;
    detach();
    state.turret = null; state.ejectImpulse = null; state.turretReturnPosition = null; wasOnTurret = false;
    body.setGravityScale(1, true);
    mantle = null; vault = null; rollTime = 0; hopWindow = 0; state.rollProgress = null; wallNormal = null; wallTime = 0; wallUsed = false;
    wallClimb = false; climbCooldown = 0; lmbHoldBlocked = false; climbNormal.set(0, 0, 0); climbDir.set(0, 0, 0);
    slingshotCharging = false; slingshotTime = 0; slingshotCooldown = 0; slingshotBlock = false;
    state.slingshotCharge = 0; state.slingshotDir = null; state.slingshotRelease = 0; state.slingshotPower = 0;
    body.setTranslation(destination, true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    world.propagateModifiedBodyPositionsToColliders();
    state.candidateAnchor = null;
    state.landImpact = 0;
    state.wallNormal = null;
    state.airSteer.set(0, 0, 0);
    state.grounded = false;
    state.mode = 'air';
    Object.keys(state.actions).forEach(key => { state.actions[key] = false; });
    regrabDelay = 0; sweepBlockedRope = false;
    jumpHeld = input.pressed.has('Space');
    sync();
  }
  function dispose() { world.removeRigidBody(body); }
  return { body, collider, state, update, afterStep, reset, dispose };
}
