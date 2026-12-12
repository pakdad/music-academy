#!/usr/bin/env node
// Checks before every build (the Dockerfile runs it, so a wrong answer key never ships):
//   - the music theory: keys, signatures, scales, chords, Roman numerals, note names
//   - every key signature, chord, scale and progression the drills can ask renders on the staff
//   - every page's inline script parses
//   node tools/check.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = path.join(ROOT, 'site');
const ctx = { self: {} };
vm.createContext(ctx);
ctx.TextDecoder = TextDecoder; ctx.TextEncoder = TextEncoder;
for (const f of ['theory', 'glyphs', 'staff', 'score', 'pieces', 'drills', 'importer', 'guitar', 'chordbook', 'progressions', 'chordpro']) vm.runInContext(fs.readFileSync(path.join(SITE, 'shared', f + '.js'), 'utf8'), ctx, { filename: f + '.js' });
const T = ctx.self.Theory, Staff = ctx.self.Staff;

let failed = 0, passed = 0;
function eq(got, want, what) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) passed++;
  else { failed++; console.error(`✗ ${what}\n    got  ${g}\n    want ${w}`); }
}
const names = ns => ns.map(n => T.name(n, { ascii: true })).join(' ');
const P = s => T.parse(s);

// ---------- notes ----------
eq(T.midi(P('C4')), 60, 'middle C is MIDI 60');
eq(T.midi(P('B#3')), 60, 'B#3 = C4');
eq(T.midi(P('Cb4')), 59, 'Cb4 = B3');
eq(T.midi(P('A4')), 69, 'A4 = 69');
eq(names([T.transpose(P('E4'), 2, 4), T.transpose(P('E4'), 2, 3), T.transpose(P('B3'), 1, 1)]), 'G# G C', 'transpose keeps spelling');
eq(T.name(T.spell(61, 2), { ascii: true }), 'C#', 'spell 61 in D major');
eq(T.name(T.spell(61, -3), { ascii: true }), 'Db', 'spell 61 in Eb major');
eq(T.spell(60, 0).octave, 4, 'spell keeps the octave');
eq(['Bb', 'B', 'Eb', 'Ab', 'F#', 'Ebb', 'Cb', 'Abb', 'Bbb', 'C#', 'Db'].map(s => T.germanName(P(s))), ['B', 'H', 'Es', 'As', 'Fis', 'Eses', 'Ces', 'Asas', 'Heses', 'Cis', 'Des'], 'German note names');

// ---------- keys ----------
const majors = [], minors = [];
for (let f = -7; f <= 7; f++) { majors.push(T.name(T.keyTonic(f, false), { ascii: true })); minors.push(T.name(T.keyTonic(f, true), { ascii: true })); }
eq(majors.join(' '), 'Cb Gb Db Ab Eb Bb F C G D A E B F# C#', 'major keys around the circle');
eq(minors.join(' '), 'Ab Eb Bb F C G D A E B F# C# G# D# A#', 'minor keys around the circle');
eq(names(T.keySignature(3).map(s => ({ ...s, octave: 4 }))), 'F# C# G#', 'A major signature');
eq(names(T.keySignature(-4).map(s => ({ ...s, octave: 4 }))), 'Bb Eb Ab Db', 'Ab major signature');
eq(names(T.keySignature(7).map(s => ({ ...s, octave: 4 }))), 'F# C# G# D# A# E# B#', 'C# major signature');
eq(T.keyAlter(-1, 6), -1, 'F major flattens B');
eq(T.keyAlter(2, 3), 1, 'D major sharpens F');
eq(T.keyAlter(2, 4), 0, 'D major leaves G');
eq(T.keyName({ fifths: -3, minor: false }, { lang: 'de' }), 'Es-Dur', 'German key name Es-Dur');
eq(T.keyName({ fifths: -3, minor: true }, { lang: 'de' }), 'c-Moll', 'German key name c-Moll');
eq(T.keyName({ fifths: 6, minor: true }), 'D♯ minor', 'English key name');

// ---------- the circle of fifths ----------
eq([0, 1, 6, 7, 11].map(p => T.circleKey(p).fifths), [0, 1, 6, -5, -1], 'the circle: C at the top, F♯ at the bottom, D♭ to F with flats');
eq([-7, -5, -1, 0, 7].map(T.circlePos), [5, 7, 11, 0, 7], 'the circle: C♭ shares B\'s place, C♯ shares D♭\'s');
eq([5, 6, -5, 4, 0].map(f => (T.enharmonicKey({ fifths: f, minor: false }) || {}).fifths ?? null), [-7, -6, 7, null, null], 'the circle: B = C♭, F♯ = G♭, D♭ = C♯, E and C have no other name');
eq([T.nearKey({ fifths: 8, minor: false }).fifths, T.nearKey({ fifths: -9, minor: true }).fifths, T.nearKey({ fifths: 3, minor: false }).fifths], [-4, 3, 3], 'the circle: G♯ major is written A♭, G♭ minor F♯ minor');

// ---------- scales ----------
eq(names(T.scale(P('F#4'))), 'F# G# A# B C# D# E# F#', 'F# major');
eq(names(T.scale(P('Gb4'))), 'Gb Ab Bb Cb Db Eb F Gb', 'Gb major');
eq(names(T.scale(P('A4'), 'harmonicMinor')), 'A B C D E F G# A', 'A harmonic minor');
eq(names(T.scale(P('C4'), 'melodicMinor')), 'C D Eb F G A B C', 'C melodic minor');
eq(names(T.scale(P('D4'), 'dorian')), 'D E F G A B C D', 'D Dorian');
eq(names(T.scale(P('G#4'), 'harmonicMinor')), 'G# A# B C# D# E Fx G#', 'G# harmonic minor has F double sharp');
eq(names(T.scale(P('F4'), 'lydian')), 'F G A B C D E F', 'F Lydian');
eq([T.scaleFifths(P('D4'), 'dorian'), T.scaleFifths(P('E4'), 'phrygian'), T.scaleFifths(P('F#4'), 'harmonicMinor'), T.scaleFifths(P('Bb4'), 'mixolydian'), T.scaleFifths(P('B4'), 'locrian'), T.scaleFifths(P('G#4'), 'major')],
  [0, 0, 3, -3, 0, null], 'scale signatures');
