import * as T from 'three';
import fronts from './assets/fronts.json' with {type: 'json'};
import {hash2} from '../../src/core/hash.js';
import {float} from './road-surface.js';

// Fronts read on street photos: each opening stands where it is on the real
// wall, in metres. fronts.json holds the readings, with their photo and licence.
// The wall below is left plain (role BLANK) and the openings are one static mesh.
// A front with `panel` has a colour of its own: its house shares an outline with the next.
export const BLANK = 9; // role of an edge, see frontage-plan.js
const MATCH = {away: 1, turn: 0.97}; // m off the line that was read, cosine
const FRONT = {
  near: 280, // m, the closest reach of the surveyed walls in village.js
  proud: 0.03, // m from the wall to a pane
  render: 0.012, // m from the wall to the colour of a panel
  edge: 0.15, // m kept to the corner of a wall, and under its eaves
  least: 0.35, // m of height worth drawing
  surround: [0.17, 0.02], // m wide, m proud
  sill: [0.1, 0.07, 0.13], // m past the opening, high, deep
  leaf: [0.05, 0.035], // m off the wall and thickness of an open shutter
  recess: {window: 0.16, closed: 0.07, door: 0.2, gate: 0.28}, // m
  arch: 0.3, // rise over width
};
const LANDING = {from: 0.5, wide: 0.35, deep: 1.1, rise: 0.17, tread: 0.28}; // m, a door from that high up gets steps
const STONE = [0.55, 0.47, 0.34]; // linear
const KIND = {window: 0, closed: 1, door: 2, gate: 3, stone: 4, leaf: 5, render: 6};

// The edges of a building that lie on a front, with the openings that fall on each.
export function matchFronts({hull}, list = fronts) {
  const found = [];
  for (const front of list) {
    const [ax, az] = front.from,
      length = Math.hypot(front.to[0] - ax, front.to[1] - az),
      [tx, tz] = [(front.to[0] - ax) / length, (front.to[1] - az) / length];
    for (const edge of hull.edges) {
      const [dx, dz] = [edge.x - ax, edge.z - az],
        along = dx * tx + dz * tz;
      if (Math.abs(dx * tz - dz * tx) > MATCH.away || along < 0 || along > length) continue;
      if (Math.abs(edge.c * tx - edge.s * tz) < MATCH.turn) continue;
      const openings = front.openings.flatMap((o) => {
        // Metres from the middle of the edge, along (c, -s).
        const u = (o.at[0] - edge.x) * edge.c - (o.at[1] - edge.z) * edge.s,
          room = edge.span - FRONT.edge - o.size[0] / 2;
        return Math.abs(u) <= edge.span && room >= 0 ? [{...o, u: T.MathUtils.clamp(u, -room, room)}] : [];
      });
      found.push({edge, front, openings});
    }
  }
  return found;
}
// Called by planFrontage: plain walls in the colour seen on the photo.
export function clearFronts(entry, paint, j) {
  entry.seen ??= matchFronts(entry).sort((a, b) => a.openings.length - b.openings.length);
  for (const {edge, front} of entry.seen) {
    Object.assign(edge, {role: BLANK, bays: 1, door: 0});
    // One colour a building: that of the front with the most openings comes last.
    if (front.paint && !front.panel) paint.set(front.paint, j + 4);
  }
}

