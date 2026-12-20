/* A chord's bass note in a link ("E…-7s9*Fssss", see shownChordText and
   readChord): every note any chord can be spelled with, under any of its
   root's names, is read back as that chord's note, so the inversion
   survives the link (a piano's, or a chip's). The app's own functions, in
   one scope (frettle.js). */
const test = require('node:test');
const assert = require('node:assert');
require('./frettle.js');
state = loadState(null);

const names = (pc) => [null, 0, 1, 2, 3, 4, 5, 6].filter((l) => l === null || chordNameAs(pc, l));

test('every chord note read back from a link, however many sharps or flats', () => {
  let most = 0;
  for (let root = 0; root < 12; root++) {
    for (const def of ALL_CHORDS) {
      for (const letter of names(root)) {
        const spell = ownChordSpelling(root, def, letter);
        spell.notes.forEach((note, bass) => {
          most = Math.max(most, Math.abs(note.acc));
          const text = `${noteToken(spell.root)}-${def.id}*${noteToken(note)}`;
          const read = readChord(text);
          assert.ok(read, text);
          assert.strictEqual(read.bass, bass === 0 ? 0 : bass, `${text}: bass ${read.bass}, not ${bass}`);
        });
      }
    }
  }
  assert.ok(most >= 5, `the most found: ${most}`);   // (B♯𝄪aug's fifth, F♯𝄪𝄪: the bound kept honest)
});

test('the reported chord: E𝄪7(♯9) over its ♯9 (fourth inversion)', () => {
  const def = findChord('7s9');
  const spell = ownChordSpelling(6, def, 2);   // (F♯ named E𝄪)
  const text = `${noteToken(spell.root)}-7s9*${noteToken(spell.notes[4])}`;
  assert.strictEqual(text, 'Ess-7s9*Fssss');
  assert.strictEqual(readChord(text).bass, 4);
});

test('six is still no note', () => {
  assert.strictEqual(readName('Fssssss'), null);
  assert.strictEqual(readName('Bbbbbbb'), null);
});
