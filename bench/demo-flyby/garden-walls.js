import * as T from 'three';
import {hash2} from '../../src/core/hash.js';
import {float} from './road-surface.js';
import {SKIN_LAYER} from './wall-skins.js';

// Garden walls with their coping, and the pillars of the gates, in the skins of the façades.
const WALL = {
  step: 6, // m between two sections
  foot: 0.5, // m below ground
  relief: [40, 110], // m over which the skin's relief fades
};
const TILES = [0.42, 0.17, 0.09]; // linear terracotta
// skin and scale: slice of the façade skins, and how much larger than on a house.
// half: half thickness, m. cap: height, overhang and colour of the coping. bare: the joints are mortar.
const KINDS = {
  render: {skin: 'render', half: 0.11, colours: [[0.62, 0.52, 0.38], [0.68, 0.63, 0.54], [0.6, 0.45, 0.33]], cap: [0.06, 0.04, [0.5, 0.46, 0.4]]},
  block: {skin: 'block', half: 0.1, colours: [[0.36, 0.35, 0.32], [0.44, 0.42, 0.38]], cap: [0.05, 0.02, [0.4, 0.39, 0.36]]},
  stone: {skin: 'schist', half: 0.24, bare: 1, colours: [[0.3, 0.23, 0.16], [0.34, 0.28, 0.21]]},
  boulders: {skin: 'schist', scale: 3.4, half: 0.6, bare: 1, colours: [[0.3, 0.25, 0.19]]},
  tiled: {skin: 'render', half: 0.11, colours: [[0.62, 0.52, 0.38], [0.64, 0.44, 0.2]], cap: [0.1, 0.09, TILES], ribs: 1},
};
export const wallHalf = (kind) => KINDS[kind].half;
const PILLAR = {half: 0.2, above: 0.12, cap: [0.07, 0.05]};
const FLAT = -1; // skin of a coping

export function wallMaterial(shared, lighting) {
  return new T.ShaderMaterial({
    uniforms: shared,
    vertexShader: `
attribute vec3 paint;
attribute vec3 skin; // slice, scale, bare or ribs
varying vec3 site,slope,colour,dress;
varying vec2 metric;
void main(){
 site=position;slope=normal;colour=paint;dress=skin;metric=uv;
 gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
}`,
    fragmentShader: `
varying vec3 site,slope,colour,dress;
varying vec2 metric;
uniform highp sampler2DArray wallSkins;
${lighting}
void main(){
 vec3 n=normalize(slope),base=colour;
 float near=1.-smoothstep(${WALL.relief.map(float).join(',')},distance(cameraPosition,site));
 if(dress.x>-.5){
  vec4 t=texture(wallSkins,vec3(metric/dress.y,floor(dress.x+.5)));
  if(dress.z>.5)base=mix(vec3(.2,.17,.13),base,t.a);
  base*=2.*t.b;
  vec3 along=normalize(vec3(n.z,0.,-n.x)+vec3(1e-4,0.,0.));
  n=normalize(n+near*(along*(2.*t.x-1.)+cross(n,along)*(2.*t.y-1.)));
  // Rain splashes the foot.
  base*=1.-.3*exp(-3.*max(0.,metric.y));
 }else if(dress.z>.5){
  // Round tiles laid across the wall.
  float wave=sin(metric.x*31.4);
  base*=mix(.8,.72+.3*wave,near);
 }
 gl_FragColor=vec4(illuminate(site,n,base,vec3(0.)),1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`,
  });
}

const newell = new T.Vector3(),
  edge = new T.Vector3();
