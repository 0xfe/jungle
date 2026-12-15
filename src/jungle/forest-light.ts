/** Reuse registered trunk feet to light the ground and its occupants together. */
import { hash, project, unproject, type Vec2 } from '../iso/math';
import { visible, type DrawCommand } from '../iso/render';
import { LandscapePatchAgent } from './agents/patch';
import { TILE } from './geometry';
import type { InfiniteWorld } from './infinite';
import { isGrove, patchRoots, treePerchHeight } from './patches';
import type { AtlasManifest } from './scene';
import { sampleWeather, windResponse } from './weather';

/** One frame's shared projection and painter list. */
export interface ForestView {
  world: InfiniteWorld;
  atlas: AtlasManifest;
  screen: (x: number, y: number) => Vec2;
  commands: DrawCommand[];
  width: number;
  height: number;
  scale: number;
  time: number;
  /** Only the single-frame compositor supplies this cache. A long-lived view
   * may change its clock between calls and deliberately leaves it unset. */
  footprints?: Map<Crown, ReturnType<typeof projectCrown>>;
}

/** Ground position in tiles. Height and half-width in logical pixels. */
export interface Crown extends Vec2 {
  height: number;
  radius: number;
  id: string;
}

/** The stream replaces the agent list whenever it rebuilds the active region. */
const cache = new WeakMap<InfiniteWorld['agents'], readonly Crown[]>();

/** Only retained trees cast shadows. Use the same registration as perching animals. */
export function forestCrowns(world: InfiniteWorld): readonly Crown[] {
  const cached = cache.get(world.agents);
  if (cached) return cached;
  const crowns: Crown[] = [];
  for (const patch of world.agents) {
    if (!(patch instanceof LandscapePatchAgent)) continue;
    for (const [index, piece] of patch.pieces.entries()) {
      if (!isGrove(piece.style)) continue;
      for (const [part, root] of patchRoots(piece.variant).entries()) {
        if (!(piece.trees & (1 << part))) continue;
        const height = treePerchHeight(root) * piece.scale;
        crowns.push({
          x: piece.x + root.x * piece.scale, y: piece.y + root.y * piece.scale,
          id: `${patch.id}:${index}:${part}`, height, radius: 20 * piece.scale + height * .22,
        });
      }
    }
  }
  cache.set(world.agents, crowns);
  return crowns;
}

/** Shared trunk shear. Use screen-horizontal wind even for mirrored artwork. */
export function crownLean(response: number): number {
  return .082 * response;
}

/** Water load lowers the crown while its foot stays planted. */
export function crownScaleY(wetness: number): number {
  return 1 - .041 * wetness;
}

/** The same displacement that moves a crown also shifts its cast shadow.
 * Receivers use this footprint independently of camera pan, zoom and DPR. */
function footprint(tree: Crown, view: ForestView) {
  const cached = view.footprints?.get(tree);
  if (cached) return cached;
  const result = projectCrown(tree, view);
  view.footprints?.set(tree, result);
  return result;
}

/** Resolve each nearby crown once for the current weather and presentation time. */
function projectCrown(tree: Crown, view: ForestView) {
  const { world, time } = view;
  const { wetness, light, gust, wind, dusk } = sampleWeather(world, tree.x, tree.y, time, tree.height);
  const height = tree.height * crownScaleY(wetness);
  const lean = crownLean(wind);
  const reach = height * (1 + .9 * dusk);
  const delta = unproject({ x: reach * .32 + height * lean, y: reach * .11 }, TILE);
  return { x: tree.x + delta.x, y: tree.y + delta.y, radius: tree.radius * 1.88, light, gust };
}

