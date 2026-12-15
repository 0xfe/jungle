/** Botanical meshes, canopy registration, branch response and bounded reuse without WebGL. */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Geometry, Point } from '../src/iso/three/geometry';
import { Frame3D } from '../src/iso/three/scene';
import { ACCENT_FORMS } from '../src/jungle/accents';
import { LandscapePatchAgent, MonkeyAgent, ToucanAgent } from '../src/jungle/agents';
import { InfiniteWorld } from '../src/jungle/infinite';
import { pieceSupports, treePerchHeight, type LandscapePiece } from '../src/jungle/patches';
import { RISE } from '../src/jungle/three/camera';
import { drawFlora } from '../src/jungle/three/flora';
import { groundModel } from '../src/jungle/three/flora-floor';
import { streamTree, treeModel } from '../src/jungle/three/flora-trees';

const camera = { x: -4, y: 1, scale: 224, yaw: -.57, pitch: .59, width: 900, height: 620 };

/** Check the geometry delivered to the actual indexed draw call. */
function validate(mesh: Geometry) {
  const vertices = mesh.vertices;
  assert.ok(vertices.length >= 36 && vertices.length % 12 === 0);
  assert.ok(vertices.every(Number.isFinite));
  assert.equal(mesh.indices.length % 3, 0);
  assert.ok(mesh.indices.every(i => Number.isInteger(i) && i >= 0 && i < vertices.length / 12));
  for (let i = 0; i < vertices.length; i += 12) {
    assert.ok(Math.hypot(vertices[i + 3]!, vertices[i + 4]!, vertices[i + 5]!) > .1, 'nonzero shading normal');
  }
}

test('every tree and accent form uses shared real geometry in all detail tiers', () => {
  for (const detail of [0, 1, 2] as const) {
    for (const kind of ['kapok','fig','palm','banana','cherry','maple','pine'] as const) {
      const tree = treeModel(kind, detail);
      assert.equal(tree, treeModel(kind, detail));
      validate(tree.wood);
      validate(tree.crown);
      const wood = tree.wood.vertices, crown = tree.crown.vertices;
      assert.equal(wood[9], 0, 'trunk foot anchored');
      assert.ok(crown.some((weight, i) => i % 12 === 9 && weight > .25), 'moving canopy');
      assert.ok(crown.some((v, i) => i % 12 === 11 && v === 1), 'UV tips');
      if (detail) assert.ok(tree.crown.indices.length > treeModel(kind, 0).crown.indices.length);
      if (kind === 'kapok' || kind === 'fig') {
        validate(tree.blossoms);
        validate(tree.fruit);
      }
    }
    for (const kind of [...ACCENT_FORMS,'grass','reeds','pads','lotus','litter','leaf','wing','fungi'] as const) {
      const mesh = groundModel(kind, detail);
      assert.equal(mesh, groundModel(kind, detail));
      validate(mesh);
    }
  }
});

test('stream leaf terminates at the registered drop point and its tip resists wind', () => {
  const v = streamTree().crown.vertices;
  let found = false;
  for (let i = 0; i < v.length; i += 12) {
    if (Math.abs(v[i]! - 1) + Math.abs(v[i + 1]!) + Math.abs(v[i + 2]!) < 1e-9) {
      assert.equal(v[i + 9], 0);
      found = true;
    }
  }
  assert.ok(found);
});

/** Capture only the live fork, independently of any static twig mesh. */
class PerchScene extends Frame3D {
  tips: Point[] = [];
  override limb(a: Point, b: Point) {
    if (a[2] === b[2]) this.tips.push(b);
  }
}

test('only surviving grove trunks bear perches, and the fork yields with the landing toucan', () => {
  const world = new InfiniteWorld(2718);
  world.ensure({ minX: -6, minY: -1, maxX: -2, maxY: 3 });
  const piece: LandscapePiece = { x: -4, y: 1, style: 'grove', variant: 2, scale: .9, tint: 1, phase: .42, opacity: 1, trees: 5 };
  const root = pieceSupports(piece)[0]!;
  const bird = new ToucanAgent('landing', root.x + .17, root.y, 81);
  bird.contacts.add(bird.id, 0, bird.x, bird.y, 'landing', 'leaf');
  world.agents = [new LandscapePatchAgent('cluster', -4, 1, [piece], 0), bird];
  const frame = new PerchScene(camera);
  const time = .069;
  frame.begin(camera, time);
  drawFlora(frame, world, .5);
  assert.equal(frame.tips.length, 2);
  const expected = (world.heightAt(bird.x, bird.y) + treePerchHeight(root) - bird.perchDip(time)) / RISE;
  assert.ok(Math.abs(frame.tips[0]![2] + .013 - expected) < 1e-9);
  assert.ok(bird.perchDip(time) > 0);
  const triangles = frame.triangles;
  const coarse = new PerchScene(camera);
  coarse.reduced = true;
  coarse.begin(camera, time);
  drawFlora(coarse, world, .5);
  assert.deepEqual(coarse.tips, frame.tips);
  assert.ok(coarse.triangles < triangles);
  assert.equal(bird.contacts.events.length, 1);
});

test('a signed active forest shares geometry across instances and retains its paused transforms', () => {
  const world = new InfiniteWorld(2718);
  world.ensure({ minX: -8, minY: -3, maxX: 0, maxY: 5 });
  const frame = new Frame3D(camera);
  const sample = () => {
    frame.begin(camera, 7.5);
    drawFlora(frame, world, .5);
    return [...frame.batches.values()].flatMap(materials =>
      [...materials.values()].map(b => b.data.slice(0, b.count * 16)));
  };
  const before = sample();
  assert.ok(frame.instances > frame.batches.size * 2);
  assert.ok(before.every(a => a.every(Number.isFinite)));
  assert.deepEqual(sample(), before);
});

test('a moving monkey flexes one supporting twig while its vine anchor stays registered', () => {
  const world = new InfiniteWorld(2718);
  world.ensure({ minX: -6, minY: -1, maxX: -2, maxY: 3 });
  const piece: LandscapePiece = { x: -4, y: 1, style: 'fruit', variant: 1, scale: 1, tint: 0, phase: .31, opacity: 1, trees: 7 };
  const root = pieceSupports(piece)[0]!;
  const monkey = new MonkeyAgent('hanging', root.x + .28, root.y, 12);
  monkey.state = 'swing';
  monkey.routeX = monkey.x;
  monkey.routeY = monkey.y;
  monkey.routeHeight = 42;
  monkey.routeProgress = .27;
  const top = (world.heightAt(monkey.x, monkey.y) + monkey.routeHeight + monkey.gripHeight + 24 * monkey.size) / RISE;
  world.agents = [new LandscapePatchAgent('cluster', -4, 1, [piece], 0), monkey];
  const joints: Point[] = [];
  class BranchScene extends Frame3D {
    override limb(a: Point, b: Point) {
      if (b[0] === monkey.routeX && b[1] === monkey.routeY && b[2] === top) joints.push(a);
    }
  }
  const frame = new BranchScene(camera);
  drawFlora(frame, world, .5);
  monkey.x += .09;
  frame.begin(camera, .1);
  drawFlora(frame, world, .5);
  assert.equal(joints.length, 2);
  assert.ok(joints[1]![0] > joints[0]![0]);
});
