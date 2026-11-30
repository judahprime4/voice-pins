/* Voice Pins core: pure logic, no DOM. Works in the browser and in Node. */
(function (root) {
  const RATE = 20; // amplitude samples per second

  // A phrase starts where sound returns after a real pause.
  function phraseStarts(amp, { rate = RATE, quiet = 0.14, minPause = 0.3 } = {}) {
    const starts = [0];
    let run = 0;
    amp.forEach((a, i) => {
      if (a < quiet) { run += 1; return; }
      if (run >= Math.round(minPause * rate)) starts.push(i / rate);
      run = 0;
    });
    return starts;
  }

  // Magnet: pull a time to the nearest phrase start if it is close enough.
  function snap(time, starts, reach = 1.6) {
    let best = null;
    for (const s of starts) {
      const d = Math.abs(s - time);
      if (d <= reach && (best === null || d < Math.abs(best - time))) best = s;
    }
    return best === null ? { time, snapped: false } : { time: best, snapped: true };
  }

  const fmt = (t) => {
    const s = Math.max(0, Math.floor(t));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };

  // Wire format: an ordinary text reply. Clients that link timestamps keep working.
  const HEADER = '📍 Voice Pins';
  const encode = (pins) => [HEADER, ...[...pins].sort((a, b) => a.time - b.time)
    .map((p) => `${fmt(p.time)} ${p.label.replace(/\s+/g, ' ').trim()}`)].join('\n');

  function decode(text, duration = Infinity) {
    const [head, ...lines] = String(text).split('\n');
    if (head !== HEADER) return [];
    return lines.map((l) => /^(\d{1,3}):([0-5]\d) (.{1,40})$/.exec(l)).filter(Boolean)
      .map((m) => ({ time: Number(m[1]) * 60 + Number(m[2]), label: m[3] }))
      .filter((p) => p.time <= duration);
  }

  function activePin(pins, time) {
    return [...pins].sort((a, b) => a.time - b.time).filter((p) => p.time <= time + 0.05).pop() || null;
  }

  // Damped spring, stepped at a fixed rate so live and recorded motion match.
  class Spring {
    constructor(value = 0, stiffness = 260, damping = 22) {
      Object.assign(this, { value, target: value, velocity: 0, stiffness, damping });
    }
    step(dt) {
      for (let left = dt; left > 0; left -= 1 / 240) {
        const h = Math.min(left, 1 / 240);
        this.velocity += (this.stiffness * (this.target - this.value) - this.damping * this.velocity) * h;
        this.value += this.velocity * h;
      }
      return this.value;
    }
    jump(v) { this.value = v; this.target = v; this.velocity = 0; }
  }

  const api = { RATE, phraseStarts, snap, fmt, encode, decode, activePin, Spring };
  if (typeof module !== 'undefined') module.exports = api; else root.PinsCore = api;
}(this));
