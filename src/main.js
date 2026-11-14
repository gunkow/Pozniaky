import './style.css';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createCity } from './world/city.js';
import { createStreets } from './world/streets.js';
import { createHero } from './characters/hero.js';
import { createTraversal } from './player/traversal.js';
import { createLife } from './life/index.js';
import { createHUD } from './ui/hud.js';
import { createInput } from './input.js';
import { createFollowCamera } from './camera.js';
import { createSound } from './audio/sound.js';
import { fixedSteps, FIXED_STEP } from './runtime.js';

const canvas = document.querySelector('#game');
const host = document.querySelector('#interface');
const sound = createSound();
let paused = true, hasPlayed = false, ready = false, quality = 'high';
let renderer, scene, camera, world, city, streets, hero, player, follow, life, sun, sky;
let accumulator = 0, elapsed = 0, lastTime = 0, hudTime = 0, frame = 0;
let startYaw = 0.6;
let character = 'hero', characters;
const timings = [];
const metrics = { fps: 0, frameMs: 0, updateMs: 0, drawCalls: 0, triangles: 0 };

function pause() {
  if (!ready || paused) return;
  paused = true; input.clear(); sound.pause();
  hud.paused(true, hasPlayed);
  if (document.pointerLockElement) document.exitPointerLock();
}

async function start() {
  if (!ready) return;
  const captured = await input.capture();
  paused = false; hasPlayed = true; input.clear();
  hud.paused(false, true);
  try { await sound.start(); } catch { hud.toast('Звук недоступний. Гра працює без нього.'); }
  if (!captured) hud.toast('Огляд — утримуй середню кнопку миші. Esc — пауза.', 6);
}

function reset() {
  if (!player) return;
  player.reset(); life?.resetPlayer(); input.clear(); input.yaw = startYaw; input.pitch = -0.17;
  player.state.heading = startYaw; follow.reset();
  hud.toast(character === 'boxer' ? 'Повернулися на старт. Бинти заряджені.' : 'Повернулися на старт. Коса готова до польоту.');
}

function createPlayer() { return createTraversal({ world, RAPIER, camera, scene, city, input, character }); }

function setCharacter(value) {
  if (!ready || !characters[value] || value === character) return;
  pause(); hero.setVisible(false); player.dispose();
  character = value; hero = characters[value]; hero.setVisible(true);
  player = createPlayer(); reset();
  world.step(); player.afterStep(FIXED_STEP); hero.update(FIXED_STEP,player.state);
  hud.character(value); setupDebug();
}

function setQuality(value) {
  quality = value;
  if (!renderer) return;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, value === 'high' ? 1.5 : value === 'medium' ? 1 : 0.8));
  renderer.shadowMap.enabled = value !== 'low';
  city?.setQuality?.(value);
  resize();
}

const input = createInput(canvas, pause);
const hud = createHUD(host, { onStart: start, onReset: reset, onQuality: setQuality, onVolume: sound.volume, onCharacter: setCharacter });
hud.paused(true, false);

function resize() {
  if (!renderer || !camera) return;
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

function makeSky() {
  const geometry = new THREE.SphereGeometry(4500, 32, 16);
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { sun: { value: new THREE.Vector3(-0.55, 0.65, -0.28).normalize() } },
    vertexShader: `varying vec3 direction; void main(){direction=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec3 direction;uniform vec3 sun;
      float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
      void main(){vec3 d=normalize(direction);float h=max(0.,d.y);vec3 c=mix(vec3(.78,.86,.86),vec3(.37,.66,.80),pow(h,.45));
      float s=max(0.,dot(d,sun));c+=vec3(1.,.81,.48)*pow(s,700.)*.5;c+=vec3(.22,.16,.08)*pow(s,8.);
      vec2 p=d.xz/max(.13,d.y)*2.8;float n=noise(p)*.6+noise(p*2.1)*.28+noise(p*4.2)*.12;
      float cloud=smoothstep(.57,.77,n)*smoothstep(.04,.25,d.y)*.65;c=mix(c,vec3(.96,.96,.91),cloud);gl_FragColor=vec4(c,1.);}`,
  });
  const mesh = new THREE.Mesh(geometry, material); mesh.frustumCulled = false; mesh.renderOrder = -1; scene.add(mesh);
  return mesh;
}

function physicsStep(dt) {
  life.beforeStep(dt,player); player.update(dt); world.step(); player.afterStep(dt); life.afterStep(dt,player);
}

