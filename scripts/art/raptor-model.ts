/** Folding wings, steering tail and ground poses for the raptors. */
import { birdPose,birdWing,smooth,transformMesh } from './pose-tools';
import {bone,ellipsoid,type Mesh,type RGB,type V3} from '../../src/iso/bake/mesh';
const TAU=Math.PI*2;
/** Large articulated wings, distinct pointed hawk / broad fingered vulture silhouettes. */
export function raptorMesh(kind:'hawk'|'vulture',clip:string,p:number,form=0):Mesh {
 const m:Mesh=[],vulture=kind==='vulture',ground=clip==='forage'||clip==='rest'?1:clip==='takeoff'?smooth(1-p):clip==='land'?smooth(p):0,dive=clip==='dive';
 const brown:RGB=vulture?(form?[101,88,69]:[68,61,48]):form?[153,124,85]:[131,85,47],dark:RGB=[39,38,33],cream:RGB=[220,207,164];
 const pose=birdPose(clip,p);
 const bodyZ=.34+ground*.12-pose.stroke*.018;
 ellipsoid(m,[0,0,bodyZ],[.42,.21,.25],brown,undefined,n=>n[2]<0?cream:brown);
 const peck=clip==='forage'?(1-Math.cos(p*TAU))*.5:0;
 const head:V3=[.38+peck*.13,0,(vulture?.65:.53)-peck*.48];
 bone(m,[.20,0,.49],head,vulture?.055:.12,vulture?[155,120,103]:brown);
 if(vulture)ellipsoid(m,[.22,0,.51],[.14,.16,.10],cream);
 ellipsoid(m,head,[vulture?.11:.15,.10,.13],vulture?[151,118,103]:brown);
 bone(m,[head[0]+.1,0,head[2]],[head[0]+.23,0,head[2]-.04],.037,[204,170,76]);
 bone(m,[head[0]+.22,0,head[2]-.02],[head[0]+.22,0,head[2]-.09],.018,dark);
 for(const side of [-1,1]){
  ellipsoid(m,[head[0]+.05,side*.094,head[2]+.03],[.02,.012,.022],dark);
  birdWing(m,side,pose,(vulture?1.08:.98)+form*.035,bodyZ+.07,brown,dark,true);
  const foot:V3=[.10-.20*pose.tuck,side*.10,.024+.156*pose.tuck];
  bone(m,[-.06,side*.10,.25],foot,.025,[168,139,64]);
  for(const toe of [-1,0,1])bone(m,foot,[foot[0]+.08,foot[1]+toe*.03,foot[2]-.01],.012,dark);
 }
 for(let i=-2;i<=2;i++)bone(m,[-.28,i*.03,.29],[-.70,i*(.042+.023*pose.open),.20-pose.stroke*.055],.038,i%2?cream:brown);
 if(dive){const pitch=-Math.sin(p*TAU)*.65,c=Math.cos(pitch),s=Math.sin(pitch);transformMesh(m,([x,y,z])=>[x*c-(z-.3)*s,y,.3+x*s+(z-.3)*c],([x,y,z])=>[x*c-z*s,y,x*s+z*c]);}
 return m;
}
/** A small weathered rib cage and hide; static authored scenery, never a kill effect. */
export function scavengingRemains():Mesh {
 const m:Mesh=[],boneColor:RGB=[204,194,156];
 ellipsoid(m,[0,0,.025],[.31,.17,.025],[106,87,60]);
 bone(m,[-.28,0,.08],[.27,0,.08],.025,boneColor);
 for(let i=0;i<5;i++)for(const side of [-1,1]){
  const x=-.18+i*.08;bone(m,[x,0,.1],[x,side*.12,.17],.018,boneColor);bone(m,[x,side*.12,.17],[x+.03,side*.16,.04],.018,boneColor);
 }
 ellipsoid(m,[.32,0,.075],[.08,.065,.05],boneColor);return m;
}
