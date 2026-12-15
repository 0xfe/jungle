/** Chunk streaming, world simulation and deterministic checkpoint storage. */
import type { Vec2 } from '../iso/math';
import { clearsDisc, clearsSquare } from './collisions';
import { Climate } from './weather';
import { zenAt, zenSitesIn, zenPlants, nearestZen, type ZenSite, type ZenPlant } from './zen-sites';
import { ZenGardenAgent } from './agents/zen';
import { ARTIFACT_KINDS } from './artifacts';
import { volcanicApproaches } from './volcanic-encounters';
import { spacecraftCandidate, landingClear } from './space-sites';
import { SpacecraftAgent, SPACE_CLASSES } from './agents/spacecraft';
import type { VolcanoEnvironment } from './agents/volcanic-wildlife';
import { volcanicGround, volcanicClearance, lavaPoint, volcanoesIn, nearestVolcano, type Volcano } from './volcanoes';
import { VolcanicWildlifeAgent } from './agents/volcanic-wildlife';
import { CANOPY_BIRDS } from './flight';
import { populationRange } from './encounters';
import { planArrangement, pieceSupports, treePerchHeight, schoolWater, type TreeSupport } from './patches';
import { LandscapePatchAgent } from './agents/patch';
import { riverPaths, riverBanks, type RiverBank, type RiverPath } from './rivers';
import { groundVegetation } from './ground-blend';
import { CONFIG } from '../config';
import { forestRegion } from './regions';
import { selectCommunity } from './community';
import { DEFAULT_SETTINGS, normalizeSettings, SETTING_KEYS, type WorldSettings } from './settings';
import { AgentRandom, AgentSystem, BinaryReader, BinaryWriter, type Agent } from '../agents';
import { SpatialGrid } from '../iso/spatial';
import { chunkKey, ChunkCache, Cardinality, type CacheBudget } from '../streaming';
import { ECO_CLASSES, EcologicalAgent, DeerAgent, ToucanAgent, OrangutanAgent, JaguarAgent, WildlifeAgent, PlantAgent, jungleAgents } from './agents';
import { CHUNK_SIZE, coordinateHash, landscape, TerrainChunk, TerrainKind, TerrainTile, terrainEnvironment, terrainMoisture, interpolatedFields, terrainFields, type TerrainFields } from './terrain';
import { ECO_KINDS, ECO_SPECS, habitatAllows, type EcoKind, type SpaceKind } from './ecology';
import { journeyDensity } from './journey';
import { hash } from '../iso/math';
import type { Habitat, Weather } from './world';
export interface WorldBounds { minX: number; minY: number; maxX: number; maxY: number }
interface ChunkRecord { terrain: Uint8Array; agents: Uint8Array }
export interface ActiveChunk { x: number; y: number; terrain: TerrainChunk; tiles: TerrainTile[]; agents: Agent[] }
export const DEFAULT_WORLD_BUDGET: CacheBudget = Object.freeze({...CONFIG.world.cache});
export function faunaPlan(cx:number,cy:number,seed:number, density=DEFAULT_SETTINGS.animals, canopy=1,settings:Readonly<WorldSettings>=DEFAULT_SETTINGS) {
  const random=new AgentRandom(coordinateHash(cx,cy,seed ^ 0x57494c44)),p={...CONFIG.world.population};
  for(const k of ARTIFACT_KINDS)if(k in p)(p as Record<string,number>)[k]!*=settings[`chance_${k}`];
  p.jaguarWithDeer*=settings.chance_jaguar;
  const open=1+(1-canopy)*1.25,birds=open+canopy*p.canopyBirdBoost,cover=.12+.88*canopy*canopy;
  const deer=random.next()<p.deer*density*open,toucan=random.next()<p.toucan*density*birds,orangutan=random.next()<p.orangutan*density,jaguar=random.next()<(deer?p.jaguarWithDeer*density*cover:p.jaguar*density*cover);
  const monkey=random.next()<p.monkey*density,wolf=random.next()<p.wolf*density*cover,giraffe=random.next()<p.giraffe*density,elephant=random.next()<p.elephant*density;
  const seagull=random.next()<p.seagull*density,fish=random.next()<p.fish*density,whale=random.next()<p.whale*density;
  const boa=random.next()<p.boa*density,smallSnake=random.next()<p.smallSnake*density*open;
  const macaw=random.next()<p.macaw*density*birds,parakeet=random.next()<p.parakeet*density*birds,kingfisher=random.next()<p.kingfisher*density*birds;
  const squirrel=random.next()<p.squirrel*density*open,boar=random.next()<p.boar*density*(.25+.75*canopy);
  const beaver=random.next()<p.beaver*density,crocodile=random.next()<p.crocodile*density,toad=random.next()<p.toad*density;
  const blackBear=hash(cx,cy,seed+7310)<p.blackBear*density*(.45+.55*canopy);
  const zebra=hash(cx,cy,seed+7411)<p.zebra*density*open;
  const hawk=hash(cx,cy,seed+7512)<p.hawk*density,vulture=hash(cx,cy,seed+7613)<p.vulture*density;
  const tiger=hash(cx,cy,seed+7714)<p.tiger*density*(.3+.7*canopy);
  const hippo=hash(cx,cy,seed+7815)<p.hippo*density,bison=hash(cx,cy,seed+7916)<p.bison*density*open;
  return {tiger,hippo,bison,hawk,vulture,zebra,blackBear,squirrel,boar,beaver,crocodile,toad,deer,toucan,orangutan,jaguar,monkey,wolf,giraffe,elephant,seagull,fish,whale,macaw,parakeet,kingfisher,boa,smallSnake,random};
}
export class InfiniteWorld {
  readonly cache: ChunkCache<ChunkRecord>; readonly active = new Map<string, ActiveChunk>();
  readonly explored = new Cardinality(); readonly drawn = new Cardinality();
  private system = new AgentSystem(); private trunks = new SpatialGrid<TreeSupport>(.5);
  groundCover: {x:number;y:number;radius:number;opacity:number;variant:number}[] = [];
  agents: Agent[] = []; tiles: TerrainTile[] = []; private tileMap = new Map<string, TerrainTile>();
  rivers: RiverPath[] = [];
  volcanoes: Volcano[] = [];
  pagodas:ZenSite[]=[];
  gardenPlants=new Map<string,ZenPlant[]>();
  /** Presentation provides a conservative visibility test for replacement admission. */
  spawnHidden: ((x:number,y:number)=>boolean)|undefined;
  bankCover: RiverBank[] = [];
  time = 0; previousTime = 0; generated = 0; renderedNow = 0; renderedTotal = 0;
  readonly climate = new Climate();
  /** Assignment establishes a fixed initial condition. Manual changes use climate.select. */
  get weather(): Weather { return this.climate.at(this.time).target; }
  set weather(target: Weather) { this.climate.set(target); }

