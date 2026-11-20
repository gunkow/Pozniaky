import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { HINT_TYPES, SPOT_CALLOUTS, actionHints, computeOffscreenDroneMarkers, computeOffscreenJarMarkers, crosshairHint, locationName } from '../src/ui/hud.js';
import { renderSpotCalloutsHTML, updateSpotCalloutElement } from '../src/ui/hints.js';

test('location title follows a street or nearby shore instead of a distant lake',()=>{
  const city={roads:[{name:'Урлівська вулиця',points:[[-200,0],[300,0]]}],waterAreas:[{name:'Жандарка',points:[[0,100],[100,100],[100,200],[0,200]]}]};
  assert.equal(locationName(city,{x:50,z:5}),'Урлівська вулиця');
  assert.equal(locationName(city,{x:50,z:85}),'Жандарка');
  assert.equal(locationName(city,{x:50,z:150}),'Жандарка');
  assert.equal(locationName(city,{x:500,z:400}),'Над Позняками');
  assert.equal(locationName({}, {x:0,z:0}),'Над Позняками');
});

test('actionHints stays empty during ordinary walking and surfaces contextual actions when available', () => {
  assert.deepEqual(actionHints({ grounded: true, actions: { tether: true } }), []);

  const nearWall = actionHints({
    grounded: false,
    actions: { wallClimb: true, tetherBurst: true, tether: false },
  });
  assert.deepEqual(
    nearWall.map((item) => [item.id, item.key, item.featured]),
    [
      ['wallClimb', 'Space', true],
    ],
  );

  const tethered = actionHints({ actions: { tetherBurst: true } });
  assert.deepEqual(tethered.map(({ id, key }) => [id, key]), [['tether-burst', 'W + Space']]);

  const climbingBoxer = actionHints({
    grounded: false,
    actions: { wallClimbing: true, tether: true },
  }, '', 'boxer');
  assert.ok(climbingBoxer.some((item) => item.id === 'wallClimbing' && item.key === 'WASD'));
  assert.ok(climbingBoxer.some((item) => item.id === 'wallDrop' && item.key === 'Space'));
  assert.ok(climbingBoxer.some((item) => item.id === 'tether' && item.label.includes('бинтом')));

  const feeder = actionHints({ grounded: true, actions: {} }, 'E — насипати зерна голубам');
  assert.deepEqual(feeder, [{ id: 'interact', key: 'E', label: 'насипати зерна голубам', featured: true }]);

  const grabbedOpen = actionHints({ grabbed: true, mode: 'dragged', grounded: true, actions: {} });
  assert.deepEqual(
    grabbedOpen.map((item) => [item.id, item.key, item.featured]),
    [
      ['grab-struggle', 'WASD + Space', true],
    ],
  );

  const grabbedNearRoof = actionHints({ grabbed: true, mode: 'dragged', grounded: true, actions: { tether: true } });
  assert.deepEqual(
    grabbedNearRoof.map((item) => [item.id, item.key, item.featured]),
    [
      ['grab-tether', 'ЛКМ', true],
      ['grab-struggle', 'WASD + Space', false],
    ],
  );

  const onTurret = actionHints({ mode: 'turret', turret: { missiles: 2 }, actions: {} });
  assert.deepEqual(
    onTurret.map((item) => [item.id, item.key, item.featured]),
    [
      ['turret-fire', 'ЛКМ', true],
      ['turret-missile', 'ПКМ', true],
      ['turret-zoom', 'Shift', false],
    ],
  );
});

