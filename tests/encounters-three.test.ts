/** Headless contact, silhouette, ramp placement and clearance checks. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config';
import { Frame3D } from '../src/iso/three/scene';
import { DeerAgent, VolcanicWildlifeAgent, jungleAgents } from '../src/jungle/agents';
import { ASH_SECONDS } from '../src/jungle/agents/volcanic-wildlife';
import { SPACE_CLASSES, type SpaceEnvironment, type SpacecraftAgent } from '../src/jungle/agents/spacecraft';
import { AIRLOCK, rampStation } from '../src/jungle/boarding';
import { SPACE_KINDS } from '../src/jungle/ecology';
import { InfiniteWorld } from '../src/jungle/infinite';
import { boardingHeight, openHull } from '../src/jungle/three/airlock';
import { drawWildlife } from '../src/jungle/three/wildlife';
import { supportZ } from '../src/jungle/three/wildlife-rig';
import { volcanicApproaches } from '../src/jungle/volcanic-encounters';
import { lavaPoint, nearestVolcano } from '../src/jungle/volcanoes';

const dt=1/60;
const dry:SpaceEnvironment={time:20,canLand:()=>true,canMove:()=>true,nearby:()=>[],
  sample:()=>({water:false,moisture:.5,elevation:0,wind:0,light:1})};

test('a recent ash pile blocks nominations at the same site even after offscreen replacement',()=>{
  const v=nearestVolcano(2718),p=lavaPoint(v,.82);
  const walkers=[0,1].map(i=>new VolcanicWildlifeAgent(new DeerAgent('adult'+i,p.x+1,p.y+i*.1,71),v));
  const actor=walkers[0]!;
  const candidates=()=>volcanicApproaches(walkers,dry.time-dt,dry)!.size;
  assert.equal(candidates(),1);
  actor.phase='burn';assert.equal(candidates(),0);
  actor.phase='alive';actor.ashRemaining=ASH_SECONDS-CONFIG.world.volcanoes.cooldownSeconds+.1;
  assert.equal(candidates(),0);
  actor.ashRemaining-=.2;assert.equal(candidates(),1);
});

test('individual pieces char, erode and turn to airborne flakes on a deterministic clock',()=>{
  const world=new InfiniteWorld(2718),v=nearestVolcano(world.seed),p=lavaPoint(v,.82);
  const a=new DeerAgent('buck',p.x,p.y,7);
  a.size=1;a.previous=a.sample();
  const actor=new VolcanicWildlifeAgent(a,v);actor.phase='burn';world.agents=[actor];
  const camera={x:p.x,y:p.y,width:960,height:540,scale:480,yaw:0,pitch:.6};
  const frame=new Frame3D(camera);
  function sample(fraction:number) {
    actor.elapsed=actor.previousElapsed=fraction*CONFIG.world.volcanoes.burnSeconds;
    frame.begin(camera,actor.elapsed);
    drawWildlife(frame,world,1);
    let brightness=0,count=0,dust=0;
    for(const group of frame.batches.values())for(const batch of group.values()){
      if(!batch.count)continue;
      if(batch.material==='rock'){dust+=batch.count;continue;}
      if(batch.material==='glow')continue;
      for(let i=0;i<batch.count;i++)brightness+=batch.data[16*i+12]!;
      count+=batch.count;
    }
    return {brightness,count,dust};
  }
  const start=sample(0),coal=sample(.48),breakup=sample(.79);
  assert.ok(start.count>20);
  assert.ok(coal.brightness<start.brightness*.45);
  assert.equal(coal.count,start.count);
  assert.ok(breakup.dust>0&&breakup.count<start.count);
  assert.deepEqual(sample(.79),breakup);
  assert.deepEqual(sample(1),{brightness:0,count:0,dust:0});
});

test('outbound and returning visitors walk through an empty hull portal on a sloped ramp',()=>{
  const world=new InfiniteWorld(2718);
  for(const kind of SPACE_KINDS){
    const ship=new SPACE_CLASSES[kind]('vessel',-2,-2,41);
    ship.heading=.7;ship.state='open';ship.altitude=0;
    const surface=(d:number)=>boardingHeight(world,ship,
      ship.x+d*Math.cos(ship.heading),ship.y+d*Math.sin(ship.heading));
    const deck=surface(AIRLOCK.threshold),foot=surface(AIRLOCK.foot-1e-9);
    assert.ok(Math.abs(deck-supportZ(world,ship.x,ship.y)-AIRLOCK.deck)<1e-8);
    assert.ok(Math.abs((deck+foot)/2-surface((AIRLOCK.foot+AIRLOCK.threshold)/2))<1e-8);
    const hull=openHull(kind,0);
    for(let i=0;i<hull.vertices.length;i+=12){
      const x=hull.vertices[i]!,y=hull.vertices[i+1]!,z=hull.vertices[i+2]!;
      assert.ok(x<=AIRLOCK.bulkhead+1e-7||Math.abs(y)>=AIRLOCK.halfWidth-1e-7||
        z<=AIRLOCK.deck+1e-7||z>=AIRLOCK.deck+AIRLOCK.headroom-1e-7);
    }
    const outbound=new Set<string>(),inbound=new Set<string>();
    const env={...dry,canMove:(x:number,y:number)=>Math.hypot(x-ship.x,y-ship.y)>ship.radius+.03};
    for(let i=0;i<80*60;i++){
      ship.update(dt,env);
      for(const c of ship.crew){
        const d=rampStation(c.x,c.y,ship.x,ship.y,ship.heading);
        assert.ok(Math.hypot(c.x-c.previous.x,c.y-c.previous.y)<=dt*.25);
        if(c.state==='aboard')assert.ok(d<AIRLOCK.bulkhead);
        if(d<AIRLOCK.threshold+.035||d>AIRLOCK.foot-.035)continue;
        assert.ok(Math.abs(rampStation(c.x,c.y,ship.x,ship.y,ship.heading+Math.PI/2))<.016);
        if(c.state==='exit')outbound.add(c.id);
        if(c.state==='ascend'&&!inbound.has(c.id)){
          inbound.add(c.id);
          const restored=jungleAgents.decode(jungleAgents.encode([ship]))[0] as SpacecraftAgent;
          assert.deepEqual(restored.crew.map(c=>c.presentation(.4)),ship.crew.map(c=>c.presentation(.4)));
        }
      }
      if((ship.state as string)==='close')break;
    }
    assert.equal(ship.state,'close');
    assert.equal(outbound.size,ship.crew.length);
    assert.deepEqual(inbound,outbound);
  }
});
