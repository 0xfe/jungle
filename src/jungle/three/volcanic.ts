/** A cut through the same terrain as the surrounding forest. The lava ribbon
 * follows the simulation's exact channel, from a breach down into the pool. */
import { CONFIG } from '../../config';
import { clamp, hash, lerp, noise } from '../../iso/math';
import { Geometry, normalOf, type Point } from '../../iso/three/geometry';
import type { Scene } from '../../iso/three/scene';
import type { InfiniteWorld } from '../infinite';
import { lavaPoint, lavaSegments, type Volcano } from '../volcanoes';
import { VolcanicWildlifeAgent } from '../agents/volcanic-wildlife';
import { RISE } from './camera';

const tau = 2 * Math.PI;
interface Facet {
  p: Point;
  /** Signed distance from incandescent rock, normalized to channel width. */
  bank: number;
  flow: number;
  pigment: Point;
}
interface Cone {
  basalt: Geometry;
  molten: Geometry;
  height: number;
  floor: number;
  rocks: { position: Point; radius: number; color: number }[];
  elevation(x: number, y: number, t: number): number;
}

/** One current model per landmark, bounded even when the camera crosses many cells. */
const models = new WeakMap<InfiniteWorld, Map<string, Cone>>();

/** Clip each triangle once. The molten face and its rocky bank use matching
 * positions, so a meander never disappears into the mountain under rotation. */
function split(cone: Cone, a: Facet, b: Facet, c: Facet): void {
  const normal = normalOf(a.p, b.p, c.p);
  const triangle = (p: Facet, q: Facet, r: Facet, hot: boolean) => {
    const mesh = hot ? cone.molten : cone.basalt;
    const vertex = (v: Facet) => mesh.vertex(v.p, normal, hot ? 0xff650e : v.pigment, 0,
      clamp(v.bank + 1, 0, 1), v.flow);
    mesh.face(vertex(p), vertex(q), vertex(r));
  };
  const cut = (p: Facet, q: Facet): Facet => {
    const t = p.bank / (p.bank - q.bank);
    return { p: [lerp(p.p[0], q.p[0], t), lerp(p.p[1], q.p[1], t), lerp(p.p[2], q.p[2], t)],
      bank: 0, flow: lerp(p.flow, q.flow, t), pigment: [179,56,24] };
  };
  const side = a.bank < 0;
  if (side === (b.bank < 0) && side === (c.bank < 0)) return triangle(a,b,c,side);
  if (side === (b.bank < 0)) return split(cone,c,a,b);
  if (side === (c.bank < 0)) return split(cone,b,c,a);
  const ab = cut(a,b), ac = cut(a,c);
  triangle(a,ab,ac,side);
  triangle(ab,b,c,!side);
  triangle(ab,c,ac,!side);
}

/** Smooth the upper channel and expose the terminal pool at the true ground level. */
function ramp(value: number) {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
}

