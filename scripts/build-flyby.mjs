// Bundle every place into one offline tablet file using Vite's esbuild dependency.
// Each place is its own page, built from the same entry. The file asks which one
// to open, and holds each asset once: a page asks it for the ones it needs.
// PLACE=<id> builds a file with that place alone.
import {build} from 'esbuild';
import {existsSync, readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {dirname, resolve, extname} from 'node:path';
import {overlay, PLACE, PLACES} from './place-overlay.mjs';
const bench = 'bench/demo-flyby';
const text = (path) => readFileSync(path, 'utf8');
const mime = {
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
};
const assets = new Map(); // path of a file to its key
const asset = (file) => {
  const path = resolve(file);
  if (!assets.has(path)) assets.set(path, 'a' + assets.size);
  return `flybyAsset("${assets.get(path)}")`;
};
// Models kept out of Git stay a plain address where a build does not have them.
const withPrivate = (code) =>
  code.replace(/['"](\/flyby\/[^'"]+\.glb)['"]/g, (_, name) =>
    existsSync('private-assets' + name) ? asset('private-assets' + name) : JSON.stringify(name),
  );
async function bundle(id) {
  const result = await build({
    entryPoints: [bench + '/main.js'],
    bundle: true,
    // Emscripten only imports this module under Node. The browser uses embedded WASM.
    external: ['node:module'],
    format: 'esm',
    target: 'es2022',
    minify: true,
    write: false,
    outfile: 'flyby.js',
    plugins: [
      {
        name: 'flyby-assets',
        setup(b) {
          b.onLoad({filter: /bundled-assets\.js$/}, (args) => {
            const source = text(args.path);
            const files = Object.fromEntries(
              [...source.matchAll(/file\('([^']+)'\)/g)].map(([, name]) => [name, asset('assets/weather/' + name)]),
            );
            return {
              contents: source.replace(
                /const file = name => .*;/,
                () =>
                  `const urls={${Object.entries(files).map(([name, url]) => `${JSON.stringify(name)}:()=>${url}`)}};const file=name=>urls[name]();`,
              ),
            };
          });
          b.onLoad(
            {
              filter:
                /demo-flyby.*\.m?js$|vehicle\/suv\.js$|character\/character\.js$|prefabs\.js$|puff-config\.js$|\/cumulus\.js$/,
            },
            (args) => ({
              contents: withPrivate(overlay(text(args.path), args.path, id)).replace(
                /new URL\(\s*['"]([^'"]+)['"],\s*import.meta.url\s*\)(?:\.href)?/g,
                (_, name) => (name.endsWith('/light.rgba.gz') ? 'null' : asset(resolve(dirname(args.path), name))),
              ),
            }),
          );
        },
      },
    ],
  });
  const [js, css] = ['.js', '.css'].map((end) => result.outputFiles.find((f) => f.path.endsWith(end)).text);
  const gt = existsSync('private-assets/flyby/opel-gt.glb');
  return text(bench + '/index.html')
    .replace('id="gtChoice" hidden', gt ? 'id="gtChoice"' : 'id="gtChoice" hidden')
    .replace('id="opel"', gt ? 'id="opel" checked' : 'id="opel"')
    .replace('</head>', () => '<style>' + css + '</style></head>')
    .replace(
      /<script type="module" src=".\/main.js"><\/script>/,
      () =>
        '<script type="module">\nconst {flybyAsset}=parent;\n' + js.replaceAll('</script', '<\\/script') + '</script>',
    );
}
const licenses =
  text('LICENSE') +
  text('node_modules/jolt-physics/LICENSE') +
  text('node_modules/three/LICENSE') +
  text('src/vegetation/weedsjs/LICENSE') +
  text('node_modules/cannon-es/LICENSE').replaceAll('*/', '');
const nameOf = (id) => text(`${bench}/${id ? `places/${id}/` : ''}place.js`).match(/name: '([^']+)'/)[1];
const pages = {};
for (const id of PLACE ? [PLACE] : [undefined, ...PLACES])
  pages[id ?? 'collioure'] = {name: nameOf(id), html: await bundle(id)};
const stored = [...assets].map(
  ([path, key]) =>
    `<script type="text/plain" id="${key}" data-type="${mime[extname(path)] ?? 'application/octet-stream'}">${readFileSync(path).toString('base64')}</script>`,
);
const inert = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');
const file = text('scripts/offline-shell.html')
  .replace('/* licenses */', () => '/*\n' + licenses + '*/')
  .replace('<!-- pages -->', () =>
    Object.entries(pages)
      .map(([id, page]) => `<script type="application/json" class="page" id="${id}">${inert(page)}</script>`)
      .join('\n'),
  )
  .replace('<!-- assets -->', () => stored.join('\n'));
if (!stored.length || Object.values(pages).some(({html}) => html.includes('src="./main.js"')))
  throw Error('Offline entry missing');
mkdirSync('dist', {recursive: true});
writeFileSync(`dist/Flyby${PLACE ? '-' + PLACE : ''}.html`, file);
