/* GateCraft: pointer/keyboard interaction, history, inspector and toolbar wiring. */
(function (GC) {
  'use strict';

  const G = GC.Graph, R = GC.Render, Sim = GC.Sim;
  const CELL = GC.CELL;
  const $ = (s) => document.querySelector(s);
  const svg = $('#board');

  const S = { armed: null, pending: null, selected: null, drag: null, toolDrag: null, suppressClick: false };

  /* ---------- toast ---------- */
  let toastTimer = null;
  function toast(msg, isError) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.toggle('error', !!isError);
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }

  /* ---------- undo / redo (snapshots of the layout JSON) ---------- */
  const History = {
    stack: [], i: -1,
    push() {
      const s = JSON.stringify(GC.serialize({ noTick: true }));
      if (this.stack[this.i] === s) return;
      this.stack = this.stack.slice(0, this.i + 1);
      this.stack.push(s);
      if (this.stack.length > 120) this.stack.shift();
      this.i = this.stack.length - 1;
      this.sync();
    },
    move(dir) {
      const j = this.i + dir;
      if (j < 0 || j >= this.stack.length) return;
      this.i = j;
      cancelPending();
      GC.deserialize(JSON.parse(this.stack[j]), { keepCounters: true, keepTick: true });
      if (S.selected && !G.gates.has(S.selected)) S.selected = null;
      R.selectedId = S.selected;
      R.renderAll();
      refreshAll();
      GC.saveLocal();
    },
    sync() {
      $('#btnUndo').disabled = this.i <= 0;
      $('#btnRedo').disabled = this.i >= this.stack.length - 1;
    },
  };

  // Call after any structural change the user made.
  function commit() {
    History.push();
    GC.saveLocal();
    refreshStats();
  }

  /* ---------- UI refresh ---------- */
  function refreshStats() {
    $('#tickCount').textContent = G.tick;
    $('#gateCount').textContent = G.gates.size;
    $('#wireCount').textContent = G.wires.size;
  }
  function refreshPlay() {
    const b = $('#btnPlay');
    b.classList.toggle('paused', !Sim.playing);
    b.setAttribute('aria-label', Sim.playing ? 'Pause simulation' : 'Play simulation');
  }
  function refreshAll() {
    refreshStats();
    refreshPlay();
    refreshInspector();
    History.sync();
  }

  function refreshInspector() {
    const box = $('#inspector');
    const g = S.selected && G.gates.get(S.selected);
    box.textContent = '';
    if (!g) {
      box.innerHTML = '<h2>Build a circuit</h2>' +
        '<p>Pick a part on the left, then click the board to place it. Click an output pin, then an input pin to wire them. Click a wire to cut it. Right-click a part to remove it.</p>';
      return;
    }
    const def = GC.GATES[g.type];
    const h = document.createElement('h2');
    h.textContent = def.name;
    const small = document.createElement('small');
    small.textContent = g.id;
    h.appendChild(small);
    box.appendChild(h);

    const row = (labelText, control) => {
      const r = document.createElement('div');
      r.className = 'row';
      const l = document.createElement('label');
      l.textContent = labelText;
      r.appendChild(l);
      r.appendChild(control);
      box.appendChild(r);
      return r;
    };

    if (g.type === 'TOGGLE' || g.type === 'LED' || g.type === 'CLOCK' || def.kind === 'logic') {
      const input = document.createElement('input');
      input.type = 'text';
      input.maxLength = 8;
      input.value = g.label;
      input.setAttribute('aria-label', 'Label');
      input.addEventListener('input', () => { g.label = input.value.slice(0, 8); R.setLabel(g); });
      input.addEventListener('change', commit);
      row('Label', input);
    }
    if (g.type === 'CLOCK') {
      const num = document.createElement('input');
      num.type = 'number';
      num.min = GC.MIN_PERIOD; num.max = GC.MAX_PERIOD; num.step = 1;
      num.value = g.period;
      num.setAttribute('aria-label', 'Period in ticks');
      num.addEventListener('change', () => { g.period = GC.clampPeriod(num.value); num.value = g.period; R.paint(); commit(); });
      row('Period (ticks)', num);
    }

    const actions = document.createElement('div');
    actions.className = 'actions';
    if (g.type === 'TOGGLE') {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn';
      b.textContent = g.value ? 'Switch to 0' : 'Switch to 1';
      b.addEventListener('click', () => { flipToggle(g); refreshInspector(); });
      actions.appendChild(b);
    }
    const del = document.createElement('button');
    del.type = 'button'; del.className = 'btn danger';
    del.textContent = 'Delete part';
    del.addEventListener('click', () => deleteGate(g.id));
    actions.appendChild(del);
    box.appendChild(actions);
  }

  function select(id) {
    S.selected = id;
    R.setSelected(id);
    refreshInspector();
  }

  /* ---------- edits ---------- */
  function flipToggle(g) {
    GC.setToggle(g, g.value ? 0 : 1);
    R.paint();
    GC.saveLocal();
  }

  function deleteGate(id) {
    const g = G.gates.get(id);
    if (!g) return;
    if (S.pending && G.parsePin(S.pending).gateId === id) cancelPending();
    const res = G.deleteGate(id);          // state: gate + attached wires + indexes
    R.removeGate(id, res.wireIds);         // screen: gate node + attached wire nodes
    if (S.selected === id) { S.selected = null; refreshInspector(); }
    commit();
    const n = res.wireIds.length;
    toast(`Removed ${GC.GATES[g.type].name} and ${n} wire${n === 1 ? '' : 's'}.`);
  }

  function deleteWire(id) {
    if (!G.deleteWire(id)) return;
    R.removeWire(id);
    commit();
  }

  function placeAt(type, p, keepArmed) {
    const d = GC.GATES[type];
    const x = GC.clamp(GC.snap(p.x - d.w * CELL / 2), 0, GC.W - d.w * CELL);
    const y = GC.clamp(GC.snap(p.y - d.h * CELL / 2), 0, GC.H - d.h * CELL);
    if (G.overlaps(type, x, y)) { toast('That spot is taken. Try a free cell.', true); return false; }
    const g = G.addGate(type, x, y);
    R.addGate(g);
    R.paint();
    select(g.id);
    commit();
    if (!keepArmed) setArmed(null);
    return true;
  }

  function setArmed(type) {
    S.armed = type;
    document.querySelectorAll('.tool').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.type === type)));
    svg.classList.toggle('armed', !!type);
    if (!type) R.hideGhost();
    if (type) cancelPending();
  }

  /* ---------- wiring ---------- */
  function cancelPending() {
    S.pending = null;
    R.clearPending();
  }
  function onPin(pin) {
    if (!S.pending) {
      S.pending = pin;
      R.markPin(pin, true);
      return;
    }
    if (S.pending === pin) { cancelPending(); return; }
    const res = G.connect(S.pending, pin);
    cancelPending();
    if (res.error) { toast(res.error, true); return; }
    if (res.replaced) R.removeWire(res.replaced);
    R.addWire(res.wire);
    R.paint();
    commit();
  }

  /* ---------- pointer handling ---------- */
  svg.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const pinEl = e.target.closest('[data-pin]');
    const wireEl = e.target.closest('[data-wire]');
    const gateEl = e.target.closest('[data-gate]');

    if (pinEl) { onPin(pinEl.dataset.pin); return; }
    if (S.armed && !wireEl) { placeAt(S.armed, R.toBoard(e), e.shiftKey); return; }
    if (wireEl) { deleteWire(wireEl.dataset.wire); return; }
    if (gateEl) { beginDrag(e, gateEl.dataset.gate); return; }
    cancelPending();
    select(null);
  });

  function beginDrag(e, id) {
    const g = G.gates.get(id);
    if (!g) return;
    const p = R.toBoard(e);
    S.drag = { id, offX: p.x - g.x, offY: p.y - g.y, startX: g.x, startY: g.y, cx: e.clientX, cy: e.clientY, moved: false };
    try { svg.setPointerCapture(e.pointerId); } catch (_) { /* not fatal */ }
    select(id);
  }

  svg.addEventListener('pointermove', (e) => {
    const p = R.toBoard(e);
    if (S.drag) {
      const d = S.drag;
      if (!d.moved && Math.hypot(e.clientX - d.cx, e.clientY - d.cy) < 4) return;
      d.moved = true;
      const g = G.gates.get(d.id);
      const def = GC.GATES[g.type];
      g.x = GC.clamp(GC.snap(p.x - d.offX), 0, GC.W - def.w * CELL);
      g.y = GC.clamp(GC.snap(p.y - d.offY), 0, GC.H - def.h * CELL);
      R.moveGate(g);
      R.updateAllWires();
      R.setBad(g.id, G.overlaps(g.type, g.x, g.y, g.id));
      return;
    }
    if (S.pending) {
      const a = G.pinPos(S.pending);
      if (a) R.setPending(a, p);
    }
    if (S.armed) {
      const d = GC.GATES[S.armed];
      const x = GC.clamp(GC.snap(p.x - d.w * CELL / 2), 0, GC.W - d.w * CELL);
      const y = GC.clamp(GC.snap(p.y - d.h * CELL / 2), 0, GC.H - d.h * CELL);
      R.showGhost(S.armed, x, y, !G.overlaps(S.armed, x, y));
    }
  });

  function endDrag(cancelled) {
    const d = S.drag;
    if (!d) return;
    S.drag = null;
    const g = G.gates.get(d.id);
    if (!g) return;
    if (!d.moved) {
      if (g.type === 'TOGGLE' && !cancelled) { flipToggle(g); refreshInspector(); }
      return;
    }
    if (cancelled || G.overlaps(g.type, g.x, g.y, g.id)) {
      g.x = d.startX; g.y = d.startY;
      R.moveGate(g);
      R.updateAllWires();
      R.setBad(g.id, false);
      if (!cancelled) toast('That spot is taken, so the part went back.', true);
      return;
    }
    R.setBad(g.id, false);
    commit();
  }
  svg.addEventListener('pointerup', () => endDrag(false));
  svg.addEventListener('pointercancel', () => endDrag(true));
  svg.addEventListener('pointerleave', () => { if (!S.drag) R.hideGhost(); });

  svg.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const wireEl = e.target.closest('[data-wire]');
    const gateEl = e.target.closest('[data-gate]');
    if (gateEl) deleteGate(gateEl.dataset.gate);
    else if (wireEl) deleteWire(wireEl.dataset.wire);
    else { setArmed(null); cancelPending(); }
  });

  /* ---------- palette: click to arm, or drag onto the board ---------- */
  document.querySelectorAll('.tool').forEach((btn) => {
    btn.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return;
      S.toolDrag = { type: btn.dataset.type, x: e.clientX, y: e.clientY, moved: false };
    });
    btn.addEventListener('click', () => {
      if (S.suppressClick) return;
      setArmed(S.armed === btn.dataset.type ? null : btn.dataset.type);
    });
  });
  window.addEventListener('pointermove', (e) => {
    const d = S.toolDrag;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) d.moved = true;
    if (d.moved && overBoard(e)) {
      const p = R.toBoard(e), def = GC.GATES[d.type];
      const x = GC.clamp(GC.snap(p.x - def.w * CELL / 2), 0, GC.W - def.w * CELL);
      const y = GC.clamp(GC.snap(p.y - def.h * CELL / 2), 0, GC.H - def.h * CELL);
      R.showGhost(d.type, x, y, !G.overlaps(d.type, x, y));
    } else if (d.moved) R.hideGhost();
  });
  window.addEventListener('pointerup', (e) => {
    const d = S.toolDrag;
    S.toolDrag = null;
    if (!d || !d.moved) return;
    R.hideGhost();
    S.suppressClick = true;
    setTimeout(() => { S.suppressClick = false; }, 0);
    if (overBoard(e)) placeAt(d.type, R.toBoard(e), false);
  });
  function overBoard(e) {
    const r = svg.getBoundingClientRect();
    return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  }

  /* ---------- keyboard ---------- */
  window.addEventListener('keydown', (e) => {
    const tag = (e.target.tagName || '').toLowerCase();
    const typing = tag === 'input' || tag === 'textarea';
    const mod = e.ctrlKey || e.metaKey;

    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); History.move(e.shiftKey ? 1 : -1); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); History.move(1); return; }
    if (typing || mod) return;

    if (e.key === 'Escape') { setArmed(null); cancelPending(); select(null); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && S.selected) { e.preventDefault(); deleteGate(S.selected); return; }
    if (e.key === ' ' && tag !== 'button') { e.preventDefault(); Sim.toggle(); return; }
    if (e.key.toLowerCase() === 'n') { Sim.step(); }
  });

  /* ---------- toolbar ---------- */
  $('#btnPlay').addEventListener('click', () => Sim.toggle());
  $('#btnStep').addEventListener('click', () => { Sim.stop(); Sim.step(); });
  $('#speed').addEventListener('input', (e) => {
    Sim.setSpeed(e.target.value);
    $('#speedVal').textContent = Sim.speed + '/s';
  });
  $('#btnUndo').addEventListener('click', () => History.move(-1));
  $('#btnRedo').addEventListener('click', () => History.move(1));
  $('#btnExport').addEventListener('click', () => { GC.exportFile(); toast('Circuit exported as JSON.'); });
  $('#btnImport').addEventListener('click', () => $('#fileInput').click());
  $('#btnClear').addEventListener('click', () => {
    cancelPending(); setArmed(null); S.selected = null;
    GC.deserialize({ gates: [], wires: [] });
    R.selectedId = null;
    R.renderAll(); refreshAll(); commit();
    toast('Board cleared. Press Ctrl+Z to bring it back.');
  });

  $('#fileInput').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onerror = () => toast('Could not read that file.', true);
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result));
        cancelPending(); setArmed(null); S.selected = null; R.selectedId = null;
        const info = GC.deserialize(data);
        R.renderAll(); refreshAll(); commit();
        toast(`Imported ${info.gates} parts and ${info.wires} wires` + (info.skipped ? `, skipped ${info.skipped} invalid entries.` : '.'));
      } catch (err) {
        toast(err instanceof SyntaxError ? 'That file is not valid JSON.' : err.message, true);
      }
    };
    reader.readAsText(file);
  });

  function applyPreset(name, silent) {
    const p = GC.PRESETS[name];
    if (!p) return;
    cancelPending(); setArmed(null); S.selected = null; R.selectedId = null;
    GC.deserialize(JSON.parse(JSON.stringify(p.data)));
    R.renderAll(); refreshAll(); commit();
    if (!silent) toast(`Loaded ${p.title.toLowerCase()}.`);
  }
  document.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => applyPreset(b.dataset.preset)));

  /* ---------- simulation hooks ---------- */
  Sim.onTick = () => { R.paint(); $('#tickCount').textContent = G.tick; };
  Sim.onState = refreshPlay;

  setInterval(() => { if (Sim.playing) GC.saveLocal(); }, 2000);
  window.addEventListener('pagehide', GC.saveLocal);

  /* ---------- boot ---------- */
  R.init(svg);
  if (GC.loadLocal()) {
    R.renderAll();
    refreshAll();
    History.push();
  } else {
    applyPreset('sr', true);
  }
  Sim.start();

})(window.GC);
