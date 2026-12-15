/** Check painter order and attachment during wind without loading the full atlas. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { sortCommands, type DrawCommand } from '../src/iso/render';
import { drawForestDetail } from '../src/jungle/forest-detail';
import type { Crown } from '../src/jungle/forest-light';
import { InfiniteWorld } from '../src/jungle/infinite';
import type { AtlasManifest, Sprite } from '../src/jungle/scene';

/** Only the two independently trimmed stem masks need their real registration. */
function mask(width: number, height: number, x: number, y: number, scale = 1): Sprite {
  return { width: width * scale, height: height * scale, anchor: [x, y], frames: [{ x: 0, y: 0, width, height }] };
}

const atlas: AtlasManifest = {
  version: 1, width: 256, height: 192, sprites: {
    'stream-bough': mask(222, 156, 48, 142),
    'patch-grove-1-1-base': mask(44, 56, 21.6, 156.6, 1.8),
    'patch-grove-2-1-base': mask(52, 41, 86.4, 147.6, 1.8),
    'patch-grove-1-1-leaves': mask(54, 62, 28.8, 167.4, 1.8),
    'patch-grove-2-1-leaves': mask(61, 57, 97.2, 172.8, 1.8),
    'accent-low-fern': mask(27, 22, 13, 21), 'accent-broadleaf': mask(50, 42, 25, 41),
  },
};
for (let i = 0; i < 4; i++) atlas.sprites['vine-' + i] = mask(22, 38 + i * 3, 12, 70);

test('raised crowns overlap their host and roots keep their depth across wind and pan', () => {
  const world = new InfiniteWorld(2718);
  const draw = (tree: Crown, time: number, pan = 0) => {
    const commands: DrawCommand[] = [];
    const screen = () => ({ x: 160 + pan, y: 300 });
    drawForestDetail({ world, atlas, commands, width: 320, height: 320, screen, time, scale: 1 }, [tree]);
    return sortCommands(commands);
  };

  const stems = new Set<number>();
  for (let x = -100; x < 0; x++) {
    const tree = { id: 'arrangement:' + x, x, y: -2.25, height: 110, radius: 42 };
    const first = draw(tree, 0);
    const stem = first.find(c => c.id.startsWith('0-canopy-base/'));
    if (!stem) continue;
    stems.add(stem.region!.width);
    const root = first.find(c => c.id.startsWith('z-roots/'))!;
    assert.ok(first.every(c => c.depth === tree.x + tree.y && c.layer === 2));
    assert.ok(stem.id.localeCompare(tree.id) < 0 && root.id.localeCompare(tree.id) > 0);
    assert.ok(stem.y < 300 - tree.height && stem.y + stem.height > 300 - tree.height * .8);
    assert.ok(root.y < 300 && root.y + root.height > 300);
    const later = draw(tree, 2);
    assert.deepEqual(later.find(c => c.id === root.id), root);
    assert.notEqual(later.find(c => c.id === stem.id)!.x, stem.x);
    assert.deepEqual(draw(tree, 0, -500), []);
    assert.deepEqual(draw(tree, 0), first);
  }
  assert.equal(stems.size, 2);
});
