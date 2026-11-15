import { readFile, writeFile } from 'node:fs/promises';
import { BUILDING_STYLES } from '../src/world/facades.js';
import {
  BEACH_POLYGON,
  BRIDGE_ENDPOINTS,
  DNIPROVA_SCRUB_CENTER,
  FITNESS_CENTER,
  H16_PARKING_POLYGON,
  PLAYGROUND_CENTER,
  SCHOOL_CENTER,
  SCHOOL_FENCE_POLYGON,
  STOREFRONTS_URLIVSKA23_CENTER,
  URLIVSKA38_PARKING_POLYGON,
  parkedCarPlacements,
} from '../src/world/places.js';

const data = JSON.parse(await readFile(new URL('../public/data/poz.json', import.meta.url), 'utf8'));
const PARTIAL_CUSTOM_IDS = new Set([
  'relation/2029380/0',
  'way/133846450',
  'way/149100370',
  'way/336649892',
  'way/177596907',
]);

const parkedCars = parkedCarPlacements(data);
const counts = { total: data.buildings.length, facade: 0, partial: 0, p1Generic: 0, p2Generic: 0 };
for (const b of data.buildings) {
  if (BUILDING_STYLES[b.id]) counts.facade++;
  else if (PARTIAL_CUSTOM_IDS.has(b.id)) counts.partial++;
  else if (b.priority === 1) counts.p1Generic++;
  else counts.p2Generic++;
}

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
const fullBbox = [Math.min(...allXs) - 60, Math.min(...allZs) - 60, Math.max(...allXs) + 60, Math.max(...allZs) + 60];
const zoomBbox = [-875, -525, 225, 265];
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
    out.push('<polygon points="' + ptsAttr(w.points, proj) + '" fill="#9ccadb" stroke="#7ab0c5" stroke-width="' + (isZoom ? 1.2 : 0.6) + '"/>');
  }
  for (const r of data.roads) {
    const major = ['primary', 'secondary', 'tertiary'].includes(r.type);
    if (!isZoom && !major) continue;
    const sw = isZoom ? (major ? 4.2 : 1.7) : 1.4;
    out.push('<polyline points="' + ptsAttr(r.points, proj) + '" fill="none" stroke="#ffffff" stroke-width="' + sw + '" stroke-linecap="round" stroke-linejoin="round" opacity="' + (major ? 0.95 : 0.7) + '"/>');
  }
  if (isZoom) {
    out.push('<polygon points="' + ptsAttr(SCHOOL_FENCE_POLYGON, proj) + '" fill="#d7e4ec" fill-opacity="0.55" stroke="#2d4c63" stroke-width="1.4" stroke-dasharray="4,3"/>');
    out.push('<polygon points="' + ptsAttr(H16_PARKING_POLYGON, proj) + '" fill="#d9e7dc" stroke="#2b6b43" stroke-width="1.5"/>');
    out.push('<polygon points="' + ptsAttr(URLIVSKA38_PARKING_POLYGON, proj) + '" fill="#d9e7dc" stroke="#2b6b43" stroke-width="1.4"/>');
    out.push('<polygon points="' + ptsAttr(BEACH_POLYGON, proj) + '" fill="#f0d799" stroke="#c59f4d" stroke-width="1.3"/>');
    const [ba, bb] = BRIDGE_ENDPOINTS.map(proj);
    out.push('<line x1="' + ba[0] + '" y1="' + ba[1] + '" x2="' + bb[0] + '" y2="' + bb[1] + '" stroke="#1f70b8" stroke-width="4.2" stroke-linecap="round"/>');
    out.push('<line x1="' + ba[0] + '" y1="' + ba[1] + '" x2="' + bb[0] + '" y2="' + bb[1] + '" stroke="#f2c636" stroke-width="1.8" stroke-dasharray="4,4" stroke-linecap="round"/>');
  }
  const tiers = [[], [], [], []];
  for (const b of data.buildings) {
    if (BUILDING_STYLES[b.id]) tiers[3].push(b);
    else if (PARTIAL_CUSTOM_IDS.has(b.id)) tiers[2].push(b);
    else if (b.priority === 1) tiers[1].push(b);
    else tiers[0].push(b);
  }
  const styles = [
    { fill: '#c9cfd1', stroke: '#aeb6b9', sw: isZoom ? 0.6 : 0.35 },
    { fill: '#e5c99b', stroke: '#c49d68', sw: isZoom ? 0.85 : 0.45 },
    { fill: '#3d8bc9', stroke: '#1b4f7a', sw: isZoom ? 1.5 : 0.9 },
    { fill: '#1f9d63', stroke: '#0f5736', sw: isZoom ? 1.7 : 1.0 },
  ];
  tiers.forEach((list, idx) => {
    const st = styles[idx];
    for (const b of list) {
      out.push('<polygon points="' + ptsAttr(b.points, proj) + '" fill="' + st.fill + '" stroke="' + st.stroke + '" stroke-width="' + st.sw + '"/>');
    }
  });
  if (!isZoom) {
    out.push('<polygon points="' + ptsAttr(data.boundary, proj) + '" fill="none" stroke="#c94a38" stroke-width="2" stroke-dasharray="7,5"/>');
    const [zx1, zy1] = proj([zoomBbox[0], zoomBbox[1]]);
    const [zx2, zy2] = proj([zoomBbox[2], zoomBbox[3]]);
    out.push('<rect x="' + zx1 + '" y="' + zy1 + '" width="' + (zx2 - zx1).toFixed(1) + '" height="' + (zy2 - zy1).toFixed(1) + '" fill="#1f9d63" fill-opacity="0.08" stroke="#166943" stroke-width="2" rx="4"/>');
  } else {
    for (const c of parkedCars) {
      const [cx, cy] = proj([c.x, c.z]);
      out.push('<circle cx="' + cx + '" cy="' + cy + '" r="2.3" fill="#234d36" stroke="#ffffff" stroke-width="0.6"/>');
    }
  }
  out.push('</g>');
  out.push('<rect x="' + rect.x + '" y="' + rect.y + '" width="' + rect.w + '" height="' + rect.h + '" rx="12" fill="none" stroke="#cfd6d2" stroke-width="1.5"/>');
  return out.join('\n');
}

