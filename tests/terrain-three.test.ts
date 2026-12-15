/** Headless signed bank clipping, channel flow and live terrain reuse. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Frame3D } from '../src/iso/three/scene';
import type { Geometry } from '../src/iso/three/geometry';
import { InfiniteWorld } from '../src/jungle/infinite';
import { TerrainKind } from '../src/jungle/terrain';
import { drawTerrain, riverCurrent, terrainPatch } from '../src/jungle/three/terrain';

const bounds = { minX: -104, minY: 76, maxX: -96, maxY: 84 };

/** Compare XYZ, normals, pigment, flow and UVs on coincident channel edges. */
function edge(mesh: Geometry, x: number) {
  const rows: number[][] = [];
  for (let i = 0; i < mesh.vertices.length; i += 12) {
    if (mesh.vertices[i] === x) rows.push(mesh.vertices.slice(i + 1, i + 12));
  }
  return rows.sort((a, b) => a[0]! - b[0]!);
}

test('land and water match across signed chunk edges and never cross the simulation shore', () => {
  const world = new InfiniteWorld(2718);
  world.ensure(bounds);
  let waterEdges = 0, surfaces = 0;
  for (const chunk of world.active.values()) {
    const patch = terrainPatch(world, chunk);
    assert.equal(patch, terrainPatch(world, chunk));
    const next = [...world.active.values()].find(c => c.x === chunk.x + 1 && c.y === chunk.y);
    if (next) {
      const neighbor = terrainPatch(world, next);
      assert.deepEqual(edge(patch.land, 4), edge(neighbor.land, 0));
      assert.deepEqual(edge(patch.water, 4), edge(neighbor.water, 0));
      waterEdges += edge(patch.water, 4).length;
    }
    let area = 0;
    for (const mesh of [patch.land, patch.water]) {
      assert.ok(mesh.vertices.every(Number.isFinite));
      const v = mesh.vertices;
      for (let i = 0; i < mesh.indices.length; i += 3) {
        const a = mesh.indices[i]! * 12, b = mesh.indices[i + 1]! * 12, c = mesh.indices[i + 2]! * 12;
        const cross = (v[b]! - v[a]!) * (v[c+1]! - v[a+1]!) - (v[c]! - v[a]!) * (v[b+1]! - v[a+1]!);
        assert.ok(cross > 0);
        if (mesh === patch.land) { area += cross / 2; continue; }
        const x = chunk.x * 4 + (v[a]! + v[b]! + v[c]!) / 3;
        const y = chunk.y * 4 + (v[a+1]! + v[b+1]! + v[c+1]!) / 3;
        assert.ok(world.tileAt(x, y)!.materialAt(x, y) >= TerrainKind.Shallow);
        surfaces++;
      }
    }
    assert.ok(Math.abs(area - 16) < 1e-8);
  }
  assert.ok(waterEdges > 0 && surfaces > 0);
});

test('channel velocities follow the tangent, with no flow inland', () => {
  const path = { id: 'r', length: 4, lengths: [0,4], points: [{x:1,y:-1},{x:1,y:3}], width: 1, speed: .52 };
  assert.deepEqual(riverCurrent([path], 1, 0), [0,.52,1]);
  assert.deepEqual(riverCurrent([path], -1, 0), [0,0,1]);
});

test('3D rain, current and contact instances remain stable while paused', () => {
  const world = new InfiniteWorld(2718);
  world.ensure(bounds);
  world.weather = 'rain';
  const camera = { x: -99.73, y: 81.34, scale: 141, width: 680, height: 420, pitch: Math.PI / 6, yaw: 0 };
  const frame = new Frame3D(camera);
  const draw = (time: number) => {
    frame.begin(camera, time);
    drawTerrain(frame, world, 0, true);
    return [...frame.batches.values()].flatMap(g => g.get('rain') ? [...g.get('rain')!.data.slice(0, g.get('rain')!.count * 16)] : []);
  };
  const rain = draw(3);
  assert.ok(rain.length > 0 && rain.every(Number.isFinite));
  assert.deepEqual(draw(3), rain);
  assert.notDeepEqual(draw(3.1), rain);
  assert.ok(world.renderedNow > 0 && world.renderedNow < world.tiles.length);
});
