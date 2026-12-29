// Bakes the meadow plants of WeedsJS (MIT, Max Liebscher) into one picture atlas, side by side in GRID columns and rows.
// node scripts/bake-flyby-meadow.mjs <WeedsJS checkout> <output folder>, with puppeteer-core installed and CHROMIUM set.
// Writes meadow.webp, and meadow.json with the size in metres that each cell shows.
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {writeFileSync} from 'node:fs';
import {resolve} from 'node:path';

const [weeds, out] = process.argv.slice(2).map((p) => resolve(p));
const puppeteer = createRequire(resolve('package.json'))('puppeteer-core');
// species, plants in the clump, width of the clump (m), ripeness where it is not .8: what suits a dry Mediterranean bank.
const PLANTS = [
  // Kinds that fill a patch on their own.
  ['poppy', 7, 0.42],
  ['oxeyeDaisy', 6, 0.4],
  ['wildCarrot', 3, 0.4],
  ['chicory', 3, 0.4],
  ['yarrow', 4, 0.36],
  ['dandelion', 4, 0.36, 0.5],
  ['bugloss', 3, 0.34],
  ['brownKnapweed', 4, 0.36],
  ['crimsonClover', 7, 0.36],
  // Kinds that stand alone.
  ['lavender', 1, 0],
  ['mullein', 1, 0],
  ['thistle', 2, 0.3],
  // Grasses. The game gives them the colour of the ground.
  ['meadow', 46, 0.7],
  ['meadow', 30, 0.9],
  ['hay', 16, 0.6],
  ['oats', 12, 0.6],
];
const GRID = 4,
  CELL = 256;
const {outputFiles} = await build({
  stdin: {
    resolveDir: resolve('.'),
    contents: `
    import * as THREE from 'three';
    import {createPlantGeometry, plantCatalog} from ${JSON.stringify(weeds + '/src/geometry.js')};
    window.bake = (plants, grid, cell) => {
      const size = grid * cell, over = 4;
      const renderer = new THREE.WebGLRenderer({alpha: true, antialias: true, preserveDrawingBuffer: true, premultipliedAlpha: false});
      renderer.setSize(cell * over, cell * over);
      renderer.setClearColor(0, 0);
      const sheet = Object.assign(document.createElement('canvas'), {width: size, height: size}), c = sheet.getContext('2d');
      c.imageSmoothingQuality = 'high';
      let seed = 7;
      const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const sizes = plants.map(([name, count, wide, maturity = .8], k) => {
        const scene = new THREE.Scene(), box = new THREE.Box3();
        for (let i = 0; i < count; i++) {
          const g = createPlantGeometry(name, {variant: i % plantCatalog[name].variants, lod: 'near', seed: i + 1, maturity, growth: 1});
          // Pigment under a soft overcast sky: the game adds the sun. Lower parts stand in the shade of the clump.
          const m = new THREE.Mesh(g, new THREE.ShaderMaterial({vertexColors: true, side: THREE.DoubleSide,
            vertexShader: 'varying vec3 tint;varying vec3 n;varying float y;void main(){tint=color;n=normalize(mat3(modelMatrix)*normal);vec4 p=modelMatrix*vec4(position,1.);y=p.y;gl_Position=projectionMatrix*viewMatrix*p;}',
            fragmentShader: 'varying vec3 tint;varying vec3 n;varying float y;void main(){float s=(.72+.28*abs(n.y)+.12*n.x)*mix(.55,1.,smoothstep(0.,.3,y));gl_FragColor=vec4(pow(clamp(tint*s,0.,1.),vec3(1./2.2)),1.);}'}));
          m.rotation.y = random() * 6.28;
          if (count > 1) m.position.set((((i + .5) / count) - .5) * wide + (random() - .5) * wide / count, 0, (random() - .5) * wide);
          m.scale.setScalar(.8 + .3 * random());
          m.updateMatrixWorld(true);
          scene.add(m); box.expandByObject(m);
        }
        const w = Math.max(-box.min.x, box.max.x) * 2.04, h = box.max.y * 1.02;
        const eye = new THREE.OrthographicCamera(-w / 2, w / 2, h, 0, .01, 20);
        eye.position.z = 10;
        renderer.render(scene, eye);
        c.drawImage(renderer.domElement, (k % grid) * cell + 2, Math.floor(k / grid) * cell + 2, cell - 4, cell - 2);
        return [+w.toFixed(3), +h.toFixed(3)];
      });
      // Spread the colour of each cell under its empty parts, so that small picture levels get no dark rims.
      const image = c.getImageData(0, 0, size, size), d = image.data;
      for (let k = 0; k < plants.length; k++) {
        const x0 = (k % grid) * cell, y0 = Math.floor(k / grid) * cell, mean = [0, 0, 0]; let n = 0;
        const each = (f) => { for (let y = y0; y < y0 + cell; y++) for (let x = x0; x < x0 + cell; x++) f((y * size + x) * 4); };
        each((i) => { if (d[i + 3] > 200) { n++; for (let j = 0; j < 3; j++) mean[j] += d[i + j]; } });
        each((i) => { if (d[i + 3] < 8) { for (let j = 0; j < 3; j++) d[i + j] = mean[j] / n; d[i + 3] = 1; } });
      }
      c.putImageData(image, 0, 0);
      return {sizes, picture: sheet.toDataURL('image/webp', .9)};
    };`,
  },
  bundle: true,
  write: false,
  format: 'iife',
  alias: {three: resolve('node_modules/three')},
});
const browser = await puppeteer.launch({
  executablePath: process.env.CHROMIUM,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  const page = await browser.newPage();
  await page.addScriptTag({content: outputFiles[0].text});
  const {sizes, picture} = await page.evaluate((...a) => window.bake(...a), PLANTS, GRID, CELL);
  writeFileSync(out + '/meadow.webp', Buffer.from(picture.split(',')[1], 'base64'));
  writeFileSync(out + '/meadow.json', JSON.stringify({grid: GRID, plants: PLANTS.map(([name], i) => [name, ...sizes[i]])}) + '\n');
} finally {
  await browser.close();
}
