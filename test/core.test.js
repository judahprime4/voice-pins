const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/core');

test('finds phrase starts after real pauses only', () => {
  const amp = [...Array(40).fill(0.6), ...Array(10).fill(0.02), ...Array(40).fill(0.6), ...Array(3).fill(0.02), ...Array(20).fill(0.6)];
  assert.deepStrictEqual(C.phraseStarts(amp), [0, 2.5]);
});
test('magnet snaps only within reach', () => {
  assert.deepStrictEqual(C.snap(8.4, [0, 7.5, 15]), { time: 7.5, snapped: true });
  assert.deepStrictEqual(C.snap(11, [0, 7.5, 15]), { time: 11, snapped: false });
});
test('pins survive a round trip as plain text', () => {
  const text = C.encode([{ time: 65.7, label: 'Deadline' }, { time: 7.5, label: 'Budget' }]);
  assert.strictEqual(text, '📍 Voice Pins\n0:07 Budget\n1:05 Deadline');
  assert.deepStrictEqual(C.decode(text), [{ time: 7, label: 'Budget' }, { time: 65, label: 'Deadline' }]);
});
test('ignores ordinary messages and out-of-range pins', () => {
  assert.deepStrictEqual(C.decode('see you at 0:30'), []);
  assert.deepStrictEqual(C.decode('📍 Voice Pins\n9:00 Late', 48), []);
});
test('spring settles on its target', () => {
  const s = new C.Spring(0); s.target = 1;
  for (let i = 0; i < 180; i += 1) s.step(1 / 60);
  assert.ok(Math.abs(s.value - 1) < 0.001);
});
