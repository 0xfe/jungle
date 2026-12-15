# Canopy, light and water

[M3 screenshots and review](https://github.com/0xfe/jungle/issues/4) compare two cameras at seed 2718. The bend uses the [stream study](STREAM-STUDY.md) in sun. The flowering bank uses ordinary exploration in rain.

## Review

```sh
npm run assets
npm run test:focus -- depth
npm run depth:preview -- --quick
npm run depth:preview
npm run depth:preview -- --bench
```

- **During edits** use `npm run test:watch -- depth`. The quick preview renders two 960 × 540 stills at 140% zoom. The full preview adds 100%, 200%, 390 × 844 and grayscale views on opaque white in `artifacts/depth/`.
- **For comparisons** run the same script on each revision, adding `--before` to label the reference. It uses the compact atlas in `dist/assets/` when present. Rebuild after atlas changes. Run the benchmark on an idle machine. Add `--quick` to measure only 140%.
- **In the browser** run `npm run dev` and open `/?study=stream&seed=2718&x=-99.73&y=81.34` or `/?seed=2718&x=-48.29&y=31.39&zoom=1.4`. Press P to stop automatic travel in the second view and T to cycle weather. Compare `zoom=0.65` and `zoom=2` with the default WebGL renderer and with `&renderer=canvas`. Home restores the starting zoom.
- **Check the silhouette** at the bend. At 16 seconds a twig enters the branch, disappears at 16.75 and clears it by 19. The pixel test compares the branch alone with the ordered branch and twig. Pan past x = −100 in both directions. The shade and mist should move with the ground. In grayscale the foreground should frame the lighter channel.

## How it works

- `forest-light.ts` builds the active crown list from retained tree bits, root offsets and perch heights. A weak key follows the active agent list. Each tree casts a broken mask over litter and water plants, with softer shade below and a tight contact at its foot. Grounded animals sample the dense core of the same footprint. A fixed cool multiplier preserves coat differences.
- `forest-detail.ts` uses seeded tiers, trailing vines, root fans and ferns at the original trunk depth. Their IDs settle equal-depth draws around each host. The number of walkable positions and supports stays unchanged. Reeds and flower groups use smaller, varied scales. The smallest accent plants grew to bring their apparent pixel size closer to the patch art.
- `reflections.ts` prepares short strips against the deep-water field on membership changes. Their centers and both long edges must stay in deep water. Ripples contract inside those bounds. Sky, reflected leaves, water plants, foam, twigs and rings retain painter order.
- Mist uses the river station's depth among trunks. Rain increases its opacity. M4 will move the mist and canopy light with the wind. The M1 overhang and its drip sequence remain specific to study mode.

No new baked assets. The existing grove, vine, accent, stream bough, light, shade, shadow and smoke regions come from [asset preparation](ASSETS.md). The PNG is 4,580,718 bytes. The 4096 × 2780 RGBA sheet remains **43.44 MiB**, the same as M1.

## Measurements

M1 recorded **2.44 / 5.03 ms** median / p95 at the study bend. The matched reference below is M2 (`a35c2d8`), immediately before the visual changes. Node 26.13 on macOS arm64, 960 × 540 at pixel ratio 1. Each run warms up for 120 frames and measures 1,080 frames at a 60 Hz simulation step. CPU time includes world update, composition and vertex encoding. Rasterization, audio and display are excluded.

| Scene | Zoom | M2 ms | M3 ms | M3 entries / MiB | Misses per frame, M2 → M3 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Bend | 140% | 2.13 / 4.01 | 2.58 / 4.80 | 235 / 1.83 | 0.03 → 0.43 |
| Bend | 65% | 11.02 / 14.05 | 11.75 / 14.01 | 512 / 4.02 | 1179.83 → 318.7 |
| Bend | 200% | 1.31 / 3.05 | 1.53 / 2.26 | 146 / 1.14 | 0.03 → 0.17 |
| Flowers | 140% | 3.33 / 5.91 | 4.06 / 5.50 | 342 / 2.02 | 10.95 → 0.55 |
| Flowers | 65% | 13.95 / 17.08 | 16.94 / 19.17 | 512 / 3.55 | 1367.48 → 1.33 |
| Flowers | 200% | 1.94 / 4.00 | 2.29 / 3.16 | 234 / 1.35 | 0.58 → 0.48 |

Canvas estimates replay the ordered commands against the 512-entry, 8 MiB LRU over 120 warmup frames. Misses average the final 60. Tinted axis-aligned 2 × 2 fragments now draw directly at pixel centers. This keeps tiny animal parts from displacing large masks. The wide bend still churns the cache. The wide flowering bank also exceeds a 16.67 ms CPU budget at full detail.

A Safari side-by-side check at 570 × 300 compared WebGL and Canvas at 65% and 200%. Roots, silhouettes and water marks aligned. Mean absolute RGB differences ranged from 0.80 to 1.28 out of 255. That comparison preceded the Canvas optimization. The direct path has separate headless pixel checks for fractional positions, flips and downscaling.
