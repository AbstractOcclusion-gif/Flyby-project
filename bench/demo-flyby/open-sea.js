// Collioure's ocean with no shore: no survey is loaded, nothing is drawn but the water, and it goes on round the Earth
// to the horizon. The waves, the foam and the link to the wind stay those of scenery.js.
import {Box3, Frustum, Matrix4} from 'three';
import {createBuildings} from './buildings.js';
import {patternGLSL} from './cloud-patterns.js';
import {airGLSL, EARTH_RADIUS} from './open-sky.js';
import {makeSeabed} from './seabed.js';
import {SAND, beachGLSL, isleShadeGLSL} from './isle.js';
import {stormGLSL} from './storm-sea.js';

const BED = -4000, // m, far under any wave
  OFFSHORE = 4000; // m to a shore that is not there
// To past the horizon seen from 100 km, 1130 km away: each level of the mesh is twice the one before.
export const SEA_RADIUS = 1250000, // m
  SEA_LEVELS = 18;
const ROUGH = [4, 60]; // m across a pixel, between which waves are too fine to see and only roughen the water
const LINES = [9, 40]; // m across a pixel, between which the breaking fronts no longer stand out as lines
const GLOW = 0.6; // of the water's green in a thin crest
const FAR_TILES = [1.5, 3]; // log2 of m across a pixel
const GLITTER = 1.15; // of the sun in unseen waves, beside that in the waves of the picture

const f = (x) => (Number.isInteger(x) ? x + '.' : String(x));
// In the place of the shelf and the seabed.
const noShore = `
const bool exposeBed=false,brightSurf=false;
const float cutRadius=0.;
StormWave storm;
vec4 shoreField(vec2 p){return vec4(${f(OFFSHORE)},0.,0.,0.);}
// The foam of the breaking waves: solid on the crest, torn into lace behind it.
float shoreFoam(vec4 bed,vec2 p,float range,float footprint,vec2 chop,float lace,sampler2D pattern){
 // Taken before any return: a tablet has no derivatives to read a texture with at the edge of a branch.
 vec2 dx=dFdx(p),dy=dFdy(p);
 float cover=clamp(storm.foam+storm.lip,0.,1.);
 float deep=isleDepth(p),run=1.6+.5*isleSea;
 if(cover<.01&&deep>3.*run)return 0.;
 // Two larger sizes of the same lace, so that it stays torn from far and high.
 const mat2 turn=mat2(.77,.64,-.64,.77);
 vec2 turned=turn*p,wide=vec2(.019,.027),wider=vec2(.0031,.0083);
 dx=turn*dx;dy=turn*dy;
 float grain=.34*lace+.4*textureGrad(pattern,turned*wide+chop*.05,dx*wide,dy*wide).r+.26*textureGrad(pattern,turned.yx*wider+chop*.02,dx.yx*wider,dy.yx*wider).r;
 float foam=.92*smoothstep(.3,.85,cover*.62+(grain-.42)*2.3)*smoothstep(0.,.25,cover)*(1.-.6*smoothstep(${LINES.map(f).join(',')},footprint));
 // The surf of the island: white at the rocks, and lines of it that run in.
 if(deep<3.*run){
  float lines=.5+.5*sin(6.*deep/run+.75*clock+7.*grain);
  float wash=(1.-smoothstep(.15*run,.9*run,deep))*(.55+.6*grain);
  wash=max(wash,(1.-smoothstep(run,3.*run,deep))*smoothstep(.55,.95,lines)*smoothstep(.3,.62,grain));
  // From far the surf is thinner than a pixel.
  foam=max(foam,min(.95,wash)*(1.-.85*smoothstep(12.,60.,footprint)));
 }
 return foam;
}
${beachGLSL}
vec3 shallows(vec3 original,vec3 site,vec3 eye,vec3 normal,float pixel,float range,
              float shore,float fresnel,vec3 skyLight,float day,sampler2D pattern,out float bottomDepth){
 bottomDepth=-1.;
 float deep=max(0.,isleDepth(site.xz));
 if(deep>50.)return original;
 // Sand or dark rocks under clear water.
 vec3 bottom=mix(vec3(.012,.23,.235),mix(${SAND.rocks},${SAND.bed},openBeach(site.xz)),exp(-deep/2.4));
 return mix(original,bottom*(.22+.95*day),.88*exp(-deep/11.)*(1.-fresnel));
}`;
// What the clouds let through, for the sea and the island.
export const openAboveGLSL = `
${patternGLSL}
uniform highp sampler3D shadeGrid;
uniform float cut;
// What the clouds of a place let through, with the light from each of three ways: up, the day's sun, the evening's.
// uv: of the clouds' tile, as scenery.js counts it. pixel: metres that this pixel sees.
vec3 openAbove(vec2 uv,float pixel){
 vec2 form=patternAt((uv-.5)*8960.,max(0.,log2(pixel/469.)));
 vec3 rank=textureLod(shadeGrid,vec3(uv,0.),clamp(log2(pixel/80.),0.,4.)).rgb*1030.-720.-patternCut(cut,form,0.);
 float soft=min(90.,pixel*.2);
 return 1.-smoothstep(-40.-soft,66.+soft,rank);
}`;
export const openWaterGLSL = `
${stormGLSL}
${noShore}
${airGLSL}
${isleShadeGLSL}
${openAboveGLSL}
uniform float seaWind;
// The sun in the waves that are too fine to see: Universe's sea (demo-earth/weather/sea.js), after Cox and Munk, whose
// slopes grow with the wind.
float unseenGlitter(vec3 n,vec3 v,vec3 source){
 float rough=.003+.00512*sqrt(seaWind*seaWind+2.5);
 vec3 h=normalize(v+source);
 float nv=max(0.,dot(n,v)),nh=max(.05,dot(n,h)),nh2=nh*nh;
 float spread=exp(-(1.-nh2)/(nh2*rough))/(rough*nh2*nh2);
 return min(6.,(.02+.98*pow(1.-max(0.,dot(v,h)),5.))*spread/(4.*max(nv,.12)));
}`;