function buildCone(world: InfiniteWorld, v: Volcano): Cone {
  const origin = world.heightAt(v.x, v.y) / RISE;
  const height = v.radius * .88;
  const floor = origin + height;
  const segments = lavaSegments(v);
  const outlet = lavaPoint(v, 0);
  const angle = Math.atan2(outlet.y - v.y, outlet.x - v.x);
  const start = Math.hypot(outlet.x - v.x, outlet.y - v.y);
  const elevation = (x: number, y: number, t: number) =>
    lerp(floor, world.heightAt(x,y) / RISE + .035, ramp(t / .72) ** .66);
  const cone: Cone = { basalt: new Geometry(), molten: new Geometry(), height, floor, elevation, rocks: [] };

  /** Closest point on all 48 hazard segments. Use its station for both
   * downhill advection and the grade across the entire breadth of the flow. */
  function sample(dx: number, dy: number): Facet {
    const x = v.x + dx, y = v.y + dy;
    const distance = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
    const radius = distance / v.radius;
    let gap = Infinity, station = 0, width = .1;
    for (let i = 0; i < segments.length; i++) {
      const { a, b } = segments[i]!;
      const ux = b.x - a.x, uy = b.y - a.y;
      const t = clamp(((x-a.x)*ux + (y-a.y)*uy) / (ux*ux + uy*uy), 0, 1);
      const px = x-a.x-t*ux, py = y-a.y-t*uy, d = px*px+py*py;
      if (d < gap) {
        gap = d;
        station = (i + t) / segments.length;
        width = lerp(a.width,b.width,t);
      }
    }
    const grain = noise(dx*9,dy*9,v.form+80);
    const fault = noise(dx*3.1,dy*3.1,v.form+97);
    const ridge = .55 * Math.sin(11*a+v.form+1.7*fault) + .29 * Math.sin(27*a+1.4*radius);
    const rim = .159 + .037 * fault + .019 * ridge;
    const outward = radius - rim;
    const ground = world.heightAt(x,y) / RISE;
    const profile = Math.max(0, 1 - Math.max(0, outward) * 1.39 + .095 * ridge + .091 * (fault-.5));
    const slope = height * profile ** 1.6;
    const crest = floor + .1 + .24 * (fault-.5) + .09 * ridge;
    const base = ground - .028 + slope + (grain - .55) * (.16 + slope*.036);
    let z = lerp(crest, base, ramp(outward / .14));
    z = lerp(floor, z, ramp((outward+.006) / .029));

    // Secondary fractures branch out from the crater and cool partway down the cone.
    let fissure = Infinity;
    for (let k = 0; k < 6; k++) {
      const direction = angle + .84 + .91*k + .13*Math.sin(radius*13+k) + .12*(fault-.5);
      const end = .37 + .45 * hash(k,v.form,24);
      const offset = Math.abs(Math.sin((direction-a)*.5)) * 2 * distance;
      const span = (.036 + .04 * hash(k,v.form,71)) * (1 - ramp((radius-.21)/(end-.21)));
      fissure = Math.min(fissure, offset / Math.max(.001,span) - 1 + Math.max(0,radius-end)*500);
    }
    // Join the authored outlet to the caldera, including forms whose source
    // starts just outside the rim. The inlet shares the eruption's floor.
    const inlet = Math.hypot(dx - Math.cos(angle)*Math.min(start,distance),
      dy - Math.sin(angle)*Math.min(start,distance)) - .135;
    const bank = Math.min(Math.sqrt(gap) - width, inlet);
    z = lerp(elevation(x,y,station), z, ramp((bank - .01) / .32));
    const side = Math.min(outward * 7, fissure);
    const flow = bank < .04 ? station : Math.max(0, outward);
    const signed = Math.min(side, bank / Math.max(width,.08));
    const heat = 1 - ramp(signed * .44);
    const ash = 40 + 44 * fault + 35 * grain + 25 * ridge;
    const pigment: Point = [ash + heat*99 + 19*fault, ash*.84 - heat*15, ash*.89 - heat*21];
    return { p: [dx,dy,z], bank: signed, flow, pigment };
  }

  // Stagger the grid, preserving an unbroken surface all the way to the ash apron.
  const count = 86, span = Math.max(3.15, v.radius*1.17), stride = 2*span/count;
  let previous: Facet[] = [];
  for (let j=0;j<=count;j++) {
    const row: Facet[] = [];
    for (let i=0;i<=count;i++) {
      const x = (i-count/2 + .42*(hash(i,j,v.form+30)-.5))*stride;
      const y = (j-count/2 + .42*(hash(i,j,v.form+34)-.5))*stride;
      if (x*x+y*y > span*span) continue;
      const point = row[i] = sample(x,y);
      const a = previous[i-1], b = previous[i], c = row[i-1];
      if (a && b && c) {
        split(cone,a,b,c);
        split(cone,c,b,point);
      }
      if (point.bank > .45 && hash(i,j,v.form+42) < .069) {
        const radius = .026 + .15 * hash(i,j,v.form+72) ** 3;
        cone.rocks.push({ position: [v.x+x,v.y+y,point.p[2]], radius,
          color: point.bank < .85 ? 0x7e3527 : hash(i,j,6) < .5 ? 0x504649 : 0x362e36 });
      }
    }
    previous = row;
  }
  return cone;
}

/** A reused vertical cloud patch, blurred radially by the translucent shader. */
function ashPatch() {
  const quad = new Geometry();
  quad.quad([-.5,0,-.5],[.5,0,-.5],[.5,0,.5],[-.5,0,.5]);
  return quad;
}
const plume = ashPatch();

/** Thin intermittent wisps spread downwind. Ember paths are ballistic and
 * keyed to the site, so visiting a second volcano never resets an eruption. */
