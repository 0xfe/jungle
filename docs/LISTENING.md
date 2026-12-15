# M2 listening notes

[Play the study](http://localhost:5174/?study=stream&seed=2718&x=-99.73&y=81.34) after `npm run dev`. [Issue #3](https://github.com/0xfe/jungle/issues/3) has listening samples. See [audio setup and comparison commands](AUDIO.md) for the different mixes.

## One minute at each camera

Each row starts a fresh world and planner at seed 2718, 960 × 540, pixel ratio 1 and 140% zoom. Keep drift off. Step the simulation six times at 1/60 second, then plan once at 0.1 second. Repeat 600 times. Use the default 60% master, 5% environment and 80% wildlife.

Each pair counts all scheduled bird starts and those with event gain ≥ 0.16. Both counts include drumming, before the voice cap. The spacing comparison uses the new caller selection and timing over the original beds. The final mix changes the recordings and environment while keeping the same planned calls.

| View | Weather | Original | Spacing | Final | Longest gap between any bird clips, final | 5–12 s gaps between prominent clips, final |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Opening (0.5, 0.5) | Sun | 141 / 56 | 10 / 0 | 10 / 0 | 8.43 s | 0 |
| Bend (−99.73, 81.34) | Sun | 314 / 72 | 12 / 7 | 12 / 7 | 7.30 s | 5 |
| Wooded bank (−18.90, 0.97) | Dusk | 370 / 141 | 6 / 0 | 6 / 0 | 14.47 s | 0 |
| Flowering bank (−48.29, 31.39) | Rain | 253 / 77 | 7 / 3 | 7 / 3 | 11.84 s | 2 |

The starting reference is the ordinary M1 world. M1's opt-in study had eight starts and zero prominent ones at the bend. Gaps subtract the clip's playback duration, including pitch changes. The longest gap includes the ends of the minute. The 5–12 second count only includes interior gaps. Zero prominent calls can still leave softer calls audible.

## Listening observations

- **Timing.** The original flock filled the foreground. Spacing made room for replies but left a flat wash in the gaps. The first spatial pass let two gulls alternate too often. Reducing their selection weight and level made room for all three recorded phrases at 19.6, 36.1 and 50.1 seconds.
- **Texture.** The moving water now has small, uneven splashes. A strong synthetic gust covered them. Scaling it to 68% of the M1 level kept the movement audible. At dusk, two slower-changing groups of crickets replaced a distracting regular pulse.
- **Crossing.** Walk from (−102.73, 84.34) to (−96.73, 78.34) over 20 seconds, then return. The stream builds near 10 and 30 seconds. Gain-weighted pan moves from +0.92 to −0.94 and back to +0.92. The largest 100 ms change was 0.095 or less. The audio-only review found no hard cut or flock burst.
- **Ten minutes.** The full audio review in consecutive excerpts covered 96 starts, 50 prominent calls, 31 qualifying breaks and 50 drops. No hard loop seam stood out. The gull's pitch sweep, the drip and a recurring background insect tone were recognizable later. More variations would help. The same tree keeps dripping until M4 adds drying.
- **Playback.** Safari reported sound on after Play and after switching tabs. Mute persisted across pause. The drop, current and gust remained distinct in a 180 Hz–10 kHz stereo check and a 400 Hz–7.2 kHz mono check. These filtered exports approximate small speakers. Physical headphones, laptop and phone playback remain unverified.

The WAVs preserve the planner levels. The issue clips use constant gains to match integrated loudness. Measure each WAV with FFmpeg's `ebur128` filter and apply a gain of −26 minus the measured LUFS in dB. The original, spacing and final bend WAVs measured −36.7, −47.7 and −39.4 LUFS respectively. The resulting AAC clips measured within 0.2 LU of −26 LUFS. They use a still image for playback on GitHub.

## Cost

The six optional WAVs add 1,885,224 bytes to the site. In six local Node 26 runs on macOS arm64, reading and decoding them took 2.4–4.4 ms. After one warmup, preparing the offline bank took about 96 ms for the original and 122 ms at the study bend. These are CPU and local disk measurements. Browser download and device initialization times vary.

| Decoded playback bank | MiB |
| --- | ---: |
| Original | 9.86 |
| M1 study | 11.24 |
| Spatial mix with current | 11.52 |
| Spatial mix with study gust and drip | 12.10 |

The field ambience replaces the generated leaf buffer. The three current voices share one mono buffer. The table counts unique playback buffers. In addition, the application retains 3.60 MiB of decoded optional inputs for reuse after the browser context closes. The mixer retains no historical audio frames or world objects.
