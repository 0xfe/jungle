/** Connect continuous simulation samples to the live wildlife, sanctuary and visitor rigs. */
import { smooth } from '../../../scripts/art/pose-tools';
import { lerp } from '../../iso/math';
import type { Scene } from '../../iso/three/scene';
import type { Point } from '../../iso/three/geometry';
import type { InfiniteWorld } from '../infinite';
import type { QuietVisit } from '../visit';
import {
  BlackBearAgent, DeerAgent, EcologicalAgent, ElephantAgent, MonkeyAgent, PondResident, SnakeAgent,
  SpacecraftAgent, ToucanAgent, VolcanicWildlifeAgent, WildlifeAgent, ZenGardenAgent, ZenMonkAgent, sampleWildlife,
} from '../agents';
import { animalForm } from '../animal-appearance';
import { angleDelta } from '../animation';
import { elephantTrunk, ELEPHANT_SPRAY_SECONDS } from '../elephant-pose';
import { MONKEY_GRIP_Z } from '../ecology';
import { sampleDeer } from '../scene';
import { TerrainKind } from '../terrain';
import { charring } from './charring';
import { boardingHeight } from './airlock';
import { drawMonk, drawExplorer, drawPrimate } from './wildlife-bipeds';
import { drawBird } from './wildlife-birds';
import { drawDeer } from './wildlife-deer';
import { drawMammal, type Stance } from './wildlife-mammals';
import { Rig, RISE, bodySurface, supportZ, UNIT } from './wildlife-rig';
import { drawCrab, drawCrocodile, drawSnake, drawSwimmer, drawToad } from './wildlife-water';

/** Visible submersion depends on the controller's entry/exit ramp, even at the bank. */
function waterOffset(animal: WildlifeAgent, wet:boolean, phase:number):number {
  const amount=animal.state==='enterWater'?smooth(phase):animal.state==='leaveWater'?smooth(1-phase):Number(wet);
  switch (animal.kind) {
    case 'beaver': return -.189*amount;
    case 'crocodile': return -.116*amount;
    case 'hippo': return -.593*amount;
    case 'fish': return -.054;
    case 'whale': return -.21;
    default: return 0;
  }
}

/** The lateral stance excursion cancels the root's distance during weight bearing. */
function gaitSettings(a:WildlifeAgent,r:Rig,submerged:boolean,altitude:number):Stance {
  const run = r.state==='run'||r.state==='chase';
  const moving = run || r.state==='travel'||r.state==='stalk'||r.state==='walk'||r.state==='approach';
  const spec = a instanceof EcologicalAgent?a.spec:undefined;
  const runStride = spec?.runStride ?? (a.kind==='boar'?.27:a.kind==='zebra'||a.kind==='bison'?.40:a.kind==='tiger'?.38:a.kind==='jaguar'?.43:.42);
  const stride = run ? runStride : spec?.stride??.18;
  const active=(lower:string,hold:string,raise:string) =>
    r.state===lower?smooth(r.phase):r.state===hold?1:r.state===raise?smooth(1-r.phase):0;
  return {
    stride:moving?stride*a.size/r.scale:0,
    rest:r.state==='lieDown'?smooth(r.phase):Number(r.state==='lying'||r.state==='shift'),
    upright:r.state==='pick'?1:active('rise','stand','lower'),
    crouch:active('crouch','stalk','uncrouch'),
    airborne:altitude>1,
    submerged,
    settle:a instanceof BlackBearAgent && r.state==='settle'?{phase:a.stopPhase,running:a.stopRunning}:undefined,
  };
}

/** The jet leaves the raised tip and lands at the same world-space target as the splash. */
function spray(r:Rig,a:ElephantAgent):void {
  const origin=r.point(elephantTrunk('spray',r.phase)[3]!);
  const target=r.world.heightAt(a.sprayX,a.sprayY)/RISE+.055;
  for(let i=0;i<19;i++) {
    const t=(r.phase-.285-i*.02)*ELEPHANT_SPRAY_SECONDS/a.pace/.55;
    if(t<0||t>1)continue;
    const x=lerp(origin[0],a.sprayX,t)+Math.cos(i*2.4)*.052*t;
    const y=lerp(origin[1],a.sprayY,t)+Math.sin(i*2.4)*.052*t;
    const z=lerp(origin[2],target,t)+.49*t*(1-t);
    r.scene.oval([x,y,z],[.008,.008,.014],0xccece3,undefined,'rain',5);
  }
}

