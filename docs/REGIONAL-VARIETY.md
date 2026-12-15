# Recurring jungle regions and black bears

The 3–22 tile density envelope stays anchored to the seeded origin. Independent smooth fields in `src/jungle/regions.ts` bring back open woodland, flowering groves, fruit stands and wetlands in every direction. The default wavelength is 24 tiles. Overlapping fields allow a flowering bank to sit in deep shade or open grass. Terrain contours, habitat sampling and rendering share the regional water field across signed chunk borders.

## Communities and sound

`src/jungle/community.ts` samples the fields at a group's home chunk before any family members are placed. Each species gets an independent coordinate hash. Changing one group's odds leaves the other placement streams intact. Actual ground, shore, perch and predator range checks still apply.

- Open dry ground favors zebra and bison. Giraffes favor sparsely wooded areas with fruit.
- Wet shade and fruit groves favor boar. Monkeys favor fruit trees. Flowering stands attract parakeets and macaws.
- Concentrating blossoms in the cores of stands leaves more ordinary green stretches between them. The color fields preserve trunk positions and perches.
- The listener samples the fields continuously. A quiet grove stretches the interval between bird leads to 1.5 times the base interval. A dense flowering and fruiting stand can reduce it to 0.56 times. Sheltered wet banks leave more room for running water. A crossing never resets a pending rest or caller history.
- Gulls share one synthesized sound. A common 22–44 second rest keeps passing flocks from repeating it without interrupting other species.
- Open wetlands bring up a daytime insect layer. The water slider fades it out between 20% and zero. At dusk the regular insect bed takes over. The mix reuses the existing voices and buffers.

`CONFIG.world.regions` controls wavelength, open canopy, water depth, phrase spacing (`groveGap`, `chorusGap`) and daytime insect level (`wetlandInsects`).

## M6 comparison

At seeds 71, 2718 and 2026, sample 32 cameras per seed at `(16i, −16i)` for integers −16 through 16 excluding zero. Use 960 × 540, pixel ratio 1 and 100% zoom. Count projected ground anchors inside the frame before occlusion or terrain elevation.

| Across 96 views | M5 (`bd3685d`) | M6 |
| --- | ---: | ---: |
| Views with at least three large mammal species | 18 | 8 |
| Views with four such species | 5 | 1 |
| Flowering tree and ground components | 738 | 500 |
| Mean planned bird phrases per minute | 9.63 | 7.03 |
| Busiest minute | 13 | 16 |

The mammal count includes deer, zebra, giraffe, bison, hippo, elephant, wolf, black bear, tiger, jaguar and boar. Family members count once per species.

For sound, pass each initial sunny scene to a fresh spatial planner 600 times at 0.1 seconds and count all bird starts. This isolates phrase timing with fixed emitter positions. The busiest M6 sample was seed 2718 at (−64, 64). Actual travel adds motion, weather changes and persistent caller history.

## Art and placement

Two retained ImageGen sheets provide **16 structural variants**.

- `assets/source/landscape-color-groves.png`: four flowering groves and four fruit/vine groves. The reviewed three-root layouts retain the original grove registration; branch ownership and crown ledges remain approximate vector templates.
- `assets/source/landscape-color-ground.png`: four wildflower carpets and four muddy leaf-litter glades with ferns, fallen branches and mushrooms.

Exact prompts, reference and tool provenance are in [`assets/variety-prompts.json`](../assets/variety-prompts.json). These are original generated assets; builds stay offline. Leaves use shared tint masks while flowers, fruit, bark and soil preserve their source colors. The new variants retain the continuous registered wind introduced in the previous revision. Ground flowers and leafy ground cover wave above stationary soil, joined by porous grass skirts; fruit-tree vines are painted into their shared tree sections, not separate ticking entities.

Broad region fields favor compatible colorful neighbors. Rare accents also interrupt ordinary forest: about 5.5% of eligible grove candidates become leaf-litter gaps; occasional flower and fruit groves remain outside their dominant regions. These substitute components inside the existing 16-tile compound arrangements. No single-tile plant agents, per-chunk textures, rectangular cutouts, or per-leaf objects were added. Roots retain land checks, deterministic spacing, painter depth and movement/perch templates.

Each ecological species has a seeded placement stream per owner chunk. Dense-canopy macaw, parakeet, kingfisher and toucan candidates get an additional configurable weight. Birds use reviewed per-trunk ledges and fly between real supports. Foreground foliage can hide animals.

## Black bears

`BlackBearAgent` owns type **58**, its PRNG, motor, destination, foraging intent, timers, family IDs and presentation samples. Most candidates are solitary; 28% request one mother with one or two cubs, subject to habitat/space. Cubs are 43–56% of their parent's size. No adult bear packs are generated.

Bears make slow, dry-footed approaches beside actual trees, stop to forage with a lowered sniffing head, and rest before moving again. Cubs refresh their parent-following target during travel; mothers stop for lagging cubs. They turn before translating, brake on arrival, and advance gait by actual distance with a body-scaled 0.175-tile stride. The authored +X-facing rig has rounded ears, a tan muzzle, broad plantigrade paws, a heavy black body and a short tail. Eight headings share rest, 16-frame walking and 12-frame foraging clips. `assets/models/blackBear.obj` is a static inspection export; the editable pose source is `scripts/art/black-bear-model.ts`.

The broad solitary/mother–cub and plant-foraging choices follow the [National Park Service black bear overview](https://www.nps.gov/articles/black-bears.htm). The mixed jungle is artistic, not a geographically accurate ecosystem. Bears do not hunt, reproduce, hibernate or migrate between owner chunks in this version. They are included in **J** wildlife navigation.

Family links, foraging intent, motor state, random state and previous samples survive [checkpoints](STREAMING.md). Sleeping cached agents resume. Expired chunks regenerate initial populations.

## Verification

`npm run patches:preview` produces the neutral asset contact sheet, opening/mature views, and `artifacts/region-{flowers,fruit,open,wet}.png` at fixed points along a long diagonal route. `npm run assets:preview` includes bear direction/action sheets; `npm run snapshot` includes a real generated bear habitat.

Tests cover recurrent regional diversity, shared negative-edge water fields, no-water settings, mixed grove root spacing, all asset variants and fingerprint inputs, species RNG isolation, dense-canopy bird rates, solitary/family bear spawning, cub following/mother waiting, calibrated stride/blocked movement, valid clips and exact continuation through foraging and family behavior. See [performance](PERFORMANCE.md) for the current CPU benchmark and browser observations.

Run `npm run test:focus -- tests/regions.test.ts` for the field, placement and planner checks without preparing the atlas. See [wildlife refinements](WILDLIFE-REFINEMENTS.md) for the history of bear, zebra, giraffe and elephant behavior.
