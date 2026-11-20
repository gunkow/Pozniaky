import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const STOP_TIME = 11;
const SPACING = 8.2;
const HEIGHT = 1.48;
const LENGTH = 3.8;
const UP = new THREE.Vector3(0, 1, 0);
const { clamp, damp, smoothstep } = THREE.MathUtils;

// The coordinates mark the boarding area beneath the cab.
export const TRAM_STOPS = [
  { name: 'NOVUS', x: 35, z: -67, heading: 0.8 },
  { name: 'Пляж Жандарка', x: -226, z: -72, heading: -1.2 },
  { name: 'Школа №111', x: -591, z: -320, heading: -1.1 },
];

function createCar(index, materials) {
  const car = new THREE.Group();
  car.name = index === 0 ? 'Трамвай-Змій · кабіна' : 'Трамвай-Змій · вагон';
  const parts = new Map();
  function add(geometry, material) {
    if (!parts.has(material)) parts.set(material, []);
    parts.get(material).push(geometry);
  }
  function box(w, h, l, x, y, z, material) {
    add(new THREE.BoxGeometry(w, h, l).translate(x, y, z), material);
  }
  function bar(a, b, radius, material) {
    const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b);
    const delta = to.clone().sub(from);
    const q = new THREE.Quaternion().setFromUnitVectors(UP, delta.clone().normalize());
    add(new THREE.CylinderGeometry(radius, radius, delta.length(), 6)
      .applyQuaternion(q).translate(...from.lerp(to, 0.5)), material);
  }
  const { red, cream, black, glass, mint, warm } = materials;
  const outline = new THREE.Shape();
  const corners = [[-1.62, -3.4], [-1.62, 3.05], [-1.2, LENGTH], [1.2, LENGTH], [1.62, 3.05],
    [1.62, -3.4], [1.29, -LENGTH], [-1.29, -LENGTH]];
  corners.forEach(([x, z], i) => outline[i === 0 ? 'moveTo' : 'lineTo'](x, -z));
  outline.closePath();
  const shell = (y, depth, material) => add(new THREE.ExtrudeGeometry(outline, {
    depth, bevelEnabled: false,
  }).rotateX(-Math.PI / 2).translate(0, y, 0), material);
  shell(-1.12, 0.85, red);
  shell(-0.27, 1.44, cream);
  shell(1.17, 0.31, red);
  box(2.65, 0.27, 6.9, 0, -1.25, 0, black);
  for (const x of [-1, 1]) {
    box(.035, .08, 6.4, x * 1.63, -.49, -.16, mint);
    for (const z of [-2.65, -1.36, -.07]) {
      box(.04, 1.01, 1.19, x * 1.63, .49, z, black);
      box(.032, .89, 1.07, x * 1.65, .49, z, glass);
    }
    box(.06, 2.16, 1.62, x * 1.63, .03, 1.91, black);
    for (const z of [1.52, 2.30]) {
      box(.04, 2.02, .71, x * 1.67, .03, z, cream);
      box(.03, 1.09, .51, x * 1.69, .40, z, glass);
    }
    for (const z of [-2.4, 2.15]) {
      add(new THREE.CylinderGeometry(.42, .42, .24, 12).rotateZ(Math.PI / 2)
        .translate(x * 1.23, -1.43, z), black);
    }
    box(.36, .22, .07, x * .81, -.64, LENGTH, index === 0 ? warm : mint);
    box(.22, .18, .08, x * .92, -.65, -LENGTH, red);
  }
  box(2.37, .98, .062, 0, .56, LENGTH, black);
  for (const x of [-.58, .58]) box(1.07, .85, .065, x, .56, LENGTH + .025, glass);
  box(2.35, .12, .08, 0, .02, LENGTH, black);
  box(1.43, .30, .075, 0, 1.12, LENGTH, black);
  box(1.1, .16, .06, 0, -.49, -LENGTH, mint);
  if (index === 0) {
    box(1.27, .16, 1.2, 0, HEIGHT + .08, -.85, black);
    for (const x of [-.47, .47]) {
      const base = [x, 1.62, -.77], rear = [x, 2.37, -1.64];
      const top = [x, 3.25, -.70], front = [x, 2.37, .12];
      bar(base, rear, .055, black); bar(rear, top, .046, mint);
      bar(top, front, .046, mint); bar(front, base, .055, black);
    }
    bar([-1.1, 3.25, -.70], [1.1, 3.25, -.70], .06, mint);
    box(.45, .32, .14, 0, -.48, LENGTH, warm);
  }
  for (const [material, geometries] of parts) {
    // Extrusion and primitive geometry have different index layouts.
    const flat = geometries.map(g => g.index ? g.toNonIndexed() : g);
    car.add(new THREE.Mesh(mergeGeometries(flat), material));
    new Set([...geometries, ...flat]).forEach(g => g.dispose());
  }
  return car;
}

