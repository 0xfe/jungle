/** Three-dimensional folded and extended wing rigs, from canopy birds to pond residents. */
import { plantedStep } from '../../../scripts/art/gait';
import { feedingBlend, smooth } from '../../../scripts/art/pose-tools';
import type { Point } from '../../iso/three/geometry';
import { TAU } from '../animation';
import { liveWingPose, type Airspeed } from './wildlife-flight';
import { INK, IVORY, SIDES, between, glance, offset, type Rig } from './wildlife-rig';

/** Palette order is body, crown, throat, covert, primary and bill. */
const plumage = {
  toucan:     [0x192e38,0x1d2b37,0xffdb66,0x18303c,0x45616b,0xffb02c],
  macaw:      [0xd5352e,0xe54730,0xe33020,0xeab427,0x155fa5,0xffe0ae],
  parakeet:   [0x5cab41,0x80d54e,0xd8eb64,0x338f52,0x1a615d,0xe99746],
  kingfisher: [0x118ca5,0x05658c,0xe78533,0x158fa6,0x134260,0x303844],
  seagull:    [0xf1efde,0xfffae3,0xfffae8,0xafc2cf,0x344050,0xfab940],
  hawk:       [0x855034,0x633d2d,0xe0bf87,0x764a31,0x3c2b27,0xe6ad47],
  vulture:    [0x403434,0xbe6256,0xe8dfc5,0x5d4c41,0x302a2c,0xb4a086],
  duck:       [0x88765b,0x156751,0x923d24,0x6f6257,0x2a4399,0xffb235],
  pelican:    [0xfaf4de,0xfff5da,0xf8edcf,0xdacfc5,0x36363d,0xf2a33f],
} as const;
export type Bird = keyof typeof plumage;

/** Elbow and wrist fold beside the ribs. Primaries follow the delayed tip flex. */
function wing(r:Rig, side:number, pose:ReturnType<typeof liveWingPose>, z:number,
  span:number, broad:boolean, covert:number, primary:number):void {
  const {open,stroke,flex,recovery,bank,brake,trim} = pose;
  // Rotate the arm and forearm independently. The inner wing shortens in turns
  // and the wrist sweeps aft on recovery instead of stretching along world Z.
  const armAngle=.91*stroke+trim+side*bank;
  const wristAngle=armAngle+.52*flex+.18*recovery;
  const reach=open*(1-.22*recovery-.16*Math.max(0,-side*bank));
  const root:Point = [.095,side*.105,z+side*.105*Math.sin(bank)];
  const elbow=offset(root,-.205+.093*reach,side*(.059+span*.235*reach*Math.cos(armAngle)),
    span*.235*reach*Math.sin(armAngle));
  const wrist=offset(elbow,-.11+.182*reach-.069*recovery,
    side*(span*.345*reach*Math.cos(wristAngle)-.004),span*.345*reach*Math.sin(wristAngle)-.081*(1-open));
  const chord = broad ? .42 : .31;
  const width = broad ? .142 : .094;
  r.span(root,elbow,width,covert,.078);
  r.span(elbow,wrist,width,covert,.066);
  const folded=smooth(1-open);
  if (folded > .01) r.oval([-.079,side*.142,z-.035],[.238,.067*folded,.146*folded],covert,.14);
  const count = r.close ? 9 : r.detail || open > .4 ? 6 : 3;
  for (let i=0;i<count;i++) {
    const f=i/(count-1);
    const start=between(elbow,wrist,f);
    const splay=f*open*span*(.32+.086*brake);
    const curl=wristAngle+flex*(.45+.6*f)+.07*open*Math.sin(r.clock*7.3-3*f);
    const tip=offset(start,-chord*(.65+.19*f+.21*open*Math.sin(f*Math.PI)+.16*recovery),
      side*(splay*Math.cos(curl)+.036),splay*Math.sin(curl)-.049-.06*f*(1-open)+.11*brake);
    const feather = i>=count*.45 ? primary : covert;
    const radius = (.048+span*.038)*(1-.3*f)*Math.max(1,6/count);
    const twist=-side*(.75*wristAngle+.46*recovery*f);
    r.span(start,tip,radius,feather,.022+.014*(1-open),twist);
    if (r.close) r.span(start,between(start,tip,.61),radius*.86,covert,.033,twist);
  }
}

