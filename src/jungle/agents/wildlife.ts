/** Shared wildlife motors plus species behavior for toucans, orangutans and jaguars. */
import { actorsClear, stepClear } from '../collisions';
import { CONFIG } from '../../config';
import { AnimalContacts } from '../animal-contacts';
import { quietAction,type QuietAction } from '../animal-actions';
import { Repose } from '../../agents/repose';
import { BIRD_FLIGHT, CANOPY_BIRDS, canopyBreeze, crossingPerch } from '../flight';
import { StartleResponse, FlightMotion, AgentRandom, BinaryReader, BinaryWriter, SpeedMotor, ease, herdIntent, type Agent, type AgentEnvironment } from '../../agents';
import { clamp, lerp, type Vec2 } from '../../iso/math';
import { angleDelta, TAU } from '../animation';
import type { EcoKind } from '../ecology';
export type WildlifeKind = EcoKind | 'toucan' | 'orangutan' | 'jaguar';
export type WildlifeState = 'rest' | 'travel' | 'chase' | 'climb' | 'swing' | 'surface' | 'run' | 'drink' | 'spray' | 'wrap' | 'coil' | 'unwrap' | 'descend' | 'swim' | 'hop' | 'forage' | 'rise' | 'stand' | 'pick' | 'lower' | 'graze' | 'dive' | 'land' | 'stalk' | 'roar' | 'wallow' | 'groundRest' | 'crawl' | 'feedDown' | 'feedUp' | 'play' | 'walk' | 'enterWater' | 'leaveWater' | 'crouch' | 'uncrouch' | 'takeoff' | 'approach' | QuietAction | 'turnLeft' | 'turnRight' | 'settle';
const states: WildlifeState[] = ['rest','travel','chase','climb','swing','surface','run','drink','spray','wrap','coil','unwrap','descend','swim','hop','forage','rise','stand','pick','lower','graze','dive','land','stalk','roar','wallow','groundRest','crawl','feedDown','feedUp','play','walk','enterWater','leaveWater','crouch','uncrouch','takeoff','approach','feed','groom','preen','sniff','investigate','yawn','bask','alert','turnLeft','turnRight','settle'];
export interface WildlifeSample extends Vec2 { heading: number; gait: number; altitude: number; state: WildlifeState }
/** Common mechanics only; species decisions stay in concrete subclasses. */
export abstract class WildlifeAgent implements Agent {
  abstract readonly kind: WildlifeKind; abstract readonly type: number;
  startle=new StartleResponse();
  repose=new Repose();
  random: AgentRandom; motor = new SpeedMotor(); heading: number; gait = 0; altitude = 0; targetAltitude = 0;
  flightOrigin=0;activityDuration=4;
  size: number; coat: number; juvenile = false; groupId = ''; leaderId = ''; motherId = '';
  state: WildlifeState = 'rest'; timer: number; cooldown = 0; decision = 0; target: Vec2; pace: number; tripPace=1; flight=new FlightMotion();
  territory: [number,number,number,number] = [-1e8,-1e8,1e8,1e8]; previous: WildlifeSample;
  constructor(readonly id: string, public x: number, public y: number, seed: number) {
    this.random = new AgentRandom(seed); this.heading = this.random.next()*TAU; this.size = .85 + this.random.next()*.3;
    this.coat = Math.floor(this.random.next()*3); this.pace = .85+this.random.next()*.3; this.timer = 3+this.random.next()*12;
    this.target = {x,y}; this.previous = this.sample();
  }
  get speed(): number { return this.motor.speed; }
  sample(): WildlifeSample { return {x:this.x,y:this.y,heading:this.heading,gait:this.gait,altitude:this.altitude,state:this.state}; }
  protected within(x:number,y:number): boolean { return x>this.territory[0]+.15 && y>this.territory[1]+.15 && x<this.territory[2]-.15 && y<this.territory[3]-.15; }
  protected clear(x:number,y:number,env:AgentEnvironment, flying=false): boolean {
    if(!this.within(x,y)||this.kind==='jaguar'&&this.pace>.86&&env.sample(x,y).refuge) return false;
    if(flying) return true;
    const count=Math.ceil(Math.hypot(x-this.x,y-this.y)/.08);
    for(let i=1;i<=count;i++) if(!env.canMove(this.x+(x-this.x)*i/count,this.y+(y-this.y)*i/count)) return false;
    return true;
  }
  protected wander(env:AgentEnvironment, distance:number, canopy=false): boolean {
    const eligible = (x: number, y: number) => this.within(x, y) &&
      (!(this instanceof ToucanAgent) || this.available(env, x, y));
    const crossing=this.kind==='toucan'?crossingPerch(this.x,this.y,env,this.random,eligible):undefined;
    if(crossing){this.target={x:crossing.x,y:crossing.y};this.targetAltitude=crossing.height;this.tripPace=.85+this.random.next()*.35;this.state='travel';this.timer=30;return true;}
    const social = herdIntent(this,env.nearby(this.x,this.y,5));
    const perches = canopy ? env.perches?.(this.x,this.y,3)?.filter(p=>eligible(p.x,p.y) && Math.hypot(p.x-this.x,p.y-this.y)>.3) ?? [] : [];
    if(this.kind==='toucan'&&!perches.length){this.timer=3;return false;}
    if(social && perches.length)perches.sort((a,b)=>Math.hypot(a.x-social.target.x,a.y-social.target.y)-Math.hypot(b.x-social.target.x,b.y-social.target.y));
    for(let i=0;i<18;i++) {
      const angle=this.random.next()*TAU, radius=.4+this.random.next()*distance;
      const perch=perches.length ? perches[Math.floor(this.random.next()*(social?Math.min(2,perches.length):perches.length))] : undefined;
      const target=perch ?? (social && i<5 ? social.target : undefined) ?? {x:this.x+Math.cos(angle)*radius,y:this.y+Math.sin(angle)*radius};
      if(this.clear(target.x,target.y,env,this.kind==='toucan')) {
        this.target={x:target.x,y:target.y}; this.targetAltitude=this.kind==='toucan' ? (perch?.height ?? 45) : 0;
        this.tripPace=.75+this.random.next()*.5; this.state='travel'; this.timer=30; return true;
      }
    }
    this.timer=2+this.random.next()*3; return false;
  }
  protected escapeClear(x:number,y:number,env:AgentEnvironment):boolean {return this.clear(x,y,env,this.kind==='toucan');}
  protected perceiveSplash(env:AgentEnvironment):void {
    if(env.hasStimuli===false||this.altitude>8||this.kind==='fish'||this.kind==='whale')return;
    if(!this.startle.sense(this,env.nearby(this.x,this.y,3)))return;
    this.state='rest';this.timer=3;this.motor.stop();
    for(const distance of [1.1,.6,.3])for(const offset of [0,.5,-.5,1,-1]){
      const angle=this.startle.heading+offset,x=this.x+Math.cos(angle)*distance,y=this.y+Math.sin(angle)*distance;
      if(!this.escapeClear(x,y,env))continue;
      this.target={x,y};this.tripPace=1.18;this.state=this.kind==='jaguar'||this.kind==='wolf'?'run':'travel';this.timer=15;
      if(['toucan','seagull','macaw','parakeet','kingfisher'].includes(this.kind))this.targetAltitude=Math.max(22,this.altitude);
      return;
    }
  }
  /** A normalized one-shot starts/ends in a planted resting pose. */
  protected beginActivity(state:QuietAction,seconds:number):void {
    this.state=state;this.activityDuration=seconds;this.gait=0;this.motor.stop();
  }
  protected quietActivity(dt:number):boolean {
    if(!quietAction(this.state))return false;
    this.motor.stop();this.gait=Math.min(1,this.gait+dt/this.activityDuration);
    if(this.gait===1){this.state='rest';this.gait=0;this.timer=2+this.random.next()*3;}
    return true;
  }
  protected abstract decide(env:AgentEnvironment): void;
  update(dt:number,env:AgentEnvironment): void {
    this.startle.update(dt);
    Object.assign(this.previous,this.sample()); this.timer-=dt; this.cooldown=Math.max(0,this.cooldown-dt); this.decision-=dt;
    if(this.decision<=0) { this.decision=.2+this.pace*.08; this.perceiveSplash(env);if(this.startle.remaining<=0)this.decide(env); }
    if(this.kind==='jaguar'){
      const wake=this.state==='chase'||this.state==='run'||this.startle.remaining>0;
      if(this.repose.update(dt,this.random,wake)){this.motor.stop();return;}
    }
    if (this instanceof ToucanAgent && this.flightStep(dt, env)) return;
    if(this.kind==='jaguar'&&(this.state==='crouch'||this.state==='uncrouch')){
      this.motor.stop();this.gait=Math.min(1,this.gait+dt/.6);
      if(this.gait===1){this.state=this.state==='crouch'?'stalk':this.flightOrigin?'chase':'rest';this.gait=0;this.timer=this.state==='stalk'?8:this.state==='chase'?3:8;}return;
    }
    if(this.quietActivity(dt))return;
    if(this.state==='rest') { if(this.startle.remaining>0)this.heading+=clamp(angleDelta(this.heading,this.startle.heading),-dt*2.8,dt*2.8);this.motor.update(0,dt,1,5); this.gait+=dt*.22*this.pace; return; }
    if(this.state==='climb') {
      const support=(env.perches?.(this.x,this.y,.4)??[]).find(p=>Math.hypot(p.x-this.x,p.y-this.y)<.35);
      if(!support)this.targetAltitude=0;
      // Approach on the ground first; climbing keeps both hands on the retained trunk.
      this.motor.stop();const desired=support?Math.atan2(support.y-this.y,support.x-this.x):this.heading;
      const delta=angleDelta(this.heading,desired);this.heading+=clamp(delta,-dt*2,dt*2);if(Math.abs(delta)>.08)return;
      const before=this.altitude;this.altitude=ease(this.altitude,this.targetAltitude,1.4,dt);this.gait+=Math.abs(this.altitude-before)/8;
      let branchGap=0;
      if(this.kind==='orangutan'&&support?.root){
        // Transfer along this tree's short, real root-to-perch branch near the
        // canopy, and reverse the same supported route before descending.
        const top=Math.max(8,support.height-.97*28*Math.sqrt(.75)*this.size);
        const t=clamp((this.altitude/top-.65)/.35,0,1),u=t*t*(3-2*t);
        const x=support.root.x-.08+(support.x-support.root.x)*u,y=support.root.y+(support.y-support.root.y)*u;
        const dx=x-this.x,dy=y-this.y;branchGap=Math.hypot(dx,dy);
        const step=Math.min(branchGap,dt*.07);
        if(branchGap>0){this.x+=dx/branchGap*step;this.y+=dy/branchGap*step;this.gait+=step/(.16*this.size);}
      }
      if(Math.abs(this.altitude-this.targetAltitude)<.4&&branchGap<.006) {this.altitude=this.targetAltitude; this.state='rest'; this.timer=8+this.random.next()*12;}
      return;
    }
    const dx=this.target.x-this.x,dy=this.target.y-this.y,d=Math.hypot(dx,dy), desired=Math.atan2(dy,dx),delta=angleDelta(this.heading,desired);
    const sprint=this.state==='chase'||this.state==='run';
    this.heading+=clamp(delta,-dt*2.8,dt*2.8);
    const cruise=(this.kind==='orangutan'?.095:this.state==='stalk'?.075:sprint?1.22:.16)*this.pace*this.tripPace;
    const accel=sprint?3.8:.55;
    this.motor.update(Math.min(cruise,d/.22,Math.sqrt(2*accel*d)*.7)*Math.max(0,Math.cos(delta)),dt,accel,sprint?24:6);
    const step=Math.min(d,this.speed*dt),x=this.x+Math.cos(this.heading)*step,y=this.y+Math.sin(this.heading)*step;
    if(this.within(x,y) && env.canMove(x,y) && stepClear(this, env, x, y) && !(this.kind==='jaguar'&&this.pace>.86&&env.sample(x,y).refuge)) {this.x=x;this.y=y;this.gait+=step/((sprint?.43:this.kind==='orangutan'?.16:.18)*this.size);}
    else {this.motor.stop(); this.state='rest';this.timer=1;}
    if(d<.015 || this.timer<=0) {
      if(this.state==='chase')this.cooldown=30;this.motor.stop();this.state='rest';this.timer=5+this.random.next()*12;}
  }
  write(w:BinaryWriter):void {
    w.string(this.id);w.u32(this.random.state);w.string(this.groupId);w.string(this.leaderId);w.string(this.motherId);w.u8(Number(this.juvenile));w.u8(this.coat);w.u8(states.indexOf(this.state));w.u8(states.indexOf(this.previous.state));
    this.flight.write(w);this.startle.write(w);this.repose.write(w);w.f64(this.flightOrigin);w.f64(this.activityDuration);w.f64(this.tripPace);
    for(const n of [this.x,this.y,this.heading,this.gait,this.altitude,this.targetAltitude,this.size,this.timer,this.cooldown,this.decision,this.target.x,this.target.y,this.pace,this.speed,this.motor.acceleration,...this.territory,this.previous.x,this.previous.y,this.previous.heading,this.previous.gait,this.previous.altitude]) w.f64(n);
  }
  static restore<T extends WildlifeAgent>(r:BinaryReader, create:(id:string,x:number,y:number,seed:number)=>T):T {
    const id=r.string(),seed=r.u32(),group=r.string(),leader=r.string(),mother=r.string(),young=r.u8(),coat=r.u8(),state=states[r.u8()],previousState=states[r.u8()];
    if(young>1||coat>2||!state||!previousState)throw new Error('Invalid wildlife state');
    const flight=new FlightMotion();flight.read(r);const startle=new StartleResponse();startle.read(r);const repose=new Repose();repose.read(r);const flightOrigin=r.f64(),activityDuration=r.f64(),tripPace=r.f64();
    const a=create(id,r.f64(),r.f64(),seed);a.flight=flight;a.flightOrigin=flightOrigin;a.activityDuration=activityDuration;a.startle=startle;a.repose=repose;a.tripPace=tripPace;a.random.state=seed;a.groupId=group;a.leaderId=leader;a.motherId=mother;a.juvenile=Boolean(young);a.coat=coat;a.state=state;
    a.heading=r.f64();a.gait=r.f64();a.altitude=r.f64();a.targetAltitude=r.f64();a.size=r.f64();a.timer=r.f64();a.cooldown=r.f64();a.decision=r.f64();a.target={x:r.f64(),y:r.f64()};a.pace=r.f64();a.motor.speed=r.f64();a.motor.acceleration=r.f64();a.territory=[r.f64(),r.f64(),r.f64(),r.f64()];
    a.previous={x:r.f64(),y:r.f64(),heading:r.f64(),gait:r.f64(),altitude:r.f64(),state:previousState};return a;
  }
}
// The final four poses of the 16-frame land clip fold the wings above planted toes.
const TOUCHDOWN = 12 / 15;

