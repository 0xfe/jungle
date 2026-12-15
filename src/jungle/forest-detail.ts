/** Extra canopy tiers, trailing lianas and mossy roots registered to existing grove trees. */
import { hash, project } from '../iso/math';
import { spriteRegion, visible, type Color, type Region } from '../iso/render';
import { PLANT_FRAMES } from './animation';
import { TILE } from './geometry';
import { patchRoots } from './patches';
import type { Crown, ForestView } from './forest-light';

/** Keep tints shared across the grove so Canvas can reuse its tinted frames. */
const COOL_LEAVES: Color = [54, 125, 94, 255];
const MOSS: Color = [97, 164, 126, 255];
const BUTTRESS: Color = [150, 170, 164, 212];
const BARK: Color = [201, 214, 193, 255];

/** Decorations have the exact depth of their support. At equal depth IDs sort
 * the upper tier and hanging strands behind the parent arrangement, roots in front. */
export function drawForestDetail(view: ForestView, crowns: readonly Crown[]): void {
  const { scale, width, height, atlas } = view;
  for (const tree of crowns) {
    const foot = view.screen(tree.x, tree.y);
    if (foot.x < -100 * scale || foot.x > width + 100 * scale ||
        foot.y < -20 * scale || foot.y > height + (tree.height + 120) * scale) continue;

    // Quantize only the variation seed. Keep the subpixel registration for panning.
    const x = Math.floor(tree.x * 256), y = Math.floor(tree.y * 256);
    const rank = hash(x, y, view.world.seed + 1);
    const form = hash(x, y, view.world.seed + 2);
    const size = hash(x, y, view.world.seed + 3);
    const flip = hash(x, y, view.world.seed + 4) < .5;
    const tall = rank < .2 && form < .58 && tree.height > 108;
    const phase = hash(x, y, view.world.seed + 5);
    const frame = Math.floor((phase + view.time * (.13 + size * .08)) * PLANT_FRAMES);

    /** Local offsets and dimensions are logical pixels relative to the trunk foot. */
    function place(id: string, region: Region, color: Color, left: number, top: number, w: number, h: number) {
      const box = { x: foot.x + (flip ? -left - w : left) * scale, y: foot.y + top * scale,
        width: w * scale, height: h * scale };
      if (!visible(box, width, height)) return;
      view.commands.push({ ...box, id: id + '/' + tree.id, layer: 2, depth: tree.x + tree.y, region, color, flip });
    }

    // Bury the upper trunk inside the old crown, leaving the existing perch clear.
    if (tall) {
      const variant = form < .3 ? 2 : 1;
      const offset = project(patchRoots(variant)[1]!, TILE);
      // Variant 2 has a much shorter painted stem. Both stems finish
      // inside the host foliage, even at opposite extremes of the wind.
      const lift = tree.height * (variant === 2 ? .37 : .66);
      const z = 1.02 + size * .2;
      const sway = 2 * Math.sin(view.time + phase * Math.PI * 2);
      for (const mask of ['base', 'leaves']) {
        const spray = atlas.sprites[`patch-grove-${variant}-1-${mask}`]!;
        const anchor = spray.anchor[1] + offset.y;
        const region = spray.frames[0]!;
        const rows = mask === 'base' ? region.height : Math.round((anchor - 50) * region.height / spray.height);
        place('0-canopy-' + mask, { ...region, height: rows }, mask === 'base' ? BARK : COOL_LEAVES,
          -(spray.anchor[0] + offset.x) * z + sway, -lift - anchor * z,
          spray.width * z, rows * spray.height / region.height * z);
      }
      const trail = atlas.sprites['vine-3']!;
      place('0-trail', spriteRegion(trail, frame), MOSS,
        -36 + sway, -lift - 97 * z, trail.width, tree.height * .93);
    }

    // Hide the fixed ends inside the canopy. The baked animation moves only the tips.
    if (tall || form < .62) {
      const vine = atlas.sprites['vine-' + Math.floor(phase * 4)]!;
      const length = tree.height * (tall ? .69 : .42 + .18 * size);
      place('0-vine', spriteRegion(vine, frame), MOSS,
        tree.radius * .37 - vine.anchor[0], -tree.height * .91, vine.width, length);
    }

    if (tall || (rank > .55 && rank < .84)) {
      // The last 38 rows of the overhanging bough contain only the mossy root fan.
      const bough = atlas.sprites['stream-bough']!;
      const region = bough.frames[0]!;
      const z = (tall ? .67 : .48) + size * .18;
      const crop = { x: region.x + bough.anchor[0] - 48, y: region.y + bough.anchor[1] - 24,
        width: 96, height: 38 };
      place('z-roots', crop, BUTTRESS, -54 * z, -29 * z, crop.width * z, crop.height * z);

      // A small epiphyte at the crook breaks the abrupt upper bark seam.
      const fern = atlas.sprites[form < .5 ? 'accent-low-fern' : 'accent-broadleaf']!;
      const w = (15 + form * 14) * z;
      place('z-sprig', spriteRegion(fern, frame), MOSS, -w * .5 - 6 * z, -38 * z, w, 18 * z);
    }
  }
}