const vertexShader = `
attribute vec3 paint;
attribute vec4 make; // kind, arched, width, height
varying vec3 site,slope,colour;
varying vec2 metric;
varying vec4 trait;
void main(){
 site=position;slope=normal;colour=paint;metric=uv;trait=make;
 gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
}`;
const fragmentShader = (lighting) => `
varying vec3 site,slope,colour;
varying vec2 metric;
varying vec4 trait;
${lighting}
// A strip of half width h around 0, one every s metres.
float line(float p,float s,float h){
 float d=abs(fract(p/s+.5)-.5)*s,w=max(fwidth(p),.002);
 return (1.-smoothstep(h-w*.5,h+w*.5,d))*(1.-smoothstep(.25*s,.6*s,w));
}
float inside(vec2 p,vec2 a,vec2 b){vec2 q=step(a,p)*step(p,b);return q.x*q.y;}
void main(){
 if(distance(cameraPosition,site)>${float(FRONT.near)})discard;
 float kind=trait.x,wide=trait.z,high=trait.w;
 if(trait.y>.5){
  float t=2.*metric.x/wide-1.,rise=${float(FRONT.arch)}*wide;
  if(metric.y>high-rise*(1.-sqrt(max(0.,1.-t*t))))discard;
 }
 vec3 n=normalize(slope),base=colour,glow=vec3(0.);
 if(kind<3.5){
  // The pane lies back in the wall: follow the view ray to it, or to the reveal on its way.
  float depth=kind<.5?${float(FRONT.recess.window)}:kind<1.5?${float(FRONT.recess.closed)}:kind<2.5?${float(FRONT.recess.door)}:${float(FRONT.recess.gate)};
  vec3 V=normalize(cameraPosition-site),right=vec3(n.z,0.,-n.x);
  float front=max(.12,dot(V,n));
  vec2 q=metric-vec2(dot(V,right),V.y)/front*depth;
  float room=high;
  if(trait.y>.5){float t=clamp(2.*q.x/wide-1.,-1.,1.);room-=${float(FRONT.arch)}*wide*(1.-sqrt(1.-t*t));}
  if(q.x<0.||q.x>wide||q.y<0.||q.y>room)base=vec3(${STONE.map(float).join(',')})*(q.y>room?.42:.7);
  else{
   vec2 half2=abs(q-vec2(.5*wide,.5*high));
   if(kind<.5){
    float frame=1.-inside(q,vec2(.055),vec2(wide,high)-.055);
    frame=max(frame,1.-step(.03,half2.x));
    frame=max(frame,line(q.y-.5*high,high*.36,.012)*step(.7,high));
    vec3 glass=vec3(.02,.032,.042)+vec3(.24,.3,.37)*pow(1.-front,3.);
    // Net curtains behind some of them.
    float net=step(.55,fract(dot(floor(site.xz*.7),vec2(.37,.73))));
    glass+=net*vec3(.11,.105,.095)*(.7+.3*sin(q.x*70.));
    base=mix(glass,vec3(.5,.47,.42),frame);
    glow=vec3(.9,.45,.16)*(1.-frame)*step(.45,fract(dot(floor(site.xz*.7),vec2(.61,.17))));
   }else if(kind<1.5){
    base*=1.-.45*line(q.x,.105,.005);
    base*=1.-.7*(1.-smoothstep(.006,.014,half2.x));
    float bar=max(1.-smoothstep(.04,.046,abs(q.y-.2*high)),1.-smoothstep(.04,.046,abs(q.y-.8*high)));
    base*=1.+.16*bar;
   }else if(kind<2.5){
    vec2 cell=vec2(wide*.5,high*.29),p=abs(fract(q/cell)-.5)*cell;
    vec2 rim=.5*cell-p;
    base*=1.-.32*(1.-smoothstep(.0,.03,abs(min(rim.x,rim.y)-.09)));
    if(high>2.35&&q.y>2.08)base=mix(vec3(.025,.036,.045),base,step(.5*wide-.07,half2.x));
    base+=vec3(.25,.18,.07)*inside(q,vec2(wide-.14,.98),vec2(wide-.1,1.1));
   }else{
    base*=1.-.4*line(q.x,.17,.006);
    base*=1.-.75*(1.-smoothstep(.008,.018,half2.x));
    float bar=max(1.-smoothstep(.06,.068,abs(q.y-.22*high)),1.-smoothstep(.06,.068,abs(q.y-.62*high)));
    base*=1.-.2*bar;
   }
   base*=.5+.5*smoothstep(0.,.4,room-q.y);
  }
 }else if(kind<4.5)base*=.92+.16*fract(dot(floor(metric/vec2(.4,.3)),vec2(.37,.61)));
 else if(kind<5.5){
  base*=1.-.4*line(metric.y,.075,.012);
  base*=1.+.12*(1.-inside(metric,vec2(.045),vec2(wide,high)-.045));
 }
 gl_FragColor=vec4(illuminate(site,n,base,glow),1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;

const linear = (rgb) => rgb.map((v) => (v / 255) ** 2.2);

// Quads and boxes in the frame of one wall: u along it as seen from the street, y up, d out of it.
function wallFrame({x, z, c, s}, sink) {
  const right = new T.Vector3(c, 0, -s),
    out = new T.Vector3(s, 0, c),
    up = new T.Vector3(0, 1, 0);
  const at = (u, y, d) => new T.Vector3(x, y, z).addScaledVector(right, u).addScaledVector(out, d);
  function quad(corners, normal, size, paint, kind, arch = 0) {
    const first = sink.position.length / 3;
    corners.forEach((p, i) => {
      sink.position.push(p.x, p.y, p.z);
      sink.normal.push(normal.x, normal.y, normal.z);
      sink.uv.push(i % 3 ? size[0] : 0, i > 1 ? size[1] : 0);
      sink.paint.push(...paint);
      sink.make.push(kind, arch, ...size);
    });
    sink.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  const face = (u, w, y0, y1, d, paint, kind, arch) =>
    quad([at(u - w / 2, y0, d), at(u + w / 2, y0, d), at(u + w / 2, y1, d), at(u - w / 2, y1, d)], out, [w, y1 - y0], paint, kind, arch);
  function box(u, w, y0, y1, d0, d1, paint, kind) {
    face(u, w, y0, y1, d1, paint, kind);
    const [l, r, h, deep] = [u - w / 2, u + w / 2, y1 - y0, d1 - d0];
    quad([at(l, y1, d1), at(r, y1, d1), at(r, y1, d0), at(l, y1, d0)], up, [w, deep], paint, KIND.stone);
    quad([at(r, y0, d1), at(r, y0, d0), at(r, y1, d0), at(r, y1, d1)], right, [deep, h], paint, KIND.stone);
    quad([at(l, y0, d0), at(l, y0, d1), at(l, y1, d1), at(l, y1, d0)], right.clone().negate(), [deep, h], paint, KIND.stone);
  }
  return {face, box, at};
}

function buildPanel(edge, {from, to, paint}, height, eaves, {face, at}) {
  const [a, b] = [from, to].map(([x, z]) => T.MathUtils.clamp((x - edge.x) * edge.c - (z - edge.z) * edge.s, -edge.span, edge.span)),
    foot = Math.min(...[a, b].map((u) => at(u, 0, 0.5)).map(({x, z}) => height(x, z)));
  face((a + b) / 2, Math.abs(b - a), foot - LANDING.from, eaves, FRONT.render, linear(paint), KIND.render);
}

function buildOpening({u, size: [w, low, high], kind, colour, shutters, surround, arch}, ground, eaves, {face, box}) {
  const y0 = ground + low,
    y1 = Math.min(ground + high, eaves - FRONT.edge),
    paint = linear(colour);
  if (y1 - y0 < FRONT.least) return false;
  if (surround) {
    const [rim, proud] = FRONT.surround;
    face(u, w + 2 * rim, y0 - (kind === 'window' ? rim : 0), Math.min(y1 + rim, eaves), proud, STONE, KIND.stone, arch);
  }
  face(u, w, y0, y1, FRONT.proud, paint, KIND[kind], arch);
  if (kind === 'window' || (kind === 'closed' && low > 0)) {
    const [past, tall, deep] = FRONT.sill;
    box(u, w + 2 * past, y0 - tall, y0, 0, deep, STONE, KIND.stone);
  }
  if (shutters) {
    const [off, thick] = FRONT.leaf;
    for (const side of [-1, 1]) box(u + side * (0.75 * w + 0.03), w / 2, y0, y1, off, off + thick, paint, KIND.leaf);
  }
  if (kind === 'door' && low > LANDING.from) {
    const steps = Math.floor(low / LANDING.rise),
      half = w / 2 + LANDING.wide;
    box(u, 2 * half, ground - LANDING.from, y0, 0, LANDING.deep, STONE, KIND.stone);
    for (let k = 1; k <= steps; k++)
      box(u - half - (k - 0.5) * LANDING.tread, LANDING.tread, ground - LANDING.from, y0 - k * LANDING.rise, 0, LANDING.deep, STONE, KIND.stone);
  }
  return true;
}

export function createSeenFronts({scene, entries, height, shared, lighting}) {
  const material = new T.ShaderMaterial({uniforms: shared, vertexShader, fragmentShader: fragmentShader(lighting)});
  let mesh = null,
    drawn = 0;
  // Once the ground has its fine relief.
  function build() {
    const sink = {position: [], normal: [], uv: [], paint: [], make: [], index: []};
    for (const entry of entries.filter(Boolean))
      for (const {edge, front, openings} of entry.seen ?? []) {
        if (front.panel) buildPanel(edge, front, height, entry.b.top, wallFrame(edge, sink));
        for (const opening of openings) {
          const frame = wallFrame(edge, sink),
            foot = frame.at(opening.u, 0, 0.5);
          if (buildOpening(opening, height(foot.x, foot.z), entry.b.top, frame)) drawn++;
        }
      }
    const geometry = new T.BufferGeometry();
    for (const [name, width] of [['position', 3], ['normal', 3], ['uv', 2], ['paint', 3], ['make', 4]])
      geometry.setAttribute(name, new T.Float32BufferAttribute(sink[name], width));
    geometry.setIndex(sink.index);
    geometry.computeBoundingSphere();
    mesh = new T.Mesh(geometry, material);
    mesh.name = 'Seen fronts';
    scene.add(mesh);
  }
  return {
    get drawn() {
      return drawn;
    },
    update({position: p}, {quayCounts, footprints}) {
      if (!mesh) build();
      const {center, radius} = mesh.geometry.boundingSphere;
      mesh.visible = quayCounts && footprints && drawn > 0 && p.distanceTo(center) < radius + FRONT.near;
    },
    dispose() {
      mesh?.removeFromParent();
      mesh?.geometry.dispose();
      material.dispose();
    },
  };
}