export function createSkyTram({ scene, world, RAPIER, destructibles, cruiseY = 124, stops = TRAM_STOPS }) {
  const group = new THREE.Group();
  group.name = 'Трамвай-Змій';
  scene.add(group);
  const standard = (color, emissive = 0) => new THREE.MeshStandardMaterial({
    color, emissive, roughness: .46, metalness: .2,
  });
  const materials = {
    red: standard(0xa33043, 0x26060c), cream: standard(0xe8cca0), black: standard(0x252535),
    glass: standard(0x24474f, 0x31585d),
    mint: new THREE.MeshBasicMaterial({ color: 0x9affdc }),
    warm: new THREE.MeshBasicMaterial({ color: 0xffe2a7 }),
  };
  materials.glass.name = 'TramWindows';
  const cars = Array.from({ length: 3 }, (_, index) => {
    const mesh = createCar(index, materials);
    group.add(mesh);
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    const collider = world.createCollider(RAPIER.ColliderDesc.cuboid(1.62, HEIGHT, LENGTH).setFriction(.6), body);
    return { mesh, body, collider, anchor: new THREE.Vector3() };
  });
  const anchors = new Map(cars.map(car => [car.collider.handle, car]));
  const couplingGeo = new THREE.CylinderGeometry(.55, .55, 1, 8);
  const couplings = cars.slice(1).map(() => {
    const mesh = new THREE.Mesh(couplingGeo, materials.black);
    group.add(mesh);
    return mesh;
  });
  const markerGeo = new THREE.RingGeometry(2.25, 2.48, 24);
  markerGeo.rotateX(-Math.PI / 2);
  const markers = stops.map(stop => {
    const mesh = new THREE.Mesh(markerGeo, materials.mint);
    mesh.position.set(stop.x, .065, stop.z);
    scene.add(mesh);
    return mesh;
  });
  const cab = cars[0].mesh;
  const headlight = new THREE.SpotLight(0xffdbad, 160, 36, .35, .62);
  headlight.position.set(0, -.46, LENGTH + .13);
  headlight.target.position.set(0, -6, 22);
  cab.add(headlight, headlight.target);
  const arcGeo = new THREE.BufferGeometry();
  const arcPoints = new THREE.BufferAttribute(new Float32Array(21), 3).setUsage(THREE.DynamicDrawUsage);
  arcGeo.setAttribute('position', arcPoints);
  const arcMat = new THREE.LineBasicMaterial({ color: 0xbbffef });
  const arc = new THREE.Line(arcGeo, arcMat);
  arc.frustumCulled = false;
  cab.add(arc);
  let sparkClock = 0;

  const position = cab.position;
  const velocity = new THREE.Vector3();
  const seat = new THREE.Vector3();
  const pantograph = new THREE.Vector3();
  const trail = [];
  const start = new THREE.Vector3(), next = new THREE.Vector3(), tangent = new THREE.Vector3();
  const front = new THREE.Vector3(), rear = new THREE.Vector3(), sweep = new THREE.Vector3();
  const probe = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const hull = new RAPIER.Cuboid(1.65, HEIGHT + .12, LENGTH + .05);
  const solid = RAPIER.QueryFilterFlags.ONLY_FIXED | RAPIER.QueryFilterFlags.EXCLUDE_SENSORS;
  let phase, stopIndex, dwell, heading, pitch, bank, speed, verticalSpeed, route, routeDistance, routeLength;
  let wasPiloted;
  const angleDelta = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
  const forward = (yaw, distance) => new THREE.Vector3(Math.sin(yaw) * distance, 0, Math.cos(yaw) * distance);

  function sample(distance, out, nose = position) {
    out.copy(nose);
    for (let i = trail.length - 1; i >= 0; i--) {
      const point = trail[i];
      const segment = out.distanceTo(point);
      if (segment >= distance && segment > 1e-6) return out.lerp(point, distance / segment);
      distance -= segment;
      out.copy(point);
    }
    return out;
  }

  function applyPose(instant = false) {
    cab.rotation.set(pitch, heading, bank, 'YXZ');
    cars.forEach(({ mesh, body, anchor }, i) => {
      if (i) {
        const offset = i * SPACING;
        sample(offset, mesh.position);
        sample(offset - 2.6, front).sub(sample(offset + 2.6, rear));
        mesh.rotation.set(-Math.atan2(front.y, Math.hypot(front.x, front.z)), Math.atan2(front.x, front.z), bank * (1 - i * .24), 'YXZ');
        const coupling = couplings[i - 1];
        front.set(0, -.76, -LENGTH).applyQuaternion(cars[i - 1].mesh.quaternion).add(cars[i - 1].mesh.position);
        rear.set(0, -.76, LENGTH).applyQuaternion(mesh.quaternion).add(mesh.position);
        tangent.subVectors(front, rear);
        coupling.scale.y = Math.max(.05, tangent.length() + .18);
        coupling.position.copy(front).lerp(rear, .5);
        coupling.quaternion.setFromUnitVectors(UP, tangent.normalize());
      }
      anchor.set(0, HEIGHT + .14, i ? 0 : 1.9).applyQuaternion(mesh.quaternion).add(mesh.position);
      if (instant) {
        body.setTranslation(mesh.position, true);
        body.setRotation(mesh.quaternion, true);
      }
      body.setNextKinematicTranslation(mesh.position);
      body.setNextKinematicRotation(mesh.quaternion);
    });
    seat.copy(cars[0].anchor);
    pantograph.set(0, 3.32, -.70).applyQuaternion(cab.quaternion).add(position);
  }

  function reset() {
    stopIndex = 0;
    phase = 'sleep';
    dwell = speed = verticalSpeed = pitch = bank = 0;
    wasPiloted = false;
    const stop = stops[0];
    heading = stop.heading;
    position.set(stop.x, cruiseY, stop.z);
    velocity.set(0, 0, 0);
    trail.length = 0;
    trail.push(position.clone().add(forward(heading, -SPACING * 3)));
    group.visible = false;
    markers.forEach(marker => { marker.visible = false; });
    applyPose(true);
    cars.forEach(car => car.body.setEnabled(false));
    world.propagateModifiedBodyPositionsToColliders();
  }

  function remember() {
    if (position.distanceToSquared(trail.at(-1)) < .45 ** 2) return;
    trail.push(position.clone());
    if (trail.length > 100) trail.shift();
  }

  function startRoute() {
    const stop = stops[stopIndex];
    const end = new THREE.Vector3(stop.x, cruiseY, stop.z);
    const approach = end.clone().add(forward(stop.heading, -50));
    const departure = position.clone().add(forward(heading, 26));
    const side = new THREE.Vector3(end.z - position.z, 0, position.x - end.x).normalize();
    const midA = departure.clone().lerp(approach, .32).addScaledVector(side, 38);
    const midB = departure.clone().lerp(approach, .68).addScaledVector(side, -32);
    midA.y += 9;
    midB.y += 6;
    route = new THREE.CatmullRomCurve3([
      position.clone(), departure, midA, midB, approach, end.clone().add(forward(stop.heading, -26)), end,
    ]);
    routeLength = route.getLength();
    routeDistance = 0;
    phase = 'flying';
  }

  function pilot(dt, input) {
    const keys = input.keys;
    const buttons = input.buttons;
    const brake = keys.has('KeyS');
    const boost = !brake && buttons?.has(0);
    const thrust = !brake && (boost || keys.has('KeyW'));
    const manualTurn = Number(keys.has('KeyA')) - Number(keys.has('KeyD'));
    const manualClimb = Number(keys.has('Space')) - Number(keys.has('KeyC'));
    const freeLook = !!buttons?.has(2);
    if (manualTurn) input.yaw = (input.yaw || 0) + manualTurn * 1.35 * dt;

    const targetYaw = freeLook ? heading : (input.yaw ?? heading);
    const yawDiff = angleDelta(heading, targetYaw);
    const turnRate = clamp(yawDiff * 3.4, -2.1, 2.1);
    const yaw = heading + turnRate * dt;

    const targetSpeed = brake ? 0 : thrust ? 42 : 8;
    const speedRate = brake ? 3.4 : thrust ? 2.3 : 1.1;
    const nextSpeed = boost ? Math.min(68, speed + 58 * dt) : damp(speed, targetSpeed, speedRate, dt);

    const cursorPitch = clamp(input.pitch ?? 0, -.78, .68);
    let climbAngle = manualClimb ? manualClimb * .58 : (freeLook ? 0 : cursorPitch);
    if (climbAngle < 0 && position.y < 4.5) {
      climbAngle *= smoothstep(position.y, 2.15, 4.5);
    }

    let targetVertical;
    if (thrust) {
      targetVertical = Math.sin(climbAngle) * nextSpeed;
    } else if (brake) {
      targetVertical = manualClimb ? manualClimb * 16 : 0;
    } else if (manualClimb) {
      targetVertical = manualClimb * 16;
    } else {
      const glideSink = -4.2 * smoothstep(position.y, 2.15, 5.5);
      const carry = climbAngle > 0 ? Math.sin(climbAngle) * Math.max(0, nextSpeed - 14) * .65 : Math.sin(climbAngle) * nextSpeed;
      targetVertical = carry + glideSink;
    }
    const nextVertical = damp(verticalSpeed, targetVertical, thrust ? 4.2 : 2.8, dt);
    const horizSpeed = thrust
      ? Math.cos(climbAngle) * nextSpeed
      : Math.cos(clamp(climbAngle, -.6, .6)) * nextSpeed;
    const nextPitch = damp(pitch, clamp(-Math.atan2(nextVertical, Math.max(8, horizSpeed)), -.62, .68), 5, dt);
    const nextBank = damp(bank, clamp(-turnRate * .24 * smoothstep(horizSpeed, 2, 16), -.38, .38), 5, dt);

    next.set(Math.sin(yaw) * horizSpeed * dt, nextVertical * dt, Math.cos(yaw) * horizSpeed * dt).add(position);
    next.y = clamp(next.y, 2.15, cruiseY + 85);
    remember();
    let scrub = 1;
    function clear(quat, lift = null) {
      return cars.every(({ mesh }, i) => {
        if (lift !== null) {
          probe.copy(mesh.position);
          probe.y += lift;
        } else if (i) sample(i * SPACING, probe, next);
        else probe.copy(next);
        sweep.subVectors(probe, mesh.position);
        const orientation = i ? mesh.quaternion : quat;
        let hit;
        do {
          hit = world.castShape(mesh.position, orientation, sweep, hull, .06, 1, false, solid);
          if (!destructibles) break;
          scrub = Math.min(scrub, destructibles.checkVehicleShapeSweep(hull, mesh.position, orientation,
            sweep, dt, hit));
        } while (hit && !hit.collider.isValid());
        return !hit;
      });
    }
    rotation.setFromEuler(euler.set(nextPitch, yaw, nextBank));
    if (clear(rotation)) {
      speed = nextSpeed * scrub;
      pitch = nextPitch;
      bank = nextBank;
      heading = yaw;
    } else {
      // Keep steering and climbing available when the forward sweep hits a facade.
      next.x = position.x;
      next.z = position.z;
      rotation.setFromEuler(euler.set(pitch, yaw, bank));
      speed = 0;
      let nextHeading = yaw;
      if (!clear(rotation, next.y - position.y)) {
        rotation.setFromEuler(euler.set(pitch, heading, bank));
        nextHeading = heading;
        if (!clear(rotation, next.y - position.y)) {
          next.y = position.y;
          if (!clear(rotation, 0)) return;
        }
      }
      heading = nextHeading;
      const dy = next.y - position.y;
      trail.forEach(point => { point.y += dy; });
    }
    verticalSpeed = (next.y - position.y) / dt;
    position.copy(next);
  }

  function step(dt, rider, input, awake) {
    if (phase === 'sleep') {
      if (!awake) return;
      phase = 'arriving';
      group.visible = true;
      cars.forEach(car => car.body.setEnabled(true));
    }
    markers.forEach((marker, i) => { marker.visible = i === stopIndex && phase === 'docked' && !rider; });
    sparkClock += dt;
    arc.visible = Math.sin(sparkClock * 18) > .59;
    if (arc.visible) {
      for (let i = 0; i < arcPoints.count; i++) {
        const t = i / (arcPoints.count - 1);
        arcPoints.setXYZ(i, .5 + t * .98, 3.25 + Math.sin(t * 23 + sparkClock * 71) * t * .34, -.70 + Math.sin(t * 19 - sparkClock * 45) * t * .27);
      }
      arcPoints.needsUpdate = true;
    }
    start.copy(position);
    if (rider) {
      phase = 'piloted';
      pilot(dt, input);
    } else {
      if (wasPiloted) {
        if (dwell > 0) stopIndex = (stopIndex + 1) % stops.length;
        dwell = 0;
        phase = 'climbing';
      }
      if (phase === 'docked') {
        dwell -= dt;
        if (dwell <= 0) {
          if (awake) stopIndex = (stopIndex + 1) % stops.length;
          phase = 'climbing';
        }
      } else if (phase === 'flying') {
        const remaining = routeLength - routeDistance;
        speed = Math.min(32, speed + 13 * dt, 1 + Math.sqrt(18 * remaining));
        routeDistance = Math.min(routeLength, routeDistance + speed * dt);
        const u = routeDistance / routeLength;
        remember();
        route.getPointAt(u, position);
        route.getTangentAt(u, tangent);
        const yaw = Math.atan2(tangent.x, tangent.z);
        bank = damp(bank, clamp(-angleDelta(heading, yaw) * 16, -.30, .30), 4, dt);
        heading = yaw;
        pitch = -Math.asin(clamp(tangent.y, -.6, .6));
        if (routeDistance >= routeLength) {
          phase = 'arriving';
          speed = 0;
          heading = stops[stopIndex].heading;
        }
      } else {
        const target = phase === 'climbing' ? Math.max(cruiseY, position.y) : 3.05;
        const distance = target - position.y;
        const targetSpeed = Math.sign(distance) * Math.min(24, Math.sqrt(32 * Math.abs(distance)));
        verticalSpeed = damp(verticalSpeed, targetSpeed, 4, dt);
        const dy = Math.abs(distance) < .05 || verticalSpeed * dt * Math.sign(distance) > Math.abs(distance)
          ? distance : verticalSpeed * dt;
        position.y += dy;
        // Raise or lower the complete train above a stop so every carriage docks level.
        trail.forEach(point => { point.y += dy; });
        pitch = damp(pitch, 0, 4, dt);
        bank = damp(bank, 0, 4, dt);
        speed = damp(speed, 0, 3, dt);
        if (Math.abs(target - position.y) < 1e-5) {
          verticalSpeed = 0;
          if (phase === 'arriving') {
            phase = 'docked';
            dwell = STOP_TIME;
          } else if (awake) startRoute();
          else reset();
        }
      }
    }
    wasPiloted = !!rider;
    if (phase !== 'sleep') {
      velocity.subVectors(position, start).multiplyScalar(1 / dt);
      applyPose();
    }
  }

  function canBoard(state) {
    if (!group.visible || state.turret || state.pneumatic || state.grabbed || state.milking ||
        state.knockbackImpulse || state.ragdoll || ['drive', 'dragged', 'fall', 'knockback'].includes(state.mode)) return false;
    const p = state.position;
    if (phase === 'docked' && state.grounded) {
      return Math.hypot(p.x - position.x, p.z - position.z) < 6.3 && p.y < 3 + state.halfHeight;
    }
    return p.y >= position.y - .4 && p.distanceTo(seat) < 5.5 + state.halfHeight;
  }

  reset();
  return {
    group, anchors, position, velocity, seat, pantograph, stops, canBoard, step, reset,
    get heading() { return heading; },
    get phase() { return phase; },
    get stop() { return stops[stopIndex]; },
    dispose() {
      group.removeFromParent();
      markers.forEach(marker => marker.removeFromParent());
      markerGeo.dispose();
      couplingGeo.dispose();
      arcGeo.dispose();
      arcMat.dispose();
      for (const car of cars) {
        world.removeRigidBody(car.body);
        car.mesh.children.filter(child => child.isMesh).forEach(mesh => mesh.geometry.dispose());
      }
      Object.values(materials).forEach(mat => mat.dispose());
    },
  };
}
