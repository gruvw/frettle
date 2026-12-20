// Picking the chord on screen again from its menus (root, type, a triad
// chip) changes nothing: the shape chosen, and so its bass, stay.
const test = require('node:test');
const assert = require('node:assert');
require('./frettle.js');
render = () => {};   // no page here

const shown = () => { const c = currentChord(); return `${c.symbol} ${fretsText(c.shape.frets)}`; };
function ukuleleAOverE() {
  state = loadState(null);
  state.instrument = 'ukulele';
  updateChord({ root: 9, type: 'maj' });
  state.inversion[state.instrument] = 'any';
  state.shape = currentChord().shapes.findIndex((s) => fretsText(s.frets) === '2-4-0-4');
  assert.strictEqual(shown(), 'A/E 2-4-0-4');
}

test('the same root picked again: the shape stays', () => {
  ukuleleAOverE();
  updateChord({ root: 9 });
  assert.strictEqual(shown(), 'A/E 2-4-0-4');
});

test('the same type picked again: the shape stays', () => {
  ukuleleAOverE();
  updateChord({ type: 'maj' });
  assert.strictEqual(shown(), 'A/E 2-4-0-4');
});

test('the same chord from a triad chip: the shape stays', () => {
  ukuleleAOverE();
  updateChord({ root: 9, type: 'maj' });
  assert.strictEqual(shown(), 'A/E 2-4-0-4');
});

test('another root: a new chord, from its home shape', () => {
  ukuleleAOverE();
  updateChord({ root: 7 });
  assert.notStrictEqual(currentChord().shape, null);
  assert.strictEqual(state.shape, null);
});
