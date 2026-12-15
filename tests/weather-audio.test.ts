/** Exercise weather contacts, directional motion and mixer discontinuities without an atlas. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Soundscape, type SoundScene } from '../src/audio';
import { PATTER, synthesizeStudy } from '../src/audio/study';
import { CONFIG } from '../src/config';
import { weatherImpacts } from '../src/jungle/impacts';
import { InfiniteWorld } from '../src/jungle/infinite';
import { jungleSound } from '../src/jungle/sound';

const x = -99.73, y = 81.34;

/** Keep the listener stationary and retain the same river and surrounding trees. */
function bend() {
  const world = new InfiniteWorld(2718);
  world.ensure({ minX: x - 6.25, maxX: x + 6.25, minY: y - 6.25, maxY: y + 6.25 });
  world.climate.review();
  return world;
}

test('the gust pans across the stand as the shower eases, including outside the study', () => {
  const world = bend();
  for (const study of [false, true]) {
    const planner = new Soundscape(CONFIG.audio);
    const at = (time: number) => {
      world.time = time;
      return planner.update(jungleSound(world, x, y, study), .1);
    };
    const still = at(5), rain = at(12), left = at(16), center = at(19), right = at(21), dry = at(30);
    assert.equal(still.study!.gust, 0);
    assert.ok(rain.beds.rain > 0 && rain.beds.rain > at(7).beds.rain);
    assert.equal(center.beds.rain, 0);
    assert.ok(left.study!.gustPan < -.5 && right.study!.gustPan > .5);
    assert.ok(Math.abs(center.study!.gustPan) < .3 && center.study!.gust > .05);
    assert.equal(dry.study!.gust, 0);
  }
});

test('eligible contacts play once at different planner cadences, with the same identity and material', () => {
  const world = bend();
  const planner = new Soundscape(CONFIG.audio);
  const run = (intervals: number[]) => {
    planner.reset();
    const heard = new Map<string, string>(), eligible = new Set<string>();
    let ms = 0, i = 0, delayed = 0;
    while (ms < 30000) {
      const dt = Math.min(30000 - ms, intervals[i++ % intervals.length]!);
      ms += dt;
      world.time = ms / 1000;
      const scene = jungleSound(world, x, y, true);
      const observation = scene.study!;
      const frame = planner.update(scene, dt / 1000);
      const physical = weatherImpacts(world, world.time, true);
      for (const impact of observation.impacts) {
        assert.ok(physical.some(p => p.id === impact.id && p.time === impact.time && p.material === impact.material));
        eligible.add(impact.id);
      }
      assert.ok(frame.study!.drips.length + frame.events.length <= CONFIG.audio.maxEvents);
      for (const event of frame.study!.drips) {
        assert.ok(event.time <= world.time && world.time - event.time <= dt / 1000 + 1e-8);
        assert.ok(!heard.has(event.id));
        heard.set(event.id, event.kind);
        if (event.id.includes('/release/')) {
          assert.equal(frame.beds.rain, 0);
          assert.equal(event.kind, 'drip');
          assert.equal(event.material, 'water');
          delayed++;
        }
      }
    }
    assert.equal(delayed, 1);
    assert.deepEqual(new Set(heard.keys()), eligible);
    assert.deepEqual(new Set(heard.values()), new Set([...PATTER, 'drip']));
    return heard;
  };
  assert.deepEqual(run([100]), run([87, 118, 104, 121, 92]));
});

test('pause, hide, teleport and long stalls consume old contacts without a burst', () => {
  const planner = new Soundscape(CONFIG.audio);
  const scene = (time: number, x: number): SoundScene => ({
    x, y, canopy: 1, water: 0, night: 0, rain: 1, emitters: [],
    study: { time, gust: 0, gustPan: 0, water: 0, waterPan: 0, impacts: [
      { x, y, id: 'hit-' + time, time: time - .05, kind: 'rain', material: 'leaf' },
    ] },
  });
  const count = (time: number, x: number, active = true) =>
    planner.update(scene(time, x), .1, CONFIG.audio.levels, active).study!.drips.length;
  assert.equal(count(1, x), 1);
  assert.equal(count(1.1, x, false), 0);
  assert.equal(count(1.2, x), 0);
  assert.equal(count(1.3, x), 1);
  assert.equal(count(1.4, x + 100), 0);
  assert.equal(count(1.5, x + 100), 1);
  assert.equal(count(6, x + 100), 0);
  assert.equal(count(6.1, x + 100), 1);
});

test('leaf, soil and open-water taps have distinct short PCM with quiet endpoints', () => {
  let bytes = 0;
  const signatures = new Set<string>();
  for (const kind of PATTER) {
    const sound = synthesizeStudy(kind);
    const samples = sound.channels[0]!;
    assert.equal(sound.loop, false);
    assert.deepEqual(sound, synthesizeStudy(kind));
    assert.equal(samples[0], 0);
    assert.equal(samples.at(-1), 0);
    assert.ok(samples.every(n => Number.isFinite(n) && Math.abs(n) < .8));
    signatures.add(samples.slice(0, 48).join());
    bytes += samples.byteLength;
  }
  assert.equal(signatures.size, 3);
  assert.ok(bytes < 25 * 1024);
});
