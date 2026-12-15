/** Aquatic spines, supported snake coils and bank inhabitants with bent hind legs. */
import { smooth } from '../../../scripts/art/pose-tools';
import type { Point } from '../../iso/three/geometry';
import { TAU } from '../animation';
import { SNAKE_SUPPORT_OFFSET } from '../snake-pose';
import { INK, IVORY, SIDES, between, offset, type Rig } from './wildlife-rig';

/** Fish transmit lateral waves to their fins. A whale's flukes instead move vertically. */
export function drawSwimmer(r:Rig,kind:'fish'|'whale'|'koi'):void {
  const whale=kind==='whale', koi=kind==='koi';
  const shade = whale?[0x385369,0x496c76]:koi?[0xfff3d3,0xf08432,0xd74926]:[0xd67732,0x32abb4,0xffce4a];
  const coat = shade[r.form]!;
  const length=whale?1.32:koi?.401:.318;
  const width=length*(whale?.268:.239);
  const head:Point = [length*.345,0,0];
  r.oval(head,[length*.765,width, width*1.13],coat);
  r.oval(offset(head,.016,0,-width*.536),[length*.66,width*.885,width*.65],whale?0x9eb3b4:IVORY);
  if (koi) {
    r.oval([.232,0,.065],[.091,.063,.047],r.form===1?INK:0xed5624);
    r.oval([.063,-.038,.059],[.072,.055,.049],r.form===2?IVORY:0xc63c24);
  }
  const phase = r.phase*TAU;
  const spine=(u:number):Point=>{
    const d = .255*length*u*u*Math.sin(phase-3.1*u);
    return [-length*u, whale?0:d, whale?d:0];
  };
  const segments = r.detail?6:3;
  for(let i=1;i<=segments;i++) {
    const u=i/segments;
    const radius=width*(1.09-.85*u);
    const p=spine(u);
    r.rod(spine((i-1)/segments),p,radius*1.15,coat,.75);
    r.oval(p,[radius,radius,radius],coat);
  }
  const root=spine(1), beat=Math.cos(phase-3.1);
  for (const side of SIDES) {
    r.eye([length*.806,side*width*.767,width*.196],side,width*.132,IVORY);
    r.span([length*.38,side*width*.67,-width*.33],[-length*.116,side*width*1.68,-width*(.76+.24*beat)],
      width*.28,coat,width*.114);
    const tip=offset(root,-length*.267,whale?side*length*.42:beat*length*.14,whale?beat*length*.18:side*length*.252);
    r.span(root,tip,length*(whale?.103:.042),coat,length*(whale?.031:.099));
  }
  r.rod([0,0,width*.65],[-length*.25,0,width*1.45],width*.285,coat,0);
}

/** A continuous helix around the identical support used by the path controller. */
export function drawSnake(r:Rig,boa:boolean,turn:number):void {
  const amount = r.state==='coil'?1:r.state==='wrap'?smooth(r.phase):r.state==='unwrap'?smooth(1-r.phase):0;
  const length = boa ? 2.43 : 1.72;
  const size = boa ? .092 : .05;
  const investigate = r.state==='investigate'?Math.sin(r.phase*Math.PI)**2:0;
  const base = boa?[0x805624,0x617234]:[0x709636,0x317d58,0xd49345];
  const skin=base[r.form]!;
  const n = r.close ? 36 : r.detail ? 24 : 14;
  function point(u:number):Point {
    const x = (.5-u)*length;
    const y = Math.sin(10*u + (r.state==='travel'?r.phase*TAU:0))*.174 + turn*(1-u)**3*.487;
    const ground:Point = [x,y,r.ground(x,y)+size*.89 + .32*investigate*(1-u)**4];
    if (!amount) return ground;
    const angle=(1-u)*TAU*1.453;
    return between(ground,[-SNAKE_SUPPORT_OFFSET+Math.cos(angle)*.387,Math.sin(angle)*.387,.094+(1-u)*1.87],amount);
  }
  const head=point(0);
  let prev=head;
  for(let i=1;i<=n;i++) {
    const p=point(i/n);
    const radius=size*(.33+.69*Math.sin(.34+Math.PI*.862*i/n));
    r.rod(prev,p,radius,skin,1);
    r.oval(p,[radius,radius,radius],i%3===2?0x533221:skin);
    prev=p;
  }
  r.oval(head,[size*1.73,size*1.197,size*.822],skin);
  for (const side of SIDES) r.eye(offset(head,size*.651,side*size*.891,size*.221),side,size*.189,0xf2bc2f);
  if (investigate>.35 || (r.close && Math.sin(r.clock*3)>.84)) {
    const t = offset(head,2.91*size);
    r.rod(head,t,.007,0xb92734);
    for(const side of SIDES) r.rod(t,offset(t,.048,.018*side),.005,0xb92734,0);
  }
}

