/* GateCraft: directed-graph state (gates, pins, wires). No DOM in here. */
(function (GC) {
  'use strict';

  const CELL = GC.CELL;

  const Graph = GC.Graph = {
    gates: new Map(),          // gateId -> gate
    wires: new Map(),          // wireId -> wire { id, fromPin, toPin, value }
    wireByInput: new Map(),    // input pinId -> wire (derived index)
    wiresFromGate: new Map(),  // gateId -> [wire] (derived index)
    tick: 0,
    counters: { g: 0, w: 0 },

    /* ---- ids ---- */
    nextId(kind) {
      const map = kind === 'g' ? this.gates : this.wires;
      let id;
      do { id = kind + (++this.counters[kind]); } while (map.has(id)); // never reuse a live id
      return id;
    },
    // After an import: move both counters past the largest numeric suffix in use.
    reseedIds(saved) {
      for (const kind of ['g', 'w']) {
        const map = kind === 'g' ? this.gates : this.wires;
        let max = Math.max(this.counters[kind], Number(saved && saved[kind]) || 0);
        for (const id of map.keys()) {
          const m = /(\d+)$/.exec(id);
          if (m) max = Math.max(max, Number(m[1]));
        }
        this.counters[kind] = max;
      }
    },

    /* ---- pins ---- */
    parsePin(pin) {
      const m = /^([A-Za-z0-9_-]+):(in(\d+)|out)$/.exec(pin);
      if (!m) return null;
      return { gateId: m[1], isOut: m[2] === 'out', index: m[3] === undefined ? 0 : Number(m[3]) };
    },
    pinOffset(gate, parsed) {
      const def = GC.GATES[gate.type];
      const w = def.w * CELL, h = def.h * CELL;
      if (parsed.isOut) return { x: w, y: h / 2 };
      const n = def.inputs;
      return { x: 0, y: n === 1 ? h / 2 : h * (parsed.index === 0 ? 0.25 : 0.75) };
    },
    pinPos(pin) {
      const p = this.parsePin(pin);
      const g = p && this.gates.get(p.gateId);
      if (!g) return null;
      const o = this.pinOffset(g, p);
      return { x: g.x + o.x, y: g.y + o.y };
    },

    /* ---- gates ---- */
    addGate(type, x, y, opts = {}) {
      const def = GC.GATES[type];
      const id = opts.id || this.nextId('g');
      const gate = {
        id, type, x, y,
        value: opts.value ? 1 : 0,                 // TOGGLE state
        out: opts.out ? 1 : 0,                     // last computed output (LED: lit state)
        period: GC.clampPeriod(opts.period || 4),  // CLOCK period in ticks
        label: String(opts.label || '').slice(0, 8),
        inputPinIds: Array.from({ length: def.inputs }, (_, i) => id + ':in' + i),
      };
      if (type === 'TOGGLE') gate.out = gate.value;
      this.gates.set(id, gate);
      return gate;
    },

    // Removes the gate AND every wire touching it, then rebuilds the indexes.
    deleteGate(id) {
      const gate = this.gates.get(id);
      if (!gate) return null;
      const wireIds = [];
      for (const w of [...this.wires.values()]) {
        if (this.parsePin(w.fromPin).gateId === id || this.parsePin(w.toPin).gateId === id) {
          this.wires.delete(w.id);
          wireIds.push(w.id);
        }
      }
      this.gates.delete(id);
      this.reindex();
      return { gate, wireIds };
    },

    /* ---- wires ---- */
    connect(a, b) {
      const pa = this.parsePin(a), pb = this.parsePin(b);
      if (!pa || !pb || !this.gates.has(pa.gateId) || !this.gates.has(pb.gateId)) return { error: 'That pin no longer exists.' };
      if (pa.isOut === pb.isOut) return { error: 'Connect an output pin to an input pin.' };
      const fromPin = pa.isOut ? a : b;
      const toPin = pa.isOut ? b : a;
      let replaced = null;
      const existing = this.wireByInput.get(toPin);
      if (existing) { this.wires.delete(existing.id); replaced = existing.id; } // an input takes one wire
      const src = this.gates.get(this.parsePin(fromPin).gateId);
      const wire = { id: this.nextId('w'), fromPin, toPin, value: src ? src.out : 0 };
      this.wires.set(wire.id, wire);
      this.reindex();
      return { wire, replaced };
    },
    deleteWire(id) {
      const ok = this.wires.delete(id);
      if (ok) this.reindex();
      return ok;
    },

    reindex() {
      this.wireByInput.clear();
      this.wiresFromGate.clear();
      for (const w of this.wires.values()) {
        this.wireByInput.set(w.toPin, w);
        const gid = this.parsePin(w.fromPin).gateId;
        if (!this.wiresFromGate.has(gid)) this.wiresFromGate.set(gid, []);
        this.wiresFromGate.get(gid).push(w);
      }
    },

    clear(resetCounters) {
      this.gates.clear();
      this.wires.clear();
      this.reindex();
      if (resetCounters) { this.counters.g = 0; this.counters.w = 0; }
    },

    /* ---- layout ---- */
    overlaps(type, x, y, ignoreId) {
      const d = GC.GATES[type];
      const w = d.w * CELL, h = d.h * CELL;
      for (const g of this.gates.values()) {
        if (g.id === ignoreId) continue;
        const gd = GC.GATES[g.type];
        if (x < g.x + gd.w * CELL && x + w > g.x && y < g.y + gd.h * CELL && y + h > g.y) return true;
      }
      return false;
    },
    findFreeSpot(type) {
      const d = GC.GATES[type];
      for (let cy = 2; cy <= GC.ROWS - d.h; cy += 2) {
        for (let cx = 2; cx <= GC.COLS - d.w; cx += 1) {
          if (!this.overlaps(type, cx * CELL, cy * CELL)) return { x: cx * CELL, y: cy * CELL };
        }
      }
      return null;
    },
  };

})(window.GC = window.GC || {});
