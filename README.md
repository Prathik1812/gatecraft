# GateCraft (Lite)

An interactive digital logic simulator in plain HTML, CSS and JavaScript. Place and wire gates on a fixed grid, run a double-buffered tick simulation, and save or load circuits as JSON. SVG rendering, no libraries, no build step.

**Live site:** _add your deployed URL here_ (any static host works: Vercel, Netlify, GitHub Pages)

## Screenshots

Add your screenshots or a short screen recording to `screenshots/` and link them here before submitting:

```md
![SR latch](screenshots/sr-latch.png)
![Half adder](screenshots/half-adder.png)
```

## Run it

Open `index.html` in a browser, or serve the folder: `npx serve .`
Logic tests: `node tests/run-tests.js` (43 checks: gate tables, SR latch, oscillator, delete cleanup, import safety).

## Features by checkpoint

**Checkpoint 1: workspace and wiring**
- Parts: AND, OR, NOT, XOR, Toggle Input, LED Output. Extras: NAND, NOR, Clock pulse.
- Place: click a part in the left rail, then click the board (hold Shift to keep placing), or drag a part from the rail onto the board.
- Drag parts on the 40px grid. Overlaps are blocked and the part snaps back.
- Wire: click an output pin, then an input pin. An input takes one wire (a new wire replaces the old one).
- Delete a wire by clicking it. Delete a part with Delete, right-click, or the Delete button in the card.
- HIGH is a glowing amber, LOW is a dim blue-grey, on wires, pins and LEDs. Toggles and LEDs also print a 0 or 1.

**Checkpoint 2: feedback-safe tick engine**
- Play/pause, Step, tick speed 1 to 30 per second.
- Double-buffered `stepSimulation`. No recursion anywhere, so loops cannot overflow the stack.
- Toggles react immediately even while paused.

**Checkpoint 3: save, load, presets**
- Export JSON, Import JSON (validated), autosave to `localStorage` on every edit and every 2 seconds while running.
- Presets: Half adder, SR latch, Oscillators (ring oscillator plus clock).
- Bonus: Undo/Redo (Ctrl+Z, Ctrl+Shift+Z), per-part labels, clock period editor.

Keys: Space play/pause, N step, Esc cancel, Delete remove selected part.

## Tick loop

```js
function stepSimulation(graph) {
  const next = new Map();
  for (const gate of graph.gates.values()) {                       // phase 1: read old, compute new
    const inputs = gate.inputPinIds.map((pinId) => graph.wireByInput.get(pinId)?.value ?? 0);
    next.set(gate.id, evaluateGate(gate, inputs, graph.tick));
  }
  for (const [gateId, outputVal] of next) {                         // phase 2: publish
    graph.gates.get(gateId).out = outputVal;
    propagateFromGate(gateId, outputVal, graph);
  }
  graph.tick++;
}
```

A gate's output reaches the next gate one tick later. An LED shows its input one tick after the gate behind it changed.

## JSON schema (version 1)

```json
{
  "format": "gatecraft",
  "version": 1,
  "tick": 0,
  "counters": { "g": 6, "w": 6 },
  "gates": [
    { "id": "g1", "type": "TOGGLE", "x": 80, "y": 160, "value": 0, "out": 0, "period": 4, "label": "S" }
  ],
  "wires": [
    { "id": "w1", "fromPin": "g1:out", "toPin": "g3:in0", "value": 0 }
  ]
}
```

- `type`: `AND OR XOR NAND NOR NOT TOGGLE CLOCK LED`
- Pins are `<gateId>:out` and `<gateId>:in0` / `<gateId>:in1`.
- `x`, `y` are pixels on a 40px grid (board is 1280 by 800).
- `value` on a gate is the toggle state. `out` is the last computed output. `period` is only used by `CLOCK`.
- `value` on a wire is the signal it carried at save time, so a latch reloads in the state it was saved in.
- Import skips invalid parts and wires (unknown type, duplicate id, bad pin, second wire into one input) and tells you how many.

## Files