/** Feet retract on launch and close around either side of the branch on contact. */
function legs(r:Rig, side:number, tuck:number, z:number, pond:boolean):void {
  const t = r.phase + (side>0?.5:0);
  const step = r.state === 'walk';
  const stride=step?plantedStep(t,.68,pond?.628:.35,.083):undefined;
  const x=stride?.fore??-.133*tuck;
  const foot:Point = [x, side*.075, .034 + tuck*.162 + (stride?stride.lift+r.ground(x,side*.075):0)];
  const feet = pond || step ? 0xdb7d22 : 0x596674;
  r.rod([-.04,side*.064,z-.13],foot,.019,feet);
  if (pond || step) r.oval(offset(foot,.04,0,-.012),[.105,.054,.019],feet);
  else if (r.detail && tuck < .9) {
    for (const d of SIDES) for (const toe of SIDES) {
      const bend=offset(foot, d*.06*(1-.6*tuck), toe*.024, -.014);
      r.rod(foot,bend,.012,feet);
      r.rod(bend,offset(bend,-d*.016,0,-.038),.01,INK,.25);
    }
  }
}

/** Each species carries its own bill silhouette, throat patch and feather colors. */
export function drawBird(r:Rig, kind:Bird, wet=false, velocity?:Airspeed):void {
  let [body,crown,throat,covert,primary,bill]:[number,number,number,number,number,number] = [...plumage[kind]];
  const toucan=kind==='toucan', macaw=kind==='macaw', pelican=kind==='pelican';
  const pond=kind==='duck'||pelican, raptor=kind==='hawk'||kind==='vulture';
  if (r.form===1 && macaw) { body=0x1789ab; crown=0x208b82; throat=0xffcf42; covert=0x218ec0; }
  if (kind==='duck' && r.form===1) { crown=0x8c6747; body=0xbb986a; throat=0xffdb9a; }
  if (kind==='parakeet' && r.form===1) { body=0x27a69b; crown=0xeddf56; }
  if (macaw && r.form===2) { body=0xaf303b; crown=0xed3f27; covert=0x328e4a; }
  if (kind==='duck' && r.form===2) { crown=0x5c4742; body=0xeee5c8; throat=0xc39c69; }
  if (kind==='pelican' && r.form===1) { crown=0xecca8b; body=0xe8d9c4; covert=0xafa59a; }
  if (kind==='pelican' && r.form===2) { crown=0xd5b5a1; body=0xb89d8b; covert=0x88786d; }
  if (kind==='kingfisher' && r.form===1) { body=0x207196; crown=0x224b79; throat=0xffb65b; }
  if (kind==='seagull' && r.form===1) { crown=0x513d32; covert=0xb4b7b6; bill=0xe58041; }
  if (kind==='hawk' && r.form===1) { crown=0xc8824f; throat=IVORY; body=0xa36338; }
  if (kind==='vulture' && r.form===1) { crown=0x6b5250; covert=0x70574c; throat=0xb69568; }
  if (kind==='parakeet' && r.form===2) { body=0xdfdd4f; crown=0xf5e17d; covert=0x77bd51; }
  if (kind==='kingfisher' && r.form===2) { body=0x347f82; crown=0x188b9e; throat=0xfed49c; }
  if (kind==='seagull' && r.form===2) { body=0xcdba93; crown=0xe2ccab; covert=0x927966; }
  if (toucan) bill=[0xfbb425,0xf18325,0xd7dd46][r.form]!;
  const pose = liveWingPose(kind,r.state,r.phase,r.clock,velocity);
  const arc = Math.sin(Math.PI*r.phase)**2;
  const dive = r.state==='dive'?arc*smooth((.57-r.phase)/.17):0;
  const preen = r.state==='preen'||r.state==='groom'?arc:0;
  const dip = r.state==='dip'||r.state==='feed'?arc:feedingBlend(r.state,r.phase);
  const nod = r.state==='forage'?.064*Math.sin(TAU*r.phase):0;
  const look = glance(r.clock*1.64)*(1-pose.open)*(1-preen)*(1-dip);
  const wave = pond && wet ? .018*Math.sin(r.clock*2.41)+.008*Math.cos(r.clock*3.73):0;
  const z = (wet && pond?.091:.36)+.011*r.breath+pose.heave+wave;
  const head:Point=[
    .21+.19*dip-.36*preen+.14*dive+.017*Math.sin(r.clock)-.046*look*look,
    .135*preen+.016*Math.sin(r.clock*1.71)+.077*look-.065*pose.bank,
    z + (pelican?.449:pond?.291:.241) - (pelican?.54:pond?.42:.48)*dip-.201*preen-.29*dive
      +.18*pose.pitch-.59*pose.heave+nod,
  ];
  const length = pond ? .43 : raptor ? .39 : .293;
  r.oval([0,0,z],[length,pond?.208:.148,.192],body,.17-.48*dive+pose.pitch,0,pose.bank);
  r.span([.115,0,z-.023],head,pelican?.106:.117,throat);
  const pitch = .035-.73*dip-.95*dive-.45*preen+.22*pose.pitch+nod;
  const yaw=.71*look+2.47*preen;
  r.oval(head,[.152,.129,.151],crown,0,yaw);
  const beak=(x:number, dz:number):Point=>{
    const forward=x*Math.cos(pitch)-dz*Math.sin(pitch);
    return offset(head,forward*Math.cos(yaw),forward*Math.sin(yaw),x*Math.sin(pitch)+dz*Math.cos(pitch));
  };
  if (toucan) {
    const reach = r.form===2?.49:.546;
    r.oval(beak(reach*.56,.034),[reach*.473,.096,.109],bill,pitch,yaw,0,'solid');
    r.oval(beak(reach*.57,.072),[reach*.378,.087,.084],0xffcf39,pitch,yaw,0,'solid');
    r.oval(beak(reach*.918,.018),[.081,.061,.076],INK,pitch-.4,yaw,0,'solid');
    r.span(beak(.111,-.047),beak(reach*.963,-.032),.075,0xd56524,.024);
    r.oval([-.19,0,z-.13],[.103,.075,.058],0xec4934);
  } else if (kind==='kingfisher') {
    r.rod(beak(.09,0),beak(.528,-.027),.05,bill,0);
    r.rod(beak(.093,-.019),beak(.441,-.053),.025,0xe47c31,0);
  } else if (pelican) {
    r.oval(beak(.36,0),[.332,.079,.044],bill,pitch,yaw,0,'solid');
    r.oval(beak(.314,-.076),[.273,.098,.084+.082*dip],0xe8863f,pitch+.12,yaw,0,'solid');
  } else if (pond||kind==='seagull') {
    r.oval(beak(.188,-.024),[.144,pond?.093:.046,.041],bill,pitch,yaw,0,'solid');
  } else {
    r.oval(beak(.143,.012),[.095,.082,.095],bill,pitch,yaw,0,'solid');
    r.rod(beak(.201,-.002),beak(.213,-.119),.04,INK,.25);
  }
  const span = raptor?1.14:kind==='seagull'?.92:macaw?.821:.645;
  for (const side of SIDES) {
    const eye=offset(head,.043*Math.cos(yaw)-side*.116*Math.sin(yaw),side*.116*Math.cos(yaw)+.043*Math.sin(yaw),.04);
    r.eye(eye,side,.026,toucan?0x39aca6:macaw?IVORY:0xedaf3f,yaw);
    wing(r,side,pose,z+.061,span,raptor||pond,covert,primary);
    if (!wet || !pond) legs(r,side,pose.tuck,z,pond);
    const tail = macaw?.91:kind==='parakeet'?.748:pond?.54:.583;
    const spread=.061+.073*pose.open+.083*pose.brake;
    const tip:Point=[-tail,side*spread+.24*pose.bank,
      z+(pond?.07:-.116)-.069*pose.stroke-.24*pose.pitch+.32*side*pose.bank*spread+.019*r.breath];
    r.span([-.18,side*.04,z],tip,raptor?.119:.063,macaw?primary:body,.033);
  }
  if (kind==='duck') r.oval(offset(head,-.029,0,-.106),[.11,.106,.037],IVORY);
}
