import {defineConfig} from 'vite';
import {resolve} from 'node:path';
import {overlay} from './scripts/place-overlay.mjs';

export default defineConfig(({command}) => ({
  root: 'bench/demo-flyby',
  base: process.env.BASE_PATH ?? '/', // GitHub Pages serves the site under /<repo>/
  publicDir: command === 'serve' ? resolve('private-assets') : false, // local models only, never published
  plugins: [{name: 'flyby-place', enforce: 'pre', transform: (code, id) => (/\.m?js$/.test(id) ? overlay(code, id) : null)}],
  optimizeDeps: {exclude: ['jolt-physics']},
  build: {target: 'esnext', outDir: resolve('dist'), emptyOutDir: true},
  server: {open: '/', fs: {allow: [resolve('.')]}},
}));
