export function createInput(canvas, onPause) {
  const input = { keys: new Set(), pressed: new Set(), buttons: new Set(), pointerLocked: false, yaw: 0.6, pitch: -0.17, zoom: 8, turretMode: false };
  const listeners = [];
  const on = (target, type, callback, options) => {
    target.addEventListener(type, callback, options);
    listeners.push(() => target.removeEventListener(type, callback, options));
  };
  on(window, 'keydown', (event) => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
    if (!input.keys.has(event.code)) input.pressed.add(event.code);
    input.keys.add(event.code);
    if (event.code === 'Escape') onPause();
  });
  on(window, 'keyup', (event) => input.keys.delete(event.code));
  on(canvas, 'mousedown', (event) => input.buttons.add(event.button));
  on(window, 'mouseup', (event) => input.buttons.delete(event.button));
  on(canvas, 'contextmenu', (event) => event.preventDefault());
  on(window, 'mousemove', (event) => {
    if (!input.pointerLocked && !input.buttons.has(1)) return;
    const fine = input.turretMode && (input.keys.has('ShiftLeft') || input.keys.has('ShiftRight')) ? 0.52 : 1;
    input.yaw -= event.movementX * 0.0022 * fine;
    const minPitch = input.turretMode ? -1 : -0.85;
    const maxPitch = input.turretMode ? 1.42 : 0.72;
    input.pitch = Math.max(minPitch, Math.min(maxPitch, input.pitch - event.movementY * 0.0018 * fine));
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
  on(window, 'blur', () => {
    input.keys.clear(); input.pressed.clear(); input.buttons.clear();
    onPause();
  });
  input.capture = async () => {
    try { await canvas.requestPointerLock(); return true; }
    catch { return false; }
  };
  input.clear = () => { input.keys.clear(); input.pressed.clear(); input.buttons.clear(); };
  input.dispose = () => listeners.forEach((remove) => remove());
  return input;
}
