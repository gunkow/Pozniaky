import './style.css';
import './ui/title.css';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createCity } from './world/city.js';
import { createTitleShot } from './world/title-shot.js';
import { createStreets } from './world/streets.js';
import { createHero } from './characters/hero.js';
import { createTraversal } from './player/traversal.js';
import { createLife } from './life/index.js';
import { createPatrol } from './life/patrol.js';
import { createDefense } from './defense/index.js';
import { createHUD } from './ui/hud.js';
import { createInput } from './input.js';
import { createFollowCamera } from './camera.js';
import { createSound } from './audio/sound.js';
import { fixedSteps, FIXED_STEP } from './runtime.js';
import { createAnalytics } from './analytics.js';

const canvas = document.querySelector('#game');
const host = document.querySelector('#interface');
const sound = createSound();
let paused = true, hasPlayed = false, ready = false, quality = 'high';
const analytics = createAnalytics(import.meta.env.PROD, () => !paused);
let titleShot;
let renderer, scene, camera, world, city, streets, hero, player, follow, life, defense, sun, hemisphere, cameraFill, sky;
let patrol;
let accumulator = 0, elapsed = 0, lastTime = 0, hudTime = 0, frame = 0;
let startYaw = 0.6;
let character = 'lera', loadingCharacter = false;
const characters = new Map();
const characterNames = { lera: 'Лера', hero: 'Юлія', boxer: 'Віталій' };
const timings = [];
const metrics = { fps: 0, frameMs: 0, updateMs: 0, drawCalls: 0, triangles: 0 };

const DAY_FOG = new THREE.Color('#c0d9dc');
const DUSK_FOG = new THREE.Color('#705366');
const NIGHT_FOG = new THREE.Color('#1a2d44');
const DAY_SUN = new THREE.Color('#fff0cc');
const DUSK_SUN = new THREE.Color('#ff8f4c');
const NIGHT_SUN = new THREE.Color('#80a6d6');
const DAY_HEMI_SKY = new THREE.Color('#e6f5ff');
const NIGHT_HEMI_SKY = new THREE.Color('#6c88ab');
const DAY_HEMI_GND = new THREE.Color('#6c7461');
const NIGHT_HEMI_GND = new THREE.Color('#465668');
const tmpColorA = new THREE.Color();
const tmpColorB = new THREE.Color();
const TITLE_NIGHT = { nightFactor: 1 };
const reduceTitleMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function pause() {
  if (!ready || paused) return;
  paused = true; input.clear(); sound.pause();
  analytics.syncClock();
  hud.paused(true, hasPlayed);
  if (document.pointerLockElement) document.exitPointerLock();
}

async function start() {
  if (!ready || loadingCharacter) return;
  const captured = await input.capture();
  if (loadingCharacter) {
    if (captured) document.exitPointerLock();
    return;
  }
  paused = false; hasPlayed = true; input.clear();
  analytics.start(character);
  hud.paused(false, true);
  try { await sound.start(); } catch { hud.toast('Звук недоступний. Гра працює без нього.'); }
  if (!captured) hud.toast('Огляд — утримуй середню кнопку миші. Esc — пауза.', 6);
}

function reset() {
  if (!player) return;
  patrol?.reset();
  defense?.resetPlayer(player.state);
  city.fish.reset();
  city.skyTram.reset();
  player.reset(); life?.resetPlayer(); input.clear(); input.turretMode = false; input.yaw = startYaw; input.pitch = -0.17;
  player.state.heading = startYaw; follow.reset();
  hud.toast(character === 'boxer' ? 'Повернулися на старт. Бинти заряджені.' : character === 'lera' ? 'Повернулися на старт. Ліска на котушці.' : 'Повернулися на старт. Коса готова до польоту.');
}

function createPlayer() { return createTraversal({ world, RAPIER, camera, scene, city, input, character }); }

