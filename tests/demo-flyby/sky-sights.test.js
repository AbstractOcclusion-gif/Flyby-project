import {test} from 'node:test';
import assert from 'node:assert/strict';
import {lensesNear, LENS} from '../../bench/demo-flyby/sky-sights.js';
import {createPatterns, streetAt, STREET} from '../../bench/demo-flyby/cloud-patterns.js';
import {ISLAND} from '../../bench/demo-flyby/isle.js';

test('lenticular clouds stand still in the lee of the island, and one caps its summit', () => {
  const way = [Math.cos(0.35), Math.sin(0.35)];
  const here = lensesNear(0, 0, way, []).map((l) => ({...l})),
    there = lensesNear(6000, -4000, way, []);
  assert.ok(here.length >= 7, `${here.length}`);
  const top = {x: ISLAND.x + ISLAND.summit.x, z: ISLAND.z + ISLAND.summit.z};
  assert.ok(here.some((l) => Math.hypot(l.x - top.x, l.z - top.z) < 1 && l.base > ISLAND.summit.y));
  for (const lens of here) {
    const same = there.find((l) => l.seed === lens.seed);
    assert.ok(same && Math.hypot(same.x - lens.x, same.z - lens.z) < 1e-6);
    assert.ok((lens.x - top.x) * way[0] + (lens.z - top.z) * way[1] > -1, 'down the wind');
    assert.ok(lens.plates >= 2 && lens.plates <= LENS.plates[1]);
  }
});

test('the eddies of the vortex street have a clear eye, and none lies up the wind of the island', () => {
  const wind = {x: 1, y: 0},
    isle = {x: -20, y: -7},
    eye = [1.5 * STREET.spacing - STREET.shift, isle.y - STREET.rows / 2];
  assert.ok(streetAt(...eye, wind, 1, isle)[2] < -0.5);
  for (const [x, z] of [[-60, -7], [50, 400]]) {
    const [a, b, more] = streetAt(x, z, wind, 1, isle);
    assert.ok(Math.hypot(a - x, b - z) < 1e-6 && Math.abs(more) < 1e-6);
  }
  // Without it, the library's other patterns are what they were.
  const patterns = createPatterns();
  patterns.update({clear: 1}, 1, true);
  assert.equal(patterns.uniforms.vortexStreet.value, 0);
  patterns.name = 'vortices';
  patterns.update({clear: 1}, 1, true);
  assert.equal(patterns.uniforms.vortexStreet.value, 1);
});
