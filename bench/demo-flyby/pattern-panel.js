import {PATTERNS} from './cloud-patterns.js';
import {HIGH} from './high-clouds.js';

// Weather panel, over open sea: the library of clouds. Auto follows the weather, and so does the next weather picked.
export function bindPatterns($, patterns, high) {
  function choices(id, entries, pick) {
    const all = {auto: 'Auto', ...Object.fromEntries(entries.map(([key, {label}]) => [key, label]))};
    const buttons = Object.entries(all).map(([key, textContent]) =>
      Object.assign(document.createElement('button'), {
        textContent,
        onclick() {
          pick(key);
          for (const button of buttons) button.classList.toggle('selected', button === this);
        },
      }),
    );
    buttons[0].classList.add('selected');
    $(id).replaceChildren(...buttons);
    return buttons[0];
  }
  const auto = choices(
    'patterns',
    Object.entries(PATTERNS).filter(([, {cover}]) => cover),
    (key) => {
      patterns.name = key;
      if (key === 'auto') return $('follow').click();
      $('coverage').value = PATTERNS[key].cover;
      $('coverage').dispatchEvent(new Event('input'));
    },
  );
  const autoHigh = choices('highClouds', Object.entries(HIGH), (key) => (high.name = key));
  $('front').addEventListener('click', () => {
    auto.click();
    autoHigh.click();
  });
}
