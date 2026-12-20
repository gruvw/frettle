// The scale description's sharps and flats (scaleAccidentals,
// accidentalsHtml): every scale's own, as its notes are shown, in
// key-signature order.
const test = require('node:test');
const assert = require('node:assert');
require('./frettle.js');

const fresh = () => { state = loadState(null); };
const accs = (root, type, letter = null) => {
  state.scale = { ...state.scale, on: true, root, type, letter };
  return accidentalsHtml(scaleAccidentals(currentScale())).replace(/<[^>]+>/g, '');
};

test('major keys and modes: their key signature', () => {
  fresh();
  assert.strictEqual(accs(0, 'major'), 'No sharps or flats');
  assert.strictEqual(accs(7, 'major'), '1 sharp: F♯');
  assert.strictEqual(accs(1, 'major'), '5 flats: B♭ E♭ A♭ D♭ G♭');
  assert.strictEqual(accs(6, 'major'), '6 sharps: F♯ C♯ G♯ D♯ A♯ E♯');
  assert.strictEqual(accs(2, 'dorian'), 'No sharps or flats');
  assert.strictEqual(accs(0, 'minor'), '3 flats: B♭ E♭ A♭');
});

test('other scales: their own notes, flats then sharps', () => {
  fresh();
  assert.strictEqual(accs(9, 'harmonic-minor'), '1 sharp: G♯');
  assert.strictEqual(accs(0, 'harmonic-minor'), '2 flats: E♭ A♭');
  assert.strictEqual(accs(2, 'harmonic-minor'), '1 flat, 1 sharp: B♭ C♯');
  assert.strictEqual(accs(0, 'melodic-minor'), '1 flat: E♭');
  assert.strictEqual(accs(2, 'phrygian-dominant'), '2 flats, 1 sharp: B♭ E♭ F♯');
  assert.strictEqual(accs(0, 'blues'), '3 flats: B♭ E♭ G♭');
  assert.strictEqual(accs(9, 'minor-pentatonic'), 'No sharps or flats');
  assert.strictEqual(accs(0, 'whole-tone'), '1 flat, 2 sharps: B♭ F♯ G♯');
});

test('a double sharp counts twice, as in a key signature', () => {
  fresh();
  assert.strictEqual(accs(8, 'major', 4), '8 sharps: F𝄪 C♯ G♯ D♯ A♯ E♯ B♯');
});

test('every scale: each altered note listed once, the counts adding up', () => {
  fresh();
  for (const def of ALL_SCALES) {
    for (let root = 0; root < 12; root++) {
      for (const name of [null, ...rootNames(root).filter(Boolean)]) {
        state.scale = { ...state.scale, on: true, root, type: def.id, letter: name && name.letter };
        const sc = currentScale();
        const { flats, sharps, marks } = scaleAccidentals(sc);
        const where = `${def.id} on ${noteText(sc.spell.root)}`;
        assert.deepStrictEqual(new Set(marks), new Set(sc.spell.notes.filter((n) => n.acc)), where);
        assert.strictEqual(flats + sharps, marks.reduce((sum, n) => sum + Math.abs(n.acc), 0), where);
      }
    }
  }
});

test('names from a capo: the sharps and flats of the notes as shown', () => {
  fresh();
  state.capo[state.instrument] = 2;
  state.nameFromCapo = true;
  assert.strictEqual(accs(9, 'major'), '1 sharp: F♯');   // A sounding, shown as G
});
