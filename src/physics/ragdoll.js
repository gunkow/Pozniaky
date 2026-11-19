import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);

// Bone layout relative to standing character center (y = halfHeight = 0.9 * scale).
// Every child limb segment points along -Y in its identity rotation, matching people-model.js and hero.js.
function buildSpecs(scale, width) {
  const s = scale;
  const w = width;
  return {
    torso: { pos: [0, 0.12 * s, 0], halfH: 0.21 * s, r: 0.17 * s * w, mass: 28, ball: false },
    head: { pos: [0, 0.68 * s, 0.01 * s], r: 0.145 * s, mass: 5, ball: true },
    armL: { pos: [-0.255 * s * w, 0.34 * s, 0], halfH: 0.11 * s, r: 0.062 * s, mass: 3.2, ball: false },
    foreL: { pos: [-0.255 * s * w, 0.04 * s, 0], halfH: 0.10 * s, r: 0.052 * s, mass: 2.2, ball: false },
    armR: { pos: [0.255 * s * w, 0.34 * s, 0], halfH: 0.11 * s, r: 0.062 * s, mass: 3.2, ball: false },
    foreR: { pos: [0.255 * s * w, 0.04 * s, 0], halfH: 0.10 * s, r: 0.052 * s, mass: 2.2, ball: false },
    legL: { pos: [-0.115 * s * w, -0.28 * s, 0], halfH: 0.13 * s, r: 0.078 * s, mass: 7.5, ball: false },
    shinL: { pos: [-0.115 * s * w, -0.66 * s, 0], halfH: 0.13 * s, r: 0.066 * s, mass: 5.0, ball: false },
    legR: { pos: [0.115 * s * w, -0.28 * s, 0], halfH: 0.13 * s, r: 0.078 * s, mass: 7.5, ball: false },
    shinR: { pos: [0.115 * s * w, -0.66 * s, 0], halfH: 0.13 * s, r: 0.066 * s, mass: 5.0, ball: false },
  };
}

