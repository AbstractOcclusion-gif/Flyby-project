import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {Biplane, STEP} from '../../bench/demo-flyby/physics.mjs';
import {flyJet, jetThrottle, JET_CRUISE} from '../../bench/demo-flyby/jet-pilot.js';

const calm = new Vector3();
function fly(sim, seconds, stick = {}) {
  const input = {roll: 0, pitch: 0, yaw: 0, shear: 0, power: jetThrottle(JET_CRUISE), ...stick};
  for (let i = 0; i < seconds / STEP; i++) flyJet(sim, input, calm, calm);
}
function start() {
  const sim = new Biplane();
  sim.reset(new Vector3(0, 1500, 0), calm, JET_CRUISE);
  return sim;
}
const above = (sim) => new Vector3(0, 1, 0).applyQuaternion(sim.q).y;

test('the F-14 holds its height with a centred stick at every throttle', () => {
  for (const power of [0, jetThrottle(JET_CRUISE), 0.65, 1]) {
    const sim = start();
    fly(sim, 30, {power});
    assert.ok(Math.abs(sim.pos.y - 1500) < 1, power + ': ' + sim.pos.y);
    assert.ok(Math.abs(sim.g - 1) < 0.01);
  }
});
test('the F-14 reaches the speed of its throttle, with the burner only near the end of its travel', () => {
  const sim = start();
  fly(sim, 60, {power: 1});
  assert.ok(sim.speed > 680 && sim.burn > 0.99);
  fly(sim, 60, {power: 0});
  assert.ok(sim.speed < 80 && sim.burn < 0.01);
});
test('the F-14 rolls right, turns right in a held bank and pulls through a loop', () => {
  let sim = start();
  fly(sim, 0.5, {roll: 1});
  fly(sim, 0.5);
  const bank = above(sim);
  assert.ok(bank < 0.5 && bank > 0.2);
  fly(sim, 6);
  assert.ok(sim.vel.x > 40, String(sim.vel.x));
  sim = start();
  let inverted = false;
  for (let i = 0; i < 80; i++) {
    fly(sim, 0.1, {pitch: 1});
    if (above(sim) < -0.9) inverted = true;
    assert.ok([...sim.q].every(Number.isFinite));
  }
  assert.ok(inverted && sim.g > 5);
});
