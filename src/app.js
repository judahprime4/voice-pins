/* Voice Pins. Each surface changes shape into the next one; nothing is swapped for a popup.
   All motion runs on one clock (frame), so live use and recording behave the same. */
(function () {
  const C = window.PinsCore;
  const $ = (s) => document.querySelector(s);
  const stage = $('#stage'); const hit = $('#hit'); const morph = $('#morph');
  const cv = $('#morph canvas'); const bw = $('#bubblewave'); const namer = $('#namer');
  const readout = $('#readout'); const veil = $('#veil'); const slice = $('#slice'); const composer = $('#composer');
  const input = $('#input'); const sendBtn = $('#send'); const tail = $('#tail'); const answer = $('#answer');
  const removeBtn = $('#remove'); const toast = $('#toast'); const kbEl = $('#kb');
  const CAPTURE = new URLSearchParams(location.search).has('capture');
  const REDUCED = !CAPTURE && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const HOLD = 300; const LONG = 520; const MAX_PINS = 5;
  const KB_LIFT = 264; // how far the composer and chat rise above the drawn keyboard
  /* The drawn keyboard is for desktop and recording. Touch devices keep their own. ?kb=1 or ?kb=0 overrides. */
  const kbAsked = new URLSearchParams(location.search).get('kb');
  const DRAWN = kbAsked === '1' || (kbAsked !== '0' && (CAPTURE || matchMedia('(pointer: fine)').matches));

  /* ?theme=light or ?theme=dark; otherwise follow the system setting. */
  const asked = new URLSearchParams(location.search).get('theme');
  const system = matchMedia('(prefers-color-scheme: light)');
  let ink = {};
  function applyTheme() {
    document.documentElement.dataset.theme = asked === 'light' || asked === 'dark' ? asked : (system.matches ? 'light' : 'dark');
    const css = getComputedStyle(document.documentElement); const v = (n) => css.getPropertyValue(n).trim();
    ink = { played: v('--blue'), rest: v('--wave'), glass: v('--wave-glass'), slice: v('--wave-slice'), veil: v('--veil'), pin: v('--pin'), rim: v('--pin-rim'), pinRgb: v('--pin-rgb') };
  }
  system.addEventListener('change', applyTheme); applyTheme();

  /* ---------- voice data: a prepared recording, otherwise a silent synthetic waveform ---------- */
  const VOICE = window.VOICE;
  function placeholder() {
    const phrases = [[0, 6.6], [7.4, 14.3], [15.2, 23.1], [24, 32.4], [33.4, 40.2], [41.1, 48]];
    let seed = 11; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    return Array.from({ length: 48 * C.RATE }, (_, i) => {
      const t = i / C.RATE;
      if (!phrases.some(([a, b]) => t >= a && t < b)) return 0.03;
      return Math.min(1, 0.16 + (0.4 + 0.6 * Math.abs(Math.sin(t * 5.1) * Math.sin(t * 1.9 + 1))) * (0.4 + rand() * 0.5));
    });
  }
  const amp = VOICE ? VOICE.amp : placeholder();
  const DUR = amp.length / C.RATE;
  const starts = C.phraseStarts(amp);
  const player = VOICE && !CAPTURE ? new Audio(VOICE.src) : null;
  const N = 192;
  const mean = (a, b) => { const s = amp.slice(a, Math.max(a + 1, b)); return s.reduce((p, q) => p + q, 0) / s.length; };
  const bars = Array.from({ length: N }, (_, i) => mean(Math.floor((i * amp.length) / N), Math.floor(((i + 1) * amp.length) / N)));

  /* ---------- state ---------- */
  const WAVE = { x: 239, y: 426, w: 256, h: 52 };
  const STRIP = { x: 168, y: 268, w: 384, h: 118, r: 40 };
  const NAMER = { x: 194, y: 274, w: 332, h: 112, r: 31 };
  const sp = (v, k = 300, d = 28) => new C.Spring(v, k, d);
  const box = { x: sp(WAVE.x, 260, 25), y: sp(WAVE.y, 260, 25), w: sp(WAVE.w, 270, 26), h: sp(WAVE.h, 270, 26), r: sp(16, 270, 30) };
  const zoom = sp(0, 190, 26); const head = sp(0, 520, 34); const glassA = sp(0, 340, 36);
  const dim = sp(0, 200, 28); const waveA = sp(0, 300, 34); const nameA = sp(0, 260, 32); const readA = sp(0, 300, 34);
  const scroll = sp(0, 130, 23); const dockH = sp(0, 260, 27); const nowS = sp(0, 220, 25);
  const sl = { x: sp(0, 420, 34), y: sp(0, 420, 34), w: sp(90, 300, 28), tilt: sp(0, 200, 18), a: sp(0, 380, 36) };
  const answerS = sp(0, 280, 22); const lift_ = sp(0, 230, 29); const kbS = sp(0, 230, 29); const toastS = sp(0, 260, 28); const menuS = sp(0, 340, 24);
  const springs = [...Object.values(box), ...Object.values(sl), zoom, head, glassA, dim, waveA, nameA, readA, scroll, dockH, nowS, answerS, lift_, kbS, toastS, menuS];

  let mode = 'idle'; let now = 0; let press = null; let draft = null; let falling = null; let ripple = null; let squashAt = -1e9;
  let pins = []; let time = 0; let playing = false; let until = null; let drag = null; let quote = null; let quoteState = 'none'; let sentAt = null; let sentQuote = null;
  let sentList = []; let menu = null; let toastAt = -1e9; let closingAt = null; let focusPin = null;
  const events = []; const mark = (k, extra) => events.push([k, now, extra]);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const shape = (g) => Object.entries(g).forEach(([k, v]) => { box[k].target = v; });
  const toStage = (e) => { const r = stage.getBoundingClientRect(); const k = r.width / 720; return { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k }; };
  const offset = () => scroll.value - lift_.value;
  const waveY = () => WAVE.y + offset();
  const pinX = (t) => WAVE.x + (t / DUR) * WAVE.w;

  /* ---------- playback ---------- */
  function playFrom(t, stopAt = null) { // stopAt ends a quoted slice where the slice ends
    time = t; until = stopAt; playing = true; $('#play').classList.add('on'); ripple = { at: now, x: (t / DUR) * WAVE.w }; mark('play', t);
    if (player) { player.currentTime = t; player.play().catch(() => {}); }
  }
  function pause() { if (playing) mark('pause'); playing = false; $('#play').classList.remove('on'); player?.pause(); }
  $('#play').addEventListener('click', () => (playing ? pause() : playFrom(time, until)));

  /* ---------- hold, snap, name ---------- */
  hit.addEventListener('pointerdown', (e) => {
    if (mode !== 'idle') return;
    hit.setPointerCapture(e.pointerId); const p = toStage(e); press = { at: now, x0: p.x, x: p.x };
  });
  hit.addEventListener('pointermove', (e) => {
    if (!press) return; press.x = toStage(e).x;
    if (mode === 'scrub') aim(); else if (Math.abs(press.x - press.x0) > 8) press = null;
  });
  const release = () => {
    if (mode === 'scrub') openNamer();
    else if (press && mode === 'idle') playFrom(clamp(((press.x - WAVE.x) / WAVE.w) * DUR, 0, DUR - 0.1));
    press = null;
  };
  hit.addEventListener('pointerup', release);
  hit.addEventListener('pointercancel', () => { press = null; if (mode === 'scrub') { mode = 'idle'; morph.style.display = 'none'; dim.target = 0; } });
  hit.addEventListener('contextmenu', (e) => e.preventDefault());

  function openNamer() {
    const at = Math.floor(draft.time);
    if (pins.length >= MAX_PINS && !pins.some((p) => p.time === at)) { say(`${MAX_PINS} pins per voice note. Hold a pin to remove one.`); cancel(true); return; }
    mode = 'naming'; shape(NAMER); waveA.target = 0; readA.target = 0; nameA.target = 1; own.value = ''; namer.classList.remove('typing');
  }
  /* close the glass back into the waveform without pinning */
  function cancel(force = false) {
    if (mode !== 'naming' && !(force && mode === 'scrub')) return;
    mode = 'closing'; closingAt = now; own.blur(); draft = null;
    nameA.target = 0; readA.target = 0; dim.target = 0; waveA.target = 1; zoom.target = 0; shape({ x: WAVE.x, y: waveY(), w: WAVE.w, h: WAVE.h, r: 16 }); mark('cancel');
  }
  let swallow = false;
  const say = (text) => { toast.textContent = text; toastAt = now; };
  const inside = (p, r) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
  stage.addEventListener('pointerdown', (e) => {
    const p = toStage(e);
    if (menu && e.target !== removeBtn) closeMenu();
    swallow = mode === 'naming' && !inside(p, NAMER) && !(kbS.target && kbEl.contains(e.target));
    if (swallow) { e.preventDefault(); e.stopPropagation(); cancel(); }
  }, true);
  // the tap that dismisses the panel must not also press whatever sits behind it
  stage.addEventListener('click', (e) => { if (swallow) { swallow = false; e.preventDefault(); e.stopPropagation(); } }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { cancel(); closeMenu(); } });
  /* keyboard users: focus the waveform and press Enter to pin the current moment */
  hit.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || mode !== 'idle') return;
    e.preventDefault(); const t = clamp(time, 0, DUR - 0.1); draft = { raw: t, ...C.snap(t, starts, 0.9) }; head.jump(draft.time);
    Object.entries({ x: WAVE.x, y: waveY(), w: WAVE.w, h: WAVE.h, r: 16 }).forEach(([k, v]) => box[k].jump(v));
    pause(); morph.style.display = 'block'; glassA.target = 1; zoom.jump(1); dim.target = 1; mode = 'scrub'; openNamer();
    if (mode === 'naming') namer.querySelector('.row button').focus({ preventScroll: true });
  });

  function lift() {
    if (document.activeElement?.tagName === 'INPUT') document.activeElement.blur();
    closeMenu(); mode = 'scrub'; pause();
    const t = clamp(((press.x - WAVE.x) / WAVE.w) * DUR, 0, DUR - 0.1);
    press.base = t; press.x0 = press.x; head.jump(t); draft = null; aim();
    Object.entries({ x: WAVE.x, y: waveY(), w: WAVE.w, h: WAVE.h, r: 16 }).forEach(([k, v]) => box[k].jump(v));
    zoom.jump(0); morph.style.display = 'block'; glassA.target = 1; waveA.jump(1); readA.target = 1; dim.target = 1; zoom.target = 1; shape(STRIP);
    mark('lift'); navigator.vibrate?.(10);
  }
  function aim() {
    const raw = clamp(press.base + (press.x - press.x0) * 0.085, 0, DUR - 0.1);
    const s = C.snap(raw, starts, 0.9);
    if (s.snapped && (!draft || !draft.snapped || draft.time !== s.time)) { squashAt = now; mark('snap'); navigator.vibrate?.(14); }
    draft = { raw, ...s }; head.target = s.time;
  }
  function name(label) {
    if (mode !== 'naming' || !label.trim()) return;
    mode = 'folding'; namer.querySelector('input').blur();
    falling = { time: Math.floor(draft.time), label: label.trim(), at: now + 210 };
    nameA.target = 0; dim.target = 0; shape({ x: 347, y: NAMER.y + 43, w: 26, h: 26, r: 13 });
  }
  namer.querySelectorAll('.row button').forEach((b) => b.addEventListener('click', () => name(b.textContent)));
  const own = namer.querySelector('input'); const pinit = $('#pinit');
  const typing = () => namer.classList.toggle('typing', !!own.value.trim());
  own.addEventListener('input', typing);
  own.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { // Enter inside an input method only confirms text
     e.preventDefault(); name(own.value); } });
  pinit.addEventListener('pointerdown', (e) => e.preventDefault()); // keep the keyboard up until the tap lands
  pinit.addEventListener('click', () => name(own.value));

  /* ---------- drawn keyboard ---------- */
  const fields = [own, input];
  const field = () => (fields.includes(document.activeElement) ? document.activeElement : null);
  const kb = window.VoiceKeyboard.create(kbEl, (key) => {
    const f = field(); if (!f) return;
    if (key === 'shift') { kb.setCaps(!kb.caps); return; }
    if (key === '123' || key === 'ABC') { kb.turn(key, key === 'ABC' ? 'abc' : 'num', now); mark('key'); return; }
    kb.flash(key, now); mark('key');
    if (key === 'return') { if (f === own) name(own.value); else send(); return; }
    const from = f.selectionStart ?? f.value.length; const to = f.selectionEnd ?? from;
    if (key === 'back') f.setRangeText('', from === to ? Math.max(0, from - 1) : from, to, 'end');
    else { const ch = key === 'space' ? ' ' : key; if (f.value.length - (to - from) >= f.maxLength) return; f.setRangeText(ch, from, to, 'end'); }
    f.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const autoCaps = (f) => kb.setCaps(!f.value || /[.!?] $/.test(f.value));
  fields.forEach((f) => {
    if (DRAWN) f.setAttribute('inputmode', 'none');
    f.addEventListener('focus', () => { kb.page('abc'); autoCaps(f); });
    f.addEventListener('input', () => autoCaps(f));
    f.addEventListener('keydown', (e) => { // a hardware keyboard lights the same keys
      const key = e.key === 'Backspace' ? 'back' : e.key === 'Enter' ? 'return' : e.key;
      if ((key.length === 1 || key === 'back' || key === 'return') && !e.metaKey && !e.ctrlKey) { kb.flash(key, now); mark('key'); }
    }, true);
  });
  /* with a system keyboard, lift the composer by however much it is covered */
  function covered() {
    const vv = window.visualViewport; if (!vv) return 0;
    const r = stage.getBoundingClientRect(); const k = r.width / 720;
    const over = r.top + 846 * k - (vv.offsetTop + vv.height);
    return over > 0 ? over / k + 8 : 0;
  }

  function addPin(p) {
    pins.filter((q) => q.time === p.time).forEach(dropEls);
    p.el = document.createElement('div'); p.el.className = 'pin'; $('#pins').append(p.el);
    p.tag = document.createElement('button'); p.tag.className = 'tag'; p.tag.dataset.label = p.label;
    p.tag.setAttribute('aria-label', `${p.label}, ${C.fmt(p.time)}. Enter plays, Delete removes. Drag down to reply.`);
    $('#tags').append(p.tag);
    p.pop = sp(0, 340, 21); p.pop.target = 1;
    pins = [...pins.filter((q) => q.time !== p.time), p].sort((a, b) => a.time - b.time);
    focusPin = p; bindTag(p); layoutTags(); p.left.jump(p.left.target);
  }
  const dropEls = (q) => { q.el.remove(); q.tag.remove(); };
  function removePin(p) {
    dropEls(p); pins = pins.filter((q) => q !== p); if (focusPin === p) focusPin = pins.at(-1) ?? null;
    layoutTags(); mark('remove');
  }
  /* Full names while they fit. When they do not, only the pin in focus keeps its name. */
  const LANE = { from: WAVE.x - 4, to: 502, gap: 4 };
  function layoutTags() {
    const room = LANE.to - LANE.from - LANE.gap * Math.max(0, pins.length - 1);
    const write = (p, compact) => {
      p.tag.classList.toggle('compact', compact); p.tag.style.maxWidth = '';
      p.tag.textContent = compact ? C.fmt(p.time) : `${C.fmt(p.time)}  ${p.label}`;
    };
    pins.forEach((p) => write(p, false));
    if (pins.reduce((a, p) => a + p.tag.offsetWidth, 0) > room) {
      pins.forEach((p) => write(p, p !== focusPin));
      const others = pins.reduce((a, p) => a + (p === focusPin ? 0 : p.tag.offsetWidth), 0);
      if (focusPin) focusPin.tag.style.maxWidth = `${Math.floor(room - others)}px`;
    }
    const widths = pins.map((p) => p.tag.offsetWidth);
    let edge = LANE.from;
    pins.forEach((p, i) => {
      const rest = widths.slice(i).reduce((a, w) => a + w + LANE.gap, -LANE.gap);
      const left = clamp(pinX(p.time) - 18, edge, Math.max(edge, LANE.to - rest));
      p.left ??= sp(left, 300, 30); p.left.target = left; edge = left + widths[i] + LANE.gap;
    });
  }

  /* ---------- hold a pin to remove it ---------- */
  function openMenu(p) {
    menu = p; removeBtn.textContent = `Remove “${p.label}”`; removeBtn.style.display = 'block'; menuS.jump(0); menuS.target = 1;
    mark('menu'); navigator.vibrate?.(14);
  }
  function closeMenu() { if (!menu) return; menu = null; removeBtn.style.display = 'none'; }
  removeBtn.addEventListener('click', () => { const p = menu; closeMenu(); if (p) removePin(p); });

  /* ---------- tap a pin to jump, drag it down to take that slice into a reply ---------- */
  const phraseEnd = (t) => { const next = starts.find((s) => s > t + 1.5); return Math.min(DUR, next ?? DUR, t + 10); };
  function bindTag(p) {
    p.tag.addEventListener('pointerdown', (e) => { p.tag.setPointerCapture(e.pointerId); drag = { p, from: toStage(e), at: toStage(e), moved: false, since: now, held: false }; });
    p.tag.addEventListener('contextmenu', (e) => e.preventDefault());
    p.tag.addEventListener('pointermove', (e) => {
      if (!drag || drag.p !== p || drag.held) return; drag.at = toStage(e);
      if (!drag.moved && Math.hypot(drag.at.x - drag.from.x, drag.at.y - drag.from.y) > 9) {
        drag.moved = true; quote = { time: p.time, end: phraseEnd(p.time), label: p.label }; quoteState = 'dragging';
        slice.querySelector('b').textContent = `${C.fmt(p.time)}  ${p.label}`;
        slice.style.display = 'block'; slice.querySelector('button').style.display = 'none';
        sl.x.jump(pinX(p.time)); sl.y.jump(waveY()); sl.w.jump(((quote.end - p.time) / DUR) * WAVE.w); sl.a.jump(0.35); sl.a.target = 1; sl.w.target = 168;
        mark('pick');
      }
    });
    const drop = () => {
      if (!drag || drag.p !== p) return;
      if (drag.held) { drag = null; return; }
      if (!drag.moved) { focusPin = p; layoutTags(); playFrom(p.time); }
      else if (drag.at.y > 660 - lift_.value) { quoteState = 'docked'; dockH.target = 58; scroll.target = -62; mark('dock'); }
      else { quoteState = 'returning'; }
      drag = null;
    };
    p.tag.addEventListener('pointerup', drop); p.tag.addEventListener('pointercancel', () => { if (drag) { drag = null; if (quoteState === 'dragging') quoteState = 'returning'; } });
    p.tag.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); focusPin = p; layoutTags(); playFrom(p.time); }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removePin(p); }
    });
  }
  function clearQuote() { quote = null; quoteState = 'none'; slice.style.display = 'none'; dockH.target = 0; scroll.target = sentList.length ? tailScroll() : 0; }
  slice.querySelector('button').addEventListener('click', clearQuote);

  function send() {
    const text = input.value.trim(); if (!text) return;
    const q = quoteState === 'docked' ? quote : null; pause();
    const el = document.createElement('div'); el.className = `msg out sent${q ? ' quoted' : ''}`;
    const m = { el, quote: q, pop: sp(0, 260, 23) }; m.pop.target = 1; springs.push(m.pop);
    if (q) {
      const part = document.createElement('div'); part.className = 'sentslice'; part.tabIndex = 0; part.setAttribute('role', 'button'); part.setAttribute('aria-label', `Play the quoted moment, ${q.label}`);
      const title = document.createElement('b'); title.textContent = `${C.fmt(q.time)}  ${q.label}`; m.canvas = document.createElement('canvas');
      part.append(title, m.canvas); el.append(part);
      const replay = () => { scroll.target = tailScroll(); playFrom(q.time, q.end); };
      part.addEventListener('click', replay); part.addEventListener('keydown', (e) => { if (e.key === 'Enter') replay(); });
      if (!sentQuote) { el.id = 'sent'; part.id = 'sentslice'; }
    }
    const body = document.createElement('span'); body.textContent = text; const stamp = document.createElement('small'); stamp.textContent = '20:44 ✓✓';
    el.append(body, stamp); tail.append(el); sentList.push(m);
    if (q && !sentQuote) { sentQuote = q; sentAt = now; tail.append(answer); } // the group answers the first quoted reply
    input.value = ''; if (q) clearQuote(); scroll.target = tailScroll(); input.blur(); mark('send');
  }
  /* keep the newest message above the composer */
  const tailScroll = () => Math.min(-158, 790 - (694 + tail.offsetHeight + (sentAt !== null && answer.style.display !== 'block' ? 62 : 0)));
  sendBtn.addEventListener('pointerdown', (e) => e.preventDefault()); // do not drop the keyboard before the click lands
  slice.querySelector('button').addEventListener('pointerdown', (e) => e.preventDefault());
  sendBtn.addEventListener('click', send);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); send(); } });

  /* ---------- drawing ---------- */
  function fit(c, w, h) {
    const r = 3; const W = Math.max(1, Math.round(w * r)); const H = Math.max(1, Math.round(h * r));
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; c.style.width = `${w}px`; c.style.height = `${h}px`; }
    const x = c.getContext('2d'); x.setTransform(r, 0, 0, r, 0, 0); x.clearRect(0, 0, w, h); return x;
  }
  const bar = (x, px, py, w, h, color) => { x.fillStyle = color; x.beginPath(); x.roundRect(px - w / 2, py - h / 2, w, h, w / 2); x.fill(); };

  function drawBubbleWave() {
    const x = fit(bw, WAVE.w, WAVE.h); const n = N / 4;
    for (let i = 0; i < n; i += 1) {
      const a = (bars[i * 4] + bars[i * 4 + 1] + bars[i * 4 + 2] + bars[i * 4 + 3]) / 4;
      const px = ((i + 0.5) / n) * WAVE.w; const t = ((i + 0.5) / n) * DUR; let up = 0;
      if (ripple) { const age = (now - ripple.at) / 1000; const d = Math.abs(px - ripple.x) - age * 250; up = Math.exp(-(d * d) / 240) * Math.max(0, 1 - age / 0.8); }
      const live = playing && Math.abs(t - time) < 2 ? (2 - Math.abs(t - time)) * 3.2 * Math.abs(Math.sin(now / 95 + i * 1.7)) : 0;
      const quoted = quote && t >= quote.time && t <= quote.end;
      x.globalAlpha = quoted ? 0.2 : 1; // the slice leaves a quiet gap behind while you carry it
      bar(x, px, WAVE.h / 2, 2.7, 3 + a * 26 + up * 13 + live, up > 0.22 ? ink.pin : (time > 0 && t <= time ? ink.played : ink.rest));
    }
    x.globalAlpha = 1;
    bw.style.opacity = morph.style.display === 'block' && (mode === 'scrub' || mode === 'naming') ? 1 - 0.85 * clamp(zoom.value * 2, 0, 1) : 1;
  }

  // The bubble's own bars travel into the magnified window.
  function drawGlassWave(g) {
    const x = fit(cv, g.w, g.h); const z = clamp(zoom.value, 0, 1.05); const t = head.value;
    const cy = g.h / 2 - 13 * z; const SPAN = 9; const alpha = clamp(waveA.value, 0, 1);
    for (let i = 0; i < N; i += 1) {
      const bt = ((i + 0.5) / N) * DUR;
      const small = (bt / DUR) * WAVE.w + (g.w - WAVE.w) / 2; const big = g.w / 2 + ((bt - t) / SPAN) * g.w;
      const px = small + (big - small) * z; if (px < -6 || px > g.w + 6) continue;
      x.globalAlpha = clamp(Math.min(px - 12, g.w - 12 - px) / 54, 0, 1) * alpha;
      const swell = 1 + 0.28 * z * Math.exp(-(((px - g.w / 2) / 34) ** 2));
      bar(x, px, cy, 1.1 + 2.7 * z, (3 + bars[i] * (26 + 22 * z)) * swell, bt < t ? ink.played : ink.glass);
    }
    starts.forEach((s) => { const px = g.w / 2 + ((s - t) / SPAN) * g.w; if (px < 22 || px > g.w - 22) return; x.globalAlpha = alpha * z; bar(x, px, cy + 38, 5, 5, ink.pin); });
    x.globalAlpha = alpha * z; bar(x, g.w / 2, cy, 2.5, 66, ink.pin);
    const age = (now - squashAt) / 1000; const wob = age < 0.45 ? Math.sin(age * 30) * Math.exp(-age * 9) : 0;
    const rad = 7.5 + (draft && draft.snapped ? 1.5 : 0);
    x.shadowColor = ink.pin; x.shadowBlur = draft && draft.snapped ? 16 : 6;
    x.fillStyle = ink.pin; x.strokeStyle = ink.rim; x.lineWidth = 2; x.beginPath();
    x.ellipse(g.w / 2, cy - 33, rad * (1 + wob * 0.75), rad * (1 - wob * 0.45), 0, 0, 7); x.fill(); x.stroke();
    x.shadowBlur = 0; x.globalAlpha = 1;
  }

  function drawSlice(canvas, q, w, progress) {
    const x = fit(canvas, w, 20); const n = Math.max(4, Math.floor(w / 5));
    for (let i = 0; i < n; i += 1) {
      const a = Math.floor((q.time + ((q.end - q.time) * i) / n) * C.RATE); const b = Math.floor((q.time + ((q.end - q.time) * (i + 1)) / n) * C.RATE);
      bar(x, i * 5 + 2, 10, 2.6, 3 + mean(a, b) * 17, i / n < progress ? ink.pin : ink.slice);
    }
  }

  function frame(dt) {
    now += dt * 1000;
    if (press && mode === 'idle' && now - press.at >= HOLD) lift();
    if (drag && !drag.moved && !drag.held && now - drag.since >= LONG) { drag.held = true; openMenu(drag.p); }
    const focused = field();
    kbS.target = DRAWN && focused ? 1 : 0;
    lift_.target = focused !== input ? 0 : DRAWN ? KB_LIFT : covered();
    springs.forEach((s) => (REDUCED ? s.jump(s.target) : s.step(dt)));
    if (playing) {
      time = player && !player.paused ? player.currentTime : time + dt;
      if (until !== null && time >= until) { time = until; until = null; pause(); }
      else if (time >= DUR) { time = 0; pause(); }
    }
    if (mode === 'closing') {
      if (now - closingAt > 240) glassA.target = 0;
      if (now - closingAt > 460) { morph.style.display = 'none'; mode = 'idle'; }
    }

    /* the name field folds into a dot, which drops straight onto its moment */
    if (falling && now >= falling.at) {
      if (!falling.from) {
        falling.from = { x: box.x.value + box.w.value / 2, y: box.y.value + box.h.value / 2 };
        morph.style.display = 'none'; glassA.jump(0); mode = 'falling';
        falling.el = document.createElement('div'); falling.el.className = 'pin'; $('#pins').append(falling.el);
      }
      const k = REDUCED ? 1 : clamp((now - falling.at) / 400, 0, 1);
      const to = { x: pinX(falling.time + 0.5), y: waveY() + 2 };
      const px = falling.from.x + (to.x - falling.from.x) * (k * k * (3 - 2 * k)); const py = falling.from.y + (to.y - falling.from.y) * k * k;
      falling.el.style.translate = `${px}px ${py}px`; falling.el.style.scale = `${1 - 0.22 * k} ${1 + 0.34 * k}`;
      if (k >= 1) {
        falling.el.remove(); const p = { time: falling.time, label: falling.label, landed: now };
        addPin(p); ripple = { at: now, x: to.x - WAVE.x }; falling = null; mode = 'idle'; mark('land');
      }
    }
    const playingPin = playing ? C.activePin(pins, time) : null;
    if (playingPin && playingPin !== focusPin) { focusPin = playingPin; layoutTags(); }
    pins.forEach((p) => {
      p.pop.step(dt); p.left.step(dt); if (REDUCED) p.left.jump(p.left.target); p.tag.style.left = `${p.left.value}px`;
      p.el.style.opacity = clamp((waveY() - 142) / 34, 0, 1); // pins leave with the bubble as it scrolls under the header
      const age = (now - p.landed) / 1000; const wob = age < 0.7 ? Math.sin(age * 24) * Math.exp(-age * 8) : 0;
      const active = playing && C.activePin(pins, time) === p;
      p.el.style.translate = `${pinX(p.time + 0.5)}px ${waveY() + 2}px`; p.el.style.scale = `${(active ? 1.25 : 1) + wob * 0.5} ${(active ? 1.25 : 1) - wob * 0.4}`;
      p.tag.style.scale = `${Math.max(0, p.pop.value)}`; p.tag.classList.toggle('on', !!active);
    });

    const g = Object.fromEntries(Object.entries(box).map(([k, s]) => [k, s.value]));
    if (morph.style.display === 'block') {
      Object.assign(morph.style, { left: `${g.x}px`, top: `${g.y}px`, width: `${Math.max(1, g.w)}px`, height: `${Math.max(1, g.h)}px`, borderRadius: `${clamp(g.r, 0, Math.max(0, g.h / 2))}px`, opacity: clamp(glassA.value * 1.4, 0, 1) });
      morph.style.background = mode === 'folding' && nameA.value < 0.45 ? `rgba(${ink.pinRgb},${clamp(1 - nameA.value * 2.2, 0, 1)})` : '';
      drawGlassWave(g); readout.style.opacity = clamp(readA.value, 0, 1);
      if (draft) {
        readout.classList.toggle('snapped', draft.snapped); readout.querySelector('b').textContent = C.fmt(draft.time);
        readout.querySelector('span').textContent = draft.snapped ? 'Phrase start' : 'Slide to aim';
      }
      const na = clamp(nameA.value, 0, 1);
      Object.assign(namer.style, { opacity: na, filter: `blur(${(1 - na) * 7}px)`, transform: `scale(${(0.86 + 0.14 * na) * Math.min(1, Math.max(0, g.w) / NAMER.w, Math.max(0, g.h) / NAMER.h)})`, visibility: na > 0.02 ? 'visible' : 'hidden' });
    }
    const d = clamp(dim.value, 0, 1);
    veil.style.backdropFilter = d > 0.01 ? `blur(${d * 6}px)` : 'none'; veil.style.background = `rgba(${ink.veil},${d * 0.34})`;

    /* chat scrolls as one piece; the hit area follows it */
    const sy = offset();
    $('#chat').style.translate = `0 ${sy}px`; hit.style.translate = `0 ${sy}px`;
    hit.style.visibility = waveY() < 150 ? 'hidden' : 'visible';

    /* composer grows to receive the slice */
    const h = Math.max(0, dockH.value);
    const up = lift_.value;
    $('#plus').style.translate = `0 ${-up}px`; sendBtn.style.translate = `0 ${-up}px`;
    Object.assign(composer.style, { top: `${804 - h - up}px`, height: `${42 + h}px`, borderRadius: `${21 + Math.min(3, h / 18)}px` });
    sendBtn.classList.toggle('ready', !!input.value.trim());

    /* keyboard */
    const kv = clamp(kbS.value, 0, 1.02);
    Object.assign(kbEl.style, { transform: `translateY(${(1 - kv) * 112}%)`, visibility: kv > 0.01 ? 'visible' : 'hidden' });
    if (focused) kb.setReturn(focused === own ? 'done' : 'send', !!focused.value.trim());
    kb.frame(now);

    /* remove pill and notices */
    if (menu) {
      const mw = removeBtn.offsetWidth;
      Object.assign(removeBtn.style, { left: `${clamp(menu.left.value + menu.tag.offsetWidth / 2 - mw / 2, 171, 549 - mw)}px`, top: `${521 + offset()}px`, opacity: clamp(menuS.value, 0, 1), scale: `${0.8 + 0.2 * menuS.value}` });
    }
    toastS.target = now - toastAt < 2600 ? 1 : 0;
    Object.assign(toast.style, { opacity: clamp(toastS.value, 0, 1), translate: `0 ${(1 - toastS.value) * -10}px`, visibility: toastS.value > 0.02 ? 'visible' : 'hidden' });

    /* the carried slice: from the waveform, under your finger, into the composer */
    if (quote && quoteState !== 'none') {
      const w0 = sl.w.value;
      if (quoteState === 'dragging') { sl.x.target = drag.at.x - w0 / 2; sl.y.target = drag.at.y - 62; sl.tilt.target = clamp(sl.x.velocity * 0.006, -5, 5); }
      if (quoteState === 'docked') { sl.x.target = 229; sl.y.target = 812 - h; sl.w.target = 262; sl.tilt.target = 0; slice.querySelector('button').style.display = h > 40 ? 'block' : 'none'; }
      if (quoteState === 'returning') {
        sl.x.target = pinX(quote.time); sl.y.target = waveY(); sl.w.target = ((quote.end - quote.time) / DUR) * WAVE.w; sl.tilt.target = 0; sl.a.target = 0;
        if (sl.a.value < 0.05) clearQuote();
      }
      if (quote) {
        Object.assign(slice.style, { translate: `${sl.x.value}px ${sl.y.value - (quoteState === 'docked' ? up : 0)}px`, width: `${Math.max(20, w0)}px`, rotate: `${sl.tilt.value}deg`, opacity: clamp(sl.a.value, 0, 1) });
        drawSlice(slice.querySelector('canvas'), quote, Math.max(20, w0 - 22), 0);
      }
    }

    /* sent messages, then the group answers */
    sentList.forEach((m) => {
      const v = m.pop.value; m.el.style.opacity = clamp(v, 0, 1); m.el.style.transform = `translateY(${(1 - v) * 54}px) scale(${0.9 + 0.1 * v})`;
      if (!m.quote) return;
      const q = m.quote; const progress = playing && time >= q.time && time <= q.end ? clamp((time - q.time) / (q.end - q.time), 0, 1) : 0;
      drawSlice(m.canvas, q, 228, progress);
    });
    if (sentAt !== null) {
      const since = now - sentAt;
      if (since > 900) {
        if (answer.style.display !== 'block') { answer.style.display = 'block'; answerS.jump(0); answerS.target = 1; if (!focused) scroll.target = tailScroll(); }
        answer.style.opacity = clamp(answerS.value, 0, 1); answer.style.transform = `scale(${0.85 + 0.15 * answerS.value})`;
        const box2 = answer.querySelector('span');
        if (since < 2000) box2.querySelectorAll('i').forEach((dot, i) => { dot.style.translate = `0 ${-3.5 * Math.max(0, Math.sin(now / 130 - i * 0.9))}px`; });
        else if (box2.dataset.done !== '1') { box2.dataset.done = '1'; box2.textContent = 'Friday works for me 👍'; answerS.velocity = 3; mark('answer'); }
      }
    }

    /* while playing, the header becomes a now-playing strip */
    nowS.target = playing ? 1 : 0;
    const n = clamp(nowS.value, 0, 1);
    Object.assign($('#header .title').style, { opacity: clamp(1 - n * 2.4, 0, 1), transform: `translateY(${-9 * n}px)` });
    Object.assign($('#header .now').style, { opacity: clamp((n - 0.42) * 1.75, 0, 1), transform: `translateY(${9 * (1 - n)}px)` });
    if (playing) {
      const a = C.activePin(pins, time);
      $('#header .now b').textContent = a ? a.label : 'Voice note'; $('#header .now small').textContent = `${C.fmt(time)} · Clara`;
      $('#header .now s').style.width = `${(time / DUR) * 100}%`;
    }
    $('#voice .dur').textContent = time > 0 ? `${C.fmt(time)} / ${C.fmt(DUR)}` : C.fmt(DUR);
    drawBubbleWave();
  }

  window.VoicePins = {
    frame, events, starts, duration: DUR, numbers: () => { kb.turn('123', 'num', now); mark('key'); },
    state: () => ({ mode, draft, playing, time, quote: quoteState, sent: !!sentQuote, messages: sentList.length, until, keyboard: kbS.target, pins: pins.map((p) => ({ time: p.time, label: p.label })) }),
  };
  const scale = () => { stage.style.transform = `translate(-50%,-50%) scale(${CAPTURE ? 1 : Math.min(innerWidth / 440, innerHeight / 900)})`; };
  addEventListener('resize', () => { if (document.activeElement?.tagName !== 'INPUT') scale(); }); scale();
  if (CAPTURE) frame(0);
  else { let last; const loop = (t) => { frame(Math.min(0.05, (t - (last ?? t)) / 1000)); last = t; requestAnimationFrame(loop); }; requestAnimationFrame(loop); }
}());
