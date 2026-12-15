/** Runtime articulated parts in animal-local coordinates. +X is the nose, +Z is up. */
import type { Point, Tint } from '../../iso/three/geometry';
import type { Material, Scene } from '../../iso/three/scene';
import { lerp } from '../../iso/math';
import { terrainElevation } from './terrain';
import type { InfiniteWorld } from '../infinite';

/** Match the 192 × 96 projection's vertical scale at the default camera pitch. */
export const RISE = 48 * Math.sqrt(6);
/** Orthographic scale of the authored wildlife rigs in world tiles. */
export const UNIT = Math.SQRT1_2 / 96;
export const INK = 0x211d22;
export const IVORY = 0xffebc6;
export const SIDES = [-1, 1] as const;

/** Classify the underlying skin or plumage once per rig. */
export function bodySurface(kind:string):Material {
  switch(kind) {
    case 'duck': case 'pelican': case 'macaw': case 'parakeet': case 'kingfisher':
    case 'seagull': case 'toucan': case 'hawk': case 'vulture': return 'feather';
    case 'koi': case 'fish': case 'crocodile': case 'boa': case 'smallSnake': return 'scale';
    case 'hippo': case 'elephant': case 'whale': case 'toad': case 'crab': return 'hide';
    case 'monk': return 'cloth';
    default: return 'fur';
  }
}

/** A brief motion separated by stillness. Modulated spacing keeps the two ears independent. */
export function twitch(clock:number, side:number):number {
  const t=clock*(side<0?1.67:1.41)+side*1.9+.47*Math.sin(clock*.91+side);
  return Math.max(0,Math.cos(t))**18;
}

/** A quick look, short hold and slower return, with intervening quiet periods. */
export function glance(clock:number):number {
  const t=clock*.96+.23*Math.sin(clock*1.37);
  const side=Math.sin(t*.63);
  const glance=Math.cos(t);
  const width=Math.sin(t)>0?.42:.13;
  const u=Math.max(0,Math.min(1,(glance-.49)/width));
  return side*u*u*(3-2*u);
}

/** A small offset from a joint, preserving the local coordinate system. */
export function offset(p: Point, x: number, y = 0, z = 0): Point {
  return [p[0] + x, p[1] + y, p[2] + z];
}

/** Interpolated joint position on a segment. */
export function between(a: Point, b: Point, t: number): Point {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

/** The signed shore can cut a bank below the interpolated terrain. Limit
 * support depth to the shallow wading range, including on coarse terrain. */
export function supportZ(world:InfiniteWorld,x:number,y:number):number {
  const tile=world.tileAt(x,y);
  return tile?Math.max(-.034,terrainElevation(tile,x,y)):world.heightAt(x,y)/RISE;
}

/** Per-frame skeleton root. Reuse unit solids on the GPU across species and clips. */
export class Rig {
  readonly cos: number;
  readonly sin: number;
  readonly detail: boolean;
  readonly close: boolean;
  readonly breath: number;

  constructor(readonly scene: Scene, readonly world: InfiniteWorld, readonly origin: Point,
    readonly heading: number, readonly scale: number, readonly state: string,
    readonly phase: number, readonly form: number, readonly clock: number,
    readonly surface:Material='fur') {
    this.cos = Math.cos(heading);
    this.sin = Math.sin(heading);
    // Projected radii select face markings and tessellation, never the motion clock.
    this.detail = scene.scale * scale >= 15;
    this.close = scene.scale * scale >= 37;
    const cycle=clock*2.1+.38*Math.sin(clock*.83+form);
    this.breath = .87*Math.sin(cycle)-.13*Math.cos(2*cycle);
  }

  /** Apply the model scale once, after the pose is evaluated. */
  point([x, y, z]: Point): Point {
    return [
      this.origin[0] + (x * this.cos - y * this.sin) * this.scale,
      this.origin[1] + (x * this.sin + y * this.cos) * this.scale,
      this.origin[2] + z * this.scale,
    ];
  }

  /** A contact on the actual slope, measured in the joint's local space. */
  ground(x: number, y: number): number {
    const [wx, wy] = this.point([x, y, 0]);
    return (supportZ(this.world,wx,wy) - this.origin[2]) / this.scale;
  }

  /** Radial parts share one geometry per detail level across every species. */
  oval(center: Point, radii: Point, color: Tint, pitch = 0, yaw = 0, roll = 0, surface?:Material): void {
    const radius = Math.max(...radii);
    const segments = radius < .095 ? 5 : this.close ? 12 : this.detail ? 8 : 6;
    this.scene.oval(this.point(center), [radii[0]*this.scale, radii[1]*this.scale, radii[2]*this.scale],
      color, [roll, -pitch, this.heading + yaw], surface??(radius < .064 ? 'solid' : this.surface), segments);
  }

  /** Tapered bones join the two live joint positions exactly. */
  rod(a: Point, b: Point, radius: number, color: Tint, taper = .75, surface?:Material): void {
    this.scene.limb(this.point(a), this.point(b), this.scale * radius, color, taper,
      surface??(radius < .032 ? 'solid' : this.surface), this.close ? 8 : 5);
  }

  /** Rounded muscle or feather along an arbitrary axis, with controllable cross section. */
  span(a: Point, b: Point, radius: number, color: Tint, thickness = radius, roll = 0): void {
    const dx = b[0]-a[0], dy = b[1]-a[1], dz = b[2]-a[2];
    this.oval(between(a,b,.5), [Math.hypot(dx,dy,dz)*.5 + thickness*.4, radius, thickness], color,
      Math.atan2(dz, Math.hypot(dx,dy)), Math.atan2(dy,dx),roll);
  }

  /** Brief closure and a small corneal highlight on near animals. */
  eye(p: Point, side: number, radius: number, ring?: Tint, yaw=0): void {
    if (this.detail && ring) this.oval(p, [radius*1.45, radius*.72, radius*1.5], ring,0,yaw,0,'solid');
    const pulse = Math.cos(this.clock*1.31+.42*Math.sin(this.clock*.73));
    const blink = this.surface==='scale'?1:1-.91*Math.max(0,pulse)**338;
    const x=Math.cos(yaw),y=Math.sin(yaw);
    const eye = offset(p, radius*(.15*x-side*.47*y), radius*(.15*y+side*.47*x));
    this.oval(eye, [radius, radius*.71, radius*blink], INK,0,yaw,0,'solid');
    if (this.close && blink > .8) {
      const r = radius*.3;
      this.oval(offset(eye,r*x-side*radius*.56*y,r*y+side*radius*.56*x,r),[r,r,r],0xfffbea);
    }
  }
}
