import * as THREE from 'three';
import { groundClear, inRing, segmentDistance } from './routes.js';
import { createDeerRig } from './deer-model.js';

const ZHANDARKA_ID = 'relation/21084337/0';
const IDENTITY_ROT = { x: 0, y: 0, z: 0, w: 1 };
const WALK_SPEED = 1.45;
const STALK_CLOSE_SPEED = 3.2;
const STALK_FAR_SPEED = 9.2;
const CATCH_UP_SPEED = 60;
const FLEE_SPEED = 11.8;
const DEER_CLEAR_RADIUS = 0.95;
const STEER_BALL_RADIUS = 0.72;
const SAFE_MIN_DIST = 14.0;
const SAFE_TARGET_DIST = 17.5;
const SAFE_MAX_DIST = 22.0;
const FLEE_STOP_DIST = 19.5;
const MILK_REACH = 4.0;
const MILK_DURATION = 2.35;
const MILK_COOLDOWN = 4.5;
const MAX_TRACK_RANGE = 1800;

const STEER_ANGLES = [
  0, 0.35, -0.35, 0.7, -0.7, 1.08, -1.08, 1.48, -1.48, 1.92, -1.92, 2.4, -2.4, Math.PI,
];

const MILK_LINES = [
  'Оленя подоєно! Свіже позняківське молоко прямо з-під Жандарки.',
  'Здобич дня: кухоль дикого оленячого молока! Олень ображено чмихнув.',
  'Олень не втік — і поділився ще порцією молока!',
];

function approxArea(points = []) {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, z1] = points[i];
    const [x2, z2] = points[(i + 1) % points.length];
    sum += x1 * z2 - x2 * z1;
  }
  return Math.abs(sum) * 0.5;
}

function selectTargetLake(waterAreas = [], spawn = null) {
  const valid = (waterAreas || []).filter((w) => w?.points?.length >= 3);
  if (!valid.length) return null;
  const zhandarka = valid.find((w) => w.id === ZHANDARKA_ID);
  if (zhandarka) return zhandarka;
  if (spawn) {
    return valid
      .map((w) => ({
        w,
        area: approxArea(w.points),
        dist: Math.min(...w.points.map(([x, z]) => Math.hypot(x - spawn.x, z - spawn.z))),
      }))
      .sort((a, b) => a.dist - b.dist || b.area - a.area)[0].w;
  }
  return valid.sort((a, b) => approxArea(b.points) - approxArea(a.points))[0];
}

function segmentClear({ a, b, obstacles, roads, margin = 2.0, world = null, RAPIER = null, queryShape = null, queryFlags = 0 }) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const steps = Math.max(2, Math.ceil(len / 3));
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    if (!groundClear(p, obstacles, margin)) return false;
    if ((roads || []).some((r) =>
      (r.points || []).slice(1).some((q, i) => segmentDistance(p, r.points[i], q) < (r.width || 7) / 2 + 2.2),
    )) return false;
  }
  if (world && RAPIER && queryShape) {
    const hit = world.castShape(
      { x: a[0], y: 1.2, z: a[1] },
      IDENTITY_ROT,
      { x: b[0] - a[0], y: 0, z: b[1] - a[1] },
      queryShape,
      0,
      1,
      true,
      queryFlags,
    );
    if (hit) return false;
  }
  return true;
}

