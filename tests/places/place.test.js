// Run for one place: npm run test:lacabarede
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {decodeCoast, BAY, SOUTH} from '../../bench/demo-flyby/coast.js';
import {decodeRelief} from '../../bench/demo-flyby/relief.js';
import {decodeCover} from '../../bench/demo-flyby/cover.js';
import {decodeDistrict} from '../../bench/demo-flyby/district.js';
import {decodeTrees} from '../../bench/demo-flyby/canopy.js';
import {createRoadSampler} from '../../bench/demo-flyby/networks.js';
import {gradeRoads} from '../../bench/demo-flyby/road-grade.js';
import {STYLE_BYTES} from '../../bench/demo-flyby/true-colours.js';
import {SEA} from '../../bench/demo-flyby/walk-physics.js';

const folder = new URL(`../../bench/demo-flyby/places/${process.env.PLACE}/`, import.meta.url);
const {place} = await import(new URL('place.js', folder));
const bytes = (name) => Uint8Array.from(readFileSync(new URL(name, folder))).buffer;
const read = (name) => Uint8Array.from(gunzipSync(readFileSync(new URL(name, folder)))).buffer;
const world = decodeCoast(read('collioure.gz')),
  sample = createRoadSampler(read('networks.gz'));
world.relief = decodeRelief(read('relief.gz'));
gradeRoads(world, sample);

test('the page reads this place through the overlay', () => {
  assert.equal(place.coast, false);
  assert.equal(SEA.level, -Infinity);
});

test('buildings, their outlines and their colours are the same survey', () => {
  const {records} = decodeDistrict(read('district.gz'), bytes('facts.bin'));
  assert.equal(records.length, place.lots);
  assert.equal(bytes('buildings.bin').byteLength, place.lots * 16);
  assert.equal(bytes('colours.bin').byteLength, place.lots * STYLE_BYTES);
});

test('no sea: the ground stays above zero to the edge of the region and past it', () => {
  for (let x = -20000; x <= 20000; x += 500)
    for (let z = -20000; z <= 20000; z += 500) assert.ok(world.heightAt(x, z) > 0, `${x},${z}`);
});

test('the clouds clear the ground, and every start flies ten seconds without touching it', () => {
  for (let x = -BAY / 2; x < BAY / 2; x += 50)
    for (let z = SOUTH - BAY / 2; z < SOUTH + BAY / 2; z += 50) assert.ok(world.heightAt(x, z) + 100 < place.cloudBase);
  for (const [id, [x, y, z, heading]] of Object.entries(place.routes)) {
    assert.ok(place.labels[id]);
    for (let d = 0; d < 920; d += 10) {
      const gap = y - world.heightAt(x - Math.sin(heading) * d, z - Math.cos(heading) * d);
      assert.ok(gap > 55, `${id} at ${d} m: ${gap}`);
    }
  }
  assert.ok(place.routes[place.intro] && place.routes[place.restart]);
});

test('every walk starts on a mapped road', () => {
  const road = {};
  for (const [id, {x, z, label}] of Object.entries(place.walks)) {
    assert.ok(label && sample(x, z, road) && road.distance < road.half, id);
  }
});

test('the trees stand on the ground, off the roads, and inside their page', () => {
  const trees = decodeTrees(read('trees.gz')),
    cover = decodeCover(read('cover.gz'));
  assert.ok(cover && trees.total > 100000);
  let conifers = 0,
    count = 0;
  for (const [i, j] of [[8, 6], [8, 9], [3, 12]]) {
    const {x, z, records} = trees.page(i, j, world, null);
    for (let k = 0; k < records.length; k += 6) {
      const [u, y, v, high, radius, tint] = records.subarray(k, k + 6).map((n) => n / 32);
      assert.ok(u >= 0 && u <= 500 && v >= 0 && v <= 500 && high > 3 && high < 60 && radius > 1);
      assert.ok(Math.abs(y + 0.8 - world.heightAt(x + u, z + v)) < 0.1);
      assert.ok(world.roadGap(x + u, z + v) >= 1.5);
      conifers += tint < 0;
      count++;
    }
  }
  assert.ok(count > 1000 && conifers > 0 && conifers < count);
});