// The colour of scenery.js, under these clouds and in this air.
export function openWater(source) {
  const patch = (a, b) => {
    if (!source.includes(a)) throw Error('Missing open sea hook: ' + a);
    source = source.replace(a, b);
  };
  patch(
    'float openSky=texture2D(seaLight,cloudUv).r;',
    `float pixel=max(length(dFdx(vWorld.xz)),length(dFdy(vWorld.xz)));
  float openSky=openAbove(cloudUv,pixel).r;`,
  );
  // Seen from far the largest waves of the picture are all that is left: they take over the tiling that never repeats.
  // Both cross over a wide band, by shares whose squares add to 1, so that the sea keeps its roughness all the way.
  patch('vec4 d=texture2D(waves,largeUv-vec2(clock*12./flightTiles.w,0.))-.5;', `float seaPixel=max(length(dFdx(p)),length(dFdy(p)));
  float turn=1.5708*smoothstep(${FAR_TILES.map(f).join(',')},log2(seaPixel)),nearShare=cos(turn),farShare=sin(turn);
  vec2 largeDrift=largeUv-vec2(clock*12./flightTiles.w,0.),largeDx=dFdx(largeUv),largeDy=dFdy(largeUv);
  vec4 d=vec4(0.);
  if(nearShare>.001)d+=nearShare*(textureGrad(waves,largeDrift,largeDx,largeDy)-.5);
  if(farShare>.001){
    OceanAperiodicTriangle tri=oceanAperiodicTriangleAt(largeUv,1.42);
    vec3 w=oceanAperiodicVarianceWeights(tri.weights)*farShare;
    d+=tile(largeDrift,tri.vertex0,largeDx,largeDy)*w.x+tile(largeDrift,tri.vertex1,largeDx,largeDy)*w.y+tile(largeDrift,tri.vertex2,largeDx,largeDy)*w.z;
  }`);
  patch('vec2 dx=dFdx(uv)*.74,dy=dFdy(uv)*.74;', 'vec2 dx=uvDx,dy=uvDy;');
  patch('if(breakTiling){', `vec2 uvDx=dFdx(uv)*.74,uvDy=dFdy(uv)*.74;
  if(breakTiling&&nearShare>.001){`);
  patch(' mid+=.057*(c.ba+d.rg);', ` c=c*nearShare+farShare*(textureGrad(waves,uv,uvDx,uvDy)-.5);
    mid+=nearShare*.057*(c.ba+d.rg);`);
  patch('float direct=castLight(vWorld,vec3(0.,1.,0.));', 'float direct=castLight(vWorld,vec3(0.,1.,0.))*isleSun(vWorld);');
  patch('cloudBeam(cloudUv+drift/8960.,flightLight.xyz)', 'dot(openAbove(cloudUv+drift/8960.,pixel),flightLight.xyz)');
  patch('1.-textureLod(seaLight,reflectedUv,0.).r', '1.-openAbove(reflectedUv,pixel).r');
  patch(
    'col+=glitter*(sparkle+shine)*glint;',
    `col+=glitter*mix(sparkle+shine,${f(GLITTER)}*unseenGlitter(n,V,source),smoothstep(${ROUGH.map(f).join(',')},pixel))*glint;`,
  );
  patch(
    'float haze=1.-exp(-range*.000092)*(1.-smoothstep(10000.,19400.,range));',
    'float haze=airVeil(cameraPosition.y,0.,range);',
  );
  patch('foam=max(foam,shore);',`foam=max(foam,shore);
  // Light through the thin top of a wave about to break.
  col=mix(col,vec3(.03,.27,.25)*(.3+.95*daylight),${f(GLOW)}*storm.lip*(1.-foam)*(1.-smoothstep(${LINES.map(f).join(',')},pixel)));`);
  return source;
}
const STORM_FADE = [45, 130]; // m, of the finest wave the mesh holds, between which the breaking ones sink into it
export const dropGLSL = (p) => `dot(${p}.xz-cameraPosition.xz,${p}.xz-cameraPosition.xz)*${(0.5 / EARTH_RADIUS).toExponential(6)}`;
const DROP = dropGLSL('vWorld');

