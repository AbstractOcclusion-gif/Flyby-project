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
import {createSampler} from '../../bench/demo-flyby/segment-field.js';
import {conductorSpans} from '../../bench/demo-flyby/power/conductors.js';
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

test('the river runs on through its sections, and ponds have water on one side of their bank', () => {
  const pack = JSON.parse(readFileSync(new URL('networks.json', folder))),
    water = createSampler(read('rivers.gz'), pack.water),
    out = {};
  let river = 0,
    brook = 0,
    dry = 0,
    pond = 0;
  for (let x = -BAY / 2 + 2; x < BAY / 2; x += 4)
    for (let z = SOUTH - BAY / 2 + 2; z < SOUTH + BAY / 2; z += 4) {
      if (!water(x, z, out) || out.distance >= out.half) continue;
      assert.ok(Math.hypot(out.x - x, out.z - z) < 32);
      if (!out.level) dry++;
      else if (!out.half) pond++;
      else if (out.half > 1) river++;
      else brook++;
    }
  // Square metres seen by a 4 m grid: about 10 km of the Thoré and the Arn, 80 km of brooks.
  assert.ok(river * 16 > 50000 && brook * 16 > 100000 && dry > 0 && pond * 16 > 5000, [river, brook, dry, pond].join());
});

test('high-voltage cables hang clear of the ground between their pylons', () => {
  const {lines} = JSON.parse(readFileSync(new URL('networks.json', folder)));
  assert.ok(lines.length);
  let low = 0,
    points = 0;
  for (const line of lines)
    for (const span of conductorSpans({...line, sagPercent: 1.6}, (x, z) => world.heightAt(x, z)))
      for (const [x, y, z] of span.points) {
        points++;
        low += y - world.heightAt(x, z) < 3;
      }
  assert.ok(low / points < 0.02, `${low} of ${points}`);
});
