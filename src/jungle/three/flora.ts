/** Populate the live forest from the same streamed roots, perches and accent seeds as the simulation. */
import { CONFIG } from '../../config';
import { clamp, hash } from '../../iso/math';
import { SpatialGrid } from '../../iso/spatial';
import { Geometry, type Point, type Tint } from '../../iso/three/geometry';
import type { Scene } from '../../iso/three/scene';
import { ACCENT_FORMS } from '../accents';
import { LandscapePatchAgent, MonkeyAgent, PlantAgent, ToucanAgent, VolcanicWildlifeAgent } from '../agents';
import { bodyRadius } from '../collisions';
import type { InfiniteWorld } from '../infinite';
import { isGrove, patchRoots, treePerchHeight, type LandscapePiece } from '../patches';
import { streamBoughs, streamGust } from '../stream-study';
import { TerrainKind } from '../terrain';
import type { ZenPlant } from '../zen-sites';
import { ZEN_TEMPLE } from '../zen-layout';
import { groundModel, type GroundPlant } from './flora-floor';
import { blend, spiral, type Detail } from './flora-mesh';
import { streamTree, treeModel, type Species } from './flora-trees';
import { terrainElevation } from './terrain';
import { RISE } from './camera';

const bough = streamTree();
const canopyTints = [0xc5f2ea, 0xf6fff3, 0xfff7b8];
const gardenSpecies = ['cherry', 'maple', 'pine'] as const;

/** Reuse the local contact footprint instead of simulating leaves as agents. */
interface Visitor { x: number; y: number; reach: number }
/** A monkey's vine has exactly one host, even where crowns overlap. */
interface SuspendedLoad {
  monkey: MonkeyAgent;
  mount?: Point;
  distance: number;
}
interface Forest {
  scene: Scene;
  loads: SuspendedLoad[];
  world: InfiniteWorld;
  birds: ToucanAgent[];
  visitors: SpatialGrid<Visitor>;
  direction: number;
  dusk: number;
}

/** The focus area retains fine pinnae and petals. A stable stagger prevents
 * entire stands from changing geometry together when zooming. */
function detailAt(scene: Scene, x: number, y: number, phase: number): Detail {
  if (scene.reduced) return 0;
  const area = (x - scene.x) ** 2 + (y - scene.y) ** 2;
  const stagger = Math.sin(phase) * .1 + 1;
  if (scene.scale * stagger >= 154 && area < 8 * stagger) return 2;
  if (scene.scale * stagger >= 95 && area < 30 * stagger) return 1;
  return 0;
}

/** A fork grows towards the actual ledge, independent of model rotation. Its
 * upper surface follows the bird's landing impulse, including while paused. */
function perch(f: Forest, x: number, y: number, z: number, height: number, detail: Detail): void {
  const { scene, world } = f;
  const bird = f.birds.find(a => a.x === x + .17 && a.y === y);
  const dip = bird?.perchDip(scene.time) ?? 0;
  const top = world.heightAt(x + .17, y) / RISE + height - dip / RISE - .013;
  const elbow: Point = [x + .095, y, top];
  const tip: Point = [x + .317, y, top];
  scene.limb([x, y, z + .59 * height], elbow, .033, 0x6c492b, .5, 'bark', 5);
  scene.limb(elbow, tip, .018, 0x85613c, .5, 'bark', 5);
  for (const load of f.loads) {
    const dx = load.monkey.routeX - x - .17, dy = load.monkey.routeY - y;
    const d = dx * dx + dy * dy;
    if (d < load.distance) {
      load.distance = d;
      load.mount = [x + .18, y, top];
    }
  }
  if (detail) {
    scene.limb([x + .209, y, top], [x + .25, y + .086, top + .016], .01, 0x896c39, .5, 'bark', 4);
    scene.add(groundModel('leaf', 0), tip, [1, 1, .8], [0, .4, -.2], 0x6dee67, 'leaf');
  }
}

/** The end of the monkey's pendulum can be offset from the host fork on
 * steep ground. A secondary twig flexes under the changing lateral load. */
function suspend(f: Forest, { monkey, mount }: SuspendedLoad): void {
  if (!mount) return;
  const { routeX: x, routeY: y, routeHeight, gripHeight, size } = monkey;
  const top = (f.world.heightAt(x, y) + routeHeight + gripHeight + 24 * size) / RISE;
  const elbow: Point = [
    .5 * (mount[0] + x) + .14 * (monkey.x - x),
    .5 * (mount[1] + y) + .14 * (monkey.y - y),
    .5 * (mount[2] + top) - .026 * Math.sin(monkey.routeProgress * Math.PI),
  ];
  f.scene.limb(mount, elbow, .014, 0x664529, .75, 'bark', 4);
  f.scene.limb(elbow, [x, y, top], .01, 0x7c582e, .75, 'bark', 4);
  f.scene.add(groundModel('leaf', 0), elbow, [.82, .87, .84], [0, .72, 1.28], 0x78f47c, 'leaf');
}

