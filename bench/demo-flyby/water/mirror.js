// The sky and sun that freshwater.js mirrors. The optics are Universe's
// (bench/demo-earth/weather/sea.js). The sky is the one on Flyby's wet ground.
export const mirrorGLSL = `
const vec4 seaLook=vec4(1.);
const vec2 seaWind=vec2(4.,0.); // m/s
// Bruneton: the mean Fresnel term of a rough surface.
float roughFresnel(float nv,float sigma){
 return .02+.98*pow(1.-min(1.,nv),5.*exp(-2.69*sigma))/(1.+22.7*pow(sigma,1.5));
}
// Cox and Munk: mean square slope of open water against the wind at 10 m.
float windSlopes(vec2 wind){return .003+.00512*sqrt(dot(wind,wind)+2.5);}
// The sun in facets around the normal. rough: their mean square slope.
float sunGlint(vec3 n,vec3 v,float nv,float rough){
 vec3 h=normalize(v+uSkySun);
 float nh=max(.05,dot(n,h)),nh2=nh*nh;
 float spread=exp(-(1.-nh2)/(nh2*rough))/(rough*nh2*nh2);
 return (.02+.98*pow(1.-max(0.,dot(v,h)),5.))*spread/(4.*max(nv,.12));
}
vec3 glitter(float glint,float mu){
 return min(glint*smoothstep(-.02,.06,mu),14.)*vec3(1.1,1.,.8);
}
vec3 seaSky(vec3 ray,float up,float mu){
 vec3 day=mix(seaHorizon,vec3(.113,.21,.33),smoothstep(0.,.8,up));
 return mix(vec3(.015,.032,.069),day,flightLight.w)*(1.-.5*stormFront.x);
}
`;
