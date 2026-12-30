window.TRINITY_TACTILE = (() => {
  function buildTicksSVG(uid, isDark) {
    const strokeTick = isDark ? 'rgba(115, 154, 185, 0.7)' : 'rgba(17, 48, 71, 0.55)';
    let ticks = '';
    for (let i = 0; i <= 10; i++) {
      const deg = -135 + (i / 10) * 270;
      const rad = (deg - 90) * Math.PI / 180;
      const major = i === 0 || i === 5 || i === 10;
      const r1 = major ? 37 : 40;
      const r2 = 46;
      const x1 = 50 + Math.cos(rad) * r1, y1 = 50 + Math.sin(rad) * r1;
      const x2 = 50 + Math.cos(rad) * r2, y2 = 50 + Math.sin(rad) * r2;
      ticks += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${strokeTick}" stroke-width="${major ? 2.2 : 1.3}" stroke-linecap="round"/>`;
    }
    const r = 34, circ = 2 * Math.PI * r, arcLen = circ * 0.75;
    return `<svg class="enc-svg" viewBox="0 0 100 100">
      ${ticks}
      <circle class="enc-arc" id="${uid}" cx="50" cy="50" r="${r}" fill="none" stroke="${isDark ? '#e86f51' : '#b02a29'}" stroke-width="3" stroke-dasharray="0 ${circ}" stroke-linecap="round" transform="rotate(135 50 50)" opacity="0.88"/>
    </svg>`;
  }

  function createEncoder(container, cfg) {
    const {
      label, min = 0, max = 1, value = 0.5, defaultValue = value,
      size = 'normal', dark = false, coralRing = false, scaleLeft = '', scaleRight = '',
      showVal = false, format = v => `${Math.round(v * 100)}%`, onChange = () => {}
    } = cfg;
    const unit = document.createElement('div');
    unit.className = `enc${size === 'sm' ? ' sm' : size === 'xs' ? ' xs' : ''}`;
    const uid = `a_${Math.random().toString(36).slice(2, 8)}`;
    unit.innerHTML = `
      ${label ? `<div class="enc-label">${label}</div>` : ''}
      <div class="enc-dial${coralRing ? ' coral-ring' : ''}" tabindex="0" role="slider" aria-label="${label || 'Knob'}">
        ${buildTicksSVG(uid, dark)}
        <div class="enc-cap${dark ? ' dark-cap' : ''}"><div class="enc-needle"></div></div>
      </div>
      ${(scaleLeft || scaleRight) ? `<div class="enc-scale-row"><span>${scaleLeft}</span><span>${scaleRight}</span></div>` : ''}
      ${showVal ? `<div class="enc-val"></div>` : ''}
    `;
    container.appendChild(unit);

    const dial = unit.querySelector('.enc-dial');
    const cap = unit.querySelector('.enc-cap');
    const arc = unit.querySelector(`#${uid}`);
    const valEl = unit.querySelector('.enc-val');
    const r = 34, circ = 2 * Math.PI * r, arcLen = circ * 0.75;

    let cur = value, dragging = false, lastY = 0, vel = 0, raf = null, hold = 0, lastDet = null;
    function setVal(v, silent = false) {
      cur = Math.max(min, Math.min(max, v));
      const norm = (cur - min) / (max - min || 1);
      cap.style.transform = `rotate(${-135 + norm * 270}deg)`;
      arc.setAttribute('stroke-dasharray', `${norm * arcLen} ${circ}`);
      if (valEl) valEl.textContent = format(cur);
      if (!silent) onChange(cur);
    }
    const flash = () => { dial.classList.add('detent'); setTimeout(() => dial.classList.remove('detent'), 110); };
    dial.addEventListener('pointerdown', e => {
      e.preventDefault(); if (raf) { cancelAnimationFrame(raf); raf = null; }
      dragging = true; lastY = e.clientY; vel = 0; dial.setPointerCapture(e.pointerId);
    });
    dial.addEventListener('pointermove', e => {
      if (!dragging) return;
      const now = performance.now(); if (now < hold) { lastY = e.clientY; return; }
      const dy = lastY - e.clientY; lastY = e.clientY;
      const sens = e.shiftKey ? 0.00055 : 0.0055; // 1:10 fine precision with Shift
      const prev = (cur - min) / (max - min || 1);
      let next = Math.max(0, Math.min(1, prev + dy * sens));
      for (const d of [0, 0.5, 1]) {
        if ((prev < d && next >= d) || (prev > d && next <= d)) {
          if (lastDet !== d) { next = d; hold = now + 25; lastDet = d; flash(); break; }
        }
      }
      if (Math.abs(next - (lastDet ?? -9)) > 0.06) lastDet = null;
      vel = dy * sens * 0.6;
      setVal(min + next * (max - min));
    });
    const end = () => {
      if (!dragging) return; dragging = false;
      if (Math.abs(vel) > 0.0006) {
        const glide = () => {
          vel *= 0.84;
          const n = (cur - min) / (max - min || 1);
          setVal(min + Math.max(0, Math.min(1, n + vel)) * (max - min));
          raf = Math.abs(vel) > 0.0005 ? requestAnimationFrame(glide) : null;
        };
        raf = requestAnimationFrame(glide);
      }
    };
    dial.addEventListener('pointerup', end); dial.addEventListener('pointercancel', end);
    dial.addEventListener('dblclick', () => { setVal(defaultValue); flash(); });
    dial.addEventListener('keydown', e => {
      const step = (max - min) * (e.shiftKey ? 0.005 : 0.04);
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); setVal(cur + step); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); setVal(cur - step); }
    });
    setVal(value, true);
    return { setVal, getVal: () => cur };
  }

  function initVFader(track, initVal, onVal, onEnd) {
    const thumb = track.querySelector('.v-fader-thumb');
    let cur = initVal, tgt = initVal, dragging = false, running = false;
    const paint = () => { thumb.style.top = `${8 + (1 - cur) * 84}%`; };
    const tick = () => { cur += (tgt - cur) * 0.28; paint(); onVal(cur); running = Math.abs(tgt - cur) > 0.001 || dragging; if (running) requestAnimationFrame(tick); };
    const fromY = y => { const r = track.getBoundingClientRect(); tgt = 1 - Math.max(0, Math.min(1, (y - r.top) / r.height)); if (!running) { running = true; requestAnimationFrame(tick); } };
    track.addEventListener('pointerdown', e => { e.preventDefault(); dragging = true; track.setPointerCapture(e.pointerId); fromY(e.clientY); });
    track.addEventListener('pointermove', e => { if (dragging) fromY(e.clientY); });
    track.addEventListener('pointerup', () => { dragging = false; if (onEnd) onEnd(); });
    paint();
    return { setVal: v => { cur = tgt = v; paint(); } };
  }

  function initXFader(track, initVal, onVal, onEnd) {
    const thumb = track.querySelector('.xfader-thumb');
    let cur = initVal, tgt = initVal, dragging = false, running = false;
    const paint = () => { thumb.style.left = `${8 + cur * 84}%`; };
    const tick = () => { cur += (tgt - cur) * 0.28; paint(); onVal(cur); running = Math.abs(tgt - cur) > 0.001 || dragging; if (running) requestAnimationFrame(tick); };
    const fromX = x => { const r = track.getBoundingClientRect(); tgt = Math.max(0, Math.min(1, (x - r.left) / r.width)); if (!running) { running = true; requestAnimationFrame(tick); } };
    track.addEventListener('pointerdown', e => { e.preventDefault(); dragging = true; track.setPointerCapture(e.pointerId); fromX(e.clientX); });
    track.addEventListener('pointermove', e => { if (dragging) fromX(e.clientX); });
    track.addEventListener('pointerup', () => { dragging = false; if (onEnd) onEnd(); });
    paint();
  }

  return { createEncoder, initVFader, initXFader };
})();
