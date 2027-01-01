import {slider, RANGE} from '../sound/mixer.js';
import {channels} from './flight-mix.js';
import {makeAudio} from './audio.js';
import {sliderRow} from './rows.js';

export function bindAudio(state, isRunning) {
  const panel = document.getElementById('audioPanel');
  const enabled = document.getElementById(state.toggle || 'sound');
  const rows = document.getElementById('audioLevels');
  const meter = document.getElementById('audioMeter');
  const status = document.getElementById('audioStatus');
  const levels = {};
  let reading = 0;
  const audio = makeAudio({
    ...state,
    levels,
    status: (text) => {
      status.textContent = text;
    },
  });
  for (const [id, [title, gain]] of Object.entries(channels)) {
    levels[id] = gain;
    if (id === 'music' && state.soundtrack === false) continue;
    const input = Object.assign(document.createElement('input'), {type: 'range'});
    const output = sliderRow(rows, 'mix-' + id, title, input);
    input.setAttribute('aria-label', title + ' volume');
    output.textContent = Math.round(100 * gain) + '%';
    slider(input, RANGE, gain, (value) => {
      levels[id] = value;
      output.textContent = Math.round(100 * value) + '%';
      audio.level(id, value);
    });
  }
  function sync() {
    audio.sync(enabled.checked && isRunning());
  }
  enabled.onchange = sync;
  return {
    ...audio,
    sync,
    refresh() {
      if (!panel.open) return;
      const signal = Math.min(1, Math.sqrt(audio.meter() * 4));
      reading = enabled.checked && isRunning() ? Math.max(signal, reading * 0.83) : 0;
      meter.value = reading;
    },
  };
}
