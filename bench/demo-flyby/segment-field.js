import * as T from 'three';
import {loadPacked, BAY, SOUTH} from './coast.js';
import {float} from './road-surface.js';

// Layout written by scripts/bake-flyby-networks.py: for every texel of the
// bay, the nearest BD TOPO centreline segment as endpoint offsets from the
// texel centre, then two bytes: its kind, and how far along its road the
// kept piece starts, as a share of the centre-line dash period. The shader
// measures the real distance to that segment, so edges stay sharp at any height.
export const FIELD = {size: 2048, step: 0.25, zero: 128, segment: 4, kind: 2};
const FAR = 1e6; // m, further than any edge the field can hold
// Third number of a kind, for the bank of a pond: the water lies on the
// positive side of the segment, at any distance.
const SHORE = 2;
// m of channel in one turn of the flow phase, FLOW_PERIOD in the bake.
export const FLOW = 48;

// GLSL function that finds the edge a point is deepest inside. names: the
// function, its two textures and its table of kinds. `heading` is for streams, whose
// entries also count whole periods. It names a global that receives the way the lines
// run, eased from texel to texel. With Side added, it receives the metres to the left
// of the line, and with Station the metres travelled. period: metres in a phase.
export const nearestGLSL = ({find, segments, entries, table, heading}, count, period) => `
uniform highp sampler2D ${segments},${entries};
uniform vec3 ${table}[${count}];
${heading ? `vec2 ${heading}=vec2(0.);float ${heading}Side=0.,${heading}Station=0.;` : ''}
bool ${find}(vec2 p,vec2 uv,out vec3 kind,out float edge,out float span,out float along){
 kind=vec3(0.);edge=${float(FAR)};span=0.;along=0.;
 vec2 rim=abs(uv-.5);
 if(max(rim.x,rim.y)>=.5)return false;
 vec2 grid=uv*${FIELD.size}.;
 // The bake keeps a segment for every texel within reach of one, so an
 // empty texel here means there is nothing near enough to paint.
 if(texelFetch(${entries},ivec2(grid),0).r==0.)return false;
 ivec2 corner=ivec2(floor(grid-.5));
 ${heading ? 'vec2 between=fract(grid-.5);' : ''}
 for(int k=0;k<4;k++){
  ivec2 cell=clamp(corner+ivec2(k&1,k>>1),ivec2(0),ivec2(${FIELD.size - 1}));
  vec3 entry=texelFetch(${entries},cell,0).rgb*255.;
  int id=int(entry.r+.5);
  if(id==0)continue;
  vec4 ends=(texelFetch(${segments},cell,0)*255.-${FIELD.zero}.)*${float(FIELD.step)};
  vec2 centre=((vec2(cell)+.5)/${FIELD.size}.-.5)*${BAY}.+vec2(0.,${SOUTH}.);
  vec2 a=centre+ends.xy,ab=ends.zw-ends.xy,ap=p-a;
  float t=clamp(dot(ap,ab)/max(dot(ab,ab),1e-4),0.,1.);
  float d=length(ap-ab*t);
  vec3 candidate=${table}[id];
  ${
    heading
      ? `vec2 near=mix(1.-between,between,vec2(k&1,k>>1));
  ${heading}+=near.x*near.y*ab/max(length(ab),1e-3);`
      : ''
  }
  if(candidate.z>${float(SHORE - 0.5)}&&ab.x*ap.y>ab.y*ap.x)d=-d;
  if(d-candidate.x<edge){
   edge=d-candidate.x;span=d;kind=candidate;
   along=entry.g/256.*${float(period)}+t*length(ab);
   ${
     heading
       ? `${heading}Side=(ab.x*ap.y-ab.y*ap.x)/max(length(ab),1e-3);
   ${heading}Station=entry.b*${float(period)}+along;`
       : ''
   }
  }
 }
 return true;
}`;

function texture(bytes, offset, format, channels) {
  const {size} = FIELD;
  const t = new T.DataTexture(new Uint8Array(bytes, offset, size * size * channels), size, size, format);
  t.minFilter = t.magFilter = T.NearestFilter;
  t.needsUpdate = true;
  return t;
}

