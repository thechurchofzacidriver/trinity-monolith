/* STUDIO: free looper, live mic, flanger, phaser, dark reverb, drum smash, sustain, vocal pitch/speed, manual chop */
(() => {
  'use strict';
  const A = window.TRINITY_AUDIO, app = window.TRINITY_APP, { state: S, scheduleSave } = window.TRINITY_STATE, { createEncoder } = window.TRINITY_TACTILE;
  const cfg = { flange: 0, phase: 0, dark: 0, smash: 0, pitch: .5, speed: .5 };
  let n = null, booting = null;
  const makeLooper = (AudioWorkletProcessor, sampleRate) => class extends AudioWorkletProcessor {
    constructor() { super(); this.b = [0, 1].map(() => new Float32Array(sampleRate * 60)); this.mode = 'idle'; this.pos = 0; this.len = 0;
      this.port.onmessage = e => { const m = e.data; if (m === 'rec') { this.pos = 0; this.len = 0; } if ((m === 'play') && this.mode === 'rec') this.close(); if (m === 'clear') this.len = 0; this.mode = m === 'clear' ? 'idle' : m; }; }
    close() { this.len = this.pos; this.pos = 0; const f = Math.min(240, this.len >> 1); for (const b of this.b) for (let i = 0; i < f; i++) { b[i] *= i / f; b[this.len - 1 - i] *= i / f; } }
    process(inp, out) {
      const x = inp[0], y = out[0];
      for (let i = 0; i < y[0].length; i++) {
        if (this.mode === 'rec') { for (let c = 0; c < 2; c++) this.b[c][this.pos] = (x[c] || x[0])?.[i] || 0;
          if (++this.pos >= this.b[0].length) { this.close(); this.mode = 'play'; this.port.postMessage('full'); } }
        else if (this.len && this.mode !== 'idle') { for (let c = 0; c < 2; c++) { y[c][i] = this.b[c][this.pos] * .9; if (this.mode === 'dub') this.b[c][this.pos] = this.b[c][this.pos] * .93 + ((x[c] || x[0])?.[i] || 0); }
          this.pos = (this.pos + 1) % this.len; }
      }
      return true;
    }
  };
  const LOOPER = `registerProcessor('trinity-looper', (${makeLooper})(AudioWorkletProcessor, sampleRate));`;
  async function build() {
    await A.initAudio();
    return booting || (booting = (async () => {
      const c = A.getContext(), { glue, limiter } = A.getBus(), ch = A.getChannels();
      const gain = (v, to) => { const g = c.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
      const lfo = (hz, amt, target) => { const o = c.createOscillator(), g = gain(amt); o.frequency.value = hz; o.connect(g); g.connect(target); o.start(); };
      // flanger and phaser run in parallel with the dry master
      const flange = gain(0, limiter), d = c.createDelay(.05), ffb = gain(.6); d.delayTime.value = .0035;
      glue.connect(d); d.connect(flange); d.connect(ffb); ffb.connect(d); lfo(.22, .0028, d.delayTime);
      const phase = gain(0, limiter); let last = glue;
      for (let i = 0; i < 4; i++) { const ap = c.createBiquadFilter(); ap.type = 'allpass'; ap.frequency.value = 900; ap.Q.value = .7; lfo(.35, 700, ap.frequency); last.connect(ap); last = ap; }
      last.connect(phase);
      // long dark reverb
      const dark = gain(0), rv = c.createConvolver(), lp = c.createBiquadFilter(), ir = c.createBuffer(2, c.sampleRate * 5, c.sampleRate);
      for (let k = 0; k < 2; k++) { const x = ir.getChannelData(k); for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / x.length, 3); }
      rv.buffer = ir; lp.type = 'lowpass'; lp.frequency.value = 1400; ch.forEach(x => x.fader.connect(dark)); dark.connect(rv); rv.connect(lp); lp.connect(glue);
      // parallel tape smash on the drum channels
      const smash = gain(0, glue), comp = c.createDynamicsCompressor(), sat = c.createWaveShaper();
      comp.threshold.value = -36; comp.ratio.value = 12; comp.attack.value = .003; comp.release.value = .09;
      sat.curve = Float32Array.from({ length: 512 }, (_, i) => Math.tanh((i / 255.5 - 1) * 2.5));
      ch[0].fader.connect(comp); ch[1].fader.connect(comp); comp.connect(sat); sat.connect(smash);
      let loop;
      try {
        const url = URL.createObjectURL(new Blob([LOOPER], { type: 'application/javascript' }));
        await c.audioWorklet.addModule(url).catch(() => c.audioWorklet.addModule('data:application/javascript;charset=utf-8,' + encodeURIComponent(LOOPER)));
        loop = new AudioWorkletNode(c, 'trinity-looper', { outputChannelCount: [2] });
      } catch (_) { loop = window.TRINITY_HOST(c, makeLooper(window.TRINITY_BASE, c.sampleRate), 2); }
      glue.connect(loop); loop.connect(limiter);
      return (n = { c, flange, phase, dark, smash, loop });
    })());
  }
  const apply = () => { if (!n) return; const t = n.c.currentTime; ['flange', 'phase', 'dark', 'smash'].forEach(k => n[k].gain.setTargetAtTime(cfg[k] * (k === 'smash' ? .7 : .9), t, .04)); };

  const panel = document.createElement('div'); panel.className = 'lab'; panel.hidden = true; document.body.appendChild(panel);
  const btn = (parent, text, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'rail-btn'; b.textContent = text; b.onclick = () => fn(b); parent.appendChild(b); return b; };
  const rail = document.getElementById('btn-rec-out').parentElement;
  const open = btn(rail, 'STUDIO', async b => {
    panel.hidden = !panel.hidden; b.classList.toggle('active', !panel.hidden);
    const other = document.querySelector('.lab:not([hidden])');
    if (!panel.hidden && other && other !== panel) [...rail.children].find(x => x.textContent === 'LAB')?.click();
    draw();
    if (!panel.hidden) build().then(apply).catch(e => app.toast(`Audio setup failed: ${e.message}`));
  });
  rail.prepend(open);
  const knobs = document.createElement('div'); knobs.className = 'lab-knobs'; panel.appendChild(knobs);
  const knob = (label, value, fn) => createEncoder(knobs, { label, size: 'sm', dark: true, value, onChange: fn });
  [['FLANGER', 'flange'], ['PHASER', 'phase'], ['DARK VERB', 'dark'], ['SMASH', 'smash']].forEach(([l, k]) => knob(l, cfg[k], v => { cfg[k] = v; apply(); }));
  knob('SUSTAIN', S.ember.sustain || 0, v => { S.ember.sustain = v; A.smoothParams(); scheduleSave(); });

  // Looper + live mic
  const r1 = document.createElement('div'); r1.className = 'lab-row'; panel.appendChild(r1);
  let mode = 'idle';
  const label = { idle: 'LOOP ● REC', rec: 'LOOP ▶ CLOSE', play: 'OVERDUB', dub: 'STOP DUB' };
  const set = m => { mode = m; loopBtn.textContent = label[m]; loopBtn.classList.toggle('active', m !== 'idle'); };
  const loopBtn = btn(r1, label.idle, async () => {
    await build(); if (!n.loop) return app.toast('Looper needs AudioWorklet');
    n.loop.port.onmessage = () => set('play');
    const next = { idle: 'rec', rec: 'play', play: 'dub', dub: 'play' }[mode]; n.loop.port.postMessage(next); set(next);
  });
  btn(r1, 'CLEAR LOOP', () => { n?.loop?.port.postMessage('clear'); set('idle'); });
  let mic = null;
  btn(r1, 'LIVE MIC → CH4', async b => {
    if (mic) { mic.src.disconnect(); mic.stream.getTracks().forEach(t => t.stop()); mic = null; b.classList.remove('active'); return; }
    try {
      await build();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      mic = { stream, src: n.c.createMediaStreamSource(stream) }; mic.src.connect(A.getChannels()[3].input);
      b.classList.add('active'); app.toast('Mic is live: use headphones to avoid feedback');
    } catch (_) { app.toast('Mic unavailable'); }
  });

  // Vocal pitch/speed (granular) and manual chop on the waveform
  knob('PITCH', .5, v => cfg.pitch = v); knob('SPEED', .5, v => cfg.speed = v);
  const cv = document.createElement('canvas'); cv.className = 'chop'; cv.width = 520; cv.height = 80; panel.appendChild(cv);
  const g = cv.getContext('2d'); let a = 0, z = 1, drag = false, target = null;
  const current = () => S.rhythm.tracks[S.selectedTrack].sampleBuffer;
  function draw() {
    g.clearRect(0, 0, 520, 80); const buf = current(); g.fillStyle = '#fbf0d8';
    if (!buf) { g.font = '13px monospace'; g.fillText('Select a pad with a sample (WAV / MIC / RESAMPLE)', 60, 44); return; }
    const d = buf.getChannelData(0), step = Math.max(1, Math.floor(d.length / 520));
    g.fillStyle = 'rgba(232,111,81,.35)'; g.fillRect(a * 520, 0, (z - a) * 520, 80); g.fillStyle = '#fbf0d8';
    for (let x = 0; x < 520; x++) { let p = 0; for (let i = x * step; i < (x + 1) * step && i < d.length; i += 4) p = Math.max(p, Math.abs(d[i])); g.fillRect(x, 40 - p * 38, 1, Math.max(1, p * 76)); }
  }
  const at = e => { const r = cv.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
  let anchor = 0;
  cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); drag = true; anchor = a = z = at(e); draw(); };
  cv.onpointermove = e => { if (!drag) return; const x = at(e); a = Math.min(anchor, x); z = Math.max(anchor, x); draw(); };
  cv.onpointerup = () => { drag = false; if (z - a < .005) { a = 0; z = 1; } draw(); };
  document.getElementById('pads-grid').addEventListener('pointerdown', () => setTimeout(() => { a = 0; z = 1; target = null; if (!panel.hidden) draw(); }));
  const r2 = document.createElement('div'); r2.className = 'lab-row'; panel.appendChild(r2);
  btn(r2, 'CUT → NEXT PAD', () => {
    const src = current(); if (!src) return app.toast('No sample on this pad');
    const from = Math.floor(a * src.length), len = Math.floor((z - a) * src.length); if (len < 64) return app.toast('Selection too short');
    target = ((target ?? S.selectedTrack) + 1) % 16;
    if (target === S.selectedTrack) target = (target + 1) % 16;
    const out = new AudioBuffer({ numberOfChannels: src.numberOfChannels, length: len, sampleRate: src.sampleRate });
    for (let c = 0; c < src.numberOfChannels; c++) out.copyToChannel(src.getChannelData(c).slice(from, from + len), c);
    app.setSample(target, out, `CUT${target + 1}`); app.toast(`Cut → pad ${target + 1}`);
  });
  const originals = new Map();
  btn(r2, 'APPLY PITCH / SPEED', () => {
    const i = S.selectedTrack, cur = current(); if (!cur) return app.toast('No sample on this pad');
    let o = originals.get(i); if (!o || o.out !== cur) o = { src: cur };
    const src = o.src, ratio = Math.pow(2, (cfg.pitch - .5) * 2), speed = Math.pow(2, (cfg.speed - .5) * 2);
    const size = Math.floor(src.sampleRate * .06), hop = size >> 1, len = Math.max(size, Math.floor(src.length / speed));
    const out = new AudioBuffer({ numberOfChannels: src.numberOfChannels, length: len, sampleRate: src.sampleRate });
    for (let c = 0; c < src.numberOfChannels; c++) {
      const x = src.getChannelData(c), y = out.getChannelData(c);
      for (let p = 0; p < len; p += hop) for (let k = 0; k < size && p + k < len; k++) {
        const r = p * speed + k * ratio, j = Math.floor(r); if (j + 1 >= x.length) break;
        y[p + k] += (x[j] + (x[j + 1] - x[j]) * (r - j)) * (.5 - .5 * Math.cos(2 * Math.PI * k / size));
      }
    }
    originals.set(i, { src, out }); app.setSample(i, out, S.rhythm.tracks[i].name); draw(); app.toast('Pitch / speed applied');
  });
})();
