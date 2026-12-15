/** The opening should frame the real streamed world without changing its contents. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { CONFIG } from '../src/config';
import { project } from '../src/iso/math';
import { LandscapePatchAgent } from '../src/jungle/agents';
import { TILE } from '../src/jungle/geometry';
import { InfiniteWorld } from '../src/jungle/infinite';
import { openingView } from '../src/jungle/opening';
import { treePerchHeight } from '../src/jungle/patches';
import { spacecraftCandidate } from '../src/jungle/space-sites';
import { CHUNK_SIZE, TerrainKind } from '../src/jungle/terrain';

test('scouting leaves the seed origin, stream and checkpoint untouched before and after travel', () => {
  const world = new InfiniteWorld(2718);
  const start = world.checkpoint(), home = openingView(world);
  assert.deepEqual(world.checkpoint(), start);
  assert.equal(world.active.size, 0);
  assert.equal(world.generated, 0);
  world.ensure({ minX: -19, minY: 26, maxX: -18, maxY: 27 });
  const away = world.checkpoint();
  assert.deepEqual(openingView(world), home);
  assert.deepEqual(world.checkpoint(), away);
});

test('selected banks have water, shelter and a clear center at signed coordinates', () => {
  for (const seed of [2718, 42, 71, 2026]) {
    const world = new InfiniteWorld(seed);
    const { x, y } = openingView(world);
    const cx = Math.floor(x / CHUNK_SIZE), cy = Math.floor(y / CHUNK_SIZE);
    assert.equal(spacecraftCandidate(cx, cy, seed, world.settings.animals, world.settings), undefined);
    world.ensure({ minX: x - 3, minY: y - 3, maxX: x + 4, maxY: y + 4 });
    const wet = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const;
    const count = wet.filter(([px, py]) => world.tileAt(px, py)!.materialAt(px, py) >= TerrainKind.Shallow).length;
    assert.ok(count > 0 && count < 4, 'both banks and water within one tile');
    const trunks = world.agents.flatMap(a => a instanceof LandscapePatchAgent ? a.supports : []);
    const sides = trunks.flatMap(tree => {
      const p = project({ x: tree.x - x, y: tree.y - y }, TILE);
      return p.y < -35 || p.y > treePerchHeight(tree) + 90 ? [] : [Math.abs(p.x)];
    });
    assert.ok(sides.some(distance => distance < 225), 'sheltered even at portrait width');
    assert.ok(sides.every(distance => distance >= 75), 'no crown across the middle');
  }
});

test('dry and sparse visits stay bounded and empty landscapes fall back to the origin', () => {
  for (const settings of [{ water: 0 }, { plants: 0 }, { plants: .01 }, { plants: 0, water: 0 }]) {
    const world = new InfiniteWorld(17, 'rainforest', undefined, settings);
    const view = openingView(world);
    const bound = (CONFIG.world.opening.searchRadius + .5) * CHUNK_SIZE;
    assert.ok(Math.abs(view.x - world.origin.x) <= bound && Math.abs(view.y - world.origin.y) <= bound);
    assert.deepEqual(openingView(world), view);
    if (settings.water === 0 && settings.plants === 0) assert.deepEqual(view, world.origin);
  }
});
