# Flyby

[Play it here](https://abstractocclusion-gif.github.io/Flyby-project/), published on every push to `main`.

Free flight and a coast drive over Collioure, in Three.js. This project holds everything Flyby needs. It does not use the
ThreeJSCustomLibraries repository.

```
npm install
npm run dev     # opens Flyby in the browser
npm test
npm run build   # writes dist/Flyby.html, one file that runs offline
npm run site    # builds the web page in dist/
```

| Folder | What it holds |
| --- | --- |
| `bench/demo-flyby/` | The game and its Collioure data. [Data sources and credits](bench/demo-flyby/assets/COLLIOURE.md) |
| `src/`, other `bench/` folders | The library files Flyby uses, copied from ThreeJSCustomLibraries at `ff307f3`, at the same paths. The walk's files (`src/character`, `bench/kit/traversal-movement.js`, `bench/demo-traversal/camera.js`, `bench/character/character.js`, `assets/character`) are from `1f0686c`. `character.js` differs from the library's: it also takes a rig of the host's own |
| `assets/` | The shared textures and models Flyby uses |
| `scripts/` | The offline build, and the scripts that made the Collioure data |
| `private-assets/` | Local models, never committed. [Which files](private-assets/README.md) |

Library fixes no longer arrive by themselves. As the paths match, a changed library file can be copied straight over.

## Guide

Press Fly and use the stick or arrow keys. Start on or just outside the stick and slide past the rim to keep steering. Drag the sky with another finger to orbit. Tap the four corners next to the camera to enter or exit fullscreen in supported browsers. The 120 Hz flight model supports rolls, loops, stalls and recovery. The Cessna can touch down, roll out and take off again. A hard impact can break the aircraft apart.

* **Settings → Drive Collioure** starts the Kenney SUV on the bridge. Follow the signed 9.3 km route through Port-Vendres to the northern approach to Banyuls. Use the radar button for the map. Steer with the left pad and hold Go on the right, or use the arrow keys. Slide down a pedal for less pressure. Hold Brake at rest to reverse. Tap AUTO to shift manually. Recover puts you back on the road and Fly returns to the aircraft. See the [Drive guide](bench/demo-flyby/assets/COLLIOURE.md#d05--living-vehicle) for controls, route limits and test commands.
* **Settings → Walk Collioure** puts you on foot at the harbour. Move with the left stick and push it far to run, or use WASD and Shift. Jump with the button or Space. Drag the view with another finger. Harbour, Houses, Coast and Hill road move you to another start. Recover (R) returns to the last one and Fly (F) to the aircraft. Buildings, mapped walls, bridges and the harbour landmarks stop you, and bridges carry you. The sea slows you from the ankles up and puts you back on the shore once it is deeper than 1.3 m. Trees and lamps do not stop you. The walker is the library's Mixamo bot, or Cool Man in private builds.
* **Settings → Collioure glow** or **Port-Vendres glow** pauses the camera at 22:00 with 84% cloud cover. Tap Glow off to compare the same view, then Glow on and Watch to see the clouds pass over the lights. Adjust City glow on clouds under Weather → Light. Tap Fly to return to the aircraft.
* **Settings → Street lamps** takes you down to road level. Try Sea cliffs for a daylight pass along the rocks. The offline scenery combines IGN survey data with inferred lamp locations, procedural rocks and boat routes. See the [survey and rendering notes](bench/demo-flyby/assets/COLLIOURE.md).
* **Weather → Time** controls the UTC sky, star brightness, Milky Way and constellation guides. Try Orion at night for a clear view over the bay.
* **Settings → Aircraft** offers the Cessna, Rustborn, S9 drone, UFO and F-14, as does the start screen of each place. Private builds also offer the helicopter. Try the stick, rudder and throttle on the Cessna before starting. The camera button cycles through cockpit, tail, wing, nose, fly-by and chase. The cockpit instruments are part of the model. Read the HUD for live data.
* **Settings → Two joysticks** gives fixed-wing aircraft pitch and roll on the left, yaw and throttle on the right. With a vertical aircraft, use the left stick for movement and the right for yaw and lift. Release lift to return to 50%. Turn off Two joysticks for the single stick and slider.
* **Settings → Landing practice** offers Runway 36 for fixed-wing takeoff. With a vertical aircraft installed, try Rooftop 01, 02 or 03. Ease down or tap Land. Once parked, use Lift off.
* **Weather → Harbour shower · Rooftop 01** starts a simulated 64-second pass. Pause and compare Before (W01) with After (W05) at the same instant using B or the two buttons. Try Façade, Roofs, Pad or Bay, then Watch to let the weather play while the aircraft holds still. Fly returns to flight. With the helicopter, tap Land, then Stop engine for a quieter view. Start engine spins up in place. Lift off can also restart the rotor and waits for full speed.
* **Harbour weather · W05** enables the same track during free flight. The map shows its footprint. The selected weather preset sets background conditions. The moving shower adds cloud, rain, shadow, sound and gusts. Turn off Harbour weather to return to the background alone. Living Architecture still controls building details separately.
* **Lightning flashes** controls the strikes. The harbour track respects reduced motion and includes flashes at 15, 23, 32 and 40 seconds. Pause and tap the slider centre for the third strike. Thunder waits for sound travel during playback. Moving the slider cancels pending thunder.
* **Rain impacts and drips** adds splashes at nearby ground and roof contacts, drainage from building details and rings on the bay. **Wet surfaces and puddles** estimates wetness from the storm path and uses approximate sky and pad lighting reflections. Try Pad at 29 and 50 seconds to see accelerated drying. **Living wind** couples the front to foliage and Auto seas. Fixed sea states and manual heights retain their settings. The existing gust control governs aircraft response.
* **Settings → Cessna · Approaches** offers wing strike, nose dive, water impact and touchdown. Try slow motion, orbit the wreck and tap Retry. The optional volumetric fireball runs briefly on supported devices.
* **Settings → Cockpit · Rain** selects the Cessna, moves inside, selects Rain and enables Rain on glass. Drag the windshield to look around and release to centre the view. Use Weather → Storm for a stronger front. Small impacts depend on the angle between the camera and the incoming rain. The windscreen collects beads in aircraft space. Wind, speed and bank affect runoff. Turn Rain on glass off to leave only the airborne precipitation.
* **Settings → Côte Vermeille** jumps to Collioure, Cap Béar or the Albères. Choose Old town to fly between the château and bell tower, Treetops for a hillside pass or Surf to follow the breakers. Climb after the low passes. Buildings have contact geometry. Trees and small architectural details are visual scenery. Green on the radar marks land. The wind generates lift and sink over ridges. A three-second look-ahead warns of rising ground. See [regional terrain notes](bench/demo-flyby/assets/COLLIOURE.md).
* **Weather → Ocean** switches sea states and provides a 32 m sea skim. Auto follows weather wind. Hs is the combined significant wave height in metres. At the default wind scale, Clear has a 1.5 m/s breeze with gentle swell and fine ripples (Hs about 0.7 m). Storm has 20 m/s winds. Select Calm for a glassy surface. Expand Wave heights & tiling for independent wind sea and swell heights. Choosing a weather preset or changing the wind restores Auto. During flight the swell responds more slowly than the wind waves. Whitecaps also controls the shore foam.
* **Weather → Fog** starts in E · Climate. Choose Watch dawn to hold the aircraft and follow 05:00–09:00 in 36 simulation seconds. Tap Hold to keep the current hour. The humidity slider sets relative humidity at the weather preset's reference temperature. The temperature offset warms or cools the air at the same water content. Follow weather restores the defaults. The demo estimates moisture from the weather blend, searches for sheltered terrain and uses the morning horizon to delay local heating. This is a visual approximation. No live observations are required.
* **D · Zones** keeps the three authored banks from Flight 15D. Toggle Upper valley, Lower valley and Sea inlet to isolate the terrain-connected banks. Try Valley view at sunrise, or enable Sea inlet and choose Fly through the mist for a guided descent to 32 m and a climb back out. Tap Mist to compare with the original haze.
* **Fog → Performance lab** compares Off, the stock bank (A), an analytic layer (B), cached banks (C) volumetric zones (D) and procedural climate (E) from one held view. The optional scenery edge filter for C, D and E is suspended during this test.
* **Weather → FX** adjusts tone mapping, exposure, contrast, saturation, vignette, bloom, night glow and god rays on the scenery. Original restores Flight 13.1. Compare previews Original until you return to your edit or leave the panel. Save look stores one custom look locally where available. Load look recalls it. The aircraft and near weather are drawn separately. The Night look changes the grade only. Select midnight under Time to see warm window glow.
* **Weather → Time** selects an hour in 3-minute steps or jumps to sunrise, daylight, sunset or midnight. Selecting a time holds it. Auto time runs a full day in 12 minutes by default. Choose a duration or enter seconds. Auto weather works independently. Both switches start off, run during preview and flight, and freeze on pause.
* **Light** adjusts volumetric shafts. The sun and moon follow the weather clock. Cloud lighting and ocean shadows blend cached overhead, afternoon and sunset samples as the sun moves.
* **Settings** defaults to Auto and 30 FPS pacing. P90 shows the 90th percentile of recent frame intervals. Switch pacing off to measure headroom. Eco and Fine lock quality.
* **Settings → Sound mixer** adjusts master, music, engine, wind, weather and ocean. Press Fly to start the sound. Pausing, turning off Flight audio or hiding the tab pauses the song. The engine follows RPM, the slipstream follows airspeed and gusts, and low passes bring out the sea. Lightning strikes have distance-delayed thunder. See [music and recording credits](bench/demo-flyby/assets/audio/README.md).

The demo uses a reduced Gerstner spectrum with JONSWAP energy weights, variance-preserving tile blending on one band and four wind-driven slope scales. It does not require WebGPU. The optional weather layers and volumetric captureAir hooks let the final colour pass combine the scene, clouds and air. Near precipitation and a single instanced wet-glass draw follow the scenery composite.

`npm run build` embeds any optional local models in `private-assets/flyby/` named in [fleet.js](bench/demo-flyby/fleet.js). The optional private Opel GT requires a separately supplied model. See the [model credits and licence](bench/demo-flyby/assets/COLLIOURE.md#d04--opel-gt-private-test). Keep those builds private. The published page excludes the private models and loads flight assets when Flyby opens.

[Plane](https://sketchfab.com/3d-models/plane-cedc8a07370747f7b0d14400cdf2faf9) by [osmosikum](https://sketchfab.com/osmosikum) is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The Cessna option uses a WebP-compressed derivative with adapted scale, glazing, tail pivots, yoke and propeller. The 840–2700 RPM range is visual tuning. This is a generic high-wing aircraft without type-specific aerodynamics.

[Stylized Interbellum Rustborn Plane](https://sketchfab.com/3d-models/stylized-interbellum-rustborn-plane-18148ea4dfec4038bf5c263d996a94c5) by Alexander Verbruggen is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The demo adapts its materials, orientation and animation. This model retains its own licence.

[F-14 Tomcat Top Gun (Gear UP)](https://sketchfab.com/3d-models/f-14-tomcat-top-gun-gear-up-downloadable-9d2d0c87539046aa8c2198fcc47cdcf8) by [dwsd](https://sketchfab.com/dwsd), [Bob Lazar UFO](https://sketchfab.com/3d-models/bob-lazar-ufo-75f488cec00e4dc88b7d6bc5867cdaef) by [Batuhan13](https://sketchfab.com/Batuhan13) and [S9 drone](https://sketchfab.com/3d-models/s9-drone-4b547ed14efd460a8ac2155be7130097) by [blockv_lb](https://sketchfab.com/blockv_lb) are licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The files are unchanged. The demo adapts their scale, orientation, materials and moving parts, and adds landing gear to the F-14.

[WeedsJS](https://github.com/maxliebscher/WeedsJS) by Max Liebscher (MIT) supplies the living grass (`src/vegetation/weedsjs/`, with the changes its first lines name: nearest tiles first, tiles behind a rise left out, clumps) and the meadow plants, which `scripts/bake-flyby-meadow.mjs` bakes into one atlas. Compare it with the former grass under **Settings → Buildings and landscape → Living grass & flowers**.

[Tailfin](https://github.com/felixpy/tailfin) by Felix Yang (MIT) supplies the light inside the clouds (`bench/demo-flyby/cloud-light.js`) and the rule that tells which small cloud pixels belong together (`src/weather/three/cloud-flight.js`): by the logarithm of their distance, with sea and ground under the clouds counted as sky.

[AllWeatherJS](https://github.com/maxliebscher/AllWeatherJS) by Max Liebscher (MIT) supplies the tornado of Open Ocean (`src/weather/allweatherjs/`): its wind, its funnel and its ray march. `bench/demo-flyby/tornado.js` draws that march in the pass of the clouds.

The island of Open Ocean is invented. `scripts/bake-island.py` carves its valleys into the height map of the island demo of AbstractOcclusion's own [WebGpuWater](https://github.com/AbstractOcclusion-gif/unity6-webgpu-interactive-water).
