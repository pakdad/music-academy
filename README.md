# Music Academy

**Live: https://music-academy.pakdad.workers.dev**

Music theory practice at the keyboard, for grown-ups who want to **read faster** and **find their bearings in a
new score quickly**: what key is this in, which notes are these, what are the chords doing?

Everything runs in the browser. The server only hands out static files, and progress stays on the device.
It's best with a digital piano connected over MIDI, and works with an on-screen keyboard and answer buttons too.

| Drill | What it trains |
| --- | --- |
| **Note reading** | Treble, bass or grand staff. See a note and play the exact key (octave included), or name it. Ledger lines (up to four), accidentals, or notes that follow a real key signature. Single notes, or rows of 4 or 8 to read ahead. |
| **Key signatures** | Signature → key (tap it or play the tonic), and key → signature. Major and minor, up to 7 ♯/♭, treble and bass. After a miss it shows the rule of thumb (last sharp + half step; second-to-last flat). |
| **Chords** | Triads and seventh chords (major, minor, dim, aug, 7, maj7, m7, ø7, °7), root position or all inversions. Name them from the staff, play them from the staff (the written bass must be lowest), or play them from a chord symbol. |
| **Scales** | Play a scale from memory or from the notes (1–2 octaves, up or up-and-down, any starting octave), name a scale from the staff, or recognise major, minor and the modes **by ear** over a drone. |
| **Progressions** | The first look at a new piece: a 4-bar progression on the grand staff. Name the key (major or its relative minor? the chords decide), then each bar as a Roman numeral, then hear it. Also: recognise a progression by ear, or play one in any key from its numerals. |
| **Famous progressions** | 26 progressions everyone has heard, in six groups: pop (I–V–vi–IV, the fifties, the royal road), rock (I–♭VII–IV), house and electronic (the four chords in minor, a trance loop, the deep house and Dorian vamps, parallel chord-memory sevenths, the synth-pop loop), blues (12 bars, quick change, minor), jazz (ii–V–I, the turnaround, the circle in minor) and classical/flamenco (Pachelbel's Canon, the Andalusian cadence, La Folia, the cadences). Each with what it is, songs it's heard in, and all 12 keys; as a chord chart, in notation with a smooth voicing, and on the keys. **Listen**, or **Play along** with a count-in: every chord is checked as it comes (MIDI or the on-screen keys), round after round. |
| **Pieces** | 19 short pieces in three levels with real rhythm: public-domain classics (Beethoven's Ode to Joy and Für Elise, Bach's Prelude in C, Pachelbel's Canon, Haydn's Surprise theme, Dvořák's Largo, Petzold's Minuet in G), traditional tunes, and studies written for this site. **Finger numbers** on request. **Wait for me** waits for the right notes; **Play along** counts in, runs the metronome and judges every note for pitch and timing (early/late, in ms); **Listen** plays it with a playhead. Practise one hand while the other plays itself, at any tempo. Each classic links to its full score on IMSLP. |
| **Rhythm** | Read a rhythm on a one-line staff and tap it in time (any key, the pad, Space): five levels from whole notes to sixteenths, dotted rhythms, syncopation and rests. Every note is judged early or late; the rhythm figures you miss come back more often. |
| **Metronome & timing** | A metronome that listens: 2/4 to 6/8, subdivisions, accent, tap tempo, and *silent bars* (the click drops out, you keep going). Every note you play is placed against the beat: how many ms early or late, your average and your spread. *Measure my delay* calibrates the delay of your setup; Play along uses it too. |

### Chord book

Not a drill: a reference for both instruments (**Chord book** at the top of the home page, and the book icon in the
chord drills). Pick a root and one of 21 chord types (triads, sus, power chords, sixths, sevenths, add9 and ninths),
type a symbol (`F#m7`, `Bb/D`, `CΔ7`, German `Fism7`, `B`, `H`), or play the chord on a MIDI keyboard. It shows the
chord's notes with their degrees, then the ways to play it:

- **Piano**: usual (close, root at the bottom), easy (root in the left hand, or without the fifth), broad (octaves,
  spread over two hands) and every inversion, each on a keyboard and in notation with **finger numbers**, for the
  right or the left hand.
- **Guitar**: the usual shape (open chord, or the barre if there is none), an easy shape when the usual one needs a
  big barre, the movable E, A and D shapes, the chord over its other bass notes (C/E, D/F♯), and every inversion on
  three or four neighbouring strings: chord boxes with **fingers** and the root marked, and the tab beside them.

The voicings are worked out in `shared/chordbook.js`, not stored: guitar shapes come from movable templates, the
common open chords and a search over the neck, each given fingers by trying every grip (one finger per note, barres)
and keeping the easiest. `tools/check.mjs` checks every chord on every root: right notes and bass, piano fingers
that rise from the thumb within a hand's reach, guitar fingers that exist (at most four, no barre over an open
string), plus shapes players know (F xx3211, C/E 032010, D/F♯ 200232, the 1 3 4 2 1 1 barre).

