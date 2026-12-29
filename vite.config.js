import {defineConfig} from 'vite';
import {resolve} from 'node:path';
import {overlay, PLACE} from './scripts/place-overlay.mjs';

export default defineConfig(({command}) => ({
  root: 'bench/demo-flyby',
  base: process.env.BASE_PATH ?? '/', // GitHub Pages serves the site under /<repo>/
  publicDir: command === 'serve' ? resolve('private-assets') : false, // local models only, never published
  plugins: [
    {name: 'flyby-place', enforce: 'pre', transform: (code, id) => (/\.m?js$/.test(id) ? overlay(code, id) : null)},
    // Another place is a page in a folder of its own, beside the same assets.
    {
      name: 'flyby-folder',
      enforce: 'post',
      generateBundle(_, files) {
        if (PLACE) files['index.html'].fileName = PLACE + '/index.html';
      },
    },
  ],
  optimizeDeps: {exclude: ['jolt-physics']},
  build: {target: 'esnext', outDir: resolve('dist'), emptyOutDir: !PLACE},
  server: {open: '/', fs: {allow: [resolve('.')]}},
}));
