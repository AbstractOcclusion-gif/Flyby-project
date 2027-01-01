// The first page: a card for each place. The offline file starts with it
// (build-flyby.mjs). Run alone, after the pages of the site, it writes the
// page above theirs, whose cards are plain links.
import {readFileSync, writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {PLACES} from './place-overlay.mjs';

const HOME = 'collioure', // the place whose files are the demo's own
  DEMO = 'bench/demo-flyby/';
export const IDS = [HOME, ...PLACES];
const folder = (id) => DEMO + (id === HOME ? '' : `places/${id}/`);
const picture = (id) => DEMO + (id === HOME ? 'assets' : 'places/' + id) + '/card.webp';

function card(id) {
  const source = readFileSync(folder(id) + 'place.js', 'utf8'),
    [name, region] = ['name', 'region'].map((key) => source.match(new RegExp(`^  ${key}: '([^']+)'`, 'm'))[1]);
  return `<a href="${id}/" data-place="${id}"><img src="data:image/webp;base64,${readFileSync(picture(id)).toString('base64')}" alt="" /><strong>${name}</strong><span>${region}</span></a>`;
}
export const menuPage = (ids, offline = '') =>
  readFileSync('scripts/places-menu.html', 'utf8')
    .replace('<!-- cards -->', () => ids.map(card).join('\n'))
    // A card of the offline file is a link to nowhere until the shell at its end runs (offline-shell.js).
    .replace('<body>', () => (offline ? '<body class="loading">' : '<body>'))
    .replace('<!-- offline -->', () => offline);

if (import.meta.url === pathToFileURL(process.argv[1]).href) writeFileSync('dist/index.html', menuPage(IDS));
