import * as THREE from 'three';

export function createFollowCamera(camera, world, RAPIER, input) {
  const target = new THREE.Vector3(), desired = new THREE.Vector3(), direction = new THREE.Vector3();
  const look = new THREE.Vector3();
  let initialized = false;
  return {
    reset() { initialized = false; },
    update(dt, player) {
      const { state, collider, body } = player;
      const speed = state.speed || state.velocity.length();
      target.copy(state.position); target.y += 1.45;
      const distance = input.zoom + Math.min(6, speed * 0.085);
      look.set(Math.sin(input.yaw) * Math.cos(input.pitch), Math.sin(input.pitch), Math.cos(input.yaw) * Math.cos(input.pitch));
      desired.copy(target).addScaledVector(look, -distance);
      // A small shoulder offset keeps the heroine clear of the aiming point.
      desired.x -= Math.cos(input.yaw) * 1.1;
      desired.z += Math.sin(input.yaw) * 1.1;
      direction.subVectors(desired, target);
      const wantedLength = direction.length();
      direction.normalize();
      const hit = world.castRay(new RAPIER.Ray(target, direction), wantedLength, true, undefined, undefined, collider, body);
      if (hit) desired.copy(target).addScaledVector(direction, Math.max(0.45, hit.timeOfImpact - 0.35));
      if (!initialized) { camera.position.copy(desired); initialized = true; }
      camera.position.lerp(desired, 1 - Math.exp(-dt * (hit ? 24 : 8)));
      const segment = direction.subVectors(camera.position, target);
      const length = segment.length();
      if (length > 0.1) {
        segment.normalize();
        const obstruction = world.castRay(new RAPIER.Ray(target, segment), length, true, undefined, undefined, collider, body);
        if (obstruction) camera.position.copy(target).addScaledVector(segment, Math.max(0.35, obstruction.timeOfImpact - 0.25));
      }
      camera.lookAt(target.copy(camera.position).add(look));
      const fov = 61 + Math.min(16, speed * 0.22);
      const nextFov = THREE.MathUtils.lerp(camera.fov, fov, 1 - Math.exp(-dt * 3));
      if (Math.abs(nextFov - camera.fov) > 0.005) { camera.fov = nextFov; camera.updateProjectionMatrix(); }
    },
  };
}
