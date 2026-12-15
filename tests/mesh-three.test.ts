/** Real-time geometry and projection invariants. No DOM, atlas or GPU required. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { cylinder, Geometry, sphere } from '../src/iso/three/geometry';
import { Frame3D, groundDelta } from '../src/iso/three/scene';
import { moveOrbit, orbitBounds, orbitCamera } from '../src/jungle/three/camera';
import { cameraScale } from '../src/jungle/infinite-scene';
import { CONFIG } from '../src/config';

const view={width:960,height:540,cameraX:-4.2,cameraY:-5.8,zoom:1,pixelRatio:1,grid:false};
const camera=orbitCamera(view,0,Math.PI/6);
function near(a:number,b:number){assert.ok(Math.abs(a-b)<1e-6,`${a} ≠ ${b}`);}

test('classic isometric framing and rotated two-finger zoom keep their ground anchor',()=>{
  const scale=cameraScale(view);
  const delta=groundDelta(camera,96*scale,48*scale);
  near(delta.x,1);near(delta.y,0);
  for(const yaw of [-1.4,0,Math.PI/2,Math.PI]){
    const v={...view},start={x:110,y:178},end={x:278,y:390};
    const from=orbitCamera(v,yaw,.9);
    v.zoom=3.5;
    const to=orbitCamera(v,yaw,.9);
    moveOrbit(v,from,to,start,end);
    const a=groundDelta(from,start.x-v.width/2,start.y-v.height/2);
    const b=groundDelta(to,end.x-v.width/2,end.y-v.height/2);
    near(from.x+a.x,v.cameraX+b.x);near(from.y+a.y,v.cameraY+b.y);
  }
});

test('the projected ground fits the active chunk cap on ultra-wide and portrait displays',()=>{
  for(const width of [320,1600,8128])for(const height of [600,3900])for(let i=0;i<18;i++){
    const v={...view,width,height,zoom:.65};
    const c=orbitCamera(v,i*.31,25*Math.PI/180);
    const {minX,maxX,minY,maxY}=orbitBounds(c);
    const chunks=(a:number,b:number)=>Math.floor(b/4)-Math.floor(a/4)+1;
    assert.ok(chunks(minX,maxX)*chunks(minY,maxY)<=CONFIG.world.maxActiveChunks);
    for(const x of [-width/2,width/2])for(const y of [-height/2,height/2]){
      const d=groundDelta(c,x,y);
      assert.ok(c.x+d.x>=minX&&c.x+d.x<=maxX&&c.y+d.y>=minY&&c.y+d.y<=maxY);
    }
  }
});

test('unit primitives have finite, indexed triangles and share storage across draws',()=>{
  assert.equal(sphere(8),sphere(8));
  assert.equal(cylinder(6,.52),cylinder(6,.5));
  for(const g of [sphere(8),sphere(5),cylinder(6,0),cylinder(8,1)]){
    assert.ok(g.vertices.every(Number.isFinite));
    assert.equal(g.indices.length%3,0);
    assert.ok(g.indices.every(i=>i>=0&&i<g.vertices.length/12));
  }
});

test('a bone spans both anchors even at large signed coordinates and retires offscreen',()=>{
  const frame=new Frame3D({...camera,x:-1e8,y:1e8});
  frame.limb([frame.x+.12,frame.y,.2],[frame.x-.8,frame.y+1.5,1.5],.06,0x773399);
  const batch=frame.batches.get(cylinder(7,1))!.get('solid')!;
  const d=batch.data;
  near(d[9]!,.12);near(d[6]!+d[9]!,-.8);near(d[7]!+d[10]!,1.5);near(d[8]!+d[11]!,1.5);
  assert.equal(batch.count,1);
  for(let i=0;i<20;i++){
    frame.begin(camera,i);
    const g=new Geometry();
    g.tri([0,0,0],[0,1,0],[1,1,0]);
    frame.add(g,[i,0,0]);
    assert.ok(frame.batches.size<=2);
    assert.equal(frame.triangles,1);
  }
});

test('transparent runs never merge across another material',()=>{
  const scene=new Frame3D(camera);
  for(const material of ['rain','mist','mist','rain'] as const)scene.add(sphere(4),[0,0,0],undefined,undefined,0xffffff,material);
  assert.deepEqual(scene.transparent.map(x=>[x.batch.material,x.start,x.count]),
    [['rain',0,1],['mist',0,2],['rain',1,1]]);
  scene.begin(camera,0);
  assert.equal(scene.transparent.length,0);
});
