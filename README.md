# Frettle

A chord and scale visualizer for guitar, bass, ukulele, mandolin, mandola, banjo, banjo guitar and piano. Pick a chord or a scale and see where every note sits on the neck or the keys.

**Try it at [frettle.gruvw.com](https://frettle.gruvw.com)**

<p align="center">
  <img src="docs/images/desktop.png" alt="Frettle on a laptop: A minor pentatonic with its first group outlined, and an Am7 chord shape at the nut" width="100%">
</p>

<p align="center">
  <img src="docs/images/phone-neck.png" alt="Frettle on a phone: a G chord shape over the G major scale" width="280">
  &nbsp;&nbsp;
  <img src="docs/images/phone-chord.png" alt="Frettle on a phone: the chord panel open for A minor on a ukulele" width="280">
</p>

## What it does

- Every note on the neck of a guitar, bass, ukulele, mandolin, mandola, banjo or banjo guitar, or on the keys of an 88-key piano or a 97-key uniso
- Alternate tunings: Drop D, DADGAD, open G, low G ukulele, banjo double C and more, or custom ones, saved by name
- Chords in any key, every shape up the neck, with intervals on each note
- Name a chord: place notes on the neck to see which chord they make, any shape kept
- Scales and modes, one hand-sized group at a time (pentatonic boxes, CAGED positions)
- Shows when a chord fits the scale
- Notes spelled for the key: F♯ in D major, B♭ in F major
- Circle of fifths: a key's chords with their numerals and functions
- Tap a note to hear it, strum a chord, play a scale
- Tuner: listens through the microphone, the tuning's strings marked (or chromatic), or tune by ear
- Metronome: tap tempo, time signatures, the first beat marked
- Reference pitch: A = 440 Hz or any other, for the tuner and the sounds
- Capo, octave shading and a left-handed mode
- Chord list: the chords of a song, each keeping its shape
- Share links: pick what goes in (neck, chord, scale, chord list)

**Note**: no account needed, works on phones and offline, installable (PWA)

## Running it yourself

There's nothing to build or install. The static website is in the `web/` directory: HTML, CSS and JS files, plus the manifest, service worker and icons.

```sh
cd web
python3 -m http.server
```

Then open http://localhost:8000. Opening `index.html` straight from disk works too, without offline mode.

No frameworks or libraries. The sound is rebuilt in the browser from recorded notes, and settings are saved in localStorage.

The tests need Node 22 and nothing else:

```sh
node --test "test/*.test.js"
```

## Credits

The sounds in the app are rebuilt from these recordings, tuned and blended along the way:

- Piano: [Salamander Grand Piano](https://sfzinstruments.github.io/pianos/salamander) by Alexander Holm, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)
- Guitar, ukulele, mandolin and mandola: [Meta Nylon Guitar](https://github.com/facebookincubator/Meta-open-sound) by Meta, [CC0](https://creativecommons.org/publicdomain/zero/1.0/)
- Bass: [Meta Electric Bass](https://github.com/facebookincubator/Meta-open-sound) by Meta, [CC0](https://creativecommons.org/publicdomain/zero/1.0/)
- Banjo and banjo guitar: Fluid (R3) SoundFont by Frank Wen, © 2000-2002, 2008, [MIT](https://sources.debian.org/copyright/license/fluid-soundfont/3.1-1)

## Support

Frettle is free, with no ads. It can be supported on Ko-fi:

[![Support Frettle on Ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/gruvw)
