'use strict';

// --- 3. State ---
// Saved to localStorage: the instrument, switches, chord and scale, plus
// each instrument's tuning, capo and inversion. The shape shown comes back
// as its chip remembers it.
function defaultState() {
  return {
    instrument: 'guitar',
    flats: false,
    allTones: false,
    scaleOnly: true,
    scaleGroups: true,
    leftHanded: false,
    octaves: false,
    muteTaps: false,
    nameFromCapo: true,               // with a capo, names as played above it (nameShift)
    sevenths: false,                  // the scale panel lists its seventh chords, not its triads
    tuning: {},                       // per instrument: a preset id, 'custom', or 'saved:<notes>' (savedId)
    capo: {},                         // per instrument; absent when none
    custom: {},                       // per instrument: open string pitches
    saved: {},                        // per instrument: [{ name, strings }]
    chord: { on: true, root: 0, type: 'maj', letter: null, letterAt: 0 },   // off: type null. letter, letterAt: a root name picked or from a link (letterOf)
    list: [],                         // [{ root, type, bass, letter, inversions, shapes, used }], all instruments
    recent: [],                       // recent chords not in the list, newest first (RECENT_KEEP kept, RECENT_MAX shown)
    drawn: [],                        // Name a chord's custom shapes: [{ root, type, neck, frets }], newest last
    inversion: { ...DEFAULT_INVERSION },
    shape: null,                      // this visit only; null: the chord's home shape (homeShape)
    loose: false,                     // the chord shown is a link's, on a shape its chip does not have (applyLink)
    scale: { on: true, root: 0, type: 'major', letter: null, letterAt: 0 },   // off: type null. letter, letterAt: as for chord
    share: { neck: true, chord: true, scale: true, list: true },   // what Share puts in the link (`list` was once `recent`: renamed so old saves reset it)
    folded: { chord: false, scale: false },
  };
}

const PREF_SWITCHES = ['flats', 'allTones', 'octaves', 'scaleOnly', 'scaleGroups', 'leftHanded', 'muteTaps', 'nameFromCapo', 'sevenths'];
// Saved settings have two parts: prefs, and work (what a link can also hold,
// written in the same text forms). Every value is validated on read; a bad
// or missing one keeps its default.
function readSaved() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    return saved && saved.v === SAVE_VERSION ? saved : null;
  } catch { return null; }
}
function loadState(saved) {
  const s = defaultState();
  try {
    if (saved === undefined) {
      for (const key of OLD_STORAGE_KEYS) localStorage.removeItem(key);
      saved = readSaved();
    }
    if (!saved || saved.v !== SAVE_VERSION) return s;
    const prefs = saved.prefs || {};
    const work = saved.work || {};
    for (const k of PREF_SWITCHES) {
      if (typeof prefs[k] === 'boolean') s[k] = prefs[k];
    }
    for (const k of Object.keys(s.share)) {
      if (prefs.share && typeof prefs.share[k] === 'boolean') s.share[k] = prefs.share[k];
    }
    for (const k of Object.keys(s.folded)) {
      if (prefs.folded && typeof prefs.folded[k] === 'boolean') s.folded[k] = prefs.folded[k];
    }
    if (readInstrument(work.instrument)) s.instrument = work.instrument;
    for (const { id } of INSTRUMENTS) {
      for (const e of Array.isArray(work.saved && work.saved[id]) ? work.saved[id] : []) {
        const name = cleanName(e && e.name);
        const notes = e && readCustom(id, e.tuning);
        if (!name || !notes || savedTunings(id, s.saved).some((t) => sameStrings(t, notes))) continue;
        (s.saved[id] = s.saved[id] || []).push({ name, strings: notes });
      }
      const strings = readCustom(id, work.custom && work.custom[id]);
      if (strings) s.custom[id] = strings;
      const t = work.tuning && work.tuning[id];
      const known = t === 'custom' ? strings
        : String(t).startsWith('saved:') ? savedTunings(id, s.saved).some((x) => x.id === t) : readTuning(id, t);
      if (known) s.tuning[id] = t;
      const preset = strings && matchTuning(id, strings, s.saved);
      if (preset && s.tuning[id] === 'custom') s.tuning[id] = preset.id;
      if (strings && sameStrings(tuningsOf(id)[0], strings)) delete s.custom[id];
      // saves from when one capo served all instruments: it goes to the current one
      const c = readCapo(typeof work.capo === 'number' ? (id === s.instrument ? work.capo : 0) : work.capo && work.capo[id], id);
      if (c) s.capo[id] = c;
    }
    for (const { id } of INSTRUMENTS) {
      const v = work.inversion && work.inversion[id];
      if (INVERSIONS.includes(v)) s.inversion[id] = v;
    }
    const chord = readChord(work.chord);
    if (chord) s.chord = chord.def ? { on: true, root: chord.root, type: chord.def.id, ...readPlayed(chord, work.chordName, work.chordNameAt, chordNameAs) } : { on: false, root: chord.root, type: null, ...letterPair(null) };
    s.chordBass = chord && chord.def ? chord.bass : null;
    s.looseFrets = chord && chord.def && chord.frets ? chord.frets : null;
    const scale = readScale(work.scale);
    if (scale) s.scale = scale.def ? { on: true, root: scale.root, type: scale.def.id, ...readPlayed(scale, work.scaleName, work.scaleNameAt, rootAs) } : { on: false, root: scale.root, type: null, ...letterPair(null) };
    const entry = (e) => {
      const r = e && readChord(e.chord);
      if (!r || !r.def) return null;
      const bass = Number.isInteger(e.bass) && e.bass >= 0 && e.bass < r.def.steps.length ? e.bass : undefined;
      const at = readShift(e.nameAt);
      const letter = pickedLetter(r.root, r.def, readName(e.name), chordNameAs, at);
      return { root: r.root, type: r.def.id, bass, used: Number(e.used) || 0, inversions: readInversions(e.inversions || e.voicings), shapes: readShapes(e.shapes), ...entryPair(letterPair(letter, at)) };
    };
    const known = (r) => [...s.list, ...s.recent].some((x) => sameEntry(x, r));
    // Saves from before recent chords: every chord was in the list, and the
    // lone pre-list chord (solo) becomes the recent one.
    const recent = Array.isArray(work.recent) ? work.recent : work.solo ? [work.solo] : [];
    for (const e of Array.isArray(work.list) ? work.list : []) {
      const r = entry(e);
      if (r && s.list.length < LIST_MAX && !known(r)) s.list.push(r);
    }
    for (const e of recent) {
      const r = entry(e);
      if (r && s.recent.length < RECENT_KEEP && !known(r)) s.recent.push(r);
    }
    for (const d of Array.isArray(work.drawn) ? work.drawn : []) {
      const c = d && readChord(d.chord);
      if (!c || !c.def || !NECK_RE.test(d.neck) || !FRETS_RE.test(d.frets)) continue;
      s.drawn = s.drawn.filter((x) => !(x.root === c.root && x.type === c.def.id && x.neck === d.neck && x.frets === d.frets));
      s.drawn.push({ root: c.root, type: c.def.id, neck: d.neck, frets: d.frets });
    }
    s.drawn = s.drawn.slice(-DRAWN_MAX);
    // earlier visits' recent chords get negative `used`, ranking below this visit's picks
    s.recent.map((r, i) => [r, i]).sort(([a, i], [b, j]) => a.used - b.used || i - j)
      .forEach(([r], rank) => { r.used = rank - RECENT_KEEP; });
  } catch {
  }
  return s;
}

// Saved under one spelling whatever the scale shown (D♯m and E♭m are both
// "Ds-min"), or two tabs with different scales would see one chip as two.
const savedChord = (root, type) => `${noteToken(plainNote(root, false))}-${type}`;
const savedEntry = (r) => {
  const at = Number.isInteger(r.letter) ? r.letterAt || 0 : 0;
  const name = atShift(at, () => chordNameAs(r.root, r.letter));
  return { chord: savedChord(r.root, r.type), bass: r.bass, ...(name ? { name: noteToken(name), ...(at ? { nameAt: at } : {}) } : {}), inversions: r.inversions, shapes: r.shapes };
};
function sharedForm(s) {
  const { share, folded } = s;
  return copyJSON({
    prefs: { ...Object.fromEntries(PREF_SWITCHES.map((k) => [k, s[k]])), share, folded },
    saved: Object.fromEntries(Object.entries(s.saved).filter(([, list]) => list.length)
      .map(([id, list]) => [id, list.map((t) => ({ name: t.name, tuning: customText(t.strings) }))])),
    list: s.list.map(savedEntry),
    drawn: s.drawn.map((d) => ({ chord: savedChord(d.root, d.type), neck: d.neck, frets: d.frets })),
  });
}
function savedForm() {
  const shared = sharedForm(state);
  const order = [...state.recent].sort((a, b) => a.used - b.used);
  const shown = state.chord.on ? currentChord() : null;
  const saved = {
    v: SAVE_VERSION,
    prefs: shared.prefs,
    work: {
      instrument: state.instrument,
      tuning: state.tuning,
      custom: Object.fromEntries(Object.entries(state.custom).map(([id, strings]) => [id, customText(strings)])),
      saved: shared.saved,
      capo: state.capo,
      inversion: state.inversion,
      chord: shown ? chordBassText(shown.root, shown.def, shown.bassIndex, state.chord) + (state.loose && shown.shape ? `.${fretsText(shown.shape.frets)}` : '')
        : noteToken(plainNote(state.chord.root, false)),
      ...playedFields('chord', shown && playedName(state.chord, shown.root, chordNameAs)),
      scale: state.scale.on ? scaleText(state.scale.root, findScale(state.scale.type)) : noteToken(plainNote(state.scale.root, false)),
      ...playedFields('scale', state.scale.on && playedName(state.scale, state.scale.root, rootAs)),
      list: shared.list,
      recent: state.recent.map((r) => ({ ...savedEntry(r), used: order.indexOf(r) })),
      drawn: shared.drawn,
    },
  };
  return copyJSON(saved);
}

