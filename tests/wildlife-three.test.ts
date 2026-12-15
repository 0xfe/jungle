/** Browser-independent posing, draw batching, clearance and artist form regressions. */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { AgentEnvironment } from '../src/agents';
import { Frame3D, STRIDE } from '../src/iso/three/scene';
import type { Agent } from '../src/agents';
import {
  ALIEN_CLASSES, DeerAgent, ECO_CLASSES, JaguarAgent, OrangutanAgent, SPACE_CLASSES, ToucanAgent,
  ZEN_CLASSES, ZenGardenAgent, jungleAgents,
} from '../src/jungle/agents';
import { ANIMAL_FORMS } from '../src/jungle/animal-appearance';
import { actorsClear } from '../src/jungle/collisions';
import { SPACE_KINDS } from '../src/jungle/ecology';
import { InfiniteWorld } from '../src/jungle/infinite';
import { drawWildlife } from '../src/jungle/three/wildlife';
import { hoofOnSlope } from '../src/jungle/three/wildlife-deer';
import { Rig, supportZ } from '../src/jungle/three/wildlife-rig';
import { QuietVisit } from '../src/jungle/visit';

const camera={x:-4,y:1,scale:310,width:900,height:600,pitch:.5,yaw:.12};
const world=new InfiniteWorld(2718);
world.ensure({minX:-6,maxX:-2,minY:-1,maxY:3});

/** Snapshot live ranges only. Spare storage from a larger preceding pose isn't rendered. */
function sample(actor:Agent,scale=310,alpha=1,quiet?:QuietVisit) {
  const scene=new Frame3D({...camera,scale});
  world.agents=[actor];
  drawWildlife(scene,world,alpha,quiet);
  const values=Array.from(scene.batches.values()).flatMap(group=>[...group.values()].map(b=>b.data.slice(0,b.count*STRIDE)));
  for(const v of values)assert.ok(v.every(Number.isFinite),actor.kind);
  return {values,triangles:scene.triangles,instances:scene.instances};
}

test('live rigs cover all 77 authored wildlife forms in one continuous coordinate system',()=>{
  const kinds={deer:DeerAgent,toucan:ToucanAgent,jaguar:JaguarAgent,orangutan:OrangutanAgent,...ECO_CLASSES};
  let count=0;
  for(const [kind,n] of Object.entries(ANIMAL_FORMS)) {
    const C=kinds[kind as keyof typeof kinds];
    const variations=new Set<string>();
    for(let form=0;form<n;form++) {
      const a=new C(kind,-4,1,41);
      a.coat=form;
      a.juvenile=form===2;
      a.size=1;
      const before=jungleAgents.encode([a]);
      const frame=sample(a);
      variations.add(JSON.stringify(frame.values));
      assert.ok(frame.instances>=6,kind);
      assert.ok(frame.triangles>=100,kind);
      assert.deepEqual(before,jungleAgents.encode([a]),kind);
      count++;
    }
    assert.equal(variations.size,n,kind);
  }
  assert.equal(count,77);
});

test('pond residents and all three explorer crews respect invitations and visibility',()=>{
  const garden=new ZenGardenAgent('garden',-4,1,77,0);
  for(const C of Object.values(ZEN_CLASSES)) {
    const resident=new C('resident',-4,1,9);
    resident.visibility=1;
    garden.residents=[resident];
    assert.ok(sample(garden).instances>0,resident.kind);
    resident.visibility=0;
    assert.equal(sample(garden).instances,0);
  }
  for (const kind of SPACE_KINDS) {
    const ship=new SPACE_CLASSES[kind]('ship',-4,1,27);
    const explorer=new ALIEN_CLASSES[kind]('crew',-4,1,27);
    explorer.visibility=1;
    ship.crew=[explorer];
    const quiet=new QuietVisit();
    assert.equal(sample(ship,310,1,quiet).instances,0);
    quiet.invite(ship);
    assert.ok(sample(ship,310,1,quiet).instances>0);
  }
});

test('articulation interpolates sub-frame motion and follows a planted foot across a signed tile boundary',()=>{
  const a=new DeerAgent('buck',-4,1,8);
  a.state='walk';a.coat=0;a.size=1;a.heading=0;
  a.previous=a.sample();
  a.gait=.001;
  const start=sample(a,310,0);
  assert.notDeepEqual(start.values,sample(a,310,.5).values);
  assert.deepEqual(start.values,sample(a,310,0).values);
  assert.ok(start.triangles>sample(a,65,0).triangles);
  const r=new Rig(new Frame3D(camera),world,[-4,1,.11],0,.2,'walk',0,0,42);
  const [foot]=hoofOnSlope(r,[-.42,.21,.04],[-.44,.2,.38]);
  const [x,y,z]=r.point(foot);
  assert.ok(x< -4);
  assert.ok(Math.abs(z-.04*r.scale-supportZ(world,x,y))<1e-9);
});

test('two elevated capsules distinguish neck, overhead flight, grazing and lateral movement',()=>{
  const giraffe={id:'g',x:-4,y:0,speed:0,kind:'giraffe',heading:0,state:'rest'};
  const env:AgentEnvironment={
    time:0,canMove:()=>true,nearby:()=>[giraffe],
    sample:()=>({elevation:0,wind:1,light:1,moisture:.34,water:false}),
  };
  const bird={id:'bird',x:-3.59,y:0,kind:'toucan',heading:Math.PI,altitude:60};
  assert.equal(actorsClear(bird,env,-3.675,0),false);
  assert.ok(actorsClear({...bird,altitude:95},env,-3.675,0));
  assert.ok(actorsClear({...bird,y:.25},env,-3.675,.25));
  assert.equal(actorsClear({...bird,altitude:66},env,-3.675,0),false);
  giraffe.state='graze';
  assert.ok(actorsClear({...bird,altitude:66},env,-3.675,0));
  const hippo={id:'h',x:-4,y:0,speed:0,kind:'hippo',heading:0,state:'rest'};
  const duck={...bird,x:-3.49,altitude:20};
  const shore={...env,nearby:()=>[hippo]};
  assert.equal(actorsClear(duck,shore,-3.528,0),false);
  hippo.heading=Math.PI/2;
  assert.ok(actorsClear(duck,shore,-3.528,0));
});
