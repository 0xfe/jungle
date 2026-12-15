/** Translate wildlife, habitat and the local weather field into a listener scene. */
import { VolcanicWildlifeAgent } from './agents/volcanic-wildlife';
import type { QuietVisit } from './visit';
import { habitatSound } from './community';
import { LEAF_TIP, sampleStream, streamBoughs } from './stream-study';
import { sampleWeather, windResponse } from './weather';
import { weatherImpacts } from './impacts';
import type { AnimalContact } from './animal-contacts';
import { CONFIG } from '../config';
import type { WaterSource } from '../audio/spatial';
import type { Impact } from '../audio/study-mix';
import { clamp, hash, type Vec2 } from '../iso/math';
import type { BirdKind, SoundScene, SoundEmitter } from '../audio';
import { SpacecraftAgent, DeerAgent, ToucanAgent, WildlifeAgent, PlantAgent, LandscapePatchAgent } from './agents';
import { InfiniteWorld } from './infinite';
import { TerrainKind } from './terrain';
const calls:Readonly<Record<string,BirdKind|'elephant'|'tiger'>>={tiger:'tiger',elephant:'elephant',toucan:'bird',macaw:'chatter',parakeet:'trill',kingfisher:'bird',seagull:'gull'};
/** Scene adapter: isometric x-y determines stereo pan in the reusable planner. */
export function jungleSound(world:InfiniteWorld,x:number,y:number,study=false,spatial=true,quiet?:QuietVisit):SoundScene{
 let water=0,trees=0,total=0;const emitters:SoundEmitter[]=[];
 const crowns: CanopySource[] = [];
 const reeds: Vec2[] = [];
 const contacts: AnimalContact[] = [];
 const tree = (p: CanopySource) => {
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
   if (quiet && quiet.invited !== a.id) continue;
   if(a.state==='approach'||a.state==='depart'){
    const p=a.presentation(1);
    emitters.push({id:a.id,x:p.x,y:p.y,speed:0,phase:0,bird:false,loop:'hover',intensity:Math.min(1,p.altitude/20)*Math.max(0,1-p.altitude/420)});
   }
   if(a.state==='explore')for(const c of a.crew)if(c.visibility>.5&&c.state!=='aboard')
    emitters.push({id:c.id,x:c.x,y:c.y,speed:0,phase:0,bird:false,call:'alien',rate:({saucer:1.12,lander:.85,scout:1.3})[a.kind]});
   continue;
  }
  if (a instanceof LandscapePatchAgent) {
    a.supports.forEach(tree);
    if (spatial) for (const piece of a.pieces) {
      if (piece.style === 'wet' || piece.style === 'bush') reeds.push(piece);
    }
    continue;
  }
  if(Math.hypot(a.x-x,a.y-y)>CONFIG.audio.radius)continue;
  if(a instanceof PlantAgent){if(a.kind==='tree')tree(a);continue;}
  if(!(a instanceof DeerAgent||a instanceof WildlifeAgent))continue;
  if (spatial && (a instanceof DeerAgent || a instanceof ToucanAgent)) {
    for (const hit of a.contacts.events) {
      if (world.time >= hit.time && world.time - hit.time <= .25) contacts.push(hit);
    }
  }
  if (quiet && (a.kind === 'tiger' || a.kind === 'elephant')) continue;
  if(a.kind==='tiger'&&a.state!=='roar')continue;
  if(a.kind==='hippo'&&world.tileAt(a.x,a.y)?.materialAt(a.x,a.y)!>=TerrainKind.Shallow)continue;
  const bird=['toucan','macaw','parakeet','kingfisher','seagull'].includes(a.kind);
  if(!bird&&['whale','fish','monkey','crab','boa','smallSnake','squirrel','toad','beaver','crocodile'].includes(a.kind))continue;
  // Retain the ordinary emitter for comparisons and flock membership.
  emitters.push({ id: a.id, x: a.x, y: a.y, speed: a.speed, phase: a.gait, bird,
    call: calls[a.kind], contactSteps: spatial && a instanceof DeerAgent });
 }
 const weather = sampleWeather(world, x, y, world.time);
 const scene: SoundScene = {
   x, y, water: total ? water / total : 0, canopy: Math.min(1, trees / CONFIG.audio.canopyTrees),
   rain: weather.rain, night: weather.dusk, emitters,
 };
 if (study) scene.study = { ...sampleStream(world, x, y, world.time), time: world.time };
 if (spatial) {
   for (const emitter of emitters) if (!emitter.loop) emitter.cover = foliageCover(scene, emitter, crowns);
   scene.spatial = { time: world.time, sources: riverSources(world, scene, crowns),
     ...habitatSound(x, y, world.seed, world.settings.water, scene.canopy) };
   if (study) for (const bough of streamBoughs(world)) crowns.push({ ...bough.root, height: -LEAF_TIP.y });
   const rustle = canopyRustle(world, scene, crowns, reeds);
   const local = {
     gust: rustle.gust * (1 - .12 * weather.wetness), gustPan: rustle.gustPan, time: world.time,
     impacts: audibleImpacts(world, scene, study, contacts, crowns),
   };
   if (scene.study) Object.assign(scene.study, local);
   else scene.weather = { ...local, water: 0, waterPan: 0 };
   // An intercepted shower is quieter below the canopy. Individual leaf taps
   // remain audible here, and the residual wet leaves rustle more softly.
   scene.rain *= .58 + .42 * weather.exposure;
 }
 return scene;
}

