/* GateCraft: SVG rendering. Structure is built on change; values are painted every tick. */
(function (GC) {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const G = GC.Graph;
  const CELL = GC.CELL;

  const el = (name, attrs, parent) => {
    const n = document.createElementNS(NS, name);
    if (attrs) for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  };

  const pathFor = (a, b) => {
    const dx = Math.max(60, Math.abs(b.x - a.x) / 2);
    return `M${a.x} ${a.y}C${a.x + dx} ${a.y} ${b.x - dx} ${b.y} ${b.x} ${b.y}`;
  };

  const R = GC.Render = {
    svg: null,
    layers: {},
    gateEls: new Map(),
    wireEls: new Map(),
    selectedId: null,
    ghost: null,
    pendingPath: null,
    pendingPin: null,

    init(svg) {
      this.svg = svg;
      svg.setAttribute('viewBox', `0 0 ${GC.W} ${GC.H}`);
      svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
      const defs = el('defs', null, svg);
      const pat = el('pattern', { id: 'grid', width: CELL, height: CELL, patternUnits: 'userSpaceOnUse' }, defs);
      el('path', { class: 'grid-line', d: `M${CELL} 0H0V${CELL}` }, pat);
      el('rect', { width: GC.W, height: GC.H, fill: 'url(#grid)' }, svg);
      el('rect', { class: 'board-edge', x: 1, y: 1, width: GC.W - 2, height: GC.H - 2, rx: 6 }, svg);
      this.layers.wires = el('g', { class: 'layer-wires' }, svg);
      this.layers.nodes = el('g', { class: 'layer-nodes' }, svg);
      this.layers.overlay = el('g', { class: 'layer-overlay' }, svg);
    },

    /* ---- full rebuild (import, undo, preset) ---- */
    renderAll() {
      this.layers.wires.textContent = '';
      this.layers.nodes.textContent = '';
      this.gateEls.clear();
      this.wireEls.clear();
      this.clearPending();
      this.hideGhost();
      for (const g of G.gates.values()) this.addGate(g);
      for (const w of G.wires.values()) this.addWire(w);
      if (this.selectedId && !G.gates.has(this.selectedId)) this.selectedId = null;
      this.setSelected(this.selectedId);
      this.paint();
    },

    /* Standard distinctive-shape logic symbols inside a 120x80 box; pins stay at x=0 / x=120. */
    drawSymbol(type, root, w, h) {
      const AND = 'M12 0H52A40 40 0 0 1 52 80H12Z';
      const OR = 'M16 0H48Q92 0 102 40Q92 80 48 80H16Q36 40 16 0Z';
      const ORS = 'M16 0H48Q84 0 94 40Q84 80 48 80H16Q36 40 16 0Z';
      const line = (d) => el('path', { class: 'lead', d }, root);
      const ins2 = (x) => { line(`M0 20H${x}`); line(`M0 60H${x}`); };
      if (type === 'AND') { ins2(12); el('path', { class: 'body', d: AND }, root); line('M92 40H120'); }
      else if (type === 'NAND') { ins2(12); el('path', { class: 'body', d: AND }, root); el('circle', { class: 'body bub', cx: 99, cy: 40, r: 7 }, root); line('M106 40H120'); }
      else if (type === 'OR') { ins2(22); el('path', { class: 'body', d: OR }, root); line('M102 40H120'); }
      else if (type === 'NOR') { ins2(22); el('path', { class: 'body', d: ORS }, root); el('circle', { class: 'body bub', cx: 101, cy: 40, r: 7 }, root); line('M108 40H120'); }
      else if (type === 'XOR') { ins2(18); el('path', { class: 'body', d: OR.replace(/16/g, '24').replace('Q36','Q44') }, root); el('path', { class: 'lead', d: 'M10 0Q30 40 10 80' }, root); line('M102 40H120'); }
      else if (type === 'NOT') { line('M0 40H16'); el('path', { class: 'body', d: 'M16 8L86 40L16 72Z' }, root); el('circle', { class: 'body bub', cx: 93, cy: 40, r: 7 }, root); line('M100 40H120'); }
    },

    /* ---- gates ---- */
    addGate(g) {
      const def = GC.GATES[g.type];
      const w = def.w * CELL, h = def.h * CELL;
      const root = el('g', { class: 'gate', 'data-gate': g.id, transform: `translate(${g.x} ${g.y})` }, this.layers.nodes);
      el('rect', { class: 'hitbox', width: w, height: h }, root);
      if (def.kind === 'logic') this.drawSymbol(g.type, root, w, h);
      else el('rect', { class: 'body', width: w, height: h, rx: 18 }, root);
      const refs = { root, pins: new Map() };

      if (def.kind === 'logic') {
        el('title', null, root).textContent = def.name;
      } else {
        refs.title = el('text', { class: 'node-title', x: w / 2, y: 18 }, root);
        refs.title.textContent = def.label;
        if (g.type === 'LED') refs.bulb = el('circle', { class: 'bulb', cx: w / 2, cy: 44, r: 16 }, root);
        if (g.type === 'TOGGLE') {
          el('rect', { class: 'track', x: 16, y: 34, width: 48, height: 22, rx: 11 }, root);
          refs.knob = el('circle', { class: 'knob', cx: 28, cy: 45, r: 8 }, root);
        }
        if (g.type === 'CLOCK') el('path', { class: 'wave', d: 'M22 54h9v-18h9v18h9v-18h9v18' }, root);
        refs.val = el('text', { class: 'node-val', x: w / 2, y: h - 8 }, root);
      }
      refs.tag = el('text', { class: 'tag', x: w / 2, y: h + 18 }, root);
      refs.tag.textContent = g.label;

      const addPin = (pinId, isOut) => {
        const pos = G.pinOffset(g, G.parsePin(pinId));
        const pg = el('g', { class: 'pin ' + (isOut ? 'out' : 'in'), 'data-pin': pinId }, root);
        el('circle', { class: 'hit', cx: pos.x, cy: pos.y, r: 15 }, pg);
        el('circle', { class: 'dot', cx: pos.x, cy: pos.y, r: 6 }, pg);
        refs.pins.set(pinId, pg);
      };
      g.inputPinIds.forEach((p) => addPin(p, false));
      if (def.output) addPin(g.id + ':out', true);

      this.gateEls.set(g.id, refs);
      return refs;
    },
    moveGate(g) {
      const r = this.gateEls.get(g.id);
      if (r) r.root.setAttribute('transform', `translate(${g.x} ${g.y})`);
    },
    setLabel(g) {
      const r = this.gateEls.get(g.id);
      if (r) r.tag.textContent = g.label;
    },
    // Removes the gate's DOM node and the DOM of every wire that was attached to it.
    removeGate(id, wireIds) {
      for (const wid of wireIds || []) this.removeWire(wid);
      const r = this.gateEls.get(id);
      if (r) { r.root.remove(); this.gateEls.delete(id); }
      if (this.selectedId === id) this.selectedId = null;
    },
    setSelected(id) {
      this.selectedId = id;
      for (const [gid, r] of this.gateEls) r.root.classList.toggle('selected', gid === id);
    },
    setBad(id, bad) {
      const r = this.gateEls.get(id);
      if (r) r.root.classList.toggle('bad', !!bad);
    },

    /* ---- wires ---- */
    addWire(w) {
      const g = el('g', { class: 'wire-g', 'data-wire': w.id }, this.layers.wires);
      const hit = el('path', { class: 'wire-hit' }, g);
      const path = el('path', { class: 'wire' }, g);
      this.wireEls.set(w.id, { g, hit, path });
      this.updateWire(w);
    },
    updateWire(w) {
      const r = this.wireEls.get(w.id);
      const a = G.pinPos(w.fromPin), b = G.pinPos(w.toPin);
      if (!r || !a || !b) return;
      const d = pathFor(a, b);
      r.hit.setAttribute('d', d);
      r.path.setAttribute('d', d);
    },
    updateAllWires() { for (const w of G.wires.values()) this.updateWire(w); },
    removeWire(id) {
      const r = this.wireEls.get(id);
      if (r) { r.g.remove(); this.wireEls.delete(id); }
    },

    /* ---- per-tick painting ---- */
    paint() {
      for (const [id, r] of this.gateEls) {
        const g = G.gates.get(id);
        if (!g) continue;
        r.root.classList.toggle('high', !!g.out);
        if (r.val) r.val.textContent = g.out;
        if (r.knob) r.knob.setAttribute('cx', g.value ? 52 : 28);
        if (g.type === 'CLOCK') r.title.textContent = 'CLK T' + g.period;
        for (const [pin, pg] of r.pins) {
          const p = G.parsePin(pin);
          const v = p.isOut ? g.out : (G.wireByInput.get(pin)?.value || 0);
          pg.classList.toggle('high', !!v);
        }
      }
      for (const [id, r] of this.wireEls) {
        const w = G.wires.get(id);
        if (w) r.g.classList.toggle('high', !!w.value);
      }
    },

    /* ---- wiring preview ---- */
    markPin(pin, on) {
      for (const r of this.gateEls.values()) {
        const pg = r.pins.get(pin);
        if (pg) pg.classList.toggle('armed', on);
      }
      this.pendingPin = on ? pin : null;
    },
    setPending(a, b) {
      if (!this.pendingPath) this.pendingPath = el('path', { class: 'wire pending' }, this.layers.overlay);
      this.pendingPath.setAttribute('d', pathFor(a, b));
    },
    clearPending() {
      if (this.pendingPath) { this.pendingPath.remove(); this.pendingPath = null; }
      if (this.pendingPin) this.markPin(this.pendingPin, false);
    },

    /* ---- placement ghost ---- */
    showGhost(type, x, y, ok) {
      const d = GC.GATES[type];
      if (!this.ghost) this.ghost = el('rect', { class: 'ghost', rx: 18 }, this.layers.overlay);
      this.ghost.setAttribute('x', x);
      this.ghost.setAttribute('y', y);
      this.ghost.setAttribute('width', d.w * CELL);
      this.ghost.setAttribute('height', d.h * CELL);
      this.ghost.classList.toggle('bad', !ok);
    },
    hideGhost() {
      if (this.ghost) { this.ghost.remove(); this.ghost = null; }
    },

    // Client (screen) coordinates to board coordinates.
    toBoard(e) {
      const pt = this.svg.createSVGPoint();
      pt.x = e.clientX; pt.y = e.clientY;
      const p = pt.matrixTransform(this.svg.getScreenCTM().inverse());
      return { x: p.x, y: p.y };
    },
  };

})(window.GC = window.GC || {});
