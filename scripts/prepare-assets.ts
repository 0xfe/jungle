/** Bake and verify the shared jungle atlas and retained model artifacts. */
import { ATLAS_BUDGET_BYTES, CONFIG } from '../src/config';
import { bakeStreamBough } from './art/stream-bough';
import { bakeStreamLight } from './art/stream-light';
import { gzipSync } from 'node:zlib';
import { restoreAtlasManifest } from './atlas-artifact';
import { cachedAnimalFrames } from './art/animal-frame-cache';
import { animalOneShot,quietAction } from '../src/jungle/animal-actions';
import { ANIMAL_FORMS,animalForms,animalPrefix } from '../src/jungle/animal-appearance';
import { BEAR_MOTION, BEAR_ONE_SHOTS } from '../src/jungle/bear-motion';
import { spritePieces,stationarySpritePieces } from './art/sprite-pieces';
import { bakeZen } from './art/zen';
import { VOLCANO_ART_SCALE, VOLCANO_TEXEL_SCALE } from '../src/jungle/volcanoes';
import { bakeSpaceVisitors, spacecraftMesh, explorerMesh } from './art/space-visitors';
import { SPACE_KINDS } from '../src/jungle/ecology';
import { bakeVolcanoes, bakeVolcanoLava } from './art/volcanoes';
import { REPOSE_CLIPS,REPOSE_DIRECTIONS } from './art/repose';
import { scavengingRemains } from './art/raptor-model';
import { bakeLandscapeAccents } from './art/landscape-accents';
import { bakeLandscapePatches, patchLogicalScale } from './art/landscape-patches';
import { snakeSide } from './art/snake-model';
import { GROUND_PALETTE, GROUND_STEPS } from '../src/jungle/ground-blend';
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { hash, unproject } from '../src/iso/math';
import { HABITATS, TILE, WORLD_SIZE, waterAt } from '../src/jungle/world';
import { DEER_CLIPS, DEER_DIRECTIONS, TAU } from '../src/jungle/animation';
import { compactSpriteFrames, packAtlas, trimClip, type BakeSprite } from '../src/iso/bake/atlas';
import { bakeMesh } from '../src/iso/bake/rasterize';
import { meshToObj } from '../src/iso/bake/mesh';
import { deerMesh } from './art/deer-model';
import { wildlifeMesh, WILDLIFE_CLIPS, type WildlifeClip } from './art/wildlife-model';
import type { WildlifeKind } from '../src/jungle/agents/wildlife';
import { ecologyMesh } from './art/ecology-model';
import { ECO_KINDS, ECO_SPECS, ecoClips } from '../src/jungle/ecology';
import { windFrames } from './art/wind';
import { vineFrames } from './art/vines';
import { isolatePlant } from './art/foliage';

const sha = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex');
// Hash the rig and pose inputs. Agent decisions, save layouts and movement do not bake pixels.
const dependencies = ['src/jungle/volcano-animation.ts','scripts/art/volcanoes.ts','src/jungle/volcanoes.ts','assets/source/volcano-forms.png','assets/volcano-prompts.json','scripts/art/accent-rustle.ts','src/jungle/accents.ts','assets/source/landscape-accent-variety.png','assets/accent-variety-prompts.json','scripts/art/repose.ts','src/agents/repose.ts','scripts/art/raptor-model.ts','src/jungle/encounters.ts','scripts/art/landscape-accents.ts','assets/source/landscape-accents.png','assets/accents-prompts.json','scripts/art/zebra-model.ts','scripts/art/black-bear-model.ts','src/jungle/regions.ts','assets/source/landscape-color-groves.png','assets/source/landscape-color-ground.png','assets/variety-prompts.json','scripts/art/landscape-patches.ts','src/jungle/patches.ts','src/jungle/geometry.ts','assets/source/landscape-groves.png','assets/source/landscape-ground.png','assets/landscape-prompts.json','scripts/art/river-model.ts','scripts/art/snake-model.ts','src/jungle/snake-pose.ts','src/jungle/ground-blend.ts','scripts/art/elephant-model.ts', 'src/jungle/elephant-pose.ts', 'src/jungle/flight.ts', 'src/jungle/botany.ts', 'assets/source/forest-forms.png', 'scripts/art/vines.ts', 'scripts/art/foliage.ts', 'scripts/prepare-assets.ts', 'scripts/art/ecology-model.ts', 'src/jungle/ecology.ts', 'scripts/art/deer-model.ts', 'scripts/art/wildlife-model.ts', 'assets/source/tree-forms.png', 'scripts/art/wind.ts',
  'src/iso/bake/mesh.ts', 'src/iso/bake/rasterize.ts', 'src/iso/bake/atlas.ts', 'src/iso/math.ts',
  'src/iso/spatial.ts', 'src/jungle/animation.ts', 'src/jungle/world.ts', 'assets/source/trees.png', 'assets/source/plants.png',
  'package-lock.json'];
