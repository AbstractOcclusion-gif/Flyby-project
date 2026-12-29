// PLACE=<id> node --import ./tests/place-hook.mjs --test tests/places/*.test.js
// Runs Flyby's modules on another place, through the overlay the builds use.
import {registerHooks} from 'node:module';
import {fileURLToPath} from 'node:url';
import {overlay} from '../scripts/place-overlay.mjs';

registerHooks({
  load(url, context, next) {
    const result = next(url, context);
    if (url.startsWith('file:') && /\.m?js$/.test(url) && result.source)
      result.source = overlay(result.source.toString(), fileURLToPath(url));
    return result;
  },
});
