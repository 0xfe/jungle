/** Full live scene checks without the browser, packed manifest or source paintings. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Frame3D } from '../src/iso/three/scene';
import { InfiniteWorld } from '../src/jungle/infinite';
import { composeWorld } from '../src/jungle/three/world';
import { orbitBounds } from '../src/jungle/three/camera';
import { drawLandmarks } from '../src/jungle/three/landmarks';
import { QuietVisit } from '../src/jungle/visit';
import { SPACE_CLASSES } from '../src/jungle/agents/spacecraft';

const camera={width:960,height:540,scale:171,x:-99.73,y:81.34,yaw:0,pitch:Math.PI/6};

test('a paused bend reuses indexed terrain and articulated instances without advancing the clock',()=>{
  const world=new InfiniteWorld(2718),frame=new Frame3D(camera);
  world.ensure(orbitBounds(camera));world.update(1/60);
  const time=world.time;
  function snapshot(){
    composeWorld(frame,world,camera,.25,undefined,true);
    const counts=new Map<string,number>();
    for(const group of frame.batches.values())for(const b of group.values())if(b.count){
      assert.ok(b.data.subarray(0,b.count*16).every(Number.isFinite));
      counts.set(b.material,(counts.get(b.material)??0)+b.count);
    }
    return counts;
  }
  const a=snapshot(),n=frame.triangles;
  for(const key of ['ground','water','leaf','bark','solid'])assert.ok(a.has(key),key);
  assert.deepEqual(snapshot(),a);
  assert.equal(world.time,time);
  frame.reduced=true;snapshot();
  assert.ok(frame.triangles<n);
});

test('all three visiting hulls respect quiet invitations and have separate ramp geometry',()=>{
  for(const type of ['saucer','lander','scout'] as const){
    const world=new InfiniteWorld(2718),frame=new Frame3D(camera);
    const quiet=new QuietVisit(),ship=new SPACE_CLASSES[type]('test',camera.x,camera.y,81);
    world.ensure(orbitBounds(camera));world.agents=[ship];ship.state='explore';ship.altitude=0;
    drawLandmarks(frame,world,1,quiet);assert.equal(frame.instances,0);
    quiet.invite(ship);drawLandmarks(frame,world,1,quiet);
    const triangles=frame.triangles;assert.ok(triangles>100);
    frame.begin(camera,0);ship.hatch=1;drawLandmarks(frame,world,1,quiet);
    assert.ok(frame.triangles>triangles);
  }
});
