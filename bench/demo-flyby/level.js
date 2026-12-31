// The stick that brings an aircraft's wings and nose level, for the Recover button and for flight with the stick released.
import {MathUtils, Vector3} from 'three';
const {clamp} = MathUtils;
const up = new Vector3(),
  right = new Vector3(),
  forward = new Vector3();
const LEVEL = 0.055; // rad
const RELEASED = 0.02, // of the stick's travel
  WAIT = 0.35, // s with the stick released
  EASE = 1.2; // s until the levelling has its full hold

// Sets out.roll and out.pitch. Returns whether the aircraft is level.
export function levelStick(sim, out) {
  up.set(0, 1, 0).applyQuaternion(sim.q);
  right.set(1, 0, 0).applyQuaternion(sim.q);
  forward.set(0, 0, -1).applyQuaternion(sim.q);
  const bankAngle = Math.atan2(right.y, up.y);
  const pitchAngle = Math.asin(clamp(forward.y, -1, 1));
  const needSpeed = clamp((68 - sim.speed) / 38, 0, 1);
  const target = -0.42 * needSpeed;
  out.roll = clamp(bankAngle * 1.14 + sim.rate.z * 0.18, -1, 1);
  out.pitch = clamp(
    (target - pitchAngle) * 1.75 - sim.rate.x * 0.48 + 0.035 * (92 / sim.speed - 1),
    -0.72,
    0.84,
  );
  if (up.y < -0.15) out.pitch = 0.02;
  if (sim.stall) out.pitch = -0.1 * Math.sign(sim.alpha);
  return Math.abs(bankAngle) < LEVEL && Math.abs(pitchAngle) < LEVEL;
}

// Levels the aircraft once the stick in out has been released for a moment. on: false hands it back at once.
export function createAutoLevel() {
  let free = 0;
  return (sim, dt, out, on) => {
    const released = Math.abs(out.roll) + Math.abs(out.pitch) < RELEASED;
    free = on && released ? free + dt : 0;
    if (free <= WAIT) return;
    levelStick(sim, out);
    const hold = Math.min(1, (free - WAIT) / EASE);
    out.roll *= hold;
    out.pitch *= hold;
  };
}
