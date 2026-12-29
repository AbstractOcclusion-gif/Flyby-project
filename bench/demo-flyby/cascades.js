import * as T from 'three';
import {float} from './road-surface.js';
import {LOOK} from './stream-bed.js';
import {STREAM_LAYER} from './ground-materials.js';

// The falls of stream-beds.gz, cut by scripts/flyby_streams.py: thin sheets of white
// water from lip to pool, drawn close to the camera. River rocks frame them.
const range = (r) => r.map(float).join(',');
const STEEP = 0.3, // fall over run that is a fall
  HIGH = 0.25; // m, a lower step is only a ripple
const SQUARE = 64; // m, falls and rocks are listed by square
export const SHEET = {
  reach: 60, // m
  most: 96,
  before: 0.35, // m of stream above the lip that already bends
  beyond: 0.7, // m past the foot of the fall
  lift: 0.07, // m clear of the bed
  bend: 1.7, // how late the water drops
  grid: [6, 7],
  share: 0.68, // share of the stream's width
  streaks: [3.1, 0.55], // per metre across and down
  speed: 1.9, // m/s
  thin: [0.35, 0.95], // cover between and on the streaks
  move: 6, // m the camera travels between two searches
};

// Things with a place x, z that are looked up by distance, nearest first.
export function createLookup(items) {
  const squares = new Map(),
    key = (i, j) => i * 4096 + j;
  for (const item of items) {
    const k = key(Math.floor(item.x / SQUARE) + 2048, Math.floor(item.z / SQUARE) + 2048);
    if (!squares.has(k)) squares.set(k, []);
    squares.get(k).push(item);
  }
  return (x, z, reach) => {
    const found = [];
    for (let i = Math.floor((x - reach) / SQUARE); i <= Math.floor((x + reach) / SQUARE); i++)
      for (let j = Math.floor((z - reach) / SQUARE); j <= Math.floor((z + reach) / SQUARE); j++)
        for (const item of squares.get(key(i + 2048, j + 2048)) ?? [])
          if (Math.hypot(item.x - x, item.z - z) < reach) found.push(item);
    return found.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
  };
}

// pieces: sample.pieces of stream-beds.js.
export function findFalls(pieces) {
  const falls = [];
  pieces((ax, az, bx, bz, ya, yb, half) => {
    const run = Math.hypot(bx - ax, bz - az);
    if (ya - yb < HIGH || ya - yb < STEEP * run) return;
    falls.push({x: ax, z: az, footX: bx, footZ: bz, run, dx: (bx - ax) / run, dz: (bz - az) / run, half});
  });
  return falls;
}

const vertexShader = `
attribute vec4 lip; // its place, and the drop
attribute vec4 way; // downstream, m of run, half width
varying vec3 site,slope;
varying vec3 sheet; // share across, m down, share down
varying float width;
void main(){
 float down=position.y,span=way.z+${float(SHEET.before + SHEET.beyond)};
 float s=down*span,t=clamp((s-${float(SHEET.before)})/way.z,0.,1.);
 vec2 across=vec2(-way.y,way.x)*position.x*way.w*${float(SHEET.share)};
 float fall=pow(t,${float(SHEET.bend)});
 site=vec3(lip.x,lip.y+${float(SHEET.lift)}-lip.w*fall,lip.z);
 site.xz+=way.xy*(s-${float(SHEET.before)})+across;
 // The sheet is thickest in the middle.
 site.y+=.05*(1.-position.x*position.x);
 float steep=lip.w/way.z*${float(SHEET.bend)}*pow(max(t,.02),${float(SHEET.bend - 1)})*step(t,.999);
 slope=normalize(vec3(way.x*steep,1.,way.y*steep));
 width=way.w;
 sheet=vec3(position.x,s+lip.w*fall,down);
 gl_Position=projectionMatrix*viewMatrix*vec4(site,1.);
}`;
const fragmentShader = (lighting) => `
varying vec3 site,slope;
varying vec3 sheet;
varying float width;
uniform float riverTime;
uniform highp sampler2DArray groundSurfaces;
${lighting}
void main(){
 vec2 q=vec2(sheet.x*width*${float(SHEET.streaks[0])},(sheet.y-riverTime*${float(SHEET.speed)})*${float(SHEET.streaks[1])})*.3+site.xz*.01;
 float strand=texture(groundSurfaces,vec3(q,${STREAM_LAYER.water}.)).b*.6+texture(groundSurfaces,vec3(q*2.7+.3,${STREAM_LAYER.water}.)).b*.4;
 float white=smoothstep(.3,.72,strand);
 float edge=smoothstep(1.,.6,abs(sheet.x)+.25*(strand-.5));
 float ends=smoothstep(0.,.18,sheet.z)*smoothstep(1.,.74,sheet.z);
 float cover=mix(${range(SHEET.thin)},white)*edge*ends;
 vec3 n=normalize(slope+vec3(strand-.5,0.,.5-strand)*.7);
 gl_FragColor=vec4(illuminate(site,n,mix(vec3(${range(LOOK.depths)})*4.,vec3(${range(LOOK.foam)}),white),vec3(0.)),cover);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;

// wet(x, z): whether water stands there all year. levelAt(x, z): the level of the stream.
export function createCascades({scene, falls, levelAt, wet, uniforms, lighting}) {
  const [columns, rows] = SHEET.grid;
  const plane = new T.PlaneGeometry(2, 1, columns, rows).translate(0, 0.5, 0);
  const geometry = new T.InstancedBufferGeometry();
  geometry.setIndex(plane.index);
  geometry.setAttribute('position', plane.attributes.position);
  const lip = new T.InstancedBufferAttribute(new Float32Array(SHEET.most * 4), 4),
    way = new T.InstancedBufferAttribute(new Float32Array(SHEET.most * 4), 4);
  geometry.setAttribute('lip', lip);
  geometry.setAttribute('way', way);
  geometry.instanceCount = 0;
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    uniforms,
    vertexShader,
    fragmentShader: fragmentShader(lighting),
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'Cascades';
  mesh.frustumCulled = false;
  scene.add(mesh);
  const near = createLookup(falls),
    last = new T.Vector3(Infinity, 0, 0);
  return {
    mesh,
    update({position: p}) {
      if (!mesh.visible || last.distanceTo(p) < SHEET.move) return;
      last.copy(p);
      let count = 0;
      for (const f of near(p.x, p.z, SHEET.reach)) {
        if (count === SHEET.most) break;
        const y = levelAt(f.x, f.z),
          drop = y - levelAt(f.footX, f.footZ);
        if (!(drop > HIGH) || Math.abs(y - p.y) > SHEET.reach || !wet(f.x, f.z)) continue;
        lip.setXYZW(count, f.x, y, f.z, drop);
        way.setXYZW(count++, f.dx, f.dz, f.run, f.half);
      }
      geometry.instanceCount = count;
      lip.needsUpdate = way.needsUpdate = true;
    },
    dispose() {
      scene.remove(mesh);
      plane.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