test('computeOffscreenDroneMarkers points toward off-screen and behind Shaheds while ignoring visible ones', () => {
  const camera = new THREE.PerspectiveCamera(64, 16 / 9, 0.12, 6000);
  camera.position.set(0, 50, 0);
  // Looking along +Z: camera right is -X, camera left is +X, behind is -Z
  camera.lookAt(0, 50, 100);
  camera.updateMatrixWorld();

  const playerPos = new THREE.Vector3(0, 50, 0);
  const drones = [
    { x: 0, y: 50, z: 120, diving: false },        // directly in front -> on-screen, omitted
    { x: -80, y: 50, z: -90, diving: false },      // behind and to the right (-X)
    { x: 90, y: 50, z: 10, diving: true },         // off-screen to the left (+X) and diving
    { x: 0, y: 140, z: 0, diving: false },         // straight overhead (+Y)
    { x: 0, y: 50, z: -600, diving: false },       // out of range (>420m), omitted
  ];

  const markers = computeOffscreenDroneMarkers(drones, playerPos, camera);
  assert.equal(markers.length, 3, 'omits on-screen and out-of-range drones');
  assert.equal(markers[0].diving, true, 'prioritizes diving threat first');
  assert.ok(markers[0].ux < -0.9, `left drone points left (ux=${markers[0].ux.toFixed(2)})`);

  const overhead = markers.find(m => Math.abs(m.uy + 1) < 0.05);
  assert.ok(overhead, 'overhead off-screen drone points up (uy = -1)');
  assert.ok(Math.abs(overhead.angle) < 0.05, 'overhead chevron points straight up (angle ~ 0)');

  const behindRight = markers.find(m => m.ux > 0.9);
  assert.ok(behindRight, 'behind-right drone points right (ux > 0.9) so player turns right');
  assert.ok(behindRight.angle > Math.PI * 0.45 && behindRight.angle < Math.PI * 0.55);
});

test('the off-screen Mega Shahed keeps its marker ahead of nearby threats', () => {
  const camera = new THREE.PerspectiveCamera(64, 16 / 9, 0.12, 6000);
  camera.lookAt(0, 0, 1);
  camera.updateMatrixWorld();
  const boss = { x: -120, y: 50, z: -550, mega: true };
  const regular = { x: 60, y: 20, z: -40, diving: true };
  const markers = computeOffscreenDroneMarkers([regular, boss], new THREE.Vector3(), camera, { maxMarkers: 1 });
  assert.equal(markers.length, 1);
  assert.equal(markers[0].mega, true);
  assert.ok(markers[0].ux > 0 && markers[0].uy < 0);
});

test('computeOffscreenJarMarkers points toward off-screen daytime jars and preserves window metadata', () => {
  const camera = new THREE.PerspectiveCamera(64, 16 / 9, 0.12, 6000);
  camera.position.set(0, 20, 0);
  camera.lookAt(0, 20, 100);
  camera.updateMatrixWorld();

  const playerPos = new THREE.Vector3(0, 20, 0);
  const jars = [
    { x: 0, y: 20, z: 90, kind: 'courtyard' },
    { x: 110, y: 24, z: 0, kind: 'window' },
    { x: -160, y: 12, z: -40, kind: 'courtyard' },
  ];

  const markers = computeOffscreenJarMarkers(jars, playerPos, camera);
  assert.equal(markers.length, 2, 'omits on-screen jar');
  assert.equal(markers[0].kind, 'window');
  assert.ok(markers[0].ux < -0.9, 'left window jar points left');
  assert.equal(markers[1].kind, 'courtyard');
  assert.ok(markers[1].ux > 0.9, 'right courtyard jar points right');
});

test('crosshairHint surfaces wall attach, climbing, mantle, and hides in non-parkour modes', () => {
  assert.equal(crosshairHint({ grounded: true, actions: { tether: true } }), null);
  assert.equal(crosshairHint({ mode: 'turret', actions: { wallClimb: true } }), null);
  assert.equal(crosshairHint({ grabbed: true, actions: { wallClimb: true } }), null);

  const groundWall = crosshairHint({ grounded: true, actions: { wallClimb: true } });
  assert.equal(groundWall.id, 'wallClimb');
  assert.equal(groundWall.key, 'W + Space');

  const airWall = crosshairHint({ grounded: false, actions: { wallClimb: true } });
  assert.equal(airWall.id, 'wallClimb');
  assert.equal(airWall.key, 'Space');

  const climbing = crosshairHint({ grounded: false, actions: { wallClimb: true, wallClimbing: true } });
  assert.equal(climbing.id, 'wallClimbing');
  assert.equal(climbing.key, 'WASD');
  assert.equal(climbing.secondaryKey, 'Space');

  const roof = crosshairHint({ grounded: false, actions: { mantle: true, wallClimb: true } });
  assert.equal(roof.id, 'mantle');
  assert.equal(roof.key, 'W + Space');
});

