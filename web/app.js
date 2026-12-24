'use strict';

// Touch rule: a swipe to scroll must never trigger anything. Plain actions
// listen for 'click' (browsers already drop swipes and taps that only stop
// a glide). Anything acting on press goes through onPress, the neck's
// handler (setupNeckTaps), holdStep or onSlide, never a bare
// 'pointerdown', which fires as soon as a finger lands. The few
// 'pointerdown' listeners left only observe.

// --- Name a chord ---
// While on, a tap on the neck places that string's note (the same fret
// again lifts it; the open string toggles open/muted; the banjo drone may
// be fretted here) and nothing else changes; controls that cannot be used
// meanwhile are hidden. It starts from the shape on screen. Every possible
// root gets a name, likeliest first; the arrows change only the name. A
// root picked with the arrows stays picked while its note is placed.
// Select puts the named chord on the neck with this exact shape (kept as a
// custom shape if the finder does not list it), in its bass's inversion;
// Cancel or Escape leaves everything as it was.
let naming = null;   // { frets (per string, -1 muted), pick (reading index, 0 likeliest), root (picked with the arrows, or null), letter/letterRoot/letterAt (a picked other root name, see letterOf) }
function namerReadings() {
  const sc = currentScale();
  return nameChord(shapeMidis(naming.frets), sc && sc.def.steps.length < 12 ? sc.set : null);
}
const ORDINALS = { 5: '5th', 9: '9th' };
const readingSymbol = (r) => chordName(r.root, r.def, r.bassIndex, namerLetter(r));
const namerLetter = (r) => (naming && r && naming.letter !== null && naming.letterRoot === mod12(r.root) && naming.letterAt === nameShift() ? naming.letter : null);
function namerSettle() {
  const r = namerReadings()[naming.pick];
  if (!r || naming.letterRoot !== mod12(r.root)) naming.letter = null;
}
function namerChord() {
  const r = namerReadings()[naming.pick];
  const tones = r ? chordTones(r.root, r.def) : [];
  return { naming: true, shape: { frets: naming.frets }, degOfPc: new Map(tones.map((t) => [t.pc, t.deg])), interval: r && r.def.span ? r.def : null,
    spell: r ? chordSpelling(r.root, r.def, namerLetter(r)) : { names: new Map() } };
}
function openNamer() {
  if (naming) return;
  const ch = currentChord();
  naming = { frets: ch && ch.shape ? ch.shape.frets.slice() : instrument().strings.map(() => -1), pick: 0, root: null, letter: null, letterRoot: null, letterAt: 0 };
  // Name the notes as the chord on screen is named (its root, as if picked
  // with the arrows), not as the likeliest reading: D♭maj7sus4(♭9)/E𝄫 stays so.
  if (ch && ch.shape) {
    const readings = namerReadings();
    const same = (r) => mod12(r.root) === mod12(ch.root);
    const at = [(r) => same(r) && r.def.id === ch.def.id && r.bassIndex === ch.bassIndex, (r) => same(r) && r.def.id === ch.def.id, same]
      .map((test) => readings.findIndex(test)).find((i) => i >= 0);
    if (at !== undefined) {
      Object.assign(naming, { pick: at, root: readings[at].root });
      if (letterOf(state.chord) !== null) Object.assign(naming, { letter: letterOf(state.chord), letterRoot: mod12(ch.root), letterAt: nameShift() });
    }
  }
  stopGroup();
  stopScale();
  stopArpeggio();
  ui.tab = null;
  document.body.classList.add('naming');
  render();
  fitNamer();
  // keep the neck in view to place notes: opened from the chord panel, the
  // page just got shorter and the neck may have scrolled away
  const box = els.neck.closest('.neck-scroll').getBoundingClientRect();
  if (Math.min(box.bottom, window.innerHeight) - Math.max(box.top, 0) < Math.min(box.height, window.innerHeight) * 0.6) refocus();
  els.namer.focus({ preventScroll: true });
}
function closeNamer(select) {
  if (!naming) return;
  const reading = select ? namerReadings()[naming.pick] : null;
  if (select && !reading) return;
  const letter = namerLetter(reading);
  const text = fretsText(naming.frets);
  const focused = els.namer.contains(document.activeElement);
  if (!reading && naming.scaleMoved) ui.revealGroup = true;
  naming = null;
  document.body.classList.remove('naming');
  if (reading) {
    const { root, def } = reading;
    if (!state.chord.on || state.chord.type !== def.id) resetInversion();
    state.chord = { on: true, root, type: def.id, ...letterPair(letter) };
    state.loose = false;
    if (state.inversion[state.instrument] !== 'any') state.inversion[state.instrument] = String(reading.bassIndex);
    if (!chordShapes(root, def, inversionFor(def)).some((x) => fretsText(x.frets) === text)) keepDrawn(root, def.id, text);
    const at = currentChord().shapes.findIndex((x) => fretsText(x.frets) === text);
    state.shape = at < 0 ? null : at;
    menuPick = 'other';
    ui.reveal = true;
  }
  render();
  // focus returns to where it came from: the mode's button, or the Chord tab on phones
  if (focused) (isWide() ? els.namerOpen : document.querySelector('.tab[data-tab="chord"]')).focus({ preventScroll: true });
}
function namerTap(cell) {
  const inst = instrument();
  if (cell.dataset.key !== undefined) {
    const k = Number(cell.dataset.key);
    const on = !naming.frets.includes(k);
    naming.frets = on ? [...naming.frets, k].sort((a, b) => a - b) : naming.frets.filter((x) => x !== k);
    namerRepick();
    const sound = on && !state.muteTaps;
    if (sound) playNote(inst.low + k);
    render();
    if (sound) flashKey(k);
    return;
  }
  const s = Number(cell.dataset.s);
  const f = Number(cell.dataset.f);
  const frets = naming.frets;
  let placed;
  if (f === startFret(inst, s) + capo()) placed = frets[s] = frets[s] === 0 ? -1 : 0;
  else placed = frets[s] = frets[s] === f - capo() ? -1 : f - capo();
  namerRepick();
  const sound = placed >= 0 && !state.muteTaps;
  if (sound) playNote(fretPitch(inst, s, f));
  render();
  if (sound) flashCell(s, f);
}
// Move all placed notes one fret (keyboard: one key): -1 toward the nut,
// +1 toward the body; null when a note would pass an open string, the
// last fret, or the keyboard's end. The up button maps to the screen: up
// the page on a vertical neck, toward the nut on a horizontal one, and a
// higher key on a horizontal keyboard.
const pianoAcross = () => instrument().piano && !els.neck.classList.contains('vertical');
const namerUpStep = () => (pianoAcross() ? 1 : -1);
function namerMoved(step) {
  const inst = instrument();
  if (inst.piano) {
    const keys = naming.frets.map((k) => k + step);
    return keys.length && keys.every((k) => k >= 0 && k < inst.keys) ? keys : null;
  }
  if (!naming.frets.some((f) => f >= 0)) return null;
  const top = cappedInstrument().frets;
  const moved = naming.frets.map((f, s) => {
    if (f < 0) return f;
    const open = startFret(inst, s);
    if (step < 0) return f === 0 ? NaN : f - 1 === open ? 0 : f - 1;
    return f === 0 ? open + 1 : f + 1;
  });
  return moved.every((f) => Number.isFinite(f) && f <= top) ? moved : null;
}
function namerMove(step) {
  const moved = namerMoved(step);
  if (!moved) return;
  naming.frets = moved;
  if (naming.root !== null) naming.root = mod12(naming.root + step);
  namerRepick();
  render();
  if (!focusInView()) revealFocus();
}
function namerStep(step) {
  const readings = namerReadings();
  const n = readings.length;
  if (n < 2) return;
  naming.pick = (naming.pick + step + n) % n;
  naming.root = readings[naming.pick].root;
  namerSettle();
  render();
}
// Notes changed: keep the root picked with the arrows while its note is
// placed, else the likeliest name.
function namerRepick() {
  if (naming.root !== null && !shapeMidis(naming.frets).some((m) => mod12(m) === naming.root)) naming.root = null;
  naming.pick = Math.max(0, namerReadings().findIndex((r) => r.root === naming.root));
  namerSettle();
}
// Before each draw: notes past the neck's end (a capo moved up) are lifted;
// the rest are named again for how they now sound, keeping the picked root.
function namerHeard() {
  if (!instrument().piano) {
    const top = cappedInstrument().frets;
    naming.frets = naming.frets.map((f) => (f > top ? -1 : f));
  }
  const heard = shapeMidis(naming.frets).join(' ');
  if (naming.heard !== undefined && naming.heard !== heard) namerRepick();
  naming.heard = heard;
  naming.pick = Math.min(naming.pick, Math.max(0, namerReadings().length - 1));
}
function namerClear() {
  naming.frets = instrument().piano ? [] : naming.frets.map(() => -1);
  naming.root = null;
  naming.pick = 0;
  naming.letter = null;
  render();
}
function namerPlay() {
  if (naming.frets.some((f) => f >= 0)) strumFrets(naming.frets);
}
function renderNamer() {
  const readings = namerReadings();
  naming.pick = Math.min(naming.pick, Math.max(0, readings.length - 1));
  const r = readings[naming.pick] || null;
  const notes = shapeMidis(naming.frets);
  els.namerSelect.disabled = !r;
  els.namerPlay.disabled = els.namerClear.disabled = !notes.length;
  showStrum(els.namerPlay, 'Play the notes', 'Play', `Play the notes (Space), ${HOLD_HINT}`);
  els.namerPrev.disabled = els.namerNext.disabled = readings.length < 2;
  els.namerMute.setAttribute('aria-pressed', String(Boolean(state.muteTaps)));
  const what = instrument().piano ? 'key' : 'fret';
  els.namerUp.disabled = !namerMoved(namerUpStep());
  els.namerDown.disabled = !namerMoved(-namerUpStep());
  const piano = instrument().piano;
  for (const [el, words] of [[els.namerUp, !piano ? 'toward the nut' : pianoAcross() ? 'higher' : 'lower'], [els.namerDown, !piano ? 'toward the body' : pianoAcross() ? 'lower' : 'higher']]) {
    const text = `Move the notes one ${what} ${words}`;
    el.title = text;
    el.setAttribute('aria-label', text);
  }
  // Alternative root, as in the chord panel: off without a name, for D, G
  // and A, and for a root the shown scale names
  const free = r && !scaleRootName(r.root) && otherRoot(r.root, ownChordSpelling(r.root, r.def).root);
  els.namerAlt.disabled = !free;
  els.namerAlt.setAttribute('aria-pressed', String(Boolean(free && namerLetter(r) !== null)));
  // The name's meaning in words ("C major, 1st inversion"): on phones on its
  // own line above, on wide screens beside the name. Phones also show the
  // reading's number ("Name 1/3") over the shape's frets, as the steppers do.
  const wide = isWide();
  let caption = '';
  if (r) {
    const spell = chordSpelling(r.root, r.def, namerLetter(r));
    const missing = r.missing.length ? `, no ${r.missing.map((d) => ORDINALS[d]).join(' or ')}` : '';
    const inverted = r.bassIndex ? `, ${INVERSION_NAMES[r.bassIndex].toLowerCase()}` : '';
    const meaning = `${noteText(spell.root)} ${r.def.name.toLowerCase()}${inverted}${missing}`;
    const count = readings.length > 1 ? `Name ${naming.pick + 1}/${readings.length}` : '';
    setHtml(els.namerSymbol, tx(readingSymbol(r)));
    els.namerSymbol.title = readingSymbol(r);
    const frets = shapeShort({ piano: Boolean(instrument().piano), frets: naming.frets }, spell);
    const main = wide ? meaning : frets;
    const counts = readings.length > 1 ? fitsAttr([count, `${naming.pick + 1}/${readings.length}`]) : '';
    setHtml(els.namerText, (count ? `<span class="dock-count" ${counts}>${esc(count)}</span>` : '')
      + `<span class="dock-main namer-main${wide || instrument().piano ? '' : ' mono'}" title="${esc(wide ? meaning : `Shape: ${frets}`)}">${esc(main)}</span>`);
    caption = wide ? '' : meaning;
  } else {
    setHtml(els.namerSymbol, '');
    els.namerSymbol.title = '';
    const msg = notes.length ? 'Add a different note' : `Tap the ${instrument().piano ? 'keys' : 'neck'} to place notes`;
    setHtml(els.namerText, `<span class="dock-msg">${msg}</span>`);
  }
  setText(els.namerCaption, caption);
  els.namerCaption.title = caption;
  if (!wide) fitText(els.namerCaption, 11);
  fitInfo(els.namerSymbol.parentElement);
}

// Play the group string by string in group order (a re-entrant tuning's
// high string first), lighting each note; pressing again or Space stops
// it, as does picking another group or scale.
function playGroup() {
  const g = ui.groups[ui.group];
  const sc = currentScale();
  if (playingNow('group')) { stopGroup(); return; }
  if (!g || !sc) return;
  const inst = instrument();
  const notes = [];
  if (g.keys) {
    for (let k = g.keys[0]; k <= g.keys[1]; k++) if (sc.set.has(mod12(inst.low + k))) notes.push({ midi: inst.low + k, light: () => flashKey(k) });
  } else {
    for (const { s, a, b } of g.bars) {
      for (let f = a; f <= b; f++) if (sc.set.has(mod12(fretPitch(inst, s, f)))) notes.push({ midi: fretPitch(inst, s, f), light: () => flashCell(s, f) });
    }
  }
  playSequence({ kind: 'group', key: groupKey(g, sc), notes, render: renderGroupPlay });
}
const groupKey = (g, sc) => (g && sc ? [scaleKey(sc), g.keys ? `keys:${g.keys.join('-')}` : g.bars.map((b) => `${b.s}:${b.a}-${b.b}`)].join('|') : '');
const stopGroup = () => stopSequence('group');
function showGroupPlay(bar) {
  const playing = Boolean(playingNow('group'));
  bar.play.querySelector('.ico').outerHTML = playing ? STOP_ICON : PLAY_ICON;
  bar.play.querySelector('.strum-label').innerHTML = playStopLabel(playing);
  bar.play.setAttribute('aria-label', playing ? 'Stop the group' : 'Play the group');
  bar.play.title = bar.play.getAttribute('aria-label') + (keysOnGroups() ? ' (Space)' : '');
}
function renderGroupPlay() {
  if (!els.quickGroupBar.hidden) showGroupPlay(groupStepper());
  if (ui.dockMode === 'group' && !els.dockShapeBar.hidden) showGroupPlay(dockStepper());
}

// the scale plays root to octave from its lowest playable root above the capo; middle C up on keyboards
function scalePitches(sc) {
  const low = instrument().piano ? 60 : Math.min(...instrument().strings) + capo();
  const start = low + mod12(sc.root - low);
  return [...sc.def.steps.map((step) => start + step), start + 12];
}
function pingScaleNote(i) {
  ping(els.scaleNotes.querySelectorAll('.scale-note')[i]);
}
// While playing, the Notes row keeps the sounding note centred, scrolled
// before it lights (its glow briefly widens the row, which could scroll
// past its end).
function followScaleNote(i) {
  const row = els.scaleNotes;
  const note = row.querySelectorAll('.scale-note')[i];
  if (!note || row.scrollWidth <= row.clientWidth) return;
  const [at, room] = [note.getBoundingClientRect(), row.getBoundingClientRect()];
  const left = row.scrollLeft + at.left + at.width / 2 - (room.left + room.width / 2);
  row.scrollTo({ left: Math.max(0, Math.min(left, row.scrollWidth - row.clientWidth)), behavior: glide() });
}
function playScale() {
  if (playingNow('scale')) { stopScale(); return; }
  const sc = currentScale();
  if (!sc) return;
  const notes = scalePitches(sc).map((midi, i) => ({ midi, light: () => { followScaleNote(i); pingScaleNote(i); pingCircleNote(midi); } }));
  playSequence({
    kind: 'scale', key: scaleKey(sc), notes, render: renderPlayButton,
    onStop: () => els.scaleNotes.scrollTo({ left: els.scaleNotes.scrollLeft }),
  });
}
const stopScale = () => stopSequence('scale');
function playScaleNote(i) {
  const sc = currentScale();
  if (!sc) return;
  stopScale();
  playNote(scalePitches(sc)[i]);
  pingScaleNote(i);
}
const scaleKey = (sc) => (sc ? [sc.root, sc.def.id, instrument().strings, capo()].join('|') : '');
const PLAY_ICON = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l10.8-6.8a.8.8 0 0 0 0-1.4L9.2 4.5A.8.8 0 0 0 8 5.2z"/></svg>';
const STOP_ICON = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';
// both words stacked, one hidden, so the button keeps one width (.swap)
const playStopLabel = (playing, word = 'Play') => `<span class="swap"><span${playing ? ' class="off"' : ''}>${word}</span><span${playing ? '' : ' class="off"'}>Stop</span></span>`;
const HOLD_HINT = 'hold for one note at a time';
function showStrum(btn, label, word, title) {
  const playing = Boolean(playingNow('arp'));
  btn.querySelector('.ico').outerHTML = playing ? STOP_ICON : PLAY_ICON;
  btn.querySelector('.strum-label, .tx').innerHTML = playStopLabel(playing, word);
  btn.setAttribute('aria-label', playing ? 'Stop' : label);
  btn.title = playing ? 'Stop' : title;
}
function renderStrumButtons() {
  const piano = Boolean(instrument().piano);
  const space = keysOnGroups(currentChord()) ? '' : ' (Space)';
  showStrum(els.chordStrum, piano ? 'Play the chord' : 'Strum the shape', piano ? 'Play' : 'Strum', `${piano ? 'Play the chord' : 'Strum the shape'}${space}, ${HOLD_HINT}`);
  if (ui.dockMode !== 'group' && !els.dockShapeBar.hidden) {
    const [label, word] = piano ? ['Play the chord', 'Play'] : ['Strum', 'Strum'];
    showStrum(els.dockStrum, label, word, `${label}${keysOnGroups(currentChord()) ? '' : ' (Space)'}, ${HOLD_HINT}`);
  }
  if (naming) showStrum(els.namerPlay, 'Play the notes', 'Play', `Play the notes (Space), ${HOLD_HINT}`);
}
function renderPlayButton() {
  const playing = Boolean(playingNow('scale'));
  els.scalePlay.innerHTML = `${playing ? STOP_ICON : PLAY_ICON}<span class="btn-label">${playStopLabel(playing)}</span>`;
  els.scalePlay.setAttribute('aria-label', playing ? 'Stop the scale' : 'Play the scale');
  els.scalePlay.title = playing ? 'Stop' : 'Play the scale, low to high';
  els.cofPlay.querySelector('.ico').outerHTML = playing ? STOP_ICON : PLAY_ICON;
  els.cofPlay.querySelector('.tx').innerHTML = playStopLabel(playing);
  showCircleSound();
}