/** A small fixed tint set keeps the Canvas cache independent of travel distance. */
export function inShade(crowns: readonly Crown[], x: number, y: number, view: ForestView): boolean {
  for (const tree of crowns) {
    if (Math.abs(tree.x - x) > 2 || Math.abs(tree.y - y) > 2) continue;
    const shade = footprint(tree, view);
    const p = project({ x: x - shade.x, y: y - shade.y }, TILE);
    // The edge of the mask feathers out. Use its denser core for coat and bark color.
    if (p.x * p.x + 4 * p.y * p.y < .58 * shade.radius * shade.radius) return true;
  }
  return false;
}

/** Place a shared, feathered mask over a ground anchor. */
function stamp(view: ForestView, id: string, name: string, center: Vec2, width: number,
  height: number, alpha: number, depth: number, layer: number) {
  const w = width * view.scale, h = height * view.scale;
  const box = { x: center.x - w / 2, y: center.y - h / 2, width: w, height: h };
  if (!visible(box, view.width, view.height)) return;
  view.commands.push({ ...box, id, layer, depth, region: view.atlas.sprites[name]!.frames[0],
    color: name === 'volcano-smoke' ? [188, 242, 255, alpha] : [255, 255, 255, alpha] });
}

/** The shadow lies over litter and water plants but beneath moving foam. A
 * separate low bank of vapor shares the depth sort with trunks and animals. */
export function drawForestLight(view: ForestView, crowns: readonly Crown[]) {
  const { world, screen, time, scale } = view;
  for (const tree of crowns) {
    const root = screen(tree.x, tree.y);
    const margin = (3 * tree.radius + 22) * scale;
    if (root.x < -margin || root.x > view.width + margin ||
        root.y < -margin || root.y > view.height + margin) continue;
    const shadow = footprint(tree, view);
    const center = screen(shadow.x, shadow.y);
    const depth = tree.x + tree.y;
    const { light, gust } = shadow;
    // Diffuse ambient occlusion fills the gaps between overlapping crowns.
    stamp(view, 'understory/' + tree.id, 'shadow', root,
      tree.radius * 6, tree.radius * 3, 127, depth, .96);
    stamp(view, 'canopy/' + tree.id, 'stream-shade', center, 2 * shadow.radius, shadow.radius,
      Math.round(55 + 70 * light - 23 * gust), depth, .97);
    // A turning crown exposes a warm gap at the back of its shadow.
    if (light * gust > .04) {
      stamp(view, 'sunbreak/' + tree.id, 'stream-light', {
        x: 1.45 * root.x - .45 * center.x, y: root.y - .23 * shadow.radius * scale,
      }, 1.8 * shadow.radius, .94 * shadow.radius, Math.round(95 * light * gust), depth, .98);
    }
    stamp(view, 'contact/' + tree.id, 'shadow', root,
      tree.radius * 1.44, tree.radius * .54, 244, depth, 1.05);
  }
  for (const path of world.rivers) {
    for (let i = 1; i < path.points.length; i += 2) {
      const p = path.points[i]!;
      if (!world.tileAt(p.x, p.y)) continue;
      const density = hash(Math.floor(p.x), Math.floor(p.y), world.seed);
      const center = screen(p.x, p.y);
      if (center.x < -264 * scale || center.x > view.width + 264 * scale ||
          center.y < -90 * scale || center.y > view.height + 170 * scale) continue;
      // Vapor follows the air after the crowns move, then lifts and disperses
      // as intercepted water evaporates. Depth remains fixed at this bank.
      const { wetness } = sampleWeather(world, p.x, p.y, time);
      const wind = windResponse(world, p.x, p.y, time, .72);
      const drift = Math.sin(time * .22 + 6 * density);
      center.x += (33 * wind + 11 * drift) * scale;
      center.y -= (56 + 16 * density - 17 * wetness + 5 * drift) * scale;
      const opacity = (52 + 112 * wetness) * (1 - .36 * Math.abs(wind));
      stamp(view, 'mist/' + path.id + '/' + i, 'volcano-smoke', center,
        424, 145 + 35 * wetness, Math.round((.66 + density * .55) * opacity), p.x + p.y, 2);
    }
  }
}
