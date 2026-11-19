import * as THREE from 'three';
import { CAR_STYLES, buildCarInteriorAndTrimGeometry, buildCarChassisGeometry, buildCarDoorGeometry, buildCarGlassGeometry, buildCarWheelGeometry, buildDoorWindowGeometry } from './car-model.js';
export { buildCarInteriorAndTrimGeometry, buildCarChassisGeometry, buildCarDoorGeometry, buildCarGlassGeometry, buildCarWheelGeometry } from './car-model.js';
import { parkedCarPlacements } from '../world/places.js';
import { groundClear } from './routes.js';

const CAR_HALF_W = 0.90;
const CAR_HALF_H = 0.61;
const CAR_HALF_L = 1.98;
const CAR_CENTER_Y = 0.63;
const CAR_SUNKEN_Y = -1.12;
const CAR_ROOF_Y = CAR_CENTER_Y + CAR_HALF_H;
const CAR_ALARM_DURATION = 2.0;
const REPEL_CAR_GROUPS = 0x00040005; // collides with world & all cars, never collides with player
const SOLO_ENTRY_DURATION = 0.60;
const CARJACK_ENTRY_DURATION = 0.90;
export const CARJACK_YANK_TIME = 0.48;
export const CAR_MAX_SPEED_KMH = 150;
export const CAR_MAX_SPEED = CAR_MAX_SPEED_KMH / 3.6;
export const CAR_SOFT_CAP_KMH = 80;
export const CAR_SOFT_CAP_SPEED = CAR_SOFT_CAP_KMH / 3.6;
export const GIANT_CAR_CONTACT_MARGIN = 0.05;

export function canGiantRepelCars(state) {
  return Boolean(state && state.mode !== 'drive' && !state.turret && (state.scale || 1) >= 3.3);
}

export function carAcceleration(fwdSpeed) {
  if (fwdSpeed < 0) return 26;
  const kmh = fwdSpeed * 3.6;
  if (kmh <= CAR_SOFT_CAP_KMH) {
    return 15.5 - (kmh / CAR_SOFT_CAP_KMH) * 8.0;
  }
  const excess = Math.max(0, kmh - CAR_SOFT_CAP_KMH);
  return 7.5 / (1 + excess * 0.055);
}

export const PAINT_PALETTE = [
  '#cfd6da', // metallic silver
  '#f0ede6', // pearl white
  '#434d56', // graphite
  '#264b73', // Baltic blue
  '#a62c2b', // cherry red
  '#cbb994', // champagne beige
  '#385943', // forest green
  '#2d688a', // azure blue
  '#6d3344', // burgundy
  '#d98a2b', // warm amber
];

function lerpAngle(a, b, t) {
  const diff = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + diff * t;
}

