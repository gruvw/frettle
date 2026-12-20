// linkSummary (Copy text, and the share sheet's text): a chord shared alone
// with its instrument adds its frets; with the scale or the chord list,
// without the instrument, or on a piano, just its name.
const test = require('node:test');
const assert = require('node:assert');
require('./frettle.js');

const fresh = (more = {}) => {
  state = loadState(null);   // the defaults: a guitar in standard tuning
  Object.assign(state, more);
  state.chord = { on: true, root: 0, type: 'maj' };
  return state;
};
const only = { neck: true, chord: true, scale: false, recent: false };
const copied = (choice = only) => linkSummary(choice);

test('the chord alone with its instrument: its frets too', () => {
  fresh();
  assert.strictEqual(copied(), 'Guitar C chord: x32010');
  state.shape = currentChord().shapes.length - 1;   // frets past 9: space-separated
  assert.match(copied(), /^Guitar C chord: (x|\d+)( (x|\d+)){5}$/);
});

test('with the scale, the chord list, or without the instrument: the name alone', () => {
  fresh();
  state.scale = { ...state.scale, on: true, root: 0, type: 'major' };
  state.list = [{ root: 0, type: 'maj', shapes: {} }];
  assert.strictEqual(copied({ ...only, scale: true }), 'Guitar C over C major scale');
  assert.strictEqual(copied({ ...only, recent: true }), 'Guitar C chord\nChords: C');
  assert.strictEqual(copied({ ...only, neck: false }), 'C chord');
});

test('on a piano: the name alone', () => {
  fresh({ instrument: 'piano' });
  assert.strictEqual(copied(), 'Piano C chord');
});
