/** Streamed, indexed 3D terrain. One signed shore cut drives both the bed
 * and the translucent-looking surface, including tributaries and small ponds. */
import { clamp, hash, lerp, noise } from '../../iso/math';
import { Geometry, type Point } from '../../iso/three/geometry';
import type { Scene } from '../../iso/three/scene';
import { groundBlend } from '../ground-blend';
import type { ActiveChunk, InfiniteWorld } from '../infinite';
import { riverPaths, type RiverPath } from '../rivers';
import { CHUNK_SIZE, terrainFields, type TerrainFields, type TerrainTile } from '../terrain';
import { drawWaterMotion } from './terrain-motion';

/** Match the 2:1 orthographic projection. Wave crests are shaded in the fragment stage. */
const rise = 48 * Math.sqrt(6);
const up: Point = [0, 0, 1];
const surface = .002;

/** A patch owns geometry only while its simulation chunk remains active. */
interface Patch {
  land: Geometry;
  water: Geometry;
  scatter: Detail[];
}
interface Detail {
  mesh: Geometry;
  point: Point;
  radii: Point;
  rotation: Point;
  tint: Point;
}
const patches = new WeakMap<ActiveChunk, Patch>();

/** Shared half-tile vertices. At a shoreline the bed and land meet at exactly z=0. */
interface Sample {
  x: number;
  y: number;
  shore: number;
  ground: number;
  top?: number;
}

/** Match the actual ground triangles, then cut a sloping bank down to the water.
 * Ordinary land retains the exact height used to plant the feet of the wildlife. */
export function terrainElevation(tile: TerrainTile, x: number, y: number): number {
  const shore = tile.fieldAt(x, y, 0);
  return shore <= 0 ? Math.max(-.41, shore * 1.76) : Math.min(shore * 3, tile.heightAt(x, y) / rise);
}

/** Propagate channel velocity into adjacent water. The attenuation at the
 * bank and in ponds prevents a hard change to a stationary wave pattern. */
export function riverCurrent(paths: readonly RiverPath[], x: number, y: number): Point {
  let vx = 0, vy = 0, influence = 0;
  for (const path of paths) {
    const radius = 1.35 * path.width;
    for (let i = 1; i < path.points.length; i++) {
      const a = path.points[i - 1]!, b = path.points[i]!;
      const dx = b.x - a.x, dy = b.y - a.y, span = dx * dx + dy * dy;
      if (span === 0) continue;
      const t = clamp(((x - a.x) * dx + (y - a.y) * dy) / span, 0, 1);
      const d2 = (x - a.x - t * dx) ** 2 + (y - a.y - t * dy) ** 2;
      if (d2 >= radius * radius) continue;
      const weight = (1 - d2 / (radius * radius)) ** 2;
      const k = path.speed * weight / Math.sqrt(span);
      vx += dx * k;
      vy += dy * k;
      influence += weight;
    }
  }
  const scale = Math.max(1, influence);
  return [vx / scale, vy / scale, 1];
}

/** Moss, meadow, warm litter and dry grasses. Use scene-independent noise so
 * a panning camera never changes the color of a stationary patch. */
function pigment(f: TerrainFields, x: number, y: number, seed: number): Point {
  const value = groundBlend(f, x, y, seed);
  const forest = clamp(value - 3, 0, 1);
  const scrub = clamp(3 - value, 0, 1);
  const sun = noise(x * .87 + 15, y * .87, seed) - .5;
  const grain = noise(x * 1.65, y * 1.65, seed + 113) - .5;
  return [
    143 - 63 * forest + 42 * scrub + 42 * sun + 38 * grain,
    162 - 39 * forest - 16 * scrub + 47 * sun + 19 * grain,
    66 - 9 * forest + 10 * scrub + 16 * sun + 10 * grain,
  ];
}

/** The same normal at both copies of a chunk boundary, including after
 * eviction. Border neighbors are sampled from the original global field. */
function groundNormal(world: InfiniteWorld, x: number, y: number): Point {
  const height = (px: number, py: number) => {
    const tile = world.tileAt(px, py);
    const f = tile?.fieldsAt(px, py) ?? terrainFields(px, py, world.seed, world.settings);
    return f[0] < 0 ? Math.max(-.41, f[0] * 1.76) : Math.min(f[0] * 110, 7 + Math.max(0, f[1] + .15) * 100) / rise;
  };
  const dx = height(x - .5, y) - height(x + .5, y);
  const dy = height(x, y - .5) - height(x, y + .5);
  const length = Math.hypot(dx, dy, 1);
  return [dx / length, dy / length, 1 / length];
}

