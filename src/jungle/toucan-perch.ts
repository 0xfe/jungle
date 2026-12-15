/** A small load-bearing fork on each retained perch, including unoccupied ones. */
import { hash, lerp, type Vec2 } from '../iso/math';
import { quadBounds, type QuadCorners } from '../iso/quad';
import { spriteRegion, visible, type Color } from '../iso/render';
import { ToucanAgent } from './agents/wildlife';
import { VolcanicWildlifeAgent } from './agents/volcanic-wildlife';
import { crownLean, crownScaleY, type Crown, type ForestView } from './forest-light';
import { sampleWeather } from './weather';

/** Collect only active branch deflections. A landing moves the bird and both
 * feet with the same wood. Empty branches survive the bird's departure. */
export function drawToucanPerches(view: ForestView, crowns: readonly Crown[]): void {
  const { world, time, scale } = view;
  const loaded: ToucanAgent[] = [];
  for (const record of world.agents) {
    const a = record instanceof VolcanicWildlifeAgent ? record.animal : record;
    if (a instanceof ToucanAgent && a.perchDip(time)) loaded.push(a);
  }

  function draw(id: string, root: Vec2, height: number, garden = false) {
    const x = root.x + .17, y = root.y;
    const point = view.screen(x, y);
    if (point.x < -36 * scale || point.x > view.width + 36 * scale ||
        point.y < (height - 48) * scale || point.y > view.height + (height + 12) * scale) return;
    const bird = loaded.find(a => a.x === x && a.y === y);
    const dip = bird?.perchDip(time) ?? 0;
    const foot = view.screen(root.x, root.y);
    const air = sampleWeather(world, root.x, root.y, time, height);
    const variation = hash(Math.floor(root.x * 256), Math.floor(root.y * 256), world.seed);
    // Embed the thick end inside the moving crown. The narrow lip stays at
    // the simulation ledge, wide enough for both toes at all 16 headings.
    const lift = height * (.73 + variation * .12) * (garden ? 1 : crownScaleY(air.wetness));
    const ax = foot.x + (garden ? 0 : lift * crownLean(air.wind)) * scale;
    const ay = foot.y - lift * scale;
    const by = point.y + (dip - height) * scale;
    const bx = point.x - 6 * scale, tip = point.x + (5 + variation * 5) * scale;
    const knee = hash(Math.floor(root.x * 256), Math.floor(root.y * 256), world.seed + 1);
    const kx = lerp(ax, bx, .36 + knee * .34), ky = lerp(ay, by, .7 - knee * .27);
    const depth = x + y - .001;
    function strip(suffix: string, corners: QuadCorners, color: Color) {
      const box = quadBounds(corners);
      if (visible(box, view.width, view.height)) {
        view.commands.push({ ...box, corners, id: 'perch/' + id + '/' + suffix, layer: 2, depth, color });
      }
    }
    strip('base', [
      { x: ax - scale, y: ay }, { x: kx - scale, y: ky - scale },
      { x: ax + 2 * scale, y: ay + 2 * scale }, { x: kx + 1.7 * scale, y: ky + scale },
    ], [67, 56, 35, 255]);
    strip('fork', [
      { x: kx - scale, y: ky - scale }, { x: bx - scale, y: by - scale },
      { x: kx + 1.7 * scale, y: ky + scale }, { x: bx + scale, y: by + 2 * scale },
    ], [93, 71, 41, 255]);
    strip('bark', [
      { x: bx - scale, y: by - scale }, { x: tip, y: by - 2 * scale },
      { x: bx, y: by + 3 * scale }, { x: tip, y: by },
    ], [72, 53, 39, 255]);
    strip('moss', [
      { x: bx, y: by - scale }, { x: tip, y: by - 2 * scale },
      { x: bx, y: by + .6 * scale }, { x: tip, y: by - 1.5 * scale },
    ], [154, 141, 73, 255]);
    // A tuft of leaves overlaps the join with the host's painted foliage.
    const sprig = view.atlas.sprites[knee > .5 ? 'accent-low-fern' : 'accent-broadleaf']!;
    const width = (18 + knee * 10) * scale, heightPx = (12 + 6 * variation) * scale;
    view.commands.push({ id: 'perch/' + id + '/sprig', layer: 2, depth,
      x: ax - width * .5, y: ay - heightPx * .74, width, height: heightPx,
      region: spriteRegion(sprig, Math.floor(knee * 16)), color: [136, 182, 126, 255] });
  }

  for (const tree of crowns) draw(tree.id, tree, tree.height);
  for (const [id, plants] of world.gardenPlants) {
    for (const [i, plant] of plants.entries()) {
      if (plant.kind === 'tree') draw(id + '/' + i, plant, plant.scale * 90, true);
    }
  }
}
