import * as T from 'three';
import {hash2} from '../../src/core/hash.js';
import {float} from './road-surface.js';

// Fence panels and gate leaves: flat, with their wires, bars and posts drawn by
// the shader, which thins them to an even veil when they get smaller than a pixel.
const FENCE = {
  step: 3, // m between two sections
  gone: [150, 240], // m over which a fence fades out
  lift: 0.05, // m under a gate's leaf
  ajar: 0.35, // share of the gates that stand open
  open: 1.35, // rad
};
// every: m between two posts. post: half width, m. A pattern has its own bars below.
const PANELS = {
  mesh: {code: 0, every: 2.5, post: 0.03},
  bars: {code: 1, every: 2, post: 0.035},
  slats: {code: 2, every: 1.8, post: 0.04},
  wire: {code: 3, every: 4, post: 0.05},
  leaf: {code: 1, post: 0.045}, // of a gate, with a post at both ends
  solid: {code: 4, post: 0.045},
};
// Linear paints.
const PAINTS = {
  green: [0.03, 0.12, 0.06], teal: [0.02, 0.17, 0.15], white: [0.72, 0.72, 0.68], grey: [0.13, 0.14, 0.15],
  black: [0.018, 0.018, 0.02], red: [0.42, 0.04, 0.03], rust: [0.2, 0.09, 0.05], wood: [0.24, 0.13, 0.065],
};
const SOLID_GATES = new Set(['grey', 'teal', 'wood']); // paints of the gates made of boards

export function fenceMaterial(shared, lighting) {
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
    uniforms: shared,
    vertexShader: `
attribute vec3 paint;
attribute vec4 panel; // pattern, m between posts, half width of a post, height
varying vec3 site,slope,colour;
varying vec2 metric;
varying vec4 make;
void main(){
 site=position;slope=normal;colour=paint;make=panel;metric=uv;
 gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
}`,
    fragmentShader: `
varying vec3 site,slope,colour;
varying vec2 metric;
varying vec4 make;
${lighting}
// Share of a pixel w wide under strips of half width h, one every s metres.
float strips(float p,float s,float h,float w){
 float d=abs(fract(p/s+.5)-.5)*s;
 return mix(clamp((h-d)/w+.5,0.,1.),2.*h/s,smoothstep(.35*s,.8*s,w));
}
void main(){
 vec2 w=max(fwidth(metric),1e-4);
 float high=make.w,code=make.x,cover;
 float post=strips(metric.x,make.y,make.z,w.x);
 if(code<.5)cover=max(strips(metric.x,.05,.0035,w.x),strips(metric.y,.2,.005,w.y));
 else if(code<1.5)cover=max(strips(metric.x,.115,.011,w.x),strips(metric.y-.1,high-.16,.02,w.y));
 else if(code<2.5)cover=strips(metric.y,.13,.052,w.y);
 else if(code<3.5)cover=strips(metric.y-.12,.38,.006,w.y);
 else cover=1.;
 cover=max(cover,post)*(1.-smoothstep(${FENCE.gone.map(float).join(',')},distance(cameraPosition,site)));
 if(cover<.02)discard;
 vec3 n=normalize(slope)*(gl_FrontFacing?1.:-1.);
 vec3 base=colour;
 if(code>3.5)base*=.86+.14*step(.06,abs(fract(metric.x/.14)-.5)*.14);
 gl_FragColor=vec4(illuminate(site,n,base,vec3(0.)),cover);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`,
  });
}

function sheet(sink, p, q, us, lows, high, paint, {code, every, post}) {
  const start = sink.position.length / 3,
    length = Math.hypot(q.x - p.x, q.z - p.z);
  for (const [s, u, y, v] of [[p, us[0], lows[0], 0], [q, us[1], lows[1], 0], [q, us[1], lows[1], high], [p, us[0], lows[0], high]]) {
    sink.position.push(s.x, y + v, s.z);
    sink.normal.push(-(q.z - p.z) / length, 0, (q.x - p.x) / length);
    sink.uv.push(u, v);
    sink.paint.push(...paint);
    sink.panel.push(code, every, post, high);
  }
  sink.index.push(start, start + 1, start + 2, start, start + 2, start + 3);
}

// One length of fence between p and q {x, z}: us along it, lows the height of its foot at each end.
export const fencePanel = (sink, p, q, us, lows, {panel, colour, high}) => sheet(sink, p, q, us, lows, high, PAINTS[colour], PANELS[panel]);
export const fenceSink = () => ({position: [], normal: [], uv: [], paint: [], panel: [], index: []});
export const FENCE_WIDTHS = {position: 3, normal: 3, uv: 2, paint: 3, panel: 4};

export function buildFence(line, style, height, sink) {
  let previous,
    along = 0;
  for (const s of line.stations(FENCE.step)) {
    along = s.first ? 0 : along + s.step;
    const here = {...s, along, y: height(s.x, s.z) + (style.low ?? 0)};
    if (!s.first) fencePanel(sink, previous, here, [previous.along, along], [previous.y, here.y], style);
    previous = here;
  }
}

// a and b: the inner faces of the pillars, the garden on the left of a to b.
export function gateLeaves({a, b, kind}) {
  const angle = hash2(a.x, a.z, 9) < FENCE.ajar ? FENCE.open : 0,
    [dx, dz] = [b.x - a.x, b.z - a.z],
    share = kind === 'car' ? 0.5 : 1;
  const leaf = (hinge, x, z, turn) => {
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    return [hinge, {x: hinge.x + share * (x * c - z * s), z: hinge.z + share * (x * s + z * c)}];
  };
  // +X east, +Z south: turning from a to b towards the left is a negative angle.
  return kind === 'car' ? [leaf(a, dx, dz, -angle), leaf(b, -dx, -dz, angle)] : [leaf(a, dx, dz, -angle)];
}
export function buildGate(gate, height, sink) {
  const paint = PAINTS[gate.colour],
    kind = PANELS[SOLID_GATES.has(gate.colour) ? 'solid' : 'leaf'];
  for (const [hinge, end] of gateLeaves(gate)) {
    const wide = Math.hypot(end.x - hinge.x, end.z - hinge.z),
      low = Math.max(height(hinge.x, hinge.z), height(end.x, end.z)) + FENCE.lift;
    sheet(sink, hinge, end, [0, wide], [low, low], gate.high, paint, {...kind, every: wide});
  }
}
