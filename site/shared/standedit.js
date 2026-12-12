// The music stand's notation editor. It changes the MusicXML itself, the way MuseScore is used: click a note (or a
// rest), then
//   A–G pitch · Shift+A–G add it to the chord · Alt+2–9 add an interval above · ↑ ↓ semitone · Alt+↑ ↓ step in the key
//   Ctrl+↑ ↓ octave · 1–7 note values (1 = 64th … 5 = quarter, 6 = half, 7 = whole) · . dot · 0 rest · T tie · S slur
//   Delete · ← → previous and next · N note input (type or play the notes; on through the bars) · Ctrl+Z / Ctrl+Y
// and from the toolbar: bars, key, time, tempo, clef, chord symbols, lyrics, dynamics, articulations and the parts.
// After each change the score is drawn again from the MusicXML, so what you see is the file. A guitar part with a
// tab staff keeps its tab in step with the notes; a tab-only part gets its frets worked out again.
//
//   StandEdit.attach(ctx) · detach() · active() · rendered() (after each drawing) · newScoreDialog(done(doc))
//   ctx: { doc (get/set), osmd, wrap, bar, page, settings, save(), render(), done(), drawHead() }
(function () {
  const { kids, kid, txt, partEls, scoreParts } = MusicXML._;
  const h = (...a) => UI.h(...a);
  const EPS = 1e-6;
  let ctx = null, sel = null, inputOn = false, dur = { type: 'quarter', dots: 0 }, last = null;
  let undo = [], redo = [], drawTimer = 0, index = [], el = {};

  // ---------- note values (in whole notes) ----------
  const TYPES = [['whole', 1], ['half', 1 / 2], ['quarter', 1 / 4], ['eighth', 1 / 8], ['16th', 1 / 16], ['32nd', 1 / 32], ['64th', 1 / 64]];
  const LEN = Object.fromEntries(TYPES);
  const KEY_TYPE = { 1: '64th', 2: '32nd', 3: '16th', 4: 'eighth', 5: 'quarter', 6: 'half', 7: 'whole' }; // MuseScore's numbers
  const lenOf = d => LEN[d.type] * (2 - 1 / 2 ** d.dots);
  // a length as one note value (dotted if need be), or null
  function valueOf(len) {
    for (const [type, l] of TYPES) for (let dots = 0; dots <= 2; dots++) if (Math.abs(l * (2 - 1 / 2 ** dots) - len) < EPS) return { type, dots };
    return null;
  }
  // rests for a stretch of a bar (from, len in whole notes from the bar's start): each as long as it can be and
  // still start on a multiple of its own length, so they fall on the beats: ♪ 𝄾 then ♩ 𝄽, not a half rest off the beat
  function restsFor(from, len) {
    const out = [], end = from + len;
    let t = from;
    while (end - t > 1 / 64 - EPS) {
      const pick = TYPES.find(([, l]) => l <= end - t + EPS && Math.abs(t / l - Math.round(t / l)) < EPS) || TYPES.find(([, l]) => l <= end - t + EPS) || TYPES[TYPES.length - 1];
      out.push({ at: t, d: { type: pick[0], dots: 0 } });
      t += pick[1];
    }
    return out;
  }
  // a length as note values, longest first
  function split(len) {
    const out = [];
    let r = len;
    while (r > 1 / 64 - EPS) {
      const [type, l] = TYPES.find(([, x]) => x <= r + EPS);
      const dots = type !== '64th' && l * 1.5 <= r + EPS ? 1 : 0;
      out.push({ type, dots });
      r -= l * (dots ? 1.5 : 1);
    }
    return out;
  }

  // ---------- pitches: { step: 0–6 (C–B), alter, octave } ----------
  const STEPS = 'CDEFGAB', SEMI = [0, 2, 4, 5, 7, 9, 11];
  const SHARPS = [3, 0, 4, 1, 5, 2, 6], FLATS = [6, 2, 5, 1, 4, 0, 3];
  const keyAlter = (step, fifths) => (fifths > 0 ? (SHARPS.slice(0, fifths).includes(step) ? 1 : 0) : fifths < 0 ? (FLATS.slice(0, -fifths).includes(step) ? -1 : 0) : 0);
  const midiOf = p => (p.octave + 1) * 12 + SEMI[p.step] + p.alter;
  const mk = (step, alter, midi) => ({ step, alter, octave: Math.floor((midi - SEMI[step] - alter) / 12) - 1 });
  // a MIDI note spelled for a key: the key's own notes first, then sharps going up (or in sharp keys), flats going down
  function spell(midi, fifths, prefer = 0) {
    const pc = ((midi % 12) + 12) % 12;
    for (let s = 0; s < 7; s++) if ((SEMI[s] + keyAlter(s, fifths) + 12) % 12 === pc) return mk(s, keyAlter(s, fifths), midi);
    const a = prefer > 0 ? 1 : prefer < 0 ? -1 : fifths >= 0 ? 1 : -1;
    for (let s = 0; s < 7; s++) if ((SEMI[s] + a + 12) % 12 === pc) return mk(s, a, midi);
    return mk(0, 0, midi);
  }
  const pitchOf = n => {
    const p = kid(n, 'pitch');
    return p ? { step: STEPS.indexOf(txt(kid(p, 'step'))), alter: Math.round(+txt(kid(p, 'alter')) || 0), octave: +txt(kid(p, 'octave')) } : null;
  };
  const german = () => !!(UI.prefs && UI.prefs.names === 'de');
  const pitchName = p => Theory.name(p, { octave: true, lang: german() ? 'de' : 'en' });
  const letterName = s => (german() && s === 6 ? 'H' : STEPS[s]);
  // the key with f sharps (or flats): its tonic
  const keyName = f => { const i = (((f + 1) % 7) + 7) % 7, a = Math.floor((f + 1) / 7); return Theory.name({ step: [3, 0, 4, 1, 5, 2, 6][i], alter: a, octave: 4 }, { lang: german() ? 'de' : 'en' }); };

  // ---------- the document ----------
  const NOTE_ORDER = ['grace', 'cue', 'chord', 'pitch', 'unpitched', 'rest', 'duration', 'tie', 'instrument', 'footnote', 'level', 'voice', 'type', 'dot', 'accidental', 'time-modification', 'stem', 'notehead', 'notehead-text', 'staff', 'beam', 'notations', 'lyric', 'play', 'listen'];
  const ATTR_ORDER = ['footnote', 'level', 'divisions', 'key', 'time', 'staves', 'part-symbol', 'instruments', 'clef', 'staff-details', 'transpose', 'for-part', 'directive', 'measure-style'];
  const doc = () => ctx.doc;
  const make = (name, text) => { const e = doc().createElement(name); if (text != null) e.textContent = String(text); return e; };
  const add = (parent, name, text) => { const e = make(name, text); parent.append(e); return e; };
  // put an element in its place among its siblings
  function place(parent, e, order) {
    const at = order.indexOf(e.nodeName);
    const before = [...parent.children].find(c => c !== e && order.indexOf(c.nodeName) > at);
    parent.insertBefore(e, before || null);
    return e;
  }
  const ensureIn = (parent, name, order) => kid(parent, name) || place(parent, make(name), order);
  const partEl = p => { const sp = scoreParts(doc())[p]; const id = sp && sp.getAttribute('id'); return partEls(doc()).find(x => x.getAttribute('id') === id) || partEls(doc())[p]; };
  const measures = p => kids(partEl(p), 'measure');
  const nParts = () => scoreParts(doc()).length;
  const nBars = () => measures(0).length;
  // what is in force at a bar: the last value up to and including it
  function attrAt(p, m, find) {
    const ms = measures(p);
    for (let i = Math.min(m, ms.length - 1); i >= 0; i--) {
      const found = kids(ms[i], 'attributes').map(find).filter(Boolean);
      if (found.length) return found[found.length - 1];
    }
    return null;
  }
  const divAt = (p, m) => +txt(attrAt(p, m, a => kid(a, 'divisions'))) || 1;
  const fifthsAt = (p, m) => +txt(attrAt(p, m, a => kid(kid(a, 'key'), 'fifths'))) || 0;
  function timeAt(p, m) {
    const ti = attrAt(p, m, a => kid(a, 'time'));
    if (!ti || kid(ti, 'senza-misura')) return { beats: 4, type: 4, len: 1 };
    const beats = txt(kid(ti, 'beats')).split('+').reduce((s, x) => s + (+x || 0), 0) || 4, type = +txt(kid(ti, 'beat-type')) || 4;
    return { beats, type, len: beats / type };
  }
  const stavesOf = p => +txt(attrAt(p, 0, a => kid(a, 'staves'))) || 1;
  function clefAt(p, m, staff) {
    const c = attrAt(p, m, a => kids(a, 'clef').find(x => (+x.getAttribute('number') || 1) === staff));
    return c ? { sign: txt(kid(c, 'sign')), line: +txt(kid(c, 'line')) || 0, oct: +txt(kid(c, 'clef-octave-change')) || 0 } : { sign: staff === 2 ? 'F' : 'G', line: staff === 2 ? 4 : 2, oct: 0 };
  }
  const tabStaff = p => { for (let s = 1; s <= stavesOf(p); s++) if (clefAt(p, 0, s).sign === 'TAB') return s; return 0; };
  // a guitar part written twice, as notes and as tab: the tab follows the notes
  const tabPair = p => { const ts = tabStaff(p); return ts && stavesOf(p) >= 2 ? { ts, ss: ts === 1 ? 2 : 1 } : null; };
  function transposeOf(p) {
    const tr = attrAt(p, 0, a => kid(a, 'transpose'));
    return tr ? (+txt(kid(tr, 'chromatic')) || 0) + 12 * (+txt(kid(tr, 'octave-change')) || 0) : 0;
  }
  function tuningOf(p, ts) {
    const d = attrAt(p, 0, a => kids(a, 'staff-details').find(x => (+x.getAttribute('number') || 1) === ts));
    const lines = d ? kids(d, 'staff-tuning') : [];
    if (!lines.length) return [64, 59, 55, 50, 45, 40];
    const n = +txt(kid(d, 'staff-lines')) || lines.length;
    const byLine = {};
    for (const l of lines) byLine[+l.getAttribute('line')] = midiOf({ step: STEPS.indexOf(txt(kid(l, 'tuning-step'))), alter: +txt(kid(l, 'tuning-alter')) || 0, octave: +txt(kid(l, 'tuning-octave')) });
    return Array.from({ length: n }, (_, i) => byLine[n - i] ?? 40); // string 1 (the highest) first
  }

  // ---------- a bar as voices of events ----------
  // { head, tail, others: [{ el, at }], voices: Map('staff|voice' → [{ at, dur, els, graces }]) }, times in divisions
  function readBar(mEl) {
    const head = [], tail = [], others = [], voices = new Map();
    let t = 0, lastStart = 0, seenNote = false, graces = [];
    for (const c of [...mEl.children]) {
      const name = c.nodeName;
      if (name === 'note') {
        seenNote = true;
        const key = (+txt(kid(c, 'staff')) || 1) + '|' + (txt(kid(c, 'voice')) || '1');
        if (!voices.has(key)) voices.set(key, []);
        const evs = voices.get(key);
        if (kid(c, 'grace')) { graces.push(c); continue; }
        const d = +txt(kid(c, 'duration')) || 0;
        if (kid(c, 'chord') && evs.length && evs[evs.length - 1].at === lastStart) { evs[evs.length - 1].els.push(c); continue; }
        evs.push({ at: t, dur: d, els: [c], graces });
        graces = [];
        lastStart = t;
        t += d;
      } else if (name === 'backup') t = Math.max(0, t - (+txt(kid(c, 'duration')) || 0));
      else if (name === 'forward') t += +txt(kid(c, 'duration')) || 0;
      else if (name === 'barline' && c.getAttribute('location') === 'left') head.push(c);
      else if (name === 'barline') tail.push(c);
      else if (!seenNote && t === 0) head.push(c);
      else others.push({ el: c, at: t });
    }
    for (const g of graces) others.push({ el: g, at: t });
    return { head, tail, others, voices };
  }
  function writeBar(mEl, B) {
    const out = [...B.head];
    let t = 0;
    const others = [...B.others].sort((a, b) => a.at - b.at);
    const move = (to, voice, staff) => {
      if (to > t) { const f = make('forward'); add(f, 'duration', to - t); if (voice) { add(f, 'voice', voice); add(f, 'staff', staff); } out.push(f); }
      else if (to < t) { const b = make('backup'); add(b, 'duration', t - to); out.push(b); }
      t = to;
    };
    let first = true;
    for (const [key, evs] of B.voices) {
      if (!evs.length) continue;
      const [staff, voice] = key.split('|');
      if (!first) move(0);
      for (const ev of evs.sort((a, b) => a.at - b.at)) {
        if (first) while (others.length && others[0].at <= ev.at) { const o = others.shift(); move(o.at); out.push(o.el); }
        move(ev.at, voice, staff);
        out.push(...ev.graces, ...ev.els);
        t = ev.at + ev.dur;
      }
      first = false;
    }
    for (const o of others) { move(o.at); out.push(o.el); }
    out.push(...B.tail);
    mEl.replaceChildren(...out);
  }
  const isRest = ev => !!kid(ev.els[0], 'rest');
  // a bar's length in whole notes: its time signature, or what a pickup bar holds
  function barLen(p, m, B) {
    const mEl = measures(p)[m];
    if (mEl && mEl.getAttribute('implicit') === 'yes') {
      const div = divAt(p, m);
      let end = 0;
      for (const evs of (B || readBar(mEl)).voices.values()) for (const ev of evs) end = Math.max(end, (ev.at + ev.dur) / (4 * div));
      if (end > 0) return end;
    }
    return timeAt(p, m).len;
  }

  // durations are whole numbers of divisions: make the divisions finer if a value needs it
  function fitDivisions(p, len) {
    const div = divAt(p, 0);
    for (let k = 1; k <= 96; k++) {
      const x = len * 4 * div * k;
      if (Math.abs(x - Math.round(x)) < EPS) {
        if (k > 1) for (const e of partEl(p).querySelectorAll('divisions, duration, offset')) e.textContent = String(Math.round(+e.textContent * k));
        return;
      }
    }
  }
  function noteEl({ pitch, len, d, voice, staff, chord, whole }, p) {
    const n = make('note');
    if (chord) add(n, 'chord');
    if (pitch) setPitch(n, pitch); else { const r = add(n, 'rest'); if (whole) r.setAttribute('measure', 'yes'); }
    place(n, make('duration', Math.round(len * 4 * divAt(p, 0))), NOTE_ORDER);
    place(n, make('voice', voice), NOTE_ORDER);
    if (d && !whole) { place(n, make('type', d.type), NOTE_ORDER); for (let i = 0; i < d.dots; i++) place(n, make('dot'), NOTE_ORDER); }
    if (stavesOf(p) > 1) place(n, make('staff', staff), NOTE_ORDER);
    return n;
  }
  function setPitch(n, p) {
    let pe = kid(n, 'pitch');
    const r = kid(n, 'rest');
    if (!pe) { pe = make('pitch'); if (r) n.replaceChild(pe, r); else place(n, pe, NOTE_ORDER); }
    pe.replaceChildren();
    add(pe, 'step', STEPS[p.step]);
    if (p.alter) add(pe, 'alter', p.alter);
    add(pe, 'octave', p.octave);
    const acc = kid(n, 'accidental');
    if (acc) acc.remove();
  }
  function setValue(n, len, d, p) {
    ensureIn(n, 'duration', NOTE_ORDER).textContent = String(Math.round(len * 4 * divAt(p, 0)));
    for (const x of kids(n, 'dot')) x.remove();
    const r = kid(n, 'rest');
    if (r) r.removeAttribute('measure');
    if (d) { ensureIn(n, 'type', NOTE_ORDER).textContent = d.type; for (let i = 0; i < d.dots; i++) place(n, make('dot'), NOTE_ORDER); }
    for (const x of [...kids(n, 'beam'), ...kids(n, 'time-modification')]) x.remove();
  }
  function untie(n) {
    for (const x of kids(n, 'tie')) x.remove();
    const no = kid(n, 'notations');
    if (no) { for (const x of kids(no, 'tied')) x.remove(); if (!no.children.length) no.remove(); }
  }
  function toRest(n) {
    untie(n);
    const pe = kid(n, 'pitch') || kid(n, 'unpitched');
    if (pe) n.replaceChild(make('rest'), pe);
    for (const x of [...kids(n, 'lyric'), ...kids(n, 'notations'), ...kids(n, 'stem'), ...kids(n, 'notehead'), ...kids(n, 'accidental'), ...kids(n, 'chord')]) x.remove();
  }

  // write an event into a voice: everything it covers gives way (rests fill what is left of a note it cuts)
  function overwrite(p, m, key, at, len, makeEls) {
    const mEl = measures(p)[m], B = readBar(mEl), unit = 4 * divAt(p, m);
    const [staff, voice] = key.split('|');
    const a = Math.round(at * unit), e = Math.round((at + len) * unit);
    const keep = [], fill = [];
    for (const ev of B.voices.get(key) || []) {
      const end = ev.at + ev.dur;
      if (end <= a || ev.at >= e) { keep.push(ev); continue; }
      if (ev.at < a) fill.push([ev.at, a - ev.at]);
      if (end > e) fill.push([e, end - e]);
    }
    const rests = [];
    for (const [from, n] of fill) for (const r of restsFor(from / unit, n / unit)) {
      rests.push({ at: Math.round(r.at * unit), dur: Math.round(lenOf(r.d) * unit), els: [noteEl({ len: lenOf(r.d), d: r.d, voice, staff: +staff }, p)], graces: [] });
    }
    const els = makeEls(len);
    B.voices.set(key, [...keep, ...rests, { at: a, dur: e - a, els, graces: [] }].sort((x, y) => x.at - y.at));
    writeBar(mEl, B);
    touch(p, m);
    return els;
  }
  // a note, chord (pitches) or rest (no pitches) of a value at a place; tied on into the next bar when it doesn't fit
  function writeAt(pos, d, pitches) {
    let { m, at } = pos;
    const { p, key } = pos;
    let len = lenOf(d);
    fitDivisions(p, len);
    const out = [];
    let prev = null;
    for (let guard = 0; len > EPS && guard < 64; guard++) {
      if (m >= nBars()) appendBars(1);
      const room = barLen(p, m) - at;
      if (room <= EPS) { m++; at = 0; continue; }
      const here = Math.min(len, room);
      for (const v of valueOf(here) ? [valueOf(here)] : split(here)) {
        const l = lenOf(v);
        fitDivisions(p, l);
        const [staff, voice] = key.split('|');
        const els = overwrite(p, m, key, at, l, () => (pitches && pitches.length ? pitches : [null]).map((pi, i) => noteEl({ pitch: pi, len: l, d: v, voice, staff: +staff, chord: i > 0 }, p)));
        if (prev && pitches && pitches.length) tieEvents(prev, els);
        prev = els;
        out.push({ p, m, key, at, idx: 0, els });
        at += l;
      }
      len -= here;
    }
    return out;
  }
  function tieEvents(a, b) {
    for (const x of a) {
      const px = pitchOf(x);
      const y = px && b.find(n => { const q = pitchOf(n); return q && midiOf(q) === midiOf(px); });
      if (y) { setTie(x, 'start'); setTie(y, 'stop'); }
    }
  }
  function setTie(n, type) {
    if (!kids(n, 'tie').some(x => x.getAttribute('type') === type)) { const x = make('tie'); x.setAttribute('type', type); place(n, x, NOTE_ORDER); }
    const no = ensureIn(n, 'notations', NOTE_ORDER);
    if (!kids(no, 'tied').some(x => x.getAttribute('type') === type)) add(no, 'tied').setAttribute('type', type);
  }
  function dropTies(els, type) {
    for (const n of els) {
      for (const x of kids(n, 'tie')) if (x.getAttribute('type') === type) x.remove();
      const no = kid(n, 'notations');
      if (no) { for (const x of kids(no, 'tied')) if (x.getAttribute('type') === type) x.remove(); if (!no.children.length) no.remove(); }
    }
  }

  // ---------- places ----------
  // a place: { p, m, key: 'staff|voice', at (whole notes into the bar), idx (which note of a chord) }
  function eventAt(pos) {
    if (!pos || pos.m >= nBars() || pos.p >= nParts()) return null;
    const B = readBar(measures(pos.p)[pos.m]), unit = 4 * divAt(pos.p, pos.m);
    const ev = (B.voices.get(pos.key) || []).find(e => Math.abs(e.at / unit - pos.at) < EPS);
    return ev ? Object.assign(ev, { B, start: ev.at / unit, len: ev.dur / unit }) : null;
  }
  // the next or previous event in the same voice (or staff), on into other bars
  function step(pos, dir) {
    let key = pos.key;
    for (let m = pos.m; m >= 0 && m < nBars(); m += dir) {
      const B = readBar(measures(pos.p)[m]), unit = 4 * divAt(pos.p, m);
      let evs = B.voices.get(key) || [];
      if (!evs.length) { const staff = key.split('|')[0]; const k = [...B.voices.keys()].find(x => x.startsWith(staff + '|')); if (k) { key = k; evs = B.voices.get(k); } }
      const list = evs.map(e => e.at / unit);
      const cand = m === pos.m ? list.filter(x => (dir > 0 ? x > pos.at + EPS : x < pos.at - EPS)) : list;
      if (cand.length) return { p: pos.p, m, key, at: dir > 0 ? Math.min(...cand) : Math.max(...cand), idx: 0 };
    }
    return null;
  }
  const placeOf = x => ({ p: x.p, m: x.m, key: x.key, at: x.at, idx: x.idx || 0 });
  const after = pos => { const ev = eventAt(pos); return placeOf(ev ? { ...pos, at: pos.at + ev.len, idx: 0 } : pos); };
  // a place where something can be written: past the end of a bar is the start of the next (made if need be)
  function writable(pos) {
    if (!pos) return pos;
    if (pos.at >= barLen(pos.p, pos.m) - EPS) {
      if (pos.m + 1 >= nBars()) appendBars(1);
      pos = { ...pos, m: pos.m + 1, at: 0 };
    }
    return pos;
  }
  const noteAt = pos => { const ev = eventAt(pos); return ev && !isRest(ev) ? ev.els[Math.min(pos.idx || 0, ev.els.length - 1)] : null; };
  const midiAt = pos => { const n = noteAt(pos), pi = n && pitchOf(n); return pi ? midiOf(pi) : null; };

  // ---------- editing ----------
  let touched = new Set();
  const touch = (p, m) => touched.add(p + ':' + m);
  function edit(fn) {
    if (!ctx) return;
    const before = MusicXML.serialize(doc()), was = sel && { ...sel }, wasLast = last && { ...last };
    touched = new Set();
    let r;
    try { r = fn(); } catch (e) { console.error(e); ctx.doc = MusicXML.parse(before); sel = was; last = wasLast; hint(t('That did not work here.')); return; }
    if (r === false) return;
    for (const k of touched) {
      const [p, m] = k.split(':').map(Number);
      if (p >= nParts() || m >= nBars()) continue;
      if (tabPair(p)) syncTab(p, m); else if (tabStaff(p)) refret(p, m);
    }
    undo.push({ xml: before, sel: was, last: wasLast });
    if (undo.length > 100) undo.shift();
    redo = [];
    changed();
  }
  function changed() {
    ctx.save();
    ctx.drawHead();
    clearTimeout(drawTimer);
    drawTimer = setTimeout(() => ctx && ctx.render(), 120);
    status();
  }
  function doUndo(back) {
    const from = back ? undo : redo, to = back ? redo : undo;
    const u = from.pop();
    if (!u) return;
    to.push({ xml: MusicXML.serialize(doc()), sel: sel && { ...sel }, last: last && { ...last } });
    ctx.doc = MusicXML.parse(u.xml);
    sel = u.sel; last = u.last;
    changed();
  }
  const keyFifths = pos => fifthsAt(pos.p, pos.m);
  // the letter's note nearest to a reference (the note before, or the middle of the staff); above: the nearest above
  function nearestPitch(L, pos, ref, above = false) {
    const s = STEPS.indexOf(L), alter = keyAlter(s, keyFifths(pos));
    if (ref == null) {
      const c = clefAt(pos.p, pos.m, +pos.key.split('|')[0]);
      ref = (c.sign === 'F' ? 50 : c.sign === 'C' ? (c.line === 4 ? 57 : 60) : c.sign === 'TAB' ? 59 : 71) + 12 * c.oct;
    }
    let best = null;
    for (let o = 0; o <= 9; o++) {
      const p = { step: s, alter, octave: o }, mm = midiOf(p);
      if (above && mm <= ref) continue;
      if (!best || Math.abs(mm - ref) < Math.abs(midiOf(best) - ref)) best = p;
    }
    return best;
  }
  function refMidi(pos) { // the last note before a place, in its voice
    for (let q = step(pos, -1), i = 0; q && i < 64; q = step(q, -1), i++) { const m = midiAt(q); if (m != null) return m; }
    return null;
  }
  // what ↑ ↓, chord notes and ties work on: the note selected, or in note input the one just written
  const target = () => (inputOn && last ? last : sel);
  const playPitch = (pos, p) => { if (p) Sound.note(midiOf(p) + transposeOf(pos.p), { dur: 0.35, vel: 0.45 }); };
  // note input: write at the caret and move on
  function input(pitches, d = dur) {
    edit(() => {
      const pos = writable(sel);
      const w = writeAt(pos, d, pitches);
      last = pitches ? placeOf(w[0]) : null;
      sel = writable(after(w[w.length - 1]));
      if (!eventAt(sel)) sel = step({ ...sel, at: sel.at - EPS }, 1) || sel;
      return w;
    });
    if (pitches) playPitch(sel, pitches[0]);
  }

  function letter(L, shift) {
    if (!sel) return hint(t('Click a note or a rest first.'));
    if (shift) return addToChord(L);
    if (inputOn) return input([nearestPitch(L, sel, last ? midiAt(last) : refMidi(sel))]);
    const ev = eventAt(sel);
    if (!ev) return;
    const n = isRest(ev) ? ev.els[0] : noteAt(sel);
    const pitch = nearestPitch(L, sel, isRest(ev) ? refMidi(sel) : midiOf(pitchOf(n)));
    edit(() => {
      if (isRest(ev) && kid(n, 'rest').getAttribute('measure') === 'yes') setValue(n, ev.len, valueOf(ev.len), sel.p);
      setPitch(n, pitch);
      untie(n);
      touch(sel.p, sel.m);
    });
    playPitch(sel, pitch);
  }
  function addToChord(L, interval) {
    const pos = target();
    const ev = eventAt(pos);
    if (!ev || isRest(ev)) return hint(t('Chord notes go on a note, not on a rest.'));
    const base = ev.els[Math.min(pos.idx || 0, ev.els.length - 1)], bp = pitchOf(base);
    let pitch;
    if (interval) { const s = bp.step + interval - 1, st = ((s % 7) + 7) % 7; pitch = { step: st, alter: keyAlter(st, keyFifths(pos)), octave: bp.octave + Math.floor(s / 7) }; }
    else pitch = nearestPitch(L, pos, midiOf(bp), true);
    if (ev.els.some(n => { const q = pitchOf(n); return q && midiOf(q) === midiOf(pitch); })) return;
    edit(() => {
      const n = base.cloneNode(true);
      untie(n);
      for (const x of [...kids(n, 'lyric'), ...kids(n, 'beam'), ...kids(n, 'notations'), ...kids(n, 'stem')]) x.remove();
      if (!kid(n, 'chord')) place(n, make('chord'), NOTE_ORDER);
      setPitch(n, pitch);
      ev.els[ev.els.length - 1].after(n);
      if (inputOn && last) last = { ...last, idx: ev.els.length }; else sel = { ...sel, idx: ev.els.length };
      touch(pos.p, pos.m);
    });
    playPitch(pos, pitch);
  }
  function value(type) {
    if (inputOn) { dur = { type, dots: 0 }; drawBar(); return; }
    setLen({ type, dots: 0 });
  }
  function dot() {
    if (inputOn) { dur = { ...dur, dots: dur.dots ? 0 : 1 }; drawBar(); return; }
    const ev = eventAt(sel);
    if (!ev) return;
    const v = valueOf(ev.len) || { type: 'quarter', dots: 0 };
    setLen({ type: v.type, dots: v.dots ? 0 : 1 });
  }
  function setLen(d) {
    const ev = eventAt(sel);
    if (!ev) return hint(t('Click a note or a rest first.'));
    const pitches = isRest(ev) ? null : ev.els.map(pitchOf).filter(Boolean);
    const keep = ev.els.map(n => n.cloneNode(true));
    edit(() => {
      const w = writeAt({ ...sel }, d, pitches);
      // what the notes carried (lyrics, articulations, a tie from before) stays on the start of the new value
      w[0].els.forEach((n, i) => {
        const old = keep[i];
        if (!old) return;
        for (const x of [...kids(old, 'lyric')]) n.append(x);
        const no = kid(old, 'notations');
        if (no) { for (const x of kids(no, 'tied')) if (x.getAttribute('type') === 'start') x.remove(); if (no.children.length) place(n, no, NOTE_ORDER); }
        for (const x of kids(old, 'tie')) if (x.getAttribute('type') === 'stop') setTie(n, 'stop');
      });
    });
  }
  function rest() {
    if (inputOn) return input(null);
    const ev = eventAt(sel);
    if (!ev || isRest(ev)) return;
    edit(() => { ev.els.slice(1).forEach(n => n.remove()); toRest(ev.els[0]); sel = { ...sel, idx: 0 }; touch(sel.p, sel.m); });
  }
  function del() {
    const ev = eventAt(sel);
    if (!ev || isRest(ev)) return;
    if (ev.els.length > 1) {
      const i = Math.min(sel.idx || 0, ev.els.length - 1), n = ev.els[i];
      edit(() => {
        if (i === 0) { const nx = ev.els[1]; for (const x of kids(nx, 'chord')) x.remove(); for (const x of [...kids(n, 'lyric'), ...kids(n, 'notations')]) if (!kid(nx, x.nodeName)) place(nx, x, NOTE_ORDER); }
        n.remove();
        sel = { ...sel, idx: 0 };
        touch(sel.p, sel.m);
      });
      return;
    }
    rest();
  }
  function move(amount, how) { // how: 'semi' | 'octave' | 'step'
    const pos = target();
    const n = noteAt(pos);
    if (!n) return;
    const pi = pitchOf(n);
    let np;
    if (how === 'octave') np = { ...pi, octave: pi.octave + amount };
    else if (how === 'step') { const s = pi.step + amount, st = ((s % 7) + 7) % 7; np = { step: st, alter: keyAlter(st, keyFifths(pos)), octave: pi.octave + Math.floor(s / 7) }; }
    else np = spell(midiOf(pi) + amount, keyFifths(pos), amount);
    if (midiOf(np) < 12 || midiOf(np) > 120) return;
    edit(() => { setPitch(n, np); untie(n); touch(pos.p, pos.m); });
    playPitch(pos, np);
  }
  function tie() {
    const pos = target();
    const ev = eventAt(pos);
    if (!ev || isRest(ev)) return hint(t('Click a note first.'));
    const pitches = ev.els.map(pitchOf).filter(Boolean);
    if (inputOn) {
      edit(() => {
        const at = writable(sel);
        const w = writeAt(at, dur, pitches);
        const lev = eventAt(pos);
        if (lev) tieEvents(lev.els, w[0].els);
        last = placeOf(w[0]);
        sel = writable(after(w[w.length - 1]));
        if (!eventAt(sel)) sel = step({ ...sel, at: sel.at - EPS }, 1) || sel;
      });
      return;
    }
    const nx = step(pos, 1), nev = nx && eventAt(nx);
    const tied = ev.els.some(n => kids(n, 'tie').some(x => x.getAttribute('type') === 'start'));
    edit(() => {
      if (tied) { dropTies(ev.els, 'start'); if (nev) dropTies(nev.els, 'stop'); return; }
      if (!nev || isRest(nev) || !nev.els.some(n => pitchOf(n) && pitches.some(p => midiOf(p) === midiOf(pitchOf(n))))) { hint(t('The next note has another pitch: there is nothing to tie to.')); return false; }
      tieEvents(ev.els, nev.els);
    });
  }
  function slur() {
    const ev = eventAt(sel);
    if (!ev || isRest(ev)) return hint(t('Click a note first.'));
    const n = ev.els[0];
    const has = n.querySelector(':scope > notations > slur[type="start"]');
    let nx = step(sel, 1), nev = nx && eventAt(nx);
    while (nev && isRest(nev)) { nx = step(nx, 1); nev = nx && eventAt(nx); }
    edit(() => {
      if (has) {
        const num = has.getAttribute('number') || '1';
        has.remove();
        for (let q = step(sel, 1), i = 0; q && i < 200; q = step(q, 1), i++) {
          const e = eventAt(q);
          const s = e && [...e.els[0].querySelectorAll(':scope > notations > slur[type="stop"]')].find(x => (x.getAttribute('number') || '1') === num);
          if (s) { s.remove(); break; }
        }
        return;
      }
      if (!nev) return false;
      const s1 = make('slur'); s1.setAttribute('type', 'start'); s1.setAttribute('number', '1');
      const s2 = make('slur'); s2.setAttribute('type', 'stop'); s2.setAttribute('number', '1');
      ensureIn(n, 'notations', NOTE_ORDER).append(s1);
      ensureIn(nev.els[0], 'notations', NOTE_ORDER).append(s2);
    });
  }
  function articulation(name) {
    const n = noteAt(sel) && eventAt(sel).els[0];
    if (!n) return hint(t('Click a note first.'));
    edit(() => {
      const no = ensureIn(n, 'notations', NOTE_ORDER);
      if (name === 'fermata') { const f = kid(no, 'fermata'); if (f) f.remove(); else add(no, 'fermata').setAttribute('type', 'upright'); }
      else { const ar = kid(no, 'articulations') || add(no, 'articulations'); const x = kid(ar, name); if (x) x.remove(); else add(ar, name); if (!ar.children.length) ar.remove(); }
      if (!no.children.length) no.remove();
    });
  }
  // something placed at a moment of a bar (dynamics, tempo, chord symbols) replaces its kind at that moment
  function putAt(pos, elNew, same) {
    const mEl = measures(pos.p)[pos.m], B = readBar(mEl), at = Math.round(pos.at * 4 * divAt(pos.p, pos.m));
    B.head = B.head.filter(e => !(at === 0 && same(e)));
    B.others = B.others.filter(o => !(o.at === at && same(o.el)));
    if (elNew) { if (at === 0) B.head.push(elNew); else B.others.push({ el: elNew, at }); }
    writeBar(mEl, B);
  }
  function dynamic(mark) {
    if (!sel) return hint(t('Click a note or a rest first.'));
    const staff = sel.key.split('|')[0];
    const isDyn = e => e.nodeName === 'direction' && !!e.querySelector('dynamics') && (txt(kid(e, 'staff')) || '1') === staff;
    edit(() => {
      let d = null;
      if (mark) {
        d = make('direction'); d.setAttribute('placement', 'below');
        add(add(add(d, 'direction-type'), 'dynamics'), mark);
        if (stavesOf(sel.p) > 1) add(d, 'staff', staff);
      }
      putAt(sel, d, isDyn);
    });
  }
  function tempoAt(pos, bpm) {
    const isTempo = e => e.nodeName === 'direction' && !!(e.querySelector('metronome') || e.querySelector('sound[tempo]'));
    edit(() => {
      const d = make('direction'); d.setAttribute('placement', 'above');
      const mt = add(add(d, 'direction-type'), 'metronome');
      add(mt, 'beat-unit', 'quarter'); add(mt, 'per-minute', bpm);
      add(d, 'sound').setAttribute('tempo', String(bpm));
      putAt({ p: 0, m: pos.m, at: pos.p === 0 ? pos.at : 0 }, d, isTempo);
    });
  }
  // chord symbols: C, F#m7, Bb/D, Hm, Fis7 (as the chord book reads them)
  const KIND = { maj: ['major', ''], m: ['minor', 'm'], dim: ['diminished', 'dim'], aug: ['augmented', 'aug'], sus2: ['suspended-second', 'sus2'], sus4: ['suspended-fourth', 'sus4'], 5: ['power', '5'], 6: ['major-sixth', '6'], m6: ['minor-sixth', 'm6'], 7: ['dominant', '7'], maj7: ['major-seventh', 'maj7'], m7: ['minor-seventh', 'm7'], m7b5: ['half-diminished', 'm7b5'], dim7: ['diminished-seventh', 'dim7'], mmaj7: ['major-minor', 'm(maj7)'], '7sus4': ['suspended-fourth', '7sus4', 7], add9: ['major', 'add9', 9], madd9: ['minor', 'm(add9)', 9], 9: ['dominant-ninth', '9'], maj9: ['major-ninth', 'maj9'], m9: ['minor-ninth', 'm9'] };
  function harmonyEl(text) {
    const c = ChordBook.parse(text, { german: german() });
    if (!c) return null;
    const [kind, sym, degree] = KIND[c.type] || ['major', ''];
    const hm = make('harmony'), r = add(hm, 'root');
    add(r, 'root-step', STEPS[c.root.step]); if (c.root.alter) add(r, 'root-alter', c.root.alter);
    add(hm, 'kind', kind).setAttribute('text', sym);
    if (c.bass) { const b = add(hm, 'bass'); add(b, 'bass-step', STEPS[c.bass.step]); if (c.bass.alter) add(b, 'bass-alter', c.bass.alter); }
    if (degree) { const dg = add(hm, 'degree'); add(dg, 'degree-value', degree); add(dg, 'degree-alter', 0); add(dg, 'degree-type', 'add'); }
    return hm;
  }
  function harmonyText(hm) {
    const r = kid(hm, 'root'), k = kid(hm, 'kind'), b = kid(hm, 'bass');
    const nm = (s, a) => letterName(STEPS.indexOf(s)) + (a > 0 ? '#' : a < 0 ? 'b' : '');
    let s = r ? nm(txt(kid(r, 'root-step')), +txt(kid(r, 'root-alter')) || 0) : '';
    const kt = k && k.getAttribute('text');
    s += kt != null ? kt : (Object.values(KIND).find(x => x[0] === txt(k)) || ['', ''])[1];
    if (b) s += '/' + nm(txt(kid(b, 'bass-step')), +txt(kid(b, 'bass-alter')) || 0);
    return s;
  }
  function chordSymbol(text) {
    if (!sel) return false;
    const hm = text.trim() ? harmonyEl(text) : null;
    if (text.trim() && !hm) { hint(t('“{s}” is not a chord symbol I know.', { s: text.trim() })); return false; }
    edit(() => putAt(sel, hm, e => e.nodeName === 'harmony'));
    return true;
  }
  function lyric(text) {
    const n = noteAt(sel) && eventAt(sel).els[0];
    if (!n) return false;
    edit(() => {
      for (const l of kids(n, 'lyric')) if ((l.getAttribute('number') || '1') === '1') l.remove();
      const w = text.trim();
      if (!w) return;
      const hyph = w.endsWith('-');
      let prev = step(sel, -1);
      while (prev && !noteAt(prev) && eventAt(prev)) prev = step(prev, -1);
      const pn = prev && noteAt(prev) && eventAt(prev).els[0];
      const pl = pn && kids(pn, 'lyric').find(l => (l.getAttribute('number') || '1') === '1');
      const cont = pl && ['begin', 'middle'].includes(txt(kid(pl, 'syllabic')));
      const ly = make('lyric'); ly.setAttribute('number', '1');
      add(ly, 'syllabic', cont ? (hyph ? 'middle' : 'end') : (hyph ? 'begin' : 'single'));
      add(ly, 'text', hyph ? w.slice(0, -1) : w);
      place(n, ly, NOTE_ORDER);
    });
    return true;
  }

  // ---------- bars ----------
  function wholeRestBar(p, len, number) {
    const mEl = make('measure');
    mEl.setAttribute('number', String(number));
    for (let s = 1; s <= stavesOf(p); s++) {
      if (s > 1) add(mEl, 'backup').append(make('duration', Math.round(len * 4 * divAt(p, 0))));
      mEl.append(noteEl({ len, voice: String(s === 1 ? 1 : 4 * (s - 1) + 1), staff: s, whole: true }, p));
    }
    return mEl;
  }
  function renumber() {
    for (let p = 0; p < nParts(); p++) {
      const ms = measures(p);
      const pick = ms[0] && ms[0].getAttribute('implicit') === 'yes' ? 1 : 0;
      ms.forEach((mEl, i) => { if (!(i === 0 && pick)) mEl.setAttribute('number', String(i + 1 - pick)); });
    }
  }
  function appendBars(n) {
    for (let p = 0; p < nParts(); p++) {
      const ms = measures(p), lastBar = ms[ms.length - 1];
      const final = kids(lastBar, 'barline').find(b => b.getAttribute('location') !== 'left' && txt(kid(b, 'bar-style')) === 'light-heavy' && !kid(b, 'repeat'));
      let prev = lastBar;
      for (let i = 0; i < n; i++) { const b = wholeRestBar(p, timeAt(p, ms.length - 1).len, ms.length + i + 1); prev.after(b); prev = b; }
      if (final) prev.append(final);
    }
    renumber();
  }
  function insertBar(m) {
    for (let p = 0; p < nParts(); p++) {
      const mEl = measures(p)[m];
      const b = wholeRestBar(p, timeAt(p, m).len, m + 1);
      if (m === 0) { // what starts the score (divisions, key, time, clefs) moves to the new first bar
        const B = readBar(mEl), attrs = B.head.filter(e => e.nodeName === 'attributes');
        if (attrs.length) { b.prepend(...attrs); B.head = B.head.filter(e => e.nodeName !== 'attributes'); writeBar(mEl, B); }
      }
      mEl.before(b);
    }
    renumber();
  }
  function deleteBar(m) {
    if (nBars() <= 1) return false;
    for (let p = 0; p < nParts(); p++) {
      const ms = measures(p), mEl = ms[m], next = ms[m + 1];
      // what the bar set (divisions, key, time, clef) still holds after it
      const attrs = kids(mEl, 'attributes');
      if (attrs.length && next) {
        const na = kids(next, 'attributes')[0] || next.insertBefore(make('attributes'), next.firstChild);
        for (const a of attrs) for (const c of [...a.children]) {
          if (!kids(na, c.nodeName).some(x => (x.getAttribute('number') || '1') === (c.getAttribute('number') || '1'))) place(na, c, ATTR_ORDER);
        }
      }
      if (!next && ms[m - 1]) { const fin = kids(mEl, 'barline').find(b => b.getAttribute('location') !== 'left'); if (fin) ms[m - 1].append(fin); }
      mEl.remove();
    }
    renumber();
  }
  // the attributes at the start of a bar, made if need be
  function attrsOf(mEl) {
    const a = readBar(mEl).head.find(e => e.nodeName === 'attributes');
    if (a) return a;
    const n = make('attributes');
    const lead = [...mEl.children].filter(c => c.nodeName === 'print');
    if (lead.length) lead[lead.length - 1].after(n); else mEl.prepend(n);
    return n;
  }
  function setKey(m, fifths) {
    for (let p = 0; p < nParts(); p++) {
      let f = fifths;
      const tr = attrAt(p, 0, a => kid(a, 'transpose'));
      if (tr) { let k = ((((+txt(kid(tr, 'chromatic')) || 0) * 7) % 12) + 12) % 12; if (k > 6) k -= 12; f = fifths - k; if (f > 7) f -= 12; if (f < -7) f += 12; }
      const a = attrsOf(measures(p)[m]);
      for (const k of kids(a, 'key')) k.remove();
      if (m === 0 || fifthsAt(p, m - 1) !== f) { const k = place(a, make('key'), ATTR_ORDER); add(k, 'fifths', f); add(k, 'mode', 'major'); }
      if (!a.children.length) a.remove();
      touch(p, m);
    }
  }
  // a new time signature: the bars it covers are cut or filled with rests to fit
  function setTime(m, beats, type) {
    for (let p = 0; p < nParts(); p++) {
      const a = attrsOf(measures(p)[m]);
      for (const k of kids(a, 'time')) k.remove();
      const was = m > 0 ? timeAt(p, m - 1) : null;
      if (!was || was.beats !== beats || was.type !== type) { const ti = place(a, make('time'), ATTR_ORDER); add(ti, 'beats', beats); add(ti, 'beat-type', type); }
      if (!a.children.length) a.remove();
      fitDivisions(p, 1 / type);
      for (let i = m; i < nBars(); i++) {
        if (i > m && kids(measures(p)[i], 'attributes').some(x => kid(x, 'time'))) break;
        fitBar(p, i);
      }
    }
  }
  function fitBar(p, m) {
    const mEl = measures(p)[m];
    if (mEl.getAttribute('implicit') === 'yes') return;
    const B = readBar(mEl), unit = 4 * divAt(p, m), len = Math.round(timeAt(p, m).len * unit);
    for (const [key, evs] of B.voices) {
      const [staff, voice] = key.split('|');
      const r = evs.length === 1 && kid(evs[0].els[0], 'rest');
      if (r && r.getAttribute('measure') === 'yes') { evs[0].dur = len; kid(evs[0].els[0], 'duration').textContent = String(len); continue; }
      const keep = evs.filter(e => e.at + e.dur <= len);
      const cut = evs.find(e => e.at < len && e.at + e.dur > len);
      const end = cut ? cut.at : keep.reduce((x, e) => Math.max(x, e.at + e.dur), 0);
      const fill = restsFor(end / unit, (len - end) / unit).map(r => ({ at: Math.round(r.at * unit), dur: Math.round(lenOf(r.d) * unit), els: [noteEl({ len: lenOf(r.d), d: r.d, voice, staff: +staff }, p)], graces: [] }));
      B.voices.set(key, [...keep, ...fill]);
    }
    writeBar(mEl, B);
    touch(p, m);
  }
  const CLEFS = { treble: ['G', 2, 0], bass: ['F', 4, 0], alto: ['C', 3, 0], tenor: ['C', 4, 0], 'treble-8': ['G', 2, -1], 'bass-8': ['F', 4, -1] };
  function setClef(p, m, staff, name) {
    const [sign, line, oct] = CLEFS[name];
    const a = attrsOf(measures(p)[m]);
    for (const c of kids(a, 'clef')) if ((+c.getAttribute('number') || 1) === staff) c.remove();
    const c = place(a, make('clef'), ATTR_ORDER);
    if (stavesOf(p) > 1) c.setAttribute('number', String(staff));
    add(c, 'sign', sign); add(c, 'line', line); if (oct) add(c, 'clef-octave-change', oct);
  }

  // ---------- tab ----------
  // strings and frets for notes sounding together (MIDI): from the lowest, the lowest free string with a low fret
  function frets(midis, tuning, keep) {
    const used = new Set(), res = [];
    const order = midis.map((_, i) => i).sort((a, b) => midis[a] - midis[b]);
    for (const i of order) {
      const m = midis[i], k = keep && keep.get(m);
      if (k && !used.has(k) && m - tuning[k - 1] >= 0 && m - tuning[k - 1] <= 24) { used.add(k); res[i] = { string: k, fret: m - tuning[k - 1] }; continue; }
      let best = null;
      for (let s = tuning.length; s >= 1; s--) {
        const f = m - tuning[s - 1];
        if (used.has(s) || f < 0 || f > 24) continue;
        const cost = f <= 4 ? f : 10 + f;
        if (!best || cost < best.cost) best = { string: s, fret: f, cost };
      }
      if (best) { used.add(best.string); res[i] = best; }
    }
    return res;
  }
  function setTech(n, s, f) {
    const no = ensureIn(n, 'notations', NOTE_ORDER);
    const tech = kid(no, 'technical') || add(no, 'technical');
    for (const x of [...kids(tech, 'string'), ...kids(tech, 'fret')]) x.remove();
    add(tech, 'string', s); add(tech, 'fret', f);
  }
  const techOf = n => ({ s: +txt(n.querySelector('notations > technical > string')), f: +txt(n.querySelector('notations > technical > fret')) });
  // a bar's tab staff written again from its notes, voice by voice (strings chosen before are kept where they still fit)
  function syncTab(p, m) {
    const tp = tabPair(p), mEl = measures(p)[m], B = readBar(mEl);
    const byVoice = staff => [...B.voices.keys()].filter(k => +k.split('|')[0] === staff).sort((a, b) => +a.split('|')[1] - +b.split('|')[1]);
    const srcKeys = byVoice(tp.ss), tabKeys = byVoice(tp.ts);
    const tuning = tuningOf(p, tp.ts), tr = transposeOf(p), unit = 4 * divAt(p, m);
    let spare = Math.max(4, ...[...partEl(p).querySelectorAll('note > voice')].map(v => +v.textContent || 0));
    srcKeys.forEach((srcKey, vi) => {
      const tabKey = tabKeys[vi] || tp.ts + '|' + ++spare;
      const tabVoice = tabKey.split('|')[1];
      const keepAt = new Map();
      for (const ev of B.voices.get(tabKey) || []) {
        const mp = new Map();
        for (const n of ev.els) { const pi = pitchOf(n), s = techOf(n).s; if (pi && s) mp.set(midiOf(pi) + tr, s); }
        keepAt.set(ev.at, mp);
      }
      B.voices.set(tabKey, (B.voices.get(srcKey) || []).map(ev => {
        const els = ev.els.map(n => {
          const c = n.cloneNode(true);
          for (const x of [...kids(c, 'stem'), ...kids(c, 'lyric'), ...kids(c, 'beam'), ...kids(c, 'accidental')]) x.remove();
          const no = kid(c, 'notations');
          if (no) { for (const x of [...no.children]) if (x.nodeName !== 'tied') x.remove(); if (!no.children.length) no.remove(); }
          ensureIn(c, 'voice', NOTE_ORDER).textContent = tabVoice;
          ensureIn(c, 'staff', NOTE_ORDER).textContent = String(tp.ts);
          return c;
        });
        const sounding = els.map(n => { const pi = pitchOf(n); return pi ? midiOf(pi) + tr : null; });
        const fr = frets(sounding.map(x => x ?? 0), tuning, keepAt.get(ev.at));
        const kept = els.filter((n, i) => { if (sounding[i] == null) return true; if (!fr[i]) return false; setTech(n, fr[i].string, fr[i].fret); return true; });
        if (kept.length) { for (const x of kids(kept[0], 'chord')) x.remove(); kept.slice(1).forEach(n => { if (!kid(n, 'chord')) place(n, make('chord'), NOTE_ORDER); }); }
        return { at: ev.at, dur: ev.dur, els: kept.length ? kept : [noteEl({ len: ev.dur / unit, d: valueOf(ev.dur / unit), voice: tabVoice, staff: tp.ts }, p)], graces: [] };
      }));
    });
    // tab voices with no notes voice left to follow
    tabKeys.slice(srcKeys.length).forEach(k => B.voices.delete(k));
    writeBar(mEl, B);
  }
  // a part written only as tab: frets that no longer match their notes are worked out again
  function refret(p, m) {
    const ts = tabStaff(p), B = readBar(measures(p)[m]), tuning = tuningOf(p, ts), tr = transposeOf(p);
    for (const [key, evs] of B.voices) {
      if (+key.split('|')[0] !== ts) continue;
      for (const ev of evs) {
        const ns = ev.els.filter(n => pitchOf(n));
        if (ns.every(n => { const { s, f } = techOf(n); return s && tuning[s - 1] + f === midiOf(pitchOf(n)) + tr; })) continue;
        const keep = new Map();
        for (const n of ns) { const { s } = techOf(n); if (s) keep.set(midiOf(pitchOf(n)) + tr, s); }
        const fr = frets(ns.map(n => midiOf(pitchOf(n)) + tr), tuning, keep);
        ns.forEach((n, i) => { if (fr[i]) setTech(n, fr[i].string, fr[i].fret); });
      }
    }
  }

  // ---------- parts ----------
  const PRESETS = () => [
    { id: 'piano', name: t('Piano'), program: 1, staves: [['G', 2], ['F', 4]] },
    { id: 'guitar', name: t('Guitar'), program: 25, staves: [['G', 2, -1]], octave: -1 },
    { id: 'guitar-tab', name: t('Guitar'), label: t('Guitar with tab'), program: 25, staves: [['G', 2, -1], ['TAB', 5]], octave: -1 },
    { id: 'bass', name: t('Bass guitar'), program: 34, staves: [['F', 4, -1]], octave: -1 },
    { id: 'voice', name: t('Voice'), program: 53, staves: [['G', 2]] },
    { id: 'flute', name: t('Flute'), program: 74, staves: [['G', 2]] },
    { id: 'violin', name: t('Violin'), program: 41, staves: [['G', 2]] },
    { id: 'cello', name: t('Cello'), program: 43, staves: [['F', 4]] },
  ];
  function scorePartEl(id, preset) {
    const sp = make('score-part'); sp.setAttribute('id', id);
    add(sp, 'part-name', preset.name);
    const si = add(sp, 'score-instrument'); si.setAttribute('id', id + '-I1'); add(si, 'instrument-name', preset.name);
    const mi = add(sp, 'midi-instrument'); mi.setAttribute('id', id + '-I1'); add(mi, 'midi-channel', 1); add(mi, 'midi-program', preset.program);
    return sp;
  }
  // a part's bars, with whole-bar rests: its clefs, and the key and time of the score (keyAt, timeAt: bar → value or null)
  function partBody(id, preset, bars, keyIn, timeIn, div = 4) {
    const part = make('part'); part.setAttribute('id', id);
    const st = preset.staves.length;
    let len = 1;
    for (let i = 0; i < bars; i++) {
      const mEl = add(part, 'measure'); mEl.setAttribute('number', String(i + 1));
      const k = keyIn(i), ti = timeIn(i);
      if (ti) len = ti[0] / ti[1];
      if (i === 0 || k != null || ti) {
        const a = add(mEl, 'attributes');
        if (i === 0) add(a, 'divisions', div);
        if (k != null) { const ke = add(a, 'key'); add(ke, 'fifths', k); add(ke, 'mode', 'major'); }
        if (ti) { const te = add(a, 'time'); add(te, 'beats', ti[0]); add(te, 'beat-type', ti[1]); }
        if (i === 0) {
          if (st > 1) add(a, 'staves', st);
          preset.staves.forEach(([sign, line, oct], s) => { const c = add(a, 'clef'); if (st > 1) c.setAttribute('number', String(s + 1)); add(c, 'sign', sign); add(c, 'line', line); if (oct) add(c, 'clef-octave-change', oct); });
          preset.staves.forEach(([sign], s) => {
            if (sign !== 'TAB') return;
            const d = add(a, 'staff-details'); d.setAttribute('number', String(s + 1)); add(d, 'staff-lines', 6);
            [['E', 2], ['A', 2], ['D', 3], ['G', 3], ['B', 3], ['E', 4]].forEach(([stp, o], j) => { const tu = add(d, 'staff-tuning'); tu.setAttribute('line', String(j + 1)); add(tu, 'tuning-step', stp); add(tu, 'tuning-octave', o); });
          });
          if (preset.octave) { const tr = add(a, 'transpose'); add(tr, 'diatonic', 0); add(tr, 'chromatic', 0); add(tr, 'octave-change', preset.octave); }
        }
      }
      for (let s = 1; s <= st; s++) {
        if (s > 1) add(add(mEl, 'backup'), 'duration', Math.round(len * 4 * div));
        const n = add(mEl, 'note'); add(n, 'rest').setAttribute('measure', 'yes'); add(n, 'duration', Math.round(len * 4 * div)); add(n, 'voice', s === 1 ? 1 : 4 * (s - 1) + 1); if (st > 1) add(n, 'staff', s);
      }
    }
    return part;
  }
  function addPart(presetId) {
    const preset = PRESETS().find(x => x.id === presetId);
    const ids = new Set(scoreParts(doc()).map(s => s.getAttribute('id')));
    let i = ids.size + 1;
    while (ids.has('P' + i)) i++;
    const id = 'P' + i;
    const found = (bar, name) => kids(measures(0)[bar], 'attributes').map(x => kid(x, name)).filter(Boolean).pop();
    const keyIn = b => { const k = found(b, 'key'); return k ? +txt(kid(k, 'fifths')) : b === 0 ? 0 : null; };
    const timeIn = b => { const ti = found(b, 'time'); return ti ? [+txt(kid(ti, 'beats')) || 4, +txt(kid(ti, 'beat-type')) || 4] : b === 0 ? [4, 4] : null; };
    const part = partBody(id, preset, nBars(), keyIn, timeIn);
    if (measures(0)[0].getAttribute('implicit') === 'yes') { // a pickup bar is as short in the new part
      const m0 = kids(part, 'measure')[0], len = barLen(0, 0);
      m0.setAttribute('implicit', 'yes'); m0.setAttribute('number', '0');
      for (const d of m0.querySelectorAll('note > duration, backup > duration')) d.textContent = String(Math.round(len * 16));
    }
    doc().querySelector('part-list').append(scorePartEl(id, preset));
    partEls(doc()).pop().after(part);
    renumber();
  }
  function removePart(i) {
    if (nParts() <= 1) return false;
    const sp = scoreParts(doc())[i];
    partEl(i).remove(); sp.remove();
    ctx.settings.parts.splice(i, 1);
  }
  function movePart(i, d) {
    const j = i + d, sps = scoreParts(doc());
    if (j < 0 || j >= sps.length) return false;
    const a = partEl(i), b = partEl(j);
    if (d < 0) { sps[j].before(sps[i]); b.before(a); } else { sps[j].after(sps[i]); b.after(a); }
    const ps = ctx.settings.parts;
    [ps[i], ps[j]] = [ps[j], ps[i]];
  }

  // ---------- a new score ----------
  const KEYS = () => Array.from({ length: 15 }, (_, i) => i - 7).map(f => [f, `${keyName(f)} ${t('major')} · ${keyName(f + 3)} ${t('minor')}`]);
  function buildScore({ title, composer, presets, fifths, beats, type, bpm, bars }) {
    const d = document.implementation.createDocument(null, 'score-partwise', null);
    const was = ctx;
    ctx = { doc: d }; // the helpers write into this document
    try {
      const root = d.documentElement; root.setAttribute('version', '4.0');
      add(add(root, 'work'), 'work-title', title || t('Untitled'));
      const idf = add(root, 'identification');
      if (composer) add(idf, 'creator', composer).setAttribute('type', 'composer');
      add(add(idf, 'encoding'), 'software', 'Music Academy');
      const pl = add(root, 'part-list');
      presets.forEach((pid, i) => {
        const pr = PRESETS().find(x => x.id === pid), id = 'P' + (i + 1);
        pl.append(scorePartEl(id, pr));
        root.append(partBody(id, pr, bars, b => (b === 0 ? fifths : null), b => (b === 0 ? [beats, type] : null)));
      });
      const m0 = kids(kid(root, 'part'), 'measure')[0];
      const dir = make('direction'); dir.setAttribute('placement', 'above');
      const mt = add(add(dir, 'direction-type'), 'metronome'); add(mt, 'beat-unit', 'quarter'); add(mt, 'per-minute', bpm);
      add(dir, 'sound').setAttribute('tempo', String(bpm));
      kid(m0, 'attributes').after(dir);
      for (const part of kids(root, 'part')) { const ms = kids(part, 'measure'); const b = add(ms[ms.length - 1], 'barline'); b.setAttribute('location', 'right'); add(b, 'bar-style', 'light-heavy'); }
      return d;
    } finally { ctx = was; }
  }
  function newScoreDialog(done) {
    const ti = h('input', { type: 'text', class: 'text', placeholder: t('Untitled') });
    const co = h('input', { type: 'text', class: 'text', placeholder: t('Composer') });
    const mine = UI.store.get('instrument', 'piano');
    const picks = PRESETS().map(pr => h('label', { class: 'tgl' }, h('input', { type: 'checkbox', value: pr.id, checked: pr.id === mine }), pr.label || pr.name));
    const key = h('select', { class: 'st-sound' }, KEYS().map(([f, n]) => h('option', { value: f, selected: f === 0 }, n)));
    const time = h('select', { class: 'st-sound' }, ['4/4', '3/4', '2/4', '6/8', '2/2', '5/4', '7/8', '12/8'].map(x => h('option', { value: x }, x)));
    const bpm = h('input', { type: 'number', class: 'st-num', min: 20, max: 300, value: 100 });
    const bars = h('input', { type: 'number', class: 'st-num', min: 1, max: 400, value: 16 });
    sheet(t('New score'), [field(t('Title'), ti), field(t('Composer'), co), field(t('Instruments'), h('div', { class: 'st-picks' }, picks)),
      h('div', { class: 'row left st-new-row' }, field(t('Key'), key), field(t('Time'), time), field(t('Tempo'), bpm), field(t('Bars'), bars))],
    () => {
      const presets = picks.map(l => l.querySelector('input')).filter(i => i.checked).map(i => i.value);
      if (!presets.length) { alert(t('Pick at least one instrument.')); return false; }
      const [beats, type] = time.value.split('/').map(Number);
      done(buildScore({ title: ti.value.trim(), composer: co.value.trim(), presets, fifths: +key.value, beats, type, bpm: Math.max(20, Math.min(300, +bpm.value || 100)), bars: Math.max(1, Math.min(400, Math.round(+bars.value) || 16)) }));
    }, t('Create'));
  }

  // ---------- the drawing: what is where, and the selection ----------
  function rendered() {
    if (!ctx || !ctx.osmd || !ctx.osmd.GraphicSheet) return;
    index = [];
    const insts = ctx.osmd.Sheet.Instruments;
    for (const row of ctx.osmd.GraphicSheet.MeasureList) for (const gm of row || []) {
      if (!gm) continue;
      for (const se of gm.staffEntries) for (const gve of se.graphicalVoiceEntries) for (const gn of gve.notes) {
        const n = gn.sourceNote;
        if (!n || n.IsGraceNote || (n.ParentVoiceEntry && n.ParentVoiceEntry.IsGrace)) continue;
        const staff = n.ParentStaffEntry.ParentStaff, inst = staff.ParentInstrument;
        let head = null;
        try { const hs = gn.getNoteheadSVGs && gn.getNoteheadSVGs(); if (hs && hs.length) head = hs[Math.min(hs.length - 1, (gn.vfnote && gn.vfnote[1]) || 0)]; } catch (e) { head = null; }
        if (!head) try { head = gn.getSVGGElement(); } catch (e) { head = null; }
        if (!head) continue;
        index.push({ p: insts.indexOf(inst), staff: inst.Staves.indexOf(staff) + 1, voice: String(n.ParentVoiceEntry.ParentVoice.VoiceId), m: n.SourceMeasure.measureListIndex, at: n.ParentVoiceEntry.Timestamp.RealValue, midi: n.isRest() ? null : n.Pitch.getHalfTone() + 12, head });
      }
    }
    if (sel && !eventAt(sel)) sel = null;
    if (last && !eventAt(last)) last = null;
    highlight();
    status();
  }
  function entriesFor(pos) {
    const ev = pos && eventAt(pos);
    if (!ev) return [];
    const [staff, voice] = pos.key.split('|');
    const here = index.filter(x => x.p === pos.p && x.m === pos.m && x.staff === +staff && x.voice === voice && Math.abs(x.at - pos.at) < EPS);
    if (isRest(ev) || here.length <= 1) return here;
    const pi = pitchOf(ev.els[Math.min(pos.idx || 0, ev.els.length - 1)]);
    const one = here.filter(x => pi && x.midi === midiOf(pi));
    return one.length ? one.slice(0, 1) : here;
  }
  function highlight() {
    if (!ctx) return;
    for (const x of ctx.wrap.querySelectorAll('.st-sel, .st-caret')) x.classList.remove('st-sel', 'st-caret');
    for (const x of entriesFor(sel)) x.head.classList.add(inputOn ? 'st-caret' : 'st-sel');
    if (inputOn) for (const x of entriesFor(last)) x.head.classList.add('st-sel');
  }
  function select(pos, scroll) {
    sel = pos;
    highlight();
    status();
    const e = scroll && entriesFor(sel)[0];
    if (e) { const r = e.head.getBoundingClientRect(); if (r.top < 160 || r.bottom > innerHeight - 40) scrollBy({ top: r.top - innerHeight / 3, behavior: 'smooth' }); }
  }
  function onClick(e) {
    if (!ctx || !index.length) return;
    let best = null, bd = Infinity;
    for (const x of index) {
      const r = x.head.getBoundingClientRect();
      const dx = Math.max(0, Math.abs(e.clientX - (r.left + r.right) / 2) - r.width / 2), dy = Math.max(0, Math.abs(e.clientY - (r.top + r.bottom) / 2) - r.height / 2);
      const d = dx * dx + 1.5 * dy * dy;
      if (d < bd) { bd = d; best = x; }
    }
    if (!best || bd > 50 * 50) return;
    let x = best;
    const tp = tabPair(x.p);
    if (tp && x.staff === tp.ts) { // the tab follows the notes: pick the note
      const cand = index.filter(y => y.p === x.p && y.m === x.m && y.staff === tp.ss && Math.abs(y.at - x.at) < EPS);
      x = cand.find(y => y.midi != null && y.midi === x.midi) || cand[0] || x;
    }
    const pos = { p: x.p, m: x.m, key: x.staff + '|' + x.voice, at: x.at, idx: 0 };
    const ev = eventAt(pos);
    if (!ev) return;
    if (x.midi != null) { const i = ev.els.findIndex(n => { const pi = pitchOf(n); return pi && midiOf(pi) === x.midi; }); if (i >= 0) pos.idx = i; }
    last = null;
    select(pos);
    const pi = noteAt(pos) && pitchOf(noteAt(pos));
    playPitch(pos, pi);
  }

  // ---------- keys ----------
  function onKey(e) {
    if (!ctx || e.defaultPrevented || (e.target.closest && e.target.closest('input, select, textarea, dialog'))) return;
    const ctrl = e.ctrlKey || e.metaKey, k = e.key, code = e.code || '';
    const go = f => { e.preventDefault(); f(); };
    if (ctrl && !e.altKey) {
      if (k === 'z' || k === 'Z') return go(() => doUndo(!e.shiftKey));
      if (k === 'y' || k === 'Y') return go(() => doUndo(false));
      if (k === 'ArrowUp') return go(() => move(1, 'octave'));
      if (k === 'ArrowDown') return go(() => move(-1, 'octave'));
      if (k === 'k' || k === 'K') return go(() => openInline('chord'));
      if (k === 'l' || k === 'L') return go(() => openInline('lyric'));
      return;
    }
    if (k === 'Escape') return go(() => (inputOn ? setInput(false) : select(null)));
    // letters by what the key types (any keyboard layout), digits by the key (Alt and Shift change what they type)
    const letterKey = e.key && e.key.length === 1 && /[a-z]/i.test(e.key) ? e.key.toUpperCase() : code.startsWith('Key') ? code[3] : null;
    if (letterKey === 'N' && !e.altKey) return go(() => setInput(!inputOn));
    if (letterKey && !e.altKey && ('ABCDEFG'.includes(letterKey) || (letterKey === 'H' && german()))) return go(() => letter(letterKey === 'H' ? 'B' : letterKey, e.shiftKey));
    if (letterKey === 'T') return go(tie);
    if (letterKey === 'S') return go(slur);
    const digit = code.startsWith('Digit') ? +code[5] : /^Numpad\d$/.test(code) ? +code[6] : null;
    if (digit != null) {
      if (e.altKey && digit >= 2) return go(() => addToChord(null, digit));
      if (digit === 0) return go(rest);
      if (KEY_TYPE[digit]) return go(() => value(KEY_TYPE[digit]));
    }
    if (k === '.' || code === 'Period' || code === 'NumpadDecimal') return go(dot);
    if (k === 'ArrowUp') return go(() => move(1, e.altKey ? 'step' : 'semi'));
    if (k === 'ArrowDown') return go(() => move(-1, e.altKey ? 'step' : 'semi'));
    if (k === 'ArrowRight' || k === 'ArrowLeft') return go(() => { if (!sel) return; const q = step(sel, k === 'ArrowRight' ? 1 : -1); if (q) { last = null; select(q, true); } });
    if (k === 'Delete' || k === 'Backspace') return go(del);
  }
  // MIDI (and the on-screen keys) in note input: notes played together make a chord
  let chordUntil = 0;
  Input.on(ev => {
    if (!ctx || !inputOn || ev.type !== 'on' || !sel) return;
    const now = performance.now(), written = ev.midi - transposeOf(sel.p), fifths = keyFifths(sel);
    if (last && now < chordUntil) {
      const lev = eventAt(last);
      if (lev && !isRest(lev) && !lev.els.some(n => midiOf(pitchOf(n)) === written)) {
        edit(() => {
          const n = lev.els[0].cloneNode(true);
          untie(n);
          for (const x of [...kids(n, 'lyric'), ...kids(n, 'notations'), ...kids(n, 'stem')]) x.remove();
          if (!kid(n, 'chord')) place(n, make('chord'), NOTE_ORDER);
          setPitch(n, spell(written, fifths));
          lev.els[lev.els.length - 1].after(n);
          touch(last.p, last.m);
        });
      }
      return;
    }
    chordUntil = now + 90;
    edit(() => {
      const pos = writable(sel);
      const w = writeAt(pos, dur, [spell(written, fifths)]);
      last = placeOf(w[0]);
      sel = writable(after(w[w.length - 1]));
      if (!eventAt(sel)) sel = step({ ...sel, at: sel.at - EPS }, 1) || sel;
    });
  });

  // ---------- the toolbar ----------
  const glyph = (name, x, y, sp) => `<path transform="translate(${x} ${y}) scale(${sp / 250} ${-sp / 250})" d="${GLYPHS[name].d}"/>`;
  function noteIcon(type) {
    const sp = 5.5, y = 21, head = type === 'whole' ? 'noteheadWhole' : type === 'half' ? 'noteheadHalf' : 'noteheadBlack';
    let s = glyph(head, 2, y, sp);
    if (type !== 'whole') {
      const x = 2 + GLYPHS[head].w * sp - 1.1, top = y - 3.4 * sp;
      s += `<rect x="${x}" y="${top}" width="1.1" height="${y - top - 1}"/>`;
      const flags = { eighth: 1, '16th': 2, '32nd': 3 }[type] || 0;
      if (flags === 1) s += glyph('flag8thUp', x, top, sp);
      if (flags >= 2) s += glyph('flag16thUp', x, top, sp);
      if (flags === 3) s += glyph('flag8thUp', x, top + 1.6 * sp, sp);
    }
    return `<svg viewBox="0 0 16 26" width="16" height="26" fill="currentColor" aria-hidden="true">${s}</svg>`;
  }
  const glyphIcon = (name, w) => `<svg viewBox="0 0 ${w} 26" width="${w}" height="26" fill="currentColor" aria-hidden="true">${glyph(name, 1, 15, 5.5)}</svg>`;
  const VALUE_NAMES = () => ({ whole: t('Whole note'), half: t('Half note'), quarter: t('Quarter note'), eighth: t('Eighth note'), '16th': t('16th note'), '32nd': t('32nd note'), '64th': t('64th note') });
  function drawBar() {
    if (!ctx) return;
    const tb = (label, title, onclick, cls = '') => h('button', { class: 'btn ghost st-tb ' + cls, title, 'aria-label': title, onclick: e => { e.currentTarget.blur(); onclick(); } }, label);
    const svgBtn = (svg, title, onclick, cls) => { const b = tb('', title, onclick, cls); b.innerHTML = svg; return b; };
    const menu = (label, opts, f) => h('select', { class: 'st-sound st-tsel', 'aria-label': label, onchange: e => { const v = e.target.value; e.target.value = ''; e.target.blur(); if (v) f(v); } },
      h('option', { value: '' }, label), opts.map(([v, n]) => h('option', { value: v }, n)));
    const names = VALUE_NAMES();
    const on = c => (c ? 'on' : '');
    ctx.bar.replaceChildren(
      h('div', { class: 'st-tools' },
        tb(UI.ilabel('check', t('Done')), t('Back to practising'), () => ctx.done(), 'st-done'),
        h('span', { class: 'st-tsep' }),
        tb(Icons.el('undo', 18), t('Undo (Ctrl+Z)'), () => doUndo(true)),
        tb(Icons.el('redo', 18), t('Redo (Ctrl+Y)'), () => doUndo(false)),
        h('span', { class: 'st-tsep' }),
        tb(UI.ilabel('edit', t('Note input')), t('Note input (N): type the notes, or play them'), () => setInput(!inputOn), on(inputOn)),
        ...[['whole', 7], ['half', 6], ['quarter', 5], ['eighth', 4], ['16th', 3], ['32nd', 2]].map(([type, n]) =>
          svgBtn(noteIcon(type), `${names[type]} (${n})`, () => value(type), on(inputOn && dur.type === type))),
        svgBtn(glyphIcon('augmentationDot', 8), t('Dot') + ' (.)', dot, on(inputOn && dur.dots)),
        svgBtn(glyphIcon('restQuarter', 10), t('Rest') + ' (0)', rest),
        h('span', { class: 'st-tsep' }),
        svgBtn(glyphIcon('accidentalSharp', 9), t('Up a semitone') + ' (↑)', () => move(1, 'semi')),
        svgBtn(glyphIcon('accidentalFlat', 9), t('Down a semitone') + ' (↓)', () => move(-1, 'semi')),
        tb('8va', t('Up an octave') + ' (Ctrl+↑)', () => move(1, 'octave')),
        tb('8vb', t('Down an octave') + ' (Ctrl+↓)', () => move(-1, 'octave')),
        tb(t('Tie'), t('Tie') + ' (T)', tie),
        tb(t('Slur'), t('Slur') + ' (S)', slur),
        tb(Icons.el('close', 16), t('Delete') + ' (Del)', del)),
      h('div', { class: 'st-tools' },
        ...[0, 1, 2, 3, 4, 5, 6].map(s => tb(letterName(s), letterName(s), () => letter(STEPS[s], false), 'st-letter')),
        menu(t('Add to the chord'), [[3, t('a third above')], [4, t('a fourth above')], [5, t('a fifth above')], [6, t('a sixth above')], [8, t('an octave above')]], v => addToChord(null, +v)),
        h('span', { class: 'st-tsep' }),
        tb(t('Chord symbol'), t('Chord symbol') + ' (Ctrl+K)', () => openInline('chord')),
        tb(t('Lyrics'), t('Lyrics') + ' (Ctrl+L)', () => openInline('lyric')),
        menu(t('Dynamics'), [['pp', 'pp'], ['p', 'p'], ['mp', 'mp'], ['mf', 'mf'], ['f', 'f'], ['ff', 'ff'], ['sfz', 'sfz'], ['-', t('none')]], v => dynamic(v === '-' ? null : v)),
        menu(t('Articulation'), [['staccato', t('Staccato')], ['accent', t('Accent')], ['tenuto', t('Tenuto')], ['strong-accent', t('Marcato')], ['fermata', t('Fermata')]], articulation)),
      h('div', { class: 'st-tools' },
        h('span', { class: 'st-tlabel' }, t('Bars')),
        tb(t('Insert'), t('Insert a bar before the selected one'), () => edit(() => insertBar(sel ? sel.m : 0))),
        tb(t('Add at the end'), t('Add a bar at the end'), () => edit(() => appendBars(1))),
        tb(t('Delete bar'), t('Delete the selected bar'), () => { if (!sel) return hint(t('Click a note in the bar first.')); const m = sel.m; sel = null; last = null; edit(() => deleteBar(m)); }),
        h('span', { class: 'st-tsep' }),
        tb(t('Key'), t('Key signature from the selected bar'), keyDialog),
        tb(t('Time signature'), t('Time signature from the selected bar'), timeDialog),
        tb(t('Tempo'), t('Tempo from the selected note'), tempoDialog),
        tb(t('Clef'), t('Clef from the selected bar'), clefDialog),
        h('span', { class: 'st-tsep' }),
        tb(t('Parts'), t('Add, remove and order the parts'), partsDialog),
        tb('?', t('Keyboard shortcuts'), helpDialog)),
      el.inline = h('div', { class: 'st-inline', hidden: true }),
      el.status = h('div', { class: 'st-estatus muted', 'aria-live': 'polite' }));
    status();
  }
  function setInput(on) {
    inputOn = on;
    if (on && !sel) {
      const B = readBar(measures(0)[0]), key = [...B.voices.keys()][0];
      if (key) sel = { p: 0, m: 0, key, at: 0, idx: 0 };
    }
    if (on && sel) { const ev = eventAt(sel); const v = ev && !isRest(ev) && valueOf(ev.len); if (v) dur = v; }
    last = null;
    document.body.classList.toggle('st-input', on);
    drawBar();
    highlight();
  }
  function status() {
    if (!el.status || !ctx) return;
    let s = '';
    const ev = sel && eventAt(sel);
    if (ev) {
      const staff = sel.key.split('|')[0], mEl = measures(sel.p)[sel.m];
      const pn = (MusicXML.info(doc()).parts[sel.p] || {}).name || t('Part {n}', { n: sel.p + 1 });
      const v = valueOf(ev.len), names = VALUE_NAMES();
      s = [t('Bar {n}', { n: mEl.getAttribute('number') || sel.m + 1 }), stavesOf(sel.p) > 1 ? `${pn}, ${t('staff {n}', { n: staff })}` : pn,
        isRest(ev) ? t('rest') : ev.els.map(pitchOf).filter(Boolean).map(pitchName).join(' '), v ? names[v.type] + (v.dots ? ' ' + t('(dotted)') : '') : ''].filter(Boolean).join(' · ');
    }
    el.status.textContent = inputOn ? `${t('Note input: type A–G or play the notes; 1–7 note values, 0 rest, Esc to stop.')}${s ? ' · ' + s : ''}`
      : s || t('Click a note or a rest to change it. N starts note input; ? shows all the keys.');
  }
  let hintTimer = 0;
  function hint(text) { if (!el.status) return; el.status.textContent = text; clearTimeout(hintTimer); hintTimer = setTimeout(status, 3500); }

  // chord symbols and lyrics are typed in a small box: Enter keeps it, Tab (or space for lyrics) goes on to the next note
  function openInline(kind) {
    if (!sel) return hint(t('Click a note or a rest first.'));
    const box = el.inline;
    const inp = h('input', { type: 'text', class: 'text st-inline-in', placeholder: kind === 'chord' ? 'Am7, F#m, Bb/D' : t('a word, or syl- for a syllable') });
    const close = () => { box.hidden = true; box.replaceChildren(); };
    const fill = () => {
      const ev = eventAt(sel);
      if (kind === 'chord') {
        const B = ev && ev.B, o = B && [...B.head.map(x => ({ el: x, at: 0 })), ...B.others].find(x => x.at === ev.at && x.el.nodeName === 'harmony');
        inp.value = o ? harmonyText(o.el) : '';
      } else {
        const ly = ev && !isRest(ev) && kids(ev.els[0], 'lyric').find(l => (l.getAttribute('number') || '1') === '1');
        inp.value = ly ? txt(kid(ly, 'text')) + (['begin', 'middle'].includes(txt(kid(ly, 'syllabic'))) ? '-' : '') : '';
      }
      inp.select();
    };
    const next = () => {
      let q = step(sel, 1);
      if (kind === 'lyric') while (q && !noteAt(q)) q = step(q, 1);
      if (!q) return close();
      select(q, true);
      fill();
    };
    const apply = () => (kind === 'chord' ? chordSymbol(inp.value) : lyric(inp.value));
    inp.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (apply() !== false) close(); }
      else if (e.key === 'Tab' || (kind === 'lyric' && e.key === ' ') || (kind === 'lyric' && e.key === '-' && inp.value && inp.selectionStart === inp.value.length)) {
        e.preventDefault();
        if (e.key === '-') inp.value += '-';
        if (apply() !== false) next();
      }
    });
    box.replaceChildren(h('span', { class: 'st-tlabel' }, kind === 'chord' ? t('Chord symbol') : t('Lyrics')), inp,
      h('span', { class: 'muted st-inline-help' }, kind === 'chord' ? t('Enter keeps it, Tab goes on to the next note, empty removes it.') : t('Space or Tab: next note · a dash: next syllable · Enter: done.')),
      h('button', { class: 'btn ghost st-tb', onclick: close }, t('Close')));
    box.hidden = false;
    fill();
    inp.focus();
  }

  // ---------- dialogs ----------
  function sheet(title, body, ok, okLabel = t('Apply')) {
    const dlg = h('dialog', { class: 'sheet' }, h('h2', {}, title), h('div', { class: 'sheet-body' }, body),
      h('div', { class: 'sheet-actions' },
        h('button', { class: 'btn ghost', onclick: () => dlg.close() }, ok ? t('Cancel') : t('Close')),
        ok ? h('button', { class: 'btn primary', onclick: () => { if (ok() !== false) dlg.close(); } }, okLabel) : null));
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
    return dlg;
  }
  const field = (label, ...x) => h('div', { class: 'field' }, h('div', { class: 'field-label' }, label), ...x);
  const barName = m => { const mEl = measures(0)[m]; return (mEl && mEl.getAttribute('number')) || m + 1; };
  function keyDialog() {
    const m = sel ? sel.m : 0, f = fifthsAt(0, m);
    const key = h('select', { class: 'st-sound' }, KEYS().map(([v, n]) => h('option', { value: v, selected: v === f }, n)));
    sheet(t('Key signature'), [field(t('From bar {n}', { n: barName(m) }), key), h('p', { class: 'muted' }, t('The notes keep their pitch; only the signature changes.'))], () => edit(() => setKey(m, +key.value)));
  }
  function timeDialog() {
    const m = sel ? sel.m : 0, cur = timeAt(0, m);
    const beats = h('input', { type: 'number', class: 'st-num', min: 1, max: 32, value: cur.beats });
    const type = h('select', { class: 'st-sound' }, [1, 2, 4, 8, 16].map(v => h('option', { value: v, selected: v === cur.type }, v)));
    sheet(t('Time signature'), [h('div', { class: 'row left' }, field(t('Beats'), beats), field(t('Beat'), type)),
      h('p', { class: 'muted' }, t('From bar {n} to the next change. Bars that are too long are cut and short ones filled with rests (Undo brings them back).', { n: barName(m) }))],
    () => { const b = Math.max(1, Math.min(32, Math.round(+beats.value) || 4)); edit(() => setTime(m, b, +type.value)); });
  }
  function tempoDialog() {
    const pos = sel || { p: 0, m: 0, at: 0 };
    const bpm = h('input', { type: 'number', class: 'st-num', min: 20, max: 300, value: Math.round((ctx.osmd && ctx.osmd.Sheet && ctx.osmd.Sheet.DefaultStartTempoInBpm) || 100) });
    sheet(t('Tempo'), [field(t('Quarter notes per minute, from bar {n}', { n: barName(pos.m) }), bpm)], () => tempoAt(pos, Math.max(20, Math.min(300, Math.round(+bpm.value) || 100))));
  }
  function clefDialog() {
    if (!sel) return hint(t('Click a note in the staff first.'));
    const staff = +sel.key.split('|')[0], c = clefAt(sel.p, sel.m, staff);
    if (c.sign === 'TAB') return hint(t('A tab staff keeps its clef.'));
    const names = [['treble', t('Treble')], ['bass', t('Bass')], ['alto', t('Alto')], ['tenor', t('Tenor')], ['treble-8', t('Treble, an octave lower (guitar)')], ['bass-8', t('Bass, an octave lower (bass guitar)')]];
    const now = Object.entries(CLEFS).find(([, v]) => v[0] === c.sign && v[1] === c.line && v[2] === c.oct);
    const sl = h('select', { class: 'st-sound' }, names.map(([v, n]) => h('option', { value: v, selected: !!now && now[0] === v }, n)));
    const at = { ...sel };
    sheet(t('Clef'), [field(t('From bar {n}', { n: barName(at.m) }), sl)], () => edit(() => setClef(at.p, at.m, staff, sl.value)));
  }
  function partsDialog() {
    const list = h('div', { class: 'st-plist' });
    const draw = () => {
      const parts = MusicXML.info(doc()).parts;
      list.replaceChildren(...parts.map((p, i) => h('div', { class: 'st-plrow' },
        h('b', {}, p.name || t('Part {n}', { n: i + 1 })), h('span', { class: 'muted' }, p.tab ? t('with tab') : ''),
        h('span', { class: 'st-plbtns' },
          h('button', { class: 'btn ghost st-tb', disabled: i === 0, 'aria-label': t('Move up'), title: t('Move up'), onclick: () => { edit(() => movePart(i, -1)); draw(); } }, '↑'),
          h('button', { class: 'btn ghost st-tb', disabled: i === parts.length - 1, 'aria-label': t('Move down'), title: t('Move down'), onclick: () => { edit(() => movePart(i, 1)); draw(); } }, '↓'),
          h('button', { class: 'btn ghost st-tb danger', disabled: parts.length <= 1, onclick: () => {
            if (!confirm(t('Remove the part “{name}” and all its notes?', { name: p.name || i + 1 }))) return;
            sel = null; last = null; edit(() => removePart(i)); draw();
          } }, t('Remove'))))));
    };
    const pick = h('select', { class: 'st-sound' }, PRESETS().map(pr => h('option', { value: pr.id }, pr.label || pr.name)));
    draw();
    sheet(t('Parts'), [list, h('div', { class: 'row left st-padd' }, pick, h('button', { class: 'btn', onclick: () => { edit(() => addPart(pick.value)); draw(); } }, UI.ilabel('plus', t('Add part'))))], null);
  }
  function helpDialog() {
    const rows = [
      ['A–G', t('the selected note’s pitch (in note input: write a note)')], ['Shift+A–G', t('add a note to the chord')], ['Alt+2…9', t('add an interval above (third, fifth, …)')],
      ['↑ ↓', t('a semitone up or down')], ['Alt+↑ ↓', t('a step up or down in the key')], ['Ctrl+↑ ↓', t('an octave up or down')],
      ['1–7', t('note values: 1 = 64th, 2 = 32nd, 3 = 16th, 4 = eighth, 5 = quarter, 6 = half, 7 = whole')], ['.', t('dot')], ['0', t('rest')],
      ['T', t('tie (in note input: a tied note of the chosen value)')], ['S', t('slur to the next note')], ['Del', t('delete (a chord note, or the note becomes a rest)')],
      ['← →', t('previous and next note')], ['N', t('note input on or off')], ['Esc', t('stop note input, or clear the selection')],
      ['Ctrl+K', t('chord symbol')], ['Ctrl+L', t('lyrics')], ['Ctrl+Z · Ctrl+Y', t('undo and redo')]];
    sheet(t('Keyboard shortcuts'), [h('p', { class: 'muted' }, t('As in MuseScore. In note input a MIDI keyboard (or the on-screen keys) writes the notes too; keys played together make a chord.')),
      h('table', { class: 'st-keys-table' }, rows.map(([k, d]) => h('tr', {}, h('td', {}, h('kbd', {}, k)), h('td', {}, d))))], null);
  }

  self.StandEdit = {
    ready: true,
    attach(c) {
      ctx = c; sel = null; last = null; inputOn = false; undo = []; redo = [];
      drawBar();
      addEventListener('keydown', onKey);
      ctx.wrap.addEventListener('click', onClick);
      rendered();
    },
    detach() {
      if (!ctx) return;
      clearTimeout(drawTimer);
      removeEventListener('keydown', onKey);
      ctx.wrap.removeEventListener('click', onClick);
      for (const x of ctx.wrap.querySelectorAll('.st-sel, .st-caret')) x.classList.remove('st-sel', 'st-caret');
      document.body.classList.remove('st-input');
      ctx.bar.replaceChildren();
      ctx = null; index = []; inputOn = false; el = {};
    },
    active: () => !!ctx,
    rendered: () => { if (ctx) rendered(); },
    newScoreDialog,
    // for the end-to-end test
    _: () => ({ sel, last, inputOn, dur, undo: undo.length, redo: redo.length, index: index.length }),
    _select: pos => select(pos),
  };
})();
