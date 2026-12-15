/** World-space sanctuary, bell motion, visiting hulls and continuously flowing volcanic channels. */
import { spacecraftMesh } from '../../../scripts/art/space-visitors';
import { Geometry, type Point } from '../../iso/three/geometry';
import type { Scene } from '../../iso/three/scene';
import type { InfiniteWorld } from '../infinite';
import type { QuietVisit } from '../visit';
import { SpacecraftAgent } from '../agents/spacecraft';
import { ZEN_TEMPLE } from '../zen-layout';
import type { ZenSite } from '../zen-sites';
import { drawAsh, volcano } from './volcanic';
import { RISE } from './camera';

/** Reuse authored hull triangles, retaining colors, vertex normals and moving ramp states. */
const hulls=new Map<string,Geometry>();
function drawShip(scene:Scene,world:InfiniteWorld,ship:SpacecraftAgent,alpha:number){
  if(ship.state==='waiting')return;
  const {x,y,altitude,hatch}=ship.presentation(alpha),z=(world.heightAt(x,y)+altitude)/RISE;
  if(!scene.visible(x,y,z,.95))return;
  const beacon=Math.floor(scene.time*4)%3, key=ship.kind+'/'+(hatch>.5)+'/'+beacon;
  let hull=hulls.get(key);
  if(!hull){
    hull=new Geometry();
    for(const tri of spacecraftMesh(ship.kind,hatch>.5,beacon)){
      const [a,b,c]=tri.vertices;
      hull.face(hull.vertex(a.position,a.normal,tri.color),hull.vertex(b.position,b.normal,tri.color),hull.vertex(c.position,c.normal,tri.color));
    }
    hulls.set(key,hull);
  }
  const flying=altitude>10,bank=flying?Math.sin(3*scene.time)*.12:0;
  const yaw=ship.heading+(flying&&ship.kind!=='scout'?altitude*.04:0);
  scene.add(hull,[x,y,z],[.265,.265,.265],[bank,0,yaw]);
  if(flying)for(let i=0;i<7;i++){
    const a=i*2.4+scene.time*4,t=(scene.time*1.6+i/7)%1;
    scene.oval([x+.11*Math.sin(a),y+.11*Math.cos(a),z-.12*t],[.016,.016,.07*(1-t)],0xa4f9fc,undefined,'glow',5);
  }
}

/** Unit cube centered at the origin with flat normals on the six faces. */
function boxMesh(){
  const box=new Geometry();
  for(let i=0;i<3;i++)for(const sign of [-1,1]){
    const corner=(a:number,b:number):Point=>{
      const p:[number,number,number]=[0,0,0];
      p[i]=sign*.5;p[(i+1)%3]=a*.5;p[(i+2)%3]=b*.5*sign;return p;
    };
    box.quad(corner(-1,-1),corner(1,-1),corner(1,1),corner(-1,1));
  }
  return box;
}
const box=boxMesh();

/** Four curved roof skirts with raised corners and alternating glazed ribs. */
function roofMesh(){
  const roof=new Geometry();
  for(let side=0;side<4;side++){
    const c=Math.cos(side*Math.PI/2),s=Math.sin(side*Math.PI/2);
    function at(r:number,t:number,lift=0):Point{
      const z=.41*(1-r)**2+.23*(1-r)+.18*t**4*r**2+lift;
      return [(c-s*t)*r,(s+c*t)*r,z];
    }
    for(let i=0;i<32;i++)for(let k=0;k<6;k++){
      const a=k/6,b=(k+1)/6,t=i/16-1,u=t+1/16;
      const relief=i%2?.009:0;
      roof.quad(at(a,t,relief),at(b,t,relief),at(b,u,.009-relief),at(a,u,.009-relief),i%2?0x246463:0x19494f);
      if(k===5)roof.quad(at(b,t),at(b,t,-.055),at(b,u,-.055),at(b,u),0xc48539);
    }
  }
  return roof;
}
const roof=roofMesh();

function sanctuary(scene:Scene,world:InfiniteWorld,site:ZenSite){
  const x=site.x+ZEN_TEMPLE.rootX,y=site.y+ZEN_TEMPLE.rootY,z=world.heightAt(x,y)/RISE;
  const red=[0xb13721,0x97311e,0x733129][site.form]!;
  const block=(dx:number,dy:number,dz:number,w:number,d:number,h:number,color:number)=>
    scene.add(box,[x+dx,y+dy,z+dz],[w,d,h],undefined,color);
  if(scene.visible(x,y,z+1.7,3)){
    block(0,0,.035,1.8,1.8,.17,0x827357);
    for(let k=0;k<5;k++) block(.74+.075*k,0,.065-.022*k,.18,.61,.12-.017*k,0xbca17a);
    for(let tier=0;tier<4;tier++){
      const level=.12+tier*.64,size=1.13-tier*.143,w=size*.535;
      block(0,0,level+.28,2*w,2*w,.56,0xffd998);
      block(0,0,level+.03,2*w+.26,2*w+.26,.075,red);
      block(0,0,level+.54,2*w+.2,2*w+.2,.105,red);
      for(const a of [-1,1]){
        for(let i=-2;i<=2;i++){
          const q=w*i*.5;
          block(a*(w+.025),q,level+.29,.06,.047,.56,red);
          block(q,a*(w+.025),level+.29,.047,.06,.56,red);
        }
        for(const height of [.18,.4]){
          block(0,a*(w+.021),level+height,2*w,.04,.018,0x833228);
          block(a*(w+.021),0,level+height,.04,2*w,.018,0x833228);
        }
        for(const b of [-1,1]){
          const p:Point=[x+a*size,y+b*size,z+level+.76];
          const bell:Point=[p[0]+.026*Math.sin(scene.time*1.6+tier),p[1],p[2]-.14];
          scene.limb(p,bell,.008,0xdaab45);
          scene.oval(bell,[.032,.032,.044],0xf4b844);
          scene.limb([x+a*.08,y+b*.08,z+level+1.08],p,.021,0xc89042);
          scene.oval([x+a*(w+.084),y+b*w*.71,z+level+.36],[.046,.046,.085],0xff8739,undefined,'glow');
        }
      }
      scene.add(roof,[x,y,z+level+.6],[size,size,.86]);
    }
    block(.65,0,.34,.05,.33,.44,0x41252a);
    scene.limb([x,y,z+3],[x,y,z+3.85],.045,0x94582e,.25);
    for(let i=0;i<6;i++)scene.oval([x,y,z+3.18+.095*i],[.14-i*.018,.14-i*.018,.047],0xffca4f);
  }
  for(const p of world.gardenPlants.get(site.id)??[])if(p.kind==='dock'){
    for(let i=0;i<15;i++)scene.add(box,[p.x,p.y-.62+i*.085,.057],[.55,.081,.038],undefined,i%2?0xb47840:0x975e33);
    for(const a of [-1,1])for(const b of [-1,0,1])
      scene.limb([p.x+a*.255,p.y+b*.56,-.34],[p.x+a*.255,p.y+b*.56,.16],.033,0x804929);
  }
}

export function drawLandmarks(scene:Scene,world:InfiniteWorld,alpha:number,quiet?:QuietVisit){
  for(const s of world.pagodas)sanctuary(scene,world,s);
  for(const v of world.volcanoes)volcano(scene,world,v,!quiet||quiet.invited===v.id);
  if(!quiet)drawAsh(scene,world,alpha);
  for(const agent of world.agents)if(agent instanceof SpacecraftAgent&&(!quiet||quiet.invited===agent.id))drawShip(scene,world,agent,alpha);
}
