# Wildlife at the water’s edge

[Issue #6](https://github.com/0xfe/jungle/issues/6) has the M4 and M5 films and frame strips. Run `npm run dev`, open a camera below and press Play. The links use seed 2718 and 200% zoom. Set `zoom=1` for normal size. The wildlife study starts with travel off. It does not place animals, schedule movements or change the sound mix.

| Camera | Contact after Play | What to follow |
| --- | ---: | --- |
| [Flowering fork](http://localhost:5174/?study=wildlife&seed=2718&x=53.878&y=-97.831&zoom=2) | 6.733 s | A toucan flies right, brakes and settles on a green fork. This stand was pink in M5. |
| [Grove](http://localhost:5174/?study=wildlife&seed=2718&x=-69.372&y=-59.34&zoom=2) | 9.217 s | A second bird approaches from the right. Watch the twig rebound under its feet. |
| [Open shore](http://localhost:5174/?study=wildlife&seed=2718&x=-104.774&y=-112.441&zoom=2) | 8.859 s | The lead deer plants a forehoof, pauses and backs up. A fawn stays on shore. |
| [Behind leaves](http://localhost:5174/?study=wildlife&seed=2718&x=-58.667&y=-18.318&zoom=2) | 10.332 s | Look for the ring under the foliage as the deer steps toward the stream. |

The open shore camera changed after [body clearance](COLLISIONS.md) kept a fawn in the former approach path. The published M5 film and measurements below refer to the original shore.

The camera holds while the world updates. **P** starts travel, **0** returns to the camera, and reload repeats the encounter. The exact timing assumes default settings and uninterrupted simulation.

## Behavior and limits

| Animal | Usual activity | Occasional encounter | Limits of the current rig |
| --- | --- | --- | --- |
| Toucan | Perch with the flock, fly in bursts and glide between real trees | Brake over a free ledge, fold the wings, wait, then sometimes preen or feed | Both feet share a support. The toes do not curl independently and flight does not test every painted branch. |
| Deer | Graze, walk as a family, watch for danger and wait for lagging young | A calm leader tests the shallows, shifts weight and reverses along the approach | Baked legs cannot individually adjust to steep terrain. The animal never swims. |

- A toucan checks the tree's location, height, water and nearby occupants before committing. A missing ledge prompts another attempt. The fork stays with the tree. Contact time drives a damped dip shared with the bird. A short rustle can accompany touchdown. Calling still follows the [flock rules](IMMERSION.md).
- An adult can try a bank when the family is close. The route checks the body, hind legs and forefeet along a straight corridor inside the home chunk. The body and hind legs stay dry. Only a forehoof can touch the shallow band at depth 0.25. Unknown or deep water, a trunk or a blocked retreat rules out the trip. The deer can continue on land. Threats interrupt the visit.
- Walk distance sets the gait phase. The 24 poses and 16 headings share the original rig. At both tested sizes the planted forehoof stays within 0.1 logical pixel of its geometric target across all headings, before raster rounding. During the hold the root and pose stay fixed. A wet plant breaks reflected light and sends a clipped ring along the local current. A soft splash replaces the dry step.
- These are artistic choices for two animals. See the [animal quality standard](ANIMAL-QUALITY.md) for broader anatomy, social and habitat requirements. Other species keep their existing behavior.

## Contact and playback budgets

Each deer or toucan retains at most 16 events. Insertion discards contacts older than 1.25 seconds. The record uses 5 bytes plus 25 per event, at most 405 bytes. The agent ID and saved sequence reconstruct the event IDs. Separate observations can read the same position, material and simulation time without consuming the event. [Checkpoint versions](STREAMING.md) support earlier agents with an empty history.

The spatial planner checks the last 250 ms at 10 Hz. It skips already consumed contacts, stale intervals and missed events after a jump. Landing and splash take priority over dry steps and rain taps. The mixer still limits starts to four per update and twelve concurrent voices. The three lazy mono buffers total 51,840 bytes at 24 kHz. The default mix admits 32% of nearby dry steps before range and voice limits.

## Reproduce the comparison

```sh
npm run test:focus -- contacts
npm run assets
npm run contacts:preview -- --quick
npm run contacts:preview
```

The 15 focused checks run without atlas preparation. The quick preview writes four strips, a stereo WAV, starting poses and timing data under `artifacts/contacts/`. The full preview adds an MP4 and needs FFmpeg on PATH or in `FFMPEG`. To capture M4, copy the preview script and the four `*-approach.json` files to the same paths in revision `9d74153`, prepare its assets and run `npx tsx scripts/contact-preview.ts --before`. The older simulation receives the same approaching subject's pose, speed and destination. Surrounding animals follow their own revision's behavior.

Each 24-second film shows the four cameras in table order, six seconds each at 20 fps. The five strip samples are 25 simulation ticks before contact, the first contact tick, then 7, 29 and 93 ticks later at 60 Hz. Each of the four subjects has one matching sound. Playback starts at 1.7, 7.7, 13.7 and 19.7 seconds, within 84 ms of contact. Other animals can be heard too.

## Measurements

CPU time includes simulation, composition and vertex encoding, plus sound planning every sixth tick. It excludes rasterization, GPU submission and film encoding. Each run sampled 240 frames around contact at 512 × 288 and 200% zoom on macOS arm64. Peak new quads count visible twigs, splash marks and ripple arcs together.

| Camera | Median | p95 | Worst | Peak new quads |
| --- | ---: | ---: | ---: | ---: |
| Flowering fork | 1.38 ms | 2.86 ms | 3.51 ms | 16 |
| Grove | 1.86 ms | 5.30 ms | 76.59 ms | 23 |
| Open shore | 1.66 ms | 3.64 ms | 4.27 ms | 56 |
| Behind leaves | 1.26 ms | 3.12 ms | 4.17 ms | 50 |

- Chrome compared 24 WebGL and Canvas pairs across 65%, 100%, 200%, panning and a 390 × 720 portrait viewport. Each renderer reproduced its own four frames exactly on return. The largest frame-average absolute RGB difference was 0.66/255. Portrait dimensions were simulated.
- The rebuilt 4096 × 2780 atlas is unchanged at 43.44 MiB RGBA. A visible fork costs at most five ordered quads.
- The larger 1440 × 900 benchmark ran alongside the full test suite. Wide rain reached 24,904 quads and 39.46 ms p95 for composition alone. The bison view reached 53.70 ms p95. Both exceed a 60 fps frame budget. These measurements include contention and are unsuitable for comparing hardware.
