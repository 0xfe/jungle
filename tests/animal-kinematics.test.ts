/** Fast geometry checks. No world, atlas, browser or rasterization is needed. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { plantedStep } from '../scripts/art/gait';
import { birdPose, swimWave } from '../scripts/art/pose-tools';
import { wildlifeMesh } from '../scripts/art/wildlife-model';
import { ecologyMesh } from '../scripts/art/ecology-model';
import type { Mesh, V3 } from '../src/iso/bake/mesh';

/** Compare velocities and coordinates with a tolerance for trigonometric roundoff. */
function close(actual: number, expected: number, tolerance = 1e-10) {
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} differs from ${expected}`);
}

test('stance cancels translation and release and landing preserve velocity across wrap', () => {
  for (const stance of [.35, .42, .62, .68, .72]) {
    const excursion = .56, stride = excursion / stance, epsilon = 1e-7;
    const step = (t: number) => plantedStep(t, stance, excursion, .14);
    for (let i = 0; i < 48; i++) {
      const t = i / 48 * stance;
      close(step(t - 1).fore + stride * t, excursion / 2);
      assert.equal(step(t).lift, 0);
    }
    close(step((1 + stance) / 2).lift, .14);
    for (const t of [stance, 1]) for (const h of [-epsilon, epsilon]) {
      close((step(t + h).fore - step(t).fore) / h, -stride, 1e-5);
      close((step(t + h).lift - step(t).lift) / h, 0, 1e-5);
    }
  }
});

/** The lowest toe vertices stay below the perch surface. Check the actual mesh. */
function toes(phase: number, action: 'rest' | 'land' | 'travel'): V3[] {
  const points: V3[] = [];
  for (const face of wildlifeMesh('toucan', action, phase)) for (const v of face.vertices) {
    if (v.position[2] < 0 && Math.abs(v.position[0]) < .12) points.push(v.position);
  }
  return points;
}

test('opposing toes grip both sides of the branch as the wings fold above them', () => {
  const grip = toes(0, 'rest');
  for (const side of [-1, 1]) for (const direction of [-1, 1]) {
    assert.ok(grip.some(([x, y]) => x * direction > .04 && y * side > .03));
  }
  for (let i = 12; i <= 15; i++) assert.deepEqual(toes(i / 15, 'land'), grip);
  assert.deepEqual(toes(0, 'travel'), []);
  assert.ok(birdPose('land', .8).open > birdPose('land', 1).open);
});

test('primary feathers lag the wrist and the wings shorten during recovery', () => {
  const pose = birdPose('travel', 0);
  close(pose.stroke, 0);
  assert.ok(pose.flex > .2);
  const span = (phase: number) => {
    let reach = 0;
    for (const tri of ecologyMesh('hawk', 'travel', phase)) for (const v of tri.vertices) {
      reach = Math.max(reach, Math.abs(v.position[1]));
    }
    return reach;
  };
  assert.ok(span(.5) < span(0) * .9);
  close(span(0), span(1));
});

test('fish and whales bend on separate axes with a fixed head and a lagging tail', () => {
  for (const vertical of [true, false]) {
    const vertex = (x: number) => ({ position: [x, 0, 0] as V3, normal: [0, Math.SQRT1_2, Math.SQRT1_2] as V3 });
    const head = vertex(.2), mid = vertex(-.5), tip = vertex(-1);
    const mesh: Mesh = [{ vertices: [head, mid, tip], color: [1, 2, 3] }];
    // Mesh triangles can share indexed vertices. One pass must displace each vertex only once.
    mesh.push(mesh[0]!);
    swimWave(mesh, .3, 1, .2, vertical);
    assert.deepEqual(head.position, [.2, 0, 0]);
    const axis = vertical ? 2 : 1;
    assert.ok(mid.position[axis] > 0 && tip.position[axis] < 0);
    close(tip.position[axis], .2 * Math.sin(.6 * Math.PI - 2.6));
    close(tip.position[vertical ? 1 : 2], 0);
    close(Math.hypot(...tip.normal), 1);
    assert.ok(Math.abs(tip.normal[0]) > .01);
  }
});

test('limbs, markings and trailing tails return to their starting pose after a cycle', () => {
  for (const kind of ['jaguar', 'elephant', 'smallSnake', 'squirrel'] as const) {
    const mesh = (t: number) => kind === 'jaguar'
      ? wildlifeMesh(kind, 'travel', t)
      : ecologyMesh(kind, 'travel', t);
    const start = mesh(0), end = mesh(1);
    assert.equal(start.length, end.length, kind);
    for (const [i, face] of start.entries()) for (let j = 0; j < 3; j++) {
      const [x,y,z] = face.vertices[j]!.position;
      const [u,v,w] = end[i]!.vertices[j]!.position;
      close(x, u);
      close(y, v);
      close(z, w);
    }
  }
});