/** An irregular stone with an embedded base and a weathered upper facet.
 * The normal and color discontinuities distinguish it from a scaled sphere. */
function makeStone(index: number): Geometry {
  const stone = new Geometry();
  const rim: Point[] = [], crown: Point[] = [];
  for (let i = 0; i < 7; i++) {
    const t = i * 2 * Math.PI / 7;
    const r = .76 + .24 * hash(index, i, 942);
    const x = r * Math.cos(t), y = r * Math.sin(t);
    rim.push([x, y, -.48]);
    crown.push([x * .76 - .125, y * .66, .21 + .52 * hash(index, i, 282)]);
  }
  for (let i = 0; i < rim.length; i++) {
    const j = (i + 1) % rim.length;
    stone.quad(rim[i]!, rim[j]!, crown[j]!, crown[i]!, 0xb9bbbc);
    stone.tri(crown[i]!, crown[j]!, [-.21, .02, .95], i % 3 ? 0xe2dfd3 : 0xfff6df);
  }
  return stone;
}
const stones = [makeStone(0), makeStone(1), makeStone(2)];

/** Scatter mostly in small families along the waterline and the riverbed.
 * Roots use full signed tile coordinates so revisits reproduce every pebble. */
function scatter(tile: TerrainTile, seed: number, details: Detail[]) {
  const key = Math.floor(hash(tile.x, tile.y, seed + 557) * 0xffffffff);
  for (let i = 0; i < 3; i++) {
    const x = tile.x + hash(i, 1, key);
    const y = tile.y + hash(i, 2, key);
    const bank = tile.fieldAt(x, y, 0);
    const close = Math.abs(bank) < .052;
    const chance = close ? .76 : bank < 0 ? .28 : .12;
    if (hash(i, 3, key) > chance) continue;
    const count = 1 + Math.floor(hash(i, 4, key) * (close ? 5 : 3));
    const radius = .027 + hash(i, 5, key) ** 3 * (close ? .12 : .06);
    for (let j = 0; j < count; j++) {
      const tag = i * 8 + j;
      const angle = hash(tag, 11, key) * 2 * Math.PI;
      const distance = j ? radius * (1.2 + 1.6 * hash(tag, 12, key)) : 0;
      const px = x + Math.cos(angle) * distance;
      const py = y + Math.sin(angle) * distance;
      if (Math.floor(px) !== tile.x || Math.floor(py) !== tile.y) continue;
      const z = terrainElevation(tile, px, py);
      const size = radius * (j ? .18 + hash(tag, 13, key) * .39 : 1);
      const hue = hash(tag, 14, key);
      const moss = bank > .018 && hue < .35;
      const tone = 79 + hash(tag, 15, key) * 92;
      details.push({
        mesh: stones[tag % stones.length]!,
        point: [px, py, z],
        radii: [size, size * (.52 + hue * .37), size * (.31 + hue * .38)],
        rotation: [0, 0, angle],
        tint: moss ? [tone * .8, tone, tone * .48] : [tone + 8, tone + 7, tone + 22 * hue - 12],
      });
    }
  }
}

/** Build one reusable pair of local meshes. Neither the camera nor time
 * participates in this cache. A shared cut vertex prevents cracks at the bank. */
