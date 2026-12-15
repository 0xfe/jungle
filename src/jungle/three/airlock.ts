/** Cut a walkable airlock into each retained hull. World-space stations are
 * shared by the telescope, the deck, both feet and the ship's controller. */
import { spacecraftMesh } from '../../../scripts/art/space-visitors';
import type { Vertex } from '../../iso/bake/mesh';
import { clamp, lerp } from '../../iso/math';
import { Geometry, type Point } from '../../iso/three/geometry';
import type { Scene } from '../../iso/three/scene';
import type { SpacecraftAgent } from '../agents/spacecraft';
import { AIRLOCK, rampStation } from '../boarding';
import type { SpaceKind } from '../ecology';
import type { InfiniteWorld } from '../infinite';
import { supportZ } from './wildlife-rig';

const {threshold, foot, deck, halfWidth, headroom, bulkhead} = AIRLOCK;
const top = deck + headroom;
const hulls = new Map<string,Geometry>();

/** The hull sits on the terrain, while the ramp seats independently on the bank. */
function groundAtFoot(world:InfiniteWorld, ship:SpacecraftAgent) {
  return supportZ(world,ship.x+Math.cos(ship.heading)*foot,ship.y+Math.sin(ship.heading)*foot)+.006;
}

/** The feet sample the same plane as the ramp, including on sloping terrain. */
export function boardingHeight(world:InfiniteWorld,ship:SpacecraftAgent,x:number,y:number) {
  const d=rampStation(x,y,ship.x,ship.y,ship.heading);
  const lateral=rampStation(x,y,ship.x,ship.y,ship.heading+Math.PI/2);
  if(d<-.025 || d>foot || Math.abs(lateral)>halfWidth)return supportZ(world,x,y);
  const t=clamp((d-threshold)/(foot-threshold),0,1);
  return lerp(supportZ(world,ship.x,ship.y)+deck,groundAtFoot(world,ship),t);
}

/** Split a convex polygon by a signed plane, preserving smooth shading at the cut. */
function split(poly:Vertex[],distance:(p:Point)=>number) {
  const keep:Vertex[]=[],inside:Vertex[]=[];
  let a=poly.at(-1)!,da=distance(a.position);
  for(const b of poly){
    const db=distance(b.position);
    if((da<0)!==(db<0)){
      const f=da/(da-db);
      const mix=(u:Point,v:Point):Point=>[lerp(u[0],v[0],f),lerp(u[1],v[1],f),lerp(u[2],v[2],f)];
      const cut={position:mix(a.position,b.position),normal:mix(a.normal,b.normal)};
      keep.push(cut);inside.push(cut);
    }
    (db<0?keep:inside).push(b);
    a=b;da=db;
  }
  return {keep,inside};
}

/** Only subtract the forward tunnel. The discarded middle must remain empty
 * through the entire hull, including glass, the old hatch and light strips. */
const planes:((p:Point)=>number)[]=[
  p=>p[0]-bulkhead,p=>p[1]+halfWidth,p=>halfWidth-p[1],p=>p[2]-deck,p=>top-p[2]
];
export function openHull(kind:SpaceKind,beacon:number) {
  const key=kind+'/'+beacon;
  let hull=hulls.get(key);
  if(hull)return hull;
  hull=new Geometry();
  const scale=(p:Point):Point=>[p[0]*.265,p[1]*.265,p[2]*.265];
  for(const {vertices,color} of spacecraftMesh(kind,false,beacon)){
    let poly=vertices.map(v=>({position:scale(v.position),normal:v.normal}));
    for(const plane of planes){
      const {keep,inside}=split(poly,plane);
      const v=keep.map(p=>hull.vertex(p.position,p.normal,color));
      for(let i=2;i<v.length;i++)hull.face(v[0]!,v[i-1]!,v[i]!);
      if(!inside.length)break;
      poly=inside;
    }
  }
  hulls.set(key,hull);
  return hull;
}

/** Segmented overhead shell with a recessed ceiling, sloped shoulders and
 * pressure seals at the lip. It projects just past the door to shade the crew. */
function canopyMesh() {
  const shell=new Geometry();
  const contour=(x:number,a:number,r:number):Point=>[
    x,r*Math.cos(a),top-.032+.5*r*Math.sin(a)];
  for(let k=0;k<12;k++){
    const a=k*Math.PI/12,b=(k+1)*Math.PI/12;
    for(const radius of [.085,.103]){
      const tint=radius<.09 ? 0x686e7a : 0xffffff;
      shell.quad(contour(.085,a,radius),contour(.085,b,radius),
        contour(.378,b,radius),contour(.378,a,radius),tint);
    }
    shell.quad(contour(.378,a,.085),contour(.378,a,.103),
      contour(.378,b,.103),contour(.378,b,.085),0x526477);
    shell.tri([.085,0,top-.032],contour(.085,a,.103),contour(.085,b,.103));
  }
  return shell;
}
const canopy=canopyMesh();