export function createRagdoll({
  world,
  RAPIER,
  position,
  rotation = new THREE.Quaternion(),
  velocity = { x: 0, y: 0, z: 0 },
  angvel = { x: 0, y: 0, z: 0 },
  scale = 1,
  width = 1,
  collisionGroups = 0x00020001,
  hitLocalPoint = null,
  hitOrigin = null,
  restitution = 0.05,
  friction = 0.82,
  linearDamping = 0.24,
  angularDamping = null,
  groundedLinearDamping = null,
  groundedAngularDamping = null,
  cohesiveSpin = false,
  activeRecovery = false,
  recoveryHeading = null,
}) {
  const s = Math.max(0.75, scale);
  const w = Math.max(0.75, width);
  const specs = buildSpecs(s, w);
  const parts = {};
  const colliders = [];
  const handles = [];
  const joints = [];
  const tmpV = new THREE.Vector3();
  const basePos = new THREE.Vector3(position.x, position.y, position.z);
  const baseQuat = new THREE.Quaternion(rotation.x, rotation.y, rotation.z, rotation.w);
  const rotObj = { x: baseQuat.x, y: baseQuat.y, z: baseQuat.z, w: baseQuat.w };

  // Ensure initial spawn doesn't push lower shins underground.
  const lowestOffset = -0.86 * s;
  if (basePos.y + lowestOffset < 0.02) {
    basePos.y = 0.02 - lowestOffset;
  }

  const torsoAngDamp = angularDamping ? (angularDamping.torso ?? angularDamping) : 3.8;
  const limbAngDamp = angularDamping ? (angularDamping.limb ?? angularDamping) : 4.8;

  for (const [name, sp] of Object.entries(specs)) {
    tmpV.set(sp.pos[0], sp.pos[1], sp.pos[2]).applyQuaternion(baseQuat).add(basePos);
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(tmpV.x, tmpV.y, tmpV.z)
        .setRotation(rotObj)
        .setCcdEnabled(name === 'torso' || name === 'head')
        .setLinearDamping(linearDamping)
        .setAngularDamping(name === 'torso' ? torsoAngDamp : name === 'head' ? Math.max(limbAngDamp, 3.2) : limbAngDamp),
    );
    const shapeDesc = sp.ball
      ? RAPIER.ColliderDesc.ball(sp.r)
      : RAPIER.ColliderDesc.capsule(sp.halfH, sp.r);
    const collider = world.createCollider(
      shapeDesc
        .setMass(sp.mass)
        .setFriction(friction)
        .setRestitution(name === 'head' ? Math.min(0.06, restitution) : name === 'torso' ? restitution : restitution * 0.85)
        .setCollisionGroups(collisionGroups),
      body,
    );
    parts[name] = { body, collider };
    colliders.push(collider);
    handles.push(collider.handle);
  }

  const addSpherical = (aName, aAnchor, bName, bAnchor) => {
    const j = world.createImpulseJoint(
      RAPIER.JointData.spherical(aAnchor, bAnchor),
      parts[aName].body,
      parts[bName].body,
      true,
    );
    j.setContactsEnabled(false);
    joints.push(j);
  };

  const addRevolute = (aName, aAnchor, bName, bAnchor, min, max, axis = { x: 1, y: 0, z: 0 }) => {
    const len = Math.hypot(axis.x, axis.y, axis.z) || 1;
    const normAxis = { x: axis.x / len, y: axis.y / len, z: axis.z / len };
    const j = world.createImpulseJoint(
      RAPIER.JointData.revolute(aAnchor, bAnchor, normAxis),
      parts[aName].body,
      parts[bName].body,
      true,
    );
    j.setContactsEnabled(false);
    j.setLimits(min, max);
    joints.push(j);
    return j;
  };

  const addSpring = (joint, target, stiffness, damping) => {
    joint.configureMotorModel(RAPIER.MotorModel.AccelerationBased);
    joint.configureMotorPosition(target, stiffness, damping);
  };

  const neck = addRevolute('torso', { x: 0, y: 0.39 * s, z: 0 }, 'head', { x: 0, y: -0.17 * s, z: 0 }, -0.28, 0.36);
  addSpring(neck, 0.08, 36, 10);
  addSpherical('torso', { x: -0.255 * s * w, y: 0.36 * s, z: 0 }, 'armL', { x: 0, y: 0.14 * s, z: 0 });
  const elbowL = addRevolute('armL', { x: 0, y: -0.15 * s, z: 0 }, 'foreL', { x: 0, y: 0.15 * s, z: 0 }, -2.25, 0.05);
  addSpring(elbowL, -0.42, 12, 3.4);
  addSpherical('torso', { x: 0.255 * s * w, y: 0.36 * s, z: 0 }, 'armR', { x: 0, y: 0.14 * s, z: 0 });
  const elbowR = addRevolute('armR', { x: 0, y: -0.15 * s, z: 0 }, 'foreR', { x: 0, y: 0.15 * s, z: 0 }, -2.25, 0.05);
  addSpring(elbowR, -0.42, 12, 3.4);
  const hipL = addRevolute('torso', { x: -0.115 * s * w, y: -0.22 * s, z: 0 }, 'legL', { x: 0, y: 0.18 * s, z: 0 }, -1.25, 0.30, { x: 0.99, y: 0.04, z: 0.12 });
  addSpring(hipL, -0.22, 26, 5.0);
  const kneeL = addRevolute('legL', { x: 0, y: -0.19 * s, z: 0 }, 'shinL', { x: 0, y: 0.19 * s, z: 0 }, -0.05, 2.25);
  addSpring(kneeL, 0.42, 18, 4.0);
  const hipR = addRevolute('torso', { x: 0.115 * s * w, y: -0.22 * s, z: 0 }, 'legR', { x: 0, y: 0.18 * s, z: 0 }, -1.25, 0.30, { x: 0.99, y: -0.04, z: -0.12 });
  addSpring(hipR, -0.14, 26, 5.0);
  const kneeR = addRevolute('legR', { x: 0, y: -0.19 * s, z: 0 }, 'shinR', { x: 0, y: 0.19 * s, z: 0 }, -0.05, 2.25);
  addSpring(kneeR, 0.32, 18, 4.0);

  const vx = velocity.x || 0, vy = velocity.y || 0, vz = velocity.z || 0;
  const spd = Math.hypot(vx, vy, vz);
  for (const { body } of Object.values(parts)) {
    body.setLinvel({ x: vx, y: vy, z: vz }, true);
  }

  // Apply localized impact kick (bumper hitting legs whips torso back; side hit twists shoulders)
  const forward = new THREE.Vector3(vx, 0, vz);
  if (forward.lengthSq() > 0.05) forward.normalize();
  else if (hitOrigin) {
    forward.set(basePos.x - hitOrigin.x, 0, basePos.z - hitOrigin.z);
    if (forward.lengthSq() > 0.01) forward.normalize();
    else forward.set(0, 0, 1).applyQuaternion(baseQuat);
  } else {
    forward.set(0, 0, 1).applyQuaternion(baseQuat);
  }
  const side = new THREE.Vector3(-forward.z, 0, forward.x);

  if (cohesiveSpin) {
    const tPos = parts.torso.body.translation();
    const ox = angvel?.x || 0, oy = angvel?.y || 0, oz = angvel?.z || 0;
    for (const [name, { body }] of Object.entries(parts)) {
      const p = body.translation();
      const rx = p.x - tPos.x, ry = p.y - tPos.y, rz = p.z - tPos.z;
      const cx = oy * rz - oz * ry;
      const cy = oz * rx - ox * rz;
      const cz = ox * ry - oy * rx;
      const limbSpread = name === 'armL' ? -0.42 : name === 'armR' ? 0.42 : name === 'legL' ? -0.18 : name === 'legR' ? 0.18 : 0;
      const limbLift = name.startsWith('shin') ? 0.35 : name.startsWith('fore') ? 0.25 : 0;
      body.setLinvel({
        x: vx + cx + side.x * limbSpread,
        y: vy + cy + limbLift,
        z: vz + cz + side.z * limbSpread,
      }, true);
      body.setAngvel({ x: ox, y: oy, z: oz }, true);
    }
  } else {
    const sideSign = hitLocalPoint ? Math.sign(hitLocalPoint.x || 0.1) : 1;
    const lowHit = !hitLocalPoint || hitLocalPoint.y <= 0.25;
    if (spd > 2.0) {
      const legBoost = lowHit ? 0.36 : 0.12;
      parts.legL.body.setLinvel({ x: vx * (1 + legBoost) + side.x * 0.7 * sideSign, y: vy + 1.1, z: vz * (1 + legBoost) + side.z * 0.7 * sideSign }, true);
      parts.legR.body.setLinvel({ x: vx * (1 + legBoost) - side.x * 0.6 * sideSign, y: vy + 0.8, z: vz * (1 + legBoost) - side.z * 0.6 * sideSign }, true);
      parts.shinL.body.setLinvel({ x: vx * (1 + legBoost * 1.25), y: vy + 1.4, z: vz * (1 + legBoost * 1.25) }, true);
      parts.shinR.body.setLinvel({ x: vx * (1 + legBoost * 1.15), y: vy + 1.0, z: vz * (1 + legBoost * 1.15) }, true);
      parts.head.body.setLinvel({ x: vx * 0.78 - forward.x * 1.2, y: vy + 0.4, z: vz * 0.78 - forward.z * 1.2 }, true);
      parts.armL.body.setLinvel({ x: vx * 0.9 - side.x * 1.8, y: vy + 1.6, z: vz * 0.9 - side.z * 1.8 }, true);
      parts.armR.body.setLinvel({ x: vx * 0.9 + side.x * 1.8, y: vy + 1.6, z: vz * 0.9 + side.z * 1.8 }, true);
      if (angvel) {
        parts.torso.body.setAngvel({
          x: THREE.MathUtils.clamp((angvel.x || 0) * 0.45, -4.5, 4.5),
          y: THREE.MathUtils.clamp((angvel.y || 0) * 0.5, -4, 4),
          z: THREE.MathUtils.clamp((angvel.z || 0) * 0.45, -4.5, 4.5),
        }, true);
      }
    }
  }

  let age = 0;
  let groundedAge = 0;
  let relaxed = false;
  let grounded = false;
  let settledDampingApplied = false;
  let disposed = false;

  const RECOVERY_DUR = 0.42;
  let recovering = false;
  let recoveryTime = 0;
  let recoverySupine = false;
  let hasGroundInfo = false;
  let groundContact = false;
  let latestGroundY = null;

  const qTorso = new THREE.Quaternion();
  const qInvTorso = new THREE.Quaternion();
  const qParent = new THREE.Quaternion();
  const qInvParent = new THREE.Quaternion();
  const qChild = new THREE.Quaternion();
  const qCur = new THREE.Quaternion();
  const qTarget = new THREE.Quaternion();
  const qErr = new THREE.Quaternion();
  const qAlignUp = new THREE.Quaternion();
  const qUpright = new THREE.Quaternion();
  const qPitch = new THREE.Quaternion();
  const qArmLocal = new THREE.Quaternion();
  const qArmWorld = new THREE.Quaternion();
  const errAxis = new THREE.Vector3();
  const desiredW = new THREE.Vector3();
  const torsoUp = new THREE.Vector3();
  const torsoFwd = new THREE.Vector3();
  const torsoRight = new THREE.Vector3();
  const tmpEuler = new THREE.Euler(0, 0, 0, 'XYZ');
  const AXIS_X = new THREE.Vector3(1, 0, 0);

  const pose = {
    scale: s,
    torsoPos: new THREE.Vector3(),
    torso: new THREE.Quaternion(),
    head: new THREE.Quaternion(),
    armL: new THREE.Quaternion(),
    foreL: new THREE.Quaternion(),
    armR: new THREE.Quaternion(),
    foreR: new THREE.Quaternion(),
    legL: new THREE.Quaternion(),
    shinL: new THREE.Quaternion(),
    legR: new THREE.Quaternion(),
    shinR: new THREE.Quaternion(),
  };

  function steerBodyRotation(body, targetQuat, baseAngVel, kp, kd, maxRate, dt) {
    const r = body.rotation();
    qCur.set(r.x, r.y, r.z, r.w);
    qTarget.copy(targetQuat);
    if (qCur.dot(qTarget) < 0) qTarget.set(-qTarget.x, -qTarget.y, -qTarget.z, -qTarget.w);
    qErr.copy(qCur).invert().premultiply(qTarget);
    if (qErr.w < 0) qErr.set(-qErr.x, -qErr.y, -qErr.z, -qErr.w);
    const vLen = Math.hypot(qErr.x, qErr.y, qErr.z);
    if (vLen > 1e-5) {
      const angle = 2 * Math.atan2(vLen, qErr.w);
      const scaleF = angle / vLen;
      errAxis.set(qErr.x * scaleF, qErr.y * scaleF, qErr.z * scaleF);
    } else {
      errAxis.set(0, 0, 0);
    }
    desiredW.set(
      (baseAngVel?.x || 0) + errAxis.x * kp,
      (baseAngVel?.y || 0) + errAxis.y * kp,
      (baseAngVel?.z || 0) + errAxis.z * kp,
    );
    const wLen = desiredW.length();
    if (wLen > maxRate) desiredW.multiplyScalar(maxRate / wLen);
    const curW = body.angvel();
    const alpha = 1 - Math.exp(-kd * dt);
    body.setAngvel({
      x: THREE.MathUtils.lerp(curW.x, desiredW.x, alpha),
      y: THREE.MathUtils.lerp(curW.y, desiredW.y, alpha),
      z: THREE.MathUtils.lerp(curW.z, desiredW.z, alpha),
    }, true);
  }

  function beginRecovery() {
    if (disposed || recovering) return;
    recovering = true;
    recoveryTime = 0;
    const rot = parts.torso.body.rotation();
    qTorso.set(rot.x, rot.y, rot.z, rot.w);
    torsoFwd.set(0, 0, 1).applyQuaternion(qTorso);
    recoverySupine = torsoFwd.y > 0.18;
    for (const [name, { body, collider }] of Object.entries(parts)) {
      body.setLinearDamping(name === 'torso' ? 1.05 : 1.25);
      body.setAngularDamping(name === 'torso' ? 2.1 : 2.6);
      collider.setFriction(Math.max(friction, 0.78));
    }
  }

  function stepRecovery(dt) {
    recoveryTime += dt;
    const p = THREE.MathUtils.clamp(recoveryTime / RECOVERY_DUR, 0, 1);
    const braceT = THREE.MathUtils.smoothstep(p, 0, 0.36);
    const springT = THREE.MathUtils.smoothstep(p, 0.34, 1.0);

    // Beat 1: tuck/brace limbs in the right direction; Beat 2: spring/straighten up for stance.
    const hipLBrace = recoverySupine ? -0.92 : -0.78;
    const hipRBrace = recoverySupine ? -0.48 : -0.52;
    const kneeLBrace = recoverySupine ? 1.48 : 1.28;
    const kneeRBrace = recoverySupine ? 0.96 : 1.02;
    const elbowBrace = recoverySupine ? -0.95 : -1.20;
    const neckBrace = recoverySupine ? 0.22 : -0.12;

    const hipLTgt = THREE.MathUtils.lerp(THREE.MathUtils.lerp(-0.22, hipLBrace, braceT), -0.06, springT);
    const hipRTgt = THREE.MathUtils.lerp(THREE.MathUtils.lerp(-0.14, hipRBrace, braceT), -0.02, springT);
    const kneeLTgt = THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.42, kneeLBrace, braceT), 0.12, springT);
    const kneeRTgt = THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.32, kneeRBrace, braceT), 0.08, springT);
    const elbowLTgt = THREE.MathUtils.lerp(THREE.MathUtils.lerp(-0.42, elbowBrace, braceT), -0.18, springT);
    const elbowRTgt = THREE.MathUtils.lerp(THREE.MathUtils.lerp(-0.42, elbowBrace + 0.08, braceT), -0.16, springT);
    const neckTgt = THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.08, neckBrace, braceT), 0.04, springT);

    const legStiff = THREE.MathUtils.lerp(82, 150, springT);
    const legDamp = THREE.MathUtils.lerp(11, 16, springT);
    const armStiff = THREE.MathUtils.lerp(62, 105, springT);
    const armDamp = THREE.MathUtils.lerp(9.5, 13.5, springT);

    addSpring(neck, neckTgt, 68, 12.5);
    addSpring(hipL, hipLTgt, legStiff, legDamp);
    addSpring(hipR, hipRTgt, legStiff, legDamp);
    addSpring(kneeL, kneeLTgt, legStiff, legDamp);
    addSpring(kneeR, kneeRTgt, legStiff, legDamp);
    addSpring(elbowL, elbowLTgt, armStiff, armDamp);
    addSpring(elbowR, elbowRTgt, armStiff, armDamp);

    // Torso righting: align local +Y toward world UP with athletic forward pitch.
    const rT = parts.torso.body.rotation();
    qTorso.set(rT.x, rT.y, rT.z, rT.w);
    torsoUp.set(0, 1, 0).applyQuaternion(qTorso);
    if (torsoUp.y > -0.96) {
      qAlignUp.setFromUnitVectors(torsoUp, UP);
    } else {
      torsoRight.set(1, 0, 0).applyQuaternion(qTorso);
      qAlignUp.setFromAxisAngle(torsoRight, Math.PI);
    }
    qUpright.copy(qAlignUp).multiply(qTorso);
    const leanPitch = THREE.MathUtils.lerp(0.32, 0.06, springT);
    qPitch.setFromAxisAngle(AXIS_X, leanPitch);
    qUpright.multiply(qPitch);

    const torsoKp = THREE.MathUtils.lerp(11.5, 20.0, Math.max(braceT * 0.55, springT));
    const torsoKd = THREE.MathUtils.lerp(16.0, 26.0, springT);
    steerBodyRotation(parts.torso.body, qUpright, null, torsoKp, torsoKd, 15.0, dt);

    // Coordinated push-off lift: Beat 1 creates clearance under hips to tuck legs; Beat 2 springs upright.
    const tr = parts.torso.body.translation();
    const nearGround = !hasGroundInfo || groundContact || (latestGroundY != null && (tr.y - latestGroundY) < 1.25 * s);
    if (nearGround) {
      const groundBase = latestGroundY != null ? latestGroundY : (tr.y - 0.25 * s);
      const targetY = groundBase + THREE.MathUtils.lerp(0.58 * s, 1.02 * s, springT);
      const liftGain = THREE.MathUtils.lerp(7.5, 11.5, springT);
      const desiredVy = THREE.MathUtils.clamp((targetY - tr.y) * liftGain, -2.0, 6.2);
      const liftRate = THREE.MathUtils.lerp(18, 30, springT);
      const liftAlpha = (1 - Math.exp(-liftRate * dt)) * Math.max(braceT * 0.72, springT);
      for (const [name, { body }] of Object.entries(parts)) {
        const w = (name === 'shinL' || name === 'shinR') ? 0.20 : (name === 'legL' || name === 'legR') ? 0.58 : 1.0;
        const bv = body.linvel();
        body.setLinvel({
          x: bv.x,
          y: THREE.MathUtils.lerp(bv.y, desiredVy, liftAlpha * w),
          z: bv.z,
        }, true);
      }
    }

    // Shoulder servos (arms swing into push-off brace then athletic balance).
    const tRotNow = parts.torso.body.rotation();
    qTorso.set(tRotNow.x, tRotNow.y, tRotNow.z, tRotNow.w);
    const tAng = parts.torso.body.angvel();
    const armLBraceX = recoverySupine ? 0.40 : -1.08;
    const armRBraceX = recoverySupine ? 0.34 : -1.00;
    const armBraceZ = recoverySupine ? 0.42 : 0.28;
    const armLX = THREE.MathUtils.lerp(THREE.MathUtils.lerp(-0.25, armLBraceX, braceT), -0.16, springT);
    const armRX = THREE.MathUtils.lerp(THREE.MathUtils.lerp(-0.20, armRBraceX, braceT), -0.12, springT);
    const armZ = THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.20, armBraceZ, braceT), 0.20, springT);

    qArmLocal.setFromEuler(tmpEuler.set(armLX, 0, -armZ));
    qArmWorld.copy(qTorso).multiply(qArmLocal);
    steerBodyRotation(parts.armL.body, qArmWorld, tAng, 12.0, 12.5, 13, dt);

    qArmLocal.setFromEuler(tmpEuler.set(armRX, 0, armZ));
    qArmWorld.copy(qTorso).multiply(qArmLocal);
    steerBodyRotation(parts.armR.body, qArmWorld, tAng, 12.0, 12.5, 13, dt);
  }

  function setGroundInfo(onSurface, groundY = null) {
    hasGroundInfo = true;
    groundContact = !!onSurface;
    if (groundY != null) latestGroundY = groundY;
  }

  function step(dt) {
    if (disposed) return;
    age += dt;
    // Euphoria-lite: slight reflex tension during initial 0.25s launch, then relax on impact.
    if (!relaxed && !grounded && age >= 0.28 && angularDamping == null) {
      relaxed = true;
      for (const [name, { body }] of Object.entries(parts)) {
        body.setAngularDamping(name === 'torso' ? 2.4 : name === 'head' ? 3.8 : 2.9);
      }
    }
    if (grounded) {
      groundedAge += dt;
      const tr = parts.torso.body.translation();
      const tv = parts.torso.body.linvel();
      const tSpd = Math.hypot(tv.x, tv.y, tv.z);
      if (activeRecovery) {
        if (!recovering) {
          const closeToFloor = latestGroundY == null || (tr.y - latestGroundY) < 0.78 * s;
          const nearGround = (!hasGroundInfo || groundContact) && closeToFloor;
          // Engage active brace/straightening BEFORE coming to complete stillness.
          if (nearGround && ((groundedAge >= 0.10 && tSpd < 6.4) || groundedAge >= 0.34)) {
            beginRecovery();
          }
        }
        if (recovering) {
          stepRecovery(dt);
        }
      } else if ((groundedLinearDamping != null || groundedAngularDamping != null) && !settledDampingApplied) {
        if (groundedAge >= 0.55 || (groundedAge >= 0.22 && tSpd < 2.2)) {
          settledDampingApplied = true;
          for (const [name, { body, collider }] of Object.entries(parts)) {
            body.setLinearDamping(name === 'torso' ? 1.8 : 2.2);
            body.setAngularDamping(name === 'torso' ? 4.0 : 5.0);
            collider.setFriction(Math.max(friction, 0.72));
          }
        }
      }
    }
  }

  function setGrounded() {
    if (disposed || grounded) return;
    grounded = true;
    const gLinT = groundedLinearDamping ? (groundedLinearDamping.torso ?? groundedLinearDamping) : 1.8;
    const gLinL = groundedLinearDamping ? (groundedLinearDamping.limb ?? groundedLinearDamping) : 2.2;
    const gAngT = groundedAngularDamping ? (groundedAngularDamping.torso ?? groundedAngularDamping) : 4.2;
    const gAngL = groundedAngularDamping ? (groundedAngularDamping.limb ?? groundedAngularDamping) : 5.2;
    for (const [name, { body, collider }] of Object.entries(parts)) {
      body.setLinearDamping(name === 'torso' ? gLinT : gLinL);
      body.setAngularDamping(name === 'torso' ? gAngT : name === 'head' ? Math.max(gAngL, 3.8) : gAngL);
      if (friction < 0.6) collider.setFriction(Math.min(0.62, friction + 0.16));
    }
  }

  function isRecovered() {
    if (!recovering) return false;
    const p = recoveryTime / RECOVERY_DUR;
    if (recoveryTime >= 0.56) return true;
    if (p < 0.96) return false;
    const r = parts.torso.body.rotation();
    qTorso.set(r.x, r.y, r.z, r.w);
    torsoUp.set(0, 1, 0).applyQuaternion(qTorso);
    return torsoUp.y >= 0.82;
  }

  function getHeading(fallback = recoveryHeading ?? 0) {
    const r = parts.torso.body.rotation();
    qTorso.set(r.x, r.y, r.z, r.w);
    torsoUp.set(0, 1, 0).applyQuaternion(qTorso);
    if (torsoUp.y > 0.35) {
      torsoFwd.set(0, 0, 1).applyQuaternion(qTorso);
      if (Math.hypot(torsoFwd.x, torsoFwd.z) > 0.25) {
        return Math.atan2(torsoFwd.x, torsoFwd.z);
      }
    }
    return fallback;
  }

  function samplePose() {
    const tr = parts.torso.body.translation();
    const rot = parts.torso.body.rotation();
    pose.torsoPos.set(tr.x, tr.y, tr.z);
    qTorso.set(rot.x, rot.y, rot.z, rot.w);
    pose.torso.copy(qTorso);
    qInvTorso.copy(qTorso).invert();

    const relToTorso = (name, out) => {
      const r = parts[name].body.rotation();
      out.set(r.x, r.y, r.z, r.w).premultiply(qInvTorso);
    };
    const relToParent = (parentName, childName, out) => {
      const pr = parts[parentName].body.rotation();
      const cr = parts[childName].body.rotation();
      qParent.set(pr.x, pr.y, pr.z, pr.w);
      qInvParent.copy(qParent).invert();
      qChild.set(cr.x, cr.y, cr.z, cr.w);
      out.copy(qChild).premultiply(qInvParent);
    };

    relToTorso('head', pose.head);
    relToTorso('armL', pose.armL);
    relToParent('armL', 'foreL', pose.foreL);
    relToTorso('armR', pose.armR);
    relToParent('armR', 'foreR', pose.foreR);
    relToTorso('legL', pose.legL);
    relToParent('legL', 'shinL', pose.shinL);
    relToTorso('legR', pose.legR);
    relToParent('legR', 'shinR', pose.shinR);

    return pose;
  }

  function clonePose() {
    samplePose();
    return {
      scale: pose.scale,
      torsoPos: pose.torsoPos.clone(),
      torso: pose.torso.clone(),
      head: pose.head.clone(),
      armL: pose.armL.clone(),
      foreL: pose.foreL.clone(),
      armR: pose.armR.clone(),
      foreR: pose.foreR.clone(),
      legL: pose.legL.clone(),
      shinL: pose.shinL.clone(),
      legR: pose.legR.clone(),
      shinR: pose.shinR.clone(),
    };
  }

  function setHorizontalVelocity(vxTarget, vzTarget) {
    if (disposed) return;
    for (const { body } of Object.values(parts)) {
      const cur = body.linvel();
      body.setLinvel({ x: vxTarget, y: cur.y, z: vzTarget }, true);
    }
  }

  function bump(vxAdd, vyMin, vzAdd) {
    if (disposed) return;
    for (const [name, { body }] of Object.entries(parts)) {
      const cur = body.linvel();
      const jitter = name === 'torso' ? 1 : 1.15;
      body.setLinvel({
        x: cur.x + vxAdd * jitter,
        y: Math.max(cur.y, vyMin * (name === 'head' ? 0.9 : 1)),
        z: cur.z + vzAdd * jitter,
      }, true);
    }
  }

  function dragToward(targetPos, targetVel = { x: 0, y: 0, z: 0 }, strength = 15) {
    if (disposed) return;
    const tPos = parts.torso.body.translation();
    const dx = targetPos.x - tPos.x;
    const dy = Math.max(0.55, targetPos.y) - tPos.y;
    const dz = targetPos.z - tPos.z;
    const vx = THREE.MathUtils.clamp((targetVel.x || 0) + dx * strength, -24, 24);
    const vy = THREE.MathUtils.clamp((targetVel.y || 0) + dy * strength, -18, 20);
    const vz = THREE.MathUtils.clamp((targetVel.z || 0) + dz * strength, -24, 24);
    parts.torso.body.setLinvel({ x: vx, y: vy, z: vz }, true);
    for (const armName of ['armL', 'armR']) {
      const arm = parts[armName].body;
      const cur = arm.linvel();
      arm.setLinvel({
        x: THREE.MathUtils.lerp(cur.x, vx, 0.35),
        y: THREE.MathUtils.lerp(cur.y, vy + 1.2, 0.35),
        z: THREE.MathUtils.lerp(cur.z, vz, 0.35),
      }, true);
    }
  }

  function fling(vx, vy, vz, angvel = null) {
    if (disposed) return;
    bump(vx, vy, vz);
    if (angvel) {
      parts.torso.body.setAngvel({
        x: THREE.MathUtils.clamp(angvel.x || 0, -9, 9),
        y: THREE.MathUtils.clamp(angvel.y || 0, -9, 9),
        z: THREE.MathUtils.clamp(angvel.z || 0, -9, 9),
      }, true);
    }
  }

  function destroy() {
    if (disposed) return;
    disposed = true;
    for (const j of joints) {
      if (j.isValid?.()) world.removeImpulseJoint(j, true);
    }
    for (const { body } of Object.values(parts)) {
      if (body.isValid?.()) world.removeRigidBody(body);
    }
    joints.length = 0;
    colliders.length = 0;
  }

  samplePose();

  return {
    torso: parts.torso.body,
    torsoCollider: parts.torso.collider,
    parts,
    colliders,
    handles,
    get age() { return age; },
    get recovering() { return recovering; },
    get recoveryProgress() { return recovering ? THREE.MathUtils.clamp(recoveryTime / RECOVERY_DUR, 0, 1) : 0; },
    torsoPos: () => parts.torso.body.translation(),
    torsoRot: () => parts.torso.body.rotation(),
    torsoVel: () => parts.torso.body.linvel(),
    torsoAngVel: () => parts.torso.body.angvel(),
    setGroundInfo,
    beginRecovery,
    isRecovered,
    getHeading,
    step,
    setGrounded,
    samplePose,
    clonePose,
    setHorizontalVelocity,
    bump,
    dragToward,
    fling,
    destroy,
  };
}

export function createRagdollPool({ world, RAPIER, maxActive = 4 } = {}) {
  const active = new Set();

  function spawn(options) {
    if (!world || !RAPIER || active.size >= maxActive) return null;
    const rag = createRagdoll({ world, RAPIER, ...options });
    active.add(rag);
    const origDestroy = rag.destroy;
    rag.destroy = () => {
      active.delete(rag);
      origDestroy();
    };
    return rag;
  }

  return {
    spawn,
    activeCount: () => active.size,
    maxActive,
  };
}
