/** Produce matched atlas close-ups and a deterministic, pixel-checked CPU comparison. */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import sharp from 'sharp';
import { writeQuads } from '../src/iso/batch';
import { MemoryRenderer, spriteRegion, type DrawCommand, type Frame } from '../src/iso/render';
import { DeerAgent } from '../src/jungle/agents/deer';
import { InfiniteWorld } from '../src/jungle/infinite';
import { cameraBounds, composeInfinite } from '../src/jungle/infinite-scene';
import type { AtlasManifest } from '../src/jungle/scene';

const atlas: AtlasManifest = JSON.parse(readFileSync('public/assets/jungle.json','utf8'));
const { data, info } = await sharp('public/assets/jungle.png').ensureAlpha().raw().toBuffer({resolveWithObject:true});
const renderer = new MemoryRenderer({data, width:info.width, height:info.height});
const root = 'artifacts/fidelity/';
mkdirSync(root,{recursive:true});
const label = process.argv.includes('--before') ? 'before' : 'after';

/** Flatten onto white for issue attachments. Copy the reused renderer's pixel buffer. */
function image(frame:Frame) {
  renderer.render(frame);
  return sharp(Buffer.from(renderer.pixels.data), {raw:{width:frame.width,height:frame.height,channels:4}})
    .flatten({background:'white'}).png().toBuffer();
}

/** Align the actual downloaded pieces at their logical anchors. */
async function sheet() {
  const width=360,height=320, panels:sharp.OverlayOptions[]=[];
  const examples:[string,number,number,number][]=[
    ['deer-walk-5',5,4.6,246], ['hawk-travel-5',4,5,172], ['elephant-travel-8',5,4,220],
    ['accent-hibiscus',4,7,274], ['zen-pagoda-0',0,1.1,267], ['volcano-0',0,.68,272],
  ];
  for (const [i,[name,frame,scale,baseline]] of examples.entries()) {
    const parts = atlas.animalClips?.[name]?.parts ?? atlas.zenParts?.[name] ?? [name];
    const commands = parts.map((part):DrawCommand => {
      const s=atlas.sprites[part];
      assert.ok(s,part);
      return {id:part,x:width/2-s.anchor[0]*scale,y:baseline-s.anchor[1]*scale,
        width:s.width*scale,height:s.height*scale,layer:1,depth:0,region:spriteRegion(s,frame),color:[255,255,255,255]};
    });
    const input=await image({width,height,commands,clear:[255,255,255,255]});
    panels.push({input,left:i%3*width,top:Math.floor(i/3)*height});
  }
  await sharp({create:{width:width*3,height:height*2,channels:3,background:'white'}})
    .composite(panels).png().toFile(root+label+'-details.png');
}

/** Freeze time and pose to isolate light. Use the same ground and camera on both builds. */
async function shadows() {
  const world=new InfiniteWorld(2718);
  const view={width:500,height:310,pixelRatio:1,zoom:4.3,cameraX:0,cameraY:0,grid:false};
  world.ensure(cameraBounds(view));
  const deer=new DeerAgent('study',.275,.275,15);
  deer.state='walk';deer.gait=.125;deer.size=1.1;deer.coat=0;
  world.agents=[deer];
  const panels:sharp.OverlayOptions[]=[];
  for(const [i,weather] of (['sun','rain','dusk'] as const).entries()){
    world.climate.set(weather);
    for(const [j,heading] of [Math.PI/2,Math.PI*.8].entries()){
      deer.heading=heading;deer.previous=deer.sample();
      const input=await image(composeInfinite(world,atlas,view));
      panels.push({input,left:j*504,top:i*314});
    }
  }
  await sharp({create:{width:1004,height:938,channels:3,background:'white'}})
    .composite(panels).png().toFile(root+label+'-light.png');
}

/** Recompose exactly the same pose with blank-frame elimination disabled. */
async function scene(name:string, cameraX:number,cameraY:number,zoom:number) {
  const view={width:960,height:540,pixelRatio:1,zoom,cameraX,cameraY,grid:false};
  const world=new InfiniteWorld(2718);
  world.ensure(cameraBounds(view));
  const reference = {...atlas, emptyRegions:undefined};
  const buffer=new Float32Array(48000*48);
  const compute:number[]=[],draws:number[]=[],bytes:number[]=[];
  let omitted=0;
  for(let tick=0;tick<150;tick++){
    world.update(1/60);
    const start=performance.now();
    const frame=composeInfinite(world,atlas,view,.5);
    const size=writeQuads(frame.commands,atlas.width,atlas.height,buffer);
    const elapsed=performance.now()-start;
    if(tick>=30){compute.push(elapsed);draws.push(frame.commands.length);bytes.push(size*4);}
    if(tick%30===0){
      if (atlas.emptyRegions) {
        const full=composeInfinite(world,reference,view,.5);
        omitted+=full.commands.length-frame.commands.length;
        renderer.render(full);
        const pixels=Buffer.from(renderer.pixels.data);
        renderer.render(frame);
        assert.ok(pixels.equals(renderer.pixels.data),name+' changed pixels at tick '+tick);
      }
      if(tick===60)await sharp(await image(frame)).toFile(root+label+'-'+name+'.png');
    }
  }
  const percentile=(a:number[],q=.5)=>a.sort((a,b)=>a-b)[Math.floor(a.length*q)]!;
  console.log(name, {medianMs:percentile(compute),p95Ms:percentile(compute,.95),quads:percentile(draws),
    vertexBytes:percentile(bytes),omittedPerSample:omitted/5});
}

await sheet();
await shadows();
await scene('pond',9,-3,1);
await scene('bend',-99.73,81.34,1.4);
await scene('trees',-18.9,.97,2.3);