async function setCharacter(value) {
  if (!ready || loadingCharacter || !Object.hasOwn(characterNames, value) || value === character) return;
  pause();
  let next = characters.get(value);
  if (!next) {
    loadingCharacter = true;
    hud.characterLoading(characterNames[value]);
    try {
      next = await createHero({ scene, character: value, allowFallback: false, onProgress: event => {
        if (event.lengthComputable) hud.characterLoading(characterNames[value], Math.min(1, event.loaded / event.total));
      } });
      characters.set(value, next);
    } catch {
      hud.character(character);
      hud.toast('Не вдалося завантажити героя. Обери його ще раз, щоб повторити.', 5, 'danger');
      return;
    } finally {
      loadingCharacter = false;
      hud.characterLoading();
    }
  }
  hero.setVisible(false); player.dispose();
  character = value; hero = next; hero.setVisible(true);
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
const hud = createHUD(host, {
  onStart: start, onReset: reset, onQuality: setQuality, onVolume: sound.volume,
  onCharacter: setCharacter,
  analyticsConsent: analytics.available ? { enabled: analytics.enabled, update: analytics.setEnabled } : undefined,
});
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
      title: { value: false },
      dusk: { value: 0 },
      flash: { value: 0 },
    },
    vertexShader: `varying vec3 direction; void main(){direction=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec3 direction;uniform vec3 sun;uniform float night;uniform float dusk;uniform float flash;uniform bool title;
      float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
      void main(){vec3 d=normalize(direction);float h=max(0.,d.y);
      vec3 dayC=mix(vec3(.78,.86,.86),vec3(.37,.66,.80),pow(h,.45));
      vec3 duskC=mix(vec3(.88,.44,.28),vec3(.20,.19,.36),pow(h,.5));
      vec3 nightC=mix(vec3(.135,.215,.325),vec3(.045,.085,.165),pow(h,.55));
      vec3 c=mix(dayC,duskC,clamp(dusk,0.,1.));
      c=mix(c,nightC,clamp(night,0.,1.));
      float s=max(0.,dot(d,sun));
      c+=mix(vec3(1.,.81,.48),vec3(1.,.48,.24),dusk)*(1.-night*.85)*(pow(s,700.)*.5+pow(s,8.)*.22);
      if(night>.05){
        vec2 starGrid=vec2(atan(d.x,d.z)*95.,d.y*160.);
        float seed=hash(floor(starGrid));
        float st=title ? step(.978,seed)*(1.-smoothstep(.04,.16,length(fract(starGrid)-.5))) : step(.9935,seed);
        c+=vec3(.78,.86,1.)*st*night*.9*smoothstep(.04,.35,d.y);
      }
      vec2 p=d.xz/max(.13,d.y)*2.8;float n=noise(p)*.6+noise(p*2.1)*.28+noise(p*4.2)*.12;
      float cloud=smoothstep(.57,.77,n)*smoothstep(.04,.25,d.y)*mix(.65,.32,night);
      vec3 cloudCol=mix(vec3(.96,.96,.91),vec3(.88,.54,.44),dusk);
      cloudCol=mix(cloudCol,vec3(.20,.29,.41)+vec3(.65,.32,.12)*flash,night);
      c=mix(c,cloudCol,cloud);
      if(title){
        float moon=length(d-normalize(vec3(1.,.265,.25)));
        c+=vec3(.33,.47,.72)*exp(-moon*32.)*.55;
        c=mix(c,vec3(.86,.92,1.),1.-smoothstep(.012,.014,moon));
      }
      c+=vec3(.35,.18,.07)*flash*(1.-h*.6)*.5;
      gl_FragColor=vec4(c,1.);}`,
  });
  const mesh = new THREE.Mesh(geometry, material); mesh.frustumCulled = false; mesh.renderOrder = -1; scene.add(mesh);
  return mesh;
}

