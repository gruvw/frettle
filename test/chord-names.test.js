/* Chord naming (Name a chord): notes in, names out. Every chord of the
   menu is named as itself, in any inversion, and a general name (one the
   menu doesn't have, like C6(♯5)) says every note it is given. */
const test = require('node:test');
const assert = require('node:assert');
const { ALL_CHORDS, nameChord, spellChord, noteText, degreesOver, chordOf, describeChord, intervalOf, intervalDegree } = require('./frettle.js');

const mod12 = (n) => ((n % 12) + 12) % 12;
const symbol = (r) => {
  const spell = spellChord(r.root, r.def, false);
  return noteText(spell.root) + r.def.symbol + (r.bassIndex ? `/${noteText(spell.notes[r.bassIndex])}` : '');
};
// A chord's notes, its inversion's note in the bass (an octave below the
// rest; a two-note chord's close above it: a power chord's 5th past the
// octave is a 12th, C3 G4 a C(P12)); a 9th, 11th or 13th more than an
// octave above the root, as written (within it, a 2nd or a 4th: Cadd2,
// Cadd4, see closeAdded)
const voiced = (root, def, inversion) => {
  const bass = 48 + mod12(root + def.steps[inversion]);
  const notes = def.steps.map((step, i) => {
    if (i === inversion) return bass;
    let m = (def.steps.length > 2 ? 60 : 48) + mod12(root + step);
    while (m <= bass) m += 12;
    return m;
  });
  def.steps.forEach((step, i) => { if (step >= 12 && i !== inversion) while (notes[i] - notes[0] < 12) notes[i] += 12; });
  return [bass, ...notes.filter((_, i) => i !== inversion)];
};

test('every chord of the menu, in root position, is named first as itself', () => {
  const bad = [];
  for (const def of ALL_CHORDS) {
    for (let root = 0; root < 12; root++) {
      const [first] = nameChord(voiced(root, def, 0));
      if (!first || first.root !== root || first.def.id !== def.id || first.bassIndex) bad.push(`${def.id} on ${root}: ${first ? symbol(first) : 'no name'}`);
    }
  }
  assert.deepStrictEqual(bad, []);
});

test('every inversion is among the names, its bass after the slash', () => {
  const bad = [];
  for (const def of ALL_CHORDS) {
    for (let root = 0; root < 12; root++) {
      for (let inversion = 1; inversion < def.steps.length; inversion++) {
        const readings = nameChord(voiced(root, def, inversion));
        if (!readings.some((r) => r.root === root && r.def.id === def.id && r.bassIndex === inversion)) bad.push(`${def.id} on ${root}, inversion ${inversion}`);
      }
    }
  }
  assert.deepStrictEqual(bad, []);
});

test('an added 2nd or 9th, 4th or 11th, by where it is played', () => {
  const first = (...midis) => symbol(nameChord(midis)[0]);
  assert.strictEqual(first(60, 62, 64, 67), 'Cadd2');         // (C4 D4 E4 G4: within the octave above the root)
  assert.strictEqual(first(48, 52, 55, 62, 64), 'Cadd9');     // (x32030: D4 over C3, past the octave)
  assert.strictEqual(first(60, 64, 67, 74), 'Cadd9');
  assert.strictEqual(first(50, 60, 64, 67), 'Cadd9/D');       // (only below the root: a 9th)
  assert.strictEqual(first(52, 60, 62, 67), 'Cadd2/E');
  assert.strictEqual(first(57, 59, 60, 64), 'Am(add2)');
  assert.strictEqual(first(45, 52, 57, 60, 71), 'Am(add9)');
  assert.strictEqual(nameChord([60, 62, 64, 67])[0].def.name, 'Major with added 2nd');
  assert.strictEqual(first(60, 62, 67), 'Csus2');             // (no 3rd: suspended, as before)
  assert.strictEqual(first(60, 64, 67, 70, 74), 'C9');
  assert.strictEqual(first(60, 64, 65, 67), 'Cadd4');         // (C4 E4 F4 G4)
  assert.strictEqual(first(48, 52, 55, 65), 'Cadd11');        // (C3 E3 G3 F4)
  assert.strictEqual(first(57, 60, 62, 64), 'Am(add4)');
  assert.strictEqual(nameChord([60, 64, 65, 67])[0].def.name, 'Major with added 4th');
  assert.strictEqual(first(60, 62, 64, 65, 67), 'Cadd2(add4)');   // (both, close)
  assert.strictEqual(first(48, 52, 55, 62, 65), 'Cadd9(add11)');  // (both, past the octave)
  assert.strictEqual(first(60, 65, 67), 'Csus4');             // (no 3rd: suspended, as before)
});