/** Osteoderms ride the same body wave as the narrowing tail. */
export function drawCrocodile(r:Rig,wet:boolean):void {
  const skin=r.form===1?0x4f613b:0x848450;
  const action=r.state==='alert'?Math.sin(r.phase*Math.PI)**2:0;
  const z=.164+.064*action;
  r.oval([0,0,z],[.687,.218,.151],skin);
  r.oval([.587,0,z],[.314,.171,.131],skin);
  r.oval([.88,0,z+.037*action],[.332,.109,.068],skin,.17*action);
  r.oval([.888,0,z-.066],[.317,.116,.053],0xc4ac71);
  let last:Point=[-.367,0,z];
  const flow=wet?.273:.097;
  for(let i=1;i<=9;i++) {
    const u=i/9;
    const p:Point=[-.367-u,.01+flow*u*Math.sin(r.phase*TAU-3*u),z*(1-.66*u)];
    r.rod(last,p,.144*(1.081-u),skin,.75);
    last=p;
  }
  for(const side of SIDES) {
    r.eye([.689,side*.119,z+.101],side,.027,0xf0bd64);
    r.oval([1.13,.042*side,z+.054+.086*action],[.019,.017,.013],INK);
    for(let i=0;i<9;i++) r.oval([-.573+i*.123,side*.071,z+.132-.006*(i-5)**2],[.054,.04,.049],0x455333);
    for(const dx of SIDES) {
      const angle=r.phase*TAU+Math.PI*(side===dx?0:1);
      const step=r.state==='travel'?.092*Math.cos(angle):0;
      const x=.36*dx;
      const knee:Point=[x+step,side*.282,z-.034];
      const foot:Point=[x+step-.068,side*.327,wet?.083:r.ground(x+step-.068,side*.327)+.024];
      r.rod([x,side*.137,z],knee,.053,skin);
      r.rod(knee,foot,.035,skin);
      r.oval(foot,[.076,.055,.023],skin);
    }
  }
}

/** Splayed toes stay folded under the abdomen until the controller lifts off. */
export function drawToad(r:Rig):void {
  const leap=r.state==='hop'?Math.sin(r.phase*Math.PI):0;
  const skin=[0x6f8638,0xaa7440,0x4c7964][r.form]!;
  r.oval([-.042,0,.149],[.226,.154,.137],skin);
  r.oval([.138,0,.143],[.156,.161,.112],skin);
  r.oval([.167,0,.081],[.121,.156,.047+.014*r.breath],0xedcd79);
  if(r.state==='feed') r.rod([.213,0,.113],[.31+.322*Math.sin(r.phase*Math.PI)**10,0,.13],.014,0xe4765e);
  for(const side of SIDES) {
    r.eye([.179,side*.109,.247],side,.029,0xf6c03e);
    const ankle:Point=[-.246-.211*leap,side*.215,.04];
    r.span([-.16,side*.071,.139],[-.035-.22*leap,side*.216,.086],.067,skin);
    r.rod([-.035-.22*leap,side*.216,.086],ankle,.046,skin);
    r.rod([.083,side*.105,.159],[.133,side*.186,.024],.026,skin);
    for(const toe of SIDES) r.rod([.133,side*.186,.024],[.228,side*.186+toe*.048,.012],.012,0xc49551,.25);
  }
}

/** The legacy shore crab is still a valid saved agent. */
export function drawCrab(r:Rig):void {
  r.oval([0,0,.085],[.151,.192,.075],0xb83e21);
  for(const side of SIDES) {
    r.eye([.132,side*.072,.135],side,.019);
    for(let i=0;i<4;i++) {
      const x=(i-2)*.063;
      const y=side*(.249+.023*Math.cos(r.phase*TAU+i));
      r.rod([x,side*.099,.095],[x,y,.013],.016,0xe27139);
    }
    r.oval([.132,side*.181,.11],[.081,.046,.047],0xe96833,.182,.36*side);
  }
}
