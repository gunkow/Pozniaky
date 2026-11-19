import * as THREE from 'three';

const SEGMENTS = 28;

export function createTramWhipEffect(group) {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const coreMaterial = new THREE.MeshBasicMaterial({ color: 0xdffaff, toneMapped: false });
  const glowMaterial = new THREE.MeshBasicMaterial({
    color: 0x36baff, opacity: .32, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const core = new THREE.InstancedMesh(geometry, coreMaterial, SEGMENTS);
  const glow = new THREE.InstancedMesh(geometry, glowMaterial, SEGMENTS);
  core.name = 'Трамвай · електрохлист';
  for (const mesh of [glow, core]) {
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.visible = false;
    group.add(mesh);
  }
  const axis = new THREE.Vector3(0, 0, 1), up = new THREE.Vector3(0, 1, 0);
  const span = new THREE.Vector3(), side = new THREE.Vector3(), normal = new THREE.Vector3();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), direction = new THREE.Vector3();
  const segment = new THREE.Object3D();

  function draw(from, to, reach, time, charge) {
    core.visible = glow.visible = true;
    span.subVectors(to, from).multiplyScalar(reach);
    const length = span.length();
    side.crossVectors(up, span);
    if (side.lengthSq() < 1e-5) side.set(1, 0, 0);
    side.normalize();
    normal.crossVectors(span, side).normalize();
    const amplitude = Math.min(8, 1 + length * .026) * (.6 + .55 * charge);
    const width = THREE.MathUtils.clamp(length * .0033, .23, .66) * (.8 + .52 * charge);
    a.copy(from);
    for (let i = 0; i < SEGMENTS; i++) {
      const t = (i + 1) / SEGMENTS;
      const envelope = Math.sin(t * Math.PI);
      const wave = Math.sin(time * 22 - 5 * t);
      const jitter = Math.sin(i * 16.43 + Math.floor(time * 48) * 11.7);
      const hook = Math.sin(t * 34 - time * 30) * t ** 7;
      b.copy(from).addScaledVector(span, t)
        .addScaledVector(side, envelope * (amplitude * wave + jitter * width * 2 + hook * 6))
        .addScaledVector(normal, envelope * (amplitude * .52 * Math.cos(t * 7 - time * 15) + jitter * width));
      direction.subVectors(b, a);
      const segmentLength = direction.length();
      segment.position.copy(a).lerp(b, .5);
      segment.quaternion.setFromUnitVectors(axis, direction.normalize());
      segment.scale.set(width, width, segmentLength + width * .65);
      segment.updateMatrix();
      core.setMatrixAt(i, segment.matrix);
      segment.scale.x *= 2.8;
      segment.scale.y *= 2.8;
      segment.updateMatrix();
      glow.setMatrixAt(i, segment.matrix);
      a.copy(b);
    }
    core.instanceMatrix.needsUpdate = glow.instanceMatrix.needsUpdate = true;
  }

  return {
    draw,
    hide() { core.visible = glow.visible = false; },
    dispose() {
      core.removeFromParent(); glow.removeFromParent();
      core.dispose(); glow.dispose();
      geometry.dispose(); coreMaterial.dispose(); glowMaterial.dispose();
    },
  };
}