// Tabs: each shows its own view (neck, chord, scale, inversion, recent
// chords; the last saved one is what a reload opens), while prefs and the
// library (saved tunings, chord list, custom shapes) are shared. A save
// writes this tab's view, and only the shared parts it changed since it
// last saw them (sharedBase), merged into what is stored (mergeShared), so
// an older tab never erases a newer one's work. Another tab's save (storage
// event) or this tab regaining focus pulls the shared parts in (syncShared).
let sharedBase = null;
let viewWritten = null;
// Both are deep copies: sharing objects with the state would make every
// on-screen change look already saved.
const copyJSON = (x) => JSON.parse(JSON.stringify(x));
const SHARED_WORK = ['saved', 'list', 'drawn'];
const sharedOf = (saved) => ({ prefs: saved.prefs, ...Object.fromEntries(SHARED_WORK.map((k) => [k, saved.work[k]])) });
// What is stored, its shared parts normalized as a reload would read them,
// so they compare with this tab's. null: nothing stored.
const storedShared = () => { const stored = readSaved(); return stored ? sharedForm(loadState(stored)) : null; };
const viewOf = (saved) => Object.fromEntries(Object.entries(saved.work).filter(([k]) => !SHARED_WORK.includes(k)));
const sortedJSON = (x) => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v));
const sameJSON = (a, b) => sortedJSON(a) === sortedJSON(b);
// Three-way merge of this tab's shared parts (mine, changed from base) into
// what is stored (theirs):
// - prefs: mine where I changed them, else theirs
// - saved tunings (keyed by notes): theirs, plus my additions, minus my
//   removals, with my renames
// - chord list (keyed by chord and bass): my order if I reordered, else
//   theirs; each side's additions and removals applied; chips in both
//   merged part by part (mergeChip)
// - custom shapes: theirs, plus mine added, minus mine removed
function mergeShared(base, mine, theirs) {
  if (!theirs) return mine;
  base = base || { prefs: {}, saved: {}, list: [], drawn: [] };
  const prefs = { ...theirs.prefs };
  for (const k of Object.keys(mine.prefs)) if (!sameJSON(mine.prefs[k], base.prefs && base.prefs[k])) prefs[k] = mine.prefs[k];
  const keyed = (list, key) => new Map((list || []).map((x) => [key(x), x]));
  const pick = (k, B, M, T, combine) => (M.has(k) && T.has(k) ? combine(M.get(k), B.get(k), T.get(k)) : M.has(k) ? M.get(k) : T.get(k));
  const mergeSet = (b, m, t, key, combine = (mm, bb, tt) => tt, placed = false) => {
    const [B, M, T] = [keyed(b, key), keyed(m, key), keyed(t, key)];
    const out = [...T.keys()].filter((k) => !(B.has(k) && !M.has(k)));
    const mk = [...M.keys()];
    for (let i = mk.length - 1; i >= 0; i--) {
      if (B.has(mk[i]) || T.has(mk[i])) continue;
      const next = placed ? mk.slice(i + 1).find((k) => out.includes(k)) : undefined;
      out.splice(next === undefined ? out.length : out.indexOf(next), 0, mk[i]);
    }
    return out.map((k) => pick(k, B, M, T, combine));
  };
  const saved = {};
  for (const id of new Set([...Object.keys(theirs.saved || {}), ...Object.keys(mine.saved || {})])) {
    const list = mergeSet((base.saved || {})[id], (mine.saved || {})[id], (theirs.saved || {})[id], (t) => t.tuning, (m, b, t) => (b && m.name !== b.name ? m : t));
    if (list.length) saved[id] = list;
  }
  const chipKey = (e) => `${e.chord}*${e.bass}`;
  // reordered: the chips present in both versions are in another order
  const [was, is] = [(base.list || []).map(chipKey), (mine.list || []).map(chipKey)];
  let list;
  if (sameJSON(is.filter((k) => was.includes(k)), was.filter((k) => is.includes(k)))) {
    list = mergeSet(base.list, mine.list, theirs.list, chipKey, mergeChip, true);
  } else {
    const [B, M, T] = [keyed(base.list, chipKey), keyed(mine.list, chipKey), keyed(theirs.list, chipKey)];
    const keys = [...M.keys()].filter((k) => !(B.has(k) && !T.has(k)));
    for (const k of T.keys()) if (!B.has(k) && !keys.includes(k)) keys.push(k);
    list = keys.map((k) => pick(k, B, M, T, mergeChip));
  }
  const drawn = mergeSet(base.drawn, mine.drawn, theirs.drawn, (d) => JSON.stringify(d)).slice(-DRAWN_MAX);
  return { prefs, saved, list: list.slice(0, LIST_MAX), drawn };
}
// A chip in both: each remembered shape (per neck) and inversion (per
// instrument) is mine where I changed it, else theirs; likewise its name
// (name and nameAt together). Base unknown: mine where I have it, else theirs.
function mergeChip(m, b, t) {
  b = b || {};
  const byKey = (k) => {
    const [bm, mm] = [b[k] || {}, m[k] || {}];
    const out = { ...(t[k] || {}) };
    for (const key of new Set([...Object.keys(bm), ...Object.keys(mm)])) {
      if (sameJSON(mm[key], bm[key])) continue;
      if (Object.hasOwn(mm, key)) out[key] = mm[key]; else delete out[key];
    }
    return out;
  };
  const named = sameJSON([m.name, m.nameAt], [b.name, b.nameAt]) ? t : m;
  return {
    chord: t.chord, bass: t.bass,
    ...(named.name ? { name: named.name, ...(named.nameAt ? { nameAt: named.nameAt } : {}) } : {}),
    inversions: byKey('inversions'), shapes: byKey('shapes'),
  };
}
function saveState() {
  pruneDrawn();
  const own = savedForm();
  const mine = sharedOf(own);
  const view = viewOf(own);
  if (sharedBase && sameJSON(mine, sharedBase) && sameJSON(view, viewWritten)) return;
  const merged = mergeShared(sharedBase, mine, storedShared());
  const out = { v: SAVE_VERSION, prefs: merged.prefs, work: { ...view, ...Object.fromEntries(SHARED_WORK.map((k) => [k, merged[k]])) } };
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(out)); } catch { }
  sharedBase = copyJSON(merged);
  viewWritten = copyJSON(view);
  if (!sameJSON(merged, mine)) { adoptShared(out); requestAnimationFrame(render); }
}
function adoptShared(saved) {
  const s = loadState(saved);
  // Keep the shape on screen: shapes are picked by index, and a custom
  // shape from another tab can be inserted before it.
  const was = state.chord.on ? currentChord() : null;
  const keep = was && was.shape ? fretsText(was.shape.frets) : null;
  const inUse = drawnInUse();
  const drawnBefore = state.drawn;
  for (const k of PREF_SWITCHES) state[k] = s[k];
  state.share = s.share;
  state.folded = s.folded;
  // a saved tuning on screen that another tab deleted: kept as a custom one
  for (const [id, t] of Object.entries(state.tuning)) {
    if (!String(t).startsWith('saved:') || savedTunings(id, s.saved).some((x) => x.id === t)) continue;
    const strings = readCustom(id, String(t).slice(6));
    if (strings) { state.custom[id] = strings; state.tuning[id] = 'custom'; } else state.tuning[id] = tuningsOf(id)[0].id;
  }
  state.saved = s.saved;
  for (const r of s.list) if (r.bass === undefined) r.bass = legacyBass(r);
  state.list = s.list;
  state.recent = state.recent.filter((r) => !state.list.some((x) => sameEntry(x, r)));
  state.drawn = s.drawn;
  const sameDrawn = (x, d) => x.neck === d.neck && drawnKey(x.root, x.type, x.frets) === drawnKey(d.root, d.type, d.frets);
  for (const d of drawnBefore) if (inUse.has(drawnKey(d.root, d.type, d.frets)) && !state.drawn.some((x) => sameDrawn(x, d))) state.drawn.push(d);
  const now = keep !== null ? currentChord() : null;
  if (now && (!now.shape || fretsText(now.shape.frets) !== keep)) {
    const at = now.shapes.findIndex((sh) => fretsText(sh.frets) === keep);
    if (at >= 0) state.shape = at;
  }
  // the chip's root name may have been changed in another tab
  const entry = recentEntry();
  if (entry && state.list.includes(entry)) Object.assign(state.chord, pairOf(entry));
}
function syncShared() {
  const theirs = storedShared();
  if (!theirs || !sharedBase) return;
  if (sameJSON(theirs, sharedBase)) return;
  const mine = sharedOf(savedForm());
  const merged = mergeShared(sharedBase, mine, theirs);
  adoptShared({ v: SAVE_VERSION, prefs: merged.prefs, work: { ...viewOf(savedForm()), ...Object.fromEntries(SHARED_WORK.map((k) => [k, merged[k]])) } });
  sharedBase = copyJSON(theirs);
  render();
}

