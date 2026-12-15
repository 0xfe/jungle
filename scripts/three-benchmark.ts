/** Exercise real streamed geometry in Node without building the site or decoding the sprite atlas. */
import { performance } from 'node:perf_hooks';
import { Frame3D } from '../src/iso/three/scene';
import { InfiniteWorld } from '../src/jungle/infinite';
import { TerrainKind } from '../src/jungle/terrain';
import { orbitBounds, orbitCamera } from '../src/jungle/three/camera';
import { composeWorld } from '../src/jungle/three/world';

function measure(name:string,x:number,y:number,zoom:number) {
  const world=new InfiniteWorld(2718);
  if(name==='wide rain')world.weather='rain';
  const view={cameraX:x,cameraY:y,width:1440,height:900,zoom,pixelRatio:1,grid:false};
  const camera=orbitCamera(view,0,Math.PI/6);
  const scene=new Frame3D(camera);
  const samples:number[]=[],simulation:number[]=[];
  let peakInstances=0,peakTriangles=0,peakBytes=0;
  for(let i=0;i<150;i++){
    if(name==='travel')camera.x+=.12;
    world.ensure(orbitBounds(camera));
    const start=performance.now();
    world.update(1/60);
    const ready=performance.now();
    composeWorld(scene,world,camera,.5);
    if(i<30)continue;
    samples.push(performance.now()-ready);simulation.push(ready-start);
    let bytes=0;
    for(const group of scene.batches.values())for(const b of group.values()){
      if(b.count)bytes+=b.data.byteLength+4*(b.mesh.vertices.length+b.mesh.indices.length);
    }
    peakBytes=Math.max(peakBytes,bytes);
    peakInstances=Math.max(peakInstances,scene.instances);peakTriangles=Math.max(peakTriangles,scene.triangles);
  }
  function p95(values:number[]){return Number(values.sort((a,b)=>a-b)[Math.floor(values.length*.95)]!.toFixed(2));}
  return {name,peakInstances,peakTriangles,bufferMiB:+(peakBytes/1048576).toFixed(2),simulationP95:p95(simulation),composeP95:p95(samples)};
}

const outer=new InfiniteWorld(2718).landmark(TerrainKind.Forest,64,0);
console.table([measure('pond',9,-3,1),measure('bend',-99.73,81.34,1.4),
  measure('wide rain',outer.x,outer.y,.65),measure('travel',9,-3,1)]);
console.log('CPU milliseconds at 1440 × 900, excluding streaming, rendering and display. Buffers exclude render targets.');