/** Unstepped previews have no velocity. Pausing keeps the last full simulation step. */
function sampleRate(world:InfiniteWorld):number {
  const dt=world.time-world.previousTime;
  return dt>0?1/dt:0;
}

/** Each controller has an explicit anatomical route. Unknown kinds fail type checking. */
function body(r:Rig,a:WildlifeAgent,wet:boolean,altitude:number,alpha:number):void {
  const {kind}=a;
  switch(kind) {
    case 'toucan': case 'seagull': case 'macaw': case 'parakeet': case 'kingfisher': case 'hawk': case 'vulture':
      // Heading and climb are differences of adjacent simulation samples, never display frames.
      drawBird(r,kind,false,{
        turn:angleDelta(a.previous.heading,a.heading)*sampleRate(r.world),
        climb:(a.altitude-a.previous.altitude)*sampleRate(r.world)/RISE,
        speed:a.speed,
      });
      return;
    case 'boa': case 'smallSnake': {
      const bend=a instanceof SnakeAgent?lerp(a.previousTurnBend,a.turnBend,alpha):0;
      drawSnake(r,kind==='boa',r.state==='turnLeft'?bend:-bend);
      return;
    }
    case 'whale': {
      drawSwimmer(r,kind,angleDelta(a.previous.heading,a.heading)*sampleRate(r.world));
      // The spout follows the same continuous breathing clock as surfacing.
      if(a instanceof EcologicalAgent && altitude>-2.4){
        const breath=lerp(a.previousBreath,a.breathClock,alpha)/a.cycleSeconds;
        const t=((breath%1)-.905)/.025;
        if(t>0&&t<1)for(let i=-5;i<=5;i++){
          const p=r.point([.4,i*t*.055,.49+.52*Math.sin(t*Math.PI)+.02*(i%3)]);
          r.scene.oval(p,[.009,.009,.025*(1-t)],0xe6f8ff,undefined,'rain',5);
        }
      }
      return;
    }
    case 'fish': drawSwimmer(r,kind,angleDelta(a.previous.heading,a.heading)*sampleRate(r.world));return;
    case 'crab': drawCrab(r);return;
    case 'toad': drawToad(r);return;
    case 'crocodile': drawCrocodile(r,wet);return;
    case 'monkey': case 'orangutan': {
      drawPrimate(r,kind==='orangutan',altitude>2,a.targetAltitude===0);
      if (a instanceof MonkeyAgent && r.state==='swing') {
        const top=(r.world.heightAt(a.routeX,a.routeY)+a.routeHeight+a.gripHeight+24*a.size)/RISE;
        r.scene.limb([a.routeX,a.routeY,top],r.point([0,0,MONKEY_GRIP_Z]),.0065,0x506421);
      }
      return;
    }
    default:
      drawMammal(r,kind,gaitSettings(a,r,wet,altitude));
      if (a instanceof ElephantAgent && a.loaded && r.state==='spray') spray(r,a);
  }
}

/** Heading interpolates along the shortest arc. The pose phase is never quantized to atlas frames. */
function mobile(scene:Scene,world:InfiniteWorld,a:DeerAgent|WildlifeAgent,alpha:number):void {
  const deer = a instanceof DeerAgent;
  const d=deer?sampleDeer(a,alpha):sampleWildlife(a,alpha);
  const {x,y}=d;
  const altitude = 'altitude' in d ? d.altitude : 0;
  const spec = a instanceof EcologicalAgent?a.spec:undefined;
  const scale = (spec?spec.cameraScale*spec.displayScale:deer?29.4:28)*UNIT*a.size;
  const ground = altitude>1?world.heightAt(x,y)/RISE:supportZ(world,x,y);
  if(!scene.visible(x,y,ground+altitude/RISE,scale*2.95)) return;
  const wet=(world.tileAt(x,y)?.materialAt(x,y)??0)>=TerrainKind.Shallow;
  const dip=a instanceof ToucanAgent?a.perchDip(scene.time):0;
  const z = (wet && altitude<=1?0:ground) + (altitude-dip)/RISE + (deer?0:waterOffset(a,wet,d.gait))*scale;
  const rest=a.repose.active?a.repose.pose(alpha):undefined;
  const form=animalForm(a.kind,a.coat,a.juvenile);
  const heading = a.kind==='crab'?d.heading+Math.PI/2:d.heading;
  const clock = scene.time+(deer?a.phase:13*a.pace);
  const r=new Rig(scene,world,[x,y,z],heading,scale,rest?.clip??d.state,rest?.phase??d.gait,form,clock,bodySurface(a.kind));
  if (deer) drawDeer(r,'actionTime' in d?d.actionTime:0);
  else body(r,a,wet,altitude,alpha);
}