test('familiar names', () => {
  const first = (...midis) => symbol(nameChord(midis)[0]);
  assert.strictEqual(first(60, 64, 67), 'C');
  assert.strictEqual(first(57, 60, 64), 'Am');
  assert.strictEqual(first(55, 59, 62, 65), 'G7');
  assert.strictEqual(first(52, 60, 67), 'C/E');
  assert.strictEqual(first(48, 55), 'C5');
  assert.ok(nameChord([60, 64, 68, 69]).map(symbol).includes('C6(♯5)'));
});

test('two notes over an octave apart are named by their distance', () => {
  assert.strictEqual(symbol(nameChord([60, 74])[0]), 'C(M9)');   // (14 semitones: a major 9th, not a major 2nd)
  assert.strictEqual(nameChord([60, 74])[0].def.name, 'Major 9th interval');
  assert.strictEqual(symbol(nameChord([60, 75])[0]), 'C(m10)');
  assert.strictEqual(symbol(nameChord([60, 77])[0]), 'C(P11)');
  assert.strictEqual(symbol(nameChord([48, 74])[0]), 'C(M16)');
  assert.strictEqual(symbol(nameChord([60, 62])[0]), 'C(M2)');
  assert.strictEqual(symbol(nameChord([60, 79])[0]), 'C(P12)');   // (a 12th: the interval, a power chord's 5th is within the octave)
  assert.strictEqual(symbol(nameChord([48, 60, 67])[0]), 'C5');   // (C4 G4 over C3: a power chord, its root doubled below)
  assert.strictEqual(symbol(nameChord([60, 67])[0]), 'C5');
});

/* Two notes, any doubled at octaves: the interval from the lowest to the
   other's lowest; each note labelled by its distance from the lowest */
test('two notes, doubled, are named from the lowest to the other note\'s lowest', () => {
  assert.strictEqual(symbol(nameChord([60, 74, 86])[0]), 'C(M9)');   // (C4 D5 D6: 14 and 26 semitones, a 9th and its octave)
  assert.strictEqual(symbol(nameChord([60, 72, 74])[0]), 'C(M9)');   // (C4 C5 D5: the root doubled)
  assert.strictEqual(symbol(nameChord([60, 62, 74])[0]), 'C(M2)');   // (C4 D4 D5: a 2nd, its D doubled)
  assert.strictEqual(symbol(nameChord([48, 72, 74])[0]), 'C(M16)');
  assert.strictEqual(symbol(nameChord([60, 61, 73, 85])[0]), 'C(m2)');
  const label = (midis) => midis.map((m) => intervalDegree(intervalOf(midis), m - Math.min(...midis))).join(' ');
  assert.strictEqual(label([60, 74, 86]), 'R 9 16');
  assert.strictEqual(label([60, 72, 74]), 'R 8 9');
  assert.strictEqual(label([60, 62, 74]), 'R 2 9');
  assert.strictEqual(label([48, 60, 72]), 'R 8 15');
  assert.strictEqual(label([60, 63, 75, 84]), 'R b3 b10 15');
});

test('one note in octaves is an interval of its span', () => {
  assert.strictEqual(symbol(nameChord([48, 60])[0]), 'C(P8)');
  assert.strictEqual(symbol(nameChord([48, 72])[0]), 'C(P15)');
  assert.strictEqual(symbol(nameChord([48, 60, 72])[0]), 'C(P15)');
  assert.deepStrictEqual(nameChord([60]), []);
  assert.deepStrictEqual(nameChord([60, 60]), []);
});

/* What a general name says (C7(♯9), Cm6(♯11), Csus4add9...): the degrees it
   needs, and those it may leave out without saying (the 5th; the 9th and
   11th under a 13th, but a major 3rd's 13th says its 11th, C13(add11);
   the 9th under an 11th) */