// Text forms used by links and saves, each written one way and validated
// on read. Note: "A", "Bb", "Fs" (s for sharp: # would be escaped in a
// link). Chord: root as spelled on screen, hyphen, type ("A-m7"), then
// optionally "*" and the bass note, and "." and the frets
// ("A-m7.x-0-2-0-1-0"); a root alone means no chord. Scale:
// "A-minor-pentatonic", or a root alone for none.
const noteToken = (n) => LETTERS[n.letter] + (n.acc > 0 ? 's'.repeat(n.acc) : 'b'.repeat(-n.acc));
function readName(text) {
  // up to five: a root with three accidentals plus a doubly altered degree
  // (B♯𝄪aug's fifth F♯𝄪𝄪); test/link-notes.test.js covers every chord note
  const m = /^([A-Ga-g])([#s♯]{1,5}|[b♭]{1,5})?$/.exec(text || '');
  if (!m) return null;
  const acc = m[2] ? (/[#s♯]/.test(m[2]) ? 1 : -1) * m[2].length : 0;
  const letter = LETTERS.indexOf(m[1].toUpperCase());
  return { pc: mod12(LETTER_PC[letter] + acc), letter, acc };
}
const readNote = (text) => { const n = readName(text); return n ? n.pc : null; };
// The letter of a root's name as read from a link or save, or null when it
// is not a name of that root (rootAs for scales, chordNameAs for chords).
// at: the naming shift (capo) it was written under.
function pickedLetter(root, def, name, as = rootAs, at = 0) {
  return atShift(at, () => (name && def && mod12(name.pc + at) === mod12(root) && as(root, name.letter) ? name.letter : null));
}
const readShift = (v) => (Number.isInteger(v) && v > 0 && v <= MAX_CAPO ? v : 0);
// A root name picked under a capo is stored apart ({ name, at }) from the
// sounding name, which readers without that capo use; readPlayed accepts
// it only as a name of that root under that capo.
function playedName(x, root, as) {
  const at = x && Number.isInteger(x.letter) ? x.letterAt || 0 : 0;
  const n = at ? atShift(at, () => as(root, x.letter)) : null;
  return n ? { name: noteToken(n), at } : null;
}
const playedFields = (key, played) => (played ? { [`${key}Name`]: played.name, [`${key}NameAt`]: played.at } : {});
function readPlayed(read, name, at, as) {
  const shift = readShift(at);
  const played = shift ? pickedLetter(read.root, read.def, readName(name), as, shift) : null;
  return played !== null ? letterPair(played, shift) : letterPair(read.letter, 0);
}
const fretsText = (frets) => frets.map((f) => (f < 0 ? 'x' : f)).join('-');
const FRETS_RE = /^(x|\d{1,2})(-(x|\d{1,2}))*$/;
function readPair(text) {
  const m = /^([^-]+)(?:-(.+))?$/.exec(text || '');
  const name = m ? readName(m[1]) : null;
  return name ? { root: name.pc, name, id: m[2] || null } : null;
}
// Chord as saved: spelled on its own (no scale) with any picked root name,
// so it reads the same under another scale; "*bass" when not the root, as
// chips are told apart by it.
const chordBassText = (root, def, bass, x = null) => atShift(0, () => {
  const spell = ownChordSpelling(root, def, letterOf(x));
  return `${noteToken(spell.root)}-${def.id}${bass ? `*${noteToken(spell.notes[bass])}` : ''}`;
});
// Chord as linked: spelled as on screen, including the scale's name for
// its root (C♯ in C♯ major is "Cs-maj").
const shownChordText = (root, def, bass, x = null) => atShift(0, () => {
  const spell = chordSpelling(root, def, letterOf(x));
  return `${noteToken(spell.root)}-${def.id}${bass ? `*${noteToken(spell.notes[bass])}` : ''}`;
});
const scaleText = (root, def) => atShift(0, () => `${noteToken(scaleSpelling(root, def).root)}-${def.id}`);
// → { root, def (null: none), frets ('' if none), bass (index in the
// chord's notes, null if not given), letter }, or null when invalid
function readChord(text) {
  const [name, frets = ''] = String(text || '').split('.');
  const [pairText, bassText] = name.split('*');
  const pair = readPair(pairText);
  const def = pair && pair.id && findChord(pair.id);
  if (!pair || (pair.id && (!def || def.id !== pair.id)) || (frets && !FRETS_RE.test(frets))) return null;
  const pc = def && bassText ? readNote(bassText) : null;
  const at = pc === null ? -1 : def.steps.findIndex((st) => mod12(pair.root + st) === pc);
  return { root: pair.root, def: def || null, frets, bass: at >= 0 ? at : null, letter: pickedLetter(pair.root, def, pair.name, chordNameAs) };
}
function readScale(text) {
  const pair = readPair(text);
  const def = pair && pair.id && findScale(pair.id);
  if (!pair || (pair.id && (!def || def.id !== pair.id))) return null;
  return { root: pair.root, def: def || null, letter: pickedLetter(pair.root, def, pair.name) };
}
const readInstrument = (id) => (findInstrument(id) ? id : null);
const readTuning = (inst, id) => (tuningsOf(inst).some((t) => t.id === id) ? id : null);
const pitchToken = (m) => `${noteToken(plainNote(m, false))}${Math.floor(m / 12) - 1}`;
const customText = (strings) => strings.map(pitchToken).join('-');
// The octave can be -1 (5-string bass low B down an octave: "B-1-E1-..."),
// so notes are read with their octave instead of split at every hyphen.
const PITCH_RE = /^([A-Ga-g](?:[#s♯]{1,2}|[b♭]{1,2})?)(-?\d)(?:-(?=.)|$)/;
function readCustom(inst, text) {
  const base = tuningsOf(inst)[0].strings;
  if (!base.length) return null;   // keyboards have no strings to tune
  const strings = [];
  for (let rest = String(text || ''), m; rest; rest = rest.slice(m[0].length)) {
    m = PITCH_RE.exec(rest);
    if (!m) return null;
    const pc = readNote(m[1]);
    const letter = m[1][0].toUpperCase();
    const acc = mod12(pc - LETTER_PC[LETTERS.indexOf(letter)] + 6) - 6;
    strings.push((Number(m[2]) + 1) * 12 + LETTER_PC[LETTERS.indexOf(letter)] + acc);
  }
  if (strings.length !== base.length) return null;
  return strings.every((m, i) => m !== null && Math.abs(m - base[i]) <= CUSTOM_RANGE) ? strings : null;
}
const maxCapo = (inst) => Math.min(MAX_CAPO, findInstrument(inst).frets - SHAPE_SPAN);   // leave a hand's width of frets above the capo
function readCapo(value, inst) {
  const c = Number(value);
  return Number.isInteger(c) && c >= 0 && c <= maxCapo(inst) ? c : null;
}
function readInversions(value) {
  const inversions = {};
  for (const [inst, v] of Object.entries(value && typeof value === 'object' ? value : {})) {
    if (findInstrument(inst) && INVERSIONS.includes(v)) inversions[inst] = v;
  }
  return inversions;
}
function readShapes(value) {
  const shapes = {};
  for (const [ctx, frets] of Object.entries(value && typeof value === 'object' ? value : {})) {
    if (typeof frets === 'string' && FRETS_RE.test(frets)) shapes[ctx] = frets;
  }
  return shapes;
}

// Share links (the address bar itself is kept clean):
// ?instrument=guitar&tuning=drop-d&capo=2
// &chord=A-m7*C.x-3-2-0-1-0&scale=A-minor-pentatonic
// &list=C-maj_Fs-m.2-4-4-2-2-2_F-maj
// Parts not shared are left out, as are a default tuning and capo. Display
// settings (left-handed, flats, octaves...) are never shared. Chords use the
// same text form alone and in the list (see noteToken); frets are written
// so the link keeps its shape even if the shape finder changes, and left
// out when the link would open on that shape anyway (shapeToken). The
// inversion is not written: the chord opens in the one for its bass
// (plainInversion); old links may still carry "inversion" or "voicing".
const NONE = 'none';   // the chord or scale was off where the link was made
const LINK_KEYS = ['instrument', 'tuning', 'capo', 'inversion', 'voicing', 'chord', 'scale', 'list'];
const INVERSIONS = [...INVERSION_NAMES.keys()].map(String).concat('any');   // a bass note index (up to twelve, see INVERSION_NAMES), or 'any'
// ".frets" for a chord when it would not open on that shape by itself:
// only with the neck, and always for a custom shape.
function shapeToken(root, def, { shapes, index, inversion }, bass) {
  const shape = shapes[index];
  if (!shape) return '';
  const plain = index === homeShape(shapes, root, inversion) && !shape.drawn && plainInversion(root, def, bass) === inversion;
  return plain ? '' : `.${fretsText(shape.frets)}`;
}
const namedInversion = (def, bass) => {
  const want = String(Number.isInteger(bass) ? bass : 0);
  return inversionFor(def, want) === want ? want : null;
};
// The inversion a link's chord opens in for its bass: the default one when
// its first shape already has that bass, else that bass's; null when this
// neck has no shape with that bass.
function plainInversion(root, def, bass) {
  const want = String(bass);
  if (inversionFor(def, want) !== want || !listShapes(root, def, want).length) return null;
  const usual = inversionFor(def, DEFAULT_INVERSION[state.instrument]);
  const shapes = listShapes(root, def, usual);
  const first = shapes[homeShape(shapes, root, usual)];
  return first && bassIndexOf(root, def, first) === bass ? usual : want;
}
function chordToken(neck) {
  const ch = currentChord();
  return shownChordText(ch.root, ch.def, ch.bassIndex, state.chord) + (neck ? shapeToken(ch.root, ch.def, ch, ch.bassIndex) : '');
}
function listToken(entry, neck) {
  const def = findChord(entry.type);
  return shownChordText(entry.root, def, entry.bass, entry) + (neck ? shapeToken(entry.root, def, chipShape(entry), entry.bass) : '');
}

function linkParams({ neck = true, chord = true, scale = true, recent = false } = {}) {
  const p = new URLSearchParams();
  const inst = instrument();
  if (neck) {
    p.set('instrument', state.instrument);
    if (inst.tuning.custom || inst.tuning.saved) p.set('tuning', customText(inst.strings));   // a custom or saved tuning is shared as its notes, not its name
    else if (inst.tuning.id !== 'standard') p.set('tuning', inst.tuning.id);
    if (capo()) p.set('capo', String(capo()));
  }
  // A chord that is off is written as "none" (opening clears the reader's);
  // one left out of the share is absent (the reader's stays). Same for the
  // scale. Root names picked under the capo go in chordas, listas and scaleas
  // (playedName).
  const played = (x, root, as) => { const n = neck && capo() ? playedName(x, root, as) : null; return n && n.at === capo() ? n.name : ''; };
  if (!state.chord.on) p.set('chord', NONE);
  else if (chord) p.set('chord', chordToken(neck));
  if (state.chord.on && chord && played(state.chord, state.chord.root, chordNameAs)) p.set('chordas', played(state.chord, state.chord.root, chordNameAs));
  if (recent && state.list.length) {
    p.set('list', state.list.map((r) => listToken(r, neck)).join('_'));
    const names = state.list.map((r) => played(r, r.root, chordNameAs));
    if (names.some(Boolean)) p.set('listas', names.join('_'));
  }
  if (!state.scale.on) p.set('scale', NONE);
  else if (scale) p.set('scale', scaleText(state.scale.root, findScale(state.scale.type)));
  if (state.scale.on && scale && played(state.scale, state.scale.root, rootAs)) p.set('scaleas', played(state.scale, state.scale.root, rootAs));
  return p;
}

// Applies a link: all of it (fresh: a first visit, nothing kept), or the
// parts chosen in the Open link popup; the rest stays. Without the neck
// part, chords land on the reader's neck on their first shapes, keeping
// their bass note where that neck has a shape for it. Returns false when the
// address holds no link.
function applyLink(search, parts = null, fresh = false) {
  const p = new URLSearchParams(search);
  if (!LINK_KEYS.some((k) => p.has(k))) return false;
  const take = (k) => !parts || parts[k];
  const neck = take('neck') && p.has('instrument');
  // the reader's chord chip (its bass from the shape), for when the link leaves the chord
  const own = state.chord.on ? { root: state.chord.root, type: state.chord.type, bass: shownBass() } : null;
  const ownShape = state.loose && currentChord().shape ? fretsText(currentChord().shape.frets) : null;   // shown apart from its chip: on that shape
  const linkInversion = p.has('inversion') ? p.get('inversion') : p.get('voicing');
  // A chord's bass on the link's neck (its shape's lowest note, else the named
  // bass, the link's inversion, or the root) and the inversion giving it on
  // this neck: { bass, inversion }, or null when this neck has no such shape.
  const linkInst = p.has('instrument') && readInstrument(p.get('instrument')) ? p.get('instrument') : null;
  const keepBass = (c) => {
    let bass = Number.isInteger(c.bass) ? c.bass : /^\d+$/.test(linkInversion || '') ? Number(linkInversion) : 0;
    if (c.frets && linkInst) {
      const frets = readFrets(c.frets);
      const piano = Boolean(findInstrument(linkInst).piano);
      const tuned = tuningsOf(linkInst).find((t) => t.id === readTuning(linkInst, p.get('tuning')));
      const strings = piano ? [] : readCustom(linkInst, p.get('tuning')) || (tuned || tuningsOf(linkInst)[0]).strings;
      const lift = piano ? findInstrument(linkInst).low : readCapo(p.get('capo') || 0, linkInst) || 0;
      const neck = { ...findInstrument(linkInst), strings };
      const notes = piano ? frets.map((k) => lift + k) : frets.map((f, i) => (f < 0 || strings[i] === undefined ? null : shapePitch(neck, i, f) + lift)).filter((m) => m !== null);
      if (notes.length) {
        const low = mod12(Math.min(...notes));
        const i = c.def.steps.findIndex((st) => mod12(c.root + st) === low);
        if (i >= 0) bass = i;
      }
    }
    const inversion = plainInversion(c.root, c.def, bass);
    return inversion === null ? null : { bass, inversion };
  };
  // a hand-written link without an instrument shows on the reader's neck
  if (neck && readInstrument(p.get('instrument'))) {
    state.instrument = p.get('instrument');
    // a custom tuning matching a preset or saved one becomes that one
    const strings = readCustom(state.instrument, p.get('tuning'));
    const preset = strings && matchTuning(state.instrument, strings);
    if (strings && !preset) state.custom[state.instrument] = strings;
    state.tuning[state.instrument] = preset ? preset.id : strings ? 'custom' : readTuning(state.instrument, p.get('tuning')) || 'standard';
  }
  if (neck) setCapo(readCapo(p.get('capo') || 0, state.instrument) || 0);
  const linkShift = readShift(Number(p.get('capo')));
  const chord = readChord(p.get('chord'));
  const linkChord = take('chord') && chord && chord.def;
  if (linkChord) { state.chord = { on: true, root: chord.root, type: chord.def.id, ...readPlayed(chord, p.get('chordas'), linkShift, chordNameAs) }; state.loose = false; }
  else if (take('chord') && (fresh || p.get('chord') === NONE)) chordOff();
  if (neck && linkChord) {
    // Keep its bass (as above), then find its shape in an inversion that lists
    // it. A bass this neck cannot play is kept anyway: the chord is shown
    // without a shape, as shared.
    const kept = keepBass(chord);
    let inversion = INVERSIONS.includes(linkInversion) ? linkInversion : kept ? kept.inversion : namedInversion(chord.def, chord.bass) || DEFAULT_INVERSION[state.instrument];
    if (chord.frets) {
      const listed = (v) => listShapes(chord.root, chord.def, inversionFor(chord.def, v)).some((shape) => fretsText(shape.frets) === chord.frets);
      const found = [inversion, DEFAULT_INVERSION[state.instrument], ...INVERSIONS].find(listed);
      if (found) inversion = inversionFor(chord.def, found);
    }
    state.inversion[state.instrument] = inversion;
  } else if (linkChord) {
    const kept = keepBass(chord);
    state.inversion[state.instrument] = kept ? kept.inversion : DEFAULT_INVERSION[state.instrument];
  }
  const scale = readScale(p.get('scale'));
  if (take('scale') && scale && scale.def) state.scale = { on: true, root: scale.root, type: scale.def.id, ...readPlayed(scale, p.get('scaleas'), linkShift, rootAs) };
  else if (take('scale') && (fresh || p.get('scale') === NONE)) scaleOff();
  state.shape = null;
  const ch = neck && linkChord && chord.frets ? currentChord() : null;
  let at = ch ? ch.shapes.findIndex((shape) => fretsText(shape.frets) === chord.frets) : -1;
  // a shape the finder does not list (from Name a chord) becomes a custom
  // shape when it plays the chord on this neck
  if (ch && at < 0 && playsChord(chord.root, chord.def, readFrets(chord.frets))) {
    keepDrawn(chord.root, chord.def.id, chord.frets);
    at = currentChord().shapes.findIndex((shape) => fretsText(shape.frets) === chord.frets);
  }
  if (at >= 0) state.shape = at;
  // The link's chord list replaces the reader's (an empty one does not), each
  // chip on its shared shape; recent chords stay, minus those now in the list.
  if (take('recent') && p.has('list')) {
    const list = [];
    const played = (p.get('listas') || '').split('_');
    for (const [i, item] of p.get('list').split('_').entries()) {
      const c = readChord(item);
      if (!c || !c.def || list.length >= LIST_MAX) continue;
      const entry = newEntry(c.root, c.def.id, Number.isInteger(c.bass) ? c.bass : undefined);
      setPair(entry, otherPair(c.root, c.def, readPlayed(c, played[i], linkShift, chordNameAs)));
      const tries = [linkInversion, DEFAULT_INVERSION[state.instrument], ...INVERSIONS].filter((v) => INVERSIONS.includes(v));
      const listed = (v) => listShapes(c.root, c.def, inversionFor(c.def, v)).some((shape) => fretsText(shape.frets) === c.frets);
      let inversion = c.frets && neck && tries.find(listed);
      if (c.frets && neck && !inversion && playsChord(c.root, c.def, readFrets(c.frets))) {
        keepDrawn(c.root, c.def.id, c.frets);
        inversion = tries.find(listed);
      }
      if (inversion) {
        entry.inversions[state.instrument] = inversionFor(c.def, inversion);
        entry.shapes[shapeContext(c.def, inversionFor(c.def, inversion))] = c.frets;
        entry.bass = bassIndexOf(c.root, c.def, { frets: readFrets(c.frets) });
      } else if (!neck) {
        const kept = keepBass(c);
        entry.inversions[state.instrument] = kept ? kept.inversion : DEFAULT_INVERSION[state.instrument];
        if (kept && entry.bass === undefined) entry.bass = kept.bass;
      } else if (linkInversion === null) {
        if (entry.bass === undefined) entry.bass = 0;
        entry.inversions[state.instrument] = plainInversion(c.root, c.def, entry.bass) ?? namedInversion(c.def, entry.bass) ?? DEFAULT_INVERSION[state.instrument];
      } else if (entry.bass) {
        entry.inversions[state.instrument] = inversionFor(c.def, String(entry.bass));
      }
      if (entry.bass === undefined) entry.bass = legacyBass(entry);   // links from before chips had a bass
      if (list.some((r) => sameEntry(r, entry))) continue;
      // A chord the reader already has keeps its chip (and its other necks'
      // memory); with the link's neck, the link's shape there wins.
      const own = [...state.list, ...state.recent].find((r) => sameEntry(r, entry));
      if (own) {
        const merged = { ...own, shapes: { ...own.shapes }, inversions: { ...own.inversions } };
        setPair(merged, pairOf(entry));
        if (neck) {
          const at = chipShape(entry);
          const shape = at.shapes[at.index];
          const ctx = shapeContext(c.def, at.inversion);
          merged.inversions[state.instrument] = at.inversion;
          delete merged.shapes[ctx];
          if (shape) merged.shapes[ctx] = fretsText(shape.frets);
        }
        list.push(merged);
        continue;
      }
      list.push(entry);
    }
    if (list.length) {
      state.list = list;
      state.recent = state.recent.filter((r) => !list.some((x) => sameEntry(x, r)));
    }
  }
  // The reader's own chord comes back on its chip (or, if shown apart, on
  // the shape it had when this neck still lists it).
  const ownAt = ownShape && !linkChord && state.chord.on ? currentChord().shapes.findIndex((sh) => fretsText(sh.frets) === ownShape) : -1;
  if (ownAt >= 0) state.shape = ownAt;
  else if (!linkChord) { state.loose = false; recallChip((own && chipEntry(own.root, own.type, own.bass)) || recentEntry(), false, true); }
  else if (state.chord.on) {
    // The link's chord: its chip (made if needed) remembers the shared shape,
    // so a reload restores it. A chip of the reader's on another shape keeps
    // its own; the chord is then shown apart from it (state.loose).
    let entry = recentEntry();
    if (!entry) addRecent(entry = newEntry(state.chord.root, state.chord.type, shownBass()));
    else if (!neck) recallChip(entry);
    else {
      const back = chipShape(entry);
      const was = back.shapes[back.index];
      const now = currentChord().shape;
      state.loose = Boolean(now) && (!was || fretsText(was.frets) !== fretsText(now.frets));
    }
    if (!state.loose) { rememberShape(entry); keepLetter(entry); }
  }
  return true;
}

// Opening a link shows a popup saying what it holds and what it would
// replace, and loads all or some of it. It loads at once when nothing
// would be lost: a first visit, or no row would replace, reorder, remove or
// clear anything. Until then the reader's neck is shown and the address
// keeps the link.
let pendingLink = null;
function startLink(search) {
  const p = new URLSearchParams(search);
  if (!LINK_KEYS.some((k) => p.has(k))) return;
  let saved = null;
  try { saved = localStorage.getItem(STORAGE_KEY); } catch { }
  if (!saved) { loadLink(search, null, true); return; }
  // A chord or scale absent from the link keeps the reader's: no row. "none"
  // removes it, so it is asked about (no row when there is nothing to remove).
  const asks = (k, on) => p.has(k) && (p.get(k) !== NONE || on);
  const has = { neck: p.has('instrument'), chord: asks('chord', state.chord.on), scale: asks('scale', state.scale.on), recent: p.has('list') };
  const preview = linkPreview(search, has);
  if (!preview.loses) { loadLink(search, has); return; }
  pendingLink = { search, preview, has, parts: { ...has }, same: {} };
}
// after loading, the neck scrolls to the link's chord, else its scale group
function loadLink(search, parts = null, fresh = false) {
  applyLink(search, parts, fresh);
  const p = new URLSearchParams(search);
  const took = (k) => (!parts || parts[k]) && p.has(k);
  if (took('chord') && state.chord.on) ui.reveal = true;
  else if (took('scale') && state.scale.on) ui.revealGroup = true;
}

const chordLine = (ch) => (!ch ? '' : ch.shape ? `${ch.symbol} (${shapeShort(ch.shape)})` : ch.symbol);
const chordParts = (ch) => (!ch ? null : { name: ch.symbol, shape: ch.shape ? shapeShort(ch.shape) : '' });
// What a link would show, computed on a copy of the state (state is
// swapped and restored). parts: what is loaded (all by default).
function linkPreview(search, has, parts = null) {
  const mine = state;
  const mySetup = setupKey();
  const myChord = chordLine(currentChord());
  const shapeOf = (r) => { const at = chipShape(r); return at.shapes[at.index] ? shapeShort(at.shapes[at.index], chordSpelling(r.root, findChord(r.type), letterOf(r))) : ''; };
  // the reader's chips' shapes, from the real state: the link's custom shapes are not theirs
  const yourShapes = new Map(mine.list.map((r) => [r, shapeOf(r)]));
  state = JSON.parse(JSON.stringify(mine));
  try {
    const yourList = state.list;
    applyLink(search, parts);
    const ch = currentChord();
    const sc = currentScale();
    if (has.recent && (!parts || parts.recent) && state.list === yourList) has.recent = false;
    // Shapes the link changes, as "xx7650", only with the link's neck. On a
    // new setup, only against a shape the reader's chip remembers there (frets
    // from another neck mean nothing next to the link's).
    const withNeck = has.neck && (!parts || parts.neck);
    const moves = withNeck && setupKey() !== mySetup;
    const piano = Boolean(instrument().piano);
    const remembered = (own, def, inversion) => {
      const text = own && own.shapes && own.shapes[shapeContext(def, inversion)];
      return text ? shapeShort({ frets: readFrets(text), piano }, chordSpelling(own.root, def, letterOf(own))) : null;
    };
    const listShapes = {};
    if (has.recent && withNeck) {
      for (const r of state.list) {
        const own = mine.list.find((x) => sameEntry(x, r));
        if (!own) continue;
        const yours = moves ? remembered(own, findChord(r.type), chipShape(r).inversion) : yourShapes.get(own);
        if (yours !== null && yours !== shapeOf(r)) listShapes[entrySymbol(r)] = [yours, shapeOf(r)];
      }
    }
    const chordOwn = moves && ch && [...mine.list, ...mine.recent].find((x) => sameEntry(x, { root: ch.root, type: ch.def.id, bass: ch.bassIndex }));
    const chordMemory = chordOwn ? remembered(chordOwn, ch.def, ch.inversion) : null;
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const chords = (s) => s.list.map((r) => [r.root, r.type, r.bass]);
    const shared = (list, other) => list.filter((r) => other.some((x) => sameEntry(x, r))).map((r) => `${r.root}:${r.type}:${r.bass}`).join(' ');
    const loses = (has.neck && setupKey() !== mySetup)
      || (has.chord && mine.chord.on && myChord !== chordLine(ch))
      || (has.scale && mine.scale.on && !same(mine.scale, state.scale))
      || (has.recent && chords(mine).some(([root, type, bass]) => !state.list.some((r) => sameEntry(r, { root, type, bass }))))
      || (has.recent && shared(mine.list, state.list) !== shared(state.list, mine.list))
      || Object.keys(listShapes).length > 0;
    return {
      setup: has.neck ? setupText() : null,
      setupKey: has.neck ? setupKey() : null,
      setupParts: has.neck ? setupParts() : null,
      custom: has.neck && state.tuning[state.instrument] === 'custom' ? { inst: state.instrument, strings: state.custom[state.instrument] } : null,
      chord: has.chord ? chordLine(ch) : null,
      chordParts: has.chord ? chordParts(ch) : null,
      chordMemory,
      scale: has.scale ? (sc ? `${sc.rootName} ${scaleTitle(sc.def)}` : '') : null,
      list: has.recent ? listNames() : null,
      listShapes,
      loses,
    };
  } finally {
    state = mine;
  }
}

function openLinkPopup() {
  renderLinkPopup();
  if (els.linkOpen.showModal) els.linkOpen.showModal(); else els.linkOpen.setAttribute('open', '');
}
// One row per part: a switch (a tick when nothing would change), its name,
// a tag for what Load does (Replaces, Adds, Removes, Reorders, Clears, Not
// loaded, No change), and now → the link's, the outcome bright and the
// other struck through, or only the difference (neckDiff).
const lkEmpty = (v) => (Array.isArray(v) ? !v.length : !v);
// breaks a long name before its brackets and bass, and after commas
const chipText = (name) => esc(name).replace(/\(|\//g, '<wbr>$&').replace(/,/g, ',<wbr>');
const lkValue = (v, cls) => (lkEmpty(v) ? `<span class="lk-val none ${cls}">None</span>`
  : Array.isArray(v) ? `<span class="lk-val chips ${cls}">${v.map((n) => `<span class="lk-chip">${chipText(n)}</span>`).join('')}</span>`
    : `<span class="lk-val ${cls}">${esc(v)}</span>`);
const CHECK_ICON = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
function renderLinkPopup() {
  const { preview, parts, has } = pendingLink;
  const ch = currentChord();
  const sc = currentScale();
  // Where the link's chord and list land: on the link's neck, or the reader's
  // with Setup off; under the link's scale, or the reader's with Scale off.
  // land(over): the result with some parts forced (`over`).
  pendingLink.as = pendingLink.as || {};
  const land = (over = {}) => {
    const p = { ...parts, ...over };
    const on = ['neck', 'scale', 'recent'].map((k) => !has[k] || p[k]);
    if (on.every(Boolean)) return preview;
    const key = on.join('|');
    if (!pendingLink.as[key]) pendingLink.as[key] = linkPreview(pendingLink.search, { ...has }, { chord: true, neck: on[0], scale: on[1], recent: on[2] });
    return pendingLink.as[key];
  };
  const shown = land();
  const linkChord = preview.chord === null ? null : shown.chord;
  const linkParts = preview.chord === null ? preview.chordParts : shown.chordParts;
  const nowParts = chordParts(ch);
  // A new setup: the link's chord and list are shown by name, their shapes
  // only against one the reader's chip remembers on that setup. Even with the
  // same names they come with the setup (their shapes, and with Names from
  // capo their names: E shared with capo 2 reads D).
  const newSetup = has.neck && parts.neck && setupKey() !== preview.setupKey;
  pendingLink.withSetup = {};
  const reshaped = has.neck && !parts.neck ? {} : preview.listShapes || {};
  const reshapes = Object.keys(reshaped).length > 0;
  const scaleNow = sc ? `${sc.rootName} ${scaleTitle(sc.def)}` : '';
  const rows = [
    [els.linkNeck, 'neck', setupText(), preview.setup],
    [els.linkChord, 'chord', ch ? [chordLine(ch)] : [], linkChord === null ? null : [linkChord].filter(Boolean)],
    [els.linkList, 'recent', listNames(), preview.list === null ? null : land({ recent: true }).list],
    [els.linkScale, 'scale', scaleNow, preview.scale === null ? null : land({ scale: true }).scale],
  ];
  let loads = false;
  for (let [row, key, now, link] of rows) {
    row.hidden = link === null;
    if (link === null) continue;
    let same = key === 'neck' ? setupKey() === preview.setupKey : String(now) === String(link) && !(key === 'recent' && reshapes);
    const memory = newSetup ? preview.chordMemory : null;
    if (key === 'chord' && newSetup) {
      same = (nowParts ? nowParts.name : '') === (linkParts ? linkParts.name : '')
        && !(memory && linkParts && memory !== linkParts.shape);
    }
    if (newSetup && key !== 'neck') pendingLink.withSetup[key] = same && !lkEmpty(link);
    // same name, other shape: the name once, then both shapes ("A (xx7650 x 12 11 x 10 12)")
    let reshapedChord = null;
    if (key === 'chord') {
      if (nowParts && linkParts && nowParts.name === linkParts.name && !same) reshapedChord = { [nowParts.name]: [newSetup ? memory : nowParts.shape, linkParts.shape] };
      now = nowParts ? [nowParts.name] : [];
      link = linkParts ? [linkParts.name] : [];
    }
    pendingLink.same[key] = same;
    const empty = lkEmpty;
    const show = lkValue;
    const on = parts[key] && !same;
    row.classList.toggle('same', same);
    row.disabled = same;
    row.setAttribute('aria-pressed', String(on));
    row.querySelector('.lk-icon').innerHTML = same ? CHECK_ICON : '';
    const tag = row.querySelector('.lk-tag');
    // A list that only gains chords Adds, one that only loses some Removes
    // (others keeping their order), the same chords reordered Reorders;
    // anything else Replaces.
    const inOrder = key === 'recent' && String(now.filter((n) => link.includes(n))) === String(link.filter((n) => now.includes(n)));
    const gains = key === 'recent' && !reshapes && inOrder && !empty(now) && now.every((n) => link.includes(n));
    const drops = key === 'recent' && !reshapes && inOrder && !empty(link) && link.every((n) => now.includes(n));
    const reorders = key === 'recent' && !reshapes && !same && now.length === link.length && now.every((n) => link.includes(n));
    const what = empty(now) || gains ? 'Adds' : empty(link) ? 'Clears' : drops ? 'Removes' : reorders ? 'Reorders' : 'Replaces';
    tag.textContent = same ? 'No change' : !on ? 'Not loaded' : what;
    tag.className = `lk-tag${on ? (what === 'Adds' ? ' gain' : ' lose') : ''}`;
    const diff = !same && (key === 'neck' ? neckDiff(setupParts(), preview.setupParts, on, Boolean(customOff(preview.custom)), preview.setupKey.split('|')[1] !== setupKey().split('|')[1], preview.setupKey.split('|')[1].split(',').map(Number))
      : reorders ? show(link, on ? 'win' : 'lose')
        : key === 'recent' ? listDiff(now, link, on, reshaped)
        : reshapedChord ? listDiff(now, link, on, reshapedChord) : '');
    if (on) loads = true;
    row.querySelector('.lk-change').innerHTML = (same ? show(link, 'win') : diff
      || `${show(now, on ? 'lose' : 'win')}<span class="lk-to"><span class="lk-arrow" aria-label="to">→</span>${show(link, on ? 'win' : 'lose')}</span>`)
      + (key === 'neck' ? customLine(preview.custom, on) : '');
  }
  els.linkLoad.disabled = !loads;
}

// Small changes show in place: on the same instrument the neck is one
// line with only the changed tuning or capo doubled ("Bass (Drop D, capo 3
// capo 2)"); a list sharing chords is one row of chips: lost ones struck
// through, gained ones outlined, reshaped ones with both shapes.
// the custom tuning a link replaces while it is not on the neck: its notes, or null
function customOff(custom) {
  if (!custom) return null;
  const { inst, strings } = custom;
  const mine = state.custom[inst];
  if (!mine || String(mine) === String(strings) || (state.instrument === inst && state.tuning[inst] === 'custom')) return null;
  return mine;
}
function customLine(custom, on) {
  const mine = customOff(custom);
  if (!mine) return '';
  const notes = (list, other) => tuningNotes(list, state.flats, custom.inst, other);
  return `<span class="lk-extra">${lkValue(notes(mine, custom.strings), on ? 'lose' : 'win')}`
    + `<span class="lk-to"><span class="lk-arrow" aria-label="to">→</span>${lkValue(notes(custom.strings, mine), on ? 'win' : 'lose')}</span></span>`;
}
function neckDiff(now, link, on, customLater = false, retuned = false, linkStrings = null) {
  if (now[0] !== link[0]) return '';
  // two tunings written alike but an octave apart on a string: show that string's octave on both
  const mine = instrument().strings;
  const written = (strings, text, other) => (text === tuningNotes(strings, state.flats, state.instrument) ? tuningNotes(strings, state.flats, state.instrument, other) : text);
  if (retuned && linkStrings && now[1] === link[1]) [now, link] = [[now[0], written(mine, now[1], linkStrings), now[2]], [link[0], written(linkStrings, link[1], mine), link[2]]];
  const part = (a, b, differ = a !== b) => (!differ ? esc(a)
    : `<span class="${on ? 'lk-old' : 'lk-new'}">${esc(a)}</span> ${a === b ? '<span class="lk-arrow" aria-label="to">→</span> ' : ''}<span class="${on ? 'lk-new' : 'lk-old'}">${esc(b)}</span>`);
  // the link's custom tuning replaces the one kept aside: only the outgoing
  // preset here (the line under it shows the custom tuning change)
  const tuning = customLater ? `<span class="${on ? 'lk-old' : 'lk-new'}">${esc(now[1])}</span>` : part(now[1], link[1], now[1] !== link[1] || retuned);
  return `<span class="lk-val diff">${esc(now[0])} (${tuning}, ${part(now[2], link[2])})</span>`;
}
function listDiff(now, link, on, reshaped = {}) {
  if (!now.length || !link.length || !now.some((n) => link.includes(n))) return '';
  const [kept, other] = on ? [link, now] : [now, link];
  const label = (n) => (!reshaped[n] ? chipText(n) : `${chipText(n)} (<span class="${on ? 'lk-old' : 'lk-new'}">${esc(reshaped[n][0])}</span> `
    + `<span class="${on ? 'lk-new' : 'lk-old'}">${esc(reshaped[n][1])}</span>)`);
  const chip = (n, cls = '') => `<span class="lk-chip${cls}">${label(n)}</span>`;
  return `<span class="lk-val chips diff">${other.filter((n) => !kept.includes(n)).map((n) => chip(n, ' gone')).join('')}`
    + `${kept.map((n) => chip(n, on && !other.includes(n) ? ' added' : '')).join('')}</span>`;
}
function closeLink(load) {
  const link = pendingLink;
  pendingLink = null;
  if (els.linkOpen.open) {
    if (els.linkOpen.close) els.linkOpen.close(); else els.linkOpen.removeAttribute('open');
  }
  if (!link) return;
  if (load) {
    // Parts marked No change are skipped (the reader's shapes stay), unless they
    // come with a new setup: then the link's, as the popup showed.
    const parts = { ...link.parts };
    for (const k of ['chord', 'scale', 'recent']) if (link.same[k] && !link.withSetup[k]) parts[k] = false;
    loadLink(link.search, parts);
    shownChord = undefined;   // loaded, not picked: the chip is handled by applyLink
  }
  render();
}

// A loaded (or dismissed) link leaves the address, so a reload opens the
// saved neck; while the popup is open it stays, so a reload asks again.
function clearLink() {
  if (pendingLink || typeof history === 'undefined' || !history.replaceState) return;
  const p = new URLSearchParams(location.search);
  if (!LINK_KEYS.some((k) => p.has(k))) return;
  for (const k of LINK_KEYS) p.delete(k);
  const query = p.toString();
  try { history.replaceState(history.state, '', `${location.pathname}${query ? `?${query}` : ''}${location.hash}`); } catch { }
}

// The text for the share sheet and Copy text: the setup, then what is on
// it, the chord list on its own line:
//   Guitar (Drop D, capo 2) E♭dim over A♭ major scale
//   Chords: C, C/E, B, E♭7sus4
// With no chord or scale: "Guitar: C, C/E, B". The chord alone with its
// instrument (not a piano) adds its frets: "Guitar C chord: x32010".
function linkSummary({ neck = true, chord = true, scale = true, recent = false } = {}) {
  const inst = instrument();
  const ch = chord ? currentChord() : null;
  const sc = scale ? currentScale() : null;
  const tuned = [tuningName(inst), capo() ? `capo ${capo()}` : ''].filter(Boolean).join(', ');
  // named from the capo without the neck shared: the capo is said, as song sheets do
  const setup = neck ? `${inst.name}${tuned ? ` (${tuned})` : ''}` : '';
  const lead = !neck && nameShift() ? `Capo ${nameShift()}: ` : '';
  const scaleText = sc && `${sc.rootName} ${scaleTitle(sc.def)}${/ scale$/.test(scaleTitle(sc.def)) ? '' : ' scale'}`;
  const chords = (recent ? listNames() : []).join(', ');
  const shape = setup && ch && ch.shape && !ch.shape.piano && !sc && !chords ? `: ${shapeShort(ch.shape)}` : '';
  const what = ch && sc ? `${ch.symbol} over ${scaleText}` : sc ? scaleText : ch ? `${ch.symbol} chord${shape}` : '';
  if (!what) return setup && chords ? `${setup}: ${chords}` : setup || (chords && lead + chords);
  return lead + [[setup, what].filter(Boolean).join(' '), chords && `Chords: ${chords}`].filter(Boolean).join('\n');
}
const listNames = () => state.list.map(entrySymbol);

// Share popup: one row per part set on the neck, each switchable (the
// choice is remembered); then the phone's share sheet, or the link copied.
// Copy text copies the words alone.
// drawn 1 unit left of centre: its two right-hand dots make it look right-heavy
const SHARE_ICON = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(-1 0)"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></g></svg>';
const DONE_ICON = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const shareSheet = () => Boolean(navigator.share) && window.matchMedia('(pointer: coarse)').matches;
function openShare() {
  renderShare();
  if (els.share.showModal) els.share.showModal(); else els.share.setAttribute('open', '');
}
function closeShare() {
  clearTimeout(shareTimer);
  clearTimeout(textTimer);
  resetShareText();
  if (els.share.close) els.share.close(); else els.share.removeAttribute('open');
}
function setupParts() {
  const inst = instrument();
  if (inst.piano) return [inst.name, '', ''];
  return [inst.name, tuningName(inst) || 'standard tuning', capo() ? `capo ${capo()}` : 'no capo'];
}
function setupText() {
  const [name, tuning, capoText] = setupParts();
  return tuning ? `${name} (${tuning}, ${capoText})` : name;
}
// the setup as it sounds: two saved tunings may share a name, never their notes
const setupKey = () => [state.instrument, instrument().strings, capo()].join('|');
function renderShare() {
  const ch = currentChord();
  const sc = currentScale();
  const rows = [
    [els.shareNeck, 'neck', setupText()],
    [els.shareChord, 'chord', ch ? [ch.symbol] : []],
    [els.shareRecent, 'list', listNames()],
    [els.shareScale, 'scale', sc ? `${sc.rootName} ${scaleTitle(sc.def)}` : ''],
  ];
  for (const [row, key, value] of rows) {
    const has = !lkEmpty(value);
    row.hidden = !has;
    if (!has) continue;
    const on = Boolean(state.share[key]);
    row.setAttribute('aria-pressed', String(on));
    const tag = row.querySelector('.lk-tag');
    tag.textContent = on ? 'Included' : 'Not included';
    tag.className = `lk-tag${on ? ' gain' : ''}`;
    row.querySelector('.lk-change').innerHTML = lkValue(value, on ? 'win' : 'off');
  }
  const opts = shareChoice();
  els.shareGo.disabled = !Object.values(opts).some(Boolean);
  els.shareGo.innerHTML = shareSheet() ? `${SHARE_ICON}${tx('Share link')}` : tx('Copy link');
  els.shareGo.parentElement.classList.remove('failing');
  els.shareText.disabled = els.shareGo.disabled;
}
function shareChoice() {
  return {
    neck: state.share.neck,
    chord: state.share.chord && state.chord.on,
    scale: state.share.scale && state.scale.on,
    recent: state.share.list && state.list.length > 0,
  };
}
async function shareLink() {
  const opts = shareChoice();
  const url = new URL(`?${linkParams(opts)}`, location.href).href;
  if (shareSheet()) {
    // the link goes inside the text after a newline: passed as url, Android joins it on the same line
    const text = [linkSummary(opts), url].filter(Boolean).join('\n');
    try { await navigator.share({ title: 'Frettle', text }); closeShare(); } catch { }
    return;
  }
  shareDone(await copyText(url));
}
async function copyText(value) {
  try { await navigator.clipboard.writeText(value); return true; } catch {
    const field = document.createElement('textarea');
    field.value = value;
    field.setAttribute('readonly', '');
    field.style.cssText = 'position:fixed;opacity:0';
    els.share.append(field);
    field.select();
    let copied = false;
    try { copied = document.execCommand('copy'); } catch { }
    field.remove();
    return copied;
  }
}

// Copy text: the share text without the link; the popup stays open and
// only the icon changes (a tick, or a warning when not copied), so the row
// keeps its width.
const COPY_ICON = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3"/></svg>';
const WARN_ICON = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.01"/></svg>';
let textTimer = 0;
let textStatusTimer = 0;
async function shareTextOnly() {
  const copied = await copyText(linkSummary(shareChoice()));
  els.shareStatus.textContent = copied ? 'Text copied' : 'Could not copy the text';
  clearTimeout(textStatusTimer);
  textStatusTimer = setTimeout(() => { els.shareStatus.textContent = ''; }, 2000);
  clearTimeout(textTimer);
  els.shareText.querySelector('.ico').outerHTML = copied ? DONE_ICON : WARN_ICON;
  els.shareText.classList.toggle('failed', !copied);
  textTimer = setTimeout(resetShareText, copied ? 1600 : 2000);
}
function resetShareText() {
  els.shareText.querySelector('.ico').outerHTML = COPY_ICON;
  els.shareText.classList.remove('failed');
}

// Copied: the popup closes and the Share button shows "Copied" for a
// moment, at the same width. Not copied: the popup stays and says so.
let shareTimer = 0;
let copiedTimer = 0;
const SHARE_BUTTON = () => `${SHARE_ICON}<span class="btn-label">Share</span>`;
function shareDone(copied) {
  els.shareStatus.textContent = copied ? 'Link copied' : 'Could not copy the link';
  clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => { els.shareStatus.textContent = ''; }, 2000);
  if (!copied) {
    els.shareGo.innerHTML = tx('Could not copy the link');
    els.shareGo.parentElement.classList.add('failing');
    clearTimeout(shareTimer);
    shareTimer = setTimeout(renderShare, 2000);
    return;
  }
  closeShare();
  const btn = els.shareOpen;
  btn.innerHTML = `${DONE_ICON}<span class="btn-label">Copied</span>`;
  btn.classList.add('done');
  clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => {
    els.shareStatus.textContent = '';
    btn.innerHTML = SHARE_BUTTON();
    btn.classList.remove('done');
  }, 1600);
}

let state = null;
let shapeCache = { key: '', shapes: [] };

const instrument = () => tunedInstrument(state.instrument, state.tuning[state.instrument]);
const capo = () => state.capo[state.instrument] || 0;
function setCapo(c) {
  if (c) state.capo[state.instrument] = c; else delete state.capo[state.instrument];
}

// The instrument with the capo on: open strings raised, fewer frets.
// Shapes are found on this, so their frets count from the capo.
function cappedInstrument() {
  const inst = instrument();
  const c = capo();
  return { ...inst, strings: inst.strings.map((m) => m + c), frets: inst.frets - c };
}
// Spelling of the selected chord or scale (or any root and type, for the
// menus): the easier key, or from the root's other name when picked
// (letter; for a chord also a link's name, F𝄪dim). A chord whose root is
// in the selected scale borrows the scale's name for it (D♭ major's ii is
// E♭m, not D♯m).
function scaleSpelling(rootPc, def, letter = mod12(rootPc) === mod12(state.scale.root) ? letterOf(state.scale) : null) {
  const auto = spellScale(rootPc, def);
  const picked = rootAs(rootPc, letter);
  return picked && picked.letter !== auto.root.letter ? spellScale(rootPc, def, picked) : auto;
}
function ownChordSpelling(rootPc, def, letter = null) {
  const auto = spellChord(rootPc, def);
  const picked = chordNameAs(rootPc, letter);
  return picked && picked.letter !== auto.root.letter ? spellChord(rootPc, def, picked) : auto;
}
// the selected scale's name for this root, or null; the chromatic scale
// gives none (its names are not a key's)
function scaleRootName(rootPc) {
  if (!state.scale.on) return null;
  const def = findScale(state.scale.type);
  return def.steps.length < 12 ? scaleSpelling(state.scale.root, def).names.get(mod12(rootPc)) || null : null;
}
function chordSpelling(rootPc, def, letter = null) {
  const named = scaleRootName(rootPc);
  if (!named) return ownChordSpelling(rootPc, def, letter);
  return spellChord(rootPc, def, named);
}
const stringNumber = (s) => instrument().strings.length - s;

// The instrument's inversion, or its default when the chord has no such
// bass note (a 3rd inversion of a triad). Intervals: always root position.
function inversionFor(def, v = state.inversion[state.instrument]) {
  if (def.span) return '0';   // an interval turned over would be another interval
  return v === 'any' || (/^\d+$/.test(v) && Number(v) < def.steps.length) ? v : DEFAULT_INVERSION[state.instrument];
}

const shapesMemo = new Map();
function chordShapes(root, def, inversion = inversionFor(def)) {
  const inst = cappedInstrument();
  const key = [inst.id, inst.strings.join(','), capo(), mod12(root), def.id, inversion].join('|');
  if (!shapesMemo.has(key)) {
    if (shapesMemo.size > 200) shapesMemo.clear();
    shapesMemo.set(key, inst.piano ? pianoShapes(mod12(root), def, inversion, inst) : findShapes(inst, root, def, inversion));
  }
  return shapesMemo.get(key);
}

// a shape note's degree by its pitch class; an interval's by its distance
// from the lowest note (C4 D5 D6: R 9 16)
const shapeDegree = (ch, midi, low) => (ch.interval && intervalDegree(ch.interval, midi - low)) || ch.degOfPc.get(mod12(midi));
function currentChord() {
  if (!state.chord.on) return null;
  const def = findChord(state.chord.type);
  const root = state.chord.root;
  const inversion = inversionFor(def);
  const tones = chordTones(root, def);
  const spell = chordSpelling(root, def, letterOf(state.chord));
  const key = [state.instrument, instrument().strings.join(','), capo(), root, def.id, inversion, drawnFrets(root, def.id).join(' ')].join('|');   // the instrument too: two with the same strings may differ in frets
  if (shapeCache.key !== key) {
    const shapes = listShapes(root, def, inversion);
    shapeCache = { key, shapes, home: homeShape(shapes, root, inversion) };
  }
  const { shapes, home } = shapeCache;
  const index = shapes.length ? Math.min(state.shape ?? home, shapes.length - 1) : -1;
  const shape = shapes[index] || null;
  const bassIndex = shape ? bassIndexOf(root, def, shape) : /^\d+$/.test(inversion) ? Number(inversion) : 0;
  return {
    def, root, inversion, tones, shapes, index, home, shape, bassIndex,
    degOfPc: new Map(tones.map((t) => [t.pc, t.deg])),
    interval: def.span ? def : null,
    spell,
    rootName: noteText(spell.root),
    symbol: chordName(root, def, bassIndex, letterOf(state.chord)),
  };
}

function currentScale() {
  if (!state.scale.on) return null;
  const def = findScale(state.scale.type);
  const pcs = def.steps.map((s) => mod12(state.scale.root + s));
  const spell = scaleSpelling(state.scale.root, def);
  return { def, root: state.scale.root, pcs, set: new Set(pcs), spell, rootName: noteText(spell.root) };
}

// Turning a chord or scale off keeps only its root: the type is cleared,
// so nothing reads a stale type (turning it back on always picks one).
function chordOff() { state.chord.on = false; state.chord.type = null; state.loose = false; openEntry = null; resetInversion(); }
function scaleOff() { state.scale.on = false; state.scale.type = null; }

// An inversion belongs to one chord: a new chord starts from the defaults
// (a chip brings back its own).
const resetInversion = () => { state.inversion = { ...DEFAULT_INVERSION }; };
function updateChord(patch) {
  const out = menuOutcome('root' in patch ? patch.root : state.chord.root, findChord('type' in patch ? patch.type : state.chord.type));
  // the chord on screen picked again: its shape and bass stay
  if (!out.fresh && ('root' in patch || 'type' in patch)) return;
  if (out.fresh) resetInversion();
  Object.assign(state.chord, patch, { on: true }, out.pair);
  state.loose = false;
  state.shape = menuShape(out.entry);
  menuPick = 'root' in patch ? ('type' in patch ? 'both' : 'root') : 'type' in patch ? 'type' : 'other';
  render();
}
// What a chord-menu pick of (root, def) would give, as updateChord applies
// it, so the menus can preview it: fresh (another chord: default
// inversions), inversion, bass (its shape's), entry (its chip, if any) and
// the root's letter. An existing chip keeps its own root name (an F♭ in
// the list stays F♭ when E is picked again).
function menuOutcome(root, def) {
  const fresh = !state.chord.on || def.id !== state.chord.type || root !== state.chord.root;
  const newRoot = !state.chord.on || root !== state.chord.root;
  const inversion = inversionFor(def, fresh ? DEFAULT_INVERSION[state.instrument] : state.inversion[state.instrument]);
  let bass = /^\d+$/.test(inversion) ? Number(inversion) : null;
  if (bass === null) {
    const shapes = listShapes(root, def, inversion);
    bass = shapes.length ? bassIndexOf(root, def, shapes[homeShape(shapes, root, inversion)]) : 0;
  }
  const entry = chipEntry(root, def.id, bass);
  let pair = newRoot ? letterPair(null) : pairOf(state.chord);
  if (fresh && entry) pair = pairOf(entry);
  pair = settledPair(pair, root, () => spellChord(root, def).root, chordNameAs);
  return { fresh, inversion, bass, entry, letter: letterOf(pair), pair };
}

// A chord picked from the menus that has a chip: the shape the chip
// remembers in this inversion (custom shapes included); null: the first.
function menuShape(entry = menuChip()) {
  const def = findChord(state.chord.type);
  const inversion = inversionFor(def);
  if (!listShapes(state.chord.root, def, inversion).length) return null;
  return entry ? rememberedShape(entry, inversion) : null;
}
const menuChip = () => menuOutcome(state.chord.root, findChord(state.chord.type)).entry;

// Chord list and recent chords (shared by all instruments).
// The list is built by hand (+ on a recent chip, × to remove, Clear); nothing
// joins or leaves it by itself, and Share can send it. Recent chords are
// the last ones used that are not in the list, newest first: RECENT_KEEP
// kept, and the row shows enough of them to fill what the list leaves, at
// least RECENT_MAX. They are never shared.
// Picking a root then a type makes one recent chord: the root pick leaves
// it open (openEntry) and an immediately following type pick edits it;
// anything else makes it final.
// A chip is a chord plus its bass note (D and D/F♯ are two chips). Each
// remembers its chosen shape per instrument, tuning, capo and inversion
// (shapes), restored by tapping it, returning to the instrument, or picking
// the chord from the menus. Memory changes only when the user picks a shape.
// A link's chord on a shape its chip does not have is shown apart from the
// chip (state.loose) until the chord on screen changes.
const LIST_MAX = 16;
const RECENT_MAX = 3;    // recent chords shown, at least
const RECENT_KEEP = 6;   // recent chords kept; also the row's target total
let recentClock = 0;
let shownChord;          // instrument and chord at the last render
let openEntry = null;    // the recent chord a root pick made, which the next type pick may still edit
let menuPick = '';       // how the chord on screen was just picked: 'root', 'type', 'both' or 'other' (menus)
let chipPick = false;    // or from its chip
const shapeContext = (def = findChord(state.chord.type), inversion = inversionFor(def)) => [instrument().piano ? instrument().id : instrument().strings, capo(), inversion].join('|');
// Custom shapes: drawn in Name a chord when the finder does not list them.
// Kept per chord and neck (open strings and capo), the last DRAWN_MAX while
// in use (pruneDrawn); listed after the first shape by position when the
// inversion allows their bass; saved and shared as frets like any shape.
const DRAWN_MAX = 40;
const NECK_RE = /^(-?\d+(,-?\d+)*|piano|uniso)\|\d+$/;
const neckContext = () => [instrument().piano ? instrument().id : instrument().strings, capo()].join('|');
const readFrets = (text) => String(text).split('-').map((f) => (f === 'x' ? -1 : Number(f)));
function drawnFrets(root, type) {
  const neck = neckContext();
  return state.drawn.filter((x) => x.root === mod12(root) && x.type === type && x.neck === neck).map((x) => x.frets);
}
function keepDrawn(root, type, frets) {
  const neck = neckContext();
  state.drawn = state.drawn.filter((x) => !(x.root === mod12(root) && x.type === type && x.neck === neck && x.frets === frets));
  state.drawn.push({ root: mod12(root), type, neck, frets });
  state.drawn = state.drawn.slice(-DRAWN_MAX);
}
// A custom shape is kept while in use: on screen or remembered by a chip
// (the list's or this tab's recent ones). Unused ones are dropped at the next
// save; another tab still using one saves it back (adoptShared).
const drawnKey = (root, type, frets) => `${mod12(root)}|${type}|${frets}`;
function drawnInUse() {
  const used = new Set();
  for (const r of [...state.list, ...state.recent]) for (const text of Object.values(r.shapes || {})) used.add(drawnKey(r.root, r.type, text));
  // all the shown chord's custom shapes while stepping through them: dropping
  // one would renumber the others under the current index
  const ch = state.chord.on ? currentChord() : null;
  if (ch) for (const sh of ch.shapes) if (sh.drawn) used.add(drawnKey(ch.root, ch.def.id, fretsText(sh.frets)));
  return used;
}
let drawnUsed = null;
function pruneDrawn() {
  const now = drawnInUse();
  const was = drawnUsed;
  state.drawn = state.drawn.filter((d) => { const key = drawnKey(d.root, d.type, d.frets); return now.has(key) || (was && !was.has(key)); });
  drawnUsed = now;
}
const shapeMidis = (frets) => {
  const inst = cappedInstrument();
  if (inst.piano) return frets.map((k) => inst.low + k);
  return frets.map((f, s) => (f < 0 ? null : shapePitch(inst, s, f))).filter((m) => m !== null);
};
// The bass as a chord-tone index (0 the root, 1 the 2nd note of the
// formula...): the shape's lowest note. Names read "C/E" when it is not the root.
function bassIndexOf(root, def, shape) {
  const notes = shape ? shapeMidis(shape.frets) : [];
  if (!notes.length) return 0;
  const low = mod12(Math.min(...notes));
  const i = def.steps.findIndex((st) => mod12(root + st) === low);
  return Math.max(0, i);
}
function chordName(root, def, bassIndex = 0, letter = null) {
  const spell = chordSpelling(root, def, letter);
  return noteText(spell.root) + def.symbol + (bassIndex ? `/${noteText(spell.notes[bassIndex])}` : '');
}
const entrySymbol = (r) => chordName(r.root, findChord(r.type), r.bass, letterOf(r));
// a chip saved before chips had a bass: as it showed then on this neck
function legacyBass(r) {
  const def = findChord(r.type);
  const inversion = inversionFor(def, (r.inversions && r.inversions[state.instrument]) || DEFAULT_INVERSION[state.instrument]);
  const shapes = listShapes(r.root, def, inversion);
  const frets = r.shapes && r.shapes[shapeContext(def, inversion)];
  const at = frets ? shapes.findIndex((x) => fretsText(x.frets) === frets) : -1;
  const shape = shapes[at >= 0 ? at : homeShape(shapes, r.root, inversion)];
  return shape ? bassIndexOf(r.root, def, shape) : /^\d+$/.test(inversion) ? Number(inversion) : 0;
}

// A shape in words: strings as tab ("x 3 2 0 1 0") and place ("fret 3");
// keyboards as their notes low to high, spelled as the chord on screen.
const chordOnSpell = () => (state.chord.on ? chordSpelling(state.chord.root, findChord(state.chord.type), letterOf(state.chord)) : null);
const pianoName = (k, spell = chordOnSpell()) => {
  const m = instrument().low + k;
  return pitchName(m, (spell && spell.names.get(mod12(m))) || freeNote(m, state.flats));
};
const shapeTab = (shape, spell = chordOnSpell()) => (shape.piano ? shape.frets.map((k) => pianoName(k, spell)).join(' ') : tabOf(shape));
const shapeShort = (shape, spell) => (shape.piano ? shapeTab(shape, spell) : shortTab(shape));
const shapeWhere = (shape) => (shape.piano ? pianoName(shape.frets[0]) : shapePlace(shape));
// A shape that fits this neck and plays only chord notes, at least two
// (how a link's custom shape is checked). Keyboards: valid keys, ascending.
function playsChord(root, def, frets) {
  const inst = cappedInstrument();
  const pcs0 = new Set(chordTones(root, def).map((t) => t.pc));
  // an interval: exactly that interval with its root lowest
  const isIt = (midis) => !def.span || (mod12(Math.min(...midis)) === root && (intervalOf(midis) || {}).id === def.id);
  if (inst.piano) {
    return frets.length >= 2 && frets.every((k, i) => Number.isInteger(k) && k >= 0 && k < inst.keys && (!i || k > frets[i - 1]))
      && frets.every((k) => pcs0.has(mod12(inst.low + k))) && isIt(frets.map((k) => inst.low + k));
  }
  if (frets.length !== inst.strings.length) return false;
  if (frets.some((f, s) => !Number.isInteger(f) || f < -1 || f > inst.frets || (f > 0 && f <= startFret(inst, s)))) return false;
  const pcs = new Set(chordTones(root, def).map((t) => t.pc));
  const notes = shapeMidis(frets);
  return notes.length >= 2 && notes.every((m) => pcs.has(mod12(m))) && isIt(notes);
}
function listShapes(root, def, inversion = inversionFor(def)) {
  let shapes = chordShapes(root, def, inversion);
  const piano = Boolean(instrument().piano);
  for (const text of drawnFrets(root, def.id)) {
    if (shapes.some((x) => fretsText(x.frets) === text)) continue;
    const frets = readFrets(text);
    if (!playsChord(root, def, frets)) continue;
    if (inversion !== 'any' && mod12(Math.min(...shapeMidis(frets))) !== chordTones(root, def)[Number(inversion)].pc) continue;
    const fretted = frets.filter((f) => f > 0);
    const shape = { frets, pos: piano ? frets[0] : fretted.length ? Math.min(...fretted) : 0, drawn: true, piano };
    const after = shapes.findIndex((x, i) => (piano || i > 0) && x.pos > shape.pos);
    const at = shapes.length ? (after < 0 ? shapes.length : after) : 0;
    shapes = [...shapes.slice(0, at), shape, ...shapes.slice(at)];
  }
  return shapes;
}
const newEntry = (root, type, bass) => ({ root, type, bass, shapes: {}, inversions: {} });
const sameEntry = (a, b) => a.root === b.root && a.type === b.type && a.bass === b.bass;
const chipEntry = (root, type, bass) => [...state.list, ...state.recent].find((r) => sameEntry(r, { root, type, bass })) || null;
const shownBass = () => (state.chord.on ? currentChord().bassIndex : null);
const recentEntry = () => (state.chord.on && !state.loose ? chipEntry(state.chord.root, state.chord.type, shownBass()) : null);   // null when shown apart from its chip

function addRecent(entry) {
  if (!state.recent.includes(entry)) state.recent.unshift(entry);
  entry.used = ++recentClock;
  trimRecent();
}
function trimRecent() {
  while (state.recent.length > RECENT_KEEP) {
    const old = state.recent.reduce((a, b) => (a.used <= b.used ? a : b));
    state.recent.splice(state.recent.indexOf(old), 1);
  }
}
function shownRecent() {
  const room = Math.max(RECENT_MAX, RECENT_KEEP - state.list.length);
  const last = [...state.recent].sort((a, b) => b.used - a.used).slice(0, room);
  return state.recent.filter((r) => last.includes(r));
}

// the shape the chip remembers here, kept as frets so it survives shape list changes; null: home
function rememberedShape(entry = recentEntry(), inversion = null) {
  if (!entry) return null;
  const def = findChord(entry.type);
  inversion = inversion || chipInversion(entry, def);
  const frets = entry.shapes && entry.shapes[shapeContext(def, inversion)];
  const at = frets ? listShapes(entry.root, def, inversion).findIndex((shape) => fretsText(shape.frets) === frets) : -1;
  return at < 0 ? null : at;
}
function chipInversion(entry, def) {
  const v = entry && entry.inversions && entry.inversions[state.instrument];
  return inversionFor(def, v || state.inversion[state.instrument]);
}
// Puts a chip's chord back: its inversion (fallback: the default), then its
// shape. Its bass is kept whatever (D/F♯ stays D/F♯, with no shape if
// need be); onlyPlayable: only where this neck has a shape for it.
function recallChip(entry = recentEntry(), fallback = false, onlyPlayable = false) {
  if (!entry) return;
  const v = entry.inversions && entry.inversions[state.instrument];
  if (v || fallback) state.inversion[state.instrument] = v || DEFAULT_INVERSION[state.instrument];
  state.shape = rememberedShape(entry);
  const ch = state.chord.on ? currentChord() : null;
  if (!ch || entry.bass === undefined || ch.bassIndex === entry.bass) return;
  const want = String(entry.bass);
  if (onlyPlayable && !listShapes(ch.root, ch.def, inversionFor(ch.def, want)).length) return;
  state.inversion[state.instrument] = want;
  state.shape = rememberedShape(entry, inversionFor(ch.def, want));
}
function chipShape(entry) {
  const def = findChord(entry.type);
  const at = (inversion) => {
    const shapes = listShapes(entry.root, def, inversion);
    return { inversion, shapes, index: shapes.length ? rememberedShape(entry, inversion) ?? homeShape(shapes, entry.root, inversion) : -1 };
  };
  const got = at(chipInversion(entry, def));
  const shape = got.shapes[got.index];
  const bass = shape ? bassIndexOf(entry.root, def, shape) : /^\d+$/.test(got.inversion) ? Number(got.inversion) : 0;
  return entry.bass === undefined || bass === entry.bass ? got : at(inversionFor(def, String(entry.bass)));
}
// A neck change (instrument, tuning, capo) keeps the chord's name and bass:
// its chip's shape there if it has that bass, else the first with it, else
// what the chip remembers. If the neck is in fact unchanged (same tuning
// picked again), the shape on screen stays, a link's too. Callers must make
// the change inside `change`, so the neck is read before and after it.
const neckId = () => [state.instrument, instrument().strings, capo()].join('|');
function changeNeck(change) {
  const neck = neckId();
  const loose = state.loose;
  state.loose = false;   // a link's shape was for the link's neck
  const before = currentChord();
  const bass = before && before.shape ? before.bassIndex : null;
  const entry = recentEntry();
  change();
  if (neckId() === neck) { state.loose = loose; return; }
  state.shape = null;
  recallChip(entry || recentEntry(), false, true);
  if (bass === null) return;
  const now = currentChord();
  if (!now || (now.shape && now.bassIndex === bass)) return;
  const want = String(bass);
  if (inversionFor(now.def, want) !== want || !listShapes(now.root, now.def, want).length) return;
  state.inversion[state.instrument] = want;
  state.shape = null;
}
// Moving the capo with Names from capo on: shapes and names stay, what
// sounds moves. So everything stored as it sounds moves with it: chord and
// scale roots (and picked names), the list and recent chips (their shapes
// on this neck carried over, other necks' forgotten), this neck's custom
// shapes (copied: another tab may still use the old ones) and Name a
// chord's root. Otherwise, like any neck change.
function moveCapo(c) {
  const from = capo();
  const d = c - from;
  if (!d || !state.nameFromCapo || instrument().piano) { changeNeck(() => setCapo(c)); return; }
  const was = state.chord.on ? currentChord() : null;
  const keep = was && was.shape ? fretsText(was.shape.frets) : null;
  changeNeck(() => {
    moveWork(d, from);
    setCapo(c);
  });
  const now = keep !== null && state.chord.on ? currentChord() : null;
  const at = now ? now.shapes.findIndex((sh) => fretsText(sh.frets) === keep) : -1;
  if (at >= 0) state.shape = at;
}
function moveWork(d, from) {
  const strings = String(instrument().strings);
  const up = (pc) => mod12(pc + d);
  const moved = (x) => {
    const at = (x.letterAt || 0) + d;
    return Number.isInteger(x.letter) && at >= 0 && at <= MAX_CAPO ? letterPair(x.letter, at) : letterPair(null);
  };
  for (const x of [state.chord, state.scale]) Object.assign(x, { root: up(x.root) }, moved(x));
  const here = `${strings}|${from}|`;
  for (const r of [...state.list, ...state.recent]) {
    r.root = up(r.root);
    setPair(r, moved(r));
    r.shapes = Object.fromEntries(Object.entries(r.shapes || {}).filter(([k]) => k.startsWith(here))
      .map(([k, frets]) => [`${strings}|${from + d}|${k.slice(here.length)}`, frets]));
  }
  for (const x of state.drawn.filter((x) => x.neck === `${strings}|${from}`)) {
    const copy = { root: up(x.root), type: x.type, neck: `${strings}|${from + d}`, frets: x.frets };
    state.drawn = state.drawn.filter((y) => !(y.root === copy.root && y.type === copy.type && y.neck === copy.neck && y.frets === copy.frets));
    state.drawn.push(copy);
  }
  state.drawn = state.drawn.slice(-DRAWN_MAX);
  if (naming) {
    if (naming.root !== null) naming.root = up(naming.root);
    if (naming.letter !== null) Object.assign(naming, { letterRoot: up(naming.letterRoot) }, moved(naming));
  }
}
function capoSwitch() {
  const what = 'Name chords, scales and notes by the shapes played above the capo, as song sheets do (off: as they sound)';
  return `<button type="button" id="tglNameFromCapo" class="pill-toggle" data-toggle aria-pressed="${state.nameFromCapo}" title="${esc(what)}">` +
    '<span class="pill-dot" aria-hidden="true"></span><span class="pill-label">Names from capo</span></button>';
}
function rememberShape(entry = recentEntry()) {
  const ch = currentChord();
  if (!entry || !ch || !ch.shape) return;
  entry.inversions = { ...entry.inversions, [state.instrument]: ch.inversion };
  const ctx = shapeContext();
  entry.shapes = { ...entry.shapes };
  delete entry.shapes[ctx];
  entry.shapes[ctx] = fretsText(ch.shape.frets);
  const keys = Object.keys(entry.shapes);
  for (const k of keys.slice(0, Math.max(0, keys.length - 4))) delete entry.shapes[k];
}

// Called on every render: what the user did is inferred from what changed
// since the last render (the chord, plus how it was picked: menuPick,
// chipPick). Anything that changes the chord must go through updateChord
// (menus) or playChip (chips), or set those flags, or it counts as a new
// chord.
function trackChord() {
  const bass = shownBass();
  const key = state.chord.on ? `${state.chord.root}:${state.chord.type}:${bass}` : '';
  const sameInst = shownChord !== undefined && shownChord.inst === state.instrument;
  if (state.loose && (!state.chord.on || (shownChord && shownChord.key !== key) || !chipEntry(state.chord.root, state.chord.type, bass))) state.loose = false;
  const setup = [state.instrument, instrument().strings, capo()].join('|');
  if (!shownChord || shownChord.setup !== setup) openEntry = null;
  const how = menuPick;
  const changed = sameInst && (shownChord.key !== key || how !== '');
  const fromChip = chipPick;
  const prev = shownChord && shownChord.entry;
  menuPick = '';
  chipPick = false;
  shownChord = { inst: state.instrument, key, setup, entry: recentEntry() };
  if (!state.chord.on) return;
  if (!changed) {
    // the chord on screen always has a chip: the one the page opened on, or one
    // whose bass another neck could not play
    if (!shownChord.entry && !state.loose) {
      addRecent(shownChord.entry = newEntry(state.chord.root, state.chord.type, bass));
      rememberShape(shownChord.entry);
    }
    keepLetter(shownChord.entry);
    return;
  }
  const open = how === 'type' && openEntry && state.recent.includes(openEntry) ? openEntry : null;
  openEntry = null;
  let entry = shownChord.entry;
  if (!entry && open) {                // root, then type: the same chip, edited
    Object.assign(open, newEntry(state.chord.root, state.chord.type, bass));
    entry = open;
  } else if (!entry && prev && state.recent.includes(prev) && prev.root === state.chord.root && prev.type === state.chord.type) {
    prev.bass = bass;                  // same chord, another bass: its recent chip, renamed
    entry = prev;
  } else if (!entry) {                 // a new chord (or a list chip's with another bass): a new recent chip
    entry = newEntry(state.chord.root, state.chord.type, bass);
    if (how === 'root') openEntry = entry;   // the next type pick may still edit it
  } else if (open && open !== entry) { // root, then type, landing on a chord already there
    state.recent.splice(state.recent.indexOf(open), 1);
  }
  shownChord.entry = entry;
  if (!state.list.includes(entry)) addRecent(entry);
  if (!fromChip) rememberShape(entry);
  keepLetter(entry);
}
// a chip stores its root's name only when it is not the usual one
function keepLetter(entry) {
  if (!entry) return;
  setPair(entry, otherPair(state.chord.root, findChord(state.chord.type), pairOf(state.chord)));
}
const otherLetter = (root, def, letter) => (Number.isInteger(letter) && def && chordNameAs(root, letter) && letter !== spellChord(root, def).root.letter ? letter : null);
const otherPair = (root, def, pair) => letterPair(atShift(pair.letterAt, () => otherLetter(root, def, pair.letter)), pair.letterAt);
// A root name picked (Alternative root) or read (a link's F𝄪dim) is a
// letter plus the naming shift it was picked under (letterAt: 0 as it
// sounds, else a capo named from). It applies under that shift only; under
// another, the usual name shows and the pick waits for that shift to come
// back. moveCapo moves it along.
const letterOf = (x) => (x && Number.isInteger(x.letter) && (x.letterAt || 0) === nameShift() ? x.letter : null);
const letterPair = (letter, at = nameShift()) => (Number.isInteger(letter) ? { letter, letterAt: at } : { letter: null, letterAt: 0 });
const pairOf = (x) => letterPair(x && Number.isInteger(x.letter) ? x.letter : null, (x && x.letterAt) || 0);
const entryPair = (pair) => (pair.letter === null ? {} : { letter: pair.letter, ...(pair.letterAt ? { letterAt: pair.letterAt } : {}) });
function setPair(entry, pair) {
  delete entry.letter;
  delete entry.letterAt;
  Object.assign(entry, entryPair(pair));
}
// A picked root name that the type now writes anyway (D♯ picked for D♯
// major, then minor: D♯ minor is the easier key) stops being a choice: the
// switch goes off, the name stays. Likewise one that is no name of that root.
const settledLetter = (letter, root, auto, as = rootAs) => (Number.isInteger(letter) && as(root, letter) && letter !== auto.letter ? letter : null);
const settledPair = (pair, root, auto, as = rootAs) => (pair.letter === null || pair.letterAt !== nameShift() ? pair : letterPair(settledLetter(pair.letter, root, auto(), as)));
function settleLetters() {
  const keep = settledPair;
  Object.assign(state.scale, state.scale.on ? keep(pairOf(state.scale), state.scale.root, () => spellScale(state.scale.root, findScale(state.scale.type)).root) : letterPair(null));
  Object.assign(state.chord, state.chord.on ? keep(pairOf(state.chord), state.chord.root, () => spellChord(state.chord.root, findChord(state.chord.type)).root, chordNameAs) : letterPair(null));
  if (naming && naming.letter !== null && naming.letterAt === nameShift()) {
    const r = namerReadings()[naming.pick];
    if (!r || naming.letterRoot !== mod12(r.root) || settledLetter(naming.letter, r.root, ownChordSpelling(r.root, r.def).root) === null) naming.letter = null;
  }
}

function keepChord() { openEntry = null; }   // strummed, cycled, its notes played: this chip is final

function playChip(entry) {
  if (!entry) return;
  keepChord();
  state.chord = { on: true, root: entry.root, type: entry.type, ...pairOf(entry) };
  state.loose = false;
  recallChip(entry, true);
  chipPick = true;
  ui.reveal = true;   // phones: bring the shape into view, even if this chip was already shown
  ui.chipKey = '';
  render();
}

function pinChord(i) {
  const entry = state.recent[i];
  if (!entry || state.list.length >= LIST_MAX) return;
  if (openEntry === entry) openEntry = null;
  state.recent.splice(i, 1);
  state.list.push(entry);
  render();
  focusChip(`[data-i="${state.list.length - 1}"]`);
}
function focusChip(selector) {
  const row = document.activeElement && document.activeElement.closest && document.activeElement.closest('.recent-chips');
  const chip = row && row.querySelector(selector);
  if (chip) chip.focus({ preventScroll: true });
}
function unpinChord(i) {
  const entry = state.list[i];
  if (!entry) return;
  const shown = entry === recentEntry();
  state.list.splice(i, 1);
  if (shown) addRecent(entry);
  render();
  if (shown) focusChip(`[data-r="${state.recent.indexOf(entry)}"]`);
}

// Chips dropped in a new order (a drag): those before the line are the
// list, those after it the recent chords; crossing the line adds to or
// removes from the list (if there is room). `order`: the entries, with LINE
// where the line is.
const LINE = 'line';
function dropChips(order) {
  const cut = order.indexOf(LINE);
  const list = order.slice(0, cut);
  const recent = order.slice(cut + 1);
  if (list.length > LIST_MAX) return;
  for (const r of recent) if (!state.recent.includes(r)) r.used = ++recentClock;
  for (const r of list) if (r === openEntry) openEntry = null;
  const hidden = state.recent.filter((r) => !recent.includes(r) && !list.includes(r));
  state.list = list;
  state.recent = [...recent, ...hidden];
  trimRecent();
  ui.keepRow = true;
  render();
}
function moveRecent(from, to) {
  const list = state.list;
  if (from === to || !list[from] || to < 0 || to >= list.length) return;
  list.splice(to, 0, ...list.splice(from, 1));
  ui.keepRow = true;
  render();
}

// Drag a chip to reorder the row, or across the line between the list and
// the recent chords (dropChips). Touch: hold still for HOLD_MS, then drag
// (a tap picks, a swipe scrolls). Mouse or pen: press and move a few
// pixels. While dragging, the line is shown even if one side is empty.
const HOLD_MS = 350;
function setupChipDrag(row) {
  let drag = null;
  let swallowClick = false;
  const stop = () => {
    if (!drag) return;
    clearTimeout(drag.timer);
    cancelAnimationFrame(drag.frame);
    for (const it of drag.items || []) it.style.transform = '';
    if (drag.ghost) drag.ghost.remove();
    if (drag.line) drag.line.remove();
    drag.li.classList.remove('dragging');
    row.classList.remove('reordering');
    drag = null;
  };
  const begin = () => {
    drag.on = true;
    swallowClick = true;
    if (navigator.vibrate) try { navigator.vibrate(10); } catch { }
    // A mouse captures the pointer to keep the drag off the row. Touch needs
    // nothing (events already go to the pressed chip) and moving that capture
    // would end the drag at once on Android.
    if (!drag.touch) try { drag.li.setPointerCapture(drag.id); } catch { }
    if (!row.querySelector(':scope > .recent-sep')) {
      drag.line = document.createElement('li');
      drag.line.className = 'recent-sep';
      drag.line.setAttribute('aria-hidden', 'true');
      if (drag.li.classList.contains('trail')) row.prepend(drag.line); else row.append(drag.line);
    }
    drag.items = [...row.children];
    drag.from = drag.items.indexOf(drag.li);
    drag.rects = drag.items.map((it) => it.getBoundingClientRect());
    drag.scroll = row.scrollLeft;
    drag.at = drag.from;
    // The lifted chip is a copy appended to the body (so nothing clips it),
    // inside a row with the source row's classes so it looks the same; an
    // outlined slot shows where it will land.
    const r = drag.rects[drag.from];
    drag.grab = drag.x - r.left;
    drag.ghost = document.createElement('div');
    drag.ghost.className = `chip-lift${row.closest('.dock-recent') ? ' dock-recent' : ''}`;
    const copyRow = document.createElement('ol');
    copyRow.className = 'recent-chips';
    copyRow.append(drag.li.cloneNode(true));
    drag.ghost.append(copyRow);
    Object.assign(drag.ghost.style, { top: `${r.top}px`, transformOrigin: `${drag.grab}px 50%` });
    document.body.append(drag.ghost);
    drag.li.classList.add('dragging');
    row.classList.add('reordering');
    const edge = () => {
      if (!drag) return;
      const box = row.getBoundingClientRect();
      const speed = drag.px < box.left + 32 ? -8 : drag.px > box.right - 32 ? 8 : 0;
      if (speed) { row.scrollLeft += speed; place(); }
      drag.frame = requestAnimationFrame(edge);
    };
    place();
    drag.frame = requestAnimationFrame(edge);
  };
  const place = () => {
    const shift = row.scrollLeft - drag.scroll;
    const { rects, from, grab } = drag;
    // scaled around the point it is held by, so that point stays under the pointer
    drag.ghost.style.transform = `translate(${drag.px - grab}px, -3px) scale(1.12)`;
    const mid = drag.px - grab + rects[from].width / 2 + shift;
    let at = from;
    while (at < rects.length - 1 && mid > rects[at + 1].left + rects[at + 1].width / 2) at++;
    while (at > 0 && mid < rects[at - 1].left + rects[at - 1].width / 2) at--;
    drag.at = at;
    const slot = at > from ? rects[at].right - rects[from].width : rects[at].left;
    drag.li.style.transform = at === from ? '' : `translateX(${slot - rects[from].left}px)`;
    const gap = parseFloat(getComputedStyle(row).columnGap) || 6;
    const size = rects[from].width + gap;
    drag.items.forEach((it, i) => {
      if (i === from) return;
      const by = from < at && i > from && i <= at ? -size : from > at && i < from && i >= at ? size : 0;
      it.style.transform = by ? `translateX(${by}px)` : '';
    });
  };
  const entryOf = (li) => {
    if (li.classList.contains('recent-sep')) return LINE;
    const chip = li.querySelector('[data-i], [data-r]');
    return chip.dataset.i !== undefined ? state.list[Number(chip.dataset.i)] : state.recent[Number(chip.dataset.r)];
  };
  row.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || drag || e.target.closest('.recent-remove, .recent-pin')) return;
    const li = e.target.closest('li');
    if (!li || !li.querySelector('[data-i], [data-r]')) return;
    drag = { li, id: e.pointerId, x: e.clientX, y: e.clientY, px: e.clientX, touch: e.pointerType === 'touch', on: false };
    if (drag.touch) drag.timer = setTimeout(() => { if (drag && !drag.on) begin(); }, HOLD_MS);
  });
  row.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.on) {
      const moved = Math.hypot(e.clientX - drag.x, e.clientY - drag.y);
      if (drag.touch) { if (moved > 8) stop(); return; }
      if (!e.buttons) { stop(); return; }   // no button held: the release happened where the row missed it
      if (moved < 5) return;
      drag.px = e.clientX;
      begin();
      return;
    }
    drag.px = e.clientX;
    place();
  });
  row.addEventListener('pointerup', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { on, from, at, items } = drag;
    const order = on ? items.map(entryOf) : null;
    stop();
    if (!on || from === at) return;
    order.splice(at, 0, ...order.splice(from, 1));
    dropChips(order);
  });
  row.addEventListener('pointercancel', stop);
  // A release anywhere before the drag starts (the mouse is not captured
  // yet and may have left the row) cancels it. Active drags end in the row's
  // pointerup, their chip holding the capture.
  for (const type of ['pointerup', 'pointercancel']) {
    window.addEventListener(type, (e) => { if (drag && !drag.on && e.pointerId === drag.id) stop(); }, true);
  }
  row.addEventListener('lostpointercapture', (e) => { if (drag && drag.on && !drag.touch && e.target === drag.li && e.pointerId === drag.id) stop(); });
  // The chips changed under a drag: the held chip is gone, and its capture
  // with it, so the release would never arrive. Cancel. (Redraws with the
  // same chips do not replace them: renderRecent.)
  new MutationObserver(() => { if (drag && !row.contains(drag.li)) stop(); }).observe(row, { childList: true });
  row.addEventListener('touchmove', (e) => { if (drag && drag.on) e.preventDefault(); }, { passive: false });
  row.addEventListener('contextmenu', (e) => { if (drag) e.preventDefault(); });
  row.addEventListener('click', (e) => {
    if (!swallowClick) return;
    swallowClick = false;
    e.stopImmediatePropagation();
    e.preventDefault();
  }, true);
  row.addEventListener('pointerdown', () => { swallowClick = false; }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drag && drag.on) { e.stopPropagation(); stop(); } }, true);
  row.addEventListener('keydown', (e) => {
    const chip = e.target.closest('[data-i]');
    if (!chip || !e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    e.stopPropagation();
    const from = Number(chip.dataset.i);
    const to = from + (e.key === 'ArrowRight' ? 1 : -1);
    if (to < 0 || to >= state.list.length) return;
    moveRecent(from, to);
    const moved = row.querySelector(`[data-i="${to}"]`);
    if (moved) moved.focus();
  });
}