function updateAtmosphere(defenseState, title = false) {
  const night = defenseState?.nightFactor || 0;
  const dusk = defenseState?.duskFactor || 0;
  const blackout = defenseState?.blackoutFactor || 0;
  const flash = defenseState?.flashIntensity || 0;

  sky.material.uniforms.night.value = night;
  sky.material.uniforms.title.value = title;
  sky.material.uniforms.dusk.value = dusk;
  sky.material.uniforms.flash.value = flash;
  sky.material.uniforms.sun.value.set(-0.55, THREE.MathUtils.lerp(0.65, 0.14, dusk), -0.28).normalize();

  tmpColorA.copy(DAY_FOG).lerp(DUSK_FOG, dusk).lerp(NIGHT_FOG, night);
  scene.background.copy(tmpColorA);
  scene.fog.color.copy(tmpColorA);
  scene.fog.near = THREE.MathUtils.lerp(650, 500, night);
  scene.fog.far = THREE.MathUtils.lerp(3600, 2800, night);

  tmpColorA.copy(DAY_SUN).lerp(DUSK_SUN, dusk).lerp(NIGHT_SUN, night);
  sun.color.copy(tmpColorA);
  sun.intensity = THREE.MathUtils.lerp(2.8, 0.96, night) + flash * 0.8;
  cameraFill.intensity = THREE.MathUtils.lerp(1.25, 0.16, night);

  tmpColorA.copy(DAY_HEMI_SKY).lerp(NIGHT_HEMI_SKY, night);
  tmpColorB.copy(DAY_HEMI_GND).lerp(NIGHT_HEMI_GND, night);
  hemisphere.color.copy(tmpColorA);
  hemisphere.groundColor.copy(tmpColorB);
  hemisphere.intensity = THREE.MathUtils.lerp(1.65, 1.16, night) + flash * 0.45;

  renderer.toneMappingExposure = THREE.MathUtils.lerp(1.15, 1.12, night);
  city?.setLighting?.(night, blackout, dusk, flash);
  streets?.setLighting?.(night, blackout);
}

function renderTitle(dt) {
  const reducedMotion = reduceTitleMotion.matches;
  titleShot.update(dt, camera.aspect, reducedMotion);
  updateAtmosphere(TITLE_NIGHT, true);
  city.update(reducedMotion ? 0 : dt, titleShot.focus);
  sky.position.copy(titleShot.camera.position);
  hero.root.visible = false;
  sun.castShadow = false;
  titleShot.flyby.visible = true;
  renderer.render(scene, titleShot.camera);
  titleShot.flyby.visible = false;
  sun.castShadow = true;
  hero.root.visible = true;
}

function physicsStep(dt) {
  const tram = city.skyTram;
  const wasDocked = tram.phase === 'docked';
  city.step(dt, player.state, input);
  if (!wasDocked && tram.phase === 'docked' && tram.position.distanceTo(player.state.position) < 125) {
    sound.tramBell();
    hud.toast(`Трамвай-Змій · ${tram.stop.name}`, 4);
  }
  life.beforeStep(dt,player);
  defense.beforeStep(dt, player, camera);
  if (!patrol.step(dt, player, defense.daytime)) player.update(dt);
  player.state.patrolPhase = patrol.state.phase;
  world.step(); city?.destructibles?.step?.(dt); player.afterStep(dt); life.afterStep(dt,player);
  life.syncPatrol(patrol.state, player.state);
  const patrolHits = patrol.checkVehicleImpacts?.(life.vehicleSweeps?.());
  if (patrolHits?.length) life.applyVehicleImpacts?.(patrolHits);
}