  /** Continuous crown interception height in logical pixels. The outer edge
   * fades to zero. Overlapping crowns catch water on their highest surface. */
  canopyHeight(x: number, y: number): number {
    let top = 0;
    this.trunks.visit(x - .7, y - .7, x + .7, y + .7, tree => {
      const d = ((x - tree.x) ** 2 + (y - tree.y) ** 2) / .49;
      if (d < 1) top = Math.max(top, treePerchHeight(tree) * (1 - d * d));
    });
    return top;
  }

  private membership = ''; private pinned = new Set<string>();
  private visitors:SpacecraftAgent[]=[];
  private occupiedLandings:{x:number;y:number;radius:number}[]=[];
  readonly settings:Readonly<WorldSettings>;
  readonly origin:Readonly<{x:number;y:number}>;
  constructor(readonly seed = CONFIG.startup.seed, readonly habitat: Habitat = CONFIG.startup.habitat, budget = DEFAULT_WORLD_BUDGET, settings:Partial<WorldSettings>=DEFAULT_SETTINGS) { this.cache = new ChunkCache(budget); this.settings=normalizeSettings(settings); this.origin=Object.freeze(this.landmark(TerrainKind.Forest)); }
  /** Whole groups respond to estimated canopy, independently of camera/visit order. */
  populationPlan(cx:number,cy:number) {
    const x=cx*4+2,y=cy*4+2;
    const region = forestRegion(x, y, this.seed);
    const canopy=Math.min(1,this.settings.plants*journeyDensity(x,y,this.origin).plants*region.canopy*groundVegetation(interpolatedFields(x,y,this.seed,this.settings)));
    const volcanic=volcanicGround(x,y,this.seed,this.settings.chance_volcano);
    const boost=volcanic.scar>0&&!volcanic.core?CONFIG.world.volcanoes.animalBoost:1;
    const plan=faunaPlan(cx,cy,this.seed,this.settings.animals*journeyDensity(x,y,this.origin).animals*boost,canopy,this.settings);
    selectCommunity(plan, region, canopy, x, y, this.seed, this.settings.water);
    const sanctuary=zenAt(x,y,this.seed,this.settings);
    if(sanctuary){for(const kind of ARTIFACT_KINDS)if(kind in plan){const retention=['deer','zebra','toucan','macaw','parakeet','kingfisher','seagull','hawk'].includes(kind)?.3:.02;
      if(hash(cx,cy,this.seed+9300+ARTIFACT_KINDS.indexOf(kind))>retention)(plan as unknown as Record<string,unknown>)[kind]=false;
    }}return plan;

  }
  private generate(cx: number, cy: number, track = true): ChunkRecord {
    const terrain = TerrainChunk.generate(cx, cy, this.seed,this.settings);
    const generatedTiles=Array.from({length:16},(_,i)=>terrain.tile(i%4,Math.floor(i/4)));
    const agents: Agent[] = [], trees: TreeSupport[] = [];
    // Shared half-tile vertices make overlapping arrangement/neighbor probes cheap.
    // This temporary map is discarded with generation, not retained as travel history.
    const vertices=new Map<string,TerrainFields>();
    const readVertex=(x:number,y:number)=>{const key=`${x}:${y}`;let f=vertices.get(key);if(!f){f=terrainFields(x,y,this.seed,this.settings);vertices.set(key,f);}return f;};
    const patchSample=(x:number,y:number)=>{
      const tx=Math.floor(x)-cx*4,ty=Math.floor(y)-cy*4,t=generatedTiles[ty*4+tx];
      const fields=tx>=0&&tx<4&&ty>=0&&ty<4&&t?t.fieldsAt(x,y):interpolatedFields(x,y,this.seed,this.settings,readVertex);
      return{fields,height:Math.max(0,Math.min(fields[0]*110,7+Math.max(0,fields[1]+.15)*100))};
    };
    const planned=planArrangement(cx,cy,this.seed,this.settings,this.origin,patchSample,.95);
    const pieces=planned.filter(p=>Math.floor(p.x/4)===cx&&Math.floor(p.y/4)===cy);
    const clearanceTrees=planned.flatMap(p=>pieceSupports(p));
    if(pieces.length){
      const arrangement=new LandscapePatchAgent(`arrangement:${cx}:${cy}`,cx*4+2,cy*4+2,pieces,hash(cx,cy,this.seed+7105)*20);
      agents.push(arrangement);trees.push(...arrangement.supports);
    }
    // Streaming terrain uses compound landscapes only. The finite regression
    // fixture retains its old individual sprites, but none are spawned here.
    for(const tile of generatedTiles)if(track)this.explored.add(coordinateHash(tile.x,tile.y,671));
    const sites=volcanoesIn({minX:cx*4,minY:cy*4,maxX:cx*4+4,maxY:cy*4+4},this.seed,11,this.settings.chance_volcano);
    const dry = (x: number, y: number) => {
      if(sites.some(v=>volcanicClearance(v,x,y)<.25))return false;
      const tx = Math.floor(x) - cx * CHUNK_SIZE, ty = Math.floor(y) - cy * CHUNK_SIZE;
      return tx >= 0 && tx < 4 && ty >= 0 && ty < 4 && generatedTiles[ty*4+tx]!.materialAt(x, y) < TerrainKind.Shallow && !clearanceTrees.some(t => Math.hypot(t.x - x, t.y - y) < .18);
    };
    const bounds: [number,number,number,number] = [cx*4,cy*4,(cx+1)*4,(cy+1)*4];
    const {deer:herd,toucan:flock,orangutan:apes,jaguar:predator,random:wildlife}=this.populationPlan(cx,cy);
    const seed = () => Math.floor(wildlife.next()*0xffffffff);
    const spot = (center?: {x:number;y:number}) => {
      for(let attempt=0;attempt<50;attempt++){
        const x=center ? center.x+(wildlife.next()-.5)*1.1 : cx*4+.4+wildlife.next()*3.2;
        const y=center ? center.y+(wildlife.next()-.5)*1.1 : cy*4+.4+wildlife.next()*3.2;
        if(x>bounds[0]+.2&&y>bounds[1]+.2&&x<bounds[2]-.2&&y<bounds[3]-.2&&dry(x,y)&&!agents.some(a=>a.speed!==undefined&&Math.hypot(a.x-x,a.y-y)<.2))return{x,y};
      }
    };
    let familyCenter: {x:number;y:number}|undefined;
    if(herd&&populationRange('deer',cx*4+2,cy*4+2,this.seed)){
      familyCenter=spot();const count=3+Math.floor(wildlife.next()*3),group=`herd:${cx}:${cy}`;
      if(familyCenter)for(let i=0;i<count;i++){
        const p=i===0?familyCenter:spot(familyCenter);if(!p)continue;
        const a=new DeerAgent(`${group}:${i}`,p.x,p.y,seed());a.territory=[...bounds];a.groupId=group;a.leaderId=`${group}:0`;
        a.juvenile=i>=count-1;a.motherId=a.juvenile?`${group}:0`:'';if(a.juvenile)a.size*=.57+wildlife.next()*.1;
        agents.push(a);
      }
    }
    if(flock && trees.length>1){
      const group = `flock:${cx}:${cy}`, first = Math.floor(wildlife.next() * trees.length);
      // Start each bird on a separate real ledge, using the same anchor as flight.
      // Keep drawing the original seeds even where a perch is unavailable.
      const perches = trees.slice(first).concat(trees.slice(0, first)).filter(tree =>
        patchSample(tree.x + .17, tree.y).fields[0] >= 0);
      for(let i=0;i<2+Math.floor(wildlife.next()*2);i++){
        const tree = perches[i], birdSeed = seed();
        if (!tree) continue;
        const a = new ToucanAgent(`${group}:${i}`, tree.x + .17, tree.y, birdSeed);
        a.territory = bounds.map((v, j) => v + (j < 2 ? -1 : 1) * CONFIG.world.birds.territoryMargin) as typeof bounds;
        a.groupId = group;
        a.leaderId = `${group}:0`;
        a.altitude = a.targetAltitude = treePerchHeight(tree);
        a.previous = a.sample();
        agents.push(a);
      }
    }
    if(apes && trees.length>3){const p=spot();if(p){const group=`family:${cx}:${cy}`,count=wildlife.next()<.55?2:1;
      for(let i=0;i<count;i++){const a=new OrangutanAgent(`${group}:${i}`,p.x+i*.22,p.y,seed());a.territory=[...bounds];a.groupId=group;a.leaderId=`${group}:0`;a.juvenile=i===1;if(a.juvenile){a.motherId=a.leaderId;a.size*=.58;}agents.push(a);}
    }}
    if(predator&&populationRange('jaguar',cx*4+2,cy*4+2,this.seed)){const p=spot();if(p){const a=new JaguarAgent(`j:${cx}:${cy}`,p.x,p.y,seed());a.territory=[...bounds];a.cooldown=8+wildlife.next()*20;agents.push(a);}}
    const plan=this.populationPlan(cx,cy);
    const sample=(x:number,y:number)=>{
      const tx=Math.floor(x)-cx*4,ty=Math.floor(y)-cy*4;
      if(tx<0||tx>=4||ty<0||ty>=4)return terrainEnvironment(x,y,this.seed,this.settings);
      const tile=generatedTiles[ty*4+tx]!,material=tile.materialAt(x,y),field=tile.fieldAt(x,y,0);
      return {moisture:terrainMoisture(material!),elevation:tile.heightAt(x,y),light:.8,wind:1,water:material>=TerrainKind.Shallow,
        depth:material===TerrainKind.Deep?1:material===TerrainKind.Shallow?.25:0,beach:field>=0&&field<.024,bank:field>=0&&field<.14};
    };
    const schoolSamples=new Map<string,boolean>();
    const schoolSample=(x:number,y:number)=>{const key=`${x}:${y}`;let water=schoolSamples.get(key);if(water===undefined){water=sample(x,y).water;schoolSamples.set(key,water);}return water;};
    const compatible=(kind:EcoKind,x:number,y:number)=>{
      if(x<bounds[0]+.18||y<bounds[1]+.18||x>bounds[2]-.18||y>bounds[3]-.18||!habitatAllows(kind,sample(x,y)))return false;
      if(ECO_SPECS[kind].mode==='ground'||kind==='vulture'||kind==='crab'||(ECO_SPECS[kind].mode==='amphibious'&&!sample(x,y).water)){
        const radius=kind==='elephant'?.3:kind==='giraffe'||kind==='bison'||kind==='hippo'?.25:.13;
        for(const [dx,dy] of [[0,0],[1,0],[-1,0],[0,1],[0,-1]])if(!dry(x+dx!*radius,y+dy!*radius))return false;
      }
      if(kind==='hippo')for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){const sx=x+dx!*.25,sy=y+dy!*.25;if(!habitatAllows(kind,sample(sx,sy))||!sample(sx,sy).water&&!dry(sx,sy))return false;}
      if(kind==='fish'&&!schoolWater(x,y,schoolSample))return false;
      if(kind==='whale')for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]])if(!habitatAllows(kind,sample(x+dx!*.7,y+dy!*.7)))return false;
      return true;
    };
    for(const kind of ECO_KINDS){
      // Species-local placement prevents a changed flock/perch layout from
      // consuming the random stream for all subsequent animal populations.
      const ecoRandom=new AgentRandom(coordinateHash(cx,cy,this.seed^0x45434f^Math.imul(ECO_SPECS[kind].type,0x9e3779b9)));
      if(!plan[kind]||!populationRange(kind,cx*4+2,cy*4+2,this.seed)||(['boa','squirrel'].includes(kind)&&!trees.length))continue;
      const shore=kind==='elephant'&&generatedTiles.some(t=>t.fields?.some(f=>f[0]<0));
      if(kind==='elephant'&&!shore&&ecoRandom.next()>CONFIG.world.population.inlandElephantRetention)continue;
      const perched=['monkey','macaw','parakeet','kingfisher'].includes(kind);
      if(perched&&trees.length<2)continue;
      let center:{x:number;y:number;height?:number}|undefined;
      if(perched){const supports=trees.filter(t=>compatible(kind,t.x+.17,t.y));if(!supports.length)continue;const t=supports[Math.floor(ecoRandom.next()*supports.length)]!;center={x:t.x+.17,y:t.y,height:treePerchHeight(t)};}
      else for(let i=0;i<80;i++){const x=bounds[0]+.35+ecoRandom.next()*3.3,y=bounds[1]+.35+ecoRandom.next()*3.3;if(compatible(kind,x,y)){
       if(kind==='elephant'&&shore&&i<65&&!Array.from({length:8},(_,k)=>k*Math.PI/4).some(a=>sample(x+Math.cos(a)*.8,y+Math.sin(a)*.8).water))continue;
       center={x,y};break;
      }}
      if(!center)continue;
      const bearCubs=kind==='blackBear'&&ecoRandom.next()<CONFIG.world.population.bearFamilyChance?1+Math.floor(ecoRandom.next()*2):0;
      const cubs=kind==='wolf'&&ecoRandom.next()<.48?1+Math.floor(ecoRandom.next()*2):0;
      const adults=kind==='wolf'?3+Math.floor(ecoRandom.next()*3):0;
      const count=kind==='bison'?4+Math.floor(ecoRandom.next()*3):kind==='hippo'?1+Math.floor(ecoRandom.next()*2):kind==='blackBear'?1+bearCubs:kind==='wolf'?adults+cubs:['tiger','hawk','vulture','whale','boa','squirrel','boar','beaver','crocodile','toad'].includes(kind)?1:kind==='smallSnake'?3+Math.floor(ecoRandom.next()*3):kind==='fish'?7+Math.floor(ecoRandom.next()*5):kind==='parakeet'?3+Math.floor(ecoRandom.next()*3):2+Math.floor(ecoRandom.next()*2);
      const group=`${kind}:${cx}:${cy}`,C=ECO_CLASSES[kind];
      const commonHeading=ecoRandom.next()*Math.PI*2,groupStart=agents.length;
      for(let i=0;i<count;i++){
        let point:{x:number;y:number;height?:number}|undefined=i===0?center:undefined;
        if(perched){
          const supports=trees.filter(t=>compatible(kind,t.x+.28,t.y)).sort((a,b)=>Math.hypot(a.x-center.x,a.y-center.y)-Math.hypot(b.x-center.x,b.y-center.y));
          if(i>=supports.length)continue;
          const t=supports[i]!;
          point={x:t.x+.28,y:t.y,height:kind==='monkey'?(ecoRandom.next()<.65?0:Math.max(12,treePerchHeight(t)-50)):treePerchHeight(t)};
          if(kind==='monkey'&&!point.height&&!dry(point.x,point.y))continue;
        }
        for(let attempt=0;!point&&attempt<50;attempt++){
          const radius=kind==='fish'?.7:kind==='elephant'?1.5:kind==='wolf'||kind==='bison'||kind==='hippo'?2:.9,x=center.x+(ecoRandom.next()-.5)*radius,y=center.y+(ecoRandom.next()-.5)*radius;
          if(compatible(kind,x,y)&&(!['wolf','bison','hippo'].includes(kind)||!agents.some(a=>a.groupId===group&&Math.hypot(a.x-x,a.y-y)<(kind==='wolf'?.22:.56))))point={x,y,height:center.height};
        }
        if(!point)continue;
        const a=new C(`${group}:${i}`,point.x,point.y,Math.floor(ecoRandom.next()*0xffffffff));
        a.territory=CANOPY_BIRDS.includes(kind)?bounds.map((v,i)=>v+(i<2?-1:1)*CONFIG.world.birds.territoryMargin) as typeof bounds:[...bounds];a.groupId=(kind==='blackBear'&&!bearCubs)||['tiger','hawk','vulture','whale','boa','squirrel','boar','beaver','crocodile','toad'].includes(kind)?'':group;a.leaderId=a.groupId?`${group}:0`:'';if(kind!=='hawk')a.heading=commonHeading;
        if(kind==='wolf'&&i>=adults){a.juvenile=true;a.motherId=a.leaderId;a.size=(agents.find(p=>p.id===a.leaderId) as WildlifeAgent).size*(.52+ecoRandom.next()*.12);}
        if(kind==='blackBear'&&i>0){a.juvenile=true;a.motherId=a.leaderId;a.size=(agents.find(p=>p.id===a.leaderId) as WildlifeAgent).size*(.43+ecoRandom.next()*.13);}
        if(kind==='bison'||kind==='hippo'){a.coat=(agents.length-groupStart)%2;a.size=(a.coat?.80:1.04)+ecoRandom.next()*.16;}
        if(kind==='elephant'&&i===count-1){a.juvenile=true;a.motherId=a.leaderId;a.size*=.63;}
        a.altitude=point.height??(kind==='hawk'?105:kind==='seagull'?40:kind==='fish'?-2:kind==='whale'?-12:0);a.targetAltitude=a.altitude;
        a.breathClock=ecoRandom.next()*a.cycleSeconds;a.previousBreath=a.breathClock;
        a.timer=kind==='vulture'?45+ecoRandom.next()*55:kind==='boa'?12+ecoRandom.next()*25:kind==='smallSnake'?2+ecoRandom.next()*10:kind==='monkey'?18+ecoRandom.next()*40:kind==='fish'?.1+ecoRandom.next()*.6:kind==='whale'?.1:1+ecoRandom.next()*6;a.previous=a.sample();agents.push(a);
      }
      // A cramped clearing cannot host a herd. Omit the whole group rather than
      // leaving isolated bison or piling them onto the same patch of grass.
      if(kind==='bison'&&agents.length-groupStart<4)agents.splice(groupStart);
    }
    for(const site of zenSitesIn({minX:cx*4,minY:cy*4,maxX:cx*4+4,maxY:cy*4+4},this.seed,this.settings,0))if(Math.floor(site.x/4)===cx&&Math.floor(site.y/4)===cy)agents.push(ZenGardenAgent.create(site,this.settings));
    const visitorKind=zenAt(cx*4+2,cy*4+2,this.seed,this.settings)?undefined:spacecraftCandidate(cx,cy,this.seed,this.settings.animals,this.settings);
    if(visitorKind){
      const ship=new SPACE_CLASSES[visitorKind](`ship:${cx}:${cy}`,cx*4+2,cy*4+2,coordinateHash(cx,cy,this.seed^0x414c4945));
      const clear=(x:number,y:number)=>landingClear(x,y,sample,clearanceTrees,(px,py)=>sites.some(v=>volcanicClearance(v,px,py)<.4));
      if(ship.chooseSite(clear))agents.push(ship);
    }
    if(track)this.generated += CHUNK_SIZE ** 2;
    const population=agents.map(a=>{
      const v=sites.find(v=>Math.hypot(a.x-v.x,a.y-v.y)<11);
      const ground=a instanceof DeerAgent||(a instanceof WildlifeAgent&&!(a instanceof EcologicalAgent&&['water','air','shore'].includes(a.spec.mode)));
      return v&&ground?new VolcanicWildlifeAgent(a as DeerAgent|WildlifeAgent,v):a;
    });
    return { terrain: terrain.data, agents: jungleAgents.encode(population) };
  }
  /** Synchronize only when the camera crosses chunk bounds; inactive state sleeps as bytes. */
  ensure(bounds: WorldBounds): void {
    const x0 = Math.floor(bounds.minX / CHUNK_SIZE), x1 = Math.floor(bounds.maxX / CHUNK_SIZE);
    const y0 = Math.floor(bounds.minY / CHUNK_SIZE), y1 = Math.floor(bounds.maxY / CHUNK_SIZE);
    if (![x0, x1, y0, y1].every(Number.isSafeInteger) || (x1 - x0 + 1) * (y1 - y0 + 1) > CONFIG.world.maxActiveChunks) throw new Error('Requested viewport exceeds active-world budget');
    const signature = `${x0},${y0},${x1},${y1}`; if (signature === this.membership) return;
    const pinned = new Set<string>(); for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) pinned.add(chunkKey(x, y));
    for (const [key, active] of this.active) if (!pinned.has(key)) {
      const record = { terrain: active.terrain.data, agents: jungleAgents.encode(active.agents) };
      this.cache.put(active.x, active.y, record, record.terrain.byteLength + record.agents.byteLength + 256, pinned);
      this.active.delete(key);
    }
    this.cache.expire({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, pinned);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const key = chunkKey(x, y); if (this.active.has(key)) continue;
      let record = this.cache.get(x, y);
      if (!record) {
        record = this.generate(x, y);
        this.cache.put(x, y, record, record.terrain.byteLength + record.agents.byteLength + 256, pinned);
      }
      const terrain = new TerrainChunk(x, y, record.terrain), tiles: TerrainTile[] = [];
      for (let ty = 0; ty < 4; ty++) for (let tx = 0; tx < 4; tx++) tiles.push(terrain.tile(tx, ty));
      this.active.set(key, { x, y, terrain, tiles, agents: jungleAgents.decode(record.agents) });
    }
    this.agents = []; this.tiles = []; this.tileMap.clear(); this.trunks.clear();
    for (const chunk of [...this.active.values()].sort((a,b)=>a.y-b.y||a.x-b.x)) {
      this.agents.push(...chunk.agents); this.tiles.push(...chunk.tiles);
      for (const tile of chunk.tiles) this.tileMap.set(chunkKey(tile.x, tile.y), tile);
      for (const a of chunk.agents) {
        if (a instanceof PlantAgent && a.kind === 'tree') this.trunks.insert(a.x, a.y, a);
        if (a instanceof LandscapePatchAgent)for(const p of a.supports)this.trunks.insert(p.x,p.y,p);
      }
    }
    this.groundCover=[];
    for(const a of this.agents.flatMap(a=>a instanceof LandscapePatchAgent?[...a.supports]:a instanceof PlantAgent&&a.kind==='tree'?[a]:[])){
      let neighbors=0;this.trunks.visit(a.x-1,a.y-1,a.x+1,a.y+1,p=>{if(Math.hypot(p.x-a.x,p.y-a.y)<1)neighbors++;});
      if(coordinateHash(Math.floor(a.x*20),Math.floor(a.y*20),this.seed+551)%4===0)continue;
      const radius=.16+Math.min(3,neighbors)*.025;
      const corners=[[-1,-1],[1,-1],[-1,1],[1,1]];
      if(corners.every(([dx,dy])=>{const x=a.x+dx!*radius,y=a.y+dy!*radius,t=this.tileAt(x,y);return t && t.materialAt(x,y)<TerrainKind.Shallow;}))this.groundCover.push({x:a.x,y:a.y,radius,opacity:.28+Math.min(3,neighbors)*.035,variant:coordinateHash(Math.floor(a.x*20),Math.floor(a.y*20),this.seed)%4});
    }
    this.volcanoes=volcanoesIn({minX:x0*4,minY:y0*4,maxX:(x1+1)*4,maxY:(y1+1)*4},this.seed,11,this.settings.chance_volcano);
    this.pagodas=zenSitesIn({minX:x0*4,minY:y0*4,maxX:(x1+1)*4,maxY:(y1+1)*4},this.seed,this.settings);
    this.gardenPlants=new Map(this.pagodas.map(s=>[s.id,zenPlants(s,this.settings)]));
    for(const site of this.pagodas)for(const p of this.gardenPlants.get(site.id)!)if(p.kind==='tree')this.trunks.insert(p.x,p.y,{x:p.x,y:p.y,scale:p.scale,height:90*p.scale});
    this.rivers=riverPaths({minX:x0*4,minY:y0*4,maxX:(x1+1)*4,maxY:(y1+1)*4},this.seed,this.settings);
    this.bankCover=riverBanks(this.rivers,this.settings.water,this.seed,(x,y)=>this.tileAt(x,y)?.fieldAt(x,y,0));
    this.visitors=this.agents.filter((a):a is SpacecraftAgent=>a instanceof SpacecraftAgent);
    this.snapshotLandings();
    this.membership = signature; this.pinned = pinned;
  }
  tileAt(x: number, y: number): TerrainTile | undefined { return this.tileMap.get(chunkKey(Math.floor(x), Math.floor(y))); }
  heightAt(x: number, y: number): number { return this.tileAt(x, y)?.heightAt(x, y) ?? landscape(x, y, this.seed,this.settings).elevation; }
  canMove(x: number, y: number): boolean {
    return this.clearGround(x, y, false);
  }
  /** Allow a foot to touch the shallow band without bypassing any solid obstacle. */
  canWade(x: number, y: number): boolean {
    return this.clearGround(x, y, true);
  }
  private clearGround(x: number, y: number, shallow: boolean): boolean {
    if(this.pagodas.some(s=>Math.abs(x-(s.x-1.2))<.85&&Math.abs(y-(s.y+.2))<.85))return false;
    if(this.occupiedLandings.some(p=>Math.hypot(p.x-x,p.y-y)<p.radius))return false;
    if(this.volcanoes.some(v=>{
      if(Math.hypot(x-v.x,y-v.y)>=v.radius*.82)return false;
      // The visible terminal pool sits in front of the mountain, not inside solid rock.
      const pool=lavaPoint(v,.82);return Math.hypot(x-pool.x,y-pool.y)>1;
    }))return false;
    const tile = this.tileAt(x, y);
    if (!tile || tile.materialAt(x, y) >= (shallow ? TerrainKind.Deep : TerrainKind.Shallow)) return false;
    let blocked = false;
    this.trunks.visit(x - .13, y - .13, x + .13, y + .13, p => { if ((p.x - x) ** 2 + (p.y - y) ** 2 < .13 ** 2) blocked = true; });
    return !blocked;
  }
  /** Sweep solid geometry independently of land/water habitat. Query only
   * the root grid cells intersected by the expanded movement bounds. */
  sweep(from: Vec2, to: Vec2, radius: number): boolean {
    for (const site of this.pagodas) {
      if (!clearsSquare(from, to, site.x - 1.2, site.y + .2, .85 + radius)) return false;
    }
    for (const hull of this.occupiedLandings) {
      if (!clearsDisc(from, to, hull, hull.radius + radius)) return false;
    }
    for (const v of this.volcanoes) {
      if (clearsDisc(from, to, v, v.radius * .82 + radius)) continue;
      // The exposed pool is the approach to the lava encounter.
      const pool = lavaPoint(v, .82);
      if (Math.hypot(to.x - pool.x, to.y - pool.y) > 1) return false;
    }
    const padding = .13 + radius;
    let clear = true;
    this.trunks.visit(Math.min(from.x, to.x) - padding, Math.min(from.y, to.y) - padding,
      Math.max(from.x, to.x) + padding, Math.max(from.y, to.y) + padding, tree => {
        if (!clearsDisc(from, to, tree, padding)) clear = false;
      });
    return clear;
  }
  /** Snapshot hulls before updates; one agent's step cannot change another's collision query. */
  private snapshotLandings():void {
    this.occupiedLandings=this.visitors.filter(a=>a.blocksGround).map(a=>({x:a.x,y:a.y,radius:a.radius+.03}));
  }
  canLand(x:number,y:number):boolean {
    const supports:TreeSupport[]=[];
    this.trunks.visit(x-2.5,y-2.5,x+2.5,y+2.5,p=>supports.push(p));
    if(zenAt(x,y,this.seed,this.settings))return false;
    return landingClear(x,y,(px,py)=>{
      const tile=this.tileAt(px,py);
      return {water:!tile||tile.materialAt(px,py)>=TerrainKind.Shallow,elevation:this.heightAt(px,py),moisture:.5,light:1,wind:1};
    },supports,(px,py)=>this.volcanoes.some(v=>volcanicClearance(v,px,py)<.4));
  }
  update(dt: number): void {
    this.snapshotLandings();
    this.previousTime = this.time; this.time += dt;
    const atmosphere = this.climate.at(this.time);
    const light = .25 + .55 * atmosphere.light, wind = 1 + .5 * atmosphere.rain;
    const environment:Omit<VolcanoEnvironment,'nearby'>={
      ...{spawnHidden:this.spawnHidden,canLand:(x:number,y:number)=>this.canLand(x,y)},
      perches: (x,y,radius) => {const result: {x:number;y:number;height:number;root:{x:number;y:number}}[]=[];this.trunks.visit(x-radius,y-radius,x+radius,y+radius,p=>{if(Math.hypot(p.x-x,p.y-y)<=radius)result.push({x:p.x+.17,y:p.y,height:treePerchHeight(p),root:{x:p.x,y:p.y}});});return result.sort((a,b)=>a.x-b.x||a.y-b.y);},
      time: this.time, canMove: (x, y) => this.canMove(x, y),
      depthAt: (x, y) => {
        // Rim probes need only the material, not elevation, climate or refuge.
        const material = this.tileAt(x, y)?.materialAt(x, y);
        if (material === undefined) return undefined;
        return material === TerrainKind.Deep ? 1 : material >= TerrainKind.Shallow ? .25 : 0;
      },
      sweep: (from, to, radius) => this.sweep(from, to, radius),
      canWade: (x, y) => this.canWade(x, y),
      sample: (x, y) => {
        const tile = this.tileAt(x,y), material=tile?.materialAt(x,y), elevation=tile?.heightAt(x,y);
        const refuge=this.pagodas.some(s=>Math.hypot(x-s.x,y-s.y)<6);
        if(tile)return {refuge,moisture:terrainMoisture(material!),elevation:elevation!,water:material!>=TerrainKind.Shallow,
          depth:material===TerrainKind.Deep?1:material!>=TerrainKind.Shallow?.25:0,
          beach:material===TerrainKind.Dry&&tile.fieldAt(x,y,0)<.024,bank:material!<TerrainKind.Shallow&&tile.fieldAt(x,y,0)<.14,light,wind};
        return {...terrainEnvironment(x,y,this.seed,this.settings),light,wind};
      },
    };
    environment.approaches=volcanicApproaches(this.agents,this.previousTime,environment);
    this.system.step(this.agents,dt,environment);
  }
  markRendered(tiles: readonly TerrainTile[]): void {
    this.renderedNow = tiles.length; this.renderedTotal += tiles.length;
    for (const tile of tiles) this.drawn.add(coordinateHash(tile.x, tile.y, 671));
  }
  get stats() {
    return { worldSize: this.explored.estimate, renderedUnique: this.drawn.estimate, renderedNow: this.renderedNow, renderedTotal: this.renderedTotal,
      generated: this.generated, resident: this.cache.size * 16, active: this.tiles.length, expired: this.cache.expired * 16,
      cachedBytes: this.cache.bytes, estimatedBytes: this.cache.bytes + this.agents.length * 896 + this.agents.reduce((n,a)=>n+(a instanceof LandscapePatchAgent?a.pieces.length*224+a.supports.length*104:a instanceof VolcanicWildlifeAgent?a.template.byteLength+1024:a instanceof SpacecraftAgent?a.crew.length*768:a instanceof ZenGardenAgent?a.residents.length*512:0),0) + this.tiles.length * 6144 + [...this.gardenPlants.values()].reduce((n,p)=>n+p.length*160+p.filter(v=>v.corners).length*160,0) + 8192 + 512 * 1024 + this.rivers.length * 4096 + this.bankCover.length * 128, agents: this.agents.length, animals: this.agents.filter(a=>a.speed!==undefined&&!(a instanceof SpacecraftAgent)).length, herds: new Set(this.agents.filter(a=>(a instanceof DeerAgent||(a instanceof VolcanicWildlifeAgent&&a.animal instanceof DeerAgent&&a.phase==='alive'))&&a.groupId).map(a=>a.groupId)).size };
  }
  /** Capture active state before taking a compact checkpoint. Cache eviction remains intentional. */
  checkpoint(): Uint8Array {
    for (const a of this.active.values()) {
      const record = { terrain: a.terrain.data, agents: jungleAgents.encode(a.agents) };
      this.cache.put(a.x, a.y, record, record.terrain.length + record.agents.length + 256, this.pinned);
    }
    const w = new BinaryWriter(); w.u32(0x4a4e474c); w.u8(33); w.u32(this.seed);
    for(const key of SETTING_KEYS)w.f64(this.settings[key]);
    w.u8(['rainforest', 'flowering', 'wetland'].indexOf(this.habitat)); w.u8(['sun', 'rain', 'dusk', 'night'].indexOf(this.weather));
    for (const n of [this.time, this.previousTime, this.generated, this.renderedTotal, this.cache.expired]) w.f64(n);
    this.climate.write(w);
    w.blob(this.explored.registers); w.blob(this.drawn.registers); w.u32(this.cache.size);
    for (const c of this.cache.values()) { w.f64(c.x); w.f64(c.y); w.blob(c.value.terrain); w.blob(c.value.agents); }
    return w.finish();
  }
  static restore(bytes: Uint8Array, budget = DEFAULT_WORLD_BUDGET): InfiniteWorld {
    if (bytes.length > budget.maxBytes + 65536) throw new Error('Checkpoint exceeds memory budget');
    const r = new BinaryReader(bytes);
    const magic = r.u32(), version = r.u8();
    if (magic !== 0x4a4e474c || version < 29 || version > 33) throw new Error('Unsupported world checkpoint');
    const seed = r.u32(), settings=Object.fromEntries(SETTING_KEYS.map(k=>[k,r.f64()])) as unknown as WorldSettings;
    for(const k of SETTING_KEYS)if(settings[k]!==normalizeSettings(settings)[k])throw new Error('Invalid world settings');
    const habitat = (['rainforest', 'flowering', 'wetland'] as const)[r.u8()], weather = (['sun', 'rain', 'dusk', 'night'] as const)[r.u8()];
    if (!habitat || !weather || (weather === 'night' && version < 33)) throw new Error('Invalid world settings');
    const world = new InfiniteWorld(seed, habitat, budget,settings); world.weather = weather;
    world.time = r.f64(); world.previousTime = r.f64(); world.generated = r.f64(); world.renderedTotal = r.f64(); world.cache.expired = r.f64();
    // Version 30 introduced climate history. Version 31 updates perch generation
    // and the nested agent records, leaving cached version 24 agents readable.
    // Version 32 added automatic weather. Version 33 preserves interrupted night fades.
    if (version >= 30) world.climate.read(r, version >= 32, version >= 33);
    const explored = r.blob(), drawn = r.blob();
    if (explored.length !== 4096 || drawn.length !== 4096 || explored.some(n => n > 21) || drawn.some(n => n > 21)) throw new Error('Invalid exploration sketch');
    world.explored.registers.set(explored); world.drawn.registers.set(drawn);
    const count = r.u32(), pinned = new Set<string>(); if (count > budget.maxEntries) throw new Error('Checkpoint exceeds chunk budget');
    for (let i = 0; i < count; i++) {
      const x = r.f64(), y = r.f64(), terrain = r.blob(), agents = r.blob(), key = chunkKey(x, y);
      if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y) || pinned.has(key)) throw new Error('Invalid chunk coordinate');
      new TerrainChunk(x, y, terrain); jungleAgents.decode(agents); // Reject corrupt/version-incompatible records before admitting them.
      pinned.add(key); world.cache.put(x, y, { terrain, agents }, terrain.length + agents.length + 256, pinned);
    }
    if (r.offset !== bytes.length) throw new Error('Trailing world data'); return world;
  }
  wildlifeLandmark(kind:'deer'|'toucan'|'orangutan'|'jaguar'|EcoKind,fromX=0,fromY=0):{x:number;y:number} {
    if(kind==='crab'||!this.settings.animals||(!this.settings.water&&['fish','whale','seagull','crab','beaver','crocodile','toad'].includes(kind))||(!this.settings.plants&&['monkey','macaw','parakeet','kingfisher','toucan','orangutan','boa','squirrel'].includes(kind)))return{x:fromX,y:fromY};
    const cx=Math.floor(fromX/4),cy=Math.floor(fromY/4);
    for(let r=0;r<45;r++)for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){
      if(Math.max(Math.abs(dx),Math.abs(dy))!==r||!this.populationPlan(cx+dx,cy+dy)[kind])continue;
      const x=(cx+dx)*4+2,y=(cy+dy)*4+2;
      const record=this.cache.peek(cx+dx,cy+dy)??this.generate(cx+dx,cy+dy,false);
      const animals=this.active.get(chunkKey(cx+dx,cy+dy))?.agents??jungleAgents.decode(record.agents);
      const animal=animals.find(a=>a.kind===kind);if(animal)return{x:animal.x,y:animal.y};
    }
    return{x:fromX,y:fromY};
  }
  zenLandmark(fromX=0,fromY=0):ZenSite|undefined {return nearestZen(this.seed,fromX,fromY,this.settings);}
  volcanoLandmark(fromX=0,fromY=0):Volcano {return nearestVolcano(this.seed,fromX,fromY,this.settings.chance_volcano);}
  /** Explicit user call: bounded active-chunk search, normal landing safety and persistence. */
  callSpacecraft(fromX:number,fromY:number,kind?:SpaceKind,viewYaw?:number):SpacecraftAgent|undefined {
    // Repeated presses focus an existing visit, never pile ships into the same clearing.
    const visiting=this.visitors.filter(a=>a.state!=='waiting'&&(!kind||a.kind===kind)).sort((a,b)=>Math.hypot(a.x-fromX,a.y-fromY)-Math.hypot(b.x-fromX,b.y-fromY))[0];
    if(visiting)return visiting;
    const chunks=[...this.active.values()].sort((a,b)=>Math.hypot(a.x*4+2-fromX,a.y*4+2-fromY)-Math.hypot(b.x*4+2-fromX,b.y*4+2-fromY));
    for(const chunk of chunks){
      const existing=chunk.agents.find((a):a is SpacecraftAgent=>a instanceof SpacecraftAgent);
      if(existing&&kind&&existing.kind!==kind)continue;
      const kinds=Object.values(SPACE_CLASSES),hash=coordinateHash(chunk.x,chunk.y,this.seed^0x43414c4c);
      const C=kind?SPACE_CLASSES[kind]:kinds[hash%kinds.length]!;
      const ship=existing??new C(`called-ship:${chunk.x}:${chunk.y}`,chunk.x*4+2,chunk.y*4+2,hash);
      const clear=(x:number,y:number)=>this.canLand(x,y)&&!this.agents.some(a=>a!==ship&&a.speed!==undefined&&(a.altitude??0)<45&&Math.hypot(a.x-x,a.y-y)<ship.radius+.3);
      if(!ship.chooseSite(clear))continue;
      ship.beginApproach();
      // Show the side of the gangway on a manual call. Passers-by still land
      // with their seeded heading and revisiting an active crew never turns it.
      if(viewYaw!==undefined)ship.heading=viewYaw;
      if(!existing){chunk.agents.push(ship);this.agents=[...this.active.values()].sort((a,b)=>a.y-b.y||a.x-b.x).flatMap(c=>c.agents);this.visitors.push(ship);}
      return ship;
    }
  }
  /** Find an actual generated encounter without adding records to the chunk cache. */
  spacecraftLandmark(fromX=0,fromY=0):{id:string;x:number;y:number}|undefined {
    if(!this.settings.animals)return;
    const cx=Math.floor(fromX/4),cy=Math.floor(fromY/4);
    for(let r=0;r<70;r++)for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){
      if(Math.max(Math.abs(dx),Math.abs(dy))!==r||!spacecraftCandidate(cx+dx,cy+dy,this.seed,this.settings.animals,this.settings))continue;
      const record=this.cache.peek(cx+dx,cy+dy)??this.generate(cx+dx,cy+dy,false);
      const agents=this.active.get(chunkKey(cx+dx,cy+dy))?.agents??jungleAgents.decode(record.agents);
      const a=agents.find(a=>a instanceof SpacecraftAgent);if(a)return{id:a.id,x:a.x,y:a.y};
    }
  }
  /** A visible channel midpoint, also used by the landscape tour and visual fixtures. */
  riverLandmark(fromX=0,fromY=0):{x:number;y:number} {
    const paths=riverPaths({minX:fromX-32,minY:fromY-32,maxX:fromX+32,maxY:fromY+32},this.seed,this.settings);
    const points=paths.map(p=>p.points[12]!);
    points.sort((a,b)=>Math.hypot(a.x-fromX,a.y-fromY)-Math.hypot(b.x-fromX,b.y-fromY));
    return points[0]??{x:fromX,y:fromY};
  }
  /** Find a nearby feature for quick exploration; ordinary camera travel is continuous. */
  landmark(kind: TerrainKind, fromX = 0, fromY = 0): { x: number; y: number } {
    for (let radius = 0; radius <= 160; radius += 4) for (let dy = -radius; dy <= radius; dy += 4) for (let dx = -radius; dx <= radius; dx += 4) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
      const x = fromX + dx + .5, y = fromY + dy + .5;
      const value = landscape(x, y, this.seed,this.settings);
      if (value.kind === kind && (kind !== TerrainKind.Dry || value.moisture < .33 && value.elevation > 10)) return { x, y };
    }
    return { x: fromX, y: fromY };
  }
}
