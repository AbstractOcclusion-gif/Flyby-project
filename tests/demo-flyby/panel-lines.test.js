import test from 'node:test';
import assert from 'node:assert/strict';
import {panelNormals} from '../../bench/demo-flyby/panel-lines.js';

test('a dark line in the paint becomes a groove, and flat paint stays flat', () => {
  const size = 9,
    light = new Float32Array(size * size).fill(0.5),
    around = new Float32Array(size * size).fill(0.5);
  for (let y = 0; y < size; y++) light[y * size + 4] = 0.4;
  const normals = panelNormals(light, around, size, size);
  const x = (column) => normals[4 * (4 * size + column)];
  assert.ok(Math.abs(x(1) - 127.5) < 1);
  // Its walls face each other.
  assert.ok(x(3) > 150 && x(5) < 105);
  assert.ok(normals[4 * (4 * size + 1) + 2] > 250);
});
