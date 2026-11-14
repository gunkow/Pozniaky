import { inRing, segmentDistance } from '../life/routes.js';

const modeNames = { ground: 'На своїх двох', air: 'Вільний політ', swing: 'Тримайся коси', pull: 'До самого даху', wallrun: 'По стіні', mantle: 'На дах' };

export function locationName(city, position) {
  const point = [position.x, position.z];
  for (const lake of city.waterAreas || []) {
    if (lake.name && (inRing(point, lake.points) || lake.points.some((a,i) => segmentDistance(point,a,lake.points[(i+1)%lake.points.length]) < 25))) return lake.name;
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

export function createHUD(host, { onStart, onReset, onQuality, onVolume, onCharacter }) {
  host.innerHTML = `
    <div class="loading" role="status"><span class="loading-braid">∿</span><strong>Позняки прокидаються</strong><span id="loading-text">Збираємо район…</span><div class="loading-track"><i id="loading-progress"></i></div></div>
    <header class="place"><div class="place-mark">поз</div><div><strong id="place-name">Над Позняками</strong><span>Київ, лівий берег <i>✿</i> травень</span></div></header>
    <div class="crosshair" aria-hidden="true"><i></i></div>
    <div id="anchor-marker" class="anchor-marker" hidden aria-hidden="true"><i></i><b id="anchor-range"></b></div>
    <div class="minimap"><canvas id="map" width="320" height="320" aria-label="Мінікарта району"></canvas><span>Пн</span></div>
    <div class="motion"><span id="motion-label">На своїх двох</span><div><strong id="speed">0</strong><small>км/год</small></div><div class="speed-track"><i id="speed-bar"></i></div></div>
    <div class="interaction" id="interaction"></div>
    <div class="toast" id="toast" role="status"></div>
    <footer class="foot"><span class="keys"><kbd>WASD</kbd> рух <kbd>Space</kbd> стрибок <kbd>ЛКМ</kbd> <span id="tether-key">коса</span> <kbd>ПКМ</kbd> підтягнути <kbd>Esc</kbd> пауза</span><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a></footer>
    <div class="menu" id="menu"><section>
      <p class="chapter">Історії лівого берега</p>
      <h1>Коса над<br>Позняками</h1>
      <p class="intro" id="intro">Каштани цвітуть. Район живе.<br>У когось сьогодні дуже довга коса.</p>
      <label class="character-choice">Герой <select id="character" disabled><option value="hero">Юлія · коса</option><option value="boxer">Віталій · бинти</option></select></label>
      <button class="start" id="start">Полетіли <span>↗</span></button>
      <p class="start-hint">Затисни ліву кнопку миші, щоб зачепитися.<br>Відпусти — і продовжуй політ.</p>
      <details class="settings"><summary>Керування та налаштування</summary>
        <dl><dt>WASD / Shift</dt><dd>Ходити / бігти</dd><dt>Space</dt><dd>Стрибнути</dd><dt>ЛКМ утримувати</dt><dd id="tether-control">Коса й розгойдування</dd><dt>ПКМ утримувати</dt><dd>Підтягнутися до зачепу</dd><dt>W у повітрі</dt><dd>Бігти вздовж близької стіни</dd><dt>W + Space</dt><dd>Вибратися на край даху</dd><dt>E / R</dt><dd>Взаємодія / повернення на дах</dd><dt>Миша / колесо</dt><dd>Огляд / відстань камери</dd></dl>
        <p class="character-hint">Зміна героя повертає на стартовий дах.</p>
        <label>Деталізація <select id="quality"><option value="high">Висока</option><option value="medium">Збалансована</option><option value="low">Легка</option></select></label>
        <label>Звук <input id="volume" type="range" min="0" max="1" step="0.05" value="0.45" aria-label="Гучність" /></label>
        <button class="reset" id="reset">Повернутися на стартовий дах</button>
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
  let toastUntil = 0, city, places = [], mapLast = 0, character = 'hero';

  function map(position, heading) {
    if (!city) return;
    const ctx = context, scale = 0.58;
    ctx.clearRect(0, 0, 320, 320); ctx.save();
    ctx.fillStyle = '#e2e6da'; ctx.fillRect(0, 0, 320, 320);
    ctx.translate(160, 160); ctx.scale(scale, scale); ctx.translate(-position.x, -position.z);
    const drawPath = (points, closed = false) => {
      if (!points?.length) return;
      ctx.beginPath(); points.forEach(([x, z], index) => index ? ctx.lineTo(x, z) : ctx.moveTo(x, z));
      if (closed) ctx.closePath();
    };
    ctx.fillStyle = '#79a9b9';
    for (const area of city.waterAreas || []) { drawPath(area.points, true); ctx.fill(); }
    ctx.strokeStyle = '#faf9ee'; ctx.lineCap = 'round';
    for (const road of city.roads || []) { ctx.lineWidth = Math.max(5, road.width || 7); drawPath(road.points); ctx.stroke(); }
    ctx.fillStyle = '#9ba8a5';
    for (const building of city.buildings) {
      if (Math.abs(building.center.x - position.x) > 350 || Math.abs(building.center.z - position.z) > 350) continue;
      drawPath(building.footprint, true); ctx.fill();
    }
    for (const place of places) {
      const [x,z]=place.point;
      ctx.fillStyle=place.kind==='pigeons' ? '#b77b35' : '#715d88';
      ctx.strokeStyle='#fff8e1'; ctx.lineWidth=3;
      ctx.beginPath();ctx.arc(x,z,7,0,Math.PI*2);ctx.fill();ctx.stroke();
      ctx.fillStyle='#244353';ctx.font='bold 14px sans-serif';ctx.textAlign='left';
      ctx.fillText(place.label,x+11,z+5);
    }
    ctx.restore(); ctx.save(); ctx.translate(160, 160); ctx.rotate(-heading);
    ctx.fillStyle = '#244e63'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, 13); ctx.lineTo(-8, -8); ctx.lineTo(0, -3); ctx.lineTo(8, -8); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  return {
    loading(text, progress) { $('loading-text').textContent = text; $('loading-progress').style.width = `${progress * 100}%`; },
    ready(value, localPlaces = []) { city = value; places = localPlaces; host.classList.add('ready'); $('character').disabled=false; },
    character(value) {
      character=value; $('character').value=value;
      $('tether-key').textContent=value==='boxer'?'бинт':'коса';
      $('tether-control').textContent=value==='boxer'?'Бинти й розгойдування':'Коса й розгойдування';
      $('intro').innerHTML=value==='boxer'?'Каштани цвітуть. Район живе.<br>Сьогодні у важкій вазі — весь лівий берег.':'Каштани цвітуть. Район живе.<br>У когось сьогодні дуже довга коса.';
    },
    paused(value, hasPlayed) {
      host.classList.toggle('paused', value); host.classList.toggle('playing', !value);
      $('menu').hidden = !value;
      $('start').firstChild.textContent = hasPlayed ? 'Продовжити ' : 'Полетіли ';
    },
    error(message) { $('fatal').hidden = false; $('fatal').textContent = message; host.querySelector('.loading').hidden = true; },
    toast(text, seconds = 4) { $('toast').textContent = text; toastUntil = performance.now() + seconds * 1000; $('toast').classList.add('show'); },
    update(state, now, interaction = '', camera) {
      const speed = Math.round((state.speed || 0) * 3.6);
      $('speed').textContent = speed; $('speed-bar').style.width = `${Math.min(100, speed / 1.8)}%`;
      $('motion-label').textContent = character==='boxer' && state.mode==='swing' ? 'Бинти тримають' : modeNames[state.mode] || 'Позняки під ногами';
      host.classList.toggle('has-anchor', !!state.anchor);
      host.classList.toggle('has-candidate', !!state.candidateAnchor);
      const anchor = state.anchor || state.candidateAnchor;
      $('anchor-range').textContent = anchor?.distanceTo ? `${Math.round(anchor.distanceTo(state.position))} м` : '';
      const point = anchor && camera ? anchor.clone().project(camera) : null;
      const visible = point && point.z > -1 && point.z < 1 && Math.abs(point.x) < .96 && Math.abs(point.y) < .94;
      $('anchor-marker').hidden = !visible;
      if (visible) {
        $('anchor-marker').style.left = `${(point.x + 1) * 50}%`;
        $('anchor-marker').style.top = `${(1 - point.y) * 50}%`;
      }
      $('interaction').textContent = interaction; $('interaction').classList.toggle('show', !!interaction);
      if (now > toastUntil) $('toast').classList.remove('show');
      if (city) $('place-name').textContent = locationName(city,state.position);
      if (now - mapLast > 180) { map(state.position, state.heading || 0); mapLast = now; }
    },
  };
}
