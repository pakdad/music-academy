// The music stand's player, for a score drawn by OpenSheetMusicDisplay (OSMD).
//
//   const tl = StandPlay.timeline(osmd)
//     every note in playing order with repeats, endings and jumps played out, in seconds at the written tempo:
//     tl.steps [{ i, ts, sec, m, rel, occ, bpm }]   a moment where something starts (ts in whole notes, enrolled)
//     tl.notes [{ i, step, part, staff, tab, midi, len, sec, end, note }]   note: OSMD's Note (for its drawing)
//     tl.occs  [{ i, m, number, ts, sec, dur, endTs, endSec, num, den, step }]   each bar as it is played
//   const geo = StandPlay.geometry(osmd, tl, wrap)   where the cursor goes: geo.at(step) → { x, top, bottom, sys } (px in wrap)
//   const run = StandPlay.start({ tl, mode: 'listen' | 'play' | 'wait', ... })   see start() below
//   run.stop() · run.input({ midi, time }) · run.pos() → piece seconds
(function () {
  const EPS = 1e-6;
  const SPW = 240; // seconds per whole note at 1 bpm (quarter notes per minute)

  // ---------- the timeline ----------
  function timeline(osmd) {
    const sheet = osmd.Sheet;
    const insts = sheet.Instruments;
    const instIdx = new Map(insts.map((x, i) => [x, i]));
    const it = sheet.MusicPartManager.getIterator();
    const steps = [], notes = [], occs = [];
    let sec = 0, prevTs = 0, bpm = it.CurrentBpm > 0 ? it.CurrentBpm : 100, lastRel = -1, guard = 0;
    while (!it.EndReached && guard++ < 300000) {
      const ts = it.CurrentEnrolledTimestamp.RealValue;
      sec += Math.max(0, ts - prevTs) * SPW / bpm;
      prevTs = ts;
      if (it.CurrentBpm > 0) bpm = it.CurrentBpm;
      const m = it.CurrentMeasureIndex, rel = it.CurrentRelativeInMeasureTimestamp.RealValue;
      const sm = sheet.SourceMeasures[m];
      const last = occs[occs.length - 1];
      if (!last || last.m !== m || rel < lastRel - EPS) {
        const tsig = sm.ActiveTimeSignature;
        const num = tsig ? tsig.Numerator : 4, den = tsig ? tsig.Denominator : 4;
        const no = Number.isFinite(sm.MeasureNumberXML) ? sm.MeasureNumberXML : sm.MeasureNumber;
        occs.push({ i: occs.length, m, number: no, ts: ts - rel, sec: sec - rel * SPW / bpm, dur: sm.Duration.RealValue, num, den, step: steps.length });
      }
      lastRel = rel;
      const step = { i: steps.length, ts, sec, m, rel, occ: occs.length - 1, bpm };
      for (const ve of it.CurrentVoiceEntries) {
        if (ve.IsGrace) continue;
        for (const n of ve.Notes) {
          if (n.isRest() || !n.Pitch || n.IsCueNote) continue;
          const tie = n.NoteTie;
          if (tie && tie.StartNote && tie.StartNote !== n) continue; // the rest of a tied note: already sounding
          const staff = n.ParentStaff, inst = staff.ParentInstrument;
          const len = (tie && tie.StartNote === n ? tie.Duration : n.Length).RealValue;
          notes.push({ i: notes.length, step: step.i, part: instIdx.get(inst), staff: inst.Staves.indexOf(staff), tab: !!staff.isTab,
            midi: n.Pitch.getHalfTone() + 12 + (inst.PlaybackTranspose || 0), len, ts, sec, end: sec + len * SPW / bpm, note: n });
        }
      }
      steps.push(step);
      it.moveToNext();
    }
    const lastOcc = occs[occs.length - 1];
    const endTs = lastOcc ? Math.max(lastOcc.ts + lastOcc.dur, ...notes.slice(-8).map(n => n.ts + n.len)) : 0;
    const secAt = ts => {
      let lo = 0, hi = steps.length - 1;
      if (hi < 0) return 0;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (steps[mid].ts <= ts + EPS) lo = mid; else hi = mid - 1; }
      const s = steps[lo];
      return s.sec + (ts - s.ts) * SPW / s.bpm;
    };
    occs.forEach((o, i) => { o.endTs = i + 1 < occs.length ? occs[i + 1].ts : endTs; o.endSec = secAt(o.endTs); o.bpm = steps[o.step] ? steps[o.step].bpm : bpm; });
    const parts = insts.map(inst => ({ name: inst.Name, staves: inst.Staves.length, tabs: inst.Staves.map(s => !!s.isTab) }));
    return { steps, notes, occs, parts, end: { ts: endTs, sec: secAt(endTs) }, secAt };
  }

  // the clicks of a bar: [{ sec, level }] (2 on the downbeat, 1 on a beat); a pickup counts from its end
  function beats(o) {
    const compound = o.den === 8 && o.num % 3 === 0 && o.num > 3;
    const len = compound ? 3 / 8 : 1 / o.den;
    const n = Math.max(1, Math.round(o.dur / len));
    const full = Math.abs(o.dur - o.num / o.den) < EPS;
    const out = [];
    const spw = (o.endSec - o.sec) / Math.max(EPS, o.endTs - o.ts);
    for (let j = 0; j < n; j++) {
      const ts = o.dur - (n - j) * len;
      if (ts < -EPS) continue;
      out.push({ sec: o.sec + ts * spw, level: j === 0 && full ? 2 : 1 });
    }
    return out;
  }

  // ---------- where the cursor goes ----------
  function geometry(osmd, tl, wrap) {
    const gs = osmd.GraphicSheet;
    const unit = 10 * osmd.Zoom;
    const svg = wrap.querySelector('svg');
    const wr = wrap.getBoundingClientRect(), pr = svg ? svg.getBoundingClientRect() : wr;
    const ox = pr.left - wr.left, oy = pr.top - wr.top;
    const cache = new Map();
    function at(i) {
      if (cache.has(i)) return cache.get(i);
      const s = tl.steps[i];
      let g = null;
      if (s) {
        const gms = (gs.MeasureList[s.m] || []).filter(gm => gm && gm.ParentMusicSystem);
        if (gms.length) {
          let x = null;
          for (const gm of gms) {
            const se = gm.staffEntries.find(e => Math.abs(e.relInMeasureTimestamp.RealValue - s.rel) < EPS);
            if (se) { x = gm.PositionAndShape.AbsolutePosition.x + se.PositionAndShape.RelativePosition.x; break; }
          }
          const gm = gms[0], ps = gm.PositionAndShape;
          if (x === null) {
            const begin = gm.beginInstructionsWidth || 0, dur = tl.occs[s.occ].dur || 1;
            x = ps.AbsolutePosition.x + begin + (ps.Size.width - begin) * Math.min(1, s.rel / dur);
          }
          const sys = gm.ParentMusicSystem, lines = sys.StaffLines;
          const top = lines.length ? lines[0].PositionAndShape.AbsolutePosition.y : ps.AbsolutePosition.y;
          const bottom = lines.length ? lines[lines.length - 1].PositionAndShape.AbsolutePosition.y + 4 : top + 4;
          g = { x: ox + x * unit, top: oy + (top - 2) * unit, bottom: oy + (bottom + 2) * unit, sys };
        }
      }
      cache.set(i, g);
      return g;
    }
    // the bar under a point (px in wrap): the step at or left of it in that line
    function stepAt(px, py, prefer = 0) {
      let best = null;
      for (let i = 0; i < tl.steps.length; i++) {
        const g = at(i);
        if (!g || py < g.top - 12 || py > g.bottom + 12 || g.x > px + 6) continue;
        const better = !best || g.x > best.g.x + 0.5 || (Math.abs(g.x - best.g.x) <= 0.5 && best.i < prefer && i >= prefer);
        if (better) best = { i, g };
      }
      return best ? best.i : null;
    }
    return { at, stepAt, unit };
  }

  // ---------- sound ----------
  const VOICES = {
    piano: (m, o) => Sound.note(m, o),
    guitar: (m, o) => Sound.pluck(m, { ...o, dur: Math.min(3, o.dur + 0.3) }),
    bass: (m, o) => Sound.pluck(m, { ...o, vel: o.vel * 1.2, dur: Math.min(3, o.dur + 0.2) }),
    melody: (m, o) => Sound.tone(m, o),
  };
  const play = (sound, midi, o) => { const v = VOICES[sound]; if (v) v(midi, o); };

  // what the microphone should hear for these notes: each with its first six harmonics (see Guitar.template)
  function template(midis) {
    const v = Array(12).fill(0);
    for (const m of midis) for (let h = 1; h <= 6; h++) v[((m + Math.round(12 * Math.log2(h))) % 12 + 12) % 12] += Math.pow(0.75, 2 * (h - 1));
    return v;
  }

  // ---------- playing and practising ----------
  // o: {
  //   tl, mode: 'listen' | 'play' | 'wait', from: step index, until: step index (exclusive) or null, loop: true to go round
  //   tempo: 1 = as written, parts: [{ sound, vol, mine, staves: 'all' | 'upper' | 'lower' }], transpose: semitones
  //   metronome, guide (my notes sound quietly too), instrument: 'piano' | 'guitar', latency (ms, the input's delay)
  //   onPos(stepIndex), onMark(note, cls), onWait(midis | null), onCount(n | 0), onEnd(result), onWrong(midi)
  // }
  function start(o) {
    const { tl } = o;
    const f = o.tempo || 1, tr = o.transpose || 0;
    const parts = o.parts;
    const tabOnly = tl.parts.map(p => p.tabs.every(Boolean));
    const usable = n => !n.tab || tabOnly[n.part];
    const isMine = n => {
      const p = parts[n.part];
      if (!p || !p.mine || o.mode === 'listen' || !usable(n)) return false;
      return p.staves === 'upper' ? n.staff === 0 : p.staves === 'lower' ? n.staff >= 1 : true;
    };
    const sounds = n => {
      const p = parts[n.part];
      if (!p || p.sound === 'off' || !(p.vol > 0) || !usable(n)) return false;
      return !isMine(n) || o.guide;
    };
    const vel = n => Math.min(1, 0.55 * parts[n.part].vol * (isMine(n) ? 0.6 : 1));
    const fromStep = Math.max(0, Math.min(o.from || 0, tl.steps.length - 1));
    const untilStep = o.until != null ? Math.min(o.until, tl.steps.length) : tl.steps.length;
    const a = tl.steps[fromStep] ? tl.steps[fromStep].sec : 0;
    const b = untilStep < tl.steps.length ? tl.steps[untilStep].sec : tl.end.sec;
    const notes = tl.notes.filter(n => n.step >= fromStep && n.step < untilStep);
    const mine = notes.filter(isMine);
    const ctx = Sound.context();
    let stopped = false, raf = 0, timer = 0;
    const res = { mode: o.mode, total: 0, hit: 0, onTime: 0, offsets: [], wrong: 0, steps: 0, clean: 0, rounds: 0, t0: performance.now() };
    const stepOfSec = sec => { let i = fromStep; while (i + 1 < untilStep && tl.steps[i + 1].sec <= sec + EPS) i++; return i; };

    // ----- listen and play along: notes scheduled ahead on the audio clock, one pass ("segment") after another -----
    if (o.mode !== 'wait') {
      const lead = 0.12;
      let countIn = 0;
      if (o.mode === 'play') { // a full bar to count in, also before a pickup
        const occ = tl.occs[tl.steps[fromStep].occ], len = occ.num / occ.den;
        const barSec = len * SPW / (tl.steps[fromStep].bpm || 100);
        const bs = beats({ num: occ.num, den: occ.den, dur: len, ts: 0, endTs: len, sec: 0, endSec: barSec });
        countIn = barSec / f;
        bs.forEach((x, j) => Sound.click(ctx.currentTime + lead + x.sec / f, j === 0 ? 2 : 1, 1));
      }
      const segs = [{ t0: ctx.currentTime + lead + countIn, a }];
      const segEnd = s => s.t0 + (b - s.a) / f;
      let schedSeg = 0, ni = 0, bi = 0;
      const clicks = tl.occs.filter(x => x.endSec > a + EPS && x.sec < b - EPS).flatMap(beats).filter(x => x.sec >= a - EPS && x.sec < b - EPS);
      const expected = [];
      function schedule() {
        const horizon = ctx.currentTime + 0.35;
        for (;;) {
          const s = segs[schedSeg];
          // the clicks go first and on their own: the next note may be far beyond the horizon while a beat is due
          for (; bi < clicks.length; bi++) {
            const when = s.t0 + (clicks[bi].sec - s.a) / f;
            if (when > horizon) break;
            if (o.metronome) Sound.click(when, clicks[bi].level, 1);
          }
          for (; ni < notes.length; ni++) {
            const n = notes[ni], when = s.t0 + (n.sec - s.a) / f;
            if (when > horizon) return;
            const dur = Math.max(0.05, (Math.min(n.end, b) - n.sec) / f * 0.96);
            if (sounds(n)) play(parts[n.part].sound, n.midi + tr, { when, dur, vel: vel(n) });
            if (isMine(n)) expected.push({ n, when, midi: n.midi + tr, done: false, seg: schedSeg });
          }
          if (bi < clicks.length || !o.loop || b - a < 0.05) return;
          segs.push({ t0: segEnd(s), a });
          schedSeg++; ni = 0; bi = 0;
        }
      }
      // what is heard now, as piece seconds; null before the start
      const heardNow = () => ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
      const pieceAt = t => {
        for (let k = segs.length - 1; k >= 0; k--) if (t >= segs[k].t0) return { sec: segs[k].a + (t - segs[k].t0) * f, seg: k };
        return null;
      };
      const audioOfPerf = p => { const t = ctx.currentTime; return t + (p - Sound.perfAt(t)) / 1000; };
      const msBeat = 60000 / (tl.steps[fromStep] ? tl.steps[fromStep].bpm : 100) / f;
      const win = Math.min(300, Math.max(120, 0.45 * msBeat)) / 1000, good = Math.max(45, 0.1 * msBeat) / 1000;
      const groups = new Map(); // step → expected of the step (guitar chords are judged together)
      function settle(x, cls) { x.done = true; o.onMark && o.onMark(x.n, cls); }
      let lastSeg = 0;
      // the guitar's strums are judged by their sound a moment after the strum (the page reads 260 ms of it): wait that long too
      const grace = o.instrument === 'guitar' ? 0.35 : 0;
      function judgeMissed(now) {
        for (const x of expected) if (!x.done && x.when < now - win - grace) { res.total++; settle(x, 'bad'); }
      }
      function hitAt(t, test) {
        let best = null;
        for (const x of expected) if (!x.done && Math.abs(t - x.when) <= win && test(x) && (!best || Math.abs(t - x.when) < Math.abs(t - best.when))) best = x;
        return best;
      }
      function scoreHit(x, t) {
        const off = t - x.when;
        res.total++; res.hit++; res.offsets.push(off * 1000);
        if (Math.abs(off) <= good) res.onTime++;
        settle(x, Math.abs(off) <= good ? 'good' : 'off');
      }
      res.flush = () => judgeMissed(Infinity);
      timer = setInterval(() => { if (!stopped) schedule(); }, 30);
      schedule();
      const loop = () => {
        if (stopped) return;
        const now = heardNow(), p = pieceAt(now);
        if (!p) { o.onCount && o.onCount(Math.ceil((segs[0].t0 - now) / ((60 / (tl.steps[fromStep].bpm || 100)) / f))); }
        else {
          if (p.seg !== lastSeg) { lastSeg = p.seg; res.rounds++; o.onRound && o.onRound(res.rounds); }
          o.onCount && o.onCount(0);
          if (p.sec < b) o.onPos && o.onPos(stepOfSec(p.sec), p.sec);
          if (o.mode === 'play') judgeMissed(ctx.currentTime);
          if (!o.loop && p.sec >= b + 0.3) { finish(); return; }
        }
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
      const run = {
        pos: () => { const p = pieceAt(heardNow()); return p ? p.sec : a; },
        input(ev) {
          if (stopped || o.mode !== 'play') return;
          const t = audioOfPerf(ev.time - (o.latency || 0));
          if (ev.chroma) { // a strum: every note of the step nearest in time, judged by its sound
            const x0 = hitAt(t, x => true);
            if (!x0) { res.wrong++; o.onWrong && o.onWrong(null); return; }
            const xs = expected.filter(x => !x.done && x.n.step === x0.n.step && x.seg === x0.seg);
            const ok = Guitar.similarity(ev.chroma, template(xs.map(x => x.midi))) >= 0.7;
            if (ok) xs.forEach(x => scoreHit(x, t)); else { res.wrong++; o.onWrong && o.onWrong(null); }
            return;
          }
          const pcOnly = o.instrument === 'guitar';
          const x = hitAt(t, x => pcOnly ? (x.midi - ev.midi) % 12 === 0 : x.midi === ev.midi);
          if (!x) { res.wrong++; o.onWrong && o.onWrong(ev.midi); return; }
          scoreHit(x, t);
        },
        stop,
        metronome: on => { o.metronome = on; },
        chordAt: t => { const x = hitAt(audioOfPerf(t), () => true); return x ? expected.filter(y => !y.done && y.n.step === x.n.step && y.seg === x.seg).length : 0; },
      };
      return run;
    }

    // ----- wait for me: the clock runs to the next notes of mine and waits there until they are played -----
    const mineSteps = [...new Set(mine.map(n => n.step))].sort((x, y) => x - y).map(step => {
      const ns = mine.filter(n => n.step === step);
      return { step, sec: tl.steps[step].sec, notes: ns, need: new Set(ns.map(n => n.midi + tr)) };
    });
    let pos = a, last = performance.now(), k = 0, waiting = null, got = new Set(), slipped = false, ni = 0;
    const others = notes.filter(n => !isMine(n));
    res.steps = mineSteps.length;
    function soundUpTo(sec, inclusive) {
      for (; ni < others.length; ni++) {
        const n = others[ni];
        if (n.sec > sec + EPS || (!inclusive && n.sec > sec - EPS)) break;
        if (sounds(n)) play(parts[n.part].sound, n.midi + tr, { dur: Math.max(0.05, (n.end - n.sec) / f * 0.96), vel: vel(n) });
      }
    }
    function arrive(ms) {
      waiting = ms; got = new Set(); slipped = false;
      for (const n of ms.notes) o.onMark && o.onMark(n, 'cur');
      o.onWait && o.onWait([...ms.need]);
    }
    function done() {
      const ms = waiting;
      for (const n of ms.notes) o.onMark && o.onMark(n, slipped ? 'off' : 'good');
      if (!slipped) res.clean++;
      soundUpTo(ms.sec, true);
      waiting = null; k++;
      o.onWait && o.onWait(null);
      last = performance.now();
    }
    const loop = () => {
      if (stopped) return;
      const now = performance.now();
      if (!waiting) {
        const target = pos + (now - last) / 1000 * f;
        const next = mineSteps[k];
        if (next && target >= next.sec - EPS) { soundUpTo(next.sec, false); pos = next.sec; arrive(next); }
        else { soundUpTo(target, false); pos = Math.min(target, b); }
        if (!next && pos >= b - EPS) {
          if (o.loop && mineSteps.length) { pos = a; k = 0; ni = 0; res.rounds++; o.onRound && o.onRound(res.rounds); }
          else { finish(); return; }
        }
      }
      last = now;
      o.onPos && o.onPos(stepOfSec(pos), pos);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return {
      pos: () => pos,
      input(ev) {
        if (stopped || !waiting) { if (!stopped && !ev.chroma && ev.midi != null && o.instrument !== 'guitar') { res.wrong++; o.onWrong && o.onWrong(ev.midi); } return; }
        if (ev.chroma) {
          if (Guitar.similarity(ev.chroma, template([...waiting.need])) >= 0.65) done();
          else { res.wrong++; slipped = true; o.onWrong && o.onWrong(null); }
          return;
        }
        const pcOnly = o.instrument === 'guitar';
        const match = [...waiting.need].find(m => pcOnly ? (m - ev.midi) % 12 === 0 : m === ev.midi);
        if (match === undefined) { res.wrong++; slipped = true; o.onWrong && o.onWrong(ev.midi); return; }
        got.add(match);
        if ([...waiting.need].every(m => got.has(m))) done();
      },
      waitingFor: () => (waiting ? waiting.need.size : 0),
      need: () => (waiting ? [...waiting.need] : null),
      stop,
    };

    function stop() {
      if (stopped) return;
      stopped = true;
      cancelAnimationFrame(raf);
      clearInterval(timer);
      o.onWait && o.onWait(null);
      o.onCount && o.onCount(0);
    }
    function finish() {
      if (res.flush) res.flush();
      stop();
      res.secs = (performance.now() - res.t0) / 1000;
      o.onEnd && o.onEnd(res);
    }
  }

  self.StandPlay = { timeline, geometry, beats, start, template, VOICES };
})();