### Circle of fifths

Also for both instruments: every major key on the outer ring, its relative minor inside, and the diminished chord of
each key in the middle. Tap a key for its signature (with the notes), its scale on the staff and to hear, its seven
chords (each linking to the chord book), its neighbours (dominant, subdominant, relative, parallel) and the famous
progressions in that key; the chords of the key light up around it with their numerals. **How the circle works**
explains the order of sharps and flats and the enharmonic keys. The **quiz** asks for a signature, a relative key or
a fifth up or down, with the names on the circle or hidden until you've answered.

### Music stand

A page of its own (**Music stand** next to Piano and Guitar on the home page) for whole scores with several parts.
Open MusicXML (.musicxml, .xml, .mxl) from MuseScore, Sibelius, Finale, Dorico or Guitar Pro, or try the sample (Ode to
Joy for melody, piano and guitar with tab; Amazing Grace as a song with chords). The score is drawn in full, as written: every part and staff, tab, chord
symbols, repeats, voltas and D.S./D.C. (playback follows them). Scores stay on the device (IndexedDB).

- **Parts**: show or hide each part, give it a sound (piano, guitar, bass, a held tone, or silent) and a volume,
  rename it, and tick the part you play. A piano part can be played with both hands or one staff only; a piano
  written as two parts (right, left) counts as one. The music stand picks your part by itself from the instrument
  you play.
- **Wait for me** stops at each of your notes until you play them; **Play along** counts in a full bar and judges
  every note for pitch and timing; **Listen** plays all parts with the cursor. Tempo 25–200 %, loop any bars
  (repeats count), metronome, transpose ±12 (the score is redrawn in the new key), size. Click a note to start there.
