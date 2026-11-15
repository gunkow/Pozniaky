const NO_GLOW_BUILDINGS = new Set([
  'construction', 'ruins', 'industrial', 'service', 'garage', 'garages',
  'warehouse', 'shed', 'hangar', 'parking', 'roof', 'bridge', 'guardhouse', 'greenhouse',
]);

const DIM_CIVIC_BUILDINGS = new Set([
  'school', 'kindergarten', 'church', 'temple', 'cathedral', 'government',
]);

const COMMERCIAL_BUILDINGS = new Set([
  'office', 'commercial', 'retail', 'shop', 'sports_centre',
]);

export function buildingNightScale(type) {
  if (!type) return 1.0;
  if (NO_GLOW_BUILDINGS.has(type)) return 0.0;
  if (DIM_CIVIC_BUILDINGS.has(type)) return 0.25;
  if (COMMERCIAL_BUILDINGS.has(type)) return 0.65;
  return 1.0;
}

export function encodeWindowNightScale(type) {
  return 0.1 + 0.9 * buildingNightScale(type);
}

export function lightingMix(night = 0, blackout = 0) {
  const n = Math.max(0, Math.min(1, night));
  const b = Math.max(0, Math.min(1, blackout));
  return {
    main: n * (1 - b * 0.96),
    backup: n * (1 - b * 0.65),
    far: n * (1 - b * 0.90),
  };
}

const VERTEX_HELPERS = /* glsl */`
varying vec3 vPozWindowGlow;
varying vec3 vPozWindowBackup;

float pozHash31(vec3 p) {
  p = fract((p + 13.7) * vec3(443.8975, 397.2973, 491.1871));
  p += dot(p, p.yxz + 19.19);
  return fract((p.x + p.y) * p.z);
}

void pozComputeWindowGlow(vec3 center, float prob, float strength, float stairMode, out vec3 mainGlow, out vec3 backupGlow) {
  if (prob <= 0.0) {
    mainGlow = vec3(0.0);
    backupGlow = vec3(0.0);
    return;
  }
  vec3 roomCell = floor(vec3(center.x / 5.2, center.y / 3.1, center.z / 5.2));
  vec3 winCell = floor(vec3(center.x * 0.85, center.y * 0.65, center.z * 0.85));
  float roomH = pozHash31(roomCell);
  float winH = pozHash31(winCell + 7.13);
  float pick = stairMode > 0.5 ? winH : mix(roomH, winH, 0.30);
  if (pick > prob) {
    mainGlow = vec3(0.0);
    backupGlow = vec3(0.0);
    return;
  }
  float tintH = pozHash31(roomCell + 17.3);
  float brightH = pozHash31(roomCell + 41.7);
  vec3 tint = stairMode > 0.5
    ? vec3(0.81, 0.69, 0.48)
    : (tintH < 0.72
      ? mix(vec3(0.86, 0.47, 0.10), vec3(1.00, 0.66, 0.19), brightH)
      : (tintH < 0.92 ? vec3(0.46, 0.69, 0.94) : vec3(0.78, 0.29, 0.06)));
  float intensity = strength * (0.42 + 0.58 * brightH);
  float backupH = pozHash31(roomCell + 83.9);
  if (backupH < 0.05 && stairMode < 0.5) {
    mainGlow = vec3(0.0);
    backupGlow = tint * (intensity * 0.85);
  } else {
    mainGlow = tint * intensity;
    backupGlow = vec3(0.0);
  }
}
`;

function vertexClassifySnippet(mode) {
  if (mode === 'landmark') {
    return /* glsl */`
vPozWindowGlow = vec3(0.0);
vPozWindowBackup = vec3(0.0);
#ifdef USE_INSTANCING
  float pozDepth = length(vec3(instanceMatrix[2].xyz));
  if (pozDepth > 0.0265 && pozDepth < 0.034) {
    vec3 pozCenter = vec3(instanceMatrix[3].xyz);
    float prob = 0.0;
    float strength = 0.0;
    float stairMode = 0.0;
    if (pozDepth < 0.029) {
      prob = 0.38; strength = 0.78;
    } else if (pozDepth < 0.031) {
      prob = 0.20; strength = 0.46;
    } else if (pozDepth < 0.0325) {
      prob = 0.56; strength = 0.76;
    } else {
      prob = 0.65; strength = 0.34; stairMode = 1.0;
    }
    pozComputeWindowGlow(pozCenter, prob, strength, stairMode, vPozWindowGlow, vPozWindowBackup);
  }
#endif
`;
  }
  const baseProb = mode === 'city-balcony' ? '0.20' : '0.38';
  const baseStrength = mode === 'city-balcony' ? '0.46' : '0.78';
  return /* glsl */`
vPozWindowGlow = vec3(0.0);
vPozWindowBackup = vec3(0.0);
#ifdef USE_INSTANCING
  float pozCategory = clamp((length(vec3(instanceMatrix[2].xyz)) - 0.1) / 0.9, 0.0, 1.0);
  if (pozCategory > 0.02) {
    vec3 pozCenter = vec3(instanceMatrix[3].xyz);
    float prob = ${baseProb} * pozCategory;
    float strength = pozCategory < 0.4 ? ${baseStrength} * 0.45 : ${baseStrength};
    pozComputeWindowGlow(pozCenter, prob, strength, 0.0, vPozWindowGlow, vPozWindowBackup);
  }
#endif
`;
}

export function attachWindowGlowShader(material, mode) {
  const uniforms = {
    uWindowNight: { value: 0 },
    uWindowBackup: { value: 0 },
  };
  material.userData.windowUniforms = uniforms;
  material.customProgramCacheKey = () => `poz-window-glow-${mode}-v1`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_HELPERS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertexClassifySnippet(mode)}`);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uWindowNight;\nuniform float uWindowBackup;\nvarying vec3 vPozWindowGlow;\nvarying vec3 vPozWindowBackup;',
      )
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vPozWindowGlow * uWindowNight + vPozWindowBackup * uWindowBackup;',
      );
  };
  return uniforms;
}

export function attachFarFacadeNightShader(material) {
  material.customProgramCacheKey = () => 'poz-far-facade-night-v1';
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aNightScale;\nvarying float vPozNightScale;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPozNightScale = aNightScale;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vPozNightScale;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vPozNightScale;');
  };
}
