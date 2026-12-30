/* LAB: tape echo, lo-fi, atmos, shadow notes, humanize/nudge, resample, MIDI note out */
(() => {
  'use strict';
  const A = window.TRINITY_AUDIO, app = window.TRINITY_APP, { state: S } = window.TRINITY_STATE, { createEncoder } = window.TRINITY_TACTILE;
  const KEY = 'trinity_lab', cfg = { echo: 0, fb: .45, wow: .3, lofi: 0, atmos: 0, human: 0, rain: false, shadow: false, midi: false };
  try { Object.assign(cfg, JSON.parse(localStorage.getItem(KEY))); } catch (_) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (_) {} };
  let n = null;

  function build() {
    if (n || !A.isReady()) return n;
    const c = A.getContext(), { glue, limiter } = A.getBus();
    const gain = v => { const g = c.createGain(); g.gain.value = v; return g; };
    const filt = (type, f) => { const x = c.createBiquadFilter(); x.type = type; x.frequency.value = f; return x; };
    // tape echo: feedback loop with darkening, saturation and speed wobble
    const send = gain(0), delay = c.createDelay(2), fb = gain(0), lp = filt('lowpass', 2600), hp = filt('highpass', 180), sat = c.createWaveShaper();
    sat.curve = Float32Array.from({ length: 512 }, (_, i) => Math.tanh((i / 255.5 - 1) * 1.5) / 1.5);
    A.getChannels().forEach(ch => ch.fader.connect(send));
    send.connect(delay); delay.connect(lp); lp.connect(hp); hp.connect(sat); sat.connect(fb); fb.connect(delay); sat.connect(glue);
    const lfo = c.createOscillator(), depth = gain(0); lfo.frequency.value = .7; lfo.connect(depth); depth.connect(delay.delayTime); lfo.start();
    // lo-fi master insert
    const crush = c.createWaveShaper(), dull = filt('lowpass', 20000);
    glue.disconnect(limiter); glue.connect(crush); crush.connect(dull); dull.connect(limiter);
    // atmos loop
    const atm = gain(0); atm.connect(glue);
    n = { c, send, delay, fb, depth, crush, dull, atm, src: null };
    bed(); apply(); return n;
  }
  function bed() {
    const { c, atm } = n, len = c.sampleRate * 6, buf = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch); let low = 0, pop = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1; low += (w - low) * (cfg.rain ? .25 : .02);
        if (Math.random() < (cfg.rain ? .0015 : .00012)) pop = w * (cfg.rain ? .5 : .9);
        pop *= .92; d[i] = low * (cfg.rain ? .35 : .12) + pop;
      }
    }
    n.src?.stop(); n.src = c.createBufferSource(); n.src.buffer = buf; n.src.loop = true; n.src.connect(atm); n.src.start();
  }
  function apply() {
    save(); if (!build()) return;
    const t = n.c.currentTime, set = (p, v) => p.setTargetAtTime(v, t, .05);
    set(n.send.gain, cfg.echo); set(n.fb.gain, cfg.fb * 1.15); set(n.delay.delayTime, 45 / S.bpm);
    set(n.depth.gain, cfg.wow * .006); set(n.atm.gain, cfg.atmos * .6);
    set(n.dull.frequency, 20000 * Math.pow(.08, cfg.lofi));
    const steps = Math.pow(2, 12 - cfg.lofi * 8);
    n.crush.curve = cfg.lofi < .02 ? null : Float32Array.from({ length: 4096 }, (_, i) => Math.round((i / 2047.5 - 1) * steps) / steps);
  }
  setInterval(() => { if (!n && A.isReady()) apply(); else if (n) n.delay.delayTime.setTargetAtTime(45 / S.bpm, n.c.currentTime, .2); }, 400);

  // Shadow notes, humanize, MIDI note out: wrap the engine triggers
  const note = A.triggerEmberNote, pad = A.triggerPad;
  A.triggerEmberNote = (midi, vel = .84, time = null, dur = .24) => {
    note(midi, vel, time, dur);
    if (cfg.midi) A.midiNote(midi, vel, time, dur);
    if (!cfg.shadow || !A.isReady()) return;
    const base = time ?? A.getContext().currentTime, beat = 60 / S.bpm;
    for (let i = 1; i <= 3; i++) {
      if (Math.random() > .65 / i + .1) continue;
      const step = [-12, 3, 5, 7, 10, 12][Math.random() * 6 | 0];
      note(midi + step, vel * .5 / i, base + beat * (i * .75 + Math.random() * .2), dur * (1 + i));
    }
  };
  A.triggerPad = (i, vel, time = null) => pad(i, vel, time === null ? null : time + Math.random() * cfg.human * .035);

  // Panel
  const panel = document.createElement('div'); panel.className = 'lab'; panel.hidden = true; document.body.appendChild(panel);
  const rail = document.getElementById('btn-rec-out').parentElement;
  const btn = (parent, text, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'rail-btn'; b.textContent = text; b.onclick = () => fn(b); parent.appendChild(b); return b; };
  const open = btn(rail, 'LAB', async b => { await A.initAudio(); build(); panel.hidden = !panel.hidden; if (!panel.hidden) [...rail.children].find(x => x.textContent === 'STUDIO' && x.classList.contains('active'))?.click(); b.classList.toggle('active', !panel.hidden); });
  rail.prepend(open);
  const knobs = document.createElement('div'), row = document.createElement('div'); knobs.className = 'lab-knobs'; row.className = 'lab-row'; panel.append(knobs, row);
  [['ECHO', 'echo'], ['FEEDBACK', 'fb'], ['WOW', 'wow'], ['LO-FI', 'lofi'], ['ATMOS', 'atmos'], ['HUMAN', 'human']].forEach(([label, k]) =>
    createEncoder(knobs, { label, size: 'sm', dark: true, value: cfg[k], onChange: v => { cfg[k] = v; apply(); } }));
  const toggle = (text, k, after) => { const b = btn(row, text, () => { cfg[k] = !cfg[k]; b.classList.toggle('active', cfg[k]); save(); after?.(); }); b.classList.toggle('active', cfg[k]); };
  toggle('SHADOW', 'shadow'); toggle('RAIN / VINYL', 'rain', () => n && bed()); toggle('MIDI NOTE OUT', 'midi');
  btn(row, 'NUDGE STEPS', b => { app.nudge = !app.nudge; b.classList.toggle('active', app.nudge); app.toast(app.nudge ? 'Tap a step: late → later → early → grid' : 'Nudge off'); });
  btn(row, 'RESAMPLE 1 BAR → PAD', async b => {
    await A.initAudio();
    if (!window.MediaRecorder || b.disabled) return;
    b.disabled = true;
    const target = S.selectedTrack, start = () => {
      const c = A.getContext(), dest = c.createMediaStreamDestination(), chunks = [], rec = new MediaRecorder(dest.stream);
      A.getMaster().connect(dest);
      rec.ondataavailable = e => chunks.push(e.data);
      rec.onstop = async () => {
        A.getMaster().disconnect(dest); b.disabled = false; b.classList.remove('active');
        try { app.setSample(target, await c.decodeAudioData(await new Blob(chunks).arrayBuffer()), 'RESMP'); app.toast(`Resampled → pad ${target + 1}. Clear its steps to avoid doubling`); }
        catch (_) { app.toast('Resample failed'); }
      };
      rec.start(); b.classList.add('active'); setTimeout(() => rec.stop(), 240000 / S.bpm);
    };
    const wait = () => (!S.playing || S.globalTick % 16 === 0) ? start() : setTimeout(wait, 10);
    wait();
  });
})();
