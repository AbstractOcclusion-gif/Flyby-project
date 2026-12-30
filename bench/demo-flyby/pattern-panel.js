import {PATTERNS} from './cloud-patterns.js';

// Weather panel, over open sea: how the clouds are laid out. Auto follows the weather.
export function bindPatterns($, patterns) {
  const choices = {auto: 'Auto', ...Object.fromEntries(Object.entries(PATTERNS).map(([id, {label}]) => [id, label]))};
  const buttons = Object.entries(choices).map(([id, textContent]) =>
    Object.assign(document.createElement('button'), {
      textContent,
      onclick() {
        patterns.name = id;
        for (const button of buttons) button.classList.toggle('selected', button === this);
      },
    }),
  );
  buttons[0].classList.add('selected');
  $('patterns').replaceChildren(...buttons);
}
