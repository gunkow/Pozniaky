const STICK_RADIUS = 43;
const DEAD_ZONE = 6;
const DIRECTIONS = ['KeyW', 'KeyS', 'KeyA', 'KeyD'];

function jumpLabel(state) {
  if (state.mode === 'turret') return '';
  if (state.mode === 'drive') return 'Ручник';
  if (state.tram) return 'Набір висоти';
  if (state.grabbed) return 'Ривок';
  if (state.actions?.mantle) return 'На дах';
  if (state.actions?.wallClimbing || state.actions?.wallJump) return 'Відстрибнути';
  return 'Стрибок';
}

function primaryLabel(state) {
  if (state.mode === 'turret') return 'Вогонь';
  if (state.tram || state.mode === 'drive') return '';
  if (state.droneAimNear || state.droneLine) return 'Закинути';
  if (!state.actions?.fish) return 'Зачіп';
  if (state.fishingPhase === 'bite') return 'Підсікти';
  if (state.fishingPhase === 'wait' || state.fishingPhase === 'cast') return 'Змотати';
  return state.fishingPhase === 'reel' ? 'Тягнемо' : 'Закинути';
}

export function createTouchControls(host, input, onPause) {
  const layer = document.createElement('div');
  layer.className = 'touch-controls';
  layer.innerHTML = `
    <div class="touch-look" data-touch="look"></div>
    <div class="touch-move" data-touch="move"><div class="touch-stick"><i></i></div></div>
    <button type="button" data-touch="pause" aria-label="Пауза">Ⅱ</button>
    <button type="button" data-touch="primary">Зачіп</button>
    <button type="button" data-touch="jump">Стрибок</button>
    <button type="button" data-touch="interact" hidden></button>
    <button type="button" data-touch="drone" hidden>Шершень</button>
    <button type="button" data-touch="aim" hidden>Приціл</button>`;
  host.append(layer);
  const guide = document.createElement('p');
  guide.className = 'touch-guide';
  guide.textContent = 'Ліворуч — рух, праворуч — огляд. Тримай «Зачіп» і веди пальцем, щоб озирнутися. Відпусти, щоб полетіти.';
  host.querySelector('#start').after(guide);
  const controls = Object.fromEntries([...layer.querySelectorAll('[data-touch]')].map(el => [el.dataset.touch, el]));
  const stick = layer.querySelector('.touch-stick');
  const pointers = new Map();
  const unreadButtons = new Set();
  const releasedButtons = new Set();
  const coarse = window.matchMedia('(pointer: coarse)');
  const events = new AbortController();
  const listener = { signal: events.signal };
  const touch = {
    active: false, x: 0, forward: 0, magnitude: 0,
    clear, afterStep, update,
    dispose() { clear(); events.abort(); layer.remove(); guide.remove(); host.classList.remove('touch-mode'); },
  };

  function setMode(active) {
    if (active !== touch.active) input.clear();
    touch.active = active;
    host.classList.toggle('touch-mode', active);
  }
  setMode(coarse.matches);
  coarse.addEventListener('change', () => setMode(coarse.matches), listener);
  document.addEventListener('pointerdown', event => setMode(event.pointerType === 'touch' || event.pointerType === 'pen'),
    { capture: true, signal: events.signal });

  function moveStick(dx, dy) {
    const distance = Math.hypot(dx, dy);
    const scale = distance > STICK_RADIUS ? STICK_RADIUS / distance : 1;
    stick.firstElementChild.style.transform = `translate(${dx * scale}px, ${dy * scale}px)`;
    touch.magnitude = Math.max(0, (Math.min(distance, STICK_RADIUS) - DEAD_ZONE) / (STICK_RADIUS - DEAD_ZONE));
    touch.x = distance ? dx / distance * touch.magnitude : 0;
    touch.forward = distance ? -dy / distance * touch.magnitude : 0;
    // Vehicles, wall climbing and orbiting also read directional key states.
    const axes = [touch.forward, -touch.forward, -touch.x, touch.x];
    DIRECTIONS.forEach((key, i) => input.setTouchKey(key, axes[i] > touch.magnitude * 0.38));
  }

  function down(event) {
    if (!touch.active || !host.classList.contains('playing')) return;
    const target = event.target.closest('[data-touch]');
    const role = target?.dataset.touch;
    if (!role || role === 'pause' || target.hidden || target.classList.contains('held')) return;
    event.preventDefault();
    target.setPointerCapture(event.pointerId);
    const key = { jump: 'Space', interact: 'KeyE', aim: 'ShiftLeft' }[role];
    const button = { primary: 0, drone: 2 }[role];
    pointers.set(event.pointerId, { role, target, key, button, x: event.clientX, y: event.clientY });
    target.classList.add('held');
    if (key) input.setTouchKey(key, true);
    if (button !== undefined) {
      input.buttons.add(button);
      unreadButtons.add(button);
      releasedButtons.delete(button);
    }
    if (role === 'move') {
      const rect = target.getBoundingClientRect();
      stick.style.left = `${event.clientX - rect.left}px`;
      stick.style.top = `${event.clientY - rect.top}px`;
      stick.style.bottom = 'auto';
      moveStick(0, 0);
    }
  }

  function move(event) {
    const p = pointers.get(event.pointerId);
    if (!p) return;
    const dx = event.clientX - p.x, dy = event.clientY - p.y;
    if (p.role === 'move') moveStick(dx, dy);
    else if (['look', 'primary', 'aim', 'drone'].includes(p.role)) {
      input.lookBy(dx * 2.8, dy * 2.8);
      p.x = event.clientX; p.y = event.clientY;
    }
  }

  function release(id, cancelled) {
    const p = pointers.get(id);
    if (!p) return;
    pointers.delete(id);
    if (p.target.hasPointerCapture(id)) p.target.releasePointerCapture(id);
    p.target.classList.remove('held');
    if (p.key) input.setTouchKey(p.key, false);
    if (p.button !== undefined) {
      // A quick fishing tap can begin and end between two physics steps.
      if (!cancelled && unreadButtons.has(p.button)) releasedButtons.add(p.button);
      else input.buttons.delete(p.button);
    }
    if (p.role === 'move') {
      moveStick(0, 0);
      stick.removeAttribute('style');
    }
  }

  function afterStep() {
    for (const button of releasedButtons) input.buttons.delete(button);
    releasedButtons.clear();
    unreadButtons.clear();
  }
  function clear() {
    for (const id of pointers.keys()) release(id, true);
    afterStep();
  }
  function label(control, value) {
    if (control.textContent !== value) control.textContent = value;
    control.hidden = !value;
  }
  function update(state, interaction, defense, canBoard) {
    if (!touch.active) return;
    const turret = state.mode === 'turret';
    label(controls.primary, primaryLabel(state));
    label(controls.jump, jumpLabel(state));
    const interact = /^E\s*[—-]\s*(.+)/i.exec(interaction)?.[1].split(' · WASD')[0];
    label(controls.interact, state.tram ? 'Зістрибнути' : canBoard ? 'Сісти в трамвай' : interact || '');
    const canLaunch = turret || (defense?.phase === 'night' && defense.canHandLaunch && !state.grabbed);
    controls.drone.hidden = !canLaunch || !(defense?.missiles > 0);
    controls.aim.hidden = !turret;
  }

  layer.addEventListener('pointerdown', down, listener);
  layer.addEventListener('pointermove', move, listener);
  layer.addEventListener('pointerup', e => release(e.pointerId, false), listener);
  layer.addEventListener('pointercancel', e => release(e.pointerId, true), listener);
  layer.addEventListener('lostpointercapture', e => release(e.pointerId, true), listener);
  layer.addEventListener('contextmenu', e => e.preventDefault(), listener);
  controls.pause.addEventListener('click', onPause, listener);
  return touch;
}
