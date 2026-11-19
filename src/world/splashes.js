import * as THREE from 'three';
import { groundClear } from '../life/routes.js';

export const WATER_SURFACE_Y = 0.015;

const MAX_RIPPLES = 160;
const MAX_CROWNS = 28;
const MAX_DROPLETS = 420;
const MAX_SPRAY = 220;

const zForward = new THREE.Vector3(0, 0, 1);
const tmpDir = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpDummy = new THREE.Object3D();
const tmpCol = new THREE.Color();
const dayTint = new THREE.Color('#ffffff');
const duskTint = new THREE.Color('#ffd6c2');
const nightTint = new THREE.Color('#6b8fbc');
const flashTint = new THREE.Color('#ffad66');

function makeSprayTexture(size = 64) {
  const data = new Uint8Array(size * size * 4);
  const hash = (ix, iy) => {
    const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
    return n - Math.floor(n);
  };
  const vnoise = (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy), b = hash(ix + 1, iy);
    const c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = ((x + 0.5) / size) * 2 - 1;
      const v = ((y + 0.5) / size) * 2 - 1;
      const r = Math.hypot(u, v);
      const radial = Math.max(0, 1 - r);
      const soft = radial * radial * (3 - 2 * radial);
      const ang = Math.atan2(v, u);
      const wisp = vnoise(u * 2.8 + 4.2, v * 2.8 + 7.1) * 0.52
        + vnoise(u * 6.4 + 13.7, v * 6.4 + 2.3) * 0.30
        + vnoise(Math.cos(ang) * 3.5 + r * 6.0, Math.sin(ang) * 3.5 + 9.4) * 0.18;
      const lacy = Math.max(0, Math.min(1, soft * (0.42 + 0.88 * wisp)));
      const edgeFade = Math.max(0, Math.min(1, (1 - r) * 3.6));
      const alpha = Math.round(lacy * edgeFade * 255);
      const shade = Math.round((0.86 + 0.14 * wisp) * 255);
      const idx = (y * size + x) * 4;
      data[idx] = shade;
      data[idx + 1] = shade;
      data[idx + 2] = shade;
      data[idx + 3] = alpha;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.needsUpdate = true;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

function buildDropletGeometry() {
  const sides = 6;
  const rings = [
    { z: 0.50, r: 0.0 },
    { z: 0.24, r: 0.40 },
    { z: 0.04, r: 0.50 },
    { z: -0.22, r: 0.28 },
    { z: -0.50, r: 0.0 },
  ];
  const positions = [];
  const pushTri = (a, b, c) => {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };
  const ringPts = rings.map(({ z, r }) =>
    Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      return [Math.cos(a) * r, Math.sin(a) * r, z];
    }),
  );
  for (let i = 0; i < sides; i++) {
    const ni = (i + 1) % sides;
    pushTri(ringPts[0][0], ringPts[1][ni], ringPts[1][i]);
    for (let r = 1; r < rings.length - 2; r++) {
      pushTri(ringPts[r][i], ringPts[r][ni], ringPts[r + 1][ni]);
      pushTri(ringPts[r][i], ringPts[r + 1][ni], ringPts[r + 1][i]);
    }
    const last = rings.length - 2;
    pushTri(ringPts[last][i], ringPts[last][ni], ringPts[last + 1][0]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

function buildCrownGeometry() {
  const radialSegs = 28;
  const heightSegs = 6;
  const geo = new THREE.CylinderGeometry(0.95, 0.42, 1.0, radialSegs, heightSegs, true);
  geo.translate(0, 0.5, 0);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r < 1e-4) continue;
    const ang = Math.atan2(z, x);
    const t = Math.max(0, Math.min(1, y));
    const flare = THREE.MathUtils.lerp(0.42, 0.96, Math.pow(t, 0.72)) / r;
    const radialWave = 1 + (Math.sin(ang * 6 + 0.5) * 0.09 + Math.sin(ang * 11 - 0.3) * 0.05) * t;
    const spike = 1 + (Math.sin(ang * 6) * 0.19 + Math.sin(ang * 13 + 1.1) * 0.11 + Math.cos(ang * 21 - 0.6) * 0.06) * t * t;
    pos.setXYZ(i, x * flare * radialWave, t * spike, z * flare * radialWave);
  }
  geo.computeVertexNormals();
  return geo;
}

