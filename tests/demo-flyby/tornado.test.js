import test from 'node:test';
import assert from 'node:assert/strict';
import {SHAPE, LIFE} from '../../bench/demo-flyby/tornado.js';
import {createSpine, NODES} from '../../bench/demo-flyby/tornado-spine.js';
import {createVortex} from '../../src/weather/allweatherjs/weather/vortex.js';

test('the tornado hangs from the clouds first and then reaches the water', () => {
  const vortex = createVortex({...SHAPE, life: LIFE});
  assert.ok(vortex.at(LIFE[1].time - 3).tip > 100);
  assert.equal(vortex.at(LIFE.at(-1).time).tip, 0);
});

test('its axis drifts with the storm, bends softly and never folds', () => {
  const height = SHAPE.cloudBase,
    spine = createSpine(height, SHAPE.lean, () => 0.3);
  spine.place(1000, -2000);
  let bend = 0;
  for (let i = 0; i < 30 * 300; i++) {
    spine.step(1 / 30, 11, 0);
    const {nodes} = spine;
    for (let k = 2; k < 2 * NODES; k += 2)
      assert.ok(Math.hypot(nodes[k] - nodes[k - 2], nodes[k + 1] - nodes[k - 1]) <= (0.61 * height) / (NODES - 1));
    const middle = NODES - (NODES % 2);
    bend = Math.max(bend, Math.abs(nodes[middle] - (nodes[0] + nodes[2 * NODES - 2]) / 2));
  }
  assert.ok(spine.nodes[0] > 1000 + 300 * 11 * 0.5);
  assert.ok(bend > 25 && bend < height / 3, String(bend));
});
