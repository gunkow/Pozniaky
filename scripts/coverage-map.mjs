import { readFile, writeFile } from 'node:fs/promises';
import { BUILDING_STYLES } from '../src/world/facades.js';
import {
  BEACH_POLYGON,
  BRIDGE_ENDPOINTS,
  CUSTOM_MODELED_IDS,
  DNIPROVA_SCRUB_CENTER,
  FITNESS_CENTER,
  H16_PARKING_POLYGON,
  MCDONALDS_CENTER,
  NOVUS_CENTER,
  PLAYGROUND_CENTER,
  SCHOOL_CENTER,
  SCHOOL_FENCE_POLYGON,
  STOREFRONTS_URLIVSKA23_CENTER,
  URLIVSKA38_PARKING_POLYGON,
  USPENIE_CHURCH_CENTER,
  isPrivateSectorHouse,
  parkedCarPlacements,
} from '../src/world/places.js';

const data = JSON.parse(await readFile(new URL('../public/data/poz.json', import.meta.url), 'utf8'));
const parkedCars = parkedCarPlacements(data);

const UTILITY_IDS = new Set([...CUSTOM_MODELED_IDS].slice(53));

function classifyBuilding(b) {
  if (BUILDING_STYLES[b.id]) return 'facade';
  if (isPrivateSectorHouse(b)) return 'private';
  if (CUSTOM_MODELED_IDS.has(b.id)) {
    return UTILITY_IDS.has(b.id) ? 'utility' : 'commercial';
  }
  return b.priority === 1 ? 'p1Generic' : 'p2Generic';
}

const counts = {
  total: data.buildings.length,
  facade: 0,
  commercial: 0,
  private: 0,
  utility: 0,
  p1Generic: 0,
  p2Generic: 0,
};
for (const b of data.buildings) counts[classifyBuilding(b)]++;
counts.partial = counts.commercial + counts.private + counts.utility;

function makeProjector(bbox, rect) {
  const [minX, minZ, maxX, maxZ] = bbox;
  const scale = Math.min(rect.w / (maxX - minX), rect.h / (maxZ - minZ));
  const ox = rect.x + (rect.w - (maxX - minX) * scale) / 2;
  const oy = rect.y + (rect.h - (maxZ - minZ) * scale) / 2;
  return ([x, z]) => [+(ox + (x - minX) * scale).toFixed(1), +(oy + (z - minZ) * scale).toFixed(1)];
}

const ptsAttr = (pts, proj) => pts.map(p => proj(p).join(',')).join(' ');
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const allXs = data.boundary.map(p => p[0]), allZs = data.boundary.map(p => p[1]);
const areaKm2 = Math.abs(data.boundary.reduce((total, [x, z], i, ring) => {
  const [nextX, nextZ] = ring[(i + 1) % ring.length];
  return total + x * nextZ - nextX * z;
}, 0)) / 2e6;
const areaLabel = areaKm2.toFixed(1).replace('.', ',');
const fullBbox = [Math.min(...allXs) - 60, Math.min(...allZs) - 60, Math.max(...allXs) + 60, Math.max(...allZs) + 60];
const zoomBbox = [-1080, -1040, 690, 990];
const p1Bbox = [-765, -700, 655, 945];
const leftRect = { x: 28, y: 118, w: 630, h: 770 };
const rightRect = { x: 686, y: 118, w: 886, h: 770 };
const projFull = makeProjector(fullBbox, leftRect);
const projZoom = makeProjector(zoomBbox, rightRect);

