# Weather and contact timing

[Issue #5](https://github.com/0xfe/jungle/issues/5) has the matched M3 and M4 films and stills. The same weather field drives ordinary exploration and the study. The scripted shower runs only on request.

## Automatic weather

Ordinary visits start in daylight. **T** selects the next manual setting and holds it. **Shift+T** returns gradually to daylight and restarts automatic weather. Both use the simulation clock, so pausing or hiding the tab preserves the current light and rain.

Each 210-second interval includes daylight and either a shower or a sunset, moonlit night and dawn. The seed chooses which comes first. The two alternate, with a new start time and duration each interval. Rain arrives and clears over 12 seconds. Wet leaves take 30 seconds to dry from the start of recovery. The transition between daylight and twilight takes 24 seconds each way. Entering or leaving moonlight takes a further 12 seconds. Fireflies blink on separate clocks.

To compare changes at one place, open [seed 2718](http://localhost:5174/?seed=2718), press Play and use **P** to hold the camera. Dusk begins around 62 seconds, moonlight around 86 and dawn around 125. The shower starts around 276 seconds and begins clearing around 338. Look for wet foliage after the rain ends at 349 seconds. [Seed 0](http://localhost:5174/?seed=0) starts with a shower around 69 seconds instead.

## Try the shower

Run `npm run dev` and open [the bend](http://localhost:5174/?study=shower&seed=2718&x=-99.73&y=81.34). Press Play. The camera starts stationary. Space pauses the scene and **T** takes over from the scheduled shower, cycling through sun, rain, dusk and night. Reload to replay. The initial reduced-motion preference and sound controls still apply.

| Simulation time | What to watch and listen for |
| --- | --- |
| 0–6 s | A bright stream opening. The end of a gust reaches the right bank. |
| 6–8 s | Sun breaks fade. Leaves take the weight of the rain. |
| 8–14 s | Open rain, scattered leaf taps, soil hits and small water rings. |
| 14–16 s | The shower eases. The far bank stays misty. |
| 16–21 s | The crowns turn from left to right. Shade and rustle follow. Vine tips trail and settle. |
| 19.949 s | A heavy drop reaches the stream beneath the overhang. Follow the ring downstream. |
| 21–32 s | The bank dries. Occasional releases from wet foliage outlast open rain. |

At 12 fps the delayed contact `-4:2:0/release/16` first appears on **frame 240** (zero-based), 20.000 s. The planner starts the mono recording on that tick. Its first sample above 1% of peak is at 20.009 s, about 60 ms after physical contact. The 10 Hz planner quantizes sound to the next update.

## Design

- `weather.ts` samples signed coordinates, seed, altitude and simulation time. Crown height comes from the same trunk index used for perches. Upper leaves see the gust first. Shelter delays and damps it. The camera, audio switch and adaptive detail never advance the weather clock.
- Headless worlds start with settled weather. `world.climate.automate(world.seed, world.time)` starts an automatic run. A query reconstructs one interval from the seed and elapsed time. It needs no update loop or list of future changes. The latest interval is cached for repeated samples.
- `world.climate.select(mode, world.time)` starts from the current levels, including during an interrupted fade. Direct assignment to `world.weather` sets a settled state for stills. World checkpoint 33 also stores interrupted night fades. Version 32 retains up to 16 commands, including the seed and start time for each automatic run. Versions 30–31 retain manual and review history. Version 29 loads settled weather.
- `impacts.ts` reconstructs contacts in signed 2 × 2 tile cells. Each has an ID, time, position, height, kind and material. A weak per-world cache keeps at most seven half-second buckets, two candidates per cell and four cells per active chunk. The absolute cap is 8,064 cached contacts at 144 chunks. Study boughs add a few transient records per active river. A membership or weather change invalidates the cache.
- `weather-scene.ts` samples two seconds back for fading rings and one second ahead for falling drops. Leaf interception uses a smooth crown envelope. The overhang has a registered tip. Each ring follows the nearest channel tangent and checks its arc samples against the signed shoreline field.
- `jungleSound` pans rustle by the energy of the moving crowns and low plants. The rain bed covers distant contacts. Nearby accents use a deterministic subset with priority for heavy drips. The planner consumes overlapping 250 ms windows once, discards missed intervals on discontinuities and shares the four-event and twelve-voice budgets with wildlife. The three additional 85 ms mono buffers use 24,480 bytes at 24 kHz.
- Under sustained CPU load, the existing animation budget eases toward 30% detail. It thins fine rain, small ripple marks and optional crown flutter. Broad wind, registered drops, heavy rings, impact timing and sound stay intact.

## Reproduce the checks

```sh
npm run test:focus -- weather
npm run test:watch -- weather
npm run assets
npm run weather:preview -- --quick
npm run weather:preview
```

The focused tests run without an atlas. The quick preview samples every simulation tick, writes stills, stereo WAV and event logs to `artifacts/weather/` and skips video encoding. The full preview writes a 30-second H.264/AAC clip and needs FFmpeg on PATH or in `FFMPEG`. For the comparison, copy `scripts/weather-preview.ts` to M3 (`4d6bbc5`) and run it with `tsx` and `--before` using the same assets. M3 switches directly to rain at 6 s and sun at 14 s. The two capture cadences produced identical PCM and matched stills within each revision.

## Measurements

The reference run uses seed 2718, 800 × 450 at 140%, pixel ratio 1, Node 26 on macOS arm64. The quick preview times 240 frames during peak rain (9–13 s), including simulation, composition, vertex encoding and each sixth tick's sound planning. It excludes rasterization, mixing and encoding the film.

| Revision | Median CPU | p95 | Worst | Peak quads |
| --- | ---: | ---: | ---: | ---: |
| M3 | 2.28 ms | 4.18 ms | 5.93 ms | 2,586 |
| M4 | 2.87 ms | 4.84 ms | 8.89 ms | 2,649 |

- Across 30 seconds the active region saw 898 distinct elapsed contacts. At most 379 records occupied the seven buckets. The visible-time window held at most 331 contacts across 16 active chunks. The listener received at most three accents in one window. All 34 eligible contacts played once.
- In Safari, a 610 × 310 side-by-side run compared WebGL and Canvas at rest, across 56 travel frames and during the release. Each renderer reproduced its own start frame exactly on return. The largest frame-average absolute RGB difference was 0.92/255. The live WebGL study showed 60 fps and 8 ms p95 CPU time in manual rain.
- Stress case at the flowering bank (−48.29, 31.39), 960 × 540, 65%, steady rain, 60 warmup and 240 timed frames. Full detail measured 17.55 ms median, 20.03 ms p95 and 167.56 ms worst. Minimum detail measured 16.08 / 19.16 / 155.48 ms. A repeat with Node GC observation found 132–141 ms garbage collections overlapping the slowest frames. This dense view still exceeds the 60 fps budget. Peak cached contacts were 845 across 36 chunks at either detail level.
