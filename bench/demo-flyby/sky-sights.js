// Lenticular clouds and contrails, in the pass of the clouds and in their light. Both are smooth by nature, so nothing is
// marched: a lens is a stack of flattened ellipsoids and a contrail a long soft tube, and the depth of either along a
// view has an exact answer. One reading of the clouds' noise frays them. No cost while neither shows.
import {MathUtils, Vector2, Vector4} from 'three';
import {seededRandom} from '../../src/core/hash.js';
import {CLOUD_SOURCES} from './cloud-light.js';
import {ISLAND} from './isle.js';

// Lee waves of the island: trapped ones are 5 to 35 km long and stand still in a strong wind, their clouds based at 2 to 5 km.
export const LENS = {
  most: 10,
  wave: 12500, // m between crests, down the wind from the summit
  crests: 7, // behind it
  across: 7600, // m between the stacks of one crest
  share: 0.62, // of those to its sides taken
  base: [2700, 4300], // m
  cap: 260, // m over the summit, the base of the one that sits on it
  length: [2300, 3900], // half a lens along the wind, m
  crown: [5200, 1.35, 470, 4], // of the one over the summit: that, its width, m between its plates, their number
  width: [1.25, 2.1], // of that, across it
  plates: [2, 5],
  plate: [260, 400], // m from one plate to the next
  seen: [60000, 85000], // m away, where they fade
  wind: 22, // m/s, of the air that streams through
};
// Airliners at cruise. Their trails sink with the wake for the first minutes, then widen by 18 to 140 m a minute.
export const TRAIL = {
  most: 6,
  jets: 3, // of them, with the aircraft still ahead. The rest are older
  height: [9400, 11600], // m
  speed: 240, // m/s
  length: [45000, 90000], // m
  old: [500, 1700], // s since an old one's aircraft passed
  widen: 0.75, // m/s
  sink: [1.6, 150], // m/s, and m in all
  lanes: [7000, 32000], // m to either side
  gone: 120000, // m from the camera, where one makes way for another
};
const TRACKS = [68, 248, 32]; // degrees: the ocean tracks, and one across them
const JUMP = 3000; // m in one frame: the flight has started elsewhere

