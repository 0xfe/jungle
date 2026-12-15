/** Deterministic climate, history, playback cadence and water-contact checks without the atlas. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { CONFIG, validateConfig } from '../src/config';
import { FixedClock, project } from '../src/iso/math';
import type { DrawCommand } from '../src/iso/render';
import { forestCrowns } from '../src/jungle/forest-light';
import { TILE } from '../src/jungle/geometry';
import { impactHistorySize, weatherImpacts } from '../src/jungle/impacts';
import { InfiniteWorld } from '../src/jungle/infinite';
import type { AtlasManifest } from '../src/jungle/scene';
import { TerrainKind } from '../src/jungle/terrain';
import { Climate, sampleWeather } from '../src/jungle/weather';
import { drawWeather } from '../src/jungle/weather-scene';

const bend = { minX: -106, minY: 75, maxX: -94, maxY: 87 };

/** Reuse one scheduled shower across test worlds. */
function review() {
  const world = new InfiniteWorld(2718);
  world.climate.review();
  return world;
}

test('automatic weather varies by seed and interval, with continuous light and recovery on a ten-minute seek', () => {
  function sample(seed: number) {
    const climate = new Climate();
    climate.automate(seed, 0);
    const timeline = Array.from({ length: 601 }, (_, t) => climate.at(t));
    for (let t = 600; t > 0; t--) {
      const a = timeline[t]!, b = timeline[t - 1]!;
      assert.deepEqual(climate.at(t), a, 'seeking backwards must reconstruct the same frame');
      for (const channel of ['rain', 'wetness', 'dusk', 'light'] as const) {
        assert.ok(Math.abs(a[channel] - b[channel]) <= .13, channel + ' at ' + t);
      }
    }
    assert.ok(timeline.some(s => s.rain === 1 && s.wetness === 1));
    assert.ok(timeline.some(s => s.rain === 0 && s.wetness > .5));
    assert.ok(timeline.some(s => s.dusk === 1));
    const starts = timeline.flatMap((s, t) => s.target !== 'sun' && timeline[t - 1]?.target === 'sun' ? [t] : []);
    assert.equal(starts.length, 3);
    assert.notEqual(starts[2]! - starts[0]!, 2 * CONFIG.weather.episodeSeconds);
    return starts;
  }
  assert.deepEqual(sample(0), sample(0));
  assert.notDeepEqual(sample(0), sample(2718));
  const stopped = new Climate();
  stopped.automate(0, 0);
  stopped.select('sun', 1);
  for (let t = 1; t <= 600; t++) assert.equal(stopped.release(t), undefined, 'no cancelled branch drips');
  const config = structuredClone(CONFIG);
  config.weather.episodeSeconds = 60;
  assert.throws(() => validateConfig(config), /automatic weather/);
});

test('manual overrides stop future changes and preserve past contacts across automatic resume and restore', () => {
  const world = new InfiniteWorld(0);
  const climate = world.climate;
  assert.equal(climate.automatic, false);
  climate.automate(world.seed, 0);
  world.ensure(bend);
  // Seek into a rising shower without stepping through minutes of unrelated wildlife.
  let t = 0;
  while (t < 600 && climate.at(t).rain < .65) t++;
  const before = climate.at(t);
  assert.ok(before.rain > 0 && before.rain < 1);
  const elapsed = () => weatherImpacts(world, t).filter(h => h.time < t);
  const hits = elapsed();
  assert.ok(hits.length);
  climate.select('dusk', t);
  assert.equal(climate.automatic, false);
  assert.deepEqual(climate.at(t), { ...before, target: 'dusk' });
  assert.deepEqual(elapsed(), hits);
  assert.equal(climate.at(t + 600).dusk, 1);
  const interrupted = climate.at(t + 1);
  climate.automate(world.seed, t + 1);
  assert.deepEqual(climate.at(t + 1), { ...interrupted, target: 'sun' });
  world.time = t + 1;
  const restored = InfiniteWorld.restore(world.checkpoint());
  assert.equal(restored.climate.automatic, true);
  for (const dt of [-2, 0, 1, 100, 154, 300, 7200]) {
    assert.deepEqual(restored.climate.at(t + dt), climate.at(t + dt));
    assert.equal(restored.climate.release(t + dt), climate.release(t + dt));
  }
  restored.weather = 'rain';
  assert.equal(restored.climate.automatic, false);
  assert.equal(restored.climate.at(t + 7200).rain, 1);
});

test('manual weather keeps its old binary layout and older schemas reject automatic tags', () => {
  const world = review();
  const bytes = world.checkpoint();
  for (const schema of [30, 31]) {
    bytes[4] = schema;
    const copy = InfiniteWorld.restore(bytes);
    assert.equal(copy.climate.automatic, false);
    assert.deepEqual(copy.climate.at(15), world.climate.at(15));
  }
  world.climate.automate(world.seed, 0);
  const automatic = world.checkpoint();
  automatic[4] = 31;
  assert.throws(() => InfiniteWorld.restore(automatic), /Invalid weather change/);
});

test('weather is continuous across signed coordinates and agrees after opposite load orders', () => {
  const a = review(), b = review();
  a.ensure({ ...bend, maxX: -100.01 });
  b.ensure({ ...bend, minX: -100 });
  for (const world of [a, b]) world.ensure(bend);
  for (const time of [7, 10, 17, 21]) {
    const left = sampleWeather(a, -100.000001, 81.34, time);
    const right = sampleWeather(b, -99.999999, 81.34, time);
    for (const key of Object.keys(left) as (keyof typeof left)[]) {
      assert.ok(Math.abs(left[key] - right[key]) < .002, key);
    }
    assert.deepEqual(weatherImpacts(a, time, true), weatherImpacts(b, time, true));
  }
  const tree = forestCrowns(a).find(t => t.height > 120)!;
  const upper = sampleWeather(a, tree.x, tree.y, 11, tree.height);
  const lower = sampleWeather(a, tree.x, tree.y, 11);
  assert.ok(upper.exposure > lower.exposure && lower.height >= tree.height);
});

