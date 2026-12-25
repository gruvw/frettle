'use strict';

// --- 4. Sound ---
// Notes are rebuilt from recorded ones (rebuildNote): a piano's for keyboards,
// a bass's for basses, a banjo's for banjos, a nylon guitar's for the other
// strings. Each pitch is computed once and cached, ahead of time in a worker
// when possible (warmUp).
const STRUM_GAP = 0.035;
const ROLL_GAP = 0.012;    // between a keyboard chord's keys (barely rolled)
const NOTE_GAP = 0.25;    // between notes played one at a time: a scale, a group, an arpeggio
let audio = null;
const soundKind = (inst) => (inst && inst.piano ? 'piano' : inst && inst.family === 'Banjo' ? 'banjo'
  : inst && inst.family === 'Bass' ? 'bass' : 'guitar');   // what an instrument sounds like
const sounds = { guitar: new Map(), piano: new Map(), bass: new Map(), banjo: new Map() };   // AudioBuffers by MIDI pitch
const SOUND_RATE = 48000;   // most devices play at this rate; the browser resamples for the others
// An AudioBuffer can be made without an audio context (which only starts
// on a first tap), so sounds can be prepared before any tap.
function newBuffer(channels, length, rate) {
  try { return new AudioBuffer({ numberOfChannels: channels, length, sampleRate: rate }); }
  catch { return audio ? audio.ctx.createBuffer(channels, length, rate) : null; }
}
const SOUNDS_AHEAD = Boolean(newBuffer(1, 1, SOUND_RATE));

// Resume audio the browser suspended (before the first tap, or on iPhone
// "interrupted" by a call or lock); a tap ends both.
function wakeAudio() {
  if (audio && audio.ctx.state !== 'running' && audio.ctx.state !== 'closed') audio.ctx.resume().catch(() => { });
}
function audioOut() {
  if (audio && audio.ctx.state === 'closed') audio = null;
  if (!audio) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    audioKind('playback');
    const ctx = new AC();
    audio = { ctx, out: soundChain(ctx) };
    // audio cut off (a call, the screen locked): show the metronome stopped, not on and silent
    ctx.addEventListener('statechange', () => { if (ctx.state !== 'running' && audio && audio.ctx === ctx && metroOn()) stopMetronome(); });
  }
  wakeAudio();
  return audio;
}
// iPhone (Safari 16.4+): 'playback' is heard with the ring switch on silent
// ('ambient' is not); the tuner needs 'play-and-record' for the microphone.
function audioKind(type) {
  try { if (navigator.audioSession && navigator.audioSession.type !== type) navigator.audioSession.type = type; } catch { }
}
// start audio on the first tap or key press anywhere (browsers allow no sooner)
function startAudioEarly() {
  const start = () => {
    if (navigator.userActivation && !navigator.userActivation.isActive) return;
    const a = audioOut();
    if (a && a.ctx.state === 'running') EARLY_EVENTS.forEach((type) => document.removeEventListener(type, start, true));
  };
  EARLY_EVENTS.forEach((type) => document.addEventListener(type, start, true));
}
const EARLY_EVENTS = ['pointerdown', 'pointerup', 'keydown', 'touchend'];
// The recorded notes (takes.js) download beside the app, which starts without
// waiting for them: until they are here, a note only lights up. A download
// that failed is tried again on the next note.
const takesHere = () => typeof TAKES !== 'undefined';
let takesComing = false;
function loadTakes() {
  if (takesHere() || takesComing) return;
  takesComing = true;
  const script = document.createElement('script');
  script.src = 'takes.js';
  script.onload = () => warmUp(...warmFor);
  script.onerror = () => { takesComing = false; script.remove(); };
  document.head.append(script);
}
// Prepare sounds ahead, one at a time: the chord's and scale's notes, then
// every other note from the middle out. Called on every
// render: the queue restarts (made sounds stay cached).
let warmFor = [];   // the last chord and scale asked for
let warmList = [];
let warming = false;
function warmUp(ch, sc) {
  warmFor = [ch, sc];
  if (!SOUNDS_AHEAD || !takesHere()) return;
  const inst = instrument();
  const piano = Boolean(inst.piano);
  const first = [...(ch && ch.shape ? shapeMidis(ch.shape.frets) : []), ...(sc ? scalePitches(sc) : [])];
  const all = [];
  if (piano) for (let k = 0; k < inst.keys; k++) all.push(inst.low + k);
  else inst.strings.forEach((_, s) => { for (let f = startFret(inst, s); f <= inst.frets; f++) all.push(fretPitch(inst, s, f)); });
  all.sort((a, b) => Math.abs(a - 64) - Math.abs(b - 64));
  const kind = soundKind(inst);
  warmList = [...new Set([...first, ...all])].filter((m) => !sounds[kind].has(m)).map((midi) => ({ midi, kind }));
  if (warming || !warmList.length) return;
  warming = true;
  const idle = window.requestIdleCallback;
  const later = (f) => (idle ? idle(f, { timeout: 2000 }) : setTimeout(f, 40));
  const step = (deadline) => {
    do {
      const job = warmList.shift();
      if (!job) break;
      if (sounds[job.kind].has(job.midi)) continue;
      else if (makeInWorker(job, () => later(step))) return;
      else soundOf(job.kind, job.midi);
    } while (deadline && !deadline.didTimeout && deadline.timeRemaining() > 8);
    if (warmList.length) later(step); else warming = false;
  };
  later(step);
}


const SAFE_CURVE = Float32Array.from({ length: 8193 }, (_, i) => {   // input range -2..2, fed at half (soundChain)
  const x = 2 * (i / 4096 - 1);
  const over = Math.abs(x) - 0.8;
  return over <= 0 ? x : Math.sign(x) * (0.8 + 0.2 * Math.tanh(over / 0.2));
});
// notes → limiter → safety → output. Returns the node notes connect to. The
// notes already hold their instrument's tone and body, so only the peaks of the
// loudest chords are held back.
function soundChain(ctx) {
  const input = ctx.createGain();
  input.gain.value = 0.62;   // single notes stay below the limiter (a banjo guitar's lowest just touch it)
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 2;
  limiter.ratio.value = 8;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.12;
  // A safety shaper: transparent up to -2 dBFS, rounding above it instead of
  // clipping (the metronome's clicks bypass the limiter). input.direct feeds it.
  const safety = ctx.createWaveShaper();
  safety.curve = SAFE_CURVE;
  const half = ctx.createGain();   // a shaper curve covers -1..1 only: halve the input so up to 2x is rounded, not cut
  half.gain.value = 0.5;
  input.connect(limiter);
  limiter.connect(half);
  half.connect(safety);
  safety.connect(ctx.destination);
  input.direct = half;
  return input;
}

// seconds a note lasts: from 1.6 s for the lowest (C1) to 1 s for the highest
// (C7 and up), 0.1 s less each octave. Also used in the worker.
function pluckSeconds(midi) { return Math.min(1.6, Math.max(1, 1.6 - (midi - 24) / 120)); }

// --- Rebuilt notes ---
// All instruments are rebuilt from recorded notes. A string and
// its instrument's body ring in up to a few hundred waves, each fading at
// its own pace: every take holds the waves of one recorded note, its tone
// evened out with the notes around it, and what they leave of its start (the
// pick or the hammer: 0.096 s, the bass: 0.128 s, the banjo too, faded early
// to leave out the room) as sound. A note between two is the nearest take,
// played a little faster or slower.
// This part uses only itself, pluckSeconds and TAKES (takes.js, with where the
// recordings come from): it also runs in a worker.
const takesRead = {};   // TAKES as bytes, once used

// sound kept at 4 bits a sample (IMA ADPCM), from step `index`; its highs
// were lifted before, and come back down here
function unpack(codes, index, scale) {
  const sound = new Float32Array(2 * codes.length);
  let value = 0;
  let last = 0;
  for (let i = 0; i < sound.length; i++) {
    const code = (codes[i >> 1] >> (4 * (i & 1))) & 15;
    const step = Math.floor(7 * 1.1 ** index);
    value += ((code & 8 ? -1 : 1) * step * (2 * (code & 7) + 1)) / 8;
    value = Math.max(-32768, Math.min(32767, value));
    index = Math.max(0, Math.min(88, index + [-1, -1, -1, -1, 2, 4, 6, 8][code & 7]));
    last = (value / 20000) * scale + 0.9 * last;
    sound[i] = last;
  }
  return sound;
}

// twice as many samples, without the false high tones of simpler ways
function doubled(sound) {
  const out = new Float32Array(2 * sound.length);
  const reach = 16;
  const between = Array.from({ length: reach }, (_, k) => {
    const x = k + 0.5;
    return (Math.sin(Math.PI * x) / (Math.PI * x)) * Math.cos((Math.PI * x) / (2 * reach)) ** 2;
  });
  for (let i = 0; i < sound.length; i++) {
    out[2 * i] = sound[i];
    let sum = 0;
    for (let k = 0; k < reach; k++) sum += between[k] * ((sound[i - k] || 0) + (sound[i + 1 + k] || 0));
    out[2 * i + 1] = sum;
  }
  return out;
}

// The take nearest to `midi`. The bytes, for each take: its pitch (MIDI),
// its number of waves (2 bytes), its level, its attack's first step and
// scale; then, all of a kind together, each wave's frequency (2 bytes), loss,
// level and phase; then the attack (48 kHz; the bass's and the banjo's 24).
function nearestTake(kind, midi) {
  const bytes = takesRead[kind] || (takesRead[kind] = Uint8Array.from(atob(TAKES[kind]), (c) => c.charCodeAt(0)));
  const half = kind === 'banjo' || kind === 'bass';
  const attackBytes = half ? 1536 : 2304;
  const waveCount = (at) => bytes[at + 1] + 256 * bytes[at + 2];
  let start = 0;
  for (let at = 0; at < bytes.length; at += 6 + 5 * waveCount(at) + attackBytes) {
    if (Math.abs(bytes[at] - midi) < Math.abs(bytes[start] - midi)) start = at;
  }
  const count = waveCount(start);
  const [root, , , gain, step, scale] = bytes.subarray(start, start + 6);
  const level = (v) => (v === 255 ? 0 : 8 * 10 ** (-0.02 * v));
  const at = start + 6;
  const waves = Array.from({ length: count }, (_, i) => ({
    hz: 20 * 2 ** ((bytes[at + 2 * i] * 256 + bytes[at + 2 * i + 1]) / 6553.5),
    loss: 0.5 * 2 ** (bytes[at + 2 * count + i] / 19.5),   // dB a second
    amp: level(bytes[at + 3 * count + i]),
    phase: (bytes[at + 4 * count + i] / 128) * Math.PI,
  }));
  const codes = bytes.subarray(at + 5 * count, at + 5 * count + attackBytes);
  const attack = unpack(codes, step, level(scale));
  return { root, gain: 10 ** ((gain - 128) / 100), waves, attack: half ? doubled(attack) : attack };
}

