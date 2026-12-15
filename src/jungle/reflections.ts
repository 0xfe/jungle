/** Ripple-broken images of nearby crowns and sky on the streamed water surface. */
import { hash, lerp, unproject, type Vec2 } from '../iso/math';
import type { Region } from '../iso/render';
import type { Crown, ForestView } from './forest-light';
import { TILE } from './geometry';
import type { InfiniteWorld } from './infinite';
import type { AnimalContact } from './animal-contacts';
import { LEAF_TIP, streamBoughs } from './stream-study';
import { TerrainKind } from './terrain';

/** The full extent of a stroke, before a passing wave contracts its ends. */
interface Stroke extends Vec2 {
  id: string;
  width: number;
  height: number;
  phase: number;
  region?: Region;
  trunk?: boolean;
}

/** Keep only the current set per world. Streaming replaces the active river array. */
const cache = new WeakMap<InfiniteWorld, {
  rivers: InfiniteWorld['rivers'];
  crowns: readonly Crown[];
  study: boolean;
  shade: Region;
  strokes: Stroke[];
}>();

/** Reject the whole fragment at the shallows. Check the corners too, leaving a
 * buffer between each short strip and the actual, piecewise-linear shoreline. */
function submerged(world: InfiniteWorld, stroke: Stroke): boolean {
  const { x, y, width, height } = stroke;
  const deep = (u: number, v: number) => world.tileAt(u, v)?.materialAt(u, v) === TerrainKind.Deep;
  if (!deep(x, y)) return false;
  const dy = height / (2 * TILE.height), steps = Math.ceil(width / 16);
  for (let i = 0; i <= steps; i++) {
    const dx = (i / steps - .5) * width / TILE.width;
    if (!deep(x + dx - dy, y - dx - dy) || !deep(x + dx + dy, y - dx + dy)) return false;
  }
  return true;
}

/** Project each crown down from its own trunk. Reuse the dappled shade mask in
 * horizontal slices so the silhouette retains holes and a soft, irregular edge. */
function mirror(world: InfiniteWorld, strokes: Stroke[], shade: Region, crown: Crown, trunk = true) {
  const { x, y, height, radius, id } = crown;
  const key = Math.floor(hash(Math.floor(x * 32), Math.floor(y * 32), world.seed) * 0x7fffffff);
  const rows = 10, step = radius * .14, h = shade.height / rows;
  // Negative rows suggest the narrow trunk between a bank and the reflected
  // canopy. A dangling branch has no such vertical support at its tip.
  const trunkRows = trunk ? Math.max(0, Math.floor((height - rows * step / 2) / step)) : 0;
  for (let i = -trunkRows; i < rows; i++) {
    const phase = hash(i, 0, key) * Math.PI * 2;
    const offset = unproject({
      x: (hash(i, 1, key) - .5) * radius * (i < 0 ? .18 : .48),
      y: height + (i - (rows - 1) / 2 + hash(i, 4, key) * .32) * step,
    }, TILE);
    const stroke: Stroke = {
      x: x + offset.x, y: y + offset.y, id: 'reflection/' + id + '/' + i, phase,
      width: radius * (i < 0 ? .22 + .28 * hash(i, 2, key) : .96 + hash(i, 2, key)),
      height: step * (.5 + hash(i, 3, key) * .56), trunk: i < 0,
    };
    if (!submerged(world, stroke)) continue;
    const source = i < 0 ? rows / 2 : rows - i - 1;
    stroke.region = { ...shade, y: shade.y + source * h, height: h };
    strokes.push(stroke);
  }
}

/** Sample the true channel rather than filling every wet tile with parallel lines. */
function sky(world: InfiniteWorld, strokes: Stroke[]) {
  for (const path of world.rivers) for (let i = 1; i < path.points.length; i++) {
    const a = path.points[i - 1]!, b = path.points[i]!;
    const key = Math.floor(hash(Math.floor(a.x * 32), Math.floor(a.y * 32), world.seed) * 0x7fffffff);
    for (let j = 0; j < 8; j++) {
      const t = hash(j, 0, key);
      const stroke = {
        x: lerp(a.x, b.x, t) + (hash(j, 1, key) - .5) * path.width,
        y: lerp(a.y, b.y, t) + (hash(j, 2, key) - .5) * path.width,
        id: 'reflection/sky/' + path.id + '/' + i + '/' + j,
        width: 6 + hash(j, 3, key) * 28, height: 1 + hash(j, 4, key) * 1.7,
        phase: hash(j, 5, key) * Math.PI * 2,
      };
      if (submerged(world, stroke)) strokes.push(stroke);
    }
  }
}