/** A toucan only commits to a supported, dry and unoccupied crown ledge. */
export class ToucanAgent extends WildlifeAgent {
  readonly kind = 'toucan';
  readonly type = 30;
  readonly contacts = new AnimalContacts();

  /** Damped deflection in logical pixels. A shared contact clock keeps the
   * planted pose registered to the twig between simulation samples. */
  perchDip(time: number): number {
    const hit = this.contacts.events.at(-1);
    if (!hit || hit.x !== this.x || hit.y !== this.y) return 0;
    const age = time - hit.time;
    if (age < 0 || age > .75) return 0;
    return 5 * this.size * Math.sin(22 * age) * Math.exp(-6.5 * age);
  }

  /** Check other birds against the pre-step snapshot, including crossing trips. */
  available(env: AgentEnvironment, x: number, y: number, height?: number): boolean {
    return !env.sample(x, y).water && !env.nearby(x, y, .18).some(n =>
      n.id !== this.id && n.speed < .04 && (n.kind === this.kind ||
        (height !== undefined && CANOPY_BIRDS.includes(n.kind) && Math.abs((n.altitude ?? 0) - height) < 10)));
  }

  /** The search index uses the trunk, which is .17 tiles behind the ledge. */
  private supported(env: AgentEnvironment, p: Vec2, height: number): boolean {
    return height > 8 && !!env.perches?.(p.x, p.y, .21).some(s =>
      Math.hypot(p.x - s.x, p.y - s.y) < .001 && Math.abs(height - s.height) < .01);
  }