/** The tree root is immutable. Wind moves foliage in the shader and a loaded
 * fork can flex without sending the trunk through the ground. */
function tree(f: Forest, kind: Species, x: number, y: number, width: number, height: number,
    phase: number, tint: Tint, decoration = ''): void {
  const { scene, world } = f;
  const z = world.heightAt(x, y) / RISE;
  if (!scene.visible(x, y, z + height * .64, Math.max(width * .75, height * .96))) return;
  const detail = detailAt(scene, x, y, phase);
  const model = treeModel(kind, detail);
  const gust = f.direction * streamGust(world.seed, f.direction * x, f.direction * y, scene.time);
  const rotation: Point = [.051 * Math.sin(phase), .044 * Math.cos(2.7 * phase) + .027 * gust, phase];
  const p: Point = [x, y, z], scale: Point = [width, width, height];
  scene.add(model.wood, p, scale, rotation, 0xffffff, 'bark', phase);
  scene.add(model.crown, p, scale, rotation, tint, kind==='palm'||kind==='banana'?'frond':'leaf', phase);
  if (decoration === 'bloom') scene.add(model.blossoms, p, scale, rotation, 0xffffff, 'leaf', phase);
  if (decoration === 'fruit') scene.add(model.fruit, p, scale, rotation, 0xffffff, 'leaf', phase);
  perch(f, x, y, z, height, detail);
}

/** Translate pressure into a lean in the plant's own local axes. Every blade
 * remains rooted. Nearby bodies can displace a clump without changing its seed. */
function displacement(f: Forest, x: number, y: number, direction: number): Point {
  let bendX = 0, bendY = 0;
  f.visitors.visit(x - .52, y - .52, x + .52, y + .52, v => {
    const dx = x - v.x, dy = y - v.y, dist = Math.sqrt(dx * dx + dy * dy);
    if (dist >= v.reach) return;
    const force = (1 - dist / v.reach) * 1.6 / (dist + .029);
    bendX += dx * force; bendY += dy * force;
  });
  const c = Math.cos(direction), s = Math.sin(direction);
  return [clamp(bendX * s - bendY * c, -.84, .84), clamp(bendX * c + bendY * s, -.84, .84), direction];
}

/** Reject overhanging dry plants that would sprout in a channel. */
function plant(f: Forest, kind: GroundPlant, x: number, y: number, size: number,
    phase: number, detail: Detail, tint: Tint = 0xffffff): void {
  const { scene, world } = f;
  const tile = world.tileAt(x, y);
  if (!tile || size <= 0) return;
  const floating = kind === 'pads' || kind === 'lotus';
  if ((tile.materialAt(x, y) >= TerrainKind.Shallow) !== floating) return;
  const z = floating ? .006 + .002 * Math.sin(scene.time + phase) : terrainElevation(tile, x, y);
  if (!scene.visible(x, y, z + (floating ? 0 : size * .15), .52 * size)) return;
  const bend = detail && !floating && kind !== 'litter' && kind !== 'fungi';
  const rotation: Point = bend ? displacement(f, x, y, phase) : [0, 0, phase];
  scene.add(groundModel(kind, detail), [x, y, z], [size, size, size], rotation, tint, 'leaf', phase);
}

/** Folded wings and falling leaves use the same bounded patch clock as the original scene. */
function flutter(f: Forest, x: number, y: number, time: number, butterfly: boolean): void {
  const { scene, world } = f;
  const phase = time * (butterfly ? .92 : .22), age = phase % 1;
  const px = x + Math.sin(phase) * .22, py = y + Math.cos(phase * .73) * .19;
  const z = world.heightAt(px, py) / RISE;
  if (butterfly) {
    const p: Point = [px, py, z + .42 + Math.sin(phase * 2.1) * .075];
    const fold = .63 + Math.sin(time * 23) * .78;
    const yaw = Math.atan2(-.73 * Math.sin(phase * .73), Math.cos(phase));
    for (const side of [-1, 1]) {
      f.scene.add(groundModel('wing', 0), p, [1, 1, 1], [0, -fold, yaw + side * Math.PI / 2]);
    }
    scene.oval(p, [.024, .004, .004], 0x14162a, [0, 0, yaw], 'solid', 5);
  } else {
    const s = Math.sin(age * Math.PI);
    scene.add(groundModel('leaf', 0), [px, py, z + .63 * (1 - age)], [s, s, s], [time, 0, phase * 6], 0xffffff, 'leaf');
  }
}

