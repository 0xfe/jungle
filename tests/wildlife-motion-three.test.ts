/** Headless checks for live flight dynamics, transient poses and stance preservation. */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { AgentEnvironment } from '../src/agents';
import { MacawAgent, jungleAgents } from '../src/jungle/agents';
import { canopyBreeze } from '../src/jungle/flight';
import { liveWingPose } from '../src/jungle/three/wildlife-flight';
import { loadTransfer } from '../src/jungle/three/wildlife-mammals';
import { bodySurface, glance, twitch } from '../src/jungle/three/wildlife-rig';

test('steady perches, braking toes, asymmetric recovery and moving glide trim',()=>{
  for(const kind of ['macaw','seagull','toucan','hawk','parakeet','kingfisher','vulture'] as const){
    const rest=liveWingPose(kind,'rest',0,2);
    assert.equal(rest.open,0);
    assert.equal(rest.tuck,0);
    const launch=liveWingPose(kind,'takeoff',.56,2);
    assert.equal(launch.open,1);
    assert.ok(Math.abs(launch.stroke)>.1);
    const landing=liveWingPose(kind,'land',.8,2);
    assert.equal(landing.tuck,0);
    assert.ok(landing.open>0);
    const down=liveWingPose(kind,'travel',.12,2);
    const up=liveWingPose(kind,'travel',.64,2);
    assert.ok(down.stroke<-.6 && up.stroke>.19);
    assert.equal(down.recovery,0);
    assert.ok(up.recovery>.5);
    assert.notEqual(down.stroke,liveWingPose(kind,'travel',1.12,2.2).stroke);
    const glide=liveWingPose(kind,'travel',8,2);
    const later=liveWingPose(kind,'travel',8,2.47);
    assert.ok(Math.abs(glide.stroke)<1e-9 && Math.abs(later.stroke)<1e-9);
    assert.notEqual(glide.trim,later.trim);
  }
  assert.equal(liveWingPose('vulture','approach',4,1).open,1);
  assert.equal(liveWingPose('kingfisher','dive',0,1).open,0);
  assert.equal(liveWingPose('kingfisher','dive',1,1).open,0);
});

test('crosswind bends a signed flight route, banks into both turns and preserves touchdown',()=>{
  const env:AgentEnvironment={
    time:0,canMove:()=>true,nearby:()=>[],
    sample:()=>({water:false,light:1,wind:1,moisture:.5,elevation:0}),
  };
  const a=new MacawAgent('crossing',-4,-1,31);
  a.state='travel';a.heading=0;a.target={x:-1,y:-1};
  a.timer=30;a.altitude=a.targetAltitude=44;a.previous=a.sample();
  const banks:number[]=[];
  let lateral=0;
  for(let i=0;i<720;i++) {
    const copy=i===130?jungleAgents.decode(jungleAgents.encode([a]))[0]:undefined;
    a.update(1/60,env);
    const turn=(a.heading-a.previous.heading)*60;
    const pose=liveWingPose('macaw',a.state,a.gait,i/60,{turn,climb:0,speed:a.speed});
    banks.push(pose.bank);
    lateral=Math.max(lateral,Math.abs(a.y+1));
    if(copy){
      copy.update(1/60,env);
      assert.deepEqual(jungleAgents.encode([a]),jungleAgents.encode([copy]));
    }
    if(a.sample().state==='rest')break;
  }
  assert.ok(lateral>.035);
  assert.ok(Math.min(...banks)<-.05 && Math.max(...banks)>.05);
  assert.equal(a.state,'rest');
  assert.ok(Math.hypot(a.x+1,a.y+1)<.03);
  assert.equal(a.altitude,44);
  assert.ok(Math.abs(canopyBreeze(32,.18,1.08).yaw)===0);
});

test('load transfer alternates without disturbing resting poses and short gestures have quiet gaps',()=>{
  const left=loadTransfer('tiger','travel',0,true);
  const right=loadTransfer('tiger','travel',.5,true);
  assert.ok(left.sway*right.sway<0 && left.shoulder*right.shoulder<0);
  assert.ok(Math.abs(loadTransfer('tiger','stalk',0,true).lift)<Math.abs(left.lift));
  assert.ok(Math.abs(loadTransfer('elephant','rest',.13,false).sway)===0);
  const ticks=Array.from({length:720},(_,i)=>i/60);
  assert.ok(ticks.filter(t=>twitch(t,1)>.1).length<150);
  assert.ok(ticks.some(t=>twitch(t,1)>.95 && twitch(t,-1)<.02));
  assert.ok(ticks.some(t=>Math.abs(glance(t))>.6));
  assert.ok(ticks.filter(t=>glance(t)===0).length>350);
  assert.deepEqual(['toucan','koi','hippo','deer','monk'].map(bodySurface),['feather','scale','hide','fur','cloth']);
});
