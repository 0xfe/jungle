/** Headless checks for the optional soundscape, contact timing and lazy browser playback. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Soundscape, type SoundScene } from '../src/audio';
import { synthesizeStudy } from '../src/audio/study';
import { WebAudioSink } from '../src/audio/web-audio';
import { CONFIG } from '../src/config';
import { InfiniteWorld } from '../src/jungle/infinite';
import { jungleSound } from '../src/jungle/sound';
import { streamBoughs, streamDrops } from '../src/jungle/stream-study';

/** A stationary listener with water on the right and foliage moving on the left. */
const scene: SoundScene = { x: 0, y: 0, water: .5, rain: 0, canopy: 1, night: 0, emitters: [] };
const sample = { time: 1, gust: .5, gustPan: -.4, water: .8, waterPan: .9, impacts: [] };

test('stream, gust and drip PCM is deterministic with bounded memory and gentle endpoints', () => {
  let bytes = 0;
  for (const kind of ['stream', 'gust', 'drip'] as const) {
    const pcm = synthesizeStudy(kind);
    assert.deepEqual(pcm, synthesizeStudy(kind));
    assert.equal(pcm.channels.length, 1);
    assert.equal(pcm.loop, kind !== 'drip');
    const samples = pcm.channels[0]!;
    bytes += samples.byteLength;
    assert.ok(samples.every(n => Number.isFinite(n) && Math.abs(n) < .8));
    assert.ok(samples.some(n => Math.abs(n) > .08));
    if (pcm.loop) {
      const typical = samples.slice(1, 1000).reduce((peak, n, i) => Math.max(peak, Math.abs(n - samples[i]!)), 0);
      assert.ok(Math.abs(samples[0]! - samples.at(-1)!) < typical);
    } else {
      assert.equal(samples[0], 0);
      assert.equal(samples.at(-1), 0);
    }
  }
  assert.ok(bytes < 1.5 * 1048576);
});

test('a shared rest survives leaving a flock and preserves the original mix when disabled', () => {
  const flock = { ...scene, emitters: Array.from({ length: 48 }, (_, i) => ({
    id: String(i), x: i / 40, y: 0, bird: true, call: 'trill' as const, speed: 0, phase: 0,
  })) };
  const mix = new Soundscape(CONFIG.audio), calls: number[] = [];
  for (let i = 0; i < 600; i++) {
    const near = i % 23 ? flock : scene;
    const frame = mix.update({ ...near, study: { ...sample, time: i / 10 } }, .1);
    for (const event of frame.events) {
      assert.ok(i - (calls.at(-1) ?? -Infinity) >= CONFIG.audio.study.quietMinSeconds * 10);
      calls.push(i);
    }
  }
  assert.ok(calls.length >= 4 && calls.length <= 12);
  mix.reset();
  const normal = new Soundscape(CONFIG.audio);
  for (let i = 0; i < 40; i++) assert.deepEqual(mix.update(flock, .1), normal.update(flock, .1));
  assert.ok(!mix.update(scene, .1).study);
});

test('drop contacts play once across overlapping windows and never queue on pause or mute', () => {
  const mix = new Soundscape({ ...CONFIG.audio, maxEvents: 2 });
  const drop = { id: 'right', time: .95, x: 1, y: -1 };
  const impacts = [drop, drop, { ...drop, id: 'far', x: -10 }, { ...drop, id: 'left', x: -3 },
    { ...drop, id: 'over-budget' }];
  const sound = { ...scene, study: { ...sample, impacts } };
  const out = mix.update(sound, .1).study!;
  assert.equal(out.streamPan, sample.waterPan);
  assert.equal(out.gustPan, sample.gustPan);
  assert.ok(out.gust > 0 && out.stream > 0);
  assert.equal(out.drips.length, 2);
  const [near, far] = out.drips;
  assert.ok(near!.gain > far!.gain && near!.pan > 0 && far!.pan < 0);
  assert.equal(mix.update(sound, .1).study!.drips.length, 0);
  for (const active of [false, true]) {
    mix.reset();
    const silent = mix.update(sound, .1, { ...CONFIG.audio.levels, ambience: 0 }, active);
    assert.equal(silent.study!.stream, 0);
    assert.equal(silent.study!.gust, 0);
    assert.deepEqual(silent.study!.drips, []);
    assert.deepEqual(mix.update(sound, .1).study!.drips, []);
  }
});