// --- 5. Rendering ---
// Phones (narrow): vertical neck, controls in a dock whose tabs open a
// sheet. Wide screens: horizontal neck, panels below. WIDE_QUERY must
// match the media query at the end of styles.css.
const WIDE_QUERY = '(min-width: 900px), (orientation: landscape) and (min-width: 640px)';
const wideMedia = typeof window !== 'undefined' ? window.matchMedia(WIDE_QUERY) : null;
const isWide = () => Boolean(wideMedia && wideMedia.matches);
// Reduced motion: every scroll the page makes by itself jumps instead of
// gliding (the stylesheet stills its own animations).
const calmMedia = typeof window !== 'undefined' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
const glide = () => (calmMedia && calmMedia.matches ? 'auto' : 'smooth');
const ui = { tab: null, shapeKey: null, groups: [], group: -1, groupAt: null, chordRoot: undefined };
const els = {};
// wrapped so capital letters can be centred exactly (.tx in styles.css)
const tx = (s) => `<span class="tx">${esc(s)}</span>`;
// Selectable text (panel heads, Name a chord) is rewritten only when it
// changed: a press in a panel gives it the keys (actOn), which redraws
// everything, and rewriting identical text would kill a selection in
// progress. Html is compared in its serialized form (&nbsp; for \u00a0).
const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
let htmlForm = null;
function setHtml(el, html) {
  htmlForm = htmlForm || document.createElement('template');
  htmlForm.innerHTML = html;
  if (el.innerHTML !== htmlForm.innerHTML) el.innerHTML = html;
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// A redrawn row loses keyboard focus with its old buttons. Focus returns to
// the same button (matched by its data- attributes), else the nearest one
// of the same item, else the row's selected chip or its first button.
const FOCUS_ROWS = '#tuneList, #shapeList, #groupList, #recentList, #dockRecentList, #scaleTriads, #scaleNotes';
// set while focus is put back, so the focusin listener (init) does not take
// it for keyboard navigation: otherwise a clicked shape, then →, would let
// Space press the old button
let focusRestoring = false;
function keepFocus(redraw) {
  const el = document.activeElement;
  const row = el && el.closest ? el.closest(FOCUS_ROWS) : null;
  if (!row) { redraw(); return; }
  const key = [...el.attributes].filter((a) => a.name.startsWith('data-')).map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join('');
  const item = el.closest('li');
  const at = item ? [[...row.children].indexOf(item), [...item.children].indexOf(el)] : null;
  redraw();
  if (row.contains(document.activeElement)) return;
  const usable = (b) => Boolean(b && b.matches('button:not(:disabled)'));
  let next = key ? row.querySelector(key) : null;
  if (!usable(next) && at && row.children[at[0]]) {
    const buttons = [...row.children[at[0]].children];
    next = buttons.slice(at[1]).find(usable) || buttons.slice(0, at[1]).reverse().find(usable);
  }
  if (!usable(next)) next = row.querySelector('button.selected:not(:disabled)') || row.querySelector('button:not(:disabled)');
  if (!next) return;
  focusRestoring = true;
  try { next.focus({ preventScroll: true }); } finally { focusRestoring = false; }
}

function render() { keepFocus(draw); }
function draw() {
  // With no scale shown, the scale's root follows the chord's, so picking a
  // scale type gives the chord's scale (A minor pentatonic over A).
  if (!state.scale.on && state.chord.root !== ui.chordRoot) state.scale.root = state.chord.root;
  ui.chordRoot = state.chord.root;
  // A bass the chord lacks (3rd inversion of a triad) goes back to the
  // instrument's default, as the Inversion menu shows; kept, the next 7th
  // chord would come back in that old inversion.
  if (state.chord.on) state.inversion[state.instrument] = inversionFor(findChord(state.chord.type));
  if (naming) namerHeard();
  settleLetters();
  const ch = currentChord();
  const sc = currentScale();
  if (ch && ch.shapes.length) state.shape = ch.index;
  trackChord();
  renderHeader();
  renderRecent();
  renderNeck(naming ? namerChord() : ch, sc);
  warmUp(ch, sc);
  const run = sequence;
  if (run && run.kind === 'group' && run.key !== groupKey(ui.groups[ui.group], sc)) stopGroup();
  if (run && run.kind === 'arp' && run.key !== arpKey()) stopArpeggio();
  const seen = noteFocus(ch, sc);
  renderChordPanel(ch, sc);
  renderScalePanel(sc, ch);
  renderCircle();
  fitSwitches();
  els.resetAll.disabled = Boolean(naming) || (!state.chord.on && !state.scale.on && !capo());
  renderDock(ch, sc);
  renderFolds(ch, sc);
  saveState();
  clearLink();
  // Scroll the neck to what was last acted on (revealFocus): the chord when
  // its shape changes, the scale group when one is picked or the scale
  // changes. While naming the neck stays on the placed notes; changes made
  // meanwhile are shown when the namer closes (closeNamer).
  const { neckKey, chordKey, scaleKey, first, sameNeck } = seen;
  if (naming) {
    if (sameNeck && scaleKey && scaleKey !== ui.scaleKey) naming.scaleMoved = true;
    Object.assign(ui, { neckKey, chordKey, scaleKey, reveal: false, revealGroup: false });
    return;
  }
  const pianoNow = instrument().piano && ui.shownInst !== state.instrument;
  ui.shownInst = state.instrument;
  if (pianoNow) revealFocus(first ? 'auto' : glide());
  else if (first) requestAnimationFrame(() => { if (!focusInView()) revealFocus('auto'); });
  else if (ui.reveal || ui.revealGroup || !sameNeck || (chordKey && chordKey !== ui.chordKey) || (scaleKey && scaleKey !== ui.scaleKey)) revealFocus();
  ui.neckKey = neckKey;
  ui.chordKey = chordKey;
  ui.scaleKey = scaleKey;
  ui.reveal = false;
  ui.revealGroup = false;
}

// What was last acted on (ui.focus): the chord when its shape changes
// (ui.reveal, or its shape and name on the same neck); the scale group
// when one is picked (ui.revealGroup) or the scale changes with groups on;
// also a panel opened on phones (openTab).
function noteFocus(ch, sc) {
  const neckKey = neckId();
  const chordKey = ch && ch.shape ? [ch.root, ch.def.id, tabOf(ch.shape)].join('|') : null;
  const scaleKey = sc && ui.groups.length ? [sc.root, sc.def.id].join('|') : null;
  const first = ui.neckKey === undefined;
  const sameNeck = neckKey === ui.neckKey;
  if (!naming && (ui.reveal || (sameNeck && chordKey && chordKey !== ui.chordKey))) ui.focus = 'chord';
  if (ui.revealGroup || (sameNeck && scaleKey && scaleKey !== ui.scaleKey)) ui.focus = 'group';
  return { neckKey, chordKey, scaleKey, first, sameNeck };
}
// What the arrow keys step and Space plays: the chord's shapes or the
// scale's groups, whichever was last acted on, or the one that exists.
// Matches the phone's single stepper (renderDock).
function keysOnGroups(ch = currentChord()) {
  if (!ui.groups.length) return false;
  return !ch || ui.focus === 'group';
}
// What the neck scrolls to: the focus (chord shape or scale group), else
// the other, else middle C on a keyboard. Naming: only the placed notes.
function focusNotes() {
  const chord = [...els.neck.querySelectorAll('.cell:not(.strip-cell) .note.chord, .key .note.chord')];
  if (naming) return chord;
  const g = ui.groups[ui.group];
  const group = g ? groupNotes(g) : [];
  if (ui.focus === 'group' && group.length) return group;
  if (chord.length) return chord;
  if (group.length) return group;
  return instrument().piano ? [els.neck.querySelector(`.key[data-key="${60 - instrument().low}"]`)].filter(Boolean) : [];
}
function revealFocus(behavior = glide()) {
  const notes = focusNotes();
  if (notes.length) revealShape(notes, behavior);
}
function focusInView() {
  const notes = focusNotes().filter((n) => { const cell = n.closest('.cell'); return !cell || Number(cell.dataset.f) > capo(); });
  if (!notes.length) return true;
  const rects = notes.map((n) => n.getBoundingClientRect());
  const strip = els.neck.querySelector('.neck-strip');
  if (isWide()) {
    const box = els.neck.closest('.neck-scroll').getBoundingClientRect();
    const lefty = state.leftHanded;
    const held = strip ? strip.offsetWidth : 0;
    return rects.every((r) => r.left >= box.left + (lefty ? 0 : held) - 1 && r.right <= box.right - (lefty ? held : 0) + 1);
  }
  const cover = (els.sheet.classList.contains('open') ? els.sheet : els.dockBar).getBoundingClientRect().top;
  return rects.every((r) => r.top >= (strip ? strip.offsetHeight : 0) - 1 && r.bottom <= cover + 1);
}

// after a rotation or a resize across the layout breakpoint, bring the focus back into view
function refocus() {
  const panel = els.neck.closest('.neck-panel');
  const toPanel = () => window.scrollTo({ top: panel.getBoundingClientRect().top + window.scrollY - parseFloat(getComputedStyle(panel).marginTop), behavior: 'auto' });
  if (isWide()) toPanel();
  if (focusNotes().length) revealFocus('auto');
  else if (!isWide()) toPanel();
  placeStrip();
}

function groupNotes(g) {
  if (g.keys) return g.keys.map((k) => els.neck.querySelector(`.key[data-key="${k}"] .note`)).filter(Boolean);
  return g.bars.flatMap(({ s, a, b }) => [a, b].map((f) => els.neck.querySelector(`.cell[data-s="${s}"][data-f="${f}"]:not(.strip-cell) .note`))).filter(Boolean);
}

// The chord list's chips, then after a thin line the recent chords'
// (dashed), in the dock, the quick bar and the chord panel. The shown
// chord's chip is lit: an × on a list chip, a + on a recent one.
const X_CHIP_ICON = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M7 7l10 10M17 7L7 17"/></svg>';
const TRAIL_EDGE = '<svg class="trail-edge" aria-hidden="true"><rect width="100%" height="100%" rx="15" ry="15"/></svg>';
const TRAIL_CHIP_EDGE = TRAIL_EDGE.replace(/r([xy])="15"/g, 'r$1="11"');
const PLUS_CHIP_ICON = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
// A chip row is rewritten only when its chips change, so a redraw for
// anything else (→ stepping a shape) leaves a dragged chip in place and the
// drag goes on (setupChipDrag).
const chipRows = new WeakMap();
function setChips(row, html) {
  if (chipRows.get(row) === html) return;
  chipRows.set(row, html);
  row.innerHTML = html;
}
function renderRecent() {
  const show = state.list.length + state.recent.length > 0;
  els.dockRecent.hidden = !show;
  els.recentLine.hidden = !show;
  updateQuickBar();
  if (!show) { setChips(els.dockRecentList, ''); setChips(els.recentList, ''); ui.chipKey = ''; return; }
  const full = state.list.length >= LIST_MAX;
  const shown = recentEntry();
  const sc = currentScale();
  const chip = (r, i, pinned) => {
    const def = findChord(r.type);
    const spell = chordSpelling(r.root, def, letterOf(r));
    const on = r === shown;
    const name = entrySymbol(r);
    const num = listNumeral(sc, r.root, def);
    const cls = `${pinned ? 'pinned' : 'trail'}${on ? ' on' : ''}${!pinned && full ? ' bare' : ''}`;
    const tap = `<button type="button" class="chip recent${on ? ' selected' : ''}" ${pinned ? 'data-i' : 'data-r'}="${i}" aria-pressed="${on}" ` +
      `title="${esc(`${noteText(spell.root)} ${def.name.toLowerCase()}${r.bass ? `, ${INVERSION_NAMES[r.bass].toLowerCase()}` : ''}${num ? `, ${num} in ${sc.rootName} ${scaleTitle(sc.def)}` : ''}${pinned ? '' : ', recent'}`)}">` +
      `<span class="tx">${num ? `<span class="chip-num">${esc(num)}</span>` : ''}${esc(name)}</span></button>`;
    // a recent chip: a drawn dashed edge (longer dashes than CSS dashed), and
    // a + unless the list is full
    const side = pinned
      ? (on ? `<button type="button" class="recent-remove" data-remove="${i}" aria-label="Remove ${esc(name)} from the chord list" ` +
        `title="Remove ${esc(name)} from the chord list">${X_CHIP_ICON}</button>` : '')
      : (full ? '' : `<button type="button" class="recent-pin" data-pin="${i}" aria-label="Add ${esc(name)} to the chord list" ` +
        `title="Add ${esc(name)} to the chord list">${PLUS_CHIP_ICON}</button>`);
    return `<li class="${cls}">${pinned ? '' : TRAIL_EDGE}${tap}${side}</li>`;
  };
  const recent = shownRecent();
  const html = state.list.map((r, i) => chip(r, i, true)).join('')
    + (state.list.length && recent.length ? '<li class="recent-sep" aria-hidden="true"></li>' : '')
    + recent.map((r) => chip(r, state.recent.indexOf(r), false)).join('');
  setChips(els.dockRecentList, html);
  setChips(els.recentList, html);
  scrollHint(els.dockRecentList);
  scrollHint(els.recentList);
  fitDashes(els.dockRecentList);
  fitDashes(els.recentList);
  // when the chips change, scroll so the selected one shows whole
  const chipKey = html;
  if (chipKey !== ui.chipKey && ui.keepRow) ui.chipKey = chipKey;
  ui.keepRow = false;
  if (chipKey !== ui.chipKey) {
    const smooth = ui.chipKey !== undefined;
    ui.chipKey = chipKey;
    requestAnimationFrame(() => { chipInView(els.dockRecentList, smooth); chipInView(els.recentList, smooth); });
  }
}
// Dashes of about 6px with 4px gaps, stretched so a whole number fits
// around the edge (else the last one comes out short). Rows out of sight
// are fitted when shown.
function fitDashes(row, chips = 'li.trail') {
  for (const li of row.querySelectorAll(chips)) {
    const rect = li.querySelector('.trail-edge rect');
    let edge = 0;
    try { edge = li.offsetWidth ? rect.getTotalLength() : 0; } catch { edge = 0; }
    if (!edge) continue;
    const step = edge / Math.max(1, Math.round(edge / 10));
    li.style.setProperty('--dash', `${(step * 0.6).toFixed(3)} ${(step * 0.4).toFixed(3)}`);
  }
}
function scrollHint(row) {
  const box = row.parentElement;
  if (!box.querySelector('.scroll-hint')) return;
  const max = row.scrollWidth - row.clientWidth;
  const scrolls = max > 1;
  box.classList.toggle('scrolls', scrolls);
  if (!scrolls) return;
  const track = box.clientWidth;
  const thumb = Math.max(24, (track * row.clientWidth) / row.scrollWidth);
  box.style.setProperty('--thumb', `${thumb}px`);
  box.style.setProperty('--at', `${(track - thumb) * Math.min(1, Math.max(0, row.scrollLeft / max))}px`);
}
function chipInView(row, smooth) {
  const chip = row.querySelector('li.on');
  if (!chip || !row.clientWidth) return;
  const pad = 8;
  const start = chip.getBoundingClientRect().left - row.getBoundingClientRect().left + row.scrollLeft;
  const end = start + chip.offsetWidth;
  const max = row.scrollWidth - row.clientWidth;
  let left = row.scrollLeft;
  if (start - pad < left) left = start - pad;
  else if (end + pad > left + row.clientWidth) left = end + pad - row.clientWidth;
  left = Math.round(Math.min(max, Math.max(0, left)));
  if (left !== Math.round(row.scrollLeft)) row.scrollTo({ left, behavior: smooth ? glide() : 'auto' });
}

// Phones: centre the shape in the visible part of the neck (from the top of
// the screen to the dock or open sheet, as measured). Never scroll above the
// neck panel and its margin, or with a capo above its fret. Also used for
// scale groups (revealFocus).
function revealShape(notes = [...els.neck.querySelectorAll('.cell:not(.strip-cell) .note.chord, .key .note.chord')], behavior = glide()) {
  const fretted = els.neck.querySelector('.neck-strip') ? notes.filter((n) => { const cell = n.closest('.cell'); return !cell || Number(cell.dataset.f) > capo(); }) : notes;
  if (fretted.length) notes = fretted;
  if (!notes.length) return;
  if (isWide()) { revealAcross(notes, behavior); return; }
  const rects = notes.map((n) => n.getBoundingClientRect());
  const top = Math.min(...rects.map((r) => r.top));
  const bottom = Math.max(...rects.map((r) => r.bottom));
  const cover = els.sheet.classList.contains('open') ? els.sheet : els.dockBar;
  const viewBottom = cover.getBoundingClientRect().top;
  const strip = els.neck.querySelector('.neck-strip');
  const viewTop = strip ? strip.offsetHeight : 0;
  const delta = bottom - top > viewBottom - viewTop - 24 ? top - viewTop - 24 : (top + bottom) / 2 - (viewTop + viewBottom) / 2;
  // the highest scroll: the neck panel with its margin, or with a capo, just
  // above its fret (part of the fret behind it showing, badges clear of the edge)
  const panel = els.neck.closest('.neck-panel');
  const capoCell = capo() ? els.neck.querySelector(`.cell[data-f="${capo()}"]`) : null;
  const margin = capoCell ? 20 : parseFloat(getComputedStyle(panel).marginTop);
  const edge = (capoCell || panel).getBoundingClientRect().top;
  window.scrollTo({ top: Math.max(edge + window.scrollY - margin, window.scrollY + delta), behavior });
}

// Wide screens, sideways: centre the shape or group in the visible part of
// the neck, as far as it scrolls; one too wide starts at its nut end. With
// a capo, never scroll past the capo's fret.
function revealAcross(notes, behavior = glide()) {
  const box = els.neck.closest('.neck-scroll');
  if (box.scrollWidth <= box.clientWidth + 1) return;
  const frame = box.getBoundingClientRect();
  const rects = notes.map((n) => n.getBoundingClientRect());
  const left = Math.min(...rects.map((r) => r.left));
  const right = Math.max(...rects.map((r) => r.right));
  const pad = 24;
  const lefty = box.classList.contains('lefty');
  const strip = els.neck.querySelector('.neck-strip');
  const held = strip ? strip.offsetWidth : 0;
  const view = { left: frame.left + (lefty ? 0 : held), right: frame.right - (lefty ? held : 0) };
  view.width = view.right - view.left;
  let delta = right - left > view.width - 2 * pad
    ? (lefty ? right - (view.right - pad) : left - (view.left + pad))
    : (left + right) / 2 - (view.left + view.right) / 2;
  // with a capo, scroll no further toward the nut than where the capo's fret
  // meets the strip, so what is at the capo shows on the neck itself
  const capoCell = capo() && strip ? els.neck.querySelector(`.cell:not(.strip-cell)[data-f="${capo()}"]`) : null;
  if (capoCell) {
    const [c, at] = [capoCell.getBoundingClientRect(), strip.getBoundingClientRect()];
    delta = lefty ? Math.min(delta, c.left - at.left) : Math.max(delta, c.right - at.right);
  }
  if (Math.abs(delta) > 1) box.scrollBy({ left: delta, behavior });
}

// Neck settings sit in the neck's header on wide screens and in the Setup
// tab on phones. index.html starts everything in its wide-screen place;
// on phones those places are hidden until this moves them (.inst-slot
// keeps the instrument menu's room meanwhile).
function placeSettings() {
  const wide = isWide();
  const slot = wide ? els.settingsWideSlot : els.settingsNarrowSlot;
  if (els.settings.parentElement !== slot) slot.appendChild(els.settings);
  const instSlot = wide ? els.instWideSlot : els.instNarrowSlot;
  if (els.instrumentPicker.parentElement !== instSlot) instSlot.appendChild(els.instrumentPicker);
  if (els.resetAll.parentElement !== instSlot) instSlot.appendChild(els.resetAll);
  // Chord and scale switches: on the panel's title row on wide screens, under
  // the menus on phones. Play the scale: before Deselect on wide screens,
  // on the Notes line on phones.
  const put = (el, parent, before = null) => { if (el.parentElement !== parent || el.nextElementSibling !== before) parent.insertBefore(el, before); };
  if (wide) {
    put(els.chordSwitches, els.chordHead);
    put(els.namerOpen, els.chordSwitches);
    put(els.scaleSwitches, els.scaleHead);
    put(els.tglScaleGroups, els.scaleSwitches);
    put(els.scalePlay, els.scaleBar, els.scaleClear);
    put(els.dockRecent, els.quickInner, els.quickGroupBar);
    put(els.dockShapeBar, els.quickInner, els.quickGroupBar);
    put(els.namer, els.neckPanel);
    arrange(els.settings, neckHeadOrder(els.neckHead.classList.contains('two')));
  } else {
    put(els.chordSwitches, els.chordBar, els.chordStrum);
    put(els.namerOpen, els.chordHead);
    put(els.tglScaleGroups, els.scaleHead);
    for (const el of [els.namerOpen, els.tglScaleGroups]) el.classList.remove('whole');
    put(els.scaleSwitches, els.scaleBar, els.scaleClear);
    put(els.scalePlay, els.notesLine);
    put(els.dockRecent, els.dockBar, els.dockTabs);
    put(els.dockShapeBar, els.dockBar, els.dockTabs);
    put(els.namer, els.dockBar, els.dockTabs);
    arrange(els.tuningRow, [els.tuningSelect]);
    arrange(els.settings, [els.tuningRow, els.capoSelect, els.metroTool, els.tunerOpen, els.tglOctaves, els.tglFlats]);
  }
}
// put `list` first in `parent`, moving only what is out of place (a focused
// element keeps its focus); the header's line break is removed if not listed
function arrange(parent, list) {
  list.forEach((el, i) => { if (parent.children[i] !== el) parent.insertBefore(el, parent.children[i] || null); });
  if (neckBreak && neckBreak.parentElement === parent && !list.includes(neckBreak)) neckBreak.remove();
}

// Wide screens, the neck's header: title (instrument menu, Reset), tuning
// and capo on the left; switches then tools on the right. One line when it
// fits, else two balanced lines (title and tools, then tuning, capo and
// switches). Measured on resize and when the title changes.
const TUNING_CHARS = 22;
const clipText = (text, n) => { const chars = [...text]; return chars.length <= n ? text : `${chars.slice(0, n - 1).join('').trimEnd()}…`; };
const HEAD_SPLIT = 16;
let neckBreak = null;
function neckHeadOrder(two) {
  if (!neckBreak) { neckBreak = document.createElement('span'); neckBreak.className = 'neck-break'; }
  const switches = [els.tglOctaves, els.tglFlats];
  return two ? [els.tuningRow, neckBreak, els.tuningSelect, els.capoSelect, ...switches]
    : [els.tuningSelect, els.capoSelect, ...switches, els.tuningRow];
}
function fitNeckHead() {
  if (els.settings.parentElement !== els.settingsWideSlot) return;
  arrange(els.tuningRow, [els.metroTool, els.tunerOpen]);
  fitPills();
  for (const el of [els.instrumentPicker, els.tuningSelect]) el.style.maxWidth = '';
  const gap = parseFloat(getComputedStyle(els.neckHead).columnGap) || 0;
  const width = (list) => {
    const seen = list.filter((el) => el.getClientRects().length);
    return seen.reduce((sum, el) => sum + el.getBoundingClientRect().width, 0) + gap * Math.max(0, seen.length - 1);
  };
  const room = els.neckHead.clientWidth;
  const title = width([els.instrumentPicker, els.resetAll]);
  const neck = width([els.tuningSelect, els.capoSelect]);
  const switches = width([els.tglOctaves, els.tglFlats]), tools = width([els.tuningRow]);
  const two = title + gap + neck + HEAD_SPLIT + switches + gap + tools > room;
  els.neckHead.classList.toggle('two', two);
  arrange(els.settings, neckHeadOrder(two));
  // still too long on two lines: cut the name with "…", never wrap an item alone
  if (!two) return;
  const cut = (el, over, least) => { if (over > 0) el.style.maxWidth = `${Math.max(least, el.getBoundingClientRect().width - over)}px`; };
  cut(els.instrumentPicker, title + HEAD_SPLIT + tools - room, HEAD_LEAST);
  cut(els.tuningSelect, neck + HEAD_SPLIT + switches - room, HEAD_LEAST);
}
const HEAD_LEAST = 96;
let pillsFor = '';
function fitPills() {
  const id = state.instrument;
  const capos = ['No capo', `Capo ${maxCapo(id)}`];
  const key = [id, ...capos].join('|');
  if (key === pillsFor || !els.capoSelect.getClientRects().length) return;
  pillsFor = key;
  for (const [el, labels] of [[els.capoSelect, capos]]) {
    const kept = el.textContent;
    el.style.setProperty('--pill-w', 'max-content');
    const most = Math.max(...labels.map((label) => { el.textContent = label; return el.getBoundingClientRect().width; }));   // not offsetWidth: its rounding can clip the widest by a hair
    el.textContent = kept;
    el.style.setProperty('--pill-w', `${Math.ceil(most)}px`);
  }
}

// Custom tuning popup: strings laid out as on the neck (phones: columns,
// lowest on the left, mirrored left-handed; wide: rows, highest on top),
// each stepped a semitone at a time within CUSTOM_RANGE of standard. A
// changed note is accented and its string number becomes a reset button.
// A preset reached is named. Nothing changes until Select (a preset's
// notes become that preset); Cancel keeps the old tuning.
let tune = null;
function openTuneEdit() {
  tune = { draft: (state.custom[state.instrument] || instrument().strings).slice() };
  tuneSet(tune.draft);
  if (els.tuneEdit.showModal) els.tuneEdit.showModal(); else els.tuneEdit.setAttribute('open', '');
}
function tuneSet(strings) {
  tune.draft = strings;
  keepFocus(renderTuneEdit);
}
function applyTune(strings) {
  const id = state.instrument;
  const preset = matchTuning(id, strings);
  changeNeck(() => {
    if (preset) {
      state.tuning[id] = preset.id;
      // back to standard clears the custom tuning; another preset leaves it
      if (preset.id === tuningsOf(id)[0].id) delete state.custom[id];
    } else {
      state.tuning[id] = 'custom';
      state.custom[id] = strings;
    }
  });
  render();
}
function tuneStep(s, step) {
  const base = tuningsOf(state.instrument)[0].strings;
  const m = tune.draft[s] + step;
  if (Math.abs(m - base[s]) > CUSTOM_RANGE) return;
  const strings = tune.draft.slice();
  strings[s] = m;
  tuneSet(strings);
}
// arrowhead on the circle, clear of the arc's start, its sides symmetric about the arc (14° from the tangent)
const RESET_ICON = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4.57 13.04A7.5 7.5 0 1 0 6.7 6.7"/><path d="M10.19 7.57L6.7 6.7L7.57 3.2"/></svg>';
// At the end of a string's range its + or − is greyed but stays a button
// (aria-disabled) so it keeps keyboard focus: another press does nothing
// (tuneStep) instead of focus jumping elsewhere.
function renderTuneEdit() {
  const id = state.instrument;
  const base = tuningsOf(id)[0].strings;
  const strings = tune.draft;
  const preset = matchTuning(id, strings);
  els.tuneName.textContent = preset ? preset.name : 'Custom';
  els.tuneName.title = preset && preset.saved ? preset.name : '';
  els.tuneName.classList.toggle('custom', !preset);
  els.tuneSave.disabled = Boolean(preset);
  if (preset && !els.tuneNaming.hidden) endNaming();
  else updateNaming();
  els.tuneList.classList.toggle('lefty', state.leftHanded);
  els.tuneList.style.setProperty('--n', strings.length);
  const inst = findInstrument(id);
  els.tuneList.innerHTML = strings.map((m, s) => {
    const n = strings.length - s;
    const off = m - base[s];
    const name = stringNote(inst, s, noteText(plainNote(m, state.flats)));
    const oct = Math.floor(m / 12) - 1;
    const num = off
      ? `<button type="button" class="tune-num reset" data-reset="${s}" title="String ${n} back to standard (${stringNote(inst, s, noteText(plainNote(base[s], state.flats)))})" aria-label="String ${n} back to standard">${RESET_ICON}${n}</button>`
      : `<span class="tune-num">${n}</span>`;
    return `<li class="tune-string">${num}` +
      `<button type="button" class="tune-step up" data-string="${s}" data-step="1" aria-label="String ${n} up a semitone"${off >= CUSTOM_RANGE ? ' aria-disabled="true"' : ''}>+</button>` +
      `<button type="button" class="tune-note${off ? ' changed' : ''}" data-play="${m}" aria-label="String ${n}: ${name}${oct}, play it">${name}<span class="tune-oct">${oct}</span></button>` +
      `<button type="button" class="tune-step down" data-string="${s}" data-step="-1" aria-label="String ${n} down a semitone"${off <= -CUSTOM_RANGE ? ' aria-disabled="true"' : ''}>−</button></li>`;
  }).join('');
  els.tuneReset.disabled = strings.every((m, i) => m === base[i]);
}
// Save swaps the buttons for a name field (Save disabled while empty);
// Save stores and selects it, Cancel returns to the buttons
function startNaming() {
  if (!tune || els.tuneSave.disabled) return;
  els.tuneSaveName.value = '';
  els.tuneActions.hidden = true;
  els.tuneNaming.hidden = false;
  updateNaming();
  els.tuneSaveName.focus();
}
function endNaming() {
  const back = !els.tuneNaming.hidden && els.tuneNaming.contains(document.activeElement);
  els.tuneNaming.hidden = true;
  els.tuneActions.hidden = false;
  if (back) (els.tuneSave.disabled ? els.tuneDone : els.tuneSave).focus();
}
function updateNaming() {
  els.tuneNameSave.disabled = !cleanName(els.tuneSaveName.value) || els.tuneSave.disabled;
}
function saveTune() {
  const name = cleanName(els.tuneSaveName.value);
  if (!tune || !name || matchTuning(state.instrument, tune.draft)) return;
  const id = state.instrument;
  const strings = tune.draft.slice();
  (state.saved[id] = state.saved[id] || []).push({ name, strings });
  changeNeck(() => {
    state.tuning[id] = savedId(strings);
    delete state.custom[id];
  });
  tune = null;
  closeTuneEdit(false);
  render();
}

// Tuning menu: presets, then Custom (opens the tuning popup) and saved
// tunings (picked like presets, with a bookmark and an × to delete)
function openTuningMenu() {
  const own = state.custom[state.instrument];
  openPicker({
    title: 'Tuning', value: instrument().tuning.id,
    groups: [
      { items: tuningsOf(state.instrument).map((t) => ({ value: t.id, label: t.name, sub: tuningNotes(t.strings, Boolean(t.flats), state.instrument) })) },
      { label: 'Custom', items: [
        { value: 'custom', label: 'Custom', icon: EDIT_ICON, cls: 'custom-pick', title: 'Tune each string',
          sub: own ? tuningNotes(own, state.flats, state.instrument) : 'Tune each string' },
        ...savedTunings(state.instrument).map((t) => ({ value: t.id, label: t.name, icon: BOOKMARK_ICON, title: t.name,
          sub: tuningNotes(t.strings, state.flats, state.instrument), remove: `Delete ${t.name}` })),
      ] },
    ],
    onPick: (v) => {
      if (v === 'custom') { openTuneEdit(); return; }
      changeNeck(() => { state.tuning[state.instrument] = v; });
      render();
    },
    onRemove: askDeleteTuning,
  });
}

// deleting a saved tuning asks first; a neck in it goes back to standard
let deleting = null;
function askDeleteTuning(tuningId) {
  const t = savedTunings(state.instrument).find((x) => x.id === tuningId);
  if (!t) return;
  deleting = t.id;
  els.tuneDeleteName.textContent = t.name;
  els.tuneDeleteNotes.textContent = tuningNotes(t.strings, state.flats, state.instrument);
  if (els.tuneDelete.showModal) els.tuneDelete.showModal(); else els.tuneDelete.setAttribute('open', '');
  els.tuneDeleteCancel.focus();
}
function closeDeleteTuning() {
  deleting = null;
  if (els.tuneDelete.open) {
    if (els.tuneDelete.close) els.tuneDelete.close(); else els.tuneDelete.removeAttribute('open');
  }
}
function deleteTuning() {
  const id = state.instrument;
  const gone = deleting;
  closeDeleteTuning();
  if (!gone || !state.saved[id]) return;
  const drop = () => {
    state.saved[id] = state.saved[id].filter((t) => savedId(t.strings) !== gone);
    if (!state.saved[id].length) delete state.saved[id];
  };
  // Dropped inside the change so changeNeck sees the strings go; dropped
  // before, the neck would already read as standard and keep the deleted
  // tuning's shape instead of the chip's.
  if (state.tuning[id] === gone) changeNeck(() => { drop(); state.tuning[id] = 'standard'; });
  else drop();
  render();
  if (els.picker.open) openTuningMenu();
}

function closeTuneEdit(keep) {
  const t = tune;
  tune = null;
  endNaming();
  if (els.tuneEdit.open) {
    if (els.tuneEdit.close) els.tuneEdit.close(); else els.tuneEdit.removeAttribute('open');
  }
  if (t && keep) applyTune(t.draft);
}

let pickerPick = null;
let pickerToggle = null;
const X_ICON = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M7 7l10 10M17 7L7 17"/></svg>';
const BOOKMARK_ICON = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 4h11a1 1 0 0 1 1 1v15.2l-6.5-4.4-6.5 4.4V5a1 1 0 0 1 1-1z"/></svg>';
const EDIT_ICON = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 19.5h4l11-11-4-4-11 11v4z"/><path d="M14 6l4 4"/></svg>';
let pickerRemove = null;
// Picker popup: tiles instead of a long dropdown. groups: [{ label, items:
// [{ value, label, sub, tag, icon, cls, title, style, remove }] }]; the value
// picked goes to onPick. layout: the grid's class ('roots': the 12 notes).
// An item with `remove` gets an × beside its tile (onRemove). note: a help
// line (the legend of the teal "fits the scale" dot); noteNone when no tile
// has a dot.
// tools: html for a title-row switch (data-toggle) that leaves the menu
// open, handled by onToggle. foot: html below everything, or in its place
// (the Settings popup's rows).
// Theme: the system's (prefers-color-scheme) or one chosen in Settings,
// kept on this device (THEME_KEY; none means system). Applied as
// html[data-theme], first by index.html before the page shows, together
// with the browser bar colour (theme-color).
const THEME_KEY = 'frettle-theme';
const THEMES = [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']];
const lightSystem = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
function themeChoice() {
  try { const t = localStorage.getItem(THEME_KEY); return t === 'light' || t === 'dark' ? t : 'system'; } catch { return 'system'; }
}
function showTheme() {
  const choice = themeChoice();
  const theme = choice !== 'system' ? choice : lightSystem && lightSystem.matches ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) meta.content = theme === 'light' ? '#f0f0f0' : '#121212';
  renderTheme();
}
function setTheme(choice) {
  try { if (choice === 'system') localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, choice); } catch { }
  showTheme();
}
function renderTheme() {
  const choice = themeChoice();
  for (const b of document.querySelectorAll('#pitchRow .theme-pick')) b.setAttribute('aria-pressed', String(b.dataset.theme === choice));
}

function openPicker({ title, groups, value, layout = '', note = '', noteNone = '', onPick, onRemove = null, tools = '', onToggle = null, foot = '' }) {
  const dots = groups.some((g) => g.items.some((it) => it.cls === 'fits'));
  const legend = !note ? '' : dots || !noteNone ? `<p class="picker-note">${esc(note)}</p>` : `<p class="picker-note empty">${esc(noteNone)}</p>`;
  els.pickerTitle.textContent = title;
  els.pickerTools.innerHTML = tools;
  els.pickerBody.innerHTML = groups.map((g) =>
    (g.label ? `<div class="label picker-label">${esc(g.label)}</div>` : '') +
    `<div class="picker-grid ${layout}">${g.items.map((it) => {
      const sel = String(it.value) === String(value);
      const cls = `pick${sel ? ' selected' : ''}${it.cls ? ` ${it.cls}` : ''}`;
      const tile = `<button type="button" class="${cls}" data-value="${esc(it.value)}" aria-pressed="${sel}"` +
        `${it.style ? ` style="${it.style}"` : ''}${it.title ? ` title="${esc(it.title)}"` : ''}>` +
        (it.icon ? `<span class="pick-name with-icon"><span class="pick-icon">${it.icon}</span><span class="pick-text">${esc(it.label)}</span></span>`
          : `<span class="pick-name">${esc(it.label)}</span>`) +
        `${it.tag ? `<span class="pick-tag">${tx(it.tag)}</span>` : ''}` +
        `${it.sub ? `<span class="pick-sub">${esc(it.sub)}</span>` : ''}</button>`;
      return it.remove ? `<div class="pick-wrap">${tile}<button type="button" class="pick-remove" data-remove="${esc(it.value)}" ` +
        `aria-label="${esc(it.remove)}" title="${esc(it.remove)}">${X_ICON}</button></div>` : tile;
    }).join('')}</div>`
  ).join('') + legend + foot;
  pickerPick = onPick;
  pickerRemove = onRemove;
  pickerToggle = onToggle;
  const fresh = !els.picker.open;
  const kept = els.pickerBody.scrollTop;
  if (fresh) { if (els.picker.showModal) els.picker.showModal(); else els.picker.setAttribute('open', ''); }
  peekPicker();
  const selected = els.pickerBody.querySelector('.pick.selected');
  if (selected) selected.focus({ preventScroll: true });
  const body = els.pickerBody;
  if (!fresh) body.scrollTop = kept;
  else if (selected) {
    const scale = body.getBoundingClientRect().height / body.offsetHeight || 1;
    const at = (selected.getBoundingClientRect().top - body.getBoundingClientRect().top) / scale + body.scrollTop;
    body.scrollTop = at - (body.clientHeight - selected.offsetHeight) / 2;
  }
}
// A scrolling list should end partway through a tile so it plainly goes on:
// its height is cut through the last visible tile (between a third and two
// thirds down), by at most PEEK_MOST of the screen height; on a short
// screen it stays as is rather than show too little.
const PEEK_MOST = 0.1;
function peekPicker() {
  const body = els.pickerBody;
  body.style.maxHeight = '';
  if (!els.picker.open || body.scrollHeight <= body.clientHeight + 1) return;
  const scale = body.getBoundingClientRect().height / body.offsetHeight || 1;
  const top = body.getBoundingClientRect().top;
  const seen = body.clientHeight;
  const tiles = [...body.querySelectorAll('.pick')].map((el) => {
    const r = el.getBoundingClientRect();
    const y = (r.top - top) / scale + body.scrollTop;
    return { y, h: r.height / scale };
  });
  const cut = Math.max(-Infinity, ...tiles.filter((t) => t.y + t.h * 0.3 <= seen).map((t) => Math.min(seen, t.y + t.h * 0.7)));
  if (cut >= seen - 1 || cut < seen - window.innerHeight * PEEK_MOST) return;
  body.style.maxHeight = `${Math.round(cut)}px`;
}
function closePicker() {
  if (els.picker.close) els.picker.close(); else els.picker.removeAttribute('open');
}
// Root menus (chord, scale): each pitch with its names, the one a pick would
// write on top (following spelling rules and Flats), the other below (the
// Alternative root); a name the shown scale fixes, alone. fits(pc) marks
// roots whose chord fits the scale (no chord: roots in it). Ordered from C
// as named, so with a capo named from, the C played comes first.
const rootItems = (lines, fits = () => false) => [{ items: SHARP_NAMES.map((_, i) => {
  const pc = mod12(i + nameShift());
  const [first, second] = lines(pc);
  return { value: pc, label: noteText(first), sub: second ? noteText(second) : '', cls: [second ? 'two' : '', fits(pc) ? 'fits' : ''].join(' ').trim() };
}) }];
function rootLines(pc) {
  const [main, other] = rootNames(pc);
  return other && main.acc && state.flats ? [other, main] : [main, other];
}
function typedLines(pc, def, chord = false) {
  if (!def) return rootLines(pc);
  const used = (chord ? spellChord(pc, def) : spellScale(pc, def)).root;
  return [used, otherRoot(pc, used)];
}
// A root menu's label: the name used with its other name in brackets
// ("E♭ (D♯)"); no type yet: both ("C♯ / D♭"); fixed by the scale: alone.
function rootLabel(pc, used = null) {
  if (!used) return rootLines(pc).filter(Boolean).map(noteText).join(' / ');
  const other = otherRoot(pc, used);
  return other ? `${noteText(used)} (${noteText(other)})` : noteText(used);
}

