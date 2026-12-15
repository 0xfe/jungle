/** Match legacy framing, including the backing-pixel zoom floor, while orbiting in 3D. */
import { basis, groundDelta, type Camera } from '../../iso/three/scene';
import { cameraScale, type InfiniteView } from '../infinite-scene';
import type { WorldBounds } from '../infinite';
import { CONFIG } from '../../config';
import { CHUNK_SIZE } from '../terrain';

export const RISE=48*Math.sqrt(6);
/** Fit the worst rotated frustum inside the simulation's signed chunk budget. */
export function orbitCamera(view:InfiniteView,yaw:number,pitch:number):Camera {
  const {width,height}=view;
  const room=(Math.floor(Math.sqrt(CONFIG.world.maxActiveChunks))-1)*CHUNK_SIZE-5;
  const scale=Math.max(cameraScale(view)*96*Math.SQRT2,Math.hypot(width,height/Math.sin(pitch))/room);
  return {x:view.cameraX,y:view.cameraY,width,height,scale,yaw,pitch};
}
export function orbitBounds(camera:Camera):WorldBounds{
  const {width,height,scale,x,y}=camera;
  const {sin,cos,up}=basis(camera.yaw,camera.pitch);
  const h=height/up;
  const rx=(width*Math.abs(sin)+h*Math.abs(cos))/(2*scale)+2.35;
  const ry=(width*Math.abs(cos)+h*Math.abs(sin))/(2*scale)+2.35;
  return {minX:x-rx,minY:y-ry,maxX:x+rx,maxY:y+ry};
}
/** Keep the point under the gesture fixed across both pinch and translation. */
export function moveOrbit(view:InfiniteView,from:Camera,to:Camera,start:{x:number;y:number},end:{x:number;y:number}){
  const a=groundDelta(from,start.x-view.width/2,start.y-view.height/2);
  const b=groundDelta(to,end.x-view.width/2,end.y-view.height/2);
  view.cameraX+=a.x-b.x;view.cameraY+=a.y-b.y;
}