test('an interrupted shower, drying and scheduled releases survive a binary checkpoint', () => {
  const world = review();
  world.ensure(bend);
  world.time = 10;
  const restored = InfiniteWorld.restore(world.checkpoint());
  restored.ensure(bend);
  for (const time of [10, 15, 19.95, 38]) {
    assert.deepEqual(restored.climate.at(time), world.climate.at(time));
    assert.deepEqual(weatherImpacts(restored, time, true), weatherImpacts(world, time, true));
  }
  assert.ok(world.climate.at(16).rain === 0 && world.climate.at(16).wetness > .9);
  assert.equal(world.climate.at(36).wetness, 0);
  const before = world.climate.at(7);
  world.climate.select('dusk', 7);
  assert.deepEqual(world.climate.at(7), { ...before, target: 'dusk' });
  assert.equal(world.climate.at(15).dusk, 1, 'manual input cancels future cues');
  const copy = InfiniteWorld.restore(world.checkpoint());
  assert.deepEqual(copy.climate.at(7.5), world.climate.at(7.5));
});

test('frame cadence, history eviction and replay preserve every contact identity', () => {
  const world = review();
  world.ensure(bend);
  const run = (durations: number[]) => {
    const clock = new FixedClock(), seen = new Map<string, number>();
    let frame = 0, ticks = 0;
    while (ticks < 22 * 60) {
      clock.advance(durations[frame++ % durations.length]!, () => ticks++);
      const time = Math.min(22, ticks / 60);
      for (const hit of weatherImpacts(world, time, true)) {
        if (hit.time <= time) seen.set(hit.id, hit.time);
      }
      const size = impactHistorySize(world);
      assert.ok(size.slots <= 7 && size.contacts <= 7 * 8 * world.active.size);
    }
    return seen;
  };
  const first = run([1 / 60]);
  assert.ok(first.size > 500);
  world.ensure({ minX: 24, minY: -49, maxX: 28, maxY: -45 });
  weatherImpacts(world, 600, false);
  world.ensure(bend);
  assert.deepEqual(run([1 / 24, 1 / 120, .073, .021]), first);
});

test('fine rain thins under load without losing contacts, wet clipping or downstream motion', () => {
  const world = review();
  world.ensure(bend);
  const screen = (x: number, y: number) => {
    const p = project({ x: x + 99.73, y: y - 81.34 }, TILE);
    return { x: 400 + p.x, y: 225 + p.y - world.heightAt(x, y) };
  };
  const draw = (time: number, detail: number) => {
    const commands: DrawCommand[] = [];
    drawWeather({ world, atlas: {} as AtlasManifest, screen, commands, width: 800, height: 450, scale: 1, time }, true, detail);
    return commands;
  };
  const fine = (c: DrawCommand) => c.id.startsWith('drizzle/');
  const full = draw(11, 1), reduced = draw(11, .3);
  assert.ok(full.filter(fine).length > reduced.filter(fine).length);
  assert.deepEqual(full.filter(c => c.id.includes('/splash/')), reduced.filter(c => c.id.includes('/splash/')));
  assert.deepEqual(draw(11, 1), full);
  const hit = weatherImpacts(world, 20, true).find(c => c.id.includes('/release/'))!;
  const splash = draw(hit.time, 1);
  assert.ok(splash.some(c => c.id === hit.id + '/ring/0'));
  assert.ok(splash.some(c => c.id === hit.id + '/splash/1'));
  assert.ok(!splash.some(fine));
  const center = (time: number) => {
    const ring = draw(time, 1).filter(c => c.id.startsWith(hit.id + '/ring/'));
    assert.ok(ring.length > 12);
    return ring.reduce((sum, c) => sum + c.x + c.width / 2, 0) / ring.length;
  };
  assert.ok(center(hit.time + 1.2) > center(hit.time + .25));
  for (const c of weatherImpacts(world, 10, true)) {
    if (c.material === 'water') assert.ok(world.tileAt(c.x, c.y)!.materialAt(c.x, c.y) >= TerrainKind.Shallow);
    if (c.material === 'leaf') assert.ok(c.height > 0);
  }
});

test('shoreline clips expanding arcs at each water sample, including under reduced detail', () => {
  const world = review();
  world.ensure(bend);
  // An invertible test projection lets us check where every fragment landed.
  const screen = (x: number, y: number) => ({ x: (x + 106) * 100, y: (y - 75) * 100 });
  let samples = 0;
  for (const time of [9.3, 11.5, 13.1, 20.5]) {
    const commands: DrawCommand[] = [];
    drawWeather({ world, atlas: {} as AtlasManifest, screen, commands, width: 1200, height: 1200, scale: 1, time }, true, .3);
    for (const arc of commands.filter(c => c.id.includes('/ring/'))) {
      const x = (arc.x + arc.width / 2) / 100 - 106, y = (arc.y + arc.height / 2) / 100 + 75;
      assert.ok(world.tileAt(x, y)!.materialAt(x, y) >= TerrainKind.Shallow);
      samples++;
    }
  }
  assert.ok(samples > 100);
});