  /** If a tree unloads or the ledge fills, stay aloft and try another branch.
   * With no tree in range, circle inside the home territory and retry later. */
  private goAround(env: AgentEnvironment): void {
    this.state = 'travel';
    this.gait = 0;
    if (this.wander(env, 2.4, true)) return;
    const turn = this.heading + Math.PI * .65;
    this.target = {
      x: clamp(this.x + Math.cos(turn), this.territory[0] + .2, this.territory[2] - .2),
      y: clamp(this.y + Math.sin(turn), this.territory[1] + .2, this.territory[3] - .2),
    };
    // The flight controller adds up to ten pixels of lift on each circuit.
    this.targetAltitude = clamp(this.altitude - 8, 32, 130);
  }

  /** End the powered stroke on level wings. Leave the last stretch of travel
   * for the braking clip instead of hovering over the destination. */
  private fly(dt: number, env: AgentEnvironment): void {
    const dx = this.target.x - this.x, dy = this.target.y - this.y;
    const distance = Math.hypot(dx, dy);
    const breeze = canopyBreeze(env.time,distance,this.pace);
    const delta = angleDelta(this.heading, Math.atan2(dy, dx) + breeze.yaw);
    this.heading += clamp(delta*Math.min(1,dt*10), -dt * 4, dt * 4);
    const pace = this.pace * this.tripPace;
    this.motor.update(Math.min(.55 * pace, distance / .3) * Math.max(0, Math.cos(delta)), dt, 1.3, 6);
    // Keep a little room for the final glide while climbing or finishing a stroke.
    // Even a short hop must approach the foot point from above.
    const step = Math.min(this.speed * dt, Math.max(0, distance - .045) * Math.min(1, 13 * dt));
    const x = this.x + Math.cos(this.heading) * step, y = this.y + Math.sin(this.heading) * step;
    const phase = this.gait;
    this.gait = this.flight.advance(phase, dt, this.targetAltitude - this.altitude, pace,
      this.random, BIRD_FLIGHT.toucan!);
    // Share the existing lift allowance with the wind so a go-around cannot climb indefinitely.
    const lift = clamp(Math.max(6, this.flight.lift) + breeze.lift, 4, 10);
    const altitude = ease(this.altitude, this.targetAltitude + lift, .45, dt);
    if (!this.within(x, y) || this.timer <= 0 || !actorsClear(this, env, x, y, altitude)) {
      this.motor.stop();
      this.goAround(env);
      return;
    }
    this.x = x;
    this.y = y;
    this.altitude = altitude;
    if (distance > .19) return;
    if (!this.supported(env, this.target, this.targetAltitude) ||
        !this.available(env, this.target.x, this.target.y, this.targetAltitude)) { this.goAround(env); return; }
    // Even a short hop to a much taller crown must clear the top before folding.
    if (this.altitude < this.targetAltitude + 2 ||
        (this.flight.powered && Math.floor(phase) === Math.floor(this.gait))) return;
    this.state = 'land';
    this.flightOrigin = this.altitude;
    this.gait = 0;
  }