/** Keep the same deterministic accent ownership and position at all camera angles. */
function accent(f: Forest, piece: LandscapePiece, index: number, time: number, detail: Detail): void {
  const seed = Math.floor(piece.phase * 1e6);
  if (hash(index, 7, seed) >= CONFIG.world.patches.accentCoverage * f.world.settings.chance_accents) return;
  const x = piece.x + (hash(index, 8, f.world.seed) - .5) * 1.3;
  const y = piece.y + (hash(index, 9, f.world.seed) - .5) * 1.3;
  const species = ACCENT_FORMS[Math.floor(hash(index, 10, seed) * ACCENT_FORMS.length)]!;
  plant(f, species, x, y, .9 + hash(index, 11, f.world.seed) * .39, piece.phase, detail);
  if (index % 3 === 0 && detail) flutter(f, x, y, time, index % 2 === 0);
}

/** Ground cover fans out over the edge of its owner. No constituent is clipped
 * to a tile, and deterministic scatter leaves openings between thick colonies. */
function cover(f: Forest, piece: LandscapePiece, detail: Detail): void {
  const { style, phase, opacity, scale, variant } = piece;
  const seed = Math.floor(phase * 1e6);
  const grass = f.world.settings.chance_grass > 0;
  const count = style === 'water' ? 3 : style === 'mud' ? 5 : detail ? 10 : 6;
  for (let j = 0; j < count; j++) {
    const a = phase + j * spiral + .42 * hash(j, 13, seed);
    const r = (.21 + .091 * hash(j, 15, seed)) * Math.sqrt(j);
    const x = piece.x + r * Math.cos(a), y = piece.y + r * Math.sin(a);
    const size = scale * (.56 + .78 * hash(j, 10, seed));
    const variation = hash(j, 11, seed);
    let plantKind: GroundPlant;
    if (style === 'water') plantKind = variation < .21 && f.world.settings.chance_lotus > 0 ? 'lotus' : 'pads';
    else if (style === 'wet') {
      // Stagger sedge, low fern, rush and scattered tall spikes along the flooded edge.
      if (variation < .08) plantKind = 'broadleaf';
      else if (variation < .27) plantKind = 'low-fern';
      else if (variation < .47 || !grass) plantKind = 'reeds';
      else plantKind = 'grass';
    }
    else if (style === 'mud') plantKind = j === 0 ? 'fungi' : 'litter';
    else if (style === 'flowers' && j < 6) plantKind = ['daisies', 'coral', 'stars', 'bells'][(j + variant) % 4] as GroundPlant;
    else if (style === 'bush' && j < 4) plantKind = ['broadleaf', 'airy-bush', 'round-shrub', 'feather-fern'][(variant + j) % 4] as GroundPlant;
    else if (isGrove(style) && j < 3) plantKind = variation < .08 ? 'fungi' : variation < .45 ? 'low-fern' : 'broadleaf';
    else if (grass) plantKind = 'grass';
    else continue;
    if (j > 0 && variation > opacity + .19) continue;
    const small = plantKind === 'grass' || plantKind === 'reeds';
    const level = small || !j ? detail : Math.max(0, detail - 1) as Detail;
    const width = size * (style === 'wet' ? (.43 + .35 * variation) : small ? 1 : .86);
    const tint = blend(canopyTints[piece.tint]!, 0x9cc5ef, .28 * hash(j, 21, seed));
    plant(f, plantKind, x, y, width, a, level, tint);
  }
}

