/** Water interactions use the same path lengths, contact timestamps and seeded
 * weather events as audio. No particles are advanced by the render loop. */
import { clamp, hash, lerp } from '../../iso/math';
import { Geometry, type Point } from '../../iso/three/geometry';
import type { Scene } from '../../iso/three/scene';
import { DeerAgent, VolcanicWildlifeAgent, WildlifeAgent, ZenGardenAgent, type ZenResident } from '../agents';
import { bodyRadius } from '../collisions';
import { weatherImpacts, type WeatherImpact } from '../impacts';
import type { InfiniteWorld } from '../infinite';
import { riverParticle } from '../rivers';
import { TerrainKind } from '../terrain';

/** Narrow arcs sit above both the reflected water and the small floating particles. */
const crestZ = .005;
const rise = 48 * Math.sqrt(6);
const tau = 2 * Math.PI;

/** A single instanced ribbon covers one sixth of a ring, with taper at the ends. */
function makeCrest(): Geometry {
  const ribbon = new Geometry();
  for (let i = 0; i <= 6; i++) {
    const angle = tau * i / 36, width = .041 * Math.sin(i * Math.PI / 6);
    for (const radius of [1 - width, 1 + width]) {
      ribbon.vertex([radius * Math.cos(angle), radius * Math.sin(angle), 0], [0, 0, 1]);
    }
    if (i > 0) {
      const k = i * 2;
      ribbon.face(k - 2, k - 1, k);
      ribbon.face(k, k - 1, k + 1);
    }
  }
  return ribbon;
}
const crest = makeCrest();

/** A tapered line of short, uneven froth patches. All fragments ride a common
 * curve but have different gaps and satellite bubbles. The widest end leads. */
function foamTrail(seed: number): Geometry {
  const mesh = new Geometry();
  for (let i=0; i<11; i++) {
    const t = (i + .4 * hash(i, 1, seed)) / 11;
    const x = t-.5;
    const y = .09*Math.sin(t*6) + (hash(i, 2, seed)-.5)*.135;
    const w = .012+.042*hash(i, 3, seed);
    const h = (.014+.04*t)*(.44+.56*hash(i, 4, seed));
    mesh.quad([x-w,y,0],[x,y-h,0],[x+w,y+.4*h,0],[x+w*.2,y+h,0]);
    if (i%2) {
      const q = y+h+.048;
      mesh.tri([x-h,q,0],[x+h,q,0],[x,q+h,0]);
    }
  }
  return mesh;
}
const foam = [foamTrail(173),foamTrail(228),foamTrail(344)];

/** Outside the streamed region and across the shoreline, terminate the crest. */
function wet(world: InfiniteWorld, x: number, y: number): boolean {
  const tile = world.tileAt(x, y);
  return !!tile && tile.materialAt(x, y) >= TerrainKind.Shallow;
}

/** Fade in broken arcs rather than drawing circles over a neighboring beach. */
function ripple(scene: Scene, world: InfiniteWorld, x: number, y: number, age: number, radius: number) {
  if (age < 0 || age >= 1) return;
  const r = .014 + radius * Math.sqrt(age);
  const color: Point = [198 - age * 118, 247 - age * 44, 231 - age * 56];
  for (let i = 0; i < 6; i++) {
    if (age > .52 + (i * 5 % 6) * .095) continue;
    const angle = i * tau / 6 + .4 * age;
    const valid = (a: number) => wet(world, x + Math.cos(a) * r, y + Math.sin(a) * r);
    if (!valid(angle) || !valid(angle + tau / 12) || !valid(angle + tau / 6)) continue;
    scene.add(crest, [x, y, crestZ], [r, r, 1], [0, 0, angle], color, 'rain');
  }
}

/** Seeded drops stop at the first hit, including the canopy. Thicker beads
 * briefly cling to a branch before their accelerating fall. */
function drop(scene: Scene, world: InfiniteWorld, hit: WeatherImpact) {
  const age = scene.time - hit.time;
  const drip = hit.kind === 'drip';
  if (age >= (drip ? 1.65 : .53)) return;
  const { x, y } = hit;
  const z = hit.material === 'water' ? crestZ : (world.heightAt(x, y) + hit.height) / rise;
  if (!scene.visible(x, y, z, age < 0 ? 1.8 : .25)) return;
  if (age < 0) {
    const duration = drip ? (hit.bough ? .34 : .48) : .31;
    if (!drip && age < -duration) return;
    const volume = clamp((1 + age) / (1 - duration), 0, 1);
    if (volume <= 0) return;
    const t = clamp(1 + age / duration, 0, 1);
    const fall = drip ? t * t : t;
    const start = hit.bough ? .48 : hit.sourceHeight / rise + world.heightAt(x, y) / rise;
    const height = lerp(start, z, fall);
    if (drip) {
      const r = .013 * volume;
      scene.oval([x, y, height], [r, r, r * (1.2 + 1.1 * fall)], 0xc0f7ed, undefined, 'solid', 7);
    } else {
      scene.limb([x, y, height], [x - .009, y, height + .09], .003, 0xc4ecff, .5, 'rain', 4);
    }
    return;
  }
  const splash = age / (drip ? .23 : .13);
  if (splash < 1) {
    const r = (1 - splash) * (drip ? .011 : .006);
    for (let i = 0; i < (drip ? 5 : 2); i++) {
      const a = hit.time + i * 2.4, d = (drip ? .092 : .044) * splash;
      const p: Point = [x + d * Math.sin(a), y + d * Math.cos(a), z + .19 * splash * (1 - splash)];
      scene.oval(p, [r, r, r * 1.1], 0xc6f2f1, undefined, 'rain', 5);
    }
  }
  if (hit.material === 'water') {
    ripple(scene, world, x, y, age / (drip ? 1.65 : .53), drip ? .205 : .074);
    if (drip) ripple(scene, world, x, y, (age - .125) / 1.06, .119);
  }
}

