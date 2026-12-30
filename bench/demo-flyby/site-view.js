import * as T from 'three';
import {createStripMesh} from './strip-mesh.js';
import {float} from './road-surface.js';
import {clearLines} from './enclosures.js';
import {buildFence, FENCE_WIDTHS, fenceMaterial, fenceSink} from './garden-fences.js';

// Draws what site.js holds, in Flyby's own light.
const REACH = 1400, // m from the site beyond which it is not drawn
  ANISOTROPY = 4,
  FENCE = {every: 4, height: 1.1, post: 0.045, wire: 0.012, wires: [0.5, 0.95], colour: [0.2, 0.17, 0.12]},
  PEN = {panel: 'mesh', colour: 'wood', high: 1.1},
  BED = [0.12, 0.2, 0.2]; // linear colour of a pool's floor through its water

const vertexShader = `
varying vec3 site,slope;
varying vec2 tile;
void main(){
 site=position;slope=normal;
 #ifdef USE_UV
 tile=uv;
 #endif
 gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
}`;
// The normal map has no tangents: take the frame from the screen, as Three does.
const fragmentShader = (lighting) => `
varying vec3 site,slope;
varying vec2 tile;
uniform vec3 paint;
uniform sampler2D photo,bumps;
${lighting}
void main(){
 vec3 n=normalize(slope)*(gl_FrontFacing?1.:-1.),base=paint;
 #ifdef PHOTO
 base*=texture2D(photo,tile).rgb;
 #endif
 #ifdef BUMPS
 vec3 q0=cross(n,dFdx(site)),q1=cross(dFdy(site),n);
 vec2 s=dFdx(tile),t=dFdy(tile);
 vec3 along=q1*s.x+q0*t.x,up=q1*s.y+q0*t.y;
 float size=max(dot(along,along),dot(up,up));
 vec3 bump=texture2D(bumps,tile).xyz*2.-1.;
 if(size>0.)n=normalize((along*bump.x+up*bump.y)*inversesqrt(size)+n*bump.z);
 #endif
 gl_FragColor=vec4(illuminate(site,n,base,vec3(0.)),1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;
const waterShader = (lighting, rivers, {long, short}) => `
varying vec3 site,slope;
varying vec2 tile;
vec2 groundBump=vec2(0.);
${lighting}
${rivers}
void main(){
 vec2 rim=vec2(${float(long)},${float(short)})-abs(tile);
 vec3 water=freshWater(vec3(${BED.map(float).join(',')}),site.xz,min(rim.x,rim.y),riverTime,length(fwidth(site.xz)),0.,0.);
 fresh.x=1.;
 gl_FragColor=vec4(illuminate(site,vec3(0.,1.,0.),water,vec3(0.)),1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;

// The parts of the file that stand on level ground, for site.shape.
export const levelled = (site) => site.model.children.filter((m) => m.userData.pad).map((m) => ({...m.userData, id: m.name}));

// The terrain is left out where a pool is, up to the middle of its wall.
export const cutGLSL = (site) =>
  site.pools
    .map(({x, z, yaw, long, short, wall}) => {
      const a = T.MathUtils.degToRad(yaw);
      return `{vec2 q=site.xz-vec2(${float(x)},${float(z)});
  q=abs(vec2(q.x*${float(Math.cos(a))}-q.y*${float(Math.sin(a))},q.x*${float(Math.sin(a))}+q.y*${float(Math.cos(a))}));
  if(q.x<${float(long + wall / 2)}&&q.y<${float(short + wall / 2)}&&distance(cameraPosition,site)<${float(REACH)})discard;}`;
    })
    .join('\n ');

export function createSiteView({site, scene, height, shared, lighting, rivers, buildings}) {
  const group = new T.Group();
  group.name = 'Site';
  const surface = new T.Group(); // drawn, but not stood on
  const resources = new Set();
  for (const mesh of site.model.children) {
    const {x, z, yaw, w, d, h, up = 0} = mesh.userData,
      {map, normalMap, color} = mesh.material;
    // The ground under a pool is dug: its parts keep the height it had.
    const pool = site.pools.find((p) => p.x === x && p.z === z);
    const angle = T.MathUtils.degToRad(yaw),
      y = (pool?.y ?? height(x, z)) + up;
    // Unindexed and in place: a walker and a car meet these very triangles.
    const geometry = mesh.geometry.toNonIndexed().rotateY(angle).translate(x, y, z);
    mesh.geometry.dispose();
    for (const texture of [map, normalMap].filter(Boolean)) {
      texture.anisotropy = ANISOTROPY;
      resources.add(texture);
    }
    const material = new T.ShaderMaterial({
      side: T.DoubleSide,
      defines: {...(map && {USE_UV: 1, PHOTO: 1}), ...(normalMap && {BUMPS: 1})},
      uniforms: {...shared, paint: {value: color}, photo: {value: map}, bumps: {value: normalMap}},
      vertexShader,
      fragmentShader: fragmentShader(lighting),
    });
    resources.add(geometry).add(material);
    group.add(new T.Mesh(geometry, material));
    if (h) buildings?.box(x, z, y - 1, w, h + 1, d, angle);
  }
  for (const pool of site.pools) {
    const plane = new T.PlaneGeometry(2 * pool.long, 2 * pool.short).rotateX(-Math.PI / 2);
    // tile holds metres from the middle of the pool.
    const {position, uv} = plane.attributes;
    for (let i = 0; i < position.count; i++) uv.setXY(i, position.getX(i), position.getZ(i));
    const y = pool.y + pool.rim - pool.below;
    plane.rotateY(T.MathUtils.degToRad(pool.yaw)).translate(pool.x, y, pool.z);
    const material = new T.ShaderMaterial({
      defines: {USE_UV: 1, FRESH_LIGHT: ''},
      uniforms: {...shared, ...rivers.uniforms},
      vertexShader,
      fragmentShader: waterShader(lighting, rivers.glsl, pool),
    });
    resources.add(plane).add(material);
    surface.add(new T.Mesh(plane, material));
  }
  const {slab, finish} = createStripMesh('Fences', shared, lighting);
  for (const run of site.fences) fence(run, height, slab);
  const fences = finish();
  if (site.farm) surface.add(penFences(site.farm.pens, height, resources, fenceMaterial(shared, lighting)));
  scene.add(group, surface, fences.mesh);
  const {x, z} = site.model.children[0].userData;
  return {
    casters: group.children.map((m) => m.geometry),
    update({position: p}) {
      const on = Math.hypot(p.x - x, p.y - height(x, z), p.z - z) < REACH;
      group.visible = surface.visible = fences.mesh.visible = on;
    },
    dispose() {
      scene.remove(group, surface);
      fences.dispose();
      for (const resource of resources) resource.dispose();
    },
  };
}

function penFences(pens, height, resources, material) {
  const sink = fenceSink(),
    geometry = new T.BufferGeometry();
  for (const run of pens)
    for (const line of clearLines(run.map(([x, z]) => ({x, z})), () => true)) buildFence(line, PEN, height, sink);
  for (const [name, width] of Object.entries(FENCE_WIDTHS)) geometry.setAttribute(name, new T.Float32BufferAttribute(sink[name], width));
  geometry.setIndex(sink.index);
  resources.add(geometry).add(material);
  return new T.Mesh(geometry, material);
}

function fence(run, height, slab) {
  const {every, height: high, post, wire, wires, colour} = FENCE;
  for (let i = 1; i < run.length; i++) {
    const [[ax, az], [bx, bz]] = [run[i - 1], run[i]],
      length = Math.hypot(bx - ax, bz - az),
      steps = Math.max(1, Math.round(length / every));
    const at = (t) => ({x: T.MathUtils.lerp(ax, bx, t), z: T.MathUtils.lerp(az, bz, t)});
    const ground = (t) => height(at(t).x, at(t).z);
    for (let k = 0; k < steps; k++) {
      const [a, b] = [k / steps, (k + 1) / steps],
        [low, next] = [ground(a), ground(b)];
      slab(at(a - post / length), at(a + post / length), 0, post, [low - 0.3, low - 0.3], [low + high, low + high], colour);
      for (const y of wires)
        slab(at(a), at(b), 0, wire, [low + y - wire, next + y - wire], [low + y + wire, next + y + wire], [0.5, 0.5, 0.48], {open: true});
    }
  }
}