  /** Remaining distance falls quadratically up to touchdown. The ratio between
   * successive samples preserves exact continuation without a second origin. */
  private land(dt: number, env: AgentEnvironment): void {
    const previous = this.gait;
    this.gait = Math.min(1, previous + dt / CONFIG.world.birds.landingSeconds);
    if (previous < TOUCHDOWN) {
      const { x, y } = this.target;
      if (!this.supported(env, this.target, this.targetAltitude) || !this.available(env, x, y, this.targetAltitude)) {
        this.goAround(env);
        return;
      }
      const u = Math.min(1, this.gait / TOUCHDOWN);
      const remaining = ((1 - u) / (1 - previous / TOUCHDOWN)) ** 2;
      const px = x + (this.x - x) * remaining, py = y + (this.y - y) * remaining;
      const height = lerp(this.flightOrigin, this.targetAltitude, u * u * (3 - 2 * u));
      if (!actorsClear(this, env, px, py, height)) {
        this.motor.stop();
        this.goAround(env);
        return;
      }
      this.x = px;
      this.y = py;
      this.motor.speed = Math.hypot(this.x - x, this.y - y) * 2 /
        Math.max(dt, (TOUCHDOWN - this.gait) * CONFIG.world.birds.landingSeconds);
      this.altitude = height;
      if (u === 1) {
        this.motor.stop();
        this.altitude = this.targetAltitude;
        this.contacts.add(this.id, env.time, x, y, 'landing', 'leaf');
      }
    }
    if (this.gait === 1) {
      this.state = 'rest';
      this.gait = 0;
      this.timer = CONFIG.world.birds.perchRestSeconds + 2 + this.random.next() * 8;
    }
  }

