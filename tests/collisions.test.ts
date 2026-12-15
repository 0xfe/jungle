/** Browser-free clearance, replay, and contact regressions at signed chunk boundaries. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { AgentSystem, type AgentEnvironment } from '../src/agents';
import { DeerAgent, jungleAgents } from '../src/jungle/agents';
import { actorsClear, bodyRadius, clearsDisc, clearsSquare, stepClear } from '../src/jungle/collisions';
import { InfiniteWorld } from '../src/jungle/infinite';

const dry: AgentEnvironment = {
  time: 0, nearby: () => [], canMove: () => true,
  sample: () => ({ elevation: 0, moisture: .4, wind: 1, light: 1, water: false }),
};

/** Two adults start just across the signed chunk edge from one another. */
function runner(sign: number) {
  const a = new DeerAgent('runner' + sign, -4 + sign * .45, 0, 1);
  a.heading = sign < 0 ? 0 : Math.PI;
  a.state = 'run';
  a.timer = 10;
  a.senseTimer = 30;
  a.size = a.pace = 1;
  a.target = { x: -4 - sign, y: 0 };
  return a;
}

test('head-on runners pass clear of one another, even across restore and reversed update order', () => {
  const system = new AgentSystem(), other = new AgentSystem();
  const a = runner(-1), b = runner(1);
  let replay = jungleAgents.decode(jungleAgents.encode([a, b]));
  for (let tick = 1; tick <= 90; tick++) {
    const env = { ...dry, time: tick / 60 };
    system.step([a, b], 1 / 60, env);
    other.step([...replay].reverse(), 1 / 60, env);
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= bodyRadius(a) + bodyRadius(b));
    if (tick === 30) replay = jungleAgents.decode(jungleAgents.encode(replay));
  }
  assert.ok(a.x > -3.6 && b.x < -4.4);
  assert.deepEqual(jungleAgents.encode([a, b]), jungleAgents.encode(replay));
});

test('both sides reserve clearance on coarse ticks and can leave pre-existing overlaps', () => {
  const a = runner(-1), b = runner(1);
  const env = { ...dry, nearby: () => [a, b] };
  // Each endpoint alone would be clear against a stationary neighbor.
  assert.equal(actorsClear(a, env, -4.1, 0), false);
  assert.equal(actorsClear(b, env, -3.9, 0), false);
  assert.equal(actorsClear(a, env, -2, 0), false);
  b.x = a.x + .1;
  assert.equal(actorsClear(a, env, a.x + .01, 0), false);
  assert.ok(actorsClear(a, env, a.x - .01, 0));
  assert.ok(actorsClear(b, env, b.x + .01, 0));
});

test('families retain body clearance, and only flights with enough height can cross', () => {
  const a = runner(-1), b = runner(1);
  b.x = a.x + .32;
  const env = { ...dry, nearby: () => [b] };
  assert.equal(actorsClear(a, env, a.x + .01, 0), false);
  a.groupId = b.groupId = 'family';
  assert.ok(actorsClear(a, env, a.x + .01, 0));
  assert.equal(actorsClear(a, env, b.x, 0), false);
  const bird = { id: 't', kind: 'toucan', x: a.x, y: 0, altitude: 90 };
  assert.ok(actorsClear(bird, env, b.x, 0));
  assert.equal(actorsClear(bird, env, b.x, 0, 0), false);
});

test('a swept footprint catches roots and corners between clear endpoints and releases on retreat', () => {
  const from = { x: -5, y: -1 }, to = { x: -3, y: -1 };
  const tree = { x: -4, y: -.78 };
  assert.equal(clearsDisc(from, to, tree, .13), true);
  assert.equal(clearsDisc(from, to, tree, .13 + .11), false);
  assert.equal(clearsDisc({ x: -4.01, y: -.78 }, from, tree, .13), true);
  assert.equal(clearsSquare(from, to, -4, -1, .4), false);
  assert.ok(clearsSquare(from, to, -4, -1.5, .4));
  const world = new InfiniteWorld(2718);
  world.ensure({ minX: -8, minY: -8, maxX: 0, maxY: 0 });
  const supports = world.agents.flatMap(a => 'supports' in a && Array.isArray(a.supports) ? a.supports : []);
  const root = supports[0];
  assert.ok(root);
  assert.equal(world.sweep({ x: root.x - .5, y: root.y }, { x: root.x + .5, y: root.y }, .1), false);
});

test('a failed body sweep cannot emit a step and clears the movement motor', () => {
  const a = runner(-1);
  a.gait = .439;
  a.speed = 1;
  const x = a.x;
  a.update(1 / 60, { ...dry, sweep: () => false });
  assert.equal(a.x, x);
  assert.equal(a.speed, 0);
  assert.equal(a.contacts.events.length, 0);
});

test('size and footing distinguish shallow approaches, deep swimmers and a narrow channel', () => {
  const a = runner(-1);
  const bank = {
    ...dry, canMove: (_x: number, y: number) => y < .08,
    sample: (x: number, y: number) => ({ ...dry.sample(x, y), water: y >= .08, depth: .25 }),
  };
  a.y = -.2;
  assert.equal(stepClear(a, bank, -4, 0), false);
  a.y = 0;
  assert.ok(stepClear(a, bank, a.x, -.01));
  assert.ok(stepClear(a, bank, -4, 0, 'bank'));
  a.size = .6;
  assert.ok(stepClear(a, bank, -4, 0));
  const fish = { id: 'f', kind: 'fish', x: -5, y: 1 };
  assert.ok(stepClear(fish, bank, -3, 1, 'water'));
  assert.equal(stepClear(fish, bank, -3, 1, 'deep'), false);
  const channel = { ...bank, sample: (x: number, y: number) => ({ ...bank.sample(x, y), water: Math.abs(x + 4) > .04 }) };
  assert.equal(stepClear(fish, channel, -3, 1, 'water'), false);
});