// Reset: no chord, no scale, no capo (the list, instrument and tuning stay),
// after asking. Disabled when there is nothing to reset, and while naming.
function askReset() {
  const ch = currentChord();
  const sc = currentScale();
  els.resetWhat.innerHTML = [
    ch && ['Chord', ch.symbol],
    sc && ['Scale', `${sc.rootName} ${scaleTitle(sc.def)}`],
    capo() && ['Capo', `Fret ${capo()}`],
  ].filter(Boolean).map(([what, name]) => `<span class="label">${what}</span><span class="delete-name">${tx(name)}</span>`).join('');
  if (els.resetAsk.showModal) els.resetAsk.showModal(); else els.resetAsk.setAttribute('open', '');
  els.resetAskCancel.focus();
}
function closeReset() {
  if (!els.resetAsk.open) return;
  if (els.resetAsk.close) els.resetAsk.close(); else els.resetAsk.removeAttribute('open');
}
function resetAll() {
  closeReset();
  if (capo()) { ui.groupAt = null; moveCapo(0); }
  chordOff();
  scaleOff();
  ui.tab = null;
  render();
}

// The bin empties the list and recent chords, with the chord on screen.
// With chords in the list it asks first: Clear all, or Clear recent (the
// list stays). With none, the recent ones go at once.
const chordCount = (n, what) => `${n} ${what} chord${n === 1 ? '' : 's'}`;
function askClearRecent() {
  if (!state.list.length) { clearRecent(); return; }
  const saved = state.list.map(entrySymbol);
  const recent = shownRecent().map(entrySymbol);
  els.listClearCount.textContent = chordCount(saved.length, 'saved');
  els.listClearNames.innerHTML = lkValue(saved, 'win');
  els.listClearRecentCount.textContent = chordCount(recent.length, 'recent');
  els.listClearRecentNames.innerHTML = `<span class="lk-val chips recent">${recent.map((n) => `<span class="lk-chip trail">${TRAIL_CHIP_EDGE}${chipText(n)}</span>`).join('')}</span>`;
  for (const el of [els.listClearRecentCount, els.listClearRecentNames, els.listClearRecentGo]) el.hidden = !recent.length;
  if (els.listClear.showModal) els.listClear.showModal(); else els.listClear.setAttribute('open', '');
  fitDashes(els.listClearRecentNames, '.lk-chip.trail');
  els.listClearCancel.focus();
}
function closeClearRecent() {
  if (els.listClear.open) {
    if (els.listClear.close) els.listClear.close(); else els.listClear.removeAttribute('open');
  }
}
function clearRecent() {
  closeClearRecent();
  state.list = [];
  state.recent = [];
  chordOff();
  render();
}
function clearRecentOnly() {
  closeClearRecent();
  const shown = state.chord.on ? chipEntry(state.chord.root, state.chord.type, shownBass()) : null;
  state.recent = [];
  openEntry = null;
  if (state.chord.on && !state.list.includes(shown)) chordOff();
  render();
}

