/** Shared biped joints, reaching primates, garden residents and spacecraft explorers. */
import { plantedStep } from '../../../scripts/art/gait';
import type { Point } from '../../iso/three/geometry';
import { TAU } from '../animation';
import { MONKEY_GRIP_Z, type SpaceKind } from '../ecology';
import { INK, IVORY, SIDES, between, offset, type Rig } from './wildlife-rig';

/** The leading hand remains fixed on the same pendulum endpoint as the flight controller. */
export function drawPrimate(r:Rig, ape:boolean, elevated:boolean):void {
  const swing = r.state==='swing', climb = r.state==='climb', walk = r.state==='travel'||r.state==='run';
  const reach = r.state==='groom'||r.state==='feed'||r.state==='play'?Math.sin(r.phase*Math.PI)**2:0;
  const z = (ape?.582:.462) + (swing?-.119:0) + .019*r.breath;
  const fur = (ape?[0x97451e,0xce6728,0xbb592a]:[0x684129,0x975533,0xb68953])[r.form]!;
  const face=ape?0x51322b:0xe4b984;
  const head:Point=[.116,0,z+(ape?.412:.324)];
  r.oval([-.05,0,z],ape?[.302,.272,.389]:[.203,.184,.27],fur,.22);
  r.oval([.043,0,z-.024],[.164,.171,.224],ape?0x89401c:0xdfae78);
  r.oval(head,[.213,.194,.225],fur);
  r.oval(offset(head,.154),[.077,.152,.156],face);
  r.oval(offset(head,.219,0,-.051),[.061,.096,.063],ape?0x916254:0xc99571);
  for (const side of SIDES) {
    r.oval(offset(head,.02,side*.185),[.074,.052,.087],face);
    r.eye(offset(head,.216,side*.066,.043),side,.023,IVORY);
    const phase=r.phase+(side===1?.5:0);
    const step=plantedStep(phase,.68,walk?.556:0,walk?.096:0);
    const x=-.145+step.fore;
    const foot:Point=[x,side*.146,.04+step.lift+(elevated?.045*Math.cos(phase*TAU):r.ground(x,side*.146))];
    const knee:Point=offset(foot,.104,side*.024,.179);
    r.rod([-.143,side*.121,z-.112],knee,.074,fur);
    r.rod(knee,foot,.052,fur);
    r.oval(foot,[.095,.058,.037],face);
    const shoulder:Point=[.014,side*(ape?.228:.161),z+.15];
    const hand:Point = swing ? [0,side*.033,MONKEY_GRIP_Z] :
      climb?[.308,side*.194,.812+.182*Math.sin(phase*TAU)]:
      between([.235-step.fore,side*.239,ape?.078:.291],offset(head,.229,side*.096,-.103),reach);
    const elbow=offset(between(shoulder,hand,.5),-.098,side*.074);
    r.span(shoulder,elbow,ape?.102:.073,fur);
    r.span(elbow,hand,ape?.078:.047,fur);
    r.oval(hand,[.061,.061,.059],face);
    if (ape && r.detail) for(let i=0;i<4;i++) {
      const start=offset(shoulder,-i*.044,side*.041);
      r.rod(start,offset(start,-.052,side*.041,-.276-.03*(i%2)),.04,0xbc612c,.25);
    }
  }
  if (!ape) {
    let previous:Point=[-.136,0,z-.12];
    for (let i=1;i<=9;i++) {
      const t=i/9;
      const p:Point=[-.165-.41*Math.sin(t*2.2),.112*Math.sin(t*3+r.clock*2),z-.164+.627*t*t];
      r.rod(previous,p,.031,fur,1);
      previous=p;
    }
  }
}

