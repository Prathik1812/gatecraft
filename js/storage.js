/* GateCraft: JSON schema, import validation, localStorage, file export. */
(function (GC) {
  'use strict';

  const G = GC.Graph;
  const ID_RE = /^[A-Za-z0-9_-]{1,32}$/;

  // Schema (version 1)
  // {
  //   format: "gatecraft", version: 1, tick: 0, counters: { g: 6, w: 6 },
  //   gates: [{ id, type, x, y, value, out, period, label }],
  //   wires: [{ id, fromPin: "g1:out", toPin: "g3:in0", value }]
  // }
  GC.serialize = function (opts = {}) {
    const data = {
      format: 'gatecraft',
      version: 1,
      tick: G.tick,
      counters: { g: G.counters.g, w: G.counters.w },
      gates: [...G.gates.values()].map((g) => ({
        id: g.id, type: g.type, x: g.x, y: g.y, value: g.value, out: g.out, period: g.period, label: g.label,
      })),
      wires: [...G.wires.values()].map((w) => ({ id: w.id, fromPin: w.fromPin, toPin: w.toPin, value: w.value })),
    };
    if (opts.noTick) delete data.tick;
    return data;
  };

  // Validates first, then replaces the graph. Bad gates/wires are skipped, never thrown mid-swap.
  GC.deserialize = function (data, opts = {}) {
    if (!data || typeof data !== 'object' || !Array.isArray(data.gates) || !Array.isArray(data.wires)) {
      throw new Error('This file is not a GateCraft circuit.');
    }

    let skipped = 0;
    const seenGates = new Set();
    const gates = [];
    for (const raw of data.gates) {
      const ok = raw && GC.GATES[raw.type] && typeof raw.id === 'string' && ID_RE.test(raw.id) &&
        !seenGates.has(raw.id) && Number.isFinite(raw.x) && Number.isFinite(raw.y);
      if (!ok) { skipped++; continue; }
      seenGates.add(raw.id);
      gates.push(raw);
    }

    G.clear(!opts.keepCounters);
    for (const raw of gates) {
      const d = GC.GATES[raw.type];
      const x = GC.clamp(GC.snap(raw.x), 0, GC.W - d.w * GC.CELL);
      const y = GC.clamp(GC.snap(raw.y), 0, GC.H - d.h * GC.CELL);
      G.addGate(raw.type, x, y, { id: raw.id, value: raw.value, out: raw.out, period: raw.period, label: raw.label });
    }

    const usedInputs = new Set();
    for (const raw of data.wires) {
      const from = raw && typeof raw.fromPin === 'string' && G.parsePin(raw.fromPin);
      const to = raw && typeof raw.toPin === 'string' && G.parsePin(raw.toPin);
      const fg = from && G.gates.get(from.gateId);
      const tg = to && G.gates.get(to.gateId);
      const ok = fg && tg && from.isOut && !to.isOut && GC.GATES[fg.type].output &&
        to.index < GC.GATES[tg.type].inputs && !usedInputs.has(raw.toPin);
      if (!ok) { skipped++; continue; }
      usedInputs.add(raw.toPin);
      let id = typeof raw.id === 'string' && ID_RE.test(raw.id) && !G.wires.has(raw.id) ? raw.id : G.nextId('w');
      G.wires.set(id, { id, fromPin: raw.fromPin, toPin: raw.toPin, value: raw.value ? 1 : 0 });
    }
    G.reindex();

    G.tick = opts.keepTick ? G.tick : (Number(data.tick) > 0 ? Math.floor(Number(data.tick)) : 0);
    // Imported ids may be g1..g9; make sure the next new gate/wire gets a higher number.
    G.reseedIds(data.counters);
    return { gates: G.gates.size, wires: G.wires.size, skipped };
  };

  /* ---- localStorage autosave ---- */
  GC.saveLocal = function () {
    try { localStorage.setItem(GC.STORAGE_KEY, JSON.stringify(GC.serialize())); return true; }
    catch (e) { return false; }
  };
  GC.loadLocal = function () {
    try {
      const raw = localStorage.getItem(GC.STORAGE_KEY);
      if (!raw) return false;
      GC.deserialize(JSON.parse(raw));
      return true;
    } catch (e) { return false; }
  };

  /* ---- file export ---- */
  GC.exportFile = function () {
    const blob = new Blob([JSON.stringify(GC.serialize(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'gatecraft-circuit.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

})(window.GC = window.GC || {});
