import test from 'node:test';
import assert from 'node:assert/strict';
import {SHAPE, LIFE} from '../../bench/demo-flyby/tornado.js';
import {createVortex} from '../../src/weather/allweatherjs/weather/vortex.js';

test('the tornado hangs from the clouds first and then reaches the water', () => {
  const vortex = createVortex({...SHAPE, life: LIFE});
  assert.ok(vortex.at(LIFE[1].time - 3).tip > 100);
  assert.equal(vortex.at(LIFE.at(-1).time).tip, 0);
});
