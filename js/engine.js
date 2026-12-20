/* GateCraft: double-buffered tick engine. No recursion, so feedback loops are safe. */
(function (GC) {
  'use strict';

  // Pure function of (gate, inputs, tick). Never touches the graph.
  GC.evaluateGate = function (gate, inputs, tick) {
    switch (gate.type) {
      case 'TOGGLE': return gate.value ? 1 : 0;
      case 'CLOCK': {
        const p = GC.clampPeriod(gate.period);
        return (tick % p) < p / 2 ? 1 : 0;           // high for the first half of each period
      }
      case 'LED': return inputs[0] ? 1 : 0;
      default: return GC.GATES[gate.type].fn(inputs) ? 1 : 0;
    }
  };

  // Writes a gate's output onto every wire that leaves it.
  GC.propagateFromGate = function (gateId, value, graph) {
    const list = graph.wiresFromGate.get(gateId);
    if (!list) return;
    for (const wire of list) wire.value = value;
  };

  // One tick.
  //   Phase 1: every gate reads wire values from the PREVIOUS tick and writes into `next`.
  //   Phase 2: only after all gates have been evaluated are the results pushed onto the wires.
  GC.stepSimulation = function (graph) {
    const next = new Map();
    for (const gate of graph.gates.values()) {
      const inputs = gate.inputPinIds.map((pinId) => graph.wireByInput.get(pinId)?.value ?? 0);
      next.set(gate.id, GC.evaluateGate(gate, inputs, graph.tick));
    }
    for (const [gateId, outputVal] of next) {
      graph.gates.get(gateId).out = outputVal;
      GC.propagateFromGate(gateId, outputVal, graph);
    }
    graph.tick++;
  };

  // Flip a toggle right away so wires react even while paused.
  GC.setToggle = function (gate, v) {
    gate.value = v ? 1 : 0;
    gate.out = gate.value;
    GC.propagateFromGate(gate.id, gate.out, GC.Graph);
  };

  // Play / pause / speed. setInterval only schedules ticks; each tick is a plain loop.
  GC.Sim = {
    playing: false,
    speed: 4,
    timer: null,
    onTick: null,
    onState: null,
    start() { if (this.playing) return; this.playing = true; this._arm(); this._state(); },
    stop() { if (!this.playing) return; this.playing = false; clearInterval(this.timer); this.timer = null; this._state(); },
    toggle() { this.playing ? this.stop() : this.start(); },
    step() { GC.stepSimulation(GC.Graph); if (this.onTick) this.onTick(); },
    setSpeed(v) { this.speed = GC.clamp(Number(v) || 1, 1, 30); if (this.playing) this._arm(); },
    _arm() { clearInterval(this.timer); this.timer = setInterval(() => this.step(), 1000 / this.speed); },
    _state() { if (this.onState) this.onState(); },
  };

})(window.GC = window.GC || {});