dependencies.push('scripts/atlas-artifact.ts','scripts/art/animal-frame-cache.ts','scripts/art/gait.ts','src/jungle/animal-actions.ts','scripts/art/animal-activities.ts','src/jungle/animal-appearance.ts','scripts/art/pose-tools.ts','src/jungle/bear-motion.ts','scripts/art/megafauna-model.ts','scripts/art/sprite-pieces.ts','scripts/art/zen.ts','scripts/art/zen-dock.ts','src/jungle/zen-layout.ts','assets/source/zen-pagoda.png','assets/source/zen-pagoda-wide.png','assets/source/zen-cherry.png','assets/source/zen-maple.png','assets/source/zen-pine.png','assets/zen-prompts.json','assets/zen-pagoda-wide-prompts.json','src/jungle/agents/zen.ts');
const streamArt = ['scripts/art/stream-bough.ts', 'scripts/art/stream-light.ts'];
dependencies.push(...streamArt);
const sources: Record<string, string> = {};
dependencies.push('src/jungle/space-animation.ts','scripts/art/space-visitors.ts','src/jungle/space-sites.ts','assets/source/space-visitors-reference.png','assets/space-visitors-prompts.json');
const animalModels=Object.keys(ANIMAL_FORMS).flatMap(kind=>animalForms(kind).map(form=>animalPrefix(kind,form)));
const visitorModels=SPACE_KINDS.flatMap(kind=>[`ship-${kind}`,`alien-${kind}`]);
for (const file of dependencies) sources[file] = sha(await readFile(file));
// Only the two packing limits affect the bake. Audio and camera edits stay cheap.
const fingerprint = sha(JSON.stringify({ sources, atlas: CONFIG.atlas }));
// A cache hit validates the artifacts as well as the input hashes. No stale/missing output success.
try {
  const cache = JSON.parse(await readFile('assets/derived.json', 'utf8'));
  if (!process.argv.includes('--force') && cache.fingerprint === fingerprint &&
      cache.atlas === sha(await readFile('public/assets/jungle.png')) &&
      cache.manifest === sha(await restoreAtlasManifest('.',cache.manifestArchive,cache.manifest)) &&
      cache.model === sha(await readFile('assets/models/deer.obj')) &&
      (await Promise.all([...animalModels,...visitorModels].map(async kind => cache.models?.[kind] === sha(await readFile(`assets/models/${kind}.obj`))))).every(Boolean)) {
    console.log('Assets unchanged; verified atlas/model hashes, skipping bake.'); process.exit(0);
  }
} catch { /* First build, changed dependencies or missing generated outputs: rebuild. */ }
const started = performance.now();
const volcanoSprites=await bakeVolcanoes(),volcanoLava=bakeVolcanoLava(volcanoSprites);
const inputs: BakeSprite[] = [...(await bakeZen()).flatMap(s=>s.id==='zen-path'||s.id.startsWith('zen-tree-')||s.id.startsWith('zen-lotus-')?[{...s,frames:s.id.startsWith('zen-tree-')||s.id==='zen-lotus-2'?[s.frames[0]!]:s.frames}]:spritePieces(s,s.id.startsWith('zen-pagoda-')||s.id==='zen-dock'?4:2)),...bakeSpaceVisitors(2),...volcanoSprites,...await bakeLandscapePatches(),...await bakeLandscapeAccents()];
inputs.push(bakeStreamBough(), ...bakeStreamLight());
for (const spec of [
  { file: 'trees', prefix: 'tree' as const, w: 128, h: 96, anchor: [64, 93] as [number, number] },
  { file: 'plants', prefix: 'plant' as const, w: 96, h: 64, anchor: [48, 58] as [number, number] },
]) {
  const decoded = await sharp(await readFile(`assets/source/${spec.file}.png`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: sw, height: sh } = decoded.info;
  if (sw % 4 || sh % 4) throw new Error(`${spec.file}: expected a 4 × 4 source grid`);
  let removed = 0;
  for (let i = 0; i < decoded.data.length; i += 4) {
    const r = decoded.data[i]!, g = decoded.data[i + 1]!, b = decoded.data[i + 2]!;
    if (r > 60 && b > 60 && r > g * 1.6 && b > g * 1.6 && b > r * .7 && r > b * .7) {
      decoded.data.fill(0, i, i + 4); removed++;
    }
  }
  if (removed < sw * sh * .15) throw new Error(`${spec.file}: missing reviewed magenta background`);
  for (let row = 0; row < 4; row++) {
    // One registered source pose gives a continuous loop without generated silhouette jitter.
    const source = await sharp(decoded.data, { raw: { width: sw, height: sh, channels: 4 } })
      .extract({ left: 0, top: row * sh / 4, width: sw / 4, height: sh / 4 }).raw().toBuffer();
    inputs.push({ id: `${spec.prefix}-${row}`, anchor: spec.anchor,
      frames: windFrames({ width: sw / 4, height: sh / 4, data: source }, spec.w, spec.h, spec.prefix, row) });
  }
}
// The generated source has real alpha. Normalize each reviewed cell by its opaque bounds.
const forms = await sharp('assets/source/tree-forms.png').ensureAlpha().raw().toBuffer({resolveWithObject:true});
for(let i=0;i<forms.data.length;i+=4)if(forms.data[i]!>180&&forms.data[i+2]!>180&&forms.data[i+1]!<90)forms.data.fill(0,i,i+4);
for(let row=0;row<4;row++)for(let column=0;column<2;column++){
 const left=Math.round(column*forms.info.width/3),top=Math.round(row*forms.info.height/4),right=Math.round((column+1)*forms.info.width/3),bottom=Math.round((row+1)*forms.info.height/4);
 const raw=await sharp(forms.data,{raw:{width:forms.info.width,height:forms.info.height,channels:4}}).extract({left,top,width:right-left,height:bottom-top}).raw().toBuffer();
 const clean=isolatePlant({width:right-left,height:bottom-top,data:raw});
 const cell=await sharp(clean.data,{raw:{width:clean.width,height:clean.height,channels:4}}).png().toBuffer();
 const normalized=await sharp(cell).trim({threshold:15}).resize(96,90,{fit:'contain',position:'bottom',background:{r:0,g:0,b:0,alpha:0},kernel:'nearest'}).raw().toBuffer();
 for(let i=0;i<normalized.length;i+=4)if(normalized[i]!>180&&normalized[i+2]!>180&&normalized[i+1]!<90)normalized.fill(0,i,i+4);
 inputs.push({id:`tree-${row}-form-${column+1}`,anchor:[48,88],frames:windFrames({width:96,height:90,data:normalized},96,90,'tree',row)});
}
// New structural forms share the same 32-pose wind contract. Logical size is
// independent of packed texel resolution; small plants do not need tree-sized cells.
const forest=await sharp('assets/source/forest-forms.png').ensureAlpha().raw().toBuffer({resolveWithObject:true});
const formIDs=[
 'tree-0-form-3','tree-0-form-4','tree-0-form-5','tree-0-form-6',
 'tree-1-form-3','tree-1-form-4','tree-2-form-3','tree-2-form-4',
 'tree-3-form-3','tree-3-form-4','plant-1-form-1','plant-1-form-2',
 'plant-0-form-1','plant-0-form-2','plant-2-form-1','plant-2-form-2',
];
for(let i=0;i<formIDs.length;i++){
 const id=formIDs[i]!,tree=id.startsWith('tree'),variant=Number(id.split('-')[1]),row=i>>2,col=i%4;
 // Reviewed row gutters: generation retained unequal row heights after layout correction.
 const rows=[0,.30,.578,.827,1];
 const left=Math.round(col*forest.info.width/4),right=Math.round((col+1)*forest.info.width/4),top=Math.round(rows[row]!*forest.info.height),bottom=Math.round(rows[row+1]!*forest.info.height);
 const raw=await sharp(forest.data,{raw:{width:forest.info.width,height:forest.info.height,channels:4}}).extract({left,top,width:right-left,height:bottom-top}).raw().toBuffer();
 const clean=isolatePlant({width:right-left,height:bottom-top,data:raw});
 const cell=await sharp(clean.data,{raw:{width:clean.width,height:clean.height,channels:4}}).png().toBuffer();
 const width=tree?72:56,height=tree?88:44;
 const body=await sharp(cell).trim({threshold:15}).resize(width-8,height-8,{fit:'contain',position:'bottom',background:{r:0,g:0,b:0,alpha:0},kernel:'nearest'}).extend({top:4,bottom:4,left:4,right:4,background:{r:0,g:0,b:0,alpha:0}}).raw().toBuffer();
 inputs.push({id,anchor:[width/2,height-5],frames:windFrames({width,height,data:body},width,height,tree?'tree':'plant',variant)});
}
for(let v=0;v<4;v++)inputs.push({id:`vine-${v}`,anchor:[16,86],frames:vineFrames(v)});
// Match the denser animal atlas to the pixel scale of newer rigs, preserving
// logical dimensions below. Bake directly at this resolution, never blur frames.
const wildlifeDensity = 1.2;
/** Change raster density around the projected foot, independently of world size. */
function animalCamera(size:number, bottom:number, scale:number) {
 const radius = Math.ceil(size * wildlifeDensity / 2);
 return {width:radius*2,height:radius*2,anchor:[radius,Math.round(bottom*wildlifeDensity)] as [number,number],scale:scale*wildlifeDensity};
}
const camera = animalCamera(72,55,21);
// Hash camera/clip assembly separately so packing edits reuse raw poses, while
// camera, phase, clip-list or rig edits always invalidate those cached frames.
const ownSource=await readFile('scripts/prepare-assets.ts','utf8');
const frameAssembly=ownSource.slice(ownSource.indexOf('// Match the denser animal atlas'),ownSource.indexOf("\ninputs.push({id:'scavenging-remains'"));
/** Split the three rig families at their entry points. Changes to shared
 * geometry, pose tools, gait or trimming always invalidate all families. */
function frameKey(name:string):string {
 const family=name.startsWith('deer-')||name.startsWith('repose-deer-')?'deer':
   name.startsWith('legacy-')||name.startsWith('repose-jaguar-')?'wildlife':'ecology';
 const dependencies=Object.entries(sources).filter(([path])=>{
  if(path.endsWith('-model.ts')){
   if(path==='scripts/art/deer-model.ts')return family==='deer';
   if(path==='scripts/art/wildlife-model.ts')return family==='wildlife';
   return family==='ecology';
  }
  if(path.startsWith('assets/'))return false;
  if(path.startsWith('scripts/art/zen')||path.startsWith('scripts/art/landscape-'))return false;
  return ![...streamArt,'scripts/prepare-assets.ts','scripts/art/sprite-pieces.ts',
    'scripts/art/space-visitors.ts','scripts/art/volcanoes.ts','scripts/art/wind.ts'].includes(path);
 });
 return sha(frameAssembly+JSON.stringify(dependencies));
}
async function appendFrames(name:string,make:(out:BakeSprite[])=>void):Promise<void>{
 const frames=await cachedAnimalFrames('artifacts/.animal-cache',name,frameKey(name),()=>{const out:BakeSprite[]=[];make(out);return out.map(trimClip);});
 inputs.push(...frames);
 console.log(`Prepared ${name} (${Math.round((performance.now()-started)/1000)}s)`);
}
for(const form of animalForms('deer'))await appendFrames(`deer-${form}`,out=>{for (const [clip, count] of Object.entries(DEER_CLIPS) as [keyof typeof DEER_CLIPS, number][]) {
  // Reuse posed geometry across directions: only the view changes.
  const poses = Array.from({ length: count }, (_, frame) => deerMesh(clip, frame / (['raise','groom','play'].includes(clip) ? count - 1 : count),form));
  for (let direction = 0; direction < DEER_DIRECTIONS; direction++) out.push({
    id: `${animalPrefix('deer',form)}-${clip}-${direction}`, anchor: camera.anchor,
    frames: poses.map(mesh => bakeMesh(mesh, direction / DEER_DIRECTIONS * TAU, camera)),
  });
}
});

for(const kind of ['toucan','orangutan','jaguar'] as WildlifeKind[])for(const form of animalForms(kind)){
 await appendFrames(`legacy-${kind}-${form}`,out=>{
 const camera=animalCamera(80,65,kind==='jaguar'?25:28);
 const clips:WildlifeClip[]=kind==='orangutan'?['rest','travel','climb','feed','groom']:kind==='jaguar'?['rest','travel','chase','stalk','crouch','uncrouch','groom','feed']:['rest','travel','takeoff','land','preen','feed'];
 for(const clip of clips){const count=WILDLIFE_CLIPS[clip],poses=Array.from({length:count},(_,i)=>wildlifeMesh(kind,clip,i/((quietAction(clip)||['takeoff','land','crouch','uncrouch'].includes(clip))?count-1:count),form));
  for(let direction=0;direction<16;direction++)out.push({id:`${animalPrefix(kind,form)}-${clip}-${direction}`,anchor:camera.anchor,frames:poses.map(mesh=>bakeMesh(mesh,direction/16*TAU,camera))});
 }
 });
}
for(const kind of ECO_KINDS)for(const form of animalForms(kind)){
 await appendFrames(`ecology-${kind}-${form}`,out=>{
 const prefix=animalPrefix(kind,form);
 const spec=ECO_SPECS[kind],camera=animalCamera(112,87,kind==='blackBear'?BEAR_MOTION.bakeScale:kind==='elephant'?17.5:spec.cameraScale);
 for(const [clip,count] of Object.entries(ecoClips(kind))){
  const poses=Array.from({length:count},(_,i)=>ecologyMesh(kind,clip,i/(animalOneShot(kind,clip)?count-1:count),form));
  for(let d=0;d<spec.directions;d++){
   const heading=d/spec.directions*TAU;
   if(kind!=='boa'||(clip!=='wrap'&&clip!=='coil'))out.push({id:`${prefix}-${clip}-${d}`,anchor:camera.anchor,frames:poses.map(mesh=>bakeMesh(mesh,heading,camera))});
   if(kind==='boa'&&(clip==='wrap'||clip==='coil'))for(const front of [false,true])
    out.push({id:`${prefix}-${clip}-${d}-${front?'front':'back'}`,anchor:camera.anchor,frames:poses.map(mesh=>bakeMesh(snakeSide(mesh,heading,front),heading,camera))});
  }
 }
 });
}
// Rest poses are shared across all individuals. Reverse the same lowering clip
// when rising, retaining union bounds and root registration in either direction.
for(const kind of ['deer','zebra','jaguar','blackBear','wolf','tiger'] as const)for(const form of animalForms(kind)){
 await appendFrames(`repose-${kind}-${form}`,out=>{
 const scale=kind==='deer'?21:kind==='jaguar'?25:kind==='blackBear'?BEAR_MOTION.bakeScale:ECO_SPECS[kind].cameraScale;
 const camera=animalCamera(112,87,scale);
 for(const [clip,count] of Object.entries(REPOSE_CLIPS)){
  const poses=Array.from({length:count},(_,i)=>kind==='deer'?deerMesh(clip as keyof typeof REPOSE_CLIPS,i/(clip==='lieDown'?count-1:count),form):
   kind==='jaguar'?wildlifeMesh(kind,clip as keyof typeof REPOSE_CLIPS,i/(clip==='lieDown'?count-1:count),form):ecologyMesh(kind,clip,i/(clip==='lieDown'?count-1:count),form));
  for(let d=0;d<REPOSE_DIRECTIONS;d++)out.push({id:`${animalPrefix(kind,form)}-${clip}-${d}`,anchor:camera.anchor,frames:poses.map(mesh=>bakeMesh(mesh,d/REPOSE_DIRECTIONS*TAU,camera))});
 }
 });
}
inputs.push({id:'scavenging-remains',anchor:[24,24],frames:[bakeMesh(scavengingRemains(),0,{width:48,height:40,anchor:[24,24],scale:28})]});
// Small porous root-bed textures: localized soil flecks and recognizable leaves, not broad mud disks.
for(let variant=0;variant<4;variant++){
 const width=64,height=64,data=new Uint8Array(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const u=(x-32)/25,v=(y-32)/25,d=u*u+v*v,grain=hash(x,y,variant+734);
  const lobe=.75+Math.sin(Math.atan2(v,u)*5+variant)*.22;
  if(d<lobe&&grain<.55){const alpha=Math.round(Math.max(0,1-d/lobe)*(20+grain*50));data.set([96,79,48,alpha],(y*width+x)*4);}
 }
 for(let i=0;i<16;i++){
  const angle=hash(i,1,variant+22)*TAU,r=Math.sqrt(hash(i,2,variant+78))*24,cx=Math.round(32+Math.cos(angle)*r),cy=Math.round(32+Math.sin(angle)*r);
  const tint=i%3===0?[152,116,52,190]:i%3===1?[116,94,43,175]:[123,122,61,155];
  for(let dy=-1;dy<=1;dy++)for(let dx=-2;dx<=2;dx++)if(Math.abs(dx)+Math.abs(dy)<3){const x=cx+dx,y=cy+dy+(i%2?Math.sign(dx):0);if(x>0&&x<63&&y>0&&y<63)data.set(tint,(y*width+x)*4);}
 }
 inputs.push({id:`litter-${variant}`,anchor:[32,32],frames:[{width,height,data}]});
}
{
 const width=48,height=48,data=new Uint8Array(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const u=(x-23.5)/24,v=(y-23.5)/24,grain=hash(x,y,901),edge=Math.max(0,1-u*u-v*v);
  if(edge>0)data.set([53+grain*12,64+grain*14,40+grain*8,Math.round(edge*edge*(100+grain*120))],(y*width+x)*4);
 }
 inputs.push({id:'river-mud',anchor:[24,24],frames:[{width,height,data}]});
}
function rgb(hex: string): number[] { const n = parseInt(hex, 16); return [n >> 16 & 255, n >> 8 & 255, n & 255, 255]; }
const palettes = [
  ['587c38', '62863d', '6c9143', '789948', '527334'],
  ['71823c', '859345', '8b9a4c', '9ca554', '667937'],
  ['416f46', '4b7d4d', '578553', '638e56', '3a6840'],
];
for (const [biome, habitat] of HABITATS.entries()) {
  for (let ty = 0; ty < WORLD_SIZE.height; ty++) for (let tx = 0; tx < WORLD_SIZE.width; tx++) {
    const w = 192, h = 116, data = Buffer.alloc(w * h * 4);
    for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
      const local = unproject({ x: px + .5 - w / 2, y: py + .5 }, TILE);
      const inside = local.x >= 0 && local.x < 1 && local.y >= 0 && local.y < 1;
      let rgba: number[] | undefined;
      const n = hash(Math.floor(px / 2) + tx * 97, Math.floor(py / 2) + ty * 47, 21);
      if (inside) {
        const x = tx + local.x, y = ty + local.y, water = waterAt(x, y, habitat);
        if (water > 0) rgba = rgb(water < .2 ? '68a89a' : water < .45 ? '398e85' : n > .8 ? '3c9e97' : '307f7f');
        else if (water > -.24) rgba = rgb(n > .5 ? 'a5a365' : '83985a');
        else {
          rgba = rgb(palettes[biome]![Math.floor(n * 5)]!);
          // Small earth patches and scattered light grass, never tile-wide noise seams.
          const grain = hash(Math.floor(x * 90), Math.floor(y * 90), 51);
          if (grain > .965) rgba = rgb('a9ad64');
          if (grain < .025) rgba = rgb('778348');
        }
        if ((tx === 0 && local.x < .016) || (ty === 0 && local.y < .016)) rgba = rgb('91ab58');
      } else {
        // Only external south/east faces have exposed soil; internal tile faces never occlude.
        for (let z = 1; z <= 15; z++) {
          const p = unproject({ x: px + .5 - w / 2, y: py + .5 - z }, TILE);
          if (p.x >= 0 && p.x < 1 && p.y >= 0 && p.y < 1 && ((tx === WORLD_SIZE.width - 1 && local.x >= 1) || (ty === WORLD_SIZE.height - 1 && local.y >= 1))) {
            rgba = rgb(z < 4 ? (px < 96 ? '456735' : '395a32') : px < 96 ? (n > .75 ? '665139' : '544333') : (n > .8 ? '4a4031' : '3d382d'));
            break;
          }
        }
      }
      if (rgba) data.set(rgba, (py * w + px) * 4);
    }
    const compact=await sharp(data,{raw:{width:w,height:h,channels:4}}).resize(108,65,{fit:'fill',kernel:'nearest'}).raw().toBuffer();
    inputs.push({ id: `ground-${biome}-${tx}-${ty}`, anchor: [54, 0], trim: false, frames: [{ width: 108, height: 65, data:compact }] });
  }
}
// Reusable opaque surface textures, mapped onto sloping terrain quads at runtime.
const terrainColors = [
  ['527338', '638440', '719348'], ['7b9247', '899e53', '96a95a'], ['aa985e', 'b8a76d', 'c4b67b'],
  ['788172', '8c9281', '9aa08d'], ['4caaa0', '64b7a7', '77c1ae'], ['287c85', '308990', '38969a'],
];
for (let material = 0; material < terrainColors.length; material++) for (let variant = 0; variant < 4; variant++) {
  const size = 80, data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const grain = hash(x >> 1, y >> 1, material * 177 + variant * 83 + 119);
    data.set(rgb(terrainColors[material]![Math.floor(grain * 3)]!), (y * size + x) * 4);
  }
  inputs.push({ id: `terrain-${material}-${variant}`, anchor: [0, 0], trim: false, frames: [{ width: size, height: size, data }] });
}
// Shared dithered ecotone textures; fixed bank, never one texture per world tile.
for(let step=0;step<=GROUND_STEPS;step++)for(let variant=0;variant<2;variant++){
 const size=48,data=new Uint8Array(size*size*4),value=step/8,lo=Math.min(3,Math.floor(value)),t=value-lo;
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const grain=hash(x,y,variant+1701),patch=hash(x>>2,y>>2,variant+2701);
  const mix=Math.max(0,Math.min(1,t+(patch-.5)*.18));
  const a=GROUND_PALETTE[lo]!,b=GROUND_PALETTE[lo+1]!;
  const c=a.map((v,i)=>Math.round((v+(b[i]!-v)*mix)*(.91+grain*.18)));
  data.set([...c,255],(y*size+x)*4);
 }
 inputs.push({id:`ground-blend-${step}-${variant}`,anchor:[0,0],trim:false,frames:[{width:size,height:size,data}]});
}
for (const [id, width, height, anchor] of [
  ['shadow', 128, 48, [64, 24]], ['island-shadow', 400, 190, [200, 75]],
] as const) {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const d = ((x - width / 2) / (width / 2)) ** 2 + ((y - height / 2) / (height / 2)) ** 2;
    if (d < 1) data.set([7, 24, 18, Math.round((1 - d) ** 2 * (id === 'shadow' ? 200 : 90))], (y * width + x) * 4);
  }
  inputs.push({ id, anchor: [...anchor], frames: [{ width, height, data }] });
}
// Finite-fixture foliage keeps every registered pose at five eighths of source resolution.
// Streaming uses compound artwork; logical dimensions/roots remain unchanged.
for(const s of inputs)if(/^(tree|plant)-/.test(s.id)){
 s.frames=await Promise.all(s.frames.map(async f=>{
  const width=Math.ceil(f.width*5/8),height=Math.ceil(f.height*5/8);
  const data=await sharp(f.data,{raw:{width:f.width,height:f.height,channels:4}}).resize(width,height,{kernel:'nearest'}).raw().toBuffer();
  return {width,height,data};
 }));s.anchor=[s.anchor[0]*5/8,s.anchor[1]*5/8];
}
// Share exact small pixel blocks across the new large-animal poses, preserving every pixel.
const animalClips:Record<string,{parts:string[];frames:number}>={};
const sharedInputs:BakeSprite[]=[];
const piecePool=new Map();
// Identical registered part timelines can also share one manifest entry. Keep
// species separate because their logical/display scale is applied after packing.
const timelines=new Map<string,BakeSprite>(),imageIds=new WeakMap<object,number>();let nextImageId=0;
function sharedTimeline(piece:BakeSprite,kind:string):BakeSprite {
 const ids=piece.frames.map(frame=>{let id=imageIds.get(frame);if(id===undefined){id=nextImageId++;imageIds.set(frame,id);}return id;});
 const key=`${kind}/${piece.anchor}/${piece.frames[0]!.width},${piece.frames[0]!.height}/${ids}`;
 const existing=timelines.get(key);if(existing)return existing;
 // A shared timeline can occur in hundreds of different poses. A short
 // species-local reference avoids repeating the first clip's name in each.
 piece.id=kind+'-'+timelines.size.toString(36);
 timelines.set(key,piece);sharedInputs.push(piece);return piece;
}
for(const source of inputs){
 if(Object.hasOwn(ANIMAL_FORMS,source.id.split('-')[0]!)){
  const parts=stationarySpritePieces(source,2,piecePool).map(p=>sharedTimeline(p,source.id.split('-')[0]!));
  animalClips[source.id]={parts:parts.map(p=>p.id),frames:source.frames.length};
 }else sharedInputs.push(source);
}
inputs.length=0;for(const source of sharedInputs)inputs.push(source);sharedInputs.length=0;
piecePool.clear();timelines.clear();
console.log(`Packing ${inputs.length} shared sprite layers…`);
const { image, manifest } = packAtlas(inputs, CONFIG.atlas.maxSide, CONFIG.atlas.maxSide, CONFIG.atlas.preferredSide);
manifest.version=3; // Optional frame indices retain exact timing with compact repeated regions.
// Interned timelines occur in many clips. Compact each sprite exactly once.
for(const s of inputs)if(Object.hasOwn(ANIMAL_FORMS,s.id.split('-')[0]!))compactSpriteFrames(manifest.sprites[s.id]!);
const spacecraftParts:Record<string,string[]>={};
for(const s of inputs)if(s.id.startsWith('ship-')){const id=s.id.split(':tile:')[0]!;(spacecraftParts[id]??=[]).push(s.id);}
const zenParts:Record<string,string[]>={};
for(const s of inputs)if(s.id.startsWith('zen-')){const id=s.id.split(':tile:')[0]!;(zenParts[id]??=[]).push(s.id);}
// A transparent frame can recur in thousands of timelines. Store its coordinate
// once, so renderers can omit it before allocating a draw command.
const emptyRegions:number[]=[];
const inspected=new Set<number>();
for(const sprite of Object.values(manifest.sprites))for(const region of sprite.frames){
 const key=region.y*image.width+region.x;
 if(inspected.has(key))continue;
 inspected.add(key);
 let opaque=false;
 for(let y=0;y<region.height&&!opaque;y++)for(let x=0;x<region.width;x++){
  if(image.data[(key+y*image.width+x)*4+3]){opaque=true;break;}
 }
 if(!opaque)emptyRegions.push(key);
}
Object.assign(manifest,{emptyRegions,volcanoLava,spacecraftParts,zenParts,animalClips});
/** Restore model space once, after trimming. Every piece uses the same density. */
function logicalScale(id:string):number {
 const kind=id.split('-')[0]!;
 if(Object.hasOwn(ANIMAL_FORMS,kind)){
  const native=kind==='deer'?28/21:kind==='jaguar'?28/25:
    kind==='blackBear'?BEAR_MOTION.cameraScale/BEAR_MOTION.bakeScale:kind==='elephant'?21/17.5:1;
  return native/wildlifeDensity;
 }
 if(/^zen-(tree|stone|lotus|dock|path)/.test(id))return 1/1.5;
 if(/^zen-(pagoda|bell)-/.test(id))return .5;
 if(/^zen-(monk|duck|koi|pelican)-/.test(id))return 1/1.25;
 if(/^volcano-[0-3]$/.test(id))return VOLCANO_ART_SCALE/VOLCANO_TEXEL_SCALE;
 if(kind==='ship')return 24/22.5;
 if(id==='stream-shade'||id==='stream-light')return 1/1.5;
 if(kind==='accent')return 1/1.5;
 if(kind==='tree'||kind==='plant')return 8/5;
 if(kind==='patch')return patchLogicalScale(id);
 if(/^ground-\d/.test(id))return 192/108;
 return id==='shadow'?.5:1;
}
for(const [id,s] of Object.entries(manifest.sprites)){
 const scale=logicalScale(id);
 if(scale!==1){s.width*=scale;s.height*=scale;s.anchor=[s.anchor[0]*scale,s.anchor[1]*scale];}
 if(/^ground-\d/.test(id))s.height=116;
}
// The broad, soft legacy-island shadow needs fewer texels, with the same logical bounds.
const islandShadow=manifest.sprites['island-shadow']!;islandShadow.width*=2;islandShadow.height*=2;islandShadow.anchor=[islandShadow.anchor[0]*2,islandShadow.anchor[1]*2];
// Preserve world-space source sizing while economizing texels, not animation cadence.
for(const id of [...formIDs,...Array.from({length:8},(_,i)=>`tree-${i>>1}-form-${i%2+1}`)]){
 const sprite=manifest.sprites[id]!,factor=formIDs.includes(id)?1.3:116/96;
 sprite.width*=factor;sprite.height*=factor;sprite.anchor=[sprite.anchor[0]*factor,sprite.anchor[1]*factor];
}
await mkdir('public/assets', { recursive: true }); await mkdir('assets/models', { recursive: true });
for(const kind of SPACE_KINDS){
 await writeFile(`assets/models/ship-${kind}.obj`,meshToObj(spacecraftMesh(kind,true)).replaceAll('deer',`ship-${kind}`));
 await writeFile(`assets/models/alien-${kind}.obj`,meshToObj(explorerMesh(kind,'rest',0)).replaceAll('deer',`alien-${kind}`));
}
for(const kind of Object.keys(ANIMAL_FORMS))for(const form of animalForms(kind)){
 const mesh=kind==='deer'?deerMesh('look',0,form):['toucan','orangutan','jaguar'].includes(kind)?wildlifeMesh(kind as WildlifeKind,'rest',0,form):ecologyMesh(kind as (typeof ECO_KINDS)[number],'rest',0,form);
 await writeFile(`assets/models/${animalPrefix(kind,form)}.obj`,meshToObj(mesh).replaceAll('deer',animalPrefix(kind,form)));
}
const model=meshToObj(deerMesh('look',0));
await writeFile('assets/models/deer.obj', model);
await sharp(image.data, { raw: { width: image.width, height: image.height, channels: 4 } }).png().toFile('public/assets/jungle.png');
inputs.length=0;
const json = JSON.stringify(manifest) + '\n';
await writeFile('public/assets/jungle.json', json);
const manifestArchive=gzipSync(json,{level:6});
await writeFile('assets/jungle-manifest.json.gz',manifestArchive);
const png = await readFile('public/assets/jungle.png');
const models:Record<string,string>={};for(const kind of [...animalModels,...visitorModels])models[kind]=sha(await readFile(`assets/models/${kind}.obj`));
await writeFile('assets/derived.json', JSON.stringify({ pipeline: 8, manifestArchive:sha(manifestArchive), fingerprint, sources, atlas: sha(png), manifest: sha(json), model: sha(model), models,
  stats: { ...manifest.stats, budgetBytes: ATLAS_BUDGET_BYTES, pngBytes: png.length, width: image.width, height: image.height } }, null, 2) + '\n');
console.log(`Baked ${manifest.stats.frames} frames (${manifest.stats.uniqueFrames} unique) → ${image.width} × ${image.height}; ${(image.data.length / 1048576).toFixed(2)} MiB RGBA, ${(png.length / 1024).toFixed(0)} KiB PNG; ${((performance.now() - started) / 1000).toFixed(2)}s.`);
