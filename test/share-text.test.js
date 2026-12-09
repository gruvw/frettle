/* Share's words (linkSummary: Copy text's, and the share sheet's beside
   the link): the chord shared alone with its instrument says its frets
   too; with the scale or the chord list, without the instrument, or on a
   piano, its name alone. The app's own state,
   set here as a page would load it (frettle.js runs the parts in one
   scope: `state` and linkSummary are theirs). */
const test = require('node:test');
const assert = require('node:assert');
require('./frettle.js');

const fresh = (more = {}) => {
  state = loadState(null);   // (the defaults: a guitar in standard tuning)
  Object.assign(state, more);
  state.chord = { on: true, root: 0, type: 'maj' };   // C
  return state;
};
const only = { neck: true, chord: true, scale: false, recent: false };
const copied = (choice = only) => linkSummary(choice);

test('the chord alone with its instrument: its frets too', () => {
  fresh();
  assert.strictEqual(copied(), 'Guitar C chord: x32010');
  state.shape = currentChord().shapes.length - 1;   // (frets past 9: spaced, as the dock shows them)
  assert.match(copied(), /^Guitar C chord: (x|\d+)( (x|\d+)){5}$/);
});

test('with the scale, the chord list, or without the instrument: the name alone', () => {
  fresh();
  state.scale = { ...state.scale, on: true, root: 0, type: 'major' };
  state.list = [{ root: 0, type: 'maj', shapes: {} }];   // (a chip: C)
  assert.strictEqual(copied({ ...only, scale: true }), 'Guitar C over C major scale');
  assert.strictEqual(copied({ ...only, recent: true }), 'Guitar C chord\nChords: C');
  assert.strictEqual(copied({ ...only, neck: false }), 'C chord');
});

test('on a piano: the name alone', () => {
  fresh({ instrument: 'piano' });
  assert.strictEqual(copied(), 'Piano C chord');
});