eq(T.scale(P('C4')).map(n => T.midi(n)), [60, 62, 64, 65, 67, 69, 71, 72], 'C major pitches');

// ---------- chords ----------
eq(names(T.chord(P('B3'), 'dim')), 'B D F', 'B diminished');
eq(names(T.chord(P('F#3'), 'dom7')), 'F# A# C# E', 'F#7');
eq(names(T.chord(P('Eb4'), 'aug')), 'Eb G B', 'Eb augmented');
eq(names(T.chord(P('C4'), 'maj', 1)), 'E G C', 'C first inversion');
eq(T.midi(T.chord(P('C4'), 'maj', 2)[2]), 76, 'C second inversion: E5 on top');
eq(names(T.chord(P('Db4'), 'hdim7')), 'Db Fb Abb Cb', 'Db half-diminished');
eq(names(T.chord(P('C#4'), 'dim7')), 'C# E G Bb', 'C# diminished 7th');
eq(T.chordName(P('F#4'), 'min7', { bass: P('A4') }), 'F♯m7/A', 'slash chord name');
eq(T.chordQuality(T.chord(P('G4'), 'maj7')), 'maj7', 'chord quality');
eq(T.identify([60, 64, 67]).some(c => c.rootPc === 0 && c.type === 'maj'), true, 'identify C major');
eq(T.identify([64, 67, 72]).some(c => c.rootPc === 0 && c.type === 'maj'), true, 'identify C/E');

// ---------- Roman numerals ----------
const Am = { fifths: 0, minor: true }, Bb = { fifths: -2, minor: false };
eq(names(T.romanChord(Am, 'V').notes), 'E G# B', 'V in A minor has G#');
eq(names(T.romanChord(Am, 'vii°').notes), 'G# B D', 'vii° in A minor');
eq(names(T.romanChord(Am, 'VII').notes), 'G B D', 'VII in A minor');
eq(names(T.romanChord(Am, 'III').notes), 'C E G', 'III in A minor');
eq(names(T.romanChord(Bb, 'ii').notes), 'C Eb G', 'ii in Bb major');
eq(names(T.romanChord(Bb, 'V7').notes), 'F A C Eb', 'V7 in Bb major');
eq(names(T.romanChord({ fifths: 5, minor: true }, 'V').notes), 'D# Fx A#', 'V in G# minor has F double sharp');
eq(names([60, 61, 63, 66, 68, 70].map(m => T.spell(m, 0))), 'C C# Eb F# Ab Bb', 'chromatic spelling in C');
eq(T.parseRoman('viiø7'), { degree: 6, type: 'hdim7' }, 'parse viiø7');
eq(T.parseRoman('IVmaj7'), { degree: 3, type: 'maj7' }, 'parse IVmaj7');
eq(T.parseRoman('ii7'), { degree: 1, type: 'min7' }, 'parse ii7');
for (const minor of [false, true]) for (const n of T.diatonic({ fifths: 0, minor })) {
  const c = T.romanChord({ fifths: 0, minor }, n);
  eq(T.roman(c.degree, c.type), n, `Roman numeral round trip ${n}`);
}
// every diatonic triad in C major is made of white keys only
eq(T.diatonic({ fifths: 0, minor: false }).every(n => T.romanChord({ fifths: 0, minor: false }, n).notes.every(x => x.alter === 0)), true, 'C major triads are diatonic');

// ---------- the drills' content renders ----------
let rendered = 0;
const render = (spec, what) => {
  try { const s = Staff.svg(spec); if (!s.startsWith('<svg') || s.includes('NaN') || s.includes('undefined')) throw new Error('bad SVG: ' + s.slice(0, 200)); rendered++; }
  catch (e) { failed++; console.error(`✗ render ${what}: ${e.message}`); }
};
for (const clef of ['treble', 'bass', 'grand']) for (let f = -7; f <= 7; f++) render({ clef, key: f, items: [], minWidth: 18 }, `${clef} ${f}`);
for (const clef of ['treble', 'bass']) {
  const [lo, hi] = Staff.range(clef, 4);
  for (let d = lo; d <= hi; d++) for (const a of [-2, -1, 0, 1, 2]) render({ clef, key: 3, items: [{ notes: [T.fromDia(d, a)] }] }, `${clef} note ${d}/${a}`);
}
for (const type of Object.keys(T.CHORDS)) for (let step = 0; step < 7; step++) for (const alter of [-1, 0, 1]) {
  const root = T.note(step, alter, 4);
  if (T.chord(root, type).some(n => Math.abs(n.alter) > 2)) continue; // triple sharps/flats: the drills leave these out
  for (let inv = 0; inv < T.CHORDS[type].tones.length; inv++) {
    const notes = T.chord(root, type, inv);
    render({ clef: 'treble', items: [{ notes, label: T.chordName(root, type, { bass: notes[0] }) }], minWidth: 18 }, `${type} ${T.name(root)} inv ${inv}`);
    eq(T.sameSet(T.pcSet(notes), T.pcSet(T.CHORDS[type].tones.map(([, s]) => T.midi(root) + s))), true, `${T.name(root)} ${type} pitches`);
  }
}
for (const type of Object.keys(T.SCALES)) for (let step = 0; step < 7; step++) for (const alter of [-1, 0, 1]) {
  const s = T.scale(T.note(step, alter, 4), type);
  eq(s.slice(1).map((n, i) => T.midi(n) - T.midi(s[i])), T.SCALES[type].steps.slice(1).concat(12).map((x, i) => x - T.SCALES[type].steps[i]), `${T.name(s[0])} ${type} steps`);
  render({ clef: 'treble', key: 0, items: s.map(n => ({ notes: [n] })), barlines: false }, `scale ${T.name(s[0])} ${type}`);
}
for (const prog of T.PROGRESSIONS) for (let f = -7; f <= 7; f++) {
  const key = { fifths: f, minor: prog.minor };
  const chords = T.voice(prog.chords.map(n => T.romanChord(key, n)));
  for (const c of chords) {
    const top = T.midi(c.upper[c.upper.length - 1]), bottom = T.midi(c.upper[0]), bass = T.midi(c.bass);
    if (bottom < 64 || top > 81 || bass < 40 || bass > 52) { failed++; console.error(`✗ voicing out of range: ${prog.id} in ${T.keyName(key)}: ${c.numeral} ${names(c.upper)} / ${T.name(c.bass, { octave: true })}`); }
  }
  render({ clef: 'grand', key: f, barlines: true, items: chords.map(c => ({ notes: [{ ...c.bass, staff: 'bass' }, ...c.upper.map(n => ({ ...n, staff: 'treble' }))], label: 'x', sublabel: c.numeral })) }, `${prog.id} in ${f}`);
}

