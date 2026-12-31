import {loadMaterials, colourArray, materialsGLSL} from './ground-materials.js';
import {loadInsets, insetGLSL} from './ground-insets.js';
import {place} from './place.js';
import * as T from 'three';
import {APERIODIC_GLSL} from '../../src/water/ocean/aperiodic.js';
import {NOISE_GLSL} from '../../src/core/lighting.js';
import {triplanarGLSL, triplanarAxesGLSL} from '../../src/core/triplanar.js';

// Ground colour follows the survey at long range. Nearby, the CC0 ground
// layers restore texture and pigment, with close-only surface lighting.
export const GROUND_LAYER = {grass: 0, dry: 1, gravel: 2, path: 3, rock: 4};
const DETAIL = {
  tile: [3, 4, 2.5, 3, 9], // m covered by one repeat of each layer
  fade: [0.15, 0.9], // m per pixel over which the grain gives way to the photo
  fine: [1.12, 1.48, 1.04, 1.26, 9], // metres per photo for N06
  range: [14, 95], // camera metres
  pixel: [0.026, 0.19], // metres per pixel, including oblique views
  reach: 160, // m, broad grain fades back into the survey at this range
  farScale: 6, // final repeat size as a multiple of the close material
  bands: [
    [0.06, 0.17],
    [0.26, 0.53],
    [0.58, 1],
  ], // fractions of reach
  pixelReach: 0.78, // metres per pixel at the oblique cut-off
  paint: 0.4, // share of a layer's own colour over the photo's, close by
  strength: 1, // share of the grain applied right under the camera
  antiTiling: 1, // kit anti-tiling amount, at full strength on open ground
  // A second, wider copy of each layer, turned so its repeat never lines up
  // with the first: tiles per tile, turn in radians, share of its variation.
  wide: {repeat: 0.29, turn: 0.65, share: 0.8},
  meanSide: 16, // px, each map is averaged at this size once it has loaded
  anisotropy: 4,
};
// Bare rock where the ground is steeper than a set angle.
export const ROCK = {
  slope: 65, // degrees from which rock shows. Gentler ground keeps its aerial photo
  ease: [-3, 4], // degrees around it over which rock takes over
  ragged: 10, // degrees by which noise moves the edge
  plants: 5, // degrees more that green ground holds
  wide: 3.7, // size of the far copy, as a multiple of the near one
  widen: [45, 130], // m over which the far copy takes over
  fade: [500, 1100], // m over which the aerial photo returns
  pigment: 0.6, // share of the rock's own hue
  photo: 0.45, // share of the photo's light and dark that it takes over
  contrast: 1.35, // of its slabs and cracks
};
// Debris at the foot of steep ground, from the gravel share of the baked material map.
const GRAVEL = {
  shore: [2, 6], // m above the sea over which it starts, so beaches keep their photo
  edge: [0.2, 0.55], // gravel share over which it takes over
  ragged: 0.35, // share by which noise moves the edge
  cover: 0.75, // share of the ground's colour that it hides
};
// The offline build embeds assets named by a literal URL, so each map is spelled out.
const MAPS = [
  new URL('../../assets/terrain/sparse_grass/color.jpg', import.meta.url),
  new URL('../../assets/terrain/dry_ground_rocks/color.jpg', import.meta.url),
  new URL('../../assets/terrain/gravelly_sand/color.jpg', import.meta.url),
  new URL('../../assets/terrain/grass_path_2/color.jpg', import.meta.url),
  new URL('../../assets/terrain/aerial_rocks_02/color.jpg', import.meta.url),
];
// Last, so that it becomes STREAM_LAYER.bed.
const RIVERBED = place.rivers ? [new URL('./assets/riverbed.webp', import.meta.url)] : [];
const float = (n) => n.toFixed(4);

const declarations = `
// World-space pixel footprint of the fragment, set once at the top of main
// so no texture derivative is taken inside a branch.
vec2 groundDx,groundDy;
float groundRange;
vec2 groundBump=vec2(0.);`;

// groundNear: how much grain applies at this footprint. groundGrain: one
// layer's variation around 1 at world point p, with 'repeat' tiles per tile.
export const noGroundDetailGLSL = `${declarations}
float groundNear(float footprint){return 0.;}
vec3 groundGrain(int layer,vec2 p,float repeat){return vec3(1.);}
vec3 groundDetail(vec3 albedo,vec2 p,float footprint,float vegetation){return albedo;}`;