function outsideScale(rootPc, def, sc) {
  if (!sc || sc.def.steps.length >= 12) return null;
  return chordTones(rootPc, def).filter((t) => !sc.set.has(t.pc));
}
const offKeyTest = (sc) => (sc && sc.def.steps.length < 12 ? (pc) => !sc.set.has(mod12(pc)) : () => false);
const fitsScale = (rootPc, def, sc) => { const out = outsideScale(rootPc, def, sc); return Boolean(out && !out.length); };
const fitsNote = (sc) => (sc && sc.def.steps.length < 12 ? `Every note is in ${scaleInText(sc)}` : '');
const rootNote = (sc) => (sc && sc.def.steps.length < 12 ? `In ${scaleInText(sc)}` : '');
const inScale = (pc, sc) => Boolean(sc && sc.def.steps.length < 12 && sc.set.has(pc));

let measureCtx = null;
// Words that may not fit: the first form that does (whole, then shorter:
// "Diminished 5th", "Dim. 5th"); if none, the shortest (in a smaller font
// down to min), cut with "…". Forms are kept in data-fits to refit when
// the room changes.
const textWidth = (el) => {   // the text's own width to a fraction of a pixel, not its box's
  const range = document.createRange();
  range.selectNodeContents(el);
  return range.getBoundingClientRect().width;
};
const textRoom = (el) => {
  const cs = getComputedStyle(el);
  return el.getBoundingClientRect().width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) -
    parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth);
};
function fitWords(el, forms = null, min = 0) {
  if (forms) el.dataset.fits = JSON.stringify(forms);
  if (min) el.dataset.fitMin = min;
  const all = forms || JSON.parse(el.dataset.fits || '[]');
  el.style.fontSize = '';
  for (const f of all) {
    el.textContent = f;
    if (textWidth(el) <= textRoom(el) + 0.01) return;   // not scrollWidth: whole pixels let a fractional overflow pass, then get cut
  }
  if (el.dataset.fitMin) fitText(el, Number(el.dataset.fitMin));
}
const refitWords = (root = document) => root.querySelectorAll('[data-fits]').forEach((el) => fitWords(el));
const fitsAttr = (forms) => `data-fits="${esc(JSON.stringify([...new Set(forms)]))}"`;
const SHORT_WORDS = [[/Half-diminished/g, 'Half-dim.'], [/Minor-major/g, 'Min-maj'], [/Diminished/g, 'Dim.'], [/Augmented/g, 'Aug.'],
  [/Dominant/g, 'Dom.'], [/Suspended/g, 'Sus.'], [/Perfect/g, 'Perf.'], [/Major/g, 'Maj.'], [/Minor/g, 'Min.']];
const shortWords = (text) => SHORT_WORDS.reduce((t, [re, to]) => t.replace(re, to), text);

// shrink a fixed-size box's text to fit one line; measured on a canvas so
// it works while hidden (a closed sheet on phones)
function fitText(el, min = 0) {
  el.style.fontSize = '';
  const cs = getComputedStyle(el);
  const room = parseFloat(cs.width) - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const size = parseFloat(cs.fontSize);
  if (!(room > 0)) return;
  measureCtx = measureCtx || document.createElement('canvas').getContext('2d');
  measureCtx.font = `${cs.fontWeight} ${size}px ${cs.fontFamily}`;
  const width = measureCtx.measureText(el.textContent).width;
  if (width > room) el.style.fontSize = `${Math.max(min, Math.floor((size * room) / width))}px`;
}

// The chord's name in its card: one line, shrinking down to SYMBOL_SPLIT of
// its size; beyond that, two lines broken before its brackets or bass, or
// after a comma, at whichever split lets it be largest (natural splits
// preferred when nearly as large: bass under the chord, then brackets).
// Two lines only when larger than one line would be.
const SYMBOL_SPLIT = 0.65;
// A long chord or scale name wraps between its parts, after a comma or
// before "with" ("A♭ dominant 7th, | suspended 4th"), and never inside a
// hyphenated word (half-whole, six-nine).
const wholeWords = (s) => esc(s).replace(/\S+-\S+/g, (w) => `<span class="np-item">${w}</span>`);
function titleHtml(text) {
  const [first, ...rest] = text.split(/(?<=, )|(?= with )/).map((s) => s.trim());
  return [wholeWords(first), ...rest.map((s) => `<span class="np-tail">${wholeWords(s)}</span>`)].join(' ');
}
function fitSymbol(el, text, slashBass) {
  const put = (html, fontSize = '', two = false) => { setHtml(el, html); el.classList.toggle('two', two); el.style.fontSize = fontSize; };
  el.classList.remove('two');
  el.style.fontSize = '';
  const cs = getComputedStyle(el);
  const room = parseFloat(cs.width) - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const high = parseFloat(cs.height);
  const size = parseFloat(cs.fontSize);
  if (!(room > 0)) { put(esc(text)); return; }
  measureCtx = measureCtx || document.createElement('canvas').getContext('2d');
  measureCtx.font = `${cs.fontWeight} ${size}px ${cs.fontFamily}`;
  const width = (t) => measureCtx.measureText(t).width;
  const one = Math.min(size, (size * room) / width(text));
  if (one >= size * SYMBOL_SPLIT) { put(esc(text), one < size ? `${Math.floor(one)}px` : ''); return; }
  const breaks = [];
  for (let i = 1; i < text.length; i++) {
    if (slashBass && i === text.lastIndexOf('/')) breaks.push([i, 1 / 0.85]);
    else if (text[i] === '(') breaks.push([i, 1 / 0.9]);
    else if (text[i - 1] === ',') breaks.push([i, 1]);
  }
  let best = null;
  for (const [i, natural] of breaks) {
    const lines = [text.slice(0, i), text.slice(i)];
    const wide = Math.max(...lines.map(width));
    const fit = Math.min(size * SYMBOL_SPLIT, (size * room) / wide, high / (2 * 1.1));
    if (!best || fit * natural > best.fit * best.natural) best = { lines, fit, natural };
  }
  if (!best || best.fit <= one) { put(esc(text), `${Math.floor(one)}px`); return; }
  // Broken by CSS (::after), not <br>, so it copies as one line; inside one
  // span, since the card is a grid and two children would copy as two lines.
  put(`<span class="np-lines">${best.lines.map((line) => `<span>${esc(line)}</span>`).join('')}</span>`, `${Math.floor(best.fit)}px`, true);
}

// A stepper's middle (or Name a chord's): the name pill beside two lines,
// its number ("Shape 1/4, fret 11") over its frets or meaning. The pill
// shrinks to 11px before being cut, keeping room for at least "1/4"
// (hidden on the smallest phones). The number uses the longest form that
// fits; the line under it shrinks to 12px, then is cut. Refitted when the
// room changes (setupInfoFit).
function fitInfo(info) {
  const pill = info.querySelector('.dock-symbol');
  const tab = info.querySelector('.dock-tab');
  if (!pill || !tab) return;
  const count = tab.querySelector('.dock-count[data-fits]');
  const main = tab.querySelector('.dock-main');
  pill.style.fontSize = '';
  tab.style.minWidth = '';
  if (main) main.style.fontSize = '';
  const forms = count ? JSON.parse(count.dataset.fits) : [];
  if (count) count.textContent = count.title = forms[0];
  if (!info.clientWidth) return;
  if (count) count.textContent = forms[forms.length - 1];
  const name = pill.querySelector('.tx');
  if (name && getComputedStyle(pill).display !== 'none') {
    const box = getComputedStyle(info);
    const ps = getComputedStyle(pill);
    const least = count ? Math.ceil(textWidth(count)) : 0;
    const room = info.clientWidth - parseFloat(box.paddingLeft) - parseFloat(box.paddingRight) - parseFloat(box.columnGap) -
      parseFloat(ps.paddingLeft) - parseFloat(ps.paddingRight) - least - 1;
    const size = parseFloat(ps.fontSize);
    const width = textWidth(name);
    if (width > room) pill.style.fontSize = `${Math.max(11, Math.floor((size * room) / width))}px`;
    tab.style.minWidth = `${least}px`;
  }
  if (count) fitWords(count);
  if (main) fitText(main, 12);
}
// room for a scrollbar under the note cards only when they scroll
function fitNotesRow() {
  const row = els.chordTones;
  row.classList.remove('fits');
  row.classList.toggle('fits', row.scrollWidth <= row.clientWidth);
}
const infoWidths = new WeakMap();
function setupInfoFit() {
  if (!window.ResizeObserver) return;
  const watch = new ResizeObserver((entries) => {
    for (const { target, contentRect } of entries) {
      // Skip height-only changes. Compare fractional widths: a fraction
      // narrower, a form that only just fitted would be cut.
      if (infoWidths.get(target) === contentRect.width) continue;
      infoWidths.set(target, contentRect.width);
      if (target === els.chordTones) fitNotesRow();
      else if (target === els.namer) fitNamer();
      else fitInfo(target);
    }
  });
  for (const info of [els.dockShape, els.quickGroupInfo, els.namerSymbol.parentElement, els.chordTones, els.namer]) watch.observe(info);
}
// Name a chord's bar shrinks in steps as room runs out. Wide: buttons
// icon-only (.tight), Cancel/Select narrower (.snug), then those two on
// their own row (.stacked). Phones: title "Name" (.short), then the
// pencil alone (.brief). Buttons never cover the title.
const NAMER_FITS = ['tight', 'snug', 'stacked'];
const NAMER_PHONE_FITS = ['short', 'brief'];
function fitNamer() {
  const bar = els.namer;
  bar.classList.remove(...NAMER_FITS, ...NAMER_PHONE_FITS);
  if (bar.hidden) return;
  const head = bar.querySelector('.namer-head');
  const title = head.querySelector('.namer-title');
  const tight = () => head.scrollWidth > head.clientWidth + 1 || title.scrollWidth > title.clientWidth + 1
    || title.getBoundingClientRect().right + 16 > els.namerMute.getBoundingClientRect().left;
  for (const fit of isWide() ? NAMER_FITS : NAMER_PHONE_FITS) {
    if (!tight()) break;
    bar.classList.add(fit);
  }
}

// Steppers: a chord's shapes or a scale's groups, one at a time, with
// arrows, a play button and one to show the panel. Phones: one in the dock
// (the groups when there is no chord). Wide: in the quick bar, one each.
const DOCK_LABELS = {
  chord: ['Previous shape', 'Next shape', 'Show the chord panel', 'Strum', 'Strum'],
  keys: ['Previous shape', 'Next shape', 'Show the chord panel', 'Play the chord', 'Play'],
  group: ['Previous group', 'Next group', 'Show the scale panel', 'Play the group', 'Play'],
};
function fillStepper(bar, mode, ch, sc) {
  const group = mode === 'group' ? ui.groups[ui.group] : null;
  bar.root.classList.toggle('groups', mode === 'group');
  const [prevLabel, nextLabel, openLabel, playLabel, playText] = DOCK_LABELS[mode === 'chord' && instrument().piano ? 'keys' : mode];
  bar.prev.setAttribute('aria-label', prevLabel);
  bar.next.setAttribute('aria-label', nextLabel);
  const infoLabel = mode === 'chord' && ch && !ch.shape ? `No playable shape, ${openLabel.toLowerCase()}` : openLabel;
  bar.play.setAttribute('aria-label', playLabel);
  bar.play.querySelector('.strum-label').textContent = playText;
  if (mode !== 'group') bar.play.querySelector('.ico').outerHTML = PLAY_ICON;
  if (group) {
    bar.prev.disabled = bar.next.disabled = ui.groups.length < 2;
    bar.play.disabled = false;
    bar.symbol.innerHTML = tx(sc.rootName);
    const n = `${ui.group + 1}/${ui.groups.length}`;
    bar.tab.innerHTML = `<span class="dock-count" ${fitsAttr([...(group.keys ? [] : [`Group ${n}, ${groupPlace(group, capo())}`]), `Group ${n}`, n])}></span>` +
      `<span class="dock-main dock-words">${esc(groupSpan(group, capo()))}</span>`;
  } else {
    const many = Boolean(ch && ch.shapes.length > 1);
    bar.prev.disabled = bar.next.disabled = !many;
    bar.play.disabled = !ch || !ch.shape;
    bar.symbol.innerHTML = ch ? tx(ch.symbol) : '';
    if (!ch) bar.tab.innerHTML = '<span class="dock-msg">No chord selected</span>';
    else if (!ch.shape) bar.tab.innerHTML = '<span class="dock-msg">No playable shape</span>';
    else {
      const n = `${ch.index + 1}/${ch.shapes.length}`;
      bar.tab.innerHTML = `<span class="dock-count" ${fitsAttr([`Shape ${n}, ${shapeWhere(ch.shape)}${ch.shape.drawn ? ', custom' : ''}`, `Shape ${n}, ${shapeWhere(ch.shape)}`, `Shape ${n}`, n])}></span>` +
        `<span class="dock-main${ch.shape.piano ? ' dock-words' : ''}">${esc(shapeShort(ch.shape))}</span>`;
    }
  }
  const keys = (mode === 'group') === keysOnGroups(ch);
  for (const [btn, key] of [[bar.prev, '←'], [bar.next, '→'], [bar.play, 'Space']]) btn.title = btn.getAttribute('aria-label') + (keys ? ` (${key})` : '');
  if (mode === 'group') showGroupPlay(bar);
  else showStrum(bar.play, playLabel, playText, `${bar.play.title}, ${HOLD_HINT}`);
  bar.info.title = infoLabel;
  bar.symbol.title = ch && mode === 'chord' ? ch.symbol : '';
  fitInfo(bar.info);
}
const dockStepper = () => ({ root: els.dockShapeBar, prev: els.dockPrev, next: els.dockNext, info: els.dockShape, play: els.dockStrum, symbol: els.dockSymbol, tab: els.dockTab });
const groupStepper = () => ({ root: els.quickGroupBar, prev: els.quickGroupPrev, next: els.quickGroupNext, info: els.quickGroupInfo, play: els.quickGroupPlay, symbol: els.quickGroupSymbol, tab: els.quickGroupTab });
function updateQuickBar() {
  els.quickBar.hidden = !isWide() || Boolean(naming) || (els.dockRecent.hidden && els.dockShapeBar.hidden && els.quickGroupBar.hidden);
}
function renderDock(ch, sc) {
  const group = sc ? ui.groups[ui.group] : null;
  if (isWide()) {
    ui.dockMode = 'chord';
    els.dockShapeBar.hidden = !ch;
    fillStepper(dockStepper(), 'chord', ch, sc);
    els.quickGroupBar.hidden = !group;
    if (group) fillStepper(groupStepper(), 'group', ch, sc);
  } else {
    const mode = group && (!ch || ui.focus === 'group') ? 'group' : 'chord';
    ui.dockMode = mode;
    els.dockShapeBar.hidden = !ch && !group;
    fillStepper(dockStepper(), mode, ch, sc);
    els.quickGroupBar.hidden = true;
  }
  updateQuickBar();
  els.namer.hidden = !naming;
  if (naming) renderNamer();
  els.instrumentPicker.disabled = Boolean(naming);

  els.tabChordValue.textContent = ch ? ch.symbol : 'None';
  els.tabScaleValue.textContent = sc ? `${sc.rootName} ${sc.def.short}` : 'None';
  fitText(els.tabChordValue, 10);
  fitText(els.tabScaleValue, 10);
  const tuning = instrument().tuning;
  const piano = Boolean(instrument().piano);
  els.tabNeckValue.textContent = piano ? `${instrument().keys} keys` : capo() ? `Capo ${capo()}` : tuningName(instrument()) ? tuning.short || tuning.name : 'Standard';

  const open = !isWide() && ui.tab !== null;
  for (const tab of els.tabs) tab.setAttribute('aria-pressed', String(open && tab.dataset.tab === ui.tab));
  for (const panel of els.sheetPanels) panel.classList.toggle('active', panel.dataset.tab === ui.tab);
  els.sheet.classList.toggle('open', open);
  document.body.classList.toggle('sheet-open', open);
  els.sheet.setAttribute('aria-hidden', String(!isWide() && !open));
  watchClose('sheet', open, () => openTab(null));
  watchClose('namer', Boolean(naming), () => closeNamer(false));
}
// Android Back (a close request, like Esc) closes the sheet or leaves Name
// a chord instead of leaving the page; dialogs already handle it. One
// CloseWatcher each while open (if supported); the last opened closes
// first. The keydown handler cancels Esc (preventDefault), so Esc does
// not close twice.
const closeWatchers = {};
function watchClose(key, open, close) {
  if (typeof CloseWatcher !== 'function') return;
  const w = closeWatchers[key];
  if (open && !w) {
    try {
      const watcher = new CloseWatcher();
      watcher.onclose = () => {
        if (closeWatchers[key] !== watcher) return;
        delete closeWatchers[key];
        close();
      };
      closeWatchers[key] = watcher;
    } catch { }
  } else if (!open && w) {
    delete closeWatchers[key];
    w.destroy();
  }
}

// phones: drag the sheet down by its handle or title to close; a short drag springs back, a tap closes
function setupSheetDrag() {
  let startY = null;
  let dy = 0;
  let t0 = 0;
  let dragged = false;
  const begin = (e) => {
    if (isWide() || !els.sheet.classList.contains('open')) return;
    dragged = false;
    if (e.target.closest('.panel-head button, .panel-head .status')) return;
    if (e.currentTarget !== els.sheetClose && els.sheetBody.scrollTop > 0) return;
    startY = e.clientY; dy = 0; t0 = performance.now(); dragged = false;
    els.sheet.style.transition = 'none';
  };
  const move = (e) => {
    if (startY === null) return;
    dy = Math.max(0, e.clientY - startY);
    if (dy > 4) dragged = true;
    els.sheet.style.transform = `translateY(${dy}px)`;
  };
  const end = () => {
    if (startY === null) return;
    const fast = dy / Math.max(1, performance.now() - t0) > 0.6;
    startY = null;
    els.sheet.style.transition = '';
    els.sheet.style.transform = '';
    if (dy > 80 || (fast && dy > 24)) openTab(null);
  };
  const handles = [els.sheetClose, ...els.sheet.querySelectorAll('.panel-head')];
  for (const h of handles) h.addEventListener('pointerdown', begin);
  // while dragging, the finger only moves the sheet (cancel the first move, as setupDockTouch does)
  for (const h of handles) h.addEventListener('touchmove', (e) => { if (startY !== null && e.cancelable) e.preventDefault(); }, { passive: false });
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
  els.sheetClose.addEventListener('click', () => {
    if (dragged) { dragged = false; return; }
    openTab(null);
  });
  for (const head of els.sheet.querySelectorAll('.panel-head')) {
    head.addEventListener('click', (e) => {
      if (isWide() || ui.tab === null || e.target.closest('button, .status')) return;
      if (dragged) { dragged = false; return; }
      openTab(null);
    });
  }
}

// Phones: a swipe on the dock never scrolls the page under it; only
// something in the dock that can scroll that way does, while it has room.
// The first touchmove is cancelled so the browser never starts a scroll
// (touch-action: none would still start an invisible glide that eats the
// next tap). The element under the finger's point and the touch target must
// share a scroller (near an edge they can differ), else the page scrolls.
function setupDockTouch() {
  const dock = document.getElementById('dock');
  let x0 = 0;
  let y0 = 0;
  let under = null;
  const scroller = (el, sideways) => {
    for (; el && el !== dock.parentElement; el = el.parentElement) {
      const style = getComputedStyle(el);
      const overflow = sideways ? style.overflowX : style.overflowY;
      const room = sideways ? el.scrollWidth > el.clientWidth : el.scrollHeight > el.clientHeight;
      if (room && (overflow === 'auto' || overflow === 'scroll')) return el;
    }
    return null;
  };
  const hasRoom = (el, sideways, d) => {
    const at = sideways ? el.scrollLeft : el.scrollTop;
    const end = sideways ? el.scrollWidth - el.clientWidth : el.scrollHeight - el.clientHeight;
    const pos = Math.abs(at);   // right to left: scrollLeft is negative
    return d < 0 ? pos < end - 1 : pos > 1;
  };
  dock.addEventListener('touchstart', (e) => {
    x0 = e.touches[0].clientX;
    y0 = e.touches[0].clientY;
    under = document.elementFromPoint(x0, y0);
  }, { passive: true });
  dock.addEventListener('touchmove', (e) => {
    if (!e.cancelable || isWide()) return;
    const t = e.touches[0];
    const dx = t.clientX - x0;
    const dy = t.clientY - y0;
    const sideways = Math.abs(dx) > Math.abs(dy);
    const el = scroller(e.target, sideways);
    const ok = el && dock.contains(under) && scroller(under, sideways) === el && hasRoom(el, sideways, sideways ? dx : dy);
    if (e.touches.length > 1 || !ok) e.preventDefault();
  }, { passive: false });
}

// A stepper's middle button: its panel's hero card (the chord's or scale's
// name) centred in the room there is: the sheet opens on phones, the page
// scrolls (panel unfolded) on wide screens. No card: the panel's top.
function showPanel(tab) {
  const panel = tab === 'chord' ? els.panelChord : els.panelScale;
  const hero = () => {
    const head = panel.querySelector('.np-head');
    return head && head.getClientRects().length ? head : null;
  };
  if (!isWide()) {
    openTab(tab);
    const card = ui.tab === tab && hero();
    if (card) {
      const [at, room] = [card.getBoundingClientRect(), els.sheetBody.getBoundingClientRect()];
      els.sheetBody.scrollTop += at.top + at.height / 2 - (room.top + room.height / 2);
    }
    return;
  }
  // the panel's subject takes the keys and the neck's focus, as its stepper's arrows do
  if (tab === 'chord') ui.reveal = true;
  else ui.revealGroup = true;
  state.folded[tab] = false;
  render();
  const card = hero();
  if (card) card.scrollIntoView({ block: 'center', behavior: glide() });
  else panel.scrollIntoView({ block: 'start', behavior: glide() });
}
function openTab(tab) {
  const wasOpen = ui.tab !== null;
  ui.tab = ui.tab === tab ? null : tab;
  if (ui.tab === 'chord') ui.focus = 'chord';
  else if (ui.tab === 'scale') ui.focus = 'group';
  const ch = currentChord();
  renderDock(ch, currentScale());
  if (ui.tab) {
    els.sheetBody.scrollTop = 0;
    refitWords(els.sheet);
    if (ui.tab === 'scale') requestAnimationFrame(() => keepChipVisible(els.groupList));
    // once the sheet has slid up (its animation, if any), keep the focus visible above it
    const sliding = els.sheet.getAnimations ? els.sheet.getAnimations() : [];
    Promise.all(sliding.map((a) => a.finished)).then(() => { if (ui.tab) revealFocus(); }, () => {});
  } else if (wasOpen) {
    revealFocus();
  }
}

// Wide screens: chord and scale panels can fold (state.folded); folded,
// the title says what it shows ("Chord C/E"). Never folded on phones.
function renderFolds(ch, sc) {
  const wide = isWide();
  for (const [key, panel, value] of [['chord', els.panelChord, ch ? ch.symbol : 'None'],
    ['scale', els.panelScale, sc ? `${sc.rootName} ${scaleTitle(sc.def)}` : 'None']]) {
    const folded = wide && state.folded[key];
    const unfolding = folded !== panel.classList.contains('folded') && !folded;
    panel.classList.toggle('folded', folded);
    if (unfolding) keepChipVisible(key === 'chord' ? els.shapeList : els.groupList);
    const btn = panel.querySelector('.panel-fold');
    btn.setAttribute('aria-expanded', String(!folded));
    btn.setAttribute('aria-label', `${folded ? 'Unfold' : 'Fold'} the ${key} panel`);
    btn.title = folded ? `Show the ${key} panel` : `Fold the ${key} panel to its title`;
    const v = panel.querySelector('.fold-value');
    v.hidden = !folded;
    v.innerHTML = folded ? tx(value) : '';
  }
  fitPanelHeads();
}
// Wide screens: a panel's title row on one line when it fits, else the
// panel's button (Name a chord, Groups) stays on the title line and the
// switches go under it; the title is cut with "…" if still too long.
const PANEL_TOOLS = { chord: 'namerOpen', scale: 'tglScaleGroups' };
function fitPanelHeads() {
  for (const [key, panel] of [['chord', els.panelChord], ['scale', els.panelScale]]) {
    const head = panel.querySelector('.panel-head'), title = head.querySelector('.theory-title');
    const tool = els[PANEL_TOOLS[key]];
    title.style.maxWidth = '';
    if (!isWide() || !head.getClientRects().length) { head.classList.remove('two'); continue; }
    const gap = parseFloat(getComputedStyle(head).columnGap) || 0;
    const shown = [title, head.querySelector('.status'), ...head.querySelectorAll('.switch-row > *')].filter((el) => el && el.getClientRects().length);
    const widths = new Map(shown.map((el) => [el, el.getBoundingClientRect().width]));
    const sum = (list) => list.reduce((s, el) => s + widths.get(el), 0) + gap * Math.max(0, list.length - 1);
    const room = head.clientWidth;
    const two = sum(shown) > room && shown.includes(tool) && shown.length > 3;
    head.classList.toggle('two', two);
    if (!two) continue;
    const top = shown.filter((el) => el === title || el.classList.contains('status') || el === tool);
    const over = sum(top) + HEAD_SPLIT - room;
    if (over > 0) title.style.maxWidth = `${Math.max(HEAD_LEAST, widths.get(title) - over)}px`;
  }
}
// the arrow or title toggles folding; a folded panel also unfolds on a click anywhere but its controls
function setupFolds() {
  for (const [key, panel] of [['chord', els.panelChord], ['scale', els.panelScale]]) {
    panel.addEventListener('click', (e) => {
      if (!isWide()) return;
      const title = e.target.closest('.theory-title');
      if (state.folded[key] ? title || !e.target.closest('button, a, input, select, label') : title) {
        state.folded[key] = !state.folded[key];
        render();
      }
    });
  }
}

function renderHeader() {
  const inst = instrument();
  document.body.classList.toggle('piano', Boolean(inst.piano));
  els.neck.closest('.neck-panel').setAttribute('aria-label', inst.piano ? inst.name : 'Fretboard');
  els.neck.setAttribute('aria-label', inst.piano ? 'Keyboard notes' : 'Fretboard notes');
  const tuned = tuningName(inst);
  // the reference pitch, when not 440, muted like the tuning and after it, so it is not forgotten
  const pitch = pitchA === PITCH_USUAL ? '' : `A = ${pitchA}`;
  const more = (tuned ? `<span class="inst-tname">${esc(tuned)}</span>` : '') + (pitch ? `<span class="inst-pitch">${pitch}</span>` : '');
  els.instrumentPicker.innerHTML = `<span class="inst-label"><span class="inst-name">${esc(inst.name)}</span>` +
    (more ? ` <span class="inst-tuning">${more}</span>` : '') + '</span>';
  els.instrumentPicker.setAttribute('aria-label', `Instrument: ${[inst.name, tuned, pitch && refText()].filter(Boolean).join(', ')}`);
  stackInstLabel();
  const c = capo();
  const tuningLabel = tuned || 'Standard tuning';
  const shown = els.settings.parentElement === els.settingsWideSlot ? clipText(tuningLabel, TUNING_CHARS) : tuningLabel;
  els.tuningSelect.textContent = shown;
  els.tuningSelect.setAttribute('aria-label', `Tuning: ${shown}`);
  els.tuningSelect.title = shown !== tuningLabel ? tuningLabel : 'How the strings are tuned';
  els.tuningSelect.classList.toggle('on', Boolean(tuned));
  els.capoSelect.textContent = c ? `Capo ${c}` : 'No capo';
  els.capoSelect.setAttribute('aria-label', `Capo position: ${els.capoSelect.textContent}`);
  els.capoSelect.classList.toggle('on', c > 0);
  for (const [id, key] of TOGGLES) {
    els[id].setAttribute('aria-pressed', String(state[key]));
  }
  const sw = els.pickerTools.querySelector('#tglNameFromCapo');
  if (sw) sw.setAttribute('aria-pressed', String(state.nameFromCapo));
  fitNeckHead();
}

