/** Verify WebGL triangle order directly in Node, including the 16-bit batch boundary. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { FLOATS_PER_QUAD, QUADS_PER_BATCH, quadIndices, writeQuads } from '../src/iso/batch';
import { spriteRegion, type DrawCommand } from '../src/iso/render';

test('indexed quads preserve both triangles, UV overrides, flip and painter order', () => {
  const c: DrawCommand = { id:'leaf', x:0, y:0, width:10, height:20, layer:2, depth:3,
    region:{ x:8, y:0, width:8, height:8 }, color:[255,0,0,128], flip:true,
    uvCorners:[{x:0,y:.25},{x:1,y:.25},{x:0,y:.75},{x:1,y:.75}] };
  const out = new Float32Array(2 * FLOATS_PER_QUAD);
  assert.equal(writeQuads([c,{...c,x:30}], 16, 8, out), 64);
  const vertices = [...quadIndices(2)].map(i => [...out.slice(i*8, i*8+4)]);
  assert.deepEqual(vertices.slice(0,6), [[0,0,1,.25],[10,0,.5,.25],[0,20,1,.75],
    [0,20,1,.75],[10,0,.5,.25],[10,20,.5,.75]]);
  assert.ok(vertices.slice(6).every(v=>v[0]! >= 30));
  assert.throws(()=>writeQuads([c],16,8,new Float32Array(31)), /too small/);
});

test('indices fit a WebGL 1 page and reject oversized buffers before wrapping', () => {
  assert.equal(quadIndices(0).length, 0);
  const page = quadIndices(QUADS_PER_BATCH);
  assert.equal(page.at(-1), 4 * QUADS_PER_BATCH - 1);
  assert.ok(page.at(-1)! < 65535);
  assert.throws(()=>quadIndices(QUADS_PER_BATCH + 1), RangeError);
});

test('reverse and pre-roll phases select real regions, including compact timelines', () => {
  const a = { x:1, y:1, width:2, height:2 }, b = { ...a, x:4 };
  const frames = [a,b];
  assert.equal(spriteRegion({ frames }, -3), b);
  assert.equal(spriteRegion({ frames, frameIndices:[0,1,0] }, -2), b);
});