const glsl = `${declarations}
${insetGLSL}
${materialsGLSL}
uniform vec3 groundMean[${MAPS.length}];
uniform float groundDetailOn,grainReach,farScale;
uniform bool distanceScale;
uniform bool fineGrain,scatterGrain,fadeGrain,softGrain;
const float fineTile[${MAPS.length}]=float[${MAPS.length}](${DETAIL.fine.map(float).join(',')});
${APERIODIC_GLSL}
const float groundTile[${MAPS.length}]=float[${MAPS.length}](${DETAIL.tile.map(float).join(',')});
${NOISE_GLSL}
vec4 groundSample(int layer,vec2 uv,vec2 dx,vec2 dy){
 return textureGrad(groundMaps,vec3(uv,float(layer)),dx,dy);
}
${triplanarGLSL({prefix: 'ground', sample: 'groundSample', antiTiling: float(DETAIL.antiTiling)})}
float groundNear(float footprint){
 if(fadeGrain)return groundDetailOn*(1.-smoothstep(${DETAIL.range.map(float)},groundRange))
    *(1.-smoothstep(${DETAIL.pixel.map(float)},footprint));
 return groundDetailOn*(1.-smoothstep(${float(DETAIL.fade[0])},${float(DETAIL.fade[1])},footprint));
}
// Independent offsets on a triangular grid. Blend centred differences,
// so equal weights preserve contrast without multiplying dark patches.
vec3 scatterTaps(vec2 uv,out vec2 u,out vec2 v,out vec2 t){
 OceanAperiodicTriangle tri=oceanAperiodicTriangleAt(uv,2.52);
 u=oceanAperiodicSampleUv(uv,tri.vertex0);
 v=oceanAperiodicSampleUv(uv,tri.vertex1);
 t=oceanAperiodicSampleUv(uv,tri.vertex2);
 // Ease at the edge shared by two triangles. Full variance compensation
 // keeps one contrast from corner to centre, or the grid itself shows.
 return oceanAperiodicVarianceWeights(softGrain?smoothstep(vec3(0.),vec3(1.),tri.weights):tri.weights);
}
vec3 scatterGround(int layer,vec2 u,vec2 v,vec2 t,vec3 w,vec2 dx,vec2 dy){
 vec3 avg=groundMean[layer];
 vec3 diff=((groundSample(layer,u,dx,dy).rgb-avg)*w.x+(groundSample(layer,v,dx,dy).rgb-avg)*w.y
    +(groundSample(layer,t,dx,dy).rgb-avg)*w.z)/avg;
 return clamp(1.+.82*diff,.32,2.05);
}
vec3 sampleGrain(int layer,vec2 p,float repeat,bool surface,out vec4 relief){
 relief=vec4(.5,.5,1.,.5);
 float scale=repeat/(fineGrain?fineTile[layer]:groundTile[layer]);
 if(scatterGrain){
  vec2 uv=p*scale,dx=groundDx*scale,dy=groundDy*scale,u,v,t;
  vec3 w=scatterTaps(uv,u,v,t);
  if(surface){
    vec3 n=w/dot(w,vec3(1.));
    relief=surfaceSample(layer,u,dx,dy)*n.x+surfaceSample(layer,v,dx,dy)*n.y+surfaceSample(layer,t,dx,dy)*n.z;
  }
  return scatterGround(layer,u,v,t,w,dx,dy);
 }
 if(surface)relief=surfaceSample(layer,p*scale,groundDx*scale,groundDy*scale);
 vec3 fine=groundTexture(layer,p*scale,groundDx*scale,groundDy*scale).rgb/groundMean[layer];
 mat2 turned=mat2(${float(Math.cos(DETAIL.wide.turn))},${float(Math.sin(DETAIL.wide.turn))},${float(-Math.sin(DETAIL.wide.turn))},${float(Math.cos(DETAIL.wide.turn))})*(scale*${float(DETAIL.wide.repeat)});
 vec3 wide=groundTexture(layer,turned*p,turned*groundDx,turned*groundDy).rgb/groundMean[layer];
 return fine*mix(vec3(1.),wide,${float(DETAIL.wide.share)});
}
vec3 groundGrain(int layer,vec2 p,float repeat){
 vec4 ignored;
 return sampleGrain(layer,p,repeat,false,ignored);
}
// Two low-contrast broad layers. Give each material a different angle
// and spacing, scattered like the close grain so no repeat lines up at range.
// Only weights vary in flight. Moving UVs with camera range would slide
// detail past the plants. Explicit gradients keep mip selection continuous.
vec3 broadGrain(int layer,vec2 p,float size,mat2 turn){
 float tile=fineGrain?fineTile[layer]:groundTile[layer];
 mat2 basis=turn/(size*tile);
 vec2 uv=basis*p,dx=basis*groundDx,dy=basis*groundDy;
 if(scatterGrain){
   vec2 u,v,t;
   vec3 w=scatterTaps(uv,u,v,t);
   return scatterGround(layer,u,v,t,w,dx,dy);
 }
 vec3 colour=groundSample(layer,uv,dx,dy).rgb;
 return clamp(colour/groundMean[layer],.35,1.9);
}
vec3 broadSurface(int base,int other,vec2 p,float vegetation,float size,float strength,bool farBand){
 mat2 a=mat2(.8,.6,-.6,.8), b=mat2(.28,-.96,.96,.28);
 vec3 dry=broadGrain(base,p,size,farBand?b:a);
 vec3 grass=broadGrain(other,p,size,farBand?a:b);
 return mix(vec3(1.),mix(dry,grass,vegetation),strength);
}
// Vegetation is 0 on bare ground, 1 where the photo is green.
// Keep the original close-only road aggregate separate in surveySurface.
vec3 groundDetail(vec3 albedo,vec2 p,float footprint,float vegetation){
 float near=groundNear(footprint);
 float level=0.;
 if(distanceScale){
   // At grazing angles one pixel spans a long strip. Keep detail across
   // the short axis up to the texture filter's anisotropy limit.
   float across=max(min(length(groundDx),length(groundDy)),footprint/${float(DETAIL.anisotropy)});
   float d=max(groundRange/grainReach,across/${float(DETAIL.pixelReach)});
   if(fadeGrain)near=groundDetailOn*(1.-smoothstep(${DETAIL.bands[2].map(float)},d));
   level=smoothstep(${DETAIL.bands[0].map(float)},d)+smoothstep(${DETAIL.bands[1].map(float)},d);
 }
 if(near<=0.)return albedo;
 if(softGrain)vegetation=mix(.16,.84,vegetation);
 int base=${GROUND_LAYER.dry},other=${GROUND_LAYER.grass};
 float confidence;
 chooseGround(p,base,other,vegetation,confidence);
 vec3 grain=vec3(1.);
 float share=vegetation;
 vec3 closeColour=vec3(0.);
 if(level<1.){
   float closeUp=(1.-level)*(1.-smoothstep(6.,19.,groundRange))*(1.-smoothstep(.015,.09,footprint));
   bool surface=closeUp>0. && (surfaceLight||heightBlend);
   vec4 sa,sb;
   vec3 a=sampleGrain(base,p,1.,surface,sa);
   vec3 b=sampleGrain(other,p,1.,surface,sb);
   if(heightBlend)share=clamp(share+closeUp*2.7*share*(1.-share)*(sb.w-sa.w),0.,1.);
   if(surfaceLight && surface){
     vec3 detail=mix(sa.xyz,sb.xyz,share);
     // Tangent XY of an OpenGL normal in the XZ ground plane.
     groundBump=(detail.xy*2.-1.)*closeUp*near*mix(.52,.26,detail.z);
   }
   grain=mix(a,b,share);
   closeColour=mix(a*groundMean[base],b*groundMean[other],share);
 }
 if(level>0. && level<2.)grain=mix(grain,broadSurface(base,other,p,vegetation,sqrt(farScale),.62,false),min(1.,level));
 if(level>1.)grain=mix(grain,broadSurface(base,other,p,vegetation,farScale,.38,true),level-1.);
 // Preserve the aerial light and dark pattern across the entire flight.
 // Restore the materials' own colours nearby, calibrated to local exposure.
 vec3 detailed=albedo*grain;
 if(confidence>0.){
   vec3 pigment=mix(groundMean[base],groundMean[other],share);
   const vec3 lum=vec3(.2126,.7152,.0722);
   float exposure=clamp(dot(albedo,lum)/max(.01,dot(pigment,lum)),.36,2.4);
   vec3 material=mix(closeColour,pigment*grain,min(level,1.));
   detailed=mix(detailed,material*exposure,${float(DETAIL.paint)}*confidence*(1.-smoothstep(.45,2.,level)));
 }
 return mix(albedo,detailed,near*${float(DETAIL.strength)}*(softGrain?.78:1.));
}
uniform bool slopeRock;
uniform float rockSlope;
// Some of the light and dark pattern of the aerial photo, so that shaded woods don't get pale stone.
const vec3 stoneLum=vec3(.2126,.7152,.0722);
float stoneExposure(vec3 albedo,vec3 mean){
 return mix(1.,clamp(dot(albedo,stoneLum)/max(.01,dot(mean,stoneLum)),.4,2.4),${float(ROCK.photo)});
}
vec3 stoneColour(vec3 stone){return mix(vec3(dot(stone,stoneLum)),stone,${float(ROCK.pigment)});}
// The debris has the colour of the rock it fell from. Its grain is what groundDetail did to the photo.
vec3 footGravel(vec3 albedo,vec3 photo,vec3 p){
 if(!slopeRock||!materialMap||p.y<${float(GRAVEL.shore[0])}||groundRange>${float(ROCK.fade[1])})return albedo;
 float gravel=textureLod(groundWeights,detailUV(p.xz),0.).z+${float(GRAVEL.ragged)}*(valueNoise(p*.31)-.5);
 float share=${float(GRAVEL.cover)}*smoothstep(${GRAVEL.edge.map(float)},gravel)*smoothstep(${GRAVEL.shore.map(float)},p.y)*(1.-smoothstep(${ROCK.fade.map(float)},groundRange));
 vec3 mean=groundMean[${GROUND_LAYER.rock}];
 float grain=clamp(dot(albedo,stoneLum)/max(.001,dot(photo,stoneLum)),.3,2.2);
 return mix(albedo,stoneColour(mean)*stoneExposure(photo,mean)*grain,share);
}
vec3 steepRock(vec3 albedo,vec3 p,vec3 n,float vegetation){
 vec3 q=p/groundTile[${GROUND_LAYER.rock}],dx=dFdx(q),dy=dFdy(q);
 if(!slopeRock||groundRange>${float(ROCK.fade[1])})return albedo;
 float ragged=.6*valueNoise(p*.21)+.4*valueNoise(p*.83)-.5;
 float angle=degrees(acos(clamp(n.y,0.,1.)))+${float(ROCK.ragged)}*ragged-${float(ROCK.plants)}*vegetation;
 float share=smoothstep(rockSlope+${float(ROCK.ease[0])},rockSlope+${float(ROCK.ease[1])},angle)*(1.-smoothstep(${ROCK.fade.map(float)},groundRange));
 if(share<=0.)return albedo;
 ${triplanarAxesGLSL({normal: 'n', sharpness: '4.', axes: 'axis', sign: 'face'})}
 float wide=smoothstep(${ROCK.widen.map(float)},groundRange);
 vec3 stone=vec3(0.);
 if(wide<1.)stone+=(1.-wide)*groundTriplanar(${GROUND_LAYER.rock},q,dx,dy,face,axis).rgb;
 if(wide>0.)stone+=wide*groundTriplanar(${GROUND_LAYER.rock},q/${float(ROCK.wide)},dx/${float(ROCK.wide)},dy/${float(ROCK.wide)},face,axis).rgb;
 vec3 mean=groundMean[${GROUND_LAYER.rock}];
 float exposure=stoneExposure(albedo,mean);
 stone=max(vec3(.01),mean+(stone-mean)*${float(ROCK.contrast)});
 groundBump*=1.-share;
 return mix(albedo,stoneColour(stone)*exposure,share);
}`;