function makeCarAudio() {
  let ctx = null;
  const ensure = () => {
    if (typeof window === 'undefined') return null;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    if (!ctx) {
      try { ctx = new Ctor(); } catch { return null; }
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  };
  const beep = (freq, dur, gain = 0.045, type = 'triangle', delay = 0, endFreq = freq) => {
    const c = ensure();
    if (!c) return;
    const osc = c.createOscillator(), env = c.createGain();
    const t = c.currentTime + delay;
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), t + dur);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(gain, t + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(env);
    env.connect(c.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
    osc.onended = () => { osc.disconnect(); env.disconnect(); };
  };
  return {
    chirp(double = true) {
      beep(1180, 0.075, 0.04, 'sine', 0, 1320);
      if (double) beep(1320, 0.085, 0.04, 'sine', 0.11, 1480);
    },
    horn() {
      beep(392, 0.24, 0.055, 'sawtooth', 0, 388);
      beep(494, 0.24, 0.045, 'triangle', 0, 490);
    },
    alarmPulse() {
      beep(920, 0.14, 0.032, 'square', 0, 1240);
    },
    thud(strength = 1) {
      beep(115, 0.16, Math.min(0.08, 0.03 * strength), 'triangle', 0, 38);
    },
    personImpact(strength = 1) {
      const s = Math.max(0.4, Math.min(2.0, strength));
      beep(96, 0.14, Math.min(0.11, 0.055 * s), 'sine', 0, 32);
      beep(210, 0.11, Math.min(0.06, 0.028 * s), 'triangle', 0.015, 68);
    },
    splash() {
      beep(210, 0.24, 0.085, 'sine', 0, 58);
      beep(360, 0.19, 0.05, 'triangle', 0.025, 92);
    },
    doorOpen() {
      beep(660, 0.035, 0.028, 'triangle', 0, 410);
      beep(190, 0.075, 0.024, 'sine', 0.018, 115);
    },
    doorShut() {
      beep(112, 0.11, 0.052, 'sine', 0, 40);
      beep(430, 0.028, 0.02, 'triangle', 0.008, 220);
    },
    yankThrow() {
      beep(310, 0.11, 0.032, 'sawtooth', 0, 170);
      beep(138, 0.14, 0.055, 'triangle', 0.04, 46);
    },
    dispose() {
      if (ctx) { ctx.close().catch(() => {}); ctx = null; }
    },
  };
}

export function createParkedCars({ group, scene, city, world, RAPIER, input = null, onMessage = () => {} }) {
  const spots = parkedCarPlacements(city);
  const physics = !!(world && RAPIER);
  const listeners = [];
  const heldKeys = new Set();
  let hornCooldown = 0, toastCooldown = 0, impactToastCooldown = 0, impactSoundCooldown = 0, alarmSoundTimer = 0;
  let carPeopleHits = 0;

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    const onDown = e => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      heldKeys.add(e.code);
    };
    const onUp = e => heldKeys.delete(e.code);
    const onBlur = () => heldKeys.clear();
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    listeners.push(
      () => window.removeEventListener('keydown', onDown),
      () => window.removeEventListener('keyup', onUp),
      () => window.removeEventListener('blur', onBlur),
    );
  }

  const MAX_CAR_SLOTS = spots.length + 24;
  const waterAreas = city?.waterAreas || [];
  const isPointInWater = (x, z) => waterAreas.length > 0 && !groundClear([x, z], waterAreas);

  const audio = makeCarAudio();
  const chassisGeos = CAR_STYLES.map(style => buildCarChassisGeometry({ style }));
  const leftDoorGeo = buildCarDoorGeometry(1);
  const rightDoorGeo = buildCarDoorGeometry(-1);
  const interiorGeo = buildCarInteriorAndTrimGeometry();
  const cabinGeos = CAR_STYLES.map(style => buildCarGlassGeometry(style));
  const doorWindows = [1, -1].map(buildDoorWindowGeometry);
  const wheelGeo = buildCarWheelGeometry();
  const lightGeo = new THREE.BoxGeometry(0.28, 0.13, 0.06);
  const geometries = [...chassisGeos, leftDoorGeo, rightDoorGeo, ...doorWindows, interiorGeo, ...cabinGeos, wheelGeo, lightGeo];

  const bodyMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.36, metalness: 0.24 });
  const interiorMat = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.72, metalness: 0.12 });
  const cabinMat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, color: '#7395a6', roughness: 0.14, metalness: 0.22, transparent: true, opacity: 0.58, depthWrite: false });
  const wheelMat = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.68, metalness: 0.22 });
  const lightMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.32 });
  const materials = [bodyMat, interiorMat, cabinMat, wheelMat, lightMat];

  const mkInstanced = (geo, mat, capacity, activeCount, name) => {
    const mesh = new THREE.InstancedMesh(geo, mat, capacity);
    mesh.count = activeCount;
    mesh.name = name;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = name === 'Parked car bodies' || name === 'Parked car left doors' || name === 'Parked car right doors';
    mesh.receiveShadow = true;
    if (spots.length) group.add(mesh);
    return mesh;
  };

  const bodies = chassisGeos.map(g => mkInstanced(g, bodyMat, MAX_CAR_SLOTS, 0, 'Parked car bodies'));
  const leftDoorMesh = mkInstanced(leftDoorGeo, bodyMat, MAX_CAR_SLOTS, spots.length, 'Parked car left doors');
  const rightDoorMesh = mkInstanced(rightDoorGeo, bodyMat, MAX_CAR_SLOTS, spots.length, 'Parked car right doors');
  const interiorMesh = mkInstanced(interiorGeo, interiorMat, MAX_CAR_SLOTS, spots.length, 'Parked car interiors');
  const cabins = cabinGeos.map(g => mkInstanced(g, cabinMat, MAX_CAR_SLOTS, 0, 'Parked car cabins'));
  const panes = doorWindows.map(g => mkInstanced(g, cabinMat, MAX_CAR_SLOTS, spots.length, 'Parked door windows'));
  const wheelMesh = mkInstanced(wheelGeo, wheelMat, MAX_CAR_SLOTS * 4, spots.length * 4, 'Parked car wheels');
  const lightMesh = mkInstanced(lightGeo, lightMat, MAX_CAR_SLOTS * 4, spots.length * 4, 'Parked car lights');
  const allMeshes = [...bodies, leftDoorMesh, rightDoorMesh, interiorMesh, ...panes, ...cabins, wheelMesh, lightMesh];

  const up = new THREE.Vector3(0, 1, 0);
  const tmpColor = new THREE.Color();
  const dummy = new THREE.Object3D();
  const carQuat = new THREE.Quaternion();
  const doorQuat = new THREE.Quaternion();
  const tmpEuler = new THREE.Euler();
  const tmpHinge = new THREE.Vector3();
  const tmpOffset = new THREE.Vector3();
  for (let i = 0; i < MAX_CAR_SLOTS; i++) {
    tmpColor.set('#ffffff');
    leftDoorMesh.setColorAt(i, tmpColor);
    rightDoorMesh.setColorAt(i, tmpColor);
  }
  for (let i = 0; i < MAX_CAR_SLOTS * 4; i++) {
    lightMesh.setColorAt(i, tmpColor.set('#d6dde0'));
  }

  function makeCarEntry({ x, z, yaw, color, style }, id) {
    const q = new THREE.Quaternion().setFromAxisAngle(up, yaw);
    let body = null, collider = null;
    if (physics) {
      const desc = RAPIER.RigidBodyDesc.kinematicPositionBased()
        .setTranslation(x, CAR_CENTER_Y, z)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
        .enabledRotations(false, true, false)
        .setLinearDamping(2.4)
        .setAngularDamping(3.6)
        .setCcdEnabled(true);
      body = world.createRigidBody(desc);
      collider = world.createCollider(
        RAPIER.ColliderDesc.cuboid(CAR_HALF_W, CAR_HALF_H, CAR_HALF_L)
          .setMass(920)
          .setFriction(0.65)
          .setRestitution(0.08),
        body,
      );
    }
    tmpColor.set(color);
    const type = style ?? id % CAR_STYLES.length;
    const bodySlot = bodies[type].count++;
    cabins[type].count++;
    bodies[type].setColorAt(bodySlot, tmpColor);
    bodies[type].instanceColor.needsUpdate = true;
    leftDoorMesh.setColorAt(id, tmpColor);
    rightDoorMesh.setColorAt(id, tmpColor);
    return {
      id, type, bodySlot,
      position: new THREE.Vector3(x, CAR_CENTER_Y, z),
      prePosition: new THREE.Vector3(x, CAR_CENTER_Y, z),
      rotation: q.clone(),
      preRotation: q.clone(),
      velocity: new THREE.Vector3(),
      preVelocity: new THREE.Vector3(),
      yaw,
      preYaw: yaw,
      color,
      body,
      collider,
      mode: 'parked', // 'parked' | 'skid' | 'driven' | 'sinking' | 'sunken'
      alarm: 0,
      settled: 0,
      joltY: 0,
      joltVel: 0,
      joltPitch: 0,
      joltRoll: 0,
      sinkTimer: 0,
      sinkPitch: 0,
      sinkRoll: 0,
      boilTimer: 0,
      wheelSpin: 0,
      steerAngle: 0,
      braking: false,
      honking: false,
      launched: false,
      playerGrace: 0,
      impactCooldown: 0,
      leftDoorAngle: 0,
      rightDoorAngle: 0,
      entryAnim: null,
      doorClosureAnim: null,
    };
  }

  const cars = spots.map((s, id) =>
    makeCarEntry({ x: s.x, z: s.z, yaw: s.yaw, color: PAINT_PALETTE[s.color % PAINT_PALETTE.length] }, id),
  );
  if (leftDoorMesh.instanceColor) leftDoorMesh.instanceColor.needsUpdate = true;
  if (rightDoorMesh.instanceColor) rightDoorMesh.instanceColor.needsUpdate = true;

  const colliderMap = new Map();
  for (const car of cars) if (car.collider) colliderMap.set(car.collider.handle, car);

  let activeCar = null;
  let lastPlayer = null;
  let savedPlayerGroups = null;
  let prePlayerPos = new THREE.Vector3();
  let prePlayerVel = new THREE.Vector3();
  let preCarVel = new THREE.Vector3();
  let lastSweeps = [];
  let hasPreStep = false;
  let renderTime = 0;

  const hasKey = code => {
    const ext = input?.keys || (typeof window !== 'undefined' ? window.__POZ__?.input?.keys : null);
    return Boolean(ext?.has(code) || heldKeys.has(code));
  };

  function computeApproachSide(car, position) {
    if (!position) return 1;
    const dx = position.x - car.position.x;
    const dz = position.z - car.position.z;
    const c = Math.cos(car.yaw), s = Math.sin(car.yaw);
    const localX = dx * c - dz * s;
    return localX < -0.28 ? -1 : 1; // +1 = left (driver's door), -1 = right (passenger's door)
  }

  function triggerAlarm(car, msg = 'У дворі завила сигналізація!') {
    const fresh = car.alarm <= 0.5;
    car.alarm = Math.max(car.alarm, CAR_ALARM_DURATION);
    if (fresh) {
      audio.alarmPulse();
      if (alarmSoundTimer <= 0) alarmSoundTimer = 0.42;
      if (toastCooldown <= 0) {
        onMessage(msg);
        toastCooldown = 6.5;
      }
    }
  }

  function joltCar(car, downImpulse = 1.8, pitch = 0, roll = 0) {
    car.joltVel = Math.max(-4.5, car.joltVel - downImpulse);
    car.joltPitch = THREE.MathUtils.clamp(car.joltPitch + pitch, -0.14, 0.14);
    car.joltRoll = THREE.MathUtils.clamp(car.joltRoll + roll, -0.16, 0.16);
  }

  function knockCar(car, dirX, dirZ, speed, spin = 0, msg) {
    if (!physics || !car.body || car === activeCar || car.impactCooldown > 0 || car.mode === 'sinking' || car.mode === 'sunken') return;
    const len = Math.hypot(dirX, dirZ) || 1;
    const ux = dirX / len, uz = dirZ / len;
    const pushSpeed = THREE.MathUtils.clamp(speed * 0.52, 4.2, 15.5);
    car.mode = 'skid';
    car.settled = 0;
    car.impactCooldown = 0.35;
    car.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    car.body.setEnabledRotations(false, true, false, true);
    car.body.setLinearDamping(2.5);
    car.body.setAngularDamping(3.8);
    car.collider.setFriction(0.55);
    car.body.setLinvel({ x: ux * pushSpeed, y: 0.9, z: uz * pushSpeed }, true);
    car.body.setAngvel({ x: 0, y: THREE.MathUtils.clamp(spin, -3.2, 3.2), z: 0 }, true);
    joltCar(car, 2.2, -uz * 0.08, ux * 0.09);
    audio.thud(pushSpeed / 8);
    triggerAlarm(car, msg || 'Бам! Під будинком спрацювала сигналізація.');
  }

  function repelCar(car, playerPos, playerVel, playerHeading, scale) {
    if (!physics || !car.body || car === activeCar || car.impactCooldown > 0 || car.mode === 'sinking' || car.mode === 'sunken') return false;
    const dx = car.position.x - playerPos.x, dz = car.position.z - playerPos.z;
    const dist = Math.hypot(dx, dz);
    const rx = dist > 0.05 ? dx / dist : Math.sin(playerHeading || 0);
    const rz = dist > 0.05 ? dz / dist : Math.cos(playerHeading || 0);
    if (car.mode === 'skid') {
      const lv = car.body.linvel();
      if (lv.x * rx + lv.z * rz >= 10) return false;
    }
    let dirX = rx, dirZ = rz;
    const pSpd = Math.hypot(playerVel.x, playerVel.z);
    if (pSpd > 2) {
      const fx = playerVel.x / pSpd, fz = playerVel.z / pSpd;
      const ahead = rx * fx + rz * fz;
      if (ahead > 0.45) {
        const sideSign = fx * rz - fz * rx >= 0 ? 1 : -1;
        dirX += -fz * sideSign * (ahead - 0.35) * 0.9 + fx * 0.25;
        dirZ += fx * sideSign * (ahead - 0.35) * 0.9 + fz * 0.25;
      }
    }
    const len = Math.hypot(dirX, dirZ) || 1;
    const ux = dirX / len, uz = dirZ / len;
    const falloffRange = Math.max(8, 3.2 + 1.45 * scale);
    const closeness = THREE.MathUtils.clamp(1 - dist / falloffRange, 0, 1);
    const horizSpeed = THREE.MathUtils.clamp(17 + scale * 1.8 + closeness * 6 + pSpd * 0.16, 19, 38);
    const upSpeed = THREE.MathUtils.clamp(6.8 + scale * 0.65 + closeness * 2.4, 7.8, 15.5);
    car.mode = 'skid';
    car.launched = true;
    car.settled = 0;
    car.playerGrace = 0.85;
    car.impactCooldown = 0.38;
    car.collider.setCollisionGroups(REPEL_CAR_GROUPS);
    car.collider.setFriction(0.52);
    car.collider.setRestitution(0.26);
    car.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    car.body.setEnabledRotations(true, true, true, true);
    car.body.setLinearDamping(0.32);
    car.body.setAngularDamping(1.05);
    if (car.position.y <= CAR_CENTER_Y + 0.06) {
      car.body.setTranslation({ x: car.position.x, y: CAR_CENTER_Y + 0.08, z: car.position.z }, true);
    }
    car.body.setLinvel({ x: ux * horizSpeed, y: upSpeed, z: uz * horizSpeed }, true);
    const flip = 3.8 + closeness * 2.4;
    const yawSpin = THREE.MathUtils.clamp(((car.id % 2 ? 1 : -1) * 1.8) + (rx * uz - rz * ux) * 3.5, -5.5, 5.5);
    car.body.setAngvel({ x: uz * flip, y: yawSpin, z: -ux * flip }, true);
    car.velocity.set(ux * horizSpeed, upSpeed, uz * horizSpeed);
    joltCar(car, 2.6, -uz * 0.10, ux * 0.11);
    audio.thud(Math.min(2.0, horizSpeed / 12));
    triggerAlarm(car, 'Від велетня машини самі розлітаються врізнобіч!');
    return true;
  }

  function lockCarParked(car) {
    if (!physics || !car.body) return;
    car.mode = 'parked';
    car.braking = false;
    car.steerAngle = 0;
    car.velocity.set(0, 0, 0);
    car.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
    car.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
    car.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, false);
    if (!car.launched) {
      car.position.y = CAR_CENTER_Y;
      const q = new THREE.Quaternion().setFromAxisAngle(up, car.yaw);
      car.body.setTranslation({ x: car.position.x, y: CAR_CENTER_Y, z: car.position.z }, false);
      car.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, false);
    }
    car.collider.setFriction(0.65);
    if (!canGiantRepelCars(lastPlayer?.state)) car.collider.setCollisionGroups(0xffffffff);
  }

  function nearestInteractiveCar(position, state = null) {
    if (!position || canGiantRepelCars(state)) return null;
    let best = null, bestDist = 3.25;
    for (const car of cars) {
      if (car.mode === 'sinking' || car.mode === 'sunken') continue;
      if (Math.abs(position.y - (car.position.y + 0.45)) > 2.2) continue;
      const d = Math.hypot(position.x - car.position.x, position.z - car.position.z);
      if (d < bestDist) { best = car; bestDist = d; }
    }
    return best;
  }

  function evaluateCarPose(car) {
    const yaw = car.yaw;
    const pitch = car.joltPitch + car.sinkPitch;
    const roll = car.joltRoll + car.sinkRoll;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const x = car.position.x, y = car.position.y + car.joltY, z = car.position.z;
    const anim = car.entryAnim;

    let lx = 0.36, ly = -0.44, lz = 0.02;
    let heroYaw = yaw;
    let phase = 'seated', phaseT = 1, overallT = 1, seatBlend = 1;
    let carjack = false, entrySide = 1;

    if (anim) {
      carjack = anim.carjack;
      entrySide = anim.entrySide;
      const side = entrySide;
      overallT = THREE.MathUtils.clamp(anim.timer / anim.duration, 0, 1);

      if (!carjack) {
        // Solo parked-car entry ("якщо персонаж один — тільки як залазить в неї")
        if (overallT < 0.24) {
          phase = 'open';
          phaseT = overallT / 0.24;
          const openAmt = THREE.MathUtils.smoothstep(overallT, 0, 0.24) * 1.10;
          if (side > 0) car.leftDoorAngle = openAmt;
          else car.rightDoorAngle = openAmt;
          lx = side * 1.16;
          ly = -0.63;
          lz = 0.08;
          heroYaw = lerpAngle(anim.startHeading, yaw - side * 1.32, THREE.MathUtils.smoothstep(phaseT, 0, 0.85));
          seatBlend = 0;
        } else if (overallT < 0.78) {
          phase = 'climb';
          phaseT = (overallT - 0.24) / (0.78 - 0.24);
          const u = THREE.MathUtils.smoothstep(phaseT, 0, 1);
          const closeStart = overallT > 0.68 ? 1 - THREE.MathUtils.smoothstep(overallT, 0.68, 1.0) : 1;
          if (side > 0) car.leftDoorAngle = 1.10 * closeStart;
          else car.rightDoorAngle = 1.10 * closeStart;
          lx = THREE.MathUtils.lerp(side * 1.14, 0.36, u);
          ly = THREE.MathUtils.lerp(-0.63, -0.44, u) + Math.sin(Math.PI * u) * 0.06;
          lz = THREE.MathUtils.lerp(0.08, 0.02, u);
          heroYaw = lerpAngle(yaw - side * 1.32, yaw, THREE.MathUtils.smoothstep(phaseT, 0.12, 0.95));
          seatBlend = THREE.MathUtils.smoothstep(phaseT, 0.08, 0.90);
          if (!anim.seatJolted && overallT >= 0.50) {
            anim.seatJolted = true;
            joltCar(car, 0.85, 0.015, -side * 0.045);
          }
        } else {
          phase = 'close';
          phaseT = (overallT - 0.78) / (1 - 0.78);
          const openAmt = (1 - THREE.MathUtils.smoothstep(overallT, 0.68, 1.0)) * 1.10;
          if (side > 0) car.leftDoorAngle = openAmt;
          else car.rightDoorAngle = openAmt;
          lx = 0.36;
          ly = -0.44;
          lz = 0.02;
          heroYaw = yaw;
          seatBlend = 1;
        }
      } else {
        // Carjacking entry ("викидання персонажа з машини, якщо машина їде + залазить в неї")
        const t = anim.timer;
        if (t < 0.18) {
          phase = 'open';
          phaseT = t / 0.18;
          const openAmt = THREE.MathUtils.smoothstep(phaseT, 0, 1) * 1.22;
          if (side > 0) car.leftDoorAngle = openAmt;
          else car.rightDoorAngle = openAmt;
          lx = side * 1.18;
          ly = -0.63;
          lz = 0.10;
          heroYaw = lerpAngle(anim.startHeading, yaw - side * 1.42, THREE.MathUtils.smoothstep(phaseT, 0, 0.85));
          seatBlend = 0;
        } else if (t < CARJACK_YANK_TIME) {
          phase = 'yank';
          phaseT = (t - 0.18) / (CARJACK_YANK_TIME - 0.18);
          if (side > 0) {
            car.leftDoorAngle = 1.24;
            if (phaseT < 0.38) {
              const g = phaseT / 0.38;
              lx = THREE.MathUtils.lerp(1.18, 0.98, g);
              lz = 0.08;
              heroYaw = yaw - 1.48;
            } else {
              const v = THREE.MathUtils.smoothstep(phaseT, 0.38, 1.0);
              lx = THREE.MathUtils.lerp(0.98, 1.18, v);
              lz = THREE.MathUtils.lerp(0.08, -0.08, v);
              heroYaw = lerpAngle(yaw - 1.48, yaw - 2.32, v);
            }
            ly = -0.63;
            seatBlend = 0;
          } else {
            car.rightDoorAngle = 1.18;
            car.leftDoorAngle = THREE.MathUtils.smoothstep(phaseT, 0.10, 0.55) * 1.25;
            const g = THREE.MathUtils.smoothstep(phaseT, 0, 0.88);
            lx = THREE.MathUtils.lerp(-1.16, -0.12, g);
            ly = THREE.MathUtils.lerp(-0.63, -0.46, g);
            lz = 0.05;
            heroYaw = lerpAngle(yaw + 1.42, yaw + 1.18, phaseT);
            seatBlend = THREE.MathUtils.smoothstep(phaseT, 0.18, 1.0) * 0.65;
          }
          if (!anim.throwJolted && t >= CARJACK_YANK_TIME - 0.03) {
            anim.throwJolted = true;
            joltCar(car, 1.3, -0.02, -0.075);
            audio.yankThrow();
          }
        } else {
          phase = t < 0.80 ? 'climb' : 'close';
          phaseT = t < 0.80 ? (t - CARJACK_YANK_TIME) / (0.80 - CARJACK_YANK_TIME) : (t - 0.80) / (anim.duration - 0.80);
          const u = THREE.MathUtils.smoothstep(t, CARJACK_YANK_TIME, 0.82);
          const lx0 = side > 0 ? 1.16 : -0.12;
          const ly0 = side > 0 ? -0.63 : -0.46;
          const lz0 = side > 0 ? -0.06 : 0.05;
          const yaw0 = side > 0 ? (yaw - 2.20) : (yaw + 1.18);
          lx = THREE.MathUtils.lerp(lx0, 0.36, u);
          ly = THREE.MathUtils.lerp(ly0, -0.44, u) + (side > 0 ? Math.sin(Math.PI * u) * 0.06 : 0);
          lz = THREE.MathUtils.lerp(lz0, 0.02, u);
          heroYaw = lerpAngle(yaw0, yaw, THREE.MathUtils.smoothstep(u, 0.06, 0.95));
          seatBlend = THREE.MathUtils.lerp(side > 0 ? 0 : 0.65, 1, THREE.MathUtils.smoothstep(u, 0.06, 0.92));

          const closeMul = 1 - THREE.MathUtils.smoothstep(t, 0.70, anim.duration);
          if (side > 0) {
            car.leftDoorAngle = 1.24 * closeMul;
          } else {
            car.rightDoorAngle = 1.18 * closeMul;
            car.leftDoorAngle = 1.25 * (1 - THREE.MathUtils.smoothstep(t, 0.62, anim.duration));
          }
          if (!anim.seatJolted && t >= 0.66) {
            anim.seatJolted = true;
            joltCar(car, 0.8, 0.015, -side * 0.04);
          }
        }
      }
    }

    return {
      x: x + lx * c + lz * s,
      y: y + ly,
      z: z - lx * s + lz * c,
      yaw: heroYaw,
      pitch,
      roll,
      phase,
      phaseT,
      overallT,
      carjack,
      entrySide,
      seatBlend,
      steer: car.steerAngle,
      braking: car.braking,
      speed: car.velocity.length(),
    };
  }

  function advanceCarDoorAndEntry(car, dt) {
    if (car.entryAnim && dt > 0) {
      car.entryAnim.timer += dt;
      if (car.entryAnim.timer >= car.entryAnim.duration) {
        car.entryAnim = null;
        car.leftDoorAngle = 0;
        car.rightDoorAngle = 0;
        audio.doorShut();
        joltCar(car, 0.35, 0, 0.02);
      }
    }
    if (car.doorClosureAnim && dt > 0) {
      const da = car.doorClosureAnim;
      da.timer += dt;
      const p = da.timer / da.duration;
      if (p >= 1) {
        car.doorClosureAnim = null;
        car.leftDoorAngle = 0;
        car.rightDoorAngle = 0;
        audio.doorShut();
      } else {
        const angle = p < 0.28
          ? THREE.MathUtils.smoothstep(p, 0, 0.28) * da.peak
          : (1 - THREE.MathUtils.smoothstep(p, 0.28, 1.0)) * da.peak;
        if (da.side > 0) car.leftDoorAngle = angle;
        else car.rightDoorAngle = angle;
      }
    }
  }

  function enterCar(car, state, customMsg = null, { carjack = false, entrySide = null, instant = false } = {}) {
    if (!car || activeCar || car.mode === 'sinking' || car.mode === 'sunken') return false;
    activeCar = car;
    car.alarm = 0;
    car.mode = 'driven';
    car.settled = 0;
    car.doorClosureAnim = null;
    const side = entrySide ?? computeApproachSide(car, state?.position);
    if (instant) {
      car.entryAnim = null;
      car.leftDoorAngle = 0;
      car.rightDoorAngle = 0;
    } else {
      car.entryAnim = {
        carjack: Boolean(carjack),
        entrySide: side,
        timer: 0,
        duration: carjack ? CARJACK_ENTRY_DURATION : SOLO_ENTRY_DURATION,
        startHeading: state?.heading ?? car.yaw,
        seatJolted: false,
        throwJolted: false,
      };
    }
    if (physics && car.body) {
      car.launched = false;
      car.position.y = CAR_CENTER_Y;
      const q = new THREE.Quaternion().setFromAxisAngle(up, car.yaw);
      car.rotation.copy(q);
      car.body.setTranslation({ x: car.position.x, y: CAR_CENTER_Y, z: car.position.z }, false);
      car.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, false);
      car.collider.setCollisionGroups(0xffffffff);
      car.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
      car.body.setEnabledRotations(false, true, false, true);
      car.body.setLinearDamping(0);
      car.body.setAngularDamping(5.0);
      car.collider.setFriction(0.05);
    }
    if (lastPlayer?.collider && savedPlayerGroups === null) {
      savedPlayerGroups = lastPlayer.collider.collisionGroups();
      lastPlayer.collider.setCollisionGroups(0);
    }
    if (state) {
      state.anchor = null;
      state.candidateAnchor = null;
      state.mode = 'drive';
      state.heading = car.yaw;
      state.position.set(car.position.x, car.position.y + 0.55, car.position.z);
      state.carPose = evaluateCarPose(car);
    }
    if (instant) {
      const camInput = input || (typeof window !== 'undefined' ? window.__POZ__?.input : null);
      if (camInput) camInput.yaw = car.yaw;
    }
    joltCar(car, carjack ? 1.4 : 0.65, carjack ? -0.035 : 0.015, -side * 0.04);
    audio.doorOpen();
    if (!carjack) audio.chirp(true);
    onMessage(customMsg || 'Завели мотор! WASD — їхати, Пробіл — ручник і сигнал, E — вийти.');
    return true;
  }

  function startSinking(car) {
    if (!car || car.mode === 'sinking' || car.mode === 'sunken') return;
    const lv = car.body ? car.body.linvel() : car.velocity;
    car.mode = 'sinking';
    car.settled = 0;
    car.alarm = 0;
    car.braking = false;
    car.honking = false;
    car.entryAnim = null;
    car.doorClosureAnim = null;
    car.leftDoorAngle = 0;
    car.rightDoorAngle = 0;
    car.sinkTimer = 0;
    car.boilTimer = 0.05;
    car.velocity.set(lv.x * 0.55, -0.45, lv.z * 0.55);
    if (physics && car.body) {
      car.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
      car.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
      car.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    }
    city?.splashes?.emitCarEntry?.({
      x: car.position.x,
      z: car.position.z,
      vx: lv.x,
      vy: lv.y,
      vz: lv.z,
      yaw: car.yaw,
    });
    if (!city?.splashes) audio.splash();
    if (car === activeCar) {
      onMessage('Бульк! Машина пішла на дно — випливаємо!');
      toastCooldown = 4.0;
    }
  }

  function ejectToSwim(car, stateOverride = null) {
    if (!car || car !== activeCar) return false;
    activeCar = null;
    car.entryAnim = null;
    car.leftDoorAngle = 0;
    car.rightDoorAngle = 0;
    if (lastPlayer?.collider && savedPlayerGroups !== null) {
      if (lastPlayer.collider.isValid()) lastPlayer.collider.setCollisionGroups(savedPlayerGroups);
      savedPlayerGroups = null;
    }
    const c = Math.cos(car.yaw), s = Math.sin(car.yaw);
    const state = stateOverride || lastPlayer?.state;
    const halfH = state?.halfHeight || 1.05;
    let exitPos = new THREE.Vector3(car.position.x, Math.max(halfH + 0.05, car.position.y + CAR_HALF_H + halfH + 0.06), car.position.z);
    for (const [lx, lz] of [[1.65, 0], [-1.65, 0], [0, -2.55], [0, 2.55]]) {
      const cx = car.position.x + lx * c + lz * s;
      const cz = car.position.z - lx * s + lz * c;
      if (isPointInWater(cx, cz)) {
        exitPos.set(cx, halfH + 0.05, cz);
        break;
      }
    }
    const swimVel = { x: c * 2.6, y: 0.4, z: -s * 2.6 };
    if (lastPlayer?.body) {
      lastPlayer.body.setGravityScale(1, true);
      lastPlayer.body.setTranslation({ x: exitPos.x, y: exitPos.y, z: exitPos.z }, true);
      lastPlayer.body.setLinvel(swimVel, true);
      world?.propagateModifiedBodyPositionsToColliders?.();
    }
    if (state) {
      state.position.copy(exitPos);
      state.velocity.set(swimVel.x, swimVel.y, swimVel.z);
      state.speed = Math.hypot(swimVel.x, swimVel.y, swimVel.z);
      state.mode = 'swim';
      state.grounded = true;
      state.carHorn = false;
      state.carPose = null;
    }
    city?.splashes?.emitPlunge?.({
      x: exitPos.x,
      z: exitPos.z,
      speed: 6.8,
      vx: swimVel.x,
      vy: -3.5,
      vz: swimVel.z,
      radius: 0.68,
    });
    car.honking = false;
    return true;
  }

  function exitCar(stateOverride = null) {
    if (!activeCar) return false;
    if (activeCar.mode === 'sinking' || activeCar.mode === 'sunken') {
      return ejectToSwim(activeCar, stateOverride);
    }
    const car = activeCar;
    activeCar = null;
    car.entryAnim = null;
    car.leftDoorAngle = 0;
    car.rightDoorAngle = 0;
    if (lastPlayer?.collider && savedPlayerGroups !== null) {
      if (lastPlayer.collider.isValid()) lastPlayer.collider.setCollisionGroups(savedPlayerGroups);
      savedPlayerGroups = null;
    }
    const c = Math.cos(car.yaw), s = Math.sin(car.yaw);
    const state = stateOverride || lastPlayer?.state;
    const halfH = state?.halfHeight || 1.05;
    let exitPos = new THREE.Vector3(car.position.x + c * 1.62, halfH + 0.08, car.position.z - s * 1.62);
    let chosenSide = 1;
    if (physics && lastPlayer?.collider) {
      const shape = new RAPIER.Capsule(Math.max(0.2, halfH - 0.35), 0.34);
      const rot = { x: 0, y: 0, z: 0, w: 1 };
      const candidates = [
        [1.62, halfH + 0.08, 0.1, 1],
        [-1.62, halfH + 0.08, 0.1, -1],
        [0, halfH + 0.08, -2.85, 1],
        [0, CAR_ROOF_Y + halfH + 0.12, 0, 1],
      ];
      for (const [lx, y, lz, doorSide] of candidates) {
        const cand = { x: car.position.x + lx * c + lz * s, y, z: car.position.z - lx * s + lz * c };
        const blocked = world.intersectionWithShape(cand, rot, shape, undefined, undefined, lastPlayer.collider, lastPlayer.body);
        if (!blocked) {
          exitPos.set(cand.x, cand.y, cand.z);
          chosenSide = doorSide;
          break;
        }
      }
    }
    lockCarParked(car);
    car.doorClosureAnim = { side: chosenSide, timer: 0, duration: 0.44, peak: 1.06 };
    joltCar(car, 0.65, 0, chosenSide * 0.035);
    if (lastPlayer?.body) {
      lastPlayer.body.setGravityScale(1, true);
      lastPlayer.body.setTranslation({ x: exitPos.x, y: exitPos.y, z: exitPos.z }, true);
      lastPlayer.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      world?.propagateModifiedBodyPositionsToColliders?.();
    }
    if (state) {
      state.position.copy(exitPos);
      state.velocity.set(0, 0, 0);
      state.speed = 0;
      state.mode = 'ground';
      state.grounded = true;
      state.carHorn = false;
      state.carPose = null;
    }
    car.honking = false;
    audio.doorOpen();
    audio.chirp(false);
    return true;
  }

  function checkCarProps(stepDt) {
    if (!city?.destructibles?.checkCarSweeps) return;
    const moving = [];
    if (activeCar && activeCar.body && activeCar.mode === 'driven') {
      moving.push({ car: activeCar, halfW: CAR_HALF_W, halfL: CAR_HALF_L });
    }
    for (const car of cars) {
      if (car !== activeCar && car.body && car.mode === 'skid') {
        moving.push({ car, halfW: CAR_HALF_W, halfL: CAR_HALF_L });
      }
    }
    if (!moving.length) return;
    const propHits = city.destructibles.checkCarSweeps(moving, stepDt);
    if (propHits?.length) {
      for (const h of propHits) {
        joltCar(h.car, Math.min(2.2, (1 - h.scrub) * 9.5 + 0.35), 0.045, 0.03);
      }
    }
  }

  function beforeStep(dt, player) {
    if (!physics || !player?.body || !(dt > 0 && dt <= 0.05)) { hasPreStep = false; lastSweeps = []; return; }
    lastPlayer = player;
    if (activeCar && (player.state.turret || player.state.knockbackImpulse)) {
      exitCar(player.state);
    }
    for (const car of cars) {
      if (!car.body || car.mode === 'parked' || car.mode === 'sunken') continue;
      const tr = car.body.translation();
      const rot = car.body.rotation();
      const lv = car.body.linvel();
      car.prePosition.set(tr.x, tr.y, tr.z);
      car.preRotation.set(rot.x, rot.y, rot.z, rot.w);
      car.preVelocity.set(lv.x, lv.y, lv.z);
      car.preYaw = car.yaw;
      if (car.mode === 'sinking') {
        car.sinkTimer += dt;
        const drag = Math.exp(-dt * 3.8);
        car.velocity.x *= drag;
        car.velocity.z *= drag;
        car.velocity.y = Math.max(-1.45, car.velocity.y - 2.6 * dt);
        const nx = car.position.x + car.velocity.x * dt;
        const nz = car.position.z + car.velocity.z * dt;
        const ny = Math.max(CAR_SUNKEN_Y, car.position.y + car.velocity.y * dt);
        car.sinkPitch = THREE.MathUtils.lerp(car.sinkPitch, 0.26, 1 - Math.exp(-dt * 2.5));
        car.sinkRoll = THREE.MathUtils.lerp(car.sinkRoll, 0.09, 1 - Math.exp(-dt * 2.2));
        car.body.setNextKinematicTranslation({ x: nx, y: ny, z: nz });
        const q = new THREE.Quaternion().setFromAxisAngle(up, car.yaw);
        car.body.setNextKinematicRotation(q);
      }
    }
    if (activeCar && activeCar.mode === 'sinking' && (activeCar.sinkTimer >= 0.35 || activeCar.position.y <= 0.28)) {
      ejectToSwim(activeCar, player.state);
    }
    if (activeCar && activeCar.body && activeCar.mode === 'driven') {
      if (savedPlayerGroups === null && player.collider) {
        savedPlayerGroups = player.collider.collisionGroups();
      }
      player.collider?.setCollisionGroups(0);
      player.state.anchor = null;

      const rot = activeCar.body.rotation();
      const euler = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(rot.x, rot.y, rot.z, rot.w), 'YXZ');
      activeCar.yaw = euler.y;
      activeCar.preYaw = euler.y;
      const fwdX = Math.sin(activeCar.yaw), fwdZ = Math.cos(activeCar.yaw);
      const rightX = -Math.cos(activeCar.yaw), rightZ = Math.sin(activeCar.yaw);
      const curVel = activeCar.body.linvel();
      preCarVel.set(curVel.x, curVel.y, curVel.z);

      let fwdSpeed = curVel.x * fwdX + curVel.z * fwdZ;
      let latSpeed = curVel.x * rightX + curVel.z * rightZ;
      const anim = activeCar.entryAnim;
      const yankHold = Boolean(anim?.carjack && anim.timer < CARJACK_YANK_TIME);
      const crankMul = anim && !anim.carjack && anim.timer < 0.14 ? 0.4 : 1.0;

      const accel = !yankHold && (hasKey('KeyW') || hasKey('ArrowUp'));
      const rev = !yankHold && (hasKey('KeyS') || hasKey('ArrowDown'));
      const left = !yankHold && (hasKey('KeyA') || hasKey('ArrowLeft'));
      const right = !yankHold && (hasKey('KeyD') || hasKey('ArrowRight'));
      const brake = hasKey('Space');

      activeCar.honking = !yankHold && brake;
      player.state.carHorn = activeCar.honking;
      if (activeCar.honking && hornCooldown <= 0) {
        audio.horn();
        hornCooldown = 0.65;
      }

      activeCar.braking = yankHold || brake || (rev && fwdSpeed > 0.5);
      if (yankHold) {
        const decel = 25 * dt;
        fwdSpeed = Math.abs(fwdSpeed) <= decel ? 0 : fwdSpeed - Math.sign(fwdSpeed) * decel;
      } else if (brake) {
        const decel = (19 + Math.abs(fwdSpeed) * 0.12) * dt;
        fwdSpeed = Math.abs(fwdSpeed) <= decel ? 0 : fwdSpeed - Math.sign(fwdSpeed) * decel;
      } else if (accel) {
        fwdSpeed = Math.min(CAR_MAX_SPEED, fwdSpeed + carAcceleration(fwdSpeed) * crankMul * dt);
      } else if (rev) {
        fwdSpeed = Math.max(-8.5, fwdSpeed - (fwdSpeed > 0 ? 26 : 11.0) * crankMul * dt);
      } else {
        const drag = (4.6 + Math.abs(fwdSpeed) * 0.35) * dt;
        fwdSpeed = Math.abs(fwdSpeed) <= drag ? 0 : fwdSpeed - Math.sign(fwdSpeed) * drag;
      }

      const grip = brake ? 2.6 : 11.5;
      latSpeed *= Math.exp(-dt * grip);

      const steerInput = (left ? 1 : 0) - (right ? 1 : 0);
      activeCar.steerAngle = THREE.MathUtils.lerp(activeCar.steerAngle, steerInput * 0.48, 1 - Math.exp(-dt * 12));
      const speedFactor = THREE.MathUtils.clamp(Math.abs(fwdSpeed) / 3.8, 0, 1);
      const dirSign = fwdSpeed >= -0.15 ? 1 : -1;
      const highSpeedSteer = 1 / (1 + Math.max(0, Math.abs(fwdSpeed) - 18) * 0.025);
      const yawRate = steerInput * speedFactor * dirSign * (brake ? 2.95 : 2.25 * highSpeedSteer);

      const vx = fwdX * fwdSpeed + rightX * latSpeed;
      const vz = fwdZ * fwdSpeed + rightZ * latSpeed;
      const curPos = activeCar.body.translation();
      const vy = curPos.y <= CAR_CENTER_Y + 0.03 ? Math.max(0, curVel.y) : curVel.y;
      activeCar.body.setLinvel({ x: vx, y: vy, z: vz }, true);
      activeCar.body.setAngvel({ x: 0, y: yawRate, z: 0 }, true);
      checkCarProps(dt);
      hasPreStep = true;
      return;
    }

    checkCarProps(dt);
    const p = player.body.translation();
    const v = player.body.linvel();
    if (player.collider && canGiantRepelCars(player.state)) {
      const s = player.state.scale || 1;
      for (const car of cars) {
        if (car === activeCar || car.mode === 'sinking' || car.mode === 'sunken' || car.impactCooldown > 0) continue;
        if (player.collider.contactCollider(car.collider, GIANT_CAR_CONTACT_MARGIN)) {
          repelCar(car, p, v, player.state.heading, s);
        }
      }
    }
    prePlayerPos.set(p.x, p.y, p.z);
    prePlayerVel.set(v.x, v.y, v.z);
    hasPreStep = true;
  }

  function afterStep(dt, player) {
    if (!physics || !player?.body) return;
    lastPlayer = player;
    hornCooldown = Math.max(0, hornCooldown - dt);
    toastCooldown = Math.max(0, toastCooldown - dt);
    impactToastCooldown = Math.max(0, impactToastCooldown - dt);
    impactSoundCooldown = Math.max(0, impactSoundCooldown - dt);
    lastSweeps = [];

    // Sync dynamic/skidding/sinking cars and capture vehicle sweeps for pedestrian/patrol hits.
    for (const car of cars) {
      car.impactCooldown = Math.max(0, car.impactCooldown - dt);
      car.playerGrace = Math.max(0, car.playerGrace - dt);
      advanceCarDoorAndEntry(car, dt);
      if (!car.body || car.mode === 'parked' || car.mode === 'sunken') continue;
      const tr = car.body.translation();
      const rot = car.body.rotation();
      const lv = car.body.linvel();
      if (car.mode === 'sinking') {
        car.position.set(tr.x, tr.y, tr.z);
        car.rotation.set(rot.x, rot.y, rot.z, rot.w);
        if (tr.y <= CAR_SUNKEN_Y + 0.01) {
          car.mode = 'sunken';
          car.position.y = CAR_SUNKEN_Y;
          car.velocity.set(0, 0, 0);
          car.collider?.setSensor(true);
        }
        continue;
      }
      if ((car.mode === 'driven' || car.mode === 'skid') && isPointInWater(tr.x, tr.z)) {
        car.position.set(tr.x, tr.y, tr.z);
        car.rotation.set(rot.x, rot.y, rot.z, rot.w);
        startSinking(car);
        continue;
      }
      const minY = car.launched ? 0.45 : CAR_CENTER_Y;
      if (tr.y < minY) {
        car.body.setTranslation({ x: tr.x, y: minY, z: tr.z }, false);
        tr.y = minY;
      }
      if (car.launched && car.mode === 'skid') {
        const nearGround = tr.y <= 1.15 && Math.abs(lv.y) < 1.2;
        car.body.setLinearDamping(nearGround ? 2.1 : 0.32);
        car.body.setAngularDamping(nearGround ? 2.8 : 1.05);
      }
      car.position.set(tr.x, tr.y, tr.z);
      car.rotation.set(rot.x, rot.y, rot.z, rot.w);
      car.velocity.set(lv.x, lv.y, lv.z);
      const euler = new THREE.Euler().setFromQuaternion(car.rotation, 'YXZ');
      car.yaw = euler.y;
      const fwdSpeed = lv.x * Math.sin(car.yaw) + lv.z * Math.cos(car.yaw);
      car.wheelSpin += (fwdSpeed / 0.32) * dt;

      if (dt > 0) {
        const vx = (car.position.x - car.prePosition.x) / dt;
        const vy = (car.position.y - car.prePosition.y) / dt;
        const vz = (car.position.z - car.prePosition.z) / dt;
        const dYaw = Math.atan2(Math.sin(car.yaw - car.preYaw), Math.cos(car.yaw - car.preYaw));
        const angVelY = dYaw / dt;
        const stepSpeed = Math.hypot(vx, vz);
        const preSpeed = Math.hypot(car.preVelocity.x, car.preVelocity.z);
        if (stepSpeed >= 1.2 || preSpeed >= 1.2 || Math.abs(angVelY) * CAR_HALF_L >= 1.2) {
          lastSweeps.push({
            carId: car.id,
            car,
            prePos: { x: car.prePosition.x, y: car.prePosition.y, z: car.prePosition.z },
            preRot: { x: car.preRotation.x, y: car.preRotation.y, z: car.preRotation.z, w: car.preRotation.w },
            pos: { x: car.position.x, y: car.position.y, z: car.position.z },
            rot: { x: car.rotation.x, y: car.rotation.y, z: car.rotation.z, w: car.rotation.w },
            vel: { x: vx, y: vy, z: vz },
            angVelY,
            dt,
            halfW: CAR_HALF_W,
            halfH: CAR_HALF_H,
            halfL: CAR_HALF_L,
            isDriven: car === activeCar,
            playerGrace: car.playerGrace > 0,
            honking: car.honking,
          });
        }
      }

      if (car.mode === 'skid') {
        const av = car.body.angvel();
        const spd = Math.hypot(lv.x, lv.y, lv.z) + Math.hypot(av.x, av.y, av.z) * 0.3;
        car.settled = (spd < 0.25 && tr.y < 2.2) ? car.settled + dt : 0;
        if (car.settled > 0.45) lockCarParked(car);
      }
    }

    if (activeCar && activeCar.body) {
      const shock = preCarVel.distanceTo(activeCar.velocity);
      if (hasPreStep && shock > 4.2) {
        joltCar(activeCar, Math.min(2.6, shock * 0.22), 0.05, 0.04);
        audio.thud(shock / 6);
      }
      // Check car-to-parked-car impacts while driving!
      const preSpeed = Math.hypot(preCarVel.x, preCarVel.z);
      if (preSpeed > 3.2) {
        for (const other of cars) {
          if (other === activeCar || other.impactCooldown > 0 || other.mode === 'sinking' || other.mode === 'sunken') continue;
          const dx = other.position.x - activeCar.position.x;
          const dz = other.position.z - activeCar.position.z;
          if (Math.hypot(dx, dz) < 3.85) {
            knockCar(other, dx, dz, preSpeed * 1.15, (dx * preCarVel.z - dz * preCarVel.x) * 0.08, 'Зачепили сусідську машину — виє сигналізація!');
          }
        }
      }

      const seatY = activeCar.position.y + 0.55;
      player.body.setTranslation({ x: activeCar.position.x, y: seatY, z: activeCar.position.z }, false);
      player.body.setLinvel({ x: activeCar.velocity.x, y: activeCar.velocity.y, z: activeCar.velocity.z }, false);
      const st = player.state;
      st.position.set(activeCar.position.x, seatY, activeCar.position.z);
      st.velocity.copy(activeCar.velocity);
      st.speed = activeCar.velocity.length();
      st.grounded = true;
      st.mode = 'drive';
      st.anchor = null;
      st.candidateAnchor = null;
      st.rollProgress = null;
      st.landImpact = 0;
      if (st.actions) Object.keys(st.actions).forEach(k => { st.actions[k] = false; });
      const pose = evaluateCarPose(activeCar);
      st.carPose = pose;
      st.heading = pose.yaw;

      const camInput = input || (typeof window !== 'undefined' ? window.__POZ__?.input : null);
      const settledInSeat = !activeCar.entryAnim || activeCar.entryAnim.timer >= (activeCar.entryAnim.carjack ? CARJACK_YANK_TIME + 0.08 : 0.22);
      if (camInput && settledInSeat) {
        if (st.speed > 1.2) {
          const fwdDot = activeCar.velocity.x * Math.sin(activeCar.yaw) + activeCar.velocity.z * Math.cos(activeCar.yaw);
          const targetYaw = fwdDot >= -0.5 ? activeCar.yaw : activeCar.yaw + Math.PI;
          const diff = Math.atan2(Math.sin(targetYaw - camInput.yaw), Math.cos(targetYaw - camInput.yaw));
          camInput.yaw += diff * (1 - Math.exp(-dt * 3.2));
        } else if (activeCar.entryAnim) {
          const diff = Math.atan2(Math.sin(activeCar.yaw - camInput.yaw), Math.cos(activeCar.yaw - camInput.yaw));
          camInput.yaw += diff * (1 - Math.exp(-dt * 2.4));
        }
      }
      hasPreStep = false;
      return;
    }

    if (!hasPreStep) return;
    hasPreStep = false;
    const endPos = player.body.translation();
    const endVel = player.body.linvel();
    const halfH = player.state.halfHeight || 1.05;
    const feetY = endPos.y - halfH;
    if (canGiantRepelCars(player.state)) return;

    // 1. Check roof landing / jump bounce on parked cars.
    for (const car of cars) {
      const dx = endPos.x - car.position.x, dz = endPos.z - car.position.z;
      if (Math.abs(dx) > 2.4 || Math.abs(dz) > 2.4) continue;
      const c = Math.cos(car.yaw), s = Math.sin(car.yaw);
      const localX = dx * c - dz * s;
      const localZ = dx * s + dz * c;
      const onRoof = Math.abs(localX) <= CAR_HALF_W + 0.34
        && Math.abs(localZ) <= CAR_HALF_L + 0.34
        && feetY >= CAR_ROOF_Y - 0.24
        && feetY <= CAR_ROOF_Y + 0.36;

      if (onRoof && prePlayerVel.y < -4.2) {
        const downSpeed = -prePlayerVel.y;
        const bounceVy = Math.min(23.5, Math.max(15.2, downSpeed * 0.82 + 5.2));
        player.body.setLinvel({ x: endVel.x, y: bounceVy, z: endVel.z }, true);
        player.state.velocity.set(endVel.x, bounceVy, endVel.z);
        player.state.speed = player.state.velocity.length();
        player.state.grounded = false;
        player.state.mode = 'air';
        player.state.rollProgress = null;
        joltCar(car, Math.min(3.8, downSpeed * 0.30), localZ * 0.04, -localX * 0.06);
        audio.thud(downSpeed / 7);
        if (downSpeed >= 6.5) {
          triggerAlarm(car, 'Гепнулись на капот — завила сигналізація!');
        }
        return;
      }
      if (onRoof && player.state.mode !== 'ground' && endVel.y > 9.5 && prePlayerVel.y <= 2.0) {
        const boostVy = Math.max(endVel.y, 20.4);
        player.body.setLinvel({ x: endVel.x, y: boostVy, z: endVel.z }, true);
        player.state.velocity.y = boostVy;
        player.state.speed = player.state.velocity.length();
        joltCar(car, 1.9, localZ * 0.03, -localX * 0.05);
        audio.thud(0.7);
        return;
      }
    }

    // 2. High-speed body/side impact against parked cars -> dynamic skid + alarm!
    const preSpeed = Math.hypot(prePlayerVel.x, prePlayerVel.y * 0.5, prePlayerVel.z);
    if (preSpeed >= 8.8 && feetY < CAR_ROOF_Y - 0.08) {
      for (const car of cars) {
        if (car.impactCooldown > 0) continue;
        const c = Math.cos(car.yaw), s = Math.sin(car.yaw);
        const midX = (prePlayerPos.x + endPos.x) * 0.5 - car.position.x;
        const midZ = (prePlayerPos.z + endPos.z) * 0.5 - car.position.z;
        const lx = midX * c - midZ * s;
        const lz = midX * s + midZ * c;
        if (Math.abs(lx) <= CAR_HALF_W + 0.62 && Math.abs(lz) <= CAR_HALF_L + 0.62 && Math.abs(endPos.y - car.position.y) < 1.65) {
          const spin = (lx * (prePlayerVel.x * s + prePlayerVel.z * c) - lz * (prePlayerVel.x * c - prePlayerVel.z * s)) * 0.12;
          car.playerGrace = 0.75;
          knockCar(car, prePlayerVel.x || midX, prePlayerVel.z || midZ, preSpeed, spin);
          break;
        }
      }
    }
  }

  function update(dt, _state, elapsed) {
    dt = Math.max(0, Math.min(Number.isFinite(dt) ? dt : 0, 0.1));
    renderTime = Number.isFinite(elapsed) ? elapsed : renderTime + dt;
    let anyAlarm = false;
    const blinkOn = Math.floor(renderTime * 5.2) % 2 === 0;
    const stTarget = _state || lastPlayer?.state || null;

    cars.forEach((car, i) => {
      if (!physics) advanceCarDoorAndEntry(car, dt);
      if (car.alarm > 0) {
        car.alarm = Math.max(0, car.alarm - dt);
        anyAlarm = true;
      }
      // Damped spring suspension oscillation.
      const springF = -car.joltY * 68 - car.joltVel * 9.5;
      car.joltVel += springF * dt;
      car.joltY = THREE.MathUtils.clamp(car.joltY + car.joltVel * dt, -0.18, 0.14);
      car.joltPitch *= Math.exp(-dt * 7.5);
      car.joltRoll *= Math.exp(-dt * 7.5);
      if (Math.abs(car.joltY) < 0.001 && Math.abs(car.joltVel) < 0.005) {
        car.joltY = 0; car.joltVel = 0;
      }
      if (car === activeCar && stTarget && stTarget.mode === 'drive') {
        const pose = evaluateCarPose(car);
        stTarget.carPose = pose;
        stTarget.heading = pose.yaw;
      }

      const submerged = car.mode === 'sinking' || car.mode === 'sunken';
      if (car.mode === 'sinking' && dt > 0) {
        car.boilTimer -= dt;
        if (car.boilTimer <= 0) {
          car.boilTimer = 0.085;
          city?.splashes?.emitCarBoil?.({
            x: car.position.x,
            z: car.position.z,
            yaw: car.yaw,
            progress: Math.min(1, car.sinkTimer / 1.8),
          });
        }
      }
      const alarmRock = car.alarm > 0 ? Math.sin(renderTime * 16 + i) * 0.016 : 0;
      const x = car.position.x, y = car.position.y + car.joltY, z = car.position.z;
      const yaw = car.yaw, pitch = car.joltPitch + car.sinkPitch, roll = car.joltRoll + car.sinkRoll + alarmRock;
      if (car.launched && !submerged) {
        carQuat.copy(car.rotation);
        if (pitch || roll) {
          doorQuat.setFromEuler(tmpEuler.set(pitch, 0, roll, 'YXZ'));
          carQuat.multiply(doorQuat);
        }
      } else {
        carQuat.setFromEuler(tmpEuler.set(pitch, yaw, roll, 'YXZ'));
      }
      const at = (lx, ly, lz) => {
        tmpOffset.set(lx, ly, lz).applyQuaternion(carQuat);
        return [x + tmpOffset.x, y + tmpOffset.y, z + tmpOffset.z];
      };
      dummy.position.set(x, y, z);
      dummy.quaternion.copy(carQuat);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      bodies[car.type].setMatrixAt(car.bodySlot, dummy.matrix);
      interiorMesh.setMatrixAt(i, dummy.matrix);
      cabins[car.type].setMatrixAt(car.bodySlot, dummy.matrix);

      // Left (driver's) front door hinged at (+0.88, 0, +0.58), swings outward via -leftDoorAngle
      tmpHinge.set(0.88, 0, 0.58).applyQuaternion(carQuat);
      dummy.position.set(x + tmpHinge.x, y + tmpHinge.y, z + tmpHinge.z);
      doorQuat.setFromAxisAngle(up, -car.leftDoorAngle);
      dummy.quaternion.copy(carQuat).multiply(doorQuat);
      dummy.updateMatrix();
      leftDoorMesh.setMatrixAt(i, dummy.matrix);
      panes[0].setMatrixAt(i, dummy.matrix);

      // Right (passenger's) front door hinged at (-0.88, 0, +0.58), swings outward via +rightDoorAngle
      tmpHinge.set(-0.88, 0, 0.58).applyQuaternion(carQuat);
      dummy.position.set(x + tmpHinge.x, y + tmpHinge.y, z + tmpHinge.z);
      doorQuat.setFromAxisAngle(up, car.rightDoorAngle);
      dummy.quaternion.copy(carQuat).multiply(doorQuat);
      dummy.updateMatrix();
      rightDoorMesh.setMatrixAt(i, dummy.matrix);
      panes[1].setMatrixAt(i, dummy.matrix);

      for (let side = 0; side < 2; side++) {
        for (let end = 0; end < 2; end++) {
          const wx = (side ? 1 : -1) * 0.86;
          const wz = (end ? 1 : -1) * 1.24;
          const wp = at(wx, -0.31 - car.joltY * 0.7, wz);
          dummy.position.set(wp[0], (submerged || car.launched) ? wp[1] : Math.max(0.31, wp[1]), wp[2]);
          const steer = end === 1 ? car.steerAngle : 0;
          if (car.launched && !submerged) {
            dummy.quaternion.copy(carQuat);
            doorQuat.setFromEuler(tmpEuler.set(car.wheelSpin, steer, 0, 'YXZ'));
            dummy.quaternion.multiply(doorQuat);
          } else {
            dummy.rotation.set(car.wheelSpin, yaw + steer, 0, 'YXZ');
          }
          dummy.updateMatrix();
          wheelMesh.setMatrixAt(i * 4 + side * 2 + end, dummy.matrix);
        }
      }

      const isDriven = car === activeCar;
      const alarmFlash = car.alarm > 0 && blinkOn;
      const frontHex = submerged ? '#283135' : alarmFlash ? '#ffae19' : isDriven ? '#fff6d6' : '#d6dde0';
      const rearHex = submerged ? '#221717' : alarmFlash ? '#ffae19' : (isDriven && car.braking) ? '#ff2a1f' : isDriven ? '#b82620' : '#6e1d1b';
      for (let side = 0; side < 2; side++) {
        const lx = (side ? 1 : -1) * 0.62;
        const fp = at(lx, -0.02, 1.97);
        dummy.position.set(fp[0], fp[1], fp[2]);
        dummy.quaternion.copy(carQuat);
        dummy.updateMatrix();
        const fi = i * 4 + side;
        lightMesh.setMatrixAt(fi, dummy.matrix);
        lightMesh.setColorAt(fi, tmpColor.set(frontHex));

        const rp = at(lx, 0.02, -1.97);
        dummy.position.set(rp[0], rp[1], rp[2]);
        dummy.updateMatrix();
        const ri = i * 4 + 2 + side;
        lightMesh.setMatrixAt(ri, dummy.matrix);
        lightMesh.setColorAt(ri, tmpColor.set(rearHex));
      }
    });

    if (anyAlarm) {
      alarmSoundTimer -= dt;
      if (alarmSoundTimer <= 0) {
        audio.alarmPulse();
        alarmSoundTimer = 0.42;
      }
    } else {
      alarmSoundTimer = 0;
    }

    for (const m of allMeshes) m.instanceMatrix.needsUpdate = true;
    if (lightMesh.instanceColor) lightMesh.instanceColor.needsUpdate = true;
  }

  function getInteraction(state) {
    if (state?.turret) return '';
    if (activeCar) return 'E — Вийти з машини · WASD їхати · Space ручник';
    return nearestInteractiveCar(state?.position, state) ? 'E — Сісти за кермо' : '';
  }

  function interact(state) {
    if (state?.turret) return false;
    if (activeCar) return exitCar(state);
    const car = nearestInteractiveCar(state?.position, state);
    return car ? enterCar(car, state) : false;
  }

  const PEDESTRIAN_HIT_LINES = [
    'Ой! Пішохід перелетів через капот!',
    'Обережніше на переході — ледь бампер не лишився!',
    'Мінус дзеркало, зате з вітерцем!',
  ];
  const PATROL_HIT_LINES = [
    'Патруль ТЦК розлетівся по узбіччю!',
    'Збили патруль — дорога вільна!',
  ];

  function applyImpacts(impacts) {
    if (!impacts?.length) return;
    for (const hit of impacts) {
      const car = cars[hit.carId];
      if (!car) continue;
      const spd = hit.speed || 0;
      const pitch = (hit.localZ >= 0 ? 1 : -1) * Math.min(0.11, 0.03 + spd * 0.004);
      const roll = -Math.sign(hit.localX || 0.1) * Math.min(0.10, 0.03 + spd * 0.004);
      joltCar(car, Math.min(3.4, 1.0 + spd * 0.15), pitch, roll);

      if (!hit.rehit && car.body && (car.mode === 'driven' || car.mode === 'skid')) {
        const lv = car.body.linvel();
        const scrub = 1 - Math.min(0.085, 0.025 + spd * 0.0022);
        car.body.setLinvel({ x: lv.x * scrub, y: lv.y, z: lv.z * scrub }, true);
        car.velocity.set(lv.x * scrub, lv.y, lv.z * scrub);
      }

      if (impactSoundCooldown <= 0) {
        audio.personImpact(Math.min(2.0, Math.max(0.45, spd / 9)));
        impactSoundCooldown = 0.09;
      }

      if (!hit.rehit) {
        carPeopleHits++;
        if (car === activeCar && impactToastCooldown <= 0) {
          const pool = hit.isPatrol ? PATROL_HIT_LINES : PEDESTRIAN_HIT_LINES;
          onMessage(pool[carPeopleHits % pool.length]);
          impactToastCooldown = 3.5;
        }
      }
    }
  }

  function sweeps() {
    return lastSweeps;
  }

  function adoptCar(
    { x, z, yaw, color = '#c2c9c4', speed = 0, style },
    state = null,
    { enter = false, carjack = false, entrySide = null, skid = null, message = null } = {},
  ) {
    if (cars.length >= MAX_CAR_SLOTS) return null;
    if (enter && activeCar) return null;
    const id = cars.length;
    const car = makeCarEntry({ x, z, yaw, color, style }, id);
    if (car.collider) colliderMap.set(car.collider.handle, car);
    cars.push(car);
    if (leftDoorMesh.instanceColor) leftDoorMesh.instanceColor.needsUpdate = true;
    if (rightDoorMesh.instanceColor) rightDoorMesh.instanceColor.needsUpdate = true;
    if (id === 0) group.add(...allMeshes);
    leftDoorMesh.count = cars.length;
    rightDoorMesh.count = cars.length;
    interiorMesh.count = cars.length;
    for (const pane of panes) pane.count = cars.length;
    wheelMesh.count = cars.length * 4;
    lightMesh.count = cars.length * 4;
    if (enter && state) {
      const instant = !carjack && speed > 0;
      enterCar(car, state, message || 'Викинули водія з машини! WASD — їхати, Пробіл — ручник, E — вийти.', {
        carjack,
        entrySide,
        instant,
      });
      if (physics && car.body && speed > 0) {
        const keepV = Math.min(speed, 10);
        car.body.setLinvel({ x: Math.sin(yaw) * keepV, y: 0, z: Math.cos(yaw) * keepV }, true);
      }
    } else if (skid) {
      knockCar(car, skid.dirX, skid.dirZ, skid.speed, skid.spin || 0, message || 'Врізались у зустрічну машину — виє сигналізація!');
    }
    return car;
  }

  function resetPlayer() {
    hasPreStep = false;
    lastSweeps = [];
    if (activeCar) exitCar();
    if (physics && !canGiantRepelCars(lastPlayer?.state)) {
      for (const car of cars) if (car.collider && car.mode !== 'sunken') car.collider.setCollisionGroups(0xffffffff);
    }
  }

  function snapshot() {
    return cars.map(c => ({
      id: c.id,
      mode: c.mode,
      position: c.position.toArray(),
      yaw: c.yaw,
      alarm: c.alarm,
      joltY: c.joltY,
      leftDoorAngle: c.leftDoorAngle,
      rightDoorAngle: c.rightDoorAngle,
      entryPhase: c.entryAnim ? evaluateCarPose(c).phase : (c === activeCar ? 'seated' : null),
    }));
  }

  function metrics() {
    return {
      parkedCars: cars.length,
      carAlarms: cars.filter(c => c.alarm > 0).length,
      sunkenCars: cars.filter(c => c.mode === 'sinking' || c.mode === 'sunken').length,
      driving: Boolean(activeCar),
      carPeopleHits,
    };
  }

  function dispose() {
    if (activeCar) exitCar();
    listeners.forEach(fn => fn());
    audio.dispose();
    if (physics) {
      for (const car of cars) {
        if (car.body) world.removeRigidBody(car.body);
      }
    }
    allMeshes.forEach(m => {
      m.removeFromParent();
      m.dispose();
    });
    geometries.forEach(g => g.dispose());
    materials.forEach(m => m.dispose());
    colliderMap.clear();
  }

  update(0, null, 0);
  return {
    count: cars.length,
    beforeStep,
    afterStep,
    update,
    sweeps,
    applyImpacts,
    adoptCar,
    activeCar: () => activeCar,
    getInteraction,
    interact,
    resetPlayer,
    snapshot,
    metrics,
    dispose,
  };
}