function quad(sink, corners, uvs, out, colour, skin) {
  newell.subVectors(corners[1], corners[0]).cross(edge.subVectors(corners[3], corners[0])).normalize();
  const flip = newell.dot(out) < 0,
    start = sink.position.length / 3;
  if (flip) newell.negate();
  corners.forEach((c, i) => {
    sink.position.push(c.x, c.y, c.z);
    sink.normal.push(newell.x, newell.y, newell.z);
    sink.uv.push(...uvs[i]);
    sink.paint.push(...colour);
    sink.skin.push(...skin);
  });
  sink.index.push(...(flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]).map((k) => start + k));
}
// A length of wall between p and q {x, z, along}: [low, high] above the bottom at each end.
function block(sink, p, q, half, bottoms, tops, colour, skin, closed) {
  const length = Math.hypot(q.x - p.x, q.z - p.z),
    ax = (q.x - p.x) / length,
    az = (q.z - p.z) / length;
  const at = (s, side, y) => new T.Vector3(s.x - az * side, y, s.z + ax * side);
  const u = [p.along, q.along];
  for (const w of [1, -1])
    quad(
      sink,
      [at(p, w * half, bottoms[0]), at(q, w * half, bottoms[1]), at(q, w * half, tops[1]), at(p, w * half, tops[0])],
      [[u[0], 0], [u[1], 0], [u[1], tops[1] - bottoms[1]], [u[0], tops[0] - bottoms[0]]],
      new T.Vector3(-az * w, 0, ax * w),
      colour,
      skin,
    );
  quad(
    sink,
    [at(p, half, tops[0]), at(p, -half, tops[0]), at(q, -half, tops[1]), at(q, half, tops[1])],
    [[u[0], 0], [u[0], 2 * half], [u[1], 2 * half], [u[1], 0]],
    new T.Vector3(0, 1, 0),
    colour,
    skin,
  );
  if (!closed) return;
  for (const [s, k, w] of [[p, 0, -1], [q, 1, 1]])
    quad(
      sink,
      [at(s, half, bottoms[k]), at(s, -half, bottoms[k]), at(s, -half, tops[k]), at(s, half, tops[k])],
      [[0, 0], [2 * half, 0], [2 * half, tops[k] - bottoms[k]], [0, tops[k] - bottoms[k]]],
      new T.Vector3(ax * w, 0, az * w),
      colour,
      skin,
    );
}
const dress = (kind) => [SKIN_LAYER[kind.skin].layer, SKIN_LAYER[kind.skin].metres * (kind.scale ?? 1), kind.bare ?? 0];
const colourOf = (kind, seed) => kind.colours[Math.floor(hash2(...seed, 6) * kind.colours.length)];

export function buildWall(line, style, height, sink) {
  const kind = KINDS[style.base],
    colour = colourOf(kind, line.seed),
    skin = dress(kind),
    [thick, over, capColour] = kind.cap ?? [];
  let previous,
    along = 0;
  for (const s of line.stations(WALL.step)) {
    along = s.first ? 0 : along + s.step;
    const here = {...s, along, y: height(s.x, s.z)};
    if (!s.first) {
      const pair = [previous.y, here.y],
        tops = pair.map((y) => y + style.low - (thick ?? 0));
      block(sink, previous, here, kind.half, pair.map((y) => y - WALL.foot), tops, colour, skin, previous.first || s.last);
      if (kind.cap) block(sink, previous, here, kind.half + over, tops, pair.map((y) => y + style.low), capColour, [FLAT, 1, kind.ribs ?? 0], true);
    }
    previous = here;
  }
}

// The two pillars of a gate from a to b, high m tall.
export function buildPillars({a, b, base, high}, height, sink) {
  const kind = KINDS[base],
    colour = colourOf(kind, [a.x, a.z]),
    length = Math.hypot(b.x - a.x, b.z - a.z),
    ax = (b.x - a.x) / length,
    az = (b.z - a.z) / length;
  for (const [s, w] of [[a, 1], [b, -1]]) {
    const ends = (reach) => [-reach, reach].map((d) => ({x: s.x + ax * (w * PILLAR.half + d), z: s.z + az * (w * PILLAR.half + d), along: d + reach})),
      y = height(s.x, s.z),
      top = y + high + PILLAR.above;
    block(sink, ...ends(PILLAR.half), PILLAR.half, [y - WALL.foot, y - WALL.foot], [top, top], colour, dress(kind), true);
    const [thick, over] = PILLAR.cap;
    block(sink, ...ends(PILLAR.half + over), PILLAR.half + over, [top, top], [top + thick, top + thick], (kind.cap ?? KINDS.render.cap)[2], [FLAT, 1, 0], true);
  }
}
export const pillarWidth = 2 * PILLAR.half;
