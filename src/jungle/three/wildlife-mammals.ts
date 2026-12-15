/** Four-beat and galloping quadrupeds. Anatomical dimensions are in each species' source units. */
import { plantedStep } from '../../../scripts/art/gait';
import { feedingBlend, smooth } from '../../../scripts/art/pose-tools';
import { lerp } from '../../iso/math';
import type { Point } from '../../iso/three/geometry';
import { TAU } from '../animation';
import { bearFoot } from '../bear-motion';
import { elephantTrunk, trunkPoint } from '../elephant-pose';
import { drawCoat } from './wildlife-coats';
import { INK, IVORY, SIDES, between, glance, offset, twitch, type Rig } from './wildlife-rig';

/** Radius along spine, half width, rib depth, spine height, head height/size, lower leg and coat. */
const shapes = {
  jaguar: [.635,.24,.252,.612,.768,.211,.046,0xd89b3c,0xbb823d,0xf6bc59],
  tiger:  [.771,.29,.313,.744,.889,.255,.064,0xeb7729,0xd76224,0xf99738],
  wolf:   [.535,.19,.246,.63,.84,.187,.04,0x8a887e,0x615c54,0xb5ab91],
  hippo:  [.862,.421,.423,.704,.755,.333,.127,0x967970,0x826470,0xa6928b],
  blackBear:[.622,.33,.379,.633,.78,.233,.089,0x34303a,0x684433,0x483731],
  giraffe:[.67,.237,.32,1.184,2.48,.212,.043,0xffc965,0xeeb556,0xffda85],
  elephant:[.937,.44,.574,1.16,1.49,.371,.135,0x8a8a87,0x9b9287,0x999899],
  zebra:  [.697,.23,.31,.91,1.345,.202,.044,0xfff6df,0xf7edd5,0xe6e4da],
  bison:  [.816,.403,.411,.963,.876,.337,.097,0x75452c,0x573327,0x81583f],
  boar:   [.542,.233,.272,.443,.376,.187,.057,0x70432c,0x573d34,0x9b6237],
  beaver: [.424,.207,.206,.278,.352,.151,.048,0x995b33,0x75412c,0xb57641],
  squirrel:[.28,.136,.169,.273,.471,.132,.035,0xb3612c,0x715348,0xc99857],
} as const;
export type Mammal = keyof typeof shapes;

export interface Stance {
  /** Distance in local units per gait cycle, computed using the same stride as the motor. */
  stride:number;
  rest:number;
  upright:number;
  crouch:number;
  airborne:boolean;
  submerged:boolean;
  settle?:{phase:number;running:boolean};
}

/** Place the rib cage over the weight-bearing pair. Galloping swaps the two
 * support pairs for a fore/aft rocking motion. Never shift the paw itself. */
export function loadTransfer(kind:Mammal,state:string,phase:number,moving:boolean) {
  const run=state==='run'||state==='chase';
  const heavy=kind==='elephant'||kind==='bison'||kind==='hippo';
  const cat=kind==='jaguar'||kind==='tiger';
  const effort=!moving?0:state==='stalk'?.41:heavy?.74:1;
  const beat=TAU*phase;
  const sway=effort*(run?.011:heavy?.058:.027)*Math.sin(beat-.94);
  const pitch=effort*(run?.106:.034)*Math.cos(beat-.68);
  const lift=effort*(run?.055*Math.sin(beat-.52):.019*Math.cos(2*beat));
  const shoulder=effort*(cat?.067:.04)*Math.sin(beat-.23);
  return {sway,pitch,lift,shoulder};
}

