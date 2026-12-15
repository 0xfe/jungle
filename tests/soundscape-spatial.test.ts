/** Atlas-free checks of signed river positions, stereo handoffs, controls and recorded PCM. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Soundscape, synthesize, type SoundScene } from '../src/audio';
import { FIELD_KINDS, loadFieldBank, loopPhase, STREAM_TAKES } from '../src/audio/field';
import { createPreview } from '../scripts/audio-render';
import { CONFIG } from '../src/config';
import { InfiniteWorld } from '../src/jungle/infinite';
import { foliageCover, jungleSound } from '../src/jungle/sound';

const scene: SoundScene = { x: 0, y: 0, rain: 0, canopy: 1, water: 1, night: 0, emitters: [],
  spatial: { time: 0, sources: [] } };
const levels = CONFIG.audio.levels;
const read = (kind: string) => readFileSync('public/assets/audio/forest/' + kind + '.wav');

test('a crossing pans back and forth smoothly across a real signed river path', () => {
  const world = new InfiniteWorld(2718), planner = new Soundscape(CONFIG.audio);
  const pan: number[] = [];
  world.ensure({ minX: -108, maxX: -92, minY: 73, maxY: 90 });
  for (let i = 0; i <= 400; i++) {
    const dx = 3 - Math.abs(i / 100 - 2) * 3;
    const sound = jungleSound(world, -99.73 + dx, 81.34 - dx);
    const { streams } = planner.update(sound, .1).spatial!;
    assert.equal(streams.length, 3);
    const level = streams.reduce((n, s) => n + s.gain, 0);
    assert.ok(level > 0);
    pan.push(streams.reduce((n, s) => n + s.pan * s.gain, 0) / level);
  }
  assert.ok(pan[0]! > .7 && pan[200]! < -.7 && pan[400]! > .7);
  assert.ok(pan.slice(1).every((p, i) => Math.abs(p - pan[i]!) < .15));
});

test('a pond has a diffuse bed, current fades across segments, and dusk favors insects', () => {
  const planner = new Soundscape(CONFIG.audio);
  const pond = planner.update(scene, .1);
  assert.ok(pond.beds.water > 0 && pond.spatial!.streams.every(s => !s.gain));
  const dusk = planner.update({ ...scene, night: 1 }, .1);
  assert.ok(dusk.beds.insects > pond.beds.insects);
  const at = (id: string, pan: number) => ({ ...scene, spatial: { time: 0, sources: [{ id, gain: .8, pan }] } });
  const first = planner.update(at('a', 1), .1);
  const next = planner.update(at('b', -1), .1);
  const [old, current] = next.spatial!.streams;
  assert.ok(old!.gain > 0 && old!.gain < first.spatial!.streams[0]!.gain);
  assert.ok(current!.gain > 0 && current!.pan < 0 && old!.pan > 0);
  assert.ok(next.beds.water < pond.beds.water);
  for (const active of [false, true]) {
    const silent = planner.update(at('b', -1), .1, { ...levels, ambience: active ? 0 : .05 }, active);
    assert.equal(silent.beds.leaves, 0);
    assert.ok(silent.spatial!.streams.every(s => !s.gain));
  }
  planner.reset();
  assert.deepEqual(planner.update(scene, .1), pond);
});

test('foliage along the path softens a source while trees beyond either endpoint have no effect', () => {
  const source = { x: 4, y: 0 };
  assert.equal(foliageCover(scene, source, [source, scene, { x: 6, y: 0 }, { x: 1, y: 2 }]), 0);
  assert.equal(foliageCover(scene, source, [1, 2, 3].map(x => ({ x, y: 0 }))), 1);
});

test('field samples match retained hashes, loop joins are gentle and missing takes fail independently', async () => {
  const folder = 'assets/source/audio/forest/';
  const metadata = JSON.parse(readFileSync(folder + 'provenance.json', 'utf8'));
  assert.equal(metadata.license, 'CC0-1.0');
  const hash = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
  for (const file of metadata.files) {
    assert.equal(hash(folder + file.source), file.sourceSha256);
    assert.equal(hash('public/assets/audio/forest/' + file.output), file.outputSha256);
  }
  const bank = await loadFieldBank(async key => read(key));
  assert.equal(Object.keys(bank).length, FIELD_KINDS.length);
  assert.deepEqual(metadata.files.map((f: { output: string }) => f.output).sort(), FIELD_KINDS.map(k => k + '.wav').sort());
  assert.equal(new Set(FIELD_KINDS.map(k => hash('public/assets/audio/forest/' + k + '.wav'))).size, FIELD_KINDS.length);
  const bytes = Object.values(bank).flatMap(pcm => pcm.channels).reduce((n, ch) => n + ch.byteLength, 0);
  assert.ok(bytes < 6 * 1024 * 1024);
  for (const pcm of Object.values(bank)) for (const samples of pcm.channels) {
    assert.ok(samples.every(v => Math.abs(v) <= .75));
    assert.ok(samples.some(v => Math.abs(v) > .05));
  }
  const clips = [...Object.values(bank), synthesize('insects', 24000, 123, {}, true)];
  for (const clip of clips) for (const samples of clip.channels) {
    if (clip.loop) {
      let energy = 0;
      for (let i = 1; i < samples.length; i++) energy += (samples[i]! - samples[i - 1]!) ** 2;
      const delta = Math.sqrt(energy / (samples.length - 1));
      assert.ok(delta > 0 && Math.abs(samples[0]! - samples.at(-1)!) < delta * 4);
    } else assert.ok(samples[0] === 0 && samples.at(-1) === 0);
  }
  assert.equal(new Set(['0', '1', '2'].map(id => loopPhase(123, id))).size, 3);
  const partial = await loadFieldBank(async name => {
    if (name === 'bird1') throw new Error('missing');
    if (name === 'stream') return new Uint8Array(0);
    return read(name);
  });
  assert.deepEqual(Object.keys(partial).sort(), FIELD_KINDS.filter(k => k !== 'stream' && k !== 'bird1').sort());
});

test('browser starts distinct current loops, uses a fallback whistle and skips suspended calls', async () => {
  const { WebAudioSink } = await import('../src/audio/web-audio');
  const field = await loadFieldBank(async key => read(key));
  delete field.bird1;
  const starts: { duration: number; offset: number; loop: boolean }[] = [];
  const param = () => ({ value: 0, setTargetAtTime() {} });
  const node = { connect() {}, disconnect() {} };
  const context = {
    currentTime: 1, state: 'running', destination: {}, async resume() {}, async close() {},
    createGain: () => ({ ...node, gain: param() }),
    createStereoPanner: () => ({ ...node, pan: param() }),
    createDynamicsCompressor: () => ({ ...node, threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }),
    createBuffer: (numberOfChannels: number, length: number, rate: number) =>
      ({ numberOfChannels, length, duration: length / rate, copyToChannel() {} }),
    createBufferSource: () => ({
      ...node, playbackRate: param(), buffer: { duration: 0 }, loop: false,
      start(_when = 0, offset = 0) { starts.push({ duration: this.buffer.duration, offset, loop: this.loop }); },
      stop() {},
    }),
  };
  const sink = new WebAudioSink(() => context as unknown as AudioContext, { field, maxVoices: 2 });
  assert.equal(sink.bytes, 0);
  await sink.enable();
  const before = sink.bytes;
  const planner = new Soundscape(CONFIG.audio);
  const frame = planner.update({ ...scene, spatial: { time: 0, sources: [{ id: 'a', gain: .8, pan: 1 }] } }, .1);
  frame.events = [0, 2, 1].map(take => ({ kind: 'bird', take, gain: .2, pan: -.2, rate: 1 }));
  context.state = 'suspended';
  sink.apply(frame);
  assert.equal(sink.voiceCount, 0);
  assert.equal(sink.bytes - before, STREAM_TAKES.reduce((n, k) => n + field[k]!.channels[0]!.byteLength, 0));
  const current = starts.slice(-3);
  assert.ok(current.every(s => s.loop));
  assert.deepEqual(current.map(s => s.duration), [9.71, 8.51, 7.93]);
  assert.equal(new Set(current.map(s => s.offset)).size, 3);
  context.state = 'running';
  sink.apply({ ...frame, events: [] });
  assert.equal(sink.voiceCount, 0);
  sink.apply(frame);
  assert.equal(sink.voiceCount, 2);
  assert.deepEqual(starts.slice(-2).map(s => s.duration), [1.25, 1.49]);
  sink.dispose();
  assert.equal(sink.bytes, 0);

  // Omit one take of each type. The other slots must still play their own recording.
  delete field.stream2;
  delete field.gull2;
  delete field.drip2;
  const partial = new WebAudioSink(() => context as unknown as AudioContext, { field });
  await partial.enable();
  const preview = createPreview(1, true, true, field);
  frame.study = { stream: 0, streamPan: 0, gust: 0, gustPan: 0, drips: [1, 2].map(take => ({
    kind: 'drip', take, id: String(take), material: 'water', time: 0, gain: .2, pan: .2, rate: 1,
  })) };
  frame.events = [1, 2].map(take => ({ kind: 'gull', take, gain: .2, pan: -.2, rate: 1 }));
  const offset = starts.length;
  partial.apply(frame);
  preview.mixFrame(scene, frame, 0);
  assert.deepEqual(starts.slice(offset, offset + 3).map(s => s.duration), [9.71, 9.71, 7.93]);
  const events = preview.events.filter(e => e.played);
  assert.deepEqual(events.map(e => e.clip), ['drip', 'drip3', 'gull', 'gull3']);
  assert.deepEqual(starts.slice(offset).filter(s => !s.loop).map(s => s.duration), events.map(({ clip }) => {
    const pcm = preview.bank.get(clip)!;
    return pcm.channels[0]!.length / pcm.sampleRate;
  }));
  partial.dispose();
});
