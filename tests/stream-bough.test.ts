/** Verify stream-bough art and the emitter's registration in the packed atlas. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { bakeStreamBough } from '../scripts/art/stream-bough';
import { packAtlas } from '../src/iso/bake/atlas';
import { LEAF_TIP } from '../src/jungle/stream-study';

test('the stream tree bakes identically with one pose and a transparent outer margin', () => {
  const tree = bakeStreamBough();
  assert.deepEqual(bakeStreamBough(), tree);
  assert.equal(tree.frames.length, 1);
  const { width, height, data } = tree.frames[0]!;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        assert.equal(data[(y * width + x) * 4 + 3], 0, 'silhouette touches the frame');
      }
    }
  }
});

test('atlas trimming leaves the drip attached to a leaf with open water below', () => {
  const { image, manifest } = packAtlas([bakeStreamBough()], 256, 192);
  const tree = manifest.sprites['stream-bough']!;
  const region = tree.frames[0]!;
  const x = region.x + tree.anchor[0], y = region.y + tree.anchor[1];
  const alpha = (dx: number, dy: number) => image.data[((y + dy) * image.width + x + dx) * 4 + 3];
  assert.equal(alpha(0, 0), 255, 'ground anchor should lie on wood');
  assert.equal(alpha(LEAF_TIP.x, LEAF_TIP.y), 255, 'tip should lie on the foliage');
  for (let dy = LEAF_TIP.y + 1; dy <= 0; dy++) {
    assert.equal(alpha(LEAF_TIP.x, dy), 0, 'falling drop would be hidden by the tree');
  }
});
