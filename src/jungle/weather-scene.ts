/** World-anchored rainfall, leaf interception and shared water contacts. */
import type { AnimalContact } from './animal-contacts';
import { clamp, hash, lerp, type Vec2 } from '../iso/math';
import { color, visible } from '../iso/render';
import { TILE } from './geometry';
import type { ForestView } from './forest-light';
import { weatherImpacts, type WeatherImpact } from './impacts';
import { boughTip } from './stream-scene';
import { sampleWeather, windResponse } from './weather';

/** One logical-pixel mark. Water always lies beneath trunks and foreground plants. */
function mark(view: ForestView, id: string, x: number, y: number, width: number, height: number,
  tint: string, opacity: number, layer: number) {
  const w = width * view.scale, h = height * view.scale;
  const box = { x: x - w / 2, y: y - h / 2, width: w, height: h };
  if (opacity <= 0 || !visible(box, view.width, view.height)) return;
  view.commands.push({ ...box, id, layer, depth: 0, color: color(tint, opacity) });
}

/** Pick up the tangent of the nearest channel. Pond rings stay in place. */
function current(view: ForestView, contact: Vec2): Vec2 {
  let nearest = Infinity, x = 0, y = 0;
  for (const path of view.world.rivers) {
    for (let i = 1; i < path.points.length; i++) {
      const a = path.points[i - 1]!, b = path.points[i]!;
      const dx = b.x - a.x, dy = b.y - a.y;
      const u = contact.x - a.x, v = contact.y - a.y;
      const t = clamp((dx * u + dy * v) / (dx * dx + dy * dy), 0, 1);
      const d = (u - dx * t) ** 2 + (v - dy * t) ** 2;
      if (d >= nearest || d > path.width ** 2) continue;
      const speed = path.speed * .23 / Math.hypot(dx, dy);
      nearest = d;
      x = dx * speed;
      y = dy * speed;
    }
  }
  return { x, y };
}

/** Heavy releases leave wider, longer ripples. Test every arc against the wet field. */
function ring(view: ForestView, hit: WeatherImpact | AnimalContact, age: number, detail: number) {
  const heavy = hit.kind === 'drip';
  const hoof = hit.kind === 'hoof';
  const t = age / (hoof ? 1.1 : heavy ? 1.65 : .52);
  if (t >= 1) return;
  const radius = .012 + (hoof ? .128 : heavy ? .18 : .074) * Math.sqrt(t);
  const flow = current(view, hit);
  const count = Math.ceil(radius * (heavy || hoof ? 330 : 150 + 100 * detail));
  for (let i = 0; i < count; i++) {
    const angle = 2 * Math.PI * i / count;
    const x = hit.x + flow.x * age + radius * Math.cos(angle);
    const y = hit.y + flow.y * age + radius * Math.sin(angle);
    const tile = view.world.tileAt(x, y);
    if (!tile || tile.fieldAt(x, y, 0) > (hoof ? -.001 : -.005)) continue;
    const p = view.screen(x, y);
    const alpha = (1 - t) * (heavy || hoof ? .69 : .39) * (.88 + .33 * Math.sin(4 * angle + age));
    // A trough breaks the bank color just inside the bright crest.
    if (hoof) mark(view, hit.id + '/trough/' + i, p.x, p.y + view.scale, 2.1, 1.2, '#174a4a', alpha * .78, 1.39);
    mark(view, hit.id + '/ring/' + i, p.x, p.y, heavy ? 2.6 : 1.7, 1.1, '#d3ffe7', alpha, 1.4);
  }
}

/** A held bead follows the leaf. On release it accelerates to its fixed impact point. */
function bead(view: ForestView, hit: WeatherImpact, target: Vec2, age: number) {
  const tip = hit.bough ? boughTip(view, hit.bough) : { x: target.x, y: target.y - hit.sourceHeight * view.scale };
  const duration = hit.bough ? .34 : .48;
  const fall = clamp(1 + age / duration, 0, 1) ** 2;
  const size = clamp((1 + age) / (1 - duration), 0, 1);
  mark(view, hit.id, lerp(tip.x, target.x, fall), lerp(tip.y, target.y, fall),
    2.6 * size, (3 + 4 * fall) * size, '#d9fff4', .92, 2.1);
}

/** Fine rain vanishes into the canopy. Signed tile seeds keep each thin column
 * still in world space when the camera pans. Detail thins only these faint lines. */