/** Tuck the hind hock back, fold the front carpus forward and fit both to the contact height. */
function legs(r:Rig, kind:Mammal, s:Stance, coat:number, z:number, movement:ReturnType<typeof loadTransfer>):void {
  const [length,width,,hipHeight,,,leg] = shapes[kind];
  const run = r.state==='run'||r.state==='chase';
  const stance = run?(kind==='giraffe'?.42:.38):.68;
  const elephant = kind==='elephant';
  const climbing=kind==='squirrel'&&(s.airborne||r.state==='climb'||r.state==='descend');
  for (let i=0;i<4;i++) {
    const fore=i%2===1, side=i<2?-1:1;
    const footX=length*(fore?.64:-.677);
    const footY=width*side*.69;
    const phase = r.phase + (run?[0,.46,.08,.54]:[0,.25,.5,.75])[i]!;
    const step = plantedStep(phase,stance,s.stride*stance,s.stride ? hipHeight*(run?.235:.12) : 0);
    if (kind==='blackBear' && (s.stride || s.settle)) {
      const paw = bearFoot(s.settle?.phase??r.phase,i,s.settle?.running??run);
      const weight = s.settle ? 1-smooth(r.phase) : 1;
      step.fore = paw.fore*weight;
      step.lift = paw.lift*weight;
    }
    const x = lerp(footX+step.fore,footX*.45,s.rest);
    const hand = fore && s.upright>0;
    const lift = s.airborne || s.submerged ? 0 : r.ground(x,footY);
    const pawLift=r.state==='play'&&fore?Math.max(0,side*Math.sin(r.phase*TAU*2))**2:0;
    const foot:Point = [x+.118*pawLift,footY,lift+leg+.003+step.lift+.147*pawLift];
    const reach=movement.shoulder*side*(fore?1:-.54);
    const hip:Point = climbing?[footX*.45,footY,z+(fore?.141:-.136)]:
      [footX + reach - (fore?.47:0)*s.upright,footY*.91+movement.sway,
      z+(fore?.425:-.325)*s.upright+footX*movement.pitch+reach*.47];
    const raised = (r.state==='pick'?.48+.16*Math.sin(r.phase*TAU+side):.22)*s.upright;
    let tip:Point = hand ? between(foot,[.42,footY,z+raised],s.upright) : foot;
    if(kind==='beaver' && s.submerged){
      const stroke=TAU*(r.phase+(fore?.3:0));
      tip=[footX-.12+.096*Math.cos(stroke),side*(.164+.048*Math.sin(stroke)),.091+.066*Math.sin(stroke)];
    }
    if(climbing){
      const clamber=plantedStep(phase,.61,r.state==='rest'?0:.26,r.state==='rest'?0:.066);
      const direction=r.state==='climb'?1:-1;
      tip=[.246-clamber.lift,footY,z+(fore?.127:-.207)+direction*clamber.fore];
    }
    const flex = hipHeight*(fore?.076:-.116)+(fore?1:-1)*step.lift*.57;
    const mid=between(hip,tip,.55);
    const knee:Point = [lerp(mid[0]+flex,footX*1.23,s.rest),mid[1],lerp(mid[2]-.095*s.crouch,tip[2]+.05,s.rest)];
    // Round the loin and shoulder into the upper thigh instead of exposing a cut cylinder rim.
    const thick = leg*(elephant?1.28:1.46);
    r.rod(hip,knee,thick,coat,.75);
    r.span(offset(hip,0,0,leg*1.22),knee,thick*1.05,coat);
    if(elephant||kind==='bison'||kind==='hippo'||kind==='blackBear') {
      r.oval(hip,[leg*1.63,leg*1.32,leg*1.98],coat);
      r.span(knee,tip,leg*1.11,coat);
    }
    r.rod(knee,tip,leg,kind==='bison'?0x412b20:coat,1);
    if (r.detail) r.oval(knee,[leg*1.176,leg*1.127,leg*1.19],coat);
    r.oval(offset(tip,leg*.32),[leg*1.55,leg*1.1,leg],elephant?coat:kind==='tiger'||kind==='jaguar'?IVORY:0x3a2a23);
    if (elephant && r.close) for (const toe of [-1,0,1]) {
      r.oval(offset(tip,.215,toe*.069,-.044),[.033,.04,.035],0xd2c29c);
    }
    if (kind==='zebra' && r.detail) for (const f of [.24,.6,.78]) {
      r.oval(between(knee,tip,f),[leg*1.13,leg*1.13,.027],INK);
    }
  }
}

/** Thick tail base, traveling wave and individual tip. */
function tail(r:Rig,kind:Mammal,z:number,coat:number):void {
  const [length] = shapes[kind];
  const flick=twitch(r.clock*.88,-1)-twitch(r.clock*.88,1);
  const tip = Math.sin(r.clock*2.7+.45*r.breath)*.096+.108*flick;
  if (kind==='beaver') {
    const stroke=r.state==='travel'?.055*Math.sin(TAU*r.phase-.89):0;
    r.oval([-.61,tip*.42,z-.13+stroke],[.318,.115,.045],0x422a22,.26-stroke*2,-tip,0,'scale');
  } else if (kind==='squirrel') {
    r.span([-.19,0,z],[-.467,tip,z+.28],.098,coat);
    r.span([-.429,tip,z+.165],[-.316,tip,z+.578],.118,coat);
    r.span([-.32,tip,z+.55],[-.11,tip*.82,z+.493],.095,0xe8b681);
  } else if (kind==='wolf') {
    r.span([-.427,0,z+.126],[-1,tip,z-.29],.095,coat);
    r.span([-.936,tip,z-.255],[-1.09,tip,z-.316],.065,IVORY);
  } else if (kind!=='blackBear' && kind!=='hippo') {
    const cat = kind==='tiger'||kind==='jaguar';
    const n = cat?8:4;
    let last:Point = [-length*.9,0,z+.07];
    for(let i=1;i<=n;i++) {
      const u = i/n;
      const swish=.154*u*Math.sin(r.clock*2-2*u+.48*r.breath)+.187*u*u*flick;
      const pt:Point = [-length*(.93+.284*u)-(cat?.575*u:0),swish,
        z+.07-Math.min(z*.72,.62)*u+(cat?.23*Math.pow(u,4):0)+.065*u*u*Math.abs(flick)];
      r.rod(last,pt,cat?.037:.025,(cat && i%2===0)||i===n?INK:coat,1);
      last=pt;
    }
    if (!cat) r.oval(last,[.044,.046,.097],INK);
  }
}

