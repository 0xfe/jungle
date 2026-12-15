/** Ensure the live crater's surface stays registered to the simulation hazard. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Frame3D } from '../src/iso/three/scene';
import type { Geometry } from '../src/iso/three/geometry';
import { InfiniteWorld } from '../src/jungle/infinite';
import { nearestVolcano, lavaPoint } from '../src/jungle/volcanoes';
import { volcano } from '../src/jungle/three/volcanic';

/** Project a vertical probe onto a counterclockwise face. Return its height
 * or undefined when the ray misses the triangle. */
function height(mesh: Geometry, x: number, y: number) {
  const p = mesh.vertices;
  for (let k = 0; k < mesh.indices.length; k += 3) {
    const a = mesh.indices[k]! * 12, b = mesh.indices[k + 1]! * 12, c = mesh.indices[k + 2]! * 12;
    const dx = x - p[a]!, dy = y - p[a + 1]!;
    const bx = p[b]! - p[a]!, by = p[b + 1]! - p[a + 1]!;
    const cx = p[c]! - p[a]!, cy = p[c + 1]! - p[a + 1]!;
    const area = bx * cy - by * cx;
    const u = (dx * cy - dy * cx) / area, v = (bx * dy - by * dx) / area;
    if (u >= 0 && v >= 0 && u + v <= 1) return (1 - u - v) * p[a + 2]! + u * p[b + 2]! + v * p[c + 2]!;
  }
  return undefined;
}

test('all volcanic outlets reach an exposed pool and quiet mode suppresses the eruption', () => {
  const world = new InfiniteWorld(2718);
  const site = nearestVolcano(world.seed);
  world.ensure({ minX: site.x - 5, minY: site.y - 5, maxX: site.x + 5, maxY: site.y + 5 });
  const camera = { x: site.x, y: site.y, width: 960, height: 540, pitch: Math.PI / 6, yaw: 0, scale: 128 };
  for (let form = 0; form < 4; form++) {
    const v = { ...site, id: site.id + '/' + form, form };
    const frame = new Frame3D(camera);
    volcano(frame, world, v, true);
    const active = [...frame.batches.values()];
    const flow = active.find(b => b.has('lava'))!.get('lava')!.mesh;
    assert.ok(active.some(b => b.has('mist')));
    const rock = active.find(b => b.has('rock'))!.get('rock')!.mesh;
    assert.ok(flow.vertices.every(Number.isFinite));
    let last = Infinity;
    for (let i = 0; i <= 46; i++) {
      const p = lavaPoint(v, i / 48), x = p.x - v.x, y = p.y - v.y;
      const z = height(flow, x, y);
      assert.ok(z !== undefined && Number.isFinite(z), 'channel station ' + i);
      assert.equal(height(rock, x, y), undefined);
      assert.ok(z <= last + .09, 'flow cannot travel abruptly uphill');
      last = z;
    }
    const still = new Frame3D(camera);
    volcano(still, world, v, false);
    for (const group of still.batches.values()) {
      assert.ok(!group.has('mist') && !group.has('glow') && !group.has('lava'));
    }
    assert.ok(still.batches.get(flow)?.has('solid'));
  }
});