// Phones: a tuning with no room beside the instrument's name goes under it,
// the button as wide as the longer of the two (wrapped text would keep
// the full width).
function stackInstLabel() {
  const label = els.instrumentPicker.querySelector('.inst-label');
  const tuning = label && label.querySelector('.inst-tuning');
  if (!label) return;
  label.classList.remove('stacked');
  if (!tuning || els.instrumentPicker.parentElement !== els.instNarrowSlot) return;
  const under = (a, b) => { const [x, y] = [a, b].map((el) => el.getBoundingClientRect()); return x.top + x.height / 2 - (y.top + y.height / 2) > y.height / 2; };
  tuning.classList.remove('split');
  if (under(tuning, label.querySelector('.inst-name'))) label.classList.add('stacked');
  const [tname, pitch] = [tuning.querySelector('.inst-tname'), tuning.querySelector('.inst-pitch')];
  if (label.classList.contains('stacked') && tname && pitch && under(pitch, tname)) tuning.classList.add('split');
}
const tuningName = (inst) => (inst.tuning && inst.tuning.id !== 'standard' ? inst.tuning.name : '');
// Open string names, low to high: "D A D G B E"; a banjo drone in lower
// case ("g D G B D"). A string an octave off standard shows its octave
// ("G3 C E A" low-G ukulele); likewise against `other` when two tunings
// are compared ("F2 A D G B E → F3 A D G B E").
function tuningNotes(strings, flats = false, instId = null, other = null) {
  const inst = instId && findInstrument(instId);
  const standard = inst && !inst.piano && inst.strings.length === strings.length ? inst.strings : null;
  const octave = (to, m, s) => to && to.length === strings.length && m !== to[s] && mod12(m) === mod12(to[s]);
  return strings.map((m, s) => {
    const n = plainNote(m, flats);
    const moved = octave(standard, m, s) || octave(other, m, s);
    return stringNote(inst, s, moved ? pitchText(m, n) : noteText(n));
  }).join(' ');
}
const stringNote = (inst, s, name) => (inst && startFret(inst, s) ? name.charAt(0).toLowerCase() + name.slice(1) : name);

const MUTE_BADGE = '×';
const MUTE_ICON = '<svg class="ico mute-ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" ' +
  'stroke-width="3" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';

// Scale groups, as players learn them (pentatonic boxes, CAGED positions):
// the scale under the hand in one place, each group an unbroken run from
// its lowest note to its highest, each note once, 2 or 3 notes per string
// (2 for pentatonics), no string over 4 frets, the group 5 frets wide (6
// when the scale allows no less). Neighbours share less than 3/4 of their
// notes and together cover the neck. Mandolin-family frets are shorter, so
// the hand reaches further (REACH). Only complete groups are returned (every
// string, every note playable). The banjo drone is left out.
// Returns [{ id, bars: [{ s, a, b (notes' frets), da, db (outline's) }] }].
const groupsCache = { key: null, groups: [] };
function scaleGroups(inst, sc, capo) {
  const L = sc.def.steps.length;
  if (L >= 12) return [];
  const key = [inst.id, inst.strings, inst.frets, inst.fifths, sc.def.id, sc.root, capo].join('|');
  if (groupsCache.key === key) return groupsCache.groups;
  const long = inst.strings.map((m, s) => s).filter((s) => !startFret(inst, s));
  // A re-entrant string (ukulele high G) is grouped an octave lower, so
  // groups follow the neck instead of jumping across it.
  const pitches = long.map((s) => inst.strings[s]);
  for (let i = pitches.length - 2; i >= 0; i--) while (pitches[i] >= pitches[i + 1]) pitches[i] -= 12;
  const order = pitches.map((m, i) => ({ m, s: long[i] }));
  let groups = handGroups(inst, sc, capo, order, inst.fifths ? REACH.short : REACH.long);
  // If over a fifth of the scale's notes fall in no group (whole-tone,
  // drop/open tunings), retry with a longer reach (REACH.loose) and keep its
  // groups if they cover more than one more note.
  if (!inst.fifths) {
    const missed = (found) => {
      const held = new Set();
      for (const g of found) for (let q = 0; q < order.length; q++) for (let f = g.A[q]; f <= g.B[q]; f++) held.add(`${q}:${f}`);
      let all = 0;
      let out = 0;
      order.forEach(({ m }, q) => {
        for (let f = capo; f <= inst.frets; f++) if (sc.set.has(mod12(m + f))) { all++; if (!held.has(`${q}:${f}`)) out++; }
      });
      return { all, out };
    };
    const now = missed(groups);
    if (now.out > LOOSE_AFTER * now.all) {
      const loose = handGroups(inst, sc, capo, order, REACH.loose);
      if (now.out - missed(loose).out > 1) groups = loose;
    }
  }
  groups = groups.map((g, id) => ({ id, bars: order.map(({ s }, q) => ({ s, a: g.A[q], b: g.B[q], da: g.DA[q], db: g.DB[q] })) }));
  groupsCache.key = key;
  groupsCache.groups = groups;
  return groups;
}

const scaleRank = (sc, midi) => {
  const L = sc.def.steps.length;
  const rel = midi - sc.root;
  const d = sc.def.steps.indexOf(mod12(rel));
  return d < 0 ? null : Math.floor(rel / 12) * L + d;
};
const rankSemis = (sc, r) => {
  const L = sc.def.steps.length;
  return 12 * Math.floor(r / L) + sc.def.steps[((r % L) + L) % L];
};

// Reach in frets from first note to last: per string (run) and per group.
// Long frets: run 4, group 5 (6 with a stretch). Short frets (mandolin
// family): 7, stretch 8. `loose`: long frets with a 5-fret run, when the
// normal reach misses over LOOSE_AFTER of the notes.
const REACH = { long: { run: 3, group: 4 }, loose: { run: 4, group: 4 }, short: { run: 6, group: 6 } };
const LOOSE_AFTER = 0.2;
// cost of a note left out of every group: more than a stretch, so a playable group there is shown
const MISS_COST = 4;
// cost per string that shares no fret with the next: compact groups first
const FOLD_COST = 1.5;
const fewer = (x, y) => {
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i];
  return false;
};
// Enumerate every playable group from each note of the lowest string
// (every split of the run across strings within reach); a string sharing no
// fret with the previous gets its outline stretched to meet it (bridge).
// Then pick the groups to show by dynamic programming from the nut up, each
// starting higher than the last, sharing under 3/4 of its notes. Costs, most
// important first:
// - missed notes (MISS_COST), over-wide groups (2 × cube of the excess),
//   folds (FOLD_COST), notes passed over (2 each), width over the tightest
//   group on the same note (0.75/fret), neighbours sharing no note on a
//   string (0.3/string)
// - neighbours sharing no note on a string
// - fewest groups
// - most compact groups
function handGroups(inst, sc, capo, order, reach) {
  const n = order.length;
  const N = inst.frets;
  const lo = [];
  const hi = [];
  for (const { m } of order) {
    let a = Infinity;
    let b = -Infinity;
    for (let f = capo; f <= N; f++) {
      const r = scaleRank(sc, m + f);
      if (r !== null) { a = Math.min(a, r); b = Math.max(b, r); }
    }
    lo.push(a);
    hi.push(b);
  }
  if (lo.some((a, q) => a > hi[q])) return [];
  const fret = (q, r) => rankSemis(sc, r) + sc.root - order[q].m;
  const fret1 = (f) => Math.max(f, capo + 1);
  // notes passed over: on a string, a scale note within the group's frets
  // but outside its notes, lower or higher than all of them
  const passedOver = (A, B, low, high, first, last) => {
    let passed = 0;
    for (let q = 0; q < n; q++) {
      for (let f = low; f <= high; f++) {
        if (f >= A[q] && f <= B[q]) continue;
        const k = scaleRank(sc, order[q].m + f);
        if (k !== null && (k < first || k > last)) passed++;
      }
    }
    return passed;
  };
  // Outlines of two adjacent strings in a group, made to share a fret where
  // their notes do not (the second's stretched toward the first, else the
  // reverse), within reach.run and not around an unplayed scale note (it
  // would look played). null if impossible. Returns [pa, pb, a, b, stretched].
  const bare = (q, x, y) => { for (let f = x; f <= y; f++) if (scaleRank(sc, order[q].m + f) !== null) return false; return true; };
  const bridge = (q, pa, pb, a, b) => {
    if (b >= pa && a <= pb) return [pa, pb, a, b, 0];
    const fits = (x, y) => y - fret1(x) <= reach.run;
    if (b < pa) {
      if (fits(a, pa) && bare(q, b + 1, pa)) return [pa, pb, a, pa, 1];
      if (fits(b, pb) && bare(q - 1, b, pa - 1)) return [b, pb, a, b, 1];
    } else {
      if (fits(pb, b) && bare(q, pb, a - 1)) return [pa, pb, pb, b, 1];
      if (fits(pa, a) && bare(q - 1, pb + 1, a)) return [pa, a, a, b, 1];
    }
    return null;
  };
  const groupCost = (span, passed) => 2 * Math.max(0, span - reach.group) ** 3 + 2 * passed;

  const solve = (minLen, stretch) => {
    const cands = [];
    const S = new Array(n);
    const A = new Array(n);
    const B = new Array(n);
    const DA = new Array(n);
    const DB = new Array(n);
    // runs on string q from rank r; low/high: frets so far (fretted only); folds: strings sharing no fret with the previous
    const walk = (q, r, low, high, folds) => {
      if (q === n) {
        const E = S.map((x, i) => (i + 1 < n ? S[i + 1] : r) - 1);
        const span = high - low;
        const cost = groupCost(span, passedOver(A, B, low, high, S[0], E[n - 1])) + FOLD_COST * folds;
        cands.push({ S: S.slice(), E, A: A.slice(), B: B.slice(), DA: DA.slice(), DB: DB.slice(), cost, span, low });
        return;
      }
      if (r < lo[q] || r > hi[q]) return;
      const a = fret(q, r);
      for (let len = minLen; r + len - 1 <= hi[q]; len++) {
        if (len - (a <= capo ? 1 : 0) > MAX_FINGERS) break;
        const b = fret(q, r + len - 1);
        const from = fret1(a);
        if (b - from > reach.run) break;
        const l2 = Math.min(low, from);
        const h2 = Math.max(high, b);
        if (h2 - l2 > stretch) { if (b > high) break; continue; }
        const was = q ? [DA[q - 1], DB[q - 1]] : null;
        const join = q ? bridge(q, DA[q - 1], DB[q - 1], a, b) : [0, 0, a, b, 0];
        if (!join) continue;
        S[q] = r;
        A[q] = a;
        B[q] = b;
        if (q) [DA[q - 1], DB[q - 1]] = [join[0], join[1]];
        [DA[q], DB[q]] = [join[2], join[3]];
        walk(q + 1, r + len, l2, h2, folds + join[4]);
        if (q) [DA[q - 1], DB[q - 1]] = was;
      }
    };
    for (let r = lo[0]; r <= hi[0]; r++) walk(0, r, Infinity, -Infinity, 0);
    // The open position as players know it: every scale note from the nut (or
    // capo) to fret 4 on every string, open strings included. No note is
    // played twice: where two strings are a third apart (guitar G and B), the
    // shared note is kept on one string, preferably the one that still has two
    // notes without it, keeping open strings.
    const box = { S: [], E: [], A: [], B: [], DA: [], DB: [] };
    let boxFolds = 0;
    let ok = true;
    const notes = order.map(({ m }) => {
      const out = [];
      for (let f = capo; f <= Math.min(capo + 4, N); f++) {
        const r = scaleRank(sc, m + f);
        if (r !== null) out.push({ r, f });
      }
      return out;
    });
    const trimmed = notes.map(() => false);
    for (let q = 1; q < n; q++) {
      const below = notes[q - 1];
      const here = notes[q];
      while (below.length && here.length && here[0].r <= below[below.length - 1].r) {
        const spare = (list) => list.length - 1 >= minLen;
        const open = (note) => note.f <= capo;
        const offBelow = spare(below) !== spare(here) ? spare(below)
          : open(below[below.length - 1]) === open(here[0]) || open(here[0]);
        if (offBelow) { below.pop(); trimmed[q - 1] = true; } else { here.shift(); trimmed[q] = true; }
      }
    }
    for (let q = 0; q < n && ok; q++) {
      const ranks = notes[q].map((x) => x.r);
      const frets = notes[q].map((x) => x.f);
      ok = ranks.length >= (trimmed[q] ? 1 : minLen) && ranks.length > 0;
      if (!ok) break;
      if (q && ranks[0] > box.E[q - 1] + 1) ok = false;
      const [a, b] = [frets[0], frets[frets.length - 1]];
      const join = q ? bridge(q, box.DA[q - 1], box.DB[q - 1], a, b) : [0, 0, a, b, 0];
      if (!join) { ok = false; break; }
      if (q) [box.DA[q - 1], box.DB[q - 1]] = [join[0], join[1]];
      boxFolds += join[4];
      box.S.push(ranks[0]);
      box.E.push(ranks[ranks.length - 1]);
      box.A.push(a);
      box.B.push(b);
      box.DA.push(join[2]);
      box.DB.push(join[3]);
    }
    if (ok) {
      const low = Math.min(...box.A.map(fret1));
      const high = Math.max(...box.B);
      const span = high - low;
      if (span <= stretch) cands.push({ ...box, cost: groupCost(span, 0) + FOLD_COST * boxFolds, span, low });
    }
    if (!cands.length) return [];
    for (const g of cands) g.size = g.S.reduce((k, x, q) => k + g.E[q] - x + 1, 0);
    cands.sort((g, h) => g.S[0] - h.S[0] || g.low - h.low);
    // cost of a group wider than the tightest one on the same note: 0.75 per extra fret
    const tightest = new Map();
    for (const g of cands) tightest.set(g.S[0], Math.min(tightest.get(g.S[0]) ?? Infinity, g.span));
    for (const g of cands) g.cost += 0.75 * (g.span - tightest.get(g.S[0]));

    // dynamic programming over groups in order of first note: the best way to reach each from the nut
    const left = (g, ends) => {
      let k = 0;
      for (let q = 0; q < n; q++) for (let r = ends[q] + 1; r < g.S[q]; r++) k += MISS_COST;
      return k;
    };
    const best = cands.map((g) => ({ cost: [left(g, lo.map((a) => a - 1)) + g.cost, 0, 1, g.span], prev: -1 }));
    const back = 2 * (reach.run + 2);
    let from = 0;
    for (let j = 0; j < cands.length; j++) {
      const g = cands[j];
      while (cands[from].S[0] < g.S[0] - back) from++;
      for (let i = from; i < j; i++) {
        const p = cands[i];
        // g starts on a higher fret, goes no lower on any string, and shares under 3/4 of its notes with p
        let up = g.low > p.low;
        let apart = 0;
        let shared = 0;
        for (let q = 0; q < n && up; q++) {
          up = g.S[q] >= p.S[q] && g.E[q] >= p.E[q];
          if (g.S[q] > p.E[q]) apart++;
          shared += Math.max(0, Math.min(g.E[q], p.E[q]) - Math.max(g.S[q], p.S[q]) + 1);
        }
        if (!up || shared >= 0.75 * Math.min(g.size, p.size)) continue;
        const c = best[i].cost;
        const cost = [c[0] + left(g, p.E) + g.cost + 0.3 * apart, c[1] + apart, c[2] + 1, c[3] + g.span];
        if (fewer(cost, best[j].cost)) best[j] = { cost, prev: i };
      }
    }
    let last = -1;
    let lastCost = null;
    cands.forEach((g, j) => {
      const c = best[j].cost;
      const top = { S: hi.map((b) => b + 1) };
      const cost = [c[0] + left(top, g.E), ...c.slice(1)];
      if (!lastCost || fewer(cost, lastCost)) { lastCost = cost; last = j; }
    });
    const out = [];
    for (let j = last; j >= 0; j = best[j].prev) out.unshift(cands[j]);
    return out;
  };

  const L = sc.def.steps.length;
  let minLen = 2;
  for (let i = 0; i < L; i++) if (rankSemis(sc, i + 1) - rankSemis(sc, i) > reach.run) minLen = 1;
  // some scales and tunings leave no straight run within a stretch over most
  // of the neck (whole-tone on guitar, open C): allow single notes per string
  // if groups then cover more
  const all = lo.reduce((k, a, q) => k + hi[q] - a + 1, 0);
  const covered = (groups) => {
    const notes = new Set();
    for (const g of groups) for (let q = 0; q < n; q++) for (let r = g.S[q]; r <= g.E[q]; r++) notes.add(`${q}:${r}`);
    return notes.size;
  };
  let groups = [];
  let most = -1;
  for (const [len, stretch] of [[minLen, reach.group + 1], [1, reach.group + 1]]) {
    const found = solve(len, stretch);
    const k = covered(found);
    if (k > most) { groups = found; most = k; }
    if (most >= 0.6 * all) break;
  }
  return groups;
}

function renderNeck(ch, sc) {
  const inst = instrument();
  if (inst.piano) { renderPiano(ch, sc); return; }
  els.neck.className = 'neck';
  els.neck.setAttribute('aria-label', 'Fretboard notes');
  const n = inst.strings.length;
  const N = inst.frets;
  const c = capo();
  const offKey = offKeyTest(sc);
  // Phones: vertical neck; row 1 string numbers, then the open strings, then
  // one row per fret; lowest string on the left. Wide: horizontal neck; row 1
  // fret numbers, then one row per string, highest on top (as in tab).
  const vertical = !isWide();
  // the capo covers every string that starts at the nut (not the banjo
  // drone); nut(s): where string s starts ringing
  const short = inst.strings.filter((m, s) => startFret(inst, s)).length;
  const nut = (s) => startFret(inst, s) + c;
  let cellAt, rulerAt, labelAt, capoAt;
  if (vertical) {
    els.neck.style.gridTemplateColumns = `var(--label-w) repeat(${n}, minmax(0, 1fr))`;
    els.neck.closest('.neck-panel').style.setProperty('--strings', n);
    cellAt = (s, f) => `grid-row:${f + 2};grid-column:${s + 2}`;
    rulerAt = (f) => `grid-row:${f + 2};grid-column:1`;
    labelAt = (s) => `grid-row:1;grid-column:${s + 2}`;
    capoAt = `grid-row:${c + 2};grid-column:${short + 2} / span ${n - short}`;
  } else {
    els.neck.style.gridTemplateColumns = `var(--label-w) var(--open-w) repeat(${N}, minmax(var(--cell-min, var(--cell-w)), 1fr))`;
    cellAt = (s, f) => `grid-row:${n - s + 1};grid-column:${f + 2}`;
    rulerAt = (f) => `grid-row:1;grid-column:${f + 2}`;
    labelAt = (s) => `grid-row:${n - s + 1};grid-column:1`;
    capoAt = `grid-row:2 / span ${n - short};grid-column:${c + 2}`;
  }
  els.neck.style.gridTemplateRows = vertical ? 'var(--ruler-row) calc(var(--row-h) + 3px)' : 'var(--ruler-row)';
  els.neck.style.gridAutoRows = 'var(--row-h)';
  els.neck.style.setProperty('--strings', n);
  els.neck.classList.toggle('vertical', vertical);
  els.neck.classList.toggle('horizontal', !vertical);
  els.neck.classList.toggle('octaves', state.octaves);
  els.neck.parentElement.classList.toggle('lefty', state.leftHanded);

  const shapeAt = new Map();
  if (ch && ch.shape) {
    const pitches = ch.shape.frets.map((f, s) => (f >= 0 ? shapePitch(inst, s, f) + c : Infinity));
    const low = Math.min(...pitches);
    ch.shape.frets.forEach((f, s) => {
      if (f >= 0) shapeAt.set(`${s}:${shapeNeckFret(inst, s, f, c)}`, shapeDegree(ch, pitches[s], low));
    });
  }
  const ghosts = ch && !ch.naming && (state.allTones || !ch.shape);
  // Notes outside the key: as the key (scale, else chord) leans; with neither,
  // flats if the setting or the tuning (E♭ standard) asks for them.
  const keyFlats = sc ? sc.spell.flats : ch && ch.spell.flats !== undefined ? ch.spell.flats : state.flats || Boolean(inst.tuning && inst.tuning.flats);
  // behind a capo named from: named as they sound (nothing there is played
  // above the capo), leaning as the sounding key does
  const shift = nameShift();
  const soundFlats = !shift ? keyFlats : atShift(0, () => (sc ? scaleSpelling(sc.root, sc.def).flats
    : state.chord.on && !naming ? chordSpelling(state.chord.root, findChord(state.chord.type), letterOf(state.chord)).flats : keyFlats));
  const onlyScale = Boolean(sc && state.scaleOnly);
  const groups = sc && state.scaleGroups ? scaleGroups(inst, sc, c) : [];
  // Another instrument (or the capo removed, see its picker): back to the
  // first group; anything else keeps the group at the picked place (pickGroup).
  if (ui.groupInst !== state.instrument) {
    ui.groupInst = state.instrument;
    ui.groupAt = null;
  }
  ui.groups = groups;
  ui.group = pickGroup(groups);
  const grouped = new Set();
  for (const { s, a, b } of groups[ui.group] ? groups[ui.group].bars : []) for (let f = a; f <= b; f++) grouped.add(`${s}:${f}`);

  // One octave number per shaded band, on its first playable cell (lowest
  // listed string, lowest fret not behind the capo): the band's bottom-left
  // on a horizontal neck, top-left on a vertical one. An octave can form two
  // bands (ukulele high G, banjo drone): each gets a number. C4 = middle C.
  const octaveOf = (s, f) => Math.floor((fretPitch(inst, s, f) - (f < nut(s) ? 0 : shift)) / 12) - 1;
  const octaveLabels = new Set();
  if (state.octaves) {
    // scanning string by string, fret by fret, the first cell of a band starts
    // it: flood-fill the band (same octave, adjacent along or across strings)
    const seen = new Set();
    const onNeck = (s, f) => s >= 0 && s < n && f >= startFret(inst, s) && f <= N;
    const before = (x, y) => x[0] - y[0] || x[1] - y[1];
    inst.strings.forEach((open, s) => {
      for (let f = startFret(inst, s); f <= N; f++) {
        if (seen.has(`${s}:${f}`)) continue;
        const o = octaveOf(s, f);
        const band = [[s, f]];
        seen.add(`${s}:${f}`);
        for (let i = 0; i < band.length; i++) {
          const [a, g] = band[i];
          for (const [x, y] of [[a, g - 1], [a, g + 1], [a - 1, g], [a + 1, g]]) {
            if (!onNeck(x, y) || seen.has(`${x}:${y}`) || octaveOf(x, y) !== o) continue;
            seen.add(`${x}:${y}`);
            band.push([x, y]);
          }
        }
        const playable = band.filter(([x, y]) => y >= nut(x)).sort(before);
        const [ls, lf] = playable.length ? playable[0] : [s, f];
        octaveLabels.add(`${ls}:${lf}`);
      }
    });
  }

  const html = [];
  const starts = [];
  const singleDots = inst.dots ? inst.dots.single : SINGLE_DOTS;
  const doubleDots = inst.dots ? inst.dots.double : DOUBLE_DOTS;
  // Fret numbers count from the capo, like everything else (shapes, tab,
  // groups): the capo's fret says "Capo" (horizontal neck), frets behind it
  // are unnumbered. Inlay dots stay at their real frets.
  for (let f = 1; f <= N; f++) {
    const dots = doubleDots.includes(f) ? 2 : singleDots.includes(f) ? 1 : 0;
    const marks = '<i></i>'.repeat(dots);
    const label = f < c ? marks : f === c ? (vertical ? '' : 'Capo') : `${f - c}${marks}`;
    const title = f === c ? ` title="Capo on fret ${f}"` : '';
    html.push(`<div class="ruler${dots ? ' mark' : ''}${f === c ? ' capo' : f < c ? ' behind' : ''}" style="${rulerAt(f)}"${title}>${label}</div>`);
  }

  inst.strings.forEach((open, s) => {
    const sw = Math.min(3.2, Math.max(1, (72 - open) / 10)).toFixed(1);
    const num = stringNumber(s);
    const start = startFret(inst, s);
    const stop = start ? 'spike' : 'capo';
    html.push(start
      ? `<div class="slabel short" style="${cellAt(s, start - 1)}" title="String ${num}">${num}</div>`
      : `<div class="slabel" style="${labelAt(s)}" title="String ${num}">${num}</div>`);
    for (let f = 0; f <= N; f++) {
      const mark = singleDots.includes(f) || doubleDots.includes(f);
      if (f < start) {
        html.push(`<div class="cell no-string" data-s="${s}" data-f="${f}" style="${cellAt(s, f)}" aria-hidden="true"></div>`);
        continue;
      }
      const midi = fretPitch(inst, s, f);
      const pc = mod12(midi);
      const key = `${s}:${f}`;
      const where = f < nut(s) ? `string ${num}` : f > nut(s) ? `string ${num}, fret ${f - c}`
        : `string ${num}, ${c ? `at the ${stop}` : 'open'}`;
      let cls = 'note';
      const behind = f < nut(s);
      let n = behind ? plainNote(pc, soundFlats) : freeNote(pc, keyFlats);
      let deg = null;
      let badge = '';

      if (f < nut(s)) {
        cls += ' plain';
      } else if (f === nut(s) && ch && ch.shape && ch.shape.frets[s] < 0) {
        // A string the shape does not play: its open note with a pink × badge
        // (also with Only scale notes: it identifies the string). With All chord
        // tones, a chord tone there shows like the others.
        const tone = ghosts && ch.degOfPc.has(pc);
        if (tone) deg = ch.degOfPc.get(pc);
        cls += ` mute named${tone ? ` ghost${deg === 'R' ? ' root' : ''}${offKey(pc) ? ' off-key' : ''}`
          : sc && sc.set.has(pc) ? ` scale${pc === sc.root ? ' scale-root' : ''}` : sc ? ' off' : ''}`;
        n = (tone && ch.spell.names.get(pc)) || (sc && sc.set.has(pc) && sc.spell.names.get(pc)) || n;
      } else if (shapeAt.has(key) || (ghosts && ch.degOfPc.has(pc))) {
        deg = shapeAt.has(key) ? shapeAt.get(key) : ch.degOfPc.get(pc);
        cls += `${shapeAt.has(key) ? ' chord' : ' ghost'}${deg === 'R' ? ' root' : ''}${offKey(pc) ? ' off-key' : ''}`;
        badge = deg ? fmtDeg(deg) : '';
        n = ch.spell.names.get(pc) || n;
      } else if (sc && sc.set.has(pc)) {
        cls += ` scale${pc === sc.root ? ' scale-root' : ''}`;
        n = sc.spell.names.get(pc) || n;
      } else {
        cls += onlyScale && f !== nut(s) ? ' plain out' : sc ? ' plain off' : ' plain';
      }
      if (grouped.size && !/ (chord|ghost)\b/.test(cls) && (cls.includes(' scale') ? !grouped.has(key) : cls.includes(' off') || cls.includes(' named'))) cls += ' ungrouped';
      const text = noteText(n);
      let title = `${behind ? pitchText(midi, n) : pitchName(midi, n)}${deg ? ` (${degreeName(deg)})` : ''}, ${where}`;
      if (cls.includes(' off-key')) title += `, not in ${scaleInText(sc)}`;
      if (f < nut(s)) title += `, behind the ${stop}`;
      if (cls.includes(' mute')) {
        title = cls.includes(' named') ? `${pitchName(midi, n)}${deg ? ` (${degreeName(deg)})` : ''}, ${where}, not played` : `String ${num} not played`;
        if (cls.includes(' off-key')) title += `, not in ${scaleInText(sc)}`;
      }
      const octave = octaveOf(s, f);
      const cellCls = `cell ${f === 0 ? 'open' : 'fret'}${mark ? ' mark' : ''}${octave % 2 ? ' o-alt' : ''}` +
        `${f < nut(s) ? ' behind' : ''}${c && f === nut(s) ? ' capo' : ''}${start && f === start ? ' string-start' : ''}${f === N ? ' end' : ''}`;
      const inner = cls.includes(' mute') && !cls.includes(' named') ? MUTE_ICON : tx(text);
      if (cls.includes(' named')) badge = MUTE_BADGE;
      const octTag = octaveLabels.has(key) ? `<span class="oct" title="Octave ${octave}">${tx(String(octave))}</span>` : '';
      const pill = `<span class="${cls}" title="${esc(title)}">${inner}` +
        `${badge === MUTE_BADGE ? `<span class="deg-badge mute-badge" aria-hidden="true">${MUTE_ICON}</span>`
          : badge ? `<span class="deg-badge" aria-hidden="true">${tx(badge)}</span>` : ''}</span>`;
      html.push(`<div class="${cellCls}" data-s="${s}" data-f="${f}" style="${cellAt(s, f)};--sw:${sw}px">${octTag}${pill}</div>`);
      if (f === nut(s)) starts.push({ s, f, cellCls, sw, pill, num, octTag });
    }
  });
  // the capo clamps every string just behind its fret wire (the banjo drone: a spike the same number of frets past its start)
  if (c) {
    html.push(`<div class="capo-bar" style="${capoAt}" ` +
      `title="The capo, just behind fret ${c}" aria-hidden="true"></div>`);
    inst.strings.forEach((m, s) => {
      if (startFret(inst, s)) html.push(`<div class="capo-bar spike" style="${cellAt(s, nut(s))}" aria-hidden="true"></div>`);
    });
  }
  // barres: a pink band behind the notes the finger lies across (a ringing drone does not stop a barre)
  if (ch && ch.shape) {
    const fretted = ch.shape.frets.map((f, s) => (startFret(inst, s) ? -1 : f));
    for (const { fret, from, to } of barresFor(fretted)) {
      const at = vertical ? `grid-row:${fret + c + 2};grid-column:${from + 2} / ${to + 3}`
        : `grid-column:${fret + c + 2};grid-row:${n - to + 1} / ${n - from + 2}`;
      html.push(`<div class="barre" style="${at};--k:${to - from + 1}" aria-hidden="true"><i></i></div>`);
    }
  }
  html.push('<svg class="group-layer" aria-hidden="true"></svg>');
  html.push(stripHtml(vertical, n, c, short, starts));
  els.neck.innerHTML = html.join('');
  drawGroups();
  fitScroll();
  placeStrip();
}