test('fishing prompts show the action without promising growth', () => {
  const cast = { actions: { fish: true } };
  const bite = { ...cast, fishingPhase: 'bite' };
  assert.equal(crosshairHint(cast)?.label, 'Ловити рибу');
  assert.equal(actionHints(bite)[0]?.label, 'КЛЮЄ! Підсікти рибу');
});

test('actionHints surfaces hand launch at night and the menu keeps the guide open beside settings', async () => {
  const dayWithMavics = actionHints(
    { grounded: true, actions: { tether: true } },
    '',
    'lera',
    { phase: 'day', missiles: 2, canHandLaunch: false },
  );
  assert.deepEqual(dayWithMavics, []);

  const nightWithMavics = actionHints(
    { grounded: true, mode: 'ground', actions: { tether: true } },
    '',
    'lera',
    { phase: 'night', missiles: 2, canHandLaunch: true },
  );
  assert.deepEqual(
    nightWithMavics.map((item) => [item.id, item.key, item.featured]),
    [['hand-mavic', 'ПКМ', true]],
  );
  assert.ok(nightWithMavics[0].label.includes('Шершень'));
  assert.ok(nightWithMavics[0].label.includes('×2'));

  const onTurret = actionHints({ mode: 'turret', turret: { missiles: 1 }, actions: {} });
  const turretMavic = onTurret.find((item) => item.id === 'turret-missile');
  assert.ok(turretMavic?.label.includes('Шершень'));

  const { readFile } = await import('node:fs/promises');
  const hudSrc = await readFile(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
  assert.ok(hudSrc.includes('Дрон «Шершень»'), 'dashboard/menu uses Дрон «Шершень»');
  assert.match(hudSrc, /<aside class="menu-side menu-guide" aria-labelledby="guide-title">[\s\S]*?<h3>Клавіші<\/h3>[\s\S]*?<h3>Як це працює<\/h3>/);
  assert.match(hudSrc, /class="mission-card mission-day"[\s\S]*?<strong>Удень<\/strong>[\s\S]*?class="mission-card mission-night"[\s\S]*?<strong>Уночі<\/strong>/);
  assert.match(hudSrc, /<details class="settings"><summary>Налаштування<\/summary>[\s\S]*?<\/details>\s*<\/section>\s*<aside class="menu-side menu-guide"/);
  assert.ok(hudSrc.includes('Запусти «Шершень» із руки вночі'));
  assert.equal(hudSrc.includes('Мавік'), false, 'no leftover Mavic strings in hud.js');
  assert.equal(hudSrc.includes('Перун'), false, 'no leftover Perun missile strings in hud.js');
});

test('HINT_TYPES and patrolSpot callout define first-time patrol grab hint projected above the hero', () => {
  assert.ok(HINT_TYPES.spotCallout && HINT_TYPES.actionList && HINT_TYPES.crosshair && HINT_TYPES.interaction);
  assert.ok(SPOT_CALLOUTS.patrolSpot, 'patrolSpot defined in SPOT_CALLOUTS');
  const rendered = renderSpotCalloutsHTML();
  assert.ok(rendered.includes('id="patrol-spot-marker"'));
  assert.ok(rendered.includes('СХОПИЛИ ТЦК!'));
  assert.ok(rendered.includes('Зривай хватку'));

  const camera = new THREE.PerspectiveCamera(61, 16 / 9, 0.12, 6000);
  camera.position.set(0, 3, -8);
  camera.lookAt(0, 1.8, 0);
  camera.updateMatrixWorld();
  const classes = new Set(['is-active']);
  const el = {
    hidden: true,
    style: { left: '', top: '' },
    classList: {
      toggle(cls, on) { if (on) classes.add(cls); else classes.delete(cls); },
      remove(...list) { list.forEach((c) => classes.delete(c)); },
    },
  };
  updateSpotCalloutElement(el, SPOT_CALLOUTS.patrolSpot, { position: [0, 1, 0], height: 0.9 }, camera, 1000, 6000);
  assert.equal(el.hidden, false);
  assert.equal(classes.has('is-offscreen'), false);
  assert.ok(parseFloat(el.style.left) > 45 && parseFloat(el.style.left) < 55);
  updateSpotCalloutElement(el, SPOT_CALLOUTS.patrolSpot, { position: [0, 1, 0], height: 0.9 }, camera, 7000, 6000);
  assert.equal(el.hidden, true);
});
