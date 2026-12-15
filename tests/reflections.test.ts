/** Exercise water marks against the real signed terrain without preparing artwork. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { project, unproject } from '../src/iso/math';
import { forestCrowns, type ForestView } from '../src/jungle/forest-light';
import { TILE } from '../src/jungle/geometry';
import { InfiniteWorld } from '../src/jungle/infinite';
import { cameraBounds, cameraScale } from '../src/jungle/infinite-scene';
import { drawReflections } from '../src/jungle/reflections';
import type { AtlasManifest } from '../src/jungle/scene';
import { TerrainKind } from '../src/jungle/terrain';

/** The mask size and anchor are the only asset metadata needed for this test. */
const atlas: AtlasManifest = {
  version: 1, width: 128, height: 80, sprites: {
    'stream-shade': { width: 128, height: 80, anchor: [64, 40], frames: [{ x: 0, y: 0, width: 128, height: 80 }] },
  },
};

/** A tree-lined bend and the open bank with a single hanging bough. */
const bend = { width: 960, height: 540, pixelRatio: 1, zoom: 1.4, grid: false, cameraX: -18.9, cameraY: .97 };
const open = { ...bend, cameraX: -99.73, cameraY: 81.34 };

/** Keep the real elevation correction in the camera transform, including at banks. */
function draw(world: InfiniteWorld, camera: typeof bend, time = 0, study = false) {
  world.ensure(cameraBounds(camera));
  const { width, height, cameraX, cameraY } = camera;
  const scale = cameraScale(camera);
  const screen = (x: number, y: number) => {
    const p = project({ x: x - cameraX, y: y - cameraY }, TILE);
    return { x: width / 2 + p.x * scale, y: height / 2 + (p.y - world.heightAt(x, y)) * scale };
  };
  const view: ForestView = { world, atlas, screen, commands: [], width, height, scale, time };
  drawReflections(view, forestCrowns(world), study);
  return view.commands;
}

test('crown fragments and sky stay over open water below the floating debris', () => {
  const world = new InfiniteWorld(2718);
  const marks = draw(world, bend);
  assert.ok(marks.some(s => s.region) && marks.some(s => !s.region));
  const crowns = forestCrowns(world);
  const scale = cameraScale(bend);
  for (const s of marks) {
    assert.ok(s.layer > .3 && s.layer < 1.2);
    if (s.region) assert.ok(crowns.some(c => s.id.startsWith('reflection/' + c.id + '/')));
    // Invert screen X and ground depth to recover the center even on a sloping tile.
    const diff = bend.cameraX - bend.cameraY + (2 * s.x + s.width - bend.width) / (scale * TILE.width);
    for (const u of [-.5, 0, .5]) for (const v of [-.5, 0, .5]) {
      const offset = unproject({ x: s.width * u / scale, y: s.height * v / scale }, TILE);
      const x = (s.depth + diff) / 2 + offset.x, y = (s.depth - diff) / 2 + offset.y;
      assert.equal(world.tileAt(x, y)?.materialAt(x, y), TerrainKind.Deep, s.id);
    }
  }
});

test('ripples vary in place, follow a pan and regenerate on a negative chunk revisit', () => {
  const world = new InfiniteWorld(2718);
  const first = draw(world, bend);
  const center = first.find(s => s.region && s.x > 150 && s.x < 800)!;
  const later = draw(world, bend, 2).find(s => s.id === center.id)!;
  assert.notEqual(later.width, center.width);
  assert.equal(later.depth, center.depth);
  assert.ok(Math.abs(later.x + later.width / 2 - center.x - center.width / 2) < 1e-8);
  const pan = draw(world, { ...bend, cameraX: bend.cameraX + .5, cameraY: bend.cameraY - .5 });
  const moved = pan.find(s => s.id === center.id)!;
  assert.ok(Math.abs(center.x - moved.x - TILE.width / 2 * cameraScale(bend)) < 1e-8);
  assert.equal(moved.y, center.y);
  draw(world, open);
  assert.deepEqual(draw(world, bend), first);
});

test('only study mode reflects the hanging leaves and dry worlds have no water marks', () => {
  const world = new InfiniteWorld(2718);
  const normal = draw(world, open);
  const study = draw(world, open, 0, true);
  const base = 'reflection/bough/';
  assert.ok(study.some(s => s.id.startsWith(base)));
  assert.deepEqual(study.filter(s => !s.id.startsWith(base)), normal);
  assert.deepEqual(draw(world, open), normal);
  const dry = new InfiniteWorld(2718, 'rainforest', undefined, { water: 0 });
  assert.deepEqual(draw(dry, open, 0, true), []);
});
