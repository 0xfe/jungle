/** Exercise sound texture, level control and point-source placement without a browser. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { articulation, lavaSound, recordedDetail } from '../src/audio/detail';
import { FIELD_KINDS } from '../src/audio/field';
import { decodePcmWav, Soundscape } from '../src/audio';
import { CONFIG } from '../src/config';
import { InfiniteWorld } from '../src/jungle/infinite';
import { jungleSound } from '../src/jungle/sound';
import { QuietVisit } from '../src/jungle/visit';

test('recorded layers keep their endpoints, sample counts, source data and headroom', () => {
  for (const kind of [...FIELD_KINDS, 'elephant', 'tiger']) {
    const path = kind === 'elephant' ? 'elephant-trumpet' : kind === 'tiger' ? 'tiger-roar' : 'forest/' + kind;
    const pcm = decodePcmWav(readFileSync('public/assets/audio/' + path + '.wav'));
    const before = pcm.channels[0]!.slice();
    const after = recordedDetail(kind, pcm, CONFIG.audio.seed).channels[0]!;
    assert.deepEqual(before, pcm.channels[0]);
    assert.notDeepEqual(after, before, kind);
    assert.equal(after.length, before.length);
    assert.equal(after[0], before[0]);
    assert.equal(after.at(-1), before.at(-1));
    assert.ok(after.every(s => Math.abs(s) < 1), kind);
  }
  assert.notDeepEqual(articulation('trill', .92), articulation('trill', 1.03));
});

test('one directional vent follows the camera and honors quiet invitations and ambient mute', () => {
  const world = new InfiniteWorld(2718);
  const vent = world.volcanoLandmark();
  world.volcanoes = [vent];
  const local = (yaw: number, quiet?: QuietVisit) =>
    jungleSound(world, vent.x - 1, vent.y, false, true, quiet, yaw);
  const quiet = new QuietVisit();
  assert.equal(local(0, quiet).spatial!.lava, undefined);
  quiet.invite(vent);
  const scene = local(0, quiet);
  assert.ok(scene.spatial!.lava!.pan > 0 && local(Math.PI).spatial!.lava!.pan < 0);
  const mixer = new Soundscape(CONFIG.audio);
  assert.ok(mixer.update(scene, .1).spatial!.lava!.gain > 0);
  assert.equal(mixer.update(scene, .1, { ...CONFIG.audio.levels, ambience: 0 }).spatial!.lava!.gain, 0);
  const pcm = lavaSound(24000, 2718);
  assert.deepEqual(pcm, lavaSound(24000, 2718));
  const samples = pcm.channels[0]!;
  assert.ok(pcm.loop && samples.byteLength < 700000 && samples.every(n => Math.abs(n) < .6));
  assert.ok(Math.abs(samples[0]! - samples.at(-1)!) < .05);
});
