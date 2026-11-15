import * as THREE from 'three';

export function createFollowCamera(camera, world, RAPIER, input) {
  const target = new THREE.Vector3(), desired = new THREE.Vector3(), direction = new THREE.Vector3();
  const look = new THREE.Vector3();
  const milkFocus = new THREE.Vector3(), milkEye = new THREE.Vector3();
  const clearance = new RAPIER.Ball(.22), rotation = {x:0,y:0,z:0,w:1};
  let initialized = false, landing = 0;
  return {
    reset() { initialized = false; landing = 0; },
    update(dt, player) {
      const { state, collider, body } = player;
      const s = state.scale || 1;
      const turret = state.turret;
      const milking = !turret && state.mode === 'ground' ? state.milking : null;
      const milkView = milking ? THREE.MathUtils.smoothstep(milking.progress, 0.22, 0.44) *
        (1 - THREE.MathUtils.smoothstep(milking.progress, 0.80, 1)) : 0;
      const aiming = !!(turret && input.buttons?.has(2));
      const slingshot = !turret && state.mode === 'slingshot';
      const slingCharge = slingshot ? Math.max(0, Math.min(1, state.slingshotCharge || 0)) : 0;
      const slingRelease = !turret ? (state.slingshotRelease || 0) : 0;
      const speed = state.speed || state.velocity.length();
      const fov = turret ? (aiming ? 32 : 64) : slingshot ? (61 - slingCharge * 8) : (61 + Math.min(16, speed * 0.22 + slingRelease * 7));
      const fovRate = turret ? 10 : (slingshot || slingRelease > 0 ? 8 : 3);
      const nextFov = THREE.MathUtils.lerp(camera.fov, fov, 1 - Math.exp(-dt * fovRate));
      if (Math.abs(nextFov - camera.fov) > 0.005) { camera.fov = nextFov; camera.updateProjectionMatrix(); }
      const nearHeight=camera.near*Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
      clearance.radius=Math.max(.22,Math.hypot(camera.near,nearHeight,nearHeight*camera.aspect)+.02);
      landing=0;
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
          desired.set(
            turret.pivot.x + rightX * 1.42 - fwdX * (2.35 + recoil * 0.1),
            turret.pivot.y + 1.18 - Math.sin(pitch) * 0.45,
            turret.pivot.z + rightZ * 1.42 - fwdZ * (2.35 + recoil * 0.1),
          );
        }
      } else {
        target.copy(state.position); target.y += 1.45 - landing - slingCharge * 0.14;
        const distance = Math.max(4, input.zoom - slingCharge * 1.4) + Math.min(6, speed * 0.085);
        desired.copy(target).addScaledVector(look, -distance);
        // A small shoulder offset keeps the heroine clear of the aiming point.
        desired.x -= Math.cos(input.yaw) * 1.1;
        desired.z += Math.sin(input.yaw) * 1.1;
        if (milkView > 0) {
          const { stand, heading, side } = milking;
          const angle = heading + side * 0.98;
          const shotDistance = 3.6 * s;
          milkFocus.set(stand.x + Math.sin(heading) * 0.48, stand.y + 0.98 * s, stand.z + Math.cos(heading) * 0.48);
          milkEye.set(milkFocus.x - Math.sin(angle) * shotDistance, milkFocus.y + 1.27 * s, milkFocus.z - Math.cos(angle) * shotDistance);
          target.lerp(milkFocus, milkView);
          desired.lerp(milkEye, milkView);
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
    },
  };
}
