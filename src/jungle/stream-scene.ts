/** Presentation for the after-rain study. All anchors are in the streamed world. */
import { clamp, hash, lerp, type Vec2 } from '../iso/math';
import { quadBounds } from '../iso/quad';
import { color, visible, type Color, type DrawCommand } from '../iso/render';
import { rootedQuad } from '../iso/sprite-geometry';
import type { InfiniteWorld } from './infinite';
import type { LandscapePiece } from './patches';
import type { AtlasManifest } from './scene';
import { LEAF_TIP, streamBoughs, streamDrops, streamGust, type StreamBough } from './stream-study';
import { TerrainKind } from './terrain';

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
const SHADE = { leaves: [47, 113, 77], wood: [151, 177, 191], petals: .16 } as const;
const OPEN = { leaves: [116, 169, 80], wood: [220, 228, 204], petals: .24 } as const;

/** Common draw state for one frame. */
interface StreamView {
  world: InfiniteWorld;
  atlas: AtlasManifest;
  time: number;
  scale: number;
  width: number;
  height: number;
  screen: (x: number, y: number) => Vec2;
  commands: DrawCommand[];
}

/** One mask shared across banks. Only the shape and opacity move with the breeze. */
function mask(view: StreamView, name: string, id: string, p: Vec2, width: number, height: number, opacity: number) {
  const w = width * view.scale, h = height * view.scale;
  const box = { x: p.x - w / 2, y: p.y - h / 2, width: w, height: h };
  if (!visible(box, view.width, view.height)) return;
  view.commands.push({ ...box, id, region: view.atlas.sprites[name]!.frames[0], layer: 1, depth: 0,
    color: [255, 255, 255, Math.round(255 * opacity)] });
}

/** Small specular marks and the hanging water bead use the same solid quad path. */
function mark(view: StreamView, id: string, p: Vec2, width: number, height: number, tint: Color, layer: number) {
  const w = width * view.scale, h = height * view.scale;
  view.commands.push({ id, x: p.x - w / 2, y: p.y - h / 2, width: w, height: h, color: tint, layer, depth: 0 });
}

/** Dapple the actual banks, leaving gaps down the middle of the river. */
function drawBanks(view: StreamView) {
  const { world, screen, time, scale } = view;
  for (const bank of world.bankCover) {
    const p = screen(bank.x, bank.y);
    if (p.x < -150 * scale || p.x > view.width + 150 * scale ||
        p.y < -90 * scale || p.y > view.height + 90 * scale) continue;
    const key = hash(Math.floor(bank.x * 16), Math.floor(bank.y * 16), world.seed);
    const gust = streamGust(world.seed, bank.x, bank.y, time);
    const center = { x: p.x + gust * 22 * scale, y: p.y - gust * 4 * scale };
    mask(view, 'stream-shade', 'shade/' + bank.id, center, 150 + key * 91, 82 + key * 58, .31 + key * .27);
    if (key > .43 && world.weather === 'sun') {
      mask(view, 'stream-light', 'light/' + bank.id, center, 195, 130, .29 + gust * .29);
    }
  }
}

/** Highlights break up the smooth current without adding agent state. */
function drawGlints(view: StreamView, bough: StreamBough) {
  const { world, time, screen } = view;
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
      color('#fff9c1', gleam * (world.weather === 'sun' ? .58 : .22)), 1.3);
  }
}

/** Pixel arcs spread in a foreshortened circle, drifting with the local current. */
function drawRing(view: StreamView, bough: StreamBough, id: string, age: number) {
  const { world, screen } = view;
  const { water, path } = bough;
  const t = age / 1.65;
  if (t >= 1) return;
  const radius = .012 + .18 * Math.sqrt(t);
  const next = path.points[13]!;
  const travel = path.speed * age * .23 / Math.hypot(next.x - water.x, next.y - water.y);
  const x = lerp(water.x, next.x, travel), y = lerp(water.y, next.y, travel);
  const count = Math.ceil(radius * 330);
  for (let i = 0; i < count; i++) {
    const angle = Math.PI * 2 * i / count;
    const px = x + Math.cos(angle) * radius, py = y + Math.sin(angle) * radius;
    const tile = world.tileAt(px, py);
    if (!tile || tile.materialAt(px, py) < TerrainKind.Shallow) continue;
    const alpha = (1 - t) * (.68 + .25 * Math.sin(angle * 4 + age));
    mark(view, id + '/ring/' + i, screen(px, py), 2.6, 1.2, color('#d3ffe7', alpha), 1.4);
  }
}

/** A bead collects on the end of the leaf, releases, then accelerates to impact. */
function drawDrops(view: StreamView, bough: StreamBough, tip: Vec2) {
  const { time, screen } = view;
  const target = screen(bough.water.x, bough.water.y);
  for (const drop of streamDrops(bough, time)) {
    const age = time - drop.time;
    if (age >= 0) {
      drawRing(view, bough, drop.id, age);
      continue;
    }
    const fall = clamp(1 + age / .34, 0, 1) ** 2;
    const size = clamp((age + 1) / .66, 0, 1);
    const p = { x: lerp(tip.x, target.x, fall), y: lerp(tip.y, target.y, fall) };
    mark(view, drop.id, p, 2.6 * size, (3 + 4 * fall) * size, color('#d9fff4', .92), 2.1);
  }
}

/** Draw the rooted overhang at its true depth. Shade floats below the branch
 * and above the bank. Water contacts stay underneath foreground silhouettes. */
export function composeStream(view: StreamView): void {
  const { world, atlas, scale, screen, time } = view;
  drawBanks(view);
  for (const bough of streamBoughs(world)) {
    const { root, flip, path } = bough;
    const base = screen(root.x, root.y);
    const gust = streamGust(world.seed, root.x, root.y, time);
    const lean = .052 * gust + .004 * Math.sin(time * 1.7 + bough.key);
    const s = atlas.sprites['stream-bough']!;
    const corners = rootedQuad(base, s.width, s.height, s.anchor, scale, scale, lean, flip);
    const box = quadBounds(corners);
    if (visible(box, view.width, view.height)) {
      view.commands.push({ ...box, corners, flip, id: 'bough/' + path.id,
        layer: 2, depth: root.x + root.y, region: s.frames[0], color: [220, 234, 248, 255] });
    }
    const tip = { x: base.x + ((flip ? -1 : 1) * LEAF_TIP.x - LEAF_TIP.y * lean) * scale,
      y: base.y + LEAF_TIP.y * scale };
    mask(view, 'shadow', 'root/' + path.id, base, 130, 49, .94);
    mask(view, 'stream-shade', 'crown/' + path.id,
      { x: lerp(base.x, tip.x, .6) + 37 * gust * scale, y: base.y - 4 * scale }, 360, 132, .62 - .29 * gust);
    // A shifting gap through the crown brings out a warm patch on the water.
    if (world.weather === 'sun') {
      const p = screen(bough.water.x, bough.water.y);
      mask(view, 'stream-light', 'glade/' + path.id, {
        x: p.x + (48 + gust * 45) * scale, y: p.y + 2 * scale,
      }, 241, 127, .27 + gust * .31);
    }
    drawGlints(view, bough);
    drawDrops(view, bough, tip);
  }
}
