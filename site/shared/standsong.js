// A ChordPro song on the music stand: the lyrics with their chords above, in any key and with any capo; chord
// diagrams for the guitar or the piano (tap a chord to hear it); autoscroll (Space, or a page-turn pedal that sends
// Page down / Page up or the arrow keys right / left); and the text itself, to correct it.
//   StandSong.open(ctx)   ctx: { rec, stage, save(rec), download(text, name, type), fileName(s), remove() }
//   StandSong.close()     on leaving the song
//   StandSong.sheet(song, name)  the drawn song (for the editor's preview)
(function () {
  const { h } = UI;
  const CP = self.ChordPro, CB = self.ChordBook;
  let C = null, R = null, song = null, S = null, el = {}, scroll = null, lock = null, mode = 'read';
  const nn = n => UI.noteName(n);
  const instrument = () => UI.store.get('instrument', 'piano');
  const guitar = () => instrument() === 'guitar';
  const fileCapo = () => Math.max(0, Math.min(11, parseInt(song.meta.capo, 10) || 0));
  const capo = () => (guitar() ? (S.capo == null ? fileCapo() : S.capo) : 0);
  // how far the chords on the page move: the key you choose, then the capo you play with (guitar)
  const shift = () => S.transpose + fileCapo() - capo();
  const defaults = () => ({ transpose: 0, capo: null, size: 1, secs: null, diagrams: true, lyricsOnly: false, seen: false });
  const fmt = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
  function songSecs() {
    const d = String(song.meta.duration || '').trim();
    let m = /^(\d+):(\d{1,2})$/.exec(d);
    if (m) return +m[1] * 60 + +m[2];
    if (/^\d+$/.test(d)) return +d;
    // nothing written: about four and a half seconds a sung line
    const lines = song.sections.reduce((n, s) => n + s.lines.filter(l => l.type === 'lyrics' && l.segs.some(x => x.text.trim())).length, 0);
    return Math.max(100, Math.min(400, Math.round(lines * 4.5 / 10) * 10));
  }
  const secs = () => S.secs || songSecs();

  // ---------- chords: names, drawings, sounds ----------
  let mover = null, moverFor = null;
  function shown(raw) {
    const k = shift() + '|' + song.chords.join(' ');
    if (moverFor !== k) { mover = CP.shifter(song, shift()); moverFor = k; }
    return mover(raw);
  }
  const nameOf = raw => { const c = shown(raw); return c ? CP.symbol(c, nn) : raw; };
  const VOICES = new Map(); // ascii|instrument → { svg, midis, hard } (kept between songs: working out shapes takes a moment)
  function voicing(c, inst) {
    const a = CP.ascii(c), key = a + '|' + inst + '|' + (inst === 'guitar' ? +Guitar.settings().left : '') + '|' + UI.prefs.names;
    if (VOICES.has(key)) return VOICES.get(key);
    let v = null;
    const p = CB.parse(a);
    if (p) {
      const ch = CB.chord(p.root, p.type, p.bass);
      if (inst === 'guitar') {
        const all = CB.guitar(ch);
        const s = p.bass ? all[0] : all.find(x => x.cat === 'usual' && x.id !== 'slash') || all[0];
        if (s) v = { svg: CB.boxSvg(s, { left: Guitar.settings().left, name: nn, label: a }), midis: s.notes.filter(Boolean).map(n => n.midi), hard: s.barres.some(b => b.finger === 1 && b.from - b.to >= 3) };
      } else {
        const pv = CB.piano(ch)[0];
        if (pv) v = { svg: CB.keyboardSvg(pv, { label: a }), midis: [...pv.lh, ...pv.rh].map(n => n.midi) };
      }
    }
    VOICES.set(key, v);
    return v;
  }
  function hear(raw) {
    const c = shown(raw), v = c && voicing(c, instrument());
    if (!v) return;
    Sound.unlock();
    if (guitar()) Sound.strum(v.midis.map(m => m + capo()), { dur: 1.8, vel: 0.6 });
    else Sound.chord(v.midis, { dur: 1.6, vel: 0.55 });
    for (const b of el.chords.querySelectorAll('.sg-box')) b.classList.toggle('on', b.dataset.ch === raw);
  }

  // ---------- the sheet ----------
  const KINDS = ['verse', 'chorus', 'bridge', 'tab', 'grid', 'plain'];
  function chordEl(raw, name) { return h('b', { class: 'sg-c', 'data-ch': raw }, name(raw)); }
  function lineNode(l, name, lyricsOnly) {
    if (l.type === 'empty') return h('div', { class: 'sg-gap' });
    if (l.type === 'comment') return h('div', { class: 'sg-comment sg-c' + l.style }, l.text);
    if (l.type === 'chorus') return h('div', { class: 'sg-comment sg-ref' }, l.label || t('Chorus'));
    if (l.type === 'pre') return lyricsOnly ? null : h('pre', { class: 'sg-pre' }, l.text);
    if (l.type === 'grid') return lyricsOnly ? null : h('div', { class: 'sg-grid' }, l.cells.map(c => (c.chord ? chordEl(c.chord, name) : c.text)));
    const hasChords = l.segs.some(s => s.chord || s.annot), hasText = l.segs.some(s => s.text.trim());
    const text = l.segs.map(s => s.text).join('');
    if (lyricsOnly) return hasText ? h('div', { class: 'sg-line' }, text.trim()) : null;
    if (!hasChords) return h('div', { class: 'sg-line' }, text);
    if (!hasText) return h('div', { class: 'sg-line sg-conly' }, l.segs.flatMap(s => [s.chord ? chordEl(s.chord, name) : s.annot ? h('i', { class: 'sg-annot' }, s.annot) : null, s.text]));
    // chords above the lyrics. A word never breaks across lines; each piece of it is a chord over the text after it
    const words = [];
    let word = [];
    const end = () => { if (word.length) words.push(word); word = []; };
    for (const s of l.segs) {
      let mark = s.chord ? { chord: s.chord } : s.annot ? { annot: s.annot } : null;
      for (const p of s.text.split(/(\s+)/)) {
        if (!p) continue;
        if (/^\s/.test(p)) { if (mark) { word.push({ mark, text: '' }); mark = null; } end(); continue; }
        word.push({ mark, text: p });
        mark = null;
      }
      if (mark) word.push({ mark, text: '' });
    }
    end();
    return h('div', { class: 'sg-line sg-cl' }, words.flatMap((w, i) => [i ? ' ' : null, h('span', { class: 'sg-w' }, w.map(pc => h('span', { class: 'sg-p' },
      !pc.mark ? h('b', { class: 'sg-c sg-none', 'aria-hidden': 'true' }, ' ') : pc.mark.chord ? chordEl(pc.mark.chord, name) : h('i', { class: 'sg-c sg-annot' }, pc.mark.annot),
      h('span', { class: 'sg-t' }, pc.text))))]));
  }
  function sheet(sg, name, { lyricsOnly = false } = {}) {
    const out = [];
    for (const sec of sg.sections) {
      const kind = KINDS.includes(sec.kind) ? sec.kind : 'other';
      const label = sec.label || { chorus: t('Chorus'), bridge: t('Bridge'), tab: t('Tab') }[kind] || '';
      const lines = sec.lines.map(l => lineNode(l, name, lyricsOnly)).filter(Boolean);
      if (!lines.length) continue;
      out.push(h('section', { class: 'sg-sec sg-' + kind }, label ? h('div', { class: 'sg-label' }, label) : null, lines));
    }
    if (!out.length) out.push(h('p', { class: 'muted' }, t('This song has no text yet.')));
    return out;
  }

  // ---------- the page ----------
  function open(ctx) {
    close();
    C = ctx; R = ctx.rec; mode = 'read';
    song = CP.parse(R.text);
    S = Object.assign(defaults(), R.settings || {});
    document.body.classList.add('st-song');
    build();
    draw();
    addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', onHidden);
  }
  function close() {
    if (!C) return;
    stopScroll();
    removeEventListener('keydown', onKey);
    document.removeEventListener('visibilitychange', onHidden);
    document.body.classList.remove('st-song', 'sg-scrolling');
    C = null; R = null; song = null;
  }
  const onHidden = () => { if (document.hidden) stopScroll(); };
  const save = () => { R.settings = S; R.updated = Date.now(); return C.save(R); };
  // after the text changed: what the library shows comes from the song itself
  function textChanged(text) {
    R.text = text;
    song = CP.parse(text);
    R.title = song.meta.title || R.title;
    R.composer = song.meta.artist || song.meta.composer || '';
    R.capo = fileCapo();
    R.edited = Date.now();
    moverFor = null;
    return save();
  }

  function build() {
    el.title = h('h2', {});
    el.sub = h('div', { class: 'muted' });
    el.meta = h('div', { class: 'st-meta muted' });
    el.modeSeg = h('div', { class: 'seg st-modes' });
    const head = h('div', { class: 'card st-head' },
      h('div', { class: 'st-head-main' }, h('a', { class: 'back', href: '#' }, '‹ ' + t('Your scores')), el.title, el.sub, el.meta),
      h('div', { class: 'st-head-side' }, el.modeSeg,
        h('div', { class: 'row' },
          h('button', { class: 'btn ghost', onclick: renameDialog }, t('Rename')),
          h('button', { class: 'btn ghost', onclick: () => C.download(R.text, C.fileName(R.title) + '.cho', 'text/plain;charset=utf-8') }, t('Export ChordPro')),
          h('button', { class: 'btn ghost danger', onclick: () => { if (confirm(t('Delete “{title}” from this device?', { title: R.title }))) C.remove(); } }, t('Delete')))));
    // the bar stays at hand while the song scrolls
    el.go = h('button', { class: 'btn primary big st-go', onclick: () => (scroll ? stopScroll() : startScroll()) });
    el.secsOut = h('span', { class: 'num sg-secs' });
    el.keyOut = h('span', { class: 'num sg-key' });
    el.capoOut = h('span', { class: 'num' });
    el.status = h('div', { class: 'pstatus st-status', 'aria-live': 'polite' });
    const speed = d => { S.secs = Math.max(30, Math.min(900, secs() + d)); save(); drawBar(); if (scroll) scroll.speed = pxPerSec(); };
    el.capoCtl = h('div', { class: 'ctl sg-capo' }, h('span', {}, t('Capo')),
      h('button', { class: 'btn ghost st-step', 'aria-label': t('Capo lower'), onclick: () => setCapo(capo() - 1) }, '−'), el.capoOut,
      h('button', { class: 'btn ghost st-step', 'aria-label': t('Capo higher'), onclick: () => setCapo(capo() + 1) }, '+'));
    el.bar = h('div', { class: 'controls st-bar sg-bar' },
      h('div', { class: 'ctl' }, el.go),
      h('div', { class: 'ctl sg-speed', title: t('Whole song in') }, h('span', {}, t('Whole song in')),
        h('button', { class: 'btn ghost st-step', 'aria-label': t('Faster'), onclick: () => speed(-10) }, '−'), el.secsOut,
        h('button', { class: 'btn ghost st-step', 'aria-label': t('Slower'), onclick: () => speed(10) }, '+')),
      h('div', { class: 'ctl sg-trans' }, h('span', {}, t('Key')),
        h('button', { class: 'btn ghost st-step', 'aria-label': t('Down a semitone'), onclick: () => transpose(-1) }, '−'), el.keyOut,
        h('button', { class: 'btn ghost st-step', 'aria-label': t('Up a semitone'), onclick: () => transpose(1) }, '+')),
      el.capoCtl,
      el.status);
    // a button keeps no focus, so Space always scrolls
    el.bar.addEventListener('click', e => { const b = e.target.closest('button'); if (b) b.blur(); });
    el.instrSeg = h('div', { class: 'seg' });
    el.easy = h('div', { class: 'ctl sg-easy' });
    const tgl = (key, label) => h('label', { class: 'tgl' }, h('input', { type: 'checkbox', checked: !!S[key], onchange: e => { S[key] = e.target.checked; save(); draw(); } }), label);
    el.panel = h('details', { class: 'card block st-parts sg-panel', open: !S.seen },
      h('summary', {}, h('b', {}, t('Chords and view')), h('span', { class: 'muted' }, ' · ' + t('diagrams for guitar or piano, size, lyrics only'))),
      h('div', { class: 'st-play' },
        h('div', { class: 'ctl' }, h('span', {}, t('Chords for')), el.instrSeg),
        h('div', { class: 'ctl' }, tgl('diagrams', t('Chord diagrams')), tgl('lyricsOnly', t('Lyrics only'))),
        h('div', { class: 'ctl' }, h('span', {}, t('Size')),
          h('button', { class: 'btn ghost st-step', 'aria-label': t('Smaller'), onclick: () => size(-0.1) }, '−'),
          h('button', { class: 'btn ghost st-step', 'aria-label': t('Larger'), onclick: () => size(0.1) }, '+')),
        el.easy));
    if (!S.seen) { S.seen = true; save(); }
    el.chords = h('div', { class: 'card sg-chords' });
    el.sheet = h('div', { class: 'card sg-sheet' });
    el.edit = h('div', { class: 'sg-edit', hidden: true });
    for (const box of [el.sheet, el.chords]) box.addEventListener('click', e => { const c = e.target.closest('[data-ch]'); if (c) hear(c.dataset.ch); });
    C.stage.replaceChildren(head, el.bar, el.panel, el.chords, el.sheet, el.edit);
    document.documentElement.style.setProperty('--st-top', ((document.querySelector('.bar') || {}).offsetHeight || 60) + 'px');
  }

  function draw() {
    drawHead(); drawBar(); drawPanel(); drawChords();
    el.sheet.style.setProperty('--sg-size', S.size);
    el.sheet.classList.toggle('sg-lyrics', !!S.lyricsOnly);
    el.sheet.replaceChildren(...sheet(song, nameOf, { lyricsOnly: S.lyricsOnly }));
  }
  function drawHead() {
    el.title.textContent = R.title;
    el.sub.textContent = [song.meta.artist, song.meta.subtitle, song.meta.composer && song.meta.composer !== song.meta.artist ? song.meta.composer : null].filter(Boolean).join(' · ');
    const k = CP.keyOf(song);
    el.meta.textContent = [t('Song with chords'), k && !k.guessed ? t('Key {key}', { key: keyText(k) }) : null, fileCapo() ? t('Capo {n}', { n: fileCapo() }) : null,
      song.meta.time || null, song.meta.tempo ? '♩ = ' + song.meta.tempo : null].filter(Boolean).join(' · ');
    el.modeSeg.replaceChildren(...[['read', t('Read and play')], ['edit', t('Edit text')]].map(([id, label]) =>
      h('button', { class: mode === id ? 'on' : '', onclick: () => setMode(id) }, label)));
  }
  const keyText = k => UI.keyName({ fifths: CP.fifthsOf(k.tonic, k.minor), minor: k.minor });
  function drawBar() {
    el.go.replaceChildren(scroll ? UI.ilabel('stop', t('Stop')) : UI.ilabel('play', t('Scroll')));
    el.secsOut.textContent = fmt(secs());
    const k = CP.keyOf(song);
    el.keyOut.textContent = k ? keyText(CP.moveKey(k, fileCapo() + S.transpose)) : (S.transpose > 0 ? '+' : '') + S.transpose;
    el.keyOut.title = S.transpose ? t('{n} semitones from the original', { n: (S.transpose > 0 ? '+' : '') + S.transpose }) : t('the original key');
    el.capoCtl.hidden = !guitar();
    el.capoOut.textContent = String(capo());
    status();
  }
  function status(text) {
    if (text != null) { el.status.textContent = text; return; }
    const k = CP.keyOf(song);
    const parts = [];
    if (guitar() && capo() && k) parts.push(t('With capo {n} you play the shapes of {key}.', { n: capo(), key: keyText(CP.moveKey(k, shift())) }));
    const touch = matchMedia('(pointer: coarse)').matches;
    parts.push(scroll ? (touch ? t('Scroll by hand at any time.') : t('Space pauses. Scroll by hand at any time.'))
      : touch ? t('Tap a chord to hear it.') : t('Space or a page-turn pedal scrolls; tap a chord to hear it.'));
    el.status.textContent = parts.join(' ');
  }
  function drawPanel() {
    el.instrSeg.replaceChildren(...[['guitar', t('Guitar')], ['piano', t('Piano')]].map(([id, label]) =>
      h('button', { class: instrument() === id ? 'on' : '', onclick: () => { UI.store.set('instrument', id); draw(); } }, label)));
    el.easy.replaceChildren();
    if (guitar() && !S.lyricsOnly) setTimeout(easiest, 30);
  }
  // the capo that leaves the fewest barre chords
  function easiest() {
    if (!C || !guitar()) return;
    const hardAt = cp => {
      const mv = CP.shifter(song, S.transpose + fileCapo() - cp);
      let n = 0;
      for (const raw of song.chords) { const c = mv(raw), v = c && voicing(c, 'guitar'); if (v && v.hard) n++; }
      return n;
    };
    const now = hardAt(capo());
    let best = { cp: capo(), n: now };
    for (let cp = 0; cp <= 7; cp++) { const n = hardAt(cp); if (n < best.n) best = { cp, n }; }
    el.easy.replaceChildren(best.cp === capo() ? (now ? h('span', { class: 'muted' }, t('No capo position has fewer barre chords.')) : h('span', { class: 'muted' }, t('No barre chords in this song.')))
      : h('button', { class: 'btn ghost', onclick: () => setCapo(best.cp) },
        best.n ? t('Fewer barre chords: capo {n}', { n: best.cp }) : t('No barre chords: capo {n}', { n: best.cp })));
  }
  function drawChords() {
    el.chords.hidden = !S.diagrams || S.lyricsOnly || mode !== 'read' || !song.chords.length;
    if (el.chords.hidden) return;
    const inst = instrument();
    const seen = new Set(), boxes = [];
    for (const raw of song.chords) {
      const name = nameOf(raw);
      if (seen.has(name)) continue;
      seen.add(name);
      const c = shown(raw), v = c && voicing(c, inst);
      boxes.push(h('button', { class: 'sg-box' + (inst === 'piano' ? ' sg-kb' : ''), 'data-ch': raw, title: v ? t('Listen') : t('No diagram for this chord') },
        h('b', {}, name), v ? h('span', { class: 'sg-dia', html: v.svg }) : h('span', { class: 'sg-dia sg-none-dia muted' }, '?')));
    }
    el.chords.replaceChildren(h('div', { class: 'sg-strip' }, boxes));
  }

  function transpose(d) { S.transpose = Math.max(-11, Math.min(11, S.transpose + d)); save(); draw(); }
  function setCapo(n) { S.capo = Math.max(0, Math.min(9, n)); save(); draw(); }
  function size(d) { S.size = Math.round(Math.max(0.7, Math.min(2.2, S.size + d)) * 10) / 10; save(); el.sheet.style.setProperty('--sg-size', S.size); if (scroll) scroll.speed = pxPerSec(); }

  // ---------- autoscroll ----------
  const stickyBottom = () => {
    const top = (document.querySelector('.bar') || {}).offsetHeight || 0;
    const b = el.bar.getBoundingClientRect();
    return getComputedStyle(el.bar).position === 'sticky' && b.top <= top + 2 ? b.bottom : top;
  };
  const startOf = () => el.sheet.getBoundingClientRect().top + scrollY - stickyBottom() - 8;
  const maxScroll = () => document.documentElement.scrollHeight - innerHeight;
  // the whole sheet passes in the chosen time
  function pxPerSec() {
    const travel = el.sheet.offsetHeight - (innerHeight - stickyBottom());
    return travel > 0 ? travel / secs() : 0;
  }
  function startScroll() {
    if (scroll || mode !== 'read') return;
    document.body.classList.add('sg-scrolling'); // on a phone the bar turns sticky and small: measure after that
    if (pxPerSec() <= 0) { document.body.classList.remove('sg-scrolling'); status(t('The whole song fits on the screen.')); return; }
    scroll = { acc: 0, last: performance.now(), wait: 0, speed: pxPerSec(), raf: 0 };
    if (scrollY < startOf() - 4) { window.scrollTo({ top: startOf(), behavior: 'smooth' }); scroll.wait = performance.now() + 700; }
    scroll.raf = requestAnimationFrame(tick);
    wake(true);
    drawBar();
  }
  function tick(now) {
    if (!scroll) return;
    const dt = Math.min(0.1, (now - scroll.last) / 1000);
    scroll.last = now;
    if (now >= scroll.wait) {
      scroll.acc += scroll.speed * dt;
      const n = Math.floor(scroll.acc);
      if (n >= 1) { scroll.acc -= n; window.scrollBy(0, n); }
      if (scrollY >= maxScroll() - 1) { stopScroll(); status(t('End of the song.')); return; }
    }
    scroll.raf = requestAnimationFrame(tick);
  }
  function stopScroll() {
    if (!scroll) return;
    cancelAnimationFrame(scroll.raf);
    scroll = null;
    document.body.classList.remove('sg-scrolling');
    wake(false);
    if (C) drawBar();
  }
  // the screen stays on while the song scrolls
  async function wake(on) {
    try {
      if (on && !lock && navigator.wakeLock) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); }
      else if (!on && lock) { const l = lock; lock = null; await l.release(); }
    } catch (e) { lock = null; }
  }
  // a page turn: the screen less a few lines, so you keep your place
  function turn(dir) {
    const line = parseFloat(getComputedStyle(el.sheet).fontSize) * 1.35 * 2;
    window.scrollBy({ top: dir * Math.max(120, innerHeight - stickyBottom() - line * 1.5), behavior: 'smooth' });
  }
  function onKey(e) {
    if (!C || mode !== 'read' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest && e.target.closest('dialog, input, select, textarea, [contenteditable]')) return;
    if (e.code === 'Space') { e.preventDefault(); scroll ? stopScroll() : startScroll(); }
    else if (e.key === 'PageDown' || e.key === 'ArrowRight') { e.preventDefault(); turn(1); }
    else if (e.key === 'PageUp' || e.key === 'ArrowLeft') { e.preventDefault(); turn(-1); }
  }

  // ---------- the text ----------
  function setMode(m) {
    if (m === mode) return;
    stopScroll();
    mode = m;
    for (const x of [el.bar, el.panel, el.sheet]) x.hidden = m === 'edit';
    el.edit.hidden = m !== 'edit';
    if (m === 'edit') buildEdit();
    else { el.edit.replaceChildren(); draw(); }
    drawHead(); drawChords();
  }
  function buildEdit() {
    const ta = h('textarea', { class: 'text sg-src', spellcheck: 'false', autocapitalize: 'off', 'aria-label': t('ChordPro text') });
    ta.value = R.text;
    const prev = h('div', { class: 'card sg-sheet sg-preview' });
    prev.style.setProperty('--sg-size', 0.9);
    let timer = 0;
    const upd = () => prev.replaceChildren(...sheet(CP.parse(ta.value), raw => raw));
    ta.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(upd, 150); });
    const done = async keep => {
      if (keep) await textChanged(ta.value);
      else if (ta.value !== R.text && !confirm(t('Throw away your changes to the text?'))) return;
      setMode('read');
    };
    const help = h('details', { class: 'sg-help' }, h('summary', {}, t('How ChordPro is written')),
      h('pre', { class: 'sg-pre' }, ['{title: Amazing Grace}', '{artist: John Newton}', '{key: G}', '{capo: 2}', '',
        '{start_of_verse: Verse 1}', 'A[G]mazing grace, how [C]sweet the [G]sound', '{end_of_verse}', '', '{start_of_chorus}', '…', '{end_of_chorus}', '{chorus}', '{comment: Slowly}'].join('\n')),
      h('p', { class: 'muted' }, t('A chord goes in square brackets right before the syllable it falls on. {start_of_chorus} … {end_of_chorus} marks the chorus ({soc} and {eoc} for short); {chorus} sings it again. Lines starting with # are notes for yourself and are not shown.')));
    el.edit.replaceChildren(
      h('div', { class: 'card sg-edit-head' },
        h('div', {}, h('b', {}, t('ChordPro text')), help),
        h('div', { class: 'row' }, h('button', { class: 'btn ghost', onclick: () => done(false) }, t('Cancel')), h('button', { class: 'btn primary', onclick: () => done(true) }, t('Save')))),
      h('div', { class: 'sg-edit-panes' }, ta, prev));
    upd();
    ta.focus({ preventScroll: true });
  }
  function renameDialog() {
    const ti = h('input', { type: 'text', class: 'text', value: R.title });
    const ar = h('input', { type: 'text', class: 'text', value: song.meta.artist || '', placeholder: t('Artist') });
    const dlg = h('dialog', { class: 'sheet' },
      h('h2', {}, t('Rename')),
      h('div', { class: 'sheet-body' },
        h('div', { class: 'field' }, h('div', { class: 'field-label' }, t('Title')), ti),
        h('div', { class: 'field' }, h('div', { class: 'field-label' }, t('Artist')), ar)),
      h('div', { class: 'sheet-actions' },
        h('button', { class: 'btn ghost', onclick: () => dlg.close() }, t('Cancel')),
        h('button', { class: 'btn primary', onclick: async () => {
          let text = CP.setMeta(R.text, 'title', ti.value.trim() || R.title);
          text = CP.setMeta(text, 'artist', ar.value.trim());
          R.title = ti.value.trim() || R.title;
          dlg.close();
          await textChanged(text);
          draw();
        } }, t('Save'))));
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
  }

  self.StandSong = { open, close, sheet, active: () => !!C, _: () => ({ R, S, song, scroll, mode, el }) };
})();
