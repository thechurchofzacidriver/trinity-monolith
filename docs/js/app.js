(() => {
  'use strict';
  const { state, PAD_NAMES, DIV_OPTIONS, DIV_LABELS, buildScene, scheduleSave, loadState, STORAGE_KEY } = window.TRINITY_STATE;
  const audio = window.TRINITY_AUDIO;
  const { createEncoder, initVFader, initXFader } = window.TRINITY_TACTILE;
  const oled = window.TRINITY_OLED;

  const padEls = [], stepCells = [], chVuCanvases = [], sceneBtns = [];

  const hadSaved = loadState();
  let userScenes = {}, pending = null;
  try { userScenes = JSON.parse(localStorage.getItem('trinity_user_scenes')) || {}; } catch (_) {}
  function applyScene(idx, shouldSave = true, skipRender = false) {
    const data = userScenes[idx] || buildScene(idx);
    state.sceneIndex = idx;
    state.rhythm.tracks.forEach((t, i) => {
      t.length = data.tracks[i].len;
      t.div = data.tracks[i].div || 1;
      t.steps = data.tracks[i].steps.slice();
      t.stepPos = 0; t.tickCount = 0; t.rat = { ...(data.tracks[i].rat || {}) }; t.nudge = { ...(data.tracks[i].nudge || {}) };
    });
    state.ember.seqNotes = data.emberNotes.slice();
    state.ember.step64 = 0;
    if (!skipRender) {
      sceneBtns.forEach((b, k) => b.classList.toggle('active', k === idx));
      renderStepStrip();
      renderInspector();
      updateReadouts();
      showToast(`Scene ${idx + 1}: ${state.sceneNames[idx]}`);
    }
    if (shouldSave) scheduleSave();
  }
  if (!hadSaved) applyScene(0, false, true);

  let toastTimer = null;
  function showToast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 1700);
  }
  function pulseDot(id) {
    const el = document.getElementById(id); if (!el) return;
    el.classList.add('on'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('on'), 140);
  }
  function flashPadDOM(idx) {
    const el = padEls[idx]; if (!el) return;
    el.classList.add('hit'); clearTimeout(el._ft); el._ft = setTimeout(() => el.classList.remove('hit'), 110);
  }
  window.TRINITY_UI = { showToast, pulseDot, flashPadDOM };

  /* Top Rail Buttons */
  const chassis = document.getElementById('chassis');
  const keysToggle = document.getElementById('btn-keys-toggle');
  keysToggle.addEventListener('click', () => {
    state.keysOpen = !state.keysOpen;
    chassis.classList.toggle('keys-open', state.keysOpen);
    keysToggle.classList.toggle('active', state.keysOpen);
  });
  document.getElementById('btn-reset-state').addEventListener('click', () => {
    try { localStorage.removeItem(STORAGE_KEY); } catch (_) {}
    sampleDB('readwrite', s => { s.clear().onsuccess = () => location.reload(); });
  });

  /* COL 1: EMBER CORE (Synced micro ENV & main ENV knob!) */
  let encEnvMain = null, encEnvMicro = null;
  encEnvMicro = createEncoder(document.getElementById('ember-micro-knob'), {
    label: '', size: 'xs', dark: true, value: state.ember.envAmt,
    onChange: v => { state.ember.envAmt = v; encEnvMain?.setVal(v, true); audio.smoothParams(); scheduleSave(); }
  });
  const emberGrid = document.getElementById('ember-knobs');
  const encCutoff = createEncoder(emberGrid, { label: 'CUTOFF', value: state.ember.cutoff, defaultValue: 0.56, scaleLeft: 'Hz', scaleRight: 'Mx', onChange: v => { state.ember.cutoff = v; audio.smoothParams(); scheduleSave(); } });
  const encReso = createEncoder(emberGrid, { label: 'RESO', value: state.ember.resonance, defaultValue: 0.34, scaleLeft: '0', scaleRight: '%', onChange: v => { state.ember.resonance = v; audio.smoothParams(); scheduleSave(); } });
  createEncoder(emberGrid, { label: 'DRIVE', value: state.ember.drive, defaultValue: 0.22, scaleLeft: '0', scaleRight: 'Mx', onChange: v => { state.ember.drive = v; audio.smoothParams(); scheduleSave(); } });
  encEnvMain = createEncoder(emberGrid, {
    label: 'ENV', value: state.ember.envAmt, defaultValue: 0.62, scaleLeft: '0', scaleRight: '%',
    onChange: v => { state.ember.envAmt = v; encEnvMicro?.setVal(v, true); audio.smoothParams(); scheduleSave(); }
  });

  document.querySelectorAll('[data-wave]').forEach(btn => {
    btn.classList.toggle('coral', btn.dataset.wave === state.ember.wave);
    btn.addEventListener('click', () => {
      state.ember.wave = btn.dataset.wave;
      document.querySelectorAll('[data-wave]').forEach(b => b.classList.toggle('coral', b === btn));
      audio.smoothParams(); scheduleSave();
    });
  });
  document.getElementById('btn-oct-down').addEventListener('click', () => { state.ember.octave = Math.max(1, state.ember.octave - 1); labelKeys(); drawNotes(); scheduleSave(); showToast(`OCT C${state.ember.octave}`); });
  document.getElementById('btn-oct-up').addEventListener('click', () => { state.ember.octave = Math.min(5, state.ember.octave + 1); labelKeys(); drawNotes(); scheduleSave(); showToast(`OCT C${state.ember.octave}`); });
  document.getElementById('btn-arp').addEventListener('click', e => { state.ember.arp = !state.ember.arp; e.currentTarget.classList.toggle('coral', state.ember.arp); if (state.ember.arp && !state.keysOpen) keysToggle.click(); if (state.ember.arp) showToast('ARP: hold one or more keys'); else { held.clear(); clearTimeout(arpTimer); arpTimer = null; } scheduleSave(); });
  document.getElementById('btn-seq').addEventListener('click', e => { state.ember.seqEnabled = !state.ember.seqEnabled; e.currentTarget.classList.toggle('coral', state.ember.seqEnabled); scheduleSave(); });

  /* 64-step note editor (follows the step page): tap = on/off, drag = pitch */
  const NN = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const noteGrid = document.createElement('div'); noteGrid.className = 'note-grid';
  document.querySelector('[data-wave]').parentElement.before(noteGrid);
  const noteCells = Array.from({ length: 16 }, (_, i) => {
    const c = document.createElement('button'); c.type = 'button'; noteGrid.appendChild(c);
    let y = null, start = 0, moved = false;
    c.addEventListener('pointerdown', e => { c.setPointerCapture(e.pointerId); y = e.clientY; moved = false; start = state.ember.seqNotes[state.page * 16 + i]?.semi ?? 0; });
    c.addEventListener('pointermove', e => { if (y === null) return; const d = Math.round((y - e.clientY) / 9); if (!d && !moved) return; moved = true; state.ember.seqNotes[state.page * 16 + i] = { semi: Math.max(-12, Math.min(24, start + d)), vel: 0.82 }; drawNotes(); });
    c.addEventListener('pointerup', () => { const k = state.page * 16 + i; if (!moved) state.ember.seqNotes[k] = state.ember.seqNotes[k] ? null : { semi: 0, vel: 0.82 }; y = null; drawNotes(); scheduleSave(); });
    c.addEventListener('pointercancel', () => { y = null; });
    return c;
  });
  function drawNotes() {
    noteCells.forEach((c, i) => {
      const n = state.ember.seqNotes[state.page * 16 + i];
      c.textContent = n ? NN[((n.semi % 12) + 12) % 12] + (state.ember.octave + Math.floor(n.semi / 12)) : '·';
      c.classList.toggle('on', !!n);
    });
  }

  /* COL 2: 16 PADS + 64-STEP SEQUENCER */
  const padsGrid = document.getElementById('pads-grid');
  for (let i = 0; i < 16; i++) {
    const p = document.createElement('button');
    p.type = 'button'; p.className = `pad${i === 0 ? ' selected' : ''}`;
    p.innerHTML = `<span class="p-num">${i + 1}</span><span class="p-name">${PAD_NAMES[i]}</span>`;
    p.addEventListener('pointerdown', e => {
      e.preventDefault();
      state.selectedTrack = i;
      padEls.forEach((el, k) => el.classList.toggle('selected', k === i));
      renderStepStrip();
      renderInspector();
      const r = p.getBoundingClientRect();
      const vel = 0.45 + (1 - Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))) * 0.55;
      audio.triggerPad(i, vel);
      if (state.recording && state.playing) {
        const tr = state.rhythm.tracks[i]; tr.steps[tr.stepPos % tr.length] = vel;
        renderStepStrip(); scheduleSave();
      }
    });
    padsGrid.appendChild(p); padEls.push(p);
  }

  const stepStrip = document.getElementById('step-strip');
  for (let i = 0; i < 16; i++) {
    const cell = document.createElement('div');
    cell.className = 'step-cell';
    cell.innerHTML = `<span class="step-led"></span><button type="button" class="step-btn" aria-label="Step ${i + 1}"></button><span class="step-idx">${i + 1}</span>`;
    const sb = cell.querySelector('.step-btn'); let lp = null, long = false;
    const ratchet = () => { const tr = state.rhythm.tracks[state.selectedTrack], k = state.page * 16 + i; long = true; if (!tr.steps[k]) tr.steps[k] = 0.88; tr.rat[k] = ((tr.rat[k] || 1) % 4) + 1; renderStepStrip(); scheduleSave(); };
    sb.addEventListener('pointerdown', e => { long = false; if (e.button === 0) lp = setTimeout(ratchet, 500); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(n => sb.addEventListener(n, () => clearTimeout(lp)));
    sb.addEventListener('contextmenu', e => { e.preventDefault(); clearTimeout(lp); if (!long) ratchet(); });
    sb.addEventListener('click', () => {
      if (long) { long = false; return; }
      const tr = state.rhythm.tracks[state.selectedTrack];
      const k = state.page * 16 + i;
      tr.steps[k] = tr.steps[k] > 0 ? 0 : 0.88;
      renderStepStrip(); scheduleSave();
    });
    stepStrip.appendChild(cell); stepCells.push(cell);
  }

  const pageBtns = document.querySelectorAll('[data-page]');
  pageBtns.forEach(b => b.addEventListener('click', () => {
    state.page = Number(b.dataset.page);
    pageBtns.forEach(x => x.classList.toggle('coral', x === b));
    renderStepStrip();
  }));
  document.getElementById('btn-len-x2').addEventListener('click', () => {
    const t = state.rhythm.tracks[state.selectedTrack];
    if (t.length > 32) return showToast('Max 64 steps');
    for (let i = 0; i < t.length; i++) { t.steps[t.length + i] = t.steps[i]; t.rat[t.length + i] = t.rat[i] || 1; }
    t.length *= 2; renderStepStrip(); renderInspector(); scheduleSave(); showToast(`Track length → ${t.length}`);
  });

  function renderStepStrip() {
    drawNotes();
    const t = state.rhythm.tracks[state.selectedTrack];
    stepCells.forEach((cell, i) => {
      const k = state.page * 16 + i;
      cell.classList.toggle('active', t.steps[k] > 0);
      cell.classList.toggle('dim', k >= t.length);
      cell.dataset.nudge = !t.nudge[k] ? '' : t.nudge[k] > 0 ? '›' : '‹';
      cell.querySelector('.step-idx').textContent = (t.rat[k] > 1 && t.steps[k]) ? `×${t.rat[k]}` : k + 1;
    });
    document.getElementById('step-trk-lbl').textContent = `TRK ${t.id + 1} ${t.name} (${t.length})`;
  }
  function highlightPlayhead() {
    const at = (state.ember.step64 + 63) % 64;
    noteCells.forEach((c, i) => c.classList.toggle('head', state.playing && state.page * 16 + i === at));
    const t = state.rhythm.tracks[state.selectedTrack];
    const head = (t.stepPos - 1 + t.length) % t.length;
    stepCells.forEach((cell, i) => cell.classList.toggle('head', state.playing && state.page * 16 + i === head));
  }

  document.getElementById('btn-dice').addEventListener('click', () => {
    const t = state.rhythm.tracks[state.selectedTrack];
    for (let i = 0; i < t.length; i++) t.steps[i] = Math.random() < 0.34 ? 0.55 + Math.random() * 0.45 : 0;
    renderStepStrip(); scheduleSave();
  });
  document.getElementById('btn-clr').addEventListener('click', () => {
    state.rhythm.tracks[state.selectedTrack].steps.fill(0);
    renderStepStrip(); scheduleSave();
  });
  const fIn = document.getElementById('sample-file-input');
  const openWav = () => fIn.click();
  document.getElementById('btn-wav').addEventListener('click', openWav);
  document.getElementById('btn-wav-insp').addEventListener('click', openWav);
  fIn.addEventListener('change', async () => {
    const f = fIn.files[0]; if (!f) return; await audio.initAudio();
    try {
      const buf = await audio.getContext().decodeAudioData(await f.arrayBuffer());
      const t = state.rhythm.tracks[state.selectedTrack];
      t.sampleBuffer = buf; t.name = f.name.replace(/\.[^.]+$/, '').slice(0, 5).toUpperCase();
      padEls[state.selectedTrack].querySelector('.p-name').textContent = t.name;
      keepSample(t.id, t); renderStepStrip(); renderInspector(); showToast(`Loaded ${t.name}`);
    } catch (_) { showToast('WAV decode failed'); }
    fIn.value = '';
  });

  /* Pad samples survive reload (IndexedDB) */
  function sampleDB(mode, fn) {
    try {
      const o = indexedDB.open('trinity_samples', 1);
      o.onupgradeneeded = () => o.result.createObjectStore('pads');
      o.onsuccess = () => fn(o.result.transaction('pads', mode).objectStore('pads'));
    } catch (_) {}
  }
  function keepSample(i, t) {
    const b = t.sampleBuffer;
    sampleDB('readwrite', s => s.put({ name: t.name, sr: b.sampleRate, ch: Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c).slice()) }, i));
  }
  sampleDB('readonly', s => { s.openCursor().onsuccess = e => {
    const cur = e.target.result; if (!cur) return;
    const { name, sr, ch } = cur.value, t = state.rhythm.tracks[cur.key];
    const buf = new AudioBuffer({ numberOfChannels: ch.length, length: ch[0].length, sampleRate: sr });
    ch.forEach((d, c) => buf.copyToChannel(d, c));
    t.sampleBuffer = buf; t.name = name;
    padEls[cur.key].querySelector('.p-name').textContent = name;
    renderStepStrip(); renderInspector(); cur.continue();
  }; });

  stepStrip.addEventListener('click', e => {
    if (!window.TRINITY_APP?.nudge) return;
    const i = stepCells.indexOf(e.target.closest('.step-cell')); if (i < 0) return;
    e.stopPropagation();
    const t = state.rhythm.tracks[state.selectedTrack], k = state.page * 16 + i;
    t.nudge[k] = { 0: 0.15, 0.15: 0.3, 0.3: -0.15 }[t.nudge[k] || 0] || 0;
    renderStepStrip(); scheduleSave();
  }, true);

  /* COL 3: 4-CHANNEL MIXER */
  const mixerGrid = document.getElementById('mixer-grid');
  state.mixer.channels.forEach((ch, idx) => {
    const el = document.createElement('div');
    el.className = 'ch-strip';
    el.innerHTML = `
      <div class="ch-hdr">CH ${idx + 1}</div>
      <div class="ch-sub">${ch.name}</div>
      <div class="ch-top-body">
        <canvas class="ch-vu-canvas" id="ch-vu-${idx}" width="10" height="120"></canvas>
        <div class="ch-eqs" id="ch-eq-${idx}"></div>
      </div>
      <div class="ch-ms-row">
        <button type="button" class="ch-ms-btn cue">CUE</button>
        <button type="button" class="ch-ms-btn${ch.mute ? ' mute-on' : ''}" id="m-${idx}">MUTE</button>
        <button type="button" class="ch-ms-btn${ch.solo ? ' solo-on' : ''}" id="s-${idx}">SOLO</button>
      </div>
      <div class="vfader-box">
        <div class="vfader-scale left"><span>10</span><span>8</span><span>6</span><span>4</span><span>2</span><span>0</span></div>
        <div class="v-fader-track" id="vf-${idx}"><div class="v-fader-thumb"></div></div>
        <div class="vfader-scale right"><span>10</span><span>8</span><span>6</span><span>4</span><span>2</span><span>0</span></div>
      </div>`;
    mixerGrid.appendChild(el);
    const eqBox = el.querySelector(`#ch-eq-${idx}`);
    createEncoder(eqBox, { label: 'HI', size: 'xs', dark: true, value: ch.hi, defaultValue: 0.5, scaleLeft: '−∞', scaleRight: '+6', onChange: v => { ch.hi = v; audio.smoothParams(); scheduleSave(); } });
    createEncoder(eqBox, { label: 'MID', size: 'xs', dark: true, value: ch.mid, defaultValue: 0.5, scaleLeft: '−∞', scaleRight: '+6', onChange: v => { ch.mid = v; audio.smoothParams(); scheduleSave(); } });
    createEncoder(eqBox, { label: 'LOW', size: 'xs', dark: true, value: ch.low, defaultValue: 0.5, scaleLeft: '−∞', scaleRight: '+6', onChange: v => { ch.low = v; audio.smoothParams(); scheduleSave(); } });

    el.querySelector(`#m-${idx}`).addEventListener('click', e => { ch.mute = !ch.mute; e.currentTarget.classList.toggle('mute-on', ch.mute); audio.smoothParams(); scheduleSave(); });
    el.querySelector(`#s-${idx}`).addEventListener('click', e => { ch.solo = !ch.solo; e.currentTarget.classList.toggle('solo-on', ch.solo); audio.smoothParams(); scheduleSave(); });
    initVFader(el.querySelector(`#vf-${idx}`), ch.vol, v => { ch.vol = v; audio.smoothParams(); }, scheduleSave);
    el.querySelector('.cue').addEventListener('click', async e => { const b = e.currentTarget; await audio.initAudio(); audio.setCue(idx, b.classList.toggle('solo-on')); });
    chVuCanvases.push(el.querySelector(`#ch-vu-${idx}`));
  });
  initXFader(document.getElementById('xfader'), state.crossfader, v => { state.crossfader = v; audio.smoothParams(); }, scheduleSave);

  /* COL 4: BEAT FX + LUXURY GLASS PHOSPHOR VECTOR PAD */
  const xyzFrame = document.getElementById('xyz-frame');
  const xyzCanvas = document.getElementById('xyz-canvas');
  const xCtx = xyzCanvas.getContext('2d');
  let xyzDrag = false;
  const moveXYZ = (e, ripple = true) => {
    const r = xyzFrame.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const ny = 1 - Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    state.ember.cutoff = nx; state.ember.resonance = ny;
    encCutoff.setVal(nx, true); encReso.setVal(ny, true);
    oled.addVectorPoint(nx * xyzCanvas.width, (1 - ny) * xyzCanvas.height, ripple);
    audio.smoothParams();
  };
  xyzFrame.addEventListener('pointerdown', e => { xyzDrag = true; xyzFrame.setPointerCapture(e.pointerId); moveXYZ(e, true); });
  xyzFrame.addEventListener('pointermove', e => { if (xyzDrag) moveXYZ(e, false); });
  xyzFrame.addEventListener('pointerup', () => { xyzDrag = false; scheduleSave(); });

  const encTempo = createEncoder(document.getElementById('fx-tempo-slot'), {
    label: 'TEMPO', size: 'sm', dark: true, coralRing: true, min: 60, max: 200, value: state.bpm, defaultValue: 120,
    onChange: v => { state.bpm = v; updateReadouts(); audio.smoothParams(); scheduleSave(); }
  });
  createEncoder(document.getElementById('fx-depth-slot'), {
    label: 'DEPTH', size: 'sm', dark: true, value: state.mixer.beatFxDepth, defaultValue: 0.36,
    onChange: v => { state.mixer.beatFxDepth = v; audio.smoothParams(); scheduleSave(); }
  });

  document.querySelectorAll('[data-cfx]').forEach(b => {
    b.classList.toggle('coral', b.dataset.cfx === state.mixer.colorFxMode);
    b.addEventListener('click', () => {
      state.mixer.colorFxMode = b.dataset.cfx;
      document.querySelectorAll('[data-cfx]').forEach(x => x.classList.toggle('coral', x === b));
      audio.smoothParams(); scheduleSave();
    });
  });
  ['low', 'mid', 'hi'].forEach(band => {
    const b = document.getElementById(`band-${band}`);
    b.classList.toggle('coral', state.mixer.beatFxBands[band]);
    b.addEventListener('click', () => {
      state.mixer.beatFxBands[band] = !state.mixer.beatFxBands[band];
      b.classList.toggle('coral', state.mixer.beatFxBands[band]);
      audio.smoothParams(); scheduleSave();
    });
  });
  document.querySelectorAll('[data-bfx]').forEach(b => {
    b.classList.toggle('coral', b.dataset.bfx === state.mixer.beatFxMode);
    b.addEventListener('click', () => {
      state.mixer.beatFxMode = b.dataset.bfx;
      document.querySelectorAll('[data-bfx]').forEach(x => x.classList.toggle('coral', x === b));
      audio.smoothParams(); scheduleSave();
    });
  });
  const fxOnBtn = document.getElementById('btn-fx-on');
  fxOnBtn.classList.toggle('coral', state.mixer.beatFxOn);
  fxOnBtn.addEventListener('click', () => {
    state.mixer.beatFxOn = !state.mixer.beatFxOn;
    fxOnBtn.classList.toggle('coral', state.mixer.beatFxOn);
    fxOnBtn.textContent = state.mixer.beatFxOn ? 'FX ON' : 'FX OFF';
    audio.smoothParams(); scheduleSave();
  });
  document.getElementById('btn-warp-save').addEventListener('click', () => {
    state.timeWarpSnap = { tracks: state.rhythm.tracks.map(t => ({ len: t.length, div: t.div, steps: t.steps.slice() })), emberNotes: state.ember.seqNotes.map(n => n ? { ...n } : null) };
    showToast('Warp snapshot saved');
  });
  document.getElementById('btn-warp-rev').addEventListener('click', () => {
    if (!state.timeWarpSnap) return showToast('Save Warp first');
    state.rhythm.tracks.forEach((t, i) => {
      t.length = state.timeWarpSnap.tracks[i].len;
      t.div = state.timeWarpSnap.tracks[i].div;
      t.steps = state.timeWarpSnap.tracks[i].steps.slice();
    });
    state.ember.seqNotes = state.timeWarpSnap.emberNotes.map(n => n ? { ...n } : null);
    renderStepStrip(); renderInspector(); scheduleSave(); showToast('Warp reverted');
  });

  /* P0.8 SELECTED-TRACK INSPECTOR STRIP (TS-01) */
  const inspKnobsEl = document.getElementById('insp-knobs');
  function renderInspector() {
    const tr = state.rhythm.tracks[state.selectedTrack];
    document.getElementById('insp-ctx-lbl').textContent = `TRK ${tr.id + 1} • ${tr.name}`;
    document.getElementById('btn-chip-len').innerHTML = `<span>LEN</span>${tr.length}`;
    document.getElementById('btn-chip-div').innerHTML = `<span>DIV</span>${DIV_LABELS[tr.div] || '1/16'}`;

    document.querySelectorAll('[data-imode]').forEach(b => b.classList.toggle('active', b.dataset.imode === state.inspectorMode));
    inspKnobsEl.innerHTML = '';

    let defs = [];
    if (state.inspectorMode === 'TRACK') {
      defs = [
        { label: 'PITCH', val: tr.pitch, def: 0.5, set: v => tr.pitch = v },
        { label: 'DECAY', val: tr.decay, def: 0.55, set: v => tr.decay = v },
        { label: 'FILTER', val: tr.filter, def: 0.85, set: v => tr.filter = v },
        { label: 'DRIVE', val: tr.drive, def: 0.15, set: v => tr.drive = v },
        { label: 'SEND', val: tr.send, def: 0.24, set: v => tr.send = v }
      ];
    } else if (state.inspectorMode === 'EMBER') {
      defs = [
        { label: 'OSC 2', val: state.ember.osc2Level, def: 0.45, set: v => state.ember.osc2Level = v },
        { label: 'SUB', val: state.ember.subLevel, def: 0.22, set: v => state.ember.subLevel = v },
        { label: 'ATK', val: state.ember.attack, def: 0.08, set: v => state.ember.attack = v },
        { label: 'REL', val: state.ember.release, def: 0.28, set: v => state.ember.release = v },
        { label: 'LFO', val: state.ember.lfoAmt, def: 0.14, set: v => state.ember.lfoAmt = v },
        { label: 'GLIDE', val: state.ember.glide || 0, def: 0, set: v => state.ember.glide = v }
      ];
    } else {
      defs = [
        { label: 'LEN', val: (tr.length - 1) / 63, def: 15 / 63, set: v => { tr.length = Math.max(1, Math.min(64, Math.round(1 + v * 63))); renderStepStrip(); document.getElementById('btn-chip-len').innerHTML = `<span>LEN</span>${tr.length}`; } },
        { label: 'DIV', val: DIV_OPTIONS.indexOf(tr.div) / 3, def: 0, set: v => { tr.div = DIV_OPTIONS[Math.round(v * 3)] || 1; document.getElementById('btn-chip-div').innerHTML = `<span>DIV</span>${DIV_LABELS[tr.div]}`; } },
        { label: 'PROB', val: tr.prob, def: 1.0, set: v => tr.prob = v },
        { label: 'INTERP', val: tr.interp, def: 0.0, set: v => tr.interp = v },
        { label: 'HARM', val: tr.harm, def: 0.0, set: v => tr.harm = v }
      ];
    }
    defs.forEach(d => {
      createEncoder(inspKnobsEl, {
        label: d.label, size: 'xs', dark: true, value: d.val, defaultValue: d.def,
        onChange: v => { d.set(v); audio.smoothParams(); scheduleSave(); }
      });
    });
  }

  document.querySelectorAll('[data-imode]').forEach(b => b.addEventListener('click', () => {
    state.inspectorMode = b.dataset.imode;
    renderInspector();
  }));
  document.getElementById('btn-chip-len').addEventListener('click', () => {
    const tr = state.rhythm.tracks[state.selectedTrack];
    const opts = [4, 8, 12, 16, 32, 64];
    tr.length = opts[(opts.indexOf(tr.length) + 1) % opts.length] || 16;
    renderStepStrip(); renderInspector(); scheduleSave();
  });
  document.getElementById('btn-chip-div').addEventListener('click', () => {
    const tr = state.rhythm.tracks[state.selectedTrack];
    tr.div = DIV_OPTIONS[(DIV_OPTIONS.indexOf(tr.div) + 1) % DIV_OPTIONS.length];
    renderInspector(); scheduleSave(); showToast(`DIV → ${DIV_LABELS[tr.div]}`);
  });

  createEncoder(document.getElementById('insp-swing-slot'), {
    label: 'SWING', size: 'xs', dark: true, value: state.swing * 2, defaultValue: 0.28,
    onChange: v => { state.swing = v * 0.5; scheduleSave(); }
  });

  // Spring-return Groove Bend slider
  const grooveEl = document.getElementById('groove-bend');
  grooveEl.addEventListener('input', () => { state.grooveBend = parseFloat(grooveEl.value); });
  const releaseGroove = () => { state.grooveBend = 0.5; grooveEl.value = 0.5; };
  grooveEl.addEventListener('pointerup', releaseGroove);
  grooveEl.addEventListener('pointercancel', releaseGroove);

  // Live Mic Recording button
  const micBtn = document.getElementById('btn-mic-rec');
  micBtn.addEventListener('click', async () => {
    if (state.micRecording) {
      await audio.toggleMicSample();
      return;
    }
    micBtn.classList.add('recording');
    micBtn.textContent = '■ STOP';
    showToast('Recording Mic…');
    await audio.toggleMicSample((buf, err) => {
      micBtn.classList.remove('recording');
      micBtn.textContent = '● MIC REC';
      if (err) return showToast(err);
      if (buf) {
        const t = state.rhythm.tracks[state.selectedTrack];
        t.sampleBuffer = buf; t.name = 'MIC';
        padEls[state.selectedTrack].querySelector('.p-name').textContent = 'MIC';
        keepSample(t.id, t); renderStepStrip(); renderInspector(); showToast(`Mic saved → TRK ${t.id + 1}`);
      }
    });
  });

  // Scene 1-8 Bank
  const sceneGrid = document.getElementById('scene-grid');
  for (let i = 0; i < 8; i++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `scene-btn${i === state.sceneIndex ? ' active' : ''}`;
    b.textContent = i + 1;
    b.title = state.sceneNames[i];
    let hold = null, held = false;
    b.addEventListener('pointerdown', () => { held = false; hold = setTimeout(() => {
      held = true;
      userScenes[i] = { tracks: state.rhythm.tracks.map(t => ({ len: t.length, div: t.div, steps: t.steps.slice(), rat: { ...t.rat }, nudge: { ...t.nudge } })), emberNotes: state.ember.seqNotes.slice() };
      try { localStorage.setItem('trinity_user_scenes', JSON.stringify(userScenes)); showToast(`Stored → Scene ${i + 1}`); } catch (_) { showToast('Store failed'); }
    }, 700); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(n => b.addEventListener(n, () => clearTimeout(hold)));
    b.addEventListener('click', () => {
      if (held) return;
      if (!state.playing) return applyScene(i);
      pending = i; sceneBtns.forEach((x, k) => x.classList.toggle('queued', k === i));
    });
    sceneGrid.appendChild(b);
    sceneBtns.push(b);
  }

  // Master Vol knob
  createEncoder(document.getElementById('insp-master-slot'), {
    label: 'MASTER', size: 'xs', dark: true, coralRing: true, value: state.masterVol, defaultValue: 0.82,
    onChange: v => { state.masterVol = v; audio.smoothParams(); scheduleSave(); }
  });

  // Web MIDI auto-connect
  audio.initMIDI((note, vel) => {
    pulseDot('midi-dot');
    if (note >= 36 && note < 52) audio.triggerPad(note - 36, vel);
    else audio.triggerEmberNote(note, vel);
  });

  /* 25-Key Bottom Drawer */
  const keys25 = document.getElementById('keys-25');
  const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  for (let i = 0; i < 25; i++) {
    const nm = NOTES[i % 12];
    const k = document.createElement('button');
    k.type = 'button'; k.className = `synth-key${nm.includes('#') ? ' black' : ''}`;
    k.textContent = i % 12 === 0 ? `C${state.ember.octave + i / 12}` : nm.replace('#', '');
    k.addEventListener('pointerdown', e => { e.preventDefault(); k.classList.add('pressed'); k.note = state.ember.octave * 12 + 12 + i; if (state.ember.arp) audio.initAudio().then(() => { if (k.classList.contains('pressed')) arpHold(k.note, true); }); else audio.triggerEmberNote(k.note, 0.85); });
    const rel = () => { k.classList.remove('pressed'); arpHold(k.note, false); };
    k.addEventListener('pointercancel', rel);
    k.addEventListener('pointerup', rel); k.addEventListener('pointerleave', rel);
    keys25.appendChild(k);
  }
  const labelKeys = () => [...keys25.children].forEach((k, i) => { if (i % 12 === 0) k.textContent = `C${state.ember.octave + i / 12}`; });

  /* Transport + Polyrhythmic Scheduler */
  let timer = null, nextStepTime = 0, taps = [];
  let rollLen = 0, rollFrom = null, rollTick = 0, clockOn = false, arpI = 0, arpTimer = null;
  const held = new Set();
  function startTransport() {
    audio.initAudio().then(() => {
      if (state.playing) return;
      state.playing = true; nextStepTime = audio.getContext() ? audio.getContext().currentTime + 0.04 : 0;
      document.getElementById('btn-play').classList.add('play-on');
      if (timer) clearInterval(timer);
      if (clockOn) audio.midiSend(0xFA, nextStepTime);
      timer = setInterval(schedulerTick, 18);
    });
  }
  function pauseTransport() {
    if (clockOn && state.playing) audio.midiSend(0xFC);
    state.playing = false; if (timer) { clearInterval(timer); timer = null; }
    document.getElementById('btn-play').classList.remove('play-on');
  }
  function stopTransport() {
    pauseTransport(); state.recording = false; document.getElementById('btn-rec').classList.remove('rec-on');
    state.globalTick = 0; state.ember.step64 = 0; state.rhythm.tracks.forEach(t => { t.stepPos = 0; t.tickCount = 0; });
    renderStepStrip();
  }
  /* ARP: cycles the held keys (plus an octave up), with or without SEQ */
  function arpStep(time) {
    const notes = [...held].sort((a, b) => a - b), all = notes.concat(notes.map(n => n + 12));
    audio.triggerEmberNote(all[arpI++ % all.length], 0.85, time, 0.1);
  }
  function arpHold(note, on) {
    if (!on) { held.delete(note); if (!held.size) { clearTimeout(arpTimer); arpTimer = null; arpI = 0; } return; }
    held.add(note);
    const run = () => { if (!held.size) return (arpTimer = null); if (!state.playing) arpStep(null); arpTimer = setTimeout(run, 15000 / state.bpm); };
    if (!arpTimer) run();
  }

  function schedulerTick() {
    const ctx = audio.getContext(); if (!state.playing || !ctx) return;
    const t0 = performance.now();
    if (nextStepTime < ctx.currentTime - 0.05) nextStepTime = ctx.currentTime + 0.02;
    while (nextStepTime < ctx.currentTime + 0.09) {
      if (pending !== null && state.globalTick % 16 === 0) { applyScene(pending); pending = null; sceneBtns.forEach(x => x.classList.remove('queued')); }
      state.rhythm.tracks.forEach((tr, idx) => {
        if (tr.tickCount % tr.div === 0) {
          const pos = tr.stepPos % tr.length;
          let rp = pos, rr = 0;
          if (rollLen) { rp = (rollFrom[idx] + (rollTick % rollLen)) % tr.length; }
          let vel = tr.steps[rp]; rr = tr.rat[rp] || 1;
          if (vel > 0 && Math.random() <= tr.prob) {
            if (tr.interp > 0) vel = Math.max(0.2, Math.min(1, vel + (Math.random() * 2 - 1) * tr.interp * 0.35));
            for (let r = 0; r < rr; r++) audio.triggerPad(idx, vel, nextStepTime + (tr.nudge[rp] || 0) * (60 / state.bpm / 4) + r * (60 / state.bpm / 4) * tr.div / rr);
          }
          tr.stepPos = (pos + 1) % tr.length;
        }
        tr.tickCount++;
      });
      if (rollLen) rollTick++;
      if (clockOn) for (let c = 0; c < 6; c++) audio.midiSend(0xF8, nextStepTime + c * (60 / state.bpm / 24));
      if (state.ember.arp && held.size) arpStep(nextStepTime);
      else if (state.ember.seqEnabled) {
        const n = state.ember.seqNotes[state.ember.step64 % 64];
        if (n) {
          const midi = state.ember.octave * 12 + 12 + n.semi;
          const harm = state.rhythm.tracks[state.selectedTrack].harm;
          audio.triggerEmberNote(midi, n.vel, nextStepTime, 0.22);
          
          if (harm > 0.25) audio.triggerEmberNote(midi + 7, n.vel * 0.5 * harm, nextStepTime, 0.18);
          if (harm > 0.65) audio.triggerEmberNote(midi + 12, n.vel * 0.42 * harm, nextStepTime, 0.18);
        }
        state.ember.step64 = (state.ember.step64 + 1) % 64;
      }
      const dMs = Math.max(0, (nextStepTime - ctx.currentTime) * 1000);
      setTimeout(() => { highlightPlayhead(); updateReadouts(); }, dMs);
      const grooveMul = 1 + (state.grooveBend - 0.5) * 0.65; // live Groove Bend!
      const base = (60 / state.bpm / 4) * grooveMul;
      nextStepTime += Math.max(0.03, base + (state.globalTick % 2 === 0 ? 1 : -1) * base * state.swing * 0.4);
      state.globalTick++;
    }
    state.cpuLoad = state.cpuLoad * 0.85 + Math.min(98, 1.5 + (performance.now() - t0) * 4) * 0.15;
  }

  document.getElementById('btn-play').addEventListener('click', () => state.playing ? pauseTransport() : startTransport());
  document.getElementById('btn-stop').addEventListener('click', stopTransport);
  document.getElementById('btn-rec').addEventListener('click', e => { state.recording = !state.recording; e.currentTarget.classList.toggle('rec-on', state.recording); });
  document.getElementById('btn-tap').addEventListener('pointerdown', () => {
    const now = performance.now();
    if (taps.length && now - taps[taps.length - 1] > 2000) taps = [];
    taps.push(now); taps = taps.slice(-5);
    if (taps.length > 1) encTempo.setVal(Math.max(60, Math.min(200, 60000 * (taps.length - 1) / (now - taps[0]))));
  });

  window.addEventListener('keydown', e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.tagName === 'INPUT') return;
    if (e.code === 'Space') { e.preventDefault(); state.playing ? pauseTransport() : startTransport(); }
    const pk = { KeyZ: 0, KeyX: 1, KeyC: 2, KeyV: 3, KeyA: 4, KeyS: 5, KeyD: 6, KeyF: 7, KeyQ: 8, KeyW: 9, KeyE: 10, KeyR: 11 }[e.code];
    if (pk !== undefined) {
      state.selectedTrack = pk;
      padEls.forEach((el, k) => el.classList.toggle('selected', k === pk));
      renderStepStrip(); renderInspector(); audio.triggerPad(pk, 0.88);
    }
  });

  function updateReadouts() {
    document.getElementById('bpm-oled').innerHTML = `${state.bpm.toFixed(1)}<small>BPM</small>`;
    
  }

  /* Preserved 60fps Renderer Names */
  const emberOled = document.getElementById('ember-oled'), eCtx = emberOled.getContext('2d');
  const vuCanvas = document.getElementById('vu-meter'), vCtx = vuCanvas.getContext('2d');

  function renderMainOLED() { oled.renderMainOLED(xCtx, xyzCanvas.width, xyzCanvas.height, state, audio); }
  function renderEmberOLED() { oled.renderEmberOLED(eCtx, emberOled.width, emberOled.height, state); }
  function renderVUMeter() { oled.renderVUMeter(vCtx, vuCanvas.width, vuCanvas.height, state, audio); oled.renderChannelVUs(chVuCanvases, state, audio); }
  function animationLoop() { renderMainOLED(); renderEmberOLED(); renderVUMeter(); requestAnimationFrame(animationLoop); }

  renderStepStrip(); renderInspector(); updateReadouts();
  const tool = (parent, text, cls = 'rail-btn') => { const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = text; parent.appendChild(b); return b; };
  const lenBtn = document.getElementById('btn-len-x2'), rollBox = document.createElement('span'); rollBox.className = 'roll-box'; lenBtn.before(rollBox);
  [['ROLL 1/4', 4], ['1/8', 2], ['1/16', 1]].forEach(([n, len]) => {
    const b = tool(rollBox, n);
    b.addEventListener('pointerdown', e => { b.setPointerCapture(e.pointerId); rollFrom = state.rhythm.tracks.map(t => (t.stepPos - (t.stepPos % len) + t.length) % t.length); rollTick = 0; rollLen = len; b.classList.add('active'); if (!state.playing) startTransport(); });
    const off = () => { rollLen = 0; b.classList.remove('active'); };
    b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off);
  });
  const slice = tool(document.getElementById('btn-wav').parentElement, 'SLICE', document.getElementById('btn-wav').className);
  let armed = 0;
  slice.addEventListener('click', () => {
    const src = state.rhythm.tracks[state.selectedTrack].sampleBuffer;
    if (!src) return showToast('Load or record a sample on this pad first');
    if (Date.now() - armed > 3000) { armed = Date.now(); return showToast('Tap SLICE again: replaces all 16 pads'); }
    const size = Math.floor(src.length / 16);
    if (!size) return showToast('Sample too short');
    state.rhythm.tracks.forEach((t, i) => {
      const b = new AudioBuffer({ numberOfChannels: src.numberOfChannels, length: size, sampleRate: src.sampleRate });
      for (let c = 0; c < src.numberOfChannels; c++) b.copyToChannel(src.getChannelData(c).slice(i * size, (i + 1) * size), c);
      t.sampleBuffer = b; t.name = `SL ${i + 1}`; padEls[i].querySelector('.p-name').textContent = t.name; keepSample(i, t);
    });
    armed = 0; renderStepStrip(); renderInspector(); showToast('Sliced into 16 pads');
  });
  const rail = document.getElementById('btn-rec-out').parentElement, pill = document.getElementById('audio-pill');
  const clk = tool(rail, 'MIDI CLK'), hp = tool(rail, 'CUE OUT'); pill.before(clk, hp);
  clk.addEventListener('click', () => {
    if (!clockOn && !audio.hasMidiOut()) return showToast('No MIDI output found');
    clockOn = !clockOn; clk.classList.toggle('active', clockOn);
    if (state.playing) audio.midiSend(clockOn ? 0xFA : 0xFC);
  });
  hp.addEventListener('click', async () => { try { showToast(`Headphones: ${await audio.pickCueDevice()}`); hp.classList.add('active'); } catch (e) { showToast(e.message); } });

  let take = null;
  document.getElementById('btn-rec-out').addEventListener('click', async e => {
    const b = e.currentTarget;
    if (take) { take.stop(); take = null; b.textContent = '● REC OUT'; b.classList.remove('active'); return; }
    await audio.initAudio();
    if (!window.MediaRecorder) return showToast('Recording not supported');
    const dest = audio.getContext().createMediaStreamDestination(), chunks = [];
    audio.getMaster().connect(dest);
    const rec = take = new MediaRecorder(dest.stream);
    rec.ondataavailable = ev => chunks.push(ev.data);
    rec.onstop = () => {
      audio.getMaster().disconnect(dest);
      const a = document.createElement('a'), type = rec.mimeType;
      a.href = URL.createObjectURL(new Blob(chunks, { type }));
      a.download = `trinity-take.${type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm'}`; a.click();
    };
    rec.start(); b.textContent = '■ SAVE TAKE'; b.classList.add('active');
  });
  document.getElementById('btn-arp').classList.toggle('coral', state.ember.arp);
  document.getElementById('btn-seq').classList.toggle('coral', state.ember.seqEnabled);
  fxOnBtn.textContent = state.mixer.beatFxOn ? 'FX ON' : 'FX OFF';
  pageBtns.forEach(x => x.classList.toggle('coral', Number(x.dataset.page) === state.page));
  window.TRINITY_APP = { nudge: false, toast: showToast, setSample(i, buf, name) {
    const t = state.rhythm.tracks[i]; t.sampleBuffer = buf; t.name = name;
    padEls[i].querySelector('.p-name').textContent = name; keepSample(i, t); renderStepStrip(); renderInspector();
  } };
  requestAnimationFrame(animationLoop);
})();
