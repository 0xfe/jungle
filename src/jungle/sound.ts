/** Translate nearby wildlife, habitat and optional stream observations into a listener scene. */
import { VolcanicWildlifeAgent } from './agents/volcanic-wildlife';
import { sampleStream } from './stream-study';
import { CONFIG } from '../config';
import type { WaterSource } from '../audio/spatial';
import { clamp, type Vec2 } from '../iso/math';
import type { BirdKind, SoundScene, SoundEmitter } from '../audio';
import { SpacecraftAgent, DeerAgent, WildlifeAgent, PlantAgent, LandscapePatchAgent } from './agents';
import { InfiniteWorld } from './infinite';
import { TerrainKind } from './terrain';
const calls:Readonly<Record<string,BirdKind|'elephant'|'tiger'>>={tiger:'tiger',elephant:'elephant',toucan:'bird',macaw:'chatter',parakeet:'trill',kingfisher:'bird',seagull:'gull'};
/** Scene adapter: isometric x-y determines stereo pan in the reusable planner. */
export function jungleSound(world:InfiniteWorld,x:number,y:number,study=false,spatial=true):SoundScene{
 let water=0,trees=0,total=0;const emitters:SoundEmitter[]=[];
 const crowns: Vec2[] = [];
 const tree = (p: Vec2) => {
   if (Math.hypot(p.x - x, p.y - y) > CONFIG.audio.radius) return;
   trees++;
   if (spatial) crowns.push(p);
 };
 for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){const tile=world.tileAt(x+dx,y+dy);if(tile){total++;water+=Number(tile.materialAt(x+dx,y+dy)>=TerrainKind.Shallow);}}
 for(const s of world.pagodas)emitters.push({id:s.id,x:s.x,y:s.y,speed:0,phase:0,bird:false,loop:'zen',intensity:1});
 for(const record of world.agents){
  if(record instanceof VolcanicWildlifeAgent&&record.phase!=='alive')continue;
  const a=record instanceof VolcanicWildlifeAgent?record.animal:record;
  if(a instanceof SpacecraftAgent){
   if(a.state==='approach'||a.state==='depart'){
    const p=a.presentation(1);
    emitters.push({id:a.id,x:p.x,y:p.y,speed:0,phase:0,bird:false,loop:'hover',intensity:Math.min(1,p.altitude/20)*Math.max(0,1-p.altitude/420)});
   }
   if(a.state==='explore')for(const c of a.crew)if(c.visibility>.5&&c.state!=='aboard')
    emitters.push({id:c.id,x:c.x,y:c.y,speed:0,phase:0,bird:false,call:'alien',rate:({saucer:1.12,lander:.85,scout:1.3})[a.kind]});
   continue;
  }
  if(a instanceof LandscapePatchAgent){a.supports.forEach(tree);continue;}
  if(Math.hypot(a.x-x,a.y-y)>CONFIG.audio.radius)continue;
  if(a instanceof PlantAgent){if(a.kind==='tree')tree(a);continue;}
  if(!(a instanceof DeerAgent||a instanceof WildlifeAgent))continue;
  if(a.kind==='tiger'&&a.state!=='roar')continue;
  if(a.kind==='hippo'&&world.tileAt(a.x,a.y)?.materialAt(a.x,a.y)!>=TerrainKind.Shallow)continue;
  const bird=['toucan','macaw','parakeet','kingfisher','seagull'].includes(a.kind);
  if(!bird&&['whale','fish','monkey','crab','boa','smallSnake','squirrel','toad','beaver','crocodile'].includes(a.kind))continue;
  emitters.push({id:a.id,x:a.x,y:a.y,speed:a.speed,phase:a.gait,bird,call:calls[a.kind]});
 }
 const scene:SoundScene={x,y,water:total?water/total:0,canopy:Math.min(1,trees/CONFIG.audio.canopyTrees),rain:world.weather==='rain'?1:0,night:world.weather==='dusk'?1:0,emitters};
 if(study)scene.study={...sampleStream(world,x,y,world.time),time:world.time};
 if (spatial) {
   for (const emitter of emitters) if (!emitter.loop) emitter.cover = foliageCover(scene, emitter, crowns);
   scene.spatial = { time: world.time, sources: riverSources(world, scene, crowns) };
 }
 return scene;
}

/** Approximate intervening foliage along the open sightline. Ignore the source's own tree. */
export function foliageCover(listener: Vec2, source: Vec2, trees: readonly Vec2[]): number {
  const dx = source.x - listener.x, dy = source.y - listener.y;
  const length = Math.hypot(dx, dy);
  if (length < .65) return 0;
  let cover = 0;
  for (const tree of trees) {
    const x = tree.x - listener.x, y = tree.y - listener.y;
    const along = (x * dx + y * dy) / length;
    if (along < .25 || along > length - .3) continue;
    const across = Math.abs(x * dy - y * dx) / length;
    cover += Math.max(0, 1 - across / .65) * .45;
    if (cover >= 1) return 1;
  }
  return cover;
}

/** Midpoints stay fixed in world space. The ends widen into ponds and carry less rush. */
function riverSources(world: InfiniteWorld, listener: Vec2, trees: readonly Vec2[]): WaterSource[] {
  const result: WaterSource[] = [];
  for (const path of world.rivers) {
    for (let i = 1; i < path.points.length; i++) {
      const a = path.points[i - 1]!, b = path.points[i]!;
      const point = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const dx = point.x - listener.x, dy = point.y - listener.y;
      const distance = Math.hypot(dx, dy);
      if (distance >= CONFIG.audio.radius) continue;
      const shore = Math.min(1, (i - .5) / 3, (path.points.length - i - .5) / 3);
      const strength = Math.min(1, path.speed * 2.5) * shore * (1 - distance / CONFIG.audio.radius) ** 2;
      const gain = strength * (1 - .6 * foliageCover(listener, point, trees));
      result.push({ id: path.id + '/' + i, gain, pan: clamp((dx - dy) / 3, -1, 1) });
    }
  }
  return result;
}
