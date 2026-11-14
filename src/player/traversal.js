import * as THREE from 'three';

const REACH = 120, AIR_SPEED = 18;

export function createTraversal({ world, RAPIER, camera, scene, city, input, character = 'hero' }) {
  const HEIGHT = character === 'boxer' ? 1.225 : 1.05, radius = character === 'boxer' ? .43 : .35;
  const spawn = city.spawn.clone();
  spawn.y += HEIGHT - 1.05;
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(spawn.x, spawn.y, spawn.z).setCcdEnabled(true)
    .lockRotations());
  const collider = world.createCollider(RAPIER.ColliderDesc.capsule(HEIGHT-radius, radius)
    .setFriction(0).setRestitution(0), body);
  const state = {
    character, halfHeight: HEIGHT,
    position: spawn.clone(), velocity: new THREE.Vector3(), airSteer: new THREE.Vector3(), heading: 0, speed: 0,
    mode: 'air', grounded: false, anchor: null, candidateAnchor: null,
    ropeLength: 0, landImpact: 0, wallNormal: null, message: '',
  };
  let attachedCollider = null;
  let takeupLength = 0;
  let regrabDelay = 0, sweepBlockedRope = false;
  let jumpHeld = false;
  let previousVertical = 0;
  let groundedBeforeStep = false;
  let wallTime = 0, wallUsed = false, wallNormal = null, mantle = null;
  const rotation = { x: 0, y: 0, z: 0, w: 1 }, sweepVelocity = new THREE.Vector3();
  const sweepShape = new RAPIER.Capsule(HEIGHT-radius, radius-.01);

  const raycast = (origin, direction, distance) => world.castRayAndGetNormal(
    new RAPIER.Ray(origin, direction), distance, true, undefined, collider.collisionGroups(), collider, body,
  );
  const position = () => new THREE.Vector3().copy(body.translation());
  const isBuilding = hit => hit && city.colliderBuildings.has(hit.collider.handle);
  const groundHit = p => {
    const hit = raycast(p, new THREE.Vector3(0, -1, 0), HEIGHT + 0.16);
    return hit && hit.normal.y > 0.55 ? hit : null;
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
      best = { point: p.clone().addScaledVector(look, direct.timeOfImpact), collider: direct.collider };
      bestScore = 1.1;
    }
    for (const point of city.anchorPoints) {
      const delta = new THREE.Vector3().subVectors(point, p);
      const distance = delta.length();
      if (distance < 3 || distance > REACH || point.y < Math.max(8, p.y + 1)) continue;
      delta.multiplyScalar(1 / distance);
      const alignment = delta.dot(look);
      if (alignment < 0.35) continue;
      const hit = raycast(p, delta, distance + 0.15);
      // The first hit must be at the nominated surface, not another wall on its way.
      if (!isBuilding(hit) || Math.abs(hit.timeOfImpact - distance) > 0.6) continue;
      const score = alignment - distance / REACH * 0.2 + Math.max(0, delta.y) * 0.12;
      if (score > bestScore) {
        bestScore = score;
        best = { point: p.clone().addScaledVector(delta, hit.timeOfImpact), collider: hit.collider };
      }
    }
    return best;
  };
  const detach = () => {
    state.anchor = null;
    state.ropeLength = 0;
    takeupLength = 0;
    attachedCollider = null;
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
    regrabDelay = Math.max(0,regrabDelay-dt);
    sweepBlockedRope = false;
    groundedBeforeStep = state.grounded;
    const hadAnchor = !!state.anchor;
    const p = position();
    const v = new THREE.Vector3().copy(body.linvel());
    const hit = groundHit(p);
    const grounded = !!hit && v.y <= 1;
    state.grounded = grounded;
    const candidate = findCandidate(p);
    state.candidateAnchor = candidate?.point.clone() ?? null;
    const holding = input.buttons.has(0);
    if (!holding) { if (state.anchor) detach(); regrabDelay = 0; }
    if (holding && !state.anchor && candidate && regrabDelay === 0) {
      state.anchor = candidate.point.clone();
      attachedCollider = candidate.collider.handle;
      state.ropeLength = p.distanceTo(state.anchor);
      // shortcut: streets are flat at Y=0; sample terrain here when elevations are introduced.
      takeupLength = grounded ? Math.min(state.ropeLength, Math.max(6, state.anchor.y - 6)) : state.ropeLength;
      if (grounded) {
        const launch = state.anchor.clone().sub(p).setY(0).normalize();
        v.addScaledVector(launch, 8);
      }
    }
    if (state.anchor && !ropeClear(p)) { detach(); regrabDelay = 0.2; }
    if (state.anchor && grounded) {
      v.y = Math.max(v.y, 8.5);
      state.grounded = false;
      takeupLength = Math.min(state.ropeLength, Math.max(6, state.anchor.y - 6));
    }

    const yaw = input.yaw || 0;
    const forward = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const right = new THREE.Vector3(-Math.cos(yaw), 0, Math.sin(yaw));
    const previousHeading = state.heading;
    const move = new THREE.Vector3();
    if (input.keys.has('KeyW')) move.add(forward);
    if (input.keys.has('KeyS')) move.sub(forward);
    if (input.keys.has('KeyD')) move.add(right);
    if (input.keys.has('KeyA')) move.sub(right);
    if (move.lengthSq() > 0) {
      move.normalize();
      state.heading = Math.atan2(move.x, move.z);
    }
    const jump = input.pressed.has('Space');
    const jumpHeldBefore = jumpHeld;
    if (jump && !jumpHeld && grounded && !state.anchor) {
      v.y = 8.5;
      state.grounded = false;
    }
    jumpHeld = jump;

    if (grounded) { wallUsed = false; wallTime = 0; wallNormal = null; }
    if (state.anchor) { mantle = null; wallNormal = null; }
    const forwardHeld = input.keys.has('KeyW');
    const shape = new RAPIER.Capsule(HEIGHT-radius-.02, radius-.03);
    const clearPath = (from, delta) => !world.castShape(from, rotation, delta, shape, 0, 1, true, undefined, collider.collisionGroups(), collider, body);
    if (!state.anchor && !mantle && jump && !jumpHeldBefore && !grounded && forwardHeld) {
      const wall = raycast(p, forward, 0.8);
      if (isBuilding(wall) && Math.abs(wall.normal.y) < 0.2) {
        const landing = p.clone().addScaledVector(forward, wall.timeOfImpact + 0.55);
        landing.y += 2.2;
        const roof = raycast(landing, new THREE.Vector3(0, -1, 0), 2.4);
        if (roof && city.colliderBuildings.get(roof.collider.handle) === city.colliderBuildings.get(wall.collider.handle) && roof.normal.y > 0.8) {
          landing.y -= roof.timeOfImpact - HEIGHT - 0.05;
          const rise = landing.y - p.y;
          const top = p.clone().add(new THREE.Vector3(0, rise, 0));
          const side = new THREE.Vector3(-forward.z, 0, forward.x).multiplyScalar(0.25);
          const supported = [-1, 1].every(sign => {
            const probe = landing.clone().addScaledVector(side, sign);
            const hit = raycast(probe, new THREE.Vector3(0, -1, 0), HEIGHT + 0.2);
            return hit && city.colliderBuildings.get(hit.collider.handle) === city.colliderBuildings.get(roof.collider.handle) && hit.normal.y > 0.8;
          });
          if (rise > 0.1 && rise < 2.2 && supported && clearPath(p, top.clone().sub(p)) && clearPath(top, landing.clone().sub(top))) {
            mantle = { landing, height: landing.y, momentum: new THREE.Vector3(v.x, 0, v.z) };
            wallNormal = null;
          }
        }
      }
    }
    if (!state.anchor && !mantle && !grounded && forwardHeld && (!wallUsed || wallNormal)) {
      const sides = [right, right.clone().negate()];
      const wall = sides.map(side => raycast(p, side, 0.65)).find(hit => isBuilding(hit) && Math.abs(hit.normal.y) < 0.2 && Math.abs(move.dot(hit.normal)) < 0.65);
      if (wall && wallTime < 1.2) {
        wallNormal = new THREE.Vector3().copy(wall.normal);
        wallUsed = true;
        wallTime += dt;
      } else wallNormal = null;
    } else if (!mantle) wallNormal = null;

    if (mantle) {
      const target = p.y < mantle.height - 0.04 ? new THREE.Vector3(p.x, mantle.height, p.z) : mantle.landing;
      const delta = target.clone().sub(p);
      if (!forwardHeld || !clearPath(p, delta)) mantle = null;
      else if (delta.length() < 0.08) {
        v.x = mantle.momentum.x; v.z = mantle.momentum.z;
        mantle = null;
      } else {
        const speed = Math.min(5, delta.length() / dt);
        v.copy(delta.normalize().multiplyScalar(speed));
        v.y -= world.gravity.y * dt;
        state.mode = 'mantle';
      }
    }
    if (mantle) {
      // Mantling remains a dynamic body, so collisions still stop the movement.
    } else if (wallNormal && jump && !jumpHeldBefore) {
      v.addScaledVector(wallNormal, 5 - Math.min(0, v.dot(wallNormal)));
      v.y = 8;
      wallNormal = null;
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
      toward.normalize();
      const pulling = input.buttons.has(2);
      if (pulling) state.ropeLength = Math.max(2, state.ropeLength - 18 * dt);
      else if (state.ropeLength > takeupLength) state.ropeLength = Math.max(takeupLength, state.ropeLength - 18 * dt);
      // Input pumps along the tangent; the rope never applies a force away from its anchor.
      move.addScaledVector(toward, -move.dot(toward));
      v.addScaledVector(move, 13 * dt);
      const outward = -v.dot(toward);
      const gravityOutward = -new THREE.Vector3().copy(world.gravity).dot(toward) * dt;
      const allowedOutward = (state.ropeLength - distance) / dt;
      const correction = outward + gravityOutward - allowedOutward;
      if (correction > 0) v.addScaledVector(toward, correction);
      state.mode = pulling ? 'pull' : 'swing';
    } else {
      const targetSpeed = input.keys.has('ShiftLeft') || input.keys.has('ShiftRight') ? 9 : 5.5;
      const moving = move.lengthSq() > 0;
      const horizontal = new THREE.Vector3(v.x, 0, v.z);
      if (!hadAnchor && state.grounded) {
        const delta = move.multiplyScalar(targetSpeed).sub(horizontal).clampLength(0, 35 * dt);
        v.add(delta);
      } else if (!hadAnchor && moving) {
        state.airSteer.copy(move);
        for (const direction of [forward, right]) {
          const intent = move.dot(direction);
          const along = horizontal.dot(direction) * Math.sign(intent);
          const acceleration = Math.min(16 * dt * Math.abs(intent), Math.max(0, AIR_SPEED * Math.abs(intent) - along));
          horizontal.addScaledVector(direction, Math.sign(intent) * acceleration);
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
  }

  function afterStep() {
    sync();
    if (sweepBlockedRope && state.anchor) {
      const length = Math.max(state.ropeLength, state.position.distanceTo(state.anchor));
      if (takeupLength >= state.ropeLength) takeupLength = Math.max(takeupLength, length);
      state.ropeLength = length;
    }
    sweepBlockedRope = false;
    state.wallNormal = wallNormal?.clone() ?? null;
    state.grounded = !!groundHit(state.position) && state.velocity.y <= 1;
    state.landImpact = !groundedBeforeStep && state.grounded ? Math.max(0, -previousVertical) : 0;
    if (!state.anchor && !mantle && !wallNormal) state.mode = state.grounded ? 'ground' : 'air';
  }

  function reset(destination = spawn) {
    detach();
    mantle = null; wallNormal = null; wallTime = 0; wallUsed = false;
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
    regrabDelay = 0; sweepBlockedRope = false;
    jumpHeld = input.pressed.has('Space');
    sync();
  }
  function dispose() { world.removeRigidBody(body); }
  return { body, collider, state, update, afterStep, reset, dispose };
}