/** Per-stand arrangement. Tree footholds, including omitted trunks, are owned by the patch. */
function patch(f: Forest, agent: LandscapePatchAgent, alpha: number): void {
  const time = agent.animationPhase(alpha);
  for (const [index, piece] of agent.pieces.entries()) {
    const { x, y, scale, phase, style } = piece;
    if (!f.scene.visible(x, y, .65, 2.1)) continue;
    if (isGrove(style)) {
      for (const [i, root] of patchRoots(piece.variant).entries()) {
        if (!(piece.trees & (1 << i))) continue;
        const n = hash(index, i, Math.floor(phase * 1e6));
        const species = n < .37 ? 'fig' : n < .77 ? 'kapok' : n < .92 ? 'palm' : 'banana';
        tree(f, species, x + root.x * scale, y + root.y * scale, scale * (.86 + .31 * hash(i, index, Math.floor(phase * 7643))),
          treePerchHeight(root) * scale / RISE, phase + i * spiral,
          blend(canopyTints[piece.tint]!, n < .37 ? 0x6fc5ed : 0xffdd8e, .36 * hash(i, index, Math.floor(phase * 718))), style);
      }
    }
    const detail = detailAt(f.scene, x, y, phase);
    cover(f, piece, detail);
    if (style !== 'water') accent(f, piece, index, time + phase, detail);
    if (f.dusk > .08 && index % 3 === 0 && style !== 'water') {
      const t = time + phase;
      const radius = .009 * f.dusk * (.5 + .5 * Math.sin(t * 1.8));
      f.scene.oval([x + Math.sin(t * .87) * .24, y + Math.cos(t) * .15, f.world.heightAt(x, y) / RISE + .32 + .09 * Math.sin(t)],
        [radius, radius, radius], 0xf2ff71, undefined, 'glow', 4);
    }
  }
}

/** Embed a single ribbon of sandstone at each site, sampled from terrain elevation.
 * Keys are site-owned planting arrays, so streamed-out paths can be collected. */
const paths = new WeakMap<ZenPlant[], Geometry>();
function gardenPath(world: InfiniteWorld, layout: ZenPlant[], x: number, y: number): Geometry {
  const cached = paths.get(layout);
  if (cached) return cached;
  const g = new Geometry();
  for (const [i, p] of layout.entries()) {
    if (p.kind !== 'path' || !p.corners) continue;
    const [a, b, c, d] = p.corners;
    // Work in the ribbon's normalized longitudinal and transverse coordinates.
    const at = (along: number, across: number, height: number): Point => {
      const px = (a.x + (b.x - a.x) * across) * (1 - along) + (c.x + (d.x - c.x) * across) * along;
      const py = (a.y + (b.y - a.y) * across) * (1 - along) + (c.y + (d.y - c.y) * across) * along;
      return [px - x, py - y, world.heightAt(px, py) / RISE + height + .014 * p.variant];
    };
    const light = p.opacity ?? 1;
    const soil = blend(0x7d9655, 0x8e7146, light);
    g.quad(at(0, 0, .003), at(1, 0, .003), at(1, 1, .003), at(0, 1, .003), soil);
    // Irregular granite flags wrap around the fork, broken by small gaps and moss.
    const n = 2 + i % 2;
    for (let j = 0; j < n; j++) {
      const lo = (j + .018 + .034 * hash(i, j, 12)) / n;
      const hi = (j + .973 - .039 * hash(i, j, 27)) / n;
      const z = .007 + .004 * hash(i, j, 51);
      const ink = blend(0x967c57, 0xd6c29c, hash(i, j, 61));
      const stone = blend(soil, ink, light);
      const left = at(.05, lo + .015, z), right = at(.065, hi, z);
      const far = at(.96, hi - .018, z), near = at(.924, lo, z);
      g.quad(left, near, far, right, stone);
      g.quad(at(.05, lo + .015, 0), left, right, at(.065, hi, 0), soil);
      g.quad(at(.065, hi, 0), right, far, at(.96, hi - .018, 0), soil);
      g.quad(at(.96, hi - .018, 0), far, near, at(.924, lo, 0), soil);
      g.quad(at(.924, lo, 0), near, left, at(.05, lo + .015, 0), soil);
    }
  }
  paths.set(layout, g);
  return g;
}

