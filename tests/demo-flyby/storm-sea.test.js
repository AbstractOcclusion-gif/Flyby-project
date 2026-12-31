import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createStormSea, STORM_SEA} from '../../bench/demo-flyby/storm-sea.js';

function highest(storm, from, to) {
  let top = 0;
  for (let i = 0; i < 20000; i++) {
    const angle = i * 2.4,
      r = from + ((to - from) * i) / 20000;
    top = Math.max(top, storm.sample(r * Math.cos(angle), r * Math.sin(angle)).height);
  }
  return top;
}

test('breaking waves reach 20 m in a storm, are absent from a breeze, and run down the wind', () => {
  const storm = createStormSea();
  storm.update({combined: 2.3}, 0.35, 100);
  assert.equal(highest(storm, 0, 4000), 0);
  assert.equal(storm.rest, 1);
  storm.update({combined: 11.2}, 0.35, 100);
  const top = highest(storm, 0, 4000);
  assert.ok(top > 0.97 * STORM_SEA.height && top <= STORM_SEA.height + 1e-6, `${top}`);
  // A crest goes one spacing further in one period.
  const crest = (clock, z) => {
    storm.update({combined: 7}, 0, clock); // before they fall
    let best = 0,
      at = 0;
    for (let x = 0; x < STORM_SEA.spacing; x += 0.5) {
      const {height} = storm.sample(x, z);
      if (height > best) [best, at] = [height, x];
    }
    return at;
  };
  // Crests bend and groups pass, so the usual one of many places.
  const steps = Array.from({length: 41}, (_, i) => (crest(101, i * 900) - crest(100, i * 900) + STORM_SEA.spacing) % STORM_SEA.spacing);
  const moved = steps.sort((a, b) => a - b)[20];
  assert.ok(Math.abs(moved - 20.5) < 3, `${moved}`);
});

test('they break and fall over the shoal round a tornado, and the ordinary sea calms there', () => {
  const storm = createStormSea();
  storm.update({combined: 11.2}, 0.35, 100);
  storm.uniforms.waterspout.value.set(0, 0, 62, 1);
  assert.ok(highest(storm, 0, 150) < 0.75 * STORM_SEA.height);
  assert.ok(highest(storm, 700, 4000) > 0.97 * STORM_SEA.height);
  assert.ok(storm.calm(0, 0) < 0.4);
  assert.ok(storm.calm(900, 0) > 0.9);
});