/** Match the compositor's altitude above the ground for exposed crown motion. */
interface CanopySource extends Vec2 { height?: number }

/** Follow the center of the moving crowns, in projected stereo. Weight by the
 * energy of the pulse so a passing front can be heard even across a wide stand. */
function canopyRustle(world: InfiniteWorld, listener: Vec2, trees: readonly CanopySource[], reeds: readonly Vec2[]) {
  const radius = CONFIG.audio.radius;
  let energy = 0, total = 0, pan = 0;
  const add = (plant: Vec2, strength: number, height = 0) => {
    const dx = plant.x - listener.x, dy = plant.y - listener.y;
    const distance = Math.hypot(dx, dy);
    if (distance >= radius) return;
    const weight = strength * (1 - distance / radius) ** 2;
    const power = weight * windResponse(world, plant.x, plant.y, world.time, 0, height) ** 2;
    energy += power;
    total += weight;
    pan += power * clamp((dx - dy) / 2.5, -1, 1);
  };
  for (const tree of trees) add(tree, 1, tree.height);
  for (const reed of reeds) add(reed, .55);
  return { gust: Math.sqrt(energy / Math.max(1, total)), gustPan: pan / (energy + .005) };
}

/** Keep dry hooves local and sparse. Choose the same subset for overlapping
 * observations of a step, without touching the animal's random stream. */
function animalRange(hit: AnimalContact, seed: number): number {
  const { contacts, radius, sounds } = CONFIG.audio;
  if (hit.kind === 'landing') return radius * contacts.flutterRange;
  if (hit.material === 'water') return radius * contacts.splashRange;
  const chance = contacts.dryChance / sounds.step.intervalScale;
  const draw = hash(Math.floor(hit.x * 256), Math.floor(hit.y * 256), seed + Math.floor(hit.time * 60));
  return draw < chance ? radius * contacts.hoofRange : 0;
}

/** Reserve the first voices for nearby landings and splashes, followed by
 * heavy leaf drops. The continuous rain bed covers most small contacts. */
function audibleImpacts(world: InfiniteWorld, listener: Vec2, study: boolean,
  contacts: readonly AnimalContact[], trees: readonly Vec2[]): Impact[] {
  const accents: Impact[] = [], drops: Impact[] = [], steps: Impact[] = [], taps: Impact[] = [];
  for (const hit of contacts) {
    const range = animalRange(hit, world.seed);
    if (Math.hypot(hit.x - listener.x, hit.y - listener.y) >= range) continue;
    const group = hit.material === 'soil' ? steps : accents;
    group.push({ ...hit, range, cover: foliageCover(listener, hit, trees) });
  }
  for (const { x, y, time, id, kind, material } of weatherImpacts(world, world.time, study)) {
    const age = world.time - time;
    if (age < 0 || age > .25) continue;
    const distance = Math.hypot(x - listener.x, y - listener.y);
    if (distance >= CONFIG.audio.radius) continue;
    if (kind === 'drip') drops.push({ x, y, time, id, kind, material });
    else if (hash(Math.floor(x * 256), Math.floor(y * 256),
      world.seed + Math.floor(time * 10)) < .2 * (1 - distance / CONFIG.audio.radius)) {
      taps.push({ x, y, time, id, kind, material });
    }
  }
  return accents.concat(drops, steps, taps);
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
