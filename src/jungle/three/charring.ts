/** Burn the actual articulated silhouette. Each limb retains its pose as heat
 * rises, then fragments into a few windborne flakes at its own position. */
import { CONFIG } from '../../config';
import { clamp, hash, lerp } from '../../iso/math';
import { rgb, type Point, type Tint } from '../../iso/three/geometry';
import type { Scene } from '../../iso/three/scene';
import type { VolcanicWildlifeAgent } from '../agents/volcanic-wildlife';
import type { InfiniteWorld } from '../infinite';
import { RISE, supportZ } from './wildlife-rig';

/** Continuous stage boundaries also hold for sub-frame interpolation. */
export function stage(value:number,start:number,end:number) {
  const u=clamp((value-start)/(end-start),0,1);
  return u*u*(3-2*u);
}

/** Fade a surface through glowing rust into porous charcoal. */
function char(color:Tint,heat:number,coal:number):Point {
  const tint=rgb(color),ember=4*heat*(1-heat);
  return [
    lerp(tint[0],coal,heat)+143*ember,
    lerp(tint[1],coal*.83,heat)+28*ember,
    lerp(tint[2],coal*.82,heat)
  ];
}

/** Pin pose clocks at contact. Progress comes from the serialized encounter
 * clock alone, so switching cameras never restarts the disintegration. */
export function charring(scene:Scene,world:InfiniteWorld,actor:VolcanicWildlifeAgent,alpha:number):Scene {
  const t=lerp(actor.previousElapsed,actor.elapsed,alpha);
  const progress=t/CONFIG.world.volcanoes.burnSeconds;
  const {x,y}=actor,base=supportZ(world,x,y),floor=world.heightAt(x,y)/RISE+.037;
  const sink=stage(progress,.48,.82),seed=actor.volcano.phase;
  const height=actor.size*(actor.kind==='giraffe'?.95:.41);

  /** Collapse the charred shape toward its own resting place, then erode it. */
  function lower(p:Point):Point {
    const dz=p[2]-base;
    return [p[0]+sink*dz*.12,p[1]-sink*dz*.08,
      lerp(base,floor,stage(progress,0,.09))+dz*(1-.77*sink)];
  }

  /** One flake follows the updraft, loses its heat, then fades into the wind. */
  function fleck(p:Point,key:number,u:number) {
    if(u<=0||u>=1)return;
    const angle=hash(key,31,seed)*Math.PI*2;
    const radius=u*(.1+.39*hash(key,32,seed));
    const size=(.005+.009*hash(key,33,seed))*Math.sin(Math.PI*u)**.5;
    const hot=u<.29&&hash(key,35,seed)<.38;
    const color=hot?0xff922c:hash(key,36,seed)<.52?0x3c3533:0xa39589;
    const z=p[2]+u*(.24+.53*hash(key,34,seed))-.27*u*u;
    scene.oval([p[0]+Math.cos(angle+u)*radius+.21*u*u,p[1]+Math.sin(angle+u)*radius,z],
      [size,size*.48,size*.73],color,[u*8,angle,u*11],hot?'glow':'rock',4);
  }

  /** A local heat front moves from feet to head. A second front breaks the
   * blackened shell from its upper edges first. Stable spatial keys avoid
   * changing other pieces when a detail tier adds an eye or a stripe. */
  function part(p:Point,color:Tint) {
    const h=clamp((p[2]-base)/height,0,1);
    const key=Math.round((p[0]-x)*119)*997+Math.round((p[1]-y)*119)*37+Math.round(h*61);
    const variation=hash(key,19,seed);
    const heat=stage(progress,.19*h+.04*variation,.28+.18*h);
    const start=.54+.14*(1-h)+.06*variation;
    const remain=1-stage(progress,start,start+.145);
    const center=lower(p);
    if(progress>start){
      for(let i=0;i<3;i++)fleck(center,key*3+i,(progress-start-i*.027)/.205);
    }
    return {center,remain,tint:char(color,heat,22+22*variation)};
  }

  /** Scale local radii while the fragment dissolves, preserving leg contact. */
  const shrink=(r:Point,f:number):Point=>[r[0]*f,r[1]*f,r[2]*f*(1-.62*sink)];
  return {
    x:scene.x,y:scene.y,time:scene.time-t,scale:scene.scale,reduced:scene.reduced,
    visible:(...args)=>scene.visible(...args),
    add(mesh,p,r=[1,1,1],rotation,color=0xffffff,material,phase){
      const piece=part(p,color);
      if(piece.remain>.001)scene.add(mesh,piece.center,shrink(r,piece.remain),rotation,piece.tint,material,phase);
    },
    oval(p,r,color,rotation,material,segments){
      const piece=part(p,color);
      if(piece.remain>.001)scene.oval(piece.center,shrink(r,piece.remain),piece.tint,rotation,material,segments);
    },
    limb(a,b,r,color,taper,material,sides){
      const piece=part([(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2],color);
      if(piece.remain>.001)scene.limb(lower(a),lower(b),r*piece.remain,piece.tint,taper,material,sides);
    }
  };
}
