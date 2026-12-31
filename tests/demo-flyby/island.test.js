import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {ISLAND, castShade} from '../../bench/demo-flyby/isle.js';
import {createStormSea} from '../../bench/demo-flyby/storm-sea.js';

const bytes = gunzipSync(readFileSync(new URL('../../bench/demo-flyby/places/ocean/island.gz', import.meta.url)));
const n = ISLAND.size,
  steps = new Int16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + 2 * n * n));
const at = (x, z) => {
  const i = Math.round(((x - ISLAND.x) / ISLAND.span + 0.5) * n - 0.5),
    j = Math.round(((z - ISLAND.z) / ISLAND.span + 0.5) * n - 0.5);
  return i < 0 || j < 0 || i >= n || j >= n ? -4000 : steps[j * n + i] / 10;
};

test('the map of the island holds its summit where the clouds look for it, and open sea all round', () => {
  assert.equal(bytes.length, 6 * n * n);
  assert.ok(Math.abs(at(ISLAND.x + ISLAND.summit.x, ISLAND.z + ISLAND.summit.z) - ISLAND.summit.y) < 40);
  for (let k = 0; k < n; k++) for (const edge of [k, (n - 1) * n + k, k * n, k * n + n - 1]) assert.ok(steps[edge] < -300);
});

test('a peak throws its shadow away from the light, as long as the light is low', () => {
  const side = 64,
    heights = new Float32Array(side * side);
  heights[32 * side + 32] = 1000;
  const top = castShade(heights, side, 100, {x: 1, y: 0.5, z: 0}, new Float32Array(side * side));
  assert.ok(Math.abs(top[32 * side + 22] - 500) < 1); // 1 km behind it, 500 m lower
  assert.equal(top[32 * side + 42], 0); // towards the light
});

test('the waves of a storm die at its shore and in its lee', () => {
  const storm = createStormSea();
  storm.land = at;
  storm.update({combined: 11.2}, 0.35, 100);
  const highest = (x, z, r) => {
    let top = 0;
    for (let i = 0; i < 4000; i++) top = Math.max(top, storm.sample(x + r * Math.cos(i * 2.4) * Math.sqrt(i / 4000), z + r * Math.sin(i * 2.4) * Math.sqrt(i / 4000)).height);
    return top;
  };
  const upwind = highest(ISLAND.x - 14000, ISLAND.z - 5000, 2500),
    lee = highest(ISLAND.x + 8200, ISLAND.z + 3000, 900);
  assert.ok(upwind > 18, `${upwind}`);
  assert.ok(lee < 0.6 * upwind, `${lee}`);
  assert.ok(storm.sample(ISLAND.x, ISLAND.z).height < 1);
});
