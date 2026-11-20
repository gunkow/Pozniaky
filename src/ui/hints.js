import { Vector3 } from 'three';

const _view = new Vector3();
const _ndc = new Vector3();

export const HINT_TYPES = {
  spotCallout: {
    id: 'spotCallout',
    elements: ['#deer-spot-marker', '#tram-spot-marker', '#patrol-spot-marker'],
    summary: 'Одноразова 3-блимкова картка в 3D над ціллю або героєм при першій події (deerSpot, tramSpot, patrolSpot).',
  },
  actionList: {
    id: 'actionList',
    elements: ['#actions'],
    summary: 'Контекстний стек доступних дій праворуч угорі під тактичною панеллю (actionHints).',
  },
  crosshair: {
    id: 'crosshair',
    elements: ['#crosshair-hint'],
    summary: 'Компактна пігулка під прицілом для миттєвої дії по наведенню (crosshairHint).',
  },
  interaction: {
    id: 'interaction',
    elements: ['#interaction'],
    summary: 'Нижня підказка взаємодії E біля обʼєкта чи персонажа.',
  },
  patrolMeter: {
    id: 'patrolMeter',
    elements: ['#patrol-panel', '#patrol-grip'],
    summary: 'Панель переслідування ТЦК та шкала зриву хватки.',
  },
  banner: {
    id: 'banner',
    elements: ['#toast', '#mega-alert'],
    summary: 'Короткі повідомлення подій знизу та попередження про Мегашахед.',
  },
};

export const SPOT_CALLOUTS = {
  deerSpot: {
    type: 'deerSpot',
    id: 'deer-spot-marker',
    theme: 'deer',
    durationMs: 4800,
    fadeMs: 480,
    defaultHeight: 1.72,
    extraLift: 0.36,
    tag: 'ОСЬ ОЛЕНЬ!',
    text: 'Дожени і подої оленя!',
    subHtml: '',
    bounds: { minX: 15, maxX: 85, minY: 22, maxY: 88, offY: 22 },
    iconSvg: '<svg viewBox="0 0 36 36"><path d="M12 15c-2.8-3.8-4.2-7.8-3.4-11.2M10 10.6c-2.6-1.2-4.6-2.9-5.4-4.8M11.1 13c-2.5-.2-4.6.4-6 1.5M24 15c2.8-3.8 4.2-7.8 3.4-11.2M26 10.6c2.6-1.2 4.6-2.9 5.4-4.8M24.9 13c2.5-.2 4.6.4 6 1.5" fill="none" stroke="#fff3cf" stroke-width="2.2" stroke-linecap="round"/><path d="M11 16.5l-4.5-1.6c1.1 2.4 2.8 3.7 4.7 3.9l1.2 6.8 5.6 5.4 5.6-5.4 1.2-6.8c1.9-.2 3.6-1.5 4.7-3.9L25 16.5c-1.8-1.6-4.3-2.3-7-2.3s-5.2.7-7 2.3Z" fill="#d99357" stroke="#fff4d6" stroke-width="1.3" stroke-linejoin="round"/><circle cx="15" cy="20.2" r="1.15" fill="#231812"/><circle cx="21" cy="20.2" r="1.15" fill="#231812"/><path d="M16.4 26.8c.5.7 1.1 1.1 1.6 1.1s1.1-.4 1.6-1.1" fill="none" stroke="#2b1a12" stroke-width="1.4" stroke-linecap="round"/></svg>',
  },
  tramSpot: {
    type: 'tramSpot',
    id: 'tram-spot-marker',
    theme: 'tram',
    durationMs: 5400,
    fadeMs: 520,
    defaultHeight: 4.1,
    extraLift: 0.55,
    tag: 'ТРАМВАЙ-ЗМІЙ!',
    text: 'Затисни ЛКМ — зачепись і долети!',
    subHtml: 'Утримуй <kbd>ЛКМ</kbd> на трамвай · біля кабіни <kbd>E</kbd>',
    bounds: { minX: 16, maxX: 84, minY: 20, maxY: 84, offY: 20 },
    iconSvg: '<svg viewBox="0 0 36 36"><path d="M12 10.5l6-4.8 6 4.8" fill="none" stroke="#8ff6ff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/><path d="M11 5.7h14" fill="none" stroke="#dcfff8" stroke-width="2.2" stroke-linecap="round"/><rect x="8" y="11.5" width="20" height="17" rx="4.5" fill="#b4374a" stroke="#ffe7c2" stroke-width="1.3"/><rect x="9.3" y="16" width="17.4" height="6.2" rx="1.6" fill="#f0d7b1"/><rect x="11" y="16.9" width="6.2" height="4.4" rx="1" fill="#20424a"/><rect x="18.8" y="16.9" width="6.2" height="4.4" rx="1" fill="#20424a"/><circle cx="12.2" cy="25.3" r="1.45" fill="#ffe2a7"/><circle cx="23.8" cy="25.3" r="1.45" fill="#ffe2a7"/><rect x="15.8" y="24.2" width="4.4" height="2" rx=".8" fill="#8ff6ff"/></svg>',
  },
  patrolSpot: {
    type: 'patrolSpot',
    id: 'patrol-spot-marker',
    theme: 'patrol',
    durationMs: 6200,
    fadeMs: 480,
    defaultHeight: 0.9,
    extraLift: 0.48,
    tag: 'СХОПИЛИ ТЦК!',
    text: 'Зривай хватку — виривайся!',
    subHtml: '<kbd>ЛКМ</kbd> зачіп за дах · <kbd>WASD</kbd> + <kbd>Space</kbd> ривок',
    bounds: { minX: 18, maxX: 82, minY: 18, maxY: 76, offY: 24 },
    iconSvg: '<svg viewBox="0 0 36 36"><path d="M18 4.5l12 21.5H6Z" fill="#5e1d16" stroke="#ffcf86" stroke-width="2" stroke-linejoin="round"/><path d="M18 12v7.2" stroke="#fff4d6" stroke-width="2.6" stroke-linecap="round"/><circle cx="18" cy="23" r="1.5" fill="#fff4d6"/></svg>',
  },
};