/** Follow the same Bézier as the elephant controller and emit the water arc at the moving tip. */
export function trunk(r:Rig, coat:number):Point {
  const controls = elephantTrunk(r.state,r.phase%1);
  let last=controls[0]!;
  const segments=r.close?17:10;
  for (let i=1;i<=segments;i++) {
    const t=i/segments;
    const sway=r.state==='travel'?.115*Math.sin(r.phase*TAU-t*1.6):0;
    const tip=offset(trunkPoint(controls,t),0,sway*t,.41*sway*t);
    const radius=lerp(.119,.052,i/segments);
    r.rod(last,tip,radius,coat,1);
    r.oval(tip,[radius,radius,radius],r.close && i%3===0 ? 0x7e7672:coat);
    last=tip;
  }
  return last;
}

/** Rigid head follows the neck. Distinct snouts, ears, horns and jaw controls read at silhouette scale. */
function face(r:Rig, kind:Mammal, h:Point, coat:number, dip:number):void {
  const size = shapes[kind][5];
  const cat=kind==='jaguar'||kind==='tiger';
  const equine=kind==='giraffe'||kind==='zebra';
  const hippo=kind==='hippo';
  const open = r.state==='roar'||r.state==='yawn'?Math.sin(Math.PI*r.phase)**2:0;
  const chew=dip*(.5+.5*Math.sin(r.clock*7.4+.69*r.breath));
  r.oval(h,[size*1.08,size*.899,size],coat);
  for (const side of SIDES) {
    const flick=.075*Math.sin(r.clock*3+side)+.39*twitch(r.clock,side);
    if (kind==='elephant') {
      r.oval(offset(h,-.272,side*.324,.007),[.293,.109,.346],0x7b7775,-.25,-side*(.641+flick));
      r.eye(offset(h,.232,side*.251,.084),side,.024,0xc3a798);
      if (r.form!==2) {
        const root=offset(h,.239,side*.182,-.204), tip=offset(root,.26,side*.022,-.096);
        r.rod(root,tip,.043,IVORY);
        r.rod(tip,offset(tip,.15,0,.072),.033,IVORY,.25);
      }
      continue;
    }
    const eye=offset(h,size*.53,size*side*.733,size*(hippo?.56:.206));
    if (hippo) r.oval(eye,[.072,.078,.069],coat);
    r.eye(hippo?offset(eye,.031,side*.046,.013):eye,side,size*.132,cat?0xecc26b:IVORY);
    const ear = offset(h,-size*.42,side*size*.63,size*.676);
    if (equine||kind==='wolf'||kind==='boar') {
      const top = offset(ear,-size*.42,side*size*(.424+flick),size*.84);
      r.rod(ear,top,size*.38,coat,0);
      if (r.detail) r.span(offset(ear,size*.152),top,size*.12,0xad7559);
    } else {
      r.oval(ear,[size*.31,size*.226,size*.42],cat?INK:coat,.12-flick,-side*(.24+flick));
      if (r.detail) r.oval(offset(ear,size*.16),[size*.177,size*.163,size*.22],0xcb8367);
    }
    if (kind==='bison'||kind==='giraffe') {
      const horn=offset(h,-.031,side*size*.55,size*.72);
      const tip=offset(horn,-.023,side*(kind==='bison'?.255:.038),.185);
      r.rod(horn,tip,.045,kind==='bison'?IVORY:coat,kind==='bison'?.25:.75);
      if (kind==='giraffe') r.oval(tip,[.042,.043,.051],0x773916);
    }
    if (cat && r.detail) {
      r.span(offset(h,-size*.49,side*size*.749,.035),offset(h,.04,side*size*.817,-.018),.027,INK);
      r.oval(offset(h,size*.807,side*size*.334,-size*.289),[size*.454,size*.374,size*.362],IVORY);
    }
  }
  if (kind==='elephant') return;
  const long=equine||kind==='wolf'||kind==='boar';
  const muzzle=offset(h,size*(long?1.133:.89),0,-size*(.235+.403*dip));
  const cheek = hippo?.87:long?.58:.47;
  r.oval(muzzle,[size*(long?.86:.578),size*cheek,size*.431],
    kind==='zebra'||kind==='bison'?0x463232:hippo?0xb07e73:cat?IVORY:0xc19568,-dip*.53+open*.35);
  for (const side of SIDES) {
    if (hippo||kind==='boar') r.oval(offset(muzzle,size*.504,side*size*.28,.038),[.026,.028,.021],INK);
  }
  if (!hippo) r.oval(offset(muzzle,size*(long?.737:.431),0,size*.111),[size*.214,size*.28,size*.171],INK);
  if (open>.01||dip>0) {
    r.oval(offset(muzzle,-.045,size*chew*.09,-size*(.29+open*.68+chew*.085)),
      [size*.567,size*cheek*.87,size*.235],open>.01?0x7f423b:coat,-open*.53);
  }
}