function render(now) {
  requestAnimationFrame(render);
  const dt = Math.min(0.1, lastTime ? (now - lastTime) / 1000 : FIXED_STEP);
  const rawDt = lastTime ? now - lastTime : 16.67;
  lastTime = now;
  if (!ready) return;
  if (!hasPlayed) {
    renderTitle(dt);
    return;
  }
  const begin = performance.now();
  let landImpact = 0;
  let hardLandImpact = 0;
  let waterImpact = 0;
  let waterExit = 0;
  let waterSkim = 0;
  let fishingEvent = null;
  let caughtFish = null;
  if (!paused) {
    const free = patrol.state.phase !== 'drag';
    if (free && input.pressed.has('KeyR')) reset();
    if (free && input.pressed.has('KeyN')) defense.triggerNight();
    let interact = free && !player.state.patrolLegSide && input.pressed.has('KeyE');
    const result = fixedSteps(accumulator, dt, step => {
      if (interact) {
        interact = false;
        const hadPneumatic = !!player.state.pneumatic;
        if (!player.interactTram() && !defense.interact(player.state)) life.interact(player.state);
        if (!hadPneumatic && player.state.pneumatic) sound.pneumaticSuck?.();
      }
      physicsStep(step);
      landImpact = Math.max(landImpact, player.state.landImpact || 0);
      hardLandImpact = Math.max(hardLandImpact, player.state.hardLandImpact || 0);
      waterImpact = Math.max(waterImpact, player.state.waterImpact || 0);
      waterExit = Math.max(waterExit, player.state.waterExit || 0);
      waterSkim = Math.max(waterSkim, player.state.waterSkim || 0);
      if (player.state.fishingEvent) fishingEvent = player.state.fishingEvent;
      if (player.state.justCaughtFish) caughtFish = player.state.justCaughtFish;
    });
    accumulator = result.accumulator;
    if (result.steps) input.pressed.clear();
    elapsed += dt;
    player.state.landImpact = Math.max(player.state.landImpact || 0, landImpact);
    player.state.hardLandImpact = Math.max(player.state.hardLandImpact || 0, hardLandImpact);
    player.state.waterImpact = Math.max(player.state.waterImpact || 0, waterImpact);
    player.state.waterExit = Math.max(player.state.waterExit || 0, waterExit);
    player.state.waterSkim = Math.max(player.state.waterSkim || 0, waterSkim);
    if (fishingEvent === 'cast') sound.fishCast?.(character);
    else if (fishingEvent === 'bite') sound.fishBite?.();
    if (caughtFish) {
      sound.fishCatch?.(caughtFish.scale);
      hud.signal?.('fishCatch', caughtFish, camera);
      const mult = caughtFish.scale < 10 ? +caughtFish.scale.toFixed(2) : Math.round(caughtFish.scale);
      hud.toast(`Улов: ${caughtFish.label} (${caughtFish.length} м)! Зменшення: зріст ×${mult} (÷1.5)`, 4.2);
    }
    if (player.state.pneumaticPop) {
      player.state.pneumaticPop = 0;
      follow.reset();
      sound.pneumaticLaunch?.();
    }
    life.update(dt, player.state, elapsed);
    defense.update(dt, player.state, elapsed);
    city?.splashes?.trackPlayer?.(dt, player.state);
    const defenseState = defense.getState();
    updateAtmosphere(defenseState);
    sound.update(dt, player.state, defenseState);
    if (player.state.position.y < -20 || Math.abs(player.state.position.x) > 9000 || Math.abs(player.state.position.z) > 9000) reset();
  } else accumulator = 0;
  hero.update(dt, player.state);
  follow.update(dt, player);
  player.state.landImpact = 0;
  player.state.hardLandImpact = 0;
  player.state.waterImpact = 0;
  player.state.waterExit = 0;
  player.state.waterSkim = 0;
  city.update(dt, player.state.position, player.state, camera);
  streets.update(dt, player.state.position);
  const p = player.state.position;
  const shadowSpan = 120 * Math.min(4.5, Math.max(1, Math.sqrt(player.state.scale || 1)));
  if (Math.abs(sun.shadow.camera.right - shadowSpan) > 2) {
    Object.assign(sun.shadow.camera, { left: -shadowSpan, right: shadowSpan, top: shadowSpan, bottom: -shadowSpan, far: 700 * Math.min(3, shadowSpan / 120) });
    sun.shadow.camera.updateProjectionMatrix();
  }
  const sunLift = Math.max(1, shadowSpan / 120);
  sun.position.set(p.x - 180 * sunLift, p.y + 250 * sunLift, p.z - 110 * sunLift); sun.target.position.set(p.x, p.y - 5, p.z);
  cameraFill.position.copy(camera.position); cameraFill.position.y += 1.5 * (player.state.scale || 1);
  cameraFill.target.position.set(p.x, p.y + 0.7 * (player.state.scale || 1), p.z);
  sky.position.copy(camera.position);
  const defenseState = defense.getState();
  camera.updateMatrixWorld();
  if (!paused && patrol.checkFirstGrab?.()) {
    sound.patrolSpot?.();
    hud.signal?.('patrolSpot', {
      position: player.state.position.toArray(),
      height: (player.state.character === 'boxer' ? 2.24 : 1.8) * (player.state.scale || 1) - (player.state.halfHeight || 1.05),
    }, camera);
  }
  hud.updatePatrol(patrol.state);
  hud.updateMarkers?.(player.state, camera, defenseState);
  if (now - hudTime > 95) {
    const state = player.state;
    const tram = city.skyTram;
    const interaction = patrol.state.phase === 'drag' || state.patrolLegSide || state.tram ? ''
      : tram.canBoard(state) ? 'E — Сісти в Трамвай-Змій'
      : defense.getInteraction(state) || life.getInteraction(state);
    hud.update(player.state, now, interaction, camera, defenseState, metrics.fps);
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
    city.destructibles?.setSoundHandler?.((kind, strength) => sound.propBreak?.(kind, strength));
    city.splashes?.setSoundHandler?.((kind, strength) => {
      if (kind === 'stroke') sound.swimStroke?.(strength);
      else sound.waterSplash?.(strength);
    });
    streets = createStreets({ scene, world, RAPIER, city });
    hud.loading('Намотуємо ліску на котушку…', 0.63);
    hero = await createHero({ scene, character });
    characters.set(character, hero);
    hud.character(character);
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
    life = createLife({ scene, city, world, RAPIER, input, onMessage: text => { hud.toast(text, 5); sound.coo(); } });
    defense = createDefense({
      scene, city, world, RAPIER, input,
      onMessage: text => hud.toast(text, 4.5),
      onEvent: (type, payload) => {
        if (type === 'siren') {
          analytics.track('night_started', { wave: payload.wave });
          sound.siren();
        }
        else if (type === 'dayStarted') analytics.track('day_started', { wave: payload.wave });
        else if (type === 'turretEntered' || type === 'conscript') {
          analytics.track('turret_entered', { wave: payload.wave, entry: type === 'conscript' ? 'forced' : 'voluntary' });
        }
        else if (type === 'megaShahed') { sound.megaShahed(); hud.signal('megaShahed', payload); }
        else if (type === 'allClear') {
          analytics.track('night_completed', { wave: payload.wave, shot_down: payload.shotDown });
          sound.allClear(); hud.signal('allClear', payload);
        }
        else if (type === 'shot') sound.turretShot(payload?.heat || 0);
        else if (type === 'overheat') sound.overheat();
        else if (type === 'explosion') {
          if (!payload?.silent) sound.explosion(payload?.distance ?? 100, payload?.kind, payload?.targetKind);
          if (payload?.shake > 0) follow?.addShake?.(payload.shake);
        }
        else if (type === 'droneHit') { sound.droneHit(); hud.signal('droneHit', payload); }
        else if (type === 'tramWhip') {
          sound.tramWhip(payload.phase);
          if (payload.phase === 'throw') follow.addShake(.68);
        }
        else if (type === 'droneCast') sound.fishCast?.(payload?.character || character);
        else if (type === 'droneHook') sound.fishBite?.();
        else if (type === 'droneKill') {
          analytics.track('drone_destroyed', { source: payload.source });
          sound.droneKilled(payload?.missileEarned); hud.signal('droneKill', payload, camera);
        }
        else if (type === 'targetHit') { sound.targetHitAlarm(); hud.signal('targetHit', payload); }
        else if (type === 'playerHit') { sound.playerHit(payload?.strength); hud.signal('playerHit', payload); }
        else if (type === 'jarPickup') { sound.jarPickup(payload?.completed); hud.signal('jarPickup', payload); }
        else if (type === 'missileLock') { sound.missileLock(); }
        else if (type === 'missileLaunch') { sound.missileLaunch(); hud.signal('missileLaunch', payload); }
        else if (type === 'missileEmpty') { sound.missileEmpty(); }
      },
    });
    patrol = createPatrol({ scene, city, world, RAPIER, confiscate: defense.confiscateCash, onMessage: text => hud.toast(text, 4) });
    life.update(0.016, player.state, 0);
    defense.update(0.016, player.state, 0);
    world.step(); player.afterStep(FIXED_STEP); hero.update(FIXED_STEP, player.state);
    const tramStops = city.skyTram.stops.map(({ x, z, name }) => ({
      point: [x, z], kind: 'tram', label: `Трамвай · ${name}`,
    }));
    titleShot = createTitleShot(city.skyTram.trams?.[0] ?? city.skyTram);
    titleShot.flyby.visible = false;
    scene.add(titleShot.flyby);
    ready = true; hud.ready(city, [...life.places, ...tramStops]); hud.paused(true, false); hud.loading('Можна летіти', 1);
    setupDebug();
    requestAnimationFrame(render);
  } catch (error) {
    console.error(error);
    hud.error(`Не вдалося відкрити район: ${error.message}. Перезавантаж сторінку. Якщо помилка повторюється — перевір локальний сервер.`);
  }
}

