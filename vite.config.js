import {defineConfig} from 'vite';
import {resolve} from 'node:path';

export default defineConfig(({command}) => ({
  root: 'bench/demo-flyby',
  base: process.env.BASE_PATH ?? '/', // GitHub Pages serves the site under /<repo>/
  publicDir: command === 'serve' ? resolve('private-assets') : false, // local models only, never published
  optimizeDeps: {exclude: ['jolt-physics']},
  build: {target: 'esnext', outDir: resolve('dist'), emptyOutDir: true},
  server: {open: '/', fs: {allow: [resolve('.')]}},
}));