// Keyboards (piano, Uniso): keys low to high (phones: top down, fronts on
// the left, octave numbers on the right; wide: left to right, numbers
// above). Sizes and positions come from styles.css via --i (a white key's
// index; a black key's: the white key it starts on). The Uniso's black keys
// sit one between each two whites, its C and F keys grey (.marked).
const BLACK_PCS = new Set([1, 3, 6, 8, 10]);
const keysText = (inst) => `${inst.keys} keys, ${[inst.low, inst.low + inst.keys - 1].map((m) => pitchText(m, plainNote(m))).join(' to ')}`;
function renderPiano(ch, sc) {
  const inst = instrument();
  const vertical = !isWide();
  const isBlack = (pc) => (inst.wholeTone ? pc % 2 === 1 : BLACK_PCS.has(pc));
  els.neck.className = `neck piano${inst.wholeTone ? ' whole-tone' : ''} ${vertical ? 'vertical' : 'horizontal'}`;
  els.neck.removeAttribute('style');
  els.neck.setAttribute('aria-label', `${inst.name} keys`);
  els.neck.parentElement.classList.remove('lefty');
  // groups (Groups on): an octave each, picked as on a neck (pickGroup),
  // marked by a bar over its keys only (.group-bar); no note is dimmed
  if (ui.groupInst !== state.instrument) {
    ui.groupInst = state.instrument;
    ui.groupAt = null;
  }
  ui.groups = sc && state.scaleGroups && sc.def.steps.length < 12 ? keyboardGroups(inst, sc) : [];
  ui.group = pickGroup(ui.groups);
  const range = ui.groups[ui.group] ? ui.groups[ui.group].keys : null;
  const offKey = offKeyTest(sc);
  const onlyScale = Boolean(sc && state.scaleOnly);
  const keyFlats = sc ? sc.spell.flats : ch && ch.spell.flats !== undefined ? ch.spell.flats : state.flats;
  const played = new Set(ch && ch.shape ? ch.shape.frets : []);
  const ghosts = ch && !ch.naming && (state.allTones || !ch.shape);
  const html = [];
  let white = 0;
  let pending = '';
  let barFrom = '';
  let barTo = '';
  for (let k = 0; k < inst.keys; k++) {
    const midi = inst.low + k;
    const pc = mod12(midi);
    const black = isBlack(pc);
    const octave = Math.floor(midi / 12) - 1;
    if (pc === 0) html.push(`<span class="oct-label${octave === 4 ? ' mid' : ''}${k === 0 ? ' first' : ''}${k === inst.keys - 1 ? ' last' : ''}" style="--i:${white}" title="Octave ${octave}${octave === 4 ? ', middle C' : ''}">${tx(String(octave))}${octave === 4 ? '<i></i>' : ''}</span>`);
    let cls = 'note';
    let n = plainNote(pc, keyFlats);
    let deg = null;
    if (played.has(k) || (ghosts && ch.degOfPc.has(pc))) {
      deg = played.has(k) ? shapeDegree(ch, midi, inst.low + Math.min(...played)) : ch.degOfPc.get(pc);
      cls += `${played.has(k) ? ' chord' : ' ghost'}${deg === 'R' ? ' root' : ''}${offKey(pc) ? ' off-key' : ''}`;
      n = ch.spell.names.get(pc) || n;
    } else if (sc && sc.set.has(pc)) {
      cls += ` scale${pc === sc.root ? ' scale-root' : ''}`;
      n = sc.spell.names.get(pc) || n;
    } else {
      cls += onlyScale ? ' plain out' : sc ? ' plain off' : ' plain';
    }
    // the group bar spans from its first key's far edge to its last's; a white
    // key's edge stops at an adjacent black key outside the group
    const blackBeside = (d) => k + d >= 0 && k + d < inst.keys && isBlack(mod12(midi + d));
    if (range && k === range[0]) barFrom = black ? `calc(${white} * var(--wk) - var(--bk) / 2)` : `calc(${white} * var(--wk)${blackBeside(-1) ? ' + var(--bk) / 2' : ''})`;
    if (range && k === range[1]) barTo = black ? `calc(${white} * var(--wk) + var(--bk) / 2)` : `calc(${white + 1} * var(--wk)${blackBeside(1) ? ' - var(--bk) / 2' : ''})`;
    let title = `${pitchText(midi, n)}${deg ? ` (${degreeName(deg)})` : ''}, key ${k + 1}`;
    if (cls.includes(' off-key')) title += `, not in ${scaleInText(sc)}`;
    const badge = deg ? `<span class="deg-badge" aria-hidden="true">${tx(fmtDeg(deg))}</span>` : '';
    const key = `<div class="key ${black ? 'black' : 'white'}${inst.wholeTone && (pc === 0 || pc === 5) ? ' marked' : ''}" data-key="${k}" style="--i:${white}">` +
      `<span class="${cls}" title="${esc(title)}">${tx(noteText(n))}${badge}</span></div>`;
    // A black key is emitted after the white key above it, so it overlaps both
    // whites without its own stacking context (which would put its badge
    // under the next black key's note).
    if (black) pending = key;
    else {
      html.push(key, pending);
      pending = '';
      white++;
    }
  }
  if (range) html.push(`<span class="group-bar" style="--from:${barFrom};--to:${barTo}" aria-hidden="true"></span>`);
  els.neck.style.setProperty('--whites', white);
  els.neck.innerHTML = html.join('');
  fitScroll();
}

// Wide screens: a neck (or keyboard) only slightly wider than its panel
// would scroll a few pixels, which looks like a bug. It is then widened so
// it scrolls at least SCROLL_MIN: measured at its natural width first.
// Run on every draw and on resize.
const SCROLL_MIN = 102;
function fitScroll() {
  // Measuring at its natural width narrows the neck for a moment, and the
  // browser clamps the scroll to that narrower end: restore it afterwards.
  const scroller = els.neck.parentElement;
  const left = scroller.scrollLeft;
  stretchScroll();
  if (scroller.scrollLeft !== left) scroller.scrollLeft = left;   // as far as the neck now allows; right to left: negative, as read
  keyScroll();
}
function stretchScroll() {
  const neck = els.neck;
  const scroller = neck.parentElement;
  neck.style.removeProperty('--cell-min');
  neck.style.removeProperty('--wk-min');
  if (!neck.classList.contains('horizontal')) return;
  const over = scroller.scrollWidth - scroller.clientWidth;
  if (over <= 0 || over >= SCROLL_MIN) return;
  if (neck.classList.contains('piano')) {
    const whites = neck.querySelectorAll('.key.white');
    const wk = whites[0].getBoundingClientRect().width;
    neck.style.setProperty('--wk-min', `${wk + (SCROLL_MIN - over) / whites.length}px`);
  } else {
    const cells = neck.querySelectorAll('.cell.fret:not(.strip-cell)');
    const last = cells[cells.length - 1];
    if (!last) return;
    const cell = last.getBoundingClientRect().width;
    neck.style.setProperty('--cell-min', `${cell + (SCROLL_MIN - over) / Number(last.dataset.f)}px`);
  }
}
// A neck wider than its panel is a focusable region named for its content,
// so Tab reaches it and the arrow keys scroll it (otherwise the arrows step
// shapes and groups). One that fits gets neither.
function keyScroll() {
  const scroller = els.neck.parentElement;
  const scrolls = ['auto', 'scroll'].includes(getComputedStyle(scroller).overflowX);   // a phone's keyboard does not scroll sideways (its octave numbers sit past its edge)
  if (scrolls && scroller.scrollWidth > scroller.clientWidth + 1) {
    scroller.tabIndex = 0;
    scroller.setAttribute('role', 'region');
    scroller.setAttribute('aria-label', instrument().piano ? 'Keyboard, scrolls sideways' : 'Fretboard, scrolls sideways');
  } else if (scroller.hasAttribute('tabindex')) {
    if (document.activeElement === scroller) scroller.blur();
    for (const name of ['tabindex', 'role', 'aria-label']) scroller.removeAttribute(name);
  }
}


// The strip: each string's first cell (open note at the nut or capo, a
// drone at its start or spike) with the chord's ✕ or open mark, held at
// the edge of the view once the neck scrolls past it (phones: the top of
// the screen; wide: the nut's end of the neck). Drawn over the neck,
// tapped like it, aria-hidden (the neck's own cells speak).
function stripHtml(vertical, n, c, short, starts) {
  const at = (s, col) => (vertical ? `grid-row:2;grid-column:${s + 2}` : `grid-row:${n - s + 1};grid-column:${col}`);
  const under = (s) => (vertical ? `grid-row:1 / 3;grid-column:${s + 2}` : `grid-row:${n - s + 1};grid-column:2`);
  // a background per string place, so the neck shows through a place still waiting
  const parts = [vertical ? '<i class="strip-under" style="grid-row:1 / 3;grid-column:1"></i>'
    : `<i class="strip-under" style="grid-row:1 / span ${n + 1};grid-column:1"></i><i class="strip-under" style="grid-row:1;grid-column:2"></i>`];
  for (const x of starts) {
    parts.push(`<i class="strip-under" data-s="${x.s}" style="${under(x.s)}"></i>`);
    if (!vertical) parts.push(`<div class="slabel" data-s="${x.s}" style="${at(x.s, 1)}">${x.num}</div>`);
    parts.push(`<div class="${x.cellCls} strip-cell" data-s="${x.s}" data-f="${x.f}" style="${at(x.s, 2)};--sw:${x.sw}px">${x.octTag}${x.pill}</div>`);
  }
  if (c) {
    parts.push(`<div class="capo-bar" style="${vertical ? `grid-row:2;grid-column:${short + 2} / span ${n - short}` : `grid-row:2 / span ${n - short};grid-column:2`}"></div>`);
    for (const x of starts) if (x.s < short) parts.push(`<div class="capo-bar spike" data-s="${x.s}" style="${at(x.s, 2)}"></div>`);
  }
  const place = vertical ? 'grid-row:2;grid-column:1 / -1' : `grid-row:1 / span ${n + 1};grid-column:1 / span 2`;
  return `<div class="neck-strip" aria-hidden="true" style="${place}">${parts.join('')}</div>`;
}
// A string's place in the strip shows once its real first cell has
// reached it, so the note does not jump; each string separately (a drone
// starting at fret 5 comes later).
function placeStrip() {
  const strip = els.neck.querySelector('.neck-strip');
  if (!strip) return;
  const vertical = els.neck.classList.contains('vertical');
  const lefty = state.leftHanded;
  let any = false;
  for (const cell of strip.querySelectorAll('.strip-cell')) {
    const { s, f } = cell.dataset;
    const real = els.neck.querySelector(`.cell[data-s="${s}"][data-f="${f}"]:not(.strip-cell)`);
    if (!real) continue;
    const a = real.getBoundingClientRect();
    const b = cell.getBoundingClientRect();
    const past = vertical ? a.bottom < b.bottom - 0.5 : lefty ? a.left > b.left + 0.5 : a.right < b.right - 0.5;
    for (const part of strip.querySelectorAll(`[data-s="${s}"]`)) part.classList.toggle('waiting', !past);
    any = any || past;
  }
  strip.classList.toggle('on', any);
}
let stripFrame = 0;
const queueStrip = () => { if (!stripFrame) stripFrame = requestAnimationFrame(() => { stripFrame = 0; placeStrip(); }); };

// The picked group (ui.groups[ui.group]) drawn as an SVG outline measured
// from the cells on screen, inset a little, every corner rounded (inner
// ones too). Redrawn whenever the neck changes size.
const GROUP_INSET = 2;
const GROUP_RADIUS = 9;
function drawGroups() {
  const layer = els.neck.querySelector('.group-layer');
  if (!layer) return;
  const group = (ui.groups || [])[ui.group];
  const box = els.neck.getBoundingClientRect();
  // exactly the neck's size, never a fraction past it, so it adds no scroll
  layer.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
  if (!group) { layer.innerHTML = ''; return; }

  const vertical = els.neck.classList.contains('vertical');
  // In (u, v): u along the strings (toward the body), v across. Along u a
  // cell is measured without its fret wire or nut and the capo's padding, so
  // a group has equal room before its first note and after its last. At the
  // capo's cell the line goes past the wire behind the capo by the usual gap.
  const cellEl = (s, f) => els.neck.querySelector(`.cell[data-s="${s}"][data-f="${f}"]:not(.strip-cell)`);
  const cellBox = (s, f) => {
    const cell = cellEl(s, f);
    const r = cell.getBoundingClientRect();
    const cs = getComputedStyle(cell);
    const px = (prop) => parseFloat(cs[prop]) || 0;
    const b = vertical
      ? { u0: r.top - box.top + px('borderTopWidth') + px('paddingTop'),
        u1: r.bottom - box.top - px('borderBottomWidth') - px('paddingBottom'),
        v0: r.left - box.left, v1: r.right - box.left }
      : { u0: r.left - box.left + px('borderLeftWidth') + px('paddingLeft'),
        u1: r.right - box.left - px('borderRightWidth') - px('paddingRight'),
        v0: r.top - box.top, v1: r.bottom - box.top };
    const behind = cell.classList.contains('capo') && cellEl(s, f - 1);
    if (behind) {
      const p = behind.getBoundingClientRect();
      const ps = getComputedStyle(behind);
      const past = 2 * GROUP_INSET;
      if (vertical) b.u0 = p.bottom - box.top - parseFloat(ps.borderBottomWidth) - past;
      else if (p.left < r.left) b.u0 = p.right - box.left - parseFloat(ps.borderRightWidth) - past;
      else b.u1 = p.left - box.left + parseFloat(ps.borderLeftWidth) + past;   // mirrored: frets run leftwards
    }
    return b;
  };
  layer.innerHTML = [group].map((g) => {
    const bars = g.bars.map(({ s, a, b, da = a, db = b }) => {
      const first = cellBox(s, da);
      const last = cellBox(s, db);
      // min/max: on a mirrored neck the frets run leftwards
      return { u0: Math.min(first.u0, last.u0), u1: Math.max(first.u1, last.u1), v0: first.v0, v1: first.v1 };
    }).sort((p, q) => p.v0 - q.v0);
    const points = staircase(bars, GROUP_INSET).map(([u, v]) => (vertical ? [v, u] : [u, v]));
    return `<path class="g-a" d="${roundedPath(points, GROUP_RADIUS)}"/>`;
  }).join('');
}

// Outline of stacked bars (one per string, each a range along u), inset by
// d: down the far side, back up the near side.
function staircase(bars, d) {
  const same = (x, y) => Math.abs(x - y) < 0.5;
  const last = bars[bars.length - 1];
  const pts = [[bars[0].u0 + d, bars[0].v0 + d], [bars[0].u1 - d, bars[0].v0 + d]];
  for (let i = 0; i + 1 < bars.length; i++) {
    const y = (bars[i].v1 + bars[i + 1].v0) / 2;
    if (same(bars[i].u1, bars[i + 1].u1)) continue;
    const k = bars[i + 1].u1 > bars[i].u1 ? 1 : -1;
    pts.push([bars[i].u1 - d, y + k * d], [bars[i + 1].u1 - d, y + k * d]);
  }
  pts.push([last.u1 - d, last.v1 - d], [last.u0 + d, last.v1 - d]);
  for (let i = bars.length - 2; i >= 0; i--) {
    const y = (bars[i].v1 + bars[i + 1].v0) / 2;
    if (same(bars[i].u0, bars[i + 1].u0)) continue;
    const k = bars[i + 1].u0 < bars[i].u0 ? 1 : -1;
    pts.push([bars[i + 1].u0 + d, y + k * d], [bars[i].u0 + d, y + k * d]);
  }
  return pts;
}

function roundedPath(pts, r) {
  const n = pts.length;
  const parts = [];
  for (let i = 0; i < n; i++) {
    const [px, py] = pts[i];
    const [ax, ay] = pts[(i + n - 1) % n];
    const [bx, by] = pts[(i + 1) % n];
    const la = Math.hypot(ax - px, ay - py);
    const lb = Math.hypot(bx - px, by - py);
    const rr = Math.min(r, la / 2, lb / 2);
    const p1 = [px + ((ax - px) / la) * rr, py + ((ay - py) / la) * rr];
    const p2 = [px + ((bx - px) / lb) * rr, py + ((by - py) / lb) * rr];
    parts.push(`${i ? 'L' : 'M'}${p1[0].toFixed(1)} ${p1[1].toFixed(1)}`,
      `Q${px.toFixed(1)} ${py.toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`);
  }
  return `${parts.join(' ')}Z`;
}

const soundsAs = (name) => `Capo ${nameShift()}, <span class="np-tail">sounds as ${esc(name)}</span>`;
function renderChordPanel(ch, sc) {
  const named = scaleRootName(state.chord.root);
  els.chordRoot.textContent = named ? noteText(named) : rootLabel(state.chord.root, ch && ch.spell.root);
  // The Alternative root switch: always present (the panel stays put),
  // disabled with no chord, for D, G and A, or a root the scale names.
  const other = ch && !named && otherRoot(ch.root, ch.spell.root);
  els.tglChordAlt.disabled = !other;
  els.tglChordAlt.setAttribute('aria-pressed', String(Boolean(other && letterOf(state.chord) !== null)));
  fitWords(els.chordType, ch ? [...new Set([ch.def.name, shortWords(ch.def.name)])] : ['None'], 12);

  const inversion = ch ? ch.inversion : state.inversion[state.instrument];
  els.chordInversion.textContent = inversion === 'any' ? 'Any bass note'
    : ch ? `${INVERSION_NAMES[Number(inversion)]}, ${noteText(ch.spell.notes[Number(inversion)])} in bass`
      : INVERSION_NAMES[Number(inversion)];

  els.chordClear.disabled = !ch;
  els.chordInversion.disabled = !ch || Boolean(ch.def.span);
  const noShape = Boolean(ch && !ch.shape);
  els.tglAllTones.disabled = !ch || noShape;
  if (noShape) els.tglAllTones.setAttribute('aria-pressed', 'true');
  els.shapePrev.disabled = els.shapeNext.disabled = !ch || ch.shapes.length < 2;
  const shapeKeys = !keysOnGroups(ch);
  els.shapePrev.title = `Previous shape${shapeKeys ? ' (←)' : ''}`;
  els.shapeNext.title = `Next shape${shapeKeys ? ' (→)' : ''}`;
  els.chordStrum.disabled = !ch || !ch.shape;
  renderStrumButtons();

  if (!ch) {
    setText(els.chordSymbol, '');
    els.chordSymbol.classList.remove('on');
    setText(els.chordName, 'No chord selected');
    setText(els.chordMeta, 'Pick a chord type, or tap a triad in the Scale panel.');
    setText(els.chordShapeNote, '');
    setText(els.chordPosition, '');
    setText(els.chordAlt, '');
    els.chordCapo.hidden = true;
    els.chordKey.hidden = true;
    els.chordTones.innerHTML = '<li class="np-placeholder">The notes of the selected shape appear here.</li>';
    els.chordMissing.hidden = true;
    els.shapeCount.hidden = true;
    els.shapeList.innerHTML = '';
    els.shapeList.dataset.empty = 'No chord selected';
    return;
  }

  const rootName = ch.rootName;
  els.chordSymbol.classList.add('on');
  fitSymbol(els.chordSymbol, ch.symbol, ch.bassIndex > 0);
  setHtml(els.chordName, titleHtml(`${rootName} ${ch.def.name.toLowerCase()}`));
  const optional = optionalTones(ch.def, String(ch.bassIndex), Boolean(instrument().piano));
  const octaves = ch.def.span && ch.def.steps.length === 1 ? ch.def.span / 12 : 0;
  const formula = octaves ? `1 ${7 * octaves + 1}` : ch.def.degrees.map((d, i) => {
    const deg = fmtDeg(d === 'R' ? '1' : d);
    return optional.has(i) ? `(${deg})` : deg;
  }).join(' ');
  // Formula, then the notes once each from the root up (optional ones in
  // brackets), after a bar; on two lines the notes go on the second, without
  // the bar (.np-parts).
  const spelled = octaves ? `${noteText(ch.spell.root)} ${noteText(ch.spell.root)}`
    : ch.spell.notes.map((n, i) => (optional.has(i) ? `(${noteText(n)})` : noteText(n))).join(' ');
  setHtml(els.chordMeta, `<span class="np-parts"><span class="np-tail">Formula: ${esc(formula)}</span><span class="np-tail np-then">${esc(spelled)}</span></span>`);
  setText(els.chordPosition, INVERSION_NAMES[ch.bassIndex]);
  // Phones: the shape's place and frets as the dock writes them ("Open:
  // x32010"), since the dock's line can be cut by a long name; keyboards:
  // their keys. A custom shape gets a bookmark, as on its chip.
  const where = ch.shape && shapeWhere(ch.shape);
  setHtml(els.chordShapeNote, !ch.shape ? 'No playable shape'
    : `${ch.shape.drawn ? BOOKMARK_ICON : ''}${esc(`${ch.shape.piano ? '' : `${where[0].toUpperCase()}${where.slice(1)}: `}${shapeShort(ch.shape)}`)}`);
  const slash = ch.bassIndex ? `/${noteText(ch.spell.notes[ch.bassIndex])}` : '';
  const aliases = (CHORD_ALIASES[ch.def.id] || []).map((a) => rootName + a + slash);
  setText(els.chordAlt, aliases.length ? `=\u00a0${aliases.join(', ')}` : '');   // no-break space: the = never ends a line alone
  // With a capo: name the shape to play (the chord moved down by the capo);
  // named from the capo, the name already is the shape's, so say what it
  // sounds as instead (soundsAs).
  const fromCapo = nameShift() > 0;
  const c = ch.shape || fromCapo ? capo() : 0;
  els.chordCapo.hidden = !c;
  const moved = c && !fromCapo ? spellChord(ch.root - c, ch.def) : null;
  const shapeName = moved ? noteText(moved.root) + ch.def.symbol + (ch.bassIndex ? `/${noteText(moved.notes[ch.bassIndex])}` : '') : '';
  const sounds = fromCapo ? atShift(0, () => chordName(ch.root, ch.def, ch.bassIndex, letterOf(state.chord))) : '';
  // one idea: when wrapped, the comma stays and the second half moves whole
  setHtml(els.chordCapo, !c ? '' : fromCapo ? soundsAs(sounds)
    : `With capo ${c}, <span class="np-tail">play the ${esc(shapeName)} shape</span>`);
  els.tonesLabel.textContent = 'Shape notes, bass to top';

  const outside = outsideScale(ch.root, ch.def, sc);
  els.chordKey.hidden = !outside;
  if (outside) {
    const key = scaleInText(sc);
    const num = chordNumeral(sc, ch.root, ch.def, letterOf(state.chord));
    const role = outside.length ? null : chordFunction(sc, ch.root, ch.def);
    const roleText = role ? `, <span class="np-func" title="${esc(ROLE_HINT)}">${esc(role)}</span>` : '';
    const keyNum = `${esc(key)}${num ? ` (${esc(num)}${roleText})` : ''}`;
    els.chordKey.classList.toggle('out', outside.length > 0);
    // the notes kept together: on two lines, the break comes after the colon
    setHtml(els.chordKey, outside.length
      ? `<span>Outside ${keyNum}: <span class="np-tail">${esc(outside.map((t) => noteText(ch.spell.names.get(t.pc))).join(', '))}</span></span>`
      : `<span>Every note is in ${keyNum}</span>`);
  }

  els.shapeCount.hidden = false;
  els.shapeCount.classList.toggle('warn', !ch.shapes.length);
  els.shapeCount.textContent = ch.shapes.length ? `Shape ${ch.index + 1}/${ch.shapes.length}` : 'No shape';

  if (!ch.shape) {
    // why there is no shape and what to try: intervals are root position only;
    // suggest "Any bass note" only when not already on it and it has a shape
    const inst = instrument();
    const range = inst.piano ? inst.keys - 1 : Math.max(...inst.strings) + inst.frets - (Math.min(...inst.strings) + capo());
    const why = ch.def.span ? (ch.def.span > range ? 'This interval is wider than this instrument’s whole range.' : 'This interval’s two notes can’t be played together on this instrument.')
      : ch.inversion !== 'any' && chordShapes(ch.root, ch.def, 'any').length ? 'No playable shape for this inversion on this instrument. Try “Any bass note”.'
        : 'No playable shape for this chord on this instrument.';
    els.chordTones.innerHTML = `<li class="np-placeholder">${why}</li>`;
    els.chordMissing.hidden = true;
    els.shapeList.innerHTML = '';
    els.shapeList.dataset.empty = 'No shapes found';
    return;
  }

  const inst = cappedInstrument();
  const notes = inst.piano
    ? ch.shape.frets.map((k) => ({ k, midi: inst.low + k }))
    : ch.shape.frets
      .map((f, s) => ({ f, s, midi: shapePitch(inst, s, f) }))
      .filter((x) => x.f >= 0)
      .sort((a, b) => a.midi - b.midi || a.s - b.s);
  const offKey = offKeyTest(sc);
  els.chordTones.innerHTML = notes.map((x) => {
    const deg = shapeDegree(ch, x.midi, notes[0].midi);
    const name = pitchName(x.midi, ch.spell.names.get(mod12(x.midi)));
    const open = c && !startFret(inst, x.s) ? 'capo' : 'open';
    const loc = inst.piano ? `key ${x.k + 1}` : x.f === 0 ? `str ${stringNumber(x.s)}, ${open}` : `str ${stringNumber(x.s)}, fr ${x.f}`;
    const where = inst.piano ? `data-key="${x.k}"` : `data-s="${x.s}" data-f="${shapeNeckFret(inst, x.s, x.f, c)}"`;
    const off = offKey(x.midi);
    return `<li class="np-note${deg === 'R' ? ' root' : ''}${off ? ' off-key' : ''}" data-midi="${x.midi}" ${where} ` +
      `title="Click to hear ${esc(name)}${off ? `, not in ${scaleInText(sc)}` : ''}">` +
      `<span class="np-note-name">${esc(name)}</span>` +
      `<span class="np-deg">${tx(fmtDeg(deg))}</span>` +
      `<span class="np-role" ${fitsAttr([degreeName(deg), shortWords(degreeName(deg))])}>${esc(degreeName(deg))}</span>` +
      `<span class="np-loc"><kbd>${tx(loc)}</kbd></span></li>`;
  }).join('');
  refitWords(els.chordTones);
  fitNotesRow();
  const played = new Set(notes.map((x) => mod12(x.midi)));
  const missing = chordTones(ch.root, ch.def).filter((t) => !played.has(t.pc));
  els.chordMissing.hidden = !missing.length;
  els.chordMissing.innerHTML = missing.length
    ? `Not in this shape: <span class="np-tail">${missing.map((t) => `<span class="np-item">${esc(`${noteText(ch.spell.names.get(t.pc))} (${degreeName(t.deg).toLowerCase()})`)}</span>`).join(', ')}</span>`
    : '';

  els.shapeList.innerHTML = ch.shapes.map((shape, i) => {
    const where = shapeWhere(shape);
    const sel = i === ch.index;
    const what = `${shape.drawn ? 'Custom shape, ' : ''}${shape.piano ? 'notes' : 'strings'} low to high`;
    return `<li><button type="button" class="chip${sel ? ' selected' : ''}${shape.drawn ? ' custom' : ''}" data-shape="${i}" aria-pressed="${sel}" ` +
      `title="${esc(what[0].toUpperCase() + what.slice(1))}: ${esc(shapeTab(shape))}">` +
      `${shape.drawn ? BOOKMARK_ICON : ''}` + (shape.piano
        ? `<span class="tx"><span class="chip-lead">${esc(where)}</span> ${esc(shapeTab(shape).split(' ').slice(1).join(' '))}</span></button></li>`
        : `<span class="mono tx"><span class="chip-num">${esc(where[0].toUpperCase() + where.slice(1))}</span>${esc(tabOf(shape))}</span></button></li>`);
  }).join('');
  keepChipVisible();
}

