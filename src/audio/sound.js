export function createSound() {
  let context, master, windGain, windFilter, noiseBuffer, active = false, volume = 0.45, stride = 0;
  let droneOsc, droneSub, droneGain, droneFilter;
  let slingOsc, slingFilter, slingGain;
  let wasAttached = false, wasGrounded = true, wasSlingshot = false, lastRelease = 0, cityTimer = 0;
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
  function burst(duration, gain, filterType, frequency, q = 1) {
    if (!context || !active || !noiseBuffer) return;
    const src = context.createBufferSource(), filter = context.createBiquadFilter(), env = context.createGain();
    const now = context.currentTime;
    src.buffer = noiseBuffer;
    filter.type = filterType; filter.frequency.setValueAtTime(frequency, now); filter.Q.value = q;
    env.gain.setValueAtTime(Math.max(0.0002, gain), now);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    src.connect(filter); filter.connect(env); env.connect(master);
    src.start(now, Math.random() * 1.5, duration + 0.02);
    src.onended = () => { src.disconnect(); filter.disconnect(); env.disconnect(); };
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

        noiseBuffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
        const white = noiseBuffer.getChannelData(0);
        for (let i = 0; i < white.length; i++) white[i] = Math.random() * 2 - 1;

        // Continuous 2-stroke moped-like drone buzz modulated by nearest Shahed proximity & dive speed.
        droneOsc = context.createOscillator(); droneSub = context.createOscillator();
        droneFilter = context.createBiquadFilter(); droneGain = context.createGain();
        droneOsc.type = 'sawtooth'; droneOsc.frequency.value = 92;
        droneSub.type = 'triangle'; droneSub.frequency.value = 46;
        droneFilter.type = 'bandpass'; droneFilter.frequency.value = 260; droneFilter.Q.value = 1.6;
        droneGain.gain.value = 0.0001;
        droneOsc.connect(droneFilter); droneSub.connect(droneFilter);
        droneFilter.connect(droneGain); droneGain.connect(master);
        droneOsc.start(); droneSub.start();

        slingOsc = context.createOscillator();
        slingFilter = context.createBiquadFilter();
        slingGain = context.createGain();
        slingOsc.type = 'triangle'; slingOsc.frequency.value = 105;
        slingFilter.type = 'bandpass'; slingFilter.frequency.value = 340; slingFilter.Q.value = 2.2;
        slingGain.gain.value = 0.0001;
        slingOsc.connect(slingFilter); slingFilter.connect(slingGain); slingGain.connect(master);
        slingOsc.start();
      }
      active = true; await context.resume();
    },
    pause() {
      active = false;
      if (droneGain && context) droneGain.gain.setTargetAtTime(0.0001, context.currentTime, 0.05);
      if (slingGain && context) slingGain.gain.setTargetAtTime(0.0001, context.currentTime, 0.04);
      context?.suspend();
    },
    volume(value) { volume = value; if (master) master.gain.setTargetAtTime(value, context.currentTime, 0.1); },
    update(dt, state, defenseState = null) {
      if (!context || !active) return;
      const speed = state.speed || 0;
      windGain.gain.setTargetAtTime(0.009 + Math.min(0.7, (speed / 50) ** 1.6 * 0.42), context.currentTime, 0.3);
      windFilter.frequency.setTargetAtTime(400 + Math.min(2200, speed * 35), context.currentTime, 0.4);
      if (state.grounded && state.mode !== 'turret' && state.mode !== 'slingshot' && speed > 0.6) {
        stride += dt * speed;
        if (stride > 1.9) { stride %= 1.9; tone(95, 0.08, 0.055, 'triangle', 45); }
      } else if ((state.mode === 'wallclimb' || state.mode === 'wallrun') && speed > 1.2) {
        stride += dt * speed;
        if (stride > 1.45) { stride %= 1.45; tone(138, 0.06, 0.038, 'triangle', 64); }
      }
      if (!!state.anchor !== wasAttached) tone(state.anchor ? 490 : 250, state.anchor ? 0.18 : 0.28, 0.055, 'triangle', state.anchor ? 850 : 110);
      if (!wasGrounded && state.grounded) tone(state.character==='boxer'?52:75, state.character==='boxer'?.4:.24, Math.min(0.18, 0.04 + (state.landImpact || 0) / 140), 'triangle', 29);
      const isSlingshot = state.mode === 'slingshot';
      const charge = isSlingshot ? Math.max(0, Math.min(1, state.slingshotCharge || 0)) : 0;
      if (slingGain && slingOsc && slingFilter) {
        slingGain.gain.setTargetAtTime(isSlingshot ? 0.028 + charge * 0.045 : 0.0001, context.currentTime, isSlingshot ? 0.05 : 0.03);
        slingOsc.frequency.setTargetAtTime(105 + charge * 215, context.currentTime, 0.06);
        slingFilter.frequency.setTargetAtTime(280 + charge * 620, context.currentTime, 0.06);
      }
      const release = state.slingshotRelease || 0;
      if ((wasSlingshot && !isSlingshot && release > 0.4) || release > lastRelease + 0.5) {
        const power = state.slingshotPower || 0.7;
        tone(160 + power * 40, 0.22, 0.09 + power * 0.05, 'triangle', 520 + power * 180);
        tone(88, 0.26, 0.07 + power * 0.05, 'sine', 36);
        burst(0.30, 0.09 + power * 0.07, 'bandpass', 880 + power * 420, 0.75);
      }
      wasSlingshot = isSlingshot;
      lastRelease = release;
      wasAttached = !!state.anchor; wasGrounded = state.grounded;
      cityTimer += dt;
      if (cityTimer > 17 && state.position.y < 20 && !defenseState?.night) { cityTimer = 0; tone(290, 0.32, 0.015, 'sine', 225); }

      if (droneGain && droneOsc && droneSub && droneFilter) {
        const nearest = defenseState?.nearestDroneDist ?? Infinity;
        const diving = defenseState?.nearestDroneDiving ? 1 : 0;
        const targetGain = nearest < 550 ? Math.min(0.16, ((550 - nearest) / 550) ** 2 * 0.16) : 0.0001;
        const freq = 86 + diving * 36 + Math.max(0, 1 - nearest / 550) * 18;
        droneGain.gain.setTargetAtTime(Math.max(0.0001, targetGain), context.currentTime, 0.15);
        droneOsc.frequency.setTargetAtTime(freq, context.currentTime, 0.15);
        droneSub.frequency.setTargetAtTime(freq * 0.5, context.currentTime, 0.15);
        droneFilter.frequency.setTargetAtTime(220 + diving * 260, context.currentTime, 0.15);
      }
    },
    coo() { tone(320, 0.18, 0.055, 'sine', 250); setTimeout(() => tone(290, 0.32, 0.035, 'sine', 220), 150); },
    siren() {
      if (!context || !active) return;
      const now = context.currentTime;
      for (const offset of [0, 3.3]) {
        for (const ratio of [1, 1.012]) {
          const osc = context.createOscillator(), filter = context.createBiquadFilter(), env = context.createGain();
          osc.type = 'sawtooth';
          filter.type = 'lowpass'; filter.frequency.value = 920;
          const t = now + offset;
          osc.frequency.setValueAtTime(230 * ratio, t);
          osc.frequency.exponentialRampToValueAtTime(510 * ratio, t + 1.45);
          osc.frequency.exponentialRampToValueAtTime(215 * ratio, t + 3.05);
          env.gain.setValueAtTime(0.0001, t);
          env.gain.linearRampToValueAtTime(0.055, t + 0.35);
          env.gain.setValueAtTime(0.05, t + 2.3);
          env.gain.exponentialRampToValueAtTime(0.0001, t + 3.1);
          osc.connect(filter); filter.connect(env); env.connect(master);
          osc.start(t); osc.stop(t + 3.15);
          osc.onended = () => { osc.disconnect(); filter.disconnect(); env.disconnect(); };
        }
      }
    },
    allClear() {
      tone(392, 0.45, 0.06, 'triangle', 392);
      setTimeout(() => tone(523.25, 0.65, 0.065, 'triangle', 523.25), 210);
    },
    turretShot(heat = 0) {
      if (!context || !active) return;
      tone(155 + heat * 35, 0.075, 0.13, 'sawtooth', 48);
      burst(0.065, 0.11, 'bandpass', 1100 + heat * 500, 0.8);
    },
    overheat() {
      if (!context || !active) return;
      burst(0.55, 0.14, 'highpass', 1800, 0.7);
      tone(540, 0.25, 0.05, 'triangle', 220);
    },
    explosion(distance = 100) {
      if (!context || !active) return;
      const att = Math.max(0.15, Math.min(1, 1 - distance / 750));
      tone(95, 0.55, 0.22 * att, 'triangle', 26);
      burst(0.65, 0.24 * att, 'lowpass', 720, 0.6);
    },
    droneHit() {
      if (!context || !active) return;
      tone(980, 0.055, 0.045, 'triangle', 640);
    },
    droneKilled() {
      if (!context || !active) return;
      tone(587.33, 0.14, 0.055, 'triangle', 587.33);
      setTimeout(() => tone(880, 0.22, 0.06, 'triangle', 880), 75);
    },
    targetHitAlarm() {
      if (!context || !active) return;
      tone(310, 0.17, 0.06, 'sawtooth', 220);
      setTimeout(() => tone(290, 0.22, 0.055, 'sawtooth', 195), 185);
    },
    dispose() { context?.close(); },
  };
}
