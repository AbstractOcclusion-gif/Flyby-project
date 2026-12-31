import {test} from 'node:test';
import assert from 'node:assert/strict';
import {lensesNear, LENS} from '../../bench/demo-flyby/sky-sights.js';
import {createPatterns, streetAt, STREET} from '../../bench/demo-flyby/cloud-patterns.js';

test('lenticular clouds stand still over the sea while the aircraft flies past them', () => {
  const way = [Math.cos(0.35), Math.sin(0.35)];
  const here = lensesNear(0, 0, way, []).map((l) => ({...l})),
    there = lensesNear(6000, -4000, way, []);
  assert.ok(here.length >= LENS.most, `${here.length}`);
  for (const lens of here.slice(0, 5)) {
    const same = there.find((l) => l.seed === lens.seed);
    assert.ok(same && Math.hypot(same.x - lens.x, same.z - lens.z) < 1e-6);
  }
  for (const {base, plates} of here) assert.ok(base >= LENS.base[0] && base <= LENS.base[1] && plates >= 2 && plates <= LENS.plates[1]);
});

test('the eddies of a vortex street have a clear eye and leave the sky alone far from the street', () => {
  const wind = {x: 1, y: 0},
    eye = [0.5 * STREET.spacing - STREET.shift[0], -STREET.rows / 2 - STREET.shift[1]];
  assert.ok(streetAt(...eye, wind, 1)[2] < -0.5);
  const [x, z, more] = streetAt(10, 400, wind, 1);
  assert.ok(Math.hypot(x - 10, z - 400) < 1e-6 && Math.abs(more) < 1e-6);
  // Without it, the library's other patterns are what they were.
  const patterns = createPatterns();
  patterns.update({clear: 1}, 1, true);
  assert.equal(patterns.uniforms.vortexStreet.value, 0);
  patterns.name = 'vortices';
  patterns.update({clear: 1}, 1, true);
  assert.equal(patterns.uniforms.vortexStreet.value, 1);
});
