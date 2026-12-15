/** Placement, motion and audiovisual synchronization for the optional stream camera. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { CONFIG } from '../src/config';
import { InfiniteWorld } from '../src/jungle/infinite';
import { cameraBounds, composeInfinite } from '../src/jungle/infinite-scene';
import type { AtlasManifest } from '../src/jungle/scene';
import { sampleStream, streamBoughs, streamDrops, streamGust } from '../src/jungle/stream-study';
import { TerrainKind } from '../src/jungle/terrain';

/** The two reaches need opposite orientations and have different tree cover. */
const view = { width: 960, height: 540, pixelRatio: 1, zoom: 1.4, grid: false, cameraX: -99.73, cameraY: 81.34 };
const other = { ...view, cameraX: -18.90, cameraY: .97 };

test('boughs reach open water from dry land and stay put across negative chunk revisits', () => {
  const world = new InfiniteWorld(2718);
  for (const camera of [view, other]) {
    world.ensure(cameraBounds(camera));
    const bough = streamBoughs(world)[0]!;
    assert.ok(bough);
    const { root, water } = bough;
    assert.equal(bough.flip, camera === other);
    assert.ok(world.tileAt(root.x, root.y)!.materialAt(root.x, root.y) < TerrainKind.Shallow);
    assert.ok(world.tileAt(water.x, water.y)!.materialAt(water.x, water.y) >= TerrainKind.Shallow);
    world.ensure(cameraBounds({ ...camera, cameraX: 12, cameraY: -10 }));
    world.ensure(cameraBounds(camera));
    assert.deepEqual(streamBoughs(world)[0], bough);
  }
  const dry = new InfiniteWorld(2718, 'rainforest', undefined, { water: 0 });
  dry.ensure(cameraBounds(view));
  assert.deepEqual(streamBoughs(dry), []);
  assert.equal(sampleStream(dry, view.cameraX, view.cameraY, 10).water, 0);
});

test('the river grows quieter and switches ears as the listener crosses either bend', () => {
  const world = new InfiniteWorld(2718);
  for (const camera of [view, other]) {
    world.ensure(cameraBounds(camera));
    // A horizontal move in the isometric projection changes x and y in opposite directions.
    const listen = (d: number) => sampleStream(world, camera.cameraX + d, camera.cameraY - d, 0);
    const left = listen(-3), middle = listen(0), right = listen(3);
    assert.ok(left.water > 0 && left.water < middle.water);
    assert.ok(right.water > 0 && right.water < middle.water);
    assert.ok(left.waterPan > 0 && right.waterPan < 0);
    assert.ok(Math.abs(middle.waterPan) < .05);
  }
});

test('wind travels from left to right, with a quiet interval between gusts', () => {
  const samples = Array.from({ length: 180 }, (_, i) => streamGust(2718, -1, 1, i / 10));
  assert.ok(Math.max(...samples) > .6 && Math.min(...samples) === 0);
  samples.forEach((value, i) => {
    const right = streamGust(2718, 1, -1, i / 10 + 1.76);
    assert.ok(Math.abs(value - right) < 1e-10);
  });
});

test('the same impact drives a falling bead, one expanding ring and the sound window', async () => {
  const atlas: AtlasManifest = JSON.parse(await readFile('public/assets/jungle.json', 'utf8'));
  const world = new InfiniteWorld(2718);
  world.ensure(cameraBounds(view));
  const bough = streamBoughs(world)[0]!;
  const drops = Array.from({ length: CONFIG.streamStudy.dripInterval + 1 }, (_, t) => streamDrops(bough, t)).flat();
  const first = drops[0]!;
  assert.ok(first);
  const commands = (time: number, study = true) => {
    world.time = world.previousTime = time;
    return composeInfinite(world, atlas, view, 1, 1, study).commands;
  };
  const before = commands(first.time - .1);
  assert.equal(before.filter(c => c.id === first.id).length, 1);
  assert.equal(before.filter(c => c.id.includes('/ring/')).length, 0);
  const impact = commands(first.time);
  assert.ok(!impact.some(c => c.id === first.id));
  assert.ok(impact.some(c => c.id === first.id + '/ring/0'));
  assert.deepEqual(sampleStream(world, view.cameraX, view.cameraY, first.time).impacts, [first]);
  const ring = commands(first.time + .5).filter(c => c.id.includes('/ring/'));
  assert.ok(ring.length > 10 && ring.every(c => c.id.startsWith(first.id + '/ring/')));
  assert.ok(!commands(first.time + 2).some(c => c.id.startsWith(first.id)));
  assert.ok(!commands(first.time, false).some(c => c.id.startsWith('bough/') || c.id.includes('/ring/')));

  const shade = (time: number) => commands(time).find(c => c.id === 'crown/' + bough.path.id)!;
  const still = shade(10);
  assert.ok(still);
  assert.deepEqual(shade(10), still);
  assert.notEqual(shade(18).x, still.x);
  assert.deepEqual(commands(first.time), impact, 'rendering is independent of the previous sample');
});
