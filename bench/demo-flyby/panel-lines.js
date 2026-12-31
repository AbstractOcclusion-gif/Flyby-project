// A normal map from an aircraft's paint: what is a little darker than its surroundings is a panel line, a rivet or a
// vent, and lies deeper. The F-14 comes with its colours only.
import * as T from 'three';

const AROUND = 8, // pixels averaged as the surroundings
  DEEPEST = 0.12, // of the brightness. A painted marking is no deeper than a panel line
  STRENGTH = 7; // slope for each unit of brightness per pixel

// light: brightness 0 to 1 of each pixel, around: that of its surroundings. Returns RGBA normals.
export function panelNormals(light, around, width, height) {
  const depth = light.map((l, i) => Math.max(-DEEPEST, Math.min(0, l - around[i])));
  const data = new Uint8ClampedArray(4 * width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const at = (i, j) => depth[Math.min(height - 1, Math.max(0, j)) * width + Math.min(width - 1, Math.max(0, i))];
      const nx = STRENGTH * (at(x - 1, y) - at(x + 1, y)),
        ny = STRENGTH * (at(x, y - 1) - at(x, y + 1)),
        scale = 127.5 / Math.hypot(nx, ny, 1);
      data.set([127.5 + nx * scale, 127.5 + ny * scale, 127.5 + scale, 255], 4 * (y * width + x));
    }
  return data;
}

export function panelLines(map) {
  const {image} = map,
    {width, height} = image;
  const canvas = document.createElement('canvas'),
    small = document.createElement('canvas');
  Object.assign(canvas, {width, height});
  Object.assign(small, {width: width / AROUND, height: height / AROUND});
  const pen = canvas.getContext('2d', {willReadFrequently: true});
  function brightness(source) {
    pen.drawImage(source, 0, 0, width, height);
    const {data} = pen.getImageData(0, 0, width, height);
    return Float32Array.from({length: width * height}, (_, i) => (data[4 * i] + data[4 * i + 1] + data[4 * i + 2]) / 765);
  }
  const light = brightness(image);
  small.getContext('2d').drawImage(image, 0, 0, small.width, small.height);
  const around = brightness(small);
  pen.putImageData(new ImageData(panelNormals(light, around, width, height), width, height), 0, 0);
  const normals = new T.CanvasTexture(canvas);
  for (const key of ['wrapS', 'wrapT', 'flipY', 'channel', 'anisotropy']) normals[key] = map[key];
  return normals;
}
