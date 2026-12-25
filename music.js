'use strict';

// Frettle's script is four files loaded in order into one scope (index.html):
// music.js (music data, shape finder, chord names), state.js (state, saving,
// links, tab sync), sound.js (sound, tuner, metronome), app.js (rendering,
// events, start-up). A file may use a later one's names only inside functions
// run after start-up. Tests load them the same way (test/frettle.js).
// The recorded notes (takes.js) load beside them (loadTakes).

// --- 1. Music data ---
const STORAGE_KEY = 'frettle';
const OLD_STORAGE_KEYS = ['frettle.settings.v1'];
const SAVE_VERSION = 1;   // another version's save is ignored: defaults instead
const TOGGLES = [['tglOctaves', 'octaves'], ['tglFlats', 'flats'], ['tglLefty', 'leftHanded'], ['tglAllTones', 'allTones'],
  ['tglScaleOnly', 'scaleOnly'], ['tglScaleGroups', 'scaleGroups']];
const SHARP_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

// Open strings as MIDI notes (C4 = 60), listed from the string nearest the
// face to the one nearest the floor; re-entrant tunings (ukulele: high G
// first) keep that order. Mandolin pairs count as one string. starts: the
// fret where each string begins (the banjo's short 5th-string drone).
// span: frets a hand covers; smallFrets: short neck, wider stretches allowed
// (stretchOk); fifths: tuned in fifths (scale groups); dots: inlay frets
// when not a guitar's. Keyboards (piano): `keys` keys from MIDI `low`; the
// Uniso (wholeTone) has 6 white and 6 black keys per octave. Keyboard shapes
// are key numbers from the lowest key.
const PIANO_LOW = 21;
const PIANO_KEYS = 88;
const INSTRUMENTS = [
  { id: 'guitar', family: 'Guitar', name: 'Guitar', short: 'Guitar', strings: [40, 45, 50, 55, 59, 64], frets: 24 },
  { id: 'guitar7', family: 'Guitar', name: '7-string Guitar', short: '7-string', strings: [35, 40, 45, 50, 55, 59, 64], frets: 24 },
  { id: 'bass', family: 'Bass', name: 'Bass', short: 'Bass', strings: [28, 33, 38, 43], frets: 24 },
  { id: 'bass5', family: 'Bass', name: '5-string Bass', short: '5-string', strings: [23, 28, 33, 38, 43], frets: 24 },
  { id: 'ukulele', family: 'Ukulele', name: 'Ukulele', short: 'Ukulele', strings: [67, 60, 64, 69], frets: 18, smallFrets: true },
  { id: 'baritone', family: 'Ukulele', name: 'Baritone Ukulele', short: 'Baritone', strings: [50, 55, 59, 64], frets: 18, smallFrets: true },
  { id: 'piano', family: 'Keyboard', name: 'Piano', short: 'Piano', strings: [], frets: 0, piano: true, low: PIANO_LOW, keys: PIANO_KEYS },
  { id: 'uniso', family: 'Keyboard', name: 'Uniso', short: 'Uniso', strings: [], frets: 0, piano: true, low: 12, keys: 97, wholeTone: true },
  { id: 'mandolin', family: 'Mandolin', name: 'Mandolin', short: 'Mandolin', strings: [55, 62, 69, 76], frets: 24, span: 5, smallFrets: true, fifths: true },
  { id: 'mandola', family: 'Mandolin', name: 'Mandola', short: 'Mandola', strings: [48, 55, 62, 69], frets: 24, span: 5, smallFrets: true, fifths: true },
  { id: 'banjo', family: 'Banjo', name: 'Banjo', short: 'Banjo', strings: [67, 50, 55, 59, 62], starts: [5, 0, 0, 0, 0], frets: 22,
    dots: { single: [3, 5, 7, 10, 15, 17, 19, 22], double: [12] } },
  { id: 'banjoguitar', family: 'Banjo', name: 'Banjo Guitar', short: 'Banjo Guitar', strings: [40, 45, 50, 55, 59, 64], frets: 22 },
];
// The first tuning is standard. flats: notes written with flats;
// short: name for the narrow phone layout.
const TUNINGS = {
  guitar7: [
    { id: 'standard', name: 'Standard', strings: [35, 40, 45, 50, 55, 59, 64] },
    { id: 'drop-a', name: 'Drop A', strings: [33, 40, 45, 50, 55, 59, 64] },
  ],
  bass: [
    { id: 'standard', name: 'Standard', strings: [28, 33, 38, 43] },
    { id: 'drop-d', name: 'Drop D', strings: [26, 33, 38, 43] },
  ],
  guitar: [
    { id: 'standard', name: 'Standard', strings: [40, 45, 50, 55, 59, 64] },
    { id: 'drop-d', name: 'Drop D', strings: [38, 45, 50, 55, 59, 64] },
    { id: 'half-down', name: 'Half step down', short: 'Half down', strings: [39, 44, 49, 54, 58, 63], flats: true },
    { id: 'whole-down', name: 'Whole step down', short: 'Whole down', strings: [38, 43, 48, 53, 57, 62] },
    { id: 'drop-c', name: 'Drop C', strings: [36, 43, 48, 53, 57, 62] },
    { id: 'dadgad', name: 'DADGAD', strings: [38, 45, 50, 55, 57, 62] },
    { id: 'open-g', name: 'Open G', strings: [38, 43, 50, 55, 59, 62] },
    { id: 'open-d', name: 'Open D', strings: [38, 45, 50, 54, 57, 62] },
    { id: 'open-e', name: 'Open E', strings: [40, 47, 52, 56, 59, 64] },
    { id: 'open-c', name: 'Open C', strings: [36, 43, 48, 55, 60, 64] },
  ],
  mandola: [
    { id: 'standard', name: 'Standard', strings: [48, 55, 62, 69] },
    { id: 'octave', name: 'Octave', strings: [43, 50, 57, 64] },
  ],
  ukulele: [
    { id: 'standard', name: 'Standard (high G)', strings: [67, 60, 64, 69] },
    { id: 'low-g', name: 'Low G', strings: [55, 60, 64, 69] },
  ],
  banjo: [
    { id: 'standard', name: 'Open G (standard)', strings: [67, 50, 55, 59, 62] },
    { id: 'double-c', name: 'Double C', strings: [67, 48, 55, 60, 62] },
    { id: 'c', name: 'C tuning', strings: [67, 48, 55, 59, 62] },
    { id: 'g-modal', name: 'G modal (Sawmill)', short: 'G modal', strings: [67, 50, 55, 60, 62] },
    { id: 'open-d', name: 'Open D', strings: [66, 50, 54, 57, 62] },
  ],
};
TUNINGS.banjoguitar = TUNINGS.guitar;   // strung like a guitar
const tuningsOf = (id) => TUNINGS[id] || [{ id: 'standard', name: 'Standard', strings: findInstrument(id).strings }];
// Custom tuning: one per instrument (state.custom), each string within
// CUSTOM_RANGE semitones of standard; none kept means standard.
const CUSTOM_RANGE = 24;
function customTuning(id) {
  const strings = typeof state === 'object' && state && state.custom && state.custom[id];
  return strings ? { id: 'custom', name: tuningNotes(strings, state.flats, id), short: 'Custom', custom: true, strings } : null;
}
// Saved tunings act as presets: id is their notes, so a custom tuning or
// link with the same notes matches one. Links carry only the notes.
const NAME_MAX = 24;
const savedId = (strings) => `saved:${customText(strings)}`;
function savedTunings(id, saved = typeof state === 'object' && state ? state.saved : {}) {
  return ((saved && saved[id]) || []).map((t) => ({ id: savedId(t.strings), name: t.name, short: t.name, saved: true, strings: t.strings }));
}
// Strips control and bidi-override characters that could break the page.
function cleanName(name) {
  if (typeof name !== 'string') return '';
  const text = name.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  return Array.from(text).slice(0, NAME_MAX).join('').trim();   // by character, so an emoji is never cut in half
}
const sameStrings = (t, strings) => t.strings.length === strings.length && t.strings.every((m, i) => m === strings[i]);
const matchPreset = (id, strings) => tuningsOf(id).find((t) => sameStrings(t, strings)) || null;
const matchTuning = (id, strings, saved) => matchPreset(id, strings) || savedTunings(id, saved).find((t) => sameStrings(t, strings)) || null;
function tunedInstrument(id, tuningId = 'standard') {
  const inst = findInstrument(id);
  const list = tuningsOf(id);
  const tuning = (tuningId === 'custom' && customTuning(id))
    || (String(tuningId).startsWith('saved:') && savedTunings(id).find((t) => t.id === tuningId))
    || list.find((t) => t.id === tuningId) || list[0];
  return { ...inst, strings: tuning.strings, tuning };
}
// Default inversion per instrument ('0' root in bass, 'any' any bass): re-entrant
// and banjo-family chords often have another note lowest.
const DEFAULT_INVERSION = {
  guitar: '0', guitar7: '0', bass: '0', bass5: '0', ukulele: 'any', baritone: 'any', mandolin: 'any', mandola: 'any', banjo: 'any', banjoguitar: '0', piano: '0', uniso: '0' };
