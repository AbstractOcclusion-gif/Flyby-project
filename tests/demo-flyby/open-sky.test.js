import test from 'node:test';
import assert from 'node:assert/strict';
import {createPatterns, PATTERNS} from '../../bench/demo-flyby/cloud-patterns.js';
import {COVER_BY_STATE} from '../../bench/demo-flyby/weather-panel.js';
import {resolveLevelCount} from '../../src/water/ocean/clipmap.js';
import {SEA_LEVELS, SEA_RADIUS} from '../../bench/demo-flyby/open-sea.js';

const form = {};
// Threshold and tops over 60 km or more, at the base of the layer.
function survey(patterns, reach = 30000) {
  const cuts = [],
    tops = [];
  for (let z = -reach; z < reach; z += reach / 40)
    for (let x = -reach; x < reach; x += reach / 40) {
      patterns.cutAt(0, x, z, 0, form);
      cuts.push(form.cut);
      tops.push(form.top);
    }
  const mean = cuts.reduce((a, b) => a + b, 0) / cuts.length;
  return {mean, spread: Math.max(...cuts) - Math.min(...cuts), lowest: Math.min(...tops), highest: Math.max(...tops)};
}

test('every weather brings a pattern, and changing it glides unless the flight is paused', () => {
  const patterns = createPatterns(),
    {pattern} = patterns.uniforms;
  for (const state of Object.keys(COVER_BY_STATE)) {
    patterns.update({[state]: 1}, 0, true);
    assert.ok(pattern.value.toArray().every(Number.isFinite), state);
  }
  patterns.name = 'streets';
  patterns.update({clear: 1}, 0, true);
  assert.equal(pattern.value.x, 1);
  patterns.name = 'closed';
  patterns.update({clear: 1}, 0.1, false);
  assert.ok(pattern.value.x > 0.9 && pattern.value.x < 1);
  patterns.dispose();
});

test('streets and cells move cloud about, a deck fills its gaps and keeps its tops low', () => {
  const patterns = createPatterns();
  const at = (name, reach = 235000) => {
    patterns.name = name;
    patterns.update({}, 0, true);
    return survey(patterns, reach);
  };
  // The banks leave the starts alone, and gather the clouds further out.
  assert.equal(at('scattered', 6000).spread, 0);
  assert.ok(at('scattered').spread > 400);
  for (const name of ['streets', 'open', 'closed']) {
    const {spread, mean, lowest} = at(name);
    assert.ok(spread > 400, name);
    // The amount of cloud stays near that of the weather.
    assert.ok(Math.abs(mean) < 90, name + ' ' + mean);
    assert.ok(lowest >= 1);
  }
  const deck = at('sea');
  assert.ok(deck.mean < -350 && deck.lowest >= 1 + PATTERNS.sea.weights[3]);
  // The ray ends no lower than the highest top.
  assert.ok(patterns.uniforms.patternFrame.value.w >= 1 / deck.lowest - 1e-9);
  patterns.dispose();
});

test('the open sea reaches past the horizon seen from 100 km', () => {
  const levels = resolveLevelCount(40, 0.72, SEA_RADIUS, SEA_LEVELS);
  assert.ok(20 * 0.72 * 2 ** (levels - 1) > Math.sqrt(2 * 6371000 * 100000));
  assert.equal(resolveLevelCount(40, 0.72, 25000), 12);
});