// ---------- pieces: every bar adds up, the hands are the same length, every line engraves ----------
const Score = ctx.self.Score;
const ids = new Set();
for (const p of ctx.self.PIECES) {
  const what = `piece ${p.id}`;
  if (ids.has(p.id)) { failed++; console.error(`✗ ${what}: duplicate id`); }
  ids.add(p.id);
  for (const k of ['title', 'by', 'level', 'time', 'tempo', 'about']) if (p[k] === undefined) { failed++; console.error(`✗ ${what}: no ${k}`); }
  const L = p.time[0] * 4 / p.time[1];
  const lengths = [];
  for (const v of ['rh', 'lh']) {
    if (!p[v]) continue;
    let parsed;
    try { parsed = Score.parseVoice(p[v], v); } catch (e) { failed++; console.error(`✗ ${what}: ${e.message}`); continue; }
    const pickup = p.pickup || 0;
    parsed.bars.forEach((len, i) => {
      const want = pickup && i === 0 ? pickup : L;
      const lastOk = pickup && i === parsed.bars.length - 1 && Math.abs(len - (L - pickup)) < 1e-9;
      if (Math.abs(len - want) > 1e-9 && !lastOk) { failed++; console.error(`✗ ${what} ${v} bar ${i + 1}: ${len} quarter notes, should be ${want}`); }
      else passed++;
    });
    // fingering in chords must make sense: right hand's fingers rise with the pitch, left hand's fall
    for (const e of parsed.events) {
      const fs = e.notes.filter(n => n.finger).sort((a, b) => T.midi(a) - T.midi(b)).map(n => n.finger);
      if (fs.length < 2) continue;
      const ok = fs.every((x, i) => !i || (v === 'rh' ? x > fs[i - 1] : x < fs[i - 1]));
      if (!ok) { failed++; console.error(`✗ ${what} ${v}: chord fingering ${fs.join('-')} (bottom to top) is impossible`); } else passed++;
    }
    lengths.push(parsed.length);
    // hands stay on their staff: right hand from G3 up, left hand up to E4
    for (const e of parsed.events) for (const n of e.notes) {
      const m = T.midi(n);
      const staffed = (p.clef || (v === 'rh' ? 'treble' : 'bass')) === 'treble' && !(p.rh && p.lh && v === 'lh');
      if (staffed ? m < 55 || m > 84 : m < 36 || m > 64) { failed++; console.error(`✗ ${what} ${v}: ${T.name(n, { octave: true })} is far off its staff`); }
    }
  }
  if (!lengths.length) { failed++; console.error(`✗ ${what}: no notes`); }
  if (lengths.length === 2 && Math.abs(lengths[0] - lengths[1]) > 1e-9) { failed++; console.error(`✗ ${what}: the hands have different lengths (${lengths.join(' / ')})`); }
  for (const [width, fingering] of [[44, false], [70, true], [120, true]]) {
    try {
      const out = Score.layout(p, { width, fingering });
      if (out.svg.includes('NaN') || out.svg.includes('undefined')) throw new Error('bad SVG');
      if (!out.marks.length || out.events.some(e => !e.rest && e.midis.some(m => !(m > 0)))) throw new Error('bad events');
      rendered++;
    } catch (e) { failed++; console.error(`✗ ${what} at width ${width}: ${e.message}`); }
  }
}