const stepShape = (step) => { const ch = currentChord(); if (ch) selectShape(ch.index + step); };
function selectShape(index) {
  const ch = currentChord();
  if (!ch || !ch.shapes.length) return;
  keepChord();
  state.shape = (index + ch.shapes.length) % ch.shapes.length;
  rememberShape();
  render();
}

// Scale groups overlap, so one is picked at a time (ui.group). Its place is
// kept (ui.groupAt: its lowest fret and middle) so the hand stays there
// when the scale, tuning or capo changes: the group starting at that fret,
// else the nearest. Initially, on another instrument, or with the capo
// removed: the first group (nearest the nut); on a keyboard the one around
// middle C, as homeShape does.
const groupFrets = (g) => (g.keys ? g.keys : [Math.min(...g.bars.map((b) => b.a)), Math.max(...g.bars.map((b) => b.b))]);
const groupMid = (g) => { const [a, b] = groupFrets(g); return (a + b) / 2; };
function pickGroup(groups) {
  if (!groups.length) return -1;
  if (ui.groupAt === null) {
    if (!groups[0].keys) return 0;
    const far = (g) => Math.abs(g.mid - 64);
    return groups.reduce((best, g, i) => (far(g) < far(groups[best]) ? i : best), 0);
  }
  const far = (g) => [Math.abs(groupFrets(g)[0] - ui.groupAt.low), Math.abs(groupMid(g) - ui.groupAt.mid)];
  let best = 0;
  groups.forEach((g, i) => {
    const [low, mid] = far(g);
    const [bestLow, bestMid] = far(groups[best]);
    if (low < bestLow || (low === bestLow && mid < bestMid)) best = i;
  });
  return best;
}
function selectGroup(index) {
  const groups = ui.groups;
  if (!groups.length) return;
  const i = (index + groups.length) % groups.length;
  stopGroup();
  ui.groupAt = { low: groupFrets(groups[i])[0], mid: groupMid(groups[i]) };
  ui.revealGroup = true;
  render();
}
const groupPlace = (g, capo) => (g.keys ? groupKeyName(g.keys[0]) : g.bars.some((b) => b.a === capo) ? 'open' : `fret ${groupFrets(g)[0] - capo}`);
const groupKeyName = (k) => pianoName(k, (currentScale() || {}).spell);
const groupSpan = (g, capo) => (g.keys ? `${groupKeyName(g.keys[0])} to ${groupKeyName(g.keys[1])}` : `Frets ${groupFrets(g)[0] - capo} to ${groupFrets(g)[1] - capo}`);

// A keyboard's scale groups: an octave each, root to root, every one that
// fits, low to high, with mid (MIDI, see pickGroup). Drawn as a bar over
// their keys (renderPiano); no note is dimmed.
function keyboardGroups(inst, sc) {
  const groups = [];
  for (let m = inst.low + mod12(sc.root - inst.low); m + 12 < inst.low + inst.keys; m += 12) {
    const notes = [];
    for (let x = m; x <= m + 12; x++) if (sc.set.has(mod12(x))) notes.push(x);
    groups.push({ keys: [m - inst.low, m + 12 - inst.low], mid: notes.reduce((sum, x) => sum + x, 0) / notes.length });
  }
  return groups;
}
