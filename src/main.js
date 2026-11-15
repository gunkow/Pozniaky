import './style.css';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createCity } from './world/city.js';
import { createStreets } from './world/streets.js';
import { createHero } from './characters/hero.js';
import { createTraversal } from './player/traversal.js';
import { createLife } from './life/index.js';
import { createDefense } from './defense/index.js';
import { createHUD } from './ui/hud.js';
import { createInput } from './input.js';
import { createFollowCamera } from './camera.js';
import { createSound } from './audio/sound.js';
import { fixedSteps, FIXED_STEP } from './runtime.js';

const canvas = document.querySelector('#game');
const host = document.querySelector('#interface');
const sound = createSound();
let paused = true, hasPlayed = false, ready = false, quality = 'high';
let renderer, scene, camera, world, city, streets, hero, player, follow, life, defense, sun, hemisphere, cameraFill, sky;
let accumulator = 0, elapsed = 0, lastTime = 0, hudTime = 0, frame = 0;
let startYaw = 0.6;
let character = 'hero', characters;
const timings = [];
const metrics = { fps: 0, frameMs: 0, updateMs: 0, drawCalls: 0, triangles: 0 };

const DAY_FOG = new THREE.Color('#c0d9dc');
const DUSK_FOG = new THREE.Color('#705366');
const NIGHT_FOG = new THREE.Color('#0c1726');
const DAY_SUN = new THREE.Color('#fff0cc');
const DUSK_SUN = new THREE.Color('#ff8f4c');
const NIGHT_SUN = new THREE.Color('#5a7fb0');
const DAY_HEMI_SKY = new THREE.Color('#e6f5ff');
const NIGHT_HEMI_SKY = new THREE.Color('#274060');
const DAY_HEMI_GND = new THREE.Color('#6c7461');
const NIGHT_HEMI_GND = new THREE.Color('#161f29');
const tmpColorA = new THREE.Color();
const tmpColorB = new THREE.Color();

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
  defense?.resetPlayer(player.state);
  player.reset(); life?.resetPlayer(); input.clear(); input.turretMode = false; input.yaw = startYaw; input.pitch = -0.17;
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
    uniforms: {
      sun: { value: new THREE.Vector3(-0.55, 0.65, -0.28).normalize() },
      night: { value: 0 },
      dusk: { value: 0 },
      flash: { value: 0 },
    },
    vertexShader: `varying vec3 direction; void main(){direction=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec3 direction;uniform vec3 sun;uniform float night;uniform float dusk;uniform float flash;
      float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
      void main(){vec3 d=normalize(direction);float h=max(0.,d.y);
      vec3 dayC=mix(vec3(.78,.86,.86),vec3(.37,.66,.80),pow(h,.45));
      vec3 duskC=mix(vec3(.88,.44,.28),vec3(.20,.19,.36),pow(h,.5));
      vec3 nightC=mix(vec3(.07,.12,.19),vec3(.02,.04,.09),pow(h,.55));
      vec3 c=mix(dayC,duskC,clamp(dusk,0.,1.));
      c=mix(c,nightC,clamp(night,0.,1.));
      float s=max(0.,dot(d,sun));
      c+=mix(vec3(1.,.81,.48),vec3(1.,.48,.24),dusk)*(1.-night*.85)*(pow(s,700.)*.5+pow(s,8.)*.22);
      if(night>.05){vec2 sp=floor(vec2(atan(d.x,d.z)*95.,d.y*160.));float st=step(.9935,hash(sp))*smoothstep(.04,.35,d.y);c+=vec3(.78,.86,1.)*st*night*.9;}
      vec2 p=d.xz/max(.13,d.y)*2.8;float n=noise(p)*.6+noise(p*2.1)*.28+noise(p*4.2)*.12;
      float cloud=smoothstep(.57,.77,n)*smoothstep(.04,.25,d.y)*mix(.65,.32,night);
      vec3 cloudCol=mix(vec3(.96,.96,.91),vec3(.88,.54,.44),dusk);
      cloudCol=mix(cloudCol,vec3(.14,.20,.29)+vec3(.65,.32,.12)*flash,night);
      c=mix(c,cloudCol,cloud);
      c+=vec3(.35,.18,.07)*flash*(1.-h*.6)*.5;
      gl_FragColor=vec4(c,1.);}`,
  });
  const mesh = new THREE.Mesh(geometry, material); mesh.frustumCulled = false; mesh.renderOrder = -1; scene.add(mesh);
  return mesh;
}

