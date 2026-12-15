/** Deterministic stream landmarks and events shared by the picture and the sound planner. */
import { CONFIG } from '../config';
import { clamp, hash, lerp, unproject, type Vec2 } from '../iso/math';
import { LandscapePatchAgent } from './agents/patch';
import { TILE } from './geometry';
import type { InfiniteWorld } from './infinite';
import type { RiverPath } from './rivers';
import { TerrainKind } from './terrain';

/** Contact position and timestamp belong to the water, independent of display cadence. */
export interface StreamImpact extends Vec2 {
  id: string;
  time: number;
}

/** A dry bank anchor and the water directly below the hanging leaf. */
export interface StreamBough {
  path: RiverPath;
  root: Vec2;
  water: Vec2;
  flip: boolean;
  key: number;
}

/** Logical pixel registration in the bough artwork, measured from its foot. */
export const LEAF_TIP = { x: 148, y: -57 };

/** Use the river's middle station, also used by riverLandmark. Try both banks.
 * A small vertical offset puts the tree in front of the water in painter order.
 * Skip wide channels or ponds when there is no suitable dry root within reach. */
function findBough(world: InfiniteWorld, path: RiverPath): StreamBough | undefined {
  const mid = Math.floor(path.points.length / 2);
  const center = path.points[mid]!;
  // An existing crown can hide the contact or the trunk. Try a neighboring
  // stretch of the same channel before accepting partial cover.
  let fallback: StreamBough | undefined;
  for (const t of [0, -.36, .36, -.55, .55]) {
    const next = path.points[mid + Math.sign(t)]!;
    const water = { x: lerp(center.x, next.x, Math.abs(t)), y: lerp(center.y, next.y, Math.abs(t)) };
    const candidate = anchorBough(world, path, water);
    if (!candidate) continue;
    fallback ??= candidate;
    if (!covered(world, water) && !covered(world, candidate.root)) return candidate;
  }
  return fallback;
}

/** Test the projected crown silhouette against a small opening at the bank. */
function covered(world: InfiniteWorld, point: Vec2): boolean {
  for (const patch of world.agents) {
    if (!(patch instanceof LandscapePatchAgent)) continue;
    for (const tree of patch.supports) {
      const x = tree.x - point.x, y = tree.y - point.y;
      const depth = (x + y) * TILE.height / 2;
      if (depth > 0 && depth < (tree.height ?? 100) && Math.abs(x - y) * TILE.width / 2 < 41) return true;
    }
  }
  return false;
}

/** The tip has a fixed horizontal reach. Look for a dry foot below its height. */
function anchorBough(world: InfiniteWorld, path: RiverPath, water: Vec2): StreamBough | undefined {
  const surface = world.tileAt(water.x, water.y);
  if (!surface || surface.materialAt(water.x, water.y) < TerrainKind.Shallow) return;
  for (const rise of [16, 26, 36]) {
    for (const flip of [false, true]) {
      const offset = unproject({ x: flip ? LEAF_TIP.x : -LEAF_TIP.x, y: rise }, TILE);
      const root = { x: water.x + offset.x, y: water.y + offset.y };
      const tile = world.tileAt(root.x, root.y);
      if (!tile || tile.fieldAt(root.x, root.y, 0) < .025) continue;
      const key = Math.floor(hash(Math.floor(water.x), Math.floor(water.y), world.seed) * 0x7fffffff);
      return { path, water, root, flip, key };
    }
  }
}

/** The active river list is replaced on streaming changes. Never retain visited sites. */
const boughCache = new WeakMap<InfiniteWorld, { paths: readonly RiverPath[]; boughs: StreamBough[] }>();

/** Resolve once for both consumers, using only the current active region. */
export function streamBoughs(world: InfiniteWorld): readonly StreamBough[] {
  const cached = boughCache.get(world);
  if (cached?.paths === world.rivers) return cached.boughs;
  const boughs: StreamBough[] = [];
  if (world.settings.plants > 0) {
    for (const path of world.rivers) {
      const bough = findBough(world, path);
      if (bough) boughs.push(bough);
    }
  }
  boughCache.set(world, { paths: world.rivers, boughs });
  return boughs;
}

/** An eastward pulse crosses the canopy. Jitter onset, strength and length per
 * interval, with zero velocity at the edges so that two still periods join. */
export function streamGust(seed: number, x: number, y: number, time: number): number {
  const period = CONFIG.streamStudy.gustInterval;
  const local = time - .44 * (x - y) - .14 * (x + y);
  const index = Math.floor(local / period);
  const duration = 4 + hash(index, 1, seed) * 3;
  const start = (period - duration) * hash(index, 2, seed);
  const t = clamp((local - index * period - start) / duration, 0, 1);
  if (t === 0 || t === 1) return 0;
  return Math.sin(Math.PI * t) ** 2 * (.66 + .34 * hash(index, 3, seed));
}

/** Return the adjacent candidate impacts. A ring can outlive its scheduling
 * interval, and a forming drop may belong to the next one. No timer is mutated. */
export function streamDrops(bough: StreamBough, time: number): StreamImpact[] {
  const interval = CONFIG.streamStudy.dripInterval;
  const slot = Math.floor(time / interval);
  const drops: StreamImpact[] = [];
  for (let i = Math.max(0, slot - 1); i <= slot + 1; i++) {
    const at = (i + .15 + .7 * hash(i, 5, bough.key)) * interval;
    if (at > time + 1 || at < time - 2) continue;
    drops.push({ ...bough.water, id: bough.path.id + '/drop/' + i, time: at });
  }
  return drops;
}

/** Spatialize the moving rustle and the distributed rush of a local reach.
 * Weight by segment length so adding more vertices doesn't raise the volume.
 * Nearby sections with a faster current carry farther than slow distant ones. */
export function sampleStream(world: InfiniteWorld, x: number, y: number, time: number) {
  const radius = CONFIG.audio.radius;
  let level = 0, pan = 0;
  for (const path of world.rivers) {
    for (let i = 1; i < path.points.length; i++) {
      const a = path.points[i - 1]!, b = path.points[i]!;
      const dx = (a.x + b.x) / 2 - x, dy = (a.y + b.y) / 2 - y;
      const d = Math.hypot(dx, dy);
      if (d >= radius) continue;
      const length = path.lengths[i]! - path.lengths[i - 1]!;
      const gain = length * path.speed * (1 - d / radius) ** 2;
      level += gain;
      pan += gain * clamp((dx - dy) / 3, -1, 1);
    }
  }
  const left = streamGust(world.seed, x - 1, y + 1, time);
  const right = streamGust(world.seed, x + 1, y - 1, time);
  const impacts: StreamImpact[] = [];
  for (const bough of streamBoughs(world)) {
    if (Math.hypot(bough.water.x - x, bough.water.y - y) >= radius) continue;
    for (const impact of streamDrops(bough, time)) {
      if (impact.time <= time && time - impact.time <= .25) impacts.push(impact);
    }
  }
  return {
    water: clamp(level * .65, 0, 1), waterPan: level ? pan / level : 0,
    gust: (left + right) / 2, gustPan: (right - left) / (left + right + .1), impacts,
  };
}