function eruption(scene: Scene, cone: Cone, v: Volcano) {
  const time = scene.time;
  for (let i = 0; i < CONFIG.world.volcanoes.lavaSmoke * 3; i++) {
    const seed = hash(i,4,v.phase);
    const t = (time * .27 + seed) % 1, a = i * 2.4 + .39 * time;
    const x = v.x + .23*Math.cos(a) + 1.13*t*t;
    const y = v.y + .22*Math.sin(a) - .39*t;
    const s = (.29 + .92*t) * Math.sin(Math.PI*t)**.39;
    const p: Point = [x,y,cone.floor + .07 + 1.92*t];
    const smoky = i%2 ? 0x9a8b83 : 0x5d5257;
    scene.add(plume,p,[s,1,s*1.43],[.19,0,a],t < .13 ? 0xf68c49 : smoky,'mist');
  }
  for (let i=0; i<34; i++) {
    const t = (time * .8 + hash(i,5,v.phase))%1;
    const a = tau * hash(i,7,v.phase), r = (.18 + .64 * hash(i,9,v.phase))*t;
    const z = cone.floor + (1.9 + 2.1*hash(i,11,v.phase))*t - 4.28*t*t;
    const size = .008 + .019*hash(i,8,v.phase);
    scene.oval([v.x + r*Math.cos(a), v.y + r*Math.sin(a), z],
      [size,size,size*1.42], i%3 ? 0xffab19 : 0xffe876,undefined,'glow',5);
  }
  for (let i=0; i<CONFIG.world.volcanoes.lavaParticles; i++) {
    const t = (time * CONFIG.world.volcanoes.lavaFlowSpeed + hash(i,18,v.phase))%1;
    const p = lavaPoint(v,t), a = hash(i,20,v.phase);
    const offset = (a-.5)*p.width*1.37;
    const x=p.x+offset*p.normalX, y=p.y+offset*p.normalY;
    const z=cone.elevation(x,y,t);
    const bubble = Math.sin((time*1.93+a*7.4)*Math.PI)**2;
    const r = .012 + .027 * bubble;
    scene.oval([x,y,z+.01],[r,r,r*.7],i%5 ? 0xffad15 : 0x99341b,undefined,'glow',6);
    if (i%7 === 0) {
      const age = (time*.65+a)%1, size=.34*Math.sin(age*Math.PI);
      scene.add(plume,[x+.18*age,y,z+.38*age],[size,1,size],[0,0,-.8],0xb9a196,'mist');
    }
  }
}

/** Only the active site's time-dependent material, particles and smoke can move. */
export function volcano(scene: Scene, world: InfiniteWorld, v: Volcano, active: boolean) {
  if (!scene.visible(v.x,v.y,1,4.5)) return;
  let cache = models.get(world);
  if (!cache) { cache = new Map(); models.set(world,cache); }
  let cone = cache.get(v.id);
  if (!cone) {
    if (cache.size >= 4) cache.delete(cache.keys().next().value!);
    cone = buildCone(world,v);
    cache.set(v.id,cone);
  }
  scene.add(cone.basalt,[v.x,v.y,0],undefined,undefined,undefined,'rock');
  scene.add(cone.molten,[v.x,v.y,0],undefined,undefined,undefined,active ? 'lava' : 'solid');
  for (const { position, radius, color } of cone.rocks) {
    if (radius*scene.scale < 2 || !scene.visible(...position,radius)) continue;
    scene.oval(position,[radius,radius*.79,radius*.92],color,[0,.4,position[0]*7],'rock',5);
  }
  if (active) eruption(scene,cone,v);
}

/** Match the established encounter clock and the ash left at a previous contact. */
export function drawAsh(scene: Scene, world: InfiniteWorld, alpha: number) {
  for (const actor of world.agents) {
    if (!(actor instanceof VolcanicWildlifeAgent)) continue;
    if (actor.ashRemaining > 0) {
      const {ashX:x,ashY:y}=actor;
      const radius=.17*Math.min(1,actor.ashRemaining/8);
      scene.oval([x,y,world.heightAt(x,y)/RISE+.012],[radius,radius,.018],0x413938,undefined,'rock',8);
    }
    const {x,y}=actor;
    if (!scene.visible(x,y,.3,1)) continue;
    const t=lerp(actor.previousElapsed,actor.elapsed,alpha);
    const z=world.heightAt(x,y)/RISE;
    if (actor.phase==='burn') {
      const life=clamp(1-t/CONFIG.world.volcanoes.burnSeconds,0,1);
      for(let i=0;i<6;i++){
        const h=life*(.28+.11*Math.sin(t*18+i));
        const p:Point=[x+.08*Math.sin(i*2.4),y+.08*Math.cos(i*2.4),z+.05];
        scene.limb(p,[p[0]+.03,p[1],p[2]+h],.06*life,0xff9322,0,'lava');
      }
    } else if (actor.phase==='waiting'&&t<1.6){
      const size=.48*Math.sin(t/1.6*Math.PI);
      for(let i=0;i<6;i++)scene.add(plume,[x+.19*Math.sin(i),y+.19*Math.cos(i),z+.16+.3*t],
        [size,1,size],[0,0,i*2.4],0x958785,'mist');
    }
  }
}
