import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const CAR_STYLES = ['sedan', 'hatchback', 'crossover'];
// Rear edge of roof, base of rear window, roof height and roof half-width.
const rooflines = {
  sedan: [-.79, -1.43, .56, .64],
  hatchback: [-1.34, -1.78, .60, .69],
  crossover: [-1.55, -1.88, .66, .73],
};

function merge(parts) {
  const geometry = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  return geometry;
}

function box(w, h, d, x, y, z) {
  return new THREE.BoxGeometry(w, h, d).toNonIndexed().translate(x, y, z);
}

// Cross sections run counterclockwise looking from the nose, rear to front.
export function loft(rings, { openRear = false } = {}) {
  const positions = [];
  const add = (a, b, c) => positions.push(...a, ...b, ...c);
  const n = rings[0].length;
  for (let k = 1; k < rings.length; k++) {
    const a = rings[k - 1], b = rings[k];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      add(a[i], a[j], b[j]);
      add(a[i], b[j], b[i]);
    }
  }
  const rear = rings[0], front = rings.at(-1);
  for (let i = 1; i < n - 1; i++) {
    if (!openRear) add(rear[0], rear[i + 1], rear[i]);
    add(front[0], front[i], front[i + 1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}

function ring(z, w, bottom, top) {
  const bevel = Math.min(.065, (top - bottom) * .32);
  return [[-w + .06, bottom, z], [w - .06, bottom, z],
    [w, bottom + bevel, z], [w, top - bevel, z], [w - .075, top - .012, z],
    [w * .65, top, z], [-w * .65, top, z], [-w + .075, top - .012, z],
    [-w, top - bevel, z], [-w, bottom + bevel, z]];
}

function fender(end, deckStart) {
  const axle = 1.24, radius = .385;
  const sections = [[end > 0 ? .58 : .33, -.36], [axle - radius, -.36]];
  for (let i = 0; i <= 10; i++) {
    const a = i * Math.PI / 10;
    sections.push([axle - radius * Math.cos(a), -.31 + radius * Math.sin(a)]);
  }
  sections.push([axle + radius, -.36], [1.82, -.35], [1.96, -.30]);
  const rings = sections.map(([d, y]) => {
    const taper = Math.max(0, (d - 1.62) / .34);
    return ring(end * d, .905 - .10 * taper, y, .18 - (end > 0 ? .095 : .06) * taper);
  });
  if (end > 0) return loft(rings);
  // Narrow rear quarters leave a cargo well behind the seats and clearance over each tyre.
  const quarter = loft(rings.reverse().map(r => [ [ .69,r[0][1],r[0][2] ], ...r.slice(1,5),
    [.69,r[4][1],r[4][2]] ]));
  const otherQuarter = quarter.clone();
  reflect(otherQuarter);
  const tail = loft([ring(-1.96,.714,-.295,.12),ring(deckStart,.714,-.295,.165)]);
  return merge([quarter, otherQuarter, tail]);
}

function beam(a, b, width, depth) {
  const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b);
  const delta = end.clone().sub(start);
  const g = box(width, delta.length(), depth, 0, 0, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize()));
  return g.translate(...start.lerp(end, .5).toArray());
}

export function pane(a, b, c, d) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3));
  g.computeVertexNormals();
  return g;
}

function doorPane(side) {
  return pane([side*.835,.145,-.31], [side*.835,.145,.65],
    [side*.665,.54,.20], [side*.665,.54,-.31]);
}

export function buildDoorWindowGeometry(side) {
  return doorPane(side).translate(-side*.88, 0, -.58);
}

function door(side) {
  const section = z => [[.79,-.32,z],[.854,-.32,z],[.902,-.19,z],[.902,.08,z],[.84,.16,z],[.79,.16,z]];
  const panel = loft([section(-.318), section(.575)]);
  const mirror = new THREE.SphereGeometry(1, 12, 8).toNonIndexed().scale(.127,.064,.095).translate(.945,.20,.49);
  const g = merge([panel, mirror, box(.12,.045,.06,.87,.178,.48),
    box(.032,.031,.14,.908,.064,-.19), beam([.84,.15,-.315],[.67,.54,-.315],.048,.042)]
    .map(stripUV));
  if (side < 0) reflect(g);
  return g;
}

function stripUV(g) {
  g.deleteAttribute('uv');
  return g;
}

// Mirroring positions reverses winding. Keep the outside front-facing on both sides.
function reflect(g) {
  g.scale(-1, 1, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i += 3) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    p.setXYZ(i, p.getX(i+1), p.getY(i+1), p.getZ(i+1));
    p.setXYZ(i+1, x, y, z);
  }
  g.computeVertexNormals();
}

export function buildCarDoorGeometry(side) {
  return door(side).translate(-side*.88, 0, -.58);
}

