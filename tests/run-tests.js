// Run with: node tests/run-tests.js   (no dependencies; DOM-free modules only)
global.window = global;
const path = require('path');
for (const f of ['config', 'graph', 'engine', 'storage', 'presets']) require(path.join('..', 'js', f + '.js'));

const GC = global.GC, G = GC.Graph;
let pass = 0, fail = 0;
const ok = (cond, msg) => { cond ? pass++ : (fail++, console.error('FAIL:', msg)); };
const load = (name) => GC.deserialize(JSON.parse(JSON.stringify(GC.PRESETS[name].data)));
const val = (id) => G.wires.get(id).value;

// --- SR latch: two ticks after pressing S (matches README walkthrough) ---
load('sr');
GC.setToggle(G.gates.get('g1'), 1);                  // S = 1
GC.stepSimulation(G);                                 // tick A
ok(val('w2') === 0 && val('w4') === 0, 'SR tick A: Q and Q-bar both 0');
GC.stepSimulation(G);                                 // tick B
ok(val('w4') === 1 && val('w2') === 0, 'SR tick B: Q=1, Q-bar=0');
GC.stepSimulation(G);
GC.setToggle(G.gates.get('g1'), 0);                   // release S, latch must hold
for (let i = 0; i < 20; i++) GC.stepSimulation(G);
ok(val('w4') === 1 && val('w2') === 0, 'SR latch holds Q=1 after S released');
GC.setToggle(G.gates.get('g2'), 1);                   // R = 1
for (let i = 0; i < 4; i++) GC.stepSimulation(G);
GC.setToggle(G.gates.get('g2'), 0);
for (let i = 0; i < 20; i++) GC.stepSimulation(G);
ok(val('w4') === 0 && val('w2') === 1, 'SR latch resets to Q=0');

// --- Ring oscillator: period 2, no stack overflow ---
load('osc');
const seen = [];
for (let i = 0; i < 6; i++) { GC.stepSimulation(G); seen.push(G.gates.get('g1').out); }
ok(seen.join('') === '101010', 'Ring oscillator alternates every tick: ' + seen.join(''));
for (let i = 0; i < 100000; i++) GC.stepSimulation(G);
ok(true, '100k ticks of feedback without stack overflow');

// --- Half adder truth table ---
load('half');
const a = G.gates.get('g1'), b = G.gates.get('g2');
for (const [x, y] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
  GC.setToggle(a, x); GC.setToggle(b, y);
  for (let i = 0; i < 5; i++) GC.stepSimulation(G);
  ok(G.gates.get('g5').out === (x ^ y) && G.gates.get('g6').out === (x & y), `half adder ${x}+${y}`);
}

// --- Gate truth tables ---
const tt = { AND: [0, 0, 0, 1], OR: [0, 1, 1, 1], XOR: [0, 1, 1, 0], NAND: [1, 1, 1, 0], NOR: [1, 0, 0, 0] };
for (const [t, exp] of Object.entries(tt)) {
  [[0, 0], [0, 1], [1, 0], [1, 1]].forEach((inp, i) => ok(GC.GATES[t].fn(inp) === exp[i], `${t} ${inp}`));
}
ok(GC.GATES.NOT.fn([0]) === 1 && GC.GATES.NOT.fn([1]) === 0, 'NOT');

// --- Delete gate with 3 wires leaves no dangling references ---
load('half');                                          // g1 has 2 outgoing wires; g3 has 2 in + 1 out
const res = G.deleteGate('g3');
ok(res.wireIds.length === 3, 'g3 had 3 wires removed: ' + res.wireIds);
for (const w of G.wires.values()) ok(!/^g3:/.test(w.fromPin) && !/^g3:/.test(w.toPin), 'no wire touches g3');
ok(!G.wireByInput.has('g3:in0') && !G.wiresFromGate.has('g3'), 'indexes cleaned');
GC.stepSimulation(G);
ok(true, 'engine still runs after delete');

// --- Import + new ids never clash ---
load('half');
const exported = JSON.parse(JSON.stringify(GC.serialize()));
G.clear(true);                                         // fresh session: counters back to 0
GC.deserialize(exported);
const ng = G.addGate('AND', 0, 0), nw = G.nextId('w');
ok(!exported.gates.some((x) => x.id === ng.id), 'new gate id is unique: ' + ng.id);
ok(!exported.wires.some((x) => x.id === nw), 'new wire id is unique: ' + nw);

// --- Hostile / broken imports ---
let threw = false;
try { GC.deserialize({ nope: 1 }); } catch (e) { threw = true; }
ok(threw, 'rejects non-circuit JSON');
const info = GC.deserialize({
  gates: [{ id: 'a', type: 'AND', x: 40, y: 40 }, { id: 'a', type: 'OR', x: 0, y: 0 }, { id: 'x', type: 'BOGUS', x: 0, y: 0 }, { id: 'l', type: 'LED', x: 400, y: 40 }],
  wires: [{ id: 'q', fromPin: 'a:out', toPin: 'l:in0' }, { id: 'r', fromPin: 'l:out', toPin: 'a:in0' }, { id: 's', fromPin: 'ghost:out', toPin: 'l:in0' }, { id: 't', fromPin: 'a:out', toPin: 'l:in0' }],
});
ok(info.gates === 2 && info.wires === 1 && info.skipped === 5, `skips invalid entries (${JSON.stringify(info)})`);

// --- connect rules ---
load('half');
ok(G.connect('g1:out', 'g2:out').error, 'out->out rejected');
const before = G.wires.size;
const r2 = G.connect('g2:out', 'g3:in0');              // replaces g1->g3:in0
ok(r2.replaced && G.wires.size === before, 'input accepts one wire (replaced)');

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
