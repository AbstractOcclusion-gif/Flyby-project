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
import {tautProfile} from '../../bench/demo-flyby/bridges.js';
import {archesOf, buildForm, formOf} from '../../bench/demo-flyby/bridge-forms.js';
import {fenceSink} from '../../bench/demo-flyby/garden-fences.js';
import {createBuildings} from '../../bench/demo-flyby/buildings.js';
import {rootHeight} from '../../bench/demo-flyby/cover.js';
import {createDrivePhysics} from '../../bench/demo-flyby/drive-physics.js';
import {createWalkSolids} from '../../bench/demo-flyby/walk-solids.js';
import {bakeValleys, localMist, newClimate, updateClimate} from '../../bench/demo-flyby/valley-climate.js';
import {decodeMaterials, STREAM_LAYER} from '../../bench/demo-flyby/ground-materials.js';
import {BED, CURRENT} from '../../bench/demo-flyby/stream-bed.js';
import {decodeCurrent} from '../../bench/demo-flyby/rivers.js';
import {FIELD, FLOW} from '../../bench/demo-flyby/segment-field.js';
import {carveStreams, createStreamBeds, runDown} from '../../bench/demo-flyby/stream-beds.js';
import {createSite} from '../../bench/demo-flyby/site.js';
import {engrave} from '../../bench/demo-flyby/segment-field.js';
import {createHeadlights} from '../../bench/demo-flyby/headlights.js';
import {createStreets} from '../../bench/demo-flyby/street-lights.js';
import {PerspectiveCamera, Scene, Vector3} from 'three';
import initJolt from 'jolt-physics';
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
  // The buttons made for the routes must not take the id of another control.
  const page = readFileSync(new URL('../../index.html', folder), 'utf8').replace(/id="regionStarts"[\s\S]*?<\/div>/, '');
  for (const id of Object.keys(place.routes)) assert.ok(!page.includes(`id="${id}"`), id);
});

