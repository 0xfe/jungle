/** Presentation for the after-rain study. All anchors are in the streamed world. */
import { hash, lerp, type Vec2 } from '../iso/math';
import { quadBounds } from '../iso/quad';
import { color, visible, type Color } from '../iso/render';
import { crownLean, type ForestView } from './forest-light';
import { rootedQuad } from '../iso/sprite-geometry';
import type { InfiniteWorld } from './infinite';
import type { LandscapePiece } from './patches';
import { LEAF_TIP, streamBoughs, type StreamBough } from './stream-study';
import { sampleWeather } from './weather';

/** Keep a small palette of fixed tints for the Canvas cache. Judge depth against
 * the closest channel, so a tree keeps its color as the camera moves. */
export function bankPalette(world: InfiniteWorld, piece: LandscapePiece) {
  let nearest = 25, nearBank = false;
  for (const path of world.rivers) {
    for (const p of path.points) {
      const dx = piece.x - p.x, dy = piece.y - p.y;
      const d = dx * dx + dy * dy;
      if (d < nearest) {
        nearest = d;
        nearBank = dx + dy > 0;
      }
    }
  }
  if (nearest === 25) return;
  return nearBank ? SHADE : OPEN;
}

/** Blue-green understorey under the overhang, with a warmer opposite shore. */
export const SHADED_BARK = [151, 177, 191] as const;
const SHADE = { leaves: [54, 121, 76], wood: SHADED_BARK, petals: .16 } as const;
const OPEN = { leaves: [130, 178, 84], wood: [220, 228, 204], petals: .55 } as const;

/** One mask shared across banks. Only the shape and opacity move with the breeze. */
function mask(view: ForestView, name: string, id: string, p: Vec2, width: number, height: number, opacity: number) {
  if (opacity < .002) return;
  const w = width * view.scale, h = height * view.scale;
  const box = { x: p.x - w / 2, y: p.y - h / 2, width: w, height: h };
  if (!visible(box, view.width, view.height)) return;
  view.commands.push({ ...box, id, region: view.atlas.sprites[name]!.frames[0], layer: 1, depth: 0,
    color: [255, 255, 255, Math.round(255 * opacity)] });
}

/** Small specular marks use solid quads with fixed alpha per frame. */
function mark(view: ForestView, id: string, p: Vec2, width: number, height: number, tint: Color, layer: number) {
  const w = width * view.scale, h = height * view.scale;
  view.commands.push({ id, x: p.x - w / 2, y: p.y - h / 2, width: w, height: h, color: tint, layer, depth: 0 });
}

/** Dapple the actual banks, leaving gaps down the middle of the river. */
function drawBanks(view: ForestView) {
  const { world, screen, time, scale } = view;
  for (const bank of world.bankCover) {
    const p = screen(bank.x, bank.y);
    if (p.x < -150 * scale || p.x > view.width + 150 * scale ||
        p.y < -90 * scale || p.y > view.height + 90 * scale) continue;
    const key = hash(Math.floor(bank.x * 16), Math.floor(bank.y * 16), world.seed);
    const { light, gust, wind } = sampleWeather(world, bank.x, bank.y, time);
    const center = { x: p.x + wind * 22 * scale, y: p.y - gust * 4 * scale };
    // A soft bank edge under the moving study highlights.
    mask(view, 'stream-shade', 'shade/' + bank.id, center, 154 + key * 69, 92 + key * 32, (.12 + key * .22) * (.5 + .5 * light));
    if (key > .43) {
      mask(view, 'stream-light', 'light/' + bank.id, center, 195, 130, light * (.26 + gust * .29));
    }
  }
}

/** Highlights break up the smooth current without adding agent state. */
function drawGlints(view: ForestView, bough: StreamBough) {
  const { world, time, screen } = view;
  const { light } = world.climate.at(time);
  const { path, key } = bough;
  for (let i = 0; i < 64; i++) {
    const station = 10 + hash(i, 0, key) * 4;
    const index = Math.floor(station), f = station - index;
    const a = path.points[index]!, b = path.points[index + 1]!;
    const x = lerp(a.x, b.x, f) + (hash(i, 1, key) - .5) * path.width;
    const y = lerp(a.y, b.y, f) + (hash(i, 2, key) - .5) * path.width;
    const tile = world.tileAt(x, y);
    if (!tile || tile.fieldAt(x, y, 0) > -.024) continue;
    const gleam = Math.max(0, Math.sin(time * (1 + hash(i, 3, key)) + i * 3.7)) ** 4;
    if (gleam < .04) continue;
    const length = 2 + hash(i, 4, key) * 9;
    mark(view, 'glint/' + path.id + '/' + i, screen(x, y), length * gleam, 1,
      color('#fff9c1', gleam * (.08 + .5 * light)), 1.3);
  }
}

/**
 * Project the wet overhang about its fixed foot. The drip's attachment and
 * painted leaf share the exact same transform, including horizontal mirroring.
 */
function boughPose(view: ForestView, bough: StreamBough) {
  const { world, time, screen, scale } = view;
  const { root, flip } = bough;
  const base = screen(root.x, root.y);
  const { wetness, light, gust, wind } = sampleWeather(world, root.x, root.y, time, -LEAF_TIP.y);
  const lean = crownLean(wind) + .004 * Math.sin(time * 1.7 + bough.key);
  // The long, low branch yields more under the weight of rain than a trunk.
  const heightScale = scale * (1 - .085 * wetness);
  const rise = -LEAF_TIP.y * heightScale;
  const tip = { x: base.x + (flip ? -1 : 1) * LEAF_TIP.x * scale + rise * lean, y: base.y - rise };
  return { base, tip, lean, heightScale, wind, light, gust };
}

/** World-space weather at the foot determines the leaf position in this view. */
export function boughTip(view: ForestView, bough: StreamBough): Vec2 {
  return boughPose(view, bough).tip;
}

/** Draw the rooted overhang at its true depth. Shade floats below the branch
 * and above the bank. Water contacts stay underneath foreground silhouettes. */
export function composeStream(view: ForestView): void {
  const { world, atlas, scale, screen } = view;
  drawBanks(view);
  for (const bough of streamBoughs(world)) {
    const { root, flip, path } = bough;
    const { base, tip, lean, heightScale, wind, light, gust } = boughPose(view, bough);
    const s = atlas.sprites['stream-bough']!;
    const corners = rootedQuad(base, s.width, s.height, s.anchor, scale, heightScale, lean, flip);
    const box = quadBounds(corners);
    if (visible(box, view.width, view.height)) {
      view.commands.push({ ...box, corners, flip, id: 'bough/' + path.id,
        layer: 2, depth: root.x + root.y, region: s.frames[0], color: [220, 234, 248, 255] });
    }
    mask(view, 'shadow', 'root/' + path.id, base, 130, 49, .94);
    mask(view, 'stream-shade', 'crown/' + path.id,
      { x: lerp(base.x, tip.x, .6) + 37 * wind * scale, y: base.y - 4 * scale }, 360, 132, (.62 - .29 * gust) * (.55 + .45 * light));
    // A shifting gap through the crown brings out a warm patch on the water.
    if (light > 0) {
      const p = screen(bough.water.x, bough.water.y);
      mask(view, 'stream-light', 'glade/' + path.id, {
        x: p.x + (48 + wind * 45) * scale, y: p.y + 2 * scale,
      }, 241, 127, light * (.27 + gust * .31));
    }
    drawGlints(view, bough);
  }
}
