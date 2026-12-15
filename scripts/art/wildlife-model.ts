/** Toucans, orangutans and jaguars with articulated limbs and secondary motion. */
import { plantedStep } from './gait';
import { quietAction,type QuietAction } from '../../src/jungle/animal-actions';
import { activityPose } from './animal-activities';
import { birdPose, birdWing, perchFoot, transformMesh } from './pose-tools';
import { smooth } from './pose-tools';
import { restingPose } from './repose';
import { add, bone, ellipsoid, type Mesh, type RGB, type V3 } from '../../src/iso/bake/mesh';
import type { WildlifeKind } from '../../src/jungle/agents/wildlife';
export type WildlifeClip = 'rest' | 'travel' | 'chase' | 'climb' | 'lieDown' | 'lying' | 'shift' | 'takeoff' | 'land' | 'stalk' | 'crouch' | 'uncrouch' | QuietAction;
export const WILDLIFE_CLIPS = { rest: 8, travel: 24, chase: 32, climb: 24,lieDown:8,lying:8,shift:8,takeoff:16,land:16,feed:24,groom:24,preen:24,play:24,sniff:24,investigate:24,yawn:24,bask:24,alert:24,stalk:24,crouch:16,uncrouch:16 } as const;
const TAU=Math.PI*2;
const dark:RGB=[42,36,26],cream:RGB=[244,219,159];
/** Species-specific anatomy and stance, all oriented +X like the deer rig. */
export function wildlifeMesh(kind:WildlifeKind,clip:WildlifeClip,p:number,form=0):Mesh {
 if(quietAction(clip))return activityPose(wildlifeMesh(kind,'rest',0,form),kind,clip,p);
 if(clip==='crouch'||clip==='uncrouch'||clip==='stalk'){const mesh=wildlifeMesh(kind,clip==='stalk'?'travel':'rest',clip==='stalk'?p:0,form),amount=clip==='stalk'?1:smooth(clip==='crouch'?p:1-p);transformMesh(mesh,([x,y,z])=>[x,y,z-.13*amount*smooth((z-.06)/.45)]);return mesh;}
 const m:Mesh=[]; const moving=clip==='travel'||clip==='chase', running=clip==='chase';
 if(kind==='toucan') {
  const pose=birdPose(clip,p);
  const body:RGB=[31,45,44], gold:RGB=form===1?[215,129,48]:form===2?[194,193,72]:[246,184,40], bob=moving?Math.sin(p*TAU)*.015:Math.sin(p*TAU)*.005;
  ellipsoid(m,[0,0,.37+bob],[.29,.15,.21],body);
  ellipsoid(m,[.2,0,.62+bob],[.15,.125,.16],body);
  ellipsoid(m,[.27,0,.5+bob],[.08,.113,.14],[248,222,120]);
  ellipsoid(m,[.48,0,.66+bob],[form===1?.30:form===2?.24:.27,.089,.11],gold,undefined,n=>n[0]>.68?dark:n[2]>.4?[255,204,57]:[218,116,38]);
  bone(m,[.26,0,.585+bob],[.7,0,.625+bob],.011,dark);
  for(const side of [-1,1]) {
   ellipsoid(m,[.235,side*.12,.66+bob],[.047,.012,.047],[73,165,160]);ellipsoid(m,[.245,side*.133,.662+bob],[.021,.012,.025],dark);
   birdWing(m,side,pose,.57,.44+bob,body,cream);
   perchFoot(m,side,pose.tuck,[75,105,109]);
  }
  bone(m,[-.19,0,.34],[-.55,0,.18-pose.stroke*.056],.065,body);ellipsoid(m,[-.19,0,.22],[.08,.07,.06],[198,55,39]);return m;
 }
 if(kind==='orangutan') {
  const fur:RGB=form===1?[133,66,31]:form===2?[192,97,40]:[170,76,28],light:RGB=form===1?[174,91,40]:[214,112,40];const climb=clip==='climb';
  const bob=moving?Math.sin(p*TAU*2)*.018:Math.sin(p*TAU)*.018;
  ellipsoid(m,[-.08,0,.58+bob],[.29,form===1?.31:form===2?.23:.27,.38],fur,undefined,n=>n[2]>.5?light:fur);
  ellipsoid(m,[.12,0,.99+bob],[form===2?.235:.21,.2,form===2?.245:.23],fur);
  ellipsoid(m,[.29,0,1+bob],[.06,.157,.16],[81,60,43]);
  ellipsoid(m,[.35,0,.94+bob],[.035,.08,.055],[132,91,64]);
  for(const side of [-1,1]) {
   if(form===1)ellipsoid(m,[.22,side*.20,1+bob],[.12,.065,.17],[89,63,46]);
   ellipsoid(m,[.34,side*.071,1.035+bob],[.026,.028,.018],dark);
   const phase=(p+(side===1?.5:0))%1, swing=moving?Math.sin(phase*TAU)*.23:climb?Math.sin(phase*TAU)*.1:Math.sin(phase*TAU)*.045;
   const front=plantedStep(p+(side===1?.75:.25),.72,.16*96/(28*Math.SQRT1_2)*.72,.07),rear=plantedStep(p+(side===1?.5:0),.72,.16*96/(28*Math.SQRT1_2)*.72,.07);
   const shoulder:V3=[.035,side*.23,.8+bob],hand:V3=[.32+(moving?front.fore:swing),side*.3,.07+(climb?.9+Math.sin(phase*TAU)*.14:moving?front.lift:0)],elbow:V3=[.12+(moving?front.fore:swing)*.5,side*.32,.43+(climb?.35+Math.sin(phase*TAU)*.08:moving?front.lift*.62:0)];
   bone(m,shoulder,elbow,.085,light);bone(m,elbow,hand,.064,fur);ellipsoid(m,hand,[.065,.07,.053],[79,53,34]);
   const hip:V3=[-.19,side*.18,.42],knee:V3=[-.27+(moving?rear.fore*.5-rear.lift*.58:-swing*.3),side*.23,.22+(moving?rear.lift*.45:0)],foot:V3=[-.19+(moving?rear.fore:-swing),side*.23,.045+(moving?rear.lift:Math.max(0,-swing)*.2)];
   bone(m,hip,knee,.08,fur);bone(m,knee,foot,.06,fur);ellipsoid(m,foot,[.1,.057,.037],[78,53,34]);
  }
  for(let i=0;i<8;i++)bone(m,[-.2+i*.047,-.25,.64],[-.2+i*.047,-.28,.4],[.012,.02,.016][i%3]!,light);
  return m;
 }
 const repose=restingPose(clip,p);
 const fur:RGB=form===1?[185,139,73]:form===2?[222,169,88]:[207,151,61],bob=-.33*repose.amount+(running?Math.sin(p*TAU)*.055:moving?Math.sin(p*TAU*2)*.012:Math.sin(p*TAU)*.006);
 ellipsoid(m,[0,0,.62+bob],[.61,form===1?.265:form===2?.225:.24,.25],fur,undefined,n=>n[2]<-.4?cream:fur,18,10);
 ellipsoid(m,[.44,0,.68+bob],[.25,.23,.27],fur);
 const headStart=m.length;
 ellipsoid(m,[.65,0,.75+bob],[.25,.2,.21],fur);
 ellipsoid(m,[.83,0,.67+bob],[.14,.155,.095],cream);ellipsoid(m,[.94,0,.71+bob],[.043,.057,.031],dark);
 for(const side of [-1,1]) {
  ellipsoid(m,[.66,side*.179,.8+bob],[.055,.015,.026],[236,218,95]);ellipsoid(m,[.68,side*.192,.8+bob],[.022,.013,.025],dark);
  ellipsoid(m,[.52,side*.16,.94+bob],[.065,.045,.077],dark);ellipsoid(m,[.536,side*.17,.955+bob],[.036,.018,.035],fur);
 }
 const headEnd=m.length;
 for(const side of [-1,1]) {
  // Rosettes, not deer spots: dark ring around a tawny center, attached to the flank.
  for(let row=0;row<2;row++)for(let j=0;j<6;j++){
   const x=-.48+j*.17+row*.04+Math.sin(j+form)*form*.014,z=.62+bob+row*.115,yy=side*.24*Math.sqrt(Math.max(.12,1-(x/.62)**2-((z-.62-bob)/.27)**2));
   ellipsoid(m,[x,yy,z],[.048+form*.006,.013,.043+(form===2?.012:0)],dark,undefined,undefined,6,4);ellipsoid(m,[x,yy+side*.009,z],[.025,.01,.022],fur,undefined,undefined,6,4);
  }
 }
 for(let i=0;i<4;i++) {
  const front=i%2===1,side=i<2?-1:1,phase=(p+(running?[0,.45,.08,.53]:[0,.25,.5,.75])[i]!)%1;
  const {fore,lift}=plantedStep(phase,running?.35:.65,moving?(running?.75:.52):0,moving?(running?.19:.07):0);
  const x=front?.4:-.42;
  const hip:V3=[x,side*.17,.62+bob],knee:V3=[x+fore*.42+(front?.04+lift*.54:-.1-lift*.44),side*.18,.3+lift*.4];
  const foot:V3=[x+fore,side*.2,.045+lift];
  const mix=(a:V3,b:V3):V3=>a.map((v,i)=>v+(b[i]!-v)*repose.amount) as unknown as V3;
  const restingKnee=mix(knee,[front?.48:-.53,side*.23,.085]),restingFoot=mix(foot,[front?.79+repose.shift*.13:-.20,side*.24,.04]);
  bone(m,hip,restingKnee,.076,fur);bone(m,restingKnee,restingFoot,.046,fur);ellipsoid(m,restingFoot,[.082,.06,.045],fur);
 }
 let from:V3=[-.55,0,.67+bob];
 for(let i=0;i<6;i++){const to:V3=[-.65-i*.1,Math.sin(p*TAU-i*.4)*(.037+i*.016),.64+bob-i*.055];bone(m,from,to,.034,i%2?dark:fur);from=to;}
 if(repose.amount){
  // Only articulated head geometry moves; flank markings and planted legs stay put.
  const seen=new Set<Mesh[number]['vertices'][number]>();
  for(const triangle of m.slice(headStart,headEnd))for(const v of triangle.vertices){if(seen.has(v))continue;seen.add(v);v.position=[v.position[0],v.position[1]+repose.head*.25,v.position[2]];}
 }
 return m;
}
