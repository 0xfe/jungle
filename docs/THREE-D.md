# Live 3D jungle

[Milestones and visual review](https://github.com/0xfe/jungle/issues/15) · [Original rendering studies](IMMERSION.md) · [Testing](TESTING.md)

Run `npm run dev`. The site uses WebGL 2 by default. To inspect a camera, append a query to the local URL.

| Query | View |
| --- | --- |
| `?seed=2718&x=-99.73&y=81.34&zoom=1.4` | Moving camera, automatic weather and night |
| `?seed=2718&study=stream&x=-99.73&y=81.34&zoom=1.4` | Fixed bend with moving boughs, flowing water and spatial effects |
| `?seed=2718&study=wildlife&x=-104.6&y=-112.48&zoom=3` | Family of deer near shallow water |
| `?seed=2718&study=wildlife&x=-18.9&y=.97&zoom=1.4&yaw=30&pitch=42` | Raised view through crowns |
| `?seed=2718&study=wildlife&x=-242.99&y=-137.2&zoom=.75` | Garden, temple and pond |
| `?seed=2718&study=wildlife&x=60.3&y=55.1&zoom=.75` | Volcanic channel |

Use **[** and **]** to rotate 15° around the ground point at the screen center. Use **,** and **.** to adjust elevation from 25° to 72°. The field guide has touch controls. **Home** resets the camera including yaw and elevation. Pan, pinch, weather, quiet visits and pause work at any angle. Zoom ranges from 65% to 400%. The camera stays orthographic.

## Surface and motion review

- [The material generator](../src/iso/three/textures.ts) produces sixteen 256 × 256 layers with pigment, relief and surface slopes. The full mip chain uses 5.33 MiB. It covers leaves, palms, bark, litter, gravel, fur, hide, feathers, scales, rock, timber, stone, metal, cloth, ceramic and water. [Shading](../src/iso/three/finish.ts) samples surfaces in stable local or terrain coordinates so details follow motion.
- At the shoreline, zoom in to inspect the coat and ground contact, then pan through the grove to compare leaf and bark surfaces. **T** selects rain, dusk, night and sun. **Shift+T** restarts the automatic cycle.
- [Flight](../src/jungle/three/wildlife-flight.ts) combines braking, flapping, coasting and banking with the navigation state. Joint motion follows the local phase of each animal.
- **V** holds the camera at a [volcano](VOLCANOES.md). **Shift+U** calls a [spacecraft](SPACECRAFT.md) with its door visible. The camera moves closer on landing unless you navigate or prefer reduced motion. Use **P** to resume travel.

## What runs where

- [The simulator](../src/jungle/infinite.ts) retains the seeded generator, 60 Hz steps, signed chunks, ecology and serialized agents. One tile is a horizontal world unit. The original vertical pixel scale converts to tiles using 48 × √6. The default camera projects the same 192 × 96 tile.
- [Composition](../src/jungle/three/world.ts) translates a simulation sample into positions, orientations, nonuniform scales, colors and wind phases. The reusable [3D modules](../src/iso/three/) contain the mesh builder, projection, instancing and graphics passes. Camera-relative translation happens before conversion to float32.
- [Wildlife](../src/jungle/three/wildlife.ts) uses continuous joint poses and shared rigid parts. The GPU retains the triangles. The CPU evaluates joint transforms including planted hooves, articulated wings, swimming spines and a gripping hand. The 77 ordinary forms across 28 kinds share underlying shapes and vary proportions, markings and palettes. The sanctuary and visiting crew have additional models.
- [Body capsules](../src/jungle/body-capsules.ts) follow the heading and posture of larger animals. They complement broad footprint sweeps. Deliberate herd contact, scripted routes and some overlapping tails or wings remain possible. This is local clearance, without full-body rigid dynamics.
- [Vegetation](../src/jungle/three/flora.ts) uses the retained grove, ground, accent and garden artwork for silhouettes, root locations, proportions and palette. Seven tree families and 16 accent types use modeled branches, leaves and flower clusters. Shared wind, perch loading and nearby bodies deflect them. Fine bark, veins, fur and terrain are procedural. No separate image-generation service is needed.
- [Terrain](../src/jungle/three/terrain.ts) cuts the same signed bank field into dry, submerged and surface triangles. The current follows the river tangent. A mirrored pass and a copy of opaque color give the surface reflections and refraction. Water is a shaded mesh with local impacts. It does not simulate fluid pressure.
- [Landmarks](../src/jungle/three/landmarks.ts) include the curved temple roofs, bells, dock, and three hulls derived from the authored spacecraft meshes. The [volcanic model](../src/jungle/three/volcanic.ts) cuts the original flow path into the mountain.
- The sun writes a depth map. Leaves bend identically in all passes. The main shader samples shadow visibility between the surface and eye for light shafts. Rain, lingering moisture, mist and dusk sample the climate clock. Surface darkening approximates indirect light. Translucent effects preserve submission order.
- [Acoustics](../src/jungle/acoustics.ts) uses source height, canopy, trunks, terrain and structures. Yaw rotates the stereo field. The live Web Audio sink adds a short filtered reflection to nearby events. Use headphones and compare a 180° turn at a fixed bend. Emulation cannot establish hardware balance.

## Runtime and fallback

The live renderer skips both sprite downloads. WebGL 2 initialization failure tries the original WebGL path and then Canvas. Context loss loads the fallback atlas on demand. Use `?renderer=webgl` or `?renderer=canvas` to select those implementations. Their [256 MiB atlas ceiling](PERFORMANCE.md#atlas-budget) is separate from the live geometry. The packed manifest is still generated for fallback and headless snapshot tests.

The renderer culls by the orbit frustum, reuses chunk geometry while its owner is live and drops unreferenced GPU batches. Plant detail is staggered around the viewer. A tier change can be visible while zooming. Known software rasterizers get simpler foliage, smaller shadows and sky reflections. Mobile uses a smaller shadow map. The total render surface is capped in [configuration](../src/config.ts). A paused stationary scene avoids repeated GPU submission.

## Verification

```sh
npm run test:focus -- three
npm run test:watch -- three
npm run benchmark:three
npm run check
npm run build:verify
```

The first three run without an atlas or browser. Run the focused suite during changes. Use the CPU benchmark separately from other heavy jobs. Run the complete checks after integration. A browser review must also exercise actual shaders, stereo playback, rotation, pause, touch and fallback. The existing snapshot command exercises the original CPU renderer.

Node on macOS arm64, seed 2718, 1440 × 900, 30 warmup and 120 measured frames. Times are milliseconds at p95. Peak triangles count one scene, excluding extra shadow and reflection passes. Buffer estimates count vertex, index and instance capacity. They exclude render targets, driver copies, heap objects and audio.

| Scene | Peak triangles | Buffers MiB | Simulation | Compose |
| --- | ---: | ---: | ---: | ---: |
| Pond | 391,053 | 3.39 | 1.44 | 2.22 |
| River bend | 304,714 | 3.69 | 0.57 | 1.08 |
| Wide rain | 591,424 | 2.58 | 2.23 | 3.80 |
| Travel | 380,614 | 3.40 | 0.80 | 2.15 |

These timings exclude streaming, GPU work and display. They are local observations. Physical phone memory, thermal behavior, sustained frame rates and listening quality still require device review.
