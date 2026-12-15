/** Follow the same approach, weight transfer and rest through simulation and drawing. */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { AgentEnvironment } from '../src/agents';
import { CONFIG } from '../src/config';
import { jungleAgents, LandscapePatchAgent, ToucanAgent } from '../src/jungle/agents';
import { InfiniteWorld } from '../src/jungle/infinite';
import { cameraScale, composeInfinite } from '../src/jungle/infinite-scene';
import type { AtlasManifest } from '../src/jungle/scene';

const ledge = { x: -4.01, y: 3.99, height: 102, root: { x: -4.18, y: 3.99 } };
const dt = 1 / 60;

/** The tree index uses the foot of the tree, even across a signed chunk edge. */
function forest(): AgentEnvironment {
  return {
    time: 0, canMove: () => true, nearby: () => [],
    perches: (x, y, r) => Math.hypot(ledge.root.x - x, ledge.root.y - y) <= r ? [ledge] : [],
    sample: () => ({ water: false, light: 1, wind: 1, moisture: .5, elevation: 0 }),
  };
}

function arrival(heading: number): ToucanAgent {
  const { x, y, height } = ledge;
  const bird = new ToucanAgent('bird', x - .8 * Math.cos(heading), y - .8 * Math.sin(heading), 14);
  bird.heading = heading;
  bird.altitude = height + 11;
  bird.target = { x, y };
  bird.targetAltitude = height;
  bird.state = 'travel';
  bird.timer = 30;
  bird.previous = bird.sample();
  return bird;
}

test('toucan brakes to exact contact, folds its wings, holds still and replays across all headings', () => {
  for (let i = 0; i < 16; i++) {
    const env = forest(), bird = arrival(i * Math.PI / 8);
    const copies: ToucanAgent[] = [];
    let remaining = Infinity;
    for (let tick = 1; tick <= 290; tick++) {
      env.time = tick * dt;
      bird.update(dt, env);
      for (const copy of copies) copy.update(dt, env);
      if (bird.state === 'land' && !bird.contacts.events.length) {
        const speed = Math.hypot(bird.x - bird.previous.x, bird.y - bird.previous.y) / dt;
        if (bird.gait > .03) assert.ok(speed < remaining, 'braking should decelerate');
        remaining = speed;
      }
      const hit = bird.contacts.events.at(-1);
      if (hit) {
        assert.equal(bird.x, ledge.x);
        assert.equal(bird.y, ledge.y);
        assert.equal(bird.altitude, ledge.height);
        assert.equal(bird.speed, 0);
        assert.equal(hit.x, bird.x);
        assert.equal(hit.y, bird.y);
        if (hit.time === env.time) assert.equal(bird.state, 'land');
        if (env.time - hit.time > .2) assert.equal(bird.state, 'rest');
      }
      if ((bird.state === 'land' && bird.gait > .35 && !copies.length) || hit?.time === env.time) {
        const [copy] = jungleAgents.decode(jungleAgents.encode([bird]));
        assert.ok(copy instanceof ToucanAgent);
        copies.push(copy);
      }
    }
    assert.equal(copies.length, 2);
    for (const copy of copies) assert.deepEqual(jungleAgents.encode([bird]), jungleAgents.encode([copy]));
    assert.ok(remaining < .04);
    assert.equal(bird.contacts.events.length, 1);
    const hit = bird.contacts.events[0]!;
    assert.equal(hit.material, 'leaf');
    assert.equal(hit.kind, 'landing');
    assert.ok(env.time - hit.time < CONFIG.world.birds.perchRestSeconds);
  }
});

