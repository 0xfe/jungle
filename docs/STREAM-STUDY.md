# A stream after rain

[M1 comparison and videos](https://github.com/0xfe/jungle/issues/2) · [Immersion plan](IMMERSION.md)

Run `npm run dev`, open [the first bend](http://localhost:5174/?study=stream&seed=2718&x=-99.73&y=81.34&mix=m1) and press **Play**. The camera stays at 140% while the world runs. Watch the outer leaf above the water for the first ten seconds. Try the same stretch muted, then listen without looking.

**P** toggles drift. **Home** returns to the study camera and stops drift. **Space** pauses everything. Reload to restart the clock. Try [a second bend](http://localhost:5174/?study=stream&seed=2718&x=-18.90&y=0.97&mix=m1) where the branch reaches from the other bank.

These links select the original study audio with `mix=m1`. Omit that setting to hear the [current spatial mix](AUDIO.md). The study camera is opt-in. With `?study=stream` alone the world chooses a river from the startup seed. Remove the study parameter to return to normal exploration. Both modes use the same terrain and inhabitants.

At the first bend the stream is almost centered. Move left with the arrow key to hear the water on the right. Cross the channel and it shifts to the left. At three tiles each way along the x and opposite y axes, the planner's pan moves from +0.83 to −0.90 on a scale of −1 to +1.

## Matched captures

Run these commands from the repository root. The first two require FFmpeg with H.264 and AAC support on the path or in `FFMPEG`. Allow about 1.4 GiB for a temporary raw video per run.

```sh
npm run stream:preview -- --baseline
npm run stream:preview
npm run stream:preview -- --review
npm run stream:preview -- --baseline --review
```

`artifacts/stream/` contains the stills, stereo WAV, event log and one-minute MP4 for each cut. Review mode skips FFmpeg, runs for ten minutes and saves a still every 20 seconds. All captures start in sun at seed 2718, x −99.73, y 81.34, 960 × 540, pixel ratio 1, zoom 140%. The second still uses x −18.90, y 0.97 in sun.

The world advances at 60 Hz. The software renderer samples at 12 fps and the planner at 10 Hz. Both cuts use 60% master, 5% environment and 80% wildlife with no peak normalization. The offline mix approximates Web Audio panning and fades and omits the browser compressor. The timings below are simulation seconds. Browser scheduling and window size can change what you hear.

| Cue | First minute |
| --- | --- |
| Drop reaches water | 9.267, 14.935, 27.677, 40.800, 52.614 s |
| Drip sound starts | 9.3, 15.0, 27.7, 40.8, 52.7 s |
| Gust peaks at listener | 18.6, 39.9, 55.8 s |

## Observations

The comparison uses the original scene at `92a8b65` and the study. The ten-minute review covers the full audio in consecutive excerpts and sampled visuals with drift off. The live Safari check used WebGL at the browser's own window size.

- **Muted.** The near bank frames the bright diagonal. The glints and the first expanding ring catch the eye before the twig does. A pair of pale birds moving along the right edge and a flash of red under the darker canopy around minute seven rewarded staying still. Some foreground foliage overlaps the tree at the second bend.
- **Audio only.** The soft water holds the quiet stretches. The rustle moves across it, and individual drops remain distinct. Around six minutes the same distant cry repeats twice in quick succession. By the end the constant texture of the stream and the familiar pitch sweep of the drops give away the synthesis.
- **Together.** A bead, a small sound and the spreading ring read as one contact. All 50 impacts in ten minutes had one matching sound within 99 ms. Short quiet gaps between two gusts made the second one easier to notice.

| Measurement | Original | Study |
| --- | ---: | ---: |
| Bird phrases scheduled in 60 s | 314 | 8 |
| Bird phrases scheduled in 10 min | 3,247 | 72 |
| Longest gap between bird clips in 10 min | 0.40 s | 11.03 s |
| Decoded sound buffers | 9.86 MiB | 11.24 MiB |
| Packed RGBA atlas | 43.25 MiB | 43.44 MiB |
| CPU frame median / p95 at the bend | 2.36 / 5.03 ms | 2.44 / 5.03 ms |

Counts include drumming and precede the voice cap. Gaps exclude the full duration of each scheduled clip. The shared PNG grew by 28,946 bytes for both modes. Only study playback allocates the extra PCM.

CPU timings compare the two modes of the same build on Node 26, macOS arm64. Advance one shared world at 60 Hz, alternate which mode composes first, then encode each draw list with `writeQuads`. Discard 120 warmup frames and measure 1,080. Times include streaming and simulation and exclude rasterization, audio and display. The live Safari panel showed 60 fps and a 7 ms p95 CPU frame in one sample. The MP4 frame rate is a capture setting.

## What to carry forward

| Milestone | Decision |
| --- | --- |
| [M2 · Sound](https://github.com/0xfe/jungle/issues/3) | Keep shared rests and directional water. Allow occasional replies. Audition several real stream and drop recordings against the 8.7-second synthetic stream loop. |
| [M3 · Depth](https://github.com/0xfe/jungle/issues/4) | Keep the cool foreground, restrained flowers and gap in the canopy. Use actual crown footprints for shade and improve trunk spacing at crowded bends. The prototype uses reusable masks. |
| [M4 · Weather](https://github.com/0xfe/jungle/issues/5) | Keep the traveling gust shared by light, leaves and sound. Drive drops from retained rainwater. The study assumes the canopy stays wet indefinitely. |
| [M5 · Wildlife](https://github.com/0xfe/jungle/issues/6) | Reuse the contact time, position and ID for feet and landings. The study branch is visual only. It adds no perch or navigation obstacle. |

The shared samples live in [stream-study.ts](../src/jungle/stream-study.ts). [Scene composition](../src/jungle/stream-scene.ts) draws the tree, shade and contacts. [The mixer](../src/audio/study-mix.ts) consumes contacts once and controls flock rests. Tune the study in [config.ts](../src/config.ts).