export function buildCarChassisGeometry({ style = 'sedan', includeFrontDoors = false } = {}) {
  const [rear, base, height, width] = rooflines[style];
  const roof = loft([ring(rear-.06,width-.035,height-.057,height-.017),
    ring(rear+.12,width,height-.04,height+.035),ring(-.30,.69,.535,height+.045),
    ring(.22,.674,.531,.568),ring(.26,.655,.519,.549)]);
  const parts = [fender(1), fender(-1,base), roof, box(1.40,.10,2.90,0,-.37,-.48),
    box(1.62,.038,.11,0,.146,base)];
  for (const side of [-1,1]) {
    parts.push(box(.10,.09,.92,side*.82,-.352,.12),
      beam([side*.837,.146,.68],[side*.66,.537,.22],.058,.058),
    );
    const pillar = pane([.84,.15,base+.18], [.785,.15,base],
      [width-.046,height-.033,rear], [width,height-.032,rear+.13]);
    if (side < 0) reflect(pillar);
    parts.push(pillar);
    if (includeFrontDoors) parts.push(door(side));
    if (style === 'crossover') parts.push(beam([side*.53,height+.075,rear+.03],[side*.53,height+.075,-.32],.042,.042),
      box(.049,.07,.09,side*.53,height+.04,rear+.14),box(.049,.07,.09,side*.53,height+.04,-.39));
  }
  return merge(parts.map(stripUV));
}

export function buildCarGlassGeometry(style = 'sedan', includeFrontDoors = false) {
  const [rear, base, height, width] = rooflines[style];
  const parts = [pane([-.835,.145,.68],[.835,.145,.68],[.663,.537,.22],[-.663,.537,.22]),
    pane([.785,.15,base],[-.785,.15,base],[-width+.046,height-.033,rear],[width-.046,height-.033,rear])];
  for (const side of [-1,1]) {
    parts.push(pane([side*.84,.15,base+.18],[side*.835,.145,-.32],
      [side*.67,.54,-.32],[side*width,height-.032,rear+.13]));
    if (includeFrontDoors) parts.push(doorPane(side));
  }
  return merge(parts);
}

export function buildCarWheelGeometry() {
  const parts = [];
  function add(g, hex) {
    stripUV(g);
    const c = new THREE.Color(hex), colors = new Float32Array(g.attributes.position.count*3);
    for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
    g.setAttribute('color',new THREE.BufferAttribute(colors,3));
    parts.push(g);
  }
  function turned(profile, color) {
    const g = new THREE.LatheGeometry(profile.map(([x,r]) => new THREE.Vector2(r,x)), 20);
    add(g.toNonIndexed().rotateZ(-Math.PI/2), color);
  }
  turned([[-.105,.195],[-.112,.252],[-.094,.305],[-.071,.32],[.071,.32],[.094,.305],[.112,.252],[.105,.195]], '#24292c');
  turned([[-.107,.182],[-.11,.204],[-.086,.213],[.086,.213],[.11,.204],[.107,.182]], '#b6c2c8');
  add(new THREE.CylinderGeometry(.185,.185,.146,20).toNonIndexed().rotateZ(Math.PI/2),'#424b51');
  for (let k=0;k<7;k++) add(box(.215,.048,.16,0,0,.12).rotateX(k*Math.PI*2/7),'#b7c4cb');
  add(new THREE.CylinderGeometry(.058,.058,.224,12).toNonIndexed().rotateZ(Math.PI/2),'#929fa8');
  return merge(parts);
}

function pushColoredPart(parts, geo, hex, x, y, z, rx = 0, ry = 0, rz = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  const count = g.attributes.position.count;
  const c = new THREE.Color(hex);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  parts.push(g);
}