const ALTERED = { '♭5': 'b5', '♯5': '#5', '♭7': 'b7', '♭9': 'b9', '♯9': '#9', '♯11': '#11', '♭13': 'b13' };
const NAME = /^(dim7|m7♭5|dim|aug7|aug|m\(maj(7|9|11|13)\)|maj(7|9|11|13)|m(7|9|11|13)|(7|9|11|13)|m6\/9|6\/9|m6|6|m|5|)(sus[24])?(add(?:6|9|11|13))?(?:\((.*)\))?$/;
function says(name) {
  const m = NAME.exec(name);
  if (!m) return null;
  const [, core, mmaj, maj, min, dom, sus, add, more] = m;
  const need = new Set(['R']);
  const may = new Set(['5']);
  const third = (t) => { if (!sus) need.add(t); };
  // (below the top extension, its 9th and 11th may be left out, but a 13th over a major 3rd says its 11th: C13(add11))
  const seventh = (t, s, top) => { third(t); need.add(s); if (top !== '7') need.add(top); for (const x of ['9', '11']) if (Number(x) < Number(top) && !(x === '11' && top === '13' && t === '3')) may.add(x); };
  if (core === 'dim7') ['b3', 'b5', 'bb7'].forEach((x) => need.add(x));
  else if (core === 'm7♭5') ['b3', 'b5', 'b7'].forEach((x) => need.add(x));
  else if (core === 'dim') ['b3', 'b5'].forEach((x) => need.add(x));
  else if (core === 'aug7') ['3', '#5', 'b7'].forEach((x) => need.add(x));
  else if (core === 'aug') ['3', '#5'].forEach((x) => need.add(x));
  else if (mmaj) seventh('b3', '7', mmaj);
  else if (maj) seventh('3', '7', maj);
  else if (min) seventh('b3', 'b7', min);
  else if (dom) seventh('3', 'b7', dom);
  else if (core.includes('6')) { third(core.startsWith('m') ? 'b3' : '3'); need.add('6'); if (core.includes('/9')) need.add('9'); }
  else if (core === 'm') need.add('b3');
  else if (core === '5') need.add('5');
  else third('3');
  if (sus) need.add(sus === 'sus4' ? '4' : '2');
  if (add) need.add(add.slice(3));
  for (const x of more ? more.split(',') : []) {
    if (x === 'no3') need.delete('3');
    else if (x.startsWith('add')) need.add(ALTERED[x.slice(3)] || x.slice(3));   // (add♭9: beside the 9th, see describeChord)
    else if (ALTERED[x]) need.add(ALTERED[x]);
    else return null;
  }
  return { need, may };
}

test('a general name says every note, and no other', () => {
  const bad = [];
  for (let mask = 0; mask < 2048; mask++) {   // every set of notes over C
    const pcs = [0, ...[...Array(11).keys()].filter((i) => mask & (1 << i)).map((i) => i + 1)];
    if (pcs.length < 3) continue;
    const degrees = degreesOver(0, pcs);
    const def = degrees && chordOf(degrees);
    if (!def || !def.custom) continue;
    const said = says(def.symbol);
    const unsaid = said ? degrees.filter((d) => !said.need.has(d) && !said.may.has(d)) : [];
    const wrong = said ? [...said.need].filter((d) => !degrees.includes(d)) : [];
    if (!said || unsaid.length || wrong.length) bad.push(`${degrees.join(' ')}: C${def.symbol}`);
  }
  assert.deepStrictEqual(bad, []);
});

/* One namer: the menus' chords are named as any other (C7(♭9), not C7♭9
   beside Name a chord's C7(♭9,♯9)), all but the power chord, a chord of its
   own rather than the interval C(P5). */
test('the menus name their chords as the namer does', () => {
  const differ = ALL_CHORDS.filter((def) => def.id !== 'p5').map((def) => [def.id, def.symbol, def.name, describeChord(def.degrees)])
    .filter(([, symbol, name, g]) => symbol !== g.symbol || name !== g.name).map(([id, symbol, name, g]) => `${id}: C${symbol} "${name}", not C${g.symbol} "${g.name}"`);
  assert.deepStrictEqual(differ, []);
});
