import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { parkedCarPlacements } from '../world/places.js';

const CAR_HALF_W = 0.90;
const CAR_HALF_H = 0.61;
const CAR_HALF_L = 1.98;
const CAR_CENTER_Y = 0.63;
const CAR_ROOF_Y = CAR_CENTER_Y + CAR_HALF_H;
const PAINT_PALETTE = [
  '#cdd3d6', // silver
  '#eae8e1', // pearl white
  '#4a555e', // graphite
  '#355678', // dark blue
  '#9e3b33', // cherry red
  '#c8ba9b', // sand beige
  '#49614b', // olive green
];

function buildCarChassisGeometry() {
  const parts = [];
  const push = (geo, x, y, z) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    g.translate(x, y, z);
    parts.push(g);
  };
  // Lower body shell, painted roof cap + A/C pillars above the glass greenhouse, bumpers & mirrors.
  push(new THREE.BoxGeometry(1.78, 0.56, 3.92), 0, -0.15, 0);
  push(new THREE.BoxGeometry(1.48, 0.09, 1.88), 0, 0.52, -0.14);
  for (const sx of [-0.69, 0.69]) {
    for (const sz of [-1.01, 0.73]) {
      push(new THREE.BoxGeometry(0.10, 0.38, 0.12), sx, 0.30, sz);
    }
  }
  push(new THREE.BoxGeometry(1.82, 0.24, 0.18), 0, -0.28, 1.94);
  push(new THREE.BoxGeometry(1.82, 0.26, 0.18), 0, -0.27, -1.94);
  for (const sx of [-0.95, 0.95]) {
    push(new THREE.BoxGeometry(0.14, 0.10, 0.18), sx, 0.18, 0.62);
  }
  const merged = mergeGeometries(parts);
  parts.forEach(p => p.dispose());
  return merged;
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
  let hornCooldown = 0, toastCooldown = 0, alarmSoundTimer = 0;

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

  if (!spots.length) {
    return {
      count: 0,
      beforeStep() {},
      afterStep() {},
      update() {},
      getInteraction: () => '',
      interact: () => false,
      resetPlayer() {},
      snapshot: () => [],
      metrics: () => ({ parkedCars: 0, carAlarms: 0, driving: false }),
      dispose() { listeners.forEach(fn => fn()); },
    };
  }

  const audio = makeCarAudio();
  const chassisGeo = buildCarChassisGeometry();
  const cabinGeo = new THREE.BoxGeometry(1.46, 0.36, 1.94);
  const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.21, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const lightGeo = new THREE.BoxGeometry(0.28, 0.13, 0.06);
  const geometries = [chassisGeo, cabinGeo, wheelGeo, lightGeo];

  const bodyMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.56, metalness: 0.18 });
  const cabinMat = new THREE.MeshStandardMaterial({ color: '#5d7c86', roughness: 0.25, metalness: 0.15 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: '#272c30', roughness: 0.88 });
  const lightMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.35 });
  const materials = [bodyMat, cabinMat, wheelMat, lightMat];

  const mkInstanced = (geo, mat, count, name) => {
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.name = name;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = name === 'Parked car bodies';
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  const bodyMesh = mkInstanced(chassisGeo, bodyMat, spots.length, 'Parked car bodies');
  const cabinMesh = mkInstanced(cabinGeo, cabinMat, spots.length, 'Parked car cabins');
  const wheelMesh = mkInstanced(wheelGeo, wheelMat, spots.length * 4, 'Parked car wheels');
  const lightMesh = mkInstanced(lightGeo, lightMat, spots.length * 4, 'Parked car lights');

  const up = new THREE.Vector3(0, 1, 0);
  const tmpColor = new THREE.Color();
  const dummy = new THREE.Object3D();
  const cars = spots.map((s, id) => {
    const q = new THREE.Quaternion().setFromAxisAngle(up, s.yaw);
    let body = null, collider = null;
    if (physics) {
      const desc = RAPIER.RigidBodyDesc.kinematicPositionBased()
        .setTranslation(s.x, CAR_CENTER_Y, s.z)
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
    bodyMesh.setColorAt(id, tmpColor.set(PAINT_PALETTE[s.color % PAINT_PALETTE.length]));
    return {
      id,
      position: new THREE.Vector3(s.x, CAR_CENTER_Y, s.z),
      velocity: new THREE.Vector3(),
      yaw: s.yaw,
      color: PAINT_PALETTE[s.color % PAINT_PALETTE.length],
      body,
      collider,
      mode: 'parked', // 'parked' | 'skid' | 'driven'
      alarm: 0,
      settled: 0,
      joltY: 0,
      joltVel: 0,
      joltPitch: 0,
      joltRoll: 0,
      wheelSpin: 0,
      steerAngle: 0,
      braking: false,
      impactCooldown: 0,
    };
  });
  if (bodyMesh.instanceColor) bodyMesh.instanceColor.needsUpdate = true;

  const colliderMap = new Map();
  for (const car of cars) if (car.collider) colliderMap.set(car.collider.handle, car);

  let activeCar = null;
  let lastPlayer = null;
  let savedPlayerGroups = null;
  let prePlayerPos = new THREE.Vector3();
  let prePlayerVel = new THREE.Vector3();
  let preCarVel = new THREE.Vector3();
  let hasPreStep = false;
  let renderTime = 0;

  const hasKey = code => {
    const ext = input?.keys || (typeof window !== 'undefined' ? window.__POZ__?.input?.keys : null);
    return Boolean(ext?.has(code) || heldKeys.has(code));
  };

  const setHeroHidden = hidden => {
    if (!scene) return;
    for (const child of scene.children) {
      if (child.name === 'HeroRoot') child.scale.setScalar(hidden ? 0.0001 : 1);
    }
  };

  function triggerAlarm(car, msg = 'У дворі завила сигналізація!') {
    const fresh = car.alarm <= 0.5;
    car.alarm = Math.max(car.alarm, 10.0);
    if (fresh) {
      audio.alarmPulse();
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
    if (!physics || !car.body || car === activeCar || car.impactCooldown > 0) return;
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

  function lockCarParked(car) {
    if (!physics || !car.body) return;
    car.mode = 'parked';
    car.braking = false;
    car.steerAngle = 0;
    car.velocity.set(0, 0, 0);
    car.position.y = CAR_CENTER_Y;
    const q = new THREE.Quaternion().setFromAxisAngle(up, car.yaw);
    car.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
    car.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
    car.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, false);
    car.body.setTranslation({ x: car.position.x, y: CAR_CENTER_Y, z: car.position.z }, false);
    car.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, false);
    car.collider.setFriction(0.65);
  }

  function nearestInteractiveCar(position) {
    if (!position) return null;
    let best = null, bestDist = 3.25;
    for (const car of cars) {
      if (Math.abs(position.y - (car.position.y + 0.45)) > 2.2) continue;
      const d = Math.hypot(position.x - car.position.x, position.z - car.position.z);
      if (d < bestDist) { best = car; bestDist = d; }
    }
    return best;
  }

  function enterCar(car, state) {
    if (!car || activeCar) return false;
    activeCar = car;
    car.alarm = 0;
    car.mode = 'driven';
    car.settled = 0;
    if (physics && car.body) {
      car.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
      car.body.setEnabledRotations(false, true, false, true);
      car.body.setLinearDamping(0.55);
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
    }
    const camInput = input || (typeof window !== 'undefined' ? window.__POZ__?.input : null);
    if (camInput) camInput.yaw = car.yaw;
    setHeroHidden(true);
    joltCar(car, 1.1, 0.02, 0.03);
    audio.chirp(true);
    onMessage('Завели мотор! WASD — їхати, Пробіл — ручник і сигнал, E — вийти.');
    return true;
  }

  function exitCar(stateOverride = null) {
    if (!activeCar) return false;
    const car = activeCar;
    activeCar = null;
    setHeroHidden(false);
    if (lastPlayer?.collider && savedPlayerGroups !== null) {
      if (lastPlayer.collider.isValid()) lastPlayer.collider.setCollisionGroups(savedPlayerGroups);
      savedPlayerGroups = null;
    }
    const c = Math.cos(car.yaw), s = Math.sin(car.yaw);
    const state = stateOverride || lastPlayer?.state;
    const halfH = state?.halfHeight || 1.05;
    let exitPos = new THREE.Vector3(car.position.x - c * 1.62, halfH + 0.08, car.position.z + s * 1.62);
    if (physics && lastPlayer?.collider) {
      const shape = new RAPIER.Capsule(Math.max(0.2, halfH - 0.35), 0.34);
      const rot = { x: 0, y: 0, z: 0, w: 1 };
      const candidates = [
        [-1.62, halfH + 0.08, 0.1],
        [1.62, halfH + 0.08, 0.1],
        [0, halfH + 0.08, -2.85],
        [0, CAR_ROOF_Y + halfH + 0.12, 0],
      ];
      for (const [lx, y, lz] of candidates) {
        const cand = { x: car.position.x + lx * c + lz * s, y, z: car.position.z - lx * s + lz * c };
        const blocked = world.intersectionWithShape(cand, rot, shape, undefined, undefined, lastPlayer.collider, lastPlayer.body);
        if (!blocked) { exitPos.set(cand.x, cand.y, cand.z); break; }
      }
    }
    lockCarParked(car);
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
    }
    audio.chirp(false);
    return true;
  }

  function beforeStep(dt, player) {
    if (!physics || !player?.body || !(dt > 0 && dt <= 0.05)) { hasPreStep = false; return; }
    lastPlayer = player;
    if (activeCar && (player.state.turret || player.state.knockbackImpulse)) {
      exitCar(player.state);
    }
    if (activeCar && activeCar.body) {
      if (savedPlayerGroups === null && player.collider) {
        savedPlayerGroups = player.collider.collisionGroups();
      }
      player.collider?.setCollisionGroups(0);
      player.state.anchor = null;

      const rot = activeCar.body.rotation();
      const euler = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(rot.x, rot.y, rot.z, rot.w), 'YXZ');
      activeCar.yaw = euler.y;
      const fwdX = Math.sin(activeCar.yaw), fwdZ = Math.cos(activeCar.yaw);
      const rightX = -Math.cos(activeCar.yaw), rightZ = Math.sin(activeCar.yaw);
      const curVel = activeCar.body.linvel();
      preCarVel.set(curVel.x, curVel.y, curVel.z);

      let fwdSpeed = curVel.x * fwdX + curVel.z * fwdZ;
      let latSpeed = curVel.x * rightX + curVel.z * rightZ;
      const accel = hasKey('KeyW') || hasKey('ArrowUp');
      const rev = hasKey('KeyS') || hasKey('ArrowDown');
      const left = hasKey('KeyA') || hasKey('ArrowLeft');
      const right = hasKey('KeyD') || hasKey('ArrowRight');
      const brake = hasKey('Space');

      if (brake && hornCooldown <= 0) {
        audio.horn();
        hornCooldown = 0.65;
      }

      activeCar.braking = brake || (rev && fwdSpeed > 0.5);
      if (brake) {
        const decel = 19 * dt;
        fwdSpeed = Math.abs(fwdSpeed) <= decel ? 0 : fwdSpeed - Math.sign(fwdSpeed) * decel;
      } else if (accel) {
        fwdSpeed = Math.min(23.5, fwdSpeed + (fwdSpeed < 0 ? 26 : 14.5) * dt);
      } else if (rev) {
        fwdSpeed = Math.max(-8.5, fwdSpeed - (fwdSpeed > 0 ? 26 : 11.0) * dt);
      } else {
        const drag = 4.6 * dt;
        fwdSpeed = Math.abs(fwdSpeed) <= drag ? 0 : fwdSpeed - Math.sign(fwdSpeed) * drag;
      }

      const grip = brake ? 2.6 : 11.5;
      latSpeed *= Math.exp(-dt * grip);

      const steerInput = (left ? 1 : 0) - (right ? 1 : 0);
      activeCar.steerAngle = THREE.MathUtils.lerp(activeCar.steerAngle, steerInput * 0.48, 1 - Math.exp(-dt * 12));
      const speedFactor = THREE.MathUtils.clamp(Math.abs(fwdSpeed) / 3.8, 0, 1);
      const dirSign = fwdSpeed >= -0.15 ? 1 : -1;
      const yawRate = steerInput * speedFactor * dirSign * (brake ? 2.95 : 2.25);

      const vx = fwdX * fwdSpeed + rightX * latSpeed;
      const vz = fwdZ * fwdSpeed + rightZ * latSpeed;
      const curPos = activeCar.body.translation();
      const vy = curPos.y <= CAR_CENTER_Y + 0.03 ? Math.max(0, curVel.y) : curVel.y;
      activeCar.body.setLinvel({ x: vx, y: vy, z: vz }, true);
      activeCar.body.setAngvel({ x: 0, y: yawRate, z: 0 }, true);
      hasPreStep = true;
      return;
    }

    const p = player.body.translation();
    const v = player.body.linvel();
    prePlayerPos.set(p.x, p.y, p.z);
    prePlayerVel.set(v.x, v.y, v.z);
    hasPreStep = true;
  }

  function afterStep(dt, player) {
    if (!physics || !player?.body) return;
    lastPlayer = player;
    hornCooldown = Math.max(0, hornCooldown - dt);
    toastCooldown = Math.max(0, toastCooldown - dt);

    // Sync dynamic/skidding cars.
    for (const car of cars) {
      car.impactCooldown = Math.max(0, car.impactCooldown - dt);
      if (!car.body || car.mode === 'parked') continue;
      const tr = car.body.translation();
      const rot = car.body.rotation();
      const lv = car.body.linvel();
      if (tr.y < CAR_CENTER_Y) {
        car.body.setTranslation({ x: tr.x, y: CAR_CENTER_Y, z: tr.z }, false);
        tr.y = CAR_CENTER_Y;
      }
      car.position.set(tr.x, tr.y, tr.z);
      car.velocity.set(lv.x, lv.y, lv.z);
      const euler = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(rot.x, rot.y, rot.z, rot.w), 'YXZ');
      car.yaw = euler.y;
      const fwdSpeed = lv.x * Math.sin(car.yaw) + lv.z * Math.cos(car.yaw);
      car.wheelSpin += (fwdSpeed / 0.32) * dt;
      if (car.mode === 'skid') {
        const spd = Math.hypot(lv.x, lv.z);
        car.settled = spd < 0.25 ? car.settled + dt : 0;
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
          if (other === activeCar || other.impactCooldown > 0) continue;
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
      st.heading = activeCar.yaw;
      st.grounded = true;
      st.mode = 'drive';
      st.anchor = null;
      st.candidateAnchor = null;
      st.rollProgress = null;
      st.landImpact = 0;
      if (st.actions) Object.keys(st.actions).forEach(k => { st.actions[k] = false; });
      setHeroHidden(true);

      const camInput = input || (typeof window !== 'undefined' ? window.__POZ__?.input : null);
      if (camInput && st.speed > 1.2) {
        const fwdDot = activeCar.velocity.x * Math.sin(activeCar.yaw) + activeCar.velocity.z * Math.cos(activeCar.yaw);
        const targetYaw = fwdDot >= -0.5 ? activeCar.yaw : activeCar.yaw + Math.PI;
        const diff = Math.atan2(Math.sin(targetYaw - camInput.yaw), Math.cos(targetYaw - camInput.yaw));
        camInput.yaw += diff * (1 - Math.exp(-dt * 3.2));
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
      if (onRoof && endVel.y > 14.5 && prePlayerVel.y <= 2.0) {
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

    cars.forEach((car, i) => {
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

      const alarmRock = car.alarm > 0 ? Math.sin(renderTime * 16 + i) * 0.016 : 0;
      const x = car.position.x, y = car.position.y + car.joltY, z = car.position.z;
      const yaw = car.yaw, pitch = car.joltPitch, roll = car.joltRoll + alarmRock;
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const at = (lx, ly, lz) => [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];

      dummy.position.set(x, y, z);
      dummy.rotation.set(pitch, yaw, roll, 'YXZ');
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      bodyMesh.setMatrixAt(i, dummy.matrix);

      const cabPos = at(0, 0.30, -0.14);
      dummy.position.set(cabPos[0], cabPos[1], cabPos[2]);
      dummy.updateMatrix();
      cabinMesh.setMatrixAt(i, dummy.matrix);

      for (let side = 0; side < 2; side++) {
        for (let end = 0; end < 2; end++) {
          const wx = (side ? 1 : -1) * 0.86;
          const wz = (end ? 1 : -1) * 1.24;
          const wp = at(wx, -0.31 - car.joltY * 0.7, wz);
          dummy.position.set(wp[0], Math.max(0.31, wp[1]), wp[2]);
          const steer = end === 1 ? car.steerAngle : 0;
          dummy.rotation.set(car.wheelSpin, yaw + steer, 0, 'YXZ');
          dummy.updateMatrix();
          wheelMesh.setMatrixAt(i * 4 + side * 2 + end, dummy.matrix);
        }
      }

      const isDriven = car === activeCar;
      const alarmFlash = car.alarm > 0 && blinkOn;
      const frontHex = alarmFlash ? '#ffae19' : isDriven ? '#fff6d6' : '#d6dde0';
      const rearHex = alarmFlash ? '#ffae19' : (isDriven && car.braking) ? '#ff2a1f' : isDriven ? '#b82620' : '#6e1d1b';
      for (let side = 0; side < 2; side++) {
        const lx = (side ? 1 : -1) * 0.62;
        const fp = at(lx, -0.02, 1.97);
        dummy.position.set(fp[0], fp[1], fp[2]);
        dummy.rotation.set(pitch, yaw, roll, 'YXZ');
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

    bodyMesh.instanceMatrix.needsUpdate = true;
    cabinMesh.instanceMatrix.needsUpdate = true;
    wheelMesh.instanceMatrix.needsUpdate = true;
    lightMesh.instanceMatrix.needsUpdate = true;
    if (lightMesh.instanceColor) lightMesh.instanceColor.needsUpdate = true;
  }

  function getInteraction(state) {
    if (state?.turret) return '';
    if (activeCar) return 'E — Вийти з машини · WASD їхати · Space ручник';
    return nearestInteractiveCar(state?.position) ? 'E — Сісти за кермо' : '';
  }

  function interact(state) {
    if (state?.turret) return false;
    if (activeCar) return exitCar(state);
    const car = nearestInteractiveCar(state?.position);
    return car ? enterCar(car, state) : false;
  }

  function resetPlayer() {
    hasPreStep = false;
    if (activeCar) exitCar();
  }

  function snapshot() {
    return cars.map(c => ({
      id: c.id,
      mode: c.mode,
      position: c.position.toArray(),
      yaw: c.yaw,
      alarm: c.alarm,
      joltY: c.joltY,
    }));
  }

  function metrics() {
    return {
      parkedCars: cars.length,
      carAlarms: cars.filter(c => c.alarm > 0).length,
      driving: Boolean(activeCar),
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
    [bodyMesh, cabinMesh, wheelMesh, lightMesh].forEach(m => {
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
    getInteraction,
    interact,
    resetPlayer,
    snapshot,
    metrics,
    dispose,
  };
}