test('a missing, wet, mismatched or occupied support cancels touchdown without a false impact', () => {
  for (const reason of ['missing', 'wet', 'height', 'occupied', 'macaw']) {
    const env = forest(), bird = arrival(-Math.PI / 4);
    for (let tick = 0; tick < 200 && bird.state !== 'land'; tick++) bird.update(dt, env);
    assert.equal(bird.state, 'land');
    if (reason === 'missing') env.perches = () => [];
    if (reason === 'wet') env.sample = () => ({ ...forest().sample(0, 0), water: true });
    if (reason === 'height') env.perches = () => [{ ...ledge, height: 101 }];
    if (reason === 'occupied') env.nearby = () => [{ ...ledge, id: 'resident', kind: 'toucan', speed: 0 }];
    if (reason === 'macaw') env.nearby = () => [{ ...ledge, id: 'resident', kind: 'macaw', altitude: ledge.height, speed: 0 }];
    for (let tick = 1; tick < 120; tick++) {
      env.time = tick * dt;
      bird.update(dt, env);
      assert.equal(bird.state, 'travel');
      assert.equal(bird.contacts.events.length, 0);
    }
  }
});

test('a short, steep hop clears the lip before braking and circling stays bounded', () => {
  const env = forest(), bird = arrival(0);
  bird.x = ledge.x - .31;
  bird.altitude = 20;
  for (let tick = 1; tick < 180 && bird.state === 'travel'; tick++) {
    env.time = tick * dt;
    bird.update(dt, env);
    assert.ok(bird.x < ledge.x - .04);
  }
  assert.equal(bird.state, 'land');
  assert.ok(bird.altitude > ledge.height);
  env.perches = () => [];
  for (let tick = 180; tick < 3600; tick++) {
    env.time = tick * dt;
    bird.update(dt, env);
    assert.ok(bird.altitude <= 141);
  }
  assert.equal(bird.contacts.events.length, 0);
});

test('a grounded fork holds the same toe anchor through dip and rebound at both zooms', () => {
  // Only root translations matter here. Reuse one mask instead of parsing the full atlas.
  const mask = { width: 100, height: 180, anchor: [50, 160], frames: [{ x: 0, y: 0, width: 100, height: 180 }] };
  const atlas: AtlasManifest = { version: 1, width: 100, height: 180, sprites: new Proxy({}, { get: () => mask }) };
  const world = new InfiniteWorld(2718);
  const patch = new LandscapePatchAgent('stand', 0, 0, [
    { style: 'grove', x: 0, y: 0, trees: 1, scale: 1, variant: 0, tint: 0, phase: 0, opacity: 1 },
  ]);
  const root = patch.supports[0]!;
  const bird = new ToucanAgent('bird', root.x + .17, root.y, 22);
  bird.altitude = root.height!;
  bird.previous = bird.sample();
  bird.contacts.add('bird', 1, bird.x, bird.y, 'landing', 'leaf');
  for (const zoom of [1, 2]) {
    const view = { width: 400, height: 340, cameraX: root.x - 1, cameraY: root.y - 1, grid: false, pixelRatio: 1, zoom };
    world.agents = [patch, bird];
    const sample = (time: number) => {
      world.time = world.previousTime = time;
      const { commands } = composeInfinite(world, atlas, view, 1, 0);
      const bark = commands.find(c => c.id.endsWith('stand:0:0/bark'))!;
      const body = commands.find(c => c.id === 'bird')!;
      const host = commands.find(c => c.id.startsWith('stand:0:grove:0:'))!;
      assert.ok(host.depth < bark.depth && bark.depth < body.depth);
      return { body, bark };
    };
    const first = sample(1);
    for (const time of [1.07, 1.21, 1.8]) {
      const { body, bark } = sample(time);
      const shift = bird.perchDip(time) * cameraScale(view);
      assert.ok(Math.abs(body.y - first.body.y - shift) < 1e-8);
      assert.ok(Math.abs(bark.y - first.bark.y - shift) < 1e-8);
      assert.equal(body.x, first.body.x);
      assert.equal(bark.x, first.bark.x);
    }
    assert.ok(bird.perchDip(1.07) > 2 && bird.perchDip(1.21) < -.5);
    assert.equal(bird.perchDip(1.8), 0);
    world.agents = [patch];
    const empty = composeInfinite(world, atlas, view).commands;
    assert.deepEqual(empty.find(c => c.id === first.bark.id), first.bark);
    world.agents = [];
    assert.ok(!composeInfinite(world, atlas, view).commands.some(c => c.id === first.bark.id));
  }
});
