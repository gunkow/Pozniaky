import { createTouchControls } from './ui/touch-controls.js';

export function createInput(canvas, onPause) {
  const input = { keys: new Set(), pressed: new Set(), buttons: new Set(), pointerLocked: false, yaw: 0.6, pitch: -0.17, zoom: 8, turretMode: false };
  const physicalKeys = new Set();
  const touchKeys = new Set();
  function setKey(source, code, down) {
    if (down) source.add(code); else source.delete(code);
    if (physicalKeys.has(code) || touchKeys.has(code)) {
      if (!input.keys.has(code)) input.pressed.add(code);
      input.keys.add(code);
    } else input.keys.delete(code);
  }
  input.setTouchKey = (code, down) => setKey(touchKeys, code, down);
  input.attachTouch = host => { input.touch = createTouchControls(host, input, onPause); return input.touch; };
  const listeners = [];
  const on = (target, type, callback, options) => {
    target.addEventListener(type, callback, options);
    listeners.push(() => target.removeEventListener(type, callback, options));
  };
  on(window, 'keydown', (event) => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
    setKey(physicalKeys, event.code, true);
    if (event.code === 'Escape') onPause();
  });
  on(window, 'keyup', (event) => setKey(physicalKeys, event.code, false));
  on(canvas, 'mousedown', (event) => input.buttons.add(event.button));
  on(window, 'mouseup', (event) => { if (!input.touch?.active) input.buttons.delete(event.button); });
  on(canvas, 'contextmenu', (event) => event.preventDefault());
  input.lookBy = (dx, dy) => {
    const fine = input.turretMode && (input.keys.has('ShiftLeft') || input.keys.has('ShiftRight')) ? 0.52 : 1;
    input.yaw -= dx * 0.0022 * fine;
    const minPitch = input.turretMode ? -1 : -0.85;
    const maxPitch = input.turretMode ? 1.42 : 0.72;
    input.pitch = Math.max(minPitch, Math.min(maxPitch, input.pitch - dy * 0.0018 * fine));
  };
  on(window, 'mousemove', (event) => {
    if (input.pointerLocked || input.buttons.has(1)) input.lookBy(event.movementX, event.movementY);
  });
  on(canvas, 'wheel', (event) => {
    input.zoom = Math.max(5, Math.min(17, input.zoom + event.deltaY * 0.006));
    event.preventDefault();
  }, { passive: false });
  on(document, 'pointerlockchange', () => {
    const wasLocked = input.pointerLocked;
    input.pointerLocked = document.pointerLockElement === canvas;
    if (wasLocked && !input.pointerLocked) onPause();
  });
  const suspend = () => { input.clear(); onPause(); };
  on(window, 'blur', suspend);
  on(document, 'visibilitychange', () => { if (document.hidden) suspend(); });
  input.capture = async () => {
    if (input.touch?.active) return false;
    try { await canvas.requestPointerLock(); return true; }
    catch { return false; }
  };
  input.clear = () => {
    input.touch?.clear();
    physicalKeys.clear(); touchKeys.clear(); input.keys.clear(); input.pressed.clear(); input.buttons.clear();
  };
  input.dispose = () => { input.touch?.dispose(); listeners.forEach(remove => remove()); };
  return input;
}
