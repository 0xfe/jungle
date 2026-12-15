# Exploring the streamed forest

[Review clips and comparisons](https://github.com/0xfe/jungle/issues/7) · [Regional placement and sound](REGIONAL-VARIETY.md) · [Weather](WEATHER.md) · [Performance](PERFORMANCE.md)

Run `npm run dev`, open a seed below and press **Play**. These are ordinary worlds with default settings. Use **P** to stay at the opening while the simulation continues.

| Seed | Opening | What to look for |
| --- | --- | --- |
| [2718](http://localhost:5174/?seed=2718) | (9, −3) | A small pond framed by trunks, with an opening on the lower bank |
| [42](http://localhost:5174/?seed=42) | (6, −11) | A diagonal channel under a tall canopy |
| [71](http://localhost:5174/?seed=71) | (7, 2) | An open stretch of water, with reeds and a grassy near bank |
| [0](http://localhost:5174/?seed=0) | (−9, −6) | Dry woodland with a narrow opening among the trees |

Ordinary visits begin in motion with a silent camera preview. **Play** enables controls and unlocks audio. Fixed studies, paused defaults and reduced-motion preferences keep the opening still. After Play, **P** can start travel in these views.

The [travel curve](../src/jungle/three/travel.ts) moves to screen right at about eight CSS pixels per second. An 82-second sweep blends with a shorter turn. Elevation rises and falls at different intervals, with excursions bounded to 3.8° in pitch and 7° in yaw. The motion clock stops during manual navigation, pause and hidden tabs. The sprite fallback only translates.

## Controls

- **P** toggles automatic travel immediately. Starting travel also resumes automatic weather. Drag, pinch, wheel, orbit, arrow keys and WASD hold travel for three seconds. The camera then continues from the same angle. **Space** pauses time, weather, sound and drift. You can still look around.
- **Home** or **0** restores the initial camera, zoom and angle. A URL with both `x` and `y` skips the search. A single coordinate keeps the other axis of the seed landmark. **R** grows a new seed with a new Home. The wetland preset still seeks shallow water.
- **T** chooses a fixed setting. **Shift+T** resumes [automatic changes](WEATHER.md). The field guide shows the current mode next to the coordinates. The stream, shower and wildlife studies retain their own initial weather and stationary cameras.
- **Q**, Settings or [a quiet URL](http://localhost:5174/?seed=2718&quiet=1) suppress uninvited spacecraft and crew, animated eruptions, burning and the loud tiger and elephant recordings. Static mountains and lava remain visible. An existing call can finish. Animal behavior, terrain, weather and local sanctuary music stay intact.
- **V**, **U** and **Shift+U** reveal one requested volcano or spacecraft at a time. The exception ends on Home, on leaving the eight-tile radius or when the world changes. Even at a requested volcano, burning stays hidden. A called ship still needs a safe landing. **Shift+Z** visits the sanctuary.
- On touch screens tap the scene, then **?** for the same controls. Reduced motion starts with travel disabled. Play still starts the animals. Home keeps travel disabled under reduced motion.

## Choosing the opening and pace

The seeded generation origin stays fixed. The browser scores 36 nearby chunks, skips volcanic scars and potential landing sites, then checks up to three plant layouts. Nine positions per layout compete on side shelter, a clear projected center, water beside land and distance. Crown bounds approximate the art. A passing animal can cross the sightline. A dry or empty world never triggers a retry loop. Home reuses the result.

Across seeds 0–99, 85 selections had water one tile away at a cardinal probe. The first search took 12.56 ms. Median and p95 search times were 6.16 and 7.71 ms, excluding world construction. Scouting adds no entries to the chunk cache.

The pace comparison held seed 2718 and projection fixed at a narrow 390-pixel width. Compare frames at 0, 24, 45 and 75 seconds. The old 20 CSS px/s drift moved 480 pixels by the second frame, losing the pond. A stationary view and a full minute of stillness kept the whole opening but revealed little of the next stand. After a 24-second hold, 6, 8 and 10 CSS px/s moved 126, 168 and 210 pixels by 45 seconds before easing. **24 seconds then 8 CSS px/s** keeps the shore in view while the adjacent canopy comes into frame. The user can stop or resume at any time.

## Long review

```sh
npm run test:focus -- journey
npm run assets
npm run journey:preview
npm run journey:preview -- --review
npm run journey:preview -- --review --seed=42
```

The short run starts moving immediately to show 30 seconds of travel at the chosen speed in a 640 × 360 film at 15 fps. It needs FFmpeg on PATH or in `FFMPEG`. Allow about 400 MiB for temporary raw frames. The review runs skip encoding. They produce a stereo WAV, event and level logs, and 960 × 540 stills every 20 seconds in `artifacts/journey/`. The offline stereo mix omits the browser compressor.

Each review advances 72,000 simulation ticks at 60 Hz. The first ten minutes hold the opening. The next five travel left at 8 CSS px/s, then five return along the same path. The world and sound planner stay live across the turn. The review samples visuals and logs every 100 ms of audio planning. It runs faster than real time. It does not establish physical phone or speaker performance.

### Pond, seed 2718

- The first dusk starts at 61.6 s. Rain builds at 276 s and recedes from 337.1 s. The second dusk starts at 476.6 s. Birds crossing the pond were easier to pick out than movement in the dark crowns.
- The outward leg goes through a dense stretch into a clearing near (−4.89, 10.89). The return crosses both axes again, ending at the pond in rain. No straight chunk edge appeared in the sampled views. The dense middle stretch shows less variation than the banks.
- There were 62 planned bird phrases while still and 64 during travel. The longest interval free of bird clips was 19.61 s. No consecutive bird phrases used the same clip. Sharing trumpet rests across the herd cut 73 starts to 18 during the hold. The shortest pause between those trumpets grew from 0.1 to 20.5 s. The fixed recordings and alternating dusk and rain remain recognizable.
- The pond uses the diffuse water layer. Its largest target change was 0.032 in a 100 ms tick near 631.2 s, when a nearby water probe dropped out. Playback smooths that change over the existing 0.8 s time constant. No sanctuary or spacecraft loop started on the route.
- The chunk cache held 106,602 bytes while stationary and ended at 255,600 bytes with 60 resident chunks and no expirations. The longer benchmark also exercises eviction.

### Wooded river, seed 42

- The channel gives way to a still pond, meadow and bright flower stand near (−7.89, 2.89). Dusk overtakes the first pond crossing. A shower follows the turn. The return to the dark trees makes the canopy change especially clear. The sampled views showed no visible breaks along the bank.
- The first pass had 52 gull phrases among 71 bird starts while traveling. A single clip repeated as nearby birds took turns. A common rest brought this down to 13 gull calls at least 23.4 s apart. There were 64 bird phrases during the hold and 39 while traveling. Ten consecutive pairs still used the same clip. The longest interval without bird clips was 53.76 s.
- The largest change in summed stream gain during travel was 0.0035 per 100 ms update. No abrupt stream cutoff appeared in the log. The daytime insect bed changed faster at the edge of cover, with a maximum step of 0.061 before smoothing. A spacecraft hover briefly entered the mix around 927 s. Quiet visits suppress it. The cache ended at 242,388 bytes with no expirations.
- Both routes reproduced all 122 stills and the continuous background level logs exactly after the call changes. These observations use frames and measured audio levels. Physical listening remains open in [M2](https://github.com/0xfe/jungle/issues/3).

## Browser checks

Chrome at 960 × 540 with WebGL and emulated touch at 390 × 720 with Canvas covered Play, mute, pause, page freeze and resume, manual and automatic weather, Home, quiet visits, drift, landmarks and regrowth. Touch also covered reduced motion, tappable commands, dragging and two-finger zoom. In a live WebGL visit the opening stayed at (9, −3) through 23 s, reached (9.3, −3.3) at 30 s and returned on Home. Shift+U called a saucer there. At the wooded bank, the same shortcut reported no safe landing.

The [issue attachments](https://github.com/0xfe/jungle/issues/7) compare M5 and M6 in the headless renderer at both viewport sizes. In reading order the sheets show the new visit, the four tracker cameras, then the additional wet, dry and wooded openings. Each uses the same seed and a one-second sample. The four fixed cameras use 140% zoom. The openings use 100%.
