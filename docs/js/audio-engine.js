window.TRINITY_AUDIO = (() => {
  const { state } = window.TRINITY_STATE;
  let audioCtx = null, ready = false;
  let masterGain, glueComp, limiter, analyserL, analyserR, splitter;
  let delayNode, delayFeedback, delayWet, reverbNode, reverbWet;
  let fxLow, fxMid, fxHi, fxLowG, fxMidG, fxHiG, fxSum, colorFxFilter;
  let emberWorkletNode = null, noiseBuffer = null, mediaRec = null, micChunks = [];
  const chNodes = [];
  let cueDest = null, cueEl = null, midiOuts = [];
  const eqDb = v => (v - 0.5) * (v < 0.5 ? 80 : 24);
  const mapCutoff = n => 80 * Math.pow(150, Math.max(0, Math.min(1, n)));
  const driveCurveCache = new Map();

  function getDriveCurve(amount) {
    const key = Math.round(amount * 20);
    if (driveCurveCache.has(key)) return driveCurveCache.get(key);
    const k = key * 3.5;
    const c = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i / 127.5) - 1;
      c[i] = k === 0 ? x : Math.tanh(x * (1 + k * 0.25));
    }
    driveCurveCache.set(key, c);
    return c;
  }

  function makeImpulse(ctx, dur = 2.1, decay = 2.5) {
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  let initP = null, openHat = null;
  async function initAudio() {
    if (ready) { if (audioCtx.state === 'suspended') await audioCtx.resume(); return; }
    return initP || (initP = boot());
  }
  async function boot() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = new AC({ latencyHint: 'interactive' });

    noiseBuffer = audioCtx.createBuffer(1, audioCtx.sampleRate * 1.4, audioCtx.sampleRate);
    const nd = noiseBuffer.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

    glueComp = audioCtx.createDynamicsCompressor();
    glueComp.threshold.value = -14; glueComp.knee.value = 10; glueComp.ratio.value = 3.2; glueComp.attack.value = 0.006; glueComp.release.value = 0.12;
    limiter = audioCtx.createDynamicsCompressor();
    limiter.threshold.value = -1.5; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = 0.001; limiter.release.value = 0.05;
    masterGain = audioCtx.createGain(); masterGain.gain.value = state.masterVol;

    splitter = audioCtx.createChannelSplitter(2);
    analyserL = audioCtx.createAnalyser(); analyserR = audioCtx.createAnalyser();
    analyserL.fftSize = 256; analyserR.fftSize = 256;

    // REAL 3-Band FX Isolator Crossover (LOW / MID / HI independently audible!)
    fxLow = audioCtx.createBiquadFilter(); fxLow.type = 'lowpass'; fxLow.frequency.value = 260; fxLow.Q.value = 0.7;
    fxMid = audioCtx.createBiquadFilter(); fxMid.type = 'bandpass'; fxMid.frequency.value = 1100; fxMid.Q.value = 0.9;
    fxHi = audioCtx.createBiquadFilter(); fxHi.type = 'highpass'; fxHi.frequency.value = 3200; fxHi.Q.value = 0.7;
    fxLowG = audioCtx.createGain(); fxMidG = audioCtx.createGain(); fxHiG = audioCtx.createGain();
    fxSum = audioCtx.createGain();
    fxLow.connect(fxLowG); fxLowG.connect(fxSum);
    fxMid.connect(fxMidG); fxMidG.connect(fxSum);
    fxHi.connect(fxHiG); fxHiG.connect(fxSum);

    // REAL Color FX Filter (SPACE / SWEEP / FILTER)
    colorFxFilter = audioCtx.createBiquadFilter();
    colorFxFilter.type = 'lowpass'; colorFxFilter.frequency.value = 4800; colorFxFilter.Q.value = 1.4;
    colorFxFilter.connect(glueComp);

    delayNode = audioCtx.createDelay(1.5); delayNode.delayTime.value = (60 / state.bpm) * 0.75;
    delayFeedback = audioCtx.createGain(); delayFeedback.gain.value = 0.42;
    delayWet = audioCtx.createGain(); delayWet.gain.value = 0.25;
    delayNode.connect(delayFeedback); delayFeedback.connect(delayNode);

    reverbNode = audioCtx.createConvolver(); reverbNode.buffer = makeImpulse(audioCtx);
    reverbWet = audioCtx.createGain(); reverbWet.gain.value = 0.2;

    fxSum.connect(delayNode); delayNode.connect(delayWet); delayWet.connect(colorFxFilter);
    fxSum.connect(reverbNode); reverbNode.connect(reverbWet); reverbWet.connect(colorFxFilter);

    // 4 real mixer channel strips with post-fader live FX send
    for (let i = 0; i < 4; i++) {
      const input = audioCtx.createGain();
      const hi = audioCtx.createBiquadFilter(); hi.type = 'highshelf'; hi.frequency.value = 3200;
      const mid = audioCtx.createBiquadFilter(); mid.type = 'peaking'; mid.frequency.value = 1100; mid.Q.value = 0.9;
      const low = audioCtx.createBiquadFilter(); low.type = 'lowshelf'; low.frequency.value = 240;
      const fader = audioCtx.createGain();
      const send = audioCtx.createGain(); send.gain.value = 0.22;
      const meter = audioCtx.createAnalyser(); meter.fftSize = 64;
      input.connect(hi); hi.connect(mid); mid.connect(low); low.connect(fader);
      fader.connect(glueComp);
      fader.connect(send);
      send.connect(fxLow); send.connect(fxMid); send.connect(fxHi);
      fader.connect(meter);
      const cue = audioCtx.createGain(); cue.gain.value = 0; low.connect(cue); cueDest = cueDest || audioCtx.createMediaStreamDestination(); cue.connect(cueDest);
      chNodes.push({ cue, input, hi, mid, low, fader, send, meter, data: new Uint8Array(32) });
    }

    glueComp.connect(limiter); limiter.connect(masterGain);
    masterGain.connect(audioCtx.destination);
    masterGain.connect(splitter);
    splitter.connect(analyserL, 0); splitter.connect(analyserR, 1);

    let compat = false;
    try {
      const code = window.TRINITY_WORKLET_CODE, url = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
      await audioCtx.audioWorklet.addModule(url).catch(() => audioCtx.audioWorklet.addModule('data:application/javascript;charset=utf-8,' + encodeURIComponent(code)));
      emberWorkletNode = new AudioWorkletNode(audioCtx, 'trinity-ember-processor', { outputChannelCount: [2] });
    } catch (_) {
      let Ember; window.TRINITY_EMBER(window.TRINITY_BASE, audioCtx.sampleRate, (n, c) => { Ember = c; });
      emberWorkletNode = window.TRINITY_HOST(audioCtx, Ember, 0); compat = true;
    }
    emberWorkletNode.connect(chNodes[2].input);
    state.workletActive = true;
    const wp = document.getElementById('worklet-pill');
    if (wp) { wp.classList.add('on'); wp.querySelector('span').textContent = compat ? 'DSP COMPAT' : 'WORKLET'; }

    ready = true;
    const ap = document.getElementById('audio-pill');
    if (ap) { ap.classList.add('on'); ap.querySelector('span').textContent = 'AUDIO ON'; }
    smoothParams();
    const lat = (audioCtx.baseLatency || 0) + (audioCtx.outputLatency || 0);
    const lEl = document.getElementById('metric-lat');
    if (lEl) lEl.textContent = lat > 0 ? (lat * 1000).toFixed(1) : '<10';
  }

  function smoothParams() {
    if (!ready) return;
    const now = audioCtx.currentTime;
    const gainA = Math.cos(state.crossfader * Math.PI * 0.5);
    const gainB = Math.sin(state.crossfader * Math.PI * 0.5);
    const anySolo = state.mixer.channels.some(c => c.solo);

    chNodes.forEach((n, i) => {
      const c = state.mixer.channels[i];
      n.hi.gain.setTargetAtTime(eqDb(c.hi), now, 0.015);
      n.mid.gain.setTargetAtTime(eqDb(c.mid), now, 0.015);
      n.low.gain.setTargetAtTime(eqDb(c.low), now, 0.015);
      const side = i < 2 ? Math.min(1, gainA * 1.41) : Math.min(1, gainB * 1.41);
      const v = (c.mute || (anySolo && !c.solo)) ? 0 : c.vol * side;
      n.fader.gain.setTargetAtTime(v, now, 0.012);
      n.send.gain.setTargetAtTime(state.mixer.colorFxMode === 'SPACE' ? 0.42 : state.mixer.colorFxMode === 'SWEEP' ? 0.34 : 0.24, now, 0.02);
    });

    // Real 3-band FX routing
    const b = state.mixer.beatFxBands;
    fxLowG.gain.setTargetAtTime(b.low ? 1 : 0, now, 0.015);
    fxMidG.gain.setTargetAtTime(b.mid ? 1 : 0, now, 0.015);
    fxHiG.gain.setTargetAtTime(b.hi ? 1 : 0, now, 0.015);

    // Real Color FX DSP modes
    const cut = mapCutoff(state.ember.cutoff);
    if (state.mixer.colorFxMode === 'SPACE') {
      colorFxFilter.type = 'highshelf';
      colorFxFilter.frequency.setTargetAtTime(2800, now, 0.02);
      colorFxFilter.gain.setTargetAtTime(4 + state.mixer.beatFxDepth * 6, now, 0.02);
    } else if (state.mixer.colorFxMode === 'SWEEP') {
      colorFxFilter.type = 'bandpass';
      colorFxFilter.frequency.setTargetAtTime(320 + state.ember.cutoff * 4800, now, 0.018);
      colorFxFilter.Q.setTargetAtTime(1.8 + state.ember.resonance * 6, now, 0.02);
    } else {
      colorFxFilter.type = 'lowpass';
      colorFxFilter.frequency.setTargetAtTime(Math.max(220, cut), now, 0.018);
      colorFxFilter.Q.setTargetAtTime(0.8 + state.ember.resonance * 5.2, now, 0.02);
    }

    const fxAmt = state.mixer.beatFxOn ? state.mixer.beatFxDepth : 0;
    delayNode.delayTime.setTargetAtTime(Math.min(1.4, (60 / state.bpm) * 0.75), now, 0.02);
    delayWet.gain.setTargetAtTime(state.mixer.beatFxMode === 'DELAY' ? fxAmt * 0.78 : fxAmt * 0.16, now, 0.015);
    reverbWet.gain.setTargetAtTime((state.mixer.beatFxMode === 'REVERB' || state.mixer.colorFxMode === 'SPACE') ? fxAmt * 0.85 : fxAmt * 0.2, now, 0.015);
    masterGain.gain.setTargetAtTime(state.masterVol, now, 0.012);

    if (emberWorkletNode) {
      const p = emberWorkletNode.parameters;
      p.get('cutoff').setTargetAtTime(cut, now, 0.012);
      p.get('resonance').setTargetAtTime(state.ember.resonance, now, 0.012);
      p.get('drive').setTargetAtTime(state.ember.drive, now, 0.012);
      p.get('envAmt').setTargetAtTime(state.ember.envAmt, now, 0.012);
      p.get('drift').setTargetAtTime(state.drift, now, 0.02);
      p.get('osc2Level').setTargetAtTime(state.ember.osc2Level, now, 0.015);
      p.get('subLevel').setTargetAtTime(state.ember.subLevel, now, 0.015);
      p.get('attack').setTargetAtTime(0.004 + state.ember.attack * 0.65, now, 0.015);
      p.get('release').setTargetAtTime(0.04 + state.ember.release * 1.15, now, 0.015);
      p.get('lfoAmt').setTargetAtTime(state.ember.lfoAmt, now, 0.015);
      emberWorkletNode.port.postMessage({ type: 'sustain', sustain: state.ember.sustain || 0 });
      emberWorkletNode.port.postMessage({ type: 'glide', glide: state.ember.glide || 0 });
      emberWorkletNode.port.postMessage({ type: 'wave', wave: Math.max(0, ['sawtooth', 'square', 'pulse', 'triangle'].indexOf(state.ember.wave)) });
    }
  }

  // Fixed first-click silent bug: initialize AudioContext and trigger note immediately!
  function triggerEmberNote(midiNote, velocity = 0.84, time = null, dur = 0.24) {
    if (!ready) {
      initAudio().then(() => triggerEmberNote(midiNote, velocity, null, dur));
      return;
    }
    state.ember.envStage = 1.0;
    if (emberWorkletNode && state.workletActive) {
      emberWorkletNode.port.postMessage({ type: 'noteOn', note: midiNote, vel: velocity, dur, time: time || 0 });
      return;
    }
    const t = time ?? audioCtx.currentTime;
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = state.ember.wave === 'pulse' ? 'square' : state.ember.wave;
    o.frequency.setValueAtTime(440 * Math.pow(2, (midiNote - 69) / 12), t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.38 * velocity, t + 0.006 + state.ember.attack * 0.15);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.08 + state.ember.release * 0.45);
    o.connect(g); g.connect(chNodes[2].input); o.start(t); o.stop(t + dur + 0.6);
  }

  function routeCh(i) { return (i === 1 || i === 14) ? 1 : (i >= 8 && i !== 14) ? 3 : 0; }

  function triggerPad(padIndex, velocity = 0.86, time = null) {
    if (!ready) {
      initAudio().then(() => triggerPad(padIndex, velocity, null));
    }
    const trk = state.rhythm.tracks[padIndex]; if (!trk) return;
    trk.hitFlash = 1.0;
    if (padIndex === 0) state.beatPulse = 1.0;
    window.TRINITY_UI?.flashPadDOM(padIndex);
    if (!ready) return;

    const t = time ?? audioCtx.currentTime;
    const pitchMul = Math.pow(2, (trk.pitch - 0.5) * 2); // -12..+12 semitones
    const decMul = 0.4 + trk.decay * 1.45;
    const ch = chNodes[routeCh(padIndex)];

    const lpf = audioCtx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(140 * Math.pow(120, trk.filter), t);
    const shaper = audioCtx.createWaveShaper();
    shaper.curve = getDriveCurve(trk.drive);
    const out = audioCtx.createGain();
    out.gain.setValueAtTime(velocity, t);
    const hitSend = audioCtx.createGain();
    hitSend.gain.setValueAtTime(trk.send * 0.65, t);

    if (padIndex === 5 && openHat) openHat.gain.setTargetAtTime(0, t, 0.008);
    if (padIndex === 6) openHat = out;
    out.connect(shaper); shaper.connect(lpf);
    lpf.connect(ch.input);
    lpf.connect(hitSend); hitSend.connect(fxLow); hitSend.connect(fxMid); hitSend.connect(fxHi);

    if (trk.sampleBuffer) {
      const src = audioCtx.createBufferSource();
      src.buffer = trk.sampleBuffer;
      src.playbackRate.setValueAtTime(pitchMul, t);
      src.connect(out); src.start(t);
      return;
    }

    // Distinct synthesis for ALL 16 pads
    switch (padIndex) {
      case 0: { // KICK
        const o = audioCtx.createOscillator(), g = audioCtx.createGain();
        o.frequency.setValueAtTime(165 * pitchMul, t); o.frequency.exponentialRampToValueAtTime(42 * pitchMul, t + 0.11 * decMul);
        g.gain.setValueAtTime(1, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.28 * decMul);
        o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.3 * decMul); break;
      }
      case 1: { // SUB
        const o = audioCtx.createOscillator(), g = audioCtx.createGain(); o.type = 'triangle';
        o.frequency.setValueAtTime(72 * pitchMul, t); o.frequency.exponentialRampToValueAtTime(36 * pitchMul, t + 0.22 * decMul);
        g.gain.setValueAtTime(0.88, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.38 * decMul);
        o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.4 * decMul); break;
      }
      case 2: { // SNARE
        const n = audioCtx.createBufferSource(); n.buffer = noiseBuffer;
        const bp = audioCtx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.setValueAtTime(1900 * pitchMul, t);
        const ng = audioCtx.createGain(); ng.gain.setValueAtTime(0.75, t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.17 * decMul);
        n.connect(bp); bp.connect(ng); ng.connect(out); n.start(t); n.stop(t + 0.19 * decMul);
        const b = audioCtx.createOscillator(), bg = audioCtx.createGain();
        b.frequency.setValueAtTime(210 * pitchMul, t); b.frequency.exponentialRampToValueAtTime(115 * pitchMul, t + 0.08 * decMul);
        bg.gain.setValueAtTime(0.55, t); bg.gain.exponentialRampToValueAtTime(0.001, t + 0.11 * decMul);
        b.connect(bg); bg.connect(out); b.start(t); b.stop(t + 0.12 * decMul); break;
      }
      case 3: { // CLAP
        [0, 0.011, 0.023].forEach((off, idx) => {
          const n = audioCtx.createBufferSource(); n.buffer = noiseBuffer;
          const bp = audioCtx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.setValueAtTime(1400 * pitchMul, t + off);
          const g = audioCtx.createGain(); g.gain.setValueAtTime(0.55, t + off); g.gain.exponentialRampToValueAtTime(0.001, t + off + (idx === 2 ? 0.18 * decMul : 0.03));
          n.connect(bp); bp.connect(g); g.connect(out); n.start(t + off); n.stop(t + off + 0.22 * decMul);
        }); break;
      }
      case 4: { // RIM
        const o = audioCtx.createOscillator(), g = audioCtx.createGain(); o.type = 'square';
        o.frequency.setValueAtTime(480 * pitchMul, t);
        const bp = audioCtx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.setValueAtTime(1200 * pitchMul, t); bp.Q.value = 3.2;
        g.gain.setValueAtTime(0.65, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.06 * decMul);
        o.connect(bp); bp.connect(g); g.connect(out); o.start(t); o.stop(t + 0.07 * decMul); break;
      }
      case 5: case 6: case 7: { // C-HAT / O-HAT / SHAKER
        const n = audioCtx.createBufferSource(); n.buffer = noiseBuffer;
        const hp = audioCtx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.setValueAtTime((padIndex === 5 ? 7400 : padIndex === 6 ? 5600 : 4200) * pitchMul, t);
        const g = audioCtx.createGain();
        const dur = (padIndex === 6 ? 0.26 : padIndex === 7 ? 0.09 : 0.048) * decMul;
        g.gain.setValueAtTime(padIndex === 7 ? 0.3 : 0.38, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        n.connect(hp); hp.connect(g); g.connect(out); n.start(t); n.stop(t + dur + 0.02); break;
      }
      case 8: case 9: case 10: { // TOM L / M / H
        const base = [108, 162, 238][padIndex - 8] * pitchMul;
        const o = audioCtx.createOscillator(), g = audioCtx.createGain(); o.type = 'sine';
        o.frequency.setValueAtTime(base * 1.65, t); o.frequency.exponentialRampToValueAtTime(base, t + 0.14 * decMul);
        g.gain.setValueAtTime(0.75, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.26 * decMul);
        o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.28 * decMul); break;
      }
      case 11: { // FM BELL
        const c = audioCtx.createOscillator(), m = audioCtx.createOscillator(), mg = audioCtx.createGain(), g = audioCtx.createGain();
        c.frequency.setValueAtTime(520 * pitchMul, t); m.frequency.setValueAtTime(780 * pitchMul, t);
        mg.gain.setValueAtTime(420, t); mg.gain.exponentialRampToValueAtTime(10, t + 0.28 * decMul);
        g.gain.setValueAtTime(0.45, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.48 * decMul);
        m.connect(mg); mg.connect(c.frequency); c.connect(g); g.connect(out);
        c.start(t); m.start(t); c.stop(t + 0.5 * decMul); m.stop(t + 0.5 * decMul); break;
      }
      case 12: { // METAL
        [312, 467, 731].forEach(fr => {
          const o = audioCtx.createOscillator(), g = audioCtx.createGain(); o.type = 'square';
          o.frequency.setValueAtTime(fr * pitchMul, t);
          g.gain.setValueAtTime(0.18, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.19 * decMul);
          o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.21 * decMul);
        }); break;
      }
      case 13: { // CHORD STAB
        [1, 1.189, 1.498].forEach(r => {
          const o = audioCtx.createOscillator(), g = audioCtx.createGain(); o.type = 'sawtooth';
          o.frequency.setValueAtTime(220 * r * pitchMul, t);
          g.gain.setValueAtTime(0.22, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.34 * decMul);
          o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.36 * decMul);
        }); break;
      }
      case 14: { // FM BASS
        const c = audioCtx.createOscillator(), m = audioCtx.createOscillator(), mg = audioCtx.createGain(), g = audioCtx.createGain();
        c.type = 'triangle'; c.frequency.setValueAtTime(82 * pitchMul, t);
        m.frequency.setValueAtTime(164 * pitchMul, t);
        mg.gain.setValueAtTime(220, t); mg.gain.exponentialRampToValueAtTime(8, t + 0.16 * decMul);
        g.gain.setValueAtTime(0.75, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.28 * decMul);
        m.connect(mg); mg.connect(c.frequency); c.connect(g); g.connect(out);
        c.start(t); m.start(t); c.stop(t + 0.3 * decMul); m.stop(t + 0.3 * decMul); break;
      }
      default: { // 15: SWEEP
        const n = audioCtx.createBufferSource(); n.buffer = noiseBuffer;
        const bp = audioCtx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 3.6;
        bp.frequency.setValueAtTime(420 * pitchMul, t); bp.frequency.exponentialRampToValueAtTime(3400 * pitchMul, t + 0.26 * decMul);
        const g = audioCtx.createGain(); g.gain.setValueAtTime(0.45, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.34 * decMul);
        n.connect(bp); bp.connect(g); g.connect(out); n.start(t); n.stop(t + 0.36 * decMul); break;
      }
    }
  }

  // Live Mic Sampling into selected pad
  async function toggleMicSample(onDone) {
    if (state.micRecording && mediaRec) {
      mediaRec.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      onDone?.(null, 'Mic API unavailable');
      return;
    }
    try {
      await initAudio();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micChunks = [];
      mediaRec = new MediaRecorder(stream);
      mediaRec.ondataavailable = e => { if (e.data.size > 0) micChunks.push(e.data); };
      mediaRec.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        state.micRecording = false;
        try {
          const blob = new Blob(micChunks, { type: 'audio/webm' });
          const buf = await audioCtx.decodeAudioData(await blob.arrayBuffer());
          onDone?.(buf, null);
        } catch (_) { onDone?.(null, 'Decode failed'); }
      };
      mediaRec.start();
      state.micRecording = true;
    } catch (_) {
      state.micRecording = false;
      onDone?.(null, 'Mic permission denied');
    }
  }

  // Web MIDI Input
  async function initMIDI(onMsg) {
    if (!navigator.requestMIDIAccess) return false;
    try {
      const midi = await navigator.requestMIDIAccess();
      const bind = () => (midiOuts = [...midi.outputs.values()]) && midi.inputs.forEach(inp => {
        inp.onmidimessage = e => {
          const [status, data1, data2] = e.data;
          const cmd = status & 0xf0;
          if (cmd === 0x90 && data2 > 0) onMsg?.(data1, data2 / 127);
        };
      });
      bind(); midi.onstatechange = bind;
      state.midiActive = midi.inputs.size > 0;
      return state.midiActive;
    } catch (_) { return false; }
  }

  const setCue = (i, on) => { if (chNodes[i]) chNodes[i].cue.gain.value = on ? 1 : 0; };
  async function pickCueDevice() {
    await initAudio();
    if (!HTMLMediaElement.prototype.setSinkId) throw new Error('This browser cannot pick an output (use Chrome or Edge)');
    (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach(t => t.stop());
    const outs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audiooutput' && d.deviceId !== 'default' && d.deviceId !== 'communications');
    if (outs.length < 2) throw new Error('Connect a second audio output for headphones');
    if (!cueEl) { cueEl = new Audio(); cueEl.srcObject = cueDest.stream; }
    pickCueDevice.n = ((pickCueDevice.n ?? -1) + 1) % outs.length;
    await cueEl.setSinkId(outs[pickCueDevice.n].deviceId); await cueEl.play();
    return outs[pickCueDevice.n].label;
  }
  function midiSend(byte, time) {
    const at = performance.now() + Math.max(0, ((time ?? audioCtx?.currentTime ?? 0) - (audioCtx?.currentTime ?? 0)) * 1000);
    midiOuts.forEach(o => o.send([byte], at));
  }

  const getBus = () => ({ glue: glueComp, limiter });
  function midiNote(note, vel, time, dur = .24) {
    const at = performance.now() + Math.max(0, ((time ?? audioCtx?.currentTime ?? 0) - (audioCtx?.currentTime ?? 0)) * 1000);
    midiOuts.forEach(o => { o.send([0x90, note & 127, Math.round(vel * 127)], at); o.send([0x80, note & 127, 0], at + dur * 1000); });
  }

  return {
    getBus, midiNote, setCue, pickCueDevice, midiSend, hasMidiOut: () => midiOuts.length > 0, initAudio, smoothParams, triggerEmberNote, triggerPad, toggleMicSample, initMIDI,
    mapCutoff, isReady: () => ready, getContext: () => audioCtx, getMaster: () => masterGain,
    getAnalysers: () => ({ L: analyserL, R: analyserR }), getChannels: () => chNodes
  };
})();
