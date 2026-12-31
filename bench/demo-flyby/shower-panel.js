import {place} from './place.js';
import {windFront} from './gust.js';
import {Color, MathUtils, Vector4} from 'three';
import {frontAir} from './weather.js';
import {moisture} from './wetness.js';
import {clipRain, rainContacts} from './rain-contact.js';
import {harbourLightning, strikePoint} from './harbour-lightning.js';
import {track, createShower} from './shower.js';
import {sites} from './buildings.js';
import {attachShower} from './shower-shader.js';
import {createPrecipitation} from '../../src/weather/three/precipitation.js';

const $ = (id) => document.getElementById(id);
const DRY = [place.cloudBase + 300, place.cloudBase + 1300]; // m, between which rain thins out inside a cloud
export function createHarbourWeather(foreground, lightningId='strikes') {
  // Over open sea the track has no harbour. follow() lays it across the way of the aircraft.
  const anchor = place.open ? {x: 0, z: 0} : sites.find((s) => s.code === '01');
  const field = createShower(anchor);
  const strike = {value: new Vector4(0, 0, 0, 0)};
  const effects = {value: new Vector4()};
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let enhanced = true,
    bolts,
    contacts,
    clip;
  const local = {rain: 0, gust: 0, shade: 0};
  let precipitation;
  const slider = $('passTime');
  slider.max = track.duration;
  const air = {value: new Color()};
  let lastTime = 0,
    sky,
    ground;
  let enabled = false,
    sliding = false,
    dirty = true,
    clock,
    invalidate;
  function show(on, full = true) {
    enhanced = full;
    bolts?.reset();
    enabled = on;
    dirty = true;
    $('showerCheck').checked = on;
    $('before').setAttribute('aria-pressed', String(on && !enhanced));
    $('after').setAttribute('aria-pressed', String(on && enhanced));
    field.advance(0, on);
    invalidate();
  }
  function bind(reset) {
    invalidate = reset;
    $('showerCheck').onchange = () => show($('showerCheck').checked);
    $('before').onclick = () => show(true, false);
    $('after').onclick = () => show(true);
    slider.onpointerdown = (e) => {
      sliding = true;
      slider.setPointerCapture(e.pointerId);
    };
    slider.onlostpointercapture =
      slider.onpointerup =
      slider.onpointercancel =
        () => {
          sliding = false;
        };
    slider.oninput = () => {
      field.place(+slider.value);
      show(true, enhanced);
    };
  }
  function refresh() {
    if (!sliding) slider.value = field.time;
    const pass = field.time - track.duration / 2;
    const stage =
      strike.value.w > 0.08
        ? 'Lightning'
        : !enabled
          ? 'C05 · Base sky'
          : local.rain > 0.7
            ? 'Downpour'
            : local.rain > 0.01
              ? 'Shower'
              : local.gust > 1
                ? 'Gust front'
                : pass < 0
                  ? 'Approaching'
                  : 'Clearing';
    $('passStage').textContent =
      stage === 'Clearing' && local.wet > 0.04 ? 'Drying ' + Math.round(local.wet * 100) + '%' : stage;
    $('passLocal').textContent = Math.round(local.rain * 100) + '% rain · ' + Math.round(local.wind) + ' m/s';
  }
  return {
    bind,
    field,
    local,
    connect(scene, scenery, camera, renderer) {
      ground = scenery;
      contacts = rainContacts(scene, scenery);
      clip = clipRain(this.meshes, camera, renderer);
      bolts = harbourLightning(scene, anchor, scenery, strike, air);
    },
    // driving: the car stands in the scene, so without this the rain falls through its cabin.
    occlude(depth, driving) {
      clip(depth, (driving || effects.value.y > 0) && local.rain > 0);
    },
    impacts(p, light, level) {
      contacts.update(p, field.time, local.rain * effects.value.y, light, strike.value.w, level);
    },
    lightning(dt, camera, audio) {
      frontAir(air.value, sky);
      bolts.update(
        field.time,
        enabled && enhanced && $(lightningId).checked && !reduced.matches && !sliding,
        dt,
        camera,
        audio,
      );
      return strike.value.w;
    },
    attachSky(volume) {
      sky = volume.uniforms;
      Object.assign(sky, {stormHit: strike, stormFX: effects});
      clock = attachShower(volume, field.cell);
    },
    attachDrops(drops) {
      precipitation = createPrecipitation(foreground, drops);
    },
    get meshes() {
      return foreground.children.filter((m) => m.material?.uniforms?.uSnow);
    },
    precipitate(dt, position, day) {
      precipitation.update(dt, local, day, position);
    },
    dispose() {
      contacts.dispose();
      bolts.dispose();
      precipitation.dispose();
    },
    toggle() {
      if ($('comparison').hidden) show(!enabled);
      else show(true, !enhanced);
    },
    start() {
      field.place(track.start);
      show(true);
    },
    // In stormy weather over open sea: a new pass ahead each time the last one has dissolved.
    follow(on, p, vel) {
      if (on && (!enabled || field.time < lastTime)) {
        const ahead = track.duration / 2;
        anchor.x = p.x + vel.x * ahead;
        anchor.z = p.z + vel.z * ahead;
        bolts.forget();
        if (!enabled) field.place(0);
      }
      if (on !== enabled) show(on);
      lastTime = field.time;
    },
    strike: (point) => bolts.strike(strikePoint(point, {x: 0, z: 0}, ground)),
    leave() {
      if (enabled) show(false);
    },
    update(dt, p, weather, hud) {
      field.advance(sliding ? 0 : dt, enabled);
      clock.value = field.time;
      field.sample(p, local);
      const active = enabled && enhanced;
      effects.value.set(
        active ? 1 : 0,
        active && $('contacts').checked ? 1 : 0,
        active && $('wet').checked ? 1 : 0,
        active && $('livingWind').checked ? weather.scales.wind : 0,
      );
      // Never write the local sample into the preset. The base weather adapter
      // remembers wet air for 90 s, even after pausing or switching to Before.
      local.wet = effects.value.z ? moisture(field.cell, field.time, p.x, p.z) : 0;
      local.showerRain = local.rain * (1 - weather.snow);
      // Over open sea one can climb out of the weather.
      const under = place.open ? 1 - MathUtils.smoothstep(p.y, ...DRY) : 1;
      local.rain = Math.max(weather.rain * under, local.showerRain);
      local.snow = weather.snow * under;
      local.gust = effects.value.w
        ? track.gust *
          windFront(field.cell, p.x, p.z, field.time, effects.value.w) *
          (1 - MathUtils.smoothstep(p.y, place.cloudBase, place.cloudBase + 270))
        : local.gust * weather.scales.wind;
      local.wind = weather.wind + local.gust;
      local.windHeading = weather.windHeading;
      if ((dirty || hud) && !$('comparison').hidden) {
        refresh();
        dirty = false;
      }
    },
  };
}
