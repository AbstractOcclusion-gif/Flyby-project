import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {Scene} from 'three';
import {decodeCoast} from '../../bench/demo-flyby/coast.js';
import {createEnclosures, decodeEnclosures} from '../../bench/demo-flyby/enclosures.js';
import {createRoadSampler} from '../../bench/demo-flyby/networks.js';
import {gradeRoads} from '../../bench/demo-flyby/road-grade.js';

const file = (name) => readFileSync(new URL('../../bench/demo-flyby/assets/' + name, import.meta.url)),
  asset = (name) => Uint8Array.from(gunzipSync(file(name + '.gz'))).buffer;

test('the gardens of Collioure leave the coast road, the beaches and the surveyed walls alone', () => {
  const world = decodeCoast(asset('collioure'));
  gradeRoads(world, createRoadSampler(asset('networks')));
  const data = {...decodeEnclosures(asset('boundaries')), skins: {}};
  const drawn = createEnclosures({scene: new Scene(), data, world, height: world.heightAt, shared: {}, lighting: ''});
  const solid = drawn.solids(),
    cell = 20,
    near = new Map();
  assert.ok(data.gates.length > 1000 && solid.count > 50000);
  for (let i = 0; i < solid.count; i++) {
    const [x, z] = [solid.getX(i), solid.getZ(i)],
      key = Math.floor(x / cell) + '/' + Math.floor(z / cell);
    assert.ok(world.heightAt(x, z) > 1 && world.roadGap(x, z) > -1.5, `${x},${z}`);
    if (!near.has(key)) near.set(key, []);
    near.get(key).push([x, z]);
  }
  for (const [x, z, , half] of JSON.parse(file('vermeille.json')))
    for (const i of [-1, 0, 1])
      for (const j of [-1, 0, 1])
        for (const [a, b] of near.get(Math.floor(x / cell) + i + '/' + (Math.floor(z / cell) + j)) ?? [])
          assert.ok(Math.hypot(a - x, b - z) > half, `on the road at ${a},${b}`);
  drawn.dispose();
});
