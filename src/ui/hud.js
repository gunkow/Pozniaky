import { Vector3 } from 'three';
import { inRing, segmentDistance } from '../life/routes.js';
import { HINT_TYPES, SPOT_CALLOUTS, renderSpotCalloutsHTML, updateSpotCalloutElement } from './hints.js';

export { HINT_TYPES, SPOT_CALLOUTS };

const modeNames = { ground: 'На своїх двох', swim: 'Пливемо', air: 'Вільний політ', swing: 'Тримайся коси', pull: 'До самого даху', wallrun: 'По стіні', wallclimb: 'На стіні', mantle: 'На дах', vault: 'Через перешкоду', turret: 'Зенітна турель', tram: 'Трамвай-Змій', knockback: 'Вибухова хвиля', fall: 'Падіння', drive: 'За кермом', dragged: 'У хватці ТЦК' };

const _viewPos = new Vector3();
const _ndc = new Vector3();

function computeOffscreenMarkers(items = [], playerPos, camera, options = {}) {
  if (!camera || !playerPos || !items?.length) return [];
  const {
    maxMarkers = 4,
    maxDistance = 420,
    minDistance = 4,
    marginX = 0.88,
    marginY = 0.86,
  } = options;
  const near = camera.near || 0.12;
  const markers = [];
  for (const item of items) {
    const dx = item.x - playerPos.x;
    const dy = (item.y || 0) - playerPos.y;
    const dz = item.z - playerPos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (!item.mega && (dist > maxDistance || dist < minDistance)) continue;
    _viewPos.set(item.x, item.y || 0, item.z).applyMatrix4(camera.matrixWorldInverse);
    _ndc.copy(_viewPos).applyMatrix4(camera.projectionMatrix);
    const inFront = _viewPos.z < -near;
    const onScreen = inFront && Math.abs(_ndc.x) <= marginX && Math.abs(_ndc.y) <= marginY;
    if (onScreen) continue;
    let dirX = _viewPos.x;
    let dirY = -_viewPos.y;
    let len = Math.hypot(dirX, dirY);
    if (len < 1e-4) {
      dirX = 1;
      dirY = 0;
      len = 1;
    }
    const ux = dirX / len;
    const uy = dirY / len;
    const angle = Math.atan2(ux, -uy);
    const closeness = Math.max(0, Math.min(1, 1 - dist / maxDistance));
    markers.push({
      ux,
      uy,
      angle,
      dist,
      closeness,
      diving: !!item.diving,
      mega: !!item.mega,
      kind: item.kind || 'courtyard',
      priority: dist - (item.diving ? 95 : 0),
    });
  }
  markers.sort((a, b) => Number(b.mega) - Number(a.mega) || a.priority - b.priority);
  return markers.slice(0, maxMarkers);
}

export function computeOffscreenDroneMarkers(drones = [], playerPos, camera, options = {}) {
  return computeOffscreenMarkers(drones, playerPos, camera, options);
}

export function computeOffscreenJarMarkers(jars = [], playerPos, camera, options = {}) {
  return computeOffscreenMarkers(jars, playerPos, camera, {
    maxMarkers: 4,
    maxDistance: 560,
    minDistance: 6,
    marginX: 0.9,
    marginY: 0.88,
    ...options,
  });
}

export function locationName(city, position) {
  const point = [position.x, position.z];
  for (const lake of city.waterAreas || []) {
    const name = lake.name || (lake.id === 'relation/21084337/0' ? 'Жандарка' : null);
    if (name && (inRing(point, lake.points) || lake.points.some((a,i) => segmentDistance(point,a,lake.points[(i+1)%lake.points.length]) < 25))) return name;
  }
  let nearest = 'Над Позняками', distance = 110;
  for (const road of city.roads || []) if (road.name) {
    for (let i=1;i<road.points.length;i++) {
      const d=segmentDistance(point,road.points[i-1],road.points[i]);
      if (d<distance) { nearest=road.name; distance=d; }
    }
  }
  return nearest;
}

const escapeHTML = (value) => String(value).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

function formatScale(scale = 1) {
  const s = Number.isFinite(scale) ? Math.max(0.1, scale) : 1;
  if (Math.abs(s - 1) < 0.01) return '×1';
  if (s < 10) return `×${+s.toFixed(2)}`;
  return `×${Math.round(s)}`;
}

export function actionHints(state, interaction = '', character = 'hero', defense = null) {
  const actions = state?.actions;
  const items = [];
  if (state?.mode === 'tram') {
    const whip = defense?.tramWhip;
    const label = whip?.target ? `До падіння: ${whip.remaining.toFixed(1)} с` : 'Електрохлист поблизу цілі';
    return [
      { id: 'tram-thrust', key: 'ЛКМ', label: 'Форсаж', featured: true },
      { id: 'tram-steer', key: 'Миша / A D', label: 'Курс польоту', featured: false },
      { id: 'tram-brake', key: 'W / S', label: 'Тяга / гальмо', featured: false },
      { id: 'tram-whip', key: 'Авто', label, featured: !!whip?.target },
      { id: 'tram-exit', key: 'E', label: 'Зістрибнути', featured: true },
    ];
  }
  if (state?.mode === 'turret') {
    const missiles = Math.max(0, state?.turret?.missiles ?? defense?.missiles ?? 0);
    items.push({ id: 'turret-fire', key: 'ЛКМ', label: 'Кулемет (черги)', featured: true });
    items.push({
      id: 'turret-missile',
      key: 'ПКМ',
      label: missiles > 0 ? `Дрон «Шершень» (×${missiles})` : 'Дрон «Шершень» (3 пачки або 3 шахеди)',
      featured: missiles > 0,
    });
    items.push({ id: 'turret-zoom', key: 'Shift', label: 'Приціл + прожектор', featured: false });
  } else {
    const handMissiles = Math.max(0, defense?.missiles ?? state?.missiles ?? 0);
    const nightHandReady = defense
      ? (defense.phase === 'night' && defense.canHandLaunch !== false)
      : !!state?.night;
    if (nightHandReady && handMissiles > 0 && !state?.grabbed && !['dragged', 'drive', 'fall', 'knockback'].includes(state?.mode)) {
      items.push({
        id: 'hand-mavic',
        key: 'ПКМ',
        label: `Запустити «Шершень» з руки (×${handMissiles})`,
        featured: true,
      });
    }
  }
  if (state?.droneLine || state?.droneAimNear) {
    const hint = crosshairHint(state, defense, character);
    if (hint) items.push({ id: hint.id, key: hint.key, label: hint.label, featured: true });
  }
  if (actions?.mantle) items.push({ id: 'mantle', key: 'W + Space', label: 'Вилізти на дах', featured: true });
  if (actions?.wallClimb && !actions?.wallClimbing) items.push({ id: 'wallClimb', key: state?.grounded ? 'W + Space' : 'Space', label: 'Причепитися до стіни', featured: true });
  if (actions?.wallJump) items.push({ id: 'wallJump', key: 'Space', label: 'Стрибок від стіни', featured: true });
  if (actions?.wallRun && !actions?.wallClimbing && !actions?.wallJump) items.push({ id: 'wallRun', key: 'W', label: 'Бігти вздовж стіни', featured: true });
  if (actions?.wallClimbing) {
    items.push({ id: 'wallClimbing', key: 'WASD', label: 'Лізти по стіні', featured: true });
    items.push({ id: 'wallDrop', key: 'Space', label: 'Відстрибнути від стіни', featured: false });
  }
  const grabbed = !!(state?.grabbed || state?.mode === 'dragged');
  if (grabbed) {
    const tetherLabel = character === 'boxer' ? 'Зачепитись бинтом за дах' : character === 'lera' ? 'Закинути ліску на дах' : 'Зачепитись косою за дах';
    if (actions?.tether) items.push({ id: 'grab-tether', key: 'ЛКМ', label: tetherLabel, featured: true });
    items.push({ id: 'grab-struggle', key: 'WASD + Space', label: 'Рвонути — розштовхати патруль', featured: !actions?.tether });
  }
  if (actions?.tetherBurst && !actions.wallClimb) {
    items.push({ id: 'tether-burst', key: 'W + Space', label: 'Рвонути до зачепу', featured: true });
  }
  if (actions?.tether && (!state?.grounded || actions?.wallClimbing) && !grabbed) {
    const tetherLabel = character === 'boxer' ? 'Зачепитись бинтом' : character === 'lera' ? 'Закинути ліску' : 'Зачепитись косою';
    items.push({ id: 'tether', key: 'ЛКМ', label: tetherLabel, featured: false });
  }
  if (actions?.fish && !grabbed && state?.mode !== 'turret') {
    const phase = state?.fishingPhase || 'idle';
    if (phase === 'bite') {
      items.push({ id: 'fish-bite', key: 'ЛКМ', label: 'КЛЮЄ! Підсікти рибу', featured: true });
    } else if (phase === 'wait' || phase === 'cast') {
      items.push({ id: 'fish-wait', key: 'ЛКМ', label: 'Чекаємо кльову… (скасувати)', featured: false });
    } else if (phase === 'reel') {
      items.push({ id: 'fish-reel', key: '∿', label: 'Тягнемо рибу!', featured: true });
    } else {
      const castLabel = character === 'boxer'
        ? 'Ловити рибу бинтом'
        : character === 'lera'
          ? 'Закинути вудочку у воду'
          : 'Ловити рибу косою';
      items.push({ id: 'fish-cast', key: 'ЛКМ', label: castLabel, featured: true });
    }
  }
  if (interaction) {
    items.push({ id: 'interact', key: 'E', label: interaction.replace(/^E\s*[—-]\s*/i, ''), featured: true });
  }
  return items;
}