/** The front of the ribcage rises first as a bear reaches for fruit. */
export function drawMammal(r:Rig,kind:Mammal,s:Stance):void {
  const [length,width,depth,spine,headZ] = shapes[kind];
  const coat=shapes[kind][7+r.form]!;
  const movement=loadTransfer(kind,r.state,r.phase,!!s.stride);
  const {sway,pitch}=movement;
  const bob=movement.lift+.008*r.breath+(r.state==='wallow'?.035*Math.sin(r.clock*1.58):0);
  const z = lerp(spine,depth+.024,s.rest) + bob + .293*s.upright - s.crouch*.154;
  const arc = Math.sin(Math.PI*r.phase)**2;
  const noseDown = r.state==='sniff'||(r.state==='feed'&&kind!=='elephant');
  const dip = noseDown?arc:feedingBlend(r.state,r.phase);
  const grooming = r.state==='groom'?arc:0;
  const gir = kind==='giraffe';
  const reach = gir ? 1.23 : kind==='elephant'?.75:kind==='zebra'?1.13:1.069;
  const look=glance(r.clock)*(s.stride?.22:kind==='elephant'?.15:1)*(1-dip);
  const jaw=dip*.021*Math.sin(7.4*r.clock+.69*r.breath);
  const climbing=kind==='squirrel'&&(s.airborne||r.state==='climb'||r.state==='descend');
  const head:Point = climbing?[.119,.053*look,z+.289-.085*dip]:[
    length*reach+.152*dip-.454*s.upright-.473*grooming-.064*look*look,
    .023*Math.sin(r.clock*1.3)+.23*grooming+look*(gir?.32:.143)+.4*sway,
    lerp(z+headZ-spine + .428*s.upright-.129*grooming+length*pitch*.66+.05*Math.abs(look),
      gir?1.82:shapes[kind][5]*1.15,dip)+jaw,
  ];
  const shoulder:Point=[length*.544,sway,z+.046+length*.544*pitch];
  const ribs:Point=[length,width,depth+.007*r.breath];
  if(kind==='zebra'||kind==='tiger'||kind==='jaguar'||kind==='giraffe') drawCoat(r,kind,coat,z,ribs,sway,pitch);
  else r.oval([0,sway,z],ribs,coat,climbing?1.12:s.upright*.94+pitch);
  if(kind==='bison') r.oval([.286,sway,z+.22+.28*pitch],[.497,.395,.415],0x543323,pitch);
  if(kind==='elephant') r.oval([.271,sway,z+.153+.27*pitch],[.51,.414,.524],coat,pitch);
  if(kind==='wolf'||kind==='squirrel') r.oval([climbing?.09:.024,sway,z-depth*.548],
    [length*.72,width*.832,depth*.551],IVORY,climbing?1.12:pitch);
  r.span(shoulder,head,gir?.114:width*.836,coat);
  r.rod(shoulder,head,gir?.156:width*.742,coat);
  if (kind==='zebra'||gir) {
    r.span(offset(shoulder,-.101,0,.131),offset(head,-.163,0,.07),.073,kind==='zebra'?INK:0x734122,.154);
    for(let i=1;i<6;i++) {
      const p=between(shoulder,head,i/6);
      if (gir) for(const side of SIDES) r.oval(offset(p,0,side*.113),[.071,.02,.075],0x9e5625,.56);
      else r.oval(p,[.155,.19,.032],INK,-.38);
    }
  }
  legs(r,kind,s,coat,z,movement);
  face(r,kind,head,coat,dip);
  tail(r,kind,z-length*pitch,coat);
  if(kind==='elephant') trunk(r,coat);
}