export function buildLakesideDeerRoute({
  waterAreas = [],
  buildings = [],
  roads = [],
  spawn = null,
  world = null,
  RAPIER = null,
} = {}) {
  const lake = selectTargetLake(waterAreas, spawn);
  if (!lake) return null;

  const obstacles = [...(buildings || []), ...(waterAreas || [])];
  const ring = lake.points;
  const isZhandarka = lake.id === ZHANDARKA_ID;
  const queryShape = world && RAPIER ? new RAPIER.Ball(DEER_CLEAR_RADIUS) : null;
  const queryFlags = world && RAPIER
    ? RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC | RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC | RAPIER.QueryFilterFlags.EXCLUDE_SENSORS
    : 0;

  const pointClear = (p, margin = 2.2) => {
    if (!groundClear(p, obstacles, margin)) return false;
    if ((roads || []).some((r) =>
      (r.points || []).slice(1).some((q, i) => segmentDistance(p, r.points[i], q) < (r.width || 7) / 2 + 2.2),
    )) return false;
    if (world && RAPIER && queryShape) {
      const hit = world.castShape(
        { x: p[0], y: 1.2, z: p[1] },
        IDENTITY_ROT,
        { x: 0.01, y: 0, z: 0 },
        queryShape,
        0,
        1,
        true,
        queryFlags,
      );
      if (hit) return false;
    }
    return true;
  };

  // Sample shoreline edges, subdividing long edges so waypoints follow curved banks smoothly.
  const sampled = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 1) continue;
    const nx = -dz / len;
    const nz = dx / len;
    const mid = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5];
    const sign = inRing([mid[0] + nx * 1.2, mid[1] + nz * 1.2], ring) ? -1 : 1;
    const outX = nx * sign;
    const outZ = nz * sign;

    const subCount = Math.max(1, Math.min(6, Math.round(len / 14)));
    for (let k = 0; k < subCount; k++) {
      const t = (k + 0.5) / subCount;
      const sx = a[0] + dx * t;
      const sz = a[1] + dz * t;
      if (isZhandarka && (sx < -145 || sx > -24 || sz < -425 || sz > -345)) continue;

      let chosen = null;
      for (const offset of [5.2, 7.6, 3.8, 10.2]) {
        const candidate = [sx + outX * offset, sz + outZ * offset];
        if (pointClear(candidate, 2.2)) {
          chosen = candidate;
          break;
        }
      }
      if (chosen) sampled.push(chosen);
    }

    // Round convex corners so segments between adjacent edges never cut across the corner vertex
    const c = ring[(i + 2) % ring.length];
    const ndx = c[0] - b[0];
    const ndz = c[1] - b[1];
    const nlen = Math.hypot(ndx, ndz);
    if (nlen >= 1) {
      const nnx = -ndz / nlen;
      const nnz = ndx / nlen;
      const nmid = [(b[0] + c[0]) * 0.5, (b[1] + c[1]) * 0.5];
      const nsign = inRing([nmid[0] + nnx * 1.2, nmid[1] + nnz * 1.2], ring) ? -1 : 1;
      const avgX = outX + nnx * nsign;
      const avgZ = outZ + nnz * nsign;
      const avgLen = Math.hypot(avgX, avgZ);
      if (avgLen > 0.2 && outX * (nnx * nsign) + outZ * (nnz * nsign) < 0.85) {
        const bx = avgX / avgLen;
        const bz = avgZ / avgLen;
        if (!isZhandarka || (b[0] >= -145 && b[0] <= -24 && b[1] >= -425 && b[1] <= -345)) {
          for (const offset of [5.4, 7.6, 4.0]) {
            const cornerPt = [b[0] + bx * offset, b[1] + bz * offset];
            if (pointClear(cornerPt, 2.2)) {
              sampled.push(cornerPt);
              break;
            }
          }
        }
      }
    }
  }

  if (sampled.length < 2) {
    queryShape?.free?.();
    return null;
  }

  // Group into contiguous obstacle-free runs and pick the best scenic stretch.
  const runs = [];
  let currentRun = [sampled[0]];
  for (let i = 1; i < sampled.length; i++) {
    const prev = currentRun[currentRun.length - 1];
    const next = sampled[i];
    const dist = Math.hypot(next[0] - prev[0], next[1] - prev[1]);
    if (
      dist <= 38
      && segmentClear({ a: prev, b: next, obstacles, roads, margin: 1.8, world, RAPIER, queryShape, queryFlags })
    ) {
      if (dist >= 3.5) currentRun.push(next);
    } else {
      runs.push(currentRun);
      currentRun = [next];
    }
  }
  runs.push(currentRun);

  // Merge wrap-around run for closed-lake loops
  if (runs.length > 1) {
    const first = runs[0][0];
    const last = runs[runs.length - 1][runs[runs.length - 1].length - 1];
    const wrapDist = Math.hypot(first[0] - last[0], first[1] - last[1]);
    if (
      wrapDist <= 38
      && segmentClear({ a: last, b: first, obstacles, roads, margin: 1.8, world, RAPIER, queryShape, queryFlags })
    ) {
      runs[0] = [...runs.pop(), ...runs[0]];
    }
  }

  const bestRun = runs.sort((a, b) => b.length - a.length)[0];
  if (!bestRun || bestRun.length < 2) {
    queryShape?.free?.();
    return null;
  }

  // Filter out points too close together for smoother steering
  const waypoints = [bestRun[0]];
  for (let i = 1; i < bestRun.length; i++) {
    const prev = waypoints[waypoints.length - 1];
    if (Math.hypot(bestRun[i][0] - prev[0], bestRun[i][1] - prev[1]) >= 4.5) {
      waypoints.push(bestRun[i]);
    }
  }
  if (waypoints.length < 2) waypoints.push(bestRun[bestRun.length - 1]);

  const first = waypoints[0];
  const last = waypoints[waypoints.length - 1];
  const canClose = waypoints.length >= 4
    && Math.hypot(first[0] - last[0], first[1] - last[1]) <= 36
    && segmentClear({ a: last, b: first, obstacles, roads, margin: 1.8, world, RAPIER, queryShape, queryFlags });

  queryShape?.free?.();

  return {
    lakeName: lake.name || (isZhandarka ? 'Жандарка' : 'Озеро'),
    waypoints,
    closed: canClose,
  };
}

function normalizeAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export function createDeer({ group, city, world = null, RAPIER = null, onMessage = () => {} }) {
  const route = buildLakesideDeerRoute({
    waterAreas: city?.waterAreas || [],
    buildings: city?.buildings || [],
    roads: city?.roads || [],
    spawn: city?.spawn || null,
    world,
    RAPIER,
  });

  if (!route || route.waypoints.length < 2) {
    return {
      count: 0,
      place: null,
      update() {},
      getInteraction: () => '',
      interact: () => false,
      resetPlayer() {},
      snapshot: () => null,
      metrics: () => ({ deer: 0, deerMode: 'none' }),
      dispose() {},
    };
  }

  const rig = createDeerRig();
  group.add(rig.root);

  const steerShape = world && RAPIER ? new RAPIER.Ball(STEER_BALL_RADIUS) : null;
  const steerFlags = world && RAPIER
    ? RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC | RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC | RAPIER.QueryFilterFlags.EXCLUDE_SENSORS
    : 0;

  const obstacleBoxes = [...(city?.buildings || []), ...(city?.waterAreas || [])]
    .map((o) => {
      const ring = o?.footprint || o?.points;
      if (!ring?.length) return null;
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const [x, z] of ring) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
      return { o, minX, maxX, minZ, maxZ };
    })
    .filter(Boolean);

  function nearbyObstacles(minX, maxX, minZ, maxZ) {
    const out = [];
    for (let i = 0; i < obstacleBoxes.length; i++) {
      const b = obstacleBoxes[i];
      if (b.maxX >= minX && b.minX <= maxX && b.maxZ >= minZ && b.minZ <= maxZ) {
        out.push(b.o);
      }
    }
    return out;
  }

  function isStepClear(x1, z1, x2, z2, margin = 1.35) {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) return true;
    const minX = Math.min(x1, x2) - margin - 1;
    const maxX = Math.max(x1, x2) + margin + 1;
    const minZ = Math.min(z1, z2) - margin - 1;
    const maxZ = Math.max(z1, z2) + margin + 1;
    const nearby = nearbyObstacles(minX, maxX, minZ, maxZ);
    if (nearby.length) {
      const steps = Math.max(2, Math.ceil(len / 2.0));
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        if (!groundClear([x1 + dx * t, z1 + dz * t], nearby, margin)) return false;
      }
    }
    if (world && RAPIER && steerShape) {
      const hit = world.castShape(
        { x: x1, y: 1.2, z: z1 },
        IDENTITY_ROT,
        { x: dx, y: 0, z: dz },
        steerShape,
        0,
        1,
        true,
        steerFlags,
      );
      if (hit) {
        const n = hit.normal1;
        if (hit.time_of_impact > 1e-4 || !n || (dx * n.x + dz * n.z) <= 0.01) {
          return false;
        }
      }
    }
    return true;
  }

  const waypoints = route.waypoints;
  let startIdx = Math.min(Math.floor(waypoints.length * 0.35), waypoints.length - 2);
  if (route.lakeName === 'Жандарка') {
    // Start on the open lakeside stretch visible right from the Hryhorenka 12 spawn.
    let bestScore = Infinity;
    for (let i = 0; i < waypoints.length - 1; i++) {
      const [wx, wz] = waypoints[i];
      const score = Math.hypot(wx - (-48), wz - (-356));
      if (score < bestScore) {
        bestScore = score;
        startIdx = i;
      }
    }
  }
  const startPt = waypoints[startIdx];
  const nextPt = waypoints[(startIdx + 1) % waypoints.length];
  const spawnPos = city?.spawn;
  const initHeading = spawnPos && Math.hypot(spawnPos.x - startPt[0], spawnPos.z - startPt[1]) < MAX_TRACK_RANGE
    ? Math.atan2(spawnPos.x - startPt[0], spawnPos.z - startPt[1])
    : Math.atan2(nextPt[0] - startPt[0], nextPt[1] - startPt[1]);

  const deer = {
    x: startPt[0],
    y: 0,
    z: startPt[1],
    heading: initHeading,
    speed: 0,
    mode: 'watch',
    waypointIdx: (startIdx + 1) % waypoints.length,
    direction: 1,
    phase: 0,
    time: 0,
    grazeTimer: 0,
    walkSinceGraze: 0,
    grazeAmount: 0,
    alertAmount: 0,
    milkAmount: 0,
    milkTimer: 0,
    milkingPlayer: null,
    milkCooldown: 0,
    postMilkFleeTimer: 0,
    milkedCount: 0,
    nodTimer: 0,
    lookYaw: 0,
    avoidSide: 1,
    avoidTimer: 0,
    msgIdx: 0,
  };

  const place = {
    kind: 'deer',
    label: 'Олень',
    point: [deer.x, deer.z],
  };

  function advanceTarget() {
    if (route.closed) {
      deer.waypointIdx = (deer.waypointIdx + deer.direction + waypoints.length) % waypoints.length;
    } else {
      const next = deer.waypointIdx + deer.direction;
      if (next >= waypoints.length || next < 0) {
        deer.direction *= -1;
        deer.waypointIdx = THREE.MathUtils.clamp(deer.waypointIdx + deer.direction, 0, waypoints.length - 1);
      } else {
        deer.waypointIdx = next;
      }
    }
  }

  function pickSteerHeading(desiredAngle, probeDist = 6.5) {
    if (isStepClear(deer.x, deer.z, deer.x + Math.sin(desiredAngle) * probeDist, deer.z + Math.cos(desiredAngle) * probeDist, 1.35)) {
      return desiredAngle;
    }
    for (const dist of [probeDist, Math.min(probeDist, 3.6), 1.6]) {
      let bestAngle = null;
      let bestScore = -Infinity;
      for (const offset of STEER_ANGLES) {
        const candidate = normalizeAngle(desiredAngle + offset);
        const tx = deer.x + Math.sin(candidate) * dist;
        const tz = deer.z + Math.cos(candidate) * dist;
        if (!isStepClear(deer.x, deer.z, tx, tz, 1.25)) continue;
        const alignDesired = Math.cos(candidate - desiredAngle);
        const alignHeading = Math.cos(candidate - deer.heading);
        const rel = normalizeAngle(candidate - desiredAngle);
        const sideBonus = deer.avoidTimer > 0 && Math.sign(rel || deer.avoidSide) === deer.avoidSide ? 0.35 : 0;
        const score = alignDesired + 0.22 * alignHeading + sideBonus;
        if (score > bestScore) {
          bestScore = score;
          bestAngle = candidate;
        }
      }
      if (bestAngle !== null) {
        const rel = normalizeAngle(bestAngle - desiredAngle);
        if (Math.abs(rel) > 0.15) {
          deer.avoidSide = Math.sign(rel) || 1;
          deer.avoidTimer = 1.6;
        }
        return bestAngle;
      }
    }
    return null;
  }

  function stepClearPosition(moveDist) {
    if (moveDist <= 1e-5) return false;
    const angles = [0, 0.45, -0.45, 0.9, -0.9, 1.35, -1.35];
    for (let i = 0; i < angles.length; i++) {
      const a = deer.heading + angles[i];
      const scale = i === 0 ? 1 : 0.72;
      const nx = deer.x + Math.sin(a) * moveDist * scale;
      const nz = deer.z + Math.cos(a) * moveDist * scale;
      if (isStepClear(deer.x, deer.z, nx, nz, 1.2)) {
        deer.x = nx;
        deer.z = nz;
        if (i > 0) deer.heading = normalizeAngle(a);
        return true;
      }
    }
    return false;
  }

  function update(dt, state = null, elapsed = null, vehicles = []) {
    const step = Math.max(0, Math.min(Number.isFinite(dt) ? dt : 0, 0.1));
    deer.time = Number.isFinite(elapsed) ? elapsed : deer.time + step;
    deer.milkCooldown = Math.max(0, deer.milkCooldown - step);
    deer.postMilkFleeTimer = Math.max(0, deer.postMilkFleeTimer - step);
    deer.nodTimer = Math.max(0, deer.nodTimer - step);
    deer.avoidTimer = Math.max(0, deer.avoidTimer - step);
    const milking = state === deer.milkingPlayer ? state?.milking : null;
    if (deer.milkingPlayer) {
      if (!milking || !canMilk(state) || (milking.progress > 0.34 &&
        Math.hypot(state.position.x - milking.stand.x, state.position.z - milking.stand.z) > 0.24)) {
        resetPlayer();
      } else {
        deer.milkTimer = Math.max(0, deer.milkTimer - step);
        milking.progress = 1 - deer.milkTimer / MILK_DURATION;
        const strokes = 4 * THREE.MathUtils.smoothstep(milking.progress, 0.43, 0.82);
        milking.stroke = Math.sin(strokes * Math.PI);
        rig.updateMilking(milking.side, milking.progress, strokes);
        if (deer.milkTimer === 0) {
          const prevScale = state.targetScale || 1;
          const nextScale = Math.min(64, prevScale * 1.5);
          state.targetScale = nextScale;
          state.milkedCount = (state.milkedCount || 0) + 1;
          resetPlayer();
          deer.postMilkFleeTimer = 2;
          deer.milkedCount++;
          const line = MILK_LINES[deer.msgIdx++ % MILK_LINES.length];
          const mult = nextScale < 10 ? +nextScale.toFixed(2) : Math.round(nextScale);
          onMessage(`${line} (Зріст ×${mult} · Надоєно: ${deer.milkedCount})`);
        }
      }
    }

    const playerPos = state?.position || null;
    const playerDist = playerPos && Number.isFinite(playerPos.x) && Number.isFinite(playerPos.z)
      ? Math.hypot(playerPos.x - deer.x, playerPos.z - deer.z)
      : Infinity;
    const validPlayer = !!playerPos && playerDist < MAX_TRACK_RANGE;
    const playerLow = validPlayer && Math.abs(playerPos.y - (state?.halfHeight || 1.05)) < 8;
    const isDriving = state?.mode === 'drive';

    let threatPos = null;
    let threatDist = Infinity;
    let carThreat = false;

    for (const v of vehicles || []) {
      const vx = v.x ?? v.position?.[0];
      const vz = v.z ?? v.position?.[2];
      if (!Number.isFinite(vx) || !Number.isFinite(vz)) continue;
      const d = Math.hypot(vx - deer.x, vz - deer.z);
      if (d < 11.5 && d < threatDist) {
        carThreat = true;
        threatPos = { x: vx, z: vz };
        threatDist = d;
      }
    }

    if (validPlayer && isDriving && playerLow) {
      const honking = !!state?.carHorn;
      if (playerDist < (honking ? 19 : 13) && playerDist < threatDist) {
        carThreat = true;
        threatPos = playerPos;
        threatDist = playerDist;
      }
    }

    let desiredHeading = deer.heading;
    let targetSpeed = 0;
    let watchPos = validPlayer ? playerPos : null;

    if (deer.milkTimer > 0) {
      deer.mode = 'milked';
      deer.grazeTimer = 0;
      desiredHeading = milking.deerHeading;
    } else if (carThreat && threatPos) {
      deer.mode = 'flee';
      deer.grazeTimer = 0;
      const away = Math.atan2(deer.x - threatPos.x, deer.z - threatPos.z);
      const steered = pickSteerHeading(away, 7.0);
      if (steered !== null) {
        desiredHeading = steered;
        targetSpeed = FLEE_SPEED;
      } else {
        targetSpeed = 0;
      }
      watchPos = threatPos;
    } else if (validPlayer) {
      const wantsFlee = playerLow && (
        playerDist < SAFE_MIN_DIST
        || deer.postMilkFleeTimer > 0
        || (deer.mode === 'flee' && playerDist < FLEE_STOP_DIST)
      );
      const wantsStalk = !wantsFlee && (
        playerDist > SAFE_MAX_DIST
        || (deer.mode === 'stalk' && playerDist > SAFE_TARGET_DIST)
      );

      if (wantsFlee) {
        deer.mode = 'flee';
        deer.grazeTimer = 0;
        const away = Math.atan2(deer.x - playerPos.x, deer.z - playerPos.z);
        const steered = pickSteerHeading(away, 7.0);
        if (steered !== null) {
          desiredHeading = steered;
          targetSpeed = FLEE_SPEED;
        } else {
          desiredHeading = Math.atan2(playerPos.x - deer.x, playerPos.z - deer.z);
          targetSpeed = 0;
        }
      } else if (wantsStalk) {
        deer.mode = 'stalk';
        deer.grazeTimer = 0;
        const toPlayer = Math.atan2(playerPos.x - deer.x, playerPos.z - deer.z);
        const steered = pickSteerHeading(toPlayer, Math.min(7.5, Math.max(3.5, playerDist - SAFE_TARGET_DIST + 2)));
        const farFactor = THREE.MathUtils.clamp((playerDist - SAFE_MAX_DIST) / 50, 0, 1);
        const catchUpFactor = THREE.MathUtils.clamp((playerDist - 80) / 160, 0, 1);
        if (steered !== null) {
          desiredHeading = steered;
          targetSpeed = THREE.MathUtils.lerp(STALK_CLOSE_SPEED, STALK_FAR_SPEED, farFactor);
          targetSpeed = THREE.MathUtils.lerp(targetSpeed, CATCH_UP_SPEED, catchUpFactor);
        } else {
          desiredHeading = toPlayer;
          targetSpeed = 0;
        }
      } else {
        deer.mode = 'watch';
        deer.grazeTimer = 0;
        desiredHeading = Math.atan2(playerPos.x - deer.x, playerPos.z - deer.z);
        targetSpeed = 0;
      }
    } else if (deer.grazeTimer > 0) {
      deer.mode = 'graze';
      deer.grazeTimer = Math.max(0, deer.grazeTimer - step);
      targetSpeed = 0;
    } else {
      deer.mode = 'walk';
      targetSpeed = WALK_SPEED;
      const wp = waypoints[deer.waypointIdx];
      const dx = wp[0] - deer.x;
      const dz = wp[1] - deer.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1.6) {
        advanceTarget();
      }
      const curWp = waypoints[deer.waypointIdx];
      desiredHeading = Math.atan2(curWp[0] - deer.x, curWp[1] - deer.z);
    }

    deer.speed = THREE.MathUtils.lerp(deer.speed, targetSpeed, Math.min(1, step * 6.5));

    if (step > 0) {
      const turnDelta = normalizeAngle(desiredHeading - deer.heading);
      const turnRate = deer.mode === 'flee' ? 8.5 : deer.mode === 'stalk' ? 5.6 : deer.mode === 'watch' || deer.mode === 'milked' ? 4.8 : 3.0;
      const maxTurn = turnRate * step;
      deer.heading = normalizeAngle(deer.heading + THREE.MathUtils.clamp(turnDelta, -maxTurn, maxTurn));

      if (deer.speed > 0.05) {
        let moveDist = deer.speed * step;
        if (deer.mode === 'stalk' && validPlayer) {
          moveDist = Math.min(moveDist, Math.max(0, playerDist - (SAFE_TARGET_DIST - 0.5)));
        }
        const moved = stepClearPosition(moveDist);
        if (!moved) {
          deer.speed *= 0.25;
        } else if (deer.mode === 'walk') {
          deer.walkSinceGraze += moveDist;
          if (deer.walkSinceGraze > 26) {
            deer.walkSinceGraze = 0;
            deer.grazeTimer = 4.2 + (Math.sin(deer.time * 1.7) * 0.5 + 0.5) * 2.5;
            deer.mode = 'graze';
          }
        }
      }
    }

    const isTrotting = deer.mode === 'flee' || (deer.mode === 'stalk' && deer.speed > 5.0);
    const phaseRate = deer.mode === 'flee' ? 1.55 : isTrotting ? 2.0 : 3.0;
    deer.phase += deer.speed * step * phaseRate;

    const targetGraze = deer.mode === 'graze' ? 1 : 0;
    const targetAlert = deer.mode === 'watch' ? 0.95 : deer.mode === 'flee' ? 0.85 : deer.mode === 'stalk' ? 0.55 : 0;
    const targetMilk = deer.mode === 'milked' ? 1 : 0;
    deer.grazeAmount = THREE.MathUtils.lerp(deer.grazeAmount, targetGraze, Math.min(1, step * 4.2 || 1));
    deer.alertAmount = THREE.MathUtils.lerp(deer.alertAmount, targetAlert, Math.min(1, step * 6.0 || 1));
    deer.milkAmount = THREE.MathUtils.lerp(deer.milkAmount, targetMilk, Math.min(1, step * 7.5 || 1));

    let desiredLook = 0;
    if (watchPos && (deer.mode === 'watch' || deer.mode === 'stalk' || deer.mode === 'milked')) {
      const toWatch = Math.atan2(watchPos.x - deer.x, watchPos.z - deer.z);
      desiredLook = THREE.MathUtils.clamp(normalizeAngle(toWatch - deer.heading), -0.85, 0.85);
    } else if (watchPos && deer.mode === 'flee') {
      const toWatch = Math.atan2(watchPos.x - deer.x, watchPos.z - deer.z);
      const rel = normalizeAngle(toWatch - deer.heading);
      // Glance back over shoulder while trying to escape
      desiredLook = Math.abs(rel) < 2.5 ? THREE.MathUtils.clamp(rel, -0.8, 0.8) * 0.5 : Math.sin(deer.time * 4) * 0.25;
    } else if (deer.mode === 'walk') {
      desiredLook = Math.sin(deer.time * 0.55) * 0.16;
    }
    deer.lookYaw = THREE.MathUtils.lerp(deer.lookYaw, desiredLook, Math.min(1, step * 6.0 || 1));

    rig.root.position.set(deer.x, deer.y, deer.z);
    rig.root.rotation.y = deer.heading;
    const playerScale = state?.scale || 1;
    // shortcut: growth scales the model, enlarge the steering probes if giant deer need full obstacle clearance.
    rig.root.scale.setScalar(0.72 * Math.min(playerScale, playerScale ** 0.95));
    rig.updatePose({
      time: deer.time,
      phase: deer.phase,
      speed: deer.speed,
      grazeAmount: deer.grazeAmount,
      alertAmount: deer.alertAmount,
      milkAmount: deer.milkAmount,
      lookYaw: deer.lookYaw,
      nodAmount: deer.nodTimer > 0 ? 1 - deer.nodTimer / 1.4 : 0,
      isTrotting,
    });

    place.point[0] = deer.x;
    place.point[1] = deer.z;
  }

  function canMilk(state) {
    return state?.position && state.mode === 'ground' && state.grounded !== false && state.rollProgress == null &&
      !state.anchor && !state.fishingAnchor && !state.turret && !state.grabbed && !state.pneumatic && !state.knockbackImpulse &&
      Math.abs(state.position.y - (state.halfHeight || 1.05) - deer.y) < 0.45;
  }

  function milkingSpot(state) {
    if (!canMilk(state) || deer.milkCooldown > 0 || deer.milkingPlayer) return null;
    const { x, z } = state.position;
    const distance = Math.hypot(x - deer.x, z - deer.z);
    const playerScale = state.scale || 1;
    const deerScale = rig.root.scale.x;

    const flankYaw = distance > 0.05 ? Math.atan2(x - deer.x, z - deer.z) : (state.heading || 0) + Math.PI;
    const side = Math.sin(flankYaw - deer.heading) < 0 ? -1 : 1;
    const deerHeading = normalizeAngle(flankYaw - side * Math.PI / 2);
    const hipOffset = 0.24 * deerScale;
    const offset = hipOffset + 0.7 * playerScale;
    const stand = new THREE.Vector3(
      deer.x + Math.sin(flankYaw) * offset - Math.sin(deerHeading) * hipOffset,
      deer.y,
      deer.z + Math.cos(flankYaw) * offset - Math.cos(deerHeading) * hipOffset,
    );
    if (Math.hypot(stand.x - x, stand.z - z) >= MILK_REACH || !isStepClear(x, z, stand.x, stand.z, 0.35)) return null;
    return { stand, heading: normalizeAngle(flankYaw + Math.PI), deerHeading, side, progress: 0, stroke: 0 };
  }

  function getInteraction(state) { return milkingSpot(state) ? 'E — Подоїти оленя' : ''; }

  function interact(state) {
    const milking = milkingSpot(state);
    if (!milking) return false;
    state.milking = milking;
    deer.milkingPlayer = state;
    deer.speed = 0;
    deer.milkTimer = MILK_DURATION;
    deer.milkCooldown = MILK_COOLDOWN;
    deer.postMilkFleeTimer = 0;
    deer.nodTimer = 1.4;
    deer.grazeTimer = 0;
    deer.mode = 'milked';
    return true;
  }

  function resetPlayer() {
    if (deer.milkingPlayer) deer.milkingPlayer.milking = null;
    deer.milkingPlayer = null;
    deer.milkTimer = 0;
    rig.updateMilking();
  }

  function snapshot() {
    return {
      count: 1,
      lakeName: route.lakeName,
      position: [deer.x, deer.y, deer.z],
      heading: deer.heading,
      speed: deer.speed,
      mode: deer.mode,
      milkedCount: deer.milkedCount,
      closedLoop: route.closed,
      waypoints: waypoints.map((w) => [...w]),
    };
  }

  function metrics() {
    return { deer: 1, deerMode: deer.mode, deerMilked: deer.milkedCount };
  }

  function dispose() {
    resetPlayer();
    steerShape?.free?.();
    rig.dispose();
  }

  update(0, null, 0);

  return {
    count: 1,
    place,
    update,
    getInteraction,
    interact,
    resetPlayer,
    snapshot,
    metrics,
    dispose,
  };
}
