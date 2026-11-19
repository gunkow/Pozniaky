import * as THREE from 'three';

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

const BMP_W = 256;
const BMP_H = 16;

const GLYPHS = {
  'А': ['.##.', '#..#', '####', '#..#', '#..#'],
  'Б': ['####', '#...', '###.', '#..#', '###.'],
  'В': ['###.', '#..#', '###.', '#..#', '###.'],
  'Г': ['###', '#..', '#..', '#..', '#..'],
  'Ґ': ['..##', '###.', '#...', '#...', '#...'],
  'Д': ['.###.', '.#.#.', '.#.#.', '#####', '#...#'],
  'Е': ['###', '#..', '###', '#..', '###'],
  'Є': ['.###', '#...', '###.', '#...', '.###'],
  'Ж': ['#.#.#', '#.#.#', '.###.', '#.#.#', '#.#.#'],
  'З': ['###', '..#', '.##', '..#', '###'],
  'И': ['#...#', '#..##', '#.#.#', '##..#', '#...#'],
  'І': ['#', '#', '#', '#', '#'],
  'Ї': ['#.#', '...', '.#.', '.#.', '.#.'],
  'Й': ['#.#.#', '#..##', '#.#.#', '##..#', '#...#'],
  'К': ['#..#', '#.#.', '##..', '#.#.', '#..#'],
  'Л': ['.###', '.#.#', '.#.#', '#..#', '#..#'],
  'М': ['#...#', '##.##', '#.#.#', '#...#', '#...#'],
  'Н': ['#..#', '#..#', '####', '#..#', '#..#'],
  'О': ['.##.', '#..#', '#..#', '#..#', '.##.'],
  'П': ['####', '#..#', '#..#', '#..#', '#..#'],
  'Р': ['###.', '#..#', '###.', '#...', '#...'],
  'С': ['.###', '#...', '#...', '#...', '.###'],
  'Т': ['###', '.#.', '.#.', '.#.', '.#.'],
  'У': ['#..#', '#..#', '.###', '...#', '###.'],
  'Ф': ['.###.', '#.#.#', '#.#.#', '.###.', '..#..'],
  'Х': ['#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
  'Ц': ['#..#.', '#..#.', '#..#.', '####.', '....#'],
  'Ч': ['#..#', '#..#', '.###', '...#', '...#'],
  'Ш': ['#.#.#', '#.#.#', '#.#.#', '#.#.#', '#####'],
  'Щ': ['#.#.#', '#.#.#', '#.#.#', '#####', '....#'],
  'Ь': ['#...', '#...', '###.', '#..#', '###.'],
  'Ю': ['#.###', '#.#.#', '###.#', '#.#.#', '#.###'],
  'Я': ['.###', '#..#', '.###', '.#.#', '#..#'],
  '0': ['.##.', '#..#', '#..#', '#..#', '.##.'],
  '1': ['.#.', '##.', '.#.', '.#.', '###'],
  '2': ['###.', '...#', '.##.', '#...', '####'],
  '3': ['###.', '...#', '.##.', '...#', '###.'],
  '4': ['#..#', '#..#', '####', '...#', '...#'],
  '5': ['####', '#...', '###.', '...#', '###.'],
  '6': ['.###', '#...', '###.', '#..#', '.##.'],
  '7': ['####', '...#', '..#.', '.#..', '.#..'],
  '8': ['.##.', '#..#', '.##.', '#..#', '.##.'],
  '9': ['.##.', '#..#', '.###', '...#', '###.'],
  ':': ['.', '#', '.', '#', '.'],
  '?': ['###', '..#', '.#.', '...', '.#.'],
  '!': ['#', '#', '#', '.', '#'],
  "'": ['#', '#', '.', '.', '.'],
  '-': ['...', '...', '###', '...', '...'],
  '♥': ['.#.#.', '#####', '#####', '.###.', '..#..'],
};

export const HOUSE_MESSAGES = {
  general: [
    'ХТО ЗНОВУ СВЕРДЛИТЬ',
    'ЛІФТ ДО 22:00',
    'ЗДАМ 1К БІЛЯ ЖАНДАРКИ',
    'НЕ ПАРКУЙСЯ НА ГАЗОНІ',
    'ЗАКРИЙТЕ ВІКНО ДУЄ',
    'ЧИЙ КІТ НА 14 ПОВЕРСІ',
    "СВІТЛО ДАЛИ В 3 ПІД'ЇЗДІ",
    'ПОШТОМАТ НЕ ВІДДАСТЬ',
    'ШАПКУ ВДЯГНИ',
  ],
  parkour: [
    'НЕ СТАВАЙ НА КОНДИЦІОНЕР',
    'ОБЕРЕЖНО МОКРА БІЛИЗНА',
    'ШАПКУ ВДЯГНИ',
    'ТУТ ТОБІ НЕ ЛІФТ',
    'ПОШТОМАТ НЕ ВІДДАСТЬ',
  ],
  fish: [
    'ЦАР КОРОП БАЧИВ ТЕБЕ',
    'КЛЮЄ НА ЖАНДАРЦІ?',
    'НЕ ГОДУЙ КОРОПА ХЛІБОМ',
  ],
  patrol: [
    'БУСИК БІЛЯ ДОМУ',
    'ТІКАЙ НА ДАХ',
    'ЛІСКА МІЦНІША ЗА БУС',
  ],
  night: [
    'ПРАЦЮЄ ППО',
    'ЗБІР НА ПЕРУН',
    'ТИХОЇ НОЧІ ПОЗНЯКИ',
    'ГРАФІК ЗМІНИЛИ ЗНОВУ',
    'ХТО НА ТУРЕЛІ КРАСАВА',
  ],
  stamps: [
    ['ШО', 'ТИ?'],
    ['ЧАЙ', 'Є?'],
    ['ДЕ', 'СВІТ'],
    ['ППО', 'ТУТ'],
    ['ЗБІР', 'РЕБ'],
    ['ПОЗ', '♥'],
    ['♥', 'КИЇВ'],
    ['404', 'СНУ'],
  ],
};

function measureLineCols(line) {
  let width = 0;
  for (const ch of line) {
    if (ch === ' ') {
      width += 2;
      continue;
    }
    const g = GLYPHS[ch];
    if (!g) continue;
    if (width > 0) width += 1;
    width += g[0].length;
  }
  return width;
}

export function encodeWindowMessage(lines, outBytes = new Uint8Array(BMP_W * BMP_H * 4)) {
  outBytes.fill(0);
  const rows = Array.isArray(lines) ? lines : [lines];
  const widths = rows.map(measureLineCols);
  const totalWidth = Math.min(BMP_W, Math.max(0, ...widths));
  let litPixels = 0;
  rows.forEach((line, rIdx) => {
    const yBase = rIdx * 6;
    let x = Math.floor((totalWidth - widths[rIdx]) * 0.5);
    let prevGlyph = false;
    for (const ch of line) {
      if (ch === ' ') {
        x += prevGlyph ? 3 : 2;
        prevGlyph = false;
        continue;
      }
      const g = GLYPHS[ch];
      if (!g) continue;
      if (prevGlyph) x += 1;
      const gw = g[0].length;
      for (let ry = 0; ry < 5; ry++) {
        if (yBase + ry >= BMP_H) continue;
        const rowStr = g[ry];
        for (let rx = 0; rx < gw; rx++) {
          if (rowStr[rx] !== '#' || x + rx >= BMP_W) continue;
          const idx = ((yBase + ry) * BMP_W + (x + rx)) * 4;
          outBytes[idx] = 255;
          outBytes[idx + 3] = 255;
          litPixels++;
        }
      }
      x += gw;
      prevGlyph = true;
    }
  });
  return { width: totalWidth, height: rows.length > 1 ? 11 : 5, litPixels, bytes: outBytes };
}

function createBlankBitmapTexture() {
  const tex = new THREE.DataTexture(new Uint8Array(BMP_W * BMP_H * 4), BMP_W, BMP_H, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

const VERTEX_HELPERS = /* glsl */`
varying vec3 vPozWindowGlow;
varying vec3 vPozWindowBackup;
varying vec3 vPozPanopticonGlow;
varying float vPozPanopticonDarken;
uniform vec3 uPanopticonOrigin;
uniform vec2 uPanopticonAxis;
uniform vec2 uPanopticonNormal;
uniform vec2 uPanopticonStep;
uniform vec4 uPanopticonBounds;
uniform vec3 uPanopticonScroll;
uniform sampler2D uPanopticonBitmap;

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

void pozApplyPanopticon(vec3 center, vec2 winNorm, inout vec3 mainGlow, inout vec3 backupGlow, out vec3 sigGlow, out float darken) {
  sigGlow = vec3(0.0);
  darken = 0.0;
  float strength = uPanopticonScroll.z;
  if (strength <= 0.005 || center.y < 7.0 || dot(winNorm, uPanopticonNormal) < 0.76) return;
  vec2 relXZ = center.xz - uPanopticonOrigin.xz;
  if (abs(dot(relXZ, uPanopticonNormal)) > 5.2) return;
  float gx = floor(dot(relXZ, uPanopticonAxis) / max(1.5, uPanopticonStep.x) + 0.5);
  float gy = floor((center.y - uPanopticonOrigin.y) / max(2.2, uPanopticonStep.y) + 0.5);
  if (gx < uPanopticonBounds.x || gx > uPanopticonBounds.y || gy < uPanopticonBounds.z || gy > uPanopticonBounds.w) return;
  float fade = 1.0 - strength;
  mainGlow *= fade;
  backupGlow *= fade;
  darken = 0.95 * strength;
  float textRows = uPanopticonScroll.y;
  float topRow = floor((textRows - 1.0) * 0.5 + 0.5);
  float rowIdx = topRow - gy;
  float colIdx = floor(gx + uPanopticonScroll.x + 0.001);
  if (rowIdx >= -0.1 && rowIdx < textRows - 0.1 && colIdx >= -0.1 && colIdx < 255.5) {
    vec2 uv = (vec2(colIdx, rowIdx) + 0.5) / vec2(256.0, 16.0);
    if (texture2D(uPanopticonBitmap, uv).r > 0.5) {
      float pulse = 0.92 + 0.08 * pozHash31(floor(center * 0.4));
      sigGlow = vec3(0.022, 0.48, 1.0) * (2.45 * strength * pulse);
    }
  }
}
`;

function vertexClassifySnippet(mode) {
  if (mode === 'landmark') {
    return /* glsl */`
vPozWindowGlow = vec3(0.0);
vPozWindowBackup = vec3(0.0);
vPozPanopticonGlow = vec3(0.0);
vPozPanopticonDarken = 0.0;
#ifdef USE_INSTANCING
  float pozDepth = length(vec3(instanceMatrix[2].xyz));
  if (pozDepth > 0.0265 && pozDepth < 0.034) {
    vec3 pozCenter = vec3(instanceMatrix[3].xyz);
    vec2 pozWinNorm = normalize(vec2(instanceMatrix[2].x, instanceMatrix[2].z) + vec2(1e-6, 0.0));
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
    pozApplyPanopticon(pozCenter, pozWinNorm, vPozWindowGlow, vPozWindowBackup, vPozPanopticonGlow, vPozPanopticonDarken);
  }
#endif
`;
  }
  const baseProb = mode === 'city-balcony' ? '0.20' : '0.38';
  const baseStrength = mode === 'city-balcony' ? '0.46' : '0.78';
  return /* glsl */`
vPozWindowGlow = vec3(0.0);
vPozWindowBackup = vec3(0.0);
vPozPanopticonGlow = vec3(0.0);
vPozPanopticonDarken = 0.0;
#ifdef USE_INSTANCING
  float pozCategory = clamp((length(vec3(instanceMatrix[2].xyz)) - 0.1) / 0.9, 0.0, 1.0);
  if (pozCategory > 0.02) {
    vec3 pozCenter = vec3(instanceMatrix[3].xyz);
    vec2 pozWinNorm = normalize(vec2(instanceMatrix[2].x, instanceMatrix[2].z) + vec2(1e-6, 0.0));
    float prob = ${baseProb} * pozCategory;
    float strength = pozCategory < 0.4 ? ${baseStrength} * 0.45 : ${baseStrength};
    pozComputeWindowGlow(pozCenter, prob, strength, 0.0, vPozWindowGlow, vPozWindowBackup);
    pozApplyPanopticon(pozCenter, pozWinNorm, vPozWindowGlow, vPozWindowBackup, vPozPanopticonGlow, vPozPanopticonDarken);
  }
#endif
`;
}

export function attachWindowGlowShader(material, mode) {
  const uniforms = {
    uWindowNight: { value: 0 },
    uWindowBackup: { value: 0 },
    uPanopticonOrigin: { value: new THREE.Vector3(0, -1000, 0) },
    uPanopticonAxis: { value: new THREE.Vector2(1, 0) },
    uPanopticonNormal: { value: new THREE.Vector2(0, 1) },
    uPanopticonStep: { value: new THREE.Vector2(3.35, 3.1) },
    uPanopticonBounds: { value: new THREE.Vector4(-7.35, 7.35, -3.35, 3.35) },
    uPanopticonScroll: { value: new THREE.Vector3(0, 5, 0) },
    uPanopticonBitmap: { value: createBlankBitmapTexture() },
  };
  material.userData.windowUniforms = uniforms;
  material.customProgramCacheKey = () => `poz-window-glow-${mode}-v4`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_HELPERS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertexClassifySnippet(mode)}`);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uWindowNight;\nuniform float uWindowBackup;\nvarying vec3 vPozWindowGlow;\nvarying vec3 vPozWindowBackup;\nvarying vec3 vPozPanopticonGlow;\nvarying float vPozPanopticonDarken;',
      )
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\ndiffuseColor.rgb *= (1.0 - vPozPanopticonDarken);',
      )
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vPozWindowGlow * uWindowNight + vPozWindowBackup * uWindowBackup + vPozPanopticonGlow;',
      );
  };
  return uniforms;
}

const WALL_MODES = new Set(['wallclimb', 'wallrun', 'swing', 'pull']);
const PATROL_ACTIVE = new Set(['arrive', 'chase', 'latch', 'drag']);
const tmpCamDir = new THREE.Vector3();

function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[j];
    if ((az > z) !== (bz > z) && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}

export function createPanopticonController(buildings = [], uniformSets = [], isLandmark = () => false, rng = Math.random) {
  const bitmapTex = createBlankBitmapTexture();
  for (const u of uniformSets) {
    if (u?.uPanopticonBitmap) u.uPanopticonBitmap.value = bitmapTex;
  }

  const faces = [];
  for (const b of buildings) {
    const ring = b.footprint || b.points;
    if (!ring || ring.length < 3 || (b.height || 0) < 28) continue;
    if (b.priority && b.priority !== 1) continue;
    if (buildingNightScale(b.building || b.type) < 0.8) continue;
    const landmark = Boolean(isLandmark(b.id));
    const floors = landmark ? Math.max(1, Math.round(b.height / 3.1)) : Math.min(40, Math.floor((b.height - 0.2) / 3.1));
    if (floors < 9) continue;
    const floorHeight = landmark ? b.height / floors : 3.1;
    const midFloor = Math.min(14, Math.max(4, Math.round(floors * 0.52)));
    const midY = (midFloor + 0.5) * floorHeight + 0.065;
    const bayDiv = landmark ? 3.1 : 3.4;
    // Merge adjacent nearly-collinear OSM segments so multi-bay KTU slabs form full facade walls.
    const raw = [];
    for (let i = 0; i < ring.length; i++) {
      const p0 = ring[i], p1 = ring[(i + 1) % ring.length];
      const dx = p1[0] - p0[0], dz = p1[1] - p0[1], len = Math.hypot(dx, dz);
      if (len < 2.5) continue;
      let nx = -dz / len, nz = dx / len;
      const mx = (p0[0] + p1[0]) * 0.5, mz = (p0[1] + p1[1]) * 0.5;
      if (pointInRing(mx + nx * 0.3, mz + nz * 0.3, ring)) { nx = -nx; nz = -nz; }
      const prev = raw[raw.length - 1];
      if (prev && prev.nx * nx + prev.nz * nz > 0.92 && Math.abs((mx - prev.sx) * prev.nx + (mz - prev.sz) * prev.nz) < 4.6) {
        prev.ex = p1[0]; prev.ez = p1[1]; prev.len += len;
        prev.edges.push({ sx: p0[0], sz: p0[1], ex: p1[0], ez: p1[1], len });
      } else {
        raw.push({ sx: p0[0], sz: p0[1], ex: p1[0], ez: p1[1], nx, nz, len, edges: [{ sx: p0[0], sz: p0[1], ex: p1[0], ez: p1[1], len }] });
      }
    }
    for (const seg of raw) {
      const dx = seg.ex - seg.sx, dz = seg.ez - seg.sz, span = Math.hypot(dx, dz);
      if (span < 15) continue;
      let ax = dx / span, az = dz / span;
      let fnx = -az, fnz = ax;
      if (fnx * seg.nx + fnz * seg.nz < 0) { fnx = -fnx; fnz = -fnz; }
      // Viewer-right tangent: cross(lookDir = -normal, up) = (fnz, -fnx)
      if (ax * fnz - az * fnx < 0) { ax = -ax; az = -az; }
      const samples = [];
      for (const e of seg.edges) {
        const ecols = Math.floor(e.len / bayDiv);
        for (let c = 0; c < ecols; c++) {
          const t = (c + 0.5) / ecols;
          const wx = e.sx + (e.ex - e.sx) * t, wz = e.sz + (e.ez - e.sz) * t;
          samples.push({ wx, wz, u: wx * ax + wz * az });
        }
      }
      samples.sort((a, b) => a.u - b.u);
      const colsList = [];
      for (const s of samples) {
        if (!colsList.length || s.u - colsList[colsList.length - 1].u > 1.6) colsList.push(s);
      }
      const cols = colsList.length;
      if (cols < 9) continue;
      const midIdx = Math.floor(cols / 2);
      const colStep = (colsList[cols - 1].u - colsList[0].u) / Math.max(1, cols - 1);
      faces.push({
        id: b.id,
        cx: colsList[midIdx].wx,
        cz: colsList[midIdx].wz,
        midY,
        floorHeight,
        floors,
        ax,
        az,
        nx: fnx,
        nz: fnz,
        cols,
        leftCols: midIdx,
        rightCols: cols - 1 - midIdx,
        colStep,
      });
    }
  }

  let activeFace = null;
  let strength = 0;
  let restCooldown = 0.45;
  let displayMode = null;
  let currentLabel = '';
  let currentCategory = '';
  let textRows = 5;
  let halfRows = 3;
  let msgWidth = 0;
  let scrollPos = 0;
  let scrollEnd = 0;
  let holdTimer = 0;
  let finishing = false;
  let lastFishCount = 0;
  let fishHighlightTimer = 0;
  let lastLabel = '';

  function pickDifferent(pool) {
    if (!pool.length) return '';
    if (pool.length === 1) return pool[0];
    for (let attempt = 0; attempt < 4; attempt++) {
      const item = pool[Math.floor(rng() * pool.length)];
      const label = Array.isArray(item) ? item.join(' / ') : item;
      if (label !== lastLabel) return item;
    }
    return pool[0];
  }

  function startMessage(face, playerState, dusk, night, blackout) {
    const inPatrol = PATROL_ACTIVE.has(playerState?.patrolPhase);
    const inFish = playerState?.mode === 'swim' || fishHighlightTimer > 0;
    const inParkour = WALL_MODES.has(playerState?.mode) || (playerState?.mode === 'air' && (playerState?.position?.y || 0) > 6);
    const inNight = night > 0.2 || blackout > 0.2 || Boolean(playerState?.turret);

    let category = 'general';
    if (inPatrol) category = 'patrol';
    else if (inFish) category = 'fish';
    else if (playerState?.turret) category = 'night';
    else if (inParkour && rng() < 0.72) category = 'parkour';
    else if (inNight && rng() < 0.72) category = 'night';

    let chosen = null;
    let isStamp = false;
    if (!inPatrol && !inFish && !playerState?.turret && face.floors >= 17 && face.cols >= 12 && rng() < 0.28) {
      const fitting = HOUSE_MESSAGES.stamps.filter(lines => Math.max(...lines.map(measureLineCols)) <= face.cols);
      if (fitting.length) {
        chosen = pickDifferent(fitting);
        isStamp = true;
        category = 'stamp';
      }
    }
    if (!chosen) {
      const pool = playerState?.turret
        ? ['ХТО НА ТУРЕЛІ КРАСАВА', 'ПРАЦЮЄ ППО', 'ЗБІР НА ПЕРУН']
        : HOUSE_MESSAGES[category] || HOUSE_MESSAGES.general;
      chosen = pickDifferent(pool);
    }

    const encoded = encodeWindowMessage(chosen, bitmapTex.image.data);
    bitmapTex.needsUpdate = true;
    activeFace = face;
    displayMode = isStamp ? 'stamp' : 'marquee';
    currentCategory = category;
    currentLabel = Array.isArray(chosen) ? chosen.join(' / ') : chosen;
    lastLabel = currentLabel;
    msgWidth = encoded.width;
    textRows = encoded.height;
    halfRows = textRows > 5 ? 6 : 4;
    finishing = false;
    if (isStamp) {
      const gxCenter = (face.rightCols - face.leftCols) * 0.5;
      scrollPos = Math.round((msgWidth - 1) * 0.5 - gxCenter);
      scrollEnd = scrollPos;
      holdTimer = 5.2;
    } else {
      scrollPos = -(face.rightCols - 1);
      scrollEnd = msgWidth + face.leftCols + 1;
      holdTimer = 0;
    }
  }

  function syncUniforms() {
    const scrollCol = Math.floor(scrollPos);
    for (const u of uniformSets) {
      if (!u) continue;
      if (activeFace) {
        u.uPanopticonOrigin?.value?.set(activeFace.cx, activeFace.midY, activeFace.cz);
        u.uPanopticonAxis?.value?.set(activeFace.ax, activeFace.az);
        u.uPanopticonNormal?.value?.set(activeFace.nx, activeFace.nz);
        u.uPanopticonStep?.value?.set(activeFace.colStep, activeFace.floorHeight);
        u.uPanopticonBounds?.value?.set(
          -activeFace.leftCols - 0.35,
          activeFace.rightCols + 0.35,
          -halfRows - 0.35,
          halfRows + 0.35,
        );
      }
      u.uPanopticonScroll?.value?.set(scrollCol, textRows, strength);
      if (u.uPanopticonStrength) u.uPanopticonStrength.value = strength;
    }
  }

  return {
    facesCount: faces.length,
    getState: () => ({
      towerId: activeFace?.id || null,
      mode: activeFace ? displayMode : null,
      text: activeFace ? currentLabel : '',
      category: activeFace ? currentCategory : '',
      cols: activeFace?.cols || 0,
      scroll: Math.floor(scrollPos),
      strength,
    }),
    update(dt, playerState, camera, dusk = 0, night = 0, blackout = 0) {
      const step = Math.max(0, Math.min(0.1, dt || 0));
      restCooldown = Math.max(0, restCooldown - step);
      fishHighlightTimer = Math.max(0, fishHighlightTimer - step);
      const fishNow = playerState?.fishCaught || 0;
      if (fishNow > lastFishCount) {
        fishHighlightTimer = 22;
        if (activeFace && currentCategory !== 'fish') finishing = true;
      }
      lastFishCount = fishNow;

      const pos = playerState?.position;
      if (!pos || !camera || !faces.length) {
        strength = Math.max(0, strength - step * 10);
        if (strength === 0) activeFace = null;
        syncUniforms();
        return;
      }
      camera.getWorldDirection(tmpCamDir);
      const camHLen = Math.hypot(tmpCamDir.x, tmpCamDir.z) || 1;
      const camHx = tmpCamDir.x / camHLen, camHz = tmpCamDir.z / camHLen;

      if (activeFace) {
        const dist = Math.hypot(activeFace.cx - pos.x, activeFace.cz - pos.z);
        const toHx = activeFace.cx - camera.position.x, toHz = activeFace.cz - camera.position.z;
        const toHLen = Math.hypot(toHx, toHz) || 1;
        const horizAlign = (toHx * camHx + toHz * camHz) / toHLen;
        const facingCos = ((pos.x - activeFace.cx) * activeFace.nx + (pos.z - activeFace.cz) * activeFace.nz) / (dist || 1);

        if (displayMode === 'marquee') {
          scrollPos += step * 5.4;
          if (scrollPos >= scrollEnd) finishing = true;
        } else {
          holdTimer -= step;
          if (holdTimer <= 0) finishing = true;
        }

        const stillVisible = facingCos > 0.46 && dist >= 18 && dist <= 255 && horizAlign > 0.12;
        if (!finishing && stillVisible) {
          strength = Math.min(1, strength + step * 2.6);
        } else {
          strength = Math.max(0, strength - step * (stillVisible ? 2.2 : 4.5));
          if (strength === 0) {
            activeFace = null;
            const urgent = PATROL_ACTIVE.has(playerState?.patrolPhase) || fishHighlightTimer > 0 || WALL_MODES.has(playerState?.mode) || night > 0.15 || dusk > 0.15;
            restCooldown = stillVisible ? (urgent ? 0.9 : 2.0) : 0.35;
          }
        }
      }

      if (!activeFace && restCooldown <= 0) {
        let best = null, bestScore = -Infinity;
        for (const f of faces) {
          const dist = Math.hypot(f.cx - pos.x, f.cz - pos.z);
          if (dist < 22 || dist > 230) continue;
          const facing = ((pos.x - f.cx) * f.nx + (pos.z - f.cz) * f.nz) / dist;
          if (facing < 0.68) continue;
          const toHx = f.cx - camera.position.x, toHz = f.cz - camera.position.z;
          const toHLen = Math.hypot(toHx, toHz) || 1;
          const horizAlign = (toHx * camHx + toHz * camHz) / toHLen;
          if (horizAlign < 0.32) continue;
          const widthBonus = Math.min(0.40, f.cols * 0.02);
          const score = facing * 1.65 + horizAlign * 1.55 + widthBonus - dist / 195;
          if (score > bestScore) { bestScore = score; best = f; }
        }
        if (best) {
          startMessage(best, playerState, dusk, night, blackout);
        }
      }

      syncUniforms();
    },
  };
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