export function terrainPatch(world: InfiniteWorld, chunk: ActiveChunk): Patch {
  const cached = patches.get(chunk);
  if (cached) return cached;
  const land = new Geometry(), water = new Geometry();
  const x0 = chunk.x * CHUNK_SIZE, y0 = chunk.y * CHUNK_SIZE;
  const paths = riverPaths({ minX: x0 - 2, minY: y0 - 2, maxX: x0 + CHUNK_SIZE + 2, maxY: y0 + CHUNK_SIZE + 2 },
    world.seed, world.settings);
  const grid: Sample[] = [];
  const stride = CHUNK_SIZE * 2 + 1;
  const details: Detail[] = [];
  for (const tile of chunk.tiles) scatter(tile, world.seed, details);

  /** Water coordinates carry a flow vector and the actual bed depth to the shader. */
  function sample(x: number, y: number, z: number, shore: number, color: Point, normal: Point): Sample {
    const point: Sample = { x, y, shore, ground: land.vertex([x, y, z], normal, color, 0, shore) };
    if (shore <= 0) {
      const depth = clamp(-z / .25, 0, 1);
      const tint: Point = [53 - depth * 29, 189 - depth * 51, 175 - depth * 35];
      point.top = water.vertex([x, y, surface], riverCurrent(paths, x0 + x, y0 + y), tint, 0, -z);
    }
    return point;
  }

  for (let j = 0; j < stride; j++) for (let i = 0; i < stride; i++) {
    const x = i / 2, y = j / 2;
    const tx = Math.min(Math.floor(x), CHUNK_SIZE - 1), ty = Math.min(Math.floor(y), CHUNK_SIZE - 1);
    const tile = chunk.tiles[ty * CHUNK_SIZE + tx]!;
    const px = x0 + x, py = y0 + y;
    const fields = tile.fieldsAt(px, py);
    grid.push(sample(x, y, terrainElevation(tile, px, py), fields[0],
      pigment(fields, px, py, world.seed), groundNormal(world, px, py)));
  }

  const cuts = new Map<number, Sample>();
  /** Always interpolate from the dry side, independent of winding and chunk ownership. */
  function cut(a: Sample, b: Sample): Sample {
    if (a.shore === 0) return a;
    if (b.shore === 0) return b;
    const key = Math.min(a.ground, b.ground) * grid.length + Math.max(a.ground, b.ground);
    let point = cuts.get(key);
    if (point) return point;
    if (a.shore < 0) [a, b] = [b, a];
    const t = a.shore / (a.shore - b.shore);
    point = sample(lerp(a.x, b.x, t), lerp(a.y, b.y, t), 0, 0, [166, 135, 74], up);
    cuts.set(key, point);
    return point;
  }

  /** Emit a dry bank or a submerged floor, with coincident surface triangles
   * over just the submerged portion. A zero-area wet edge is never a pond. */
  function face(a: Sample, b: Sample, c: Sample, wet: boolean) {
    if (a === b || b === c || a === c) return;
    land.face(a.ground, b.ground, c.ground);
    if (wet) water.face(a.top!, b.top!, c.top!);
  }
  function triangle(a: Sample, b: Sample, c: Sample) {
    const wet = a.shore < 0;
    if (wet === (b.shore < 0) && wet === (c.shore < 0)) return face(a, b, c, wet);
    // Rotate until a is the unique corner on its side of the shore.
    if (wet === (b.shore < 0)) return triangle(c, a, b);
    if (wet === (c.shore < 0)) return triangle(b, c, a);
    const ab = cut(a, b), ac = cut(a, c);
    face(a, ab, ac, wet);
    face(ab, b, c, !wet);
    face(ab, c, ac, !wet);
  }
  for (let j = 0; j < stride - 1; j++) for (let i = 0; i < stride - 1; i++) {
    const k = j * stride + i;
    triangle(grid[k]!, grid[k + 1]!, grid[k + stride]!);
    triangle(grid[k + stride + 1]!, grid[k + stride]!, grid[k + 1]!);
  }
  const patch = { land, water, scatter: details };
  patches.set(chunk, patch);
  return patch;
}

/** Cull before preparing geometry. Only include camera-visible ground tiles in HUD counts. */
export function drawTerrain(scene: Scene, world: InfiniteWorld, alpha: number, study = false): void {
  const visible: TerrainTile[] = [];
  for (const chunk of world.active.values()) {
    const x = chunk.x * CHUNK_SIZE, y = chunk.y * CHUNK_SIZE;
    if (!scene.visible(x + 2, y + 2, 0, 3.35)) continue;
    const patch = terrainPatch(world, chunk);
    scene.add(patch.land, [x, y, 0], undefined, undefined, undefined, 'ground');
    if (patch.water.indices.length) scene.add(patch.water, [x, y, 0], undefined, undefined, undefined, 'water');
    for (const piece of patch.scatter) {
      if (piece.radii[0] * scene.scale < 1.25 || !scene.visible(...piece.point, piece.radii[0])) continue;
      scene.add(piece.mesh, piece.point, piece.radii, piece.rotation, piece.tint, 'stone');
    }
    for (const tile of chunk.tiles) {
      if (scene.visible(tile.x + .5, tile.y + .5, tile.heights[0] / rise, .89)) visible.push(tile);
    }
  }
  world.markRendered(visible);
  drawWaterMotion(scene, world, alpha, study);
}