const callouts = [
  { n: 1, pt: PLAYGROUND_CENTER, dx: -165, dy: -42, text: '1 · Старт, гірка, бабуся й голуби (№12)' },
  { n: 2, pt: FITNESS_CENTER, dx: -212, dy: -12, text: '2 · Тренажери у зеленій сітці' },
  { n: 3, pt: [-226, -78], dx: -206, dy: -32, text: '3 · Пляж Жандарки + мангал' },
  { n: 4, pt: DNIPROVA_SCRUB_CENTER, dx: -115, dy: 30, text: '4 · Зарості й стовпи на Дніпровій' },
  { n: 5, pt: [-545.3, -263.8], dx: 14, dy: 8, text: '5 · Міст «ЖАНДАРКА»' },
  { n: 6, pt: SCHOOL_CENTER, dx: 16, dy: -18, text: '6 · Школа №111, плац і поля' },
  { n: 7, pt: STOREFRONTS_URLIVSKA23_CENTER, dx: 8, dy: 36, text: '7 · Вітрини Урлівської, 23 / 40' },
  { n: 8, pt: [92, -212], dx: -248, dy: 64, text: '8 · Стоянка, будка, шлагбаум + 36 авто' },
];

const houseBadges = data.buildings
  .filter(b => BUILDING_STYLES[b.id] || (PARTIAL_CUSTOM_IDS.has(b.id) && b.address))
  .map(b => {
    const xs = b.points.map(p => p[0]), zs = b.points.map(p => p[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    const [px, py] = projZoom([cx, cz]);
    const num = (b.address || '').replace(/^.+\s+/, '');
    if (!num) return '';
    return '<text x="' + px + '" y="' + (py + 3).toFixed(1) + '" text-anchor="middle" font-size="9.5" font-weight="800" fill="#ffffff" stroke="#0d261a" stroke-width="2.4" paint-order="stroke">' + esc(num) + '</text>';
  }).join('\n');

const zoomPins = callouts.map(c => {
  const [px, py] = projZoom(c.pt);
  const boxW = Math.round(c.text.length * 6.7 + 16);
  const lx = Math.max(rightRect.x + 8, Math.min(rightRect.x + rightRect.w - boxW - 8, +(px + c.dx).toFixed(1)));
  const ly = Math.max(rightRect.y + 18, Math.min(rightRect.y + rightRect.h - 14, +(py + c.dy).toFixed(1)));
  const anchorX = lx + boxW / 2 < px ? lx + boxW : lx;
  return [
    '<line x1="' + px + '" y1="' + py + '" x2="' + anchorX.toFixed(1) + '" y2="' + ly + '" stroke="#1c2b33" stroke-width="1.3" opacity="0.8"/>',
    '<circle cx="' + px + '" cy="' + py + '" r="8.5" fill="#d9532f" stroke="#ffffff" stroke-width="2"/>',
    '<text x="' + px + '" y="' + (py + 3.6).toFixed(1) + '" text-anchor="middle" font-size="10.5" font-weight="bold" fill="#ffffff">' + c.n + '</text>',
    '<rect x="' + lx.toFixed(1) + '" y="' + (ly - 11).toFixed(1) + '" width="' + boxW + '" height="21" rx="5" fill="#1c2b33" fill-opacity="0.9"/>',
    '<text x="' + (lx + 8).toFixed(1) + '" y="' + (ly + 3.5).toFixed(1) + '" font-size="11.2" font-weight="600" fill="#f7f9f8">' + esc(c.text) + '</text>',
  ].join('\n');
}).join('\n');

const leftLabels = [
  { pt: [-270, -140], text: 'Ядро Жандарки' },
  { pt: [760, -140], text: 'Драгоманова (generic)' },
  { pt: [-920, 620], text: 'Дніпровська наб. (generic)' },
  { pt: [320, 1080], text: 'Срібнокільська / Бажана (generic)' },
  { pt: [-280, -820], text: 'Здолбунівська північ (generic)' },
].map(l => {
  const [x, y] = projFull(l.pt);
  return '<text x="' + x + '" y="' + y + '" text-anchor="middle" font-size="11.5" font-weight="600" fill="#33434c" stroke="#f1f3ee" stroke-width="3.2" paint-order="stroke">' + esc(l.text) + '</text>';
}).join('\n');

const svg = [
  '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="980" viewBox="0 0 1600 980">',
  '<rect width="1600" height="980" fill="#faf9f5"/>',
  '<defs>',
  '  <clipPath id="clipFull"><rect x="' + leftRect.x + '" y="' + leftRect.y + '" width="' + leftRect.w + '" height="' + leftRect.h + '" rx="12"/></clipPath>',
  '  <clipPath id="clipZoom"><rect x="' + rightRect.x + '" y="' + rightRect.y + '" width="' + rightRect.w + '" height="' + rightRect.h + '" rx="12"/></clipPath>',
  '</defs>',
  '<g font-family="-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif">',
  '  <text x="28" y="42" font-size="26" font-weight="800" fill="#1d2b34">Коса над Позняками — карта покриття та облік деталізації</text>',
  '  <text x="28" y="68" font-size="14.5" fill="#55646d">Будівлі в poz.json: ' + counts.total + ' усього • ' + counts.facade + ' повних фасадів за фото • ' + counts.partial + ' точково доопрацьованих • ' + counts.p1Generic + ' типових P1 (generic) • ' + counts.p2Generic + ' фонових поза P1 (generic)</text>',
  '  <text x="' + (leftRect.x + 4) + '" y="106" font-size="15" font-weight="700" fill="#2a3b45">Весь ігровий контур (9,3 км²) — опрацьоване ядро vs generic-квартали</text>',
  '  <text x="' + (rightRect.x + 4) + '" y="106" font-size="15" font-weight="700" fill="#2a3b45">Збільшене ядро P1 (Жандарка · Григоренка · Урлівська · Школа №111)</text>',
  renderBasePanel(projFull, 'clipFull', leftRect, false),
  leftLabels,
  renderBasePanel(projZoom, 'clipZoom', rightRect, true),
  houseBadges,
  zoomPins,
  '  <g transform="translate(28, 908)">',
  '    <rect x="0" y="0" width="1544" height="52" rx="10" fill="#ffffff" stroke="#d8deda"/>',
  '    <rect x="16" y="16" width="18" height="18" rx="4" fill="#1f9d63" stroke="#0f5736"/>',
  '    <text x="42" y="30" font-size="13" font-weight="600" fill="#22313a">Фасад за фото (' + counts.facade + ')</text>',
  '    <rect x="208" y="16" width="18" height="18" rx="4" fill="#3d8bc9" stroke="#1b4f7a"/>',
  '    <text x="234" y="30" font-size="13" font-weight="600" fill="#22313a">Точковий 1-й поверх / школа (' + counts.partial + ')</text>',
  '    <circle cx="492" cy="25" r="8" fill="#d9532f"/>',
  '    <text x="507" y="30" font-size="13" font-weight="600" fill="#22313a">Опрацьовані наземні сцени (8) + ' + parkedCars.length + ' авто</text>',
  '    <rect x="810" y="16" width="18" height="18" rx="4" fill="#e5c99b" stroke="#c49d68"/>',
  '    <text x="836" y="30" font-size="13" font-weight="600" fill="#22313a">Generic P1: типові вікна/балкони (' + counts.p1Generic + ')</text>',
  '    <rect x="1148" y="16" width="18" height="18" rx="4" fill="#c9cfd1" stroke="#aeb6b9"/>',
  '    <text x="1174" y="30" font-size="13" font-weight="600" fill="#22313a">Generic поза P1: контур + дальня текстура (' + counts.p2Generic + ')</text>',
  '  </g>',
  '</g>',
  '</svg>',
].join('\n');

await writeFile(new URL('../docs/coverage-map.svg', import.meta.url), svg, 'utf8');
console.log('Generated docs/coverage-map.svg:', { ...counts, parkedCars: parkedCars.length });
