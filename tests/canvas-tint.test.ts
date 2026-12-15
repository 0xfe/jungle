/** Compare direct Canvas texel spans against the headless sampler, without a DOM. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { drawTiny, usesTintCache } from '../src/iso/canvas';
import { MemoryRenderer, WHITE, type DrawCommand } from '../src/iso/render';

test('2×2 tinted fragments match nearest sampling through downscaling, flips and subpixel pans', () => {
  const atlas = { width: 3, height: 2, data: Uint8Array.from([
    0,0,0,0, 180,30,24,255, 90,70,230,128,
    0,0,0,0, 50,80,77,0, 145,92,210,255,
  ]) };
  const renderer = new MemoryRenderer(atlas);
  for (const flip of [false, true]) for (const size of [.65, 2, 4.5, 6]) for (const x of [-.75, 0, .5, 1.25]) {
    const c: DrawCommand = { id: 'piece', layer: 2, depth: 0, x, y: 1.25, width: size, height: size, flip,
      region: { x: 1, y: 0, width: 2, height: 2 }, color: [173, 231, 211, 255] };
    assert.ok(!usesTintCache(c));
    assert.ok(usesTintCache({ ...c, region: { ...c.region!, width: 3 } }));
    assert.ok(!usesTintCache({ ...c, color: WHITE }));
    const pixels = new Uint8Array(8 * 8 * 4);
    drawTiny(atlas, c, {
      fillStyle: '',
      fillRect(left, top, width, height) {
        const [r, g, b, a] = String(this.fillStyle).slice(5, -1).split(',').map(Number);
        for (let j = top; j < top + height; j++) for (let i = Math.max(0, left); i < left + width; i++) {
          const offset = (j * 8 + i) * 4;
          assert.equal(pixels[offset + 3], 0, 'texels must never overlap');
          pixels.set([r!, g!, b!, Math.round(a! * 255)], offset);
        }
      },
    });
    renderer.render({ width: 8, height: 8, clear: [0, 0, 0, 0], commands: [c] });
    assert.deepEqual(pixels, renderer.pixels.data);
  }
});