export function crosshairHint(state, defense = null, character = state?.character || 'lera') {
  if (!state) return null;
  if (defense?.mounted || state.tram || state.mode === 'turret' || state.mode === 'knockback' || state.mode === 'fall') return null;
  if (state.grabbed || state.mode === 'dragged') return null;
  const actions = state.actions;
  if (!actions) return null;
  const line = state.droneLine;
  const char = state.character || character || 'lera';
  const lineNoun = char === 'boxer' ? 'бинт' : char === 'hero' ? 'косу' : 'ліску';
  if (line?.phase === 'tow' || line?.phase === 'reel') {
    const distSuffix = Number.isFinite(line.distance) ? ` · ${Math.round(line.distance)} м` : '';
    const label = line.spinning
      ? `Закручує! A/D — оберти${distSuffix}`
      : line.phase === 'tow'
        ? `Тягне назустріч! WASD — маневр${distSuffix}`
        : `Стягуємо шахед до землі${distSuffix}`;
    return { id: 'droneReel', key: 'ЛКМ утримувати',
      label,
      secondaryKey: 'Відпустити ЛКМ', secondaryLabel: 'відчепитися' };
  }
  if (line) return { id: 'droneCast', key: '∿', label: line.phase === 'cast' ? 'Закидаємо — тримай ЛКМ' : line.phase === 'miss' ? `Промах — змотуємо ${lineNoun}` : `Змотуємо ${lineNoun}`, secondaryKey: null, secondaryLabel: null };
  if (state.droneAimNear) return { id: 'droneCatch', key: 'ЛКМ утримувати', label: state.droneAim ? 'Зачепити шахед' : 'Порожній закид — наведи на шахед', secondaryKey: null, secondaryLabel: null };
  if (actions.mantle) {
    return { id: 'mantle', key: 'W + Space', label: 'Вилізти на дах', secondaryKey: null, secondaryLabel: null };
  }
  if (actions.wallClimbing) {
    return { id: 'wallClimbing', key: 'WASD', label: 'Лізти по стіні', secondaryKey: 'Space', secondaryLabel: 'зістрибнути' };
  }
  if (actions.wallClimb) {
    return {
      id: 'wallClimb',
      key: state.grounded ? 'W + Space' : 'Space',
      label: 'Причепитися до стіни',
      secondaryKey: null,
      secondaryLabel: null,
    };
  }
  if (actions.wallJump) {
    return { id: 'wallJump', key: 'Space', label: 'Стрибок від стіни', secondaryKey: null, secondaryLabel: null };
  }
  if (actions.fish) {
    const phase = state.fishingPhase || 'idle';
    if (phase === 'bite') {
      return { id: 'fishBite', key: 'ЛКМ', label: 'КЛЮЄ! Підсікай!', secondaryKey: null, secondaryLabel: null };
    }
    if (phase === 'wait' || phase === 'cast') {
      return { id: 'fishWait', key: '∿', label: 'Чекаємо кльову…', secondaryKey: 'ЛКМ', secondaryLabel: 'змотати' };
    }
    if (phase === 'idle') {
      return { id: 'fishCast', key: 'ЛКМ', label: 'Ловити рибу', secondaryKey: null, secondaryLabel: null };
    }
  }
  return null;
}

