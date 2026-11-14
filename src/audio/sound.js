export function createSound() {
  let context, master, windGain, windFilter, active = false, volume = 0.45, stride = 0;
  let wasAttached = false, wasGrounded = true, cityTimer = 0;
  function tone(frequency, duration, gain, type = 'sine', destinationFrequency = frequency) {
    if (!context || !active) return;
    const oscillator = context.createOscillator(), envelope = context.createGain();
    const now = context.currentTime;
    oscillator.type = type; oscillator.frequency.setValueAtTime(frequency, now);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(10, destinationFrequency), now + duration);
    envelope.gain.setValueAtTime(0.0001, now);
    envelope.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), now + 0.012);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    oscillator.connect(envelope); envelope.connect(master);
    oscillator.start(now); oscillator.stop(now + duration + 0.02);
    oscillator.onended = () => { oscillator.disconnect(); envelope.disconnect(); };
  }
  return {
    async start() {
      if (!context) {
        context = new AudioContext(); master = context.createGain();
        master.gain.value = volume; master.connect(context.destination);
        const buffer = context.createBuffer(1, context.sampleRate * 3, context.sampleRate);
        const values = buffer.getChannelData(0); let brown = 0;
        for (let i = 0; i < values.length; i++) { brown = (brown + (Math.random() * 2 - 1) * 0.02) / 1.02; values[i] = brown * 3.5; }
        const noise = context.createBufferSource(); noise.buffer = buffer; noise.loop = true;
        windFilter = context.createBiquadFilter(); windFilter.type = 'lowpass'; windFilter.frequency.value = 500;
        windGain = context.createGain(); windGain.gain.value = 0.005;
        noise.connect(windFilter); windFilter.connect(windGain); windGain.connect(master); noise.start();
      }
      active = true; await context.resume();
    },
    pause() { active = false; context?.suspend(); },
    volume(value) { volume = value; if (master) master.gain.setTargetAtTime(value, context.currentTime, 0.1); },
    update(dt, state) {
      if (!context || !active) return;
      const speed = state.speed || 0;
      windGain.gain.setTargetAtTime(0.009 + Math.min(0.7, (speed / 50) ** 1.6 * 0.42), context.currentTime, 0.3);
      windFilter.frequency.setTargetAtTime(400 + Math.min(2200, speed * 35), context.currentTime, 0.4);
      if (state.grounded && speed > 0.6) {
        stride += dt * speed;
        if (stride > 1.9) { stride %= 1.9; tone(95, 0.08, 0.055, 'triangle', 45); }
      }
      if (!!state.anchor !== wasAttached) tone(state.anchor ? 490 : 250, state.anchor ? 0.18 : 0.28, 0.055, 'triangle', state.anchor ? 850 : 110);
      if (!wasGrounded && state.grounded) tone(state.character==='boxer'?52:75, state.character==='boxer'?.4:.24, Math.min(0.18, 0.04 + (state.landImpact || 0) / 140), 'triangle', 29);
      wasAttached = !!state.anchor; wasGrounded = state.grounded;
      cityTimer += dt;
      if (cityTimer > 17 && state.position.y < 20) { cityTimer = 0; tone(290, 0.32, 0.015, 'sine', 225); }
    },
    coo() { tone(320, 0.18, 0.055, 'sine', 250); setTimeout(() => tone(290, 0.32, 0.035, 'sine', 220), 150); },
    dispose() { context?.close(); },
  };
}
