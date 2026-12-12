// ChordPro songs for the music stand: read the text (directives, [chords] inside the lyrics, verses and choruses),
// move the chords to another key with the spelling a player expects, and turn "chords over lyrics" text into ChordPro.
// Works in the browser (self.ChordPro) and in Node (tools/check.mjs). Needs Theory.
//
//   ChordPro.decode(bytes)              the text of a file (UTF-8, UTF-16, else Windows-1252)
//   ChordPro.kind(text)                 'chordpro' | 'chords-over-lyrics' | 'text'
//   ChordPro.fromChordsOverLyrics(text) the same song as ChordPro
//   ChordPro.split(text)                one text per song ({new_song} starts the next)
//   ChordPro.parse(text)                { meta, sections: [{ kind, label, lines }], chords, german }
//   ChordPro.chord(s, german)           { root, suffix, bass } (notes are { step, alter }) or null
//   ChordPro.keyOf(song)                { tonic, minor, guessed } or null
//   ChordPro.moveKey(key, semis)        the key moved, spelled with as few sharps or flats as can be
//   ChordPro.shifter(song, semis)       raw chord text => the chord moved by semis ({ root, suffix, bass } or null)
//   ChordPro.symbol(c, name)            'F♯m7/C♯' (name: note => text)  ·  ChordPro.ascii(c) 'F#m7/C#'
//   ChordPro.setMeta(text, name, value) the text with {name: value} set, or taken out when value is empty
//
// A line is { type: 'lyrics', segs: [{ chord, text } | { annot, text }] } · { type: 'comment', text, style }
//   · { type: 'empty' } · { type: 'chorus', label } (sing the chorus here) · { type: 'pre', text } (tab)
//   · { type: 'grid', cells: [{ chord } | { text }] }
(function () {
  const T = self.Theory;
  const mod = (a, n) => ((a % n) + n) % n;
  const LETTERS = 'CDEFGAB', FIFTHS = 'FCGDAEB';

  // ---------- reading the file ----------
  function decode(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2));
    let s;
    try { s = new TextDecoder('utf-8', { fatal: true }).decode(b); }
    catch (e) { s = new TextDecoder('windows-1252').decode(b); }
    return s.replace(/^﻿/, '');
  }

  // ---------- chords ----------
  // a note at the start of s: English (F#, Bb, F♯, B♭, and H for B) or German (Fis, Es, As, H; B alone is B♭)
  function noteAt(s, german) {
    const L = (s[0] || '').toUpperCase();
    if (!'ABCDEFGH'.includes(L) || s[0] !== L) return null;
    let rest = s.slice(1), step, alter = 0;
    if (L === 'H') step = 6;
    else if (L === 'B' && german) { step = 6; alter = -1; }
    else step = LETTERS.indexOf(L);
    const acc = german ? [['isis', 2], ['eses', -2], ['is', 1], ['es', -1], ['#', 1], ['♯', 1], ['b', -1], ['♭', -1]]
      : [['##', 2], ['bb', -2], ['#', 1], ['♯', 1], ['b', -1], ['♭', -1]];
    if (german && L === 'B') { if (/^[b♭]/.test(rest)) rest = rest.slice(1); } // B and Bb both mean B♭ there
    else {
      const a = acc.find(([x]) => rest.startsWith(x));
      if (a) { alter = a[1]; rest = rest.slice(a[0].length); }
      else if (german && (L === 'E' || L === 'A') && /^s(?!us)/.test(rest)) { alter = -1; rest = rest.slice(1); }
    }
    return [{ step, alter }, rest];
  }
  // a chord written in the song: root, what follows it (as written) and a bass note after the last slash
  function chord(s, german = false) {
    const x = String(s || '').trim().replace(/^\((.*)\)$/, '$1');
    const r = noteAt(x, german);
    if (!r) return null;
    let [root, rest] = r, bass = null;
    const slash = rest.lastIndexOf('/');
    if (slash >= 0) {
      const b = noteAt(rest.slice(slash + 1), german);
      if (b && b[1] === '') { bass = b[0]; rest = rest.slice(0, slash); }
    }
    return { root, suffix: rest, bass };
  }
  // the strict form, for telling a chord line from a lyric line: C, Am7, F#m7b5, Cadd9, Dsus4, G/B, Bb9#11, E7(#9)
  const SUFFIX = /^(?:maj|min|mi|ma|m|M|dim|aug|sus|add|no|omit|alt|°|ø|Δ|\+|-|[0-9]|[b#♯♭]|\(|\)|,)*$/;
  function strictChord(s, german) {
    const c = chord(s, german);
    return !!c && SUFFIX.test(c.suffix) && !/[()]/.test(s.replace(/\([^()]*\)/g, ''));
  }
  const GERMAN = /^(H|[A-G](is|es)|[EA]s(?!us))/;
  const isMinor = suffix => /^(m(?!aj|a\b)|min|mi(?!d)|-(?!\d))/.test(suffix);

  // ---------- directives ----------
  const ABBR = {
    t: 'title', st: 'subtitle', c: 'comment', ci: 'comment_italic', cb: 'comment_box', highlight: 'comment',
    soc: 'start_of_chorus', eoc: 'end_of_chorus', sov: 'start_of_verse', eov: 'end_of_verse', sob: 'start_of_bridge', eob: 'end_of_bridge',
    sot: 'start_of_tab', eot: 'end_of_tab', sog: 'start_of_grid', eog: 'end_of_grid', ns: 'new_song',
  };
  const META = ['title', 'subtitle', 'artist', 'composer', 'lyricist', 'arranger', 'copyright', 'album', 'year', 'key', 'time', 'tempo', 'duration', 'capo', 'sorttitle'];
  function directive(line) {
    const m = /^\{\s*([A-Za-z_]+)(?:-(!?\w+))?\s*(?::\s*([\s\S]*?)|\s+([\s\S]*?))?\s*\}$/.exec(line.trim());
    if (!m) return null;
    const raw = m[1].toLowerCase();
    return { name: ABBR[raw] || raw, selector: m[2] || null, value: (m[3] ?? m[4] ?? '').trim() };
  }
  const labelOf = v => { const m = /^label\s*=\s*"(.*)"$/.exec(v); return (m ? m[1] : v).trim(); };

  function split(text) {
    const out = [];
    let cur = [];
    for (const line of String(text).split(/\r?\n/)) {
      const d = line.trim().startsWith('{') && directive(line);
      if (d && d.name === 'new_song') { if (cur.some(l => l.trim())) out.push(cur.join('\n')); cur = []; }
      else cur.push(line);
    }
    if (cur.some(l => l.trim()) || !out.length) out.push(cur.join('\n'));
    return out;
  }

  function lyricLine(line) {
    const segs = [];
    const parts = line.split(/\[([^\]]*)\]/);
    if (parts[0]) segs.push({ chord: null, text: parts[0] });
    for (let i = 1; i < parts.length; i += 2) {
      const c = parts[i].trim(), text = parts[i + 1] || '';
      if (c.startsWith('*')) segs.push({ annot: c.slice(1), text });
      else if (c) segs.push({ chord: c, text });
      else if (text) segs.push({ chord: null, text });
    }
    return { type: 'lyrics', segs };
  }
  const gridLine = line => ({ type: 'grid', cells: line.split(/(\s+)/).filter(Boolean).map(x => (/^\s/.test(x) || !chord(x) ? { text: x } : { chord: x })) });

  function parse(text) {
    const meta = {}, sections = [], chords = [];
    let sec = null;
    const open = (kind, label = '') => { sec = { kind, label, lines: [] }; sections.push(sec); return sec; };
    const close = () => {
      if (sec) {
        while (sec.lines.length && sec.lines[sec.lines.length - 1].type === 'empty') sec.lines.pop();
        if (!sec.lines.length && sec.kind === 'plain') sections.pop();
      }
      sec = null;
    };
    const add = line => {
      if (!sec) { if (line.type === 'empty') return; open('plain'); }
      if (line.type === 'empty' && (!sec.lines.length || sec.lines[sec.lines.length - 1].type === 'empty')) return;
      sec.lines.push(line);
    };
    const pre = () => sec && ['tab', 'abc', 'ly', 'svg', 'textblock'].includes(sec.kind);
    for (const raw of String(text).replace(/\t/g, '    ').split(/\r?\n/)) {
      const line = raw.replace(/\s+$/, '');
      const d = line.trim().startsWith('{') ? directive(line) : null;
      if (d && pre() && d.name !== 'end_of_' + sec.kind) { sec.lines.push({ type: 'pre', text: line }); continue; }
      if (d) {
        if (d.selector) continue; // only for some instruments or people: left out
        const n = d.name;
        if (n === 'meta') { const m = /^(\S+)\s+(.*)$/.exec(d.value); if (m && !meta[m[1].toLowerCase()]) meta[m[1].toLowerCase()] = m[2].trim(); continue; }
        if (META.includes(n)) { if (d.value && !meta[n]) meta[n] = d.value; continue; }
        if (n === 'comment' || n === 'comment_italic' || n === 'comment_box') { if (d.value) add({ type: 'comment', text: d.value, style: n.replace('comment_', '').replace('comment', 'plain') }); continue; }
        if (n === 'chorus') { add({ type: 'chorus', label: labelOf(d.value) }); continue; }
        let m = /^start_of_(\w+)$/.exec(n);
        if (m) { close(); open(m[1], labelOf(d.value)); continue; }
        m = /^end_of_(\w+)$/.exec(n);
        if (m) { close(); continue; }
        continue; // layout and fonts: the page decides
      }
      if (/^#/.test(line)) continue; // a remark in the file
      if (pre()) { sec.lines.push({ type: 'pre', text: line }); continue; }
      if (!line.trim()) { add({ type: 'empty' }); continue; }
      const l = sec && sec.kind === 'grid' ? gridLine(line) : lyricLine(line);
      for (const s of l.segs || l.cells) if (s.chord && !chords.includes(s.chord)) chords.push(s.chord);
      add(l);
    }
    close();
    const german = chords.some(c => GERMAN.test(c));
    return { meta, sections, chords, german };
  }

  // ---------- keys ----------
  const fifthsOf = (n, minor) => FIFTHS.indexOf(LETTERS[n.step]) - (minor ? 4 : 1) + 7 * n.alter;
  function parseKey(s) {
    let x = String(s || '').trim().replace(/[\s-]*(dur|major|maj)$/i, '');
    let minor = false;
    const m = /^(.+?)[\s-]*(moll|minor|min|m)$/i.exec(x);
    if (m) { x = m[1]; minor = true; }
    if (/^[a-h]/.test(x)) minor = true; // German: a lower-case key is minor
    x = x.charAt(0).toUpperCase() + x.slice(1);
    const n = noteAt(x, GERMAN.test(x) || /^[EA]s$/.test(x));
    return n && n[1] === '' ? { tonic: n[0], minor } : null;
  }
  function keyOf(song) {
    const k = song.meta.key && parseKey(song.meta.key);
    if (k) return { ...k, guessed: false };
    // no key written: the first chord (songs nearly always start, and end, on their key chord)
    const c = song.chords.map(x => chord(x, song.german)).find(Boolean);
    return c ? { tonic: c.root, minor: isMinor(c.suffix), guessed: true } : null;
  }
  function moveKey(key, semis) {
    const pc = mod(T.pc(T.note(key.tonic.step, key.tonic.alter, 4)) + semis, 12);
    let best = null;
    for (let step = 0; step < 7; step++) for (const alter of [-1, 0, 1]) {
      if (mod(T.midi(T.note(step, alter, 4)), 12) !== pc) continue;
      const f = fifthsOf({ step, alter }, key.minor);
      const cost = Math.abs(f) + (Math.abs(f) === 6 && (key.minor ? f > 0 : f < 0) ? 0.5 : 0); // F♯ major, E♭ minor
      if (!best || cost < best.cost) best = { cost, tonic: { step, alter } };
    }
    return { tonic: best.tonic, minor: key.minor, fifths: fifthsOf(best.tonic, key.minor) };
  }
  // a black key's usual name (C♯ in sharp keys, D♭ in flat keys); white keys plain
  function plain(pc, fifths) {
    const NAT = [0, 2, 4, 5, 7, 9, 11];
    if (NAT.includes(pc)) return { step: NAT.indexOf(pc), alter: 0 };
    return fifths >= 0 ? { step: NAT.indexOf(pc - 1), alter: 1 } : { step: NAT.indexOf(mod(pc + 1, 12)), alter: -1 };
  }
  // the chords moved as the key moves: each keeps its place in the key (in G, A♯dim stays the raised second's
  // chord: in A it is B♯dim, written Cdim, since nobody reads B♯, E♯, C♭ or F♭ on a chord sheet)
  function shifter(song, semis) {
    if (!mod(semis, 12)) return s => chord(s, song.german);
    const k = keyOf(song) || { tonic: { step: 0, alter: 0 }, minor: false };
    const nk = moveKey(k, semis);
    const steps = mod(nk.tonic.step - k.tonic.step, 7), st = mod(semis, 12);
    const move = n => {
      const r = T.transpose(T.note(n.step, n.alter, 4), steps, st);
      const odd = Math.abs(r.alter) > 1 || (r.alter === 1 && (r.step === 2 || r.step === 6)) || (r.alter === -1 && (r.step === 0 || r.step === 3));
      return odd ? plain(T.pc(r), nk.fifths) : { step: r.step, alter: r.alter };
    };
    const memo = new Map();
    return s => {
      if (!memo.has(s)) { const c = chord(s, song.german); memo.set(s, c && { root: move(c.root), suffix: c.suffix, bass: c.bass && move(c.bass) }); }
      return memo.get(s);
    };
  }
  const pretty = suffix => suffix.replace(/b(?=\d)/g, '♭').replace(/#(?=\d)/g, '♯');
  const symbol = (c, name, raw = false) => name(T.note(c.root.step, c.root.alter, 4)) + (raw ? c.suffix : pretty(c.suffix)) + (c.bass ? '/' + name(T.note(c.bass.step, c.bass.alter, 4)) : '');
  const ascii = c => symbol(c, n => T.name(n, { ascii: true }), true);

  // ---------- chords over lyrics (the way most chord sheets on the web are written) ----------
  const FILLER = /^(\|+:?|:?\|+|\/+|-+|%|x\d+|\d+x|\(x?\d+x?\)|\(\d+\s*x\)|n\.?c\.?|\.+|\*+|→|>)$/i;
  function chordLine(line, german) {
    const toks = line.trim().split(/\s+/).filter(Boolean);
    return toks.length > 0 && toks.some(x => strictChord(x, german)) && toks.every(x => strictChord(x, german) || FILLER.test(x));
  }
  const HEADING = /^\s*(?:\[([^\]]+)\]|((?:pre-?)?(?:verse|chorus|refrain|strophe|bridge|intro|outro|interlude|solo|coda|ending|instrumental|zwischenspiel|vers)\b[^:]{0,20}):)\s*(.*)$/i;
  function fromChordsOverLyrics(text) {
    const lines = String(text).replace(/\t/g, '    ').split(/\r?\n/).map(l => l.replace(/\s+$/, ''));
    const german = lines.some(l => chordLine(l, true) && l.trim().split(/\s+/).some(x => GERMAN.test(x)));
    const tokens = l => { const out = []; const rx = /\S+/g; let m; while ((m = rx.exec(l))) out.push([m.index, m[0]]); return out; };
    const bracket = (tok) => strictChord(tok, german) ? `[${tok}]` : FILLER.test(tok) && !/^\|+$/.test(tok) ? `[*${tok}]` : '';
    const onlyChords = l => tokens(l).map(([, tok]) => strictChord(tok, german) ? `[${tok}]` : tok).join(' ');
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const hm = HEADING.exec(l);
      if (hm && !chordLine(l, german)) {
        out.push(`{comment: ${(hm[1] || hm[2]).trim()}}`);
        if (hm[3] && chordLine(hm[3], german)) out.push(onlyChords(hm[3]));
        else if (hm[3]) out.push(hm[3]);
        continue;
      }
      if (chordLine(l, german)) {
        const next = lines[i + 1];
        if (next && next.trim() && !chordLine(next, german) && !HEADING.test(next) && !/^\s*\{/.test(next)) {
          let s = next;
          for (const [at, tok] of tokens(l).reverse()) {
            const b = bracket(tok);
            if (!b) continue;
            if (at > s.length) s = s + ' '.repeat(at - s.length);
            s = s.slice(0, at) + b + s.slice(at);
          }
          out.push(s.replace(/\s+$/, ''));
          i++;
        } else out.push(onlyChords(l));
        continue;
      }
      out.push(l);
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
  }
  function kind(text) {
    const lines = String(text).split(/\r?\n/);
    if (lines.some(l => /^\s*\{\s*[A-Za-z_]+(?:-!?\w+)?\s*(?:[:\s][^}]*)?\}\s*$/.test(l))) return 'chordpro';
    const german = (String(text).match(/\[[^\]\s]+\]/g) || []).some(b => GERMAN.test(b.slice(1)));
    if (lines.some(l => (l.match(/\[([^\]\s]+)\]/g) || []).some(b => strictChord(b.slice(1, -1), german)))) return 'chordpro';
    return lines.some(l => chordLine(l, false) || chordLine(l, true)) ? 'chords-over-lyrics' : 'text';
  }

  // ---------- changing the text ----------
  function setMeta(text, name, value) {
    const lines = String(text).split('\n');
    const i = lines.findIndex(l => { const d = l.trim().startsWith('{') && directive(l); return d && !d.selector && d.name === name; });
    const v = String(value || '').trim();
    if (i >= 0) { if (v) lines[i] = `{${name}: ${v}}`; else lines.splice(i, 1); return lines.join('\n'); }
    if (!v) return text;
    // a new one goes after the directives at the top (the title first)
    let at = 0;
    if (name !== 'title') while (at < lines.length && /^\s*\{/.test(lines[at])) at++;
    lines.splice(at, 0, `{${name}: ${v}}`);
    return lines.join('\n');
  }

  self.ChordPro = { decode, kind, fromChordsOverLyrics, split, parse, chord, strictChord, isMinor, parseKey, keyOf, moveKey, fifthsOf, shifter, symbol, ascii, setMeta };
})();