function setupDebug() {
  window.__POZ__ = {
    scene, world, streets, city, hero, player, input, camera, renderer, life, defense, patrol,
    snapshot: () => ({ ready, paused, frame, quality, character, scale: player.state.scale, fishCaught: player.state.fishCaught,
      position: player.state.position.toArray(), velocity: player.state.velocity.toArray(), mode: player.state.mode,
      grounded: player.state.grounded, anchor: player.state.anchor?.toArray() || null, candidate: player.state.candidateAnchor?.toArray() || null,
      fishingPhase: player.state.fishingPhase, fishingCandidate: player.state.fishingCandidate?.toArray() || null,
      droneLine: player.state.droneLine && { phase: player.state.droneLine.phase, progress: player.state.droneLine.progress },
      droneAim: player.state.droneAim?.toArray() || null,
      ropeLength: player.state.ropeLength, buildings: city.buildings.length, ...metrics, fish: city.fish?.metrics?.(), panopticon: city.panopticon?.getState?.(), life: life.metrics(), defense: defense?.getState() }),
    run() { paused = false; hasPlayed = true; hud.paused(false, true); },
    pause,
    reset,
    triggerNight() { defense?.triggerNight(); },
    teleport(x, y, z) { patrol.reset(); defense?.resetPlayer(player.state); player.reset(new THREE.Vector3(x, y, z)); life.resetPlayer(); follow.reset(); },
    look(yaw, pitch = input.pitch) { input.yaw = yaw; input.pitch = pitch; follow.reset(); follow.update(1, player); },
    step(seconds) { for (let i = 0; i < Math.round(seconds / FIXED_STEP); i++) { physicsStep(FIXED_STEP); elapsed += FIXED_STEP; defense?.update(FIXED_STEP, player.state, elapsed); } life.update(0, player.state, elapsed); city.update(0, player.state.position, player.state, camera); updateAtmosphere(defense?.getState()); hero.update(FIXED_STEP, player.state); follow.update(1, player); renderer.render(scene, camera); },
    setQuality,
    setCharacter,
    timings: () => timings.slice(),
  };
}

boot();
