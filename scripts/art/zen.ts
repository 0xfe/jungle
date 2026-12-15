/** Pond, sanctuary and resident artwork for offline atlas generation. */
import { plantedStep } from './gait';
import sharp from 'sharp';
import { ZEN_TEMPLE, ZEN_BELLS } from '../../src/jungle/zen-layout';
import { bakeZenDock } from './zen-dock';
import { ellipsoid, bone, type Mesh, type V3, type RGB } from '../../src/iso/bake/mesh';
import { bakeMesh } from '../../src/iso/bake/rasterize';
import { trimClip, type BakeSprite } from '../../src/iso/bake/atlas';
import { swimWave, transformMesh } from './pose-tools';
import { hash } from '../../src/iso/math';
import { windFrames } from './wind';
import type { ZenKind } from '../../src/jungle/agents/zen';
const tau=Math.PI*2,cream:RGB=[240,216,163],dark:RGB=[39,59,62];
/** Retained reference-inspired architecture; the three forms share exact atlas pixels. */
async function pagodaSprite(): Promise<BakeSprite[]> {
 const png=await sharp('assets/source/zen-pagoda-wide.png').trim().resize((ZEN_TEMPLE.width-16)*2,(ZEN_TEMPLE.height-16)*2,{
  fit:'contain',kernel:'nearest',background:{r:0,g:0,b:0,alpha:0},
 }).extend({top:16,bottom:16,left:16,right:16,background:{r:0,g:0,b:0,alpha:0}})
  .png({palette:true,colours:128,dither:0}).toBuffer();
 const {data,info}=await sharp(png).ensureAlpha().raw().toBuffer({resolveWithObject:true});
 for(let i=3;i<data.length;i+=4){if(data[i]!<128)data.fill(0,i-3,i+1);else data[i]=255;}
 // Lift only the free-hanging ornaments out of the painting. Their roof hooks stay fixed.
 const bells:BakeSprite[]=[];
 // The walkable doorway and bell hooks are registered in logical pixels.
 const anchor:[number,number]=[ZEN_TEMPLE.anchor[0]*2,ZEN_TEMPLE.anchor[1]*2];
 for(const [index,hook] of ZEN_BELLS.entries()){
  const rect={x:hook.x*2,y:hook.y*2,width:hook.width*2,height:hook.height*2};
  const margin=4,width=rect.width+margin*2,height=rect.height+margin*2;
  const source=new Uint8Array(rect.width*rect.height*4);
  for(let y=0;y<rect.height;y++)for(let x=0;x<rect.width;x++){
   const at=((rect.y+y)*info.width+rect.x+x)*4;
   source.set(data.subarray(at,at+4),(y*rect.width+x)*4);data.fill(0,at,at+4);
  }
  const frames=Array.from({length:32},(_,frame)=>{
   const pixels=new Uint8Array(width*height*4),angle=Math.sin(frame/32*tau)*.21;
   // Inverse nearest-neighbor sampling avoids holes as the original pixels swing.
   for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const dx=x-margin-(rect.width-1)/2,dy=y-margin;
    const sx=Math.round(Math.cos(angle)*dx+Math.sin(angle)*dy+(rect.width-1)/2),sy=Math.round(-Math.sin(angle)*dx+Math.cos(angle)*dy);
    if(sx>=0&&sx<rect.width&&sy>=0&&sy<rect.height)pixels.set(source.subarray((sy*rect.width+sx)*4,(sy*rect.width+sx+1)*4),(y*width+x)*4);
   }
   return {width,height,data:pixels};
  });
  bells.push({id:`zen-bell-${index}`,anchor:[anchor[0]-rect.x+margin,anchor[1]-rect.y+margin],frames});
 }
 return [{id:'zen-pagoda-0',anchor,frames:[{width:info.width,height:info.height,data}]},...bells];
}
/** Separate +X rigs: robes and sandals, koi fins, duck paddles and pelican throat pouch. */
export function zenMesh(kind:ZenKind,action:string,phase:number,variant=0):Mesh{
 const m:Mesh=[],wave=Math.sin(phase*tau),skin:RGB=[196+variant*12,148+variant*10,108+variant*8];
 if(kind==='monk'){
  const robe:RGB=([[211,135,63],[165,112,77],[123,144,135]] as RGB[])[variant]!,sit=action==='sit',walk=action==='walk',water=action==='water';
  const z=sit?.32:.55,bob=walk?Math.sin(phase*tau*2)*.01:Math.sin(phase*tau)*.008;
  ellipsoid(m,[0,0,z+bob],[.17,.19,sit?.21:.35],robe);
  ellipsoid(m,[.025,0,z+.4+bob],[.135,.12,.16],skin);
  // Asymmetric robe folds and a wrapped sash stay attached to the breathing torso.
  for(let fold=0;fold<4;fold++)bone(m,[.12,-.12+fold*.075,z+.22],[.14,-.15+fold*.085,z-.24],.018,[157,90,43]);
  bone(m,[.1,-.18,z+.24],[.15,.17,z-.06],.045,[237,177,95]);
  bone(m,[.15,-.15,z-.03],[.17,.15,z-.03],.026,[113,72,40]);
  ellipsoid(m,[.145,0,z+.41+bob],[.05,.04,.048],skin);
  for(const side of [-1,1]){
   ellipsoid(m,[.052,side*.115,z+.405+bob],[.027,.032,.046],skin);
   ellipsoid(m,[.129,side*.062,z+.445+bob],[.014,.019,.011],[47,40,34]);
  }
  bone(m,[.14,-.035,z+.36+bob],[.14,.035,z+.36+bob],.01,[116,68,47]);
  for(let bead=0;bead<9;bead++){const a=bead*Math.PI/8;ellipsoid(m,[.16+Math.sin(a)*.02,Math.cos(a)*.13,z+.15-Math.sin(a)*.14],[.016,.016,.018],[70,47,29]);}
  for(const side of [-1,1]){
   const {fore:step,lift}=plantedStep(phase+(side===1?.5:0),.6,walk?.27:0,walk?.06:0);
   if(sit)ellipsoid(m,[.07,side*.18,.14],[.24,.15,.09],robe);
   else{
    const knee:V3=[step*.52+.03+lift,side*.1,.18+lift*.43];
    bone(m,[0,side*.1,.3],knee,.062,robe);
    bone(m,knee,[step,side*.1,.04+lift],.05,robe);
    ellipsoid(m,[step+.025,side*.1,.03+lift],[.095,.064,.03],dark);
   }
   const hand:V3=[water?.3:sit?.19:-step*.45,side*.17,water?.36+wave*.025:sit?.3:.37];
   bone(m,[0,side*.15,z+.15],hand,.057,robe);ellipsoid(m,hand,[.055,.04,.04],skin);
   ellipsoid(m,[hand[0]-.04,hand[1],hand[2]+.025],[.07,.064,.055],[235,163,75]);
  }
  if(water){bone(m,[.32,-.14,.34],[.36,0,.53],.023,[144,177,154]);bone(m,[.36,0,.53],[.4,.14,.34],.023,[144,177,154]);ellipsoid(m,[.36,0,.31],[.13,.15,.12],[90,148,137]);bone(m,[.4,0,.31],[.65,0,.23+wave*.02],.035,[144,177,154]);}
 }else if(kind==='koi'){
  const orange:RGB=variant===1?[231,187,77]:variant===2?[60,64,58]:[229,112,66];
  ellipsoid(m,[0,0,.08],[.32,.105,.08],[238,229,205],undefined,n=>n[0]<-.2+variant*.12||n[1]>.4-variant*.12?orange:[238,229,205]);
  bone(m,[-.24,0,.08],[-.47,0,.085],.045,orange);
  for(const sign of [-1,1])bone(m,[-.44,0,.08],[-.55,0,.08+sign*.095],.035,orange);
  for(const side of [-1,1])bone(m,[.06,side*.075,.06],[-.08,side*(.19+wave*.018),.035],.027,cream);
  for(const side of [-1,1])ellipsoid(m,[.25,side*.065,.11],[.02,.018,.017],dark);
  swimWave(m,phase,.5,.087);
  if(action==='feed'){const a=Math.sin(phase*Math.PI)**2*.3;transformMesh(m,([x,y,z])=>[x*Math.cos(a)-(z-.08)*Math.sin(a),y,.08+x*Math.sin(a)+(z-.08)*Math.cos(a)]);}
 }else{
  const pelican=kind==='pelican',dip=action==='dip'?Math.sin(phase*Math.PI)**2:0,preen=action==='preen'?Math.sin(phase*Math.PI)**2:0,settle=action==='settle'?Math.sin(phase*Math.PI)**2:0;
  const plumage:RGB=pelican?(variant===1?[185,174,147]:variant===2?[223,224,207]:[239,231,202]):variant===1?[162,124,87]:[213,202,162],head:RGB=pelican?[243,228,186]:variant===1?plumage:[43,118,95];
  ellipsoid(m,[0,0,.2],[pelican?.4:.3,.19,.19],plumage);
  for(const side of [-1,1]){
   const walking=action==='walk',t=phase+(side===1?.5:0);
   const {fore,lift}=plantedStep(t,.64,.18*.64*96/(23*1.15*Math.SQRT1_2),.061);
   const paddle=Math.sin(t*tau);
   const foot:V3=[walking?fore:-.13+paddle*.09,side*.17,walking?.018+lift:.02+.037*Math.cos(t*tau)];
   ellipsoid(m,[-.05,side*(.13+settle*.08),.23+settle*.025+wave*.011],[.27,.075,.11],variant===2?dark:plumage);
   bone(m,[-.04,side*.12,.115],foot,.024,[211,151,63]);
   ellipsoid(m,[foot[0]+.037,foot[1],foot[2]],[.073,.048,.018],[211,151,63],undefined,undefined,7,4);
  }
  const hx=.21+dip*.2-preen*.36,hz=(pelican?.65:.45)-dip*.42;
  bone(m,[.17,0,.28],[hx,0,hz],pelican?.08:.07,head);
  ellipsoid(m,[hx,0,hz],[.115,.11,.12],head);
  bone(m,[hx+.08,0,hz-.01],[hx+(pelican?.48:.23),0,hz-.06-dip*.14],pelican?.044:.05,[225,166,69]);
  if(pelican)ellipsoid(m,[hx+.22,0,hz-.095],[.18,.07,.075+dip*.065],[208,165,102]);
  for(const side of [-1,1])ellipsoid(m,[hx+.057,side*.093,hz+.032],[.02,.02,.02],dark);
  bone(m,[-.2,0,.2],[-.43,0,.28],.075,plumage);
 }return m;
}
export async function bakeZen():Promise<BakeSprite[]>{
 const out:BakeSprite[]=[];
 // Shared earthy grain with a porous edge; world-space stamps supply the winding shape.
 const soil=new Uint8Array(72*24*4);
 for(let y=0;y<24;y++)for(let x=0;x<72;x++){
  const edge=Math.max(0,1-Math.abs((x-35.5)/35.5)),n=hash(x,y,9361);
  const fade=Math.min(1,edge/.38),alpha=Math.round(fade*fade*(3-2*fade)*(n>.92?.72:1)*225);
  if(alpha)soil.set([117+n*32,91+n*29,60+n*22,alpha],(y*72+x)*4);
 }
 out.push({id:'zen-path',anchor:[36,12],trim:false,frames:[{width:72,height:24,data:soil}]});
 out.push(bakeZenDock());
 const [temple,...bells]=await pagodaSprite();
 out.push(...bells);
 for(let form=0;form<3;form++)out.push({...temple!,id:`zen-pagoda-${form}`});
 for(let form=0;form<3;form++){
  const m:Mesh=[];ellipsoid(m,[0,0,.08],[.24+form*.04,.19,.12+form*.03],[123+form*11,129+form*8,113+form*7],undefined,n=>n[2]>.3?[166,173,147]:[97,109,89],7,4);
  out.push({id:`zen-stone-${form}`,anchor:[18,24],frames:[bakeMesh(m,form*.7,{width:36,height:36,anchor:[18,24],scale:37.5})]});
 }
 for(const [i,name] of ['cherry','maple','pine'].entries()){
  const normalized=await sharp(`assets/source/zen-${name}.png`).trim().resize(132,162,{fit:'contain',kernel:'nearest',background:{r:0,g:0,b:0,alpha:0}}).ensureAlpha().raw().toBuffer();
  const frames=windFrames({width:132,height:162,data:normalized},132,162,'tree',0);
  out.push({id:`zen-tree-${i}`,anchor:[66,156],frames});
 }
 for(const kind of ['monk','koi','duck','pelican'] as const)for(const variant of (kind==='monk'?[0]:[0,1,2])){
  const actions=kind==='monk'?['idle','walk','sit','water']:kind==='koi'?['swim','feed']:kind==='duck'?['swim','dip','preen','walk']:['swim','dip','preen','settle'];
  for(const action of actions){const count=kind==='monk'?(action==='walk'?12:action==='idle'?4:8):action==='swim'?16:24;
   // Sample at 5/4 resolution around an integral root. The packed sprite carries the inverse scale.
   const size=kind==='monk'?60:90,anchor:[number,number]=kind==='monk'?[30,46]:[45,69];
   const camera={width:size,height:size,anchor,scale:1.25*(kind==='monk'?29:kind==='pelican'?25:23)};
   const intervals=['dip','preen','feed','settle'].includes(action)?count-1:count;
   for(let d=0;d<8;d++)out.push({
    id:`zen-${kind}${variant?`-form${variant}`:''}-${action}-${d}`,anchor,
    frames:Array.from({length:count},(_,i)=>bakeMesh(zenMesh(kind,action,i/intervals,variant),d*tau/8,camera)),
   });
  }
 }
 // Three lotus colonies with optional folded/open blossoms, gentle pad lift.
 for(let v=0;v<3;v++)out.push({id:`zen-lotus-${v}`,anchor:[30,26],frames:Array.from({length:8},(_,i)=>{
  const m:Mesh=[],p=i/8*tau;
  ellipsoid(m,[0,0,.03],[.4,.3,.016],[57+v*12,137+v*6,91],undefined,n=>n[0]>.5&&n[1]<-.2?[29,98,77]:[69,149,98]);
  if(v!==2)for(let j=0;j<7;j++){const a=j*tau/7,open=.13+.02*Math.sin(p);ellipsoid(m,[Math.cos(a)*open,Math.sin(a)*open,.12],[.09,.07,.09+Math.cos(p)*.01],j%2?[246,176,188]:[250,218,202]);}
  if(v!==2)ellipsoid(m,[0,0,.16],[.065,.065,.04],[241,208,91]);
  return bakeMesh(m,0,{width:60,height:46,anchor:[30,26],scale:40.5});
 })});
 return out.map(trimClip);
}
