/** Extra canopy tiers, trailing lianas and mossy roots registered to existing grove trees. */
import { hash, project } from '../iso/math';
import { quadBounds, type QuadCorners } from '../iso/quad';
import { spriteRegion, visible, type Color, type Region } from '../iso/render';
import { PLANT_FRAMES } from './animation';
import { TILE } from './geometry';
import { patchRoots } from './patches';
import { crownLean, crownScaleY, type Crown, type ForestView } from './forest-light';
import { sampleWeather, windResponse } from './weather';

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
    const { wetness, wind } = sampleWeather(view.world, tree.x, tree.y, view.time, tree.height);
    const heightScale = crownScaleY(wetness);
    const lean = crownLean(wind) + .006 * Math.sin(view.time + phase * Math.PI * 2);

    /** Offsets are relative to the foot. Mirror the sprite before applying the
     * wind so that neighboring crowns always turn in the same direction. */
    function place(id: string, region: Region, color: Color, left: number, top: number, w: number, h: number,
      upper = 0, lower = 0) {
      const x = foot.x + (flip ? -left - w : left) * scale, y = foot.y + top * scale;
      const corners: QuadCorners | undefined = upper || lower ? [
        { x: x + upper * scale, y }, { x: x + (upper + w) * scale, y },
        { x: x + lower * scale, y: y + h * scale }, { x: x + (lower + w) * scale, y: y + h * scale },
      ] : undefined;
      const box = corners ? quadBounds(corners) : { x, y, width: w * scale, height: h * scale };
      if (!visible(box, width, height)) return;
      view.commands.push({ ...box, corners, id: id + '/' + tree.id, layer: 2, depth: tree.x + tree.y, region, color, flip });
    }

    // A vine's attachment follows the crown immediately. Its tip lags, passes
    // through rest and settles. Sampling past wind keeps a paused revisit exact.
    const swing = tall || form < .62
      ? .18 * windResponse(view.world, tree.x, tree.y, view.time, .54, tree.height)
        - .055 * windResponse(view.world, tree.x, tree.y, view.time, 1.42, tree.height)
      : 0;

    // Bury the upper trunk inside the old crown, leaving the existing perch clear.
    if (tall) {
      const variant = form < .3 ? 2 : 1;
      const offset = project(patchRoots(variant)[1]!, TILE);
      // Variant 2 has a much shorter painted stem. Both stems finish
      // inside the host foliage, even at opposite extremes of the wind.
      const lift = tree.height * (variant === 2 ? .37 : .66);
      const z = 1.02 + size * .2;
      for (const mask of ['base', 'leaves']) {
        const spray = atlas.sprites[`patch-grove-${variant}-1-${mask}`]!;
        const anchor = spray.anchor[1] + offset.y;
        const region = spray.frames[0]!;
        const rows = mask === 'base' ? region.height : Math.round((anchor - 50) * region.height / spray.height);
        const top = -(lift + anchor * z) * heightScale;
        const h = rows * spray.height / region.height * z * heightScale;
        place('0-canopy-' + mask, { ...region, height: rows }, mask === 'base' ? BARK : COOL_LEAVES,
          -(spray.anchor[0] + offset.x) * z, top, spray.width * z, h, -top * lean, -(top + h) * lean);
      }
      const trail = atlas.sprites['vine-3']!;
      const attachment = (lift + 97 * z) * heightScale;
      place('0-trail', spriteRegion(trail, frame), MOSS,
        -36, -attachment, trail.width, tree.height * .93, attachment * lean, swing * tree.height);
    }

    // Hide the upper ends inside the canopy. Baked motion adds small tip movements.
    if (tall || form < .62) {
      const vine = atlas.sprites['vine-' + Math.floor(phase * 4)]!;
      const length = tree.height * (tall ? .69 : .42 + .18 * size);
      const attachment = tree.height * .91 * heightScale;
      place('0-vine', spriteRegion(vine, frame), MOSS,
        tree.radius * .37 - vine.anchor[0], -attachment, vine.width, length, attachment * lean, swing * length);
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