const f = (x) => (Number.isInteger(x) ? x + '.' : x.toFixed(6));
const glsl = `
uniform vec4 lensAt[${LENS.most}],lensForm[${LENS.most}],trailAt[${TRAIL.most}],trailForm[${TRAIL.most}];
uniform vec2 lensWay;
uniform float sightClock;
uniform int lensCount,trailCount;
vec2 throughEgg(vec3 o,vec3 d,vec3 r){
 o/=r;d/=r;
 float a=dot(d,d),b=dot(o,d),c=b*b-a*(dot(o,o)-1.);
 if(c<=0.)return vec2(1.,-1.);
 c=sqrt(c);
 return vec2(-b-c,-b+c)/a;
}
// light: with its opacity. moment: opacity times distance, for the order with the other clouds.
void addSight(inout vec4 light,inout float moment,vec3 colour,float alpha,float at){
 float left=(1.-light.a)*alpha;
 light+=vec4(colour*left,left);
 moment+=at*left;
}
vec4 skySights(vec3 eye,vec3 dir,float limit,out float at){
 vec4 light=vec4(0.);
 float moment=0.;
 at=0.;
 float cloudShare=cloudLook.y*flightLight.w,mu=dot(dir,sunDirection),forward=pow(max(0.,mu),8.);
 vec3 lobes=cloudPhase(mu);
 ${CLOUD_SOURCES}
 for(int i=0;i<${LENS.most};i++){
  if(i>=lensCount||light.a>.985)break;
  vec4 place=lensAt[i],form=lensForm[i];
  vec3 rel=eye-place.xyz;
  vec2 side=vec2(-lensWay.y,lensWay.x);
  vec3 o=vec3(dot(rel.xz,lensWay),rel.y,dot(rel.xz,side)),d=vec3(dot(dir.xz,lensWay),dir.y,dot(dir.xz,side));
  float count=floor(form.w),seed=fract(form.w)*97.,rise=form.z;
  vec2 whole=throughEgg(o-vec3(0.,rise*count*.5,0.),d,vec3(form.x*1.5,rise*count*1.05,form.y*1.4));
  if(whole.y<=max(0.,whole.x)||whole.x>limit)continue;
  vec3 sun=vec3(dot(sunDirection.xz,lensWay),sunDirection.y,dot(sunDirection.xz,side));
  for(int k=0;k<${LENS.plates[1]};k++){
   if(float(k)>=count)break;
   float n=d.y>0.?float(k):count-1.-float(k);
   // Widest in the middle, each a little further down the wind than the one below.
   float wide=(1.-.62*abs((n+.5)/count-.36)*2.)*(.86+.28*fract(sin(n*12.9898+seed)*43758.5453));
   vec3 r=vec3(form.x*wide,rise*mix(.56,.95,step(count-1.5,n)),form.y*wide); // the last one is domed
   vec3 c=vec3(form.x*.1*(n-.5*count),rise*(n+.35),form.y*.07*sin(seed+n*2.));
   vec3 from=o-c;
   vec2 cut=throughEgg(from,d,r);
   // A flat base: the air condenses at one height.
   float base=(-.38*r.y-from.y)/(abs(d.y)<1e-5?1e-5:d.y);
   if(d.y>0.)cut.x=max(cut.x,base);else cut.y=min(cut.y,base);
   cut=vec2(max(0.,cut.x),min(limit,cut.y));
   float chord=cut.y-cut.x;
   if(chord<=0.)continue;
   vec3 p=from+d*(cut.x+min(chord*.5,90.));
   // The air streams through while the cloud stays: its grain runs down the wind, and the lee side frays.
   vec3 flow=vec3((p.x-sightClock*${f(LENS.wind)})/5200.,p.y/900.+seed,p.z/1500.);
   float streak=textureLod(eddy,flow,0.).w,fine=textureLod(eddy,flow*vec3(4.1,2.,3.7)+.31,0.).w;
   float lee=smoothstep(.35,1.05,p.x/r.x),grain=.7*streak+.3*fine;
   float whole=mix(1.,smoothstep(.36,.6,grain),lee*.75);
   // Smooth: only the length of the view through it thins its rim.
   float tau=chord*.0085*whole*place.w;
   float alpha=1.-exp(-tau);
   if(alpha<.003)continue;
   float level=clamp(.5+.62*p.y/r.y,0.,1.),up=(n+level)/count;
   float toSun=max(0.,throughEgg(p,sun,r).y),above=(count-1.-n)*smoothstep(.05,.45,sun.y);
   float open=exp(-toSun*.0019-above*.3); // thin sheets of fine droplets: the sun comes through them
   vec3 shade=cloudSky(cloudAir,mix(.42,1.,level*(.5+.5*up)),mix(.35,1.,up*level),cloudShare);
   shade+=cloudSun*cloudScatter(open,.6,mix(.35,1.,level),forward,lobes,cloudShare)*mix(vec3(1.),cloudWarmth(level),cloudShare);
   // Fine layers, as in a pile of sheets, that bend with the lens.
   float sheet=p.y+rise*.35*dot(p.xz/r.xz,p.xz/r.xz)+30.*grain;
   shade*=(.9+.16*grain)*(1.+.13*sin(sheet*.105+seed)*(1.-smoothstep(9000.,26000.,cut.x)));
   // Droplets of one size, where the cloud is thin and near the sun: colours of mother-of-pearl.
   float thin=alpha*(1.-alpha)*4.*smoothstep(.72,.97,mu)*(1.-smoothstep(.994,.999,mu));
   shade*=mix(vec3(1.),.62+.76*(.5+.5*cos(6.2832*(1.3*tau+9.*mu+vec3(0.,.33,.67)))),.55*thin*flightLight.w);
   float at=cut.x+min(chord*.5,90.);
   addSight(light,moment,mix(shade,skyEdge,airVeil(eye.y,place.y,at)),alpha,at);
  }
 }
 for(int i=0;i<${TRAIL.most};i++){
  if(i>=trailCount||light.a>.985)break;
  vec4 head=trailAt[i],form=trailForm[i];
  vec2 way=form.xy,side=vec2(-way.y,way.x);
  vec3 rel=eye-head.xyz;
  float s0=dot(rel.xz,way),ds=dot(dir.xz,way);
  vec2 o=vec2(dot(rel.xz,side),rel.y),d=vec2(dot(dir.xz,side),dir.y);
  float near=max(1e-9,dot(d,d)),t=-dot(o,d)/near,behind=0.,age=0.;
  vec2 size=vec2(1.);
  float real=1.;
  // Its width where the view passes, which depends on where that is.
  for(int k=0;k<2;k++){
   behind=clamp(-(s0+ds*t),0.,form.z);
   age=form.w+behind/${f(TRAIL.speed)};
   size=vec2(9.+age*${f(TRAIL.widen)},9.+min(260.,age*.55));
   // No thinner than the pixels of the clouds' picture, but as much fainter: they would catch it only here and there.
   real=size.y;
   size=max(size,vec2(abs(t)*farPixel*1.1));
   vec2 q=vec2(o.x,o.y+min(${f(TRAIL.sink[1])},age*${f(TRAIL.sink[0])}))/size,e=d/size;
   t=-dot(q,e)/max(1e-12,dot(e,e));
  }
  behind=-(s0+ds*t);
  if(t<=0.||t>limit||behind<70.||behind>form.z)continue;
  vec2 q=vec2(o.x+d.x*t,o.y+d.y*t+min(${f(TRAIL.sink[1])},age*${f(TRAIL.sink[0])}))/size,e=d/size;
  vec3 p=eye+dir*t;
  float along=dot(p.xz,way);
  // Two strands behind the wings that link into rings after a minute or two, then lumps that hang and thin out.
  float young=1.-smoothstep(25.,110.,age),grown=smoothstep(60.,420.,age);
  vec4 lump=textureLod(eddy,vec3(along/mix(1900.,5200.,grown),q.x*.07+float(i)*.37+along/23000.,q.y*.05+age*.0004),0.);
  vec4 puff=textureLod(eddy,vec3(along/mix(710.,1730.,grown),q.x*.21+along/9100.,float(i)*.21+along/31000.),0.);
  float off=mix(length(q+(lump.xy-.5)*mix(.3,1.15,grown)*(1.-young)),length(vec2(abs(q.x)-.62,q.y)*1.9),young);
  float body=exp(-off*off*1.35)*mix(1.,smoothstep(.27,.72,.7*lump.w+.3*puff.w)*1.4,mix(.22,1.,grown)*(1.-young));
  float ends=smoothstep(70.,260.,behind)*(1.-smoothstep(form.z*.72,form.z,behind));
  float tau=mix(1.35,.15,smoothstep(40.,1100.,age))*body*ends*head.w*1.77/max(.02,length(e)*size.y)*min(1.,real/size.y);
  float alpha=1.-exp(-min(tau,mix(3.,.9,grown)));
  if(alpha<.003)continue;
  // Ice, thin enough for the sun to pass: bright all through, most of all towards the sun.
  vec3 shade=cloudSky(cloudAir,.95,1.,cloudShare)+cloudSun*cloudScatter(.92,.3,1.,forward,lobes,cloudShare)*mix(vec3(1.),cloudWarmth(1.),cloudShare);
  addSight(light,moment,mix(shade,skyEdge,airVeil(eye.y,p.y,t)),alpha,t);
 }
 light.rgb*=mix(vec3(.065,.106,.205),vec3(1.),flightLight.w);
 at=moment/max(1e-4,light.a);
 return light;
}
`;

