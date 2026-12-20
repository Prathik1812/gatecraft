/* GateCraft: one-click demo circuits, stored in the same JSON schema as exports. */
(function (GC) {
  'use strict';

  const C = GC.CELL;
  const g = (id, type, cx, cy, extra) => Object.assign({ id, type, x: cx * C, y: cy * C, value: 0, out: 0, period: 4, label: '' }, extra);
  const w = (id, fromPin, toPin, value) => ({ id, fromPin, toPin, value: value || 0 });
  const doc = (gates, wires, counters) => ({ format: 'gatecraft', version: 1, tick: 0, counters, gates, wires });

  GC.PRESETS = {
    // A + B: sum = A XOR B, carry = A AND B. Starts with A=1, B=0.
    half: {
      title: 'Half adder',
      data: doc([
        g('g1', 'TOGGLE', 2, 3,  { value: 1, out: 1, label: 'A' }),
        g('g2', 'TOGGLE', 2, 10, { label: 'B' }),
        g('g3', 'XOR', 10, 4),
        g('g4', 'AND', 10, 11),
        g('g5', 'LED', 19, 4,  { label: 'Sum' }),
        g('g6', 'LED', 19, 11, { label: 'Carry' }),
      ], [
        w('w1', 'g1:out', 'g3:in0', 1),
        w('w2', 'g2:out', 'g3:in1'),
        w('w3', 'g1:out', 'g4:in0', 1),
        w('w4', 'g2:out', 'g4:in1'),
        w('w5', 'g3:out', 'g5:in0'),
        w('w6', 'g4:out', 'g6:in0'),
      ], { g: 6, w: 6 }),
    },

    // Two cross-coupled NOR gates. Seeded in the reset state (Q=0). Pulse S to set, R to reset.
    sr: {
      title: 'SR latch',
      data: doc([
        g('g1', 'TOGGLE', 2, 4,  { label: 'S' }),
        g('g2', 'TOGGLE', 2, 12, { label: 'R' }),
        g('g3', 'NOR', 12, 12),                                   // Q
        g('g4', 'NOR', 12, 4, { out: 1 }),                        // Q-bar
        g('g5', 'LED', 22, 12, { label: 'Q' }),
        g('g6', 'LED', 22, 4,  { label: 'Q-bar', out: 1 }),
      ], [
        w('w1', 'g2:out', 'g3:in0'),
        w('w2', 'g4:out', 'g3:in1', 1),
        w('w3', 'g1:out', 'g4:in0'),
        w('w4', 'g3:out', 'g4:in1'),
        w('w5', 'g3:out', 'g5:in0'),
        w('w6', 'g4:out', 'g6:in0', 1),
      ], { g: 6, w: 6 }),
    },

    // A NOT gate wired to itself (period 2) plus a clock driving an LED directly and through NOT.
    osc: {
      title: 'Oscillators',
      data: doc([
        g('g1', 'NOT', 3, 3, { label: 'Ring' }),
        g('g2', 'LED', 12, 3, { label: 'Ring out' }),
        g('g3', 'CLOCK', 3, 11, { period: 6, label: 'Clock' }),
        g('g4', 'NOT', 10, 13),
        g('g5', 'LED', 19, 10, { label: 'Clock' }),
        g('g6', 'LED', 19, 14, { label: 'Inverted' }),
      ], [
        w('w1', 'g1:out', 'g1:in0'),
        w('w2', 'g1:out', 'g2:in0'),
        w('w3', 'g3:out', 'g5:in0'),
        w('w4', 'g3:out', 'g4:in0'),
        w('w5', 'g4:out', 'g6:in0'),
      ], { g: 6, w: 5 }),
    },
  };

})(window.GC = window.GC || {});