/** Wet tests and slicing run only when streamed membership or the study changes. */
function prepare(view: ForestView, crowns: readonly Crown[], study: boolean) {
  const { world, atlas } = view;
  const shade = atlas.sprites['stream-shade']!.frames[0]!;
  const prior = cache.get(world);
  if (prior?.rivers === world.rivers && prior.crowns === crowns && prior.study === study && prior.shade === shade) {
    return prior.strokes;
  }
  const strokes: Stroke[] = [];
  sky(world, strokes);
  for (const crown of crowns) mirror(world, strokes, shade, crown);
  // The hanging leaves sit above the drop target, far from the trunk's ground anchor.
  if (study) for (const bough of streamBoughs(world)) {
    const rise = (bough.root.x - bough.water.x + bough.root.y - bough.water.y) * TILE.height / 2;
    mirror(world, strokes, shade, {
      ...bough.water, height: -LEAF_TIP.y - rise, radius: 31, id: 'bough/' + bough.path.id,
    }, false);
  }
  cache.set(world, { rivers: world.rivers, crowns, study, shade, strokes });
  return strokes;
}

/** Reflect sky behind leaves, both below pads, floating debris and contact rings.
 * Width and brightness change inside a fixed footprint, keeping the banks clear. */
export function drawReflections(view: ForestView, crowns: readonly Crown[], study = false, disturbances: readonly AnimalContact[] = []): void {
  const { world, scale, screen, time, commands } = view;
  if (!world.settings.water) return;
  // Cloud cover suppresses sun glints and breaks up the dark image of the
  // canopy. Keep a diffuse sky contribution even in a heavy shower.
  const { light, rain } = world.climate.at(time);
  const skyLight = .24 + .76 * light;
  for (const s of prepare(view, crowns, study)) {
    const p = screen(s.x, s.y);
    const full = s.width * scale, height = s.height * scale;
    if (p.x + full / 2 < 0 || p.x - full / 2 > view.width || p.y + height / 2 < 0 || p.y - height / 2 > view.height) continue;
    const wave = .5 + .5 * Math.sin(s.phase + time * (1 + .14 * s.phase));
    // A hoof breaks nearby glints. Contract inside the tested footprint, so a
    // disturbance cannot push a reflection out onto dry land.
    let intact = 1;
    for (const hit of disturbances) {
      const distance = Math.hypot(s.x - hit.x, s.y - hit.y);
      const age = time - hit.time;
      const crest = .13 * Math.sqrt(age / 1.1);
      const strength = Math.max(0, 1 - Math.abs(distance - crest) / .1) * (1 - age / 1.1);
      intact = Math.min(intact, 1 - .86 * strength);
    }
    const width = full * intact * (s.region ? .8 + .2 * wave : .4 + .6 * wave);
    const shade = (s.trunk ? .48 : 1) * (84 + 68 * wave) * (1 - .54 * rain);
    commands.push({
      id: s.id, x: p.x - width / 2, y: p.y - height / 2, width, height,
      layer: s.region ? .42 : .4, depth: s.x + s.y, region: s.region,
      color: s.region ? [255, 255, 255, Math.round(shade)]
        : [182, 236, 224, Math.round(skyLight * (10 + 64 * wave))],
    });
    // A passing crest catches a narrower, brighter sliver inside the sky stroke.
    if (!s.region && wave > .8 && light > 0) commands.push({
      id: s.id + '/crest', x: p.x - width * .16, y: p.y - height / 2, width: width * .32, height: scale,
      layer: .41, depth: s.x + s.y, color: [235, 253, 232, Math.round(light * (wave - .8) * 465)],
    });
  }
}
