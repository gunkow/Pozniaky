import * as THREE from 'three';
import { groundClear } from './routes.js';
import { detectVehicleHit, computeVehicleLaunch } from './people.js';
import { personAppearance } from './people-model.js';
import { createRagdollPool } from '../physics/ragdoll.js';

const NPC_GROUPS = 0x00020001;
const UP = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Vector3();

export function createDrivers({ scene, obstacles = [], waterAreas = [], splashes = null, world, RAPIER }) {
  const physics = !!(world && RAPIER);
  const ragdolls = physics ? createRagdollPool({ world, RAPIER, maxActive: 3 }) : null;
  const group = new THREE.Group();
  group.name = 'Ejected drivers';
  if (scene) scene.add(group);

  const sphere = new THREE.SphereGeometry(1, 8, 6);
  const limb = new THREE.CylinderGeometry(0.83, 1, 1, 8);
  const box = new THREE.BoxGeometry(1, 1, 1);
  const darkMat = new THREE.MeshStandardMaterial({ color: '#262b30', roughness: 0.86 });
  const ivoryMat = new THREE.MeshStandardMaterial({ color: '#ece5d3', roughness: 0.84 });
  const buckleMat = new THREE.MeshStandardMaterial({ color: '#b69458', roughness: 0.55, metalness: 0.25 });
  const sneakerMat = new THREE.MeshStandardMaterial({ color: '#e3ded0', roughness: 0.78 });
  const soleMat = new THREE.MeshStandardMaterial({ color: '#c8c3b6', roughness: 0.88 });
  const bagMat = new THREE.MeshStandardMaterial({ color: '#8f7248', roughness: 0.85 });
  const materials = [darkMat, ivoryMat, buckleMat, sneakerMat, soleMat, bagMat];
  const drivers = [];
  const handles = new Set();
  const nextPosition = new THREE.Vector3();
  const nextRotation = new THREE.Quaternion();
  const axis = new THREE.Vector3();
  const torsoShift = new THREE.Vector3();
  const tmpEuler = new THREE.Euler();
  const tmpQuat = new THREE.Quaternion();
  const staticFilter = c => !handles.has(c.handle) && !c.isSensor();
  const fixedOnly = physics
    ? RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC | RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC | RAPIER.QueryFilterFlags.EXCLUDE_SENSORS
    : 0;

  let seed = 91307;
  let totalCarjacks = 0;
  let cachedVehicleShape = null;
  let cachedShapeDims = '';
  const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

  function buildMesh(a) {
    const mat = c => { const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.84 }); materials.push(m); return m; };
    const shirt = mat(a.shirt), pants = mat(a.pants), skin = mat(a.skin), hair = mat(a.hairColor);
    const shoeMat = a.style === 3 ? sneakerMat : darkMat;
    const shoeSole = a.style === 3 ? darkMat : soleMat;
    const foreMat = a.style === 0 ? skin : shirt;
    const root = new THREE.Group();
    const s = a.height / 1.8, w = a.width, d = a.build;
    root.scale.set(s, s, s);
    const part = (parent, geo, m, pos, sc, rx = 0, ry = 0, rz = 0) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(...pos);
      mesh.scale.set(...sc);
      if (rx || ry || rz) mesh.rotation.set(rx, ry, rz);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const torso = new THREE.Group();
    torso.position.set(0, -0.04, 0);
    root.add(torso);
    part(torso, limb, shirt, [0, 0.32, 0], [0.27 * w, 0.57, 0.17 * d]);
    part(torso, limb, a.style === 2 ? shirt : pants, [0, a.style === 2 ? -0.15 : -0.035, 0], [(a.style === 2 ? 0.33 : 0.23) * w, a.style === 2 ? 0.40 : 0.24, 0.175 * d]);
    // Collar, open jacket shirt panel, belt & buckle, optional backpack
    part(torso, box, ivoryMat, [0, 0.54, 0.155 * d], [0.16 * w, 0.048, 0.035]);
    if (a.style === 1) part(torso, box, ivoryMat, [0, 0.31, 0.168 * d], [0.11 * w, 0.44, 0.028]);
    part(torso, box, darkMat, [0, 0.035, 0.005], [0.45 * w, 0.048, 0.33 * d]);
    part(torso, box, buckleMat, [0, 0.035, 0.172 * d], [0.065, 0.052, 0.02]);
    if (a.bag) {
      part(torso, box, bagMat, [0, 0.28, -0.22 * d], [0.33 * w, 0.40, 0.16]);
      part(torso, box, darkMat, [-0.14 * w, 0.36, 0.17 * d], [0.04, 0.42, 0.025]);
    }

    const head = new THREE.Group();
    head.position.set(0, 0.62, 0);
    torso.add(head);
    part(head, sphere, skin, [0, 0.14, 0.012], [0.15, 0.19, 0.145]);
    // Nose, eyes, eyebrows & optional beard
    part(head, sphere, skin, [0, 0.12, 0.16], [0.028, 0.04, 0.04]);
    for (const side of [-1, 1]) {
      part(head, sphere, skin, [side * 0.148, 0.13, 0.0], [0.028, 0.045, 0.024]);
      part(head, sphere, darkMat, [side * 0.052, 0.16, 0.148], [0.016, 0.02, 0.012]);
      part(head, box, hair, [side * 0.054, 0.192, 0.146], [0.044, 0.012, 0.014], 0, 0, side * -0.08);
    }
    if (a.beard) part(head, sphere, hair, [0, 0.048, 0.108], [0.118, 0.066, 0.088]);
    // Multi-style hair + optional cap
    const crownW = a.hair === 4 ? 0.095 : 0.162;
    part(head, sphere, hair, [0, 0.26, -0.018], [crownW, a.hair === 2 ? 0.115 : 0.082, 0.15]);
    if (a.hair !== 4) {
      part(head, sphere, hair, [0, a.hair === 1 ? 0.11 : 0.18, -0.105], [0.15, a.hair === 1 ? 0.21 : 0.12, 0.078]);
      part(head, sphere, hair, [-0.132, 0.15, 0.008], [0.052, a.hair === 1 ? 0.16 : 0.085, 0.078]);
      part(head, sphere, hair, [0.132, 0.15, 0.008], [0.052, a.hair === 1 || a.hair === 2 ? 0.14 : 0.085, 0.078]);
    }
    if (a.hat) {
      part(head, box, shirt, [0, 0.295, -0.01], [0.31, 0.095, 0.28]);
      part(head, box, shirt, [0, 0.265, 0.155], [0.29, 0.032, 0.17]);
    }

    const legL = new THREE.Group(); legL.position.set(-0.11 * w, -0.04, 0); torso.add(legL);
    part(legL, limb, pants, [0, -0.19, 0], [0.095 * w, 0.38, 0.105]);
    const shinL = new THREE.Group(); shinL.position.set(0, -0.38, 0); legL.add(shinL);
    part(shinL, limb, pants, [0, -0.18, 0], [0.078 * w, 0.36, 0.087]);
    part(shinL, sphere, shoeMat, [0, -0.355, 0.048], [0.088 * w, 0.062, 0.155]);
    part(shinL, box, shoeSole, [0, -0.392, 0.048], [0.15 * w, 0.024, 0.27]);

    const legR = new THREE.Group(); legR.position.set(0.11 * w, -0.04, 0); torso.add(legR);
    part(legR, limb, pants, [0, -0.19, 0], [0.095 * w, 0.38, 0.105]);
    const shinR = new THREE.Group(); shinR.position.set(0, -0.38, 0); legR.add(shinR);
    part(shinR, limb, pants, [0, -0.18, 0], [0.078 * w, 0.36, 0.087]);
    part(shinR, sphere, shoeMat, [0, -0.355, 0.048], [0.088 * w, 0.062, 0.155]);
    part(shinR, box, shoeSole, [0, -0.392, 0.048], [0.15 * w, 0.024, 0.27]);

    const armL = new THREE.Group(); armL.position.set(-0.255 * w, 0.52, 0); torso.add(armL);
    part(armL, limb, shirt, [0, -0.155, 0], [0.073 * w, 0.31, 0.08]);
    const foreL = new THREE.Group(); foreL.position.set(0, -0.31, 0); armL.add(foreL);
    part(foreL, limb, foreMat, [0, -0.135, 0], [0.061 * w, 0.27, 0.065]);
    part(foreL, sphere, skin, [0, -0.29, 0.005], [0.065, 0.085, 0.061]);

    const armR = new THREE.Group(); armR.position.set(0.255 * w, 0.52, 0); torso.add(armR);
    part(armR, limb, shirt, [0, -0.155, 0], [0.073 * w, 0.31, 0.08]);
    const foreR = new THREE.Group(); foreR.position.set(0, -0.31, 0); armR.add(foreR);
    part(foreR, limb, foreMat, [0, -0.135, 0], [0.061 * w, 0.27, 0.065]);
    part(foreR, sphere, skin, [0, -0.29, 0.005], [0.065, 0.085, 0.061]);

    group.add(root);
    return { root, torso, head, legL, shinL, legR, shinR, armL, foreL, armR, foreR };
  }

  function removeDriverBody(d) {
    if (d.ragdoll) {
      for (const h of d.ragdoll.handles) handles.delete(h);
      d.ragdoll.destroy();
      d.ragdoll = null;
      d.ragdollPose = null;
      d.body = null;
      d.collider = null;
      return;
    }
    if (!d.body) return;
    handles.delete(d.collider.handle);
    world.removeRigidBody(d.body);
    d.body = null;
    d.collider = null;
  }

  function spawnDriverFallBody(d, pos, vel, angvel, hitLocalPoint = null, hitOrigin = null) {
    if (!physics) return;
    const rag = ragdolls?.spawn({
      position: pos,
      rotation: d.rotation,
      velocity: vel,
      angvel,
      scale: d.appearance.height / 1.8,
      width: d.appearance.width,
      collisionGroups: NPC_GROUPS,
      hitLocalPoint,
      hitOrigin,
    });
    if (rag) {
      d.ragdoll = rag;
      d.ragdollPose = rag.samplePose();
      d.ragdollRest = null;
      d.body = rag.torso;
      d.collider = rag.torsoCollider;
      for (const h of rag.handles) handles.add(h);
      return;
    }
    d.ragdoll = null;
    d.ragdollPose = null;
    d.ragdollRest = null;
    d.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(pos.x, pos.y, pos.z)
        .setRotation(d.rotation)
        .setCcdEnabled(true)
        .setLinearDamping(0.32)
        .setAngularDamping(1.1),
    );
    d.collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(d.halfHeight - d.radius, d.radius)
        .setMass(d.mass)
        .setFriction(0.85)
        .setRestitution(0.08)
        .setCollisionGroups(NPC_GROUPS),
      d.body,
    );
    handles.add(d.collider.handle);
    d.body.setLinvel(vel, true);
    d.body.setAngvel(angvel, true);
  }

  function launchDriverFromCar(d) {
    const cx = d.car?.position?.x ?? d.originX;
    const cy = d.car?.position?.y ?? 0.63;
    const cz = d.car?.position?.z ?? d.originZ;
    const yaw = d.car?.yaw ?? d.originYaw;
    const cvx = d.car?.velocity?.x || 0;
    const cvz = d.car?.velocity?.z || 0;
    // Left (driver-side) door outward vector (+X in car local space)
    const outX = Math.cos(yaw), outZ = -Math.sin(yaw);
    const fwdX = Math.sin(yaw), fwdZ = Math.cos(yaw);
    const backOffset = d.entrySide > 0 ? 0.48 : 0.16;
    const sx = cx + outX * 1.50 - fwdX * backOffset;
    const sy = Math.max(d.halfHeight + 0.08, cy + 0.34);
    const sz = cz + outZ * 1.50 - fwdZ * backOffset;
    const outHeading = Math.atan2(outX, outZ);
    d.position.set(sx, sy, sz);
    d.previous.set(sx, sy, sz);
    d.rotation.setFromAxisAngle(UP, outHeading);
    d.heading = outHeading;
    d.fleeDir.set(outX, outZ).normalize();
    const backSpeed = d.entrySide > 0 ? 2.1 : 1.0;
    const vx = outX * 4.9 - fwdX * backSpeed + cvx * 0.45;
    const vy = 2.95;
    const vz = outZ * 4.9 - fwdZ * backSpeed + cvz * 0.45;
    d.velocity.set(vx, vy, vz);
    const angvel = { x: outZ * 5.4, y: 2.3, z: -outX * 5.4 };
    d.mode = 'fall';
    d.fallTime = 0;
    d.settled = 0;
    d.car = null;
    spawnDriverFallBody(d, d.position, { x: vx, y: vy, z: vz }, angvel, { x: 0, y: 0.12, z: 0 }, { x: cx, y: 0.68, z: cz });
  }

  function syncYankPose(d) {
    const cx = d.car?.position?.x ?? d.originX;
    const cy = (d.car?.position?.y ?? 0.63) + (d.car?.joltY || 0);
    const cz = d.car?.position?.z ?? d.originZ;
    const yaw = d.car?.yaw ?? d.originYaw;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const u = THREE.MathUtils.clamp(d.yankTimer / Math.max(0.01, d.yankDuration), 0, 1);

    let lx, ly, lz, faceYaw;
    if (u < 0.36) {
      const g = u / 0.36;
      lx = THREE.MathUtils.lerp(0.36, 0.54, g);
      ly = 0.06;
      lz = 0.04;
      faceYaw = yaw + (d.entrySide > 0 ? 0.38 : -0.25) * g;
    } else {
      const v = THREE.MathUtils.smoothstep(u, 0.36, 1.0);
      lx = THREE.MathUtils.lerp(0.54, 1.48, v);
      ly = THREE.MathUtils.lerp(0.06, d.halfHeight - 0.50, v) + Math.sin(Math.PI * v) * 0.14;
      lz = THREE.MathUtils.lerp(0.04, d.entrySide > 0 ? -0.48 : -0.16, v);
      const outHeading = Math.atan2(c, -s);
      const diff = Math.atan2(Math.sin(outHeading - yaw), Math.cos(outHeading - yaw));
      faceYaw = yaw + diff * v;
    }
    d.position.set(cx + lx * c + lz * s, cy + ly, cz - lx * s + lz * c);
    d.heading = faceYaw;
    d.rotation.setFromAxisAngle(UP, faceYaw);
  }

  function spawnDriver({ x, z, yaw, appearance = null, yankDuration = 0, car = null, entrySide = 1 }) {
    totalCarjacks++;
    const a = appearance || personAppearance(random, totalCarjacks + 3);
    const halfHeight = a.height / 2;
    const radius = 0.29 * a.width * a.height / 1.8;
    const mass = 55 + a.width * a.build * 23;
    // Left (driver-side) door outward vector (+X in car local space)
    const outX = Math.cos(yaw), outZ = -Math.sin(yaw);
    const fwdX = Math.sin(yaw), fwdZ = Math.cos(yaw);
    const sx = x + outX * 1.42;
    const sy = halfHeight + 0.08;
    const sz = z + outZ * 1.42;
    const rot = new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(outX, outZ));
    const rig = scene ? buildMesh(a) : null;

    const shape = physics ? new RAPIER.Capsule(halfHeight - radius, radius) : null;
    const vx = outX * 4.8 - fwdX * 1.4;
    const vy = 3.0;
    const vz = outZ * 4.8 - fwdZ * 1.4;

    const d = {
      id: totalCarjacks,
      appearance: a,
      halfHeight,
      radius,
      mass,
      shape,
      originX: x,
      originZ: z,
      originYaw: yaw,
      car,
      entrySide,
      yankTimer: 0,
      yankDuration: Math.max(0, yankDuration),
      position: new THREE.Vector3(sx, sy, sz),
      previous: new THREE.Vector3(sx, sy, sz),
      rotation: rot,
      velocity: new THREE.Vector3(vx, vy, vz),
      fleeDir: new THREE.Vector2(outX, outZ).normalize(),
      heading: Math.atan2(outX, outZ),
      mode: yankDuration > 0 ? 'yank' : 'fall',
      fallTime: 0,
      getup: 0,
      settled: 0,
      fleeTime: 0,
      rehitCooldown: 0.35,
      impact: 6,
      body: null,
      collider: null,
      ragdoll: null,
      ragdollPose: null,
      ragdollRest: null,
      rig,
      groundY: 0,
      restPosition: null,
      restRotation: null,
      standPosition: null,
      standRotation: null,
      inWater: false,
    };
    if (yankDuration > 0) {
      d.velocity.set(0, 0, 0);
      syncYankPose(d);
      d.previous.copy(d.position);
    } else {
      const angvel = { x: outZ * 5.2, y: 2.0, z: -outX * 5.2 };
      spawnDriverFallBody(d, d.position, { x: vx, y: vy, z: vz }, angvel, { x: 0, y: 0.1, z: 0 }, { x, y: 0.6, z });
    }
    drivers.push(d);
    // Cap active ejected drivers to avoid unbounded scene growth during long sessions
    if (drivers.length > 8) {
      const old = drivers.shift();
      removeDriverBody(old);
      old.rig?.root.removeFromParent();
    }
    return d;
  }

  function step(dt) {
    for (let i = drivers.length - 1; i >= 0; i--) {
      const d = drivers[i];
      d.previous.copy(d.position);
      d.rehitCooldown = Math.max(0, d.rehitCooldown - dt);
      if (d.mode === 'yank') {
        d.yankTimer += dt;
        const carLost = d.car && (d.car.mode === 'sinking' || d.car.mode === 'sunken' || d.car.mode === 'parked');
        if (d.yankTimer >= d.yankDuration || carLost) {
          launchDriverFromCar(d);
        } else {
          syncYankPose(d);
          if (dt > 0) d.velocity.subVectors(d.position, d.previous).multiplyScalar(1 / dt);
        }
        continue;
      }
      if (d.mode === 'fall' && d.ragdoll) d.ragdoll.step(dt);
      if (d.body) {
        d.position.copy(d.body.translation());
        d.rotation.copy(d.body.rotation());
        d.velocity.copy(d.body.linvel());
        if (d.ragdoll) d.ragdollPose = d.ragdoll.samplePose();
      }
      if (d.mode === 'fall') {
        if (splashes && waterAreas.length) {
          const wet = d.position.y < 0.72 && !groundClear([d.position.x, d.position.z], waterAreas);
          if (wet && !d.inWater) {
            splashes.emitPlunge({ x: d.position.x, z: d.position.z, speed: Math.max(4, d.velocity.length()), vx: d.velocity.x, vy: d.velocity.y, vz: d.velocity.z, radius: 0.55 });
          }
          d.inWater = wet;
        }
        d.fallTime += dt;
        if (physics && d.body) {
          const ang = d.body.angvel();
          const resting = (d.velocity.length() < 0.7 && Math.hypot(ang.x, ang.y, ang.z) < 1.1) || (d.ragdoll && d.fallTime > 2.2);
          d.settled = resting ? d.settled + dt : 0;
          if (d.settled > 0.32 && d.fallTime > 0.65) {
            const support = world.castRayAndGetNormal(
              new RAPIER.Ray(d.position, { x: 0, y: -1, z: 0 }),
              d.halfHeight + 0.25,
              true,
              fixedOnly,
              undefined,
              d.collider,
              d.body,
              staticFilter,
            );
            if (support?.normal.y > 0.65) {
              const groundY = d.position.y - support.timeOfImpact;
              if (groundY <= 0.2) {
                d.heading = Math.atan2(d.fleeDir.x, d.fleeDir.y);
                nextRotation.setFromAxisAngle(UP, d.heading);
                nextPosition.set(d.position.x, groundY + d.halfHeight + 0.015, d.position.z);
                if (!world.intersectionWithShape(nextPosition, nextRotation, d.shape, fixedOnly, undefined, d.collider, d.body, staticFilter)) {
                  d.groundY = groundY;
                  d.restPosition = d.position.clone();
                  d.restRotation = d.rotation.clone();
                  d.standPosition = nextPosition.clone();
                  d.standRotation = nextRotation.clone();
                  d.mode = 'getup';
                  d.getup = 0;
                  if (d.ragdoll) {
                    d.ragdollRest = d.ragdoll.clonePose();
                    removeDriverBody(d);
                    d.body = world.createRigidBody(
                      RAPIER.RigidBodyDesc.kinematicPositionBased()
                        .setTranslation(d.restPosition.x, d.restPosition.y, d.restPosition.z)
                        .setRotation(d.restRotation),
                    );
                    d.collider = world.createCollider(
                      RAPIER.ColliderDesc.capsule(d.halfHeight - d.radius, d.radius)
                        .setMass(d.mass)
                        .setFriction(0.85)
                        .setRestitution(0.08)
                        .setCollisionGroups(NPC_GROUPS),
                      d.body,
                    );
                    handles.add(d.collider.handle);
                  } else {
                    d.body.setLinvel(ZERO, true);
                    d.body.setAngvel(ZERO, true);
                    d.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
                  }
                }
              }
            }
          }
        } else if (d.fallTime > 0.75) {
          d.mode = 'flee';
          d.position.y = d.halfHeight;
          d.rotation.setFromAxisAngle(UP, d.heading);
        }
      } else if (d.mode === 'getup') {
        d.getup = Math.min(1, d.getup + dt / 0.85);
        const t = d.getup * d.getup * (3 - 2 * d.getup);
        nextRotation.copy(d.restRotation).slerp(d.standRotation, t);
        axis.copy(UP).applyQuaternion(nextRotation);
        nextPosition.copy(d.restPosition).lerp(d.standPosition, t);
        nextPosition.y = Math.max(nextPosition.y, d.groundY + d.radius + (d.halfHeight - d.radius) * Math.abs(axis.y) + 0.015);
        if (physics && d.body) {
          if (world.intersectionWithShape(nextPosition, nextRotation, d.shape, fixedOnly, undefined, d.collider, d.body, staticFilter)) {
            d.mode = 'fall';
            d.settled = 0;
            d.ragdollRest = null;
            d.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
          } else {
            d.body.setNextKinematicTranslation(nextPosition);
            d.body.setNextKinematicRotation(nextRotation);
          }
        }
        if (d.getup >= 1) {
          removeDriverBody(d);
          d.ragdollRest = null;
          d.mode = 'flee';
          d.position.y = d.halfHeight;
          d.velocity.set(0, 0, 0);
          d.fleeTime = 0;
        }
      } else if (d.mode === 'flee') {
        d.fleeTime += dt;
        const speed = 3.4;
        const nx = d.position.x + d.fleeDir.x * speed * dt;
        const nz = d.position.z + d.fleeDir.y * speed * dt;
        if (!obstacles.length || groundClear([nx, nz], obstacles, d.radius + 0.1)) {
          d.position.set(nx, d.halfHeight, nz);
        } else {
          // Turn slightly around obstacle
          const ang = Math.atan2(d.fleeDir.x, d.fleeDir.y) + 0.9;
          d.fleeDir.set(Math.sin(ang), Math.cos(ang));
        }
        d.heading = Math.atan2(d.fleeDir.x, d.fleeDir.y);
        d.rotation.setFromAxisAngle(UP, d.heading);
        d.velocity.subVectors(d.position, d.previous).multiplyScalar(dt > 0 ? 1 / dt : 0);
        if (d.fleeTime > 10) {
          removeDriverBody(d);
          d.rig?.root.removeFromParent();
          drivers.splice(i, 1);
        }
      }
    }
  }

  function checkVehicleImpacts(sweeps) {
    if (!physics || !sweeps?.length || !drivers.length) return [];
    const results = [];
    for (const sweep of sweeps) {
      const dims = `${sweep.halfW},${sweep.halfH},${sweep.halfL}`;
      if (!cachedVehicleShape || cachedShapeDims !== dims) {
        cachedVehicleShape = new RAPIER.Cuboid(sweep.halfW, sweep.halfH, sweep.halfL);
        cachedShapeDims = dims;
      }
      for (const d of drivers) {
        if (d.mode === 'flee' && d.rehitCooldown <= 0) {
          const hit = detectVehicleHit(sweep, d, cachedVehicleShape);
          if (hit) {
            const launch = computeVehicleLaunch(sweep, hit, d);
            const sx = d.position.x + launch.spawnOffset.x;
            const sy = Math.max(d.halfHeight, d.position.y + launch.spawnOffset.y);
            const sz = d.position.z + launch.spawnOffset.z;
            d.position.set(sx, sy, sz);
            spawnDriverFallBody(d, d.position, launch.velocity, launch.angvel, hit.localHit, sweep.pos);
            d.velocity.set(launch.velocity.x, launch.velocity.y, launch.velocity.z);
            d.mode = 'fall';
            d.fallTime = 0;
            d.settled = 0;
            d.rehitCooldown = 0.3;
            results.push({ carId: sweep.carId, speed: hit.speed, localX: hit.localHit.x, localZ: hit.localHit.z, isPatrol: false });
          }
        } else if (d.mode === 'fall' && d.body && d.rehitCooldown <= 0) {
          const hit = detectVehicleHit(sweep, d, cachedVehicleShape);
          if (hit && hit.speed > 2.2) {
            const cur = d.body.linvel();
            const vy = Math.max(cur.y, 2.8 + Math.min(4.2, hit.speed * 0.25));
            const vxAdd = hit.worldNormal.x * 2.4 + sweep.vel.x * 0.25;
            const vzAdd = hit.worldNormal.z * 2.4 + sweep.vel.z * 0.25;
            const vx = cur.x + vxAdd;
            const vz = cur.z + vzAdd;
            if (d.ragdoll) d.ragdoll.bump(vxAdd, vy, vzAdd);
            else d.body.setLinvel({ x: vx, y: vy, z: vz }, true);
            d.velocity.set(vx, vy, vz);
            d.settled = 0;
            d.rehitCooldown = 0.28;
            results.push({ carId: sweep.carId, speed: hit.speed * 0.6, localX: hit.localHit.x, localZ: hit.localHit.z, isPatrol: false, rehit: true });
          }
        }
      }
    }
    return results;
  }

  function applyPose(group, rx, ry, rz, restQ, blendT) {
    tmpQuat.setFromEuler(tmpEuler.set(rx, ry, rz));
    if (restQ && blendT < 1) group.quaternion.copy(restQ).slerp(tmpQuat, blendT);
    else group.quaternion.copy(tmpQuat);
  }

  function update(time = 0) {
    for (const d of drivers) {
      if (!d.rig) continue;
      const s = d.appearance.height / 1.8;
      const rag = d.mode === 'fall' && d.ragdollPose ? d.ragdollPose : null;
      if (rag) {
        torsoShift.set(0, -0.16 * s, 0).applyQuaternion(rag.torso);
        d.rig.root.position.copy(rag.torsoPos).add(torsoShift);
        d.rig.root.quaternion.copy(rag.torso);
        d.rig.torso.position.set(0, 0, 0);
        d.rig.torso.quaternion.identity();
        d.rig.head.quaternion.copy(rag.head);
        d.rig.legL.quaternion.copy(rag.legL);
        d.rig.shinL.quaternion.copy(rag.shinL);
        d.rig.legR.quaternion.copy(rag.legR);
        d.rig.shinR.quaternion.copy(rag.shinR);
        d.rig.armL.quaternion.copy(rag.armL);
        d.rig.foreL.quaternion.copy(rag.foreL);
        d.rig.armR.quaternion.copy(rag.armR);
        d.rig.foreR.quaternion.copy(rag.foreR);
      } else if (d.mode === 'yank') {
        syncYankPose(d);
        const u = THREE.MathUtils.clamp(d.yankTimer / Math.max(0.01, d.yankDuration), 0, 1);
        const kick = Math.sin(time * 24 + d.id) * 0.28 * u;
        d.rig.root.position.copy(d.position);
        d.rig.root.quaternion.copy(d.rotation);
        d.rig.torso.position.set(0, -0.08, 0);
        d.rig.torso.rotation.set(-0.32 * u, (d.entrySide > 0 ? 0.35 : -0.25) * (1 - u * 0.5), -0.34 * u);
        applyPose(d.rig.head, 0.18 * u, (d.entrySide > 0 ? 0.52 : -0.48) * (1 - u * 0.45), 0, null, 1);
        applyPose(d.rig.legL, THREE.MathUtils.lerp(-1.34, -0.36, u) + kick, 0, -0.14 * u, null, 1);
        applyPose(d.rig.shinL, THREE.MathUtils.lerp(1.12, 0.52, u) + Math.max(0, -kick), 0, 0, null, 1);
        applyPose(d.rig.legR, THREE.MathUtils.lerp(-1.30, -0.24, u) - kick, 0, 0.14 * u, null, 1);
        applyPose(d.rig.shinR, THREE.MathUtils.lerp(1.06, 0.48, u) + Math.max(0, kick), 0, 0, null, 1);
        applyPose(d.rig.armL, THREE.MathUtils.lerp(-0.92, -1.72, u) + kick * 0.6, 0, -0.58 * u, null, 1);
        applyPose(d.rig.foreL, -0.55 - 0.25 * (1 - u), 0, 0, null, 1);
        applyPose(d.rig.armR, THREE.MathUtils.lerp(-0.92, -1.52, u) - kick * 0.6, 0, 0.62 * u, null, 1);
        applyPose(d.rig.foreR, -0.55 - 0.25 * (1 - u), 0, 0, null, 1);
      } else {
        const rest = d.mode === 'getup' && d.ragdollRest ? d.ragdollRest : null;
        const blend = rest ? THREE.MathUtils.smoothstep(d.getup || 0, 0, 0.72) : 1;
        d.rig.root.position.copy(d.position);
        d.rig.root.quaternion.copy(d.rotation);
        d.rig.torso.position.set(0, rest ? THREE.MathUtils.lerp(-0.16, -0.04, blend) : -0.04, 0);
        const fleeLean = d.mode === 'flee' ? 0.16 : 0;
        d.rig.torso.rotation.set(fleeLean, 0, 0);
        const stride = d.mode === 'flee' ? Math.sin(time * 14 + d.id) : 0;
        const glance = d.mode === 'flee' ? Math.sin(time * 3.4 + d.id) * 0.28 : 0;
        const down = d.mode === 'fall' ? 1 : d.mode === 'getup' ? 1 - d.getup : 0;
        applyPose(d.rig.head, 0, glance, 0, rest?.head, blend);
        applyPose(d.rig.legL, stride * 0.72 - down * 0.28, 0, 0, rest?.legL, blend);
        applyPose(d.rig.shinL, Math.max(0, -stride) * 0.62 + down * 0.65, 0, 0, rest?.shinL, blend);
        applyPose(d.rig.legR, -stride * 0.72 - down * 0.18, 0, 0, rest?.legR, blend);
        applyPose(d.rig.shinR, Math.max(0, stride) * 0.62 + down * 0.65, 0, 0, rest?.shinR, blend);
        applyPose(d.rig.armL, -stride * 0.65 - down * 0.9 - (d.mode === 'flee' ? 0.25 : 0), 0, d.mode === 'flee' ? -0.14 : 0, rest?.armL, blend);
        applyPose(d.rig.foreL, -0.45 - down * 0.5, 0, 0, rest?.foreL, blend);
        applyPose(d.rig.armR, stride * 0.65 - down * 0.9 - (d.mode === 'flee' ? 0.25 : 0), 0, d.mode === 'flee' ? 0.14 : 0, rest?.armR, blend);
        applyPose(d.rig.foreR, -0.45 - down * 0.5, 0, 0, rest?.foreR, blend);
      }
    }
  }

  function snapshot() {
    return drivers.map(d => ({
      id: d.id,
      mode: d.mode,
      ragdoll: Boolean(d.ragdoll),
      position: d.position.toArray(),
      velocity: d.velocity.toArray(),
    }));
  }

  function metrics() {
    return {
      carjacks: totalCarjacks,
      ejectedDrivers: drivers.length,
      ejectedRagdolls: drivers.filter(d => d.ragdoll).length,
    };
  }

  function dispose() {
    for (const d of drivers) {
      removeDriverBody(d);
      d.rig?.root.removeFromParent();
    }
    drivers.length = 0;
    group.removeFromParent();
    sphere.dispose();
    limb.dispose();
    box.dispose();
    materials.forEach(m => m.dispose());
  }

  return { spawnDriver, step, checkVehicleImpacts, update, snapshot, metrics, dispose };
}
