/** Narrow-phase wildlife clearance. Body axes follow heading and articulated head posture. */
import { clamp } from '../iso/math';
import type { Vec2 } from '../iso/math';

/** World-tile capsule endpoints use the local ground as the vertical datum. */
interface Axis extends Vec2 { z:number }
interface Capsule { start:Axis; end:Axis; radius:number }
interface BodyPose extends Vec2 {
  kind:string; heading?:number; altitude?:number; size?:number; state?:string|number;
}

/** Hip x, chest x, rib height and radius, nose x, head height and radius.
 * World units at adult scale. Legs and flexible appendages are intentionally excluded. */
const dimensions:Record<string,readonly [number,number,number,number,number,number,number]>={
  deer:[-.094,.084,.182,.058,.175,.285,.052],
  elephant:[-.156,.108,.294,.128,.216,.383,.099],
  giraffe:[-.097,.102,.266,.062,.206,.549,.041],
  bison:[-.136,.121,.282,.111,.268,.251,.092],
  hippo:[-.151,.146,.218,.118,.343,.223,.107],
  zebra:[-.11,.098,.195,.067,.211,.293,.047],
  blackBear:[-.134,.116,.211,.105,.26,.259,.073],
  tiger:[-.129,.131,.204,.085,.256,.24,.06],
  jaguar:[-.087,.081,.134,.057,.167,.163,.047],
  wolf:[-.083,.069,.117,.044,.147,.158,.041],
  crocodile:[-.117,.099,.035,.048,.204,.035,.027],
};

/** The long neck of a browser and the muzzle of a grazing animal need different clearance. */
function capsules(a:BodyPose, radius:number, ground:number):Capsule[] {
  const base=ground+(a.altitude??0)/(48*Math.sqrt(6));
  const shape=dimensions[a.kind];
  if(!shape || a.heading===undefined) {
    const center={x:a.x,y:a.y,z:base+radius*.6};
    return [{start:center,end:center,radius}];
  }
  const scale=clamp(a.size??1,0,1.5);
  const ux=Math.cos(a.heading)*scale,uy=Math.sin(a.heading)*scale;
  const [hip,chest,height,width,snout,headZ,headRadius]=shape;
  const stand=a.kind==='blackBear'&&(a.state==='stand'||a.state==='pick');
  const low=a.state==='graze'||a.state==='forage'||a.state==='sniff';
  const point=(x:number,z:number):Axis=>({x:a.x+x*ux,y:a.y+x*uy,z:base+z*scale});
  const shoulder=point(stand?0:chest,height+(stand?.212:0));
  const level=low?(a.kind==='giraffe'?.412:headRadius):headZ;
  const muzzle=point(stand?.108:snout+(low?.036:0),stand?.522:level);
  return [
    {start:point(hip,height),end:shoulder,radius:width*scale},
    {start:shoulder,end:muzzle,radius:headRadius*scale},
  ];
}

/** Closest pair on two finite segments. Clamp after projecting onto each
 * endpoint so that parallel axes and zero-length (round) bodies stay valid. */
function allowed(a:Capsule,b:Capsule,vx:number,vy:number,vz:number):boolean {
  const ax=a.end.x-a.start.x,ay=a.end.y-a.start.y,az=a.end.z-a.start.z;
  const bx=b.end.x-b.start.x,by=b.end.y-b.start.y,bz=b.end.z-b.start.z;
  const x=b.start.x-a.start.x,y=b.start.y-a.start.y,z=b.start.z-a.start.z;
  const aa=ax*ax+ay*ay+az*az,bb=bx*bx+by*by+bz*bz,ab=ax*bx+ay*by+az*bz;
  const ar=ax*x+ay*y+az*z,br=bx*x+by*y+bz*z;
  const determinant=aa*bb-ab*ab;
  let s=determinant>1e-12?clamp((ar*bb-br*ab)/determinant,0,1):0;
  const t=bb>0?clamp((ab*s-br)/bb,0,1):0;
  if(aa>0) s=clamp((ar+ab*t)/aa,0,1);
  const dx=x+bx*t-ax*s,dy=y+by*t-ay*s,dz=z+bz*t-az*s;
  const approach=vx*dx+vy*dy+vz*dz;
  if(approach<=0)return true;
  const distance=Math.sqrt(dx*dx+dy*dy+dz*dz);
  // Split free space equally between movers using their common start-of-tick positions.
  return 2*approach<=distance*(distance-a.radius-b.radius);
}

/** Cross-test each body axis against both the torso and the neck of its neighbor. */
export function poseClear(a:BodyPose,b:BodyPose,radiusA:number,radiusB:number,
  groundA:number,groundB:number,vx:number,vy:number,vz:number):boolean {
  const first=capsules(a,radiusA,groundA);
  const second=capsules(b,radiusB,groundB);
  for(const left of first) for(const right of second) if(!allowed(left,right,vx,vy,vz)) return false;
  return true;
}

/** Only larger species extend beyond the original general-purpose body discs. */
export function extraReach(kind:string):number {
  const profile=dimensions[kind];
  return profile?Math.max(0,profile[4]+profile[6]+.036):0;
}
