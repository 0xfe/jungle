/** Translate broad vegetation and water fields into local company and sound. */
import { CONFIG } from '../config';
import { clamp, hash, lerp } from '../iso/math';
import type { faunaPlan } from './infinite';
import { forestRegion, regionalWetness } from './regions';

/** The same water control that removes lakes must silence the wetland texture.
 * Ease it in over the first 20% of the slider. */
function wetland(x: number, y: number, seed: number, water: number): number {
  return regionalWetness(x, y, seed) * clamp(water * 5, 0, 1);
}

/** Keep or discard a whole proposed group before placement. Distinct hash
 * salts preserve the placement streams and the independence of species sliders.
 * Actual dry ground, shore, tree and predator-range tests still apply. */
export function selectCommunity(plan: ReturnType<typeof faunaPlan>, region: ReturnType<typeof forestRegion>,
  canopy: number, x: number, y: number, seed: number, water: number): void {
  const wet = wetland(x, y, seed, water);
  const pasture = (1 - canopy) * (1 - wet);
  const fruit = region.fruit * canopy;
  const retain = (salt: number, chance: number) => hash(x, y, seed + salt) < chance;

  // Separate open grazers from browsers and shaded foragers. Allow visitors
  // at the edges so a single habitat never dictates the entire population.
  plan.zebra &&= retain(19201, .16 + .84 * pasture * (1 - region.fruit));
  plan.giraffe &&= retain(19202, .12 + .88 * (1 - wet) * (1 - canopy * .65) * (.4 + .6 * region.fruit));
  plan.bison &&= retain(19203, .32 + .68 * pasture);
  plan.boar &&= retain(19204, .22 + .78 * Math.max(fruit, canopy * wet));
  plan.monkey &&= retain(19205, .35 + .65 * fruit);
  plan.macaw &&= retain(19206, .45 + .55 * Math.max(fruit, region.flowers));
  plan.parakeet &&= retain(19207, .45 + .55 * region.flowers);
}

/** Flower and fruit stands bring shorter rests. Daytime insects rise over
 * open marsh and yield to the common dusk bed as the light fades. */
export function habitatSound(x: number, y: number, seed: number, water: number, canopy: number) {
  const { groveGap, chorusGap, wetlandInsects } = CONFIG.world.regions;
  const region = forestRegion(x, y, seed);
  const wet = wetland(x, y, seed, water);
  const marsh = wet * (1 - .7 * region.canopy);
  // Even a flowering bank should leave room for water under a closed canopy.
  const flowers = region.flowers * (.5 + .5 * region.fruit) * canopy * (1 - wet);
  return {
    callGapScale: lerp(groveGap, chorusGap, Math.max(marsh, flowers)),
    daytimeInsects: wetlandInsects * marsh,
  };
}
