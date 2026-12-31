import test from 'node:test';
import assert from 'node:assert/strict';
import {Euler, Vector3} from 'three';
import {Biplane, STEP} from '../../bench/demo-flyby/physics.mjs';
import {flyJet, JET_CRUISE, jetThrottle} from '../../bench/demo-flyby/jet-pilot.js';
import {createAutoLevel} from '../../bench/demo-flyby/level.js';

const calm = new Vector3();
function fly(jet, on, stick = 0) {
  const sim = new Biplane(),
    level = createAutoLevel(),
    angles = new Euler();
  sim.reset(new Vector3(0, 1500, 0), calm, jet ? JET_CRUISE : 92);
  sim.q.setFromEuler(new Euler(0.25, 0, -0.9, 'YXZ'));
  sim.vel.set(0, 0, -sim.speed).applyQuaternion(sim.q);
  const input = {yaw: 0, shear: 0, power: jet ? jetThrottle(JET_CRUISE) : 0.65};
  for (let i = 0; i < 9 / STEP; i++) {
    input.roll = stick;
    input.pitch = 0;
    level(sim, STEP, input, on);
    if (jet) flyJet(sim, input, calm, calm);
    else sim.advance(STEP, input, calm);
  }
  return angles.setFromQuaternion(sim.q, 'YXZ');
}
for (const jet of [false, true])
  test((jet ? 'the F-14' : 'the Cessna') + ' levels itself with the stick released, and only then', () => {
    const {x, z} = fly(jet, true);
    assert.ok(Math.abs(z) < 0.06 && Math.abs(x) < 0.12, x + ' ' + z);
    assert.ok(Math.abs(fly(jet, false).z) > 0.3);
    assert.ok(Math.abs(fly(jet, true, -0.1).z) > 0.3);
  });
