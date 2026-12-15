/** Camera heading and line-of-sight effects without a browser or a sound device. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Soundscape, type SoundScene } from '../src/audio';
import { stereoOffset } from '../src/audio/spatial';
import { WebAudioSink } from '../src/audio/web-audio';
import { CONFIG } from '../src/config';
import { acousticField } from '../src/jungle/acoustics';
import { InfiniteWorld } from '../src/jungle/infinite';
import { jungleSound } from '../src/jungle/sound';

test('a half turn mirrors current, gust and impact positions without changing the river or its gain', () => {
  const world = new InfiniteWorld(2718);
  world.ensure({ minX: -106, minY: 75, maxX: -94, maxY: 87 });
  world.time = 4;
  const at = (yaw?: number) => jungleSound(world, -99.73, 81.34, true, true, undefined, yaw);
  const classic = at(), start = at(0), reversed = at(Math.PI);
  assert.equal(classic.spatial!.reflection, undefined);
  assert.ok(start.spatial!.sources.length > 0);
  assert.equal(start.spatial!.sources.length, reversed.spatial!.sources.length);
  start.spatial!.sources.forEach((source, i) => {
    assert.equal(source.pan, classic.spatial!.sources[i]!.pan);
    const other = reversed.spatial!.sources[i]!;
    assert.equal(source.id, other.id);
    assert.equal(source.gain, other.gain);
    assert.ok(Math.abs(source.pan + other.pan) < 1e-9);
  });
  assert.ok(Math.abs(start.study!.gustPan + reversed.study!.gustPan) < 1e-9);
  assert.ok(Math.abs(stereoOffset(1, -1, Math.PI / 2)) < 1e-9);
  assert.ok(stereoOffset(1, 1, Math.PI / 2) > 0);
  const contacts = (scene: SoundScene) => {
    scene.study!.impacts = [{ ...scene, x: scene.x + .5, id: 'hoof', kind: 'hoof', material: 'water', time: 4 }];
    return new Soundscape(CONFIG.audio).update(scene, .1).study!.drips[0]!;
  };
  const a = contacts(start), b = contacts(reversed);
  assert.ok(a.pan > 0 && b.pan < 0);
  assert.equal(a.gain, b.gain);
});

test('a canopy perch clears a low trunk and a ridge, with a quieter return in an open clearing', () => {
  const world = new InfiniteWorld(831, 'rainforest', undefined, { plants: 0, hills: 0 });
  world.heightAt = () => 0;
  const listener = { x: -2, y: 0 }, source = { x: 2, y: 0 };
  const open = acousticField(world, listener, [], 1);
  const forest = acousticField(world, listener, [{ x: 0, y: 0, height: 55 }], .1);
  assert.ok(forest.path(source).cover > .5);
  assert.equal(forest.path(source, 220).cover, 0);
  assert.ok(open.reflection.gain < forest.reflection.gain);
  assert.ok(open.reflection.cutoff > forest.reflection.cutoff);
  assert.ok(forest.reflection.delay > 0 && forest.reflection.delay < .1);
  world.heightAt = x => Math.abs(x) < .2 ? 55 : 0;
  assert.ok(open.path(source).cover > .5);
  assert.equal(open.path(source, 220).cover, 0);
});

test('one short reflection path serves all one-shots and releases its resources on dispose', async () => {
  const planner = new Soundscape(CONFIG.audio);
  const world = new InfiniteWorld();
  const scene = jungleSound(world, 0, 0, false, true, undefined, 0);
  const frame = planner.update(scene, .1);
  assert.deepEqual(frame.spatial!.reflection, scene.spatial!.reflection);
  let delays = 0, filters = 0, freed = 0;
  const param = () => ({ value: 0, setTargetAtTime() {} });
  const node = { connect() {}, disconnect() {} };
  const context = {
    currentTime: 1, state: 'running', destination: {}, async resume() {}, async close() {},
    createGain: () => ({ ...node, gain: param() }),
    createStereoPanner: () => ({ ...node, pan: param() }),
    createDynamicsCompressor: () => ({ ...node, threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }),
    createBuffer: () => ({ copyToChannel() {} }),
    createBufferSource: () => ({ ...node, playbackRate: param(), start() {}, stop() {} }),
    createDelay() { delays++; return { ...node, delayTime: param(), disconnect() { freed++; } }; },
    createBiquadFilter() { filters++; return { ...node, frequency: param(), Q: param(), disconnect() { freed++; } }; },
  };
  const sink = new WebAudioSink(() => context as unknown as AudioContext, { maxVoices: 2 });
  await sink.enable();
  frame.events = [{ kind: 'bird', gain: .25, pan: .2, rate: 1 }];
  for (let i = 0; i < 4; i++) sink.apply(frame);
  assert.equal(delays, 1);
  assert.equal(filters, 1);
  assert.equal(sink.voiceCount, 2);
  sink.dispose();
  assert.equal(freed, 2);
});
