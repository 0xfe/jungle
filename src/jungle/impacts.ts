/** Reconstruct a short window of rain contacts from signed cells and time slots.
 * Both consumers can seek to a missed slot. Neither advances an event cursor. */
import { CONFIG } from '../config';
import { hash, type Vec2 } from '../iso/math';
import type { InfiniteWorld } from './infinite';
import { streamBoughs, streamDrops, type StreamBough } from './stream-study';
import { TerrainKind } from './terrain';
import { sampleWeather } from './weather';

/** Height is the struck surface in logical pixels. A drip falls from sourceHeight. */
export interface WeatherImpact extends Vec2 {
  id: string;
  time: number;
  kind: 'rain' | 'drip';
  material: 'water' | 'leaf' | 'soil';
  height: number;
  sourceHeight: number;
  bough?: StreamBough;
}

/** Only retain buckets intersecting [now − 2s, now + 1s]. Replace on streaming
 * or a manual change. One bucket has at most two contacts per 2 × 2 tile cell. */
interface History {
  rivers: InfiniteWorld['rivers'];
  revision: number;
  buckets: Map<number, WeatherImpact[]>;
}
const history = new WeakMap<InfiniteWorld, History>();

/** Live cache counts for headless budget checks. Observation never generates contacts. */
export function impactHistorySize(world: InfiniteWorld) {
  const buckets = history.get(world)?.buckets;
  let contacts = 0;
  if (buckets) for (const group of buckets.values()) contacts += group.length;
  return { slots: buckets?.size ?? 0, contacts };
}

/** Each cell has one independent clock. A retained leaf bead can land on
 * soil or water, whereas the primary rain stops at the first canopy surface. */
function bucket(world: InfiniteWorld, slot: number): WeatherImpact[] {
  const result: WeatherImpact[] = [];
  const step = CONFIG.weather.contactSeconds;
  const start = slot * step;
  const a = world.climate.at(start), b = world.climate.at(start + step);
  if (!a.rain && !b.rain && !a.wetness && !b.wetness) return result;
  for (const { x: cx, y: cy } of world.active.values()) {
    for (let i = 0; i < 4; i++) {
      const u = cx * 2 + i % 2, v = cy * 2 + Math.floor(i / 2);
      const key = Math.floor(hash(u, v, world.seed + 414) * 0x7fffffff);
      const x = 2 * (u + hash(slot, 1, key)), y = 2 * (v + hash(slot, 2, key));
      const time = start + hash(slot, 3, key) * step;
      const air = sampleWeather(world, x, y, time);
      const water = world.tileAt(x, y)!.materialAt(x, y) >= TerrainKind.Shallow;
      const ground = water ? 'water' : 'soil';
      const id = u + '/' + v + '/' + slot;
      if (hash(slot, 4, key) < air.rain) {
        const caught = air.height > 20;
        result.push({ x, y, time, kind: 'rain', id: 'rain/' + id, material: caught ? 'leaf' : ground,
          height: caught ? air.height : 0, sourceHeight: 225 });
      }
      // Most caught rain stays in the leaves. A small fraction coalesces,
      // with a higher release probability just after a shower or during a gust.
      if (air.height > 48 && hash(slot, 5, key) < air.wetness * (.055 + .05 * air.gust) * (1 - air.rain)) {
        result.push({ x, y, time, kind: 'drip', id: 'drip/' + id, material: ground,
          height: 0, sourceHeight: air.height * .83 });
      }
    }
  }
  return result.sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));
}

/** Include the existing after-rain study and a heavier release following a shower. */
function branchDrops(world: InfiniteWorld, time: number, result: WeatherImpact[]) {
  const end = world.climate.release(time);
  for (const bough of streamBoughs(world)) {
    const drops = streamDrops(bough, time);
    if (end !== undefined) {
      const at = end + 2 + hash(Math.floor(end), 11, bough.key) * 2;
      if (at >= time - 2 && at <= time + 1) {
        drops.push({ ...bough.water, time: at, id: bough.path.id + '/release/' + end });
      }
    }
    for (const drop of drops) {
      result.push({ ...drop, kind: 'drip', material: 'water', height: 0, sourceHeight: 57, bough });
    }
  }
}

/** Rebuild the same IDs on rewind or a chunk revisit. The planner consumes only
 * elapsed contacts while presentation also sees beads forming on the leaves. */
export function weatherImpacts(world: InfiniteWorld, time: number, study = false): readonly WeatherImpact[] {
  let cache = history.get(world);
  if (!cache || cache.rivers !== world.rivers || cache.revision !== world.climate.revision) {
    cache = { rivers: world.rivers, revision: world.climate.revision, buckets: new Map() };
    history.set(world, cache);
  }
  const first = Math.max(0, Math.floor((time - 2) / CONFIG.weather.contactSeconds));
  const last = Math.floor((time + 1) / CONFIG.weather.contactSeconds);
  for (const slot of cache.buckets.keys()) {
    if (slot < first || slot > last) cache.buckets.delete(slot);
  }
  const result: WeatherImpact[] = [];
  if (study) branchDrops(world, time, result);
  for (let slot = first; slot <= last; slot++) {
    let events = cache.buckets.get(slot);
    if (!events) {
      events = bucket(world, slot);
      cache.buckets.set(slot, events);
    }
    for (const event of events) {
      if (event.time >= time - 2 && event.time <= time + 1) result.push(event);
    }
  }
  return result;
}
