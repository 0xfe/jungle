/** Continuous habitat fields shared by terrain, vegetation, wildlife and sound. */
import { CONFIG } from '../config';
import { clamp, noise } from '../iso/math';

/** Keep level and slope continuous at the edge of a stand. */
function ramp(lo: number, hi: number, value: number): number {
  const t = clamp((value - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Recurrent world-space regions, independent of the opening, camera and visit order. */
export function regionalWetness(x: number, y: number, seed: number): number {
  const size = CONFIG.world.regions.scale;
  return ramp(.46, .78, noise(x / size, y / size, seed + 7300));
}

/** Reserve the most saturated blooms for the cores of stands. Changing the
 * color fields leaves the spacing of trunks and perching ledges intact. */
export function forestRegion(x: number, y: number, seed: number) {
  const { scale, openCanopy } = CONFIG.world.regions;
  const open = ramp(.5, .8, noise(x / scale, y / scale, seed + 7301));
  return {
    canopy: 1 - open * (1 - openCanopy),
    flowers: ramp(.55, .79, noise(x / (scale * .7), y / (scale * .7), seed + 7302)),
    fruit: ramp(.54, .8, noise(x / (scale * .8), y / (scale * .8), seed + 7303)),
  };
}