export function renderSpotCalloutsHTML() {
  return Object.values(SPOT_CALLOUTS).map((spec) => {
    const p = spec.theme;
    const sub = spec.subHtml ? `<small class="spot-sub ${p}-spot-sub">${spec.subHtml}</small>` : '';
    return `<div id="${spec.id}" class="spot-marker spot-${p} ${p}-spot-marker" hidden aria-hidden="true">
      <div class="spot-blink-rings ${p}-blink-rings"><s></s><s></s><s></s></div>
      <div class="spot-blinks ${p}-blinks"><i class="spot-blink-1 ${p}-blink-1"></i><i class="spot-blink-2 ${p}-blink-2"></i><i class="spot-blink-3 ${p}-blink-3"></i></div>
      <div class="spot-card ${p}-spot-card">
        <span class="spot-ico ${p}-spot-ico" aria-hidden="true">${spec.iconSvg}</span>
        <div class="spot-copy ${p}-spot-copy">
          <span class="spot-tag ${p}-spot-tag">${spec.tag}</span>
          <strong class="spot-text ${p}-spot-text">${spec.text}</strong>${sub}
        </div>
      </div>
      <span class="spot-arrow ${p}-spot-arrow" aria-hidden="true"></span>
    </div>`;
  }).join('');
}

export function updateSpotCalloutElement(el, spec, target, camera, nowMs, untilMs) {
  if (!el) return;
  if (!(nowMs < untilMs && target?.position && camera)) {
    el.hidden = true;
    el.classList.remove('is-active', 'is-fading', 'is-offscreen');
    return;
  }
  const [x, y, z] = target.position;
  const topY = (y || 0) + (target.height ?? spec.defaultHeight) + (target.extraLift ?? spec.extraLift);
  _view.set(x, topY, z).applyMatrix4(camera.matrixWorldInverse);
  _ndc.copy(_view).applyMatrix4(camera.projectionMatrix);
  const inFront = _view.z < -(camera.near || 0.12);
  const onScreen = inFront && Math.abs(_ndc.x) <= 0.92 && Math.abs(_ndc.y) <= 0.88;
  const { minX, maxX, minY, maxY, offY } = spec.bounds;
  el.hidden = false;
  el.classList.toggle('is-fading', untilMs - nowMs < spec.fadeMs);
  el.classList.toggle('is-offscreen', !onScreen);
  if (onScreen) {
    const pctX = Math.max(minX, Math.min(maxX, (_ndc.x + 1) * 50));
    const pctY = Math.max(minY, Math.min(maxY, (1 - _ndc.y) * 50));
    el.style.left = `${pctX.toFixed(2)}%`;
    el.style.top = `${pctY.toFixed(2)}%`;
  } else {
    const dirSign = Math.sign(_view.x || 1);
    const pctX = Math.max(18, Math.min(82, 50 + dirSign * 26));
    el.style.left = `${pctX.toFixed(2)}%`;
    el.style.top = `${offY}%`;
  }
}