function renderBasePanel(proj, clipId, rect, isZoom) {
  const out = [];
  out.push('<g clip-path="url(#' + clipId + ')">');
  out.push('<rect x="' + rect.x + '" y="' + rect.y + '" width="' + rect.w + '" height="' + rect.h + '" fill="#f1f3ee"/>');
  for (const g of data.green) {
    out.push('<polygon points="' + ptsAttr(g.points, proj) + '" fill="#e1ead9" opacity="0.72"/>');
  }
  for (const w of data.water) {
    out.push('<polygon points="' + ptsAttr(w.points, proj) + '" fill="#9ccadb" stroke="#7ab0c5" stroke-width="' + (isZoom ? 1.1 : 0.6) + '"/>');
  }
  for (const r of data.roads) {
    const major = ['primary', 'secondary', 'tertiary'].includes(r.type);
    if (!isZoom && !major) continue;
    const sw = isZoom ? (major ? 3.8 : 1.5) : 1.4;
    out.push('<polyline points="' + ptsAttr(r.points, proj) + '" fill="none" stroke="#ffffff" stroke-width="' + sw + '" stroke-linecap="round" stroke-linejoin="round" opacity="' + (major ? 0.95 : 0.7) + '"/>');
  }
  if (isZoom) {
    out.push('<polygon points="' + ptsAttr(SCHOOL_FENCE_POLYGON, proj) + '" fill="#d7e4ec" fill-opacity="0.55" stroke="#2d4c63" stroke-width="1.2" stroke-dasharray="4,3"/>');
    out.push('<polygon points="' + ptsAttr(H16_PARKING_POLYGON, proj) + '" fill="#d9e7dc" stroke="#2b6b43" stroke-width="1.3"/>');
    out.push('<polygon points="' + ptsAttr(URLIVSKA38_PARKING_POLYGON, proj) + '" fill="#d9e7dc" stroke="#2b6b43" stroke-width="1.2"/>');
    out.push('<polygon points="' + ptsAttr(BEACH_POLYGON, proj) + '" fill="#f0d799" stroke="#c59f4d" stroke-width="1.2"/>');
    const [ba, bb] = BRIDGE_ENDPOINTS.map(proj);
    out.push('<line x1="' + ba[0] + '" y1="' + ba[1] + '" x2="' + bb[0] + '" y2="' + bb[1] + '" stroke="#1f70b8" stroke-width="3.8" stroke-linecap="round"/>');
    out.push('<line x1="' + ba[0] + '" y1="' + ba[1] + '" x2="' + bb[0] + '" y2="' + bb[1] + '" stroke="#f2c636" stroke-width="1.6" stroke-dasharray="4,4" stroke-linecap="round"/>');
  }

  const order = ['p2Generic', 'p1Generic', 'utility', 'private', 'commercial', 'facade'];
  const tiers = Object.fromEntries(order.map(k => [k, []]));
  for (const b of data.buildings) tiers[classifyBuilding(b)].push(b);

  const styles = {
    p2Generic: { fill: '#cfd5d7', stroke: '#b3bbbe', sw: isZoom ? 0.55 : 0.35 },
    p1Generic: { fill: '#e5c99b', stroke: '#c49d68', sw: isZoom ? 0.85 : 0.45 },
    utility: { fill: '#28a49c', stroke: '#16635e', sw: isZoom ? 1.15 : 0.7 },
    private: { fill: '#8b5cf6', stroke: '#5528b8', sw: isZoom ? 1.25 : 0.8 },
    commercial: { fill: '#2b74c7', stroke: '#15427a', sw: isZoom ? 1.45 : 0.9 },
    facade: { fill: '#1f9d63', stroke: '#0f5736', sw: isZoom ? 1.55 : 0.95 },
  };
  for (const key of order) {
    const st = styles[key];
    for (const b of tiers[key]) {
      out.push('<polygon points="' + ptsAttr(b.points, proj) + '" fill="' + st.fill + '" stroke="' + st.stroke + '" stroke-width="' + st.sw + '"/>');
    }
  }

  if (!isZoom) {
    out.push('<polygon points="' + ptsAttr(data.boundary, proj) + '" fill="none" stroke="#c94a38" stroke-width="2" stroke-dasharray="7,5"/>');
    const [zx1, zy1] = proj([zoomBbox[0], zoomBbox[1]]);
    const [zx2, zy2] = proj([zoomBbox[2], zoomBbox[3]]);
    out.push('<rect x="' + zx1 + '" y="' + zy1 + '" width="' + (zx2 - zx1).toFixed(1) + '" height="' + (zy2 - zy1).toFixed(1) + '" fill="#1f9d63" fill-opacity="0.08" stroke="#166943" stroke-width="2" rx="4"/>');
  } else {
    const [px1, py1] = proj([p1Bbox[0], p1Bbox[1]]);
    const [px2, py2] = proj([p1Bbox[2], p1Bbox[3]]);
    out.push('<rect x="' + px1 + '" y="' + py1 + '" width="' + (px2 - px1).toFixed(1) + '" height="' + (py2 - py1).toFixed(1) + '" fill="none" stroke="#c94a38" stroke-width="1.6" stroke-dasharray="6,4" rx="6"/>');
    out.push('<text x="' + (px1 + 8) + '" y="' + (py1 + 16) + '" font-size="11" font-weight="700" fill="#a83525" stroke="#f1f3ee" stroke-width="3" paint-order="stroke">Межа зони P1 (304 / 304 = 100%)</text>');
    for (const c of parkedCars) {
      const [cx, cy] = proj([c.x, c.z]);
      out.push('<circle cx="' + cx + '" cy="' + cy + '" r="1.7" fill="#173826" stroke="#ffffff" stroke-width="0.5"/>');
    }
  }
  out.push('</g>');
  out.push('<rect x="' + rect.x + '" y="' + rect.y + '" width="' + rect.w + '" height="' + rect.h + '" rx="12" fill="none" stroke="#cfd6d2" stroke-width="1.5"/>');
  return out.join('\n');
}

