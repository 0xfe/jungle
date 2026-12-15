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
import { stage } from './charring';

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
    // Raised, broken caldera lip. Wind-scoured layers become progressively
    // lower toward the valley, with the original cut kept open at its outlet.
    const crest = floor + .19 + .36 * (fault-.5) + .105 * ridge + .05*(grain-.5);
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
    // Mineral bands follow tilted strata rather than tracking the triangles.
    const layer = noise(2.1*dx+dy, 14*z+1.1*dy+grain*.6,v.form+58);
    const sulfur = stage(layer,.63,.84) * stage(radius,.14,.23);
    const ash = 29 + 37*fault + 31*grain + 19*ridge + 23*layer;
    const pigment: Point = [ash + heat*99 + 20*fault + 38*sulfur,
      ash*.84 - heat*15 + 24*sulfur, ash*.9 - heat*21 + 5*sulfur];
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
  // Vents breathe in irregular groups. Evaluate at birth so the gas and
  // tephra already in flight keep their trajectory across pulse boundaries.
  function pulse(birth:number) {
    const cycle=(birth+v.phase)/8.5,slot=Math.floor(cycle);
    const phase=(cycle-slot)*8.5;
    return (.36+.64*hash(slot,v.form,v.phase))*stage(phase,0,.6)*(1-stage(phase,.65,2.1));
  }
  for (let i = 0; i < CONFIG.world.volcanoes.lavaSmoke * 5; i++) {
    const seed = hash(i,4,v.phase);
    const t = (time * .27 + seed) % 1, a = i * 2.4 + .39 * time;
    const pressure=pulse(time-t/.27);
    const eddy=.17+.19*t;
    const x = v.x + eddy*Math.cos(a+4*t) + 1.13*t*t;
    const y = v.y + eddy*Math.sin(a+4*t) - .39*t;
    const s = (.31 + .95*t + .29*pressure) * Math.sin(Math.PI*t)**.39;
    const p: Point = [x,y,cone.floor + .07 + (1.92+.8*pressure)*t];
    const shade=(i%2 ? 149 : 97)-38*pressure;
    const glow=1-stage(t,.03,.23);
    scene.add(plume,p,[s,1,s*1.43],[.19,0,a],
      [shade+glow*116,shade*.94+glow*33,shade*.96-glow*30],'mist');
  }
  for (let i=0; i<34; i++) {
    const t = (time * .8 + hash(i,5,v.phase))%1;
    const pressure=pulse(time-t/.8),power=.73+.94*pressure;
    const a = tau * hash(i,7,v.phase), r = (.18 + .69 * hash(i,9,v.phase))*t*power;
    const speed=(1.9 + 1.82*hash(i,11,v.phase))*power;
    const z = cone.floor + speed*t - 6.4*t*t;
    const size = (.008 + .019*hash(i,8,v.phase))*(1+pressure)*(1-stage(t,.75,1));
    if(z<cone.floor-1.2||size<.001)continue;
    const stone=t>.42&&i%3===0;
    scene.oval([v.x + r*Math.cos(a), v.y + r*Math.sin(a), z],
      [size,size,size*1.42],stone?0x60352b:i%3?0xffab19:0xffe876,[i,8*t,a],stone?'rock':'glow',5);
  }
  for (let i=0; i<CONFIG.world.volcanoes.lavaParticles; i++) {
    const t = (time * CONFIG.world.volcanoes.lavaFlowSpeed + hash(i,18,v.phase))%1;
    const p = lavaPoint(v,t), a = hash(i,20,v.phase);
    const offset = (a-.5)*p.width*1.37;
    const x=p.x+offset*p.normalX, y=p.y+offset*p.normalY;
    const z=cone.elevation(x,y,t);
    const bubble = Math.sin((time*1.93+a*7.4)*Math.PI)**2;
    const r = .004 + .016 * bubble;
    // The dark upper layer rafts downstream, rotating in the calmer pool.
    // Keep the upstream end narrow and the ground-level pool partly exposed.
    if(i%4===0){
      const crust=(.02+.052*a)*stage(t,0,.09)*(1-stage(t,.9,1));
      if(crust>.001)scene.oval([x,y,z+.009],[crust,crust*.63,crust*.32],0x4f2c2a,
        [0,1.03*(1-stage(t,.53,.73)),Math.atan2(-p.normalX,p.normalY)+a*2*t],'rock',6);
    } else scene.oval([x,y,z+.005],[r,r,r*.7],0xff7515,undefined,'glow',6);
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

/** Powder collects on top of the molten surface instead of inside the ground. */
function deposit(scene:Scene,world:InfiniteWorld,x:number,y:number,amount:number) {
  if(amount<=.001||!scene.visible(x,y,.12,.45))return;
  const z=world.heightAt(x,y)/RISE+.046;
  for(let i=0;i<12;i++){
    const radius=i===0?.13:.03+.035*hash(i,17,world.seed);
    const r=amount*radius,a=i*2.4,d=.045*Math.sqrt(i);
    scene.oval([x+d*Math.cos(a),y+d*Math.sin(a),z],
      [r,r*.88,r*.22],i%3===1?0x7d716a:0x3e3433,[0,0,a],'rock',6);
  }
}

/** Flame tongues follow a moving hot front. A few embers ride the same draft
 * as the smoke, outlasting the tips without obscuring the dark silhouette. */
function contact(scene:Scene,world:InfiniteWorld,actor:VolcanicWildlifeAgent,t:number) {
  const {x,y,heading,size}=actor;
  if(!scene.visible(x,y,.35,1.5))return;
  const progress=t/CONFIG.world.volcanoes.burnSeconds;
  const z=world.heightAt(x,y)/RISE+.04;
  const strength=stage(progress,0,.13)*(1-stage(progress,.3,.59));
  deposit(scene,world,x,y,stage(progress,.69,.95));
  const up=actor.kind==='giraffe'?1.42:1;
  for(let i=0;i<16;i++){
    const angle=i*2.4,swirl=Math.sin(12*t+angle);
    const forward=Math.sin(angle)*.144*size,across=Math.cos(angle)*.063*size;
    const px=x+Math.cos(heading)*forward-Math.sin(heading)*across;
    const py=y+Math.sin(heading)*forward+Math.cos(heading)*across;
    const height=(.17+.11*hash(i,6,world.seed)+.068*swirl)*strength*up*size;
    if(height>.002) {
      const start:Point=[px,py,z];
      const middle:Point=[px+.014*swirl,py+.013*Math.cos(angle+7*t),z+height*.36];
      const curl:Point=[px+.023*Math.sin(10*t+angle),py+.025*swirl,z+height*.72];
      const tip:Point=[px+.017+.029*Math.sin(14*t+angle),py+.036*swirl,z+height];
      const f=.016*strength*(.83+.23*swirl);
      scene.limb(start,middle,f,0xff8f16,.75,'glow',6);
      scene.limb(middle,curl,f*.75,0xff5812,.5,'glow',6);
      scene.limb(curl,tip,f*.375,0xe43c0f,0,'glow',6);
      scene.add(plume,middle,[.089*strength,1,height*.94],[.06,0,angle],0xff8b16,'mist');
    }
    const age=(t*.76+hash(i,8,world.seed))%1;
    const flame=stage(progress,0,.22)*(1-stage(progress,.38,.71));
    if(flame>.01){
      const r=.008*flame*Math.sin(Math.PI*age);
      scene.oval([px+.11*age*age,py+.024*swirl,z+(.23+.28*age)*up],
        [r,r,r*1.48],0xffaf13,undefined,'glow',4);
    }
    const haze=stage(progress,.06,.23)*(1-stage(progress,.75,1));
    const width=(.18+.26*age)*Math.sin(Math.PI*age)*haze;
    if(width>.001)scene.add(plume,[px+.26*age*age,py+.059*Math.sin(t+angle),z+.07+.61*age],
      [width,1,width*1.3],[.11,0,angle],progress>.57?0x948881:0x5d5254,'mist');
  }
}

/** Reuse the encounter's serialized ash clock even after a hidden replacement. */
export function drawAsh(scene:Scene,world:InfiniteWorld,alpha:number) {
  for(const actor of world.agents){
    if(!(actor instanceof VolcanicWildlifeAgent))continue;
    if(actor.ashRemaining>0)deposit(scene,world,actor.ashX,actor.ashY,Math.min(1,actor.ashRemaining/8));
    if(actor.phase==='burn')contact(scene,world,actor,lerp(actor.previousElapsed,actor.elapsed,alpha));
  }
}
