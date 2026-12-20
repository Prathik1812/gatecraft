/* GateCraft: constants and component definitions. */
(function (GC) {
  'use strict';

  GC.CELL = 40;
  GC.COLS = 28;
  GC.ROWS = 16;
  GC.W = GC.COLS * GC.CELL;
  GC.H = GC.ROWS * GC.CELL;
  GC.STORAGE_KEY = 'gatecraft.circuit.v1';
  GC.MIN_PERIOD = 2;
  GC.MAX_PERIOD = 40;

  const logic = (name, label, inputs, fn) => ({ name, label, inputs, w: 3, h: 2, kind: 'logic', output: true, fn });

  // Pure truth tables. Inputs are arrays of 0/1.
  GC.GATES = {
    AND:  logic('AND gate',  'AND',  2, (i) => i[0] & i[1]),
    OR:   logic('OR gate',   'OR',   2, (i) => i[0] | i[1]),
    XOR:  logic('XOR gate',  'XOR',  2, (i) => i[0] ^ i[1]),
    NAND: logic('NAND gate', 'NAND', 2, (i) => (i[0] & i[1]) ^ 1),
    NOR:  logic('NOR gate',  'NOR',  2, (i) => (i[0] | i[1]) ^ 1),
    NOT:  logic('NOT gate',  'NOT',  1, (i) => i[0] ^ 1),
    TOGGLE: { name: 'Toggle input', label: 'IN',  inputs: 0, w: 2, h: 2, kind: 'source', output: true },
    CLOCK:  { name: 'Clock pulse',  label: 'CLK', inputs: 0, w: 2, h: 2, kind: 'source', output: true },
    LED:    { name: 'LED output',   label: 'LED', inputs: 1, w: 2, h: 2, kind: 'sink',   output: false },
  };

  GC.snap = (v) => Math.round(v / GC.CELL) * GC.CELL;
  GC.clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  GC.clampPeriod = (p) => GC.clamp(Math.round(Number(p)) || 4, GC.MIN_PERIOD, GC.MAX_PERIOD);

})(window.GC = window.GC || {});