export function createHUD(host, { input, onStart, onReset, onQuality, onVolume, onCharacter }) {
  host.innerHTML = `
    <div class="loading" role="status"><span class="loading-braid">∿</span><strong>Позняки прокидаються</strong><span id="loading-text">Збираємо район…</span><div class="loading-track"><i id="loading-progress"></i></div></div>
    <div class="defense-signal" id="defense-signal" aria-hidden="true"></div>
    <header class="place"><div class="place-mark">поз</div><div><strong id="place-name">Над Позняками</strong><span>Київ, лівий берег <i>✿</i> травень</span></div></header>
    <div class="air-status" id="air-status"><b id="air-phase">Спокійно</b><span id="air-detail">Ніч за 0:55 · <kbd>N</kbd></span><span class="air-targets" id="air-targets" aria-hidden="true"></span></div>
    <div class="hud-top-right">
      <section class="tactical-dash" id="tactical-dash" aria-label="Статистика ППО та збору">
        <div class="dash-head">
          <span class="dash-title">ППО ПОЗНЯКИ</span>
          <span class="dash-badge" id="dash-badge">ДЕНЬ · ЗБІР</span>
        </div>
        <div class="dash-row dash-jars" id="dash-jars-row">
          <div class="dash-label">
            <span class="dash-ico dash-ico-jar" aria-hidden="true">
              <svg class="dash-jar-svg" viewBox="0 0 26 30" aria-hidden="true">
                <defs>
                  <clipPath id="hud-jar-clip">
                    <path d="M7.5 8.5h11l2.3 3.2v12.3a3.2 3.2 0 0 1-3.2 3.2H8.4a3.2 3.2 0 0 1-3.2-3.2V11.7Z"/>
                  </clipPath>
                  <linearGradient id="hud-jar-fill-grad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#ffe588"/>
                    <stop offset="38%" stop-color="#5ef2a8"/>
                    <stop offset="100%" stop-color="#1ca86c"/>
                  </linearGradient>
                </defs>
                <g clip-path="url(#hud-jar-clip)">
                  <rect x="4" y="8" width="18" height="20" fill="#2cd88c1a"/>
                  <rect id="dash-jar-fill" x="4" y="27.2" width="18" height="0" fill="url(#hud-jar-fill-grad)"/>
                </g>
                <rect x="6.6" y="2.6" width="12.8" height="3.6" rx="1.4" fill="#f2ca63" stroke="#fff2b8" stroke-width="0.9"/>
                <rect x="7.8" y="6.2" width="10.4" height="2.2" fill="#cfa23e"/>
                <path d="M7.5 8.5h11l2.3 3.2v12.3a3.2 3.2 0 0 1-3.2 3.2H8.4a3.2 3.2 0 0 1-3.2-3.2V11.7Z" fill="none" stroke="#80f7be" stroke-width="1.5"/>
                <path d="M8 12.2v10.5" stroke="#ffffff66" stroke-width="1.2" stroke-linecap="round"/>
                <text x="13" y="20.8" text-anchor="middle" font-size="8.8" font-weight="800" fill="#f8fff9">₴</text>
              </svg>
            </span>
            <div><strong>Банка</strong><small id="dash-jar-sub">3 пачки = 1 «Шершень»</small></div>
          </div>
          <div class="dash-jar-meter">
            <div class="dash-pips" id="dash-jar-pips"><i></i><i></i><i></i></div>
            <b id="dash-jar-val">0/3</b>
          </div>
        </div>
        <div class="dash-row dash-missiles" id="dash-missiles-row">
          <div class="dash-label">
            <span class="dash-ico dash-ico-missile" aria-hidden="true">
              <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true">
                <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
                <circle cx="4.5" cy="4.5" r="2.6" fill="none" stroke="currentColor" stroke-width="1.4"/>
                <circle cx="15.5" cy="4.5" r="2.6" fill="none" stroke="currentColor" stroke-width="1.4"/>
                <circle cx="4.5" cy="15.5" r="2.6" fill="none" stroke="currentColor" stroke-width="1.4"/>
                <circle cx="15.5" cy="15.5" r="2.6" fill="none" stroke="currentColor" stroke-width="1.4"/>
                <rect x="7.5" y="7.2" width="5" height="5.6" rx="1.5" fill="currentColor"/>
              </svg>
            </span>
            <div><strong>Дрон «Шершень»</strong><small id="dash-missile-sub">ПКМ з руки вночі або з турелі</small></div>
          </div>
          <div class="dash-missile-val">
            <strong id="dash-missiles">1</strong>
            <kbd id="dash-missile-key">ПКМ</kbd>
          </div>
        </div>
        <div class="dash-row dash-stats" id="dash-stats-row">
          <div class="dash-label">
            <span class="dash-ico dash-ico-radar" aria-hidden="true"></span>
            <div><strong>Збито шахедів</strong><small id="dash-wave-sub">Хвиля 0 · в небі 0</small></div>
          </div>
          <div class="dash-score">
            <strong><span id="dash-killed">0</span><small>/<span id="dash-total">0</span></small></strong>
            <em id="dash-pct">0%</em>
          </div>
        </div>
        <div class="dash-row dash-fish" id="dash-fish-row">
          <div class="dash-label">
            <span class="dash-ico dash-ico-fish" aria-hidden="true">
              <svg viewBox="0 0 22 14" width="16" height="11" aria-hidden="true">
                <path d="M2 7c3.2-4.2 8.2-4.8 12.6-1.8L19.5 2v10l-4.9-3.2C10.2 11.8 5.2 11.2 2 7Z" fill="currentColor"/>
                <circle cx="6.2" cy="6.3" r="1.1" fill="#0d2634"/>
              </svg>
            </span>
            <div><strong>Улов · Зріст</strong><small id="dash-fish-sub">риба ÷1.5 · олень ×1.5</small></div>
          </div>
          <div class="dash-fish-val">
            <strong id="dash-scale">×1</strong>
            <em id="dash-fish-count">0</em>
          </div>
        </div>
      </section>
      <span class="fps-counter" id="fps-counter"></span>
      <aside class="actions" id="actions" aria-live="polite" aria-label="Доступні дії"></aside>
    </div>
    <div class="crosshair" aria-hidden="true"><i></i><span class="crosshair-hit" id="crosshair-hit"></span></div>
    <div class="crosshair-hint" id="crosshair-hint" hidden aria-hidden="true"></div>
    <div id="seeker-lock" class="seeker-lock" hidden aria-hidden="true"><i></i><b id="seeker-dist"></b></div>
    <div id="anchor-marker" class="anchor-marker" hidden aria-hidden="true"><i></i><b id="anchor-range"></b></div>
    <div id="fish-marker" class="fish-marker" hidden aria-hidden="true"><i></i><b id="fish-range"></b></div>
    <div id="jar-pips" class="jar-pips" aria-hidden="true"></div>
    <div id="jar-arrows" class="jar-arrows" aria-hidden="true"></div>
    <div id="turret-pips" class="turret-pips" aria-hidden="true"></div>
    <div id="drone-pips" class="drone-pips" aria-hidden="true"></div>
    <div id="drone-arrows" class="drone-arrows" aria-hidden="true"></div>
    <div id="mega-alert" class="mega-alert" role="alert"></div>
    <div id="turret-marker" class="turret-marker" hidden aria-hidden="true"><i></i><b id="turret-range"></b></div>
    <div id="lead-marker" class="lead-marker" hidden aria-hidden="true"><i></i></div>
    ${renderSpotCalloutsHTML()}
    <div id="hud-fx" class="hud-fx" aria-hidden="true"></div>
    <div class="minimap"><canvas id="map" width="540" height="360" aria-label="Мінікарта району"></canvas><span>Пн</span></div>
    <div class="motion"><span id="motion-label">На своїх двох</span><div><strong id="speed">0</strong><small>км/год</small></div><div class="speed-track"><i id="speed-bar"></i></div></div>
    <div class="heat-panel" id="heat-panel" hidden><span id="heat-label">Нагрів стволів</span><div class="heat-track"><i id="heat-bar"></i></div></div>
    <section class="patrol-panel" id="patrol-panel" aria-label="Патруль ТЦК" hidden>
      <div class="patrol-head"><strong id="patrol-title" role="status"></strong><span id="patrol-distance"></span></div>
      <div id="patrol-grip" hidden>
        <div class="grip-track" id="grip-track" aria-hidden="true"><i id="grip-fill"></i></div>
        <div class="grip-instruction"><span id="grip-keys"><kbd>ЛКМ</kbd> зачіп · <kbd>WASD</kbd> + <kbd>Space</kbd> ривок</span><b id="grip-score"></b></div>
      </div>
    </section>
    <div class="interaction" id="interaction"></div>
    <div class="toast" id="toast" role="status"></div>
    <footer class="foot"><span class="keys keys-foot"><kbd>WASD</kbd> рух <kbd>Space</kbd> стрибок <kbd>ЛКМ</kbd> <span id="tether-key">ліска</span> <kbd>ПКМ</kbd> «Шершень» вночі <kbd>N</kbd> ніч <kbd>Esc</kbd> пауза</span><span class="keys keys-turret"><kbd>ЛКМ</kbd> кулемет <kbd>ПКМ</kbd> дрон «Шершень» <kbd>Shift</kbd> приціл + прожектор <kbd>E</kbd> злізти <kbd>Esc</kbd> пауза</span><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a></footer>
    <div class="menu" id="menu"><section>
      <p class="chapter">Історії лівого берега</p>
      <h1>ПОЗНЯКИ<span class="title-colon">:</span> <br><span class="title-subtitle">Висока напруга</span></h1>
      <p class="desktop-play-notice">Гру створено для комп’ютера з клавіатурою та мишею.</p>
      <p class="intro" id="intro">Каштани цвітуть. Район живе.<br>Хтось сьогодні вийшов на Позняки з вудочкою.</p>
      <label class="character-choice">Герой <select id="character" disabled><option value="lera">Лера · вудочка</option><option value="hero">Юлія · коса</option><option value="boxer">Віталій · бинти</option></select></label>
      <div class="character-loading" id="character-loading" hidden>
        <span id="character-loading-label" role="status"></span>
        <progress id="character-progress" max="1" aria-labelledby="character-loading-label"></progress>
      </div>
      <button class="start" id="start">Полетіли <span>↗</span></button>
      <div class="mission-brief" role="group" aria-label="Активності вдень та вночі">
        <div class="mission-card mission-day">
          <div class="mission-head"><strong>Удень</strong><small>Активності</small></div>
          <ul>
            <li><b>Тікай від ТЦК</b></li>
            <li><b>Дої оленя, лови рибу</b> <span class="mission-paren">(збільшити або зменшити ріст)</span></li>
            <li><b>Катайся на машині</b> або <b>літаючому трамваї</b></li>
            <li><b>Збирай пачки гривень</b> у дворах</li>
          </ul>
        </div>
        <div class="mission-card mission-night">
          <div class="mission-head"><strong>Уночі</strong><small>Оборона неба</small></div>
          <ul>
            <li><b>Стріляй із турелей</b> на дахах</li>
            <li><b>Запускай «Шершні» з руки</b></li>
            <li><b>Лови «Шахеди»</b> зачепом або <b>бий струмом</b> із трамвая</li>
            <li><b>Збий червоний Мегашахед</b></li>
          </ul>
        </div>
      </div>
      <p class="character-hint">Зміна героя повертає на старт.</p>
      <details class="settings"><summary>Налаштування</summary>
        <label>Деталізація <select id="quality"><option value="high">Висока</option><option value="medium">Збалансована</option><option value="low">Легка</option></select></label>
        <label>Звук <input id="volume" type="range" min="0" max="1" step="0.05" value="0.45" aria-label="Гучність" /></label>
        <button class="reset" id="reset">Повернутися на старт</button>
      </details>
    </section>
    <aside class="menu-side menu-guide" aria-labelledby="guide-title">
      <h2 id="guide-title">Довідник району</h2>
      <div class="guide-columns">
        <div>
          <h3>Клавіші</h3>
          <dl class="guide-keys">
            <dt><kbd>WASD</kbd> / <kbd>Space</kbd></dt><dd>Рух / стрибок.</dd>
            <dt>Миша / колесо</dt><dd>Огляд / відстань камери.</dd>
            <dt><kbd>ЛКМ</kbd> утримуй</dt><dd id="tether-control">Вудочка, ліска й підтягування</dd>
            <dt><kbd>ЛКМ</kbd> + <kbd>WASD</kbd></dt><dd>Розгойдуйся. Відпусти ЛКМ, щоб полетіти.</dd>
            <dt><kbd>W</kbd> у повітрі</dt><dd>Біжи вздовж близької стіни.</dd>
            <dt><kbd>Space</kbd> біля стіни</dt><dd>Вчепись, лізь на WASD. Натисни Space ще раз, щоб відстрибнути.</dd>
            <dt><kbd>W</kbd> + <kbd>Space</kbd></dt><dd>Виберися на край даху.</dd>
            <dt><kbd>E</kbd></dt><dd>Взаємодій за підказкою. Біля турелі або кабіни трамвая сідай і злізай.</dd>
            <dt><kbd>ПКМ</kbd></dt><dd>Запусти «Шершень» із руки вночі або з турелі.</dd>
            <dt>За туреллю</dt><dd>ЛКМ стріляє, Shift вмикає приціл і прожектор.</dd>
            <dt>У хватці ТЦК</dt><dd>Зачепись ЛКМ за дах або виривайся на WASD + Space.</dd>
            <dt><kbd>N</kbd> / <kbd>R</kbd> / <kbd>Esc</kbd></dt><dd>Наблизити ніч або одразу викликати босів під час тривоги / повернутися на старт / пауза.</dd>
          </dl>
        </div>
        <div>
          <h3>Як це працює</h3>
          <dl class="guide-rules">
            <dt>Дрони «Шершень»</dt>
            <dd>На старті маєш <b>1 дрон</b>. Він сам шукає «Шахед». Три пачки гривень із дворів і вікон або три збиті звичайні «Шахеди» дають <b>+1 дрон</b>. Червоний Мегашахед дає <b>+2</b>.</dd>
            <dt>Ріст і озеро</dt>
            <dd>Молоко оленя біля Жандарки додає <b>50% зросту</b>. Більшим героєм легше тягнути дрони, а після <b>двох надоїв</b> можна валити дерева на бігу. Лови рибу на ЛКМ біля води. Улов ділить зріст на <b>1,5</b>. Малого героя ТЦК не може схопити.</dd>
            <dt>Мегашахед</dt>
            <dd>У фіналі першої ночі прилітає один Мегашахед. Щоночі їх на одного більше, до <b>10</b>, і змінюється стрій.</dd>
            <dt>Трамвай-Змій</dt>
            <dd>Вночі електрохлист автоматично б’є по цілях поблизу.</dd>
            <dt>Бус ТЦК</dt>
            <dd>Якщо патруль дотягне тебе до буса, доведеться чергувати за туреллю до світанку.</dd>
            <dt>У дворах</dt>
            <dd>Придивися до балакучих вікон, поштомата №12 і годівниці для голубів.</dd>
          </dl>
        </div>
      </div>
    </aside></div>
    <div class="fatal" id="fatal" hidden role="alert"></div>`;
  const touch = input?.attachTouch(host);
  const $ = (id) => host.querySelector(`#${id}`);
  $('start').addEventListener('click', onStart);
  $('reset').addEventListener('click', onReset);
  $('quality').addEventListener('change', (event) => onQuality(event.target.value));
  $('volume').addEventListener('input', (event) => onVolume(Number(event.target.value)));
  $('character').addEventListener('change', (event) => onCharacter(event.target.value));
  const context = $('map').getContext('2d');
  let megaAlertUntil = 0;
  let deerSpotUntil = 0, latestDeer = null;
  let tramSpotUntil = 0, latestTram = null;
  let patrolSpotUntil = 0, patrolSpotStartedAt = 0, latestPatrolSpot = null;
  let toastUntil = 0, city, places = [], mapLast = 0, character = 'lera', lastActionsSignature = '', lastCrosshairSignature = '';
  let signalTimer = 0, hitTimer = 0, statusTimer = 0, dashTimer = 0;

  const jarPipPool = Array.from({ length: 6 }, () => {
    const el = document.createElement('div');
    el.className = 'jar-pip';
    el.hidden = true;
    el.innerHTML = '<i></i><b></b>';
    $('jar-pips').appendChild(el);
    return el;
  });
  const jarArrowPool = Array.from({ length: 4 }, () => {
    const el = document.createElement('span');
    el.hidden = true;
    el.innerHTML = '<svg viewBox="0 0 18 16" aria-hidden="true"><path d="M9 1.5L16.5 13.5L9 10L1.5 13.5Z"/></svg><b></b>';
    $('jar-arrows').appendChild(el);
    return el;
  });
  const turretPipPool = Array.from({ length: 6 }, () => {
    const el = document.createElement('i');
    el.hidden = true;
    $('turret-pips').appendChild(el);
    return el;
  });
  const dronePips = new Map();
  const visibleDronePips = new Set();
  const droneArrowPool = Array.from({ length: 4 }, () => {
    const el = document.createElement('span');
    el.hidden = true;
    el.innerHTML = '<svg viewBox="0 0 18 14" aria-hidden="true"><path d="M9 1.5L16 12.5L9 9.5L2 12.5Z"/></svg>';
    $('drone-arrows').appendChild(el);
    return el;
  });

  function triggerClass(el, cls, ms, timerSetter) {
    if (!el) return;
    el.classList.remove('is-hit', 'is-kill', 'signal-hit', 'signal-kill', 'is-jar-gain', 'is-missile-gain', 'is-missile-fire', 'is-fish-gain');
    void el.offsetWidth;
    el.classList.add(cls);
    clearTimeout(timerSetter());
    timerSetter(setTimeout(() => el.classList.remove(cls), ms));
  }

  function popElement(el) {
    if (!el) return;
    el.classList.remove('fx-pop');
    void el.offsetWidth;
    el.classList.add('fx-pop');
    setTimeout(() => el.classList.remove('fx-pop'), 420);
  }

  function spawnBoomFx(x, y, text = '+1', perun = false) {
    const fx = $('hud-fx');
    if (!fx) return;
    const boom = document.createElement('div');
    boom.className = `fx-boom${perun ? ' is-perun' : ''}`;
    boom.style.left = `${x.toFixed(1)}px`;
    boom.style.top = `${y.toFixed(1)}px`;
    const sparks = Array.from({ length: 8 }, (_, i) => `<i class="fx-spark" style="--a:${i * 45}deg"></i>`).join('');
    boom.innerHTML = `<span class="fx-ring"></span>${sparks}<b class="fx-plus">${escapeHTML(text)}</b>`;
    fx.appendChild(boom);
    setTimeout(() => boom.remove(), 700);
  }

  function targetCenter(id, fallbackX, fallbackY) {
    const el = $(id);
    if (!el || typeof el.getBoundingClientRect !== 'function') return { x: fallbackX, y: fallbackY, el: null };
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return { x: fallbackX, y: fallbackY, el };
    return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5, el };
  }

  function spawnOrbToHud(payload = {}, camera = null) {
    const fx = $('hud-fx');
    if (!fx || typeof requestAnimationFrame !== 'function') return;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    let sx = vw * 0.5;
    let sy = vh * 0.44;
    if (camera && payload.pos) {
      _viewPos.set(payload.pos.x, payload.pos.y, payload.pos.z).project(camera);
      if (_viewPos.z > -1 && _viewPos.z < 1) {
        sx = Math.max(28, Math.min(vw - 28, (_viewPos.x + 1) * 0.5 * vw));
        sy = Math.max(28, Math.min(vh - 28, (1 - _viewPos.y) * 0.5 * vh));
      }
    }

    const killTarget = targetCenter('dash-killed', vw - 95, 132);
    const tx = killTarget.x;
    const ty = killTarget.y;
    const earnedCount = payload.missilesEarned || (payload.missileEarned ? 1 : 0);
    const missileEarned = earnedCount > 0;
    const missileBoomText = earnedCount > 1 ? `+${earnedCount} Шершні` : '+1 Шершень';

    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      spawnBoomFx(tx, ty, '+1', false);
      popElement(killTarget.el);
      if (missileEarned) {
        const missileTarget = targetCenter('dash-missiles', vw - 95, 98);
        spawnBoomFx(missileTarget.x, missileTarget.y, missileBoomText, true);
        popElement(missileTarget.el);
      }
      return;
    }

    // Brief burst ring where the Shahed went down
    const launch = document.createElement('span');
    launch.className = `fx-launch${missileEarned ? ' is-perun' : ''}`;
    launch.style.left = `${sx.toFixed(1)}px`;
    launch.style.top = `${sy.toFixed(1)}px`;
    fx.appendChild(launch);
    setTimeout(() => launch.remove(), 320);

    const orb = document.createElement('div');
    orb.className = `fx-orb${missileEarned ? ' is-perun' : ''}`;
    orb.style.left = `${sx.toFixed(1)}px`;
    orb.style.top = `${sy.toFixed(1)}px`;
    fx.appendChild(orb);

    // Quadratic Bezier arc peaking upward toward the top-right tactical HUD
    const midX = (sx + tx) * 0.5 + (sx < tx ? -40 : 40);
    const midY = Math.min(sy, ty) - Math.max(55, Math.min(160, Math.hypot(tx - sx, ty - sy) * 0.24));
    const duration = Math.max(380, Math.min(560, 320 + Math.hypot(tx - sx, ty - sy) * 0.26));
    const startTime = performance.now();
    let lastTrail = 0;

    const tick = (now) => {
      const raw = Math.min(1, (now - startTime) / duration);
      // Smooth ease-in-out curve that accelerates briskly into the HUD counter
      const t = raw < 0.5 ? 2 * raw * raw : 1 - Math.pow(-2 * raw + 2, 2) * 0.5;
      const omt = 1 - t;
      const x = omt * omt * sx + 2 * omt * t * midX + t * t * tx;
      const y = omt * omt * sy + 2 * omt * t * midY + t * t * ty;
      const scale = 0.85 + Math.sin(raw * Math.PI) * 0.45;
      orb.style.left = `${x.toFixed(1)}px`;
      orb.style.top = `${y.toFixed(1)}px`;
      orb.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(3)})`;

      if (now - lastTrail > 24 && raw < 0.94) {
        lastTrail = now;
        const dot = document.createElement('span');
        dot.className = `fx-trail${missileEarned ? ' is-perun' : ''}`;
        dot.style.left = `${x.toFixed(1)}px`;
        dot.style.top = `${y.toFixed(1)}px`;
        fx.appendChild(dot);
        setTimeout(() => dot.remove(), 280);
      }

      if (raw < 1) {
        requestAnimationFrame(tick);
      } else {
        orb.remove();
        spawnBoomFx(tx, ty, '+1', false);
        popElement(killTarget.el);
        if (missileEarned) {
          setTimeout(() => {
            const missileTarget = targetCenter('dash-missiles', vw - 95, 98);
            spawnBoomFx(missileTarget.x, missileTarget.y, missileBoomText, true);
            popElement(missileTarget.el);
          }, 110);
        }
      }
    };
    requestAnimationFrame(tick);
  }

  let patrol;
  const panel = $('patrol-panel'), grip = $('patrol-grip'), gripFill = $('grip-fill'), gripTrack = $('grip-track');
  const patrolTitle = $('patrol-title'), patrolDistance = $('patrol-distance'), gripScore = $('grip-score'), gripKeys = $('grip-keys');
  function updatePatrol(value) {
    patrol = value;
    const dragging = value.phase === 'drag';
    const latched = value.phase === 'latch';
    const active = dragging || latched || value.phase === 'chase';
    if (active === panel.hidden) panel.hidden = !active;
    panel.classList.toggle('is-held', dragging || latched);
    if (!active) return;
    if (grip.hidden === dragging) grip.hidden = !dragging;
    const title = dragging || latched
      ? value.feedback || 'Виривайся з хватки!'
      : value.waiting
        ? 'ТЦК чекає, поки додоїш…'
        : 'ТЦК наздоганяє!';
    if (patrolTitle.textContent !== title) patrolTitle.textContent = title;
    const range = `${dragging ? 'До буса' : latched ? 'Підмога' : 'Патруль'} · ${Math.ceil(value.distance)} м`;
    if (patrolDistance.textContent !== range) patrolDistance.textContent = range;
    if (dragging) {
      const progress = value.tethered ? (value.tetherAir || 0) : (value.struggle || 0);
      const showBar = value.tethered || (value.struggle || 0) > 0;
      gripTrack.hidden = !showBar;
      if (showBar) {
        gripFill.style.width = `${Math.round(Math.max(0, Math.min(1, progress)) * 100)}%`;
      }
      const statusText = value.tethered
        ? `Натяг ${Math.round((value.tetherAir || 0) * 100)}%`
        : (value.struggle || 0) > 0
          ? `Ривок ${Math.round((value.struggle || 0) * 100)}%`
          : '';
      if (gripScore.textContent !== statusText) gripScore.textContent = statusText;
      const hintHtml = value.tethered
        ? 'Тримай <kbd>ЛКМ</kbd> — хватка зараз трісне!'
        : (value.struggle || 0) > 0
          ? 'Ще <kbd>WASD</kbd> + <kbd>Space</kbd> — розштовхаєш обох!'
          : '<kbd>ЛКМ</kbd> зачіп · <kbd>WASD</kbd> + <kbd>Space</kbd> ривок';
      if (gripKeys.innerHTML !== hintHtml) gripKeys.innerHTML = hintHtml;
    }
  }

  function map(position, heading, defense = null, playerScale = 1) {
    if (!city) return;
    const ctx = context, scale = 0.48;
    const { width, height } = ctx.canvas;
    const centerX = width / 2, centerY = height / 2;
    const buildingRangeX = centerX / scale + 72, buildingRangeZ = centerY / scale + 72;
    const night = !!defense?.night;
    ctx.clearRect(0, 0, width, height); ctx.save();
    ctx.fillStyle = night ? '#111f2a' : '#e2e6da'; ctx.fillRect(0, 0, width, height);
    ctx.translate(centerX, centerY); ctx.scale(scale, scale); ctx.translate(-position.x, -position.z);
    const drawPath = (points, closed = false) => {
      if (!points?.length) return;
      ctx.beginPath(); points.forEach(([x, z], index) => index ? ctx.lineTo(x, z) : ctx.moveTo(x, z));
      if (closed) ctx.closePath();
    };
    ctx.fillStyle = night ? '#1a3648' : '#79a9b9';
    for (const area of city.waterAreas || []) { drawPath(area.points, true); ctx.fill(); }
    ctx.strokeStyle = night ? '#2e444f' : '#faf9ee'; ctx.lineCap = 'round';
    for (const road of city.roads || []) { ctx.lineWidth = Math.max(5, road.width || 7); drawPath(road.points); ctx.stroke(); }
    ctx.fillStyle = night ? '#3c505a' : '#9ba8a5';
    for (const building of city.buildings) {
      if (Math.abs(building.center.x - position.x) > buildingRangeX || Math.abs(building.center.z - position.z) > buildingRangeZ) continue;
      drawPath(building.footprint, true); ctx.fill();
    }
    for (const place of places) {
      if (!place.point) continue;
      const [x,z]=place.point;
      const patrolPigeons = place.kind === 'patrol-pigeons';
      if (place.kind==='locker') {
        const r=9;
        ctx.fillStyle='#eb1f27'; ctx.strokeStyle='#ffffff'; ctx.lineWidth=2.5;
        ctx.beginPath();
        ctx.moveTo(x,z-r); ctx.lineTo(x+r,z); ctx.lineTo(x,z+r); ctx.lineTo(x-r,z); ctx.closePath();
        ctx.stroke(); ctx.fill();
      } else {
        ctx.fillStyle=patrolPigeons ? '#824e72' : place.kind==='pigeons' ? '#b77b35' : place.kind==='deer' ? '#a96b3d' : place.kind==='tram' ? '#2b9876' : '#715d88';
        ctx.strokeStyle='#fff8e1'; ctx.lineWidth=3;
        ctx.beginPath();ctx.arc(x,z,patrolPigeons?10:7,0,Math.PI*2);ctx.fill();ctx.stroke();
      }
      ctx.fillStyle=night ? '#d8e6ed' : '#244353';ctx.font=patrolPigeons?'bold 18px sans-serif':'bold 14px sans-serif';ctx.textAlign='left';
      if (patrolPigeons) {
        ctx.strokeStyle=night?'#111f2a':'#fff8e1';
        ctx.lineWidth=4;
        ctx.strokeText(place.label,x+12,z+5);
      }
      ctx.fillText(place.label,x+12,z+5);
    }
    if (defense) {
      // Daytime donation jars ("банки")
      for (const j of defense.jars || []) {
        ctx.strokeStyle = 'rgba(255, 224, 118, 0.9)';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(j.x, j.z, 13, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#38e898';
        ctx.beginPath(); ctx.arc(j.x, j.z, 7.5, 0, Math.PI * 2); ctx.fill();
      }
      // Dynamic defense targets
      for (const target of defense.targets || []) {
        if (target.alarm) {
          ctx.strokeStyle = 'rgba(255, 66, 56, 0.9)';
          ctx.lineWidth = 4;
          ctx.beginPath(); ctx.arc(target.x, target.z, 18, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.fillStyle = target.destroyed ? '#e0463c' : target.damaged ? '#f2a840' : '#4ee28e';
        ctx.strokeStyle = '#0e1b24'; ctx.lineWidth = 3;
        ctx.fillRect(target.x - 9, target.z - 9, 18, 18);
        ctx.strokeRect(target.x - 9, target.z - 9, 18, 18);
      }
      // Rooftop AA turrets around player
      for (const t of defense.turrets || []) {
        if (t.nearest && defense.deployed && !t.occupied) {
          ctx.strokeStyle = 'rgba(255, 224, 112, 0.88)';
          ctx.lineWidth = 4;
          ctx.beginPath(); ctx.arc(t.x, t.z, 19, 0, Math.PI * 2); ctx.stroke();
        } else if (t.alarm) {
          ctx.strokeStyle = 'rgba(255, 66, 56, 0.85)';
          ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(t.x, t.z, 16, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.fillStyle = t.occupied ? '#ffffff' : t.disabled ? '#e0463c' : '#56d1f5';
        ctx.strokeStyle = '#0e1b24'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(t.x, t.z, 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    }
    if (patrol && patrol.phase !== 'off') {
      const { x, z } = patrol.van;
      ctx.fillStyle = '#403c2b'; ctx.fillRect(x - 12, z - 8, 24, 16);
      ctx.strokeStyle = '#ffcb75'; ctx.lineWidth = 3; ctx.strokeRect(x - 12, z - 8, 24, 16);
      ctx.font = 'bold 16px sans-serif'; ctx.textAlign = 'left'; ctx.fillText('ТЦК', x + 16, z + 6);
    }
    ctx.restore();
    if (defense?.drones?.length) {
      const edgeX = centerX - 24, edgeY = centerY - 24;
      for (const d of defense.drones) {
        const sx = (d.x - position.x) * scale, sz = (d.z - position.z) * scale;
        const clamp = Math.max(1, Math.abs(sx) / edgeX, Math.abs(sz) / edgeY);
        ctx.save();
        ctx.translate(centerX + sx / clamp, centerY + sz / clamp);
        ctx.rotate(-d.heading);
        if (d.diving) {
          ctx.strokeStyle = 'rgba(255, 59, 48, 0.78)';
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI * 2); ctx.stroke();
        }
        if (d.mega) ctx.scale(1.65, 1.65);
        ctx.fillStyle = d.mega ? '#ff2f42' : d.diving ? '#ff2d20' : '#ff6b4a';
        ctx.strokeStyle = '#fff5d6'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(0, 8); ctx.lineTo(-6, -6); ctx.lineTo(6, -6); ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.restore();
      }
    }
    const arrowScale = Math.min(2.35, 1 + Math.log2(Math.max(1, playerScale)) * 0.28);
    ctx.save(); ctx.translate(centerX, centerY); ctx.rotate(-heading); ctx.scale(arrowScale, arrowScale);
    ctx.fillStyle = night ? '#f3d182' : '#244e63'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3 / arrowScale;
    ctx.beginPath(); ctx.moveTo(0, 13); ctx.lineTo(-8, -8); ctx.lineTo(0, -3); ctx.lineTo(8, -8); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  function updateMarkers(state, camera, defense = null, deer = null, tram = null) {
    if (deer) latestDeer = deer;
    if (tram) latestTram = tram;
    const anchor = state.anchor || state.candidateAnchor;
    $('anchor-range').textContent = anchor?.distanceTo ? `${Math.round(anchor.distanceTo(state.position))} м` : '';
    const point = anchor && camera ? anchor.clone().project(camera) : null;
    const visible = point && point.z > -1 && point.z < 1 && Math.abs(point.x) < .96 && Math.abs(point.y) < .94;
    $('anchor-marker').hidden = !visible;
    if (visible) {
      $('anchor-marker').style.left = `${(point.x + 1) * 50}%`;
      $('anchor-marker').style.top = `${(1 - point.y) * 50}%`;
    }

    const droneLine = state.droneLine;
    const droneTarget = droneLine && ['cast', 'tow', 'reel'].includes(droneLine.phase) ? droneLine.anchor : state.droneAim;
    const fishTarget = !anchor ? (droneTarget || state.fishingAnchor || state.fishingCandidate) : null;
    const fishPoint = fishTarget && camera ? fishTarget.clone().project(camera) : null;
    const fishVis = !!(fishPoint && fishPoint.z > -1 && fishPoint.z < 1 && Math.abs(fishPoint.x) < 0.96 && Math.abs(fishPoint.y) < 0.94);
    const fishMarker = $('fish-marker');
    fishMarker.hidden = !fishVis;
    if (fishVis) {
      const fPhase = state.fishingPhase || 'idle';
      fishMarker.classList.toggle('is-cast', !!state.fishingAnchor || !!droneLine);
      fishMarker.classList.toggle('is-bite', fPhase === 'bite' || droneLine?.phase === 'tow');
      fishMarker.classList.toggle('is-reel', fPhase === 'reel' || droneLine?.phase === 'reel');
      fishMarker.style.left = `${(fishPoint.x + 1) * 50}%`;
      fishMarker.style.top = `${(1 - fishPoint.y) * 50}%`;
      $('fish-range').textContent = droneTarget
        ? (droneLine && droneLine.phase !== 'cast'
          ? `${droneLine.spinning ? 'РОЗКРУТКА!' : droneLine.phase === 'tow' ? 'ТЯГНЕ!' : 'СТЯГУЄМО!'} · ${Math.round(droneTarget.distanceTo(state.position))} м`
          : `ШАХЕД · ${Math.round(droneTarget.distanceTo(state.position))} м`)
        : fPhase === 'bite'
        ? 'КЛЮЄ!'
        : fPhase === 'reel'
          ? 'Є РИБА!'
          : state.fishingAnchor
            ? 'Чекаємо…'
            : (fishTarget.distanceTo ? `${Math.round(fishTarget.distanceTo(state.position))} м` : '');
    }

    // Daytime hryvnia wads on-screen pips & off-screen directional chevrons
    let jarPipIdx = 0;
    let jarArrowIdx = 0;
    if (defense?.phase === 'day' && defense?.jars?.length && camera) {
      for (const j of defense.jars) {
        if (jarPipIdx >= jarPipPool.length) break;
        const dist = Math.hypot(j.x - state.position.x, (j.y || 0) - state.position.y, j.z - state.position.z);
        if (dist < 14 || dist > 460) continue;
        const jp = state.position.clone().set(j.x, (j.y || 0) + 1.0, j.z).project(camera);
        if (jp.z > -1 && jp.z < 1 && Math.abs(jp.x) < 0.9 && Math.abs(jp.y) < 0.88) {
          const el = jarPipPool[jarPipIdx++];
          el.hidden = false;
          el.classList.toggle('is-window', j.kind === 'window');
          el.style.left = `${(jp.x + 1) * 50}%`;
          el.style.top = `${(1 - jp.y) * 50}%`;
          el.querySelector('b').textContent = `${Math.round(dist)} м`;
        }
      }
      const offscreenJars = computeOffscreenJarMarkers(defense.jars, state.position, camera);
      const minDim = Math.min(window.innerWidth || 1280, window.innerHeight || 720);
      const radius = Math.max(96, Math.min(182, minDim * 0.25));
      for (const m of offscreenJars) {
        if (jarArrowIdx >= jarArrowPool.length) break;
        const el = jarArrowPool[jarArrowIdx++];
        el.hidden = false;
        el.classList.toggle('is-window', m.kind === 'window');
        const ox = (m.ux * radius).toFixed(1);
        const oy = (m.uy * radius).toFixed(1);
        const scale = (0.86 + m.closeness * 0.28).toFixed(3);
        el.style.opacity = (0.42 + m.closeness * 0.48).toFixed(3);
        el.style.transform = `translate(calc(-50% + ${ox}px), calc(-50% + ${oy}px))`;
        el.querySelector('svg').style.transform = `rotate(${m.angle.toFixed(4)}rad) scale(${scale})`;
        el.querySelector('b').textContent = `${Math.round(m.dist)}м`;
      }
    }
    for (let i = jarPipIdx; i < jarPipPool.length; i++) jarPipPool[i].hidden = true;
    for (let i = jarArrowIdx; i < jarArrowPool.length; i++) jarArrowPool[i].hidden = true;

    // Nearest turret marker during dusk & night alert when not mounted
    const showTurretMarkers = !!(defense?.deployed && !defense.mounted && (defense.phase === 'night' || defense.dusk));
    const nearestPos = showTurretMarkers ? defense.nearestTurret?.position : null;
    if (nearestPos && camera) {
      const dist = Math.round(nearestPos.distanceTo(state.position));
      const p = nearestPos.clone().add({ x: 0, y: 2.2, z: 0 }).project(camera);
      let nx = p.x, ny = p.y;
      if (p.z > 1) { nx = -nx; ny = -Math.max(0.86, Math.abs(ny)); }
      nx = Math.max(-0.9, Math.min(0.9, nx));
      ny = Math.max(-0.86, Math.min(0.86, ny));
      $('turret-marker').hidden = false;
      $('turret-marker').style.left = `${(nx + 1) * 50}%`;
      $('turret-marker').style.top = `${(1 - ny) * 50}%`;
      $('turret-range').textContent = `Турель · ${dist} м`;
    } else {
      $('turret-marker').hidden = true;
    }

    // Subtle rooftop pips for the remaining turrets in the circle around the player
    let turretPipIdx = 0;
    if (showTurretMarkers && camera) {
      for (const t of defense.turrets || []) {
        if (t.nearest || t.occupied || turretPipIdx >= turretPipPool.length) continue;
        const tp = state.position.clone().set(t.x, (t.y || 0) + 2.4, t.z).project(camera);
        if (tp.z > -1 && tp.z < 1 && Math.abs(tp.x) < 0.92 && Math.abs(tp.y) < 0.88) {
          const el = turretPipPool[turretPipIdx++];
          el.hidden = false;
          el.classList.toggle('is-alarm', !!t.alarm || !!t.disabled);
          el.style.left = `${(tp.x + 1) * 50}%`;
          el.style.top = `${(1 - tp.y) * 50}%`;
        }
      }
    }
    for (let i = turretPipIdx; i < turretPipPool.length; i++) turretPipPool[i].hidden = true;

    const whipLock = state.tram ? defense?.tramWhip?.target : null;
    let diamondCount = 0;
    visibleDronePips.clear();
    if (defense?.phase === 'night' && camera) {
      for (const d of defense.drones || []) {
        const electrified = whipLock?.id === d.id;
        if (d.mega) {
          const point = _ndc.set(d.x, d.y, d.z).project(camera);
          if (point.z <= -1 || point.z >= 1 || Math.abs(point.x) > .88 || Math.abs(point.y) > .86) continue;
          let el = dronePips.get(d.id);
          if (!el) {
            el = document.createElement('span');
            el.className = 'mega-marker';
            el.innerHTML = '<i></i><b></b><span class="drone-health"></span>';
            $('drone-pips').appendChild(el);
            dronePips.set(d.id, el);
          }
          const group = defense.wave > 1;
          visibleDronePips.add(d.id);
          el.classList.toggle('is-group', group);
          el.classList.toggle('is-falling', d.falling);
          el.classList.toggle('is-electrified', electrified);
          el.querySelector('b').textContent = d.falling ? 'ПАДАЄ' : group ? 'МЕГА' : 'МЕГАШАХЕД';
          el.style.left = `${(1 + point.x) * 50}%`;
          el.style.top = `${(1 - point.y) * 50}%`;
          el.style.setProperty('--drone-health', d.hp / d.maxHp);
          continue;
        }
        const showHealth = electrified || d.hp < d.maxHp || !!defense.mounted;
        const dist = Math.hypot(d.x - state.position.x, (d.y || 0) - state.position.y, d.z - state.position.z);
        const near = dist >= 12 && dist <= 320;
        if (!near && !showHealth) continue;
        const dp = _ndc.set(d.x, d.y, d.z).project(camera);
        if (dp.z > -1 && dp.z < 1 && Math.abs(dp.x) < 0.94 && Math.abs(dp.y) < 0.90) {
          const showDiamond = near && !electrified && diamondCount < 8 && Math.hypot(dp.x, dp.y) >= 0.045;
          if (!showHealth && !showDiamond) continue;
          if (showDiamond) diamondCount++;
          let el = dronePips.get(d.id);
          if (!el) {
            el = document.createElement('span');
            el.className = 'drone-pip';
            el.innerHTML = '<i></i><span class="drone-health"></span>';
            $('drone-pips').appendChild(el);
            dronePips.set(d.id, el);
          }
          visibleDronePips.add(d.id);
          el.firstElementChild.hidden = !showDiamond;
          el.lastElementChild.hidden = !showHealth;
          el.classList.toggle('is-diving', !!d.diving);
          el.classList.toggle('is-electrified', electrified);
          el.style.setProperty('--drone-health', d.hp / d.maxHp);
          el.style.left = `${(dp.x + 1) * 50}%`;
          el.style.top = `${(1 - dp.y) * 50}%`;
        }
      }
    }
    for (const [id, el] of dronePips) el.hidden = !visibleDronePips.has(id);

    // Unobtrusive directional chevrons for off-screen / behind Shaheds
    let droneArrowIdx = 0;
    if (defense?.phase === 'night' && camera) {
      const offscreen = computeOffscreenDroneMarkers(defense.drones, state.position, camera);
      const minDim = Math.min(window.innerWidth || 1280, window.innerHeight || 720);
      const radius = Math.max(88, Math.min(168, minDim * (defense?.mounted?.aiming ? 0.19 : 0.23)));
      for (const m of offscreen) {
        if (droneArrowIdx >= droneArrowPool.length) break;
        const el = droneArrowPool[droneArrowIdx++];
        el.hidden = false;
        el.classList.toggle('is-diving', m.diving);
        el.classList.toggle('is-mega', m.mega);
        const ox = (m.ux * radius).toFixed(1);
        const oy = (m.uy * radius).toFixed(1);
        const scale = m.mega ? 1.6 : (0.86 + m.closeness * 0.32 + (m.diving ? 0.12 : 0)).toFixed(3);
        el.style.opacity = m.mega ? 1 : (m.diving ? (0.58 + m.closeness * 0.32) : (0.24 + m.closeness * 0.44)).toFixed(3);
        el.style.transform = `translate(calc(-50% + ${ox}px), calc(-50% + ${oy}px)) rotate(${m.angle.toFixed(4)}rad) scale(${scale})`;
      }
    }
    for (let i = droneArrowIdx; i < droneArrowPool.length; i++) droneArrowPool[i].hidden = true;

    // Preview the active weapon's target in the same HUD bracket.
    const mounted = defense?.mounted;
    const seekerLock = $('seeker-lock');
    const hasMissiles = (mounted ? mounted.missiles : defense?.missiles) > 0;
    const handLockReady = !mounted && defense?.phase === 'night' && defense?.canHandLaunch !== false && hasMissiles;
    const locked = state.tram ? whipLock : (mounted || handLockReady) && defense?.lockedDrone;
    if (camera && locked) {
      const lp = state.position.clone().set(locked.x, locked.y, locked.z).project(camera);
      const lockVis = lp.z > -1 && lp.z < 1 && Math.abs(lp.x) < 0.96 && Math.abs(lp.y) < 0.94;
      seekerLock.hidden = !lockVis;
      if (lockVis) {
        seekerLock.classList.toggle('is-armed', !whipLock && hasMissiles);
        seekerLock.classList.toggle('is-whip', !!whipLock);
        seekerLock.style.left = `${(lp.x + 1) * 50}%`;
        seekerLock.style.top = `${(1 - lp.y) * 50}%`;
        const distance = `${locked.dist || 0} м`;
        const launchLabel = touch?.active ? 'Шершень' : 'ЗАХВАТ';
        $('seeker-dist').textContent = whipLock ? 'СТРУМ' : hasMissiles ? `${launchLabel} · ${distance}` : distance;
      }
    } else {
      seekerLock.hidden = true;
    }

    // Subtle optical lead pip when holding Shift zoom on turret
    const lead = defense?.leadPoint && camera ? defense.leadPoint.clone().project(camera) : null;
    const leadVisible = lead && lead.z > -1 && lead.z < 1 && Math.abs(lead.x) < 0.96 && Math.abs(lead.y) < 0.94;
    $('lead-marker').hidden = !leadVisible;
    if (leadVisible) {
      $('lead-marker').style.left = `${(lead.x + 1) * 50}%`;
      $('lead-marker').style.top = `${(1 - lead.y) * 50}%`;
    }

    const nowMs = performance.now();
    if (state.tram) tramSpotUntil = 0;
    const grabbedNow = !!(state.grabbed || state.patrolLegSide || state.mode === 'dragged');
    if (nowMs < patrolSpotUntil) {
      if (grabbedNow && state.position) {
        latestPatrolSpot = {
          position: [state.position.x, state.position.y, state.position.z],
          height: (character === 'boxer' ? 2.24 : 1.8) * (state.scale || 1) - (state.halfHeight || 1.05),
          extraLift: 0.48 * Math.max(1, Math.sqrt(state.scale || 1)),
        };
        if (patrolSpotUntil - nowMs < 1100) patrolSpotUntil = nowMs + 1100;
      } else if (nowMs - patrolSpotStartedAt > 900 && patrolSpotUntil - nowMs > 420) {
        patrolSpotUntil = nowMs + 420;
      }
    }
    updateSpotCalloutElement($('deer-spot-marker'), SPOT_CALLOUTS.deerSpot, deer || latestDeer, camera, nowMs, deerSpotUntil);
    updateSpotCalloutElement($('tram-spot-marker'), SPOT_CALLOUTS.tramSpot, tram || latestTram, camera, nowMs, tramSpotUntil);
    updateSpotCalloutElement($('patrol-spot-marker'), SPOT_CALLOUTS.patrolSpot, latestPatrolSpot, camera, nowMs, patrolSpotUntil);
  }

  return {
    updatePatrol,
    loading(text, progress) { $('loading-text').textContent = text; $('loading-progress').style.width = `${progress * 100}%`; },
    ready(value, localPlaces = []) { city = value; places = localPlaces; host.classList.add('ready'); $('character').disabled=false; },
    characterLoading(name, value) {
      const loading = Boolean(name);
      $('character-loading').hidden = !loading;
      $('start').disabled = $('character').disabled = loading;
      const label = name ? `${name} · ${value === 1 ? 'Готуємо модель…' : 'Завантажуємо модель…'}` : '';
      if ($('character-loading-label').textContent !== label) $('character-loading-label').textContent = label;
      const progress = $('character-progress');
      if (value === undefined) progress.removeAttribute('value');
      else progress.value = value;
    },
    character(value) {
      character=value; $('character').value=value;
      $('tether-key').textContent=value==='boxer'?'бинт':value==='lera'?'ліска':'коса';
      $('tether-control').textContent=value==='boxer'?'Бинти й підтягування':value==='lera'?'Вудочка, ліска й підтягування':'Коса й підтягування';
      $('intro').innerHTML=value==='boxer'
        ? 'Каштани цвітуть. Район живе.<br>Сьогодні у важкій вазі — весь лівий берег.'
        : value==='lera'
          ? 'Каштани цвітуть. Район живе.<br>Хтось сьогодні вийшов на Позняки з вудочкою.'
          : 'Каштани цвітуть. Район живе.<br>У когось сьогодні дуже довга коса.';
    },
    paused(value, hasPlayed) {
      host.classList.toggle('paused', value); host.classList.toggle('playing', !value);
      $('menu').classList.toggle('is-title', !hasPlayed);
      $('menu').hidden = !value;
      $('start').firstChild.textContent = hasPlayed ? 'Продовжити ' : 'Полетіли ';
    },
    error(message) { $('fatal').hidden = false; $('fatal').textContent = message; host.querySelector('.loading').hidden = true; },
    toast(text, seconds = 4) { $('toast').textContent = text; toastUntil = performance.now() + seconds * 1000; $('toast').classList.add('show'); },
    signal(type, payload = {}, camera = null) {
      if (type === 'megaShahed') {
        megaAlertUntil = performance.now() + 6500;
        const { count = 1, escorts = 0 } = payload;
        const raid = count === 1 ? 'ЧЕРВОНИЙ МЕГАШАХЕД' : `МЕГАШАХЕДИ ×${count}`;
        $('mega-alert').textContent = `УВАГА · ${raid}${escorts ? ` · ЕСКОРТ ×${escorts}` : ''}`;
        $('mega-alert').classList.add('show');
      } else if (SPOT_CALLOUTS[type]) {
        const spec = SPOT_CALLOUTS[type];
        const nowMs = performance.now();
        if (type === 'deerSpot') {
          if (payload?.position) latestDeer = payload;
          deerSpotUntil = nowMs + spec.durationMs;
        } else if (type === 'tramSpot') {
          if (payload?.position) latestTram = payload;
          tramSpotUntil = nowMs + spec.durationMs;
        } else if (type === 'patrolSpot') {
          if (payload?.position) latestPatrolSpot = payload;
          patrolSpotStartedAt = nowMs;
          patrolSpotUntil = nowMs + spec.durationMs;
        }
        const marker = $(spec.id);
        if (marker) {
          marker.hidden = false;
          marker.classList.remove('is-active', 'is-fading', 'is-offscreen');
          void marker.offsetWidth;
          marker.classList.add('is-active');
        }
      } else if (type === 'droneHit') {
        triggerClass($('crosshair-hit'), 'is-hit', 180, (t) => t !== undefined ? (hitTimer = t) : hitTimer);
      } else if (type === 'droneKill') {
        triggerClass($('crosshair-hit'), 'is-kill', 420, (t) => t !== undefined ? (hitTimer = t) : hitTimer);
        triggerClass($('defense-signal'), 'signal-kill', 850, (t) => t !== undefined ? (signalTimer = t) : signalTimer);
        triggerClass($('air-status'), 'is-kill', 900, (t) => t !== undefined ? (statusTimer = t) : statusTimer);
        triggerClass($('tactical-dash'), 'is-kill', 750, (t) => t !== undefined ? (dashTimer = t) : dashTimer);
        spawnOrbToHud(payload, camera);
      } else if (type === 'targetHit') {
        triggerClass($('defense-signal'), 'signal-hit', 1150, (t) => t !== undefined ? (signalTimer = t) : signalTimer);
        triggerClass($('air-status'), 'is-hit', 1150, (t) => t !== undefined ? (statusTimer = t) : statusTimer);
      } else if (type === 'playerHit') {
        triggerClass($('defense-signal'), 'signal-hit', 1150, (t) => t !== undefined ? (signalTimer = t) : signalTimer);
      } else if (type === 'allClear' && (payload.intact || 0) > 0) {
        triggerClass($('defense-signal'), 'signal-kill', 950, (t) => t !== undefined ? (signalTimer = t) : signalTimer);
      } else if (type === 'jarPickup') {
        triggerClass($('tactical-dash'), payload.completed ? 'is-missile-gain' : 'is-jar-gain', 750, (t) => t !== undefined ? (dashTimer = t) : dashTimer);
        const jarTarget = targetCenter('dash-jar-val', (window.innerWidth || 1280) - 95, 76);
        spawnBoomFx(jarTarget.x, jarTarget.y, '+1', false);
        popElement(jarTarget.el);
        if (payload.completed) {
          const missileTarget = targetCenter('dash-missiles', (window.innerWidth || 1280) - 95, 108);
          setTimeout(() => {
            spawnBoomFx(missileTarget.x, missileTarget.y, '+1 Шершень', true);
            popElement(missileTarget.el);
          }, 90);
        }
      } else if (type === 'missileLaunch') {
        triggerClass($('tactical-dash'), 'is-missile-fire', 600, (t) => t !== undefined ? (dashTimer = t) : dashTimer);
      } else if (type === 'fishCatch') {
        triggerClass($('tactical-dash'), 'is-fish-gain', 820, (t) => t !== undefined ? (dashTimer = t) : dashTimer);
        triggerClass($('crosshair-hit'), 'is-kill', 420, (t) => t !== undefined ? (hitTimer = t) : hitTimer);
        const fishTarget = targetCenter('dash-scale', (window.innerWidth || 1280) - 95, 168);
        spawnBoomFx(fishTarget.x, fishTarget.y, `Зріст ${formatScale(payload.scale)}`, true);
        popElement(fishTarget.el);
      }
    },
    updateMarkers,
    update(state, now, interaction = '', camera, defense = null, fps = 0) {
      $('fps-counter').textContent = `${fps} FPS`;
      const pScale = state.scale || 1;
      const speed = Math.round((state.speed || 0) * 3.6);
      $('speed').textContent = speed; $('speed-bar').style.width = `${Math.min(100, speed / (1.8 * pScale))}%`;
      $('motion-label').textContent = state.droneLine
        ? (state.droneLine.spinning ? 'У закруті з шахедом!' : state.droneLine.phase === 'tow' ? 'Хто кого зловив?!' : state.droneLine.phase === 'reel' ? 'Стягуємо з неба!' : state.droneLine.phase === 'miss' ? (character === 'lera' ? 'Не клюнуло!' : 'Промах!') : (character === 'lera' ? 'Повітряна риболовля' : 'Полювання на шахед'))
        : state.fishingPhase === 'bite'
        ? 'Клює! Підсікай!'
        : state.fishingPhase === 'reel'
          ? 'Тягнемо рибину!'
          : state.fishingPhase === 'wait' || state.fishingPhase === 'cast'
            ? 'Рибалимо на озері'
            : character==='boxer' && state.mode==='swing'
              ? 'Бинти тримають'
              : character==='lera' && state.mode==='swing'
                ? 'Ліска тримає'
                : character==='lera' && state.mode==='pull'
                  ? 'Підсікаємо до даху'
                  : modeNames[state.mode] || 'Позняки під ногами';
      host.classList.toggle('has-anchor', !!state.anchor);
      host.classList.toggle('has-candidate', !!state.candidateAnchor);
      host.classList.toggle('has-fish-candidate', !!state.droneAim || !!(state.fishingCandidate && !state.fishingAnchor && !state.anchor));
      host.classList.toggle('is-fishing', !!state.fishingAnchor || !!state.droneLine);
      host.classList.toggle('is-fish-bite', state.fishingPhase === 'bite');
      host.classList.toggle('can-climb', !!(state.actions?.wallClimb && !state.actions?.wallClimbing));
      host.classList.toggle('is-climbing', !!state.actions?.wallClimbing);
      host.classList.toggle('on-tram', !!state.tram);
      host.classList.toggle('on-turret', !!defense?.mounted);
      host.classList.toggle('aiming', !!defense?.mounted?.aiming);
      host.classList.toggle('overheated', !!defense?.mounted?.overheated);
      host.classList.toggle('night-mode', !!defense?.night);
      host.classList.toggle('dusk-mode', !!defense?.dusk);
      host.classList.toggle('alert-mode', defense?.phase === 'night');

      updateMarkers(state, camera, defense);

      // Barrel heat bar
      const mounted = defense?.mounted;
      $('heat-panel').hidden = !mounted;
      if (mounted) {
        $('heat-bar').style.width = `${Math.round(mounted.heat * 100)}%`;
        $('heat-label').textContent = mounted.overheated ? 'ПЕРЕГРІВ!' : 'Нагрів стволів';
      }

      // Air defense status banner & target integrity dots + permanent top-right dashboard
      if (defense) {
        if (defense.phase === 'day') {
          const secs = Math.ceil(defense.dayRemaining || 0);
          const m = Math.floor(secs / 60), s = String(secs % 60).padStart(2, '0');
          const nextWave = defense.nextWave || (defense.wave || 0) + 1;
          const nextPreview = defense.nextWaveTotal
            ? `Ніч ${nextWave} (${defense.nextWaveTotal} шахедів)`
            : `Ніч ${nextWave}`;
          $('air-phase').textContent = defense.dusk ? 'Сутінки' : 'Спокійно';
          $('air-detail').innerHTML = defense.dusk
            ? `Турелі на дахах · ${nextPreview} за ${m}:${s}`
            : defense.wave > 0
              ? `${nextPreview} за ${m}:${s} · <kbd>N</kbd>`
              : `Ніч за ${m}:${s} · <kbd>N</kbd>`;
        } else if (defense.phase === 'night') {
          $('air-phase').textContent = defense.waveTitle
            ? `ТРИВОГА · Ніч ${defense.wave} · ${defense.waveTitle}`
            : `ТРИВОГА · Хвиля ${defense.wave}`;
          $('air-detail').textContent = `Шахедів: ${defense.dronesRemaining} · Збито: ${defense.waveShotDown}/${defense.waveTotal}`;
        } else {
          $('air-phase').textContent = `Відбій · Ніч ${defense.wave}`;
          $('air-detail').textContent = `Збито ${defense.waveShotDown}/${defense.waveTotal} · Цілих ${defense.intactTargets}/${defense.totalTargets}`;
        }
        const targetsEl = $('air-targets');
        if (defense.deployed && defense.targets?.length) {
          targetsEl.innerHTML = defense.targets
            .map((t) => `<i class="${t.destroyed ? 'is-destroyed' : t.damaged ? 'is-damaged' : 'is-intact'}${t.alarm ? ' is-alarm' : ''}" title="${escapeHTML(t.label)}"></i>`)
            .join('');
        } else {
          targetsEl.innerHTML = '';
        }

        const dash = $('tactical-dash');
        const jarBank = defense.jarBank || 0;
        const jarsPerMissile = defense.jarsPerMissile || 3;
        const jarsCollected = defense.jarsCollected || 0;
        const missiles = defense.missiles || 0;
        const totalKilled = defense.totalShotDown || 0;
        const totalDrones = defense.totalWaveDrones || 0;
        const pct = totalDrones > 0 ? Math.round((totalKilled / totalDrones) * 100) : 0;
        const lockReady = (mounted || (defense.phase === 'night' && defense.canHandLaunch !== false)) && defense.lockedDrone && missiles > 0;

        dash.classList.toggle('has-missiles', missiles > 0);
        dash.classList.toggle('is-locked', !!lockReady);
        dash.classList.toggle('is-night', defense.phase === 'night');

        $('dash-badge').textContent = defense.phase === 'night'
          ? `ТРИВОГА · ХВ.${defense.wave}`
          : defense.dusk
            ? 'СУТІНКИ · ППО'
            : defense.phase === 'clear'
              ? 'СВІТАНОК'
              : `ДЕНЬ · ЗБІР (${defense.jars?.length || 0})`;

        const pips = $('dash-jar-pips').children;
        const fullFlash = dash.classList.contains('is-missile-gain');
        for (let i = 0; i < pips.length; i++) pips[i].classList.toggle('filled', fullFlash || i < jarBank);
        const fillRatio = fullFlash ? 1 : Math.max(0, Math.min(1, jarBank / jarsPerMissile));
        const fillH = +(18.7 * fillRatio).toFixed(2);
        const fillRect = $('dash-jar-fill');
        fillRect.setAttribute('y', String(+(27.2 - fillH).toFixed(2)));
        fillRect.setAttribute('height', String(fillH));
        $('dash-jar-val').textContent = `${fullFlash ? jarsPerMissile : jarBank}/${jarsPerMissile}`;
        $('dash-jar-sub').textContent = jarsCollected > 0 ? `зібрано пачок: ${jarsCollected}` : '3 пачки = 1 «Шершень»';

        const killBank = defense.killBank || 0;
        const killsPerMissile = defense.killsPerMissile || 3;
        $('dash-missiles').textContent = missiles;
        $('dash-missile-sub').textContent = mounted
          ? (defense.lockedDrone && missiles > 0 ? 'ціль захоплена!' : missiles > 0 ? 'готові до запуску' : `збий ще ${killsPerMissile - killBank} шахед${killsPerMissile - killBank === 1 ? '' : 'и'}`)
          : (missiles > 0
            ? (defense.phase === 'night'
              ? (defense.lockedDrone ? 'ціль захоплена · ПКМ з руки!' : 'ПКМ — запустити з руки!')
              : 'готові · ПКМ вночі з руки')
            : defense.phase === 'night' ? `до «Шершня»: ${killBank}/${killsPerMissile} шахедів` : '3 пачки або 3 шахеди');
        $('dash-missile-key').textContent = lockReady ? 'ЗАХВАТ' : 'ПКМ';

        $('dash-killed').textContent = totalKilled;
        $('dash-total').textContent = totalDrones;
        $('dash-pct').textContent = totalDrones > 0 ? `${pct}%` : '—';
        $('dash-wave-sub').textContent = defense.phase === 'night'
          ? `Хвиля ${defense.wave} · в небі ${defense.drones?.length || 0}`
          : defense.wave > 0
            ? `Хвиль пройдено: ${defense.wavesCleared || 0}`
            : 'Очікування ночі';
      }

      const fishCaught = state.fishCaught || 0;
      const milkedCount = state.milkedCount || 0;
      const targetScale = state.targetScale || pScale;
      $('tactical-dash').classList.toggle('has-growth', Math.abs(targetScale - 1) > 0.05 || fishCaught > 0 || milkedCount > 0);
      $('dash-scale').textContent = formatScale(targetScale);
      $('dash-fish-count').textContent = `${fishCaught}`;
      $('dash-fish-sub').textContent = (fishCaught > 0 || milkedCount > 0)
        ? `рибин: ${fishCaught} · надоїв: ${milkedCount} · ${(1.8 * targetScale).toFixed(1)} м`
        : 'риба ÷1.5 · олень ×1.5';

      const hintState = defense?.mounted
        ? { ...state, turret: { ...(state.turret || {}), missiles: defense.mounted.missiles } }
        : state;
      const hints = actionHints(hintState, interaction, character, defense);
      const signature = hints.map((item) => `${item.id}:${item.key}:${item.label}:${item.featured ? 1 : 0}`).join('|');
      if (signature !== lastActionsSignature) {
        lastActionsSignature = signature;
        const panel = $('actions');
        panel.classList.toggle('show', hints.length > 0);
        panel.classList.toggle('has-featured', hints.some((item) => item.featured));
        panel.innerHTML = hints
          .map((item) => `<div class="action-item${item.featured ? ' featured' : ''}"><kbd>${escapeHTML(item.key)}</kbd><span>${escapeHTML(item.label)}</span></div>`)
          .join('');
      }
      const cHint = crosshairHint(hintState, defense, character);
      const cSig = cHint ? `${cHint.id}:${cHint.key}:${cHint.label}:${cHint.secondaryKey || ''}:${cHint.secondaryLabel || ''}` : '';
      touch?.update(hintState, interaction, defense, cHint?.id === 'tramBoard');
      if (cSig !== lastCrosshairSignature) {
        lastCrosshairSignature = cSig;
        const hintEl = $('crosshair-hint');
        if (!cHint) {
          hintEl.hidden = true;
          hintEl.className = 'crosshair-hint';
          hintEl.innerHTML = '';
        } else {
          hintEl.hidden = false;
          hintEl.className = `crosshair-hint is-${cHint.id}`;
          hintEl.innerHTML = `<kbd>${escapeHTML(cHint.key)}</kbd><span>${escapeHTML(cHint.label)}</span>${
            cHint.secondaryKey
              ? `<i class="hint-sep">·</i><kbd class="is-dim">${escapeHTML(cHint.secondaryKey)}</kbd><span class="is-dim">${escapeHTML(cHint.secondaryLabel)}</span>`
              : ''
          }`;
        }
      }
      $('interaction').textContent = interaction; $('interaction').classList.toggle('show', !!interaction);
      if (now > toastUntil) $('toast').classList.remove('show');
      if (megaAlertUntil && (now > megaAlertUntil || defense?.phase !== 'night')) {
        megaAlertUntil = 0;
        $('mega-alert').classList.remove('show');
        $('mega-alert').textContent = '';
      }
      if (city) $('place-name').textContent = locationName(city,state.position);
      if (now - mapLast > 160) { map(state.position, state.heading || 0, defense, pScale); mapLast = now; }
    },
  };
}