// Adds waves to `data`. Each runs on a two-term recurrence (no sin or exp
// per sample) until it is inaudible. Four go side by side, longest first: a
// processor does four in about the time of one.
function addWaves(waves, sr, data) {
  const runs = waves.filter(({ hz }) => hz < sr * 0.46).map(({ hz, amp, loss, phase }) => {
    const turn = (2 * Math.PI * hz) / sr;
    const keep = 10 ** (-loss / 20 / sr);
    return { length: Math.min(data.length, Math.ceil((20 * Math.log10(amp / 0.00003) * sr) / loss)), p: 2 * keep * Math.cos(turn), q: keep * keep, now: amp * Math.cos(phase), next: amp * keep * Math.cos(phase + turn) };
  }).filter((run) => run.length > 0).sort((a, b) => b.length - a.length);
  while (runs.length % 4) runs.push({ length: 0, p: 0, q: 0, now: 0, next: 0 });
  for (let j = 0; j < runs.length; j += 4) {
    const { length: end, p: ap, q: aq, now: an, next: ax } = runs[j];
    const { p: bp, q: bq, now: bn, next: bx } = runs[j + 1];
    const { p: cp, q: cq, now: cn, next: cx } = runs[j + 2];
    const { p: dp, q: dq, now: dn, next: dx } = runs[j + 3];
    let a0 = an, a1 = ax, b0 = bn, b1 = bx, c0 = cn, c1 = cx, d0 = dn, d1 = dx;
    for (let i = 0; i < end; i++) {
      data[i] += a0 + b0 + c0 + d0;
      const a2 = ap * a1 - aq * a0;
      const b2 = bp * b1 - bq * b0;
      const c2 = cp * c1 - cq * c0;
      const d2 = dp * d1 - dq * d0;
      a0 = a1; a1 = a2;
      b0 = b1; b1 = b2;
      c0 = c1; c1 = c2;
      d0 = d1; d1 = d2;
    }
  }
}

// the note, at SOUND_RATE
function rebuildNote(kind, midi) {
  const sr = SOUND_RATE;
  const { root, gain, waves, attack } = nearestTake(kind, midi);
  const shift = 2 ** ((midi - root) / 12);
  const lead = Math.round(sr * 0.005);   // the attack starts this much before the waves
  const data = new Float32Array(Math.floor(sr * (pluckSeconds(midi) + 0.005)));
  // Far below the lowest take (a bass), a note would turn dull: `low`, in
  // octaves, lifts its highs. Above a banjo's or a bass's take a note would turn
  // thin: there it is below zero and holds the highs back.
  const thin = kind === 'banjo' || kind === 'bass', far = Math.log2(shift);
  const low = thin && far > 0 ? Math.min(0, 1 / 12 - far) : kind === 'banjo' ? 0 : Math.max(0, -far - 1 / 12);
  const lift = (hz) => (low ? (Math.max(hz, 120) / 120) ** (0.4 * low) : 1);
  // every wave moves with the pitch, like the attack: together they make the
  // note's start, and one left behind would be heard there as a knock
  addWaves(waves.map(({ hz, loss, amp, phase }) => ({ hz: hz * shift, loss: loss * shift, amp: amp * lift(hz * shift), phase })), sr, data.subarray(lead));
  // the waves swell in over 1.5 ms (the attack holds what that leaves out): a
  // sudden start would click
  for (let i = 0; i * shift < sr * 0.0015; i++) data[lead + i] *= Math.sin((i * shift / (sr * 0.0015)) * (Math.PI / 2)) ** 2;
  if (low) {   // the attack's highs too, above about 600 Hz
    let slow = 0;
    for (let i = 0; i < attack.length; i++) {
      slow += 0.075 * (attack[i] - slow);
      attack[i] += (lift(1200) - 1) * (attack[i] - slow);
    }
  }
  for (let i = 0; ; i++) {
    const at = lead + (i - lead) * shift;
    const k = Math.floor(at);
    if (k >= attack.length - 1) break;
    if (k >= 0) data[i] += attack[k] + (at - k) * (attack[k + 1] - attack[k]);
  }
  const level = gain * (thin ? lift(440 * 2 ** ((midi - 69) / 12)) ** (kind === 'bass' ? -0.5 : -1.3) * (kind === 'bass' && low > 0 ? 1.6 ** low : 1)
    * (kind === 'banjo' && far < -1 / 6 ? 10 ** (0.108 * far * far) : 1)   // below its lowest take it would be too soft
    : midi > 60 ? 10 ** (-0.017 * ((kind === 'guitar' ? Math.min(midi, 82) : midi) - root)) : 1);   // high notes a little softer
  const rise = Math.ceil(sr * 0.0015);
  const fade = Math.floor(data.length / 4);   // it dies away over its last quarter
  for (let i = 0; i < data.length; i++) {
    const left = data.length - 1 - i;
    data[i] *= level * Math.min(1, i / rise) * (left < fade ? Math.sin((Math.PI * left) / fade / 2) ** 2 : 1);
  }
  return data;
}

function keepSound({ kind, midi, data }) {
  if (sounds[kind].has(midi)) return;
  const buffer = newBuffer(1, data.length, SOUND_RATE);
  buffer.getChannelData(0).set(data);
  sounds[kind].set(midi, buffer);
}
function soundOf(kind, midi) {
  if (!sounds[kind].has(midi)) keepSound({ kind, midi, data: rebuildNote(kind, midi) });
  return sounds[kind].get(midi);
}
// Sounds are made in a worker so the page never waits; `done` runs when
// one comes back. Returns false when no worker is available.
let soundWorker = null;
let soundDone = null;
function makeInWorker(job, done) {
  if (soundWorker === null) {
    try {
      const code = `const SOUND_RATE = ${SOUND_RATE};
      const TAKES = ${JSON.stringify(TAKES)};
      const takesRead = {};
      ${[pluckSeconds, unpack, doubled, nearestTake, addWaves, rebuildNote].join('\n')}
      onmessage = (e) => {
        const { kind, midi } = e.data;
        const data = rebuildNote(kind, midi);
        postMessage({ kind, midi, data }, [data.buffer]);
      };`;
      soundWorker = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
      const next = () => {
        const then = soundDone;
        soundDone = null;
        if (then) then();
      };
      soundWorker.onmessage = (e) => { keepSound(e.data); playDue(); next(); };
      soundWorker.onerror = () => { soundWorker = false; playDue(); next(); };
    } catch {
      soundWorker = false;
    }
  }
  if (!soundWorker) return false;
  soundDone = done;
  soundWorker.postMessage(job);
  return true;
}
// Runs `play` once these notes are made: at once when they are. The missing
// ones go to the worker ahead of the others, so the page never waits and a
// chord's notes start together. Without a worker, `play` makes them itself.
let due = [];
const allMade = ({ kind, midis }) => midis.every((midi) => sounds[kind].has(midi));
function whenMade(kind, midis, play) {
  const job = { kind, midis, play };
  if (!soundWorker || allMade(job)) { play(); return; }
  audioOut();   // while the tap still counts as one
  midis.forEach((midi) => { if (!sounds[kind].has(midi)) soundWorker.postMessage({ kind, midi }); });
  due.push(job);
}
function playDue() {
  const jobs = due;
  due = [];
  jobs.forEach((job) => { if (!soundWorker || allMade(job)) job.play(); else due.push(job); });
}
// returns a way to stop it (a quick damper fade: cut short, it would click)
function playNote(midi, delay = 0, level = 0.55) {
  const a = audioOut();
  if (!a) return;
  if (!takesHere()) { loadTakes(); return; }
  const kind = soundKind(state && findInstrument(state.instrument));
  const at = a.ctx.currentTime + delay;
  const gain = a.ctx.createGain();
  gain.gain.value = level;
  gain.connect(a.out);
  let src = null;
  let stopped = false;
  whenMade(kind, [midi], () => {
    if (stopped) return;
    src = a.ctx.createBufferSource();
    src.buffer = soundOf(kind, midi);
    src.playbackRate.value = pitchA / PITCH_USUAL;   // made at A 440, played at the reference pitch
    src.connect(gain);
    src.start(at);
  });
  return {
    stop: () => {
      stopped = true;
      if (!src) return;
      const t = a.ctx.currentTime;
      gain.gain.setTargetAtTime(0, t, 0.03);
      try { src.stop(t + 0.2); } catch { }
    },
  };
}

// Light up a note while it sounds (the neck, or any pill). The class is
// removed once its animations end, or are cut short by hiding: left on, it
// would replay whenever the element is shown again.
function ping(el) {
  if (!el) return;
  const cls = el.classList.contains('out') ? 'peek' : 'ping';
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
  const turn = (el.pingTurn = (el.pingTurn || 0) + 1);
  const running = el.getAnimations ? el.getAnimations({ subtree: true }) : [];
  Promise.allSettled(running.map((anim) => anim.finished)).then(() => { if (el.pingTurn === turn) el.classList.remove(cls); });
}
function flashCell(s, f, delay = 0) {
  setTimeout(() => els.neck.querySelectorAll(`.cell[data-s="${s}"][data-f="${f}"] .note`).forEach(ping), delay * 1000);
}
function flashKey(k, delay = 0) {
  setTimeout(() => ping(els.neck.querySelector(`.key[data-key="${k}"] .note`)), delay * 1000);
}

// Tapping a note plays it (not behind the capo; a note hidden by Only
// scale notes plays and shows briefly). Mouse and pen: on press. Touch:
// once the finger has rested TAP_DELAY ms without moving, or on release,
// so swiping or stopping a glide never plays notes. Each finger is
// tracked separately.
const TAP_DELAY = 120;
const TAP_SLOP = 8;
// Only scrolls set going by a finger count as a glide (not the page's own
// when it brings a shape into view, which a touch does not stop).
let lastSwipe = -Infinity;
let lastScroll = -Infinity;
if (typeof document !== 'undefined') {
  document.addEventListener('touchmove', () => { lastSwipe = performance.now(); }, { capture: true, passive: true });
  document.addEventListener('scroll', () => { if (performance.now() - lastSwipe < 3000) lastScroll = performance.now(); }, { capture: true, passive: true });
}
const stillScrolling = () => performance.now() - lastScroll < 120;
// a cell or key tapped, or a MIDI note (onMidi): played and flashed; while naming, toggled
function playCell(cell) {
  if (naming) { namerTap(cell); return; }
  if (cell.dataset.key !== undefined) {
    const k = Number(cell.dataset.key);
    playNote(instrument().low + k);
    flashKey(k);
    if (cell.querySelector('.note.chord, .note.ghost')) keepChord();
    return;
  }
  const s = Number(cell.dataset.s);
  const f = Number(cell.dataset.f);
  playNote(fretPitch(instrument(), s, f));
  flashCell(s, f);
  if (cell.querySelector('.note.chord, .note.ghost')) keepChord();
}
function setupNeckTaps() {
  const taps = new Map();
  const playable = (target) => {
    const cell = target.closest('.cell, .key');
    return cell && !cell.matches('.behind, .no-string, .waiting') ? cell : null;
  };
  const play = playCell;
  const cancel = (e) => {
    const tap = taps.get(e.pointerId);
    if (tap) { clearTimeout(tap.timer); taps.delete(e.pointerId); }
  };
  els.neck.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    const cell = playable(e.target);
    if (!cell) return;
    if (e.pointerType !== 'touch') { play(cell); return; }
    if (stillScrolling()) return;
    const tap = { cell, x: e.clientX, y: e.clientY, done: false };
    tap.timer = setTimeout(() => { tap.done = true; play(cell); }, TAP_DELAY);
    taps.set(e.pointerId, tap);
  });
  els.neck.addEventListener('pointermove', (e) => {
    const tap = taps.get(e.pointerId);
    if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > TAP_SLOP) cancel(e);
  });
  els.neck.addEventListener('pointerup', (e) => {
    const tap = taps.get(e.pointerId);
    if (!tap) return;
    clearTimeout(tap.timer);
    if (!tap.done) play(tap.cell);
    taps.delete(e.pointerId);
  });
  els.neck.addEventListener('pointercancel', cancel);
  els.neck.addEventListener('contextmenu', (e) => e.preventDefault());
}