// Adds a short line to a field already baked, as scripts/bake-flyby-networks.py
// strokes one: each texel within reach keeps the segment whose edge it is deepest in.
const REACH = 14; // m, SEARCH in the bake
export function engrave(bytes, table, points, kind) {
  const {size, step, zero} = FIELD,
    data = new Uint8Array(bytes),
    entries = size * size * FIELD.segment,
    cell = BAY / size;
  const id = table.push(kind) - 1,
    sample = createSampler(bytes.slice(0), table),
    found = {};
  let travelled = 0;
  const best = new Map();
  for (let n = 1; n < points.length; n++) {
    const [[ax, az], [bx, bz]] = [points[n - 1], points[n]],
      dx = bx - ax,
      dz = bz - az,
      length = Math.hypot(dx, dz);
    if (length > REACH) throw Error('Cut an engraved line into shorter pieces');
    const column = (x) => Math.floor((x + BAY / 2) / cell),
      row = (z) => column(z - SOUTH);
    for (let j = row(Math.min(az, bz) - REACH); j <= row(Math.max(az, bz) + REACH); j++)
      for (let i = column(Math.min(ax, bx) - REACH); i <= column(Math.max(ax, bx) + REACH); i++) {
        if (i < 0 || j < 0 || i >= size || j >= size) continue;
        const x = (i + 0.5) * cell - BAY / 2,
          z = (j + 0.5) * cell - BAY / 2 + SOUTH,
          t = T.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / length ** 2, 0, 1),
          distance = Math.hypot(ax + dx * t - x, az + dz * t - z),
          k = j * size + i,
          edge = distance - kind[0];
        const kept = best.get(k) ?? (sample(x, z, found) ? found.distance - found.half : Infinity);
        if (distance > REACH || edge >= kept) continue;
        best.set(k, edge);
        [ax - x, az - z, bx - x, bz - z].forEach((v, c) => (data[k * FIELD.segment + c] = Math.round(v / step) + zero));
        data[entries + k * FIELD.kind] = id;
        data[entries + k * FIELD.kind + 1] = Math.round((travelled % FLOW) / FLOW * 256) % 256;
      }
    travelled += length;
  }
}

// turns: the file ends with a byte per texel that counts whole periods, the third number of an entry.
export async function loadField(url, edit, turns = false) {
  const {size} = FIELD,
    cells = size * size,
    end = cells * (FIELD.segment + FIELD.kind);
  const bytes = await loadPacked(url);
  if (bytes.byteLength !== end + (turns ? cells : 0)) throw Error('Invalid segment field');
  edit?.(bytes);
  const segments = texture(bytes, 0, T.RGBAFormat, FIELD.segment),
    entries = turns
      ? texture(withTurns(new Uint8Array(bytes, cells * FIELD.segment), cells), 0, T.RGBAFormat, 4)
      : texture(bytes, cells * FIELD.segment, T.RGFormat, FIELD.kind);
  return {
    bytes,
    segments,
    entries,
    dispose() {
      segments.dispose();
      entries.dispose();
    },
  };
}

function withTurns(packed, cells) {
  const entries = new Uint8Array(cells * 4);
  for (let k = 0; k < cells; k++) {
    if (!packed[k * 2]) continue;
    entries[k * 4] = packed[k * 2];
    entries[k * 4 + 1] = packed[k * 2 + 1];
    entries[k * 4 + 2] = packed[cells * 2 + k];
  }
  return entries.buffer;
}

// The same lookup on the CPU, for grading the terrain and placing things
// beside roads. sample(x, z, out) writes the road whose edge the point is
// deepest inside, with the nearest point of its centreline, and returns
// false when no centreline is within the field's reach. It allocates nothing.
// turns: for streams, whose file counts whole periods. out then also gets the metres
// travelled, `station`, and those to the left of the line, `side`.
export function createSampler(bytes, table, turns = false) {
  const {size, step, zero} = FIELD;
  const data = new Uint8Array(bytes),
    kinds = size * size * FIELD.segment;
  return function sample(x, z, out) {
    const i0 = Math.floor((x / BAY + 0.5) * size - 0.5),
      j0 = Math.floor(((z - SOUTH) / BAY + 0.5) * size - 0.5);
    let edge = Infinity;
    for (let k = 0; k < 4; k++) {
      const i = i0 + (k & 1),
        j = j0 + (k >> 1);
      if (i < 0 || j < 0 || i >= size || j >= size) continue;
      const id = data[kinds + (j * size + i) * FIELD.kind];
      if (!id) continue;
      const at = (j * size + i) * FIELD.segment;
      const cx = ((i + 0.5) / size - 0.5) * BAY,
        cz = ((j + 0.5) / size - 0.5) * BAY + SOUTH;
      const ax = cx + (data[at] - zero) * step,
        az = cz + (data[at + 1] - zero) * step;
      const dx = cx + (data[at + 2] - zero) * step - ax,
        dz = cz + (data[at + 3] - zero) * step - az;
      const t = T.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / Math.max(dx * dx + dz * dz, 1e-4), 0, 1);
      const px = ax + dx * t,
        pz = az + dz * t,
        kind = table[id],
        inside = kind[2] === SHORE && dx * (z - az) > dz * (x - ax);
      const distance = Math.hypot(px - x, pz - z) * (inside ? -1 : 1);
      if (distance - kind[0] >= edge) continue;
      edge = distance - kind[0];
      out.distance = distance;
      out.half = kind[0];
      out.level = kind[1];
      out.rail = kind[2] === 1;
      out.x = px;
      out.z = pz;
      if (turns) {
        const length = Math.hypot(dx, dz);
        out.station = (data[kinds + size * size * FIELD.kind + j * size + i] + data[kinds + (j * size + i) * FIELD.kind + 1] / 256) * FLOW + t * length;
        out.side = (dx * (z - az) - dz * (x - ax)) / Math.max(length, 1e-3);
      }
    }
    return edge < Infinity;
  };
}
