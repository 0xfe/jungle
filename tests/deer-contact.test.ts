/** Gait registration, safe bank visits and deterministic interruptions. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { deerPose } from '../scripts/art/deer-model';
import type { AgentEnvironment } from '../src/agents';
import { DeerAgent, jungleAgents } from '../src/jungle/agents';
import { DEER_CLIPS, DEER_DIRECTIONS, DEER_STRIDE, TAU } from '../src/jungle/animation';
import { hoofPoint, walkPose } from '../src/jungle/deer-bank';

/** A signed bank with a shallow margin followed by deep water. */
function shore(depth = .25): AgentEnvironment {
  return {
    time: 0, nearby: () => [],
    canMove: x => x < -3,
    canWade: x => x < -2.90,
    sample: x => ({
      water: x >= -3, bank: x < -3, depth: x < -3 ? 0 : x >= -2.90 ? 1 : depth,
      elevation: 0, moisture: .7, light: .8, wind: 1,
    }),
  };
}

/** One calm adult facing the shallows. */
function adult(seed = 4) {
  const deer = new DeerAgent('doe', -3.4, -1.5, seed);
  deer.heading = 0;
  deer.size = 1;
  deer.state = 'look';
  deer.territory = [-4, -4, 0, 0];
  deer.previous = deer.sample();
  return deer;
}

test('all 16 headings plant the loaded hoof within one tenth of a logical pixel throughout stance', () => {
  for (let h = 0; h < DEER_DIRECTIONS; h++) for (const size of [.6, 1.1]) {
    const heading = h / DEER_DIRECTIONS * TAU, dx = Math.cos(heading), dy = Math.sin(heading);
    const x = -3.25, y = -.6, scale = size * 28 * 1.05 * Math.SQRT1_2 / 96;
    for (const [leg, start] of [[1, .75], [3, .25]] as const) {
      const planted = hoofPoint({ x, y }, heading, size, leg);
      for (let tick = 0; tick <= 60; tick++) {
        const elapsed = tick / 96, distance = elapsed * DEER_STRIDE * size;
        const pose = walkPose({ x: x + dx * distance, y: y + dy * distance, heading,
          gait: start + elapsed, actionTime: 0, state: 'walk' }, size);
        const [u, v, z] = deerPose('walk', pose.frame / DEER_CLIPS.walk).feet[leg]!;
        assert.equal(z, .04);
        const footX = pose.x + ((u + .015) * dx - v * dy) * scale;
        const footY = pose.y + ((u + .015) * dy + v * dx) * scale;
        assert.ok(Math.hypot(footX - planted.x, footY - planted.y) * 96 * Math.SQRT2 < .1);
      }
    }
  }
});

test('one splash, a loaded hold and dry retreat continue exactly across binary restores', () => {
  const env = shore(), deer = adult();
  assert.ok(deer.approachBank(env));
  const { foot, exit } = deer.bank!;
  let restored = deer;
  const wet = new Set<string>(), phases = new Set<string>();
  let heldAt: number | undefined;
  for (let i = 1; i < 500 && deer.bank; i++) {
    const phase = deer.bank.phase;
    if (!phases.has(phase)) {
      phases.add(phase);
      [restored] = jungleAgents.decode(jungleAgents.encode([deer])) as [DeerAgent];
    }
    env.time = i / 60;
    for (const a of [deer, restored]) a.update(1 / 60, env);
    assert.deepEqual(jungleAgents.encode([restored]), jungleAgents.encode([deer]));
    assert.ok(env.canMove(deer.x, deer.y));
    if (deer.bank?.phase === 'hold') {
      heldAt ??= deer.x;
      assert.equal(deer.x, heldAt);
      assert.equal(deer.speed, 0);
    }
    for (const hit of deer.contacts.events) if (hit.material === 'water') {
      wet.add(hit.id);
      assert.ok(Math.hypot(hit.x - foot.x, hit.y - foot.y) < 1e-10);
      assert.equal(env.sample(hit.x, hit.y).depth, .25);
    }
  }
  assert.deepEqual([...phases], ['approach', 'hold', 'back']);
  assert.equal(wet.size, 1);
  assert.equal(deer.state, 'look');
  assert.ok(Math.hypot(deer.x - exit.x, deer.y - exit.y) < .002);
  assert.ok(deer.timer >= 2);
});

test('deep, unknown and obstructed banks leave the dry plan intact and fawns stay ashore', () => {
  const blocked = shore();
  blocked.canWade = x => x < -3.25;
  const unknown = shore(), sample = unknown.sample;
  unknown.sample = (x, y) => ({ ...sample(x, y), depth: undefined });
  for (const env of [shore(1), shore(.26), shore(-.1), unknown, blocked, { ...shore(), canWade: undefined }]) {
    const deer = adult(), before = jungleAgents.encode([deer]);
    assert.equal(deer.approachBank(env), false);
    assert.deepEqual(jungleAgents.encode([deer]), before);
  }
  const deer = adult(), env = shore();
  deer.juvenile = true;
  assert.equal(deer.approachBank(env), false);
  deer.juvenile = false;
  deer.groupId = 'herd';
  env.nearby = () => [{ id: 'young', kind: 'deer', x: -3.8, y: -2.6, speed: 0, juvenile: true, groupId: 'herd' }];
  assert.equal(deer.approachBank(env), false);
});

test('a newly blocked approach stops the gait and a threat interrupts a visit', () => {
  const env = shore(), deer = adult();
  assert.ok(deer.approachBank(env));
  for (let i = 1; i < 60; i++) { env.time = i / 60; deer.update(1 / 60, env); }
  const before = deer.sample(), count = deer.contacts.events.length;
  env.canWade = () => false;
  env.time = 1;
  deer.update(1 / 60, env);
  assert.equal(deer.bank, undefined);
  assert.equal(deer.gait, before.gait);
  assert.equal(deer.contacts.events.length, count);
  assert.equal(deer.speed, 0);

  const doe = adult(), danger = shore();
  assert.ok(doe.approachBank(danger));
  danger.nearby = () => [{ id: 'cat', kind: 'jaguar', x: -2.9, y: -1.5, speed: .8 }];
  doe.update(1 / 60, danger);
  assert.equal(doe.bank, undefined);
  assert.ok(doe.fear > .5);
  assert.equal(doe.contacts.events.length, 0);
});

test('ordinary decisions can visit a bank and fall back to dry routes without shallows', () => {
  let visits = 0, fallbacks = 0;
  for (let seed = 1; seed <= 32; seed++) {
    const deer = adult(seed), env = shore();
    deer.timer = 0;
    deer.update(1 / 60, env);
    if (deer.bank) visits++;
    const dry = adult(seed);
    dry.timer = 0;
    dry.update(1 / 60, shore(1));
    assert.equal(dry.bank, undefined);
    if (dry.state === 'turn') fallbacks++;
  }
  assert.ok(visits > 0 && visits < 32);
  assert.ok(fallbacks > 0);
});
