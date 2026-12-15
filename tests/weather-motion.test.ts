/** Check world-space wind, rain load and light without decoding atlas pixels. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { project } from '../src/iso/math';
import { drawForestDetail } from '../src/jungle/forest-detail';
import { drawForestLight, forestCrowns, type ForestView } from '../src/jungle/forest-light';
import { TILE } from '../src/jungle/geometry';
import { InfiniteWorld } from '../src/jungle/infinite';
import { cameraBounds } from '../src/jungle/infinite-scene';
import { drawReflections } from '../src/jungle/reflections';
import type { AtlasManifest, Sprite } from '../src/jungle/scene';
import { boughTip, composeStream } from '../src/jungle/stream-scene';
import { LEAF_TIP, streamBoughs } from '../src/jungle/stream-study';

/** Registration and dimensions suffice for checking the actual draw commands. */
const mask: Sprite = { width: 22, height: 40, anchor: [12, 70], frames: [{ x: 0, y: 0, width: 22, height: 40 }] };
const atlas: AtlasManifest = {
  version: 1, width: 256, height: 192, sprites: {
    'stream-bough': { width: 222, height: 156, anchor: [48, 142], frames: [{ x: 0, y: 0, width: 222, height: 156 }] },
    'stream-light': mask, 'stream-shade': mask, shadow: mask, 'volcano-smoke': mask,
    'vine-0': mask, 'vine-1': mask, 'vine-2': mask, 'vine-3': mask,
  },
};

/** A relative projection for stationary samples of the review shower. */
function scene(cameraX: number, cameraY: number): ForestView {
  const world = new InfiniteWorld(2718);
  const camera = { cameraX, cameraY, width: 960, height: 540, zoom: 1.4, pixelRatio: 1, grid: false };
  world.ensure(cameraBounds(camera));
  world.climate.review();
  const scale = 1.26;
  const screen = (x: number, y: number) => {
    const p = project({ x: x - cameraX, y: y - cameraY }, TILE);
    return { x: 480 + p.x * scale, y: 270 + (p.y - world.heightAt(x, y)) * scale };
  };
  return { world, atlas, screen, scale, width: 960, height: 540, commands: [], time: 0 };
}

test('wet branches sag with fixed feet and an attached drop on either bank', () => {
  for (const view of [scene(-99.73, 81.34), scene(-18.90, .97)]) {
    const branch = streamBoughs(view.world)[0]!;
    const sample = (time: number) => {
      view.time = time;
      view.commands = [];
      composeStream(view);
      const [a, b, c] = view.commands.find(v => v.id === 'bough/' + branch.path.id)!.corners!;
      const tip = boughTip(view, branch);
      for (const [dx, dy, target] of [[0, 0, view.screen(branch.root.x, branch.root.y)], [LEAF_TIP.x, LEAF_TIP.y, tip]] as const) {
        const u = (48 + dx) / 222, v = (142 + dy) / 156;
        assert.ok(Math.abs(a.x + (b.x - a.x) * (branch.flip ? 1 - u : u) + (c.x - a.x) * v - target.x) < 1e-8);
        assert.ok(Math.abs(a.y + (c.y - a.y) * v - target.y) < 1e-8);
      }
      const light = view.commands.find(v => v.id === 'glade/' + branch.path.id)?.color[3] ?? 0;
      return { tip, light };
    };
    const dry = sample(4), dim = sample(7), wet = sample(10);
    assert.ok(dry.light > dim.light && dim.light > wet.light && wet.light === 0);
    assert.ok(wet.tip.y > dry.tip.y + 5 && sample(18).tip.y > dry.tip.y);
    assert.deepEqual(sample(4), dry);
  }
});

test('a vine trails its crown and the shadow, then settles as bank mist thins', () => {
  const view = scene(-99.73, 81.34);
  const tree = forestCrowns(view.world).find(c => c.id === 'arrangement:-26:20:3:0')!;
  const sample = (time: number) => {
    view.time = time;
    view.commands = [];
    drawForestDetail(view, [tree]);
    drawForestLight(view, [tree]);
    const vine = view.commands.find(c => c.id.startsWith('0-vine/'))!.corners!;
    const shadow = view.commands.find(c => c.id.startsWith('canopy/'))!;
    const mist = view.commands.filter(c => c.id.startsWith('mist/')).reduce((sum, m) => sum + m.color[3], 0);
    return { time, tip: vine[2].x, attachment: vine[0].x, shade: shadow.x, mist };
  };
  const samples = Array.from({ length: 121 }, (_, i) => sample(12 + i / 10));
  const peak = (key: 'tip' | 'attachment' | 'shade') => samples.reduce((a, b) => a[key] > b[key] ? a : b);
  assert.ok(peak('tip').time - peak('attachment').time > .15);
  assert.ok(Math.abs(peak('shade').time - peak('attachment').time) < .5);
  assert.ok(peak('tip').tip - sample(24).tip > 2);
  assert.ok(sample(17).mist > sample(36).mist);
  assert.deepEqual(sample(12), samples[0]);
});

test('cloud cover dims reflected sky and softens foliage without moving the wet mask', () => {
  const view = scene(-99.73, 81.34);
  view.time = 10;
  const sample = () => {
    view.commands = [];
    drawReflections(view, forestCrowns(view.world), true);
    return view.commands;
  };
  const rainy = sample();
  view.world.climate.set('sun');
  const sunny = new Map(sample().map(s => [s.id, s]));
  assert.ok(rainy.some(s => s.region) && rainy.some(s => !s.region));
  for (const dim of rainy) {
    const bright = sunny.get(dim.id)!;
    assert.deepEqual({ ...dim, color: bright.color }, bright);
    assert.ok(dim.color[3] < bright.color[3]);
  }
});
