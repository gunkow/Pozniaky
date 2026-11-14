import test from 'node:test';
import assert from 'node:assert/strict';
import { locationName } from '../src/ui/hud.js';

test('location title follows a street or nearby shore instead of a distant lake',()=>{
  const city={roads:[{name:'Урлівська вулиця',points:[[-200,0],[300,0]]}],waterAreas:[{name:'Жандарка',points:[[0,100],[100,100],[100,200],[0,200]]}]};
  assert.equal(locationName(city,{x:50,z:5}),'Урлівська вулиця');
  assert.equal(locationName(city,{x:50,z:85}),'Жандарка');
  assert.equal(locationName(city,{x:50,z:150}),'Жандарка');
  assert.equal(locationName(city,{x:500,z:400}),'Над Позняками');
  assert.equal(locationName({}, {x:0,z:0}),'Над Позняками');
});
