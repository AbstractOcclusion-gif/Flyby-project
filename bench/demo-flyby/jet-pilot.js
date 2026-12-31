// The F-14's controller: Universe's free flight, unchanged (demo-earth/aviation/free-flight.js, freeJet), on Flyby's
// sticks and aircraft state. Keep the two alike. A centred stick holds the nose where it points.
import {Euler, MathUtils, Quaternion, Vector3} from 'three';
import {STEP} from './physics.mjs';
const {clamp, damp} = MathUtils;
const gravity = 9.81,
  rollRate = 2.45;
const angles = new Euler(0, 0, 0, 'YXZ');
const delta = new Quaternion(),
  up = new Vector3(),
  right = new Vector3();

// Universe's limits (jet.js), with twice its acceleration and Mach 2 in place of 500 m/s.
const limits = {min: 90, approach: 75, max: 700, acceleration: 55, brake: 45};
export const JET_CRUISE = 250; // m/s, at the start of a flight
// Position of the throttle, 0 to 1, that holds a speed.
export const jetThrottle = (speed) => (speed - limits.approach) / (limits.max - limits.approach);

function readAttitude(f) {
  angles.setFromQuaternion(f.sim.q);
  f.pitch = angles.x;
  f.heading = -angles.y;
  f.bank = -angles.z;
}
// Integrate the Tomcat in its body frame so crossing vertical never
// reverses elevator or wraps the angular velocity.
function freeJet(f, stick, limits) {
  const s = f.sim;
  const min = f.contactEnabled ? limits.approach : limits.min;
  if (f.lever == null) {
    s.q.setFromEuler(angles.set(f.path, -f.heading, -f.bank));
    s.elevator = s.aileron = 0;
  }
  const power = lever(f, stick, min, limits.max);
  const fraction = (s.speed - min) / (limits.max - min);
  const thrust = clamp(2 * (power - fraction), -1, 1);
  s.burn = damp(s.burn, MathUtils.smoothstep(power, 0.65, 1), 4.2, STEP);
  s.rpm = damp(s.rpm, 0.24 + 0.76 * power, 3, STEP);
  const accel = thrust * (thrust < 0 ? limits.brake : limits.acceleration) - gravity * Math.sin(f.path);
  s.speed = clamp(s.speed + STEP * accel, min, limits.max);
  s.aileron = damp(s.aileron, clamp(stick.x, -1, 1), 12, STEP);
  s.elevator = damp(s.elevator, clamp(stick.y, -1, 1), 9, STEP);
  up.set(0, 1, 0).applyQuaternion(s.q);
  right.set(1, 0, 0).applyQuaternion(s.q);
  const pitchRate = Math.min(1.05, 165 / s.speed);
  const pull = s.elevator * pitchRate * (s.elevator < 0 ? 0.65 : 1);
  const load = gravity + pull * s.speed;
  s.g = load / gravity;
  const gust = f.air.vel;
  const rate = s.rate;
  rate.x = damp(rate.x, (load - gravity * up.y + 2.2 * gust.dot(up)) / s.speed, 9, STEP);
  const yaw = (stick.yaw || 0) * Math.min(0.32, 38 / s.speed);
  rate.y = damp(rate.y, yaw + (gravity * right.y - 1.7 * gust.dot(right)) / s.speed, 9, STEP);
  rate.z = damp(rate.z, -rollRate * s.aileron - 0.64 * f.air.shear, 10, STEP);
  const w = rate.length();
  if (w > 1e-10) {
    const half = w * STEP * 0.5;
    const k = Math.sin(half) / w;
    s.q.multiply(delta.set(rate.x * k, rate.y * k, rate.z * k, Math.cos(half))).normalize();
  }
  readAttitude(f);
  f.path = f.pitch;
  s.vel.set(0, 0, -s.speed).applyQuaternion(s.q);
  s.pos.addScaledVector(s.vel, STEP);
  f.time += STEP;
}

// Flyby's throttle is the lever itself, where Universe's stick moves it.
const lever = (f) => f.lever;
const flight = {contactEnabled: true, lever: 0, air: {vel: new Vector3(), shear: 0}, time: 0},
  stick = {x: 0, y: 0, yaw: 0},
  range = {...limits};
// input: roll, pitch, yaw, power, shear. The mean wind carries the clouds as well, so only the gusts push the aircraft.
export function flyJet(sim, input, wind, mean) {
  flight.sim = sim;
  readAttitude(flight);
  flight.path = flight.pitch;
  sim.speed = sim.vel.length();
  flight.lever = input.power;
  flight.air.vel.copy(wind).sub(mean);
  flight.air.shear = input.shear;
  stick.x = input.roll;
  stick.y = input.pitch;
  stick.yaw = input.yaw;
  // It leaves the runway below its slowest flight: let it gather speed from there.
  range.approach = Math.min(limits.approach, sim.speed);
  freeJet(flight, stick, range);
  sim.rudder = input.yaw;
  sim.time += STEP;
  sim.alpha = sim.slip = sim.loss = sim.buffet = 0;
  sim.stall = false;
}