function updateAtmosphere(defenseState) {
  const night = defenseState?.nightFactor || 0;
  const dusk = defenseState?.duskFactor || 0;
  const blackout = defenseState?.blackoutFactor || 0;
  const flash = defenseState?.flashIntensity || 0;

  sky.material.uniforms.night.value = night;
  sky.material.uniforms.dusk.value = dusk;
  sky.material.uniforms.flash.value = flash;
  sky.material.uniforms.sun.value.set(-0.55, THREE.MathUtils.lerp(0.65, 0.14, dusk), -0.28).normalize();

  tmpColorA.copy(DAY_FOG).lerp(DUSK_FOG, dusk).lerp(NIGHT_FOG, night);
  scene.background.copy(tmpColorA);
  scene.fog.color.copy(tmpColorA);
  scene.fog.near = THREE.MathUtils.lerp(650, 380, night);
  scene.fog.far = THREE.MathUtils.lerp(3600, 2200, night);

  tmpColorA.copy(DAY_SUN).lerp(DUSK_SUN, dusk).lerp(NIGHT_SUN, night);
  sun.color.copy(tmpColorA);
  sun.intensity = THREE.MathUtils.lerp(2.8, 0.58, night) + flash * 0.8;
  cameraFill.intensity = THREE.MathUtils.lerp(1.25, 0.16, night);

  tmpColorA.copy(DAY_HEMI_SKY).lerp(NIGHT_HEMI_SKY, night);
  tmpColorB.copy(DAY_HEMI_GND).lerp(NIGHT_HEMI_GND, night);
  hemisphere.color.copy(tmpColorA);
  hemisphere.groundColor.copy(tmpColorB);
  hemisphere.intensity = THREE.MathUtils.lerp(1.65, 0.45, night) + flash * 0.45;

  renderer.toneMappingExposure = THREE.MathUtils.lerp(1.15, 0.96, night);
  city?.setLighting?.(night, blackout);
  streets?.setLighting?.(night, blackout);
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
    if (input.pressed.has('KeyN')) defense.triggerNight();
    if (input.pressed.has('KeyE')) {
      if (!defense.interact(player.state)) life.interact(player.state);
    }
    const result = fixedSteps(accumulator, dt, step => {
      physicsStep(step);
      landImpact = Math.max(landImpact, player.state.landImpact || 0);
    });
    accumulator = result.accumulator;
    if (result.steps) input.pressed.clear();
    elapsed += dt;
    player.state.landImpact = Math.max(player.state.landImpact || 0, landImpact);
    life.update(dt, player.state, elapsed);
    defense.update(dt, player.state, elapsed);
    const defenseState = defense.getState();
    updateAtmosphere(defenseState);
    sound.update(dt, player.state, defenseState);
    if (player.state.position.y < -20 || Math.abs(player.state.position.x) > 9000 || Math.abs(player.state.position.z) > 9000) reset();
  } else accumulator = 0;
  hero.update(dt, player.state);
  follow.update(dt, player);
  player.state.landImpact = 0;
  city.update(dt, player.state.position);
  streets.update(dt, player.state.position);
  const p = player.state.position;
  sun.position.set(p.x - 180, p.y + 250, p.z - 110); sun.target.position.set(p.x, p.y - 5, p.z);
  cameraFill.position.copy(camera.position); cameraFill.position.y += 1.5 * (player.state.scale || 1);
  cameraFill.target.position.set(p.x, p.y + 0.7 * (player.state.scale || 1), p.z);
  sky.position.copy(camera.position);
  const defenseState = defense.getState();
  if (now - hudTime > 95) {
    const interaction = defense.getInteraction(player.state) || life.getInteraction(player.state);
    hud.update(player.state, now, interaction, camera, defenseState);
    hudTime = now;
  }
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
    hemisphere = new THREE.HemisphereLight('#e6f5ff', '#6c7461', 1.65); scene.add(hemisphere);
    // Soft camera-side fill keeps faces readable against the sun, without another shadow map.
    cameraFill = new THREE.DirectionalLight('#e6f0ff', 1.25); cameraFill.name = 'CameraFill';
    scene.add(cameraFill, cameraFill.target);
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
    defense = createDefense({
      scene, city, world, RAPIER, input,
      onMessage: text => hud.toast(text, 4.5),
      onEvent: (type, payload) => {
        if (type === 'siren') sound.siren();
        else if (type === 'allClear') { sound.allClear(); hud.signal('allClear', payload); }
        else if (type === 'shot') sound.turretShot(payload?.heat || 0);
        else if (type === 'overheat') sound.overheat();
        else if (type === 'explosion') sound.explosion(payload?.distance || 100);
        else if (type === 'droneHit') { sound.droneHit(); hud.signal('droneHit', payload); }
        else if (type === 'droneKill') { sound.droneKilled(); hud.signal('droneKill', payload); }
        else if (type === 'targetHit') { sound.targetHitAlarm(); hud.signal('targetHit', payload); }
      },
    });
    life.update(0.016, player.state, 0);
    defense.update(0.016, player.state, 0);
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
    scene, world, streets, city, hero, player, input, camera, renderer, life, defense,
    snapshot: () => ({ ready, paused, frame, quality, character, position: player.state.position.toArray(), velocity: player.state.velocity.toArray(), mode: player.state.mode,
      grounded: player.state.grounded, anchor: player.state.anchor?.toArray() || null, candidate: player.state.candidateAnchor?.toArray() || null,
      ropeLength: player.state.ropeLength, buildings: city.buildings.length, ...metrics, life: life.metrics(), defense: defense?.getState() }),
    run() { paused = false; hasPlayed = true; hud.paused(false, true); },
    pause,
    reset,
    triggerNight() { defense?.triggerNight(); },
    teleport(x, y, z) { defense?.resetPlayer(player.state); player.reset(new THREE.Vector3(x, y, z)); life.resetPlayer(); follow.reset(); },
    look(yaw, pitch = input.pitch) { input.yaw = yaw; input.pitch = pitch; follow.reset(); follow.update(1, player); },
    step(seconds) { for (let i = 0; i < Math.round(seconds / FIXED_STEP); i++) { physicsStep(FIXED_STEP); elapsed += FIXED_STEP; defense?.update(FIXED_STEP, player.state, elapsed); } life.update(0, player.state, elapsed); updateAtmosphere(defense?.getState()); hero.update(FIXED_STEP, player.state); follow.update(1, player); renderer.render(scene, camera); },
    setQuality,
    setCharacter,
    timings: () => timings.slice(),
  };
}

boot();