test('every walk and every drive starts on a mapped road', () => {
  const road = {};
  for (const [id, {x, z, label}] of [...Object.entries(place.walks), ...Object.entries(place.drives)]) {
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
  // Square metres seen by a 4 m grid.
  assert.ok(river * 16 > 5000 && brook * 16 > 50000 && dry > 0 && pond * 16 > 2000, [river, brook, dry, pond].join());
});

test('a small stream has its stony bed, and one walk starts beside it', () => {
  const shared = (name) =>
    Uint8Array.from(gunzipSync(readFileSync(new URL('../../assets/' + name, folder)))).buffer;
  const surfaces = shared('ground-surface.gz'),
    bed = shared('riverbed.gz');
  assert.throws(() => decodeMaterials(read('materials.gz'), surfaces, read('bare-ground.gz'), bed.slice(4)), /Invalid/);
  const {groundWeights, groundSurfaces} = decodeMaterials(read('materials.gz'), surfaces, read('bare-ground.gz'), bed);
  const {data, depth} = groundSurfaces.image,
    slice = data.length / depth;
  assert.equal(depth, STREAM_LAYER.water + 1);
  assert.deepEqual(data.subarray(slice * STREAM_LAYER.bed), new Uint8Array(bed));
  groundWeights.dispose();
  groundSurfaces.dispose();
  const {water: kinds} = JSON.parse(readFileSync(new URL('networks.json', folder))),
    out = {},
    {x, z} = place.walks.stream;
  assert.ok(createSampler(read('rivers.gz'), kinds)(x, z, out) && out.level > 0 && out.half < BED.widest);
  assert.ok(out.distance > out.half && out.distance < out.half + 5);
});

test('streams lie level across and run down, in falls and pools', () => {
  const bytes = read('stream-beds.gz'),
    carved = {...world},
    pieces = new Int16Array(bytes);
  carveStreams(carved, createStreamBeds(bytes));
  let climbing = 0,
    leaning = 0,
    falls = 0,
    count = 0;
  for (let k = 0; k < pieces.length; k += 7 * 23) {
    const [ax, az, bx, bz] = pieces.subarray(k, k + 4).map((n) => n),
      [x, z, dx, dz] = [(ax + bx) / 8, (az + bz) / 8, (bx - ax) / 4, (bz - az) / 4],
      length = Math.hypot(dx, dz);
    if (length < 0.5 || carved.roadGap(x, z) < 2) continue;
    const [u, v] = [dx / length, dz / length],
      y = carved.heightAt(x, z);
    count++;
    climbing += carved.heightAt(x + u, z + v) > y + 0.1;
    leaning += Math.abs(carved.heightAt(x - v * 0.8, z + u * 0.8) - carved.heightAt(x + v * 0.8, z - u * 0.8)) > 0.3;
    falls += pieces[k + 4] - pieces[k + 5] > 0.16 * length * 32;
  }
  assert.ok(count > 2000 && falls > 100, [count, falls].join());
  assert.ok(climbing < 0.05 * count && leaning < 0.15 * count, [climbing, leaning, count].join());
  // The levels themselves never rise, whatever the ground does.
  for (let k = 0; k < pieces.length; k += 7) assert.ok(pieces[k + 5] <= pieces[k + 4]);
  const hill = {heightAt: (x, z) => 50 - z / 10 + 6 * Math.exp(-((z - 20) ** 2) / 9), roadGap: () => Infinity};
  const line = Array.from({length: 11}, (_, k) => [0, k * 4]),
    level = carveStreams(hill, createStreamBeds(new ArrayBuffer(0), [{points: line, half: 1, levels: runDown(line, hill.heightAt)}]));
  for (let z = 1; z < 40; z++) assert.ok(hill.heightAt(0, z) <= hill.heightAt(0, z - 1) + 1e-6 && Math.abs(hill.heightAt(0.8, z) - level(0, z)) < 1e-6);
  const slope = (x) => 20 - x + (x === 2 ? 4 : 0);
  assert.deepEqual(runDown([[0, 0], [1, 0], [2, 0], [3, 0]], slope), [20, 19, 19, 17]);
});

test('the current runs downstream along the middle of every wide river', () => {
  const field = new Uint8Array(read('rivers.gz')),
    {water: kinds} = JSON.parse(readFileSync(new URL('networks.json', folder))),
    current = decodeCurrent(read('river-current.gz')),
    {data, depth: layers} = current.image,
    cells = FIELD.size ** 2;
  assert.equal(field.length, cells * (FIELD.segment + FIELD.kind + 1));
  let count = 0,
    wet = 0,
    down = 0;
  for (let k = 0; k < cells; k++) {
    const at = cells * FIELD.segment + k * FIELD.kind,
      [half, level] = kinds[field[at]];
    if (!field[at] || half < BED.widest || !level) continue;
    const station = (field[cells * (FIELD.segment + FIELD.kind) + k] + field[at + 1] / 256) * FLOW,
      layer = Math.floor(station / CURRENT.layer),
      row = Math.floor(station - layer * CURRENT.layer + CURRENT.overlap);
    assert.ok(layer < layers);
    const texel = 4 * ((layer * CURRENT.rows + row) * CURRENT.side + CURRENT.side / 2);
    count++;
    wet += data[texel + 3] / 255 > 0.3; // the byte of 0.1 m of water
    down += data[texel] > 128;
  }
  current.dispose();
  assert.ok(count > 3000 && wet > 0.85 * count && down > 0.8 * count, [count, wet, down].join());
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

const near = (x, z) => (world.relief.active(x, z) ? rootHeight(world, x, z, 1.5) : world.heightAt(x, z));

test('a bridge is flush with the road at both ends and never dips under a bank', () => {
  const {bridges} = JSON.parse(readFileSync(new URL('networks.json', folder)));
  const ends = new Set();
  for (const {points, width} of bridges) {
    for (const end of [points[0], points.at(-1)]) {
      assert.ok(!ends.has(end.join()), 'two sections left apart at ' + end);
      ends.add(end.join());
    }
    const stations = tautProfile(points, {heightAt: near}, width);
    for (const p of stations.slice(1, -1)) assert.ok(p.y > near(p.x, p.z), `${p.x},${p.z}`);
    for (const p of [stations[0], stations.at(-1)]) assert.ok(Math.abs(p.y - near(p.x, p.z)) < 0.1);
  }
});

test('a car follows the main road through the village without leaving it', async () => {
  // Proportions of the CC0 car the public page drives.
  const suv = {
    size: {x: 2.166667, z: 3.9},
    layout: {halfTrack: 0.613889, frontAxle: 1.097778, rearAxle: -0.808889, wheelRadius: 0.433333, wheelWidth: 0.505556},
  };
  const car = createDrivePhysics(await initJolt(), suv, {
    living: true,
    height: near,
    sample,
    solids: createWalkSolids(createBuildings(), [], 24),
    start: place.drives.main,
  });
  const {position: p, nose} = car,
    road = {},
    from = p.clone();
  try {
    for (let frame = 0; frame < 40 * 60; frame++) {
      assert.ok(sample(p.x + nose.x * 10, p.z + nose.z * 10, road));
      const turn = Math.atan2(road.x - p.x, road.z - p.z) - car.heading;
      const steer = -2 * Math.atan2(Math.sin(turn), Math.cos(turn));
      assert.ok(car.step(1 / 60, {steer: Math.max(-1, Math.min(1, steer)), throttle: 1, handBrake: false}));
      assert.ok(sample(p.x, p.z, road) && road.distance < road.half);
    }
    assert.ok(p.distanceTo(from) > 300 && car.vehicle.wheels.every((w) => w.grounded));
    // Put back on the road where it last stood on it, not at the start.
    const last = p.clone();
    car.recover();
    assert.ok(p.distanceTo(last) < 15);
  } finally {
    car.dispose();
  }
});

test('at dawn the mist lies in the valley, under the ridge, and it is gone at noon', () => {
  const map = bakeValleys((x, z) => world.heightAt(x, z) - place.floor);
  const weather = {weightsByName: {'cloudy 1': 1}, temperature: 12, wind: 2};
  const at = (x, z, hour, height) => {
    const day = {hour, sunDir: {y: Math.max(0, Math.sin(((hour - 6.2) / 12) * Math.PI))}};
    const {forcing} = updateClimate(newClimate(), weather, day);
    return localMist(map, {x, y: world.heightAt(x, z) + height - place.floor, z}, forcing, 7, 48);
  };
  let low = 0,
    noon = 0,
    high = 0;
  for (let x = -3500; x <= 3500; x += 250)
    for (let z = SOUTH - BAY / 2; z < SOUTH + BAY / 2; z += 250) {
      const h = world.heightAt(x, z);
      if (h < place.floor + 60) low = Math.max(low, at(x, z, 6.4, 5));
      if (h > place.floor + 570) high = Math.max(high, at(x, z, 6.4, 5));
      noon = Math.max(noon, at(x, z, 13, 5));
    }
  assert.ok(low > 0.3 && high < 0.02 && noon < 0.02, [low, high, noon].join());
});

test('lamps stand beside village streets, and leave the car its headlights', () => {
  const {lamps} = JSON.parse(readFileSync(new URL('streets.json', folder))),
    lots = new Int16Array(bytes('buildings.bin')),
    road = {};
  assert.ok(lamps.length > 100);
  for (const [x, z] of lamps) {
    assert.ok(sample(x, z, road) && road.distance > road.half);
    let houses = 0;
    for (let i = 0; i < lots.length; i += 8) houses += Math.hypot(lots[i] / 4 - x, lots[i + 1] / 4 - z) < 90;
    assert.ok(houses >= 9);
  }
  const {x, z} = place.drives.village,
    y = near(x, z);
  const streets = createStreets(new Scene(), {shared: {}, illumination: '', heightAt: near}, {version: 1});
  const beam = createHeadlights(streets.rig);
  beam.update({x, y, z}, new Vector3(1, 0, 0), 1);
  const camera = new PerspectiveCamera();
  camera.position.set(x, y + 3, z);
  camera.updateMatrixWorld();
  streets.update(camera, -0.5, 4, 640);
  const {uRigCount, uRigPosition} = streets.rig.lights.uniforms;
  assert.ok(uRigCount.value > 1);
  assert.ok(uRigPosition.value.slice(0, uRigCount.value).some((p) => p.distanceTo(new Vector3(x, y, z)) < 3));
  beam.dispose();
  streets.dispose();
});

test('a site levels its ground, digs its pool, and its brook joins the streams', () => {
  const pool = {x: 40, z: 60, yaw: 30, long: 6, short: 4, wall: 0.25, coping: 0.5, rim: 0.05, depth: 1.6, below: 0.25};
  const site = createSite({pools: [pool], hide: [[0, 0, 10]], clear: [[0, 0, 5]], trees: [], hedges: [[[0, 0], [12, 0]]], streams: []});
  const slope = {heightAt: (x) => 300 + x / 5},
    model = {x: 0, z: 0, yaw: 0, w: 10, d: 6};
  site.shape(slope, [
    {...model, id: 'house', pad: {margin: 1, blend: 4, y: 299}},
    {...model, x: 7, w: 2, d: 2, id: 'annexe', pad: {margin: 1, blend: 4, with: 'house'}},
  ]);
  assert.equal(slope.heightAt(5, 3), 299);
  assert.equal(slope.heightAt(8, 0), 299);
  assert.equal(slope.heightAt(-30, 0), 294);
  assert.equal(slope.heightAt(40, 60), 308 + 0.05 - 1.6 - 0.3);
  // Level up to the pool's coping, on the low side as well.
  const a = (30 * Math.PI) / 180;
  assert.equal(slope.heightAt(40 - 6.7 * Math.cos(a), 60 + 6.7 * Math.sin(a)), 308);
  assert.ok(slope.hidden(3, 3) && !slope.hidden(20, 0) && slope.cleared(1, 1) && !slope.cleared(6, 0));

  const table = [[0, 0, 0], [1, 1, 0]],
    bytes = new Uint8Array(2048 * 2048 * 6).buffer,
    out = {};
  engrave(bytes, table, [[100, 200], [108, 206], [116, 206]], [0.5, 1, 0]);
  const water = createSampler(bytes, table);
  assert.ok(water(112, 206.2, out) && out.half === 0.5 && Math.abs(out.distance - 0.2) < 0.2);
  assert.ok(water(104, 203, out) && out.distance < 0.2);
  assert.ok(!water(300, 300, out));
});

test('hedges, walls and gates stay off the roads and stand on the ground', {skip: !place.boundaries}, async () => {
  const {createEnclosures, decodeEnclosures} = await import('../../bench/demo-flyby/enclosures.js');
  const data = {...decodeEnclosures(read('boundaries.gz')), skins: {}};
  assert.ok(data.runs.length > 1000 && data.gates.length > 100);
  const drawn = createEnclosures({scene: new Scene(), data, world, height: world.heightAt, shared: {}, lighting: ''});
  const village = [...drawn.chunks.values()].sort((a, b) => b.gates.length - a.gates.length)[0];
  drawn.build(village);
  assert.deepEqual(Object.keys(village.meshes), ['walls', 'fences']);
  // The hedges are rows of bushes no higher than a man, off the roads.
  const bushes = [...drawn.chunks.values()].slice(0, 40).flatMap((chunk) => (chunk.meshes || drawn.build(chunk), chunk.bushes));
  assert.ok(bushes.length > 300, String(bushes.length));
  for (const {x, y, z, h, r} of bushes) {
    assert.ok(h > 0.55 && h < 2.2 && r < 0.8 && Math.abs(y - world.heightAt(x, z)) < 0.3, `${h} x ${r}`);
    assert.ok(world.roadGap(x, z) > -1.5);
  }
  for (const {geometry} of Object.values(village.meshes)) {
    const {position} = geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
      assert.ok(Number.isFinite(y) && Math.abs(y - world.heightAt(x, z)) < 6, `${x},${y},${z}`);
    }
  }
  const solid = drawn.solids();
  for (let i = 0; i < solid.count; i++) assert.ok(world.roadGap(solid.getX(i), solid.getZ(i)) > -1.5);
  drawn.dispose();
});

test('fronts read on photos find their walls, and their openings fit under the eaves', {skip: place.id !== 'babeau'}, async () => {
  const {matchFronts, createSeenFronts} = await import('../../bench/demo-flyby/seen-fronts.js');
  const fronts = JSON.parse(readFileSync(new URL('fronts.json', folder), 'utf8'));
  // Every wall as the district cuts it: one edge per side of the outline.
  const edges = fronts.map(({from: [ax, az], to: [bx, bz]}) => {
    const length = Math.hypot(bx - ax, bz - az);
    return {x: (ax + bx) / 2, z: (az + bz) / 2, c: (bx - ax) / length, s: (az - bz) / length, span: length / 2};
  });
  const seen = matchFronts({hull: {edges}}, fronts);
  assert.ok(new Set(seen.map((s) => s.front)).size === fronts.length);
  const entry = {seen, b: {top: 1000}};
  const drawn = createSeenFronts({scene: new Scene(), entries: [entry], height: world.heightAt, shared: {}, lighting: ''});
  drawn.update(new PerspectiveCamera(), {quayCounts: true, footprints: true});
  assert.ok(drawn.drawn > 95, String(drawn.drawn));
  drawn.dispose();
});

test('road bridges let their stream through, and no pier or arch blocks more than it should', () => {
  const {bridges} = JSON.parse(readFileSync(new URL('networks.json', folder)));
  const near = {heightAt: (x, z) => rootHeight(world, x, z, 1.5)};
  let open = 0;
  for (const span of bridges.filter((b) => b.kind === 'road')) {
    const stations = tautProfile(span.points, near, span.width);
    if (stations.length < 2) continue;
    const form = formOf(span, Math.max(...stations.map((p) => p.y - p.ground))),
      faces = [];
    if (form.under === 'piers') continue;
    const slab = (p, q, side, half, bottoms, tops, colour, {lane} = {}) => {
      for (const v of [p.x, p.z, q.x, q.z, ...bottoms, ...tops]) assert.ok(Number.isFinite(v), form.under);
      assert.ok(tops[0] >= bottoms[0] && tops[1] >= bottoms[1]);
      if (lane) faces.push(...bottoms);
    };
    buildForm({span, stations, form, slab, rails: fenceSink()});
    if (form.under === 'solid') continue;
    const arches = archesOf(stations);
    if (!arches.length) continue;
    open++;
    for (const {start, end, rise} of arches) assert.ok(end > start && rise > 0 && start >= 0 && end <= stations.at(-1).s);
    const lowest = Math.min(...stations.map((p) => p.ground));
    assert.ok(Math.max(...faces) > lowest + 0.3, 'closed');
  }
  if (place.id === 'babeau') assert.ok(open > 20, String(open));
});

test('birds live over this place: never in the ground, at the speed and the turn of their kind', async () => {
  const {createBirds, decodeBirds} = await import('../../bench/demo-flyby/birds.js');
  const data = decodeBirds(Uint8Array.from(gunzipSync(readFileSync(new URL('../../assets/birds.gz', folder)))).buffer);
  const {records} = decodeDistrict(read('district.gz'), bytes('facts.bin')),
    lots = new Int16Array(bytes('buildings.bin')),
    houses = records.map((_, i) => [lots[8 * i] / 4, lots[8 * i + 1] / 4]);
  const buildings = {near: (x, z) => houses.filter(([a, b]) => Math.hypot(a - x, b - z) < 30)};
  const sun = {value: new Vector3(0, 1, 0)};
  const birds = createBirds({scene: new Scene(), data, world, height: world.heightAt, buildings, sun, shared: {}, lighting: ''});
  const seen = new Set();
  const camera = new PerspectiveCamera();
  for (const {x, z} of Object.values(place.walks)) {
    camera.position.set(x, world.heightAt(x, z) + 1.7, z);
    birds.update(camera, 0, true);
    for (let step = 0; step < 90; step++) {
      const before = birds.flocks.map(({mesh, place: at}) => [mesh.geometry.instanceCount, at.array.slice()]);
      birds.update(camera, 1 / 30, true);
      birds.flocks.forEach(({key, mesh, place: at, spec, pose}, f) => {
        const n = mesh.geometry.instanceCount;
        if (n) seen.add(key);
        for (let k = 0; k < 4 * n; k++) assert.ok(Number.isFinite(at.array[k]) && Number.isFinite(pose.array[k]));
        for (let k = 0; k < n; k++) assert.ok(spec.over === 'field' || Math.abs(pose.array[4 * k + 1]) < 0.75, `${key} climbs at ${pose.array[4 * k + 1]} rad`);
        for (let k = 0; k < n; k++) {
          const [bx, by, bz] = at.array.subarray(4 * k, 4 * k + 3);
          if (spec.over === 'field') continue; // the next test
          assert.ok(by > world.heightAt(bx, bz) + 0.3, `${key} in the ground at ${bx}, ${bz}`);
          if (!step || before[f][0] !== n) continue;
          const speed = 30 * Math.hypot(bx - before[f][1][4 * k], bz - before[f][1][4 * k + 2]);
          assert.ok(speed < 2 * spec.speed && speed > 0.3 * spec.speed, `${key} at ${speed} m/s`);
        }
      });
    }
  }
  assert.ok(seen.size >= 3, [...seen].join());
  sun.value.y = -1;
  birds.update(camera, 1 / 30, true);
  assert.equal(birds.group.visible, false);
  birds.dispose();
});

test('a herd stays on its ground, at its pace, and sleeps at night', async () => {
  const {createHerd, decodeHerd} = await import('../../bench/demo-flyby/herd.js');
  const {within} = await import('../../bench/demo-flyby/site.js');
  const species = decodeHerd(Uint8Array.from(gunzipSync(readFileSync(new URL('../../assets/animals.gz', folder)))).buffer);
  const {x, z} = Object.values(place.walks)[0],
    area = {x, z, yaw: 25, long: 8, short: 4};
  const groups = Object.keys(species).map((kind) => ({kind, count: 2, area, ...(kind === 'mallard' && {water: 3})}));
  const sun = {value: new Vector3(0, 1, 0)};
  const herd = createHerd({scene: new Scene(), data: {species}, groups, height: world.heightAt, sun, shared: {}, lighting: ''});
  const camera = new PerspectiveCamera();
  camera.position.set(x, world.heightAt(x, z) + 2, z);
  const clips = new Set(),
    start = herd.animals.map((a) => [a.x, a.z]),
    dt = 1 / 20;
  for (let step = 0; step < 2400; step++) {
    const before = herd.animals.map((a) => [a.x, a.z]);
    herd.update(camera, dt, true);
    herd.animals.forEach((a, k) => {
      clips.add(a.clip);
      assert.ok(within(area, area.long, area.short, a.x, a.z) < 0, `${a.kind} left its ground`);
      assert.ok(Math.hypot(a.x - before[k][0], a.z - before[k][1]) <= a.spec.speed * dt * 1.001, `${a.kind} runs`);
    });
  }
  assert.deepEqual([...clips].sort(), ['eat', 'idle', 'walk']);
  assert.ok(herd.animals.filter((a, k) => Math.hypot(a.x - start[k][0], a.z - start[k][1]) > 0.5).length > groups.length);
  for (const {geometry, name} of herd.group.children.filter((m) => m.name)) {
    const {motion} = geometry.attributes;
    for (let k = 0; k < geometry.instanceCount; k++)
      assert.ok(motion.getX(k) >= 0 && motion.getX(k) <= species[name].rows - 1 && Number.isFinite(motion.getW(k)));
  }
  sun.value.y = 0.1;
  for (let step = 0; step < 600; step++) herd.update(camera, dt, true);
  assert.ok(herd.animals.some((a) => a.kind === 'rooster' && a.clip === 'crow') || herd.animals.some((a) => a.old === 'crow'));
  sun.value.y = -0.5;
  herd.update(camera, dt, true);
  assert.equal(herd.group.children.find((m) => m.name === 'chicken').visible, false);
  assert.equal(herd.group.children.find((m) => m.name === 'goat').visible, true);
  herd.dispose();
});

const life = async () => {
  const {records} = decodeDistrict(read('district.gz'), bytes('facts.bin')),
    lots = new Int16Array(bytes('buildings.bin')),
    houses = records.map((_, i) => [lots[8 * i] / 4, lots[8 * i + 1] / 4]);
  const near = (x, z) => houses.filter(([a, b]) => Math.hypot(a - x, b - z) < 30);
  return {near, surface: (x, z) => near(x, z).find(([a, b]) => Math.hypot(a - x, b - z) < 6)};
};

test('starlings feed on the ground and take off when somebody comes', async () => {
  const {createBirds, decodeBirds} = await import('../../bench/demo-flyby/birds.js');
  const all = decodeBirds(Uint8Array.from(gunzipSync(readFileSync(new URL('../../assets/birds.gz', folder)))).buffer);
  const birds = createBirds({
    scene: new Scene(), data: {starling: all.starling}, world, height: world.heightAt, buildings: await life(),
    sun: {value: new Vector3(0, 1, 0)}, shared: {}, lighting: '',
  });
  const [flock] = birds.flocks,
    camera = new PerspectiveCamera(),
    {x, z} = Object.values(place.walks)[0];
  for (let k = 0; !flock.homes.length; k++) {
    assert.ok(k < 60, 'no flock within 6 km');
    camera.position.set(x + 100 * k, world.heightAt(x + 100 * k, z) + 2, z);
    birds.update(camera, 0.05, true);
  }
  const [home] = flock.homes,
    heights = () => home.birds.map((b) => b.y - world.heightAt(b.spot.x, b.spot.z)),
    go = (far, seconds) => {
      camera.position.set(home.x + far, world.heightAt(home.x + far, home.z) + 1.7, home.z);
      for (let s = 0; s < seconds; s += 0.05) birds.update(camera, 0.05, true);
    };
  go(40, 1);
  assert.ok(heights().every((h) => h < 0.1), 'they sit');
  go(8, 5);
  assert.ok(home.birds.every((b) => b.aloft === 1 && b.y > world.heightAt(home.x, home.z) - 5), 'they are up');
  go(40, 30);
  assert.ok(heights().every((h) => h < 0.1), 'they are back');
  birds.dispose();
});

test('wild animals live in open ground, run from the walker and never through a house', async () => {
  const {createWild} = await import('../../bench/demo-flyby/wild.js');
  const {decodeHerd} = await import('../../bench/demo-flyby/herd.js');
  const species = decodeHerd(Uint8Array.from(gunzipSync(readFileSync(new URL('../../assets/animals.gz', folder)))).buffer);
  const buildings = await life(),
    sun = {value: new Vector3(0, 0.2, 0)};
  const wild = createWild({scene: new Scene(), data: {species}, world, height: world.heightAt, buildings, sun, shared: {}, lighting: ''});
  const camera = new PerspectiveCamera(),
    {x, z} = Object.values(place.walks)[0],
    met = new Map(),
    dt = 0.05;
  const at = (a, b) => camera.position.set(a, world.heightAt(a, b) + 1.7, b);
  for (let k = 0; k < 90 && met.size < 3; k++) {
    at(x + 90 * (k % 10) - 450, z + 90 * Math.floor(k / 10) - 400);
    wild.update(camera, dt, true);
    for (const g of wild.groups) {
      if (!g.area || met.has(g.kind)) continue;
      assert.ok(!buildings.near(g.area.x, g.area.z).length, `${g.kind} in a village`);
      // Walk up to them, then stand still.
      const from = {...g.area};
      at(from.x + 9, from.z);
      wild.update(camera, dt, true);
      assert.ok(g.flight, `${g.kind} does not mind`);
      const start = g.animals.filter((a) => a.there).map((a) => Math.hypot(a.x - camera.position.x, a.z - camera.position.z));
      for (let s = 0; s < 3; s += dt) {
        wild.update(camera, dt, true);
        for (const a of g.animals) if (a.there) assert.ok(Number.isFinite(a.x + a.z + a.heading));
      }
      const gone = g.animals.filter((a) => a.there).map((a, i) => Math.hypot(a.x - camera.position.x, a.z - camera.position.z) - start[i]);
      met.set(g.kind, Math.min(...gone));
    }
  }
  assert.deepEqual([...met.keys()].sort(), ['roe-deer', 'wild-boar', 'wild-rabbit']);
  for (const [kind, far] of met) assert.ok(far > 4, `${kind} ran ${far} m`);
  wild.dispose();
});