- **Piano** through MIDI or the on-screen keys (they span your part's range and light up the next notes).
  **Guitar** through the microphone: single notes by pitch class, strummed chords by their sound.
- The **metronome** clicks in Play along and Listen, accented on the first beat; it can be switched on and off
  while the music plays.
- **Full screen** (the button, or F) leaves the notes and one slim row of controls: start, mode, tempo, metronome,
  size, and the on-screen keys if you want them. The screen stays on. Where the browser has no full screen of its
  own (iPhone), the page's bars still go.
- The score **scrolls with you**. On a phone only Stop, the bar and the count-in stay pinned while it plays.
- **Edit notes** switches to a notation editor that works like MuseScore: click a note or rest, then type A–G for
  the pitch, 1–7 for the note value (5 = quarter), `.` dot, `0` rest, ↑ ↓ semitone, Ctrl+↑ ↓ octave, Shift+A–G or
  Alt+2–9 for chord notes, T tie, S slur, Delete, Ctrl+Z / Ctrl+Y. **N** is note input: type the notes or play them
  on MIDI (keys played together make a chord), and it carries on through the bars, tying across bar lines. The
  toolbar does the same by touch, plus bars (insert, add, delete), key, time signature, tempo, clef, chord symbols,
  lyrics, dynamics, articulations and the parts (add, order, remove). **New score** starts from scratch (instruments,
  key, time, tempo, bars). A guitar part with a tab staff keeps its tab in step (strings chosen before are kept).
  The editor changes the MusicXML itself (`shared/standedit.js`), so everything it doesn't touch stays as it was.
- **Songs with chords** open in the same library: ChordPro (.cho, .chopro, .chordpro, .crd, .pro) or plain text
  with the chords written over the lyrics (turned into ChordPro on the way in; several songs in one file and German
  chord names such as H and Fis are understood). The song shows its chords above the lyrics, in any key (the chords
  are respelled for the new key: A♭ rather than G♯, never B♯ or F♭) and, on guitar, with any capo, keeping the
  sound. Chord diagrams for guitar or piano come from the chord book (tap a chord to hear it), and the page
  suggests the capo with the fewest barre chords. **Scroll** takes the whole song in the time from `{duration}` or
  one you set; Space starts and stops it, a page-turn pedal (Page down / Page up or → / ←) turns pages, and the
  screen stays on while it scrolls. **Edit text** fixes the song with a live preview; **Export ChordPro** saves it.
  Opening a file again updates its songs and keeps their key, capo and speed (`shared/chordpro.js` reads the
  text, `shared/standsong.js` draws it). On a tablet or phone the file picker also reaches Nextcloud and other cloud
  apps.
- **Open a folder** brings in every song and score in a folder and its subfolders at once (for example a Nextcloud
  folder kept offline on a tablet); other files are passed over, and what couldn't be read is listed.
  **Update from the folder** reads it again later: new and changed files come in, unchanged ones (same size and
  date) aren't read at all, and a song or score changed here since it came from the folder keeps your version.
  Chrome and Edge remember the folder itself (a handle in IndexedDB), so Update needs no picking; Safari and
  Firefox pick it again. Reading a parent or a subfolder of the folder read before finds the same files, not new
  ones. A folder can also be dropped on the page.

Drawing is done by [OpenSheetMusicDisplay](https://opensheetmusicdisplay.org/) (loaded only on this page, cached for
offline use). The timeline (`shared/standplay.js`) is read from OSMD's own iterator, so what you see and what you
hear agree, repeats included. `shared/musicxml.js` reads .mxl, keeps names and titles in the file, and writes it
back out (**Export MusicXML**).

### Guitar

The guitar course listens through the **microphone** (pitch detection with YIN, note onsets, and the pitch classes
of a strummed chord, all in the browser), and most drills also work with the **mouse** on a clickable fretboard.

| Drill | What it trains |
| --- | --- |
| **Tuner** | A cents needle and the nearest string; standard, half-step down, drop D, DADGAD, open G and open D; reference tones; A4 430–450 Hz. |
| **Fretboard** | Find every G on the neck, name a marked position, or explore and listen. Mouse only, if you like. |
| **Note reading** | A note as notation (treble clef with the 8: guitar sounds an octave lower), as tab, and as a position on the neck; switch each on or off (Beginner / Intermediate / Advanced). Play it, click it, or name it. |
| **Tab reading** | New melodies each time in tab, with or without notation; strings, frets, scale and rhythm to choose. Wait for me, play along, listen. |
| **Chords** | 34 shapes (open, seventh, sus, power, barre). Play the chord (recognised from its sound, with each string's overtones taken into account), name a chord box, or build the shape on the fretboard. |
| **Chord changes** | Change in time with the metronome (this chord and the next in view, every bar checked), or count clean changes in one minute. |
| **Strumming** | Nine patterns with ↓ ↑, 4/4, 3/4 and 6/8; listen on a chord, then strum along; every strum is timed. |
| **Picking** | Fingerpicking patterns (p i m a, pinch, alternating bass) over chord progressions, in notation and tab. |
| **Famous progressions** | The same 26 progressions with chord boxes for the usual shapes or easy ones (keys without a full barre are marked). Strum along with the count-in: the microphone recognises each chord as it comes. |

Guitar settings on the home page: tuning, capo, left-handed fretboard. The metronome can listen with the microphone,
and *Measure my delay* calibrates the microphone separately from MIDI.

Every drill keeps statistics per question (recent accuracy, recent response time). The questions you miss or answer
slowly come up more often, and **📊** shows your weak spots. Note names are English (B, B♭) or German (H, B).

## How it works

```
site/                       everything that gets served (plain HTML, CSS, JavaScript; no framework, no bundler)
  index.html                home page: drills, settings, save/load progress
  drills/<drill>/index.html one page per drill
  shared/
    theory.js               the music theory: spelled notes, keys, scales, chords, Roman numerals, voicings
    staff.js                draws notation as SVG (clefs, key signatures, ledger lines, chords, accidentals)
    score.js                engraves whole pieces: rhythm, stems, beams, rests, time signatures, several lines
    pieces.js               the pieces, in a small text notation (see score.js)
    transport.js            a beat clock on the audio timeline (metronome, play along)
    glyphs.js               the music symbols, from the Bravura font (SIL OFL, see BRAVURA-OFL.txt)
    input.js                MIDI keyboard (Web MIDI) and on-screen keyboard, one stream of notes
    chordinput.js           "did they play this chord?", tolerant of legato and any voicing
    keyboard.js             the on-screen piano
    audio.js                a small piano-like synthesiser (Web Audio), nothing to download
    ui.js                   the frame every drill shares, settings, statistics, progress on the device
    drills.js               the list of drills (the home page and the offline cache read it)
    edition.js              which edition this is (replaced by the build)
  sw.js, manifest.webmanifest, icon*  installable app, works offline
editions/<edition>/site.json  an edition: name, audience, instruments
tools/check.mjs             tests the theory, renders every staff the drills can ask for, parses every page
tools/build.mjs             builds an edition into dist/<edition>/
Dockerfile, nginx.conf      an image to host it yourself: check, build, serve with nginx
.github/workflows/          runs the checks on every push and pull request
```

**Editions.** The plan is an adult and a children's edition, each for piano and guitar. An edition is a build of the
same `site/` with its own `editions/<name>/site.json`: `audience` picks which drills show (each drill in
`drills.js` lists its audiences), `instruments` the instrument tabs that are live. Each edition becomes its own image
and its own address, so its progress (kept per web address) stays separate. Today there's one: `adult` with piano.

**The toolbox.** A round button in the corner of every page opens a panel to *check* the inputs (MIDI keyboard with
the last note played, microphone with a level meter and the note it hears, a speaker test), measure the *delay* of
your setup (MIDI, microphone or tapping), run a *metronome* that keeps going while you practise, and change the
*settings*.

**Look and language.** Two looks, *Pakdad* (paper, ink and terracotta) or *Black & white*, each light or dark. Light
or dark and the language (English or German) follow the browser until you pick one in the toolbox. Note names
English (B, B♭) or German (H, B). The pages are made for touch first: tablets and phones as well as computers.

**Translating.** Wrap every text the pages show in `t('…')`; the English is the key, with `{placeholders}` for values.
German goes into `site/shared/i18n-de.js`; pieces and drills carry a `de: { … }` block. `tools/check.mjs` fails the
build if any text has no German or the placeholders differ, so nothing ships half translated.

**MIDI.** Web MIDI works in Chrome, Edge and Opera on computers and in Chrome on Android, over https (or
localhost). Safari and every browser on iPad and iPhone don't have it, so there use the on-screen keyboard or the
answer buttons. Plug in the piano and it shows up by itself (the MIDI light in the top bar).

**Progress** lives in the browser's local storage for this address. The home page can save it to a file and load
it back, to move it between devices.

## Importing pieces

**Pieces → My pieces → Import a piece** reads a MIDI file (.mid) or MusicXML (.musicxml, .xml, .mxl) in the browser
and turns it into a piece you can play with all three modes. IMSLP has MIDI files for many works (MusicXML is rarer;
MuseScore exports it). PDFs are scans and can't be read as notes. The import simplifies: one line of notes and chords
per hand, timing rounded to sixteenths, no ties, the first time and key signature; the preview lists what changed.
Imported pieces stay on the device. Every piece can also be downloaded as MIDI.

## Adding a piece

Add it to `site/shared/pieces.js`. Each hand is text, bar by bar:

```js
rh: 'E4@3:4 E4 F4@4 G4@5 | G4:4. F4:8 E4:2 | C4@1+E4@3+G4@5:1',  // pitch@finger:length; + chord; r rest
lh: 'C3:2 G2 | C3:1 | r:1',                          // 1 2 4 8 16 = whole … sixteenth, a dot for dotted
```

The length carries on until the next one is given. `pickup: 0.5` (in quarter notes) starts with an upbeat; 3/8 and 6/8
work too. `node tools/check.mjs` checks that every bar adds up to the time signature, the hands are the same length,
chord fingerings are possible, and the piece engraves. Only use music that is in the public
domain or that you wrote.

## Adding a drill

1. Create `site/drills/<id>/index.html`. Copy the `<head>` and script tags of an existing drill, then call
   `UI.page({ drill, title, settings, defaults, describe, onSettings })`. That gives you the top bar, settings,
   statistics, `page.ask(item)` / `page.answer(ok)`, `page.pick(items)` (weighted towards weak items),
   `page.choices(...)`, `page.flash(...)` and the on-screen keyboard.
2. Draw with `Staff.svg({ clef, key, items })` and listen with `Input.on(...)` (or `ChordInput` for chords).
3. Add it to `site/shared/drills.js`.
4. `node tools/check.mjs` must pass (it also checks that the page's script parses).

## Run it locally

```bash
python3 -m http.server 8000 --directory site
```

Open http://localhost:8000 in Chrome. Web MIDI works on localhost, so a USB piano works right away.

```bash
node tools/check.mjs          # theory tests and render checks
node tools/build.mjs adult    # → dist/adult/
docker build -t music-academy . && docker run --rm -p 8082:80 music-academy
```

## Deploying

Cloudflare builds every push to `main` and serves it at https://music-academy.pakdad.workers.dev:

- build command: `node tools/check.mjs && node tools/build.mjs adult --out dist` (Node 22),
- output: `dist/`, served as static files; `site/_headers` sets the response headers.

A failed check stops the build, so a broken version never goes out. To roll back, redeploy an earlier build in the
Cloudflare dashboard. The GitHub workflow runs the same checks on pushes and pull requests.

The site used to live at music-academy.pakdad.com. Progress is kept per web address, so it stayed in the browser
there: that address now explains the move and offers "Save my progress to a file", which the new site's home page
loads (Your progress → Load from a file).

## Support

Music Academy is free, with no ads and no tracking. If it helps you, you can support it on
[PayPal](https://www.paypal.me/Pakdad). The link sits at the bottom of the home page too; it comes from the
edition's `site.json` (`"support"`), so an edition without one shows nothing.

## Licence and credits

The code is under the [MIT License](LICENSE).

Music symbols: [Bravura](https://github.com/steinbergmedia/bravura) by Steinberg Media Technologies GmbH, under the
SIL Open Font License 1.1 (`site/shared/BRAVURA-OFL.txt`). Only the outlines of the symbols used are included.

The music stand draws scores with [OpenSheetMusicDisplay](https://github.com/opensheetmusicdisplay/opensheetmusicdisplay)
3.0.0 (BSD 3-Clause, `site/vendor/osmd/LICENSE.txt`), which bundles [VexFlow](https://github.com/0xfe/vexflow) 1.2.93
(MIT, `site/vendor/osmd/VEXFLOW-LICENSE.txt`) and JSZip (MIT, `site/vendor/osmd/opensheetmusicdisplay.min.js.LICENSE.txt`).
