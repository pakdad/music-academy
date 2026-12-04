// Famous chord progressions: what they are, where you have heard them, and their chords in any key, voiced for the
// piano (one smooth line from chord to chord) and shaped for the guitar. Works in the browser (self.Progressions)
// and in Node (tools/check.mjs plays every progression in every key).
//
//   const p = Progressions.byId('axis')                  { id, group, minor, bars: 'I | V | vi | IV', name, about, songs }
//   const key = Progressions.keyOf('G', false)          { fifths: 1, minor: false }
//   Progressions.chords(p, key)                         [{ numeral, shown: '♭VII', chord (a ChordBook chord), bar, at, beats }]
//   Progressions.voice(list)                            the same, each with lh and rh: [{ note, midi }] for the piano
//   Progressions.parse('bVII7')                          { acc: -1, degree: 6, type: '7' }
//
// The texts (name, about, the group names) are English keys for t(); the German is in i18n-de.js.
(function () {
  const T = self.Theory, CB = self.ChordBook;
  const mod = T.mod;

  const GROUPS = [['pop', 'Pop'], ['rock', 'Rock'], ['electronic', 'House and electronic'], ['blues', 'Blues'], ['jazz', 'Jazz'], ['classical', 'Classical and flamenco']];

  // bars are separated by |; two chords in a bar share it. Songs are examples (the progression, not the key).
  const LIST = [
    { id: 'axis', group: 'pop', bars: 'I | V | vi | IV', name: 'The four chords of pop',
      about: 'Home, the dominant, the sad relative minor, then the warm IV that leads back home. Hundreds of hits use these four chords.',
      songs: ['Let It Be (The Beatles)', 'No Woman, No Cry (Bob Marley)', 'With or Without You (U2)', 'Someone Like You (Adele)'] },
    { id: 'axis-vi', group: 'pop', bars: 'vi | IV | I | V', name: 'The same four, from the minor chord',
      about: 'The same four chords, starting on vi: now the song sounds minor and searching, though nothing else has changed.',
      songs: ['Zombie (The Cranberries)', 'Despacito (Luis Fonsi)'] },
    { id: 'fifties', group: 'pop', bars: 'I | vi | IV | V', name: 'The fifties progression',
      about: 'The doo-wop sound: from I to its relative minor, then IV and V lead back. Each chord shares notes with the next.',
      songs: ['Stand by Me (Ben E. King)', 'Earth Angel (The Penguins)'] },
    { id: 'royal-road', group: 'pop', bars: 'IV | V | iii | vi', name: 'The royal road',
      about: 'It starts away from home on IV and rises; iii and vi keep it floating without ever landing. A favourite of Japanese pop.',
      songs: [] },
    { id: 'creep', group: 'pop', bars: 'I | III | IV | iv', name: 'Major III and borrowed iv',
      about: 'Two chords from outside the key: a major III (where iii would be) pushes up to IV, and the minor iv, borrowed from the minor key, makes the bittersweet fall.',
      songs: ['Creep (Radiohead)'] },

    { id: 'three-chords', group: 'rock', bars: 'I | IV | V | IV', name: 'Three chords, there and back',
      about: 'Rock and roll at its simplest: I, IV and V, with IV again on the way home. Three chords are enough.',
      songs: ['Twist and Shout (The Isley Brothers, The Beatles)', 'La Bamba (Ritchie Valens)', 'Wild Thing (The Troggs)'] },
    { id: 'flat-seven', group: 'rock', bars: 'I | bVII | IV | I', name: 'The rock ♭VII',
      about: '♭VII is the major chord a whole step below home. It comes from the Mixolydian mode and gives rock its open, unresolved swagger.',
      songs: ['Sweet Child o\' Mine (Guns N\' Roses)', 'Sympathy for the Devil (The Rolling Stones)', 'Hey Jude, the long ending (The Beatles)'] },
    { id: 'watchtower', group: 'rock', minor: true, bars: 'i | VII | VI | VII', name: 'Down and back up',
      about: 'A minor key stepping down to VI and back up through VII. It never needs the dominant.',
      songs: ['All Along the Watchtower (Bob Dylan, Jimi Hendrix)'] },

    { id: 'minor-four', group: 'electronic', minor: true, bars: 'i | VI | III | VII', name: 'The four chords, in minor',
      about: 'The four chords of pop again (vi–IV–I–V), but heard from the minor key: i–VI–III–VII. Driving rather than sad, and one of the most used loops in EDM, trance and big-room house.',
      songs: ['Wake Me Up (Avicii)'] },
    { id: 'trance', group: 'electronic', minor: true, bars: 'VI | i | VII | VII', name: 'The trance loop',
      about: 'Three chords of the minor key going round: VI, home, then VII held for two bars, so the loop never quite settles. Under a long pad and a running arpeggio, the sound of melodic trance.',
      songs: ['Ecstasy (ATB)'] },
    { id: 'deep-house', group: 'electronic', minor: true, bars: 'i7 | iv7 | i7 | iv7', name: 'The deep house vamp',
      about: 'Two minor seventh chords a fourth apart, back and forth for the whole track, with no dominant pulling home. The sound of Chicago and deep house; add the ninth (m9) for an even softer colour.',
      songs: ['The Way It Goes (Kerri Chandler)'] },
    { id: 'dorian', group: 'electronic', minor: true, bars: 'i7 | IV9 | i7 | IV9', name: 'The Dorian vamp',
      about: 'A minor chord, then a major chord on the fourth: the raised sixth of the Dorian mode gives minor a bright, funky lift. A staple of house, funk and Latin music.',
      songs: ['Oye Como Va (Tito Puente, Santana)'] },
    { id: 'parallel', group: 'electronic', minor: true, parallel: 3, bars: 'i7 | v7 | iv7 | iv7', name: 'Parallel sevenths (chord memory)',
      about: 'One minor seventh shape, moved up and down without changing: 1980s synths could store a chord and play it from any key ("chord memory"), and Detroit techno and house built their stabs that way. The right hand here keeps the same shape too.',
      songs: ['Come Home, Kerri\'s Mmmh Mix (Kerri Chandler)'] },
    { id: 'synth-pop', group: 'electronic', minor: true, bars: 'i | VI V | i | VI V', name: 'The synth-pop minor loop',
      about: 'Home, then down to VI and the major V that leads straight back: the dark, hypnotic loop of 1980s synth-pop, and a short cousin of the Andalusian cadence.',
      songs: ['Sweet Dreams (Are Made of This) (Eurythmics)'] },

    { id: 'blues', group: 'blues', bars: 'I7 | I7 | I7 | I7 | IV7 | IV7 | I7 | I7 | V7 | IV7 | I7 | V7', name: 'The 12-bar blues',
      about: 'Four bars on I, two on IV, two on I, then V, IV, I, and V to start again. Every chord is a dominant seventh.',
      songs: ['Johnny B. Goode (Chuck Berry)', 'Hound Dog (Big Mama Thornton, Elvis Presley)', 'Rock Around the Clock (Bill Haley)'] },
    { id: 'blues-quick', group: 'blues', bars: 'I7 | IV7 | I7 | I7 | IV7 | IV7 | I7 | I7 | V7 | IV7 | I7 | V7', name: 'The blues with a quick change',
      about: 'The same twelve bars, but the second bar already visits IV before coming home.',
      songs: [] },
    { id: 'blues-minor', group: 'blues', minor: true, bars: 'i7 | i7 | i7 | i7 | iv7 | iv7 | i7 | i7 | VI7 | V7 | i7 | V7', name: 'The minor blues',
      about: 'Twelve bars in minor: i and iv, then VI7 sliding down a half step to V7. Darker and slower.',
      songs: ['The Thrill Is Gone (B.B. King)'] },

    { id: 'ii-V-I', group: 'jazz', bars: 'ii7 | V7 | Imaj7 | Imaj7', name: 'ii–V–I, the jazz cadence',
      about: 'ii prepares, V7 builds tension, I resolves it; each root falls a fifth. Nearly every jazz standard is full of them.',
      songs: [] },
    { id: 'ii-V-i', group: 'jazz', minor: true, bars: 'iiø7 | V7 | i7 | i7', name: 'Minor ii–V–i',
      about: 'The minor version: a half-diminished ii, V7 with its raised third (the leading tone), and a minor home.',
      songs: [] },
    { id: 'turnaround', group: 'jazz', bars: 'Imaj7 | vi7 | ii7 | V7', name: 'The turnaround',
      about: 'I–vi–ii–V brings a tune back to its beginning. Loop it and you have the opening of countless standards.',
      songs: ['Blue Moon (Rodgers and Hart)'] },
    { id: 'circle', group: 'jazz', minor: true, bars: 'i7 | iv7 | VII7 | IIImaj7 | VImaj7 | iiø7 | V7 | i7', name: 'Round the circle of fifths',
      about: 'Every root falls a fifth: the circle of fifths inside one key. Each chord pulls into the next until it lands at home.',
      songs: ['Fly Me to the Moon (Bart Howard)', 'Autumn Leaves (Joseph Kosma)', 'I Will Survive (Gloria Gaynor)'] },

    { id: 'canon', group: 'classical', bars: 'I V | vi iii | IV I | IV V', name: 'Pachelbel\'s Canon',
      about: 'Eight chords, two to a bar, over a bass that walks down step by step. Pop songs have borrowed it ever since.',
      songs: ['Canon in D (Johann Pachelbel)'] },
    { id: 'andalusian', group: 'classical', minor: true, bars: 'i | VII | VI | V', name: 'The Andalusian cadence',
      about: 'Four chords walking down from the minor home to a major V: the sound of flamenco.',
      songs: ['Hit the Road Jack (Ray Charles)'] },
    { id: 'folia', group: 'classical', minor: true, bars: 'i | V | i | VII | III | VII | i | V', name: 'La Folia',
      about: 'An old dance tune from the Iberian peninsula. In this later form it became the theme of variations by Corelli, Vivaldi, Rachmaninoff and many others.',
      songs: ['La Folia (Arcangelo Corelli)', 'Variations on a Theme of Corelli (Sergei Rachmaninoff)'] },
    { id: 'cadence', group: 'classical', bars: 'I | IV | V | I', name: 'The basic cadence',
      about: 'Home, away, tension, home: the skeleton of most music in a key, from hymns to folk songs.',
      songs: [] },
    { id: 'minor-cadence', group: 'classical', minor: true, bars: 'i | iv | V | i', name: 'The minor cadence',
      about: 'The same in minor. V is major (its third raised to the leading tone), so it pulls hard back to the minor home.',
      songs: [] },
  ].map(p => ({ minor: false, ...p }));
  const byId = id => LIST.find(p => p.id === id) || null;

  // ---------- Roman numerals ----------
  // [♭|♯] numeral [quality]: upper case is major, lower case minor; 7 is a dominant seventh on a major numeral and
  // a minor seventh on a minor one; maj7, ø7 (half-diminished), ° and °7, +, 6, sus2, sus4, add9, 9.
  const NUM = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
  function parse(text) {
    const m = /^([b#]?)(VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i)(maj7|ø7|°7|°|\+|7|6|sus2|sus4|add9|9)?$/.exec(text);
    if (!m) throw new Error('Not a numeral: ' + text);
    const upper = m[2] === m[2].toUpperCase();
    const q = m[3] || '';
    const type = {
      '': upper ? 'maj' : 'm', maj7: upper ? 'maj7' : 'mmaj7', 'ø7': 'm7b5', '°7': 'dim7', '°': 'dim', '+': 'aug',
      7: upper ? '7' : 'm7', 6: upper ? '6' : 'm6', sus2: 'sus2', sus4: 'sus4', add9: upper ? 'add9' : 'madd9', 9: upper ? '9' : 'm9',
    }[q];
    return { acc: { b: -1, '#': 1 }[m[1]] || 0, degree: NUM.indexOf(m[2].toUpperCase()), type, text };
  }
  const shown = text => text.replace(/^b/, '♭').replace(/^#/, '♯');

  // the root of a numeral in a key: the major scale, or the natural minor; a diminished chord on the 7th degree of
  // a minor key sits on the raised leading tone. A root no one writes (C♭, E♯, a double flat) is respelled, and so is
  // a chord from outside the key that would need a double sharp or flat (G♭m in D♭ major is written F♯m). The V of a
  // minor key keeps its spelling: its double sharp is the key's leading tone (D♯ F𝄪 A♯ in G♯ minor).
  const ODD = n => Math.abs(n.alter) === 2 || (n.alter === -1 && (n.step === 0 || n.step === 3)) || (n.alter === 1 && (n.step === 2 || n.step === 6));
  const doubles = (root, type) => CB.chord(root, type).tones.filter(t => Math.abs(t.note.alter) === 2).length;
  function rootOf(key, p) {
    const s = T.scale(T.keyTonic(key.fifths, key.minor, 4), key.minor ? 'naturalMinor' : 'major');
    let r = { ...s[p.degree], octave: 4 };
    r.alter += p.acc;
    if (key.minor && p.degree === 6 && !p.acc && ['dim', 'dim7', 'm7b5'].includes(p.type)) r.alter += 1;
    if (ODD(r)) return CB.rootFor(T.pc(r), p.type);
    const other = CB.enharmonic(r);
    if (other && !(key.minor && p.degree === 4 && !p.acc) && doubles(other, p.type) < doubles(r, p.type)) r = other;
    return r;
  }

  // ---------- keys ----------
  // the twelve keys offered for a progression: the usual spellings (D♭ and F♯ major; C♯, E♭ and G♯ minor)
  const TONICS = { major: ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'], minor: ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'] };
  function keyOf(tonic, minor) {
    const n = typeof tonic === 'string' ? T.parse(tonic + '4') : tonic;
    for (let f = -7; f <= 7; f++) { const k = T.keyTonic(f, minor); if (k.step === n.step && k.alter === n.alter) return { fifths: f, minor }; }
    return null;
  }
  const keys = minor => TONICS[minor ? 'minor' : 'major'].map(s => keyOf(s, minor));
  // 'F#m' ↔ { fifths: 3, minor: true }
  const keyText = k => T.name(T.keyTonic(k.fifths, k.minor), { ascii: true }) + (k.minor ? 'm' : '');
  function parseKey(s) {
    const m = /^([A-G](?:#|b)?)(m?)$/.exec(String(s || ''));
    return m ? keyOf(m[1], !!m[2]) : null;
  }

  // ---------- the chords ----------
  const bars = p => p.bars.split('|').map(b => b.trim().split(/\s+/));
  function chords(p, key) {
    const out = [];
    let at = 0;
    bars(p).forEach((bar, b) => {
      const beats = 4 / bar.length;
      for (const text of bar) {
        const n = parse(text);
        out.push({ numeral: text, shown: shown(text), type: n.type, chord: CB.chord(rootOf(key, n), n.type), bar: b, at, beats });
        at += beats;
      }
    });
    return out;
  }
  const length = p => bars(p).length * 4;

  // the piano: the root alone in the left hand (E2 to E♭3), the chord close together in the right hand, each chord as
  // near to the one before as it can be (the fifth left out of five-note chords). With parallel (a progression's
  // `parallel`: which chord tone is lowest, 3 = the seventh) every chord keeps that one shape, as chord memory did.
  function voice(list, { lo = 58, hi = 79, parallel = null } = {}) {
    let prev = null;
    const centre = (lo + hi) / 2;
    return list.map(x => {
      const c = x.chord;
      const tones = c.tones.length >= 5 ? c.tones.filter(t => t.degree !== '5') : c.tones;
      const bass = 40 + mod(c.pcs[0] - 40, 12);
      const options = [];
      for (const bottom of parallel == null ? tones : [tones[parallel % tones.length]]) {
        const order = [bottom, ...tones.filter(t => t !== bottom).sort((a, b) => mod(a.pc - bottom.pc, 12) - mod(b.pc - bottom.pc, 12))];
        for (let start = lo; start <= hi; start++) {
          if (mod(start, 12) !== bottom.pc) continue;
          let m = start;
          const ms = order.map((t, i) => (m = i ? m + 1 + mod(t.pc - m - 1, 12) : m));
          if (ms[ms.length - 1] <= hi && ms[0] > bass + 2) options.push(order.map((t, i) => ({ tone: t, midi: ms[i], note: CB.place(t.note, ms[i]) })));
        }
      }
      const near = (a, b) => a.reduce((s, x) => s + Math.min(...b.map(y => Math.abs(x - y))), 0);
      const cost = o => {
        const ms = o.map(x => x.midi);
        return prev ? near(ms, prev) + near(prev, ms) : Math.abs(ms.reduce((a, b) => a + b) / ms.length - centre);
      };
      options.sort((a, b) => cost(a) - cost(b));
      const rh = options[0];
      prev = rh.map(x => x.midi);
      return { ...x, lh: [{ tone: c.tones[0], midi: bass, note: CB.place(c.root, bass) }], rh };
    });
  }

  self.Progressions = { GROUPS, LIST, byId, parse, shown, rootOf, TONICS, keyOf, keys, keyText, parseKey, bars, chords, length, voice };
})();
