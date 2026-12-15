/** Headless interface for a camera-relative frame. Positions use the same units on all axes. */
import { cylinder, rgb, sphere, type Geometry, type Point, type Tint } from './geometry';
/** Distinct finish families share geometry and select texture-array layers at draw time. */
export type Material='solid'|'leaf'|'bark'|'water'|'ground'|'glow'|'mist'|'rain'|'fur'|'lava'|'rock'
  |'feather'|'hide'|'scale'|'cloth'|'metal'|'timber'|'stone'|'ceramic'|'frond'|'paper';
export interface Scene {
  readonly time:number;
  /** Backing pixels per horizontal world unit. */
  readonly scale:number;
  /** Optional quality reduction, independent of projection and simulation. */
  readonly reduced?:boolean;
  readonly x:number;
  readonly y:number;
  /** Frustum test with conservative world-space bounding radius. */
  visible(x:number,y:number,z:number,radius:number):boolean;
  /** Add one opaque instance. Scale along local XYZ then rotate about X, Y, Z (radians). */
  add(mesh:Geometry,position:Point,scale?:Point,rotation?:Point,tint?:Tint,material?:Material,phase?:number):void;
  /** Orient a unit cylinder along a segment, with optional taper (0, .25, .5, .75, 1). */
  limb(a:Point,b:Point,radius:number,tint:Tint,taper?:number,material?:Material,sides?:number):void;
  /** Radii in world units, rotation in radians. */
  oval(center:Point,radii:Point,tint:Tint,rotation?:Point,material?:Material,segments?:number):void;
}

export interface Camera {
  x:number; y:number; scale:number; width:number; height:number;
  /** Clockwise azimuth from the classic isometric view and elevation above the horizon. */
  yaw:number; pitch:number;
}

/** Basis shared by projection, visibility, picking and listener steering. */
export function basis(yaw:number,pitch:number) {
  const a=Math.PI/4+yaw;
  return {cos:Math.cos(a),sin:Math.sin(a),up:Math.sin(pitch),forward:Math.cos(pitch)};
}
export function groundDelta(camera:Camera,dx:number,dy:number) {
  const {sin,cos,up}=basis(camera.yaw,camera.pitch);
  return {x:(dx*sin+dy*cos/up)/camera.scale,y:(-dx*cos+dy*sin/up)/camera.scale};
}
export const STRIDE=16;
const unit:Point=[1,1,1],zero:Point=[0,0,0];
/** Column-major affine transforms plus tint and wind phase. Translation is relative to the eye. */
export class Batch {
  data=new Float32Array(STRIDE*4);
  count=0;
  constructor(readonly mesh:Geometry,readonly material:Material) {}
  append(p:Point,s:Point,r:Point,tint:Tint,phase:number,x:number,y:number):void{
    const i=this.count++*STRIDE;
    if(i>=this.data.length){
      const larger=new Float32Array(this.data.length*2);
      larger.set(this.data);this.data=larger;
    }
    const d=this.data;
    const cx=Math.cos(r[0]),sx=Math.sin(r[0]),cy=Math.cos(r[1]),sy=Math.sin(r[1]),cz=Math.cos(r[2]),sz=Math.sin(r[2]);
    d[i]=cz*cy*s[0]; d[i+1]=sz*cy*s[0]; d[i+2]=-sy*s[0];
    d[i+3]=(cz*sy*sx-sz*cx)*s[1];d[i+4]=(sz*sy*sx+cz*cx)*s[1];d[i+5]=cy*sx*s[1];
    d[i+6]=(cz*sy*cx+sz*sx)*s[2];d[i+7]=(sz*sy*cx-cz*sx)*s[2];d[i+8]=cy*cx*s[2];
    d[i+9]=p[0]-x;d[i+10]=p[1]-y;d[i+11]=p[2];
    const color=rgb(tint);
    d[i+12]=color[0]/255;d[i+13]=color[1]/255;d[i+14]=color[2]/255;d[i+15]=phase;
  }
}

/** Reuse current meshes only. Obsolete terrain is released when its owner leaves the view. */
export class Frame3D implements Scene {
  /** Consecutive mist and rain draws retain painter order, independent of GPU cache history. */
  readonly transparent:{batch:Batch;start:number;count:number}[]=[];
  readonly batches=new Map<Geometry,Map<Material,Batch>>();
  time=0;
  reduced=false;
  instances=0;
  triangles=0;
  private axes=basis(0,Math.PI/6);
  constructor(public camera:Camera){this.begin(camera,0);}
  get x(){return this.camera.x;}
  get y(){return this.camera.y;}
  get scale(){return this.camera.scale;}
  begin(camera:Camera,time:number) {
    this.transparent.length=0;
    this.camera=camera; this.time=time;this.instances=0;this.triangles=0;
    this.axes=basis(camera.yaw,camera.pitch);
    for(const [mesh,group] of this.batches){
      for(const [material,batch] of group){
        if(!batch.count)group.delete(material);
        batch.count=0;
      }
      if(!group.size)this.batches.delete(mesh);
    }
  }
  visible(x:number,y:number,z:number,radius:number):boolean{
    const {sin,cos,up,forward}=this.axes;
    const dx=x-this.x,dy=y-this.y;
    return Math.abs(dx*sin-dy*cos)<this.camera.width/(2*this.scale)+radius &&
      Math.abs((dx*cos+dy*sin)*up-z*forward)<this.camera.height/(2*this.scale)+radius;
  }
  add(mesh:Geometry,p:Point,s:Point=unit,r:Point=zero,tint:Tint=0xffffff,material:Material='solid',phase=0) {
    if(!mesh.indices.length)return;
    let group=this.batches.get(mesh);
    if(!group){group=new Map();this.batches.set(mesh,group);}
    let batch=group.get(material);
    if(!batch){batch=new Batch(mesh,material);group.set(material,batch);}
    if(material==='rain'||material==='mist'){
      const last=this.transparent.at(-1);
      if(last?.batch===batch)last.count++;
      else this.transparent.push({batch,start:batch.count,count:1});
    }
    batch.append(p,s,r,tint,phase,this.x,this.y);
    this.instances++;this.triangles+=mesh.indices.length/3;
  }
  oval(center:Point,radii:Point,tint:Tint,rotation:Point=zero,material:Material='solid',segments=10) {
    this.add(sphere(segments),center,radii,rotation,tint,material);
  }
  limb(a:Point,b:Point,radius:number,tint:Tint,taper=1,material:Material='solid',sides=7){
    const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2],len=Math.hypot(dx,dy,dz);
    if(len<1e-7)return;
    this.add(cylinder(sides,taper),a,[radius,radius,len],[0,Math.atan2(Math.hypot(dx,dy),dz),Math.atan2(dy,dx)],tint,material);
  }
}
