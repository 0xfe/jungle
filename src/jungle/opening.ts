/** Choose a sheltered starting camera without loading terrain or spawning animals. */
import { CONFIG } from '../config';
import { noise, project, type Vec2 } from '../iso/math';
import { TILE } from './geometry';
import { groundVegetation } from './ground-blend';
import type { InfiniteWorld } from './infinite';
import { pieceSupports, planArrangement, treePerchHeight, type TreeSupport } from './patches';
import { forestRegion } from './regions';
import { spacecraftCandidate } from './space-sites';
import { CHUNK_SIZE, interpolatedFields, terrainFields, type TerrainFields } from './terrain';
import { volcanicGround } from './volcanoes';

/** Cheap probes at half-tile vertices share values with the detailed placement pass. */
type ReadVertex = (x: number, y: number) => TerrainFields;

/** Give mixed banks priority. Avoid potential landing sites even before clearance checks. */
function shortlist({ origin, seed, settings }: InfiniteWorld, read: ReadVertex) {
  const { searchRadius, searchLimit } = CONFIG.world.opening;
  const candidates = [];
  const ox = Math.round(origin.x / CHUNK_SIZE), oy = Math.round(origin.y / CHUNK_SIZE);
  for (let cy = oy - searchRadius; cy < oy + searchRadius; cy++) {
    for (let cx = ox - searchRadius; cx < ox + searchRadius; cx++) {
      const x = (cx + .5) * CHUNK_SIZE, y = (cy + .5) * CHUNK_SIZE;
      if (volcanicGround(x, y, seed, settings.chance_volcano).scar > 0 ||
          spacecraftCandidate(cx, cy, seed, settings.animals, settings)) continue;
      let water = 0, cover = 0;
      for (const dx of [-1, 1]) for (const dy of [-1, 1]) {
        const f = read(x + dx, y + dy);
        if (f[0] < 0) water++;
        cover += groundVegetation(f);
      }
      // Sample the stand field from planArrangement at the center only. Low
      // values suggest trees. The final decision uses actual registered roots.
      const stand = noise(x / 5.8, y / 5.8, seed + 7185);
      const trees = settings.plants && cover ? (1 - stand) * forestRegion(x, y, seed).canopy : 0;
      const score = (water > 0 && water < 4 ? 4 : 0) + .3 * cover + 6 * trees - .04 * Math.hypot(x - origin.x, y - origin.y);
      candidates.push({ cx, cy, x, y, score });
    }
  }
  return candidates.sort((a, b) => b.score - a.score).slice(0, searchLimit);
}

/** Favor framing trunks at the sides and a clear center even in portrait orientation.
 * These boxes approximate crowns in logical pixels, independent of the device. */
function shelter(camera: Vec2, trees: readonly TreeSupport[]): number {
  let left = false, right = false;
  for (const tree of trees) {
    const { x, y } = project({ x: tree.x - camera.x, y: tree.y - camera.y }, TILE);
    if (y < -35 || y > treePerchHeight(tree) + 90) continue;
    if (Math.abs(x) < 75) return -10;
    if (x > -225 && x < 0) left = true;
    if (x < 225 && x > 0) right = true;
  }
  return left && right ? 5 : left || right ? 4 : 0;
}

/** Call once when creating a visit. Even on a dry seed the same fixed search works.
 * Neither the world generation origin nor its streaming state belongs to this camera. */
export function openingView(world: InfiniteWorld): Vec2 {
  const { seed, settings, origin } = world;
  if (!settings.plants && !settings.water) return { ...origin };
  const vertices = new Map<string, TerrainFields>();
  const read: ReadVertex = (x, y) => {
    const key = `${x}:${y}`;
    let fields = vertices.get(key);
    if (!fields) {
      fields = terrainFields(x, y, seed, settings);
      vertices.set(key, fields);
    }
    return fields;
  };
  // Placement only reads fields. Tree heights come from the registered art.
  const sample = (x: number, y: number) => ({ fields: interpolatedFields(x, y, seed, settings, read), height: 0 });
  let best = { ...origin }, bestScore = 0;
  for (const site of shortlist(world, read)) {
    const trees = settings.plants
      ? planArrangement(site.cx, site.cy, seed, settings, origin, sample, 1.5).flatMap(pieceSupports)
      : [];
    for (let y = site.y - 1; y <= site.y + 1; y++) for (let x = site.x - 1; x <= site.x + 1; x++) {
      const wet = Number(read(x - 1, y)[0] < 0) + Number(read(x + 1, y)[0] < 0)
        + Number(read(x, y - 1)[0] < 0) + Number(read(x, y + 1)[0] < 0);
      const bank = wet > 0 && wet < 4 ? 3 : 0;
      const score = shelter({ x, y }, trees) + bank - .06 * Math.hypot(x - origin.x, y - origin.y);
      if (score > bestScore) {
        best = { x, y };
        bestScore = score;
      }
    }
  }
  return best;
}
