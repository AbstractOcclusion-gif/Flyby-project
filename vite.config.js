import {defineConfig} from 'vite';
import {resolve} from 'node:path';
import {overlay, PLACE} from './scripts/place-overlay.mjs';

export default defineConfig(({command}) => ({
  root: 'bench/demo-flyby',
  base: process.env.BASE_PATH ?? '/', // GitHub Pages serves the site under /<repo>/
  publicDir: command === 'serve' ? resolve('private-assets') : false, // local models only, never published
  plugins: [
    {name: 'flyby-place', enforce: 'pre', transform: (code, id) => (/\.m?js$/.test(id) ? overlay(code, id) : null)},
    // Each place is a page in a folder of its own, beside the same assets. scripts/places-menu.mjs writes the page above them.
    {
      name: 'flyby-folder',
      enforce: 'post',
      generateBundle(_, files) {
        files['index.html'].fileName = (PLACE ?? 'collioure') + '/index.html';
      },
    },
  ],
  optimizeDeps: {exclude: ['jolt-physics']},
  build: {target: 'esnext', outDir: resolve('dist'), emptyOutDir: !PLACE},
  server: {open: '/', fs: {allow: [resolve('.')]}},
}));