/** A resident belongs to the garden clock even when its leaf cover is out of view. */
function residents(scene:Scene,world:InfiniteWorld,owner:ZenGardenAgent,alpha:number):void {
  for(const c of owner.residents) {
    const p=c.presentation(alpha);
    if (p.visibility<.01) continue;
    const wet=(world.tileAt(p.x,p.y)?.materialAt(p.x,p.y)??0)>=TerrainKind.Shallow;
    const monk=c instanceof ZenMonkAgent;
    const action=monk ? (c.state===2?'sit':c.state===3?'water':c.speed>.002?'walk':'idle')
      :c.kind==='koi'?(c.state===2?'feed':'swim'):c.kind==='pelican'?(c.state===2?'dip':c.state===1?'settle':'swim')
      :c.state===2?'dip':[1,4].includes(c.state)?'preen':!wet?'walk':'swim';
    const once = ['dip','preen','feed','settle'].includes(action);
    const phase = once && c instanceof PondResident ? lerp(c.previousAction,c.actionPhase,alpha):p.gait;
    const size = UNIT*(monk?29*1.25:(c.kind==='pelican'?25:23)*1.15*c.size);
    const lift=monk?lerp(c.previousLift,c.lift,alpha)/RISE:c.kind==='koi'?-.026:Math.sin(p.clock*1.7+c.index)*.002;
    const z=(wet?0:world.heightAt(p.x,p.y)/RISE)+lift;
    if (!scene.visible(p.x,p.y,z,.46)) continue;
    const r=new Rig(scene,world,[p.x,p.y,z],p.heading,size,action,phase,c.variant,p.clock+c.index,bodySurface(c.kind));
    if (c.kind==='monk') drawMonk(r);
    else if (c.kind==='koi') drawSwimmer(r,'koi',angleDelta(c.previous.heading,c.heading)*sampleRate(world));
    else drawBird(r,c.kind,wet);
  }
}

/** The landing controller owns ramp positions and walk distance for each explorer. */
function visitors(scene:Scene,world:InfiniteWorld,ship:SpacecraftAgent,alpha:number):void {
  for(const a of ship.crew) {
    const p=a.presentation(alpha);
    if(p.visibility<=.01) continue;
    const position:Point=[p.x,p.y,boardingHeight(world,ship,p.x,p.y)];
    if(!scene.visible(...position,.4)) continue;
    const r=new Rig(scene,world,position,p.heading,19*1.7*UNIT*a.size,
      a.speed>.001?'walk':a.state,p.gesture && !a.speed?p.gesture:p.gait,a.role,scene.time+a.slot,'hide');
    drawExplorer(r,ship);
  }
}

/** Honor the same invitation and sleeping-agent visibility gates used by the sprite path. */
export function drawWildlife(scene:Scene,world:InfiniteWorld,alpha:number,quiet?:QuietVisit):void {
  for(const record of world.agents) {
    if (record instanceof VolcanicWildlifeAgent && (record.phase==='waiting'||quiet&&record.phase==='burn')) continue;
    const a = record instanceof VolcanicWildlifeAgent ? record.animal : record;
    if (a instanceof DeerAgent || a instanceof WildlifeAgent) {
      const view=record instanceof VolcanicWildlifeAgent && record.phase==='burn'
        ?charring(scene,world,record,alpha):scene;
      mobile(view,world,a,alpha);
    }
    if (a instanceof ZenGardenAgent) residents(scene,world,a,alpha);
    if (a instanceof SpacecraftAgent && (!quiet || quiet.invited===a.id)) visitors(scene,world,a,alpha);
  }
}
