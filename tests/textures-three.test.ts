/** Verify complete repeatable surface data and the exact allocation without a GPU. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { surfacePixels, surfaces, textureSide, textureBytes } from '../src/iso/three/textures';
import { surfaceGLSL } from '../src/iso/three/finish';

test('all material layers are distinct, deterministic and bounded with every mip level',()=>{
  const pixels=surfacePixels(), span=textureSide*textureSide*4;
  assert.deepEqual(surfacePixels(),pixels);
  assert.equal(pixels.length,span*surfaces.length);
  assert.equal(new Set(surfaces).size,surfaces.length);
  let mipBytes=0;
  for(let size=textureSide;size>=1;size/=2)mipBytes+=size*size*4;
  assert.equal(textureBytes,mipBytes*surfaces.length);
  assert.ok(textureBytes<6*1024*1024);
  const layers:Uint8Array[]=[];
  for(const [index,name] of surfaces.entries()){
    const layer=pixels.subarray(index*span,(index+1)*span);
    assert.ok(surfaceGLSL.includes('const float map_'+name+'='+index+'.;'));
    for(const earlier of layers)assert.notDeepEqual(layer,earlier);
    layers.push(layer);
    // A flat middle-gray fallback or missing slope channel would lose the relief.
    for(let channel=0;channel<4;channel++){
      let low=255,high=0;
      for(let i=channel;i<span;i+=4){low=Math.min(low,layer[i]!);high=Math.max(high,layer[i]!);}
      assert.ok(high-low>32,name+' channel '+channel);
    }
  }
});

test('normal slopes across each wrap come from the opposite edge of that same layer',()=>{
  const pixels=surfacePixels();
  const side=textureSide, step=side*side*4;
  const slope=(before:number,after:number)=>Math.max(0,Math.min(255,128+before-after));
  for(let offset=0;offset<pixels.length;offset+=step){
    const sample=(x:number,y:number,channel=0)=>pixels[offset+4*(y*side+x)+channel]!;
    for(let i=0;i<side;i++){
      assert.equal(sample(0,i,2),slope(sample(side-1,i),sample(1,i)));
      assert.equal(sample(i,0,3),slope(sample(i,side-1),sample(i,1)));
    }
  }
});
