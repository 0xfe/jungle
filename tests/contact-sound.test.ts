/** Atlas-free integration checks for real foot plants, landings and the spatial mix. */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { AgentEnvironment } from '../src/agents';
import { Soundscape, type SoundScene } from '../src/audio';
import { ANIMAL_HITS, synthesizeStudy } from '../src/audio/study';
import type { Impact, ImpactSound } from '../src/audio/study-mix';
import { CONFIG } from '../src/config';
import { DeerAgent, ToucanAgent, jungleAgents } from '../src/jungle/agents';
import { InfiniteWorld } from '../src/jungle/infinite';
import { jungleSound } from '../src/jungle/sound';

/** One shallow shelf to the right of the listener, one landing to the left.
 * Only the sensors are fixtures. Both contact histories come from agent updates. */
function encounter(cadence: number[], muted = false) {
  const x = -8, y = -5, shore = x + .38;
  const world = new InfiniteWorld(2718);
  const deer = new DeerAgent('doe', x, y, 42);
  const bird = new ToucanAgent('toucan', x - .55, y, 17);
  world.agents = [deer, bird];
  const env: AgentEnvironment = {
    time: 0, nearby: () => [], canMove: u => u < shore, canWade: () => true,
    sample: u => ({ water: u >= shore, depth: u >= shore ? .25 : 0, moisture: .65, wind: 1, elevation: 0, light: 1 }),
    perches: () => [{ x: x - .4, y, height: 42 }],
  };
  deer.heading = 0;
  assert.ok(deer.approachBank(env));
  bird.state = 'land';
  bird.target = { x: x - .4, y };
  bird.targetAltitude = 42;
  bird.flightOrigin = bird.altitude = 49;
  const mix = new Soundscape(CONFIG.audio);
  const settings = { ...CONFIG.audio.levels, wildlife: muted ? 0 : .8, ambience: 0 };
  const heard = new Map<string, ImpactSound>(), eligible = new Map<string, Impact>();
  const dry = new Set<string>();
  let last = 0, next = 0, i = 0;
  for (let tick = 1; tick <= 360; tick++) {
    env.time = world.time = tick / 60;
    deer.update(1 / 60, env);
    bird.update(1 / 60, env);
    if (tick < next && tick < 360) continue;
    next = tick + cadence[i++ % cadence.length]!;
    for (const hit of deer.contacts.events) if (hit.material === 'soil') dry.add(hit.id);
    const scene = jungleSound(world, x, y);
    for (const hit of scene.weather!.impacts) eligible.set(hit.id, hit);
    const frame = mix.update(scene, (tick - last) / 60, settings);
    assert.ok(frame.events.every(e => e.kind !== 'step'), 'no inferred step under a physical contact');
    for (const event of frame.study!.drips) {
      assert.ok(!heard.has(event.id));
      const hit = eligible.get(event.id)!;
      assert.equal(event.time, hit.time);
      assert.ok(event.time > last / 60 && event.time <= world.time);
      assert.equal(event.material, hit.material);
      heard.set(event.id, event);
    }
    last = tick;
  }
  if (!muted) {
    assert.deepEqual([...heard.keys()], [...eligible.keys()]);
    const events = [...heard.values()];
    assert.equal(events.filter(e => e.kind === 'flutter' && e.pan < 0).length, 1);
    assert.ok(events.some(e => e.kind === 'splash' && e.pan > 0));
    const steps = events.filter(e => e.kind === 'hoof').length;
    assert.ok(steps > 0 && steps < dry.size);
  } else assert.equal(heard.size, 0);
  return { heard, agents: jungleAgents.encode(world.agents) };
}

test('each eligible contact plays once at its own position across overlapping updates', () => {
  const regular = encounter([6]);
  assert.deepEqual(encounter([5, 9, 7, 4]), regular);
  assert.deepEqual(encounter([6], true).agents, regular.agents);
});

/** Reuse one contact window to exercise priority and clock discontinuities. */
function sample(time: number, x = 0): SoundScene {
  const wet: Impact = { id: 'wet', kind: 'hoof', material: 'water', x, y: .5, time: time - .05 };
  return {
    x, y: 0, rain: 1, night: 0, water: 1, canopy: 0, emitters: [],
    weather: { time, gust: 0, gustPan: 0, water: 0, waterPan: 0, impacts: [
      wet, wet, { ...wet, id: 'wing', kind: 'landing', material: 'leaf' },
      { ...wet, id: 'weather', kind: 'rain' },
    ] },
  };
}

test('slider isolation, duplicate rejection and stale interval handling share one contact budget', () => {
  const planner = new Soundscape({ ...CONFIG.audio, maxEvents: 2 });
  const listen = (t: number, x = 0, active = true, wildlife = .8) =>
    planner.update(sample(t, x), .1, { ...CONFIG.audio.levels, wildlife }, active).study!.drips.map(e => e.kind);
  assert.deepEqual(listen(1), ['splash', 'flutter']);
  assert.deepEqual(listen(1), []);
  assert.deepEqual(listen(1.1, 0, true, 0), ['rainHit']);
  assert.deepEqual(listen(1.2, 0, false), []);
  assert.deepEqual(listen(1.3), []);
  assert.deepEqual(listen(1.4, -100), []);
  assert.deepEqual(listen(2, -100), []);
  assert.deepEqual(listen(2.1, -100), ['splash', 'flutter']);
  const sounds = CONFIG.audio.sounds;
  const quiet = new Soundscape({ ...CONFIG.audio, sounds: {
    step: { ...sounds.step, enabled: false }, rain: { ...sounds.rain, enabled: false },
  } });
  assert.deepEqual(quiet.update(sample(1), .1).study!.drips.map(e => e.kind), ['flutter']);
});

test('wildlife contact PCM is deterministic, mono, transient and bounded', () => {
  let bytes = 0;
  for (const kind of ANIMAL_HITS) {
    const sound = synthesizeStudy(kind);
    assert.deepEqual(sound, synthesizeStudy(kind));
    assert.equal(sound.loop, false);
    assert.equal(sound.channels.length, 1);
    const samples = sound.channels[0]!;
    assert.equal(samples[0], 0);
    assert.equal(samples.at(-1), 0);
    assert.ok(samples.every(s => Number.isFinite(s) && Math.abs(s) < .8));
    assert.ok(samples.some(s => Math.abs(s) > .1));
    bytes += samples.byteLength;
  }
  assert.equal(bytes, 51840);
});
