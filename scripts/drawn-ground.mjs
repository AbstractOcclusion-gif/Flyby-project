// Ground as the page draws it near the camera, roads graded, before any stream is cut.
//   PLACE=<id> node --import ./tests/place-hook.mjs scripts/drawn-ground.mjs <x, z as f64> <heights out>
import {readFileSync, writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {decodeCoast} from '../bench/demo-flyby/coast.js';
import {decodeRelief} from '../bench/demo-flyby/relief.js';
import {createRoadSampler} from '../bench/demo-flyby/networks.js';
import {gradeRoads} from '../bench/demo-flyby/road-grade.js';

const CELL = 1.5; // m, ROAD_RINGS.cellSize in terrain-view.js
const [asked, told] = process.argv.slice(2);
const folder = new URL(`../bench/demo-flyby/places/${process.env.PLACE}/`, import.meta.url);
const read = (name) => Uint8Array.from(gunzipSync(readFileSync(new URL(name, folder)))).buffer;
const world = decodeCoast(read('collioure.gz'));
world.relief = decodeRelief(read('relief.gz'));
gradeRoads(world, createRoadSampler(read('networks.gz')));
const points = new Float64Array(Uint8Array.from(readFileSync(asked)).buffer);
writeFileSync(told, Buffer.from(Float64Array.from({length: points.length / 2}, (_, k) => world.heightAt(points[2 * k], points[2 * k + 1], CELL)).buffer));