/** In local deck coordinates a door slides sideways, while the gangway
 * extends along its grade. All fittings inherit the ship's roll and yaw. */
export function drawAirlock(scene:Scene,world:InfiniteWorld,ship:SpacecraftAgent,
  origin:Point,yaw:number,roll:number,hatch:number,box:Geometry) {
  const cos=Math.cos(yaw),sin=Math.sin(yaw),c=Math.cos(roll),s=Math.sin(roll);
  const point=(x:number,y:number,z:number):Point=>[
    origin[0]+cos*x-sin*(y*c-z*s),origin[1]+sin*x+cos*(y*c-z*s),origin[2]+y*s+z*c];
  const metal=ship.kind==='saucer'?0xb8ccd4:ship.kind==='scout'?0x816bb7:0xe7a440;
  const dim=0x1d2b38,lit=0xb5fff0;
  const block=(x:number,y:number,z:number,w:number,d:number,h:number,tint:number)=>
    scene.add(box,point(x,y,z),[w,d,h],[roll,0,yaw],tint,'metal');
  const depth=threshold-bulkhead,center=bulkhead+depth/2,mid=deck+headroom/2;
  // The crew becomes visible by depth testing against these surfaces.
  block(bulkhead,0,mid,.012,.18,headroom,dim);
  block(center,0,deck-.009,depth,.195,.018,dim);
  scene.add(canopy,origin,undefined,[roll,0,yaw],metal,'metal');
  // Cover the curved part of the doorway while the leaves seal for flight.
  if(hatch<1)block(threshold,0,top-.012,.009,.17,.042*(1-hatch),dim);
  // A luminous lintel and a seam across the top of the seal.
  scene.limb(point(threshold+.016,-.055,top+.005),point(threshold+.016,.055,top+.005),
    .005,lit,1,'glow');
  for(const side of [-1,1]){
    const sideY=side*(halfWidth+.009);
    block(center,sideY,mid-.016,depth,.018,headroom-.032,metal);
    scene.limb(point(threshold,sideY,deck),point(threshold,sideY,top-.027),.014,dim,1,'metal',10);
    scene.limb(point(.16,sideY*1.3,.214),point(threshold-.02,sideY,.33),.034,metal,.5,'metal',9);
    scene.limb(point(.16,sideY*1.36,.204),point(threshold-.02,sideY*1.17,.31),.008,dim,1,'metal');
    scene.limb(point(.17,sideY*1.18,.254),point(.295,sideY*1.18,.324),.007,lit,1,'glow');
    // Telescoping leaves retract inside the seals, not out through the hull.
    const width=halfWidth*(1-hatch);
    if(width>.001){
      block(threshold,side*(halfWidth-width*.5),mid-.016,.008,width,headroom-.032,metal);
      block(threshold+.005,side*(.003+halfWidth*hatch),mid-.016,.005,.005,headroom-.032,dim);
    }
    for(let k=0;k<3;k++){
      const z=deck+.044+k*.103;
      scene.oval(point(threshold+.014,sideY,z),[.006,.006,.01],lit,undefined,'glow',6);
    }
  }
  if(hatch<=.001)return;
  const run=foot-threshold,drop=origin[2]+deck-groundAtFoot(world,ship);
  const pitch=Math.atan2(drop,run),length=Math.hypot(run,drop);
  const at=(t:number,y:number,z:number)=>point(threshold+t*run,y,deck-t*drop+z);
  scene.add(box,at(hatch/2,0,-.009),[length*hatch,.187,.017],[0,pitch,yaw],0x455664,'metal');
  for(const side of [-1,1]){
    scene.limb(at(0,side*.089,.005),at(hatch,side*.089,.005),.008,metal,1,'metal');
    scene.limb(at(0,side*.089,.013),at(hatch,side*.089,.013),.002,lit,1,'glow',5);
    scene.oval(at(hatch,side*.089,.01),[.009,.009,.009],lit,undefined,'glow',6);
  }
  for(let i=1;i<=8;i++){
    const t=hatch*i/8;
    scene.limb(at(t,-.084,.002),at(t,.084,.002),.003,0xb5bdaf,1,'metal',5);
  }
}
