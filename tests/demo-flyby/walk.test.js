import {test} from 'node:test';
import assert from 'node:assert/strict';
import initJolt from 'jolt-physics';
import {coastRoad, starts} from '../../bench/demo-flyby/drive-road.js';
import {createWalkGround, GROUND} from '../../bench/demo-flyby/walk-ground.js';
import {createWalkPhysics} from '../../bench/demo-flyby/walk-physics.js';
import {createJoltHost} from '../../src/core/index.js';
import {TRAVERSAL_PLAYER} from '../../bench/kit/traversal-movement.js';
import {height} from './drive-fixture.js';

const J = await initJolt();
const FRAME = 1 / 30,
  TILE = GROUND.cell * GROUND.cells,
  SECONDS = 40, // of running in the road test
  REACHED = 2; // m from a road point at which the walker heads for the next

test('ground tiles follow the walker and unload behind them', () => {
  const host = createJoltHost(J),
    ground = createWalkGround(host, height);
  ground.update(starts.bay.x, starts.bay.z);
  assert.equal(ground.size, 2, 'own tile and the nearest neighbour');
  ground.update(starts.bay.x, starts.bay.z, true);
  assert.equal(ground.size, (2 * GROUND.keep + 1) ** 2);
  assert.equal(ground.count, ground.size * GROUND.cells ** 2 * 2);
  ground.update(starts.bay.x + TILE * GROUND.drop * 2, starts.bay.z, true);
  assert.equal(ground.size, (2 * GROUND.keep + 1) ** 2, 'tiles left behind are unloaded');
  const from = {x: starts.bay.x + TILE * GROUND.drop * 2, y: 500, z: starts.bay.z},
    hit = host.raycast(from, {...from, y: -500});
  assert.ok(Math.abs(hit.point.y - height(from.x, from.z)) < 1e-3, 'the mesh is the terrain');
  ground.dispose();
  host.dispose();
});

test('a walker lands at the harbour start and runs 150 m up the coast road over tile seams', () => {
  const walk = createWalkPhysics(J, height, starts.bay),
    {controller} = walk;
  for (let i = 0; i < 30; i++) assert.ok(walk.step(FRAME, {}));
  assert.ok(controller.grounded, 'landed');
  const {x, y, z} = controller.position;
  assert.ok(Math.abs(y - height(x, z)) < 0.05, 'feet on the terrain');
  // The road's own points, from the harbour end back toward the Coast start.
  const route = coastRoad.toReversed(),
    input = {moveX: 0, moveZ: 0, run: true, jump: false};
  let next = 1,
    travelled = 0,
    airborne = 0,
    worst = 0,
    most = 0;
  for (let i = 0; i < SECONDS / FRAME; i++) {
    const before = {...controller.position},
      dx = route[next][0] - before.x,
      dz = route[next][1] - before.z,
      away = Math.hypot(dx, dz);
    if (away < REACHED) next++;
    input.moveX = dx / away;
    input.moveZ = dz / away;
    assert.ok(walk.step(FRAME, input), 'never put back at the start');
    const at = controller.position;
    travelled += Math.hypot(at.x - before.x, at.z - before.z);
    if (!controller.grounded) airborne++;
    else worst = Math.max(worst, Math.abs(at.y - height(at.x, at.z)));
    most = Math.max(most, walk.ground.size);
  }
  assert.ok(travelled > 150, `covered ${travelled.toFixed(0)} m`);
  assert.ok(travelled <= TRAVERSAL_PLAYER.runSpeed * SECONDS + 1, 'no faster than a run');
  assert.ok(worst < 0.1, `feet within ${worst.toFixed(3)} m of the terrain`);
  assert.ok(airborne < (0.05 * SECONDS) / FRAME, `${airborne} frames off the ground`);
  assert.ok(most <= (2 * GROUND.drop - 1) ** 2, `${most} tiles loaded at most`);
  walk.dispose();
});

test('a walker who leaves the ground is put back at the last start', () => {
  const walk = createWalkPhysics(J, height, starts.bay);
  walk.controller.teleport(starts.bay.x, height(starts.bay.x, starts.bay.z) - 50, starts.bay.z);
  assert.equal(walk.step(FRAME, {}), false);
  assert.ok(Math.abs(walk.controller.position.x - starts.bay.x) < 1e-6);
  walk.place(starts.lane);
  assert.ok(Math.abs(walk.controller.position.x - starts.lane.x) < 1e-6, 'a new start becomes the place to return to');
  walk.dispose();
});
