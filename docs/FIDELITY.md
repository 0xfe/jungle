# Wildlife and forest fidelity

[Follow-up tracker](https://github.com/0xfe/jungle/issues/8) · [Immersion plan](IMMERSION.md) · [Testing](TESTING.md)

## Review a change

```sh
npm run test:focus -- fidelity
npm run assets
npm run fidelity:preview
```

The first command runs without artwork. The preview uses the CPU renderer, seed 2718 and the actual packed regions. Open the PNGs in `artifacts/fidelity/`. To reproduce the reference, copy `scripts/fidelity-preview.ts` to an M6 checkout at `6a3171b` with its own prepared assets. Run `node --import tsx scripts/fidelity-preview.ts --before` there.

- **Details** shows a buck, hawk, elephant, hibiscus, pagoda and volcano at matched logical sizes. The white sheet uses nearest-neighbor atlas samples. It makes disconnected tips and lost markings easy to see.
- **Light** freezes one walk pose on two headings in sun, rain and dusk. The 4.3× inspection zoom exceeds the ordinary control range.
- **Pond, bend and trees** use the live simulator for 150 ticks each. The preview compares five complete RGBA frames per view with blank-frame culling enabled and disabled. It reports median geometry upload bytes and composition plus vertex encoding time after 30 warmup ticks. This excludes simulation, rasterization and browser scheduling.

## What changed

| Area | Change | What to inspect |
| --- | --- | --- |
| Wildlife | Native camera scale increases 20% across the wildlife rigs and resting poses. Sanctuary residents gain 25%. Inverse scale at packing keeps the foot at the same world root. | Follow the stance, the recovery stroke, the wing tips and the moment the toes grip. [Rig guide](ANIMAL-QUALITY.md) |
| Scenery | Grove and ground patches sample 37.5% more texels per axis. Accent plants and blend textures gain 50%. The temple and bells double, volcanoes rise from 3× to 4×, and ship and visitor rigs use denser cameras. | Check seams under moving leaves and between the pagoda, hooks and stair route. |
| Movement | Local sweeps use a snapshot of nearby bodies, land and water probes and static obstacles. Deer steer around each other. | Watch the x = −4 approach, a family and a deliberate trip into the shallows. [Collision model and limits](COLLISIONS.md) |
| Lighting | The torso casts along the crown light vector. The four corners follow terrain. A second patch tracks the heads of long-necked animals. Contact darkens with weight, and deer stamp only supporting hooves during locomotion. | Check the feet against the bank and the faint, offset shadow below a flying bird. Submerged animals omit the dry contact. |
| Audio | Three current loops, three drop takes and three shoreline calls share deterministic scheduling in the offline and browser mixers. | Listen across the bend, then on the shore. [Audio sources and review](AUDIO.md) |

## Rendering and limits

See [the matched performance measurements](PERFORMANCE.md#fidelity-follow-up) for draw counts, vertex upload, decoded memory and the simulation cost of collision checks.

The baker trims a pose sequence around one root, interns repeated pixels and skips all-empty blocks. Deer, legacy wildlife and ecology have separate pose cache keys. The shared gait, camera, trimming and rasterizer inputs still invalidate all affected frames. The delivery format shares matching widths, heights and anchors without rounding them.

The compositor keeps the original order of every visible part. WebGL uploads four vertices per quad and reuses the same triangle indices in pages of 16,383 quads. This keeps 16-bit indices valid in WebGL 1. Canvas and the memory renderer use the same corner order.

Shadows approximate volumes with feathered masks. They do not trace light through individual leaves, wings or toes. Motion uses authored poses and local clearance. Silhouettes can overlap in projection, and the collision system does not solve every scripted route. The artwork remains pixel art. Hardware listening and battery or thermal behavior require physical devices.

## Integrated review

The 24-second [contact reel](https://github.com/0xfe/jungle/issues/8) plays four six-second visits at normal speed. Two toucans settle on separate supports. Two deer touch the water, one in open ground and one under cover. The audio planner recorded both leaf contacts and both water impacts. Run `npm run contacts:preview` with FFmpeg on PATH to regenerate the film.

Chrome for Testing loaded all seven additional audio files and played the updated build in headless WebGL and Canvas. The desktop used a 960 × 540 viewport and the touch profile used 390 × 720 with reduced motion. Both ran at 65%, 140% and 195% zoom. Checks covered weather selection, touch or mouse navigation, quiet visits, Home, pause, mute, travel and freeze/resume. The touch profile also exercised pinch zoom. These results cover software rendering and device emulation. The independent [listening review](https://github.com/0xfe/jungle/issues/3) remains open.