/** Cherry, maple and pine silhouettes use the sanctuary's original route clearances. */
function garden(f: Forest): void {
  const { world, scene } = f;
  for (const site of world.pagodas) {
    if (!scene.visible(site.x, site.y, .6, 8)) continue;
    const layout = world.gardenPlants.get(site.id);
    if (!layout) continue;
    scene.add(gardenPath(world, layout, site.x, site.y), [site.x, site.y, 0]);
    for (const p of layout) {
      const { x, y, scale, variant, phase, kind } = p;
      const detail = detailAt(scene, x, y, phase);
      if (kind === 'tree') tree(f, gardenSpecies[variant]!, x, y, 1.26 * scale, 90 * scale / RISE, phase, 0xffffff);
      else if (kind === 'stone') scene.oval([x, y, world.heightAt(x, y) / RISE], [.072 * scale, .046 * scale, .033 * scale],
        0x8f896d, [0, 0, variant], 'solid', 6);
      else if (kind === 'flower' || kind === 'shrub' || kind === 'hedge') {
        const types: GroundPlant[] = kind === 'hedge' ? ['round-shrub', 'broadleaf', 'cream-bush', 'pink-tips', 'hibiscus'] :
          kind === 'shrub' ? ['feather-fern', 'round-shrub', 'low-fern'] : ['hibiscus', 'pink-tips', 'bird-of-paradise'];
        // The 3D foundation is square. Keep hedge roots outside its stone rim.
        const hedge = kind === 'hedge';
        const hx = hedge ? x + (x - site.x - ZEN_TEMPLE.rootX) * .15 : x;
        const hy = hedge ? y + (y - site.y - ZEN_TEMPLE.rootY) * .15 : y;
        plant(f, types[variant]!, hx, hy, scale, phase, detail);
      } else if (kind === 'lotus') plant(f, kind, x, y, scale, phase, detail);
      else if (kind === 'grass' || kind === 'edgegrass') plant(f, 'grass', x, y, kind === 'grass' ? scale : scale * 4, phase, detail);
    }
    for (let i = 0; i < 12; i++) {
      const t = (scene.time * .08 + i / 12) % 1;
      const x = site.x + (hash(i, 4, site.seed) - .5) * 8 + Math.sin(scene.time * .3 + i) * .15;
      const y = site.y + (hash(i, 5, site.seed) - .5) * 8;
      scene.add(groundModel('leaf', 0), [x, y, world.heightAt(x, y) / RISE + .61 * (1 - t)],
        [.43, .63, .72], [i, t * 6, i + t], 0xff9ae1, 'leaf');
    }
  }
}

/** Only ground visitors bend grass. A landing impulse is sampled without consuming it. */
function forest(scene: Scene, world: InfiniteWorld): Forest {
  const loads: SuspendedLoad[] = [], birds: ToucanAgent[] = [], visitors = new SpatialGrid<Visitor>(1);
  for (const record of world.agents) {
    const a = record instanceof VolcanicWildlifeAgent ? record.animal : record;
    if (a instanceof MonkeyAgent && a.state === 'swing') loads.push({ monkey: a, distance: .28 ** 2 });
    if (a instanceof ToucanAgent && a.perchDip(scene.time)) birds.push(a);
    if (record.speed === undefined || Math.abs(record.altitude ?? 0) > 10) continue;
    const radius = bodyRadius(record);
    if (radius > 0) visitors.insert(a.x, a.y, { x: a.x, y: a.y, reach: Math.min(.51, radius + .15) });
  }
  return { scene, world, loads, visitors, birds, direction: hash(0, 0, world.seed) > .5 ? 1 : -1, dusk: world.climate.at(scene.time).dusk };
}

/** Scene submission stays independent of browser globals and of the sprite atlas. */
export function drawFlora(scene: Scene, world: InfiniteWorld, alpha: number, study = false): void {
  const f = forest(scene, world);
  for (const agent of world.agents) {
    if (agent instanceof LandscapePatchAgent) patch(f, agent, alpha);
    else if (agent instanceof PlantAgent) {
      if (agent.kind === 'tree') tree(f, (['kapok', 'palm', 'banana', 'fig'] as const)[agent.variant]!,
        agent.x, agent.y, agent.scale, treePerchHeight(agent) / RISE, agent.phase, 0xffffff);
      else plant(f, (['round-shrub', 'low-fern', 'broadleaf', 'fungi'] as const)[agent.variant]!,
        agent.x, agent.y, agent.scale, agent.phase, 1);
    }
  }
  for (const p of world.groundCover) {
    if (scene.visible(p.x, p.y, .2, .64)) plant(f, 'litter', p.x, p.y, p.radius * 3.6, p.variant * spiral, 0);
  }
  if (study) for (const { root, water, key } of streamBoughs(world)) {
    if (!scene.visible(root.x, root.y, .47, 1.6)) continue;
    // The terminal leaf tip maps to (water.x,water.y,.48) regardless of river bearing.
    const dx = water.x - root.x, dy = water.y - root.y;
    const rotation: Point = [0, 0, Math.atan2(dy, dx)], size: Point = [Math.hypot(dx, dy), 1, 1];
    const p: Point = [root.x, root.y, .48];
    scene.add(bough.wood, p, size, rotation, 0xffffff, 'bark');
    scene.add(bough.crown, p, size, rotation, 0xffffff, 'leaf', key % 31);
  }
  garden(f);
  for (const load of f.loads) suspend(f, load);
}