function keepChipVisible(list = els.shapeList) {
  const chip = list.querySelector('.chip.selected');
  if (!chip) return;
  const li = chip.parentElement === list ? chip : chip.parentElement;   // (the scale's chords: chips with no li)
  const left = li.offsetLeft;
  const right = left + li.offsetWidth;
  if (left < list.scrollLeft) list.scrollLeft = left - 8;
  else if (right > list.scrollLeft + list.clientWidth) list.scrollLeft = right - list.clientWidth + 8;
}

function fitSwitches() {
  for (const row of document.querySelectorAll('.switch-row, .settings')) {
    const shown = [...row.querySelectorAll(':scope > .pill-toggle, :scope > .tool-btn, :scope > .tool-wrap')].filter((el) => getComputedStyle(el).display !== 'none');
    shown.forEach((el, i) => el.classList.toggle('whole', i === shown.length - 1 && shown.length % 2 === 1));
  }
}
function renderScalePanel(sc, ch) {
  els.scaleRoot.textContent = rootLabel(state.scale.root, sc && sc.spell.root);
  els.tglScaleAlt.disabled = !sc || !otherRoot(sc.root, sc.spell.root);
  els.tglScaleAlt.setAttribute('aria-pressed', String(Boolean(sc && letterOf(state.scale) !== null)));
  fitWords(els.scaleType, sc ? [...new Set([sc.def.name, sc.def.name.replace(/ \(.*\)$/, ''), sc.def.short])] : ['None'], 12);
  els.scaleClear.disabled = !sc;
  els.tglScaleOnly.disabled = els.tglScaleGroups.disabled = !sc || sc.def.steps.length >= 12;
  els.tglScaleGroups.title = instrument().piano ? 'Mark the scale an octave at a time, with a bar over its keys, and step from one to the next'
    : 'Outline the scale in hand-sized groups, a few notes per string, and step from one to the next';
  renderGroupLine(sc, ch);
  els.kindTriads.setAttribute('aria-pressed', String(!state.sevenths));
  els.kindSevenths.setAttribute('aria-pressed', String(state.sevenths));

  if (playingNow('scale') && playingNow('scale').key !== scaleKey(sc)) stopScale();
  els.scalePlay.disabled = !sc;
  if (!sc) {
    setText(els.scaleSymbol, '');
    els.scaleSymbol.classList.remove('on');
    setText(els.scaleName, 'No scale selected');
    setText(els.scaleMeta, 'Pick a scale type to see its notes.');
    setText(els.scaleAlt, '');
    els.scaleAccs.hidden = true;
    els.scaleCapo.hidden = true;
    els.scaleNotes.innerHTML = '<li class="empty-text" style="grid-row:1">The notes of the scale appear here.</li>';
    els.scaleTriads.innerHTML = `<span class="empty-text">The ${state.sevenths ? 'seventh chords' : 'triads'} that fit the scale appear here.</span>`;
    return;
  }

  const degrees = scaleDegrees(sc);
  setText(els.scaleSymbol, sc.rootName);
  els.scaleSymbol.classList.add('on');
  fitText(els.scaleSymbol);
  setHtml(els.scaleName, titleHtml(`${sc.rootName} ${scaleTitle(sc.def)}`));
  setText(els.scaleMeta, `Formula: ${degrees.join(' ')}`);
  els.scaleAccs.hidden = false;
  setHtml(els.scaleAccs, accidentalsHtml(scaleAccidentals(sc)));
  const relatives = relativeScales(sc);
  // "♪ = A natural minor": each scale moves to the next line whole, its
  // comma with it; ♪ = stays with the first
  setHtml(els.scaleAlt, relatives.map((r, i) => `<span class="np-tail">${i ? '' : '♪\u00a0=\u00a0'}${wholeWords(r)}${i < relatives.length - 1 ? ',' : ''}</span>`).join(' '));
  const sounds = nameShift() ? atShift(0, () => `${noteText(scaleSpelling(sc.root, sc.def).root)} ${scaleTitle(sc.def)}`) : '';
  els.scaleCapo.hidden = !sounds;
  setHtml(els.scaleCapo, sounds ? soundsAs(sounds) : '');

  const pill = (deg) => `<span class="scale-deg" aria-hidden="true">${tx(deg === '1' ? 'R' : deg)}</span>`;
  const parts = [];
  sc.spell.notes.forEach((n, i) => {
    parts.push(`<li><button type="button" class="scale-note${i === 0 ? ' root' : ''}" data-i="${i}" ` +
      `title="Hear ${esc(noteText(n))}, ${i === 0 ? 'the root' : degrees[i]}">${tx(noteText(n))}${pill(degrees[i])}</button></li>`);
    const next = i + 1 < sc.def.steps.length ? sc.def.steps[i + 1] : 12;
    const gap = next - sc.def.steps[i];
    parts.push(`<li class="scale-gap" aria-label="${gap} semitones"><span>${STEP_NAMES[gap] || gap}</span></li>`);
  });
  parts.push(`<li><button type="button" class="scale-note octave" data-i="${sc.def.steps.length}" ` +
    `title="Hear ${esc(sc.rootName)}, an octave up">${tx(sc.rootName)}${pill('1')}</button></li>`);
  els.scaleNotes.innerHTML = parts.join('');

  const triads = state.sevenths ? scaleSevenths(sc) : scaleTriads(sc);
  if (!triads) {
    els.scaleTriads.innerHTML = `<span class="empty-text">Every ${state.sevenths ? 'seventh chord' : 'triad'} fits in the chromatic scale</span>`;
    return;
  }
  if (!triads.length) {
    els.scaleTriads.innerHTML = `<span class="empty-text">${state.sevenths ? 'This scale contains no major, dominant, minor, minor-major, half-diminished, diminished, augmented or augmented major 7th chord'
      : 'This scale contains no major, minor, diminished or augmented triad'}</span>`;
    return;
  }
  els.scaleTriads.innerHTML = triads.map((t) => {
    const def = findChord(t.type);
    const sel = ch && ch.root === t.root && ch.def.id === t.type;
    return `<button type="button" class="chip${sel ? ' selected' : ''}" data-root="${t.root}" data-type="${t.type}" ` +
      `title="Select ${esc(t.name)} ${def.name.toLowerCase()}"><span class="tx"><span class="chip-num">${esc(t.num)}</span>` +
      `${esc(t.name + def.symbol)}</span></button>`;
  }).join('');
  if (isWide()) requestAnimationFrame(() => keepChipVisible(els.scaleTriads));
}

function renderGroupLine(sc, ch) {
  const on = Boolean(sc && state.scaleGroups && sc.def.steps.length < 12);
  els.groupLine.hidden = !on;
  els.groupPrev.disabled = els.groupNext.disabled = ui.groups.length < 2;
  const keys = keysOnGroups(ch);
  els.groupPrev.title = `Previous group${keys ? ' (←)' : ''}`;
  els.groupNext.title = `Next group${keys ? ' (→)' : ''}`;
  els.groupCount.hidden = !on;
  els.groupCount.classList.toggle('warn', on && !ui.groups.length);
  els.groupCount.textContent = !on ? '' : ui.groups.length ? `Group ${ui.group + 1}/${ui.groups.length}` : 'No group';
  if (!on) { els.groupList.innerHTML = ''; return; }
  const c = capo();
  els.groupList.dataset.empty = 'No group fits on this neck';
  els.groupList.innerHTML = ui.groups.map((g, i) => {
    const sel = i === ui.group;
    const place = groupPlace(g, c);
    const span = groupSpan(g, c);
    return `<li><button type="button" class="chip group-chip${sel ? ' selected' : ''}" data-group="${i}" aria-pressed="${sel}" ` +
      `title="Group ${i + 1}, ${esc(span[0].toLowerCase() + span.slice(1))}"><span class="tx">${esc(place[0].toUpperCase() + place.slice(1))}</span></button></li>`;
  }).join('');
  requestAnimationFrame(() => keepChipVisible(els.groupList));
}

// Scale triads in scale order: in a 7-note scale, the triad stacked from
// the scale's own thirds on each degree; otherwise every major, minor,
// diminished or augmented triad whose notes are in the scale. Roman
// numerals by the root's letter distance from the scale root, with ♭ or ♯
// against the major scale (A minor: i ii° ♭III iv v ♭VI ♭VII); lower case
// for minor and diminished, ° diminished, ø half-diminished, + augmented.
const MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11];
// Seventh chords the same way, of these kinds; a degree whose stack is none
// of them is left out.
const SEVENTH_TYPES = ['maj7', '7', 'm7', 'm7b5', 'dim7', 'mmaj7', 'aug7', 'maj7s5'];
const scaleTriads = (sc) => scaleChords(sc, TRIAD_TYPES);
const scaleSevenths = (sc) => scaleChords(sc, SEVENTH_TYPES);
function scaleChords(sc, types) {
  const notes = sc.spell.notes;
  if (notes.length >= 12) return null;
  const size = findChord(types[0]).steps.length;
  const found = [];
  // seven notes on seven letters: stack thirds on each; else every chord
  // whose notes are in the scale (the altered scale has both A♭ and A♭aug)
  if (notes.length === 7 && new Set(notes.map((n) => n.letter)).size === 7) {
    notes.forEach((n, i) => {
      const steps = Array.from({ length: size }, (_, k) => mod12(notes[(i + 2 * k) % 7].pc - n.pc));
      const type = types.find((id) => findChord(id).steps.every((st, k) => st === steps[k]));
      if (type) found.push({ n, type });
    });
  } else {
    const seen = new Set();
    for (const n of notes) {
      if (seen.has(n.pc)) continue;
      seen.add(n.pc);
      for (const type of types) {
        if (findChord(type).steps.every((st) => sc.set.has(mod12(n.pc + st)))) found.push({ n, type });
      }
    }
  }
  return found.map(({ n, type }) => ({ root: n.pc, type, name: noteText(n), num: degreeNumeral(sc, n, findChord(type)) }));
}
// --- Circle of fifths ---
// Three rings of chords around the 12 major keys (C at the top, a fifth
// higher each step clockwise): the keys' major chords outside, their
// relative minors in the middle, the chords on their 7th (diminished)
// inside. Each wedge is named as its chord is (on a scale note, as the
// scale spells it), so a tap gives the chord the wedge says. The scale's
// own chords (its Triads or 7ths row) are highlighted with their numerals.
const FIFTHS = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5];
const RING_TYPES = ['maj', 'min', 'dim'];
const RING_MARKS = ['', 'm', '°'];
const RING_OFFSET = [0, 9, 11];   // a wedge's chord root above its key
const TWO_NAMES = new Set([5, 6, 7]);   // B/C♭, F♯/G♭, D♭/C♯: both names shown
// A chord's ring, from its triad: major, minor or diminished; -1 for none
// (sus, power, augmented)
function chordRing(def) {
  const d = new Set(def.degrees);
  if (d.has('b3')) return d.has('#5') ? -1 : d.has('b5') ? 2 : 1;
  return d.has('3') && !d.has('#5') && !d.has('b5') ? 0 : -1;
}
// The scale's root: the wedge of its triad, else of its 3rd (major ring
// with a major 3rd or none, minor with a minor 3rd), with 7ths too
function tonicRing(sc) {
  const t = (scaleTriads(sc) || []).find((x) => x.root === mod12(sc.root) && chordRing(findChord(x.type)) >= 0);
  if (t) return chordRing(findChord(t.type));
  return sc.def.steps.includes(3) && !sc.def.steps.includes(4) ? 1 : 0;
}
function circleWedges(sc, sevenths) {
  const own = new Map();
  for (const [step, t] of ((sc && (sevenths ? scaleSevenths(sc) : scaleTriads(sc))) || []).entries()) {
    const ring = chordRing(findChord(t.type));
    if (ring >= 0) own.set(`${ring}:${t.root}`, { ...t, step });
  }
  const tonic = sc ? `${tonicRing(sc)}:${mod12(sc.root)}` : '';
  return FIFTHS.flatMap((key, i) => RING_TYPES.map((base, ring) => {
    const root = mod12(key + RING_OFFSET[ring]);
    const t = own.get(`${ring}:${root}`);
    const type = t ? t.type : base;
    const note = chordSpelling(root, findChord(type)).root;
    const other = !t && ring === 0 && TWO_NAMES.has(i) ? otherRoot(root, note) : null;
    return {
      i, ring, root, type, name: noteText(note) + RING_MARKS[ring], symbol: noteText(note) + findChord(type).symbol, alt: other && noteText(other),
      num: t ? t.num : '', own: Boolean(t), step: t ? t.step : -1, tonic: `${ring}:${root}` === tonic,
    };
  }));
}
// The wedge where a chord lives: its root and triad's ring (any extension
// or bass), or null
function chordWedge(ch) {
  const ring = ch ? chordRing(ch.def) : -1;
  return ring < 0 ? null : { i: FIFTHS.indexOf(mod12(ch.root - RING_OFFSET[ring])), ring };
}
// One button switches to: the other scale of a pair with the same notes
// (relative minor or major, pentatonic, blues, double harmonic), for a
// mode the major scale with its notes, for any other scale the plain major
// or minor on its root (by its 3rd). { root, letter, type, label (short
// name), full, same }.
const CIRCLE_RELATIVE = {
  major: 'minor', minor: 'major', 'major-pentatonic': 'minor-pentatonic', 'minor-pentatonic': 'major-pentatonic',
  'major-blues': 'blues', blues: 'major-blues',
  'double-harmonic-major': 'double-harmonic-minor', 'double-harmonic-minor': 'double-harmonic-major',
  dorian: 'major', phrygian: 'major', lydian: 'major', mixolydian: 'major', locrian: 'major',
};
function circleRelative(sc) {
  if (!sc) return null;
  const id = CIRCLE_RELATIVE[sc.def.id];
  if (!id) {
    const plain = tonicRing(sc) === 0 ? 'major' : 'minor';
    const name = noteText(scaleSpelling(sc.root, findScale(plain)).root);
    return { root: mod12(sc.root), letter: null, type: plain, label: shortScaleName(name, findScale(plain)), full: `${name} ${plain}`, same: false };
  }
  const def = findScale(id);
  const n = sc.spell.notes.find((x) => x.pc !== mod12(sc.root) && def.steps.every((st) => sc.set.has(mod12(x.pc + st))));
  if (!n) return null;
  const plain = Math.abs(n.acc) > 1 ? freeNote(n.pc, n.acc < 0) : n;
  const usual = scaleSpelling(n.pc, def).root;
  return { root: n.pc, letter: plain.letter === usual.letter ? null : plain.letter, type: id, label: shortScaleName(noteText(plain), def), full: `${noteText(plain)} ${scaleTitle(def)}`, same: true };
}
// A wedge's key: its major key, or for the middle ring its relative minor
const wedgeKey = (w) => (w.ring === 1 ? { root: w.root, type: 'minor' } : { root: FIFTHS[w.i], type: 'major' });
// The scale a fifth lower (-1) or higher (1), its usual name
const circleStep = (sc, dir) => ({ root: mod12(sc.root + 7 * dir), name: noteText(scaleSpelling(mod12(sc.root + 7 * dir), sc.def).root) });

// The popup. Rings' outer radii (and the centre's), in the 400 × 400 viewBox;
// label sizes per ring: name, and numeral or second name under it.
const COF_R = [198, 150, 108, 70];
const COF_SIZE = [[17, 12.5], [16, 12.5], [14.5, 12]];
const COF_ARC = Math.PI / 6;
// sound: what Space plays there, the chord or the scale, whichever was acted on last
const cof = { wedges: [], preview: -1, focus: -1, sound: 'chord' };
const cofPt = (r, a) => [200 + r * Math.sin(a), 200 - r * Math.cos(a)].map((v) => v.toFixed(2)).join(' ');
function cofPath(ring, i, inset = 0) {
  const r1 = COF_R[ring] - inset, r2 = COF_R[ring + 1] + inset;
  const d = inset / ((r1 + r2) / 2);
  const a0 = (i - 0.5) * COF_ARC + d, a1 = (i + 0.5) * COF_ARC - d;
  return `M${cofPt(r1, a0)} A${r1} ${r1} 0 0 1 ${cofPt(r1, a1)} L${cofPt(r2, a1)} A${r2} ${r2} 0 0 0 ${cofPt(r2, a0)}Z`;
}
function openCircle() {
  if (els.cof.open) return;
  cof.preview = -1;
  cof.focus = -1;
  cof.sound = currentScale() ? 'scale' : 'chord';
  if (els.cof.showModal) els.cof.showModal(); else els.cof.setAttribute('open', '');
  renderCircle();
  // on the circle, not on ×: there Space would close the popup
  els.cofWheel.querySelector('[tabindex="0"]').focus({ preventScroll: true });
}
function closeCircle() {
  if (els.cof.open) { if (els.cof.close) els.cof.close(); else els.cof.removeAttribute('open'); }
}
function renderCircle() {
  if (!els.cof.open) return;
  const sc = currentScale();
  const ch = currentChord();
  const wedges = circleWedges(sc, state.sevenths);
  cof.wedges = wedges;
  const at = chordWedge(ch);
  const selected = at ? at.i * 3 + at.ring : -1;
  if (cof.focus < 0) cof.focus = selected >= 0 ? selected : Math.max(0, wedges.findIndex((w) => w.tonic));   // (no scale: C)
  let paths = '';
  let labels = '';
  for (const [k, w] of wedges.entries()) {
    const cls = w.tonic ? ' tonic' : w.own ? ' own' : w.ring === 2 ? ' dim' : '';
    const label = `${w.symbol}${w.num ? `, ${w.num}` : ''}`;
    paths += `<path class="cof-w${cls}" d="${cofPath(w.ring, w.i)}" data-k="${k}" role="button" tabindex="${k === cof.focus ? 0 : -1}" aria-label="${esc(label)}" aria-pressed="${k === selected}"/>`;
    const lines = [[w.name, 'cof-name'], ...(w.num ? [[w.num, 'cof-num2']] : w.alt ? [[w.alt, 'cof-alt2']] : [])];
    const sizes = lines.map((l, j) => COF_SIZE[w.ring][j ? 1 : 0]);
    const height = sizes.reduce((a, b) => a + b, 0) + (lines.length - 1) * 2;
    const [cx, cy] = cofPt((COF_R[w.ring] + COF_R[w.ring + 1]) / 2, w.i * COF_ARC).split(' ').map(Number);
    let top = cy - height / 2;
    labels += `<g class="cof-label${cls}" data-k="${k}" data-cy="${cy}">${lines.map(([text, c], j) => {
      const y = top + sizes[j] * 0.8;
      top += sizes[j] + 2;
      return `<text class="${c}" x="${cx.toFixed(1)}" y="${y.toFixed(1)}" font-size="${sizes[j]}">${esc(text)}</text>`;
    }).join('')}</g>`;
  }
  let centre = '<g class="cof-centre" aria-hidden="true"><text class="cof-type" x="200" y="205">No scale</text></g>';
  if (sc) {
    // the centre: root, the scale's short name (on two lines if ever longer
    // than "Dbl. harm. maj", split where they come out most even), its sharps
    // and flats a little apart
    const words = sc.def.short.split(' ');
    let typeLines = [words.join(' ')];
    if (words.length > 1 && typeLines[0].length > 14) {
      const splits = words.slice(1).map((_, j) => [words.slice(0, j + 1).join(' '), words.slice(j + 1).join(' ')]);
      typeLines = splits.reduce((a, b) => (Math.max(...b.map((l) => l.length)) < Math.max(...a.map((l) => l.length)) ? b : a));
    }
    const accs = scaleAccidentals(sc);
    const count = accs.marks.length ? [accs.flats && `${accs.flats}♭`, accs.sharps && `${accs.sharps}♯`].filter(Boolean).join(' ') : 'No ♯ or ♭';
    const typeAt = typeLines.map((_, j) => 22 + 17 * j);   // baselines below the root's
    const countAt = typeAt[typeAt.length - 1] + 25;
    const shift = 200 - (countAt + 4 - 22) / 2;   // the block (root's capitals to the count's baseline) centred
    centre = `<g class="cof-centre" aria-hidden="true"><text class="cof-key" x="200" y="${shift.toFixed(1)}">${esc(sc.rootName)}</text>${typeLines.map((l, j) => `<text class="cof-type" x="200" y="${(shift + typeAt[j]).toFixed(1)}">${esc(l)}</text>`).join('')}<text class="cof-count" x="200" y="${(shift + countAt).toFixed(1)}">${esc(count)}</text></g>`;
  }
  const outline = selected >= 0 ? `<path class="cof-sel" d="${cofPath(at.ring, at.i, 1.75)}"/>` : '';
  const focused = els.cofWheel.contains(document.activeElement);
  cof.redrawing = true;   // the focused wedge is replaced: not a focus leaving
  els.cofWheel.setAttribute('aria-label', `Chords around the circle of fifths${sc ? `: ${sc.rootName} ${scaleTitle(sc.def)}` : ''}`);
  els.cofWheel.innerHTML = `<g class="cof-wedges">${paths}</g><g class="cof-labels" aria-hidden="true">${labels}</g>${centre}${outline}<path class="cof-hover" d=""/>`;
  fitCircleLabels();
  fitCircleCentre();
  if (focused) {
    const p = els.cofWheel.querySelector(`path[data-k="${cof.focus}"]`);
    if (p) p.focus({ preventScroll: true });
  }
  cof.redrawing = false;
  showCirclePreview();

  const other = sc && otherRoot(sc.root, sc.spell.root);
  els.cofAlt.disabled = !other;
  setText(els.cofAlt.querySelector('.tx'), other ? noteText(other) : '');
  els.cofAlt.setAttribute('aria-pressed', String(letterOf(state.scale) !== null));
  els.cofAlt.title = other ? `Write the scale's root as ${noteText(other)}` : 'This root has no other name';
  els.cofAlt.setAttribute('aria-label', els.cofAlt.title);
  els.cofTriads.setAttribute('aria-pressed', String(!state.sevenths));
  els.cofSevenths.setAttribute('aria-pressed', String(state.sevenths));
  for (const [btn, dir] of [[els.cofPrev, -1], [els.cofNext, 1]]) {
    const step = sc && circleStep(sc, dir);
    btn.disabled = !sc;
    setText(btn.querySelector('.tx'), step ? step.name : '');
    btn.title = step ? `${step.name} ${scaleTitle(sc.def)}: a fifth ${dir < 0 ? 'lower' : 'higher'}` : 'A fifth lower or higher, once a key is picked';
    btn.setAttribute('aria-label', btn.title);
  }
  const rel = circleRelative(sc);
  els.cofRel.classList.toggle('vanish', !rel);
  els.cofRel.disabled = !rel;
  setText(els.cofRel.querySelector('.tx'), rel ? rel.label : '');
  els.cofRel.title = rel ? `Switch to ${rel.full}${rel.same ? ', the same notes' : ''}` : '';
  renderPlayButton();
}
// The chip strums the selected chord, Play plays the scale; their titles
// say which one Space plays (cof.sound)
function showCircleSound() {
  const ch = currentChord();
  const verb = instrument().piano ? 'Play' : 'Strum';
  els.cofChip.disabled = !ch || !ch.shape;
  if (els.cofChip.disabled) els.cofChip.removeAttribute('aria-label'); else els.cofChip.setAttribute('aria-label', `${verb} ${ch.symbol}`);
  els.cofChip.title = els.cofChip.disabled ? '' : `${verb} ${ch.symbol}${cof.sound === 'chord' ? ' (Space)' : ''}, ${HOLD_HINT}`;
  const playing = Boolean(playingNow('scale'));
  els.cofPlay.disabled = !currentScale();
  els.cofPlay.setAttribute('aria-label', playing ? 'Stop the scale' : 'Play the scale');
  els.cofPlay.title = (playing ? 'Stop' : 'Play the scale, low to high') + (cof.sound === 'scale' && !els.cofPlay.disabled ? ' (Space)' : '');
}
const setCircleSound = (kind) => { cof.sound = kind; showCircleSound(); };
// The wedge a scale note lights: the key's own chord on it (the root's marked
// one, else the outermost), or the outer ring's, which reads as the note
function noteWedge(wedges, pc) {
  const on = [0, 1, 2].map((ring) => wedges.findIndex((w) => w.root === pc && w.ring === ring));
  return on.find((k) => wedges[k].tonic) ?? on.find((k) => wedges[k].own) ?? on[0];
}
// While the circle is open, a strum rings its chip and a scale note its
// wedge, as a sounding note does (ping)
function pingCircleChord() {
  if (els.cof && els.cof.open && !els.cofChip.classList.contains('preview')) ping(els.cofChip);
}
function pingCircleNote(midi) {
  if (!els.cof || !els.cof.open) return;
  const k = noteWedge(cof.wedges, mod12(midi));
  // a copy of the wedge pops above its neighbours, the glow spreading from
  // under it (SVG has no box-shadow)
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  g.setAttribute('class', 'cof-ping');
  g.setAttribute('aria-hidden', 'true');
  const [wedge, label] = ['.cof-w', '.cof-label'].map((c) => els.cofWheel.querySelector(`${c}[data-k="${k}"]`).cloneNode(true));
  const glow = wedge.cloneNode();
  for (const el of [wedge, glow, label]) for (const a of ['data-k', 'role', 'tabindex', 'aria-label', 'aria-pressed']) el.removeAttribute(a);
  glow.setAttribute('class', 'cof-glow');
  g.append(glow, wedge, label);
  glow.addEventListener('animationend', () => g.remove());
  els.cofWheel.insertBefore(g, els.cofWheel.querySelector('.cof-sel, .cof-hover'));
}
// A label wider than its wedge (the rings are narrow on phones) shrinks
// with its wedge's other label, down to 80%
function fitCircleLabels() {
  const inside = (t, ring, i) => {
    const b = t.getBBox();
    const slack = b.height * 0.12;   // the line box's room above and below the letters
    return [[b.x, b.y + slack], [b.x + b.width, b.y + slack], [b.x, b.y + b.height - slack], [b.x + b.width, b.y + b.height - slack]].every(([x, y]) => {
      const dx = x - 200, dy = 200 - y;
      const r = Math.hypot(dx, dy);
      let a = Math.atan2(dx, dy) - i * COF_ARC;
      a = Math.atan2(Math.sin(a), Math.cos(a));
      return r <= COF_R[ring] - 1.5 && r >= COF_R[ring + 1] + 1.5 && Math.abs(a) < COF_ARC / 2 && r * Math.sin(COF_ARC / 2 - Math.abs(a)) >= 1.5;
    });
  };
  for (const g of els.cofWheel.querySelectorAll('.cof-label')) {
    const w = cof.wedges[Number(g.dataset.k)];
    const cy = Number(g.dataset.cy);
    const texts = [...g.children];
    const base = texts.map((t) => [Number(t.getAttribute('font-size')), Number(t.getAttribute('y'))]);
    for (let f = 0.975; f >= 0.8 && !texts.every((t) => inside(t, w.ring, w.i)); f -= 0.025) {
      texts.forEach((t, j) => {
        t.setAttribute('font-size', (base[j][0] * f).toFixed(2));
        t.setAttribute('y', (cy + (base[j][1] - cy) * f).toFixed(1));
      });
    }
  }
}
// The centre's lines inside its circle: all a little smaller if one is not
function fitCircleCentre() {
  const g = els.cofWheel.querySelector('.cof-centre');
  const texts = [...g.children];
  const base = texts.map((t) => parseFloat(getComputedStyle(t).fontSize));
  const fits = () => texts.every((t) => {
    const b = t.getBBox();
    const dy = Math.max(Math.abs(b.y + b.height * 0.15 - 200), Math.abs(b.y + b.height * 0.85 - 200));
    return b.width / 2 <= Math.sqrt(Math.max(0, (COF_R[3] - 8) ** 2 - dy ** 2));
  });
  for (let f = 0.95; f >= 0.75 && !fits(); f -= 0.05) texts.forEach((t, j) => { t.style.fontSize = `${base[j] * f}px`; });
}
// Under the circle: the selected chord, or the wedge under the mouse or
// focused by keyboard (dashed); its numeral left of it, its function right
function showCirclePreview() {
  const sc = currentScale();
  const ch0 = currentChord(), at0 = chordWedge(ch0);
  // the wedge of the selected chord, when it is the chord a tap gives: no preview
  const same = (x) => at0 && x.i === at0.i && x.ring === at0.ring && x.type === ch0.def.id;
  const w = cof.wedges[cof.preview] && !same(cof.wedges[cof.preview]) ? cof.wedges[cof.preview] : null;
  const hover = els.cofWheel.querySelector('.cof-hover');
  if (hover) hover.setAttribute('d', w ? cofPath(w.ring, w.i, 1.75) : '');
  let symbol = '', num = '', fn = '';
  if (w) {
    const def = findChord(w.type);
    symbol = w.symbol;
    num = w.num || (sc && chordNumeral(sc, w.root, def)) || '';
    fn = fitsScale(w.root, def, sc) ? chordFunction(sc, w.root, def) || '' : '';
  } else {
    const ch = currentChord();
    if (ch) {
      symbol = ch.symbol;
      num = (sc && chordNumeral(sc, ch.root, ch.def, letterOf(state.chord))) || '';
      fn = fitsScale(ch.root, ch.def, sc) ? chordFunction(sc, ch.root, ch.def) || '' : '';
    }
  }
  els.cofChip.classList.toggle('empty', !symbol);
  els.cofChip.classList.toggle('preview', Boolean(w));
  els.cofChip.style.fontSize = '';
  setText(els.cofChip.querySelector('.tx'), symbol || 'No chord');
  setText(els.cofNum, num);
  setText(els.cofFn, fn);
  // a long name: the function shortened, then dropped; the chip's text a
  // little smaller; the name itself is never cut
  if (els.cofFn.scrollWidth > els.cofFn.clientWidth) setText(els.cofFn, fn.replace('substitute', 'sub.'));
  if (els.cofFn.scrollWidth > els.cofFn.clientWidth) setText(els.cofFn, '');
  const room = els.cofChip.parentElement.clientWidth - 2 * (els.cofNum.scrollWidth + 12);
  for (let size = 15; els.cofChip.offsetWidth > room && size > 13; size -= 0.5) els.cofChip.style.fontSize = `${size - 0.5}px`;
  if (!symbol || w) fitDashes(els.cofChip.parentElement, '.cof-chip');
}