export function buildCarInteriorAndTrimGeometry() {
  const parts = [];
  // Cabin floor, center console, dashboard & LHD steering wheel (+X = left/driver side)
  pushColoredPart(parts, new THREE.BoxGeometry(1.52, 0.07, 1.54), '#1f2328', 0, -0.28, -0.18);
  pushColoredPart(parts, new THREE.BoxGeometry(0.22, 0.18, 0.86), '#292f36', 0, -0.17, 0.12);
  pushColoredPart(parts, new THREE.BoxGeometry(1.48, 0.26, 0.30), '#262c33', 0, 0.01, 0.52);
  pushColoredPart(parts, new THREE.BoxGeometry(0.38, 0.08, 0.14), '#1b2026', 0.36, 0.16, 0.48);
  pushColoredPart(parts, new THREE.BoxGeometry(0.22, 0.07, 0.03), '#4b748a', 0, 0.10, 0.36);
  pushColoredPart(parts, new THREE.CylinderGeometry(0.035, 0.035, 0.22, 6), '#1d2228', 0.36, 0.09, 0.42, 1.15, 0, 0);
  pushColoredPart(parts, new THREE.CylinderGeometry(0.145, 0.145, 0.032, 10), '#171a1f', 0.36, 0.13, 0.33, 1.15, 0, 0);
  for (const sx of [-0.36, 0.36]) {
    pushColoredPart(parts, new THREE.BoxGeometry(0.46, 0.11, 0.46), '#38404a', sx, -0.21, 0.04);
    pushColoredPart(parts, new THREE.BoxGeometry(0.44, 0.42, 0.11), '#434c58', sx, 0.02, -0.19, -0.14, 0, 0);
    pushColoredPart(parts, new THREE.BoxGeometry(0.23, 0.15, 0.085), '#2e353e', sx, 0.29, -0.23);
  }
  pushColoredPart(parts, new THREE.BoxGeometry(1.40, 0.14, 0.42), '#343b44', 0, -0.18, -0.68);
  pushColoredPart(parts, new THREE.BoxGeometry(1.38, 0.36, 0.12), '#3d4550', 0, 0.03, -0.88, -0.10, 0, 0);

  pushColoredPart(parts, new THREE.BoxGeometry(1.42,.035,.98), '#343a40', 0,.098,-1.40);
  // Radiator grille, chrome trim, lower air dam & rear diffuser
  pushColoredPart(parts, new THREE.BoxGeometry(0.88, 0.16, 0.05), '#1c2024', 0, -0.04, 1.955);
  pushColoredPart(parts, new THREE.BoxGeometry(0.84, 0.028, 0.06), '#d6dee4', 0, -0.02, 1.962);
  pushColoredPart(parts, new THREE.BoxGeometry(0.09, 0.065, 0.065), '#eef2f5', 0, -0.02, 1.968);
  pushColoredPart(parts, new THREE.BoxGeometry(1.16, 0.085, 0.05), '#1b1f23', 0, -0.31, 1.957);
  pushColoredPart(parts, new THREE.BoxGeometry(1.36, 0.09, 0.05), '#1e2328', 0, -0.32, -1.957);

  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) {
      const y = end > 0 ? -.02 : .02;
      pushColoredPart(parts, new THREE.BoxGeometry(.39,.136,.037), '#30363c', side*.62,y,end*1.96);
      pushColoredPart(parts, new THREE.BoxGeometry(.07,.084,.04), end > 0 ? '#dda057' : '#d03026', side*.774,y,end*1.971);
    }
  }
  for (const side of [-1, 1]) {
    pushColoredPart(parts, new THREE.BoxGeometry(.54,.012,.022), '#272e33', side*.36,.178,.658,-.38,side*.10);
    pushColoredPart(parts, new THREE.BoxGeometry(.031,.062,.23), '#a8302d', side*.842,.023,-1.83,0,side*.285);
    pushColoredPart(parts, new THREE.BoxGeometry(.031,.051,.21), '#e2ca89', side*.842,-.015,1.83,0,-side*.285);
  }
  // Lamp internals and the belt moulding catch light from street-level views.
  for (const side of [-1, 1]) {
    pushColoredPart(parts,new THREE.BoxGeometry(.27,.018,.017), '#ecf0e9',side*.62,.029,1.997);
    pushColoredPart(parts,new THREE.BoxGeometry(.038,.099,.017), '#afb8bc',side*.66,-.018,1.997);
    pushColoredPart(parts,new THREE.BoxGeometry(.20,.023,.017), '#df6552',side*.63,.059,-1.997);
    pushColoredPart(parts,new THREE.BoxGeometry(.025,.021,.48), '#737979',side*.905,.094,-.58);
  }
  // Ukrainian front & rear license plates with blue/yellow UA strip
  for (const dir of [1, -1]) {
    const pz = dir * 1.967;
    const bandX = -dir * 0.185;
    pushColoredPart(parts, new THREE.BoxGeometry(0.46, 0.115, 0.02), '#20252b', 0, -0.22, pz);
    pushColoredPart(parts, new THREE.BoxGeometry(0.43, 0.095, 0.026), '#f2f4ef', 0, -0.22, pz + dir * 0.003);
    pushColoredPart(parts, new THREE.BoxGeometry(0.055, 0.046, 0.03), '#1d5bbf', bandX, -0.197, pz + dir * 0.005);
    pushColoredPart(parts, new THREE.BoxGeometry(0.055, 0.046, 0.03), '#ffd500', bandX, -0.243, pz + dir * 0.005);
  }

  for (const sx of [-1, 1]) {
    pushColoredPart(parts, new THREE.BoxGeometry(.024, .036, .49), '#373e42', sx*.905,-.21,-.58);
    pushColoredPart(parts, new THREE.BoxGeometry(.029, .028, .13), '#778087', sx*.908,.047,-.76);
  }

  return merge(parts);
}