const MAX_CAPO = 12;
const SINGLE_DOTS = [3, 5, 7, 9, 15, 17, 19, 21];
const DOUBLE_DOTS = [12, 24];

// The banjo drone keeps its own fret numbers (first fret is the 6th); a capo
// leaves it alone, and it is raised by the same amount, as players do.
const startFret = (inst, s) => (inst.starts ? inst.starts[s] : 0);
const fretPitch = (inst, s, f) => inst.strings[s] + f - startFret(inst, s);
// Shapes count frets from the capo; 0 is open (for the drone: where it starts).
const shapeNeckFret = (inst, s, f, capo) => (f === 0 ? startFret(inst, s) : f) + capo;
const shapePitch = (inst, s, f) => inst.strings[s] + (f > 0 ? f - startFret(inst, s) : 0);

const SCALES = [
  { group: 'Major & modes', items: [
    { id: 'major', name: 'Major (Ionian)', short: 'Major', steps: [0, 2, 4, 5, 7, 9, 11] },
    { id: 'dorian', name: 'Dorian', short: 'Dorian', steps: [0, 2, 3, 5, 7, 9, 10] },
    { id: 'phrygian', name: 'Phrygian', short: 'Phrygian', steps: [0, 1, 3, 5, 7, 8, 10] },
    { id: 'lydian', name: 'Lydian', short: 'Lydian', steps: [0, 2, 4, 6, 7, 9, 11] },
    { id: 'mixolydian', name: 'Mixolydian', short: 'Mixolyd.', steps: [0, 2, 4, 5, 7, 9, 10] },
    { id: 'minor', name: 'Natural minor (Aeolian)', short: 'Minor', steps: [0, 2, 3, 5, 7, 8, 10] },
    { id: 'locrian', name: 'Locrian', short: 'Locrian', steps: [0, 1, 3, 5, 6, 8, 10] },
  ] },
  { group: 'Harmonic & melodic minor', items: [
    { id: 'harmonic-minor', name: 'Harmonic minor', short: 'Harm. min', steps: [0, 2, 3, 5, 7, 8, 11] },
    { id: 'phrygian-dominant', name: 'Phrygian dominant', short: 'Phryg. dom.', steps: [0, 1, 4, 5, 7, 8, 10] },
    { id: 'melodic-minor', name: 'Melodic minor', short: 'Mel. min', steps: [0, 2, 3, 5, 7, 9, 11] },
    { id: 'lydian-dominant', name: 'Lydian dominant', short: 'Lyd. dom.', steps: [0, 2, 4, 6, 7, 9, 10] },
    { id: 'altered', name: 'Altered (super Locrian)', short: 'Altered', steps: [0, 1, 3, 4, 6, 8, 10] },
  ] },
  { group: 'Pentatonic & blues', items: [
    { id: 'major-pentatonic', name: 'Major pentatonic', short: 'Maj. pent', steps: [0, 2, 4, 7, 9] },
    { id: 'minor-pentatonic', name: 'Minor pentatonic', short: 'Min. pent', steps: [0, 3, 5, 7, 10] },
    { id: 'major-blues', name: 'Major blues', short: 'Maj. blues', steps: [0, 2, 3, 4, 7, 9] },
    { id: 'blues', name: 'Minor blues', short: 'Min. blues', steps: [0, 3, 5, 6, 7, 10] },
    { id: 'hirajoshi', name: 'Hirajoshi', short: 'Hirajoshi', steps: [0, 2, 3, 7, 8] },
  ] },
  { group: 'Double harmonic', items: [
    { id: 'double-harmonic-major', name: 'Double harmonic major', short: 'Dbl. harm. maj', steps: [0, 1, 4, 5, 7, 8, 11] },
    { id: 'double-harmonic-minor', name: 'Double harmonic minor', short: 'Dbl. harm. min', steps: [0, 2, 3, 6, 7, 8, 11] },
  ] },
  { group: 'Symmetric', items: [
    { id: 'whole-tone', name: 'Whole tone', short: 'W. tone', steps: [0, 2, 4, 6, 8, 10] },
    { id: 'dim-wh', name: 'Diminished (whole-half)', short: 'Dim. W-H', steps: [0, 2, 3, 5, 6, 8, 9, 11] },
    { id: 'dim-hw', name: 'Diminished (half-whole)', short: 'Dim. H-W', steps: [0, 1, 3, 4, 6, 7, 9, 10] },
    { id: 'chromatic', name: 'Chromatic', short: 'Chromatic', steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
  ] },
];

// Chord symbols and names come from describeChord, applied after this list;
// only the power chord has its own.
const chord = (id, steps, degrees, own = {}) => ({ id, steps, degrees: degrees.split(' '), ...own });
const CHORDS = [
  { group: 'Triads', items: [
    chord('maj', [0, 4, 7], 'R 3 5'),
    chord('min', [0, 3, 7], 'R b3 5'),
    chord('dim', [0, 3, 6], 'R b3 b5'),
    chord('aug', [0, 4, 8], 'R 3 #5'),
    chord('sus2', [0, 2, 7], 'R 2 5'),
    chord('sus4', [0, 5, 7], 'R 4 5'),
    chord('p5', [0, 7], 'R 5', { name: 'Power chord', symbol: '5' }),   // its own chord, not the interval C(P5)
  ] },
  { group: 'Sixths & sevenths', items: [
    chord('6', [0, 4, 7, 9], 'R 3 5 6'),
    chord('m6', [0, 3, 7, 9], 'R b3 5 6'),
    chord('7', [0, 4, 7, 10], 'R 3 5 b7'),
    chord('maj7', [0, 4, 7, 11], 'R 3 5 7'),
    chord('m7', [0, 3, 7, 10], 'R b3 5 b7'),
    chord('mmaj7', [0, 3, 7, 11], 'R b3 5 7'),
    chord('m7b5', [0, 3, 6, 10], 'R b3 b5 b7'),
    chord('dim7', [0, 3, 6, 9], 'R b3 b5 bb7'),
    chord('aug7', [0, 4, 8, 10], 'R 3 #5 b7'),
    chord('maj7s5', [0, 4, 8, 11], 'R 3 #5 7'),
    chord('7sus4', [0, 5, 7, 10], 'R 4 5 b7'),
  ] },
  { group: 'Extended', items: [
    chord('add9', [0, 4, 7, 14], 'R 3 5 9'),
    chord('madd9', [0, 3, 7, 14], 'R b3 5 9'),
    chord('69', [0, 4, 7, 9, 14], 'R 3 5 6 9'),
    chord('9', [0, 4, 7, 10, 14], 'R 3 5 b7 9'),
    chord('maj9', [0, 4, 7, 11, 14], 'R 3 5 7 9'),
    chord('m9', [0, 3, 7, 10, 14], 'R b3 5 b7 9'),
    chord('7b9', [0, 4, 7, 10, 13], 'R 3 5 b7 b9'),
    chord('7s9', [0, 4, 7, 10, 15], 'R 3 5 b7 #9'),
    chord('m11', [0, 3, 7, 10, 14, 17], 'R b3 5 b7 9 11'),
    chord('13', [0, 4, 7, 10, 14, 21], 'R 3 5 b7 9 13'),
  ] },
];

const CHORD_ALIASES = {
  maj: ['M', 'maj'], min: ['min', '−'], dim: ['°', 'm♭5'], aug: ['+', '(♯5)'], p5: ['(no3)'],
  6: ['M6', 'maj6'], m6: ['min6', '−6'], 7: ['dom7'], maj7: ['M7', 'Δ7'], m7: ['min7', '−7'],
  mmaj7: ['mM7', 'mΔ7'], m7b5: ['ø7', 'min7♭5'], dim7: ['°7'], aug7: ['+7', '7♯5'], maj7s5: ['+maj7', 'maj7♯5'],
  add9: ['add2'], madd9: ['m(add2)'], maj9: ['M9', 'Δ9'], m9: ['min9', '−9'], 69: ['6add9'],
  '7b9': ['7♭9'], '7s9': ['7♯9'],
};
const DEGREE_NAMES = {
  R: 'Root', b2: 'Minor 2nd', 2: 'Major 2nd', b3: 'Minor 3rd', 3: 'Major 3rd', 4: 'Perfect 4th',
  b5: 'Diminished 5th', 5: 'Perfect 5th', '#5': 'Augmented 5th', 6: 'Major 6th',
  bb7: 'Diminished 7th', b7: 'Minor 7th', 7: 'Major 7th', b9: 'Minor 9th', 9: 'Major 9th',
  '#9': 'Augmented 9th', 11: 'Perfect 11th', 13: 'Major 13th',
  b6: 'Minor 6th', '#11': 'Augmented 11th', b13: 'Minor 13th',
};
// up to twelve: the namer can read every note, and any can be the bass
const INVERSION_NAMES = ['Root position', '1st inversion', '2nd inversion', '3rd inversion', ...[4, 5, 6, 7, 8, 9, 10, 11].map((n) => `${n}th inversion`)];
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
const TRIAD_TYPES = ['maj', 'min', 'dim', 'aug'];
const STEP_NAMES = { 1: 'H', 2: 'W', 3: 'W+H', 4: '2W' };

const ALL_CHORDS = CHORDS.flatMap((g) => g.items);
const ALL_SCALES = SCALES.flatMap((g) => g.items);
const findChord = (id) => ALL_CHORDS.find((c) => c.id === id) || customChord(id);
const findScale = (id) => ALL_SCALES.find((s) => s.id === id);
const findInstrument = (id) => INSTRUMENTS.find((i) => i.id === id);
const mod12 = (n) => ((n % 12) + 12) % 12;
const fmtDeg = (d) => d.replace(/bb/g, '𝄫').replace(/##/g, '𝄪').replace(/b/g, '♭').replace(/#/g, '♯');

function chordTones(rootPc, def) {
  return def.steps.map((step, i) => ({ pc: mod12(rootPc + step), deg: def.degrees[i] }));
}
function degreeName(d) {
  if (DEGREE_NAMES[d]) return DEGREE_NAMES[d];
  const m = /^(b|#)?(\d+)$/.exec(d);
  if (!m) return '';
  const n = Number(m[2]);
  if (!m[1] && n > 1 && (n - 1) % 7 === 0) return OCTAVE_WORDS[(n - 1) / 7] || `${(n - 1) / 7}-octave`;
  const perfect = [1, 4, 5].includes(((n - 1) % 7) + 1);
  return `${m[1] === '#' ? 'Augmented' : m[1] === 'b' ? (perfect ? 'Diminished' : 'Minor') : perfect ? 'Perfect' : 'Major'} ${ordinalOf(n)}`;
}

// --- Note spelling ---
// Each note's letter comes from its degree, its accidental from its pitch
// (F major has B♭, Cdim7 is C E♭ G♭ B𝄫). A black-key root is spelled as the
// key with fewer accidentals (D♭ major, C♯ minor); on a tie (F♯/G♭) the
// Flats setting decides. A root's other name can take a note to five
// accidentals (B♯𝄪aug's fifth F♯𝄪𝄪).
const LETTERS = 'CDEFGAB';
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];
// Two sharps or flats are one sign (𝄪, 𝄫); these signs come from
// accidentals.woff2 (styles.css).
const accText = (n) => (n % 2 ? (n > 0 ? '♯' : '♭') : '') + (n > 0 ? '𝄪' : '𝄫').repeat(Math.floor(Math.abs(n) / 2));
const KEY_STEPS = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };
// Degree of each note, for scales that do not use seven letters once
const SCALE_LETTERS = {
  'major-pentatonic': [1, 2, 3, 5, 6], 'minor-pentatonic': [1, 3, 4, 5, 7], blues: [1, 3, 4, 5, 5, 7],
  'major-blues': [1, 2, 3, 3, 5, 6], hirajoshi: [1, 2, 3, 5, 6], altered: [1, 2, 3, 3, 5, 6, 7],   // as jazz writes it: C D♭ E♭ E, not F♭
  'whole-tone': [1, 2, 3, 4, 5, 7], 'dim-wh': [1, 2, 3, 4, 5, 6, 6, 7], 'dim-hw': [1, 2, 3, 3, 4, 5, 6, 7],
};

function spellAs(pc, letter) {
  let acc = mod12(pc - LETTER_PC[letter]);
  if (acc > 6) acc -= 12;
  return { pc: mod12(pc), letter, acc };
}
const noteText = (n) => LETTERS[n.letter] + accText(n.acc);
// The octave follows the letter: B♯3 sounds as C4, C♭4 as B3.
const pitchText = (midi, n) => noteText(n) + (Math.floor((midi - n.acc) / 12) - 1);
function plainNote(pc, flats) {
  pc = mod12(pc);
  if (LETTER_PC.includes(pc)) return spellAs(pc, LETTER_PC.indexOf(pc));
  return spellAs(pc, LETTER_PC.indexOf(mod12(pc + (flats ? 1 : -1))));
}

// Names from capo (setting on, fretted neck with a capo): everything is
// named by the note played above the capo ("Capo 2: G" sounding A). Spelled
// from the played note, then shifted back, so each note keeps the pitch class
// that sounds. Only names change; links and saves use sounding names
// (atShift(0)). Keyboards have no capo.
let shiftOverride = null;
const nameShift = () => shiftOverride ?? (state && state.nameFromCapo && !findInstrument(state.instrument).piano ? capo() : 0);
function atShift(k, fn) {
  const was = shiftOverride;
  shiftOverride = k;
  try { return fn(); } finally { shiftOverride = was; }
}
const shiftNote = (n, k) => (n && mod12(k) ? { ...n, pc: mod12(n.pc + k) } : n);
function shiftSpelling(sp, k) {
  if (!mod12(k)) return sp;
  const names = new Map();
  for (const [pc, n] of sp.names) names.set(mod12(pc + k), shiftNote(n, k));
  return { ...sp, root: shiftNote(sp.root, k), notes: sp.notes.map((n) => shiftNote(n, k)), names };
}
const freeNote = (pc, flats) => { const k = nameShift(); return shiftNote(plainNote(pc - k, flats), k); };
const pitchName = (midi, n) => pitchText(midi - nameShift(), n);

// A root's names: the main one (natural or sharp) and its other one
// (C/B♯, C♯/D♭, E/F♭, F/E♯, B/C♭; D, G and A have none).
function rootNames(pc) {
  const k = nameShift();
  pc = mod12(pc - k);
  if (!LETTER_PC.includes(pc)) return [plainNote(pc, false), plainNote(pc, true)].map((n) => shiftNote(n, k));
  const letter = LETTER_PC.indexOf(pc);
  return [spellAs(pc, letter), [spellAs(pc, (letter + 6) % 7), spellAs(pc, (letter + 1) % 7)].find((n) => Math.abs(n.acc) === 1) || null].map((n) => shiftNote(n, k));
}
const rootAs = (pc, letter) => (Number.isInteger(letter) ? rootNames(pc).find((n) => n && n.letter === letter) || null : null);
// A chord root may be read under any name with up to three accidentals
// (F𝄪 for G in G♯ harmonic minor), not only the two rootNames offers.
const chordNameAs = (pc, letter) => {
  if (!Number.isInteger(letter)) return null;
  const k = nameShift();
  const n = spellAs(pc - k, letter);
  return Math.abs(n.acc) <= 3 ? shiftNote(n, k) : null;
};
const otherRoot = (pc, name) => rootNames(pc).find((n) => n && n.letter !== name.letter) || null;

// offsets: each note's letter offset from the root (null: no letters,
// chromatic). Notes keep their letter, whatever accidentals that takes.
function spellNotes(root, steps, offsets, flats) {
  return steps.map((step, i) => (offsets ? spellAs(root.pc + step, (root.letter + offsets[i]) % 7) : plainNote(root.pc + step, flats)));
}
const tieFlats = () => Boolean(state && state.flats);
function spellKey(rootPc, steps, offsets, preferFlats, forcedRoot = null, minorKey = false, tie = tieFlats()) {
  const minor = minorKey || (steps.some((x) => mod12(x) === 3) && !steps.some((x) => mod12(x) === 4));
  const keySteps = KEY_STEPS[minor ? 'minor' : 'major'];
  const keyNotes = (root) => keySteps.map((st, i) => spellAs(root.pc + st, (root.letter + i) % 7));
  const cost = (root) => keyNotes(root).reduce((sum, n) => sum + Math.abs(n.acc) + (Math.abs(n.acc) > 1 ? 10 : 0), 0);
  const doubles = (root) => spellNotes(root, steps, offsets, preferFlats).filter((n) => Math.abs(n.acc) > 1).length;
  let root = forcedRoot;
  if (!root) {
    const pc = mod12(rootPc);
    const choices = LETTER_PC.includes(pc) || !offsets
      ? [plainNote(pc, preferFlats)]
      : [plainNote(pc, false), plainNote(pc, true)];
    root = choices.sort((x, y) => cost(x) - cost(y) || doubles(x) - doubles(y)
      || (tie ? x.acc - y.acc : y.acc - x.acc))[0];
  }
  const lean = keyNotes(root).reduce((sum, n) => sum + n.acc, 0);
  const flats = lean < 0 || (lean === 0 && preferFlats);
  const notes = spellNotes(root, steps, offsets, flats);
  const names = new Map();
  for (const n of notes) if (!names.has(n.pc)) names.set(n.pc, n);
  return { root, notes, names, flats, lean };
}
// A scale is spelled as the easier key (fewer accidentals), the Flats
// setting on a tie, or from the root name given.
function spellScale(rootPc, def, root = null) {
  const k = nameShift();
  return shiftSpelling(playedScale(rootPc - k, def, shiftNote(root, -k)), k);
}
function playedScale(rootPc, def, root) {
  if (def.steps.length >= 12) return spellChromatic(rootPc, def, root);
  const offsets = (SCALE_LETTERS[def.id] || [1, 2, 3, 4, 5, 6, 7]).map((d) => d - 1);
  // A ♭2 with a ♭6 reads as a minor key whatever the 3rd: C♯ Phrygian
  // dominant, not D♭ (D♭ E𝄫 F...).
  const dark = offsets && def.steps.includes(1) && def.steps.includes(8);
  return spellKey(rootPc, def.steps, offsets, false, root, dark);
}
// Chromatic: the root spelled as its major key, each note in between under
// its plain name (D, not C𝄪), the Flats setting deciding sharp or flat.
function spellChromatic(rootPc, def, forcedRoot = null) {
  const pc = mod12(rootPc);
  const cost = (root) => MAJOR_STEPS.reduce((sum, st, i) => { const n = spellAs(root.pc + st, (root.letter + i) % 7); return sum + Math.abs(n.acc) + (Math.abs(n.acc) > 1 ? 10 : 0); }, 0);
  const root = forcedRoot || (LETTER_PC.includes(pc) ? plainNote(pc, false)
    : [plainNote(pc, false), plainNote(pc, true)].sort((x, y) => cost(x) - cost(y) || (tieFlats() ? x.acc - y.acc : y.acc - x.acc))[0]);
  const preferFlats = tieFlats();
  const plain = (n) => Math.abs(n.acc) <= 1 && !(n.acc && LETTER_PC.includes(n.pc));
  const offsets = def.steps.map((st) => {
    const i = MAJOR_STEPS.indexOf(st);
    if (i >= 0) return i;
    const above = MAJOR_STEPS.findIndex((m) => m > st);
    const [up, down] = [above - 1, above].map((o) => spellAs(root.pc + st, (root.letter + o) % 7));
    if (plain(up) !== plain(down)) return plain(up) ? above - 1 : above;
    return preferFlats ? above : above - 1;
  });
  return spellKey(rootPc, def.steps, offsets, preferFlats, root);
}
const degreeOffset = (deg) => (deg === 'R' ? 0 : (Number(deg.replace(/\D/g, '')) - 1) % 7);
// Chord notes are spelled from their degrees: double accidentals where the
// degree needs one (Cdim7: B𝄫; E7♯9: F𝄪).
function spellChord(rootPc, def, forcedRoot = null) {
  const k = nameShift();
  return shiftSpelling(spellKey(rootPc - k, def.steps, def.degrees.map(degreeOffset), false, shiftNote(forcedRoot, -k), false, chordTie()), k);
}
// On a tie between two root names, a chord follows the shown scale's
// direction (flat in a flat key); with no scale, the Flats setting.
function chordTie() {
  const def = state && state.scale.on ? findScale(state.scale.type) : null;
  const sc = def && def.steps.length < 12 ? scaleSpelling(state.scale.root, def) : null;
  return sc && sc.lean ? sc.lean < 0 : tieFlats();
}

// --- 2. Chord shape finder ---
// Every playable shape within a 4-fret window is generated (each string
// muted, open or on a chord tone; every required tone present; the chosen
// bass; at most 4 fingers), scored by a weighted sum of features, and
// sorted: the best first, then from the nut up. The weights were tuned so
// the first shape matches standard chord charts.
const SHAPE_SPAN = 4;      // frets covered by the hand
const MAX_FINGERS = 4;
const OPEN_MAX_POS = 5;    // open strings only with shapes starting at fret 5 or lower (relaxed 2: any)
const SHAPE_WEIGHTS = {
  sound: 0.25,
  opt: 2.75,          // optional tone (5th, or 9th of 11/13 chords) present
  lead: -0.4,         // muted string below the bass (6 strings)
  leadSmall: -4,      // muted string below the bass (4 strings)
  inner: -3.75,       // muted string between sounding ones
  trail: -4.5,        // muted string above the top note
  fingers: -0.12,
  barre: 0.25,        // index finger barre
  span: -0.6,
  bigspan: -2.8,
  openLow: 0,         // open string in an open-position chord
  openHigh: -4,       // per open string in a shape reaching fret 5 or higher
  sandwich: -2.25,    // open string ringing between fretted notes up the neck
  barreOpen: -0.5,    // open string beside a barre that holds the bass
  unison: -0.25,      // same pitch twice
  rootBass: 3,        // root is the lowest note (6 strings)
  rootBassSmall: 1,   // root is the lowest note (4 strings)
  pos: -0.5,          // per fret of position (only used to pick the first shape)
};

// Barres as charts draw them: the index across the lowest fret for a movable
// shape (no open strings) or when the shape would need more than four
// fingers otherwise; then one more across neighbouring strings at the
// highest fret if still needed. Never over a muted or open string.
// Strings low to high.
function barresFor(frets) {
  const fretted = [];
  frets.forEach((f, s) => { if (f > 0) fretted.push({ s, f }); });
  if (fretted.length < 2) return [];
  const low = Math.min(...fretted.map((x) => x.f));
  const high = Math.max(...fretted.map((x) => x.f));
  const atLow = fretted.filter((x) => x.f === low).map((x) => x.s);
  const from = Math.min(...atLow);
  const to = Math.max(...atLow);
  const out = [];
  let fingers = fretted.length;
  const indexBarre = atLow.length >= 2 && !frets.slice(from, to + 1).some((f) => f < low);
  if (indexBarre && (!frets.includes(0) || fingers > MAX_FINGERS)) {
    out.push({ fret: low, from, to });
    fingers = 1 + fretted.filter((x) => x.f > low).length;
  }
  if (fingers > MAX_FINGERS && high > low) {
    const top = fretted.filter((x) => x.f === high).map((x) => x.s).sort((x, y) => x - y);
    if (top.length >= 2 && top[top.length - 1] - top[0] === top.length - 1) out.push({ fret: high, from: top[0], to: top[top.length - 1] });
  }
  return out;
}

// On a long neck, a full 4-fret stretch puts the pinky on the top fret;
// the ring finger may join it only when the index holds one note.
// Short necks (smallFrets) allow any.
function stretchOk(inst, frets) {
  if (inst.smallFrets) return true;
  const fretted = frets.filter((f) => f > 0);
  if (!fretted.length) return true;
  const low = Math.min(...fretted);
  const high = Math.max(...fretted);
  if (high - low < 3) return true;
  const top = fretted.filter((f) => f === high).length;
  const bottom = fretted.filter((f) => f === low).length;
  return top === 1 || (top === 2 && bottom === 1);
}

// The index may barre the lowest fret (if no open or muted string lies
// under it, as the barre would sound it), and one more finger may barre
// adjacent strings at the highest fret (A-shape barre).
function fingersFor(frets) {
  const fretted = [];
  frets.forEach((f, s) => { if (f > 0) fretted.push({ s, f }); });
  if (!fretted.length) return { fingers: 0, barre: false, barreFrom: -1 };
  const low = Math.min(...fretted.map((x) => x.f));
  const high = Math.max(...fretted.map((x) => x.f));
  const atLow = fretted.filter((x) => x.f === low).map((x) => x.s);
  const lo = Math.min(...atLow);
  const hi = Math.max(...atLow);
  const barre = atLow.length >= 2 && !frets.slice(lo, hi + 1).some((f) => f < low);
  let fingers = barre ? 1 : atLow.length;
  const rest = fretted.filter((x) => x.f > low);
  if (high > low) {
    const top = rest.filter((x) => x.f === high).map((x) => x.s).sort((x, y) => x - y);
    const adjacent = top.length >= 2 && top[top.length - 1] - top[0] === top.length - 1;
    fingers += adjacent ? rest.length - top.length + 1 : rest.length;
  }
  return { fingers, barre, barreFrom: barre ? lo : -1 };
}

// Tones a shape may omit: the 5th of a 4+ note chord, the 9th of an 11th or
// 13th; never the chosen bass. None on a piano.
function optionalTones(def, inversion, piano = false) {
  const out = new Set();
  if (piano) return out;
  const upper = def.degrees.includes('11') || def.degrees.includes('13');
  def.degrees.forEach((d, i) => {
    if (((d === '5' && def.degrees.length >= 4) || (d === '9' && upper)) && String(i) !== inversion) out.add(i);
  });
  return out;
}

// extraPcs: notes also ringing (the banjo drone), counted as present.
// forced: a chart shape kept even if it omits a tone. relaxed (only when a
// chord has no shape otherwise): 1 allows one more muted string inside and
// after, and long stretches; 2 allows open strings with shapes up the neck;
// 3 (intervals) allows any strings muted. droneMidis: drone pitches.
function shapeCandidates(inst, rootPc, def, inversion, extraPcs = [], forced = null, relaxed = 0, droneMidis = []) {
  const tones = chordTones(rootPc, def);
  const n = inst.strings.length;
  const chordPcs = new Set(tones.map((t) => t.pc));
  const bassPc = inversion === 'any' ? null : tones[Number(inversion)].pc;
  const optional = [...optionalTones(def, inversion)].map((i) => tones[i].pc);
  const required = tones.map((t) => t.pc).filter((pc) => !optional.includes(pc));
  const minSounding = Math.min(n, Math.max(required.filter((pc) => !extraPcs.includes(pc)).length, tones.length <= 2 ? 2 : 3));
  const plucked = def.span && relaxed > 2;
  const maxInner = plucked ? n : (n >= 6 ? 1 : 0) + (relaxed ? 1 : 0);
  // on a re-entrant tuning the lowest note matters little
  const reentrant = inst.strings.some((m, i) => i > 0 && m < inst.strings[i - 1]);
  // One top string may be left out; any number for a power chord on the low
  // strings, except on a re-entrant tuning.
  const maxTrail = plucked || (tones.length <= 2 && !reentrant) ? n : relaxed ? 2 : 1;
  const found = [];

  function evaluate(frets, pos) {
    const sound = [];
    frets.forEach((f, s) => { if (f >= 0) sound.push({ s, f, midi: inst.strings[s] + f }); });
    const drone = droneRings(def, sound.map((x) => x.midi), droneMidis);
    if (sound.length + drone.length < minSounding) return null;

    // each shape is generated once: in the window starting at its lowest fretted note
    const fretted = sound.filter((x) => x.f > 0);
    const minFret = fretted.length ? Math.min(...fretted.map((x) => x.f)) : 0;
    if (fretted.length ? minFret !== pos : pos !== 1) return null;

    const first = sound[0].s;
    const last = sound[sound.length - 1].s;
    const trail = n - 1 - last;
    const inner = last - first + 1 - sound.length;
    if (inner > maxInner || trail > maxTrail) return null;

    const pcs = new Set(sound.map((x) => mod12(x.midi)));
    if (def.span && !spans(def, [...sound.map((x) => x.midi), ...drone])) return null;
    const complete = required.every((pc) => pcs.has(pc) || extraPcs.includes(pc));
    if (!complete && !(forced && frets.join(',') === forced.join(','))) return null;

    const lowest = sound.reduce((x, y) => (y.midi < x.midi ? y : x));
    const bass = mod12(lowest.midi);
    if (bassPc !== null && bass !== bassPc) return null;

    const { fingers, barre, barreFrom } = fingersFor(frets);
    if (fingers > MAX_FINGERS || (!relaxed && !stretchOk(inst, frets))) return null;

    let sandwich = 0;
    sound.forEach((x, i) => {
      if (x.f !== 0 || i === 0 || i === sound.length - 1) return;
      if (sound[i - 1].f > 0 && sound[i + 1].f > 0 && Math.max(sound[i - 1].f, sound[i + 1].f) >= 3) sandwich++;
    });
    const midis = sound.map((x) => x.midi);
    const span = fretted.length ? Math.max(...fretted.map((x) => x.f)) - minFret : 0;
    const opens = sound.length - fretted.length;
    const maxFret = minFret + span;
    const small = n < 5;
    const feat = {
      // a power chord is best on three strings (root, 5th, octave), on two with four strings
      sound: maxTrail > 1 ? -Math.abs(sound.length - (n >= 5 ? 3 : 2)) : sound.length,
      opt: optional.filter((pc) => pcs.has(pc) || extraPcs.includes(pc)).length,
      lead: small ? 0 : first,
      leadSmall: small ? first : 0,
      inner,
      trail: maxTrail > 1 ? 0 : trail,
      fingers,
      barre: barre ? 1 : 0,
      span,
      bigspan: span >= 3 ? 1 : 0,
      openLow: opens && maxFret <= 4 ? opens : 0,
      openHigh: maxFret >= 5 ? opens : 0,
      sandwich,
      barreOpen: barre && barreFrom === first && opens ? 1 : 0,
      unison: midis.length - new Set(midis).size,
      rootBass: !small && bassPc === null && bass === rootPc && !reentrant ? 1 : 0,
      rootBassSmall: small && bassPc === null && bass === rootPc && !reentrant ? 1 : 0,
      pos: minFret,
    };
    const center = fretted.length ? fretted.reduce((acc, x) => acc + x.f, 0) / fretted.length : 0;
    return { frets: frets.slice(), pos: minFret, center, feat, sig: midis.slice().sort((x, y) => x - y).join(',') };
  }

  for (let pos = 1; pos <= inst.frets; pos++) {
    const top = Math.min(inst.frets, pos + (inst.span || SHAPE_SPAN) - 1);
    const options = inst.strings.map((open) => {
      const list = [-1];
      if ((pos <= OPEN_MAX_POS || relaxed > 1) && chordPcs.has(mod12(open))) list.push(0);
      for (let f = pos; f <= top; f++) if (chordPcs.has(mod12(open + f))) list.push(f);
      return list;
    });
    const frets = new Array(n);
    const walk = (s) => {
      if (s === n) {
        const shape = evaluate(frets, pos);
        if (shape) found.push(shape);
        return;
      }
      for (const f of options[s]) { frets[s] = f; walk(s + 1); }
    };
    walk(0);
  }
  return found;
}

// An interval type's notes must span exactly its interval; two distinct
// notes (unisons allowed), or one note in octaves for an octave type.
const spans = (def, midis) => Math.max(...midis) - Math.min(...midis) === def.span && (def.steps.length === 1 || new Set(midis).size === 2);
// Drones that ring with an interval's notes: only those above it that keep
// it the same interval. Chords go by note names instead (droneShapes).
const droneRings = (def, midis, drones) => (def.span && midis.length
  ? drones.filter((m) => m > Math.min(...midis) && spans(def, [...midis, m])) : []);
// when nothing is found, retry with relaxed rules 1, 2, then 3 (shapeCandidates)
function findShapes(inst, rootPc, def, inversion, weights = SHAPE_WEIGHTS) {
  const find = (relaxed) => {
    if (inst.starts && def.span) {
      return droneShapes(inst, rootPc, def, inversion, weights, relaxed)
        .filter((sh) => spans(def, sh.frets.flatMap((f, s) => (f < 0 ? [] : [shapePitch(inst, s, f)]))));
    }
    if (inst.starts) return droneShapes(inst, rootPc, def, inversion, weights, relaxed);
    return pickShapes(shapeCandidates(inst, rootPc, def, inversion, [], null, relaxed), weights, chartShape(inst, rootPc, def));
  };
  const last = def.span ? 3 : 2;
  for (let relaxed = 0; relaxed <= last; relaxed++) {
    const shapes = find(relaxed);
    if (shapes.length || relaxed === last) return shapes;
  }
}

// Banjo: chords are fretted on the four long strings; the drone is never
// fretted and rings open only when its note is in the chord (counting as
// that tone). It never sets the bass: where every fretted note is above it,
// it is left out, and shapes that relied on it are dropped. For intervals
// it rings only when it is one of the interval's notes.
function droneShapes(inst, rootPc, def, inversion, weights, relaxed = 0) {
  const long = inst.strings.map((m, s) => s).filter((s) => !startFret(inst, s));
  const drones = inst.strings.map((m, s) => s).filter((s) => startFret(inst, s));
  const longInst = { ...inst, strings: long.map((s) => inst.strings[s]), starts: undefined };
  const tones = chordTones(rootPc, def);
  const chordPcs = new Set(tones.map((t) => t.pc));
  const optional = [...optionalTones(def, inversion)].map((i) => tones[i].pc);
  const required = tones.map((t) => t.pc).filter((pc) => !optional.includes(pc));
  const rings = (s) => chordPcs.has(mod12(inst.strings[s]));
  const ringing = drones.filter(rings).map((s) => mod12(inst.strings[s]));
  const chart = chartShape(longInst, rootPc, def);
  const low = (shape) => Math.min(...shape.frets.map((f, q) => (f < 0 ? Infinity : longInst.strings[q] + f)));
  const pitches = (shape) => shape.frets.flatMap((f, q) => (f < 0 ? [] : [longInst.strings[q] + f]));
  const ringsWith = (s, shape) => rings(s) && inst.strings[s] > low(shape)
    && (!def.span || droneRings(def, pitches(shape), [inst.strings[s]]).length > 0);
  const droneMidis = def.span ? drones.filter(rings).map((s) => inst.strings[s]) : [];
  const candidates = shapeCandidates(longInst, rootPc, def, inversion, ringing, chart, relaxed, droneMidis).filter((shape) => {
    if (chart && shape.frets.join(",") === chart.join(",")) return true;
    const pcs = new Set(shape.frets.flatMap((f, q) => (f < 0 ? [] : [mod12(longInst.strings[q] + f)])));
    for (const s of drones) if (ringsWith(s, shape)) pcs.add(mod12(inst.strings[s]));
    return required.every((pc) => pcs.has(pc));
  });
  return pickShapes(candidates, weights, chart).map((shape) => {
    const frets = inst.strings.map((m, s) => (startFret(inst, s) ? (ringsWith(s, shape) ? 0 : -1) : shape.frets[long.indexOf(s)]));
    return { ...shape, frets };
  });
}

// Two shapes are variants when one is the other with strings muted, or one
// fret differs with at most one string muted. Near the nut an open string
// swapped for a fretted note is a different shape (both worth knowing).
// A fret moving more than 2 frets is another hand position. A 4+ string shape
// on higher strings with the same bass is its own hand shape (small F
// beside the barre F).
const openPosition = (frets) => Math.max(...frets) <= 4;
const bassPcOf = (shape) => mod12(Number(shape.sig.split(',')[0]));
const leadString = (shape) => shape.frets.findIndex((f) => f >= 0);
function isVariant(a, b) {
  const sounding = (shape) => shape.frets.filter((f) => f >= 0).length;
  if (leadString(a) !== leadString(b) && bassPcOf(a) === bassPcOf(b) && Math.min(sounding(a), sounding(b)) >= 4) return false;
  let shared = 0;
  let frets = 0;
  let mutes = 0;
  let openSwap = false;
  let far = false;
  a.frets.forEach((f, s) => {
    const g = b.frets[s];
    if (f < 0 && g < 0) return;
    if (f < 0 || g < 0) { mutes++; return; }
    shared++;
    if (f !== g) {
      frets++;
      if (f === 0 || g === 0) openSwap = true;
      else if (Math.abs(f - g) > 2) far = true;   // a different hand position
    }
  });
  if (far || (openSwap && openPosition(a.frets) && openPosition(b.frets)) || shared - frets < 2) return false;
  return frets === 0 || (frets === 1 && mutes <= 1);
}

// Standard chart shapes, strings low to high, roots C C♯ D E♭ E F F♯ G A♭ A
// B♭ B. A chart shape playable here (and fitting the inversion) comes first.
// A table also serves tunings with the same note names, the same tuning
// shifted (capo), or shifted by a fixed interval (baritone ukulele).
const CHART_SHAPES = [
  { strings: [40, 45, 50, 55, 59, 64], types: {
    maj: 'x32010 x46664 xx0232 x68886 022100 133211 244322 320003 466544 x02220 x13331 x24442',
    min: 'x35543 x46654 xx0231 x68876 022000 133111 244222 355333 466444 x02210 x13321 x24432',
    7: 'x32310 x46464 xx0212 x68686 020100 131211 242322 320001 464544 x02020 x13131 x21202',
    m7: 'x35343 x46454 xx0211 x68676 020000 131111 242222 353333 464444 x02010 x13121 x20202',
    maj7: 'x32000 x46564 xx0222 x68786 021100 xx3210 xx4321 320002 4x554x x02120 x13231 x24342',
  } },
  { strings: [67, 60, 64, 69], types: {
    maj: '0003 1114 2220 0331 4442 2010 3121 0232 5343 2100 3211 4322',
    min: '0333 1444 2210 3321 0432 1013 2120 0231 1342 2000 3111 4222',
    7: '0001 1112 2223 3334 1202 2313 3424 0212 1323 0100 1211 2322',
    m7: '3333 1102 2213 3324 0202 1313 2424 0211 1322 0000 1111 2222',
    maj7: '0002 1113 2224 3335 1302 2413 3524 0222 1333 1100 3210 3322',
  } },
  // Banjo, open G long strings (D G B D), from the Deering and wowrec charts;
  // shapes without the root were replaced by ones with it, or '-' (the
  // finder's best comes first).
  { strings: [50, 55, 59, 62], types: {
    maj: '2012 3123 0234 5345 2102 3213 4324 0000 1111 2222 3333 4444',
    min: '1011 2122 0233 1344 2002 3113 4224 5335 1101 2212 3323 4434',
    7: '2312 3423 0210 5645 2100 3211 4322 0003 4111 2225 6333 1201',
    m7: '1311 2422 0213 4321 2000 3111 4222 0333 6444 - - 0204',
    maj7: '- - 4220 - 2101 - - 0004 - - - 1304',
  } },
];
function chartShape(inst, rootPc, def) {
  if (inst.strings.length === 7) {
    const six = chartShape({ ...inst, strings: inst.strings.slice(1) }, rootPc, def);
    return six && [-1, ...six];
  }
  for (const chart of CHART_SHAPES) {
    if (chart.strings.length !== inst.strings.length || !chart.types[def.id]) continue;
    const shift = mod12(inst.strings[0] - chart.strings[0]);
    if (!inst.strings.every((m, i) => mod12(m - chart.strings[i]) === shift)) continue;
    const shape = chart.types[def.id].split(' ')[mod12(rootPc - shift)];
    return shape === '-' ? null : [...shape].map((c) => (c === 'x' ? -1 : Number(c)));
  }
  return null;
}

// Shapes much worse than the best, and variants of better shapes, are
// dropped. Position only decides the first shape (the chart's if any);
// the rest follow from the nut up.
const SHAPE_FLOOR = 7;     // keep shapes within this much of the best (ignoring position)
function pickShapes(found, weights, chart = null) {
  if (!found.length) return [];
  for (const shape of found) {
    let score = 0;
    for (const k in shape.feat) score += (weights[k] || 0) * shape.feat[k];
    shape.score = score;
    shape.quality = score - (weights.pos || 0) * shape.feat.pos;
  }
  found.sort((x, y) => y.quality - x.quality || x.pos - y.pos);
  const floor = found[0].quality - SHAPE_FLOOR;
  const chartKey = chart && chart.join(',');
  const pinned = chartKey ? found.find((x) => x.frets.join(',') === chartKey) : null;
  const out = pinned ? [pinned] : [];
  for (const shape of found) {
    if (shape === pinned || shape.quality < floor) continue;
    const i = out.findIndex((o) => o.sig === shape.sig || isVariant(o, shape));
    if (i < 0) { out.push(shape); continue; }
    // of two near-equal variants, keep the one that does not mute an inner string
    const o = out[i];
    if (o !== pinned && shape.feat.inner < o.feat.inner && shape.quality >= o.quality - 2) out[i] = shape;
  }
  const first = pinned || out.reduce((x, y) => (y.score > x.score || (y.score === x.score && y.pos < x.pos) ? y : x));
  return [first, ...out.filter((x) => x !== first).sort((x, y) => x.pos - y.pos || y.score - x.score)];
}

const tabOf = (shape) => shape.frets.map((f) => (f < 0 ? 'x' : f)).join(' ');
// "open" for an open-position shape (open strings, nothing above fret 4),
// else "fret N", the lowest fretted fret counted from the capo.
const shapePlace = (shape) => (shape.pos === 0 || (shape.frets.includes(0) && openPosition(shape.frets))
  ? 'open' : `fret ${shape.pos}`);
const shortTab = (shape) => shape.frets.map((f) => (f < 0 ? 'x' : f)).join(shape.frets.some((f) => f > 9) ? ' ' : '');

// Piano shapes: the chord's notes close together as written (C9's D above
// the octave), the inversion's note in the bass, the others above it; one
// shape per place on the keyboard (every inversion for "any"). Sorted low
// to high; homeShape picks where to start. A single note (octave type) is
// played as two.
function pianoShapes(rootPc, def, inversion, inst = findInstrument('piano')) {
  const { low: LOW, keys: KEYS } = inst;
  const steps = def.span ? [0, def.span] : def.steps;
  const basses = def.span ? [0].filter(() => inversion === 'any' || !Number(inversion))
    : inversion === 'any' ? def.steps.map((_, i) => i) : [Number(inversion) || 0].filter((i) => i < def.steps.length);
  const shapes = [];
  for (const b of basses) {
    const bass = steps[b];
    const up = steps.map((st) => { let x = st; while (x < bass || (x === bass && st !== bass)) x += 12; return x - bass; });
    const offsets = [...new Set(up)].sort((x, y) => x - y);
    for (let low = LOW + mod12(rootPc + bass - LOW); low + offsets[offsets.length - 1] < LOW + KEYS; low += 12) {
      shapes.push({ frets: offsets.map((o) => low + o - LOW), pos: low - LOW, piano: true });
    }
  }
  return shapes.sort((x, y) => x.pos - y.pos || keysMid(x) - keysMid(y));
}
const keysMid = (sh, low = 0) => sh.frets.reduce((sum, k) => sum + k, 0) / sh.frets.length + low;   // a keyboard shape's average MIDI note (keys counted from `low`)
// The shape a chord starts on: the finder's first on a neck; on a keyboard
// the one nearest middle C (root position for "any").
function homeShape(shapes, root, inversion) {
  if (!shapes.length || !shapes[0].piano) return 0;
  const { low } = instrument();
  const found = shapes.filter((sh) => !sh.drawn && (inversion !== 'any' || mod12(sh.frets[0] + low) === mod12(root)));
  if (!found.length) return 0;
  const home = found.reduce((best, sh) => (Math.abs(keysMid(sh, low) - 64) < Math.abs(keysMid(best, low) - 64) ? sh : best));
  return shapes.indexOf(home);
}

// --- Chord names ---
// One namer (describeChord) for the menus' chords and any other notes (Name
// a chord): each interval above the root takes its usual role and the
// symbol is written the usual way (C7(♯11), Cm(add9), C7sus4, C(no3)). Two
// notes are named as their interval (C(M3)). Other chords become types of
// their own, id from their intervals: "i-3-5-b7-s11" (# as s, root left out).
const DEGREE_STEPS = { R: 0, b2: 1, 2: 2, b3: 3, 3: 4, 4: 5, b5: 6, 5: 7, '#5': 8, b6: 8, 6: 9, bb7: 9, b7: 10, 7: 11,
  b9: 13, 9: 14, '#9': 15, 11: 17, '#11': 18, b13: 20, 13: 21 };
const DEGREE_RANK = Object.keys(DEGREE_STEPS).sort((a, b) => DEGREE_STEPS[a] - DEGREE_STEPS[b]);   // by pitch: an object lists number-like keys first
const byDegree = (a, b) => DEGREE_RANK.indexOf(a) - DEGREE_RANK.indexOf(b);
const INTERVALS = { b2: ['m2', 'Minor 2nd'], 2: ['M2', 'Major 2nd'], b3: ['m3', 'Minor 3rd'], 3: ['M3', 'Major 3rd'],
  4: ['P4', 'Perfect 4th'], b5: ['TT', 'Tritone'], 5: ['P5', 'Perfect 5th'], b6: ['m6', 'Minor 6th'],
  6: ['M6', 'Major 6th'], b7: ['m7', 'Minor 7th'], 7: ['M7', 'Major 7th'] };
const DYAD_DEGREES = [null, 'b2', '2', 'b3', '3', '4', 'b5', '5', 'b6', '6', 'b7', '7'];
const ORDINAL = { 2: '2nd', 4: '4th', 6: '6th', 7: '7th', 9: '9th', 11: '11th', 13: '13th' };
function describeChord(degrees) {
  const d = new Set(degrees.filter((x) => x !== 'R'));
  if (d.size === 1) {
    const [x] = d;
    return { symbol: `(${INTERVALS[x][0]})`, name: `${INTERVALS[x][1]} interval` };
  }
  const third = d.has('3') ? '3' : d.has('b3') ? 'b3' : null;
  const minor = third === 'b3';
  const sev = d.has('7') ? '7' : d.has('b7') ? 'b7' : d.has('bb7') ? 'bb7' : null;
  const sus = third ? '' : d.has('4') ? '4' : d.has('2') ? '2' : '';
  const used = new Set();
  // a major 7th over an augmented triad: named so, its ♯5 still in the
  // symbol (Cmaj7(♯5), "Augmented major 7th")
  const augMajor = third === '3' && d.has('#5') && !d.has('5') && sev === '7' && !d.has('6');
  let core;
  let words;
  if (minor && d.has('b5') && sev === 'bb7') { core = 'dim7'; words = 'Diminished 7th'; used.add('b5'); }
  else if (minor && d.has('b5') && sev === 'b7') { core = 'm7♭5'; words = 'Half-diminished 7th'; used.add('b5'); }
  else if (minor && d.has('b5') && !sev && !d.has('6')) { core = 'dim'; words = 'Diminished'; used.add('b5'); }
  else if (third === '3' && d.has('#5') && sev !== '7' && !d.has('6')) { core = sev ? 'aug7' : 'aug'; words = sev ? 'Augmented 7th' : 'Augmented'; used.add('#5'); }
  else if (sev === 'b7' || sev === '7') {
    // The highest natural extension above a 7th names it (C11 implies its 9th),
    // but a dominant 13th does not imply its 11th (C13(add11) says it); a minor
    // 13th does.
    const top = ['13', '11', '9'].find((x) => d.has(x));
    const n = top || '7';
    for (const x of ['9', '11', '13']) if (top && Number(x) <= Number(top) && !(x === '11' && top === '13' && !minor)) used.add(x);
    if (sev === 'b7') { core = (minor ? 'm' : '') + n; words = `${minor ? 'Minor' : 'Dominant'} ${ORDINAL[n]}`; }
    else { core = minor ? `m(maj${n})` : `maj${n}`; words = `${minor ? 'Minor-major' : augMajor ? 'Augmented major' : 'Major'} ${ORDINAL[n]}`; }
  } else if (d.has('6')) {
    const nine = d.has('9');
    used.add('6');
    if (nine) used.add('9');
    core = (minor ? 'm' : '') + (nine ? '6/9' : '6');
    words = `${minor ? 'Minor' : 'Major'} ${nine ? 'six-nine' : '6th'}`;
  } else if (third) { core = minor ? 'm' : ''; words = minor ? 'Minor' : 'Major'; }
  else if (!sus && d.has('5')) { core = '5'; words = 'Power chord'; }
  else { core = ''; words = sus ? '' : 'Chord'; }
  for (const x of ['3', 'b3', sev, '5', sus]) used.add(x);
  if (sus) words = `${words}${words ? ', s' : 'S'}uspended ${sus === '4' ? '4th' : '2nd'}`;
  // Added notes, then altered ones, then a missing 3rd; every note is named
  // (C E G♯ A is C6(♯5), not Caug).
  const adds = ['2', '4', '6', '9', '11', '13'].filter((x) => d.has(x) && !used.has(x));
  const alts = ['b5', '#5', 'b7', 'b9', '#9', '#11', 'b13'].filter((x) => d.has(x) && !used.has(x));
  // An altered note sounding with its natural one is added, not altered
  // (C9(add♭9) keeps the 9th). Fifths are exempt: G♭ with G reads as ♯11.
  const NATURAL = { b5: '5', '#5': '5', b7: '7', b9: '9', '#9': '9', '#11': '11', b13: '13' };
  const beside = (x) => d.has(NATURAL[x]);
  const no3 = !third && !sus && core !== '5';
  let symbol = core + (sus ? `sus${sus}` : '');
  const extras = [...adds.map((x) => `add${x}`), ...alts.map((x) => (beside(x) ? `add${fmtDeg(x)}` : fmtDeg(x))), ...(no3 ? ['no3'] : [])];
  // a major chord's first added note is written plainly (Cadd9), the rest in brackets
  if (!minor && core === '' && !sus && adds.length && extras[0] === `add${adds[0]}`) symbol += extras.shift();
  if (extras.length) symbol += `(${extras.join(',')})`;
  const more = [...adds.map((x) => ORDINAL[x]), ...alts.filter((x) => !(augMajor && x === '#5')).map(fmtDeg)];
  const list = more.length > 1 ? `${more.slice(0, -1).join(', ')} and ${more[more.length - 1]}` : more.join('');
  const name = `${words}${list ? ` with ${adds.length || alts.some(beside) ? 'added ' : ''}${list}` : ''}${no3 ? ', no 3rd' : ''}`;
  return { symbol, name: name.charAt(0).toUpperCase() + name.slice(1) };
}
for (const def of ALL_CHORDS) if (def.symbol === undefined) Object.assign(def, describeChord(def.degrees));
const customDefs = new Map();
// One note in octaves is an interval type per span (C(P8), C(P15)), id "i-8", "i-15".
const OCTAVE_MAX = 8;   // the Uniso's keys span C0 to C8
const OCTAVE_WORDS = [null, 'Perfect octave', 'Double octave', 'Triple octave'];
const octaveDefs = new Map();
// Two notes more than an octave apart: a compound interval type (C(M9)),
// id "i-maj9", notes those of the simple interval.
const QUALITY = { min: ['m', 'Minor'], maj: ['M', 'Major'], perf: ['P', 'Perfect'], aug: ['A', 'Augmented'] };
const COMPOUND_SEMIS = { min: [1, 3, 8, 10], maj: [2, 4, 9, 11], perf: [5, 7], aug: [6] };
const intervalNumber = (simple) => [0, 2, 2, 3, 3, 4, 4, 5, 6, 6, 7, 7][simple];   // interval number by semitones (the tritone counts as a 4th)
const ordinalOf = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
const compoundDefs = new Map();
function compoundType(span) {
  const simple = mod12(span);
  const quality = Object.keys(COMPOUND_SEMIS).find((q) => COMPOUND_SEMIS[q].includes(simple));
  if (!quality) return undefined;
  const n = intervalNumber(simple) + 7 * Math.floor(span / 12);
  if (span < 13 || span > 12 * OCTAVE_MAX + 11) return undefined;
  if (!compoundDefs.has(span)) {
    // the degree is the compound interval: a major 9th's D is 9, not 2
    const degree = `${quality === 'min' ? 'b' : quality === 'aug' ? '#' : ''}${n}`;
    compoundDefs.set(span, { id: `i-${quality}${n}`, steps: [0, simple], degrees: ['R', degree], custom: true, span,
      symbol: `(${QUALITY[quality][0]}${n})`, name: `${QUALITY[quality][1]} ${ordinalOf(n)} interval` });
  }
  return compoundDefs.get(span);
}
function octaveType(k) {
  if (!Number.isInteger(k) || k < 1 || k > OCTAVE_MAX) return undefined;
  if (!octaveDefs.has(k)) {
    const n = 7 * k + 1;
    octaveDefs.set(k, { id: `i-${n}`, steps: [0], degrees: ['R'], custom: true, span: 12 * k,
      symbol: `(P${n})`, name: `${OCTAVE_WORDS[k] || `${k}-octave`} interval` });
  }
  return octaveDefs.get(k);
}
function customChord(id) {
  const octave = /^i-(\d+)$/.exec(String(id));
  if (octave && (octave[1] - 1) % 7 === 0) return octaveType((octave[1] - 1) / 7);
  const compound = /^i-(min|maj|perf|aug)(\d+)$/.exec(String(id));
  if (compound) {
    const n = Number(compound[2]);
    const simple = COMPOUND_SEMIS[compound[1]].find((x) => intervalNumber(x) === ((n - 1) % 7) + 1);
    const def = simple === undefined ? undefined : compoundType(simple + 12 * Math.floor((n - 1) / 7));
    return def && def.id === id ? def : undefined;
  }
  if (typeof id !== 'string' || !/^i(-[a-z0-9]+)+$/.test(id)) return undefined;
  if (customDefs.has(id)) return customDefs.get(id);
  const degrees = ['R', ...id.slice(2).split('-').map((x) => x.replace(/s/g, '#'))];
  const steps = degrees.map((x) => DEGREE_STEPS[x]);
  const ok = steps.every((x) => x !== undefined) && new Set(steps.map(mod12)).size === steps.length
    && customId(degrees) === id && (degrees.length > 2 || DYAD_DEGREES.includes(degrees[1]));
  const def = ok ? { id, steps, degrees, custom: true, ...(degrees.length === 2 ? { span: steps[1] } : {}), ...describeChord(degrees) } : undefined;
  if (customDefs.size > 200) customDefs.clear();
  customDefs.set(id, def);
  return def;
}
const customId = (degrees) => `i-${degrees.filter((x) => x !== 'R').sort(byDegree).map((x) => x.replace(/#/g, 's')).join('-')}`;
// The interval some pitches make, its root the lowest: one note in octaves
// spans lowest to highest (C3 C4 C5: C(P15)); two notes span from the lowest
// to the other's lowest occurrence (C4 D5 D6: C(M9); C4 D4 D5: C(M2)).
// undefined for one pitch, three or more notes, or too wide.
function intervalOf(midis) {
  const low = Math.min(...midis);
  const pcs = new Set(midis.map(mod12));
  if (pcs.size === 1) return octaveType((Math.max(...midis) - low) / 12);
  if (pcs.size !== 2) return undefined;
  const span = Math.min(...midis.filter((m) => mod12(m - low))) - low;
  return span < 12 ? customChord(customId(['R', DYAD_DEGREES[span]])) : compoundType(span);
}
// degree of a note `above` semitones over the root: R, octaves 8, 15..., else
// the interval's degree and its octaves (C(M9)'s D6 is 16); null if none
function intervalDegree(def, above) {
  if (!mod12(above)) return above > 0 ? String(7 * (above / 12) + 1) : above === 0 ? 'R' : null;
  const m = def.steps.length === 2 ? /^(b|#)?(\d+)$/.exec(def.degrees[1]) : null;
  const k = (above - def.span) / 12;
  return m && Number.isInteger(k) && k >= 0 ? `${m[1] || ''}${Number(m[2]) + 7 * k}` : null;
}
function chordOf(degrees) {
  const key = degrees.slice().sort(byDegree).join(' ');
  return ALL_CHORDS.find((c) => c.degrees.slice().sort(byDegree).join(' ') === key) || customChord(customId(degrees));
}
// Each note's role above a root. null for two 7ths with no 3rd; with a 3rd,
// the major 7th is the chord's and the other added (Cmaj7(add♭7)).
function degreesOver(root, pcs) {
  const i = new Set(pcs.map((pc) => mod12(pc - root)).filter((x) => x));
  const has = (x) => i.has(x);
  if (has(10) && has(11) && !has(3) && !has(4)) return null;
  const third = has(4) ? '3' : has(3) ? 'b3' : null;
  const sev = has(10) || has(11);
  // a diminished 7th only over a ♭5: with the 5th, the tritone is a ♯11 and this a 6th
  const role = (x) => ({
    1: 'b9', 2: third || has(5) ? '9' : '2', 3: has(4) ? '#9' : 'b3', 4: '3', 5: third ? '11' : '4',
    6: has(7) ? '#11' : 'b5', 7: '5', 8: has(7) || has(6) || third === 'b3' ? 'b13' : '#5',
    9: sev ? '13' : third === 'b3' && has(6) && !has(7) ? 'bb7' : '6', 10: 'b7', 11: '7' })[x];
  return ['R', ...[...i].map(role)].sort(byDegree);
}

// --- Naming a chord from its notes ---
// One reading per possible root, best first. A menu type comes first for a
// root when all its tones are there (or all but the optional ones); else the
// general name above that root. Preferred: complete menu types in any
// inversion (x3221x is Am/C, not C6 no 5th), root in the bass, simpler types,
// a 5th, fewer altered or added notes, notes in the shown scale.
function nameChord(midis, scalePcs = null) {
  const pcs = [...new Set(midis.map(mod12))];
  const interval = pcs.length <= 2 ? intervalOf(midis) : undefined;
  if (pcs.length === 1) return interval ? [{ root: pcs[0], def: interval, bassIndex: 0, missing: [], score: 0 }] : [];
  const bass = mod12(Math.min(...midis));
  // Two notes over an octave apart are that interval (C4 G5: C(P12)), not a
  // power chord, unless the bass has its 5th within the octave above it.
  const compound = Boolean(interval && interval.span > 12)
    && !midis.some((m) => mod12(m) === bass && midis.some((x) => x > m && x - m < 12));
  const best = new Map();
  const offer = (r) => { const was = best.get(r.root); if (!was || r.score > was.score) best.set(r.root, r); };
  const fits = (root, def) => Boolean(scalePcs) && chordTones(root, def).every((t) => scalePcs.has(t.pc));
  CHORDS.forEach((group, rank) => group.items.forEach((def, order) => {
    const upper = def.degrees.includes('11') || def.degrees.includes('13');
    for (const root of pcs) {
      if (compound && root === bass) continue;
      const tones = chordTones(root, def);
      const tonePcs = new Set(tones.map((t) => t.pc));
      if (!pcs.every((pc) => tonePcs.has(pc))) continue;
      const missing = tones.filter((t) => !pcs.includes(t.pc));
      if (missing.some((t) => !((t.deg === '5' && tones.length >= 4) || (t.deg === '9' && upper)))) continue;
      const bassIndex = tones.findIndex((t) => t.pc === bass);
      const score = (bassIndex === 0 ? 4 : 0) - 4.5 * missing.length - 0.5 * rank - 0.01 * order + (fits(root, def) ? 0.3 : 0);
      offer({ root, def, bassIndex, missing: missing.map((t) => t.deg), score });
    }
  }));
  // General names for roots no menu type reads: two notes by their interval
  // above the bass, more on each note as root.
  const roots = pcs.length === 2 ? [bass] : pcs;
  for (const root of roots) {
    if (best.has(root)) continue;
    const degrees = pcs.length === 2 ? null : degreesOver(root, pcs);
    const def = pcs.length === 2 ? interval : degrees && chordOf(degrees);
    if (!def) continue;
    const tones = chordTones(root, def);
    const bassIndex = tones.findIndex((t) => t.pc === bass);
    const odd = def.degrees.filter((x) => ['b5', '#5', 'b9', '#9', '#11', 'b13'].includes(x)).length;
    const adds = def.custom && !def.degrees.some((x) => ['b7', '7', 'bb7'].includes(x)) ? def.degrees.filter((x) => ['9', '11', '13'].includes(x)).length : 0;
    const no3 = def.symbol.includes('no3');
    const no5 = pcs.length > 2 && !def.degrees.some((x) => ['5', 'b5', '#5'].includes(x));   // D/A, not A6sus4
    // a general name ranks below any complete menu type, in any inversion
    const general = !def.custom ? 0 : pcs.length === 2 ? 2.5 : 5.5;
    const score = (bassIndex === 0 ? 4 : 0) - general - 0.8 * odd - 0.4 * adds - 1.5 * no3 - 2 * no5 + (fits(root, def) ? 0.3 : 0);
    offer({ root, def, bassIndex, missing: [], score });
  }
  return [...best.values()].map((r) => closeAdded(r, midis, bass))
    .sort((a, b) => b.score - a.score || a.def.symbol.length - b.def.symbol.length);
}
// A triad's added 2nd/9th or 4th/11th is named by where it is played: within
// the octave above the root's lowest note it is add2/add4 (C4 D4 E4 G4: Cadd2),
// higher or only below it add9/add11; played in both places, the nearer wins.
const CLOSE_ADDED = { 9: ['2', 2], 11: ['4', 5] };   // compound degree: [its simple degree, its semitones above the root]
function closeAdded(r, midis, bass) {
  const d = r.def.degrees;
  if (!(d.includes('3') || d.includes('b3')) || !d.includes('5') || !d.some((x) => CLOSE_ADDED[x])
    || !d.every((x) => ['R', '3', 'b3', '5', '9', '11'].includes(x))) return r;   // only triads with added notes: with a 7th, 6th or alteration, 9 and 11 stay
  const low = Math.min(...midis.filter((m) => mod12(m) === r.root));
  const close = (x) => {
    const above = midis.filter((m) => mod12(m - r.root) === CLOSE_ADDED[x][1] && m > low);
    return above.length > 0 && Math.min(...above) - low < 12;
  };
  const swap = (x) => (CLOSE_ADDED[x] && close(x) ? CLOSE_ADDED[x][0] : x);
  if (d.every((x) => swap(x) === x)) return r;
  const def = chordOf(d.map(swap));
  if (!def) return r;
  return { ...r, def, bassIndex: chordTones(r.root, def).findIndex((t) => t.pc === bass), missing: r.missing.map(swap) };
}