// The harmonic function of a chord built on one of the key's triads, every
// note in the key: by degree, in major and minor keys only (null otherwise,
// and for harmonic minor's augmented III, which has no settled one).
// (Natural minor's v and ♭VII lack the leading tone: modal dominants.)
const FUNCTIONS = {
  major: ['tonic', 'predominant', 'tonic substitute', 'predominant', 'dominant', 'tonic substitute', 'dominant'],
  minor: ['tonic', 'predominant', 'tonic substitute', 'predominant', 'modal dominant', 'predominant', 'modal dominant'],
  'harmonic-minor': ['tonic', 'predominant', null, 'predominant', 'dominant', 'predominant', 'dominant'],
};
const ROLE_HINT = 'Typical harmonic function. Actual function depends on the surrounding chord progression.';
function chordFunction(sc, root, def) {
  const roles = sc && FUNCTIONS[sc.def.id];
  if (!roles || !listNumeral(sc, root, def)) return null;
  return roles[sc.spell.notes.findIndex((n) => n.pc === mod12(root))] || null;
}
// A chord's Roman numeral in a scale, from its root as the scale spells it,
// measured against the major scale (ii, V, ♭VII; in minor i, ♭III). Case
// from its 3rd (minor lower, major or none upper), then ° ø or +.
function degreeNumeral(sc, n, def) {
  const degree = (n.letter - sc.spell.root.letter + 7) % 7;
  let shift = mod12(n.pc - sc.root) - MAJOR_STEPS[degree];
  if (shift > 6) shift -= 12;
  if (shift < -6) shift += 12;
  const has = (d) => def.degrees.includes(d);
  const minor = has('b3') && !has('3');
  const sign = minor && has('b5') && !has('5') ? (has('b7') ? 'ø' : '°') : has('3') && has('#5') && !has('5') ? '+' : '';
  return accText(shift) + (minor ? ROMAN[degree].toLowerCase() : ROMAN[degree]) + sign;
}
// any chord of 3+ notes (or a power chord) with a non-chromatic scale shown,
// in the scale or not (B♭ in C major: ♭VII); its root as its name spells it
function chordNumeral(sc, root, def, letter = null) {
  if (!sc || sc.def.steps.length >= 12 || (def.steps.length < 3 && def.id !== 'p5')) return '';
  return degreeNumeral(sc, chordSpelling(root, def, letter).root, def);
}
// On a list chip: only for a chord built on one of the scale's triads
// (root, 3rd and 5th as the panel lists them) with every other note in
// the scale too: Dm7 ii, G7 V in C major; not Gsus4 (no 3rd) nor B♭.
function listNumeral(sc, root, def) {
  const has = (d) => def.degrees.includes(d);
  const type = has('3') ? (has('5') ? 'maj' : has('#5') ? 'aug' : null) : has('b3') ? (has('5') ? 'min' : has('b5') ? 'dim' : null) : null;
  if (!type || !sc || !(scaleTriads(sc) || []).some((t) => t.root === mod12(root) && t.type === type)) return '';
  if (!chordTones(root, def).every((t) => sc.set.has(t.pc))) return '';
  return chordNumeral(sc, root, def);
}

const SCALE_TITLES = {
  major: 'major', minor: 'natural minor', blues: 'minor blues scale', 'whole-tone': 'whole tone scale',
  'dim-wh': 'diminished whole-half', 'dim-hw': 'diminished half-whole', chromatic: 'chromatic scale',
  'phrygian-dominant': 'Phrygian dominant', 'lydian-dominant': 'Lydian dominant', altered: 'altered scale',
  'major-blues': 'major blues scale', hirajoshi: 'Hirajoshi scale',
};
const MODE_NAMES = ['Dorian', 'Phrygian', 'Lydian', 'Mixolydian', 'Locrian'];
const scaleTitle = (def) => SCALE_TITLES[def.id] || (MODE_NAMES.includes(def.name) ? def.name : def.name.toLowerCase());
// "C♯ harm. min", "D Dorian": a root and the short name, lower case unless a name
const shortScaleName = (rootName, def) => `${rootName} ${/^[A-Z]/.test(scaleTitle(def)) ? def.short : def.short[0].toLowerCase() + def.short.slice(1)}`;
const scaleInText = (sc) => shortScaleName(sc.rootName, sc.def);

// each note's interval from the root by its spelled degree against the major scale (minor pentatonic: 1 ♭3 4 5 ♭7)
function scaleDegrees(sc) {
  const { notes, root } = sc.spell;
  return notes.map((n) => {
    const d = (n.letter - root.letter + 7) % 7;
    let shift = mod12(n.pc - sc.root) - MAJOR_STEPS[d];
    if (shift > 6) shift -= 12;
    if (shift < -6) shift += 12;
    return accText(shift) + (d + 1);
  });
}

// Scales with exactly the same notes, as people relate them: modes by their
// major and minor scales (D Dorian: C major, A minor), pentatonic and blues
// pairs, harmonic minor and its 5th mode, melodic minor and its jazz modes,
// the double harmonic pair. Symmetric scales list their other roots (C
// whole tone: D E F♯ G♯ B♭); a diminished scale also names the other kind
// from one root. Roots are spelled as the shown scale spells them, but
// white-key accidentals (E♯, C♭) and double accidentals plainly.
const MODE_RELATIVES = ['major', 'minor'];
const RELATIVES = {
  major: ['minor'], minor: ['major'],
  dorian: MODE_RELATIVES, phrygian: MODE_RELATIVES, lydian: MODE_RELATIVES, mixolydian: MODE_RELATIVES, locrian: MODE_RELATIVES,
  'major-pentatonic': ['minor-pentatonic'], 'minor-pentatonic': ['major-pentatonic'],
  'major-blues': ['blues'], blues: ['major-blues'],
  'harmonic-minor': ['phrygian-dominant'], 'phrygian-dominant': ['harmonic-minor'],
  'melodic-minor': ['lydian-dominant', 'altered'], 'lydian-dominant': ['melodic-minor', 'altered'], altered: ['melodic-minor', 'lydian-dominant'],
  'double-harmonic-major': ['double-harmonic-minor'], 'double-harmonic-minor': ['double-harmonic-major'],
  'whole-tone': ['whole-tone'], 'dim-wh': ['dim-wh', 'dim-hw'], 'dim-hw': ['dim-hw', 'dim-wh'],
};
const RELATIVE_FROM = { 'dim-wh': { 'dim-hw': 2 }, 'dim-hw': { 'dim-wh': 10 } };
const RELATIVE_NAMES = { minor: 'minor', 'major-blues': 'major blues', blues: 'minor blues', altered: 'altered', 'whole-tone': 'whole tone', 'dim-wh': 'whole-half', 'dim-hw': 'half-whole' };
function relativeScales(sc) {
  return (RELATIVES[sc.def.id] || []).map((id) => {
    const def = findScale(id);
    const from = RELATIVE_FROM[sc.def.id] && RELATIVE_FROM[sc.def.id][id];
    const roots = def.steps.length !== sc.set.size ? [] : sc.spell.notes.filter((n) => (id !== sc.def.id || n.pc !== mod12(sc.root))
      && (from === undefined || n.pc === mod12(sc.root + from)) && def.steps.every((st) => sc.set.has(mod12(n.pc + st))));
    const plain = (n) => (Math.abs(n.acc) > 1 ? freeNote(n.pc, n.acc < 0) : n);
    // no-break spaces: a line breaks between roots, never in the name or before it
    return roots.length ? `${roots.map((n) => noteText(plain(n))).join(' ')}\u00a0${(RELATIVE_NAMES[id] || scaleTitle(def)).replace(/ /g, '\u00a0')}` : null;
  }).filter(Boolean);
}

// A scale's sharps and flats, as its notes are shown, in key-signature
// order (flats B E A D G C F, then sharps F C G D A E B); a double sharp
// or flat counts twice, as in a key signature.
const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6];   // letter indices
const FLAT_ORDER = [...SHARP_ORDER].reverse();
function scaleAccidentals(sc) {
  const rank = (n) => (n.acc < 0 ? FLAT_ORDER.indexOf(n.letter) : 7 + SHARP_ORDER.indexOf(n.letter));
  const marks = sc.spell.notes.filter((n) => n.acc).sort((a, b) => rank(a) - rank(b));
  const count = (sign) => marks.reduce((sum, n) => sum + (Math.sign(n.acc) === sign ? Math.abs(n.acc) : 0), 0);
  return { flats: count(-1), sharps: count(1), marks };
}
// "2 flats, 1 sharp: B♭ E♭ F♯"
function accidentalsHtml({ flats, sharps, marks }) {
  if (!marks.length) return 'No sharps or flats';
  const counts = [[flats, 'flat'], [sharps, 'sharp']].filter(([n]) => n).map(([n, word]) => `${n} ${word}${n > 1 ? 's' : ''}`);
  return `${counts.join(', ')}: <span class="np-item">${esc(marks.map(noteText).join(' '))}</span>`;
}

