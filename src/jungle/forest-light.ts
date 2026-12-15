/** Reuse registered trunk feet to light the ground and its occupants together. */
import { hash, project, unproject, type Vec2 } from '../iso/math';
import { visible, type DrawCommand } from '../iso/render';
import { LandscapePatchAgent } from './agents/patch';
import { TILE } from './geometry';
import type { InfiniteWorld } from './infinite';
import { isGrove, patchRoots, treePerchHeight } from './patches';
import type { AtlasManifest } from './scene';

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

/** The angled light shifts the shadow slightly down and right of the trunk.
 * A receiver uses the same footprint, independent of camera pan, zoom or DPR. */
function footprint(tree: Crown) {
  const delta = unproject({ x: tree.height * .32, y: tree.height * .11 }, TILE);
  return { x: tree.x + delta.x, y: tree.y + delta.y, radius: tree.radius * 1.88 };
}

/** A small fixed tint set keeps the Canvas cache independent of travel distance. */
export function inShade(crowns: readonly Crown[], x: number, y: number): boolean {
  for (const tree of crowns) {
    if (Math.abs(tree.x - x) > 2 || Math.abs(tree.y - y) > 2) continue;
    const shade = footprint(tree);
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

/** Feet meet the ground within the broader existing soft shadow. */
export function footContact(view: ForestView, id: string, x: number, y: number, size: number) {
  stamp(view, 'foot/' + id, 'shadow', view.screen(x, y), 31 * size, 10 * size, 206, x + y, 1.08);
}

/** The shadow lies over litter and water plants but beneath moving foam. A
 * separate low bank of vapor shares the depth sort with trunks and animals. */
export function drawForestLight(view: ForestView, crowns: readonly Crown[]) {
  const { world, screen } = view;
  for (const tree of crowns) {
    const shadow = footprint(tree);
    const center = screen(shadow.x, shadow.y);
    const depth = tree.x + tree.y;
    const root = screen(tree.x, tree.y);
    // Diffuse ambient occlusion fills the gaps between overlapping crowns.
    stamp(view, 'understory/' + tree.id, 'shadow', root,
      tree.radius * 6, tree.radius * 3, 127, depth, .96);
    stamp(view, 'canopy/' + tree.id, 'stream-shade', center, 2 * shadow.radius, shadow.radius,
      world.weather === 'sun' ? 125 : 96, depth, .97);
    stamp(view, 'contact/' + tree.id, 'shadow', root,
      tree.radius * 1.44, tree.radius * .54, 244, depth, 1.05);
  }
  for (const path of world.rivers) {
    for (let i = 1; i < path.points.length; i += 2) {
      const p = path.points[i]!;
      if (!world.tileAt(p.x, p.y)) continue;
      const density = hash(Math.floor(p.x), Math.floor(p.y), world.seed);
      const center = screen(p.x, p.y);
      center.y -= (49 + 23 * density) * view.scale;
      stamp(view, 'mist/' + path.id + '/' + i, 'volcano-smoke', center,
        424, 165, Math.round((.66 + density * .55) * (world.weather === 'rain' ? 144 : 81)), p.x + p.y, 2);
    }
  }
}
