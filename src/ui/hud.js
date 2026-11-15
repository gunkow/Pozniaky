import { inRing, segmentDistance } from '../life/routes.js';

const modeNames = { ground: 'На своїх двох', swim: 'Пливемо', air: 'Вільний політ', swing: 'Тримайся коси', pull: 'До самого даху', slingshot: 'Натяг рогатки', wallrun: 'По стіні', wallclimb: 'Вгору по стіні', mantle: 'На дах', vault: 'Через перешкоду', turret: 'Зенітна турель' };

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

export function actionHints(state, interaction = '', character = 'hero') {
  const actions = state?.actions;
  const items = [];
  if (state?.mode === 'turret') {
    items.push({ id: 'turret-fire', key: 'ЛКМ', label: 'Стріляти чергами', featured: true });
    items.push({ id: 'turret-zoom', key: 'ПКМ', label: 'Приціл + прожектор', featured: false });
  }
  if (state?.mode === 'slingshot') {
    items.push({ id: 'slingshot-release', key: 'Відпустити ПКМ', label: 'Катапультуватися', featured: true });
    items.push({ id: 'slingshot-aim', key: 'Миша', label: 'Напрямок запуску', featured: false });
  }
  if (actions?.mantle) items.push({ id: 'mantle', key: 'W + Space', label: 'Вилізти на дах', featured: true });
  if (actions?.wallClimb && !actions?.wallClimbing) items.push({ id: 'wallClimb', key: 'WASD + Space', label: 'Бігти по стіні', featured: true });
  if (actions?.wallJump) items.push({ id: 'wallJump', key: 'Space', label: 'Стрибок від стіни', featured: true });
  if (actions?.wallRun && !actions?.wallClimbing && !actions?.wallJump) items.push({ id: 'wallRun', key: 'W', label: 'Бігти вздовж стіни', featured: true });
  if (actions?.wallClimbing) {
    items.push({ id: 'wallClimbing', key: 'Миша', label: 'Напрямок по стіні', featured: true });
    items.push({ id: 'wallDrop', key: 'Відпустити Space', label: 'Зістрибнути зі стіни', featured: false });
  }
  if (actions?.tether && (!state?.grounded || actions?.wallClimbing)) {
    items.push({ id: 'tether', key: 'ЛКМ', label: character === 'boxer' ? 'Зачепитись бинтом' : 'Зачепитись косою', featured: false });
  }
  if (interaction) {
    items.push({ id: 'interact', key: 'E', label: interaction.replace(/^E\s*[—-]\s*/i, ''), featured: true });
  }
  return items;
}

