/* =========================================================================
   TRINITY MONOLITH P0.8 — AUDIOWORKLET DSP PROCESSOR
   PolyBLEP anti-aliased 4-voice dual-osc + sub synth, nonlinear 4-pole tanh
   ladder filter, dual attack/release EG, LFO vibrato/filter mod, deterministic
   xorshift32 analog drift PRNG, sample-accurate event queue, anti-denormal.
   ========================================================================= */
window.TRINITY_EMBER = function (AudioWorkletProcessor, sampleRate, registerProcessor) {
class TrinityEmberProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'cutoff', defaultValue: 1400, minValue: 60, maxValue: 16000, automationRate: 'a-rate' },
      { name: 'resonance', defaultValue: 0.34, minValue: 0, maxValue: 0.98, automationRate: 'k-rate' },
      { name: 'drive', defaultValue: 0.22, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'envAmt', defaultValue: 0.62, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'drift', defaultValue: 0.18, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'osc2Level', defaultValue: 0.45, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'subLevel', defaultValue: 0.22, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'attack', defaultValue: 0.08, minValue: 0.002, maxValue: 1.5, automationRate: 'k-rate' },
      { name: 'release', defaultValue: 0.28, minValue: 0.02, maxValue: 2.0, automationRate: 'k-rate' },
      { name: 'lfoAmt', defaultValue: 0.14, minValue: 0, maxValue: 1, automationRate: 'k-rate' }
    ];
  }
  constructor() {
    super();
    this.voices = Array.from({ length: 8 }, (_, i) => ({
      active: false, note: 60, freq: 261.63,
      phase1: 0, phase2: 0, phaseSub: 0,
      vel: 0.8, env: 0, stage: 0, age: 0, samplesLeft: 0,
      s1: 0, s2: 0, s3: 0, s4: 0, seed: 0x12345678 + i * 7919
    }));
    this.wave = 0;
    this.lfoPhase = 0;
    this.ageCounter = 0;
    this.queue = [];
    this.port.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'noteOn') this.queue.push(m);
      else if (m.type === 'wave') this.wave = m.wave;
      else if (m.type === 'glide') this.glide = m.glide;
      else if (m.type === 'sustain') this.sustain = m.sustain;
    };
  }
  nextRand(v) {
    let x = v.seed | 0; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; v.seed = x | 0;
    return ((x >>> 0) / 4294967295) * 2 - 1;
  }
  polyBLEP(t, dt) {
    if (t < dt) { t /= dt; return t + t - t * t - 1; }
    if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
    return 0;
  }
  oscSample(phase, dt, wave) {
    if (wave === 0) return (2 * phase - 1) - this.polyBLEP(phase, dt);
    if (wave === 1 || wave === 2) {
      const pw = wave === 2 ? 0.3 : 0.5;
      let val = phase < pw ? 1 : -1;
      val += this.polyBLEP(phase, dt);
      val -= this.polyBLEP((phase + 1 - pw) % 1, dt);
      return val;
    }
    return 2 * Math.abs(2 * phase - 1) - 1;
  }
  noteOn(note, vel, durSec) {
    let t = this.voices.find(v => !v.active) || this.voices.reduce((a, b) => a.age < b.age ? a : b);
    t.active = true; t.note = note; t.goal = 440 * Math.pow(2, (note - 69) / 12);
    t.freq = this.glide > 0.01 && this.lastFreq ? this.lastFreq : t.goal; this.lastFreq = t.goal;
    t.vel = vel; if (!t.env) t.env = 0.001; t.stage = 1;
    t.samplesLeft = Math.floor(durSec * (1 + (this.sustain || 0) * 10) * sampleRate); t.age = ++this.ageCounter;
  }
  process(inputs, outputs, parameters) {
    const outL = outputs[0][0], outR = outputs[0][1] || outL;
    const cutArr = parameters.cutoff, reso = parameters.resonance[0], drive = parameters.drive[0];
    const envAmt = parameters.envAmt[0], drift = parameters.drift[0];
    const osc2Lvl = parameters.osc2Level[0], subLvl = parameters.subLevel[0];
    const atkRate = 1 / Math.max(12, parameters.attack[0] * sampleRate * 0.35);
    const relCoeff = Math.pow(0.001, 1 / Math.max(60, parameters.release[0] * sampleRate));
    const lfoAmt = parameters.lfoAmt[0];
    const lfoInc = (1.2 + lfoAmt * 5.2) / sampleRate;
    const k = reso * 3.88, driveGain = 1 + drive * drive * 14 + drive * 2;
    const gl = 1 - Math.exp(-1 / ((0.001 + (this.glide || 0) * 0.25) * sampleRate));

    for (let i = 0; i < outL.length; i++) {
      const now = currentTime + i / sampleRate;
      for (let q = this.queue.length - 1; q >= 0; q--) {
        const m = this.queue[q];
        if ((m.time || 0) <= now) { this.noteOn(m.note, m.vel, m.dur || 0.24); this.queue.splice(q, 1); }
      }
      this.lfoPhase += lfoInc; if (this.lfoPhase >= 1) this.lfoPhase -= 1;
      const lfo = Math.sin(this.lfoPhase * Math.PI * 2);
      const lfoCut = lfo * lfoAmt * 1800;
      const lfoPitch = 1 + lfo * lfoAmt * 0.007;

      let sum = 0;
      const baseCut = cutArr.length > 1 ? cutArr[i] : cutArr[0];
      for (let vi = 0; vi < this.voices.length; vi++) {
        const v = this.voices[vi];
        if (!v.active) continue;
        if (v.stage === 1) { v.env += atkRate; if (v.env >= 1) { v.env = 1; v.stage = 2; } }
        else if (v.stage === 2) { const hold = (this.sustain || 0) * 0.75; v.env = hold + (v.env - hold) * 0.99945; if (--v.samplesLeft <= 0) v.stage = 3; }
        else { v.env *= relCoeff; if (v.env < 0.0005) { v.active = false; v.env = 0; continue; } }

        v.freq += (v.goal - v.freq) * gl;
        const dr = (1 + this.nextRand(v) * drift * 0.00045) * lfoPitch;
        const dt1 = Math.min(0.45, (v.freq * dr) / sampleRate);
        const dt2 = Math.min(0.45, (v.freq * 0.995 * dr) / sampleRate);
        const dtS = Math.min(0.45, (v.freq * 0.5 * dr) / sampleRate);

        let sig = 0;
        for (let n = 0; n < 2; n++) {
          const o1 = this.oscSample(v.phase1, dt1 / 2, this.wave);
          const o2 = this.oscSample(v.phase2, dt2 / 2, this.wave === 0 ? 3 : 0);
          const oS = v.phaseSub < 0.5 ? 1 : -1;
          v.phase1 = (v.phase1 + dt1 / 2) % 1; v.phase2 = (v.phase2 + dt2 / 2) % 1; v.phaseSub = (v.phaseSub + dtS / 2) % 1;
          sig += 0.5 * Math.tanh((o1 * 0.62 + o2 * osc2Lvl * 0.52 + oS * subLvl * 0.42) * driveGain);
        }
        const fc = Math.min(sampleRate * 0.42, Math.max(60, baseCut + lfoCut + v.env * envAmt * 7000 * v.vel));
        const g = Math.min(0.85, Math.tan(Math.PI * fc / sampleRate));
        const x = Math.tanh(sig - k * v.s4);
        v.s1 += g * (x - v.s1); v.s2 += g * (Math.tanh(v.s1) - v.s2);
        v.s3 += g * (Math.tanh(v.s2) - v.s3); v.s4 += g * (Math.tanh(v.s3) - v.s4);
        if (Math.abs(v.s4) < 1e-18) v.s1 = v.s2 = v.s3 = v.s4 = 0;
        const wet = Math.tanh(v.s4 * (1 + drive * 9)) / Math.pow(1 + drive * 9, 0.7);
        sum += wet * v.env * v.vel * 0.56;
      }
      const soft = Math.tanh(sum * 0.94);
      outL[i] = soft; if (outR !== outL) outR[i] = soft;
    }
    return true;
  }
}
registerProcessor('trinity-ember-processor', TrinityEmberProcessor);
};
window.TRINITY_WORKLET_CODE = `(${window.TRINITY_EMBER})(AudioWorkletProcessor, sampleRate, registerProcessor);`;
window.TRINITY_HOST = (ctx, Processor, inputs) => {
  const node = ctx.createScriptProcessor(1024, inputs, 2), proc = new Processor();
  const values = new Map((Processor.parameterDescriptors || []).map(d => [d.name, [d.defaultValue]]));
  const params = Object.fromEntries(values);
  node.parameters = new Map([...values].map(([k, v]) => [k, { setTargetAtTime: x => { v[0] = x; } }]));
  node.port = { onmessage: null, postMessage: data => proc.port.onmessage({ data }) };
  proc.port.postMessage = data => node.port.onmessage?.({ data });
  node.onaudioprocess = e => {
    window.currentTime = e.playbackTime;
    const inp = inputs ? [0, 1].map(c => e.inputBuffer.getChannelData(c)) : [];
    proc.process([inp], [[e.outputBuffer.getChannelData(0), e.outputBuffer.getChannelData(1)]], params);
  };
  return node;
};
window.TRINITY_BASE = class { constructor() { this.port = {}; } };