const callouts = [
  { n: 1, pt: PLAYGROUND_CENTER, dx: -175, dy: -46, text: '1 · Старт, гірка, бабуся (№12)' },
  { n: 2, pt: FITNESS_CENTER, dx: -200, dy: -16, text: '2 · Тренажери у сітці' },
  { n: 3, pt: [-226, -78], dx: -205, dy: -34, text: '3 · Пляж Жандарки + лавки' },
  { n: 4, pt: DNIPROVA_SCRUB_CENTER, dx: -195, dy: 26, text: '4 · 50 садиб + зарості' },
  { n: 5, pt: [-545.3, -263.8], dx: -135, dy: 28, text: '5 · Міст «ЖАНДАРКА»' },
  { n: 6, pt: SCHOOL_CENTER, dx: -30, dy: -34, text: '6 · Школа №111 + садки' },
  { n: 7, pt: STOREFRONTS_URLIVSKA23_CENTER, dx: -25, dy: -28, text: '7 · Урлівська 1/8–44 + вітрини' },
  { n: 8, pt: NOVUS_CENTER, dx: 22, dy: 14, text: '8 · NOVUS ×6, VARUS, зупинки, 36 авто' },
  { n: 9, pt: USPENIE_CHURCH_CENTER, dx: -120, dy: 30, text: '9 · Храми + «Приозерний»' },
  { n: 10, pt: MCDONALDS_CENTER, dx: 18, dy: 16, text: '10 · McDonald’s, Пчілки («Традиція»), Ашан' },
  { n: 11, pt: [265, 705], dx: -180, dy: -22, text: '11 · Корона, Абрикос, Позняки-8' },
  { n: 12, pt: [-955, 253], dx: 16, dy: 24, text: '12 · Периметр P2: Набережна 19–25, Логос, Кн. Затон' },
];