/** Sandals follow the actual stairs, with the robe sash crossing over the torso. */
export function drawMonk(r:Rig):void {
  const sit=r.state==='sit', walking=r.state==='walk', water=r.state==='water';
  const robe = [0xcf6321,0xac6735,0x66877d][r.form]!;
  const skin = [0xbe875c,0xd2a277,0xe6b48a][r.form]!;
  const z=(sit?.313:.552)+.008*r.breath;
  r.oval([0,0,z],[.178,.197,sit?.248:.336],robe);
  r.rod([0,0,z+.046],[0,0,sit?.039:.164],.171,robe,1);
  r.rod([.102,-.151,z+.214],[.149,.164,z-.044],.042,0xf9b348);
  r.oval([0,0,z-.091],[.187,.198,.039],0x88422b);
  r.oval([.034,0,z+.397],[.131,.123,.16],skin,-.095);
  r.oval([.151,0,z+.381],[.036,.031,.035],skin);
  for(const side of SIDES) {
    r.rod([.147,side*.036,z+.419],[.128,side*.086,z+.416],.01,INK,1);
    const f=plantedStep(r.phase+(side===1?.5:0),.65,walking?.292:0,walking?.06:0);
    const foot:Point=[sit?.141:f.fore,side*.092,.033+f.lift];
    if (sit) r.oval([.078,side*.16,.123],[.207,.149,.1],robe);
    else r.rod([0,side*.089,z-.224],foot,.056,skin);
    r.oval(foot,[.113,.059,.031],0x603222);
    const hand:Point=[sit||water?.22:-f.fore*.57,side*(sit?.042:.189),z+(water?.043:-.128)];
    r.span([0,side*.144,z+.16],hand,.095,robe);
    r.oval(hand,[.061,.048,.047],skin);
  }
  if(water) for(let i=0;i<5;i++) {
    const u=(r.clock*1.8+i*.2)%1;
    r.oval([.264+.466*u,0,z+.035-.56*u*u],[.032,.032,.045],0x9bcfe1);
  }
}

/** The three visitors share a walk controller, with distinct antennae, eye stalks and suits. */
export function drawExplorer(r:Rig,vessel:SpaceKind):void {
  const skin = vessel==='saucer'?0x83d879:vessel==='lander'?0xff932e:0xba8adb;
  const suit = vessel==='saucer'?0x875ca5:vessel==='lander'?0x2f8db6:0x69d9db;
  const inspect=r.state==='inspect',walk=r.state==='walk',wave=Math.sin(r.phase*TAU);
  const z=.43+(walk?.014*Math.sin(r.phase*2*TAU):inspect?.048*wave:0);
  r.oval([0,0,z],[.171,.145,.243],skin);
  r.oval([0,0,z+.087],[.193,.163,.121],suit);
  const head:Point=[.043,0,z+(vessel==='lander'?.222:.393)];
  if (vessel!=='scout') r.oval(head,[.207,.223,.226],skin);
  else r.rod([0,0,z],head,.095,skin,.75);
  if (vessel==='lander') r.eye(offset(head,.165,0,.02),0,.092,IVORY);
  for (const side of SIDES) {
    if (vessel==='scout') {
      const eye=offset(head,0,side*.17,.258);
      r.rod(head,eye,.042,skin);
      r.oval(eye,[.084,.087,.086],IVORY);
      r.oval(offset(eye,.069),[.029,.048,.05],INK);
    } else if (vessel==='saucer') {
      r.oval(offset(head,.147,side*.107,.011),[.073,.077,.088],INK);
      r.oval(offset(head,.211,side*.112,.043),[.019,.022,.031],IVORY);
    } else {
      const tip=offset(head,-.047,side*.188,.347);
      r.rod(offset(head,0,side*.092,.121),tip,.024,skin);
      r.oval(tip,[.052,.052,.052],0xf8dd4a);
    }
    const step=plantedStep(r.phase+(side===1?.5:0),.6,walk?.28:0,walk?.08:0);
    const foot:Point=[step.fore+.032,side*.105,.035+step.lift+r.ground(step.fore+.032,side*.105)];
    const knee:Point=[step.fore*.41+.028,side*.098,.184+step.lift*.46];
    r.rod([0,side*.091,z-.13],knee,.043,skin);
    r.rod(knee,foot,.035,skin);
    r.oval(foot,[.087,.057,.033],skin);
    const hand:Point=[inspect?.157+wave*.07:-step.fore*.67,side*.216,z+(inspect?.131+side*wave*.124:-.083)];
    r.rod([0,side*.119,z+.128],hand,.035,skin);
    r.oval(hand,[.052,.045,.044],skin);
    if (side===-1) {
      r.oval(offset(hand,.038,0,.047),[.083,.062,.033],INK);
      r.oval(offset(hand,.038,0,.079),[.052,.043,.013],0x6fefee);
    }
  }
}
