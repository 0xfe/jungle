# Application defaults

Edit **[`src/config.ts`](../src/config.ts)**, run `npm run build`, then refresh or upload the rebuilt `dist/`. It is the application's configuration entry point; it runs in Node as well as the browser. Every setting has a comment describing its meaning and units. Basic validation catches invalid zoom/radius ranges and nonpositive timing/voice limits during a build.

| Group | What to change |
| --- | --- |
| `weather` | Manual and automatic fades, episode length, drying time and rain contact timing per 2 × 2 tile cell. See [weather timing](WEATHER.md). |
| `startup` | Randomize seed on browser load, deterministic fallback seed, preset, weather, pause/reduced-motion handling, quiet visits, initial menu visibility and regrowth seed increment |
| `camera` | Initial/min/max zoom, zoom steps, automatic travel, yaw and elevation ranges, idle resume delay, direct visit radius, keyboard speeds, easing and grid overlay |
| `world.settings` / `limits` | Landscape/animal slider defaults and maximum values |
| `world.opening` | Scouting radius and candidate limit, density fractions and transition radii |
| `world.rivers` | Pond spacing, channel half-width and downstream speed; water zero disables the network |
| `world.regions` | Recurring regional wavelength, open-canopy fraction, wet-region water depth, bird rest scales and wetland insects |
| `world.birds` | Canopy crossing chance, search radius, territory margin, toucan landing and minimum perch rest in seconds |
| `world.deer` | Chance of investigating a bank and maximum depth at the forehoof. See [animal contacts](CONTACTS.md). |
| `audio.contacts` | Wildlife contact gains, ranges as fractions of the listening radius and the audible fraction of dry steps |
| `world.population` | Candidate probability for each species, plus inland elephant retention |
| `world.cache` / `maxActiveChunks` | Byte/count/distance budgets and active viewport cap |
| `atlas` | Preferred and maximum sprite sheet dimensions in pixels. See [packing and memory](PERFORMANCE.md#atlas-budget). |
| `rendering` | Live 3D or sprite renderer, initial elevation, shadow resolution, frame pixel budget, pixel-ratio caps and Canvas tint limits |
| `interface` | Menu idle timeout, slider debounce and statistics update/sample intervals |
| `audio` | Desktop/mobile initial enabled states, mix levels, proximity, polyphony, call timing/pitch ranges, fades, PCM rate/seed and individual sounds |

A URL seed/position override still takes precedence, and `?renderer=canvas` can force Canvas. Sliders and keyboard controls override defaults for the current page only. Resetting world settings restores `CONFIG.world.settings`. Home restores the requested coordinates and zoom, or the chosen opening and default zoom. Reduced motion keeps automatic travel off on Home. `camera.driftResumeSeconds` defaults to 3: navigation delays drift without overriding P or Pause. Pinch zoom shares the same zoom bounds as buttons and the wheel. The config is build-time source, not a live settings store.

The [opening search](JOURNEY.md) checks at most `(2 × searchRadius)²` chunks and inspects `searchLimit` plant layouts. The defaults are 3 and 3. Either can be zero to use the original landmark. `camera.driftSpeed` averages 10 CSS pixels per second. `driftYaw` and `driftElevation` are in degrees and `driftPeriod` is the primary sweep in seconds.

`startup.quietVisit` defaults to false. `?quiet=1` requests a quiet visit from the first frame. `?quiet=0` explicitly disables it. **Q** changes the preference for this page. A requested spacecraft or volcano is visible until Home, another visit or travel beyond `camera.visitRadius` (8 tiles). The simulation, generation sliders and local sanctuary music are unchanged.

`audio.flock.gullRestSeconds` sets the minimum interval across all shoreline callers sharing the gull sound. The mixer draws a pause between that value and twice that value. Zero disables this additional rest.

The loaded scene waits for the centered Play button before motion or audio begins. Play explicitly resumes animation even when startup pause or reduced motion selected an initially paused scene; reduced motion still disables initial camera drift and CSS animations. Audio defaults to enabled on desktop and mobile, and starts from this gesture.

## Startup seeds

Browser loads choose a fresh unsigned 32-bit seed using Web Crypto by default. A valid integer `?seed=` overrides this choice (including `0`); empty, fractional or invalid values use the configured startup policy. Explicit integers retain unsigned 32-bit normalization. Set `startup.randomizeSeed` to `false` to use `startup.seed` on ordinary loads. Headless world constructors retain that deterministic default regardless of the browser policy. Entropy is selected once before world creation; terrain, animals, regrowth and checkpoints still use seeded randomness. Refresh does not save or reuse the previous random seed.

## Every sound can be tuned

Each entry in `CONFIG.audio.sounds` has the same documented controls:

| Field | Effect |
| --- | --- |
| `enabled` | Omit this sound from the browser's buffer bank and playback |
| `gain` | Linear volume multiplier; 0 silences it, 1 preserves its authored level |
| `speed` | Playback multiplier; affects pitch and duration together |
| `duration` | Synthesized seconds; beds must exceed the half-second crossfade |
| `pitch` | Tone/brightness multiplier without changing length |
| `rhythm` | Speed of pulses, trills, modulation or gusts |
| `texture` | Strength of noise/rasp; tonal-only sounds ignore this |
| `intervalScale` | Spacing multiplier for calls/steps; >1 makes them less frequent; beds ignore this |

The synthetic bank contains leaves, water, rain, insects, footsteps, whistles (`bird`), trills, warbles, woodpecker taps, chatter and gull calls. **The low wobbling `warble` is disabled by default.** Toucans now use the clear whistle, and the distant chorus filters out disabled sounds. The remaining voices keep their existing levels.

For example, lower `audio.sounds.trill.gain` to `.6` for quieter trills, increase `woodpecker.intervalScale` to `2` for less frequent drumming, or set any voice's `enabled` to `false`. Change `rhythm` to alter articulation without shortening the entire clip; use `speed` when both pitch and duration should change.

`npm run audio:preview` exports tuned individual WAVs, including disabled voices for auditioning, and a `forest-chorus.wav` mix using the enabled bank and configured levels. Individual files represent synthesis before playback gain/speed; the chorus applies those controls. It also exports the retained elephant recording and includes nearby elephant calls in the mix. Recorded sounds use enabled/gain/speed/intervalScale; synthesis-only fields do not alter recorded PCM. These files live under ignored `artifacts/audio/` and can be regenerated.

## Library boundaries and limits

Reusable audio and rendering libraries accept options injected by the application. They retain standalone defaults for other consumers and never import the jungle config. `src/jungle/` uses config directly for application-specific generation. The preview script uses the same audio config as the browser.

The fixed 60 Hz simulation, tile projection, atlas layout, codec IDs, model geometry and detailed species state machines remain implementation contracts rather than independent knobs. Changing those requires coordinated code/art/tests. Increasing visible density, zoom-out range, PCM durations/sample rate or cache sizes can raise CPU/memory costs; run the tests and benchmark after substantial adjustments. The shared atlas can use up to 256 MiB of decoded RGBA pixels.

World checkpoints store slider values, but not a copy of this entire source configuration. Use the same generation configuration when restoring checkpoints; changing opening/population rules requires discarding older checkpoints or explicitly versioning/migrating them. Nothing automatically persists across browser reloads.

`world.patches` controls canopy fullness, clearing wavelength (`clearingScale`, tiles), maximum local thinning (`clearingAmount`, 0–1), continuous rooted wind (`sway`, shear amplitude; `windPeriod`, seconds), and three leaf-tint palettes. `audio.mobileEnabled` defaults to true and is only a startup choice; explicit mute/unmute remains authoritative. Arrangement planning follows density/opening and river geometry settings, with temporary bounded terrain probes. Changing generator controls requires a new world, as before. See [landscape groups](LANDSCAPE-PATCHES.md).

`population.canopyBirdBoost` increases colorful flocks in dense cover; `blackBear` and `bearFamilyChance` tune solitary versus mother–cub candidates. Species placement uses independent seeded streams. See [regional variety](REGIONAL-VARIETY.md).


Landscape motion uses `world.patches.groundSway` for low foliage, `flowerSwayPixels` and `flowerWindPeriod` for a separate, restrained flower-bed breeze, `sway` for trees, and `rustleCoverage`/`rustlePixels` for optional crown detail. `rendering.animationBudget` averages CPU submission cost with `responseSeconds`, fades crown detail toward `minimum` above `targetMs`, and restores it below 70% of that target. It never changes simulation speed, populations or broad wind. Rendering follows browser animation callbacks rather than a fixed FPS cap; the fixed 60 Hz clock belongs to simulation. See [landscape motion](LANDSCAPE-PATCHES.md).

Current sound, input, bears/zebras, giraffe proportions, elephant sampling, shared landscape accents and schema 18/14 are documented in [wildlife refinements](WILDLIFE-REFINEMENTS.md).

`world.patches.accentRustlePeriod` controls the local leaf/petal animation cycle while broad sway keeps running. `world.birds.crossingChance`, `crossingRange` and `territoryMargin` tune occasional perch-to-perch flights across water. Vulture and seagull frequency remain under `world.population`; these generator changes require a fresh world. See [wildlife refinements](WILDLIFE-REFINEMENTS.md#gentle-rustling-and-river-crossings).

`interface.menuIdleSeconds` defaults to 3. Toolbar interaction restarts this delay; open Settings/Help panels and held controls suspend it. Closing a panel starts a full delay. Enter toggles controls, a single touch tap toggles them, and a double tap leaves them visible. The toolbar fades in/out in 160 ms; reduced-motion preferences remove this transition. The startup loading canopy is independent of menu visibility and remains until the first rendered frame.

`CONFIG.world.volcanoes` controls eligible-cell spacing (tiles), acceptance fraction, outer-belt whole-group animal boost, contact threshold, burn duration and minimum replacement delay (seconds). Spacing/frequency alter the generator and require a new world; shader/material geometry, type 63, and codec layouts remain invariants. See [volcanoes](VOLCANOES.md).

`CONFIG.world.spacecraft` controls the rare per-chunk candidate frequency and initial-arrival, repeat-visit and investigation time ranges (active seconds). Terrain/clearance still decide admission. Rebuild after changes; frequency changes need a new world and generator version. See [spacecraft](SPACECRAFT.md) for the live airlock and the retained fallback sprites.

Volcanic presentation also exposes `lavaFlowSpeed` (river travel cycles/second, 0.1), `lavaParticles` (64 ground pixel trails) and `lavaSmoke` (8 wisps per ground/slope surface). The shorter source-registered slope trails cycle 5–8 times faster than the river. These affect presentation only; they do not alter contact geometry or checkpoint layouts.

Volcanic encounters use `encounterMinSeconds` / `encounterMaxSeconds` (10 / 20) for per-site nomination opportunities, `approachSeconds` (16) to bound the walking trip, and `encounterContactSeconds` (0.1) for a nominee's ignition delay after touching hot lava. Ordinary wildlife keeps avoidance, with a 0.12-second `contactSeconds` threshold on hot contact. `burnSeconds` (6.5) sets the duration of charring and disintegration. `cooldownSeconds` (18) sets the minimum rest after a burn before a new nomination. Cadence depends on available walkers and valid routes; replacements still require off-screen ground.

Spacecraft audio uses `audio.sounds.hover` (flight-only soft propulsion loop) and `audio.sounds.alien` (exploration chatter). Both use the wildlife slider and the existing `SoundTuning` controls. Hover ignores `intervalScale` because it loops; alien uses it for per-explorer phrase spacing. These presentation-only settings do not change encounter codecs or behavior RNG.

## Zen sanctuaries

See [zen sanctuaries and the hidden artifact editor](ZEN.md) for original tree provenance, baked directional inhabitants, localized music, H/five-tap controls, bounded ownership and validation. Current world/agent schemas are **25/20**.

Tigers (75), hippos (76), bison (77), registered monk stair transitions and the retained CC0 tiger recording are documented in [megafauna](MEGAFAUNA.md). Current world/agent schemas are **26/21**.
