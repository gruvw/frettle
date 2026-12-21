// A chord's harmonic function in the shown key (chordFunction), for the
// chord panel's "Every note is in C major (V, dominant)": by degree, in
// major, natural minor and harmonic minor keys, for chords built on the
// key's triads with every note in the key.
const test = require('node:test');
const assert = require('node:assert');
require('./frettle.js');
render = () => {};   // no page here

const role = (scaleRoot, scaleType, root, type) => {
  state = loadState(null);
  state.scale = { ...state.scale, on: true, root: scaleRoot, type: scaleType, letter: null };
  return chordFunction(currentScale(), root, findChord(type));
};

test('major: I tonic, iii vi tonic substitutes, ii IV predominant, V vii° dominant', () => {
  const got = [[0, 'maj'], [2, 'min'], [4, 'min'], [5, 'maj'], [7, 'maj'], [9, 'min'], [11, 'dim']].map(([r, t]) => role(0, 'major', r, t));
  assert.deepStrictEqual(got, ['tonic', 'predominant', 'tonic substitute', 'predominant', 'dominant', 'tonic substitute', 'dominant']);
});

test('sevenths and extensions on the same degrees', () => {
  assert.strictEqual(role(0, 'major', 7, '7'), 'dominant');
  assert.strictEqual(role(0, 'major', 2, 'm7'), 'predominant');
  assert.strictEqual(role(0, 'major', 11, 'm7b5'), 'dominant');
  assert.strictEqual(role(0, 'major', 7, '9'), 'dominant');
});

test('natural and harmonic minor', () => {
  const minor = [[9, 'min'], [11, 'dim'], [0, 'maj'], [2, 'min'], [4, 'min'], [5, 'maj'], [7, 'maj']].map(([r, t]) => role(9, 'minor', r, t));
  assert.deepStrictEqual(minor, ['tonic', 'predominant', 'tonic substitute', 'predominant', 'modal dominant', 'predominant', 'modal dominant']);
  assert.strictEqual(role(9, 'harmonic-minor', 4, '7'), 'dominant');
  assert.strictEqual(role(9, 'harmonic-minor', 8, 'dim7'), 'dominant');
  assert.strictEqual(role(9, 'harmonic-minor', 0, 'aug'), null);   // ♭III+: no settled function
});

test('none for chords outside the key, without a triad of it, or in other scales', () => {
  assert.strictEqual(role(9, 'minor', 4, '7'), null);   // E7 has G♯, not in A natural minor
  assert.strictEqual(role(0, 'major', 10, 'maj'), null);   // B♭
  assert.strictEqual(role(0, 'major', 7, 'sus4'), null);   // no 3rd: no triad of the key
  assert.strictEqual(role(2, 'dorian', 7, 'maj'), null);
  assert.strictEqual(role(0, 'major-pentatonic', 9, 'min'), null);
});