// MIDI input (Settings). Permission is requested only on Connect MIDI;
// then a menu lists the devices, and each note on the chosen one acts as a
// tap (playCell). The device is remembered: if permission was granted for
// good, it reconnects on the next visit (resumeMidi); otherwise Connect
// MIDI again reconnects it at once.
const MIDI_KEY = 'frettle-midi';
const midi = { access: null, id: null, refused: false };
const savedMidi = () => { try { return JSON.parse(localStorage.getItem(MIDI_KEY)) || null; } catch { return null; } };
function keepMidi(input) {
  try { if (input) localStorage.setItem(MIDI_KEY, JSON.stringify({ id: input.id, name: input.name })); else localStorage.removeItem(MIDI_KEY); } catch { }
}
const midiInput = () => {
  const input = midi.access && midi.id ? midi.access.inputs.get(midi.id) : null;
  return input && input.state === 'connected' ? input : null;   // unplugged: reconnected when it returns (listenMidi)
};
const keptMidi = () => {
  const kept = savedMidi();
  if (!kept || !midi.access) return null;
  const inputs = [...midi.access.inputs.values()].filter((i) => i.state === 'connected');
  return inputs.find((i) => i.id === kept.id) || inputs.find((i) => i.name === kept.name) || null;
};
async function openMidi() {
  if (midi.access) return;
  midi.access = await navigator.requestMIDIAccess();
  midi.access.addEventListener('statechange', listenMidi);
}
async function connectMidi() {
  try {
    await openMidi();
  } catch (error) {
    midi.refused = true;
    renderMidi();
    return;
  }
  midi.refused = false;
  const kept = !midiInput() && keptMidi();
  if (kept) { midi.id = kept.id; listenMidi(); return; }
  openMidiMenu();
}
// On a visit, reconnect the remembered device only if permission was
// granted for good (no prompt); otherwise wait for Connect MIDI.
async function resumeMidi() {
  if (!navigator.requestMIDIAccess || !navigator.permissions || !savedMidi()) return;
  try {
    const status = await navigator.permissions.query({ name: 'midi' });
    if (status.state !== 'granted') return;
    await openMidi();
  } catch (error) {
    return;
  }
  const kept = keptMidi();
  midi.id = kept ? kept.id : savedMidi().id;
  listenMidi();
}
function openMidiMenu() {
  const inputs = [...midi.access.inputs.values()].filter((i) => i.state === 'connected');
  openPicker({
    title: 'MIDI input',
    value: midiInput() ? midi.id : '',
    groups: [{ items: [{ value: '', label: 'None', cls: 'none' },
      ...inputs.map((i) => ({ value: i.id, label: i.name || 'MIDI device', sub: i.manufacturer || '' }))] }],
    foot: inputs.length ? '' : '<p class="picker-note empty">No MIDI device found: plug one in, then open this menu again.</p>',
    onPick: (id) => { midi.id = id || null; keepMidi(midiInput()); listenMidi(); },
  });
}
// only the chosen device is listened to; if it reappears under another id, it is re-picked
function listenMidi() {
  if (midi.id && !midiInput()) { const kept = keptMidi(); if (kept) midi.id = kept.id; }
  for (const input of midi.access.inputs.values()) input.onmidimessage = input.id === midi.id ? onMidi : null;
  renderMidi();
}
function renderMidi() {
  const button = document.querySelector('#midiRow .midi-connect');
  if (!button) return;
  const input = midiInput();
  button.querySelector('.tx').textContent = input ? input.name || 'MIDI device' : midi.refused ? 'Not allowed' : 'Connect MIDI';
  button.title = input ? 'Choose another MIDI device, or none'
    : midi.refused ? 'The browser did not allow MIDI: allow it in the site\'s settings, then try again' : 'Play the neck from a MIDI device';
}
function onMidi(e) {
  const [status, note, velocity] = e.data;
  if ((status & 0xf0) !== 0x90 || !velocity) return;
  const cell = midiCell(note);
  if (cell) playCell(cell);
}
// Where a MIDI note lands: a keyboard's key; on a neck, among the places
// it can be played (not behind the capo), the one inside what was last
// acted on (the group or shape, focusNotes), else the nearest to it, else
// the nearest to the nut or capo. Off the neck: nowhere.
function midiCell(m) {
  const inst = instrument();
  if (inst.piano) return els.neck.querySelector(`.key[data-key="${m - inst.low}"]`);
  const cells = inst.strings.map((open, s) => els.neck.querySelector(`.cell[data-s="${s}"][data-f="${m - open + startFret(inst, s)}"]:not(.strip-cell)`))
    .filter((c) => c && !c.matches('.behind, .no-string'));
  if (cells.length < 2) return cells[0] || null;
  const fret = (c) => Number(c.dataset.f);
  const near = focusNotes().map((n) => n.closest('.cell')).filter(Boolean);
  const span = new Map();
  for (const c of near) {
    const [a, b] = span.get(c.dataset.s) || [fret(c), fret(c)];
    span.set(c.dataset.s, [Math.min(a, fret(c)), Math.max(b, fret(c))]);
  }
  const inside = cells.find((c) => { const r = span.get(c.dataset.s); return r && fret(c) >= r[0] && fret(c) <= r[1]; });
  if (inside) return inside;
  const mid = near.length ? (Math.min(...near.map(fret)) + Math.max(...near.map(fret))) / 2 : capo();
  return cells.reduce((best, c) => (Math.abs(fret(c) - mid) < Math.abs(fret(best) - mid) ? c : best));
}

// Plays on press like the neck: mouse and pen at once; touch after
// TAP_DELAY or on release, never if it moved past TAP_SLOP (a swipe).
// Enter or Space on a focused one plays it too. act(el, at): at is when it
// was pressed (performance.now()).
function onPress(box, selector, act) {
  const taps = new Map();
  const target = (e) => {
    const el = selector ? e.target.closest(selector) : box;
    return el && box.contains(el) && !el.disabled ? el : null;
  };
  const cancel = (e) => {
    const tap = taps.get(e.pointerId);
    if (tap) { clearTimeout(tap.timer); taps.delete(e.pointerId); }
  };
  box.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    const el = target(e);
    if (!el) return;
    if (e.pointerType !== 'touch') { act(el, e.timeStamp); return; }
    if (stillScrolling()) return;
    const tap = { el, x: e.clientX, y: e.clientY, at: e.timeStamp, done: false };
    tap.timer = setTimeout(() => { tap.done = true; act(el, tap.at); }, TAP_DELAY);
    taps.set(e.pointerId, tap);
  });
  box.addEventListener('pointermove', (e) => {
    const tap = taps.get(e.pointerId);
    if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > TAP_SLOP) cancel(e);
  });
  box.addEventListener('pointerup', (e) => {
    const tap = taps.get(e.pointerId);
    if (!tap) return;
    clearTimeout(tap.timer);
    if (!tap.done) act(tap.el, tap.at);
    taps.delete(e.pointerId);
  });
  box.addEventListener('pointercancel', cancel);
  box.addEventListener('click', (e) => {
    const el = e.detail === 0 && target(e);
    if (el) act(el, performance.now());
  });
}

// Sliders: the browser's own behaviour for mouse, pen and keyboard. A
// finger changes the value only once it slides along (past TAP_SLOP), rests
// TAP_DELAY, or lifts (a tap on the track); moving across is a page swipe
// (touch-action: pan-y) and leaves the value. The browser sets the value as
// soon as a finger lands, so those values are held back until then.
function onSlide(input, act) {
  let touch = null;
  const go = () => {
    clearTimeout(touch.timer);
    touch.state = 'on';
    if (touch.to !== null) { input.value = touch.to; act(Number(touch.to)); }
  };
  input.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || touch) return;
    touch = { id: e.pointerId, x: e.clientX, y: e.clientY, from: input.value, to: null, state: 'wait', tap: !stillScrolling() };
    if (touch.tap) touch.timer = setTimeout(go, TAP_DELAY);
  });
  input.addEventListener('input', (e) => {
    if (touch && touch.state !== 'on') { touch.to = input.value; input.value = touch.from; e.stopImmediatePropagation(); return; }
    act(Number(input.value));
  });
  input.addEventListener('pointermove', (e) => {
    if (!touch || touch.id !== e.pointerId || touch.state !== 'wait') return;
    const dx = Math.abs(e.clientX - touch.x);
    const dy = Math.abs(e.clientY - touch.y);
    if (Math.max(dx, dy) <= TAP_SLOP) return;
    if (dx >= dy) go();
    else { clearTimeout(touch.timer); touch.state = 'off'; }
  });
  input.addEventListener('pointerup', (e) => {
    if (!touch || touch.id !== e.pointerId) return;
    if (touch.state === 'wait' && touch.tap) go();
    clearTimeout(touch.timer);
    touch = null;
  });
  input.addEventListener('pointercancel', (e) => {
    if (!touch || touch.id !== e.pointerId) return;
    clearTimeout(touch.timer);
    if (touch.state !== 'on') input.value = touch.from;
    touch = null;
  });
}

// A strum button: a tap strums, a hold (HOLD_MS) arpeggiates, so it sounds
// on release or once held long enough, not on press. Swipes play nothing
// (movement past TAP_SLOP, pointercancel, a glide still going), nor does a
// mouse released off it. Enter or Space on it act as a tap.
function onHold(btn, tap, hold) {
  let press = null;
  const drop = () => { if (press) { clearTimeout(press.timer); press = null; } };
  btn.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || btn.disabled) return;
    const touch = e.pointerType === 'touch';
    if (touch && stillScrolling()) return;
    drop();
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, touch };
    press.timer = setTimeout(() => { press = null; hold(); }, HOLD_MS);
  });
  btn.addEventListener('pointermove', (e) => {
    if (press && press.id === e.pointerId && press.touch && Math.hypot(e.clientX - press.x, e.clientY - press.y) > TAP_SLOP) drop();
  });
  btn.addEventListener('pointerup', (e) => {
    if (!press || press.id !== e.pointerId) return;
    drop();
    tap();
  });
  btn.addEventListener('pointercancel', drop);
  btn.addEventListener('pointerleave', (e) => { if (press && !press.touch && press.id === e.pointerId) drop(); });
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  btn.addEventListener('click', (e) => { if (e.detail === 0 && !btn.disabled) tap(); });
}

// Some browsers only allow audio to start on these events (some only at
// the end of a tap): wake it there so the first note is not lost.
if (typeof document !== 'undefined') {
  for (const type of ['pointerup', 'touchend', 'keydown']) {
    document.addEventListener(type, wakeAudio, { passive: true });
  }
}

