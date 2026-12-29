import {STREAM_LAYER} from './ground-materials.js';
import {float, LUMA, PAINT} from './road-surface.js';

// Small streams: stones on gravel, and water that fills the bed up to a level,
// so that the higher stones stand out of it. The ground shader calls it, and
// the light rig shades its stones and ripples as it does any ground.
const range = (r) => r.map(float).join(',');
export const BED = {
  widest: 1.5, // m of half width, from which a river has its own water
  tile: 5, // m, TILE in scripts/bake-flyby-riverbed.py
  relief: 0.3, // m between the lowest gravel and the top of the tallest stone, TOP there
  ripple: 1.6, // m, RIPPLE there
};
const LOOK = {
  meander: [0.45, 0.8], // waves per metre and metres by which the width varies
  ragged: [1.7, 0.3], // the same for the bank's own edge
  bank: 0.7, // m of stones beyond the water
  level: [0.12, 0.62], // share of the relief under water, at the bank and in the middle
  deepest: 0.6, // share of the half width where the bed is at its lowest
  pools: [0.3, 0.12], // waves per metre along the stream, share of the relief
  rapid: [0.05, 0.3], // fall over run
  shallow: 0.15, // share of the relief that a rapid runs shallower
  speed: [0.3, 1.3], // m/s
  tilt: [0.16, 0.55], // slope of the ripples
  swell: 0.06, // share of the relief by which ripples lap the stones
  absorb: [2.6, 1.3, 1.7], // per metre, there and back
  depths: [0.02, 0.05, 0.04], // colour of deep water
  damp: [0.14, 0.5], // share of the relief above the water that stays damp, and its brightness
  refract: 0.5, // m of shift per metre of depth and slope
  dapple: 0.7, // light gathered on the bed by the ripples
  foam: [0.72, 0.76, 0.75],
  churn: 0.7, // share of a full rapid under foam
  wake: [0.25, 0.4, 0.45], // m behind a stone, foam in still and in fast water
  collar: [0.12, 0.3], // share of the relief, foam where fast water touches a stone
  fine: [0.04, 0.25], // m per pixel over which foam lace becomes an even tone
  photo: 0.6, // share of the photographed light and shade
  dry: [0.35, 0.8], // leaves on the stones of a seasonal stream, and its cover
  rough: [0.004, 0.02], // mean square slope below the ripples drawn
  shelter: [0.03, 0.14, 0.35], // photographed brightness from closed to open sky, and the sky left under trees
};
const CYCLE = 1.4; // s, life of a drifting ripple