function render(now) {
  requestAnimationFrame(render);
  const dt = Math.min(0.1, lastTime ? (now - lastTime) / 1000 : FIXED_STEP);
  const rawDt = lastTime ? now - lastTime : 16.67;
  lastTime = now;
  if (!ready) return;
  const begin = performance.now();
  let landImpact = 0;
  if (!paused) {
    if (input.pressed.has('KeyR')) reset();
    if (input.pressed.has('KeyE')) life.interact(player.state);
    const result = fixedSteps(accumulator, dt, step => {
      physicsStep(step);
      landImpact = Math.max(landImpact, player.state.landImpact || 0);
    });
    accumulator = result.accumulator;
    if (result.steps) input.pressed.clear();
    elapsed += dt;
    player.state.landImpact = Math.max(player.state.landImpact || 0, landImpact);
    life.update(dt, player.state, elapsed);
    sound.update(dt, player.state);
    if (player.state.position.y < -20 || Math.abs(player.state.position.x) > 9000 || Math.abs(player.state.position.z) > 9000) reset();
  } else accumulator = 0;
  hero.update(dt, player.state);
  follow.update(dt, player);
  player.state.landImpact = 0;
  city.update(dt, player.state.position);
  streets.update(dt, player.state.position);
  const p = player.state.position;
  sun.position.set(p.x - 180, p.y + 250, p.z - 110); sun.target.position.set(p.x, p.y - 5, p.z);
  sky.position.copy(camera.position);
  if (now - hudTime > 95) { hud.update(player.state, now, life.getInteraction(player.state), camera); hudTime = now; }
  metrics.updateMs = performance.now() - begin;
  renderer.render(scene, camera);
  frame++;
  timings.push(rawDt); if (timings.length > 180) timings.shift();
  metrics.fps = Math.round(1000 / (timings.reduce((a, b) => a + b, 0) / timings.length));
  metrics.frameMs = performance.now() - begin;
  metrics.drawCalls = renderer.info.render.calls; metrics.triangles = renderer.info.render.triangles;
}

async function boot() {
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15;
    scene = new THREE.Scene(); scene.background = new THREE.Color('#c0d9dc');
    scene.fog = new THREE.Fog('#c0d9dc', 650, 3600);
    camera = new THREE.PerspectiveCamera(61, 1, 0.12, 6000); resize();
    const hemisphere = new THREE.HemisphereLight('#e6f5ff', '#6c7461', 1.65); scene.add(hemisphere);
    sun = new THREE.DirectionalLight('#fff0cc', 2.8); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -120, right: 120, top: 120, bottom: -120, near: 0.5, far: 700 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = -0.00012; sun.shadow.normalBias = 0.12; scene.add(sun, sun.target);
    sky = makeSky();
    hud.loading('Готуємо фізику польоту…', 0.12);
    await RAPIER.init();
    world = new RAPIER.World({ x: 0, y: -22, z: 0 }); world.timestep = FIXED_STEP;
    hud.loading('Розставляємо справжні будинки…', 0.3);
    city = await createCity({ scene, world, RAPIER, quality });
    streets = createStreets({ scene, world, RAPIER, city });
    hud.loading('Заплітаємо косу…', 0.63);
    const [heroine, boxer] = await Promise.all([createHero({ scene }),createHero({ scene, character: 'boxer' })]);
    characters = { hero: heroine, boxer }; boxer.setVisible(false); hero = heroine;
    player = createPlayer();
    follow = createFollowCamera(camera, world, RAPIER, input);
    world.step();
    const aim = city.spawnTarget || city.anchorPoints.filter(p => p.y > city.spawn.y + 5 && p.distanceTo(city.spawn) > 15 && p.distanceTo(city.spawn) < 120)
      .sort((a, b) => a.distanceTo(city.spawn) - b.distanceTo(city.spawn)).find(p => {
        const direction = p.clone().sub(city.spawn), distance = direction.length();
        const hit = world.castRay(new RAPIER.Ray(city.spawn, direction.normalize()), distance + 0.2, true, undefined, undefined, player.collider, player.body);
        return hit && city.colliderBuildings.has(hit.collider.handle) && Math.abs(hit.timeOfImpact - distance) < 0.6;
      });
    if (aim) input.yaw = Math.atan2(aim.x - city.spawn.x, aim.z - city.spawn.z);
    startYaw = input.yaw;
    player.state.heading = input.yaw;
    follow.update(FIXED_STEP, player);
    hud.loading('Будимо сусідів і голубів…', 0.86);
    life = createLife({ scene, city, world, RAPIER, onMessage: text => { hud.toast(text, 5); sound.coo(); } });
    life.update(0.016, player.state, 0);
    world.step(); player.afterStep(FIXED_STEP); hero.update(FIXED_STEP, player.state);
    ready = true; hud.ready(city, life.places); hud.paused(true, false); hud.loading('Можна летіти', 1);
    setupDebug();
    requestAnimationFrame(render);
  } catch (error) {
    console.error(error);
    hud.error(`Не вдалося відкрити район: ${error.message}. Перезавантаж сторінку. Якщо помилка повторюється — перевір локальний сервер.`);
  }
}

function setupDebug() {
  window.__POZ__ = {
    scene, world, streets, city, hero, player, input, camera, renderer, life,
    snapshot: () => ({ ready, paused, frame, quality, character, position: player.state.position.toArray(), velocity: player.state.velocity.toArray(), mode: player.state.mode,
      grounded: player.state.grounded, anchor: player.state.anchor?.toArray() || null, candidate: player.state.candidateAnchor?.toArray() || null,
      ropeLength: player.state.ropeLength, buildings: city.buildings.length, ...metrics, life: life.metrics() }),
    run() { paused = false; hasPlayed = true; hud.paused(false, true); },
    pause,
    reset,
    teleport(x, y, z) { player.reset(new THREE.Vector3(x, y, z)); life.resetPlayer(); follow.reset(); },
    look(yaw, pitch = input.pitch) { input.yaw = yaw; input.pitch = pitch; follow.reset(); follow.update(1, player); },
    step(seconds) { for (let i = 0; i < Math.round(seconds / FIXED_STEP); i++) physicsStep(FIXED_STEP); life.update(0, player.state, elapsed); hero.update(FIXED_STEP, player.state); follow.update(1, player); renderer.render(scene, camera); },
    setQuality,
    setCharacter,
    timings: () => timings.slice(),
  };
}

boot();