export function createHUD(host, { onStart, onReset, onQuality, onVolume, onCharacter }) {
  host.innerHTML = `
    <div class="loading" role="status"><span class="loading-braid">∿</span><strong>Позняки прокидаються</strong><span id="loading-text">Збираємо район…</span><div class="loading-track"><i id="loading-progress"></i></div></div>
    <div class="defense-signal" id="defense-signal" aria-hidden="true"></div>
    <header class="place"><div class="place-mark">поз</div><div><strong id="place-name">Над Позняками</strong><span>Київ, лівий берег <i>✿</i> травень</span></div></header>
    <div class="air-status" id="air-status"><b id="air-phase">Спокійно</b><span id="air-detail">Ніч за 0:55 · <kbd>N</kbd></span><span class="air-targets" id="air-targets" aria-hidden="true"></span></div>
    <aside class="actions" id="actions" aria-live="polite" aria-label="Доступні дії"></aside>
    <div class="crosshair" aria-hidden="true"><i></i><span class="slingshot-ring" id="slingshot-ring"></span><span class="crosshair-hit" id="crosshair-hit"></span></div>
    <div id="anchor-marker" class="anchor-marker" hidden aria-hidden="true"><i></i><b id="anchor-range"></b></div>
    <div id="turret-pips" class="turret-pips" aria-hidden="true"></div>
    <div id="drone-pips" class="drone-pips" aria-hidden="true"></div>
    <div id="turret-marker" class="turret-marker" hidden aria-hidden="true"><i></i><b id="turret-range"></b></div>
    <div id="lead-marker" class="lead-marker" hidden aria-hidden="true"><i></i></div>
    <div class="minimap"><canvas id="map" width="320" height="320" aria-label="Мінікарта району"></canvas><span>Пн</span></div>
    <div class="motion"><span id="motion-label">На своїх двох</span><div><strong id="speed">0</strong><small>км/год</small></div><div class="speed-track"><i id="speed-bar"></i></div></div>
    <div class="heat-panel" id="heat-panel" hidden><span id="heat-label">Нагрів стволів</span><div class="heat-track"><i id="heat-bar"></i></div></div>
    <div class="interaction" id="interaction"></div>
    <div class="toast" id="toast" role="status"></div>
    <footer class="foot"><span class="keys"><kbd>WASD</kbd> рух <kbd>Space</kbd> стрибок <kbd>ЛКМ</kbd> <span id="tether-key">коса</span> <kbd>ПКМ</kbd> рогатка <kbd>N</kbd> ніч <kbd>Esc</kbd> пауза</span><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a></footer>
    <div class="menu" id="menu"><section>
      <p class="chapter">Історії лівого берега</p>
      <h1>Коса над<br>Позняками</h1>
      <p class="intro" id="intro">Каштани цвітуть. Район живе.<br>У когось сьогодні дуже довга коса.</p>
      <label class="character-choice">Герой <select id="character" disabled><option value="hero">Юлія · коса</option><option value="boxer">Віталій · бинти</option></select></label>
      <button class="start" id="start">Полетіли <span>↗</span></button>
      <p class="start-hint">Затисни ліву кнопку миші, щоб зачепитися і підтягнутися, або праву — для рогатки-катапульти.<br>Відпусти — і продовжуй політ. Уночі — до турелей на дахах.</p>
      <details class="settings"><summary>Керування та налаштування</summary>
        <dl><dt>WASD</dt><dd>Бігти</dd><dt>Space</dt><dd>Стрибнути</dd><dt>ЛКМ утримувати</dt><dd id="tether-control">Коса й підтягування</dd><dt>ЛКМ + WASD</dt><dd>Розкручуватися; відпустити ЛКМ для польоту</dd><dt>ПКМ утримувати</dt><dd>Рогатка з рівної поверхні — катапульта вперед і вгору</dd><dt>W у повітрі</dt><dd>Бігти вздовж близької стіни</dd><dt>WASD + Space у стіни</dt><dd>Бігти по стіні за прицілом</dd><dt>W + Space</dt><dd>Вибратися на край даху</dd><dt>E (біля турелі)</dt><dd>Сісти / злізти з турелі; ЛКМ вогонь, ПКМ приціл</dd><dt>N / R</dt><dd>Наближення ночі / повернення на старт</dd><dt>Миша / колесо</dt><dd>Огляд / відстань камери</dd></dl>
        <p class="character-hint">Зміна героя повертає на старт.</p>
        <label>Деталізація <select id="quality"><option value="high">Висока</option><option value="medium">Збалансована</option><option value="low">Легка</option></select></label>
        <label>Звук <input id="volume" type="range" min="0" max="1" step="0.05" value="0.45" aria-label="Гучність" /></label>
        <button class="reset" id="reset">Повернутися на старт</button>
      </details>
    </section><span class="menu-note">Григоренка · Урлівська · Жандарка</span></div>
    <div class="fatal" id="fatal" hidden role="alert"></div>`;
  const $ = (id) => host.querySelector(`#${id}`);
  $('start').addEventListener('click', onStart);
  $('reset').addEventListener('click', onReset);
  $('quality').addEventListener('change', (event) => onQuality(event.target.value));
  $('volume').addEventListener('input', (event) => onVolume(Number(event.target.value)));
  $('character').addEventListener('change', (event) => onCharacter(event.target.value));
  const context = $('map').getContext('2d');
  let toastUntil = 0, city, places = [], mapLast = 0, character = 'hero', lastActionsSignature = '';
  let signalTimer = 0, hitTimer = 0, statusTimer = 0;

  const turretPipPool = Array.from({ length: 6 }, () => {
    const el = document.createElement('i');
    el.hidden = true;
    $('turret-pips').appendChild(el);
    return el;
  });
  const dronePipPool = Array.from({ length: 8 }, () => {
    const el = document.createElement('i');
    el.hidden = true;
    $('drone-pips').appendChild(el);
    return el;
  });

  function triggerClass(el, cls, ms, timerSetter) {
    if (!el) return;
    el.classList.remove('is-hit', 'is-kill', 'signal-hit', 'signal-kill');
    void el.offsetWidth;
    el.classList.add(cls);
    clearTimeout(timerSetter());
    timerSetter(setTimeout(() => el.classList.remove(cls), ms));
  }

  function map(position, heading, defense = null) {
    if (!city) return;
    const ctx = context, scale = 0.52;
    const night = !!defense?.night;
    ctx.clearRect(0, 0, 320, 320); ctx.save();
    ctx.fillStyle = night ? '#111f2a' : '#e2e6da'; ctx.fillRect(0, 0, 320, 320);
    ctx.translate(160, 160); ctx.scale(scale, scale); ctx.translate(-position.x, -position.z);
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
      if (Math.abs(building.center.x - position.x) > 380 || Math.abs(building.center.z - position.z) > 380) continue;
      drawPath(building.footprint, true); ctx.fill();
    }
    for (const place of places) {
      const [x,z]=place.point;
      ctx.fillStyle=place.kind==='pigeons' ? '#b77b35' : '#715d88';
      ctx.strokeStyle='#fff8e1'; ctx.lineWidth=3;
      ctx.beginPath();ctx.arc(x,z,7,0,Math.PI*2);ctx.fill();ctx.stroke();
      ctx.fillStyle=night ? '#d8e6ed' : '#244353';ctx.font='bold 14px sans-serif';ctx.textAlign='left';
      ctx.fillText(place.label,x+11,z+5);
    }
    if (defense) {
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
    ctx.restore();
    if (defense?.drones?.length) {
      for (const d of defense.drones) {
        let sx = (d.x - position.x) * scale;
        let sz = (d.z - position.z) * scale;
        const dist = Math.hypot(sx, sz);
        if (dist > 142) { sx = sx / dist * 142; sz = sz / dist * 142; }
        ctx.save();
        ctx.translate(160 + sx, 160 + sz);
        ctx.rotate(-d.heading);
        if (d.diving) {
          ctx.strokeStyle = 'rgba(255, 59, 48, 0.78)';
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.fillStyle = d.diving ? '#ff2d20' : '#ff6b4a';
        ctx.strokeStyle = '#fff5d6'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(0, 8); ctx.lineTo(-6, -6); ctx.lineTo(6, -6); ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.restore();
      }
    }
    ctx.save(); ctx.translate(160, 160); ctx.rotate(-heading);
    ctx.fillStyle = night ? '#f3d182' : '#244e63'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, 13); ctx.lineTo(-8, -8); ctx.lineTo(0, -3); ctx.lineTo(8, -8); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  return {
    loading(text, progress) { $('loading-text').textContent = text; $('loading-progress').style.width = `${progress * 100}%`; },
    ready(value, localPlaces = []) { city = value; places = localPlaces; host.classList.add('ready'); $('character').disabled=false; },
    character(value) {
      character=value; $('character').value=value;
      $('tether-key').textContent=value==='boxer'?'бинт':'коса';
      $('tether-control').textContent=value==='boxer'?'Бинти й підтягування':'Коса й підтягування';
      $('intro').innerHTML=value==='boxer'?'Каштани цвітуть. Район живе.<br>Сьогодні у важкій вазі — весь лівий берег.':'Каштани цвітуть. Район живе.<br>У когось сьогодні дуже довга коса.';
    },
    paused(value, hasPlayed) {
      host.classList.toggle('paused', value); host.classList.toggle('playing', !value);
      $('menu').hidden = !value;
      $('start').firstChild.textContent = hasPlayed ? 'Продовжити ' : 'Полетіли ';
    },
    error(message) { $('fatal').hidden = false; $('fatal').textContent = message; host.querySelector('.loading').hidden = true; },
    toast(text, seconds = 4) { $('toast').textContent = text; toastUntil = performance.now() + seconds * 1000; $('toast').classList.add('show'); },
    signal(type, payload = {}) {
      if (type === 'droneHit') {
        triggerClass($('crosshair-hit'), 'is-hit', 180, (t) => t !== undefined ? (hitTimer = t) : hitTimer);
      } else if (type === 'droneKill') {
        triggerClass($('crosshair-hit'), 'is-kill', 420, (t) => t !== undefined ? (hitTimer = t) : hitTimer);
        triggerClass($('defense-signal'), 'signal-kill', 850, (t) => t !== undefined ? (signalTimer = t) : signalTimer);
        triggerClass($('air-status'), 'is-kill', 900, (t) => t !== undefined ? (statusTimer = t) : statusTimer);
      } else if (type === 'targetHit') {
        triggerClass($('defense-signal'), 'signal-hit', 1150, (t) => t !== undefined ? (signalTimer = t) : signalTimer);
        triggerClass($('air-status'), 'is-hit', 1150, (t) => t !== undefined ? (statusTimer = t) : statusTimer);
      } else if (type === 'allClear' && (payload.intact || 0) > 0) {
        triggerClass($('defense-signal'), 'signal-kill', 950, (t) => t !== undefined ? (signalTimer = t) : signalTimer);
      }
    },
    update(state, now, interaction = '', camera, defense = null) {
      const speed = Math.round((state.speed || 0) * 3.6);
      $('speed').textContent = speed; $('speed-bar').style.width = `${Math.min(100, speed / 1.8)}%`;
      $('motion-label').textContent = character==='boxer' && state.mode==='swing' ? 'Бинти тримають' : modeNames[state.mode] || 'Позняки під ногами';
      const charging = state.mode === 'slingshot';
      const charge = charging ? Math.max(0, Math.min(1, state.slingshotCharge || 0)) : 0;
      host.classList.toggle('has-anchor', !!state.anchor);
      host.classList.toggle('has-candidate', !!state.candidateAnchor);
      host.classList.toggle('slingshot-charging', charging);
      host.classList.toggle('slingshot-ready', charging && charge >= 0.96);
      host.style.setProperty('--slingshot-charge', charge.toFixed(3));
      host.classList.toggle('on-turret', !!defense?.mounted);
      host.classList.toggle('aiming', !!defense?.mounted?.aiming);
      host.classList.toggle('overheated', !!defense?.mounted?.overheated);
      host.classList.toggle('night-mode', !!defense?.night);
      host.classList.toggle('dusk-mode', !!defense?.dusk);
      host.classList.toggle('alert-mode', defense?.phase === 'night');

      const anchor = state.anchor || state.candidateAnchor;
      $('anchor-range').textContent = anchor?.distanceTo ? `${Math.round(anchor.distanceTo(state.position))} м` : '';
      const point = anchor && camera ? anchor.clone().project(camera) : null;
      const visible = point && point.z > -1 && point.z < 1 && Math.abs(point.x) < .96 && Math.abs(point.y) < .94;
      $('anchor-marker').hidden = !visible;
      if (visible) {
        $('anchor-marker').style.left = `${(point.x + 1) * 50}%`;
        $('anchor-marker').style.top = `${(1 - point.y) * 50}%`;
      }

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

      // Subtle minimal diamond pips on close Shaheds during night alert (clear of center crosshair)
      let dronePipIdx = 0;
      if (defense?.phase === 'night' && camera) {
        for (const d of defense.drones || []) {
          if (dronePipIdx >= dronePipPool.length) break;
          const dist = Math.hypot(d.x - state.position.x, (d.y || 0) - state.position.y, d.z - state.position.z);
          if (dist > 320 || dist < 12) continue;
          const dp = state.position.clone().set(d.x, d.y || 0, d.z).project(camera);
          if (dp.z > -1 && dp.z < 1 && Math.abs(dp.x) < 0.94 && Math.abs(dp.y) < 0.90) {
            // Keep center crosshair completely clear
            if (Math.hypot(dp.x, dp.y) < 0.045) continue;
            const el = dronePipPool[dronePipIdx++];
            el.hidden = false;
            el.classList.toggle('is-diving', !!d.diving);
            el.style.left = `${(dp.x + 1) * 50}%`;
            el.style.top = `${(1 - dp.y) * 50}%`;
          }
        }
      }
      for (let i = dronePipIdx; i < dronePipPool.length; i++) dronePipPool[i].hidden = true;

      // Subtle optical lead pip when holding RMB zoom on turret
      const lead = defense?.leadPoint && camera ? defense.leadPoint.clone().project(camera) : null;
      const leadVisible = lead && lead.z > -1 && lead.z < 1 && Math.abs(lead.x) < 0.96 && Math.abs(lead.y) < 0.94;
      $('lead-marker').hidden = !leadVisible;
      if (leadVisible) {
        $('lead-marker').style.left = `${(lead.x + 1) * 50}%`;
        $('lead-marker').style.top = `${(1 - lead.y) * 50}%`;
      }

      // Barrel heat bar
      const mounted = defense?.mounted;
      $('heat-panel').hidden = !mounted;
      if (mounted) {
        $('heat-bar').style.width = `${Math.round(mounted.heat * 100)}%`;
        $('heat-label').textContent = mounted.overheated ? 'ПЕРЕГРІВ!' : 'Нагрів стволів';
      }

      // Air defense status banner & target integrity dots
      if (defense) {
        if (defense.phase === 'day') {
          const secs = Math.ceil(defense.dayRemaining || 0);
          const m = Math.floor(secs / 60), s = String(secs % 60).padStart(2, '0');
          $('air-phase').textContent = defense.dusk ? 'Сутінки' : 'Спокійно';
          $('air-detail').innerHTML = defense.dusk
            ? `Турелі на дахах · Ніч за ${m}:${s}`
            : `Ніч за ${m}:${s} · <kbd>N</kbd>`;
        } else if (defense.phase === 'night') {
          $('air-phase').textContent = `ТРИВОГА · Хвиля ${defense.wave}`;
          $('air-detail').textContent = `Шахедів: ${defense.dronesRemaining} · Збито: ${defense.waveShotDown}/${defense.waveTotal}`;
        } else {
          $('air-phase').textContent = 'Відбій · Світанок';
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
      }

      const hints = actionHints(state, interaction, character);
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
      $('interaction').textContent = interaction; $('interaction').classList.toggle('show', !!interaction);
      if (now > toastUntil) $('toast').classList.remove('show');
      if (city) $('place-name').textContent = locationName(city,state.position);
      if (now - mapLast > 160) { map(state.position, state.heading || 0, defense); mapLast = now; }
    },
  };
}