function mean(image) {
  const side = DETAIL.meanSide;
  const canvas = Object.assign(document.createElement('canvas'), {width: side, height: side});
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0, side, side);
  const pixels = context.getImageData(0, 0, side, side).data;
  const sum = new T.Vector3(),
    colour = new T.Color();
  for (let i = 0; i < pixels.length; i += 4) {
    colour.setRGB(pixels[i] / 255, pixels[i + 1] / 255, pixels[i + 2] / 255, T.SRGBColorSpace);
    sum.x += colour.r;
    sum.y += colour.g;
    sum.z += colour.b;
  }
  return sum.divideScalar(pixels.length / 4);
}

// The colour maps in one array, in the order of GROUND_LAYER, and the mean colour of each.
export async function loadGroundColours(loader = new T.TextureLoader()) {
  const maps = await Promise.all([...MAPS, ...RIVERBED].map((url) => loader.loadAsync(url.href ?? url)));
  const colours = colourArray(
    maps.map((m) => m.image),
    DETAIL.anisotropy,
  );
  const means = maps.slice(0, MAPS.length).map((m) => mean(m.image));
  for (const m of maps) m.dispose();
  return {colours, means};
}

export async function loadGroundDetail() {
  const loader = new T.TextureLoader();
  const [insets, {colours, means}, materials] = await Promise.all([loadInsets(loader), loadGroundColours(loader), loadMaterials()]);
  const on = {value: 1};
  return {
    glsl,
    insets,
    uniforms: {
      ...insets.uniforms,
      groundMaps: {value: colours},
      groundWeights: {value: materials.groundWeights},
      groundSurfaces: {value: materials.groundSurfaces},
      materialMap: {value: true},
      fadeStrays: {value: true},
      heightBlend: {value: true},
      surfaceLight: {value: true},
      groundMean: {value: means},
      groundDetailOn: on,
      distanceScale: {value: true},
      grainReach: {value: DETAIL.reach},
      farScale: {value: DETAIL.farScale},
      slopeRock: {value: true},
      rockSlope: {value: ROCK.slope},
      softGrain: {value: true},
      fineGrain: {value: true},
      scatterGrain: {value: true},
      fadeGrain: {value: true},
    },
    set enabled(value) {
      on.value = value ? 1 : 0;
    },
    dispose() {
      colours.dispose();
      materials.groundWeights.dispose();
      materials.groundSurfaces.dispose();
      insets.dispose();
    },
  };
}