// leaves: the linear colour of a dry bed's litter.
export const streamBedGLSL = (leaves) => `
vec4 bedAt(vec2 p){
 return surfaceSample(${STREAM_LAYER.bed},p/${float(BED.tile)},groundDx/${float(BED.tile)},groundDy/${float(BED.tile)});
}
vec4 rippleAt(vec2 p){
 return surfaceSample(${STREAM_LAYER.water},p/${float(BED.ripple)},groundDx/${float(BED.ripple)},groundDy/${float(BED.ripple)});
}
// Two copies drift half a life apart. Each starts again while it is invisible.
vec4 drifting(vec2 p,vec2 velocity,float t){
 float a=fract(t/${float(CYCLE)}),b=fract(t/${float(CYCLE)}+.5);
 return mix(rippleAt(p-velocity*(a-.5)*${float(CYCLE)}),rippleAt(p.yx-velocity.yx*(b-.5)*${float(CYCLE)}).yxzw,abs(2.*a-1.));
}
// edge: metres outside the surveyed width. fade: what distance leaves of the stream.
vec3 stonyStream(vec3 ground,vec2 p,vec3 kind,float edge,vec2 heading,float t,float footprint,float fade){
 vec2 flow=heading/max(length(heading),1e-3);
 edge+=(bankNoise(p*${float(LOOK.meander[0])})-.5)*${float(LOOK.meander[1])}+(bankNoise(p*${float(LOOK.ragged[0])})-.5)*${float(LOOK.ragged[1])};
 vec4 stone=bedAt(p);
 float soft=max(footprint,${float(PAINT.softness)});
 float cover=clamp(.5+(${float(LOOK.bank)}*(.2+stone.w)-edge)/soft,0.,1.)*min(1.,2.*(kind.x+${float(LOOK.bank)})/soft)*fade;
 if(cover<.003)return ground;
 float bright=dot(ground,${LUMA});
 float shade=mix(1.,clamp(bright/${float(PAINT.photoGrey)},${range(PAINT.shade)}),${float(LOOK.photo)});
 vec3 up=normalize(slope);
 float rapid=smoothstep(${range(LOOK.rapid)},dot(up.xz,flow)/max(.3,up.y));
 vec2 bump=stone.xy*2.-1.;
 if(kind.y<.5){
  vec3 dry=textureGrad(groundMaps,vec3(p/${float(BED.tile)},${STREAM_LAYER.bed}.),groundDx/${float(BED.tile)},groundDy/${float(BED.tile)}).rgb;
  cover*=${float(LOOK.dry[1])};
  groundBump=mix(groundBump,bump,cover);
  return mix(ground,mix(dry,vec3(${range(leaves)}),${float(LOOK.dry[0])}*(1.-stone.w))*shade,cover);
 }
 float level=mix(${range(LOOK.level)},smoothstep(0.,${float(LOOK.deepest)},-edge/kind.x))
  +${float(LOOK.pools[1])}*(2.*bankNoise(p*${float(LOOK.pools[0])})-1.)-${float(LOOK.shallow)}*rapid;
 vec2 velocity=flow*mix(${range(LOOK.speed)},rapid);
 vec4 ripple=drifting(p,velocity,t);
 vec2 tilt=(ripple.xy*2.-1.)*mix(${range(LOOK.tilt)},rapid);
 float over=level+${float(LOOK.swell)}*(ripple.w*2.-1.)-stone.w;
 float wet=smoothstep(-1.,1.,over/(.03+.35*footprint));
 float depth=max(0.,over)*${float(BED.relief)};
 vec2 q=(p-tilt*depth*${float(LOOK.refract)})/${float(BED.tile)};
 vec3 bed=textureGrad(groundMaps,vec3(q,${STREAM_LAYER.bed}.),groundDx/${float(BED.tile)},groundDy/${float(BED.tile)}).rgb;
 bed*=mix(1.,${float(LOOK.damp[1])},smoothstep(-${float(LOOK.damp[0])},0.,over));
 vec3 water=mix(vec3(${range(LOOK.depths)}),bed*(1.+${float(LOOK.dapple)}*(ripple.w*2.-1.)*wet),exp(-vec3(${range(LOOK.absorb)})*2.*depth));
 vec3 colour=mix(bed,water,wet);
 // White water: down a rapid, in the wake of a stone that stands out, and around it.
 float upstream=smoothstep(0.,.15,bedAt(p-flow*${float(LOOK.wake[0])}).w-level);
 float touching=1.-smoothstep(0.,${float(LOOK.collar[0])},over);
 float churn=${float(LOOK.churn)}*rapid+upstream*mix(${range(LOOK.wake.slice(1))},rapid)+touching*${float(LOOK.collar[1])}*rapid;
 churn=min(churn,.95);
 float lace=mix(smoothstep(1.-churn,1.15-churn,ripple.z),churn*.6,smoothstep(${range(LOOK.fine)},footprint))*wet;
 colour=mix(colour,vec3(${range(LOOK.foam)}),lace);
 groundBump=mix(groundBump,bump*mix(1.,.5,wet)+tilt*wet,cover);
 fresh=vec3(cover*wet*(1.-lace),0.,mix(${range(LOOK.rough)},rapid));
 waterTilt=slope.xz/max(.3,slope.y)+tilt;
 waterShelter=mix(${float(LOOK.shelter[2])},1.,smoothstep(${range(LOOK.shelter.slice(0, 2))},bright));
 return mix(ground,colour*shade,cover);
}`;
