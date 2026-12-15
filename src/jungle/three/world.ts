/** Translate the current simulation, without advancing any agent, into reusable GPU instances. */
import { Frame3D, type Camera } from '../../iso/three/scene';
import { hash, lerp } from '../../iso/math';
import type { InfiniteWorld } from '../infinite';
import type { QuietVisit } from '../visit';
import { drawTerrain } from './terrain';
import { drawFlora } from './flora';
import { drawWildlife } from './wildlife';
import { drawLandmarks } from './landmarks';
import { RISE } from './camera';

/** World-anchored particles move through fixed cells so panning never restarts a shower. */
function weather(scene:Frame3D,world:InfiniteWorld,rain:number,dusk:number,night:number){
  const t=scene.time;
  const radius=Math.ceil(Math.hypot(scene.camera.width,scene.camera.height/Math.sin(scene.camera.pitch))/(2*scene.scale)+2);
  for(let i=Math.floor(scene.x)-radius;i<=scene.x+radius;i++)for(let j=Math.floor(scene.y)-radius;j<=scene.y+radius;j++){
    if(!scene.visible(i+.5,j+.5,1,1.9))continue;
    const key=hash(i,j,world.seed+303),r=hash(i,j,world.seed+8);
    if(rain>.02){
      for(let k=0;k<rain*7;k++){
        const v=(t*(1.1+key*.43)+r+k*.2763)%1;
        const x=i+(r*3+k*.451)%1+.25*v,y=j+(key+k*.243)%1,z=3.6*(1-v);
        scene.limb([x,y,z],[x-.009,y,z+.12],.0026,0xbde4ef,.5,'rain',3);
      }
    }
    // Stagger the short flashes. Individual fireflies hover in world space as night falls.
    const blink = Math.max(0, Math.sin(t * (1.3 + r * 1.7) + key * 42)) ** 4;
    const spark = night * blink;
    if((key>.75 || spark>.025)&&rain<.3){
      const x=i+Math.sin(t*.73+r*6)*.34,y=j+Math.cos(t*.67+r)*.34;
      const z=world.heightAt(x,y)/RISE+.17+r*.56+.08*Math.sin(t+r);
      const mote = key>.75 ? .003*(1+Math.sin(1.56*t+key*52)*.65)*(1+dusk*2)*(1-night*.8) : 0;
      const size=mote + .012*spark;
      scene.oval([x,y,z],[size,size,size],dusk>.4?0xfff77a:0xf7e5a2,undefined,'glow',4);
    }
  }
}

export function composeWorld(scene:Frame3D,world:InfiniteWorld,camera:Camera,alpha:number,quiet?:QuietVisit,study=false){
  scene.begin(camera,lerp(world.previousTime,world.time,alpha));
  // Replacement wildlife should never materialize in a rotated or zoomed view.
  world.spawnHidden=(x,y)=>!scene.visible(x,y,world.heightAt(x,y)/RISE,1.65);
  const light=world.climate.at(scene.time);
  drawTerrain(scene,world,alpha,study);
  drawFlora(scene,world,alpha,study);
  drawWildlife(scene,world,alpha,quiet);
  drawLandmarks(scene,world,alpha,quiet);
  weather(scene,world,light.rain,light.dusk,light.night);
  return light;
}
