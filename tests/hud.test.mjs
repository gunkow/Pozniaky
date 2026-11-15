import test from 'node:test';
import assert from 'node:assert/strict';
import { actionHints, locationName } from '../src/ui/hud.js';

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
    actions: { wallClimb: true, pull: false, tether: false },
  });
  assert.deepEqual(
    nearWall.map((item) => [item.id, item.key, item.featured]),
    [
      ['wallClimb', 'WASD + Space', true],
    ],
  );

  const climbingBoxer = actionHints({
    grounded: false,
    actions: { wallClimbing: true, tether: true },
  }, '', 'boxer');
  assert.ok(climbingBoxer.some((item) => item.id === 'wallClimbing' && item.key === 'Миша'));
  assert.ok(climbingBoxer.some((item) => item.id === 'tether' && item.label.includes('бинтом')));

  const feeder = actionHints({ grounded: true, actions: {} }, 'E — насипати зерна голубам');
  assert.deepEqual(feeder, [{ id: 'interact', key: 'E', label: 'насипати зерна голубам', featured: true }]);

  const charging = actionHints({ mode: 'slingshot', grounded: true, actions: {} });
  assert.deepEqual(
    charging.map((item) => [item.id, item.key, item.featured]),
    [
      ['slingshot-release', 'Відпустити ПКМ', true],
      ['slingshot-aim', 'Миша', false],
    ],
  );
});

