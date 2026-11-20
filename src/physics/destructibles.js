import * as THREE from 'three';

const CELL_SIZE = 12;
const MAX_ACTIVE_DEBRIS_GROUPS = 32;
const MAX_PARTICLES = 240;
const DEBRIS_LIFETIME = 9.5;
const DEBRIS_SINK_TIME = 1.6;
const GRAVITY = -22;
const DEBRIS_GROUPS = 0x00040001; // collides with world/cars (bit 0), never trips player
const PLAYER_CONTACT_MARGIN = 0.05;
const stationary = { x: 0, y: 0, z: 0 };
const upright = { x: 0, y: 0, z: 0, w: 1 };

const BREAK_SPEED = {
  litterbin: 2.3,
  planter: 3.8,
  bench: 4.2,
  fence: 4.6,
  lamp: 5.8,
  tree: 7.6,
};

const CAR_SCRUB = {
  litterbin: 0.98,
  planter: 0.92,
  bench: 0.89,
  fence: 0.93,
  lamp: 0.83,
  tree: 0.74,
};

const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpM = new THREE.Matrix4();
const tmpDummy = new THREE.Object3D();
const tmpColor = new THREE.Color();

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function cellKey(cx, cz) {
  return `${cx},${cz}`;
}

export function createDestructibles({ scene, world, RAPIER, onSound = null } = {}) {
  const physics = !!(world && RAPIER);
  const root = new THREE.Group();
  root.name = 'Destructible debris';
  scene?.add(root);

  let soundHandler = typeof onSound === 'function' ? onSound : null;
  let disposed = false;
  let hitCount = 0;
  let soundCooldown = 0;

  // Deterministic-friendly PRNG for crisp scatter patterns.
  let seed = 918273;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const randRange = (a, b) => a + (b - a) * rand();

  const props = [];
  const byCollider = new Map();
  const grid = new Map();
  const activeGroups = [];
  const staticStumps = [];

  // Shared unit geometries and cached materials for dynamic debris pieces.
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const unitCyl = new THREE.CylinderGeometry(0.84, 1, 1, 6);
  const unitOrb = new THREE.IcosahedronGeometry(1, 0);
  const unitRing = new THREE.TorusGeometry(0.45, 0.06, 6, 12);
  unitRing.rotateX(Math.PI / 2);
  const sharedGeos = [unitBox, unitCyl, unitOrb, unitRing];
  const matCache = new Map();

  function getMat(hex, roughness = 0.84, metalness = 0.08) {
    const key = `${hex}|${roughness}|${metalness}`;
    let m = matCache.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: hex, roughness, metalness });
      matCache.set(key, m);
    }
    return m;
  }

  // Lightweight pooled visual particles (leaves, blossoms, splinters, sparks).
  const particleGeo = new THREE.BoxGeometry(1, 1, 1);
  const particleMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.78 });
  const particleMesh = new THREE.InstancedMesh(particleGeo, particleMat, MAX_PARTICLES);
  particleMesh.name = 'Destructible particles';
  particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  particleMesh.frustumCulled = false;
  particleMesh.setColorAt(0, tmpColor.set('#ffffff'));
  particleMesh.count = 0;
  particleMesh.visible = false;
  root.add(particleMesh);

  const particles = Array.from({ length: MAX_PARTICLES }, () => ({
    active: false,
    x: 0, y: 0, z: 0,
    vx: 0, vy: 0, vz: 0,
    rx: 0, ry: 0, rz: 0,
    vrx: 0, vry: 0, vrz: 0,
    sx: 0.1, sy: 0.1, sz: 0.1,
    age: 0, life: 1,
    flutter: 0,
    color: '#ffffff',
  }));
  let particleCursor = 0;

  function emitParticles(x, y, z, dirX, dirZ, count, palette, sizeRange = [0.06, 0.16], speedRange = [2.5, 9], flutter = 0) {
    const len = Math.hypot(dirX, dirZ) || 1;
    const ux = dirX / len, uz = dirZ / len;
    for (let i = 0; i < count; i++) {
      const p = particles[particleCursor];
      particleCursor = (particleCursor + 1) % MAX_PARTICLES;
      const spread = randRange(-1.35, 1.35);
      const spd = randRange(speedRange[0], speedRange[1]);
      const px = ux * Math.cos(spread) - uz * Math.sin(spread);
      const pz = ux * Math.sin(spread) + uz * Math.cos(spread);
      p.active = true;
      p.x = x + randRange(-0.35, 0.35);
      p.y = y + randRange(-0.25, 0.45);
      p.z = z + randRange(-0.35, 0.35);
      p.vx = px * spd + randRange(-1.2, 1.2);
      p.vy = randRange(2.2, 8.5);
      p.vz = pz * spd + randRange(-1.2, 1.2);
      p.rx = randRange(0, 6.28);
      p.ry = randRange(0, 6.28);
      p.rz = randRange(0, 6.28);
      p.vrx = randRange(-12, 12);
      p.vry = randRange(-12, 12);
      p.vrz = randRange(-12, 12);
      const s = randRange(sizeRange[0], sizeRange[1]);
      p.sx = s * randRange(0.7, 1.5);
      p.sy = s * (flutter > 0 ? 0.35 : randRange(0.6, 1.3));
      p.sz = s * randRange(0.7, 1.5);
      p.age = 0;
      p.life = randRange(1.2, 2.8);
      p.flutter = flutter;
      p.color = palette[i % palette.length];
    }
  }

  function indexProp(prop) {
    const minCx = Math.floor((prop.x - prop.radius - 1) / CELL_SIZE);
    const maxCx = Math.floor((prop.x + prop.radius + 1) / CELL_SIZE);
    const minCz = Math.floor((prop.z - prop.radius - 1) / CELL_SIZE);
    const maxCz = Math.floor((prop.z + prop.radius + 1) / CELL_SIZE);
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const k = cellKey(cx, cz);
        let list = grid.get(k);
        if (!list) { list = []; grid.set(k, list); }
        list.push(prop);
      }
    }
  }

  function registerProp(spec) {
    if (disposed) return null;
    const prop = {
      id: spec.id ?? props.length,
      kind: spec.kind,
      x: spec.x,
      y: spec.y ?? 0,
      z: spec.z,
      yaw: spec.yaw ?? 0,
      hx: spec.hx ?? spec.radius ?? 0.5,
      hy: spec.hy ?? 1.0,
      hz: spec.hz ?? spec.radius ?? 0.5,
      radius: spec.radius ?? Math.hypot(spec.hx ?? 0.5, spec.hz ?? 0.5),
      scale: spec.scale ?? 1,
      height: spec.height ?? (spec.hy ? spec.hy * 2 : 1.5),
      length: spec.length ?? (spec.hz ? spec.hz * 2 : 2.5),
      postColor: spec.postColor || '#232b30',
      wireColor: spec.wireColor || '#364147',
      meshStyle: spec.meshStyle ?? false,
      collider: spec.collider || null,
      colliders: spec.colliders || (spec.collider ? [spec.collider] : []),
      onHide: spec.onHide || null,
      broken: false,
      shakeCooldown: 0,
    };
    props.push(prop);
    for (const c of prop.colliders) {
      if (c && Number.isFinite(c.handle)) byCollider.set(c.handle, prop);
    }
    indexProp(prop);
    return prop;
  }

  function registerTree({ id, x, z, scale = 1, rotation = 0, collider = null, onHide = null }) {
    return registerProp({
      id,
      kind: 'tree',
      x,
      y: 2 * scale,
      z,
      yaw: rotation,
      radius: 0.56 * scale,
      hx: 0.48 * scale,
      hy: 2.2 * scale,
      hz: 0.48 * scale,
      scale,
      height: 4 * scale,
      collider,
      onHide,
    });
  }

  function registerFenceBay({ id, x, z, yaw, length, height, postColor, wireColor, meshStyle = false, collider = null, onHide = null }) {
    const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
    const halfLen = length * 0.5;
    const radius = Math.max(0.45, halfLen + 0.15);
    return registerProp({
      id,
      kind: 'fence',
      x,
      y: height * 0.5,
      z,
      yaw,
      hx: 0.16,
      hy: height * 0.5,
      hz: halfLen,
      radius,
      length,
      height,
      postColor,
      wireColor,
      meshStyle,
      collider,
      onHide,
      // Precomputed world-space AABB hint for fast broadphase
      _wx: 0.16 * c + halfLen * s,
      _wz: 0.16 * s + halfLen * c,
    });
  }

  function queryBox(minX, maxX, minZ, maxZ) {
    const c0x = Math.floor(minX / CELL_SIZE);
    const c1x = Math.floor(maxX / CELL_SIZE);
    const c0z = Math.floor(minZ / CELL_SIZE);
    const c1z = Math.floor(maxZ / CELL_SIZE);
    const out = [];
    const seen = new Set();
    for (let cx = c0x; cx <= c1x; cx++) {
      for (let cz = c0z; cz <= c1z; cz++) {
        const list = grid.get(cellKey(cx, cz));
        if (!list) continue;
        for (const p of list) {
          if (!p.broken && !seen.has(p)) {
            seen.add(p);
            out.push(p);
          }
        }
      }
    }
    return out;
  }

  function removePropColliders(prop) {
    if (!physics) return;
    for (const c of prop.colliders) {
      if (!c) continue;
      byCollider.delete(c.handle);
      if (c.isValid?.() ?? world.getCollider(c.handle)) {
        world.removeCollider(c, true);
      }
    }
    prop.colliders.length = 0;
    prop.collider = null;
  }

  function recycleGroup(group) {
    if (!group) return;
    if (physics) {
      for (const j of group.joints) {
        if (j?.joint) {
          try { world.removeImpulseJoint(j.joint, true); } catch {}
        }
      }
      for (const piece of group.pieces) {
        if (piece.body) {
          try { world.removeRigidBody(piece.body); } catch {}
          piece.body = null;
          piece.collider = null;
        }
      }
    }
    for (const piece of group.pieces) {
      piece.mesh?.removeFromParent();
    }
    group.joints.length = 0;
    group.pieces.length = 0;
  }

  function trimPool() {
    while (activeGroups.length >= MAX_ACTIVE_DEBRIS_GROUPS) {
      const oldest = activeGroups.shift();
      recycleGroup(oldest);
    }
  }

  function addPiece(group, {
    geo = unitBox,
    scale = [0.2, 0.2, 0.2],
    color = '#80694e',
    roughness = 0.85,
    metalness = 0.08,
    pos = [0, 1, 0],
    quat = null,
    mass = 5,
    shape = 'box',
    halfExtents = null,
    vel = [0, 2, 0],
    angvel = [0, 0, 0],
    grace = 0.12,
    ccd = false,
    linearDamping = 0.32,
    angularDamping = 0.55,
    restitution = 0.18,
    children = null,
  }) {
    let mesh;
    if (children?.length) {
      mesh = new THREE.Group();
      const main = new THREE.Mesh(geo, getMat(color, roughness, metalness));
      main.scale.set(scale[0], scale[1], scale[2]);
      main.castShadow = true;
      main.receiveShadow = true;
      mesh.add(main);
      for (const ch of children) {
        const sub = new THREE.Mesh(ch.geo || unitBox, getMat(ch.color || color, ch.roughness ?? roughness, ch.metalness ?? metalness));
        sub.scale.set(...(ch.scale || [1, 1, 1]));
        if (ch.pos) sub.position.set(...ch.pos);
        if (ch.rot) sub.rotation.set(...ch.rot);
        sub.castShadow = true;
        sub.receiveShadow = true;
        mesh.add(sub);
      }
    } else {
      mesh = new THREE.Mesh(geo, getMat(color, roughness, metalness));
      mesh.scale.set(scale[0], scale[1], scale[2]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }

    const q = quat || new THREE.Quaternion();
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.quaternion.copy(q);
    root.add(mesh);

    let body = null, collider = null;
    if (physics) {
      const rbDesc = RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(pos[0], pos[1], pos[2])
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
        .setLinearDamping(linearDamping)
        .setAngularDamping(angularDamping)
        .setCcdEnabled(ccd);
      body = world.createRigidBody(rbDesc);
      const hx = (halfExtents?.[0] ?? scale[0] * 0.5);
      const hy = (halfExtents?.[1] ?? scale[1] * 0.5);
      const hz = (halfExtents?.[2] ?? scale[2] * 0.5);
      let colDesc;
      if (shape === 'cylinder') {
        colDesc = RAPIER.ColliderDesc.cylinder(Math.max(0.04, hy), Math.max(0.04, hx));
      } else if (shape === 'ball') {
        colDesc = RAPIER.ColliderDesc.ball(Math.max(0.05, hx));
      } else {
        colDesc = RAPIER.ColliderDesc.cuboid(Math.max(0.03, hx), Math.max(0.03, hy), Math.max(0.03, hz));
      }
      colDesc.setMass(mass).setFriction(0.74).setRestitution(restitution).setCollisionGroups(DEBRIS_GROUPS);
      if (grace > 0) colDesc.setSensor(true);
      collider = world.createCollider(colDesc, body);
      body.setLinvel({ x: vel[0], y: vel[1], z: vel[2] }, true);
      body.setAngvel({ x: angvel[0], y: angvel[1], z: angvel[2] }, true);
    }

    const piece = {
      mesh,
      body,
      collider,
      grace,
      halfH: (halfExtents?.[1] ?? scale[1] * 0.5),
      baseScaleY: 1,
    };
    group.pieces.push(piece);
    return piece;
  }

  function addBreakableJoint(group, pieceA, anchorA, pieceB, anchorB, {
    type = 'spherical',
    axis = { x: 1, y: 0, z: 0 },
    limits = null,
    breakDist = 0.85,
  } = {}) {
    if (!physics || !pieceA?.body || !pieceB?.body) return null;
    const data = type === 'revolute'
      ? RAPIER.JointData.revolute(anchorA, anchorB, axis)
      : RAPIER.JointData.spherical(anchorA, anchorB);
    const joint = world.createImpulseJoint(data, pieceA.body, pieceB.body, true);
    joint.setContactsEnabled(false);
    if (type === 'revolute' && limits) {
      joint.setLimits(limits[0], limits[1]);
    }
    const rec = {
      joint,
      pieceA,
      pieceB,
      anchorA: new THREE.Vector3(anchorA.x, anchorA.y, anchorA.z),
      anchorB: new THREE.Vector3(anchorB.x, anchorB.y, anchorB.z),
      breakDist,
      broken: false,
    };
    group.joints.push(rec);
    return rec;
  }

  function spawnStaticStump(x, z, radius, height, color = '#6e5a47') {
    const mesh = new THREE.Mesh(unitCyl, getMat(color, 0.92, 0.02));
    mesh.scale.set(radius, height, radius);
    mesh.position.set(x, height * 0.5, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
    staticStumps.push({ mesh, age: 0 });
    while (staticStumps.length > 24) {
      const old = staticStumps.shift();
      old.mesh.removeFromParent();
    }
  }

  function shatterProp(prop, hitDirX, hitDirZ, hitSpeed, grace = 0.12) {
    if (disposed || prop.broken) return null;
    prop.broken = true;
    hitCount++;

    removePropColliders(prop);
    prop.onHide?.();

    const len = Math.hypot(hitDirX, hitDirZ) || 1;
    const ux = hitDirX / len;
    const uz = hitDirZ / len;
    const rx = -uz, rz = ux; // perpendicular horizontal
    const spd = clamp(hitSpeed, 4, 28);
    const power = clamp(spd / 12, 0.45, 2.2);

    if (soundCooldown <= 0 && soundHandler) {
      soundHandler(prop.kind, power);
      soundCooldown = 0.06;
    }

    trimPool();
    const group = {
      kind: prop.kind,
      age: 0,
      lifetime: DEBRIS_LIFETIME,
      pieces: [],
      joints: [],
    };
    activeGroups.push(group);

    const launchVel = (fwdScale, sideSpread, upMin, upMax) => {
      const side = randRange(-sideSpread, sideSpread);
      const fwd = spd * fwdScale * randRange(0.75, 1.25);
      return [
        ux * fwd + rx * side,
        randRange(upMin, upMax) + power * 1.4,
        uz * fwd + rz * side,
      ];
    };
    const spinVec = (mag) => [randRange(-mag, mag), randRange(-mag, mag), randRange(-mag, mag)];

    if (prop.kind === 'tree') {
      const s = prop.scale;
      spawnStaticStump(prop.x, prop.z, 0.34 * s, 0.55 * s, '#6d5846');
      emitParticles(
        prop.x, 5.8 * s, prop.z, ux, uz, 26,
        ['#3b6739', '#507d40', '#6d944e', '#81a557', '#f2eee3', '#e9b7bd'],
        [0.10, 0.22], [3.0, 10.5], 1.4,
      );

      // Lower-to-mid falling trunk (ragdoll root)
      const trunkH = 2.6 * s;
      const trunk = addPiece(group, {
        geo: unitCyl,
        scale: [0.30 * s, trunkH, 0.30 * s],
        color: '#786552',
        roughness: 0.92,
        pos: [prop.x, 0.6 * s + trunkH * 0.5, prop.z],
        mass: 30,
        shape: 'cylinder',
        halfExtents: [0.28 * s, trunkH * 0.5, 0.28 * s],
        vel: launchVel(0.55, 2.2, 2.6, 4.2),
        // Tip top of trunk violently away from the impact!
        angvel: [uz * 4.5 * power + randRange(-1, 1), randRange(-1.5, 1.5), -ux * 4.5 * power + randRange(-1, 1)],
        grace,
        ccd: true,
      });

      // Upper crown hub hinged onto top of trunk (flexes and whips like a spine!)
      const crownHub = addPiece(group, {
        geo: unitOrb,
        scale: [1.35 * s, 1.25 * s, 1.35 * s],
        color: '#537342',
        roughness: 0.9,
        pos: [prop.x, 4.6 * s, prop.z],
        mass: 12,
        shape: 'ball',
        halfExtents: [1.05 * s, 1.05 * s, 1.05 * s],
        vel: launchVel(0.72, 3.0, 3.2, 5.2),
        angvel: spinVec(4.5),
        grace,
      });

      const hardSnap = spd >= 15.5;
      if (!hardSnap) {
        addBreakableJoint(
          group,
          trunk, { x: 0, y: trunkH * 0.5, z: 0 },
          crownHub, { x: 0, y: -1.4 * s, z: 0 },
          { type: 'spherical', breakDist: 1.05 * s },
        );
      }

      // 3-4 articulated branch + foliage limbs connected via spherical ragdoll joints
      const branchCount = 4;
      for (let b = 0; b < branchCount; b++) {
        const ang = prop.yaw + (b * Math.PI) / 2;
        const bx = Math.sin(ang), bz = Math.cos(ang);
        const branchLen = 1.9 * s;
        const bQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.45, ang, 0, 'YXZ'));
        const limb = addPiece(group, {
          geo: unitCyl,
          scale: [0.14 * s, branchLen, 0.14 * s],
          color: '#786552',
          pos: [prop.x + bx * 1.05 * s, 5.3 * s, prop.z + bz * 1.05 * s],
          quat: bQuat,
          mass: 4.5,
          shape: 'box',
          halfExtents: [0.55 * s, branchLen * 0.45, 0.55 * s],
          vel: launchVel(0.75 + (b % 2) * 0.18, 4.5, 3.4, 6.4),
          angvel: spinVec(7.5),
          grace,
          children: [
            {
              geo: unitOrb,
              scale: [1.2 * s, 1.0 * s, 1.2 * s],
              color: b % 2 === 0 ? '#537342' : '#4a6b3b',
              pos: [0, branchLen * 0.42, 0],
            },
          ],
        });
        if (!hardSnap || b % 2 === 0) {
          addBreakableJoint(
            group,
            crownHub, { x: bx * 0.65 * s, y: 0.3 * s, z: bz * 0.65 * s },
            limb, { x: 0, y: -branchLen * 0.4, z: 0 },
            { type: 'spherical', breakDist: 0.95 * s },
          );
        }
      }
    } else if (prop.kind === 'fence') {
      const len = prop.length;
      const h = prop.height;
      const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), prop.yaw);
      const fx = Math.sin(prop.yaw), fz = Math.cos(prop.yaw);
      const postCol = prop.postColor || '#232b30';
      const wireCol = prop.wireColor || '#364147';
      const hardHit = spd >= 10.5;

      emitParticles(
        prop.x, h * 0.5, prop.z, ux, uz, 12,
        [postCol, wireCol, '#a4aaa1'],
        [0.05, 0.11], [3, 9], 0,
      );

      // Left & right posts
      const postA = addPiece(group, {
        geo: unitBox,
        scale: [0.08, h, 0.08],
        color: postCol,
        metalness: 0.35,
        pos: [prop.x - fx * (len * 0.45), h * 0.5 + 0.08, prop.z - fz * (len * 0.45)],
        quat: qYaw,
        mass: 5.5,
        vel: launchVel(0.68, 3.8, 2.5, 5.2),
        angvel: spinVec(8.5),
        grace,
        ccd: true,
      });
      addPiece(group, {
        geo: unitBox,
        scale: [0.08, h, 0.08],
        color: postCol,
        metalness: 0.35,
        pos: [prop.x + fx * (len * 0.45), h * 0.5 + 0.08, prop.z + fz * (len * 0.45)],
        quat: qYaw,
        mass: 5.5,
        vel: launchVel(0.75, 4.2, 2.8, 5.8),
        angvel: spinVec(9.5),
        grace,
      });

      // Top & bottom rails
      const topRail = addPiece(group, {
        geo: unitBox,
        scale: [0.06, 0.06, len * 0.92],
        color: postCol,
        metalness: 0.35,
        pos: [prop.x, h - 0.08, prop.z],
        quat: qYaw,
        mass: 3.5,
        vel: launchVel(0.88, 4.8, 3.6, 7.2),
        angvel: spinVec(11),
        grace,
      });
      addPiece(group, {
        geo: unitBox,
        scale: [0.06, 0.06, len * 0.92],
        color: postCol,
        metalness: 0.35,
        pos: [prop.x, 0.24, prop.z],
        quat: qYaw,
        mass: 3.5,
        vel: launchVel(0.72, 3.5, 2.4, 4.8),
        angvel: spinVec(9),
        grace,
      });

      // On medium hits, link one post to the top rail with a breakable ragdoll joint so the frame whips together!
      if (!hardHit) {
        addBreakableJoint(
          group,
          postA, { x: 0, y: h * 0.42, z: 0 },
          topRail, { x: 0, y: 0, z: -len * 0.42 },
          { type: 'spherical', breakDist: 0.65 },
        );
      }

      // 3-4 individual flying pickets / mesh slats
      const slatCount = clamp(Math.round(len / 0.72), 2, 4);
      for (let k = 0; k < slatCount; k++) {
        const t = ((k + 0.5) / slatCount - 0.5) * len * 0.8;
        addPiece(group, {
          geo: unitBox,
          scale: [0.03, h * 0.78, 0.08],
          color: wireCol,
          metalness: 0.25,
          pos: [prop.x + fx * t, h * 0.52, prop.z + fz * t],
          quat: qYaw,
          mass: 1.5,
          vel: launchVel(0.95, 6.2, 3.8, 8.6),
          angvel: spinVec(13.5),
          grace,
        });
      }

      // Domino reaction on adjacent fence bays for violent hits!
      if (spd >= 9.5) {
        const neighbors = queryBox(prop.x - 3.6, prop.x + 3.6, prop.z - 3.6, prop.z + 3.6);
        for (const nb of neighbors) {
          if (nb !== prop && !nb.broken && nb.kind === 'fence') {
            if (Math.hypot(nb.x - prop.x, nb.z - prop.z) <= 3.35) {
              shatterProp(nb, ux, uz, spd * 0.68, grace);
            }
          }
        }
      }
    } else if (prop.kind === 'lamp') {
      spawnStaticStump(prop.x, prop.z, 0.14, 0.34, '#3a4240');
      emitParticles(
        prop.x, 4.6, prop.z, ux, uz, 14,
        ['#ffe082', '#ffae19', '#f2e6bd', '#8b9499'],
        [0.05, 0.10], [3, 10], 0,
      );

      const poleH = 4.2;
      const pole = addPiece(group, {
        geo: unitCyl,
        scale: [0.09, poleH, 0.09],
        color: '#515a58',
        metalness: 0.45,
        roughness: 0.55,
        pos: [prop.x, 0.45 + poleH * 0.5, prop.z],
        mass: 18,
        shape: 'cylinder',
        halfExtents: [0.09, poleH * 0.5, 0.09],
        vel: launchVel(0.62, 2.0, 2.4, 4.0),
        angvel: [uz * 5.2 * power, randRange(-1.5, 1.5), -ux * 5.2 * power],
        grace,
        ccd: true,
      });

      const lampQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), prop.yaw);
      const head = addPiece(group, {
        geo: unitBox,
        scale: [0.55, 0.16, 0.28],
        color: '#515a58',
        metalness: 0.45,
        pos: [prop.x + Math.cos(prop.yaw) * 0.45, 4.78, prop.z - Math.sin(prop.yaw) * 0.45],
        quat: lampQuat,
        mass: 3.5,
        vel: launchVel(0.92, 4.5, 4.0, 7.5),
        angvel: spinVec(10),
        grace,
        children: [
          { geo: unitBox, scale: [0.42, 0.04, 0.20], color: '#f2e6bd', pos: [0, -0.09, 0] },
        ],
      });

      addBreakableJoint(
        group,
        pole, { x: 0, y: poleH * 0.5, z: 0 },
        head, { x: -0.45, y: 0, z: 0 },
        { type: 'spherical', breakDist: 0.55 },
      );
    } else if (prop.kind === 'bench') {
      const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), prop.yaw);
      const cx = Math.cos(prop.yaw), sx = Math.sin(prop.yaw);
      emitParticles(
        prop.x, 0.55, prop.z, ux, uz, 12,
        ['#80694e', '#9b8162', '#424b49'],
        [0.05, 0.11], [3, 9], 0,
      );
      for (const side of [-0.62, 0.62]) {
        addPiece(group, {
          geo: unitBox,
          scale: [0.10, 0.46, 0.46],
          color: '#424b49',
          metalness: 0.4,
          pos: [prop.x + cx * side, 0.30, prop.z - sx * side],
          quat: qYaw,
          mass: 5.5,
          vel: launchVel(0.75, 4.2, 2.8, 5.6),
          angvel: spinVec(9),
          grace,
        });
      }
      for (let k = 0; k < 3; k++) {
        addPiece(group, {
          geo: unitBox,
          scale: [1.68, 0.07, 0.16],
          color: '#80694e',
          pos: [prop.x, 0.48 + k * 0.15, prop.z + (k - 1) * 0.14],
          quat: qYaw,
          mass: 2.2,
          vel: launchVel(0.92, 5.5, 3.6, 8.2),
          angvel: spinVec(12.5),
          grace,
        });
      }
    } else if (prop.kind === 'litterbin') {
      emitParticles(
        prop.x, 0.55, prop.z, ux, uz, 10,
        ['#59635b', '#a4aaa1', '#dcd6c4', '#3876a8'],
        [0.05, 0.10], [4, 11], 0.4,
      );
      addPiece(group, {
        geo: unitCyl,
        scale: [0.22, 0.72, 0.22],
        color: '#59635b',
        metalness: 0.28,
        pos: [prop.x, 0.46, prop.z],
        mass: 4,
        shape: 'cylinder',
        halfExtents: [0.20, 0.36, 0.20],
        vel: launchVel(1.05, 4.5, 4.2, 8.5),
        angvel: spinVec(13),
        grace,
      });
      addPiece(group, {
        geo: unitRing,
        scale: [0.42, 0.42, 0.42],
        color: '#a4aaa1',
        metalness: 0.45,
        pos: [prop.x, 0.82, prop.z],
        mass: 1.2,
        shape: 'ball',
        halfExtents: [0.18, 0.18, 0.18],
        vel: launchVel(1.15, 6.2, 5.0, 10.5),
        angvel: spinVec(15),
        grace,
      });
    } else if (prop.kind === 'planter') {
      emitParticles(
        prop.x, 0.48, prop.z, ux, uz, 14,
        ['#9c8371', '#514638', '#567a45', '#719254'],
        [0.07, 0.14], [3.2, 9.5], 0.6,
      );
      for (const s of [-1, 1]) {
        addPiece(group, {
          geo: unitBox,
          scale: [0.78, 0.46, 0.14],
          color: '#9c8371',
          pos: [prop.x + rx * s * 0.28, 0.32, prop.z + rz * s * 0.28],
          mass: 7,
          vel: launchVel(0.75, 4.5, 2.5, 5.2),
          angvel: spinVec(8),
          grace,
        });
      }
      for (let k = 0; k < 3; k++) {
        addPiece(group, {
          geo: unitOrb,
          scale: [0.26, 0.32, 0.26],
          color: k % 2 === 0 ? '#567a45' : '#719254',
          pos: [prop.x + randRange(-0.2, 0.2), 0.72, prop.z + randRange(-0.2, 0.2)],
          mass: 2.0,
          shape: 'ball',
          halfExtents: [0.24, 0.24, 0.24],
          vel: launchVel(0.95, 5.2, 3.8, 7.6),
          angvel: spinVec(11),
          grace,
        });
      }
    }

    return group;
  }

  function shakeTree(prop, dirX, dirZ) {
    if (prop.shakeCooldown > 0 || prop.broken) return;
    prop.shakeCooldown = 0.65;
    emitParticles(
      prop.x, 5.5 * prop.scale, prop.z, dirX, dirZ, 8,
      ['#507d40', '#6d944e', '#f2eee3', '#e9b7bd'],
      [0.09, 0.18], [1.5, 4.5], 1.6,
    );
  }

  function checkCarSweeps(carList, dt = 1 / 60) {
    if (disposed || !carList?.length) return [];
    const results = [];
    for (const item of carList) {
      const car = item.car || item;
      const body = car.body;
      const lv = body ? body.linvel() : car.velocity;
      const pos = body ? body.translation() : car.position;
      const speed = Math.hypot(lv.x, lv.z);
      if (speed < 2.0) continue;

      const yaw = car.yaw ?? 0;
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const halfW = item.halfW ?? 0.90;
      const halfL = item.halfL ?? 1.98;
      // Project slightly ahead of the car so static prop colliders shatter BEFORE world.step()!
      const lookAhead = clamp(speed * dt * 1.45, 0.15, 0.75);
      const nx = pos.x + (lv.x / speed) * lookAhead;
      const nz = pos.z + (lv.z / speed) * lookAhead;
      const reach = Math.hypot(halfW, halfL) + 0.65;
      const candidates = queryBox(nx - reach, nx + reach, nz - reach, nz + reach);

      let brokeAny = false;
      let minScrub = 1;
      for (const prop of candidates) {
        if (prop.broken) continue;
        if (Math.abs(pos.y - prop.y) > prop.hy + 1.6) continue;

        // Check prop center + endpoints (for fence bays) against car OBB.
        const testPts = prop.kind === 'fence'
          ? [
            [prop.x, prop.z],
            [prop.x + Math.sin(prop.yaw) * prop.hz * 0.7, prop.z + Math.cos(prop.yaw) * prop.hz * 0.7],
            [prop.x - Math.sin(prop.yaw) * prop.hz * 0.7, prop.z - Math.cos(prop.yaw) * prop.hz * 0.7],
          ]
          : [[prop.x, prop.z]];

        const pad = prop.kind === 'fence' ? 0.25 : Math.min(prop.hx, prop.hz) + 0.16;
        let hit = false;
        for (const [tx, tz] of testPts) {
          const dx = tx - nx, dz = tz - nz;
          const lx = dx * c - dz * s;
          const lz = dx * s + dz * c;
          if (Math.abs(lx) <= halfW + pad && Math.abs(lz) <= halfL + pad) {
            hit = true;
            break;
          }
        }
        if (!hit) continue;

        const threshold = BREAK_SPEED[prop.kind] ?? 5.0;
        if (speed >= threshold) {
          shatterProp(prop, lv.x, lv.z, speed, 0.12);
          brokeAny = true;
          minScrub = Math.min(minScrub, CAR_SCRUB[prop.kind] ?? 0.9);
        } else if (prop.kind === 'tree') {
          shakeTree(prop, lv.x, lv.z);
        }
      }

      if (brokeAny && body) {
        body.setLinvel({ x: lv.x * minScrub, y: lv.y, z: lv.z * minScrub }, true);
        results.push({ car, scrub: minScrub, speed });
      }
    }
    return results;
  }

  function checkVehicleShapeSweep(shape, position, rotation, movement, dt, obstacle) {
    const speed = movement.length() / dt;
    if (disposed || speed < 2) return 1;
    const maxToi = obstacle?.time_of_impact ?? 1;
    const blockingProp = obstacle && byCollider.get(obstacle.collider.handle);
    const { x, y, z } = shape.halfExtents;
    const reach = Math.hypot(x, y, z) + PLAYER_CONTACT_MARGIN;
    const endX = position.x + movement.x * maxToi;
    const endZ = position.z + movement.z * maxToi;
    const candidates = queryBox(Math.min(position.x, endX) - reach, Math.max(position.x, endX) + reach,
      Math.min(position.z, endZ) - reach, Math.max(position.z, endZ) + reach);
    let scrub = 1;
    for (const prop of candidates) {
      if (prop.broken || speed < (BREAK_SPEED[prop.kind] ?? 5)) continue;
      const hit = prop === blockingProp || (!prop.colliders.length && shape.castShape(position, rotation, movement,
          prop.impactShape ??= new RAPIER.Cuboid(prop.hx, prop.hy, prop.hz), prop,
          { x: 0, y: Math.sin(prop.yaw / 2), z: 0, w: Math.cos(prop.yaw / 2) }, stationary, .06, maxToi, false));
      if (!hit) continue;
      shatterProp(prop, movement.x || prop.x - position.x, movement.z || prop.z - position.z, speed);
      scrub = Math.min(scrub, CAR_SCRUB[prop.kind] ?? .9);
    }
    return scrub;
  }

  function checkPlayerImpact(player, dt = 0) {
    if (disposed || !physics || !player?.state || !player?.body) return 0;
    const st = player.state;
    if (st.mode === 'drive') return 0;
    const s = st.scale || 1;
    const lv = player.velocity || player.body.linvel();
    const speed = Math.hypot(lv.x, lv.y * 0.45, lv.z);
    const onFoot = st.mode === 'ground';
    const canWalkThroughTrees = onFoot && st.milkedCount >= 2 && Math.hypot(lv.x, lv.z) > 0.1 * s;
    const giantCrush = s >= 2.2;
    const heavyImpact = giantCrush || speed >= 5.2 / Math.min(2.6, Math.sqrt(s));
    if (!heavyImpact && !canWalkThroughTrees) return 0;

    const p = player.body.translation();
    const radius = 0.35 * s;
    const shape = player.collider?.shape ?? new RAPIER.Capsule((st.halfHeight || 1.05 * s) - radius, radius);
    const rotation = player.collider?.rotation() ?? upright;
    const reach = shape.radius + PLAYER_CONTACT_MARGIN;
    const isSlam = st.knockbackPhase === 'fly' || st.character === 'boxer';
    const powerMult = (isSlam ? 1.45 : 1.0) * Math.pow(s, 0.75);
    const endX = p.x + lv.x * dt, endZ = p.z + lv.z * dt;
    const candidates = queryBox(
      Math.min(p.x, endX) - reach, Math.max(p.x, endX) + reach,
      Math.min(p.z, endZ) - reach, Math.max(p.z, endZ) + reach,
    );
    let broken = 0;

    for (const prop of candidates) {
      if (prop.broken) continue;
      const tree = prop.kind === 'tree';
      if (!heavyImpact && !tree) continue;
      const collider = prop.collider?.isValid() ? prop.collider : null;
      const propShape = collider?.shape ?? (prop.impactShape ??= new RAPIER.Cuboid(prop.hx, prop.hy, prop.hz));
      const propPos = collider?.translation() ?? prop;
      const propRot = collider?.rotation() ?? { x: 0, y: Math.sin(prop.yaw / 2), z: 0, w: Math.cos(prop.yaw / 2) };
      const touching = shape.contactShape(p, rotation, propShape, propPos, propRot, PLAYER_CONTACT_MARGIN);
      if (!touching && !(dt > 0 && shape.castShape(p, rotation, lv, propShape, propPos, propRot, stationary, PLAYER_CONTACT_MARGIN, dt, true))) continue;

      const effSpeed = Math.max(speed * powerMult, giantCrush ? 10 * Math.sqrt(s) : 0);
      const threshold = (BREAK_SPEED[prop.kind] ?? 5.0) * 1.15;
      const walkingTreeHit = tree && canWalkThroughTrees;
      const canBreakOnImpact = (!tree || (!onFoot && s >= 1.4)) && effSpeed >= threshold;
      if (walkingTreeHit || canBreakOnImpact) {
        shatterProp(prop, lv.x || (prop.x - p.x), lv.z || (prop.z - p.z), walkingTreeHit ? Math.max(effSpeed, threshold) : effSpeed, 0.10);
        broken++;
      } else if (tree) {
        shakeTree(prop, lv.x || (prop.x - p.x), lv.z || (prop.z - p.z));
      }
    }
    return broken;
  }

  function applyBlast(pos, radius = 11, strength = 18) {
    if (disposed || !pos) return 0;
    const candidates = queryBox(pos.x - radius, pos.x + radius, pos.z - radius, pos.z + radius);
    let broken = 0;
    for (const prop of candidates) {
      if (prop.broken) continue;
      const dx = prop.x - pos.x;
      const dz = prop.z - pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > radius) continue;
      if (Math.abs((pos.y ?? 0) - prop.y) > radius + prop.hy) continue;
      const falloff = clamp(1 - dist / Math.max(1, radius), 0.3, 1.0);
      const dirX = dist > 0.1 ? dx / dist : 1;
      const dirZ = dist > 0.1 ? dz / dist : 0;
      shatterProp(prop, dirX, dirZ, strength * falloff, 0.04);
      broken++;
    }
    return broken;
  }

  function step(dt) {
    if (disposed || !(dt > 0)) return;
    soundCooldown = Math.max(0, soundCooldown - dt);

    for (const prop of props) {
      if (prop.shakeCooldown > 0) prop.shakeCooldown = Math.max(0, prop.shakeCooldown - dt);
    }

    // 1. Update dynamic ragdoll/debris pieces, check joint breaking, and expire old groups.
    for (let gi = activeGroups.length - 1; gi >= 0; gi--) {
      const g = activeGroups[gi];
      g.age += dt;

      if (physics) {
        // Check breakable joints for excessive stretch / ground slam whip.
        for (let ji = g.joints.length - 1; ji >= 0; ji--) {
          const j = g.joints[ji];
          if (j.broken || !j.pieceA?.body || !j.pieceB?.body) continue;
          const tA = j.pieceA.body.translation();
          const rA = j.pieceA.body.rotation();
          tmpQ.set(rA.x, rA.y, rA.z, rA.w);
          tmpV.copy(j.anchorA).applyQuaternion(tmpQ).add(tA);

          const tB = j.pieceB.body.translation();
          const rB = j.pieceB.body.rotation();
          tmpQ.set(rB.x, rB.y, rB.z, rB.w);
          tmpV2.copy(j.anchorB).applyQuaternion(tmpQ).add(tB);

          if (tmpV.distanceTo(tmpV2) > j.breakDist) {
            j.broken = true;
            try { world.removeImpulseJoint(j.joint, true); } catch {}
            g.joints.splice(ji, 1);
            if (g.kind === 'tree') {
              emitParticles(
                tmpV2.x, Math.max(0.4, tmpV2.y), tmpV2.z,
                randRange(-1, 1), randRange(-1, 1), 8,
                ['#507d40', '#6d944e', '#786552'],
                [0.08, 0.16], [1.5, 4.5], 1.2,
              );
            }
          }
        }

        for (const piece of g.pieces) {
          if (!piece.body) continue;
          if (piece.grace > 0) {
            piece.grace -= dt;
            if (piece.grace <= 0 && piece.collider?.isValid?.()) {
              piece.collider.setSensor(false);
            }
          }
          const tr = piece.body.translation();
          const rot = piece.body.rotation();
          const sinkFrac = g.age > g.lifetime - DEBRIS_SINK_TIME
            ? clamp((g.age - (g.lifetime - DEBRIS_SINK_TIME)) / DEBRIS_SINK_TIME, 0, 1)
            : 0;
          piece.mesh.position.set(tr.x, tr.y - sinkFrac * 1.4, tr.z);
          piece.mesh.quaternion.set(rot.x, rot.y, rot.z, rot.w);
        }
      }

      if (g.age >= g.lifetime) {
        activeGroups.splice(gi, 1);
        recycleGroup(g);
      }
    }

    // 2. Age static stumps gently after a while so too many never clutter.
    for (let si = staticStumps.length - 1; si >= 0; si--) {
      staticStumps[si].age += dt;
    }

    // 3. Step visual-only particles (ballistic + leaf flutter).
    let activeCount = 0;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = particles[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) { p.active = false; continue; }

      const gScale = p.flutter > 0 ? 0.34 : 1.0;
      p.vy += GRAVITY * gScale * dt;
      if (p.flutter > 0) {
        p.vx += Math.sin(p.age * 9 + i) * p.flutter * dt;
        p.vz += Math.cos(p.age * 7 + i) * p.flutter * dt;
        p.vx *= Math.exp(-dt * 1.8);
        p.vz *= Math.exp(-dt * 1.8);
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y <= 0.04) {
        p.y = 0.04;
        p.vy = -p.vy * 0.25;
        p.vx *= 0.6;
        p.vz *= 0.6;
      }
      p.rx += p.vrx * dt;
      p.ry += p.vry * dt;
      p.rz += p.vrz * dt;

      const fade = p.age > p.life * 0.7 ? clamp(1 - (p.age - p.life * 0.7) / (p.life * 0.3), 0, 1) : 1;
      tmpDummy.position.set(p.x, p.y, p.z);
      tmpDummy.rotation.set(p.rx, p.ry, p.rz);
      tmpDummy.scale.set(p.sx * fade, p.sy * fade, p.sz * fade);
      tmpDummy.updateMatrix();
      particleMesh.setMatrixAt(activeCount, tmpDummy.matrix);
      particleMesh.setColorAt(activeCount, tmpColor.set(p.color));
      activeCount++;
    }
    particleMesh.count = activeCount;
    particleMesh.visible = activeCount > 0;
    if (activeCount > 0) {
      particleMesh.instanceMatrix.needsUpdate = true;
      if (particleMesh.instanceColor) particleMesh.instanceColor.needsUpdate = true;
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    while (activeGroups.length) {
      recycleGroup(activeGroups.pop());
    }
    for (const s of staticStumps) s.mesh.removeFromParent();
    staticStumps.length = 0;
    for (const prop of props) removePropColliders(prop);
    props.length = 0;
    byCollider.clear();
    grid.clear();
    root.removeFromParent();
    sharedGeos.forEach(g => g.dispose());
    particleGeo.dispose();
    particleMat.dispose();
    for (const m of matCache.values()) m.dispose();
    matCache.clear();
  }

  return {
    registerProp,
    registerTree,
    registerFenceBay,
    checkCarSweeps,
    checkVehicleShapeSweep,
    checkPlayerImpact,
    applyBlast,
    shatterProp,
    step,
    setSoundHandler(fn) { soundHandler = typeof fn === 'function' ? fn : null; },
    metrics: () => ({
      totalProps: props.length,
      brokenProps: hitCount,
      activeDebrisGroups: activeGroups.length,
      activeParticles: particleMesh.count,
    }),
    byCollider,
    props,
    dispose,
  };
}
