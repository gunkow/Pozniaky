import * as THREE from 'three';

export function createTitleShot(tram) {
  const camera = new THREE.PerspectiveCamera(43, 1, 0.12, 6000);
  const focus = new THREE.Vector3(-265, 0, -152);
  const flyby = new THREE.Group();
  flyby.name = 'Літаючий трамвай · заставка';
  const cars = tram.group.clone();
  cars.visible = true;
  cars.position.copy(tram.position).negate();
  let windows;
  cars.traverse(object => {
    if (object.material?.name !== 'TramWindows') return;
    windows ??= object.material.clone();
    windows.emissive.set('#ffbd75');
    windows.emissiveIntensity = 0.7;
    object.material = windows;
  });
  flyby.add(cars);
  const tramStart = new THREE.Vector3(-409, 71, -171);
  const tramVelocity = new THREE.Vector3(1.3, 0.23, 5.5);
  flyby.rotation.y = Math.atan2(tramVelocity.x, tramVelocity.z) - tram.heading;
  let time = 0;

  return {
    camera, focus, flyby,
    update(dt, aspect, reducedMotion) {
      const moment = reducedMotion ? 0 : (time += dt);
      const drift = Math.sin(moment * 0.17);
      camera.position.set(-523 + 5 * drift, 49 + 2 * drift, -195 - 8 * drift);
      const targetZ = THREE.MathUtils.lerp(-69, -140, THREE.MathUtils.smoothstep(aspect, 0.65, 1.05));
      camera.lookAt(10, 42, targetZ);
      if (camera.aspect !== aspect) {
        camera.aspect = aspect;
        camera.updateProjectionMatrix();
      }
      const travel = (moment + 16) % 44 - 16;
      flyby.position.copy(tramStart).addScaledVector(tramVelocity, travel);
    },
  };
}
