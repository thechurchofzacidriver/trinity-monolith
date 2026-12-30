window.TRINITY_OLED = (() => {
  const C = {
    blue: '#113047', deep: '#081724', cream: '#fbf0d8',
    gray: '#739ab9', coral: '#e86f51', red: '#b02a29', umber: '#6d120b'
  };
  const trail = [];
  const ripples = [];
  const timeBuf = new Uint8Array(128);
  let glowAlpha = 0.0;

  function addVectorPoint(x, y, spawnRipple = false) {
    trail.push({ x, y, life: 1.0 });
    if (trail.length > 36) trail.shift();
    glowAlpha = Math.min(1, glowAlpha + 0.35);
    if (spawnRipple) {
      ripples.push({ x, y, r: 4, life: 1.0 });
      if (ripples.length > 6) ripples.shift();
    }
  }

  /* Luxury Glass Phosphor BEAT FX Vector Pad */
  function renderMainOLED(ctx, w, h, state, audio) {
    // Deep recessed glass surface w/ soft radial vignette
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.45, 8, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    bg.addColorStop(0, '#0f2b40');
    bg.addColorStop(0.65, '#091b2a');
    bg.addColorStop(1, '#050f18');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const fxX = state.ember.cutoff * w;
    const fxY = (1 - state.ember.resonance) * h;

    // Subtle precision coordinate grid + quarter ticks
    ctx.strokeStyle = 'rgba(115, 154, 185, 0.14)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const gx = Math.round((w / 4) * i) + 0.5;
      const gy = Math.round((h / 4) * i) + 0.5;
      ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(251, 240, 216, 0.08)';
    for (let i = 1; i < 16; i++) {
      const tx = (w / 16) * i;
      ctx.beginPath(); ctx.moveTo(tx, h - 5); ctx.lineTo(tx, h); ctx.stroke();
    }

    // Audio-reactive horizon oscilloscope wave woven smoothly across center
    const an = audio?.getAnalysers?.();
    if (an?.L) {
      an.L.getByteTimeDomainData(timeBuf);
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i < timeBuf.length; i++) {
        const px = (i / (timeBuf.length - 1)) * w;
        const amp = (timeBuf[i] - 128) / 128;
        const py = h * 0.5 + amp * h * 0.28;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = 'rgba(115, 154, 185, 0.30)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();
    }

    // Ambient luminous halo following active cursor
    glowAlpha *= 0.94;
    const haloR = 64 + glowAlpha * 32 + state.beatPulse * 14;
    const halo = ctx.createRadialGradient(fxX, fxY, 2, fxX, fxY, haloR);
    halo.addColorStop(0, `rgba(232, 111, 81, ${0.30 + glowAlpha * 0.22})`);
    halo.addColorStop(0.45, 'rgba(232, 111, 81, 0.08)');
    halo.addColorStop(1, 'rgba(232, 111, 81, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, w, h);

    // Subtle polar radar rings around cursor
    ctx.save();
    ctx.setLineDash([2, 4]);
    ctx.strokeStyle = 'rgba(251, 240, 216, 0.14)';
    ctx.lineWidth = 1;
    [22, 44].forEach(r => {
      ctx.beginPath(); ctx.arc(fxX, fxY, r, 0, Math.PI * 2); ctx.stroke();
    });
    ctx.restore();

    // Expanding concentric sonar ripples
    for (let i = ripples.length - 1; i >= 0; i--) {
      const rp = ripples[i];
      rp.r += 1.65;
      rp.life *= 0.945;
      if (rp.life < 0.03) { ripples.splice(i, 1); continue; }
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(232, 111, 81, ${rp.life * 0.65})`;
      ctx.lineWidth = 1.6 * rp.life;
      ctx.stroke();
    }

    // Silky dual-layer phosphor comet trail
    for (let i = 1; i < trail.length; i++) {
      const p0 = trail[i - 1], p1 = trail[i];
      const t = i / trail.length;
      const a = p1.life * t;
      ctx.lineCap = 'round';
      ctx.strokeStyle = `rgba(232, 111, 81, ${a * 0.45})`;
      ctx.lineWidth = 1 + t * 8;
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
      ctx.strokeStyle = `rgba(251, 240, 216, ${a * 0.85})`;
      ctx.lineWidth = 0.6 + t * 2.2;
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
      p1.life *= 0.965;
    }
    while (trail.length && trail[0].life < 0.04) trail.shift();

    // Precision crosshair hairline guides
    ctx.strokeStyle = 'rgba(251, 240, 216, 0.22)';
    ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(fxX, 0); ctx.lineTo(fxX, h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, fxY); ctx.lineTo(w, fxY); ctx.stroke();

    // Active glass reticle dot
    ctx.beginPath(); ctx.arc(fxX, fxY, 9, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(232, 111, 81, 0.88)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.beginPath(); ctx.arc(fxX, fxY, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = C.cream;
    ctx.fill();

    // Live floating readout badge (Cutoff Hz & Reso %)
    const cutHz = Math.round(audio?.mapCutoff ? audio.mapCutoff(state.ember.cutoff) : 80 + state.ember.cutoff * 11920);
    const cutStr = cutHz >= 1000 ? `${(cutHz / 1000).toFixed(1)}kHz` : `${cutHz}Hz`;
    const resoStr = `${Math.round(state.ember.resonance * 100)}%`;
    ctx.font = '700 9px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(251, 240, 216, 0.78)';
    ctx.fillText(`CUT ${cutStr}`, 8, 13);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(232, 111, 81, 0.92)';
    ctx.fillText(`Q ${resoStr}`, w - 8, 13);
    ctx.fillStyle = 'rgba(115, 154, 185, 0.65)';
    ctx.fillText(`${state.mixer.colorFxMode} · ${state.mixer.beatFxMode}`, w - 8, h - 8);
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(115, 154, 185, 0.55)';
    ctx.fillText('80Hz', 8, h - 8);

    // Subtle glass specular top sheen
    const sheen = ctx.createLinearGradient(0, 0, 0, h * 0.35);
    sheen.addColorStop(0, 'rgba(251, 240, 216, 0.08)');
    sheen.addColorStop(1, 'rgba(251, 240, 216, 0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, w, h * 0.35);

    state.beatPulse *= 0.88;
  }

  function renderEmberOLED(ctx, w, h, state) {
    ctx.fillStyle = C.deep; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(115,154,185,0.16)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();

    // Waveform display
    ctx.beginPath();
    const mid = h * 0.44, amp = 18 + state.ember.envStage * 10;
    for (let x = 0; x < w; x++) {
      const ph = ((x / w) * 2.5 + performance.now() * 0.0004) % 1;
      let y = 0;
      if (state.ember.wave === 'sawtooth') y = (ph * 2 - 1);
      else if (state.ember.wave === 'square') y = ph < 0.5 ? 1 : -1;
      else if (state.ember.wave === 'pulse') y = ph < 0.28 ? 1 : -1;
      else y = 1 - 4 * Math.abs(ph - 0.5);
      const yy = mid - y * amp * (0.4 + state.ember.cutoff * 0.6);
      if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
    }
    ctx.strokeStyle = C.coral; ctx.lineWidth = 1.9; ctx.stroke();

    // Small ADSR indicator along bottom
    ctx.font = '700 8px ui-monospace, monospace';
    ctx.fillStyle = 'rgba(251,240,216,0.72)';
    ctx.fillText(`${state.ember.wave.toUpperCase()}  OCT C${state.ember.octave}  STEP ${state.ember.step64 + 1}/64`, 7, h - 7);
    state.ember.envStage *= 0.90;
  }

  function renderVUMeter(ctx, w, h, state, audio) {
    ctx.fillStyle = C.deep; ctx.fillRect(0, 0, w, h);
    const an = audio?.getAnalysers?.();
    let pL = 0, pR = 0;
    if (an?.L && an?.R) {
      const dL = new Uint8Array(an.L.frequencyBinCount);
      const dR = new Uint8Array(an.R.frequencyBinCount);
      an.L.getByteTimeDomainData(dL); an.R.getByteTimeDomainData(dR);
      for (let i = 0; i < dL.length; i++) pL = Math.max(pL, Math.abs(dL[i] - 128) / 128);
      for (let i = 0; i < dR.length; i++) pR = Math.max(pR, Math.abs(dR[i] - 128) / 128);
    }
    state.peakHoldL = Math.max(pL, state.peakHoldL * 0.96);
    state.peakHoldR = Math.max(pR, state.peakHoldR * 0.96);

    const segs = 28, sw = (w - 16) / segs;
    const drawRow = (y, val) => {
      for (let i = 0; i < segs; i++) {
        const thresh = (i + 1) / segs;
        ctx.fillStyle = val >= thresh
          ? (i >= 24 ? C.red : i >= 18 ? C.coral : C.cream)
          : 'rgba(115,154,185,0.16)';
        ctx.fillRect(8 + i * sw, y, Math.max(2, sw - 2), 7);
      }
    };
    drawRow(4, state.peakHoldL);
    drawRow(13, state.peakHoldR);
    const pk = Math.max(state.peakHoldL, state.peakHoldR);
    const pEl = document.getElementById('metric-peak');
    if (pEl) pEl.textContent = pk > 0.01 ? `${(20 * Math.log10(pk)).toFixed(1)}` : '-∞';
  }

  function renderChannelVUs(canvases, state, audio) {
    const chs = audio?.getChannels?.() || [];
    canvases.forEach((cv, i) => {
      if (!cv) return;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#091a28'; ctx.fillRect(0, 0, cv.width, cv.height);
      let pk = 0;
      if (chs[i]?.meter) {
        chs[i].meter.getByteTimeDomainData(chs[i].data);
        for (let k = 0; k < chs[i].data.length; k++) pk = Math.max(pk, Math.abs(chs[i].data[k] - 128) / 128);
      }
      state.mixer.channels[i].peak = Math.max(pk, state.mixer.channels[i].peak * 0.92);
      const segs = 12, sh = (cv.height - 6) / segs;
      for (let s = 0; s < segs; s++) {
        const norm = (s + 1) / segs;
        const on = state.mixer.channels[i].peak >= norm * 0.9;
        ctx.fillStyle = on ? (s >= 10 ? C.red : s >= 7 ? C.coral : C.cream) : 'rgba(115,154,185,0.15)';
        ctx.fillRect(2, cv.height - 3 - (s + 1) * sh + 1, cv.width - 4, Math.max(2, sh - 2));
      }
    });
  }

  return { addVectorPoint, renderMainOLED, renderEmberOLED, renderVUMeter, renderChannelVUs };
})();
