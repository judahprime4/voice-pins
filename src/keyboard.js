/* On-screen keyboard for desktop viewing and video capture, drawn to behave like a phone's own: a neutral raised key as text arrives, no hand or finger.
   This is scene chrome for desktop and recording. A real client keeps the system keyboard. */
(function () {
  const PAGES = {
    abc: [[...'qwertyuiop'], [...'asdfghjkl'], ['shift', ...'zxcvbnm', 'back'], ['123', 'space', 'return']],
    num: [[...'1234567890'], [...'-/:;()$&@"'], ['.', ',', '?', '!', "'", 'back'], ['ABC', 'space', 'return']],
  };
  const TOP = [10, 63, 116, 169];
  const FACE = { shift: '⇧', back: '⌫', space: 'space' };
  const PRESS = 130; // ms a key shows as pressed

  function create(root, onKey) {
    const SVG = 'http://www.w3.org/2000/svg';
    const rows = document.createElement('div'); const pop = document.createElementNS(SVG, 'svg'); pop.id = 'keypop';
    const shape = document.createElementNS(SVG, 'path'); const letter = document.createElementNS(SVG, 'text');
    pop.setAttribute('width', '402'); pop.setAttribute('height', '100'); pop.setAttribute('aria-hidden', 'true');
    letter.setAttribute('y', '34'); letter.setAttribute('text-anchor', 'middle'); pop.append(shape, letter);
    root.append(rows, pop);
    let page = ''; let caps = true; let go = { label: 'return', ready: false }; let keys = new Map(); let lit = new Map(); let popped = null; let pending = null;

    function label(id, el) {
      if (id === 'return') { el.textContent = go.label; el.classList.toggle('go', go.ready); return; }
      el.textContent = FACE[id] ?? (page === 'abc' && id.length === 1 && caps ? id.toUpperCase() : id);
      if (id === 'shift') el.classList.toggle('held', caps);
    }
    /* Both pages are built once and toggled, so switching never repaints a half-built keyboard. */
    const sheets = Object.fromEntries(Object.entries(PAGES).map(([name, lines]) => {
      const sheet = document.createElement('div'); sheet.className = 'sheet'; const map = new Map();
      lines.forEach((ids, r) => {
        const row = document.createElement('div'); row.className = 'kr'; row.style.top = `${TOP[r]}px`;
        ids.forEach((id) => {
          const el = document.createElement('button'); el.type = 'button'; el.tabIndex = -1; el.dataset.key = id;
          el.className = `key${['shift', 'back'].includes(id) ? ' fn' : ''}${['123', 'ABC', 'return'].includes(id) ? ' fn wide' : ''}${id === 'space' ? ' space' : ''}`;
          row.append(el); map.set(id, el);
        });
        sheet.append(row);
      });
      rows.append(sheet); return [name, { sheet, map }];
    }));
    const relabel = () => keys.forEach((el, id) => label(id, el));
    function show(next) {
      pending = null; if (next === page) return;
      page = next; keys = sheets[page].map; lit = new Map(); popped = null;
      Object.entries(sheets).forEach(([name, v]) => { v.sheet.style.visibility = name === page ? 'visible' : 'hidden'; });
      relabel();
    }
    show('abc');

    root.addEventListener('pointerdown', (e) => {
      e.preventDefault(); // the field keeps focus while keys are tapped
      const el = e.target.closest('.key'); if (!el) return;
      const id = el.dataset.key; onKey(id.length === 1 && page === 'abc' && caps ? id.toUpperCase() : id);
    });

    return {
      /* light the key for a character or named key, switching pages if it lives on the other one */
      flash(value, now) {
        let id = value.length === 1 ? value.toLowerCase() : value;
        if (id === ' ') id = 'space';
        const has = (p) => PAGES[p].some((r) => r.includes(id));
        if (pending) show(pending.to);
        if (!has(page)) { if (!has(page === 'abc' ? 'num' : 'abc')) return; show(page === 'abc' ? 'num' : 'abc'); }
        lit.set(id, now); if (id.length === 1) popped = { id, text: value, at: now };
      },
      page(next) { show(next); },
      /* press the page key, let it light, then change page */
      turn(id, to, now) { show(page); lit.set(id, now); pending = { to, at: now + 130 }; },
      get caps() { return caps; },
      setCaps(on) { if (on === caps) return; caps = on; relabel(); },
      setReturn(text, ready) { if (text === go.label && ready === go.ready) return; go = { label: text, ready }; const el = keys.get('return'); if (el) label('return', el); },
      frame(now) {
        if (pending && now >= pending.at) show(pending.to);
        keys.forEach((el, id) => { const at = lit.get(id); el.classList.toggle('down', at !== undefined && now - at < PRESS); });
        const el = popped && keys.get(popped.id);
        if (!el || now - popped.at >= PRESS) { pop.style.display = 'none'; return; }
        const x = el.offsetLeft + el.offsetParent.offsetLeft; const w = el.offsetWidth; const y = el.offsetParent.offsetTop;
        const { d, middle } = callout(x, w);
        pop.style.display = 'block'; pop.style.top = `${y - RISE}px`;
        shape.setAttribute('d', d); letter.setAttribute('x', middle); letter.textContent = popped.text;
      },
    };
  }
  /* The raised key as one shape: a wide head that narrows into the key being pressed.
     On the first and last key of the top row the outer side stays straight. */
  const RISE = 56;
  function callout(x, w) {
    const wide = w + 22; const flushLeft = x < 12; const flushRight = x + w > 390;
    const l = flushLeft ? x : flushRight ? x + w - wide : x - 11; const r = l + wide; const end = RISE + 42; const right = x + w;
    return {
      middle: l + wide / 2,
      d: `M${l + 11} 0H${r - 11}Q${r} 0 ${r} 11V40C${r} 50 ${right} 49 ${right} 60V${end - 7}Q${right} ${end} ${right - 7} ${end}`
        + `H${x + 7}Q${x} ${end} ${x} ${end - 7}V60C${x} 49 ${l} 50 ${l} 40V11Q${l} 0 ${l + 11} 0Z`,
    };
  }
  window.VoiceKeyboard = { create };
}());
