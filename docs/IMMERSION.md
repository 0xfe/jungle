# Infinite Jungle · A forest after rain

Design proposal based on `92a8b65`. The first milestone is one stream bend where you want to spend ten minutes with the camera still.

See [the playable M1 study](STREAM-STUDY.md) for the comparison, measurements and decisions for later milestones. Review [canopy and water depth](DEPTH.md), the [M4 shower](WEATHER.md), [M5 wildlife encounters](CONTACTS.md) and [M6 travel](JOURNEY.md) for comparisons and tests. Track the work in [issue #1](https://github.com/0xfe/jungle/issues/1).

Keep the isometric pixel art, the saturated flashes of color and the pleasure of wandering forever. Aim for realism in **how the forest behaves**. You should be able to hear water before seeing it, follow a passing gust by watching the light, and notice when the birds go quiet.

[The fidelity follow-up](FIDELITY.md) covers the higher-density artwork, gait and wing changes, ground shadows, collision handling, recorded sound and fast review commands after M6.

## The first minute

Imagine arriving under a dark crown. Between two trunks, a narrow strip of water catches the light. The stream is off to your right. You can follow it by ear even with your eyes closed.

Rain has just stopped. The open water settles first. Heavy drops still fall from the leaves. One bends a fern tip, falls into the stream and sends a small ring downstream. You hear it from the same spot.

A breeze reaches the far bank. The crowns turn, the shade moves across the water and a warm patch opens on a root. A bird calls from somewhere you can't see. After a pause, another answers from farther away. The light closes up again.

That's the whole encounter. Give the viewer time to notice it. These are possible events in the simulation, with no recurring one-minute script. The ordinary stretches between them should be beautiful enough to stay for.

## Baseline at `92a8b65`

The existing world already has good raw material. Branches have supports, foliage and petals have separate masks, rivers carry debris, and animals can feed, preen, land and rest. The biggest gaps are in how those parts share light, sound and timing.

| Observation | Design consequence |
| --- | --- |
| The opening uses 24% of configured plant density and 85% of animal group density. In the browser, a field of flowers, deer and zebras filled the view beside bright blue water. | Start within shelter, looking into a clearing. Save the open meadow as a discovery. |
| Small, crisp plants sit on large, soft patches with repeating flower and reed shapes. Water stays bright right up to overhanging trees. | Match pixel scale across layers and give the eye a few large, quiet shapes. Let the bank cast shade. |
| Terrain shade is fixed at 255. Dusk adds a purple wash. Rain adds a blue wash and 130 screen-space streaks. | Change the light reaching each surface. Show where rain lands, where it is intercepted and what stays wet. |
| Tree motion uses a five-second base cycle with local variation. The sound of leaves has its own modulation. | Let one moving gust drive both, with different responses for crowns, vines and low plants. |
| Environment and wildlife sliders start at 5% and 80%. The four environmental loops each last 10.5 seconds. Water uses a nearby wet-sample count with no direction. | Make running water, air and insects carry the scene. Place nearby sounds in the world and vary the texture over longer spans. |

### A minute at four fixed cameras

I measured the current sound planner, then repeated each run with its three distant canopy callers disabled. Even without that chorus, a flock can keep the mix busy.

| Seed 2718, camera x and y | Weather | Bird phrases | With chorus off | Default phrases with gain ≥ 0.16 |
| --- | --- | ---: | ---: | ---: |
| Opening (0.5, 0.5) | Sun | 141 | 85 | 56 |
| Stream (−99.73, 81.34) | Sun | 314 | 258 | 72 |
| Wooded bank (−18.90, 0.97) | Dusk | 370 | 333 | 141 |
| Flowering bank (−48.29, 31.39) | Rain | 253 | 212 | 77 |

Each run starts with a fresh `InfiniteWorld` and `Soundscape`, a 960 × 540 view at 1.4× zoom and pixel ratio 1. Ensure the camera bounds once. Repeat six 1/60-second world steps followed by one 0.1-second `jungleSound` and planner update, 600 times. Count events in `BIRD_KINDS`, including drumming. The gain cutoff is a diagnostic for stronger events. These are scheduled starts before browser voice limits, compression and speaker output. They don't measure perceived loudness.

To see the original scene, run `npm run dev` and open [the stream bend](http://localhost:5174/?seed=2718&x=-99.73&y=81.34). Press Play, then **P** to stop travel while life continues. Zoom to 140%. Use **T** to compare weather. The browser view will vary with window size and the brief drift after Play.

## Build in this order

### 1. Make the stream convincing with eyes closed

- **Give callers room.** Keep individual timers, but let a small local group choose a lead voice. Sometimes allow a distant reply. Let other birds skip that opportunity and draw a new rest. Never queue a backlog. Thin the extra chorus where local callers are active. At dusk, let insects gradually take over.
- **Preserve silence during travel.** The planner forgets a caller when it leaves the nearest 32 emitters or the five-tile radius. Keep a bounded, expiring record of when a group may call again. Pan out and back through a flock to check for bursts on return.
- **Make distance audible.** Keep a diffuse stereo background. Anchor two mono sources to nearby river segments using flow and proximity. Pan them with the existing isometric projection and crossfade when the dominant bend changes. A pond should have quiet laps and insects. A fast bend should have a distinct rush. Soften distant calls and those behind dense stands.
- **Audition real textures.** Start with a clean stereo forest floor recording, a stream, leaf drips and several takes of a single bird species. Use original or appropriately licensed field recordings with retained sources, hashes and attribution. Avoid a prominent repeating call baked into the background. Keep synthesis for controllable detail. Stagger loop lengths and starts.
- **Mix at matched playback levels.** Compare the current mix, a version with spacing alone, and a version with recordings. Set the stream and leaves first, then bring animals up. Try several 5–12 second stretches per minute free of prominent calls at the quiet bend. Let an occasional dense chorus remain special. Keep music local to the sanctuary.

**Review** · With the display covered, can someone point to the stream, hear when they pass it, and distinguish shelter from open water? Try headphones, laptop speakers and a phone. Check ten minutes for repeating phrases and tiring high tones.

### 2. Give the still frame depth

- **Frame the bank.** At the study bend, keep the diagonal opening of water. Break the repeating pink crowns along the near bank with one much taller, darker tree, exposed buttress roots and trailing vines. Leave the opposite bank mostly quiet. Put the richest color on a single flowering branch or a passing bird.
- **Let the forest hide things.** Extend a low bough partway over the channel. Let the existing drifting twig disappear beneath it and emerge downstream. After rain, let mist sit behind the near trunks along one low stretch of bank. As it thins, roots appear across the water. Anchor both effects in the world so walking past reveals the scene from a different position.
- **Unify the artwork.** Review large patch art beside individual sprites at 100% and 200%. Reduce oversized, translucent flower patterns. Use fewer, larger clusters of shadow and moss, then reserve crisp leaf edges and tiny bright pixels for exposed surfaces. Keep silhouettes readable at phone size.
- **Light from above.** Project broad broken shadows from actual crown footprints onto ground and water. Give trunks and feet tight contact shadows. Keep the shaded understory cool, the upper leaves warm and the far bank slightly lower in contrast. Let an animal crossing a gap pick up the same light as the root beside it.
- **Let the water reflect its banks.** Break up the regular blue texture with dark fragments of reflected foliage and short sky highlights in gaps. Keep the current visible through foam and driftwood. Preserve clear shallows around stones. Clip reflections and rings to wet ground.

**Review** · Pause and squint. The dark near bank, bright opening and layered far bank should still read. Compare the same shot in color and grayscale. Pan both ways to catch shadows sliding with the camera or popping at chunk edges.

### 3. Connect motion to sound and light

| Cause | Visible response | Audible response |
| --- | --- | --- |
| A gust crosses the stream | Exposed crowns move first. Shade travels. Vines lag and settle. Sheltered ferns barely stir. | A soft rustle travels across the stereo field with the crowns. |
| A shower passes | Direct sun fades. Water stipples in gaps. Leaves catch drops and sag. Drips continue after open rain ends. | Open-water patter, broad leaf hits and sparse heavy drips fade at different rates. |
| A bird lands | Wings brake, feet meet a real perch, the twig dips and rebounds. The bird stays still before preening. | A brief wing flutter and a small leaf sound. A call is optional. |
| A deer steps into shallows | A planted hoof interrupts the reflection and a ring moves with the current. | The same contact produces a soft splash instead of the dry step. |

Build the gust and shower first. Use the bird and deer as follow-up studies in weight and contact. Preserve long rests, small head turns and uneven intervals between actions. A visible movement can be silent.

**Review** · Watch in real time, then step through the contact frames at high zoom. Check that a drop makes one impact, the ring starts at that point, and the sound stays there as the camera moves.

### 4. Let the larger world take its time

Start with a stationary view or a long hold before drifting. Compare today's 20 CSS pixels per second with 6–10 and occasional rests. Keep manual travel immediate and make staying put easy. Keep reduced motion and pause behavior intact.

Choose the opening from a bounded search near the seeded origin for shelter, a sightline and nearby water. Keep a fallback for dry seeds. Carry the same principles into distinct places. A deep grove can be almost still. A wetland can be open and noisy. A clearing can briefly overwhelm the eye with color.

Group wildlife into plausible regional communities. Reduce the number of different large species visible together. Keep playful discoveries available through exploration and existing shortcuts. For a quiet visit, let the viewer opt out of surprising encounters. Let light and rain evolve over minutes, with manual weather choices still available.

## Engineering and release checks

- Put shared weather sampling in `src/jungle/`. Sample seed, signed world position and simulation time for gust, exposure, rain and lingering wetness. Reuse the same samples in scene composition and `jungleSound`. Keep animal behavior independent of audio settings and frame rate.
- Use existing patch masks, crown bands and river paths. Start with a few shared shadow shapes and discrete tint levels to protect the Canvas tint cache. Keep static terrain cacheable, roots fixed and transparent draw order stable. Keep `src/iso/` generic.
- Give short impacts one stable ID, time and world position. Feed a bounded set to visuals and audio so the 10 Hz planner catches brief contacts exactly once. Drop stale sounds after pause, hide or teleport. Keep generic playback in `src/audio/` and defaults in `src/config.ts`.
- The current enabled sound bank contains about 9.86 MiB of decoded samples. One minute of stereo at 24 kHz adds about 11 MiB in float PCM. Audition the long takes offline. For the first build, replace existing loops with shorter complementary layers, reuse buffers and measure startup cost before adding more.
- Compare identical seeded stills, 60-second clips and audio-only excerpts at each stage. Test negative chunk edges, revisits, mute, resume, reduced motion and missing optional audio. Measure decoded audio size, atlas size, frame times and cache growth on desktop and mobile, including Canvas fallback.
- Before expanding the art set, run `npm run check` and `npm run benchmark`, then spend ten uninterrupted minutes at the bend. Ask what people noticed late in the visit, what repeated and when they wanted to move on. The strongest sign of success is that staying still keeps revealing small things.