// Keep every level snapped for its neighbour's cutout. Only skip the draw
// when even the displaced, curved sea lies entirely outside the flight view.
export function createSeaVisibility(clipmap, storm, ceiling) {
  const bounds = new Box3(), view = new Frustum(), projection = new Matrix4();
  return (camera) => {
    // Breakers and waterspouts add displacement beyond ordinary waves.
    const drawAll = storm.uSurfActive.value || storm.waterspout.value.w > 0;
    if (!drawAll) {
      camera.updateMatrixWorld();
      view.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    }
    for (const {mesh, cellSize} of clipmap.levels) {
      if (drawAll) {
        mesh.visible = true;
        continue;
      }
      const {x, z} = mesh.position;
      const half = cellSize * clipmap.gridResolution / 2 + ceiling;
      const dx = Math.abs(x - camera.position.x) + half;
      const dz = Math.abs(z - camera.position.z) + half;
      const drop = (dx * dx + dz * dz) / (2 * EARTH_RADIUS);
      bounds.min.set(x - half, -ceiling - drop, z - half);
      bounds.max.set(x + half, ceiling, z + half);
      mesh.visible = view.intersectsBox(bounds);
    }
  };
}

// The water falls away with the round Earth, and its vertical leans away from the eye.
export function roundSea(material, windCount) {
  const patch = (stage, a, b) => {
    if (!material[stage].includes(a)) throw Error('Missing round sea hook: ' + a);
    material[stage] = material[stage].replace(a, b);
  };
  // makeBands orders each family longest first. Restart at swell even if
  // the first wind wave was already too short for this vertex.
  const count = material.uniforms.flightBands.value.length;
  patch('vertexShader', 'void addWaves(inout WaveField f,vec2 xz,float limit) {',
    'void addWaves(inout WaveField f,vec2 xz,float limit,int first,int end) {');
  patch('vertexShader', `for(int i=0;i<${count};++i){`, 'for(int i=first;i<end;++i){');
  patch('vertexShader', 'if(len<=limit*.7)continue;', 'if(len<=limit*.7)break;');
  patch('vertexShader', 'addWaves(field,vSource,limit);', `{
    addWaves(field,vSource,limit,0,${windCount});
    addWaves(field,vSource,limit,${windCount},${count});
  }`);
  const place = 'vClip = gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);';
  const last = material.vertexShader.lastIndexOf(place);
  if (last < 0) throw Error('Missing round sea hook');
  material.vertexShader =
    material.vertexShader.slice(0, last) +
    place.replace('vec4(vWorld, 1.0)', `vec4(vWorld-vec3(0.,${DROP},0.), 1.0)`) +
    material.vertexShader.slice(last + place.length);
  // The storm's breaking waves: the mesh carries them where it is fine enough, the light everywhere.
  patch('vertexShader', ' void main() {', `${stormGLSL}\n void main() {`);
  patch('vertexShader', 'vec3 d = choppiness * field.derivative;', `float calm=calmSea(vSource);
  field.height*=calm;field.shift*=calm;field.slope*=calm;field.derivative*=calm;
  vec3 d = choppiness * field.derivative;`);
  patch('vertexShader', 'field.height, choppiness * field.shift.y);', `field.height, choppiness * field.shift.y);
  if((uSurfActive>.5||waterspout.w>0.)&&limit<${f(STORM_FADE[1])}){
   StormWave wave=stormWave(vSource);
   float drawn=1.-smoothstep(${STORM_FADE.map(f).join(',')},limit);
   vWorld.y+=drawn*wave.height;
   vWorld.xz+=drawn*wave.crestThrow*uSurfWindDirXZ;
  }`);
  patch('fragmentShader', 'vec3 V = normalize(cameraPosition - vWorld);', `vec3 V = normalize(cameraPosition - vWorld + vec3(0.,${DROP},0.));`);
  patch('fragmentShader', 'vec4 bed=shoreField(vWorld.xz);', `if(isleDepth(vWorld.xz)<-5.)discard;\n  vec4 bed=shoreField(vWorld.xz);\n  storm=stormWave(vSource);\n  storm.slope*=1.-smoothstep(${LINES.map(f).join(',')},max(length(dFdx(vSource)),length(dFdy(vSource))));\n  n=normalize(n/max(n.y,.2)-vec3(storm.slope.x,0.,storm.slope.y));\n  n=normalize(n+vec3((vWorld.x-cameraPosition.x),0.,(vWorld.z-cameraPosition.z))/${f(EARTH_RADIUS)});`);
}

// What scenery.js asks of the land. island: createIsland's, if any.
export async function createOpenSea(water, fog, island) {
  const shared = {surveyOnly: {value: false}, ...fog},
    bed = island?.heightAt ?? (() => BED);
  const {uniforms} = await makeSeabed();
  return {
    shared,
    buildings: createBuildings(),
    streets: {options: {}, update() {}, dispose() {}},
    seabed: uniforms,
    utilityOptions: {},
    gardenOptions: {},
    lifeOptions: {},
    drains: [],
    heightAt: bed,
    referenceHeight: bed,
    clearance: bed,
    update(camera) {
      island?.update(camera);
    },
    dispose() {
      island?.dispose();
    },
  };
}
