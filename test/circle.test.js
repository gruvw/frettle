// The circle of fifths (circleWedges, chordWedge, circleRelative,
// circleStep): which chords sit where, which are the scale's, how they are
// named, and where its buttons lead.
const test = require('node:test');
const assert = require('node:assert');
require('./frettle.js');
render = () => {};   // no page here

const scale = (root, type, sevenths = false) => {
  state = loadState(null);
  state.scale = { ...state.scale, on: true, root, type, letter: null };
  state.sevenths = sevenths;
  return currentScale();
};
const ring = (wedges, r) => wedges.filter((w) => w.ring === r).map((w) => w.name);
const own = (wedges) => wedges.filter((w) => w.own).map((w) => `${w.name} ${w.num}${w.tonic ? ' (tonic)' : ''}`);

test('three rings of 12, C at the top, a fifth apart clockwise', () => {
  const w = circleWedges(scale(0, 'major'), false);
  assert.strictEqual(w.length, 36);
  assert.deepStrictEqual(ring(w, 0), ['C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'D♭', 'A♭', 'E♭', 'B♭', 'F']);
  assert.deepStrictEqual(ring(w, 1), ['Am', 'Em', 'Bm', 'F♯m', 'C♯m', 'G♯m', 'D♯m', 'B♭m', 'Fm', 'Cm', 'Gm', 'Dm']);
  assert.deepStrictEqual(w.filter((x) => x.alt).map((x) => `${x.name}/${x.alt}`), ['B/C♭', 'F♯/G♭', 'D♭/C♯']);
});

test("the scale's chords highlighted with their numerals, its own chord the tonic", () => {
  assert.deepStrictEqual(own(circleWedges(scale(2, 'major'), false)), ['G IV', 'Em ii', 'D I (tonic)', 'Bm vi', 'C♯° vii°', 'A V', 'F♯m iii']);
  assert.deepStrictEqual(own(circleWedges(scale(4, 'dorian'), false)), ['G ♭III', 'Em i (tonic)', 'D ♭VII', 'Bm v', 'C♯° vi°', 'A IV', 'F♯m ii']);
});

test('with 7ths: the same wedges select the seventh chords', () => {
  const w = circleWedges(scale(2, 'major', true), true).filter((x) => x.own);
  assert.deepStrictEqual(w.map((x) => x.symbol), ['Gmaj7', 'Em7', 'Dmaj7', 'Bm7', 'C♯m7♭5', 'A7', 'F♯m7']);
  assert.ok(w.every((x) => !x.name.includes('7')), 'the wedges show no suffixes');
});

test('every wedge named as its chord is: on a scale note, as the scale spells it', () => {
  const w = circleWedges(scale(1, 'harmonic-minor', true), true);
  assert.deepStrictEqual(own(w), ['A ♭VI', 'F♯m iv', 'C♯m i (tonic)', 'D♯° iiø', 'B♯° vii°', 'G♯ V']);
  // C major and E♭ major are not the scale's chords, but their roots are its B♯ and D♯
  assert.deepStrictEqual(ring(w, 0), ['B♯', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯', 'G♯', 'D♯', 'B♭', 'F']);
  // a tap gives the chord the wedge says
  for (const x of w) {
    updateChord({ root: x.root, type: x.type });
    assert.strictEqual(currentChord().rootName + ['', 'm', '°'][x.ring], x.name);
  }
});

test('a chord lives on the wedge of its root and triad, whatever its extensions or bass', () => {
  const at = (root, type) => { scale(0, 'major'); updateChord({ root, type }); return chordWedge(currentChord()); };
  assert.deepStrictEqual(at(7, '9'), { i: 1, ring: 0 });
  assert.deepStrictEqual(at(2, 'm7'), { i: 11, ring: 1 });   // under F, its relative major
  assert.deepStrictEqual(at(11, 'm7b5'), { i: 0, ring: 2 });
  assert.strictEqual(at(7, 'sus4'), null);
  assert.strictEqual(at(0, 'aug'), null);
});

test('the related-scale button: the pair with the same notes, a mode its major, else the plain major or minor', () => {
  const rel = (root, type) => { const r = circleRelative(scale(root, type)); return r && r.label; };
  assert.strictEqual(rel(2, 'major'), 'B minor');
  assert.strictEqual(rel(11, 'minor'), 'D major');
  assert.strictEqual(rel(4, 'dorian'), 'D major');
  assert.strictEqual(rel(11, 'locrian'), 'C major');
  assert.strictEqual(rel(0, 'major-pentatonic'), 'A min. pent');
  assert.strictEqual(rel(9, 'blues'), 'C maj. blues');
  assert.strictEqual(rel(1, 'major'), 'B♭ minor');   // D♭ major
  assert.strictEqual(rel(0, 'double-harmonic-minor'), 'G dbl. harm. maj');
  assert.strictEqual(rel(7, 'double-harmonic-major'), 'C dbl. harm. min');
  // other scales: the plain major or minor on the root, by the scale's 3rd
  assert.strictEqual(rel(1, 'harmonic-minor'), 'C♯ minor');
  assert.strictEqual(rel(1, 'melodic-minor'), 'C♯ minor');
  assert.strictEqual(rel(8, 'phrygian-dominant'), 'A♭ major');
  assert.strictEqual(rel(6, 'hirajoshi'), 'F♯ minor');
  assert.strictEqual(rel(0, 'whole-tone'), 'C major');
  assert.strictEqual(rel(0, 'dim-wh'), 'C minor');
});

test('the arrows: a fifth lower and higher, the same scale type, usual names', () => {
  const step = (root, type) => [-1, 1].map((d) => circleStep(scale(root, type), d).name).join(' ');
  assert.strictEqual(step(0, 'major'), 'F G');
  assert.strictEqual(step(6, 'major'), 'B D♭');
  assert.strictEqual(step(4, 'dorian'), 'A B');
});

test("the root's wedge marked even when no chord of the row sits there", () => {
  const tonic = (root, type, sevenths) => circleWedges(scale(root, type, sevenths), sevenths).filter((w) => w.tonic).map((w) => `${w.name}${w.own ? '' : ' (not in the row)'}`);
  assert.deepStrictEqual(tonic(6, 'hirajoshi', false), ['F♯m']);
  assert.deepStrictEqual(tonic(6, 'hirajoshi', true), ['F♯m (not in the row)']);
  assert.deepStrictEqual(tonic(0, 'whole-tone', false), ['C (not in the row)']);   // an augmented triad: its 3rd is major
});

test('with no scale: no highlights, and a wedge leads to its key', () => {
  state = loadState(null);
  state.scale.on = false;
  const w = circleWedges(null, false);
  assert.ok(!w.some((x) => x.own || x.tonic));
  const key = (i, ring) => { const k = wedgeKey(w[i * 3 + ring]); return `${k.root} ${k.type}`; };
  assert.strictEqual(key(2, 0), '2 major');   // D
  assert.strictEqual(key(2, 1), '11 minor');   // Bm: B minor
  assert.strictEqual(key(2, 2), '2 major');   // C♯°: D major's
});

test('a scale note lights the key\'s chord on it, else the outer wedge of its name', () => {
  state = loadState(null);
  const lit = (root, type, sevenths = false) => {
    Object.assign(state.scale, { on: true, root, type }, letterPair(null));
    const sc = currentScale(), w = circleWedges(sc, sevenths);
    return scalePitches(sc).map((m) => w[noteWedge(w, mod12(m))].name).join(' ');
  };
  const starts = (s, x) => assert.ok(s.startsWith(x), `${s} / ${x}`);
  starts(lit(9, 'major'), 'A Bm C♯m D E F♯m G♯°');
  starts(lit(9, 'major', true), 'A Bm C♯m D E F♯m G♯°');
  starts(lit(9, 'minor'), 'Am B° C Dm Em F G');
  starts(lit(9, 'harmonic-minor'), 'Am B° C Dm E F G♯°');   // no augmented wedge: C's outer one
  starts(lit(9, 'minor-pentatonic'), 'Am C D E G');
  starts(lit(9, 'blues'), 'Am C D');
});
test('every note of every scale lights a wedge on that note, the root the marked one', () => {
  state = loadState(null);
  for (const def of ALL_SCALES) for (let root = 0; root < 12; root++) for (const sevenths of [false, true]) {
    Object.assign(state.scale, { on: true, root, type: def.id }, letterPair(null));
    const sc = currentScale(), w = circleWedges(sc, sevenths);
    for (const m of scalePitches(sc)) assert.strictEqual(w[noteWedge(w, mod12(m))].root, mod12(m));
    assert.ok(w[noteWedge(w, root)].tonic, `${def.id} ${root}`);
  }
});