  /** Keep the shared update for perception and quiet activities. */
  flightStep(dt: number, env: AgentEnvironment): boolean {
    if (this.previous.state === 'rest' && this.state === 'travel') {
      this.state = 'takeoff';
      this.gait = 0;
      this.flightOrigin = this.altitude;
    }
    if (this.state === 'takeoff') {
      this.motor.stop();
      this.gait = Math.min(1, this.gait + dt / .5);
      this.altitude = this.flightOrigin + 3 * this.gait ** 2 * (3 - 2 * this.gait);
      if (this.gait === 1) { this.state = 'travel'; this.gait = 0; this.timer = 30; }
    } else if (this.state === 'travel') this.fly(dt, env);
    else if (this.state === 'land') this.land(dt, env);
    else return false;
    return true;
  }

  /** Hold the new pose before following the flock or beginning a preen. */
  protected decide(env: AgentEnvironment): void {
    if (!['rest', 'preen', 'feed'].includes(this.state)) return;
    if (this.altitude > 8 && !this.supported(env, this, this.altitude)) { this.goAround(env); return; }
    if (this.state !== 'rest') return;
    // The idle gait advances at .22 * pace cycles per second. Hold off flock
    // departures without suspending support checks while a chunk unloads.
    if (this.contacts.events.length && this.gait < CONFIG.world.birds.perchRestSeconds * .22 * this.pace) return;
    if (this.timer <= 0 && this.cooldown === 0 && this.altitude > 8 && this.random.next() < .45) {
      this.beginActivity(this.random.next() < .6 ? 'preen' : 'feed', 5);
      this.cooldown = 25 + this.random.next() * 20;
      return;
    }
    const social = herdIntent(this, env.nearby(this.x, this.y, 5));
    if (this.timer <= 0 || (social?.moving && Math.hypot(social.target.x - this.x, social.target.y - this.y) > .7)) {
      this.wander(env, 2.4, true);
    }
  }