function drizzle(view: ForestView, detail: number) {
  const { world, scale, time, width, height } = view;
  for (const tile of world.tiles) {
    const x = tile.x + .5, y = tile.y + .5;
    const center = view.screen(x, y);
    if (center.x < -155 * scale || center.x > width + 155 * scale ||
        center.y < -52 * scale || center.y > height + 280 * scale) continue;
    const air = sampleWeather(world, x, y, time);
    const seed = Math.floor(hash(tile.x, tile.y, world.seed + 322) * 0x7fffffff);
    for (let i = 0; i < 6; i++) {
      const weight = clamp(detail * 6 - i + 1, 0, 1);
      if (!weight) break;
      const t = (time * (1.35 + .61 * hash(i, 1, seed)) + hash(i, 2, seed)) % 1;
      const h = 226 * (1 - t);
      if (h < air.height) continue;
      const u = hash(i, 3, seed) - .5, v = hash(i, 4, seed) - .5;
      const sx = center.x + ((u - v) * TILE.width / 2 - h * air.wind * .18) * scale;
      const sy = center.y + ((u + v) * TILE.height / 2 - h) * scale;
      const fade = Math.min(1, (h - air.height) / 38, t * 7);
      const opacity = weight * fade * air.rain * (.18 + .25 * air.exposure);
      mark(view, 'drizzle/' + tile.x + '/' + tile.y + '/' + i, sx, sy,
        .96, 5 + hash(i, 5, seed) * 8, '#bce1e5', opacity, 3.5);
    }
  }
}

/** Large drops cross the last stretch to one known contact, even at minimum detail. */
function rain(view: ForestView, hit: WeatherImpact, target: Vec2, age: number) {
  const h = -age * 345;
  const distance = hit.sourceHeight - hit.height;
  if (h >= distance) return;
  const wind = windResponse(view.world, hit.x, hit.y, hit.time);
  const x = target.x - h * wind * .19 * view.scale;
  const y = target.y - h * view.scale;
  const fade = Math.min(1, (distance - h) / 42);
  mark(view, hit.id + '/fall', x, y, 1.25, 9, '#c2e7ea', .68 * fade, 3.5);
}

/** The initial contact and airborne flecks share a single time origin. */
function splash(view: ForestView, hit: WeatherImpact | AnimalContact, target: Vec2, age: number) {
  const t = age / .21;
  if (t >= 1) return;
  const height = hit.kind === 'drip' ? 13 : hit.kind === 'hoof' ? 9 : 6;
  const layer = hit.material === 'leaf' ? 3.4 : 1.45;
  for (const side of [-1, 1]) {
    const x = target.x + side * t * 10 * view.scale;
    const y = target.y - height * t * (1 - t) * 4 * view.scale;
    mark(view, hit.id + '/splash/' + side, x, y, 2, 1.8,
      hit.material === 'soil' ? '#b3af79' : '#e0ffef', .83 * (1 - t), layer);
  }
}

/** Draw at the planted position even as the animal moves away. No detail thinning. */
export function drawHoof(view: ForestView, hit: AnimalContact): void {
  const age = view.time - hit.time;
  if (hit.material !== 'water' || age < 0 || age >= 1.1) return;
  const tile = view.world.tileAt(hit.x, hit.y);
  if (!tile || tile.fieldAt(hit.x, hit.y, 0) >= 0) return;
  splash(view, hit, view.screen(hit.x, hit.y), age);
  ring(view, hit, age, 1);
}

/** Reject offscreen cells before drawing streaks and testing arcs. */
export function drawWeather(view: ForestView, study: boolean, detail: number): void {
  const { world, time, scale, width, height } = view;
  const raining = world.climate.at(time).rain > 0;
  if (raining) drizzle(view, detail);
  for (const hit of weatherImpacts(world, time, study)) {
    const age = time - hit.time;
    if (age >= (hit.kind === 'drip' ? 1.65 : .52)) continue;
    const p = view.screen(hit.x, hit.y);
    p.y -= hit.height * scale;
    if (p.x < -130 * scale || p.x > width + 130 * scale || p.y < -35 * scale || p.y > height + 325 * scale) continue;
    if (age < 0) {
      if (hit.kind === 'drip') bead(view, hit, p, age);
      else if (raining) rain(view, hit, p, age);
      continue;
    }
    splash(view, hit, p, age);
    if (hit.material === 'water') ring(view, hit, age, detail);
  }
}