// --- 6. Events ---
function init() {
  for (const id of ['instrumentPicker', 'tuningSelect', 'neck', 'tglOctaves', 'tglFlats', 'tglLefty', 'tglAllTones',
    'chordRoot', 'chordType', 'chordInversion', 'chordClear', 'chordSymbol', 'chordName', 'chordMeta', 'chordPosition', 'chordShapeNote',
    'chordAlt', 'chordCapo', 'scaleCapo', 'chordKey', 'chordStrum', 'tonesLabel', 'capoSelect', 'chordTones', 'chordMissing', 'shapeCount', 'groupCount', 'shapePrev', 'shapeNext', 'shapeList',
    'scaleRoot', 'scaleType', 'scaleClear', 'tglScaleAlt', 'tglChordAlt', 'scaleNotes', 'scaleTriads', 'kindTriads', 'kindSevenths', 'cofOpen', 'cof', 'cofClose', 'cofPlay', 'cofAlt', 'cofTriads', 'cofSevenths', 'cofWheel', 'cofNum', 'cofChip', 'cofFn', 'cofPrev', 'cofRel', 'cofNext', 'scaleSymbol', 'scaleName', 'scaleMeta', 'scaleAccs', 'scaleAlt',
    'dockRecent', 'dockRecentList', 'dockRecentClear', 'recentLine', 'recentList', 'recentClear',
    'settings', 'settingsWideSlot', 'settingsNarrowSlot', 'neckHead', 'tuningRow', 'setupHead', 'instWideSlot', 'instNarrowSlot', 'sheet', 'sheetBody', 'sheetClose',
    'dockShapeBar', 'tglScaleOnly', 'tglScaleGroups', 'picker', 'pickerTitle', 'pickerTools', 'pickerBody', 'tunerPitch', 'metroOpen', 'metroTool', 'metroStop', 'metroShown', 'metronome', 'metroClose', 'metroTap', 'metroSlower', 'metroFaster', 'metroBpm', 'metroMarking', 'metroTempo', 'metroMeters', 'metroBeats', 'metroGo', 'tunerOpen', 'tuner', 'tunerClose', 'tunerHead', 'tunerTuning', 'tunerFold', 'tunerStrings', 'tunerView', 'tunerStrip', 'tunerTape', 'tunerLeft', 'tunerRight', 'tunerFine', 'tunerFineTape', 'tunerHint', 'tunerClear', 'tunerMessage', 'tunerMessageTitle', 'tunerMessageText', 'tunerRetry', 'pickerClose', 'dockPrev', 'dockNext', 'dockStrum', 'dockShape', 'dockSymbol', 'dockTab',
    'tabChordValue', 'tabScaleValue', 'tabNeckValue', 'about', 'aboutOpen', 'aboutClose', 'shareOpen', 'settingsOpen', 'shareStatus', 'scalePlay',
    'tuneEdit', 'tuneClose', 'tuneName', 'tuneList', 'tuneReset', 'tuneDone',
    'tuneActions', 'tuneSave', 'tuneNaming', 'tuneSaveName', 'tuneNameCancel', 'tuneNameSave',
    'tuneDelete', 'tuneDeleteClose', 'tuneDeleteName', 'tuneDeleteNotes', 'tuneDeleteCancel', 'tuneDeleteGo',
    'resetAll', 'resetAsk', 'resetWhat', 'resetAskClose', 'resetAskCancel', 'resetAskGo',
    'listClear', 'listClearClose', 'listClearCount', 'listClearNames', 'listClearRecentCount', 'listClearRecentNames', 'listClearRecentGo', 'listClearCancel', 'listClearGo',
    'share', 'shareClose', 'shareNeck', 'shareChord', 'shareScale', 'shareRecent', 'shareGo', 'shareText',
    'linkOpen', 'linkClose', 'linkNeck', 'linkChord', 'linkScale', 'linkList', 'linkKeep', 'linkLoad',
    'groupLine', 'groupPrev', 'groupNext', 'groupList',
    'namer', 'namerOpen', 'namerMute', 'namerUp', 'namerDown', 'namerAlt', 'namerClear', 'namerPrev', 'namerNext', 'namerSymbol', 'namerText', 'namerCaption', 'namerPlay', 'namerCancel', 'namerSelect',
    'quickBar', 'quickInner', 'quickGroupBar', 'quickGroupPrev', 'quickGroupNext', 'quickGroupInfo', 'quickGroupSymbol', 'quickGroupTab', 'quickGroupPlay']) {
    els[id] = document.getElementById(id);
  }
  // A page and script from two versions (an update half arrived, see sw.js):
  // reload once so both match; never run the script on a page it was not
  // made for.
  const RELOADED = 'frettle-reloaded';
  const whole = Object.values(els).every(Boolean);
  try {
    if (whole) sessionStorage.removeItem(RELOADED);
    else if (!sessionStorage.getItem(RELOADED)) {
      sessionStorage.setItem(RELOADED, '1');
      location.reload();
    }
  } catch { }
  if (!whole) return;
  els.dockBar = document.querySelector('.dock-bar');
  els.neckPanel = document.querySelector('.neck-panel');
  els.dockTabs = document.querySelector('.dock-bar .tabs');
  els.panelChord = document.getElementById('panelChord');
  els.panelScale = document.getElementById('panelScale');
  els.chordBar = document.querySelector('.chord-bar');
  els.scaleBar = document.querySelector('.scale-bar');
  els.chordSwitches = document.querySelector('#panelChord .switch-row');
  els.scaleSwitches = document.querySelector('#panelScale .switch-row');
  els.chordHead = document.querySelector('#panelChord .panel-head');
  els.scaleHead = document.querySelector('#panelScale .panel-head');
  els.notesLine = document.querySelector('.notes-line');
  els.tabs = [...document.querySelectorAll('.tab')];
  els.sheetPanels = [...els.sheet.querySelectorAll('.panel[data-tab]')];
  state = loadState();
  ui.chordRoot = state.chord.root;
  for (const r of [...state.list, ...state.recent]) if (r.bass === undefined) r.bass = legacyBass(r);
  sharedBase = storedShared();
  const { root, type } = state.chord;
  const chips = [...state.list, ...state.recent];
  // The chord on screen: shown apart from its chip on the saved shape (if
  // this neck lists it), else as its chip remembers it: the chip with the
  // saved bass (none saved: the root), or its only chip for old saves.
  const looseAt = state.chord.on && state.looseFrets ? currentChord().shapes.findIndex((sh) => fretsText(sh.frets) === state.looseFrets) : -1;
  if (looseAt >= 0) Object.assign(state, { shape: looseAt, loose: true });
  else if (state.chord.on) recallChip(chips.find((r) => sameEntry(r, { root, type, bass: state.chordBass ?? 0 })) || chips.find((r) => r.root === root && r.type === type));
  delete state.chordBass;
  delete state.looseFrets;
  startLink(location.search);

  els.instrumentPicker.addEventListener('click', () => openPicker({
    title: 'Instrument', value: state.instrument,
    groups: [...new Set(INSTRUMENTS.map((i) => i.family))].map((family) => ({
      label: family,
      items: INSTRUMENTS.filter((i) => i.family === family).map((i) => {
        const t = tunedInstrument(i.id, state.tuning[i.id]);
        const flats = t.tuning.custom || t.tuning.saved ? state.flats : Boolean(t.tuning.flats);
        return { value: i.id, label: i.name, sub: i.piano ? keysText(i) : tuningNotes(t.strings, flats, i.id) };
      }),
    })),
    onPick: (v) => {
      if (v === state.instrument) return;
      changeNeck(() => { state.instrument = v; });
      render();
    },
  }));
  // Settings (the gear): theme, left-handed (the real switch moved in, see
  // TOGGLES), reference pitch (setPitch), MIDI input (where supported).
  els.settingsOpen.addEventListener('click', () => {
    openPicker({
      title: 'Settings',
      groups: [],
      foot: `<div id="pitchRow" class="pitch-foot">
        <div class="pref-row"><span class="pref-name">Theme</span><span class="theme-picks">${THEMES.map(([v, label]) =>
          `<button type="button" class="btn small theme-pick" data-theme="${v}" aria-pressed="false"><span class="tx">${label}</span></button>`).join('')}</span></div>
        <div class="pref-row neck-row"><span class="pref-name">Neck</span><span class="pref-slot"></span></div>
        <div class="pitch-grid"><span class="pref-name">Reference pitch</span>
          <button type="button" class="btn small pitch-reset" title="Back to A = ${PITCH_USUAL} Hz" hidden><span class="tx">Reset</span></button>
          <button type="button" class="btn icon" data-pitch="-1" aria-label="Lower" title="Lower by 1 Hz"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 12h12"/></svg></button>
          <span class="pitch-value" aria-live="polite"></span>
          <button type="button" class="btn icon" data-pitch="1" aria-label="Higher" title="Higher by 1 Hz"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 12h12M12 6v12"/></svg></button>
        </div>${navigator.requestMIDIAccess ? `
        <div id="midiRow" class="midi-row"><span class="pref-name">MIDI input</span>
          <button type="button" class="btn small midi-connect"><span class="tx">Connect MIDI</span></button>
        </div>` : ''}
      </div>`,
    });
    const row = document.querySelector('#pitchRow');
    for (const b of row.querySelectorAll('.theme-pick')) b.addEventListener('click', () => setTheme(b.dataset.theme));
    renderTheme();
    row.querySelector('.pref-slot').append(els.tglLefty);
    holdStep(row.querySelector('[data-pitch="-1"]'), () => setPitch(pitchA - 1));
    holdStep(row.querySelector('[data-pitch="1"]'), () => setPitch(pitchA + 1));
    row.querySelector('.pitch-reset').addEventListener('click', () => { setPitch(PITCH_USUAL); row.querySelector('[data-pitch="1"]').focus({ preventScroll: true }); });
    const midiButton = row.querySelector('.midi-connect');
    if (midiButton) midiButton.addEventListener('click', connectMidi);
    renderPitch();
    renderMidi();
  });
  els.tuningSelect.addEventListener('click', openTuningMenu);
  els.tunerOpen.addEventListener('click', openTuner);
  els.tunerClose.addEventListener('click', closeTuner);
  els.tuner.addEventListener('close', tunerClosed);
  els.tuner.addEventListener('click', (e) => { if (e.target === els.tuner) closeTuner(); });
  els.tunerFold.addEventListener('click', foldTuner);
  els.tunerHead.addEventListener('click', (e) => { if (els.tunerHead.classList.contains('folded') && !e.target.closest('button')) foldTuner(); });
  els.tunerClear.addEventListener('click', clearTunerTarget);
  onPress(els.tunerStrings, '[data-s]', (b) => pickTunerString(Number(b.dataset.s)));
  els.tunerRetry.addEventListener('click', startMic);
  window.addEventListener('resize', () => { if (els.tuner.open) measureTuner(); stackInstLabel(); }, { passive: true });
  if (window.ResizeObserver) {
    let headWidth = 0;
    new ResizeObserver(() => { const w = els.neckHead.clientWidth; if (w !== headWidth) { headWidth = w; fitNeckHead(); } }).observe(els.neckHead);
    let panelWidth = 0;
    new ResizeObserver(() => { const w = els.panelChord.clientWidth; if (w !== panelWidth) { panelWidth = w; fitPanelHeads(); } }).observe(els.panelChord);
  } else window.addEventListener('resize', fitNeckHead, { passive: true });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { pillsFor = ''; fitNeckHead(); });
  document.addEventListener('visibilitychange', () => {
    if (!els.tuner.open) return;
    if (document.visibilityState === 'hidden') { if (tunerLive()) { stopMic(); tuner.status = 'paused'; } }
    else if (tuner.status === 'paused') startMic();
  });
  els.metroOpen.addEventListener('click', openMetronome);
  els.metroStop.addEventListener('click', stopMetronome);
  els.metroClose.addEventListener('click', closeMetronome);
  els.metronome.addEventListener('click', (e) => { if (e.target === els.metronome) closeMetronome(); });
  els.metroGo.addEventListener('click', () => (metroOn() ? stopMetronome() : startMetronome()));
  onPress(els.metroTap, null, (b, at) => tapTempo(at));
  holdStep(els.metroSlower, () => setMetroTempo(metro.bpm - 1));
  holdStep(els.metroFaster, () => setMetroTempo(metro.bpm + 1));
  onSlide(els.metroTempo, setMetroTempo);
  els.metroMeters.addEventListener('click', (e) => { const b = e.target.closest('[data-meter]'); if (b) setMetroMeter(b.dataset.meter); });
  els.metroBeats.addEventListener('click', cycleGroups);
  window.addEventListener('resize', fitMetroBeats);
  els.metronome.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const onButton = e.target.closest('button');
    const onSlider = e.target === els.metroTempo;
    if (e.key === ' ' && !onButton) { e.preventDefault(); if (!e.repeat) els.metroGo.click(); }
    else if (e.key === 't' || e.key === 'T') { e.preventDefault(); if (!e.repeat) tapTempo(); }
    else if (!onSlider && (e.key === '+' || e.key === '=' || e.key === 'ArrowUp')) { e.preventDefault(); setMetroTempo(metro.bpm + 1); }
    else if (!onSlider && (e.key === '-' || e.key === '−' || e.key === 'ArrowDown')) { e.preventDefault(); setMetroTempo(metro.bpm - 1); }
  });
  els.tuneList.addEventListener('click', (e) => {
    const step = e.target.closest('[data-step]');
    if (step) { tuneStep(Number(step.dataset.string), Number(step.dataset.step)); return; }
    const reset = e.target.closest('[data-reset]');
    if (reset) {
      const s = Number(reset.dataset.reset);
      const strings = tune.draft.slice();
      strings[s] = tuningsOf(state.instrument)[0].strings[s];
      tuneSet(strings);
      return;
    }
  });
  onPress(els.tuneList, '[data-play]', (note) => { playNote(Number(note.dataset.play)); ping(note); });
  els.tuneReset.addEventListener('click', () => tuneSet(tuningsOf(state.instrument)[0].strings.slice()));
  els.tuneDone.addEventListener('click', () => closeTuneEdit(true));
  els.tuneClose.addEventListener('click', () => closeTuneEdit(false));
  els.tuneEdit.addEventListener('click', (e) => { if (e.target === els.tuneEdit) closeTuneEdit(false); });
  els.tuneEdit.addEventListener('close', () => closeTuneEdit(false));
  els.tuneEdit.addEventListener('cancel', (e) => { if (!els.tuneNaming.hidden) { e.preventDefault(); endNaming(); } });
  els.tuneSave.addEventListener('click', startNaming);
  els.tuneSaveName.addEventListener('input', updateNaming);
  els.tuneNameCancel.addEventListener('click', endNaming);
  els.tuneNaming.addEventListener('submit', (e) => { e.preventDefault(); saveTune(); });
  els.tuneDeleteGo.addEventListener('click', deleteTuning);
  els.tuneDeleteCancel.addEventListener('click', closeDeleteTuning);
  els.tuneDeleteClose.addEventListener('click', closeDeleteTuning);
  els.tuneDelete.addEventListener('click', (e) => { if (e.target === els.tuneDelete) closeDeleteTuning(); });
  els.tuneDelete.addEventListener('close', () => { deleting = null; });

  for (const [id, key] of TOGGLES) {
    els[id].addEventListener('click', () => {
      state[key] = !state[key];
      render();
    });
  }
  for (const [btn, sevenths] of [[els.kindTriads, false], [els.kindSevenths, true], [els.cofTriads, false], [els.cofSevenths, true]]) {
    btn.addEventListener('click', () => {
      if (btn.closest('#cof')) cof.sound = 'chord';
      state.sevenths = sevenths;
      render();
    });
  }

  setupNeckTaps();
  showTheme();
  if (lightSystem) lightSystem.addEventListener('change', showTheme);
  resumeMidi();
  startAudioEarly();
  onPress(els.chordTones, '[data-midi]', (card) => {
    playNote(Number(card.dataset.midi));
    ping(card.querySelector('.np-deg'));
    if (card.dataset.key !== undefined) flashKey(card.dataset.key); else flashCell(card.dataset.s, card.dataset.f);
    keepChord();
  });
  // Strum buttons: tap strums, hold arpeggiates (onHold: sounds on release
  // or once held long enough; a swipe plays nothing). The dock's button plays
  // what its stepper shows (ui.dockMode); the groups' stepper plays the group
  // on press (onPress).
  onHold(els.chordStrum, strumTapped, arpeggiate);
  onHold(els.dockStrum, () => (ui.dockMode === 'group' ? playGroup() : strumTapped()), () => (ui.dockMode === 'group' ? playGroup() : arpeggiate()));
  onPress(els.quickGroupPlay, null, playGroup);

  els.namerOpen.addEventListener('click', openNamer);
  els.namerSelect.addEventListener('click', () => closeNamer(true));
  els.namerCancel.addEventListener('click', () => closeNamer(false));
  els.namerClear.addEventListener('click', namerClear);
  els.namerUp.addEventListener('click', () => namerMove(namerUpStep()));
  els.namerDown.addEventListener('click', () => namerMove(-namerUpStep()));
  els.namerPrev.addEventListener('click', () => namerStep(-1));
  els.namerNext.addEventListener('click', () => namerStep(1));
  els.namerMute.addEventListener('click', () => { state.muteTaps = !state.muteTaps; render(); });
  els.namerAlt.addEventListener('click', () => {
    const r = namerReadings()[naming.pick];
    const other = r && otherRoot(r.root, ownChordSpelling(r.root, r.def).root);
    if (!other) return;
    Object.assign(naming, namerLetter(r) !== null ? { letter: null, letterRoot: null, letterAt: 0 } : { letter: other.letter, letterRoot: mod12(r.root), letterAt: nameShift() });
    render();
  });
  const toggleScaleAlt = () => {
    const sc = currentScale();
    const other = sc && otherRoot(sc.root, sc.spell.root);
    if (!other) return;
    Object.assign(state.scale, letterPair(letterOf(state.scale) !== null ? null : other.letter));
    render();
  };
  els.tglScaleAlt.addEventListener('click', toggleScaleAlt);

  els.cofOpen.addEventListener('click', openCircle);
  els.cofClose.addEventListener('click', closeCircle);
  els.cof.addEventListener('click', (e) => { if (e.target === els.cof) closeCircle(); });
  els.cofAlt.addEventListener('click', () => { cof.sound = 'scale'; toggleScaleAlt(); });
  onPress(els.cofPlay, null, () => { setCircleSound('scale'); playScale(); });
  onHold(els.cofChip, () => { setCircleSound('chord'); strumTapped(); }, () => { setCircleSound('chord'); arpeggiate(); });
  for (const [btn, dir] of [[els.cofPrev, -1], [els.cofNext, 1]]) {
    btn.addEventListener('click', () => {
      const sc = currentScale();
      if (!sc) return;
      cof.sound = 'scale';
      Object.assign(state.scale, letterPair(null), { root: circleStep(sc, dir).root });
      render();
    });
  }
  els.cofRel.addEventListener('click', () => {
    const rel = circleRelative(currentScale());
    if (!rel) return;
    cof.sound = 'scale';
    Object.assign(state.scale, { on: true, root: rel.root, type: rel.type }, letterPair(rel.letter));
    render();
  });
  // a tap selects the wedge's chord; with no scale, it also picks its key
  const pickWedge = (k) => {
    let w = cof.wedges[k];
    if (!w) return;
    cof.focus = k;
    cof.sound = 'chord';
    if (!state.scale.on) {
      Object.assign(state.scale, { on: true, ...wedgeKey(w) }, letterPair(null));
      w = circleWedges(currentScale(), state.sevenths)[k];   // its chord in that key: a 7th with 7ths on
      if (!menuOutcome(w.root, findChord(w.type)).fresh) { render(); return; }   // the chord already shown: only the key is new
    }
    updateChord({ root: w.root, type: w.type });
  };
  els.cofWheel.addEventListener('click', (e) => {
    const p = e.target.closest('[data-k]');
    if (p) pickWedge(Number(p.dataset.k));
  });
  // the mouse over a wedge, or the keyboard on one: its chord previewed. A
  // keyboard preview ends with the focus; a mouse one when the mouse leaves
  // (not when a click or a redraw moves the focus)
  const preview = (k, by) => { cof.previewBy = by; if (cof.preview !== k) { cof.preview = k; showCirclePreview(); } };
  els.cofWheel.addEventListener('pointerover', (e) => {
    const p = e.target.closest('[data-k]');
    if (e.pointerType === 'mouse') preview(p ? Number(p.dataset.k) : -1, 'mouse');
  });
  els.cofWheel.addEventListener('pointerleave', () => { if (cof.previewBy === 'mouse') preview(-1, null); });
  els.cofWheel.addEventListener('focusin', (e) => {
    const p = e.target.closest('[data-k]');
    if (p && p.matches(':focus-visible')) preview(Number(p.dataset.k), 'key');
  });
  els.cofWheel.addEventListener('focusout', (e) => {
    if (cof.previewBy === 'key' && !els.cofWheel.contains(e.relatedTarget) && !cof.redrawing) preview(-1, null);
  });
  // ← → anywhere in the popup: the key a fifth lower or higher, as its
  // arrow buttons. In the circle, ↑ ↓ step through the scale's chords (in
  // the scale's order; without any, round the outer ring), Enter selects
  // (Space plays, see circleSpace).
  els.cof.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    cof.focus = -1;
    (e.key === 'ArrowLeft' ? els.cofPrev : els.cofNext).click();
  });
  els.cofWheel.addEventListener('keydown', (e) => {
    const p = e.target.closest('[data-k]');
    if (!p || e.altKey || e.ctrlKey || e.metaKey) return;
    const k = Number(p.dataset.k);
    if (e.key === 'Enter') { e.preventDefault(); if (!e.repeat) pickWedge(k); return; }
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const own = cof.wedges.map((w, j) => j).filter((j) => cof.wedges[j].own).sort((a, b) => cof.wedges[a].step - cof.wedges[b].step);
    const path = own.length ? own : cof.wedges.map((w, j) => j).filter((j) => cof.wedges[j].ring === 0);
    const at = path.indexOf(k);
    const next = path[at < 0 ? 0 : (at + (e.key === 'ArrowDown' ? 1 : path.length - 1)) % path.length];
    p.tabIndex = -1;
    const q = els.cofWheel.querySelector(`path[data-k="${next}"]`);
    q.tabIndex = 0;
    cof.focus = next;
    q.focus();
  });
  els.tglChordAlt.addEventListener('click', () => {
    const ch = currentChord();
    const other = ch && !scaleRootName(ch.root) && otherRoot(ch.root, ch.spell.root);
    if (!other) return;
    Object.assign(state.chord, letterPair(letterOf(state.chord) !== null ? null : other.letter));
    keepLetter(recentEntry());
    render();
  });
  onHold(els.namerPlay, strumTapped, arpeggiate);

  for (const list of [els.dockRecentList, els.recentList]) {
    let pressed = null;
    list.addEventListener('pointerdown', (e) => { pressed = e.target.closest('[data-remove], [data-pin]'); }, true);
    list.addEventListener('click', (e) => {
      const side = e.target.closest('[data-remove], [data-pin]');
      if (side) {
        if (e.detail !== 0 && side !== pressed) return;
        if (side.dataset.remove !== undefined) unpinChord(Number(side.dataset.remove));
        else pinChord(Number(side.dataset.pin));
        return;
      }
      const chip = e.target.closest('[data-i], [data-r]');
      if (chip) playChip(chip.dataset.i !== undefined ? state.list[Number(chip.dataset.i)] : state.recent[Number(chip.dataset.r)]);
    });
  }
  for (const list of [els.dockRecentList, els.recentList]) {
    setupChipDrag(list);
    list.addEventListener('scroll', () => scrollHint(list), { passive: true });
    if (window.ResizeObserver) new ResizeObserver(() => { scrollHint(list); fitDashes(list); }).observe(list);
  }
  els.dockRecentClear.addEventListener('click', askClearRecent);
  els.recentClear.addEventListener('click', askClearRecent);
  els.resetAll.addEventListener('click', askReset);
  els.resetAskGo.addEventListener('click', resetAll);
  els.resetAskCancel.addEventListener('click', closeReset);
  els.resetAskClose.addEventListener('click', closeReset);
  els.resetAsk.addEventListener('click', (e) => { if (e.target === els.resetAsk) closeReset(); });
  els.listClearGo.addEventListener('click', clearRecent);
  els.listClearRecentGo.addEventListener('click', clearRecentOnly);
  els.listClearCancel.addEventListener('click', closeClearRecent);
  els.listClearClose.addEventListener('click', closeClearRecent);
  els.listClear.addEventListener('click', (e) => { if (e.target === els.listClear) closeClearRecent(); });

  const dockGroups = () => ui.dockMode === 'group';
  els.dockPrev.addEventListener('click', () => (dockGroups() ? selectGroup(ui.group - 1) : stepShape(-1)));
  els.dockNext.addEventListener('click', () => (dockGroups() ? selectGroup(ui.group + 1) : stepShape(1)));
  els.dockShape.addEventListener('click', () => showPanel(dockGroups() ? 'scale' : 'chord'));
  els.quickGroupPrev.addEventListener('click', () => selectGroup(ui.group - 1));
  els.quickGroupNext.addEventListener('click', () => selectGroup(ui.group + 1));
  els.quickGroupInfo.addEventListener('click', () => showPanel('scale'));
  // Using anything in a panel or stepper (a menu, Strum, Play, a switch...)
  // makes its subject (chord or groups) what is acted on, as its arrows do:
  // the arrow keys and Space then take it and the neck brings it into view
  // (noteFocus). Applied after the press ends (a scrolling swipe is no press)
  // and after its own click and drawing, only when the other had the focus;
  // from the keyboard, on its click.
  const actOn = (kind) => {
    if (naming || ui.focus === kind) return;
    setTimeout(() => {
      if (naming || ui.focus === kind || (kind === 'chord' ? !currentChord() : !ui.groups.length)) return;
      if (kind === 'chord') ui.reveal = true;
      else ui.revealGroup = true;
      render();
    });
  };
  let pressed = null;
  const watchUse = (box, kind) => {
    box.addEventListener('pointerdown', (e) => { if (e.button <= 0) pressed = kind(e); }, true);
    box.addEventListener('click', (e) => { if (e.detail === 0) actOn(kind(e)); }, true);
  };
  for (const [box, kind] of [[els.panelChord, 'chord'], [els.dockRecent, 'chord'], [els.quickGroupBar, 'group']]) watchUse(box, () => kind);
  // the scale's chords (and their Triads / 7ths switch) pick a chord, so they
  // count as chord controls (else → after one would step a shape or a group
  // depending on earlier clicks)
  watchUse(els.panelScale, (e) => (e.target.closest('#scaleTriads, .chord-kinds') ? 'chord' : 'group'));
  watchUse(els.dockShapeBar, () => (dockGroups() ? 'group' : 'chord'));
  window.addEventListener('pointerup', () => { if (pressed) actOn(pressed); pressed = null; }, true);
  window.addEventListener('pointercancel', () => { pressed = null; }, true);
  for (const tab of els.tabs) tab.addEventListener('click', () => openTab(tab.dataset.tab));
  setupSheetDrag();
  setupFolds();
  setupInfoFit();
  setupDockTouch();

  const relayout = () => {
    placeSettings();
    if (isWide()) ui.tab = null;
    render();
    requestAnimationFrame(refocus);
  };
  if (wideMedia.addEventListener) wideMedia.addEventListener('change', relayout);
  else wideMedia.addListener(relayout);
  if (window.ResizeObserver) {
    new ResizeObserver(() => { drawGroups(); fitScroll(); queueStrip(); }).observe(els.neck);
    new ResizeObserver(() => fitScroll()).observe(els.neck.parentElement);
  }
  window.addEventListener('scroll', queueStrip, { passive: true });
  window.addEventListener('resize', queueStrip, { passive: true });
  window.addEventListener('resize', () => { if (els.picker.open) peekPicker(); }, { passive: true });
  els.neck.parentElement.addEventListener('scroll', queueStrip, { passive: true });

  // Moving the capo keeps the chord and shows its first shape from the capo
  // (named from the capo: the same shape and name, see moveCapo). The Names
  // from capo switch on the title row leaves the menu open.
  const openCapo = () => openPicker({
    title: 'Capo', layout: 'roots', value: capo(),
    groups: [
      { items: [{ value: 0, label: 'No capo', cls: 'none', style: 'grid-column: 1 / -1' }] },
      { label: 'Fret where the capo sits', items: Array.from(
        { length: maxCapo(state.instrument) },
        (_, i) => ({ value: i + 1, label: String(i + 1) })) },
    ],
    tools: capoSwitch(),
    onPick: (v) => {
      if (!Number(v) && capo()) ui.groupAt = null;
      moveCapo(Number(v));
      render();
    },
    onToggle: () => {   // only the switch changes; the menu and its focus stay
      state.nameFromCapo = !state.nameFromCapo;
      render();
    },
  });
  els.capoSelect.addEventListener('click', openCapo);

  const clearChord = () => { chordOff(); ui.tab = null; render(); };
  const clearScale = () => {
    const wasOpen = ui.tab !== null;
    scaleOff();
    ui.tab = null;
    render();
    if (wasOpen) revealFocus();
  };

  // Root and type buttons open the picker. A root alone never turns a chord
  // or scale on: "None" in the type menu means off.
  els.chordRoot.addEventListener('click', () => openPicker({
    title: 'Chord root', layout: 'roots', value: state.chord.root,
    note: state.chord.on ? fitsNote(currentScale()) : rootNote(currentScale()),
    noteNone: 'No root fits this chord type and scale',
    // a root the shown scale names: that name alone; with a chord on, the
    // name the pick will have (menuOutcome)
    groups: rootItems((pc) => {
      const named = scaleRootName(pc);
      if (named) return [named, null];
      if (!state.chord.on) return typedLines(pc, null, true);
      const def = findChord(state.chord.type);
      const used = ownChordSpelling(pc, def, menuOutcome(pc, def).letter).root;
      return [used, otherRoot(pc, used)];
    },
      state.chord.on ? (pc) => fitsScale(pc, findChord(state.chord.type), currentScale()) : (pc) => inScale(pc, currentScale())),
    onPick: (v) => {
      const root = Number(v);
      if (state.chord.on) updateChord({ root });
      else { state.chord.root = root; render(); }
    },
  }));
  els.chordType.addEventListener('click', () => openPicker({
    title: 'Chord type', note: fitsNote(currentScale()), noteNone: 'No chord type fits this root and scale',
    groups: [{ items: [{ value: '', label: 'None', sub: 'Hide the chord', cls: 'none' }] }, ...CHORDS.map((g) => ({
      label: g.group,
      items: g.items.map((c) => ({
        value: c.id,
        label: c.name,
        // as the pick will have it (menuOutcome): root name, notes (optional ones
        // in brackets) on this instrument, with the bass it will get
        ...(() => {
          const out = menuOutcome(state.chord.root, c);
          const spell = chordSpelling(state.chord.root, c, out.letter);
          const optional = optionalTones(c, String(out.bass), Boolean(instrument().piano));
          return { tag: noteText(spell.root) + c.symbol, sub: spell.notes.map((n, i) => (optional.has(i) ? `(${noteText(n)})` : noteText(n))).join(' ') };
        })(),
        cls: fitsScale(state.chord.root, c, currentScale()) ? 'fits' : '',
      })),
    }))],
    value: state.chord.on ? state.chord.type : '',
    onPick: (v) => (v ? updateChord({ type: v }) : clearChord()),
  }));
  els.scaleRoot.addEventListener('click', () => openPicker({
    title: 'Scale root', layout: 'roots', value: state.scale.root,
    groups: rootItems((pc) => {
      if (!state.scale.on || pc !== state.scale.root) return typedLines(pc, state.scale.on ? findScale(state.scale.type) : null);
      const used = scaleSpelling(pc, findScale(state.scale.type)).root;
      return [used, otherRoot(pc, used)];
    }),
    onPick: (v) => {
      if (Number(v) !== state.scale.root) Object.assign(state.scale, letterPair(null));
      state.scale.root = Number(v);
      render();
    },
  }));
  els.scaleType.addEventListener('click', () => openPicker({
    title: 'Scale type',
    groups: [{ items: [{ value: '', label: 'None', sub: 'Hide the scale', cls: 'none' }] }, ...SCALES.map((g) => ({
      label: g.group,
      items: g.items.map((sc) => ({
        value: sc.id,
        label: sc.name,
        sub: sc.steps.length >= 12 ? 'All 12 notes' : scaleSpelling(state.scale.root, sc).notes.map(noteText).join(' '),
      })),
    }))],
    value: state.scale.on ? state.scale.type : '',
    onPick: (v) => {
      if (!v) { clearScale(); return; }
      Object.assign(state.scale, { type: v, on: true });
      render();
    },
  }));
  els.pickerBody.addEventListener('click', (e) => {
    const remove = e.target.closest('[data-remove]');
    if (remove) { if (pickerRemove) pickerRemove(remove.dataset.remove); return; }
    const pick = e.target.closest('.pick');
    if (!pick) return;
    const handler = pickerPick;
    closePicker();
    if (handler) handler(pick.dataset.value);
  });
  els.pickerClose.addEventListener('click', closePicker);
  els.pickerTools.addEventListener('click', (e) => { if (e.target.closest('[data-toggle]') && pickerToggle) pickerToggle(); });
  els.shareOpen.addEventListener('click', openShare);
  els.shareClose.addEventListener('click', closeShare);
  els.share.addEventListener('click', (e) => { if (e.target === els.share) closeShare(); });
  for (const [btn, key] of [[els.shareNeck, 'neck'], [els.shareChord, 'chord'], [els.shareScale, 'scale'], [els.shareRecent, 'list']]) {
    btn.addEventListener('click', () => { state.share[key] = !state.share[key]; saveState(); renderShare(); });
  }
  els.shareGo.addEventListener('click', shareLink);
  els.shareText.addEventListener('click', shareTextOnly);
  for (const [btn, key] of [[els.linkNeck, 'neck'], [els.linkChord, 'chord'], [els.linkScale, 'scale'], [els.linkList, 'recent']]) {
    btn.addEventListener('click', () => { pendingLink.parts[key] = !pendingLink.parts[key]; renderLinkPopup(); });
  }
  els.linkLoad.addEventListener('click', () => closeLink(true));
  els.linkKeep.addEventListener('click', () => closeLink(false));
  els.linkClose.addEventListener('click', () => closeLink(false));
  els.linkOpen.addEventListener('click', (e) => { if (e.target === els.linkOpen) closeLink(false); });
  els.linkOpen.addEventListener('close', () => closeLink(false));
  onPress(els.scalePlay, null, playScale);
  onPress(els.scaleNotes, '.scale-note', (note) => playScaleNote(Number(note.dataset.i)));
  els.aboutOpen.addEventListener('click', () => { if (els.about.showModal) els.about.showModal(); else els.about.setAttribute('open', ''); });
  const closeAbout = () => { if (els.about.close) els.about.close(); else els.about.removeAttribute('open'); };
  els.aboutClose.addEventListener('click', closeAbout);
  els.about.addEventListener('click', (e) => { if (e.target === els.about) closeAbout(); });
  els.picker.addEventListener('click', (e) => { if (e.target === els.picker) closePicker(); });
  els.chordInversion.addEventListener('click', () => {
    const def = findChord(state.chord.type);
    const spell = chordSpelling(state.chord.root, def, letterOf(state.chord));
    openPicker({
      title: 'Inversion', value: inversionFor(def),
      groups: [{ items: [
        ...chordTones(state.chord.root, def).map((t, i) => ({
          value: String(i),
          label: INVERSION_NAMES[i],
          tag: noteText(spell.notes[i]),
          sub: i === 0 ? 'Root in the bass' : `${fmtDeg(t.deg)} in the bass`,
        })),
        { value: 'any', label: 'Any bass note', sub: 'Any inversion' },
      ] }],
      onPick: (v) => {
        if (v === inversionFor(def)) return;   // picked again: the shape stays
        state.inversion[state.instrument] = v;
        updateChord({});
      },
    });
  });
  els.chordClear.addEventListener('click', clearChord);
  els.shapePrev.addEventListener('click', () => stepShape(-1));
  els.shapeNext.addEventListener('click', () => stepShape(1));
  els.shapeList.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-shape]');
    if (chip) selectShape(Number(chip.dataset.shape));
  });
  els.groupPrev.addEventListener('click', () => selectGroup(ui.group - 1));
  els.groupNext.addEventListener('click', () => selectGroup(ui.group + 1));
  els.groupList.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-group]');
    if (chip) selectGroup(Number(chip.dataset.group));
  });

  els.scaleClear.addEventListener('click', clearScale);
  els.scaleTriads.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-type]');
    if (chip) updateChord({ root: Number(chip.dataset.root), type: chip.dataset.type });
  });

  // ← / → step the shapes, Space strums, Escape closes the open sheet; with
  // no chord, or the groups last acted on (keysOnGroups), they step and play
  // the groups. Space acts on press, once per press. It is left to a focused
  // button only while navigating by keyboard (Tab): a button focused by a
  // click or tap (Strum, a switch, a menu button a popup returns focus to)
  // would otherwise take it.
  // A control focused by keyboard is scrolled fully into view with its ring
  // (its row, popup or page scrolls just enough; the room is the controls'
  // scroll-margin in styles.css). Taps and clicks scroll nothing.
  // Keyboard navigation: Tab, or an arrow (Home, End...) that moved focus;
  // not a shortcut (Space, Escape, T) nor a click or tap. html.keyboard shows
  // the focus rings (styles.css) only then.
  let keyboardFocus = false;
  const setKeyboardFocus = (on) => { keyboardFocus = on; document.documentElement.classList.toggle('keyboard', on); };
  const MOVE_KEYS = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);
  let moveKeyAt = -Infinity;
  document.addEventListener('pointerdown', () => { setKeyboardFocus(false); moveKeyAt = -Infinity; }, true);
  document.addEventListener('keydown', (e) => {
    if (!MOVE_KEYS.has(e.key)) return;
    moveKeyAt = performance.now();
    if (e.key === 'Tab') setKeyboardFocus(true);
  }, true);
  document.addEventListener('focusin', (e) => {
    if (!focusRestoring && performance.now() - moveKeyAt < 250) setKeyboardFocus(true);   // an arrow just pressed moved the focus; not when keepFocus only restored it
    if (keyboardFocus && e.target.matches && e.target.matches(':focus-visible')) e.target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, true);
  const popupOpen = () => !!document.querySelector('dialog[open]');
  const spaceStrums = (e) => e.key === ' ' && !popupOpen() && !e.altKey && !e.ctrlKey && !e.metaKey &&
    !e.target.closest('input, textarea') && !(e.target.closest('button') && keyboardFocus);
  // In the circle, Space plays what was acted on last there (cof.sound):
  // the chord, as below, or the scale (at once; again stops it)
  const circleSpace = (e) => e.key === ' ' && els.cof.open && !e.altKey && !e.ctrlKey && !e.metaKey &&
    !(e.target.closest('button') && keyboardFocus);
  // Space, like a strum button (onHold): a tap strums on release, a hold
  // (HOLD_MS) arpeggiates, a press while that plays stops it. When the keys
  // step the groups: the group, at once.
  let spaceHold = null;
  const spaceDown = () => {
    if (spaceHold) return;
    if (playingNow('arp')) { stopArpeggio(); spaceHold = { stopped: true }; return; }
    spaceHold = { timer: setTimeout(() => { spaceHold = { stopped: true }; arpeggiate(); }, HOLD_MS) };
  };
  const spaceUp = () => {
    const press = spaceHold;
    spaceHold = null;
    if (press && !press.stopped) { clearTimeout(press.timer); strumTapped(); }
  };
  window.addEventListener('blur', () => { if (spaceHold) clearTimeout(spaceHold.timer); spaceHold = null; });
  document.addEventListener('keyup', (e) => {
    if (!spaceStrums(e) && !circleSpace(e)) return;
    e.preventDefault();
    spaceUp();
  });
  document.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (circleSpace(e)) {
      e.preventDefault();
      if (!e.repeat) { if (cof.sound === 'scale') playScale(); else spaceDown(); }
      return;
    }
    if (popupOpen()) return;
    if (keyboardFocus && e.target === els.neck.parentElement && /^(Arrow|Home$|End$|Page)/.test(e.key)) return;
    if (naming) {
      if (e.key === 'Escape') { e.preventDefault(); closeNamer(false); return; }
      if (spaceStrums(e)) { e.preventDefault(); if (!e.repeat) spaceDown(); }
      else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.target.closest('input, textarea')) {
        e.preventDefault();
        namerStep(e.key === 'ArrowRight' ? 1 : -1);
      }
      return;
    }
    if (e.key === 'Escape' && ui.tab) { e.preventDefault(); openTab(null); return; }   // cancelled, so it is not also a close request (watchClose)
    if (e.target.closest('input, textarea')) return;
    if (spaceStrums(e)) {
      e.preventDefault();
      if (!e.repeat) { if (keysOnGroups()) playGroup(); else spaceDown(); }
      return;
    }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const step = e.key === 'ArrowRight' ? 1 : -1;
    const ch = currentChord();
    if (keysOnGroups(ch)) {
      if (ui.groups.length > 1) { e.preventDefault(); selectGroup(ui.group + step); }
      return;
    }
    if (!ch || ch.shapes.length < 2) return;
    e.preventDefault();
    selectShape(ch.index + step);
  });

  placeSettings();
  render();
  if (pendingLink) openLinkPopup();
  keepScreenOn();
  installable();
  setupInstallTip();
}

// Keep the screen on while Frettle is open (handy on a music stand). The
// browser drops the lock when the page is hidden, so it is requested again
// when visible, and on taps where a user gesture is required.
let wakeLock = null;
async function keepScreenOn() {
  if (!('wakeLock' in navigator) || wakeLock || document.visibilityState !== 'visible') return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => { wakeLock = null; });
  } catch {
  }
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', keepScreenOn);
  window.addEventListener('storage', (e) => { if (e.key === STORAGE_KEY) syncShared(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncShared(); });
  document.addEventListener('pointerdown', keepScreenOn);
}

function installable() {
  if (!('serviceWorker' in navigator) || !location.protocol.startsWith('http')) return;
  navigator.serviceWorker.register('sw.js').catch(() => { });
}

// Suggest installing, gently: only where possible (not in another app's
// browser), not if already installed, and only after a minute on screen
// and a few taps this visit, at a pause. It stays until answered. "Not
// now": asked once more a week or more later; then never again. "Install":
// the browser's own prompt where offered, else this browser's steps.
const INSTALL_KEY = 'frettle-install-tip';
const INSTALL_AFTER = 60;
const INSTALL_TAPS = 6;
const INSTALL_PAUSE = 3000;
const INSTALL_AGAIN = 7 * 24 * 3600 * 1000;
function setupInstallTip() {
  const tip = document.getElementById('installTip');
  const text = document.getElementById('installText');
  const later = document.getElementById('installLater');
  const now = document.getElementById('installNow');
  // ?install-tip shows it at once, ignoring and keeping no answer (for testing)
  const trying = new URLSearchParams(location.search).has('install-tip');
  const read = () => { try { return JSON.parse(localStorage.getItem(INSTALL_KEY)) || {}; } catch { return {}; } };
  const write = (v) => { if (trying) return; try { localStorage.setItem(INSTALL_KEY, JSON.stringify(v)); } catch { } };
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (standalone && !trying) { write({ ...read(), installed: true }); return; }
  let offer = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e; });   // suppress its banner: this tip shows later instead
  window.addEventListener('appinstalled', () => { write({ ...read(), installed: true }); tip.hidden = true; });

  // Manual install steps, or null when impossible without the browser's own
  // prompt. In-app browsers (Instagram, Facebook...) cannot add to the home
  // screen; on iPhone they lack "Safari" in the UA or add their own token.
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const inApp = /FBAN|FBAV|Instagram|Line\/|MicroMessenger|Snapchat|TikTok|musical_ly|Bytedance|Pinterest|LinkedInApp|GSA\/|; wv\)/.test(ua) || (ios && !/Safari\//.test(ua));
  const macSafari = !ios && /Macintosh/.test(ua) && /Version\/(\d+)/.test(ua) && Number(ua.match(/Version\/(\d+)/)[1]) >= 17 && /Safari/.test(ua) && !/Chrome|Chromium|Edg|Firefox|OPR/.test(ua);
  const SHARE_ICON = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>';
  const steps = inApp ? null
    : ios ? `Tap ${SHARE_ICON} Share, then “More” (if shown), then “Add to Home Screen”.`
      : macSafari ? 'In the menu bar: File, then “Add to Dock”.'
        : /Android/.test(ua) && /Firefox/.test(ua) ? 'Open the menu (⋮), then “Install”.'
          : trying ? 'Open the browser’s menu, then “Install” or “Add to Home Screen”.'
            : null;

  const due = () => {
    const v = read();
    if (v.installed || (v.declined || 0) >= 2) return false;
    return !v.declined || Date.now() - (v.at || 0) >= INSTALL_AGAIN;
  };
  if (!due() && !trying) return;
  // already installed? Only Chrome and Edge can tell (manifest.json related_applications)
  let installed = false;
  if (navigator.getInstalledRelatedApps) {
    navigator.getInstalledRelatedApps().then((apps) => {
      if (apps.length) { installed = true; write({ ...read(), installed: true }); }
    }).catch(() => { });
  }
  const answer = () => {
    const v = read();
    write({ ...v, declined: (v.declined || 0) + 1, at: Date.now() });
    tip.hidden = true;
  };
  later.addEventListener('click', answer);
  now.addEventListener('click', async () => {
    if (offer) {
      const asked = offer;
      offer = null;   // the browser's prompt can only be used once
      asked.prompt();
      const { outcome } = await asked.userChoice.catch(() => ({ outcome: 'dismissed' }));
      if (outcome === 'accepted') { write({ ...read(), installed: true }); tip.hidden = true; } else answer();
      return;
    }
    text.innerHTML = `<strong>How to install</strong><span>${steps}</span>`;
    later.hidden = true;
    now.textContent = 'Done';
    now.classList.remove('primary');
    now.onclick = answer;
  }, { once: true });
  if (trying) { tip.hidden = false; return; }

  let seconds = 0;
  let taps = 0;
  let lastTap = 0;
  const tap = () => { taps++; lastTap = performance.now(); };
  document.addEventListener('pointerdown', tap, true);
  document.addEventListener('keydown', tap, true);
  const tick = setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    seconds++;
    if (installed) { clearInterval(tick); return; }
    if (seconds < INSTALL_AFTER || taps < INSTALL_TAPS || performance.now() - lastTap < INSTALL_PAUSE) return;
    if (document.querySelector('dialog[open]') || !(offer || steps)) return;
    clearInterval(tick);
    document.removeEventListener('pointerdown', tap, true);
    document.removeEventListener('keydown', tap, true);
    tip.hidden = false;
  }, 1000);
}

// Reveal the page (remove html.booting) once the accidentals font is in and
// the layout-fitting code has run (two frames later), also if init throws.
if (typeof document !== 'undefined') {
  const show = () => requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.remove('booting')));
  loadTakes();   // downloads while the page is drawn
  try { init(); } finally {
    if (document.fonts && document.fonts.load) document.fonts.load('1em "Frettle Accidentals"', '\u266F').then(show, show);
    else show();
  }
}

if (typeof module !== 'undefined') {
  module.exports = {
    detectPitch, hzMidi, midiHz, metroClick, meterLevels, tempoName, METERS,
    INSTRUMENTS, TUNINGS, tunedInstrument, findInstrument, startFret, shapePitch, PIANO_LOW, PIANO_KEYS,
    ALL_CHORDS, findChord, chordTones, findShapes, pianoShapes, barresFor, fingersFor, tabOf,
    shapeCandidates, pickShapes, chartShape, SHAPE_WEIGHTS,
    ALL_SCALES, spellScale, spellChord, rootNames, noteText, pitchText, plainNote,
    readChord, noteToken, ownChordSpelling,
    nameChord, describeChord, customChord, chordOf, degreesOver, intervalOf, intervalDegree,
    scaleGroups, groupsFor: scaleGroups, REACH, MAX_FINGERS, mergeShared, loadState, sharedForm, SAVE_VERSION };
}