  override write(w: BinaryWriter): void {
    super.write(w);
    this.contacts.write(w);
  }

  static read(r: BinaryReader): ToucanAgent {
    const a = WildlifeAgent.restore(r, (...args) => new ToucanAgent(...args));
    if (r.schema >= 25) a.contacts.read(r, a.id);
    return a;
  }
}
export class OrangutanAgent extends WildlifeAgent {
  readonly kind='orangutan';readonly type=31;
  protected decide(env:AgentEnvironment):void {
    if(this.state!=='rest'||this.timer>0)return;
    if(this.altitude===0&&this.targetAltitude>0&&Math.hypot(this.x-this.target.x,this.y-this.target.y)<.03){this.state='climb';return;}
    const support=(env.perches?.(this.x,this.y,.4)??[]).find(p=>Math.hypot(p.x-this.x,p.y-this.y)<.35);
    if(support&&this.altitude>1&&this.cooldown===0){this.beginActivity(this.random.next()<.7?'feed':'groom',7);this.cooldown=25;return;}
    if(this.altitude>1){this.targetAltitude=0;this.state='climb';return;}
    const trees=(env.perches?.(this.x,this.y,1)??[]).filter(p=>this.clear((p.root?.x??p.x-.17)-.08,p.root?.y??p.y,env));
    if(trees.length&&this.random.next()<.6){
      const p=trees[0]!;this.target={x:(p.root?.x??p.x-.17)-.08,y:p.root?.y??p.y};this.targetAltitude=Math.max(8,p.height-.97*28*Math.sqrt(.75)*this.size);this.state='travel';this.timer=20;return;
    }
    if(this.random.next()<.2){this.beginActivity('groom',6);return;}
    this.wander(env,1.2,true);
  }
  static read(r:BinaryReader):OrangutanAgent{return WildlifeAgent.restore(r,(...args)=>new OrangutanAgent(...args));}
}
export class JaguarAgent extends WildlifeAgent {
  readonly kind='jaguar';readonly type=32;
  protected decide(env:AgentEnvironment):void {
    if(['crouch','uncrouch','groom','feed'].includes(this.state))return;
    const prey=env.nearby(this.x,this.y,2.8).filter(n=>(n.kind==='deer'||n.kind==='zebra')&&this.clear(n.x,n.y,env)).sort((a,b)=>Math.hypot(a.x-this.x,a.y-this.y)-Math.hypot(b.x-this.x,b.y-this.y)||a.id.localeCompare(b.id))[0];
    if(this.state==='stalk'||this.state==='chase'){
      const gap=prey?Math.hypot(prey.x-this.x,prey.y-this.y):0;
      if(!prey||gap<.5||this.timer<=0){
        this.state=this.state==='stalk'?'uncrouch':'rest';this.gait=0;this.flightOrigin=0;this.motor.stop();this.timer=8;this.cooldown=30+this.random.next()*20;return;
      }
      this.target={x:this.x+(prey.x-this.x)*(gap-.45)/gap,y:this.y+(prey.y-this.y)*(gap-.45)/gap};
      if(this.state==='stalk'&&gap<1.45){this.state='uncrouch';this.flightOrigin=1;this.gait=0;this.motor.stop();}
      return;
    }
    if(this.repose.active)return;
    if(this.cooldown===0&&prey&&this.random.next()<.12){this.state='crouch';this.gait=0;this.motor.stop();this.target={x:prey.x,y:prey.y};return;}
    if(this.state==='rest'&&this.timer<=0){
      // Only existing scavenging remains provide a feeding site; no kills are created.
      if(this.cooldown===0&&env.nearby(this.x,this.y,.45).some(n=>n.kind==='vulture'&&(n.altitude??0)<1)){
        this.beginActivity('feed',7);this.cooldown=30;return;
      }
      if(this.random.next()<.2){this.beginActivity('groom',6);return;}
      if(this.repose.cooldown===0&&this.random.next()<.45){this.repose.begin(this.random);this.timer=2;return;}
      const run=this.cooldown===0&&this.random.next()<.16;
      if(this.wander(env,run?2.4:1.6)&&run){this.state='run';this.cooldown=25+this.random.next()*25;}
    }
  }
  static read(r:BinaryReader):JaguarAgent{return WildlifeAgent.restore(r,(...args)=>new JaguarAgent(...args));}
}
export function sampleWildlife(a:WildlifeAgent,alpha:number):WildlifeSample {
  return {x:lerp(a.previous.x,a.x,alpha),y:lerp(a.previous.y,a.y,alpha),heading:a.previous.heading+angleDelta(a.previous.heading,a.heading)*alpha,
    gait:a.previous.state===a.state?lerp(a.previous.gait,a.gait,alpha):a.gait,altitude:lerp(a.previous.altitude,a.altitude,alpha),state:a.state};
}
