// The scale panel's chords (scaleTriads, scaleSevenths): stacked from the
// scale's own thirds on each degree of a 7-note scale, else every chord
// of those kinds whose notes are all in the scale.
const test = require('node:test');
const assert = require('node:assert');
require('./frettle.js');
render = () => {};   // no page here

const chords = (root, type, list) => {
  state = loadState(null);
  state.scale = { ...state.scale, on: true, root, type, letter: null };
  const found = list(currentScale());
  return found && found.map((t) => `${t.num} ${t.name}${findChord(t.type).symbol}`).join(', ');
};

test('major and natural minor: a seventh chord on every degree', () => {
  assert.strictEqual(chords(0, 'major', scaleSevenths), 'I Cmaj7, ii Dm7, iii Em7, IV Fmaj7, V G7, vi Am7, viiø Bm7♭5');
  assert.strictEqual(chords(9, 'minor', scaleSevenths), 'i Am7, iiø Bm7♭5, ♭III Cmaj7, iv Dm7, v Em7, ♭VI Fmaj7, ♭VII G7');
});

test('harmonic and melodic minor: an augmented major 7th on the 3rd', () => {
  assert.strictEqual(chords(0, 'harmonic-minor', scaleSevenths), 'i Cm(maj7), iiø Dm7♭5, ♭III+ E♭maj7(♯5), iv Fm7, V G7, ♭VI A♭maj7, vii° Bdim7');
  assert.strictEqual(chords(0, 'melodic-minor', scaleSevenths), 'i Cm(maj7), ii Dm7, ♭III+ E♭maj7(♯5), IV F7, V G7, viø Am7♭5, viiø Bm7♭5');
});

test('other scales: every seventh chord whose notes are in the scale', () => {
  assert.strictEqual(chords(0, 'major-pentatonic', scaleSevenths), 'vi Am7');
  assert.strictEqual(chords(0, 'blues', scaleSevenths), 'i Cm7, iø Cm7♭5');
  assert.strictEqual(chords(0, 'chromatic', scaleSevenths), null);
});

test('triads unchanged', () => {
  assert.strictEqual(chords(0, 'major', scaleTriads), 'I C, ii Dm, iii Em, IV F, V G, vi Am, vii° Bdim');
  assert.strictEqual(chords(0, 'harmonic-minor', scaleTriads), 'i Cm, ii° Ddim, ♭III+ E♭aug, iv Fm, V G, ♭VI A♭, vii° Bdim');
});

test('every scale of seven letters, on every root: each seventh chord stacked from the scale and spelled as it', () => {
  for (const def of ALL_SCALES.filter((d) => d.steps.length === 7)) {
    for (let root = 0; root < 12; root++) {
      state = loadState(null);
      state.scale = { ...state.scale, on: true, root, type: def.id, letter: null };
      const sc = currentScale();
      if (new Set(sc.spell.notes.map((n) => n.letter)).size < 7) continue;   // (the altered scale: every chord in it instead)
      for (const t of scaleSevenths(sc)) {
        const i = sc.spell.notes.findIndex((n) => n.pc === t.root);
        const stacked = [0, 2, 4, 6].map((k) => sc.spell.notes[(i + k) % 7]);
        assert.deepStrictEqual(chordTones(t.root, findChord(t.type)).map((x) => x.pc), stacked.map((n) => n.pc), `${def.id} on ${root}: ${t.name}`);
        assert.strictEqual(t.name, noteText(sc.spell.notes[i]));
      }
    }
  }
});

test('the choice is a saved setting, triads by default', () => {
  assert.strictEqual(loadState(null).sevenths, false);
  state = loadState(null);
  state.sevenths = true;
  assert.strictEqual(loadState({ v: SAVE_VERSION, ...sharedForm(state) }).sevenths, true);
});
