window.TRINITY_STATE = (() => {
  const STORAGE_KEY = 'trinity_monolith_p08';
  const PAD_NAMES = [
    'KICK', 'SUB', 'SNARE', 'CLAP',
    'RIM', 'C-HAT', 'O-HAT', 'SHAKR',
    'TOM L', 'TOM M', 'TOM H', 'BELL',
    'METAL', 'CHORD', 'FM BS', 'SWEEP'
  ];
  const COLOR_FX = ['SPACE', 'SWEEP', 'FILTER'];
  const BEAT_FX = ['DELAY', 'REVERB'];
  const DIV_OPTIONS = [1, 2, 3, 4]; // 1=1/16, 2=1/8, 3=1/8T, 4=1/4
  const DIV_LABELS = { 1: '1/16', 2: '1/8', 3: '1/12', 4: '1/4' };

  const state = {
    playing: false,
    recording: false,
    micRecording: false,
    midiActive: false,
    selectedTrack: 0,
    inspectorMode: 'TRACK', // 'TRACK' | 'EMBER' | 'BRAIN'
    page: 0,
    bpm: 120.0,
    swing: 0.14,
    grooveBend: 0.5, // spring-return center = 0.5 (range -1..+1)
    drift: 0.18,
    crossfader: 0.5,
    keysOpen: false,
    sceneIndex: 0,
    sceneNames: ['MONOLITH', 'AMBER', 'POLYRHYTHM', 'BREAKBEAT', 'ACID 303', 'DUB TECH', 'HALF-TIME', 'CHILL'],

    ember: {
      wave: 'sawtooth',
      cutoff: 0.56,
      resonance: 0.34,
      drive: 0.22,
      envAmt: 0.62,
      osc2Level: 0.45,
      subLevel: 0.22,
      attack: 0.08,
      release: 0.28,
      lfoAmt: 0.14,
      glide: 0,
      sustain: 0,
      octave: 3,
      arp: false,
      seqEnabled: true,
      step64: 0,
      seqNotes: new Array(64).fill(null),
      envStage: 0
    },

    mixer: {
      channels: [
        { name: 'DRUM', vol: 0.86, hi: 0.50, mid: 0.50, low: 0.54, mute: false, solo: false, peak: 0 },
        { name: 'BASS', vol: 0.82, hi: 0.48, mid: 0.52, low: 0.58, mute: false, solo: false, peak: 0 },
        { name: 'EMBR', vol: 0.80, hi: 0.54, mid: 0.50, low: 0.48, mute: false, solo: false, peak: 0 },
        { name: 'PERC', vol: 0.76, hi: 0.55, mid: 0.50, low: 0.46, mute: false, solo: false, peak: 0 }
      ],
      colorFxMode: 'FILTER',
      beatFxMode: 'DELAY',
      beatFxOn: true,
      beatFxDepth: 0.36,
      beatFxBands: { low: false, mid: true, hi: true }
    },

    rhythm: {
      tracks: Array.from({ length: 16 }, (_, i) => ({
        id: i, name: PAD_NAMES[i], length: 16, div: 1,
        pitch: 0.5, decay: 0.55, filter: 0.85, drive: 0.15, send: 0.24,
        prob: 1.0, interp: 0.0, harm: 0.0,
        steps: new Array(64).fill(0), stepPos: 0, tickCount: 0,
        sampleBuffer: null, hitFlash: 0, rat: {}, nudge: {}
      }))
    },

    masterVol: 0.82,
    timeWarpSnap: null,
    peakHoldL: 0,
    peakHoldR: 0,
    clipFlash: 0,
    globalTick: 0,
    cpuLoad: 2.0,
    workletActive: false,
    beatPulse: 0
  };

  function buildScene(idx) {
    const s = Array.from({ length: 16 }, () => ({ len: 16, div: 1, steps: new Array(64).fill(0) }));
    const emberNotes = new Array(64).fill(null);
    const fill = (trk, idxs, vel = 0.82) => idxs.forEach(i => { s[trk].steps[i] = vel; });

    switch (idx % 8) {
      case 0: // MONOLITH
        fill(0, [0, 4, 8, 12], 1); fill(1, [6, 14], 0.76); fill(2, [4, 12], 0.88);
        fill(3, [12, 15], 0.65); fill(5, [2, 6, 10, 14], 0.75); fill(7, [1, 3, 5, 7, 9, 11, 13, 15], 0.45);
        s[4].len = 12; fill(4, [0, 3, 7, 10], 0.68);
        s[11].len = 10; fill(11, [2, 6, 9], 0.55);
        [0, null, 0, null, 7, null, 5, null, 3, null, 0, null, 10, null, 7, null].forEach((m, k) => {
          for (let i = k; i < 64; i += 16) if (m !== null) emberNotes[i] = { semi: m + (i >= 32 ? -2 : 0), vel: i % 4 === 0 ? 0.92 : 0.68 };
        });
        break;
      case 1: // AMBER
        fill(0, [0, 5, 10, 14], 0.96); fill(2, [4, 12], 0.9); fill(5, [0, 2, 4, 6, 8, 10, 12, 13, 15], 0.65); fill(6, [7, 15], 0.78);
        [0, 12, null, 7, 3, null, 10, 7].forEach((m, k) => { for (let i = k; i < 64; i += 8) if (m !== null) emberNotes[i] = { semi: m, vel: 0.82 }; });
        break;
      case 2: // POLYRHYTHM
        s[0].len = 16; fill(0, [0, 4, 8, 12], 1);
        s[1].len = 11; fill(1, [0, 5, 8], 0.78);
        s[4].len = 7; fill(4, [0, 2, 5], 0.7);
        s[5].len = 5; fill(5, [0, 2, 4], 0.62);
        s[10].len = 12; s[10].div = 2; fill(10, [1, 4, 9], 0.66);
        [0, null, 7, 12, null, 3, null, 10].forEach((m, k) => { for (let i = k; i < 64; i += 8) if (m !== null) emberNotes[i] = { semi: m, vel: 0.78 }; });
        break;
      case 3: // BREAKBEAT
        fill(0, [0, 6, 10], 0.98); fill(2, [4, 12, 15], 0.92); fill(5, [0, 2, 3, 6, 8, 10, 11, 14], 0.72);
        fill(6, [4, 12], 0.55); fill(8, [7, 9], 0.64); fill(13, [0, 6, 12], 0.6);
        [0, null, null, 3, null, 5, 7, null].forEach((m, k) => { for (let i = k; i < 64; i += 8) if (m !== null) emberNotes[i] = { semi: m, vel: 0.86 }; });
        break;
      case 4: // ACID 303
        fill(0, [0, 4, 8, 12], 1); fill(5, [2, 6, 10, 14], 0.82); fill(3, [4, 12], 0.72);
        fill(14, [0, 3, 6, 9, 12, 14], 0.84);
        [0, 0, 12, 0, 3, 0, 10, 12, 0, 7, 5, 3, 0, 12, 7, 5].forEach((m, k) => {
          for (let i = k; i < 64; i += 16) emberNotes[i] = { semi: m, vel: i % 3 === 0 ? 0.98 : 0.65 };
        });
        break;
      case 5: // DUB TECH
        fill(0, [0, 4, 8, 12], 0.95); fill(1, [0, 6, 11], 0.82); fill(4, [2, 10, 14], 0.58);
        fill(13, [3, 11], 0.78); s[15].div = 2; fill(15, [7], 0.65);
        [0, null, null, null, 7, null, null, null].forEach((m, k) => { for (let i = k; i < 64; i += 8) if (m !== null) emberNotes[i] = { semi: m, vel: 0.75 }; });
        break;
      case 6: // HALF-TIME
        fill(0, [0, 10], 1); fill(2, [8], 0.96); fill(3, [8, 14], 0.68); fill(5, [0, 2, 4, 6, 8, 10, 12, 14, 15], 0.6);
        fill(1, [0, 3, 10, 13], 0.88);
        [0, null, null, 7, null, null, 10, null].forEach((m, k) => { for (let i = k; i < 64; i += 8) if (m !== null) emberNotes[i] = { semi: m, vel: 0.84 }; });
        break;
      case 7: // CHILL
        fill(0, [0, 8], 0.82); fill(4, [4, 12], 0.58); fill(7, [2, 6, 10, 14], 0.42);
        fill(11, [0, 6, 11], 0.52); fill(13, [0, 8], 0.56);
        [0, null, 4, null, 7, null, 11, null].forEach((m, k) => { for (let i = k; i < 64; i += 8) if (m !== null) emberNotes[i] = { semi: m, vel: 0.62 }; });
        break;
    }
    return { tracks: s, emberNotes };
  }

  let saveTimer = null;
  function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(saveState, 240); }
  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        v: 4, bpm: state.bpm, swing: state.swing, crossfader: state.crossfader, masterVol: state.masterVol,
        sceneIndex: state.sceneIndex, ember: state.ember, mixer: state.mixer,
        tracks: state.rhythm.tracks.map(t => ({
          length: t.length, div: t.div, pitch: t.pitch, decay: t.decay, filter: t.filter,
          drive: t.drive, send: t.send, prob: t.prob, interp: t.interp, harm: t.harm, steps: t.steps, rat: t.rat, nudge: t.nudge
        }))
      }));
    } catch (_) {}
  }
  function loadState() {
    try {
      const p = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (!p || p.v !== 4) return false;
      state.bpm = p.bpm ?? 120; state.swing = p.swing ?? 0.14;
      state.crossfader = p.crossfader ?? 0.5; state.masterVol = p.masterVol ?? 0.82;
      state.sceneIndex = p.sceneIndex ?? 0;
      if (p.ember) Object.assign(state.ember, p.ember);
      if (p.mixer) {
        state.mixer.colorFxMode = COLOR_FX.includes(p.mixer.colorFxMode) ? p.mixer.colorFxMode : 'FILTER';
        state.mixer.beatFxMode = BEAT_FX.includes(p.mixer.beatFxMode) ? p.mixer.beatFxMode : 'DELAY';
        state.mixer.beatFxOn = p.mixer.beatFxOn !== false;
        state.mixer.beatFxDepth = p.mixer.beatFxDepth ?? 0.36;
        if (p.mixer.beatFxBands) Object.assign(state.mixer.beatFxBands, p.mixer.beatFxBands);
        if (Array.isArray(p.mixer.channels)) p.mixer.channels.forEach((c, i) => state.mixer.channels[i] && Object.assign(state.mixer.channels[i], c));
      }
      if (Array.isArray(p.tracks)) p.tracks.forEach((tr, i) => {
        const t = state.rhythm.tracks[i]; if (!t) return;
        t.rat = tr.rat || {}; t.nudge = tr.nudge || {}; t.length = tr.length ?? 16; t.div = tr.div ?? 1;
        ['pitch', 'decay', 'filter', 'drive', 'send', 'prob', 'interp', 'harm'].forEach(k => { if (typeof tr[k] === 'number') t[k] = tr[k]; });
        if (Array.isArray(tr.steps)) t.steps = Array.from({ length: 64 }, (_, k) => tr.steps[k] || 0);
      });
      return true;
    } catch (_) { return false; }
  }

  return { state, PAD_NAMES, COLOR_FX, BEAT_FX, DIV_OPTIONS, DIV_LABELS, buildScene, scheduleSave, loadState, STORAGE_KEY };
})();