```
index.html        layout
css/style.css     glass UI and signal colours
js/config.js      grid size, gate definitions and truth tables
js/graph.js       gates, pins, wires, ids, indexes (no DOM)
js/engine.js      evaluateGate, stepSimulation, propagateFromGate, play/pause
js/storage.js     serialize, validate and import, localStorage, export
js/presets.js     demo circuits in the same JSON schema
js/render.js      SVG: structure on change, values painted each tick
js/main.js        pointer and keyboard interaction, undo/redo, toolbar
tests/            Node tests for the DOM-free modules
```

## README questions

### Question 01: two ticks of an SR latch, and why a second buffer

The preset `sr` has `g1`=S, `g2`=R, `g3`=NOR giving Q, `g4`=NOR giving Q-bar, `g5`/`g6` LEDs. Wires: `w1` R to `g3:in0`, `w2` `g4:out` to `g3:in1`, `w3` S to `g4:in0`, `w4` `g3:out` to `g4:in1`, `w5` Q to `g5`, `w6` Q-bar to `g6`. It is saved in the reset state: `w2.value = 1`, `w4.value = 0`.

I click S, so `setToggle` sets `g1.out = 1` and `w3.value = 1`.

**Tick A** (`graph.tick = 0`)
- Phase 1, reading old wires into `next`:
  - `g3` = NOR(`w1`=0, `w2`=1) = 0
  - `g4` = NOR(`w3`=1, `w4`=0) = 0
  - `g5` = `w5` = 0
  - `g6` = `w6` = 1
- Phase 2 publishes: `w4` = 0, `w5` = 0, `w2` = 0, `w6` = 0.
- Q-bar has fallen, but `g3` did not see it yet.

**Tick B**
- Phase 1:
  - `g3` = NOR(`w1`=0, `w2`=0) = 1
  - `g4` = NOR(`w3`=1, `w4`=0) = 0
  - `g5` = 0
  - `g6` = 0
- Phase 2: `w4` = 1, `w5` = 1, `w2` = 0, `w6` = 0.
- Q = 1. On tick C `g4` sees `w4` = 1 and stays 0, and `g5` lights. Releasing S changes nothing, which is the memory.

**What breaks with a single buffer.** If `wire.value` were written inside the first loop, each gate would see outputs that other gates produced in the same tick. Then:
1. The result depends on `graph.gates` insertion order. Delete and re-add `g3` and the same circuit behaves differently.
2. Symmetric states stop being symmetric. With Q = Q-bar = 0 and S = R = 0, real NOR hardware (and the two-buffer engine) oscillates 0,0 to 1,1 to 0,0. A single buffer lets whichever gate runs first win and hides that race.
3. A signal can cross many gates in one tick, so Step no longer shows one gate delay per tick.

### Question 02: deleting a gate with 3 wires, and imported ids

`deleteGate(id)` in `graph.js`, then `Render.removeGate(id, wireIds)`. Take the half adder's XOR `g3` (two inputs, one output):

State:
1. All three wires are found by comparing `parsePin(wire.fromPin).gateId` and `parsePin(wire.toPin).gateId` to `g3`, and removed from `graph.wires`.
2. `graph.gates.delete('g3')`.
3. `reindex()` rebuilds `wireByInput` and `wiresFromGate`, so no entry for `g3:in0`, `g3:in1` or `g3` survives.
4. Other gates keep their own wires. The input pin on the far end of the removed output wire now reads 0 via `?.value ?? 0`.

Screen:
5. `removeGate` removes the three wire `<g>` nodes from `wireEls` and the DOM.
6. It removes the gate's `<g>` node (body, label, pins) and its `gateEls` entry.
7. If it was selected, the selection and the Delete card reset. If a half-made wire started at one of its pins, `cancelPending()` removes the dashed preview.
8. `commit()` pushes an undo snapshot and autosaves. A toast reports "Removed XOR gate and 3 wires".

Ids: new ids come from `nextId(kind)` using `counters.g` and `counters.w`, which only go up. After an import, `reseedIds()` moves each counter past the largest number in the imported ids (and past the file's saved `counters`). `nextId` also loops `while (map.has(id))`, so even a hand-edited file with odd ids cannot produce a duplicate. Ids of deleted parts are never reused within a session.