// ---------- importing: every piece survives MIDI out and back in; IMSLP links go to work pages ----------
{
  const Imp = ctx.self.Importer;
  for (const p of ctx.self.PIECES) {
    if (p.imslp && !/^https:\/\/imslp\.org\/wiki\/[^?#]+_\([^)]+\)$/.test(p.imslp)) { failed++; console.error(`✗ piece ${p.id}: IMSLP link is not a work page: ${p.imslp}`); }
    const bytes = Imp.toMidi(p);
    let back;
    try { back = Imp.fromMidi(bytes.buffer, p.id + '.mid').piece; } catch (e) { failed++; console.error(`✗ piece ${p.id}: MIDI round trip: ${e.message}`); continue; }
    const shift = p.pickup ? back.time[0] * 4 / back.time[1] - p.pickup : 0; // MIDI has no pickup bar: the import starts a bar early
    for (const v of ['rh', 'lh']) {
      const notes = src => !src ? '' : Score.parseVoice(src, v).events.filter(e => !e.rest).flatMap(e => e.notes.map(n => `${(e.t).toFixed(2)}:${T.midi(n)}`)).sort().join(' ');
      const want = notes(p[v]);
      const got = !back[v] ? '' : Score.parseVoice(back[v], v).events.filter(e => !e.rest).flatMap(e => e.notes.map(n => `${(e.t).toFixed(2)}:${T.midi(n)}`)).sort().join(' ');
      if (want === got) passed++;
      else { failed++; console.error(`✗ piece ${p.id} ${v}: notes changed in the MIDI round trip\n    want ${want.slice(0, 160)}\n    got  ${got.slice(0, 160)}`); }
    }
    if (back.key !== (p.key || 0) || back.time.join('/') !== p.time.join('/') || back.tempo !== p.tempo) { failed++; console.error(`✗ piece ${p.id}: key/time/tempo changed in the round trip`); } else passed++;
    try { Score.layout(back, { width: 90 }); passed++; } catch (e) { failed++; console.error(`✗ piece ${p.id}: the imported version doesn't engrave: ${e.message}`); }
  }
  // a note too long for one value and across the bar line: shortened, still one onset
  const enc = Imp.encodeHand([{ t: 0, d: 1.25, midi: 60 }, { t: 3, d: 2, midi: 64 }], { L: 4, pickup: 0, length: 8, fifths: 0 });
  eq(enc.text, 'C4:4 r:2 E4:4 | r:1', 'importer shortens notes instead of tying, and merges rests');
}

// ---------- guitar: every chord shape sounds its chord; patterns fill their bars; tab engraves ----------
{
  const Gt = ctx.self.Guitar;
  eq(Gt.openStrings('standard'), [64, 59, 55, 50, 45, 40], 'standard tuning, string 1 first');
  eq(Gt.midi(6, 3), 43, 'G on the low E string, 3rd fret');
  eq(Gt.positions(64, 12).map(p => `${p.string}.${p.fret}`).join(' '), '1.0 2.5 3.9 4.14'.split(' ').filter(x => +x.split('.')[1] <= 12).join(' '), 'every place of E4 up to fret 12');
  const ids = new Set();
  for (const c of Gt.CHORDS) {
    if (ids.has(c.id)) { failed++; console.error(`✗ chord ${c.id}: twice`); }
    ids.add(c.id);
    const want = Gt.chordPcs(c);
    const v = Gt.voicing(c, 'standard');
    const got = [...new Set(v.map(n => T.mod(n.midi, 12)))];
    const root = T.pc(T.parse(c.root + '4'));
    const fifth = T.mod(root + 7, 12);
    const bad = got.filter(p => !want.includes(p));
    const missing = want.filter(p => !got.includes(p) && p !== fifth);
    if (bad.length || missing.length || T.mod(v[0].midi, 12) !== root) { failed++; console.error(`✗ chord ${c.id}: shape sounds ${got.join(',')}, wants ${want.join(',')} with the root lowest`); }
    else passed++;
    if (c.frets.some((f, i) => (f > 0) !== (c.fingers[i] > 0))) { failed++; console.error(`✗ chord ${c.id}: fingers don't match the frets`); } else passed++;
  }
  for (const p of Gt.STRUMS) eq(p.pattern.length, p.time[0] * (p.time[1] === 4 ? 2 : 1), `strum ${p.id} fills its bar with eighths`);
  for (const p of Gt.PICKS) eq(p.slots.length, p.time[0] * (p.time[1] === 4 ? 2 : 1), `picking ${p.id} fills its bar with eighths`);
  for (const [notation, tab] of [[true, true], [false, true], [true, false]]) {
    const out = Score.layout({ clef: 'guitar', tab, notation, time: [4, 4], key: 1, rh: 'G4^3.0:4=C E5^1.0:8=p F#5^1.2:8 r:4 B4+D5^2.0:4 | G4^3.0:8. A4^3.2:16 B4^2.0:2. ' }, { width: 80 });
    if (out.svg.includes('NaN') || out.svg.includes('undefined')) { failed++; console.error(`✗ guitar layout (notation ${notation}, tab ${tab}) has NaN`); } else passed++;
    eq(out.events[0].midis, [55], 'guitar notation sounds an octave lower than written');
    if (tab) eq((out.svg.match(/class="tabnum"/g) || []).length, 7, 'every note has its fret number on the tab');
  }
}

// ---------- the chord book: every chord on every root, and every way it shows to play it ----------
{
  const CB = ctx.self.ChordBook;
  const asc = n => T.name(n, { ascii: true });
  const symA = c => CB.symbol(c, asc).replace(/♭/g, 'b');
  const fretText = s => s.frets.map(f => (f < 0 ? 'x' : f)).join('');
  let problems = 0;
  const bad = what => { problems++; failed++; if (problems <= 30) console.error('✗ chord book: ' + what); };
  for (const r of ['C', 'C#', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']) for (const ty of CB.TYPES) {
    const root = P(r + '4');
    const c = CB.chord(root, ty.id);
    const name = symA(c);
    // spelled by degree (a third is a third: C E♭ G♭ B𝄫, not C D♯ F♯ A)
    for (const x of c.tones) if (T.mod(x.note.step - root.step, 7) !== T.mod(CB.DEG[x.degree][0], 7)) bad(`${name}: the ${x.degree} is spelled ${asc(x.note)}`);
    const back = CB.parse(name);
    if (!back || back.type !== ty.id || back.root.step !== root.step || back.root.alter !== root.alter) bad(`${name} doesn't read back`); else passed++;
    // piano: the chord's notes, the right bass, fingers 1–5 rising from the thumb, one hand's reach, hands apart
    for (const hand of ['rh', 'lh']) for (const v of CB.piano(c, { hand })) {
      const all = [...v.lh, ...v.rh];
      const pcs = new Set(all.map(x => T.mod(x.midi, 12)));
      if ([...pcs].some(p => !c.pcs.includes(p))) bad(`${name} piano ${v.id}: a note outside the chord`);
      if (v.id !== 'no5' && c.pcs.some(p => !pcs.has(p))) bad(`${name} piano ${v.id}: a chord tone is missing`);
      for (const x of all) if (T.midi(x.note) !== x.midi) bad(`${name} piano ${v.id}: ${asc(x.note)} is not MIDI ${x.midi}`);
      const low = all.reduce((a, b) => (a.midi < b.midi ? a : b));
      if (v.inversion && low.tone !== c.tones[v.inversion]) bad(`${name} piano ${v.id}: wrong bass`);
      if (['root', 'split', 'octave', 'spread', 'no5'].includes(v.id) && low.tone.degree !== '1') bad(`${name} piano ${v.id}: the root is not the bass`);
      for (const [k, ns] of [['rh', v.rh], ['lh', v.lh]]) {
        if (!ns.length) continue;
        const fs = ns.map(x => x.finger);
        if (!fs.every((f, i) => f >= 1 && f <= 5 && (i === 0 || (k === 'rh' ? f > fs[i - 1] : f < fs[i - 1])))) bad(`${name} piano ${v.id} ${k}: fingers ${fs.join('')}`);
        if (ns.some((x, i) => i && x.midi <= ns[i - 1].midi)) bad(`${name} piano ${v.id} ${k}: notes not rising`);
        if (ns[ns.length - 1].midi - ns[0].midi > 14) bad(`${name} piano ${v.id} ${k}: a reach of ${ns[ns.length - 1].midi - ns[0].midi} semitones`);
      }
      if (v.lh.length && v.rh.length && v.rh[0].midi <= v.lh[v.lh.length - 1].midi) bad(`${name} piano ${v.id}: the hands overlap`);
      passed++;
    }
    // guitar: the chord's notes, the right bass, fingers a hand can do
    const shapes = CB.guitar(c);
    if (!shapes.some(s => s.cat === 'usual')) bad(`${name}: no usual guitar shape`);
    for (const s of shapes) {
      const what = `${name} guitar ${s.id} ${fretText(s)}`;
      const snd = s.frets.map((f, i) => (f >= 0 ? CB.STD[i] + f : null)).filter(x => x !== null);
      const pcs = new Set(snd.map(m => T.mod(m, 12)));
      if ([...pcs].some(p => !c.pcs.includes(p))) bad(`${what}: a note outside the chord`);
      if ((s.cat === 'small' ? c.pcs : CB.needed(c)).some(p => !pcs.has(p))) bad(`${what}: a chord tone is missing`);
      const bassPc = T.mod(snd[0], 12);
      if (['open', 'e-shape', 'a-shape', 'd-shape', 'full'].includes(s.id) && bassPc !== c.pcs[0]) bad(`${what}: the root is not the bass`);
      if (s.over && bassPc !== s.over.pc) bad(`${what}: wrong bass`);
      if (s.frets.some((f, i) => (f > 0) !== (s.fingers[i] > 0))) bad(`${what}: fingers don't match the frets`);
      if (new Set(s.fingers.filter(Boolean)).size > 4) bad(`${what}: more than four fingers`);
      const fr = s.frets.filter(f => f > 0);
      if (fr.length && Math.max(...fr) - Math.min(...fr) > 3) bad(`${what}: a stretch over more than four frets`);
      for (const b of s.barres) for (let st = b.from; st >= b.to; st--) if (s.frets[6 - st] < b.fret) bad(`${what}: a barre over an open, muted or lower string`);
      const frets = {};
      s.frets.forEach((f, i) => { if (f > 0) (frets[s.fingers[i]] ||= new Set()).add(f); });
      if (Object.values(frets).some(x => x.size > 1)) bad(`${what}: one finger on two frets`);
      passed++;
    }
  }
  if (problems > 30) console.error(`  … and ${problems - 30} more`);
  // shapes and fingerings players know
  const G = text => { const p = CB.parse(text); return CB.guitar(CB.chord(p.root, p.type, p.bass)); };
  eq(fretText(G('F').find(s => s.cat === 'easy')), 'xx3211', 'the easy F');
  eq(G('C').filter(s => s.cat === 'inv').map(fretText), ['032010', '332010'], 'C/E and C/G');
  eq([G('D/F#'), G('G/B'), G('Am/G'), G('Bb/D')].map(l => fretText(l[0])), ['200232', 'x20003', '302010', 'xx0331'], 'slash chords');
  eq(G('F').find(s => s.id === 'e-shape').fingers.join(''), '134211', 'the E-shape barre: 1 3 4 2 1 1');
  eq(G('C9').find(s => s.id === 'a-shape').fingers.join(''), '021333', 'C9 (x32333): 2 1 3 3 3');
  const PF = (notes, hand) => CB.fingers(notes.split(' ').map(n => T.midi(P(n))), hand).join('');
  eq(['C4 E4 G4', 'E4 G4 C5', 'G4 C5 E5'].map(n => PF(n, 'rh')), ['135', '125', '135'], 'right-hand triads: 1 3 5, 1 2 5, 1 3 5');
  eq(['C3 E3 G3', 'E3 G3 C4', 'G3 C4 E4'].map(n => PF(n, 'lh')), ['531', '531', '521'], 'left-hand triads: 5 3 1, 5 3 1, 5 2 1');
  eq([PF('C4 E4 G4 B4', 'rh'), PF('C3 E3 G3 B3', 'lh')], ['1235', '5321'], 'seventh chords: 1 2 3 5 and 5 3 2 1');
  for (const [text, want, german] of [['F#m7', 'F#m7'], ['Bbmaj7', 'Bbmaj7'], ['C/E', 'C/E'], ['CΔ7', 'Cmaj7'], ['Cø', 'Cm7b5'], ['A-7', 'Am7'], ['Gm(maj7)', 'Gm(maj7)'],
    ['Dadd9/F#', 'Dadd9/F#'], ['Fism7', 'F#m7', true], ['B', 'Bb', true], ['Hm', 'Bm', true], ['Esus4', 'Esus4', true], ['Es', 'Eb', true], ['Asm', 'Abm', true]]) {
    const p = CB.parse(text, { german: !!german });
    eq(p && symA(CB.chord(p.root, p.type, p.bass)), want, `reads ${text}`);
  }
  const I = ms => { const r = CB.identify(ms); return r && symA(CB.chord(r.root, r.type, r.bass)); };
  eq([I([60, 64, 67]), I([64, 67, 72]), I([57, 60, 64, 67]), I([60, 64, 67, 69]), I([61, 65, 68])], ['C', 'C/E', 'Am7', 'C6', 'Db'], 'chords played on a keyboard');
}

// ---------- famous progressions: every one in every key, voiced for the piano and shaped for the guitar ----------
{
  const PR = ctx.self.Progressions, CB = ctx.self.ChordBook;
  const asc = c => CB.symbol(c, n => T.name(n, { ascii: true })).replace(/♭/g, 'b');
  const inKey = (id, key) => PR.chords(PR.byId(id), PR.parseKey(key)).map(x => asc(x.chord)).join(' ');
  eq(inKey('axis', 'C'), 'C G Am F', 'I–V–vi–IV in C');
  eq(inKey('blues', 'A'), 'A7 A7 A7 A7 D7 D7 A7 A7 E7 D7 A7 E7', 'the 12-bar blues in A');
  eq(inKey('andalusian', 'Am'), 'Am G F E', 'the Andalusian cadence in A minor');
  eq(inKey('creep', 'G'), 'G B C Cm', 'I–III–IV–iv in G');
  eq(inKey('flat-seven', 'D'), 'D C G D', 'I–♭VII–IV–I in D');
  eq(inKey('canon', 'D'), 'D A Bm F#m G D G A', 'Pachelbel\'s Canon in D');
  eq(inKey('circle', 'Am'), 'Am7 Dm7 G7 Cmaj7 Fmaj7 Bm7b5 E7 Am7', 'round the circle in A minor');
  eq(inKey('ii-V-i', 'Cm'), 'Dm7b5 G7 Cm7 Cm7', 'minor ii–V–i in C minor');
  eq(inKey('creep', 'Db'), 'Db F Gb F#m', 'a borrowed iv is respelled rather than written with a double flat (G♭m → F♯m)');
  eq(inKey('flat-seven', 'Db'), 'Db B Gb Db', '♭VII in D♭ is written B, not C♭');
  eq(inKey('minor-cadence', 'G#m'), 'G#m C#m D# G#m', 'the V of G♯ minor keeps its spelling (D♯ F𝄪 A♯)');
  eq(inKey('minor-four', 'Bm'), 'Bm G D A', 'i–VI–III–VII in B minor');
  eq(inKey('trance', 'G#m'), 'E G#m F# F#', 'the trance loop in G♯ minor');
  eq(inKey('dorian', 'Am'), 'Am7 D9 Am7 D9', 'the Dorian vamp in A minor');
  eq(inKey('parallel', 'G#m'), 'G#m7 D#m7 C#m7 C#m7', 'parallel minor sevenths in G♯ minor');
  eq(inKey('synth-pop', 'Cm'), 'Cm Ab G Cm Ab G', 'the synth-pop loop in C minor');
  eq(PR.voice(PR.chords(PR.byId('parallel'), PR.parseKey('G#m')), { parallel: 3 }).map(x => T.mod(x.rh[0].midi - x.lh[0].midi, 12)), [10, 10, 10, 10], 'parallel sevenths keep the seventh at the bottom');
  eq(PR.parse('bVII7'), { acc: -1, degree: 6, type: '7', text: 'bVII7' }, 'reads ♭VII7');
  eq(['ii7', 'iiø7', 'Imaj7', 'iv', 'III', 'vii°'].map(n => PR.parse(n).type), ['m7', 'm7b5', 'maj7', 'm', 'maj', 'dim'], 'numeral qualities');
  for (const minor of [false, true]) eq(PR.keys(minor).map(PR.keyText).join(' '), minor ? 'Cm C#m Dm Ebm Em Fm F#m Gm G#m Am Bbm Bm' : 'C Db D Eb E F F# G Ab A Bb B', `the twelve ${minor ? 'minor' : 'major'} keys offered`);
  const ids = new Set();
  let problems = 0;
  const bad = what => { problems++; failed++; if (problems <= 30) console.error('✗ progressions: ' + what); };
  for (const p of PR.LIST) {
    if (ids.has(p.id)) bad(`${p.id} twice`);
    ids.add(p.id);
    if (!PR.GROUPS.some(([g]) => g === p.group)) bad(`${p.id}: no group ${p.group}`);
    for (const bar of PR.bars(p)) if (![1, 2].includes(bar.length)) bad(`${p.id}: a bar with ${bar.length} chords`);
    // every key with up to seven sharps or flats in the progression's mode
    for (let f = -7; f <= 7; f++) {
      const key = { fifths: f, minor: p.minor };
      const what = `${p.id} in ${T.keyName(key)}`;
      let list;
      try { list = PR.voice(PR.chords(p, key), { parallel: p.parallel }); } catch (e) { bad(`${what}: ${e.message}`); continue; }
      if (p.parallel != null) { const shape = x => x.rh.map(n => n.midi - x.rh[0].midi).join(','); if (list.some(x => shape(x) !== shape(list[0]))) bad(`${what}: the shape changes (${list.map(shape).join(' / ')})`); }
      if (list.reduce((a, x) => a + x.beats, 0) !== PR.length(p)) bad(`${what}: the chords don't fill the bars`);
      for (const x of list) {
        const c = x.chord, name = `${what}, ${x.numeral} = ${asc(c)}`;
        const r = c.root;
        if (Math.abs(r.alter) > 1 || (r.alter === -1 && (r.step === 0 || r.step === 3)) || (r.alter === 1 && (r.step === 2 || r.step === 6))) bad(`${name}: a root no one writes`);
        const rh = x.rh.map(n => n.midi), lh = x.lh.map(n => n.midi);
        if (rh.some((m, i) => i && m <= rh[i - 1])) bad(`${name}: right hand not rising`);
        if (rh[0] < 58 || rh[rh.length - 1] > 79) bad(`${name}: right hand out of range ${rh.join(',')}`);
        if (lh[0] < 40 || lh[0] > 51 || T.mod(lh[0], 12) !== c.pcs[0]) bad(`${name}: left hand ${lh.join(',')}`);
        if (rh[0] <= lh[0] + 2) bad(`${name}: the hands collide`);
        const pcs = new Set(rh.map(m => T.mod(m, 12)));
        if ([...pcs].some(q => !c.pcs.includes(q)) || CB.needed(c).some(q => !pcs.has(q))) bad(`${name}: the right hand plays ${rh.join(',')}`);
        for (const n of [...x.rh, ...x.lh]) if (T.midi(n.note) !== n.midi) bad(`${name}: ${T.name(n.note, { octave: true })} is not MIDI ${n.midi}`);
        passed++;
      }
      // the notation the page draws
      try {
        const v = { rh: [], lh: [] };
        let b = 0;
        for (const x of list) {
          if (x.bar !== b) { v.rh.push('|'); v.lh.push('|'); b = x.bar; }
          const d = { 4: '1', 2: '2' }[x.beats];
          v.rh.push(x.rh.map(n => T.name(n.note, { ascii: true, octave: true })).join('+') + ':' + d + '=' + CB.symbol(x.chord));
          v.lh.push(T.name(x.lh[0].note, { ascii: true, octave: true }) + ':' + d);
        }
        const L = Score.layout({ key: f, time: [4, 4], rh: v.rh.join(' '), lh: v.lh.join(' ') }, { width: 80 });
        if (L.svg.includes('NaN') || L.svg.includes('undefined')) throw new Error('bad SVG');
        if (list.some(x => !L.events.some(e => !e.rest && Math.abs(e.t - x.at) < 1e-6))) throw new Error('a chord without its notes');
        rendered++;
      } catch (e) { bad(`${what} in notation: ${e.message}`); }
    }
    // the guitar, in the twelve keys the page offers: a usual shape for every chord
    for (const key of PR.keys(p.minor)) for (const x of PR.chords(p, key)) {
      if (!CB.guitar(x.chord).some(sh => sh.cat === 'usual' && sh.id !== 'slash')) bad(`${p.id} in ${PR.keyText(key)}: no guitar shape for ${asc(x.chord)}`);
      else passed++;
    }
    for (const key of PR.keys(p.minor)) eq(PR.parseKey(PR.keyText(key)), key, `key ${PR.keyText(key)} reads back`);
  }
  if (problems > 30) console.error(`  … and ${problems - 30} more`);
}

// ---------- ChordPro songs: reading, keys, and chords moved with the spelling a player expects ----------
{
  const CP = ctx.self.ChordPro, CB = ctx.self.ChordBook;
  const sample = CP.parse(fs.readFileSync(path.join(SITE, 'stand', 'samples', 'amazing-grace.cho'), 'utf8'));
  eq([sample.meta.title, sample.meta.key, sample.meta.time, sample.sections.filter(x => x.kind === 'verse').map(x => x.label)], ['Amazing Grace', 'G', '3/4', ['Verse 1', 'Verse 2', 'Verse 3']], 'the sample song reads');
  eq(sample.chords, ['G', 'C', 'D', 'Em', 'D7'], 'the sample song\'s chords, in order');
  for (const c of sample.chords) eq(!!CB.parse(CP.ascii(CP.chord(c))) && CB.guitar(CB.chord(...Object.values(CB.parse(CP.ascii(CP.chord(c)))))).length > 0, true, `the sample's ${c} has a guitar shape`);
  const l = CP.parse('A[G]mazing [*rit.]grace [C/E]how').sections[0].lines[0];
  eq(l.segs, [{ chord: null, text: 'A' }, { chord: 'G', text: 'mazing ' }, { annot: 'rit.', text: 'grace ' }, { chord: 'C/E', text: 'how' }], 'a lyric line: chords, an annotation');
  const sp = CP.parse('{t: Song}\n{soc: Refrain}\n[Am]la\n\n{eoc}\n{chorus}\n{sot}\ne|--0--|\n{eot}\n# a remark\n{c: Twice}\n{title-piano: no}');
  eq([sp.meta.title, sp.sections.map(x => x.kind + ':' + x.label + ':' + x.lines.map(y => y.type).join(','))], ['Song', ['chorus:Refrain:lyrics', 'plain::chorus', 'tab::pre', 'plain::comment']], 'directives, short forms, sections, remarks, selectors');
  const A = s => { const c = CP.chord(s); return c && CP.ascii(c); };
  eq([A('F#m7b5/C#'), A('Bb9#11'), A('Esus4'), A('Ebm'), A('(G)'), CP.chord('N.C.')], ['F#m7b5/C#', 'Bb9#11', 'Esus4', 'Ebm', 'G', null], 'chords as written');
  const g = CP.parse('[H7]a [Fis]b [B]c [Es]d [Asus4]e [Esus]f [Bb]g');
  eq([g.german, g.chords.map(c => CP.ascii(CP.chord(c, true))).join(' ')], [true, 'B7 F# Bb Eb Asus4 Esus Bb'], 'German chord names (H, Fis, B = B♭, Es)');
  const song = CP.parse('{key: G}\n[G]a [A#dim]b [Bm]c [C]d [D7/F#]e [Eb]f [F]g');
  const moved = n => { const mv = CP.shifter(song, n); return song.chords.map(c => CP.ascii(mv(c))).join(' '); };
  eq(moved(2), 'A Cdim C#m D E7/G# F G', 'G up a tone to A: B♯ is written C, borrowed chords keep their flats');
  eq(moved(1), 'Ab Bdim Cm Db Eb7/G E Gb', 'G up a semitone is A♭, not G♯ (F♭ is written E)');
  eq(moved(-1), 'F# Adim A#m B C#7/F D E', 'G down a semitone is F♯ (E♯ is written F)');
  eq(moved(12), 'G A#dim Bm C D7/F# Eb F', 'an octave leaves the chords as written');
  const key = s => { const k = CP.keyOf(CP.parse(s)); return k && [T.name(T.note(k.tonic.step, k.tonic.alter, 4), { ascii: true }), k.minor, k.guessed]; };
  eq([key('{key: Bbm}'), key('{key: D-Dur}'), key('{key: fis-Moll}'), key('[Em]x [C]y'), key('{key: C major}\n[A]x'), key('{key: Cmaj7}\n[A]x')], [['Bb', true, false], ['D', false, false], ['F#', true, false], ['E', true, true], ['C', false, false], ['A', false, true]], 'keys written and guessed');
  const mk = (k, n) => { const r = CP.moveKey(CP.parseKey(k), n); return T.name(T.note(r.tonic.step, r.tonic.alter, 4), { ascii: true }) + (r.minor ? 'm' : ''); };
  eq([mk('C', 6), mk('Am', 6), mk('E', 6), mk('F', 1), mk('Dm', 1)], ['F#', 'Ebm', 'Bb', 'F#', 'Ebm'], 'a moved key takes the spelling with fewer sharps or flats');
  eq(CP.fromChordsOverLyrics('[Verse 1]\nG        C       D\nHere is a line of words\n\nChorus:\nAm   F   C   G  x2\n'),
    '{comment: Verse 1}\n[G]Here is a[C] line of[D] words\n\n{comment: Chorus}\n[Am] [F] [C] [G] x2\n', 'chords over lyrics become ChordPro');
  eq([CP.kind('G  C\nsome words here'), CP.kind('[G]some [C]words'), CP.kind('[Chorus]\nwords only'), CP.kind('{title: x}')], ['chords-over-lyrics', 'chordpro', 'text', 'chordpro'], 'what kind of text a file is');
  eq([CP.setMeta('{t: A}\n{artist: B}\nx', 'title', 'New'), CP.setMeta('{title: A}\nx', 'artist', 'Who'), CP.setMeta('{title: A}\n{capo: 2}\nx', 'capo', '')],
    ['{title: New}\n{artist: B}\nx', '{title: A}\n{artist: Who}\nx', '{title: A}\nx'], 'setting a directive');
  eq(CP.split('{title: One}\nla\n{new_song}\n{title: Two}\nlu').map(x => CP.parse(x).meta.title), ['One', 'Two'], 'two songs in one file');
  eq([CP.decode(new Uint8Array([0xef, 0xbb, 0xbf, 0x48, 0xc3, 0xa4])), CP.decode(new Uint8Array([0x48, 0xe4]))], ['Hä', 'Hä'], 'UTF-8 and Windows-1252 files');
}

// ---------- German: every text the pages show has a translation ----------
{
  const de = { self: {} };
  vm.createContext(de);
  vm.runInContext(fs.readFileSync(path.join(SITE, 'shared', 'i18n-de.js'), 'utf8'), de, { filename: 'i18n-de.js' });
  const DE = de.self.I18N_DE || {};
  const keys = new Map(); // key -> where
  const walkAll = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => d.isDirectory() ? walkAll(path.join(dir, d.name)) : [path.join(dir, d.name)]);
  // vendor/ holds other people's libraries (minified): no texts of ours
  for (const f of walkAll(SITE).filter(f => /\.(html|js)$/.test(f) && !/i18n(-de)?\.js$/.test(f) && !path.relative(SITE, f).startsWith('vendor' + path.sep))) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/(?<![\w.])t\(\s*'((?:[^'\\]|\\.)*)'/g)) keys.set(m[1].replace(/\\'/g, "'"), path.relative(SITE, f));
    for (const m of src.matchAll(/data-t>([^<]+)</g)) keys.set(m[1].trim(), path.relative(SITE, f));
  }
  // texts looked up by value rather than written as t('…')
  for (const c of Object.values(T.CHORDS)) keys.set(c.name, 'theory.js chords');
  for (const sc of Object.values(T.SCALES)) keys.set(sc.name, 'theory.js scales');
  for (const pr of T.PROGRESSIONS) keys.set(pr.name, 'theory.js progressions');
  for (const k of ['treble', 'bass', '1st inversion', '2nd inversion', '3rd inversion', 'Piano', 'Guitar']) keys.set(k, 'dynamic');
  for (const [, n] of ctx.self.SECTIONS) keys.set(n, 'drills.js sections');
  const Gt = ctx.self.Guitar;
  for (const tu of Object.values(Gt.TUNINGS)) keys.set(tu.name, 'guitar.js tunings');
  for (const [, n] of Gt.GROUPS) keys.set(n, 'guitar.js chord groups');
  for (const p of [...Gt.STRUMS, ...Gt.PICKS]) keys.set(p.name, 'guitar.js patterns');
  for (const ty of ctx.self.ChordBook.TYPES) keys.set(ty.name, 'chordbook.js types');
  for (const [, n] of ctx.self.ChordBook.GROUPS) keys.set(n, 'chordbook.js groups');
  for (const p of ctx.self.Progressions.LIST) { keys.set(p.name, 'progressions.js names'); keys.set(p.about, 'progressions.js about'); }
  for (const [, n] of ctx.self.Progressions.GROUPS) keys.set(n, 'progressions.js groups');
  for (const n of ['C major', 'G major', 'A minor pentatonic', 'E minor pentatonic']) keys.set(n, 'guitar-tab scales');
  const ph = s => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(',');
  let missing = 0;
  for (const [k, where] of keys) {
    if (DE[k] === undefined) { missing++; failed++; console.error(`✗ no German for ${JSON.stringify(k)} (${where})`); }
    else if (ph(k) !== ph(DE[k])) { failed++; console.error(`✗ German for ${JSON.stringify(k)} has other placeholders: ${JSON.stringify(DE[k])}`); }
    else passed++;
  }
  const unused = Object.keys(DE).filter(k => !keys.has(k));
  if (process.env.LIST_UNUSED) console.log('UNUSED ' + JSON.stringify(unused));
  if (unused.length) console.warn(`! ${unused.length} German texts no page uses: ${unused.slice(0, 8).map(k => JSON.stringify(k)).join(', ')}${unused.length > 8 ? ' …' : ''}`);
  // every piece and drill has its German texts
  for (const p of ctx.self.PIECES) if (!p.de || !p.de.title || !p.de.about || !p.de.by) { failed++; console.error(`✗ piece ${p.id}: no German title/by/about`); }
  for (const d of ctx.self.DRILLS) if (!d.de || !d.de.name || !d.de.about) { failed++; console.error(`✗ drill ${d.id}: no German name/about`); }
}