function makeRippleMaterial(tintUniform) {
  return new THREE.ShaderMaterial({
    fog: true,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uTint: tintUniform,
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute vec4 aMeta;
      varying vec2 vUv;
      varying vec3 vColor;
      varying vec4 vMeta;
      #include <fog_pars_vertex>
      void main() {
        vUv = uv;
        vColor = aColor;
        vMeta = aMeta;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTint;
      varying vec2 vUv;
      varying vec3 vColor;
      varying vec4 vMeta;
      #include <fog_pars_fragment>
      void main() {
        float progress = vMeta.x;
        float opacity = vMeta.y;
        float seed = vMeta.z;
        float style = vMeta.w;
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;
        float ang = atan(p.y, p.x);

        float wobble = sin(ang * 5.0 + seed * 6.2831) * 0.028 + sin(ang * 11.0 - seed * 13.7) * 0.014;
        float rw = r + wobble * (0.35 + 0.65 * progress);

        float outerCenter = 0.85;
        float outerWidth = mix(0.11, 0.052, progress);
        float outerRing = exp(-pow((rw - outerCenter) / outerWidth, 2.0));

        float innerCenter = 0.54 - progress * 0.07;
        float innerWidth = mix(0.095, 0.048, progress);
        float innerRing = exp(-pow((rw - innerCenter) / innerWidth, 2.0)) * 0.60;

        float thirdRing = style < 0.5
          ? exp(-pow((rw - (0.31 - progress * 0.05)) / 0.055, 2.0)) * 0.34 * (1.0 - progress)
          : 0.0;

        float lace = 0.55 + 0.45 * sin(ang * 17.0 + seed * 19.3) * cos(ang * 9.0 - rw * 24.0 + seed * 7.1);
        float froth = style > 1.5
          ? mix(0.52, 1.18, lace)
          : mix(mix(0.62, 1.15, lace), 1.0, smoothstep(0.15, 0.7, progress));

        float edgeFade = smoothstep(1.0, 0.88, r);
        float wave = (outerRing + innerRing + thirdRing) * froth * edgeFade;
        float alpha = clamp(wave * opacity, 0.0, 1.0);
        if (alpha < 0.008) discard;

        vec3 crestHighlight = mix(vec3(0.70, 0.90, 0.95), vColor, clamp(outerRing + 0.35, 0.0, 1.0));
        gl_FragColor = vec4(crestHighlight * uTint, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
}

function makeCrownMaterial(tintUniform) {
  return new THREE.ShaderMaterial({
    fog: true,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uTint: tintUniform,
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute vec4 aMeta;
      varying vec2 vUv;
      varying vec3 vColor;
      varying vec4 vMeta;
      #include <fog_pars_vertex>
      void main() {
        vUv = uv;
        vColor = aColor;
        vMeta = aMeta;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTint;
      varying vec2 vUv;
      varying vec3 vColor;
      varying vec4 vMeta;
      #include <fog_pars_fragment>
      void main() {
        float progress = vMeta.x;
        float opacity = vMeta.y;
        float seed = vMeta.z;

        float tau = 6.2831853;
        float s1 = sin(vUv.x * tau * 7.0 + seed * 17.3);
        float s2 = sin(vUv.x * tau * 13.0 - seed * 31.7 + vUv.y * 5.0);
        float s3 = cos(vUv.x * tau * 23.0 + seed * 11.1 - vUv.y * 9.0);
        float sheet = 0.56 + 0.24 * s1 + 0.18 * s2 + 0.12 * s3;

        float riseBreak = smoothstep(progress * 0.78 - 0.18, progress * 0.78 + 0.24, sheet * (0.42 + 0.58 * vUv.y));
        float baseFade = smoothstep(0.0, 0.16, vUv.y);
        float tipFade = smoothstep(1.0, 0.68, vUv.y);
        float alpha = riseBreak * (0.35 + 0.65 * baseFade) * (0.50 + 0.50 * tipFade) * opacity;
        if (alpha < 0.008) discard;

        vec3 aquaBase = vec3(0.46, 0.74, 0.82);
        vec3 foamColor = mix(aquaBase, vColor, clamp(vUv.y * 0.85 + sheet * 0.35, 0.0, 1.0));
        gl_FragColor = vec4(foamColor * uTint, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
}

function makeDropletMaterial(tintUniform) {
  return new THREE.ShaderMaterial({
    fog: true,
    transparent: true,
    depthWrite: false,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uTint: tintUniform,
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute vec2 aMeta;
      varying vec3 vColor;
      varying vec2 vMeta;
      varying vec3 vViewNormal;
      #include <fog_pars_vertex>
      void main() {
        vColor = aColor;
        vMeta = aMeta;
        vViewNormal = normalize(normalMatrix * mat3(instanceMatrix) * normal);
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTint;
      varying vec3 vColor;
      varying vec2 vMeta;
      varying vec3 vViewNormal;
      #include <fog_pars_fragment>
      void main() {
        float alpha = vMeta.x;
        if (alpha < 0.008) discard;
        float rim = pow(1.0 - abs(vViewNormal.z), 1.6);
        vec3 col = mix(vColor, vec3(0.98, 0.995, 1.0), rim * 0.55) * uTint;
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
}

function makeSprayMaterial(map, tintUniform) {
  return new THREE.ShaderMaterial({
    fog: true,
    transparent: true,
    depthWrite: false,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uMap: { value: map },
      uTint: tintUniform,
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute vec2 aMeta;
      varying vec2 vUv;
      varying vec3 vColor;
      varying float vOpacity;
      #include <fog_pars_vertex>
      void main() {
        vUv = uv;
        vColor = aColor;
        vOpacity = aMeta.x;
        float rot = aMeta.y;
        float c = cos(rot), s = sin(rot);
        vec2 rotated = vec2(position.x * c - position.y * s, position.x * s + position.y * c);
        vec4 worldCenter = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float size = length(vec3(instanceMatrix[0].xyz));
        vec4 mvPosition = modelViewMatrix * worldCenter;
        mvPosition.xy += rotated * size;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uTint;
      varying vec2 vUv;
      varying vec3 vColor;
      varying float vOpacity;
      #include <fog_pars_fragment>
      void main() {
        vec4 tex = texture2D(uMap, vUv);
        float a = tex.a * vOpacity;
        if (a < 0.008) discard;
        gl_FragColor = vec4(vColor * tex.rgb * uTint, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
}

export function createWaterSplashes({ scene, waterAreas = [] }) {
  const group = new THREE.Group();
  group.name = 'water splashes';
  if (scene) scene.add(group);

  const isWaterAt = (x, z) => waterAreas.length > 0 && !groundClear([x, z], waterAreas);
  const tintUniform = { value: new THREE.Color('#ffffff') };
  const sprayTex = makeSprayTexture(64);

  const geometries = [];
  const materials = [];
  const textures = [sprayTex];
  const meshes = [];

  // 1. Expanding surface ripple rings
  const rippleGeo = new THREE.PlaneGeometry(1, 1);
  rippleGeo.rotateX(-Math.PI / 2);
  const rippleColorBuf = new Float32Array(MAX_RIPPLES * 3);
  const rippleMetaBuf = new Float32Array(MAX_RIPPLES * 4);
  const rippleColorAttr = new THREE.InstancedBufferAttribute(rippleColorBuf, 3);
  const rippleMetaAttr = new THREE.InstancedBufferAttribute(rippleMetaBuf, 4);
  rippleColorAttr.setUsage(THREE.DynamicDrawUsage);
  rippleMetaAttr.setUsage(THREE.DynamicDrawUsage);
  rippleGeo.setAttribute('aColor', rippleColorAttr);
  rippleGeo.setAttribute('aMeta', rippleMetaAttr);
  const rippleMat = makeRippleMaterial(tintUniform);
  const rippleMesh = new THREE.InstancedMesh(rippleGeo, rippleMat, MAX_RIPPLES);
  rippleMesh.name = 'splash ripples';
  rippleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  rippleMesh.frustumCulled = false;
  rippleMesh.renderOrder = 2;
  rippleMesh.count = 0;
  rippleMesh.visible = false;
  group.add(rippleMesh);
  geometries.push(rippleGeo);
  materials.push(rippleMat);
  meshes.push(rippleMesh);

  const ripples = Array.from({ length: MAX_RIPPLES }, () => ({
    active: false,
    x: 0, y: WATER_SURFACE_Y + 0.012, z: 0,
    life: 0, maxLife: 1,
    startScale: 1, endScale: 4,
    opacity: 0.7, seed: 0, style: 0, rot: 0,
    colorStart: new THREE.Color('#f2fbff'),
    colorEnd: new THREE.Color('#a8deed'),
  }));
  let rippleCursor = 0;

  // 2. Sculpted 3D splash crowns
  const crownGeo = buildCrownGeometry();
  const crownColorBuf = new Float32Array(MAX_CROWNS * 3);
  const crownMetaBuf = new Float32Array(MAX_CROWNS * 4);
  const crownColorAttr = new THREE.InstancedBufferAttribute(crownColorBuf, 3);
  const crownMetaAttr = new THREE.InstancedBufferAttribute(crownMetaBuf, 4);
  crownColorAttr.setUsage(THREE.DynamicDrawUsage);
  crownMetaAttr.setUsage(THREE.DynamicDrawUsage);
  crownGeo.setAttribute('aColor', crownColorAttr);
  crownGeo.setAttribute('aMeta', crownMetaAttr);
  const crownMat = makeCrownMaterial(tintUniform);
  const crownMesh = new THREE.InstancedMesh(crownGeo, crownMat, MAX_CROWNS);
  crownMesh.name = 'splash crowns';
  crownMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  crownMesh.frustumCulled = false;
  crownMesh.renderOrder = 3;
  crownMesh.count = 0;
  crownMesh.visible = false;
  group.add(crownMesh);
  geometries.push(crownGeo);
  materials.push(crownMat);
  meshes.push(crownMesh);

  const crowns = Array.from({ length: MAX_CROWNS }, () => ({
    active: false,
    x: 0, y: WATER_SURFACE_Y, z: 0,
    life: 0, maxLife: 0.45,
    startRadius: 0.5, endRadius: 1.8,
    maxHeight: 2.2,
    opacity: 0.78, seed: 0, rot: 0,
    color: new THREE.Color('#effaff'),
  }));
  let crownCursor = 0;

  // 3. Ballistic water droplets & velocity streaks
  const dropletGeo = buildDropletGeometry();
  const dropletColorBuf = new Float32Array(MAX_DROPLETS * 3);
  const dropletMetaBuf = new Float32Array(MAX_DROPLETS * 2);
  const dropletColorAttr = new THREE.InstancedBufferAttribute(dropletColorBuf, 3);
  const dropletMetaAttr = new THREE.InstancedBufferAttribute(dropletMetaBuf, 2);
  dropletColorAttr.setUsage(THREE.DynamicDrawUsage);
  dropletMetaAttr.setUsage(THREE.DynamicDrawUsage);
  dropletGeo.setAttribute('aColor', dropletColorAttr);
  dropletGeo.setAttribute('aMeta', dropletMetaAttr);
  const dropletMat = makeDropletMaterial(tintUniform);
  const dropletMesh = new THREE.InstancedMesh(dropletGeo, dropletMat, MAX_DROPLETS);
  dropletMesh.name = 'splash droplets';
  dropletMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  dropletMesh.frustumCulled = false;
  dropletMesh.renderOrder = 4;
  dropletMesh.count = 0;
  dropletMesh.visible = false;
  group.add(dropletMesh);
  geometries.push(dropletGeo);
  materials.push(dropletMat);
  meshes.push(dropletMesh);

  const droplets = Array.from({ length: MAX_DROPLETS }, () => ({
    active: false,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    life: 0, maxLife: 0.8,
    thickness: 0.1, drag: 1.2, gravity: 21.5,
    opacity: 0.88, canRipple: false,
    colorStart: new THREE.Color('#f7fcff'),
    colorEnd: new THREE.Color('#9cd7eb'),
  }));
  let dropletCursor = 0;

  // 4. Airy spray mist & whitewater foam billboards
  const sprayGeo = new THREE.PlaneGeometry(1, 1);
  const sprayColorBuf = new Float32Array(MAX_SPRAY * 3);
  const sprayMetaBuf = new Float32Array(MAX_SPRAY * 2);
  const sprayColorAttr = new THREE.InstancedBufferAttribute(sprayColorBuf, 3);
  const sprayMetaAttr = new THREE.InstancedBufferAttribute(sprayMetaBuf, 2);
  sprayColorAttr.setUsage(THREE.DynamicDrawUsage);
  sprayMetaAttr.setUsage(THREE.DynamicDrawUsage);
  sprayGeo.setAttribute('aColor', sprayColorAttr);
  sprayGeo.setAttribute('aMeta', sprayMetaAttr);
  const sprayMat = makeSprayMaterial(sprayTex, tintUniform);
  const sprayMesh = new THREE.InstancedMesh(sprayGeo, sprayMat, MAX_SPRAY);
  sprayMesh.name = 'splash spray';
  sprayMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  sprayMesh.frustumCulled = false;
  sprayMesh.renderOrder = 5;
  sprayMesh.count = 0;
  sprayMesh.visible = false;
  group.add(sprayMesh);
  geometries.push(sprayGeo);
  materials.push(sprayMat);
  meshes.push(sprayMesh);

  const sprays = Array.from({ length: MAX_SPRAY }, () => ({
    active: false,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    life: 0, maxLife: 0.7,
    startSize: 0.7, endSize: 2.4,
    drag: 3.0, buoyancy: 1.2, gravity: 2.5,
    rot: 0, rotVel: 0, opacity: 0.45,
    colorStart: new THREE.Color('#f5fbff'),
    colorEnd: new THREE.Color('#c8eaf5'),
  }));
  let sprayCursor = 0;

  let currentQuality = 'high';
  let lastPlayerPos = null;
  let soundHandler = null;
  let swimStrokeAccum = 0;
  let swimStrokeSide = 1;
  let wakeTimer = 0;
  let treadTimer = 0.2;
  let skimTimer = 0;
  let skimSoundTimer = 0;
  let secondaryRippleCooldown = 0;

  const qualityScale = () => (currentQuality === 'high' ? 1 : currentQuality === 'medium' ? 0.65 : 0.35);
  const inRange = (x, z) => {
    if (!lastPlayerPos) return true;
    const maxDist = currentQuality === 'low' ? 140 : 280;
    return Math.hypot(x - lastPlayerPos.x, z - lastPlayerPos.z) <= maxDist;
  };

  function spawnRipple({
    x, z, startScale = 0.6, endScale = 3.2, maxLife = 1.0,
    opacity = 0.72, style = 0, delayY = 0,
    colorStart = '#f4fbff', colorEnd = '#9fd8ea',
  }) {
    if (!inRange(x, z)) return;
    const r = ripples[rippleCursor];
    rippleCursor = (rippleCursor + 1) % MAX_RIPPLES;
    r.active = true;
    r.x = x;
    r.y = WATER_SURFACE_Y + 0.012 + delayY;
    r.z = z;
    r.life = maxLife;
    r.maxLife = maxLife;
    r.startScale = startScale;
    r.endScale = endScale;
    r.opacity = opacity;
    r.seed = Math.random();
    r.style = style;
    r.rot = Math.random() * Math.PI * 2;
    r.colorStart.set(colorStart);
    r.colorEnd.set(colorEnd);
  }

  function spawnCrown({
    x, z, startRadius = 0.5, endRadius = 1.9, maxHeight = 2.0,
    maxLife = 0.42, opacity = 0.76, color = '#effaff',
  }) {
    if (!inRange(x, z)) return;
    const c = crowns[crownCursor];
    crownCursor = (crownCursor + 1) % MAX_CROWNS;
    c.active = true;
    c.x = x;
    c.y = WATER_SURFACE_Y - 0.04;
    c.z = z;
    c.life = maxLife;
    c.maxLife = maxLife;
    c.startRadius = startRadius;
    c.endRadius = endRadius;
    c.maxHeight = maxHeight;
    c.opacity = opacity;
    c.seed = Math.random();
    c.rot = Math.random() * Math.PI * 2;
    c.color.set(color);
  }

  function spawnDroplet({
    x, y = WATER_SURFACE_Y + 0.08, z, vx, vy, vz,
    thickness = 0.09, maxLife = 0.85, drag = 1.15, gravity = 21.5,
    opacity = 0.9, canRipple = false,
    colorStart = '#ffffff', colorEnd = '#9ad8ed',
  }) {
    if (!inRange(x, z)) return;
    const d = droplets[dropletCursor];
    dropletCursor = (dropletCursor + 1) % MAX_DROPLETS;
    d.active = true;
    d.pos.set(x, y, z);
    d.vel.set(vx, vy, vz);
    d.life = maxLife;
    d.maxLife = maxLife;
    d.thickness = thickness;
    d.drag = drag;
    d.gravity = gravity;
    d.opacity = opacity;
    d.canRipple = canRipple && currentQuality !== 'low';
    d.colorStart.set(colorStart);
    d.colorEnd.set(colorEnd);
  }

  function spawnSpray({
    x, y = WATER_SURFACE_Y + 0.25, z, vx = 0, vy = 1.5, vz = 0,
    startSize = 0.7, endSize = 2.4, maxLife = 0.75,
    drag = 3.2, buoyancy = 1.4, gravity = 3.2,
    opacity = 0.42, colorStart = '#f6fcff', colorEnd = '#bfe5f2',
  }) {
    if (!inRange(x, z)) return;
    const s = sprays[sprayCursor];
    sprayCursor = (sprayCursor + 1) % MAX_SPRAY;
    s.active = true;
    s.pos.set(x, y, z);
    s.vel.set(vx, vy, vz);
    s.life = maxLife;
    s.maxLife = maxLife;
    s.startSize = startSize;
    s.endSize = endSize;
    s.drag = drag;
    s.buoyancy = buoyancy;
    s.gravity = gravity;
    s.rot = Math.random() * Math.PI * 2;
    s.rotVel = (Math.random() - 0.5) * 2.2;
    s.opacity = opacity;
    s.colorStart.set(colorStart);
    s.colorEnd.set(colorEnd);
  }

  function emitPlunge({ x, z, speed = 8, vx = 0, vy = 0, vz = 0, radius = 0.7 } = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const impact = Math.max(2, speed, Math.abs(vy));
    const strength = THREE.MathUtils.clamp((impact - 1.5) / 26, 0.14, 1.55);
    const qScale = qualityScale();

    // Expanding concentric ripples
    const ringCount = strength >= 0.45 ? 3 : strength >= 0.22 ? 2 : 1;
    for (let i = 0; i < ringCount; i++) {
      spawnRipple({
        x, z,
        startScale: (radius * 1.1) + i * 0.25,
        endScale: (2.2 + strength * 4.4) * (1 - i * 0.18),
        maxLife: 0.9 + strength * 0.7 + i * 0.22,
        opacity: (0.78 - i * 0.16) * Math.min(1, 0.45 + strength * 0.6),
        style: strength < 0.22 ? 1 : 0,
        delayY: i * 0.002,
      });
    }

    // 3D splash crown for medium/hard entries
    if (strength >= 0.22) {
      const crownHeight = 0.85 + strength * 2.4;
      spawnCrown({
        x, z,
        startRadius: radius * 0.65,
        endRadius: radius * 1.6 + strength * 1.8,
        maxHeight: crownHeight,
        maxLife: 0.30 + strength * 0.18,
        opacity: Math.min(0.84, 0.45 + strength * 0.42),
      });
      if (strength >= 0.7) {
        spawnCrown({
          x, z,
          startRadius: radius * 0.45,
          endRadius: radius * 1.1 + strength * 1.15,
          maxHeight: crownHeight * 1.32,
          maxLife: 0.38 + strength * 0.16,
          opacity: 0.68,
        });
      }
    }

    // Ballistic water droplets
    const dropCount = Math.max(6, Math.round((8 + strength * 42) * qScale));
    for (let i = 0; i < dropCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const core = i < dropCount * 0.38;
      const radialSpeed = (core ? 0.8 + Math.random() * 2.4 : 2.2 + Math.random() * 5.2) * (0.45 + strength * 0.78);
      const upSpeed = (core ? 4.8 + Math.random() * 5.4 : 2.8 + Math.random() * 4.2) * (0.42 + strength * 0.88);
      const offsetR = Math.random() * radius * 0.75;
      spawnDroplet({
        x: x + Math.cos(ang) * offsetR,
        y: WATER_SURFACE_Y + 0.06 + Math.random() * 0.18,
        z: z + Math.sin(ang) * offsetR,
        vx: Math.cos(ang) * radialSpeed + vx * 0.18,
        vy: upSpeed,
        vz: Math.sin(ang) * radialSpeed + vz * 0.18,
        thickness: (0.055 + Math.random() * 0.075) * (0.75 + strength * 0.45),
        maxLife: 0.45 + strength * 0.45 + Math.random() * 0.35,
        drag: 0.9 + Math.random() * 0.9,
        opacity: 0.88,
        canRipple: core && i % 3 === 0,
      });
    }

    // Soft spray mist & foam puffs
    const sprayCount = Math.max(2, Math.round((3 + strength * 12) * qScale));
    for (let i = 0; i < sprayCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rSpd = (0.8 + Math.random() * 2.8) * (0.4 + strength * 0.7);
      spawnSpray({
        x: x + Math.cos(ang) * radius * 0.45,
        y: WATER_SURFACE_Y + 0.18 + Math.random() * 0.3,
        z: z + Math.sin(ang) * radius * 0.45,
        vx: Math.cos(ang) * rSpd + vx * 0.12,
        vy: (1.5 + Math.random() * 3.4) * (0.4 + strength * 0.75),
        vz: Math.sin(ang) * rSpd + vz * 0.12,
        startSize: (0.55 + Math.random() * 0.45) * (0.6 + strength * 0.65),
        endSize: (1.45 + Math.random() * 1.2) * (0.7 + strength * 0.8),
        maxLife: 0.42 + strength * 0.45 + Math.random() * 0.25,
        opacity: 0.34 + strength * 0.16,
      });
    }
  }

  function emitSwimStroke({ x, z, heading = 0, speed = 4, side = 1 } = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const s = THREE.MathUtils.clamp(speed / 10, 0.25, 1.0);
    const qScale = qualityScale();
    const fwdX = Math.sin(heading), fwdZ = Math.cos(heading);
    const rightX = -Math.cos(heading), rightZ = Math.sin(heading);

    spawnRipple({
      x, z,
      startScale: 0.42,
      endScale: 1.55 + s * 1.0,
      maxLife: 0.65 + s * 0.25,
      opacity: 0.48 + s * 0.18,
      style: 1,
    });

    const drops = Math.max(2, Math.round((4 + s * 6) * qScale));
    for (let i = 0; i < drops; i++) {
      const spread = (Math.random() - 0.5) * 1.3;
      const out = (0.8 + Math.random() * 1.7) * side;
      spawnDroplet({
        x: x + (Math.random() - 0.5) * 0.2,
        y: WATER_SURFACE_Y + 0.08,
        z: z + (Math.random() - 0.5) * 0.2,
        vx: rightX * out + fwdX * (0.8 + spread) * s,
        vy: 1.8 + Math.random() * (1.8 + s * 1.8),
        vz: rightZ * out + fwdZ * (0.8 + spread) * s,
        thickness: 0.045 + Math.random() * 0.04,
        maxLife: 0.34 + Math.random() * 0.24,
        drag: 1.4,
        opacity: 0.85,
      });
    }

    if (currentQuality !== 'low' || Math.random() < 0.5) {
      spawnSpray({
        x, y: WATER_SURFACE_Y + 0.12, z,
        vx: rightX * side * 0.6 + fwdX * 0.4,
        vy: 0.9 + s * 0.9,
        vz: rightZ * side * 0.6 + fwdZ * 0.4,
        startSize: 0.42,
        endSize: 1.05 + s * 0.45,
        maxLife: 0.36 + s * 0.16,
        opacity: 0.28 + s * 0.12,
      });
    }
  }

  function emitWake({ x, z, heading = 0, speed = 4 } = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const s = THREE.MathUtils.clamp(speed / 12, 0.2, 1.0);
    const fwdX = Math.sin(heading), fwdZ = Math.cos(heading);
    const hx = x - fwdX * 0.65;
    const hz = z - fwdZ * 0.65;
    spawnRipple({
      x: hx, z: hz,
      startScale: 0.55,
      endScale: 2.0 + s * 1.4,
      maxLife: 0.85 + s * 0.35,
      opacity: 0.42 + s * 0.15,
      style: 1,
    });
    if (currentQuality !== 'low') {
      const qScale = qualityScale();
      const count = Math.max(1, Math.round(3 * qScale));
      for (let i = 0; i < count; i++) {
        spawnDroplet({
          x: hx + (Math.random() - 0.5) * 0.35,
          y: WATER_SURFACE_Y + 0.06,
          z: hz + (Math.random() - 0.5) * 0.35,
          vx: -fwdX * (0.6 + Math.random() * 1.1) + (Math.random() - 0.5) * 1.2,
          vy: 1.2 + Math.random() * 1.6 * s,
          vz: -fwdZ * (0.6 + Math.random() * 1.1) + (Math.random() - 0.5) * 1.2,
          thickness: 0.04 + Math.random() * 0.03,
          maxLife: 0.28 + Math.random() * 0.18,
          opacity: 0.78,
        });
      }
    }
  }

  function emitTreadRipple({ x, z } = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    spawnRipple({
      x, z,
      startScale: 0.65,
      endScale: 2.1,
      maxLife: 1.25,
      opacity: 0.34,
      style: 1,
    });
  }

  function emitSkim({ x, z, vx = 0, vz = 0, speed = 10 } = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const s = THREE.MathUtils.clamp(speed / 24, 0.25, 1.2);
    const qScale = qualityScale();
    spawnRipple({
      x, z,
      startScale: 0.6,
      endScale: 2.6 + s * 1.8,
      maxLife: 0.75 + s * 0.3,
      opacity: 0.58,
      style: 2,
    });
    const drops = Math.max(3, Math.round((6 + s * 8) * qScale));
    for (let i = 0; i < drops; i++) {
      const ang = Math.random() * Math.PI * 2;
      spawnDroplet({
        x: x + (Math.random() - 0.5) * 0.35,
        y: WATER_SURFACE_Y + 0.08,
        z: z + (Math.random() - 0.5) * 0.35,
        vx: -vx * 0.25 + Math.cos(ang) * (1.5 + Math.random() * 2.8),
        vy: (2.4 + Math.random() * 3.8) * (0.55 + s * 0.6),
        vz: -vz * 0.25 + Math.sin(ang) * (1.5 + Math.random() * 2.8),
        thickness: 0.055 + Math.random() * 0.045,
        maxLife: 0.38 + Math.random() * 0.28,
        opacity: 0.88,
      });
    }
    spawnSpray({
      x, y: WATER_SURFACE_Y + 0.2, z,
      vx: -vx * 0.14,
      vy: 1.4 + s * 1.5,
      vz: -vz * 0.14,
      startSize: 0.55,
      endSize: 1.4 + s * 0.7,
      maxLife: 0.42,
      opacity: 0.36,
    });
  }

  function emitExit({ x, z, vx = 0, vy = 8, vz = 0 } = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const s = THREE.MathUtils.clamp(vy / 16, 0.25, 1.0);
    const qScale = qualityScale();
    spawnRipple({
      x, z,
      startScale: 0.7,
      endScale: 2.8 + s * 1.6,
      maxLife: 0.9,
      opacity: 0.62,
      style: 0,
    });
    const drops = Math.max(4, Math.round(16 * qScale));
    for (let i = 0; i < drops; i++) {
      const ang = Math.random() * Math.PI * 2;
      spawnDroplet({
        x: x + Math.cos(ang) * 0.3,
        y: WATER_SURFACE_Y + 0.25 + Math.random() * 0.45,
        z: z + Math.sin(ang) * 0.3,
        vx: vx * 0.35 + Math.cos(ang) * (0.8 + Math.random() * 2.2),
        vy: Math.max(2.5, vy * (0.35 + Math.random() * 0.45)),
        vz: vz * 0.35 + Math.sin(ang) * (0.8 + Math.random() * 2.2),
        thickness: 0.055 + Math.random() * 0.045,
        maxLife: 0.45 + Math.random() * 0.3,
        opacity: 0.86,
      });
    }
    for (let i = 0; i < Math.max(2, Math.round(5 * qScale)); i++) {
      spawnSpray({
        x: x + (Math.random() - 0.5) * 0.5,
        y: WATER_SURFACE_Y + 0.3,
        z: z + (Math.random() - 0.5) * 0.5,
        vx: vx * 0.2 + (Math.random() - 0.5) * 1.5,
        vy: 1.8 + Math.random() * 2.2,
        vz: vz * 0.2 + (Math.random() - 0.5) * 1.5,
        startSize: 0.55,
        endSize: 1.5,
        maxLife: 0.48,
        opacity: 0.34,
      });
    }
  }

  function emitCarEntry({ x, z, vx = 0, vy = 0, vz = 0, yaw = 0 } = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const speed = Math.hypot(vx, vy, vz);
    const strength = THREE.MathUtils.clamp(0.85 + speed / 22, 0.85, 1.65);
    const qScale = qualityScale();
    const fwdX = Math.sin(yaw), fwdZ = Math.cos(yaw);

    // 3 big expanding concentric shock ripples
    for (let i = 0; i < 3; i++) {
      spawnRipple({
        x: x + fwdX * (0.6 - i * 0.35),
        z: z + fwdZ * (0.6 - i * 0.35),
        startScale: 1.8 + i * 0.45,
        endScale: (6.8 + strength * 3.8) * (1 - i * 0.16),
        maxLife: 1.35 + i * 0.32,
        opacity: 0.86 - i * 0.18,
        style: i === 2 ? 2 : 0,
        delayY: i * 0.003,
      });
    }

    // Two overlapping 3D splash crowns
    spawnCrown({
      x, z,
      startRadius: 1.3,
      endRadius: 3.4 + strength * 1.5,
      maxHeight: 2.8 + strength * 1.5,
      maxLife: 0.52,
      opacity: 0.84,
    });
    spawnCrown({
      x: x + fwdX * 0.7,
      z: z + fwdZ * 0.7,
      startRadius: 0.9,
      endRadius: 2.5 + strength * 1.1,
      maxHeight: 3.4 + strength * 1.7,
      maxLife: 0.58,
      opacity: 0.72,
    });

    // Big fountain of droplets
    const dropCount = Math.max(18, Math.round(64 * qScale));
    for (let i = 0; i < dropCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const core = i < dropCount * 0.35;
      const rSpd = (core ? 1.5 + Math.random() * 3.2 : 3.2 + Math.random() * 6.8) * strength;
      const upSpd = (core ? 6.2 + Math.random() * 6.5 : 3.8 + Math.random() * 5.2) * strength;
      spawnDroplet({
        x: x + (Math.random() - 0.5) * 1.8,
        y: WATER_SURFACE_Y + 0.15 + Math.random() * 0.4,
        z: z + (Math.random() - 0.5) * 1.8,
        vx: Math.cos(ang) * rSpd + vx * 0.25,
        vy: upSpd,
        vz: Math.sin(ang) * rSpd + vz * 0.25,
        thickness: 0.08 + Math.random() * 0.09,
        maxLife: 0.65 + Math.random() * 0.55,
        drag: 0.95 + Math.random() * 0.65,
        opacity: 0.92,
        canRipple: core && i % 2 === 0,
      });
    }

    // Dense spray mist & surface foam clouds
    const sprayCount = Math.max(6, Math.round(20 * qScale));
    for (let i = 0; i < sprayCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      spawnSpray({
        x: x + Math.cos(ang) * (0.6 + Math.random() * 1.4),
        y: WATER_SURFACE_Y + 0.35 + Math.random() * 0.6,
        z: z + Math.sin(ang) * (0.6 + Math.random() * 1.4),
        vx: Math.cos(ang) * (1.8 + Math.random() * 3.2) + vx * 0.18,
        vy: (2.2 + Math.random() * 4.2) * strength,
        vz: Math.sin(ang) * (1.8 + Math.random() * 3.2) + vz * 0.18,
        startSize: 1.1 + Math.random() * 0.8,
        endSize: 3.0 + Math.random() * 1.8,
        maxLife: 0.72 + Math.random() * 0.42,
        opacity: 0.46,
      });
    }

    soundHandler?.('plunge', Math.min(1.5, 0.95 + speed * 0.025));
  }

  function emitCarBoil({ x, z, yaw = 0, progress = 0 } = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const fade = 1 - Math.min(0.85, progress * 0.85);
    const fwdX = Math.sin(yaw), fwdZ = Math.cos(yaw);
    const off = (Math.random() - 0.5) * 2.4;
    const px = x + fwdX * off + (Math.random() - 0.5) * 1.1;
    const pz = z + fwdZ * off + (Math.random() - 0.5) * 1.1;

    spawnRipple({
      x: px, z: pz,
      startScale: 0.55,
      endScale: 2.2 + Math.random() * 1.4,
      maxLife: 0.85,
      opacity: 0.48 * fade,
      style: 2,
    });
    spawnSpray({
      x: px, y: WATER_SURFACE_Y + 0.12, z: pz,
      vx: (Math.random() - 0.5) * 1.1,
      vy: 0.9 + Math.random() * 1.4,
      vz: (Math.random() - 0.5) * 1.1,
      startSize: 0.55,
      endSize: 1.45,
      maxLife: 0.52,
      opacity: 0.34 * fade,
    });
    if (currentQuality !== 'low') {
      spawnDroplet({
        x: px, y: WATER_SURFACE_Y + 0.08, z: pz,
        vx: (Math.random() - 0.5) * 2.2,
        vy: 1.8 + Math.random() * 2.4,
        vz: (Math.random() - 0.5) * 2.2,
        thickness: 0.06,
        maxLife: 0.38,
        opacity: 0.82 * fade,
      });
    }
  }

  function emitBlast({ x, z, scale = 1 } = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const s = THREE.MathUtils.clamp(scale, 0.5, 1.8);
    const qScale = qualityScale();
    for (let i = 0; i < 3; i++) {
      spawnRipple({
        x, z,
        startScale: 1.4 + i * 0.6,
        endScale: (9 + i * 2.5) * s,
        maxLife: 1.4 + i * 0.35,
        opacity: 0.85 - i * 0.18,
        style: 0,
        delayY: i * 0.003,
      });
    }
    spawnCrown({
      x, z,
      startRadius: 1.1 * s,
      endRadius: 3.6 * s,
      maxHeight: 5.5 * s,
      maxLife: 0.62,
      opacity: 0.86,
    });
    const drops = Math.max(14, Math.round(52 * s * qScale));
    for (let i = 0; i < drops; i++) {
      const ang = Math.random() * Math.PI * 2;
      const core = i < drops * 0.5;
      const rSpd = (core ? 1.5 + Math.random() * 3.5 : 4.0 + Math.random() * 8.0) * s;
      const upSpd = (core ? 10 + Math.random() * 10 : 5 + Math.random() * 6) * s;
      spawnDroplet({
        x: x + Math.cos(ang) * Math.random() * 1.2 * s,
        y: WATER_SURFACE_Y + 0.15,
        z: z + Math.sin(ang) * Math.random() * 1.2 * s,
        vx: Math.cos(ang) * rSpd,
        vy: upSpd,
        vz: Math.sin(ang) * rSpd,
        thickness: (0.08 + Math.random() * 0.09) * s,
        maxLife: 0.85 + Math.random() * 0.65,
        drag: 0.85,
        opacity: 0.92,
        canRipple: core && i % 3 === 0,
      });
    }
    const sprayCount = Math.max(5, Math.round(16 * s * qScale));
    for (let i = 0; i < sprayCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      spawnSpray({
        x: x + Math.cos(ang) * Math.random() * 1.2 * s,
        y: WATER_SURFACE_Y + 0.4 + Math.random() * 1.2,
        z: z + Math.sin(ang) * Math.random() * 1.2 * s,
        vx: Math.cos(ang) * (1.2 + Math.random() * 2.5) * s,
        vy: (3.5 + Math.random() * 5.5) * s,
        vz: Math.sin(ang) * (1.2 + Math.random() * 2.5) * s,
        startSize: 1.0 * s,
        endSize: 3.4 * s,
        maxLife: 0.9 + Math.random() * 0.45,
        opacity: 0.44,
      });
    }
    soundHandler?.('plunge', Math.min(1.5, 1.05 * s));
  }

  function emitBullet({ x, z } = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const qScale = qualityScale();
    spawnRipple({
      x, z,
      startScale: 0.25,
      endScale: 1.65,
      maxLife: 0.65,
      opacity: 0.65,
      style: 0,
    });
    const count = Math.max(2, Math.round(6 * qScale));
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      spawnDroplet({
        x, y: WATER_SURFACE_Y + 0.06, z,
        vx: Math.cos(ang) * (0.4 + Math.random() * 1.1),
        vy: 3.8 + Math.random() * 4.2,
        vz: Math.sin(ang) * (0.4 + Math.random() * 1.1),
        thickness: 0.045,
        maxLife: 0.42 + Math.random() * 0.2,
        opacity: 0.88,
      });
    }
  }

  function trackPlayer(dt, state) {
    if (!state || !(dt > 0)) return;
    const step = Math.min(dt, 0.1);
    const pos = state.position;
    if (!pos) return;
    lastPlayerPos = pos;
    const scale = state.scale || 1;
    const splashScale = Math.min(4, scale);

    if (state.waterImpact > 0) {
      const impact = state.waterImpact;
      emitPlunge({
        x: pos.x,
        z: pos.z,
        speed: impact * Math.min(3, Math.sqrt(scale)),
        vx: state.velocity?.x || 0,
        vy: -impact,
        vz: state.velocity?.z || 0,
        radius: 0.72 * splashScale,
      });
      soundHandler?.('plunge', THREE.MathUtils.clamp(((impact - 1.5) / 22) * Math.min(2, Math.sqrt(scale)), 0.2, 1.45));
      swimStrokeAccum = 0;
      wakeTimer = 0.08;
    }

    if (state.waterExit > 0) {
      emitExit({
        x: pos.x,
        z: pos.z,
        vx: state.velocity?.x || 0,
        vy: state.waterExit,
        vz: state.velocity?.z || 0,
      });
      soundHandler?.('plunge', THREE.MathUtils.clamp(state.waterExit / 20, 0.22, 0.68));
    }

    if (state.waterSkim > 0) {
      skimTimer -= step;
      skimSoundTimer -= step;
      if (skimTimer <= 0) {
        skimTimer = 0.045;
        emitSkim({
          x: pos.x,
          z: pos.z,
          vx: state.velocity?.x || 0,
          vz: state.velocity?.z || 0,
          speed: state.waterSkim,
        });
      }
      if (skimSoundTimer <= 0) {
        skimSoundTimer = 0.14;
        soundHandler?.('stroke', THREE.MathUtils.clamp(state.waterSkim / 24, 0.3, 0.85));
      }
    } else {
      skimTimer = 0;
      skimSoundTimer = 0;
    }

    if (state.mode === 'swim') {
      const spd = state.speed || 0;
      const relSpd = spd / scale;
      if (relSpd > 0.35) {
        const heading = state.heading || 0;
        const fwdX = Math.sin(heading), fwdZ = Math.cos(heading);
        const rightX = -Math.cos(heading), rightZ = Math.sin(heading);
        swimStrokeAccum += step * (3.2 + Math.min(14, relSpd) * 0.72);
        if (swimStrokeAccum >= Math.PI) {
          swimStrokeAccum %= Math.PI;
          swimStrokeSide = -swimStrokeSide;
          const hx = pos.x + fwdX * 0.55 * splashScale + rightX * swimStrokeSide * 0.42 * splashScale;
          const hz = pos.z + fwdZ * 0.55 * splashScale + rightZ * swimStrokeSide * 0.42 * splashScale;
          emitSwimStroke({ x: hx, z: hz, heading, speed: spd, side: swimStrokeSide });
          soundHandler?.('stroke', THREE.MathUtils.clamp(0.28 + spd * 0.045, 0.25, 0.78));
        }
        wakeTimer -= step;
        if (wakeTimer <= 0) {
          wakeTimer = Math.max(0.08, 0.20 - relSpd * 0.008);
          emitWake({ x: pos.x, z: pos.z, heading, speed: spd });
        }
      } else {
        treadTimer -= step;
        if (treadTimer <= 0) {
          treadTimer = 0.85;
          emitTreadRipple({ x: pos.x, z: pos.z });
        }
      }
    } else {
      swimStrokeAccum = 0;
      wakeTimer = 0;
      treadTimer = 0.25;
    }
  }

  function setLighting(night = 0, dusk = 0, flash = 0) {
    tmpCol.copy(dayTint).lerp(duskTint, THREE.MathUtils.clamp(dusk, 0, 1));
    tmpCol.lerp(nightTint, THREE.MathUtils.clamp(night, 0, 1));
    if (flash > 0) {
      tmpCol.lerp(flashTint, Math.min(0.45, flash * 0.4));
    }
    tintUniform.value.copy(tmpCol);
  }

  function update(dt, playerPosition = null, quality = currentQuality) {
    currentQuality = quality || 'high';
    if (playerPosition) lastPlayerPos = playerPosition;
    const step = Number.isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0;
    secondaryRippleCooldown = Math.max(0, secondaryRippleCooldown - step);

    // 1. Ripples
    let activeRipples = 0;
    for (const r of ripples) {
      if (!r.active) continue;
      r.life -= step;
      if (r.life <= 0) { r.active = false; continue; }
      if (playerPosition && Math.hypot(r.x - playerPosition.x, r.z - playerPosition.z) > 400) continue;
      const t = 1 - r.life / r.maxLife;
      const ease = 1 - Math.pow(1 - t, 2.3);
      const scale = r.startScale + (r.endScale - r.startScale) * ease;
      const fadeIn = Math.min(1, t / 0.07);
      const fadeOut = Math.pow(1 - t, 1.35);
      const alpha = r.opacity * fadeIn * fadeOut;

      tmpDummy.position.set(r.x, r.y, r.z);
      tmpDummy.rotation.set(0, r.rot, 0);
      tmpDummy.scale.set(scale, 1, scale);
      tmpDummy.updateMatrix();
      rippleMesh.setMatrixAt(activeRipples, tmpDummy.matrix);

      tmpCol.copy(r.colorStart).lerp(r.colorEnd, t);
      rippleColorBuf[activeRipples * 3] = tmpCol.r;
      rippleColorBuf[activeRipples * 3 + 1] = tmpCol.g;
      rippleColorBuf[activeRipples * 3 + 2] = tmpCol.b;
      rippleMetaBuf[activeRipples * 4] = t;
      rippleMetaBuf[activeRipples * 4 + 1] = alpha;
      rippleMetaBuf[activeRipples * 4 + 2] = r.seed;
      rippleMetaBuf[activeRipples * 4 + 3] = r.style;
      activeRipples++;
    }
    rippleMesh.count = activeRipples;
    rippleMesh.visible = activeRipples > 0;
    if (activeRipples > 0) {
      rippleMesh.instanceMatrix.needsUpdate = true;
      rippleColorAttr.needsUpdate = true;
      rippleMetaAttr.needsUpdate = true;
    }

    // 2. Crowns
    let activeCrowns = 0;
    for (const c of crowns) {
      if (!c.active) continue;
      c.life -= step;
      if (c.life <= 0) { c.active = false; continue; }
      if (playerPosition && Math.hypot(c.x - playerPosition.x, c.z - playerPosition.z) > 400) continue;
      const t = 1 - c.life / c.maxLife;
      const radEase = 1 - (1 - t) * (1 - t);
      const radius = c.startRadius + (c.endRadius - c.startRadius) * radEase;
      const heightArc = Math.sin(Math.min(1, t * 1.12) * Math.PI * 0.78);
      const height = Math.max(0.08, c.maxHeight * (0.28 + 0.72 * heightArc));
      const fadeIn = Math.min(1, t / 0.12);
      const fadeOut = Math.pow(1 - t, 1.35);
      const alpha = c.opacity * fadeIn * fadeOut;

      tmpDummy.position.set(c.x, c.y, c.z);
      tmpDummy.rotation.set(0, c.rot, 0);
      tmpDummy.scale.set(radius, height, radius);
      tmpDummy.updateMatrix();
      crownMesh.setMatrixAt(activeCrowns, tmpDummy.matrix);

      crownColorBuf[activeCrowns * 3] = c.color.r;
      crownColorBuf[activeCrowns * 3 + 1] = c.color.g;
      crownColorBuf[activeCrowns * 3 + 2] = c.color.b;
      crownMetaBuf[activeCrowns * 4] = t;
      crownMetaBuf[activeCrowns * 4 + 1] = alpha;
      crownMetaBuf[activeCrowns * 4 + 2] = c.seed;
      crownMetaBuf[activeCrowns * 4 + 3] = 1;
      activeCrowns++;
    }
    crownMesh.count = activeCrowns;
    crownMesh.visible = activeCrowns > 0;
    if (activeCrowns > 0) {
      crownMesh.instanceMatrix.needsUpdate = true;
      crownColorAttr.needsUpdate = true;
      crownMetaAttr.needsUpdate = true;
    }

    // 3. Ballistic droplets
    let activeDroplets = 0;
    for (const d of droplets) {
      if (!d.active) continue;
      d.life -= step;
      if (d.life <= 0) { d.active = false; continue; }
      const dragFactor = Math.exp(-d.drag * step);
      d.vel.multiplyScalar(dragFactor);
      d.vel.y -= d.gravity * step;
      d.pos.addScaledVector(d.vel, step);

      if (d.pos.y <= WATER_SURFACE_Y && d.vel.y < 0) {
        if (d.canRipple && secondaryRippleCooldown <= 0 && isWaterAt(d.pos.x, d.pos.z)) {
          secondaryRippleCooldown = 0.035;
          spawnRipple({
            x: d.pos.x,
            z: d.pos.z,
            startScale: 0.18,
            endScale: 0.95 + Math.random() * 0.45,
            maxLife: 0.58,
            opacity: 0.46,
            style: 1,
          });
        }
        d.active = false;
        continue;
      }

      if (playerPosition && Math.hypot(d.pos.x - playerPosition.x, d.pos.z - playerPosition.z) > 400) continue;

      const remain = d.life / d.maxLife;
      const t = 1 - remain;
      const spd = d.vel.length();
      tmpDummy.position.copy(d.pos);
      if (spd > 0.05) {
        tmpDir.copy(d.vel).multiplyScalar(1 / spd);
        tmpQuat.setFromUnitVectors(zForward, tmpDir);
        tmpDummy.quaternion.copy(tmpQuat);
      } else {
        tmpDummy.quaternion.identity();
      }
      const w = d.thickness * (0.45 + 0.55 * remain);
      const len = Math.max(w * 1.15, Math.min(1.15, spd * 0.042)) * (0.55 + 0.45 * remain);
      tmpDummy.scale.set(w, w, len);
      tmpDummy.updateMatrix();
      dropletMesh.setMatrixAt(activeDroplets, tmpDummy.matrix);

      tmpCol.copy(d.colorStart).lerp(d.colorEnd, t);
      dropletColorBuf[activeDroplets * 3] = tmpCol.r;
      dropletColorBuf[activeDroplets * 3 + 1] = tmpCol.g;
      dropletColorBuf[activeDroplets * 3 + 2] = tmpCol.b;
      dropletMetaBuf[activeDroplets * 2] = d.opacity * Math.min(1, remain * 2.2);
      dropletMetaBuf[activeDroplets * 2 + 1] = 1;
      activeDroplets++;
    }
    dropletMesh.count = activeDroplets;
    dropletMesh.visible = activeDroplets > 0;
    if (activeDroplets > 0) {
      dropletMesh.instanceMatrix.needsUpdate = true;
      dropletColorAttr.needsUpdate = true;
      dropletMetaAttr.needsUpdate = true;
    }

    // 4. Spray mist & foam clouds
    let activeSpray = 0;
    for (const s of sprays) {
      if (!s.active) continue;
      s.life -= step;
      if (s.life <= 0) { s.active = false; continue; }
      const dragFactor = Math.exp(-s.drag * step);
      s.vel.multiplyScalar(dragFactor);
      s.vel.y += (s.buoyancy - s.gravity) * step;
      s.pos.addScaledVector(s.vel, step);
      if (s.pos.y < WATER_SURFACE_Y + 0.06) {
        s.pos.y = WATER_SURFACE_Y + 0.06;
        s.vel.y = Math.max(0, s.vel.y);
      }
      s.rot += s.rotVel * step;
      if (playerPosition && Math.hypot(s.pos.x - playerPosition.x, s.pos.z - playerPosition.z) > 400) continue;

      const t = 1 - s.life / s.maxLife;
      const easeOut = 1 - (1 - t) * (1 - t);
      const size = s.startSize + (s.endSize - s.startSize) * easeOut;
      const fadeIn = Math.min(1, t / 0.14);
      const fadeOut = (1 - t) * (1 - t * 0.3);
      const alpha = s.opacity * fadeIn * fadeOut;

      tmpDummy.position.copy(s.pos);
      tmpDummy.rotation.set(0, 0, 0);
      tmpDummy.scale.setScalar(size);
      tmpDummy.updateMatrix();
      sprayMesh.setMatrixAt(activeSpray, tmpDummy.matrix);

      tmpCol.copy(s.colorStart).lerp(s.colorEnd, t);
      sprayColorBuf[activeSpray * 3] = tmpCol.r;
      sprayColorBuf[activeSpray * 3 + 1] = tmpCol.g;
      sprayColorBuf[activeSpray * 3 + 2] = tmpCol.b;
      sprayMetaBuf[activeSpray * 2] = alpha;
      sprayMetaBuf[activeSpray * 2 + 1] = s.rot;
      activeSpray++;
    }
    sprayMesh.count = activeSpray;
    sprayMesh.visible = activeSpray > 0;
    if (activeSpray > 0) {
      sprayMesh.instanceMatrix.needsUpdate = true;
      sprayColorAttr.needsUpdate = true;
      sprayMetaAttr.needsUpdate = true;
    }
  }

  return {
    group,
    isWaterAt,
    setSoundHandler(fn) { soundHandler = fn || null; },
    setLighting,
    trackPlayer,
    emitPlunge,
    emitSwimStroke,
    emitWake,
    emitTreadRipple,
    emitSkim,
    emitExit,
    emitCarEntry,
    emitCarBoil,
    emitBlast,
    emitBullet,
    update,
    metrics() {
      return {
        ripples: rippleMesh.count,
        crowns: crownMesh.count,
        droplets: dropletMesh.count,
        spray: sprayMesh.count,
        totalActive: rippleMesh.count + crownMesh.count + dropletMesh.count + sprayMesh.count,
      };
    },
    dispose() {
      group.removeFromParent();
      meshes.forEach(m => m.dispose());
      geometries.forEach(g => g.dispose());
      materials.forEach(m => m.dispose());
      textures.forEach(t => t.dispose());
    },
  };
}