function strum() {
  const ch = currentChord();
  if (!ch || !ch.shape) return;
  keepChord();
  pingCircleChord();
  strumFrets(ch.shape.frets);
}
function strumFrets(frets) {
  const inst = instrument();
  const c = capo();
  const notes = frets.flatMap((f, s) => (inst.piano ? [{ midi: inst.low + f, light: (delay) => flashKey(f, delay) }]
    : f < 0 ? [] : [{ midi: shapePitch(inst, s, f) + c, light: (delay) => flashCell(s, shapeNeckFret(inst, s, f, c), delay) }]));
  whenMade(soundKind(inst), notes.map(({ midi }) => midi), () => notes.forEach(({ midi, light }, i) => {
    const delay = i * (inst.piano ? ROLL_GAP : STRUM_GAP);
    playNote(midi, delay, inst.piano ? 0.6 : 0.45);
    light(delay);
  }));
}

// One sequence plays at a time: a scale (playScale), a group (playGroup) or
// an arpeggio. Each passes its kind and key (what it was started on, so a
// change stops it), its notes ({ midi, light }), level and render (its
// Play/Stop button). Notes are NOTE_GAP apart, each lit as it starts; a new
// sequence stops the previous one; it ends once its last note has started.
let sequence = null;
const playingNow = (kind) => (sequence && sequence.kind === kind ? sequence : null);
function playSequence({ kind, key, notes, level = 0.5, render, onStop = null }) {
  stopSequence();
  const run = { kind, key, sources: [], timers: [], render, onStop };
  sequence = run;
  notes.forEach((x, i) => {
    run.sources.push(playNote(x.midi, i * NOTE_GAP, level));
    if (x.light) run.timers.push(setTimeout(x.light, i * NOTE_GAP * 1000));
  });
  run.timers.push(setTimeout(() => { if (sequence === run) { sequence = null; render(); } }, Math.max(0, notes.length - 1) * NOTE_GAP * 1000 + 50));
  render();
}
function stopSequence(kind = null) {
  const run = sequence;
  if (!run || (kind && run.kind !== kind)) return;
  sequence = null;
  for (const src of run.sources) { try { if (src) src.stop(); } catch { } }
  for (const t of run.timers) clearTimeout(t);
  if (run.onStop) run.onStop();
  run.render();
}

// Arpeggio (a strum button held, or Space held): the shape shown, or Name a
// chord's notes, in strum order, each lit as it sounds. Tapping the button
// (or Space) stops it, as does playing something else or changing the
// chord, shape or notes (see draw).
function arpKey() {
  if (naming) return naming.frets.some((f) => f >= 0) ? `namer|${naming.frets}|${instrument().strings}|${capo()}` : '';
  const ch = currentChord();
  return ch && ch.shape ? [ch.root, ch.def.id, ch.bassIndex, ch.shape.frets, instrument().strings, capo()].join('|') : '';
}
function arpeggiate() {
  if (playingNow('arp')) { stopArpeggio(); return; }
  const key = arpKey();
  if (!key) return;
  const frets = naming ? naming.frets : currentChord().shape.frets;
  if (!naming) { keepChord(); pingCircleChord(); }
  const inst = instrument();
  const c = capo();
  const notes = inst.piano ? frets.map((k) => ({ midi: inst.low + k, light: () => flashKey(k) }))
    : frets.flatMap((f, s) => {
      if (f < 0) return [];
      const at = shapeNeckFret(inst, s, f, c);
      return [{ midi: shapePitch(inst, s, f) + c, light: () => flashCell(s, at) }];
    });
  playSequence({ kind: 'arp', key, notes, level: inst.piano ? 0.6 : 0.5, render: renderStrumButtons });
}
const stopArpeggio = () => stopSequence('arp');
function strumTapped() {
  if (playingNow('arp')) stopArpeggio();
  else if (naming) namerPlay();
  else strum();
}

// --- Tuner ---
// A popup that listens with the microphone (not on keyboards). The heard
// pitch sits under a fixed needle: a strip of notes C0 to C8 slides under
// it (open strings marked, the target outlined, in tune green), above a
// 10x finer strip in cents. Idle: the strip rests on middle C, dimmed;
// after a note, dimmed where it was. The string buttons play their note and
// make it the target (tapping again replays it; Clear removes the target).
// Folded, the strings go and the tuner is chromatic. It always opens
// unfolded with no target. Without a microphone the strings stay, for
// tuning by ear, and a message replaces the strips.
// Pitch: YIN (de Cheveigné and Kawahara) with an FFT difference function,
// on the last 4096 samples (85 ms at 48 kHz, enough for a 5-string bass's
// low B) every frame, then a median of recent readings, eased on screen.
const TUNER_LOW = 12;
const TUNER_HIGH = 108;
const TUNER_REST = 60;
const IN_TUNE = 4;          // cents either way that count as in tune (see drawTuner for the hysteresis)
const TUNER_HOLD = 700;
const TUNER_SETTLE = 200;   // ms after a pluck during which its cents are not shown (tunerFrame)
const FINE_PX = 5;
// Reference pitch for A4 in Hz (440 usual; 415 Baroque, 442 some
// orchestras). The tuner measures against it and every note plays at it.
// Kept on this device (Settings, setPitch). PITCH_MIN..MAX covers the
// pitches in use (392 to 466); beyond is a transposition, like a capo.
const PITCH_USUAL = 440;
const PITCH_MIN = 390;
const PITCH_MAX = 470;
const PITCH_KEY = 'frettle-pitch';
let pitchA = PITCH_USUAL;
try {
  const kept = typeof localStorage === 'undefined' ? NaN : Number(localStorage.getItem(PITCH_KEY));
  if (kept >= PITCH_MIN && kept <= PITCH_MAX) pitchA = Math.round(kept);
} catch { }
function setPitch(hz) {
  pitchA = Math.max(PITCH_MIN, Math.min(PITCH_MAX, Math.round(hz)));
  try { if (pitchA === PITCH_USUAL) localStorage.removeItem(PITCH_KEY); else localStorage.setItem(PITCH_KEY, String(pitchA)); } catch { }
  renderPitch();
}
const refText = () => `A = ${pitchA} Hz`;
function renderPitch() {
  const row = document.querySelector('#pitchRow');
  if (row) {
    row.querySelector('.pitch-value').textContent = refText();
    row.querySelector('[data-pitch="-1"]').disabled = pitchA <= PITCH_MIN;
    row.querySelector('[data-pitch="1"]').disabled = pitchA >= PITCH_MAX;
    row.querySelector('.pitch-reset').hidden = pitchA === PITCH_USUAL;
  }
  if (els.tunerPitch) { els.tunerPitch.textContent = refText(); els.tunerPitch.hidden = pitchA === PITCH_USUAL; }
  if (typeof renderHeader === 'function' && els.instrumentPicker) renderHeader();
}
const hzMidi = (hz) => 69 + 12 * Math.log2(hz / pitchA);
const midiHz = (m) => pitchA * 2 ** ((m - 69) / 12);

// in-place radix-2 FFT; the inverse is unscaled
const fftTables = new Map();
function fft(re, im, inverse = false) {
  const n = re.length;
  let t = fftTables.get(n);
  if (!t) {
    const bits = Math.round(Math.log2(n));
    const rev = new Uint32Array(n);
    for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); rev[i] = r; }
    const cos = new Float64Array(n / 2);
    const sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / n); sin[i] = Math.sin((2 * Math.PI * i) / n); }
    t = { rev, cos, sin };
    fftTables.set(n, t);
  }
  for (let i = 0; i < n; i++) {
    const j = t.rev[i];
    if (j > i) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2;
    const step = n / size;
    for (let i = 0; i < n; i += size) {
      for (let j = 0; j < half; j++) {
        const wr = t.cos[j * step];
        const wi = inverse ? t.sin[j * step] : -t.sin[j * step];
        const a = i + j;
        const b = a + half;
        const xr = re[b] * wr - im[b] * wi;
        const xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
      }
    }
  }
}
// Pitch of `samples` (a power of two long) at `rate`: { hz, clarity 0..1 },
// or null when there is no clear pitch between minHz and maxHz. YIN: the
// first dip of the cumulative-mean-normalised difference under the
// threshold is the period, refined by a parabola.
const YIN_THRESHOLD = 0.1;   // lower lets a weak fundamental's half-period dip pass (an octave up); higher lets noise pass
const yinBuffers = new Map();
function yinScratch(n) {
  if (!yinBuffers.has(n)) yinBuffers.set(n, { re: new Float64Array(n), im: new Float64Array(n), re2: new Float64Array(n), im2: new Float64Array(n), energy: new Float64Array(n + 1), d: new Float64Array(n / 2 + 1), dn: new Float64Array(n / 2 + 1) });
  return yinBuffers.get(n);
}
// Two passes: the whole sound says which note it is; then the sound
// low-passed to its fundamental and 2nd harmonic (FILTER_OVER times the
// first reading) says how in tune. A stiff string's sharp overtones would
// otherwise read up to 20 cents sharp for the first few hundred ms. x holds
// twice the samples read: the older half only lets the filter settle.
const FILTER_OVER = 2.5;
function detectPitch(x, rate, minHz = 25, maxHz = 4200) {
  const half = x.length / 2;
  const rough = yinPitch(x.subarray(half), rate, minHz, maxHz);
  if (!rough) return null;
  const fine = yinPitch(lowPass(x, rate, rough.hz * FILTER_OVER).subarray(half), rate, rough.hz / 1.25, rough.hz * 1.25);
  return fine ? { hz: fine.hz, clarity: rough.clarity } : rough;
}
// two Butterworth sections: -24 dB/octave past `cutoff`
const lowBuffers = new Map();
function lowPass(x, rate, cutoff) {
  if (!lowBuffers.has(x.length)) lowBuffers.set(x.length, new Float64Array(x.length));
  const y = lowBuffers.get(x.length);
  const w = Math.tan((Math.PI * Math.min(cutoff, rate * 0.45)) / rate);
  for (let pass = 0; pass < 2; pass++) {
    const q = pass ? 1.3066 : 0.5412;
    const norm = 1 / (1 + w / q + w * w);
    const [b0, b1, a1, a2] = [w * w * norm, 2 * w * w * norm, 2 * (w * w - 1) * norm, (1 - w / q + w * w) * norm];
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    const src = pass ? y : x;
    for (let i = 0; i < x.length; i++) {   // plain numbers: this runs about 16,000 times a frame
      const v = src[i];
      const out = b0 * v + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = v; y2 = y1; y1 = out;
      y[i] = out;
    }
  }
  return y;
}
function yinPitch(x, rate, minHz, maxHz) {
  const n = x.length;
  const tauMax = Math.min(Math.floor(rate / minHz), Math.floor(n / 2));
  const tauMin = Math.max(2, Math.floor(rate / maxHz));
  const w = n - tauMax;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += x[i];
  mean /= n;
  const { re, im, re2, im2, energy, d, dn } = yinScratch(n);
  for (let i = 0; i < n; i++) { re[i] = x[i] - mean; im[i] = 0; re2[i] = i < w ? re[i] : 0; im2[i] = 0; }
  for (let i = 0; i < n; i++) energy[i + 1] = energy[i] + re[i] * re[i];
  if (energy[w] <= 1e-12) return null;
  // r(τ) = Σ x[j] x[j+τ], j < w: the whole sound against its window, via FFT
  fft(re, im);
  fft(re2, im2);
  for (let i = 0; i < n; i++) {
    const a = re[i] * re2[i] + im[i] * im2[i];
    const b = im[i] * re2[i] - re[i] * im2[i];
    re[i] = a; im[i] = b;
  }
  fft(re, im, true);
  for (let tau = 1; tau <= tauMax; tau++) d[tau] = Math.max(0, energy[w] + energy[tau + w] - energy[tau] - (2 * re[tau]) / n);
  dn[0] = 1;
  let sum = 0;
  for (let tau = 1; tau <= tauMax; tau++) { sum += d[tau]; dn[tau] = sum > 0 ? (d[tau] * tau) / sum : 1; }
  let best = -1;
  for (let tau = tauMin; tau < tauMax; tau++) {
    if (dn[tau] < YIN_THRESHOLD) {
      while (tau + 1 < tauMax && dn[tau + 1] < dn[tau]) tau++;
      best = tau;
      break;
    }
  }
  if (best < 0) return null;
  const [a, b, c] = [d[best - 1], d[best], d[best + 1]];
  const curve = a - 2 * b + c;
  const shift = curve > 0 ? Math.max(-1, Math.min(1, (a - c) / (2 * curve))) : 0;
  const hz = rate / (best + shift);
  return hz >= minHz && hz <= maxHz ? { hz, clarity: 1 - dn[best] } : null;
}
const TUNER_START = 0.002;   // the lowest RMS level a note can start at (about -54 dBFS)
const TUNER_TAIL = 0.0001;   // the level a fading note is followed down to (about -80 dBFS, or twice the room's level)
const TUNER_STEADY = 3;
const TUNER_MEDIAN = 7;
const EASE_SMALL_MS = 120;   // needle easing within EASE_NEAR (ms to cover two thirds of the way)
const EASE_BIG_MS = 45;
const EASE_NEAR = 0.12;
const TUNER_STILL = 0.01;    // semitones (one cent): smaller moves are ignored (tunerFrame)
// The pitch heard in these samples (MIDI with fraction), or null. A note
// must start with an attack well above the room's level, which is learnt
// between notes (quickly down, slowly up), so steady hums never count;
// once started it is followed while fading, down to just above that level.
const TUNER_WARM_MS = 300;   // as the microphone starts, only the room is listened to (its first samples can be silence)
function hearPitch(x, rate, minHz, maxHz) {
  let sq = 0;
  for (let i = x.length / 2; i < x.length; i++) sq += x[i] * x[i];   // the newer half: the part analysed (detectPitch)
  const level = Math.sqrt(sq / (x.length / 2));
  const now = performance.now();
  if (now < tuner.warmUntil) { tuner.floor = tuner.floor === null || !tuner.floor ? level : tuner.floor + (level - tuner.floor) * 0.2; return null; }
  if (tuner.floor === null) tuner.floor = level;
  // an attack: twice as loud as at any time in the last 100 ms
  tuner.levels = [...(tuner.levels || []).slice(-5), level];
  tuner.attack = level > 2 * Math.min(...tuner.levels.slice(0, -1), Infinity);
  const following = tuner.pitch !== null;
  const start = Math.max(TUNER_START, tuner.floor * 3);
  tuner.quiet = level < start;   // too quiet for a note to start: only the followed note is heard (tunerFrame)
  const found = level >= (following ? Math.max(TUNER_TAIL, tuner.floor * 2) : start) ? detectPitch(x, rate, minHz, maxHz) : null;
  // the room level: drops at once; rises slowly on unpitched sound that is
  // not an attack; frozen under a note
  if (!following) {
    if (level < tuner.floor) tuner.floor = level;
    else if (!found && level < tuner.floor * 3) tuner.floor += (level - tuner.floor) * 0.02;
  }
  return found ? hzMidi(found.hz) : null;
}