/** Short V-shaped wake around the moving belly. A submerged whale makes no wake. */
function wake(scene: Scene, world: InfiniteWorld, actor: WildlifeAgent | ZenResident, alpha: number) {
  if (actor.speed < .022 || (actor instanceof WildlifeAgent && Math.abs(actor.altitude) > 5)) return;
  const x = lerp(actor.previous.x, actor.x, alpha), y = lerp(actor.previous.y, actor.y, alpha);
  if (!scene.visible(x, y, 0, .65) || !wet(world, x, y)) return;
  const dx = Math.cos(actor.heading), dy = Math.sin(actor.heading);
  const radius = Math.max(.041, bodyRadius(actor) || .08 * actor.size);
  const reach = Math.min(.38, radius + actor.speed * .36);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const t = (i + (scene.time * 1.1) % 1) / 3;
      const d = radius * (.44 + t * .65);
      const px = x - dx * reach * t - side * dy * d;
      const py = y - dy * reach * t + side * dx * d;
      if (!wet(world, px, py)) continue;
      const width = .008 * Math.sin(Math.PI * t);
      scene.oval([px, py, crestZ], [reach * .22, width, width], 0xd7ffff,
        [0, 0, actor.heading - side * .49], 'rain', 5);
    }
  }
}

/** Follow the existing path's curve and speed. The forked sticks bob and
 * rotate independently, with the occasional pale foam streak alongside. */
function drift(scene: Scene, world: InfiniteWorld) {
  for (const path of world.rivers) for (let i = 0; i < 39; i++) {
    const p = riverParticle(path, scene.time, i / 39);
    if (p.fade <= .001 || !scene.visible(p.x, p.y, 0, path.width)) continue;
    // A short chord eases a floating object's yaw through a polyline bend. It
    // must stop short of the wrap, where the river continues in another reach.
    const span = .22*p.fade/path.length;
    const a = riverParticle(path, scene.time, i/39-span);
    const b = riverParticle(path, scene.time, i/39+span);
    const course = Math.atan2(b.y-a.y,b.x-a.x);
    const whirl = Math.sin(i*2.1+scene.time*.78);
    const side = (hash(i, 19, world.seed) - .5) * path.width + .047*whirl;
    const x = p.x - Math.sin(course) * side, y = p.y + Math.cos(course) * side;
    if (!wet(world, x, y)) continue;
    const wood = i % 13 === 0;
    const heading = course + (wood ? .48 : .13) * Math.sin(i + scene.time * .75);
    const length = wood ? .12 + hash(i, 21, world.seed) * .11 : .075 + path.speed * .07;
    const dx = length * Math.cos(heading), dy = length * Math.sin(heading);
    if (!wet(world, x + dx, y + dy)) continue;
    if (wood) {
      const bob = .005 * Math.sin(scene.time * 2.6 + i);
      scene.limb([x, y, .006 + bob], [x + dx, y + dy, .006 - bob], .013 * p.fade, 0x7b4c2b, .5, 'bark', 6);
      scene.limb([x + .47 * dx, y + .47 * dy, .006], [x + dx - .29 * dy, y + dy + .29 * dx, .029],
        .007 * p.fade, 0x94623f, .25, 'bark', 5);
    } else {
      const scale = (.72 + .34 * Math.sin(scene.time * .93 + i)) * p.fade * length;
      const width = scale*(.93 + .26*whirl);
      scene.add(foam[i%foam.length]!, [x,y,crestZ], [1.5*scale,width,1], [0,0,heading], 0xd7fbf3, 'rain');
    }
  }
}

/** Preserve the simulation contact schedule regardless of rendering cadence. */
export function drawWaterMotion(scene: Scene, world: InfiniteWorld, alpha: number, study = false) {
  drift(scene, world);
  for (const hit of weatherImpacts(world, scene.time, study)) drop(scene, world, hit);
  for (const record of world.agents) {
    if (record instanceof VolcanicWildlifeAgent && record.phase !== 'alive') continue;
    const actor = record instanceof VolcanicWildlifeAgent ? record.animal : record;
    if (actor instanceof DeerAgent) {
      for (const hit of actor.contacts.events) {
        const age = scene.time - hit.time;
        if (hit.material !== 'water' || age < 0 || age > 1.1 || !scene.visible(hit.x, hit.y, 0, .2)) continue;
        ripple(scene, world, hit.x, hit.y, age / 1.1, .15);
      }
    } else if (actor instanceof WildlifeAgent) {
      if (actor.kind === 'beaver' || actor.kind === 'whale' || actor.kind === 'hippo' || actor.kind === 'crocodile') {
        wake(scene, world, actor, alpha);
      }
    } else if (actor instanceof ZenGardenAgent) {
      for (const resident of actor.residents) if (resident.kind !== 'monk') wake(scene, world, resident, alpha);
    }
  }
}
