import {defineConfig} from 'vite';

export default defineConfig({
  publicDir: 'private-assets', // local models only, see private-assets/README.md
  optimizeDeps: {exclude: ['jolt-physics']},
  build: {target: 'esnext'},
  server: {open: '/bench/demo-flyby/'},
});