function attach(volume, uniforms) {
  Object.assign(volume.uniforms, uniforms);
  const main = 'void main(){\n    drawAtmosphere();';
  if (!volume.fragmentShader.includes(main)) throw Error('Missing hook for lenses and trails');
  volume.fragmentShader = volume.fragmentShader.replace(
    main,
    `${glsl}
  void drawSights(){
   if(lensCount+trailCount==0)return;
   float depth=texture2D(sceneDepth,screenUV).r;
   vec4 v=inverseProjection*vec4(screenUV*2.-1.,depth*2.-1.,1.);
   vec3 ray=mat3(cameraWorld)*(v.xyz/v.w);
   float at;
   vec4 seen=skySights(cameraWorld[3].xyz,normalize(ray),depth>=infinityDepth?1e6:length(ray),at);
   if(seen.a<=.002)return;
   float share=at/${f(volume.maxDistance)};
   if(share<hit.r){
    gl_FragColor=vec4(seen.rgb+(1.-seen.a)*gl_FragColor.rgb,(1.-seen.a)*gl_FragColor.a);
    hit.r=mix(hit.r,share,seen.a);
   }else gl_FragColor=vec4(gl_FragColor.rgb+gl_FragColor.a*seen.rgb,gl_FragColor.a*(1.-seen.a));
  }
  ${main}
    drawSights();`,
  );
}