test('recorded water drops vary across updates and reproduce after reset', () => {
  const mix = new Soundscape(CONFIG.audio);
  const run = () => Array.from({ length: 20 }, (_, i) => {
    const time = i / 10;
    const impacts = [{ id: 'drop-' + i, time, x: -.1, y: .2 }];
    return mix.update({ ...scene, study: { ...sample, impacts, time } }, .1).study!.drips[0]!.take;
  });
  const takes = run();
  assert.deepEqual(new Set(takes), new Set([0, 1, 2]));
  assert.ok(takes.slice(1).every((take, i) => take !== takes[i]));
  mix.reset();
  assert.deepEqual(run(), takes);
});

test('the world adapter sees the same negative-coordinate impact as the scene, only on opt-in', () => {
  const world = new InfiniteWorld(2718), x = -99.73, y = 81.34;
  world.ensure({ minX: x - 8, maxX: x + 8, minY: y - 8, maxY: y + 8 });
  const bough = streamBoughs(world).find(b => Math.hypot(b.water.x - x, b.water.y - y) < .1)!;
  assert.ok(bough);
  for (let i = 0; i < 2 * CONFIG.streamStudy.dripInterval; i++) {
    const drop = streamDrops(bough, i)[0];
    if (!drop) continue;
    world.time = drop.time + .01;
    assert.ok(!jungleSound(world, x, y).study);
    const sound = jungleSound(world, x, y, true);
    assert.ok(sound.study!.water > 0);
    assert.ok(sound.study!.impacts.some(d => d.id === drop.id));
    const mix = new Soundscape(CONFIG.audio);
    assert.equal(mix.update(sound, .1).study!.drips.length, 1);
    return;
  }
  assert.fail('no bough contact');
});

test('browser allocates study buffers once, smooths panning and shares the voice limit', async () => {
  const pans: number[] = [];
  let loops = 0;
  const param = () => ({ value: 0, setTargetAtTime() {} });
  const node = { connect() {}, disconnect() {} };
  const context = {
    currentTime: 1, state: 'running', destination: {}, async resume() {}, async close() {},
    createGain: () => ({ ...node, gain: param() }),
    createStereoPanner: () => ({ ...node, pan: { value: 0, setTargetAtTime(n: number) { pans.push(n); } } }),
    createDynamicsCompressor: () => ({ ...node, threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }),
    createBuffer: (numberOfChannels: number, length: number) => ({ numberOfChannels, length, copyToChannel() {} }),
    createBufferSource: () => ({
      ...node, playbackRate: param(), loop: false, onended: undefined as (() => void) | undefined,
      start() { if (this.loop) loops++; }, stop() { this.onended?.(); },
    }),
  };
  const sink = new WebAudioSink(() => context as unknown as AudioContext, { maxVoices: 1 });
  await sink.enable();
  const mix = new Soundscape(CONFIG.audio), plain = mix.update(scene, .1);
  sink.apply(plain);
  const baseline = sink.bytes;
  assert.equal(loops, 6);
  const frame = mix.update({ ...scene, study: { ...sample, impacts: [{ id: 'drop', x: 1, y: 0, time: .94 }] } }, .1);
  sink.apply(frame);
  sink.apply(frame);
  assert.equal(loops, 8);
  assert.equal(sink.voiceCount, 1);
  assert.ok(sink.bytes > baseline && sink.bytes - baseline < 1.5 * 1048576);
  assert.ok(pans.includes(sample.waterPan) && pans.includes(sample.gustPan));
  sink.apply(plain);
  assert.equal(pans.at(-1), 0);
  sink.dispose();
  assert.equal(sink.bytes, 0);
});