// ---------- pages ----------
const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]);
let scripts = 0;
for (const f of walk(SITE).filter(f => f.endsWith('.html'))) {
  const html = fs.readFileSync(f, 'utf8');
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
    try { new vm.Script(m[1], { filename: path.relative(SITE, f) }); scripts++; }
    catch (e) { failed++; console.error(`✗ ${path.relative(SITE, f)}: ${e.message}`); }
  }
  for (const m of html.matchAll(/<script src="([^"]+)"/g)) {
    if (!fs.existsSync(path.join(SITE, m[1]))) { failed++; console.error(`✗ ${path.relative(SITE, f)} loads missing ${m[1]}`); }
  }
}
for (const d of ctx.self.DRILLS) if (!fs.existsSync(path.join(SITE, d.path, 'index.html'))) { failed++; console.error(`✗ drills.js lists ${d.path}, which has no index.html`); }
for (const f of walk(path.join(SITE, 'shared')).filter(f => f.endsWith('.js'))) {
  try { new vm.Script(fs.readFileSync(f, 'utf8'), { filename: path.relative(SITE, f) }); } catch (e) { failed++; console.error(`✗ ${path.relative(SITE, f)}: ${e.message}`); }
}

console.log(`${failed ? '✗' : '✓'} theory: ${passed} checks passed${failed ? `, ${failed} failed` : ''} · ${rendered} staves rendered · ${scripts} page scripts parsed`);
process.exit(failed ? 1 : 0);
