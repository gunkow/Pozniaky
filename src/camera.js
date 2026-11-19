import * as THREE from 'three';

export function createFollowCamera(camera, world, RAPIER, input) {
  const target = new THREE.Vector3(), desired = new THREE.Vector3(), direction = new THREE.Vector3();
  const look = new THREE.Vector3();
  const milkFocus = new THREE.Vector3(), milkEye = new THREE.Vector3();
  const clearance = new RAPIER.Ball(.22), rotation = {x:0,y:0,z:0,w:1};
  let initialized = false, landing = 0, hardShake = 0, explosionShake = 0, shakeClock = 0, wasGrounded = true, targetYOffset = 1.45;
  return {
    reset() { initialized = false; landing = 0; hardShake = 0; explosionShake = 0; shakeClock = 0; wasGrounded = true; targetYOffset = 1.45; },
    addShake(amount = 0) {
      if (!(amount > 0)) return;
      explosionShake = Math.max(explosionShake, Math.min(2.0, amount));
    },
    update(dt, player) {
      const { state, collider, body } = player;
      const s = state.scale || 1;
      const giant = !state.quietCamera && s >= 7.5;
      const turret = state.turret;
      const tram = state.tram;
      const milking = !turret && state.mode === 'ground' ? state.milking : null;
      const milkView = milking ? THREE.MathUtils.smoothstep(milking.progress, 0.22, 0.44) *
        (1 - THREE.MathUtils.smoothstep(milking.progress, 0.80, 1)) : 0;
      const aiming = !!(turret && (input.keys?.has('ShiftLeft') || input.keys?.has('ShiftRight')));
      const speed = state.speed || state.velocity.length();
      const relSpeed = speed / Math.max(1, Math.pow(s, 0.85));
      const diveRatio = !turret && !state.ragdoll && state.mode === 'air' && ((state.velocity?.y || 0) / s) < -18
        ? THREE.MathUtils.clamp(((-(state.velocity.y) / s) - 18) / 26, 0, 1)
        : 0;
      const fov = turret ? (aiming ? 32 : 64) : (61 + Math.min(16, relSpeed * 0.22 + diveRatio * 5));
      const fovRate = turret ? 10 : 3;
      const nextFov = THREE.MathUtils.lerp(camera.fov, fov, 1 - Math.exp(-dt * fovRate));
      if (Math.abs(nextFov - camera.fov) > 0.005) { camera.fov = nextFov; camera.updateProjectionMatrix(); }
      const nearHeight=camera.near*Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
      clearance.radius=Math.max(.22,Math.hypot(camera.near,nearHeight,nearHeight*camera.aspect)+.02)*Math.min(2.5,Math.sqrt(s));
      shakeClock += dt;
      const impactScale = Math.pow(s, 0.78);
      if ((state.hardLandImpact || 0) > 0) {
        hardShake = Math.max(hardShake, Math.min(1.4, state.hardLandImpact));
        landing = Math.max(landing, Math.min(0.45, 0.22 * state.hardLandImpact));
      } else if (giant && !wasGrounded && state.grounded && state.mode === 'ground' && state.landImpact > 6) {
        landing = Math.max(landing, 0.14);
        hardShake = Math.max(hardShake, 1.2);
      } else if (!wasGrounded && state.grounded && (state.landImpact || 0) > 14 * impactScale) {
        const heavy = THREE.MathUtils.clamp((state.landImpact / impactScale - 14) / 20, 0, 1);
        landing = Math.max(landing, 0.34 * heavy);
        hardShake = Math.max(hardShake, 0.35 * heavy);
      }
      wasGrounded = !!state.grounded;
      landing *= Math.exp(-dt * 9);
      hardShake *= Math.exp(-dt * 7.5);
      explosionShake *= Math.exp(-dt * 4.4);
      if (landing < 1e-4) landing = 0;
      if (hardShake < 1e-4) hardShake = 0;
      if (explosionShake < 1e-4) explosionShake = 0;
      look.set(Math.sin(input.yaw) * Math.cos(input.pitch), Math.sin(input.pitch), Math.cos(input.yaw) * Math.cos(input.pitch));
      if (turret) {
        const recoil = turret.recoil || 0;
        const yaw = input.yaw || 0;
        const pitch = input.pitch || 0;
        const fwdX = Math.sin(yaw), fwdZ = Math.cos(yaw);
        const rightX = -Math.cos(yaw), rightZ = Math.sin(yaw);
        target.copy(turret.pivot);
        target.y += 0.72;
        if (aiming) {
          // Place optical sight ahead of the gunner and above the gun shield so zero silhouette blocks the sky.
          desired.copy(turret.pivot)
            .addScaledVector(look, 0.42 - recoil * 0.06);
          desired.y += 0.64;
        } else {
          // Over-the-right-shoulder elevated vantage: keeps the gunner visible on the lower-left and the crosshair clear at all pitches.
          const tScale = Math.max(1, s * 0.75);
          desired.set(
            turret.pivot.x + rightX * 1.42 * tScale - fwdX * (2.35 * tScale + recoil * 0.1),
            turret.pivot.y + 1.18 * Math.min(2.2, Math.sqrt(s)) - Math.sin(pitch) * 0.45,
            turret.pivot.z + rightZ * 1.42 * tScale - fwdZ * (2.35 * tScale + recoil * 0.1),
          );
        }
        if (explosionShake > 0) {
          const amp = explosionShake * (aiming ? 0.08 : 0.22);
          desired.x += Math.sin(shakeClock * 47) * amp;
          desired.y += Math.cos(shakeClock * 59) * amp * 1.1;
          desired.z += Math.sin(shakeClock * 43 + 1.1) * amp * 0.8;
        }
      } else if (tram) {
        target.copy(tram.position);
        target.x -= Math.sin(tram.heading) * 5;
        target.z -= Math.cos(tram.heading) * 5;
        target.y += 2;
        desired.copy(target).addScaledVector(look, -(20 + input.zoom * .9));
        desired.x -= Math.cos(input.yaw) * 8;
        desired.z += Math.sin(input.yaw) * 8;
        desired.y += 3.2;
        desired.x += Math.sin(shakeClock * 47) * explosionShake * .28;
        desired.y += Math.cos(shakeClock * 53) * explosionShake * .32;
      } else {
        const desiredYOffset = (state.ragdoll ? 0.35 : state.mode === 'fall' ? 0.85 : (1.45 - landing)) * s;
        targetYOffset = initialized
          ? THREE.MathUtils.lerp(targetYOffset, desiredYOffset, 1 - Math.exp(-dt * 10))
          : desiredYOffset;
        target.copy(state.position); target.y += targetYOffset;
        const distance = (Math.max(4, input.zoom) + Math.min(6, (speed / s) * 0.085)) * s;
        desired.copy(target).addScaledVector(look, -distance);
        // A small shoulder offset keeps the heroine clear of the aiming point.
        desired.x -= Math.cos(input.yaw) * 1.1 * s;
        desired.z += Math.sin(input.yaw) * 1.1 * s;
        if (milkView > 0) {
          const { stand, heading, side } = milking;
          const angle = heading + side * 0.98;
          const shotDistance = 3.6 * s;
          milkFocus.set(stand.x + Math.sin(heading) * 0.48, stand.y + 0.98 * s, stand.z + Math.cos(heading) * 0.48);
          milkEye.set(milkFocus.x - Math.sin(angle) * shotDistance, milkFocus.y + 1.27 * s, milkFocus.z - Math.cos(angle) * shotDistance);
          target.lerp(milkFocus, milkView);
          desired.lerp(milkEye, milkView);
        }
        if (hardShake > 0 || explosionShake > 0 || diveRatio > 0) {
          const shakeScale = giant ? s : Math.min(3, s);
          const amp = (hardShake * 0.24 + explosionShake * 0.28) * shakeScale + diveRatio * 0.032 * Math.min(3, s);
          desired.x += Math.sin(shakeClock * 41) * amp * 0.65;
          desired.y += Math.cos(shakeClock * 53) * amp;
          desired.z += Math.sin(shakeClock * 37 + 0.8) * explosionShake * 0.22 * shakeScale;
        }
      }
      direction.subVectors(desired, target);
      const wantedLength = direction.length();
      let hit = null;
      if (wantedLength > 1e-4) {
        direction.multiplyScalar(1 / wantedLength);
        hit = world.castShape(target,rotation,direction,clearance,0,wantedLength,false,undefined,undefined,collider,body);
        if (hit) desired.copy(target).addScaledVector(direction, Math.max(0, hit.time_of_impact - 0.04));
      }
      if (!initialized) { camera.position.copy(desired); initialized = true; }
      camera.position.lerp(desired, 1 - Math.exp(-dt * (hit || turret ? 24 : 8)));
      const segment = direction.subVectors(camera.position, target);
      const length = segment.length();
      if (length > 0.1) {
        segment.normalize();
        const obstruction = world.castShape(target,rotation,segment,clearance,0,length,false,undefined,undefined,collider,body);
        if (obstruction) camera.position.copy(target).addScaledVector(segment, Math.max(0, obstruction.time_of_impact - 0.04));
      }
      if (milkView > 0) look.lerp(milkEye.subVectors(milkFocus, camera.position).normalize(), milkView).normalize();
      camera.lookAt(target.copy(camera.position).add(look));
      camera.userData.followActive = true;
    },
  };
}