const tuner = {
  status: 'off',   // 'off', 'asking', 'on', 'blocked' (refused for good), 'dismissed' (can ask again), 'nomic', 'unsupported', 'error'
  token: 0,        // bumped on each start: a start overtaken by a close or another start drops its stream
  stream: null, source: null, analyser: null, buf: null, raf: 0,
  target: null,
  folded: false,
  mutedUntil: 0,   // the microphone is ignored until then: a string's reference note is playing
  strings: [],
  recent: [],
  odd: 0,
  pitch: null,
  floor: null,
  heardAt: 0,
  shown: TUNER_REST,
  settleUntil: 0,
  settleNote: null, settleAim: null,
  aim: null,
  sliding: false,
  heardAim: null,
  waiting: false,
  fineNote: null,
  drawn: '',
  cell: 0, width: 0, fineWidth: 0,
};
const tunerFolded = () => tuner.folded;
const tunerFlats = (inst) => state.flats || Boolean(inst.tuning && inst.tuning.flats);
const tunerNote = (m) => pitchText(m, plainNote(m, tunerFlats(instrument())));
const tunerNoteHtml = (m) => { const n = plainNote(m, tunerFlats(instrument())); return `${esc(noteText(n))}<span class="tuner-oct">${Math.floor((m - n.acc) / 12) - 1}</span>`; };
const tunerLive = () => tuner.status === 'on' || tuner.status === 'asking';
function openTuner() {
  const inst = instrument();
  if (inst.piano || els.tuner.open) return;
  renderPitch();
  // a running metronome pauses while the tuner listens
  metro.paused = metroOn();
  if (metro.paused) stopMetronome();
  tuner.strings = inst.strings.slice();
  Object.assign(tuner, { target: null, folded: false, mutedUntil: 0, pitch: null, recent: [], odd: 0, shown: TUNER_REST, settleUntil: 0, settleNote: null, aim: null, sliding: false, heardAim: null, waiting: false, fineNote: null, drawn: '', floor: null });
  els.tunerTape.innerHTML = Array.from({ length: TUNER_HIGH - TUNER_LOW + 1 }, (_, i) => {
    const m = TUNER_LOW + i;
    return `<span class="tn" data-m="${m}">${tunerNoteHtml(m)}</span>`;
  }).join('');
  if (els.tuner.showModal) els.tuner.showModal(); else els.tuner.setAttribute('open', '');
  renderTuner();
  measureTuner();
  startMic();
  cancelAnimationFrame(tuner.raf);
  tuner.raf = requestAnimationFrame(tunerFrame);
}
function closeTuner() {
  if (els.tuner.open) { if (els.tuner.close) els.tuner.close(); else els.tuner.removeAttribute('open'); }
  tunerClosed();
}
function tunerClosed() {   // however the popup closed: microphone off, metronome back on if it was
  stopMic();
  cancelAnimationFrame(tuner.raf);
  tuner.status = 'off';
  if (metro.paused) { metro.paused = false; startMetronome(); }
}
function measureTuner() {
  const cell = els.tunerTape.firstElementChild;
  tuner.cell = cell ? cell.offsetWidth : 48;
  tuner.width = els.tunerStrip.clientWidth;
  tuner.fineWidth = els.tunerFine.clientWidth;
  tuner.drawn = '';
}
// Ask for the microphone. Refusals are either for good (site blocked, or
// no prompt shown: only browser settings can undo it) or for now (prompt
// dismissed: can ask again). The signal is kept raw: call processing (echo,
// noise, gain) blurs the pitch.
const MIC_ANSWER_MS = 400;   // a refusal faster than this was not answered by a person
async function startMic() {
  const token = ++tuner.token;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { setTunerStatus('unsupported'); return; }
  const a = audioOut();
  audioKind('play-and-record');   // before the microphone, after audio first starts (audioKind)
  setTunerStatus('asking');
  let stream;
  const asked = performance.now();
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch (err) {
    if (token !== tuner.token) return;
    // refused faster than anyone answers: no prompt was shown, and the browser
    // will not ask (Chrome after several dismissals, Android installed apps)
    const unasked = performance.now() - asked < MIC_ANSWER_MS;
    if (err && (err.name === 'NotFoundError' || err.name === 'OverconstrainedError')) setTunerStatus('nomic');
    else if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) setTunerStatus(await micBlocked() || unasked ? 'blocked' : 'dismissed');
    else setTunerStatus(err && err.name === 'NotSupportedError' ? 'unsupported' : 'error');
    return;
  }
  if (token !== tuner.token || !els.tuner.open || !a) { stream.getTracks().forEach((t) => t.stop()); if (!a && token === tuner.token) setTunerStatus('unsupported'); return; }
  wakeAudio();
  tuner.stream = stream;
  tuner.source = a.ctx.createMediaStreamSource(stream);
  tuner.analyser = a.ctx.createAnalyser();
  tuner.analyser.fftSize = 2 * (a.ctx.sampleRate > 50000 ? 8192 : 4096);
  tuner.source.connect(tuner.analyser);
  tuner.buf = new Float32Array(tuner.analyser.fftSize);
  Object.assign(tuner, { floor: null, warmUntil: performance.now() + TUNER_WARM_MS });
  setTunerStatus('on');
}
function stopMic() {
  tuner.token++;
  if (tuner.stream) tuner.stream.getTracks().forEach((t) => t.stop());
  if (tuner.source) tuner.source.disconnect();
  Object.assign(tuner, { stream: null, source: null, analyser: null, buf: null, pitch: null, recent: [] });
  if (audio) audioKind('playback');
}
// refused for good when the browser says so; when it cannot say, assume not
let micPermission = null;
async function micBlocked() {
  try {
    if (!micPermission) {
      micPermission = await navigator.permissions.query({ name: 'microphone' });
      // permission changed in browser settings while open: listen if granted, else offer to ask again
      micPermission.addEventListener('change', () => {
        if (!els.tuner.open || tunerLive()) return;
        if (micPermission.state === 'granted') startMic();
        else if (micPermission.state === 'prompt') setTunerStatus('dismissed');
      });
    }
    return micPermission.state === 'denied';
  } catch { return false; }
}
function setTunerStatus(status) {
  tuner.status = status;
  renderTuner();
}
const TUNER_MESSAGES = {
  blocked: ['The microphone is blocked', 'Allow it in your browser’s settings for this site.', ''],
  dismissed: ['The tuner needs the microphone', '', 'Allow microphone'],
  nomic: ['No microphone found', '', 'Try again'],
  unsupported: ['No microphone in this browser', '', ''],
  error: ['The microphone couldn’t start', '', 'Try again'],
};
function renderTuner() {
  const inst = instrument();
  const message = TUNER_MESSAGES[tuner.status];
  const folded = tunerFolded() && !message;   // no microphone: keep the strings, to tune by ear
  els.tunerFold.hidden = Boolean(message);
  els.tunerFold.setAttribute('aria-expanded', String(!folded));
  els.tunerFold.title = folded ? 'Show the strings' : 'Hide the strings: a chromatic tuner';
  els.tunerFold.setAttribute('aria-label', els.tunerFold.title);
  els.tunerHead.classList.toggle('folded', folded);
  els.tunerTuning.innerHTML = folded ? '<span class="inst-name">Chromatic</span>'
    : `<span class="inst-name">${esc(inst.name)}</span>${tuningName(inst) ? `<span class="inst-tuning">${esc(tuningName(inst))}</span>` : ''}`;
  els.tunerStrings.hidden = folded;
  // hidden, not removed: on narrow screens the tuning would jump lines as it appears
  els.tunerClear.style.visibility = folded || tuner.target === null ? 'hidden' : '';
  // built once on open, then only marked: a press keeps its button, splash and focus
  const built = tuner.strings.map((m) => tunerNote(m)).join(' ');
  if (els.tunerStrings.dataset.built !== built) {
    els.tunerStrings.dataset.built = built;
    els.tunerStrings.innerHTML = tuner.strings.map((m, s) => `<button type="button" class="tuner-string" data-s="${s}" aria-pressed="false" ` +
      `title="String ${tuner.strings.length - s}: ${esc(tunerNote(m))}. Tap to hear it and tune to it; tap again to hear it again (Clear stops tuning to it)">` +
      `<span class="tuner-num">${tuner.strings.length - s}</span><span class="tuner-name">${tunerNoteHtml(m)}</span></button>`).join('');
  }
  for (const el of els.tunerStrings.children) el.setAttribute('aria-pressed', String(!folded && tuner.target === Number(el.dataset.s)));
  els.tunerView.hidden = Boolean(message);
  els.tunerMessage.hidden = !message;
  if (message) {
    els.tunerHint.textContent = 'Tap a string to tune to it';
    els.tunerHint.className = 'tuner-hint';
    els.tunerMessageTitle.textContent = message[0];
    els.tunerMessageText.textContent = message[1];
    els.tunerMessageText.hidden = !message[1];
    els.tunerRetry.hidden = !message[2];
    els.tunerRetry.textContent = message[2];
  }
  for (const el of els.tunerTape.children) {
    const m = Number(el.dataset.m);
    el.classList.toggle('string', !folded && tuner.strings.includes(m));
    el.classList.toggle('target', !folded && tuner.target !== null && tuner.strings[tuner.target] === m);
  }
  tuner.fineNote = null;
  tuner.drawn = '';
  drawTuner();
}
function tunerFrame(now) {
  tuner.raf = requestAnimationFrame(tunerFrame);
  let heard = null;
  const muted = now < tuner.mutedUntil;
  if (muted && tuner.pitch !== null) Object.assign(tuner, { pitch: null, recent: [], odd: 0 });
  if (tuner.analyser && !muted) {
    tuner.analyser.getFloatTimeDomainData(tuner.buf);
    const folded = tunerFolded();
    // listen from a fifth below the lowest string; chromatic: everything
    const low = folded || !tuner.strings.length ? 25 : Math.max(25, midiHz(Math.min(...tuner.strings) - 7));
    heard = hearPitch(tuner.buf, tuner.analyser.context.sampleRate, low, 4200);
    if (heard !== null && tuner.attack && now >= tuner.settleUntil) Object.assign(tuner, { settleUntil: now + TUNER_SETTLE, settleNote: null });
  }
  // A note's octave is fixed when it starts (the attack): until the next
  // attack, a reading whole octaves away is that note. Fading strings make
  // readings jump octaves (fundamental fading first, or other strings
  // ringing under it); the string itself does not.
  if (heard !== null && tuner.pitch !== null && !tuner.attack) {
    const octaves = Math.round((heard - tuner.pitch) / 12);
    if (octaves && Math.abs(heard - 12 * octaves - tuner.pitch) < 0.6) heard -= 12 * octaves;
  }
  // A new note an octave above one of the strings (and not a string itself)
  // is that string: a phone often cannot hear a bass's fundamental. Not when
  // chromatic.
  else if (heard !== null && !tuner.folded) {
    const string = (m) => tuner.strings.some((open) => Math.abs(m - open) < 0.6);
    if (!string(heard) && string(heard - 12)) heard -= 12;
  }
  // while fading below the start level, only the followed note counts; anything else (hum, room) is ignored
  if (heard !== null && tuner.quiet && tuner.pitch !== null && Math.abs(heard - tuner.pitch) > 0.6) heard = null;
  // A note shows once steady: TUNER_STEADY close readings in a row (clicks
  // and stray readings move nothing), its pitch the median of the last
  // TUNER_MEDIAN; a reading far off starts a new note. Gone quiet, the strips
  // stay, dimmed, where the last note was.
  if (heard !== null) {
    const med = tuner.recent.length ? median(tuner.recent) : heard;
    if (Math.abs(heard - med) > 0.6) {
      tuner.odd++;
      if (tuner.odd >= TUNER_STEADY || tuner.pitch === null) { tuner.recent = [heard]; tuner.odd = 0; }
    } else {
      tuner.odd = 0;
      tuner.recent.push(heard);
      if (tuner.recent.length > TUNER_MEDIAN) tuner.recent.shift();
    }
    if (tuner.odd === 0 && tuner.recent.length >= TUNER_STEADY) { tuner.pitch = median(tuner.recent); tuner.heardAt = now; }
  } else {
    if (tuner.pitch === null) tuner.recent = [];
    if (tuner.pitch !== null && now - tuner.heardAt > TUNER_HOLD) Object.assign(tuner, { pitch: null, recent: [], odd: 0 });
  }
  // For TUNER_SETTLE after a pluck its cents are hidden: a plucked string
  // starts sharp and the body skews its fundamental. The note shows at once,
  // with its previous cents if it is the same note.
  let aim = tuner.pitch;
  if (now >= tuner.settleUntil) tuner.waiting = false;
  else if (tuner.pitch !== null) {
    const note = Math.round(tuner.pitch);
    if (note !== tuner.settleNote) {
      const kept = tuner.heardAim !== null && Math.round(tuner.heardAim) === note;
      Object.assign(tuner, { settleNote: note, settleAim: kept ? tuner.heardAim : note, waiting: !kept });
    }
    aim = tuner.settleAim;
  }
  // ignore moves under TUNER_STILL: a string's own wobble moves nothing, a peg turned does
  if (aim !== null && tuner.aim !== null && !tuner.waiting && Math.round(aim) === Math.round(tuner.aim) && Math.abs(aim - tuner.aim) < TUNER_STILL) aim = tuner.aim;
  if (aim !== null) tuner.heardAim = tuner.waiting ? null : aim;
  tuner.aim = aim;
  // eased by time elapsed, not frames (a 120 Hz screen as a 60 Hz one)
  const dt = Math.min(100, now - (tuner.frameAt || now));
  tuner.frameAt = now;
  if (aim !== null) {
    // reduced motion: jump to a new note instead of sliding along the strips
    if (glide() === 'auto' && Math.abs(aim - tuner.shown) > EASE_NEAR) tuner.shown = aim;
    if (Math.abs(aim - tuner.shown) > EASE_NEAR) tuner.sliding = true;
    else if (Math.abs(aim - tuner.shown) < 0.005) tuner.sliding = false;
    const ease = Math.abs(aim - tuner.shown) > EASE_NEAR ? EASE_BIG_MS : EASE_SMALL_MS;
    tuner.shown += (aim - tuner.shown) * (1 - Math.exp(-dt / ease));
    if (Math.abs(aim - tuner.shown) < 0.0005) tuner.shown = aim;
  }
  drawTuner();
}
const median = (list) => { const s = [...list].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
function drawTuner() {
  if (!els.tuner.open || els.tunerView.hidden) return;
  const folded = tunerFolded();
  const { shown } = tuner;
  // In tune within IN_TUNE, out again only past one cent more, so a note at
  // the edge does not blink. While sliding to a new note, judge where it is
  // going, not every cent it passes.
  const near = tuner.pitch === null ? null : Math.round(tuner.pitch);
  const pitch = tuner.pitch === null ? null : tuner.sliding ? tuner.aim : shown;
  const cents = pitch === null ? 0 : (pitch - near) * 100;
  const onString = near !== null && (folded || tuner.strings.includes(near));
  const ok = onString && !tuner.waiting && Math.abs(cents) <= IN_TUNE + (tuner.inTune ? 1 : 0);
  tuner.inTune = ok;
  const target = folded || tuner.target === null ? null : tuner.strings[tuner.target];
  els.tunerTape.style.transform = `translateX(${(tuner.width / 2 - (shown - TUNER_LOW + 0.5) * tuner.cell).toFixed(1)}px)`;
  const around = Math.max(TUNER_LOW, Math.min(TUNER_HIGH, Math.round(shown)));
  if (around !== tuner.fineNote) drawFine(around, folded);
  els.tunerFineTape.style.transform = `translateX(${(tuner.fineWidth / 2 - (shown * 100 - ((around - 1) * 100 - 50)) * FINE_PX).toFixed(1)}px)`;
  const targetX = target === null ? null : tuner.width / 2 + (target - shown) * tuner.cell;
  const edge = tuner.width * 0.14;
  const side = targetX === null ? '' : targetX < edge ? 'left' : targetX > tuner.width - edge ? 'right' : '';
  const hint = tunerHint(pitch, near, cents, ok, target);
  const key = [near, ok, side, hint.text, tuner.status].join('|');
  if (key === tuner.drawn) return;
  tuner.drawn = key;
  els.tunerView.classList.toggle('idle', pitch === null);
  els.tunerView.classList.toggle('ok', ok);
  els.tunerView.dataset.note = near === null ? '' : String(near);
  for (const el of els.tunerTape.querySelectorAll('.near, .ok')) el.classList.remove('near', 'ok');
  for (const el of els.tunerFineTape.querySelectorAll('.ok')) el.classList.remove('ok');
  if (near !== null) {
    const el = els.tunerTape.querySelector(`[data-m="${near}"]`);
    if (el) el.classList.add('near', ...(ok ? ['ok'] : []));
    if (ok) for (const el of els.tunerFineTape.querySelectorAll(`[data-m="${near}"]`)) el.classList.add('ok');
  }
  els.tunerLeft.hidden = side !== 'left';
  els.tunerRight.hidden = side !== 'right';
  if (side) els[side === 'left' ? 'tunerLeft' : 'tunerRight'].querySelector('.tuner-edge-name').innerHTML = tunerNoteHtml(target);
  for (const el of els.tunerStrings.children) el.classList.toggle('ok', ok && !folded && tuner.strings[Number(el.dataset.s)] === near);
  els.tunerHint.innerHTML = hint.html;
  els.tunerHint.className = `tuner-hint${hint.cls ? ` ${hint.cls}` : ''}`;
}
const ARROW_UP = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg>';
const ARROW_DOWN = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M6 13l6 6 6-6"/></svg>';
function tunerHint(pitch, near, cents, ok, target) {
  const say = (parts, cls = '', icon = '') => ({
    text: parts.map((p) => (typeof p === 'number' ? tunerNote(p) : p)).join(''),
    html: `${icon}<span>${parts.map((p) => (typeof p === 'number' ? tunerNoteHtml(p) : esc(p))).join('')}</span>`,
    cls,
  });
  if (tuner.status === 'asking') return say(['Allow the microphone to start']);
  if (pitch === null) return say(tunerFolded() ? ['Play a note'] : target === null ? ['Play a string to tune to it'] : ['Play the ', target, ' string']);
  if (tuner.waiting) return say([near]);
  if (target !== null) {
    const off = (pitch - target) * 100;
    // use the same in-tune state as the strips, hysteresis included
    if (ok && near === target) return say([target, ' in tune'], 'ok');
    const steps = Math.round(Math.abs(off) / 100);
    const far = Math.abs(off) < 100 ? `${Math.round(Math.abs(off))} cents` : `${steps} semitone${steps === 1 ? '' : 's'}`;
    return say([off < 0 ? 'Tune up to ' : 'Tune down to ', target, `, ${far}`], 'turn', off < 0 ? ARROW_UP : ARROW_DOWN);
  }
  if (ok) return say([near, ' in tune'], 'ok');
  const by = Math.round(Math.abs(cents));
  return say(by ? [near, `, ${by} cent${by === 1 ? '' : 's'} ${cents < 0 ? 'flat' : 'sharp'}`] : [near]);
}
// the fine strip around a note: ticks every 5 cents, numbers every 10, the
// in-tune band (grey for a string, purple for the target), neighbours too
function drawFine(around, folded) {
  tuner.fineNote = around;
  const html = [];
  const x = (k, c) => ((k - (around - 1)) * 100 + c + 50) * FINE_PX;
  for (let k = around - 1; k <= around + 1; k++) {
    if (k < TUNER_LOW || k > TUNER_HIGH) continue;
    const string = !folded && tuner.strings.includes(k);
    const target = !folded && tuner.target !== null && tuner.strings[tuner.target] === k;
    html.push(`<span class="fz${string ? ' string' : ''}${target ? ' target' : ''}" data-m="${k}" style="left:${x(k, -IN_TUNE)}px;width:${2 * IN_TUNE * FINE_PX}px"></span>`);
    for (let c = -50; c < 50; c += 5) {
      const cls = c === 0 ? ' zero' : c % 10 === 0 ? ' major' : '';
      html.push(`<span class="ft${cls}" style="left:${x(k, c)}px"></span>`);
      if (c && c % 10 === 0 && Math.abs(c) < 50) html.push(`<span class="fl" style="left:${x(k, c)}px">${c > 0 ? '+' : '−'}${Math.abs(c)}</span>`);
    }
    html.push(`<span class="fl name${string ? ' string' : ''}" data-m="${k}" style="left:${x(k, 0)}px">${tunerNoteHtml(k)}</span>`);
  }
  els.tunerFineTape.innerHTML = html.join('');
  tuner.drawn = '';
}
// a string tapped: play it and make it the target (again: plays again; Clear removes the target)
function pickTunerString(s) {
  playNote(tuner.strings[s]);
  tuner.target = s;
  // the microphone would hear it: ignored for 95% of its length; the rest is too faint to start a note
  tuner.mutedUntil = performance.now() + (pluckSeconds(tuner.strings[s]) * 950 * PITCH_USUAL) / pitchA;
  renderTuner();
  ping(els.tunerStrings.children[s]);
}
function clearTunerTarget() {
  tuner.target = null;
  renderTuner();
}
function foldTuner() {
  tuner.folded = !tuner.folded;
  // Restart the note so its octave is worked out by the new mode's rules;
  // otherwise 220 Hz read as the A2 string in guitar mode would stay A2.
  Object.assign(tuner, { pitch: null, recent: [], odd: 0 });
  renderTuner();
}

// --- Metronome ---
// A bar of clicks rendered for the tempo and time signature, looped by the
// audio clock: sample-accurate however busy the page, and running in
// hidden tabs. Changes apply from the next beat, the count going on (a new
// time signature restarts at its first beat). Beat 1 is a higher "tic",
// others "tac"; in compound meters each group's first is a little louder.
// It runs until stopped, even with its popup closed, and pauses while the
// tuner listens.
const METRO_MIN = 30;
const METRO_MAX = 250;
const METRO_KEY = 'frettle-metronome';
// In quarters, then eighths: each with its usual grouping, then other
// common ones; tapping the beats row cycles through them (cycleGroups).
const METERS = [
  { name: '2/4', groups: [2] }, { name: '3/4', groups: [3] }, { name: '4/4', groups: [4], alts: [[2, 2]] },
  { name: '5/4', groups: [5], alts: [[3, 2], [2, 3]] }, { name: '7/4', groups: [4, 3], alts: [[3, 4], [2, 2, 3]] },
  { name: '5/8', groups: [3, 2], alts: [[2, 3]] }, { name: '6/8', groups: [3, 3], alts: [[2, 2, 2]] },
  { name: '7/8', groups: [2, 2, 3], alts: [[3, 2, 2], [2, 3, 2]] }, { name: '9/8', groups: [3, 3, 3], alts: [[2, 2, 2, 3], [3, 2, 2, 2]] },
  { name: '12/8', groups: [3, 3, 3, 3], alts: [[6, 6]] },
];
const meterLevels = (meter, groups = meterGroups(meter)) => (meter === null ? [2] : groups.flatMap((n, g) => Array.from({ length: n }, (_, i) => (i ? 2 : g ? 1 : 0))));
// its grouping as chosen, else as usual (7/8: 2+2+3)
const meterGroups = (meter) => (meter === null ? [1] : metro.groups[meter] || METERS.find((m) => m.name === meter).groups);
const meterBeats = (meter) => METERS.find((m) => m.name === meter).groups.reduce((a, b) => a + b, 0);
function groupings(meter) {
  if (meter === null) return [[1]];
  const { groups, alts = [] } = METERS.find((m) => m.name === meter);
  return [groups, ...alts, ...(groups.length > 1 ? [[meterBeats(meter)]] : [])];
}
const TEMPO_NAMES = [[40, 'Grave'], [60, 'Largo'], [66, 'Larghetto'], [76, 'Adagio'], [108, 'Andante'], [120, 'Moderato'], [156, 'Allegro'], [176, 'Vivace'], [200, 'Presto'], [Infinity, 'Prestissimo']];
const tempoName = (bpm) => TEMPO_NAMES.find(([upTo]) => bpm < upTo)[1];
const metro = {
  bpm: 100, meter: '4/4', loaded: false,
  bars: [],        // scheduled bars, latest last: { src, from (audio time it starts), start (its beat 0), dur (a beat), beats, first, meter }
  taps: [],
  raf: 0, beat: null, retimed: 0, retimer: 0, newMeter: false,
  paused: false,
  groups: {},      // a grouping chosen for the current time signature, if not its usual one: { '7/8': [3, 2, 2] }
};
function loadMetronome() {
  if (metro.loaded) return;
  metro.loaded = true;
  try {
    const saved = JSON.parse(localStorage.getItem(METRO_KEY)) || {};
    if (saved.meter === null || METERS.some((m) => m.name === saved.meter)) metro.meter = saved.meter;
    if (Number.isFinite(saved.bpm)) metro.bpm = Math.max(METRO_MIN, Math.min(METRO_MAX, Math.round(saved.bpm)));
    const groups = metro.meter !== null && (saved.groups || {})[metro.meter];
    const known = groups && groupings(metro.meter).find((g) => String(g) === String(groups));
    if (known) metro.groups[metro.meter] = known;
  } catch { }
}
const saveMetronome = () => { try { localStorage.setItem(METRO_KEY, JSON.stringify({ bpm: metro.bpm, meter: metro.meter, groups: metro.groups })); } catch { } };
// the beats row tapped: the next grouping (back to the usual after the
// last), from the next beat if playing
function cycleGroups() {
  const meter = metro.meter;
  const ways = groupings(meter);
  if (ways.length < 2) return;
  const now = ways.findIndex((g) => String(g) === String(meterGroups(meter)));
  const next = ways[(now + 1) % ways.length];
  if (next === ways[0]) delete metro.groups[meter]; else metro.groups[meter] = next;
  metroChanged();
}

// A click: a struck wooden block: a few inharmonic resonances dying within
// tens of ms, a short knock, and a ~2 ms noise burst at the block's
// resonance; nothing sharp, little above 4 kHz. Pitches E6/D6/C6 for the
// first beat, a group's first, and other beats.
const metroClicks = new Map();
function metroClick(rate, level) {
  const hz = [1318.5, 1174.7, 1046.5][level];
  const peak = [0.76, 0.53, 0.63][level];   // about 1.5 dB apart as heard; balanced against notes and strums (metroLoop)
  const modes = [[1, 1, 0.022], [2.3, 0.7, 0.012], [3.4, 0.4, 0.007]];   // [× hz, level, seconds to decay to a third]
  const n = Math.round(rate * 0.11);
  const fade = Math.round(rate * 0.012);
  const r = Math.exp((-Math.PI * hz * 0.9) / rate);
  const c = 2 * r * Math.cos((2 * Math.PI * hz * 2.2) / rate);
  const x = new Float32Array(n);
  let seed = 7;
  let y1 = 0;
  let y2 = 0;
  let max = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    let v = 0;
    for (const [k, a, tau] of modes) v += a * Math.exp(-t / tau) * Math.sin(2 * Math.PI * hz * k * t);
    v += 0.3 * Math.exp(-t / 0.005) * Math.sin(2 * Math.PI * hz * 0.32 * t);
    seed = (seed * 16807) % 2147483647;
    const y = ((seed / 2147483647) * 2 - 1) * Math.exp(-t / 0.0015) + c * y1 - r * r * y2;
    y2 = y1;
    y1 = y;
    v += 0.2 * y;
    v *= Math.min(1, t / 0.0004) * Math.min(1, (n - i) / fade);
    x[i] = v;
    max = Math.max(max, Math.abs(v));
  }
  for (let i = 0; i < n; i++) x[i] *= peak / max;
  return x;
}
// a bar a whole number of samples long, each beat exactly a share of it
function metroBar(ctx) {
  const rate = ctx.sampleRate;
  if (!metroClicks.has(rate)) metroClicks.set(rate, [0, 1, 2].map((level) => metroClick(rate, level)));
  const clicks = metroClicks.get(rate);
  const levels = meterLevels(metro.meter);
  const beats = levels.length;
  const length = Math.round((beats * 60 * rate) / metro.bpm);
  const buffer = ctx.createBuffer(1, length, rate);
  const data = buffer.getChannelData(0);
  levels.forEach((level, b) => {
    const at = Math.round((b * length) / beats);
    data.set(clicks[level].subarray(0, length - at), at);
  });
  return { buffer, beats, dur: length / rate / beats };
}
function metroLoop(when, first) {
  const a = audio;
  const { buffer, beats, dur } = metroBar(a.ctx);
  const src = a.ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  src.connect(a.out.direct || a.out);   // bypasses the limiter, which would take a click's sharp onset for a loud sound and duck everything
  src.start(when, first * dur);
  return { src, from: when, start: when - first * dur, dur, beats, first, meter: metro.meter };
}
const metroOn = () => metro.bars.length > 0;
function startMetronome() {
  const a = audioOut();
  if (!a) return;
  stopMetronome();
  metro.bars = [metroLoop(a.ctx.currentTime + 0.06, 0)];
  renderMetronome();
  metroFrame();
}
function stopMetronome() {
  for (const bar of metro.bars) { try { bar.src.stop(); } catch { } }
  metro.bars = [];
  clearTimeout(metro.retimer);
  metro.retimer = 0;
  cancelAnimationFrame(metro.raf);
  showMetroBeat(-1);
  renderMetronome();
}
// Tempo or time signature changed while playing: the new bar starts at the
// next beat far enough ahead to be on time; the old one stops there, and a
// bar still to come is replaced.
function retimeMetronome(newMeter) {
  if (!metroOn()) return;
  const now = audio.ctx.currentTime;
  const last = metro.bars[metro.bars.length - 1];
  let when;
  let first;
  if (now < last.from - 0.01) {
    try { last.src.stop(); } catch { }
    metro.bars.pop();
    when = last.from;
    first = newMeter ? 0 : last.first;
  } else {
    let k = Math.floor((now - last.start) / last.dur) + 1;
    if (last.start + k * last.dur - now < 0.03) k++;
    when = last.start + k * last.dur;
    first = newMeter ? 0 : k % last.beats;
    last.src.stop(when);
  }
  metro.bars.push(metroLoop(when, first));
  metro.bars.splice(0, Math.max(0, metro.bars.length - 3));
}
// while dragging the tempo, retime at most every METRO_RETIME ms (the last change always)
const METRO_RETIME = 80;
function metroChanged(newMeter = false) {
  saveMetronome();
  renderMetronome();
  if (!metroOn()) return;
  metro.newMeter = metro.newMeter || newMeter;
  if (metro.retimer) return;
  const go = () => { metro.retimer = 0; metro.retimed = performance.now(); const m = metro.newMeter; metro.newMeter = false; retimeMetronome(m); };
  const wait = METRO_RETIME - (performance.now() - metro.retimed);
  if (wait <= 0) go(); else metro.retimer = setTimeout(go, wait);
}
function setMetroTempo(bpm) {
  bpm = Math.max(METRO_MIN, Math.min(METRO_MAX, Math.round(bpm)));
  if (bpm === metro.bpm) return;
  metro.bpm = bpm;
  metroChanged();
}
function setMetroMeter(meter) {
  metro.meter = meter === metro.meter ? null : meter;
  metro.groups = {};
  metroChanged(true);
}
// tap tempo from the last 6 taps; a gap over 2 s (slower than the slowest tempo) starts over
function tapTempo(now = performance.now()) {
  const taps = metro.taps;
  if (taps.length && now - taps[taps.length - 1] > 2000) taps.length = 0;
  taps.push(now);
  if (taps.length > 6) taps.shift();
  const btn = els.metroTap;
  btn.classList.remove('tapped');
  void btn.offsetWidth;
  btn.classList.add('tapped');
  if (taps.length >= 2) setMetroTempo(60000 / ((taps[taps.length - 1] - taps[0]) / (taps.length - 1)));
}
// Where the clicks are as heard now: { bar, k (beat in the bar), into
// (0..1 through it) }, or null. Uses the audio output timestamp when
// available (else currentTime minus latency), METRO_LEAD ahead for a frame
// on its way to the screen.
const METRO_LEAD = 0.02;
function metroHeard(lead = 0) {
  if (!metroOn() || audio.ctx.state !== 'running') return null;
  const ctx = audio.ctx;
  const stamp = ctx.getOutputTimestamp ? ctx.getOutputTimestamp() : null;
  const t = (stamp && stamp.performanceTime > 0 ? stamp.contextTime + (performance.now() - stamp.performanceTime) / 1000
    : ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0)) + lead;
  let bar = null;
  for (const b of metro.bars) if (b.from <= t) bar = b;
  if (!bar) return null;
  const at = (t - bar.start) / bar.dur + 1e-6;
  const k = Math.floor(at);
  return { bar, k, into: at - k };
}
// Beat dots follow what is heard each frame while the popup is open: lit
// at the click, fading quickly, out just before the next beat (with no
// time signature the one dot blinks each beat).
const METRO_FADE = 0.08;   // s its fade lasts (at most a quarter of a beat)
const METRO_OFF = 0.07;    // s it is out before the next beat (at most a fifth)
function metroFrame() {
  cancelAnimationFrame(metro.raf);
  metro.raf = 0;
  if (!metroOn() || !els.metronome.open) return;
  metro.raf = requestAnimationFrame(metroFrame);
  const h = metroHeard(METRO_LEAD);
  if (!h || h.bar.meter !== metro.meter) { showMetroBeat(-1); return; }
  const { bar, k, into } = h;
  const fade = Math.min(METRO_FADE, bar.dur / 4);
  els.metroBeats.style.setProperty('--fade', `${Math.round(fade * 1000)}ms`);
  showMetroBeat(((k % bar.beats) + bar.beats) % bar.beats, `${bar.from}:${k}`, (1 - into) * bar.dur < fade + Math.min(METRO_OFF, bar.dur / 5));
}
function showMetroBeat(beat, which = String(beat), ending = false) {
  const dots = [...els.metroBeats.querySelectorAll('.metro-beat')];
  if (which !== metro.beat) {
    metro.beat = which;
    dots.forEach((dot, i) => { dot.classList.remove('on', 'ending'); if (i === beat) dot.classList.add('on'); });
  }
  if (dots[beat]) dots[beat].classList.toggle('ending', ending);
}
function renderMetronome() {
  if (!els.metronome) return;
  const { bpm, meter } = metro;
  els.metroBpm.textContent = bpm;
  els.metroMarking.textContent = tempoName(bpm);
  els.metroTempo.value = bpm;
  els.metroTempo.style.setProperty('--f', ((bpm - METRO_MIN) / (METRO_MAX - METRO_MIN)).toFixed(4));
  els.metroTempo.setAttribute('aria-valuetext', `${bpm} BPM, ${tempoName(bpm)}`);
  els.metroSlower.disabled = bpm <= METRO_MIN;
  els.metroFaster.disabled = bpm >= METRO_MAX;
  for (const b of els.metroMeters.children) {
    b.setAttribute('aria-pressed', String(b.dataset.meter === meter));
    b.title = b.dataset.meter === meter ? 'Tap again for none: every beat the same' : '';
  }
  // Redrawn for another time signature or grouping: a group's first dot a
  // little apart and bigger; with no time signature, one full-size dot.
  // Tapping the row cycles groupings.
  const groups = meterGroups(meter);
  const drawn = `${meter}:${groups}`;
  if (els.metroBeats.dataset.drawn !== drawn) {
    els.metroBeats.dataset.drawn = drawn;
    els.metroBeats.innerHTML = meterLevels(meter).map((level, i) => `<span class="metro-cell${level === 1 ? ' group' : ''}"><span class="metro-beat${level === 0 || meter === null ? ' first' : ''}"></span></span>`).join('');
    metro.beat = null;
    fitMetroBeats();
  }
  const ways = groupings(meter);
  const said = meter === null ? 'Every beat the same' : groups.length > 1 ? `Grouped ${groups.join('+')}` : `${meterBeats(meter)} beats, no groups`;
  els.metroBeats.disabled = ways.length < 2;
  els.metroBeats.setAttribute('aria-label', ways.length < 2 ? said : `${said}: tap for another grouping`);
  els.metroBeats.title = ways.length < 2 ? '' : `${said} (tap for another grouping)`;
  const on = metroOn();
  els.metroOpen.classList.toggle('on', on);
  els.metroTool.classList.toggle('on', on);
  els.metroStop.hidden = !on;
  els.metroShown.textContent = bpm;
  els.metroOpen.setAttribute('aria-label', on ? `Metronome, ${bpm} BPM` : 'Metronome');
  els.metroOpen.title = on ? `Metronome: on, ${bpm} BPM` : 'Metronome: keep time';
  els.metroGo.innerHTML = `${on ? STOP_ICON : PLAY_ICON}<span class="tx">${playStopLabel(on, 'Start')}</span>`;
  els.metroGo.setAttribute('aria-label', on ? 'Stop' : 'Start');
  els.metroGo.title = `${on ? 'Stop' : 'Start'} (Space)`;
}
// Dots as big as the row allows (as set, else .smaller, else .smallest),
// keeping a lit dot's border METRO_CLEAR px clear of the next. Measured
// once visible (a hidden popup measures nothing), when redrawn, and on
// resize.
const METRO_CLEAR = 2;
const METRO_SIZES = [['', 3], ['smaller', 3], ['smallest', 2]];
function fitMetroBeats() {
  const row = els.metroBeats;
  if (!els.metronome.open) return;
  // cell centres in the popup's own scale: it grows in from 98%
  const scale = row.getBoundingClientRect().width / row.offsetWidth || 1;
  const cells = [...row.querySelectorAll('.metro-cell')];
  const at = cells.map((cell) => { const b = cell.getBoundingClientRect(); return (b.left + b.right) / 2 / scale; });
  for (const [size, border] of METRO_SIZES) {
    row.classList.remove('smaller', 'smallest');
    if (size) row.classList.add(size);
    const r = cells.map((cell) => cell.firstElementChild.offsetWidth / 2);
    if (size === 'smallest' || !at.some((x, i) => i > 0 && x - at[i - 1] - (r[i - 1] + r[i] + border) < METRO_CLEAR)) return;
  }
}
function openMetronome() {
  if (els.metronome.open) return;
  loadMetronome();
  if (!els.metroMeters.children.length) {
    els.metroMeters.innerHTML = METERS.map(({ name }) => {
      const [top, bottom] = name.split('/');
      return `<button type="button" class="metro-meter" data-meter="${name}" aria-pressed="false" aria-label="${name}"><span aria-hidden="true">${top}</span><span aria-hidden="true">${bottom}</span></button>`;
    }).join('');
  }
  metro.taps = [];
  metro.beat = null;
  renderMetronome();
  if (els.metronome.showModal) els.metronome.showModal(); else els.metronome.setAttribute('open', '');
  fitMetroBeats();
  els.metroGo.focus({ preventScroll: true });
  metroFrame();
}
function closeMetronome() {
  if (els.metronome.open) { if (els.metronome.close) els.metronome.close(); else els.metronome.removeAttribute('open'); }
}
// − and +: one step per press, accelerating while held; Enter or Space,
// one step. Mouse and pen step on press; touch as onPress (after
// TAP_DELAY or on lift, never after a swipe). While held: no long-press
// menu (.hold-step) and no scrolling, which would end the hold.
function holdStep(btn, step) {
  btn.classList.add('hold-step');
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  let timer = 0;
  let touch = null;
  const stop = () => { clearTimeout(timer); timer = 0; touch = null; };
  const again = (wait) => { timer = setTimeout(() => { step(); if (btn.disabled) stop(); else again(wait > 100 ? 100 : Math.max(35, wait * 0.93)); }, wait); };
  const start = (wait) => { step(); if (btn.disabled) stop(); else again(wait); };
  btn.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || btn.disabled) return;
    stop();
    if (e.pointerType !== 'touch') { start(400); return; }
    if (stillScrolling()) return;
    const press = { id: e.pointerId, x: e.clientX, y: e.clientY, held: false };
    touch = press;
    timer = setTimeout(() => { press.held = true; start(400 - TAP_DELAY); }, TAP_DELAY);
  });
  btn.addEventListener('pointermove', (e) => {
    if (touch && !touch.held && touch.id === e.pointerId && Math.hypot(e.clientX - touch.x, e.clientY - touch.y) > TAP_SLOP) stop();
  });
  btn.addEventListener('pointerup', (e) => {
    if (touch && touch.id === e.pointerId && !touch.held) { stop(); step(); return; }
    stop();
  });
  for (const type of ['pointerleave', 'pointercancel']) btn.addEventListener(type, stop);
  btn.addEventListener('touchmove', (e) => { if (touch && touch.held && e.cancelable) e.preventDefault(); }, { passive: false });
  btn.addEventListener('click', (e) => { if (e.detail === 0) step(); });
}