const houseBadges = data.buildings
  .filter(b => BUILDING_STYLES[b.id] || (CUSTOM_MODELED_IDS.has(b.id) && b.address && !isPrivateSectorHouse(b)))
  .map(b => {
    const xs = b.points.map(p => p[0]), zs = b.points.map(p => p[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    const [px, py] = projZoom([cx, cz]);
    const num = (b.address || '').replace(/^.+\s+/, '');
    if (!num) return '';
    return '<text x="' + px + '" y="' + (py + 2.2).toFixed(1) + '" text-anchor="middle" font-size="6.8" font-weight="800" fill="#ffffff" stroke="#0d261a" stroke-width="1.8" paint-order="stroke">' + esc(num) + '</text>';
  }).join('\n');

const zoomPins = callouts.map(c => {
  const [px, py] = projZoom(c.pt);
  const boxW = Math.round(c.text.length * 6.0 + 16);
  const lx = Math.max(rightRect.x + 8, Math.min(rightRect.x + rightRect.w - boxW - 8, +(px + c.dx).toFixed(1)));
  const ly = Math.max(rightRect.y + 18, Math.min(rightRect.y + rightRect.h - 14, +(py + c.dy).toFixed(1)));
  const anchorX = lx + boxW / 2 < px ? lx + boxW : lx;
  return [
    '<line x1="' + px + '" y1="' + py + '" x2="' + anchorX.toFixed(1) + '" y2="' + ly + '" stroke="#1c2b33" stroke-width="1.15" opacity="0.82"/>',
    '<circle cx="' + px + '" cy="' + py + '" r="7.5" fill="#d9532f" stroke="#ffffff" stroke-width="1.6"/>',
    '<text x="' + px + '" y="' + (py + 3.2).toFixed(1) + '" text-anchor="middle" font-size="9.5" font-weight="bold" fill="#ffffff">' + c.n + '</text>',
    '<rect x="' + lx.toFixed(1) + '" y="' + (ly - 9.5).toFixed(1) + '" width="' + boxW + '" height="19" rx="5" fill="#1c2b33" fill-opacity="0.9"/>',
    '<text x="' + (lx + 8).toFixed(1) + '" y="' + (ly + 3.3).toFixed(1) + '" font-size="10.1" font-weight="600" fill="#f7f9f8">' + esc(c.text) + '</text>',
  ].join('\n');
}).join('\n');

const leftLabels = [
  { pt: [-160, 40], text: 'Детальна зона (P1 + периметр P2)' },
  { pt: [860, -140], text: 'Драгоманова (фон P2)' },
  { pt: [-960, 740], text: 'Південь Набережної (фон P2)' },
  { pt: [560, 1180], text: 'Позняки-схід / Бажана (фон P2)' },
  { pt: [-280, -1240], text: 'Здолбунівська північ (фон P2)' },
].map(l => {
  const [x, y] = projFull(l.pt);
  return '<text x="' + x + '" y="' + y + '" text-anchor="middle" font-size="11.2" font-weight="600" fill="#33434c" stroke="#f1f3ee" stroke-width="3.2" paint-order="stroke">' + esc(l.text) + '</text>';
}).join('\n');

const svg = [
  '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="980" viewBox="0 0 1600 980">',
  '<rect width="1600" height="980" fill="#faf9f5"/>',
  '<defs>',
  '  <clipPath id="clipFull"><rect x="' + leftRect.x + '" y="' + leftRect.y + '" width="' + leftRect.w + '" height="' + leftRect.h + '" rx="12"/></clipPath>',
  '  <clipPath id="clipZoom"><rect x="' + rightRect.x + '" y="' + rightRect.y + '" width="' + rightRect.w + '" height="' + rightRect.h + '" rx="12"/></clipPath>',
  '</defs>',
  '<g font-family="-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif">',
  '  <text x="28" y="42" font-size="26" font-weight="800" fill="#1d2b34">ПОЗНЯКИ: Висока напруга — карта покриття та облік деталізації</text>',
  '  <text x="28" y="68" font-size="14" fill="#55646d">Будівлі в poz.json: ' + counts.total + ' усього • ' + counts.facade + ' фасадів за фото (P1 + периметр P2) • ' + counts.partial + ' модельованих у places.js (' + counts.commercial + ' ТЦ/храми/кіоски + ' + counts.private + ' садиб + ' + counts.utility + ' ТП/павільйони) • ' + counts.p1Generic + ' типових P1 • ' + counts.p2Generic + ' фон P2</text>',
  '  <text x="' + (leftRect.x + 4) + '" y="106" font-size="15" font-weight="700" fill="#2a3b45">Весь ігровий контур (' + areaLabel + ' км²) — деталізовані та типові квартали</text>',
  '  <text x="' + (rightRect.x + 4) + '" y="106" font-size="15" font-weight="700" fill="#2a3b45">Опрацьоване ядро P1 (100% усіх 304 споруд) + прилеглий периметр P2 (65 споруд)</text>',
  renderBasePanel(projFull, 'clipFull', leftRect, false),
  leftLabels,
  renderBasePanel(projZoom, 'clipZoom', rightRect, true),
  houseBadges,
  zoomPins,
  '  <g transform="translate(28, 908)">',
  '    <rect x="0" y="0" width="1544" height="52" rx="10" fill="#ffffff" stroke="#d8deda"/>',
  '    <rect x="16" y="16" width="16" height="16" rx="4" fill="#1f9d63" stroke="#0f5736"/>',
  '    <text x="40" y="29" font-size="12.5" font-weight="600" fill="#22313a">Фото-фасад (' + counts.facade + ')</text>',
  '    <rect x="195" y="16" width="16" height="16" rx="4" fill="#2b74c7" stroke="#15427a"/>',
  '    <text x="219" y="29" font-size="12.5" font-weight="600" fill="#22313a">ТЦ / храми / школа / кіоски (' + counts.commercial + ')</text>',
  '    <rect x="468" y="16" width="16" height="16" rx="4" fill="#8b5cf6" stroke="#5528b8"/>',
  '    <text x="492" y="29" font-size="12.5" font-weight="600" fill="#22313a">Приватні садиби (' + counts.private + ')</text>',
  '    <rect x="688" y="16" width="16" height="16" rx="4" fill="#28a49c" stroke="#16635e"/>',
  '    <text x="712" y="29" font-size="12.5" font-weight="600" fill="#22313a">ТП / гаражі / павільйони (' + counts.utility + ')</text>',
  '    <circle cx="964" cy="24" r="7.5" fill="#d9532f"/>',
  '    <text x="978" y="29" font-size="12.5" font-weight="600" fill="#22313a">Сцени (12) + ' + parkedCars.length + ' авто</text>',
  '    <rect x="1152" y="16" width="16" height="16" rx="4" fill="#e5c99b" stroke="#c49d68"/>',
  '    <text x="1175" y="29" font-size="12.5" font-weight="600" fill="#22313a">Пропуски P1 (' + counts.p1Generic + ')</text>',
  '    <rect x="1312" y="16" width="16" height="16" rx="4" fill="#cfd5d7" stroke="#b3bbbe"/>',
  '    <text x="1335" y="29" font-size="12.5" font-weight="600" fill="#22313a">Фон P2: дальні (' + counts.p2Generic + ')</text>',
  '  </g>',
  '</g>',
  '</svg>',
].join('\n');

await writeFile(new URL('../docs/coverage-map.svg', import.meta.url), svg, 'utf8');
console.log('Generated docs/coverage-map.svg:', { ...counts, parkedCars: parkedCars.length });