// The stacks near a point, nearest first. Each stands at its place for good. way: the wind, a unit vector.
export function lensesNear(x, z, way, out) {
  out.length = 0;
  for (let crest = 0; crest < LENS.crests; crest++)
    for (let j = crest ? -1 : 0; j <= (crest ? 1 : 0); j++) {
      const random = seededRandom(crest * 31 + j * 7 + 5);
      random();
      if (j && random() > LENS.share) continue;
      const pick = ([a, b]) => a + (b - a) * random();
      const a = (crest + (crest && 0.14 * (random() - 0.5))) * LENS.wave,
        b = crest && (j + 0.5 * (random() - 0.5)) * LENS.across,
        length = pick(LENS.length);
      const lens = {
        x: ISLAND.x + ISLAND.summit.x + a * way[0] - b * way[1],
        z: ISLAND.z + ISLAND.summit.z + a * way[1] + b * way[0],
        base: crest ? pick(LENS.base) : ISLAND.summit.y + LENS.cap,
        length: crest ? length : LENS.crown[0],
        width: crest ? length * pick(LENS.width) : LENS.crown[0] * LENS.crown[1],
        rise: crest ? pick(LENS.plate) : LENS.crown[2],
        plates: crest ? Math.floor(pick([LENS.plates[0], LENS.plates[1] + 0.999])) : LENS.crown[3],
        seed: 0.01 + 0.98 * random(),
      };
      lens.away = Math.hypot(lens.x - x, lens.z - z);
      if (lens.away < LENS.seen[1]) out.push(lens);
    }
  return out.sort((p, q) => p.away - q.away);
}

// Call after createOpenSky and before createTornado.
export function createSkySights(volume, windHeading) {
  const four = (n) => Array.from({length: n}, () => new Vector4());
  const angle = MathUtils.degToRad(windHeading),
    way = [Math.cos(angle), Math.sin(angle)];
  const u = {
    lensAt: {value: four(LENS.most)},
    lensForm: {value: four(LENS.most)},
    trailAt: {value: four(TRAIL.most)},
    trailForm: {value: four(TRAIL.most)},
    lensWay: {value: new Vector2(...way)},
    sightClock: {value: 0},
    lensCount: {value: 0},
    trailCount: {value: 0},
  };
  attach(volume, u);
  const near = [],
    random = seededRandom(41),
    between = ([a, b]) => a + (b - a) * random(),
    trails = [];
  let lastX = Infinity,
    lastZ = Infinity;
  function launch(i, x, z) {
    const track = MathUtils.degToRad(TRACKS[i % TRACKS.length] + 14 * (random() - 0.5)),
      dx = Math.cos(track),
      dz = Math.sin(track),
      old = i >= TRAIL.jets,
      length = between(TRAIL.length),
      // A jet comes in from one side. An old trail already lies over the sea.
      along = old ? length * between([0.35, 0.65]) : length * between([-0.3, 0.55]),
      over = between(TRAIL.lanes) * (random() < 0.5 ? -1 : 1);
    trails[i] = {dx, dz, old, length, y: between(TRAIL.height), age: old ? between(TRAIL.old) : 0, x: x + dx * along - dz * over, z: z + dz * along + dx * over};
  }
  return {
    // lens, trail: how far each shows, 0 to 1.
    update(dt, {x, z}, lens, trail) {
      u.sightClock.value = (u.sightClock.value + dt) % 100000;
      const jumped = Math.hypot(x - lastX, z - lastZ) > JUMP;
      lastX = x;
      lastZ = z;
      u.lensCount.value = 0;
      if (lens > 0.01) {
        lensesNear(x, z, way, near);
        u.lensCount.value = Math.min(near.length, LENS.most);
        // Those past the last place fade out before another takes it.
        const last = near[LENS.most]?.away ?? LENS.seen[1],
          end = Math.min(last, LENS.seen[1]);
        for (let i = 0; i < u.lensCount.value; i++) {
          const n = near[i];
          u.lensAt.value[i].set(n.x, n.base, n.z, lens * (1 - MathUtils.smoothstep(n.away, end * (LENS.seen[0] / LENS.seen[1]), end)));
          u.lensForm.value[i].set(n.length, n.width, n.rise, n.plates + n.seed);
        }
      }
      u.trailCount.value = 0;
      if (trail <= 0.01) {
        trails.length = 0;
        return;
      }
      for (let i = 0; i < TRAIL.most; i++) {
        let t = trails[i];
        if (jumped || !t || (t.x - x) * t.dx + (t.z - z) * t.dz > t.length + TRAIL.gone * 0.5 || Math.hypot(t.x - x, t.z - z) > TRAIL.gone + t.length) {
          launch(i, x, z);
          t = trails[i];
        }
        if (t.old) t.age += dt;
        else {
          t.x += t.dx * TRAIL.speed * dt;
          t.z += t.dz * TRAIL.speed * dt;
        }
        u.trailAt.value[i].set(t.x, t.y, t.z, trail);
        u.trailForm.value[i].set(t.dx, t.dz, t.length, t.age);
      }
      u.trailCount.value = TRAIL.most;
    },
  };
}
