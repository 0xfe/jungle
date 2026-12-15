/** Fast, atlas-free checks of group timing, covering foliage and caller history. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Soundscape, type SoundEmitter, type SoundScene } from '../src/audio';
import { CONFIG } from '../src/config';

const options = { ...CONFIG.audio, chorus: false };
const flock = { ...options.flock, replyChance: 1 };
const levels = options.levels;
const left: SoundEmitter = { id: 'left', x: -.5, y: .5, speed: 0, phase: 0, bird: true, call: 'bird' };
const right: SoundEmitter = { ...left, id: 'right', x: 1, y: -1 };
const scene: SoundScene = {
  x: 0, y: 0, canopy: 1, rain: 0, night: 0, water: 0,
  emitters: [left, right], spatial: { time: 0, sources: [] },
};

/** The planner consumes only elapsed time and observations, so no world or asset setup is needed. */
function listen(mix: Soundscape, at: SoundScene, seconds: number) {
  return Array.from({ length: seconds * 10 }, (_, i) =>
    mix.update(at, .1, levels).events.map(event => ({ ...event, time: (i + 1) / 10 }))).flat();
}

test('one lead gets at most one quieter reply from a different bird before a shared rest', () => {
  const mix = new Soundscape({ ...options, flock });
  const events = listen(mix, scene, 7);
  assert.equal(events.length, 2);
  const [lead, reply] = events;
  assert.ok(reply!.time - lead!.time > 1);
  assert.ok(lead!.pan * reply!.pan < 0);
  assert.ok(lead!.gain > reply!.gain);
  assert.notEqual(lead!.take, reply!.take);
  mix.reset();
  assert.deepEqual(listen(mix, scene, 7), events);
  const takes = listen(mix, scene, 180).map(e => e.take);
  assert.deepEqual(new Set(takes), new Set([0, 1, 2]));
  assert.ok(takes.slice(1).every((take, i) => take !== takes[i]));
});

test('the group rest and caller cooldown survive travel, expire and stay bounded', () => {
  const quiet = { ...flock, maxHistory: 2, historySeconds: 30,
    quietMinSeconds: 3, quietMaxSeconds: 3, replyChance: 0 };
  const mix = new Soundscape({ ...options, flock: quiet, callGapMin: 10, callGapMax: 10 });
  const one = { ...scene, emitters: [left] };
  assert.equal(listen(mix, one, 2).length, 1);
  assert.equal(listen(mix, { ...scene, emitters: [] }, 1).length, 0);
  assert.equal(mix.trackedBirds, 1);
  assert.equal(listen(mix, { ...scene, emitters: [right] }, 1).length, 0);
  // The group is ready again, but the original caller's own pause has not elapsed.
  assert.equal(listen(mix, one, 5).length, 0);
  for (let i = 0; i < 20; i++) {
    const events = listen(mix, { ...scene, emitters: [{ ...left, id: 'visitor' + i }] }, 4);
    assert.equal(events.length, 1);
    assert.ok(mix.trackedBirds <= quiet.maxHistory);
  }
  assert.equal(mix.trackedBirds, 2);
  listen(mix, { ...scene, emitters: [] }, quiet.historySeconds);
  assert.equal(mix.trackedBirds, 0);
});

test('pausing, muting and leaving the area cancel a pending answer', () => {
  for (const cause of ['inactive', 'master', 'wildlife', 'travel']) {
    const mix = new Soundscape({ ...options, flock });
    assert.equal(listen(mix, scene, 1.6).length, 1);
    const position = cause === 'travel' ? { ...scene, x: 9, emitters: [] } : scene;
    const settings = { ...levels, [cause]: 0 };
    assert.deepEqual(mix.update(position, .1, settings, cause !== 'inactive').events, []);
    assert.deepEqual(listen(mix, scene, 5), []);
  }
});

test('intervening foliage softens nearby calls and footfalls while the planner respects voice limits', () => {
  const gain = (cover: number) => {
    const mix = new Soundscape({ ...options, maxEvents: 1 });
    const bird = { ...left, cover };
    const steps = { ...left, id: 'steps', call: undefined, bird: false, cover, speed: .5 };
    const calls = listen(mix, { ...scene, emitters: [bird, steps] }, 2);
    const foot = mix.update({ ...scene, emitters: [{ ...steps, phase: 1 }] }, .1).events[0]!;
    assert.equal(foot.kind, 'step');
    return [calls[0]!.gain, foot.gain];
  };
  const clear = gain(0), covered = gain(1);
  assert.ok(covered.every((v, i) => v > 0 && v < clear[i]!));
  assert.deepEqual(listen(new Soundscape({ ...options, maxEvents: 0 }), scene, 5), []);
  const sounds = { bird: { ...options.sounds.bird, enabled: false } };
  assert.deepEqual(listen(new Soundscape({ ...options, sounds }), scene, 5), []);
});

test('local birds thin the distant chorus and yield to insects at dusk', () => {
  const daytime = new Soundscape(CONFIG.audio);
  const dusk = new Soundscape(CONFIG.audio);
  const full = { ...scene, emitters: Array.from({ length: 50 }, (_, i) =>
    ({ ...left, id: 'whistle' + i, x: i / 100, y: 0 })) };
  const night = { ...full, night: 1 };
  const local = listen(daytime, full, 120);
  const evening = listen(dusk, night, 120);
  const distant = listen(new Soundscape(CONFIG.audio), { ...scene, emitters: [] }, 120);
  assert.ok(local.filter(e => Math.abs(e.pan) > .4).length < distant.length / 2);
  assert.ok(local.length > evening.length && evening.length > 0);
  assert.ok(dusk.update(night, .1).beds.insects > daytime.update(full, .1).beds.insects);
});

test('new shoreline callers cannot repeat the same gull take during a shared rest', () => {
  const mix = new Soundscape({ ...options, flock });
  const shore = { ...scene, canopy: 0, emitters: [left, right].map(b => ({ ...b, call: 'gull' as const })) };
  assert.equal(listen(mix, shore, 2).length, 1);
  const passing = { ...shore, emitters: shore.emitters.map(b => ({ ...b, id: 'new-' + b.id })) };
  assert.deepEqual(listen(mix, passing, 12), []);
  assert.ok(listen(mix, scene, 2).some(e => e.kind === 'bird'));
  const calls = listen(mix, passing, 360);
  assert.deepEqual(new Set(calls.map(call => call.take)), new Set([0, 1, 2]));
  for (const [i, event] of calls.entries()) {
    assert.equal(event.kind, 'gull');
    if (i) {
      assert.ok(event.time - calls[i - 1]!.time >= flock.gullRestSeconds - .001);
      assert.notEqual(event.take, calls[i - 1]!.take);
    }
  }
});
