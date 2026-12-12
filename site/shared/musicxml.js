// MusicXML for the music stand: read a file (.musicxml, .xml, .mxl), write it back, and change it.
// The score stays a DOM (DOMParser), so whatever isn't touched here (lyrics, dynamics, layout) is kept as it was.
// Everything happens in the browser.
//
//   const { doc } = await MusicXML.read(file)        file: a File, or { name, buffer }
//   MusicXML.serialize(doc)                          the text, to keep or to export
//   MusicXML.info(doc)                               { title, composer, bars, parts: [{ id, name, staves, tab, kind, program }] }
//   MusicXML.setTitle(doc, s) · setComposer(doc, s) · setPartName(doc, i, s)
//
// Errors a person can act on are thrown with e.user = true and e.message one of:
//   not-musicxml · timewise · no-notes · not-zip · too-big
(function () {
  const err = msg => { const e = new Error(msg); e.user = true; return e; };
  const MAX_BYTES = 30 * 1024 * 1024;

  // ---------- reading ----------
  function decode(buf) {
    const b = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
    return new TextDecoder('utf-8').decode(buf);
  }
  function parse(text) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.querySelector('parsererror') || !doc.documentElement) throw err('not-musicxml');
    const root = doc.documentElement.nodeName;
    if (root === 'score-timewise') throw err('timewise');
    if (root !== 'score-partwise') throw err('not-musicxml');
    if (!doc.querySelector('part-list > score-part') || !doc.querySelector('score-partwise > part > measure')) throw err('no-notes');
    return doc;
  }
  async function read(file) {
    const buf = file.buffer || await file.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) throw err('too-big');
    const b = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
    let text;
    if (b[0] === 0x50 && b[1] === 0x4b) { // a zip: compressed MusicXML (.mxl)
      const z = await Importer.unzip(buf);
      let root = null;
      if (z.names.includes('META-INF/container.xml')) {
        const c = new DOMParser().parseFromString(await z.read('META-INF/container.xml'), 'application/xml');
        const rf = [...c.querySelectorAll('rootfile')].find(r => !r.getAttribute('media-type') || /musicxml/.test(r.getAttribute('media-type')));
        root = rf && rf.getAttribute('full-path');
      }
      root = root || z.names.find(n => /\.(xml|musicxml)$/i.test(n) && !n.startsWith('META-INF/'));
      if (!root) throw err('not-musicxml');
      text = await z.read(root);
    } else text = decode(buf);
    return { doc: parse(text), name: file.name || '' };
  }
  function serialize(doc) {
    const s = new XMLSerializer().serializeToString(doc);
    return s.startsWith('<?xml') ? s : '<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n' + s;
  }

  // ---------- what's in it ----------
  const txt = el => (el ? el.textContent.trim() : '');
  const kids = (el, name) => (el ? [...el.children].filter(c => c.nodeName === name) : []);
  const kid = (el, name) => kids(el, name)[0] || null;
  const partEls = doc => kids(doc.documentElement, 'part');
  const scoreParts = doc => [...doc.querySelectorAll('part-list > score-part')];

  // what a part is, from its name, its General MIDI program (1–128) and its clefs: it decides the sound it gets
  function kindOf({ name, program, staves, tab, percussion }) {
    const n = (name || '').toLowerCase();
    if (percussion) return 'drums';
    if (tab || /guit|gitarr|ukul|banjo|mandol|lute|laute/.test(n) || (program >= 25 && program <= 32)) return 'guitar';
    if (/bass guitar|e-bass|electric bass|bassgitarre|^bass$|kontrabass|double bass|contrabass/.test(n) || (program >= 33 && program <= 40)) return 'bass';
    if (/piano|klavier|keyboard|keys|cembalo|harpsichord|organ|orgel|e-piano|celesta|accordion|akkordeon/.test(n) || (program >= 1 && program <= 24) || staves >= 2) return 'piano';
    return 'melody'; // voices, strings, winds, synth leads: a sustained tone
  }
  function info(doc, filename = '') {
    const root = doc.documentElement;
    const title = txt(root.querySelector(':scope > work > work-title')) || txt(kid(root, 'movement-title'))
      || txt([...root.querySelectorAll(':scope > credit')].map(c => c.querySelector('credit-type')?.textContent === 'title' ? c.querySelector('credit-words') : null).find(Boolean))
      || filename.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim() || '';
    const composer = txt(root.querySelector(':scope > identification > creator[type="composer"]'));
    const pels = partEls(doc);
    const parts = scoreParts(doc).map((sp, i) => {
      const id = sp.getAttribute('id');
      const pel = pels.find(p => p.getAttribute('id') === id) || pels[i];
      const nameEl = kid(sp, 'part-name');
      const name = txt(nameEl) || txt(kid(sp, 'part-abbreviation')) || '';
      const program = +txt(sp.querySelector('midi-instrument > midi-program')) || 0;
      const st = pel && pel.querySelector('measure > attributes > staves');
      const clefs = pel ? [...pel.querySelectorAll('measure > attributes > clef > sign')].map(s => s.textContent.trim()) : [];
      const p = { id, name, staves: st ? +st.textContent || 1 : 1, tab: clefs.includes('TAB'), percussion: clefs.length > 0 && clefs.every(c => c === 'percussion'), program };
      p.kind = kindOf(p);
      return p;
    });
    return { title, composer, parts, bars: kids(pels[0], 'measure').length };
  }

  // ---------- small changes ----------
  // the elements of score-partwise come in this order; a new one goes in its place
  const ORDER = ['work', 'movement-number', 'movement-title', 'identification', 'defaults', 'credit', 'part-list', 'part'];
  function ensure(parent, name, order = null) {
    let el = kid(parent, name);
    if (el) return el;
    el = parent.ownerDocument.createElement(name);
    const at = order ? order.indexOf(name) : -1;
    const before = at >= 0 ? [...parent.children].find(c => order.indexOf(c.nodeName) > at) : null;
    parent.insertBefore(el, before);
    return el;
  }
  function setTitle(doc, s) {
    const root = doc.documentElement;
    ensure(ensure(root, 'work', ORDER), 'work-title').textContent = s;
    const mt = kid(root, 'movement-title');
    if (mt) mt.textContent = s;
    // a printed title in the credits (Finale, Sibelius, MuseScore 4) follows along
    for (const c of root.querySelectorAll(':scope > credit')) if (c.querySelector('credit-type')?.textContent === 'title') { const w = c.querySelector('credit-words'); if (w) w.textContent = s; }
  }
  function setComposer(doc, s) {
    const root = doc.documentElement;
    const idf = ensure(root, 'identification', ORDER);
    let c = idf.querySelector(':scope > creator[type="composer"]');
    if (!c) { c = doc.createElement('creator'); c.setAttribute('type', 'composer'); idf.insertBefore(c, idf.firstChild); }
    c.textContent = s;
    for (const cr of root.querySelectorAll(':scope > credit')) if (cr.querySelector('credit-type')?.textContent === 'composer') { const w = cr.querySelector('credit-words'); if (w) w.textContent = s; }
  }
  function setPartName(doc, i, s) {
    const sp = scoreParts(doc)[i];
    if (!sp) return;
    const n = ensure(sp, 'part-name');
    n.textContent = s;
    n.removeAttribute('print-object');
  }

  self.MusicXML = { read, parse, serialize, info, kindOf, setTitle, setComposer, setPartName, _: { kids, kid, txt, partEls, scoreParts, ensure, err } };
})();
