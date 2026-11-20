export function createSound() {
  let context, master, compressor, windGain, windFilter, noiseBuffer, brownNoiseBuffer, shaperCurve, active = false, volume = 0.45, stride = 0;
  let droneOsc, droneSub, droneGain, droneFilter;
  let mavicOsc, mavicHarm, mavicGain, mavicFilter;
  let wasAttached = false, wasGrounded = true, cityTimer = 0, torusHumTimer = 0;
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
  function sweepBurst(delay, duration, gain, filterType, startFreq, endFreq, q = 0.8, useBrown = false, saturate = false) {
    const buf = useBrown ? brownNoiseBuffer : noiseBuffer;
    if (!context || !active || !buf) return;
    const src = context.createBufferSource(), filter = context.createBiquadFilter(), env = context.createGain();
    const t = context.currentTime + delay;
    src.buffer = buf;
    filter.type = filterType;
    filter.frequency.setValueAtTime(Math.max(20, startFreq), t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + duration);
    filter.Q.value = q;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(Math.max(0.0002, gain), t + Math.min(0.025, duration * 0.14));
    env.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    if (saturate && shaperCurve) {
      const shaper = context.createWaveShaper();
      shaper.curve = shaperCurve;
      src.connect(shaper); shaper.connect(filter); filter.connect(env); env.connect(master);
      src.onended = () => { src.disconnect(); shaper.disconnect(); filter.disconnect(); env.disconnect(); };
    } else {
      src.connect(filter); filter.connect(env); env.connect(master);
      src.onended = () => { src.disconnect(); filter.disconnect(); env.disconnect(); };
    }
    src.start(t, Math.random() * Math.max(0.1, buf.duration - Math.min(buf.duration - 0.1, duration + 0.05)), duration + 0.03);
  }
  function punchTone(delay, startFreq, endFreq, duration, gain, type = 'sine', cutoff = 0) {
    if (!context || !active) return;
    const osc = context.createOscillator(), env = context.createGain();
    const t = context.currentTime + delay;
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(12, endFreq), t + duration);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(Math.max(0.0002, gain), t + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    if (cutoff > 0) {
      const lp = context.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = cutoff;
      osc.connect(lp); lp.connect(env); env.connect(master);
      osc.onended = () => { osc.disconnect(); lp.disconnect(); env.disconnect(); };
    } else {
      osc.connect(env); env.connect(master);
      osc.onended = () => { osc.disconnect(); env.disconnect(); };
    }
    osc.start(t); osc.stop(t + duration + 0.03);
  }
  return {
    tramBell() {
      tone(880, .75, .065, 'triangle');
      tone(1874, .33, .025);
    },
    tramWhip(phase) {
      if (phase === 'hook') {
        tone(420, .21, .09, 'sawtooth', 810);
        burst(.14, .1, 'bandpass', 2300, 1.3);
      } else if (phase === 'pulse') {
        burst(.16, .045, 'bandpass', 1800, 1.7);
        tone(88, .2, .035, 'triangle', 72);
      } else {
        burst(.24, .32, 'highpass', 1250);
        tone(162, .26, .18, 'triangle', 48);
      }
    },
    megaShahed() {
      for (const delay of [0, .57, 1.14]) {
        punchTone(delay, 330, 216, .46, .14, 'sawtooth', 690);
        punchTone(delay, 88, 55, .54, .15, 'triangle');
      }
    },
    async start() {
      if (!context) {
        context = new AudioContext();
        compressor = context.createDynamicsCompressor();
        compressor.threshold.value = -12; compressor.knee.value = 18; compressor.ratio.value = 6;
        compressor.attack.value = 0.003; compressor.release.value = 0.18;
        compressor.connect(context.destination);
        master = context.createGain();
        master.gain.value = volume; master.connect(compressor);

        shaperCurve = new Float32Array(256);
        for (let i = 0; i < 256; i++) {
          const x = (i * 2) / 255 - 1;
          shaperCurve[i] = Math.tanh(x * 2.6);
        }

        const buffer = context.createBuffer(1, context.sampleRate * 3, context.sampleRate);
        const values = buffer.getChannelData(0); let brown = 0;
        for (let i = 0; i < values.length; i++) { brown = (brown + (Math.random() * 2 - 1) * 0.02) / 1.02; values[i] = brown * 3.5; }
        brownNoiseBuffer = buffer;
        const noise = context.createBufferSource(); noise.buffer = buffer; noise.loop = true;
        windFilter = context.createBiquadFilter(); windFilter.type = 'lowpass'; windFilter.frequency.value = 500;
        windGain = context.createGain(); windGain.gain.value = 0.005;
        noise.connect(windFilter); windFilter.connect(windGain); windGain.connect(master); noise.start();

        noiseBuffer = context.createBuffer(1, context.sampleRate * 2.5, context.sampleRate);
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

        // High-pitched mosquito/fly-like Mavic quadcopter rotor buzz.
        mavicOsc = context.createOscillator(); mavicHarm = context.createOscillator();
        mavicFilter = context.createBiquadFilter(); mavicGain = context.createGain();
        mavicOsc.type = 'sawtooth'; mavicOsc.frequency.value = 460;
        mavicHarm.type = 'triangle'; mavicHarm.frequency.value = 930;
        mavicFilter.type = 'bandpass'; mavicFilter.frequency.value = 1480; mavicFilter.Q.value = 2.4;
        mavicGain.gain.value = 0.0001;
        mavicOsc.connect(mavicFilter); mavicHarm.connect(mavicFilter);
        mavicFilter.connect(mavicGain); mavicGain.connect(master);
        mavicOsc.start(); mavicHarm.start();
      }
      active = true; await context.resume();
    },
    pause() {
      active = false;
      if (droneGain && context) droneGain.gain.setTargetAtTime(0.0001, context.currentTime, 0.05);
      if (mavicGain && context) mavicGain.gain.setTargetAtTime(0.0001, context.currentTime, 0.05);
      context?.suspend();
    },
    volume(value) { volume = value; if (master) master.gain.setTargetAtTime(value, context.currentTime, 0.1); },
    update(dt, state, defenseState = null) {
      if (!context || !active) return;
      const speed = state.speed || 0;
      const pScale = state.scale || 1;
      const relSpeed = speed / Math.pow(pScale, 0.65);
      const relVy = (state.velocity?.y || 0) / Math.pow(pScale, 0.78);
      const diveBoost = state.mode === 'air' && relVy < -20
        ? Math.min(0.28, (-relVy - 20) / 30 * 0.28)
        : 0;
      windGain.gain.setTargetAtTime(0.009 + Math.min(0.7, (relSpeed / 50) ** 1.6 * 0.42 + diveBoost), context.currentTime, 0.24);
      windFilter.frequency.setTargetAtTime(400 + Math.min(2400, relSpeed * 35 + diveBoost * 1800), context.currentTime, 0.3);
      if (state.grounded && state.mode !== 'turret' && speed > 0.6 * pScale) {
        stride += dt * (speed / pScale);
        if (stride > 1.9) {
          stride %= 1.9;
          const pitchScale = 1 / Math.min(2.8, Math.pow(pScale, 0.42));
          const thump = Math.min(2.2, Math.pow(pScale, 0.35));
          tone(95 * pitchScale, 0.08 + (thump - 1) * 0.08, 0.055 * thump, 'triangle', 45 * pitchScale);
          if (pScale >= 2.2) punchTone(0, 58 * pitchScale, 20, 0.16, 0.06 * thump, 'sine');
        }
      } else if ((state.mode === 'wallclimb' || state.mode === 'wallrun') && speed > 1.2 * pScale) {
        stride += dt * (speed / pScale);
        if (stride > 1.45) {
          stride %= 1.45;
          const pitchScale = 1 / Math.min(2.4, Math.pow(pScale, 0.35));
          tone(138 * pitchScale, 0.06, 0.038 * Math.min(1.6, Math.sqrt(pScale)), 'triangle', 64 * pitchScale);
        }
      }
      if (state.pigeonTorus) {
        torusHumTimer -= dt;
        if (torusHumTimer <= 0) {
          torusHumTimer = 0.28;
          tone(132, 0.34, 0.022, 'sine', 128);
          sweepBurst(0, 0.14, 0.018, 'bandpass', 620, 420, 1.4);
        }
      } else {
        torusHumTimer = 0;
      }
      if (!!state.anchor !== wasAttached) {
        if (state.character === 'lera') {
          if (state.anchor) {
            sweepBurst(0, 0.16, 0.055, 'bandpass', 1400, 3200, 2.2);
            tone(740, 0.14, 0.045, 'sine', 1560);
            punchTone(0.055, 1680, 980, 0.09, 0.04, 'triangle');
          } else {
            tone(620, 0.12, 0.035, 'triangle', 310);
          }
        } else {
          tone(state.anchor ? 490 : 250, state.anchor ? 0.18 : 0.28, 0.055, 'triangle', state.anchor ? 850 : 110);
        }
      }
      if ((state.hardLandImpact || 0) > 0) {
        const s = Math.max(0.4, Math.min(1.4, state.hardLandImpact));
        punchTone(0, 96, 26, 0.28, 0.22 * s, 'sine');
        punchTone(0.01, 68, 20, 0.36, 0.18 * s, 'triangle', 160);
        sweepBurst(0, 0.24, 0.18 * s, 'lowpass', 1100, 120, 0.75, false, true);
      } else if (!wasGrounded && state.grounded) {
        const pScaleLand = Math.min(2.6, Math.pow(pScale, 0.38));
        tone(
          (state.character==='boxer'?52:75) / pScaleLand,
          (state.character==='boxer'?.4:.24) * Math.min(1.5, Math.sqrt(pScale)),
          Math.min(0.24, (0.04 + (state.landImpact || 0) / (140 * Math.pow(pScale, 0.78))) * Math.min(1.8, Math.sqrt(pScale))),
          'triangle',
          29 / pScaleLand,
        );
        if (pScale >= 2.2 && (state.landImpact || 0) > 4 * pScale) {
          punchTone(0, 54 / pScaleLand, 18, 0.24, 0.12 * Math.min(1.8, Math.sqrt(pScale)), 'sine');
        }
      }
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

      if (mavicGain && mavicOsc && mavicHarm && mavicFilter) {
        const activeMavics = defenseState?.activeMavics || 0;
        const nearest = activeMavics > 0 ? (defenseState?.nearestMavicDist ?? Infinity) : Infinity;
        if (activeMavics > 0 && nearest < 420) {
          const speedNorm = Math.min(1, Math.max(0, (defenseState?.nearestMavicSpeed ?? 38) - 28) / 85);
          const prox = Math.max(0, 1 - nearest / 420);
          const targetGain = Math.min(0.11, (prox ** 1.4) * 0.11);
          const wobble = Math.sin(context.currentTime * 29) * 14;
          const baseFreq = 445 + speedNorm * 145 + prox * 35 + wobble;
          mavicGain.gain.setTargetAtTime(Math.max(0.0001, targetGain), context.currentTime, 0.08);
          mavicOsc.frequency.setTargetAtTime(baseFreq, context.currentTime, 0.07);
          mavicHarm.frequency.setTargetAtTime(baseFreq * 2.025, context.currentTime, 0.07);
          mavicFilter.frequency.setTargetAtTime(1250 + speedNorm * 850 + prox * 200, context.currentTime, 0.08);
        } else {
          mavicGain.gain.setTargetAtTime(0.0001, context.currentTime, 0.08);
        }
      }
    },
    coo() { tone(320, 0.18, 0.055, 'sine', 250); setTimeout(() => tone(290, 0.32, 0.035, 'sine', 220), 150); },
    patrolSpot() {
      if (!context || !active) return;
      punchTone(0, 523.25, 440, 0.14, 0.055, 'sawtooth');
      punchTone(0.34, 587.33, 493.88, 0.14, 0.058, 'sawtooth');
      punchTone(0.68, 698.46, 783.99, 0.24, 0.06, 'triangle');
    },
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
    explosion(distance = 100, kind = 'impact', targetKind = null) {
      if (!context || !active) return;
      const d = Math.max(0, distance);
      const isTarget = kind === 'target' || kind === 'mega';
      const att = isTarget
        ? Math.max(0.22, Math.min(1, Math.pow(1 - Math.min(d, 1100) / 1150, 1.05)))
        : Math.max(0.14, Math.min(1, Math.pow(1 - Math.min(d, 820) / 850, 1.15)));
      const weight = kind === 'mega' ? 2 : isTarget ? 1.62 : kind === 'impact' ? 1.16 : 1.0;

      // 1. Sharp shockfront crack (air absorption lowers cutoff with distance)
      const crackTop = Math.max(650, (isTarget ? 4200 : 3400) - d * 3.0);
      sweepBurst(0, isTarget ? 0.30 : 0.22, 0.44 * att * weight, 'lowpass', crackTop, 220, 0.7, false, true);

      // 2. Sub-bass pressure thump & low boom
      punchTone(0, isTarget ? 115 : 138, isTarget ? 18 : 24, isTarget ? 0.65 : 0.44, 0.44 * att * weight, 'sine');
      punchTone(0, isTarget ? 54 : 64, 15, 0.96 * weight, 0.34 * att * weight, 'triangle', 175);

      // 3. Rolling fireball roar & sweeping lowpass rumble
      const roarTop = Math.max(420, 1950 - d * 1.9);
      sweepBurst(0.015, 1.45 * weight, 0.4 * att * weight, 'lowpass', roarTop, 100, 0.85, false, true);
      sweepBurst(0.03, 1.65 * weight, 0.34 * att * weight, 'lowpass', 620, 68, 0.65, true, false);

      // 4. Urban canyon echo tail
      sweepBurst(0.16, 0.95 * weight, 0.17 * att * weight, 'lowpass', Math.max(260, 520 - d * 0.3), 115, 0.7, true, false);
      sweepBurst(0.36, 0.85 * weight, 0.10 * att * weight, 'lowpass', 340, 90, 0.6, true, false);

      // 5. Shrapnel / secondary crackle / structural collapse for target destruction
      if (isTarget) {
        sweepBurst(0.06, 0.24, 0.22 * att, 'bandpass', 1100, 260, 1.1, false, true);
        sweepBurst(0.18, 0.52, 0.16 * att, 'bandpass', 720, 180, 0.9, true, false);
        sweepBurst(0.08, 0.12, 0.15 * att, 'bandpass', 2600, 900, 1.4, false, false);
        sweepBurst(0.22, 0.14, 0.12 * att, 'bandpass', 2100, 680, 1.3, false, false);
        if (targetKind === 'substation') {
          punchTone(0.02, 124, 96, 0.42, 0.18 * att, 'sawtooth', 850);
          sweepBurst(0.03, 0.38, 0.16 * att, 'bandpass', 3200, 1400, 2.2, false, true);
          sweepBurst(0.28, 0.24, 0.11 * att, 'bandpass', 2800, 1100, 2.0, false, true);
        }
      } else if (kind === 'kill' || d < 260) {
        sweepBurst(0.045, 0.09, 0.12 * att, 'bandpass', 2400, 950, 1.4, false, false);
        sweepBurst(0.12, 0.08, 0.08 * att, 'bandpass', 1900, 780, 1.3, false, false);
      }
    },
    droneHit() {
      if (!context || !active) return;
      tone(980, 0.055, 0.045, 'triangle', 640);
    },
    droneKilled(missileEarned = false) {
      if (!context || !active) return;
      tone(587.33, 0.14, 0.055, 'triangle', 587.33);
      setTimeout(() => tone(880, 0.22, 0.06, 'triangle', 880), 75);
      if (missileEarned) {
        setTimeout(() => tone(1318.51, 0.26, 0.065, 'triangle', 1567.98), 145);
        setTimeout(() => tone(1975.53, 0.32, 0.05, 'sine', 1975.53), 215);
      }
    },
    targetHitAlarm() {
      if (!context || !active) return;
      tone(310, 0.17, 0.06, 'sawtooth', 220);
      setTimeout(() => tone(290, 0.22, 0.055, 'sawtooth', 195), 185);
    },
    playerHit(strength = 1) {
      if (!context || !active) return;
      const s = Math.max(0.4, Math.min(1.35, strength));
      punchTone(0, 112, 28, 0.34, 0.28 * s, 'sine');
      punchTone(0.015, 78, 22, 0.45, 0.24 * s, 'triangle', 180);
      sweepBurst(0, 0.28, 0.26 * s, 'lowpass', 1650, 140, 0.8, false, true);
      tone(220, 0.38, 0.055 * s, 'sine', 95);
    },
    jarPickup(completed = false) {
      if (!context || !active) return;
      tone(659.25, 0.14, 0.055, 'triangle', 987.77);
      setTimeout(() => tone(987.77, 0.18, 0.055, 'sine', 1318.5), 55);
      if (completed) {
        setTimeout(() => tone(1318.51, 0.28, 0.07, 'triangle', 1567.98), 125);
        setTimeout(() => tone(1975.53, 0.34, 0.055, 'sine', 1975.53), 195);
      }
    },
    missileLock() {
      if (!context || !active) return;
      tone(1280, 0.065, 0.035, 'triangle', 1620);
    },
    missileLaunch() {
      if (!context || !active) return;
      punchTone(0, 290, 620, 0.18, 0.085, 'sawtooth', 1600);
      punchTone(0.01, 580, 1220, 0.2, 0.055, 'triangle', 2200);
      sweepBurst(0.01, 0.22, 0.075, 'bandpass', 1100, 2600, 1.8, false, true);
    },
    missileEmpty() {
      if (!context || !active) return;
      tone(210, 0.055, 0.04, 'triangle', 140);
    },
    propBreak(kind, strength = 1) {
      if (!context || !active) return;
      const s = Math.max(0.45, Math.min(1.5, strength));
      if (kind === 'tree') {
        punchTone(0, 145, 36, 0.28, 0.24 * s, 'triangle', 480);
        sweepBurst(0, 0.34, 0.22 * s, 'bandpass', 620, 190, 0.9, false, true);
        sweepBurst(0.05, 0.42, 0.14 * s, 'bandpass', 2200, 950, 0.7, false, false);
      } else if (kind === 'fence' || kind === 'lamp') {
        punchTone(0, 290, 74, 0.16, 0.16 * s, 'sawtooth', 1200);
        tone(kind === 'lamp' ? 780 : 540, 0.22, 0.09 * s, 'triangle', kind === 'lamp' ? 420 : 290);
        burst(0.18, 0.14 * s, 'highpass', 1400, 0.8);
      } else if (kind === 'litterbin') {
        tone(640, 0.18, 0.09 * s, 'triangle', 340);
        burst(0.14, 0.10 * s, 'bandpass', 1750, 1.1);
      } else if (kind === 'planter') {
        punchTone(0, 125, 34, 0.22, 0.20 * s, 'sine');
        sweepBurst(0, 0.24, 0.18 * s, 'lowpass', 1100, 180, 0.85, false, true);
      } else {
        punchTone(0, 185, 52, 0.20, 0.18 * s, 'triangle', 750);
        sweepBurst(0, 0.22, 0.16 * s, 'bandpass', 950, 280, 0.85, false, true);
      }
    },
    waterSplash(intensity = 0.7) {
      if (!context || !active) return;
      const s = Math.max(0.2, Math.min(1.5, intensity));
      punchTone(0, 128, 36, 0.18 + s * 0.08, 0.16 * s, 'sine');
      punchTone(0.025, 145, 390, 0.15, 0.075 * s, 'sine', 950);
      sweepBurst(0, 0.34 + s * 0.28, 0.22 * Math.min(1.2, s), 'bandpass', 2400, 420, 0.65, false, false);
      sweepBurst(0.10, 0.28 + s * 0.25, 0.10 * Math.min(1.2, s), 'highpass', 3200, 1350, 0.7, false, false);
    },
    swimStroke(intensity = 0.4) {
      if (!context || !active) return;
      const s = Math.max(0.2, Math.min(1.0, intensity));
      sweepBurst(0, 0.18, 0.075 * s, 'bandpass', 1450, 420, 0.85, false, false);
      punchTone(0.02, 220, 460, 0.085, 0.024 * s, 'sine', 850);
    },
    fishCast(character = 'lera') {
      if (!context || !active) return;
      if (character === 'lera') {
        sweepBurst(0, 0.15, 0.055, 'bandpass', 1500, 3400, 2.0, false, false);
        tone(680, 0.13, 0.04, 'sine', 1420);
      } else {
        sweepBurst(0, 0.14, 0.05, 'bandpass', 620, 1450, 1.3, false, false);
        tone(340, 0.14, 0.045, 'triangle', 680);
      }
      // Bobber / tip plop on lake surface
      punchTone(0.14, 215, 480, 0.11, 0.065, 'sine', 950);
      sweepBurst(0.14, 0.16, 0.06, 'bandpass', 1900, 560, 0.9, false, false);
    },
    fishBite() {
      if (!context || !active) return;
      punchTone(0, 310, 130, 0.10, 0.09, 'sine');
      punchTone(0.02, 240, 520, 0.09, 0.065, 'sine', 1100);
      tone(880, 0.09, 0.055, 'triangle', 1174.66);
      punchTone(0.12, 330, 145, 0.10, 0.085, 'sine');
      setTimeout(() => tone(1046.5, 0.12, 0.06, 'triangle', 1396.91), 110);
    },
    fishCatch(scale = 1.5) {
      if (!context || !active) return;
      const weight = Math.min(1.6, 0.9 + Math.log2(Math.max(1, scale)) * 0.15);
      // Water exit splash + joyful catch fanfare + deep growth swell
      sweepBurst(0, 0.24, 0.11, 'bandpass', 2200, 540, 0.75, false, false);
      punchTone(0.04, 92 / Math.min(1.6, Math.pow(scale, 0.2)), 235, 0.36, 0.14 * weight, 'triangle', 680);
      tone(523.25, 0.13, 0.06, 'triangle', 659.25);
      setTimeout(() => tone(659.25, 0.14, 0.065, 'triangle', 783.99), 65);
      setTimeout(() => tone(783.99, 0.18, 0.07, 'triangle', 1046.5), 130);
      setTimeout(() => tone(1046.5, 0.30, 0.065, 'sine', 1318.51), 205);
    },
    pneumaticSuck() {
      if (!context || !active) return;
      sweepBurst(0, 0.34, 0.18, 'bandpass', 2400, 180, 1.4, false, true);
      punchTone(0.02, 420, 68, 0.32, 0.14, 'triangle', 720);
    },
    pneumaticLaunch() {
      if (!context || !active) return;
      punchTone(0, 190, 38, 0.36, 0.28, 'sine');
      punchTone(0.01, 520, 120, 0.18, 0.15, 'triangle', 950);
      sweepBurst(0, 0.48, 0.26, 'bandpass', 420, 2600, 0.85, false, true);
    },
    dispose() { context?.close(); },
  };
}
